'use strict';
/* Campaign Management Software by Digi Bhai — v2.5.5 build tests.
   (This file was the v2.5.4 Reopen test file; v2.5.5 REMOVED the
   Settle/Reopen model, so sections 1–3 were rewritten to the live
   Complete model — see review-fixes-253.test.js for the core maths.)
   1. No Unsettle any more: changing a Completed tx back to Running
      restores the normal accounting automatically; late Meta spend on
      a Completed order just lowers the live profit; Due stays Due
      with $0 profit; the fund is NEVER touched.
   2. Additional Profit: profitSummary is DERIVED (no ledger); no
      profit amount renders in tx rows/cards or the profile; Dashboard
      has ONE Additional Profit section (total + applied + outstanding,
      eye-masked); profile profit KPI card is gone; margin KPI /
      profitOf untouched.
   3. Status dropdown is exactly Running / Completed / Pending / Due
      (no Settled pseudo-option); a Completed tx's edit form is NOT
      locked; the save handler has no settled branch; the Transactions
      status filter has no Settled.
   4. Scroll: render() preserves scrollTop AND scrollLeft and
      re-applies them after the proof badges resolve; runIntervalCheck
      and handleExternalDbChange skip the render when the db
      fingerprint is unchanged (fingerprint helper unit-tested
      directly — app.js has no DOM harness in Node, so the render
      paths are asserted against the real source, not faked).
   5. Profit credit (4b): profitCreditSummary / profitLoadSuggestion /
      profitAppliedAmount — a load subtracts the credit once, never
      twice; buying less than the credit applies only what fits;
      editing the suggested amount records only what was actually
      applied; $0 credit changes nothing. The credit now comes from
      the DERIVED profit (a Completed order), not a ledger. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const bridgeSrc = fs.readFileSync(path.join(SRC, 'bridge-commands.js'), 'utf8');
const driveBridgeDoc = fs.readFileSync(path.join(REPO, 'DRIVE-BRIDGE.md'), 'utf8');
const Core = require('../src/core.js');
const SpendImport = require('../src/spend-import.js');
const Bridge = require('../src/bridge-commands.js');
const I18n = require('../src/i18n.js');

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('PASS ' + name);
}

/* Extract one function body from a source string (brace-matched). */
function fnBody(src, sig) {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, sig + ' not found');
  let depth = 0, j = src.indexOf('{', i);
  assert.ok(j > i, 'no body for ' + sig);
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}') { depth--; if (depth === 0) return src.slice(i, k + 1); }
  }
  assert.fail('unbalanced braces in ' + sig);
}

/* Seed db: Rahim (Running) + Karim (Completed, the settlement case).
   Karim: paid 5000, margin 23% -> net 3850 / rate 136.5 = $28.2051...;
   used $20 -> leftover $8.2051... -> settled profit $8.21. */
function seedDb() {
  const db = Core.defaultDb();
  db.customers = [
    { id: 'c-rahim', code: 'CUST-001', name: 'Rahim Uddin', page: 'Rahim Shop', phone: '01711111111' },
    { id: 'c-karim', code: 'CUST-002', name: 'Karim Mia', page: 'Karim Store', phone: '01822222222' }
  ];
  db.tx = [
    { id: 'tx-1', date: '2026-12-01', customerId: 'c-rahim', page: 'Rahim Shop', paid: 10000, marginPct: 23, rate: 136.5, used: 10, status: 'Running', note: '' },
    { id: 'tx-2', date: '2026-11-20', customerId: 'c-karim', page: 'Karim Store', paid: 5000, marginPct: 23, rate: 136.5, used: 20, status: 'Completed', note: '' }
  ];
  db.fund = [{ id: 'f-1', date: '2026-12-01', source: 'bKash', rate: 130, usd: 100, note: '' }];
  return db;
}
function bridgeDeps() {
  return {
    Core, SpendImport,
    resolveSpendCustomer: (d, args) => Bridge.resolveSpendCustomerByPage(d, args, { SpendImport }),
    nowISO: '2026-12-08T02:00:00.000Z'
  };
}
const approx = (a, b) => Math.abs(a - b) < 0.005;
/* v2.5.5 — there is no settle step any more: the seed's Karim tx is
   already Completed, so its $8.21 profit is live from the start.
   completeKarim just marks the tx Complete again (idempotent) and
   returns the derived profit, for the checks that used to settle. */
function completeKarim(db) {
  db.tx[1].status = 'Completed';
  return Core.profitSummary(db);
}

/* ---------- 1a. No Unsettle: status change restores everything, fund untouched ---------- */
check('no unsettle needed: Completed -> Running restores remaining/status, back to Completed re-derives the profit, fund untouched', () => {
  const db = seedDb();
  const f0 = Core.fundSummary(db);
  assert.strictEqual(Core.calcTx(db.tx[1]).status, 'Completed');
  assert.strictEqual(Core.profitSummary(db).total, 8.21, 'live profit $8.21 while Completed');
  assert.strictEqual('profit' in db, false, 'no Profit ledger');

  // Back to Running: normal accounting comes back automatically.
  db.tx[1].status = 'Running';
  const k = Core.calcTx(db.tx[1]);
  assert.strictEqual(k.status, 'Active');
  assert.ok(approx(k.remaining, 8.2051), 'remaining is dollars - used again');
  assert.strictEqual(k.additionalProfit, 0, 'no profit while Running');
  assert.strictEqual(k.usedShown, 20, 'usedShown is the real spend again');
  assert.strictEqual(Core.profitSummary(db).total, 0, 'profitSummary total back to $0');
  assert.deepStrictEqual(Core.fundSummary(db), f0, 'fund identical throughout');

  // Back to Completed: the profit comes back — the round trip is repeatable.
  completeKarim(db);
  assert.strictEqual(Core.calcTx(db.tx[1]).status, 'Completed');
  assert.strictEqual(Core.profitSummary(db).total, 8.21, 'profit re-derived');
  assert.strictEqual(Core.calcTx(db.tx[1]).remaining, 0, 'remaining $0 again');
  assert.strictEqual(typeof Bridge.settleTransaction, 'undefined', 'no settleTransaction function any more');
  assert.strictEqual(typeof Bridge.unsettleTransaction, 'undefined', 'no unsettleTransaction function any more');
});

check('late Meta spend on a Completed order just lowers the live profit (spend buttons stay)', () => {
  const db = seedDb();
  assert.strictEqual(Core.profitSummary(db).total, 8.21);
  db.tx[1].used = 25; // Meta spend crept up after completion
  const k = Core.calcTx(db.tx[1]);
  assert.strictEqual(k.status, 'Completed', 'still Completed');
  assert.strictEqual(k.remaining, 0, 'remaining still $0');
  assert.ok(approx(k.additionalProfit, 3.2051), 'live profit fell to $3.21');
  assert.strictEqual(Core.profitSummary(db).total, 3.21);
  assert.strictEqual(k.used, 25, 'the real spend is kept');
});

check('due: Completed but overspent shows Due, profit $0; back to Running restores normal accounting', () => {
  const db = seedDb();
  db.tx[1].used = 30; // dollars 28.21, used 30 -> remaining -1.79, Due
  const k = Core.calcTx(db.tx[1]);
  assert.strictEqual(k.status, 'Due');
  assert.strictEqual(k.additionalProfit, 0, 'Due profit is $0');
  assert.strictEqual(Core.profitSummary(db).total, 0, 'profit total stays $0');
  db.tx[1].status = 'Running';
  const k2 = Core.calcTx(db.tx[1]);
  assert.strictEqual(k2.status, 'Due', 'overspent Running tx is still Due');
  assert.ok(approx(k2.remaining, -1.7949), 'remaining is still negative');
  db.tx[1].used = 20;
  assert.strictEqual(Core.calcTx(db.tx[1]).status, 'Active', 'spend corrected -> Active again');
});

/* ---------- 1b. Bridge: settle/unsettle are gone ---------- */
check('bridge: settle/unsettle are unknown-kind; 14 kinds; DRIVE-BRIDGE.md says 14 and documents the removal', () => {
  assert.strictEqual(Bridge.COMMAND_KINDS.length, 14, '14 command kinds');
  assert.ok(!Bridge.COMMAND_KINDS.includes('settle_transaction'), 'settle_transaction is not registered');
  assert.ok(!Bridge.COMMAND_KINDS.includes('unsettle_transaction'), 'unsettle_transaction is not registered');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'u-1', kind: 'settle_transaction', args: { id: 'tx-2' } })).ok, false, 'old settle command is rejected at parse');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'u-2', kind: 'unsettle_transaction', args: { id: 'tx-2' } })).ok, false, 'old unsettle command is rejected at parse');
  const db = seedDb();
  assert.throws(() => Bridge.executeCommand(db, { kind: 'settle_transaction', args: { id: 'tx-2' } }, bridgeDeps()), e => /unknown-kind/.test(e.code || e.message), 'executing settle_transaction throws unknown-kind');
  assert.throws(() => Bridge.executeCommand(db, { kind: 'unsettle_transaction', args: { id: 'tx-2' } }, bridgeDeps()), e => /unknown-kind/.test(e.code || e.message), 'executing unsettle_transaction throws unknown-kind');
  // The bridge doc documents the removal, not the commands.
  assert.ok(!driveBridgeDoc.includes('### ৩.১৫ `settle_transaction`'), 'DRIVE-BRIDGE.md no longer documents settle_transaction as a command');
  assert.ok(!driveBridgeDoc.includes('### ৩.১৬ `unsettle_transaction`'), 'DRIVE-BRIDGE.md no longer documents unsettle_transaction as a command');
  assert.ok(driveBridgeDoc.includes('### ৩.১৫ Complete = হিসাব শেষ'), 'DRIVE-BRIDGE.md documents Complete = settlement instead');
  assert.ok(!/শুধু এই ১৬টি/.test(driveBridgeDoc), 'DRIVE-BRIDGE.md no longer says "only these 16"');
  assert.ok(/শুধু এই ১৪টি/.test(driveBridgeDoc), 'DRIVE-BRIDGE.md says 14 commands');
});

/* ---------- 2. Additional Profit: no profit amounts outside the Dashboard section ---------- */
check('Additional Profit: profitSummary is DERIVED (no ledger); no profit amount in rows/cards/profile', () => {
  const db = seedDb();
  // No settle step: the seed's Completed tx already derives the profit.
  const ps = Core.profitSummary(db);
  assert.strictEqual(ps.total, 8.21, 'profitSummary total (derived)');
  assert.strictEqual(ps.count, 1, 'profitSummary count (derived)');
  assert.strictEqual('profit' in db, false, 'no Profit ledger behind the summary');
  assert.ok(!appSrc.includes('function settleNote'), 'settleNote is gone — no profit note on any row');

  for (const fn of ['function txTable()', 'function txCards()', 'function profile(id)', 'function viewDashboard(v, top)']) {
    const body = fnBody(appSrc, fn);
    assert.ok(!body.includes("t('settle.profitLabel')"), fn + ' never renders the profit label');
    assert.ok(!body.includes("t('settle.expectedProfit')"), fn + ' never renders the expected profit');
  }
  const dash = fnBody(appSrc, 'function viewDashboard(v, top)');
  assert.ok(!dash.includes("t('settle.totalProfit')"), 'Dashboard no longer has the Total Profit KPI');
  assert.ok(!dash.includes("t('settle.profitListTitle')"), 'Dashboard no longer has the standalone profit list');
  const prof = fnBody(appSrc, 'function profile(id)');
  assert.ok(!prof.includes('custProfitTotal') && !prof.includes('custProfitEntries'), 'profile has no profit KPI card');
  // Margin is untouched: the margin KPI, margin logic and profitOf are still there.
  assert.ok(dash.includes("t('dash.margin')"), 'margin KPI stays');
  assert.strictEqual(typeof Core.profitOf, 'function', 'profitOf still exists in core.js');
  const margin = Core.profitOf(db, db.tx);
  assert.ok(approx(margin.margin, 3450), 'margin (23% of ৳10000 + ৳5000) unchanged by settlement');
});

check('Dashboard Additional Profit section: total + applied + outstanding, eye-masked (no expected line)', () => {
  const dash = fnBody(appSrc, 'function viewDashboard(v, top)');
  for (const k of ['settle.additionalProfitTitle', 'settle.additionalProfit', 'settle.appliedToFund', 'settle.outstandingCredit', 'settle.completedOrders']) {
    assert.ok(dash.includes("t('" + k + "')"), 'Dashboard section uses ' + k);
  }
  assert.ok(!dash.includes("t('settle.expectedAdditional')"), 'v2.5.5: no expected (not yet settled) line — profit is live');
  assert.ok(!dash.includes("t('settle.settledOrders')"), 'v2.5.5: no settledOrders key');
  // The eye toggle picks its label dynamically (t(profitVisible ? ...)).
  assert.ok(dash.includes("'settle.showProfit'") && dash.includes("'settle.hideProfit'"), 'Dashboard eye toggle uses the show/hide profit labels');
  assert.ok(dash.includes('C.profitCreditSummary(db)'), 'section reads the profit credit');
  assert.ok(dash.includes('profitVisible'), 'section amounts are masked by default');
  assert.ok(dash.includes('masked-val'), 'masked amounts use the masked-val class');
  assert.ok(appSrc.includes('toggleProfit: () => { profitVisible = !profitVisible; render(); }'), 'toggleProfit flips profitVisible like toggleMargin');
  assert.ok(appSrc.includes('profitVisible = false; lastView = view;') || appSrc.includes('marginVisible = false; profitVisible = false; lastView = view;') || appSrc.includes('marginVisible = false; profitVisible = false; profitExpanded = false; lastView = view;'), 'leaving a page hides the Additional Profit again (v2.5.7 item 8 also collapses the details)');
});

/* ---------- 3. One Completed status: no Settled pseudo-option, no edit lock ---------- */
check('status dropdown is exactly Running / Completed / Pending / Due / Carry Forward; Completed txs are NOT locked; no settled branch in the save', () => {
  const form = fnBody(appSrc, 'function txForm(tx)');
  assert.ok(form.includes("['Running', 'Completed', 'Pending', 'Due', 'Carry Forward']"), 'dropdown options are Running, Completed, Pending, Due, Carry Forward only');
  assert.ok(!form.includes("'Settled'"), 'no Settled pseudo-option in the edit form');
  assert.ok(!form.includes('isSettled'), 'no settled lock in the edit form');
  assert.ok(!form.includes("t('settle.settledNote')"), 'no settled note in the edit form');
  assert.ok(!form.includes('data-act="unsettleTx"'), 'no Reopen button in the edit form');
  assert.ok(!form.includes("t('settle.confirm')"), 'no settle confirmation in the save');
  assert.ok(!form.includes('BridgeCmd.settleTransaction'), 'no Settle flow in the save');
  assert.ok(!form.includes("audit('tx.settle'"), 'no settle audit in the save');
  assert.ok(!appSrc.includes('settleTx: async'), 'no settleTx action');
  assert.ok(!appSrc.includes('unsettleTx: async'), 'no unsettleTx action');
  // Transactions status filter has no Settled.
  const txView = fnBody(appSrc, 'function viewTx(v, top)');
  assert.ok(txView.includes("['Active', 'Completed', 'Pending', 'Due', 'Carry Forward']"), 'Transactions status filter is Active, Completed, Pending, Due, Carry Forward');
  assert.ok(!txView.includes("'Settled'"), 'no Settled in the Transactions filter');
  // No Reopen button anywhere the Settle button used to appear.
  for (const fn of ['function txTable()', 'function txCards()', 'function profile(id)']) {
    assert.ok(!fnBody(appSrc, fn).includes('data-act="unsettleTx"'), fn + ' has no Reopen button');
    assert.ok(!fnBody(appSrc, fn).includes('data-act="settleTx"'), fn + ' has no Settle button');
  }
});

/* ---------- 4. Scroll / refresh: fingerprint + scroll preservation ---------- */
check('dbFingerprint: same db -> same fingerprint; view changes -> different; meta-only changes -> same', () => {
  const db = seedDb();
  const fp0 = Core.dbFingerprint(db);
  assert.ok(typeof fp0 === 'string' && fp0.length > 0, 'fingerprint is a non-empty string');
  assert.strictEqual(Core.dbFingerprint(db), fp0, 'same db, same fingerprint');
  assert.strictEqual(Core.dbFingerprint(JSON.parse(JSON.stringify(db))), fp0, 'a deep copy has the same fingerprint');
  const spend = seedDb(); spend.tx[0].used = 11;
  assert.notStrictEqual(Core.dbFingerprint(spend), fp0, 'a spend change changes the fingerprint');
  const lang = seedDb(); lang.settings.language = 'en';
  assert.notStrictEqual(Core.dbFingerprint(lang), fp0, 'a language change changes the fingerprint');
  const prof = seedDb(); prof.profit = [{ id: 'p-1', customerId: 'c-karim', txId: 'tx-2', amount: 8.21, date: '2026-11-20' }];
  assert.strictEqual(Core.dbFingerprint(prof), fp0, 'v2.5.5: a stray db.profit field is IGNORED by the fingerprint (no profit collection any more)');
  const fund = seedDb(); fund.fund.push({ id: 'f-2', date: '2026-12-08', source: 'Bkash', rate: 130, usd: 50, profitApplied: 8.21 });
  assert.notStrictEqual(Core.dbFingerprint(fund), fp0, 'a fund change changes the fingerprint');
  const meta = seedDb();
  meta.settings.lowBalanceAlerted = { 'c-rahim': '2026-12-08' };
  meta.settings.bridgeExecutedIds = ['x-1'];
  meta.settings._updatedAt = '2026-12-08T00:00:00.000Z';
  assert.strictEqual(Core.dbFingerprint(meta), fp0, 'alert / bridge-id / _updatedAt changes do NOT change the fingerprint');
  assert.strictEqual(Core.dbFingerprint(null), '', 'null db -> empty fingerprint');
  assert.strictEqual(Core.dbFingerprint(undefined), '', 'undefined db -> empty fingerprint');
});

check('render() preserves scrollTop AND scrollLeft and re-applies them after the proof badges resolve', () => {
  const renderFn = fnBody(appSrc, 'function render()');
  assert.ok(renderFn.includes('const scrollTop = v.scrollTop, scrollLeft = v.scrollLeft;'), 'render saves both scroll directions');
  assert.ok(renderFn.includes('v.scrollTop = scrollTop; v.scrollLeft = scrollLeft;'), 'render restores both scroll directions');
  assert.ok(renderFn.includes('refreshProofBadges().then(() => { v.scrollTop = scrollTop; v.scrollLeft = scrollLeft; })'), 'render re-applies the scroll after the badges resolve');
  const badges = fnBody(appSrc, 'async function refreshProofBadges()');
  assert.ok(badges.includes('await Promise.all(jobs);'), 'refreshProofBadges waits for all badge work before resolving');
  assert.ok(badges.includes('.catch(() => {})'), 'one failing badge does not block the others');
});

check('runIntervalCheck + handleExternalDbChange skip the render when nothing changed', () => {
  const ic = fnBody(appSrc, 'async function runIntervalCheck()');
  assert.ok(ic.includes('const beforeFp = C.dbFingerprint(db);'), 'interval check fingerprints the db before the cycle');
  assert.ok(ic.includes('if (C.dbFingerprint(db) !== beforeFp) render();'), 'interval check renders only when the db actually changed');
  assert.ok(ic.includes('else { updateSyncPill(); updateBridgeHeader(); }'), 'unchanged cycle still updates the sync pill / bridge header in place');
  assert.ok(ic.includes("if (!ov || ov.classList.contains('hidden'))"), 'a modal still blocks the render');
  const ext = fnBody(appSrc, 'async function handleExternalDbChange()');
  assert.ok(ext.includes('C.dbFingerprint(loaded) !== C.dbFingerprint(db)'), 'external change renders only when the loaded db actually differs');
  assert.ok(ext.includes('render(); toast(t(' + "'mcp.externalChange'" + '));'), 'a real external change still renders + toasts');
});

/* ---------- 5. Profit credit against fund loads (4b) ---------- */
check('profit credit: total - applied = outstanding; suggestion = bought - credit; applied is capped, never negative', () => {
  const db = seedDb();
  // $0 credit while no order is Complete (Running orders derive nothing).
  db.tx[1].status = 'Running';
  assert.deepStrictEqual(Core.profitCreditSummary(db), { total: 0, applied: 0, outstanding: 0 }, '$0 credit before any completion');
  assert.strictEqual(Core.profitLoadSuggestion(db, 100).suggestedAdd, 100, '$0 credit changes nothing (suggested = bought)');
  assert.strictEqual(Core.profitAppliedAmount(db, 100, 100), 0, '$0 credit applies nothing');

  completeKarim(db); // profit $8.21 (live, derived)
  assert.deepStrictEqual(Core.profitCreditSummary(db), { total: 8.21, applied: 0, outstanding: 8.21 }, 'settled profit is fully outstanding');
  assert.deepStrictEqual(Core.profitLoadSuggestion(db, 100), { bought: 100, credit: 8.21, suggestedAdd: 91.79 }, 'bought 100 - credit 8.21 = add 91.79');
  assert.strictEqual(Core.profitAppliedAmount(db, 100, 91.79), 8.21, 'adding the suggested amount applies the whole credit');
  assert.strictEqual(Core.profitAppliedAmount(db, 100, 95), 5, 'editing the suggested amount up applies only what fits (100-95)');
  assert.strictEqual(Core.profitAppliedAmount(db, 100, 100), 0, 'adding the full bought amount applies nothing');
  assert.strictEqual(Core.profitAppliedAmount(db, 100, 200), 0, 'adding more than bought never goes negative');
  assert.deepStrictEqual(Core.profitLoadSuggestion(db, 5), { bought: 5, credit: 8.21, suggestedAdd: 0 }, 'buying less than the credit suggests $0');
  assert.strictEqual(Core.profitAppliedAmount(db, 5, 0), 5, 'buying $5 with $8.21 credit applies only the $5 that fits');
});

check('profit credit: a load reduces the add and the outstanding credit; a second load never subtracts twice', () => {
  const db = seedDb();
  completeKarim(db);
  // First load, exactly as the fund form records it: fund entry usd =
  // suggested add, profitApplied = what was actually applied.
  const sug1 = Core.profitLoadSuggestion(db, 100);
  const applied1 = Core.profitAppliedAmount(db, 100, sug1.suggestedAdd);
  db.fund.push({ id: 'f-2', date: '2026-12-08', source: 'Bkash', rate: 130, usd: sug1.suggestedAdd, profitApplied: applied1, note: '' });
  assert.deepStrictEqual(Core.profitCreditSummary(db), { total: 8.21, applied: 8.21, outstanding: 0 }, 'the first load consumes the whole credit');
  assert.ok(approx(Core.fundSummary(db).loaded, 191.79), 'fund grows by the REDUCED add only (100 + 91.79)');
  // Second load: the credit is gone, so nothing is subtracted again.
  assert.strictEqual(Core.profitLoadSuggestion(db, 50).suggestedAdd, 50, 'second load suggests the full bought amount');
  assert.strictEqual(Core.profitAppliedAmount(db, 50, 50), 0, 'second load applies nothing');
  db.fund.push({ id: 'f-3', date: '2026-12-09', source: 'Bkash', rate: 130, usd: 50, note: '' });
  assert.deepStrictEqual(Core.profitCreditSummary(db), { total: 8.21, applied: 8.21, outstanding: 0 }, 'credit stays fully applied after the second load');
  assert.ok(approx(Core.fundSummary(db).loaded, 241.79), 'fund grows by the full second load');
});

check('profit credit: partial use carries the remainder forward; settlement itself never touches the fund', () => {
  const db = seedDb();
  const f0 = Core.fundSummary(db);
  completeKarim(db);
  assert.deepStrictEqual(Core.fundSummary(db), f0, 'settlement never touches the fund');
  // She buys $5 with $8.21 credit: suggested $0, applies $5, $3.21 carries forward.
  assert.strictEqual(Core.profitLoadSuggestion(db, 5).suggestedAdd, 0, 'suggested add is $0');
  const applied = Core.profitAppliedAmount(db, 5, 0);
  assert.strictEqual(applied, 5, 'only the $5 that fits is applied');
  db.fund.push({ id: 'f-2', date: '2026-12-08', source: 'Bkash', rate: 130, usd: 0, profitApplied: applied, note: '' });
  assert.deepStrictEqual(Core.profitCreditSummary(db), { total: 8.21, applied: 5, outstanding: 3.21 }, 'remaining $3.21 credit carries forward');
  assert.deepStrictEqual(Core.profitLoadSuggestion(db, 100), { bought: 100, credit: 3.21, suggestedAdd: 96.79 }, 'next load subtracts only the remaining credit');
});

check('fund form wires the credit flow (bought field, live suggestion, applied recorded, fund.load audited)', () => {
  const form = fnBody(appSrc, 'function fundForm(r)');
  assert.ok(form.includes('C.profitCreditSummary(db).outstanding'), 'fund form reads the outstanding credit');
  assert.ok(form.includes('name="boughtUsd"'), 'fund form has a Bought ($) field when credit exists');
  assert.ok(form.includes("t('fund.creditAvailable')"), 'fund form shows the available credit');
  assert.ok(form.includes("t('fund.creditHint')"), 'fund form shows the bought - credit = suggested line');
  assert.ok(form.includes("t('fund.creditCoversAll')"), 'fund form explains the no-load-needed case');
  assert.ok(form.includes('C.profitLoadSuggestion(db, boughtEl.value)'), 'the suggestion updates live from the bought amount');
  assert.ok(form.includes('C.profitAppliedAmount(db, bought, added)'), 'the applied amount is computed from bought - added');
  assert.ok(form.includes('nf.profitApplied = applied;'), 'the applied amount is recorded on the fund entry');
  assert.ok(form.includes("audit('fund.load'"), 'applying profit to a load is audited');
  assert.ok(form.includes('const pid = rec.usd > 0 ? upsertPurchase(nf) : null;'), 'a $0 load writes no purchase-log entry');
  assert.ok(form.includes("t('fund.boughtLabel')"), 'Bought field uses its own i18n label');
});

/* ---------- 6. i18n parity for the new strings ---------- */
check('i18n: every kept v2.5.4/v2.5.5 string exists in EN + BN; removed settle strings are gone', () => {
  const en = I18n.STRINGS.en, bn = I18n.STRINGS.bn;
  const keys = ['settle.additionalProfit', 'settle.additionalProfitTitle',
    'settle.completedOrders', 'settle.appliedToFund', 'settle.outstandingCredit',
    'settle.showProfit', 'settle.hideProfit',
    'fund.boughtLabel', 'fund.creditAvailable', 'fund.creditHint', 'fund.creditCoversAll',
    'audit.act.tx.settle', 'audit.act.tx.unsettle', 'audit.act.fund.load'];
  for (const k of keys) {
    assert.ok(k in en, 'missing en key: ' + k);
    assert.ok(k in bn, 'missing bn key: ' + k);
    assert.ok(String(en[k]).trim().length > 0, 'empty en: ' + k);
    assert.ok(String(bn[k]).trim().length > 0, 'empty bn: ' + k);
  }
  // Removed in v2.5.5: the Reopen/Settle strings must be gone from both languages.
  for (const k of ['settle.reopen', 'settle.reopenConfirm', 'settle.reopenDone', 'settle.notSettled',
    'settle.settledNote', 'settle.expectedAdditional', 'settle.settledOrders', 'settle.settle',
    'settle.confirm', 'settle.done', 'status.Settled']) {
    assert.ok(!(k in en), 'removed key still in en: ' + k);
    assert.ok(!(k in bn), 'removed key still in bn: ' + k);
  }
  assert.strictEqual(en['settle.additionalProfitTitle'], 'Additional Profit');
  assert.strictEqual(bn['settle.additionalProfitTitle'], 'অতিরিক্ত লাভ');
  assert.strictEqual(en['settle.completedOrders'], 'completed orders');
  assert.strictEqual(bn['settle.completedOrders'], 'টি অর্ডার সম্পন্ন');
  // The {credit} placeholders must survive in both languages.
  assert.ok(en['fund.creditAvailable'].includes('{credit}') && bn['fund.creditAvailable'].includes('{credit}'), 'credit line keeps the {credit} placeholder');
  assert.ok(en['fund.creditHint'].includes('{bought}') && en['fund.creditHint'].includes('{suggested}'), 'credit hint keeps its placeholders');
  assert.ok(en['fund.creditCoversAll'].includes('{remaining}') && bn['fund.creditCoversAll'].includes('{remaining}'), 'covers-all line keeps the {remaining} placeholder');
});

console.log(`review-fixes-254 tests passed (${passed} checks)`);
