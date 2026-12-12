'use strict';
/* Campaign Management Software by Digi Bhai — Firebase Auth + Firestore অ্যাডাপ্টার (v2.1.0)
   sync.js-এর ইন্টারফেস বাস্তবায়ন করে: { isConfigured, push, pull, pushSettings, subscribe }
   - শুধুমাত্র src/firebase-config.js ফাইল থাকলেই লোড হয় (window.__FIREBASE_CONFIG__ থাকে)।
   - কনফিগ না থাকলে এই অ্যাডাপ্টার নিজে থেকেই "cloud-off" জানায় — অ্যাপ চলতে থাকে।
   - Firebase v10 modular SDK, CDN (gstatic) থেকে dynamic import — কোনো বান্ডলার লাগে না।
   - PRIMARY সিঙ্ক (v2.1.0): Email + Password Auth। ব্যবহারকারী একবার রেজিস্টার করে,
     তারপর PC ও ফোনে একই অ্যাকাউন্টে লগইন করে — ডেটা users/{uid}/-এর নিচে আলাদা থাকে,
     Firestore security rules শুধু নিজের uid-তেই পড়া/লেখা দেয় (SYNC-SETUP.md দেখুন)।
   - v2.2.0 Phase C: Google লগইনও আছে (loginWithGoogle — Electron-এ popup,
     Capacitor/Android-এ redirect); লগইন গেটের শুদ্ধ নিয়ম (decideGate) ও
     ডিভাইস রেকর্ড (users/{uid}/devices/{deviceId}) এখানেই থাকে।
   - v2.2.0 Phase E: Google লগইনে `drive.appdata` স্কোপও চাওয়া হয় —
     Drive ব্যাকআপ শুধু লুকানো appDataFolder-এ যায়, পুরো Drive কখনো নয়।
     OAuth access token মেমরিতেই থাকে (getGoogleAccessToken) — কখনো
     localStorage/ডিস্কে নয়; ~১ ঘণ্টা পর মেয়াদ শেষ হলে Firebase SDK
     সেটা refresh করে না — তখন ব্যবহারকারীকে আবার Google দিয়ে
     সাইন-ইন করতে হয় (drive-updater.js দেখুন)।
   - লোকাল-ফার্স্ট: অ্যাপের নিজের স্টোরই সবসময় অফলাইন কপি; Firestore শুধু ক্লাউড কপি।
   - পাসওয়ার্ড ভুলে গেলে Firebase নিজেই রিসেট ইমেইল পাঠায় (sendPasswordResetEmail)।
   - কোনো আসল কী এখানে নেই; সেটআপের জন্য SYNC-SETUP.md দেখুন।
   - ডাটা মডেল: একটাই ডকুমেন্ট-পার-রেকর্ড —
       users/{uid}/customers/{id}, .../tx/{id}, .../fund/{id}, .../meta/settings */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sync.js'));
  else root.FirebaseSync = factory(root.Sync);
})(typeof self !== 'undefined' ? self : this, function (Sync) {
  'use strict';

  const SDK_VERSION = '10.12.2';
  const BASE = 'https://www.gstatic.com/firebasejs/' + SDK_VERSION + '/';

  /* Phase 2 (Spec §2.2/§2.3): synced collections = legacy five + five
     append-only. Numbering authority lives ONLY in meta/numbering
     (counters + schemaVersion) with one document per reservation
     (numberReservations/{requestId}) and per retired code
     (retiredNumbers/{code}); settings counters are projections and
     are never read here for allocation. */
  const APPEND_ONLY_COLLECTIONS = ['deposits', 'expenseEvents', 'expenseAllocations', 'unmatchedExpenses', 'auditEvents'];
  const SYNC_COLLECTIONS = ['customers', 'tx', 'fund', 'fundCredit', 'dollarPurchases', 'deposits', 'expenseEvents', 'expenseAllocations', 'unmatchedExpenses', 'auditEvents'];
  function isAppendOnlyCollection(type) { return APPEND_ONLY_COLLECTIONS.includes(type); }
  function formatCustCode(n) { const v = Math.floor(+n || 0); return v > 0 ? 'CUST-' + String(v).padStart(3, '0') : 'CUST-pending'; }
  function formatCampNumber(n) { const v = Math.floor(+n || 0); return v > 0 ? 'CAMP-' + String(v).padStart(4, '0') : 'CAMP-pending'; }
  function codeForKind(kind, n) { return kind === 'customer' ? formatCustCode(n) : formatCampNumber(n); }
  function codedError(code, message, extra) {
    const e = new Error(message || code); e.code = code;
    if (extra) Object.assign(e, extra);
    return e;
  }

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
      // v2.2.0 Phase C — Google লগইন।
      case 'auth/operation-not-supported':
      case 'auth/operation-not-allowed': return 'auth.errGoogleNotEnabled';
      case 'auth/account-exists-with-different-credential': return 'auth.errAccountExistsDifferent';
      case 'auth/popup-blocked': return 'auth.errPopupBlocked';
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request': return 'auth.errPopupClosed';
      // v2.3.0 (Google লগইন ঠিক করা) — লিঙ্কিং ও ডোমেইন এরর।
      case 'auth/credential-already-in-use': return 'auth.errCredentialInUse';
      case 'auth/provider-already-linked': return 'auth.errAlreadyLinked';
      case 'auth/requires-recent-login': return 'auth.errRecentLogin';
      case 'auth/unauthorized-domain': return 'auth.errUnauthorizedDomain';
      case 'auth/not-logged-in': return 'auth.errNotLoggedIn';
      case 'auth/no-pending-credential': return 'auth.errLinkNoPending';
      // v2.4.0 — পপ-আপ/রিডাইরেক্ট এই পরিবেশে সমর্থিত নয় (SDK বলে
      // location.protocol http/https/chrome-extension হতে হবে — file://
      // থেকে এই এরর আসে; v2.4.0 থেকে PC localhost-এ চলে, তাই আর
      // আসার কথা নয়, তবে এলে আসল কারণসহ বার্তা দেখানো হয়)।
      case 'auth/operation-not-supported-in-this-environment': return 'auth.errOpNotSupportedEnv';
      // v2.3.3 (A) — native Google login.
      case 'auth/native-unavailable': return 'auth.errNativeUnavailable';
      // v2.3.4 — নেটিভ সাইন-ইন/টোকেন এরর (normalizeNativeGoogleError বসায়)।
      case 'auth/native-signin-failed': return 'auth.errNativeSigninFailed';
      case 'auth/native-token-failed': return 'auth.errNativeTokenFailed';
      case 'auth/native-no-token': return 'auth.errNativeSigninFailed';
      default: return 'auth.errUnknown';
    }
  }

  // v2.3.4 — নেটিভ Google এররের আসল কোড বের করা (শুদ্ধ, Firebase লাগে না)।
  // Capacitor bridge যাচাই (node_modules/@capacitor/android/.../native-bridge.js
  // fromNative + PluginCall.java reject): Java-র call.reject(message, code)
  // JS-এ CapacitorException হয়ে আসে — .message-এ message, .code-এ code
  // (string)। ApiException-এর পথে code = "10"/"7"/"8"/"12500"/"12501";
  // access-token পথের reject-এ code থাকে না (reject(msg, Exception) —
  // code null), শুধু message-এ "while retrieving access token" থাকে।
  // নেটিভ এরর হলে { key, nativeCode, hintKey } ফেরে — app.js সেটা দিয়ে
  // "বার্তা [কোড] + ইঙ্গিত" দেখায়। নেটিভ এরর না হলে null ফেরে, তখন
  // app.js আগের মতো authErrorKey পথেই যায় (Firebase এরর অপরিবর্তিত)।
  const NATIVE_SIGNIN_HINTS = { '10': 'auth.nativeHint10', '7': 'auth.nativeHint7', '8': 'auth.nativeHint8', '12500': 'auth.nativeHint12500', '12501': 'auth.nativeHint12501' };
  function describeNativeGoogleError(e) {
    if (e == null) return null;
    if (typeof e === 'string') {
      if (/while retrieving access token/i.test(e)) return { key: 'auth.errNativeTokenFailed', nativeCode: '', hintKey: 'auth.nativeHintToken' };
      return null;
    }
    if (typeof e !== 'object') return null;
    const msg = String(e.message || '');
    const code = String(e.code || '');
    const nativeCode = String(e.nativeCode || '');
    // Drive access-token পথ — Java-র reject-এ code থাকে না, message-ই চিহ্ন।
    if (code === 'auth/native-token-failed' || code === 'drive-consent-required' ||
        /while retrieving access token/i.test(msg) || /drive-consent-required/i.test(msg)) {
      return { key: 'auth.errNativeTokenFailed', nativeCode: nativeCode, hintKey: 'auth.nativeHintToken' };
    }
    // বাতিল — অ্যাকাউন্ট পিকার বন্ধ করা (12501)।
    if (code === 'auth/popup-closed-by-user' || /cancel/i.test(msg)) {
      return { key: 'auth.errPopupClosed', nativeCode: nativeCode || (code === '12501' ? '12501' : ''), hintKey: 'auth.nativeHint12501' };
    }
    // ApiException — code ফিল্ডে সংখ্যা ("10")।
    const num = nativeCode || (/^\d+$/.test(code) ? code : '');
    if (code === 'auth/native-signin-failed' || num) {
      return { key: 'auth.errNativeSigninFailed', nativeCode: num, hintKey: NATIVE_SIGNIN_HINTS[num] || null };
    }
    return null;
  }
  // নেটিভ প্লাগইন (initialize/signIn) থেকে আসা এররকে চিহ্নিত করুন:
  // আসল বার্তা/কোড nativeMessage/nativeCode-এ রেখে e.code-কে উপরের
  // কোডগুলোর একটায় বসানো হয় — app.js তখন আসল কোডটা দেখাতে পারে।
  // Firebase-এর এরর (signInWithCredential-এর) এখানে আসে না — সেগুলো
  // যেমন আছে তেমনই ওপরে যায়।
  function normalizeNativeGoogleError(e) {
    const err = (e && typeof e === 'object') ? e : new Error(String(e == null ? '' : e));
    const msg = String(err.message || '');
    const codeField = String(err.code || '');
    const numeric = /^\d+$/.test(codeField) ? codeField : '';
    if (msg && !err.nativeMessage) err.nativeMessage = msg;
    if (/cancel/i.test(msg) || codeField === '12501') {
      err.code = 'auth/popup-closed-by-user';
      if (numeric) err.nativeCode = numeric;
      return err;
    }
    if (/while retrieving access token/i.test(msg) || codeField === 'drive-consent-required') {
      err.code = 'auth/native-token-failed';
      if (numeric) err.nativeCode = numeric;
      else if (codeField === 'drive-consent-required') err.nativeCode = 'drive-consent-required';
      return err;
    }
    if (numeric || codeField === 'auth/native-signin-failed') {
      err.code = 'auth/native-signin-failed';
      if (numeric) err.nativeCode = numeric;
      return err;
    }
    // initialize() বা অন্য নেটিভ ব্যর্থতা — code অজানা হলেও এটা নেটিভ
    // সাইন-ইন পথের এরর, যাতে আসল বার্তাটা দেখানো যায়।
    err.code = 'auth/native-signin-failed';
    return err;
  }

  /* --- লগইন গেট + ডিভাইস: শুদ্ধ সহায়ক ফাংশন (v2.2.0 Phase C) ---
     এগুলো Firebase লাগে না — ইউনিট-টেস্ট করা যায়।
     গেটের নিয়ম (app.js-এও মন্তব্যে লেখা আছে):
     - লাইভ Firebase ব্যবহারকারী থাকলে → অ্যাপ খোলে।
     - না থাকলে, আগে সফল লগইনের লোকাল ফ্ল্যাগ (localStorage
       `cmsdb_auth_uid`) থাকলে → অফলাইনেও অ্যাপ খোলে।
     - দুটোই না থাকলে → গেট দেখায়; Firebase SDK-ই লোড না হলে (নেট নেই)
       গেটের সঙ্গে অফলাইন নোটিশ দেখায়।
     - Firebase কনফিগ না থাকলে (dev বিল্ড) গেট প্রযোজ্য নয় — অ্যাপ
       আগের মতো লোকাল-অ্যাপ হিসেবে চলে (app.js-এ সিদ্ধান্ত)। */
  const AUTH_FLAG_KEY = 'cmsdb_auth_uid';
  const AUTH_FLAG_EMAIL_KEY = 'cmsdb_auth_email';
  const DEVICE_REGISTERED_KEY = 'cmsdb_device_registered';
  const DEVICE_LAST_WRITE_KEY = 'cmsdb_device_last_write';
  const DEVICE_WRITE_THROTTLE_MS = 5 * 60 * 1000; // সিঙ্কের সময় লেখা: ৫ মিনিটে সর্বোচ্চ ১ বার

  function defaultStorage() {
    try { return (typeof localStorage !== 'undefined') ? localStorage : null; } catch (e) { return null; }
  }
  function storageGet(storage, key) {
    try { const st = storage || defaultStorage(); return st ? st.getItem(key) : null; } catch (e) { return null; }
  }
  function storageSet(storage, key, value) {
    try { const st = storage || defaultStorage(); if (st) st.setItem(key, value); } catch (e) { /* ignore */ }
  }
  function storageRemove(storage, key) {
    try { const st = storage || defaultStorage(); if (st) st.removeItem(key); } catch (e) { /* ignore */ }
  }

  function readLocalAuthFlag(storage) {
    const uid = storageGet(storage, AUTH_FLAG_KEY);
    if (!uid) return null;
    return { uid, email: storageGet(storage, AUTH_FLAG_EMAIL_KEY) || '' };
  }
  function writeLocalAuthFlag(user, storage) {
    if (!user || !user.uid) return;
    storageSet(storage, AUTH_FLAG_KEY, String(user.uid));
    storageSet(storage, AUTH_FLAG_EMAIL_KEY, String(user.email || ''));
  }
  function clearLocalAuthFlag(storage) {
    storageRemove(storage, AUTH_FLAG_KEY);
    storageRemove(storage, AUTH_FLAG_EMAIL_KEY);
  }

  // এই ডিভাইসের রেকর্ড অন্তত একবার Firestore-এ লেখা হয়েছে কি না —
  // removed-চেকের গার্ড: লেখার আগেই রেকর্ড না পেয়ে নিজেকে সাইন-আউট
  // করা যাবে না (লগইনের ঠিক পরেই রেকর্ড তৈরি হয়)।
  function wasDeviceRegistered(storage) { return storageGet(storage, DEVICE_REGISTERED_KEY) === '1'; }
  function markDeviceRegistered(storage) { storageSet(storage, DEVICE_REGISTERED_KEY, '1'); }
  function clearDeviceRegisteredFlag(storage) { storageRemove(storage, DEVICE_REGISTERED_KEY); }
  function readDeviceLastWrite(storage) {
    const v = storageGet(storage, DEVICE_LAST_WRITE_KEY);
    const n = v == null ? NaN : Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function writeDeviceLastWrite(ms, storage) { storageSet(storage, DEVICE_LAST_WRITE_KEY, String(ms)); }

  function decideGate(opts) {
    const o = opts || {};
    if (o.firebaseUser) return 'open';
    if (o.localFlag) return 'open';
    if (o.sdkFailed) return 'gate-offline';
    return 'gate';
  }


  /* v2.8.7 URGENT: Firestore rejects ANY undefined field value
     (setDoc "Unsupported field value: undefined" — user screenshot
     12 Dec: settings.deviceName undefined after merge, pending 23,
     whole sync stuck). Every Firestore write payload passes through
     sanitizeForFirestore: undefined object fields are OMITTED (merge
     keeps the cloud value — no data loss), undefined array items
     become null (Firestore arrays cannot hold undefined either).
     Non-plain objects (deleteField() sentinel, Date, etc.) pass
     through untouched so field deletions still propagate. */
  function isPlainObject(v) {
    if (!v || typeof v !== 'object') return false;
    const proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  }
  function sanitizeForFirestore(value) {
    if (value === undefined) return undefined;
    if (Array.isArray(value)) return value.map(v => v === undefined ? null : sanitizeForFirestore(v));
    if (isPlainObject(value)) {
      if (value.__deleteField === true && Object.keys(value).length === 1) return value;
      const out = {};
      for (const k of Object.keys(value)) {
        if (value[k] === undefined) continue;
        out[k] = sanitizeForFirestore(value[k]);
      }
      return out;
    }
    return value;
  }

  function deviceRecord(deviceId, deviceName, platform, lastSeen) {
    return {
      deviceId: String(deviceId || ''),
      deviceName: String(deviceName || ''),
      platform: String(platform || ''),
      lastSeen: lastSeen || new Date().toISOString()
    };
  }

  // সিঙ্কের সময় ডিভাইস-রেকর্ড লেখা: শেষ লেখার ৫ মিনিট না পেরোলে নয়।
  function shouldWriteDevice(nowMs, lastWriteMs) {
    if (lastWriteMs == null) return true;
    return (Number(nowMs) - Number(lastWriteMs)) >= DEVICE_WRITE_THROTTLE_MS;
  }

  // removed-সিদ্ধান্ত: রেকর্ড নেই + আগে রেজিস্টার করা ছিল → সরানো হয়েছে।
  // রেকর্ড পড়তে ব্যর্থ হলে (নেট এরর) এই ফাংশন ডাকা হয় না — app.js-এ
  // read-এর catch-এ false ফেরে, অর্থাৎ এররে কখনো সাইন-আউট নয়।
  function isDeviceRemoved(opts) {
    const o = opts || {};
    return !!o.wasRegistered && !o.recordExists;
  }

  function sortDevices(devices, ownDeviceId) {
    return (devices || []).slice().sort((a, b) => {
      if (a.deviceId === ownDeviceId) return -1;
      if (b.deviceId === ownDeviceId) return 1;
      return String(b.lastSeen || '').localeCompare(String(a.lastSeen || ''));
    });
  }

  function isCapacitorEnv() {
    return typeof window !== 'undefined' && !!window.Capacitor;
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
      const changeList = changes || [];
      const tombList = tombstones || [];
      /* Phase 2 preflight — BEFORE init or any write, so a refused
         batch never partially pushes: tombstones and field deletions
         aimed at append-only history are refused loud (D3). */
      for (const t of tombList) {
        if (isAppendOnlyCollection(t.type)) {
          throw codedError('append-only-delete-refused',
            'append-only-delete-refused: ' + t.type + '/' + t.id + ' can never be tombstone-deleted',
            { type: t.type, id: t.id });
        }
      }
      for (const c of changeList) {
        if (isAppendOnlyCollection(c.type) && Array.isArray(c.deletedFields) && c.deletedFields.length) {
          throw codedError('append-only-field-delete-refused',
            'append-only-field-delete-refused: ' + c.type + '/' + (c.record && c.record.id),
            { type: c.type, id: c.record && c.record.id });
        }
      }
      await init();
      /* Phase 2 append-only pre-read, v2.8.1 per-record isolation:
         if the cloud already holds the same id with genuinely
         different money content, pushing would silently overwrite
         history — that ONE record is refused and reported in
         `conflicts` (it stays in the caller's outbox for review);
         every other record in the batch still pushes. One bad
         record must never block the rest (the v2.8.0 whole-batch
         throw stuck the outbox at 32 pending forever).
         The same deterministic record executed on both devices
         (same id + idempotencyKey + payloadHash, or content-equal
         ignoring createdAt/at/actor — Sync.appendOnlyMergeDecision
         'same') is skipped as skippedSame: the cloud already holds
         it, the caller clears it from the outbox, nothing throws.
         The allowed status transitions (unmatched resolution,
         deposit supersession) push normally; a stale pending/active
         copy never overwrites a resolved/superseded cloud copy — it
         is skipped and reported, and the next pull brings the newer
         state down. A pre-read failure isolates that record into
         `failed` (never write blind over append-only history). */
      const skippedStale = [];
      const skippedSame = [];
      const conflicts = [];
      const failed = [];
      const skipKeys = new Set();
      const mergedRecords = new Map();
      for (const c of changeList) {
        if (!isAppendOnlyCollection(c.type)) continue;
        let existing;
        try {
          const ref = fns.doc(col(c.type), String(c.record.id));
          const snap = await fns.getDoc(ref);
          if (!snap.exists()) continue;
          existing = { id: String(c.record.id), ...snap.data() };
        } catch (e) {
          failed.push({ type: c.type, id: String(c.record.id), error: String((e && e.message) || e || 'pre-read-failed') });
          skipKeys.add(c.type + ':' + c.record.id);
          continue;
        }
        const decision = (Sync && typeof Sync.appendOnlyMergeDecision === 'function')
          ? Sync.appendOnlyMergeDecision(c.type, existing, c.record)
          : null;
        if (!decision) continue; // no Sync module: merge layer still guards on pull
        if (decision.action === 'conflict') {
          conflicts.push({
            type: c.type, id: String(c.record.id),
            error: 'append-only-push-conflict: ' + c.type + '/' + c.record.id +
              ' already exists in the cloud with different content; this record was not pushed and stays pending for review',
            existing, incoming: { ...c.record }
          });
          skipKeys.add(c.type + ':' + c.record.id);
        } else if (decision.action === 'same') {
          skippedSame.push({ type: c.type, id: String(c.record.id) });
          skipKeys.add(c.type + ':' + c.record.id);
        } else if (decision.action === 'transition' && decision.kept === 'local') {
          /* decision local = existing cloud copy is the progressed one */
          skippedStale.push({ type: c.type, id: String(c.record.id) });
          skipKeys.add(c.type + ':' + c.record.id);
        } else if (decision.action === 'transition') {
          mergedRecords.set(c.type + ':' + c.record.id, decision.record);
        }
      }
      /* v2.7.3 — ফিল্ড মুছে ফেলা আসলেই ক্লাউডে পৌঁছাতে হবে: সাধারণ
         `delete rec.field` {merge:true} push-এ কখনো পৌঁছায় না —
         লেখা ডকুমেন্টে ফিল্ডটি নেই বলে merge আগের মানই রেখে দেয়
         (carriedIn বাগ, 10 Dec 2026: repair-এর delete ফিরে এসে
         ডলার দুইবার গুনেছে)। চেঞ্জে deletedFields থাকলে (Sync.
         markChanged-এর ৪র্থ আর্গুমেন্ট) সেসব ফিল্ডে deleteField()
         সেন্টিনেল লেখা হয় — merge সেটা প্রয়োগ করে, ফিল্ডটি মুছে
         যায়। SDK-তে deleteField না থাকলে (পুরনো মক) মুছে ফেলা
         সম্ভব নয় — তখন জোরে সতর্ক করা হয়, ভান করা হয় না।
         ফেরত: { pushed, fieldDeletions, skippedStale, skippedSame,
         conflicts, failed } (v2.8.1: per-record isolation — a failed
         write lands in `failed` and stays pending; the rest push). */
      const fieldDeletions = [];
      let pushed = 0;
      for (const c of changeList) {
        if (skipKeys.has(c.type + ':' + c.record.id)) continue;
        const base = mergedRecords.get(c.type + ':' + c.record.id) || c.record;
        const rec = { ...base, _syncedAt: new Date().toISOString() };
        const del = (Array.isArray(c.deletedFields) ? c.deletedFields : []).filter(f => typeof f === 'string' && f);
        if (del.length) {
          if (fns && typeof fns.deleteField === 'function') {
            for (const f of del) rec[f] = fns.deleteField();
            fieldDeletions.push({ type: c.type, id: String(c.record.id), fields: del.slice() });
          } else {
            console.warn('[sync] deleteField() unavailable — field deletion will NOT propagate:', c.type, c.record.id, del);
          }
        }
        try {
          await fns.setDoc(fns.doc(col(c.type), String(c.record.id)), sanitizeForFirestore(rec), { merge: true });
          pushed++;
        } catch (e) {
          failed.push({ type: c.type, id: String(c.record.id), error: String((e && e.message) || e || 'push-failed') });
        }
      }
      const doneTombstones = [];
      for (const t of tombList) {
        try {
          await fns.deleteDoc(fns.doc(col(t.type), String(t.id)));
          doneTombstones.push(t);
        } catch (e) {
          failed.push({ type: t.type, id: String(t.id), error: String((e && e.message) || e || 'delete-failed') });
        }
      }
      if (doneTombstones.length) {
        // মুছে ফেলার চিহ্ন (tombstone) ক্লাউডেও লেখা হয়, যাতে অন্য ডিভাইসেও
        // রেকর্ডটি মুছে যায়। আগের tombstone-এর সঙ্গে মিলিয়ে (union) লেখা হয়,
        // যাতে অন্য ডিভাইসের মুছে ফেলার তথ্য হারিয়ে না যায়।
        const ref = fns.doc(db, 'users', uid, 'meta', 'tombstones');
        const seen = new Map();
        const prev = await fns.getDoc(ref);
        if (prev.exists() && Array.isArray(prev.data().tombstones)) {
          for (const t of prev.data().tombstones) seen.set(t.type + ':' + t.id, t);
        }
        for (const t of doneTombstones) {
          const k = t.type + ':' + t.id;
          if (!seen.has(k) || (t.deletedAt || '') > (seen.get(k).deletedAt || '')) seen.set(k, t);
        }
        await fns.setDoc(ref, sanitizeForFirestore({ tombstones: Array.from(seen.values()), _updatedAt: new Date().toISOString() }));
      }
      return { pushed, fieldDeletions, skippedStale, skippedSame, conflicts, failed };
    }

    async function pull(since) {
      await init();
      /* v2.5.5 — 'profit' কালেকশন আর টানা হয় না: Additional Profit
         এখন Completed অর্ডার থেকে live derived হয়; Firestore-এ পড়ে
         থাকা পুরনো v2.5.4 profit সারি আর ফিরে আসে না।
         Phase 2: the five append-only collections pull the same way
         (every record carries updatedAt, so the incremental query
         sees them); mergeDb unions them and surfaces conflicts. */
      const out = { settings: null, syncMeta: { tombstones: [] } };
      for (const type of SYNC_COLLECTIONS) out[type] = [];
      for (const type of SYNC_COLLECTIONS) {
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

    /* Settings (incl. numbering display projections) go to
       meta/settings only — this never writes meta/numbering, so a
       stale projection can never become allocation authority. */
    async function pushSettings(settings) {
      await init();
      await fns.setDoc(
        fns.doc(db, 'users', uid, 'meta', 'settings'),
        sanitizeForFirestore({ deviceName: '', ...(settings || {}), deviceName: (settings && settings.deviceName) || '', _updatedAt: new Date().toISOString() }),
        { merge: true }
      );
    }

    /* রিয়েলটাইম লিসেনার: অন্য ডিভাইসে পরিবর্তন হলে onChange ডাকা হয়।
       নেটওয়ার্ক/কনফিগ সমস্যা হলে চুপচাপ বন্ধ থাকে — অ্যাপ ভাঙে না। */
    async function subscribe(onChange) {
      try {
        await init();
        const unsubs = [];
        /* v2.5.5 — 'profit' আর শোনা হয় না (উপরের pull-এর মতোই)।
           Phase 2: append-only collections are listened to as well;
           a 'removed' row for one becomes a tombstone in the caller
           and mergeDb refuses + surfaces it (record stays). */
        for (const type of SYNC_COLLECTIONS) {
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

    /* --- ডিভাইস তালিকা (v2.2.0 Phase C; পথ v2.4.2 F5-এ ঠিক করা) ---
       প্রতিটি ডিভাইস users/{uid}/devices/{deviceId}-এ নিজের রেকর্ড
       লেখে: { deviceId, deviceName, platform, lastSeen }। আগের পথ
       users/{uid}/meta/devices/{deviceId} Firestore-এ কাঠামোগতভাবে
       অসম্ভব ছিল (collection-এ জোড় সংখ্যক অংশ — 'Invalid collection
       reference' — তাই কোনো ডিভাইস কখনো রেজিস্টারই হয়নি; পুরনো পথে
       কিছু লেখা হয়নি বলে migration লাগে না)।
       Firestore Rules-এ কোনো বদল লাগে না — নিয়মটি
       match /users/{userId}/{document=**} (SYNC-SETUP.md ধাপ ৩), আর
       {document=**} পুনরাবৃত্ত (recursive) wildcard বলে devices/…
       সহ users/{uid}/-এর নিচের যেকোনো গভীরতার পথই ওই নিয়মের আওতায় পড়ে।
       Remove = শুধু সাইন-আউট: এই রেকর্ড মুছলেই ওই ডিভাইস নিজে থেকে
       সাইন-আউট হয়ে গেটে ফেরে; ওই ডিভাইসের লোকাল ডাটা মোছা হয় না। */
    async function registerDevice(device) {
      await init();
      const rec = deviceRecord(device.deviceId, device.deviceName, device.platform, device.lastSeen);
      await fns.setDoc(fns.doc(db, 'users', uid, 'devices', String(rec.deviceId)), sanitizeForFirestore(rec), { merge: true });
      return rec;
    }

    async function listDevices() {
      await init();
      const snap = await fns.getDocs(fns.collection(db, 'users', uid, 'devices'));
      const out = [];
      snap.forEach(d => out.push({ deviceId: d.id, ...d.data() }));
      return out;
    }

    async function getDevice(deviceId) {
      await init();
      const snap = await fns.getDoc(fns.doc(db, 'users', uid, 'devices', String(deviceId)));
      if (!snap.exists()) return null;
      return { deviceId: String(deviceId), ...snap.data() };
    }

    async function removeDevice(deviceId) {
      await init();
      await fns.deleteDoc(fns.doc(db, 'users', uid, 'devices', String(deviceId)));
    }

    /* --- Phase 2 number reservation (Spec §2.2, D2) ---
       Human CUST/CAMP numbers are allocated ONLY inside one Firestore
       transaction (runTransaction from the same firebase-firestore
       module this adapter already loads):
         users/{uid}/numberReservations/{requestId}  (idempotency)
         users/{uid}/meta/numbering                  (counters+schema ONLY)
         users/{uid}/retiredNumbers/{code}           (skip retired)
         users/{uid}/auditEvents/{id}                (same transaction)
       Retry with the same requestId + kind + internalId returns the
       same number and allocates nothing; a kind/internalId mismatch
       rejects loud. A reserved number is never released or reused.
       Seeding is migration tooling only: if meta/numbering does not
       exist this refuses ('numbering-not-seeded') instead of guessing
       a start value that could collide with live codes — unless the
       caller explicitly passes bootstrap:true with start counters
       (fresh/test account or reviewed migration seed). Settings
       projections are never read here. */
    function validateDocIdSegment(value, label) {
      const v = String(value == null ? '' : value);
      if (!v || v.includes('/') || v === '.' || v === '..' || v.length > 500) {
        throw codedError('invalid-' + label, 'invalid-' + label + ': ' + JSON.stringify(v));
      }
      return v;
    }
    function numberingRef() { return fns.doc(db, 'users', uid, 'meta', 'numbering'); }
    function auditActor(opts) {
      const o = opts || {};
      if (o.actor && typeof o.actor === 'object') {
        return { type: String(o.actor.type || 'system'), deviceId: String(o.actor.deviceId || o.deviceId || ''), deviceName: String(o.actor.deviceName || '') };
      }
      return { type: 'system', deviceId: String(o.deviceId || ''), deviceName: String(o.deviceName || '') };
    }
    function requireRunTransaction() {
      if (!fns || typeof fns.runTransaction !== 'function') {
        throw codedError('run-transaction-unavailable',
          'run-transaction-unavailable: firebase-firestore runTransaction is not loaded; refusing non-atomic number allocation');
      }
    }
    function validCounter(v) { return Number.isInteger(v) && v >= 1; }

    async function reserveNumber(opts) {
      const o = opts || {};
      const requestId = validateDocIdSegment(o.requestId, 'request-id');
      const kind = String(o.kind || '');
      if (kind !== 'customer' && kind !== 'campaign') {
        throw codedError('invalid-kind', 'invalid-kind: ' + JSON.stringify(o.kind) + ' (expected customer|campaign)');
      }
      const internalId = validateDocIdSegment(o.internalId, 'internal-id');
      const deviceId = String(o.deviceId || '');
      const migrationId = String(o.migrationId || o.migrationRef || '');
      const reservedAt = String(o.now || new Date().toISOString());
      await init();
      requireRunTransaction();
      const reservationRef = fns.doc(db, 'users', uid, 'numberReservations', requestId);
      const numRef = numberingRef();
      const counterField = kind === 'customer' ? 'nextCustomerNumber' : 'nextCampaignNumber';
      return fns.runTransaction(db, async (tx) => {
        const existingSnap = await tx.get(reservationRef);
        if (existingSnap.exists()) {
          const ex = existingSnap.data() || {};
          if (ex.kind !== kind || String(ex.internalId) !== internalId) {
            throw codedError('number-reservation-mismatch',
              'number-reservation-mismatch: requestId ' + requestId + ' already reserved ' +
              (ex.code || ex.assignedNumber) + ' for ' + ex.kind + '/' + ex.internalId +
              ', not ' + kind + '/' + internalId,
              { requestId, existingKind: ex.kind, existingInternalId: ex.internalId });
          }
          if (!validCounter(ex.assignedNumber)) {
            throw codedError('number-reservation-corrupt',
              'number-reservation-corrupt: requestId ' + requestId + ' has no valid assignedNumber',
              { requestId });
          }
          return {
            ok: true, duplicate: true, requestId, kind, internalId,
            assignedNumber: ex.assignedNumber, code: ex.code || codeForKind(kind, ex.assignedNumber),
            state: ex.state || 'reserved', reservedAt: ex.reservedAt || ''
          };
        }
        const numberingSnap = await tx.get(numRef);
        let nextCustomerNumber, nextCampaignNumber, schemaVersion;
        if (numberingSnap.exists()) {
          const n = numberingSnap.data() || {};
          if (!validCounter(n.nextCustomerNumber) || !validCounter(n.nextCampaignNumber)) {
            throw codedError('numbering-corrupt',
              'numbering-corrupt: meta/numbering counters must be positive integers, got ' +
              JSON.stringify({ nextCustomerNumber: n.nextCustomerNumber, nextCampaignNumber: n.nextCampaignNumber }));
          }
          nextCustomerNumber = n.nextCustomerNumber;
          nextCampaignNumber = n.nextCampaignNumber;
          schemaVersion = Number.isInteger(n.schemaVersion) ? n.schemaVersion : 1;
        } else if (o.bootstrap === true) {
          nextCustomerNumber = o.startCustomerNumber == null ? 1 : o.startCustomerNumber;
          nextCampaignNumber = o.startCampaignNumber == null ? 1 : o.startCampaignNumber;
          if (!validCounter(nextCustomerNumber) || !validCounter(nextCampaignNumber)) {
            throw codedError('numbering-corrupt', 'numbering-corrupt: bootstrap start counters must be positive integers');
          }
          schemaVersion = 1;
        } else {
          throw codedError('numbering-not-seeded',
            'numbering-not-seeded: users/{uid}/meta/numbering does not exist; ' +
            'seeding is a reviewed migration step and is never guessed from settings projections');
        }
        let candidate = kind === 'customer' ? nextCustomerNumber : nextCampaignNumber;
        /* Skip retired candidates (read inside the transaction). The
           monotonic counter already prevents reissue; retired docs are
           the defence for restore/manual-edit cases. */
        for (let guard = 0; guard < 100000; guard++) {
          const candidateCode = codeForKind(kind, candidate);
          const retiredSnap = await tx.get(fns.doc(db, 'users', uid, 'retiredNumbers', candidateCode));
          if (!retiredSnap.exists()) break;
          candidate++;
          if (guard === 99999) throw codedError('numbering-exhausted', 'numbering-exhausted: too many retired candidates');
        }
        const assignedNumber = candidate;
        const code = codeForKind(kind, assignedNumber);
        if (kind === 'customer') nextCustomerNumber = assignedNumber + 1;
        else nextCampaignNumber = assignedNumber + 1;
        const reservation = {
          requestId, kind, internalId, assignedNumber, code,
          state: 'reserved', reservedAt, deviceId, migrationId,
          updatedAt: reservedAt
        };
        const auditId = 'audit-reserve-' + requestId;
        const audit = {
          id: auditId, at: reservedAt, updatedAt: reservedAt,
          actor: auditActor(o), action: 'identity.number-reserved',
          entityType: kind, entityId: internalId,
          customerId: kind === 'customer' ? internalId : '',
          campaignId: kind === 'campaign' ? internalId : '',
          oldValue: null,
          newValue: { assignedNumber, code, requestId, bootstrap: !numberingSnap.exists() },
          reason: '', sourceCommandId: '', migrationId,
          idempotencyKey: 'reserve:' + requestId, payloadHash: '',
          relatedIds: [requestId]
        };
        /* All reads are done; the three writes commit or fail together.
           meta/numbering is written with counters + schema ONLY (no
           reservation map, no retired arrays — Spec §2.2). */
        tx.set(numRef, sanitizeForFirestore({ nextCustomerNumber, nextCampaignNumber, schemaVersion }));
        tx.set(reservationRef, sanitizeForFirestore(reservation));
        tx.set(fns.doc(db, 'users', uid, 'auditEvents', auditId), sanitizeForFirestore(audit));
        return {
          ok: true, duplicate: false, requestId, kind, internalId,
          assignedNumber, code, state: 'reserved', reservedAt
        };
      });
    }

    /* Read-only view of the allocation authority (null = not seeded). */
    async function getNumbering() {
      await init();
      const snap = await fns.getDoc(numberingRef());
      if (!snap.exists()) return null;
      const n = snap.data() || {};
      return {
        nextCustomerNumber: validCounter(n.nextCustomerNumber) ? n.nextCustomerNumber : null,
        nextCampaignNumber: validCounter(n.nextCampaignNumber) ? n.nextCampaignNumber : null,
        schemaVersion: Number.isInteger(n.schemaVersion) ? n.schemaVersion : null
      };
    }

    async function listRetiredNumbers() {
      await init();
      const snap = await fns.getDocs(fns.collection(db, 'users', uid, 'retiredNumbers'));
      const out = [];
      snap.forEach(d => out.push({ code: d.id, ...d.data() }));
      out.sort((a, b) => String(a.code).localeCompare(String(b.code)));
      return out;
    }

    /* Retire a code forever (migration tooling, e.g. merged duplicate
       CUST-012). Idempotent for the same code+kind; a kind mismatch
       rejects. Writes the retired doc + audit event atomically. */
    async function retireNumber(opts) {
      const o = opts || {};
      const code = validateDocIdSegment(o.code, 'code');
      const kind = String(o.kind || '');
      if (kind !== 'customer' && kind !== 'campaign') {
        throw codedError('invalid-kind', 'invalid-kind: ' + JSON.stringify(o.kind) + ' (expected customer|campaign)');
      }
      const pattern = kind === 'customer' ? /^CUST-\d{3,}$/ : /^CAMP-\d{4,}$/;
      if (!pattern.test(code)) {
        throw codedError('invalid-code', 'invalid-code: ' + code + ' does not match kind ' + kind);
      }
      const retiredAt = String(o.now || new Date().toISOString());
      const migrationId = String(o.migrationId || o.migrationRef || '');
      await init();
      requireRunTransaction();
      const retiredRef = fns.doc(db, 'users', uid, 'retiredNumbers', code);
      const auditId = 'audit-retire-' + code;
      return fns.runTransaction(db, async (tx) => {
        const existingSnap = await tx.get(retiredRef);
        if (existingSnap.exists()) {
          const ex = existingSnap.data() || {};
          if (ex.kind && ex.kind !== kind) {
            throw codedError('retired-number-mismatch',
              'retired-number-mismatch: ' + code + ' already retired as ' + ex.kind + ', not ' + kind,
              { code });
          }
          return { ok: true, duplicate: true, code, kind, retiredAt: ex.retiredAt || '' };
        }
        const rec = {
          code, kind, retiredAt,
          reason: String(o.reason || ''),
          mergedIntoInternalId: String(o.mergedIntoInternalId || ''),
          auditRef: auditId, migrationId, updatedAt: retiredAt
        };
        const audit = {
          id: auditId, at: retiredAt, updatedAt: retiredAt,
          actor: auditActor(o), action: 'identity.number-retired',
          entityType: kind, entityId: rec.mergedIntoInternalId || code,
          customerId: kind === 'customer' ? rec.mergedIntoInternalId : '',
          campaignId: kind === 'campaign' ? rec.mergedIntoInternalId : '',
          oldValue: null, newValue: { code, kind, mergedIntoInternalId: rec.mergedIntoInternalId },
          reason: rec.reason, sourceCommandId: '', migrationId,
          idempotencyKey: 'retire:' + code, payloadHash: '',
          relatedIds: [code]
        };
        tx.set(retiredRef, sanitizeForFirestore(rec));
        tx.set(fns.doc(db, 'users', uid, 'auditEvents', auditId), sanitizeForFirestore(audit));
        return { ok: true, duplicate: false, code, kind, retiredAt };
      });
    }


    /* v2.8.0 approved final migration seed. One Firestore transaction
       writes/verifies meta/numbering counters, every historical
       reservation, stage retirement(s), and their audit events.
       Exact rerun is a no-op. Any mismatch/partial state rejects
       before writes, so app.js must not apply the local merge. */
    async function seedMigrationNumbering(opts) {
      const o = opts || {};
      const migrationId = validateDocIdSegment(o.migrationId, 'migration-id');
      const reservations = Array.isArray(o.reservations) ? o.reservations : [];
      const retirements = Array.isArray(o.retirements) ? o.retirements : [];
      if (!reservations.length) throw codedError('migration-reservations-required', 'migration-reservations-required: no reservations in migration plan');
      if (!validCounter(o.nextCustomerNumber) || !validCounter(o.nextCampaignNumber)) {
        throw codedError('numbering-corrupt', 'numbering-corrupt: migration next counters must be positive integers');
      }
      const seenRequest = new Set(), seenCode = new Set();
      for (const r of reservations) {
        validateDocIdSegment(r.requestId, 'request-id');
        validateDocIdSegment(r.internalId, 'internal-id');
        if (!['customer', 'campaign'].includes(r.kind) || !validCounter(r.assignedNumber) || r.code !== codeForKind(r.kind, r.assignedNumber)) {
          throw codedError('migration-reservation-invalid', 'migration-reservation-invalid: ' + JSON.stringify(r));
        }
        if (seenRequest.has(r.requestId) || seenCode.has(r.code)) throw codedError('migration-reservation-duplicate', 'migration-reservation-duplicate: ' + r.requestId + ' / ' + r.code);
        seenRequest.add(r.requestId); seenCode.add(r.code);
      }
      for (const r of retirements) {
        validateDocIdSegment(r.code, 'code');
        if (r.kind !== 'customer' || !/^CUST-\d{3,}$/.test(r.code)) throw codedError('migration-retirement-invalid', 'migration-retirement-invalid: ' + JSON.stringify(r));
      }
      const seededAt = String(o.now || new Date().toISOString());
      await init();
      requireRunTransaction();
      const numRef = numberingRef();
      return fns.runTransaction(db, async (tx) => {
        const numberingSnap = await tx.get(numRef);
        let existingCounters = null;
        if (numberingSnap.exists()) {
          const n = numberingSnap.data() || {};
          if (!validCounter(n.nextCustomerNumber) || !validCounter(n.nextCampaignNumber)) {
            throw codedError('numbering-corrupt', 'numbering-corrupt: meta/numbering counters must be positive integers');
          }
          existingCounters = n;
          if (n.nextCustomerNumber < o.nextCustomerNumber || n.nextCampaignNumber < o.nextCampaignNumber) {
            throw codedError('migration-numbering-mismatch', 'migration-numbering-mismatch: existing counters are below the approved migration plan');
          }
        }
        const reservationState = [];
        for (const r of reservations) {
          const ref = fns.doc(db, 'users', uid, 'numberReservations', r.requestId);
          const snap = await tx.get(ref);
          if (snap.exists()) {
            const ex = snap.data() || {};
            if (ex.kind !== r.kind || String(ex.internalId) !== String(r.internalId) || ex.assignedNumber !== r.assignedNumber || ex.code !== r.code) {
              throw codedError('number-reservation-mismatch', 'number-reservation-mismatch: ' + r.requestId + ' already exists with different identity', { requestId: r.requestId });
            }
          } else if (existingCounters) {
            throw codedError('migration-numbering-partial', 'migration-numbering-partial: numbering exists but reservation ' + r.requestId + ' is missing; refusing to guess');
          }
          reservationState.push({ r, ref, exists: snap.exists() });
        }
        const retirementState = [];
        for (const r of retirements) {
          const ref = fns.doc(db, 'users', uid, 'retiredNumbers', r.code);
          const snap = await tx.get(ref);
          if (snap.exists()) {
            const ex = snap.data() || {};
            if (ex.kind && ex.kind !== r.kind) throw codedError('retired-number-mismatch', 'retired-number-mismatch: ' + r.code);
          }
          retirementState.push({ r, ref, exists: snap.exists() });
        }
        let wrote = 0;
        if (!existingCounters) {
          tx.set(numRef, sanitizeForFirestore({ nextCustomerNumber: o.nextCustomerNumber, nextCampaignNumber: o.nextCampaignNumber, schemaVersion: 1 }));
          wrote++;
        }
        for (const item of reservationState) {
          if (item.exists) continue;
          const r = item.r;
          tx.set(item.ref, sanitizeForFirestore({
            requestId: r.requestId, kind: r.kind, internalId: r.internalId,
            assignedNumber: r.assignedNumber, code: r.code, state: 'reserved',
            reservedAt: seededAt, deviceId: String(o.deviceId || ''), migrationId, updatedAt: seededAt
          }));
          const auditId = 'audit-reserve-' + r.requestId;
          tx.set(fns.doc(db, 'users', uid, 'auditEvents', auditId), sanitizeForFirestore({
            id: auditId, at: seededAt, updatedAt: seededAt, actor: auditActor(o),
            action: 'identity.number-reserved', entityType: r.kind, entityId: r.internalId,
            customerId: r.kind === 'customer' ? r.internalId : '', campaignId: r.kind === 'campaign' ? r.internalId : '',
            oldValue: null, newValue: { assignedNumber: r.assignedNumber, code: r.code, requestId: r.requestId, bootstrap: true },
            reason: 'Approved final migration numbering seed', sourceCommandId: String(o.sourceCommandId || ''),
            migrationId, idempotencyKey: 'reserve:' + r.requestId, payloadHash: '', relatedIds: [r.requestId]
          }));
          wrote++;
        }
        for (const item of retirementState) {
          if (item.exists) continue;
          const r = item.r;
          const auditId = 'audit-retire-' + r.code;
          tx.set(item.ref, sanitizeForFirestore({
            code: r.code, kind: r.kind, retiredAt: seededAt, reason: String(r.reason || ''),
            mergedIntoInternalId: String(r.mergedIntoInternalId || ''), auditRef: auditId,
            migrationId, updatedAt: seededAt
          }));
          tx.set(fns.doc(db, 'users', uid, 'auditEvents', auditId), sanitizeForFirestore({
            id: auditId, at: seededAt, updatedAt: seededAt, actor: auditActor(o),
            action: 'identity.number-retired', entityType: r.kind,
            entityId: String(r.mergedIntoInternalId || r.code),
            customerId: r.kind === 'customer' ? String(r.mergedIntoInternalId || '') : '', campaignId: '',
            oldValue: null, newValue: { code: r.code, kind: r.kind, mergedIntoInternalId: String(r.mergedIntoInternalId || '') },
            reason: String(r.reason || ''), sourceCommandId: String(o.sourceCommandId || ''),
            migrationId, idempotencyKey: 'retire:' + r.code, payloadHash: '', relatedIds: [r.code]
          }));
          wrote++;
        }
        return {
          ok: true, duplicate: wrote === 0, migrationId,
          reservations: reservations.length, retirements: retirements.length,
          nextCustomerNumber: existingCounters ? existingCounters.nextCustomerNumber : o.nextCustomerNumber,
          nextCampaignNumber: existingCounters ? existingCounters.nextCampaignNumber : o.nextCampaignNumber
        };
      });
    }

    /* v2.8.1 bridge single-executor claim: PC + phone both polling
       the Drive command folder executed the same commands twice
       (duplicate result files; deterministic records then collided
       in sync). Drive has no atomic claim, Firestore does: one
       transaction on users/{uid}/bridgeClaims/{commandId} — first
       device wins, the other skips the file entirely (owner writes
       the result and deletes it). Same-device re-claim is a
       duplicate (result-write retry path). A claim older than the
       TTL (default 15 min — owner crashed mid-command) may be taken
       over so a command can never stick forever; executed-id memory
       + deterministic idempotency still guard that path. The caller
       (app.js) fails OPEN if the claim itself errors (Firestore
       unreachable while Drive works must not break the bridge) —
       dual execution is now sync-safe, the claim is prevention,
       not a correctness crutch. */
    async function claimBridgeCommand(commandId, deviceId, opts) {
      const o = opts || {};
      const id = validateDocIdSegment(commandId, 'command-id');
      const dev = String(deviceId || '');
      if (!dev) throw codedError('invalid-device-id', 'invalid-device-id: claim needs a deviceId');
      const nowMs = o.now ? new Date(o.now).getTime() : Date.now();
      const ttlMs = Number.isFinite(+o.ttlMs) && +o.ttlMs > 0 ? +o.ttlMs : 15 * 60 * 1000;
      const claimedAt = new Date(nowMs).toISOString();
      await init();
      requireRunTransaction();
      const ref = fns.doc(db, 'users', uid, 'bridgeClaims', id);
      return fns.runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists()) {
          const ex = snap.data() || {};
          if (String(ex.deviceId || '') === dev) {
            return { claimed: true, duplicate: true, takeover: false, commandId: id, deviceId: dev, claimedAt: ex.claimedAt || claimedAt };
          }
          const exMs = ex.claimedAt ? new Date(ex.claimedAt).getTime() : NaN;
          if (Number.isFinite(exMs) && (nowMs - exMs) < ttlMs) {
            return { claimed: false, duplicate: false, takeover: false, commandId: id, ownerDeviceId: String(ex.deviceId || ''), claimedAt: ex.claimedAt || '' };
          }
          tx.set(ref, sanitizeForFirestore({ commandId: id, deviceId: dev, claimedAt, updatedAt: claimedAt, takeoverFrom: String(ex.deviceId || '') }));
          return { claimed: true, duplicate: false, takeover: true, commandId: id, deviceId: dev, claimedAt };
        }
        tx.set(ref, sanitizeForFirestore({ commandId: id, deviceId: dev, claimedAt, updatedAt: claimedAt }));
        return { claimed: true, duplicate: false, takeover: false, commandId: id, deviceId: dev, claimedAt };
      });
    }

    return { isConfigured, push, pull, pushSettings, subscribe, registerDevice, listDevices, getDevice, removeDevice, reserveNumber, seedMigrationNumbering, getNumbering, listRetiredNumbers, retireNumber, claimBridgeCommand, _init: init };
  }

  /* --- Auth: Email + Password + Google (v2.2.0 Phase C-তে Google যোগ) --- */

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
    clearGoogleAccessToken();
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

  /* --- Google লগইন (v2.2.0 Phase C) ---
     - Electron (PC): signInWithPopup — ডেস্কটপ উইন্ডোতে পপ-আপ চলে।
       v2.4.0: PC অ্যাপ localhost-এ পরিবেশন করা হয় (main.js-এর
       লোকাল সার্ভার) — Firebase পপ-আপ file:// থেকে চলে না বলে।
       সার্ভার না চললে loadFile ফলব্যাক হয়, তখন পপ-আপ
       operation-not-supported-in-this-environment / unauthorized-
       domain দিতে পারে (দুটোই ম্যাপ করা আছে)।
     - Capacitor/Android (ফোন): signInWithRedirect — WebView-এ পপ-আপ
       চলে না, তাই Google-এ গিয়ে আবার অ্যাপে ফেরা হয়; ফেরার পর
       handleGoogleRedirectResult() ব্যবহারকারীকে দেয়। Redirect-এর
       ক্ষেত্রে এই ফাংশন { pendingRedirect: true } ফেরায় (পেজ তখন
       Google-এর দিকে যাচ্ছে — ব্যবহারকারী এখানে আসে না)।
     - একই ইমেইলে আগে email/password অ্যাকাউন্ট থাকলে Firebase
       auth/account-exists-with-different-credential দেয় — তখন নতুন
       অ্যাকাউন্ট বানানো হয় না; app.js বাংলায় বলে ইমেইল+পাসওয়ার্ডে
       লগইন করতে (authErrorKey ম্যাপিং দেখুন)।
    - v2.3.0 (Google লগইন ঠিক করা) — দুটো আসল বাগ ছিল:
      (১) main.js সব পপ-আপ বন্ধ করে দিত (setWindowOpenHandler deny),
      তাই signInWithPopup-এর Google উইন্ডোই খুলত না — এখন শুধু
      Firebase-এর auth handler (https://*.firebaseapp.com/__/auth/handler)
      পপ-আপ হিসেবে খুলতে দেওয়া হয়, বাকি সব আগের মতো বন্ধ।
      (২) account-exists এররে শুধু বার্তা দেখানো হতো, লিঙ্ক করা যেত
      না — এখন linkWithGoogle (লগইন করা থাকলে) ও
      linkGoogleWithPendingCredential (Google চাপার পর ইমেইল+পাসওয়ার্ডে
      লগইন করলে, ধরে রাখা credential দিয়ে) Google-কে একই uid-এর
      সঙ্গে লিঙ্ক করে — লিঙ্কের পর Google সাইন-ইন একই অ্যাকাউন্টেই
      ফেরে, ডাটা একই থাকে। লিঙ্ক না হওয়া পর্যন্ত কোনো ডাটা বদলায় না।
    - OAuth consent screen Testing মোডে থাকলে শুধু Test users-রাই
      Google দিয়ে সাইন-ইন করতে পারে — SYNC-SETUP.md-এর সমস্যা
      সমাধান অংশে বাংলায় লেখা আছে (app.js-এও হিন্ট আছে)।
     - Google provider Firebase Console-এ চালু না থাকলে
       auth/operation-not-supported আসে — app.js বাংলায় জানায়;
       চালু করা VM থেকে সম্ভব নয়, ব্যবহারকারীকে Console-এ করতে হয়
       (CHANGELOG.md + SYNC-SETUP.md-এ ১ মিনিটের ধাপ আছে)।
     - Google দিয়ে লগইন করলেও একই Firebase ব্যবহারকারী হয়, যখন
       ইমেইল মেলে — তাই সিঙ্কের uid একই থাকে।
     - v2.2.0 Phase E — Drive স্কোপ: provider.addScope() দিয়ে
       `drive.appdata` চাওয়া হয় (শুধু লুকানো appDataFolder — পুরো
       Drive নয়)। সাইন-ইনের ফলে পাওয়া OAuth access token
       credentialFromResult(result).accessToken থেকে নিয়ে মেমরিতে
       রাখা হয় (getGoogleAccessToken) — Drive ব্যাকআপ ওই টোকেনেই
       চলে। টোকেন কখনো ডিস্কে/localStorage-এ লেখা হয় না; লগআউটে
       মুছে যায়। পুরনো সেশনে (অ্যাপ আবার খুললে) Firebase ID টোকেন
       ফিরলেও Google OAuth টোকেন ফেরে না — তখন Drive বাক্স বলে
       আবার Google দিয়ে সাইন-ইন করতে (এক ট্যাপ)। Redirect-লগইনেও
       একইভাবে টোকেন ধরা হয় (handleGoogleRedirectResult)।
     - v2.3.0 Phase 3b (D1) — Drive bridge "Mumax-কে দেখাও": একই
       সাইন-ইনে `drive.file` স্কোপও চাওয়া হয়, যাতে অ্যাপ
       ব্যবহারকারীর দৃশ্যমান Drive-এ "CM Software" ফোল্ডার বানিয়ে
       screen.png + state.json লিখতে পারে। drive.file শুধু অ্যাপের
       বানানো/খোলা ফাইলেই লেখার অনুমতি দেয় — পুরো Drive নয়।
     - v2.4.4 — একই সাইন-ইনে পুরো `drive` স্কোপও চাওয়া হয়:
       bridge-কে Mumax-এর (অন্য OAuth ক্লায়েন্টের) লেখা cmd ফাইল
       পড়তে হয় — drive.file দিয়ে সেই ফাইল list-এ আসেই না, তাই
       চক্র সবসময় ০ ফাইল পেত। পুরনো টোকেনে এই স্কোপ নিজে থেকে
       আসে না — একবার আবার Google লিংক করতে হয়। */
  let _googleAccessToken = null;
  // v2.3.4 — নেটিভ সাইন-ইনে Drive টোকেন না এলে (অনুমতি দেওয়া হয়নি)
  // সাইন-ইন তবুও হয় — শুধু এই ফ্ল্যাগটা true থাকে, যাতে Drive ব্যাকআপ/
  // bridge ব্যবহারের সময় requestDriveToken() দিয়ে অনুমতিসহ চাওয়া যায়।
  let _driveTokenMissing = false;
  function getGoogleAccessToken() { return _googleAccessToken; }
  function hasGoogleAccessToken() { return !!_googleAccessToken; }
  function isDriveTokenMissing() { return _driveTokenMissing; }
  function clearGoogleAccessToken() { _googleAccessToken = null; _driveTokenMissing = false; }
  const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
  /* v2.4.4 — পুরো Drive স্কোপ: bridge-কে Mumax-এর (অন্য অ্যাপের)
     লেখা cmd ফাইল পড়তে হয় — drive.file শুধু অ্যাপের নিজের
     বানানো/খোলা ফাইল দেখে, তাই Mumax-এর ফাইল list-এ আসতই না
     (চক্র সবসময় ০ ফাইল পেয়ে "সফল" হতো)। drive.readonly +
     drive.file দিয়েও হয় না — bridge-কে ফল লিখতে আর cmd মুছতে
     হয়, যা শুধু পুরো স্কোপেই চলে। GOOGLE_SCOPES-এও আছে। */
  const DRIVE_FULL_SCOPE = 'https://www.googleapis.com/auth/drive';
  // টেস্ট-হুক: মক SDK-তে credentialFromResult না থাকলে টোকেন সরাসরি
  // বসানো যায় — প্রোডাকশন কোড কখনো ডাকে না।
  function _setGoogleAccessTokenForTest(token) { _googleAccessToken = token || null; }
  function captureGoogleToken(result) {
    try {
      if (!_authMod || !result) return null;
      const fn = _authMod.GoogleAuthProvider && _authMod.GoogleAuthProvider.credentialFromResult;
      if (typeof fn !== 'function') return null;
      const cred = fn(result);
      const token = cred && cred.accessToken ? String(cred.accessToken) : null;
      if (token) _googleAccessToken = token;
      return token;
    } catch (e) { return null; }
  }
  // Google provider + Drive স্কোপ (লগইন ও লিঙ্ক — দুই জায়গাতেই একই)।
  function googleProvider() {
    const provider = new _authMod.GoogleAuthProvider();
    if (typeof provider.addScope === 'function') {
      provider.addScope(DRIVE_SCOPE);
      provider.addScope(DRIVE_FILE_SCOPE); // v2.3.0 Phase 3b (D1): দৃশ্যমান "CM Software" ফোল্ডারে screen.png + state.json লেখার জন্য
      provider.addScope(DRIVE_FULL_SCOPE); // v2.4.4: bridge-কে Mumax-এর লেখা cmd ফাইল পড়তে + ফল লিখতে + cmd মুছতে হয় — drive.file দিয়ে হয় না
    }
    return provider;
  }

  /* v2.7.2 (Item A) — পপ-আপ সিরিয়াল + সঠিক পপ-আপ + এরর থেকে টোকেন।
     দুটি আলাদা আসল বাগ একসঙ্গে bridge-কে মারছিল (ব্যবহারকারীর
     রিপোর্ট, 10 Dec 2026 ~07:04: cycleSkipped not-linked —
     auth/credential-already-in-use আর auth/cancelled-popup-request):
     (1) Firebase একসঙ্গে একটাই পপ-আপ রাখে — দ্বিতীয় পপ-আপ প্রথমটাকে
     auth/cancelled-popup-request দিয়ে বাতিল করে। বুটের স্বয়ংক্রিয়
     চক্র + হাতে Command Check + 401-পরবর্তী recovery — তিনটি পথই
     একই সময়ে পপ-আপ খুলতে পারত। runPopupAuth সব Firebase পপ-আপকে
     এক লাইনে দাঁড় করায় (single-flight চেইন): দ্বিতীয় চেষ্টা
     প্রথমটির শেষের জন্য অপেক্ষা করে, বাতিল করে না।
     (2) সাইন-ইন করা ব্যবহারকারীর টোকেন তাজা করতে linkWithPopup
     ভুল কল: Google অ্যাকাউন্ট আগেই লিঙ্ক থাকলে linkWithPopup
     টোকেন না দিয়ে auth/credential-already-in-use বা
     auth/provider-already-linked ছোড়ে — নীরব পথেও, interactive
     পথেও, চিরকাল। সঠিক কল reauthenticateWithPopup (একই
     ব্যবহারকারীকে আবার Google দিয়ে যাচাই — অন্য ব্যবহারকারীর
     credential হলে কোনো user-switch ছাড়াই একই এরর আসে, টোকেন
     ছাড়া)। SDK-তে reauthenticateWithPopup না থাকলে আগের
     linkWithPopup পথেই ফেরা হয়।
     (3) credential-already-in-use / provider-already-linked এররের
     সঙ্গেই তাজা OAuth credential আসে (error.credential /
     credentialFromError) — bridge-এর আসলে দরকার Drive টোকেনটাই,
     লিঙ্কটা নয়। tokenFromAuthError সেখান থেকে accessToken বের করে
     (না থাকলে null — তখন আসল এররই ওপরে যায়, ভুয়া টোকেন নয়)। */
  let _popupChain = Promise.resolve();
  function runPopupAuth(fn) {
    const p = _popupChain.then(fn, fn);
    _popupChain = p.catch(() => {});
    return p;
  }
  function tokenFromAuthError(e) {
    try {
      let cred = null;
      if (_authMod && _authMod.GoogleAuthProvider && typeof _authMod.GoogleAuthProvider.credentialFromError === 'function') cred = _authMod.GoogleAuthProvider.credentialFromError(e);
      if (!cred && e && e.credential) cred = e.credential;
      const tok = cred && cred.accessToken ? String(cred.accessToken) : null;
      return tok || null;
    } catch (_) { return null; }
  }
  async function popupReauthOrLink(user, provider) {
    if (_authMod && typeof _authMod.reauthenticateWithPopup === 'function') {
      return runPopupAuth(() => _authMod.reauthenticateWithPopup(user, provider));
    }
    if (!_authMod || !_authMod.linkWithPopup || typeof _authMod.linkWithPopup !== 'function') {
      const e = new Error('operation-not-supported'); e.code = 'auth/operation-not-supported'; throw e;
    }
    return runPopupAuth(() => _authMod.linkWithPopup(user, provider));
  }

  /* --- নেটিভ Google লগইন (v2.3.3, A) — Android/Capacitor-এ ডিভাইসের
     অ্যাকাউন্ট পিকার। ভেন্ডর করা প্লাগইন
     (@codetrix-studio/capacitor-google-auth@3.4.0-rc.4-এর fork,
     src/vendor/google-auth/ + ভেন্ডর করা Java ফাইল) — redirect/popup নয়।
     - GOOGLE_WEB_CLIENT_ID: আসল Web Client ID
       (740436569688-s7mn0tsttepkgscl457idva7l2kpau0a.apps.googleusercontent.com)
       — ৫ ডিসে ২০২৬ Google Cloud Console থেকে বসানো (প্রজেক্ট
       digi-bhai-campaign → Credentials → "Web client (auto created by
       Google Service)")। এই এক জায়গা + strings.xml-এর
       server_client_id + capacitor.config.json-এর
       plugins.GoogleAuth.androidClientId — এই তিন জায়গায় একই মান আছে।
     - initialize() → signIn() (অ্যাকাউন্ট পিকার) → authentication
       { idToken, accessToken } → GoogleAuthProvider.credential(...) →
       signInWithCredential — Firebase-এর ভেতরে একই ব্যবহারকারী (uid)।
       accessToken মেমরিতে থাকে (getGoogleAccessToken) — Drive ব্যাকআপ/
       bridge ওই টোকেনেই চলে, আগের redirect-লগইনের মতোই।
     - প্লাগইন না থাকলে / ID placeholder থাকলে 'auth/native-unavailable'
       দিয়ে ব্যর্থ হয় — app.js তখন redirect-ফ্লোতে ফিরে যায় (fallback)।
     - account-exists এরর এলে Firebase-এর এরর (.credential সহ) যেমন
       আছে তেমনই ওপরে যায় — app.js-এর v2.3.0 pending-credential পথ
       (tryLinkPendingGoogle) সেটা ধরে। */
  const GOOGLE_WEB_CLIENT_ID_DEFAULT = '740436569688-s7mn0tsttepkgscl457idva7l2kpau0a.apps.googleusercontent.com'; // আসল Web Client ID (৫ ডিসে ২০২৬, Google Cloud Console) — ৩ জায়গায় একই মান (ওপরে দেখুন)
  let GOOGLE_WEB_CLIENT_ID = GOOGLE_WEB_CLIENT_ID_DEFAULT;
  // টেস্ট-হুক: মক প্লাগইন দিয়ে নেটিভ পথ পরীক্ষা করতে আসল ID ছাড়াই
  // একটি পরীক্ষামূলক ID বসানো যায় — প্রোডাকশন কোড কখনো ডাকে না।
  function _setGoogleWebClientIdForTest(id) { GOOGLE_WEB_CLIENT_ID = id ? String(id) : GOOGLE_WEB_CLIENT_ID_DEFAULT; }
  const GOOGLE_SCOPES = ['profile', 'email', DRIVE_SCOPE, DRIVE_FILE_SCOPE, DRIVE_FULL_SCOPE];
  function getNativeGoogleAuthPlugin() {
    if (typeof window === 'undefined') return null;
    if (window.GoogleAuthNative) return window.GoogleAuthNative;
    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.GoogleAuth) {
      return window.Capacitor.Plugins.GoogleAuth;
    }
    return null;
  }
  function isNativeGoogleAuthAvailable() {
    return !!getNativeGoogleAuthPlugin() &&
      GOOGLE_WEB_CLIENT_ID !== '' && GOOGLE_WEB_CLIENT_ID !== '__WEB_CLIENT_ID__';
  }
  async function getNativeGoogleAuth() {
    if (typeof window === 'undefined') return null;
    const direct = getNativeGoogleAuthPlugin();
    if (direct) return direct;
    // লোডার মডিউল (src/vendor/google-auth-loader.js) এখনো চলেনি —
    // তার promise-এর জন্য অপেক্ষা করুন (Android-এ এটাই প্লাগইন আনে)।
    if (window.GoogleAuthNativeReady && typeof window.GoogleAuthNativeReady.then === 'function') {
      try { const p = await window.GoogleAuthNativeReady; if (p) return p; } catch (e) { /* নিচে null */ }
    }
    return getNativeGoogleAuthPlugin();
  }
  // নেটিভ প্লাগইন থেকে Firebase credential বানান (লগইন ও লিঙ্ক — দুটোতেই)।
  async function nativeGoogleCredential() {
    const plugin = await getNativeGoogleAuth();
    if (!plugin) { const e = new Error('native-unavailable'); e.code = 'auth/native-unavailable'; throw e; }
    if (GOOGLE_WEB_CLIENT_ID === '__WEB_CLIENT_ID__') { const e = new Error('native-unavailable'); e.code = 'auth/native-unavailable'; throw e; }
    let res;
    try {
      await plugin.initialize({ clientId: GOOGLE_WEB_CLIENT_ID, scopes: GOOGLE_SCOPES.slice(), grantOfflineAccess: false });
      res = await plugin.signIn();
    } catch (e) {
      // v2.3.4 — আসল কোডটা ধরে রাখুন (normalizeNativeGoogleError):
      // আগে এখানে শুধু cancel ধরা হতো, বাকি সব authErrorKey-এর default-এ
      // গিয়ে জেনেরিক "Something went wrong" হয়ে যেত — আসল status code
      // (যেমন 10) ব্যবহারকারী কখনো দেখতেই পেত না।
      throw normalizeNativeGoogleError(e);
    }
    const authn = (res && res.authentication) || {};
    const idToken = authn.idToken || res.idToken || '';
    const accessToken = authn.accessToken || res.accessToken || '';
    if (!idToken) { const e = new Error('native-no-token'); e.code = 'auth/native-no-token'; throw e; }
    const cred = _authMod.GoogleAuthProvider.credential(idToken, accessToken);
    // v2.3.4 — Drive টোকেন না এলেও (Java এখন idToken-দিয়েই resolve করে)
    // credential বানানো হয়: Firebase লগইনে শুধু idToken লাগে। টোকেনের
    // অভাব driveTokenMissing-এ জানানো হয় — Drive ব্যাকআপ/bridge-এর সময়
    // requestDriveToken() দিয়ে অনুমতিসহ চাওয়া হবে।
    const driveTokenMissing = authn.driveTokenMissing === true || !accessToken;
    return { cred, accessToken, driveTokenMissing };
  }
  // v2.3.4 — Drive access token অনুমতিসহ চাওয়া (শুধু Capacitor/ফোন)।
  // Java-র নতুন requestDriveToken() AccountManager.getAuthToken-কে
  // Activity দিয়ে ডাকে — ব্যবহারকারী Drive স্কোপে আগে অনুমতি না দিয়ে
  // থাকলে Google-এর consent স্ক্রিন দেখায়, চুপচাপ ব্যর্থ হয় না।
  // সফল হলে টোকেন মেমরিতে বসে (getGoogleAccessToken) — Drive ব্যাকআপ/
  // bridge তখনই চলে। প্লাগইন/মেথড না থাকলে auth/native-token-failed।
  async function requestDriveToken() {
    const plugin = await getNativeGoogleAuth();
    if (!plugin) { const e = new Error('native-unavailable'); e.code = 'auth/native-unavailable'; throw e; }
    if (typeof plugin.requestDriveToken !== 'function') {
      const e = new Error('native-drive-token-unsupported'); e.code = 'auth/native-token-failed';
      e.nativeMessage = 'requestDriveToken not available in this build';
      throw e;
    }
    let res;
    try {
      res = await plugin.requestDriveToken();
    } catch (e) {
      throw normalizeNativeGoogleError(e);
    }
    const token = (res && (res.accessToken || res.token)) || '';
    if (!token) { const e = new Error('native-no-drive-token'); e.code = 'auth/native-token-failed'; throw e; }
    _googleAccessToken = token;
    _driveTokenMissing = false;
    return token;
  }
  // v2.4.2 (F3) — Drive টোকেন নীরবে তাজা করা (একবার, পপ-আপ ছাড়া)।
  // ফোনে নেটিভ প্লাগইনের refresh() (Java-র silent getAuthToken);
  // Drive স্কোপে consent না থাকলে প্লাগইন 'drive-consent-required'
  // দেয় — তখন requestDriveToken() (consent UI) দিয়ে চাওয়া হয়।
  // অ্যাকাউন্ট না থাকলে ("User not logged in.") বা প্লাগইনে
  // refresh() না থাকলে null ফেরে — কলার তখন interactive re-auth
  // করে। PC/ওয়েবে নেটিভ প্লাগইন নেই, তাই সেখানে সবসময় null।
  async function refreshDriveToken() {
    const plugin = await getNativeGoogleAuth();
    if (!plugin || typeof plugin.refresh !== 'function') return null;
    let res;
    try {
      res = await plugin.refresh();
    } catch (e) {
      const raw = String((e && (e.code || e.message)) || '') + ' ' +
        String((e && (e.nativeCode || e.message)) || '');
      if (/drive-consent-required/i.test(raw)) return requestDriveToken();
      if (/User not logged in/i.test(String((e && e.message) || ''))) return null;
      throw normalizeNativeGoogleError(e);
    }
    const authn = (res && res.authentication) || res || {};
    const token = (authn.accessToken || authn.token || '') || '';
    if (!token) return null;
    _googleAccessToken = token;
    _driveTokenMissing = false;
    return token;
  }
  // নেটিভ Google সাইন-ইন → Firebase লগইন। সফল হলে {uid, email}।
  function loginWithGoogleNative(modules) {
    return ensureAuth(modules).then(async a => {
      const { cred, accessToken, driveTokenMissing } = await nativeGoogleCredential();
      const result = await _authMod.signInWithCredential(a, cred);
      if (!captureGoogleToken(result) && accessToken) _googleAccessToken = accessToken;
      _driveTokenMissing = !!driveTokenMissing && !_googleAccessToken;
      return { uid: result.user.uid, email: result.user.email || '' };
    });
  }
  // নেটিভ Google দিয়ে লগইন করা অ্যাকাউন্টে লিঙ্ক করুন (v2.3.3, A)।
  function linkWithGoogleNative(modules) {
    return ensureAuth(modules).then(async a => {
      const user = a.currentUser;
      if (!user) { const e = new Error('not-logged-in'); e.code = 'auth/not-logged-in'; throw e; }
      const { cred, accessToken, driveTokenMissing } = await nativeGoogleCredential();
      const res = await _authMod.linkWithCredential(user, cred);
      if (!captureGoogleToken(res) && accessToken) _googleAccessToken = accessToken;
      _driveTokenMissing = !!driveTokenMissing && !_googleAccessToken;
      return { uid: res.user.uid, email: res.user.email || '' };
    });
  }

  /* --- অ্যাপ আপডেটের পর আবার লগইন (v2.3.3, B) — শুধু ফোন (Capacitor) ---
     বুটে শেষ-দেখা versionCode (localStorage `cmsdb_last_version_code`)
     বর্তমান কোডের সঙ্গে মেলানো হয় (DriveUpdater.APP_VERSION_CODE)।
     - মার্কার নেই + Firebase সেশন আছে → v2.3.2 থেকে আপডেট: একবার
       আবার লগইন করতেই হবে (মার্কারটি 2.3.3-এ নতুন, তাই পুরনো
       ব্যবহারকারীদের মার্কার নেই)।
     - মার্কার আছে কিন্তু কোড আলাদা → আপডেট হয়েছে: আবার লগইন।
     - মার্কার মিলে গেলে / সেশন না থাকলে (নতুন ইনস্টল) → কিছু নয়,
       শুধু মার্কার লেখা হয়। PC (Electron) এই পথে আসে না — সেখানকার
       সেশন আগের মতোই থাকে। শুধু Auth সেশন সাইন-আউট হয় — লোকাল
       ডাটা কখনো মোছা হয় না; একই অ্যাকাউন্টে লগইন করলে Firestore
       থেকে ডাটা আবার সিঙ্ক হয়। */
  const LAST_VERSION_CODE_KEY = 'cmsdb_last_version_code';
  function readLastVersionCode(storage) {
    const v = storageGet(storage, LAST_VERSION_CODE_KEY);
    if (v == null || v === '') return null;
    return String(v);
  }
  function writeLastVersionCode(code, storage) {
    storageSet(storage, LAST_VERSION_CODE_KEY, String(code));
  }
  function shouldForceRelogin(opts) {
    const o = opts || {};
    if (o.platform !== 'capacitor') return false;
    const current = (o.currentCode == null || o.currentCode === '') ? NaN : Number(o.currentCode);
    if (!Number.isFinite(current)) return false;
    const stored = (o.storedCode == null || o.storedCode === '') ? null : String(o.storedCode);
    if (stored === String(current)) return false;
    if (stored === null) return !!o.hasSession; // মার্কার নতুন — সেশন থাকলেই আপডেট ধরা হয়
    return true; // মার্কার আছে, কোড বদলেছে → আপডেট
  }
  function loginWithGoogle(modules, opts) {
    opts = opts || {};
    // v2.3.3 (A): নেটিভ অ্যাকাউন্ট পিকার — শুধু opts.method === 'native'
    // হলে (app.js ফোনে আগে এটাই চেষ্টা করে, না হলে redirect-এ ফেরে)।
    if (opts.method === 'native') return loginWithGoogleNative(modules);
    return ensureAuth(modules).then(async a => {
      const provider = googleProvider();
      const useRedirect = opts.method ? opts.method === 'redirect' : isCapacitorEnv();
      if (useRedirect) {
        await _authMod.signInWithRedirect(a, provider);
        return { pendingRedirect: true };
      }
      const cred = await runPopupAuth(() => _authMod.signInWithPopup(a, provider));
      captureGoogleToken(cred);
      return { uid: cred.user.uid, email: cred.user.email || '' };
    });
  }

  // v2.5.9 (item 46) — ব্রাউজার লগইনের পথ তুলে দেওয়া হয়েছে: আসল PC-তে
  // Firebase handler redirect "action invalid" দিয়ে ব্যর্থ হতো। শুধু
  // পপ-আপ Google লগইনই থাকে (signInWithPopup; নীরব re-auth
  // trySilentGoogleReauth-ও পপ-আপ পথেই চলে)।

  // লগইন করা ব্যবহারকারীর সঙ্গে Google অ্যাকাউন্ট লিঙ্ক করুন (v2.3.0)।
  // Electron: linkWithPopup; Capacitor: linkWithRedirect (ফিরে এলে
  // handleGoogleRedirectResult ব্যবহারকারী দেয়)। সফল হলে একই uid-ই
  // থাকে — Google সাইন-ইন এখন থেকে ওই অ্যাকাউন্টেই ফেরে, ডাটা একই।
  // লগইন করা না থাকলে auth/not-logged-in দিয়ে ব্যর্থ হয়।
  function linkWithGoogle(modules, opts) {
    opts = opts || {};
    // v2.3.3 (A): নেটিভ লিঙ্ক — loginWithGoogle-এর মতোই।
    if (opts.method === 'native') return linkWithGoogleNative(modules);
    return ensureAuth(modules).then(async a => {
      const user = a.currentUser;
      if (!user) { const e = new Error('not-logged-in'); e.code = 'auth/not-logged-in'; throw e; }
      const provider = googleProvider();
      const useRedirect = opts.method ? opts.method === 'redirect' : isCapacitorEnv();
      if (useRedirect) {
        await _authMod.linkWithRedirect(user, provider);
        return { pendingRedirect: true };
      }
      const res = await runPopupAuth(() => _authMod.linkWithPopup(user, provider));
      captureGoogleToken(res);
      return { uid: res.user.uid, email: res.user.email || '' };
    });
  }

  // Google চাপার পর account-exists এরর এলে ধরে রাখা credential দিয়ে
  // লিঙ্ক করুন (v2.3.0): ব্যবহারকারী প্রথমে ইমেইল+পাসওয়ার্ডে লগইন
  // করে, তারপর এই ফাংশন Google-কে একই uid-এর সঙ্গে লিঙ্ক করে দেয়।
  // pendingCred হলো signInWithPopup/getRedirectResult-এর এরর অবজেক্টের
  // .credential (মেমরিতেই থাকে, কখনো ডিস্কে লেখা হয় না)।
  function linkGoogleWithPendingCredential(pendingCred, modules) {
    return ensureAuth(modules).then(async a => {
      const user = a.currentUser;
      if (!user) { const e = new Error('not-logged-in'); e.code = 'auth/not-logged-in'; throw e; }
      if (!pendingCred) { const e = new Error('no-pending-credential'); e.code = 'auth/no-pending-credential'; throw e; }
      const res = await _authMod.linkWithCredential(user, pendingCred);
      captureGoogleToken(res);
      return { uid: res.user.uid, email: res.user.email || '' };
    });
  }

  // v2.4.1 (F1) — Drive টোকেন ফিরিয়ে আনা (bridge/ব্যাকআপ পথের জন্য)।
  // সমস্যা (RC2/RC4): OAuth access token শুধু মেমরিতে থাকে — অ্যাপ
  // রিস্টার্ট হলে বা সেশন restore হলে টোকেন null হয়ে যায়, আর PC-তে
  // তখন ইন-অ্যাপে টোকেন ফেরানোর কোনো পথই ছিল না (requestDriveToken
  // শুধু ফোনের নেটিভ প্লাগইনে চলে)। এখন:
  // - ফোনে (নেটিভ প্লাগইন আছে): আগের মতো requestDriveToken()
  //   (Google-এর consent স্ক্রিনসহ)।
  // - PC/ওয়েবে (প্লাগইন নেই): তাজা Google পপ-আপ দিয়ে আবার টোকেন
  //   নেওয়া হয় — ব্যবহারকারী সাইন-ইন করা থাকলে linkWithPopup
  //   (একই uid থাকে, captureGoogleToken টোকেন ধরে), কেউ সাইন-ইন করা
  //   না থাকলে signInWithPopup। account-exists এরর এলে ধরে রাখা
  //   credential দিয়ে আগের linkGoogleWithPendingCredential পথেই
  //   লিঙ্ক করা হয় (সাইন-ইন করা থাকলে)। টোকেন কখনো ডিস্কে/
  //   localStorage-এ লেখা হয় না — আগের memory-only নকশাই থাকে;
  //   আবার সাইন-ইন করাই সঠিক পদ্ধতি।
  // v2.4.2 (F3) — redirect-লগইনের ব্যবহারকারী: নেটিভ প্লাগইনে
  // GoogleSignIn অ্যাকাউন্ট না থাকলে requestDriveToken() "User not
  // logged in." দেয় — তখন ওয়েব ফ্লোতে ফিরে যাওয়া হয় (PC-তে পপ-আপ,
  // ফোনে linkWithRedirect/signInWithRedirect + ফিরে এলে
  // handleGoogleRedirectResult)। টোকেনের মেয়াদ শেষ হলে (401) আগে
  // refreshDriveToken() (নীরব refresh) চেষ্টা করা হয় — app.js-এর
  // tryRecoverDriveAuth দেখুন।
  // ফেরায় টোকেন (string) — redirect ফ্লোতে { pendingRedirect: true }।
  // ব্যর্থ হলে আসল Firebase এরর (.code সহ) throw করে — কলার সেটাই
  // দেখায়, জেনেরিক বার্তা নয়।
  async function reauthGoogleForDrive(modules, opts) {
    opts = opts || {};
    if (opts.method === 'native' || (!opts.method && isNativeGoogleAuthAvailable())) {
      try {
        return await requestDriveToken();
      } catch (e) {
        // v2.4.2 (F3) — redirect-লগইনের ব্যবহারকারী: GoogleSignIn-এ
        // কোনো অ্যাকাউন্ট নেই, তাই নেটিভ পথে "User not logged in." /
        // auth/native-signin-failed আসে। তখন ওয়েব ফ্লোতে ফিরে যাওয়া
        // হয় (নিচে) — PC-তে পপ-আপ, ফোনে redirect। অন্য এরর (যেমন
        // consent বাতিল) আগের মতোই ওপরে যায়।
        const msg = String((e && e.message) || '');
        const noAccount = (e && e.code === 'auth/native-signin-failed') || /User not logged in/i.test(msg);
        if (!noAccount) throw e;
      }
    }
    const a = await ensureAuth(modules);
    const provider = googleProvider();
    const noTokenError = () => {
      const e = new Error('no-drive-token');
      e.code = 'auth/native-token-failed';
      return e;
    };
    // v2.4.2 (F3) — Capacitor (ফোন): WebView-এ পপ-আপ চলে না, তাই
    // redirect ফ্লো — Google-এ গিয়ে অ্যাপে ফেরা হয়; ফিরে এলে
    // handleGoogleRedirectResult() টোকেন ধরে (বুটে ডাকা হয়)।
    // ফেরায় { pendingRedirect: true } — টোকেন নয়।
    if (isCapacitorEnv()) {
      if (a.currentUser) {
        if (!_authMod.linkWithRedirect || typeof _authMod.linkWithRedirect !== 'function') {
          const e = new Error('operation-not-supported'); e.code = 'auth/operation-not-supported'; throw e;
        }
        await _authMod.linkWithRedirect(a.currentUser, provider);
      } else {
        if (!_authMod.signInWithRedirect || typeof _authMod.signInWithRedirect !== 'function') {
          const e = new Error('operation-not-supported'); e.code = 'auth/operation-not-supported'; throw e;
        }
        await _authMod.signInWithRedirect(a, provider);
      }
      return { pendingRedirect: true };
    }
    try {
      if (a.currentUser) {
        /* v2.7.2 (Item A) — reauthenticateWithPopup: আগেই লিঙ্ক থাকা
           Google অ্যাকাউন্টে linkWithPopup টোকেন দেয় না, এরর দেয়। */
        const res = await popupReauthOrLink(a.currentUser, provider);
        captureGoogleToken(res);
        if (_googleAccessToken) { _driveTokenMissing = false; return _googleAccessToken; }
        throw noTokenError();
      }
      const res = await runPopupAuth(() => _authMod.signInWithPopup(a, provider));
      captureGoogleToken(res);
      if (_googleAccessToken) { _driveTokenMissing = false; return _googleAccessToken; }
      throw noTokenError();
    } catch (e) {
      /* v2.7.2 (Item A) — credential-already-in-use /
         provider-already-linked: Google অ্যাকাউন্ট আগেই লিঙ্ক আছে,
         কিন্তু এররের সঙ্গেই তাজা OAuth টোকেন এসেছে — সেটাই Drive-এর
         দরকার (লিঙ্ক নয়)। টোকেন না থাকলে আসল এররই ওপরে যায়। */
      if (e && (e.code === 'auth/credential-already-in-use' || e.code === 'auth/provider-already-linked')) {
        const tok = tokenFromAuthError(e);
        if (tok) { _googleAccessToken = tok; _driveTokenMissing = false; return tok; }
      }
      if (e && e.code === 'auth/account-exists-with-different-credential' && e.credential && a.currentUser) {
        await linkGoogleWithPendingCredential(e.credential, modules);
        if (_googleAccessToken) { _driveTokenMissing = false; return _googleAccessToken; }
        throw noTokenError();
      }
      throw e;
    }
  }

  /* v2.5.8 (item 43) — নীরব re-auth (PC/ওয়েব): Firebase পপ-আপে
     prompt:'none' — Google সেশন + আগের consent থাকলে টোকেন নিজে
     থেকে ফেরে (পপ-আপ নিজেই বন্ধ হয়, ব্যবহারকারীর কিছু করতে হয়
     না); সেশন/consent না থাকলে Google এরর দেয় (login_required /
     consent_required) — তখন null ফেরে, কখনো throw নয় — কলার
     interactive পথে যায়। Capacitor (ফোন) এখানে আসে না — ফোনে
     নেটিভ refresh() আছে। টোকেন মেমরিতেই থাকে, ডিস্কে নয়। */
  async function trySilentGoogleReauth(modules) {
    if (isCapacitorEnv()) return null;
    const a = await ensureAuth(modules);
    const provider = googleProvider();
    if (provider && typeof provider.setCustomParameters === 'function') {
      provider.setCustomParameters({ prompt: 'none' });
    }
    try {
      let res;
      if (a.currentUser) {
        /* v2.7.2 (Item A) — নীরব পথেও reauthenticate: আগেই লিঙ্ক
           থাকলে linkWithPopup এখানেও credential-already-in-use
           ছুড়ত (v2.5.8-এর নীরব পথ তাই কখনো সফল হতে পারত না)। */
        res = await popupReauthOrLink(a.currentUser, provider);
      } else {
        if (!_authMod.signInWithPopup || typeof _authMod.signInWithPopup !== 'function') return null;
        res = await runPopupAuth(() => _authMod.signInWithPopup(a, provider));
      }
      const tok = captureGoogleToken(res);
      if (tok) { _driveTokenMissing = false; return tok; }
      return null;
    } catch (e) {
      /* v2.7.2 (Item A) — নীরব পপ-আপেও already-linked এররের সঙ্গে
         তাজা টোকেন এলে সেটা নেওয়া হয় (null ফেরানো নয়)। */
      if (e && (e.code === 'auth/credential-already-in-use' || e.code === 'auth/provider-already-linked')) {
        const tok = tokenFromAuthError(e);
        if (tok) { _googleAccessToken = tok; _driveTokenMissing = false; return tok; }
      }
      return null;
    }
  }

  // এই ইমেইলে কোন কোন লগইন পদ্ধতি আছে ('password' / 'google.com' / …)।
  // শুধু নির্দেশনার জন্য — ব্যর্থ হলে খালি তালিকা ফেরে, কখনো throw নয়।
  function fetchSignInMethods(email, modules) {
    const em = String(email || '').trim();
    if (!em) return Promise.resolve([]);
    return ensureAuth(modules)
      .then(a => _authMod.fetchSignInMethodsForEmail(a, em))
      .then(list => (Array.isArray(list) ? list.slice() : []))
      .catch(() => []);
  }

  // Redirect-লগইনের পর অ্যাপে ফিরে এলে ডাকা হয়; redirect না থাকলে null।
  // account-exists এরর হলে { error: { code, email, credential } } ফেরে,
  // যাতে app.js ইমেইল+পাসওয়ার্ডে লগইন করিয়ে লিঙ্ক করতে পারে;
  // অন্য নেটওয়ার্ক/এররে আগের মতোই null — কখনো throw করে না।
  function handleGoogleRedirectResult(modules) {
    return ensureAuth(modules)
      .then(a => _authMod.getRedirectResult(a))
      .then(res => {
        if (res && res.user) { captureGoogleToken(res); return { uid: res.user.uid, email: res.user.email || '' }; }
        return null;
      })
      .catch(e => {
        if (e && e.code === 'auth/account-exists-with-different-credential') {
          return { error: { code: e.code, email: e.email || '', credential: e.credential || null } };
        }
        return null;
      });
  }

  /* --- লগইন গেটের জন্য অপেক্ষা (v2.2.0 Phase C) ---
     Firebase Auth-এর স্থায়ী সেশন (persistence) ফিরে আসা পর্যন্ত অপেক্ষা
     করে। onAuthStateChanged-এর প্রথম ইভেন্টই সিদ্ধান্তমূলক — SDK
     persistence পুনরুদ্ধার শেষ করেই প্রথমবার ডাকে, তাই প্রথম ইভেন্টে
     user থাকলে তিনি লগইন করা, null হলে এই ডিভাইসে কোনো সেশন নেই।
     ফেরায় { user, sdkFailed, timedOut }। SDK লোডই না হলে (CDN-এ নেট
     নেই / কনফিগ নেই) sdkFailed=true। ইভেন্ট কখনো না এলে timeout-এ
     user=null, timedOut=true — তখন app.js লোকাল ফ্ল্যাগ দেখে সিদ্ধান্ত
     নেয়। */
  function waitForAuthUser(modules, timeoutMs) {
    const timeout = timeoutMs || 8000;
    return new Promise(resolve => {
      let done = false, unsub = null;
      const finish = v => { if (!done) { done = true; resolve(v); } };
      const timer = setTimeout(() => {
        try { if (unsub) unsub(); } catch (e) { /* ignore */ }
        finish({ user: null, sdkFailed: false, timedOut: true });
      }, timeout);
      ensureAuth(modules).then(a => {
        unsub = _authMod.onAuthStateChanged(a, user => {
          clearTimeout(timer);
          try { if (unsub) unsub(); } catch (e) { /* ignore */ }
          finish({ user: user ? { uid: user.uid, email: user.email || '' } : null, sdkFailed: false, timedOut: false });
        });
      }).catch(() => {
        clearTimeout(timer);
        finish({ user: null, sdkFailed: true, timedOut: false });
      });
    });
  }

  return {
    SDK_VERSION, isConfigured, createAdapter,
    SYNC_COLLECTIONS, APPEND_ONLY_COLLECTIONS, isAppendOnlyCollection,
    formatCustCode, formatCampNumber,
    validateCredentials, authErrorKey, getCurrentUser, onAuthChanged,
    register, login, logout, sendPasswordReset,
    loginWithGoogle, linkWithGoogle, linkGoogleWithPendingCredential,
    fetchSignInMethods, handleGoogleRedirectResult, waitForAuthUser,
    getGoogleAccessToken, hasGoogleAccessToken, clearGoogleAccessToken, isDriveTokenMissing,
    describeNativeGoogleError, requestDriveToken, reauthGoogleForDrive, refreshDriveToken,
    trySilentGoogleReauth, // v2.5.8 (item 43): PC silent re-auth (prompt:none)
    _setGoogleAccessTokenForTest, DRIVE_SCOPE, DRIVE_FILE_SCOPE, DRIVE_FULL_SCOPE, // v2.4.4: full drive scope exported too (bridge needs it)
    // v2.3.3 (A/B): নেটিভ Google লগইন + আপডেটের পর আবার লগইন।
    GOOGLE_WEB_CLIENT_ID, GOOGLE_SCOPES,
    getNativeGoogleAuthPlugin, isNativeGoogleAuthAvailable,
    loginWithGoogleNative, linkWithGoogleNative,
    shouldForceRelogin, readLastVersionCode, writeLastVersionCode,
    LAST_VERSION_CODE_KEY, _setGoogleWebClientIdForTest,
    decideGate, readLocalAuthFlag, writeLocalAuthFlag, clearLocalAuthFlag,
    wasDeviceRegistered, markDeviceRegistered, clearDeviceRegisteredFlag,
    readDeviceLastWrite, writeDeviceLastWrite,
    shouldWriteDevice, deviceRecord, sanitizeForFirestore, sortDevices, isDeviceRemoved,
    isCapacitorEnv, DEVICE_WRITE_THROTTLE_MS,
    AUTH_FLAG_KEY, AUTH_FLAG_EMAIL_KEY, DEVICE_REGISTERED_KEY, DEVICE_LAST_WRITE_KEY
  };
});
