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

  /* v2.3.0 Phase 1 (Q2): dollarPurchases সাধারণ কালেকশনের মতোই সিঙ্ক হয়
     (outbox / merge / tombstone) — fund-এর মতোই। অডিট লগ এখানে নেই:
     সেটা কখনো db-তে ঢোকে না, তাই কখনো সিঙ্কেও যায় না। */
  /* v2.5.5 — 'profit' কালেকশন আর সিঙ্ক হয় না: Additional Profit
     এখন Completed অর্ডার থেকে live derived হয়, db.profit লেজার
     তুলে দেওয়া হয়েছে (core.js ensure() পুরনো লেজার মুছে দেয়)।
     পুরনো ডিভাইসের (v2.5.4) Profit সারি ক্লাউডে থাকলেও এখানে
     আর টানা হয় না — সেগুলো কখনো পড়া হয় না। */
  const COLLECTIONS = ['customers', 'tx', 'fund', 'fundCredit', 'dollarPurchases'];
  const STATUS = { OFFLINE: 'offline', SYNCED: 'synced', SYNCING: 'syncing', ERROR: 'error', CLOUD_OFF: 'cloud-off' };

  function nowISO() { return new Date().toISOString(); }

  function isOnline() {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') return navigator.onLine;
    return true;
  }

  /* একটি রেকর্ড বদলালে outbox-এ তোলা (ডিডুপ: একই রেকর্ড একবারই থাকে)।
     v2.7.3 — deletedFields (ঐচ্ছিক): যেসব ফিল্ড রেকর্ড থেকে মুছে ফেলা
     হয়েছে, সেগুলোর নাম — outbox এন্ট্রিতে রাখা হয় (রেকর্ডে নয়), যাতে
     push() সেগুলোর জন্য deleteField() সেন্টিনেল লিখতে পারে। সাধারণ
     `delete rec.field` Firestore-এর {merge:true} push-এ কখনো পৌঁছায়
     না (লেখা ডকুমেন্টে ফিল্ডটি নেই বলে merge আগের মানই রেখে দেয় —
     carriedIn বাগ, 10 Dec 2026)। */
  function markChanged(db, type, id, deletedFields) {
    if (!db.syncMeta) db.syncMeta = { deviceId: '', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null };
    const m = db.syncMeta;
    if (!Array.isArray(m.outbox)) m.outbox = [];
    const rec = (db[type] || []).find(r => r.id === id);
    if (rec) rec.updatedAt = nowISO();
    const at = (rec && rec.updatedAt) || nowISO();
    let ex = m.outbox.find(o => o.type === type && o.id === id);
    if (ex) ex.updatedAt = at; else { ex = { type, id, updatedAt: at }; m.outbox.push(ex); }
    if (Array.isArray(deletedFields) && deletedFields.length) {
      if (!Array.isArray(ex.deletedFields)) ex.deletedFields = [];
      for (const f of deletedFields) if (typeof f === 'string' && f && !ex.deletedFields.includes(f)) ex.deletedFields.push(f);
    }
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

  /* outbox থেকে push-এর জন্য বদলানো রেকর্ডগুলো তোলা। v2.7.3 —
     deletedFields থাকলে চেঞ্জে বয়ে নেওয়া হয় (push সেগুলোকে
     deleteField() সেন্টিনেলে বদলায়)। */
  function pendingChanges(db) {
    const m = db.syncMeta || {};
    const out = [];
    for (const o of (m.outbox || [])) {
      const rec = (db[o.type] || []).find(r => r.id === o.id);
      if (rec) {
        const ch = { type: o.type, record: rec };
        if (Array.isArray(o.deletedFields) && o.deletedFields.length) ch.deletedFields = o.deletedFields.slice();
        out.push(ch);
      }
    }
    return { changes: out, tombstones: (m.tombstones || []).slice() };
  }

  function clearOutbox(db, pushedIds) {
    const m = db.syncMeta || {};
    const done = new Set((pushedIds || []).map(p => p.type + ':' + p.id));
    m.outbox = (m.outbox || []).filter(o => !done.has(o.type + ':' + o.id));
    return m.outbox.length;
  }

  /* রিস্টোর / মেরামতের পর সব রেকর্ড আবার আপলোডের জন্য চিহ্নিত করা।
     markChanged-এর মতো নয় — রেকর্ডের updatedAt বদলানো হয় না, যাতে
     ক্লাউডের নতুন সংস্করণের সঙ্গে last-write-wins মার্জ সঠিক থাকে।
     সঙ্গে lastPulledAt ও lastSyncAt শূন্য করা হয়, যাতে পরের pull পুরো হয়
     আর ব্যাকআপ থেকে আসা পুরনো "সিঙ্ক হয়েছে" সময় আর কখনো না দেখায় —
     পুরো সিঙ্ক আসলেই শেষ না হওয়া পর্যন্ত অবস্থা syncing/pending থাকবে। */
  function queueAll(db) {
    if (!db.syncMeta) db.syncMeta = { deviceId: '', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null };
    const m = db.syncMeta;
    if (!Array.isArray(m.outbox)) m.outbox = [];
    let queued = 0;
    for (const type of COLLECTIONS) {
      for (const rec of (db[type] || [])) {
        if (!rec || rec.id == null) continue;
        if (m.outbox.some(o => o.type === type && o.id === rec.id)) continue;
        m.outbox.push({ type, id: rec.id, updatedAt: rec.updatedAt || '' });
        queued++;
      }
    }
    m.lastPulledAt = null;
    m.lastSyncAt = null;
    pruneOutbox(db);
    return { queued, pending: m.outbox.length };
  }

  /* outbox থেকে সেই এন্ট্রি ছেঁটে ফেলা, যার রেকর্ড আর লোকাল db-তে নেই
     (যেমন ক্লাউডের tombstone-এ মুছে যাওয়া রেকর্ড) — নইলে পিল চিরকাল
     "N টি বাকি" দেখাত। */
  function pruneOutbox(db) {
    const m = db.syncMeta || {};
    if (!Array.isArray(m.outbox)) return 0;
    const before = m.outbox.length;
    m.outbox = m.outbox.filter(o => (db[o.type] || []).some(r => r.id === o.id));
    return before - m.outbox.length;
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
    /* কঠোর নিয়ম (v2.1.4): "সিঙ্ক হয়েছে" শুধু তখনই, যখন একটি সিঙ্ক চক্র
       আসলেই সম্পন্ন হয়েছে (lastSyncAt আছে) — কখনো সিঙ্ক না হলে (নতুন
       লগইন/ইনস্টল) "সিঙ্ক হচ্ছে" দেখাবে, "সিঙ্ক হয়েছে" নয়। */
    if (!m.lastSyncAt) return { state: STATUS.SYNCING, pending: 0, lastSyncAt: null, online: true };
    return { state: STATUS.SYNCED, pending: 0, lastSyncAt: m.lastSyncAt || null, online: true };
  }

  /* মূল সিঙ্ক চক্র: push (outbox) → pull (সেই সময়ের পরের পরিবর্তন) → মার্জ।
     adapter না থাকলে বা অফলাইন থাকলে কিছুই করে না — false ফেরায়। */
  async function syncNow(db, adapter) {
    if (!adapter || !adapter.isConfigured || !adapter.isConfigured()) return { ok: false, reason: 'cloud-off' };
    if (!isOnline()) return { ok: false, reason: 'offline' };
    const m = db.syncMeta || {};
    /* পুরো চক্র বাকি থাকলে (রিস্টোর/মেরামতের পর: lastPulledAt শূন্য +
       outbox ভরা) আগে পুরো pull — নইলে পুরনো লোকাল কপি push-এ ক্লাউডের
       নতুন এডিট মুছে দিতে পারত। pull ব্যর্থ হলে push না করে থেমে যাওয়া হয়। */
    if (!m.lastPulledAt && (m.outbox || []).length > 0) {
      const first = await adapter.pull(null);
      if (first && (first.customers || first.tx || first.fund || first.settings)) {
        mergeDb(db, first);
        pruneOutbox(db);
      }
    }
    const since = m.lastPulledAt || null;
    const pending = pendingChanges(db);
    let pushRes = null;
    if (pending.changes.length || pending.tombstones.length) {
      pushRes = await adapter.push(pending.changes, pending.tombstones);
      clearOutbox(db, pending.changes.map(c => ({ type: c.type, id: c.record.id })));
    }
    const remote = await adapter.pull(since);
    if (remote && (remote.customers || remote.tx || remote.fund || remote.settings)) {
      mergeDb(db, remote);
    }
    const now = nowISO();
    m.lastSyncAt = now; m.lastPulledAt = now;
    /* v2.7.3 — push-এ ফিল্ড মুছে দেওয়া হয়ে থাকলে (deleteField
       সেন্টিনেল) সেটা ফেরত দেওয়া হয়, যাতে কলার অডিট করতে পারে। */
    return { ok: true, pulled: !!(remote && (remote.customers || []).length + (remote.tx || []).length + (remote.fund || []).length), fieldDeletions: (pushRes && pushRes.fieldDeletions) || [] };
  }

  return {
    COLLECTIONS, STATUS, nowISO, isOnline, markChanged, markDeleted,
    mergeCollection, mergeDb, pendingChanges, clearOutbox, queueAll, pruneOutbox, getStatus, syncNow
  };
});
