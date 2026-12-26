/**
 * Offline message classifier for WhatsAgent.
 *
 * Combines:
 * 1. Custom user rules (VIP contacts, Ad senders, custom keywords)
 * 2. High-signal pattern detectors (OTPs/security/banking, promo/ads, urgency)
 * 3. Multinomial Naive Bayes model ported from ChatSort (English, Telugu transliteration, Telugu script, Hindi)
 */

const TOKEN_SPLIT = /[^\p{L}\p{M}\p{N}]+/u;

const SENSITIVE_URGENT_PATTERN =
  /(\b(?:otp|passcode|password|cvv|upi\s*pin|verification\s*code|security\s*code|authentication\s*code|one[ -]?time\s*(?:code|password)|reset\s*code|login\s*code|recovery\s*code|account\s*debited|credited|transaction\s*alert|flight\s*cancelled|emergency)\b)/iu;

const GENERIC_PLACEHOLDER_PATTERN =
  /^(?:you have (?:a )?new messages?|\d+ new messages?|\d+ messages? from \d+ chats?|checking for new messages|waiting for this message|message (?:hidden|content hidden)|new messages?|content hidden|\[?photo\]?|\[?video\]?|voice message|sticker|gif|document|audio|missed voice call|missed video call|this message was deleted|\p{So}*)[.! ]*$/iu;

const AD_STRONG_PATTERN =
  /(\b(?:%\s*off|percent\s*off|flat\s*\d+\s*off|up\s*to\s*\d+%?\s*off|flash\s*sale|limited\s*time\s*offer|promo\s*code|coupon\s*code|cashback|buy\s*one\s*get\s*one|free\s*shipping|clearance\s*sale|shop\s*now|order\s*now|buy\s*now|unsubscribe|opt\s*out|utm_source|utm_medium)\b)/iu;

const IMPORTANT_STRONG_PATTERN =
  /(\b(?:urgent|asap|deadline|mandatory|interview\s*scheduled|hall\s*ticket|exam\s*timetable|assignment\s*submission|placement\s*cell|appointment\s*confirmed|out\s*for\s*delivery|payment\s*due|fee\s*payment)\b)/iu;

// Ported from ChatSort Classifier.java (Personal, Advertising/Promotional, Important, Suspicious)
const NB_CLASSES = ['personal', 'advertising', 'important', 'suspicious'];

const SEEDS = {
  personal: [
    'hey bro how are you today',
    'are you coming to college tomorrow bro',
    'can we meet for lunch today',
    'happy birthday have a great day friend',
    'mom called me please call back',
    'dinner is ready come home',
    'where are you are you free now',
    'see you in the evening',
    'thanks for helping me yesterday',
    'send me the photos from our trip',
    'good morning how was your day',
    'shall we go for a movie together',
    'miss you take care good night',
    'bro tomorrow college ki vasthunnava',
    'em chestunnav ra call chey',
    'ekkada unnav intiki ra',
    'nenu vachestunna wait chey',
    'repu kaluddam ra time cheppu',
    'tinnava lunch chesava',
    'amma nanna ela unnaru',
    'hey are you free this weekend',
    'let us plan our trip together',
    'can you pick me up from home',
    'congratulations buddy so happy for you',
    'నీకు ఎలా ఉంది ఇంటికి రా',
    'రేపు కలుద్దామా',
    'thank you for the lovely gift',
    'please send your notes when free',
    'bro tea ki veldama',
    'hey can you help me',
    'will call you later',
    'are you watching the match',
    'kal milte hain dost',
    'ghar kab aa rahe ho'
  ],
  advertising: [
    'exclusive sale get up to 70 percent off shop now',
    'limited time offer discount coupon',
    'flash sale ends tonight grab deals',
    'special savings cashback on shopping order today',
    'buy one get one free limited offer',
    'new collection shop now use promo code',
    'biggest festive sale explore our offers',
    'unlock exclusive deals on products',
    'visit our store for a special discount',
    'flat 50 off use coupon code',
    'subscribe to our premium plan special price',
    'sale starts today free delivery on first order',
    'shop electronics lowest prices discount',
    'book your vacation with our special travel package',
    'join our paid course early bird discount',
    'upgrade your plan at discounted rates',
    'new restaurant offer order now',
    'festival offers shopping ki discount undi',
    'limited offer ippude book cheskondi',
    'discount sales coupon available',
    'last chance to shop our exclusive collection',
    'best deals on mobiles buy now',
    'special promotion buy online and save big',
    'clearance sale up to 80 off',
    'free shipping on orders above rupees',
    'offer valid till stocks last',
    'get cashback on your next purchase',
    'sale offer only today hurry',
    'ప్రత్యేక ఆఫర్ ఇప్పుడే కొనండి తగ్గింపు',
    'exclusive member rewards shopping deal',
    'order now for a special introductory price',
    'shop our new arrivals today',
    'आज की सेल छूट पाएँ',
    'special discount for first purchase'
  ],
  important: [
    'internship assessment registration closes tomorrow',
    'placement cell interview schedule announced',
    'assignment submission deadline is tomorrow',
    'college exam timetable released check portal',
    'your interview is scheduled for monday',
    'meeting reminder submit the report before deadline',
    'class cancelled today updated timetable',
    'project review presentation tomorrow mandatory',
    'application deadline scholarship registration closes',
    'important notice from department office',
    'fees payment due today college portal',
    'your appointment has been confirmed',
    'your package has been delivered',
    'flight cancelled check booking update',
    'bank transaction completed payment received',
    'your order is out for delivery',
    'doctor appointment reminder tomorrow',
    'urgent faculty meeting schedule changed',
    'exam hall ticket available download portal',
    'attendance mandatory for seminar tomorrow',
    'repu exam undi hall ticket download chey',
    'assignment submit cheyali deadline',
    'college placement interview update',
    'mandatory registration closes today',
    'your payment receipt is available',
    'official holiday notice campus closed',
    'your appointment scheduled at ten',
    'project submission portal closes tomorrow',
    'exam results announced check student portal',
    'recruitment assessment invitation',
    'రేపు పరీక్ష హాల్ టికెట్',
    'scholarship application result announced',
    'official interview confirmation',
    'fee payment reminder due date'
  ],
  suspicious: [
    'you won a lottery claim prize by clicking link',
    'guaranteed profit invest now double your money',
    'claim your cash reward click suspicious link',
    'pay registration fee to receive lottery winnings',
    'urgent account blocked click this link verify details',
    'unknown sender offering guaranteed daily income',
    'send advance fee to release your huge prize',
    'click here to claim free cash immediately',
    'instant money guaranteed no work investment',
    'your parcel held pay unexpected fee through link',
    'earn thousands daily without working send deposit',
    'you are selected for lottery prize claim now',
    'account suspended verify immediately via this link',
    'pay refundable fee for guaranteed job offer',
    'claim government cash gift through this link',
    'limited chance guaranteed returns with deposit',
    'fake prize claim pay processing fee',
    'won jackpot send money to collect reward',
    'investment double your money guaranteed returns',
    'pay money first to unlock your winnings',
    'free cash gift click link to claim prize',
    'మీరు లాటరీ గెలిచారు డబ్బు పంపండి',
    'earn daily guaranteed income pay advance',
    'lottery winner transfer fee to get prize'
  ]
};

function extractFeatures(text) {
  const words = text.toLowerCase().split(TOKEN_SPLIT);
  const features = [];
  let prev = null;

  for (let word of words) {
    if (!word) continue;
    if (word.length > 50) {
      prev = null;
      continue;
    }
    if (/^\d+$/.test(word)) {
      word = '<number>';
    }
    features.push(word);
    if (prev !== null) {
      features.push(`${prev}_${word}`);
    }
    prev = word;
    if (features.length >= 350) break;
  }
  return features;
}

class OfflineClassifier {
  constructor() {
    this.counts = {};
    this.totals = {};
    this.vocab = new Set();

    for (const cat of NB_CLASSES) {
      const map = new Map();
      let total = 0;
      for (const example of SEEDS[cat]) {
        for (const token of extractFeatures(example)) {
          map.set(token, (map.get(token) || 0) + 1);
          this.vocab.add(token);
          total++;
        }
      }
      this.counts[cat] = map;
      this.totals[cat] = total;
    }
  }

  /**
   * Classify a message into: 'important' | 'advertising' | 'personal'
   * Also flags `suspicious: true` if scam/phishing patterns are detected.
   *
   * @param {Object} input
   * @param {string} input.text - Message body
   * @param {string} [input.senderName] - Contact/push name
   * @param {string} [input.senderId] - WhatsApp JID or phone number
   * @param {boolean} [input.isGroup] - Whether message came from a group
   * @param {Object} [rules] - Custom user rules from store
   */
  classify({ text = '', senderName = '', senderId = '', isGroup = false }, rules = {}) {
    const raw = String(text || '').trim();
    const matches = value => {
      if (/^[+\d ()-]+$/.test(value)) {
        const digits = value.replace(/\D/g,'');
        return !!digits && digits === String(senderId).split('@')[0].replace(/\D/g,'');
      }
      return String(senderName).trim().toLowerCase() === value;
    };
    if (/(?:\b(?:share|send|tell|give|forward)\b.{0,32}\b(?:otp|passcode|upi pin|verification code)\b|(?:account (?:blocked|suspended)|won.{0,16}(?:lottery|prize)).{0,80}(?:link|click|claim|verify|https?:))/i.test(raw)
        && !/\b(?:never|do not|don't)\s+share\b/i.test(raw)) {
      return {category:'important', suspicious:true, method:'pattern', reason:'Possible scam or request for a private code'};
    }
    if (SENSITIVE_URGENT_PATTERN.test(raw) || /^\d{4,8}$/.test(raw)) {
      return {category:'important', suspicious:false, method:'pattern', reason:'Security, payment or emergency alert'};
    }

    // 1. Custom VIP / Ad sender rules
    const vipList = (rules.vipContacts || []).map((s) => s.toLowerCase().trim()).filter(Boolean);
    if (vipList.some(matches)) {
      return {
        category: 'important',
        suspicious: false,
        reason: 'VIP contact rule',
        method: 'rule'
      };
    }

    const adSenders = (rules.adSenders || []).map((s) => s.toLowerCase().trim()).filter(Boolean);
    if (adSenders.some(matches)) {
      return {
        category: 'advertising',
        suspicious: false,
        reason: 'Blocked / Ad sender rule',
        method: 'rule'
      };
    }

    // 2. Custom keyword overrides
    const lower = raw.toLowerCase();
    const customImportant = (rules.importantKeywords || []).map((k) => k.toLowerCase().trim()).filter(Boolean);
    const matchedImpKw = customImportant.find((k) => lower.includes(k));
    if (matchedImpKw) {
      return {
        category: 'important',
        suspicious: false,
        reason: `Custom important keyword: "${matchedImpKw}"`,
        method: 'rule'
      };
    }

    const customAds = (rules.advertisingKeywords || []).map((k) => k.toLowerCase().trim()).filter(Boolean);
    const matchedAdKw = customAds.find((k) => lower.includes(k));
    if (matchedAdKw) {
      return {
        category: 'advertising',
        suspicious: false,
        reason: `Custom advertising keyword: "${matchedAdKw}"`,
        method: 'rule'
      };
    }

    // 3. Generic / empty placeholder check
    if (!raw || GENERIC_PLACEHOLDER_PATTERN.test(raw)) {
      return {
        category: 'personal',
        suspicious: false,
        reason: 'Media or short status message',
        method: 'heuristic'
      };
    }

    // 5. Strong Advertising or Important pattern check
    if (AD_STRONG_PATTERN.test(raw)) {
      return {
        category: 'advertising',
        suspicious: false,
        reason: 'Promotional offer or discount pattern',
        method: 'pattern'
      };
    }

    if (IMPORTANT_STRONG_PATTERN.test(raw)) {
      return {
        category: 'important',
        suspicious: false,
        reason: 'Urgent deadline, interview, or delivery alert',
        method: 'pattern'
      };
    }

    // 6. Multinomial Naive Bayes (ported from ChatSort)
    const clipped = raw.length > 1600 ? raw.slice(0, 1600) : raw;
    const known = extractFeatures(clipped).filter((f) => this.vocab.has(f));

    if (known.length >= 2) {
      let best = -Infinity;
      let second = -Infinity;
      let chosen = null;

      for (const cat of NB_CLASSES) {
        let score = 0;
        const catCounts = this.counts[cat];
        const denom = this.totals[cat] + this.vocab.size;
        for (const f of known) {
          score += Math.log(((catCounts.get(f) || 0) + 1.0) / denom);
        }
        if (score > best) {
          second = best;
          best = score;
          chosen = cat;
        } else if (score > second) {
          second = score;
        }
      }

      if (best - second >= 1.7) {
        if (chosen === 'suspicious') {
          return {
            category: 'important',
            suspicious: true,
            reason: 'Offline model flagged suspicious / scam-like pattern',
            method: 'naive-bayes'
          };
        }
        return {
          category: chosen,
          suspicious: false,
          reason: 'Offline Naive Bayes model',
          method: 'naive-bayes'
        };
      }
    }

    // 7. Fallback heuristics for short/ambiguous messages
    const linkCount = (raw.match(/https?:\/\/\S+/gi) || []).length;
    if (linkCount > 0 && /\b(offer|deal|shop|save|join|register|webinar|free)\b/i.test(raw)) {
      return {
        category: 'advertising',
        suspicious: false,
        reason: 'Promotional link heuristic',
        method: 'heuristic'
      };
    }

    if (isGroup && /\b(notice|announcement|all students|everyone|reminder|update)\b/i.test(raw)) {
      return {
        category: 'important',
        suspicious: false,
        reason: 'Group announcement heuristic',
        method: 'heuristic'
      };
    }

    return {
      category: 'personal',
      suspicious: false,
      reason: 'Default conversational message',
      method: 'fallback'
    };
  }
}

if (typeof module !== "undefined") module.exports = { OfflineClassifier, extractFeatures };
