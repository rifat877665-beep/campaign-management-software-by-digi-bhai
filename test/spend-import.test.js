'use strict';
/* Campaign Management Software by Digi Bhai — bridge dedup টেস্ট (v2.4.6)
   CSV ফাইল-ইমপোর্ট তুলে দেওয়া হয়েছে — parseSpendCsv / previewSpendImport /
   applySpendImport আর নেই। যা আছে: bridge-এর dedup কোর (applyDatedSpend,
   hasSpendEvent, findCustomerByPage, findRunningTx) + report.js হুক +
   outbox। শুধু pure লজিক — কোনো DOM, কোনো Firebase, কোনো আসল অ্যাকাউন্ট নয়। */
const assert = require('assert');
const C = require('../src/core.js');
const SI = require('../src/spend-import.js');
const Report = require('../src/report.js');
const Sync = require('../src/sync.js');

function freshDb() {
  const db = C.ensure(C.defaultDb());
  db.settings.lowBalanceUsd = 5;
  /* v2.5.7 (items 3+4) — লেনদেনের marginPct 0 হলে Settings-এর
     ডিফল্ট মার্জিন (২৩%) ধরা হয়; এই ফিক্সচার মার্জিন ছাড়া
     $১০০-এর পরিষ্কার হিসাব চায়, তাই ডিফল্টটাই 0% করা হলো। */
  db.settings.marginPct = 0;
  return db;
}
function mkCustomer(db, name, page, phone) {
  const c = { id: C.uid(), code: C.nextCustId(db), name, page, phone: phone == null ? '01700000001' : phone };
  db.customers.push(c);
  return c;
}
/* margin 0% (Settings ডিফল্ট 0% — v2.5.7-এ tx marginPct 0 হলে ডিফল্ট ধরা হয়), rate 100 → paid ৳10000 = প্রাপ্ত $100 ঠিকঠাক। */
function mkTx(db, c, o) {
  const tx = {
    id: C.uid(), date: (o && o.date) || '2026-12-01', customerId: c.id, page: c.page,
    paid: 10000, marginPct: 0, rate: 100,
    used: (o && o.used != null) ? o.used : 0,
    status: (o && o.status) || 'Running', note: ''
  };
  db.tx.push(tx);
  return tx;
}

(function () {
  // CSV ফাংশনগুলো আর নেই — bridge dedup কোরই শুধু export হয়।
  assert.deepStrictEqual(Object.keys(SI).sort(),
    ['applyDatedSpend', 'findCustomerByPage', 'findRunningTx', 'hasSpendEvent'],
    'only the bridge dedup core is exported');
  assert.strictEqual(SI.parseSpendCsv, undefined, 'CSV parse is gone');
  assert.strictEqual(SI.previewSpendImport, undefined, 'CSV preview is gone');
  assert.strictEqual(SI.applySpendImport, undefined, 'CSV apply is gone');

  // 1. ম্যাচিং — Page নামে, case/whitespace সহনশীল।
  let db = freshDb();
  const rahim = mkCustomer(db, 'Rahim Uddin', 'Rahim Shop');
  const karim = mkCustomer(db, 'Karim Mia', 'Karim Store');
  mkTx(db, rahim);
  mkTx(db, karim, { status: 'Completed' }); // Running নয়
  assert.strictEqual(SI.findCustomerByPage(db, '  rahim SHOP ').id, rahim.id, 'page match is case/whitespace tolerant');
  assert.strictEqual(SI.findCustomerByPage(db, 'Ghost Page'), null, 'unknown page -> null');
  assert.strictEqual(SI.findRunningTx(db, rahim.id).customerId, rahim.id, 'running tx found');
  assert.strictEqual(SI.findRunningTx(db, karim.id), null, 'completed tx is not running');

  // 2. hasSpendEvent — spendLog-এ থাকা তারিখ+অঙ্ক ডুপ্লিকেট।
  const txR = db.tx.find(function (x) { return x.customerId === rahim.id; });
  SI.applyDatedSpend(txR, '2026-12-05', 12.5, 'mcp');
  assert.strictEqual(SI.hasSpendEvent(db, rahim.id, '2026-12-05', 12.5), true, 'logged date+amount is a duplicate');
  assert.strictEqual(SI.hasSpendEvent(db, rahim.id, '2026-12-06', 12.5), false, 'other date is not a duplicate');
  assert.strictEqual(SI.hasSpendEvent(db, rahim.id, '2026-12-05', 8.25), false, 'other amount is not a duplicate');

  // 3. Report হুক — spendLog থেকে dated events + days-left।
  const events = Report.datedSpendEvents(db, rahim.id);
  assert.deepStrictEqual(events, [{ date: '2026-12-05', amount: 12.5 }], 'hook returns the log in {date, amount} shape');
  // আরও এক দিনের খরচ যোগ করে days-left যাচাই: অবশিষ্ট $82.50, মোট $17.50 / ২ দিন = গড় $8.75/দিন → 9.4 দিন।
  const tx2 = db.tx.find(function (x) { return x.customerId === rahim.id; });
  tx2.spendLog.push({ date: '2026-12-07', amount: 5, source: 'mcp' });
  tx2.used = 17.5;
  const s = C.customerSummary(db, rahim);
  assert.strictEqual(s.remaining, 82.5);
  assert.strictEqual(Report.daysLeftFor(db, rahim, s), 14.1, 'remaining $82.50 / avg $5.83/day over 3 inclusive days = 14.1 days');
  const dbNoLog = freshDb();
  const cNoLog = mkCustomer(dbNoLog, 'NoLog');
  mkTx(dbNoLog, cNoLog, { used: 10 });
  assert.deepStrictEqual(Report.datedSpendEvents(dbNoLog, cNoLog.id), [], 'no log -> no events');
  assert.strictEqual(Report.daysLeftFor(dbNoLog, cNoLog, C.customerSummary(dbNoLog, cNoLog)), null, 'no dated spend -> days-left is null, never a guess');

  // 4. Outbox — bridge-লেখা tx সিঙ্কের outbox-এ ওঠে।
  const dbSync = freshDb();
  const cSync = mkCustomer(dbSync, 'Sync Cust', 'Sync Page');
  const txSync = mkTx(dbSync, cSync);
  const ap = SI.applyDatedSpend(txSync, '2026-12-05', 3, 'mcp');
  assert.strictEqual(ap.applied, true);
  Sync.markChanged(dbSync, 'tx', txSync.id);
  const pending = Sync.pendingChanges(dbSync);
  assert.strictEqual(pending.changes.length, 1, 'the touched tx is queued for sync');
  assert.strictEqual(pending.changes[0].type, 'tx');
  assert.strictEqual(pending.changes[0].record.spendLog.length, 1, 'the queued record carries the dated spend log');

  // 5. applyDatedSpend (v2.3.1 — H1 ডুয়াল মোড): নির্ধারিত পরিচয়
  // {date, source} — একই দিনের খরচ দুইবার লেখা হলেও দুইবার যোগ হয় না।
  const dbD = freshDb();
  const cD = mkCustomer(dbD, 'Dated', 'Dated Page');
  const txD2 = mkTx(dbD, cD, { used: 10 }); // হাতে যোগ করা $10 — অক্ষত থাকতে হবে
  let ap2 = SI.applyDatedSpend(txD2, '2026-12-05', 5, 'mcp');
  assert.deepStrictEqual(ap2, { applied: true, duplicate: false, delta: 5, used: 15 }, 'first write adds the amount');
  assert.deepStrictEqual(txD2.spendLog, [{ date: '2026-12-05', amount: 5, source: 'mcp' }], 'dated entry recorded');
  ap2 = SI.applyDatedSpend(txD2, '2026-12-05', 5, 'mcp');
  assert.deepStrictEqual(ap2, { applied: false, duplicate: true, delta: 0, used: 15 }, 'same date+source+amount again -> no-op duplicate');
  assert.strictEqual(txD2.spendLog.length, 1, 'no second entry on duplicate');
  ap2 = SI.applyDatedSpend(txD2, '2026-12-05', 7, 'mcp');
  assert.deepStrictEqual(ap2, { applied: true, duplicate: false, delta: 2, used: 17 }, 'restated amount updates by delta only, not the full amount again');
  assert.deepStrictEqual(txD2.spendLog, [{ date: '2026-12-05', amount: 7, source: 'mcp' }], 'entry amount replaced by the restated value');
  ap2 = SI.applyDatedSpend(txD2, '2026-12-05', 7, 'csv');
  assert.strictEqual(ap2.applied, true, 'a different source on the same date is a separate entry');
  assert.strictEqual(txD2.used, 24, 'csv entry adds its own amount on top');
  ap2 = SI.applyDatedSpend(txD2, '2026-12-06', 3, 'mcp');
  assert.strictEqual(ap2.applied, true, 'a different date is a separate entry');
  assert.strictEqual(txD2.used, 27);
  ap2 = SI.applyDatedSpend(txD2, '2026-12-06', 1, 'mcp');
  assert.deepStrictEqual(ap2, { applied: true, duplicate: false, delta: -2, used: 25 }, 'restated DOWN also works by negative delta');
  assert.strictEqual(SI.applyDatedSpend(txD2, 'bad-date', 5, 'mcp').applied, false, 'invalid date rejected');
  assert.strictEqual(SI.applyDatedSpend(txD2, '2026-12-07', 0, 'mcp').applied, false, 'zero amount rejected');
  assert.strictEqual(SI.applyDatedSpend(txD2, '2026-12-07', -3, 'mcp').applied, false, 'negative amount rejected');
  assert.strictEqual(txD2.used, 25, 'rejected writes change nothing');

  console.log('spend-import tests passed (bridge dedup core + report hook + outbox)');
})();
