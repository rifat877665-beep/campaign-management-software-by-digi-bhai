'use strict';
/* Campaign Management Software by Digi Bhai — v2.5.5 build tests.
   The FINAL version (user, 8 Dec 2026, 17:15) — six fix areas:
   1. Live settlement: Complete IS the settlement (no Settle/Reopen
      button, no Settled state, no db.profit ledger). A Completed order
      shows Used = full received dollars, 100%, Left $0; its leftover
      is Additional Profit, DERIVED. Running/Pending use the normal
      accounting; changing status back restores it automatically.
      Faisal's live numbers: paid ৳4900, rate 136.5, margin 23%,
      used $25.26 -> dollars $27.64, profit $2.38.
   2. Phone header: the Command Check button is a SYNC icon (🔄), not
      a magnifier — it is not a search. Icon-only on phones.
   3. Toolbar search (Customers + Transactions): the toggle expands
      the field AND focuses it (phone keyboard opens).
   4. Phone Transactions cards: exactly ONE .pc-actions row.
   5. Phone updater: the releases-page fallback always offers a
      download path (releasesPageUrl); the download opens the release
      TAG page in the system browser (not a binary URL); Settings
      shows the last-checked time + current version.
   6. PC Google login in the system browser (Firebase handler) — REMOVED
      in v2.5.9 (item 46): the handler redirect failed on the real PC
      with "action invalid" (user-verified). Only the popup login stays;
      the phone redirect login is untouched.
   7. Version 2.7.5 / versionCode 41 everywhere; no Portable.
   8. Bridge gap found by these tests: update_transaction now accepts
      a status (Running / Completed / Pending / Due) so the bridge can
      mark an order Complete — Complete is just a status now. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const cssSrc = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const coreSrc = fs.readFileSync(path.join(SRC, 'core.js'), 'utf8');
const bridgeSrc = fs.readFileSync(path.join(SRC, 'bridge-commands.js'), 'utf8');
const mainSrc = fs.readFileSync(path.join(REPO, 'main.js'), 'utf8');
const preloadSrc = fs.readFileSync(path.join(REPO, 'preload.js'), 'utf8');
const driveBridgeDoc = fs.readFileSync(path.join(REPO, 'DRIVE-BRIDGE.md'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
const Core = require('../src/core.js');
const Bridge = require('../src/bridge-commands.js');
const SpendImport = require('../src/spend-import.js');
const DU = require('../src/drive-updater.js');
const I18n = require('../src/i18n.js');
const FirebaseSync = require('../src/sync-firebase.js');
const Report = require('../src/report.js');

let passed = 0;
const pending = [];
function check(name, fn) {
  // Async checks (the updater fallback) resolve before the final count.
  pending.push(Promise.resolve().then(fn).then(() => { passed++; console.log('PASS ' + name); }));
}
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
const approx = (a, b) => Math.abs(a - b) < 0.005;

/* Faisal's live order (8 Dec 2026): paid ৳4900, rate 136.5, margin 23%,
   Meta spend $25.26, status Completed -> dollars $27.64, profit $2.38. */
function faisalDb() {
  const db = Core.defaultDb();
  db.customers = [{ id: 'c-faisal', code: 'CUST-001', name: 'Md Faisal Habib', page: 'Md Faisal Habib', phone: '01700000000' }];
  db.tx = [{ id: 'tx-faisal', date: '2026-12-05', customerId: 'c-faisal', page: 'Md Faisal Habib', paid: 4900, marginPct: 23, rate: 136.5, used: 25.26, status: 'Completed', note: '' }];
  return db;
}

/* ---------- 1. Live settlement: Faisal's numbers ---------- */
check('Faisal: Completed -> Used $27.64 (full dollars), 100%, Left $0, profit $2.38 (derived)', () => {
  const db = faisalDb();
  const k = Core.calcTx(db.tx[0]);
  assert.ok(approx(k.dollars, 27.641), 'dollars ' + k.dollars);
  assert.ok(approx(k.usedShown, 27.641), 'usedShown is the full received dollars');
  assert.strictEqual(k.used, 25.26, 'used stays the real Meta spend');
  assert.strictEqual(k.remaining, 0, 'Left $0');
  assert.strictEqual(k.status, 'Completed');
  assert.ok(approx(k.additionalProfit, 2.381), 'live profit ' + k.additionalProfit);
  const ps = Core.profitSummary(db);
  assert.strictEqual(ps.total, 2.38, 'derived Additional Profit total');
  assert.strictEqual(ps.count, 1);
  assert.deepStrictEqual(ps.entries[0], { id: 'tx-faisal', customerId: 'c-faisal', txId: 'tx-faisal', amount: 2.38, date: '2026-12-05' });
  // The displayed percentage is 100% (usedShown / dollars).
  const pct = eval(fnBody(appSrc, 'function spentPctOf(k)') + '; spentPctOf');
  assert.strictEqual(pct(k), 100, 'spent % is 100%');
});

check('status back to Running restores normal accounting (no Unsettle)', () => {
  const db = faisalDb();
  db.tx[0].status = 'Running';
  const k = Core.calcTx(db.tx[0]);
  assert.strictEqual(k.status, 'Active');
  assert.ok(approx(k.remaining, 2.381), 'remaining is dollars - used again');
  assert.strictEqual(k.usedShown, 25.26, 'usedShown is the real spend again');
  assert.strictEqual(k.additionalProfit, 0, 'no profit while Running');
  assert.strictEqual(Core.profitSummary(db).total, 0);
  // And back to Completed re-derives the same profit.
  db.tx[0].status = 'Completed';
  assert.strictEqual(Core.profitSummary(db).total, 2.38);
});

check('migration: an old v2.5.4 settled tx becomes a plain Completed order, profit unchanged', () => {
  const db = faisalDb();
  db.tx[0].settled = true; db.tx[0].settledProfit = 2.38; db.tx[0].settledAt = '2026-12-08T10:16:00.000Z';
  db.profit = [{ id: 'p-1', customerId: 'c-faisal', txId: 'tx-faisal', amount: 2.38, date: '2026-12-05' }];
  Core.ensure(db);
  assert.strictEqual(db.tx[0].status, 'Completed');
  assert.strictEqual('settled' in db.tx[0], false);
  assert.strictEqual('settledProfit' in db.tx[0], false);
  assert.strictEqual('settledAt' in db.tx[0], false);
  assert.strictEqual('profit' in db, false, 'old ledger deleted');
  assert.strictEqual(Core.profitSummary(db).total, 2.38, 'derived profit after migration is the same $2.38');
  // Fund profitApplied (the fund credit) is untouched by the migration.
  db.fund = [{ id: 'f-1', date: '2026-12-08', source: 'Bkash', rate: 130, usd: 91.79, profitApplied: 2.38, note: '' }];
  Core.ensure(db);
  assert.strictEqual(db.fund[0].profitApplied, 2.38, 'fund profitApplied kept');
});

check('no Settle/Reopen anywhere in the source; no settle commands; no Settled status', () => {
  assert.ok(!appSrc.includes('data-act="settleTx"'), 'no Settle button in app.js');
  assert.ok(!appSrc.includes('data-act="unsettleTx"'), 'no Reopen button in app.js');
  assert.ok(!appSrc.includes('settleTx: async') && !appSrc.includes('unsettleTx: async'), 'no settle/unsettle actions');
  assert.ok(!bridgeSrc.includes('settle_transaction') || bridgeSrc.includes('The old settle_transaction'), 'bridge source mentions settle only in the removal note');
  assert.ok(!Bridge.COMMAND_KINDS.includes('settle_transaction') && !Bridge.COMMAND_KINDS.includes('unsettle_transaction'), 'no settle kinds registered');
  assert.strictEqual(Bridge.COMMAND_KINDS.length, 20);
  assert.ok(!/['"]Settled['"]/.test(appSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')), 'no Settled status literal in app.js code (comments aside)');
  assert.ok(!/status\.Settled/.test(JSON.stringify(I18n.STRINGS.en)), 'no status.Settled key in en');
  assert.ok(!driveBridgeDoc.includes('### ৩.১৫ `settle_transaction`'), 'DRIVE-BRIDGE.md has no settle section');
  assert.ok(driveBridgeDoc.includes('### ৩.১৯ Complete = হিসাব শেষ'), 'DRIVE-BRIDGE.md documents Complete = settlement');
});

check('report: a Completed customer is NOT flagged low-balance (remaining $0 is not a low balance)', () => {
  const db = faisalDb();
  db.settings.lowBalanceUsd = 5;
  const s = Core.customerSummary(db, db.customers[0]);
  assert.strictEqual(s.status, 'Completed');
  assert.strictEqual(s.remaining, 0);
  assert.strictEqual(Report.isLowBalance(db, s), false, 'Completed customer with $0 remaining is not low-balance');
  const db2 = faisalDb();
  db2.tx[0].status = 'Running';
  const s2 = Core.customerSummary(db2, db2.customers[0]);
  assert.strictEqual(Report.isLowBalance(db2, s2), true, 'the same order while Running ($2.38 left) IS low-balance');
});

/* ---------- 2. Phone header: sync icon, not a magnifier ---------- */
check('header: Command Check button shows the sync icon, keeps its label + action', () => {
  const line = htmlSrc.split('\n').find(l => l.includes('bridgeCheckBtn'));
  assert.ok(line, 'bridgeCheckBtn exists in index.html');
  assert.ok(line.includes('🔄') || line.includes('↻') || line.includes('<svg'), 'button shows a sync icon, not a magnifier (v2.5.7 item 16: inline SVG, no emoji)');
  assert.ok(!line.includes('🔍'), 'no magnifier icon on the Command Check button');
  assert.ok(line.includes('data-act="checkBridge"'), 'it still runs the bridge command check');
  assert.ok(line.includes('কমান্ড চেক'), 'label is still কমান্ড চেক (hidden on phones by CSS)');
  assert.ok(appSrc.includes('checkBridge:'), 'checkBridge action exists');
});

/* ---------- 3. Toolbar search: toggle expands AND focuses ---------- */
check('toolbar search: both toggles expand the field AND focus it', () => {
  for (const act of ['toggleCustSearch', 'toggleTxSearch']) {
    const body = fnBody(appSrc, act + ':');
    assert.ok(body.includes("classList.remove('search-collapsed')"), act + ' expands the field');
    assert.ok(body.includes('input.focus()'), act + ' focuses the field (phone keyboard opens)');
  }
  // The search inputs still exist and still filter live.
  assert.ok(appSrc.includes('id="fq"'), 'Customers search input exists');
  assert.ok(appSrc.includes('id="tq"'), 'Transactions search input exists');
});

/* ---------- 4. Phone Transactions cards: one action row ----------
   v2.5.7 item 25 (view-first): Edit + Delete left the single row —
   they now live in the detail view; View took their place. */
check('phone tx cards: exactly ONE .pc-actions row, with the spend buttons + View + icon-only actions', () => {
  const cards = fnBody(appSrc, 'function txCards()');
  assert.strictEqual((cards.match(/pc-actions/g) || []).length, 1, 'one .pc-actions row per card');
  assert.ok(cards.includes('data-act="setTotalSpend"'), 'Set Total Spend is in the single row');
  assert.ok(cards.includes('data-act="addUse"'), 'Add Spend is in the single row');
  assert.ok(cards.includes('data-act="profile"'), 'profile icon is in the single row');
  assert.ok(cards.includes('data-act="viewTx"'), 'View is in the single row (detail view now hosts Edit/Delete)');
  assert.ok(!cards.includes('data-act="editTx"'), 'Edit is gone from the row (detail view now)');
  assert.ok(!cards.includes('data-act="delTx"'), 'Delete is gone from the row (detail view now)');
  assert.ok(cards.includes('k.usedShown'), 'card shows usedShown (full dollars when Completed)');
});

check('phone card actions: the row wraps instead of squeezing (v2.5.5 — six buttons in one row)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
  // The row must wrap: on a 320px phone the two text buttons take line 1
  // and the four 44px icons line 2 — a wrapped item never shrinks below
  // its basis, so a label never wraps to two lines and grows tall.
  assert.ok(css.includes('.pc-actions{display:flex;flex-wrap:wrap;'), 'pc-actions wraps');
  assert.ok(css.includes('.pc-actions .btn{flex:1 1 110px;'), 'text buttons have a 110px flex basis (v2.5.7 item 15: compacted from 130px)');
  assert.ok(css.includes('white-space:nowrap'), 'card action labels never wrap');
});

/* ---------- 5. Phone updater: fallback always offers a download path ---------- */
check('updater: releasesTagUrl builds the tag page; checkForUpdate via fallback returns the page URL', async () => {
  assert.strictEqual(DU.releasesTagUrl('v2.5.6'), 'https://github.com/rifat877665-beep/campaign-management-software-by-digi-bhai/releases/tag/v2.5.6');
  assert.strictEqual(DU.releasesTagUrl(''), DU.RELEASES_PAGE_URL, 'no tag -> the releases list page');
  assert.strictEqual(DU.releasesTagUrl('not-a-tag'), DU.RELEASES_PAGE_URL, 'bad tag -> the releases list page');
  const fakeFetch = async url => {
    if (String(url).includes('api.github.com')) {
      return { ok: false, status: 403, text: async () => JSON.stringify({ message: 'API rate limit exceeded' }) };
    }
    return { ok: true, url: 'https://github.com/rifat877665-beep/campaign-management-software-by-digi-bhai/releases', text: async () => '<a href="/rifat877665-beep/campaign-management-software-by-digi-bhai/releases/tag/v2.5.7">v2.5.7</a>' };
  };
  const r = await DU.checkForUpdate({ fetchImpl: fakeFetch, currentVersion: '2.5.6' });
  assert.strictEqual(r.ok, true, 'fallback succeeds when the API fails');
  assert.strictEqual(r.available, true, 'v2.5.7 is newer than 2.5.6');
  assert.strictEqual(r.viaFallback, true);
  assert.strictEqual(r.tagName, 'v2.5.7');
  assert.strictEqual(r.releasesPageUrl, 'https://github.com/rifat877665-beep/campaign-management-software-by-digi-bhai/releases/tag/v2.5.7', 'the fallback carries a download path');
  assert.deepStrictEqual(r.assets, [], 'fallback has no assets — the page itself is the download path');
});

check('updater UI: available-with-no-asset shows the releases-page hint; Settings shows last-checked + a releases-page button', () => {
  const resultHtml = fnBody(appSrc, 'function updaterResultHtml()');
  assert.ok(resultHtml.includes("t('upd.noAssetButPage')"), 'available-with-no-asset shows the releases-page hint');
  assert.ok(resultHtml.includes('updaterState.releasesPageUrl'), 'the hint is gated on the releases page URL');
  assert.ok(appSrc.includes("data-act=\"updOpenReleases\""), 'Settings has an Open-releases-page button');
  assert.ok(appSrc.includes("t('upd.openReleasesPage')"), 'the button uses its own i18n key');
  assert.ok(appSrc.includes("t('upd.lastChecked')"), 'Settings shows the last-checked time');
  assert.ok(appSrc.includes('checkedAt'), 'checkUpdate records the check time');
  assert.ok(appSrc.includes('async function openReleasesPage()'), 'openReleasesPage helper exists');
  assert.ok(appSrc.includes("window.location.assign(url)"), 'the phone opens the page via location.assign (browser intent)');
  const dl = fnBody(appSrc, 'async function downloadUpdate()');
  assert.ok(dl.includes('window.location.assign(pageUrl)'), 'downloadUpdate navigates to the releases page, not the binary');
  assert.ok(!dl.includes('window.location.assign(asset.url)'), 'downloadUpdate never navigates to the binary asset URL');
});

/* ---------- 6. v2.5.9 (item 46): browser login REMOVED, popup stays ---------- */
check('browser login removed: no IPC, no preload exposure, no helpers, no buttons, no keys', () => {
  const syncSrc = fs.readFileSync(path.join(SRC, 'sync-firebase.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(SRC, 'i18n.js'), 'utf8');
  assert.ok(!mainSrc.includes("ipcMain.handle('auth:browser-login'"), 'main has no auth:browser-login IPC');
  assert.ok(!mainSrc.includes("ipcMain.handle('auth:browser-login-cancel'"), 'main has no cancel IPC');
  assert.ok(!mainSrc.includes('startBrowserLogin'), 'main has no startBrowserLogin');
  assert.ok(!mainSrc.includes('buildBrowserLoginUrl'), 'main has no buildBrowserLoginUrl');
  assert.ok(!mainSrc.includes("'__auth/token'"), 'main has no /__auth/token endpoint');
  assert.ok(!mainSrc.includes("'__auth/callback'"), 'main serves no /__auth/callback route');
  assert.ok(!mainSrc.includes('BROWSER_LOGIN_TIMEOUT_MS'), 'main has no browser-login timeout');
  assert.ok(!fs.existsSync(path.join(SRC, 'auth-callback.html')), 'src/auth-callback.html is deleted');
  assert.ok(!preloadSrc.includes('authBrowserLogin'), 'preload exposes no authBrowserLogin');
  assert.ok(!syncSrc.includes('signInWithGoogleBrowser'), 'sync-firebase has no signInWithGoogleBrowser');
  assert.ok(!syncSrc.includes('buildBrowserLoginUrl'), 'sync-firebase has no buildBrowserLoginUrl');
  assert.ok(!syncSrc.includes('pendingRedirectKey'), 'sync-firebase has no pendingRedirectKey');
  assert.ok(!syncSrc.includes('isBrowserLoginAvailable'), 'sync-firebase has no isBrowserLoginAvailable');
  assert.ok(!appSrc.includes('data-act="authGoogleBrowser"'), 'gate + Settings have no browser-login button');
  assert.ok(!appSrc.includes('authGoogleBrowser: async'), 'no authGoogleBrowser action');
  assert.ok(!i18nSrc.includes('auth.googleBrowser'), 'no auth.googleBrowser i18n key');
  assert.ok(!i18nSrc.includes('auth.browserLogin'), 'no auth.browserLogin* i18n keys');
  // Popup login is the ONLY Google login now — and the silent re-auth
  // (item 43) still uses the popup path (prompt:none), not a redirect.
  assert.ok(syncSrc.includes('signInWithPopup'), 'popup login still exists in sync-firebase.js');
  assert.ok(typeof FirebaseSync.trySilentGoogleReauth === 'function', 'trySilentGoogleReauth (popup path) still exported');
  assert.ok(appSrc.includes('data-act="authGoogle"'), 'gate still has the popup Google button');
  // The phone redirect login is untouched.
  assert.ok(syncSrc.includes('signInWithRedirect'), 'phone signInWithRedirect is untouched');
  // The loopback server stays (it serves the app so the popup works);
  // only the browser-login callback/token routes are gone.
  assert.ok(mainSrc.includes('startLocalServer'), 'loopback server still serves the app');
  assert.ok(mainSrc.includes("win.loadURL('http://localhost:'"), 'main window still loads from loopback');
});

/* ---------- 7. i18n parity for the new strings ---------- */
check('i18n: every new v2.5.5 string exists in EN + BN and is non-empty', () => {
  const en = I18n.STRINGS.en, bn = I18n.STRINGS.bn;
  const keys = ['upd.noAssetButPage', 'upd.openReleasesPage', 'upd.lastChecked'];
  for (const k of keys) {
    assert.ok(k in en, 'missing en key: ' + k);
    assert.ok(k in bn, 'missing bn key: ' + k);
    assert.ok(String(en[k]).trim().length > 0, 'empty en: ' + k);
    assert.ok(String(bn[k]).trim().length > 0, 'empty bn: ' + k);
  }
  assert.strictEqual(en['upd.openReleasesPage'], 'Open releases page');
  assert.strictEqual(bn['upd.openReleasesPage'], 'রিলিজ পাতা খুলুন');
});

/* ---------- 8. Bridge: update_transaction accepts a status ---------- */
check('bridge: update_transaction accepts status (Running/Completed/Pending/Due); Settled is rejected', () => {
  function deps() {
    return { Core, SpendImport, resolveSpendCustomer: (d, args) => Bridge.resolveSpendCustomerByPage(d, args, { SpendImport }), nowISO: '2026-12-08T02:00:00.000Z' };
  }
  const db = faisalDb();
  db.tx[0].status = 'Running';
  const out = Bridge.executeCommand(db, { kind: 'update_transaction', args: { id: 'tx-faisal', status: 'Completed' } }, deps());
  assert.strictEqual(out.changed, true, 'status change applies');
  assert.strictEqual(db.tx[0].status, 'Completed');
  assert.strictEqual(Core.profitSummary(db).total, 2.38, 'marking Complete via the bridge derives the profit');
  assert.throws(() => Bridge.executeCommand(db, { kind: 'update_transaction', args: { id: 'tx-faisal', status: 'Settled' } }, deps()), e => /invalid-args/.test(e.code || e.message), 'Settled is rejected');
  assert.throws(() => Bridge.executeCommand(db, { kind: 'update_transaction', args: { id: 'tx-faisal', status: 'Done' } }, deps()), e => /invalid-args/.test(e.code || e.message), 'unknown status is rejected');
});

/* ---------- 9. Version 2.7.5 / versionCode 41 everywhere ---------- */
check('version 2.7.4 / versionCode 41 stamped everywhere; no Portable', () => {
  assert.strictEqual(pkg.version, '2.7.5', 'package.json version');
  assert.strictEqual(DU.APP_VERSION, '2.7.5', 'drive-updater APP_VERSION');
  assert.strictEqual(DU.APP_VERSION_CODE, 41, 'drive-updater APP_VERSION_CODE');
  assert.ok(/versionCode 41\b/.test(gradle), 'build.gradle versionCode 41');
  assert.ok(/versionName "2.7.5-phase2-gate3prep-pending-D8"/.test(gradle), 'build.gradle versionName 2.7.5-phase2-gate3prep-pending-D8');
  assert.ok(htmlSrc.includes('Version 2.7.5'), 'index.html verTxt 2.7.4');
  assert.ok(appSrc.includes("DriveUpdater ? DriveUpdater.APP_VERSION : '2.7.5'"), 'app.js fallback version 2.7.4');
  assert.ok(mainSrc.includes('error.html?v=2.7.5') || fs.readFileSync(path.join(REPO, 'android/app/src/main/java/com/digibhai/campaignmanager/MainActivity.java'), 'utf8').includes('?v=2.7.5'), 'MainActivity error.html ?v=2.7.5');
  assert.ok(!/portable/i.test(JSON.stringify(pkg.scripts || {})), 'no Portable in package scripts');
});

Promise.all(pending).then(() => console.log(`review-fixes-255 tests passed (${passed} checks)`));
