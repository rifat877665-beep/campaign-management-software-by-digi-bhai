/* Campaign Management Software by Digi Bhai — i18n tests
   1. Every key exists in BOTH languages (no missing keys).
   2. No empty strings.
   3. Every t('...') key used in src/app.js exists in both dictionaries. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const I18n = require('../src/i18n.js');

const en = I18n.STRINGS.en;
const bn = I18n.STRINGS.bn;
const enKeys = Object.keys(en).sort();
const bnKeys = Object.keys(bn).sort();

assert.deepStrictEqual(bnKeys, enKeys, 'bn keys must exactly match en keys.\nMissing in bn: ' +
  enKeys.filter(k => !(k in bn)).join(', ') + '\nMissing in en: ' +
  bnKeys.filter(k => !(k in en)).join(', '));

for (const k of enKeys) {
  assert.ok(String(en[k]).trim().length > 0, 'empty en string: ' + k);
  assert.ok(String(bn[k]).trim().length > 0, 'empty bn string: ' + k);
}

// Keys actually used in app.js must exist.
const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
const used = new Set();
for (const m of appSrc.matchAll(/(?:I18n\.t|\bt)\('([^']+)'\)/g)) {
  const key = m[1];
  if (key) used.add(key);
}
// Also dynamic status keys: t('status.' + x)
for (const m of appSrc.matchAll(/t\('status\.' \+ ([a-zA-Z.]+)\)/g)) { /* covered by status.* keys */ }
const statuses = ['Active', 'Running', 'Completed', 'Pending', 'Due', 'Running with Due', 'New', 'Carry Forward']; /* v2.5.5 — 'Settled' আর নেই; v2.7.0 — 'Carry Forward' যোগ */
for (const s of statuses) used.add('status.' + s);

const missing = [...used].filter(k => !(k in en) || !(k in bn));
assert.strictEqual(missing.length, 0, 'i18n keys used in app.js but missing from dictionaries: ' + missing.join(', '));

// t() behaviour: fallback to en, then to the key itself.
I18n.setLanguage('bn');
assert.strictEqual(I18n.t('nav.dashboard'), 'ড্যাশবোর্ড');
I18n.setLanguage('en');
assert.strictEqual(I18n.t('nav.dashboard'), 'Dashboard');
assert.strictEqual(I18n.t('no.such.key'), 'no.such.key');
assert.strictEqual(I18n.setLanguage('xx'), 'bn'); // invalid -> default bn
assert.strictEqual(I18n.getLanguage(), 'bn');

console.log(`i18n tests passed (${enKeys.length} keys in en+bn, ${used.size} keys used in app.js)`);
