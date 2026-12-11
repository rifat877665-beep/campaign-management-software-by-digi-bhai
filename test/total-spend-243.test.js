'use strict';
/* CM Software v2.4.3 — Total Spend cap removed + modern ON/OFF switches.
   Headless Node tests. No live sign-in, no real Drive writes, no real
   user data, real data.json never touched.
   Run: node test/total-spend-243.test.js (exit 0 = pass).

   What this proves:
   - (T1) core.js ALREADY handles used > received: calcTx remaining
     negative -> status 'Due'; customerSummary -> 'Due' / 'Running with
     Due' + dueBdt > 0. No core.js maths changed in v2.4.3.
   - (T2) The user's exact example: received $80.77, total spend $82 ->
     used $82, remaining -$1.23, status Due, due $1.23.
   - (T3) setTotalSpend's onSave no longer caps at received dollars:
     the validation line rejects only non-finite / negative input.
   - (T4) The modal hint + error strings state the new rule (EN+BN).
   - (S1) The modern switch exists: CSS (.switch/.sw-track/.sw-knob),
     app.js helper switchHtml + setSwitchState, i18n keys switch.on/off
     in BOTH languages, and both toggle buttons render via switchHtml.
   - (V1) Version is 2.4.3 / versionCode 19 everywhere it is stamped. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/core.js');
const I18n = require('../src/i18n.js');

const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
const gradle = fs.readFileSync(path.join(__dirname, '..', 'android', 'app', 'build.gradle'), 'utf8');
const updaterSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'drive-updater.js'), 'utf8');

/* ---------- T1: core already supports over-spend -> Due ---------- */
// calcTx: paid 10000 BDT, rate 136.5, margin 23% -> dollars ~56.41; used 60 -> Due.
const k = C.calcTx({ paid: 10000, rate: 136.5, marginPct: 23, used: 60 });
assert.ok(k.remaining < -C.EPS, 'calcTx remaining must be negative when used > dollars, got ' + k.remaining);
assert.strictEqual(k.status, 'Due', 'calcTx status must be Due when used > dollars');
// Exactly at received -> Settled path is customerSummary's; calcTx keeps Active/Running.
const kExact = C.calcTx({ paid: 10000, rate: 136.5, marginPct: 23, used: 56.41025641 });
assert.ok(Math.abs(kExact.remaining) <= C.EPS, 'calcTx remaining ~0 at exact spend');

/* ---------- T2: the user's exact example ---------- */
// received $80.77, total spend set to $82 -> remaining -$1.23, Due $1.23.
const db243 = {
  settings: { baseRate: 136.5, marginPct: 23 },
  customers: [{ id: 'c1', name: 'Test', page: '', phone: '' }],
  // dollars = net/rate; to get exactly $80.77 received: paid = 80.77 * 136.5 / (1 - 0.23)
  tx: [{ id: 't1', customerId: 'c1', paid: 80.77 * 136.5 / 0.77, rate: 136.5, marginPct: 23, used: 82, status: 'Running' }],
  fund: []
};
const s = C.customerSummary(db243, db243.customers[0]);
assert.ok(Math.abs(s.received - 80.77) < 0.01, 'received must be $80.77, got ' + s.received);
assert.strictEqual(s.used, 82, 'used must be $82');
assert.ok(Math.abs(s.remaining - (-1.23)) < 0.01, 'remaining must be -$1.23, got ' + s.remaining);
assert.strictEqual(s.status, 'Due', 'status must be Due (v2.4.6 unification), got ' + s.status);
assert.ok(s.dueBdt > 0, 'dueBdt must be > 0, got ' + s.dueBdt);
// A settled (non-running) tx over-spent -> plain 'Due'.
const db243b = JSON.parse(JSON.stringify(db243));
db243b.tx[0].status = 'Completed';
assert.strictEqual(C.customerSummary(db243b, db243b.customers[0]).status, 'Due');

/* ---------- T3: setTotalSpend validation has no upper cap ---------- */
const m = appSrc.match(/if \(!isFinite\(used\) \|\| used < 0[^)]*\) \{ toast\(t\('tx\.invalidTotalSpend'\)/);
assert.ok(m, 'setTotalSpend onSave must validate with isFinite + used < 0 only');
assert.ok(!m[0].includes('k.dollars'), 'setTotalSpend validation must NOT mention k.dollars (cap removed): ' + m[0]);
// The old cap string must not appear anywhere in the validation.
assert.ok(!/used > k\.dollars \+ C\.EPS/.test(appSrc), 'old upper-cap expression must be gone from app.js');

/* ---------- T4: hint + error strings state the new rule ---------- */
assert.ok(I18n.STRINGS.en['tx.setTotalSpendHint'].includes('Due'), 'EN hint must mention Due');
assert.ok(I18n.STRINGS.bn['tx.setTotalSpendHint'].includes('ডিউ'), 'BN hint must mention ডিউ');
assert.ok(!I18n.STRINGS.en['tx.invalidTotalSpend'].includes('received'), 'EN error must not mention received dollars');
assert.ok(!I18n.STRINGS.bn['tx.invalidTotalSpend'].includes('প্রাপ্ত'), 'BN error must not mention প্রাপ্ত');
assert.ok(I18n.STRINGS.en['tx.invalidTotalSpend'].includes('0'), 'EN error must still mention 0');
assert.ok(I18n.STRINGS.bn['tx.invalidTotalSpend'].includes('০'), 'BN error must still mention ০');

/* ---------- S1: modern switch component ---------- */
assert.ok(cssSrc.includes('.switch'), 'styles.css must define .switch');
assert.ok(cssSrc.includes('.sw-track'), 'styles.css must define .sw-track');
assert.ok(cssSrc.includes('.sw-knob'), 'styles.css must define .sw-knob');
assert.ok(cssSrc.includes('.switch.on .sw-knob'), 'ON state must slide the knob (transform)');
assert.ok(cssSrc.includes('.switch.on .sw-track'), 'ON state must recolour the track');
assert.ok(cssSrc.includes('min-height:44px'), 'switch must have a 44px tap target');
assert.ok(/function switchHtml\(on, id, act, disabled\)/.test(appSrc), 'app.js must define switchHtml(on, id, act, disabled) (v2.4.6: disabled flag)');
assert.ok(/function setSwitchState\(btn, on\)/.test(appSrc), 'app.js must define setSwitchState(btn, on)');
assert.ok(appSrc.includes("switchHtml(driveAutoEnabled(), 'driveAutoBtn', 'driveAutoToggle', !driveToken())"), 'Drive auto-backup must render via switchHtml (disabled when not linked)');
assert.ok(appSrc.includes("switchHtml(bridgeAutoRefreshEnabled() && !!driveToken(), 'bridgeAutoBtn', 'bridgeAutoToggle', !driveToken())"), 'Bridge auto-refresh must render via switchHtml (OFF + disabled when not linked)');
assert.ok(appSrc.includes("setSwitchState(b, bridgeAutoRefreshEnabled() && !!driveToken()); b.disabled = !driveToken();"), 'refreshBridgeLines must update the switch state + disabled flag (v2.4.6)');
assert.ok(!/driveAutoBtn.*'ON' : 'OFF'/.test(appSrc), 'no plain ON/OFF text button may remain for driveAutoBtn');
assert.ok(!/bridgeAutoBtn.*'ON' : 'OFF'/.test(appSrc), 'no plain ON/OFF text button may remain for bridgeAutoBtn');
assert.strictEqual(I18n.STRINGS.en['switch.on'], 'ON');
assert.strictEqual(I18n.STRINGS.en['switch.off'], 'OFF');
assert.strictEqual(I18n.STRINGS.bn['switch.on'], 'চালু');
assert.strictEqual(I18n.STRINGS.bn['switch.off'], 'বন্ধ');

/* ---------- V1: version stamps ---------- */
assert.strictEqual(pkg.version, '2.7.5', 'package.json version must be 2.7.4');
assert.ok(/versionCode 41/.test(gradle), 'build.gradle versionCode must be 40');
assert.ok(/versionName "2.7.5-phase2-gate3prep-pending-D8"/.test(gradle), 'build.gradle versionName must be 2.7.5-phase2-gate3prep-pending-D8');
assert.ok(/const APP_VERSION = '2.7.5'/.test(updaterSrc), 'drive-updater APP_VERSION must be 2.7.4');
assert.ok(/const APP_VERSION_CODE = 41/.test(updaterSrc), 'drive-updater APP_VERSION_CODE must be 40');

console.log('total-spend-243: all checks passed (T1-T4, S1, V1)');
