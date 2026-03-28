export const config = {
  api: {
    port: Number(process.env.PORT ?? 3000),
    host: process.env.HOST ?? '0.0.0.0',
  },
  scrapers: {
    twitter:       { enabled: process.env.TWITTER_ENABLED !== 'false',       intervalMs: 60_000 },
    reddit:        { enabled: process.env.REDDIT_ENABLED !== 'false',        intervalMs: 30_000 },
    hackernews:    { enabled: process.env.HACKERNEWS_ENABLED !== 'false',    intervalMs: 60_000 },
    google_trends: { enabled: process.env.GOOGLE_TRENDS_ENABLED !== 'false', intervalMs: 120_000 },
    tiktok:        { enabled: process.env.TIKTOK_ENABLED !== 'false',        intervalMs: 120_000 },
  },
  browser: {
    poolSize: 5,
    recycleAfter: 50,
    headless: true,
    defaultTimeout: 30_000,
  },
  pipeline: {
    tickIntervalMs: 1_000,
    clusterSimilarityThreshold: 0.3,
    clusterExpiryMs: 6 * 3600_000,
    heatScoreMin: 2,
    heatScoreMax: 8,
  },
  db: {
    path: process.env.DB_PATH ?? './data/eve-trends.db',
    retentionHours: 24,
  },
} as const;
