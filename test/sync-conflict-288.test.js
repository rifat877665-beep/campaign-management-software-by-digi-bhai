'use strict';
/* v2.8.10: append-only-push-conflict stuck pending 23 after v2.8.7
   (first expenseEvents/expense-vaqfcy1s4303w). Same append-only
   record with different execution metadata must reconcile when
   money/idempotency are identical; differing money is parked for
   review and must not block sync or stick pending. */
const assert = require('assert');
const Sync = require('../src/sync.js');
const C = require('../src/core.js');
const M = require('../src/campaign-model.js');
let checks = 0;
function ok(c, m) { checks++; assert.ok(c, m); }
function eq(a, b, m) { checks++; assert.strictEqual(a, b, m); }

const PC = { type: 'mumax', deviceId: 'dev-pc', deviceName: 'PC' };
const PHONE = { type: 'mumax', deviceId: 'dev-phone', deviceName: 'Phone' };
function expense(id, extra) {
  return {
    id, campaignId: 't1', customerId: 'c1', date: '2026-12-12',
    createdAt: '2026-12-12T00:00:00.000Z', updatedAt: '2026-12-12T00:00:00.000Z',
    actor: { ...PC }, kind: 'automated-daily-delta', amountUsd: 2.5,
    totalBeforeUsd: 10, totalAfterUsd: 12.5, metaCampaignId: '120200000000000001',
    metaAdAccountId: 'act_1', metaDailyTotalUsd: 2.5, source: 'bridge',
    sourceCommandId: 'cmd-1', dedupKey: 'dk-1',
    idempotencyKey: 'cmd:cmd-1:meta-spend', payloadHash: 'hash-pc',
    reversesEventId: '', adjustsEventId: '', note: '', migrationId: '',
    ...(extra || {})
  };
}

/* identical money, different metadata + different payloadHash = same */
{
  const a = expense('expense-vaqfcy1s4303w');
  const b = expense('expense-vaqfcy1s4303w', {
    actor: { ...PHONE }, createdAt: '2026-12-12T00:03:00.000Z',
    updatedAt: '2026-12-12T00:03:00.000Z', totalBeforeUsd: 9.5,
    payloadHash: 'hash-phone', note: 'phone copy', _syncedAt: '2026-12-12T00:04:00.000Z'
  });
  ok(Sync.sameMoneyRecord('expenseEvents', a, b), 'identical money recognized despite metadata/hash');
  eq(Sync.appendOnlyMergeDecision('expenseEvents', a, b).action, 'same', 'metadata-only divergence reconciles');
  eq(Sync.appendOnlyMergeDecision('expenseEvents', b, a).action, 'same', 'reconciles both directions');

  const diffMoney = expense('expense-vaqfcy1s4303w', { amountUsd: 3.5, totalAfterUsd: 13.5, payloadHash: 'hash-x' });
  eq(Sync.appendOnlyMergeDecision('expenseEvents', a, diffMoney).action, 'conflict', 'differing money still conflicts');
  const diffKey = expense('expense-vaqfcy1s4303w', { idempotencyKey: 'cmd:other:meta-spend' });
  eq(Sync.appendOnlyMergeDecision('expenseEvents', a, diffKey).action, 'conflict', 'different idempotency identity still conflicts');
  const legacy = expense('expense-vaqfcy1s4303w', { idempotencyKey: '', payloadHash: '', actor: { ...PHONE } });
  eq(Sync.appendOnlyMergeDecision('expenseEvents', a, legacy).action, 'same', 'legacy unkeyed copy reconciles on money');
}

/* set-total dual execution: different delta, same totalAfter = same */
{
  const a = expense('expense-total', { kind: 'set-total', amountUsd: 2.5, totalBeforeUsd: 10, totalAfterUsd: 12.5, payloadHash: 'h1' });
  const b = expense('expense-total', { kind: 'set-total', amountUsd: 3.0, totalBeforeUsd: 9.5, totalAfterUsd: 12.5, payloadHash: 'h2', actor: { ...PHONE } });
  eq(Sync.appendOnlyMergeDecision('expenseEvents', a, b).action, 'same', 'same set-total outcome reconciles');
  const c = expense('expense-total', { kind: 'set-total', amountUsd: 3.0, totalBeforeUsd: 9.5, totalAfterUsd: 13.0, payloadHash: 'h3' });
  eq(Sync.appendOnlyMergeDecision('expenseEvents', a, c).action, 'conflict', 'different set-total outcome conflicts');
}

/* audit oldValue / deposit lotSequence are execution metadata */
{
  const au = { id: 'audit-1', at: '2026-12-12T00:00:00.000Z', updatedAt: '2026-12-12T00:00:00.000Z', actor: { ...PC }, action: 'expense.set-total', entityType: 'expenseEvent', entityId: 'e1', customerId: 'c1', campaignId: 't1', oldValue: { used: 10 }, newValue: { used: 12.5, delta: 2.5 }, reason: '', idempotencyKey: 'k-audit', payloadHash: 'ha1', relatedIds: ['t1'] };
  const au2 = { ...au, actor: { ...PHONE }, oldValue: { used: 9.5 }, payloadHash: 'ha2' };
  eq(Sync.appendOnlyMergeDecision('auditEvents', au, au2).action, 'same', 'audit same outcome, different oldValue reconciles');
  const dep = { id: 'lot-1', campaignId: 't1', customerId: 'c1', lotSequence: 1, kind: 'initial', status: 'active', date: '2026-12-12', createdAt: '2026-12-12T00:00:00.000Z', updatedAt: '2026-12-12T00:00:00.000Z', actor: { ...PC }, paidBdt: 14000, marginPct: 20, marginExplicit: true, marginBdt: 2800, netBdt: 11200, rate: 140, dollars: 80, idempotencyKey: 'k-lot', payloadHash: 'hl1', note: '' };
  const dep2 = { ...dep, lotSequence: 2, actor: { ...PHONE }, payloadHash: 'hl2' };
  eq(Sync.appendOnlyMergeDecision('deposits', dep, dep2).action, 'same', 'deposit same money, different lotSequence reconciles');
  eq(Sync.appendOnlyMergeDecision('deposits', dep, { ...dep2, paidBdt: 15000 }).action, 'conflict', 'deposit differing money conflicts');
}

/* two-device duplicate execution through the real model */
function baseDb(deviceId, used) {
  const d = C.ensure(C.defaultDb());
  d.settings.baseRate = 140; d.settings.marginPct = 23;
  d.customers.push({ id: 'c1', code: 'CUST-001', name: 'Client', page: 'Page', phone: '01', heldCarry: [], carriedForward: [] });
  d.tx.push({ id: 't1', customerId: 'c1', campaignNumber: 1, date: '2026-12-01', page: 'Page', paid: 14000, rate: 140, marginPct: 20, used, status: 'Running', note: '' });
  d.syncMeta = { deviceId, outbox: [], tombstones: [], lastSyncAt: '2026-12-01T00:00:00.000Z', lastPulledAt: '2026-12-01T00:00:00.000Z', appendOnlyConflicts: [] };
  return d;
}
{
  const pc = baseDb('dev-pc', 10), phone = baseDb('dev-phone', 9.5);
  const opts = actor => ({ tx: null, totalUsd: 12.5, date: '2026-12-12', kind: 'set-total', actor, reason: 'bridge set-total', createOpeningIfNeeded: true, idempotencyKey: 'cmd:cmd-total:set-total' });
  const r1 = M.recordExpense(pc, { ...opts(PC), tx: pc.tx[0] });
  const r2 = M.recordExpense(phone, { ...opts(PHONE), tx: phone.tx[0] });
  ok(r1.ok && r2.ok, 'both devices executed');
  eq(r1.record.id, r2.record.id, 'deterministic expense id identical');
  ok(r1.record.amountUsd !== r2.record.amountUsd, 'delta really differs by device state');
  eq(Sync.appendOnlyMergeDecision('expenseEvents', r1.record, r2.record).action, 'same', 'dual execution reconciles, no conflict');
}

(async () => {
  /* pending-23 shape: 23 metadata-diverged duplicates + 1 genuine
     differing-money record. All pending must clear; genuine stays
     in review; sync completes; cloud money never overwritten. */
  const db = baseDb('dev-phone', 12.5);
  const remote = baseDb('dev-pc', 12.5);
  for (let i = 0; i < 23; i++) {
    const id = 'expense-dup-' + i;
    const key = 'cmd:cmd-' + i + ':meta-spend';
    db.expenseEvents.push(expense(id, { idempotencyKey: key, actor: { ...PHONE }, payloadHash: 'phone-' + i, totalBeforeUsd: 9.5 }));
    remote.expenseEvents.push(expense(id, { idempotencyKey: key, payloadHash: 'pc-' + i }));
    Sync.markChanged(db, 'expenseEvents', id);
  }
  db.expenseEvents.push(expense('expense-genuine', { idempotencyKey: 'cmd:g:meta-spend', amountUsd: 99, totalAfterUsd: 109, payloadHash: 'phone-g' }));
  remote.expenseEvents.push(expense('expense-genuine', { idempotencyKey: 'cmd:g:meta-spend', amountUsd: 2.5, payloadHash: 'pc-g' }));
  Sync.markChanged(db, 'expenseEvents', 'expense-genuine');
  eq(db.syncMeta.outbox.length, 24, 'stuck pending reproduced');
  let pushed = [];
  const adapter = {
    isConfigured: () => true,
    pull: async () => JSON.parse(JSON.stringify(remote)),
    push: async changes => { pushed = changes; return { pushed: changes.length, conflicts: [], failed: [], skippedSame: [], skippedStale: [] }; }
  };
  const r = await Sync.syncNow(db, adapter);
  eq(r.ok, true, 'sync completes — conflict does not block');
  eq(r.pending, 0, 'pending clears');
  eq(db.syncMeta.outbox.length, 0, 'outbox empty');
  eq(db.syncMeta.lastSyncError, null, 'sync error cleared');
  ok(db.syncMeta.lastSyncAt > '2026-12-01T00:00:00.000Z', 'completed cycle stamped');
  eq(db.syncMeta.appendOnlyConflicts.length, 1, 'only genuine differing-money kept for review');
  eq(db.syncMeta.appendOnlyConflicts[0].id, 'expense-genuine', 'genuine conflict preserved');
  eq(db.syncMeta.appendOnlyConflicts[0].local.amountUsd, 99, 'divergent local copy preserved in review');
  eq(db.syncMeta.appendOnlyConflicts[0].remote.amountUsd, 2.5, 'cloud copy preserved in review');
  eq(db.expenseEvents.find(e => e.id === 'expense-genuine').amountUsd, 2.5, 'display record is cloud copy, money not overwritten');
  eq(db.expenseEvents.length, 24, 'no record lost or duplicated');
  const cls = Sync.classifyAppendOnlyConflicts(db.syncMeta.appendOnlyConflicts);
  eq(cls.genuine, 1, 'classified genuine for Settings');
  eq(cls.duplicates, 0, 'duplicates reconciled, not counted genuine');
  /* retry: parked conflict does not re-stick pending */
  const r2 = await Sync.syncNow(db, adapter);
  eq(r2.ok, true, 'retry completes');
  eq(r2.pending, 0, 'retry pending stays 0');
  eq(db.syncMeta.appendOnlyConflicts.length, 1, 'review entry not duplicated');

  console.log('sync-conflict-288: ' + checks + ' checks PASS');
})().catch(e => { console.error(e); process.exit(1); });
