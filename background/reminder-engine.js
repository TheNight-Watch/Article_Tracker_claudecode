import { STATUS } from '../shared/constants.js';
import { storage } from '../shared/storage.js';
import { queryArticles, parseNotionPage } from './notion-api.js';

const ALARM_PERIODIC = 'article-tracker-periodic';
const ALARM_DAILY = 'article-tracker-daily-digest';
const CACHE_TTL = 3600000; // 1 hour

/**
 * Initialize reminder alarms. Called on extension install/startup.
 */
export async function initReminders() {
  const settings = await storage.getReminderSettings();
  if (!settings.enabled) return;

  // Clear existing alarms to avoid duplicates on re-init
  await chrome.alarms.clear(ALARM_PERIODIC);
  await chrome.alarms.clear(ALARM_DAILY);

  // Periodic check every 4 hours
  chrome.alarms.create(ALARM_PERIODIC, { periodInMinutes: 240 });

  // Daily digest
  const nextDigest = getNextDigestTime(settings.dailyDigestHour);
  chrome.alarms.create(ALARM_DAILY, {
    when: nextDigest,
    periodInMinutes: 1440,
  });

  console.log('[Reminders] Initialized. Next digest at:', new Date(nextDigest).toLocaleString());
}

/**
 * Handle alarm event. Called from service worker.
 */
export async function handleAlarm(alarm) {
  const settings = await storage.getReminderSettings();
  if (!settings.enabled) return;

  // Check quiet hours
  if (isQuietHours(settings.quietHoursStart, settings.quietHoursEnd)) return;

  if (alarm.name === ALARM_PERIODIC) {
    await handlePeriodicCheck();
  } else if (alarm.name === ALARM_DAILY) {
    await handleDailyDigest();
  }
}

/**
 * Periodic check: calculate urgency and maybe notify.
 */
async function handlePeriodicCheck() {
  const articles = await getCachedUnreadArticles();
  if (!articles || articles.length === 0) return;

  const urgency = await calculateUrgency(articles);
  console.log(`[Reminders] Urgency: ${urgency.toFixed(2)}`);

  if (urgency >= 0.7) {
    const recommended = pickArticleToRecommend(articles);
    showNotification(
      `You have ${articles.length} unread articles`,
      recommended
        ? `Quick read: "${recommended.title}" (~${recommended.readTime}min)`
        : 'Open Article Tracker to catch up',
      recommended?.url
    );
  }
}

/**
 * Daily digest: always notify with a reading suggestion.
 */
async function handleDailyDigest() {
  const articles = await getCachedUnreadArticles();
  if (!articles || articles.length === 0) return;

  const recommended = pickArticleToRecommend(articles);
  const highValueCount = articles.filter((a) => a.valueScore >= 7).length;

  let body = `${articles.length} articles waiting.`;
  if (highValueCount > 0) {
    body += ` ${highValueCount} high-value.`;
  }
  if (recommended) {
    body += `\nSuggested: "${recommended.title}"`;
  }

  showNotification('Daily Reading Digest', body, recommended?.url);
}

/**
 * Three-factor urgency scoring algorithm.
 * Returns 0.0 - 1.0.
 * Improvement: uses real reading velocity from storage instead of proxy.
 */
async function calculateUrgency(unreadArticles) {
  if (unreadArticles.length === 0) return 0;

  // Factor 1: Backlog pressure (weight 0.5)
  const backlogScore = Math.min(unreadArticles.length / 20, 1.0);

  // Factor 2: Staleness (weight 0.3)
  const now = Date.now();
  const oldestSaved = Math.min(
    ...unreadArticles.map((a) => new Date(a.savedAt).getTime())
  );
  const oldestDays = (now - oldestSaved) / 86400000;
  const stalenessScore = Math.min(oldestDays / 14, 1.0);

  // Factor 3: Real reading velocity (weight 0.2)
  // Articles read per week — low velocity = high urgency signal
  const velocityPerWeek = await storage.getReadingVelocity();
  // If reading less than 1 article/week, velocity is low → high urgency
  const velocityScore = velocityPerWeek < 1 ? 0.9
    : velocityPerWeek < 3 ? 0.6
    : 0.3;

  return 0.5 * backlogScore + 0.3 * stalenessScore + 0.2 * velocityScore;
}

/**
 * Pick the best article to recommend for reading.
 * Priority: high value score → shortest read time → oldest.
 */
function pickArticleToRecommend(articles) {
  if (articles.length === 0) return null;

  // Sort: high value first, then short read time, then oldest
  const sorted = [...articles].sort((a, b) => {
    // High value articles first
    if ((b.valueScore || 0) !== (a.valueScore || 0)) {
      return (b.valueScore || 0) - (a.valueScore || 0);
    }
    // Short reads first (for quick wins)
    if ((a.readTime || 99) !== (b.readTime || 99)) {
      return (a.readTime || 99) - (b.readTime || 99);
    }
    // Oldest first
    return new Date(a.savedAt) - new Date(b.savedAt);
  });

  return sorted[0];
}

/**
 * Get unread articles, using cache if fresh enough.
 */
async function getCachedUnreadArticles() {
  const cache = await storage.getArticleCache();

  if (cache && Date.now() - cache.timestamp < CACHE_TTL) {
    return cache.data;
  }

  try {
    const result = await queryArticles({
      status: STATUS.UNREAD,
      sortBy: 'Saved At',
      sortDirection: 'descending',
      pageSize: 100,
    });

    const articles = result.results.map(parseNotionPage);
    await storage.setArticleCache(articles);
    return articles;
  } catch (err) {
    console.error('[Reminders] Failed to fetch articles:', err);
    return cache?.data || [];
  }
}

/**
 * Show a Chrome notification.
 */
function showNotification(title, body, url) {
  const notifId = `article-tracker-${Date.now()}`;

  chrome.notifications.create(notifId, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('assets/icons/icon-128.png'),
    title,
    message: body,
    buttons: url ? [{ title: 'Read Now' }] : [],
    priority: 1,
  });

  // Handle notification click
  if (url) {
    const handler = (clickedId) => {
      if (clickedId === notifId) {
        chrome.tabs.create({ url });
        chrome.notifications.onClicked.removeListener(handler);
      }
    };
    chrome.notifications.onClicked.addListener(handler);

    // Handle button click
    const buttonHandler = (clickedId, buttonIndex) => {
      if (clickedId === notifId && buttonIndex === 0) {
        chrome.tabs.create({ url });
        chrome.notifications.onButtonClicked.removeListener(buttonHandler);
      }
    };
    chrome.notifications.onButtonClicked.addListener(buttonHandler);
  }
}

/**
 * Calculate next digest time.
 */
function getNextDigestTime(hour) {
  const now = new Date();
  const next = new Date(now);
  next.setHours(hour, 0, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next.getTime();
}

/**
 * Check if current time is within quiet hours.
 */
function isQuietHours(start, end) {
  const hour = new Date().getHours();
  if (start < end) {
    return hour >= start && hour < end;
  }
  // Wraps midnight (e.g., 22-8)
  return hour >= start || hour < end;
}
