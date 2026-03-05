import { MSG, STATUS, scoreToColor } from '../shared/constants.js';
import { storage } from '../shared/storage.js';
import { timeAgo, truncate } from '../shared/utils.js';
import { parseNotionPage } from '../background/notion-api.js';

// ─── State ────────────────────────────────────────────────────

let state = {
  activeTab: 'all',      // all|unread|reading|archived
  articles: [],
  searchQuery: '',
  sortBy: 'saved-desc',  // saved-desc default; score-desc via Notion API drops null-score articles
  filterCategory: '',
  nextCursor: null,
  hasMore: false,
  isLoading: false,
};

// Currently open drawer article
let drawerArticle = null;

// Long-lived port to background for push updates
let bgPort = null;

// Notes auto-save debounce timer
let notesSaveTimeout = null;

// Tab → status mapping (3-state model: no "read")
const TAB_STATUS = {
  all: '',
  unread: 'Unread',
  reading: 'Reading',
  archived: 'Archived',
};

// ─── DOM ──────────────────────────────────────────────────────

const $list = document.getElementById('article-list');
const $loadMore = document.getElementById('load-more');

// ─── Init ─────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', init);

async function init() {
  const token = await storage.getNotionToken();
  const dbId = await storage.getNotionDbId();

  if (!token || !dbId) {
    showState('not-configured');
    document.getElementById('btn-nc-settings').addEventListener('click', () => {
      chrome.runtime.openOptionsPage();
    });
    return;
  }

  connectBackgroundPort();
  setupEventListeners();
  await loadArticles(true);
  loadStats();

  // Auto-refresh when tab becomes visible again
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      loadArticles(true);
    }
  });
}

// ─── Background Port ──────────────────────────────────────────

function connectBackgroundPort() {
  try {
    bgPort = chrome.runtime.connect({ name: 'sidepanel' });
    bgPort.onMessage.addListener(handlePortMessage);
    bgPort.onDisconnect.addListener(() => {
      bgPort = null;
      // Reconnect after a brief delay
      setTimeout(connectBackgroundPort, 1000);
    });
  } catch {
    bgPort = null;
  }
}

function handlePortMessage(msg) {
  switch (msg.type) {
    case MSG.SAVE_COMPLETE:
      // A new article was saved — reload if on all/unread tab
      if (state.activeTab === 'all' || state.activeTab === 'unread') {
        loadArticles(true);
        loadStats();
      }
      break;

    case MSG.ASSESSMENT_COMPLETE: {
      // Update the score badge in-place on the matching card
      const { pageId, assessment } = msg;
      const card = $list.querySelector(`[data-id="${pageId}"]`);
      if (card) {
        const scoreBadge = card.querySelector('.score-badge');
        if (scoreBadge) {
          const scoreClass = assessment.valueScore >= 8 ? 'high'
            : assessment.valueScore >= 5 ? 'medium' : 'low';
          scoreBadge.className = `score-badge ${scoreClass}`;
          scoreBadge.textContent = assessment.valueScore;
        }
        // Update in state array
        const article = state.articles.find((a) => a.id === pageId);
        if (article) {
          article.valueScore = assessment.valueScore;
          article.noveltyLevel = assessment.noveltyLevel;
        }
      }
      break;
    }

    case MSG.SUMMARY_COMPLETE: {
      // Update summary on matching card
      const { pageId, summary } = msg;
      const card = $list.querySelector(`[data-id="${pageId}"]`);
      if (card) {
        const summaryEl = card.querySelector('.card-summary');
        if (summaryEl && summary.summary) {
          summaryEl.textContent = truncate(summary.summary, 140);
        }
      }
      const article = state.articles.find((a) => a.id === pageId);
      if (article && summary) {
        article.summary = summary.summary;
        article.keyInsights = summary.keyInsights?.join('\n') || '';
        article.category = summary.category;
      }
      break;
    }

    case MSG.REFRESH_ARTICLES:
      loadArticles(true);
      loadStats();
      break;
  }
}

// ─── Event Listeners ──────────────────────────────────────────

function setupEventListeners() {
  // Tabs
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      state.activeTab = tab.dataset.tab;
      loadArticles(true);
    });
  });

  // Search (debounced)
  let searchTimeout;
  document.getElementById('search-input').addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      const query = e.target.value.trim().toLowerCase();
      state.searchQuery = query;

      // Filter locally first
      if (query) {
        const filtered = state.articles.filter(
          (a) =>
            a.title.toLowerCase().includes(query) ||
            (a.summary || '').toLowerCase().includes(query) ||
            a.source.toLowerCase().includes(query)
        );
        renderArticleList(filtered);
      } else {
        renderArticleList(state.articles);
      }

      // If no local results, re-fetch
      if (query && state.articles.filter((a) => a.title.toLowerCase().includes(query)).length === 0) {
        loadArticles(true);
      }
    }, 300);
  });

  // Sort
  document.getElementById('sort-select').addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    // Re-sort locally when possible
    const sorted = sortArticlesLocally(state.articles);
    renderArticleList(sorted);
    // Also re-fetch for server-side sort
    loadArticles(true);
  });

  // Category filter
  document.getElementById('category-select').addEventListener('change', (e) => {
    state.filterCategory = e.target.value;
    loadArticles(true);
  });

  // Header buttons
  document.getElementById('btn-refresh').addEventListener('click', () => {
    loadArticles(true);
    loadStats();
  });

  document.getElementById('btn-settings').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  // Load more
  document.getElementById('btn-load-more').addEventListener('click', () => {
    loadArticles(false);
  });

  // Error retry
  document.getElementById('btn-retry').addEventListener('click', () => {
    loadArticles(true);
  });

  // Drawer close
  document.getElementById('drawer-close').addEventListener('click', closeDrawer);
  document.getElementById('drawer-overlay').addEventListener('click', closeDrawer);

  // ─── Drawer Action Buttons (new reading flow) ────────────────

  // Read Article — opens original URL in new tab
  document.getElementById('drawer-btn-read-article').addEventListener('click', () => {
    if (drawerArticle?.url) {
      chrome.tabs.create({ url: drawerArticle.url });
      // Auto-set to Reading if currently Unread
      if (drawerArticle.status === STATUS.UNREAD) {
        updateArticleStatus(drawerArticle.id, STATUS.READING, false);
        drawerArticle.status = STATUS.READING;
      }
    }
  });

  // Save to Notion — sync notes + archive
  document.getElementById('drawer-btn-sync-notion').addEventListener('click', async () => {
    if (!drawerArticle) return;
    const notes = document.getElementById('drawer-notes').value || '';
    const btn = document.getElementById('drawer-btn-sync-notion');
    btn.textContent = 'Saving...';
    btn.disabled = true;
    try {
      await chrome.runtime.sendMessage({
        type: MSG.SYNC_TO_NOTION,
        pageId: drawerArticle.id,
        notes,
      });
      // Update local state
      drawerArticle.status = STATUS.ARCHIVED;
      const articleId = drawerArticle.id;
      closeDrawer();
      // Remove card from current view if on non-archived tab
      const tabStatus = TAB_STATUS[state.activeTab];
      if (tabStatus && tabStatus !== STATUS.ARCHIVED) {
        removeCardAnimated(articleId);
      }
      loadStats();
    } catch (err) {
      console.error('Failed to sync to Notion:', err);
    } finally {
      btn.textContent = 'Save to Notion';
      btn.disabled = false;
    }
  });

  // Not Interested — archive with negative feedback
  document.getElementById('drawer-btn-not-interested').addEventListener('click', async () => {
    if (!drawerArticle) return;
    try {
      const articleId = drawerArticle.id;
      await chrome.runtime.sendMessage({
        type: MSG.NOT_INTERESTED,
        pageId: articleId,
      });
      drawerArticle.status = STATUS.ARCHIVED;
      closeDrawer();
      const tabStatus = TAB_STATUS[state.activeTab];
      if (tabStatus && tabStatus !== STATUS.ARCHIVED) {
        removeCardAnimated(articleId);
      }
      loadStats();
    } catch (err) {
      console.error('Failed to mark not interested:', err);
    }
  });

  // Notes auto-save (debounced, 1s)
  document.getElementById('drawer-notes').addEventListener('input', (e) => {
    clearTimeout(notesSaveTimeout);
    const statusEl = document.getElementById('drawer-notes-status');
    statusEl.textContent = '';
    notesSaveTimeout = setTimeout(async () => {
      if (!drawerArticle) return;
      try {
        await chrome.runtime.sendMessage({
          type: MSG.SAVE_NOTES,
          pageId: drawerArticle.id,
          notes: e.target.value,
        });
        statusEl.textContent = 'Saved';
        setTimeout(() => { statusEl.textContent = ''; }, 2000);
      } catch {
        statusEl.textContent = 'Save failed';
      }
    }, 1000);
  });
}

// ─── Data Loading ──────────────────────────────────────────────

async function loadArticles(reset = false) {
  if (state.isLoading) return;
  state.isLoading = true;

  if (reset) {
    state.articles = [];
    state.nextCursor = null;
    $list.innerHTML = '';
    showState('loading');
  }

  try {
    const filters = buildFilters();
    const response = await chrome.runtime.sendMessage({
      type: MSG.QUERY_ARTICLES,
      filters,
      cursor: state.nextCursor,
    });

    if (response.error) throw new Error(response.error);

    const newArticles = response.results.map(parseNotionPage);

    if (reset) {
      state.articles = newArticles;
    } else {
      state.articles = [...state.articles, ...newArticles];
    }

    state.nextCursor = response.next_cursor;
    state.hasMore = response.has_more;

    if (state.articles.length === 0) {
      showState('empty');
    } else {
      showState('list');
      renderArticleList(state.articles, !reset);
    }

    $loadMore.classList.toggle('hidden', !state.hasMore);
  } catch (err) {
    console.error('Failed to load articles:', err);
    if (state.articles.length === 0) {
      showState('error');
      const errorEl = document.getElementById('error-message');
      if (errorEl) errorEl.textContent = err.message;
    }
  } finally {
    state.isLoading = false;
  }
}

function buildFilters() {
  return {
    status: TAB_STATUS[state.activeTab] || undefined,
    category: state.filterCategory || undefined,
    sortBy: state.sortBy,
  };
}

async function loadStats() {
  try {
    const response = await chrome.runtime.sendMessage({ type: MSG.GET_STATS });
    if (response && !response.error) {
      document.getElementById('stat-unread').textContent = response.unread ?? '-';
      document.getElementById('stat-high-value').textContent = response.highValue ?? '-';
      document.getElementById('stat-total').textContent = response.total ?? '-';
      document.getElementById('stat-avg-score').textContent =
        response.avgValueScore ? response.avgValueScore.toFixed(1) : '-';

      // Update unread tab count badge
      const unreadTab = document.querySelector('.tab[data-tab="unread"]');
      if (unreadTab && response.unread > 0) {
        unreadTab.innerHTML = `Unread <span class="tab-count">${response.unread}</span>`;
      }
    }
  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

// ─── Rendering ────────────────────────────────────────────────

function renderArticleList(articles, append = false) {
  if (!append) $list.innerHTML = '';

  for (const article of articles) {
    if (!append || !$list.querySelector(`[data-id="${article.id}"]`)) {
      $list.appendChild(createCard(article));
    }
  }
}

function createCard(article) {
  const card = document.createElement('div');
  card.className = 'article-card';
  card.dataset.id = article.id;

  const scoreClass = article.valueScore >= 8 ? 'high'
    : article.valueScore >= 5 ? 'medium'
    : article.valueScore ? 'low' : 'pending';
  const scoreText = article.valueScore ?? '···';

  const noveltyHtml = article.noveltyLevel
    ? `<span class="novelty-label ${article.noveltyLevel.toLowerCase()}">${article.noveltyLevel}</span>`
    : '';

  const tagsHtml = article.tags.slice(0, 3).map(
    (t) => `<span class="tag-chip">${escapeHtml(t)}</span>`
  ).join('');

  const summaryText = article.summary || article.nonConsensusPoints || '';

  const favClass = article.favorite ? ' active' : '';

  card.innerHTML = `
    <div class="card-header">
      <div class="score-badge ${scoreClass}">${scoreText}</div>
      <div class="card-title">${escapeHtml(article.title)}</div>
    </div>
    <div class="card-meta">
      <span>${escapeHtml(article.source)}</span>
      ${article.readTime ? `<span class="meta-dot"></span><span>${article.readTime}min</span>` : ''}
      <span class="meta-dot"></span>
      <span>${article.savedAt ? timeAgo(article.savedAt) : ''}</span>
    </div>
    ${summaryText ? `<div class="card-summary">${escapeHtml(truncate(summaryText, 140))}</div>` : ''}
    <div class="card-footer">
      <div class="tag-list">
        ${noveltyHtml}
        ${tagsHtml}
      </div>
      <div class="card-actions">
        <button class="card-action-btn fav${favClass}" data-action="fav" title="Favorite">&#9829;</button>
        ${article.status !== STATUS.ARCHIVED
          ? `<button class="card-action-btn archive" data-action="archive">Archive</button>`
          : ''}
      </div>
    </div>
  `;

  // Click card body → open detail drawer
  card.addEventListener('click', (e) => {
    if (e.target.closest('.card-action-btn')) return;
    openDrawer(article);
    // Auto-mark as reading when opened
    if (article.status === STATUS.UNREAD) {
      updateArticleStatus(article.id, STATUS.READING, false);
    }
  });

  // Action buttons
  card.querySelectorAll('.card-action-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = btn.dataset.action;
      if (action === 'archive') {
        updateArticleStatus(article.id, STATUS.ARCHIVED);
      } else if (action === 'fav') {
        toggleFavorite(article, btn);
      }
    });
  });

  return card;
}

// ─── Drawer ───────────────────────────────────────────────────

async function openDrawer(article) {
  drawerArticle = article;

  // Score
  const scoreEl = document.getElementById('drawer-score');
  if (article.valueScore != null) {
    const color = scoreToColor(article.valueScore);
    scoreEl.style.background = color + '20';
    scoreEl.style.color = color;
    scoreEl.textContent = `${article.valueScore}/10`;
  } else {
    scoreEl.textContent = 'Pending';
    scoreEl.style.background = '';
    scoreEl.style.color = '';
  }

  // Novelty
  const noveltyEl = document.getElementById('drawer-novelty');
  if (article.noveltyLevel) {
    noveltyEl.textContent = article.noveltyLevel;
    noveltyEl.className = `drawer-novelty ${article.noveltyLevel.toLowerCase()}`;
    noveltyEl.classList.remove('hidden');
  } else {
    noveltyEl.classList.add('hidden');
  }

  // Title + meta
  document.getElementById('drawer-title').textContent = article.title;

  const sourceEl = document.getElementById('drawer-source');
  sourceEl.textContent = article.source;
  sourceEl.href = article.url;

  document.getElementById('drawer-readtime').textContent =
    article.readTime ? `${article.readTime} min` : '';
  document.getElementById('drawer-saved').textContent =
    article.savedAt ? timeAgo(article.savedAt) : '';

  // Sections (show/hide based on data)
  setSection('drawer-reasoning-wrap', 'drawer-reasoning', article.reasoning ||
    (article.nonConsensusPoints && !article.summary ? article.nonConsensusPoints : ''));

  setSection('drawer-summary-wrap', 'drawer-summary', article.summary);

  // Key insights (if stored as newline-joined string)
  const insightsWrap = document.getElementById('drawer-insights-wrap');
  const insightsList = document.getElementById('drawer-insights');
  const insightsText = article.keyInsights || '';
  if (insightsText) {
    insightsList.innerHTML = '';
    const lines = insightsText.split('\n').filter((l) => l.trim().replace(/^-\s*/, ''));
    for (const line of lines) {
      const li = document.createElement('li');
      li.textContent = line.replace(/^-\s*/, '');
      insightsList.appendChild(li);
    }
    insightsWrap.classList.remove('hidden');
  } else {
    insightsWrap.classList.add('hidden');
  }

  setSection('drawer-noncon-wrap', 'drawer-noncon',
    article.nonConsensusPoints && article.summary ? article.nonConsensusPoints : '');

  // Tags
  const tagsWrap = document.getElementById('drawer-tags-wrap');
  const tagsEl = document.getElementById('drawer-tags');
  if (article.tags && article.tags.length > 0) {
    tagsEl.innerHTML = article.tags.map(
      (t) => `<span class="tag-chip">${escapeHtml(t)}</span>`
    ).join('');
    tagsWrap.classList.remove('hidden');
  } else {
    tagsWrap.classList.add('hidden');
  }

  // Load saved notes (from local storage first, then from Notion data)
  const notesTextarea = document.getElementById('drawer-notes');
  const notesStatus = document.getElementById('drawer-notes-status');
  notesStatus.textContent = '';
  const savedNotes = await storage.getNotes(article.id);
  notesTextarea.value = savedNotes || article.notes || '';

  // Show drawer with animation
  document.getElementById('drawer').classList.add('open');
  document.getElementById('drawer-overlay').classList.add('open');
}

function setSection(wrapId, contentId, text) {
  const wrap = document.getElementById(wrapId);
  const content = document.getElementById(contentId);
  if (text && text.trim()) {
    content.textContent = text;
    wrap.classList.remove('hidden');
  } else {
    wrap.classList.add('hidden');
  }
}

function closeDrawer() {
  // Flush unsaved notes before closing
  if (drawerArticle) {
    clearTimeout(notesSaveTimeout);
    const notes = document.getElementById('drawer-notes').value;
    if (notes) {
      chrome.runtime.sendMessage({
        type: MSG.SAVE_NOTES,
        pageId: drawerArticle.id,
        notes,
      });
    }
  }
  document.getElementById('drawer').classList.remove('open');
  document.getElementById('drawer-overlay').classList.remove('open');
  drawerArticle = null;
}

// ─── Actions ──────────────────────────────────────────────────

async function updateArticleStatus(pageId, newStatus, removeCard = true) {
  try {
    await chrome.runtime.sendMessage({
      type: MSG.UPDATE_STATUS,
      pageId,
      status: newStatus,
    });

    // Update local state
    const article = state.articles.find((a) => a.id === pageId);
    if (article) article.status = newStatus;

    // Close drawer if open for this article
    if (drawerArticle?.id === pageId) closeDrawer();

    // Remove card if it doesn't match the current tab filter
    if (removeCard) {
      const tabStatus = TAB_STATUS[state.activeTab];
      if (tabStatus && tabStatus !== newStatus) {
        removeCardAnimated(pageId);
      }
    }

    loadStats();
  } catch (err) {
    console.error('Failed to update status:', err);
  }
}

/**
 * Animate a card sliding out and remove it from the DOM + state.
 */
function removeCardAnimated(pageId) {
  const card = $list.querySelector(`[data-id="${pageId}"]`);
  if (card) {
    card.classList.add('slide-out');
    setTimeout(() => {
      card.remove();
      state.articles = state.articles.filter((a) => a.id !== pageId);
      if ($list.children.length === 0) showState('empty');
    }, 200);
  }
}

async function toggleFavorite(article, btn) {
  const newVal = !article.favorite;
  try {
    await chrome.runtime.sendMessage({
      type: MSG.TOGGLE_FAVORITE,
      pageId: article.id,
      isFavorite: newVal,
    });
    article.favorite = newVal;
    btn.classList.toggle('active', newVal);
  } catch (err) {
    console.error('Failed to toggle favorite:', err);
  }
}

// ─── Helpers ──────────────────────────────────────────────────

function sortArticlesLocally(articles) {
  return [...articles].sort((a, b) => {
    switch (state.sortBy) {
      case 'saved-asc':
        return new Date(a.savedAt) - new Date(b.savedAt);
      case 'score-desc':
        return (b.valueScore || 0) - (a.valueScore || 0);
      case 'score-asc':
        return (a.valueScore || 0) - (b.valueScore || 0);
      case 'readtime-asc':
        return (a.readTime || 999) - (b.readTime || 999);
      default: // saved-desc
        return new Date(b.savedAt) - new Date(a.savedAt);
    }
  });
}

function showState(stateId) {
  const stateEls = {
    loading: 'state-loading',
    empty: 'state-empty',
    error: 'state-error',
    'not-configured': 'state-not-configured',
    list: null,
  };

  // Hide all state containers
  Object.values(stateEls).forEach((id) => {
    if (id) document.getElementById(id)?.classList.add('hidden');
  });

  if (stateId === 'list') {
    $list.classList.remove('hidden');
  } else {
    $list.classList.add('hidden');
    const targetId = stateEls[stateId];
    if (targetId) document.getElementById(targetId)?.classList.remove('hidden');
  }
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = String(text);
  return div.innerHTML;
}
