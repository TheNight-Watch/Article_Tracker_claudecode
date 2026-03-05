import { MSG, EXPERTISE_AREAS } from '../shared/constants.js';
import { storage } from '../shared/storage.js';

// ─── Mode Detection ────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  const token = await storage.getNotionToken();
  const profile = await storage.getUserProfile();

  // Show wizard on first run (no token or profile not configured)
  const isFirstRun = !token || !(profile?.isConfigured);

  if (isFirstRun) {
    initWizard();
  } else {
    initSettings();
  }
});

// ─── WIZARD ───────────────────────────────────────────────────

let wizardStep = 1;
const TOTAL_STEPS = 6;
let wizardExpertise = {};

function initWizard() {
  document.getElementById('wizard').classList.remove('hidden');
  renderStepDots();
  goToStep(1);
  setupWizardListeners();
}

function goToStep(n) {
  // Hide all steps
  for (let i = 1; i <= TOTAL_STEPS; i++) {
    document.getElementById(`step-${i}`)?.classList.add('hidden');
  }
  // Show target
  document.getElementById(`step-${n}`)?.classList.remove('hidden');

  wizardStep = n;

  // Update progress bar
  const progress = ((n - 1) / (TOTAL_STEPS - 1)) * 100;
  document.getElementById('step-progress').style.width = `${progress}%`;

  // Update dots
  document.querySelectorAll('.step-dot').forEach((dot, i) => {
    dot.classList.remove('active', 'done');
    if (i + 1 === n) dot.classList.add('active');
    else if (i + 1 < n) dot.classList.add('done');
  });
}

function renderStepDots() {
  const container = document.getElementById('step-dots');
  container.innerHTML = '';
  for (let i = 1; i <= TOTAL_STEPS; i++) {
    const dot = document.createElement('div');
    dot.className = 'step-dot';
    if (i === 1) dot.classList.add('active');
    container.appendChild(dot);
  }
}

function renderExpertiseGrid(gridId, expertiseObj) {
  const grid = document.getElementById(gridId);
  if (!grid) return;
  grid.innerHTML = '';

  for (const area of EXPERTISE_AREAS) {
    const item = document.createElement('div');
    item.className = `expertise-item${expertiseObj[area] ? ' selected' : ''}`;
    item.dataset.area = area;
    item.innerHTML = `
      <span>${area}</span>
      <span class="expertise-level">${expertiseObj[area] || 'click'}</span>
    `;
    item.addEventListener('click', () => cycleExpertise(area, item, expertiseObj));
    grid.appendChild(item);
  }
}

function cycleExpertise(area, item, expertiseObj) {
  const levels = ['beginner', 'intermediate', 'expert'];
  const current = expertiseObj[area];
  const idx = current ? levels.indexOf(current) : -1;
  const next = idx + 1;

  if (next >= levels.length) {
    delete expertiseObj[area];
    item.classList.remove('selected');
    item.querySelector('.expertise-level').textContent = 'click';
  } else {
    expertiseObj[area] = levels[next];
    item.classList.add('selected');
    item.querySelector('.expertise-level').textContent = levels[next];
  }
}

function setupWizardListeners() {
  // Step 1
  document.getElementById('step1-next').addEventListener('click', () => goToStep(2));

  // Step 2: Notion setup
  document.getElementById('step2-back').addEventListener('click', () => goToStep(1));
  document.getElementById('step2-next').addEventListener('click', async () => {
    const token = document.getElementById('w-notion-token').value.trim();
    const dbId = document.getElementById('w-notion-db').value.trim();
    if (!token || !dbId) {
      setWizardStatus('w-notion-status', 'Please fill in both fields.', 'error');
      return;
    }
    await storage.setNotionToken(token);
    await storage.setNotionDbId(dbId);
    goToStep(3);
  });

  document.getElementById('w-test-notion').addEventListener('click', async () => {
    const token = document.getElementById('w-notion-token').value.trim();
    const dbId = document.getElementById('w-notion-db').value.trim();
    setWizardStatus('w-notion-status', 'Testing...', '');

    const res = await chrome.runtime.sendMessage({
      type: MSG.TEST_NOTION,
      token,
      dbId,
    });

    if (res.error) {
      setWizardStatus('w-notion-status', `Error: ${res.error}`, 'error');
    } else {
      setWizardStatus('w-notion-status', `Connected to "${res.title}"`, 'success');
    }
  });

  document.getElementById('w-create-db').addEventListener('click', async () => {
    const token = document.getElementById('w-notion-token').value.trim();
    if (!token) {
      setWizardStatus('w-notion-status', 'Enter your Notion token first.', 'error');
      return;
    }
    setWizardStatus('w-notion-status', 'Creating database...', '');
    const res = await chrome.runtime.sendMessage({
      type: MSG.CREATE_DATABASE,
      token,
    });
    if (res.error) {
      setWizardStatus('w-notion-status', `Error: ${res.error}`, 'error');
    } else {
      document.getElementById('w-notion-db').value = res.databaseId;
      setWizardStatus('w-notion-status', 'Database created!', 'success');
    }
  });

  document.getElementById('w-help-db')?.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('modal-db-help').classList.remove('hidden');
  });

  // Step 3: Gemini setup
  document.getElementById('step3-back').addEventListener('click', () => goToStep(2));
  document.getElementById('step3-next').addEventListener('click', async () => {
    const key = document.getElementById('w-gemini-key').value.trim();
    if (!key) {
      setWizardStatus('w-gemini-status', 'Please enter your Gemini API key.', 'error');
      return;
    }
    await storage.setGeminiKey(key);
    goToStep(4);
  });

  document.getElementById('w-test-gemini').addEventListener('click', async () => {
    const key = document.getElementById('w-gemini-key').value.trim();
    setWizardStatus('w-gemini-status', 'Testing...', '');
    const res = await chrome.runtime.sendMessage({
      type: MSG.TEST_GEMINI,
      apiKey: key,
    });
    if (res.error) {
      setWizardStatus('w-gemini-status', `Error: ${res.error}`, 'error');
    } else {
      setWizardStatus('w-gemini-status', 'Gemini connected!', 'success');
    }
  });

  // Step 4: Reader profile
  document.getElementById('step4-back').addEventListener('click', () => goToStep(3));
  renderExpertiseGrid('w-expertise-grid', wizardExpertise);

  document.getElementById('step4-next').addEventListener('click', async () => {
    await storage.setUserProfile({
      role: document.getElementById('w-role').value.trim(),
      expertise: wizardExpertise,
      familiarTopics: document.getElementById('w-familiar').value.trim(),
      isConfigured: true,
    });
    goToStep(5);
  });

  // Step 5: Reminders
  document.getElementById('step5-back').addEventListener('click', () => goToStep(4));

  document.getElementById('w-reminders-enabled').addEventListener('change', (e) => {
    document.getElementById('w-reminder-options').style.display =
      e.target.checked ? 'block' : 'none';
  });

  document.getElementById('step5-next').addEventListener('click', async () => {
    const enabled = document.getElementById('w-reminders-enabled').checked;
    await storage.setReminderSettings({
      enabled,
      dailyDigestHour: parseInt(document.getElementById('w-digest-hour').value),
      quietHoursStart: parseInt(document.getElementById('w-quiet-start').value),
      quietHoursEnd: parseInt(document.getElementById('w-quiet-end').value),
    });
    await chrome.runtime.sendMessage({ type: MSG.SETTINGS_UPDATED });
    goToStep(6);
  });

  // Step 6: Done
  document.getElementById('step6-sidepanel').addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await chrome.sidePanel.open({ tabId: tab.id });
    }
    window.close();
  });

  document.getElementById('step6-settings').addEventListener('click', () => {
    document.getElementById('wizard').classList.add('hidden');
    initSettings();
  });

  // Modal close
  document.getElementById('btn-close-modal').addEventListener('click', () => {
    document.getElementById('modal-db-help').classList.add('hidden');
  });
}

function setWizardStatus(elementId, message, type) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.textContent = message;
  el.className = `status-msg ${type}`;
}

// ─── SETTINGS PAGE ────────────────────────────────────────────

let settingsExpertise = {};

async function initSettings() {
  document.getElementById('settings-page').classList.remove('hidden');
  renderExpertiseGrid('expertise-grid', settingsExpertise);
  await loadSettings();
  setupSettingsListeners();
}

async function loadSettings() {
  const token = await storage.getNotionToken();
  const dbId = await storage.getNotionDbId();
  const geminiKey = await storage.getGeminiKey();

  if (token) document.getElementById('notion-token').value = token;
  if (dbId) document.getElementById('notion-db-id').value = dbId;
  if (geminiKey) document.getElementById('gemini-key').value = geminiKey;

  const profile = await storage.getUserProfile();
  if (profile) {
    document.getElementById('profile-role').value = profile.role || '';
    document.getElementById('profile-familiar').value = profile.familiarTopics || '';
    document.getElementById('profile-interests').value = profile.interests || '';

    if (profile.expertise) {
      settingsExpertise = { ...profile.expertise };
      updateExpertiseUI('expertise-grid', settingsExpertise);
    }
  }

  const reminders = await storage.getReminderSettings();
  document.getElementById('reminders-enabled').checked = reminders.enabled;
  document.getElementById('digest-hour').value = reminders.dailyDigestHour || 9;
  document.getElementById('quiet-start').value = reminders.quietHoursStart || 22;
  document.getElementById('quiet-end').value = reminders.quietHoursEnd || 8;
  toggleReminderOptions('reminder-options', 'reminders-enabled');
}

function updateExpertiseUI(gridId, expertiseObj) {
  const items = document.querySelectorAll(`#${gridId} .expertise-item`);
  items.forEach((item) => {
    const area = item.dataset.area;
    const level = expertiseObj[area];
    item.classList.toggle('selected', !!level);
    item.querySelector('.expertise-level').textContent = level || 'click';
  });
}

function toggleReminderOptions(optionsId, checkboxId) {
  const enabled = document.getElementById(checkboxId)?.checked;
  const options = document.getElementById(optionsId);
  if (options) options.style.display = enabled ? 'block' : 'none';
}

function setupSettingsListeners() {
  document.getElementById('btn-save').addEventListener('click', saveSettings);

  document.getElementById('btn-test-notion').addEventListener('click', async () => {
    const result = document.getElementById('test-result');
    result.textContent = 'Testing Notion...';
    result.className = 'test-result';

    const res = await chrome.runtime.sendMessage({
      type: MSG.TEST_NOTION,
      token: document.getElementById('notion-token').value.trim(),
      dbId: document.getElementById('notion-db-id').value.trim(),
    });

    if (res.error) {
      result.textContent = 'Notion: ' + res.error;
      result.className = 'test-result error';
    } else {
      result.textContent = `Notion OK: "${res.title}"`;
      result.className = 'test-result success';
    }
  });

  document.getElementById('btn-test-gemini').addEventListener('click', async () => {
    const result = document.getElementById('test-result');
    result.textContent = 'Testing Gemini...';
    result.className = 'test-result';

    const res = await chrome.runtime.sendMessage({
      type: MSG.TEST_GEMINI,
      apiKey: document.getElementById('gemini-key').value.trim(),
    });

    if (res.error) {
      result.textContent = 'Gemini: ' + res.error;
      result.className = 'test-result error';
    } else {
      result.textContent = 'Gemini OK: Model responsive';
      result.className = 'test-result success';
    }
  });

  document.getElementById('btn-create-db').addEventListener('click', async () => {
    const btn = document.getElementById('btn-create-db');
    btn.textContent = 'Creating...';
    btn.disabled = true;

    try {
      const token = document.getElementById('notion-token').value.trim();
      const res = await chrome.runtime.sendMessage({
        type: MSG.CREATE_DATABASE,
        token,
      });

      if (res.error) throw new Error(res.error);

      document.getElementById('notion-db-id').value = res.databaseId;
      const result = document.getElementById('test-result');
      result.textContent = `Database created!`;
      result.className = 'test-result success';
    } catch (err) {
      const result = document.getElementById('test-result');
      result.textContent = err.message;
      result.className = 'test-result error';
    } finally {
      btn.textContent = 'Create Database for Me';
      btn.disabled = false;
    }
  });

  document.getElementById('reminders-enabled').addEventListener('change', () => {
    toggleReminderOptions('reminder-options', 'reminders-enabled');
  });

  document.getElementById('help-db-id')?.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('modal-db-help').classList.remove('hidden');
  });

  document.getElementById('btn-close-modal').addEventListener('click', () => {
    document.getElementById('modal-db-help').classList.add('hidden');
  });
}

async function saveSettings() {
  const btn = document.getElementById('btn-save');
  const status = document.getElementById('save-status');
  btn.textContent = 'Saving...';
  btn.disabled = true;

  try {
    await storage.setNotionToken(document.getElementById('notion-token').value.trim());
    await storage.setNotionDbId(document.getElementById('notion-db-id').value.trim());
    await storage.setGeminiKey(document.getElementById('gemini-key').value.trim());

    await storage.setUserProfile({
      role: document.getElementById('profile-role').value.trim(),
      expertise: settingsExpertise,
      familiarTopics: document.getElementById('profile-familiar').value.trim(),
      interests: document.getElementById('profile-interests').value.trim(),
      isConfigured: true,
    });

    await storage.setReminderSettings({
      enabled: document.getElementById('reminders-enabled').checked,
      dailyDigestHour: parseInt(document.getElementById('digest-hour').value),
      quietHoursStart: parseInt(document.getElementById('quiet-start').value),
      quietHoursEnd: parseInt(document.getElementById('quiet-end').value),
    });

    await chrome.runtime.sendMessage({ type: MSG.SETTINGS_UPDATED });

    if (status) {
      status.textContent = 'Settings saved';
      setTimeout(() => { status.textContent = ''; }, 3000);
    }
  } catch (err) {
    if (status) status.textContent = 'Failed: ' + err.message;
  } finally {
    btn.textContent = 'Save Settings';
    btn.disabled = false;
  }
}
