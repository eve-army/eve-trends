export type SourceName = 'twitter' | 'reddit' | 'hackernews' | 'google_trends' | 'tiktok';
export type ContentType = 'text' | 'image' | 'video' | 'meme' | 'mixed';
export type TrendDirection = 'new' | 'stable' | 'increasing' | 'decreasing';
export type Sentiment = 'Positive' | 'Negative' | 'Mixed' | 'Neutral';

/** Raw item produced by each scraper */
export interface SourceItem {
  source: SourceName;
  source_id: string;
  source_url: string;
  title: string;
  description?: string;
  engagement_count: number;
  comment_count?: number;
  timestamp: string;       // ISO 8601 — when content was posted
  scraped_at: string;      // ISO 8601 — when we scraped it
  content_type: ContentType;
  image_urls?: string[];
  hashtags?: string[];
  subreddit?: string;
  raw_heat?: number;       // Platform-specific rank if available
}

/** Source breakdown entry per platform */
export interface SourceBreakdown {
  count: number;
  top_url: string;
  engagement: number;
}

/** Final API-served trend after pipeline processing */
export interface TrendItem {
  id: string;
  trend_name: string;
  summary: string;
  heat_score: number;                            // 2–8
  sentiment: Sentiment;
  cluster_id: number;
  sources: SourceName[];
  source_url: string;                            // best canonical URL
  top_source_urls: string[];
  content_type: ContentType;
  is_meme: boolean;
  trend_direction: TrendDirection;
  cycle_start: string;                           // ISO 8601
  updated_at: string;                            // ISO 8601
  total_engagement: number;
  source_breakdown: Partial<Record<SourceName, SourceBreakdown>>;
}

/** Internal cluster representation used by the pipeline */
export interface TrendCluster {
  cluster_id: number;
  items: SourceItem[];
  centroid_title: string;        // representative title (highest engagement)
  sources: Set<SourceName>;
  created_at: string;            // ISO 8601
  last_updated: string;          // ISO 8601
  total_engagement: number;
  heat_score: number;
  previous_heat_score?: number;  // for direction tracking
}
