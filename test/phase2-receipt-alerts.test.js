'use strict';
/* Phase 2 receipt/invoice/report/alert pure-logic slice (spec §7, §8.4,
   D6, design-decisions 6/15). Demo data only — no live data, no DOM.
   Covers: Due campaign not hidden by another campaign's surplus,
   Completed usedShown with no profit leakage, invoice one line per
   campaign + D6 figures, low threshold $4.99 vs $5.00, campaign
   morning/balance rows, per-campaign days-left, and anti-spam keyed
   campaign+type+date with legacy lowBalanceAlerted read. */
const assert = require('assert');
const C = require('../src/core.js');
const Receipt = require('../src/receipt.js');
const Report = require('../src/report.js');

function freshDb() {
  const db = C.ensure(C.defaultDb());
  db.settings.lowBalanceUsd = 5;
  db.settings.marginPct = 0;
  return db;
}
/* marginExplicit 0% + rate 100: paid ৳10000 = $100 exactly. */
function mkTx(db, c, o) {
  const tx = Object.assign({
    id: C.uid(), date: '2026-12-01', customerId: c.id, page: c.page,
    campaignName: '', campaignNumber: 0, campaignNumberStatus: 'pending-sync',
    paid: 10000, marginPct: 0, marginExplicit: true, rate: 100,
    used: 0, status: 'Running', note: ''
  }, o || {});
  db.tx.push(tx);
  return tx;
}
function mkCustomer(db, name, extra) {
  const c = Object.assign(
    { id: C.uid(), code: 'CUST-001', name, page: name + ' Page', phone: '01700000001' },
    extra || {});
  db.customers.push(c);
  return c;
}

(function () {
  /* 1. Due + surplus + held: primary Due prominent, D6 secondary. */
  const db = freshDb();
  const cust = mkCustomer(db, 'Customer A', {
    carriedForward: [{ amount: 7, sourceTxId: 'old-tx', date: '2026-11-20' }]
  });
  const europe = mkTx(db, cust, {
    date: '2026-12-01', campaignName: 'Europe', campaignNumber: 101,
    campaignNumberStatus: 'assigned', used: 130 // $100 - $130 = -$30 Due
  });
  mkTx(db, cust, {
    date: '2026-12-02', campaignName: 'Hotel', campaignNumber: 102,
    campaignNumberStatus: 'assigned', used: 20 // remaining $80 surplus
  });
  const completed = mkTx(db, cust, {
    date: '2026-12-03', campaignName: 'Old', campaignNumber: 103,
    campaignNumberStatus: 'assigned', paid: 5000, used: 30, status: 'Completed'
  }); // dollars $50, usedShown $50, remaining $0, profit $20 internal

  const r = Receipt.buildReceipt(db, europe, C);
  assert.strictEqual(r.campaignName, 'Europe');
  assert.strictEqual(r.campId, 'CAMP-0101');
  assert.strictEqual(r.campaignNumber, 'CAMP-0101');
  assert.strictEqual(r.campaignLabel, 'Europe (CAMP-0101)');
  assert.strictEqual(r.page, cust.page);
  assert.strictEqual(r.campaignDeposit, 10000);
  assert.strictEqual(r.deposit, 10000);
  assert.strictEqual(r.campaignReceived, 100);
  assert.strictEqual(r.campaignUsed, 130);
  assert.strictEqual(r.usedShown, 130);
  assert.strictEqual(r.campaignRemaining, -30, 'primary campaign remaining is negative');
  assert.strictEqual(r.campaignDue, 30);
  assert.strictEqual(r.isDue, true);
  assert.strictEqual(r.primary.remaining, -30);
  assert.strictEqual(r.primary.due, 30);
  // D6: surplus $80, overall Due $30 separate, held $7 separate.
  assert.deepStrictEqual(r.threeFigures, { remaining: 80, overallDue: 30, heldCarryForward: 7 });
  assert.strictEqual(r.customerRemaining, 80);
  assert.strictEqual(r.overallDue, 30);
  assert.strictEqual(r.heldCarryForward, 7);
  // Legacy fields preserved (netted customer remaining = -30+80+0).
  assert.strictEqual(r.remaining, 50, 'legacy remaining kept for compatibility');
  assert.strictEqual(r.paid, 10000);
  assert.strictEqual(r.dollars, 100);
  assert.strictEqual(r.used, 130);

  const share = Receipt.receiptShareText(r);
  assert.ok(share.includes('Europe (CAMP-0101)'), 'share names campaign + CAMP: ' + share);
  assert.ok(share.includes('ক্যাম্পেইন বকেয়া (Due): $30.00'), 'share shows campaign Due, not hidden by surplus');
  assert.ok(share.includes('সব ক্যাম্পেইন মিলিয়ে অবশিষ্ট ব্যালান্স: $80.00'), 'share shows secondary surplus');
  assert.ok(share.includes('সব ক্যাম্পেইন মিলিয়ে মোট বকেয়া (Due): $30.00'), 'share shows overall Due separately');
  assert.ok(share.includes('Carry Forward-এ রাখা: $7.00'), 'share shows held separately');

  /* 2. Completed: usedShown = full dollars, remaining $0, no profit gap. */
  const rc = Receipt.buildReceipt(db, completed, C);
  assert.strictEqual(rc.campaignUsed, 50, 'Completed used = usedShown = full dollars');
  assert.strictEqual(rc.campaignRemaining, 0);
  assert.strictEqual(rc.campaignDue, 0);
  const shareC = Receipt.receiptShareText(rc);
  assert.ok(shareC.includes('ক্যাম্পেইনে ব্যবহৃত: $50.00'));
  assert.ok(shareC.includes('ক্যাম্পেইন অবশিষ্ট ব্যালান্স: $0.00'));
  assert.ok(!shareC.includes('$30.00') || shareC.includes('মোট বকেয়া'),
    'actual Meta spend $30 of completed campaign is not its used line');
  assert.ok(!/profit|margin|additional/i.test(shareC), 'no profit/margin words in share text');

  /* 2b. Leakage scan with distinctive internal numbers:
     paid ৳13700, margin 23%, rate 137 -> dollars $77 exactly;
     fund avg purchase rate 171. None may appear in share text. */
  const dbL = freshDb();
  dbL.dollarPurchases = [{ id: 'p1', date: '2026-12-01', usd: 10, rate: 171, bdt: 1710 }];
  const custL = mkCustomer(dbL, 'Leak Check');
  const txL = mkTx(dbL, custL, {
    date: '2026-12-05', campaignName: 'Europe', campaignNumber: 201,
    campaignNumberStatus: 'assigned', paid: 13700, marginPct: 23, rate: 137, used: 10
  });
  const rL = Receipt.buildReceipt(dbL, txL, C);
  assert.strictEqual(rL.campaignReceived, 77);
  assert.strictEqual(rL.avgPurchaseRate, 171, 'legacy internal field kept on object');
  const shareL = Receipt.receiptShareText(rL);
  for (const secret of ['137', '171', '23', 'margin', 'profit', 'fund', 'rate', 'মার্জিন', 'লাভ', 'রেট', 'ফান্ড']) {
    assert.ok(!shareL.toLowerCase().includes(secret), 'share text must not leak "' + secret + '": ' + shareL);
  }

  /* 2c. Pending campaign number + Core without customerThreeFigures
     (fallback derivation) + legacy receipt object share text. */
  const dbP = freshDb();
  const custP = mkCustomer(dbP, 'Pending Cust');
  const txP = mkTx(dbP, custP, { campaignName: 'New Camp', used: 10 });
  const cNoThree = Object.assign({}, C);
  delete cNoThree.customerThreeFigures;
  const rP = Receipt.buildReceipt(dbP, txP, cNoThree);
  assert.strictEqual(rP.campId, 'CAMP-pending');
  assert.strictEqual(rP.campaignLabel, 'New Camp (CAMP-pending)');
  assert.deepStrictEqual(rP.threeFigures, { remaining: 90, overallDue: 0, heldCarryForward: 0 },
    'fallback three-figures derivation matches Core');
  const legacyShare = Receipt.receiptShareText({
    customerName: 'Old', page: 'Old Page', dateLabel: '01/12/2026',
    paid: 10000, dollars: 100, used: 40, remaining: 60
  });
  assert.ok(legacyShare.includes('$60.00'), 'legacy receipt object still renders');

  /* 3. Invoice: one line per campaign + totals + D6; number/logo/seal/text kept. */
  db.settings.invoiceText = 'Custom invoice text.';
  db.settings.invoiceLogo = 'logo-x';
  db.settings.invoiceSeal = 'seal-x';
  const inv = Receipt.buildInvoice(db, cust, C);
  assert.ok(/^INV-CUST001-\d{8}-\d{9}$/.test(inv.invoiceNo), 'invoice number preserved: ' + inv.invoiceNo);
  assert.strictEqual(inv.text, 'Custom invoice text.');
  assert.strictEqual(inv.logo, 'logo-x');
  assert.strictEqual(inv.seal, 'seal-x');
  assert.strictEqual(inv.items.length, 3, 'one line per campaign, never merged');
  assert.deepStrictEqual(inv.items.map(i => i.campaignLabel),
    ['Europe (CAMP-0101)', 'Hotel (CAMP-0102)', 'Old (CAMP-0103)']);
  const line0 = inv.items[0];
  assert.strictEqual(line0.dateLabel, '01/12/2026');
  assert.strictEqual(line0.paid, 10000);
  assert.strictEqual(line0.dollars, 100);
  assert.strictEqual(line0.usedShown, 130);
  assert.strictEqual(line0.remaining, -30);
  assert.strictEqual(line0.due, 30);
  assert.strictEqual(line0.isDue, true);
  assert.strictEqual(inv.items[1].remaining, 80);
  assert.strictEqual(inv.items[1].due, 0);
  assert.strictEqual(inv.items[2].usedShown, 50, 'Completed line usedShown = full dollars');
  assert.strictEqual(inv.items[2].remaining, 0);
  assert.strictEqual(inv.totals.count, 3);
  assert.strictEqual(inv.totals.paid, 25000);
  assert.strictEqual(inv.totals.dollars, 250);
  assert.strictEqual(inv.totals.used, 200);
  assert.strictEqual(inv.totals.remaining, 50, 'legacy netted total preserved');
  assert.deepStrictEqual(inv.threeFigures, { remaining: 80, overallDue: 30, heldCarryForward: 7 });
  assert.strictEqual(inv.totals.overallDue, 30, 'overall Due separate in totals');
  assert.strictEqual(inv.totals.customerRemaining, 80);
  assert.strictEqual(inv.totals.heldCarryForward, 7);

  /* 4. Campaign report rows: threshold 4.99/5.00, Due vs surplus,
     excluded states, morning queue, per-campaign days-left. */
  const dbR = freshDb();
  const custR = mkCustomer(dbR, 'Report Cust');
  const lowTx = mkTx(dbR, custR, { campaignName: 'Low', campaignNumber: 301, campaignNumberStatus: 'assigned', used: 95.01 }); // $4.99
  const edgeTx = mkTx(dbR, custR, { campaignName: 'Edge', campaignNumber: 302, campaignNumberStatus: 'assigned', used: 95 }); // $5.00, pacing 95%
  const dueTx = mkTx(dbR, custR, { campaignName: 'DueCamp', campaignNumber: 303, campaignNumberStatus: 'assigned', used: 110 }); // -$10
  mkTx(dbR, custR, { campaignName: 'Surplus', campaignNumber: 304, campaignNumberStatus: 'assigned', used: 20 }); // $80
  mkTx(dbR, custR, { campaignName: 'Done', campaignNumber: 305, campaignNumberStatus: 'assigned', used: 100, status: 'Completed' });
  mkTx(dbR, custR, { campaignName: 'Arch', campaignNumber: 306, campaignNumberStatus: 'assigned', used: 99, lifecycleStatus: 'Archived' });
  mkTx(dbR, custR, { campaignName: 'Held', campaignNumber: 307, campaignNumberStatus: 'assigned', used: 99, status: 'Carry Forward' });
  const stallTx = mkTx(dbR, custR, { campaignName: 'Stall', campaignNumber: 308, campaignNumberStatus: 'assigned', date: '2026-11-20', used: 0 });
  const daysTx = mkTx(dbR, custR, {
    campaignName: 'Days', campaignNumber: 309, campaignNumberStatus: 'assigned', used: 90, // remaining $10
    spendLog: [{ date: '2026-11-01', amount: 10 }, { date: '2026-11-11', amount: 10 }]
  }); // $20 / 10 days = $2/day -> $10 left = 5 days

  const rows = Report.campaignBalanceRows(dbR, C);
  assert.strictEqual(rows.length, 9, 'every campaign listed, history included');
  const byCamp = {};
  rows.forEach(rw => { byCamp[rw.campaignName] = rw; });
  assert.strictEqual(byCamp.Low.remaining.toFixed(2), '4.99');
  assert.strictEqual(byCamp.Low.low, true, '$4.99 flags low at $5 limit');
  assert.strictEqual(byCamp.Edge.remaining, 5);
  assert.strictEqual(byCamp.Edge.low, false, '$5.00 exactly does NOT flag low');
  assert.strictEqual(byCamp.DueCamp.due, true, 'Due campaign flags despite $80 surplus campaign');
  assert.strictEqual(byCamp.DueCamp.dueAmount, 10);
  assert.strictEqual(byCamp.DueCamp.low, false, 'Due is not also low');
  assert.strictEqual(byCamp.Surplus.due, false);
  assert.strictEqual(byCamp.Done.low, false, 'Completed excluded from low');
  assert.strictEqual(byCamp.Arch.low, false, 'Archived excluded from low');
  assert.strictEqual(byCamp.Held.low, false, 'Carry Forward excluded from low');
  assert.strictEqual(byCamp.Days.daysLeft, 5.5, 'days-left inclusive, this campaign spendLog only');
  assert.strictEqual(byCamp.Low.daysLeft, null, 'no spendLog -> null, never invented');
  assert.strictEqual(Report.daysLeftForCampaign(dbR, C, daysTx), 5.5);
  assert.strictEqual(Report.waKindForCampaignRow(byCamp.DueCamp), 'due');
  assert.strictEqual(Report.waKindForCampaignRow(byCamp.Low), 'lowbalance');
  assert.strictEqual(Report.waKindForCampaignRow(byCamp.Surplus), 'update');

  const alertRows = Report.campaignAlertRows(dbR, C);
  assert.deepStrictEqual(alertRows.map(rw => rw.campaignName + ':' + rw.kind),
    ['DueCamp:due', 'Low:low'], 'alert rows are campaign-grain due/low only');

  const morning = Report.campaignMorningItems(dbR, C, '2026-12-05');
  assert.deepStrictEqual(morning.map(i => i.campaignName + ':' + i.kind),
    ['DueCamp:due', 'Low:low', 'Edge:pacing', 'Days:pacing', 'Stall:stalled'],
    'same customer keeps separate due + low campaign items; pacing/stalled after');
  assert.strictEqual(morning[0].campId, 'CAMP-0303');
  assert.strictEqual(Report.waKindForCampaignItem(morning[1]), 'lowbalance');

  const repText = Report.campaignReportShareText(dbR, rows, '2026-12-05');
  assert.ok(repText.includes('DueCamp (CAMP-0303)'), 'report text names campaign + CAMP');
  assert.ok(repText.includes('মোট বকেয়া: $10.00'), 'campaign Due total not netted by surplus');
  const mornText = Report.campaignMorningShareText(dbR, morning, '2026-12-05');
  assert.ok(mornText.includes('DueCamp (CAMP-0303) — বকেয়া $10.00'));
  assert.ok(mornText.includes('Low (CAMP-0301) — কম ব্যালেন্স $4.99'));

  /* 5. Anti-spam: campaign+type+date, legacy read, purity, next day. */
  dbR.settings.alertState = {};
  dbR.settings.lowBalanceAlerted = {};
  const first = Report.campaignAlerts(dbR, C, '2026-12-05');
  assert.deepStrictEqual(first.newly.map(rw => rw.campaignName + ':' + rw.kind),
    ['DueCamp:due', 'Low:low']);
  assert.strictEqual(first.newlyDue.length, 1);
  assert.strictEqual(first.newlyLow.length, 1);
  assert.strictEqual(first.alertState[Report.alertStateKey(dueTx.id, 'due', '2026-12-05')], '2026-12-05');
  assert.strictEqual(first.alertState[Report.alertStateKey(lowTx.id, 'low', '2026-12-05')], '2026-12-05');
  assert.deepStrictEqual(dbR.settings.alertState, {}, 'pure: settings not mutated');

  dbR.settings.alertState = first.alertState; // caller persists
  const second = Report.campaignAlerts(dbR, C, '2026-12-05');
  assert.strictEqual(second.newly.length, 0, 'same campaign/type/date never repeats');
  const nextDay = Report.campaignAlerts(dbR, C, '2026-12-06');
  assert.strictEqual(nextDay.newly.length, 2, 'next-day reminder fires again');
  assert.ok(!Object.keys(nextDay.alertState).some(k => k.endsWith(':2026-12-05')),
    'stale dated keys pruned');

  // Legacy customer-keyed low alert today suppresses low, not Due.
  const dbLegacy = freshDb();
  const custLegacy = mkCustomer(dbLegacy, 'Legacy Cust');
  const legacyLow = mkTx(dbLegacy, custLegacy, { campaignName: 'Low', campaignNumber: 401, campaignNumberStatus: 'assigned', used: 97 });
  mkTx(dbLegacy, custLegacy, { campaignName: 'DueCamp', campaignNumber: 402, campaignNumberStatus: 'assigned', used: 110 });
  dbLegacy.settings.alertState = {};
  dbLegacy.settings.lowBalanceAlerted = { [custLegacy.id]: '2026-12-05' };
  const legacyRes = Report.campaignAlerts(dbLegacy, C, '2026-12-05');
  assert.deepStrictEqual(legacyRes.newly.map(rw => rw.kind), ['due'],
    'legacy lowBalanceAlerted suppresses low only; Due still alerts');
  assert.strictEqual(legacyRes.alertState[Report.alertStateKey(legacyLow.id, 'low', '2026-12-05')], '2026-12-05',
    'campaign state takes over from legacy');
  assert.strictEqual(
    Report.campaignAlertAlreadySent({}, { [custLegacy.id]: '2026-12-05' }, legacyLow.id, custLegacy.id, 'low', '2026-12-05'),
    true);
  assert.strictEqual(
    Report.campaignAlertAlreadySent({}, { [custLegacy.id]: '2026-12-05' }, legacyLow.id, custLegacy.id, 'due', '2026-12-05'),
    false, 'legacy low map never suppresses Due');

  // Invalid date: no alerts, state returned unchanged in shape.
  assert.strictEqual(Report.campaignAlerts(dbR, C, 'not-a-date').newly.length, 0);

  console.log('phase2 receipt/alerts tests passed (D6 receipt/invoice, campaign report/morning, anti-spam)');
})();
