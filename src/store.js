const fs = require('fs');
const path = require('path');

const USERS_DATA_DIR = path.join(process.env.WA_TEST_DATA || process.env.WA_DATA_DIR || path.join(__dirname, '..', 'data'), 'users');

const DEFAULT_RULES = {
  vipContacts: [],
  adSenders: [],
  importantKeywords: ['urgent', 'asap', 'deadline', 'interview', 'hall ticket'],
  advertisingKeywords: ['unsubscribe', 'coupon', 'promo code', 'flat off'],
  actions: {
    starImportant: false,
    notifyNoteToSelf: false,
    forwardToCategoryGroups: false,
    archiveAdvertising: false,
    muteAdvertising: false,
    muteDurationHours: 24 * 30
  }
};

const DEFAULT_STORE = {
  messages: [],
  stats: {
    personal: 0,
    advertising: 0,
    important: 0
  }
};

function safeUserDir(userId) {
  const cleanId = String(userId || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
  const dir = path.join(USERS_DATA_DIR, cleanId);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function readJsonSafe(filePath, fallback) {
  if (!fs.existsSync(filePath)) return structuredClone(fallback);
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function getRules(userId) {
  const rulesPath = path.join(safeUserDir(userId), 'rules.json');
  const loaded = readJsonSafe(rulesPath, DEFAULT_RULES);
  return {
    ...DEFAULT_RULES,
    ...loaded,
    actions: {
      ...DEFAULT_RULES.actions,
      ...(loaded.actions || {})
    }
  };
}

function saveRules(userId, newRules) {
  const rulesPath = path.join(safeUserDir(userId), 'rules.json');
  const invalid = () => { throw new TypeError('Check contact lists, keywords and action settings'); };
  if (!newRules || typeof newRules !== 'object' || Array.isArray(newRules)) invalid();
  for (const [key, value] of Object.entries(newRules)) {
    if (key === 'actions') {
      if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
      for (const [name, setting] of Object.entries(value)) {
        if (name === 'muteDurationHours') {
          if (!Number.isInteger(setting) || setting < 1 || setting > 8760) invalid();
        } else if (!Object.hasOwn(DEFAULT_RULES.actions, name) || typeof setting !== 'boolean') invalid();
      }
    } else if (!Object.hasOwn(DEFAULT_RULES,key) || !Array.isArray(value) || value.length > 100 ||
      value.some(v => typeof v !== 'string' || v.length > 100)) invalid();
  }
  const merged = {
    ...DEFAULT_RULES,
    ...newRules,
    actions: {
      ...DEFAULT_RULES.actions,
      ...(newRules.actions || {})
    }
  };
  writeJsonAtomic(rulesPath, merged);
  return merged;
}

function getStore(userId) {
  const storePath = path.join(safeUserDir(userId), 'store.json');
  return readJsonSafe(storePath, DEFAULT_STORE);
}

function addMessage(userId, entry) {
  const storePath = path.join(safeUserDir(userId), 'store.json');
  const store = getStore(userId);
  if (store.messages.some(m => m.id === entry.id)) return null;
  store.messages.unshift(entry);
  store.messages.sort((a,b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  store.messages.length = Math.min(500, store.messages.length);
  store.stats = {...DEFAULT_STORE.stats};
  for (const m of store.messages) store.stats[m.category]++;
  writeJsonAtomic(storePath, store);
  return store;
}

function updateMessage(userId, id, {category, done, saved, actionsTaken}) {
  const storePath = path.join(safeUserDir(userId), 'store.json');
  const store = getStore(userId);
  const item = store.messages.find((m) => m.id === id);
  if (!item) return null;
  if (category && item.category !== category) {
    if (store.stats[item.category] > 0) store.stats[item.category] -= 1;
    if (store.stats[category] !== undefined) store.stats[category] += 1;
    item.category = category;
    item.reason = 'Manually recategorized by user';
    item.method = 'manual';
  }
  if (done !== undefined) item.done = done;
  if (saved !== undefined) item.saved = saved;
  if (actionsTaken) item.actionsTaken = actionsTaken;
  writeJsonAtomic(storePath, store);
  return item;
}

function clearMessages(userId) {
  const storePath = path.join(safeUserDir(userId), 'store.json');
  const fresh = JSON.parse(JSON.stringify(DEFAULT_STORE));
  writeJsonAtomic(storePath, fresh);
  return fresh;
}

module.exports = {
  getRules,
  saveRules,
  getStore,
  addMessage,
  updateMessage,
  clearMessages
};
