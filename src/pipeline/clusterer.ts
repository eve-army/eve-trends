import type { SourceItem, TrendCluster, SourceName } from '../types/trend.js';
import { normalizeTitle } from './normalizer.js';

/** Compute Jaccard similarity on word sets */
function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;

  let intersection = 0;
  for (const w of a) {
    if (b.has(w)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

/** Extract meaningful words (>2 chars, no stop words) */
function extractWords(title: string): Set<string> {
  const STOP_WORDS = new Set([
    'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'has',
    'her', 'was', 'one', 'our', 'out', 'his', 'its', 'how', 'why', 'who',
    'what', 'when', 'will', 'with', 'from', 'this', 'that', 'they', 'been',
    'have', 'had', 'she', 'him', 'them', 'than', 'into', 'just', 'more',
    'about', 'would', 'there', 'their', 'which', 'could', 'other', 'after',
    'says', 'new', 'now', 'get', 'like',
  ]);

  const normalized = normalizeTitle(title);
  return new Set(
    normalized.split(' ').filter(w => w.length > 2 && !STOP_WORDS.has(w)),
  );
}

/** Compute bigrams for more precise matching */
function extractBigrams(title: string): Set<string> {
  const words = normalizeTitle(title).split(' ').filter(w => w.length > 1);
  const bigrams = new Set<string>();
  for (let i = 0; i < words.length - 1; i++) {
    bigrams.add(`${words[i]} ${words[i + 1]}`);
  }
  return bigrams;
}

/** Check if two items share overlapping URLs (same domain + path) */
function urlOverlap(a: SourceItem, b: SourceItem): boolean {
  try {
    const urlA = new URL(a.source_url);
    const urlB = new URL(b.source_url);
    // Same domain and similar path
    return urlA.hostname === urlB.hostname && urlA.pathname === urlB.pathname;
  } catch {
    return false;
  }
}

/** Check for shared hashtags */
function hashtagOverlap(a: SourceItem, b: SourceItem): number {
  if (!a.hashtags?.length || !b.hashtags?.length) return 0;
  const setA = new Set(a.hashtags.map(h => h.toLowerCase().replace('#', '')));
  let overlap = 0;
  for (const h of b.hashtags) {
    if (setA.has(h.toLowerCase().replace('#', ''))) overlap++;
  }
  return overlap;
}

export interface ClustererOptions {
  similarityThreshold: number;
  expiryMs: number;
}

export class Clusterer {
  private clusters = new Map<number, TrendCluster>();
  private nextId = 1;
  private options: ClustererOptions;

  constructor(options: ClustererOptions) {
    this.options = options;
  }

  /** Incrementally cluster new items into existing clusters or create new ones */
  cluster(items: SourceItem[]): Map<number, TrendCluster> {
    for (const item of items) {
      const bestMatch = this.findBestCluster(item);

      if (bestMatch) {
        this.addToCluster(bestMatch, item);
      } else {
        this.createCluster(item);
      }
    }

    // Prune expired clusters
    this.pruneExpired();

    return this.clusters;
  }

  /** Reset all clusters (for full rebuild) */
  reset(): void {
    this.clusters.clear();
    this.nextId = 1;
  }

  getClusters(): Map<number, TrendCluster> {
    return this.clusters;
  }

  private findBestCluster(item: SourceItem): TrendCluster | null {
    const itemWords = extractWords(item.title);
    const itemBigrams = extractBigrams(item.title);
    let bestCluster: TrendCluster | null = null;
    let bestScore = 0;

    for (const cluster of this.clusters.values()) {
      const centroidWords = extractWords(cluster.centroid_title);
      const centroidBigrams = extractBigrams(cluster.centroid_title);

      // Multi-signal similarity
      const wordSim = jaccardSimilarity(itemWords, centroidWords);
      const bigramSim = jaccardSimilarity(itemBigrams, centroidBigrams);

      // Check URL and hashtag overlap against cluster items
      let urlBonus = 0;
      let hashtagBonus = 0;
      for (const existing of cluster.items.slice(-10)) { // check recent items
        if (urlOverlap(item, existing)) urlBonus = 0.3;
        if (hashtagOverlap(item, existing) > 0) hashtagBonus = 0.2;
      }

      // Substring containment bonus
      const normItem = normalizeTitle(item.title);
      const normCentroid = normalizeTitle(cluster.centroid_title);
      const containsBonus = (normItem.includes(normCentroid) || normCentroid.includes(normItem))
        ? 0.3
        : 0;

      const score = Math.max(wordSim, bigramSim) + urlBonus + hashtagBonus + containsBonus;

      if (score > bestScore && score >= this.options.similarityThreshold) {
        bestScore = score;
        bestCluster = cluster;
      }
    }

    return bestCluster;
  }

  private addToCluster(cluster: TrendCluster, item: SourceItem): void {
    // Avoid duplicate items in cluster
    const key = `${item.source}:${item.source_id}`;
    const existingIdx = cluster.items.findIndex(
      i => `${i.source}:${i.source_id}` === key,
    );
    if (existingIdx >= 0) {
      cluster.items[existingIdx] = item; // update with newer data
    } else {
      cluster.items.push(item);
    }

    cluster.sources.add(item.source);
    cluster.total_engagement = cluster.items.reduce((sum, i) => sum + i.engagement_count, 0);
    cluster.last_updated = new Date().toISOString();

    // Update centroid if this item has higher engagement
    const maxItem = cluster.items.reduce((a, b) =>
      b.engagement_count > a.engagement_count ? b : a,
    );
    cluster.centroid_title = maxItem.title;
  }

  private createCluster(item: SourceItem): void {
    const id = this.nextId++;
    this.clusters.set(id, {
      cluster_id: id,
      items: [item],
      centroid_title: item.title,
      sources: new Set([item.source]),
      created_at: item.scraped_at,
      last_updated: new Date().toISOString(),
      total_engagement: item.engagement_count,
      heat_score: 0,
    });
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [id, cluster] of this.clusters) {
      const age = now - new Date(cluster.last_updated).getTime();
      if (age > this.options.expiryMs) {
        this.clusters.delete(id);
      }
    }
  }
}
