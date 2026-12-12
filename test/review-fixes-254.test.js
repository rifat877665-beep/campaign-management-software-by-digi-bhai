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
   5. Profit credit (4b) — v2.7.4 CHANGED (user decision, 11 Dec 2026):
      the Bought ($) field and the bought−credit suggestion are GONE
      (profitLoadSuggestion / profitAppliedAmount removed from core.js;
      the fund form no longer asks how much was bought). A new fund
      load adds its FULL amount; Additional Profit stays a DERIVED
      display (profitSummary / profitCreditSummary unchanged) and
      historical fund profitApplied is untouched — it still counts in
      profitCreditSummary. The credit is automatic in the fund. */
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
check('bridge: settle/unsettle are unknown-kind; 20 kinds (Phase 2 adds 3); DRIVE-BRIDGE.md says 20 and documents the removal', () => {
  assert.strictEqual(Bridge.COMMAND_KINDS.length, 23, '23 command kinds (Phase 2 + migration + merge)');
  assert.ok(!Bridge.COMMAND_KINDS.includes('settle_transaction'), 'settle_transaction is not registered');
  assert.ok(!Bridge.COMMAND_KINDS.includes('unsettle_transaction'), 'unsettle_transaction is not registered');
  assert.ok(Bridge.COMMAND_KINDS.includes('add_fund_credit'), 'add_fund_credit is registered (v2.7.4)');
  assert.ok(Bridge.COMMAND_KINDS.includes('update_fund_credit'), 'update_fund_credit is registered (v2.7.4)');
  assert.ok(Bridge.COMMAND_KINDS.includes('delete_fund_credit'), 'delete_fund_credit is registered (v2.7.4)');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'u-1', kind: 'settle_transaction', args: { id: 'tx-2' } })).ok, false, 'old settle command is rejected at parse');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'u-2', kind: 'unsettle_transaction', args: { id: 'tx-2' } })).ok, false, 'old unsettle command is rejected at parse');
  const db = seedDb();
  assert.throws(() => Bridge.executeCommand(db, { kind: 'settle_transaction', args: { id: 'tx-2' } }, bridgeDeps()), e => /unknown-kind/.test(e.code || e.message), 'executing settle_transaction throws unknown-kind');
  assert.throws(() => Bridge.executeCommand(db, { kind: 'unsettle_transaction', args: { id: 'tx-2' } }, bridgeDeps()), e => /unknown-kind/.test(e.code || e.message), 'executing unsettle_transaction throws unknown-kind');
  // The bridge doc documents the removal, not the commands.
  assert.ok(!driveBridgeDoc.includes('### ৩.১৫ `settle_transaction`'), 'DRIVE-BRIDGE.md no longer documents settle_transaction as a command');
  assert.ok(!driveBridgeDoc.includes('### ৩.১৬ `unsettle_transaction`'), 'DRIVE-BRIDGE.md no longer documents unsettle_transaction as a command');
  assert.ok(driveBridgeDoc.includes('### ৩.১৯ Complete = হিসাব শেষ'), 'DRIVE-BRIDGE.md documents Complete = settlement instead');
  assert.ok(!/শুধু এই ১৬টি/.test(driveBridgeDoc), 'DRIVE-BRIDGE.md no longer says "only these 16"');
  assert.ok(/শুধু এই ২৩টি|only these 23/.test(driveBridgeDoc), 'DRIVE-BRIDGE.md says 23 commands');
  assert.ok(driveBridgeDoc.includes('### ৩.১৬ `add_fund_credit`'), 'DRIVE-BRIDGE.md documents add_fund_credit (v2.7.4)');
  assert.ok(driveBridgeDoc.includes('### ৩.১৭ `update_fund_credit`'), 'DRIVE-BRIDGE.md documents update_fund_credit (v2.7.4)');
  assert.ok(driveBridgeDoc.includes('### ৩.১৮ `delete_fund_credit`'), 'DRIVE-BRIDGE.md documents delete_fund_credit (v2.7.4)');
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
  assert.ok(appSrc.includes('profitVisible = false; lastView = view;') || appSrc.includes('marginVisible = false; profitVisible = false; lastView = view;') || appSrc.includes('marginVisible = false; profitVisible = false; profitExpanded = false; lastView = view;') || appSrc.includes('marginVisible = false; detailMarginRevealed = false; ui.showMarginColumn = false; profitVisible = false; profitExpanded = false; fundSubTab = \'loads\'; lastView = view;'), 'leaving a page hides the Additional Profit again (v2.5.7 item 8 also collapses the details)');
});

/* ---------- 3. One Completed status: no Settled pseudo-option, no edit lock ---------- */
check('status dropdown is exactly Running / Completed / Pending / Due / Carry Forward; Completed txs are NOT locked; no settled branch in the save', () => {
  const form = fnBody(appSrc, 'function txForm(tx, presetCustomerId)');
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
  assert.ok(txView.includes("['Active', 'Completed', 'Pending', 'Due', 'Carry Forward', 'Archived', 'Paused']"), 'Transactions status filter includes Phase 2 lifecycle Archived/Paused');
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
  assert.ok(renderFn.includes('const scrollTop = pageChanged ? 0 : v.scrollTop'), 'v2.8.1: page change starts at top, same-page render saves both scroll directions');
  assert.ok(renderFn.includes('v.scrollTop = scrollTop; v.scrollLeft = scrollLeft;'), 'render restores both scroll directions');
  assert.ok(renderFn.includes('refreshProofBadges().then(restoreScrollGuarded)'), 'v2.8.1: render re-applies the scroll after the badges resolve, guarded so a user scroll wins');
  const badges = fnBody(appSrc, 'async function refreshProofBadges()');
  assert.ok(badges.includes('await Promise.all(jobs);'), 'refreshProofBadges waits for all badge work before resolving');
  assert.ok(badges.includes('.catch(() => {})'), 'one failing badge does not block the others');
});

check('runIntervalCheck + handleExternalDbChange skip the render when nothing changed', () => {
  const ic = fnBody(appSrc, 'async function runIntervalCheck()');
  assert.ok(ic.includes('const beforeFp = C.dbFingerprint(db);'), 'interval check fingerprints the db before the cycle');
  assert.ok(ic.includes('if (C.dbFingerprint(db) !== beforeFp) backgroundRender();'), 'interval check renders only when the db actually changed');
  assert.ok(ic.includes('else { updateSyncPill(); updateBridgeHeader(); }'), 'unchanged cycle still updates the sync pill / bridge header in place');
  assert.ok(ic.includes("if (!ov || ov.classList.contains('hidden'))"), 'a modal still blocks the render');
  const ext = fnBody(appSrc, 'async function handleExternalDbChange()');
  assert.ok(ext.includes('C.dbFingerprint(loaded) !== C.dbFingerprint(db)'), 'external change renders only when the loaded db actually differs');
  assert.ok(ext.includes('render(); toast(t(' + "'mcp.externalChange'" + '));'), 'a real external change still renders + toasts');
});

/* ---------- 5. Profit credit against fund loads (4b) — v2.7.4 ---------- */
check('profit credit: total - applied = outstanding (derived display stays); the Bought suggestion functions are gone (v2.7.4)', () => {
  const db = seedDb();
  // $0 credit while no order is Complete (Running orders derive nothing).
  db.tx[1].status = 'Running';
  assert.deepStrictEqual(Core.profitCreditSummary(db), { total: 0, applied: 0, outstanding: 0 }, '$0 credit before any completion');
  assert.strictEqual(typeof Core.profitLoadSuggestion, 'undefined', 'profitLoadSuggestion removed in v2.7.4');
  assert.strictEqual(typeof Core.profitAppliedAmount, 'undefined', 'profitAppliedAmount removed in v2.7.4');

  completeKarim(db); // profit $8.21 (live, derived)
  assert.deepStrictEqual(Core.profitCreditSummary(db), { total: 8.21, applied: 0, outstanding: 8.21 }, 'settled profit is fully outstanding');
  // Historical profitApplied (recorded by older loads) still counts.
  db.fund.push({ id: 'f-2', date: '2026-12-08', source: 'Bkash', rate: 130, usd: 100, profitApplied: 8.21, note: '' });
  assert.deepStrictEqual(Core.profitCreditSummary(db), { total: 8.21, applied: 8.21, outstanding: 0 }, 'historical applied profit still counts');
});

check('profit credit: a new fund load adds its FULL amount (no Bought reduction); the derived credit display is untouched', () => {
  const db = seedDb();
  completeKarim(db);
  const loaded0 = Core.fundSummary(db).loaded;
  // A new load in v2.7.4 records exactly what was entered — no
  // bought-credit subtraction, no profitApplied recorded.
  db.fund.push({ id: 'f-2', date: '2026-12-08', source: 'Bkash', rate: 130, usd: 100, note: '' });
  assert.ok(approx(Core.fundSummary(db).loaded, loaded0 + 100), 'fund grows by the FULL load amount');
  assert.deepStrictEqual(Core.profitCreditSummary(db), { total: 8.21, applied: 0, outstanding: 8.21 }, 'a new load no longer consumes the credit');
  // A second load behaves the same — nothing is ever subtracted twice
  // because nothing is subtracted at load time any more.
  db.fund.push({ id: 'f-3', date: '2026-12-09', source: 'Bkash', rate: 130, usd: 50, note: '' });
  assert.ok(approx(Core.fundSummary(db).loaded, loaded0 + 150), 'fund grows by the full second load');
  assert.deepStrictEqual(Core.profitCreditSummary(db), { total: 8.21, applied: 0, outstanding: 8.21 }, 'credit display unchanged after loads');
});

check('profit credit: settlement itself never touches the fund', () => {
  const db = seedDb();
  const f0 = Core.fundSummary(db);
  completeKarim(db);
  assert.deepStrictEqual(Core.fundSummary(db), f0, 'settlement never touches the fund');
});

check('fund form (v2.7.4): no Bought field, no suggestion — Debit/Credit toggle, Credit fields, Debit keeps the purchase-log link', () => {
  const form = fnBody(appSrc, 'function fundTxnForm(r, opts)');
  assert.ok(!appSrc.includes('function fundForm('), 'old fundForm is gone (renamed fundTxnForm)');
  assert.ok(!form.includes('name="boughtUsd"'), 'no Bought ($) field any more');
  assert.ok(!form.includes('profitLoadSuggestion'), 'no bought-credit suggestion in the form');
  assert.ok(!form.includes('profitAppliedAmount'), 'no applied-amount computation in the form');
  assert.ok(!form.includes('fundCreditHint'), 'no credit hint line in the form');
  assert.ok(!form.includes('nf.profitApplied = applied'), 'new loads never record profitApplied');
  assert.ok(!form.includes("audit('fund.load'"), 'no fund.load audit any more');
  assert.ok(form.includes('name="txnKind"'), 'Debit/Credit toggle at the top of the form');
  assert.ok(form.includes("t('fund.txnDebit')"), 'Debit option labelled');
  assert.ok(form.includes("t('fund.txnCredit')"), 'Credit option labelled');
  assert.ok(form.includes('name="amountUsd"'), 'Credit form has a dollar amount field');
  assert.ok(form.includes('name="purpose"'), 'Credit form has a purpose field');
  assert.ok(form.includes("audit('fund.credit.add'"), 'adding a Credit entry is audited');
  assert.ok(form.includes("audit('fund.credit.edit'"), 'editing a Credit entry is audited');
  assert.ok(form.includes('const pid = rec.usd > 0 ? upsertPurchase(nf) : null;'), 'a Debit load still links the purchase log');
});


/* ---------- 6. i18n parity for the new strings ---------- */
check('i18n: every kept v2.5.4/v2.5.5 string exists in EN + BN; removed settle + Bought strings are gone; v2.7.4 fund strings exist', () => {
  const en = I18n.STRINGS.en, bn = I18n.STRINGS.bn;
  const keys = ['settle.additionalProfit', 'settle.additionalProfitTitle',
    'settle.completedOrders', 'settle.appliedToFund', 'settle.outstandingCredit',
    'settle.showProfit', 'settle.hideProfit'];
  for (const k of keys) {
    assert.ok(k in en, 'missing en key: ' + k);
    assert.ok(k in bn, 'missing bn key: ' + k);
    assert.ok(String(en[k]).trim().length > 0, 'empty en: ' + k);
    assert.ok(String(bn[k]).trim().length > 0, 'empty bn: ' + k);
  }
  // Removed in v2.5.5: the Reopen/Settle strings must be gone from both languages.
  // Removed in v2.7.4: the Bought ($) suggestion strings + the fund.load audit.
  for (const k of ['settle.reopen', 'settle.reopenConfirm', 'settle.reopenDone', 'settle.notSettled',
    'settle.settledNote', 'settle.expectedAdditional', 'settle.settledOrders', 'settle.settle',
    'settle.confirm', 'settle.done', 'status.Settled',
    'fund.boughtLabel', 'fund.creditAvailable', 'fund.creditHint', 'fund.creditCoversAll',
    'fund.creditZero', 'fund.creditZeroBought', 'audit.act.fund.load']) {
    assert.ok(!(k in en), 'removed key still in en: ' + k);
    assert.ok(!(k in bn), 'removed key still in bn: ' + k);
  }
  // Added in v2.7.4: the Fund Transaction / Credit / Need / Extra strings.
  for (const k of ['fund.txnType', 'fund.txnDebit', 'fund.txnCredit', 'fund.loadsSection',
    'fund.creditSection', 'fund.creditAmount', 'fund.creditPurpose', 'fund.creditPurposePh',
    'fund.creditPurposeFee', 'fund.creditPurposeLoss', 'fund.creditPurposeDecline',
    'fund.creditEmpty', 'fund.creditTotal', 'fund.needBalance', 'fund.extraBalance',
    'fund.needHint', 'fund.extraHint', 'fund.creditSaved', 'fund.creditDeleted',
    'fund.creditDelConfirm', 'fund.deleteCredit', 'fund.creditInvalid', 'fund.creditViewTitle',
    'fund.creditEdit', 'audit.act.fund.credit.add', 'audit.act.fund.credit.edit',
    'audit.act.fund.credit.delete']) {
    assert.ok(k in en, 'missing en key: ' + k);
    assert.ok(k in bn, 'missing bn key: ' + k);
    assert.ok(String(en[k]).trim().length > 0, 'empty en: ' + k);
    assert.ok(String(bn[k]).trim().length > 0, 'empty bn: ' + k);
  }
  assert.strictEqual(en['settle.additionalProfitTitle'], 'Additional Profit');
  assert.strictEqual(bn['settle.additionalProfitTitle'], 'অতিরিক্ত লাভ');
  assert.strictEqual(en['settle.completedOrders'], 'completed orders');
  assert.strictEqual(bn['settle.completedOrders'], 'টি অর্ডার সম্পন্ন');
  assert.strictEqual(en['fund.new'], 'Fund Transaction');
  assert.strictEqual(bn['fund.new'], 'ফান্ড লেনদেন');
});

console.log(`review-fixes-254 tests passed (${passed} checks)`);
