import { BaseScraper } from './base-scraper.js';
import { config } from '../config.js';
import type { SourceItem, SourceName, ContentType } from '../types/trend.js';
import type { BrowserPool } from '../browser/pool.js';
import { humanDelay } from '../browser/stealth.js';

export class TikTokScraper extends BaseScraper {
  readonly source: SourceName = 'tiktok';
  readonly intervalMs = config.scrapers.tiktok.intervalMs;

  private pool: BrowserPool;

  constructor(store: ConstructorParameters<typeof BaseScraper>[0], pool: BrowserPool) {
    super(store);
    this.pool = pool;
  }

  protected async scrape(): Promise<SourceItem[]> {
    const now = new Date().toISOString();
    const page = await this.pool.getPage('chromium');

    try {
      // TikTok's discover page shows trending hashtags and content
      await page.goto('https://www.tiktok.com/discover', {
        waitUntil: 'domcontentloaded',
        timeout: config.browser.defaultTimeout,
      });

      await humanDelay(3000, 6000);

      // Dismiss any modals/cookie banners
      try {
        const dismissBtn = await page.$('button[data-e2e="cookie-banner-close"], [class*="cookie"] button, [class*="modal-close"]');
        if (dismissBtn) await dismissBtn.click();
        await humanDelay(500, 1000);
      } catch {
        // No banner to dismiss
      }

      const items: SourceItem[] = [];

      // Try to find trending hashtag cards/sections
      const cardSelectors = [
        '[data-e2e="discover-item"]',
        '[class*="DivDiscoverCard"]',
        'a[href*="/tag/"]',
        '[class*="trending"]',
      ];

      let cards: any[] = [];
      for (const sel of cardSelectors) {
        cards = await page.$$(sel);
        if (cards.length > 0) break;
      }

      if (cards.length > 0) {
        for (const card of cards.slice(0, 20)) {
          try {
            const text = await card.textContent();
            const href = await card.getAttribute('href');
            if (!text) continue;

            const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
            let trendName = '';
            let viewCount = 0;

            for (const line of lines) {
              // Look for view counts: "1.2M views", "500K videos"
              const viewMatch = line.match(/([\d,.]+)\s*([KMB])?\s*(views|videos|posts)/i);
              if (viewMatch) {
                viewCount = this.parseCount(viewMatch[1], viewMatch[2]);
                continue;
              }
              // Hashtag names often start with #
              if ((line.startsWith('#') || line.length > 2) && line.length < 80 && !trendName) {
                trendName = line;
              }
            }

            if (!trendName) continue;

            const isHashtag = trendName.startsWith('#');
            const tag = isHashtag ? trendName.slice(1) : trendName;
            const sourceUrl = href
              ? (href.startsWith('http') ? href : `https://www.tiktok.com${href}`)
              : `https://www.tiktok.com/tag/${encodeURIComponent(tag)}`;

            items.push({
              source: 'tiktok',
              source_id: `tt-${Buffer.from(trendName).toString('base64url').slice(0, 20)}`,
              source_url: sourceUrl,
              title: trendName,
              description: viewCount > 0 ? `${trendName} — ${this.formatCount(viewCount)} views on TikTok` : `Trending on TikTok: ${trendName}`,
              engagement_count: viewCount,
              timestamp: now,
              scraped_at: now,
              content_type: 'video' as ContentType,
              hashtags: isHashtag ? [trendName] : undefined,
            });
          } catch {
            continue;
          }
        }
      }

      // Fallback: extract text-based trends from the page
      if (items.length === 0) {
        this.log.warn('Primary selectors failed, trying text extraction fallback');

        const links = await page.$$eval('a[href*="/tag/"]', (els: HTMLAnchorElement[]) =>
          els.map(el => ({
            text: el.textContent?.trim() ?? '',
            href: el.href,
          })),
        );

        for (const link of links.slice(0, 20)) {
          if (!link.text || link.text.length < 2) continue;

          items.push({
            source: 'tiktok',
            source_id: `tt-${Buffer.from(link.text).toString('base64url').slice(0, 20)}`,
            source_url: link.href,
            title: link.text.startsWith('#') ? link.text : `#${link.text}`,
            engagement_count: 0,
            timestamp: now,
            scraped_at: now,
            content_type: 'video',
          });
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

  private formatCount(n: number): string {
    if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
  }
}
