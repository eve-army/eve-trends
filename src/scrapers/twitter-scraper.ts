import { BaseScraper } from './base-scraper.js';
import { config } from '../config.js';
import type { SourceItem, SourceName } from '../types/trend.js';
import type { BrowserPool } from '../browser/pool.js';
import { humanDelay } from '../browser/stealth.js';

export class TwitterScraper extends BaseScraper {
  readonly source: SourceName = 'twitter';
  readonly intervalMs = config.scrapers.twitter.intervalMs;

  private pool: BrowserPool;

  constructor(store: ConstructorParameters<typeof BaseScraper>[0], pool: BrowserPool) {
    super(store);
    this.pool = pool;
  }

  protected async scrape(): Promise<SourceItem[]> {
    const now = new Date().toISOString();
    const page = await this.pool.getPage('firefox');

    try {
      // Navigate to X/Twitter explore trending page
      await page.goto('https://x.com/explore/tabs/trending', {
        waitUntil: 'domcontentloaded',
        timeout: config.browser.defaultTimeout,
      });

      await humanDelay(2000, 4000);

      // Wait for trends to load — try multiple selectors since X changes DOM often
      const selectors = [
        '[data-testid="trend"]',
        '[data-testid="cellInnerDiv"]',
        'div[aria-label="Timeline: Explore"] > div > div',
      ];

      let trendElements = null;
      for (const sel of selectors) {
        try {
          await page.waitForSelector(sel, { timeout: 10_000 });
          trendElements = await page.$$(sel);
          if (trendElements.length > 0) break;
        } catch {
          continue;
        }
      }

      if (!trendElements || trendElements.length === 0) {
        this.log.warn('No trend elements found on Twitter explore page');
        return [];
      }

      const items: SourceItem[] = [];

      for (const el of trendElements.slice(0, 30)) {
        try {
          const textContent = await el.textContent();
          if (!textContent) continue;

          // Parse trend text — typically: category + trend name + tweet count
          const lines = textContent.split('\n').map(l => l.trim()).filter(Boolean);
          if (lines.length < 2) continue;

          // Find the most likely trend name (usually the longest meaningful line)
          let trendName = '';
          let tweetCount = 0;

          for (const line of lines) {
            // Check for tweet count patterns like "50.2K posts" or "Trending"
            const countMatch = line.match(/([\d,.]+)\s*([KMB])?\s*(posts|tweets|Xers)/i);
            if (countMatch) {
              tweetCount = this.parseCount(countMatch[1], countMatch[2]);
              continue;
            }
            // Skip category labels
            if (/^(trending|entertainment|sports|politics|business|technology)/i.test(line)) continue;
            if (/^\d+\s*·/.test(line)) continue;

            // This is likely the trend name
            if (line.length > trendName.length && line.length < 100) {
              trendName = line;
            }
          }

          if (!trendName) continue;

          const isHashtag = trendName.startsWith('#');
          const searchQuery = encodeURIComponent(trendName);

          items.push({
            source: 'twitter',
            source_id: `tw-${Buffer.from(trendName).toString('base64url').slice(0, 20)}`,
            source_url: `https://x.com/search?q=${searchQuery}&src=trend_click`,
            title: trendName,
            description: `Trending on X: ${trendName}`,
            engagement_count: tweetCount,
            timestamp: now,
            scraped_at: now,
            content_type: 'text',
            hashtags: isHashtag ? [trendName] : undefined,
          });
        } catch (err) {
          // Skip individual trend parsing errors
          continue;
        }
      }

      return items;
    } finally {
      await page.close();
    }
  }

  private parseCount(num: string, suffix?: string): number {
    const base = parseFloat(num.replace(/,/g, ''));
    if (!suffix) return base;
    switch (suffix.toUpperCase()) {
      case 'K': return base * 1_000;
      case 'M': return base * 1_000_000;
      case 'B': return base * 1_000_000_000;
      default: return base;
    }
  }
}
