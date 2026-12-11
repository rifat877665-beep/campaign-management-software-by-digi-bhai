'use strict';
/* v2.8.1 sync regression (12 Dec 2026): PC + phone both executed the
   same bridge commands; deterministic append-only ids were identical
   but createdAt/at/actor differed, so the push pre-read threw
   append-only-push-conflict for the WHOLE batch and the outbox stuck
   at 32 pending. Covers: volatile-field identity for idempotency-
   keyed records (merge both directions), same key+payloadHash =
   same record, genuine conflict isolation (one bad record never
   blocks the batch, stays pending with error recorded), Bug 1 pill
   honesty, retry backoff schedule, bridge single-executor claim,
   and the pending-32 two-device recovery proof (mock Firestore —
   no live/production data). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Sync = require('../src/sync.js');
const C = require('../src/core.js');
const M = require('../src/campaign-model.js');
const I18n = require('../src/i18n.js');

let checks = 0;
function ok(cond, msg) { checks++; assert.ok(cond, msg); }
function eq(actual, expected, msg) { checks++; assert.strictEqual(actual, expected, msg); }
function deepEq(actual, expected, msg) { checks++; assert.deepStrictEqual(actual, expected, msg); }
function near(actual, expected, msg) { checks++; assert.ok(Math.abs(actual - expected) < 0.005, msg + ' (' + actual + ' vs ' + expected + ')'); }

const PC = { type: 'mumax', deviceId: 'dev-pc', deviceName: 'PC' };
const PHONE = { type: 'mumax', deviceId: 'dev-phone', deviceName: 'Phone' };

function expense(id, extra) {
  return {
    id, campaignId: 't1', customerId: 'c1', date: '2026-12-12',
    createdAt: '2026-12-12T00:00:00.000Z', updatedAt: '2026-12-12T00:00:00.000Z',
    actor: { ...PC }, kind: 'automated-daily-delta', amountUsd: 2.5,
    totalBeforeUsd: 0, totalAfterUsd: 2.5, metaCampaignId: '120200000000000001',
    metaAdAccountId: 'act_1', metaDailyTotalUsd: 2.5, source: 'bridge',
    sourceCommandId: 'cmd-1', dedupKey: 'dk-1',
    idempotencyKey: 'cmd:cmd-1:meta-spend', payloadHash: 'hash-1',
    reversesEventId: '', adjustsEventId: '', note: '', migrationId: '',
    ...(extra || {})
  };
}

/* ---------- volatile identity: dual execution = same record ---------- */
{
  const a = expense('expense-1');
  const b = expense('expense-1', {
    createdAt: '2026-12-12T00:00:07.000Z', updatedAt: '2026-12-12T00:00:07.000Z',
    actor: { ...PHONE }, _syncedAt: '2026-12-12T00:00:08.000Z'
  });
  eq(Sync.appendOnlyContentKey(a), Sync.appendOnlyContentKey(b),
    'keyed record: createdAt/actor/updatedAt/_syncedAt are volatile');
  eq(Sync.appendOnlyMergeDecision('expenseEvents', a, b).action, 'same', 'PC copy vs phone copy = same');
  eq(Sync.appendOnlyMergeDecision('expenseEvents', b, a).action, 'same', 'phone copy vs PC copy = same (both directions)');

  const auditA = { id: 'audit-1', at: '2026-12-12T00:00:00.000Z', updatedAt: '2026-12-12T00:00:00.000Z', actor: { ...PC }, action: 'expense.automated-daily-delta', entityType: 'expenseEvent', entityId: 'expense-1', idempotencyKey: 'cmd:cmd-1:meta-spend:audit', payloadHash: 'h-audit', oldValue: { used: 0 }, newValue: { used: 2.5 } };
  const auditB = { ...auditA, at: '2026-12-12T00:00:09.000Z', updatedAt: '2026-12-12T00:00:09.000Z', actor: { ...PHONE } };
  eq(Sync.appendOnlyMergeDecision('auditEvents', auditA, auditB).action, 'same', 'audit at/actor volatile for keyed record');

  const unA = { id: 'unmatched-1', receivedAt: '2026-12-12T00:00:00.000Z', updatedAt: '2026-12-12T00:00:00.000Z', expenseDate: '2026-12-12', amountUsd: 3.5, status: 'pending', idempotencyKey: 'cmd:cmd-2:unmatched', payloadHash: 'h-un', auditEventIds: ['audit-9'] };
  const unB = { ...unA, receivedAt: '2026-12-12T00:01:00.000Z', updatedAt: '2026-12-12T00:01:00.000Z' };
  eq(Sync.appendOnlyMergeDecision('unmatchedExpenses', unA, unB).action, 'same', 'unmatched receivedAt is a creation stamp');

  /* Unkeyed records keep stamp/actor as content. */
  const u1 = expense('expense-2', { idempotencyKey: '', payloadHash: '' });
  const u2 = expense('expense-2', { idempotencyKey: '', payloadHash: '', createdAt: '2026-12-12T01:00:00.000Z', actor: { ...PHONE } });
  ok(Sync.appendOnlyContentKey(u1) !== Sync.appendOnlyContentKey(u2), 'unkeyed record: createdAt/actor stay content');
  eq(Sync.appendOnlyMergeDecision('expenseEvents', u1, u2).action, 'conflict', 'unkeyed same-id divergence still conflicts');

  /* Same key + same payloadHash, diverged non-payload metadata = same event. */
  const d1 = expense('expense-1', { totalBeforeUsd: 0, totalAfterUsd: 2.5 });
  const d2 = expense('expense-1', { totalBeforeUsd: 5, totalAfterUsd: 7.5, actor: { ...PHONE }, createdAt: '2026-12-12T00:02:00.000Z' });
  ok(Sync.sameIdempotentRecord(d1, d2), 'same key+hash recognized');
  eq(Sync.appendOnlyMergeDecision('expenseEvents', d1, d2).action, 'same', 'same key+hash never conflicts');

  /* Genuinely different payload (hash differs) = conflict. */
  const g = expense('expense-1', { amountUsd: 9.99, payloadHash: 'hash-OTHER' });
  eq(Sync.appendOnlyMergeDecision('expenseEvents', a, g).action, 'conflict', 'different payloadHash conflicts');
  const otherKey = expense('expense-1', { idempotencyKey: 'cmd:cmd-OTHER:meta-spend' });
  eq(Sync.appendOnlyMergeDecision('expenseEvents', a, otherKey).action, 'conflict', 'different idempotencyKey conflicts');

  /* Dual resolution of one unmatched receipt = one transition. */
  const resA = { ...unA, status: 'assigned', assignedCampaignId: 't1', assignedExpenseEventId: 'expense-1', resolvedAt: '2026-12-12T01:00:00.000Z', resolvedBy: 'mumax', resolutionNote: 'ok', updatedAt: '2026-12-12T01:00:00.000Z' };
  const resB = { ...resA, resolvedAt: '2026-12-12T01:00:05.000Z', updatedAt: '2026-12-12T01:00:05.000Z', auditEventIds: ['audit-9', 'audit-10'] };
  const dec = Sync.appendOnlyMergeDecision('unmatchedExpenses', resA, resB);
  ok(dec.action !== 'conflict', 'same resolution on both devices is not a conflict');
  deepEq(dec.record.auditEventIds.sort(), ['audit-10', 'audit-9'], 'audit ids unioned');
  const resOther = { ...resA, status: 'resolved-invalid-source', assignedCampaignId: '', assignedExpenseEventId: '' };
  eq(Sync.appendOnlyMergeDecision('unmatchedExpenses', resA, resOther).action, 'conflict', 'divergent resolution still conflicts');
}

/* ---------- Bug 1: pill clears on recovery, never fake-synced ---------- */
{
  const adapter = { isConfigured: () => true };
  const db = { syncMeta: { outbox: [], tombstones: [], lastSyncAt: '2026-12-12T01:00:00.000Z', appendOnlyConflicts: [] } };
  eq(Sync.getStatus(db, adapter, false, { message: 'boom', at: '2026-12-12T00:59:00.000Z' }).state, 'synced',
    'pending 0 + completed cycle after the error: pill clears by itself');
  eq(Sync.getStatus(db, adapter, false, { message: 'boom', at: '2026-12-12T01:01:00.000Z' }).state, 'error',
    'error after the last completed cycle stays visible');
  db.syncMeta.outbox.push({ type: 'tx', id: 't1' });
  const st = Sync.getStatus(db, adapter, false, { message: 'boom', at: '2026-12-12T00:59:00.000Z' });
  eq(st.state, 'error', 'pending > 0: error stays (no fake synced)');
  eq(st.error, 'boom', 'real error reason on status');
  eq(st.pending, 1, 'pending count on status');
  db.syncMeta.outbox = []; db.syncMeta.lastSyncAt = null;
  eq(Sync.getStatus(db, adapter, false, { message: 'boom', at: '2026-12-12T00:59:00.000Z' }).state, 'error',
    'never completed a cycle: error stays');
}

/* ---------- retry backoff schedule ---------- */
{
  deepEq(Sync.SYNC_RETRY_DELAYS_MS, [30000, 60000, 120000, 300000], '30s/1m/2m/5m schedule');
  eq(Sync.nextSyncRetryDelay(0), 30000); eq(Sync.nextSyncRetryDelay(1), 60000);
  eq(Sync.nextSyncRetryDelay(2), 120000); eq(Sync.nextSyncRetryDelay(3), 300000);
  eq(Sync.nextSyncRetryDelay(99), 300000, 'backoff caps at 5m');
}

/* ---------- EN/BN parity for the new strings + app wiring ---------- */
{
  for (const k of ['sync.pendingLabel', 'sync.errorReason', 'sync.conflictsLabel']) {
    ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], k + ' exists in EN and BN');
  }
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  ok(app.includes('scheduleSyncRetry'), 'app arms auto-retry after sync failure');
  ok(app.includes('settingsSyncError') && app.includes('settingsSyncPending'), 'Settings shows error reason + pending');
  ok(app.includes('error: lastSyncError'), 'state.json carries sync.error');
  ok(app.includes('claimBridgeCommand'), 'bridge single-executor claim wired');
  const du = fs.readFileSync(path.join(__dirname, '..', 'src', 'drive-updater.js'), 'utf8');
  ok(du.includes('appendOnlyConflicts: num(sy.appendOnlyConflicts)'), 'bridge state whitelist passes error/conflicts');
}

/* ---------- mock Firestore (same shape as phase2-sync mock) ---------- */
function makeMockFirebase() {
  const store = new Map();
  const failPaths = new Set();
  let txChain = Promise.resolve();
  const clone = v => JSON.parse(JSON.stringify(v));
  const pathOf = ref => ref._path.join('/');
  const auth = { currentUser: { uid: 'uid-test', email: 'user@example.com' } };
  const fsMod = {
    getFirestore: () => ({}),
    collection: (db, ...p) => ({ _path: p }),
    doc: (first, ...rest) => ({ _path: first && first._path ? [...first._path, ...rest] : rest }),
    query: (colRef, ...conds) => ({ _query: true, _col: colRef, _conds: conds }),
    where: (field, op, value) => ({ field, op, value }),
    deleteField: () => ({ __deleteField: true }),
    setDoc: async (ref, data, opts) => {
      const key = pathOf(ref);
      if (failPaths.has(key)) throw new Error('mock-write-failed: ' + key);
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
      if (q._query) for (const c of q._conds || []) {
        if (c.field === 'updatedAt') rows = rows.filter(r => (r.data().updatedAt || '') >= c.value);
      }
      return { forEach: cb => rows.forEach(cb) };
    },
    onSnapshot: () => () => {},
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
  return {
    modules: { appMod: { initializeApp: () => ({}) }, authMod: { getAuth: () => auth }, fsMod },
    store, failPaths,
    get: p => store.get(p),
    set: (p, data) => store.set(p, clone(data))
  };
}

function baseDb(deviceId) {
  const d = C.ensure(C.defaultDb());
  d.settings.baseRate = 140; d.settings.marginPct = 23;
  d.customers.push({ id: 'c1', code: 'CUST-001', name: 'Client', page: 'Page', phone: '01', heldCarry: [], carriedForward: [] });
  d.tx.push({ id: 't1', customerId: 'c1', campaignNumber: 1, date: '2026-12-01', page: 'Page', paid: 0, rate: 140, marginPct: 20, used: 0, status: 'Running', note: '' });
  d.syncMeta = { deviceId, outbox: [], tombstones: [], lastSyncAt: '2026-12-01T00:00:00.000Z', lastPulledAt: '2026-12-01T00:00:00.000Z', appendOnlyConflicts: [] };
  return d;
}
/* The same bridge commands, executed on one device: an initial
   deposit + 11 daily-spend expenses, each with the deterministic
   idempotency key the bridge derives from the command id. */
function executeCommands(db, actor, nowBase) {
  const tx = db.tx[0];
  const changed = [];
  const dep = M.recordDepositLot(db, {
    tx, paidBdt: 14000, marginPct: 20, rate: 140, date: '2026-12-12',
    actor, now: nowBase, idempotencyKey: 'cmd:cmd-deposit:initial-lot'
  });
  assert.ok(dep.ok, 'deposit ok');
  changed.push(...dep.changed);
  for (let i = 0; i < 11; i++) {
    const r = M.recordExpense(db, {
      tx, amountUsd: 1, date: '2026-12-12', kind: 'automated-daily-delta',
      actor, now: new Date(new Date(nowBase).getTime() + (i + 1) * 1000).toISOString(),
      idempotencyKey: 'cmd:cmd-spend-' + i + ':meta-spend'
    });
    assert.ok(r.ok, 'expense ' + i + ' ok');
    changed.push(...r.changed);
  }
  for (const ch of changed) Sync.markChanged(db, ch.type, ch.id);
  return db.syncMeta.outbox.length;
}

(async () => {
  global.window = { __FIREBASE_CONFIG__: { apiKey: 'test-only-not-a-real-key' } };
  delete require.cache[require.resolve('../src/sync-firebase.js')];
  const FB = require('../src/sync-firebase.js');
  const U = 'users/uid-test/';

  /* ===== pending-32 recovery: both devices executed, PC syncs
     first, phone's stuck outbox must clear with no loss/dup ===== */
  {
    const mock = makeMockFirebase();
    const adapterPC = FB.createAdapter(mock.modules);
    const adapterPhone = FB.createAdapter(mock.modules);
    const dbPC = baseDb('dev-pc');
    const dbPhone = baseDb('dev-phone');
    executeCommands(dbPC, PC, '2026-12-12T01:00:00.000Z');
    const stuckPending = executeCommands(dbPhone, PHONE, '2026-12-12T01:00:07.000Z');
    ok(stuckPending >= 32, 'phone outbox reproduces the stuck batch (' + stuckPending + ' pending)');
    eq(dbPC.expenseEvents.length, 11); eq(dbPhone.expenseEvents.length, 11);
    deepEq(dbPC.expenseEvents.map(e => e.id).sort(), dbPhone.expenseEvents.map(e => e.id).sort(),
      'deterministic ids identical on both devices');
    ok(dbPC.expenseEvents[0].createdAt !== dbPhone.expenseEvents[0].createdAt, 'createdAt really differs');
    ok(dbPC.expenseEvents[0].actor.deviceId !== dbPhone.expenseEvents[0].actor.deviceId, 'actor really differs');

    const rPC = await Sync.syncNow(dbPC, adapterPC);
    eq(rPC.ok, true, 'PC sync completes');
    eq(dbPC.syncMeta.outbox.length, 0, 'PC outbox empty');

    const rPhone = await Sync.syncNow(dbPhone, adapterPhone);
    eq(rPhone.ok, true, 'phone sync completes — no append-only-push-conflict throw');
    eq(dbPhone.syncMeta.outbox.length, 0, 'stuck outbox fully clears after update');
    ok(rPhone.skippedSame.length >= 32, 'identical records skipped as same (' + rPhone.skippedSame.length + ')');
    deepEq(dbPhone.syncMeta.appendOnlyConflicts, [], 'no conflicts from dual execution');
    eq(dbPhone.syncMeta.lastSyncError, null, 'error cleared after completed cycle');
    ok(dbPhone.syncMeta.lastSyncAt > '2026-12-01T00:00:00.000Z', 'lastSyncAt stamped by completed cycle');

    const rPC2 = await Sync.syncNow(dbPC, adapterPC);
    eq(rPC2.ok, true, 'PC re-sync completes');
    for (const col of ['deposits', 'expenseEvents', 'expenseAllocations', 'auditEvents']) {
      eq(dbPC[col].length, dbPhone[col].length, col + ' count converged');
      deepEq(dbPC[col].map(r => r.id).sort(), dbPhone[col].map(r => r.id).sort(), col + ' ids converged, no duplicates');
    }
    eq(dbPhone.expenseEvents.length, 11, 'spend counted once, not twice');
    near(dbPC.tx[0].used, 11, 'PC used'); near(dbPhone.tx[0].used, 11, 'phone used');
    near(M.lotBalances(dbPC, 't1').remainingTotal, M.lotBalances(dbPhone, 't1').remainingTotal, 'lot balances identical');
    near(M.lotBalances(dbPhone, 't1').remainingTotal, 69, 'remaining = 80 - 11');
    ok(M.validateCampaignInvariants(dbPC, dbPC.tx[0]).ok, 'PC invariants');
    ok(M.validateCampaignInvariants(dbPhone, dbPhone.tx[0]).ok, 'phone invariants');
    const cloudExpenses = [...mock.store.keys()].filter(k => k.startsWith(U + 'expenseEvents/'));
    eq(cloudExpenses.length, 11, 'cloud holds each expense once');
  }

  /* ===== genuine conflict: isolated, stays pending, rest syncs ===== */
  {
    const mock = makeMockFirebase();
    const adapter = FB.createAdapter(mock.modules);
    const cloudDep = {
      id: 'lot-1', campaignId: 't1', customerId: 'c1', lotSequence: 1, kind: 'initial', status: 'active',
      date: '2026-12-12', createdAt: '2026-12-12T01:00:00.000Z', updatedAt: '2026-12-12T01:00:00.000Z',
      actor: { ...PC }, paidBdt: 1000, marginPct: 20, marginExplicit: true, marginBdt: 200, netBdt: 800,
      rate: 140, dollars: 5.71, idempotencyKey: 'cmd:cmd-a:lot', payloadHash: 'hash-a', note: '', migrationId: ''
    };
    await adapter.push([{ type: 'deposits', record: cloudDep }], []);
    const db = baseDb('dev-phone');
    db.deposits.push({ ...cloudDep, paidBdt: 1500, payloadHash: 'hash-b', idempotencyKey: 'cmd:cmd-b:lot', actor: { ...PHONE } });
    db.expenseEvents.push(expense('expense-good'));
    Sync.markChanged(db, 'deposits', 'lot-1');
    Sync.markChanged(db, 'expenseEvents', 'expense-good');
    Sync.markChanged(db, 'customers', 'c1');
    const lastSyncBefore = db.syncMeta.lastSyncAt;
    const r = await Sync.syncNow(db, adapter);
    eq(r.ok, false, 'partial cycle is not ok');
    eq(r.partial, true, 'partial flagged');
    eq(r.pending, 1, 'only the conflicting record stays pending');
    eq(db.syncMeta.outbox.length, 1); eq(db.syncMeta.outbox[0].type, 'deposits');
    ok(mock.get(U + 'expenseEvents/expense-good'), 'good expense in same batch synced');
    ok(mock.get(U + 'customers/c1'), 'good customer in same batch synced');
    eq(mock.get(U + 'deposits/lot-1').paidBdt, 1000, 'cloud history not overwritten');
    eq(db.syncMeta.lastSyncAt, lastSyncBefore, 'lastSyncAt NOT stamped by partial cycle (no fake synced)');
    ok(db.syncMeta.lastSyncError && /append-only-push-conflict/.test(db.syncMeta.lastSyncError.message),
      'real error reason recorded on syncMeta');
    eq(db.syncMeta.lastSyncError.pending, 1, 'pending count recorded with error');
    eq(db.syncMeta.appendOnlyConflicts.length, 1, 'conflict surfaced for review');
    eq(db.syncMeta.appendOnlyConflicts[0].local.paidBdt, 1500, 'local copy preserved in conflict');
    eq(db.syncMeta.appendOnlyConflicts[0].remote.paidBdt, 1000, 'cloud copy preserved in conflict');
    const st = Sync.getStatus(db, adapter, false, db.syncMeta.lastSyncError);
    eq(st.state, 'error', 'pill shows error while conflict pending');
    ok(/append-only-push-conflict/.test(st.error), 'pill status carries reason');
    /* Retry hits the same isolated conflict — still no throw, no block. */
    const r2 = await Sync.syncNow(db, adapter);
    eq(r2.partial, true); eq(r2.pending, 1, 'retry: conflict still isolated pending');
    eq(db.syncMeta.appendOnlyConflicts.length, 1, 'conflict not duplicated on retry');
  }

  /* ===== failed write isolation ===== */
  {
    const mock = makeMockFirebase();
    const adapter = FB.createAdapter(mock.modules);
    mock.failPaths.add(U + 'expenseEvents/expense-bad');
    const db = baseDb('dev-pc');
    db.expenseEvents.push(expense('expense-bad'), expense('expense-ok', { idempotencyKey: 'k-ok', payloadHash: 'h-ok' }));
    Sync.markChanged(db, 'expenseEvents', 'expense-bad');
    Sync.markChanged(db, 'expenseEvents', 'expense-ok');
    const r = await Sync.syncNow(db, adapter);
    eq(r.partial, true, 'one failed write = partial, not throw');
    eq(r.pending, 1, 'failed record stays pending');
    ok(mock.get(U + 'expenseEvents/expense-ok'), 'other record pushed');
    ok(/mock-write-failed/.test(db.syncMeta.lastSyncError.message), 'write failure reason recorded');
    mock.failPaths.clear();
    const r2 = await Sync.syncNow(db, adapter);
    eq(r2.ok, true, 'retry after failure completes');
    eq(db.syncMeta.outbox.length, 0, 'outbox clears on retry');
    eq(db.syncMeta.lastSyncError, null, 'error clears on completed retry (Bug 1)');
  }

  /* ===== bridge single-executor claim ===== */
  {
    const mock = makeMockFirebase();
    const aPC = FB.createAdapter(mock.modules);
    const aPhone = FB.createAdapter(mock.modules);
    const [c1, c2] = await Promise.all([
      aPC.claimBridgeCommand('cmd-race-1', 'dev-pc', { now: '2026-12-12T02:00:00.000Z' }),
      aPhone.claimBridgeCommand('cmd-race-1', 'dev-phone', { now: '2026-12-12T02:00:00.000Z' })
    ]);
    eq([c1, c2].filter(c => c.claimed).length, 1, 'exactly one device wins the claim race');
    const loser = c1.claimed ? c2 : c1;
    ok(loser.ownerDeviceId, 'loser learns the owner and skips');
    const winnerAdapter = c1.claimed ? aPC : aPhone;
    const winnerDev = c1.claimed ? 'dev-pc' : 'dev-phone';
    const again = await winnerAdapter.claimBridgeCommand('cmd-race-1', winnerDev, { now: '2026-12-12T02:01:00.000Z' });
    eq(again.claimed, true); eq(again.duplicate, true, 'same-device re-claim is duplicate (retry path)');
    const loserAdapter = c1.claimed ? aPhone : aPC;
    const loserDev = c1.claimed ? 'dev-phone' : 'dev-pc';
    const fresh = await loserAdapter.claimBridgeCommand('cmd-race-1', loserDev, { now: '2026-12-12T02:10:00.000Z' });
    eq(fresh.claimed, false, 'fresh claim blocks the other device');
    const takeover = await loserAdapter.claimBridgeCommand('cmd-race-1', loserDev, { now: '2026-12-12T02:16:00.000Z' });
    eq(takeover.claimed, true); eq(takeover.takeover, true, 'stale claim (>15m) can be taken over — command never sticks forever');
    await assert.rejects(aPC.claimBridgeCommand('bad/id', 'dev-pc'), e => e.code === 'invalid-command-id'); checks++;
    await assert.rejects(aPC.claimBridgeCommand('cmd-x', ''), e => e.code === 'invalid-device-id'); checks++;
  }

  console.log('sync-regression-281 tests: OK (' + checks + ' checks)');
})().catch(e => { console.error('sync-regression-281 tests FAILED:', e); process.exit(1); });
