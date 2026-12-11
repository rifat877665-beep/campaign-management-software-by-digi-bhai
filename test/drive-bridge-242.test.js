'use strict';
/* CM Software v2.4.2 — Drive bridge STILL failing on the real phone: research proofs,
   UPDATED to the v2.4.2 fix contract (F1–F6 of RESEARCH-REPORT-242.md).
   Tests A1–A6, A10–A11, B10, C2, E1/E2/E4/E5 used to assert the BUGGY
   behaviour (bare 'drive-error', unread error body, impossible device
   paths, swallowed registration failures, no token refresh) — they now
   assert the FIXED behaviour and must not be deleted. New: B11/B12 (F3),
   D4 (F4), F1–F8 (F6 tokeninfo, F2 429 retry, version 2.4.2/code 18).
   Headless Node tests with mocked fetch / mocked Firebase SDK / mocked native
   plugin / mocked Firestore fns. No live Google sign-in, no real Drive writes,
   no real user data, real data.json never touched.
   Run: node test/drive-bridge-242.test.js (exit 0 = pass).

   What this proves (see RESEARCH-REPORT-242.md for the full write-up):
   - (a) The generic 'drive-error' is manufactured in src/drive-updater.js:
     authed() discards the HTTP status AND Google's error body; the no-id
     sites throw driveError(0). The toast / Settings line / audit only ever
     see the string 'drive-error'.
   - (b) A Drive token WAS present on the phone at tap time (proven from the
     user's own screenshots + the code paths), so the failure is downstream
     of the token. The re-auth paths are mapped, including the holes.
   - (c) With a token present, the only failures that surface as bare
     'drive-error' are a non-401 HTTP error or a 200-without-id. The prime
     suspect is a 403 (insufficientPermissions or accessNotConfigured) on
     the FIRST Drive call — proved with Google's real 403 body shapes.
   - (d) Auto-refresh OFF can only mean db.settings.bridgeAutoRefresh === false
     (the toggle is the only writer); a false value syncs to every device.
   - (e) listDevices/registerDevice/getDevice/removeDevice all use Firestore
     paths with the wrong segment parity — 'Invalid collection/document
     reference' — the documented users/{uid}/meta/devices/{deviceId}
     schema is structurally impossible in Firestore. */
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

/* ---------- mock fetch ---------- */
function resp(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    status, ok: status >= 200 && status < 300,
    json: async () => JSON.parse(text),
    text: async () => text,
    _text: text
  };
}
function mockFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init, calls.length);
  };
  return { fetchImpl, calls };
}
function fixedFetch(entries) {
  // entries: array of (response object) | (Error to throw) | (function)
  let i = 0;
  return mockFetch(() => {
    const e = entries[Math.min(i++, entries.length - 1)];
    if (e instanceof Error) throw e;
    if (typeof e === 'function') return e();
    return e;
  });
}

/* Google's real Drive API error bodies (documented format). The app never
   reads them — authed() throws before any res.json() on the error path. */
const ERR_403_SCOPES = { error: { code: 403, message: 'Insufficient Permission: Request had insufficient authentication scopes.', errors: [{ domain: 'global', reason: 'insufficientPermissions', message: 'Insufficient Permission: Request had insufficient authentication scopes.' }] } };
const ERR_403_NOT_CONFIGURED = { error: { code: 403, message: 'Access Not Configured. Drive API has not been used in project 740436569688 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/drive.googleapis.com/overview?project=740436569688 then retry. If you enabled this API recently, wait a few minutes for the action to propagate to our systems and retry.', errors: [{ domain: 'usageLimits', reason: 'accessNotConfigured', message: 'Access Not Configured. Drive API has not been used in project 740436569688 before or it is disabled.' }] } };
const ERR_400 = { error: { code: 400, message: 'Invalid query.', errors: [{ domain: 'global', reason: 'invalid', message: 'Invalid query.' }] } };

function driveClient(fetchImpl, token) {
  const DriveUpdater = require(path.join(SRC, 'drive-updater.js'));
  return DriveUpdater.createDriveClient({ fetchImpl, getToken: () => token || 'tok-present' });
}

/* ---------- mocked Firebase SDK (sync-firebase.js) ---------- */
function freshFirebase(pluginStub) {
  delete require.cache[require.resolve(path.join(SRC, 'sync-firebase.js'))];
  global.window = { __FIREBASE_CONFIG__: FAKE_CONFIG };
  if (pluginStub !== undefined) global.window.GoogleAuthNative = pluginStub;
  return require(path.join(SRC, 'sync-firebase.js'));
}
function makeMockFirebase(opts) {
  const o = opts || {};
  const auth = { currentUser: o.signedInUser || null };
  let lastScopes = null;
  class GoogleAuthProvider {
    constructor() { this.scopes = []; lastScopes = this.scopes; }
    addScope(s) { this.scopes.push(s); }
    static credential(idToken, accessToken) { return { providerId: 'google.com', idToken, accessToken }; }
    static credentialFromResult(res) { return res && res._cred ? res._cred : null; }
  }
  const authMod = {
    getAuth: () => auth,
    GoogleAuthProvider,
    signInWithPopup: async (a) => {
      a.currentUser = { uid: 'uid-popup', email: 'p@example.com' };
      return { user: a.currentUser, _cred: { accessToken: 'tok-popup' } };
    },
    linkWithPopup: async (user) => ({ user, _cred: { accessToken: 'tok-link' } }),
    linkWithRedirect: async (user) => { mock.redirectCalls.push({ kind: 'link', user }); return { pendingRedirect: true }; },
    signInWithRedirect: async (a) => { mock.redirectCalls.push({ kind: 'signin', auth: a }); return { pendingRedirect: true }; },
    getRedirectResult: async (a) => null,
    linkWithCredential: async (user, cred) => ({ user, _cred: { accessToken: 'tok-link-cred' } }),
    signInWithCredential: async (a, cred) => {
      a.currentUser = { uid: 'uid-native', email: 'g@example.com' };
      const at = cred && cred.accessToken ? cred.accessToken : null;
      return { user: a.currentUser, _cred: at ? { accessToken: at } : null };
    },
    signOut: async (a) => { a.currentUser = null; },
    onAuthStateChanged: (a, cb) => { setTimeout(() => cb(a.currentUser), 0); return () => {}; }
  };
  const appMod = { initializeApp: () => ({}) };
  const mock = { auth, modules: { authMod, appMod, fsMod: {} }, getLastScopes: () => lastScopes, redirectCalls: [] };
  return mock;
}

/* ---------- mocked Firestore fns: replicates the real SDK's segment validation ----------
   Firestore SDK (firebase-js-sdk): collection() requires an odd number of path
   segments, doc() requires an even number. Anything else throws before any
   network call — the exact messages below are the SDK's, and the user's
   screenshot shows the same prefix: "Invalid collection reference. Collection refer…". */
function sdkCollection(db, ...path) {
  if (path.length % 2 === 0) throw new Error('Invalid collection reference. Collection references must have an odd number of segments, but ' + path.join('/') + ' has ' + path.length + '.');
  return { _kind: 'collection', path };
}
function sdkDoc(db, ...path) {
  if (path.length % 2 === 1) throw new Error('Invalid document reference. Document references must have an even number of segments, but ' + path.join('/') + ' has ' + path.length + '.');
  return { _kind: 'doc', path };
}
function makeFsMod() {
  const calls = { setDoc: 0, getDocs: 0, getDoc: 0, deleteDoc: 0 };
  const setDocRefs = [];
  const deviceDocs = {}; // deviceId -> record, under users/{uid}/devices
  // doc() has two forms in the real SDK: doc(db, ...path) and
  // doc(collectionRef, id). Both are validated the same way.
  function mockDoc(first, ...rest) {
    if (first && typeof first === 'object' && first._kind === 'collection') {
      const path = [...first.path, ...rest];
      if (path.length % 2 === 1) throw new Error('Invalid document reference. Document references must have an even number of segments, but ' + path.join('/') + ' has ' + path.length + '.');
      return { _kind: 'doc', path };
    }
    return sdkDoc(first, ...rest);
  }
  return {
    calls,
    setDocRefs,
    deviceDocs,
    collection: sdkCollection,
    doc: mockDoc,
    getFirestore: () => ({}),
    getDocs: async (colRef) => {
      calls.getDocs++;
      const docs = Object.values(deviceDocs).map(r => ({ id: r.deviceId, data: () => ({ ...r }) }));
      return { forEach: (cb) => docs.forEach(cb) };
    },
    getDoc: async (ref) => {
      calls.getDoc++;
      const id = ref && ref.path ? String(ref.path[ref.path.length - 1]) : '';
      const data = deviceDocs[id];
      return { exists: () => !!data, data: () => (data ? { ...data } : {}) };
    },
    setDoc: async (ref, data) => {
      calls.setDoc++;
      setDocRefs.push(ref);
      if (ref && ref.path) deviceDocs[String(ref.path[ref.path.length - 1])] = { ...data };
    },
    deleteDoc: async (ref) => {
      calls.deleteDoc++;
      if (ref && ref.path) delete deviceDocs[String(ref.path[ref.path.length - 1])];
    },
    query: (q) => q,
    where: () => ({}),
    onSnapshot: () => () => {}
  };
}

(async () => {
  const DriveUpdater = require(path.join(SRC, 'drive-updater.js'));
  const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
  const duSrc = fs.readFileSync(path.join(SRC, 'drive-updater.js'), 'utf8');
  const sfSrc = fs.readFileSync(path.join(SRC, 'sync-firebase.js'), 'utf8');
  const syncSrc = fs.readFileSync(path.join(SRC, 'sync.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(SRC, 'i18n.js'), 'utf8');
  const BridgeCmd = require(path.join(SRC, 'bridge-commands.js'));

  const fnBody = (src, startMarker, endMarker) => {
    const a = src.indexOf(startMarker);
    if (a < 0) return '';
    const b = endMarker ? src.indexOf(endMarker, a + 1) : src.length;
    return src.slice(a, b < 0 ? src.length : b);
  };

  /* ================= (a) the generic drive-error is manufactured ================= */

  await check('A1 403 insufficientPermissions on findBackup (FIRST backup call) -> Drive API 403 contract string, body attached, no retry', async () => {
    const m = fixedFetch([resp(403, ERR_403_SCOPES)]);
    const client = driveClient(m.fetchImpl);
    let err = null;
    try { await client.findBackup(); } catch (e) { err = e; }
    assert.ok(err, 'must throw');
    assert.ok(err.message.startsWith('Drive API 403: insufficientPermissions:'), 'got: ' + err.message);
    assert.ok(err.message.includes('insufficient authentication scopes'), 'got: ' + err.message);
    assert.strictEqual(err.code, 'insufficientPermissions');
    assert.strictEqual(err.status, 403);
    assert.strictEqual(err.googleCode, 'insufficientPermissions');
    assert.ok(String(err.googleMessage || '').includes('insufficient authentication scopes'));
    assert.strictEqual(err.googleDomain, 'global');
    assert.strictEqual(m.calls.length, 1, 'HTTP errors are not retried (4xx)');
    assert.strictEqual(m.calls[0].init.headers.Authorization, 'Bearer tok-present');
    assert.strictEqual(DriveUpdater.driveErrorText(err), err.message, 'driveErrorText returns the contract string');
  });

  await check('A2 403 accessNotConfigured on findFolder (FIRST bridge call) -> contract string, distinguishable from A1', async () => {
    const m = fixedFetch([resp(403, ERR_403_NOT_CONFIGURED)]);
    const client = driveClient(m.fetchImpl);
    let err = null;
    try { await client.findFolder('CM Software'); } catch (e) { err = e; }
    assert.ok(err);
    assert.ok(err.message.startsWith('Drive API 403: accessNotConfigured:'), 'got: ' + err.message);
    assert.strictEqual(err.code, 'accessNotConfigured');
    assert.strictEqual(err.status, 403);
    assert.strictEqual(err.googleCode, 'accessNotConfigured');
    assert.strictEqual(err.googleDomain, 'usageLimits');
    assert.strictEqual(m.calls.length, 1);
    // The two 403s are now distinguishable in what the app surfaces.
    const m1 = fixedFetch([resp(403, ERR_403_SCOPES)]);
    const c1 = driveClient(m1.fetchImpl);
    let err1 = null;
    try { await c1.findBackup(); } catch (e) { err1 = e; }
    assert.notStrictEqual(err.message, err1.message, 'insufficientPermissions vs accessNotConfigured differ');
  });

  await check('A3 400 -> contract string, no retry; 500 -> one backoff retry, then contract string', async () => {
    const m400 = fixedFetch([resp(400, ERR_400)]);
    const c400 = driveClient(m400.fetchImpl);
    let e400 = null;
    try { await c400.findBackup(); } catch (e) { e400 = e; }
    assert.ok(e400.message.startsWith('Drive API 400: invalid:'), 'got: ' + e400.message);
    assert.strictEqual(e400.code, 'invalid');
    assert.strictEqual(e400.status, 400);
    assert.strictEqual(m400.calls.length, 1, '4xx is never retried');
    const m500 = fixedFetch([resp(500, { error: { code: 500, message: 'Internal error.' } })]);
    // retryDelayMs 0 so the test does not wait a second on the backoff.
    const c500fast = DriveUpdater.createDriveClient({ fetchImpl: m500.fetchImpl, getToken: () => 'tok', retryDelayMs: 0 });
    let e500 = null;
    try { await c500fast.findBackup(); } catch (e) { e500 = e; }
    assert.ok(e500.message.startsWith('Drive API 500:'), 'got: ' + e500.message);
    assert.strictEqual(e500.status, 500);
    assert.strictEqual(m500.calls.length, 2, '5xx GET is retried once, then surfaces');
  });

  await check('A4 createFolder 200 without id -> Drive API: no-id, status 0 (no HTTP error at all)', async () => {
    const m = fixedFetch([resp(200, { files: [] }), resp(200, {})]);
    const client = driveClient(m.fetchImpl);
    let err = null;
    try { await client.ensureBridgeFolder(); } catch (e) { err = e; }
    assert.ok(err);
    assert.ok(err.message.startsWith('Drive API: no-id:'), 'got: ' + err.message);
    assert.ok(err.message.includes('createFolder'), 'got: ' + err.message);
    assert.strictEqual(err.code, 'no-id');
    assert.strictEqual(err.status, 0, 'status 0 = "no HTTP error happened, the body just had no id"');
  });

  await check('A5 uploadMediaFile metadata 200 without id -> Drive API: no-id', async () => {
    const m = fixedFetch([resp(200, { files: [] }), resp(200, {})]);
    const client = driveClient(m.fetchImpl);
    let err = null;
    try { await client.uploadBridgeFile('fld1', 'state.json', 'application/json', '{}'); } catch (e) { err = e; }
    assert.ok(err);
    assert.ok(err.message.startsWith('Drive API: no-id:'), 'got: ' + err.message);
    assert.strictEqual(err.code, 'no-id');
    assert.strictEqual(err.status, 0);
  });

  await check('A6 showMumax with no stateJson -> Drive API: no-id before any fetch', async () => {
    const m = fixedFetch([]);
    const client = driveClient(m.fetchImpl);
    let err = null;
    try { await client.showMumax({}); } catch (e) { err = e; }
    assert.ok(err);
    assert.ok(err.message.startsWith('Drive API: no-id:'), 'got: ' + err.message);
    assert.strictEqual(err.code, 'no-id');
    assert.strictEqual(err.status, 0);
    assert.strictEqual(m.calls.length, 0, 'no Drive call was even attempted');
  });

  await check('A7 CONTROL: 401 is still distinguished -> drive-token-expired code, contract message, Google detail attached', async () => {
    const m = fixedFetch([resp(401, { error: { code: 401, message: 'Request had invalid authentication credentials.' } })]);
    const client = driveClient(m.fetchImpl);
    let err = null;
    try { await client.findBackup(); } catch (e) { err = e; }
    assert.ok(err);
    assert.ok(err.message.startsWith('Drive API 401: drive-token-expired:'), 'got: ' + err.message);
    assert.strictEqual(err.code, 'drive-token-expired');
    assert.strictEqual(err.status, 401);
    assert.strictEqual(err.googleCode, 'authError');
    assert.ok(String(err.googleMessage || '').includes('invalid authentication credentials'));
    assert.strictEqual(DriveUpdater.isTokenExpiredError(err), true);
  });

  await check('A8 CONTROL: real network failure surfaces as "Failed to fetch", NOT drive-error (so the user toast rules it out)', async () => {
    const netErr = new TypeError('Failed to fetch');
    const m = fixedFetch([netErr, netErr]);
    const client = driveClient(m.fetchImpl);
    let err = null;
    try { await client.findBackup(); } catch (e) { err = e; }
    assert.ok(err);
    assert.strictEqual(err.message, 'Failed to fetch');
    assert.notStrictEqual(err.message, 'drive-error');
    assert.strictEqual(m.calls.length, 2, 'network failure is retried once');
  });

  await check('A9 CONTROL: stalled fetch fails fast with drive-timeout (v2.4.1 F4 works) — a 60s timeout cannot explain two failures 6s apart', async () => {
    const hanging = (url, init) => new Promise((_, rej) => {
      init.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); });
    });
    const m = mockFetch(hanging);
    const client = DriveUpdater.createDriveClient({ fetchImpl: m.fetchImpl, getToken: () => 'tok', timeoutMetaMs: 60 });
    const t0 = Date.now();
    let err = null;
    try { await client.findBackup(); } catch (e) { err = e; }
    const elapsed = Date.now() - t0;
    assert.ok(err);
    assert.strictEqual(err.code, 'drive-timeout');
    assert.ok(elapsed < 5000, 'timed out in ' + elapsed + 'ms, not hung');
  });

  await check('A10 authed() reads the error body once before throwing: res.text() + Google error detail on its error path', async () => {
    const body = fnBody(duSrc, 'async function authed', 'async function findBackup');
    assert.ok(body.length > 100, 'authed body found');
    assert.ok(body.includes('.text(') || body.includes('readDriveErrorDetail'), 'authed reads the error body');
    assert.ok(body.includes('readDriveErrorDetail') || body.includes('parseDriveErrorBody'), 'authed parses Google error detail');
    assert.strictEqual((duSrc.match(/throw driveError/g) || []).length, 8, '8 driveError throw sites: authed x3 + checkTokenScopes x2 + createFolder + uploadMediaFile + showMumax');
    // The factory attaches status + Google detail and builds the contract message.
    assert.ok(duSrc.includes('googleCode'), 'driveError attaches googleCode');
    assert.ok(duSrc.includes('googleMessage'), 'driveError attaches googleMessage');
    assert.ok(duSrc.includes('Drive API '), 'driveError builds the "Drive API <status>: ..." message');
  });

  await check('A11 every Drive catch in app.js shows the contract string via driveErrorText — never a bare e.message', async () => {
    assert.ok(appSrc.includes('function driveErrorText(e)'), 'app.js has one driveErrorText helper');
    assert.ok(duSrc.includes('function driveErrorText(e)'), 'drive-updater.js exports driveErrorText');
    for (const fn of ['driveBackupNow', 'showMumaxNow', 'refreshBridgeStateFile', 'runBridgeCycle', 'driveRestoreFromDrive', 'refreshDriveSection']) {
      assert.ok(appSrc.includes('function ' + fn), fn + ' exists');
    }
    // Every Drive catch funnels the contract string into toast / status / audit:
    assert.ok(appSrc.includes("t('drive.backupFailed') + ': ' + driveErrorText(e)"), 'backup toast = backupFailed + driveErrorText');
    assert.ok(appSrc.includes("t('bridge.failed') + ': ' + driveErrorText(e)"), 'bridge toast = bridge.failed + driveErrorText');
    assert.ok(appSrc.includes("audit('bridge.cycleFailed', driveErrorText(e))"), 'cycle audit = driveErrorText');
    // v2.4.4: the check-commands toast is reason-based (bridge.skipped +
    // cycleReason.*) — the old checkFailed + optional r.error could come
    // out bare ("Could not check for commands: ") when r.error was empty.
    assert.ok(appSrc.includes("t('bridge.skipped')"), 'check-commands toast = skipped + reason (v2.4.4, never a bare empty error)');
    assert.ok(appSrc.includes('driveErrorText(e)'), 'bridgeErrorSuffix uses driveErrorText');
    // Regression: no Drive catch may surface a bare e.message any more.
    assert.ok(!appSrc.includes("t('drive.backupFailed') + (e.message ? ': ' + e.message : '')"), 'no bare e.message in backup toast');
    assert.ok(!appSrc.includes("t('bridge.failed') + (e.message ? ': ' + e.message : '')"), 'no bare e.message in bridge toast');
    assert.ok(!appSrc.includes("audit('bridge.cycleFailed', e.message || String(e))"), 'no bare e.message in cycle audit');
    assert.ok(!appSrc.includes("(e.message || e.code || 'drive-error')"), 'no bare drive-error fallback in command audits');
  });

  await check('A12 the information IS in the response: the mocked 403 body parses to a reason + message', async () => {
    const r = resp(403, ERR_403_SCOPES);
    const body = await r.json();
    assert.strictEqual(body.error.errors[0].reason, 'insufficientPermissions');
    assert.ok(body.error.message.includes('insufficient authentication scopes'));
    const r2 = resp(403, ERR_403_NOT_CONFIGURED);
    const body2 = await r2.json();
    assert.strictEqual(body2.error.errors[0].reason, 'accessNotConfigured');
    // …so a fixed authed() could surface it; today it is thrown away unread.
  });

  /* ================= (b) the phone token path ================= */

  await check('B1 "Google linked — Drive backup is available." is shown ONLY when driveToken() is non-null', async () => {
    assert.ok(i18nSrc.includes("'drive.linked': 'Google linked — Drive backup is available.'"), 'exact EN string from the screenshot');
    const statusFn = fnBody(appSrc, 'function driveStatusText()', 'function driveLastBackupText()');
    assert.ok(statusFn.includes("if (driveToken()) return t('drive.linked');"), 'linked line is gated on a non-null token');
    assert.ok(statusFn.includes("if (wasGoogleLogin()) return t('drive.tokenGone');"), 'tokenless-but-logged-in shows tokenGone instead');
  });

  await check('B2 the backup buttons are disabled when there is no token — so the user COULD tap backup only with a token', async () => {
    assert.ok(appSrc.includes('data-act="driveBackupNow" ${driveToken() ? \'\' : \'disabled\'}'), 'backup button disabled without token');
    assert.ok(appSrc.includes('data-act="driveRestore" ${driveToken() ? \'\' : \'disabled\'}'), 'restore button disabled without token');
  });

  await check('B3 driveBackupNow returns early with notLinkedHint when tokenless — a "Drive backup failed" toast can only come from inside the API try block', async () => {
    const fn = fnBody(appSrc, 'async function driveBackupNow', 'async function maybeAutoDriveBackup');
    assert.ok(fn.includes('if (!driveToken()) await ensureDriveToken();'), 're-auth attempted first');
    assert.ok(fn.includes("if (!driveToken()) { if (!silent) toast(t('drive.notLinkedHint'), true); return false; }"), 'tokenless returns before any Drive call, with a DIFFERENT toast');
    assert.ok(fn.includes('await client.uploadBackup(envelope);'), 'upload happens only past the token gate');
    assert.ok(fn.includes("t('drive.backupFailed') + ': ' + driveErrorText(e)"), 'backupFailed toast lives in the catch of the API call (v2.4.2: contract string via driveErrorText)');
  });

  await check('B4 checkBridge (v2.4.1) has NO disabled attr, and its failure toast carries the reason — not a bare empty error (v2.4.4)', async () => {
    assert.ok(appSrc.includes('<button class="btn sm" data-act="checkBridge">'), 'check-commands button is always tappable in v2.4.1');
    const fn = fnBody(appSrc, 'checkBridge: async ()', 'bridgeAutoToggle: async ()');
    /* v2.5.8 (item 44) — checkBridge now runs the full sync and the
       not-linked branch + skipped-with-reason live in runFullSync /
       fullSyncReportText; behaviour is unchanged, only relocated. */
    assert.ok(fn.includes("out.bridge.reason === 'not-linked'"), 'not-linked takes its own branch');
    assert.ok(fn.includes('runFullSync({ allowReauth })'), 'checkBridge runs the full sync');
    assert.ok(fn.includes('fullSyncReportText(out)'), 'checkBridge shows the full-sync report');
    const rep = fnBody(appSrc, 'function fullSyncReportText', 'async function runBridgeCycle');
    assert.ok(rep.includes("t('bridge.notLinkedPlain')"), 'report: not-linked gets its own plain line');
    assert.ok(rep.includes("t('bridge.skipped')"), 'failure toast is skipped + reason (API failure, busy, unavailable)');
    assert.ok(!fn.includes("t('bridge.checkFailed')"), 'bare checkFailed toast is gone from checkBridge');
  });

  await check('B5 ensureDriveToken call sites: all Drive entry points; refreshDriveSection + maybeAutoDriveBackup do NOT call it', async () => {
    const calls = (appSrc.match(/await ensureDriveToken/g) || []).length;
    assert.strictEqual(calls, 6, 'exactly 6 call sites (driveBackupNow, showMumaxNow, refreshBridgeStateFile, runBridgeCycle, driveRestoreFromDrive, relinkGoogleForDriveScope — v2.4.4 adds the re-link action)');
    assert.ok(!fnBody(appSrc, 'async function refreshDriveSection', 'async function checkDrivePermissionNow').includes('ensureDriveToken'), 'driveCheck never re-auths');
    assert.ok(!fnBody(appSrc, 'async function checkDrivePermissionNow', 'function refreshBridgeScopeLine').includes('ensureDriveToken'), 'permission check itself never re-auths (re-link is a separate user tap)');
    assert.ok(!fnBody(appSrc, 'async function maybeAutoDriveBackup', '/* ---------- Drive bridge').includes('ensureDriveToken'), 'auto-backup never re-auths (silently gated by shouldAutoBackup)');
    assert.ok(appSrc.includes('if (!interactive) return false;'), 'non-interactive (automatic) cycles never open a popup/consent UI');
    assert.ok(appSrc.includes('await ensureDriveToken({ interactive: !!(opts && opts.manual) });'), 'runBridgeCycle passes manual through');
  });

  await check('B6 native sign-in with no Drive consent: Firebase login succeeds, Drive token stays null, driveTokenMissing=true', async () => {
    const plugin = {
      initialize: async () => {},
      signIn: async () => ({ authentication: { idToken: 'id-1', accessToken: '', driveTokenMissing: true } }),
      requestDriveToken: async () => ({ accessToken: 'native-drive-token' })
    };
    const F = freshFirebase(plugin);
    const mock = makeMockFirebase();
    const u = await F.loginWithGoogleNative(mock.modules);
    assert.strictEqual(u.uid, 'uid-native', 'Firebase login succeeded');
    assert.strictEqual(F.getGoogleAccessToken(), null, 'no Drive token after native sign-in without consent');
    assert.strictEqual(F.isDriveTokenMissing(), true);
  });

  await check('B7 …and requestDriveToken() (consent UI) then yields a real token — the recovery path exists, but only when called', async () => {
    const plugin = {
      initialize: async () => {},
      signIn: async () => ({ authentication: { idToken: 'id-1', accessToken: '', driveTokenMissing: true } }),
      requestDriveToken: async () => ({ accessToken: 'native-drive-token' })
    };
    const F = freshFirebase(plugin);
    const mock = makeMockFirebase();
    await F.loginWithGoogleNative(mock.modules);
    assert.strictEqual(F.getGoogleAccessToken(), null);
    const tok = await F.requestDriveToken();
    assert.strictEqual(tok, 'native-drive-token');
    assert.strictEqual(F.getGoogleAccessToken(), 'native-drive-token');
    assert.strictEqual(F.isDriveTokenMissing(), false);
  });

  await check('B8 consent dismissed / no native account: re-auth throws a REAL code, never a bare drive-error', async () => {
    // (i) user dismisses the consent UI — Java rejects with its message, no code.
    const pluginCancel = {
      initialize: async () => {},
      signIn: async () => ({ authentication: { idToken: 'id-1', accessToken: '' } }),
      requestDriveToken: async () => { throw new Error('Something went wrong while retrieving access token'); }
    };
    const F1 = freshFirebase(pluginCancel);
    let err1 = null;
    try { await F1.reauthGoogleForDrive(makeMockFirebase().modules); } catch (e) { err1 = e; }
    assert.ok(err1, 'must throw');
    assert.strictEqual(err1.code, 'auth/native-token-failed');
    // (ii) redirect-login user: no GoogleSignIn account, so Java rejects "User not logged in."
    // v2.4.2 (F3): this no longer dead-ends — re-auth falls back to the web flow.
    const pluginNoAccount = {
      initialize: async () => {},
      signIn: async () => ({ authentication: { idToken: 'id-1', accessToken: '' } }),
      requestDriveToken: async () => { const e = new Error('User not logged in.'); throw e; }
    };
    const F2 = freshFirebase(pluginNoAccount);
    const mock2 = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' } });
    assert.strictEqual(await F2.reauthGoogleForDrive(mock2.modules), 'tok-link', 'redirect-login user re-auths via the web fallback (popup on PC)');
    // (ii-b) a REAL native failure (not a missing account) still throws a real code.
    const pluginNativeFail = {
      initialize: async () => {},
      signIn: async () => ({ authentication: { idToken: 'id-1', accessToken: '' } }),
      requestDriveToken: async () => { throw new Error('Something went wrong while retrieving access token'); }
    };
    const F2b = freshFirebase(pluginNativeFail);
    let err2b = null;
    try { await F2b.reauthGoogleForDrive(makeMockFirebase().modules); } catch (e) { err2b = e; }
    assert.ok(err2b, 'must throw');
    assert.strictEqual(err2b.code, 'auth/native-token-failed', 'native token failure still surfaces its real code');
    // (iii) no native plugin at all -> falls through to the popup path (PC/web).
    const F3 = freshFirebase(null);
    const mock3 = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' } });
    const tok = await F3.reauthGoogleForDrive(mock3.modules);
    assert.strictEqual(tok, 'tok-link', 'popup link path used when no native plugin');
  });

  await check('B9 popup login requests BOTH Drive scopes (drive.appdata + drive.file)', async () => {
    const F = freshFirebase(null);
    const mock = makeMockFirebase();
    await F.loginWithGoogle(mock.modules);
    const scopes = mock.getLastScopes();
    assert.ok(Array.isArray(scopes), 'provider scopes recorded');
    assert.ok(scopes.includes('https://www.googleapis.com/auth/drive.appdata'), 'drive.appdata requested');
    assert.ok(scopes.includes('https://www.googleapis.com/auth/drive.file'), 'drive.file requested');
    assert.strictEqual(F.getGoogleAccessToken(), 'tok-popup', 'popup token captured into memory');
  });

  await check('B10 v2.4.2: refreshDriveToken() exists — one silent plugin.refresh() before the expired toast', async () => {
    assert.ok(sfSrc.includes('async function refreshDriveToken()'), 'refreshDriveToken exists in sync-firebase.js');
    assert.ok(sfSrc.includes('plugin.refresh()'), 'it calls the native plugin refresh()');
    assert.ok(sfSrc.includes('drive-consent-required'), 'consent-required routes to requestDriveToken()');
    assert.ok(appSrc.includes('FirebaseSync.refreshDriveToken'), 'app.js tryRecoverDriveAuth calls it');
    assert.ok(appSrc.includes('async function tryRecoverDriveAuth'), 'app.js has tryRecoverDriveAuth');
    // Behaviour: plugin.refresh() success -> token stored; no plugin -> null.
    const plugin = {
      initialize: async () => {},
      signIn: async () => ({ authentication: { idToken: 'id-1', accessToken: '' } }),
      requestDriveToken: async () => ({ accessToken: 'consent-token' }),
      refresh: async () => ({ accessToken: 'refreshed-token' })
    };
    const F = freshFirebase(plugin);
    const tok = await F.refreshDriveToken();
    assert.strictEqual(tok, 'refreshed-token');
    assert.strictEqual(F.getGoogleAccessToken(), 'refreshed-token');
    // drive-consent-required from refresh() -> consent UI path.
    const pluginConsent = {
      initialize: async () => {},
      signIn: async () => ({ authentication: { idToken: 'id-1', accessToken: '' } }),
      requestDriveToken: async () => ({ accessToken: 'consent-token' }),
      refresh: async () => { const e = new Error('Something went wrong while retrieving access token'); e.code = 'drive-consent-required'; throw e; }
    };
    const F2 = freshFirebase(pluginConsent);
    assert.strictEqual(await F2.refreshDriveToken(), 'consent-token');
    // No plugin at all -> null (PC/web: caller does the interactive re-auth).
    const F3 = freshFirebase(null);
    assert.strictEqual(await F3.refreshDriveToken(), null);
  });

  await check('B11 v2.4.2: redirect-login user falls back to the web flow instead of dead-ending on native-signin-failed', async () => {
    const pluginNoAccount = {
      initialize: async () => {},
      signIn: async () => ({ authentication: { idToken: 'id-1', accessToken: '' } }),
      requestDriveToken: async () => { throw new Error('User not logged in.'); }
    };
    const F = freshFirebase(pluginNoAccount);
    // Capacitor (phone): linkWithRedirect for a signed-in user.
    global.window.Capacitor = { Plugins: {} };
    try {
      const mock = makeMockFirebase({ signedInUser: { uid: 'uid-1', email: 'u@example.com' } });
      const r = await F.reauthGoogleForDrive(mock.modules);
      assert.ok(r && r.pendingRedirect === true, 'redirect started, got: ' + JSON.stringify(r));
      assert.strictEqual(mock.redirectCalls.length, 1, 'one redirect call');
      assert.strictEqual(mock.redirectCalls[0].kind, 'link', 'signed-in user links via redirect');
    } finally {
      delete global.window.Capacitor;
    }
    // PC (no Capacitor): the same no-account error falls back to the popup path.
    const F2 = freshFirebase(pluginNoAccount);
    const mock2 = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' } });
    assert.strictEqual(await F2.reauthGoogleForDrive(mock2.modules), 'tok-link', 'popup link path used on PC');
  });

  await check('B12 v2.4.2: insufficientPermissions has a re-consent path — tryRecoverDriveAuth + reauth, interactive only', async () => {
    assert.ok(appSrc.includes('insufficientPermissions'), 'app.js branches on insufficientPermissions');
    assert.ok(appSrc.includes('tryRecoverDriveAuth(e, true)'), 'manual taps pass interactive=true');
    assert.ok(appSrc.includes('tryRecoverDriveAuth(e, !!(opts && opts.manual))'), 'runBridgeCycle passes manual through (no popup on auto cycles)');
    assert.ok(appSrc.includes('tryRecoverDriveAuth(e, !silent)'), 'silent auto-backup never opens a popup/consent UI');
  });

  /* ================= (c) the Drive API calls ================= */

  await check('C1 showMumax (phone, state-only): folder lookup -> create -> find state -> meta POST -> media PATCH; no screen upload', async () => {
    const m = mockFetch((url) => {
      if (url.includes('/drive/v3/files?q=') && url.includes('CM%20Software')) return resp(200, { files: [] });
      if (url.endsWith('/drive/v3/files')) return resp(200, { id: 'fld1', name: 'CM Software' });
      if (url.includes('state.json')) return resp(200, { files: [] });
      if (url.includes('/upload/drive/v3/files/') && url.includes('uploadType=media')) return resp(200, { id: 'st1', name: 'state.json' });
      return resp(200, { id: 'st1', name: 'state.json' });
    });
    const client = driveClient(m.fetchImpl);
    const r = await client.showMumax({ stateJson: '{"app":"CM Software"}' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.folderId, 'fld1');
    assert.strictEqual(r.state.id, 'st1');
    assert.strictEqual(r.screen, null, 'no screenshot on the phone path');
    // 5 calls: list folder, create folder, find state.json, meta POST, media PATCH.
    assert.strictEqual(m.calls.length, 5, 'exactly 5 Drive calls, got ' + m.calls.length);
    assert.ok(m.calls[0].url.includes('/drive/v3/files?q=') && m.calls[0].init.method === 'GET', '1st call is the folder lookup');
    assert.strictEqual(m.calls[1].init.method, 'POST', '2nd call creates the folder');
    assert.ok(m.calls[2].url.includes('state.json'), '3rd call looks up state.json');
    assert.strictEqual(m.calls[3].init.method, 'POST', '4th call creates the file metadata');
    assert.strictEqual(m.calls[4].init.method, 'PATCH', '5th call uploads the media');
    assert.ok(m.calls[4].url.includes('uploadType=media'), '5th call is the media upload');
  });

  await check('C2 the first Drive call is a GET files.list — a 403 there leaves NO folder behind (matches "no CM Software folder")', async () => {
    const m = fixedFetch([resp(403, ERR_403_SCOPES)]);
    const client = driveClient(m.fetchImpl);
    let err = null;
    try { await client.showMumax({ stateJson: '{}' }); } catch (e) { err = e; }
    assert.ok(err.message.startsWith('Drive API 403: insufficientPermissions:'), 'got: ' + err.message);
    assert.strictEqual(m.calls.length, 1, 'failed on the very first call — nothing was created');
    assert.ok(m.calls[0].url.includes('/drive/v3/files?q='), 'first call is files.list');
    assert.strictEqual(m.calls[0].init.method, 'GET');
  });

  /* ================= (d) auto-refresh shows OFF ================= */

  await check('D1 isAutoRefreshEnabled: undefined -> ON, false -> OFF, true -> ON', async () => {
    assert.strictEqual(BridgeCmd.isAutoRefreshEnabled(undefined), true);
    assert.strictEqual(BridgeCmd.isAutoRefreshEnabled({}), true);
    assert.strictEqual(BridgeCmd.isAutoRefreshEnabled({ bridgeAutoRefresh: undefined }), true);
    assert.strictEqual(BridgeCmd.isAutoRefreshEnabled({ bridgeAutoRefresh: true }), true);
    assert.strictEqual(BridgeCmd.isAutoRefreshEnabled({ bridgeAutoRefresh: false }), false, 'OFF requires an explicit false in settings');
    assert.strictEqual(BridgeCmd.isAutoRefreshEnabled(null), true);
  });

  await check('D2 the toggle + the one-tap enable + delete-all OFF are the ONLY writers of bridgeAutoRefresh — no default, no migration ever sets it', async () => {
    const assigns = (appSrc.match(/bridgeAutoRefresh\s*=/g) || []).length;
    assert.strictEqual(assigns, 3, 'exactly three assignments (toggle flip + bridgeAutoEnable + delete-all OFF), got ' + assigns);
    assert.ok(appSrc.includes('db.settings.bridgeAutoRefresh = !bridgeAutoRefreshEnabled();'), 'toggle flips the current value');
    assert.ok(appSrc.includes('db.settings.bridgeAutoRefresh = true;'), 'one-tap enable sets it true (a user tap, never silent)');
    assert.ok(appSrc.includes('st.bridgeAutoRefresh = false;'), 'delete-all switches auto-refresh OFF (v2.4.6, a user-confirmed wipe)');
    assert.ok(!/bridgeAutoRefresh\s*:/.test(fs.readFileSync(path.join(SRC, 'core.js'), 'utf8')), 'no default in core.js');
    assert.ok(!/bridgeAutoRefresh\s*:/.test(fs.readFileSync(path.join(SRC, 'store.js'), 'utf8')), 'no default in store.js');
  });

  await check('D3 a false value syncs to every device: mergeDb spreads remote settings over local', async () => {
    assert.ok(syncSrc.includes('...remoteDb.settings'), 'remote settings overwrite local on merge');
    assert.ok(syncSrc.includes('...localDb.settings, ...remoteDb.settings'), 'merge order: remote wins');
  });

  await check('D4 v2.4.2: OFF is visible, not silently reset — consequence + last-toggle time + one-tap re-enable', async () => {
    // The stored false is never rewritten by code on load/render (D2 still
    // holds: the toggle is the only writer, plus the explicit one-tap
    // bridgeAutoEnable action below — both are user taps, never silent).
    const trueAssigns = (appSrc.match(/bridgeAutoRefresh = true/g) || []).length;
    assert.strictEqual(trueAssigns, 1, 'exactly one "= true" assignment (bridgeAutoEnable), got ' + trueAssigns);
    assert.ok(appSrc.includes('bridgeAutoOffLine'), 'Settings has an OFF consequence line');
    assert.ok(appSrc.includes('bridgeAutoOnRow'), 'Settings has a one-tap re-enable row');
    assert.ok(appSrc.includes("data-act=\"bridgeAutoEnable\""), 'one-tap enable button exists');
    assert.ok(appSrc.includes('bridgeAutoEnable: async'), 'bridgeAutoEnable action exists');
    assert.ok(appSrc.includes("t('bridge.autoRefreshOff')"), 'OFF consequence string exists');
    assert.ok(appSrc.includes("t('bridge.autoRefreshOffSince')"), 'last-toggle time is shown from the audit log');
    assert.ok(appSrc.includes("t('bridge.autoRefreshNeverSucceeded')"), 'never-succeeded notice exists');
    assert.ok(appSrc.includes('refreshBridgeAutoOffLine'), 'the OFF line is refreshed with the bridge lines');
    assert.ok(appSrc.includes('Drive bridge auto-refresh OFF'), 'last-toggle lookup matches the toggle audit summary');
    // i18n parity for the new strings is covered by test/i18n.test.js; the
    // keys must exist in both languages:
    assert.ok(i18nSrc.includes("'bridge.autoRefreshOff':"), 'EN autoRefreshOff');
    assert.ok(i18nSrc.includes("'bridge.autoRefreshTurnOn':"), 'EN autoRefreshTurnOn');
  });

  /* ================= (e) device list — invalid collection reference ================= */

  await check('E1 v2.4.2: listDevices() succeeds on the new path — collection users/{uid}/devices (3 segments)', async () => {
    const F = freshFirebase(null);
    const fsMod = makeFsMod();
    const mock = makeMockFirebase({ signedInUser: { uid: 'uid-1', email: 'u@example.com' } });
    const adapter = F.createAdapter({ appMod: mock.modules.appMod, authMod: mock.modules.authMod, fsMod });
    await adapter.registerDevice({ deviceId: 'dev-1', deviceName: 'Phone', platform: 'capacitor' });
    assert.strictEqual(fsMod.setDocRefs.length, 1, 'one setDoc');
    assert.deepStrictEqual(fsMod.setDocRefs[0].path, ['users', 'uid-1', 'devices', 'dev-1'], 'doc path is users/{uid}/devices/{deviceId} (4 segments)');
    const rows = await adapter.listDevices();
    assert.strictEqual(rows.length, 1, 'the registered device is listed');
    assert.strictEqual(rows[0].deviceId, 'dev-1');
    assert.strictEqual(rows[0].deviceName, 'Phone');
  });

  await check('E2 v2.4.2: registerDevice / getDevice / removeDevice succeed on users/{uid}/devices/{deviceId}', async () => {
    const F = freshFirebase(null);
    const fsMod = makeFsMod();
    const mock = makeMockFirebase({ signedInUser: { uid: 'uid-1', email: 'u@example.com' } });
    const adapter = F.createAdapter({ appMod: mock.modules.appMod, authMod: mock.modules.authMod, fsMod });
    const rec = await adapter.registerDevice({ deviceId: 'dev-1', deviceName: 'Phone', platform: 'capacitor' });
    assert.strictEqual(rec.deviceId, 'dev-1');
    const got = await adapter.getDevice('dev-1');
    assert.ok(got, 'getDevice finds the record');
    assert.strictEqual(got.deviceName, 'Phone');
    assert.strictEqual(await adapter.getDevice('dev-unknown'), null, 'missing device -> null');
    await adapter.removeDevice('dev-1');
    assert.strictEqual(fsMod.calls.deleteDoc, 1, 'removeDevice deletes the doc');
    assert.strictEqual(await adapter.getDevice('dev-1'), null, 'removed device is gone');
    assert.deepStrictEqual(await adapter.listDevices(), [], 'list is empty after removal');
  });

  await check('E3 CONTROL: the settings path (meta as a COLLECTION, settings as a doc) is valid — the defect is specific to devices', async () => {
    const F = freshFirebase(null);
    const fsMod = makeFsMod();
    const mock = makeMockFirebase({ signedInUser: { uid: 'uid-1', email: 'u@example.com' } });
    const adapter = F.createAdapter({ appMod: mock.modules.appMod, authMod: mock.modules.authMod, fsMod });
    await adapter.pushSettings({ language: 'en' });
    assert.strictEqual(fsMod.calls.setDoc, 1, 'pushSettings doc(users/uid/meta/settings) = 4 segments, valid');
    await adapter.push([{ type: 'customers', record: { id: 'c1', name: 'A' } }], []);
    assert.ok(fsMod.calls.setDoc >= 2, 'col(users/uid/customers) = 3 segments, valid');
  });

  await check('E4 app.js renders the SDK reason in the device list and audits it — and registration failures are audited, not swallowed', async () => {
    assert.ok(appSrc.includes("audit('devices.loadFail', reason || 'unknown')"), 'audit carries the real reason');
    assert.ok(appSrc.includes("t('devices.loadFailed'))}${reason ? ' (' + esc(reason) + ')' : ''}"), 'UI shows "Could not load the device list. (<reason>)"');
    const reg = fnBody(appSrc, 'async function maybeRegisterDevice', 'async function registerAndVerifyDevice');
    assert.ok(reg.includes("audit('devices.registerFail'"), 'register failure is audited (v2.4.2 F5) instead of swallowed silently');
    assert.ok(!reg.includes('catch (e) { return false; }'), 'the silent swallow is gone');
  });

  await check('E5 the new schema is valid: users/{uid}/devices/{deviceId} (collection 3 segs, doc 4 segs); old path unused', async () => {
    // Path parity: collection = odd segments, document = even segments.
    assert.doesNotThrow(() => sdkCollection({}, 'users', 'uid-1', 'devices'));
    assert.doesNotThrow(() => sdkDoc({}, 'users', 'uid-1', 'devices', 'dev-1'));
    // The old path still throws — proof the old schema could never work.
    assert.throws(() => sdkDoc({}, 'users', 'uid-1', 'meta', 'devices', 'dev-1'), /Invalid document reference/);
    assert.throws(() => sdkCollection({}, 'users', 'uid-1', 'meta', 'devices'), /Invalid collection reference/);
    // The code now states and uses the new schema:
    assert.ok(sfSrc.includes('users/{uid}/devices/{deviceId}'), 'new schema comment present in sync-firebase.js');
    assert.ok(!sfSrc.includes("collection(db, 'users', uid, 'meta', 'devices')"), 'listDevices no longer uses the old path');
    assert.ok(!sfSrc.includes("doc(db, 'users', uid, 'meta', 'devices'"), 'register/get/remove no longer use the old path');
  });

  /* ================= (f) v2.4.2 — F6 tokeninfo diagnostic + F2 429 retry ================= */

  await check('F1 checkTokenScopes: both Drive scopes granted -> scopes listed', async () => {
    const m = mockFetch((url) => {
      assert.ok(url.startsWith('https://www.googleapis.com/oauth2/v1/tokeninfo?access_token='), 'tokeninfo URL, got: ' + url);
      return resp(200, { scope: 'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file profile email', expires_in: 3599, audience: 'aud', email: 'u@example.com' });
    });
    const client = driveClient(m.fetchImpl);
    const r = await client.checkTokenScopes();
    assert.strictEqual(r.ok, true);
    assert.ok(r.scopes.includes('https://www.googleapis.com/auth/drive.appdata'), 'drive.appdata granted');
    assert.ok(r.scopes.includes('https://www.googleapis.com/auth/drive.file'), 'drive.file granted');
    assert.strictEqual(r.expiresIn, 3599);
    assert.strictEqual(m.calls.length, 1);
    assert.ok(m.calls[0].url.includes('tokeninfo'), 'only Google tokeninfo is called');
    assert.strictEqual((m.calls[0].init.headers || {}).Authorization, 'Bearer tok-present', 'tokeninfo also sends the Bearer header (strict mocks/proxies 401 without it)');
  });

  await check('F2 checkTokenScopes: Drive scopes missing -> empty Drive scope list (suspect 1, not suspect 2)', async () => {
    const m = mockFetch(() => resp(200, { scope: 'profile email', expires_in: 3599 }));
    const client = driveClient(m.fetchImpl);
    const r = await client.checkTokenScopes();
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual(r.scopes, ['profile', 'email']);
    assert.ok(!r.scopes.some(s => s.includes('drive')), 'no Drive scope granted');
  });

  await check('F3 checkTokenScopes: bad token -> Drive API 400 contract string, never bare drive-error', async () => {
    const m = mockFetch(() => resp(400, { error: { code: 400, message: 'Invalid Value', errors: [{ domain: 'global', reason: 'invalid', message: 'Invalid Value' }] } }));
    const client = driveClient(m.fetchImpl);
    let err = null;
    try { await client.checkTokenScopes(); } catch (e) { err = e; }
    assert.ok(err);
    assert.ok(err.message.startsWith('Drive API 400: invalid:'), 'got: ' + err.message);
    assert.strictEqual(err.code, 'invalid');
  });

  await check('F4 429 on a GET is retried once with backoff, then succeeds', async () => {
    let n = 0;
    const m = mockFetch(() => {
      n++;
      if (n === 1) return resp(429, { error: { code: 429, message: 'Rate Limit Exceeded.', errors: [{ domain: 'usageLimits', reason: 'rateLimitExceeded', message: 'Rate Limit Exceeded.' }] } });
      return resp(200, { files: [{ id: 'bk1', name: 'cm-software-backup.json' }] });
    });
    const client = DriveUpdater.createDriveClient({ fetchImpl: m.fetchImpl, getToken: () => 'tok', retryDelayMs: 0 });
    const found = await client.findBackup();
    assert.ok(found, 'second attempt succeeds');
    assert.strictEqual(found.id, 'bk1');
    assert.strictEqual(n, 2, 'exactly one retry');
  });

  await check('F5 parseDriveErrorBody is lenient: empty / non-JSON / HTML bodies never throw a second error', async () => {
    assert.deepStrictEqual(DriveUpdater.parseDriveErrorBody(''), { googleCode: null, googleMessage: '', googleDomain: null });
    assert.deepStrictEqual(DriveUpdater.parseDriveErrorBody('not json'), { googleCode: null, googleMessage: '', googleDomain: null });
    assert.deepStrictEqual(DriveUpdater.parseDriveErrorBody('<html>error</html>'), { googleCode: null, googleMessage: '', googleDomain: null });
    const parsed = DriveUpdater.parseDriveErrorBody(JSON.stringify(ERR_403_SCOPES));
    assert.strictEqual(parsed.googleCode, 'insufficientPermissions');
    assert.strictEqual(parsed.googleDomain, 'global');
    // A 500 with an HTML body still surfaces as a contract string, not a crash.
    const m = mockFetch(() => ({ status: 500, ok: false, json: async () => { throw new Error('no json'); }, text: async () => '<html>oops</html>' }));
    const client = DriveUpdater.createDriveClient({ fetchImpl: m.fetchImpl, getToken: () => 'tok', retryDelayMs: 0 });
    let err = null;
    try { await client.findBackup(); } catch (e) { err = e; }
    assert.ok(err);
    assert.ok(err.message.startsWith('Drive API 500:'), 'got: ' + err.message);
    assert.strictEqual(err.code, 'drive-error', 'no Google reason in an HTML body -> fallback code, still with status');
  });

  await check('F6 driveErrorText never emits a bare drive-error for HTTP errors; plain errors pass through', async () => {
    assert.strictEqual(DriveUpdater.driveErrorText({ message: 'Failed to fetch' }), 'Failed to fetch');
    assert.strictEqual(DriveUpdater.driveErrorText({ message: 'drive-timeout: Drive request timed out after 60000ms', code: 'drive-timeout' }), 'drive-timeout: Drive request timed out after 60000ms');
    assert.strictEqual(DriveUpdater.driveErrorText(null), '');
    assert.strictEqual(DriveUpdater.driveErrorText({ status: 403, code: 'insufficientPermissions', googleCode: 'insufficientPermissions', googleMessage: 'Insufficient Permission.' }), 'Drive API 403: insufficientPermissions: Insufficient Permission.');
    assert.strictEqual(DriveUpdater.driveErrorText({ status: 0, code: 'no-id', googleCode: 'no-id', googleMessage: 'createFolder returned no file id' }), 'Drive API: no-id: createFolder returned no file id');
    assert.strictEqual(DriveUpdater.driveErrorText({ message: 'Popup closed', code: 'auth/popup-closed-by-user' }), '[auth/popup-closed-by-user] Popup closed', 'non-Drive errors keep their real code, v2.4.1-style');
  });

  await check('F7 version is 2.7.5 / code 41 everywhere it matters', async () => {
    assert.strictEqual(DriveUpdater.APP_VERSION, '2.7.5');
    assert.strictEqual(DriveUpdater.APP_VERSION_CODE, 41);
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    assert.strictEqual(pkg.version, '2.7.5');
    const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
    assert.ok(gradle.includes('versionCode 41'), 'gradle versionCode 41');
    assert.ok(gradle.includes('versionName "2.7.5-phase2-gate3prep-pending-D8"'), 'gradle versionName 2.7.5-phase2-gate3prep-pending-D8');
    assert.ok(appSrc.includes("DriveUpdater ? DriveUpdater.APP_VERSION : '2.7.5'"), 'app.js fallback version 2.7.4');
  });

  await check('F8 F1/F6 UI: Settings has the permission check + OFF visibility wired to actions', async () => {
    assert.ok(appSrc.includes('data-act="driveCheckPermission"'), 'Check Drive permission button in Settings');
    assert.ok(appSrc.includes('driveCheckPermission: async'), 'driveCheckPermission action exists');
    assert.ok(appSrc.includes('async function checkDrivePermissionNow'), 'checkDrivePermissionNow exists');
    assert.ok(appSrc.includes('checkTokenScopes'), 'it uses the Drive client checkTokenScopes');
    assert.ok(appSrc.includes('drivePermLine'), 'permission result line exists');
    assert.ok(appSrc.includes("t('drive.checkPermission')"), 'permission button string exists');
    assert.ok(appSrc.includes("t('drive.permOk')"), 'permission OK string exists');
    assert.ok(appSrc.includes("t('drive.permMissing')"), 'permission missing string exists');
    // The token is never logged: no console.log of the token anywhere near tokeninfo.
    assert.ok(!duSrc.includes('console.log'), 'drive-updater.js logs nothing (no token can leak into logs)');
  });

  console.log(results.join('\n'));
  const fails = results.filter((r) => r.startsWith('FAIL'));
  console.log('\n' + (results.length - fails.length) + '/' + results.length + ' passed');
  if (fails.length) process.exit(1);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });
