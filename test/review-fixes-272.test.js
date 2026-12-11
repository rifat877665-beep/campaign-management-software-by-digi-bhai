'use strict';
/* CM Software v2.7.2 — ONE-TIME DATA REPAIR for carry-funded campaigns
   created by v2.7.0 (user 10 Dec 2026, on her real phone — ground
   truth). v2.7.0's new-transaction carry path wrote paid: 0, rate: 0,
   marginPct: 0 and never finalized the source campaign; v2.7.1 fixed
   the flow for NEW actions only. The four real broken pairs (from the
   user's screenshots + Drive state, created 06:53–06:54 Dhaka on
   10 Dec 2026, BEFORE the v2.7.1 links were given) are the fixtures
   here — input paid=0 records -> output correct Paid + source
   Completed. BDT = dollars x rate / (1 - margin), using each SOURCE
   tx's STORED rate/margin (never the Settings defaults):
   - Abul Bashar: old Paid 9800, Received $55.28, Used $49.83, Left
     $5.45, rate 136.5, margin 23% -> new Paid 966, old Completed Paid
     8834 (966 + 8834 = 9800).
   - Israt Jahan: old Paid 5000, Received $28.21, Used $16.12, Left
     $12.09, rate 136.5, margin 23% -> new Paid 2143, old Completed
     Paid 2858 (2143 + 2858 = 5001, within rounding).
   - Aslam: old Paid 5940, Received $33.51, Used $25.81, Left $7.70,
     rate 136.5, margin 23% -> new Paid 1365, old Completed Paid 4575
     (1365 + 4575 = 5940).
   - Priya: old Paid 14700, Received $80.77, Used $30.45, Left $50.32.
     Her numbers do NOT fit rate 136.5 / margin 23% (that gives
     $82.93); they fit rate 136.5 / margin 25% (14700 x 0.75 / 136.5
     = $80.77) — so the fixture stores rate 136.5, margin 25, and the
     repair MUST use those stored values: new Paid 9158, old Completed
     Paid 5542 (9158 + 5542 = 14700). The exact stored values on her
     phone are whatever the source tx holds; the repair never
     hand-computes them.
   Also covered: idempotency (second run changes nothing),
   non-matching records untouched, stale held entries removed,
   multi-source new tx, carriedIn deleted (no double-counted dollars),
   and the app.js launch/restore wiring + EN/BN toast keys. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/core.js');
const I18n = require('../src/i18n.js');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const coreSrc = fs.readFileSync(path.join(SRC, 'core.js'), 'utf8');
const i18nSrc = fs.readFileSync(path.join(SRC, 'i18n.js'), 'utf8');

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
/* Display precision (2dp): the BDT split rounds Paid to whole Taka, so
   derived dollars can move by up to ~$0.005 per pair (e.g. Israt
   28.2051 -> 28.2104) while the SHOWN $28.21 never changes. */
function approx2(a, b, msg) { assert.ok(Math.abs(a - b) < 0.01, (msg || '') + ' expected ' + b + ', got ' + a); }

function mkDb() {
  const db = C.defaultDb();
  db.settings.baseRate = 136.5;
  db.settings.marginPct = 23;
  return db;
}
/* A v2.7.0-broken pair, exactly as v2.7.0 left it: the old campaign
   still in 'Carry Forward' with its ORIGINAL numbers, the held entry
   ALREADY consumed (v2.7.0's consumeHeldCredit removed it — so the
   customer has NO held entry left), and the new campaign with paid 0,
   rate 0, marginPct 0, carriedIn = the leftover, carriedFrom pointing
   at the source. */
function seedBrokenPair(db, custId, custName, page, oldPaid, oldUsed, rate, marginPct) {
  const c = { id: custId, code: 'CUST-' + custId, name: custName, page, phone: '01700000000' };
  db.customers.push(c);
  const oldTx = { id: 'tx-old-' + custId, date: '2026-12-09', customerId: custId, page, paid: oldPaid, rate, marginPct, used: oldUsed, status: 'Carry Forward', note: '' };
  db.tx.push(oldTx);
  const k = C.calcTx(oldTx, db.settings);
  const left = Math.round((k.dollars - k.used) * 100) / 100;
  const newTx = { id: 'tx-new-' + custId, date: '2026-12-10', customerId: custId, page, paid: 0, rate: 0, marginPct: 0, used: 0, status: 'Running', note: '', carriedIn: left, carriedFrom: [{ amount: left, sourceTxId: oldTx.id, sourceName: custName, sourcePage: page, date: '2026-12-09' }] };
  db.tx.push(newTx);
  return { c, oldTx, newTx, left };
}

chk('272-1 Abul Bashar (real case): new Paid 966 for $5.45, old Completed Paid 8834, split preserves 9800', () => {
  const db = mkDb();
  const { oldTx, newTx } = seedBrokenPair(db, 'abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23);
  const r = C.repairV270Carried(db);
  assert.strictEqual(r.repaired.length, 1, 'one pair repaired');
  assert.strictEqual(r.repaired[0].dollars, 5.45, 'carried $5.45');
  assert.strictEqual(newTx.paid, 966, 'new Paid 966');
  assert.strictEqual(newTx.rate, 136.5, 'rate from source');
  assert.strictEqual(newTx.marginPct, 23, 'margin from source');
  assert.strictEqual(newTx.carriedIn, 0, 'v2.7.3: carriedIn set to 0, not deleted — a delete does not survive the merge push');
  approx(C.calcTx(newTx, db.settings).dollars, 5.45, 'new Received still $5.45 after repair');
  assert.strictEqual(oldTx.status, 'Completed', 'source Completed');
  assert.strictEqual(oldTx.paid, 8834, 'source Paid 8834');
  const ok = C.calcTx(oldTx, db.settings);
  approx(ok.dollars, 49.83, 'source Received = Used $49.83');
  approx(ok.usedShown, 49.83, 'source Used shown $49.83 (100%)');
  assert.strictEqual(ok.remaining, 0, 'source Left $0');
  assert.strictEqual(newTx.paid + oldTx.paid, 9800, 'split preserves the original 9800');
});

chk('272-2 Israt Jahan (real case): new Paid 2143 for $12.09, old Completed Paid 2858, split within rounding of 5000', () => {
  const db = mkDb();
  const { oldTx, newTx } = seedBrokenPair(db, 'israt', 'Israt Jahan', 'Israt Investment Property', 5000, 16.12, 136.5, 23);
  const r = C.repairV270Carried(db);
  assert.strictEqual(r.repaired.length, 1);
  assert.strictEqual(newTx.paid, 2143, 'new Paid 2143');
  assert.strictEqual(oldTx.status, 'Completed');
  assert.strictEqual(oldTx.paid, 2858, 'source Paid 2858');
  approx(C.calcTx(oldTx, db.settings).dollars, 16.12, 'source Received = Used $16.12');
  assert.ok(Math.abs((newTx.paid + oldTx.paid) - 5000) <= 2, 'split preserves 5000 within rounding, got ' + (newTx.paid + oldTx.paid));
});

chk('272-3 Aslam (real case): new Paid 1365 for $7.70, old Completed Paid 4575, split preserves 5940', () => {
  const db = mkDb();
  const { oldTx, newTx } = seedBrokenPair(db, 'aslam', 'Aslam', 'Aslam', 5940, 25.81, 136.5, 23);
  const r = C.repairV270Carried(db);
  assert.strictEqual(r.repaired.length, 1);
  assert.strictEqual(newTx.paid, 1365, 'new Paid 1365');
  assert.strictEqual(oldTx.status, 'Completed');
  assert.strictEqual(oldTx.paid, 4575, 'source Paid 4575');
  assert.strictEqual(newTx.paid + oldTx.paid, 5940, 'split preserves 5940');
});

chk('272-4 Priya (real case): stored rate/margin drive the repair — margin 25% (not the 23% default) -> new Paid 9158, old Completed Paid 5542, split preserves 14700', () => {
  const db = mkDb();
  const { oldTx, newTx } = seedBrokenPair(db, 'priya', 'Priya', 'Butterfly Real Estate', 14700, 30.45, 136.5, 25);
  approx(C.calcTx(oldTx, db.settings).dollars, 80.77, 'fixture matches the screenshot: Paid 14700 -> $80.77 at 25%');
  const r = C.repairV270Carried(db);
  assert.strictEqual(r.repaired.length, 1);
  assert.strictEqual(newTx.paid, 9158, 'new Paid 9158 (50.32 x 136.5 / 0.75)');
  assert.strictEqual(newTx.rate, 136.5, 'rate from source');
  assert.strictEqual(newTx.marginPct, 25, 'margin from SOURCE (25%), never the Settings default 23%');
  assert.strictEqual(oldTx.status, 'Completed');
  assert.strictEqual(oldTx.paid, 5542, 'source Paid 5542');
  assert.strictEqual(newTx.paid + oldTx.paid, 14700, 'split preserves 14700');
});

chk('272-5 all four real pairs at once: 4 repaired, every source Completed, nothing else touched', () => {
  const db = mkDb();
  const pairs = [
    seedBrokenPair(db, 'abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23),
    seedBrokenPair(db, 'israt', 'Israt Jahan', 'Israt Investment Property', 5000, 16.12, 136.5, 23),
    seedBrokenPair(db, 'aslam', 'Aslam', 'Aslam', 5940, 25.81, 136.5, 23),
    seedBrokenPair(db, 'priya', 'Priya', 'Butterfly Real Estate', 14700, 30.45, 136.5, 25)
  ];
  const untouched = { id: 'tx-ok', date: '2026-12-09', customerId: 'abul', page: 'Abul Bashar', paid: 5000, rate: 136.5, marginPct: 23, used: 5, status: 'Running', note: '' };
  db.tx.push(untouched);
  const before = JSON.stringify(untouched);
  db.fund.push({ id: 'f-1', date: '2026-12-01', source: 'bKash', rate: 130, usd: 100, note: '' });
  const fundBefore = JSON.stringify(db.fund);
  const r = C.repairV270Carried(db);
  assert.strictEqual(r.repaired.length, 4, 'all four pairs repaired');
  assert.deepStrictEqual(r.repaired.map(x => x.customerName).sort(), ['Abul Bashar', 'Aslam', 'Israt Jahan', 'Priya'], 'audit names every customer');
  for (const p of pairs) assert.strictEqual(p.oldTx.status, 'Completed', p.c.name + ' source Completed');
  assert.strictEqual(JSON.stringify(untouched), before, 'unrelated tx untouched');
  assert.strictEqual(JSON.stringify(db.fund), fundBefore, 'fund untouched');
  assert.strictEqual(C.profitSummary(db).total, 0, 'no Additional Profit created by the repair (leftovers were already 0 after finalization)');
});

chk('272-6 idempotency: a second run repairs 0 and changes nothing', () => {
  const db = mkDb();
  seedBrokenPair(db, 'abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23);
  const r1 = C.repairV270Carried(db);
  assert.strictEqual(r1.repaired.length, 1);
  const snap = JSON.stringify(db);
  const r2 = C.repairV270Carried(db);
  assert.strictEqual(r2.repaired.length, 0, 'second run repairs nothing');
  assert.strictEqual(JSON.stringify(db), snap, 'second run changes nothing at all');
});

chk('272-7 non-matching records are left alone and reported as skipped', () => {
  const db = mkDb();
  const good = { id: 'tx-good', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 2143, rate: 136.5, marginPct: 23, used: 0, status: 'Running', note: '', carriedFrom: [{ amount: 12.09, sourceTxId: 'tx-old-c1', sourceName: 'C1', sourcePage: 'P' }] };
  const oldDone = { id: 'tx-old-c1', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 2858, rate: 136.5, marginPct: 23, used: 16.12, status: 'Completed', note: '' };
  const noFrom = { id: 'tx-nofrom', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 0, rate: 0, marginPct: 0, used: 0, status: 'Running', note: '' };
  const wrongStatus = { id: 'tx-ws', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 0, rate: 0, marginPct: 0, used: 0, status: 'Completed', note: '', carriedFrom: [{ amount: 5, sourceTxId: 'tx-old-c2', sourceName: 'C1', sourcePage: 'P' }] };
  const oldCf = { id: 'tx-old-c2', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 5000, rate: 136.5, marginPct: 23, used: 16.12, status: 'Carry Forward', note: '' };
  db.customers.push({ id: 'c1', code: 'CUST-c1', name: 'C1', page: 'P', phone: '' });
  db.tx.push(good, oldDone, noFrom, wrongStatus, oldCf);
  const before = JSON.stringify(db.tx);
  const r = C.repairV270Carried(db);
  assert.strictEqual(r.repaired.length, 0, 'nothing repaired');
  assert.ok(r.skipped.some(s => s.txId === 'tx-good' && s.reason === 'not-zero-paid-rate-margin'), 'healthy v2.7.1 carry tx skipped');
  assert.ok(r.skipped.some(s => s.txId === 'tx-ws' && s.reason.startsWith('bad-status')), 'wrong-status tx skipped');
  assert.strictEqual(JSON.stringify(db.tx), before, 'no tx changed');
  assert.strictEqual(oldCf.status, 'Carry Forward', 'a Carry Forward source with no matching broken new tx stays held');
});

chk('272-8 stale held entry for a finalized source is removed; other held entries stay', () => {
  const db = mkDb();
  const { c, oldTx } = seedBrokenPair(db, 'abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23);
  c.carriedForward = [
    { amount: 5.45, sourceTxId: oldTx.id, sourceName: 'Abul Bashar', sourcePage: 'Abul Bashar', date: '2026-12-09' },
    { amount: 10, sourceTxId: 'tx-other', sourceName: 'Abul Bashar', sourcePage: 'Abul Bashar', date: '2026-12-09' }
  ];
  const r = C.repairV270Carried(db);
  assert.strictEqual(r.repaired.length, 1);
  assert.strictEqual(c.carriedForward.length, 1, 'only the finalized source entry removed');
  assert.strictEqual(c.carriedForward[0].sourceTxId, 'tx-other', 'the other held credit stays available');
});

chk('272-9 stored values win over Settings defaults (rate 140 / margin 20 vs defaults 136.5 / 23)', () => {
  const db = mkDb();
  const { newTx, oldTx } = seedBrokenPair(db, 'x', 'X', 'X', 10000, 10, 140, 20);
  const r = C.repairV270Carried(db);
  assert.strictEqual(r.repaired.length, 1);
  const left = Math.round((C.calcTx({ paid: 10000, rate: 140, marginPct: 20, used: 10, status: 'Running' }, db.settings).dollars - 10) * 100) / 100;
  assert.strictEqual(newTx.paid, Math.round(left * 140 / 0.8), 'new Paid from the SOURCE rate/margin, not defaults');
  assert.strictEqual(newTx.rate, 140);
  assert.strictEqual(newTx.marginPct, 20);
  assert.strictEqual(oldTx.paid, Math.round(10 * 140 / 0.8), 'source Paid from its own rate/margin');
});

chk('272-10 multi-source new tx: both sources finalize, rate/margin are dollar-weighted averages', () => {
  const db = mkDb();
  db.customers.push({ id: 'c1', code: 'CUST-c1', name: 'C1', page: 'P', phone: '' });
  const s1 = { id: 'tx-s1', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 5000, rate: 136.5, marginPct: 23, used: 16.12, status: 'Carry Forward', note: '' };
  const s2 = { id: 'tx-s2', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 10000, rate: 140, marginPct: 20, used: 13.25, status: 'Carry Forward', note: '' };
  db.tx.push(s1, s2);
  const nt = { id: 'tx-new', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 0, rate: 0, marginPct: 0, used: 0, status: 'Running', note: '', carriedIn: 55.25, carriedFrom: [{ amount: 12.09, sourceTxId: 'tx-s1', sourceName: 'C1', sourcePage: 'P' }, { amount: 43.16, sourceTxId: 'tx-s2', sourceName: 'C1', sourcePage: 'P' }] };
  db.tx.push(nt);
  const r = C.repairV270Carried(db);
  assert.strictEqual(r.repaired.length, 1);
  assert.strictEqual(r.repaired[0].sources.length, 2, 'both sources repaired');
  assert.strictEqual(s1.status, 'Completed');
  assert.strictEqual(s2.status, 'Completed');
  assert.strictEqual(nt.paid, Math.round(12.09 * 136.5 / 0.77 + 43.16 * 140 / 0.8), 'new Paid sums both sources BDT');
  approx(nt.rate, (12.09 * 136.5 + 43.16 * 140) / 55.25, 'rate is the dollar-weighted average');
  approx(nt.marginPct, (12.09 * 23 + 43.16 * 20) / 55.25, 'margin is the dollar-weighted average');
});

chk('272-11 wiring: repair runs on launch + restore, audits per pair, EN/BN toast keys exist', () => {
  assert.ok(coreSrc.includes('function repairV270Carried(db)'), 'core has repairV270Carried');
  assert.ok(coreSrc.includes('repairV270Carried,'), 'repair is exported');
  assert.ok(coreSrc.includes('tx.carriedIn = 0'), 'v2.7.3: repair sets carriedIn to 0 (no double-count)');
  assert.ok(!coreSrc.includes('delete tx.carriedIn;'), 'v2.7.3: no delete tx.carriedIn statement remains — a delete does not survive the merge push');
  assert.ok(appSrc.includes('C.repairV270Carried(db)'), 'app.js calls the repair');
  assert.ok(appSrc.includes("audit('cf.repair'"), 'one audit entry per repaired pair');
  assert.ok(appSrc.includes("t('cf.repairDone')"), 'repaired toast key used');
  assert.ok(appSrc.includes("t('cf.repairNone')"), 'nothing-to-repair toast key used');
  assert.ok(appSrc.includes('_v272RepairChecked'), 'first-launch flag so the nothing-to-repair toast shows once');
  assert.ok(i18nSrc.includes("'cf.repairDone'"), 'EN cf.repairDone key');
  assert.ok(i18nSrc.includes("'cf.repairNone'"), 'EN cf.repairNone key');
  I18n.setLanguage('en');
  assert.ok(I18n.t('cf.repairDone').includes('{n}'), 'EN repairDone has {n}');
  assert.ok(I18n.t('cf.repairNone').length > 5, 'EN repairNone text');
  I18n.setLanguage('bn');
  assert.ok(I18n.t('cf.repairDone').includes('{n}'), 'BN repairDone has {n}');
  assert.ok(I18n.t('cf.repairNone').length > 5, 'BN repairNone text');
  I18n.setLanguage('en');
});

chk('272-13 Item D (user report 10 Dec ~07:20): UNREPAIRED Abul data still messages correctly — received $55.28, used $49.83, remaining $5.45, Active (never $60.73 / $10.90)', () => {
  const db = mkDb();
  const { c } = seedBrokenPair(db, 'abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23);
  const s = C.customerSummary(db, c);
  approx(s.received, 55.28, 'received');
  approx(s.usedShown, 49.83, 'used');
  approx(s.remaining, 5.45, 'remaining');
  assert.strictEqual(s.paid, 9800, 'paid');
  assert.strictEqual(s.status, 'Active', 'status Active');
  const msg = C.messageFor(db, c, 'update');
  assert.ok(msg.includes('55.28'), 'message shows received 55.28: ' + msg);
  assert.ok(msg.includes('49.83'), 'message shows used 49.83');
  assert.ok(msg.includes('5.45'), 'message shows remaining 5.45');
  assert.ok(msg.includes('Active'), 'message shows Active');
  assert.ok(!msg.includes('60.73'), 'message NEVER shows the double-counted 60.73');
  assert.ok(!msg.includes('10.90'), 'message NEVER shows the double-counted 10.90');
  const link = C.waLink(db, c, 'update');
  const text = decodeURIComponent(link.split('text=')[1]);
  assert.ok(text.includes('55.28') && !text.includes('60.73'), 'wa.me link carries the same correct numbers');
});

chk('272-14 Item D: the same message AFTER the repair is identical — repair + defensive fix agree', () => {
  const db = mkDb();
  const { c } = seedBrokenPair(db, 'abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23);
  const before = C.messageFor(db, c, 'update');
  const sBefore = C.customerSummary(db, c);
  C.repairV270Carried(db);
  const after = C.messageFor(db, c, 'update');
  const sAfter = C.customerSummary(db, c);
  assert.strictEqual(after, before, 'message text identical before/after repair');
  approx2(sAfter.received, sBefore.received, 'received identical');
  approx2(sAfter.usedShown, sBefore.usedShown, 'usedShown identical');
  approx2(sAfter.remaining, sBefore.remaining, 'remaining identical');
  assert.strictEqual(sAfter.paid, sBefore.paid, 'paid identical');
  assert.strictEqual(sAfter.status, sBefore.status, 'status identical');
});

chk('272-15 Item D: all four customers message correctly, before AND after the repair', () => {
  const db = mkDb();
  const fixtures = [
    ['abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23, 55.28, 49.83, 5.45],
    ['israt', 'Israt Jahan', 'Israt Investment Property', 5000, 16.12, 136.5, 23, 28.21, 16.12, 12.09],
    ['aslam', 'Aslam', 'Aslam', 5940, 25.81, 136.5, 23, 33.51, 25.81, 7.70],
    ['priya', 'Priya', 'Butterfly Real Estate', 14700, 30.45, 136.5, 25, 80.77, 30.45, 50.32]
  ];
  const pairs = fixtures.map(f => ({ f, ...seedBrokenPair(db, f[0], f[1], f[2], f[3], f[4], f[5], f[6]) }));
  const checkAll = (label) => {
    for (const { f, c } of pairs) {
      const s = C.customerSummary(db, c);
      approx2(s.received, f[7], label + ' ' + f[1] + ' received');
      approx2(s.usedShown, f[8], label + ' ' + f[1] + ' used');
      approx2(s.remaining, f[9], label + ' ' + f[1] + ' remaining');
      assert.strictEqual(s.status, 'Active', label + ' ' + f[1] + ' Active');
      const msg = C.messageFor(db, c, 'update');
      assert.ok(msg.includes(f[7].toFixed(2)), label + ' ' + f[1] + ' message received ' + f[7].toFixed(2));
    }
  };
  checkAll('before-repair');
  C.repairV270Carried(db);
  checkAll('after-repair');
});

chk('272-16 Item D: Dashboard/Reports totals (profitOf) also never double-count — identical before/after repair', () => {
  const db = mkDb();
  seedBrokenPair(db, 'abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23);
  seedBrokenPair(db, 'israt', 'Israt Jahan', 'Israt Investment Property', 5000, 16.12, 136.5, 23);
  const pBefore = C.profitOf(db, db.tx);
  approx(pBefore.dollars, 55.28 + 28.21, 'profitOf dollars before repair (defensive)');
  assert.strictEqual(pBefore.paid, 14800, 'profitOf paid before repair');
  C.repairV270Carried(db);
  const pAfter = C.profitOf(db, db.tx);
  approx2(pAfter.dollars, pBefore.dollars, 'dollars unchanged by repair (display precision)');
  assert.ok(Math.abs(pAfter.paid - pBefore.paid) <= 2, 'paid unchanged by repair within rounding (Israt split sums to 5001)');
  assert.ok(Math.abs(pAfter.margin - pBefore.margin) <= 0.5, 'margin unchanged by repair within rounding, before ' + pBefore.margin + ' after ' + pAfter.margin);
  /* customerActiveSummary (list view, CF sources already excluded) is
     identical before/after repair too. */
  const db2 = mkDb();
  const { c } = seedBrokenPair(db2, 'abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23);
  const aBefore = C.customerActiveSummary(db2, c);
  C.repairV270Carried(db2);
  const aAfter = C.customerActiveSummary(db2, c);
  approx(aAfter.received, aBefore.received, 'active received unchanged');
  approx(aAfter.remaining, aBefore.remaining, 'active remaining unchanged');
  approx(aAfter.received, 5.45, 'active view shows the running campaign holding $5.45');
});

chk('272-17 NO DATA LOSS: full-dataset snapshot — only the 8 intended tx records change, nothing else', () => {
  const db = mkDb();
  seedBrokenPair(db, 'abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23);
  seedBrokenPair(db, 'israt', 'Israt Jahan', 'Israt Investment Property', 5000, 16.12, 136.5, 23);
  seedBrokenPair(db, 'aslam', 'Aslam', 'Aslam', 5940, 25.81, 136.5, 23);
  seedBrokenPair(db, 'priya', 'Priya', 'Butterfly Real Estate', 14700, 30.45, 136.5, 25);
  /* Unrelated records: other customers, other txs (one with an alarm,
     one Completed, one with a note), fund, a dollar purchase. */
  db.customers.push({ id: 'rahim', code: 'CUST-rahim', name: 'Rahim Uddin', page: 'Rahim Shop', phone: '01711111111' });
  db.tx.push(
    { id: 'tx-rahim-1', date: '2026-12-01', customerId: 'rahim', page: 'Rahim Shop', paid: 10000, rate: 136.5, marginPct: 23, used: 10, status: 'Running', note: 'keep me', alarm: { enabled: true, fireAt: 1797000000000, note: 'খরচ চেক করতে হবে', mode: 'date', setAt: 1796900000000 } },
    { id: 'tx-rahim-2', date: '2026-11-20', customerId: 'rahim', page: 'Rahim Shop', paid: 5000, rate: 136.5, marginPct: 23, used: 20, status: 'Completed', note: '' }
  );
  db.fund.push({ id: 'f-1', date: '2026-12-01', source: 'bKash', rate: 130, usd: 100, note: 'load 1' });
  db.fund.push({ id: 'f-2', date: '2026-12-05', source: 'Nagad', rate: 132, usd: 50, note: 'load 2' });
  db.dollarPurchases.push({ id: 'dp-1', date: '2026-12-01', usd: 100, rate: 130 });
  db.settings.ownerName = 'এম হক মান্না';
  const snap = JSON.parse(JSON.stringify(db));
  const countsBefore = { customers: db.customers.length, tx: db.tx.length, fund: db.fund.length, purchases: db.dollarPurchases.length };
  const r = C.repairV270Carried(db);
  assert.strictEqual(r.repaired.length, 4, 'four pairs repaired');
  assert.deepStrictEqual({ customers: db.customers.length, tx: db.tx.length, fund: db.fund.length, purchases: db.dollarPurchases.length }, countsBefore, 'record counts identical');
  assert.strictEqual(db.settings._v272RepairChecked, undefined, 'core repair does not touch settings (the flag is app.js only)');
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
  assert.strictEqual(snap.tx.length, db.tx.length, 'no tx added or removed');
  assert.strictEqual(changed.length, 8, 'exactly 8 tx records changed (4 new + 4 sources), got ' + changed.map(x => x.id).join(', '));
  for (const ch of changed) {
    const keysBefore = Object.keys(ch.before).sort();
    const keysAfter = Object.keys(ch.after).sort();
    /* v2.7.3: carriedIn is SET TO 0, not deleted — the key stays, only
       its value changes (a delete does not survive the merge push). */
    const diffKeys = keysBefore.filter(k => JSON.stringify(ch.before[k]) !== JSON.stringify(ch.after[k]));
    if (ch.after.id.startsWith('tx-new-')) {
      assert.deepStrictEqual(diffKeys, ['carriedIn', 'marginPct', 'paid', 'rate'], 'new tx changes ONLY paid/rate/marginPct + carriedIn value: ' + ch.after.id);
      assert.strictEqual(ch.after.carriedIn, 0, 'new tx: carriedIn set to 0 (not deleted), nothing else removed');
      assert.deepStrictEqual(keysAfter, keysBefore, 'new tx: no key added/removed');
    } else {
      assert.deepStrictEqual(diffKeys, ['paid', 'status'], 'source tx changes ONLY paid/status: ' + ch.after.id);
      assert.deepStrictEqual(keysAfter, keysBefore, 'source tx: no key added/removed');
    }
  }
  const rahimTx = db.tx.find(x => x.id === 'tx-rahim-1');
  assert.deepStrictEqual(rahimTx.alarm, { enabled: true, fireAt: 1797000000000, note: 'খরচ চেক করতে হবে', mode: 'date', setAt: 1796900000000 }, 'unrelated alarm untouched');
  assert.strictEqual(rahimTx.note, 'keep me', 'unrelated note untouched');
});

chk('272-18 RECONCILIATION: every figure reconciles before vs after the repair (only the intended split moves)', () => {
  const db = mkDb();
  seedBrokenPair(db, 'abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23);
  seedBrokenPair(db, 'israt', 'Israt Jahan', 'Israt Investment Property', 5000, 16.12, 136.5, 23);
  seedBrokenPair(db, 'aslam', 'Aslam', 'Aslam', 5940, 25.81, 136.5, 23);
  seedBrokenPair(db, 'priya', 'Priya', 'Butterfly Real Estate', 14700, 30.45, 136.5, 25);
  db.fund.push({ id: 'f-1', date: '2026-12-01', source: 'bKash', rate: 130, usd: 200, note: '' });
  const fundBefore = C.fundSummary(db);
  const profitBefore = C.profitSummary(db).total;
  const pBefore = C.profitOf(db, db.tx);
  const sumsBefore = db.customers.map(c => ({ id: c.id, s: C.customerSummary(db, c) }));
  C.repairV270Carried(db);
  assert.deepStrictEqual(C.fundSummary(db), fundBefore, 'fund totals (loaded/used/remaining) identical');
  assert.strictEqual(C.profitSummary(db).total, profitBefore, 'Additional Profit total identical');
  assert.strictEqual(profitBefore, 0, 'no Additional Profit before or after (carried money is never profit)');
  const pAfter = C.profitOf(db, db.tx);
  assert.ok(Math.abs(pAfter.paid - pBefore.paid) <= 2, 'total Paid identical within rounding (Israt split sums to 5001)');
  approx2(pAfter.dollars, pBefore.dollars, 'total Received identical within display precision (defensive fix already correct before repair)');
  assert.ok(Math.abs(pAfter.margin - pBefore.margin) <= 0.5, 'total margin identical within rounding, before ' + pBefore.margin + ' after ' + pAfter.margin);
  assert.strictEqual(pAfter.used, pBefore.used, 'total Used identical');
  approx2(pAfter.usedShown, pBefore.usedShown, 'total Used-shown identical within display precision (Completed shows Received as Used)');
  for (const { id, s } of sumsBefore) {
    const after = C.customerSummary(db, db.customers.find(c => c.id === id));
    approx2(after.received, s.received, id + ' received identical');
    approx2(after.remaining, s.remaining, id + ' remaining identical');
    assert.ok(Math.abs(after.paid - s.paid) <= 2, id + ' paid identical within rounding (before ' + s.paid + ' after ' + after.paid + ')');
    approx2(after.usedShown, s.usedShown, id + ' usedShown identical within display precision');
  }
  /* Split identities, per pair: old Paid + new Paid ≈ original; old
     Received = old Used (100%); new Received = carried dollars. */
  for (const custId of ['abul', 'israt', 'aslam', 'priya']) {
    const oldTx = db.tx.find(x => x.id === 'tx-old-' + custId);
    const newTx = db.tx.find(x => x.id === 'tx-new-' + custId);
    const ko = C.calcTx(oldTx, db.settings), kn = C.calcTx(newTx, db.settings);
    approx(ko.dollars, ko.usedShown, custId + ' old Received = Used (100%)');
    assert.strictEqual(ko.remaining, 0, custId + ' old Left $0');
    approx(kn.dollars, kn.remaining, custId + ' new Received = its remaining (unused carried dollars)');
  }
  approx(db.tx.find(x => x.id === 'tx-old-abul').paid + db.tx.find(x => x.id === 'tx-new-abul').paid, 9800, 'Abul split = 9800');
  approx(db.tx.find(x => x.id === 'tx-old-priya').paid + db.tx.find(x => x.id === 'tx-new-priya').paid, 14700, 'Priya split = 14700');
});

chk('272-19 Item C: margin % is UNCHANGED by the carry-forward transfer (new marginPct == source marginPct)', () => {
  const db = mkDb();
  const { oldTx, newTx } = seedBrokenPair(db, 'abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23);
  const origMargin = 9800 * 0.23;
  const pBefore = C.profitOf(db, db.tx);
  C.repairV270Carried(db);
  assert.strictEqual(newTx.marginPct, 23, 'new marginPct == source marginPct (23%)');
  assert.strictEqual(newTx.rate, 136.5, 'new rate == source rate');
  approx(C.calcTx(newTx, db.settings).marginCost, 966 * 0.23, 'margin on the carried amount = 23% of ৳966 = ৳222.18');
  approx(C.calcTx(oldTx, db.settings).marginCost + C.calcTx(newTx, db.settings).marginCost, origMargin, 'old + new margin = original margin ৳2,254');
  const pAfter = C.profitOf(db, db.tx);
  approx(pAfter.margin, pBefore.margin, 'Main margin total unchanged by repair');
  approx(pAfter.estProfit, pBefore.estProfit, 'Main Profit unchanged by repair');
  /* Priya: her 25% margin also carries over untouched. */
  const db2 = mkDb();
  const pr = seedBrokenPair(db2, 'priya', 'Priya', 'Butterfly Real Estate', 14700, 30.45, 136.5, 25);
  C.repairV270Carried(db2);
  assert.strictEqual(pr.newTx.marginPct, 25, 'Priya new marginPct == source 25% (never the 23% default)');
  approx(C.calcTx(pr.newTx, db2.settings).marginCost, 9158 * 0.25, 'Priya margin on carried = 25% of ৳9,158');
  approx(C.calcTx(pr.oldTx, db2.settings).marginCost + C.calcTx(pr.newTx, db2.settings).marginCost, 14700 * 0.25, 'Priya old + new margin = original ৳3,675');
});

chk('272-20 Item D edges: source deleted -> counted once; source flipped back to Running -> still deducted; mixed sources -> only the un-finalized part deducted', () => {
  /* Source deleted: the new tx is the only record of the money. */
  const db1 = mkDb();
  db1.customers.push({ id: 'c1', code: 'CUST-c1', name: 'C1', page: 'P', phone: '' });
  db1.tx.push({ id: 'tx-new', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 0, rate: 0, marginPct: 0, used: 0, status: 'Running', note: '', carriedIn: 5.45, carriedFrom: [{ amount: 5.45, sourceTxId: 'tx-gone', sourceName: 'C1', sourcePage: 'P' }] });
  const s1 = C.customerSummary(db1, db1.customers[0]);
  approx(s1.received, 5.45, 'deleted source: new tx dollars still counted');
  approx(s1.remaining, 5.45, 'deleted source: remaining still counted');
  /* Source flipped back to Running (voided hold, never finalized). */
  const db2 = mkDb();
  const p2 = seedBrokenPair(db2, 'abul', 'Abul Bashar', 'Abul Bashar', 9800, 49.83, 136.5, 23);
  p2.oldTx.status = 'Running';
  const s2 = C.customerSummary(db2, p2.c);
  approx(s2.received, 55.28, 'Running source: still deducted, no double-count');
  approx(s2.remaining, 5.45, 'Running source: remaining $5.45');
  /* Mixed: one source Completed, one still Carry Forward. */
  const db3 = mkDb();
  db3.customers.push({ id: 'c1', code: 'CUST-c1', name: 'C1', page: 'P', phone: '' });
  db3.tx.push(
    { id: 'tx-s1', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 2858, rate: 136.5, marginPct: 23, used: 16.12, status: 'Completed', note: '' },
    { id: 'tx-s2', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 10000, rate: 136.5, marginPct: 23, used: 13.25, status: 'Carry Forward', note: '' },
    { id: 'tx-new', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 0, rate: 0, marginPct: 0, used: 0, status: 'Running', note: '', carriedIn: 55.25, carriedFrom: [{ amount: 12.09, sourceTxId: 'tx-s1', sourceName: 'C1', sourcePage: 'P' }, { amount: 43.16, sourceTxId: 'tx-s2', sourceName: 'C1', sourcePage: 'P' }] }
  );
  const s3 = C.customerSummary(db3, db3.customers[0]);
  approx(s3.received, 16.12 + 56.41 + 12.09, 'mixed sources: only the CF source deducted (finalized $12.09 still counts in the new campaign)');
  approx(s3.remaining, 55.25, 'mixed sources: remaining is the new campaign unspent $55.25');
});

chk('272-12 version is 2.7.5 / code 41 everywhere it matters (v2.7.4 bump)', () => {
  const DriveUpdater = require('../src/drive-updater.js');
  assert.strictEqual(DriveUpdater.APP_VERSION, '2.7.5');
  assert.strictEqual(DriveUpdater.APP_VERSION_CODE, 41);
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.version, '2.7.5');
  const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
  assert.ok(gradle.includes('versionCode 41'), 'gradle versionCode 41');
  assert.ok(gradle.includes('versionName "2.7.5-phase2-gate3prep-pending-D8"'), 'gradle versionName 2.7.5-phase2-gate3prep-pending-D8');
});

/* v2.7.2 (Item D) — ROOT-CAUSE REVISION (user 10 Dec 2026 ~07:28:
   logical + critical thinking, not a symptom patch). The first
   defensive fix subtracted the carried amount from the new tx,
   capped at the new tx's own dollars — wrong in general: the
   over-count lives in the SOURCE's dollars, not the target's, and
   it is TRANSITIVE through chains (a finalized middle tx still
   passes the double-count to the next hop). Proven against the code
   before the fix: A ($100, used $60) -> B on v2.7.0 (carried $40)
   -> C on v2.7.1 (B finalized to $10) computed received $130
   (correct $100). The fix: unfinalizedCarriedDollars now returns
   THIS tx's own double-counted dollars (its current dollars x the
   share-weighted provenance of its carriedFrom entries — 1 while
   any ancestor is unfinalized, 0 once the chain is fully
   finalized), charged per tx with no cap, paid/margin
   proportionally to the tx's own recorded paid. Two more root
   causes found by the same reasoning: (1) finalizeCarriedSources
   never deleted a v2.7.0 tx's stale carriedIn, so a finalized tx
   read dollars = used + carriedIn (phantom Additional Profit $40,
   usedShown $115); (2) the repair ran in creation order, so a
   two-hop v2.7.0 chain repaired B first and then SKIPPED C
   (source-not-carry-forward) — leaving a LIVE campaign with Paid
   ৳0. The repair now runs newest-first and has a second pattern
   for already-finalized stale carriedIn. Rate 136.5, margin 23%
   throughout (BDT(100)=17727, BDT(60)=10636, BDT(40)=7091,
   BDT(30)=5318, BDT(10)=1773, BDT(50)=8864). */

chk('272-21 Item D (a) MIXED chain A->B(v2.7.0)->C(v2.7.1): pre-repair the summary already fixes received ($100), but remaining -$15 / status Due / usedShown $115 / phantom $40 profit still need the data repair; after repair everything is exact', () => {
  const db = mkDb();
  db.customers.push({ id: 'c1', code: 'CUST-c1', name: 'Chain', page: 'P', phone: '01700000000' });
  const c = db.customers[0];
  const txA = { id: 'tx-a', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 17727, rate: 136.5, marginPct: 23, used: 60, status: 'Carry Forward', note: '' };
  /* B as v2.7.1 REALLY left it: paid = BDT(used $10) = 1773, but rate/
     margin still 0 (finalize never set them) and the stale carriedIn
     $40 never deleted. */
  const txB = { id: 'tx-b', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 1773, rate: 0, marginPct: 0, used: 10, status: 'Completed', note: '', carriedIn: 40, carriedFrom: [{ amount: 40, sourceTxId: 'tx-a', sourceName: 'Chain', sourcePage: 'P' }] };
  const txC = { id: 'tx-c', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 5318, rate: 136.5, marginPct: 23, used: 5, status: 'Running', note: '', carriedFrom: [{ amount: 30, sourceTxId: 'tx-b', sourceName: 'Chain', sourcePage: 'P' }] };
  db.tx.push(txA, txB, txC);
  /* BEFORE the repair: the transitive summary already fixes received
     and paid, but the stale carriedIn still breaks the rest — this is
     why the summary alone is not enough and the data repair exists. */
  const pre = C.customerSummary(db, c);
  approx(pre.received, 100, 'pre-repair: received already $100 (transitive summary)');
  approx(pre.remaining, -15, 'pre-repair: remaining -$15 — stale carriedIn still breaks it');
  assert.strictEqual(pre.status, 'Due', 'pre-repair: status wrongly Due from the negative remaining');
  approx(pre.usedShown, 115, 'pre-repair: usedShown $115 — inflated by stale carriedIn');
  approx(C.profitSummary(db).total, 40, 'pre-repair: phantom Additional Profit $40');
  /* The repair cleans B (pattern 2) — nothing matches pattern 1. */
  const r = C.repairV270Carried(db);
  assert.strictEqual(r.repaired.length, 0, 'no pattern-1 repair here (C is already correct)');
  assert.strictEqual(r.cleaned.length, 1, 'one stale carriedIn cleaned');
  assert.strictEqual(r.cleaned[0].txId, 'tx-b', 'cleaned tx is B');
  assert.strictEqual(txB.carriedIn, 0, 'v2.7.3: stale carriedIn set to 0 (not deleted)');
  assert.strictEqual(txB.rate, 136.5, 'B rate restored from its source');
  assert.strictEqual(txB.marginPct, 23, 'B margin restored from its source');
  approx(C.calcTx(txB, db.settings).dollars, 10, 'B dollars now exactly its used $10');
  const s = C.customerSummary(db, c);
  approx(s.received, 100, 'received $100 (one deposit, counted once)');
  approx(s.used, 75, 'used $75 real Meta spend');
  approx(s.usedShown, 75, 'usedShown $75 (no phantom)');
  approx2(s.remaining, 25, 'remaining $25 (only C still holds money)');
  assert.strictEqual(s.paid, 17727, 'paid ৳17,727 (one deposit)');
  approx(s.margin, 4077.21, 'margin ৳4,077.21 = 23% of ৳17,727');
  assert.strictEqual(C.profitSummary(db).total, 0, 'no Additional Profit after cleanup');
  const p = C.profitOf(db, db.tx);
  approx(p.dollars, 100, 'profitOf dollars $100');
  assert.strictEqual(p.paid, 17727, 'profitOf paid ৳17,727');
  approx(p.margin, 4077.21, 'profitOf margin ৳4,077.21');
  const msg = C.messageFor(db, c, 'update');
  assert.ok(msg.includes('$100.00'), 'message received $100.00, got: ' + msg);
  assert.ok(msg.includes('$75.00'), 'message used $75.00, got: ' + msg);
  assert.ok(msg.includes('$25.00'), 'message remaining $25.00, got: ' + msg);
  const r2 = C.repairV270Carried(db);
  assert.strictEqual(r2.repaired.length, 0, 'second run repairs nothing');
  assert.strictEqual(r2.cleaned.length, 0, 'second run cleans nothing');
});

chk('272-22 Item D (a) TWO-HOP v2.7.0 chain A->B->C: repair runs newest-first — C repairs (paid 5318), B finalizes (paid 1773, carriedIn gone), A stays Carry Forward (orphan, totals still exact)', () => {
  const db = mkDb();
  db.customers.push({ id: 'c1', code: 'CUST-c1', name: 'Chain', page: 'P', phone: '01700000000' });
  /* Both hops created by v2.7.0: B was set to Carry Forward (never
     finalized — v2.7.0 had no finalization) when C was created. */
  const txA = { id: 'tx-a', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 17727, rate: 136.5, marginPct: 23, used: 60, status: 'Carry Forward', note: '' };
  const txB = { id: 'tx-b', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 0, rate: 0, marginPct: 0, used: 10, status: 'Carry Forward', note: '', carriedIn: 40, carriedFrom: [{ amount: 40, sourceTxId: 'tx-a', sourceName: 'Chain', sourcePage: 'P' }] };
  const txC = { id: 'tx-c', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 0, rate: 0, marginPct: 0, used: 5, status: 'Running', note: '', carriedIn: 30, carriedFrom: [{ amount: 30, sourceTxId: 'tx-b', sourceName: 'Chain', sourcePage: 'P' }] };
  db.tx.push(txA, txB, txC);
  const r = C.repairV270Carried(db);
  assert.deepStrictEqual(r.repaired.map(x => x.txId), ['tx-c'], 'only the live target C repairs (newest first — creation order would have stranded it)');
  assert.strictEqual(txC.paid, 5318, 'C Paid ৳5,318 for $30');
  assert.strictEqual(txC.rate, 136.5, 'C rate from source');
  assert.strictEqual(txC.marginPct, 23, 'C margin from source');
  assert.strictEqual(txC.carriedIn, 0, 'v2.7.3: C carriedIn set to 0 (not deleted)');
  assert.strictEqual(txB.status, 'Completed', 'B finalized by the C repair');
  assert.strictEqual(txB.paid, 1773, 'B Paid = BDT(used $10)');
  assert.strictEqual(txB.carriedIn, 0, 'v2.7.3: B stale carriedIn set to 0 by finalization');
  assert.strictEqual(txB.rate, 136.5, 'B rate restored from its source');
  assert.strictEqual(txA.status, 'Carry Forward', 'A stays Carry Forward (orphan — its money is fully downstream; its held entry was consumed long ago, so it can never be carried a second time)');
  const s = C.customerSummary(db, db.customers[0]);
  approx(s.received, 100, 'received $100');
  approx(s.used, 75, 'used $75');
  approx2(s.remaining, 25, 'remaining $25');
  assert.strictEqual(s.paid, 17727, 'paid ৳17,727');
  approx(s.margin, 4077.21, 'margin ৳4,077.21');
  assert.strictEqual(C.profitSummary(db).total, 0, 'no Additional Profit');
  const r2 = C.repairV270Carried(db);
  assert.strictEqual(r2.repaired.length, 0, 'second run repairs nothing');
  assert.strictEqual(r2.cleaned.length, 0, 'second run cleans nothing');
});

chk('272-23 Item D (b) two held credits carried one at a time (no partial apply — the full entry each time): totals never double-count', () => {
  const db = mkDb();
  db.customers.push({ id: 'c1', code: 'CUST-c1', name: 'C1', page: 'P', phone: '' });
  const c = db.customers[0];
  const a1 = { id: 'tx-a1', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 17727, rate: 136.5, marginPct: 23, used: 60, status: 'Carry Forward', note: '' };
  const a2 = { id: 'tx-a2', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 17727, rate: 136.5, marginPct: 23, used: 60, status: 'Carry Forward', note: '' };
  const n1 = { id: 'tx-n1', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 7091, rate: 136.5, marginPct: 23, used: 0, status: 'Running', note: '', carriedFrom: [{ amount: 40, sourceTxId: 'tx-a1', sourceName: 'C1', sourcePage: 'P' }] };
  db.tx.push(a1, a2, n1);
  let s = C.customerSummary(db, c);
  approx(s.received, 200, 'two $100 deposits, one $40 carried: received $200');
  approx2(s.remaining, 80, 'remaining $80 (A2 $40 + N1 $40; A1 $40 moved)');
  assert.strictEqual(s.paid, 35454, 'paid ৳35,454 = 17727 x 2');
  /* A1 finalizes (its credit was used); then N2 carries A2. */
  a1.status = 'Completed'; a1.paid = 10636;
  const n2 = { id: 'tx-n2', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 7091, rate: 136.5, marginPct: 23, used: 0, status: 'Running', note: '', carriedFrom: [{ amount: 40, sourceTxId: 'tx-a2', sourceName: 'C1', sourcePage: 'P' }] };
  db.tx.push(n2);
  s = C.customerSummary(db, c);
  approx(s.received, 200, 'after both carries: received still $200');
  approx2(s.remaining, 80, 'remaining $80 (N1 $40 + N2 $40)');
  assert.strictEqual(s.paid, 35454, 'paid still ৳35,454');
});

chk('272-24 Item D (c) regular-funded + carry-funded campaigns active at once: fresh money counts, carried money does not', () => {
  const db = mkDb();
  db.customers.push({ id: 'c1', code: 'CUST-c1', name: 'C1', page: 'P', phone: '' });
  const c = db.customers[0];
  db.tx.push(
    { id: 'tx-a', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 17727, rate: 136.5, marginPct: 23, used: 60, status: 'Carry Forward', note: '' },
    { id: 'tx-b', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 7091, rate: 136.5, marginPct: 23, used: 0, status: 'Running', note: '', carriedFrom: [{ amount: 40, sourceTxId: 'tx-a', sourceName: 'C1', sourcePage: 'P' }] },
    { id: 'tx-r', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 8864, rate: 136.5, marginPct: 23, used: 20, status: 'Running', note: '' }
  );
  const s = C.customerSummary(db, c);
  approx(s.received, 150, 'received $150 = $100 old + $50 fresh (the $40 carry is the same money)');
  approx(s.used, 80, 'used $80 = 60 + 0 + 20');
  approx2(s.remaining, 70, 'remaining $70 = B $40 + R $30');
  assert.strictEqual(s.paid, 17727 + 8864, 'paid ৳26,591 = old 17727 + fresh 8864');
  const msg = C.messageFor(db, c, 'update');
  assert.ok(msg.includes('$150.00') && msg.includes('$80.00') && msg.includes('$70.00'), 'message $150/$80/$70, got: ' + msg);
  /* The active-only view counts money currently deployed (no double
     count there either — the CF source is excluded from it). */
  const act = C.customerActiveSummary(db, c);
  approx(act.received, 90, 'active view: $40 carried + $50 fresh currently deployed');
  approx2(act.remaining, 70, 'active view remaining $70');
});

chk('272-25 Item D (d) carry-funded campaign later Completed: spent-all -> remaining $0, no profit invented; with leftover -> exactly that leftover becomes Additional Profit', () => {
  const db = mkDb();
  db.customers.push({ id: 'c1', code: 'CUST-c1', name: 'C1', page: 'P', phone: '' });
  const c = db.customers[0];
  db.tx.push(
    { id: 'tx-a', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 17727, rate: 136.5, marginPct: 23, used: 60, status: 'Carry Forward', note: '' },
    { id: 'tx-b', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 7091, rate: 136.5, marginPct: 23, used: 40, status: 'Completed', note: '', carriedFrom: [{ amount: 40, sourceTxId: 'tx-a', sourceName: 'C1', sourcePage: 'P' }] }
  );
  let s = C.customerSummary(db, c);
  approx(s.received, 100, 'spent-all: received $100');
  approx(s.used, 100, 'spent-all: used $100 (60 + 40)');
  approx2(s.remaining, 0, 'spent-all: remaining $0');
  assert.strictEqual(C.profitSummary(db).total, 0, 'spent-all: no Additional Profit');
  assert.strictEqual(s.status, 'Completed', 'both done -> customer Completed');
  /* Same chain, but B only spent $30 of its $40. */
  const db2 = mkDb();
  db2.customers.push({ id: 'c1', code: 'CUST-c1', name: 'C1', page: 'P', phone: '' });
  db2.tx.push(
    { id: 'tx-a', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 17727, rate: 136.5, marginPct: 23, used: 60, status: 'Carry Forward', note: '' },
    { id: 'tx-b', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 7091, rate: 136.5, marginPct: 23, used: 30, status: 'Completed', note: '', carriedFrom: [{ amount: 40, sourceTxId: 'tx-a', sourceName: 'C1', sourcePage: 'P' }] }
  );
  s = C.customerSummary(db2, db2.customers[0]);
  approx(s.received, 100, 'leftover: received still $100');
  approx2(s.remaining, 0, 'leftover: remaining $0 (Completed counts no remainder)');
  approx(C.profitSummary(db2).total, 10, 'leftover: exactly $10 becomes Additional Profit (40 - 30)');
});

chk('272-26 Item D (e) BDT side: multi-hop paid/margin never double-count; multi-source with different stored rates reconciles', () => {
  /* Mixed chain after repair (272-21 state): paid/margin via profitOf. */
  const db1 = mkDb();
  db1.customers.push({ id: 'c1', code: 'CUST-c1', name: 'Chain', page: 'P', phone: '01700000000' });
  db1.tx.push(
    { id: 'tx-a', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 17727, rate: 136.5, marginPct: 23, used: 60, status: 'Carry Forward', note: '' },
    { id: 'tx-b', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 1773, rate: 0, marginPct: 0, used: 10, status: 'Completed', note: '', carriedIn: 40, carriedFrom: [{ amount: 40, sourceTxId: 'tx-a', sourceName: 'Chain', sourcePage: 'P' }] },
    { id: 'tx-c', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 5318, rate: 136.5, marginPct: 23, used: 5, status: 'Running', note: '', carriedFrom: [{ amount: 30, sourceTxId: 'tx-b', sourceName: 'Chain', sourcePage: 'P' }] }
  );
  C.repairV270Carried(db1);
  const p1 = C.profitOf(db1, db1.tx);
  assert.strictEqual(p1.paid, 17727, 'mixed chain: profitOf paid ৳17,727');
  approx(p1.margin, 4077.21, 'mixed chain: profitOf margin ৳4,077.21');
  /* Multi-source, different stored rates/margins (S1 136.5/23%,
     S2 140/20%): the new tx paid is the per-source BDT sum
     (966 + 7000 = 7966), and the summary must count each fresh
     deposit exactly once. */
  const db = mkDb();
  db.customers.push({ id: 'c1', code: 'CUST-c1', name: 'C1', page: 'P', phone: '' });
  const c = db.customers[0];
  db.tx.push(
    { id: 'tx-s1', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 9800, rate: 136.5, marginPct: 23, used: 49.83, status: 'Carry Forward', note: '' },
    { id: 'tx-s2', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 14000, rate: 140, marginPct: 20, used: 40, status: 'Carry Forward', note: '' },
    { id: 'tx-n', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 7966, rate: 139.58, marginPct: 20.36, used: 0, status: 'Running', note: '', carriedFrom: [{ amount: 5.45, sourceTxId: 'tx-s1', sourceName: 'C1', sourcePage: 'P' }, { amount: 40, sourceTxId: 'tx-s2', sourceName: 'C1', sourcePage: 'P' }] }
  );
  const s = C.customerSummary(db, c);
  approx(s.received, 135.28, 'received $135.28 = 55.28 + 80.00 (two fresh deposits)');
  assert.strictEqual(s.paid, 23800, 'paid ৳23,800 = 9800 + 14000 (the 7966 is the same money)');
  approx(s.margin, 5054, 'margin ৳5,054 = 2254 + 2800');
  approx2(s.remaining, 45.45, 'remaining $45.45 = 5.45 + 40.00 carried, unspent');
});

chk('272-27 finalizeCarriedSources deletes a stale carriedIn (and restores rate/margin): a finalized tx dollars must equal its used dollars', () => {
  const db = mkDb();
  db.customers.push({ id: 'c1', code: 'CUST-c1', name: 'C1', page: 'P', phone: '' });
  const txA = { id: 'tx-a', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 17727, rate: 136.5, marginPct: 23, used: 60, status: 'Carry Forward', note: '' };
  const txB = { id: 'tx-b', date: '2026-12-09', customerId: 'c1', page: 'P', paid: 0, rate: 0, marginPct: 0, used: 10, status: 'Carry Forward', note: '', carriedIn: 40, carriedFrom: [{ amount: 40, sourceTxId: 'tx-a', sourceName: 'C1', sourcePage: 'P' }] };
  db.tx.push(txA, txB);
  const fin = C.finalizeCarriedSources(db, [{ sourceTxId: 'tx-b' }]);
  assert.strictEqual(fin.length, 1, 'one source finalized');
  assert.strictEqual(txB.status, 'Completed', 'B Completed');
  assert.strictEqual(txB.paid, 1773, 'B Paid = BDT(used $10)');
  assert.strictEqual(txB.carriedIn, 0, 'v2.7.3: stale carriedIn set to 0 at finalization');
  assert.strictEqual(txB.rate, 136.5, 'B rate restored from its source');
  assert.strictEqual(txB.marginPct, 23, 'B margin restored from its source');
  approx(C.calcTx(txB, db.settings).dollars, 10, 'B dollars now exactly $10 (no phantom profit)');
  assert.strictEqual(C.profitSummary(db).total, 0, 'no phantom Additional Profit');
  /* A normal (v2.7.1) source without carriedIn finalizes the same way. */
  const txN = { id: 'tx-n', date: '2026-12-10', customerId: 'c1', page: 'P', paid: 7091, rate: 136.5, marginPct: 23, used: 5, status: 'Carry Forward', note: '', carriedFrom: [{ amount: 40, sourceTxId: 'tx-a', sourceName: 'C1', sourcePage: 'P' }] };
  db.tx.push(txN);
  C.finalizeCarriedSources(db, [{ sourceTxId: 'tx-n' }]);
  assert.strictEqual(txN.status, 'Completed', 'normal source finalizes');
  assert.strictEqual(txN.paid, 886, 'normal source Paid = BDT(used $5)');
  approx(C.calcTx(txN, db.settings).dollars, 5, 'normal source dollars = used $5');
});

Promise.all(pending).then(() => console.log(`review-fixes-272 tests passed (${passed} checks)`));
