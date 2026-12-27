const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcodeTerminal = require('qrcode-terminal');
const QRCode = require('qrcode');
const { OfflineClassifier } = require('./classifier');
const store = require('./store');

const GROUP_NAMES = {
  important: '[WhatsAgent] Important',
  personal: '[WhatsAgent] Personal',
  advertising: '[WhatsAgent] Advertising'
};

const BOT_PREFIX = '[WhatsAgent]';
// Keep Chromium profile paths short enough for Windows file operations.
const AUTH_DIR = process.env.WA_DATA_DIR ? path.join(process.env.WA_DATA_DIR, 'profiles')
  : process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'WhatsAgent') : path.join(__dirname, '..', '.wwebjs_auth');

// Chrome locks the active profile on Windows. Reset removes it after browser shutdown.
class DeviceAuth extends LocalAuth {
  async logout() {
    if (!this.client.pupBrowser?.connected) await super.logout();
  }
}

class WhatsAppAgent extends EventEmitter {
  constructor(userId, sessionEpoch = 0) {
    super();
    this.userId = userId;
    this.sessionEpoch = sessionEpoch;
    this.clientId = `${userId}_v${sessionEpoch}`;
    this.classifier = new OfflineClassifier();
    this.status = 'initializing'; // initializing | qr | authenticated | ready | disconnected
    this.lastQrDataUrl = null;
    this.selfJid = null;
    this.displayName = null;
    this.sentMessageIds = new Set();
    this.categoryGroupIds = {};
    this.destroyed = false;

    this.client = new Client({
      authTimeoutMs:60000,
      userAgent:false,
      authStrategy: new DeviceAuth({
        clientId: this.clientId,
        dataPath: AUTH_DIR
      }),
      puppeteer: {
        // WhatsApp Web rejects headless Chromium on the Debian host.
        headless: process.env.WA_VIRTUAL_DISPLAY !== '1',
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
        ].find(p => fs.existsSync(p)),
        protocolTimeout: 300000,
        args: [
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--no-first-run'
        ]
      }
    });

    this._bindEvents();
  }

  _trackSentId(msg) {
    if (msg && msg.id && msg.id._serialized) {
      this.sentMessageIds.add(msg.id._serialized);
      if (this.sentMessageIds.size > 1000) {
        const first = this.sentMessageIds.values().next().value;
        this.sentMessageIds.delete(first);
      }
    }
  }

  _bindEvents() {
    this.client.on('qr', async (qr) => {
      if (this.destroyed) return;
      this.status = 'qr';
      console.log(`\n[WhatsAgent:${this.userId}] New QR code generated for WhatsApp Linked Devices`);
      if (process.env.PRINT_TERMINAL_QR === 'true') {
        qrcodeTerminal.generate(qr, { small: true });
      }
      try {
        const url = await QRCode.toDataURL(qr, { width: 320, margin: 4 });
        if (this.destroyed || this.status !== 'qr') return;
        this.lastQrDataUrl = url;
      } catch {
        this.lastQrDataUrl = null;
      }
      this.emit('status', this.getStatusPayload());
    });

    this.client.on('authenticated', () => {
      if (this.destroyed) return;
      this.status = 'authenticated';
      this.lastQrDataUrl = null;
      console.log(`[WhatsAgent:${this.userId}] Authenticated! Loading chats...`);
      this.emit('status', this.getStatusPayload());
    });

    this.client.on('auth_failure', (msg) => {
      if (this.destroyed) return;
      console.warn(`[WhatsAgent:${this.userId}] Auth failure: ${msg}`);
      this.status = 'disconnected';
      this.emit('status', this.getStatusPayload());
      this.emit('relogin_required', 'auth_failure');
    });

    this.client.on('ready', async () => {
      if (this.destroyed) return;
      this.status = 'ready';
      this.lastQrDataUrl = null;
      this.selfJid = this.client.info?.wid?._serialized || null;
      this.displayName = this.client.info?.pushname || this.selfJid;
      console.log(`[WhatsAgent:${this.userId}] Ready`);
      this.emit('status', this.getStatusPayload());
    });

    this.client.on('disconnected', (reason) => {
      if (this.destroyed) return;
      this.status = 'disconnected';
      this.lastQrDataUrl = null;
      console.log(`[WhatsAgent:${this.userId}] Disconnected: ${reason}`);
      this.emit('status', this.getStatusPayload());
      this.emit('relogin_required', reason || 'disconnected');
    });

    this.client.on('message', async (msg) => {
      if (this.destroyed) return;
      await this._handleIncomingMessage(msg);
    });
  }

  getStatusPayload() {
    return {
      status: this.status,
      qrDataUrl: this.lastQrDataUrl,
      selfJid: this.selfJid,
      displayName: this.displayName,
      categoryGroups: Object.keys(this.categoryGroupIds),
      error: this.error || null
    };
  }

  async start() {
    try {
      await this.client.initialize();
    } catch (err) {
      if (this.destroyed) return;
      this.status = 'disconnected';
      this.lastQrDataUrl = null;
      console.error(`[WhatsAgent:${this.userId}] Failed to initialize:`, err.message || String(err));
      this.emit('status', this.getStatusPayload());
    }
  }

  async destroy() {
    this.destroyed = true;
    if (this.status === 'ready') {
      try { await this.client.logout(); }
      catch { console.warn('Check Linked Devices on your phone to confirm logout.'); }
    }
    await this.client.destroy().catch(() => {});
    await fs.promises.rm(path.join(AUTH_DIR, 'session-' + this.clientId),
      {recursive:true,force:true,maxRetries:8,retryDelay:250});
  }

  async _withTimeout(promise, ms, fallback = null) {
    let timer;
    try {
      return await Promise.race([
        promise,
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(fallback), ms);
        })
      ]);
    } catch {
      return fallback;
    } finally {
      clearTimeout(timer);
    }
  }

  async syncRecentChats(limit = 15) {
    if (this.status !== 'ready') {
      throw new Error('WhatsApp is not connected yet');
    }
    const chats = await this._withTimeout(this.client.getChats(), 45000, null);
    if (!chats) {
      throw new Error('Timed out fetching chats from WhatsApp Web');
    }
    const recent = chats
      .filter(
        (c) =>
          c.id?._serialized !== 'status@broadcast' &&
          !Object.values(this.categoryGroupIds).includes(c.id?._serialized)
      )
      .slice(0, limit);

    let processed = 0, failed = 0;
    const existingIds = new Set(store.getStore(this.userId).messages.map((m) => m.id));
    for (const chat of recent) {
      const msgs = await this._withTimeout(chat.fetchMessages({ limit: 2 }), 10000, null);
      if (!msgs) { failed++; continue; }
      for (const msg of msgs) {
        if (!msg || msg.fromMe || !msg.id?._serialized || existingIds.has(msg.id._serialized)) continue;
        if (await this._handleIncomingMessage(msg, {skipActions:true, preloadedChat:chat})) processed++;
        existingIds.add(msg.id._serialized);
      }
    }
    return { processed, failed, scannedChats: recent.length };
  }

  async _sendSafe(chatId, text) {
    if (!chatId || this.destroyed) return null;
    const sent = await this.client.sendMessage(chatId, text);
    this._trackSentId(sent);
    return sent;
  }

  async _handleIncomingMessage(msg, options = {}) {
    try {
      if (!msg || msg.from === 'status@broadcast') return;
      if (msg.fromMe) return;
      if (msg.id && this.sentMessageIds.has(msg.id._serialized)) return;
      if (typeof msg.body === 'string' && msg.body.startsWith(BOT_PREFIX)) return;
      if (Object.values(this.categoryGroupIds).includes(msg.from)) return;

      const chat = options.preloadedChat || (await this._withTimeout(msg.getChat(), 8000, null));
      const contact = await this._withTimeout(msg.getContact(), 8000, null);

      const fallbackName = msg._data?.notifyName || (msg.from ? msg.from.split('@')[0] : 'Unknown');
      const senderName = contact?.name || contact?.pushname || chat?.name || fallbackName;
      const senderId = contact?.number || (msg.author || msg.from || '').split('@')[0];
      const isGroup = Boolean(chat?.isGroup ?? (msg.from && msg.from.endsWith('@g.us')));
      const body = msg.body || (msg.hasMedia ? `[${msg.type || 'media'}]` : '');

      if (this.destroyed || !body.trim() || Object.values(GROUP_NAMES).includes(chat?.name)) return;
      const rules = store.getRules(this.userId);
      const result = this.classifier.classify(
        { text: body, senderName, senderId, isGroup },
        rules
      );

      const entry = {
        id: msg.id?._serialized || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: msg.timestamp ? new Date(msg.timestamp * 1000).toISOString() : new Date().toISOString(),
        senderName,
        senderId,
        chatName: chat?.name || senderName,
        isGroup,
        text: body,
        category: result.category,
        suspicious: result.suspicious,
        reason: result.reason,
        method: result.method,
        actionsTaken: []
      };

      if (!store.addMessage(this.userId, entry)) return false;
      this.emit('message_classified', entry);
      if (!options.skipActions && !entry.suspicious) {
        await this._applyWhatsAppActions(msg, chat, entry, rules.actions);
        if (entry.actionsTaken.length) {
          const updated = store.updateMessage(this.userId, entry.id, {actionsTaken:entry.actionsTaken});
          if (updated) this.emit('message_classified', updated);
        }
      }
      return true;
    } catch (err) {
      console.error(`[WhatsAgent:${this.userId}] Error processing message:`, err.message);
    }
  }

  async _applyWhatsAppActions(msg, chat, entry, actions) {
    const run = async (name, action) => {
      if (this.destroyed) return;
      try {
        await action();
        entry.actionsTaken.push(name);
      } catch {
        entry.actionsTaken.push(name + ' failed');
      }
    };
    if (entry.category === 'important') {
      if (actions.starImportant) await run('Star', () => msg.star());
      if (actions.notifyNoteToSelf && this.selfJid)
        await run('Self alert', () => this._sendSafe(this.selfJid, BOT_PREFIX + ' Important message from ' + entry.senderName));
    }
    if (entry.category === 'advertising' && chat && !entry.isGroup) {
      if (actions.archiveAdvertising) await run('Archive', () => chat.archive());
      if (actions.muteAdvertising) await run('Mute', () => chat.mute(new Date(Date.now()+actions.muteDurationHours*3600000)));
    }
    if (actions.forwardToCategoryGroups) {
      await run('Private group alert', async () => {
        const matches = (await this.client.getChats()).filter(c => c.isGroup && c.name === GROUP_NAMES[entry.category]);
        const group = matches[0];
        if (matches.length !== 1 || group.participants?.length !== 1 ||
            group.participants[0].id._serialized !== this.selfJid) throw Error('Private group missing');
        await this._sendSafe(group.id._serialized, BOT_PREFIX + ' New ' + entry.category + ' message from ' + entry.senderName);
      });
    }
  }
}

class AgentManager extends EventEmitter {
  constructor() {
    super();
    this.agents = new Map();
    this.resetting = new Map();
  }

  restore() {
    if (!process.env.WA_DATA_DIR || !fs.existsSync(AUTH_DIR)) return;
    for (const dir of fs.readdirSync(AUTH_DIR)) {
      const id = /^session-(u_[a-f0-9]{16})_v0$/.exec(dir)?.[1];
      if (id && fs.existsSync(path.join(AUTH_DIR, dir, 'linked'))) this.getOrStartAgent(id);
    }
  }

  async shutdown() {
    await Promise.all([...this.agents.values()].map(async agent => {
      agent.destroyed = true;
      // Closing Chromium preserves LocalAuth. Explicit reset logs out and removes it.
      if (agent.client.pupBrowser) await agent.client.destroy();
    }));
  }

  getAgent(userId) {
    return this.agents.get(userId) || null;
  }

  getOrStartAgent(userId) {
    if (this.agents.has(userId)) {
      return this.agents.get(userId);
    }
    const agent = new WhatsAppAgent(userId);
    this._wireAgent(userId, agent);
    this.agents.set(userId, agent);
    agent.start();
    return agent;
  }

  _wireAgent(userId, agent) {
    agent.on('status', (payload) => {
      if (process.env.WA_DATA_DIR && payload.status === 'ready') {
        fs.writeFileSync(path.join(AUTH_DIR, 'session-' + agent.clientId, 'linked'), '');
      }
      this.emit('user_status', { userId, payload });
    });
    agent.on('message_classified', (entry) => {
      this.emit('user_message', { userId, entry });
    });
    agent.on('relogin_required', (reason) => {
      console.log(`[AgentManager] WhatsApp unlinked/logged out for ${userId} (${reason}). Generating new QR...`);
      if (reason === 'auth_failure' || (reason === 'LOGOUT' && agent.selfJid))
        this.resetAgent(userId).catch(console.error);
    });
  }

  resetAgent(userId) {
    if (this.resetting.has(userId)) return this.resetting.get(userId);
    const task = this._reset(userId).finally(() => this.resetting.delete(userId));
    this.resetting.set(userId,task);
    return task;
  }

  async _reset(userId) {
    const existing = this.getAgent(userId);
    if (existing) {
      await existing.destroy();
      this.agents.delete(userId);
    }
    const fresh = this.getOrStartAgent(userId);
    this.emit('user_status', {userId,payload:fresh.getStatusPayload()});
    return fresh;
  }
}

module.exports = { WhatsAppAgent, AgentManager, GROUP_NAMES };
