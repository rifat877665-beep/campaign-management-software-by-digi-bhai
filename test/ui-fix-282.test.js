'use strict';
/* v2.8.2 UI corrections regression tests: design system, full
   sorting, eye Margin column, Reports columns, Running-only
   Meta-ID cutover, duplicate-copy wording, clean version.
   No core.js maths is touched by this build. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(REPO, 'src/app.js'), 'utf8');
const css = fs.readFileSync(path.join(REPO, 'src/styles.css'), 'utf8');
const html = fs.readFileSync(path.join(REPO, 'src/index.html'), 'utf8');
const I18n = require('../src/i18n.js');
const Model = require('../src/campaign-model.js');
const Sync = require('../src/sync.js');
const DU = require('../src/drive-updater.js');
let passed = 0;
function check(name, fn) { fn(); passed++; console.log('PASS ' + name); }
function fnBody(src, sig) {
  const i = src.indexOf(sig); assert.ok(i >= 0, sig + ' not found');
  let depth = 0; const j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}') { depth--; if (depth === 0) return src.slice(i, k + 1); }
  }
  throw new Error('unbalanced ' + sig);
}

check('282.1 design system: tokens, equal cards, balanced Settings, phone guards', () => {
  for (const tok of ['--sp-1:4px', '--sp-4:16px', '--gap:14px', '--card-pad:16px 18px', '--used-track:116px'])
    assert.ok(css.includes(tok), 'token ' + tok);
  assert.ok(css.includes('.kpis{grid-auto-rows:1fr'), 'KPI rows equal height');
  assert.ok(css.includes('.kpi{display:flex;flex-direction:column;height:100%}'), 'KPI cards stretch');
  assert.ok(css.includes('.kpi .sub{margin-top:auto'), 'KPI sub pinned to bottom (numbers align)');
  assert.ok(css.includes('.fund-kpis{grid-template-columns:repeat(5,1fr)}'), 'Fund 5 cards one equal row');
  assert.ok(css.includes('.set-stack .set-sync{order:2}') && css.includes('.set-stack .set-account{order:4}'), 'Settings big/small pairing order');
  assert.ok(css.includes('.set-stack>*{order:0!important}'), 'phone Settings order reset');
  assert.ok(css.includes('@media(max-width:380px)'), '320px guard kept');
});

check('282.2 sorting: Customers + Campaigns full key sets, Page/Mobile not sortable', () => {
  const cust = fnBody(appSrc, 'function custTable()');
  for (const k of ['name', 'id', 'count', 'paid', 'received', 'used', 'left', 'status'])
    assert.ok(cust.includes("sortTh('cust', '" + k + "'"), 'cust sortable ' + k);
  assert.ok(!cust.includes("sortTh('cust', 'page'") && !cust.includes("sortTh('cust', 'phone'"), 'Page/Mobile not sortable');
  const custRows = fnBody(appSrc, 'function custRows()');
  for (const k of ['id', 'count', 'paid', 'received', 'used']) assert.ok(custRows.includes("key === '" + k + "'"), 'cust sort value ' + k);
  const tx = fnBody(appSrc, 'function txTable()');
  for (const k of ['name', 'date', 'campaign', 'paid', 'rate', 'received', 'used', 'left', 'status'])
    assert.ok(tx.includes("sortTh('tx', '" + k + "'"), 'tx sortable ' + k);
  assert.ok(!tx.includes("sortTh('tx', 'page'"), 'Campaigns Page not sortable');
  const txRows = fnBody(appSrc, 'function txRows()');
  for (const k of ['paid', 'rate', 'received', 'used']) assert.ok(txRows.includes("key === '" + k + "'"), 'tx sort value ' + k);
});

check('282.3 sorting: Reports daily/campaign/by-customer; Margin+Est.profit columns removed', () => {
  const rep = fnBody(appSrc, 'function viewReports(v, top)');
  for (const k of ['name', 'received', 'used', 'daysLeft', 'status'])
    assert.ok(rep.includes("sortTh('repBal', '" + k + "'"), 'daily sortable ' + k);
  for (const k of ['name', 'campaign', 'received', 'used', 'left', 'status'])
    assert.ok(rep.includes("sortTh('repCamp', '" + k + "'"), 'campaign sortable ' + k);
  assert.ok(rep.includes("sortTh('repCust', 'count'"), 'by-customer Transactions sortable');
  assert.ok(!rep.includes("t('rep.marginCol')"), 'By customer Margin column removed');
  assert.ok(!rep.includes("t('rep.profitCol')"), 'Est. profit columns removed (by customer + by month)');
});

check('282.4 eye toggles Margin column in Campaigns, persisted in ui state', () => {
  assert.ok(appSrc.includes('showMarginColumn: false'), 'ui state holds margin column visibility');
  const tx = fnBody(appSrc, 'function txTable()');
  assert.ok(tx.includes('const showMargin = !!ui.showMarginColumn;'), 'table reads ui state');
  assert.ok(tx.includes("showMargin ? sortTh('tx', 'margin'"), 'show adds sortable Margin header (v2.8.6 T)');
  assert.ok(tx.includes("showMargin ? `<td class=\"r margin-col\">${bdt(k.marginCost)}</td>`"), 'show adds Margin cells');
  assert.ok(appSrc.includes('ui.showMarginColumn = !ui.showMarginColumn'), 'eye toggles the column on Campaigns');
  assert.ok(appSrc.includes("aria-pressed=\"${ui.showMarginColumn ? 'true' : 'false'}\""), 'icon state reflects visibility');
  assert.ok(appSrc.includes("ui.showMarginColumn ? ic('eyeOff') : ic('eye')"), 'eye icon swaps');
});

check('282.5 Used bar fixed standard width + uniform action buttons', () => {
  assert.ok(appSrc.includes('function usedCellHtml('), 'shared used cell');
  assert.ok(css.includes('.used-cell{display:grid;grid-template-columns:1fr 44px'), '$ and % fixed columns');
  assert.ok(css.includes('.used-cell .pbar{grid-column:1/-1;width:var(--used-track)'), 'fixed track width');
  assert.ok(css.includes('td.used-col .pbar{width:var(--used-track)}'), 'small window does not shrink the bar');
  assert.ok(css.includes('td.act{display:grid;grid-template-columns:1fr 1fr'), 'actions wrap in 2 aligned columns');
  assert.ok(css.includes('td.act .btn{min-height:var(--act-btn-h);height:var(--act-btn-h);min-width:84px'), 'uniform button height/min-width');
  assert.ok(css.includes('td.act .btn .ic-svg{width:16px;height:16px'), 'consistent icon size');
  assert.ok(appSrc.includes('class="act-icons"'), 'profile/alarm grouped in second row');
});

check('282.6 Activity log always open fixed-height; diagnostics jargon removed', () => {
  assert.ok(appSrc.includes('class="list list-scroll audit-scroll mt"'), 'activity list is the scroll area');
  assert.ok(!appSrc.includes('audit-summary'), 'no collapsed activity fold');
  assert.ok(css.includes('#auditList.audit-scroll{height:320px;max-height:320px;overflow-y:auto'), 'fixed 320px internal scroll');
  assert.ok(appSrc.includes('restoreScrollGuarded'), 'Settings scroll guard preserved');
  const diag = appSrc.slice(appSrc.indexOf('diag-mini'), appSrc.indexOf('danger-zone'));
  assert.ok(!diag.includes('modelVersion'), 'no model version jargon in Diagnostics');
  assert.ok(!diag.includes('migrationStatus'), 'no migration status jargon in Diagnostics');
});

check('282.7 cutover: Running-only eligibility matrix', () => {
  const healthy = { hasAdapter: true, online: true, pending: 0, error: null };
  const bound = { status: 'Running', metaBindingStatus: 'active', metaCampaignId: '111' };
  const unboundRun = { status: 'Running', metaBindingStatus: 'unbound', metaCampaignId: '' };
  const unboundDone = { status: 'Completed', metaBindingStatus: 'unbound', metaCampaignId: '' };
  let e = Model.cutoverEligibility({ settings: {}, tx: [bound, unboundDone] }, healthy);
  assert.strictEqual(e.ready, true, 'Completed unbound excluded: ready');
  assert.strictEqual(e.runningBound, 1); assert.strictEqual(e.runningTotal, 1);
  assert.strictEqual(e.completedUnbound, 1);
  e = Model.cutoverEligibility({ settings: {}, tx: [bound, unboundRun] }, healthy);
  assert.strictEqual(e.ready, false, 'Running unbound blocks');
  e = Model.cutoverEligibility({ settings: {}, tx: [bound] }, { ...healthy, pending: 2 });
  assert.strictEqual(e.ready, false, 'pending blocks');
  e = Model.cutoverEligibility({ settings: {}, tx: [bound] }, { ...healthy, error: 'x' });
  assert.strictEqual(e.ready, false, 'sync error blocks');
  e = Model.cutoverEligibility({ settings: {}, tx: [bound] }, { ...healthy, online: false });
  assert.strictEqual(e.ready, false, 'offline blocks');
  e = Model.cutoverEligibility({ settings: { spendMatchMode: 'meta-id-only' }, tx: [bound] }, healthy);
  assert.strictEqual(e.ready, false, 'already meta-id-only: not ready again');
  const act = fnBody(appSrc, 'spendCutover: async () =>');
  assert.ok(act.includes('confirmBox'), 'confirm before switching');
  assert.ok(act.includes("db.settings.spendMatchMode = 'meta-id-only'"), 'switches spendMatchMode');
  assert.ok(appSrc.includes("t('p2.runningBound')"), 'Running bound x/x displayed');
});

check('282.8 records needing review: duplicate copies classified, nothing deleted', () => {
  const dup = { type: 'expenseEvents', id: 'a', reason: 'append-only-content-conflict',
    local: { id: 'a', idempotencyKey: 'k', payloadHash: 'h', amountUsd: 5, createdAt: '2026-12-11T10:00:00Z', actor: { deviceId: 'pc' } },
    remote: { id: 'a', idempotencyKey: 'k', payloadHash: 'h', amountUsd: 5, createdAt: '2026-12-11T10:00:05Z', actor: { deviceId: 'phone' } } };
  const genuine = { type: 'expenseEvents', id: 'b', reason: 'append-only-content-conflict',
    local: { id: 'b', amountUsd: 5 }, remote: { id: 'b', amountUsd: 9 } };
  assert.deepStrictEqual(Sync.classifyAppendOnlyConflicts([dup, dup, genuine]), { total: 3, duplicates: 2, genuine: 1 });
  assert.deepStrictEqual(Sync.classifyAppendOnlyConflicts([]), { total: 0, duplicates: 0, genuine: 0 });
  for (const k of ['sync.conflictsDupLabel', 'sync.conflictsDupHint', 'sync.conflictsMixedHint', 'p2.runningBound']) {
    assert.ok(I18n.STRINGS.en[k], 'EN ' + k);
    assert.ok(I18n.STRINGS.bn[k], 'BN ' + k);
  }
  assert.ok(I18n.STRINGS.en['sync.conflictsDupHint'].includes('counted only once'), 'plain reassurance EN');
  assert.ok(appSrc.includes('conflictsLabelText()') && appSrc.includes('conflictsHintText()'), 'label/hint wired in Settings');
});

check('282.9 clean version 2.8.10 / code 52, no fix marker anywhere in UI', () => {
  assert.strictEqual(DU.APP_VERSION, '2.8.10');
  assert.strictEqual(DU.APP_VERSION_CODE, 52);
  assert.strictEqual(DU.BUILD_MARKER, '', 'BUILD_MARKER empty');
  assert.ok(html.includes('Version 2.8.10</small>'), 'sidebar version clean');
  assert.ok(!html.includes('· fix'), 'no fix text in index.html');
  assert.ok(!appSrc.includes('BUILD_MARKER'), 'app.js never appends a marker');
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.version, '2.8.10');
  const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
  assert.ok(gradle.includes('versionCode 52') && gradle.includes('versionName "2.8.10"'), 'gradle 44 / 2.8.2');
});

console.log('ui-fix-282 tests passed (' + passed + ' checks)');
// 282.10 overspend: real % uncapped (101%+), bar over-full striped state
{
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
  assert.ok(app.includes('over: p > 100'), 'usedPct flags overspend');
  assert.ok(!app.includes('Math.min(100, k.usedShown / k.dollars'), 'spentPctOf not capped');
  assert.ok(!app.includes('Math.min(100, s.usedShown / s.received'), 'custCards pct not capped');
  assert.ok(css.includes('.pbar.over'), 'over-full bar style');
  console.log('PASS 282.10 overspend real % + over-full bar');
}
