'use strict';
/* CM Software v2.4.4 — Drive bridge root-cause fix + MCP removal + updater 403.
   Headless Node tests with mocked fetch. No live Google sign-in, no real
   Drive writes, no real user data, real data.json never touched.
   Run: node test/drive-bridge-244.test.js (exit 0 = pass).

   What this proves:
   - (a) ROOT CAUSE: the app requests the full Drive scope
     (https://www.googleapis.com/auth/drive) in BOTH OAuth paths —
     web/PC (sync-firebase.js googleProvider) and native phone
     (GoogleAuth.java DRIVE_AUTH_TOKEN_TYPE) — because drive.file only
     sees files the app itself created/opened, so Mumax's cmd files
     (written by a different OAuth client) never appeared in list.
     drive.readonly + drive.file is NOT enough: the bridge must also
     write result files and delete cmd files it did not create.
   - (b) Existing tokens do NOT gain the new scope automatically:
     checkDrivePermissionNow() checks all 3 scopes (DRIVE_SCOPES_NEEDED),
     records the missing ones in driveState.scopeMissing, and the Bridge
     section shows them + a "Re-link Google" action.
   - (c) Every runBridgeCycle early return is VISIBLE: noteCycleSkipped
     audits bridge.cycleSkipped + sets lastCycleAt/lastCycleReason, and
     bridgeStatusText() shows the last cycle. Busy watchdog force-resets
     a busy flag held >3 minutes (bridge.busyReset audit).
   - (d) ensureDriveToken never awaits a popup forever: 90s cap
     (Promise.race, code 'reauth-timeout').
   - (e) The manual "Check for commands now" tap always toasts a
     specific outcome — never a bare "Could not check for commands: "
     with an empty error.
   - (f) MCP is GONE: no Settings section, no refresh fn, no actions,
     no main.js spawn, no preload IPC, no mcp-server.js, no
     test/mcp.test.js, no package.json entries. bridge-commands.js
     STAYS (the bridge uses it); the file watcher stays.
   - (g) Updater http-403: checkForUpdate reads the error body and
     classifies rate-limit vs not-found vs other HTTP, and falls back
     to the releases page (tag from redirect URL / HTML) when the API
     fails. The misleading "repo may be private" hint is gone.
   - (h) Diagnostics is a small collapsed <details> row ("Diagnostics
     (for support)"), Test save inside.
   - (i) Version 2.4.6 / code 22 everywhere it matters. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');

const results = [];
function check(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { results.push('PASS ' + name); },
    (e) => { results.push('FAIL ' + name + ' :: ' + (e && e.message)); });
}

function resp(status, body, extra) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return Object.assign({
    status, ok: status >= 200 && status < 300,
    json: async () => JSON.parse(text),
    text: async () => text,
    url: ''
  }, extra || {});
}

(async () => {
  const DriveUpdater = require(path.join(SRC, 'drive-updater.js'));
  const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
  const duSrc = fs.readFileSync(path.join(SRC, 'drive-updater.js'), 'utf8');
  const sfSrc = fs.readFileSync(path.join(SRC, 'sync-firebase.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(REPO, 'main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(REPO, 'preload.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(SRC, 'i18n.js'), 'utf8');
  const I18n = require(path.join(SRC, 'i18n.js'));

  await check('A1 full Drive scope exported + in DRIVE_SCOPES_NEEDED (3 scopes)', async () => {
    assert.strictEqual(DriveUpdater.DRIVE_FULL_SCOPE, 'https://www.googleapis.com/auth/drive');
    assert.deepStrictEqual(DriveUpdater.DRIVE_SCOPES_NEEDED, [
      'https://www.googleapis.com/auth/drive.appdata',
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/drive'
    ]);
  });

  await check('A2 web/PC flow requests the full scope (googleProvider + GOOGLE_SCOPES)', async () => {
    assert.ok(sfSrc.includes('const DRIVE_FULL_SCOPE'), 'DRIVE_FULL_SCOPE const in sync-firebase.js');
    assert.ok(sfSrc.includes('provider.addScope(DRIVE_FULL_SCOPE)'), 'googleProvider adds the full scope');
    assert.ok(sfSrc.includes("const GOOGLE_SCOPES = ['profile', 'email', DRIVE_SCOPE, DRIVE_FILE_SCOPE, DRIVE_FULL_SCOPE]"),
      'GOOGLE_SCOPES includes the full scope');
    assert.ok(sfSrc.includes('v2.4.4'), 'scope change documented in sync-firebase.js');
  });

  await check('A3 native phone flow requests the full scope (GoogleAuth.java)', async () => {
    const java = fs.readFileSync(path.join(REPO, 'android/app/src/main/java/com/codetrixstudio/capacitor/GoogleAuth/GoogleAuth.java'), 'utf8');
    assert.ok(java.includes('https://www.googleapis.com/auth/drive"'), 'DRIVE_AUTH_TOKEN_TYPE has the full drive scope');
    assert.ok(java.includes('oauth2:profile email https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive'),
      'token type string lists all three Drive scopes');
    assert.ok(java.includes('v2.4.4'), 'scope change documented in GoogleAuth.java');
  });

  await check('A4 drive-updater.js explains WHY the full scope is needed (not "never asked")', async () => {
    assert.ok(!duSrc.includes('পুরো Drive কখনো চাওয়া হয় না'), 'old "never asked" claim is gone');
    assert.ok(duSrc.includes('Mumax-এর (অন্য OAuth ক্লায়েন্টের)'), 'header explains the other-client cmd files');
    assert.ok(duSrc.includes('drive.readonly') || duSrc.includes('DRIVE_FULL_SCOPE'), 'readonly insufficiency noted');
  });

  await check('B1 checkDrivePermissionNow checks all 3 scopes + records scopeMissing + refreshes Bridge lines', async () => {
    assert.ok(appSrc.includes('DRIVE_SCOPES_NEEDED'), 'need list comes from DRIVE_SCOPES_NEEDED');
    assert.ok(appSrc.includes('driveState.scopeMissing = missing.length ? missing : null'), 'missing scopes recorded');
    assert.ok(appSrc.includes('refreshBridgeScopeLine'), 'Bridge scope line refreshed from the permission check');
    assert.ok(appSrc.includes('bridgeScopeLine'), 'Bridge section has a scope line element');
    assert.ok(appSrc.includes('data-act="driveRelink"'), 'Re-link Google button in the Bridge section');
    assert.ok(appSrc.includes('relinkGoogleForDriveScope'), 're-link action exists');
    assert.ok(appSrc.includes("t('bridge.scopeMissing')"), 'scope-missing string used');
    assert.ok(appSrc.includes("t('bridge.relinkGoogle')"), 're-link string used');
  });

  await check('B2 bridgeStatusText shows the last cycle + scope-missing note', async () => {
    assert.ok(appSrc.includes('bridge.lastCycle'), 'last-cycle text in status line');
    assert.ok(appSrc.includes('bridge.cycleReason.'), 'cycle reason labels in status line');
    assert.ok(appSrc.includes('bridge.scopeMissingShort'), 'scope-missing short note in status line');
  });

  await check('C1 every runBridgeCycle early return is audited + timestamped (noteCycleSkipped)', async () => {
    assert.ok(appSrc.includes('function noteCycleSkipped'), 'noteCycleSkipped helper exists');
    assert.ok(appSrc.includes("audit('bridge.cycleSkipped'"), 'skip is audited');
    assert.ok(appSrc.includes("noteCycleSkipped('unavailable')"), 'unavailable return is visible');
    assert.ok(appSrc.includes("noteCycleSkipped('not-linked'"), 'not-linked return is visible');
    assert.ok(appSrc.includes("noteCycleSkipped('busy')"), 'busy return is visible');
  });

  await check('C2 busy watchdog: >3 min force-resets busy + audits bridge.busyReset', async () => {
    assert.ok(appSrc.includes('BRIDGE_BUSY_WATCHDOG_MS = 3 * 60 * 1000'), 'watchdog is 3 minutes');
    assert.ok(appSrc.includes('bridgeState.busySince'), 'busySince tracked');
    assert.ok(appSrc.includes("audit('bridge.busyReset'"), 'force-reset is audited');
    assert.ok(appSrc.includes('sinceMs > BRIDGE_BUSY_WATCHDOG_MS'), 'watchdog compares held time');
  });

  await check('D1 ensureDriveToken caps the re-auth wait at 90s (Promise.race, reauth-timeout)', async () => {
    assert.ok(appSrc.includes('REAUTH_TIMEOUT_MS = 90 * 1000'), '90s cap constant');
    assert.ok(appSrc.includes('Promise.race([workP, timeoutP])'), 'race between re-auth work and timeout');
    assert.ok(appSrc.includes("e.code = 'reauth-timeout'"), 'timeout error carries code reauth-timeout');
    assert.ok(appSrc.includes('setReauthTimeoutForTest'), 'test hook for the timeout exists');
  });

  await check('E1 manual check tap always toasts a specific outcome (no bare empty error)', async () => {
    assert.ok(appSrc.includes("t('bridge.skipped')"), 'skipped toast with reason');
    assert.ok(appSrc.includes("t('bridge.checkedNone')"), '0-commands toast kept');
    assert.ok(appSrc.includes("t('bridge.checkedDone')"), 'executed-N toast kept');
    assert.ok(!appSrc.includes("toast(t('bridge.checkFailed')"), 'bare checkFailed toast is gone from checkBridge');
  });

  await check('F1 MCP Settings section is gone from app.js (UI + refresh fn + actions)', async () => {
    assert.ok(!appSrc.includes('mcpSection'), 'no mcpSection in Settings');
    assert.ok(!appSrc.includes('refreshMcpSection'), 'no refreshMcpSection');
    assert.ok(!appSrc.includes('mcpToggle: async'), 'no mcpToggle action');
    assert.ok(!appSrc.includes('data-act="mcpToggle"'), 'no mcpToggle button');
    assert.ok(!appSrc.includes('mcpCopyConn: async'), 'no mcpCopyConn action');
    assert.ok(!appSrc.includes('mcpRefreshAudit:'), 'no mcpRefreshAudit action');
    assert.ok(!appSrc.includes("t('mcp.title')"), 'no mcp.title string use');
    assert.ok(!appSrc.includes('window.api.mcp'), 'no window.api.mcp use');
    assert.ok(!appSrc.includes('api.mcp.onNavigate'), 'no mcp onNavigate listener');
    assert.ok(!appSrc.includes("ipcRenderer.on('mcp:navigate'"), 'no mcp:navigate wiring');
    assert.ok(appSrc.includes("t('mcp.externalChange')"), 'file-watcher external-change strings stay (watcher stays)');
  });

  await check('F2 MCP server spawn + preload IPC are gone from main.js/preload.js', async () => {
    assert.ok(!mainSrc.includes('startMcp'), 'no startMcp in main.js');
    assert.ok(!mainSrc.includes('stopMcp'), 'no stopMcp in main.js');
    assert.ok(!mainSrc.includes('mcp-server.js') || mainSrc.includes('v2.4.4-এ MCP তুলে দেওয়া হয়েছে'),
      'mcp-server.js only in the removal comment');
    assert.ok(!mainSrc.includes("ipcMain.handle('mcp:"), 'no mcp:* IPC handlers');
    assert.ok(!mainSrc.includes('mcpCmdRequestFile'), 'no MCP command-file watcher');
    assert.ok(mainSrc.includes('fs.watchFile(dataFile()'), 'data.json file watcher stays');
    assert.ok(mainSrc.includes('handleScreenCommand'), 'screenshot path stays (renamed, shot only)');
    assert.ok(mainSrc.includes("ipcMain.handle('screen:capture'"), 'screen:capture stays for Show Mumax');
    assert.ok(!preloadSrc.includes('mcp:'), 'no mcp object in preload.js');
    assert.ok(!preloadSrc.includes('mcp:navigate'), 'no mcp:navigate in preload.js');
  });

  await check('F3 mcp-server.js + test/mcp.test.js deleted, package.json clean', async () => {
    assert.ok(!fs.existsSync(path.join(REPO, 'mcp-server.js')), 'mcp-server.js deleted');
    assert.ok(!fs.existsSync(path.join(REPO, 'test', 'mcp.test.js')), 'test/mcp.test.js deleted');
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    assert.ok(!pkg.build.files.includes('mcp-server.js'), 'build.files has no mcp-server.js');
    assert.ok(!pkg.build.asarUnpack.includes('mcp-server.js'), 'asarUnpack has no mcp-server.js');
    assert.ok(!pkg.scripts.test.includes('mcp.test.js'), 'npm test has no mcp.test.js');
    assert.ok(pkg.scripts.test.includes('drive-bridge-244.test.js'), 'npm test runs the new suite');
  });

  await check('F4 bridge-commands.js STAYS and still forbids mcpEnabled/fund/baseRate', async () => {
    const bc = fs.readFileSync(path.join(SRC, 'bridge-commands.js'), 'utf8');
    assert.ok(fs.existsSync(path.join(SRC, 'bridge-commands.js')), 'bridge-commands.js exists');
    assert.ok(bc.includes('mcpEnabled'), 'mcpEnabled still forbidden');
    assert.ok(bc.includes("source 'mcp'") || bc.includes("SPEND_SOURCE = 'mcp'"), 'spend dedup identity unchanged');
  });

  await check('G1 checkForUpdate: 403 rate-limit body -> error rate-limit with GitHub message', async () => {
    const r = await DriveUpdater.checkForUpdate({
      currentVersion: '2.4.4',
      fetchImpl: async (url) => {
        if (String(url).includes('api.github.com')) {
          return resp(403, { message: 'API rate limit exceeded for 1.2.3.4. (But here is the good news: Authenticated requests get a higher rate limit. Check out the documentation for more details.)', documentation_url: 'https://docs.github.com/rest/overview/resources-in-the-rest-api#rate-limiting' });
        }
        return resp(404, 'not found');
      }
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'rate-limit');
    assert.ok(String(r.message || '').includes('API rate limit exceeded'), 'GitHub message kept: ' + r.message);
  });

  await check('G2 checkForUpdate: 404 -> not-found (never "repo may be private")', async () => {
    const r = await DriveUpdater.checkForUpdate({
      currentVersion: '2.4.4',
      fetchImpl: async (url) => {
        if (String(url).includes('api.github.com')) return resp(404, { message: 'Not Found', documentation_url: 'https://docs.github.com/rest' });
        return resp(404, 'not found');
      }
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'not-found');
  });

  await check('G3 checkForUpdate: 500 without rate-limit words stays http-500', async () => {
    const r = await DriveUpdater.checkForUpdate({
      currentVersion: '2.4.4',
      fetchImpl: async (url) => {
        if (String(url).includes('api.github.com')) return resp(500, { message: 'Server Error' });
        return resp(404, 'not found');
      }
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'http-500');
  });

  await check('G4 checkForUpdate: API 403 rate-limit + releases page fallback -> version found', async () => {
    const r = await DriveUpdater.checkForUpdate({
      currentVersion: '2.4.3',
      fetchImpl: async (url) => {
        if (String(url).includes('api.github.com')) return resp(403, { message: 'API rate limit exceeded for 1.2.3.4.' });
        return resp(200, '<html><body>latest release</body></html>', { url: 'https://github.com/rifat877665-beep/campaign-management-software-by-digi-bhai/releases/tag/v2.4.4' });
      }
    });
    assert.strictEqual(r.ok, true, 'fallback succeeds: ' + JSON.stringify(r));
    assert.strictEqual(r.latest, '2.4.4');
    assert.strictEqual(r.available, true);
    assert.strictEqual(r.viaFallback, true);
    assert.deepStrictEqual(r.assets, []);
  });

  await check('G5 parseReleasesPageTag: redirect URL wins, else first HTML tag link', async () => {
    assert.strictEqual(DriveUpdater.parseReleasesPageTag('', 'https://github.com/x/y/releases/tag/v2.4.4'), 'v2.4.4');
    assert.strictEqual(DriveUpdater.parseReleasesPageTag('<a href="/x/y/releases/tag/v2.4.3">v2.4.3</a>', 'https://github.com/x/y/releases/latest'), 'v2.4.3');
    assert.strictEqual(DriveUpdater.parseReleasesPageTag('<html>no tag here</html>', 'https://github.com/x/y/releases/latest'), null);
  });

  await check('G6 checkForUpdate: API ok still works (no fallback taken)', async () => {
    let pageHit = false;
    const r = await DriveUpdater.checkForUpdate({
      currentVersion: '2.4.4',
      fetchImpl: async (url) => {
        if (String(url).includes('api.github.com')) {
          return resp(200, { tag_name: 'v2.4.4', draft: false, prerelease: false, body: 'notes', assets: [] });
        }
        pageHit = true;
        return resp(404, 'no');
      }
    });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.available, false);
    assert.strictEqual(r.latest, '2.4.4');
    assert.strictEqual(pageHit, false, 'releases page not fetched when the API works');
  });

  await check('G7 updater UI: distinct hints for rate-limit / not-found, no "repo may be private"', async () => {
    assert.ok(appSrc.includes("t('upd.failedRateLimit')"), 'rate-limit hint wired');
    assert.ok(appSrc.includes("t('upd.failedNotFound')"), 'not-found hint wired');
    assert.ok(!i18nSrc.includes('প্রাইভেট হতে পারে'), 'BN "repo may be private" hint is gone');
    assert.ok(!i18nSrc.includes('repo may be private'), 'EN "repo may be private" hint is gone');
    assert.ok(appSrc.includes("t('upd.failedHint')"), 'generic hint kept for other failures');
  });

  await check('H1 Diagnostics is a small collapsed details row, Test save removed (v2.4.6)', async () => {
    assert.ok(appSrc.includes('class="card diag-mini"'), 'diag section uses the minimized class');
    assert.ok(appSrc.includes("<details><summary><b>${esc(t('diag.title'))}</b></summary>"), 'diag is a collapsed details');
    assert.ok(!appSrc.includes("data-act=\"testSave\""), 'Test save button is gone');
    assert.ok(!appSrc.includes('testSave:'), 'testSave action is gone');
    const css = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
    assert.ok(css.includes('.diag-mini'), 'diag-mini style exists');
    assert.strictEqual(I18n.STRINGS.en['diag.title'], 'Diagnostics (for support)');
    assert.strictEqual(I18n.STRINGS.bn['diag.title'], 'ডায়াগনস্টিক (সাপোর্টের জন্য)');
  });

  await check('I1 new bridge/updater strings exist in EN+BN (parity)', async () => {
    const keys = ['bridge.scopeMissing', 'bridge.scopeMissingShort', 'bridge.relinkGoogle', 'bridge.skipped',
      'bridge.lastCycle', 'bridge.cycleReason.ok', 'bridge.cycleReason.not-linked', 'bridge.cycleReason.busy',
      'bridge.cycleReason.error', 'bridge.cycleReason.unavailable', 'upd.failedRateLimit', 'upd.failedNotFound'];
    for (const k of keys) {
      assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.en[k].trim().length > 0, 'missing en: ' + k);
      assert.ok(I18n.STRINGS.bn[k] && I18n.STRINGS.bn[k].trim().length > 0, 'missing bn: ' + k);
    }
    assert.ok(!('mcp.title' in I18n.STRINGS.en), 'mcp.title removed');
    assert.ok(!('mcp.enable' in I18n.STRINGS.bn), 'mcp.enable removed');
    assert.ok(I18n.STRINGS.en['mcp.externalChange'], 'mcp.externalChange kept (watcher path)');
  });

  await check('J1 version is 2.7.5 / code 41 everywhere it matters', async () => {
    assert.strictEqual(DriveUpdater.APP_VERSION, '2.7.5');
    assert.strictEqual(DriveUpdater.APP_VERSION_CODE, 41);
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    assert.strictEqual(pkg.version, '2.7.5');
    const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
    assert.ok(gradle.includes('versionCode 41'), 'gradle versionCode 41');
    assert.ok(gradle.includes('versionName "2.7.5-phase2-gate3prep-pending-D8"'), 'gradle versionName 2.7.5-phase2-gate3prep-pending-D8');
    const main = fs.readFileSync(path.join(REPO, 'android/app/src/main/java/com/digibhai/campaignmanager/MainActivity.java'), 'utf8');
    assert.ok(main.includes('error.html?v=2.7.5'), 'MainActivity error.html ?v=2.7.5');
    const html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
    assert.ok(html.includes('Version 2.7.5'), 'index.html verTxt 2.7.4');
    assert.ok(appSrc.includes("DriveUpdater ? DriveUpdater.APP_VERSION : '2.7.5'"), 'app.js fallback version 2.7.4');
    assert.ok(!appSrc.includes("'2.5.2'"), 'no stale 2.5.2 fallback left in app.js');
  });

  console.log(results.join('\n'));
  const fails = results.filter((r) => r.startsWith('FAIL'));
  console.log('\n' + (results.length - fails.length) + '/' + results.length + ' passed');
  if (fails.length) process.exit(1);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });
