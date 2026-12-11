'use strict';
/* CM Software v2.4.1 — Drive bridge fix tests (F1–F6).
   Headless Node tests with mocked Firebase SDK / mocked fetch / mocked
   native plugin. No live Google sign-in, no real Drive writes, no real
   user data. Run: node test/drive-bridge-241.test.js (exit 0 = pass).
   Covers:
   - F1: reauthGoogleForDrive (sync-firebase.js) — PC popup link/sign-in,
     account-exists pending-credential path, native delegation, honest
     error surfacing (real code, never generic).
   - F2/F3: showMumax — state.json first, screen.png best-effort,
     state-only tap (phone) succeeds with no screenshot attempt.
   - F4: timeouts — every Drive fetch carries an AbortSignal; a stalled
     fetch fails fast with drive-timeout; network failure retried once;
     HTTP errors not retried.
   - F5/F6: static checks on app.js — honest bridge status, first-cycle
     timer (~60s, not 2h), token recovery called from the bridge paths. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');

const FAKE_CONFIG = {
  apiKey: 'AIzaSyDUMMY',
  authDomain: 'digi-bhai-campaign.firebaseapp.com',
  projectId: 'digi-bhai-campaign',
  storageBucket: 'digi-bhai-campaign.firebasestorage.app',
  messagingSenderId: '740436569688',
  appId: '1:740436569688:web:2140dd00d3274522a1642d'
};

const results = [];
function check(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { results.push('PASS ' + name); },
    (e) => { results.push('FAIL ' + name + ' :: ' + (e && e.message)); });
}

/* ---------- mocked Firebase SDK (extended: linkWithPopup / linkWithCredential) ---------- */
function makeMockFirebase(opts) {
  const o = opts || {};
  const auth = { currentUser: o.signedInUser || null };
  const calls = { signInWithPopup: 0, linkWithPopup: 0, linkWithCredential: 0, requestDriveToken: 0 };
  let popupCred = o.popupCred === undefined ? { accessToken: 'reauth-popup-token' } : o.popupCred;
  let linkCred = o.linkCred === undefined ? { accessToken: 'reauth-link-token' } : o.linkCred;
  let popupError = o.popupError || null;
  class GoogleAuthProvider {
    constructor() { this.scopes = []; }
    addScope(s) { this.scopes.push(s); }
    static credential(idToken, accessToken) { return { providerId: 'google.com', idToken, accessToken }; }
    static credentialFromResult(res) { return res && res._cred ? res._cred : null; }
  }
  const authMod = {
    getAuth: () => auth,
    GoogleAuthProvider,
    signInWithPopup: async (a) => {
      calls.signInWithPopup++;
      if (popupError) throw popupError;
      a.currentUser = { uid: 'uid-popup', email: 'p@example.com' };
      return { user: a.currentUser, _cred: popupCred };
    },
    linkWithPopup: async (user, provider) => {
      calls.linkWithPopup++;
      if (popupError) throw popupError;
      return { user, _cred: linkCred };
    },
    linkWithCredential: async (user, cred) => {
      calls.linkWithCredential++;
      if (o.linkCredentialError) throw o.linkCredentialError;
      return { user, _cred: linkCred };
    },
    signInWithCredential: async (a, cred) => {
      a.currentUser = { uid: 'uid-native', email: 'g@example.com' };
      const at = cred && cred.accessToken ? cred.accessToken : null;
      return { user: a.currentUser, _cred: at ? { accessToken: at } : null };
    },
    signOut: async (a) => { a.currentUser = null; },
    onAuthStateChanged: (a, cb) => { setTimeout(() => cb(a.currentUser), 0); return () => {}; }
  };
  const appMod = { initializeApp: () => ({}) };
  return {
    auth, calls, modules: { authMod, appMod, fsMod: {} },
    setPopupCred(c) { popupCred = c; },
    setLinkCred(c) { linkCred = c; },
    setPopupError(e) { popupError = e; }
  };
}

function freshFirebase(pluginStub) {
  delete require.cache[require.resolve(path.join(SRC, 'sync-firebase.js'))];
  global.window = { __FIREBASE_CONFIG__: FAKE_CONFIG };
  if (pluginStub !== undefined) global.window.GoogleAuthNative = pluginStub;
  return require(path.join(SRC, 'sync-firebase.js'));
}

function makePluginStub() {
  const calls = { requestDriveToken: 0 };
  return {
    calls,
    initialize: async () => {},
    signIn: async () => ({ authentication: { idToken: 'id-1', accessToken: '' } }),
    requestDriveToken: async () => { calls.requestDriveToken++; return { accessToken: 'native-drive-token' }; }
  };
}

(async () => {
  const DriveUpdater = require(path.join(SRC, 'drive-updater.js'));

  /* ============ F1: reauthGoogleForDrive — signed-in user → linkWithPopup ============ */
  await check('F1a PC re-auth, signed-in user: linkWithPopup, same uid, token captured', async () => {
    const mock = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' } });
    const F = freshFirebase(null);
    assert.strictEqual(typeof F.reauthGoogleForDrive, 'function', 'reauthGoogleForDrive exported');
    const tok = await F.reauthGoogleForDrive(mock.modules);
    assert.strictEqual(tok, 'reauth-link-token');
    assert.strictEqual(F.getGoogleAccessToken(), 'reauth-link-token');
    assert.strictEqual(mock.calls.linkWithPopup, 1, 'linkWithPopup used (same uid)');
    assert.strictEqual(mock.calls.signInWithPopup, 0, 'no fresh sign-in when a user is signed in');
    assert.strictEqual(mock.auth.currentUser.uid, 'uid-email', 'uid unchanged by linking');
  });

  /* ============ F1: no user signed in → signInWithPopup ============ */
  await check('F1b PC re-auth, nobody signed in: signInWithPopup, token captured', async () => {
    const mock = makeMockFirebase();
    const F = freshFirebase(null);
    const tok = await F.reauthGoogleForDrive(mock.modules);
    assert.strictEqual(tok, 'reauth-popup-token');
    assert.strictEqual(F.getGoogleAccessToken(), 'reauth-popup-token');
    assert.strictEqual(mock.calls.signInWithPopup, 1);
    assert.strictEqual(mock.calls.linkWithPopup, 0);
  });

  /* ============ F1: popup failure surfaces the real code ============ */
  await check('F1c PC re-auth failure: real Firebase code surfaces (popup-closed-by-user)', async () => {
    const err = new Error('popup closed');
    err.code = 'auth/popup-closed-by-user';
    const mock = makeMockFirebase({ popupError: err });
    const F = freshFirebase(null);
    await assert.rejects(F.reauthGoogleForDrive(mock.modules), (e) => e.code === 'auth/popup-closed-by-user');
    assert.strictEqual(F.getGoogleAccessToken(), null, 'no token on failure');
  });

  /* ============ F1: popup with no token in result → honest error, no fake token ============ */
  await check('F1d PC re-auth, popup returns no accessToken: rejects, token stays null', async () => {
    const mock = makeMockFirebase({ popupCred: null });
    const F = freshFirebase(null);
    await assert.rejects(F.reauthGoogleForDrive(mock.modules), (e) => e.code === 'auth/native-token-failed');
    assert.strictEqual(F.getGoogleAccessToken(), null);
  });

  /* ============ F1: account-exists → pending-credential link path ============ */
  await check('F1e account-exists with credential: links pending credential, token captured', async () => {
    const pending = { providerId: 'google.com', idToken: 'id-p', accessToken: 'pending-acc' };
    const err = new Error('account exists');
    err.code = 'auth/account-exists-with-different-credential';
    err.credential = pending;
    err.email = 'u@example.com';
    // linkWithPopup throws account-exists (signed-in email user, Google
    // account already linked elsewhere); the pending credential links it.
    const mock = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' }, popupError: err });
    const F = freshFirebase(null);
    const tok = await F.reauthGoogleForDrive(mock.modules);
    assert.strictEqual(tok, 'reauth-link-token', 'token from the linked credential result');
    assert.strictEqual(mock.calls.linkWithCredential, 1, 'pending-credential link path used');
  });

  /* ============ F1: phone (native plugin) → requestDriveToken delegation ============ */
  await check('F1f phone re-auth: native plugin requestDriveToken used, no popup', async () => {
    const plugin = makePluginStub();
    const mock = makeMockFirebase();
    const F = freshFirebase(plugin);
    const tok = await F.reauthGoogleForDrive(mock.modules);
    assert.strictEqual(tok, 'native-drive-token');
    assert.strictEqual(F.getGoogleAccessToken(), 'native-drive-token');
    assert.strictEqual(plugin.calls.requestDriveToken, 1);
    assert.strictEqual(mock.calls.signInWithPopup, 0, 'no popup on the phone');
    assert.strictEqual(mock.calls.linkWithPopup, 0, 'no popup on the phone');
  });

  /* ============ F1: no token persistence (memory-only design stands) ============ */
  await check('F1g token is still memory-only: no persistence/refresh API added', async () => {
    const F = freshFirebase(null);
    assert.strictEqual(typeof F.refreshGoogleToken, 'undefined');
    assert.strictEqual(typeof F.getGoogleRefreshToken, 'undefined');
    const src = fs.readFileSync(path.join(SRC, 'sync-firebase.js'), 'utf8');
    assert.ok(!/localStorage.*[Tt]oken/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'token never written to localStorage');
  });

  /* ================= Drive client: F3 order + F2 state-only + F4 timeouts ================= */
  function mockFetchFactory(behaviour) {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, init: init || {} });
      const r = await behaviour(url, init || {}, calls);
      if (r && r.throw) throw r.throw;
      return {
        ok: r.status >= 200 && r.status < 300,
        status: r.status,
        json: async () => (r.json !== undefined ? r.json : {}),
        text: async () => (typeof r.text === 'string' ? r.text : JSON.stringify(r.json || {}))
      };
    };
    return { fetchImpl, calls };
  }
  const FOLDER_ID = 'folder-123';
  function driveOkBehaviour(state) {
    return (url) => {
      if (url.includes('/drive/v3/files?q=') && url.includes('CM%20Software')) {
        return { status: 200, json: { files: state.folderExists ? [{ id: FOLDER_ID, name: 'CM Software' }] : [] } };
      }
      if (url.includes('/drive/v3/files?q=')) return { status: 200, json: { files: [] } };
      if (url.includes('/drive/v3/files') && !url.includes('upload')) {
        return { status: 200, json: { id: url.includes('screen') ? 'meta-screen' : (state.createdFolder ? 'meta-state' : FOLDER_ID), name: 'x' } };
      }
      if (url.includes('/upload/drive/v3/files') && url.includes('uploadType=media')) {
        // Media PATCH URLs carry no file name; the mock server returns the
        // name by call order (state.json is uploaded first in v2.4.1).
        const mediaN = state.mediaCalls = (state.mediaCalls || 0) + 1;
        return { status: 200, json: { id: 'file-' + mediaN, name: mediaN === 1 ? 'state.json' : 'screen.png', modifiedTime: new Date().toISOString() } };
      }
      return { status: 200, json: {} };
    };
  }

  await check('F3 showMumax uploads state.json BEFORE screen.png', async () => {
    const state = { folderExists: true };
    const { fetchImpl, calls } = mockFetchFactory(driveOkBehaviour(state));
    const client = DriveUpdater.createDriveClient({ fetchImpl, getToken: () => 'tok-1' });
    const r = await client.showMumax({ screenPng: new Uint8Array([1, 2, 3]), stateJson: '{"a":1}' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.state.name, 'state.json');
    assert.strictEqual(r.screen.name, 'screen.png');
    const seq = calls.map((c) => c.url);
    const idxState = seq.findIndex((u) => u.includes('state.json'));
    const idxScreen = seq.findIndex((u) => u.includes('screen.png'));
    assert.ok(idxState >= 0 && idxScreen >= 0, 'both files uploaded');
    assert.ok(idxState < idxScreen, 'state.json is attempted before screen.png');
  });

  await check('F3 screen.png failure does NOT fail the state write (best-effort screen)', async () => {
    const { fetchImpl, calls } = mockFetchFactory((url) => {
      if (url.includes('CM%20Software')) return { status: 200, json: { files: [{ id: FOLDER_ID }] } };
      if (url.includes('state.json')) return { status: 200, json: { files: [] } };
      if (url.includes('screen.png')) return { status: 200, json: { files: [] } };
      if (url.includes('/drive/v3/files') && !url.includes('upload')) return { status: 200, json: { id: 'meta-x' } };
      if (url.includes('uploadType=media')) {
        // state.json media upload succeeds; screen.png media upload fails.
        // Media PATCH calls carry no file name in the URL, so fail the
        // SECOND media call (the screen one — state goes first now).
        const mediaCalls = calls.filter((c) => c.url.includes('uploadType=media')).length;
        if (mediaCalls >= 2) return { status: 500, json: { error: { code: 500 } } };
        return { status: 200, json: { id: 'file-state', modifiedTime: new Date().toISOString() } };
      }
      return { status: 200, json: {} };
    });
    const client = DriveUpdater.createDriveClient({ fetchImpl, getToken: () => 'tok-1' });
    const r = await client.showMumax({ screenPng: new Uint8Array([1]), stateJson: '{}' });
    assert.strictEqual(r.ok, true, 'overall result stays ok when only the screen fails');
    assert.ok(r.state, 'state.json uploaded');
    assert.ok(r.screenError, 'screen failure is reported, not hidden');
    assert.strictEqual(r.screenError.code, 'drive-error');
    assert.ok(calls.some((c) => c.url.includes('state.json')), 'state.json was attempted');
    assert.ok(calls.some((c) => c.init.method === 'DELETE'), 'the empty screen.png husk created by the failed upload is deleted');
  });

  await check('F2 state-only tap: succeeds, no screen.png call at all', async () => {
    const state = { folderExists: true };
    const { fetchImpl, calls } = mockFetchFactory(driveOkBehaviour(state));
    const client = DriveUpdater.createDriveClient({ fetchImpl, getToken: () => 'tok-1' });
    const r = await client.showMumax({ stateJson: '{"a":1}' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.screen, null);
    assert.strictEqual(r.screenError, null);
    assert.ok(!calls.some((c) => c.url.includes('screen.png')), 'no screen.png lookup/upload on a state-only tap');
    assert.ok(calls.some((c) => c.url.includes('state.json')), 'state.json uploaded');
  });

  await check('F4 every Drive fetch carries an AbortSignal (timeouts exist)', async () => {
    const state = { folderExists: true };
    const { fetchImpl, calls } = mockFetchFactory(driveOkBehaviour(state));
    const client = DriveUpdater.createDriveClient({ fetchImpl, getToken: () => 'tok-1' });
    await client.showMumax({ screenPng: new Uint8Array([1]), stateJson: '{}' });
    assert.ok(calls.length >= 4, 'several Drive calls made, got ' + calls.length);
    for (const c of calls) {
      assert.ok(c.init.signal, 'AbortSignal present on ' + c.url);
    }
    assert.strictEqual(DriveUpdater.DRIVE_TIMEOUT_META_MS, 60000);
    assert.strictEqual(DriveUpdater.DRIVE_TIMEOUT_MEDIA_MS, 180000);
  });

  await check('F4 stalled fetch fails fast with drive-timeout (not a hang)', async () => {
    const stalledFetch = (url, init) => new Promise((resolve, reject) => {
      const sig = init && init.signal;
      if (!sig) { /* no signal: would hang forever — the client must always pass one */ return; }
      if (sig.aborted) { const e = new Error('aborted'); e.name = 'AbortError'; return reject(e); }
      sig.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); });
      // never resolves otherwise — a real stalled upload
    });
    const client = DriveUpdater.createDriveClient({
      fetchImpl: stalledFetch, getToken: () => 'tok-1',
      timeoutMetaMs: 50, timeoutMediaMs: 50
    });
    const started = Date.now();
    let caught = null;
    try { await client.ensureBridgeFolder(); } catch (e) { caught = e; }
    const elapsed = Date.now() - started;
    assert.ok(caught, 'threw');
    assert.strictEqual(caught.code, 'drive-timeout', 'distinct timeout code, got ' + (caught && caught.code));
    assert.ok(DriveUpdater.isTimeoutError(caught), 'isTimeoutError recognises it');
    assert.ok(elapsed < 5000, 'failed fast (' + elapsed + 'ms), did not hang');
  });

  await check('F4 network failure is retried once, then surfaces (4xx never retried; v2.4.2 retries 5xx GET once)', async () => {
    let nNet = 0;
    const netFail = async () => { nNet++; throw new TypeError('Failed to fetch'); };
    const clientNet = DriveUpdater.createDriveClient({ fetchImpl: netFail, getToken: () => 'tok-1', timeoutMetaMs: 5000 });
    await assert.rejects(clientNet.ensureBridgeFolder(), (e) => e instanceof TypeError);
    assert.strictEqual(nNet, 2, 'one retry on network failure, got ' + nNet + ' calls');
    let nHttp = 0;
    const httpFail = async () => { nHttp++; return { ok: false, status: 500, json: async () => ({ error: { code: 500 } }), text: async () => '{}' }; };
    const clientHttp = DriveUpdater.createDriveClient({ fetchImpl: httpFail, getToken: () => 'tok-1', timeoutMetaMs: 5000 });
    await assert.rejects(clientHttp.ensureBridgeFolder(), (e) => e.code === 'drive-error');
    assert.strictEqual(nHttp, 2, 'v2.4.2: HTTP 500 GET is retried once with backoff, got ' + nHttp + ' calls');
  });

  /* ============ F5/F6: static checks on app.js ============ */
  const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
  await check('F5 bridgeStatusText returns drive.tokenGone when Google was linked but token is gone', async () => {
    const m = appSrc.match(/function bridgeStatusText\(\) \{[\s\S]*?\n\}/);
    assert.ok(m, 'bridgeStatusText found');
    assert.ok(m[0].includes("wasGoogleLogin() ? t('drive.tokenGone')"), 'tokenGone branch present');
    assert.ok(m[0].includes('bridgeErrorSuffix'), 'last error (code + time) surfaced even when tokenless');
  });
  await check('F5 showMumaxNow has no pcOnly dead-end; token-missing tap routes to re-auth', async () => {
    const m = appSrc.match(/async function showMumaxNow\(\) \{[\s\S]*?\n\}/);
    assert.ok(m, 'showMumaxNow found');
    assert.ok(!m[0].includes('bridge.pcOnly'), 'no pcOnly guard any more');
    assert.ok(m[0].includes('await ensureDriveToken()'), 're-auth attempted before giving up');
    assert.ok(m[0].includes('bridge.reauthFailed'), 're-auth failure shows the real error');
    assert.ok(m[0].includes("showMumax({ stateJson: stateText })"), 'phone path writes state.json only');
    assert.ok(m[0].includes("t('bridge.tokenExpired')"), 'bridge-context token-expired copy (not backup copy)');
  });
  await check('F1 ensureDriveToken is called from all three bridge paths', async () => {
    for (const fn of ['showMumaxNow', 'refreshBridgeStateFile', 'runBridgeCycle']) {
      const m = appSrc.match(new RegExp('async function ' + fn + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}'));
      assert.ok(m, fn + ' found');
      assert.ok(m[0].includes('ensureDriveToken'), fn + ' calls ensureDriveToken');
    }
    assert.ok(appSrc.includes('reauthGoogleForDrive'), 'ensureDriveToken has the PC popup branch');
  });
  await check('F6 first bridge cycle is ~60s after boot/login, not a full 2h interval', async () => {
    assert.ok(appSrc.includes('BRIDGE_FIRST_CYCLE_MS = 60 * 1000'), 'first-cycle delay is 60s');
    assert.ok(appSrc.includes('scheduleFirstBridgeCycle()'), 'first cycle scheduled at boot/login');
    const calls = [...appSrc.matchAll(/scheduleFirstBridgeCycle\(/g)].length;
    assert.ok(calls >= 4, 'scheduled at boot + login + link (got ' + calls + ' call sites)');
    assert.ok(appSrc.includes("noteCycleSkipped('not-linked'"), 'not-linked return is recorded visibly (v2.4.4: noteCycleSkipped audits bridge.cycleSkipped)');
  });
  await check('F2 bridge copy is honest per platform (no MCP-only control claim)', async () => {
    assert.ok(!appSrc.includes("t('bridge.desc')") || appSrc.includes('bridgeDescText'), 'desc goes through the per-platform helper');
    const i18nSrc = fs.readFileSync(path.join(SRC, 'i18n.js'), 'utf8');
    assert.ok(i18nSrc.includes("'bridge.descPhone'"), 'phone desc key exists');
    assert.ok(!i18nSrc.includes('Control from a PC stays with the local MCP connection'), 'outdated MCP-only control claim removed');
    assert.ok(i18nSrc.includes('The Drive bridge is the control path'), 'bridge-as-control-path stated');
    assert.ok(!i18nSrc.includes('local MCP connection'), 'MCP clause removed from bridge.desc in v2.4.4');
  });
  await check('version is 2.7.5 / code 41 everywhere it matters', async () => {
    assert.strictEqual(DriveUpdater.APP_VERSION, '2.7.5');
    assert.strictEqual(DriveUpdater.APP_VERSION_CODE, 41);
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    assert.strictEqual(pkg.version, '2.7.5');
    const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
    assert.ok(gradle.includes('versionCode 41'), 'gradle versionCode 41');
    assert.ok(gradle.includes('versionName "2.7.5-phase2-gate3prep-pending-D8"'), 'gradle versionName 2.7.5-phase2-gate3prep-pending-D8');
  });

  console.log(results.join('\n'));
  const fails = results.filter((r) => r.startsWith('FAIL'));
  console.log('\n' + (results.length - fails.length) + '/' + results.length + ' passed');
  if (fails.length) process.exit(1);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });
