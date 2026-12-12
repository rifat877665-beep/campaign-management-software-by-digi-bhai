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
  /* Phase 2 (Spec §2.3, D3): five append-only collections sync alongside
     the legacy ones. They merge by UNION, never last-write-wins: a
     financial/audit record is never overwritten or tombstone-deleted;
     corrections are new linked records. Same id + different content is
     a visible conflict (syncMeta.appendOnlyConflicts), never a silent
     overwrite. The only in-place transitions allowed are deposit
     supersession (status/supersededByDepositId) and unmatched-expense
     resolution (status, assigned/resolved fields, auditEventIds)
     with every receipt/financial field byte-identical. */
  const APPEND_ONLY_COLLECTIONS = ['deposits', 'expenseEvents', 'expenseAllocations', 'unmatchedExpenses', 'auditEvents'];
  const COLLECTIONS = ['customers', 'tx', 'fund', 'fundCredit', 'dollarPurchases', 'deposits', 'expenseEvents', 'expenseAllocations', 'unmatchedExpenses', 'auditEvents'];
  const STATUS = { OFFLINE: 'offline', SYNCED: 'synced', SYNCING: 'syncing', ERROR: 'error', CLOUD_OFF: 'cloud-off' };
  /* Settings counter/retired fields are display PROJECTIONS of
     meta/numbering + retiredNumbers/{code} only (Spec §2.2/§2.10) —
     never an allocation authority. Merge keeps them monotonic (max /
     union) so a stale device can never move a projection backward. */
  const PROJECTION_COUNTERS = ['nextCustomerNumber', 'nextCampaignNumber'];
  const TRANSITION_FIELDS = {
    deposits: ['status', 'supersededByDepositId'],
    unmatchedExpenses: ['status', 'assignedCampaignId', 'assignedExpenseEventId', 'resolvedAt', 'resolvedBy', 'resolutionNote', 'auditEventIds']
  };
  const VOLATILE_FIELDS = ['updatedAt', '_syncedAt'];
  /* v2.8.1 sync regression: PC + phone both executed the same bridge
     commands. Deterministic append-only ids (from idempotencyKey)
     were identical, but the creation stamp and the executing device
     differed per device, so the push pre-read saw "different
     content" and refused the WHOLE batch — the outbox stuck forever.
     For an idempotency-keyed (deterministic) record, createdAt / at /
     receivedAt (its creation stamp) and actor (which device happened
     to execute it) are execution metadata, not money content: they
     are volatile for identity. Unkeyed records keep them as content
     (a random-id record's stamp/actor are part of who it is). */
  const DETERMINISTIC_VOLATILE_FIELDS = ['createdAt', 'at', 'receivedAt', 'actor'];
  /* Auto-retry backoff after a failed/partial sync (v2.8.1): the pill
     must recover by itself once the cause clears — 30s, 1m, 2m, then
     5m cap. Pure so app.js and tests share one schedule. */
  const SYNC_RETRY_DELAYS_MS = [30 * 1000, 60 * 1000, 2 * 60 * 1000, 5 * 60 * 1000];
  function nextSyncRetryDelay(attempt) {
    const i = Math.max(0, Math.floor(+attempt || 0));
    return SYNC_RETRY_DELAYS_MS[Math.min(i, SYNC_RETRY_DELAYS_MS.length - 1)];
  }

  function nowISO() { return new Date().toISOString(); }
  function isAppendOnly(type) { return APPEND_ONLY_COLLECTIONS.includes(type); }
  function appendOnlyError(action, type, id) {
    const e = new Error('append-only-' + action + '-refused: ' + type + '/' + id +
      ' is append-only history and can never be deleted or overwritten; add a reversal/correction record instead');
    e.code = 'append-only-' + action + '-refused'; e.type = type; e.id = id;
    return e;
  }
  function stableStringify(v) {
    if (v === undefined) return 'undefined';
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
    return '{' + Object.keys(v).sort()
      .filter(k => v[k] !== undefined)
      .map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
  }
  /* Content identity of an append-only record: everything except the
     volatile sync stamps (and, when asked, the transition fields).
     v2.8.1: an idempotency-keyed record also omits its creation stamp
     and actor (see DETERMINISTIC_VOLATILE_FIELDS) — the same bridge
     command executed on PC and phone is the SAME record. The
     idempotencyKey itself stays in the key, so a same-id record with
     a different key still differs and conflicts. */
  function appendOnlyContentKey(rec, omitFields) {
    const omit = new Set([...VOLATILE_FIELDS, ...(omitFields || [])]);
    if (rec && typeof rec.idempotencyKey === 'string' && rec.idempotencyKey) {
      for (const f of DETERMINISTIC_VOLATILE_FIELDS) omit.add(f);
    }
    const copy = {};
    for (const k of Object.keys(rec || {})) if (!omit.has(k)) copy[k] = rec[k];
    return stableStringify(copy);
  }
  /* Same deterministic record? Same non-empty idempotencyKey AND same
     non-empty payloadHash: the payload hash covers the money fields
     (campaign/kind/amount/date for expense/deposit/allocation/
     unmatched; action/old/new/reason for audit), so equality means
     the same financial event even if a non-payload metadata field
     (e.g. lotSequence, totalBeforeUsd) diverged between the two
     executing devices. A differing hash is a genuine conflict. */
  function sameIdempotentRecord(a, b) {
    return !!(a && b &&
      typeof a.idempotencyKey === 'string' && a.idempotencyKey &&
      a.idempotencyKey === b.idempotencyKey &&
      typeof a.payloadHash === 'string' && a.payloadHash &&
      a.payloadHash === b.payloadHash);
  }
  /* v2.8.8: money identity, independent of execution metadata.
     The v2.8.7 live stuck batch (pending 23, first
     expenseEvents/expense-vaqfcy1s4303w) proved payloadHash alone
     is not enough: dual PC+phone execution can produce the same
     financial event with a different hash when a hash input is
     device-state-derived (expense delta from a differing
     totalBefore, audit oldValue, lotSequence-adjacent fields).
     Two same-id copies whose MONEY fields are identical are the
     same record — actor/createdAt/totalBefore/note/payloadHash
     differences are metadata, never a reason to stick the outbox.
     A differing money field is a genuine conflict (parked for
     review by syncNow, never blocking the rest of sync). */
  const MONEY_FIELDS = {
    deposits: ['campaignId', 'customerId', 'kind', 'date', 'paidBdt', 'marginPct', 'marginBdt', 'netBdt', 'rate', 'dollars', 'sourceCampaignId', 'sourceLotId', 'sourceDepositId', 'supersedesDepositId', 'reversesDepositId', 'adjustsDepositId'],
    expenseEvents: ['campaignId', 'customerId', 'date', 'kind', 'amountUsd', 'metaCampaignId', 'metaAdAccountId', 'metaDailyTotalUsd', 'dedupKey', 'reversesEventId', 'adjustsEventId'],
    expenseAllocations: ['expenseEventId', 'campaignId', 'depositLotId', 'kind', 'amountUsd', 'basisPaidBdt', 'basisMarginBdt', 'basisNetBdt'],
    unmatchedExpenses: ['expenseDate', 'amountUsd', 'metaCampaignId', 'metaAdAccountId', 'dedupKey', 'dailyTotalUsd', 'metaDailyTotalUsd'],
    auditEvents: ['action', 'entityType', 'entityId', 'customerId', 'campaignId', 'newValue']
  };
  function moneyValue(v) {
    if (v === undefined || v === null || v === '') return '';
    if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 10000) / 10000 : String(v);
    if (typeof v === 'object') return stableStringify(v);
    return String(v);
  }
  function moneySignature(type, rec) {
    const fields = MONEY_FIELDS[type];
    if (!fields || !rec) return null;
    const out = {};
    for (const f of fields) out[f] = moneyValue(rec[f]);
    return stableStringify(out);
  }
  function sameMoneyRecord(type, a, b) {
    if (!a || !b || !a.id || a.id !== b.id) return false;
    const ka = typeof a.idempotencyKey === 'string' ? a.idempotencyKey : '';
    const kb = typeof b.idempotencyKey === 'string' ? b.idempotencyKey : '';
    /* Both keyed but different keys = different claimed identity,
       even if the money happens to match — genuine review. One
       side unkeyed (legacy copy) may still reconcile on money. */
    if (ka && kb && ka !== kb) return false;
    const sa = moneySignature(type, a), sb = moneySignature(type, b);
    if (sa && sa === sb) return true;
    /* Set-total dual execution: the same command reached the same
       totalAfter on both devices, but amountUsd/totalBeforeUsd
       differ because the devices started from different totals.
       The money OUTCOME is identical and the record id is one, so
       it can never double-count. */
    if (type === 'expenseEvents' && /total/.test(String(a.kind || '')) && ka && ka === kb &&
        a.campaignId === b.campaignId && a.date === b.date && a.kind === b.kind &&
        String(a.metaCampaignId || '') === String(b.metaCampaignId || '') &&
        String(a.metaAdAccountId || '') === String(b.metaAdAccountId || '') &&
        String(a.dedupKey || '') === String(b.dedupKey || '') &&
        moneyValue(a.totalAfterUsd) !== '' &&
        moneyValue(a.totalAfterUsd) === moneyValue(b.totalAfterUsd)) return true;
    return false;
  }
  function transitionRank(type, rec) {
    if (type === 'deposits') return (rec.status && rec.status !== 'active') ? 1 : 0;
    if (type === 'unmatchedExpenses') return (rec.status && rec.status !== 'pending') ? 1 : 0;
    return 0;
  }
  function unionIds(a, b) {
    const out = [];
    for (const v of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
      const s = String(v); if (s && !out.includes(s)) out.push(s);
    }
    return out;
  }
  /* Decide how two same-id append-only records combine.
     Returns { action: 'same'|'transition'|'conflict', record, kept }
     where record is the deterministic display winner. 'transition'
     means one side is the allowed status progression of the other
     (receipt/financial fields identical); 'conflict' means the money
     content itself differs and a human must resolve it — both copies
     are preserved in the conflict entry by the caller. */
  function appendOnlyMergeDecision(type, local, remote) {
    const lt = local.updatedAt || '', rt = remote.updatedAt || '';
    const newer = rt > lt ? remote : local;
    if (appendOnlyContentKey(local) === appendOnlyContentKey(remote)) {
      return { action: 'same', record: { ...newer }, kept: newer === remote ? 'remote' : 'local' };
    }
    const tFields = TRANSITION_FIELDS[type] || [];
    if (tFields.length && appendOnlyContentKey(local, tFields) === appendOnlyContentKey(remote, tFields)) {
      const lr = transitionRank(type, local), rr = transitionRank(type, remote);
      if (lr !== rr) {
        const winner = rr > lr ? remote : local;
        const record = { ...winner, updatedAt: lt > rt ? lt : rt };
        if (type === 'unmatchedExpenses') record.auditEventIds = unionIds(local.auditEventIds, remote.auditEventIds);
        return { action: 'transition', record, kept: winner === remote ? 'remote' : 'local' };
      }
      /* Same rank: an unmatched record whose only difference is the
         audit-id list is still the same receipt — union the ids.
         v2.8.1: resolvedAt/resolvedBy are also execution metadata
         when BOTH devices resolved the same receipt the same way
         (same status + assignment) — that is one resolution, not a
         divergent one. A different status/assignment still conflicts
         below. */
      if (type === 'unmatchedExpenses' &&
          ['status', 'assignedCampaignId', 'assignedExpenseEventId', 'resolutionNote']
            .every(f => stableStringify(local[f]) === stableStringify(remote[f]))) {
        const record = { ...newer, auditEventIds: unionIds(local.auditEventIds, remote.auditEventIds) };
        return { action: 'transition', record, kept: newer === remote ? 'remote' : 'local' };
      }
    }
    /* v2.8.1: same id + same idempotencyKey + same payloadHash is the
       same financial event executed twice (PC + phone bridge) even
       if non-payload metadata diverged — never a conflict, never
       blocks sync. The winner keeps the progressed transition state
       first (a stale pending/active copy must not un-resolve), then
       the newer stamp. Checked AFTER the transition rules so a clean
       resolution/supersession still merges as a transition. */
    /* …but the payload hash is the CREATION payload: it does not
       cover the transition outcome. Two different resolutions of
       the same receipt (same rank, different status/assignment) or
       two different supersessions are genuine conflicts even with
       the same key+hash — never let the hash override them. */
    const outcomeFields = type === 'deposits' ? ['status', 'supersededByDepositId']
      : type === 'unmatchedExpenses' ? ['status', 'assignedCampaignId', 'assignedExpenseEventId'] : [];
    const divergentOutcome = outcomeFields.length &&
      transitionRank(type, local) === transitionRank(type, remote) &&
      outcomeFields.some(f => stableStringify(local[f]) !== stableStringify(remote[f]));
    if (!divergentOutcome && sameIdempotentRecord(local, remote)) {
      const lr = transitionRank(type, local), rr = transitionRank(type, remote);
      const winner = lr !== rr ? (rr > lr ? remote : local) : newer;
      const record = { ...winner, updatedAt: lt > rt ? lt : rt };
      if (type === 'unmatchedExpenses') record.auditEventIds = unionIds(local.auditEventIds, remote.auditEventIds);
      /* Rank differs = one side progressed: report 'transition' so
         the push layer writes the progressed copy (or skips the
         stale one) instead of skipping both as already-synced. */
      return { action: lr !== rr ? 'transition' : 'same', record, kept: winner === remote ? 'remote' : 'local' };
    }
    /* v2.8.8: identical money (see sameMoneyRecord) reconciles as
       the same record even when payloadHash/metadata diverged.
       Divergent transition outcome still conflicts above. */
    if (!divergentOutcome && sameMoneyRecord(type, local, remote)) {
      const lr = transitionRank(type, local), rr = transitionRank(type, remote);
      const winner = lr !== rr ? (rr > lr ? remote : local) : newer;
      const record = { ...winner, updatedAt: lt > rt ? lt : rt };
      if (type === 'unmatchedExpenses') record.auditEventIds = unionIds(local.auditEventIds, remote.auditEventIds);
      return { action: lr !== rr ? 'transition' : 'same', record, kept: winner === remote ? 'remote' : 'local' };
    }
    /* Deterministic winner (smaller content key) so every device
       displays the same record while the conflict stays visible. */
    const lk = appendOnlyContentKey(local), rk = appendOnlyContentKey(remote);
    const winner = lk <= rk ? local : remote;
    return {
      action: 'conflict',
      record: { ...winner, updatedAt: lt > rt ? lt : rt },
      kept: winner === remote ? 'remote' : 'local'
    };
  }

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
    /* Phase 2: field deletion on append-only history is an overwrite —
       refused loud, before anything is queued or re-stamped. */
    if (isAppendOnly(type) && Array.isArray(deletedFields) && deletedFields.length) {
      throw appendOnlyError('field-delete', type, id);
    }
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
    /* Phase 2 (D3): append-only records can never be tombstoned —
       refused loud, before outbox/tombstones are touched. */
    if (isAppendOnly(type)) throw appendOnlyError('delete', type, id);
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
     মুছে ফেলা (tombstone) থাকলে সেটা জেতে, যদি না রেকর্ডটি tombstone-এর পরে বদলে থাকে।
     Phase 2: append-only collections (type given) merge by union instead —
     see appendOnlyMergeDecision. The returned array carries a `.conflicts`
     list (same-id/different-content + refused tombstones) so callers can
     surface them; it is empty for legacy collections. */
  function mergeCollection(local, remote, tombstones, type) {
    const byId = new Map();
    const conflicts = [];
    for (const r of (local || [])) {
      if (!r || (isAppendOnly(type) && r.id == null)) continue;
      const cur = byId.get(r.id);
      if (!cur) { byId.set(r.id, { ...r }); continue; }
      /* Duplicate id inside one side: append-only keeps the decision
         rules (and reports a conflict); legacy keeps the last copy,
         exactly as before. */
      if (isAppendOnly(type)) {
        const d = appendOnlyMergeDecision(type, cur, r);
        byId.set(r.id, d.record);
        if (d.action === 'conflict') conflicts.push(conflictEntry(type, cur, r, d));
      } else byId.set(r.id, { ...r });
    }
    for (const r of (remote || [])) {
      if (!r || (isAppendOnly(type) && r.id == null)) continue;
      const cur = byId.get(r.id);
      if (!cur) { byId.set(r.id, { ...r }); continue; }
      if (isAppendOnly(type)) {
        const d = appendOnlyMergeDecision(type, cur, r);
        byId.set(r.id, d.record);
        if (d.action === 'conflict') conflicts.push(conflictEntry(type, cur, r, d));
        continue;
      }
      const lt = cur.updatedAt || '', rt = r.updatedAt || '';
      if (rt > lt) byId.set(r.id, { ...r });
    }
    for (const t of (tombstones || [])) {
      if (t.type && type && t.type !== type) continue;
      if (isAppendOnly(type) || isAppendOnly(t.type)) {
        /* A tombstone aimed at append-only history is refused and
           surfaced — the record stays. */
        conflicts.push({
          type: t.type || type, id: t.id, reason: 'append-only-tombstone-refused',
          deletedAt: t.deletedAt || '', detectedAt: nowISO()
        });
        continue;
      }
      const cur = byId.get(t.id);
      if (cur && (cur.updatedAt || '') <= (t.deletedAt || '')) byId.delete(t.id);
    }
    const out = Array.from(byId.values());
    out.conflicts = conflicts;
    return out;
  }
  /* v2.8.2: classify the accumulated appendOnlyConflicts for display.
     Entries are never deleted here. A 'duplicate' is the same
     financial event recorded by two devices (same idempotencyKey +
     payloadHash, or identical content once volatile stamps are
     ignored) — the money was counted once, the extra copy is only
     kept for review. Anything else is 'genuine' and still needs a
     human look. Tombstone-refused entries are genuine. */
  function classifyAppendOnlyConflicts(list) {
    const rows = Array.isArray(list) ? list : [];
    let duplicates = 0, genuine = 0;
    for (const c of rows) {
      const dup = !!(c && c.local && c.remote && c.reason !== 'append-only-tombstone-refused' &&
        (sameIdempotentRecord(c.local, c.remote) ||
         sameMoneyRecord(c.type, c.local, c.remote) ||
         appendOnlyContentKey(c.local) === appendOnlyContentKey(c.remote)));
      if (dup) duplicates++; else genuine++;
    }
    return { total: rows.length, duplicates, genuine };
  }
  function conflictEntry(type, local, remote, decision) {
    return {
      type, id: local.id, reason: 'append-only-content-conflict',
      kept: decision.kept, local: { ...local }, remote: { ...remote },
      detectedAt: nowISO()
    };
  }
  function conflictKey(c) {
    if (c.reason === 'append-only-tombstone-refused') return c.type + ':' + c.id + ':' + c.reason + ':' + (c.deletedAt || '');
    return c.type + ':' + c.id + ':' + c.reason + ':' +
      appendOnlyContentKey(c.local || {}) + '|' + appendOnlyContentKey(c.remote || {});
  }

  /* পুরো ডাটাবেজ মার্জ: রিমোট রেকর্ড + রিমোট tombstone প্রয়োগ করে।
     সেটিংস মার্জ হয় না (প্রতি ডিভাইসের নিজের সেটিংস থাকে — ভাষা/থিম/ডিভাইসের নাম),
     শুধু রেট/মার্জিনের মতো ব্যবসায়িক সেটিংস নতুন updatedAt থাকলে নেওয়া হয়। */
  function mergeDb(localDb, remoteDb) {
    const out = localDb;
    const remoteTomb = (remoteDb.syncMeta && remoteDb.syncMeta.tombstones) || [];
    const localTomb = (localDb.syncMeta && localDb.syncMeta.tombstones) || [];
    const conflicts = [];
    for (const col of COLLECTIONS) {
      out[col] = mergeCollection(localDb[col] || [], remoteDb[col] || [], remoteTomb, col);
      conflicts.push(...(out[col].conflicts || []));
      // নিজের tombstone-ও রিমোটের নতুন রেকর্ডে প্রয়োগ করি
      out[col] = mergeCollection(out[col], [], localTomb, col);
      conflicts.push(...(out[col].conflicts || []));
      delete out[col].conflicts;
    }
    if (!out.settings) out.settings = {};
    const localSettingsBefore = { ...out.settings };
    if (remoteDb.settings && remoteDb.settings._updatedAt &&
        (!localDb.settings._updatedAt || remoteDb.settings._updatedAt > localDb.settings._updatedAt)) {
      /* v2.8.7: keep only DEFINED local-only values — spreading
         deviceName: undefined over remote settings poisoned the next
         pushSettings (Firestore rejects undefined, sync stuck). */
      const keep = {};
      for (const k of ['language', 'theme', 'deviceName']) {
        if (localDb.settings[k] !== undefined) keep[k] = localDb.settings[k];
      }
      out.settings = { ...localDb.settings, ...remoteDb.settings, ...keep };
      if (out.settings.deviceName === undefined) out.settings.deviceName = '';
    }
    /* Phase 2: numbering projections in settings are display caches of
       meta/numbering + retiredNumbers/{code}, never the authority
       (Spec §2.2/§2.10). Whatever the settings LWW outcome, a stale
       projection must never move backward or un-retire a code. */
    const remoteSettings = remoteDb.settings || {};
    for (const k of PROJECTION_COUNTERS) {
      const lv = localSettingsBefore[k], rv = remoteSettings[k];
      const lOk = typeof lv === 'number' && Number.isFinite(lv);
      const rOk = typeof rv === 'number' && Number.isFinite(rv);
      if (lOk || rOk) out.settings[k] = Math.max(lOk ? lv : 0, rOk ? rv : 0);
    }
    /* v2.8.6 (research C4): bridge dedup ids are union-merged whatever
       the settings LWW outcome — a stale settings copy must never roll
       back executed command ids (a money command could run twice). */
    const localExec = localSettingsBefore.bridgeExecutedIds || [];
    const remoteExec = remoteSettings.bridgeExecutedIds || [];
    if ((Array.isArray(localExec) && localExec.length) || (Array.isArray(remoteExec) && remoteExec.length)) {
      out.settings.bridgeExecutedIds = unionIds(localExec, remoteExec).slice(-200);
    }
    const localRetired = localSettingsBefore.retiredCustomerCodes || [];
    const remoteRetired = remoteSettings.retiredCustomerCodes || [];
    if (Array.isArray(localRetired) && Array.isArray(remoteRetired) && (localRetired.length || remoteRetired.length)) {
      out.settings.retiredCustomerCodes = unionIds(localRetired, remoteRetired);
    }
    const localRetiredCamp = localSettingsBefore.retiredCampaignNumbers || [];
    const remoteRetiredCamp = remoteSettings.retiredCampaignNumbers || [];
    if (Array.isArray(localRetiredCamp) && Array.isArray(remoteRetiredCamp) && (localRetiredCamp.length || remoteRetiredCamp.length)) {
      out.settings.retiredCampaignNumbers = unionIds(localRetiredCamp, remoteRetiredCamp);
    }
    // tombstone একত্র করা — append-only tombstone কখনো রাখা/ছড়ানো হয় না
    const seen = new Map();
    for (const t of [...localTomb, ...remoteTomb]) {
      if (isAppendOnly(t.type)) continue;
      const k = t.type + ':' + t.id;
      if (!seen.has(k) || (t.deletedAt || '') > (seen.get(k).deletedAt || '')) seen.set(k, t);
    }
    if (!out.syncMeta) out.syncMeta = {};
    out.syncMeta.tombstones = Array.from(seen.values());
    /* Conflicts accumulate (deduped) until a human resolves them —
       a later merge that does not mention the record must not make an
       unresolved money conflict silently disappear. */
    const prevConflicts = Array.isArray(out.syncMeta.appendOnlyConflicts) ? out.syncMeta.appendOnlyConflicts : [];
    const byKey = new Map(prevConflicts.map(c => [conflictKey(c), c]));
    for (const c of conflicts) if (!byKey.has(conflictKey(c))) byKey.set(conflictKey(c), c);
    out.syncMeta.appendOnlyConflicts = Array.from(byKey.values());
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
    /* Append-only tombstones never enter a push payload (they are
       refused at markDeleted/merge; this is the last line of defence
       for a restored/legacy syncMeta that somehow contains one). */
    return { changes: out, tombstones: (m.tombstones || []).filter(t => !isAppendOnly(t.type)) };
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
    /* A restore must never resurrect an append-only deletion: such
       tombstones are dropped here (mergeDb also refuses them). */
    const tombBefore = Array.isArray(m.tombstones) ? m.tombstones.length : 0;
    if (Array.isArray(m.tombstones)) m.tombstones = m.tombstones.filter(t => !isAppendOnly(t.type));
    pruneOutbox(db);
    return { queued, pending: m.outbox.length, refusedTombstones: tombBefore - (m.tombstones || []).length };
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
    /* Phase 2: unresolved append-only conflicts ride along on every
       status so the UI can surface them; the state string itself is
       unchanged (existing pill mapping keeps working). */
    const appendOnlyConflicts = Array.isArray(m.appendOnlyConflicts) ? m.appendOnlyConflicts.length : 0;
    if (!adapter || !adapter.isConfigured || !adapter.isConfigured()) {
      return { state: STATUS.CLOUD_OFF, pending, appendOnlyConflicts, lastSyncAt: m.lastSyncAt || null, online: isOnline() };
    }
    if (syncing) return { state: STATUS.SYNCING, pending, appendOnlyConflicts, lastSyncAt: m.lastSyncAt || null, online: isOnline() };
    /* Bug 1 (v2.8.1): a stale error must not stick on the pill after
       recovery. lastError may be a string (legacy) or { message, at }.
       The error state shows only while it is still true: records are
       still pending, or no successful cycle has completed after the
       error. Pending 0 + a lastSyncAt newer than the error means a
       push+pull cycle really finished — the pill clears by itself.
       This is not fake-synced: lastSyncAt is only stamped by a
       completed cycle with an empty outbox (see syncNow). */
    const errMsg = lastError ? String(typeof lastError === 'object' ? (lastError.message || '') : lastError) : '';
    const errAt = (lastError && typeof lastError === 'object') ? String(lastError.at || '') : '';
    if (errMsg && (pending > 0 || !m.lastSyncAt || !errAt || m.lastSyncAt <= errAt)) {
      return { state: STATUS.ERROR, pending, appendOnlyConflicts, lastSyncAt: m.lastSyncAt || null, online: isOnline(), error: errMsg, errorAt: errAt || null };
    }
    if (!isOnline()) return { state: STATUS.OFFLINE, pending, appendOnlyConflicts, lastSyncAt: m.lastSyncAt || null, online: false };
    if (pending > 0) return { state: 'pending-' + pending, pending, appendOnlyConflicts, lastSyncAt: m.lastSyncAt || null, online: true };
    /* কঠোর নিয়ম (v2.1.4): "সিঙ্ক হয়েছে" শুধু তখনই, যখন একটি সিঙ্ক চক্র
       আসলেই সম্পন্ন হয়েছে (lastSyncAt আছে) — কখনো সিঙ্ক না হলে (নতুন
       লগইন/ইনস্টল) "সিঙ্ক হচ্ছে" দেখাবে, "সিঙ্ক হয়েছে" নয়। */
    if (!m.lastSyncAt) return { state: STATUS.SYNCING, pending: 0, appendOnlyConflicts, lastSyncAt: null, online: true };
    return { state: STATUS.SYNCED, pending: 0, appendOnlyConflicts, lastSyncAt: m.lastSyncAt || null, online: true };
  }

  /* Phase 2: pull detection covers every synced collection (legacy +
     append-only), not just customers/tx/fund. */
  function remoteRowCount(remote) {
    if (!remote) return 0;
    let n = 0;
    for (const col of COLLECTIONS) if (Array.isArray(remote[col])) n += remote[col].length;
    return n;
  }
  function hasRemoteData(remote) {
    return !!remote && (remoteRowCount(remote) > 0 || !!remote.settings ||
      COLLECTIONS.some(col => Array.isArray(remote[col])));
  }

  /* মূল সিঙ্ক চক্র: push (outbox) → pull (সেই সময়ের পরের পরিবর্তন) → মার্জ।
     adapter না থাকলে বা অফলাইন থাকলে কিছুই করে না — false ফেরায়। */
  async function syncNow(db, adapter) {
    if (!adapter || !adapter.isConfigured || !adapter.isConfigured()) return { ok: false, reason: 'cloud-off' };
    if (!isOnline()) return { ok: false, reason: 'offline' };
    if (!db.syncMeta) db.syncMeta = { deviceId: '', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null };
    const m = db.syncMeta;
    const conflictsBefore = new Set((Array.isArray(m.appendOnlyConflicts) ? m.appendOnlyConflicts : []).map(conflictKey));
    /* পুরো চক্র বাকি থাকলে (রিস্টোর/মেরামতের পর: lastPulledAt শূন্য +
       outbox ভরা) আগে পুরো pull — নইলে পুরনো লোকাল কপি push-এ ক্লাউডের
       নতুন এডিট মুছে দিতে পারত। pull ব্যর্থ হলে push না করে থেমে যাওয়া হয়। */
    /* v2.8.6 (research C3): pull-merge BEFORE push, always — a stale
       offline copy must never clobber a newer cloud record. The
       post-push pull below still runs for anything that landed
       during the push. */
    let remote = await adapter.pull(m.lastPulledAt || null);
    if (hasRemoteData(remote)) {
      mergeDb(db, remote);
      pruneOutbox(db);
    }
    const since = m.lastPulledAt || null;
    /* v2.8.8: a genuine append-only conflict (differing money) is
       PARKED for human review — both copies stay preserved in
       appendOnlyConflicts, the cloud copy is the display record,
       and the record leaves the outbox so it can never block the
       whole sync or stick pending forever (live pending-23). It
       is not pushed: cloud history is never overwritten. The
       conflict count still surfaces in Settings/status. */
    const outboxKeys = new Set((m.outbox || []).map(o => o.type + ':' + o.id));
    const mergeConflicts = (Array.isArray(m.appendOnlyConflicts) ? m.appendOnlyConflicts : [])
      .filter(c => outboxKeys.has(c.type + ':' + c.id));
    const mergeConflictKeys = new Set(mergeConflicts.map(c => c.type + ':' + c.id));
    for (const c of mergeConflicts) {
      const colArr = db[c.type] || [];
      const idx = colArr.findIndex(r => r.id === c.id);
      if (idx >= 0 && c.remote && c.remote.id === c.id) colArr[idx] = { ...c.remote };
    }
    if (mergeConflicts.length) {
      clearOutbox(db, mergeConflicts.map(c => ({ type: c.type, id: c.id })));
    }
    const pending = pendingChanges(db);
    pending.changes = pending.changes.filter(c => !mergeConflictKeys.has(c.type + ':' + c.record.id));
    let pushRes = null;
    try {
      if (pending.changes.length || pending.tombstones.length) {
        pushRes = await adapter.push(pending.changes, pending.tombstones);
        /* v2.8.8 per-record isolation: a FAILED record stays in
           the outbox; a genuinely conflicting record is parked for
           review (below) and leaves the outbox. Neither blocks the
           rest of the batch. Same-record
           skips (skippedSame — the other device already pushed the
           identical deterministic record) and stale-transition skips
           clear like a successful push: the cloud already holds the
           record, so there is nothing left to send. */
        const keep = new Set(((pushRes && pushRes.failed) || [])
          .map(x => x.type + ':' + x.id));
        clearOutbox(db, pending.changes
          .filter(c => !keep.has(c.type + ':' + c.record.id))
          .map(c => ({ type: c.type, id: c.record.id })));
        /* Surface push conflicts for human review even if the pull
           below does not re-deliver the cloud copy (its updatedAt may
           predate `since`). Deduped by conflictKey like merge ones. */
        const pushConflicts = (pushRes && pushRes.conflicts) || [];
        if (pushConflicts.length) {
          if (!Array.isArray(m.appendOnlyConflicts)) m.appendOnlyConflicts = [];
          const byKey = new Map(m.appendOnlyConflicts.map(c => [conflictKey(c), c]));
          for (const pc of pushConflicts) {
            const entry = {
              type: pc.type, id: pc.id, reason: 'append-only-content-conflict',
              kept: 'remote', local: { ...(pc.incoming || {}) }, remote: { ...(pc.existing || {}) },
              detectedAt: nowISO()
            };
            if (!byKey.has(conflictKey(entry))) { byKey.set(conflictKey(entry), entry); m.appendOnlyConflicts.push(entry); }
          }
        }
      }
      /* No second pull: the pre-push pull already merged everything
         up to `since`; anything landing during the push arrives via
         realtime / the next cycle. Push-conflict copies are restored
         from the conflict entry itself below. */
      if (hasRemoteData(remote) && pushRes && (pushRes.conflicts || []).length) {
        mergeDb(db, remote);
        pruneOutbox(db);
        /* v2.8.8: push-conflicted record is parked for review —
           cloud copy is the display record, the divergent local
           copy is preserved in the conflict entry above, and the
           outbox entry is already cleared so pending cannot stick. */
        for (const pc of ((pushRes && pushRes.conflicts) || [])) {
          const colArr = db[pc.type] || [];
          const idx = colArr.findIndex(r => r.id === pc.id);
          if (idx >= 0 && pc.existing) colArr[idx] = { ...pc.existing };
        }
      }
      for (const pc of ((pushRes && pushRes.conflicts) || [])) {
        const colArr = db[pc.type] || [];
        const idx = colArr.findIndex(r => r.id === pc.id);
        if (idx >= 0 && pc.existing) colArr[idx] = { ...pc.existing };
      }
    } catch (e) {
      /* Persist the real reason (Settings + state.json read it after
         a restart too); the caller still sees the throw. */
      m.lastSyncError = { message: String((e && e.message) || e || 'sync-failed'), at: nowISO(), pending: (m.outbox || []).length };
      throw e;
    }
    const now = nowISO();
    m.lastPulledAt = now;
    const pendingAfter = (m.outbox || []).length;
    const pushConflicts = (pushRes && pushRes.conflicts) || [];
    const pushFailed = (pushRes && pushRes.failed) || [];
    const complete = pendingAfter === 0 && !pushFailed.length;
    /* No fake synced: lastSyncAt stamps ONLY a completed push+pull
       cycle with an empty outbox and no error. A partial cycle keeps
       the old lastSyncAt, records the real error + pending count,
       and returns ok:false so the caller schedules the backoff
       retry — while the records that did sync stay synced. */
    let error = '';
    if (complete) {
      m.lastSyncAt = now;
      m.lastSyncError = null;
    } else {
      const first = pushFailed[0] || {};
      error = String(first.error || first.message ||
        'sync incomplete: ' + pendingAfter + ' record(s) still pending');
      m.lastSyncError = { message: error, at: now, pending: pendingAfter };
    }
    /* v2.7.3 — push-এ ফিল্ড মুছে দেওয়া হয়ে থাকলে (deleteField
       সেন্টিনেল) সেটা ফেরত দেওয়া হয়, যাতে কলার অডিট করতে পারে।
       Phase 2 — newly detected append-only conflicts are returned too,
       and `pulled` counts rows from every synced collection. */
    const newConflicts = (Array.isArray(m.appendOnlyConflicts) ? m.appendOnlyConflicts : [])
      .filter(c => !conflictsBefore.has(conflictKey(c)));
    return {
      ok: complete, partial: !complete,
      reason: complete ? undefined : 'push-incomplete',
      error: error || undefined, pending: pendingAfter,
      pulled: remoteRowCount(remote) > 0, pulledCount: remoteRowCount(remote),
      conflicts: newConflicts,
      pushConflicts, parkedConflicts: [...mergeConflicts, ...pushConflicts], failed: pushFailed,
      skippedSame: (pushRes && pushRes.skippedSame) || [],
      skippedStale: (pushRes && pushRes.skippedStale) || [],
      fieldDeletions: (pushRes && pushRes.fieldDeletions) || []
    };
  }

  return {
    COLLECTIONS, APPEND_ONLY_COLLECTIONS, STATUS, nowISO, isOnline, isAppendOnly,
    markChanged, markDeleted,
    mergeCollection, mergeDb, pendingChanges, clearOutbox, queueAll, pruneOutbox, getStatus, syncNow,
    appendOnlyMergeDecision, appendOnlyContentKey, sameIdempotentRecord, sameMoneyRecord, moneySignature, classifyAppendOnlyConflicts, remoteRowCount,
    SYNC_RETRY_DELAYS_MS, nextSyncRetryDelay
  };
});
