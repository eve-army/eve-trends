import type { TrendCluster, TrendDirection } from '../types/trend.js';

interface Snapshot {
  heat_score: number;
  timestamp: number;
}

/**
 * Tracks heat_score history per cluster to determine trend direction.
 * Stores snapshots in memory (no SQLite dependency for Phase 1).
 */
export class DirectionTracker {
  private history = new Map<number, Snapshot[]>();
  private snapshotIntervalMs = 60_000;     // Sample every 60s
  private lookbackMs = 30 * 60_000;        // Compare to 30min ago
  private changeThreshold = 0.3;           // Minimum score delta
  private newThresholdMs = 15 * 60_000;    // "new" if < 15min old
  private maxHistoryPerCluster = 60;       // 1 hour of 60s snapshots

  /** Record current scores as a snapshot */
  recordSnapshot(clusters: Map<number, TrendCluster>): void {
    const now = Date.now();

    for (const cluster of clusters.values()) {
      let snapshots = this.history.get(cluster.cluster_id);
      if (!snapshots) {
        snapshots = [];
        this.history.set(cluster.cluster_id, snapshots);
      }

      // Only record if enough time has passed since last snapshot
      const last = snapshots[snapshots.length - 1];
      if (last && now - last.timestamp < this.snapshotIntervalMs) continue;

      snapshots.push({ heat_score: cluster.heat_score, timestamp: now });

      // Prune old snapshots
      if (snapshots.length > this.maxHistoryPerCluster) {
        snapshots.splice(0, snapshots.length - this.maxHistoryPerCluster);
      }
    }

    // Clean up history for deleted clusters
    for (const id of this.history.keys()) {
      if (!clusters.has(id)) {
        this.history.delete(id);
      }
    }
  }

  /** Determine trend direction for a cluster */
  getDirection(cluster: TrendCluster): TrendDirection {
    // New if cluster is young
    const ageMs = Date.now() - new Date(cluster.created_at).getTime();
    if (ageMs < this.newThresholdMs) return 'new';

    // Look up historical score
    const snapshots = this.history.get(cluster.cluster_id);
    if (!snapshots || snapshots.length < 2) return 'stable';

    // Find snapshot closest to lookback time
    const targetTime = Date.now() - this.lookbackMs;
    let closest = snapshots[0];
    for (const s of snapshots) {
      if (Math.abs(s.timestamp - targetTime) < Math.abs(closest.timestamp - targetTime)) {
        closest = s;
      }
    }

    const delta = cluster.heat_score - closest.heat_score;

    if (delta > this.changeThreshold) return 'increasing';
    if (delta < -this.changeThreshold) return 'decreasing';
    return 'stable';
  }
}
