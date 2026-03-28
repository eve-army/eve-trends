import type { SourceItem, SourceName } from '../types/trend.js';
import type { TrendStore } from '../store/trend-store.js';
import { logger } from '../util/logger.js';

export abstract class BaseScraper {
  abstract readonly source: SourceName;
  abstract readonly intervalMs: number;

  protected store: TrendStore;
  private _log: typeof logger | null = null;

  protected get log(): typeof logger {
    if (!this._log) {
      this._log = logger.child({ scraper: this.source });
    }
    return this._log;
  }

  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private consecutiveFailures = 0;
  private maxBackoffMs = 30 * 60_000; // 30 minutes

  constructor(store: TrendStore) {
    this.store = store;
  }

  async start(): Promise<void> {
    this.running = true;
    this.log.info('Starting scraper (interval: %dms)', this.intervalMs);
    // Run first scrape immediately
    await this.runOnce();
    this.scheduleNext();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.log.info('Scraper stopped');
  }

  private scheduleNext(): void {
    if (!this.running) return;

    // Exponential backoff on consecutive failures
    const backoff = this.consecutiveFailures > 0
      ? Math.min(this.maxBackoffMs, this.intervalMs * Math.pow(2, this.consecutiveFailures))
      : this.intervalMs;

    // Add jitter (±10%)
    const jitter = backoff * 0.1 * (Math.random() * 2 - 1);
    const delay = Math.round(backoff + jitter);

    this.timer = setTimeout(async () => {
      await this.runOnce();
      this.scheduleNext();
    }, delay);
  }

  private async runOnce(): Promise<void> {
    const start = Date.now();
    try {
      const items = await this.scrape();
      const elapsed = Date.now() - start;

      if (items.length > 0) {
        this.store.ingest(items);
      }

      this.consecutiveFailures = 0;
      this.log.info('Scraped %d items in %dms', items.length, elapsed);
    } catch (err) {
      this.consecutiveFailures++;
      const elapsed = Date.now() - start;
      this.log.error(
        { err, consecutiveFailures: this.consecutiveFailures, elapsed },
        'Scrape failed',
      );
    }
  }

  protected abstract scrape(): Promise<SourceItem[]>;
}
