'use strict';
/* Campaign Management Software by Digi Bhai — পেমেন্টের রসিদ + "Campaign
   started" টেমপ্লেট টেস্ট (v2.3.0 Phase 3 — Q1 + W1)
   শুধু pure লজিক (src/receipt.js + src/core.js + src/bridge-commands.js) —
   কোনো DOM, কোনো Firebase, কোনো আসল অ্যাকাউন্ট নয়।
   Covers: রসিদের প্রতিটি সংখ্যা আসল tx/fund রেকর্ডের সমান (প্রদত্ত ৳,
   ডলার, রেট, ব্যবহৃত, অবশিষ্ট); গড় কেনার রেট Phase 1-এর
   purchaseAvgRate-এর সমান; শেয়ার টেক্সটে গ্রাহকের সংখ্যাই থাকে;
   started টেমপ্লেটের {date} {time} ক্যাম্পেইনের রেকর্ড থেকে আসে;
   Bridge allow-list-এ ৭টি টেমপ্লেটই আছে (v2.4.4: MCP তুলে দেওয়া হয়েছে)। */
const assert = require('assert');
const C = require('../src/core.js');
const Receipt = require('../src/receipt.js');
const Bridge = require('../src/bridge-commands.js');

function freshDb() {
  const db = C.ensure(C.defaultDb());
  db.settings.lowBalanceUsd = 5;
  return db;
}

(function () {
  // 1. রসিদের সংখ্যা = আসল tx/fund রেকর্ড (কখনো বানানো নয়)।
  const db = freshDb();
  db.dollarPurchases = [
    { id: 'p1', date: '2026-12-01', usd: 100, rate: 130, bdt: 13000 },
    { id: 'p2', date: '2026-12-02', usd: 100, rate: 140, bdt: 14000 }
  ]; // ভারিত গড়: (100×130 + 100×140) / 200 = 135
  const c = { id: C.uid(), code: 'CUST-001', name: 'Rahim Uddin', page: 'Rahim Shop', phone: '01711111111' };
  db.customers.push(c);
  const tx = {
    id: C.uid(), date: '2026-12-05', customerId: c.id, page: 'Rahim Shop',
    paid: 25000, marginPct: 20, rate: 150, used: 40, status: 'Running', note: ''
  };
  db.tx.push(tx);
  const k = C.calcTx(tx); // net 20000, dollars 133.333..., remaining 93.333...
  const r = Receipt.buildReceipt(db, tx, C);
  assert.ok(r, 'receipt builds from a real tx');
  assert.strictEqual(r.customerName, 'Rahim Uddin');
  assert.strictEqual(r.page, 'Rahim Shop');
  assert.strictEqual(r.dateLabel, '05/12/2026', 'receipt date in dd/mm/yyyy');
  assert.strictEqual(r.paid, k.paid, 'paid equals calcTx');
  assert.strictEqual(r.rate, k.rate, 'rate is the tx rate actually charged');
  assert.strictEqual(r.dollars, k.dollars, 'dollars equal calcTx');
  assert.strictEqual(r.used, k.used, 'used equals calcTx');
  assert.strictEqual(r.txRemaining, k.remaining, 'tx remaining equals calcTx');
  assert.strictEqual(r.remaining, C.customerSummary(db, c).remaining, 'remaining is the customer balance after this payment');
  assert.strictEqual(r.avgPurchaseRate, 135, 'avg purchase rate is the Phase 1 weighted average (130+140)/2');
  assert.strictEqual(r.avgPurchaseRate, C.purchaseAvgRate(db), 'same source Phase 1 built');

  // 2. শেয়ার টেক্সট — গ্রাহকের সংখ্যা, ফান্ডের গড় রেট এখানে নয়।
  const text = Receipt.receiptShareText(r);
  assert.ok(text.includes('Rahim Uddin'), 'share text names the customer');
  assert.ok(text.includes('05/12/2026'), 'share text has the payment date');
  assert.ok(text.includes('৳25,000'), 'share text has the paid amount');
  assert.ok(text.includes('$133.33'), 'share text has the dollars received');
  assert.ok(text.includes('$93.33'), 'share text has the remaining balance');
  assert.ok(!text.includes('135'), 'share text does NOT leak the internal avg purchase rate');
  assert.strictEqual(Receipt.buildReceipt(db, null, C), null, 'no tx -> no receipt');
  assert.strictEqual(Receipt.receiptShareText(null), '', 'no receipt -> empty text');

  // 3. W1 — started টেমপ্লেট: হুবহু স্ট্রিং + {date} {time} রেন্ডার।
  const EXPECTED = "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইনটি চালু হয়েছে — {date} {time}। আশা করি আপনার ক্যাম্পেইনটি খুব ভালো রেজাল্ট করবে। শুভকামনা রইলো! ধন্যবাদ।";
  assert.strictEqual(C.DEFAULT_TEMPLATES.started, EXPECTED, 'started template text is exact');
  assert.deepStrictEqual(Object.keys(C.DEFAULT_TEMPLATES).sort(),
    ['complete', 'due', 'lowbalance', 'paused', 'payment', 'started', 'update'],
    '7 templates in DEFAULT_TEMPLATES');
  const db2 = freshDb();
  const c2 = { id: C.uid(), code: 'CUST-001', name: 'Karim Mia', page: 'Karim Store', phone: '01822222222' };
  db2.customers.push(c2);
  const tx2 = {
    id: C.uid(), date: '2026-12-05', customerId: c2.id, page: 'Karim Store',
    paid: 10000, marginPct: 0, rate: 100, used: 0, status: 'Running', note: '',
    createdAt: '2026-12-05T09:15:00.000Z'
  };
  db2.tx.push(tx2);
  const msg = C.messageFor(db2, c2, 'started', tx2);
  assert.ok(msg.includes('05/12/2026'), 'started message renders the campaign date dd/mm/yyyy: ' + msg);
  assert.ok(!msg.includes('{date}') && !msg.includes('{time}'), 'no placeholder left unrendered: ' + msg);
  const dt = C.campaignDateTime(db2, c2, tx2);
  assert.strictEqual(dt.date, '05/12/2026');
  assert.ok(/^\d{2}:\d{2}$/.test(dt.time), 'time renders as HH:MM: ' + dt.time);
  // tx না দিলে সর্বশেষ লেনদেন থেকেই তারিখ আসে।
  const msg2 = C.messageFor(db2, c2, 'started');
  assert.ok(msg2.includes('05/12/2026'), 'without a tx, the latest tx supplies the date');
  // অন্য টেমপ্লেটেও {date} {time} ব্যবহার করা যায় (ম্যাপ সাধারণ)।
  const db3 = freshDb();
  db3.settings.templates.update = 'Hi {name} — {date} {time}.';
  const c3 = { id: C.uid(), code: 'CUST-001', name: 'A', page: 'P', phone: '0171' };
  db3.customers.push(c3);
  const msg3 = C.messageFor(db3, c3, 'update');
  assert.ok(!msg3.includes('{date}') && !msg3.includes('{time}'), 'date/time placeholders render in any template');
  // waLink-এ started kind চলে।
  const link = C.waLink(db2, c2, 'started', tx2);
  assert.ok(link.indexOf('https://wa.me/8801822222222?text=') === 0, 'wa link for started template');
  assert.ok(decodeURIComponent(link).includes('05/12/2026'), 'wa link text carries the date');

  // 3b. ensure() — পুরনো ব্যবহারকারীর সেভ করা টেমপ্লেটেও started আসে।
  const oldDb = C.ensure(C.defaultDb());
  delete oldDb.settings.templates.started;
  const merged = C.ensure(oldDb);
  assert.strictEqual(merged.settings.templates.started, EXPECTED, 'existing users get the started template automatically');

  // 4. Bridge allow-list — ৭টি টেমপ্লেটই (v2.4.4: MCP তুলে দেওয়া হয়েছে)।
  assert.deepStrictEqual(Bridge.TEMPLATE_KEYS,
    ['update', 'due', 'paused', 'lowbalance', 'complete', 'payment', 'started'],
    'bridge update_setting allow-list covers all 7 templates');
  // সাতটি টেমপ্লেট একসঙ্গে যাচাইয়ে পাস করে (started-সহ)।
  const all7 = Bridge.validateSettingsUpdate({ templates: { update: 'a', due: 'b', paused: 'c', lowbalance: 'd', complete: 'e', payment: 'f', started: 'g' } });
  assert.ok(all7 && all7.templates && all7.templates.started === 'g', 'all 7 templates validate together');

  console.log('receipt tests passed (receipt values + started template + bridge allow-list)');
})();
