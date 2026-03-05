import { describe, it, expect } from 'vitest';
import { seedStorage } from './setup.js';
import { storage } from '../shared/storage.js';

describe('storage — basic operations', () => {
  it('get() returns null for missing key', async () => {
    const result = await storage.get('nonexistent');
    expect(result).toBeNull();
  });

  it('set() + get() round-trips a value', async () => {
    await storage.set('key1', { hello: 'world' });
    const result = await storage.get('key1');
    expect(result).toEqual({ hello: 'world' });
  });

  it('remove() deletes a key', async () => {
    await storage.set('key1', 'value1');
    await storage.remove('key1');
    const result = await storage.get('key1');
    expect(result).toBeNull();
  });
});

describe('storage — Notion token', () => {
  it('getNotionToken() returns null when not set', async () => {
    expect(await storage.getNotionToken()).toBeNull();
  });

  it('setNotionToken() + getNotionToken() round-trips', async () => {
    await storage.setNotionToken('ntn_test_token');
    expect(await storage.getNotionToken()).toBe('ntn_test_token');
  });
});

describe('storage — Notion database ID', () => {
  it('setNotionDbId() + getNotionDbId() round-trips', async () => {
    await storage.setNotionDbId('db-123');
    expect(await storage.getNotionDbId()).toBe('db-123');
  });
});

describe('storage — Gemini API key', () => {
  it('setGeminiKey() + getGeminiKey() round-trips', async () => {
    await storage.setGeminiKey('AIza-test-key');
    expect(await storage.getGeminiKey()).toBe('AIza-test-key');
  });
});

describe('storage — user feedback', () => {
  it('getUserFeedback() returns empty array when no feedback', async () => {
    expect(await storage.getUserFeedback()).toEqual([]);
  });

  it('addUserFeedback() appends with timestamp', async () => {
    await storage.addUserFeedback({ action: 'read', title: 'Test Article' });
    const feedback = await storage.getUserFeedback();
    expect(feedback).toHaveLength(1);
    expect(feedback[0].action).toBe('read');
    expect(feedback[0].title).toBe('Test Article');
    expect(feedback[0].timestamp).toBeGreaterThan(0);
  });

  it('addUserFeedback() trims to 200 entries max', async () => {
    // Seed 200 existing entries
    const existing = Array.from({ length: 200 }, (_, i) => ({
      action: 'read',
      title: `Article ${i}`,
      timestamp: i,
    }));
    seedStorage({ userFeedback: existing });

    await storage.addUserFeedback({ action: 'read', title: 'New Article' });
    const feedback = await storage.getUserFeedback();
    expect(feedback).toHaveLength(200);
    // The newest entry should be the last one
    expect(feedback[199].title).toBe('New Article');
    // The oldest entry (index 0) should have been trimmed
    expect(feedback[0].title).toBe('Article 1');
  });
});

describe('storage — article notes (v3)', () => {
  it('getNotes() returns empty string for unknown page', async () => {
    expect(await storage.getNotes('page-unknown')).toBe('');
  });

  it('setNotes() + getNotes() round-trips', async () => {
    await storage.setNotes('page-1', 'My reading notes');
    expect(await storage.getNotes('page-1')).toBe('My reading notes');
  });

  it('setNotes() preserves notes for other pages', async () => {
    await storage.setNotes('page-1', 'Notes 1');
    await storage.setNotes('page-2', 'Notes 2');
    expect(await storage.getNotes('page-1')).toBe('Notes 1');
    expect(await storage.getNotes('page-2')).toBe('Notes 2');
  });

  it('deleteNotes() removes notes for a specific page', async () => {
    await storage.setNotes('page-1', 'Notes 1');
    await storage.setNotes('page-2', 'Notes 2');
    await storage.deleteNotes('page-1');
    expect(await storage.getNotes('page-1')).toBe('');
    expect(await storage.getNotes('page-2')).toBe('Notes 2');
  });
});

describe('storage — read events & velocity', () => {
  it('recordReadEvent() adds a timestamp', async () => {
    await storage.recordReadEvent();
    await storage.recordReadEvent();
    const events = await storage.get('readEvents');
    expect(events).toHaveLength(2);
    expect(events[0]).toBeGreaterThan(0);
  });

  it('recordReadEvent() trims to 100 entries max', async () => {
    seedStorage({ readEvents: Array.from({ length: 100 }, (_, i) => i) });
    await storage.recordReadEvent();
    const events = await storage.get('readEvents');
    expect(events).toHaveLength(100);
  });

  it('getReadingVelocity() calculates articles per week over 4 weeks', async () => {
    // Seed 8 events within last 4 weeks
    const now = Date.now();
    const events = Array.from({ length: 8 }, (_, i) => now - i * 86400000);
    seedStorage({ readEvents: events });

    const velocity = await storage.getReadingVelocity();
    // 8 events / 4 weeks = 2 per week
    expect(velocity).toBe(2);
  });

  it('getReadingVelocity() ignores events older than 4 weeks', async () => {
    const now = Date.now();
    const events = [
      now - 1000,             // recent
      now - 30 * 86400000,    // > 28 days ago → excluded
    ];
    seedStorage({ readEvents: events });

    const velocity = await storage.getReadingVelocity();
    // Only 1 recent event / 4 weeks = 0.25
    expect(velocity).toBe(0.25);
  });
});

describe('storage — reminder settings', () => {
  it('getReminderSettings() returns defaults when not set', async () => {
    const settings = await storage.getReminderSettings();
    expect(settings.enabled).toBe(true);
    expect(settings.dailyDigestHour).toBe(9);
  });

  it('setReminderSettings() + getReminderSettings() round-trips', async () => {
    await storage.setReminderSettings({ enabled: false, dailyDigestHour: 18 });
    const settings = await storage.getReminderSettings();
    expect(settings.enabled).toBe(false);
    expect(settings.dailyDigestHour).toBe(18);
  });
});
