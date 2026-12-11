'use strict';
/* CM Software v2.7.1 — Carry Forward, CORRECTED model (user 10 Dec 2026
   ~04:21; refinement ~04:28; concrete scenario ~04:31). This REPLACES
   the v2.7.0 test file — the v2.7.0 model was wrong in three ways:
   (a) a Carry Forward button sat next to Total Spend — REMOVED, the
   status is ONLY changed via View -> Edit -> status dropdown;
   (b) after Carry Forward the old campaign kept its ORIGINAL numbers
   (the v2.7.0 "Remaining $0 immediately" was wrong) — Carry Forward
   is a HOLDING/transitional status, the fund does NOT move yet;
   (c) finalization happens ONLY when a new campaign actually USES
   the held fund (deposit type 'Carry forward') — a regular-funded
   new campaign leaves the held fund untouched. With several held
   credits she picks WHICH one; consuming one finalizes ONLY its
   source campaign. NO partial carry, NO partial apply.
   Pure-logic tests against src/core.js + source checks for the UI /
   bridge wiring. Amounts here are ARBITRARY (the $2/$30/$80 in the
   design discussion were metaphors) — every flow is exercised with
   several different amounts, never the discussion figures alone.
   The user's real example (Israt's campaign) is the fixture shape:
   Paid ৳5,000, Received $28.21, Used $16.12, Remaining $12.09,
   rate 136.50, margin 23% (16.12 + 12.09 = 28.21).
   - 5th status 'Carry Forward': done (sorts with Completed at the
     bottom), no spend, Used = actual Meta spend, Remaining = the
     held leftover, profit $0.
   - apply: always the FULL leftover (no amount parameter, no partial
     carry, no remainder -> profit at this point).
   - held credit: per-customer only, consumed by SOURCE (not amount);
     a regular-funded new campaign never touches it; recursion
     (carry -> use -> complete -> profit; carry -> use -> carry again).
   - BDT split: old keeps the BDT for the used dollars, new gets the
     BDT for the carried dollars; total preserved (within rounding).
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
/* Israt's real campaign (user's example, 10 Dec 2026 ~04:21):
   Paid ৳5,000, Received $28.21, Used $16.12, Remaining $12.09. */
function mkIsrat(db) {
  const c = mkCust(db, 'israt', 'Israt Jahan');
  const tx = mkTx(db, 'israt', 5000, 16.12, 'Running');
  return { c, tx };
}
/* The full corrected flow, as the UI/bridge do it: carry the old
   campaign, then create a new one funded from the chosen held
   credit. Returns { split, use, nt, finalized }. */
function carryIntoNew(db, c, oldTx, used) {
  const split = C.carryForwardSplit(db, c, oldTx.id);
  assert.strictEqual(split.ok, true, 'split ok for ' + oldTx.id);
  const use = C.consumeHeldEntry(db, c, oldTx.id);
  assert.strictEqual(use.ok, true, 'consume ok for ' + oldTx.id);
  const nt = { id: 'tx-new-' + Math.random().toString(36).slice(2, 6), date: '2026-12-10', customerId: c.id, page: 'Page', paid: split.paid, rate: split.rate, marginPct: split.marginPct, used: used || 0, status: 'Running', note: '', carriedFrom: use.sources };
  db.tx.push(nt);
  const finalized = C.finalizeCarriedSources(db, use.sources);
  return { split, use, nt, finalized };
}

chk('status: Carry Forward tx sorts at the bottom with Completed (Due -> Pending -> Running -> done)', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const done = mkTx(db, 'c1', 10000, 10, 'Completed');
  const cfTx = mkTx(db, 'c1', 10000, 10, 'Running');
  C.applyCarryForward(db, cfTx);
  const run = mkTx(db, 'c1', 10000, 10, 'Running');
  const pen = mkTx(db, 'c1', 10000, 10, 'Pending');
  const due = mkTx(db, 'c1', 10000, 100, 'Running'); // overspent -> Due
  const sorted = C.sortTxByStatus(db.tx);
  assert.strictEqual(sorted[0].id, due.id, 'Due first');
  assert.strictEqual(sorted[1].id, pen.id, 'Pending second');
  assert.strictEqual(sorted[2].id, run.id, 'Running third');
  assert.deepStrictEqual(sorted.slice(3).map(t => t.id).sort(), [done.id, cfTx.id].sort(), 'Completed + Carry Forward last');
  assert.strictEqual(C.txStatusRank(cfTx), 3, 'Carry Forward rank 3');
  assert.strictEqual(C.calcTx(cfTx, db.settings).status, 'Carry Forward', 'calcTx keeps the Carry Forward status');
});

chk('v2.7.1 CORRECTION — Israt fixture: after Carry Forward the old campaign keeps its ORIGINAL numbers (fund does NOT move yet)', () => {
  const db = mkDb();
  const { c, tx } = mkIsrat(db);
  const k0 = C.calcTx(tx, db.settings);
  approx(k0.dollars, 28.21, 'Received $28.21');
  approx(k0.remaining, 12.09, 'leftover $12.09 before carry');
  const r = C.applyCarryForward(db, tx);
  assert.strictEqual(r.ok, true, 'apply ok');
  approx(r.carried, 12.09, 'the FULL leftover is held');
  approx(r.remainderProfit, 0, 'no profit is created by carrying');
  assert.strictEqual(tx.status, 'Carry Forward', 'status flipped');
  const k = C.calcTx(tx, db.settings);
  approx(k.dollars, 28.21, 'Received UNCHANGED $28.21');
  approx(k.usedShown, 16.12, 'Used UNCHANGED $16.12');
  approx(k.remaining, 12.09, 'Remaining UNCHANGED $12.09 (NOT $0 — v2.7.0 was wrong)');
  approx(k.paid, 5000, 'Paid UNCHANGED ৳5,000');
  approx(k.additionalProfit, 0, 'carried dollars are NEVER Additional Profit');
  approx(C.heldCredit(c), 12.09, 'held under the customer');
  assert.strictEqual(C.profitSummary(db).total, 0, 'profit summary excludes carried amounts');
  assert.strictEqual(C.profitSummary(db).count, 0, 'no profit entries');
});

chk('no partial carry: applyCarryForward always holds the FULL leftover — there is no amount to choose', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const tx = mkTx(db, 'c1', 10000, 13.25, 'Running'); // $56.41 received, $13.25 spent -> leftover $43.16
  const r = C.applyCarryForward(db, tx);
  assert.strictEqual(r.ok, true);
  approx(r.carried, 43.16, 'the whole leftover is held, never part of it');
  approx(C.heldCredit(c), 43.16, 'held = full leftover');
  approx(C.calcTx(tx, db.settings).additionalProfit, 0, 'no remainder -> no profit at all');
  assert.strictEqual(C.applyCarryForward(db, tx).ok, false, 'already Carry Forward cannot be carried again');
  // A Completed tx with the same leftover gives ALL of it as profit (parity check — Complete is unchanged)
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
  C.applyCarryForward(db, tx);
  approx(C.heldCredit(a), 43.16, 'owner holds it');
  approx(C.heldCredit(b), 0, 'other customer holds $0');
  approx(C.heldCredit({}), 0, 'customer without the field holds $0');
  approx(C.heldCredit(null), 0, 'null customer holds $0');
  const entry = C.heldEntries(a)[0];
  assert.strictEqual(entry.sourceTxId, tx.id, 'entry records the source tx id');
  assert.strictEqual(entry.sourceName, 'Ayesha', 'entry records the source campaign name');
  assert.ok(entry.date, 'entry records the date');
});

chk('BDT split — Israt fixture: old finalizes to Completed (Received = Used, Paid = BDT of used), new starts with the carried dollars + BDT, total ৳5,000 preserved', () => {
  const db = mkDb();
  const { c, tx } = mkIsrat(db);
  C.applyCarryForward(db, tx);
  const { split, use, nt, finalized } = carryIntoNew(db, c, tx, 0);
  approx(split.dollars, 12.09, 'new campaign dollars = the carried $12.09');
  approx(split.paid, 2143, 'new campaign Paid = BDT of $12.09 (12.09 x 136.50 / 0.77)');
  approx(split.rate, 136.5, 'rate comes from the source');
  approx(split.marginPct, 23, 'margin comes from the source');
  assert.strictEqual(use.sources.length, 1, 'one source');
  assert.strictEqual(use.sources[0].sourceTxId, tx.id, 'source is the old campaign');
  approx(use.remainingHeld, 0, 'nothing left held');
  assert.strictEqual(finalized.length, 1, 'exactly one source finalized');
  assert.strictEqual(finalized[0].id, tx.id, 'the old campaign finalized');
  assert.strictEqual(tx.status, 'Completed', 'old campaign is now Completed');
  const ko = C.calcTx(tx, db.settings);
  approx(ko.dollars, 16.12, 'old Received = Used = $16.12 (100%)');
  approx(ko.usedShown, 16.12, 'old Used $16.12');
  approx(ko.remaining, 0, 'old Remaining $0');
  approx(ko.paid, 2858, 'old Paid = BDT of $16.12 used (16.12 x 136.50 / 0.77)');
  approx(ko.additionalProfit, 0, 'no profit — the leftover went to the new campaign, not to profit');
  const kn = C.calcTx(nt, db.settings);
  approx(kn.dollars, 12.09, 'new campaign Received $12.09');
  approx(kn.paid, 2143, 'new campaign Paid ৳2,143');
  approx(kn.usedShown, 0, 'new campaign Used $0');
  approx(kn.remaining, 12.09, 'new campaign Remaining $12.09');
  assert.strictEqual(nt.carriedFrom[0].sourceTxId, tx.id, 'new campaign records where it came from');
  const totalBdt = ko.paid + kn.paid;
  assert.ok(Math.abs(totalBdt - 5000) <= 2, 'original ৳5,000 split, total preserved within rounding (got ৳' + totalBdt + ')');
  assert.strictEqual(C.profitSummary(db).total, 0, 'still no profit anywhere');
});

chk('REFINEMENT (a): a new campaign with REGULAR fund leaves the old campaign + held credit untouched', () => {
  const db = mkDb();
  const { c, tx } = mkIsrat(db);
  C.applyCarryForward(db, tx);
  // A brand-new campaign with a regular ৳ deposit (the normal flow — no carry functions are called).
  const regular = mkTx(db, 'israt', 5000, 0, 'Running');
  assert.strictEqual(tx.status, 'Carry Forward', 'old campaign STAYS Carry Forward');
  const k = C.calcTx(tx, db.settings);
  approx(k.dollars, 28.21, 'old Received unchanged');
  approx(k.usedShown, 16.12, 'old Used unchanged');
  approx(k.remaining, 12.09, 'old Remaining unchanged');
  approx(k.paid, 5000, 'old Paid unchanged');
  approx(C.heldCredit(c), 12.09, 'held credit STILL available for a later campaign');
  approx(C.calcTx(regular, db.settings).dollars, 28.21, 'the regular campaign has its own fresh dollars');
  assert.strictEqual(regular.carriedFrom, undefined, 'the regular campaign records no carry source');
});

chk('REFINEMENT (c) — user scenario: two campaigns running + one held credit + a new regular-funded campaign, then a carry-funded one', () => {
  const db = mkDb();
  const { c, tx } = mkIsrat(db); // old campaign, $12.09 will be held
  C.applyCarryForward(db, tx);
  const run1 = mkTx(db, 'israt', 10000, 5, 'Running');
  const run2 = mkTx(db, 'israt', 10000, 7, 'Running');
  // New campaign #1: REGULAR fund — the held $12.09 must NOT move.
  const fresh = mkTx(db, 'israt', 5000, 0, 'Running');
  approx(C.heldCredit(c), 12.09, 'held credit untouched by the regular-funded campaign');
  assert.strictEqual(tx.status, 'Carry Forward', 'old campaign still Carry Forward');
  approx(C.calcTx(fresh, db.settings).dollars, 28.21, 'fresh campaign runs on its own deposit');
  // New campaign #2: CARRY FORWARD — now the transfer happens.
  const { nt, finalized } = carryIntoNew(db, c, tx, 0);
  assert.strictEqual(tx.status, 'Completed', 'old campaign finalizes ONLY when the carry fund is used');
  approx(C.calcTx(tx, db.settings).usedShown, 16.12, 'old Received = Used = $16.12');
  approx(C.heldCredit(c), 0, 'held credit is now used up');
  approx(C.calcTx(nt, db.settings).dollars, 12.09, 'carry-funded campaign starts with $12.09');
  assert.strictEqual(finalized.length, 1, 'only the old campaign finalized');
  assert.strictEqual(run1.status, 'Running', 'the other running campaign is untouched');
  assert.strictEqual(run2.status, 'Running', 'the second running campaign is untouched');
  approx(C.calcTx(run1, db.settings).remaining, 51.41, 'running campaign 1 keeps its own remaining');
  approx(C.calcTx(run2, db.settings).remaining, 49.41, 'running campaign 2 keeps its own remaining');
});

chk('REFINEMENT (d): multiple held credits — picking one finalizes ONLY its source campaign', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const t1 = mkTx(db, 'c1', 5000, 16.12, 'Running'); // held $12.09
  C.applyCarryForward(db, t1);
  const t2 = mkTx(db, 'c1', 10000, 13.25, 'Running'); // held $43.16
  C.applyCarryForward(db, t2);
  approx(C.heldCredit(c), 55.25, 'two held credits, total $55.25');
  assert.strictEqual(C.heldEntries(c).length, 2, 'the customer record holds a LIST of credits');
  // She picks the SECOND credit (t2) to use.
  const split = C.carryForwardSplit(db, c, t2.id);
  assert.strictEqual(split.ok, true, 'split for the chosen source');
  approx(split.dollars, 43.16, 'only the chosen credit is taken');
  approx(split.paid, 7651, 'its BDT comes from its own source');
  const use = C.consumeHeldEntry(db, c, t2.id);
  assert.strictEqual(use.ok, true);
  approx(use.applied, 43.16, 'applied only the chosen credit');
  approx(use.remainingHeld, 12.09, 'the OTHER credit stays held');
  const nt = { id: 'tx-new', date: '2026-12-10', customerId: 'c1', page: 'Page', paid: split.paid, rate: split.rate, marginPct: split.marginPct, used: 0, status: 'Running', note: '', carriedFrom: use.sources };
  db.tx.push(nt);
  const finalized = C.finalizeCarriedSources(db, use.sources);
  assert.strictEqual(finalized.length, 1, 'exactly one source finalized');
  assert.strictEqual(finalized[0].id, t2.id, 'only the chosen source finalized');
  assert.strictEqual(t2.status, 'Completed', 'chosen source is Completed');
  assert.strictEqual(t1.status, 'Carry Forward', 'the OTHER source stays Carry Forward');
  approx(C.heldCredit(c), 12.09, 'the other credit is still available');
  assert.strictEqual(C.heldEntries(c)[0].sourceTxId, t1.id, 'the remaining entry is the other campaign');
  approx(C.calcTx(nt, db.settings).dollars, 43.16, 'new campaign has the chosen $43.16');
  // Guards: an unknown source cannot be consumed or split.
  assert.strictEqual(C.consumeHeldEntry(db, c, 'tx-nope').ok, false, 'unknown source cannot be consumed');
  assert.strictEqual(C.carryForwardSplit(db, c, 'tx-nope').ok, false, 'unknown source cannot be split');
  assert.strictEqual(C.consumeHeldEntry(db, c, t2.id).ok, false, 'an already-consumed credit cannot be consumed again');
});

chk('recursion A: carry -> use -> complete -> profit (leftover of a carry-funded campaign becomes profit)', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const old = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, old);
  const { nt } = carryIntoNew(db, c, old, 41.16);
  approx(C.calcTx(nt, db.settings).remaining, 2, 'leftover $2 on the carry-funded campaign');
  nt.status = 'Completed';
  const k = C.calcTx(nt, db.settings);
  approx(k.additionalProfit, 2, 'completing it turns the $2 leftover into profit');
  approx(k.usedShown, 43.16, 'Completed shows Used = full received');
  approx(C.profitSummary(db).total, 2, 'profit total is exactly that $2');
  approx(C.heldCredit(c), 0, 'nothing held any more');
  assert.strictEqual(old.status, 'Completed', 'the source was finalized when the new campaign used its credit');
});

chk('recursion B: carry -> use -> carry again (any amount, any rounds; trail complete both ways)', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const t1 = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, t1);
  const first = carryIntoNew(db, c, t1, 20);
  const t2 = first.nt;
  approx(C.calcTx(t2, db.settings).remaining, 23.16, 'leftover $23.16 on the second campaign');
  const r2 = C.applyCarryForward(db, t2);
  assert.strictEqual(r2.ok, true, 'the second campaign can be carried again');
  approx(C.heldCredit(c), 23.16, 'held again under the same customer');
  assert.strictEqual(C.heldEntries(c)[0].sourceTxId, t2.id, 'held entry now points at the second campaign');
  assert.strictEqual(C.heldEntries(c)[0].sourceName, 'Customer c1', 'source name recorded');
  const second = carryIntoNew(db, c, t2, 23.16);
  const t3 = second.nt;
  approx(C.calcTx(t3, db.settings).remaining, 0, 'third round fully spent');
  approx(C.profitSummary(db).total, 0, 'no profit anywhere in the chain');
  assert.strictEqual(t2.carriedFrom[0].sourceTxId, t1.id, 'second campaign records where it came from');
  assert.strictEqual(t3.carriedFrom[0].sourceTxId, t2.id, 'third campaign records where it came from');
  assert.strictEqual(t1.status, 'Completed', 'first campaign finalized when the second used its credit');
  assert.strictEqual(t2.status, 'Completed', 'second campaign finalized when the third used its credit');
  assert.strictEqual(C.calcTx(t1, db.settings).carriedOut, 0, 'carriedOut is always $0 in the corrected model');
});

chk('profit credit on fund load EXCLUDES carried amounts (no double count)', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const tx = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, tx);
  const pc = C.profitCreditSummary(db);
  assert.strictEqual(pc.total, 0, 'profit total $0 — carried is not profit');
  assert.strictEqual(pc.outstanding, 0, 'no outstanding credit from carried dollars');
  assert.strictEqual(typeof C.profitLoadSuggestion, 'undefined', 'profitLoadSuggestion removed in v2.7.4');
  // A real Completed leftover still credits as before
  const tx2 = mkTx(db, 'c1', 5000, 20, 'Completed'); // $28.21 received, $20 used -> $8.21 profit
  approx(C.profitSummary(db).total, 8.21, 'only the Completed leftover counts');
  approx(C.profitCreditSummary(db).outstanding, 8.21, 'outstanding credit is the Completed leftover only');
  // v2.7.4: a fund load adds its FULL amount — carried dollars and the
  // Completed leftover never reduce a load any more.
  db.fund.push({ id: 'f1', date: '2026-12-09', source: 'Bkash', rate: 136.5, usd: 50, note: '' });
  approx(C.fundSummary(db).loaded, 50, 'fund grows by the full load');
  approx(C.profitCreditSummary(db).outstanding, 8.21, 'the credit display is untouched by the load');
});

chk('fund is UNTOUCHED by carry forward (fundSummary only counts real Meta spend)', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  db.fund.push({ id: 'f1', date: '2026-12-09', source: 'Bkash', rate: 136.5, usd: 100, note: '' });
  const tx = mkTx(db, 'c1', 10000, 13.25, 'Running');
  const before = C.fundSummary(db);
  C.applyCarryForward(db, tx);
  const { nt } = carryIntoNew(db, c, tx, 10);
  const after = C.fundSummary(db);
  assert.strictEqual(after.loaded, before.loaded, 'loaded unchanged');
  approx(after.used, before.used + 10, 'used grows only by the new real spend ($10)');
  approx(after.remaining, before.remaining - 10, 'remaining moves only by real spend');
});

chk('customer summary: Carry Forward customer sorts with Completed at the bottom; full summary keeps the held dollars as remaining, list shows $0', () => {
  const db = mkDb();
  const done = mkCust(db, 'a', 'Done');
  const cf = mkCust(db, 'b', 'Carried');
  const act = mkCust(db, 'c', 'Active');
  mkTx(db, 'a', 10000, 13.25, 'Completed');
  const txB = mkTx(db, 'b', 10000, 13.25, 'Running');
  C.applyCarryForward(db, txB);
  mkTx(db, 'c', 10000, 13.25, 'Running');
  const sB = C.customerSummary(db, cf);
  assert.strictEqual(sB.status, 'Carry Forward', 'all-carried customer status');
  approx(sB.remaining, 43.16, 'the held dollars are still the customer\'s remaining (full summary)');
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
  assert.strictEqual(C.applyCarryForward(db, done).ok, false, 'Completed cannot be carried');
  const cf = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, cf);
  assert.strictEqual(C.applyCarryForward(db, cf).ok, false, 'already Carry Forward cannot be carried again');
  const spent = mkTx(db, 'c1', 10000, 56.41, 'Running'); // fully spent, ~$0 left
  assert.strictEqual(C.applyCarryForward(db, spent).ok, false, 'no leftover -> no carry');
  const due = mkTx(db, 'c1', 10000, 100, 'Running'); // overspent -> Due, leftover negative
  assert.strictEqual(C.applyCarryForward(db, due).ok, false, 'Due (overspent) has nothing to carry');
  assert.strictEqual(C.carryForwardLeftover(spent, db.settings), 0, 'fully-spent leftover is $0');
  assert.strictEqual(C.applyCarryForward(db, null).ok, false, 'null tx rejected');
  assert.strictEqual(C.carryForwardSplit(db, mkCust(db, 'empty')).ok, false, 'no held credit -> no split');
  assert.strictEqual(C.consumeHeldEntry(db, mkCust(db, 'empty2'), 'tx-x').ok, false, 'no held credit -> no consume');
});

chk('void: flipping a Carry Forward campaign back to Running returns the still-held dollars', () => {
  const db = mkDb();
  const c = mkCust(db, 'c1');
  const tx = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, tx);
  approx(C.heldCredit(c), 43.16, 'held before flip');
  tx.status = 'Running';
  const back = C.voidCarryForward(db, tx);
  approx(back, 43.16, 'voided amount returned');
  approx(C.heldCredit(c), 0, 'held entry removed');
  assert.strictEqual(tx.carriedOut, undefined, 'carriedOut cleared');
  approx(C.calcTx(tx, db.settings).remaining, 43.16, 'leftover is back on the campaign');
  approx(C.profitSummary(db).total, 0, 'no profit created by the flip');
  // Already-consumed held credit: nothing left to void
  const tx2 = mkTx(db, 'c1', 10000, 13.25, 'Running');
  C.applyCarryForward(db, tx2);
  C.consumeHeldEntry(db, c, tx2.id);
  approx(C.voidCarryForward(db, tx2), 0, 'consumed credit voids $0');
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

chk('UI wiring (source): NO Carry Forward button anywhere — status only via the Edit dropdown; deposit choice + source picker; consume by source; finalize', () => {
  assert.ok(!appSrc.includes('data-act="carryFwd"'), 'NO Carry Forward button action anywhere (card/table/detail)');
  assert.ok(!appSrc.includes('function carryForwardTx('), 'NO carryForwardTx dialog function');
  assert.ok(!appSrc.includes('C.consumeHeldCredit('), 'NO amount-based consume (v2.7.0) — consume is by source');
  assert.ok(!appSrc.includes("name=\"carryAmount\""), 'NO carryAmount input — the full chosen credit is always taken');
  assert.ok(appSrc.includes("name=\"depositType\""), 'deposit-type choice exists');
  assert.ok(appSrc.includes("name=\"carrySource\""), 'source picker exists for multiple held credits');
  assert.ok(appSrc.includes('cf.carrySourceLabel'), 'source picker label key used');
  assert.ok(appSrc.includes('Model.consumeCarryForward(db,'), 'Phase 2 new campaign consumes chosen held entry/slices by source');
  assert.ok(appSrc.includes('Model.consumeCarryForward(db,'), 'using the credit finalizes its source campaign (model consume)');
  assert.ok(appSrc.includes('Model.carryForwardSplit(db,'), 'the BDT split is computed from the source');
  assert.ok(appSrc.includes('Model.applyCarryForward(db, tx'), 'edit flow applies via Model.applyCarryForward slices (no amount)');
  assert.ok(appSrc.includes("tx.status !== 'Completed' && tx.status !== 'Carry Forward'"), 'spend buttons hidden for Completed AND Carry Forward');
  assert.ok(appSrc.includes("tx.status === 'Completed' || tx.status === 'Carry Forward'"), 'alarm bell hidden for Carry Forward too');
  assert.ok(appSrc.includes('carriedFrom'), 'source line on the new campaign');
  assert.ok(appSrc.includes('C.heldCredit('), 'held credit read in the UI');
  assert.ok(appSrc.includes("['Running', 'Completed', 'Pending', 'Due', 'Carry Forward']"), 'Edit status dropdown offers Carry Forward');
  assert.ok(appSrc.includes('cf.heldTitle') || appSrc.includes("t('cf."), 'profile carried-forward section uses cf.* keys');
  assert.ok(reportSrc.includes("'Carry Forward'"), 'morning report excludes done (Carry Forward) customers');
  assert.ok(cssSrc.includes('.b-CarryForward'), 'distinct badge class (teal, not blue/green)');
  assert.ok(!cssSrc.includes('.b-CarryForward{background:#dbeafe'), 'badge is NOT Completed blue');
  assert.ok(!cssSrc.includes('.b-CarryForward{background:#dcf5e6'), 'badge is NOT Running green');
});

chk('bridge wiring (source): update_transaction accepts Carry Forward; add_transaction takes depositType carry + sourceTxId', () => {
  assert.ok(bridgeSrc.includes("'Carry Forward'"), 'bridge status allow-list includes Carry Forward');
  assert.ok(bridgeSrc.includes('TX_STATUSES'), 'allow-list constant used');
  assert.ok(bridgeSrc.includes('applyCarryForward'), 'bridge executor carries the leftover into held credit');
  assert.ok(bridgeSrc.includes('voidCarryForward'), 'bridge executor voids held credit when flipping away');
  assert.ok(bridgeSrc.includes("depositType"), 'add_transaction accepts a depositType');
  assert.ok(bridgeSrc.includes("sourceTxId"), 'add_transaction accepts a sourceTxId to pick which held credit');
  assert.ok(bridgeSrc.includes('consumeHeldEntry'), 'bridge consumes the chosen held entry by source');
  assert.ok(bridgeSrc.includes('finalizeCarriedSources'), 'bridge finalizes the source campaign');
  assert.ok(bridgeSrc.includes('carryForwardSplit'), 'bridge computes the BDT split');
});

chk('i18n parity: every cf.* key + the Carry Forward status exist in EN and BN; removed v2.7.0 keys are gone', () => {
  const en = I18n.STRINGS.en, bn = I18n.STRINGS.bn;
  const keys = Object.keys(en).filter(k => k.startsWith('cf.') || k === 'status.Carry Forward' || k === 'dash.statusCarryForward');
  assert.ok(keys.length >= 14, 'at least 14 cf keys, got ' + keys.length + ': ' + keys.join(', '));
  for (const k of keys) assert.ok(typeof bn[k] === 'string' && bn[k].length > 0, 'BN missing for ' + k);
  assert.strictEqual(en['status.Carry Forward'], 'Carry Forward', 'EN status label');
  assert.ok(bn['status.Carry Forward'].length > 0 && bn['status.Carry Forward'] !== 'Carry Forward', 'BN status label is Bangla');
  assert.ok(i18nSrc.includes("'status.Carry Forward'"), 'status key in the i18n source');
  for (const dead of ['cf.button', 'cf.title', 'cf.leftover', 'cf.amountLabel', 'cf.note', 'cf.done', 'cf.carryAmountLabel', 'cf.depositRegularHint', 'cf.heldEmpty']) {
    assert.strictEqual(en[dead], undefined, 'removed key still in EN: ' + dead);
    assert.strictEqual(bn[dead], undefined, 'removed key still in BN: ' + dead);
  }
  assert.ok(typeof en['cf.carrySourceLabel'] === 'string' && en['cf.carrySourceLabel'].length > 0, 'EN carrySourceLabel exists');
  assert.ok(typeof bn['cf.carrySourceLabel'] === 'string' && bn['cf.carrySourceLabel'].length > 0, 'BN carrySourceLabel exists');
});

Promise.all(pending).then(() => console.log(`carry-forward tests passed (${passed} checks)`));
