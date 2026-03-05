import { STORAGE_KEYS } from './constants.js';

/**
 * Typed wrapper around chrome.storage.local.
 */
export const storage = {
  async get(key) {
    const result = await chrome.storage.local.get(key);
    return result[key] ?? null;
  },

  async set(key, value) {
    await chrome.storage.local.set({ [key]: value });
  },

  async remove(key) {
    await chrome.storage.local.remove(key);
  },

  // Notion token
  async getNotionToken() {
    return this.get(STORAGE_KEYS.NOTION_TOKEN);
  },

  async setNotionToken(token) {
    return this.set(STORAGE_KEYS.NOTION_TOKEN, token);
  },

  // Notion database ID
  async getNotionDbId() {
    return this.get(STORAGE_KEYS.NOTION_DB_ID);
  },

  async setNotionDbId(id) {
    return this.set(STORAGE_KEYS.NOTION_DB_ID, id);
  },

  // Gemini API key
  async getGeminiKey() {
    return this.get(STORAGE_KEYS.GEMINI_API_KEY);
  },

  async setGeminiKey(key) {
    return this.set(STORAGE_KEYS.GEMINI_API_KEY, key);
  },

  // User profile
  async getUserProfile() {
    return this.get(STORAGE_KEYS.USER_PROFILE);
  },

  async setUserProfile(profile) {
    return this.set(STORAGE_KEYS.USER_PROFILE, profile);
  },

  // User feedback history
  async getUserFeedback() {
    return (await this.get(STORAGE_KEYS.USER_FEEDBACK)) || [];
  },

  async addUserFeedback(feedback) {
    const existing = await this.getUserFeedback();
    existing.push({ ...feedback, timestamp: Date.now() });
    // Keep last 200 feedback entries
    if (existing.length > 200) existing.splice(0, existing.length - 200);
    return this.set(STORAGE_KEYS.USER_FEEDBACK, existing);
  },

  // Pending summaries queue
  async getPendingSummaries() {
    return (await this.get(STORAGE_KEYS.PENDING_SUMMARIES)) || [];
  },

  async setPendingSummaries(queue) {
    return this.set(STORAGE_KEYS.PENDING_SUMMARIES, queue);
  },

  // Article cache (for side panel + reminders)
  async getArticleCache() {
    return this.get(STORAGE_KEYS.ARTICLE_CACHE);
  },

  async setArticleCache(data) {
    return this.set(STORAGE_KEYS.ARTICLE_CACHE, {
      data,
      timestamp: Date.now(),
    });
  },

  // Reminder settings
  async getReminderSettings() {
    return (await this.get(STORAGE_KEYS.REMINDER_SETTINGS)) || {
      enabled: true,
      dailyDigestHour: 9,
      quietHoursStart: 22,
      quietHoursEnd: 8,
    };
  },

  async setReminderSettings(settings) {
    return this.set(STORAGE_KEYS.REMINDER_SETTINGS, settings);
  },

  /**
   * Record a read event timestamp for velocity calculation.
   * Keeps last 100 events.
   */
  async recordReadEvent() {
    const events = (await this.get(STORAGE_KEYS.READ_EVENTS)) || [];
    events.push(Date.now());
    // Keep last 100 read timestamps
    if (events.length > 100) events.splice(0, events.length - 100);
    return this.set(STORAGE_KEYS.READ_EVENTS, events);
  },

  // Article notes (local storage before Notion sync)
  async getNotes(pageId) {
    const allNotes = (await this.get(STORAGE_KEYS.ARTICLE_NOTES)) || {};
    return allNotes[pageId] || '';
  },

  async setNotes(pageId, text) {
    const allNotes = (await this.get(STORAGE_KEYS.ARTICLE_NOTES)) || {};
    allNotes[pageId] = text;
    return this.set(STORAGE_KEYS.ARTICLE_NOTES, allNotes);
  },

  async deleteNotes(pageId) {
    const allNotes = (await this.get(STORAGE_KEYS.ARTICLE_NOTES)) || {};
    delete allNotes[pageId];
    return this.set(STORAGE_KEYS.ARTICLE_NOTES, allNotes);
  },

  /**
   * Calculate reading velocity: articles read per week over the last 4 weeks.
   * Returns a number (can be fractional).
   */
  async getReadingVelocity() {
    const events = (await this.get(STORAGE_KEYS.READ_EVENTS)) || [];
    const fourWeeksAgo = Date.now() - 28 * 86400000;
    const recentEvents = events.filter((ts) => ts > fourWeeksAgo);
    // Average per week over the 4-week window
    return recentEvents.length / 4;
  },
};
