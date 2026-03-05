import { MSG, DEFAULT_TAGS, scoreToColor } from '../shared/constants.js';
import { storage } from '../shared/storage.js';
import { extractDomain, estimateReadTime, countWords, truncate } from '../shared/utils.js';

// ─── State ────────────────────────────────────────────────────

let articleData = null;
let selectedTags = new Set();
let port = null; // Persistent port to background

// ─── Init ─────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', init);

async function init() {
  // Connect port immediately so we can receive push messages even if popup
  // was re-opened after a save already completed in a previous session.
  connectPort();

  // Check if configured
  const token = await storage.getNotionToken();
  const dbId = await storage.getNotionDbId();

  if (!token || !dbId) {
    showState('not-configured');
    document.getElementById('btn-open-options').addEventListener('click', () => {
      chrome.runtime.openOptionsPage();
    });
    return;
  }

  // Extract article from current tab
  showState('loading');

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('No active tab');

    // Check if already saved
    const dupCheck = await chrome.runtime.sendMessage({
      type: MSG.CHECK_DUPLICATE,
      url: tab.url,
    });

    if (dupCheck.isDuplicate && dupCheck.existingArticle) {
      showAlreadySaved(dupCheck.existingArticle);
      return;
    }

    const response = await chrome.tabs.sendMessage(tab.id, {
      type: MSG.EXTRACT_ARTICLE,
    });

    if (response && response.success) {
      articleData = response.data;
      articleData.wordCount = countWords(articleData.textContent);
      articleData.readTime = estimateReadTime(articleData.wordCount);
      renderPreview(response.isArticle);
    } else {
      throw new Error('Could not extract article content');
    }
  } catch (err) {
    console.error('Extraction failed:', err);
    // Try basic fallback from tab info
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      articleData = {
        title: tab.title || '',
        url: tab.url || '',
        source: extractDomain(tab.url || ''),
        textContent: '',
        excerpt: '',
        byline: '',
        siteName: extractDomain(tab.url || ''),
        wordCount: 0,
        readTime: 0,
      };
      renderPreview(false);
    } catch {
      showError('Cannot access this page. Try a regular webpage.');
    }
  }

  setupEventListeners();
}

// ─── Port Management ──────────────────────────────────────────

function connectPort() {
  try {
    port = chrome.runtime.connect({ name: 'popup' });
    port.onMessage.addListener(handleBackgroundMessage);
    port.onDisconnect.addListener(() => {
      port = null;
    });
  } catch {
    port = null;
  }
}

// ─── Render ───────────────────────────────────────────────────

function renderPreview(isArticle) {
  showState('article-preview');

  document.getElementById('article-source').textContent =
    articleData.source || extractDomain(articleData.url || '');
  document.getElementById('article-title').textContent = articleData.title || 'Untitled';
  document.getElementById('article-excerpt').textContent =
    truncate(articleData.excerpt, 200) || 'No preview available';

  if (!isArticle) {
    document.getElementById('not-article-warning').classList.remove('hidden');
  }

  const authorEl = document.getElementById('article-author');
  const readtimeEl = document.getElementById('article-readtime');
  const wordsEl = document.getElementById('article-words');

  if (articleData.byline) authorEl.textContent = articleData.byline;
  if (articleData.readTime > 0) readtimeEl.textContent = `${articleData.readTime} min`;
  if (articleData.wordCount > 0) wordsEl.textContent = `${articleData.wordCount.toLocaleString()} words`;

  renderTags();
}

function renderTags() {
  const container = document.getElementById('tag-container');
  container.innerHTML = '';

  const suggestedTags = DEFAULT_TAGS.slice(0, 10);
  for (const tag of suggestedTags) {
    const chip = document.createElement('span');
    chip.className = `tag${selectedTags.has(tag) ? ' selected' : ''}`;
    chip.textContent = tag;
    chip.addEventListener('click', () => {
      if (selectedTags.has(tag)) {
        selectedTags.delete(tag);
        chip.classList.remove('selected');
      } else {
        selectedTags.add(tag);
        chip.classList.add('selected');
      }
    });
    container.appendChild(chip);
  }
}

function showAlreadySaved(existingArticle) {
  showState('already-saved');

  document.getElementById('existing-title').textContent =
    existingArticle.title || 'Saved Article';

  if (existingArticle.valueScore != null) {
    const scoreWrap = document.getElementById('existing-score-wrap');
    scoreWrap.classList.remove('hidden');

    const badge = document.getElementById('existing-score-badge');
    const color = scoreToColor(existingArticle.valueScore);
    badge.style.background = color + '20';
    badge.style.color = color;

    document.getElementById('existing-score-number').textContent = existingArticle.valueScore;
    document.getElementById('existing-score-label').textContent =
      existingArticle.noveltyLevel || '';
  }

  document.getElementById('btn-open-queue').addEventListener('click', openQueue);
  document.getElementById('btn-close-saved').addEventListener('click', () => window.close());
}

// ─── Event Listeners ──────────────────────────────────────────

function setupEventListeners() {
  document.getElementById('btn-save')?.addEventListener('click', handleSave);

  document.getElementById('tag-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const value = e.target.value.trim().toLowerCase();
      if (value && !selectedTags.has(value)) {
        selectedTags.add(value);
        renderTags();
      }
      e.target.value = '';
    }
  });

  document.getElementById('btn-open-options')?.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  document.getElementById('btn-open-sidepanel')?.addEventListener('click', openQueue);

  document.getElementById('btn-close')?.addEventListener('click', () => window.close());

  document.getElementById('btn-retry')?.addEventListener('click', () => init());

  document.getElementById('btn-view-existing')?.addEventListener('click', openQueue);
}

async function openQueue() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) {
    await chrome.sidePanel.open({ tabId: tab.id });
  }
  window.close();
}

// ─── Save Handler ─────────────────────────────────────────────

async function handleSave() {
  if (!articleData) return;

  showState('saving');

  // Port should already be connected from init(), but reconnect if needed
  if (!port) connectPort();

  try {
    const response = await chrome.runtime.sendMessage({
      type: MSG.SAVE_ARTICLE,
      data: {
        ...articleData,
        tags: Array.from(selectedTags),
      },
    });

    if (response.error) {
      throw new Error(response.error);
    }

    if (response.duplicate) {
      showAlreadySaved(response.existingArticle || {
        title: articleData.title,
        valueScore: null,
      });
      return;
    }

    showState('success');
  } catch (err) {
    showError(err.message);
  }
}

// ─── Background Message Handler ───────────────────────────────

function handleBackgroundMessage(message) {
  switch (message.type) {
    case MSG.ASSESSMENT_COMPLETE: {
      const { assessment } = message;
      const aiStatus = document.getElementById('ai-status');
      const aiStatusText = document.getElementById('ai-status-text');
      const assessmentResult = document.getElementById('assessment-result');

      if (aiStatus) {
        aiStatus.classList.add('done');
        if (aiStatusText) aiStatusText.textContent = 'Analysis complete';
      }

      if (assessmentResult) {
        assessmentResult.classList.remove('hidden');

        const badge = document.getElementById('score-badge');
        const color = scoreToColor(assessment.valueScore);
        badge.style.background = color + '20';
        badge.style.color = color;

        document.getElementById('score-number').textContent = assessment.valueScore;
        document.getElementById('score-label').textContent = assessment.noveltyLevel;
        document.getElementById('assessment-reasoning').textContent = assessment.reasoning;
      }
      break;
    }

    case MSG.SUMMARY_COMPLETE:
      // Summary is stored in Notion, visible in side panel
      break;

    case MSG.ERROR: {
      const aiStatusText = document.getElementById('ai-status-text');
      const aiStatus = document.getElementById('ai-status');
      if (aiStatusText) aiStatusText.textContent = 'Analysis queued for retry';
      if (aiStatus) aiStatus.classList.add('done');
      break;
    }
  }
}

// ─── State Management ─────────────────────────────────────────

function showState(stateId) {
  const states = ['loading', 'not-configured', 'article-preview', 'saving', 'success', 'already-saved', 'error'];
  for (const id of states) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', id !== stateId);
  }
}

function showError(message) {
  showState('error');
  const el = document.getElementById('error-message');
  if (el) el.textContent = message;
}
