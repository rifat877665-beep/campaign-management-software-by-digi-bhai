'use strict';
/* Campaign Management Software by Digi Bhai — স্টোরেজ স্তর (store.js)
   Electron থাকলে window.api (main.js → data.json) ব্যবহার করে, না থাকলে
   (Capacitor / ফোন / ব্রাউজার) localStorage ব্যবহার করে।
   ডাটার আকার v1 এর মতোই: { version, settings, customers, tx, fund }
   + শুধু যোগ করা sync মেটাডাটা (db.syncMeta)। পুরনো .itcb ব্যাকআপ ও
   পুরনো data.json আগের মতোই রিস্টোর হয় — v1 সামঞ্জস্য ভাঙা হয় না। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Store = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LS_KEY = 'cmsdb_v2';
  const LS_META_KEY = 'cmsdb_v2_meta';

  function hasElectronApi() {
    return typeof window !== 'undefined' && window.api && typeof window.api.load === 'function';
  }
  function hasCapacitor() {
    return typeof window !== 'undefined' && !!window.Capacitor;
  }

  function deviceId() {
    // প্রতি ডিভাইসে একবার তৈরি হয়ে স্থায়ীভাবে থাকে (সিঙ্কে ডিভাইস চেনার জন্য)।
    try {
      let id = null;
      if (typeof localStorage !== 'undefined') id = localStorage.getItem('cms_device_id');
      if (!id) {
        id = 'dev-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
        if (typeof localStorage !== 'undefined') localStorage.setItem('cms_device_id', id);
      }
      return id;
    } catch (e) { return 'dev-' + Date.now().toString(36); }
  }

  function defaultSyncMeta() {
    return {
      deviceId: deviceId(),
      deviceName: '',
      outbox: [],          // বদলানো রেকর্ডের আইডি: [{type, id, updatedAt}]
      tombstones: [],      // মুছে ফেলা রেকর্ড: [{type, id, deletedAt}]
      lastSyncAt: null,    // ISO string বা null
      lastPulledAt: null
    };
  }

  function ensureSyncMeta(db) {
    if (!db.syncMeta || typeof db.syncMeta !== 'object') db.syncMeta = defaultSyncMeta();
    const m = db.syncMeta;
    if (!m.deviceId) m.deviceId = deviceId();
    if (!Array.isArray(m.outbox)) m.outbox = [];
    if (!Array.isArray(m.tombstones)) m.tombstones = [];
    return m;
  }

  /* রেকর্ডে updatedAt বসানো — সিঙ্কের last-write-wins মার্জের ভিত্তি। */
  function stampRecord(rec) {
    if (rec && typeof rec === 'object') rec.updatedAt = new Date().toISOString();
    return rec;
  }

  async function load() {
    if (hasElectronApi()) {
      const r = await window.api.load();
      return { db: r.db || null, dataPath: r.dataPath || '', backupDir: r.backupDir || '', platform: 'electron' };
    }
    try {
      const raw = localStorage.getItem(LS_KEY);
      const meta = JSON.parse(localStorage.getItem(LS_META_KEY) || 'null');
      return {
        db: raw ? JSON.parse(raw) : null,
        dataPath: 'localStorage (this device)',
        backupDir: '',
        platform: hasCapacitor() ? 'capacitor' : 'web',
        meta: meta
      };
    } catch (e) {
      return { db: null, dataPath: '', backupDir: '', platform: 'web', loadError: e.message };
    }
  }

  async function save(db) {
    if (hasElectronApi()) { await window.api.save(db); return true; }
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(db));
      return true;
    } catch (e) { throw new Error('localStorage save failed: ' + e.message); }
  }

  /* .itcb ব্যাকআপ ডাউনলোড (ফোন/ওয়েব) — Electron হলে main.js এর ডায়ালগ ব্যবহৃত হয়। */
  function downloadBackup(envelopeText, filename) {
    const blob = new Blob([envelopeText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
  }

  function downloadCsv(name, text) {
    const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
  }

  /* ব্যাকআপ ফাইল পড়া (ফোন/ওয়েব) — <input type=file> থেকে পাওয়া File অবজেক্ট নেয়। */
  function readFileText(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(new Error('Could not read file'));
      r.readAsText(file);
    });
  }

  return {
    LS_KEY, hasElectronApi, hasCapacitor, deviceId, defaultSyncMeta, ensureSyncMeta,
    stampRecord, load, save, downloadBackup, downloadCsv, readFileText
  };
});
