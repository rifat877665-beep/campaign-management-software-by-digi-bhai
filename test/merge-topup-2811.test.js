'use strict';
/* v2.8.12 — safe merge of a mistaken top-up + owner manual access.
   Owner edit/delete/correct is never hard-blocked by financial
   history: confirmed + reason, append-only correction/reversal
   records, audit old/new, preserved history, retired CAMP numbers.
   Sahin-shaped fixture: source paid 1960 used 0, target paid
   2386.32 used 9.32, Agro-like third campaign untouched. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/core.js');
const M = require('../src/campaign-model.js');
const B = require('../src/bridge-commands.js');
const SI = require('../src/spend-import.js');
const Sync = require('../src/sync.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.strictEqual(a, b, m + ` (${a} !== ${b})`); n++; };
const near = (a, b, m) => { assert.ok(Math.abs(a - b) <= 0.005, m + ` (${a} vs ${b})`); n++; };
const deps = () => ({
  Core: C, SpendImport: SI, CampaignModel: M,
  resolveSpendCustomer: (d, a) => B.resolveSpendCustomerByPage(d, a, { SpendImport: SI }),
  nowISO: '2026-12-13T00:00:00.000Z'
});
let seq = 0;
const exec = (db, kind, args, id) => B.executeCommand(db, { id: id || ('m2811-' + (++seq)), kind, args, requestedBy: 'mumax' }, deps());
function throwsCode(fn, code, msg) {
  let e = null;
  try { fn(); } catch (err) { e = err; }
  assert.ok(e && e.code === code, (msg || '') + ' expected ' + code + ', got ' + (e && (e.code + ': ' + e.message)));
  n++; return e;
}
function fixture() {
  const d = C.ensure(C.defaultDb());
  d.settings.marginPct = 23; d.settings.baseRate = 140;
  d.customers.push({ id: 'c1', code: 'CUST-005', name: 'Sahin', page: 'Hotel Page', phone: '01', carriedForward: [] });
  const mk = (id, num, page, name) => {
    const t = {
      id, customerId: 'c1', date: '2026-12-10', page, campaignName: name,
      paid: 0, rate: 140, marginPct: 23, used: 0, status: 'Running', lifecycleStatus: 'Running',
      campaignNumber: num, campaignNumberStatus: 'assigned',
      metaBindingStatus: 'unbound', metaCampaignId: '', note: '',
      alarm: { enabled: true, fireAt: 9999999999999 }
    };
    d.tx.push(t); return t;
  };
  const hotel = mk('hotel', 16, 'Hotel Page', 'Hotel');
  const agro = mk('agro', 17, 'Agro Page', 'Agro');
  const mistake = mk('mistake', 18, 'Hotel Page', 'Hotel top-up');
  M.recordDepositLot(d, { tx: hotel, paidBdt: 2386.32, marginPct: 23, rate: 140, date: '2026-12-10', idempotencyKey: 'fx-hotel-lot' });
  M.recordExpense(d, { tx: hotel, amountUsd: 9.32, date: '2026-12-11', idempotencyKey: 'fx-hotel-used' });
  M.recordDepositLot(d, { tx: agro, paidBdt: 1000, marginPct: 23, rate: 140, date: '2026-12-10', idempotencyKey: 'fx-agro-lot' });
  M.recordExpense(d, { tx: agro, amountUsd: 1, date: '2026-12-11', idempotencyKey: 'fx-agro-used' });
  M.recordDepositLot(d, { tx: mistake, paidBdt: 1960, marginPct: 23, rate: 140, date: '2026-12-12', idempotencyKey: 'fx-mistake-lot' });
  d.fund.push({ id: 'fund1', date: '2026-12-01', source: 'Bkash', rate: 140, usd: 100, note: '' });
  return d;
}
const find = (d, id) => d.tx.find(x => x.id === id);

/* ---------- merge: exact Sahin-shaped fixture ---------- */
{
  const d = fixture();
  eq(find(d, 'mistake').paid, 1960, 'source paid 1960');
  eq(find(d, 'mistake').used, 0, 'source used 0');
  eq(find(d, 'hotel').paid, 2386.32, 'target paid 2386.32');
  eq(find(d, 'hotel').used, 9.32, 'target used 9.32');
  const agroBefore = JSON.stringify((({ paid, rate, marginPct, used, status, lifecycleStatus, campaignNumber }) => ({ paid, rate, marginPct, used, status, lifecycleStatus, campaignNumber }))(find(d, 'agro')));
  const agroLotsBefore = JSON.stringify(d.deposits.filter(x => x.campaignId === 'agro'));
  const totalsBefore = M.customerTotals(d, 'c1');
  const fundBefore = C.fundSummary(d);
  const profitBefore = C.profitSummary(d).total;
  const r = M.mergeMistakenTopup(d, {
    sourceCampaignId: 'mistake', targetCampaignId: 'hotel',
    confirmed: true, reason: 'top-up added to a new campaign by mistake',
    actor: { type: 'user' }, idempotencyKey: 'merge-fx', now: '2026-12-13T00:00:00.000Z'
  });
  ok(r.ok, 'merge ok: ' + (r.error || ''));
  eq(r.movedPaid, 1960, 'moved paid');
  near(r.movedDollars, 10.78, 'moved dollars 1960*0.77/140');
  const src = find(d, 'mistake'), tgt = find(d, 'hotel');
  eq(tgt.paid, 4346.32, 'target paid 4346.32');
  eq(tgt.used, 9.32, 'target used unchanged');
  eq(src.paid, 0, 'source paid 0');
  near(C.calcTx(src, d.settings).dollars, 0, 'source dollars 0');
  eq(src.status, 'Completed', 'source Completed');
  eq(src.lifecycleStatus, 'Archived', 'source Archived');
  eq(src.alarm.enabled, false, 'source alarm off');
  ok(src.note.includes('Merged into CAMP-0016'), 'source note merged into target CAMP');
  eq(src.mergedIntoCampaignId, 'hotel', 'source mergedInto id');
  const totalsAfter = M.customerTotals(d, 'c1');
  near(totalsAfter.paid, totalsBefore.paid, 'customer total paid unchanged');
  near(totalsAfter.remaining, totalsBefore.remaining, 'customer total remaining unchanged');
  near(totalsAfter.dollars, totalsBefore.dollars, 'customer total dollars unchanged');
  near(totalsAfter.used, totalsBefore.used, 'customer total used unchanged');
  near(C.fundSummary(d).remaining, fundBefore.remaining, 'fund remaining unchanged');
  near(C.fundSummary(d).used, fundBefore.used, 'fund used unchanged');
  near(C.profitSummary(d).total, profitBefore, 'profit unchanged');
  eq(JSON.stringify((({ paid, rate, marginPct, used, status, lifecycleStatus, campaignNumber }) => ({ paid, rate, marginPct, used, status, lifecycleStatus, campaignNumber }))(find(d, 'agro'))), agroBefore, 'Agro-like third campaign untouched');
  eq(JSON.stringify(d.deposits.filter(x => x.campaignId === 'agro')), agroLotsBefore, 'Agro lots untouched');
  /* Append-only shape: transfer-out + negative refund lot on source,
     topup lot with provenance on target, audit on both. */
  ok(d.expenseAllocations.some(a => a.campaignId === 'mistake' && a.kind === 'transfer-out' && Math.abs(a.basisPaidBdt - 1960) < 0.005), 'source transfer-out full basis');
  ok(d.deposits.some(x => x.campaignId === 'mistake' && x.kind === 'refund' && Math.abs(x.paidBdt + 1960) <= 0.005), 'source negative refund lot');
  const moved = d.deposits.find(x => x.campaignId === 'hotel' && x.sourceCampaignId === 'mistake');
  ok(moved && moved.kind === 'topup' && moved.paidBdt === 1960 && moved.marginPct === 23 && moved.rate === 140 && moved.date === '2026-12-12' && moved.sourceLotId, 'target topup lot same paid/margin/rate/date + provenance');
  ok(moved.note.includes('mistaken top-up'), 'target lot note carries reason');
  ok(d.auditEvents.some(a => a.action === 'campaign.merge-topup-out' && a.campaignId === 'mistake' && a.reason), 'audit source');
  ok(d.auditEvents.some(a => a.action === 'campaign.merge-topup-in' && a.campaignId === 'hotel' && a.reason), 'audit target');
  ok(M.validateCampaignInvariants(d, tgt).ok, 'target invariants');
  ok(M.validateCampaignInvariants(d, src).ok, 'source invariants');
  /* Idempotent retry: duplicate, no double money. */
  const depositsBefore = d.deposits.length;
  const dup = M.mergeMistakenTopup(d, {
    sourceCampaignId: 'mistake', targetCampaignId: 'hotel',
    confirmed: true, reason: 'top-up added to a new campaign by mistake', idempotencyKey: 'merge-fx'
  });
  ok(dup.ok && dup.duplicate, 'idempotent retry duplicate');
  eq(find(d, 'hotel').paid, 4346.32, 'no double merge');
  eq(d.deposits.length, depositsBefore, 'no new lots on retry');
}

/* ---------- merge guards ---------- */
{
  const d = fixture();
  eq(M.mergeMistakenTopup(d, { sourceCampaignId: 'mistake', targetCampaignId: 'hotel', reason: 'x' }).error, 'confirmation-required', 'unconfirmed rejected');
  eq(M.mergeMistakenTopup(d, { sourceCampaignId: 'mistake', targetCampaignId: 'hotel', confirmed: true }).error, 'reason-required', 'no reason rejected');
  eq(M.mergeMistakenTopup(d, { sourceCampaignId: 'hotel', targetCampaignId: 'hotel', confirmed: true, reason: 'x' }).error, 'same-campaign', 'same campaign rejected');
  eq(M.mergeMistakenTopup(d, { sourceCampaignId: 'hotel', targetCampaignId: 'agro', confirmed: true, reason: 'x' }).error, 'source-used', 'used source rejected');
  eq(find(d, 'hotel').paid, 2386.32, 'guards changed nothing');
}
{
  const d = fixture();
  const src = find(d, 'mistake');
  src.metaBindingStatus = 'active'; src.metaCampaignId = '120001';
  eq(M.mergeMistakenTopup(d, { sourceCampaignId: 'mistake', targetCampaignId: 'hotel', confirmed: true, reason: 'x' }).error, 'source-bound', 'bound source rejected');
}
{
  const d = fixture();
  d.customers.push({ id: 'c2', code: 'CUST-006', name: 'Other', page: 'Other', phone: '', carriedForward: [] });
  find(d, 'mistake').customerId = 'c2';
  eq(M.mergeMistakenTopup(d, { sourceCampaignId: 'mistake', targetCampaignId: 'hotel', confirmed: true, reason: 'x' }).error, 'different-customer', 'different customer rejected');
}
{
  const d = fixture();
  find(d, 'hotel').status = 'Completed'; find(d, 'hotel').lifecycleStatus = 'Completed';
  eq(M.mergeMistakenTopup(d, { sourceCampaignId: 'mistake', targetCampaignId: 'hotel', confirmed: true, reason: 'x' }).error, 'target-not-running', 'completed target rejected');
}

/* ---------- bridge merge command ---------- */
{
  const d = fixture();
  ok(B.COMMAND_KINDS.includes('merge_mistaken_topup'), 'bridge kind registered');
  eq(B.parseCommandFile(JSON.stringify({ id: 'mm1', kind: 'merge_mistaken_topup', args: { sourceCampaignId: 'mistake', targetCampaignId: 'hotel', reason: 'x' } })).error, 'confirm-required', 'bridge unconfirmed rejected at parse');
  const out = exec(d, 'merge_mistaken_topup', { sourceCampaignId: 'mistake', targetCampaignId: 'hotel', confirmed: true, reason: 'wrong campaign' }, 'merge-cmd-fx');
  eq(out.result.target.paid, 4346.32, 'bridge merge target paid');
  eq(out.result.source.paid, 0, 'bridge merge source paid 0');
  eq(out.result.source.lifecycleStatus, 'Archived', 'bridge merge source archived');
  ok(out.changed && out.outbox.length > 0, 'bridge merge changed + outbox for sync');
  const replay = exec(d, 'merge_mistaken_topup', { sourceCampaignId: 'mistake', targetCampaignId: 'hotel', confirmed: true, reason: 'wrong campaign' }, 'merge-cmd-fx');
  ok(replay.result.duplicate, 'bridge replay duplicate');
  eq(find(d, 'hotel').paid, 4346.32, 'bridge replay no double');
}

/* ---------- owner correction: paid -> 0 and money edits ---------- */
{
  const d = fixture();
  throwsCode(() => exec(d, 'update_transaction', { id: 'hotel', paid: 0 }), 'confirm-required', 'unconfirmed money edit blocked');
  throwsCode(() => exec(d, 'update_transaction', { id: 'hotel', paid: 0, confirmed: true }), 'confirm-required', 'reasonless money edit blocked');
  eq(find(d, 'hotel').paid, 2386.32, 'blocked edit changed nothing');
  const out = exec(d, 'update_transaction', { id: 'hotel', paid: 0, confirmed: true, reason: 'owner: deposit was never received' });
  eq(out.result.paid, 0, 'paid edited to 0');
  eq(out.result.used, 9.32, 'used preserved');
  near(out.result.remainingUsd, -9.32, 'remaining is Due after paid 0');
  ok(out.result.correctionLotId, 'correction lot recorded');
  const hotel = find(d, 'hotel');
  ok(M.validateCampaignInvariants(d, hotel).ok, 'invariants after paid 0');
  ok(d.deposits.some(x => x.campaignId === 'hotel' && x.status === 'superseded'), 'old lot superseded, preserved');
  ok(d.auditEvents.some(a => a.action === 'campaign.money-correction' && a.campaignId === 'hotel' && a.oldValue.paid === 2386.32 && a.newValue.paid === 0 && a.reason), 'audit old/new + reason');
  /* Edit back up with new rate/margin/used in one correction. */
  const out2 = exec(d, 'update_transaction', { id: 'hotel', paid: 14000, rate: 140, marginPct: 20, used: 50, confirmed: true, reason: 'owner restores correct figures' });
  eq(out2.result.paid, 14000, 'paid restored');
  near(out2.result.dollars, 80, 'dollars 14000*0.8/140');
  eq(out2.result.used, 50, 'used corrected');
  near(out2.result.remainingUsd, 30, 'remaining after correction');
  ok(M.validateCampaignInvariants(d, find(d, 'hotel')).ok, 'invariants after restore');
  ok(d.expenseEvents.some(e => e.campaignId === 'hotel' && e.kind === 'correction'), 'expense correction event append-only');
  const bal = M.lotBalances(d, 'hotel');
  near(bal.netRemaining, 30, 'allocation remaining matches');
  near(bal.dueBalance, 0, 'due cleared by correction');
}

/* ---------- owner delete campaign / customer ---------- */
{
  const d = fixture();
  throwsCode(() => exec(d, 'delete_transaction', { id: 'agro', confirm: true }), 'confirm-required', 'delete without reason blocked');
  ok(find(d, 'agro'), 'blocked delete changed nothing');
  const out = exec(d, 'delete_transaction', { id: 'agro', confirmed: true, reason: 'owner: duplicate campaign' });
  eq(out.result.deleted.campaignNumber, 'CAMP-0017', 'deleted CAMP reported');
  ok(!find(d, 'agro'), 'campaign removed from active list');
  assert.deepStrictEqual(out.tombstones, [{ type: 'tx', id: 'agro' }]); n++;
  ok(d.settings.retiredCampaignNumbers.includes('CAMP-0017'), 'CAMP number retired');
  ok(d.deposits.some(x => x.campaignId === 'agro'), 'lots preserved after delete');
  ok(d.expenseEvents.some(x => x.campaignId === 'agro'), 'expense events preserved after delete');
  ok(d.auditEvents.some(a => a.action === 'campaign.delete' && a.campaignId === 'agro' && a.reason), 'delete audit with reason');
  throwsCode(() => exec(d, 'delete_customer', { customer: 'c1', confirm: true }), 'confirm-required', 'customer delete without reason blocked');
  const out2 = exec(d, 'delete_customer', { customer: 'c1', confirmed: true, reason: 'owner: remove customer' });
  eq(d.customers.length, 0, 'customer removed');
  eq(d.tx.length, 0, 'all campaigns removed');
  ok(out2.tombstones.some(t => t.type === 'customers') && out2.tombstones.filter(t => t.type === 'tx').length === 2, 'customer + campaign tombstones');
  ok(d.settings.retiredCustomerCodes.includes('CUST-005'), 'customer code retired');
  ok(d.deposits.length > 0 && d.auditEvents.some(a => a.action === 'customer.delete'), 'history + audit preserved after customer delete');
}

/* ---------- sync: tombstones + retired numbers survive merge ---------- */
{
  const d = fixture();
  exec(d, 'delete_transaction', { id: 'agro', confirmed: true, reason: 'owner delete' });
  Sync.markDeleted(d, 'tx', 'agro');
  const remote = fixture();
  const merged = Sync.mergeDb(remote, d);
  ok(!merged.tx.some(x => x.id === 'agro'), 'sync tombstone deletes on other device');
  ok((merged.settings.retiredCampaignNumbers || []).includes('CAMP-0017'), 'retired CAMP union-merged in sync');
  ok(merged.deposits.some(x => x.campaignId === 'agro'), 'append-only lots survive sync delete');
}

/* ---------- UI: no hard blocks, confirm+reason paths present ---------- */
{
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  ok(!app.includes('moneyLocked'), 'UI money fields not locked');
  ok(!app.includes('p2.blockedHistory'), 'UI delete not hard-blocked by history');
  ok(!app.includes('p2.blockedOverwrite'), 'UI money edit not hard-blocked');
  ok(app.includes('correctionConfirm') && app.includes('correctionReason'), 'UI correction confirm+reason fields');
  ok(app.includes('Model.correctCampaignMoney'), 'UI uses append-only correction');
  ok(app.includes('ownerDeleteTx') && app.includes('ownerDeleteCustomer'), 'UI owner delete paths');
  ok(app.includes('Model.deleteCampaign') && app.includes('Model.deleteCustomer'), 'UI delete via model with audit');
  ok(app.includes('deleteReason') && app.includes('deleteConfirm'), 'UI delete confirm+reason');
}

/* ---------- edge regressions (independent re-verification) ---------- */
{
  /* Merge after paid->0 correction + fresh top-up: the active zero
     correction lot must not block the merge. */
  const d = fixture();
  let r = M.correctCampaignMoney(d, { campaignId: 'mistake', paid: 0, used: 0, confirmed: true, reason: 'zero', idempotencyKey: 'edge-zero' });
  ok(r.ok, 'edge correct source to 0');
  M.recordDepositLot(d, { tx: find(d, 'mistake'), kind: 'topup', paidBdt: 1960, marginPct: 23, rate: 140, date: '2026-12-12', idempotencyKey: 'edge-topup' });
  eq(find(d, 'mistake').paid, 1960, 'edge topup after zero correction');
  const before = M.customerTotals(d, 'c1');
  r = M.mergeMistakenTopup(d, { sourceCampaignId: 'mistake', targetCampaignId: 'hotel', confirmed: true, reason: 'merge', idempotencyKey: 'edge-merge-zero' });
  ok(r.ok, 'edge merge with zero correction lot: ' + (r.error || ''));
  near(M.customerTotals(d, 'c1').paid, before.paid, 'edge zero-lot merge totals unchanged');
  ok(M.validateCampaignInvariants(d, find(d, 'hotel')).ok, 'edge zero-lot merge invariants');
}
{
  /* Partially refunded source: only the remaining basis moves. */
  const d = fixture();
  const lot = d.deposits.find(x => x.campaignId === 'mistake' && x.status === 'active');
  const rf = M.refundDeposit(d, { tx: find(d, 'mistake'), depositLotId: lot.id, amountUsd: 5, confirmed: true, reason: 'partial', idempotencyKey: 'edge-refund' });
  ok(rf.ok, 'edge partial refund');
  const before = M.customerTotals(d, 'c1');
  const r = M.mergeMistakenTopup(d, { sourceCampaignId: 'mistake', targetCampaignId: 'hotel', confirmed: true, reason: 'merge rest', idempotencyKey: 'edge-merge-refund' });
  ok(r.ok, 'edge merge partially refunded source: ' + (r.error || ''));
  near(M.customerTotals(d, 'c1').paid, before.paid, 'edge partial-refund merge paid unchanged');
  near(M.customerTotals(d, 'c1').remaining, before.remaining, 'edge partial-refund merge remaining unchanged');
  eq(find(d, 'mistake').paid, 0, 'edge partial-refund source zero');
  ok(M.validateCampaignInvariants(d, find(d, 'hotel')).ok, 'edge partial-refund merge invariants');
}
{
  /* Legacy carriedIn-only source merges its dollars exactly. */
  const d = fixture();
  find(d, 'mistake').paid = 0; find(d, 'mistake').carriedIn = 10;
  d.deposits = d.deposits.filter(x => x.campaignId !== 'mistake');
  const before = M.customerTotals(d, 'c1');
  const r = M.mergeMistakenTopup(d, { sourceCampaignId: 'mistake', targetCampaignId: 'hotel', confirmed: true, reason: 'merge carried', idempotencyKey: 'edge-merge-carried' });
  ok(r.ok, 'edge merge carriedIn source: ' + (r.error || ''));
  near(M.customerTotals(d, 'c1').dollars, before.dollars, 'edge carriedIn merge dollars unchanged');
  near(C.calcTx(find(d, 'mistake'), d.settings).dollars, 0, 'edge carriedIn source dollars zero (no resurrection)');
  ok(M.validateCampaignInvariants(d, find(d, 'hotel')).ok, 'edge carriedIn merge invariants');
}
{
  /* carriedIn correction: no paid stated -> dollars preserved;
     explicit paid 0 -> dollars cleared, field cannot resurrect. */
  const d = fixture();
  const agro = find(d, 'agro');
  agro.paid = 0; agro.carriedIn = 25; agro.used = 5;
  d.deposits = d.deposits.filter(x => x.campaignId !== 'agro');
  d.expenseEvents = d.expenseEvents.filter(x => x.campaignId !== 'agro');
  d.expenseAllocations = d.expenseAllocations.filter(x => x.campaignId !== 'agro');
  let r = M.correctCampaignMoney(d, { campaignId: 'agro', used: 5, confirmed: true, reason: 'touch used only', idempotencyKey: 'edge-carried-keep' });
  ok(r.ok, 'edge carriedIn correction no paid: ' + (r.error || ''));
  near(C.calcTx(find(d, 'agro'), d.settings).dollars, 25, 'edge carriedIn dollars preserved');
  r = M.correctCampaignMoney(d, { campaignId: 'agro', paid: 0, used: 5, confirmed: true, reason: 'explicit zero', idempotencyKey: 'edge-carried-zero' });
  ok(r.ok, 'edge carriedIn explicit zero: ' + (r.error || ''));
  near(C.calcTx(find(d, 'agro'), d.settings).dollars, 0, 'edge explicit zero clears carriedIn dollars');
  ok(M.validateCampaignInvariants(d, find(d, 'agro')).ok, 'edge carriedIn correction invariants');
}
{
  /* Customer reassignment: correction lot carries the new customer. */
  const d = fixture();
  d.customers.push({ id: 'c2', code: 'CUST-009', name: 'Other', page: 'Other Page', phone: '02', carriedForward: [] });
  const r = M.correctCampaignMoney(d, { campaignId: 'agro', customerId: 'c2', confirmed: true, reason: 'wrong customer', idempotencyKey: 'edge-reassign' });
  ok(r.ok, 'edge reassign: ' + (r.error || ''));
  ok(d.deposits.filter(x => x.campaignId === 'agro' && x.status === 'active').every(x => x.customerId === 'c2'), 'edge active lot customer updated');
  eq(M.customerTotals(d, 'c2').paid, 1000, 'edge totals moved to new customer');
}

console.log(`merge-topup-2811 tests passed (${n} checks)`);
