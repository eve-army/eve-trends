import type { TrendCluster } from '../types/trend.js';

export interface ScorerOptions {
  min: number;   // 2
  max: number;   // 8
}

/**
 * Compute heat scores for all clusters.
 * Score = base(2) + platform_bonus(0-2) + engagement_percentile(0-2) + recency(0-1) + density(0-1)
 */
export function scoreAllClusters(
  clusters: Map<number, TrendCluster>,
  options: ScorerOptions,
): void {
  const { min: MIN, max: MAX } = options;
  const clusterArr = Array.from(clusters.values());

  if (clusterArr.length === 0) return;

  // Precompute engagement percentiles
  const engagements = clusterArr
    .map(c => c.total_engagement)
    .sort((a, b) => a - b);

  for (const cluster of clusterArr) {
    // Factor 1: cross-platform presence (0–2)
    // 1 source = 0, 2 = 0.5, 3 = 1.0, 4 = 1.5, 5 = 2.0
    const platformBonus = Math.min(2.0, (cluster.sources.size - 1) * 0.5);

    // Factor 2: engagement percentile (0–2)
    const rank = engagements.indexOf(cluster.total_engagement);
    const percentile = engagements.length > 1 ? rank / (engagements.length - 1) : 0.5;
    const engagementBonus = percentile * 2.0;

    // Factor 3: recency (0–1) — newer trends score higher
    const ageMs = Date.now() - new Date(cluster.created_at).getTime();
    const ageHours = ageMs / 3_600_000;
    const recencyBonus = Math.max(0, 1.0 - ageHours / 24);

    // Factor 4: item density (0–1) — more items = hotter
    const densityBonus = Math.min(1.0, cluster.items.length / 20);

    const raw = MIN + platformBonus + engagementBonus + recencyBonus + densityBonus;
    cluster.heat_score = Math.round(Math.min(MAX, Math.max(MIN, raw)) * 10) / 10;
  }
}
