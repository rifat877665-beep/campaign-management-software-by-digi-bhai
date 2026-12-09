'use strict';
/* CM Software v2.7.1 — review-fixes test (user corrections, 10 Dec 2026
   ~04:21 + refinement ~04:28 + scenario ~04:31). Two fixes only:
   (1) Carry Forward flow CORRECTION — no button next to Total Spend
   (only View -> Edit -> status), old campaign keeps its ORIGINAL
   numbers while held, finalization ONLY when a new campaign actually
   USES the carry-forward fund (regular-funded new campaigns leave
   the held fund untouched; multiple held credits -> pick which one);
   (2) Alarm dialog "Will ring at" preview contrast — white text on
   a white background is unreadable; the preview now uses the Save
   button's gradient background with white text.
   Checks 1–3 are pure-logic (core.js) + bridge-level (the real
   bridge executors, not just source text). Check 4 is a CSS source
   check; the real readability proof is the smoke-test screenshots
   (PC 1280px + phone 360px/320px, date + relative mode, EN + BN). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/core.js');
const SpendImport = require('../src/spend-import.js');
const Bridge = require('../src/bridge-commands.js');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const coreSrc = fs.readFileSync(path.join(SRC, 'core.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const bridgeSrc = fs.readFileSync(path.join(SRC, 'bridge-commands.js'), 'utf8');

let passed = 0;
const pending = [];
function check(name, fn) {
  const r = fn();
  if (r && typeof r.then === 'function') return r.then(() => { passed++; console.log('PASS ' + name); });
  passed++;
  console.log('PASS ' + name);
}
function chk(name, fn) { pending.push(check(name, fn)); }
function approx(a, b, msg) { assert.ok(Math.abs(a - b) < 0.005, (msg || '') + ' expected ' + b + ', got ' + a); }

function mkDb() {
  const db = C.defaultDb();
  db.settings.baseRate = 136.5;
  db.settings.marginPct = 23;
  return db;
}
function bridgeDeps(db) {
  return {
    Core: C, SpendImport,
    resolveSpendCustomer: (d, args) => Bridge.resolveSpendCustomerByPage(d, args, { SpendImport }),
    nowISO: '2026-12-10T04:30:00.000Z'
  };
}
function exec(db, kind, args, id) {
  return Bridge.executeCommand(db, { id: id || ('t-' + Math.random().toString(36).slice(2, 8)), kind, args, requestedAt: '2026-12-10T04:30:00.000Z', requestedBy: 'test' }, bridgeDeps(db));
}
/* Israt's real campaign (user's example): Paid ৳5,000, Received
   $28.21, Used $16.12, Remaining $12.09, rate 136.50, margin 23%. */
function seedIsrat(db) {
  db.customers.push({ id: 'c-israt', code: 'CUST-ISRAT', name: 'Israt Jahan', page: 'Israt Investment Property', phone: '01700000000' });
  db.tx.push({ id: 'tx-israt', date: '2026-12-09', customerId: 'c-israt', page: 'Israt Investment Property', paid: 5000, rate: 136.5, marginPct: 23, used: 16.12, status: 'Running', note: '' });
  return db.tx[0];
}

chk('271-1: NO Carry Forward button on the card/table/detail — Carry Forward is ONLY in the Edit status flow', () => {
  assert.ok(!appSrc.includes('data-act="carryFwd"'), 'no carryFwd action anywhere (card, table, detail)');
  assert.ok(!appSrc.includes('function carryForwardTx('), 'no carryForwardTx dialog function');
  assert.ok(!appSrc.includes("t('cf.button')"), 'no cf.button string in the UI');
  assert.ok(appSrc.includes("['Running', 'Completed', 'Pending', 'Due', 'Carry Forward']"), 'the Edit status dropdown offers Carry Forward');
  assert.ok(appSrc.includes("tx.status !== 'Completed' && tx.status !== 'Carry Forward'"), 'spend buttons are hidden for Carry Forward campaigns');
  // The card/table/detail rows still show View + Add Spend + Set Total Spend — nothing was removed but the CF button.
  assert.ok(appSrc.includes('data-act="viewTx"'), 'View button still present');
  assert.ok(appSrc.includes('data-act="addUse"'), 'Add Spend still present');
  assert.ok(appSrc.includes('data-act="setTotalSpend"'), 'Set Total Spend still present');
});

chk('271-2: after Carry Forward (bridge update_transaction), the old campaign keeps its ORIGINAL numbers — Israt fixture', () => {
  const db = mkDb();
  const tx = seedIsrat(db);
  const out = exec(db, 'update_transaction', { id: 'tx-israt', status: 'Carry Forward' });
  assert.strictEqual(out.result.status, 'Carry Forward', 'status flipped via bridge');
  approx(out.result.dollars, 28.21, 'bridge result: Received $28.21');
  approx(out.result.used, 16.12, 'bridge result: Used $16.12');
  approx(out.result.remainingUsd, 12.09, 'bridge result: Remaining $12.09 (NOT $0)');
  approx(out.result.paid, 5000, 'bridge result: Paid ৳5,000');
  approx(out.result.carriedForwardUsd, 12.09, 'bridge result: $12.09 held for this campaign');
  approx(out.result.heldCreditUsd, 12.09, 'bridge result: customer held credit $12.09');
  const k = C.calcTx(tx, db.settings);
  approx(k.dollars, 28.21, 'Received UNCHANGED');
  approx(k.usedShown, 16.12, 'Used UNCHANGED');
  approx(k.remaining, 12.09, 'Remaining UNCHANGED');
  approx(k.paid, 5000, 'Paid UNCHANGED');
  approx(k.additionalProfit, 0, 'no profit created');
  const c = db.customers[0];
  approx(C.heldCredit(c), 12.09, 'held under the customer');
  // A $0 leftover cannot be carried via the bridge either.
  db.tx.push({ id: 'tx-spent', date: '2026-12-09', customerId: 'c-israt', page: 'P', paid: 5000, rate: 136.5, marginPct: 23, used: 28.21, status: 'Running', note: '' });
  let err = null;
  try { exec(db, 'update_transaction', { id: 'tx-spent', status: 'Carry Forward' }); } catch (e) { err = e; }
  assert.ok(err && /no leftover/i.test(err.message || ''), 'bridge rejects a $0 carry (got: ' + (err && err.message) + ')');
});

chk('271-3: bridge add_transaction with depositType carry finalizes the old campaign (BDT split) — and regular does NOT touch the held fund', () => {
  const db = mkDb();
  const tx = seedIsrat(db);
  exec(db, 'update_transaction', { id: 'tx-israt', status: 'Carry Forward' });
  // (a) A REGULAR new campaign via the bridge leaves everything untouched.
  const reg = exec(db, 'add_transaction', { customer: 'Israt Investment Property', paid: 5000, rate: 136.5, date: '2026-12-10', note: 'fresh' });
  assert.strictEqual(reg.result.status, 'Active', 'regular campaign is Running (calcTx display status Active)');
  approx(reg.result.dollars, 28.21, 'regular campaign has its own fresh $28.21');
  assert.strictEqual(tx.status, 'Carry Forward', 'old campaign STAYS Carry Forward after a regular-funded campaign');
  approx(C.heldCredit(db.customers[0]), 12.09, 'held credit STILL available');
  // (b) A CARRY-FORWARD new campaign via the bridge finalizes the old one.
  const car = exec(db, 'add_transaction', { customer: 'Israt Investment Property', depositType: 'carry', date: '2026-12-10', note: 'carry' });
  assert.strictEqual(car.result.depositType, 'carry', 'result records the deposit type');
  approx(car.result.dollars, 12.09, 'new campaign Received $12.09');
  approx(car.result.paid, 2143, 'new campaign Paid = BDT of $12.09');
  approx(car.result.remainingUsd, 12.09, 'new campaign Remaining $12.09');
  assert.strictEqual(car.result.carriedFrom.length, 1, 'one source recorded');
  assert.strictEqual(car.result.carriedFrom[0].sourceTxId, 'tx-israt', 'source is the old campaign');
  assert.deepStrictEqual(car.result.finalizedSourceIds, ['tx-israt'], 'the old campaign was finalized');
  assert.strictEqual(tx.status, 'Completed', 'old campaign is now Completed');
  const ko = C.calcTx(tx, db.settings);
  approx(ko.dollars, 16.12, 'old Received = Used = $16.12 (100%)');
  approx(ko.usedShown, 16.12, 'old Used $16.12');
  approx(ko.remaining, 0, 'old Remaining $0');
  approx(ko.paid, 2858, 'old Paid = BDT of $16.12 used');
  assert.ok(Math.abs(ko.paid + car.result.paid - 5000) <= 2, 'original ৳5,000 split, total preserved (got ৳' + (ko.paid + car.result.paid) + ')');
  approx(C.heldCredit(db.customers[0]), 0, 'held credit is used up');
  assert.strictEqual(C.profitSummary(db).total, 0, 'no profit anywhere');
  // (c) depositType carry with paid/rate is rejected (the BDT comes from the source).
  let err = null;
  try { exec(db, 'add_transaction', { customer: 'Israt Investment Property', depositType: 'carry', paid: 100, rate: 100 }); } catch (e) { err = e; }
  assert.ok(err, 'carry + paid/rate is rejected');
  // (d) depositType carry with several held credits and no sourceTxId is rejected (the choice must be explicit).
  const db2 = mkDb();
  db2.customers.push({ id: 'c1', code: 'C1', name: 'A', page: 'P1', phone: '' });
  db2.tx.push({ id: 'tx-a', date: '2026-12-09', customerId: 'c1', page: 'P1', paid: 5000, rate: 136.5, marginPct: 23, used: 16.12, status: 'Running', note: '' });
  db2.tx.push({ id: 'tx-b', date: '2026-12-09', customerId: 'c1', page: 'P1', paid: 10000, rate: 136.5, marginPct: 23, used: 13.25, status: 'Running', note: '' });
  exec(db2, 'update_transaction', { id: 'tx-a', status: 'Carry Forward' });
  exec(db2, 'update_transaction', { id: 'tx-b', status: 'Carry Forward' });
  approx(C.heldCredit(db2.customers[0]), 55.25, 'two held credits');
  let err2 = null;
  try { exec(db2, 'add_transaction', { customer: 'P1', depositType: 'carry' }); } catch (e) { err2 = e; }
  assert.ok(err2 && /sourceTxId/i.test(err2.message || ''), 'several held credits without sourceTxId is rejected (got: ' + (err2 && err2.message) + ')');
  const pick = exec(db2, 'add_transaction', { customer: 'P1', depositType: 'carry', sourceTxId: 'tx-a' });
  approx(pick.result.dollars, 12.09, 'picking tx-a uses only its $12.09');
  assert.strictEqual(db2.tx.find(t => t.id === 'tx-a').status, 'Completed', 'only tx-a finalized');
  assert.strictEqual(db2.tx.find(t => t.id === 'tx-b').status, 'Carry Forward', 'tx-b stays Carry Forward');
  approx(C.heldCredit(db2.customers[0]), 43.16, 'the other credit stays held');
});

chk('271-4: alarm preview contrast — the preview is NOT white-on-white any more (gradient background + white text)', () => {
  const m = cssSrc.match(/\.alarm-preview\{([^}]*)\}/);
  assert.ok(m, '.alarm-preview rule exists');
  const rule = m[1];
  assert.ok(/background\s*:\s*var\(--grad\)/.test(rule), 'preview background is the Save button gradient (got: ' + rule + ')');
  assert.ok(/color\s*:\s*#fff/.test(rule), 'preview text is white');
  assert.ok(!/--card2/.test(rule), 'no --card2 fallback (it was never defined — the white-on-white cause)');
  assert.ok(!/#f7f8fc/.test(rule), 'no near-white fallback background');
  // The gradient itself is defined and is a saturated blue->purple gradient (not white).
  const g = cssSrc.match(/--grad\s*:\s*linear-gradient\([^;]*\)/);
  assert.ok(g, '--grad is defined');
  assert.ok(!/#fff/i.test(g[0]), '--grad contains no white');
  assert.ok(/#00C6FF/i.test(g[0]) && /#7A00FF/i.test(g[0]), '--grad is the blue->purple gradient');
  // The custom-note input uses theme-aware colours (it was fine — assert it stays that way).
  const inp = cssSrc.match(/\.alarm-notes input\{([^}]*)\}/);
  assert.ok(inp, '.alarm-notes input rule exists');
  assert.ok(/background\s*:\s*var\(--card/.test(inp[1]), 'note input background is theme-aware');
  assert.ok(/color\s*:\s*var\(--ink/.test(inp[1]), 'note input text is theme-aware');
  // The Save button uses the same gradient + white text (the preview now matches it).
  const pri = cssSrc.match(/\.btn\.pri\{([^}]*)\}/);
  assert.ok(pri && /background\s*:\s*var\(--grad\)/.test(pri[1]) && /color\s*:\s*#fff/.test(pri[1]), '.btn.pri is gradient + white text');
});

chk('271-5: the corrected model is wired in core.js — apply takes no amount, consume is by source, finalize returns the tx records', () => {
  assert.ok(coreSrc.includes('function applyCarryForward(db, tx)'), 'applyCarryForward takes no amount');
  assert.ok(coreSrc.includes('function consumeHeldEntry(db, customer, sourceTxId)'), 'consumeHeldEntry is by source');
  assert.ok(coreSrc.includes('function carryForwardSplit(db, customer, sourceTxId)'), 'carryForwardSplit takes an optional source');
  assert.ok(coreSrc.includes('function finalizeCarriedSources(db, sources)'), 'finalizeCarriedSources exists');
  assert.ok(!coreSrc.includes('consumeHeldCredit'), 'no amount-based consumeHeldCredit left in core.js');
  assert.ok(!bridgeSrc.includes('consumeHeldCredit'), 'no amount-based consume in the bridge either');
  assert.ok(!appSrc.includes('consumeHeldCredit'), 'no amount-based consume in the UI either');
  // The spec records the correction (workspace file, outside the repo — checked only when present).
  const specPath = path.join(process.env.HOME || '', 'workspace', 'goals', 'campaign-management-software-by-digi-bhai', 'hidden_files', 'carry-forward-spec.md');
  if (fs.existsSync(specPath)) {
    const spec = fs.readFileSync(specPath, 'utf8');
    assert.ok(spec.includes('## CORRECTION'), 'spec has a CORRECTION section');
    assert.ok(spec.includes('ONLY when a new campaign actually USES the held fund'), 'spec records the refinement trigger');
    assert.ok(spec.includes('NEVER auto-consume'), 'spec records the never-auto-consume rule');
  }
});

Promise.all(pending).then(() => console.log(`review-fixes-271 tests passed (${passed} checks)`));
