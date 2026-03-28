import type { SourceItem } from '../types/trend.js';

/** Normalize a title for comparison (lowercase, strip special chars) */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/#/g, '')               // strip hashtag prefix
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parse engagement strings like "500K+", "1.2M", "50,000" into numbers */
export function parseEngagement(raw: string): number {
  const cleaned = raw.replace(/[,\s+]/g, '');
  const match = cleaned.match(/^([\d.]+)\s*([KMBkmb])?$/);
  if (!match) return 0;

  const base = parseFloat(match[1]);
  const suffix = (match[2] ?? '').toUpperCase();

  switch (suffix) {
    case 'K': return base * 1_000;
    case 'M': return base * 1_000_000;
    case 'B': return base * 1_000_000_000;
    default: return base;
  }
}

/** Deduplicate items within a batch by source_id */
export function deduplicateItems(items: SourceItem[]): SourceItem[] {
  const seen = new Map<string, SourceItem>();

  for (const item of items) {
    const key = `${item.source}:${item.source_id}`;
    const existing = seen.get(key);

    if (!existing || item.engagement_count > existing.engagement_count) {
      seen.set(key, item);
    }
  }

  return Array.from(seen.values());
}
