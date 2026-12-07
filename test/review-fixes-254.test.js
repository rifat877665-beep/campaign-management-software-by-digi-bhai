'use strict';
/* Campaign Management Software by Digi Bhai — v2.5.4 build tests.
   Reopen ("আবার খুলুন") + two Complete options + Additional Profit +
   profit credit against fund loads + scroll/refresh glitch fix:
   1. Unsettle (pure + bridge): removes ALL profit entries for the tx,
      clears settled/settledProfit, status back to 'Completed',
      remaining = dollars - used, spend % back to the real value, fund
      NEVER touched; idempotent no-op when not settled; Due cannot
      settle and reopening a Due tx is a no-op; removed profit rows
      come back as tombstones.
   2. Additional Profit: profitSummary unchanged; no profit amount
      renders in tx rows/cards or the profile (settleNote returns '');
      Dashboard has ONE Additional Profit section (total + applied +
      outstanding + expected line, eye-masked); profile profit KPI card
      is gone; margin KPI / profitOf untouched.
   3. Status dropdown gains the 'Settled' PSEUDO-option (Settle flow
      with profit confirmation; cancel saves nothing); settled txs get
      disabled status + money fields in the edit form and a Reopen
      button; the save handler preserves a settled tx's status + money
      fields; Transactions status filter gains 'Settled'.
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
      applied; $0 credit changes nothing. */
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
function settleKarim(db) {
  return Bridge.settleTransaction(db, db.tx[1], bridgeDeps());
}

/* ---------- 1a. Unsettle core: restores everything, fund untouched ---------- */
check('unsettle: removes the profit entry, clears the flag, restores remaining/status, fund untouched', () => {
  const db = seedDb();
  const f0 = Core.fundSummary(db);
  settleKarim(db);
  assert.strictEqual(db.profit.length, 1, 'one profit entry after settle');
  assert.strictEqual(Core.calcTx(db.tx[1]).status, 'Settled');
  const profitId = db.profit[0].id;

  const out = Bridge.unsettleTransaction(db, db.tx[1], bridgeDeps());
  assert.strictEqual(out.changed, true, 'first unsettle changes the db');
  assert.strictEqual(out.result.alreadyUnsettled, false);
  assert.strictEqual(out.result.profitUsd, 8.21, 'the removed profit is reported');
  assert.strictEqual(out.result.removedProfitEntries, 1, 'one profit entry removed');
  assert.strictEqual(out.result.status, 'Completed', 'status goes back to Complete (just) — never anywhere else');
  assert.ok(approx(out.result.remainingUsd, 8.21), 'remaining comes back ($8.21)');
  assert.strictEqual(out.outbox.length, 1, 'the tx syncs out');
  assert.strictEqual(out.outbox[0].type, 'tx');
  assert.strictEqual(out.tombstones.length, 1, 'the removed profit row syncs out as a tombstone');
  assert.strictEqual(out.tombstones[0].type, 'profit');
  assert.strictEqual(out.tombstones[0].id, profitId, 'tombstone carries the removed profit id');

  assert.strictEqual(db.profit.length, 0, 'Profit ledger is empty again');
  const tx = db.tx[1];
  assert.strictEqual(tx.settled, undefined, 'settled flag cleared');
  assert.strictEqual(tx.settledProfit, undefined, 'settledProfit cleared');
  assert.strictEqual(tx.settledAt, undefined, 'settledAt cleared');
  assert.strictEqual(tx.status, 'Completed', 'stored status stayed Completed throughout');
  const k = Core.calcTx(tx);
  assert.strictEqual(k.settled, false);
  assert.strictEqual(k.settledProfit, 0);
  assert.ok(approx(k.remaining, 8.2051), 'remaining is dollars - used again');
  assert.strictEqual(k.status, 'Completed', 'calcTx returns Completed again');
  assert.strictEqual(k.used, 20, 'spend was never inflated');
  assert.deepStrictEqual(Core.fundSummary(db), f0, 'fund identical before settle and after unsettle');
  assert.strictEqual(Core.profitSummary(db).total, 0, 'profitSummary total back to $0');
  // Settle again after reopening works — the round trip is repeatable.
  const again = settleKarim(db);
  assert.strictEqual(again.changed, true, 'can settle again after reopening');
  assert.strictEqual(again.result.profitUsd, 8.21);
  assert.strictEqual(db.profit.length, 1, 'exactly one profit entry again');
});

check('unsettle removes ALL profit entries for the tx (not just the first)', () => {
  const db = seedDb();
  settleKarim(db);
  db.profit.push({ id: 'p-extra', customerId: 'c-karim', txId: 'tx-2', amount: 1.5, date: '2026-11-20', createdAt: '2026-12-08T02:00:00.000Z' });
  assert.strictEqual(db.profit.length, 2, 'two profit entries for the same tx');
  const out = Bridge.unsettleTransaction(db, db.tx[1], bridgeDeps());
  assert.strictEqual(out.changed, true);
  assert.strictEqual(out.result.removedProfitEntries, 2, 'both entries removed');
  assert.strictEqual(out.tombstones.length, 2, 'both rows tombstoned');
  assert.strictEqual(db.profit.length, 0, 'no profit entries left for the tx');
});

check('unsettle is idempotent: not-settled tx is a no-op; Due tx cannot settle and reopening it is a no-op', () => {
  const db = seedDb();
  const out = Bridge.unsettleTransaction(db, db.tx[1], bridgeDeps());
  assert.strictEqual(out.changed, false, 'unsettling a never-settled tx changes nothing');
  assert.strictEqual(out.result.alreadyUnsettled, true);
  assert.strictEqual(out.result.status, 'Completed');
  assert.deepStrictEqual(out.outbox, [], 'no-op syncs nothing');
  assert.deepStrictEqual(out.tombstones, [], 'no-op tombstones nothing');
  assert.strictEqual(db.profit.length, 0);

  // Second unsettle after a settle+unsettle round trip is also a no-op.
  settleKarim(db);
  Bridge.unsettleTransaction(db, db.tx[1], bridgeDeps());
  const out2 = Bridge.unsettleTransaction(db, db.tx[1], bridgeDeps());
  assert.strictEqual(out2.changed, false);
  assert.strictEqual(out2.result.alreadyUnsettled, true);

  // Due: Completed but overspent — settle throws, unsettle is a no-op.
  const db2 = seedDb();
  db2.tx[1].used = 30; // dollars 28.21, used 30 -> remaining -1.79, Due
  assert.strictEqual(Core.calcTx(db2.tx[1]).status, 'Due');
  assert.throws(() => Bridge.settleTransaction(db2, db2.tx[1], bridgeDeps()), e => e && e.code === 'due', 'Due tx cannot settle');
  const out3 = Bridge.unsettleTransaction(db2, db2.tx[1], bridgeDeps());
  assert.strictEqual(out3.changed, false, 'reopening a Due tx is a no-op (it was never settled)');
  assert.strictEqual(out3.result.alreadyUnsettled, true);
  assert.strictEqual(Core.calcTx(db2.tx[1]).status, 'Due', 'tx stays Due');
});

/* ---------- 1b. Bridge unsettle_transaction ---------- */
check('bridge: unsettle_transaction is the 16th kind; by id and by Page + date; unknown/ambiguous errors', () => {
  assert.strictEqual(Bridge.COMMAND_KINDS.length, 16, '16 command kinds');
  assert.ok(Bridge.COMMAND_KINDS.includes('unsettle_transaction'), 'unsettle_transaction is registered');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'u-1', kind: 'unsettle_transaction', args: { id: 'tx-2' } })).ok, true, 'unsettle by id parses');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'u-2', kind: 'unsettle_transaction', args: { campaign: 'Karim Store', date: '2026-11-20' } })).ok, true, 'unsettle by Page + date parses');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'u-3', kind: 'unsettle_transaction', args: {} })).ok, false, 'no target rejected');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'u-4', kind: 'unsettle_transaction', args: { id: 'tx-2', campaign: 'Karim Store' } })).ok, false, 'id + campaign without date rejected (date required with a campaign)');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'u-5', kind: 'unsettle_transaction', args: { campaign: 'Karim Store', date: '20/11/2026' } })).ok, false, 'bad date rejected');

  const db = seedDb();
  settleKarim(db);
  const byId = Bridge.executeCommand(db, { kind: 'unsettle_transaction', args: { id: 'tx-2' } }, bridgeDeps());
  assert.strictEqual(byId.result.profitUsd, 8.21, 'bridge unsettle by id removes the profit');
  assert.strictEqual(byId.changed, true);
  assert.strictEqual(byId.tombstones.length, 1, 'bridge unsettle returns the profit tombstone');
  assert.strictEqual(db.profit.length, 0);
  // Already reopened: the same command again is a no-op, not an error.
  const again = Bridge.executeCommand(db, { kind: 'unsettle_transaction', args: { campaign: 'Karim Store', date: '2026-11-20' } }, bridgeDeps());
  assert.strictEqual(again.result.alreadyUnsettled, true, 'bridge unsettle by Page + date finds the same tx');
  assert.strictEqual(again.changed, false);

  const db2 = seedDb();
  assert.throws(() => Bridge.executeCommand(db2, { kind: 'unsettle_transaction', args: { id: 'tx-nope' } }, bridgeDeps()), e => /not-found/.test(e.code || e.message), 'unknown id errors');
  assert.throws(() => Bridge.executeCommand(db2, { kind: 'unsettle_transaction', args: { campaign: 'No Such Page', date: '2026-11-20' } }, bridgeDeps()), e => /not-found/.test(e.code || e.message), 'unknown Page errors');
  // Ambiguous: two tx for the same Page on the same date.
  const db3 = seedDb();
  db3.tx.push({ id: 'tx-3', date: '2026-11-20', customerId: 'c-karim', page: 'Karim Store', paid: 1000, marginPct: 23, rate: 136.5, used: 1, status: 'Completed', note: '' });
  assert.throws(() => Bridge.executeCommand(db3, { kind: 'unsettle_transaction', args: { campaign: 'Karim Store', date: '2026-11-20' } }, bridgeDeps()),
    e => /multiple-tx/.test(e.code || e.message) && /unsettle by transaction id instead/.test(e.message || ''), 'ambiguous Page + date errors instead of guessing');
  // The bridge doc documents BOTH settle and unsettle commands.
  assert.ok(driveBridgeDoc.includes('### ৩.১৫ `settle_transaction`'), 'DRIVE-BRIDGE.md documents settle_transaction');
  assert.ok(driveBridgeDoc.includes('### ৩.১৬ `unsettle_transaction`'), 'DRIVE-BRIDGE.md documents unsettle_transaction');
  assert.ok(!/শুধু এই ১৪টি/.test(driveBridgeDoc), 'DRIVE-BRIDGE.md no longer says "only these 14"');
  assert.ok(/শুধু এই ১৬টি/.test(driveBridgeDoc), 'DRIVE-BRIDGE.md says 16 commands');
});

/* ---------- 2. Additional Profit: no profit amounts outside the Dashboard section ---------- */
check('Additional Profit: profitSummary unchanged; settleNote returns empty; no profit amount in rows/cards/profile', () => {
  const db = seedDb();
  settleKarim(db);
  const ps = Core.profitSummary(db);
  assert.strictEqual(ps.total, 8.21, 'profitSummary total unchanged');
  assert.strictEqual(ps.count, 1, 'profitSummary count unchanged');

  const settleNote = eval(fnBody(appSrc, 'function settleNote(tx, k)') + '; settleNote');
  assert.strictEqual(settleNote({ status: 'Completed' }, { settled: true, settledProfit: 8.21, remaining: 0, status: 'Settled' }), '', 'settled row shows no profit amount');
  assert.strictEqual(settleNote({ status: 'Completed' }, { settled: false, remaining: 8.21, status: 'Completed' }), '', 'Complete-but-unsettled row shows no expected profit');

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

check('Dashboard Additional Profit section: total + applied + outstanding + expected, eye-masked', () => {
  const dash = fnBody(appSrc, 'function viewDashboard(v, top)');
  for (const k of ['settle.additionalProfitTitle', 'settle.additionalProfit', 'settle.appliedToFund', 'settle.outstandingCredit', 'settle.expectedAdditional', 'settle.settledOrders']) {
    assert.ok(dash.includes("t('" + k + "')"), 'Dashboard section uses ' + k);
  }
  // The eye toggle picks its label dynamically (t(profitVisible ? ...)).
  assert.ok(dash.includes("'settle.showProfit'") && dash.includes("'settle.hideProfit'"), 'Dashboard eye toggle uses the show/hide profit labels');
  assert.ok(dash.includes('C.profitCreditSummary(db)'), 'section reads the profit credit');
  assert.ok(dash.includes('expectedAdditional'), 'section computes the expected (not yet settled) leftover');
  assert.ok(dash.includes("k.settled || k.status === 'Due'"), 'expected line skips settled and Due orders');
  assert.ok(dash.includes('profitVisible'), 'section amounts are masked by default');
  assert.ok(dash.includes('masked-val'), 'masked amounts use the masked-val class');
  assert.ok(appSrc.includes('toggleProfit: () => { profitVisible = !profitVisible; render(); }'), 'toggleProfit flips profitVisible like toggleMargin');
  assert.ok(appSrc.includes('profitVisible = false; lastView = view;') || appSrc.includes('marginVisible = false; profitVisible = false; lastView = view;'), 'leaving a page hides the Additional Profit again');
});

/* ---------- 3. Two Complete options + settled-edit lock ---------- */
check('status dropdown gains the Settled pseudo-option; settled txs get disabled fields + a Reopen button; save preserves a settled tx', () => {
  const form = fnBody(appSrc, 'function txForm(tx)');
  assert.ok(form.includes("['Running', 'Completed', 'Pending', 'Due', 'Settled']"), 'dropdown options are Running, Completed, Pending, Due, Settled');
  assert.ok(form.includes("const statusVal = isSettled ? 'Settled' : v.status;"), 'a settled tx shows Settled selected');
  assert.ok(form.includes("const dis = isSettled ? 'disabled' : '';"), 'settled txs disable the fields');
  assert.ok(form.includes("t('settle.settledNote')"), 'settled form shows the Reopen note');
  assert.ok(form.includes('data-act="unsettleTx"'), 'settled form has a Reopen button');
  // Save handler: settled tx keeps its status + money fields.
  assert.ok(form.includes('rec.status = tx.status; rec.paid = +tx.paid || 0;'), 'save preserves a settled tx status + money fields');
  assert.ok(form.includes('rec.marginPct = +tx.marginPct || 0; rec.used = +tx.used || 0;'), 'save preserves margin + used too');
  // Save handler: picking Settled runs the Settle flow with confirmation; cancel saves nothing.
  assert.ok(form.includes("if (d.status === 'Settled')"), 'Settled pick is handled in the save');
  assert.ok(form.includes("t('settle.confirm')"), 'Settled pick asks the profit confirmation');
  assert.ok(form.includes('BridgeCmd.settleTransaction'), 'Settled pick uses the same Settle flow as the button');
  assert.ok(form.includes("if (!(await confirmBox(t('settle.confirm')"), 'cancelling the confirmation returns false (saves nothing)');
  assert.ok(form.includes("audit('tx.settle'"), 'Settled pick audits the settle');
  // The Settle button itself is unchanged (same flow, same confirmation).
  const act = fnBody(appSrc, 'settleTx: async');
  assert.ok(act.includes("t('settle.confirm')"), 'Settle button still confirms with the profit amount');
  // Transactions status filter gains Settled.
  const txView = fnBody(appSrc, 'function viewTx(v, top)');
  assert.ok(txView.includes("['Active', 'Completed', 'Pending', 'Due', 'Settled']"), 'Transactions status filter includes Settled');
  // Reopen button everywhere the Settle button appears.
  for (const fn of ['function txTable()', 'function txCards()', 'function profile(id)']) {
    assert.ok(fnBody(appSrc, fn).includes('data-act="unsettleTx"'), fn + ' has a Reopen button');
  }
  // unsettleTx action: confirm with the profit amount, tombstones, audit, closes a stale modal.
  const un = fnBody(appSrc, 'unsettleTx: async');
  assert.ok(un.includes("t('settle.reopenConfirm')"), 'Reopen confirms with the profit amount');
  assert.ok(un.includes('BridgeCmd.unsettleTransaction'), 'Reopen uses the pure unsettle logic');
  assert.ok(un.includes('Sync.markDeleted'), 'removed profit rows become sync tombstones');
  assert.ok(un.includes("audit('tx.unsettle'"), 'Reopen is audited');
  assert.ok(un.includes("t('settle.notSettled')"), 'Reopen on a non-settled tx toasts already-not-settled');
  assert.ok(un.includes('closeModal()'), 'Reopen closes a stale open modal');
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
  const prof = seedDb(); prof.profit.push({ id: 'p-1', customerId: 'c-karim', txId: 'tx-2', amount: 8.21, date: '2026-11-20' });
  assert.notStrictEqual(Core.dbFingerprint(prof), fp0, 'a profit ledger change changes the fingerprint');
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
  assert.deepStrictEqual(Core.profitCreditSummary(db), { total: 0, applied: 0, outstanding: 0 }, '$0 credit before any settlement');
  assert.strictEqual(Core.profitLoadSuggestion(db, 100).suggestedAdd, 100, '$0 credit changes nothing (suggested = bought)');
  assert.strictEqual(Core.profitAppliedAmount(db, 100, 100), 0, '$0 credit applies nothing');

  settleKarim(db); // profit $8.21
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
  settleKarim(db);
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
  settleKarim(db);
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
check('i18n: every new v2.5.4 string exists in EN + BN and is non-empty', () => {
  const en = I18n.STRINGS.en, bn = I18n.STRINGS.bn;
  const keys = ['settle.reopen', 'settle.reopenConfirm', 'settle.reopenDone', 'settle.notSettled',
    'settle.settledNote', 'settle.additionalProfit', 'settle.additionalProfitTitle',
    'settle.expectedAdditional', 'settle.appliedToFund', 'settle.outstandingCredit',
    'settle.showProfit', 'settle.hideProfit',
    'fund.boughtLabel', 'fund.creditAvailable', 'fund.creditHint', 'fund.creditCoversAll',
    'audit.act.tx.settle', 'audit.act.tx.unsettle', 'audit.act.fund.load'];
  for (const k of keys) {
    assert.ok(k in en, 'missing en key: ' + k);
    assert.ok(k in bn, 'missing bn key: ' + k);
    assert.ok(String(en[k]).trim().length > 0, 'empty en: ' + k);
    assert.ok(String(bn[k]).trim().length > 0, 'empty bn: ' + k);
  }
  assert.strictEqual(en['settle.reopen'], 'Reopen');
  assert.strictEqual(bn['settle.reopen'], 'আবার খুলুন');
  assert.strictEqual(bn['settle.settledNote'], 'Settled — বদলাতে চাইলে Reopen চাপুন');
  assert.strictEqual(en['settle.additionalProfitTitle'], 'Additional Profit');
  assert.strictEqual(bn['settle.additionalProfitTitle'], 'অতিরিক্ত লাভ');
  // The {profit} / {credit} placeholders must survive in both languages.
  assert.ok(en['settle.reopenConfirm'].includes('{profit}') && bn['settle.reopenConfirm'].includes('{profit}'), 'reopen confirm keeps the {profit} placeholder');
  assert.ok(bn['settle.reopenConfirm'].includes('এই লেনদেনটা আবার খুলে দিলে'), 'reopen confirm uses the user’s Bangla wording');
  assert.ok(en['settle.reopenDone'].includes('{profit}') && bn['settle.reopenDone'].includes('{profit}'), 'reopen done keeps the {profit} placeholder');
  assert.ok(en['fund.creditAvailable'].includes('{credit}') && bn['fund.creditAvailable'].includes('{credit}'), 'credit line keeps the {credit} placeholder');
  assert.ok(en['fund.creditHint'].includes('{bought}') && en['fund.creditHint'].includes('{suggested}'), 'credit hint keeps its placeholders');
  assert.ok(en['fund.creditCoversAll'].includes('{remaining}') && bn['fund.creditCoversAll'].includes('{remaining}'), 'covers-all line keeps the {remaining} placeholder');
});

console.log(`review-fixes-254 tests passed (${passed} checks)`);
