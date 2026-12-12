'use strict';
/* v2.8.6 checklist groups Q-W — safety guards.
   Pure-logic checks where possible; source checks for UI wiring. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/core.js');
const Report = require('../src/report.js');
const Receipt = require('../src/receipt.js');
const Alarm = require('../src/alarm.js');
const Model = require('../src/campaign-model.js');
const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

function db() { const d = C.defaultDb(); d.settings.baseRate = 100; d.settings.marginPct = 0; d.settings.lowBalanceUsd = 5; return C.ensure(d); }
function cust(d, name, extra) { const c = Object.assign({ id: C.uid(), code: 'CUST-001', name, page: 'P', phone: '01711111111', carriedForward: [] }, extra || {}); d.customers.push(c); return c; }
function tx(d, c, o) { const t = Object.assign({ id: C.uid(), date: '2026-12-01', customerId: c.id, page: 'P', paid: 10000, rate: 100, marginPct: 0, marginExplicit: true, used: 0, status: 'Running' }, o || {}); d.tx.push(t); return t; }

/* Q: Morning/Due campaign grain — surplus never hides Due */
{
  const d = db(); const c = cust(d, 'Mix');
  tx(d, c, { used: 130 });            // Due $30
  tx(d, c, { used: 10 });             // surplus $90
  const items = Report.morningItems(d, C, '2026-12-05');
  ok(items.some(i => i.kind === 'due' && Math.abs(-i.s.remaining - 30) < 0.01), 'Q morning Due not hidden by surplus');
  ok(Report.morningShareText(d, items, 'x').includes('$30.00'), 'Q morning share gross due');
}
/* Q: archived excluded from Customers active summary */
{
  const d = db(); const c = cust(d, 'Arch');
  tx(d, c, { used: 20, lifecycleStatus: 'Archived' });
  tx(d, c, { used: 90 });
  const s = C.customerActiveSummary(d, c);
  ok(Math.abs(s.remaining - 10) < 0.01, 'Q archived remaining excluded: ' + s.remaining);
}
/* R: WhatsApp type guards */
{
  const d = db(); const c = cust(d, 'Wa');
  const run = tx(d, c, { used: 10 });
  const due = tx(d, c, { used: 120 });
  const comp = tx(d, c, { used: 100, status: 'Completed' });
  const pend = tx(d, c, { used: 10, status: 'Pending' });
  const exact5 = tx(d, c, { used: 95 }); // remaining exactly $5.00
  assert.strictEqual(C.waTypeFor(d, c, 'due', run), 'update'); n++;
  assert.strictEqual(C.waTypeFor(d, c, 'due', due), 'due'); n++;
  assert.strictEqual(C.waTypeFor(d, c, 'paused', run), 'update'); n++;
  assert.strictEqual(C.waTypeFor(d, c, 'started', comp), 'completed'); n++;
  assert.strictEqual(C.waTypeFor(d, c, '', pend), 'pending'); n++;
  assert.strictEqual(C.waTypeFor(d, c, '', exact5), 'update'); n++; // $5.00 not low (strict <)
  ok(!C.messageFor(d, c, '', pend).includes('বন্ধ আছে'), 'R Pending never says closed');
  ok(C.DEFAULT_TEMPLATES.pending.includes('Pending'), 'R pending template');
  const nums = C.waNumbersFor({ phone: '01711111111', note: 'Hotel Page: 01822222222' });
  ok(nums.length === 2 && nums[1].source === 'note' && nums[1].label.includes('Hotel'), 'R note number labelled: ' + JSON.stringify(nums));
}
/* S: alarm archive/carry blocked, model archive closes alarm record */
{
  ok(Alarm.alarmBlocked({ status: 'Carry Forward' }), 'S carry alarm blocked');
  ok(Alarm.alarmBlocked({ status: 'Running', lifecycleStatus: 'Archived' }), 'S archived alarm blocked');
  ok(!Alarm.alarmBlocked({ status: 'Running' }), 'S running alarm allowed');
  const d = db(); const c = cust(d, 'Al');
  const t = tx(d, c, { status: 'Completed', alarm: { enabled: true, fireAt: Date.now() + 1e6 } });
  const r = Model.setLifecycle(d, t, 'Archived', { confirmed: true });
  ok(r.ok && t.alarm.enabled === false, 'S archive disables alarm record');
}
/* T: Paused/Archived sort groups */
{
  const d = db(); const c = cust(d, 'Sort');
  const run = tx(d, c, {}); const pau = tx(d, c, { lifecycleStatus: 'Paused' });
  const arc = tx(d, c, { lifecycleStatus: 'Archived', status: 'Completed' });
  ok(C.txStatusRank(pau) > C.txStatusRank(run) && C.txStatusRank(arc) > 3, 'T paused/archived separate ranks');
}
/* V: invoice number unique same day + totals cent-sum */
{
  const d = db(); const c = cust(d, 'Inv');
  tx(d, c, { used: 10 }); tx(d, c, { used: 130 });
  const a = Receipt.buildInvoice(d, c, C), b = Receipt.buildInvoice(d, c, C);
  ok(a.invoiceNo === b.invoiceNo, 'V invoice stable per issue: ' + a.invoiceNo);
  const lineSum = Math.round(a.items.reduce((s, it) => s + Math.round(it.remaining * 100), 0)) / 100;
  ok(a.totals.remaining === lineSum, 'V invoice remaining = printed lines');
}
/* Source guards Q-W */
for (const [needle, label] of [
  ['confirm-overlay', 'Q/S confirm stacks, form preserved'],
  ['modalSaving', 'R/S double-submit guard'],
  ['requestCloseModal', 'S unsaved Escape/backdrop warning'],
  ['wa.blockedType', 'R due/paused/started block toast'],
  ["data-act=\"copyWaMsg\"", 'R preview copy'],
  ['whatsapp.sent', 'R sent-history audit'],
  ['spendErrorText', 'R/T Bangla spend errors'],
  ['common.noChange', 'R set-total no-change'],
  ['tx.spendDate', 'R spend date choice'],
  ['tx.newLeft', 'R spend Left/Due preview'],
  ['dbSnapshot', 'S edit/new rollback snapshot'],
  ['p2.ownerCorrectionHint', 'owner correction confirm+reason hint (v2.8.12)'],
  ['metaCampaignName = String(d.metaCampaignName', 'S meta name-only save'],
  ['new campaign directly Carry Forward', 'S direct carry held credit'],
  ['carry-funded again', 'S carry-funded re-carry held'],
  ['tx.lifecycleCarryWarn', 'S carry lifecycle not silent'],
  ['custPhotoDeleteBestEffort(formCustId)', 'Q photo orphan cleanup'],
  ['proof orphan cleanup', 'S proof orphan cleanup'],
  ['tx.futureDateWarn', 'S future date warning'],
  ['tx.usedOverWarn', 'S used>received warning'],
  ['common.clearFilter', 'Q/T empty filter clear'],
  ['dash.moreAlerts', 'Q more-than-12 alerts'],
  ['dash.rateWarn', 'Q base-rate warning'],
  ['profile.newCampaign', 'Q profile new campaign'],
  ['common.moreHistory', 'Q history more-than-20'],
  ['fund.balanced', 'U balanced card'],
  ['fund.unmatchedWarn', 'U unmatched fund warning'],
  ['rep.periodScope', 'U period scope label'],
  ['set.saveTemplates', 'V template save separate'],
  ['set.pendingUnsaved', 'V pending/draft badge'],
  ['invoiceShareWa', 'V invoice WhatsApp share'],
  ['auth.logoutPending', 'W logout pending warning'],
  ['gatePassEye', 'W password eye'],
  ['gatePass2Wrap', 'W confirm only register'],
  ['msg.safetyBackupFail', 'W safety backup fail stops restore'],
  ['msg.restoreCurrent', 'W restore compare'],
  ['prevDownloadedPath', 'W re-check keeps installer'],
  ['settingsDirty', 'V unsaved settings preserved'],
]) ok(app.includes(needle), label + ' (' + needle + ')');
ok(!app.includes("startsWith('fallback-')"), 'W checksum fallback bypass closed');
ok(!css.includes('body.dark'), 'W no dead body.dark selectors');
ok(css.includes('[data-theme=dark] .btn.act-pause'), 'W dark pause variant');
ok(css.includes(':focus-visible'), 'W focus-visible');
/* v2.8.12 owner delete on BOTH paths: confirm+reason, never hard-blocked */
ok(!app.includes('p2.blockedHistory'), 'delete not hard-blocked by history');
ok((app.match(/ownerDeleteTx/g) || []).length >= 3, 'owner delete campaign paths');
ok((app.match(/ownerDeleteCustomer/g) || []).length >= 3, 'owner delete customer paths');

console.log('qw-286: ' + n + ' PASS');
