import { NOTION_API_VERSION, NOTION_BASE_URL, STATUS } from '../shared/constants.js';
import { storage } from '../shared/storage.js';
import { toNotionDate } from '../shared/utils.js';

/**
 * Make an authenticated request to the Notion API.
 */
async function notionFetch(endpoint, method = 'GET', body = null) {
  const token = await storage.getNotionToken();
  if (!token) throw new Error('Notion token not configured');

  const options = {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_API_VERSION,
      'Content-Type': 'application/json',
    },
  };

  if (body) options.body = JSON.stringify(body);

  const response = await fetch(`${NOTION_BASE_URL}${endpoint}`, options);

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Notion API ${response.status}: ${errorBody}`);
  }

  return response.json();
}

/**
 * Parse a Notion page into a simplified article object.
 * Moved here from reminder-engine.js to decouple dependencies.
 */
export function parseNotionPage(page) {
  const props = page.properties;
  return {
    id: page.id,
    title: props.Title?.title?.[0]?.plain_text || 'Untitled',
    url: props.URL?.url || '',
    source: props.Source?.rich_text?.[0]?.plain_text || '',
    status: props.Status?.select?.name || STATUS.UNREAD,
    valueScore: props['Value Score']?.number || null,
    noveltyLevel: props['Novelty Level']?.select?.name || null,
    category: props.Category?.select?.name || null,
    priority: props.Priority?.select?.name || null,
    summary: props.Summary?.rich_text?.[0]?.plain_text || '',
    keyInsights: props['Key Insights']?.rich_text?.[0]?.plain_text || '',
    nonConsensusPoints: props['Non-Consensus Points']?.rich_text?.[0]?.plain_text || '',
    reasoning: props.Reasoning?.rich_text?.[0]?.plain_text || '',
    tags: props.Tags?.multi_select?.map((t) => t.name) || [],
    wordCount: props['Word Count']?.number || 0,
    readTime: props['Est. Read Time']?.number || 0,
    savedAt: props['Saved At']?.date?.start || '',
    readAt: props['Read At']?.date?.start || '',
    favorite: props.Favorite?.checkbox || false,
    author: props.Author?.rich_text?.[0]?.plain_text || '',
    excerpt: props.Excerpt?.rich_text?.[0]?.plain_text || '',
    notes: props.Notes?.rich_text?.[0]?.plain_text || '',
  };
}

/**
 * Create a new article page in the Notion database.
 * Returns the created page object (with page.id).
 */
export async function createArticlePage(articleData) {
  const databaseId = await storage.getNotionDbId();
  if (!databaseId) throw new Error('Notion database ID not configured');

  const properties = {
    Title: {
      title: [{ text: { content: articleData.title || 'Untitled' } }],
    },
    URL: { url: articleData.url },
    Source: {
      rich_text: [{ text: { content: articleData.source || '' } }],
    },
    Status: { select: { name: STATUS.UNREAD } },
    'Saved At': { date: { start: toNotionDate() } },
  };

  // Optional properties
  if (articleData.author) {
    properties.Author = {
      rich_text: [{ text: { content: articleData.author } }],
    };
  }

  if (articleData.excerpt) {
    properties.Excerpt = {
      rich_text: [{ text: { content: articleData.excerpt.slice(0, 2000) } }],
    };
  }

  if (articleData.wordCount) {
    properties['Word Count'] = { number: articleData.wordCount };
  }

  if (articleData.readTime) {
    properties['Est. Read Time'] = { number: articleData.readTime };
  }

  if (articleData.publishedTime) {
    try {
      properties.Published = {
        date: { start: toNotionDate(new Date(articleData.publishedTime)) },
      };
    } catch {
      // Ignore invalid dates
    }
  }

  if (articleData.tags && articleData.tags.length > 0) {
    properties.Tags = {
      multi_select: articleData.tags.map((tag) => ({ name: tag })),
    };
  }

  // Build page body with article text (for full-text search in Notion)
  const children = [];
  if (articleData.textContent) {
    // Notion blocks have a 2000-char limit per rich_text element
    const chunks = splitText(articleData.textContent, 1800);
    for (const chunk of chunks.slice(0, 50)) {
      // Max 50 blocks per request
      children.push({
        object: 'block',
        type: 'paragraph',
        paragraph: {
          rich_text: [{ text: { content: chunk } }],
        },
      });
    }
  }

  const body = {
    parent: { database_id: databaseId },
    properties,
  };

  if (children.length > 0) {
    body.children = children;
  }

  return notionFetch('/pages', 'POST', body);
}

/**
 * Update a page's properties after AI assessment/summary.
 */
export async function updatePageWithAssessment(pageId, assessment) {
  const properties = {};

  if (assessment.valueScore != null) {
    properties['Value Score'] = { number: assessment.valueScore };
  }

  if (assessment.noveltyLevel) {
    properties['Novelty Level'] = { select: { name: assessment.noveltyLevel } };
  }

  if (assessment.nonConsensusPoints &&
      (Array.isArray(assessment.nonConsensusPoints) ? assessment.nonConsensusPoints.length > 0 : assessment.nonConsensusPoints)) {
    const points = Array.isArray(assessment.nonConsensusPoints)
      ? assessment.nonConsensusPoints.join('\n- ')
      : assessment.nonConsensusPoints;
    properties['Non-Consensus Points'] = {
      rich_text: [{ text: { content: ('- ' + points).slice(0, 2000) } }],
    };
  }

  if (assessment.reasoning) {
    properties.Reasoning = {
      rich_text: [{ text: { content: assessment.reasoning.slice(0, 2000) } }],
    };
  }

  if (assessment.priority) {
    properties.Priority = { select: { name: assessment.priority } };
  }

  return notionFetch(`/pages/${pageId}`, 'PATCH', { properties });
}

/**
 * Update a page with the detailed summary.
 */
export async function updatePageWithSummary(pageId, summaryData) {
  const properties = {};

  if (summaryData.summary) {
    properties.Summary = {
      rich_text: [{ text: { content: summaryData.summary.slice(0, 2000) } }],
    };
  }

  if (summaryData.keyInsights) {
    const insights = Array.isArray(summaryData.keyInsights)
      ? summaryData.keyInsights.map((i) => `- ${i}`).join('\n')
      : summaryData.keyInsights;
    properties['Key Insights'] = {
      rich_text: [{ text: { content: insights.slice(0, 2000) } }],
    };
  }

  if (summaryData.category) {
    properties.Category = { select: { name: summaryData.category } };
  }

  if (summaryData.suggestedTags && summaryData.suggestedTags.length > 0) {
    properties.Tags = {
      multi_select: summaryData.suggestedTags.map((tag) => ({ name: tag })),
    };
  }

  return notionFetch(`/pages/${pageId}`, 'PATCH', { properties });
}

/**
 * Update article status (Unread → Read, etc.)
 */
export async function updateArticleStatus(pageId, status) {
  const properties = {
    Status: { select: { name: status } },
  };

  if (status === STATUS.ARCHIVED) {
    properties['Read At'] = { date: { start: toNotionDate() } };
  }

  return notionFetch(`/pages/${pageId}`, 'PATCH', { properties });
}

/**
 * Toggle favorite on an article.
 */
export async function toggleFavorite(pageId, isFavorite) {
  return notionFetch(`/pages/${pageId}`, 'PATCH', {
    properties: {
      Favorite: { checkbox: isFavorite },
    },
  });
}

/**
 * Sync user notes to Notion page and archive the article.
 * Called when user clicks "Save to Notion" after reading.
 */
export async function syncNotesAndArchive(pageId, notes) {
  const properties = {
    Status: { select: { name: STATUS.ARCHIVED } },
    'Read At': { date: { start: toNotionDate() } },
  };

  if (notes && notes.trim()) {
    properties.Notes = {
      rich_text: [{ text: { content: notes.slice(0, 2000) } }],
    };
  }

  return notionFetch(`/pages/${pageId}`, 'PATCH', { properties });
}

/**
 * Archive article as not interested.
 */
export async function markNotInterested(pageId) {
  return notionFetch(`/pages/${pageId}`, 'PATCH', {
    properties: {
      Status: { select: { name: STATUS.ARCHIVED } },
      Notes: {
        rich_text: [{ text: { content: '[Not Interested]' } }],
      },
    },
  });
}

/**
 * Check if an article with this URL already exists in the database.
 * Returns the existing page (with parsed properties) or null.
 */
export async function checkDuplicate(url) {
  const databaseId = await storage.getNotionDbId();
  if (!databaseId) throw new Error('Notion database ID not configured');

  const result = await notionFetch(`/databases/${databaseId}/query`, 'POST', {
    filter: {
      property: 'URL',
      url: { equals: url },
    },
    page_size: 1,
  });

  return result.results.length > 0 ? result.results[0] : null;
}

/**
 * Query articles from the database with optional filters.
 */
export async function queryArticles({
  status,
  category,
  minScore,
  sortBy = 'Saved At',
  sortDirection = 'descending',
  pageSize = 20,
  startCursor,
} = {}) {
  const databaseId = await storage.getNotionDbId();
  if (!databaseId) throw new Error('Notion database ID not configured');

  const filters = [];

  if (status) {
    filters.push({
      property: 'Status',
      select: { equals: status },
    });
  }

  if (category) {
    filters.push({
      property: 'Category',
      select: { equals: category },
    });
  }

  if (minScore != null) {
    filters.push({
      property: 'Value Score',
      number: { greater_than_or_equal_to: minScore },
    });
  }

  const body = {
    sorts: [{ property: sortBy, direction: sortDirection }],
    page_size: pageSize,
  };

  if (filters.length === 1) {
    body.filter = filters[0];
  } else if (filters.length > 1) {
    body.filter = { and: filters };
  }

  if (startCursor) {
    body.start_cursor = startCursor;
  }

  return notionFetch(`/databases/${databaseId}/query`, 'POST', body);
}

/**
 * Get reading statistics from the database.
 */
export async function getReadingStats() {
  const databaseId = await storage.getNotionDbId();
  if (!databaseId) return null;

  // Query all articles (we'll aggregate client-side)
  const allArticles = [];
  let hasMore = true;
  let cursor = undefined;

  while (hasMore) {
    const result = await notionFetch(`/databases/${databaseId}/query`, 'POST', {
      page_size: 100,
      ...(cursor ? { start_cursor: cursor } : {}),
    });
    allArticles.push(...result.results);
    hasMore = result.has_more;
    cursor = result.next_cursor;
    // Safety limit: max 500 articles for stats
    if (allArticles.length >= 500) break;
  }

  const now = new Date();
  const oneWeekAgo = new Date(now - 7 * 86400000);
  const oneMonthAgo = new Date(now - 30 * 86400000);

  const stats = {
    total: allArticles.length,
    unread: 0,
    reading: 0,
    archived: 0,
    readThisWeek: 0,
    readThisMonth: 0,
    avgValueScore: 0,
    highValue: 0,
    topCategories: {},
  };

  let scoreSum = 0;
  let scoreCount = 0;

  for (const page of allArticles) {
    const props = page.properties;
    const statusVal = props.Status?.select?.name;
    const score = props['Value Score']?.number;
    const readAt = props['Read At']?.date?.start;
    const category = props.Category?.select?.name;

    if (statusVal === STATUS.UNREAD) stats.unread++;
    else if (statusVal === STATUS.READING) stats.reading++;
    else if (statusVal === STATUS.ARCHIVED) stats.archived++;

    if (score != null) {
      scoreSum += score;
      scoreCount++;
      if (score >= 8) stats.highValue++;
    }

    if (readAt) {
      const readDate = new Date(readAt);
      if (readDate >= oneWeekAgo) stats.readThisWeek++;
      if (readDate >= oneMonthAgo) stats.readThisMonth++;
    }

    if (category) {
      stats.topCategories[category] = (stats.topCategories[category] || 0) + 1;
    }
  }

  stats.avgValueScore = scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 10) / 10 : 0;

  return stats;
}

/**
 * Validate Notion connection by querying the database.
 * Returns database title on success, throws on failure.
 */
export async function validateConnection() {
  const databaseId = await storage.getNotionDbId();
  if (!databaseId) throw new Error('Database ID not configured');

  const result = await notionFetch(`/databases/${databaseId}`, 'GET');
  const title = result.title?.[0]?.plain_text || 'Untitled Database';
  return title;
}

/**
 * Split text into chunks of maxLength, breaking at sentence/paragraph boundaries.
 */
function splitText(text, maxLength) {
  const chunks = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (remaining.length <= maxLength) {
      chunks.push(remaining);
      break;
    }

    let breakPoint = remaining.lastIndexOf('\n', maxLength);
    if (breakPoint < maxLength * 0.5) {
      breakPoint = remaining.lastIndexOf('. ', maxLength);
    }
    if (breakPoint < maxLength * 0.5) {
      breakPoint = remaining.lastIndexOf(' ', maxLength);
    }
    if (breakPoint < maxLength * 0.5) {
      breakPoint = maxLength;
    }

    chunks.push(remaining.slice(0, breakPoint + 1).trim());
    remaining = remaining.slice(breakPoint + 1).trim();
  }

  return chunks;
}
