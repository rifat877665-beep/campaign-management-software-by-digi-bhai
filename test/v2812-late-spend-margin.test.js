'use strict';
/* v2.8.12: late-spend delta after pause, margin mask, plain labels,
   reason-trigger alignment. Pure logic + UI string checks. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/core.js');
const M = require('../src/campaign-model.js');
const SpendImport = require('../src/spend-import.js');
const Bridge = require('../src/bridge-commands.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.strictEqual(a, b, m + ` (${a} !== ${b})`); n++; };

function db() { const d = C.ensure(C.defaultDb()); d.settings.spendMatchMode = 'legacy-page'; return d; }
function bound(d, id, extra) {
  if (!d.customers.length) d.customers.push({ id: 'c1', code: 'CUST-001', name: 'Sahin', page: 'Agro Page', phone: '01', heldCarry: [], carriedForward: [] });
  const t = Object.assign({ id, customerId: 'c1', date: '2026-12-01', page: 'Agro Page', paid: 14000, rate: 140, marginPct: 20, used: 0, status: 'Running', lifecycleStatus: 'Running', campaignNumber: 7, note: '', spendLog: [] }, extra || {});
  d.tx.push(t);
  M.bindMetaCampaign(d, t, { metaCampaignId: '555', metaAdAccountId: '999' }, { confirmed: true, metaCampaignId: '555', campaignId: id });
  return t;
}
const spend = (d, total, date) => M.recordAutomatedMetaSpend(d, { metaCampaignId: '555', metaAdAccountId: '999', dailyTotalUsd: total, date: date || '2026-12-12', source: 'mcp' });

/* Agro fixture: 3.89 recorded, pause, 3.90 arrives -> +0.01 once */
{
  const d = db(); const t = bound(d, 'agro');
  ok(spend(d, 3.89).ok, 'agro first spend'); eq(t.used, 3.89, 'agro used 3.89');
  M.setLifecycle(d, t, 'Paused', { confirmed: true, reason: 'pause' });
  const late = spend(d, 3.90);
  ok(late.ok && late.lateSpend, 'late spend accepted while Paused');
  eq(late.delta, 0.01, 'agro delta +0.01'); eq(t.used, 3.90, 'agro used 3.90 not 7.79');
  eq(t.spendLog.find(e => e.date === '2026-12-12').amount, 3.90, 'spendLog updated');
  eq(M.lifecycleOf(t), 'Paused', 'stays Paused');
  ok(d.auditEvents.some(e => e.reason === 'late-spend-after-pause'), 'late-spend audit reason');
  const dup = spend(d, 3.90);
  ok(dup.duplicate && dup.delta === 0, 'duplicate resend no-op'); eq(t.used, 3.90, 'no double count');
  eq(d.unmatchedExpenses.length, 0, 'nothing parked');
}
/* 5.00 -> pause -> 5.20 = +0.20; Pending too */
{
  const d = db(); const t = bound(d, 'a');
  spend(d, 5.00); M.setLifecycle(d, t, 'Paused', { confirmed: true });
  eq(spend(d, 5.20).delta, 0.20, 'delta +0.20'); eq(t.used, 5.20, 'used 5.20');
  const d2 = db(); const t2 = bound(d2, 'b', { status: 'Pending', lifecycleStatus: 'Paused' });
  spend(d2, 2.00); eq(spend(d2, 2.50).delta, 0.50, 'Pending delta'); eq(t2.used, 2.50, 'Pending used');
}
/* wrong / no binding parks; dedup by dedupKey on resend */
{
  const d = db(); const t = bound(d, 'a');
  M.setLifecycle(d, t, 'Paused', { confirmed: true });
  const wrong = M.recordAutomatedMetaSpend(d, { metaCampaignId: '555', metaAdAccountId: '888', dailyTotalUsd: 9, date: '2026-12-12', source: 'mcp' });
  ok(wrong.unmatched, 'wrong account parks'); eq(t.used, 0, 'wrong account assigns nowhere');
  const wrong2 = M.recordAutomatedMetaSpend(d, { metaCampaignId: '555', metaAdAccountId: '888', dailyTotalUsd: 9, date: '2026-12-12', source: 'mcp' });
  ok(wrong2.duplicate, 'unmatched dedup resend'); eq(d.unmatchedExpenses.length, 1, 'one parked record');
  const none = M.recordAutomatedMetaSpend(d, { metaCampaignId: '777', metaAdAccountId: '999', dailyTotalUsd: 9, date: '2026-12-12', source: 'mcp' });
  ok(none.unmatched, 'no binding parks');
  ok(!M.expenseEligibility(t, 'automated').ok, 'generic automated Paused still blocked (Page path unchanged)');
  ok(M.expenseEligibility(t, 'automated', { exactMetaBinding: true }).ok, 'exact-bound Paused allowed');
}
/* Completed / Archived / Carry Forward park; overspend guard unchanged */
{
  for (const [status, life] of [['Completed', 'Completed'], ['Completed', 'Archived'], ['Carry Forward', 'Completed']]) {
    const d = db(); const t = bound(d, 'a', { status, lifecycleStatus: life });
    const r = spend(d, 4.00);
    ok(r.unmatched, status + '/' + life + ' parks'); eq(t.used, 0, 'no spend applied ' + status);
  }
  const d = db(); const t = bound(d, 'a'); /* $80 received */
  M.setLifecycle(d, t, 'Paused', { confirmed: true });
  const over = spend(d, 90.00);
  ok(over.unmatched && over.reason === 'overspend-not-authorized', 'overspend guard parks Paused too');
  eq(t.used, 0, 'overspend not applied');
}
/* resolve_unmatched assign to Paused: delta vs spendLog, spendLog updated */
{
  const d = db(); const t = bound(d, 'agro');
  spend(d, 3.89);
  /* parked full total 3.90 as the old defect produced */
  const un = M.createUnmatched(d, { expenseDate: '2026-12-12', amountUsd: 3.90, dailyTotalUsd: 3.90, metaCampaignId: '555', metaAdAccountId: '999', reason: 'not-running', source: 'bridge', dedupKey: '555|999|2026-12-12|mcp' }, {});
  M.setLifecycle(d, t, 'Paused', { confirmed: true });
  const r = M.resolveUnmatched(d, un.record.id, { action: 'assign', campaignId: 'agro', confirmed: true, reason: 'late agro delta' });
  ok(r.ok, 'assign to Paused allowed');
  eq(t.used, 3.90, 'assign expenses delta 0.01 not full 3.90');
  eq(t.spendLog.find(e => e.date === '2026-12-12').amount, 3.90, 'assign updates spendLog');
  const again = spend(d, 3.90);
  ok(again.duplicate, 'resend after assign is duplicate');
}
/* reason mandatory + protected-history trigger (no active lots) */
{
  const d = db(); const t = bound(d, 'a'); /* numbered+bound, no lots */
  ok(!M.hasLots(d, 'a'), 'fixture has no active lots');
  ok(M.hasProtectedHistory(d, t), 'protected via CAMP/binding without lots');
  eq(M.correctCampaignMoney(d, { campaignId: 'a', paid: 100, confirmed: true, reason: '' }).error, 'reason-required', 'edit without reason blocked');
  eq(M.correctCampaignMoney(d, { campaignId: 'a', paid: 100, confirmed: false, reason: 'x' }).error, 'confirmation-required', 'edit without confirm blocked');
  ok(M.correctCampaignMoney(d, { campaignId: 'a', paid: 14000, confirmed: true, reason: 'checked', idempotencyKey: 'v2812-reason' }).ok, 'with confirm+reason succeeds');
  /* bridge: same trigger blocks money overwrite without reason */
  const deps = { Core: C, SpendImport, CampaignModel: M, resolveSpendCustomer: (dd, a) => Bridge.resolveSpendCustomerByPage(dd, a, { SpendImport }), nowISO: '2026-12-13T00:00:00.000Z' };
  let code = ''; try { Bridge.executeCommand(d, { id: 'v2812-1', kind: 'update_transaction', args: { id: 'a', paid: 1 }, requestedBy: 'mumax' }, deps); } catch (e) { code = e.code; }
  eq(code, 'confirm-required', 'bridge reason blocked same trigger');
  /* bridge late spend end-to-end */
  const d2 = db(); const t2 = bound(d2, 'agro');
  const run = (id, amount) => Bridge.executeCommand(d2, { id, kind: 'add_daily_spend', args: { amount, date: '2026-12-12', metaCampaignId: '555', metaAdAccountId: '999', expectedCampaignId: 'agro' }, requestedBy: 'mumax' }, deps).result;
  eq(run('v2812-s1', 3.89).amountAddedUsd, 3.89, 'bridge first spend');
  M.setLifecycle(d2, t2, 'Paused', { confirmed: true });
  const late = run('v2812-s2', 3.90);
  eq(late.amountAddedUsd, 0.01, 'bridge late delta +0.01'); ok(late.lateSpendAfterPause, 'bridge late flag');
  eq(run('v2812-s3', 3.90).amountAddedUsd, 0, 'bridge duplicate zero');
  eq(d2.settings.spendMatchMode, 'legacy-page', 'Meta ID matching stays OFF (legacy-page)');
}
/* UI strings: margin mask + (i), plain labels, prominent Pause/Resume */
{
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const i18n = fs.readFileSync(path.join(__dirname, '..', 'src', 'i18n.js'), 'utf8');
  ok(app.includes("data-margin-info") && app.includes("'৳•••'"), 'margin masked with (i) button');
  ok(app.includes('detailMarginRevealed = false'), 'detail reveal resets');
  ok(app.includes('formMarginRevealed'), 'form preview mask state');
  ok(app.includes('Model.hasProtectedHistory(db, tx)'), 'UI trigger aligned');
  ok(!app.includes("Model.hasLots(db, tx.id)) {\n        const moneyChanged"), 'no active-lots bypass');
  ok(i18n.includes("'p2.lifecycle': 'Campaign'") && i18n.includes("'p2.settlement': 'Status (money)'"), 'plain EN labels');
  ok(i18n.includes("'p2.lifecycle': 'ক্যাম্পেইন'") && i18n.includes("'p2.settlement': 'স্ট্যাটাস (টাকা)'"), 'plain BN labels');
  ok(!i18n.includes("'Lifecycle'") && !i18n.includes("'লাইফসাইকেল'"), 'no Lifecycle jargon in UI strings');
  ok(app.includes('btn pri sm act-pause') && app.includes('btn pri sm act-resume'), 'Pause/Resume prominent');
  const core = fs.readFileSync(path.join(__dirname, '..', 'src', 'core.js'), 'utf8');
  ok(core.includes("spendMatchMode: 'legacy-page'") || core.includes('legacy-page'), 'core default legacy-page');
}
console.log('v2812-late-spend-margin: ' + n + ' checks passed');
