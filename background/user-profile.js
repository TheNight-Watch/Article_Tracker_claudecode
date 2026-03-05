import { storage } from '../shared/storage.js';

/**
 * Get the user profile, or return a default if not configured.
 */
export async function getProfile() {
  const profile = await storage.getUserProfile();
  return profile || {
    role: '',
    expertise: {},
    familiarTopics: '',
    learnedPreferences: '',
    isConfigured: false,
  };
}

/**
 * Save the user profile.
 */
export async function saveProfile(profile) {
  return storage.setUserProfile({ ...profile, isConfigured: true });
}

/**
 * Track implicit feedback when user reads or archives an article.
 *
 * @param {'read'|'archived_unread'|'favorited'|'not_interested'} action
 * @param {object} articleMeta - { title, category, tags, valueScore, source }
 */
export async function trackFeedback(action, articleMeta) {
  await storage.addUserFeedback({
    action,
    title: articleMeta.title || '',
    category: articleMeta.category || '',
    tags: articleMeta.tags || [],
    valueScore: articleMeta.valueScore || 0,
    source: articleMeta.source || '',
  });

  // Check if we should regenerate learned preferences
  const feedback = await storage.getUserFeedback();
  if (feedback.length > 0 && feedback.length % 50 === 0) {
    // Every 50 feedback entries, flag for preference learning
    await storage.set('needsPreferenceLearning', true);
  }
}

/**
 * Generate a learned preference summary from feedback history.
 * This should be called with the Gemini API when flagged.
 */
export function buildPreferenceLearningPrompt(feedback) {
  const readArticles = feedback.filter((f) => f.action === 'read');
  const archivedArticles = feedback.filter((f) => f.action === 'archived_unread');
  const favoritedArticles = feedback.filter((f) => f.action === 'favorited');
  const notInterestedArticles = feedback.filter((f) => f.action === 'not_interested');

  const readSummary = readArticles
    .slice(-30)
    .map((f) => `- "${f.title}" [${f.category}] score:${f.valueScore}`)
    .join('\n');

  const archivedSummary = archivedArticles
    .slice(-20)
    .map((f) => `- "${f.title}" [${f.category}] score:${f.valueScore}`)
    .join('\n');

  const favSummary = favoritedArticles
    .slice(-10)
    .map((f) => `- "${f.title}" [${f.category}] score:${f.valueScore}`)
    .join('\n');

  const notInterestedSummary = notInterestedArticles
    .slice(-20)
    .map((f) => `- "${f.title}" [${f.category}] score:${f.valueScore}`)
    .join('\n');

  return `Based on this user's reading behavior, create a brief profile summary (3-5 sentences) describing their interests, preferences, and knowledge level.

## Articles they READ (valued):
${readSummary || 'None yet'}

## Articles they ARCHIVED WITHOUT READING (skipped):
${archivedSummary || 'None yet'}

## Articles they FAVORITED (loved):
${favSummary || 'None yet'}

## Articles they explicitly marked NOT INTERESTED (strong negative signal):
${notInterestedSummary || 'None yet'}

Respond in JSON: { "learnedPreferences": "..." }`;
}
