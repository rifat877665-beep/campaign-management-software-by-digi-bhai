'use strict';
/* Campaign Management Software by Digi Bhai — সিঙ্ক ইন্টারভাল + $৫
   সতর্কতা টেস্ট (v2.3.1 — H1)
   শুধু pure লজিক (src/report.js + src/core.js) — কোনো DOM, কোনো
   Firebase, কোনো আসল অ্যাকাউন্ট নয়।
   Covers: ইন্টারভাল প্রিসেট/ডিফল্ট (১/২/৪/৬/১২, ডিফল্ট ২; অবৈধ → ২),
   টাইমারের পুনঃহিসাব (ডাটা বদলালে ব্যালেন্স সারি বদলায় — একই
   balanceRows, নতুন ডাটায় নতুন ফল), $৫ সতর্কতা (প্রথমবার নিচে
   নামলে ফায়ার, একই দিনে দ্বিতীয়বার নয়, পরের দিন আবার, সেরে
   উঠে আবার নামলে আবার, $৫.০০ ঠিক সীমায় নয়, Due আলাদা)। */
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
function mkCustomer(db, name) {
  const c = { id: C.uid(), code: C.nextCustId(db), name, page: name + ' Page', phone: '01700000001' };
  db.customers.push(c);
  return c;
}
/* margin 0% (Settings ডিফল্ট 0% — v2.5.7-এ tx marginPct 0 হলে ডিফল্ট ধরা হয়), rate 100 → paid ৳10000 = প্রাপ্ত $100 ঠিকঠাক। */
function mkTx(db, c, used) {
  const tx = {
    id: C.uid(), date: '2026-12-01', customerId: c.id, page: c.page,
    paid: 10000, marginPct: 0, rate: 100,
    used: used == null ? 0 : used, status: 'Running', note: ''
  };
  db.tx.push(tx);
  return tx;
}

(function () {
  // 1. ইন্টারভাল প্রিসেট ও ডিফল্ট।
  assert.deepStrictEqual(Report.SYNC_INTERVAL_PRESETS, [1, 2, 4, 6, 12]);
  assert.strictEqual(Report.DEFAULT_SYNC_INTERVAL_HOURS, 2);
  [1, 2, 4, 6, 12].forEach(function (h) { assert.strictEqual(Report.parseSyncIntervalHours(h), h, 'preset ' + h); });
  assert.strictEqual(Report.parseSyncIntervalHours('4'), 4, 'string preset parses');
  [3, 5, 8, 24, 0, -2, 'x', null, undefined, '', NaN].forEach(function (v) {
    assert.strictEqual(Report.parseSyncIntervalHours(v), 2, 'invalid interval ' + JSON.stringify(v) + ' -> default 2');
  });
  assert.strictEqual(Report.intervalMs(2), 2 * 60 * 60 * 1000, '2h in ms');
  assert.strictEqual(Report.intervalMs(3), 2 * 60 * 60 * 1000, 'invalid hours fall back to 2h in ms');

  // 2. সেটিংস থেকে ইন্টারভাল: না থাকলে ডিফল্ট ২, থাকলে সেটাই।
  let db = freshDb();
  assert.strictEqual(Report.syncIntervalHours(db), 2, 'no setting -> default 2');
  db.settings.syncIntervalHours = 6;
  assert.strictEqual(Report.syncIntervalHours(db), 6, 'setting 6 wins');
  db.settings.syncIntervalHours = 3;
  assert.strictEqual(Report.syncIntervalHours(db), 2, 'invalid setting -> default 2');
  assert.strictEqual(Report.syncIntervalHours(null), 2, 'no db -> default 2');

  // 3. টাইমারের পুনঃহিসাব: একই pure ফাংশন, ডাটা বদলালে ফল বদলায়।
  db = freshDb();
  const a = mkCustomer(db, 'Recompute');
  const txA = mkTx(db, a, 90); // অবশিষ্ট $10
  let rows = Report.balanceRows(db, C);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].remaining, 10);
  assert.strictEqual(rows[0].low, false, '$10 is not low');
  txA.used = 96; // অবশিষ্ট $4 — PC-Muse-র চক্রে খরচ এসেছে ধরা যাক
  rows = Report.balanceRows(db, C);
  assert.strictEqual(rows[0].remaining, 4);
  assert.strictEqual(rows[0].low, true, '$4 is low after the new spend');
  assert.strictEqual(Report.morningItems(db, C, '2026-12-05').length, 1, 'morning summary refreshes from the same recompute');

  // 4. $৫ সতর্কতা — প্রথমবার, দিনে একবার, পরের দিন আবার।
  db = freshDb();
  const low = mkCustomer(db, 'Low499'); mkTx(db, low, 95.01); // অবশিষ্ট $4.99
  const edge = mkCustomer(db, 'Edge500'); mkTx(db, edge, 95); // অবশিষ্ট $5.00 ঠিক — সতর্কতা নয়
  const due = mkCustomer(db, 'DueCust'); mkTx(db, due, 101); // অবশিষ্ট -$1 — Due, এই সতর্কতার বাইরে
  const fine = mkCustomer(db, 'Fine'); mkTx(db, fine, 50); // অবশিষ্ট $50
  let r = Report.lowBalanceAlerts(db, C, {}, '2026-12-05');
  assert.deepStrictEqual(r.newlyLow.map(function (x) { return x.c.name; }), ['Low499'], 'only the first-crossing low client fires');
  assert.deepStrictEqual(r.alerted, { [low.id]: '2026-12-05' }, 'alerted map records the day');
  // একই দিনে আবার চেক — কিছু নয় (চক্র যতবারই চলুক)।
  r = Report.lowBalanceAlerts(db, C, r.alerted, '2026-12-05');
  assert.deepStrictEqual(r.newlyLow, [], 'same day -> no repeat alert');
  assert.deepStrictEqual(r.alerted, { [low.id]: '2026-12-05' }, 'map unchanged on a quiet check');
  // পরের দিন এখনো নিচে — দিনে একবার করে আবার ফায়ার।
  r = Report.lowBalanceAlerts(db, C, r.alerted, '2026-12-06');
  assert.deepStrictEqual(r.newlyLow.map(function (x) { return x.c.name; }), ['Low499'], 'next day while still low -> fires once again');
  // অবৈধ তারিখে কিছু নয়, ম্যাপ অক্ষত।
  r = Report.lowBalanceAlerts(db, C, r.alerted, 'not-a-date');
  assert.deepStrictEqual(r.newlyLow, [], 'invalid today -> no alerts');
  // আগের ম্যাপ বদলানো হয় না (pure — নতুন ম্যাপ ফেরে)।
  const prev = { [low.id]: '2026-12-05' };
  r = Report.lowBalanceAlerts(db, C, prev, '2026-12-06');
  assert.deepStrictEqual(prev, { [low.id]: '2026-12-05' }, 'input map is not mutated');

  // 5. সেরে উঠে আবার নামলে আবার সতর্কতা।
  db = freshDb();
  const rec = mkCustomer(db, 'Recovered');
  const txR = mkTx(db, rec, 96); // $4 — নিচে
  r = Report.lowBalanceAlerts(db, C, {}, '2026-12-05');
  assert.strictEqual(r.newlyLow.length, 1, 'first drop fires');
  txR.used = 50; // $50 — সেরে উঠেছে (ফান্ড এসেছে / লেনদেন বদলেছে)
  r = Report.lowBalanceAlerts(db, C, r.alerted, '2026-12-06');
  assert.deepStrictEqual(r.newlyLow, [], 'recovered -> no alert next day');
  txR.used = 97; // $3 — আবার নিচে
  r = Report.lowBalanceAlerts(db, C, r.alerted, '2026-12-07');
  assert.strictEqual(r.newlyLow.length, 1, 'drops below again -> fires again');

  console.log('interval tests passed (presets/default + recompute + $5 first-crossing/once-per-day)');
})();
