const test = require('node:test');
const assert = require('node:assert/strict');
const { OfflineClassifier } = require('../src/classifier');

const classifier = new OfflineClassifier();

test('classifies personal messages (English & Telugu transliteration)', () => {
  const r1 = classifier.classify({ text: 'Hey bro, are you coming to college tomorrow?', senderName: 'Ravi' });
  assert.equal(r1.category, 'personal');

  const r2 = classifier.classify({ text: 'em chestunnav ra call chey', senderName: 'Sai' });
  assert.equal(r2.category, 'personal');
});

test('classifies advertising / promotional messages', () => {
  const r1 = classifier.classify({ text: 'Flat 50% off on your first order! Use coupon SAVE50. Shop now!' });
  assert.equal(r1.category, 'advertising');

  const r2 = classifier.classify({ text: 'Flash sale ends tonight grab deals and cashback' });
  assert.equal(r2.category, 'advertising');
});

test('classifies important messages (deadlines, interviews, OTPs, Telugu)', () => {
  const r1 = classifier.classify({ text: 'Placement cell interview schedule announced for tomorrow' });
  assert.equal(r1.category, 'important');

  const r2 = classifier.classify({ text: 'Your verification code is 482910. Never share this OTP.' });
  assert.equal(r2.category, 'important');

  const r3 = classifier.classify({ text: 'repu exam undi hall ticket download chey' });
  assert.equal(r3.category, 'important');
});

test('flags suspicious scam-like messages as important + suspicious', () => {
  const r = classifier.classify({ text: 'You won a lottery claim prize by clicking link pay registration fee' });
  assert.equal(r.category, 'important');
  assert.equal(r.suspicious, true);
});

test('applies VIP contact and Ad sender custom rules', () => {
  const rules = {
    vipContacts: ['Mom', '+919999999999'],
    adSenders: ['DealsBot']
  };
  const vip = classifier.classify({ text: 'call me', senderName: 'Mom' }, rules);
  assert.equal(vip.category, 'important');
  assert.equal(vip.reason, 'VIP contact rule');

  const ad = classifier.classify({ text: 'hello there', senderName: 'DealsBot' }, rules);
  assert.equal(ad.category, 'advertising');
  assert.equal(ad.reason, 'Blocked / Ad sender rule');
});
