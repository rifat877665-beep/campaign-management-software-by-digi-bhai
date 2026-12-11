'use strict';
/* Campaign Management Software by Digi Bhai — v2.5.1 build tests.
   Static source checks (no DOM, no Firebase) + pure-logic checks:
   1. Phone updater: no fetch+blob for the APK download — the asset URL is
      opened in the system browser (location.assign; Capacitor's
      shouldOverrideUrlLoading -> ACTION_VIEW intent). window.open is NOT
      used (Capacitor's WebChromeClient has no onCreateWindow, so it drops
      new-window requests). Clear EN+BN "downloading in browser" message.
   2. PC download progress: main sends 'updater:progress', preload exposes
      onProgress, app.js hooks it once and updates a progress bar.
   3. PC "Run installer": main spawns the installer detached FIRST, then
      app.quit() — never shell.openPath while the app stays running.
   4. No Portable: package.json has no portable target/config, dist script
      is nsis-only.
   5. Version 2.5.1 / versionCode 24 everywhere it is stamped. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const mainSrc = fs.readFileSync(path.join(REPO, 'main.js'), 'utf8');
const preloadSrc = fs.readFileSync(path.join(REPO, 'preload.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
const mainActivity = fs.readFileSync(path.join(REPO, 'android/app/src/main/java/com/digibhai/campaignmanager/MainActivity.java'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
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

/* ---------- 1. Phone updater: releases PAGE in the system browser, no fetch+blob ----------
   v2.5.5 — the phone no longer navigates to the direct binary asset URL
   (the WebView could swallow it without ever reaching the browser);
   it opens the release TAG page (HTML) so Capacitor's
   shouldOverrideUrlLoading fires the browser intent, and the user taps
   the APK there. */
check('phone download opens the releases page in the system browser, no fetch+blob', () => {
  const body = fnBody(appSrc, 'async function downloadUpdate()');
  assert.ok(body.includes('window.Capacitor'), 'phone branch is Capacitor-gated');
  assert.ok(body.includes('window.location.assign(pageUrl)'), 'releases page URL is navigated to (Capacitor launchIntent -> system browser)');
  assert.ok(!body.includes('window.location.assign(asset.url)'), 'direct binary asset URL is NOT navigated to any more (v2.5.5)');
  assert.ok(!body.includes("window.open(asset.url"), 'window.open is NOT used for the asset (dropped by the WebView)');
  // The fetch+blob path must not exist in the PHONE (Capacitor) branch:
  // slice from the Capacitor branch to the final else (plain-web fallback).
  const capStart = body.indexOf('} else if (window.Capacitor) {');
  const webStart = body.indexOf('} else {', capStart);
  assert.ok(capStart > 0 && webStart > capStart, 'Capacitor branch found before the web fallback');
  const capBranch = body.slice(capStart, webStart);
  assert.ok(!capBranch.includes('.blob()'), 'no blob() in the phone branch');
  assert.ok(!capBranch.includes('createObjectURL'), 'no createObjectURL in the phone branch');
  assert.ok(!/a\.click\(\)/.test(capBranch), 'no anchor-click download in the phone branch');
  assert.ok(!capBranch.includes('fetchImpl'), 'no fetch() of the asset in the phone branch');
  assert.ok(body.includes("t('upd.openingBrowser')"), 'opening-browser message shown');
  assert.ok(body.includes("t('upd.browserDownloading')"), 'browser-downloading message shown');
  assert.ok(body.includes("updaterState.downloadedPath = 'browser:' + (updaterState.tagName || asset.name)"), 'browser download is recorded with a browser: marker');
  // The Settings hint renders the browser message, not a fake file path.
  assert.ok(appSrc.includes("startsWith('browser:')"), 'settings UI distinguishes the browser-download state');
  assert.ok(appSrc.includes("t('upd.browserDownloading')"), 'settings hint shows the browser-downloading text');
  // i18n parity for the new keys + honest wording (never silent install).
  for (const k of ['upd.openingBrowser', 'upd.browserDownloading', 'upd.installerStarting']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], k + ' EN+BN');
  }
  assert.ok(I18n.STRINGS.en['upd.browserDownloading'].includes('never installs silently'), 'EN says Android never installs silently');
  assert.ok(I18n.STRINGS.bn['upd.browserDownloading'].includes('কখনো নিজে থেকে ইনস্টল করে না'), 'BN says Android never installs by itself');
});

/* ---------- 2. PC download progress ---------- */
check('PC download progress: main emits, preload exposes, app renders a bar', () => {
  assert.ok(mainSrc.includes("win.webContents.send('updater:progress'"), 'main sends updater:progress');
  assert.ok(mainSrc.includes('content-length'), 'total comes from content-length');
  assert.ok(preloadSrc.includes('onProgress:'), 'preload exposes updater.onProgress');
  assert.ok(appSrc.includes('window.api.updater.onProgress'), 'app.js subscribes to onProgress');
  assert.ok(appSrc.includes('updaterProgressHooked'), 'progress hook is subscribed only once');
  assert.ok(appSrc.includes('function onUpdaterProgress(p)'), 'onUpdaterProgress exists');
  assert.ok(appSrc.includes('id="updProgress"'), 'settings shows a <progress> bar while downloading');
  assert.ok(appSrc.includes('id="updProgressTxt"'), 'settings shows progress text');
  assert.ok(appSrc.includes('updaterState.downloading'), 'downloading flag drives the bar');
});

/* ---------- 3. PC Run installer: spawn first, then quit ---------- */
check('PC Run installer spawns the installer detached, then quits the app', () => {
  const i = mainSrc.indexOf("ipcMain.handle('updater:open'");
  assert.ok(i >= 0, 'updater:open handler exists');
  const body = mainSrc.slice(i, i + 1500);
  assert.ok(body.includes('spawn(filePath'), 'installer is spawned');
  assert.ok(body.includes('detached: true'), 'spawn is detached so it survives the quit');
  assert.ok(body.includes('.unref()'), 'spawned installer is unrefed');
  assert.ok(body.includes('app.quit()'), 'app quits after spawning');
  assert.ok(body.indexOf('spawn(filePath') < body.indexOf('app.quit()'), 'spawn comes BEFORE quit');
  assert.ok(!body.includes('shell.openPath'), 'shell.openPath is gone from updater:open (it left the app running)');
  assert.ok(body.includes('updaterSafeName(filePath)'), 'filename is still validated');
  assert.ok(body.includes("file is not in Downloads"), 'Downloads-folder check kept');
  assert.ok(appSrc.includes("t('upd.installerStarting')"), 'user is warned the app will close');
});

/* ---------- 4. No Portable ---------- */
check('no Portable anywhere in the build config', () => {
  assert.strictEqual(pkg.build.win.target.length, 1, 'exactly one win target');
  assert.strictEqual(pkg.build.win.target[0].target, 'nsis', 'the only win target is nsis');
  assert.ok(!pkg.build.portable, 'no portable build config');
  assert.ok(!/portable/i.test(pkg.scripts.dist), 'dist script has no portable');
  assert.ok(pkg.build.win.signAndEditExecutable === true, 'signAndEditExecutable stays true');
});

/* ---------- 5. Version 2.7.5 / versionCode 41 everywhere (bumped per release; v2.5.1 fixture below stays) ---------- */
check('version 2.7.4 / versionCode 41 stamped everywhere', () => {
  assert.strictEqual(pkg.version, '2.7.5', 'package.json version');
  assert.strictEqual(DU.APP_VERSION, '2.7.5', 'drive-updater APP_VERSION');
  assert.strictEqual(DU.APP_VERSION_CODE, 41, 'drive-updater APP_VERSION_CODE');
  assert.ok(/versionCode 41\b/.test(gradle), 'build.gradle versionCode 41');
  assert.ok(/versionName "2.7.5-phase2-gate3prep-pending-D8"/.test(gradle), 'build.gradle versionName 2.7.5-phase2-gate3prep-pending-D8');
  assert.ok(mainActivity.includes('?v=2.7.5'), 'MainActivity error.html ?v=2.7.5');
  assert.ok(htmlSrc.includes('Version 2.7.5'), 'index.html verTxt 2.5.5');
  assert.ok(!/2\.5\.2/.test(appSrc.replace(/v2\.5\.2/g, '')), 'no bare 2.5.2 version stamp left in app.js');
});

/* ---------- pickUpdateAsset still: Setup on PC, APK on phone ---------- */
check('pickUpdateAsset: Setup on PC, APK on phone, no Portable in v2.5.1 assets', () => {
  const rel = { tag_name: 'v2.5.1', draft: false, prerelease: false, assets: [
    { name: 'Campaign-Management-Software-by-Digi-Bhai-2.5.1.apk', browser_download_url: 'https://example.invalid/app.apk', size: 10000000 },
    { name: 'Campaign-Management-Software-by-Digi-Bhai-Setup-2.5.1.exe', browser_download_url: 'https://example.invalid/setup.exe', size: 85000000 },
    { name: 'Campaign-Management-Software-by-Digi-Bhai-Windows-2.5.1.zip', browser_download_url: 'https://example.invalid/win.zip', size: 120000000 },
    { name: 'Campaign-Management-Software-by-Digi-Bhai-v2.5.1-source.zip', browser_download_url: 'https://example.invalid/src.zip', size: 1000000 },
    { name: 'INSTALL-BINARIES.md', browser_download_url: 'https://example.invalid/doc.md', size: 10000 }
  ] };
  assert.strictEqual(DU.pickUpdateAsset(rel, 'electron').name, 'Campaign-Management-Software-by-Digi-Bhai-Setup-2.5.1.exe', 'PC picks Setup');
  assert.strictEqual(DU.pickUpdateAsset(rel, 'capacitor').name, 'Campaign-Management-Software-by-Digi-Bhai-2.5.1.apk', 'phone picks APK');
  assert.ok(!rel.assets.some(a => /portable/i.test(a.name)), 'no Portable asset in the v2.5.1 set');
});

console.log('review-fixes-251: ' + passed + ' checks passed');
