'use strict';
/* Phase 2 bridge + spend-import + bridge-state tests.
   Meta-ID spend addressing, spendMatchMode legacy/dual/meta-id-only,
   unmatched creation/resolution, binding confirmation, top-up lots,
   pending customer/campaign numbers, financial-history protection,
   lifecycle, get_data collections, state.json whitelist.
   Pure logic only — no Drive, no Firebase, no live data. */
const assert = require('assert');
const Core = require('../src/core.js');
const SpendImport = require('../src/spend-import.js');
const Bridge = require('../src/bridge-commands.js');
const CM = require('../src/campaign-model.js');
const DU = require('../src/drive-updater.js');

let passed = 0;
function check(name, fn) { fn(); passed++; console.log('PASS ' + name); }
function deps() {
  return {
    Core, SpendImport, CampaignModel: CM,
    resolveSpendCustomer: (d, a) => Bridge.resolveSpendCustomerByPage(d, a, { SpendImport }),
    nowISO: '2026-12-12T00:00:00.000Z'
  };
}
let seq = 0;
function exec(db, kind, args, id) {
  return Bridge.executeCommand(db, { id: id || ('p2-' + (++seq)), kind, args, requestedBy: 'mumax' }, deps());
}
function parse(kind, args) {
  return Bridge.parseCommandFile(JSON.stringify({ id: 'p2-parse-' + (++seq), kind, args, requestedBy: 'mumax' }));
}
function throwsCode(fn, code, msg) {
  let e = null;
  try { fn(); } catch (err) { e = err; }
  assert.ok(e && e.code === code, (msg || '') + ' expected ' + code + ', got ' + (e && (e.code + ': ' + e.message)));
  return e;
}
function freshDb(mode) {
  const db = Core.ensure(Core.defaultDb());
  db.settings.marginPct = 23;
  db.settings.spendMatchMode = mode || 'legacy-page';
  return db;
}
/* Customer + bound numbered campaign with one lot: paid 10000, margin 0,
   rate 100 -> $100 received. Returns {db, customer, tx}. */
function boundDb(mode) {
  const db = freshDb(mode);
  const c = exec(db, 'add_customer', { name: 'Sahin', page: 'Hotel Page', phone: '01700000000' }).result;
  const t = exec(db, 'add_transaction', {
    customer: c.id, paid: 10000, rate: 100, marginPct: 0,
    campaignName: 'Hotel', country: 'Bahrain', date: '2026-12-01'
  }).result;
  const tx = db.tx.find(x => x.id === t.transactionId);
  CM.assignReservedNumber(db, 'campaign', tx.id, 5, {});
  exec(db, 'bind_meta_campaign', {
    campaignId: tx.id, metaCampaignId: '120001', metaAdAccountId: 'act_9',
    metaCampaignName: 'Hotel Leads', country: 'Bahrain', pageName: 'Hotel Page',
    effectiveFrom: '2026-12-01', reason: 'confirmed with user',
    confirmation: { confirmed: true, campaignId: tx.id, metaCampaignId: '120001', metaAdAccountId: 'act_9', remainingUsd: 100 }
  });
  return { db, customer: db.customers[0], tx };
}
function legacyDb(mode) {
  const db = freshDb(mode);
  db.customers.push({ id: 'c1', code: 'CUST-001', name: 'Rahim', page: 'Rahim Shop', phone: '' });
  db.tx.push({ id: 'tx1', date: '2026-12-01', customerId: 'c1', page: 'Rahim Shop', paid: 10000, marginPct: 0, rate: 100, used: 10, status: 'Running', note: '' });
  return db;
}

check('validators: never mix Page + Meta keys; Meta IDs must be strings; unknown args rejected', () => {
  assert.strictEqual(parse('add_daily_spend', { date: '2026-12-12', campaign: 'P', metaCampaignId: '1', metaAdAccountId: 'a', amount: 5 }).ok, false);
  assert.strictEqual(parse('add_daily_spend', { date: '2026-12-12', metaCampaignId: 120001, metaAdAccountId: 'a', amount: 5 }).ok, false, 'numeric Meta ID rejected, never coerced');
  assert.strictEqual(parse('add_daily_spend', { date: '2026-12-12', metaCampaignId: '1', amount: 5 }).ok, false, 'account required');
  assert.strictEqual(parse('add_daily_spend', { date: '2026-12-12', campaign: 'P', expectedCampaignId: 'tx1', amount: 5 }).ok, false, 'guard cannot ride on Page command');
  assert.strictEqual(parse('add_daily_spend', { date: '2026-12-12', metaCampaignId: '1', metaAdAccountId: 'a', amount: 5, bogus: 1 }).ok, false);
  assert.strictEqual(parse('add_daily_spend', { date: '2026-12-12', metaCampaignId: '1', metaAdAccountId: 'a', expectedCampaignId: 'tx1', amount: 5 }).ok, true);
  assert.strictEqual(parse('set_total_spend', { campaign: 'P', metaCampaignId: '1', metaAdAccountId: 'a', total: 5 }).ok, false);
  assert.strictEqual(parse('resolve_unmatched', { unmatchedId: 'u1', action: 'delete', confirmed: true, reason: 'x' }).ok, false, 'no delete/ignore');
  assert.strictEqual(parse('bind_meta_campaign', { campaignId: 'tx1', metaCampaignId: '1', metaAdAccountId: 'a', reason: 'r' }).error, 'confirm-required');
  assert.strictEqual(parse('update_setting', { settings: { spendMatchMode: 'dual' } }).error, 'forbidden-setting', 'mode changes only at gates');
});

check('pending flow: add_customer/add_transaction allocate no final numbers; initial lot recorded', () => {
  const db = freshDb();
  const c = exec(db, 'add_customer', { name: 'New', page: 'New Page' }).result;
  assert.strictEqual(c.code, 'CUST-pending');
  assert.strictEqual(c.codeStatus, 'pending-sync');
  assert.ok(c.numberReservationRequestId, 'stable reservation request id');
  assert.strictEqual(db.customers[0].code, '', 'no guessed final code stored');
  const t = exec(db, 'add_transaction', { customer: c.id, paid: 10000, rate: 100, campaignName: 'Hotel', country: 'Oman', page: 'Hotel Page' }).result;
  assert.strictEqual(t.campaignNumber, 'CAMP-pending');
  assert.strictEqual(t.campaignName, 'Hotel');
  assert.strictEqual(t.dollars, 77, 'settings margin 23% snapshot');
  const tx = db.tx[0];
  assert.strictEqual(tx.campaignNumber, 0);
  assert.strictEqual(db.tx.find(x => x.id === tx.id).country, 'Oman');
  assert.strictEqual(tx.page, 'Hotel Page');
  assert.strictEqual(db.deposits.length, 1, 'initial lot');
  assert.strictEqual(db.deposits[0].kind, 'initial');
  assert.ok(CM.validateCampaignInvariants(db, tx).ok);
  /* Binding a CAMP-pending campaign is blocked loud, nothing bound. */
  throwsCode(() => exec(db, 'bind_meta_campaign', {
    campaignId: tx.id, metaCampaignId: '1', metaAdAccountId: 'a', reason: 'r',
    confirmation: { confirmed: true, campaignId: tx.id, metaCampaignId: '1' }
  }), 'pending-campaign-number');
  assert.strictEqual(tx.metaBindingStatus, 'unbound');
});

check('Meta-ID spend: daily-total delta, dedup, lower-total correction, guard + account mismatch to unmatched', () => {
  const { db, tx } = boundDb('dual');
  let out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_9', expectedCampaignId: tx.id, amount: 30 });
  assert.strictEqual(out.result.amountAddedUsd, 30);
  assert.strictEqual(out.result.campaignNumber, 'CAMP-0005');
  assert.strictEqual(tx.used, 30);
  out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_9', amount: 30 });
  assert.strictEqual(out.result.duplicate, true, 'same daily total = duplicate');
  assert.strictEqual(tx.used, 30);
  out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_9', amount: 45 });
  assert.strictEqual(out.result.amountAddedUsd, 15, 'delta only');
  out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_9', amount: 40 });
  assert.strictEqual(out.result.amountAddedUsd, -5, 'lower corrected total = negative correction');
  assert.strictEqual(tx.used, 40);
  const eventsBefore = db.expenseEvents.length;
  out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_9', expectedCampaignId: 'someone-else', amount: 50 });
  assert.strictEqual(out.result.unmatched, true);
  assert.strictEqual(out.result.reason, 'guard-mismatch');
  assert.strictEqual(tx.used, 40, 'guard mismatch assigns nothing');
  out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_OTHER', amount: 50 });
  assert.strictEqual(out.result.reason, 'account-mismatch');
  out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '999999', metaAdAccountId: 'act_9', amount: 50 });
  assert.strictEqual(out.result.reason, 'no-match');
  assert.strictEqual(db.expenseEvents.length, eventsBefore, 'no expense events from failures');
  assert.strictEqual(db.unmatchedExpenses.filter(x => x.status === 'pending').length, 3);
  assert.ok(CM.validateCampaignInvariants(db, tx).ok);
});

check('Meta-ID spend: overspend guard to unmatched unless allowOverspend; replayed command id dedups', () => {
  const { db, tx } = boundDb('meta-id-only');
  let out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_9', amount: 150 }, 'spend-over-1');
  assert.strictEqual(out.result.unmatched, true);
  assert.strictEqual(out.result.reason, 'overspend-not-authorized');
  assert.strictEqual(tx.used, 0);
  const unmatchedCount = db.unmatchedExpenses.length;
  out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_9', amount: 150 }, 'spend-over-1');
  assert.strictEqual(db.unmatchedExpenses.length, unmatchedCount, 'replay creates no second unmatched record');
  out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_9', amount: 150, allowOverspend: true });
  assert.strictEqual(tx.used, 150, 'authorized overspend records Due');
  assert.strictEqual(out.result.overspend, true);
});

check('legacy-page mode: current Page behaviour preserved exactly', () => {
  const db = legacyDb('legacy-page');
  const out = exec(db, 'add_daily_spend', { date: '2026-12-12', campaign: 'Rahim Shop', amount: 5 });
  assert.strictEqual(out.result.amountAddedUsd, 5);
  assert.strictEqual(db.tx[0].used, 15);
  assert.strictEqual(db.expenseEvents.length, 0, 'no lot/event machinery on legacy path');
  throwsCode(() => exec(db, 'add_daily_spend', { date: '2026-12-12', campaign: 'Ghost', amount: 5 }), 'customer-not-found');
  throwsCode(() => exec(db, 'add_daily_spend', { date: '2026-12-13', campaign: 'Rahim Shop', amount: 500 }), 'overspend');
});

check('dual mode: Page spend needs exactly one eligible campaign + loud warning; ambiguous/none to unmatched', () => {
  const db = legacyDb('dual');
  let out = exec(db, 'add_daily_spend', { date: '2026-12-12', campaign: 'Rahim Shop', amount: 5 });
  assert.strictEqual(out.result.amountAddedUsd, 5);
  assert.ok(/LEGACY-PAGE-MATCH/.test(out.result.warning), 'loud warning in result');
  assert.ok(db.auditEvents.some(e => e.action === 'spend.legacy-page-match'), 'warning is logged');
  /* Second eligible Running campaign for the same Page -> ambiguous. */
  db.tx.push({ id: 'tx2', date: '2026-12-02', customerId: 'c1', page: 'Rahim Shop', paid: 10000, marginPct: 0, rate: 100, used: 0, status: 'Running', note: '' });
  out = exec(db, 'add_daily_spend', { date: '2026-12-13', campaign: 'Rahim Shop', amount: 5 });
  assert.strictEqual(out.result.unmatched, true);
  assert.strictEqual(out.result.eligibleCampaigns.length, 2);
  assert.strictEqual(db.tx[0].used, 15, 'nothing assigned on ambiguity');
  out = exec(db, 'add_daily_spend', { date: '2026-12-13', campaign: 'No Such Page', amount: 5 });
  assert.strictEqual(out.result.unmatched, true);
  assert.strictEqual(out.result.reason, 'no-match');
});

check('meta-id-only mode: Page spend rejected to unmatched, never assigned', () => {
  const db = legacyDb('meta-id-only');
  const out = exec(db, 'add_daily_spend', { date: '2026-12-12', campaign: 'Rahim Shop', amount: 5 });
  assert.strictEqual(out.result.unmatched, true);
  assert.strictEqual(out.result.matchMode, 'legacy-page-rejected');
  assert.strictEqual(db.tx[0].used, 10, 'unchanged');
  assert.strictEqual(db.unmatchedExpenses.length, 1);
  const out2 = exec(db, 'set_total_spend', { campaign: 'Rahim Shop', total: 20 });
  assert.strictEqual(out2.result.unmatched, true);
  assert.strictEqual(db.tx[0].used, 10);
});

check('first Meta-ID spend upgrades legacy spendLog entry instead of double-adding the day', () => {
  const { db, tx } = boundDb('dual');
  /* Legacy Page write first (dual, exactly one eligible). */
  exec(db, 'add_daily_spend', { date: '2026-12-12', campaign: 'Hotel Page', amount: 20 });
  assert.strictEqual(tx.used, 20);
  const out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_9', amount: 25 });
  assert.strictEqual(out.result.amountAddedUsd, 5, 'delta vs legacy daily total only');
  assert.strictEqual(tx.used, 25);
  const entry = tx.spendLog.find(e => e.date === '2026-12-12');
  assert.strictEqual(entry.metaCampaignId, '120001', 'entry upgraded to Meta identity');
  assert.strictEqual(entry.bindingVersion, 2);
});

check('set_total_spend: Meta-ID exact correction event; Paused settling needs reason; failure to unmatched', () => {
  const { db, tx } = boundDb('dual');
  exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_9', amount: 30 });
  let out = exec(db, 'set_total_spend', { metaCampaignId: '120001', metaAdAccountId: 'act_9', expectedCampaignId: tx.id, total: 22 });
  assert.strictEqual(out.result.previousUsedUsd, 30);
  assert.strictEqual(out.result.usedUsd, 22);
  assert.ok(db.expenseEvents.some(e => e.kind === 'set-total-delta' && e.amountUsd === -8), 'correction is an event, not an overwrite');
  out = exec(db, 'set_total_spend', { metaCampaignId: '120001', metaAdAccountId: 'act_9', expectedCampaignId: 'wrong', total: 22 });
  assert.strictEqual(out.result.unmatched, true);
  assert.strictEqual(out.result.reason, 'guard-mismatch');
  exec(db, 'update_transaction', { id: tx.id, lifecycleStatus: 'Paused' });
  throwsCode(() => exec(db, 'set_total_spend', { metaCampaignId: '120001', metaAdAccountId: 'act_9', total: 25 }), 'reason-required');
  out = exec(db, 'set_total_spend', { metaCampaignId: '120001', metaAdAccountId: 'act_9', total: 25, reason: 'final settling spend' });
  assert.strictEqual(out.result.usedUsd, 25);
  /* v2.8.12: automated spend to a Paused exact-bound campaign
     reconciles the delta (late spend), never parks the full total. */
  out = exec(db, 'add_daily_spend', { date: '2026-12-13', metaCampaignId: '120001', metaAdAccountId: 'act_9', amount: 5 });
  assert.strictEqual(out.result.unmatched, undefined);
  assert.strictEqual(out.result.amountAddedUsd, 5);
  assert.strictEqual(out.result.lateSpendAfterPause, true);
  assert.strictEqual(out.result.usedUsd, 30);
});

check('add_topup: new lot, Due settled first, backdated needs approval, Completed blocked', () => {
  const { db, tx } = boundDb('dual');
  exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_9', amount: 120, allowOverspend: true });
  assert.strictEqual(Core.calcTx(tx, db.settings).remaining, -20);
  const out = exec(db, 'add_topup', { campaignId: tx.id, paid: 5000, rate: 100, marginPct: 0, date: '2026-12-12' });
  assert.strictEqual(out.result.remainingUsd, 30, '$50 top-up settles $20 Due first');
  assert.strictEqual(db.deposits.filter(d => d.kind === 'topup').length, 1);
  assert.ok(CM.validateCampaignInvariants(db, tx).ok);
  throwsCode(() => exec(db, 'add_topup', { campaignId: tx.id, paid: 1000, rate: 100, date: '2026-11-01' }), 'backdated-approval-required');
  const okOut = exec(db, 'add_topup', { campaignId: tx.id, paid: 1000, rate: 100, marginPct: 0, date: '2026-11-01', backdatedApproved: true, reason: 'user approved preview' });
  assert.strictEqual(okOut.result.remainingUsd, 40);
  exec(db, 'update_transaction', { id: tx.id, status: 'Completed' });
  throwsCode(() => exec(db, 'add_topup', { campaignId: tx.id, paid: 1000, rate: 100 }), 'invalid-args');
});

check('binding: confirmation payload + reason enforced; duplicate binding stops; unbind needs confirm+reason', () => {
  const { db, tx } = boundDb('dual');
  /* Second campaign trying the same Meta ID. */
  const t2 = exec(db, 'add_transaction', { customer: db.customers[0].id, paid: 5000, rate: 100, marginPct: 0, campaignName: 'Agro' }).result;
  const tx2 = db.tx.find(x => x.id === t2.transactionId);
  CM.assignReservedNumber(db, 'campaign', tx2.id, 6, {});
  const e = throwsCode(() => exec(db, 'bind_meta_campaign', {
    campaignId: tx2.id, metaCampaignId: '120001', metaAdAccountId: 'act_9', reason: 'r',
    confirmation: { confirmed: true, campaignId: tx2.id, metaCampaignId: '120001' }
  }), 'duplicate-binding');
  assert.ok(/Confirmation data/.test(e.message), 'failure message carries confirmation data');
  assert.strictEqual(tx2.metaBindingStatus, 'unbound');
  throwsCode(() => exec(db, 'bind_meta_campaign', { campaignId: tx.id, action: 'unbind', reason: 'r' }), 'confirm-required');
  const out = exec(db, 'bind_meta_campaign', { campaignId: tx.id, action: 'unbind', confirmed: true, reason: 'campaign replaced' });
  assert.strictEqual(out.result.metaBindingStatus, 'superseded');
  assert.strictEqual(tx.metaCampaignId, '', 'cleared with empty string, never delete');
});

check('unmatched resolution: assign after binding, duplicate/invalid terminals, no re-resolve', () => {
  const { db, tx } = boundDb('dual');
  /* Spend for an unbound Meta ID lands in review. */
  let out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '777', metaAdAccountId: 'act_9', amount: 12 });
  const unmatchedId = out.result.unmatchedId;
  /* Assign before binding is refused. */
  throwsCode(() => exec(db, 'resolve_unmatched', { unmatchedId, action: 'assign', campaignId: tx.id, confirmed: true, reason: 'r' }), 'binding-not-confirmed');
  /* Rebind tx to 777 (unbind + bind), then assign. */
  exec(db, 'bind_meta_campaign', { campaignId: tx.id, action: 'unbind', confirmed: true, reason: 'wrong id' });
  exec(db, 'bind_meta_campaign', {
    campaignId: tx.id, metaCampaignId: '777', metaAdAccountId: 'act_9', effectiveFrom: '2026-12-01', reason: 'correct id confirmed',
    confirmation: { confirmed: true, campaignId: tx.id, metaCampaignId: '777' }
  });
  out = exec(db, 'resolve_unmatched', { unmatchedId, action: 'assign', campaignId: tx.id, confirmed: true, reason: 'binding confirmed, amount verified' });
  assert.strictEqual(out.result.status, 'assigned');
  assert.strictEqual(tx.used, 12);
  throwsCode(() => exec(db, 'resolve_unmatched', { unmatchedId, action: 'assign', campaignId: tx.id, confirmed: true, reason: 'again' }), 'already-resolved');
  /* Invalid-source terminal keeps the record. */
  out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '888', metaAdAccountId: 'act_9', amount: 3 });
  const id2 = out.result.unmatchedId;
  out = exec(db, 'resolve_unmatched', { unmatchedId: id2, action: 'resolved-invalid-source', confirmed: true, reason: 'sender sent test amount, evidence attached' });
  assert.strictEqual(out.result.status, 'resolved-invalid-source');
  assert.ok(db.unmatchedExpenses.some(x => x.id === id2), 'record retained forever');
  /* Duplicate terminal requires the existing event link. */
  out = exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '999', metaAdAccountId: 'act_9', amount: 3 });
  throwsCode(() => exec(db, 'resolve_unmatched', { unmatchedId: out.result.unmatchedId, action: 'resolved-duplicate', confirmed: true, reason: 'dup' }), 'existing-expense-required');
});

check('update_transaction: money edit needs confirmed+reason on lot/bound/numbered (owner correction, never hard-blocked), labels + lifecycle allowed, legacy edit preserved', () => {
  const { db, tx } = boundDb('dual');
  for (const args of [{ paid: 1 }, { rate: 1 }, { marginPct: 5 }, { used: 1 }]) {
    const e = throwsCode(() => exec(db, 'update_transaction', { id: tx.id, ...args }), 'confirm-required');
    assert.ok(/confirmed:true/.test(e.message) && /add_topup/.test(e.message), 'owner-correction path named');
  }
  assert.strictEqual(tx.paid, 10000, 'nothing changed without confirmation');
  /* With confirmed + reason the owner correction applies append-only. */
  const corr = exec(db, 'update_transaction', { id: tx.id, paid: 0, confirmed: true, reason: 'owner correction in test' });
  assert.strictEqual(corr.result.paid, 0, 'owner can edit paid to 0');
  const restored = exec(db, 'update_transaction', { id: tx.id, paid: 10000, confirmed: true, reason: 'owner restores' });
  assert.strictEqual(restored.result.paid, 10000, 'owner restores paid');
  let out = exec(db, 'update_transaction', { id: tx.id, campaignName: 'Hotel Renamed', country: 'Oman', reason: 'label fix' });
  assert.strictEqual(out.result.campaignName, 'Hotel Renamed');
  assert.strictEqual(db.tx.find(x => x.id === tx.id).country, 'Oman');
  out = exec(db, 'update_transaction', { id: tx.id, lifecycleStatus: 'Paused' });
  assert.strictEqual(out.result.lifecycleStatus, 'Paused');
  assert.strictEqual(db.tx.find(x => x.id === tx.id).status, 'Running', 'settlement untouched by pause');
  throwsCode(() => exec(db, 'update_transaction', { id: tx.id, lifecycleStatus: 'Archived', confirmed: true }), 'invalid-args', 'archive requires Completed');
  exec(db, 'update_transaction', { id: tx.id, status: 'Completed' });
  assert.strictEqual(db.tx.find(x => x.id === tx.id).lifecycleStatus, 'Completed');
  throwsCode(() => exec(db, 'update_transaction', { id: tx.id, lifecycleStatus: 'Archived' }), 'confirm-required');
  out = exec(db, 'update_transaction', { id: tx.id, lifecycleStatus: 'Archived', confirmed: true, reason: 'done' });
  assert.strictEqual(out.result.lifecycleStatus, 'Archived');
  out = exec(db, 'update_transaction', { id: tx.id, lifecycleStatus: 'Running', reason: 'unarchive' });
  assert.strictEqual(out.result.lifecycleStatus, 'Completed', 'unarchive returns to Completed');
  /* Legacy no-history campaign: direct edit still works. */
  const db2 = legacyDb('legacy-page');
  const out2 = exec(db2, 'update_transaction', { id: 'tx1', paid: 12000, used: 12 });
  assert.strictEqual(db2.tx[0].paid, 12000);
  assert.strictEqual(out2.result.used, 12);
});

check('delete needs reason for financial-history campaigns/customers, then owner delete allowed; legacy delete preserved', () => {
  const { db, tx } = boundDb('dual');
  throwsCode(() => exec(db, 'delete_transaction', { id: tx.id, confirm: true }), 'confirm-required');
  throwsCode(() => exec(db, 'delete_customer', { customer: db.customers[0].id, confirm: true }), 'confirm-required');
  assert.strictEqual(db.tx.length, 1, 'nothing deleted without reason');
  const del = exec(db, 'delete_transaction', { id: tx.id, confirmed: true, reason: 'owner delete in test' });
  assert.strictEqual(del.result.deleted.transactionId, tx.id, 'owner deletes history campaign');
  assert.strictEqual(db.tx.length, 0, 'campaign removed from active list');
  assert.ok(db.deposits.length > 0, 'history preserved after delete');
  const db2 = legacyDb('legacy-page');
  const out = exec(db2, 'delete_transaction', { id: 'tx1', confirm: true });
  assert.strictEqual(out.result.deleted.transactionId, 'tx1');
});

check('carry slice path via bridge: hold slices, consume into new campaign, cross-business guard', () => {
  const { db, tx } = boundDb('dual');
  exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '120001', metaAdAccountId: 'act_9', amount: 40 });
  exec(db, 'update_transaction', { id: tx.id, status: 'Carry Forward' });
  const held = db.customers[0].carriedForward[0];
  assert.ok(held && Array.isArray(held.slices) && held.slices.length === 1, 'exact FIFO slices held');
  assert.strictEqual(held.amount, 60);
  /* Cross-business: new campaign on a different Page needs confirmation. */
  throwsCode(() => exec(db, 'add_transaction', {
    customer: db.customers[0].id, depositType: 'carry', sourceTxId: tx.id, page: 'Agro Page', campaignName: 'Agro'
  }), 'cross-business-confirmation-required');
  assert.strictEqual(db.tx.length, 1, 'rejected carry created nothing');
  const out = exec(db, 'add_transaction', {
    customer: db.customers[0].id, depositType: 'carry', sourceTxId: tx.id,
    page: 'Agro Page', campaignName: 'Agro', crossBusinessConfirmed: true, reason: 'user confirmed Hotel to Agro transfer'
  });
  assert.strictEqual(out.result.dollars, 60);
  assert.strictEqual(out.result.depositLotIds.length, 1, 'one target lot per slice');
  assert.strictEqual(tx.status, 'Completed', 'source finalized only when held fund used');
  assert.strictEqual(Core.heldCredit(db.customers[0]), 0);
  const target = db.tx.find(x => x.id === out.result.transactionId);
  assert.ok(CM.validateCampaignInvariants(db, target).ok);
  assert.ok(CM.validateCampaignInvariants(db, tx).ok);
});

check('get_data includes new collections + counts + unmatchedPending, copies not references', () => {
  const { db } = boundDb('dual');
  exec(db, 'add_daily_spend', { date: '2026-12-12', metaCampaignId: '404', metaAdAccountId: 'act_9', amount: 7 });
  const out = exec(db, 'get_data', {});
  for (const k of ['deposits', 'expenseEvents', 'expenseAllocations', 'unmatchedExpenses', 'auditEvents']) {
    assert.ok(Array.isArray(out.result[k]), k + ' present');
    assert.strictEqual(out.result.counts[k], out.result[k].length, k + ' count');
  }
  assert.strictEqual(out.result.unmatchedPending, 1);
  assert.strictEqual(out.result.spendMatchMode, 'dual');
  out.result.deposits[0].paidBdt = -1;
  assert.notStrictEqual(db.deposits[0].paidBdt, -1);
});

check('buildBridgeState: whitelisted campaigns + unmatchedPending; never phone/notes/proofs/tokens/lots/auditEvents', () => {
  const out = DU.buildBridgeState({
    version: '2.7.5', view: 'dashboard',
    settings: { baseRate: 136.5, spendMatchMode: 'dual', bridgeExecutedIds: ['x'] },
    fund: { loaded: 100, used: 40, remaining: 60 },
    customers: [{ code: 'CUST-005', name: 'Sahin', page: 'Hotel Page', remaining: 60, status: 'Active', dueBdt: 0, phone: '01711111111' }],
    campaigns: [{
      id: 'tx1', campaignNumber: 5, campaignName: 'Hotel', customerCode: 'CUST-005', customerName: 'Sahin',
      page: 'Hotel Page', country: 'Bahrain', lifecycleStatus: 'Running', status: 'Running', remaining: 60,
      metaCampaignId: '120001', metaAdAccountId: 'act_9', metaBindingStatus: 'active',
      phone: '01711111111', note: 'private note', proofs: [{ id: 'p1' }], deposits: [{ paidBdt: 10000 }],
      accessToken: 'tok-secret'
    }],
    unmatchedExpenses: [{ status: 'pending', amountUsd: 7 }, { status: 'assigned', amountUsd: 3 }],
    auditEvents: [{ action: 'deposit.initial', newValue: { paidBdt: 10000 } }],
    audit: [{ ts: '2026-12-12T00:00:00Z', device: 'pc', action: 'bridge.execute', summary: 'local summary retained' }],
    sync: { state: 'synced', pending: 0, online: true },
    profit: { total: 0, count: 0, entries: [] }
  });
  assert.strictEqual(out.campaigns.length, 1);
  assert.strictEqual(out.campaigns[0].campaignNumber, 'CAMP-0005');
  assert.strictEqual(out.campaigns[0].remainingUsd, 60);
  assert.strictEqual(out.campaigns[0].metaCampaignId, '120001');
  assert.strictEqual(out.unmatchedPending, 1);
  assert.strictEqual(out.settings.spendMatchMode, 'dual');
  assert.strictEqual(out.audit.length, 1, 'existing local audit summaries retained');
  const text = JSON.stringify(out);
  for (const leak of ['01711111111', 'private note', 'proofs', 'tok-secret', 'deposits', 'auditEvents', 'paidBdt', 'bridgeExecutedIds']) {
    assert.ok(!text.includes(leak), 'state.json must never contain: ' + leak);
  }
  const empty = DU.buildBridgeState({});
  assert.deepStrictEqual(empty.campaigns, []);
  assert.strictEqual(empty.unmatchedPending, 0);
});

check('spend-import meta identity: dedup by Meta ID+account, legacy entry upgraded, hasSpendEvent exact', () => {
  const tx = { id: 'tx1', used: 20, spendLog: [{ date: '2026-12-12', amount: 20, source: 'mcp' }] };
  let r = SpendImport.applyDatedSpend(tx, '2026-12-12', 25, 'mcp', { metaCampaignId: '111', metaAdAccountId: 'act_1', campaignId: 'tx1' });
  assert.strictEqual(r.delta, 5, 'delta vs legacy total');
  assert.strictEqual(tx.used, 25);
  assert.strictEqual(tx.spendLog.length, 1, 'upgraded in place, no second entry');
  assert.strictEqual(tx.spendLog[0].bindingVersion, 2);
  r = SpendImport.applyDatedSpend(tx, '2026-12-12', 25, 'mcp', { metaCampaignId: '111', metaAdAccountId: 'act_1' });
  assert.strictEqual(r.duplicate, true);
  tx.customerId = 'c1';
  const db = { tx: [tx] };
  assert.strictEqual(SpendImport.hasSpendEvent(db, 'other', '2026-12-12', 25), false, 'customer scoping unchanged');
  assert.strictEqual(SpendImport.hasSpendEvent(db, 'c1', '2026-12-12', 25, { metaCampaignId: '111', metaAdAccountId: 'act_1' }), true);
  assert.strictEqual(SpendImport.hasSpendEvent(db, 'c1', '2026-12-12', 25, { metaCampaignId: '222', metaAdAccountId: 'act_1' }), false, 'different Meta ID is not the same event');
});

console.log('phase2-bridge tests passed (' + passed + ' checks)');
