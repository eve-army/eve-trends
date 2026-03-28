import type { TrendCluster, ContentType } from '../types/trend.js';

const MEME_SUBREDDITS = new Set([
  'memes', 'dankmemes', 'me_irl', 'meirl', 'wholesomememes', 'adviceanimals',
  'funny', 'shitposting', 'okbuddyretard', 'surrealmemes', 'terriblefacebookmemes',
  'meme', 'comedyheaven', 'bonehurtingjuice',
]);

const MEME_PHRASE_PATTERNS = [
  /^nobody:/i,
  /^no one:/i,
  /\bpov[:\s]/i,
  /^me when\b/i,
  /^when you\b/i,
  /^that feeling when\b/i,
  /^mfw\b/i,
  /^tfw\b/i,
  /\bwait until you see\b/i,
  /\bchange my mind\b/i,
  /\bam i the only one\b/i,
  /\bone does not simply\b/i,
  /\bi too am\b/i,
  /\bstarter pack\b/i,
  /\bvirgin vs chad\b/i,
  /\bdistracted boyfriend\b/i,
  /\bdrake\b.*\b(yes|no)\b/i,
  /\bbrain expand/i,
];

export interface MemeDetectionResult {
  is_meme: boolean;
  confidence: number;
  content_type: ContentType;
}

/**
 * Heuristic meme detection based on:
 * - Content from known meme subreddits
 * - Image-heavy content
 * - Meme phrase patterns in titles
 * - Cross-platform visual content (Reddit images + TikTok videos)
 */
export function detectMeme(cluster: TrendCluster): MemeDetectionResult {
  let score = 0;
  const items = cluster.items;

  // Signal 1: Items from meme subreddits
  const memeSubredditItems = items.filter(
    i => i.subreddit && MEME_SUBREDDITS.has(i.subreddit.toLowerCase()),
  );
  if (memeSubredditItems.length > 0) {
    score += 0.4 * (memeSubredditItems.length / items.length);
  }

  // Signal 2: Image-heavy content
  const imageItems = items.filter(
    i => i.content_type === 'image' || (i.image_urls && i.image_urls.length > 0),
  );
  const imageRatio = items.length > 0 ? imageItems.length / items.length : 0;
  if (imageRatio > 0.5) {
    score += 0.25;
  }

  // Signal 3: Meme phrase patterns in titles
  const hasMemePhrase = items.some(item =>
    MEME_PHRASE_PATTERNS.some(pattern => pattern.test(item.title)),
  );
  if (hasMemePhrase) {
    score += 0.3;
  }

  // Signal 4: Cross-platform visual content (images on Reddit + videos on TikTok)
  const hasRedditImages = items.some(i => i.source === 'reddit' && i.content_type === 'image');
  const hasTikTokVideos = items.some(i => i.source === 'tiktok');
  if (hasRedditImages && hasTikTokVideos) {
    score += 0.2;
  }

  // Signal 5: TikTok-only trends with high engagement are likely memes
  const tiktokItems = items.filter(i => i.source === 'tiktok');
  if (tiktokItems.length > 0 && tiktokItems.length === items.length) {
    score += 0.15;
  }

  const isMeme = score >= 0.4;

  // Determine content type
  let contentType: ContentType = 'mixed';
  const videoItems = items.filter(i => i.content_type === 'video');
  if (isMeme) {
    contentType = 'meme';
  } else if (imageItems.length > items.length / 2) {
    contentType = 'image';
  } else if (videoItems.length > items.length / 2) {
    contentType = 'video';
  } else if (items.every(i => i.content_type === 'text')) {
    contentType = 'text';
  }

  return {
    is_meme: isMeme,
    confidence: Math.min(1.0, score),
    content_type: contentType,
  };
}
