import { BaseScraper } from './base-scraper.js';
import { config } from '../config.js';
import type { SourceItem, SourceName, ContentType } from '../types/trend.js';

const USER_AGENT = 'eve-trends/0.1 (trend aggregator)';

const SUBREDDITS = [
  'all', 'popular', 'technology', 'worldnews', 'news',
  'memes', 'dankmemes', 'me_irl',
];

interface RedditPost {
  data: {
    id: string;
    title: string;
    selftext?: string;
    url: string;
    permalink: string;
    score: number;
    num_comments: number;
    created_utc: number;
    subreddit: string;
    post_hint?: string;
    thumbnail?: string;
    preview?: {
      images?: Array<{ source: { url: string } }>;
    };
    is_video?: boolean;
    link_flair_text?: string;
  };
}

interface RedditListing {
  data: {
    children: RedditPost[];
  };
}

export class RedditScraper extends BaseScraper {
  readonly source: SourceName = 'reddit';
  readonly intervalMs = config.scrapers.reddit.intervalMs;

  protected async scrape(): Promise<SourceItem[]> {
    const now = new Date().toISOString();
    const items: SourceItem[] = [];

    // Scrape hot posts from key subreddits
    const fetches = SUBREDDITS.map(sub => this.fetchSubreddit(sub, now));
    const results = await Promise.allSettled(fetches);

    for (const result of results) {
      if (result.status === 'fulfilled') {
        items.push(...result.value);
      } else {
        this.log.warn({ err: result.reason }, 'Failed to fetch subreddit');
      }
    }

    // Also fetch rising from r/all for early trend detection
    try {
      const rising = await this.fetchSubreddit('all', now, 'rising');
      items.push(...rising);
    } catch (err) {
      this.log.warn({ err }, 'Failed to fetch r/all/rising');
    }

    // Deduplicate by post ID
    const seen = new Set<string>();
    return items.filter(item => {
      if (seen.has(item.source_id)) return false;
      seen.add(item.source_id);
      return true;
    });
  }

  private async fetchSubreddit(
    subreddit: string,
    now: string,
    sort: 'hot' | 'rising' = 'hot',
  ): Promise<SourceItem[]> {
    const url = `https://old.reddit.com/r/${subreddit}/${sort}.json?limit=25&raw_json=1`;
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
    });

    if (!res.ok) {
      throw new Error(`Reddit API returned ${res.status} for r/${subreddit}/${sort}`);
    }

    const listing: RedditListing = await res.json();
    const items: SourceItem[] = [];

    for (const post of listing.data.children) {
      const d = post.data;

      // Determine content type
      let contentType: ContentType = 'text';
      if (d.is_video) contentType = 'video';
      else if (d.post_hint === 'image' || d.url?.match(/\.(jpg|jpeg|png|gif|webp)$/i)) contentType = 'image';
      else if (d.post_hint === 'hosted:video' || d.post_hint === 'rich:video') contentType = 'video';

      // Extract image URLs
      const imageUrls: string[] = [];
      if (contentType === 'image' && d.url) imageUrls.push(d.url);
      if (d.preview?.images?.[0]?.source?.url) {
        imageUrls.push(d.preview.images[0].source.url);
      }

      // Extract hashtags from flair
      const hashtags: string[] = [];
      if (d.link_flair_text) hashtags.push(d.link_flair_text);

      items.push({
        source: 'reddit',
        source_id: d.id,
        source_url: `https://reddit.com${d.permalink}`,
        title: d.title,
        description: d.selftext ? d.selftext.slice(0, 300) : undefined,
        engagement_count: d.score,
        comment_count: d.num_comments,
        timestamp: new Date(d.created_utc * 1000).toISOString(),
        scraped_at: now,
        content_type: contentType,
        image_urls: imageUrls.length > 0 ? imageUrls : undefined,
        hashtags: hashtags.length > 0 ? hashtags : undefined,
        subreddit: d.subreddit,
      });
    }

    return items;
  }
}
