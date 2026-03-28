import { chromium, firefox, type Browser, type BrowserContext, type Page } from 'playwright';
import { getStealthLaunchOptions, getStealthContextOptions, getStealthScripts } from './stealth.js';
import { logger } from '../util/logger.js';

interface PoolEntry {
  browser: Browser;
  context: BrowserContext;
  useCount: number;
  engine: 'chromium' | 'firefox';
}

export class BrowserPool {
  private entries: PoolEntry[] = [];
  private recycleAfter: number;
  private initialized = false;
  private log = logger.child({ component: 'browser-pool' });

  constructor(recycleAfter = 50) {
    this.recycleAfter = recycleAfter;
  }

  async init(): Promise<void> {
    if (this.initialized) return;

    try {
      // Launch one Chromium and one Firefox browser
      const [chromiumBrowser, firefoxBrowser] = await Promise.all([
        chromium.launch(getStealthLaunchOptions()),
        firefox.launch({ headless: true }),
      ]);

      const [chromiumCtx, firefoxCtx] = await Promise.all([
        chromiumBrowser.newContext(getStealthContextOptions()),
        firefoxBrowser.newContext(getStealthContextOptions()),
      ]);

      this.entries.push(
        { browser: chromiumBrowser, context: chromiumCtx, useCount: 0, engine: 'chromium' },
        { browser: firefoxBrowser, context: firefoxCtx, useCount: 0, engine: 'firefox' },
      );

      this.initialized = true;
      this.log.info('Browser pool initialized (chromium + firefox)');
    } catch (err) {
      this.log.error({ err }, 'Failed to initialize browser pool');
      throw err;
    }
  }

  /** Get a new page from the pool. Caller must close the page when done. */
  async getPage(preferEngine?: 'chromium' | 'firefox'): Promise<Page> {
    if (!this.initialized) await this.init();

    let entry = preferEngine
      ? this.entries.find(e => e.engine === preferEngine)
      : this.entries[0];

    if (!entry) entry = this.entries[0];
    if (!entry) throw new Error('No browsers available in pool');

    // Recycle context if needed
    if (entry.useCount >= this.recycleAfter) {
      await this.recycleEntry(entry);
    }

    entry.useCount++;
    const page = await entry.context.newPage();

    // Inject stealth scripts
    for (const script of getStealthScripts()) {
      await page.addInitScript(script);
    }

    return page;
  }

  private async recycleEntry(entry: PoolEntry): Promise<void> {
    this.log.info('Recycling %s context (used %d times)', entry.engine, entry.useCount);
    await entry.context.close();
    entry.context = await entry.browser.newContext(getStealthContextOptions());
    entry.useCount = 0;
  }

  async close(): Promise<void> {
    for (const entry of this.entries) {
      await entry.context.close().catch(() => {});
      await entry.browser.close().catch(() => {});
    }
    this.entries = [];
    this.initialized = false;
    this.log.info('Browser pool closed');
  }
}
