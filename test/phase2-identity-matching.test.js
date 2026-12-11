'use strict';
/* Phase 2 identity, numbering, binding, Meta matching, unmatched, merge. */
const assert = require('assert');
const C = require('../src/core.js');
const M = require('../src/campaign-model.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.strictEqual(a, b, m + ` (${a} !== ${b})`); n++; };
function db() { const d = C.defaultDb(); return C.ensure(d); }
function cust(d, id, code, page) { const c = { id, code: code || '', name: id, page: page || ('Page ' + id), phone: '01', heldCarry: [], carriedForward: [] }; d.customers.push(c); return c; }
function tx(d, id, customerId, extra) { const t = Object.assign({ id, customerId, date: '2026-12-01', page: 'Page ' + customerId, paid: 14000, rate: 140, marginPct: 20, used: 0, status: 'Running', note: '' }, extra || {}); d.tx.push(t); return t; }

/* pending identity + reservation assignment + duplicate guard */
{
  const d = db(); const c = cust(d, 'c1', ''); M.preparePendingCustomer(c);
  eq(M.displayCustomerCode(c), 'CUST-pending', 'pending customer display');
  ok(c.numberReservationRequestId, 'customer request id');
  const t = tx(d, 't1', 'c1'); M.preparePendingCampaign(t);
  eq(M.displayCampaignNumber(t), 'CAMP-pending', 'pending campaign display');
  eq(M.bindMetaCampaign(d, t, { metaCampaignId: '111', metaAdAccountId: '999' }, { confirmed: true, metaCampaignId: '111', campaignId: 't1' }).error, 'pending-campaign-number', 'pending cannot bind');
  ok(M.assignReservedNumber(d, 'customer', 'c1', 3).ok, 'assign customer');
  eq(c.code, 'CUST-003', 'customer code format');
  ok(M.assignReservedNumber(d, 'campaign', 't1', 1).ok, 'assign campaign');
  eq(M.displayCampaignNumber(t), 'CAMP-0001', 'campaign format');
  eq(M.formatCampNumber(10000), 'CAMP-10000', 'camp overflow format');
  const c2 = cust(d, 'c2', 'CUST-003');
  ok(M.identityConflicts(d).some(x => x.type === 'duplicate-customer-code'), 'duplicate code conflict visible');
  eq(M.assignReservedNumber(d, 'customer', 'c2', 3).error, 'duplicate-code', 'no silent renumber');
}
/* binding confirmation, duplicate Meta ID, unbind history */
{
  const d = db(); cust(d, 'c1', 'CUST-001'); const a = tx(d, 'a', 'c1', { campaignNumber: 1 }), b = tx(d, 'b', 'c1', { campaignNumber: 2 });
  eq(M.bindMetaCampaign(d, a, { metaCampaignId: '120257476972600311', metaAdAccountId: '1544422586990861' }, { confirmed: false }).error, 'binding-confirmation-required', 'confirmation required');
  const data = M.bindingConfirmationData(d, a, { metaCampaignId: '120257476972600311', metaAdAccountId: '1544422586990861' });
  eq(data.customerCode, 'CUST-001', 'binding data customer'); eq(data.campaignNumber, 'CAMP-0001', 'binding data camp');
  ok(M.bindMetaCampaign(d, a, { metaCampaignId: '120257476972600311', metaCampaignName: 'Meta A', metaAdAccountId: '1544422586990861' }, { confirmed: true, metaCampaignId: '120257476972600311', campaignId: 'a' }).ok, 'bind');
  eq(a.metaBindingStatus, 'active', 'active binding');
  eq(M.bindMetaCampaign(d, b, { metaCampaignId: '120257476972600311', metaAdAccountId: '1544422586990861' }, { confirmed: true, metaCampaignId: '120257476972600311', campaignId: 'b' }).error, 'duplicate-binding', 'duplicate binding blocked');
  ok(M.unbindMetaCampaign(d, a, { reason: 'wrong campaign' }).ok, 'unbind');
  eq(a.metaCampaignId, '', 'unbind clears current'); ok(d.auditEvents.some(e => e.action === 'meta-binding.supersede'), 'unbind audit preserved');
}
/* Meta-ID-only matching: exact, account guard, duplicate daily, correction, unmatched */
{
  const d = db(); cust(d, 'c1', 'CUST-003');
  const eu = tx(d, 'eu', 'c1', { campaignNumber: 1, campaignName: 'Europe', page: 'Md Faisal Habib' });
  const bo = tx(d, 'bo', 'c1', { campaignNumber: 2, campaignName: 'Bahrain Oman', page: 'Md Faisal Habib' });
  M.bindMetaCampaign(d, eu, { metaCampaignId: '111', metaAdAccountId: '999' }, { confirmed: true, metaCampaignId: '111', campaignId: 'eu' });
  M.bindMetaCampaign(d, bo, { metaCampaignId: '222', metaAdAccountId: '999' }, { confirmed: true, metaCampaignId: '222', campaignId: 'bo' });
  const r1 = M.recordAutomatedMetaSpend(d, { metaCampaignId: '222', metaAdAccountId: '999', dailyTotalUsd: 4.50, date: '2026-12-12', source: 'meta-sync', dedupKey: 'm1' });
  ok(r1.ok && r1.tx && r1.tx.id === 'bo', 'exact Meta spend assigned'); eq(bo.used, 4.5, 'Bahrain campaign only'); eq(eu.used, 0, 'Europe untouched same Page');
  const dup = M.recordAutomatedMetaSpend(d, { metaCampaignId: '222', metaAdAccountId: '999', dailyTotalUsd: 4.50, date: '2026-12-12', source: 'meta-sync', dedupKey: 'm1' });
  ok(dup.duplicate, 'duplicate daily total'); eq(bo.used, 4.5, 'no double count');
  const corr = M.recordAutomatedMetaSpend(d, { metaCampaignId: '222', metaAdAccountId: '999', dailyTotalUsd: 4.00, date: '2026-12-12', source: 'meta-sync', dedupKey: 'm2' });
  ok(corr.ok, 'lower daily correction'); eq(bo.used, 4, 'correction releases');
  const wrongAcct = M.recordAutomatedMetaSpend(d, { metaCampaignId: '222', metaAdAccountId: '888', dailyTotalUsd: 9, date: '2026-12-12', source: 'meta-sync', dedupKey: 'm3' });
  ok(!wrongAcct.ok && wrongAcct.unmatched && wrongAcct.record, 'account guard unmatched'); eq(bo.used, 4, 'wrong account assigns nowhere');
  const unknown = M.recordAutomatedMetaSpend(d, { metaCampaignId: '333', metaAdAccountId: '999', dailyTotalUsd: 7, date: '2026-12-12', source: 'meta-sync', dedupKey: 'm4' });
  ok(unknown.unmatched && unknown.record.status === 'pending', 'unknown unmatched pending');
  eq(d.unmatchedExpenses.filter(x => x.status === 'pending').length, 2, 'unmatched retained');
  /* resolve: assign requires confirmation+reason; duplicate/invalid retained */
  eq(M.resolveUnmatched(d, unknown.record.id, { action: 'assign', campaignId: 'eu' }).error, 'confirmation-and-reason-required', 'assign confirmation');
  const third = tx(d, 'third', 'c1', { campaignNumber: 3, campaignName: 'Third', page: 'Md Faisal Habib' });
  M.bindMetaCampaign(d, third, { metaCampaignId: '333', metaAdAccountId: '999' }, { confirmed: true, metaCampaignId: '333', campaignId: 'third' });
  ok(M.resolveUnmatched(d, unknown.record.id, { action: 'assign', campaignId: 'third', confirmed: true, reason: 'verified binding' }).ok, 'assign unmatched');
  eq(third.used, 7, 'assigned amount applied once'); eq(eu.used, 0, 'assign does not touch other campaign');
  const retained = d.unmatchedExpenses.find(x => x.id === unknown.record.id);
  eq(retained.status, 'assigned', 'unmatched history retained not deleted');
  ok(M.resolveUnmatched(d, wrongAcct.record.id, { action: 'resolved-invalid-source', confirmed: true, reason: 'wrong account source' }).ok, 'invalid retained');
  eq(d.unmatchedExpenses.length, 2, 'never delete unmatched');
}
/* picker: no latest fallback, disabled completed, Due+surplus alerts */
{
  const d = db(); cust(d, 'c1', 'CUST-001');
  tx(d, 'old', 'c1', { campaignNumber: 1, status: 'Completed', used: 80 });
  tx(d, 'due', 'c1', { campaignNumber: 2, used: 90 });
  tx(d, 'surplus', 'c1', { campaignNumber: 3, used: 10 });
  const rows = M.pickerCampaigns(d, 'c1');
  ok(rows.find(r => r.tx.id === 'old').eligible === false, 'completed picker disabled');
  ok(rows.filter(r => r.eligible).length === 2, 'two eligible explicit choices');
  const alerts = M.campaignAlertRows(d);
  ok(alerts.some(r => r.tx.id === 'due' && r.kind === 'due'), 'due alert despite surplus');
}
/* merge plan/apply/rollback on cloned data: money identical, code retired */
{
  const d = db(); const keep = cust(d, 'keep', 'CUST-003', 'Md Faisal Habib'), dupC = cust(d, 'dup', 'CUST-012', 'Md Faisal Habib - Bahrain Oman');
  tx(d, 'eu', 'keep', { campaignNumber: 1, page: 'Md Faisal Habib', paid: 9818, used: 10 });
  tx(d, 'bo', 'dup', { campaignNumber: 2, page: 'Md Faisal Habib - Bahrain Oman', paid: 1960, used: 5 });
  const before = M.snapshotFigures(d);
  const plan = M.mergePlan(d, 'keep', 'dup');
  ok(plan.ok, 'merge plan'); eq(plan.retiredCode, 'CUST-012', 'retired code plan');
  const applied = M.applyMerge(d, 'keep', 'dup', { approved: true, reason: 'same person', migrationId: 'test-merge' });
  ok(applied.ok, 'merge apply');
  eq(d.tx.find(t => t.id === 'bo').customerId, 'keep', 'campaign ownership moved');
  ok(!d.customers.some(c => c.id === 'dup'), 'duplicate removed from active list');
  ok((d.settings.retiredCustomerCodes || []).includes('CUST-012'), 'code retired projection');
  const after = M.snapshotFigures(d);
  eq(after.global.fundUsed, before.global.fundUsed, 'merge fund used identical');
  eq(after.perCampaign.bo.paid, before.perCampaign.bo.paid, 'merge campaign paid identical');
  const rb = M.rollbackMerge(d, 'keep', 'CUST-012', { reason: 'test rollback' });
  ok(rb.ok, 'merge rollback'); ok(d.customers.some(c => c.id === 'dup'), 'rollback restores customer');
  eq(d.tx.find(t => t.id === 'bo').customerId, 'dup', 'rollback ownership');
}
/* numbering plan deterministic */
{
  const d = db(); cust(d, 'c1', 'CUST-001');
  tx(d, 'b', 'c1', { date: '2026-12-02' }); tx(d, 'a', 'c1', { date: '2026-12-01' });
  const plan = M.numberingPlan(d, 1);
  eq(plan[0].campaignId, 'a', 'numbering date order'); eq(plan[1].campaignCode, 'CAMP-0002', 'numbering sequence');
}
console.log(`phase2 identity/matching tests passed (${n} checks)`);
