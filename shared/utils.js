import { READING_SPEED_WPM } from './constants.js';

/**
 * Extract domain name from URL.
 * "https://blog.example.com/post/123" → "blog.example.com"
 */
export function extractDomain(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/**
 * Estimate reading time in minutes from word count.
 */
export function estimateReadTime(wordCount) {
  return Math.max(1, Math.round(wordCount / READING_SPEED_WPM));
}

/**
 * Estimate word count from text content.
 */
export function countWords(text) {
  if (!text) return 0;
  // Handle both CJK and Latin text
  const cjkChars = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  const latinWords = text
    .replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, '')
    .split(/\s+/)
    .filter((w) => w.length > 0).length;
  // CJK characters: ~2 chars per "word" equivalent
  return latinWords + Math.round(cjkChars / 2);
}

/**
 * Truncate text to maxLength, ending at word boundary.
 */
export function truncate(text, maxLength = 200) {
  if (!text || text.length <= maxLength) return text;
  const truncated = text.slice(0, maxLength);
  const lastSpace = truncated.lastIndexOf(' ');
  return (lastSpace > maxLength * 0.7 ? truncated.slice(0, lastSpace) : truncated) + '...';
}

/**
 * Format date as relative time ("2 hours ago", "3 days ago").
 */
export function timeAgo(dateString) {
  const date = new Date(dateString);
  const now = Date.now();
  const diffMs = now - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 30) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

/**
 * Format ISO date to short display.
 */
export function formatDate(isoString) {
  if (!isoString) return '';
  return new Date(isoString).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Generate a Notion-safe date string (ISO 8601 date only).
 */
export function toNotionDate(date = new Date()) {
  return date.toISOString().split('T')[0];
}

/**
 * Delay for ms milliseconds.
 */
export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retry a function with exponential backoff.
 */
export async function retryWithBackoff(fn, maxRetries = 3, baseDelay = 1000) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt === maxRetries) throw err;
      const waitTime = baseDelay * Math.pow(2, attempt);
      await delay(waitTime);
    }
  }
}
