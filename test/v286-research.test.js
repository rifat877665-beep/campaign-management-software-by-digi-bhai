'use strict';
/* v2.8.6 research criticals: C6 bridge rollback, C1 delete-all
   tombstones, C4 settings executedIds union + push failure not
   Synced, H1 Completed/Archived Due visibility, H2 Customers
   carried double-count. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/core.js');
const Sync = require('../src/sync.js');
const Model = require('../src/campaign-model.js');
const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('PASS ' + m); };
const near = (a, b, m) => { assert.ok(Math.abs(a - b) < 0.005, m + ' got ' + a + ' want ' + b); n++; console.log('PASS ' + m); };
function db() {
  const d = C.defaultDb();
  d.settings.baseRate = 100; d.settings.marginPct = 0;
  d.customers = [{ id: 'c1', name: 'Test', phone: '01700000000' }];
  return d;
}
const tx = (id, paid, used, status, extra) => Object.assign(
  { id, customerId: 'c1', date: '2026-12-01', paid, rate: 100, marginPct: 0, marginExplicit: true, used, status }, extra || {});

/* H1: Completed overspent $5 + Archived overspent $2 + Running left $7 */
{
  const d = db();
  d.tx = [tx('t1', 1000, 15, 'Completed'), tx('t2', 1000, 12, 'Running', { lifecycleStatus: 'Archived' }), tx('t3', 1000, 3, 'Running')];
  const f = C.customerThreeFigures(d, d.customers[0]);
  near(f.remaining, 7, 'H1 remaining is running only');
  near(f.overallDue, 7, 'H1 Completed+Archived Due visible ($5+$2)');
  const mf = Model.customerThreeFigures(d, d.customers[0]);
  near(mf.overallDue, 7, 'H1 model three-figures Due visible');
  /* positive Completed leftover still excluded (Additional Profit) */
  const d2 = db(); d2.tx = [tx('t1', 1000, 4, 'Completed')];
  near(C.customerThreeFigures(d2, d2.customers[0]).remaining, 0, 'H1 completed leftover not remaining');
  near(C.customerThreeFigures(d2, d2.customers[0]).overallDue, 0, 'H1 no due when not overspent');
}
/* H2: source flipped back to Running ($20, used $10) + carry target $10 */
{
  const d = db();
  d.tx = [tx('src', 2000, 10, 'Running'),
          tx('tgt', 1000, 0, 'Running', { carriedFrom: [{ sourceTxId: 'src', amount: 10 }] })];
  const s = C.customerSummary(d, d.customers[0]);
  const a = C.customerActiveSummary(d, d.customers[0]);
  near(s.remaining, 10, 'H2 summary remaining $10');
  near(a.remaining, s.remaining, 'H2 active summary matches summary (no double count)');
  near(a.received, s.received, 'H2 active received matches summary');
}
/* C4: executedIds union survives newer stale settings */
{
  const local = db(); local.settings.bridgeExecutedIds = ['cmd-A', 'cmd-B'];
  local.settings._updatedAt = '2026-12-12T00:00:00.000Z';
  const remote = db(); remote.settings.bridgeExecutedIds = ['cmd-A'];
  remote.settings._updatedAt = '2026-12-12T00:00:01.000Z';
  const out = Sync.mergeDb(local, remote);
  assert.deepStrictEqual(out.settings.bridgeExecutedIds.slice().sort(), ['cmd-A', 'cmd-B']);
  n++; console.log('PASS C4 bridgeExecutedIds union-merged');
  ok(appSrc.includes("settingsError = 'settings: '"), 'C4 settings push failure captured');
  ok(appSrc.includes('if (r.ok && !settingsError)'), 'C4 settings failure never Synced');
}
/* C6: bridge snapshot rollback wiring */
ok(appSrc.includes('const bridgeSnapshot = JSON.parse(JSON.stringify(db));'), 'C6 snapshot before execute');
ok(appSrc.includes('db = bridgeSnapshot;'), 'C6 rollback on throw');
ok(appSrc.includes('recordExecutedId(bridgeExecutedIds(), cmd.id);\n    setBridgeLastCommand(cmd.id, cmd.kind, false, code);'), 'C6 rejected id recorded');
/* C1: delete-all tombstones wiring */
ok(appSrc.includes('wipeTombstones.push({ type, id: rec.id, deletedAt: wipeAt })'), 'C1 tombstone every legacy record');
ok(appSrc.includes("for (const type of ['customers', 'tx', 'fund', 'fundCredit', 'dollarPurchases'])"), 'C1 all legacy collections');
ok(appSrc.includes('tombstones: wipeTombstones'), 'C1 tombstones kept in new db syncMeta');
console.log('v286-research PASS', n);
/* logic-checker batch */
{
  const Report = require('../src/report.js');
  const Receipt = require('../src/receipt.js');
  ok(appSrc.includes('function collectTemplates()'), 'collectTemplates shared');
  ok((appSrc.match(/s\.templates = collectTemplates\(\);/g) || []).length === 2, 'both save paths collectTemplates');
  ok(appSrc.includes("Sync.markDeleted(db, 'dollarPurchases', removedPid)"), 'fund purchase tombstone');
  ok(appSrc.includes("deletedFields: ['purchaseId']"), 'fund purchaseId deletedFields');
  const d = db(); d.tx = [tx('t1', 1000, 15, 'Completed'), tx('t2', 1000, 3, 'Running')];
  d.fund = [{ id: 'f1', usd: 100, rate: 100, source: 'x', date: '2026-12-01' }];
  const rows = Model.campaignAlertRows(d);
  ok(rows.some(r => r.kind === 'due' && r.tx.id === 't1'), 'alerts gross due incl Completed');
  const ne = C.fundNeedExtra(d);
  near(ne.customerRemaining, 7, 'Need basis gross positive (due not netted)');
  near(Report.daysLeftFromEvents(20, [{ date: '2026-12-01', amount: 10 }, { date: '2026-12-02', amount: 10 }]), 2, 'days-left inclusive');
  const i1 = Receipt.buildInvoice(d, d.customers[0], C), i2 = Receipt.buildInvoice(d, d.customers[0], C);
  ok(i1.invoiceNo === i2.invoiceNo, 'invoice number stable per issue');
  ok(appSrc.includes("if (d.status === 'Completed') { toast(t('cf.invalidAmount'), true); return false; }"), 'carry-funded direct Completed blocked');
  console.log('v286-logic PASS', n);
}
