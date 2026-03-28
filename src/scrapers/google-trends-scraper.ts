import { BaseScraper } from './base-scraper.js';
import { config } from '../config.js';
import type { SourceItem, SourceName } from '../types/trend.js';
import type { BrowserPool } from '../browser/pool.js';
import { humanDelay } from '../browser/stealth.js';

export class GoogleTrendsScraper extends BaseScraper {
  readonly source: SourceName = 'google_trends';
  readonly intervalMs = config.scrapers.google_trends.intervalMs;

  private pool: BrowserPool;

  constructor(store: ConstructorParameters<typeof BaseScraper>[0], pool: BrowserPool) {
    super(store);
    this.pool = pool;
  }

  protected async scrape(): Promise<SourceItem[]> {
    const now = new Date().toISOString();
    const page = await this.pool.getPage('chromium');

    try {
      await page.goto('https://trends.google.com/trending?geo=US', {
        waitUntil: 'domcontentloaded',
        timeout: config.browser.defaultTimeout,
      });

      await humanDelay(3000, 5000);

      // Scroll to trigger lazy loading
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
      await humanDelay(1000, 2000);

      // Google Trends uses various table/card layouts — try multiple approaches
      const items: SourceItem[] = [];

      // Approach 1: Try to find trending search rows in the table
      const rows = await page.$$('table tbody tr, [class*="trending"] [class*="item"], .feed-list-wrapper md-list-item');

      if (rows.length > 0) {
        for (const row of rows.slice(0, 30)) {
          try {
            const text = await row.textContent();
            if (!text) continue;

            const parts = text.split('\n').map(s => s.trim()).filter(Boolean);
            if (parts.length === 0) continue;

            // First meaningful part is usually the trend name
            let trendName = '';
            let volume = 0;

            for (const part of parts) {
              const volMatch = part.match(/([\d,.]+)\s*([KMB])\+?\s*(searches)?/i);
              if (volMatch) {
                volume = this.parseVolume(volMatch[1], volMatch[2]);
                continue;
              }
              if (!trendName && part.length > 2 && part.length < 100 && !/^\d+$/.test(part)) {
                trendName = part;
              }
            }

            if (!trendName) continue;

            items.push({
              source: 'google_trends',
              source_id: `gt-${Buffer.from(trendName).toString('base64url').slice(0, 20)}`,
              source_url: `https://trends.google.com/trends/explore?q=${encodeURIComponent(trendName)}&geo=US`,
              title: trendName,
              description: volume > 0 ? `${trendName} — ${this.formatVolume(volume)} searches` : trendName,
              engagement_count: volume,
              timestamp: now,
              scraped_at: now,
              content_type: 'text',
            });
          } catch {
            continue;
          }
        }
      }

      // Approach 2: Fallback — extract all visible text and parse trend patterns
      if (items.length === 0) {
        this.log.warn('Primary selectors failed, trying text extraction fallback');

        const allText = await page.evaluate(() => document.body.innerText);
        const lines = allText.split('\n').map(l => l.trim()).filter(l => l.length > 3 && l.length < 80);

        // Look for lines that look like trend names (not navigation/UI text)
        const skipPatterns = /^(home|explore|trending|sign in|google|privacy|terms|help|about|search|settings)/i;

        for (const line of lines.slice(0, 50)) {
          if (skipPatterns.test(line)) continue;
          if (/^\d+$/.test(line)) continue;

          items.push({
            source: 'google_trends',
            source_id: `gt-${Buffer.from(line).toString('base64url').slice(0, 20)}`,
            source_url: `https://trends.google.com/trends/explore?q=${encodeURIComponent(line)}&geo=US`,
            title: line,
            engagement_count: 0,
            timestamp: now,
            scraped_at: now,
            content_type: 'text',
          });
        }
      }

      return items;
    } finally {
      await page.close();
    }
  }

  private parseVolume(num: string, suffix: string): number {
    const base = parseFloat(num.replace(/,/g, ''));
    switch (suffix.toUpperCase()) {
      case 'K': return base * 1_000;
      case 'M': return base * 1_000_000;
      case 'B': return base * 1_000_000_000;
      default: return base;
    }
  }

  private formatVolume(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
  }
}
