const assert = require('assert'); const C = require('../src/core.js');
const k = C.calcTx({ paid: 10000, rate: 136.5, marginPct: 23, used: 7.9 });
assert.strictEqual(Math.round(k.marginCost), 2300);
assert.ok(Math.abs(k.dollars - 56.41025641) < 1e-6);
assert.ok(Math.abs(k.remaining - 48.51025641) < 1e-6);
assert.strictEqual(C.calcTx({ paid: 1000, rate: 100, marginPct: 20, used: 50 }).status, 'Due');
assert.strictEqual(C.waNumber('+880 1354-841537'), '8801354841537');
assert.strictEqual(C.waNumber('01915802202'), '8801915802202');
assert.strictEqual(C.waNumber('1915802202'), '8801915802202');
assert.ok(Math.abs(C.customerRate({ baseRate: 136.5, marginPct: 23 }) - 177.2727) < 1e-3);

/* v2.3.0 Phase 1 (Q2) — ডলার কেনার লগের ভারিত গড় রেট।
   সব সংখ্যা হাতে হিসাব করা (কোনো ফাংশনের আউটপুট দিয়ে নয়)। */
function approx(a, b, msg) { assert.ok(Math.abs(a - b) < 1e-9, (msg || '') + ' expected ' + b + ', got ' + a); }

// $100 @136.5 + $50 @138.0 → (100×136.5 + 50×138) / 150 = 20550 / 150 = 137.0
{
  const db = C.defaultDb();
  assert.deepStrictEqual(db.dollarPurchases, [], 'new db starts with an empty purchase log');
  db.dollarPurchases.push(
    { id: 'p1', date: '2026-12-01', usd: 100, rate: 136.5, bdt: 13650 },
    { id: 'p2', date: '2026-12-02', usd: 50, rate: 138.0, bdt: 6900 }
  );
  approx(C.purchaseAvgRate(db), 137, 'weighted average of two purchases');
  // তৃতীয় কেনা: $150 @140 → (20550 + 21000) / 300 = 41550 / 300 = 138.5
  db.dollarPurchases.push({ id: 'p3', date: '2026-12-03', usd: 150, rate: 140, bdt: 21000 });
  approx(C.purchaseAvgRate(db), 138.5, 'weighted average of three purchases');
}
// লগ খালি → হাতে বসানো baseRate-ই fallback।
{
  const db = C.defaultDb();
  db.settings.baseRate = 136.5;
  approx(C.purchaseAvgRate(db), 136.5, 'empty log falls back to baseRate');
  db.settings.baseRate = 140;
  approx(C.purchaseAvgRate(db), 140, 'empty log follows the hand-set baseRate');
}
// একটাই কেনা → তার নিজের রেটই গড়।
{
  const db = C.defaultDb();
  db.dollarPurchases.push({ id: 'p1', date: '2026-12-01', usd: 80, rate: 140, bdt: 11200 });
  approx(C.purchaseAvgRate(db), 140, 'single purchase averages to its own rate');
}
// fundSummary — নতুন input source সহ, বাকি সূত্র আগের মতোই:
// ফান্ড এন্ট্রি $100 @130 + $100 @150 → loaded 200, cost 28000 (ফান্ডের
// নিজের হিসাব অপরিবর্তিত); ব্যবহৃত $50 → remaining 150; avgRate কিন্তু
// ফান্ডের ভারিত গড় 140 নয় — কেনার লগের 137.0।
{
  const db = C.defaultDb();
  db.fund.push(
    { id: 'f1', date: '2026-12-01', source: 'Bkash', rate: 130, usd: 100, note: '' },
    { id: 'f2', date: '2026-12-02', source: 'Bank', rate: 150, usd: 100, note: '' }
  );
  db.tx.push({ id: 't1', customerId: 'c1', paid: 10000, rate: 136.5, marginPct: 23, used: 50, status: 'Running' });
  db.dollarPurchases.push(
    { id: 'p1', date: '2026-12-01', usd: 100, rate: 136.5, bdt: 13650 },
    { id: 'p2', date: '2026-12-02', usd: 50, rate: 138.0, bdt: 6900 }
  );
  const f = C.fundSummary(db);
  assert.strictEqual(f.loaded, 200, 'loaded comes from fund entries');
  assert.strictEqual(f.cost, 28000, 'cost comes from fund entries (unchanged formula)');
  assert.strictEqual(f.used, 50, 'used comes from tx');
  assert.strictEqual(f.remaining, 150, 'remaining = loaded - used');
  approx(f.avgRate, 137, 'avgRate comes from the purchase log, not the fund entries');
  // লগ খালি থাকলে fundSummary-ও baseRate-এ ফেরে।
  const db2 = C.defaultDb();
  db2.fund.push({ id: 'f1', date: '2026-12-01', source: 'Bkash', rate: 130, usd: 100, note: '' });
  approx(C.fundSummary(db2).avgRate, 136.5, 'fundSummary falls back to baseRate with an empty log');
}
// profitOf-ও নতুন avgRate ব্যবহার করে: estCost = dollars × avgRate।
{
  const db = C.defaultDb();
  db.dollarPurchases.push({ id: 'p1', date: '2026-12-01', usd: 100, rate: 136.5, bdt: 13650 });
  db.dollarPurchases.push({ id: 'p2', date: '2026-12-02', usd: 50, rate: 138.0, bdt: 6900 });
  const txs = [{ paid: 1772.7272727, rate: 177.27272727, marginPct: 23, used: 0 }];
  const p = C.profitOf(db, txs);
  approx(p.avgRate, 137, 'profitOf avgRate follows the purchase log');
  // হাতে: net = 1772.7272727 × 0.77 = 1365; dollars = 1365 / 177.27272727 = 7.7;
  // estCost = 7.7 × 137 = 1054.9
  approx(p.dollars, 7.7, 'profitOf dollars (unchanged calcTx maths)');
  approx(p.estCost, 1054.9, 'estCost = dollars x purchase-log avgRate');
}
// ensure() পুরনো db-তেও (লগ ছাড়া) খালি লগ যোগ করে; লগ থাকলে ছোঁয় না।
{
  const old = C.ensure({ settings: { baseRate: 136.5 }, customers: [], tx: [], fund: [] });
  assert.deepStrictEqual(old.dollarPurchases, [], 'ensure adds an empty log to old dbs');
  const kept = C.ensure({ settings: {}, customers: [], tx: [], fund: [], dollarPurchases: [{ id: 'p1', date: '2026-12-01', usd: 10, rate: 140, bdt: 1400 }] });
  assert.strictEqual(kept.dollarPurchases.length, 1, 'ensure keeps an existing log');
}
// mergeImport replace: পুরনো স্প্রেডশিটে লগ নেই — তবু লগ মুছবে না।
{
  const db = C.defaultDb();
  db.dollarPurchases.push({ id: 'p1', date: '2026-12-01', usd: 100, rate: 136.5, bdt: 13650 });
  const parsed = C.parseLegacy({ dashboard: [], customers: [], tracker: [], fund: [] });
  const out = C.mergeImport(db, parsed, 'replace');
  assert.strictEqual(out.dollarPurchases.length, 1, 'replace import must not wipe the purchase log');
  assert.strictEqual(out.dollarPurchases[0].id, 'p1');
}
console.log('core tests passed');
