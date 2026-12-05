'use strict';
/* Campaign Management Software by Digi Bhai — native Google login + re-login
   tests (v2.3.3, A + B). No real network, no real Google account, no real
   Firebase user: a mocked Firebase SDK + a stubbed native GoogleAuth plugin.
   The real Web Client ID is in the repo (set 5 Dec 2026 from Google Cloud
   Console, project digi-bhai-campaign); the full native path is still tested
   with the _setGoogleWebClientIdForTest hook and a fake ID, and the
   placeholder guard is tested by explicitly setting '__WEB_CLIENT_ID__'. */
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
  const calls = { initialize: [], signIn: 0 };
  let signInImpl = async () => ({
    id: 'google-id-1', email: 'g@example.com', name: 'Test User',
    authentication: { idToken: 'id-token-1', accessToken: 'acc-1', refreshToken: '' }
  });
  return {
    calls,
    initialize: async (opts) => { calls.initialize.push(opts); },
    signIn: async () => { calls.signIn++; return signInImpl(); },
    setSignInImpl(fn) { signInImpl = fn; }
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

  // (2) Re-login decision matrix (B).
  const F = F0;
  assert.strictEqual(F.shouldForceRelogin({ storedCode: '14', currentCode: 14, hasSession: true, platform: 'capacitor' }), false, 'same code: no relogin');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: '13', currentCode: 14, hasSession: true, platform: 'capacitor' }), true, 'old code: relogin');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: null, currentCode: 14, hasSession: true, platform: 'capacitor' }), true, 'no marker + session (v2.3.2 updater): relogin once');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: null, currentCode: 14, hasSession: false, platform: 'capacitor' }), false, 'no marker + no session (fresh install): just store marker');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: '', currentCode: 14, hasSession: true, platform: 'capacitor' }), true, 'empty marker counts as missing');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: '13', currentCode: 14, hasSession: true, platform: 'electron' }), false, 'PC never force-relgoins');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: '13', currentCode: 14, hasSession: true, platform: 'web' }), false, 'web never force-relogins');
  assert.strictEqual(F.shouldForceRelogin({ storedCode: '13', currentCode: null, hasSession: true, platform: 'capacitor' }), false, 'unknown current code: no relogin');

  // (3) Version-code marker round-trip.
  const st = fakeStorage();
  assert.strictEqual(F.readLastVersionCode(st), null);
  F.writeLastVersionCode(14, st);
  assert.strictEqual(F.readLastVersionCode(st), '14');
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

  console.log('native-google-auth tests passed (11 groups: real client ID, relogin matrix, marker, native login/link/routing, token fallback, unavailable, cancel, account-exists)');
})().catch(e => { console.error(e); process.exit(1); });
