'use strict';
/* Phase 2 sync + Firebase reservation tests (Spec §2.2/§2.3/§2.10).
   No live/production Firestore: an in-memory mock SDK only. The mock
   serializes runTransaction calls, so the concurrency case proves
   distinct allocation under serialization — it is NOT Firestore
   Emulator evidence (Test Plan I-27/I-28 remains the mandatory gate).
   Covers: append-only union merge + conflict surfacing, allowed
   status transitions, tombstone/field-delete refusal, queueAll /
   pending / pull detection for the five new collections, settings
   projections never moving backward, adapter pull/subscribe/push,
   push-side overwrite refusal, and atomic number reservation with
   idempotent retry, mismatch rejection, retired-code skipping. */
const assert = require('assert');
const Sync = require('../src/sync.js');

let checks = 0;
function ok(cond, msg) { checks++; assert.ok(cond, msg); }
function eq(actual, expected, msg) { checks++; assert.strictEqual(actual, expected, msg); }
function deepEq(actual, expected, msg) { checks++; assert.deepStrictEqual(actual, expected, msg); }
function throwsCode(fn, code, msg) {
  checks++;
  assert.throws(fn, e => e && e.code === code, msg || ('expected throw ' + code));
}
async function rejectsCode(promise, code, msg) {
  checks++;
  await assert.rejects(promise, e => e && e.code === code, msg || ('expected reject ' + code));
}

const APPEND = ['deposits', 'expenseEvents', 'expenseAllocations', 'unmatchedExpenses', 'auditEvents'];
function baseDb() {
  return {
    settings: { baseRate: 136.5, _updatedAt: '2026-12-01T00:00:00.000Z' },
    customers: [], tx: [], fund: [], fundCredit: [], dollarPurchases: [],
    deposits: [], expenseEvents: [], expenseAllocations: [], unmatchedExpenses: [], auditEvents: [],
    syncMeta: { deviceId: 'dev-1', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null }
  };
}
function deposit(id, paidBdt, extra) {
  return {
    id, campaignId: 't1', customerId: 'c1', lotSequence: 1, kind: 'initial', status: 'active',
    date: '2026-12-01', createdAt: '2026-12-01T00:00:00.000Z', paidBdt, marginPct: 23,
    marginExplicit: true, rate: 136.5, dollars: 5.64, supersededByDepositId: '',
    idempotencyKey: 'dep-' + id, updatedAt: '2026-12-01T00:00:00.000Z', ...(extra || {})
  };
}
function unmatched(id, extra) {
  return {
    id, receivedAt: '2026-12-01T00:00:00.000Z', expenseDate: '2026-12-01', amountUsd: 3.5,
    dailyTotalUsd: 3.5, metaCampaignId: '120200000000000001', metaAdAccountId: 'act_1',
    reason: 'no-match', status: 'pending', assignedCampaignId: '', assignedExpenseEventId: '',
    resolvedAt: '', resolvedBy: '', resolutionNote: '', source: 'bridge', dedupKey: 'dk-' + id,
    idempotencyKey: 'un-' + id, auditEventIds: ['audit-1'],
    updatedAt: '2026-12-01T00:00:00.000Z', ...(extra || {})
  };
}

/* ---------- sync.js: collections ---------- */
{
  deepEq(Sync.APPEND_ONLY_COLLECTIONS, APPEND, 'append-only list is exactly the five Phase 2 collections');
  for (const c of APPEND) {
    ok(Sync.COLLECTIONS.includes(c), c + ' is a synced collection');
    ok(Sync.isAppendOnly(c), c + ' is append-only');
  }
  for (const c of ['customers', 'tx', 'fund', 'fundCredit', 'dollarPurchases']) {
    ok(Sync.COLLECTIONS.includes(c), c + ' still synced');
    ok(!Sync.isAppendOnly(c), c + ' is not append-only');
  }
  ok(!Sync.COLLECTIONS.includes('profit'), 'profit stays unsynced');
}

/* ---------- union merge, identical content ---------- */
{
  const local = baseDb(); local.deposits.push(deposit('d1', 1000));
  local.auditEvents.push({ id: 'a1', at: '2026-12-01T00:00:00.000Z', action: 'deposit.initial', updatedAt: '2026-12-01T00:00:00.000Z' });
  const remote = baseDb();
  remote.deposits.push(deposit('d1', 1000, { updatedAt: '2026-12-02T00:00:00.000Z', _syncedAt: '2026-12-02T00:00:01.000Z' }));
  remote.deposits.push(deposit('d2', 2000));
  remote.expenseEvents.push({ id: 'e1', campaignId: 't1', amountUsd: 2.5, updatedAt: '2026-12-02T00:00:00.000Z' });
  const out = Sync.mergeDb(local, remote);
  eq(out.deposits.length, 2, 'union: local + remote deposits both kept');
  eq(out.expenseEvents.length, 1, 'remote-only expense event arrives');
  eq(out.auditEvents.length, 1, 'local-only audit event kept');
  deepEq(out.syncMeta.appendOnlyConflicts, [], 'identical content (volatile stamps aside) is not a conflict');
}

/* ---------- same id, different money content: conflict, deterministic ---------- */
{
  const mk = paid => { const db = baseDb(); db.deposits.push(deposit('d1', paid)); return db; };
  const outAB = Sync.mergeDb(mk(1000), mk(1500));
  const outBA = Sync.mergeDb(mk(1500), mk(1000));
  eq(outAB.syncMeta.appendOnlyConflicts.length, 1, 'different content surfaces one conflict');
  const c = outAB.syncMeta.appendOnlyConflicts[0];
  eq(c.reason, 'append-only-content-conflict');
  eq(c.type, 'deposits'); eq(c.id, 'd1');
  deepEq([c.local.paidBdt, c.remote.paidBdt].sort(), [1000, 1500], 'both copies preserved in the conflict');
  eq(outAB.deposits[0].paidBdt, outBA.deposits[0].paidBdt, 'display winner is deterministic in both merge directions');
  eq(outAB.deposits.length, 1, 'conflict does not duplicate the record');
  // Re-merging the same pair must not duplicate the conflict entry.
  Sync.mergeDb(outAB, mk(1500));
  eq(outAB.syncMeta.appendOnlyConflicts.length, 1, 'conflict deduped on re-merge');
  // A later merge not mentioning the record keeps the conflict visible.
  Sync.mergeDb(outAB, baseDb());
  eq(outAB.syncMeta.appendOnlyConflicts.length, 1, 'unresolved conflict never silently disappears');
  eq(Sync.getStatus(outAB, { isConfigured: () => true }, false, null).appendOnlyConflicts, 1,
    'status surfaces the conflict count');
}

/* ---------- allowed transitions: unmatched resolution ---------- */
{
  const local = baseDb(); local.unmatchedExpenses.push(unmatched('u1'));
  const resolved = unmatched('u1', {
    status: 'assigned', assignedCampaignId: 't1', assignedExpenseEventId: 'e9',
    resolvedAt: '2026-12-03T00:00:00.000Z', resolvedBy: 'user', resolutionNote: 'confirmed',
    auditEventIds: ['audit-1', 'audit-2'], updatedAt: '2026-12-03T00:00:00.000Z'
  });
  const remote = baseDb(); remote.unmatchedExpenses.push(resolved);
  const out = Sync.mergeDb(local, remote);
  eq(out.unmatchedExpenses[0].status, 'assigned', 'resolution transition wins');
  deepEq(out.unmatchedExpenses[0].auditEventIds, ['audit-1', 'audit-2'], 'audit ids unioned');
  deepEq(out.syncMeta.appendOnlyConflicts, [], 'clean transition is not a conflict');

  // Stale pending copy with a NEWER updatedAt must not un-resolve.
  const local2 = baseDb(); local2.unmatchedExpenses.push({ ...resolved });
  const remote2 = baseDb();
  remote2.unmatchedExpenses.push(unmatched('u1', { updatedAt: '2026-12-09T00:00:00.000Z' }));
  const out2 = Sync.mergeDb(local2, remote2);
  eq(out2.unmatchedExpenses[0].status, 'assigned', 'newer-stamped pending copy cannot un-resolve');
  deepEq(out2.syncMeta.appendOnlyConflicts, [], 'stale pending is not a conflict');

  // Resolution + changed receipt amount = conflict, never a transition.
  const local3 = baseDb(); local3.unmatchedExpenses.push(unmatched('u1'));
  const remote3 = baseDb();
  remote3.unmatchedExpenses.push({ ...resolved, amountUsd: 9.99 });
  const out3 = Sync.mergeDb(local3, remote3);
  eq(out3.syncMeta.appendOnlyConflicts.length, 1, 'changed receipt field is a conflict even when resolved');

  // Both sides resolved differently = conflict.
  const local4 = baseDb(); local4.unmatchedExpenses.push({ ...resolved });
  const remote4 = baseDb();
  remote4.unmatchedExpenses.push(unmatched('u1', {
    status: 'resolved-invalid-source', resolvedAt: '2026-12-04T00:00:00.000Z',
    resolvedBy: 'user', resolutionNote: 'bad source', updatedAt: '2026-12-04T00:00:00.000Z'
  }));
  const out4 = Sync.mergeDb(local4, remote4);
  eq(out4.syncMeta.appendOnlyConflicts.length, 1, 'divergent resolutions conflict');
}

/* ---------- allowed transitions: deposit supersession ---------- */
{
  const local = baseDb(); local.deposits.push(deposit('d1', 1000));
  const remote = baseDb();
  remote.deposits.push(deposit('d1', 1000, {
    status: 'superseded', supersededByDepositId: 'd1-fix', updatedAt: '2026-12-03T00:00:00.000Z'
  }));
  const out = Sync.mergeDb(local, remote);
  eq(out.deposits[0].status, 'superseded', 'supersession transition wins');
  eq(out.deposits[0].supersededByDepositId, 'd1-fix');
  deepEq(out.syncMeta.appendOnlyConflicts, [], 'clean supersession is not a conflict');

  const local2 = baseDb();
  local2.deposits.push(deposit('d1', 1000, { status: 'superseded', supersededByDepositId: 'fix-a' }));
  const remote2 = baseDb();
  remote2.deposits.push(deposit('d1', 1000, { status: 'superseded', supersededByDepositId: 'fix-b' }));
  const out2 = Sync.mergeDb(local2, remote2);
  eq(out2.syncMeta.appendOnlyConflicts.length, 1, 'superseded by two different replacements conflicts');
}

/* ---------- markDeleted / field-delete refusal ---------- */
{
  for (const type of APPEND) {
    const db = baseDb(); db[type].push({ id: 'x1', updatedAt: '2026-12-01T00:00:00.000Z' });
    throwsCode(() => Sync.markDeleted(db, type, 'x1'), 'append-only-delete-refused', type + ' tombstone refused');
    eq(db.syncMeta.tombstones.length, 0, type + ': no tombstone recorded');
    throwsCode(() => Sync.markChanged(db, type, 'x1', ['amountUsd']),
      'append-only-field-delete-refused', type + ' field deletion refused');
  }
  const db = baseDb(); db.tx.push({ id: 't1', updatedAt: '2026-12-01T00:00:00.000Z' });
  Sync.markDeleted(db, 'tx', 't1');
  eq(db.syncMeta.tombstones.length, 1, 'legacy tombstone still works');
}

/* ---------- tombstone aimed at append-only: refused + surfaced ---------- */
{
  const local = baseDb(); local.deposits.push(deposit('d1', 1000));
  const remote = baseDb();
  remote.syncMeta.tombstones.push({ type: 'deposits', id: 'd1', deletedAt: '2026-12-05T00:00:00.000Z' });
  const out = Sync.mergeDb(local, remote);
  eq(out.deposits.length, 1, 'append-only record survives a tombstone');
  eq(out.syncMeta.appendOnlyConflicts.length, 1, 'refused tombstone surfaced');
  eq(out.syncMeta.appendOnlyConflicts[0].reason, 'append-only-tombstone-refused');
  ok(!out.syncMeta.tombstones.some(t => t.type === 'deposits'), 'append-only tombstone not kept/propagated');

  // Planted in local syncMeta: never enters a push payload; queueAll drops it.
  const db = baseDb(); db.deposits.push(deposit('d1', 1000));
  db.syncMeta.tombstones.push({ type: 'deposits', id: 'd1', deletedAt: '2026-12-05T00:00:00.000Z' });
  deepEq(Sync.pendingChanges(db).tombstones, [], 'pendingChanges filters append-only tombstones');
  const q = Sync.queueAll(db);
  eq(q.refusedTombstones, 1, 'queueAll reports the refused tombstone');
  eq(db.syncMeta.tombstones.length, 0, 'queueAll drops it');
}

/* ---------- queueAll / pending / markChanged for new collections ---------- */
{
  const db = baseDb();
  for (const type of APPEND) db[type].push({ id: type + '-1', updatedAt: '2026-12-01T00:00:00.000Z' });
  const q = Sync.queueAll(db);
  eq(q.queued, APPEND.length, 'queueAll queues every append-only record');
  const pending = Sync.pendingChanges(db);
  deepEq(pending.changes.map(c => c.type).sort(), [...APPEND].sort(), 'pendingChanges includes all five');
  for (const type of APPEND) eq(db[type][0].updatedAt, '2026-12-01T00:00:00.000Z', 'queueAll does not re-stamp ' + type);

  const db2 = baseDb(); db2.expenseEvents.push({ id: 'e1', amountUsd: 1, updatedAt: '2026-12-01T00:00:00.000Z' });
  Sync.markChanged(db2, 'expenseEvents', 'e1');
  eq(db2.syncMeta.outbox.length, 1, 'markChanged queues append-only record');
  eq(Sync.pendingChanges(db2).changes[0].type, 'expenseEvents');
}

/* ---------- settings projections: monotonic, never authority ---------- */
{
  const local = baseDb();
  local.settings = { baseRate: 136, _updatedAt: '2026-12-01T00:00:00.000Z', nextCustomerNumber: 13, nextCampaignNumber: 7, retiredCustomerCodes: ['CUST-012'] };
  const remote = baseDb();
  remote.settings = { baseRate: 140, _updatedAt: '2026-12-05T00:00:00.000Z', nextCustomerNumber: 3, nextCampaignNumber: 2, retiredCustomerCodes: ['CUST-010'] };
  const out = Sync.mergeDb(local, remote);
  eq(out.settings.baseRate, 140, 'newer settings still win for ordinary fields');
  eq(out.settings.nextCustomerNumber, 13, 'stale projection cannot move customer counter backward');
  eq(out.settings.nextCampaignNumber, 7, 'stale projection cannot move campaign counter backward');
  deepEq([...out.settings.retiredCustomerCodes].sort(), ['CUST-010', 'CUST-012'], 'retired projection unions, never un-retires');

  const local2 = baseDb();
  local2.settings = { _updatedAt: '2026-12-05T00:00:00.000Z', nextCampaignNumber: 7 };
  const remote2 = baseDb();
  remote2.settings = { _updatedAt: '2026-12-01T00:00:00.000Z', nextCampaignNumber: 9 };
  const out2 = Sync.mergeDb(local2, remote2);
  eq(out2.settings.nextCampaignNumber, 9, 'higher projection advances even from older settings');

  const out3 = Sync.mergeDb(baseDb(), baseDb());
  ok(!('nextCustomerNumber' in out3.settings), 'projection not invented when absent on both sides');
}

/* ---------- syncNow pull detection + conflict return ---------- */
(async () => {
  const db = baseDb(); db.syncMeta.lastPulledAt = '2026-12-01T00:00:00.000Z';
  const fake = {
    isConfigured: () => true,
    push: async () => ({ pushed: 0, fieldDeletions: [] }),
    pull: async () => ({
      auditEvents: [{ id: 'a9', action: 'identity.number-reserved', updatedAt: '2026-12-02T00:00:00.000Z' }],
      deposits: [deposit('d9', 500)]
    })
  };
  const r = await Sync.syncNow(db, fake);
  eq(r.ok, true);
  eq(r.pulled, true, 'pull of only append-only rows counts as pulled');
  eq(r.pulledCount, 2, 'pulledCount covers append-only collections');
  eq(db.auditEvents.length, 1); eq(db.deposits.length, 1);
  deepEq(r.conflicts, [], 'no conflicts on a clean pull');

  const db2 = baseDb(); db2.deposits.push(deposit('d1', 1000));
  db2.syncMeta.lastPulledAt = '2026-12-01T00:00:00.000Z';
  const fake2 = {
    isConfigured: () => true,
    push: async () => ({}),
    pull: async () => ({ deposits: [deposit('d1', 1500)] })
  };
  const r2 = await Sync.syncNow(db2, fake2);
  eq(r2.conflicts.length, 1, 'syncNow returns newly detected conflicts');
  eq(db2.syncMeta.appendOnlyConflicts.length, 1, 'conflict persisted on syncMeta');

  // Pull-first: queued stale pending must merge the cloud resolution
  // BEFORE pushing, so the push never sends the stale copy.
  const db3 = baseDb(); db3.unmatchedExpenses.push(unmatched('u1'));
  Sync.markChanged(db3, 'unmatchedExpenses', 'u1');
  db3.syncMeta.lastPulledAt = null;
  const pushed = [];
  const fake3 = {
    isConfigured: () => true,
    push: async (changes) => { for (const c of changes) pushed.push(c); return {}; },
    pull: async () => ({
      unmatchedExpenses: [unmatched('u1', {
        status: 'assigned', assignedCampaignId: 't1', assignedExpenseEventId: 'e9',
        resolvedAt: '2026-12-03T00:00:00.000Z', resolvedBy: 'user', resolutionNote: 'ok',
        updatedAt: '2026-12-03T00:00:00.000Z'
      })]
    })
  };
  const r3 = await Sync.syncNow(db3, fake3);
  eq(r3.ok, true);
  eq(db3.unmatchedExpenses[0].status, 'assigned', 'pull-first merged the resolution');
  eq(pushed.length, 1);
  eq(pushed[0].record.status, 'assigned', 'push sends merged record, never the stale pending copy');
})().then(firebaseTests).catch(e => { console.error('phase2-sync tests FAILED:', e); process.exit(1); });

/* ================= Firebase adapter (mock SDK) ================= */
function makeMockFirebase() {
  const store = new Map(); // 'users/uid/type/id' -> data
  const subs = new Map();  // 'users/uid/type' -> [cb]
  let txChain = Promise.resolve();
  const clone = v => JSON.parse(JSON.stringify(v));
  const pathOf = ref => ref._path.join('/');
  const auth = { currentUser: { uid: 'uid-test', email: 'user@example.com' } };

  const fsMod = {
    getFirestore: () => ({}),
    collection: (db, ...path) => ({ _path: path }),
    doc: (first, ...rest) => ({ _path: first && first._path ? [...first._path, ...rest] : rest }),
    query: (colRef, ...conds) => ({ _query: true, _col: colRef, _conds: conds }),
    where: (field, op, value) => ({ field, op, value }),
    deleteField: () => ({ __deleteField: true }),
    setDoc: async (ref, data, opts) => {
      const key = pathOf(ref);
      const next = (opts && opts.merge && store.has(key)) ? { ...clone(store.get(key)) } : {};
      for (const [k, v] of Object.entries(data)) {
        if (v && v.__deleteField) delete next[k]; else next[k] = clone(v);
      }
      store.set(key, next);
    },
    deleteDoc: async (ref) => { store.delete(pathOf(ref)); },
    getDoc: async (ref) => {
      const data = store.get(pathOf(ref));
      return { exists: () => data !== undefined, data: () => (data ? clone(data) : undefined) };
    },
    getDocs: async (q) => {
      const colRef = q._query ? q._col : q;
      const prefix = colRef._path.join('/') + '/';
      let rows = [...store.entries()]
        .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
        .map(([k, v]) => ({ id: k.slice(prefix.length), data: () => clone(v) }));
      if (q._query) {
        for (const c of q._conds || []) {
          if (c.field === 'updatedAt') rows = rows.filter(r => (r.data().updatedAt || '') >= c.value);
        }
      }
      return { forEach: cb => rows.forEach(cb) };
    },
    onSnapshot: (colRef, cb) => {
      const key = colRef._path.join('/');
      if (!subs.has(key)) subs.set(key, []);
      subs.get(key).push(cb);
      return () => subs.set(key, subs.get(key).filter(f => f !== cb));
    },
    /* Serialized transaction with buffered writes: commit applies all
       writes, a throw discards them (atomicity shape only). */
    runTransaction: (db, fn) => {
      const run = txChain.then(async () => {
        const writes = [];
        const tx = {
          get: async (ref) => {
            const data = store.get(pathOf(ref));
            return { exists: () => data !== undefined, data: () => (data ? clone(data) : undefined) };
          },
          set: (ref, data) => { writes.push([pathOf(ref), clone(data)]); }
        };
        const result = await fn(tx);
        for (const [k, v] of writes) store.set(k, v);
        return result;
      });
      txChain = run.catch(() => {});
      return run;
    }
  };
  const modules = {
    appMod: { initializeApp: () => ({}) },
    authMod: { getAuth: () => auth },
    fsMod
  };
  return {
    modules, store, subs,
    get: path => store.get(path),
    set: (path, data) => store.set(path, clone(data)),
    keys: () => [...store.keys()].sort(),
    fire: (type, changes) => {
      const key = 'users/uid-test/' + type;
      (subs.get(key) || []).forEach(cb => cb({
        docChanges: () => changes.map(ch => ({ type: ch.type, doc: { id: ch.id, data: () => clone(ch.data) } }))
      }));
    }
  };
}

async function firebaseTests() {
  global.window = { __FIREBASE_CONFIG__: { apiKey: 'test-only-not-a-real-key' } };
  delete require.cache[require.resolve('../src/sync-firebase.js')];
  const FB = require('../src/sync-firebase.js');
  deepEq(FB.APPEND_ONLY_COLLECTIONS, APPEND, 'adapter append-only list matches sync.js');
  deepEq(FB.SYNC_COLLECTIONS, Sync.COLLECTIONS, 'adapter collection list matches sync.js');
  eq(FB.formatCustCode(3), 'CUST-003'); eq(FB.formatCampNumber(1), 'CAMP-0001');
  eq(FB.formatCampNumber(10000), 'CAMP-10000', 'campaign numbers grow past four digits');

  const mock = makeMockFirebase();
  const adapter = FB.createAdapter(mock.modules);
  const U = 'users/uid-test/';

  /* push + pull append-only; subscribe covers new collections */
  await adapter.push([
    { type: 'deposits', record: deposit('d1', 1000) },
    { type: 'expenseEvents', record: { id: 'e1', campaignId: 't1', amountUsd: 2.5, updatedAt: '2026-12-01T00:00:00.000Z' } },
    { type: 'auditEvents', record: { id: 'a1', action: 'deposit.initial', updatedAt: '2026-12-01T00:00:00.000Z' } }
  ], []);
  ok(mock.get(U + 'deposits/d1'), 'deposit pushed to users/{uid}/deposits/{id}');
  const pulled = await adapter.pull(null);
  for (const c of Sync.COLLECTIONS) ok(Array.isArray(pulled[c]), 'pull shape includes ' + c);
  eq(pulled.deposits.length, 1); eq(pulled.expenseEvents.length, 1); eq(pulled.auditEvents.length, 1);
  eq(pulled.unmatchedExpenses.length, 0, 'empty append-only collection pulls as []');

  const received = [];
  const stop = await adapter.subscribe(rows => received.push(...rows));
  for (const c of Sync.COLLECTIONS) ok((mock.subs.get(U + c) || []).length >= 1, 'subscribed to ' + c);
  mock.fire('deposits', [{ type: 'added', id: 'd2', data: deposit('d2', 2000) }]);
  eq(received.length, 1); eq(received[0].type, 'deposits'); eq(received[0].record.id, 'd2');
  stop();

  /* push-side overwrite refusal, v2.8.1 per-record isolation: the
     conflicting record is refused + reported, the rest of the batch
     still pushes (the v2.8.0 whole-batch throw stuck the outbox). */
  const conflictRes = await adapter.push([
    { type: 'customers', record: { id: 'c-new', name: 'New', updatedAt: '2026-12-02T00:00:00.000Z' } },
    { type: 'deposits', record: deposit('d1', 1500) }
  ], []);
  eq(conflictRes.conflicts.length, 1, 'same-id different content reported as one conflict, not thrown');
  eq(conflictRes.conflicts[0].type, 'deposits'); eq(conflictRes.conflicts[0].id, 'd1');
  ok(/append-only-push-conflict/.test(conflictRes.conflicts[0].error), 'conflict carries the real reason');
  eq(conflictRes.pushed, 1, 'non-conflicting record in the same batch still pushed');
  ok(mock.get(U + 'customers/c-new'), 'batch isolation: customer written despite deposit conflict');
  eq(mock.get(U + 'deposits/d1').paidBdt, 1000, 'cloud history not overwritten');

  /* tombstone + field-delete push refusal */
  await rejectsCode(adapter.push([], [{ type: 'deposits', id: 'd1', deletedAt: '2026-12-05T00:00:00.000Z' }]),
    'append-only-delete-refused', 'append-only tombstone push refused');
  ok(mock.get(U + 'deposits/d1'), 'record intact after refused tombstone');
  await rejectsCode(adapter.push([{ type: 'auditEvents', record: { id: 'a1' }, deletedFields: ['action'] }], []),
    'append-only-field-delete-refused', 'append-only field-delete push refused');

  /* stale pending never overwrites resolved cloud; resolution pushes */
  const resolvedU = unmatched('u1', {
    status: 'assigned', assignedCampaignId: 't1', assignedExpenseEventId: 'e9',
    resolvedAt: '2026-12-03T00:00:00.000Z', resolvedBy: 'user', resolutionNote: 'ok',
    auditEventIds: ['audit-1', 'audit-2'], updatedAt: '2026-12-03T00:00:00.000Z'
  });
  mock.set(U + 'unmatchedExpenses/u1', resolvedU);
  const staleRes = await adapter.push([{ type: 'unmatchedExpenses', record: unmatched('u1') }], []);
  deepEq(staleRes.skippedStale, [{ type: 'unmatchedExpenses', id: 'u1' }], 'stale pending push skipped + reported');
  eq(mock.get(U + 'unmatchedExpenses/u1').status, 'assigned', 'cloud resolution not overwritten by stale pending');

  mock.set(U + 'unmatchedExpenses/u2', unmatched('u2'));
  const transRes = await adapter.push([{
    type: 'unmatchedExpenses',
    record: unmatched('u2', {
      status: 'resolved-duplicate', assignedExpenseEventId: 'e1',
      resolvedAt: '2026-12-04T00:00:00.000Z', resolvedBy: 'user', resolutionNote: 'dup',
      updatedAt: '2026-12-04T00:00:00.000Z'
    })
  }], []);
  eq(transRes.pushed, 1, 'resolution transition pushes');
  eq(mock.get(U + 'unmatchedExpenses/u2').status, 'resolved-duplicate');

  /* settings projections never write numbering authority */
  await adapter.pushSettings({ nextCustomerNumber: 99, nextCampaignNumber: 99, retiredCustomerCodes: ['CUST-001'] });
  eq(mock.get(U + 'meta/numbering'), undefined, 'pushSettings never creates meta/numbering');
  eq(await adapter.getNumbering(), null, 'getNumbering null before seeding');

  /* reservation: unseeded refuses, bootstrap is explicit */
  await rejectsCode(adapter.reserveNumber({ requestId: 'res-1', kind: 'campaign', internalId: 't1', deviceId: 'dev-1' }),
    'numbering-not-seeded', 'unseeded reservation refuses instead of guessing (settings projection 99 ignored)');
  eq(mock.get(U + 'numberReservations/res-1'), undefined, 'refused reservation wrote nothing');

  const r1 = await adapter.reserveNumber({
    requestId: 'res-1', kind: 'campaign', internalId: 't1', deviceId: 'dev-1',
    bootstrap: true, startCustomerNumber: 13, startCampaignNumber: 1,
    now: '2026-12-12T00:00:00.000Z'
  });
  eq(r1.assignedNumber, 1); eq(r1.code, 'CAMP-0001'); eq(r1.duplicate, false);
  deepEq(Object.keys(mock.get(U + 'meta/numbering')).sort(),
    ['nextCampaignNumber', 'nextCustomerNumber', 'schemaVersion'],
    'meta/numbering holds counters + schema only');
  deepEq(mock.get(U + 'meta/numbering'), { nextCustomerNumber: 13, nextCampaignNumber: 2, schemaVersion: 1 });
  const reservation = mock.get(U + 'numberReservations/res-1');
  eq(reservation.kind, 'campaign'); eq(reservation.internalId, 't1');
  eq(reservation.assignedNumber, 1); eq(reservation.state, 'reserved'); eq(reservation.deviceId, 'dev-1');
  const audit = mock.get(U + 'auditEvents/audit-reserve-res-1');
  ok(audit, 'reservation audit event written in the same transaction');
  eq(audit.action, 'identity.number-reserved'); eq(audit.newValue.code, 'CAMP-0001');

  /* idempotent retry + mismatch rejection */
  const retry = await adapter.reserveNumber({ requestId: 'res-1', kind: 'campaign', internalId: 't1', deviceId: 'dev-2' });
  eq(retry.assignedNumber, 1, 'retry returns the same number');
  eq(retry.duplicate, true);
  eq(mock.get(U + 'meta/numbering').nextCampaignNumber, 2, 'retry allocates nothing');
  await rejectsCode(adapter.reserveNumber({ requestId: 'res-1', kind: 'campaign', internalId: 't-OTHER' }),
    'number-reservation-mismatch', 'same requestId, different internalId rejects');
  await rejectsCode(adapter.reserveNumber({ requestId: 'res-1', kind: 'customer', internalId: 't1' }),
    'number-reservation-mismatch', 'same requestId, different kind rejects');
  eq(mock.get(U + 'meta/numbering').nextCampaignNumber, 2, 'mismatch allocates nothing');

  const r2 = await adapter.reserveNumber({ requestId: 'res-2', kind: 'campaign', internalId: 't2' });
  eq(r2.code, 'CAMP-0002', 'next campaign gets the next number');
  const rc1 = await adapter.reserveNumber({ requestId: 'res-c1', kind: 'customer', internalId: 'c1', migrationId: 'mig-1' });
  eq(rc1.code, 'CUST-013', 'customer counter is independent');
  eq(mock.get(U + 'numberReservations/res-c1').migrationId, 'mig-1', 'migrationId stored on reservation');

  /* retired codes: retire, skip, idempotency, listing */
  const retire1 = await adapter.retireNumber({ code: 'CUST-014', kind: 'customer', reason: 'merged duplicate', mergedIntoInternalId: 'c1' });
  eq(retire1.duplicate, false);
  ok(mock.get(U + 'retiredNumbers/CUST-014'), 'retired doc at users/{uid}/retiredNumbers/{code}');
  ok(mock.get(U + 'auditEvents/audit-retire-CUST-014'), 'retirement audit event written');
  const retireAgain = await adapter.retireNumber({ code: 'CUST-014', kind: 'customer' });
  eq(retireAgain.duplicate, true, 'retire is idempotent');
  await rejectsCode(adapter.retireNumber({ code: 'CUST-014', kind: 'campaign' }),
    'invalid-code', 'code/kind format mismatch rejects');
  await rejectsCode(adapter.retireNumber({ code: 'CAMP-0014', kind: 'customer' }),
    'invalid-code', 'campaign code as customer rejects');
  const rc2 = await adapter.reserveNumber({ requestId: 'res-c2', kind: 'customer', internalId: 'c2' });
  eq(rc2.code, 'CUST-015', 'retired candidate CUST-014 is skipped');
  eq((await adapter.getNumbering()).nextCustomerNumber, 16, 'counter advanced past retired + assigned');
  const retiredList = await adapter.listRetiredNumbers();
  deepEq(retiredList.map(r => r.code), ['CUST-014'], 'listRetiredNumbers returns retired docs');

  /* concurrent reservations (mock serializes; emulator gate pending) */
  const before = (await adapter.getNumbering()).nextCampaignNumber;
  const results = await Promise.all([0, 1, 2, 3, 4].map(i =>
    adapter.reserveNumber({ requestId: 'res-conc-' + i, kind: 'campaign', internalId: 'tc-' + i })));
  const numbers = results.map(r => r.assignedNumber).sort((a, b) => a - b);
  deepEq(numbers, [before, before + 1, before + 2, before + 3, before + 4],
    'five concurrent reservations get five distinct consecutive numbers');
  eq((await adapter.getNumbering()).nextCampaignNumber, before + 5, 'counter advanced exactly five');

  /* validation + missing runTransaction + corrupt numbering */
  await rejectsCode(adapter.reserveNumber({ requestId: '', kind: 'campaign', internalId: 't9' }),
    'invalid-request-id', 'empty requestId rejects');
  await rejectsCode(adapter.reserveNumber({ requestId: 'a/b', kind: 'campaign', internalId: 't9' }),
    'invalid-request-id', 'requestId with slash rejects (path safety)');
  await rejectsCode(adapter.reserveNumber({ requestId: 'res-x', kind: 'tx', internalId: 't9' }),
    'invalid-kind', 'unknown kind rejects');
  await rejectsCode(adapter.reserveNumber({ requestId: 'res-x', kind: 'campaign', internalId: '' }),
    'invalid-internal-id', 'empty internalId rejects');

  const noTxMock = makeMockFirebase();
  delete noTxMock.modules.fsMod.runTransaction;
  const noTxAdapter = FB.createAdapter(noTxMock.modules);
  await rejectsCode(noTxAdapter.reserveNumber({ requestId: 'res-1', kind: 'campaign', internalId: 't1', bootstrap: true }),
    'run-transaction-unavailable', 'missing runTransaction refuses non-atomic allocation');

  const corruptMock = makeMockFirebase();
  corruptMock.set(U + 'meta/numbering', { nextCustomerNumber: 'soon', nextCampaignNumber: 5, schemaVersion: 1 });
  const corruptAdapter = FB.createAdapter(corruptMock.modules);
  await rejectsCode(corruptAdapter.reserveNumber({ requestId: 'res-1', kind: 'campaign', internalId: 't1' }),
    'numbering-corrupt', 'corrupt counter refuses instead of guessing');
  eq(corruptMock.get(U + 'numberReservations/res-1'), undefined, 'corrupt numbering wrote no reservation');

  /* two-device end-to-end union through syncNow + adapter */
  const e2e = makeMockFirebase();
  const adapterA = FB.createAdapter(e2e.modules);
  const adapterB = FB.createAdapter(e2e.modules);
  const dbA = baseDb(); const dbB = baseDb();
  dbA.deposits.push(deposit('d1', 1000));
  dbA.expenseEvents.push({ id: 'e1', campaignId: 't1', amountUsd: 2.5, updatedAt: '2026-12-01T00:00:00.000Z' });
  Sync.markChanged(dbA, 'deposits', 'd1');
  Sync.markChanged(dbA, 'expenseEvents', 'e1');
  eq((await Sync.syncNow(dbA, adapterA)).ok, true, 'device A syncs append-only records up');
  const rb = await Sync.syncNow(dbB, adapterB);
  eq(rb.ok, true); eq(rb.pulled, true, 'device B pull detects append-only rows');
  eq(dbB.deposits.length, 1, 'device B sees the deposit');
  eq(dbB.expenseEvents.length, 1, 'device B sees the expense event');
  dbB.expenseAllocations.push({ id: 'al1', expenseEventId: 'e1', campaignId: 't1', depositLotId: 'd1', kind: 'consume', amountUsd: 2.5, updatedAt: '2026-12-02T00:00:00.000Z' });
  Sync.markChanged(dbB, 'expenseAllocations', 'al1');
  await Sync.syncNow(dbB, adapterB);
  await Sync.syncNow(dbA, adapterA);
  eq(dbA.expenseAllocations.length, 1, 'device A sees B allocation (union both ways)');
  eq(dbA.deposits.length, 1, 'no duplication after round trips');
  deepEq(dbA.syncMeta.appendOnlyConflicts, [], 'clean two-device flow has no conflicts');

  console.log('phase2-sync tests: OK (' + checks + ' checks)');
}
