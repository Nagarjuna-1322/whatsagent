const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const auth = require('../src/auth');
const store = require('../src/store');

test('creates and verifies signed session tokens', () => {
  const token = auth.createSessionToken({
    id: 'u_test123',
    email: 'test@example.com',
    name: 'Test User'
  });
  const verified = auth.verifyToken(token);
  assert.equal(verified.sub, 'u_test123');
  assert.equal(verified.email, 'test@example.com');
  assert.equal(auth.verifyToken(`${token}tampered`), null);
});

test('isolates messages and rules per user', () => {
  const u1 = `test_u1_${Date.now()}`;
  const u2 = `test_u2_${Date.now()}`;

  store.addMessage(u1, { id: 'm1', category: 'important', text: 'Exam tomorrow' });
  store.saveRules(u2, { vipContacts: ['Boss'] });

  const s1 = store.getStore(u1);
  const s2 = store.getStore(u2);
  assert.equal(s1.messages.length, 1);
  assert.equal(s2.messages.length, 0);
  assert.deepEqual(store.getRules(u2).vipContacts, ['Boss']);
  assert.deepEqual(store.getRules(u1).vipContacts, []);

  // Cleanup test user dirs
  fs.rmSync(path.join(__dirname, '..', 'data', 'users', u1), { recursive: true, force: true });
  fs.rmSync(path.join(__dirname, '..', 'data', 'users', u2), { recursive: true, force: true });
});
