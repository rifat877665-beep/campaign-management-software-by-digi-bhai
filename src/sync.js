'use strict';
/* Campaign Management Software by Digi Bhai — লোকাল-ফার্স্ট সিঙ্ক ইঞ্জিন (sync.js)
   নীতি (সৎভাবে):
   - অফলাইনে অ্যাপ পুরোপুরি চলে; প্রতিটি পরিবর্তন প্রথমে এই ডিভাইসে সংরক্ষিত হয়।
   - বদলানো রেকর্ডের আইডি outbox-এ জমা হয়; ইন্টারনেট পেলে push/pull হয়।
   - মার্জ নিয়ম: প্রতি রেকর্ডে last-write-wins (updatedAt নতুন যেটা, সেটাই জেতে)।
   - মুছে ফেলা রেকর্ড tombstone হয়ে থাকে, যাতে অন্য ডিভাইসেও মুছে যায়।
   - ক্লাউড (Firebase) সেটআপ না থাকলে স্ট্যাটাস 'cloud-off' — অ্যাপ কখনো
     সিঙ্ক হয়েছে বলে ভান করে না।
   এই ফাইলে কোনো Firebase কোড নেই — অ্যাডাপ্টার আলাদা (sync-firebase.js),
   sync.js শুধু অ্যাডাপ্টারের ইন্টারফেস জানে: { push, pull, subscribe, isConfigured } */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sync = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const COLLECTIONS = ['customers', 'tx', 'fund'];
  const STATUS = { OFFLINE: 'offline', SYNCED: 'synced', SYNCING: 'syncing', ERROR: 'error', CLOUD_OFF: 'cloud-off' };

  function nowISO() { return new Date().toISOString(); }

  function isOnline() {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') return navigator.onLine;
    return true;
  }

  /* একটি রেকর্ড বদলালে outbox-এ তোলা (ডিডুপ: একই রেকর্ড একবারই থাকে)। */
  function markChanged(db, type, id) {
    if (!db.syncMeta) db.syncMeta = { deviceId: '', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null };
    const m = db.syncMeta;
    if (!Array.isArray(m.outbox)) m.outbox = [];
    const rec = (db[type] || []).find(r => r.id === id);
    if (rec) rec.updatedAt = nowISO();
    const at = (rec && rec.updatedAt) || nowISO();
    const ex = m.outbox.find(o => o.type === type && o.id === id);
    if (ex) ex.updatedAt = at; else m.outbox.push({ type, id, updatedAt: at });
    return m.outbox.length;
  }

  function markDeleted(db, type, id) {
    if (!db.syncMeta) db.syncMeta = { deviceId: '', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null };
    const m = db.syncMeta;
    if (!Array.isArray(m.tombstones)) m.tombstones = [];
    if (!Array.isArray(m.outbox)) m.outbox = [];
    m.outbox = m.outbox.filter(o => !(o.type === type && o.id === id));
    const ex = m.tombstones.find(o => o.type === type && o.id === id);
    if (ex) ex.deletedAt = nowISO();
    else m.tombstones.push({ type, id, deletedAt: nowISO() });
    return m.tombstones.length;
  }

  /* একই কালেকশনের দুই পক্ষের রেকর্ড মার্জ: updatedAt নতুনটা জেতে।
     মুছে ফেলা (tombstone) থাকলে সেটা জেতে, যদি না রেকর্ডটি tombstone-এর পরে বদলে থাকে। */
  function mergeCollection(local, remote, tombstones) {
    const byId = new Map();
    for (const r of (local || [])) byId.set(r.id, { ...r });
    for (const r of (remote || [])) {
      const cur = byId.get(r.id);
      if (!cur) { byId.set(r.id, { ...r }); continue; }
      const lt = cur.updatedAt || '', rt = r.updatedAt || '';
      if (rt > lt) byId.set(r.id, { ...r });
    }
    for (const t of (tombstones || [])) {
      const cur = byId.get(t.id);
      if (cur && (cur.updatedAt || '') <= (t.deletedAt || '')) byId.delete(t.id);
    }
    return Array.from(byId.values());
  }

  /* পুরো ডাটাবেজ মার্জ: রিমোট রেকর্ড + রিমোট tombstone প্রয়োগ করে।
     সেটিংস মার্জ হয় না (প্রতি ডিভাইসের নিজের সেটিংস থাকে — ভাষা/থিম/ডিভাইসের নাম),
     শুধু রেট/মার্জিনের মতো ব্যবসায়িক সেটিংস নতুন updatedAt থাকলে নেওয়া হয়। */
  function mergeDb(localDb, remoteDb) {
    const out = localDb;
    const remoteTomb = (remoteDb.syncMeta && remoteDb.syncMeta.tombstones) || [];
    const localTomb = (localDb.syncMeta && localDb.syncMeta.tombstones) || [];
    for (const col of COLLECTIONS) {
      out[col] = mergeCollection(localDb[col] || [], remoteDb[col] || [], remoteTomb);
      // নিজের tombstone-ও রিমোটের নতুন রেকর্ডে প্রয়োগ করি
      out[col] = mergeCollection(out[col], [], localTomb);
    }
    if (remoteDb.settings && remoteDb.settings._updatedAt &&
        (!localDb.settings._updatedAt || remoteDb.settings._updatedAt > localDb.settings._updatedAt)) {
      const keep = { language: localDb.settings.language, theme: localDb.settings.theme, deviceName: localDb.settings.deviceName };
      out.settings = { ...localDb.settings, ...remoteDb.settings, ...keep };
    }
    // tombstone একত্র করা
    const seen = new Map();
    for (const t of [...localTomb, ...remoteTomb]) {
      const k = t.type + ':' + t.id;
      if (!seen.has(k) || (t.deletedAt || '') > (seen.get(k).deletedAt || '')) seen.set(k, t);
    }
    if (!out.syncMeta) out.syncMeta = {};
    out.syncMeta.tombstones = Array.from(seen.values());
    return out;
  }

  /* outbox থেকে push-এর জন্য বদলানো রেকর্ডগুলো তোলা। */
  function pendingChanges(db) {
    const m = db.syncMeta || {};
    const out = [];
    for (const o of (m.outbox || [])) {
      const rec = (db[o.type] || []).find(r => r.id === o.id);
      if (rec) out.push({ type: o.type, record: rec });
    }
    return { changes: out, tombstones: (m.tombstones || []).slice() };
  }

  function clearOutbox(db, pushedIds) {
    const m = db.syncMeta || {};
    const done = new Set((pushedIds || []).map(p => p.type + ':' + p.id));
    m.outbox = (m.outbox || []).filter(o => !done.has(o.type + ':' + o.id));
    return m.outbox.length;
  }

  function getStatus(db, adapter, syncing, lastError) {
    const m = (db && db.syncMeta) || {};
    const pending = (m.outbox || []).length;
    if (!adapter || !adapter.isConfigured || !adapter.isConfigured()) {
      return { state: STATUS.CLOUD_OFF, pending, lastSyncAt: m.lastSyncAt || null, online: isOnline() };
    }
    if (syncing) return { state: STATUS.SYNCING, pending, lastSyncAt: m.lastSyncAt || null, online: isOnline() };
    if (lastError) return { state: STATUS.ERROR, pending, lastSyncAt: m.lastSyncAt || null, online: isOnline(), error: lastError };
    if (!isOnline()) return { state: STATUS.OFFLINE, pending, lastSyncAt: m.lastSyncAt || null, online: false };
    if (pending > 0) return { state: 'pending-' + pending, pending, lastSyncAt: m.lastSyncAt || null, online: true };
    return { state: STATUS.SYNCED, pending: 0, lastSyncAt: m.lastSyncAt || null, online: true };
  }

  /* মূল সিঙ্ক চক্র: push (outbox) → pull (সেই সময়ের পরের পরিবর্তন) → মার্জ।
     adapter না থাকলে বা অফলাইন থাকলে কিছুই করে না — false ফেরায়। */
  async function syncNow(db, adapter) {
    if (!adapter || !adapter.isConfigured || !adapter.isConfigured()) return { ok: false, reason: 'cloud-off' };
    if (!isOnline()) return { ok: false, reason: 'offline' };
    const m = db.syncMeta || {};
    const since = m.lastPulledAt || null;
    const pending = pendingChanges(db);
    if (pending.changes.length || pending.tombstones.length) {
      await adapter.push(pending.changes, pending.tombstones);
      clearOutbox(db, pending.changes.map(c => ({ type: c.type, id: c.record.id })));
    }
    const remote = await adapter.pull(since);
    if (remote && (remote.customers || remote.tx || remote.fund || remote.settings)) {
      mergeDb(db, remote);
    }
    const now = nowISO();
    m.lastSyncAt = now; m.lastPulledAt = now;
    return { ok: true, pulled: !!(remote && (remote.customers || []).length + (remote.tx || []).length + (remote.fund || []).length) };
  }

  return {
    COLLECTIONS, STATUS, nowISO, isOnline, markChanged, markDeleted,
    mergeCollection, mergeDb, pendingChanges, clearOutbox, getStatus, syncNow
  };
});
