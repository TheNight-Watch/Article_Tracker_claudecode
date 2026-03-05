import { Readability, isProbablyReaderable } from '@mozilla/readability';
import { MSG } from '../shared/constants.js';

/**
 * Content script for Article Tracker.
 *
 * Does NOT run automatically on every page. Waits for a message from
 * the popup to extract article content on-demand.
 */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === MSG.EXTRACT_ARTICLE) {
    const result = extractArticle();
    sendResponse(result);
  }
  return true;
});

/**
 * Extract article content from the current page using Readability.js.
 * Falls back to meta tags if Readability fails.
 */
function extractArticle() {
  const url = window.location.href;
  const hostname = window.location.hostname;

  // Check if the page looks like an article
  const isReaderable = isProbablyReaderable(document);

  if (isReaderable) {
    try {
      // Clone document because Readability mutates the DOM
      const documentClone = document.cloneNode(true);
      const reader = new Readability(documentClone);
      const article = reader.parse();

      if (article) {
        return {
          success: true,
          isArticle: true,
          data: {
            title: article.title || document.title,
            textContent: article.textContent || '',
            excerpt: article.excerpt || '',
            byline: article.byline || '',
            siteName: article.siteName || hostname,
            publishedTime: article.publishedTime || getMetaContent('article:published_time'),
            length: article.length || 0,
            lang: article.lang || document.documentElement.lang || '',
            url,
            source: hostname,
          },
        };
      }
    } catch (err) {
      console.error('[ArticleTracker] Readability failed:', err);
    }
  }

  // Fallback: use meta tags and basic DOM extraction
  return {
    success: true,
    isArticle: false,
    data: {
      title: document.title || '',
      textContent: extractBasicContent(),
      excerpt: getMetaContent('description') || getMetaContent('og:description') || '',
      byline: getMetaContent('author') || '',
      siteName: getMetaContent('og:site_name') || hostname,
      publishedTime: getMetaContent('article:published_time') || '',
      length: 0,
      lang: document.documentElement.lang || '',
      url,
      source: hostname,
    },
  };
}

/**
 * Get content of a meta tag by name or property.
 */
function getMetaContent(nameOrProperty) {
  const meta =
    document.querySelector(`meta[name="${nameOrProperty}"]`) ||
    document.querySelector(`meta[property="${nameOrProperty}"]`);
  return meta?.content || '';
}

/**
 * Extract basic text content when Readability fails.
 * Grabs text from common article containers.
 */
function extractBasicContent() {
  const selectors = [
    'article',
    '[role="main"]',
    'main',
    '.post-content',
    '.article-content',
    '.entry-content',
    '#content',
  ];

  for (const selector of selectors) {
    const el = document.querySelector(selector);
    if (el && el.textContent.trim().length > 200) {
      return el.textContent.trim().slice(0, 15000);
    }
  }

  // Last resort: grab body text
  return document.body?.innerText?.slice(0, 5000) || '';
}
