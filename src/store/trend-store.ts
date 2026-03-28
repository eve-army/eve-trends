import { EventEmitter } from 'eventemitter3';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import type {
  SourceItem,
  TrendItem,
  SourceName,
  SourceBreakdown,
} from '../types/trend.js';
import { logger } from '../util/logger.js';
import { deduplicateItems } from '../pipeline/normalizer.js';
import { Clusterer } from '../pipeline/clusterer.js';
import { scoreAllClusters } from '../pipeline/scorer.js';
import { DirectionTracker } from '../pipeline/direction-tracker.js';
import { detectMeme } from '../pipeline/meme-detector.js';

interface StoreEvents {
  update: (trends: TrendItem[]) => void;
}

export class TrendStore extends EventEmitter<StoreEvents> {
  private sourceItems = new Map<string, SourceItem>();   // key: source:source_id
  private trends: TrendItem[] = [];
  private dirty = false;
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  private clusterer = new Clusterer({
    similarityThreshold: config.pipeline.clusterSimilarityThreshold,
    expiryMs: config.pipeline.clusterExpiryMs,
  });
  private directionTracker = new DirectionTracker();

  start(): void {
    this.tickTimer = setInterval(() => this.tick(), config.pipeline.tickIntervalMs);
    logger.info('TrendStore started (tick every %dms)', config.pipeline.tickIntervalMs);
  }

  stop(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  /** Called by scrapers to push new data */
  ingest(items: SourceItem[]): void {
    const deduped = deduplicateItems(items);
    for (const item of deduped) {
      const key = `${item.source}:${item.source_id}`;
      this.sourceItems.set(key, item);
    }
    this.dirty = true;
    logger.debug('Ingested %d items (deduped from %d), total: %d', deduped.length, items.length, this.sourceItems.size);
  }

  /** Called by API to get current trends */
  getTrends(filters?: {
    source?: SourceName;
    min_heat?: number;
    is_meme?: boolean;
    direction?: string;
    limit?: number;
  }): TrendItem[] {
    let result = this.trends;

    if (filters?.source) {
      result = result.filter(t => t.sources.includes(filters.source!));
    }
    if (filters?.min_heat !== undefined) {
      result = result.filter(t => t.heat_score >= filters.min_heat!);
    }
    if (filters?.is_meme !== undefined) {
      result = result.filter(t => t.is_meme === filters.is_meme);
    }
    if (filters?.direction) {
      result = result.filter(t => t.trend_direction === filters.direction);
    }
    if (filters?.limit) {
      result = result.slice(0, filters.limit);
    }

    return result;
  }

  getTrendByCluster(clusterId: number): TrendItem | undefined {
    return this.trends.find(t => t.cluster_id === clusterId);
  }

  getSourceStats(): Record<SourceName, { count: number; latest_scraped_at: string | null }> {
    const stats: Record<string, { count: number; latest_scraped_at: string | null }> = {};
    const sources: SourceName[] = ['twitter', 'reddit', 'hackernews', 'google_trends', 'tiktok'];

    for (const s of sources) {
      stats[s] = { count: 0, latest_scraped_at: null };
    }

    for (const item of this.sourceItems.values()) {
      const s = stats[item.source];
      s.count++;
      if (!s.latest_scraped_at || item.scraped_at > s.latest_scraped_at) {
        s.latest_scraped_at = item.scraped_at;
      }
    }

    return stats as Record<SourceName, { count: number; latest_scraped_at: string | null }>;
  }

  private tick(): void {
    if (!this.dirty) return;
    this.dirty = false;

    const items = Array.from(this.sourceItems.values());

    // Step 1: Cluster
    this.clusterer.reset();
    const clusters = this.clusterer.cluster(items);

    // Step 2: Score
    scoreAllClusters(clusters, {
      min: config.pipeline.heatScoreMin,
      max: config.pipeline.heatScoreMax,
    });

    // Step 3: Record snapshots for direction tracking
    this.directionTracker.recordSnapshot(clusters);

    // Step 4: Compose final trends
    this.trends = this.composeTrends(clusters);
    this.trends.sort((a, b) => b.heat_score - a.heat_score);

    this.emit('update', this.trends);
    logger.debug('Tick: %d trends from %d clusters', this.trends.length, clusters.size);
  }

  private composeTrends(clusters: ReturnType<Clusterer['cluster']>): TrendItem[] {
    const trends: TrendItem[] = [];

    for (const cluster of clusters.values()) {
      // Build source breakdown
      const breakdown: Partial<Record<SourceName, SourceBreakdown>> = {};
      for (const item of cluster.items) {
        const existing = breakdown[item.source];
        if (!existing) {
          breakdown[item.source] = {
            count: 1,
            top_url: item.source_url,
            engagement: item.engagement_count,
          };
        } else {
          existing.count++;
          existing.engagement += item.engagement_count;
          if (item.engagement_count > existing.engagement / existing.count) {
            existing.top_url = item.source_url;
          }
        }
      }

      // Best URL = highest engagement item
      const bestItem = cluster.items.reduce((a, b) =>
        b.engagement_count > a.engagement_count ? b : a,
      );

      // Top source URLs (top 5 by engagement)
      const topUrls = [...cluster.items]
        .sort((a, b) => b.engagement_count - a.engagement_count)
        .slice(0, 5)
        .map(i => i.source_url);

      // Meme detection
      const memeResult = detectMeme(cluster);

      // Direction tracking
      const direction = this.directionTracker.getDirection(cluster);

      // Summary
      const summary = bestItem.description ?? bestItem.title;

      trends.push({
        id: randomUUID(),
        trend_name: cluster.centroid_title,
        summary,
        heat_score: cluster.heat_score,
        sentiment: 'Neutral',
        cluster_id: cluster.cluster_id,
        sources: Array.from(cluster.sources),
        source_url: bestItem.source_url,
        top_source_urls: topUrls,
        content_type: memeResult.content_type,
        is_meme: memeResult.is_meme,
        trend_direction: direction,
        cycle_start: cluster.created_at,
        updated_at: cluster.last_updated,
        total_engagement: cluster.total_engagement,
        source_breakdown: breakdown,
      });
    }

    return trends;
  }
}
