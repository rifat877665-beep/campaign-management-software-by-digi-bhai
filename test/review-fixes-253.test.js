'use strict';
/* Campaign Management Software by Digi Bhai — v2.5.3 build tests.
   Order Complete -> Profit settlement (pending-changes item 12) +
   phone UI polish (buttons + alignment) + "View Profile" button:
   1. Settlement core: a Completed tx settles to remaining $0, status
      'Settled', settledProfit = dollars - used; the leftover moves to a
      NEW Profit ledger (db.profit entries: customerId, txId, amount,
      date); profitSummary totals it; the fund is NOT touched.
   2. Non-settled maths is byte-identical (same numbers as v2.5.2).
   3. Edge cases: Running tx cannot settle (not-completed); a Due tx
      cannot settle (due, profit $0, Due stays); settling twice is a
      no-op (idempotent, one profit entry only).
   4. Bridge settle_transaction: by id and by Page name + date; unknown
      / ambiguous match errors; get_data counts include profit; sync
      collections include 'profit'.
   5. UI: Settle button (Transactions table + phone cards + profile),
      interim "Complete — হিসাব চলছে" amber badge, BLUE
      "Complete (Settled)" badge, spend 100% when settled; Add Spend /
      Set Total Spend hidden once settled; "View Profile" button on tx
      rows/cards + Dashboard recent list, opening the right customer's
      profile.
      v2.5.4 REPLACED parts of item 5 (see review-fixes-254.test.js
      for the new behaviour): profit amounts no longer render on tx
      rows/cards or in the profile (settleNote returns ''), the
      Dashboard Total Profit KPI + per-order list became ONE
      "Additional Profit" section, and the profile profit KPI card is
      gone. This file's assertions below were updated to match.
   6. i18n: every new string exists in EN + BN.
   7. Alignment: card action rows share one height/centering; toast
      sits above the FAB; no overflow at 360/320 (guards + min-width:0).
   8. Version 2.5.4 / versionCode 27 everywhere; no Portable. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const coreSrc = fs.readFileSync(path.join(SRC, 'core.js'), 'utf8');
const syncSrc = fs.readFileSync(path.join(SRC, 'sync.js'), 'utf8');
const syncFbSrc = fs.readFileSync(path.join(SRC, 'sync-firebase.js'), 'utf8');
const bridgeSrc = fs.readFileSync(path.join(SRC, 'bridge-commands.js'), 'utf8');
const driveUpdSrc = fs.readFileSync(path.join(SRC, 'drive-updater.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
const mainActivity = fs.readFileSync(path.join(REPO, 'android/app/src/main/java/com/digibhai/campaignmanager/MainActivity.java'), 'utf8');
const Core = require('../src/core.js');
const SpendImport = require('../src/spend-import.js');
const Bridge = require('../src/bridge-commands.js');
const I18n = require('../src/i18n.js');
const DU = require('../src/drive-updater.js');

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

/* ---------- 1. Settlement core maths ---------- */
check('settle: Completed tx -> remaining $0, status Settled, profit = dollars - used, Profit ledger entry', () => {
  const db = seedDb();
  const tx = db.tx[1];
  const before = Core.calcTx(tx);
  assert.strictEqual(before.status, 'Completed', 'before settle the status is Completed');
  assert.ok(approx(before.remaining, 8.2051), 'before settle remaining is $8.21 (got ' + before.remaining + ')');
  assert.strictEqual(before.settled, false);
  assert.strictEqual(before.settledProfit, 0);

  const out = Bridge.settleTransaction(db, tx, bridgeDeps());
  assert.strictEqual(out.changed, true, 'first settle changes the db');
  assert.strictEqual(out.result.profitUsd, 8.21, 'profit is the leftover $8.21');
  assert.strictEqual(out.result.status, 'Settled');
  assert.strictEqual(out.result.remainingUsd, 0);
  assert.strictEqual(out.result.transactionId, 'tx-2');
  assert.strictEqual(out.outbox.length, 2, 'both the tx and the profit row sync out');
  assert.strictEqual(out.outbox[0].type, 'tx');
  assert.strictEqual(out.outbox[0].id, 'tx-2');
  assert.strictEqual(out.outbox[1].type, 'profit');
  assert.strictEqual(out.outbox[1].id, db.profit[0].id, 'the synced profit row is the one just created');

  const after = Core.calcTx(tx);
  assert.strictEqual(after.settled, true);
  assert.strictEqual(after.settledProfit, 8.21);
  assert.strictEqual(after.remaining, 0, 'settled remaining is $0');
  assert.strictEqual(after.status, 'Settled');
  assert.strictEqual(after.used, 20, 'spend is NOT inflated to eat the leftover');
  assert.strictEqual(tx.settledAt, '2026-12-08T02:00:00.000Z');

  assert.strictEqual(db.profit.length, 1, 'exactly one Profit ledger entry');
  const p = db.profit[0];
  assert.strictEqual(p.customerId, 'c-karim');
  assert.strictEqual(p.txId, 'tx-2');
  assert.strictEqual(p.amount, 8.21);
  assert.strictEqual(p.date, '2026-11-20');
  assert.ok(p.id, 'profit entry has an id');

  const ps = Core.profitSummary(db);
  assert.strictEqual(ps.total, 8.21, 'profitSummary total');
  assert.strictEqual(ps.count, 1, 'profitSummary count');
  assert.strictEqual(ps.entries[0].txId, 'tx-2');
});

/* ---------- 2. Non-settled maths byte-identical ---------- */
check('non-settled maths unchanged: same numbers as v2.5.2 (Rahim Running tx)', () => {
  const db = seedDb();
  const k = Core.calcTx(db.tx[0]);
  // tx-1: net 7700 / 136.5 = $56.4102...; used 10 -> remaining $46.4102...
  assert.ok(approx(k.dollars, 56.4103), 'dollars ' + k.dollars);
  assert.ok(approx(k.remaining, 46.4103), 'remaining ' + k.remaining);
  assert.strictEqual(k.status, 'Active');
  assert.strictEqual(k.settled, false);
  assert.strictEqual(k.settledProfit, 0);
  const s = Core.customerSummary(db, db.customers[0]);
  assert.ok(approx(s.received, 56.4103), 'summary received');
  assert.ok(approx(s.remaining, 46.4103), 'summary remaining');
  assert.strictEqual(s.status, 'Active');
  // A settled tx contributes $0 remaining to its customer summary.
  const db2 = seedDb();
  Bridge.settleTransaction(db2, db2.tx[1], bridgeDeps());
  const s2 = Core.customerSummary(db2, db2.customers[1]);
  assert.strictEqual(s2.remaining, 0, 'settled order contributes $0 remaining');
  assert.strictEqual(s2.status, 'Settled');
  assert.ok(approx(s2.used, 20), 'settled summary still shows the real spend');
});

check('fund is NOT touched by settlement', () => {
  const db = seedDb();
  const f0 = Core.fundSummary(db);
  Bridge.settleTransaction(db, db.tx[1], bridgeDeps());
  const f1 = Core.fundSummary(db);
  assert.deepStrictEqual(f1, f0, 'fund summary identical before/after settle');
  assert.strictEqual(f1.remaining, 70, 'fund remaining still $70 (loaded 100 - used 10+20)');
});

/* ---------- 3. Edge cases ---------- */
check('settle edge: Running tx cannot settle (not-completed); Due tx cannot settle (due, profit $0)', () => {
  const db = seedDb();
  assert.throws(() => Bridge.settleTransaction(db, db.tx[0], bridgeDeps()), e => e && e.code === 'not-completed', 'Running tx throws not-completed');
  assert.strictEqual(db.profit.length, 0, 'no profit entry from a rejected settle');

  // Due: Completed but spend ran past the dollars.
  const db2 = seedDb();
  db2.tx[1].used = 30; // dollars 28.21, used 30 -> remaining -1.79
  const k = Core.calcTx(db2.tx[1]);
  assert.strictEqual(k.status, 'Due', 'overspent Completed tx shows Due');
  assert.throws(() => Bridge.settleTransaction(db2, db2.tx[1], bridgeDeps()), e => e && e.code === 'due', 'Due tx throws due');
  assert.strictEqual(db2.profit.length, 0, 'Due settle writes no profit');
  assert.strictEqual(Core.calcTx(db2.tx[1]).status, 'Due', 'tx stays Due');
  assert.strictEqual(Core.profitSummary(db2).total, 0, 'profit total stays $0');
});

check('settle is idempotent: second settle is a no-op returning the settled state', () => {
  const db = seedDb();
  const first = Bridge.settleTransaction(db, db.tx[1], bridgeDeps());
  assert.strictEqual(first.changed, true);
  const second = Bridge.settleTransaction(db, db.tx[1], bridgeDeps());
  assert.strictEqual(second.changed, false, 'second settle changes nothing');
  assert.strictEqual(second.result.alreadySettled, true);
  assert.strictEqual(second.result.profitUsd, 8.21, 'no-op returns the settled profit');
  assert.strictEqual(second.result.status, 'Settled');
  assert.deepStrictEqual(second.outbox, [], 'no-op syncs nothing');
  assert.strictEqual(db.profit.length, 1, 'still exactly one profit entry');
});

/* ---------- 4. Bridge settle_transaction ---------- */
check('bridge: settle_transaction by id and by Page name + date; unknown/ambiguous errors; get_data counts profit', () => {
  assert.ok(Bridge.COMMAND_KINDS.includes('settle_transaction'), 'settle_transaction is a known command kind');
  const okId = Bridge.parseCommandFile(JSON.stringify({ id: 's-1', kind: 'settle_transaction', args: { id: 'tx-2' } }));
  assert.strictEqual(okId.ok, true, 'settle by id parses');
  const okPage = Bridge.parseCommandFile(JSON.stringify({ id: 's-2', kind: 'settle_transaction', args: { campaign: 'Karim Store', date: '2026-11-20' } }));
  assert.strictEqual(okPage.ok, true, 'settle by Page + date parses');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 's-3', kind: 'settle_transaction', args: {} })).ok, false, 'no target rejected');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 's-4', kind: 'settle_transaction', args: { id: 'tx-2', campaign: 'Karim Store' } })).ok, false, 'both id and campaign rejected');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 's-5', kind: 'settle_transaction', args: { campaign: 'Karim Store', date: '20/11/2026' } })).ok, false, 'bad date rejected');

  const db = seedDb();
  const byId = Bridge.executeCommand(db, { kind: 'settle_transaction', args: { id: 'tx-2' } }, bridgeDeps());
  assert.strictEqual(byId.result.profitUsd, 8.21, 'bridge settle by id');
  assert.strictEqual(byId.changed, true);
  // Already settled: the same command again is a no-op, not an error.
  const again = Bridge.executeCommand(db, { kind: 'settle_transaction', args: { campaign: 'Karim Store', date: '2026-11-20' } }, bridgeDeps());
  assert.strictEqual(again.result.alreadySettled, true, 'bridge settle by Page + date finds the same tx');
  assert.strictEqual(again.changed, false);

  const db2 = seedDb();
  assert.throws(() => Bridge.executeCommand(db2, { kind: 'settle_transaction', args: { id: 'tx-nope' } }, bridgeDeps()), e => /not-found/.test(e.code || e.message), 'unknown id errors');
  assert.throws(() => Bridge.executeCommand(db2, { kind: 'settle_transaction', args: { campaign: 'No Such Page', date: '2026-11-20' } }, bridgeDeps()), e => /not-found/.test(e.code || e.message), 'unknown Page errors');
  // Ambiguous: two tx for the same Page on the same date.
  const db3 = seedDb();
  db3.tx.push({ id: 'tx-3', date: '2026-11-20', customerId: 'c-karim', page: 'Karim Store', paid: 1000, marginPct: 23, rate: 136.5, used: 1, status: 'Completed', note: '' });
  assert.throws(() => Bridge.executeCommand(db3, { kind: 'settle_transaction', args: { campaign: 'Karim Store', date: '2026-11-20' } }, bridgeDeps()), e => /multiple-tx/.test(e.code || e.message), 'ambiguous Page + date errors instead of guessing');

  const gd = Bridge.executeCommand(db, { kind: 'get_data', args: {} }, bridgeDeps());
  assert.strictEqual(gd.result.counts.profit, 1, 'get_data counts include profit');
  assert.strictEqual(gd.result.profit.length, 1, 'get_data copies the profit ledger');
});

check('sync: profit is a synced collection (sync.js + sync-firebase.js + app.js + drive-updater)', () => {
  assert.ok(/['"]profit['"]/.test(syncSrc), 'sync.js COLLECTIONS includes profit');
  assert.ok(syncFbSrc.includes("'profit'"), 'sync-firebase.js pulls/subscribes profit');
  assert.ok(appSrc.includes('profit: []'), 'app.js handleRemoteRows has a profit block');
  assert.ok(driveUpdSrc.includes('profit'), 'drive-updater buildBridgeState includes profit');
  assert.ok(coreSrc.includes('profit: []'), 'core.js defaultDb has a profit ledger');
  assert.ok(coreSrc.includes('function profitSummary'), 'core.js exports profitSummary');
});

/* ---------- 5. UI: Settle + badges + profit display ---------- */
check('spend percentage is 100% when settled (spentPctOf), normal otherwise', () => {
  const fn = eval(fnBody(appSrc, 'function spentPctOf(k)') + '; spentPctOf');
  assert.strictEqual(fn({ settled: true, dollars: 28.21, used: 20 }), 100, 'settled -> 100%');
  assert.ok(Math.abs(fn({ settled: false, dollars: 28.21, used: 20 }) - 70.89) < 0.01, 'non-settled pct ~70.89%');
  assert.strictEqual(fn({ settled: false, dollars: 0, used: 0 }), 0, 'no dollars -> 0%');
});

check('settleBadge: BLUE Settled badge, amber Settling badge, else normal badge; settleNote shows no profit amount (v2.5.4)', () => {
  const helper = fnBody(appSrc, 'function settleBadge(tx, k)');
  assert.ok(helper.includes("b-Settled"), 'Settled uses the b-Settled badge class');
  assert.ok(helper.includes("b-Settling"), 'Completed-but-unsettled uses the b-Settling badge class');
  assert.ok(helper.includes("t('settle.pendingLabel')"), 'Settling badge shows the interim label');
  assert.ok(helper.includes("t('status.Settled')"), 'Settled badge shows the Settled label');
  assert.ok(helper.includes("badge(k.status)"), 'other statuses fall back to the normal badge');
  /* v2.5.4 — profit amounts live ONLY in the Dashboard Additional
     Profit section: settleNote returns '' for every transaction. */
  const settleNote = eval(fnBody(appSrc, 'function settleNote(tx, k)') + '; settleNote');
  assert.strictEqual(settleNote({ status: 'Completed' }, { settled: true, settledProfit: 8.21, remaining: 0, status: 'Settled' }), '', 'settled tx shows no profit amount on the row');
  assert.strictEqual(settleNote({ status: 'Completed' }, { settled: false, remaining: 8.21, status: 'Completed' }), '', 'unsettled Complete tx shows no expected profit on the row');
  assert.strictEqual(settleNote({ status: 'Running' }, { settled: false, remaining: 46.41, status: 'Active' }), '', 'Running tx shows nothing');
  const can = fnBody(appSrc, 'function canSettle(tx, k)');
  assert.ok(can.includes("tx.status === 'Completed'"), 'Settle only for Completed');
  assert.ok(can.includes('!k.settled'), 'Settle only when not already settled');
  assert.ok(can.includes('-C.EPS') || can.includes('- C.EPS'), 'Due transactions cannot settle');
});

check('Settle button exists in Transactions table + phone cards + customer profile; spend buttons hide once settled', () => {
  const table = fnBody(appSrc, 'function txTable()');
  assert.ok(table.includes('data-act="settleTx"'), 'tx table has a Settle button');
  assert.ok(table.includes('canSettle(tx, k)'), 'tx table shows Settle only when it can settle');
  assert.ok(table.includes('settleBadge(tx, k)'), 'tx table shows the settle badge');
  assert.ok(table.includes('settleNote(tx, k)'), 'tx table shows the settle note');
  assert.ok(table.includes('spentPctOf(k)'), 'tx table uses the settled-aware percentage');
  assert.ok(table.includes("k.settled ? '' :"), 'tx table hides Add Spend / Set Total Spend once settled');
  const cards = fnBody(appSrc, 'function txCards()');
  assert.ok(cards.includes('data-act="settleTx"'), 'tx phone cards have a Settle button');
  assert.ok(cards.includes('settleBadge(tx, k)'), 'tx phone cards show the settle badge');
  assert.ok(cards.includes('spentBarClsOf(k)'), 'tx phone cards use the settled-aware bar');
  assert.ok(cards.includes("k.settled ? '' :"), 'tx phone cards hide the spend buttons once settled');
  const prof = fnBody(appSrc, 'function profile(id)');
  assert.ok(prof.includes('data-act="settleTx"'), 'customer profile has a Settle button');
  assert.ok(prof.includes('settleBadge(tx, k)'), 'profile tx list shows the settle badge');
  assert.ok(prof.includes("!C.calcTx(txs[0]).settled"), 'profile hides Add Spend / Set Total Spend when the latest order is settled');
  assert.ok(!prof.includes("t('settle.profitLabel')"), 'v2.5.4: profile no longer shows a profit KPI card');
  assert.ok(!prof.includes('custProfitTotal') && !prof.includes('custProfitEntries'), 'v2.5.4: profile profit vars are gone');
  assert.ok(prof.includes('data-act="unsettleTx"'), 'profile has a Reopen button for settled orders');
  assert.ok(appSrc.includes('settleTx: async'), 'settleTx action exists');
  const act = fnBody(appSrc, 'settleTx: async');
  assert.ok(act.includes("t('settle.confirm')"), 'settle asks for confirmation first');
  assert.ok(act.includes('BridgeCmd.settleTransaction'), 'UI settle uses the same pure logic as the bridge');
  assert.ok(act.includes("audit('tx.settle'"), 'settle is audited');
});

check('Dashboard shows ONE Additional Profit section (v2.5.4), no Total Profit KPI/list', () => {
  const dash = fnBody(appSrc, 'function viewDashboard(v, top)');
  assert.ok(!dash.includes("t('settle.totalProfit')"), 'v2.5.4: Total Profit KPI card is gone');
  assert.ok(!dash.includes("t('settle.profitListTitle')"), 'v2.5.4: standalone profit list is gone');
  assert.ok(dash.includes("t('settle.additionalProfitTitle')"), 'Dashboard has the Additional Profit section');
  assert.ok(dash.includes("t('settle.additionalProfit')"), 'section shows the total additional profit');
  assert.ok(dash.includes("t('settle.appliedToFund')"), 'section shows profit already applied to the fund');
  assert.ok(dash.includes("t('settle.outstandingCredit')"), 'section shows the outstanding credit');
  assert.ok(dash.includes("t('settle.expectedAdditional')"), 'section shows the expected (not yet settled) line');
  assert.ok(dash.includes("t('settle.settledOrders')"), 'section counts settled orders');
  assert.ok(dash.includes('C.profitSummary(db)'), 'Dashboard reads the Profit ledger');
  assert.ok(dash.includes('C.profitCreditSummary(db)'), 'Dashboard reads the profit credit');
  assert.ok(dash.includes('data-act="toggleProfit"'), 'section has its own eye toggle');
  assert.ok(dash.includes('profitVisible'), 'section amounts are masked by default');
});

check('"View Profile" button on tx rows/cards + Dashboard recent list, opening the right customer', () => {
  assert.ok(appSrc.includes('profile: d => profile(d.id)'), 'profile action opens profile(d.id)');
  const table = fnBody(appSrc, 'function txTable()');
  assert.ok(table.includes('data-act="profile" data-id="${tx.customerId}"'), 'tx table row has a View Profile button for its customer');
  assert.ok(table.includes("t('common.viewProfile')"), 'tx table button is labelled View Profile');
  const cards = fnBody(appSrc, 'function txCards()');
  assert.ok(cards.includes('data-act="profile" data-id="${tx.customerId}"'), 'tx phone card has a View Profile button for its customer');
  const dash = fnBody(appSrc, 'function viewDashboard(v, top)');
  const vpCount = (dash.match(/data-act="profile" data-id="\$\{tx\.customerId\}"/g) || []).length;
  assert.ok(vpCount >= 2, 'Dashboard recent list has View Profile in both the PC table and the phone list (found ' + vpCount + ')');
  assert.ok(dash.includes('settleBadge(tx, k)'), 'Dashboard recent list shows the settle badge');
  // The click dispatch passes the button's dataset to the action, so
  // data-id="${tx.customerId}" + profile: d => profile(d.id) opens
  // exactly that transaction's customer — not the first customer.
  assert.ok(appSrc.includes("actions[a.dataset.act](a.dataset, a)"), 'click dispatch passes the dataset to the action');
});

check('customer cards/table hide spend buttons when the latest order is settled (new order instead)', () => {
  const cards = fnBody(appSrc, 'function custCards()');
  assert.ok(cards.includes('C.calcTx(lt).settled'), 'customer cards check whether the latest tx is settled');
  assert.ok(cards.includes("data-act=\"newTx\""), 'settled customer card offers a new transaction instead');
  const table = fnBody(appSrc, 'function custTable()');
  assert.ok(table.includes('!C.calcTx(lt).settled'), 'customer table hides spend buttons for settled latest orders');
});

/* ---------- 6. i18n parity for the new strings ---------- */
check('i18n: every new string exists in EN + BN and is non-empty', () => {
  const en = I18n.STRINGS.en, bn = I18n.STRINGS.bn;
  const keys = ['settle.settle', 'settle.pendingLabel', 'settle.profitLabel', 'settle.expectedProfit',
    'settle.confirm', 'settle.done', 'settle.dueCannot', 'settle.notCompleted', 'settle.alreadySettled',
    'settle.totalProfit', 'settle.settledOrders', 'settle.profitListTitle', 'settle.noProfit',
    'common.viewProfile', 'status.Settled'];
  for (const k of keys) {
    assert.ok(k in en, 'missing en key: ' + k);
    assert.ok(k in bn, 'missing bn key: ' + k);
    assert.ok(String(en[k]).trim().length > 0, 'empty en: ' + k);
    assert.ok(String(bn[k]).trim().length > 0, 'empty bn: ' + k);
  }
  assert.strictEqual(en['settle.pendingLabel'], 'Complete — Calculating');
  assert.strictEqual(bn['settle.pendingLabel'], 'সম্পন্ন — হিসাব চলছে');
  assert.strictEqual(en['status.Settled'], 'Complete (Settled)');
  assert.strictEqual(bn['status.Settled'], 'সম্পন্ন (হিসাব শেষ)'); /* v2.5.4 — BN wording fixed */
  // The {profit} placeholder must survive in both languages.
  assert.ok(en['settle.confirm'].includes('{profit}') && bn['settle.confirm'].includes('{profit}'), 'confirm keeps the {profit} placeholder');
});

/* ---------- 7. CSS: blue Settled badge, amber Settling, alignment, toast above FAB ---------- */
check('CSS: BLUE Settled badge, amber Settling badge, settle-note, aligned card actions, toast above FAB', () => {
  assert.ok(cssSrc.includes('.b-Settled{background:#dbeafe;color:#1d4ed8}'), 'Settled badge is BLUE');
  assert.ok(cssSrc.includes('.b-Settling{background:#fff1d6;color:#9a6200}'), 'Settling badge is amber');
  assert.ok(cssSrc.includes('.settle-note{'), 'settle-note style exists');
  // Card action rows: one consistent alignment (same height, centred labels/icons).
  assert.ok(cssSrc.includes('.pc-actions{display:flex;gap:8px;margin-top:10px;align-items:center}'), 'pc-actions rows are vertically aligned');
  assert.ok(cssSrc.includes('.pc-actions .btn{flex:1;min-height:44px;padding:8px 6px;font-size:13.5px;min-width:0;display:inline-flex;align-items:center;justify-content:center'), 'pc-actions buttons share one height with centred content');
  assert.ok(cssSrc.includes('.pc-actions .btn.icon-only{flex:0 0 auto;min-width:44px;width:44px'), 'icon-only buttons in card rows stay fixed 44px');
  // Toast never covers the FAB (56px above the nav) on phones.
  assert.ok(cssSrc.includes('.toast{bottom:calc(60px + env(safe-area-inset-bottom) + 16px + 56px + 12px)}'), 'phone toast sits above the FAB');
  // Narrow viewports: nothing can push the app sideways.
  assert.ok(cssSrc.includes('overflow-x:hidden') && cssSrc.includes('overflow-x:clip'), 'overflow-x guards present (360/320px)');
  assert.ok(cssSrc.includes('min-width:0'), 'flex children can shrink (no overflow from long names)');
});

/* ---------- 8. Version 2.5.4 / versionCode 27 everywhere; no Portable ---------- */
check('version 2.5.4 / versionCode 27 stamped everywhere; no Portable', () => {
  assert.strictEqual(pkg.version, '2.5.4', 'package.json version');
  assert.strictEqual(DU.APP_VERSION, '2.5.4', 'drive-updater APP_VERSION');
  assert.strictEqual(DU.APP_VERSION_CODE, 27, 'drive-updater APP_VERSION_CODE');
  assert.ok(/versionCode 27\b/.test(gradle), 'build.gradle versionCode 27');
  assert.ok(/versionName "2\.5\.4"/.test(gradle), 'build.gradle versionName 2.5.4');
  assert.ok(mainActivity.includes('?v=2.5.4'), 'MainActivity error.html ?v=2.5.4');
  assert.ok(htmlSrc.includes('Version 2.5.4'), 'index.html verTxt 2.5.4');
  assert.ok(appSrc.includes("DriveUpdater ? DriveUpdater.APP_VERSION : '2.5.4'"), 'app.js fallback version 2.5.4');
  assert.ok(!/2\.5\.2/.test(appSrc.replace(/v2\.5\.2/g, '')), 'no bare 2.5.2 version stamp left in app.js (comments aside)');
  assert.ok(!/portable/i.test(pkg.scripts && JSON.stringify(pkg.scripts) || ''), 'no Portable in package scripts');
});

console.log(`review-fixes-253 tests passed (${passed} checks)`);
