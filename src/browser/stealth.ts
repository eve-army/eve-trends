import type { LaunchOptions, BrowserContextOptions } from 'playwright';

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:134.0) Gecko/20100101 Firefox/134.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:134.0) Gecko/20100101 Firefox/134.0',
];

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1536, height: 864 },
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
];

const LOCALES = ['en-US', 'en-GB', 'en-CA', 'en-AU'];
const TIMEZONES = ['America/New_York', 'America/Chicago', 'America/Los_Angeles', 'America/Denver', 'Europe/London'];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function getStealthLaunchOptions(): LaunchOptions {
  return {
    headless: true,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--disable-features=IsolateOrigins,site-per-process',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-dev-shm-usage',
    ],
  };
}

export function getStealthContextOptions(): BrowserContextOptions {
  const viewport = pick(VIEWPORTS);
  return {
    userAgent: pick(USER_AGENTS),
    viewport,
    screen: viewport,
    locale: pick(LOCALES),
    timezoneId: pick(TIMEZONES),
    javaScriptEnabled: true,
    bypassCSP: false,
    ignoreHTTPSErrors: true,
  };
}

/** Add stealth scripts to a page to avoid detection */
export function getStealthScripts(): string[] {
  return [
    // Override navigator.webdriver
    `Object.defineProperty(navigator, 'webdriver', { get: () => undefined });`,
    // Override chrome.runtime to prevent detection
    `window.chrome = { runtime: {} };`,
    // Override permissions query
    `const originalQuery = window.navigator.permissions.query;
     window.navigator.permissions.query = (parameters) =>
       parameters.name === 'notifications'
         ? Promise.resolve({ state: Notification.permission })
         : originalQuery(parameters);`,
    // Override plugins to appear normal
    `Object.defineProperty(navigator, 'plugins', {
       get: () => [1, 2, 3, 4, 5],
     });`,
    // Override languages
    `Object.defineProperty(navigator, 'languages', {
       get: () => ['en-US', 'en'],
     });`,
  ];
}

/** Random delay to simulate human behavior */
export function humanDelay(minMs = 500, maxMs = 2000): Promise<void> {
  const delay = minMs + Math.random() * (maxMs - minMs);
  return new Promise(resolve => setTimeout(resolve, delay));
}
