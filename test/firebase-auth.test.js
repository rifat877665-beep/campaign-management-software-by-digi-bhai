'use strict';
/* Campaign Management Software by Digi Bhai — Firebase Auth + Firestore tests (v2.1.0)
   No real network: a mocked Firebase SDK (Auth + Firestore, in-memory).
   Covers: credential validation, error-code mapping, register/login/logout,
   password reset, adapter init without config / without login, push/pull in
   both directions (two-device simulation via Sync.syncNow), settings
   round-trip, realtime subscribe. */
const assert = require('assert');
const Sync = require('../src/sync.js');

const FAKE_CONFIG = {
  apiKey: 'fake-key', authDomain: 'fake.firebaseapp.com', projectId: 'fake-project'
};

function freshFirebase() {
  delete require.cache[require.resolve('../src/sync-firebase.js')];
  global.window = { __FIREBASE_CONFIG__: FAKE_CONFIG };
  return require('../src/sync-firebase.js');
}

/* Mock Firebase SDK: one shared Auth + Firestore, like the real backend. */
function makeMockFirebase() {
  const users = new Map(); // email -> { uid, email, password }
  const resetEmails = [];
  const auth = { currentUser: null };
  const listeners = [];
  let uidCounter = 0;
  const store = {}; // uid -> { customers: {}, tx: {}, fund: {}, dollarPurchases: {}, profit: {} }
  const settingsStore = {}; // uid -> settings doc
  const tombstonesStore = {}; // uid -> tombstones doc
  const subs = {}; // 'uid/type' -> [cb]
  const calls = { setDoc: 0, deleteDoc: 0 };

  function ensureUid(uid) {
    if (!store[uid]) store[uid] = { customers: {}, tx: {}, fund: {}, fundCredit: {}, dollarPurchases: {}, profit: {}, deposits: {}, expenseEvents: {}, expenseAllocations: {}, unmatchedExpenses: {}, auditEvents: {} }; /* Phase 2 append-only collections */
    return store[uid];
  }
  function notify(user) { listeners.forEach(cb => { try { cb(user); } catch (e) {} }); }

  const authMod = {
    getAuth: () => auth,
    onAuthStateChanged: (a, cb) => { listeners.push(cb); cb(a.currentUser); return () => {}; },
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
    sendPasswordResetEmail: async (a, email) => {
      if (!users.has(email)) { const e = new Error('not found'); e.code = 'auth/user-not-found'; throw e; }
      resetEmails.push(email);
    }
  };
  const appMod = { initializeApp: () => ({}) };
  const fsMod = {
    getFirestore: () => ({}),
    collection: (db, ...path) => ({ _path: path }),
    // Real Firestore accepts doc(db, 'users', uid, type, id) AND doc(collectionRef, id).
    doc: (first, ...rest) => ({ _path: first && first._path ? [...first._path, ...rest] : rest }),
    query: (colRef, ...conds) => ({ _query: true, _col: colRef, _conds: conds }),
    where: (field, op, value) => ({ field, op, value }),
    setDoc: async (ref, data) => {
      calls.setDoc++;
      const p = ref._path;
      if (p[2] === 'meta') {
        if (p[3] === 'settings') { settingsStore[p[1]] = data; return; }
        if (p[3] === 'tombstones') { tombstonesStore[p[1]] = data; return; }
      }
      const bucket = ensureUid(p[1]);
      bucket[p[2]][p[3]] = { ...data };
    },
    deleteDoc: async (ref) => {
      calls.deleteDoc++;
      const p = ref._path;
      const bucket = ensureUid(p[1]);
      delete bucket[p[2]][p[3]];
    },
    getDocs: async (q) => {
      const colRef = q._query ? q._col : q;
      const p = colRef._path; // ['users', uid, type]
      const bucket = ensureUid(p[1]);
      let rows = Object.values(bucket[p[2]]);
      if (q._query) {
        for (const c of (q._conds || [])) {
          if (c.field === 'updatedAt') {
            rows = rows.filter(r => c.op === '>='
              ? (r.updatedAt || '') >= c.value
              : (r.updatedAt || '') > c.value);
          }
        }
      }
      const docs = rows.map(r => ({ id: r.id, data: () => ({ ...r }) }));
      return { forEach: (cb) => docs.forEach(cb) };
    },
    getDoc: async (ref) => {
      const p = ref._path;
      const data = p[3] === 'tombstones' ? tombstonesStore[p[1]] : settingsStore[p[1]];
      return { exists: () => !!data, data: () => (data ? { ...data } : null) };
    },
    onSnapshot: (colRef, cb) => {
      const p = colRef._path;
      const key = p[1] + '/' + p[2];
      if (!subs[key]) subs[key] = [];
      subs[key].push(cb);
      return () => { subs[key] = subs[key].filter(f => f !== cb); };
    }
  };
  // Simulate a remote write arriving over the realtime listener.
  function fireRemote(uid, type, changes) {
    const key = uid + '/' + type;
    (subs[key] || []).forEach(cb => cb({
      docChanges: () => changes.map(ch => ({
        type: ch.type,
        doc: { id: ch.id, data: () => ({ ...ch.data }) }
      }))
    }));
  }
  return {
    modules: { appMod, authMod, fsMod },
    users, resetEmails, auth, store, settingsStore, calls, fireRemote
  };
}

function emptyDb(deviceId) {
  return {
    customers: [], tx: [], fund: [],
    settings: { baseRate: 136, marginPct: 20, _updatedAt: new Date().toISOString() },
    syncMeta: { deviceId, outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null }
  };
}

(async () => {
  // --- pure helpers ---------------------------------------------------------
  let FB = freshFirebase();
  assert.strictEqual(FB.validateCredentials('a@b.com', 'secret1'), null);
  assert.strictEqual(FB.validateCredentials('not-an-email', 'secret1'), 'auth.errInvalidEmail');
  assert.strictEqual(FB.validateCredentials('a@b.com', 'short'), 'auth.errWeakPassword');
  assert.strictEqual(FB.validateCredentials('', ''), 'auth.errInvalidEmail');
  assert.strictEqual(FB.authErrorKey('auth/email-already-in-use'), 'auth.errEmailInUse');
  assert.strictEqual(FB.authErrorKey('auth/invalid-credential'), 'auth.errInvalidCredential');
  assert.strictEqual(FB.authErrorKey('auth/wrong-password'), 'auth.errInvalidCredential');
  assert.strictEqual(FB.authErrorKey('auth/user-not-found'), 'auth.errUserNotFound');
  assert.strictEqual(FB.authErrorKey('auth/too-many-requests'), 'auth.errTooMany');
  assert.strictEqual(FB.authErrorKey('auth/network-request-failed'), 'auth.errNetwork');
  assert.strictEqual(FB.authErrorKey('auth/weak-password'), 'auth.errWeakPassword');
  assert.strictEqual(FB.authErrorKey('auth/invalid-email'), 'auth.errInvalidEmail');
  assert.strictEqual(FB.authErrorKey('auth/something-new'), 'auth.errUnknown');
  assert.strictEqual(FB.authErrorKey(''), 'auth.errUnknown');
  // v2.4.0 — PC popup from a file:// page: the SDK reports the environment
  // as unsupported (mapped, so the user sees the cause, not a generic toast).
  assert.strictEqual(FB.authErrorKey('auth/operation-not-supported-in-this-environment'), 'auth.errOpNotSupportedEnv');

  // --- isConfigured / init without config -----------------------------------
  delete global.window.__FIREBASE_CONFIG__;
  assert.strictEqual(FB.isConfigured(), false);
  await assert.rejects(FB.createAdapter()._init(), /firebase-not-configured/);
  await assert.rejects(FB.register('a@b.com', 'secret1'), /firebase-not-configured/);
  global.window.__FIREBASE_CONFIG__ = FAKE_CONFIG;
  assert.strictEqual(FB.isConfigured(), true);

  // --- auth flows with the mocked SDK ---------------------------------------
  FB = freshFirebase();
  const mock = makeMockFirebase();
  const M = mock.modules;

  // Adapter refuses to init while nobody is logged in.
  await assert.rejects(FB.createAdapter(M)._init(), /auth-not-logged-in/);

  // Register validates before touching Firebase.
  await assert.rejects(FB.register('bad-email', 'secret1', M), e => e.code === 'auth/validation');
  await assert.rejects(FB.register('a@b.com', '123', M), e => e.code === 'auth/validation');

  const u1 = await FB.register('user@example.com', 'secret1', M);
  assert.strictEqual(u1.email, 'user@example.com');
  assert.ok(u1.uid.startsWith('uid-'));
  assert.deepStrictEqual(FB.getCurrentUser(), u1);

  // Second registration with the same email fails.
  await assert.rejects(FB.register('user@example.com', 'otherpass', M),
    e => e.code === 'auth/email-already-in-use');
  assert.strictEqual(FB.authErrorKey('auth/email-already-in-use'), 'auth.errEmailInUse');

  // Logout, then login with the wrong password, then the right one.
  await FB.logout(M);
  assert.strictEqual(FB.getCurrentUser(), null);
  await assert.rejects(FB.login('user@example.com', 'wrongpass', M),
    e => e.code === 'auth/invalid-credential');
  const u2 = await FB.login('user@example.com', 'secret1', M);
  assert.strictEqual(u2.uid, u1.uid);

  // onAuthChanged reports the current user, then logout.
  let seen = 'unset';
  const unsub = await FB.onAuthChanged(user => { seen = user; }, M);
  assert.strictEqual(seen.email, 'user@example.com');
  await FB.logout(M);
  assert.strictEqual(seen, null);
  unsub();

  // Password reset: unknown email fails, known email sends.
  await assert.rejects(FB.sendPasswordReset('nobody@example.com', M),
    e => e.code === 'auth/user-not-found');
  await assert.rejects(FB.sendPasswordReset('bad-email', M), e => e.code === 'auth/invalid-email');
  await FB.sendPasswordReset('user@example.com', M);
  assert.deepStrictEqual(mock.resetEmails, ['user@example.com']);

  // --- two-device sync through the mocked Firestore -------------------------
  await FB.login('user@example.com', 'secret1', M);
  const uid = FB.getCurrentUser().uid;

  const dbA = emptyDb('PC');
  const dbB = emptyDb('Phone');
  const adapterA = FB.createAdapter(M);
  const adapterB = FB.createAdapter(M);

  // Device A adds a customer and syncs it up.
  dbA.customers.push({ id: 'c1', name: 'Rahim', phone: '01700000001', updatedAt: new Date().toISOString() });
  Sync.markChanged(dbA, 'customers', 'c1');
  const rA = await Sync.syncNow(dbA, adapterA);
  assert.strictEqual(rA.ok, true);
  assert.strictEqual(mock.store[uid].customers.c1.name, 'Rahim');

  // Device B pulls and sees A's customer.
  const rB = await Sync.syncNow(dbB, adapterB);
  assert.strictEqual(rB.ok, true);
  assert.strictEqual(dbB.customers.length, 1);
  assert.strictEqual(dbB.customers[0].name, 'Rahim');

  // Device B adds a transaction; device A pulls and sees it.
  dbB.tx.push({ id: 't1', customerId: 'c1', paid: 5000, updatedAt: new Date().toISOString() });
  Sync.markChanged(dbB, 'tx', 't1');
  await Sync.syncNow(dbB, adapterB);
  await Sync.syncNow(dbA, adapterA);
  assert.strictEqual(dbA.tx.length, 1);
  assert.strictEqual(dbA.tx[0].paid, 5000);

  // Settings round-trip.
  dbA.settings.baseRate = 140;
  await adapterA.pushSettings(dbA.settings);
  const pulled = await adapterB.pull(null);
  assert.strictEqual(pulled.settings.baseRate, 140);

  // Tombstone: A deletes the customer; B's next sync removes it.
  dbA.customers = [];
  Sync.markDeleted(dbA, 'customers', 'c1');
  await Sync.syncNow(dbA, adapterA);
  assert.strictEqual(mock.store[uid].customers.c1, undefined);
  await Sync.syncNow(dbB, adapterB);
  assert.strictEqual(dbB.customers.length, 0);

  // Realtime subscribe: a remote change arrives and onChange is called.
  const received = [];
  const stop = await adapterB.subscribe(rows => received.push(...rows));
  mock.fireRemote(uid, 'customers', [
    { type: 'added', id: 'c2', data: { id: 'c2', name: 'Karim', updatedAt: new Date().toISOString() } }
  ]);
  assert.strictEqual(received.length, 1);
  assert.strictEqual(received[0].record.name, 'Karim');
  stop();

  // A different user cannot see this user's data (per-user isolation).
  const FB2 = freshFirebase();
  const mock2 = makeMockFirebase();
  const uOther = await FB2.register('other@example.com', 'secret1', mock2.modules);
  const adapterOther = FB2.createAdapter(mock2.modules);
  const dbOther = emptyDb('OtherPC');
  await Sync.syncNow(dbOther, adapterOther);
  assert.strictEqual(dbOther.customers.length, 0);
  // The other user's Firestore is a different store — nothing leaked across.
  // (The mock creates the empty bucket on read; it must contain no records.)
  assert.deepStrictEqual(mock2.store[uOther.uid], { customers: {}, tx: {}, fund: {}, fundCredit: {}, dollarPurchases: {}, profit: {}, deposits: {}, expenseEvents: {}, expenseAllocations: {}, unmatchedExpenses: {}, auditEvents: {} });

  console.log('firebase-auth tests: OK');
})().catch(e => { console.error('firebase-auth tests FAILED:', e); process.exit(1); });
