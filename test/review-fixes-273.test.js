'use strict';
/* CM Software v2.7.3 — the v2.7.2 repair's leftover: a stale carriedIn
   that a `delete` could not remove, because the Firestore push uses
   {merge:true} and a merge keeps a field that is absent from the
   written document. Live get_data (10 Dec 2026, 16:23 Dhaka) proved
   it: the v2.7.2 repair DID finalize the 4 old campaigns and DID set
   paid/rate/margin on the 4 new carry-funded txs, but all 4 new txs
   still carry a stale carriedIn, so calcTx doubles their dollars:
   - Abul Bashar: new tx mxguh5v495m60u, paid 966, rate 136.5, margin
     23%, carriedIn $5.45, used $1.02 -> displayed $9.88, correct $4.43
   - Priya: new tx mxguf7qicy457v, paid 9158, rate 136.5, margin 25%,
     carriedIn $50.32, used $2.26 -> displayed $98.38, correct $48.06
   - Aslam: new tx mxgugiiveggrjs, paid 1365, rate 136.5, margin 23%,
     carriedIn $7.70, used $1.75 -> displayed $13.65, correct $5.95
   - Israt Jahan: new tx mxgotw8kzrlowe, paid 2143, rate 136.5, margin
     23%, carriedIn $12.09, used $1.89 -> displayed $22.29, correct
     $10.20
   Total stale carriedIn $75.56 — the same $75.56 that made "More
   reserve needed" read $112 instead of the correct ~$37.
   The fix (this version): (1) a new one-time repair
   repairV273CarriedIn sets carriedIn = 0 (a VALUE change — the merge
   DOES carry it); (2) repairV270Carried + finalizeCarriedSources no
   longer `delete` carriedIn — they set it to 0; (3) the sync layer
   propagates real field deletions via deleteField() sentinels, so a
   future `delete` cannot silently fail again; (4) calcTx ignores a
   stale carriedIn when the tx's dollars are fully determined by its
   own paid/rate (paid>0 AND stored rate>0) — defence in depth, with
   proof the maths is unchanged for every other tx shape. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/core.js');
const Sync = require('../src/sync.js');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const coreSrc = fs.readFileSync(path.join(SRC, 'core.js'), 'utf8');
const syncSrc = fs.readFileSync(path.join(SRC, 'sync.js'), 'utf8');
const syncFirebaseSrc = fs.readFileSync(path.join(SRC, 'sync-firebase.js'), 'utf8');

let passed = 0;
const pending = [];
function check(name, fn) {
  const r = fn();
  if (r && typeof r.then === 'function') return r.then(() => { passed++; console.log('PASS ' + name); });
  passed++;
  console.log('PASS ' + name);
}
function chk(name, fn) { pending.push(check(name, fn)); }
function approx(a, b, msg) { assert.ok(Math.abs(a - b) < 0.005, (msg || '') + ' expected ' + b + ', got ' + a); }
function approx2(a, b, msg) { assert.ok(Math.abs(a - b) < 0.01, (msg || '') + ' expected ' + b + ', got ' + a); }

function mkDb() {
  const db = C.defaultDb();
  db.settings.baseRate = 136.5;
  db.settings.marginPct = 23;
  return db;
}
/* The 4 live pairs, EXACTLY as get_data returned them (10 Dec 2026):
   old source Completed (paid = BDT(used), remaining $0) + new Running
   tx with the v2.7.2 repair's paid/rate/margin and the stale
   carriedIn it could not delete. */
function seedLivePairs(db) {
  const pairs = [
    { custId: 'abul', name: 'Abul Bashar', page: 'Abul Bashar', oldId: 'mx8422mlbepx79', oldPaid: 8834, oldUsed: 49.83, newId: 'mxguh5v495m60u', newPaid: 966, rate: 136.5, margin: 23, carried: 5.45, used: 1.02 },
    { custId: 'priya', name: 'Priya', page: 'Butterfly Real Estate', oldId: 'mx844fsaalmuhy', oldPaid: 5542, oldUsed: 30.45, newId: 'mxguf7qicy457v', newPaid: 9158, rate: 136.5, margin: 25, carried: 50.32, used: 2.26 },
    { custId: 'aslam', name: 'Aslam', page: 'Aslam', oldId: 'mx849hft315x9p', oldPaid: 4575, oldUsed: 25.81, newId: 'mxgugiiveggrjs', newPaid: 1365, rate: 136.5, margin: 23, carried: 7.70, used: 1.75 },
    { custId: 'israt', name: 'Israt Jahan', page: 'Israt Investment Property', oldId: 'mxad1adaojtd3e', oldPaid: 2858, oldUsed: 16.12, newId: 'mxgotw8kzrlowe', newPaid: 2143, rate: 136.5, margin: 23, carried: 12.09, used: 1.89 }
  ];
  for (const p of pairs) {
    db.customers.push({ id: p.custId, code: 'CUST-' + p.custId, name: p.name, page: p.page, phone: '01700000000' });
    db.tx.push(
      { id: p.oldId, date: '2026-12-02', customerId: p.custId, page: p.page, paid: p.oldPaid, rate: p.rate, marginPct: p.margin, used: p.oldUsed, status: 'Completed', note: '' },
      { id: p.newId, date: '2026-12-10', customerId: p.custId, page: p.page, paid: p.newPaid, rate: p.rate, marginPct: p.margin, used: p.used, status: 'Running', note: '', carriedIn: p.carried, carriedFrom: [{ amount: p.carried, sourceTxId: p.oldId, sourceName: p.name, sourcePage: p.page, date: '2026-12-02' }] }
    );
  }
  return pairs;
}

chk('273-1 live 4 txs: repair sets carriedIn = 0 and the remainings become Abul $4.43, Priya $48.06, Aslam $5.95, Israt $10.20', () => {
  const db = mkDb();
  const pairs = seedLivePairs(db);
  const r = C.repairV273CarriedIn(db);
  assert.strictEqual(r.repaired.length, 4, 'four txs repaired, got ' + JSON.stringify(r.repaired));
  assert.strictEqual(r.skipped.length, 0, 'nothing skipped: ' + JSON.stringify(r.skipped));
  const expected = { abul: 4.43, priya: 48.06, aslam: 5.95, israt: 10.20 };
  const received = { abul: 55.28, priya: 80.77, aslam: 33.51, israt: 28.21 };
  for (const p of pairs) {
    const tx = db.tx.find(x => x.id === p.newId);
    assert.strictEqual(tx.carriedIn, 0, p.name + ': carriedIn set to 0 (not deleted)');
    assert.ok('carriedIn' in tx, p.name + ': carriedIn key kept as 0');
    approx2(C.calcTx(tx, db.settings).dollars, p.carried, p.name + ': new dollars = carried $' + p.carried);
    const c = db.customers.find(x => x.id === p.custId);
    const s = C.customerSummary(db, c);
    approx2(s.remaining, expected[p.custId], p.name + ': remaining $' + expected[p.custId]);
    approx2(s.received, received[p.custId], p.name + ': received $' + received[p.custId]);
    assert.strictEqual(s.status, 'Active', p.name + ': Active');
  }
  /* The 4 customers' remaining: 4.43 + 48.06 + 5.95 + 10.20 = $68.64
     (the report's $149.39 covers ALL customers, incl. Mizan/Reza/
     Fajle/Sahin, who are not in this fixture). */
  let total = 0;
  for (const c of db.customers) total += C.customerSummary(db, c).remaining;
  approx2(total, 68.64, 'total customer remaining $68.64 after the repair');
});

chk('273-2 idempotency: a second run repairs 0 and changes nothing', () => {
  const db = mkDb();
  seedLivePairs(db);
  const r1 = C.repairV273CarriedIn(db);
  assert.strictEqual(r1.repaired.length, 4);
  const snap = JSON.stringify(db.tx);
  const r2 = C.repairV273CarriedIn(db);
  assert.strictEqual(r2.repaired.length, 0, 'second run repairs nothing');
  assert.strictEqual(r2.skipped.length, 0, 'second run skips nothing either (carriedIn is 0, so no candidate)');
  assert.strictEqual(JSON.stringify(db.tx), snap, 'second run changes nothing');
});

chk('273-3 non-matching records are left alone (and reported): legacy paid-0 carry tx, Completed tx, non-duplicate carriedIn, zero rate, no carriedFrom', () => {
  const db = mkDb();
  db.customers.push({ id: 'c1', code: 'CUST-c1', name: 'C1', page: 'P', phone: '' });
  const c = db.customers[0];
  /* (a) legacy v2.7.0 tx: paid 0 / rate 0 — its carriedIn is LIVE money. */
  const legacy = { id: 'tx-legacy', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 0, rate: 0, marginPct: 0, used: 2, status: 'Running', note: '', carriedIn: 12.09, carriedFrom: [{ amount: 12.09, sourceTxId: 'tx-gone', sourceName: 'C1', sourcePage: 'P' }] };
  /* (b) Completed tx with stale carriedIn — repairV270Carried pattern 2's job, not this repair's. */
  const completed = { id: 'tx-done', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 1773, rate: 136.5, marginPct: 23, used: 10, status: 'Completed', note: '', carriedIn: 40, carriedFrom: [{ amount: 40, sourceTxId: 'tx-a', sourceName: 'C1', sourcePage: 'P' }] };
  /* (c) paid/rate present but paid-derived dollars != carriedIn — not provably a duplicate. */
  const notDup = { id: 'tx-notdup', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 966, rate: 136.5, marginPct: 23, used: 1, status: 'Running', note: '', carriedIn: 9.99, carriedFrom: [{ amount: 9.99, sourceTxId: 'tx-b', sourceName: 'C1', sourcePage: 'P' }] };
  /* (d) paid>0 but stored rate 0 — cannot prove the duplicate. */
  const noRate = { id: 'tx-norate', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 966, rate: 0, marginPct: 23, used: 1, status: 'Running', note: '', carriedIn: 5.45, carriedFrom: [{ amount: 5.45, sourceTxId: 'tx-c', sourceName: 'C1', sourcePage: 'P' }] };
  /* (e) carriedIn but NO carriedFrom — not provably a carry tx; left alone entirely (not even skipped). */
  const noFrom = { id: 'tx-nofrom', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 966, rate: 136.5, marginPct: 23, used: 1, status: 'Running', note: '', carriedIn: 5.45 };
  db.tx.push(legacy, completed, notDup, noRate, noFrom);
  const r = C.repairV273CarriedIn(db);
  assert.strictEqual(r.repaired.length, 0, 'nothing repaired');
  assert.strictEqual(r.skipped.length, 4, 'four candidates skipped with reasons, got ' + JSON.stringify(r.skipped.map(s => s.reason)));
  assert.deepStrictEqual(r.skipped.map(s => s.reason).sort(), ['carriedin-not-duplicate', 'completed-see-repair272-pattern2', 'zero-paid', 'zero-rate'].sort(), 'skipped reasons');
  assert.strictEqual(legacy.carriedIn, 12.09, 'legacy carriedIn is live money — untouched');
  assert.strictEqual(completed.carriedIn, 40, 'Completed tx untouched by this repair');
  assert.strictEqual(notDup.carriedIn, 9.99, 'non-duplicate untouched');
  assert.strictEqual(noRate.carriedIn, 5.45, 'zero-rate untouched');
  assert.strictEqual(noFrom.carriedIn, 5.45, 'no-carriedFrom untouched');
  /* The legacy tx still reads its dollars from carriedIn (guard must not break it). */
  approx(C.calcTx(legacy, db.settings).dollars, 12.09, 'legacy dollars still from carriedIn');
});

chk('273-4 NO DATA LOSS: full-dataset snapshot — only the 4 intended txs change, and only their carriedIn value', () => {
  const db = mkDb();
  seedLivePairs(db);
  db.customers.push({ id: 'rahim', code: 'CUST-rahim', name: 'Rahim Uddin', page: 'Rahim Shop', phone: '01711111111' });
  db.tx.push(
    { id: 'tx-rahim-1', date: '2026-12-01', customerId: 'rahim', page: 'Rahim Shop', paid: 10000, rate: 136.5, marginPct: 23, used: 10, status: 'Running', note: 'keep me', alarm: { enabled: true, fireAt: 1797000000000, note: 'খরচ চেক করতে হবে', mode: 'date', setAt: 1796900000000 } },
    { id: 'tx-rahim-2', date: '2026-11-20', customerId: 'rahim', page: 'Rahim Shop', paid: 5000, rate: 136.5, marginPct: 23, used: 20, status: 'Completed', note: '' }
  );
  db.fund.push({ id: 'f-1', date: '2026-12-01', source: 'bKash', rate: 130, usd: 100, note: 'load 1' });
  db.dollarPurchases.push({ id: 'dp-1', date: '2026-12-01', usd: 100, rate: 130 });
  const snap = JSON.parse(JSON.stringify(db));
  const countsBefore = { customers: db.customers.length, tx: db.tx.length, fund: db.fund.length, purchases: db.dollarPurchases.length };
  const r = C.repairV273CarriedIn(db);
  assert.strictEqual(r.repaired.length, 4, 'four txs repaired');
  assert.deepStrictEqual({ customers: db.customers.length, tx: db.tx.length, fund: db.fund.length, purchases: db.dollarPurchases.length }, countsBefore, 'record counts identical');
  assert.deepStrictEqual(db.settings, snap.settings, 'settings byte-identical');
  assert.deepStrictEqual(db.customers, snap.customers, 'customers byte-identical');
  assert.deepStrictEqual(db.fund, snap.fund, 'fund byte-identical');
  assert.deepStrictEqual(db.dollarPurchases, snap.dollarPurchases, 'dollar purchases byte-identical');
  const changed = [];
  for (const t of db.tx) {
    const old = snap.tx.find(x => x.id === t.id);
    assert.ok(old, 'no tx added: ' + t.id);
    if (JSON.stringify(t) !== JSON.stringify(old)) changed.push({ id: t.id, before: old, after: t });
  }
  assert.strictEqual(changed.length, 4, 'exactly 4 tx records changed, got ' + changed.map(x => x.id).join(', '));
  for (const ch of changed) {
    const keysBefore = Object.keys(ch.before).sort();
    const keysAfter = Object.keys(ch.after).sort();
    assert.deepStrictEqual(keysAfter, keysBefore, ch.after.id + ': no key added/removed');
    const diffKeys = keysBefore.filter(k => JSON.stringify(ch.before[k]) !== JSON.stringify(ch.after[k]));
    assert.deepStrictEqual(diffKeys, ['carriedIn'], ch.after.id + ': ONLY carriedIn changes, got ' + diffKeys.join(','));
    assert.strictEqual(ch.after.carriedIn, 0, ch.after.id + ': carriedIn becomes 0');
  }
  const rahimTx = db.tx.find(x => x.id === 'tx-rahim-1');
  assert.deepStrictEqual(rahimTx.alarm, { enabled: true, fireAt: 1797000000000, note: 'খরচ চেক করতে হবে', mode: 'date', setAt: 1796900000000 }, 'unrelated alarm untouched');
  assert.strictEqual(rahimTx.note, 'keep me', 'unrelated note untouched');
});

/* The OLD calcTx formula, inline: dollars = net/rate + carriedIn, no
   guard. Used to prove the guard changes NOTHING except the one shape
   it is designed for. */
function oldDollars(tx, settings) {
  const paid = +tx.paid || 0;
  const marginPct = (+tx.marginPct || 0) || (settings ? (+settings.marginPct || 0) : 0);
  const net = paid - paid * marginPct / 100;
  const rate = (+tx.rate || 0) || (settings ? (+settings.baseRate || 0) : 0);
  return (rate > 0 ? net / rate : 0) + (+tx.carriedIn || 0);
}

chk('273-5 calcTx guard: maths UNCHANGED for every other tx shape — only paid>0 + stored rate>0 + carriedIn>0 ignores carriedIn', () => {
  const db = mkDb();
  const shapes = [
    ['fresh Running', { paid: 5000, rate: 136.5, marginPct: 23, used: 10, status: 'Running' }],
    ['fresh Completed (leftover is profit)', { paid: 5000, rate: 136.5, marginPct: 23, used: 20, status: 'Completed' }],
    ['legacy v2.7.0 carry (paid 0 / rate 0)', { paid: 0, rate: 0, marginPct: 0, used: 5, status: 'Running', carriedIn: 12.09, carriedFrom: [{ amount: 12.09, sourceTxId: 'tx-gone', sourceName: 'C1', sourcePage: 'P' }] }],
    ['Due / overspend', { paid: 5000, rate: 136.5, marginPct: 23, used: 40, status: 'Running' }],
    ['Carry Forward holding', { paid: 9800, rate: 136.5, marginPct: 23, used: 49.83, status: 'Carry Forward' }],
    ['margin 0 -> Settings default', { paid: 5000, rate: 136.5, used: 10, status: 'Running' }],
    ['rate 0 -> Settings baseRate', { paid: 5000, marginPct: 23, used: 10, status: 'Running' }],
    ['no rate, no margin, no carriedIn', { paid: 5000, used: 10, status: 'Running' }]
  ];
  for (const [name, tx] of shapes) {
    approx(C.calcTx(tx, db.settings).dollars, oldDollars(tx, db.settings), name + ': dollars identical to the old formula');
  }
  /* The guard is deliberately CONSERVATIVE: paid>0 but stored rate 0
     still counts carriedIn (cannot prove it is stale). */
  approx(C.calcTx({ paid: 966, rate: 0, marginPct: 23, used: 1, status: 'Running', carriedIn: 5.45 }, db.settings).dollars, oldDollars({ paid: 966, rate: 0, marginPct: 23, used: 1, status: 'Running', carriedIn: 5.45 }, db.settings), 'paid>0 + stored rate 0: carriedIn still counted');
  /* The ONE shape the guard changes: the live broken shape. */
  const live = { paid: 966, rate: 136.5, marginPct: 23, used: 1.02, status: 'Running', carriedIn: 5.45, carriedFrom: [{ amount: 5.45, sourceTxId: 'mx8422mlbepx79', sourceName: 'Abul Bashar', sourcePage: 'Abul Bashar' }] };
  approx(oldDollars(live, db.settings), 10.90, 'old formula double-counts the live shape: $10.90');
  approx2(C.calcTx(live, db.settings).dollars, 5.45, 'guard: live shape dollars $5.45 even BEFORE the repair');
  approx2(C.calcTx(live, db.settings).remaining, 4.43, 'guard: live shape remaining $4.43 even BEFORE the repair');
  /* And a Completed tx with stale carriedIn no longer shows phantom profit. */
  const done = { paid: 8834, rate: 136.5, marginPct: 23, used: 49.83, status: 'Completed', carriedIn: 5.45 };
  approx(oldDollars(done, db.settings), 55.28, 'old formula: Completed tx dollars $55.28 (phantom $5.45)');
  approx2(C.calcTx(done, db.settings).dollars, 49.83, 'guard: Completed tx dollars = used $49.83');
  approx(C.calcTx(done, db.settings).additionalProfit, 0, 'guard: no phantom Additional Profit (only $0.003 rounding dust from the rounded ৳8,834)');
  /* The returned carriedIn field still carries the STORED value (the
     display line uses it); only the dollars computation ignores it. */
  assert.strictEqual(C.calcTx(live, db.settings).carriedIn, 5.45, 'returned carriedIn is the stored value');
});

chk('273-6 merge-push round-trip: repair (carriedIn = 0) survives the merge; the old delete does NOT (carriedIn resurrects)', () => {
  /* Firestore {merge:true} semantics: fields present in the written
     document overwrite; fields absent from it are kept from the
     server document. */
  function mergeDocs(server, local) { return { ...server, ...local }; }
  const db = mkDb();
  const serverTx = { id: 'mxguh5v495m60u', date: '2026-12-10', customerId: 'abul', page: 'Abul Bashar', paid: 966, rate: 136.5, marginPct: 23, used: 1.02, status: 'Running', note: '', carriedIn: 5.45, carriedFrom: [{ amount: 5.45, sourceTxId: 'mx8422mlbepx79', sourceName: 'Abul Bashar', sourcePage: 'Abul Bashar' }] };
  /* NEW WAY (v2.7.3): repair sets carriedIn = 0 — the value IS in the
     written document, so the merge carries it. */
  const localNew = { ...serverTx, carriedIn: 0 };
  const mergedNew = mergeDocs(serverTx, localNew);
  assert.strictEqual(mergedNew.carriedIn, 0, 'merge keeps the repaired 0');
  approx2(C.calcTx(mergedNew, db.settings).dollars, 5.45, 'after merge+pull: dollars $5.45');
  approx2(C.calcTx(mergedNew, db.settings).remaining, 4.43, 'after merge+pull: remaining $4.43');
  /* OLD WAY (v2.7.2): repair deleted carriedIn — the field is absent
     from the written document, so the merge keeps the server value. */
  const localOld = { ...serverTx };
  delete localOld.carriedIn;
  assert.ok(!('carriedIn' in localOld), 'old way: field absent from the written document');
  const mergedOld = mergeDocs(serverTx, localOld);
  assert.strictEqual(mergedOld.carriedIn, 5.45, 'merge resurrects the stale carriedIn — the v2.7.2 bug, reproduced');
  approx(oldDollars(mergedOld, db.settings), 10.90, 'old formula on the resurrected doc: $10.90 (the bug)');
});

chk('273-7 finalizeCarriedSources sets carriedIn = 0 (not delete) — and adds NO key when the source never had one', () => {
  const db = mkDb();
  db.customers.push({ id: 'c1', code: 'CUST-c1', name: 'C1', page: 'P', phone: '' });
  const txA = { id: 'tx-a', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 17727, rate: 136.5, marginPct: 23, used: 60, status: 'Carry Forward', note: '' };
  const txB = { id: 'tx-b', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 0, rate: 0, marginPct: 0, used: 10, status: 'Carry Forward', note: '', carriedIn: 40, carriedFrom: [{ amount: 40, sourceTxId: 'tx-a', sourceName: 'C1', sourcePage: 'P' }] };
  db.tx.push(txA, txB);
  const fin = C.finalizeCarriedSources(db, [{ sourceTxId: 'tx-b' }]);
  assert.strictEqual(fin.length, 1, 'one source finalized');
  assert.strictEqual(txB.status, 'Completed', 'B Completed');
  assert.strictEqual(txB.paid, 1773, 'B Paid = BDT(used $10)');
  assert.strictEqual(txB.carriedIn, 0, 'v2.7.3: stale carriedIn set to 0 (not deleted)');
  assert.ok('carriedIn' in txB, 'carriedIn key kept as 0 — the merge push carries it');
  assert.strictEqual(txB.rate, 136.5, 'B rate restored from its source');
  assert.strictEqual(txB.marginPct, 23, 'B margin restored from its source');
  approx(C.calcTx(txB, db.settings).dollars, 10, 'B dollars now exactly $10 (no phantom profit)');
  assert.strictEqual(C.profitSummary(db).total, 0, 'no phantom Additional Profit');
  /* A normal (v2.7.1) source without carriedIn finalizes the same way
     — and gains NO carriedIn key. */
  const txN = { id: 'tx-n', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 7091, rate: 136.5, marginPct: 23, used: 5, status: 'Carry Forward', note: '', carriedFrom: [{ amount: 40, sourceTxId: 'tx-a', sourceName: 'C1', sourcePage: 'P' }] };
  db.tx.push(txN);
  C.finalizeCarriedSources(db, [{ sourceTxId: 'tx-n' }]);
  assert.strictEqual(txN.status, 'Completed', 'normal source finalizes');
  assert.strictEqual(txN.paid, 886, 'normal source Paid = BDT(used $5)');
  assert.ok(!('carriedIn' in txN), 'no carriedIn key added when the source never had one');
  approx(C.calcTx(txN, db.settings).dollars, 5, 'normal source dollars = used $5');
});

chk('273-8 repairV270Carried pattern 2 now sets = 0 (the v2.7.2 delete could not survive the merge either)', () => {
  const db = mkDb();
  db.customers.push({ id: 'c1', code: 'CUST-c1', name: 'Chain', page: 'P', phone: '01700000000' });
  const txA = { id: 'tx-a', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 17727, rate: 136.5, marginPct: 23, used: 60, status: 'Carry Forward', note: '' };
  const txB = { id: 'tx-b', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 1773, rate: 0, marginPct: 0, used: 10, status: 'Completed', note: '', carriedIn: 40, carriedFrom: [{ amount: 40, sourceTxId: 'tx-a', sourceName: 'Chain', sourcePage: 'P' }] };
  db.tx.push(txA, txB);
  const r = C.repairV270Carried(db);
  assert.strictEqual(r.cleaned.length, 1, 'one stale carriedIn cleaned');
  assert.strictEqual(txB.carriedIn, 0, 'v2.7.3: cleaned carriedIn is 0, not deleted');
  assert.strictEqual(txB.rate, 136.5, 'B rate restored from its source');
  assert.strictEqual(txB.marginPct, 23, 'B margin restored from its source');
  approx(C.calcTx(txB, db.settings).dollars, 10, 'B dollars now exactly its used $10');
  const r2 = C.repairV270Carried(db);
  assert.strictEqual(r2.cleaned.length, 0, 'second run cleans nothing');
});

/* ---- sync layer (v2.7.3): field deletions must propagate ---- */

const FAKE_CONFIG = { apiKey: 'test-key', authDomain: 'test.firebaseapp.com', projectId: 'test-project' };
function freshFirebase() {
  delete require.cache[require.resolve('../src/sync-firebase.js')];
  global.window = { __FIREBASE_CONFIG__: FAKE_CONFIG };
  return require('../src/sync-firebase.js');
}
function makeMockAdapter(opts) {
  opts = opts || {};
  const FB = freshFirebase();
  const written = [];
  const sentinel = { __deleteField: true };
  const fsMod = {
    getFirestore: () => ({}),
    collection: (db, ...parts) => ({ _path: parts.join('/') }),
    doc: (col, id) => ({ _path: (col && col._path ? col._path : String(col)) + '/' + String(id) }),
    setDoc: async (ref, data, options) => { written.push({ path: ref._path, data, options }); },
    getDoc: async () => ({ exists: () => false, data: () => ({}) }),
    deleteDoc: async () => {},
    query: (c) => c,
    where: () => ({}),
    getDocs: async () => ({ forEach: () => {} }),
    onSnapshot: () => () => {}
  };
  if (!opts.noDeleteField) fsMod.deleteField = () => sentinel;
  const authMod = { getAuth: () => ({ currentUser: { uid: 'uid-1', email: 'a@b.c' } }) };
  const appMod = { initializeApp: () => ({}) };
  const adapter = FB.createAdapter({ appMod, authMod, fsMod });
  return { adapter, written, sentinel };
}

chk('273-9 sync layer: markChanged records deletedFields, pendingChanges carries them, push writes deleteField() sentinels (and warns loudly when the SDK has none)', async () => {
  /* markChanged / pendingChanges (pure sync engine). */
  const db = {
    settings: { baseRate: 136.5 },
    customers: [{ id: 'c1', name: 'A', updatedAt: '2026-12-01T00:00:00.000Z' }],
    tx: [{ id: 't1', customerId: 'c1', paid: 966, updatedAt: '2026-12-01T00:00:00.000Z' }],
    fund: [],
    syncMeta: { deviceId: 'dev-1', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null }
  };
  Sync.markChanged(db, 'tx', 't1', ['carriedIn']);
  assert.deepStrictEqual(db.syncMeta.outbox[0].deletedFields, ['carriedIn'], 'outbox entry records the deleted field');
  Sync.markChanged(db, 'tx', 't1', ['alarm', 'carriedIn']);
  assert.deepStrictEqual(db.syncMeta.outbox[0].deletedFields, ['carriedIn', 'alarm'], 'deletedFields merge + dedupe');
  assert.strictEqual(db.syncMeta.outbox.length, 1, 'still one outbox entry');
  Sync.markChanged(db, 'tx', 't1');
  assert.deepStrictEqual(db.syncMeta.outbox[0].deletedFields, ['carriedIn', 'alarm'], 'a plain markChanged keeps the recorded deletions');
  const pending = Sync.pendingChanges(db);
  assert.strictEqual(pending.changes.length, 1, 'one pending change');
  assert.deepStrictEqual(pending.changes[0].deletedFields, ['carriedIn', 'alarm'], 'pendingChanges carries deletedFields');
  /* push with a SDK that has deleteField: the sentinel is written. */
  const { adapter, written, sentinel } = makeMockAdapter();
  const res = await adapter.push(pending.changes, pending.tombstones);
  assert.strictEqual(written.length, 1, 'one doc written');
  assert.strictEqual(written[0].data.carriedIn, sentinel, 'carriedIn written as the deleteField sentinel');
  assert.strictEqual(written[0].data.alarm, sentinel, 'alarm written as the deleteField sentinel');
  assert.strictEqual(written[0].options.merge, true, 'still a merge push');
  assert.strictEqual(written[0].data.paid, 966, 'the rest of the record is untouched');
  assert.deepStrictEqual(res, { pushed: 1, fieldDeletions: [{ type: 'tx', id: 't1', fields: ['carriedIn', 'alarm'] }], skippedStale: [] }, 'push returns the field-deletion summary for auditing');
  /* push without deletedFields: no sentinel, empty summary. */
  const m2 = makeMockAdapter();
  const res2 = await m2.adapter.push([{ type: 'tx', record: { id: 't2', paid: 100 } }], []);
  assert.strictEqual(m2.written[0].data.carriedIn, undefined, 'no sentinel without deletedFields');
  assert.deepStrictEqual(res2.fieldDeletions, [], 'empty field-deletion summary');
  /* push when the SDK has NO deleteField: warn loudly, do not pretend. */
  const m3 = makeMockAdapter({ noDeleteField: true });
  const warns = [];
  const origWarn = console.warn;
  console.warn = (...a) => { warns.push(a.join(' ')); };
  try {
    const res3 = await m3.adapter.push([{ type: 'tx', record: { id: 't3', paid: 100 }, deletedFields: ['carriedIn'] }], []);
    assert.deepStrictEqual(res3.fieldDeletions, [], 'nothing propagated without deleteField');
    assert.ok(!('carriedIn' in m3.written[0].data), 'no sentinel written (the field is simply absent)');
    assert.ok(warns.some(w => w.includes('deleteField() unavailable')), 'loud warning, got: ' + warns.join(' | '));
  } finally { console.warn = origWarn; }
});

chk('273-10 syncNow returns fieldDeletions (and stays [] for an old adapter that returns nothing)', async () => {
  const db = {
    settings: { baseRate: 136.5 },
    customers: [{ id: 'c1', name: 'A', updatedAt: '2026-12-01T00:00:00.000Z' }],
    tx: [{ id: 't1', customerId: 'c1', paid: 966, updatedAt: '2026-12-01T00:00:00.000Z' }],
    fund: [], dollarPurchases: [],
    syncMeta: { deviceId: 'dev-1', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null }
  };
  Sync.markChanged(db, 'tx', 't1', ['carriedIn']);
  let pushed = null;
  const adapter = {
    isConfigured: () => true,
    push: async (changes, tombs) => { pushed = changes; return { pushed: changes.length, fieldDeletions: [{ type: 'tx', id: 't1', fields: ['carriedIn'] }] }; },
    pull: async () => ({ customers: [], tx: [], fund: [], dollarPurchases: [], settings: null, syncMeta: { tombstones: [] } })
  };
  const r = await Sync.syncNow(db, adapter);
  assert.strictEqual(r.ok, true, 'sync succeeds');
  assert.deepStrictEqual(pushed[0].deletedFields, ['carriedIn'], 'syncNow passes deletedFields to the adapter');
  assert.deepStrictEqual(r.fieldDeletions, [{ type: 'tx', id: 't1', fields: ['carriedIn'] }], 'syncNow returns the field deletions for auditing');
  assert.strictEqual(db.syncMeta.outbox.length, 0, 'outbox cleared after push');
  /* Old adapter (push returns undefined): fieldDeletions defaults to []. */
  const db2 = JSON.parse(JSON.stringify(db));
  db2.syncMeta.outbox = [];
  Sync.markChanged(db2, 'tx', 't1');
  const oldAdapter = {
    isConfigured: () => true,
    push: async () => undefined,
    pull: async () => ({ customers: [], tx: [], fund: [], dollarPurchases: [], settings: null, syncMeta: { tombstones: [] } })
  };
  const r2 = await Sync.syncNow(db2, oldAdapter);
  assert.strictEqual(r2.ok, true, 'old adapter still syncs');
  assert.deepStrictEqual(r2.fieldDeletions, [], 'fieldDeletions defaults to []');
});

chk('273-11 wiring: 273 repair runs on launch + restore, audits cf.repair273, sync field deletions are audited', () => {
  assert.ok(coreSrc.includes('function repairV273CarriedIn(db)'), 'core has repairV273CarriedIn');
  assert.ok(coreSrc.includes('repairV273CarriedIn,'), 'repair is exported');
  assert.ok(coreSrc.includes('tx.carriedIn = 0'), 'repair sets carriedIn to 0');
  assert.ok(appSrc.includes('C.repairV273CarriedIn(db)'), 'app.js calls the repair');
  assert.ok((appSrc.match(/C\.repairV273CarriedIn\(db\)/g) || []).length >= 2, 'repair runs on launch AND restore');
  assert.ok(appSrc.includes("audit('cf.repair273'"), 'one audit entry per repaired tx');
  assert.ok(appSrc.includes('_v273RepairChecked'), 'first-launch flag so the nothing-to-repair toast shows once');
  assert.ok(appSrc.includes("audit('sync.fieldDelete'"), 'sync field deletions are audited');
  assert.ok(syncSrc.includes('deletedFields'), 'sync.js carries deletedFields');
  assert.ok(syncFirebaseSrc.includes('deleteField()'), 'sync-firebase.js writes deleteField sentinels');
  assert.ok(syncFirebaseSrc.includes('fieldDeletions'), 'sync-firebase.js returns the field-deletion summary');
});

chk('273-12 version is 2.7.5 / code 41 everywhere it matters + changelogs carry the v2.7.4 section', () => {
  const DriveUpdater = require('../src/drive-updater.js');
  assert.strictEqual(DriveUpdater.APP_VERSION, '2.7.5');
  assert.strictEqual(DriveUpdater.APP_VERSION_CODE, 41);
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.version, '2.7.5');
  const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
  assert.ok(gradle.includes('versionCode 41'), 'gradle versionCode 41');
  assert.ok(gradle.includes('versionName "2.7.5-phase2-gate3prep-pending-D8"'), 'gradle versionName 2.7.5-phase2-gate3prep-pending-D8');
  const html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
  assert.ok(html.includes('Version 2.7.5'), 'index.html version text 2.7.4');
  const changelog = fs.readFileSync(path.join(REPO, 'CHANGELOG.md'), 'utf8');
  assert.ok(changelog.includes('## v2.7.3'), 'CHANGELOG.md has a v2.7.3 section');
  const fixes = fs.readFileSync(path.join(REPO, 'CHANGELOG_FIXES.md'), 'utf8');
  assert.ok(fixes.includes('v2.7.3'), 'CHANGELOG_FIXES.md has a v2.7.3 section');
  assert.ok(fixes.includes('carriedIn = 0'), 'CHANGELOG_FIXES.md records the =0 fix');
});

Promise.all(pending).then(() => console.log(`review-fixes-273 tests passed (${passed} checks)`));
