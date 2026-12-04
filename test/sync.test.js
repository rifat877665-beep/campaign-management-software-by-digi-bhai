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
{
  const db = baseDb();
  const st = Sync.getStatus(db, null, false, null);
  assert.strictEqual(st.state, 'cloud-off');
  const st2 = Sync.getStatus(db, { isConfigured: () => true }, false, null);
  assert.strictEqual(st2.state, 'synced');
  Sync.markChanged(db, 'customers', 'c1');
  const st3 = Sync.getStatus(db, { isConfigured: () => true }, false, null);
  assert.strictEqual(st3.state, 'pending-1');
  assert.strictEqual(st3.pending, 1);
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
