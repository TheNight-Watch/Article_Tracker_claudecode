// Article status values (3-state model: Unread → Reading → Archived)
export const STATUS = {
  UNREAD: 'Unread',
  READING: 'Reading',
  ARCHIVED: 'Archived',
};

// Novelty levels from AI assessment
export const NOVELTY = {
  BREAKTHROUGH: 'Breakthrough',
  INSIGHTFUL: 'Insightful',
  INFORMATIVE: 'Informative',
  CONVENTIONAL: 'Conventional',
  REDUNDANT: 'Redundant',
};

// Priority auto-mapped from value score
export const PRIORITY = {
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
};

// Categories for articles
export const CATEGORIES = [
  'Tech', 'Science', 'Business', 'Design', 'Culture',
  'Health', 'Opinion', 'Tutorial', 'News', 'Other',
];

// Default tag options
export const DEFAULT_TAGS = [
  'tech', 'science', 'business', 'design', 'tutorial',
  'opinion', 'news', 'culture', 'health', 'ai', 'programming',
  'startup', 'product', 'ux', 'data',
];

// Novelty level color mapping (for UI badges)
export const NOVELTY_COLORS = {
  [NOVELTY.BREAKTHROUGH]: '#7C3AED',
  [NOVELTY.INSIGHTFUL]: '#2563EB',
  [NOVELTY.INFORMATIVE]: '#10B981',
  [NOVELTY.CONVENTIONAL]: '#F59E0B',
  [NOVELTY.REDUNDANT]: '#9CA3AF',
};

// Value score → priority mapping
export function scoreToPriority(score) {
  if (score >= 8) return PRIORITY.HIGH;
  if (score >= 5) return PRIORITY.MEDIUM;
  return PRIORITY.LOW;
}

// Value score → color
export function scoreToColor(score) {
  if (score >= 8) return '#10B981';
  if (score >= 5) return '#F59E0B';
  return '#9CA3AF';
}

// Average reading speed (words per minute)
export const READING_SPEED_WPM = 238;

// Gemini API config
export const GEMINI_MODEL = 'gemini-3-flash-preview';
export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

// Notion API config
export const NOTION_API_VERSION = '2022-06-28';
export const NOTION_BASE_URL = 'https://api.notion.com/v1';

// Storage keys
export const STORAGE_KEYS = {
  NOTION_TOKEN: 'notionToken',
  NOTION_DB_ID: 'notionDatabaseId',
  GEMINI_API_KEY: 'geminiApiKey',
  USER_PROFILE: 'userProfile',
  USER_FEEDBACK: 'userFeedback',
  PENDING_SUMMARIES: 'pendingSummaries',
  ARTICLE_CACHE: 'articleCache',
  REMINDER_SETTINGS: 'reminderSettings',
  READ_EVENTS: 'readEvents',
  ARTICLE_NOTES: 'articleNotes',
};

// Expertise areas for user profile
export const EXPERTISE_AREAS = [
  'AI / ML', 'Web Dev', 'Mobile', 'Backend', 'DevOps',
  'Design', 'Product', 'Business', 'Data Science', 'Security',
  'Blockchain', 'Biotech', 'Hardware', 'Robotics', 'Climate',
];

// Novelty level display labels
export const NOVELTY_LEVELS = Object.values(NOVELTY);

// Message types between extension components
export const MSG = {
  EXTRACT_ARTICLE: 'EXTRACT_ARTICLE',
  SAVE_ARTICLE: 'SAVE_ARTICLE',
  SAVE_COMPLETE: 'SAVE_COMPLETE',
  ASSESSMENT_COMPLETE: 'ASSESSMENT_COMPLETE',
  SUMMARY_COMPLETE: 'SUMMARY_COMPLETE',
  QUERY_ARTICLES: 'QUERY_ARTICLES',
  ARTICLE_SAVED: 'ARTICLE_SAVED',
  ARTICLE_UPDATED: 'ARTICLE_UPDATED',
  UPDATE_STATUS: 'UPDATE_STATUS',
  GET_STATS: 'GET_STATS',
  TEST_NOTION: 'TEST_NOTION',
  TEST_GEMINI: 'TEST_GEMINI',
  CREATE_DATABASE: 'CREATE_DATABASE',
  SETTINGS_UPDATED: 'SETTINGS_UPDATED',
  TOGGLE_FAVORITE: 'TOGGLE_FAVORITE',
  CHECK_DUPLICATE: 'CHECK_DUPLICATE',
  VALIDATE_CONNECTION: 'VALIDATE_CONNECTION',
  GET_QUEUE_STATUS: 'GET_QUEUE_STATUS',
  ERROR: 'ERROR',
  // New in v2
  OPEN_SIDEPANEL: 'OPEN_SIDEPANEL',
  REFRESH_ARTICLES: 'REFRESH_ARTICLES',
  LEARN_PREFERENCES: 'LEARN_PREFERENCES',
  // New in v3 — reading flow
  SYNC_TO_NOTION: 'SYNC_TO_NOTION',
  SAVE_NOTES: 'SAVE_NOTES',
  NOT_INTERESTED: 'NOT_INTERESTED',
};
