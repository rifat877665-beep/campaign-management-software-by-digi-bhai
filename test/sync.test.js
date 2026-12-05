/* Campaign Management Software by Digi Bhai — sync engine tests
   Covers: outbox queue, last-write-wins merge, tombstones, status reporting. */
const assert = require('assert');
const Sync = require('../src/sync.js');

function baseDb() {
  return {
    settings: { baseRate: 136.5 },
    customers: [{ id: 'c1', name: 'A', updatedAt: '2026-12-01T00:00:00.000Z' }],
    tx: [{ id: 't1', customerId: 'c1', paid: 1000, updatedAt: '2026-12-01T00:00:00.000Z' }],
    fund: [],
    syncMeta: { deviceId: 'dev-1', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null }
  };
}

// 1. markChanged: dedupes the outbox, stamps the record.
{
  const db = baseDb();
  Sync.markChanged(db, 'customers', 'c1');
  Sync.markChanged(db, 'customers', 'c1');
  assert.strictEqual(db.syncMeta.outbox.length, 1, 'outbox must dedupe');
  assert.ok(db.customers[0].updatedAt > '2026-12-01T00:00:00.000Z', 'record must be re-stamped');
}

// 2. Last-write-wins: newer updatedAt wins, older remote does not clobber local.
{
  const local = baseDb();
  const remote = baseDb();
  remote.customers[0] = { id: 'c1', name: 'A-remote-new', updatedAt: '2026-12-03T00:00:00.000Z' };
  remote.tx.push({ id: 't2', customerId: 'c1', paid: 500, updatedAt: '2026-12-02T00:00:00.000Z' });
  const out = Sync.mergeDb(local, remote);
  assert.strictEqual(out.customers.find(c => c.id === 'c1').name, 'A-remote-new');
  assert.strictEqual(out.tx.length, 2, 'remote-only record must appear');

  const local2 = baseDb();
  local2.customers[0] = { id: 'c1', name: 'A-local-newer', updatedAt: '2026-12-04T00:00:00.000Z' };
  const out2 = Sync.mergeDb(local2, remote);
  assert.strictEqual(out2.customers.find(c => c.id === 'c1').name, 'A-local-newer', 'newer local must win');
}

// 3. Tombstones: a deleted record stays deleted on merge, and propagates.
{
  const db = baseDb();
  Sync.markDeleted(db, 'tx', 't1');
  assert.strictEqual(db.syncMeta.tombstones.length, 1);
  assert.strictEqual(db.syncMeta.outbox.length, 0, 'deleted record leaves the outbox');
  const remote = baseDb();
  remote.tx[0] = { id: 't1', customerId: 'c1', paid: 1000, updatedAt: '2026-12-01T00:00:00.000Z' };
  const out = Sync.mergeDb(db, remote);
  assert.strictEqual(out.tx.length, 0, 'tombstone must remove the record');
  // A record changed AFTER the tombstone wins over the tombstone.
  const db2 = baseDb();
  db2.tx[0].updatedAt = '2026-12-05T00:00:00.000Z';
  const out2 = Sync.mergeDb(db2, { customers: [], tx: [], fund: [], syncMeta: { tombstones: [{ type: 'tx', id: 't1', deletedAt: '2026-12-02T00:00:00.000Z' }] } });
  assert.strictEqual(out2.tx.length, 1, 'post-tombstone edit must survive');
}

// 4. pendingChanges + clearOutbox round-trip.
{
  const db = baseDb();
  Sync.markChanged(db, 'customers', 'c1');
  const p = Sync.pendingChanges(db);
  assert.strictEqual(p.changes.length, 1);
  assert.strictEqual(p.changes[0].record.id, 'c1');
  Sync.clearOutbox(db, [{ type: 'customers', id: 'c1' }]);
  assert.strictEqual(db.syncMeta.outbox.length, 0);
}

// 5. Status honesty: no adapter -> cloud-off, never "synced".
//    HARD RULE (v2.1.4): "synced" only after a cycle actually completed.
//    Fresh state (lastSyncAt null) with an adapter must show "syncing".
{
  const db = baseDb();
  const st = Sync.getStatus(db, null, false, null);
  assert.strictEqual(st.state, 'cloud-off');
  const stFresh = Sync.getStatus(db, { isConfigured: () => true }, false, null);
  assert.strictEqual(stFresh.state, 'syncing', 'never synced must show syncing, never synced');
  db.syncMeta.lastSyncAt = '2026-12-05T00:00:00.000Z';
  const st2 = Sync.getStatus(db, { isConfigured: () => true }, false, null);
  assert.strictEqual(st2.state, 'synced');
  Sync.markChanged(db, 'customers', 'c1');
  const st3 = Sync.getStatus(db, { isConfigured: () => true }, false, null);
  assert.strictEqual(st3.state, 'pending-1');
  assert.strictEqual(st3.pending, 1);
  const stErr = Sync.getStatus(db, { isConfigured: () => true }, false, 'boom');
  assert.strictEqual(stErr.state, 'error', 'failed sync must show error, never synced');
}

// 6. syncNow without cloud or offline does nothing and says so.
(async () => {
  const db = baseDb();
  const r1 = await Sync.syncNow(db, null);
  assert.deepStrictEqual(r1, { ok: false, reason: 'cloud-off' });
  const fake = {
    isConfigured: () => true,
    push: async () => {},
    pull: async () => ({ customers: [], tx: [], fund: [] })
  };
  const r2 = await Sync.syncNow(db, fake);
  assert.strictEqual(r2.ok, true);
  assert.ok(db.syncMeta.lastSyncAt, 'lastSyncAt must be set after a sync');
  console.log('sync tests passed');
})();

// 7. queueAll (restore / repair): queues every record WITHOUT re-stamping
//    updatedAt, resets lastPulledAt, dedupes — and the status must then show
//    the pending count, never "synced".
{
  const db = baseDb();
  db.syncMeta.lastPulledAt = '2026-12-04T00:00:00.000Z';
  db.syncMeta.lastSyncAt = '2026-12-04T00:00:00.000Z';
  const before = db.customers[0].updatedAt;
  const q1 = Sync.queueAll(db);
  assert.strictEqual(q1.queued, 2, 'both records must be queued');
  assert.strictEqual(db.syncMeta.outbox.length, 2);
  assert.strictEqual(db.syncMeta.lastPulledAt, null, 'lastPulledAt must reset');
  assert.strictEqual(db.syncMeta.lastSyncAt, null, 'lastSyncAt must reset — a stale synced time must never display after restore/repair');
  assert.strictEqual(db.customers[0].updatedAt, before, 'updatedAt must NOT be re-stamped');
  const q2 = Sync.queueAll(db);
  assert.strictEqual(q2.queued, 0, 'second queueAll must not duplicate');
  assert.strictEqual(db.syncMeta.outbox.length, 2);
  const st = Sync.getStatus(db, { isConfigured: () => true }, false, null);
  assert.strictEqual(st.state, 'pending-2', 'pill must show the pending count, never "synced"');
}

// 8. pruneOutbox: drops entries whose record no longer exists locally.
{
  const db = baseDb();
  Sync.markChanged(db, 'customers', 'c1');
  Sync.markChanged(db, 'tx', 't1');
  db.tx = [];
  const n = Sync.pruneOutbox(db);
  assert.strictEqual(n, 1);
  assert.strictEqual(db.syncMeta.outbox.length, 1);
  assert.strictEqual(db.syncMeta.outbox[0].id, 'c1');
}

// 9. syncNow pull-first (the v2.1.3 restore bug, end to end): a restored db
//    (stale lastPulledAt, empty outbox) must pull the cloud's NEWER edit
//    BEFORE pushing, so the push never clobbers it.
(async () => {
  const local = {
    settings: { baseRate: 136.5 },
    customers: [{ id: 'c1', name: 'A-old', updatedAt: '2026-12-01T00:00:00.000Z' }],
    tx: [{ id: 't1', customerId: 'c1', paid: 1000, updatedAt: '2026-12-01T00:00:00.000Z' }],
    fund: [],
    syncMeta: { deviceId: 'dev-1', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: '2026-12-04T00:00:00.000Z' }
  };
  // What doRestore does: queue everything, reset the watermark.
  const q = Sync.queueAll(local);
  assert.strictEqual(q.queued, 2, 'restore must queue every record');
  assert.strictEqual(local.syncMeta.lastPulledAt, null, 'restore must reset lastPulledAt');
  assert.strictEqual(local.customers[0].updatedAt, '2026-12-01T00:00:00.000Z', 'queueAll must NOT re-stamp updatedAt');

  const cloud = {
    customers: [{ id: 'c1', name: 'A-cloud-new', updatedAt: '2026-12-03T00:00:00.000Z' }],
    tx: [{ id: 't2', customerId: 'c1', paid: 500, updatedAt: '2026-12-02T00:00:00.000Z' }],
    fund: []
  };
  const pushed = [];
  const pullCalls = [];
  const fake = {
    isConfigured: () => true,
    push: async (changes) => { for (const c of changes) pushed.push({ type: c.type, id: c.record.id, name: c.record.name }); },
    pull: async (since) => { pullCalls.push(since); return { customers: cloud.customers.map(r => ({ ...r })), tx: cloud.tx.map(r => ({ ...r })), fund: [] }; }
  };
  const r = await Sync.syncNow(local, fake);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(pullCalls.length, 2, 'pull-first + regular pull');
  assert.strictEqual(pullCalls[0], null, 'first pull must be a full pull');
  assert.strictEqual(local.customers.find(c => c.id === 'c1').name, 'A-cloud-new', 'cloud-newer edit must survive the restore sync');
  assert.ok(local.tx.some(t => t.id === 't2'), 'cloud-only record must arrive');
  const pushedC1 = pushed.find(p => p.type === 'customers' && p.id === 'c1');
  assert.ok(pushedC1, 'restored record must be pushed');
  assert.strictEqual(pushedC1.name, 'A-cloud-new', 'push must send the merged record, never the stale restored copy');
  assert.strictEqual(local.syncMeta.outbox.length, 0, 'outbox must clear after the sync');
  assert.ok(local.syncMeta.lastPulledAt, 'lastPulledAt must be set after the sync');
  console.log('sync pull-first tests passed');
})();

// 10. Normal sync (lastPulledAt set) must NOT pull-first: exactly one pull, with since.
(async () => {
  const db = baseDb();
  db.syncMeta.lastPulledAt = '2026-12-04T00:00:00.000Z';
  Sync.markChanged(db, 'customers', 'c1');
  const pullCalls = [];
  const fake = {
    isConfigured: () => true,
    push: async () => {},
    pull: async (since) => { pullCalls.push(since); return { customers: [], tx: [], fund: [] }; }
  };
  const r = await Sync.syncNow(db, fake);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(pullCalls, ['2026-12-04T00:00:00.000Z'], 'normal sync pulls once, with since');
  console.log('sync normal-path tests passed');
})();
