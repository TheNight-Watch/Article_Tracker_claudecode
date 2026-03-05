import { describe, it, expect, vi, beforeEach } from 'vitest';
import { seedStorage } from './setup.js';
import { runAIPipeline, assessArticle, summarizeArticle } from '../background/gemini-api.js';

// Helper to create a mock Gemini API response
function mockGeminiResponse(data) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{
        content: {
          parts: [{ text: JSON.stringify(data) }],
        },
      }],
    }),
  };
}

beforeEach(() => {
  seedStorage({ geminiApiKey: 'test-api-key' });
});

describe('assessArticle()', () => {
  it('calls Gemini API and returns normalized assessment', async () => {
    globalThis.fetch.mockResolvedValue(mockGeminiResponse({
      valueScore: 8,
      noveltyLevel: 'Insightful',
      nonConsensusPoints: ['Point 1', 'Point 2'],
      reasoning: 'Strong article with novel insights.',
      worthReading: true,
    }));

    const result = await assessArticle('Article content here', 'Test Title', 'example.com');

    expect(result.valueScore).toBe(8);
    expect(result.noveltyLevel).toBe('Insightful');
    expect(result.nonConsensusPoints).toEqual(['Point 1', 'Point 2']);
    expect(result.reasoning).toBe('Strong article with novel insights.');
    expect(result.worthReading).toBe(true);
    expect(result.priority).toBe('High');
  });

  it('clamps score to 1-10 range', async () => {
    globalThis.fetch.mockResolvedValue(mockGeminiResponse({
      valueScore: 15,
      noveltyLevel: 'Breakthrough',
      nonConsensusPoints: [],
      reasoning: 'test',
      worthReading: true,
    }));

    const result = await assessArticle('text', 'title', 'source');
    expect(result.valueScore).toBe(10);
  });

  it('falls back to score-based novelty level for invalid noveltyLevel', async () => {
    globalThis.fetch.mockResolvedValue(mockGeminiResponse({
      valueScore: 9,
      noveltyLevel: 'InvalidLevel',
      nonConsensusPoints: [],
      reasoning: 'test',
      worthReading: true,
    }));

    const result = await assessArticle('text', 'title', 'source');
    // Score 9 → Breakthrough
    expect(result.noveltyLevel).toBe('Breakthrough');
  });

  it('throws when API key is not configured', async () => {
    // Clear the API key
    await chrome.storage.local.clear();

    await expect(assessArticle('text', 'title', 'source'))
      .rejects.toThrow('Gemini API key not configured');
  });
});

describe('summarizeArticle()', () => {
  it('returns summary data with validated category', async () => {
    globalThis.fetch.mockResolvedValue(mockGeminiResponse({
      summary: 'Article summary here',
      keyInsights: ['Insight 1', 'Insight 2'],
      category: 'Tech',
      suggestedTags: ['ai', 'programming'],
    }));

    const result = await summarizeArticle('text', 'title', 'source');

    expect(result.summary).toBe('Article summary here');
    expect(result.keyInsights).toEqual(['Insight 1', 'Insight 2']);
    expect(result.category).toBe('Tech');
    expect(result.suggestedTags).toEqual(['ai', 'programming']);
  });

  it('defaults to "Other" for invalid category', async () => {
    globalThis.fetch.mockResolvedValue(mockGeminiResponse({
      summary: 'Summary',
      keyInsights: [],
      category: 'NotACategory',
      suggestedTags: [],
    }));

    const result = await summarizeArticle('text', 'title', 'source');
    expect(result.category).toBe('Other');
  });
});

describe('runAIPipeline()', () => {
  it('always runs AI assessment even for empty content (v3 fix)', async () => {
    // This is the core behavior change — no more "Article content too short" fallback
    globalThis.fetch.mockResolvedValue(mockGeminiResponse({
      valueScore: 7,
      noveltyLevel: 'Insightful',
      nonConsensusPoints: [],
      reasoning: 'Evaluated based on title and source',
      worthReading: true,
    }));

    const result = await runAIPipeline({ textContent: '', title: 'Important Title', source: 'arxiv.org' });

    // Should have actually called the API, not returned a hardcoded fallback
    expect(globalThis.fetch).toHaveBeenCalled();
    expect(result.assessment.valueScore).toBe(7);
    expect(result.assessment.reasoning).toBe('Evaluated based on title and source');
  });

  it('runs summary phase when assessment says worthReading', async () => {
    // First call: assessment (worthReading = true)
    // Second call: summary
    globalThis.fetch
      .mockResolvedValueOnce(mockGeminiResponse({
        valueScore: 8,
        noveltyLevel: 'Insightful',
        nonConsensusPoints: [],
        reasoning: 'Good article',
        worthReading: true,
      }))
      .mockResolvedValueOnce(mockGeminiResponse({
        summary: 'Detailed summary',
        keyInsights: ['Insight 1'],
        category: 'Tech',
        suggestedTags: ['ai'],
      }));

    const result = await runAIPipeline({ textContent: 'Long article text', title: 'Title', source: 'source' });

    expect(result.assessment.valueScore).toBe(8);
    expect(result.summary).not.toBeNull();
    expect(result.summary.summary).toBe('Detailed summary');
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it('skips summary when score < 5 (not worth reading)', async () => {
    globalThis.fetch.mockResolvedValue(mockGeminiResponse({
      valueScore: 3,
      noveltyLevel: 'Conventional',
      nonConsensusPoints: [],
      reasoning: 'Nothing new',
      worthReading: false,
    }));

    const result = await runAIPipeline({ textContent: 'Text', title: 'Title', source: 'source' });

    expect(result.assessment.worthReading).toBe(false);
    expect(result.summary).toBeNull();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('handles null textContent gracefully', async () => {
    globalThis.fetch.mockResolvedValue(mockGeminiResponse({
      valueScore: 5,
      noveltyLevel: 'Informative',
      nonConsensusPoints: [],
      reasoning: 'Assessed from title only',
      worthReading: true,
    }));

    // Should not throw even with null textContent
    const result = await runAIPipeline({ textContent: null, title: 'Title', source: 'src' });
    expect(result.assessment.valueScore).toBe(5);
  });

  it('returns partial result if summary fails', async () => {
    // Use fake timers to skip retryWithBackoff delays (2s + 4s)
    vi.useFakeTimers();

    // First call succeeds (assessment). All subsequent calls reject
    // (summary attempts — retryWithBackoff makes up to 3 attempts).
    globalThis.fetch
      .mockResolvedValueOnce(mockGeminiResponse({
        valueScore: 7,
        noveltyLevel: 'Insightful',
        nonConsensusPoints: [],
        reasoning: 'Good',
        worthReading: true,
      }))
      .mockRejectedValue(new Error('Summary API error'));

    // Run pipeline and advance timers concurrently
    const pipelinePromise = runAIPipeline({ textContent: 'text', title: 'title', source: 'source' });

    // Advance timers to skip retry delays
    await vi.advanceTimersByTimeAsync(10000);

    const result = await pipelinePromise;

    // Assessment should still succeed
    expect(result.assessment.valueScore).toBe(7);
    // Summary should be null due to failure
    expect(result.summary).toBeNull();

    vi.useRealTimers();
  });
});
