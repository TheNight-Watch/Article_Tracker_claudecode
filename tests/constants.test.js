import { describe, it, expect } from 'vitest';
import {
  STATUS,
  NOVELTY,
  PRIORITY,
  CATEGORIES,
  NOVELTY_COLORS,
  scoreToPriority,
  scoreToColor,
  STORAGE_KEYS,
  MSG,
  READING_SPEED_WPM,
} from '../shared/constants.js';

describe('STATUS enum', () => {
  it('has exactly 3 states (Unread, Reading, Archived)', () => {
    expect(Object.keys(STATUS)).toHaveLength(3);
    expect(STATUS.UNREAD).toBe('Unread');
    expect(STATUS.READING).toBe('Reading');
    expect(STATUS.ARCHIVED).toBe('Archived');
  });

  it('does NOT have a READ status (removed in v3)', () => {
    expect(STATUS).not.toHaveProperty('READ');
  });
});

describe('NOVELTY enum', () => {
  it('has 5 levels in descending order of significance', () => {
    expect(Object.keys(NOVELTY)).toHaveLength(5);
    expect(NOVELTY.BREAKTHROUGH).toBe('Breakthrough');
    expect(NOVELTY.INSIGHTFUL).toBe('Insightful');
    expect(NOVELTY.INFORMATIVE).toBe('Informative');
    expect(NOVELTY.CONVENTIONAL).toBe('Conventional');
    expect(NOVELTY.REDUNDANT).toBe('Redundant');
  });
});

describe('NOVELTY_COLORS', () => {
  it('maps every NOVELTY value to a hex color', () => {
    for (const level of Object.values(NOVELTY)) {
      expect(NOVELTY_COLORS[level]).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });
});

describe('scoreToPriority()', () => {
  it('returns High for scores >= 8', () => {
    expect(scoreToPriority(8)).toBe(PRIORITY.HIGH);
    expect(scoreToPriority(10)).toBe(PRIORITY.HIGH);
  });

  it('returns Medium for scores 5-7', () => {
    expect(scoreToPriority(5)).toBe(PRIORITY.MEDIUM);
    expect(scoreToPriority(7)).toBe(PRIORITY.MEDIUM);
  });

  it('returns Low for scores < 5', () => {
    expect(scoreToPriority(4)).toBe(PRIORITY.LOW);
    expect(scoreToPriority(1)).toBe(PRIORITY.LOW);
  });
});

describe('scoreToColor()', () => {
  it('returns green for high scores (>= 8)', () => {
    expect(scoreToColor(9)).toBe('#10B981');
  });

  it('returns amber for medium scores (5-7)', () => {
    expect(scoreToColor(6)).toBe('#F59E0B');
  });

  it('returns gray for low scores (< 5)', () => {
    expect(scoreToColor(3)).toBe('#9CA3AF');
  });
});

describe('STORAGE_KEYS', () => {
  it('includes ARTICLE_NOTES key (added in v3)', () => {
    expect(STORAGE_KEYS.ARTICLE_NOTES).toBe('articleNotes');
  });

  it('has all expected keys', () => {
    const expected = [
      'NOTION_TOKEN', 'NOTION_DB_ID', 'GEMINI_API_KEY',
      'USER_PROFILE', 'USER_FEEDBACK', 'PENDING_SUMMARIES',
      'ARTICLE_CACHE', 'REMINDER_SETTINGS', 'READ_EVENTS',
      'ARTICLE_NOTES',
    ];
    for (const key of expected) {
      expect(STORAGE_KEYS).toHaveProperty(key);
    }
  });
});

describe('MSG types', () => {
  it('includes new v3 reading flow message types', () => {
    expect(MSG.SYNC_TO_NOTION).toBe('SYNC_TO_NOTION');
    expect(MSG.SAVE_NOTES).toBe('SAVE_NOTES');
    expect(MSG.NOT_INTERESTED).toBe('NOT_INTERESTED');
  });

  it('includes core message types', () => {
    expect(MSG.EXTRACT_ARTICLE).toBe('EXTRACT_ARTICLE');
    expect(MSG.SAVE_ARTICLE).toBe('SAVE_ARTICLE');
    expect(MSG.UPDATE_STATUS).toBe('UPDATE_STATUS');
    expect(MSG.QUERY_ARTICLES).toBe('QUERY_ARTICLES');
  });
});

describe('CATEGORIES', () => {
  it('is a non-empty array of strings', () => {
    expect(Array.isArray(CATEGORIES)).toBe(true);
    expect(CATEGORIES.length).toBeGreaterThan(0);
    for (const cat of CATEGORIES) {
      expect(typeof cat).toBe('string');
    }
  });

  it('includes core categories', () => {
    expect(CATEGORIES).toContain('Tech');
    expect(CATEGORIES).toContain('Science');
    expect(CATEGORIES).toContain('Other');
  });
});

describe('READING_SPEED_WPM', () => {
  it('is a reasonable reading speed', () => {
    expect(READING_SPEED_WPM).toBeGreaterThan(100);
    expect(READING_SPEED_WPM).toBeLessThan(500);
  });
});
