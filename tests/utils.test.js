import { describe, it, expect, vi } from 'vitest';
import {
  extractDomain,
  estimateReadTime,
  countWords,
  truncate,
  timeAgo,
  formatDate,
  toNotionDate,
  retryWithBackoff,
} from '../shared/utils.js';

describe('extractDomain()', () => {
  it('extracts hostname from a full URL', () => {
    expect(extractDomain('https://blog.example.com/post/123')).toBe('blog.example.com');
  });

  it('handles URLs with ports', () => {
    expect(extractDomain('http://localhost:3000/path')).toBe('localhost');
  });

  it('returns the input string for invalid URLs', () => {
    expect(extractDomain('not-a-url')).toBe('not-a-url');
  });
});

describe('countWords()', () => {
  it('counts Latin words correctly', () => {
    expect(countWords('hello world foo bar')).toBe(4);
  });

  it('handles empty/null input', () => {
    expect(countWords('')).toBe(0);
    expect(countWords(null)).toBe(0);
    expect(countWords(undefined)).toBe(0);
  });

  it('counts CJK characters (2 chars ≈ 1 word)', () => {
    // 13 CJK characters → round(13/2) = 7 word equivalents
    expect(countWords('这是一段中文测试的文本内容')).toBe(7);
  });

  it('handles mixed CJK and Latin text', () => {
    const text = 'Hello 世界 World 你好';
    const result = countWords(text);
    // "Hello", "World" = 2 latin words + 4 CJK chars → 2 word equivalents
    expect(result).toBe(4);
  });
});

describe('estimateReadTime()', () => {
  it('returns at least 1 minute', () => {
    expect(estimateReadTime(10)).toBe(1);
    expect(estimateReadTime(0)).toBe(1);
  });

  it('calculates read time based on READING_SPEED_WPM (238)', () => {
    // 476 words / 238 wpm = 2 minutes
    expect(estimateReadTime(476)).toBe(2);
  });

  it('rounds to nearest minute', () => {
    // 300 / 238 ≈ 1.26 → rounds to 1
    expect(estimateReadTime(300)).toBe(1);
    // 500 / 238 ≈ 2.1 → rounds to 2
    expect(estimateReadTime(500)).toBe(2);
  });
});

describe('truncate()', () => {
  it('returns short text unchanged', () => {
    expect(truncate('hello', 200)).toBe('hello');
  });

  it('returns null/undefined unchanged', () => {
    expect(truncate(null)).toBe(null);
    expect(truncate(undefined)).toBe(undefined);
  });

  it('truncates long text with ellipsis', () => {
    const long = 'a '.repeat(200);
    const result = truncate(long, 20);
    expect(result.endsWith('...')).toBe(true);
    expect(result.length).toBeLessThanOrEqual(24); // 20 + '...'
  });

  it('breaks at word boundary when possible', () => {
    const text = 'The quick brown fox jumps over the lazy dog';
    const result = truncate(text, 20);
    expect(result).toBe('The quick brown fox...');
  });
});

describe('timeAgo()', () => {
  it('returns "just now" for very recent times', () => {
    const now = new Date().toISOString();
    expect(timeAgo(now)).toBe('just now');
  });

  it('returns minutes ago for recent times', () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60000).toISOString();
    expect(timeAgo(fiveMinAgo)).toBe('5m ago');
  });

  it('returns hours ago', () => {
    const threeHoursAgo = new Date(Date.now() - 3 * 3600000).toISOString();
    expect(timeAgo(threeHoursAgo)).toBe('3h ago');
  });

  it('returns days ago', () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 86400000).toISOString();
    expect(timeAgo(twoDaysAgo)).toBe('2d ago');
  });
});

describe('formatDate()', () => {
  it('returns empty string for falsy input', () => {
    expect(formatDate('')).toBe('');
    expect(formatDate(null)).toBe('');
    expect(formatDate(undefined)).toBe('');
  });

  it('formats ISO date to short display', () => {
    const result = formatDate('2024-06-15');
    expect(result).toMatch(/Jun/);
    expect(result).toMatch(/15/);
    expect(result).toMatch(/2024/);
  });
});

describe('toNotionDate()', () => {
  it('returns ISO date-only string (YYYY-MM-DD)', () => {
    const result = toNotionDate(new Date('2024-03-15T14:30:00Z'));
    expect(result).toBe('2024-03-15');
  });

  it('defaults to today', () => {
    const result = toNotionDate();
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('retryWithBackoff()', () => {
  it('returns on first successful call', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    const result = await retryWithBackoff(fn, 3, 1);
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries on failure and succeeds on subsequent attempt', async () => {
    const fn = vi.fn()
      .mockRejectedValueOnce(new Error('fail 1'))
      .mockResolvedValue('ok');
    const result = await retryWithBackoff(fn, 3, 1);
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('throws after exhausting all retries', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('always fail'));
    await expect(retryWithBackoff(fn, 2, 1)).rejects.toThrow('always fail');
    expect(fn).toHaveBeenCalledTimes(3); // initial + 2 retries
  });
});
