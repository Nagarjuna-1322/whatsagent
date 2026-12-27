const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(process.env.WA_TEST_DATA || process.env.WA_DATA_DIR || path.join(__dirname, '..', 'data'));
const USERS_PATH = path.join(DATA_DIR, 'users.json');
const SECRET_PATH = path.join(DATA_DIR, 'auth-secret.txt');

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  ensureDir();
  if (fs.existsSync(SECRET_PATH)) {
    return fs.readFileSync(SECRET_PATH, 'utf8').trim();
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_PATH, secret, 'utf8');
  return secret;
}

function readUsers() {
  ensureDir();
  if (!fs.existsSync(USERS_PATH)) return [];
  return JSON.parse(fs.readFileSync(USERS_PATH, 'utf8'));
}

function writeUsers(users) {
  ensureDir();
  const tmp = `${USERS_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(users, null, 2), 'utf8');
  fs.renameSync(tmp, USERS_PATH);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, key] = String(stored || '').split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function signToken(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function registerUser({ name, email, password }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim();
  if (!cleanName || cleanName.length < 2 || cleanName.length > 80 || cleanEmail.length > 254) {
    throw new Error('Name must be at least 2 characters');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address');
  }
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Password must be at least 8 characters');
  }

  const users = readUsers();
  if (users.some((u) => u.email === cleanEmail)) {
    throw new Error('An account with this email already exists');
  }

  const user = {
    id: `u_${crypto.randomBytes(8).toString('hex')}`,
    name: cleanName,
    email: cleanEmail,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString()
  };

  users.push(user);
  writeUsers(users);
  return sanitizeUser(user);
}

function loginUser({ email, password }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const users = readUsers();
  const user = users.find((u) => u.email === cleanEmail);
  if (!user || typeof password !== 'string' || !verifyPassword(password, user.passwordHash)) {
    throw new Error('Invalid email or password');
  }
  return sanitizeUser(user);
}

function googleUser(identity) {
  if (identity?.email_verified !== true || typeof identity.sub !== 'string' ||
      !identity.sub.trim() || typeof identity.email !== 'string' || !identity.email.trim()) return null;
  const users = readUsers();
  // Never inherit an existing password account or its old Google link.
  const existing = users.find(u => u.googleLoginId === identity.sub);
  if (existing) return sanitizeUser(existing);
  const user = {
    id: 'u_' + crypto.randomBytes(8).toString('hex'),
    googleLoginId: identity.sub,
    name: String(identity.name || identity.email).slice(0, 80),
    email: identity.email,
    createdAt: new Date().toISOString()
  };
  users.push(user);
  writeUsers(users);
  return sanitizeUser(user);
}

function getUserById(id) {
  const users = readUsers();
  const user = users.find((u) => u.id === id);
  return user ? sanitizeUser(user) : null;
}

function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt
  };
}

function createSessionToken(user) {
  return signToken({
    sub: user.id,
    email: user.email,
    name: user.name,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000
  });
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch { continue; }
  }
  return out;
}

module.exports = {
  googleUser,
  registerUser,
  loginUser,
  getUserById,
  createSessionToken,
  verifyToken,
  parseCookies
};
