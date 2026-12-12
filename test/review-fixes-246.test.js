'use strict';
/* Campaign Management Software by Digi Bhai — v2.4.6 review-fix tests.
   Static source checks (no DOM, no Firebase): delete-all warning + phone
   safety backup + toggles OFF, reset-template confirmation, daily-report
   hijack gone + new switches, removals (import/CSV/export/screen-state/
   Test save), profile pageUrl + photo, placements (Show Mumax in Bridge,
   fund banner button, About updater row), overspend guard gone from the
   PC sync script. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const mainSrc = fs.readFileSync(path.join(REPO, 'main.js'), 'utf8');
const preloadSrc = fs.readFileSync(path.join(REPO, 'preload.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const cssSrc = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const I18n = require('../src/i18n.js');
const Core = require('../src/core.js');
const SI = require('../src/spend-import.js');
const SyncScript = require('../scripts/pc-firestore-sync.js');

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('PASS ' + name);
}

/* ---------- P1: money safety ---------- */
check('P1 delete-all modal warns about the other device + settings stay', () => {
  const en = I18n.STRINGS.en['set.deleteAllBody'];
  const bn = I18n.STRINGS.bn['set.deleteAllBody'];
  assert.ok(en.includes('other device') && en.includes('settings stay'), 'EN body warns + settings stay: ' + en);
  assert.ok(bn.includes('অন্য ডিভাইস') && bn.includes('সেটিংস'), 'BN body warns + settings stay: ' + bn);
  assert.ok(!en.includes('safety backup is kept'), 'false PC-only promise is gone from the body');
  assert.ok(appSrc.includes("t(isElectron() ? 'set.deleteAllPcNote' : 'set.deleteAllPhoneNote')"), 'modal appends the platform note');
  assert.ok(I18n.STRINGS.en['set.deleteAllPhoneNote'].includes('.itcb'), 'phone note names the .itcb download');
});
check('P1 delete-all does a real phone safety backup + switches auto-backup/refresh OFF', () => {
  assert.ok(appSrc.includes("else if (driveToken()) await driveBackupNow({ silent: true });"), 'phone: Drive backup when linked');
  assert.ok(appSrc.includes('else await doBackupWeb();'), 'phone: .itcb download when not linked');
  assert.ok(appSrc.includes('st.driveAutoBackup = false; st.bridgeAutoRefresh = false;'), 'auto-backup + auto-refresh OFF after delete');
});
check('P1 restore has a phone safety net + honest phone text', () => {
  assert.ok(appSrc.includes("t(isElectron() ? 'msg.restoreReplace' : 'msg.restoreReplacePhone')"), 'confirm uses the phone text on phone');
  assert.ok(I18n.STRINGS.en['msg.restoreReplacePhone'].includes('safety backup'), 'phone restore text promises the safety backup');
  const restoreIdx = appSrc.indexOf('async function doRestore(');
  const phoneNet = appSrc.slice(restoreIdx, restoreIdx + 2000);
  assert.ok(phoneNet.includes('driveBackupNow({ silent: true })') && phoneNet.includes('msg.safetyBackupFail'), 'restore: Drive safety backup on phone, failure stops (v2.8.6 W)');
  assert.ok(phoneNet.includes('else await doBackupWeb();'), 'restore: .itcb download on phone');
});
check('P1 reset templates asks first + Reset is away from Save', () => {
  assert.ok(appSrc.includes("if (!(await confirmBox(esc(t('set.resetTplConfirm')), t('set.resetTpl')))) return;"), 'resetTpl confirms');
  assert.ok(I18n.STRINGS.en['set.resetTplConfirm'].includes('Reset all'), 'confirm text exists EN');
  assert.ok(I18n.STRINGS.bn['set.resetTplConfirm'].includes('ডিফল্ট'), 'confirm text exists BN');
  const tplCard = appSrc.slice(appSrc.indexOf("t('set.tplTitle')"), appSrc.indexOf("t('set.tplTitle')") + 1200);
  assert.ok(tplCard.indexOf('resetTpl') < tplCard.indexOf('saveTemplates'), 'Reset comes before Save in the card');
  assert.ok(!/resetTpl.*saveTemplates/.test(tplCard.split('\n').join(' ')) || tplCard.indexOf('resetTpl') < tplCard.indexOf('tplRows'), 'Reset is in its own row above the templates');
});
check('P1 daily report never hijacks + new switches exist and default ON', () => {
  assert.ok(!/function fireDailyReport\(\) \{[^}]*go\('reports'\)/.test(appSrc), 'fireDailyReport must not navigate');
  assert.ok(appSrc.includes("if (!dailyReportEnabled()) return;"), 'fireDailyReport respects the switch');
  assert.ok(appSrc.includes('toast(t(\'rep.reportDueToast\'))'), 'fireDailyReport still toasts');
  assert.ok(appSrc.includes('function dailyReportEnabled()'), 'dailyReportEnabled helper exists');
  assert.ok(appSrc.includes('function lowBalanceAlertsEnabled()'), 'lowBalanceAlertsEnabled helper exists');
  assert.ok(appSrc.includes("if (lowBalanceAlertsEnabled() && res.newlyLow.length)"), 'low-balance alert respects the switch');
  assert.ok(appSrc.includes("switchHtml(dailyReportEnabled(), 'dailyReportBtn', 'dailyReportToggle')"), 'daily-report switch rendered');
  assert.ok(appSrc.includes("switchHtml(lowBalanceAlertsEnabled(), 'lowAlertBtn', 'lowAlertToggle')"), 'low-alert switch rendered');
  assert.ok(appSrc.includes('dailyReportToggle: async'), 'dailyReportToggle action exists');
  assert.ok(appSrc.includes('lowAlertToggle: async'), 'lowAlertToggle action exists');
  for (const k of ['set.dailyReportLabel', 'set.dailyReportHint', 'set.lowAlertLabel', 'set.lowAlertHint', 'set.syncedNote']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], 'EN+BN present: ' + k);
  }
});
check('P1 pc-firestore-sync accepts overspend (becomes Due)', () => {
  const tx = { paid: 10000, marginPct: 23, rate: 136.5, used: 50, status: 'Running', spendLog: [] };
  const r = SyncScript.applySpendToTx(tx, '2026-12-05', 20);
  assert.strictEqual(r.outcome, 'added', 'overspend is written, not refused');
  assert.ok(r.remainingAfter < 0, 'remaining goes negative (Due), got ' + r.remainingAfter);
  assert.strictEqual(SyncScript.OVERSPEND_EPS, undefined, 'overspend epsilon is gone');
});

/* ---------- P2: removals ---------- */
check('P2 screen-state chain is gone, screen:capture stays', () => {
  assert.ok(!appSrc.includes('reportScreenState'), 'no reportScreenState in app.js');
  assert.ok(!mainSrc.includes('screen:report') && !mainSrc.includes('screen-state.json'), 'no screen:report / screen-state.json in main.js');
  assert.ok(!preloadSrc.includes('screen:report') && !preloadSrc.includes('report:'), 'no screen.report in preload.js');
  assert.ok(preloadSrc.includes('capture: () => call(\'screen:capture\')'), 'screen:capture kept');
  assert.ok(mainSrc.includes("ipcMain.handle('screen:capture'"), 'screen:capture handler kept in main.js');
  assert.ok(appSrc.includes('mcp.externalChange'), 'mcp.externalChange watcher KEPT');
});
check('P2 Excel/CSV import + CSV export are gone', () => {
  for (const needle of ['doImport(', 'doImportSpendCsv', 'lastSpendImportHtml', 'exportCsv', 'csvText', 'webReadLegacy', 'loadXlsxLib', 'parseSpendCsv', 'previewSpendImport', 'applySpendImport']) {
    assert.ok(!appSrc.includes(needle), 'app.js must not contain ' + needle);
  }
  assert.ok(!appSrc.includes('importXlsx') && !appSrc.includes('importSpendCsv'), 'no import actions');
  assert.ok(!appSrc.includes('exportCust') && !appSrc.includes('exportTx') && !appSrc.includes('exportFund') && !appSrc.includes('exportRep'), 'no CSV export actions');
  assert.ok(!appSrc.includes('⬇ CSV'), 'no CSV buttons');
  assert.ok(!mainSrc.includes('import:xlsx') && !mainSrc.includes('export:csv'), 'no import/export IPC in main.js');
  assert.ok(!preloadSrc.includes('importXlsx') && !preloadSrc.includes('exportCsv'), 'no import/export in preload.js');
  assert.ok(!htmlSrc.includes('cdn.jsdelivr.net'), 'SheetJS CDN is out of the CSP');
  assert.ok(!fs.existsSync(path.join(SRC, 'xlsxReader.js')), 'xlsxReader.js deleted');
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  assert.ok(!pkg.dependencies.xlsx, 'xlsx dependency removed');
  assert.strictEqual(SI.parseSpendCsv, undefined, 'spend-import CSV parse gone');
});
check('P2 dead code/keys/files are gone', () => {
  const core = require('../src/core.js');
  assert.strictEqual(core.monthly, undefined, 'Core.monthly gone');
  assert.strictEqual(core.STATUS_BN, undefined, 'STATUS_BN gone');
  assert.strictEqual(core.parseLegacy, undefined, 'parseLegacy gone');
  assert.strictEqual(core.mergeImport, undefined, 'mergeImport gone');
  assert.deepStrictEqual(Object.keys(core.DEFAULT_TEMPLATES).sort(), ['carryforward', 'completed', 'due', 'lowbalance', 'paused', 'pending', 'started', 'update'], '8 templates (v2.8.6 R pending)');
  const Store = require('../src/store.js');
  assert.strictEqual(Store.stampRecord, undefined, 'Store.stampRecord gone');
  assert.strictEqual(Store.downloadCsv, undefined, 'Store.downloadCsv gone');
  const Receipt = require('../src/receipt.js');
  const r = Receipt.buildReceipt(require('../src/core.js').ensure(require('../src/core.js').defaultDb()), null, require('../src/core.js'));
  assert.strictEqual(r, null, 'receipt without tx is null');
  assert.ok(!appSrc.includes('cancelFirstBridgeCycle'), 'cancelFirstBridgeCycle hook gone');
  assert.ok(!appSrc.includes('testSave'), 'Test save gone');
  assert.ok(!cssSrc.includes('.mcp-conn'), 'dead .mcp-conn CSS gone');
  for (const f of ['src/assets/favicon.png', 'src/assets/logo-original.png',
    'src/assets/cas/CAS-Android-Icon-192.png', 'src/assets/cas/CAS-Android-Icon-512.png',
    'src/assets/cas/android-chrome-192x192.png', 'src/assets/cas/android-chrome-512x512.png',
    'src/assets/cas/CAS-Original-Symbol.svg']) {
    assert.ok(!fs.existsSync(path.join(REPO, f)), 'dead file gone: ' + f);
  }
  assert.ok(!fs.existsSync(path.join(REPO, 'src/assets/icons/png')), 'dead icons/png folder gone');
  for (const k of ['app.by', 'bridge.checkFailed', 'common.search', 'dash.monthlyTitle', 'msg.saved', 'rep.margin', 'set.syncDesc', 'csv.btn', 'set.importTitle', 'msg.xlsxFail', 'dash.importExcel', 'msg.csvSaved', 'set.tplComplete', 'set.tplPayment']) {
    assert.ok(!(k in I18n.STRINGS.en) && !(k in I18n.STRINGS.bn), 'dead key gone: ' + k);
  }
  // 5 missing audit labels now exist in both languages.
  for (const k of ['audit.act.bridge-show', 'audit.act.bridge.cycleSkipped', 'audit.act.bridge.busyReset', 'audit.act.drive.tokenRequestFailed', 'audit.act.auth.googleFailed']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], 'audit label EN+BN: ' + k);
  }
});
/* v2.5.1: "ডলার কেনা" (buy) সেকশন তুলে দেওয়া হয়েছে (ব্যবহারকারীর
   সিদ্ধান্ত) — Fund পাতায় আর গড়-রেট কার্ড নেই, কেনার লগ/ইমপোর্ট
   বোতাম নেই; কিন্তু dollarPurchases ডাটা, ফান্ড এন্ট্রি আর ফান্ড
   ফর্মের লগ-লিংক আগের মতোই আছে (রিপোর্টের গড় রেটের উৎস)। */
check('P2 (v2.5.1) Dollar Purchase section + avg-rate card are gone from the Fund page, data intact', () => {
  assert.ok(!appSrc.includes('buySectionHtml'), 'buy section renderer is gone');
  assert.ok(!appSrc.includes('purchaseForm'), 'purchase form is gone');
  assert.ok(!appSrc.includes("data-act=\"newPurchase\""), 'no Add-purchase button');
  assert.ok(!appSrc.includes("data-act=\"importFundLoads\""), 'no Import-fund-loads button');
  assert.ok(!appSrc.includes("data-act=\"delPurchase\""), 'no purchase delete button');
  assert.ok(!appSrc.includes("t('fund.avgRate')"), 'avg-rate KPI card is gone from the Fund page');
  assert.ok(!appSrc.includes("t('buy."), 'no buy.* key is used in app.js any more');
  assert.ok(!('buy.title' in I18n.STRINGS.en) && !('buy.title' in I18n.STRINGS.bn), 'dead buy.* keys are gone');
  assert.ok(!('fund.avgRate' in I18n.STRINGS.en) && !('fund.avgRate' in I18n.STRINGS.bn), 'dead fund.avgRate key is gone');
  const db = Core.defaultDb();
  assert.ok(Array.isArray(db.dollarPurchases), 'dollarPurchases data still exists in the default db');
  assert.ok(Core.ensure({ dollarPurchases: [{ id: 'p1', date: '2026-12-01', usd: 100, rate: 130, bdt: 13000 }] }).dollarPurchases.length === 1, 'existing purchase log survives ensure()');
  assert.ok(appSrc.includes("t('fund.addToPurchaseLog')"), 'fund form still links loads to the purchase log (report avgRate source)');
  assert.ok(appSrc.includes('purchaseAvgRate'), 'report profit estimate still uses avgRate internally');
  assert.ok(appSrc.includes('const showDaysLeft = balRows.some(r => r.daysLeft != null);'), 'days-left visibility computed');
  assert.ok(appSrc.includes("showDaysLeft ? sortTh('repBal', 'daysLeft'"), 'days-left column conditional + sortable (v2.8.2)');
});
check('P2 morning summary is one button: Share on phone, Copy on PC', () => {
  assert.ok(appSrc.includes("navigator.share) ? `<button class=\"linklike\" data-act=\"shareMorning\">"), 'Share when navigator.share exists');
  assert.ok(appSrc.includes("`<button class=\"linklike\" data-act=\"copyMorning\">"), 'Copy otherwise');
  assert.ok(!/copyMorning.*shareMorning/.test(appSrc.split('\n').find(l => l.includes('dash.copySummary')) || ''), 'not both buttons in one row');
});

/* ---------- P3: phone honesty ---------- */
check('P3 phone backup section is honest, Open-folder hidden on phone', () => {
  assert.ok(appSrc.includes("t(isElectron() ? 'set.autoDesc' : 'set.autoPhoneDesc')"), 'phone gets its own auto-backup text');
  assert.ok(appSrc.includes("isElectron() ? `<div class=\"row\"><button class=\"btn sm\" data-act=\"openBackups\">"), 'Open-folder button only on PC');
  assert.ok(appSrc.includes("esc(t('set.autoPhoneDesc'))"), 'backup list on phone uses the honest text');
  assert.ok(!appSrc.includes("t('sync.cloudOff') + ' — '"), 'wrong cloud-off line is gone');
  assert.ok(I18n.STRINGS.en['set.autoPhoneDesc'].includes('no local backup folder'), 'phone text says no local folder');
});
check('P3 toggles never show ON when Google is not linked', () => {
  assert.ok(appSrc.includes('return !!driveToken() && db.settings.driveAutoBackup !== false;'), 'driveAutoEnabled requires a token');
  assert.ok(appSrc.includes("switchHtml(bridgeAutoRefreshEnabled() && !!driveToken(), 'bridgeAutoBtn', 'bridgeAutoToggle', !driveToken())"), 'bridge switch OFF + disabled when not linked');
  assert.ok(cssSrc.includes('.btn.pri:disabled'), 'disabled primary button looks disabled');
  // Token arriving later must un-disable the switches (not just render time).
  assert.ok(appSrc.includes("setSwitchState(ab, driveAutoEnabled()); ab.disabled = !driveToken();"), 'refreshDriveSection syncs drive switch disabled state');
  assert.ok(appSrc.includes("setSwitchState(b, bridgeAutoRefreshEnabled() && !!driveToken()); b.disabled = !driveToken();"), 'refreshBridgeLines syncs bridge switch disabled state');
});

/* ---------- P4: placement ---------- */
check('P4 Show Mumax is in the Bridge section, not Diagnostics', () => {
  /* v2.5.1: the header button also uses t('bridge.checkCommands')
     (its title) — anchor on the Bridge SECTION in Settings, not on
     the first occurrence in the file. */
  const sectIdx = appSrc.indexOf("t('bridge.sectionTitle')");
  const bridgeIdx = appSrc.indexOf("t('bridge.checkCommands')", sectIdx);
  const showIdx = appSrc.indexOf("data-act=\"showMumax\"", bridgeIdx);
  assert.ok(sectIdx > 0 && bridgeIdx > sectIdx, 'Bridge section + its check button exist in Settings');
  assert.ok(showIdx > bridgeIdx && showIdx - bridgeIdx < 300, 'Show Mumax sits next to Check for commands now');
  assert.ok(!appSrc.includes('diag.title') || appSrc.indexOf('showMumax') < appSrc.indexOf("t('diag.title')"), 'no Show Mumax inside Diagnostics');
});
check('P4 Load-dollars banner is a Fund-view button; rate/margin live in Settings -> General (v2.5.2)', () => {
  assert.ok(appSrc.includes('<button class="btn sm" data-go="fund"'), '"Load dollars!" is a button opening Fund');
  /* v2.5.2: the rate/margin editor MOVED from the Dashboard to
     Settings -> General (item 13: the Dashboard rate card ate prime
     phone space for rarely-changed fields). The dashboard now shows
     the computed customer rate on one line; the hint text was
     reworded to say the rate is set here. */
  assert.ok(appSrc.includes('id="sBaseRate"') && appSrc.includes('id="sMarginPct"'), 'rate/margin fields are in Settings -> General');
  assert.ok(appSrc.includes("t('set.rateOnDashboard')"), 'Settings rate hint key still rendered (reworded in v2.5.2)');
  assert.ok(!appSrc.includes('id="dBase"') && !appSrc.includes('id="dMargin"'), 'no rate/margin inputs on the Dashboard any more');
  assert.ok(appSrc.includes("t('dash.custRate')"), 'dashboard shows the computed customer rate instead');
});
check('P4 updater is a row in About; audit log collapsed below Backup', () => {
  assert.ok(!appSrc.includes('id="updaterSection"'), 'no separate updater card');
  assert.ok(appSrc.includes("data-act=\"updCheck\""), 'update check lives in About');
  const auditIdx = appSrc.indexOf('id="auditSection"');
  const backupIdx = appSrc.indexOf("t('set.backupTitle')");
  assert.ok(auditIdx > backupIdx, 'audit section comes after Backup');
  assert.ok(appSrc.includes('class="card set-activity" id="auditSection"') && appSrc.includes('audit-scroll'), 'audit log always open, fixed-height scroll (v2.8.2)');
});
check('P4 synced settings carry a note; report time / interval / thresholds stay in General', () => {
  assert.ok(appSrc.includes("t('set.syncedNote')"), 'synced note rendered');
  assert.ok(appSrc.includes('id="sReportTime"') && appSrc.includes('id="sSyncInterval"') && appSrc.includes('id="sLow"') && appSrc.includes('id="sLowB"'), 'report time / interval / thresholds stay in General');
});

/* ---------- P5: text fixes ---------- */
check('P5 no SYNC-SETUP.md / PC-SCHEDULE.md references in user-facing strings', () => {
  for (const [k, v] of Object.entries(I18n.STRINGS.en)) {
    assert.ok(!v.includes('SYNC-SETUP.md') && !v.includes('PC-SCHEDULE.md'), 'EN key still references a doc: ' + k);
  }
  for (const [k, v] of Object.entries(I18n.STRINGS.bn)) {
    assert.ok(!v.includes('SYNC-SETUP.md') && !v.includes('PC-SCHEDULE.md'), 'BN key still references a doc: ' + k);
  }
  assert.ok(!/PC-SCHEDULE\.md/.test(appSrc), 'no PC-SCHEDULE.md left in app.js');
});
check('P5 status unified to Due; date hints gone; toast wraps', () => {
  assert.ok(!appSrc.includes("'Running with Due'"), 'no Running with Due option left');
  assert.ok(!appSrc.includes('dd/mm/yyyy</span>'), 'dd/mm hint spans gone');
  assert.ok(cssSrc.includes('overflow-wrap:break-word'), 'toast wraps long messages');
  assert.ok(I18n.STRINGS.bn['dash.totalDue'] === 'মোট বকেয়া', 'BN totalDue has no (Due) mix');
  assert.ok(I18n.STRINGS.bn['set.tplDue'] === 'বকেয়া মেসেজ', 'BN tplDue has no (Due) mix');
  assert.ok(appSrc.includes('bdt(Math.round(P.estCost * 100) / 100)'), 'Est. cost rounds to 2 decimals at display');
});

/* ---------- New feature: customer photo + page link ---------- */
check('NEW customer pageUrl field + photo (local-only) wired', () => {
  assert.ok(appSrc.includes('name="pageUrl"'), 'custForm has a pageUrl field');
  assert.ok(appSrc.includes('pageUrl: d.pageUrl.trim()'), 'pageUrl saves on the customer record');
  assert.ok(appSrc.includes("t('profile.pageLink')"), 'profile shows the page link');
  assert.ok(appSrc.includes("href=\"${esc(c.pageUrl)}\""), 'page link is clickable');
  assert.ok(appSrc.includes('custPhotoKey'), 'photo key helper exists');
  assert.ok(appSrc.includes("custPhotoSet(formCustId, file)"), 'photo attaches via the proof store');
  assert.ok(appSrc.includes("proofDataUrls(custPhotoKey(id))"), 'profile loads the photo');
  assert.ok(I18n.STRINGS.en['cust.photoHint'].includes('never synced'), 'photo hint says local-only');
  assert.ok(I18n.STRINGS.bn['cust.pageUrlLabel'] && I18n.STRINGS.en['cust.pageUrlLabel'], 'pageUrl label EN+BN');
  assert.ok(appSrc.includes('custPhotoDeleteBestEffort(d.id)'), 'photo deleted best-effort with the customer');
});
check('NEW Spend buttons on profile + PC customers row (Phase 2 picker)', () => {
  assert.ok(appSrc.includes('data-act="pickSpend" data-id="${id}" data-mode="add"'), 'profile modal Add Spend opens campaign picker');
  assert.ok(appSrc.includes('data-act="pickSpend" data-id="${id}" data-mode="total"'), 'profile modal Set Total opens campaign picker');
  const custTable = appSrc.slice(appSrc.indexOf('function custTable()'), appSrc.indexOf('function custCards()'));
  assert.ok(custTable.includes('data-act="pickSpend"'), 'PC customers row Spend buttons open picker');
  assert.ok(!custTable.includes('latestTx(c.id)'), 'Phase 2: row buttons never target latest tx automatically');
});

/* ---------- Versions ---------- */
check('V1 version is 2.5.6 / code 29 everywhere', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.version, '2.8.5');
  const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
  assert.ok(gradle.includes('versionCode 47') && gradle.includes('versionName "2.8.5"'));
  const main = fs.readFileSync(path.join(REPO, 'android/app/src/main/java/com/digibhai/campaignmanager/MainActivity.java'), 'utf8');
  assert.ok(main.includes('error.html?v=2.8.5'));
  assert.ok(htmlSrc.includes('Version 2.8.5'));
  assert.ok(!appSrc.includes("'2.5.2'"), 'no stale 2.5.2 fallback in app.js');
});

console.log(`review-fixes-246 tests passed (${passed} checks)`);
