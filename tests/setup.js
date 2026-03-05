/**
 * Global test setup — mock Chrome Extension APIs.
 *
 * Chrome APIs (storage, runtime, tabs, etc.) don't exist in Node.js,
 * so we create an in-memory mock that behaves like the real thing.
 */
import { vi } from 'vitest';

// ─── In-memory chrome.storage.local ─────────────────────────

let storageData = {};

const chromeStorageLocal = {
  get: vi.fn(async (key) => {
    if (typeof key === 'string') {
      return { [key]: storageData[key] ?? undefined };
    }
    // array of keys
    const result = {};
    for (const k of key) {
      result[k] = storageData[k] ?? undefined;
    }
    return result;
  }),
  set: vi.fn(async (items) => {
    Object.assign(storageData, items);
  }),
  remove: vi.fn(async (key) => {
    if (typeof key === 'string') {
      delete storageData[key];
    } else {
      for (const k of key) delete storageData[k];
    }
  }),
  clear: vi.fn(async () => {
    storageData = {};
  }),
};

// ─── chrome.runtime ─────────────────────────────────────────

const chromeRuntime = {
  sendMessage: vi.fn(),
  onMessage: {
    addListener: vi.fn(),
    removeListener: vi.fn(),
  },
  onConnect: {
    addListener: vi.fn(),
    removeListener: vi.fn(),
  },
  connect: vi.fn(() => ({
    onMessage: { addListener: vi.fn() },
    onDisconnect: { addListener: vi.fn() },
    postMessage: vi.fn(),
  })),
};

// ─── chrome.tabs ────────────────────────────────────────────

const chromeTabs = {
  create: vi.fn(),
  query: vi.fn(),
  sendMessage: vi.fn(),
};

// ─── chrome.sidePanel ───────────────────────────────────────

const chromeSidePanel = {
  open: vi.fn(),
};

// ─── Assemble global chrome object ──────────────────────────

globalThis.chrome = {
  storage: {
    local: chromeStorageLocal,
  },
  runtime: chromeRuntime,
  tabs: chromeTabs,
  sidePanel: chromeSidePanel,
  alarms: {
    create: vi.fn(),
    onAlarm: { addListener: vi.fn() },
  },
  notifications: {
    create: vi.fn(),
  },
  contextMenus: {
    create: vi.fn(),
    onClicked: { addListener: vi.fn() },
  },
};

// ─── Global fetch mock (off by default, tests opt-in) ───────

globalThis.fetch = vi.fn();

// ─── Reset state between tests ──────────────────────────────

import { beforeEach } from 'vitest';

beforeEach(() => {
  storageData = {};
  vi.clearAllMocks();
});

/**
 * Helper: pre-populate chrome.storage.local for a test.
 */
export function seedStorage(data) {
  Object.assign(storageData, data);
}
