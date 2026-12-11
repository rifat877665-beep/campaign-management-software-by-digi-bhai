'use strict';
/* Campaign Management Software by Digi Bhai — v2.5.2 build tests.
   Phone-UI fix release (audit 8 Dec 2026, pending-changes items 11+13):
   1. Header: "last checked" text removed (it caused the phone header
      overflow); language switch out of the phone header; command-check
      button made prominent; overflow-x guard on html/body.
   2. FAB: phone-only floating "+" button, per-view action, above the
      bottom nav; pageActions row hidden on phone; last card stays
      reachable (extra bottom padding).
   3. Search -> icon: Customers + Transactions search becomes a 🔍
      toggle that expands a full-width field (same ids, same filtering);
      filter toggle sits on the same row.
   4. Customer card: Set Total Spend FIRST + pri; duplicate Edit removed
      (Edit lives in the profile modal).
   5. Transaction card: Note + Edit are icon-only.
   6. Fund card: Edit is icon-only; short "+ ডলার লোড" label on phone.
   7. Dashboard: duplicate "+ নতুন কাস্টমার" removed; rate editor moved
      to Settings -> General (fields + save with the same validation);
      dashboard shows the computed customer rate on one line.
   8. Report: margin eye button sits next to the period select.
   9. WhatsApp (item 11): phone/Capacitor path uses location.assign,
      not window.open (the WebView silently drops window.open).
   10. Phone updater re-verified (added requirement): check -> pick
      (.apk) -> browser download -> clear next-step messaging; an
      available release with no installer for this device now explains
      itself instead of showing an update with no download button.
   11. Version 2.7.5 / versionCode 41 everywhere; no Portable. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
const mainActivity = fs.readFileSync(path.join(REPO, 'android/app/src/main/java/com/digibhai/campaignmanager/MainActivity.java'), 'utf8');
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

/* ---------- 1. Header: last-checked text gone, lang out of phone header, prominent command check, overflow guard ---------- */
check('header is slim: no last-checked span, language switch hidden on phone, command check prominent, overflow guard', () => {
  assert.ok(!htmlSrc.includes('id="bridgeLastChecked"'), 'last-checked span is gone from the header');
  assert.ok(htmlSrc.includes('id="syncPill"') && htmlSrc.includes('id="bridgeCheckBtn"') && htmlSrc.includes('id="settingsGear"'), 'title + sync dot + command check + gear remain');
  assert.ok(htmlSrc.includes('id="langSwitch"'), 'language switch still exists in the DOM (PC shows it)');
  assert.ok(cssSrc.includes('#langSwitch{display:none}'), 'phone header hides the language switch (Settings has the same control)');
  assert.ok(!appSrc.includes("$('#bridgeLastChecked')"), 'no JS fills a header last-checked span any more');
  assert.ok(appSrc.includes('id="bridgeCmdLine"'), 'last-checked time lives in Settings -> Bridge');
  // Prominent command-check button: accent border + tint + brand text.
  assert.ok(cssSrc.includes('border:1px solid var(--brand);background:rgba(0,108,255,.10);color:var(--brand)'), 'command-check button is accent-styled');
  // Overflow-x guard: a too-wide row can never shift the whole app sideways again.
  assert.ok(cssSrc.includes('overflow-x:hidden'), 'overflow-x:hidden guard present');
  assert.ok(cssSrc.includes('overflow-x:clip'), 'overflow-x:clip guard present (keeps sticky working where supported)');
});

/* ---------- 2. FAB ---------- */
check('FAB exists, phone-only, per-view action, above the bottom nav, last card reachable', () => {
  assert.ok(htmlSrc.includes('id="fab"'), 'FAB button exists in the page');
  assert.ok(htmlSrc.includes('class="fab fab-hidden"'), 'FAB starts hidden (JS shows it per view)');
  assert.ok(cssSrc.includes('.fab{display:none}'), 'FAB is hidden on PC');
  assert.ok(cssSrc.includes('.fab{display:inline-flex'), 'FAB shows on phone');
  assert.ok(cssSrc.includes('width:56px;height:56px'), 'FAB is 56px round');
  assert.ok(cssSrc.includes('bottom:calc(60px + env(safe-area-inset-bottom) + 16px)'), 'FAB sits above the bottom nav');
  assert.ok(cssSrc.includes('z-index:45'), 'FAB z-index 45: above the bottom nav (40), below modals (50)');
  assert.ok(cssSrc.includes('#view{padding:10px 14px 84px}'), 'phone view has extra bottom padding so the last card scrolls above the FAB');
  assert.ok(appSrc.includes("const FAB_ACTIONS = { dashboard: 'newTx', tx: 'newTx', customers: 'newCust', fund: 'newFund' }"), 'FAB action changes per view');
  assert.ok(appSrc.includes('function updateFab()'), 'updateFab exists');
  assert.ok(appSrc.includes('updateFab();'), 'render() refreshes the FAB');
  assert.ok(appSrc.includes("$('#fab').addEventListener('click', () => actions.fab())"), 'FAB is wired (it lives outside #view)');
  assert.ok(appSrc.includes('fab: () =>'), 'fab action dispatches per view');
  assert.ok(I18n.STRINGS.en['fund.newShort'] && I18n.STRINGS.bn['fund.newShort'], 'fund.newShort key EN+BN (short phone label)');
  assert.strictEqual(I18n.STRINGS.en['fund.newShort'], '+ Fund Transaction', 'EN short label is "+ Fund Transaction" (v2.7.4 rename)');
  assert.strictEqual(I18n.STRINGS.bn['fund.newShort'], '+ ফান্ড লেনদেন', 'BN short label is "+ ফান্ড লেনদেন" (v2.7.4 rename)');
  // The top pageActions row is hidden on phone (the FAB replaces it); PC keeps #topActions.
  assert.ok(!cssSrc.includes('.page-actions{display:flex'), 'pageActions row no longer shows on phone');
  assert.ok(cssSrc.includes('.page-actions{display:none}'), 'pageActions row is hidden');
  assert.ok(appSrc.includes("const v = $('#view'), top = $('#topActions');"), 'PC header actions (#topActions) still exist');
});

/* ---------- 3. Search -> icon ---------- */
check('search is an icon toggle (same ids, same filtering); filter toggle shares the row', () => {
  for (const act of ['toggleCustSearch', 'toggleTxSearch']) {
    assert.ok(appSrc.includes(act + ':'), act + ' action exists');
  }
  assert.ok(appSrc.includes('data-act="toggleCustSearch"'), 'Customers search toggle button exists');
  assert.ok(appSrc.includes('data-act="toggleTxSearch"'), 'Transactions search toggle button exists');
  assert.ok(appSrc.includes('id="fq"'), 'Customers search keeps id #fq');
  assert.ok(appSrc.includes('id="tq"'), 'Transactions search keeps id #tq');
  assert.ok(appSrc.includes("$('#fq').oninput"), 'Customers search still filters on input');
  assert.ok(appSrc.includes("$('#tq').oninput"), 'Transactions search still filters on input');
  assert.ok(appSrc.includes('search-collapsed'), 'collapsed search input is marked');
  assert.ok(cssSrc.includes('.search-collapsed{display:none}'), 'collapsed search is hidden on phone only');
  assert.ok(cssSrc.includes('.toolbar .search-toggle{display:none}'), 'search toggle is hidden on PC (input always visible there)');
  assert.ok(cssSrc.includes('.toolbar .filter-toggle{width:auto;margin:0;flex:0 0 auto}'), 'filter toggle inside the toolbar is compact, not full-width');
  // The old standalone full-width filter buttons are gone from both views.
  assert.ok(!appSrc.includes('<button class="btn filter-toggle" data-act="toggleCustFilters">'), 'Customers filter toggle is no longer a standalone full-width row');
  assert.ok(!appSrc.includes('<button class="btn filter-toggle" id="filterToggle"'), 'Transactions filter toggle is no longer a standalone full-width row');
  // The Transactions search moved OUT of the collapsible filters block.
  const txBody = fnBody(appSrc, 'function viewTx(v, top)');
  assert.ok(txBody.indexOf('id="tq"') < txBody.indexOf('id="txFilters"'), 'Transactions search sits outside the collapsible filters block');
});

/* ---------- 4. Customer card: Set Total Spend first + pri; Edit removed ----------
   v2.5.7 item 25 (view-first): Delete is gone from the card too — both
   Edit and Delete now live in the profile modal / edit form. */
check('customer card: Set Total Spend first + pri, Edit + Delete removed (both stay in the profile modal / edit form)', () => {
  const body = fnBody(appSrc, 'function custCards()');
  assert.ok(body.indexOf('data-mode="total"') < body.indexOf('data-mode="add"'), 'Phase 2 picker: Set Total Spend comes before Add Spend in the card');
  assert.ok(body.includes('class="btn pri" data-act="pickSpend" data-id="${c.id}" data-mode="total"'), 'Set Total Spend picker is the primary button');
  assert.ok(!body.includes('editCust'), 'duplicate Edit button is gone from the customer card');
  assert.ok(!body.includes('delCust'), 'Delete is gone from the customer card (view-first)');
  assert.ok(appSrc.includes('data-act="editCust"'), 'Edit still exists somewhere (profile modal)');
  // Labels and behaviour of the spend buttons are untouched.
  assert.ok(body.includes("t('tx.addSpend')") && body.includes("t('tx.setTotalSpend')"), 'spend button labels unchanged');
});

/* ---------- 5. Transaction card: Note icon-only; Edit/Delete moved to the detail view ----------
   v2.5.7 item 25 (view-first): Edit + Delete no longer sit on the card. */
check('transaction card: Note is icon-only; Edit + Delete moved to the detail view', () => {
  const body = fnBody(appSrc, 'function txCards()');
  assert.ok(body.includes('icon-only" data-act="viewNote"'), 'Note is icon-only');
  assert.ok(!body.includes('data-act="editTx"'), 'Edit is gone from the card (detail view now)');
  assert.ok(!body.includes('data-act="delTx"'), 'Delete is gone from the card (detail view now)');
  assert.ok(body.includes('data-act="viewTx"'), 'View button opens the detail view');
  assert.ok(!body.includes("📝 ${esc(t('tx.noteBtn'))}"), 'Note no longer takes a full button slot');
  assert.ok(!body.includes("✏️ ${esc(t('common.edit'))}"), 'Edit no longer takes a full button slot');
  assert.ok(body.includes('title="${esc(t(\'tx.viewNote\'))}"'), 'Note keeps its name in title');
  assert.ok(appSrc.includes('data-act="editTx"'), 'Edit still exists somewhere (detail view)');
  assert.ok(body.includes("t('tx.addSpend')") && body.includes("t('tx.setTotalSpend')"), 'spend button labels unchanged');
});

/* ---------- 6. Fund card: Edit/Delete moved to the detail view; purchase-log checkbox untouched ----------
   v2.5.7 item 25 (view-first). v2.5.8, item 34 (user override): on the
   PHONE fund card View AND Edit stay in front, Delete only inside the
   detail view; the PC table is unchanged (item 40: PC Add Fund is good). */
check('fund card: phone card has View + Edit in front, Delete only inside; PC table unchanged; purchase-log checkbox untouched', () => {
  const body = fnBody(appSrc, 'function viewFund(v, top)');
  const tablePart = body.slice(0, body.indexOf('phone-cards'));
  const cardsPart = body.slice(body.indexOf('phone-cards'));
  assert.ok(cardsPart.includes('data-act="editFund"'), 'phone fund card has Edit in front (item 34)');
  assert.ok(cardsPart.includes('data-act="viewFund"'), 'phone fund card has View in front (item 34)');
  assert.ok(!body.includes('data-act="delFund"'), 'fund Delete is gone from both table and card (detail view only, item 34)');
  assert.ok(!tablePart.includes('data-act="editFund"'), 'PC fund table still has no Edit in front (item 40)');
  assert.ok(appSrc.includes('data-act="editFund"'), 'Edit still exists somewhere (detail view)');
  assert.ok(appSrc.includes('name="addPurchase"'), '"ডলার কেনার লগেও যোগ করো" checkbox still exists');
  assert.ok(appSrc.includes("t('fund.addToPurchaseLog')"), 'purchase-log label key still used');
});

/* ---------- 7. Dashboard: no duplicate new-customer; compact inline rate editor (v2.5.7 item 10) ----------
   The v2.5.2 "rate editor moved to Settings" contract is partly
   superseded: a compact inline editor is back on the Dashboard
   (dashRate + saveDashRate), the full editor stays in Settings, and
   the one-line customer rate is still shown. */
check('dashboard: no duplicate new-customer button; compact inline rate editor on the Dashboard + full editor in Settings, one-line rate shown', () => {
  const body = fnBody(appSrc, 'function viewDashboard(v, top)');
  const newCustCount = (body.match(/newCust/g) || []).length;
  assert.strictEqual(newCustCount, 1, 'newCust appears exactly once on the dashboard (empty-state onboarding only)');
  assert.ok(body.includes('dash.restoreBackup'), 'the one newCust is in the empty-state onboarding card');
  assert.ok(!body.includes('id="dBase"') && !body.includes('id="dMargin"'), 'no old rate inputs on the dashboard any more');
  assert.ok(!body.includes('saveRate'), 'no old saveRate button on the dashboard any more');
  assert.ok(!appSrc.includes('saveRate: () =>'), 'saveRate action is gone (Settings saves the rate now)');
  assert.ok(body.includes('id="dashRate"'), 'compact inline rate input on the Dashboard');
  assert.ok(body.includes('data-act="saveDashRate"'), 'compact inline rate save on the Dashboard');
  assert.ok(appSrc.includes('saveDashRate:'), 'saveDashRate action exists');
  assert.ok(body.includes("t('dash.custRate')") && body.includes('C.customerRate(s)'), 'dashboard shows the computed customer rate on one line');
  // Settings -> General still holds the full rate editor.
  assert.ok(appSrc.includes('id="sBaseRate"'), 'Settings General has the base-rate field');
  assert.ok(appSrc.includes('id="sMarginPct"'), 'Settings General has the margin field');
  assert.ok(appSrc.includes("t('dash.baseRate')") && appSrc.includes("t('dash.baseMargin')"), 'rate fields reuse the dashboard labels');
  assert.ok(appSrc.includes('baseRate: b, marginPct: m'), 'saveSettings saves base rate + margin');
  assert.ok(appSrc.includes("if (!(b > 0) || m < 0 || m >= 100) return toast(t('set.invalidRate'), true);"), 'saveSettings validates the rate like saveRate did');
  assert.ok(!I18n.STRINGS.en['set.rateOnDashboard'].includes('Dashboard'), 'EN hint no longer says the rate is on the Dashboard');
  assert.ok(!I18n.STRINGS.bn['set.rateOnDashboard'].includes('ড্যাশবোর্ড'), 'BN hint no longer says the rate is on the Dashboard');
});

/* ---------- 8. Report: eye button next to the period select ---------- */
check('report: margin eye button sits next to the period select, no own row', () => {
  const body = fnBody(appSrc, 'function viewReports(v, top)');
  assert.ok(!body.includes('pageActions('), 'Report no longer renders a pageActions row');
  assert.ok(body.includes("top.innerHTML = '';"), 'Report no longer puts the eye button in the PC header either');
  const tb = body.indexOf('<div class="toolbar"><select id="rp">');
  const eye = body.indexOf('data-act="toggleMargin"', tb);
  const rc = body.indexOf('id="rc"', tb);
  assert.ok(tb > 0 && eye > tb && rc > eye, 'eye button sits in the toolbar between the period select and the custom dates');
});

/* ---------- 9. WhatsApp: phone path uses location.assign, not window.open ---------- */
check('WhatsApp on the phone opens via location.assign (no window.open on the phone path)', () => {
  assert.ok(appSrc.includes('function openWaUrl(url)'), 'shared openWaUrl helper exists');
  const helper = fnBody(appSrc, 'function openWaUrl(url)');
  assert.ok(helper.includes('window.api.openWhatsApp(url)'), 'PC still uses the Electron opener');
  assert.ok(helper.includes('window.Capacitor') && helper.includes('window.location.assign(url)'), 'phone/Capacitor uses location.assign');
  assert.ok(helper.includes("window.open(url, '_blank')"), 'plain web still opens a new tab');
  const wa = fnBody(appSrc, 'wa: d => {');
  assert.ok(wa.includes('openWa(') && appSrc.includes('function openWa(customerId, kind, txId)'), 'Phase 2 wa action uses campaign-aware openWa helper');
  assert.ok(!wa.includes('window.open'), 'wa action has no window.open left');
  const share = fnBody(appSrc, 'receiptShare: d => {');
  assert.ok(share.includes('openWaUrl(url)'), 'receipt share uses the helper');
  assert.ok(!share.includes('window.open'), 'receipt share has no window.open left');
  // The four WhatsApp places all go through the one wa action.
  for (const anchor of ['data-kind="${Report.waKindForItem(it)}"', 'data-act="wa" data-id="${c.id}"', 'data-kind="${Report.waKindForRow(r)}"']) {
    assert.ok(appSrc.includes(anchor), 'WhatsApp entry point still present: ' + anchor);
  }
});

/* ---------- 10. Phone updater re-verified ---------- */
check('phone updater: check -> .apk pick -> browser download -> clear next step; no-asset case explains itself', () => {
  // Check: GitHub API, version-number comparison, never a downgrade.
  assert.ok(DU.checkForUpdate, 'checkForUpdate exists');
  // Pick: Android must get the .apk, never anything else.
  const rel252 = { tag_name: 'v2.5.2', draft: false, prerelease: false, assets: [
    { name: 'Campaign-Management-Software-by-Digi-Bhai-2.5.2.apk', browser_download_url: 'https://example.invalid/app.apk', size: 9000000 },
    { name: 'Campaign-Management-Software-by-Digi-Bhai-Setup-2.5.2.exe', browser_download_url: 'https://example.invalid/setup.exe', size: 85000000 },
    { name: 'Campaign-Management-Software-by-Digi-Bhai-Windows-2.5.2.zip', browser_download_url: 'https://example.invalid/win.zip', size: 120000000 },
    { name: 'Campaign-Management-Software-by-Digi-Bhai-v2.5.2-source.zip', browser_download_url: 'https://example.invalid/src.zip', size: 1000000 },
    { name: 'INSTALL-BINARIES.md', browser_download_url: 'https://example.invalid/doc.md', size: 10000 }
  ] };
  assert.strictEqual(DU.pickUpdateAsset(rel252, 'capacitor').name, 'Campaign-Management-Software-by-Digi-Bhai-2.5.2.apk', 'phone picks the APK');
  assert.strictEqual(DU.pickUpdateAsset(rel252, 'electron').name, 'Campaign-Management-Software-by-Digi-Bhai-Setup-2.5.2.exe', 'PC picks Setup');
  assert.ok(!rel252.assets.some(a => /portable/i.test(a.name)), 'no Portable asset in the v2.5.2 set');
  // A release with no .apk must pick nothing (not the .exe, not the zip).
  const relNoApk = { tag_name: 'v2.5.2', draft: false, prerelease: false, assets: [
    { name: 'Campaign-Management-Software-by-Digi-Bhai-Setup-2.5.2.exe', browser_download_url: 'https://example.invalid/setup.exe', size: 1 }
  ] };
  assert.strictEqual(DU.pickUpdateAsset(relNoApk, 'capacitor'), null, 'no APK in the release -> no asset for the phone');
  // Gap fix: an available update with no asset for this device explains itself.
  const resultHtml = fnBody(appSrc, 'function updaterResultHtml()');
  assert.ok(resultHtml.includes("t('upd.noAsset')"), 'available-but-no-asset shows the no-asset explanation');
  assert.ok(resultHtml.includes('updaterState.asset'), 'the explanation is gated on the missing asset');
  // Download: the phone branch navigates to the RELEASES PAGE (browser),
  // not the asset URL — v2.5.5 (the WebView could swallow a binary URL
  // without ever reaching the browser; an HTML page always fires the intent).
  const dl = fnBody(appSrc, 'async function downloadUpdate()');
  const capStart = dl.indexOf('} else if (window.Capacitor) {');
  const webStart = dl.indexOf('} else {', capStart);
  const capBranch = dl.slice(capStart, webStart);
  assert.ok(capBranch.includes('window.location.assign(pageUrl)'), 'phone navigates to the releases page (system browser)');
  assert.ok(!capBranch.includes('window.location.assign(asset.url)'), 'direct binary asset URL is NOT navigated to any more (v2.5.5)');
  assert.ok(!capBranch.includes('.blob()') && !capBranch.includes('fetchImpl'), 'no fetch/blob in the phone branch');
  assert.ok(dl.includes("t('upd.browserDownloading')"), 'browser-downloading message shown');
  assert.ok(appSrc.includes("startsWith('browser:')"), 'settings UI distinguishes the browser-download state');
  // The download button only shows when there IS an asset to download.
  assert.ok(appSrc.includes("updaterState.status === 'available' && updaterState.asset ?"), 'download button is gated on an asset existing');
});

/* ---------- 11. No Portable ---------- */
check('no Portable anywhere in the build config', () => {
  assert.strictEqual(pkg.build.win.target.length, 1, 'exactly one win target');
  assert.strictEqual(pkg.build.win.target[0].target, 'nsis', 'the only win target is nsis');
  assert.ok(!pkg.build.portable, 'no portable build config');
  assert.ok(!/portable/i.test(pkg.scripts.dist), 'dist script has no portable');
  assert.ok(pkg.build.win.signAndEditExecutable === true, 'signAndEditExecutable stays true');
});

/* ---------- 12. Version 2.7.5 / versionCode 41 everywhere ---------- */
check('version 2.7.4 / versionCode 41 stamped everywhere', () => {
  assert.strictEqual(pkg.version, '2.7.5', 'package.json version');
  assert.strictEqual(DU.APP_VERSION, '2.7.5', 'drive-updater APP_VERSION');
  assert.strictEqual(DU.APP_VERSION_CODE, 41, 'drive-updater APP_VERSION_CODE');
  assert.ok(/versionCode 41\b/.test(gradle), 'build.gradle versionCode 41');
  assert.ok(/versionName "2.7.5-phase2-gate3prep-pending-D8"/.test(gradle), 'build.gradle versionName 2.7.5-phase2-gate3prep-pending-D8');
  assert.ok(mainActivity.includes('?v=2.7.5'), 'MainActivity error.html ?v=2.7.5');
  assert.ok(htmlSrc.includes('Version 2.7.5'), 'index.html verTxt 2.5.5');
  assert.ok(!/2\.5\.2/.test(appSrc.replace(/v2\.5\.2/g, '')), 'no bare 2.5.2 version stamp left in app.js (comments aside)');
});

/* ---------- async: mocked GitHub API check ---------- */
(async () => {
  const relJson = { tag_name: 'v2.5.2', draft: false, prerelease: false, body: 'phone UI fixes', assets: [
    { name: 'Campaign-Management-Software-by-Digi-Bhai-2.5.2.apk', browser_download_url: 'https://example.invalid/app.apk', size: 9000000 },
    { name: 'Campaign-Management-Software-by-Digi-Bhai-Setup-2.5.2.exe', browser_download_url: 'https://example.invalid/setup.exe', size: 85000000 }
  ] };
  const mockFetch = async () => ({ ok: true, json: async () => relJson });
  const r = await DU.checkForUpdate({ fetchImpl: mockFetch, currentVersion: '2.5.1' });
  assert.strictEqual(r.ok, true, 'mocked API check succeeds');
  assert.strictEqual(r.available, true, 'v2.5.2 is newer than the installed 2.5.1');
  assert.strictEqual(r.latest, '2.5.2', 'latest version is 2.5.2');
  assert.strictEqual(DU.pickUpdateAsset(r, 'capacitor').name, 'Campaign-Management-Software-by-Digi-Bhai-2.5.2.apk', 'phone check picks the APK');
  assert.strictEqual(DU.pickUpdateAsset(r, 'electron').name, 'Campaign-Management-Software-by-Digi-Bhai-Setup-2.5.2.exe', 'PC check picks Setup');
  // Same version -> not available (never a downgrade / reinstall prompt).
  const r2 = await DU.checkForUpdate({ fetchImpl: mockFetch, currentVersion: '2.5.2' });
  assert.strictEqual(r2.available, false, 'up-to-date when already on 2.5.2');
  passed++;
  console.log('PASS phone updater check finds v2.5.2 from the GitHub API and picks the APK');
  console.log('review-fixes-252: ' + passed + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
