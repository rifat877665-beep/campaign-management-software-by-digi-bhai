'use strict';
/* Phase 2 lots/FIFO/carry/D1-D7 acceptance (test-plan F/D groups). */
const assert = require('assert');
const C = require('../src/core.js');
const M = require('../src/campaign-model.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.strictEqual(a, b, m + ` (${a} !== ${b})`); n++; };
const near = (a, b, m) => { assert.ok(Math.abs(a - b) < 0.005, m + ` (${a} vs ${b})`); n++; };
function db() { const d = C.defaultDb(); d.settings.baseRate = 140; d.settings.marginPct = 23; return C.ensure(d); }
function cust(d, id, code) { const c = { id, code: code || '', name: id, page: 'Page ' + id, phone: '01', heldCarry: [], carriedForward: [] }; d.customers.push(c); return c; }
function tx(d, id, customerId, extra) { const t = Object.assign({ id, customerId, date: '2026-12-01', page: 'Page ' + customerId, paid: 0, rate: 140, marginPct: 20, used: 0, status: 'Running', note: '' }, extra || {}); d.tx.push(t); return t; }

/* Example A + B: FIFO, Due, top-up settles Due */
{
  const d = db(), c = cust(d, 'c1', 'CUST-001'), t = tx(d, 't1', 'c1', { campaignNumber: 1 });
  ok(M.recordDepositLot(d, { tx: t, paidBdt: 14000, marginPct: 20, rate: 140, date: '2026-12-01', idempotencyKey: 'a1' }).ok, 'lot1');
  ok(M.recordDepositLot(d, { tx: t, paidBdt: 15000, marginPct: 20, rate: 150, date: '2026-12-02', idempotencyKey: 'a2' }).ok, 'lot2');
  eq(t.paid, 29000, 'A paid'); near(C.calcTx(t, d.settings).dollars, 160, 'A dollars');
  ok(M.recordExpense(d, { tx: t, amountUsd: 100, date: '2026-12-03', idempotencyKey: 'e1' }).ok, 'expense100');
  let bal = M.lotBalances(d, 't1');
  near(bal.lots[0].remaining, 0, 'FIFO lot1 consumed'); near(bal.lots[1].remaining, 60, 'FIFO lot2 remaining');
  near(C.calcTx(t, d.settings).remaining, 60, 'A remaining');
  ok(M.recordExpense(d, { tx: t, amountUsd: 70, date: '2026-12-04', idempotencyKey: 'e2' }).ok, 'expense70');
  near(C.calcTx(t, d.settings).remaining, -10, 'B due'); eq(C.calcTx(t, d.settings).status, 'Due', 'B status due');
  ok(M.recordDepositLot(d, { tx: t, kind: 'topup', paidBdt: 8000, marginPct: 20, rate: 160, date: '2026-12-05', idempotencyKey: 'a3' }).ok, 'lot3');
  bal = M.lotBalances(d, 't1');
  near(bal.dueBalance, 0, 'due settled'); near(bal.lots[2].remaining, 30, 'lot3 remaining after due');
  eq(t.paid, 37000, 'B paid'); near(C.calcTx(t, d.settings).dollars, 200, 'B dollars');
  near(C.calcTx(t, d.settings).remaining, 30, 'B remaining');
  ok(M.validateCampaignInvariants(d, t).ok, 'invariants B');
  /* idempotency: same key+payload no double lot; different payload throws */
  const before = d.deposits.length;
  const dup = M.recordDepositLot(d, { tx: t, kind: 'topup', paidBdt: 8000, marginPct: 20, rate: 160, date: '2026-12-05', idempotencyKey: 'a3' });
  ok(dup.duplicate && d.deposits.length === before, 'idempotent lot');
  assert.throws(() => M.recordDepositLot(d, { tx: t, kind: 'topup', paidBdt: 9000, marginPct: 20, rate: 160, date: '2026-12-05', idempotencyKey: 'a3' }), /idempotency/); n++;
  /* set-total decrease releases reverse FIFO */
  ok(M.recordExpense(d, { tx: t, totalUsd: 100, date: '2026-12-06', kind: 'set-total', idempotencyKey: 'e3' }).ok, 'set total down');
  near(t.used, 100, 'used after release'); ok(M.validateCampaignInvariants(d, t).ok, 'invariants release');
}
/* Example C + D4 explicit 0% vs legacy fallback */
{
  const d = db(); cust(d, 'c1', 'CUST-001'); const t = tx(d, 't1', 'c1', { campaignNumber: 1 });
  M.recordDepositLot(d, { tx: t, paidBdt: 10000, marginPct: 23, rate: 130, date: '2026-12-01', idempotencyKey: 'c1' });
  M.recordDepositLot(d, { tx: t, paidBdt: 10000, marginPct: 10, rate: 150, date: '2026-12-02', idempotencyKey: 'c2' });
  near(C.calcTx(t, d.settings).dollars, 119.230769, 'C dollars');
  const z = tx(d, 'tz', 'c1', { campaignNumber: 2 });
  M.recordDepositLot(d, { tx: z, paidBdt: 14000, marginPct: 0, marginExplicit: true, rate: 140, date: '2026-12-01', idempotencyKey: 'z1' });
  near(C.calcTx(z, d.settings).dollars, 100, 'D4 explicit zero margin');
  near(C.calcTx({ paid: 14000, rate: 140, marginPct: 0, used: 0, status: 'Running' }, d.settings).marginPct, 23, 'legacy zero falls back');
}
/* D1 carry slices: exact basis, counted once */
{
  const d = db(), c = cust(d, 'c1', 'CUST-001'), src = tx(d, 'src', 'c1', { campaignNumber: 1, page: 'Hotel' });
  M.recordDepositLot(d, { tx: src, paidBdt: 14000, marginPct: 20, rate: 140, date: '2026-12-01', idempotencyKey: 's1' });
  M.recordDepositLot(d, { tx: src, paidBdt: 15000, marginPct: 20, rate: 150, date: '2026-12-02', idempotencyKey: 's2' });
  M.recordExpense(d, { tx: src, amountUsd: 100, date: '2026-12-03', idempotencyKey: 'se' });
  const hold = M.applyCarryForward(d, src, {});
  ok(hold.ok, 'hold'); near(hold.carried, 60, 'held 60');
  const entry = C.heldEntries(c)[0];
  near(entry.slices[0].paidBdt, 11250, 'slice paid basis'); near(entry.slices[0].marginBdt, 2250, 'slice margin');
  const tgt = tx(d, 'tgt', 'c1', { campaignNumber: 2, page: 'Hotel' });
  const use = M.consumeCarryForward(d, c, 'src', tgt, { date: '2026-12-06' });
  ok(use.ok, 'consume'); near(tgt.paid, 11250, 'target paid'); near(C.calcTx(tgt, d.settings).dollars, 60, 'target dollars');
  eq(src.status, 'Completed', 'source completed'); near(src.paid, 17750, 'source paid split'); near(src.used, 100, 'source used');
  const s = C.customerSummary(d, c);
  near(s.paid, 29000, 'customer paid counted once'); near(s.received, 160, 'customer received once');
  ok(M.validateCampaignInvariants(d, src).ok && M.validateCampaignInvariants(d, tgt).ok, 'carry invariants');
  /* cross-business needs confirmation */
  const d2 = db(), c2 = cust(d2, 'c1', 'CUST-005'), a = tx(d2, 'a', 'c1', { campaignNumber: 1, page: 'Hotel' });
  M.recordDepositLot(d2, { tx: a, paidBdt: 14000, marginPct: 20, rate: 140, date: '2026-12-01', idempotencyKey: 'x1' });
  M.applyCarryForward(d2, a, {});
  const b = tx(d2, 'b', 'c1', { campaignNumber: 2, page: 'Agro' });
  eq(M.consumeCarryForward(d2, c2, 'a', b, {}).error, 'cross-business-confirmation-required', 'cross-business blocked');
  ok(M.consumeCarryForward(d2, c2, 'a', b, { crossBusinessConfirmed: true, reason: 'confirmed' }).ok, 'cross-business confirmed');
}
/* corrections: expense reversal, refund unspent, deposit correction preview */
{
  const d = db(); cust(d, 'c1', 'CUST-001'); const t = tx(d, 't1', 'c1', { campaignNumber: 1 });
  const lot = M.recordDepositLot(d, { tx: t, paidBdt: 14000, marginPct: 20, rate: 140, date: '2026-12-01', idempotencyKey: 'r1' }).record;
  const ev = M.recordExpense(d, { tx: t, amountUsd: 30, date: '2026-12-02', idempotencyKey: 're1' }).record;
  ok(M.correctExpense(d, ev.id, 20, { reason: 'fix', idempotencyKey: 'rc1' }).ok, 'correct expense');
  near(t.used, 20, 'corrected used'); ok(d.expenseEvents.some(e => e.kind === 'correction' && e.adjustsEventId === ev.id), 'correction linked, original preserved');
  const prev = M.depositCorrectionPreview(d, lot.id, { paidBdt: 15000, marginPct: 20, rate: 140 });
  ok(prev.ok && prev.old && prev.proposed, 'deposit correction preview');
  const t2 = tx(d, 't2', 'c1', { campaignNumber: 2 });
  const lot2 = M.recordDepositLot(d, { tx: t2, paidBdt: 14000, marginPct: 20, rate: 140, date: '2026-12-01', idempotencyKey: 'r2' }).record;
  ok(M.refundDeposit(d, { tx: t2, depositLotId: lot2.id, amountUsd: 80, reason: 'refund', idempotencyKey: 'rf1' }).ok, 'refund unspent');
  near(C.calcTx(t2, d.settings).dollars, 0, 'refund dollars removed');
}
/* D7 backdated preview + reallocation keeps totals */
{
  const d = db(); cust(d, 'c1', 'CUST-001'); const t = tx(d, 't1', 'c1', { campaignNumber: 1 });
  M.recordDepositLot(d, { tx: t, paidBdt: 15000, marginPct: 20, rate: 150, date: '2026-12-05', idempotencyKey: 'b2' });
  M.recordExpense(d, { tx: t, amountUsd: 50, date: '2026-12-06', idempotencyKey: 'be' });
  const prev = M.backdatedPreview(d, t, { paidBdt: 14000, marginPct: 20, rate: 140, date: '2026-12-01' });
  ok(prev.ok, 'backdated preview');
  M.recordDepositLot(d, { tx: t, paidBdt: 14000, marginPct: 20, rate: 140, date: '2026-12-01', idempotencyKey: 'b1' });
  const before = C.calcTx(t, d.settings).remaining;
  ok(M.reallocateByBusinessDate(d, t, { reason: 'approved', idempotencyKey: 'br' }).ok, 'reallocate');
  near(C.calcTx(t, d.settings).remaining, before, 'reallocation total unchanged');
  ok(M.validateCampaignInvariants(d, t).ok, 'backdated invariants');
}
/* single-deposit identity + opening records + dry-run reconciliation */
{
  const d = db(); cust(d, 'c1', 'CUST-001');
  const t = tx(d, 't1', 'c1', { paid: 14000, rate: 140, marginPct: 20, used: 30, campaignNumber: 1 });
  const before = M.snapshotFigures(d);
  const dry = M.dryRunOpening(d, {});
  ok(dry.ok, 'dry run ok'); eq(dry.report.differences.length, 0, 'dry-run zero differences');
  eq((d.deposits || []).length, 0, 'dry-run does not mutate source');
  const clone = JSON.parse(JSON.stringify(d));
  ok(M.ensureOpeningRecords(clone, clone.tx[0], {}).ok, 'opening records');
  near(C.calcTx(clone.tx[0], clone.settings).remaining, C.calcTx(t, d.settings).remaining, 'opening identity');
  ok(before.global.campaigns === 1, 'snapshot');
}
/* D5 lifecycle separate + eligibility */
{
  const d = db(); cust(d, 'c1', 'CUST-001'); const t = tx(d, 't1', 'c1', { campaignNumber: 1, status: 'Pending' });
  eq(M.lifecycleOf(t), 'Paused', 'pending lifecycle paused');
  ok(M.expenseEligibility(t, 'manual').requiresReason, 'paused manual needs reason');
  ok(!M.expenseEligibility(t, 'automated').ok, 'paused automated blocked');
  eq(M.setLifecycle(d, t, 'Archived', { confirmed: true }).error, 'archive-requires-completed', 'archive blocked');
  t.status = 'Completed'; ok(M.setLifecycle(d, t, 'Archived', { confirmed: true }).ok, 'archive completed');
  ok(!M.expenseEligibility(t, 'manual').ok, 'archived expense blocked');
}
/* D6 three figures: surplus never hides Due */
{
  const d = db(), c = cust(d, 'c1', 'CUST-001');
  tx(d, 'a', 'c1', { paid: 14000, rate: 140, marginPct: 20, used: 10, campaignNumber: 1 });
  tx(d, 'b', 'c1', { paid: 14000, rate: 140, marginPct: 20, used: 90, campaignNumber: 2 });
  c.carriedForward = [{ amount: 5, sourceTxId: 'x', date: '2026-12-01' }];
  const f = C.customerThreeFigures(d, c);
  near(f.remaining, 70, 'D6 remaining'); near(f.overallDue, 10, 'D6 due not netted'); near(f.heldCarryForward, 5, 'D6 held');
  const msg = C.messageFor(d, c, 'due', d.tx[1]);
  ok(msg.includes('CAMP-0002') && msg.includes('10.00'), 'WhatsApp campaign + due');
}
console.log(`phase2 lots tests passed (${n} checks)`);
