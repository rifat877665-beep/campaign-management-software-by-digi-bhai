'use strict';
/* v2.7.5 regression tests — user reports 11 Dec 2026 evening:
   1. Auto-scroll: background sync/bridge/realtime must NOT re-render
      when data did not change, must not render behind an open modal,
      and render() must preserve inner scrollers (.tablewrap etc.).
   2. handleRemoteRows includes fundCredit (realtime echo used to throw).
   3. Bridge delete 404 = already deleted (other device), not failure.
   4. Modal save: only the CHECKED radio value is collected
      (Debit save used to become Credit — last radio always won).
   5. Fund tabs + premium segmented Debit/Credit selector markup/CSS.
   6. Built-in receipt seal = user-supplied Sil.png (signature + seal
      together, 400x178), byte-identical copy in src/assets.
   7. Fund maths unchanged: remaining = loaded - used - credit. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(REPO, 'src/app.js'), 'utf8');
const css = fs.readFileSync(path.join(REPO, 'src/styles.css'), 'utf8');
const Core = require('../src/core.js');
const Bridge = require('../src/bridge-commands.js');
const SpendImport = require('../src/spend-import.js');
let passed = 0;
function check(name, fn) { fn(); passed++; console.log('PASS ' + name); }
function fnBody(src, sig) {
  const i = src.indexOf(sig); assert.ok(i >= 0, sig + ' not found');
  let depth = 0; const j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}') { depth--; if (depth === 0) return src.slice(i, k + 1); }
  }
  throw new Error('unbalanced ' + sig);
}

check('275.1 doSync renders only when fingerprint changed, via backgroundRender', () => {
  const b = fnBody(appSrc, 'async function doSync');
  assert.ok(b.includes('const beforeFp = C.dbFingerprint(db)'));
  assert.ok(b.includes('if (C.dbFingerprint(db) !== beforeFp) backgroundRender()'));
  assert.ok(!/\n\s+render\(\);/.test(b), 'no unconditional render in doSync');
});
check('275.2 handleRemoteRows has fundCredit + fingerprint guard', () => {
  const b = fnBody(appSrc, 'async function handleRemoteRows');
  assert.ok(b.includes('fundCredit: []'));
  assert.ok(b.includes('if (C.dbFingerprint(db) === beforeFp) { updateSyncPill(); return; }'), 'v2.8.1: echo still refreshes the pill (Bug 1)');
  assert.ok(b.includes('backgroundRender()'));
});
check('275.3 backgroundRender defers behind modal; closeModal flushes', () => {
  assert.ok(fnBody(appSrc, 'function backgroundRender').includes('pendingBackgroundRender = true'));
  assert.ok(fnBody(appSrc, 'function closeModal').includes('pendingBackgroundRender'));
});
check('275.4 render preserves inner scrollers', () => {
  const b = fnBody(appSrc, 'function render()');
  assert.ok(b.includes("'.tablewrap,.list-scroll,.recent-scroll'"));
  assert.ok(b.includes('restoreScroll'));
});
check('275.5 bridge cycle renders only on real change; delete 404 is ok', () => {
  assert.ok(appSrc.includes('C.dbFingerprint(db) !== cycleBeforeFp) backgroundRender()'));
  const b = fnBody(appSrc, 'async function consumeBridgeCommand');
  assert.ok(b.includes('404') && b.includes('return true'));
});
check('275.6 modal save skips unchecked radios', () => {
  assert.ok(appSrc.includes("if (el.type === 'radio' && !el.checked) return;"));
});
check('275.7 fund tabs + segmented selector markup and CSS', () => {
  assert.ok(appSrc.includes('class="fund-tabs"'));
  assert.ok(appSrc.includes('class="seg"'));
  assert.ok(appSrc.includes('name="txnKind"'));
  assert.ok(css.includes('.fund-tab.on') && css.includes('.seg-opt input:checked + .seg-face'));
});
check('275.8 built-in seal is Sil.png (400x178 PNG)', () => {
  const buf = fs.readFileSync(path.join(REPO, 'src/assets/receipt-seal.png'));
  assert.strictEqual(buf.readUInt32BE(16), 400);
  assert.strictEqual(buf.readUInt32BE(20), 178);
});
check('275.9 fund maths unchanged with credit', () => {
  const db = Core.ensure({ customers: [], tx: [], fund: [{ id: 'f1', date: '2026-12-01', source: 'Bkash', rate: 136, usd: 100, note: '' }],
    fundCredit: [{ id: 'c1', date: '2026-12-11', amountUsd: 9.5, purpose: 'fees', note: '' }], dollarPurchases: [], settings: {} });
  const f = Core.fundSummary(db);
  assert.strictEqual(f.loaded, 100); assert.strictEqual(f.credit, 9.5);
  assert.ok(Math.abs(f.remaining - (100 - f.used - 9.5)) < 0.001);
});
check('275.10 bridge add_fund_credit executes (mechanism healthy)', () => {
  const db = Core.ensure({ customers: [], tx: [], fund: [], fundCredit: [], dollarPurchases: [], settings: {} });
  const out = Bridge.executeCommand(db,
    { id: 'mumax-test-275', kind: 'add_fund_credit', args: { amountUsd: 2, purpose: 'কার্ড কেনার ফি', date: '2026-12-11' } },
    { Core, SpendImport, resolveSpendCustomer: () => null, nowISO: new Date().toISOString() });
  assert.ok(out.changed);
  assert.strictEqual(db.fundCredit.length, 1);
  assert.strictEqual(Core.fundSummary(db).credit, 2);
});
check('275.11 version 2.8.2 / code 44', () => {
  assert.ok(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8').includes('"version": "2.8.10"'));
  assert.ok(fs.readFileSync(path.join(REPO, 'src/drive-updater.js'), 'utf8').includes('APP_VERSION_CODE = 52'));
  assert.ok(fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8').includes('versionCode 52'));
});


check('275.12 dashboard uses fundNeedExtra (same Need/Extra as Fund screen)', () => {
  const dash = fnBody(appSrc, 'function viewDashboard');
  assert.ok(dash.includes('C.fundNeedExtra(db)'), 'dashboard wires fundNeedExtra');
  assert.ok(!dash.includes('f.loaded - all.dollars'), 'old loaded-vs-promised formula gone');
  // fundNeedExtra itself unchanged/correct with credit present:
  const db2 = Core.ensure({ customers: [{ id: 'c1', name: 'A' }],
    tx: [{ id: 't1', customerId: 'c1', paid: 5000, rate: 136.5, marginPct: 23, status: 'Running', used: 10, date: '2026-12-01' }],
    fund: [{ id: 'f1', date: '2026-12-01', source: 'Bkash', rate: 136, usd: 20, note: '' }],
    fundCredit: [{ id: 'cr1', date: '2026-12-11', amountUsd: 4.91, purpose: 'fees', note: '' }],
    dollarPurchases: [], settings: {} });
  const ne = Core.fundNeedExtra(db2);
  const f2 = Core.fundSummary(db2);
  assert.ok(Math.abs(ne.need - Math.max(0, ne.customerRemaining - f2.remaining)) < 0.001);
  assert.ok(ne.need > 0, 'credit expense increases need');
});
console.log('review-fixes-275: ' + passed + ' PASS');
