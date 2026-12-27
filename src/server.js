const http = require('http');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');
const store = require('./store');
const auth = require('./auth');
const { OfflineClassifier } = require('./classifier');

function httpsOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value) throw Error('Expected an exact HTTPS origin');
  return url.origin;
}

function createServer(agentManager, port = process.env.PORT || 3847) {
  const hosted = Boolean(process.env.WA_DATA_DIR);
  const backend = hosted && httpsOrigin(process.env.WA_BACKEND_ORIGIN);
  const frontends = new Set();
  if (hosted) {
    frontends.add(httpsOrigin(process.env.WA_FRONTEND_ORIGIN));
    if (process.env.WA_PRODUCTION_ORIGIN) frontends.add(httpsOrigin(process.env.WA_PRODUCTION_ORIGIN));
    if (process.env.WA_DEPLOYMENT_ORIGIN) frontends.add(httpsOrigin(process.env.WA_DEPLOYMENT_ORIGIN));
  }
  const COOKIE_NAME = hosted ? '__Host-wa_session' : 'wa_session';
  const cookieFlags = 'HttpOnly; Path=/; ' + (hosted ? 'Secure; SameSite=None; Partitioned' : 'SameSite=Lax');
  const app = express();
  const classifier = new OfflineClassifier();

  app.disable('x-powered-by');
  function allowed(req) {
    if (hosted) {
      const origin = req.headers.origin;
      if (req.headers['x-forwarded-proto'] !== 'https' || req.headers.host !== new URL(backend).host) return false;
      if (!origin) return !req.headers.upgrade && ['GET', 'HEAD'].includes(req.method);
      return frontends.has(origin) || origin === backend;
    }
    const host = req.headers.host;
    return /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) &&
      (!req.headers.origin || req.headers.origin === 'http://' + host);
  }
  app.use((req,res,next) => {
    if (!allowed(req)) return res.sendStatus(403);
    if (hosted && frontends.has(req.headers.origin)) {
      res.vary('Origin');
      res.set('Access-Control-Allow-Origin', req.headers.origin);
      res.set('Access-Control-Allow-Credentials', 'true');
      res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      if (req.method === 'OPTIONS') return res.sendStatus(204);
    }
    res.set('Cache-Control','no-store');
    res.set('Content-Security-Policy', "default-src 'self'; connect-src 'self' " + (hosted ? backend.replace('https:', 'wss:') : "ws://localhost:* ws://127.0.0.1:*") + "; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
    next();
  });
  app.use(express.json());
  app.get('/classifier.js', (req,res) => res.sendFile(path.join(__dirname,'classifier.js')));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  function getAuthUser(req) {
    const cookies = auth.parseCookies(req.headers.cookie);
    const token = cookies[COOKIE_NAME];
    const payload = auth.verifyToken(token);
    if (!payload || !payload.sub) return null;
    return auth.getUserById(payload.sub);
  }

  function requireAuth(req, res, next) {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required' });
    req.user = user;
    next();
  }

  function setSessionCookie(res, user) {
    const token = auth.createSessionToken(user);
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encodeURIComponent(token)}; ${cookieFlags}; Max-Age=${7 * 24 * 3600}`
    );
  }

  if (hosted && process.env.WA_GOOGLE_CLIENT_ID && process.env.WA_PRODUCTION_ORIGIN) {
    const { OAuth2Client } = require('google-auth-library');
    const verifier = new OAuth2Client();
    app.post('/api/auth/google', async (req, res) => {
      if (req.headers.origin !== process.env.WA_PRODUCTION_ORIGIN) return res.sendStatus(403);
      const { credential, password } = req.body || {};
      if (typeof credential !== 'string' || credential.length > 8192) return res.sendStatus(400);
      let identity;
      try {
        const ticket = await verifier.verifyIdToken({idToken:credential, audience:process.env.WA_GOOGLE_CLIENT_ID});
        identity = ticket.getPayload();
      } catch {
        return res.status(401).json({error:'Google verification failed. Please try again.'});
      }
      try {
        const user = auth.googleUser(identity, password);
        if (!user) {
          if (password === undefined && identity.email_verified === true)
            return res.json({linkRequired:true, email:identity.email});
          return res.status(401).json({error:'Check the owner password or use the previously linked Google account.'});
        }
        setSessionCookie(res,user);
        res.json({user});
      } catch {
        res.status(500).json({error:'Could not access the owner account.'});
      }
    });
  }

  // --- Auth Routes ---
  app.post('/api/auth/register', (req, res) => {
    try {
      if (hosted) return res.status(403).json({error:'Registration is disabled on this server'});
      const user = auth.registerUser(req.body || {});
      setSessionCookie(res, user);

      res.status(201).json({ user });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const user = auth.loginUser(req.body || {});
      setSessionCookie(res, user);

      res.json({ user });
    } catch (err) {
      res.status(401).json({ error: err.message });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = auth.parseCookies(req.headers.cookie)[COOKIE_NAME];
    for (const ws of wss.clients) if (ws.token === token) ws.close(4001);
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=; ${cookieFlags}; Max-Age=0`);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Not signed in' });
    res.json({ user });
  });

  // --- Per-user WhatsApp & Classifier Routes ---
  app.get('/api/status', requireAuth, (req,res) => res.json(agentManager.getAgent(req.user.id)?.getStatusPayload() || {status:'idle'}));
  app.post('/api/whatsapp/connect', requireAuth, (req, res) => {
    const agent = agentManager.getOrStartAgent(req.user.id);
    res.json(agent.getStatusPayload());
  });

  app.post('/api/whatsapp/reset', requireAuth, async (req, res) => {
    try {
      const agent = await agentManager.resetAgent(req.user.id);
      res.json(agent.getStatusPayload());
    } catch { res.status(503).json({error:'Close the linked device on your phone and try again.'}); }
  });

  app.post('/api/sync-recent', requireAuth, async (req, res) => {
    try {
      const agent = agentManager.getOrStartAgent(req.user.id);
      const result = await agent.syncRecentChats(15);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/messages', requireAuth, (req, res) => {
    res.json(store.getStore(req.user.id));
  });

  app.post('/api/messages', requireAuth, (req,res) => {
    const {senderName, text} = req.body || {};
    if (typeof senderName !== 'string' || senderName.length > 100 ||
        typeof text !== 'string' || !text.trim() || text.length > 6000)
      return res.status(400).json({error:'Enter a message and a valid sender'});
    const input = {text:text.trim(), senderName:senderName.trim() || 'Unknown', senderId:senderName.trim()};
    const entry = {...input, id:crypto.randomUUID(), timestamp:new Date().toISOString(),
      ...classifier.classify(input,store.getRules(req.user.id)), actionsTaken:[]};
    const payload = store.addMessage(req.user.id,entry);
    broadcastToUser(req.user.id,{type:'store_sync',payload});
    res.status(201).json(entry);
  });

  app.post('/api/messages/clear', requireAuth, (req, res) => {
    const cleared = store.clearMessages(req.user.id);
    broadcastToUser(req.user.id, { type: 'cleared', payload: cleared });
    res.json(cleared);
  });

  app.patch('/api/messages/:id', requireAuth, (req, res) => {
    const { category, saved, done } = req.body || {};
    if ((category === undefined && saved === undefined && done === undefined) ||
        (category !== undefined && !['personal','advertising','important'].includes(category)) ||
        [done,saved].some(v => v !== undefined && typeof v !== 'boolean')) {
      return res.status(400).json({error:'Invalid message update'});
    }
    const updated = store.updateMessage(req.user.id,req.params.id,{category,saved,done});
    if (!updated) return res.status(404).json({ error: 'Message not found' });
    broadcastToUser(req.user.id, { type: 'store_sync', payload: store.getStore(req.user.id) });
    res.json(updated);
  });

  app.get('/api/rules', requireAuth, (req, res) => {
    res.json(store.getRules(req.user.id));
  });

  app.put('/api/rules', requireAuth, (req, res) => {
    try { res.json(store.saveRules(req.user.id, req.body)); }
    catch (err) {
      if (!(err instanceof TypeError)) throw err;
      res.status(400).json({error:err.message});
    }
  });

  app.post('/api/classify-test', requireAuth, (req, res) => {
    const { text = '', senderName = 'Test Sender', senderId = '', isGroup = false } = req.body || {};
    if (typeof text !== 'string' || text.length > 6000) return res.status(400).json({error:'Invalid text'});
    const result = classifier.classify(
      { text, senderName, senderId, isGroup },
      store.getRules(req.user.id)
    );
    res.json(result);
  });

  // --- WebSocket per authenticated user ---
  app.use((err,req,res,next) => res.status(err.status || 500).json({error:'Unable to process request. Check input and local storage.'}));
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, maxPayload:1024, verifyClient: ({req}) => allowed(req) });
  // Keep quiet inboxes connected through the reverse proxy's idle timeout.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.alive === false) ws.terminate();
      else { ws.alive = false; ws.ping(); }
    }
  }, 30000);
  server.on('close', () => clearInterval(heartbeat));
  const userSockets = new Map(); // userId -> Set<ws>

  function broadcastToUser(userId, data) {
    const sockets = userSockets.get(userId);
    if (!sockets) return;
    const payload = JSON.stringify(data);
    for (const ws of sockets) {
      if (ws.readyState === 1) ws.send(payload);
    }
  }

  wss.on('connection', (ws, req) => {
    const cookies = auth.parseCookies(req.headers.cookie);
    const payload = auth.verifyToken(cookies[COOKIE_NAME]);
    const user = payload?.sub ? auth.getUserById(payload.sub) : null;
    if (!user) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    ws.on('pong', () => { ws.alive = true; });
    ws.token = cookies[COOKIE_NAME];
    ws.on('error', () => ws.terminate());
    const expiry = setTimeout(() => ws.close(4001), payload.exp - Date.now());
    ws.on('close', () => clearTimeout(expiry));
    if (!userSockets.has(user.id)) userSockets.set(user.id, new Set());
    userSockets.get(user.id).add(ws);

    const agent = agentManager.getAgent(user.id);
    ws.send(JSON.stringify({type:'status',payload:agent?.getStatusPayload() || {status:'idle'}}));
    ws.send(JSON.stringify({ type: 'store_sync', payload: store.getStore(user.id) }));

    ws.on('close', () => {
      const set = userSockets.get(user.id);
      if (set) {
        set.delete(ws);
        if (set.size === 0) userSockets.delete(user.id);
      }
    });
  });

  agentManager.on('user_status', ({ userId, payload }) => {
    broadcastToUser(userId, { type: 'status', payload });
  });

  agentManager.on('user_message', ({ userId, entry }) => {
    broadcastToUser(userId, {
      type: 'message_classified',
      payload: entry,
      stats: store.getStore(userId).stats
    });
  });

  server.listen(Number(port), '127.0.0.1', () => {
    console.log(`[WhatsAgent] Multi-user server running at http://127.0.0.1:${server.address().port}`);
  });

  return server;
}

module.exports = { createServer };

