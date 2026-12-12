'use strict';
/* Campaign Management Software by Digi Bhai — দৈনিক ব্যালেন্স রিপোর্ট +
   সকালের সারাংশ টেস্ট (v2.3.0 Phase 2 — H1 + Q4)
   শুধু pure লজিক (src/report.js + src/core.js) — কোনো DOM, কোনো
   Firebase, কোনো আসল অ্যাকাউন্ট নয়।
   Covers: remaining = fund − spend; $৫ সীমার বাউন্ডারি ($৪.৯৯ ফ্ল্যাগ,
   $৫.০০ নয়); days-left শুধু আসল তারিখ-সহ খরচ থাকলে, নইলে null;
   রিপোর্টে প্রত্যেক কাস্টমার; সকালের সারাংশের র‍্যাঙ্কিং (Due > কম
   ব্যালেন্স > pacing > stalled); শেয়ার টেক্সট; দৈনিক ট্রিগারের সময়। */
const assert = require('assert');
const C = require('../src/core.js');
const Report = require('../src/report.js');

function freshDb() {
  const db = C.ensure(C.defaultDb());
  db.settings.lowBalanceUsd = 5;
  /* v2.5.7 (items 3+4) — লেনদেনের marginPct 0 হলে Settings-এর
     ডিফল্ট মার্জিন (২৩%) ধরা হয়; এই ফিক্সচার মার্জিন ছাড়া
     $১০০-এর পরিষ্কার হিসাব চায়, তাই ডিফল্টটাই 0% করা হলো। */
  db.settings.marginPct = 0;
  return db;
}
function mkCustomer(db, name, phone) {
  const c = { id: C.uid(), code: C.nextCustId(db), name, page: name + ' Page', phone: phone == null ? '01700000001' : phone };
  db.customers.push(c);
  return c;
}
/* margin 0% (Settings ডিফল্ট 0% — v2.5.7-এ tx marginPct 0 হলে ডিফল্ট ধরা হয়), rate 100 → paid ৳10000 = প্রাপ্ত $100 ঠিকঠাক (float-নিরাপদ)। */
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
  // 1. H1 — remaining = fund − spend; $৫ বাউন্ডারি।
  let db = freshDb();
  const a = mkCustomer(db, 'Low499'); mkTx(db, a, { used: 95.01 }); // অবশিষ্ট $4.99
  const b = mkCustomer(db, 'Edge500'); mkTx(db, b, { used: 95 });   // অবশিষ্ট $5.00 ঠিক
  const c = mkCustomer(db, 'Low400'); mkTx(db, c, { used: 96 });    // অবশিষ্ট $4.00
  const d = mkCustomer(db, 'DueCust'); mkTx(db, d, { used: 110 });  // অবশিষ্ট -$10
  const e = mkCustomer(db, 'NoTx');                                  // কোনো লেনদেন নেই
  const f = mkCustomer(db, 'OkCust'); mkTx(db, f, { used: 50 });    // অবশিষ্ট $50
  const rows = Report.balanceRows(db, C);
  assert.strictEqual(rows.length, 6, 'report must list EVERY client, including one with no tx');
  const byName = {};
  rows.forEach(r => { byName[r.c.name] = r; });
  assert.strictEqual(byName.Low499.remaining.toFixed(2), '4.99');
  assert.strictEqual(byName.Low499.low, true, '$4.99 must flag low');
  assert.strictEqual(byName.Edge500.remaining, 5);
  assert.strictEqual(byName.Edge500.low, false, '$5.00 exactly must NOT flag low');
  assert.strictEqual(byName.Low400.low, true);
  assert.strictEqual(byName.DueCust.due, true, 'negative remaining is Due');
  assert.strictEqual(byName.DueCust.low, false, 'Due is not also low');
  assert.strictEqual(byName.NoTx.received, 0);
  assert.strictEqual(byName.NoTx.remaining, 0);
  assert.strictEqual(byName.NoTx.low, false, 'a customer with no tx is not low balance');
  assert.strictEqual(byName.NoTx.due, false);
  assert.strictEqual(byName.OkCust.low, false);
  // সারি: অবশিষ্ট কম থেকে বেশি (সবচেয়ে জরুরি আগে)।
  assert.deepStrictEqual(rows.map(r => r.c.name), ['DueCust', 'NoTx', 'Low400', 'Low499', 'Edge500', 'OkCust']);
  // WhatsApp টেমপ্লেটের kind: Due → due, কম → lowbalance, বাকি → update।
  // v2.8.6: customer rows never pre-decide — generic, type after campaign pick
  assert.strictEqual(Report.waKindForRow(byName.DueCust), '');
  assert.strictEqual(Report.waKindForRow(byName.Low499), '');
  assert.strictEqual(Report.waKindForRow(byName.OkCust), '');
  // কনফিগার করা সীমা মানা হয়: সীমা $১০ হলে $৮-ও কম।
  db.settings.lowBalanceUsd = 10;
  const rows10 = Report.balanceRows(db, C);
  assert.strictEqual(rows10.find(r => r.c.name === 'OkCust').low, false, '$50 is not low even at $10 limit');
  assert.strictEqual(rows10.find(r => r.c.name === 'Edge500').low, true, '$5.00 is low when the limit is $10');

  // 2. days-left — শুধু আসল তারিখ-সহ খরচ থাকলে।
  const ev = [{ date: '2026-11-01', amount: 10 }, { date: '2026-11-11', amount: 10 }];
  assert.strictEqual(Report.daysLeftFromEvents(10, ev), 5.5, '$20 over 11 inclusive days; $10 left = 5.5 days');
  assert.strictEqual(Report.daysLeftFromEvents(10, []), null, 'no dated spend history -> null, never an invented number');
  assert.strictEqual(Report.daysLeftFromEvents(10, [{ date: '2026-11-01', amount: 10 }]), null, 'one distinct date is not enough');
  assert.strictEqual(Report.daysLeftFromEvents(10, [{ date: '2026-11-01', amount: 10 }, { date: '2026-11-01', amount: 5 }]), null, 'same-day events only -> null');
  assert.strictEqual(Report.daysLeftFromEvents(10, [{ date: '2026-11-01', amount: 0 }, { date: '2026-11-11', amount: 0 }]), null, 'zero spend -> null');
  assert.strictEqual(Report.daysLeftFromEvents(0, ev), null, 'nothing left -> null');
  assert.strictEqual(Report.daysLeftFromEvents(-5, ev), null, 'Due -> null');
  // অ্যাপের আসল ডাটায় তারিখ-সহ খরচের লগ নেই — +Spend শুধু tx.used
  // বাড়ায় — তাই daysLeft সবসময় null ("—"), লেনদেন থাকলেও।
  assert.strictEqual(Report.daysLeftFor(db, a, C.customerSummary(db, a)), null);
  assert.deepStrictEqual(Report.datedSpendEvents(db, a.id), [], 'no dated spend log exists in the app');

  // 3. Q4 — সকালের সারাংশের র‍্যাঙ্কিং।
  db = freshDb();
  const dueBig = mkCustomer(db, 'DueBig'); mkTx(db, dueBig, { used: 130 }); // বকেয়া $30
  const dueSmall = mkCustomer(db, 'DueSmall'); mkTx(db, dueSmall, { used: 110 }); // বকেয়া $10
  const lowC = mkCustomer(db, 'LowCust'); mkTx(db, lowC, { used: 97 }); // অবশিষ্ট $3
  const paceC = mkCustomer(db, 'PaceCust'); mkTx(db, paceC, { used: 95 }); // ৯৫% খরচ, অবশিষ্ট $5.00 — pacing
  const stallC = mkCustomer(db, 'StallCust'); mkTx(db, stallC, { used: 0, date: '2026-11-20' }); // ১৫ দিন খরচ $০
  const freshC = mkCustomer(db, 'FreshCust'); mkTx(db, freshC, { used: 0, date: '2026-12-04' }); // মাত্র ১ দিন — stalled নয়
  const settledC = mkCustomer(db, 'SettledCust'); mkTx(db, settledC, { used: 100, status: 'Completed' }); // অবশিষ্ট $0, Settled
  const noTxC = mkCustomer(db, 'NoTxCust');
  const items = Report.morningItems(db, C, '2026-12-05');
  assert.deepStrictEqual(
    items.map(i => i.c.name + ':' + i.kind),
    ['DueBig:due', 'DueSmall:due', 'LowCust:low', 'PaceCust:pacing', 'StallCust:stalled'],
    'Due (bigger $ first) > low > pacing > stalled; fresh/settled/no-tx customers stay out');
  assert.strictEqual(items.filter(i => i.c.name === 'DueBig').length, 1, 'one item per customer even with several reasons');
  assert.strictEqual(Report.waKindForItem(items[0]), '');
  assert.strictEqual(Report.waKindForItem(items[2]), '');
  assert.ok(!items.some(i => i.c.name === 'FreshCust'), 'a 1-day-old zero-spend tx is not stalled');
  assert.ok(!items.some(i => i.c.name === 'SettledCust'), 'Settled is not low balance');
  assert.ok(!items.some(i => i.c.name === 'NoTxCust'), 'no tx means nothing to warn about');

  // 4. শেয়ার টেক্সট (বাংলা)।
  const repText = Report.reportShareText(db, Report.balanceRows(db, C), '2026-12-05');
  for (const n of ['DueBig', 'DueSmall', 'LowCust', 'PaceCust', 'StallCust', 'FreshCust', 'SettledCust', 'NoTxCust']) {
    assert.ok(repText.includes(n), 'report text must list every client: ' + n);
  }
  assert.ok(repText.includes('বকেয়া'), 'report text flags Due');
  assert.ok(repText.includes('মোট বকেয়া: $40.00'), 'report text totals the Due amount');
  const mornText = Report.morningShareText(db, items, '2026-12-05');
  assert.ok(mornText.includes('সকালের সারাংশ — 2026-12-05'));
  assert.ok(mornText.includes('DueBig — CAMP-pending — বকেয়া $30.00'), mornText); /* v2.8.6 Q campaign grain */
  assert.ok(mornText.includes('LowCust — CAMP-pending — কম ব্যালেন্স $3.00'), mornText);
  assert.ok(mornText.includes('আদায় করতে হবে: DueBig CAMP-pending $30.00, DueSmall CAMP-pending $10.00 (মোট $40.00)'), 'collect-from section lists Due clients');
  assert.ok(Report.morningShareText(db, [], '2026-12-05').includes('নজর দেওয়ার কিছু নেই'), 'empty morning summary says so');

  // 5. রিপোর্টের সময়: ডিফল্ট 12:00, ভুল মান → ডিফল্ট, পরের ট্রিগার।
  assert.strictEqual(Report.reportTime(freshDb()), '12:00', 'default report time is 12:00');
  assert.strictEqual(Report.parseReportTime('09:30'), '09:30');
  assert.strictEqual(Report.parseReportTime('25:00'), '12:00', 'invalid time falls back to 12:00');
  assert.strictEqual(Report.parseReportTime(''), '12:00');
  const db930 = freshDb(); db930.settings.reportTime = '09:30';
  assert.strictEqual(Report.reportTime(db930), '09:30');
  assert.strictEqual(Report.msUntilReportTime(new Date(2026, 11, 5, 11, 0, 0), '12:00'), 3600000, '11:00 -> 12:00 is 1 hour');
  assert.strictEqual(Report.msUntilReportTime(new Date(2026, 11, 5, 13, 0, 0), '12:00'), 23 * 3600000, 'after 12:00 the next trigger is tomorrow');
  assert.strictEqual(Report.msUntilReportTime(new Date(2026, 11, 5, 12, 0, 0), '12:00'), 24 * 3600000, 'exactly at 12:00 the next trigger is tomorrow');

  console.log('report tests passed (H1 balance report + Q4 morning summary)');
})();
