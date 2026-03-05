import { MSG, STATUS, NOTION_BASE_URL, NOTION_API_VERSION, GEMINI_BASE_URL, GEMINI_MODEL } from '../shared/constants.js';
import { storage } from '../shared/storage.js';
import {
  createArticlePage,
  updatePageWithAssessment,
  updatePageWithSummary,
  updateArticleStatus,
  syncNotesAndArchive,
  markNotInterested,
  toggleFavorite,
  checkDuplicate,
  queryArticles,
  getReadingStats,
  validateConnection,
  parseNotionPage,
} from './notion-api.js';
import { runAIPipeline } from './gemini-api.js';
import { trackFeedback, buildPreferenceLearningPrompt } from './user-profile.js';
import { enqueue, processQueue, getQueueStatus } from './summary-queue.js';
import { initReminders, handleAlarm } from './reminder-engine.js';

// Track connected ports for real-time updates
let popupPort = null;
let sidepanelPort = null;

// In-memory article cache (used to resolve article metadata for trackFeedback)
// Key: pageId → article object
let articleMetaCache = {};

// ─── Extension Lifecycle ─────────────────────────────────────

chrome.runtime.onInstalled.addListener(async (details) => {
  console.log('[ArticleTracker] Installed:', details.reason);

  // Create context menu for opening side panel
  chrome.contextMenus.create({
    id: 'open-article-tracker',
    title: 'Open Article Tracker',
    contexts: ['page'],
  });

  // Initialize reminders
  await initReminders();

  // Open options on first install
  if (details.reason === 'install') {
    chrome.runtime.openOptionsPage();
  }
});

chrome.runtime.onStartup.addListener(async () => {
  console.log('[ArticleTracker] Startup');
  await initReminders();
});

// ─── Context Menu ────────────────────────────────────────────

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'open-article-tracker') {
    chrome.sidePanel.open({ tabId: tab.id });
  }
});

// ─── Alarms ──────────────────────────────────────────────────

// Retry queue alarm: process pending summaries every 30 minutes
chrome.alarms.create('retry-queue', { periodInMinutes: 30 });

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'retry-queue') {
    await processQueue(processQueueItem);
  } else {
    await handleAlarm(alarm);
  }
});

// ─── Port Connections ─────────────────────────────────────────

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'popup') {
    popupPort = port;
    port.onDisconnect.addListener(() => {
      popupPort = null;
    });
  } else if (port.name === 'sidepanel') {
    sidepanelPort = port;
    port.onMessage.addListener((msg) => {
      // Handle messages from sidepanel if needed
      console.log('[ArticleTracker] Sidepanel port message:', msg.type);
    });
    port.onDisconnect.addListener(() => {
      sidepanelPort = null;
    });
  }
});

// ─── Message Handling ─────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then(sendResponse)
    .catch((err) => sendResponse({ error: err.message }));
  return true; // Keep channel open for async response
});

async function handleMessage(message, sender) {
  switch (message.type) {
    case MSG.SAVE_ARTICLE:
      return handleSaveArticle(message.data);

    case MSG.QUERY_ARTICLES:
      return handleQueryArticles(message.filters, message.cursor);

    case MSG.UPDATE_STATUS:
      return handleUpdateStatus(message.pageId, message.status);

    case MSG.GET_STATS:
      return handleGetStats();

    case MSG.TEST_NOTION:
      return handleTestNotion(message.token, message.dbId);

    case MSG.TEST_GEMINI:
      return handleTestGemini(message.apiKey);

    case MSG.CREATE_DATABASE:
      return handleCreateDatabase(message.token);

    case MSG.SETTINGS_UPDATED:
      await initReminders();
      return { success: true };

    case MSG.TOGGLE_FAVORITE:
      return handleToggleFavorite(message.pageId, message.isFavorite);

    case MSG.CHECK_DUPLICATE:
      return handleCheckDuplicate(message.url);

    case MSG.VALIDATE_CONNECTION:
      return handleValidateConnection();

    case MSG.GET_QUEUE_STATUS:
      return getQueueStatus();

    case MSG.REFRESH_ARTICLES:
      // Invalidate cache and notify sidepanel
      await storage.remove('articleCache');
      broadcastToAll({ type: MSG.REFRESH_ARTICLES });
      return { success: true };

    case MSG.OPEN_SIDEPANEL: {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id) {
        await chrome.sidePanel.open({ tabId: tab.id });
      }
      return { success: true };
    }

    case MSG.LEARN_PREFERENCES:
      return handleLearnPreferences();

    case MSG.SYNC_TO_NOTION:
      return handleSyncToNotion(message.pageId, message.notes);

    case MSG.SAVE_NOTES:
      return handleSaveNotes(message.pageId, message.notes);

    case MSG.NOT_INTERESTED:
      return handleNotInterested(message.pageId);

    default:
      return { error: `Unknown message type: ${message.type}` };
  }
}

// ─── Core Handlers ────────────────────────────────────────────

/**
 * Save article to Notion, then run AI pipeline in background.
 */
async function handleSaveArticle(articleData) {
  // Step 1: Check for duplicates
  const existing = await checkDuplicate(articleData.url);
  if (existing) {
    const parsed = parseNotionPage(existing);
    return {
      success: false,
      duplicate: true,
      pageId: existing.id,
      message: 'Article already saved',
      existingArticle: parsed,
    };
  }

  // Step 2: Save to Notion immediately (fast, user sees instant feedback)
  const page = await createArticlePage(articleData);
  const pageId = page.id;

  // Cache article meta for feedback tracking
  articleMetaCache[pageId] = {
    title: articleData.title,
    source: articleData.source,
    tags: articleData.tags || [],
  };

  // Notify popup and sidepanel that save is complete
  broadcastToAll({
    type: MSG.SAVE_COMPLETE,
    pageId,
    title: articleData.title,
  });

  // Step 3: Run AI pipeline in background (async, non-blocking)
  runAIPipelineInBackground(pageId, articleData);

  return {
    success: true,
    pageId,
    message: 'Saved! AI is analyzing...',
  };
}

/**
 * Run AI pipeline and update Notion page. Queues for retry on failure.
 */
async function runAIPipelineInBackground(pageId, articleData) {
  try {
    const { assessment, summary } = await runAIPipeline(articleData);

    // Update Notion with assessment
    if (assessment) {
      await updatePageWithAssessment(pageId, assessment);
      broadcastToAll({
        type: MSG.ASSESSMENT_COMPLETE,
        pageId,
        assessment,
      });

      // Cache assessment data for feedback tracking
      if (articleMetaCache[pageId]) {
        articleMetaCache[pageId].valueScore = assessment.valueScore;
        articleMetaCache[pageId].category = summary?.category || '';
        articleMetaCache[pageId].noveltyLevel = assessment.noveltyLevel;
      }
    }

    // Update Notion with summary
    if (summary) {
      await updatePageWithSummary(pageId, summary);
      broadcastToAll({
        type: MSG.SUMMARY_COMPLETE,
        pageId,
        summary,
      });
    }

    // Invalidate article cache so sidepanel gets fresh data
    await storage.remove('articleCache');
  } catch (err) {
    console.error('[ArticleTracker] AI pipeline failed:', err.message);
    // Queue for retry
    await enqueue({
      pageId,
      articleData: {
        title: articleData.title,
        textContent: articleData.textContent,
        source: articleData.source,
      },
      phase: 'both',
    });
    broadcastToAll({
      type: MSG.ERROR,
      message: `AI analysis queued for retry: ${err.message}`,
    });
  }
}

/**
 * Process a retry queue item.
 */
async function processQueueItem(item) {
  const { assessment, summary } = await runAIPipeline(item.articleData);

  if (assessment) {
    await updatePageWithAssessment(item.pageId, assessment);
  }
  if (summary) {
    await updatePageWithSummary(item.pageId, summary);
  }

  await storage.remove('articleCache');
}

/**
 * Query articles from Notion with filters (used by Side Panel).
 */
async function handleQueryArticles(filters = {}, cursor) {
  const queryParams = {
    status: filters.status || undefined,
    category: filters.category || undefined,
    minScore: filters.minScore ? parseInt(filters.minScore) : undefined,
    pageSize: 20,
    startCursor: cursor || undefined,
  };

  // Map sort options
  switch (filters.sortBy) {
    case 'saved-asc':
      queryParams.sortBy = 'Saved At';
      queryParams.sortDirection = 'ascending';
      break;
    case 'score-desc':
      queryParams.sortBy = 'Value Score';
      queryParams.sortDirection = 'descending';
      break;
    case 'score-asc':
      queryParams.sortBy = 'Value Score';
      queryParams.sortDirection = 'ascending';
      break;
    case 'readtime-asc':
      queryParams.sortBy = 'Est. Read Time';
      queryParams.sortDirection = 'ascending';
      break;
    default: // saved-desc
      queryParams.sortBy = 'Saved At';
      queryParams.sortDirection = 'descending';
  }

  return queryArticles(queryParams);
}

/**
 * Update article status and track real feedback.
 * Improvement: uses article metadata from cache instead of empty object.
 */
async function handleUpdateStatus(pageId, status) {
  await updateArticleStatus(pageId, status);

  // Look up cached article metadata for feedback
  const meta = articleMetaCache[pageId] || {};

  // Track implicit feedback for generic archive
  if (status === STATUS.ARCHIVED) {
    await trackFeedback('archived_unread', meta);
  }

  // Invalidate cache
  await storage.remove('articleCache');

  return { success: true };
}

/**
 * Toggle favorite and track feedback.
 */
async function handleToggleFavorite(pageId, isFavorite) {
  await toggleFavorite(pageId, isFavorite);

  if (isFavorite) {
    const meta = articleMetaCache[pageId] || {};
    await trackFeedback('favorited', meta);
  }

  return { success: true };
}

/**
 * Check if URL already exists in the database.
 */
async function handleCheckDuplicate(url) {
  const existing = await checkDuplicate(url);
  return {
    isDuplicate: !!existing,
    existingPageId: existing?.id || null,
    existingArticle: existing ? parseNotionPage(existing) : null,
  };
}

/**
 * Get reading statistics.
 */
async function handleGetStats() {
  return getReadingStats();
}

/**
 * Validate Notion connection.
 */
async function handleValidateConnection() {
  try {
    const dbName = await validateConnection();
    return { success: true, databaseName: dbName };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/**
 * Learn preferences from reading history via Gemini.
 */
async function handleLearnPreferences() {
  try {
    const feedback = await storage.getUserFeedback();
    if (feedback.length < 5) return { success: false, reason: 'Not enough feedback data yet' };

    const apiKey = await storage.getGeminiKey();
    if (!apiKey) return { success: false, reason: 'Gemini API key not configured' };

    const { buildPreferenceLearningPrompt } = await import('./user-profile.js');
    const prompt = buildPreferenceLearningPrompt(feedback);

    const url = `${GEMINI_BASE_URL}/${GEMINI_MODEL}:generateContent?key=${apiKey}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.3 },
      }),
    });

    if (!res.ok) return { success: false, reason: 'Gemini API error' };

    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return { success: false, reason: 'Empty response' };

    const result = JSON.parse(text);
    if (result.learnedPreferences) {
      const profile = (await storage.getUserProfile()) || {};
      profile.learnedPreferences = result.learnedPreferences;
      await storage.setUserProfile(profile);
      await storage.set('needsPreferenceLearning', false);
      return { success: true };
    }

    return { success: false, reason: 'No preferences returned' };
  } catch (err) {
    return { success: false, reason: err.message };
  }
}

// ─── Reading Flow Handlers ────────────────────────────────────

/**
 * Sync notes to Notion and archive the article (user finished reading).
 */
async function handleSyncToNotion(pageId, notes) {
  await syncNotesAndArchive(pageId, notes);

  // Track positive feedback (user read the article)
  const meta = articleMetaCache[pageId] || {};
  await trackFeedback('read', meta);
  await storage.recordReadEvent();

  // Clean up local notes
  await storage.deleteNotes(pageId);

  // Invalidate cache
  await storage.remove('articleCache');

  return { success: true };
}

/**
 * Save notes locally (auto-save from textarea).
 */
async function handleSaveNotes(pageId, notes) {
  await storage.setNotes(pageId, notes);
  return { success: true };
}

/**
 * Mark article as not interested and archive.
 */
async function handleNotInterested(pageId) {
  await markNotInterested(pageId);

  // Track strong negative feedback
  const meta = articleMetaCache[pageId] || {};
  await trackFeedback('not_interested', meta);

  // Invalidate cache
  await storage.remove('articleCache');

  return { success: true };
}

// ─── Options Page Handlers ────────────────────────────────────

/**
 * Test Notion connection with provided credentials.
 */
async function handleTestNotion(token, dbId) {
  if (!token) return { error: 'Token is required' };
  if (!dbId) return { error: 'Database ID is required' };

  try {
    const res = await fetch(`${NOTION_BASE_URL}/databases/${dbId}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Notion-Version': NOTION_API_VERSION,
      },
    });
    if (!res.ok) {
      const body = await res.text();
      return { error: `HTTP ${res.status}: ${body.slice(0, 200)}` };
    }
    const data = await res.json();
    return { title: data.title?.[0]?.plain_text || 'Untitled' };
  } catch (err) {
    return { error: err.message };
  }
}

/**
 * Test Gemini connection with provided API key.
 */
async function handleTestGemini(apiKey) {
  if (!apiKey) return { error: 'API key is required' };

  try {
    const res = await fetch(
      `${GEMINI_BASE_URL}/${GEMINI_MODEL}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Say "ok" in one word.' }] }],
        }),
      }
    );
    if (!res.ok) {
      const body = await res.text();
      return { error: `HTTP ${res.status}: ${body.slice(0, 200)}` };
    }
    return { success: true };
  } catch (err) {
    return { error: err.message };
  }
}

/**
 * Create the Article Tracker database in user's Notion workspace.
 */
async function handleCreateDatabase(token) {
  if (!token) return { error: 'Notion token is required' };

  try {
    const searchRes = await fetch(`${NOTION_BASE_URL}/search`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Notion-Version': NOTION_API_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        filter: { property: 'object', value: 'page' },
        page_size: 1,
      }),
    });

    if (!searchRes.ok) {
      return { error: 'Cannot access Notion. Make sure the integration has access to at least one page.' };
    }

    const searchData = await searchRes.json();
    if (searchData.results.length === 0) {
      return { error: 'No accessible pages found. Share a page with your integration first.' };
    }

    const parentPageId = searchData.results[0].id;

    const dbRes = await fetch(`${NOTION_BASE_URL}/databases`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Notion-Version': NOTION_API_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        parent: { type: 'page_id', page_id: parentPageId },
        title: [{ text: { content: 'Article Tracker' } }],
        properties: {
          Title: { title: {} },
          URL: { url: {} },
          Source: { rich_text: {} },
          Summary: { rich_text: {} },
          'Key Insights': { rich_text: {} },
          'Non-Consensus Points': { rich_text: {} },
          Reasoning: { rich_text: {} },
          Excerpt: { rich_text: {} },
          Author: { rich_text: {} },
          Notes: { rich_text: {} },
          'Value Score': { number: {} },
          'Novelty Level': {
            select: {
              options: [
                { name: 'Breakthrough', color: 'purple' },
                { name: 'Insightful', color: 'blue' },
                { name: 'Informative', color: 'green' },
                { name: 'Conventional', color: 'yellow' },
                { name: 'Redundant', color: 'gray' },
              ],
            },
          },
          Tags: {
            multi_select: {
              options: [
                { name: 'tech', color: 'blue' },
                { name: 'ai', color: 'purple' },
                { name: 'programming', color: 'green' },
                { name: 'business', color: 'yellow' },
                { name: 'design', color: 'pink' },
                { name: 'science', color: 'orange' },
              ],
            },
          },
          Category: {
            select: {
              options: [
                { name: 'Tech', color: 'blue' },
                { name: 'Science', color: 'purple' },
                { name: 'Business', color: 'green' },
                { name: 'Design', color: 'pink' },
                { name: 'Culture', color: 'brown' },
                { name: 'Health', color: 'red' },
                { name: 'Opinion', color: 'orange' },
                { name: 'Tutorial', color: 'yellow' },
                { name: 'News', color: 'gray' },
                { name: 'Other', color: 'default' },
              ],
            },
          },
          Status: {
            select: {
              options: [
                { name: 'Unread', color: 'red' },
                { name: 'Reading', color: 'yellow' },
                { name: 'Archived', color: 'gray' },
              ],
            },
          },
          Priority: {
            select: {
              options: [
                { name: 'High', color: 'red' },
                { name: 'Medium', color: 'yellow' },
                { name: 'Low', color: 'green' },
              ],
            },
          },
          'Word Count': { number: {} },
          'Est. Read Time': { number: {} },
          'Saved At': { date: {} },
          'Read At': { date: {} },
          Published: { date: {} },
          Favorite: { checkbox: {} },
        },
      }),
    });

    if (!dbRes.ok) {
      const body = await dbRes.text();
      return { error: `Failed to create database: ${body.slice(0, 200)}` };
    }

    const dbData = await dbRes.json();
    return {
      databaseId: dbData.id,
      title: 'Article Tracker',
    };
  } catch (err) {
    return { error: err.message };
  }
}

// ─── Helpers ──────────────────────────────────────────────────

/**
 * Broadcast a message to popup and sidepanel ports.
 */
function broadcastToAll(message) {
  if (popupPort) {
    try {
      popupPort.postMessage(message);
    } catch {
      popupPort = null;
    }
  }
  if (sidepanelPort) {
    try {
      sidepanelPort.postMessage(message);
    } catch {
      sidepanelPort = null;
    }
  }
}
