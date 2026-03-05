import { GEMINI_MODEL, GEMINI_BASE_URL, CATEGORIES, DEFAULT_TAGS, NOVELTY } from '../shared/constants.js';
import { scoreToPriority } from '../shared/constants.js';
import { storage } from '../shared/storage.js';
import { retryWithBackoff } from '../shared/utils.js';

/**
 * Call the Gemini API with structured JSON output.
 */
async function callGemini(prompt, schema) {
  const apiKey = await storage.getGeminiKey();
  if (!apiKey) throw new Error('Gemini API key not configured');

  const url = `${GEMINI_BASE_URL}/${GEMINI_MODEL}:generateContent?key=${apiKey}`;

  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.3,
    },
  };

  if (schema) {
    body.generationConfig.responseSchema = schema;
  }

  const response = await retryWithBackoff(async () => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (res.status === 429) {
      throw new Error('Rate limited');
    }

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Gemini API ${res.status}: ${errorText}`);
    }

    return res.json();
  }, 2, 2000);

  // Extract text from Gemini response
  const text = response.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty Gemini response');

  return JSON.parse(text);
}

/**
 * Phase A: Assess article value based on user profile.
 * Returns { valueScore, noveltyLevel, nonConsensusPoints, reasoning, worthReading }
 */
export async function assessArticle(articleText, title, source) {
  const profile = await storage.getUserProfile();
  const profileText = formatProfile(profile);

  // Truncate article to ~15000 chars to stay within token budget
  const truncatedText = articleText.slice(0, 15000);

  const prompt = `You are a ruthlessly honest article evaluator for an expert reader.

## Reader Profile
${profileText}

## Your Task
Evaluate this article's reading value. The reader's time is extremely precious.
They will be ANGRY if you recommend a low-quality article.

Think step by step:
1. What is the article's core claim or thesis?
2. Is this claim widely known / conventional wisdom in the reader's field?
3. Does the article present any NON-CONSENSUS viewpoints — ideas that challenge mainstream thinking, present novel data, or offer a genuinely new framework?
4. Does it contain information the reader likely DOESN'T already know, given their background?

## Scoring Criteria
- 9-10: Breakthrough — challenges fundamental assumptions, presents novel evidence or frameworks the reader hasn't seen
- 7-8: Insightful — contains 2+ non-obvious points that add real value
- 5-6: Informative — solid content but mostly reinforces known concepts, maybe 1 new angle
- 3-4: Conventional — says what everyone already knows, no new insight
- 1-2: Redundant — clickbait, shallow, or repetitive content

Be harsh. Default to skepticism. A score of 7+ should be rare.

## Article
Title: ${title}
Source: ${source}

${truncatedText}

Respond in JSON with these fields:
- valueScore: integer 1-10
- noveltyLevel: one of "Breakthrough", "Insightful", "Informative", "Conventional", "Redundant"
- nonConsensusPoints: array of strings (genuinely new/contrarian points, empty if none)
- reasoning: string explaining the score in 1-2 sentences
- worthReading: boolean (true if score >= 5)`;

  const result = await callGemini(prompt);

  // Validate and normalize
  const score = Math.max(1, Math.min(10, Math.round(result.valueScore || 5)));
  const validNoveltyLevels = Object.values(NOVELTY);
  const noveltyLevel = validNoveltyLevels.includes(result.noveltyLevel)
    ? result.noveltyLevel
    : mapScoreToNovelty(score);

  return {
    valueScore: score,
    noveltyLevel,
    nonConsensusPoints: Array.isArray(result.nonConsensusPoints)
      ? result.nonConsensusPoints
      : [],
    reasoning: result.reasoning || '',
    worthReading: score >= 5,
    priority: scoreToPriority(score),
  };
}

/**
 * Phase B: Generate detailed summary (called only for articles worth reading).
 * Returns { summary, keyInsights, category, suggestedTags }
 */
export async function summarizeArticle(articleText, title, source) {
  const truncatedText = articleText.slice(0, 15000);

  const categories = CATEGORIES.join(', ');
  const tags = DEFAULT_TAGS.join(', ');

  const prompt = `You are an expert article summarizer. Provide a detailed, insightful summary.

## Article
Title: ${title}
Source: ${source}

${truncatedText}

## Instructions
Generate the following in the SAME LANGUAGE as the article (if article is in Chinese, respond in Chinese; if in English, respond in English):

1. summary: A detailed summary of 200-300 characters covering the main thesis, key arguments, and conclusions
2. keyInsights: Array of 3-5 key insights or takeaways (each 1-2 sentences)
3. category: One of [${categories}]
4. suggestedTags: 2-5 tags from [${tags}] that best describe this article

Respond in JSON with these fields: summary, keyInsights, category, suggestedTags`;

  const result = await callGemini(prompt);

  return {
    summary: result.summary || '',
    keyInsights: Array.isArray(result.keyInsights) ? result.keyInsights : [],
    category: CATEGORIES.includes(result.category) ? result.category : 'Other',
    suggestedTags: Array.isArray(result.suggestedTags)
      ? result.suggestedTags.filter((t) => typeof t === 'string')
      : [],
  };
}

/**
 * Run the full two-phase AI pipeline on an article.
 * Phase A runs always. Phase B runs only if worthReading.
 */
export async function runAIPipeline(articleData) {
  const { textContent, title, source } = articleData;

  if (!textContent || textContent.length < 100) {
    return {
      assessment: {
        valueScore: 5,
        noveltyLevel: NOVELTY.INFORMATIVE,
        nonConsensusPoints: [],
        reasoning: 'Article content too short for assessment',
        worthReading: true,
        priority: 'Medium',
      },
      summary: null,
    };
  }

  // Phase A: Assessment
  const assessment = await assessArticle(textContent, title, source);

  // Phase B: Summary (only if worth reading, i.e. score >= 5)
  let summary = null;
  if (assessment.worthReading) {
    try {
      summary = await summarizeArticle(textContent, title, source);
    } catch (err) {
      console.error('Summary generation failed:', err);
      // Assessment still succeeded, so we return partial results
    }
  }

  return { assessment, summary };
}

/**
 * Format user profile into a text description for the prompt.
 */
function formatProfile(profile) {
  if (!profile) {
    return 'No specific profile configured. Assume a general tech professional with broad knowledge.';
  }

  const lines = [];

  if (profile.role) {
    lines.push(`Role: ${profile.role}`);
  }

  if (profile.expertise && typeof profile.expertise === 'object') {
    // expertise is { "AI / ML": "expert", "Web Dev": "intermediate", ... }
    const entries = Object.entries(profile.expertise);
    if (entries.length > 0) {
      const expertiseList = entries.map(([area, level]) => `${area} (${level})`).join(', ');
      lines.push(`Areas of expertise: ${expertiseList}`);
    }
  }

  if (profile.familiarTopics) {
    lines.push(`Deeply familiar with: ${profile.familiarTopics}`);
  }

  if (profile.interests) {
    lines.push(`Currently learning / curious about: ${profile.interests}`);
  }

  if (profile.learnedPreferences) {
    lines.push(`\nLearned preferences from reading history:\n${profile.learnedPreferences}`);
  }

  return lines.join('\n') || 'General knowledge professional';
}

/**
 * Fallback: map score to novelty level.
 */
function mapScoreToNovelty(score) {
  if (score >= 9) return NOVELTY.BREAKTHROUGH;
  if (score >= 7) return NOVELTY.INSIGHTFUL;
  if (score >= 5) return NOVELTY.INFORMATIVE;
  if (score >= 3) return NOVELTY.CONVENTIONAL;
  return NOVELTY.REDUNDANT;
}
