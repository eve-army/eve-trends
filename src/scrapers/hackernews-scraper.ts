import { BaseScraper } from './base-scraper.js';
import { config } from '../config.js';
import type { SourceItem, SourceName } from '../types/trend.js';
import PQueue from 'p-queue';

const HN_API = 'https://hacker-news.firebaseio.com/v0';

interface HNItem {
  id: number;
  title?: string;
  url?: string;
  score?: number;
  descendants?: number;
  time?: number;
  type?: string;
  by?: string;
}

export class HackerNewsScraper extends BaseScraper {
  readonly source: SourceName = 'hackernews';
  readonly intervalMs = config.scrapers.hackernews.intervalMs;

  private queue = new PQueue({ concurrency: 10 });

  protected async scrape(): Promise<SourceItem[]> {
    const now = new Date().toISOString();

    // Fetch top story IDs
    const res = await fetch(`${HN_API}/topstories.json`);
    if (!res.ok) throw new Error(`HN API returned ${res.status}`);

    const storyIds: number[] = await res.json();
    const topIds = storyIds.slice(0, 50);

    // Fetch story details in parallel (max 10 concurrent)
    const stories = await this.queue.addAll(
      topIds.map((id, rank) => async () => {
        const itemRes = await fetch(`${HN_API}/item/${id}.json`);
        if (!itemRes.ok) return null;
        const item: HNItem = await itemRes.json();
        if (!item || !item.title) return null;

        return {
          item,
          rank: rank + 1,
        };
      }),
    );

    const items: SourceItem[] = [];

    for (const result of stories) {
      if (!result) continue;
      const { item, rank } = result;

      items.push({
        source: 'hackernews',
        source_id: String(item.id),
        source_url: item.url ?? `https://news.ycombinator.com/item?id=${item.id}`,
        title: item.title!,
        description: item.url
          ? `${item.title} (${new URL(item.url).hostname})`
          : item.title!,
        engagement_count: item.score ?? 0,
        comment_count: item.descendants ?? 0,
        timestamp: item.time
          ? new Date(item.time * 1000).toISOString()
          : now,
        scraped_at: now,
        content_type: 'text',
        raw_heat: rank,
      });
    }

    return items;
  }
}
