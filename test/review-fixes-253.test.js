'use strict';
/* Campaign Management Software by Digi Bhai — v2.5.5 build tests.
   Complete IS the settlement (live Additional Profit — pending-changes
   v2.5.5 item 1) + phone UI polish (buttons + alignment) + "View
   Profile" button:
   1. Live settlement core: a Completed tx shows remaining $0, status
      'Completed', usedShown = full dollars, additionalProfit =
      dollars - used; profitSummary is DERIVED (no db.profit ledger
      any more); the fund is NOT touched.
   2. Non-settled maths is byte-identical (same numbers as v2.5.2).
   3. Edge cases: a Due tx (Completed but overspent) shows Due, profit
      $0, usedShown = real used; changing status back to Running
      restores the normal accounting automatically (no Unsettle).
   4. Bridge: settle_transaction / unsettle_transaction are GONE
      (unknown-kind); get_data returns the derived additionalProfit
      and no profit ledger; sync collections no longer include
      'profit'.
   5. UI: NO Settle/Reopen button anywhere (Transactions table + phone
      cards + profile); spend buttons ALWAYS shown; spend 100% when
      Completed (usedShown); BLUE "Completed" badge; "View Profile"
      button on tx rows/cards + Dashboard recent list, opening the
      right customer's profile.
      v2.5.5 REPLACED the v2.5.3/v2.5.4 settle model (this file's
      assertions were rewritten to the live model): no Settle button,
      no Settled status, no Profit ledger, no settle/unsettle bridge
      commands, no "expected (not yet settled)" Dashboard line, no
      Settled pseudo-option in the status dropdown.
   6. i18n: the kept strings exist in EN + BN; the removed settle
      strings are gone.
   7. Alignment: card action rows share one height/centering; toast
      sits above the FAB; no overflow at 360/320 (guards + min-width:0).
   8. Version 2.7.5 / versionCode 41 everywhere; no Portable. */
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
   used $20 -> leftover $8.2051... -> live additional profit $8.21. */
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

/* ---------- 1. Live settlement core maths ---------- */
check('complete IS the settlement: Completed tx -> remaining $0, status Completed, usedShown = full dollars, profit = dollars - used, derived profitSummary, no ledger', () => {
  const db = seedDb();
  const tx = db.tx[1];
  const k = Core.calcTx(tx);
  assert.strictEqual(k.status, 'Completed', 'Completed status');
  assert.strictEqual(k.remaining, 0, 'Completed remaining is $0');
  assert.ok(approx(k.usedShown, 28.2051), 'usedShown is the full received dollars (got ' + k.usedShown + ')');
  assert.strictEqual(k.used, 20, 'used stays the real Meta spend (not inflated to eat the leftover)');
  assert.ok(approx(k.additionalProfit, 8.2051), 'live additional profit is dollars - used');
  assert.strictEqual(k.complete, true);
  assert.strictEqual(k.settled, undefined, 'no settled flag any more');
  assert.strictEqual(k.settledProfit, undefined, 'no settledProfit snapshot any more');

  assert.strictEqual('profit' in db, false, 'defaultDb has no profit ledger');
  const ps = Core.profitSummary(db);
  assert.strictEqual(ps.total, 8.21, 'profitSummary total (derived)');
  assert.strictEqual(ps.count, 1, 'profitSummary count');
  assert.deepStrictEqual(ps.entries[0], { id: 'tx-2', customerId: 'c-karim', txId: 'tx-2', amount: 8.21, date: '2026-11-20' });

  // The customer summary: $0 remaining, status Completed, real spend kept.
  const s = Core.customerSummary(db, db.customers[1]);
  assert.strictEqual(s.remaining, 0, 'Completed order contributes $0 remaining');
  assert.strictEqual(s.status, 'Completed');
  assert.ok(approx(s.used, 20), 'customer summary still shows the real spend');
  assert.ok(approx(s.received, 28.2051), 'customer summary received is the full dollars');

  // Migration: an old v2.5.4 settled tx becomes a plain Completed order.
  const old = seedDb();
  old.tx[1].settled = true; old.tx[1].settledProfit = 8.21; old.tx[1].settledAt = '2026-12-08T10:16:00.000Z';
  old.profit = [{ id: 'p-1', customerId: 'c-karim', txId: 'tx-2', amount: 8.21, date: '2026-11-20' }];
  Core.ensure(old);
  assert.strictEqual(old.tx[1].status, 'Completed', 'migrated tx stays Completed');
  assert.strictEqual('settled' in old.tx[1], false, 'settled flag dropped');
  assert.strictEqual('settledProfit' in old.tx[1], false, 'settledProfit dropped');
  assert.strictEqual('settledAt' in old.tx[1], false, 'settledAt dropped');
  assert.strictEqual('profit' in old, false, 'old profit ledger deleted');
  assert.strictEqual(Core.profitSummary(old).total, 8.21, 'derived profit after migration is the same $8.21');
});

/* ---------- 2. Non-settled maths byte-identical ---------- */
check('non-settled maths unchanged: same numbers as v2.5.2 (Rahim Running tx)', () => {
  const db = seedDb();
  const k = Core.calcTx(db.tx[0]);
  // tx-1: net 7700 / 136.5 = $56.4102...; used 10 -> remaining $46.4102...
  assert.ok(approx(k.dollars, 56.4103), 'dollars ' + k.dollars);
  assert.ok(approx(k.remaining, 46.4103), 'remaining ' + k.remaining);
  assert.strictEqual(k.status, 'Active');
  assert.strictEqual(k.usedShown, 10, 'Running usedShown is the real spend');
  assert.strictEqual(k.additionalProfit, 0, 'Running tx has no additional profit');
  assert.strictEqual(k.settled, undefined);
  const s = Core.customerSummary(db, db.customers[0]);
  assert.ok(approx(s.received, 56.4103), 'summary received');
  assert.ok(approx(s.remaining, 46.4103), 'summary remaining');
  assert.strictEqual(s.status, 'Active');
});

check('fund is NOT touched by settlement', () => {
  const db = seedDb();
  const f0 = Core.fundSummary(db);
  // No settle action exists any more — the fund must be identical whether
  // the tx is Running or Completed (settlement is a display derivation).
  const db2 = seedDb();
  db2.tx[1].status = 'Running';
  const f1 = Core.fundSummary(db2);
  assert.deepStrictEqual(f1, f0, 'fund summary identical for Running vs Completed');
  assert.strictEqual(f1.remaining, 70, 'fund remaining still $70 (loaded 100 - used 10+20)');
});

/* ---------- 3. Edge cases ---------- */
check('due: Completed but overspent shows Due, profit $0, usedShown = real used; back to Running restores normal accounting', () => {
  // Due: Completed but spend ran past the dollars.
  const db2 = seedDb();
  db2.tx[1].used = 30; // dollars 28.21, used 30 -> remaining -1.79
  const k = Core.calcTx(db2.tx[1]);
  assert.strictEqual(k.status, 'Due', 'overspent Completed tx shows Due');
  assert.strictEqual(k.additionalProfit, 0, 'Due profit is $0');
  assert.strictEqual(k.usedShown, 30, 'Due usedShown is the real used (not the dollars)');
  assert.ok(approx(k.remaining, -1.7949), 'Due remaining is negative');
  assert.strictEqual(Core.profitSummary(db2).total, 0, 'profit total stays $0');

  // Back to Running: normal accounting comes back automatically.
  const db3 = seedDb();
  db3.tx[1].status = 'Running';
  const k3 = Core.calcTx(db3.tx[1]);
  assert.strictEqual(k3.status, 'Active', 'Running status');
  assert.ok(approx(k3.remaining, 8.2051), 'remaining is dollars - used again');
  assert.strictEqual(k3.additionalProfit, 0, 'no additional profit while Running');
  assert.strictEqual(k3.usedShown, 20, 'usedShown is the real spend again');
  assert.strictEqual(Core.profitSummary(db3).total, 0, 'no profit while Running');
});

/* ---------- 4. Bridge: settle commands are gone ---------- */
check('bridge: settle_transaction / unsettle_transaction are unknown-kind; get_data returns derived additionalProfit, no profit ledger', () => {
  assert.ok(!Bridge.COMMAND_KINDS.includes('settle_transaction'), 'settle_transaction is not a known command kind');
  assert.ok(!Bridge.COMMAND_KINDS.includes('unsettle_transaction'), 'unsettle_transaction is not a known command kind');
  assert.strictEqual(Bridge.COMMAND_KINDS.length, 20, '20 command kinds (Phase 2)');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 's-1', kind: 'settle_transaction', args: { id: 'tx-2' } })).ok, false, 'old settle command is rejected at parse');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 's-2', kind: 'unsettle_transaction', args: { id: 'tx-2' } })).ok, false, 'old unsettle command is rejected at parse');
  const db = seedDb();
  assert.throws(() => Bridge.executeCommand(db, { kind: 'settle_transaction', args: { id: 'tx-2' } }, bridgeDeps()), e => /unknown-kind/.test(e.code || e.message), 'executing settle_transaction throws unknown-kind');
  // Complete is just a status change via update_transaction.
  const up = Bridge.executeCommand(db, { kind: 'update_transaction', args: { id: 'tx-1', status: 'Completed' } }, bridgeDeps());
  assert.strictEqual(up.changed, true, 'update_transaction can mark Complete');
  assert.strictEqual(Core.calcTx(db.tx[0]).additionalProfit > 0, true, 'marking Complete immediately derives the profit');
  const gd = Bridge.executeCommand(db, { kind: 'get_data', args: {} }, bridgeDeps());
  assert.strictEqual('profit' in gd.result.counts, false, 'get_data counts have no profit');
  assert.strictEqual('profit' in gd.result, false, 'get_data has no profit ledger copy');
  assert.ok(gd.result.additionalProfit, 'get_data returns derived additionalProfit');
  assert.strictEqual(gd.result.additionalProfit.count, 2, 'both Completed orders contribute');
});

check('sync: profit is NOT a synced collection any more (sync.js + sync-firebase.js + app.js + drive-updater)', () => {
  const coll = /COLLECTIONS\s*=\s*\[[^\]]*\]/.exec(syncSrc);
  assert.ok(coll && !coll[0].includes('profit'), 'sync.js COLLECTIONS no longer includes profit');
  assert.ok(!/\['customers', 'tx', 'fund', 'dollarPurchases', 'profit'\]/.test(syncFbSrc), 'sync-firebase.js does not pull/subscribe profit');
  assert.ok(!appSrc.includes('profit: []'), 'app.js handleRemoteRows has no profit block');
  assert.ok(!coreSrc.includes('profit: []'), 'core.js defaultDb has no profit ledger');
  assert.ok(coreSrc.includes('function profitSummary'), 'core.js still exports profitSummary (derived)');
  assert.ok(driveUpdSrc.includes('settings, fund, customers, campaigns, unmatchedPending, sync, audit, profit'), 'drive-updater buildBridgeState still carries the (derived) profit block');
  assert.ok(!driveUpdSrc.includes('Profit ledger'), 'no stale Profit-ledger comment in drive-updater');
});

/* ---------- 5. UI: no Settle button, spend buttons always shown, blue Completed badge ---------- */
check('spend percentage is 100% when Completed (usedShown), normal otherwise', () => {
  const fn = eval(fnBody(appSrc, 'function spentPctOf(k)') + '; spentPctOf');
  assert.strictEqual(fn({ usedShown: 28.21, dollars: 28.21 }), 100, 'Completed -> 100%');
  assert.ok(Math.abs(fn({ usedShown: 20, dollars: 28.21 }) - 70.89) < 0.01, 'Running pct ~70.89%');
  assert.strictEqual(fn({ usedShown: 0, dollars: 0 }), 0, 'no dollars -> 0%');
});

check('settleBadge: BLUE Completed badge, Due badge, else normal badge; no Settle/Reopen anywhere', () => {
  const helper = fnBody(appSrc, 'function settleBadge(tx, k)');
  assert.ok(helper.includes("badge(k.status)"), 'badge follows the status');
  assert.ok(helper.includes("badge('Due')"), 'Due gets its own badge');
  assert.ok(!helper.includes('b-Settled') && !helper.includes('b-Settling'), 'no Settled/Settling badge classes any more');
  assert.ok(!helper.includes("t('status.Settled')"), 'no Settled label');
  assert.ok(!appSrc.includes('function settleNote'), 'settleNote is gone');
  assert.ok(!appSrc.includes('function canSettle'), 'canSettle is gone');
  assert.ok(!appSrc.includes('data-act="settleTx"'), 'no Settle button anywhere');
  assert.ok(!appSrc.includes('data-act="unsettleTx"'), 'no Reopen button anywhere');
  assert.ok(!appSrc.includes('settleTx: async'), 'no settleTx action');
  assert.ok(!appSrc.includes('unsettleTx: async'), 'no unsettleTx action');
});

check('spend buttons are ALWAYS shown on tx rows/cards + profile (no settled gating)', () => {
  const table = fnBody(appSrc, 'function txTable()');
  assert.ok(table.includes('settleBadge(tx, k)'), 'tx table shows the badge');
  assert.ok(table.includes('spentPctOf(k)'), 'tx table uses the usedShown percentage');
  assert.ok(!table.includes("k.settled ? '' :"), 'tx table never hides the spend buttons');
  const cards = fnBody(appSrc, 'function txCards()');
  assert.ok(cards.includes('settleBadge(tx, k)'), 'tx phone cards show the badge');
  assert.ok(cards.includes('spentBarClsOf(k)'), 'tx phone cards use the usedShown bar');
  assert.ok(!cards.includes("k.settled ? '' :"), 'tx phone cards never hide the spend buttons');
  // Phone tx cards: exactly ONE .pc-actions row (v2.5.5 cleanup).
  assert.strictEqual((cards.match(/pc-actions/g) || []).length, 1, 'tx phone card has exactly one .pc-actions row');
  const prof = fnBody(appSrc, 'function profile(id)');
  assert.ok(prof.includes('settleBadge(tx, k)'), 'profile tx list shows the badge');
  assert.ok(!prof.includes('C.calcTx(txs[0]).settled'), 'profile never gates on settled');
  assert.ok(!prof.includes('custProfitTotal') && !prof.includes('custProfitEntries'), 'v2.5.4: profile profit vars are gone');
  assert.ok(!prof.includes("t('settle.profitLabel')"), 'v2.5.4: profile no longer shows a profit KPI card');
});

check('Dashboard shows ONE Additional Profit section (v2.5.5), no Total Profit KPI/list, no expected line', () => {
  const dash = fnBody(appSrc, 'function viewDashboard(v, top)');
  assert.ok(!dash.includes("t('settle.totalProfit')"), 'v2.5.4: Total Profit KPI card is gone');
  assert.ok(!dash.includes("t('settle.profitListTitle')"), 'v2.5.4: standalone profit list is gone');
  assert.ok(!dash.includes("t('settle.expectedAdditional')"), 'v2.5.5: expected (not yet settled) line is gone — profit is live');
  assert.ok(!dash.includes("t('settle.settledOrders')"), 'v2.5.5: settledOrders key is gone');
  assert.ok(dash.includes("t('settle.additionalProfitTitle')"), 'Dashboard has the Additional Profit section');
  assert.ok(dash.includes("t('settle.additionalProfit')"), 'section shows the total additional profit');
  assert.ok(dash.includes("t('settle.appliedToFund')"), 'section shows profit already applied to the fund');
  assert.ok(dash.includes("t('settle.outstandingCredit')"), 'section shows the outstanding credit');
  assert.ok(dash.includes("t('settle.completedOrders')"), 'section counts completed orders');
  assert.ok(dash.includes('C.profitSummary(db)'), 'Dashboard reads the DERIVED profit summary');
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
  assert.ok(dash.includes('settleBadge(tx, k)'), 'Dashboard recent list shows the badge');
  // The click dispatch passes the button's dataset to the action, so
  // data-id="${tx.customerId}" + profile: d => profile(d.id) opens
  // exactly that transaction's customer — not the first customer.
  assert.ok(appSrc.includes('actions[a.dataset.act](a.dataset, a)'), 'click dispatch passes the dataset to the action');
});

check('customer cards/table show spend picker buttons (Phase 2, no latest-order auto-target)', () => {
  const cards = fnBody(appSrc, 'function custCards()');
  assert.ok(!cards.includes('C.calcTx(lt).settled'), 'customer cards never check settled');
  assert.ok(cards.includes('data-act="pickSpend"') && cards.includes('data-mode="total"'), 'customer card offers Set Total Spend via campaign picker');
  const table = fnBody(appSrc, 'function custTable()');
  assert.ok(!table.includes('!C.calcTx(lt).settled'), 'customer table never hides spend buttons for settled latest orders');
});

/* ---------- 6. i18n parity for the kept strings; removed strings are gone ---------- */
check('i18n: kept strings exist in EN + BN; removed settle strings are gone', () => {
  const en = I18n.STRINGS.en, bn = I18n.STRINGS.bn;
  const kept = ['settle.completedOrders', 'settle.additionalProfitTitle', 'settle.additionalProfit',
    'settle.appliedToFund', 'settle.outstandingCredit', 'settle.showProfit', 'settle.hideProfit',
    'common.viewProfile', 'status.Completed'];
  for (const k of kept) {
    assert.ok(k in en, 'missing en key: ' + k);
    assert.ok(k in bn, 'missing bn key: ' + k);
    assert.ok(String(en[k]).trim().length > 0, 'empty en: ' + k);
    assert.ok(String(bn[k]).trim().length > 0, 'empty bn: ' + k);
  }
  const removed = ['settle.settle', 'settle.reopen', 'settle.confirm', 'settle.done', 'settle.dueCannot',
    'settle.notCompleted', 'settle.alreadySettled', 'settle.settledNote', 'settle.pendingLabel',
    'settle.expectedAdditional', 'settle.profitLabel', 'settle.expectedProfit', 'settle.totalProfit',
    'settle.profitListTitle', 'settle.noProfit', 'settle.reopenConfirm', 'settle.reopenDone',
    'settle.notSettled', 'settle.settledOrders', 'status.Settled'];
  for (const k of removed) {
    assert.ok(!(k in en), 'removed key still in en: ' + k);
    assert.ok(!(k in bn), 'removed key still in bn: ' + k);
  }
  assert.strictEqual(en['settle.completedOrders'], 'completed orders');
  assert.strictEqual(bn['settle.completedOrders'], 'টি অর্ডার সম্পন্ন');
});

/* ---------- 7. CSS: blue Completed badge, aligned card actions, toast above FAB ---------- */
check('CSS: BLUE Completed badge, no Settled/Settling classes, aligned card actions, toast above FAB', () => {
  assert.ok(cssSrc.includes('.b-Completed{background:#dbeafe;color:#1d4ed8}'), 'Completed badge is BLUE');
  assert.ok(!cssSrc.includes('.b-Settled{'), 'no .b-Settled rule any more (the comment may mention it)');
  assert.ok(!cssSrc.includes('.b-Settling{'), 'no .b-Settling rule any more');
  // Card action rows: one consistent alignment (same height, centred labels/icons).
  // v2.5.5: the row wraps (six buttons in one row) — items never shrink
  // below their basis, so labels stay one line and every button 44px.
  // v2.5.7 (item 15): basis compacted 130px → 110px so two text buttons
  // fit a 320px phone side by side; 44px touch targets unchanged.
  assert.ok(cssSrc.includes('.pc-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;align-items:center}'), 'pc-actions rows are vertically aligned');
  assert.ok(cssSrc.includes('.pc-actions .btn{flex:1 1 110px;min-height:44px;padding:8px 6px;font-size:13.5px;min-width:0;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center'), 'pc-actions buttons share one height with centred content');
  assert.ok(cssSrc.includes('.pc-actions .btn.icon-only{flex:0 0 auto;min-width:44px;width:44px'), 'icon-only buttons in card rows stay fixed 44px');
  // Toast never covers the FAB (56px above the nav) on phones.
  assert.ok(cssSrc.includes('.toast{bottom:calc(60px + env(safe-area-inset-bottom) + 16px + 56px + 12px)}'), 'phone toast sits above the FAB');
  // Narrow viewports: nothing can push the app sideways.
  assert.ok(cssSrc.includes('overflow-x:hidden') && cssSrc.includes('overflow-x:clip'), 'overflow-x guards present (360/320px)');
  assert.ok(cssSrc.includes('min-width:0'), 'flex children can shrink (no overflow from long names)');
});

/* ---------- 8. Version 2.7.5 / versionCode 41 everywhere; no Portable ---------- */
check('version 2.7.4 / versionCode 41 stamped everywhere; no Portable', () => {
  assert.strictEqual(pkg.version, '2.7.5', 'package.json version');
  assert.strictEqual(DU.APP_VERSION, '2.7.5', 'drive-updater APP_VERSION');
  assert.strictEqual(DU.APP_VERSION_CODE, 41, 'drive-updater APP_VERSION_CODE');
  assert.ok(/versionCode 41\b/.test(gradle), 'build.gradle versionCode 41');
  assert.ok(/versionName "2.7.5-phase2-gate3prep-pending-D8"/.test(gradle), 'build.gradle versionName 2.7.5-phase2-gate3prep-pending-D8');
  assert.ok(mainActivity.includes('?v=2.7.5'), 'MainActivity error.html ?v=2.7.5');
  assert.ok(htmlSrc.includes('Version 2.7.5'), 'index.html verTxt 2.5.5');
  assert.ok(appSrc.includes("DriveUpdater ? DriveUpdater.APP_VERSION : '2.7.5'"), 'app.js fallback version 2.7.4');
  assert.ok(!/2\.5\.2/.test(appSrc.replace(/v2\.5\.2/g, '')), 'no bare 2.5.2 version stamp left in app.js (comments aside)');
  assert.ok(!/portable/i.test(pkg.scripts && JSON.stringify(pkg.scripts) || ''), 'no Portable in package scripts');
});

console.log(`review-fixes-253 tests passed (${passed} checks)`);
