import { describe, it, expect, vi } from 'vitest';
import { seedStorage } from './setup.js';
import { getProfile, saveProfile, trackFeedback, buildPreferenceLearningPrompt } from '../background/user-profile.js';

describe('getProfile()', () => {
  it('returns default profile when none is saved', async () => {
    const profile = await getProfile();
    expect(profile.role).toBe('');
    expect(profile.isConfigured).toBe(false);
  });

  it('returns saved profile when one exists', async () => {
    seedStorage({
      userProfile: { role: 'Engineer', expertise: { 'AI / ML': 'expert' }, isConfigured: true },
    });

    const profile = await getProfile();
    expect(profile.role).toBe('Engineer');
    expect(profile.isConfigured).toBe(true);
  });
});

describe('saveProfile()', () => {
  it('saves profile with isConfigured = true', async () => {
    await saveProfile({ role: 'Designer', expertise: {} });

    const profile = await getProfile();
    expect(profile.role).toBe('Designer');
    expect(profile.isConfigured).toBe(true);
  });
});

describe('trackFeedback()', () => {
  it('records feedback with article metadata', async () => {
    await trackFeedback('read', {
      title: 'Test Article',
      category: 'Tech',
      tags: ['ai'],
      valueScore: 8,
      source: 'example.com',
    });

    const feedback = await (await import('../shared/storage.js')).storage.getUserFeedback();
    expect(feedback).toHaveLength(1);
    expect(feedback[0].action).toBe('read');
    expect(feedback[0].title).toBe('Test Article');
    expect(feedback[0].category).toBe('Tech');
    expect(feedback[0].valueScore).toBe(8);
  });

  it('supports not_interested action (v3)', async () => {
    await trackFeedback('not_interested', {
      title: 'Boring Article',
      category: 'News',
      tags: [],
      valueScore: 3,
      source: 'clickbait.com',
    });

    const feedback = await (await import('../shared/storage.js')).storage.getUserFeedback();
    expect(feedback[0].action).toBe('not_interested');
  });

  it('handles missing metadata fields gracefully', async () => {
    await trackFeedback('read', {});

    const feedback = await (await import('../shared/storage.js')).storage.getUserFeedback();
    expect(feedback[0].title).toBe('');
    expect(feedback[0].category).toBe('');
    expect(feedback[0].tags).toEqual([]);
    expect(feedback[0].valueScore).toBe(0);
  });
});

describe('buildPreferenceLearningPrompt()', () => {
  it('generates prompt with all 4 feedback categories', () => {
    const feedback = [
      { action: 'read', title: 'AI Article', category: 'Tech', valueScore: 8 },
      { action: 'archived_unread', title: 'Boring Article', category: 'News', valueScore: 3 },
      { action: 'favorited', title: 'Loved Article', category: 'Science', valueScore: 9 },
      { action: 'not_interested', title: 'Not My Thing', category: 'Health', valueScore: 4 },
    ];

    const prompt = buildPreferenceLearningPrompt(feedback);

    expect(prompt).toContain('Articles they READ (valued)');
    expect(prompt).toContain('AI Article');
    expect(prompt).toContain('Articles they ARCHIVED WITHOUT READING (skipped)');
    expect(prompt).toContain('Boring Article');
    expect(prompt).toContain('Articles they FAVORITED (loved)');
    expect(prompt).toContain('Loved Article');
    expect(prompt).toContain('NOT INTERESTED (strong negative signal)');
    expect(prompt).toContain('Not My Thing');
    expect(prompt).toContain('Respond in JSON');
  });

  it('shows "None yet" for empty feedback categories', () => {
    const prompt = buildPreferenceLearningPrompt([]);

    expect(prompt).toContain('None yet');
  });

  it('limits articles per category to prevent oversized prompts', () => {
    // 50 read articles — should only show the last 30
    const feedback = Array.from({ length: 50 }, (_, i) => ({
      action: 'read',
      title: `Article ${i}`,
      category: 'Tech',
      valueScore: 7,
    }));

    const prompt = buildPreferenceLearningPrompt(feedback);

    // Should contain Article 49 (last) but not Article 0 (too old)
    expect(prompt).toContain('Article 49');
    expect(prompt).not.toContain('Article 0');
  });
});
