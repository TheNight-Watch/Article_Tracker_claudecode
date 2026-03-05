import { describe, it, expect, vi, beforeEach } from 'vitest';
import { seedStorage } from './setup.js';
import {
  parseNotionPage,
  updateArticleStatus,
  syncNotesAndArchive,
  markNotInterested,
  toggleFavorite,
} from '../background/notion-api.js';

// Helper: mock a successful Notion API response
function mockNotionOk(data = {}) {
  globalThis.fetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => data,
    text: async () => JSON.stringify(data),
  });
}

beforeEach(() => {
  seedStorage({
    notionToken: 'ntn_test_token',
    notionDatabaseId: 'db-test-id',
  });
});

describe('parseNotionPage()', () => {
  it('extracts all fields from a Notion page object', () => {
    const page = {
      id: 'page-123',
      properties: {
        Title: { title: [{ plain_text: 'Test Article' }] },
        URL: { url: 'https://example.com/article' },
        Source: { rich_text: [{ plain_text: 'example.com' }] },
        Status: { select: { name: 'Reading' } },
        'Value Score': { number: 8 },
        'Novelty Level': { select: { name: 'Insightful' } },
        Category: { select: { name: 'Tech' } },
        Priority: { select: { name: 'High' } },
        Summary: { rich_text: [{ plain_text: 'A great article' }] },
        'Key Insights': { rich_text: [{ plain_text: '- Insight 1' }] },
        'Non-Consensus Points': { rich_text: [{ plain_text: '- Point 1' }] },
        Reasoning: { rich_text: [{ plain_text: 'Strong reasoning' }] },
        Tags: { multi_select: [{ name: 'ai' }, { name: 'tech' }] },
        'Word Count': { number: 1500 },
        'Est. Read Time': { number: 6 },
        'Saved At': { date: { start: '2024-03-15' } },
        'Read At': { date: { start: '2024-03-16' } },
        Favorite: { checkbox: true },
        Author: { rich_text: [{ plain_text: 'John Doe' }] },
        Excerpt: { rich_text: [{ plain_text: 'An excerpt...' }] },
        Notes: { rich_text: [{ plain_text: 'My reading notes' }] },
      },
    };

    const result = parseNotionPage(page);

    expect(result.id).toBe('page-123');
    expect(result.title).toBe('Test Article');
    expect(result.url).toBe('https://example.com/article');
    expect(result.source).toBe('example.com');
    expect(result.status).toBe('Reading');
    expect(result.valueScore).toBe(8);
    expect(result.noveltyLevel).toBe('Insightful');
    expect(result.category).toBe('Tech');
    expect(result.summary).toBe('A great article');
    expect(result.tags).toEqual(['ai', 'tech']);
    expect(result.favorite).toBe(true);
    expect(result.notes).toBe('My reading notes');
  });

  it('handles missing properties with safe defaults', () => {
    const page = { id: 'page-empty', properties: {} };
    const result = parseNotionPage(page);

    expect(result.id).toBe('page-empty');
    expect(result.title).toBe('Untitled');
    expect(result.url).toBe('');
    expect(result.status).toBe('Unread');
    expect(result.valueScore).toBeNull();
    expect(result.tags).toEqual([]);
    expect(result.favorite).toBe(false);
    expect(result.notes).toBe('');
  });
});

describe('updateArticleStatus()', () => {
  it('sets Read At when archiving (not when reading)', async () => {
    mockNotionOk();

    await updateArticleStatus('page-1', 'Archived');

    const callBody = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    expect(callBody.properties.Status.select.name).toBe('Archived');
    expect(callBody.properties['Read At']).toBeDefined();
    expect(callBody.properties['Read At'].date.start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('does NOT set Read At when setting to Reading', async () => {
    mockNotionOk();

    await updateArticleStatus('page-1', 'Reading');

    const callBody = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    expect(callBody.properties.Status.select.name).toBe('Reading');
    expect(callBody.properties['Read At']).toBeUndefined();
  });

  it('does NOT set Read At when setting to Unread', async () => {
    mockNotionOk();

    await updateArticleStatus('page-1', 'Unread');

    const callBody = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    expect(callBody.properties['Read At']).toBeUndefined();
  });
});

describe('syncNotesAndArchive() (v3)', () => {
  it('sets status to Archived with Read At and notes', async () => {
    mockNotionOk();

    await syncNotesAndArchive('page-1', 'Great article, key takeaway is X');

    const callBody = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    expect(callBody.properties.Status.select.name).toBe('Archived');
    expect(callBody.properties['Read At'].date.start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(callBody.properties.Notes.rich_text[0].text.content).toBe('Great article, key takeaway is X');
  });

  it('omits Notes property when notes are empty', async () => {
    mockNotionOk();

    await syncNotesAndArchive('page-1', '');

    const callBody = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    expect(callBody.properties.Status.select.name).toBe('Archived');
    expect(callBody.properties.Notes).toBeUndefined();
  });

  it('omits Notes property when notes are whitespace-only', async () => {
    mockNotionOk();

    await syncNotesAndArchive('page-1', '   ');

    const callBody = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    expect(callBody.properties.Notes).toBeUndefined();
  });

  it('truncates notes to 2000 characters', async () => {
    mockNotionOk();

    const longNotes = 'x'.repeat(3000);
    await syncNotesAndArchive('page-1', longNotes);

    const callBody = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    expect(callBody.properties.Notes.rich_text[0].text.content.length).toBe(2000);
  });
});

describe('markNotInterested() (v3)', () => {
  it('archives with [Not Interested] marker in notes', async () => {
    mockNotionOk();

    await markNotInterested('page-1');

    const callBody = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    expect(callBody.properties.Status.select.name).toBe('Archived');
    expect(callBody.properties.Notes.rich_text[0].text.content).toBe('[Not Interested]');
  });
});

describe('toggleFavorite()', () => {
  it('sets Favorite checkbox to true', async () => {
    mockNotionOk();

    await toggleFavorite('page-1', true);

    const callBody = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    expect(callBody.properties.Favorite.checkbox).toBe(true);
  });

  it('sets Favorite checkbox to false', async () => {
    mockNotionOk();

    await toggleFavorite('page-1', false);

    const callBody = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    expect(callBody.properties.Favorite.checkbox).toBe(false);
  });
});

describe('Notion API error handling', () => {
  it('throws when token is not configured', async () => {
    await chrome.storage.local.clear();

    await expect(updateArticleStatus('page-1', 'Archived'))
      .rejects.toThrow('Notion token not configured');
  });

  it('throws with API error message on non-ok response', async () => {
    globalThis.fetch.mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => '{"message":"Invalid token"}',
    });

    await expect(updateArticleStatus('page-1', 'Archived'))
      .rejects.toThrow('Notion API 401');
  });
});
