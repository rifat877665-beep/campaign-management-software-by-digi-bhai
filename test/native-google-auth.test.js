'use strict';
/* Campaign Management Software by Digi Bhai — native Google login + re-login
   tests (v2.3.3, A + B; v2.3.4: real-error surfacing, idToken-only sign-in,
   deferred Drive token with consent UI). No real network, no real Google
   account, no real Firebase user: a mocked Firebase SDK + a stubbed native
   GoogleAuth plugin. The real Web Client ID is in the repo (set 5 Dec 2026
   from Google Cloud Console, project digi-bhai-campaign); the full native
   path is still tested with the _setGoogleWebClientIdForTest hook and a fake
   ID, and the placeholder guard is tested by explicitly setting
   '__WEB_CLIENT_ID__'. */
const assert = require('assert');

const REAL_CLIENT_ID = '740436569688-s7mn0tsttepkgscl457idva7l2kpau0a.apps.googleusercontent.com';

const FAKE_CONFIG = {
  apiKey: 'AIzaSyDUMMYKEY000000000000000000000000000',
  authDomain: 'digi-bhai-campaign.firebaseapp.com',
  projectId: 'digi-bhai-campaign',
  storageBucket: 'digi-bhai-campaign.firebasestorage.app',
  messagingSenderId: '740436569688',
  appId: '1:740436569688:web:2140dd00d3274522a1642d'
};
const TEST_CLIENT_ID = '123456789012-abcdefghijklmnopqrstuvwxyz123456.apps.googleusercontent.com';

function freshFirebase(pluginStub) {
  delete require.cache[require.resolve('../src/sync-firebase.js')];
  global.window = { __FIREBASE_CONFIG__: FAKE_CONFIG };
  if (pluginStub !== undefined) global.window.GoogleAuthNative = pluginStub;
  return require('../src/sync-firebase.js');
}

function makeMockFirebase() {
  const auth = { currentUser: null };
  const calls = { initialize: [], signInWithCredential: [], linkWithCredential: [], signInWithPopup: [], signOut: 0 };
  let nextError = null; // { code, credential } thrown by signInWithCredential once
  let credentialFromResultReturnsToken = true;
  class GoogleAuthProvider {
    constructor() { this.scopes = []; }
    addScope(s) { this.scopes.push(s); }
    static credential(idToken, accessToken) { return { providerId: 'google.com', idToken, accessToken }; }
    static credentialFromResult(res) {
      if (!credentialFromResultReturnsToken) return null;
      return res && res._cred ? res._cred : null;
    }
  }
  const authMod = {
    getAuth: () => auth,
    GoogleAuthProvider,
    signInWithCredential: async (a, cred) => {
      calls.signInWithCredential.push(cred);
      if (nextError) { const e = nextError; nextError = null; throw e; }
      a.currentUser = { uid: 'uid-google', email: 'g@example.com' };
      return { user: a.currentUser, _cred: { accessToken: 'acc-1' } };
    },
    linkWithCredential: async (user, cred) => {
      calls.linkWithCredential.push({ user, cred });
      return { user, _cred: { accessToken: 'acc-1' } };
    },
    signInWithPopup: async (a, provider) => {
      calls.signInWithPopup.push(provider);
      a.currentUser = { uid: 'uid-popup', email: 'p@example.com' };
      return { user: a.currentUser };
    },
    signOut: async (a) => { calls.signOut++; a.currentUser = null; }
  };
  const appMod = { initializeApp: () => ({}) };
  const modules = { authMod, appMod, fsMod: {} };
  return { auth, calls, modules, setNextError(e) { nextError = e; }, setCredentialFromResult(v) { credentialFromResultReturnsToken = v; } };
}

function makePluginStub() {
  const calls = { initialize: [], signIn: 0, requestDriveToken: 0 };
  let signInImpl = async () => ({
    id: 'google-id-1', email: 'g@example.com', name: 'Test User',
    authentication: { idToken: 'id-token-1', accessToken: 'acc-1', refreshToken: '' }
  });
  let requestDriveTokenImpl = async () => ({ accessToken: 'drive-acc-1', expires: 9999999999, expiresIn: 3600 });
  return {
    calls,
    initialize: async (opts) => { calls.initialize.push(opts); },
    signIn: async () => { calls.signIn++; return signInImpl(); },
    requestDriveToken: async () => { calls.requestDriveToken++; return requestDriveTokenImpl(); },
    setSignInImpl(fn) { signInImpl = fn; },
    setRequestDriveTokenImpl(fn) { requestDriveTokenImpl = fn; }
  };
}

function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); }
  };
}

(async () => {
  // (1) Real client ID in place: never guessed — matches the Firebase
  // project number 740436569688 (messagingSenderId) and the
  // *.apps.googleusercontent.com shape.
  const F0 = freshFirebase(null);
  assert.strictEqual(F0.GOOGLE_WEB_CLIENT_ID, REAL_CLIENT_ID);
  assert.ok(/^740436569688-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(F0.GOOGLE_WEB_CLIENT_ID));
  assert.ok(F0.GOOGLE_SCOPES.includes('profile'));
  assert.ok(F0.GOOGLE_SCOPES.includes('email'));
  assert.ok(F0.GOOGLE_SCOPES.includes('https://www.googleapis.com/auth/drive.appdata'));
  assert.ok(F0.GOOGLE_SCOPES.includes('https://www.googleapis.com/auth/drive.file'));

  // (2) Re-login decision matrix (B) — current versionCode is 15 (v2.3.4).
  const F = F0;
  assert.strictEqual(F.shouldForceRelogin({ storedCode: '15', currentCode: 15, hasSession: true, platform: 'capacitor' }), false, 'same code: no relogin');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: '14', currentCode: 15, hasSession: true, platform: 'capacitor' }), true, 'old code: relogin');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: null, currentCode: 15, hasSession: true, platform: 'capacitor' }), true, 'no marker + session (v2.3.2 updater): relogin once');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: null, currentCode: 15, hasSession: false, platform: 'capacitor' }), false, 'no marker + no session (fresh install): just store marker');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: '', currentCode: 15, hasSession: true, platform: 'capacitor' }), true, 'empty marker counts as missing');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: '14', currentCode: 15, hasSession: true, platform: 'electron' }), false, 'PC never force-relgoins');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: '14', currentCode: 15, hasSession: true, platform: 'web' }), false, 'web never force-relogins');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: '14', currentCode: null, hasSession: true, platform: 'capacitor' }), false, 'unknown current code: no relogin');

  // (3) Version-code marker round-trip.
  const st = fakeStorage();
  assert.strictEqual(F.readLastVersionCode(st), null);
  F.writeLastVersionCode(15, st);
  assert.strictEqual(F.readLastVersionCode(st), '15');
  assert.strictEqual(F.LAST_VERSION_CODE_KEY, 'cmsdb_last_version_code');

  // (4) Native login success path (fake client ID via test hook).
  const plugin = makePluginStub();
  const mock = makeMockFirebase();
  const FN = freshFirebase(plugin);
  FN._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  assert.strictEqual(FN.isNativeGoogleAuthAvailable(), true);
  const u = await FN.loginWithGoogle(mock.modules, { method: 'native' });
  assert.deepStrictEqual(u, { uid: 'uid-google', email: 'g@example.com' });
  assert.strictEqual(plugin.calls.initialize.length, 1);
  assert.strictEqual(plugin.calls.initialize[0].clientId, TEST_CLIENT_ID);
  assert.deepStrictEqual(plugin.calls.initialize[0].scopes, FN.GOOGLE_SCOPES);
  assert.strictEqual(plugin.calls.initialize[0].grantOfflineAccess, false);
  assert.strictEqual(plugin.calls.signIn, 1);
  assert.strictEqual(mock.calls.signInWithCredential.length, 1);
  assert.strictEqual(mock.calls.signInWithCredential[0].idToken, 'id-token-1');
  assert.strictEqual(mock.calls.signInWithCredential[0].accessToken, 'acc-1');
  assert.strictEqual(FN.getGoogleAccessToken(), 'acc-1', 'Drive token captured in memory');
  assert.strictEqual(FN.hasGoogleAccessToken(), true);

  // (5) Native link path reuses the same credential flow.
  const linked = await FN.linkWithGoogle(mock.modules, { method: 'native' });
  assert.strictEqual(linked.uid, 'uid-google');
  assert.strictEqual(mock.calls.linkWithCredential.length, 1);
  assert.strictEqual(mock.calls.linkWithCredential[0].cred.idToken, 'id-token-1');

  // (6) loginWithGoogle routes: 'native' -> plugin, default -> popup (PC path untouched).
  const mock2 = makeMockFirebase();
  const FN2 = freshFirebase(plugin);
  FN2._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  const u2 = await FN2.loginWithGoogle(mock2.modules, { method: 'native' });
  assert.strictEqual(u2.uid, 'uid-google');
  const u3 = await FN2.loginWithGoogle(mock2.modules); // no method: Capacitor env is false in Node -> popup
  assert.strictEqual(u3.uid, 'uid-popup');
  assert.strictEqual(mock2.calls.signInWithPopup.length, 1);

  // (7) Drive token fallback when credentialFromResult gives nothing.
  const mock3 = makeMockFirebase();
  mock3.setCredentialFromResult(false);
  const FN3 = freshFirebase(plugin);
  FN3._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  await FN3.loginWithGoogle(mock3.modules, { method: 'native' });
  assert.strictEqual(FN3.getGoogleAccessToken(), 'acc-1', 'access token kept even without credentialFromResult');

  // (8) No plugin -> native-unavailable (app.js falls back to redirect).
  const FN4 = freshFirebase(null);
  FN4._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  assert.strictEqual(FN4.isNativeGoogleAuthAvailable(), false);
  await assert.rejects(FN4.loginWithGoogle(makeMockFirebase().modules, { method: 'native' }),
    (e) => e.code === 'auth/native-unavailable');
  assert.strictEqual(FN4.authErrorKey('auth/native-unavailable'), 'auth.errNativeUnavailable');

  // (9) Placeholder ID blocks native even when the plugin exists
  // (guard still enforced when the ID is explicitly set back to placeholder).
  const FN5 = freshFirebase(plugin);
  FN5._setGoogleWebClientIdForTest('__WEB_CLIENT_ID__');
  assert.strictEqual(FN5.isNativeGoogleAuthAvailable(), false, 'placeholder ID must never attempt a native sign-in');
  await assert.rejects(FN5.loginWithGoogle(makeMockFirebase().modules, { method: 'native' }),
    (e) => e.code === 'auth/native-unavailable');

  // (10) User cancels the account picker -> popup-closed message (not a crash).
  const pluginCancel = makePluginStub();
  pluginCancel.setSignInImpl(async () => { throw new Error('The user canceled the sign-in flow.'); });
  const FN6 = freshFirebase(pluginCancel);
  FN6._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  await assert.rejects(FN6.loginWithGoogle(makeMockFirebase().modules, { method: 'native' }),
    (e) => e.code === 'auth/popup-closed-by-user');

  // (11) account-exists from signInWithCredential propagates with its
  // credential intact, so app.js can run the v2.3.0 pending-credential link.
  const mock7 = makeMockFirebase();
  const pendingCred = { providerId: 'google.com', idToken: 'id-x' };
  const errExists = new Error('account exists'); errExists.code = 'auth/account-exists-with-different-credential'; errExists.email = 'g@example.com'; errExists.credential = pendingCred;
  mock7.setNextError(errExists);
  const FN7 = freshFirebase(plugin);
  FN7._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  await assert.rejects(FN7.loginWithGoogle(mock7.modules, { method: 'native' }),
    (e) => e.code === 'auth/account-exists-with-different-credential' && e.credential === pendingCred);

  // (12) v2.3.4 — describeNativeGoogleError: the real code survives.
  // Shape verified against the Capacitor bridge (native-bridge.js
  // fromNative + PluginCall.java reject): Java call.reject(message, code)
  // arrives in JS as an Error with .message = message, .code = code.
  const D = F0.describeNativeGoogleError;
  assert.deepStrictEqual(D({ message: 'Something went wrong', code: '10' }),
    { key: 'auth.errNativeSigninFailed', nativeCode: '10', hintKey: 'auth.nativeHint10' });
  assert.deepStrictEqual(D({ message: 'Something went wrong', code: '7' }),
    { key: 'auth.errNativeSigninFailed', nativeCode: '7', hintKey: 'auth.nativeHint7' });
  assert.deepStrictEqual(D({ message: 'Something went wrong', code: '8' }),
    { key: 'auth.errNativeSigninFailed', nativeCode: '8', hintKey: 'auth.nativeHint8' });
  assert.deepStrictEqual(D({ message: 'Something went wrong', code: '12500' }),
    { key: 'auth.errNativeSigninFailed', nativeCode: '12500', hintKey: 'auth.nativeHint12500' });
  // Token failure carries NO code (Java reject(msg, Exception)) — the
  // message itself is the marker, and it must surface distinctly.
  assert.deepStrictEqual(D({ message: 'Something went wrong while retrieving access token' }),
    { key: 'auth.errNativeTokenFailed', nativeCode: '', hintKey: 'auth.nativeHintToken' });
  assert.deepStrictEqual(D({ message: 'Something went wrong while retrieving access token', code: 'drive-consent-required' }),
    { key: 'auth.errNativeTokenFailed', nativeCode: '', hintKey: 'auth.nativeHintToken' });
  assert.deepStrictEqual(D('Something went wrong while retrieving access token'),
    { key: 'auth.errNativeTokenFailed', nativeCode: '', hintKey: 'auth.nativeHintToken' });
  // Cancel keeps the popup-closed key, with the 12501 code attached.
  assert.deepStrictEqual(D({ message: 'The user canceled the sign-in flow.', code: '12501' }),
    { key: 'auth.errPopupClosed', nativeCode: '12501', hintKey: 'auth.nativeHint12501' });
  // Firebase errors are NOT native errors — describe returns null so
  // app.js keeps the old authErrorKey path for them.
  assert.strictEqual(D({ message: 'bad', code: 'auth/invalid-credential' }), null);
  assert.strictEqual(D({ message: 'bad', code: 'auth/network-request-failed' }), null);
  assert.strictEqual(D(null), null);
  assert.strictEqual(D('plain string'), null);
  // authErrorKey maps the new normalized codes.
  assert.strictEqual(F0.authErrorKey('auth/native-signin-failed'), 'auth.errNativeSigninFailed');
  assert.strictEqual(F0.authErrorKey('auth/native-token-failed'), 'auth.errNativeTokenFailed');
  assert.strictEqual(F0.authErrorKey('auth/native-no-token'), 'auth.errNativeSigninFailed');

  // (13) v2.3.4 — a code-10 ApiException rejection keeps its code all the
  // way out of loginWithGoogleNative (this is the live v2.3.3 failure: the
  // user only ever saw the generic message).
  const plugin10 = makePluginStub();
  plugin10.setSignInImpl(async () => { const e = new Error('Something went wrong'); e.code = '10'; throw e; });
  const FN10 = freshFirebase(plugin10);
  FN10._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  await assert.rejects(FN10.loginWithGoogle(makeMockFirebase().modules, { method: 'native' }),
    (e) => e.code === 'auth/native-signin-failed' && e.nativeCode === '10' &&
      FN10.describeNativeGoogleError(e).hintKey === 'auth.nativeHint10');

  // (14) v2.3.4 — Drive token missing at sign-in NO LONGER blocks login:
  // the stub resolves idToken-only with driveTokenMissing=true (what the
  // patched Java now does). Login succeeds; the missing token is flagged.
  const pluginNoToken = makePluginStub();
  pluginNoToken.setSignInImpl(async () => ({
    id: 'google-id-1', email: 'g@example.com', name: 'Test User',
    authentication: { idToken: 'id-token-1', accessToken: '', driveTokenMissing: true }
  }));
  const mockNoToken = makeMockFirebase();
  mockNoToken.setCredentialFromResult(false); // no token from Firebase either
  const FNNoToken = freshFirebase(pluginNoToken);
  FNNoToken._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  const uNoToken = await FNNoToken.loginWithGoogle(mockNoToken.modules, { method: 'native' });
  assert.deepStrictEqual(uNoToken, { uid: 'uid-google', email: 'g@example.com' });
  assert.strictEqual(mockNoToken.calls.signInWithCredential[0].idToken, 'id-token-1');
  assert.strictEqual(FNNoToken.getGoogleAccessToken(), null, 'no Drive token in memory');
  assert.strictEqual(FNNoToken.isDriveTokenMissing(), true, 'missing Drive token is flagged, not hidden');

  // (15) v2.3.4 — requestDriveToken() fetches the deferred token afterwards.
  const FNReq = freshFirebase(plugin);
  FNReq._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  assert.strictEqual(FNReq.isDriveTokenMissing(), false, 'fresh instance: nothing missing');
  const tok = await FNReq.requestDriveToken();
  assert.strictEqual(tok, 'drive-acc-1');
  assert.strictEqual(FNReq.getGoogleAccessToken(), 'drive-acc-1');
  assert.strictEqual(FNReq.hasGoogleAccessToken(), true);
  assert.strictEqual(FNReq.isDriveTokenMissing(), false);
  assert.strictEqual(plugin.calls.requestDriveToken, 1);
  // No plugin -> native-unavailable; plugin without the method (old build)
  // -> native-token-failed, never a crash.
  const FNReq2 = freshFirebase(null);
  FNReq2._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  await assert.rejects(FNReq2.requestDriveToken(), (e) => e.code === 'auth/native-unavailable');
  const pluginOld = makePluginStub();
  delete pluginOld.requestDriveToken;
  const FNReq3 = freshFirebase(pluginOld);
  FNReq3._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  await assert.rejects(FNReq3.requestDriveToken(), (e) => e.code === 'auth/native-token-failed');
  // A consent-required rejection from requestDriveToken normalizes to the
  // token-failed code so the UI can show the Drive hint.
  const pluginConsent = makePluginStub();
  pluginConsent.setRequestDriveTokenImpl(async () => { const e = new Error('Something went wrong while retrieving access token'); e.code = 'drive-consent-required'; throw e; });
  const FNReq4 = freshFirebase(pluginConsent);
  FNReq4._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  await assert.rejects(FNReq4.requestDriveToken(), (e) => e.code === 'auth/native-token-failed' &&
    FNReq4.describeNativeGoogleError(e).key === 'auth.errNativeTokenFailed');

  // (16) v2.3.4 — link path with a missing Drive token also succeeds and flags it.
  const mockLink = makeMockFirebase();
  mockLink.auth.currentUser = { uid: 'uid-google', email: 'g@example.com' }; // link needs a logged-in user
  mockLink.setCredentialFromResult(false);
  const FNLink = freshFirebase(pluginNoToken);
  FNLink._setGoogleWebClientIdForTest(TEST_CLIENT_ID);
  const linkedNoToken = await FNLink.linkWithGoogle(mockLink.modules, { method: 'native' });
  assert.strictEqual(linkedNoToken.uid, 'uid-google');
  assert.strictEqual(FNLink.isDriveTokenMissing(), true);

  // (17) v2.3.4 — i18n EN+BN parity for every new string (the i18n suite
  // checks key-set equality, but the content matters here: the code and
  // the hint must actually be present in both languages).
  const I18n = require('../src/i18n.js');
  for (const k of ['auth.errNativeSigninFailed', 'auth.errNativeTokenFailed',
    'auth.nativeHint10', 'auth.nativeHint7', 'auth.nativeHint8',
    'auth.nativeHint12500', 'auth.nativeHint12501', 'auth.nativeHintToken']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.en[k].length > 0, 'missing en: ' + k);
    assert.ok(I18n.STRINGS.bn[k] && I18n.STRINGS.bn[k].length > 0, 'missing bn: ' + k);
  }
  assert.ok(!I18n.STRINGS.en['auth.googleTestUserHint'].includes('Testing mode'), 'hint must not claim Testing mode (en)');
  assert.ok(!I18n.STRINGS.bn['auth.googleTestUserHint'].includes('Testing'), 'hint must not claim Testing mode (bn)');
  assert.ok(I18n.STRINGS.en['auth.googleTestUserHint'].includes('Production'), 'hint must say Production (en)');
  assert.ok(I18n.STRINGS.bn['auth.googleTestUserHint'].includes('Production'), 'hint must say Production (bn)');

  console.log('native-google-auth tests passed (17 groups: real client ID, relogin matrix, marker, native login/link/routing, token fallback, unavailable, cancel, account-exists, native error surfacing, idToken-only login, deferred Drive token, i18n parity)');
})().catch(e => { console.error(e); process.exit(1); });
