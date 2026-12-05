'use strict';
/* Campaign Management Software by Digi Bhai — দৈনিক খরচের CSV ইমপোর্ট
   টেস্ট (v2.3.0 Phase 3 — H2)
   শুধু pure লজিক (src/spend-import.js + src/report.js + src/core.js +
   src/sync.js) — কোনো DOM, কোনো Firebase, কোনো আসল অ্যাকাউন্ট নয়।
   Covers: তারিখ পার্স (তিন ফরম্যাট + Excel সিরিয়াল + অবৈধ),
   হেডার মেলানো (case-insensitive + অতিরিক্ত কলাম), Page নামে ম্যাচ
   (case/whitespace সহনশীল), প্রিভিউতে মেলেনি ফ্ল্যাগ, dedup (একই
   ফাইল দুইবার → দ্বিতীয়বার ০), tx.used + spendLog একমত, report.js
   হুকের আকারে dated spend events + days-left, outbox-এ ওঠা। */
const assert = require('assert');
const C = require('../src/core.js');
const SI = require('../src/spend-import.js');
const Report = require('../src/report.js');
const Sync = require('../src/sync.js');

function freshDb() {
  const db = C.ensure(C.defaultDb());
  db.settings.lowBalanceUsd = 5;
  return db;
}
function mkCustomer(db, name, page, phone) {
  const c = { id: C.uid(), code: C.nextCustId(db), name, page, phone: phone == null ? '01700000001' : phone };
  db.customers.push(c);
  return c;
}
/* margin 0%, rate 100 → paid ৳10000 = প্রাপ্ত $100 ঠিকঠাক। */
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
  // 1. তারিখ পার্স — তিন ফরম্যাট + Excel সিরিয়াল + অবৈধ।
  assert.strictEqual(SI.parseSpendDate('05/12/2026'), '2026-12-05', 'dd/mm/yyyy is the app convention');
  assert.strictEqual(SI.parseSpendDate('12/05/2026'), '2026-05-12', 'ambiguous d/m -> dd/mm (app convention)');
  assert.strictEqual(SI.parseSpendDate('05/13/2026'), '2026-05-13', 'second part > 12 -> mm/dd');
  assert.strictEqual(SI.parseSpendDate('13/05/2026'), '2026-05-13', 'first part > 12 -> dd/mm');
  assert.strictEqual(SI.parseSpendDate('2026-12-05'), '2026-12-05', 'ISO passes through');
  assert.strictEqual(SI.parseSpendDate('05-12-2026'), '2026-12-05', 'dash separator ok');
  assert.strictEqual(SI.parseSpendDate('2026/12/05'), '2026-12-05', 'ISO with slashes ok');
  assert.strictEqual(SI.parseSpendDate(45658), '2025-01-01', 'Excel serial 45658 = 2025-01-01');
  assert.strictEqual(SI.parseSpendDate('31/02/2026'), '', 'impossible date rejected');
  assert.strictEqual(SI.parseSpendDate('32/01/2026'), '', 'day 32 rejected');
  assert.strictEqual(SI.parseSpendDate('not a date'), '', 'garbage rejected');
  assert.strictEqual(SI.parseSpendDate(''), '', 'empty rejected');
  assert.strictEqual(SI.parseSpendDate('5/12/2026'), '2026-12-05', 'single-digit day ok');

  // 2. CSV পার্স — হেডার case-insensitive, অতিরিক্ত কলাম, কোট করা ফিল্ড।
  const csv = 'DATE,Campaign Name,SPEND ($),Impressions,Reach\n'
    + '05/12/2026,Rahim Shop,12.50,100,50\n'
    + '"06/12/2026","Karim, Store",8.25,200,80\n'
    + '2026-12-07,No Such Page,5,10,5\n';
  const parsed = SI.parseSpendCsv(csv);
  assert.deepStrictEqual(parsed.errors, [], 'valid CSV has no errors');
  assert.strictEqual(parsed.rows.length, 3, 'three data rows');
  assert.strictEqual(parsed.rows[0].date, '2026-12-05');
  assert.strictEqual(parsed.rows[0].page, 'Rahim Shop');
  assert.strictEqual(parsed.rows[0].amount, 12.5);
  assert.strictEqual(parsed.rows[1].page, 'Karim, Store', 'quoted comma inside a field');
  assert.strictEqual(parsed.rows[1].date, '2026-12-06', 'dd/mm in row 2');
  assert.strictEqual(parsed.rows[2].date, '2026-12-07', 'ISO row');
  assert.strictEqual(SI.parseSpendCsv('').errors[0], 'empty', 'empty file flagged');
  assert.strictEqual(SI.parseSpendCsv('Foo,Bar\n1,2\n').errors[0], 'missingColumns', 'unknown headers flagged');
  const bad = SI.parseSpendCsv('Date,Page,Spend\n32/13/2026,Rahim Shop,5\n05/12/2026,,5\n05/12/2026,Rahim Shop,abc\n');
  assert.strictEqual(bad.rows[0].error, 'invalidDate');
  assert.strictEqual(bad.rows[1].error, 'missingPage');
  assert.strictEqual(bad.rows[2].error, 'invalidAmount');

  // 3. ম্যাচিং — Page নামে, case/whitespace সহনশীল।
  let db = freshDb();
  const rahim = mkCustomer(db, 'Rahim Uddin', 'Rahim Shop');
  const karim = mkCustomer(db, 'Karim Mia', 'Karim Store');
  mkTx(db, rahim);
  mkTx(db, karim, { status: 'Completed' }); // Running নয় — noRunningTx হবে
  const rows = [
    { line: 2, date: '2026-12-05', page: '  rahim SHOP ', amount: 12.5, rawDate: '05/12/2026', error: '' },
    { line: 3, date: '2026-12-06', page: 'Karim Store', amount: 8.25, rawDate: '06/12/2026', error: '' },
    { line: 4, date: '2026-12-07', page: 'Ghost Page', amount: 5, rawDate: '07/12/2026', error: '' },
    { line: 5, date: '2026-12-05', page: 'Rahim Shop', amount: 12.5, rawDate: '05/12/2026', error: '' }
  ];
  const preview = SI.previewSpendImport(db, rows);
  assert.strictEqual(preview.matched.length, 1, 'only the Rahim row matches');
  assert.strictEqual(preview.matched[0].customer.id, rahim.id);
  assert.strictEqual(preview.matched[0].tx.customerId, rahim.id, 'spend lands on the customer tx');
  assert.strictEqual(preview.skipped.length, 3, 'three rows flagged, never silently guessed');
  const reasons = {};
  preview.skipped.forEach(function (x) { reasons[x.row.line] = x.reason; });
  assert.strictEqual(reasons[3], 'noRunningTx', 'Karim has no Running tx');
  assert.strictEqual(reasons[4], 'noCustomer', 'unknown Page flagged');
  assert.strictEqual(reasons[5], 'duplicate', 'same date+page+amount twice in one file');

  // 4. Apply — tx.used + spendLog একমত; দ্বিতীয়বার ০।
  const before = db.tx.find(function (x) { return x.customerId === rahim.id; }).used;
  const res1 = SI.applySpendImport(db, preview);
  assert.strictEqual(res1.imported, 1);
  assert.strictEqual(res1.totalUsd, 12.5);
  const tx = db.tx.find(function (x) { return x.customerId === rahim.id; });
  assert.strictEqual(tx.used, before + 12.5, 'tx.used grows by the imported spend');
  assert.strictEqual(tx.spendLog.length, 1, 'dated event stored');
  assert.deepStrictEqual(tx.spendLog[0], { date: '2026-12-05', amount: 12.5, source: 'csv' });
  assert.strictEqual(C.customerSummary(db, rahim).used, before + 12.5, 'totals agree with the log');
  const preview2 = SI.previewSpendImport(db, rows);
  assert.strictEqual(preview2.matched.length, 0, 're-import matches nothing');
  assert.strictEqual(preview2.skipped.filter(function (x) { return x.reason === 'duplicate'; }).length, 2, 'both Rahim rows are duplicates now');
  const res2 = SI.applySpendImport(db, preview2);
  assert.strictEqual(res2.imported, 0, 'second import adds 0 entries');

  // 5. Report হুক — spendLog থেকে dated events + days-left।
  const events = Report.datedSpendEvents(db, rahim.id);
  assert.deepStrictEqual(events, [{ date: '2026-12-05', amount: 12.5 }], 'hook returns the log in {date, amount} shape');
  // আরও এক দিনের খরচ যোগ করে days-left যাচাই: অবশিষ্ট $82.50, মোট $17.50 / ২ দিন = গড় $8.75/দিন → 9.4 দিন।
  const tx2 = db.tx.find(function (x) { return x.customerId === rahim.id; });
  tx2.spendLog.push({ date: '2026-12-07', amount: 5, source: 'csv' });
  tx2.used = 17.5;
  const s = C.customerSummary(db, rahim);
  assert.strictEqual(s.remaining, 82.5);
  assert.strictEqual(Report.daysLeftFor(db, rahim, s), 9.4, 'remaining $82.50 / avg $8.75/day over 2 days = 9.4 days');
  const dbNoLog = freshDb();
  const cNoLog = mkCustomer(dbNoLog, 'NoLog');
  mkTx(dbNoLog, cNoLog, { used: 10 });
  assert.deepStrictEqual(Report.datedSpendEvents(dbNoLog, cNoLog.id), [], 'no log -> no events');
  assert.strictEqual(Report.daysLeftFor(dbNoLog, cNoLog, C.customerSummary(dbNoLog, cNoLog)), null, 'no dated spend -> days-left is null, never a guess');

  // 6. Outbox — ইমপোর্ট করা tx সিঙ্কের outbox-এ ওঠে।
  const dbSync = freshDb();
  const cSync = mkCustomer(dbSync, 'Sync Cust', 'Sync Page');
  const txSync = mkTx(dbSync, cSync);
  const pv = SI.previewSpendImport(dbSync, [{ line: 2, date: '2026-12-05', page: 'Sync Page', amount: 3, rawDate: '05/12/2026', error: '' }]);
  const applied = SI.applySpendImport(dbSync, pv);
  assert.strictEqual(applied.imported, 1);
  applied.txIds.forEach(function (id) { Sync.markChanged(dbSync, 'tx', id); });
  const pending = Sync.pendingChanges(dbSync);
  assert.strictEqual(pending.changes.length, 1, 'the touched tx is queued for sync');
  assert.strictEqual(pending.changes[0].type, 'tx');
  assert.strictEqual(pending.changes[0].record.spendLog.length, 1, 'the queued record carries the dated spend log');

  // 7. applyDatedSpend (v2.3.1 — H1 ডুয়াল মোড): নির্ধারিত পরিচয়
  // {date, source} — একই দিনের খরচ দুইবার লেখা হলেও দুইবার যোগ হয় না।
  const dbD = freshDb();
  const cD = mkCustomer(dbD, 'Dated', 'Dated Page');
  const txD2 = mkTx(dbD, cD, { used: 10 }); // হাতে যোগ করা $10 — অক্ষত থাকতে হবে
  let ap = SI.applyDatedSpend(txD2, '2026-12-05', 5, 'mcp');
  assert.deepStrictEqual(ap, { applied: true, duplicate: false, delta: 5, used: 15 }, 'first write adds the amount');
  assert.deepStrictEqual(txD2.spendLog, [{ date: '2026-12-05', amount: 5, source: 'mcp' }], 'dated entry recorded');
  ap = SI.applyDatedSpend(txD2, '2026-12-05', 5, 'mcp');
  assert.deepStrictEqual(ap, { applied: false, duplicate: true, delta: 0, used: 15 }, 'same date+source+amount again -> no-op duplicate');
  assert.strictEqual(txD2.spendLog.length, 1, 'no second entry on duplicate');
  ap = SI.applyDatedSpend(txD2, '2026-12-05', 7, 'mcp');
  assert.deepStrictEqual(ap, { applied: true, duplicate: false, delta: 2, used: 17 }, 'restated amount updates by delta only, not the full amount again');
  assert.deepStrictEqual(txD2.spendLog, [{ date: '2026-12-05', amount: 7, source: 'mcp' }], 'entry amount replaced by the restated value');
  ap = SI.applyDatedSpend(txD2, '2026-12-05', 7, 'csv');
  assert.strictEqual(ap.applied, true, 'a different source on the same date is a separate entry');
  assert.strictEqual(txD2.used, 24, 'csv entry adds its own amount on top');
  ap = SI.applyDatedSpend(txD2, '2026-12-06', 3, 'mcp');
  assert.strictEqual(ap.applied, true, 'a different date is a separate entry');
  assert.strictEqual(txD2.used, 27);
  ap = SI.applyDatedSpend(txD2, '2026-12-06', 1, 'mcp');
  assert.deepStrictEqual(ap, { applied: true, duplicate: false, delta: -2, used: 25 }, 'restated DOWN also works by negative delta');
  assert.strictEqual(SI.applyDatedSpend(txD2, 'bad-date', 5, 'mcp').applied, false, 'invalid date rejected');
  assert.strictEqual(SI.applyDatedSpend(txD2, '2026-12-07', 0, 'mcp').applied, false, 'zero amount rejected');
  assert.strictEqual(SI.applyDatedSpend(txD2, '2026-12-07', -3, 'mcp').applied, false, 'negative amount rejected');
  assert.strictEqual(txD2.used, 25, 'rejected writes change nothing');

  console.log('spend-import tests passed (CSV parse + match + preview + dedup + report hook + outbox)');
})();
