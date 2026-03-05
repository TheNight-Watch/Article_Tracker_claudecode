import { storage } from '../shared/storage.js';
import { delay } from '../shared/utils.js';

/**
 * Queue for managing pending AI/Notion operations that need retry.
 * Each item: { pageId, articleData, attempts, lastAttempt, phase, createdAt }
 * phase: 'assess' | 'summarize' | 'both'
 */

/**
 * Add an item to the pending queue.
 */
export async function enqueue(item) {
  const queue = await storage.getPendingSummaries();
  queue.push({
    ...item,
    attempts: 0,
    lastAttempt: null,
    createdAt: Date.now(),
  });
  await storage.setPendingSummaries(queue);
}

/**
 * Remove a completed item from the queue.
 */
export async function dequeue(pageId) {
  const queue = await storage.getPendingSummaries();
  const filtered = queue.filter((item) => item.pageId !== pageId);
  await storage.setPendingSummaries(filtered);
}

/**
 * Get all pending items that are ready for retry.
 * Items are retried with exponential backoff: 5min, 15min, 45min, ...
 */
export async function getRetryableItems() {
  const queue = await storage.getPendingSummaries();
  const now = Date.now();

  return queue.filter((item) => {
    if (item.attempts >= 5) return false; // Max 5 attempts
    if (!item.lastAttempt) return true; // Never attempted

    const backoffMs = 300000 * Math.pow(3, item.attempts - 1); // 5min * 3^n
    return now - item.lastAttempt >= backoffMs;
  });
}

/**
 * Mark an item as attempted (success or failure).
 */
export async function markAttempted(pageId, success) {
  if (success) {
    await dequeue(pageId);
    return;
  }

  const queue = await storage.getPendingSummaries();
  const item = queue.find((i) => i.pageId === pageId);
  if (item) {
    item.attempts++;
    item.lastAttempt = Date.now();
    await storage.setPendingSummaries(queue);
  }
}

/**
 * Process the retry queue. Called by the service worker alarm.
 * @param {Function} processItem - async function(item) that processes one queue item
 */
export async function processQueue(processItem) {
  const items = await getRetryableItems();
  if (items.length === 0) return;

  console.log(`[SummaryQueue] Processing ${items.length} pending items`);

  for (const item of items) {
    try {
      await processItem(item);
      await markAttempted(item.pageId, true);
    } catch (err) {
      console.error(`[SummaryQueue] Failed for ${item.pageId}:`, err.message);
      await markAttempted(item.pageId, false);
    }
    // Rate limiting: wait 5s between items
    await delay(5000);
  }
}

/**
 * Get queue status for display.
 */
export async function getQueueStatus() {
  const queue = await storage.getPendingSummaries();
  return {
    pending: queue.length,
    items: queue.map((item) => ({
      pageId: item.pageId,
      title: item.articleData?.title || 'Unknown',
      attempts: item.attempts,
      phase: item.phase,
    })),
  };
}
