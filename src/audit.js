'use strict';
/* Campaign Management Software by Digi Bhai — সাধারণ অডিট লগ (v2.3.0 Phase 1 — Q3)
   MCP-শুধু লগ (audit.log) থেকে সাধারণ লগ: অ্যাপের প্রতিটি পরিবর্তন
   (কাস্টমার / লেনদেন / ফান্ড / ডলার কেনা / সেটিংস / রিস্টোর / ইমপোর্ট)
   এখানে লেখা হয় — timestamp, device, action, before/after সংক্ষেপ।
   LOCAL-ONLY (প্রুফের মতো): কখনো db-তে ঢোকে না, কখনো সিঙ্ক/ব্যাকআপে
   যায় না, কখনো গোপন কিছু (পাসওয়ার্ড/টোকেন) লেখা হয় না।
   - Electron: main.js-এর audit.log ফাইল — MCP এন্ট্রিও একই ফাইলে, তাই
     একটাই লগ (IPC: audit:append / audit:list / audit:clear)।
   - Capacitor/ওয়েব: আলাদা localStorage key `cmsdb_audit_v1`
     (db-র `cmsdb_v2` key থেকে সম্পূর্ণ আলাদা)।
   - Node/টেস্ট: ইন-মেমরি ব্যাকএন্ড (setBackend দিয়ে বদলানো যায়)।
   লগ শুধু পড়া যায় — UI থেকে কখনো এডিট/ডিলিট নয়; একমাত্র মুছে ফেলা
   Delete-all-data-তে (Audit.clear), যা সবকিছু মুছে ফেলে।
   এই মডিউলে শুধু pure/storage লজিক — কোনো গণিত নেই, core.js ছোঁয়া হয়নি। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Audit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LS_KEY = 'cmsdb_audit_v1'; // db-র key (cmsdb_v2) থেকে আলাদা — ইচ্ছাকৃত
  var MAX_ENTRIES = 500;         // লগের সর্বোচ্চ দৈর্ঘ্য (পুরনো এন্ট্রি ছেঁটে যায়)
  var LIST_DEFAULT = 50;         // viewer-এ একবারে কয়টি দেখায়

  function nowISO() { return new Date().toISOString(); }
  function cleanStr(v, max) {
    var s = (v == null ? '' : String(v)).replace(/[\x00-\x1f\x7f]/g, ' ').trim();
    return s.length > max ? s.slice(0, max) : s;
  }

  /* একটি এন্ট্রি: শুধু এই ৪টি ফিল্ড — কোনো গোপন কিছু কখনো এখানে আসে না। */
  function createEntry(action, summary, device) {
    return {
      ts: nowISO(),
      device: cleanStr(device || '', 64),
      action: cleanStr(action || '', 64),
      summary: cleanStr(summary || '', 500)
    };
  }

  /* ---------- ব্যাকএন্ড ---------- */
  function memoryBackend() {
    var entries = [];
    return {
      append: function (e) {
        entries.push(e);
        if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
        return Promise.resolve(true);
      },
      list: function (n) {
        var k = n && n > 0 ? n : LIST_DEFAULT;
        return Promise.resolve(entries.slice(-k).reverse()); // নতুন আগে
      },
      clear: function () { entries = []; return Promise.resolve(true); },
      _entries: function () { return entries.slice(); } // শুধু টেস্টের জন্য
    };
  }

  function localStorageBackend(storage) {
    function read() {
      try {
        var raw = storage.getItem(LS_KEY);
        var arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
      } catch (e) { return []; }
    }
    function write(arr) {
      try { storage.setItem(LS_KEY, JSON.stringify(arr)); } catch (e) { /* ভরে গেলে পুরনোটা ছেঁটে আবার চেষ্টা */ try { storage.setItem(LS_KEY, JSON.stringify(arr.slice(-100))); } catch (e2) { /* উপেক্ষা */ } }
    }
    return {
      append: function (e) {
        var arr = read();
        arr.push(e);
        if (arr.length > MAX_ENTRIES) arr.splice(0, arr.length - MAX_ENTRIES);
        write(arr);
        return Promise.resolve(true);
      },
      list: function (n) {
        var k = n && n > 0 ? n : LIST_DEFAULT;
        return Promise.resolve(read().slice(-k).reverse()); // নতুন আগে
      },
      clear: function () { try { storage.removeItem(LS_KEY); } catch (e) { /* উপেক্ষা */ } return Promise.resolve(true); }
    };
  }

  /* Electron: main process-এর audit.log — window.api.audit (preload.js)। */
  function electronBackend(api) {
    return {
      append: function (e) { return Promise.resolve(api.audit.append(e)); },
      list: function (n) {
        var k = n && n > 0 ? n : LIST_DEFAULT;
        return Promise.resolve(api.audit.list(k)).then(function (rows) {
          return (Array.isArray(rows) ? rows : []).slice(-k).reverse(); // নতুন আগে
        });
      },
      clear: function () { return Promise.resolve(api.audit.clear()); }
    };
  }

  function detectBackend() {
    try {
      if (typeof window !== 'undefined' && window.api && window.api.audit) return electronBackend(window.api);
    } catch (e) { /* নিচে দেখা হবে */ }
    try {
      if (typeof localStorage !== 'undefined' && localStorage) return localStorageBackend(localStorage);
    } catch (e) { /* নিচে দেখা হবে */ }
    return memoryBackend();
  }

  var backend = null;
  function getBackend() {
    if (!backend) backend = detectBackend();
    return backend;
  }

  /* কেন্দ্রীয় লেখা: ব্যর্থ হলেও অ্যাপ কখনো থামবে না। */
  function record(action, summary, device) {
    try {
      return Promise.resolve(getBackend().append(createEntry(action, summary, device))).catch(function () { /* উপেক্ষা */ });
    } catch (e) { return Promise.resolve(false); }
  }
  function list(n) {
    try {
      return Promise.resolve(getBackend().list(n)).catch(function () { return []; });
    } catch (e) { return Promise.resolve([]); }
  }
  function clear() {
    try {
      return Promise.resolve(getBackend().clear()).catch(function () { /* উপেক্ষা */ });
    } catch (e) { return Promise.resolve(false); }
  }
  /* টেস্ট/হুকের জন্য ব্যাকএন্ড বদলানো (প্রোডাকশন কোড কখনো ডাকে না)। */
  function setBackend(b) { backend = b || null; }

  return {
    LS_KEY, MAX_ENTRIES, LIST_DEFAULT,
    createEntry, record, list, clear, setBackend,
    memoryBackend, localStorageBackend, electronBackend
  };
});
