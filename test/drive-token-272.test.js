'use strict';
/* CM Software v2.7.2 — Drive bridge token recovery (Item A).
   User report (10 Dec 2026 ~07:04, real device — ground truth):
   Firestore sync works, but the Drive bridge keeps failing —
   bridge.cycleSkipped | not-linked — auth/credential-already-in-use
   and auth/cancelled-popup-request, plus drive.tokenRequestFailed
   with the same Firebase Auth errors. The v2.7.0 fix
   (clearStaleDriveError + trySilentDriveRefresh) did NOT fix this.
   Root causes (code reading, src/sync-firebase.js):
   (R1) Token refresh used linkWithPopup for a signed-in user. Once
   the Google account is already linked, linkWithPopup NEVER returns
   a token — it throws auth/credential-already-in-use or
   auth/provider-already-linked, in the silent path AND the
   interactive path, forever. Fix: reauthenticateWithPopup first
   (the right call for a signed-in user), linkWithPopup only as a
   fallback when the SDK lacks it.
   (R2) The fresh OAuth token rides ON the already-linked error
   itself (error.credential / credentialFromError). The bridge needs
   the Drive token, not the link — so recover the token from the
   error instead of failing. No token on the error -> the real code
   is rethrown, never a fake token.
   (R3) Firebase allows ONE pending popup: the boot auto-cycle, a
   manual Command Check and the 401 recovery could all open a popup
   at once, and the second one cancels the first with
   auth/cancelled-popup-request. Fix: a single-flight chain
   (runPopupAuth) serializes every Firebase popup.
   No real network: mocked Firebase SDK, same pattern as
   test/drive-bridge-241.test.js. The live proof (a real Command
   Check after re-link on the user's PC/phone) is a smoke + user
   check, not a unit test — see BUILD-REPORT-272.md. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const FAKE_CONFIG = { apiKey: 'fake-key', authDomain: 'fake.firebaseapp.com', projectId: 'fake' };

let passed = 0;
const pending = [];
function check(name, fn) {
  const r = fn();
  if (r && typeof r.then === 'function') return r.then(() => { passed++; console.log('PASS ' + name); });
  passed++;
  console.log('PASS ' + name);
}
function chk(name, fn) { pending.push(check(name, fn)); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* Mock Firebase SDK: popup behaviour is fully scripted per test. */
function makeMockFirebase(opts) {
  const o = opts || {};
  const auth = { currentUser: o.signedInUser || null };
  const calls = { signInWithPopup: 0, linkWithPopup: 0, reauthWithPopup: 0, linkWithCredential: 0 };
  let inFlight = 0, maxInFlight = 0;
  const params = {};
  class GoogleAuthProvider {
    constructor() { this.scopes = []; }
    addScope(s) { this.scopes.push(s); }
    setCustomParameters(p) { Object.assign(params, p); }
    static credential(idToken, accessToken) { return { providerId: 'google.com', idToken, accessToken }; }
    static credentialFromResult(res) { return res && res._cred ? res._cred : null; }
    static credentialFromError(err) {
      if (o.credentialFromError === false) return null;
      return (err && err.credential) || null;
    }
  }
  if (o.credentialFromError === undefined) { /* default: present (real SDK has it) */ }
  const popupBehaviour = o.popupBehaviour || 'ok';
  async function popup(fnName, resultCred) {
    calls[fnName === 'reauth' ? 'reauthWithPopup' : fnName === 'link' ? 'linkWithPopup' : 'signInWithPopup']++;
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      if (o.popupDelay) await sleep(o.popupDelay);
      if (popupBehaviour === 'throw' && o.popupError) throw o.popupError;
      return resultCred;
    } finally { inFlight--; }
  }
  const authMod = {
    getAuth: () => auth,
    GoogleAuthProvider,
    signInWithPopup: async (a) => {
      const r = await popup('signIn', { user: { uid: 'uid-popup', email: 'p@example.com' }, _cred: { accessToken: 'popup-token' } });
      a.currentUser = r.user;
      return r;
    },
    linkWithPopup: async (user) => popup('link', { user, _cred: { accessToken: 'link-token' } }),
    linkWithCredential: async (user, cred) => {
      calls.linkWithCredential++;
      if (o.linkCredentialError) throw o.linkCredentialError;
      return { user, _cred: { accessToken: 'linked-token' } };
    },
    signInWithCredential: async (a, cred) => {
      a.currentUser = { uid: 'uid-native', email: 'g@example.com' };
      return { user: a.currentUser, _cred: cred && cred.accessToken ? { accessToken: cred.accessToken } : null };
    },
    signOut: async (a) => { a.currentUser = null; },
    onAuthStateChanged: (a, cb) => { setTimeout(() => cb(a.currentUser), 0); return () => {}; }
  };
  if (o.withReauth !== false) {
    authMod.reauthenticateWithPopup = async (user) => popup('reauth', { user, _cred: { accessToken: 'reauth-token' } });
  }
  const appMod = { initializeApp: () => ({}) };
  return {
    auth, calls, params, modules: { authMod, appMod, fsMod: {} },
    get maxInFlight() { return maxInFlight; }
  };
}

function freshFirebase() {
  delete require.cache[require.resolve(path.join(SRC, 'sync-firebase.js'))];
  global.window = { __FIREBASE_CONFIG__: FAKE_CONFIG };
  return require(path.join(SRC, 'sync-firebase.js'));
}
function alreadyLinkedError() {
  const err = new Error('credential already in use');
  err.code = 'auth/credential-already-in-use';
  err.credential = { providerId: 'google.com', accessToken: 'error-carried-token' };
  return err;
}

chk('A1 reauth prefers reauthenticateWithPopup for a signed-in user (linkWithPopup never called)', async () => {
  const mock = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' } });
  const F = freshFirebase();
  const tok = await F.reauthGoogleForDrive(mock.modules);
  assert.strictEqual(tok, 'reauth-token');
  assert.strictEqual(mock.calls.reauthWithPopup, 1, 'reauthenticateWithPopup used');
  assert.strictEqual(mock.calls.linkWithPopup, 0, 'linkWithPopup NOT used for a signed-in user');
  assert.strictEqual(F.getGoogleAccessToken(), 'reauth-token');
  assert.strictEqual(F.isDriveTokenMissing(), false);
});

chk('A2 reauth falls back to linkWithPopup when the SDK has no reauthenticateWithPopup (old behaviour kept)', async () => {
  const mock = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' }, withReauth: false });
  const F = freshFirebase();
  const tok = await F.reauthGoogleForDrive(mock.modules);
  assert.strictEqual(tok, 'link-token');
  assert.strictEqual(mock.calls.linkWithPopup, 1, 'linkWithPopup fallback used');
  assert.strictEqual(mock.calls.reauthWithPopup, 0);
});

chk('A3 credential-already-in-use WITH a token on the error: the token is recovered, the bridge gets a token', async () => {
  const mock = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' }, withReauth: false, popupBehaviour: 'throw', popupError: alreadyLinkedError() });
  const F = freshFirebase();
  const tok = await F.reauthGoogleForDrive(mock.modules);
  assert.strictEqual(tok, 'error-carried-token', 'token recovered from the error credential');
  assert.strictEqual(F.getGoogleAccessToken(), 'error-carried-token');
  assert.strictEqual(mock.calls.linkWithPopup, 1, 'link was attempted once; its error carried the token');
});

chk('A4 provider-already-linked WITH a token on the error: same recovery (credentialFromError path)', async () => {
  const err = new Error('provider already linked');
  err.code = 'auth/provider-already-linked';
  err.credential = { providerId: 'google.com', accessToken: 'linked-error-token' };
  const mock = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' }, popupBehaviour: 'throw', popupError: err });
  const F = freshFirebase();
  const tok = await F.reauthGoogleForDrive(mock.modules);
  assert.strictEqual(tok, 'linked-error-token');
});

chk('A5 credential-already-in-use WITHOUT a token on the error: the real code is rethrown, no fake token', async () => {
  const err = new Error('credential already in use');
  err.code = 'auth/credential-already-in-use';
  err.credential = null;
  const mock = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' }, withReauth: false, popupBehaviour: 'throw', popupError: err });
  const F = freshFirebase();
  await assert.rejects(F.reauthGoogleForDrive(mock.modules), (e) => e.code === 'auth/credential-already-in-use');
  assert.strictEqual(F.getGoogleAccessToken(), null, 'no token invented');
});

chk('A6 popup serialization: two concurrent re-auths never overlap — no cancelled-popup-request', async () => {
  const mock = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' }, popupDelay: 40 });
  const F = freshFirebase();
  const [t1, t2] = await Promise.all([F.reauthGoogleForDrive(mock.modules), F.reauthGoogleForDrive(mock.modules)]);
  assert.strictEqual(t1, 'reauth-token');
  assert.strictEqual(t2, 'reauth-token', 'the queued second call still resolves with the token');
  assert.strictEqual(mock.calls.reauthWithPopup, 2, 'both calls ran (serialized, not deduped)');
  assert.strictEqual(mock.maxInFlight, 1, 'popups never overlapped — the race that caused cancelled-popup-request is gone');
});

chk('A7 silent re-auth recovers the token from an already-linked error instead of returning null', async () => {
  const mock = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' }, withReauth: false, popupBehaviour: 'throw', popupError: alreadyLinkedError() });
  const F = freshFirebase();
  const tok = await F.trySilentGoogleReauth(mock.modules);
  assert.strictEqual(tok, 'error-carried-token', 'silent path returns the recovered token');
  assert.strictEqual(F.getGoogleAccessToken(), 'error-carried-token');
});

chk('A8 silent re-auth uses reauthenticateWithPopup with prompt:none (no link popup, no user action)', async () => {
  const mock = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' } });
  const F = freshFirebase();
  const tok = await F.trySilentGoogleReauth(mock.modules);
  assert.strictEqual(tok, 'reauth-token');
  assert.strictEqual(mock.calls.reauthWithPopup, 1);
  assert.strictEqual(mock.calls.linkWithPopup, 0, 'the silent path never calls linkWithPopup any more');
  assert.strictEqual(mock.params.prompt, 'none', 'prompt:none kept (silent)');
});

chk('A9 account-exists still takes the pending-credential link path (no regression from the token recovery)', async () => {
  const pending = { providerId: 'google.com', idToken: 'id-p', accessToken: 'pending-acc' };
  const err = new Error('account exists');
  err.code = 'auth/account-exists-with-different-credential';
  err.credential = pending;
  err.email = 'u@example.com';
  const mock = makeMockFirebase({ signedInUser: { uid: 'uid-email', email: 'u@example.com' }, withReauth: false, popupBehaviour: 'throw', popupError: err });
  const F = freshFirebase();
  const tok = await F.reauthGoogleForDrive(mock.modules);
  assert.strictEqual(tok, 'linked-token', 'token from the linked credential result (not the pending one)');
  assert.strictEqual(mock.calls.linkWithCredential, 1, 'pending-credential link path used');
});

chk('A10 source: popup calls are serialized + reauthenticate preferred + token-from-error present', () => {
  const src = fs.readFileSync(path.join(SRC, 'sync-firebase.js'), 'utf8');
  assert.ok(src.includes('function runPopupAuth'), 'runPopupAuth exists');
  assert.ok(src.includes('function tokenFromAuthError'), 'tokenFromAuthError exists');
  assert.ok(src.includes('function popupReauthOrLink'), 'popupReauthOrLink exists');
  assert.ok(src.includes('reauthenticateWithPopup'), 'reauthenticateWithPopup used');
  const reauthFn = src.slice(src.indexOf('async function reauthGoogleForDrive'), src.indexOf('/* v2.5.8 (item 43)'));
  assert.ok(reauthFn.includes('popupReauthOrLink(a.currentUser, provider)'), 'reauth uses popupReauthOrLink for a signed-in user');
  assert.ok(reauthFn.includes("e.code === 'auth/credential-already-in-use'"), 'credential-already-in-use recovery in reauth');
  assert.ok(reauthFn.includes("e.code === 'auth/provider-already-linked'"), 'provider-already-linked recovery in reauth');
  const silentFn = src.slice(src.indexOf('async function trySilentGoogleReauth'), src.indexOf('// এই ইমেইলে কোন কোন লগইন পদ্ধতি আছে'));
  assert.ok(silentFn.includes('popupReauthOrLink(a.currentUser, provider)'), 'silent re-auth uses popupReauthOrLink');
  assert.ok(silentFn.includes('tokenFromAuthError(e)'), 'silent re-auth recovers the token from the error');
  assert.ok(!/linkWithPopup\(a\.currentUser/.test(silentFn), 'silent re-auth never calls linkWithPopup directly any more');
});

Promise.all(pending).then(() => console.log(`drive-token-272 tests passed (${passed} checks)`));
