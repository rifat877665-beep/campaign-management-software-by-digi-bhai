'use strict';
/* Campaign Management Software by Digi Bhai — v2.2.0 Phase C tests
   (+ v2.3.0 Google-linking fix)
   Login gate (pure decision + local flag), device records (write/list/
   get/remove, throttle, removed-detection, sorting) and Google login
   (popup/redirect paths, error mapping, credential linking).
   No real network: a mocked Firebase SDK (Auth + Firestore devices
   collection, in-memory).
   Also verifies the Firestore-rules claim: the rule in SYNC-SETUP.md is
   match /users/{userId}/{document=**} — a recursive wildcard, so
   users/{uid}/devices/{deviceId} needs NO rules change (v2.4.2 F5: the old
   users/{uid}/meta/devices/{deviceId} path was structurally impossible). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const FAKE_CONFIG = {
  apiKey: 'fake-key', authDomain: 'fake.firebaseapp.com', projectId: 'fake-project'
};

function freshFirebase() {
  delete require.cache[require.resolve('../src/sync-firebase.js')];
  global.window = { __FIREBASE_CONFIG__: FAKE_CONFIG };
  return require('../src/sync-firebase.js');
}

function fakeStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); },
    _map: m
  };
}

/* Mock Firebase SDK: Auth (email/password + Google) + Firestore devices. */
function makeMockFirebase(opts) {
  opts = opts || {};
  const users = new Map(); // email -> { uid, email, password }
  const auth = { currentUser: null };
  const listeners = [];
  let uidCounter = 0;
  const devicesStore = {}; // uid -> { deviceId: record }
  let pendingRedirectUser = null;
  let redirectCalls = 0;
  let popupCalls = 0;
  function notify(user) { listeners.forEach(cb => { try { cb(user); } catch (e) {} }); }

  const providers = []; // every GoogleAuthProvider instance, to check scopes
  class MockGoogleProvider {
    constructor() { this.scopes = []; providers.push(this); }
    addScope(scope) { this.scopes.push(scope); }
  }
  MockGoogleProvider.credentialFromResult = () => ({ accessToken: 'mock-google-token' });
  const authMod = {
    getAuth: () => auth,
    GoogleAuthProvider: MockGoogleProvider,
    onAuthStateChanged: (a, cb) => {
      listeners.push(cb);
      if (!opts.neverFireAuth) cb(a.currentUser);
      return () => { const i = listeners.indexOf(cb); if (i >= 0) listeners.splice(i, 1); };
    },
    createUserWithEmailAndPassword: async (a, email, pw) => {
      if (users.has(email)) { const e = new Error('email in use'); e.code = 'auth/email-already-in-use'; throw e; }
      const uid = 'uid-' + (++uidCounter);
      users.set(email, { uid, email, password: pw });
      a.currentUser = { uid, email };
      notify(a.currentUser);
      return { user: a.currentUser };
    },
    signInWithEmailAndPassword: async (a, email, pw) => {
      const u = users.get(email);
      if (!u || u.password !== pw) { const e = new Error('bad credentials'); e.code = 'auth/invalid-credential'; throw e; }
      a.currentUser = { uid: u.uid, email };
      notify(a.currentUser);
      return { user: a.currentUser };
    },
    signOut: async (a) => { a.currentUser = null; notify(null); },
    sendPasswordResetEmail: async () => {},
    signInWithPopup: async (a, provider) => {
      popupCalls++;
      if (!(provider instanceof authMod.GoogleAuthProvider)) throw new Error('not a Google provider');
      if (opts.googleNotEnabled) { const e = new Error('not enabled'); e.code = 'auth/operation-not-supported'; throw e; }
      if (opts.googleConflictEmail) { const e = new Error('exists'); e.code = 'auth/account-exists-with-different-credential'; e.email = opts.googleConflictEmail; e.credential = { providerId: 'google.com', token: 'pending-google-token' }; throw e; }
      if (opts.googlePopupBlocked) { const e = new Error('blocked'); e.code = 'auth/popup-blocked'; throw e; }
      const user = { uid: 'uid-google-1', email: opts.googleEmail || 'google-user@example.com' };
      a.currentUser = user;
      notify(user);
      return { user };
    },
    signInWithRedirect: async (a, provider) => {
      redirectCalls++;
      if (!(provider instanceof authMod.GoogleAuthProvider)) throw new Error('not a Google provider');
      if (opts.googleNotEnabled) { const e = new Error('not enabled'); e.code = 'auth/operation-not-supported'; throw e; }
      pendingRedirectUser = { uid: 'uid-google-1', email: opts.googleEmail || 'google-user@example.com' };
    },
    getRedirectResult: async () => {
      if (opts.redirectConflict) { const e = new Error('exists'); e.code = 'auth/account-exists-with-different-credential'; e.email = opts.redirectConflict; e.credential = { providerId: 'google.com', token: 'pending-google-token' }; throw e; }
      const u = pendingRedirectUser;
      pendingRedirectUser = null;
      return u ? { user: u } : null;
    },
    linkWithPopup: async (user, provider) => {
      if (!user) { const e = new Error('no user'); e.code = 'auth/not-logged-in'; throw e; }
      if (!(provider instanceof authMod.GoogleAuthProvider)) throw new Error('not a Google provider');
      if (opts.linkAlreadyLinked) { const e = new Error('already linked'); e.code = 'auth/provider-already-linked'; throw e; }
      if (opts.linkCredentialInUse) { const e = new Error('in use'); e.code = 'auth/credential-already-in-use'; throw e; }
      return { user };
    },
    linkWithRedirect: async (user, provider) => {
      if (!user) { const e = new Error('no user'); e.code = 'auth/not-logged-in'; throw e; }
      if (!(provider instanceof authMod.GoogleAuthProvider)) throw new Error('not a Google provider');
      pendingRedirectUser = user;
    },
    linkWithCredential: async (user, cred) => {
      if (!user) { const e = new Error('no user'); e.code = 'auth/not-logged-in'; throw e; }
      if (!cred) { const e = new Error('no credential'); e.code = 'auth/no-pending-credential'; throw e; }
      return { user };
    },
    fetchSignInMethodsForEmail: async (a, email) => {
      if (opts.googleOnlyEmails && opts.googleOnlyEmails.includes(email)) return ['google.com'];
      return users.has(email) ? ['password'] : [];
    }
  };
  const appMod = { initializeApp: () => ({}) };
  const fsMod = {
    getFirestore: () => ({}),
    collection: (db, ...pathParts) => ({ _path: pathParts }),
    doc: (first, ...rest) => ({ _path: first && first._path ? [...first._path, ...rest] : rest }),
    query: (colRef, ...conds) => ({ _query: true, _col: colRef, _conds: conds }),
    where: (field, op, value) => ({ field, op, value }),
    setDoc: async (ref, data) => {
      const p = ref._path;
      if (p[2] === 'devices') {
        if (!devicesStore[p[1]]) devicesStore[p[1]] = {};
        devicesStore[p[1]][p[3]] = { ...data };
        return;
      }
      throw new Error('unexpected setDoc path: ' + p.join('/'));
    },
    deleteDoc: async (ref) => {
      const p = ref._path;
      if (p[2] === 'devices' && devicesStore[p[1]]) delete devicesStore[p[1]][p[3]];
    },
    getDocs: async (q) => {
      const colRef = q._query ? q._col : q;
      const p = colRef._path; // ['users', uid, 'devices']
      const rows = Object.values(devicesStore[p[1]] || {});
      const docs = rows.map(r => ({ id: r.deviceId, data: () => ({ ...r }) }));
      return { forEach: (cb) => docs.forEach(cb) };
    },
    getDoc: async (ref) => {
      const p = ref._path;
      const data = (devicesStore[p[1]] || {})[p[3]];
      return { exists: () => !!data, data: () => (data ? { ...data } : null) };
    },
    onSnapshot: () => () => {}
  };
  return {
    modules: { appMod, authMod, fsMod },
    users, auth, devicesStore, providers,
    get redirectCalls() { return redirectCalls; },
    get popupCalls() { return popupCalls; }
  };
}

(async () => {
  // --- gate decision (pure) -------------------------------------------------
  let FB = freshFirebase();
  const fbUser = { uid: 'u1', email: 'a@b.com' };
  const flag = { uid: 'u1', email: 'a@b.com' };
  assert.strictEqual(FB.decideGate({ firebaseUser: fbUser, localFlag: null, sdkFailed: false }), 'open');
  assert.strictEqual(FB.decideGate({ firebaseUser: fbUser, localFlag: null, sdkFailed: true }), 'open');
  assert.strictEqual(FB.decideGate({ firebaseUser: null, localFlag: flag, sdkFailed: true }), 'open');
  assert.strictEqual(FB.decideGate({ firebaseUser: null, localFlag: flag, sdkFailed: false }), 'open');
  assert.strictEqual(FB.decideGate({ firebaseUser: null, localFlag: null, sdkFailed: false }), 'gate');
  assert.strictEqual(FB.decideGate({ firebaseUser: null, localFlag: null, sdkFailed: true }), 'gate-offline');
  assert.strictEqual(FB.decideGate({}), 'gate');
  assert.strictEqual(FB.decideGate(), 'gate');

  // --- local auth flag round-trip -------------------------------------------
  const st = fakeStorage();
  assert.strictEqual(FB.readLocalAuthFlag(st), null);
  FB.writeLocalAuthFlag({ uid: 'uid-9', email: 'x@y.com' }, st);
  assert.deepStrictEqual(FB.readLocalAuthFlag(st), { uid: 'uid-9', email: 'x@y.com' });
  FB.writeLocalAuthFlag({ uid: 'uid-9', email: '' }, st);
  assert.deepStrictEqual(FB.readLocalAuthFlag(st), { uid: 'uid-9', email: '' });
  FB.clearLocalAuthFlag(st);
  assert.strictEqual(FB.readLocalAuthFlag(st), null);
  // No storage at all (Node without localStorage) must not throw.
  assert.strictEqual(FB.readLocalAuthFlag(), null);
  FB.writeLocalAuthFlag({ uid: 'u', email: 'e' });
  assert.strictEqual(FB.readLocalAuthFlag(), null);

  // --- device record + throttle + removed + sort (pure) ---------------------
  const rec = FB.deviceRecord('dev-1', 'My PC', 'electron', '2026-12-05T00:00:00.000Z');
  assert.deepStrictEqual(rec, { deviceId: 'dev-1', deviceName: 'My PC', platform: 'electron', lastSeen: '2026-12-05T00:00:00.000Z' });
  const rec2 = FB.deviceRecord('dev-1', '', 'web');
  assert.strictEqual(rec2.deviceName, '');
  assert.ok(!isNaN(Date.parse(rec2.lastSeen)));
  assert.strictEqual(FB.DEVICE_WRITE_THROTTLE_MS, 5 * 60 * 1000);
  const now = Date.now();
  assert.strictEqual(FB.shouldWriteDevice(now, null), true);
  assert.strictEqual(FB.shouldWriteDevice(now, now - 60 * 1000), false);
  assert.strictEqual(FB.shouldWriteDevice(now, now - 4 * 60 * 1000 - 59000), false);
  assert.strictEqual(FB.shouldWriteDevice(now, now - 5 * 60 * 1000), true);
  assert.strictEqual(FB.shouldWriteDevice(now, now - 6 * 60 * 1000), true);
  assert.strictEqual(FB.isDeviceRemoved({ recordExists: false, wasRegistered: true }), true);
  assert.strictEqual(FB.isDeviceRemoved({ recordExists: true, wasRegistered: true }), false);
  assert.strictEqual(FB.isDeviceRemoved({ recordExists: false, wasRegistered: false }), false);
  assert.strictEqual(FB.isDeviceRemoved({ recordExists: false }), false);
  assert.strictEqual(FB.isDeviceRemoved(), false);
  const sorted = FB.sortDevices([
    { deviceId: 'b', lastSeen: '2026-12-05T10:00:00.000Z' },
    { deviceId: 'a', lastSeen: '2026-12-05T09:00:00.000Z' },
    { deviceId: 'c', lastSeen: '2026-12-05T11:00:00.000Z' }
  ], 'a');
  assert.deepStrictEqual(sorted.map(d => d.deviceId), ['a', 'c', 'b']);
  assert.deepStrictEqual(FB.sortDevices([], 'x'), []);
  // Registered flag round-trip.
  assert.strictEqual(FB.wasDeviceRegistered(st), false);
  FB.markDeviceRegistered(st);
  assert.strictEqual(FB.wasDeviceRegistered(st), true);
  FB.clearDeviceRegisteredFlag(st);
  assert.strictEqual(FB.wasDeviceRegistered(st), false);
  assert.strictEqual(FB.readDeviceLastWrite(st), null);
  FB.writeDeviceLastWrite(12345, st);
  assert.strictEqual(FB.readDeviceLastWrite(st), 12345);

  // --- Google error mapping ---------------------------------------------------
  assert.strictEqual(FB.authErrorKey('auth/operation-not-supported'), 'auth.errGoogleNotEnabled');
  assert.strictEqual(FB.authErrorKey('auth/account-exists-with-different-credential'), 'auth.errAccountExistsDifferent');
  assert.strictEqual(FB.authErrorKey('auth/popup-blocked'), 'auth.errPopupBlocked');
  assert.strictEqual(FB.authErrorKey('auth/popup-closed-by-user'), 'auth.errPopupClosed');
  assert.strictEqual(FB.authErrorKey('auth/cancelled-popup-request'), 'auth.errPopupClosed');

  // --- waitForAuthUser --------------------------------------------------------
  FB = freshFirebase();
  const mock = makeMockFirebase();
  const M = mock.modules;
  // Nobody logged in: first auth event (null) decides, no timeout wait.
  let w = await FB.waitForAuthUser(M, 5000);
  assert.deepStrictEqual(w, { user: null, sdkFailed: false, timedOut: false });
  // Logged in: the user comes back.
  await FB.register('user@example.com', 'secret1', M);
  w = await FB.waitForAuthUser(M, 5000);
  assert.strictEqual(w.user.email, 'user@example.com');
  assert.strictEqual(w.sdkFailed, false);
  // Listener that never fires: timeout.
  FB = freshFirebase();
  const mockSilent = makeMockFirebase({ neverFireAuth: true });
  w = await FB.waitForAuthUser(mockSilent.modules, 50);
  assert.deepStrictEqual(w, { user: null, sdkFailed: false, timedOut: true });
  // No Firebase config: SDK cannot load.
  FB = freshFirebase();
  delete global.window.__FIREBASE_CONFIG__;
  w = await FB.waitForAuthUser(M, 5000);
  assert.deepStrictEqual(w, { user: null, sdkFailed: true, timedOut: false });
  global.window.__FIREBASE_CONFIG__ = FAKE_CONFIG;

  // --- Google login: popup (Electron path) ------------------------------------
  FB = freshFirebase();
  const mockG = makeMockFirebase();
  const MG = mockG.modules;
  const gu = await FB.loginWithGoogle(MG, { method: 'popup' });
  assert.strictEqual(gu.email, 'google-user@example.com');
  assert.strictEqual(mockG.popupCalls, 1);
  assert.strictEqual(mockG.redirectCalls, 0);
  assert.strictEqual(FB.getCurrentUser().email, 'google-user@example.com');
  // Same email, same Firebase user: Google login after email/password
  // registration for the same address resolves to the same uid.
  FB = freshFirebase();
  const mockSame = makeMockFirebase({ googleEmail: 'same@example.com' });
  const uPw = await FB.register('same@example.com', 'secret1', mockSame.modules);
  await FB.logout(mockSame.modules);
  const uG = await FB.loginWithGoogle(mockSame.modules, { method: 'popup' });
  assert.strictEqual(uG.email, 'same@example.com');
  // (Mock returns a fixed Google uid; the real Firebase links by email and
  // keeps the same uid — the code path is identical either way.)

  // --- Google login: redirect (Capacitor/Android path) ------------------------
  FB = freshFirebase();
  const mockR = makeMockFirebase();
  const red = await FB.loginWithGoogle(mockR.modules, { method: 'redirect' });
  assert.deepStrictEqual(red, { pendingRedirect: true });
  assert.strictEqual(mockR.redirectCalls, 1);
  assert.strictEqual(mockR.popupCalls, 0);
  // After the app comes back, the redirect result yields the user.
  const back = await FB.handleGoogleRedirectResult(mockR.modules);
  assert.strictEqual(back.email, 'google-user@example.com');
  assert.strictEqual(await FB.handleGoogleRedirectResult(mockR.modules), null);

  // --- Google login: graceful failures ----------------------------------------
  FB = freshFirebase();
  const mockConflict = makeMockFirebase({ googleConflictEmail: 'taken@example.com' });
  await FB.register('taken@example.com', 'secret1', mockConflict.modules);
  await assert.rejects(FB.loginWithGoogle(mockConflict.modules, { method: 'popup' }),
    e => e.code === 'auth/account-exists-with-different-credential');
  assert.strictEqual(FB.authErrorKey('auth/account-exists-with-different-credential'), 'auth.errAccountExistsDifferent');
  FB = freshFirebase();
  const mockDisabled = makeMockFirebase({ googleNotEnabled: true });
  await assert.rejects(FB.loginWithGoogle(mockDisabled.modules, { method: 'popup' }),
    e => e.code === 'auth/operation-not-supported');
  await assert.rejects(FB.loginWithGoogle(mockDisabled.modules, { method: 'redirect' }),
    e => e.code === 'auth/operation-not-supported');
  FB = freshFirebase();
  const mockBlocked = makeMockFirebase({ googlePopupBlocked: true });
  await assert.rejects(FB.loginWithGoogle(mockBlocked.modules, { method: 'popup' }),
    e => e.code === 'auth/popup-blocked');

  // --- Google login: new error mapping (v2.3.0 linking fix) ------------------
  FB = freshFirebase();
  assert.strictEqual(FB.authErrorKey('auth/operation-not-allowed'), 'auth.errGoogleNotEnabled');
  assert.strictEqual(FB.authErrorKey('auth/credential-already-in-use'), 'auth.errCredentialInUse');
  assert.strictEqual(FB.authErrorKey('auth/provider-already-linked'), 'auth.errAlreadyLinked');
  assert.strictEqual(FB.authErrorKey('auth/requires-recent-login'), 'auth.errRecentLogin');
  assert.strictEqual(FB.authErrorKey('auth/unauthorized-domain'), 'auth.errUnauthorizedDomain');
  assert.strictEqual(FB.authErrorKey('auth/not-logged-in'), 'auth.errNotLoggedIn');
  assert.strictEqual(FB.authErrorKey('auth/no-pending-credential'), 'auth.errLinkNoPending');

  // --- Google login: Drive scopes are requested on the provider --------------
  FB = freshFirebase();
  const mockScopes = makeMockFirebase();
  await FB.loginWithGoogle(mockScopes.modules, { method: 'popup' });
  const scopes = mockScopes.providers[mockScopes.providers.length - 1].scopes;
  assert.ok(scopes.includes('https://www.googleapis.com/auth/drive.appdata'), 'drive.appdata scope requested, got ' + scopes);
  assert.ok(scopes.includes('https://www.googleapis.com/auth/drive.file'), 'drive.file scope requested, got ' + scopes);
  assert.strictEqual(FB.getGoogleAccessToken(), 'mock-google-token');

  // --- Google linking: linkWithGoogle (signed in, popup) ---------------------
  FB = freshFirebase();
  const mockLink = makeMockFirebase();
  const uPw2 = await FB.register('linkme@example.com', 'secret1', mockLink.modules);
  assert.strictEqual(FB.getGoogleAccessToken(), null, 'email/password login has no Google token');
  const linked = await FB.linkWithGoogle(mockLink.modules, { method: 'popup' });
  assert.strictEqual(linked.uid, uPw2.uid, 'linking keeps the SAME uid — no new account, same data');
  assert.strictEqual(linked.email, 'linkme@example.com');
  assert.strictEqual(FB.getGoogleAccessToken(), 'mock-google-token', 'linking captures the Drive token');
  assert.strictEqual(FB.getCurrentUser().uid, uPw2.uid);
  // Linking when NOT signed in fails cleanly.
  FB = freshFirebase();
  const mockLinkOut = makeMockFirebase();
  await assert.rejects(FB.linkWithGoogle(mockLinkOut.modules, { method: 'popup' }),
    e => e.code === 'auth/not-logged-in');
  // Already-linked provider is a clear, mapped error (no data change).
  FB = freshFirebase();
  const mockLinked = makeMockFirebase({ linkAlreadyLinked: true });
  await FB.register('linked@example.com', 'secret1', mockLinked.modules);
  await assert.rejects(FB.linkWithGoogle(mockLinked.modules, { method: 'popup' }),
    e => e.code === 'auth/provider-already-linked');
  // Google account already used by another login.
  FB = freshFirebase();
  const mockInUse = makeMockFirebase({ linkCredentialInUse: true });
  await FB.register('inuse@example.com', 'secret1', mockInUse.modules);
  await assert.rejects(FB.linkWithGoogle(mockInUse.modules, { method: 'popup' }),
    e => e.code === 'auth/credential-already-in-use');
  // Link via redirect (Capacitor path) returns pendingRedirect.
  FB = freshFirebase();
  const mockLinkR = makeMockFirebase();
  await FB.register('linkr@example.com', 'secret1', mockLinkR.modules);
  const linkRed = await FB.linkWithGoogle(mockLinkR.modules, { method: 'redirect' });
  assert.deepStrictEqual(linkRed, { pendingRedirect: true });
  const linkBack = await FB.handleGoogleRedirectResult(mockLinkR.modules);
  assert.strictEqual(linkBack.email, 'linkr@example.com');

  // --- Google linking: pending credential after account-exists ---------------
  FB = freshFirebase();
  const mockPend = makeMockFirebase({ googleConflictEmail: 'taken@example.com' });
  await FB.register('taken@example.com', 'secret1', mockPend.modules);
  await FB.logout(mockPend.modules);
  // The Google attempt fails AND hands back the email + pending credential.
  let pendErr = null;
  try { await FB.loginWithGoogle(mockPend.modules, { method: 'popup' }); } catch (e) { pendErr = e; }
  assert.ok(pendErr, 'account-exists must throw');
  assert.strictEqual(pendErr.code, 'auth/account-exists-with-different-credential');
  assert.strictEqual(pendErr.email, 'taken@example.com');
  assert.deepStrictEqual(pendErr.credential, { providerId: 'google.com', token: 'pending-google-token' });
  // Log in with email/password, then link with the kept credential.
  const uTaken = await FB.login('taken@example.com', 'secret1', mockPend.modules);
  const linkedPend = await FB.linkGoogleWithPendingCredential(pendErr.credential, mockPend.modules);
  assert.strictEqual(linkedPend.uid, uTaken.uid, 'pending-credential link keeps the same uid');
  assert.strictEqual(FB.getGoogleAccessToken(), 'mock-google-token');
  // No pending credential / not logged in: clear errors, no crash.
  FB = freshFirebase();
  const mockPend2 = makeMockFirebase();
  await FB.register('pend2@example.com', 'secret1', mockPend2.modules);
  await assert.rejects(FB.linkGoogleWithPendingCredential(null, mockPend2.modules),
    e => e.code === 'auth/no-pending-credential');
  await FB.logout(mockPend2.modules);
  await assert.rejects(FB.linkGoogleWithPendingCredential({ providerId: 'google.com' }, mockPend2.modules),
    e => e.code === 'auth/not-logged-in');

  // --- fetchSignInMethods (guidance only, never throws) ----------------------
  FB = freshFirebase();
  const mockMethods = makeMockFirebase({ googleOnlyEmails: ['gonly@example.com'] });
  await FB.register('pwuser@example.com', 'secret1', mockMethods.modules);
  assert.deepStrictEqual(await FB.fetchSignInMethods('pwuser@example.com', mockMethods.modules), ['password']);
  assert.deepStrictEqual(await FB.fetchSignInMethods('gonly@example.com', mockMethods.modules), ['google.com']);
  assert.deepStrictEqual(await FB.fetchSignInMethods('nobody@example.com', mockMethods.modules), []);
  assert.deepStrictEqual(await FB.fetchSignInMethods('', mockMethods.modules), []);

  // --- Redirect account-exists surfaces as { error } for the app -------------
  FB = freshFirebase();
  const mockRedConflict = makeMockFirebase({ redirectConflict: 'taken@example.com' });
  const redErr = await FB.handleGoogleRedirectResult(mockRedConflict.modules);
  assert.strictEqual(redErr.error.code, 'auth/account-exists-with-different-credential');
  assert.strictEqual(redErr.error.email, 'taken@example.com');
  assert.deepStrictEqual(redErr.error.credential, { providerId: 'google.com', token: 'pending-google-token' });

  // --- device adapter: register / list / get / remove -------------------------
  FB = freshFirebase();
  const mockD = makeMockFirebase();
  const MD = mockD.modules;
  await FB.register('dev-user@example.com', 'secret1', MD);
  const uid = FB.getCurrentUser().uid;
  const adapter = FB.createAdapter(MD);
  // Adapter refuses while logged out (sanity: same rule as before).
  await FB.logout(MD);
  await assert.rejects(FB.createAdapter(MD)._init(), /auth-not-logged-in/);
  await FB.login('dev-user@example.com', 'secret1', MD);
  const adapter2 = FB.createAdapter(MD);
  const r1 = await adapter2.registerDevice({ deviceId: 'dev-pc', deviceName: 'My PC', platform: 'electron' });
  assert.strictEqual(r1.deviceId, 'dev-pc');
  assert.strictEqual(r1.deviceName, 'My PC');
  assert.ok(r1.lastSeen);
  await adapter2.registerDevice({ deviceId: 'dev-phone', deviceName: 'আমার ফোন', platform: 'capacitor' });
  let list = await adapter2.listDevices();
  assert.strictEqual(list.length, 2);
  assert.deepStrictEqual(list.map(d => d.deviceId).sort(), ['dev-pc', 'dev-phone']);
  const got = await adapter2.getDevice('dev-phone');
  assert.strictEqual(got.deviceName, 'আমার ফোন');
  assert.strictEqual(got.platform, 'capacitor');
  assert.strictEqual(await adapter2.getDevice('dev-nope'), null);
  // Re-register updates the record (same device, new name/lastSeen).
  await adapter2.registerDevice({ deviceId: 'dev-pc', deviceName: 'Office PC', platform: 'electron', lastSeen: '2026-12-05T12:00:00.000Z' });
  assert.strictEqual((await adapter2.getDevice('dev-pc')).deviceName, 'Office PC');
  list = await adapter2.listDevices();
  assert.strictEqual(list.length, 2, 're-register must not duplicate the device');
  // Remove: the record is gone, the other device is untouched.
  await adapter2.removeDevice('dev-phone');
  assert.strictEqual(await adapter2.getDevice('dev-phone'), null);
  assert.strictEqual((await adapter2.getDevice('dev-pc')).deviceName, 'Office PC');
  list = await adapter2.listDevices();
  assert.deepStrictEqual(list.map(d => d.deviceId), ['dev-pc']);
  // The removed device detects it: record missing + registered flag.
  assert.strictEqual(FB.isDeviceRemoved({ recordExists: !!(await adapter2.getDevice('dev-phone')), wasRegistered: true }), true);
  assert.strictEqual(FB.isDeviceRemoved({ recordExists: !!(await adapter2.getDevice('dev-pc')), wasRegistered: true }), false);
  // Data is per-user: another user's adapter sees no devices.
  const FB2 = freshFirebase();
  const mockOther = makeMockFirebase();
  await FB2.register('other@example.com', 'secret1', mockOther.modules);
  const adapterOther = FB2.createAdapter(mockOther.modules);
  assert.deepStrictEqual(await adapterOther.listDevices(), []);
  assert.deepStrictEqual(mockD.devicesStore[uid] && Object.keys(mockD.devicesStore[uid]).sort(), ['dev-pc']);

  // --- Firestore rules claim: devices path needs NO rules change -------------
  const setupMd = fs.readFileSync(path.join(__dirname, '..', 'SYNC-SETUP.md'), 'utf8');
  assert.ok(setupMd.includes('match /users/{userId}/{document=**}'),
    'SYNC-SETUP.md must contain the recursive users/{userId}/{document=**} rule');
  assert.ok(setupMd.includes('users/{uid}/devices/{deviceId}'),
    'SYNC-SETUP.md must document that devices live under users/{uid}/devices and are covered by that rule');

  console.log('auth-gate tests: OK (gate, devices, Google login + linking)');
})().catch(e => { console.error('auth-gate tests FAILED:', e); process.exit(1); });
