'use strict';
/* Campaign Management Software by Digi Bhai — Firebase Auth + Firestore অ্যাডাপ্টার (v2.1.0)
   sync.js-এর ইন্টারফেস বাস্তবায়ন করে: { isConfigured, push, pull, pushSettings, subscribe }
   - শুধুমাত্র src/firebase-config.js ফাইল থাকলেই লোড হয় (window.__FIREBASE_CONFIG__ থাকে)।
   - কনফিগ না থাকলে এই অ্যাডাপ্টার নিজে থেকেই "cloud-off" জানায় — অ্যাপ চলতে থাকে।
   - Firebase v10 modular SDK, CDN (gstatic) থেকে dynamic import — কোনো বান্ডলার লাগে না।
   - PRIMARY সিঙ্ক (v2.1.0): Email + Password Auth। ব্যবহারকারী একবার রেজিস্টার করে,
     তারপর PC ও ফোনে একই অ্যাকাউন্টে লগইন করে — ডেটা users/{uid}/-এর নিচে আলাদা থাকে,
     Firestore security rules শুধু নিজের uid-তেই পড়া/লেখা দেয় (SYNC-SETUP.md দেখুন)।
   - লোকাল-ফার্স্ট: অ্যাপের নিজের স্টোরই সবসময় অফলাইন কপি; Firestore শুধু ক্লাউড কপি।
   - পাসওয়ার্ড ভুলে গেলে Firebase নিজেই রিসেট ইমেইল পাঠায় (sendPasswordResetEmail)।
   - কোনো আসল কী এখানে নেই; সেটআপের জন্য SYNC-SETUP.md দেখুন।
   - ডাটা মডেল: একটাই ডকুমেন্ট-পার-রেকর্ড —
       users/{uid}/customers/{id}, .../tx/{id}, .../fund/{id}, .../meta/settings */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FirebaseSync = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SDK_VERSION = '10.12.2';
  const BASE = 'https://www.gstatic.com/firebasejs/' + SDK_VERSION + '/';

  function isConfigured() {
    return !!(typeof window !== 'undefined' && window.__FIREBASE_CONFIG__ && window.__FIREBASE_CONFIG__.apiKey);
  }

  /* --- শুদ্ধ সহায়ক ফাংশন (ইউনিট-টেস্ট করা যায়, Firebase লাগে না) --- */

  // ইমেইল + পাসওয়ার্ড যাচাই। ঠিক থাকলে null, না হলে সমস্যার i18n key।
  function validateCredentials(email, password) {
    const em = String(email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return 'auth.errInvalidEmail';
    if (String(password || '').length < 6) return 'auth.errWeakPassword';
    return null;
  }

  // Firebase Auth-এর error code → i18n key (app.js t(key) দিয়ে দেখায়)।
  function authErrorKey(code) {
    switch (String(code || '')) {
      case 'auth/invalid-email': return 'auth.errInvalidEmail';
      case 'auth/weak-password': return 'auth.errWeakPassword';
      case 'auth/email-already-in-use': return 'auth.errEmailInUse';
      case 'auth/invalid-credential':
      case 'auth/wrong-password': return 'auth.errInvalidCredential';
      case 'auth/user-not-found': return 'auth.errUserNotFound';
      case 'auth/too-many-requests': return 'auth.errTooMany';
      case 'auth/network-request-failed': return 'auth.errNetwork';
      default: return 'auth.errUnknown';
    }
  }

  function createAdapter(modules) {
    let ready = null;
    let db = null, auth = null, uid = null;
    let fns = null, authMod = null;

    async function init() {
      if (ready) return ready;
      ready = (async () => {
        if (!isConfigured()) throw new Error('firebase-not-configured');
        let appMod, fsMod, aMod;
        if (modules) {
          appMod = modules.appMod; aMod = modules.authMod; fsMod = modules.fsMod;
        } else {
          appMod = await import(BASE + 'firebase-app.js');
          aMod = await import(BASE + 'firebase-auth.js');
          fsMod = await import(BASE + 'firebase-firestore.js');
        }
        fns = { ...fsMod };
        authMod = aMod;
        const app = appMod.initializeApp(window.__FIREBASE_CONFIG__);
        auth = aMod.getAuth(app);
        db = fsMod.getFirestore(app);
        // v2.1.0: anonymous লগইন আর নেই — লগইন করা ব্যবহারকারী লাগবে।
        if (!auth.currentUser) throw new Error('auth-not-logged-in');
        uid = auth.currentUser.uid;
        return true;
      })().catch(e => { ready = null; throw e; });
      return ready;
    }

    function col(type) {
      return fns.collection(db, 'users', uid, type);
    }

    async function push(changes, tombstones) {
      await init();
      for (const c of (changes || [])) {
        const rec = { ...c.record, _syncedAt: new Date().toISOString() };
        await fns.setDoc(fns.doc(col(c.type), String(c.record.id)), rec, { merge: true });
      }
      for (const t of (tombstones || [])) {
        await fns.deleteDoc(fns.doc(col(t.type), String(t.id)));
      }
      if ((tombstones || []).length) {
        // মুছে ফেলার চিহ্ন (tombstone) ক্লাউডেও লেখা হয়, যাতে অন্য ডিভাইসেও
        // রেকর্ডটি মুছে যায়। আগের tombstone-এর সঙ্গে মিলিয়ে (union) লেখা হয়,
        // যাতে অন্য ডিভাইসের মুছে ফেলার তথ্য হারিয়ে না যায়।
        const ref = fns.doc(db, 'users', uid, 'meta', 'tombstones');
        const seen = new Map();
        const prev = await fns.getDoc(ref);
        if (prev.exists() && Array.isArray(prev.data().tombstones)) {
          for (const t of prev.data().tombstones) seen.set(t.type + ':' + t.id, t);
        }
        for (const t of tombstones) {
          const k = t.type + ':' + t.id;
          if (!seen.has(k) || (t.deletedAt || '') > (seen.get(k).deletedAt || '')) seen.set(k, t);
        }
        await fns.setDoc(ref, { tombstones: Array.from(seen.values()), _updatedAt: new Date().toISOString() });
      }
    }

    async function pull(since) {
      await init();
      const out = { customers: [], tx: [], fund: [], settings: null, syncMeta: { tombstones: [] } };
      for (const type of ['customers', 'tx', 'fund']) {
        let q = col(type);
        // '>=' (not '>'): updatedAt মিলিসেকেন্ড রেজোলিউশনের — একই মিলিসেকেন্ডে
        // তৈরি রেকর্ড '>' দিলে পরের pull-এ বাদ পড়ে যেত। mergeDb idempotent,
        // তাই একই রেকর্ড দুবার এলেও ক্ষতি নেই।
        if (since) q = fns.query(q, fns.where('updatedAt', '>=', since));
        const snap = await fns.getDocs(q);
        snap.forEach(d => out[type].push({ id: d.id, ...d.data() }));
      }
      const settingsSnap = await fns.getDoc(fns.doc(db, 'users', uid, 'meta', 'settings'));
      if (settingsSnap.exists()) out.settings = settingsSnap.data();
      const tombSnap = await fns.getDoc(fns.doc(db, 'users', uid, 'meta', 'tombstones'));
      if (tombSnap.exists() && Array.isArray(tombSnap.data().tombstones)) {
        out.syncMeta.tombstones = tombSnap.data().tombstones;
      }
      return out;
    }

    async function pushSettings(settings) {
      await init();
      await fns.setDoc(
        fns.doc(db, 'users', uid, 'meta', 'settings'),
        { ...settings, _updatedAt: new Date().toISOString() },
        { merge: true }
      );
    }

    /* রিয়েলটাইম লিসেনার: অন্য ডিভাইসে পরিবর্তন হলে onChange ডাকা হয়।
       নেটওয়ার্ক/কনফিগ সমস্যা হলে চুপচাপ বন্ধ থাকে — অ্যাপ ভাঙে না। */
    async function subscribe(onChange) {
      try {
        await init();
        const unsubs = [];
        for (const type of ['customers', 'tx', 'fund']) {
          unsubs.push(fns.onSnapshot(col(type), snap => {
            const rows = [];
            snap.docChanges().forEach(ch => {
              if (ch.type === 'removed') rows.push({ type, id: ch.doc.id, deleted: true });
              else rows.push({ type, record: { id: ch.doc.id, ...ch.doc.data() } });
            });
            if (rows.length) onChange(rows);
          }));
        }
        return () => unsubs.forEach(u => { try { u(); } catch (e) { /* ignore */ } });
      } catch (e) { return () => {}; }
    }

    return { isConfigured, push, pull, pushSettings, subscribe, _init: init };
  }

  /* --- Auth: শুধু Email + Password (Google sign-in নেই) --- */

  // বর্তমানে লগইন করা ব্যবহারকারী (SDK লোড না হলে null)। authMod ক্যাশ করা হয়।
  let _auth = null, _authMod = null, _authReady = null;
  function ensureAuth(modules) {
    if (_authReady) return _authReady;
    if (!isConfigured()) return Promise.reject(new Error('firebase-not-configured'));
    _authReady = (async () => {
      const aMod = modules ? modules.authMod : await import(BASE + 'firebase-auth.js');
      const appMod = modules ? modules.appMod : await import(BASE + 'firebase-app.js');
      const app = appMod.initializeApp(window.__FIREBASE_CONFIG__);
      _authMod = aMod;
      _auth = aMod.getAuth(app);
      return _auth;
    })().catch(e => { _authReady = null; throw e; });
    return _authReady;
  }

  function getCurrentUser() {
    if (!_auth || !_auth.currentUser) return null;
    return { uid: _auth.currentUser.uid, email: _auth.currentUser.email || '' };
  }

  // লগইন/লগআউটের পরিবর্তন শুনুন। cb-তে {uid, email} বা null আসে।
  function onAuthChanged(cb, modules) {
    return ensureAuth(modules).then(a => _authMod.onAuthStateChanged(a, user => {
      cb(user ? { uid: user.uid, email: user.email || '' } : null);
    }));
  }

  // নতুন অ্যাকাউন্ট খুলুন। সফল হলে {uid, email}। ভুল হলে Firebase error (.code সহ)।
  function register(email, password, modules) {
    const bad = validateCredentials(email, password);
    if (bad) return Promise.reject(Object.assign(new Error(bad), { code: 'auth/validation' }));
    return ensureAuth(modules).then(a =>
      _authMod.createUserWithEmailAndPassword(a, String(email).trim(), String(password))
    ).then(cred => ({ uid: cred.user.uid, email: cred.user.email || '' }));
  }

  // আগের অ্যাকাউন্টে লগইন করুন। সফল হলে {uid, email}।
  function login(email, password, modules) {
    const bad = validateCredentials(email, password);
    if (bad) return Promise.reject(Object.assign(new Error(bad), { code: 'auth/validation' }));
    return ensureAuth(modules).then(a =>
      _authMod.signInWithEmailAndPassword(a, String(email).trim(), String(password))
    ).then(cred => ({ uid: cred.user.uid, email: cred.user.email || '' }));
  }

  // এই ডিভাইস থেকে লগআউট (ডেটা ডিভাইসেই থাকে)।
  function logout(modules) {
    return ensureAuth(modules).then(a => _authMod.signOut(a));
  }

  // পাসওয়ার্ড ভুলে গেলে: Firebase নিজেই রিসেট ইমেইল পাঠায় — নিজের সার্ভার লাগে না।
  function sendPasswordReset(email, modules) {
    const em = String(email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
      return Promise.reject(Object.assign(new Error('auth.errInvalidEmail'), { code: 'auth/invalid-email' }));
    }
    return ensureAuth(modules).then(a => _authMod.sendPasswordResetEmail(a, em));
  }

  return {
    SDK_VERSION, isConfigured, createAdapter,
    validateCredentials, authErrorKey, getCurrentUser, onAuthChanged,
    register, login, logout, sendPasswordReset
  };
});
