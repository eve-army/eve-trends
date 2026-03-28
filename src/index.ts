import { TrendStore } from './store/trend-store.js';
import { startServer } from './api/server.js';
import { BrowserPool } from './browser/pool.js';
import { HackerNewsScraper } from './scrapers/hackernews-scraper.js';
import { RedditScraper } from './scrapers/reddit-scraper.js';
import { TwitterScraper } from './scrapers/twitter-scraper.js';
import { GoogleTrendsScraper } from './scrapers/google-trends-scraper.js';
import { TikTokScraper } from './scrapers/tiktok-scraper.js';
import { config } from './config.js';
import { logger } from './util/logger.js';
import type { BaseScraper } from './scrapers/base-scraper.js';

async function main() {
  logger.info('Starting eve-trends...');

  // Initialize store
  const store = new TrendStore();
  store.start();

  // Initialize browser pool (shared by browser-based scrapers)
  const pool = new BrowserPool(config.browser.recycleAfter);

  // Determine which scrapers need the browser
  const needsBrowser =
    config.scrapers.twitter.enabled ||
    config.scrapers.google_trends.enabled ||
    config.scrapers.tiktok.enabled;

  if (needsBrowser) {
    try {
      await pool.init();
    } catch (err) {
      logger.warn({ err }, 'Browser pool failed to init — browser-based scrapers will be disabled');
    }
  }

  // Initialize scrapers
  const scrapers: BaseScraper[] = [];

  if (config.scrapers.hackernews.enabled) {
    scrapers.push(new HackerNewsScraper(store));
  }
  if (config.scrapers.reddit.enabled) {
    scrapers.push(new RedditScraper(store));
  }
  if (config.scrapers.twitter.enabled) {
    scrapers.push(new TwitterScraper(store, pool));
  }
  if (config.scrapers.google_trends.enabled) {
    scrapers.push(new GoogleTrendsScraper(store, pool));
  }
  if (config.scrapers.tiktok.enabled) {
    scrapers.push(new TikTokScraper(store, pool));
  }

  // Start all scrapers (non-blocking — each runs its own loop)
  for (const scraper of scrapers) {
    scraper.start().catch(err => {
      logger.error({ err, scraper: scraper.source }, 'Failed to start scraper');
    });
  }

  // Start API server
  await startServer(store);

  // Graceful shutdown
  const shutdown = async () => {
    logger.info('Shutting down...');
    for (const scraper of scrapers) {
      scraper.stop();
    }
    store.stop();
    await pool.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch(err => {
  logger.fatal({ err }, 'Fatal error');
  process.exit(1);
});
