'use strict';
/* CM Software v2.7.0 — Carry Forward (spec sections 3–8 + 10).
   Pure-logic tests against src/core.js + source checks for the UI /
   bridge wiring. Amounts here are ARBITRARY (the $2/$30/$80 in the
   design discussion were metaphors) — every flow is exercised with
   several different amounts, never the discussion figures alone.
   - 5th status 'Carry Forward': done (sorts with Completed at the
     bottom), no spend, Used = actual Meta spend, Remaining $0.
   - apply: full / partial carry (remainder -> Additional Profit).
   - held credit: per-customer only, FIFO consume, partial apply
     leaves the rest held, recursion (carry -> use -> complete ->
     profit; carry -> use -> carry again).
   - profit exclusion: carried dollars are NEVER Additional Profit;
     profit credit on fund load excludes carried amounts; fund
     untouched (fundSummary only counts tx.used).
   - backward compat: old records without carry fields -> $0 held.
   - existing maths pinned: calcTx / profitSummary / fundSummary /
     customerSummary outputs for pre-v2.7.0 fixtures are unchanged. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/core.js');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const coreSrc = fs.readFileSync(path.join(SRC, 'core.js'), 'utf8');
const i18nSrc = fs.readFileSync(path.join(SRC, 'i18n.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const bridgeSrc = fs.readFileSync(path.join(SRC, 'bridge-commands.js'), 'utf8');
const reportSrc = fs.readFileSync(path.join(SRC, 'report.js'), 'utf8');
const I18n = require('../src/i18n.js');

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

/* Settings: baseRate 136.5, margin 23% -> customer rate 177.2727.
   paid ৳10000 -> net ৳7700 -> $56.41 at rate 136.5. */
function mkDb() {
  const db = C.defaultDb();
  db.settings.baseRate = 136.5;
  db.settings.marginPct = 23;
  return db;
}
function mkCust(db, id, name) {
  const c = { id, code: 'CUST-' + id, name: name || ('Customer ' + id), page: 'Page ' + id, phone: '01700000000' };
  db.customers.push(c);
  return c;
}
/* Regular campaign: paid ৳X at the customer rate. dollars = paid*0.77/136.5. */
function mkTx(db, custId, paid, used, status, extra) {
  const tx = { id: 'tx-' + Math.random().toString(36).slice(2, 8), date: '2026-12-09', customerId: custId, page: 'Page', paid, rate: 136.5, marginPct: 23, used: used || 0, status: status || 'Running', note: '', ...(extra || {}) };
  db.tx.push(tx);
  return tx;
}

chk('status: Carry Forward tx sorts at the bottom with Completed (Due -> Pending -> Running -> done)', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const done = mkTx(db, 'c1', 10000, 10, 'Completed');
  const cf = mkTx(db, 'c1', 10000, 10, 'Carry Forward', { carriedOut: 20 });
  const run = mkTx(db, 'c1', 10000, 10, 'Running');
  const pen = mkTx(db, 'c1', 10000, 10, 'Pending');
  const due = mkTx(db, 'c1', 10000, 100, 'Running'); // overspent -> Due
  const sorted = C.sortTxByStatus(db.tx);
  assert.strictEqual(sorted[0].id, due.id, 'Due first');
  assert.strictEqual(sorted[1].id, pen.id, 'Pending second');
  assert.strictEqual(sorted[2].id, run.id, 'Running third');
  assert.deepStrictEqual(sorted.slice(3).map(t => t.id).sort(), [done.id, cf.id].sort(), 'Completed + Carry Forward last');
  assert.strictEqual(C.txStatusRank(cf), 3, 'Carry Forward rank 3');
  assert.strictEqual(C.calcTx(cf, db.settings).status, 'Carry Forward', 'calcTx keeps the Carry Forward status');
});

chk('carry forward maths: full carry — Used = actual spend, Remaining $0, profit $0', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  // $56.41 received, $13.25 spent -> leftover $43.16 (arbitrary amounts)
  const tx = mkTx(db, 'c1', 10000, 13.25, 'Running');
  const k0 = C.calcTx(tx, db.settings);
  approx(k0.dollars, 56.41, 'received');
  approx(k0.remaining, 43.16, 'leftover before carry');
  const r = C.applyCarryForward(db, tx, 43.16);
  assert.strictEqual(r.ok, true, 'apply ok');
  approx(r.carried, 43.16, 'carried full leftover');
  approx(r.remainderProfit, 0, 'no remainder -> no profit');
  assert.strictEqual(tx.status, 'Carry Forward', 'status flipped');
  const k = C.calcTx(tx, db.settings);
  approx(k.usedShown, 13.25, 'Used = actual Meta spend');
  approx(k.remaining, 0, 'Remaining $0');
  approx(k.additionalProfit, 0, 'carried dollars are NEVER Additional Profit');
  approx(C.heldCredit(c), 43.16, 'held under the customer');
  assert.strictEqual(C.profitSummary(db).total, 0, 'profit summary excludes carried amounts');
  assert.strictEqual(C.profitSummary(db).count, 0, 'no profit entries');
});

chk('partial carry: remainder (leftover - carried) becomes Additional Profit, exactly as if Completed', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const tx = mkTx(db, 'c1', 10000, 13.25, 'Running'); // leftover $43.16
  const r = C.applyCarryForward(db, tx, 30); // carry $30 of $43.16
  assert.strictEqual(r.ok, true);
  approx(r.carried, 30, 'carried part');
  approx(r.remainderProfit, 13.16, 'remainder -> profit');
  const k = C.calcTx(tx, db.settings);
  approx(k.additionalProfit, 13.16, 'calcTx additionalProfit = remainder');
  approx(C.profitSummary(db).total, 13.16, 'profit summary counts ONLY the remainder');
  assert.strictEqual(C.profitSummary(db).entries.length, 1, 'one profit entry');
  assert.strictEqual(C.profitSummary(db).entries[0].txId, tx.id, 'profit entry is this tx');
  approx(C.heldCredit(c), 30, 'held = carried part only');
  // A Completed tx with the same leftover gives the same profit (parity check)
  const db2 = mkDb();
  mkCust(db2, 'c1');
  const tx2 = mkTx(db2, 'c1', 10000, 13.25, 'Completed');
  approx(C.calcTx(tx2, db2.settings).additionalProfit, 43.16, 'Completed leftover is all profit');
});

chk('held credit is scoped to ONE customer only (never leaks to another customer)', () => {
  const db = mkDb();
  const a = mkCust(db, 'a', 'Ayesha');
  const b = mkCust(db, 'b', 'Bilal');
  const tx = mkTx(db, 'a', 10000, 13.25, 'Running');
  C.applyCarryForward(db, tx, 43.16);
  approx(C.heldCredit(a), 43.16, 'owner holds it');
  approx(C.heldCredit(b), 0, 'other customer holds $0');
  approx(C.heldCredit({}), 0, 'customer without the field holds $0');
  approx(C.heldCredit(null), 0, 'null customer holds $0');
  const entry = C.heldEntries(a)[0];
  assert.strictEqual(entry.sourceTxId, tx.id, 'entry records the source tx id');
  assert.strictEqual(entry.sourceName, 'Ayesha', 'entry records the source campaign name');
  assert.ok(entry.date, 'entry records the date');
});

chk('new campaign from held credit: Received = held amount, NO margin / NO rate re-applied', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const old = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, old, 43.16);
  const use = C.consumeHeldCredit(db, c, 43.16);
  assert.strictEqual(use.ok, true, 'consume ok');
  approx(use.applied, 43.16, 'applied full held balance');
  assert.strictEqual(use.sources.length, 1, 'one source');
  assert.strictEqual(use.sources[0].sourceTxId, old.id, 'source is the old campaign');
  approx(use.remainingHeld, 0, 'nothing left held');
  const nt = { id: 'tx-new', date: '2026-12-10', customerId: 'c1', page: 'Page', paid: 0, rate: 0, marginPct: 0, used: 0, status: 'Running', note: '', carriedIn: use.applied, carriedFrom: use.sources };
  db.tx.push(nt);
  const k = C.calcTx(nt, db.settings);
  approx(k.dollars, 43.16, 'new campaign Received = held amount');
  approx(k.marginCost, 0, 'NO margin re-applied');
  approx(k.paid, 0, 'no fresh payment');
  approx(k.remaining, 43.16, 'all of it still to spend');
  approx(C.profitSummary(db).total, 0, 'still no profit');
});

chk('partial apply: she may apply part of the held balance and leave the rest held', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const old = mkTx(db, 'c1', 20000, 5, 'Running'); // $112.82 received, $5 spent -> $107.82 held
  C.applyCarryForward(db, old, 107.82);
  const use = C.consumeHeldCredit(db, c, 40);
  assert.strictEqual(use.ok, true);
  approx(use.applied, 40, 'applied part');
  approx(use.remainingHeld, 67.82, 'rest stays held');
  approx(C.heldCredit(c), 67.82, 'held balance reduced, not cleared');
  assert.strictEqual(C.consumeHeldCredit(db, c, 100).ok, false, 'cannot apply more than held');
  assert.strictEqual(C.consumeHeldCredit(db, c, 0).ok, false, 'cannot apply $0');
  assert.strictEqual(C.consumeHeldCredit(db, c, -5).ok, false, 'cannot apply a negative amount');
});

chk('recursion A: carry -> use -> complete -> profit (leftover of a carry-funded campaign becomes profit)', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const old = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, old, 43.16);
  const use = C.consumeHeldCredit(db, c, 43.16);
  const nt = { id: 'tx-n2', date: '2026-12-10', customerId: 'c1', page: 'Page', paid: 0, rate: 0, marginPct: 0, used: 41.16, status: 'Running', note: '', carriedIn: use.applied, carriedFrom: use.sources };
  db.tx.push(nt);
  approx(C.calcTx(nt, db.settings).remaining, 2, 'leftover $2 on the carry-funded campaign');
  nt.status = 'Completed';
  const k = C.calcTx(nt, db.settings);
  approx(k.additionalProfit, 2, 'completing it turns the $2 leftover into profit');
  approx(k.usedShown, 43.16, 'Completed shows Used = full received');
  approx(C.profitSummary(db).total, 2, 'profit total is exactly that $2');
  approx(C.heldCredit(c), 0, 'nothing held any more');
});

chk('recursion B: carry -> use -> carry again (any amount, any rounds; trail complete both ways)', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const t1 = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, t1, 43.16);
  const u1 = C.consumeHeldCredit(db, c, 43.16);
  const t2 = { id: 'tx-n2', date: '2026-12-10', customerId: 'c1', page: 'Page', paid: 0, rate: 0, marginPct: 0, used: 20, status: 'Running', note: '', carriedIn: u1.applied, carriedFrom: u1.sources };
  db.tx.push(t2);
  const r2 = C.applyCarryForward(db, t2, 23.16); // leftover $23.16 carried again
  assert.strictEqual(r2.ok, true);
  approx(C.heldCredit(c), 23.16, 'held again under the same customer');
  assert.strictEqual(C.heldEntries(c)[0].sourceTxId, 'tx-n2', 'held entry now points at the second campaign');
  assert.strictEqual(C.heldEntries(c)[0].sourceName, 'Customer c1', 'source name recorded');
  const u2 = C.consumeHeldCredit(db, c, 23.16);
  const t3 = { id: 'tx-n3', date: '2026-12-11', customerId: 'c1', page: 'Page', paid: 0, rate: 0, marginPct: 0, used: 23.16, status: 'Running', note: '', carriedIn: u2.applied, carriedFrom: u2.sources };
  db.tx.push(t3);
  approx(C.calcTx(t3, db.settings).remaining, 0, 'third round fully spent');
  approx(C.profitSummary(db).total, 0, 'no profit anywhere in the chain');
  assert.strictEqual(t2.carriedFrom[0].sourceTxId, t1.id, 'second campaign records where it came from');
  assert.strictEqual(t3.carriedFrom[0].sourceTxId, t2.id, 'third campaign records where it came from');
  assert.strictEqual(t1.carriedOut, 43.16, 'first campaign records where it went');
  assert.strictEqual(t2.carriedOut, 23.16, 'second campaign records where it went');
});

chk('profit credit on fund load EXCLUDES carried amounts (no double count)', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const tx = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, tx, 43.16);
  const pc = C.profitCreditSummary(db);
  assert.strictEqual(pc.total, 0, 'profit total $0 — carried is not profit');
  assert.strictEqual(pc.outstanding, 0, 'no outstanding credit from carried dollars');
  const sug = C.profitLoadSuggestion(db, 50);
  approx(sug.suggestedAdd, 50, 'fund-load suggestion is NOT reduced by carried dollars');
  approx(C.profitAppliedAmount(db, 50, 50), 0, 'no profit applied on the load');
  // A real Completed leftover still credits as before
  const tx2 = mkTx(db, 'c1', 5000, 20, 'Completed'); // $28.21 received, $20 used -> $8.21 profit
  approx(C.profitSummary(db).total, 8.21, 'only the Completed leftover counts');
  approx(C.profitCreditSummary(db).outstanding, 8.21, 'outstanding credit is the Completed leftover only');
  approx(C.profitLoadSuggestion(db, 50).suggestedAdd, 41.79, 'suggestion reduced by the real credit only');
});

chk('fund is UNTOUCHED by carry forward (fundSummary only counts real Meta spend)', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  db.fund.push({ id: 'f1', date: '2026-12-09', source: 'Bkash', rate: 136.5, usd: 100, note: '' });
  const tx = mkTx(db, 'c1', 10000, 13.25, 'Running');
  const before = C.fundSummary(db);
  C.applyCarryForward(db, tx, 43.16);
  const use = C.consumeHeldCredit(db, c, 43.16);
  db.tx.push({ id: 'tx-n2', date: '2026-12-10', customerId: 'c1', page: 'Page', paid: 0, rate: 0, marginPct: 0, used: 10, status: 'Running', note: '', carriedIn: use.applied, carriedFrom: use.sources });
  const after = C.fundSummary(db);
  assert.strictEqual(after.loaded, before.loaded, 'loaded unchanged');
  approx(after.used, before.used + 10, 'used grows only by the new real spend ($10)');
  approx(after.remaining, before.remaining - 10, 'remaining moves only by real spend');
});

chk('customer summary: Carry Forward customer sorts with Completed at the bottom; list shows $0 active amounts', () => {
  const db = mkDb();
  const done = mkCust(db, 'a', 'Done');
  const cf = mkCust(db, 'b', 'Carried');
  const act = mkCust(db, 'c', 'Active');
  mkTx(db, 'a', 10000, 13.25, 'Completed');
  const txB = mkTx(db, 'b', 10000, 13.25, 'Running');
  C.applyCarryForward(db, txB, 43.16);
  mkTx(db, 'c', 10000, 13.25, 'Running');
  const sB = C.customerSummary(db, cf);
  assert.strictEqual(sB.status, 'Carry Forward', 'all-carried customer status');
  approx(sB.remaining, 0, 'no remaining on a carried-forward customer');
  const activeB = C.customerActiveSummary(db, cf);
  approx(activeB.paid, 0, 'list Paid $0 like a Completed customer');
  approx(activeB.received, 0, 'list Received $0');
  approx(activeB.remaining, 0, 'list Remaining $0');
  const rows = C.sortCustRows([
    { c: act, s: C.customerActiveSummary(db, act) },
    { c: cf, s: C.customerActiveSummary(db, cf) },
    { c: done, s: C.customerActiveSummary(db, done) }
  ]);
  assert.strictEqual(rows[0].c.id, 'c', 'Active first');
  assert.deepStrictEqual(rows.slice(1).map(r => r.c.id).sort(), ['a', 'b'], 'Completed + Carry Forward at the bottom');
  assert.strictEqual(C.custStatusRank('Carry Forward'), 3, 'customer rank 3');
});

chk('guards: carry only from Running/Pending/Due with leftover > $0; never from Completed or Carry Forward', () => {
  const db = mkDb();
  mkCust(db, 'c1');
  const done = mkTx(db, 'c1', 10000, 13.25, 'Completed');
  assert.strictEqual(C.applyCarryForward(db, done, 10).ok, false, 'Completed cannot be carried');
  const cf = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, cf, 10);
  assert.strictEqual(C.applyCarryForward(db, cf, 5).ok, false, 'already Carry Forward cannot be carried again');
  const spent = mkTx(db, 'c1', 10000, 56.41, 'Running'); // fully spent, $0 left
  assert.strictEqual(C.applyCarryForward(db, spent, 1).ok, false, 'no leftover -> no carry');
  assert.strictEqual(C.applyCarryForward(db, spent, 0).ok, false, '$0 carry rejected');
  const tx = mkTx(db, 'c1', 10000, 13.25, 'Pending');
  assert.strictEqual(C.applyCarryForward(db, tx, 100).ok, false, 'cannot carry more than the leftover');
  assert.strictEqual(C.applyCarryForward(db, tx, -3).ok, false, 'negative carry rejected');
  const due = mkTx(db, 'c1', 10000, 100, 'Running'); // overspent -> Due, leftover negative
  assert.strictEqual(C.applyCarryForward(db, due, 5).ok, false, 'Due (overspent) has nothing to carry');
});

chk('void: flipping a Carry Forward campaign back to Running returns the still-held dollars', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const tx = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, tx, 43.16);
  approx(C.heldCredit(c), 43.16, 'held before flip');
  tx.status = 'Running';
  const back = C.voidCarryForward(db, tx);
  approx(back, 43.16, 'voided amount returned');
  approx(C.heldCredit(c), 0, 'held entry removed');
  assert.strictEqual(tx.carriedOut, undefined, 'carriedOut cleared');
  approx(C.calcTx(tx, db.settings).remaining, 43.16, 'leftover is back on the campaign');
  approx(C.profitSummary(db).total, 0, 'no profit created by the flip');
  // Partially consumed held credit: only the still-held rest is voided
  const tx2 = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, tx2, 43.16);
  C.consumeHeldCredit(db, c, 20);
  tx2.status = 'Running';
  approx(C.voidCarryForward(db, tx2), 23.16, 'only the unspent remainder is voided');
});

chk('backward compat: old customers/tx without carry fields -> $0 held, no error, maths unchanged', () => {
  const raw = { version: 1, settings: { baseRate: 136.5, marginPct: 23 }, customers: [{ id: 'old', code: 'CUST-001', name: 'Old', page: 'P', phone: '' }], tx: [{ id: 't-old', customerId: 'old', paid: 10000, rate: 136.5, marginPct: 23, used: 13.25, status: 'Running', date: '2026-12-01' }], fund: [], dollarPurchases: [] };
  const db = C.ensure(raw);
  assert.deepStrictEqual(db.customers[0].carriedForward, [], 'old customer gains an empty held list');
  approx(C.heldCredit(db.customers[0]), 0, '$0 held');
  const k = C.calcTx(db.tx[0], db.settings);
  approx(k.dollars, 56.41, 'old tx dollars unchanged');
  approx(k.remaining, 43.16, 'old tx remaining unchanged');
  assert.strictEqual(k.carriedIn, 0, 'no carried dollars on an old tx');
  assert.strictEqual(k.carriedOut, 0, 'no carried-out on an old tx');
});

chk('existing maths pinned: pre-v2.7.0 fixtures give identical results (proof core.js maths is unchanged)', () => {
  // Same fixtures as test/core.test.js + the v2.5.5 Complete model.
  const k = C.calcTx({ paid: 10000, rate: 136.5, marginPct: 23, used: 7.9 });
  assert.strictEqual(Math.round(k.marginCost), 2300, 'marginCost unchanged');
  assert.ok(Math.abs(k.dollars - 56.41025641) < 1e-6, 'dollars unchanged');
  assert.ok(Math.abs(k.remaining - 48.51025641) < 1e-6, 'remaining unchanged');
  assert.strictEqual(C.calcTx({ paid: 1000, rate: 100, marginPct: 20, used: 50 }).status, 'Due', 'Due derivation unchanged');
  const db = mkDb();
  mkCust(db, 'c1');
  const done = mkTx(db, 'c1', 10000, 28.21, 'Completed'); // $56.41 received, $28.21 used -> $28.20 profit
  const kd = C.calcTx(done, db.settings);
  approx(kd.usedShown, 56.41, 'Completed Used = full received (unchanged)');
  approx(kd.remaining, 0, 'Completed Remaining $0 (unchanged)');
  approx(kd.additionalProfit, 28.2, 'Completed leftover -> profit (unchanged)');
  approx(C.profitSummary(db).total, 28.2, 'profit summary (unchanged)');
  const f = C.fundSummary(db);
  approx(f.used, 28.21, 'fund used = real spend only (unchanged)');
});

chk('UI wiring (source): Carry Forward button, dialog, deposit choice, profile section, detail lines', () => {
  assert.ok(appSrc.includes("data-act=\"carryFwd\""), 'Carry Forward button action exists');
  assert.ok(appSrc.includes('function carryForwardTx('), 'carryForwardTx dialog function exists');
  assert.ok(appSrc.includes('C.applyCarryForward(db, tx,'), 'dialog applies via Core.applyCarryForward');
  assert.ok(appSrc.includes("tx.status !== 'Completed' && tx.status !== 'Carry Forward'"), 'spend buttons hidden for Completed AND Carry Forward');
  assert.ok(appSrc.includes("tx.status === 'Completed' || tx.status === 'Carry Forward'"), 'alarm bell hidden for Carry Forward too');
  assert.ok(appSrc.includes('carriedOut'), 'carried-forward line on the campaign');
  assert.ok(appSrc.includes('carriedFrom'), 'source line on the new campaign');
  assert.ok(appSrc.includes('C.heldCredit('), 'held credit read in the UI');
  assert.ok(appSrc.includes('C.consumeHeldCredit(db,'), 'new campaign consumes held credit');
  assert.ok(appSrc.includes("'Carry Forward'"), 'status list includes Carry Forward');
  assert.ok(appSrc.includes('cf.heldTitle') || appSrc.includes("t('cf."), 'profile carried-forward section uses cf.* keys');
  assert.ok(reportSrc.includes("'Carry Forward'"), 'morning report excludes done (Carry Forward) customers');
  assert.ok(cssSrc.includes('.b-CarryForward'), 'distinct badge class (teal, not blue/green)');
  assert.ok(!cssSrc.includes('.b-CarryForward{background:#dbeafe'), 'badge is NOT Completed blue');
  assert.ok(!cssSrc.includes('.b-CarryForward{background:#dcf5e6'), 'badge is NOT Running green');
});

chk('bridge wiring (source): update_transaction accepts Carry Forward as a status value', () => {
  assert.ok(bridgeSrc.includes("'Carry Forward'"), 'bridge status allow-list includes Carry Forward');
  assert.ok(bridgeSrc.includes('TX_STATUSES'), 'allow-list constant used');
  assert.ok(bridgeSrc.includes('applyCarryForward'), 'bridge executor carries the leftover into held credit');
  assert.ok(bridgeSrc.includes('voidCarryForward'), 'bridge executor voids held credit when flipping away');
});

chk('i18n parity: every cf.* key + the Carry Forward status exist in EN and BN', () => {
  const en = I18n.STRINGS.en, bn = I18n.STRINGS.bn;
  const keys = Object.keys(en).filter(k => k.startsWith('cf.') || k === 'status.Carry Forward' || k === 'dash.statusCarryForward');
  assert.ok(keys.length >= 15, 'at least 15 new keys, got ' + keys.length + ': ' + keys.join(', '));
  for (const k of keys) assert.ok(typeof bn[k] === 'string' && bn[k].length > 0, 'BN missing for ' + k);
  assert.strictEqual(en['status.Carry Forward'], 'Carry Forward', 'EN status label');
  assert.ok(bn['status.Carry Forward'].length > 0 && bn['status.Carry Forward'] !== 'Carry Forward', 'BN status label is Bangla');
  assert.ok(i18nSrc.includes("'status.Carry Forward'"), 'status key in the i18n source');
});

Promise.all(pending).then(() => console.log(`carry-forward tests passed (${passed} checks)`));
