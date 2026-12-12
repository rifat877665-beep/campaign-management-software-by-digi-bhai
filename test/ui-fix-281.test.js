'use strict';
/* v2.8.1 UI fix (all tabs + phone) regression tests.
   Marker/pattern tests in the same style as review-fixes-*.test.js:
   they pin the user-approved UI behaviour so a later edit cannot
   silently bring back the double scrollbar, the duplicate CAMP text,
   the Settings auto-scroll, or the raw wording. No maths here —
   core.js is untouched by this build. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(REPO, 'src/app.js'), 'utf8');
const css = fs.readFileSync(path.join(REPO, 'src/styles.css'), 'utf8');
const I18n = require('../src/i18n.js');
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

check('281.1 Settings auto-scroll: guarded late restore, user scroll wins', () => {
  const b = fnBody(appSrc, 'function render()');
  assert.ok(b.includes('restoreScrollGuarded'), 'guarded restore exists');
  assert.ok(b.includes('Math.abs(v.scrollTop - lastRestoredTop) > 2'), 'user scroll between restores cancels the late restore');
  assert.ok(b.includes('setTimeout(restoreScrollGuarded, 80)'), 're-restore after async Settings fills');
  assert.ok(b.includes('refreshProofBadges().then(restoreScrollGuarded)'), 'badge resolve cannot drag the page back');
  assert.ok(css.includes('#deviceList{min-height:44px}'), 'device list placeholder fixed height');
  assert.ok(css.includes('#invLogoPrev,#invSigPrev,#invSealPrev{height:80px'), 'invoice previews fixed height');
  assert.ok(css.includes('.about-logo img{width:68px;height:68px'), 'about logo fixed 68px (no image-load jump)');
});

check('281.2 single scroll container + sticky topbar/header/name/action/modal', () => {
  assert.ok(css.includes('.tablewrap{overflow:visible;max-height:none}'), 'table wrapper no longer scrolls (no double scrollbar)');
  assert.ok(css.includes('.list-scroll,.recent-scroll{max-height:none;overflow:visible}'), 'log/recent lists no longer scroll on their own');
  assert.ok(css.includes('.topbar{position:sticky;top:0;z-index:30'), 'top bar sticky (sync pill/Command check/language/New stay)');
  assert.ok(css.includes('thead th.name-col{top:-10px;z-index:7}'), 'Name header sticky top+left');
  assert.ok(css.includes('.modal header{position:sticky;top:0'), 'modal header sticky');
  assert.ok(css.includes('.modal footer{position:sticky;bottom:0'), 'modal/form footer sticky');
  assert.ok(css.includes('.grid,.set-stack{align-items:start}'), 'Settings grid no stretch blank');
  assert.ok(css.includes('*::-webkit-scrollbar{width:8px;height:8px}'), 'slim scrollbar');
});

check('281.3 Campaigns table: order, compact campaign, page truncate, no margin, sortable', () => {
  const b = fnBody(appSrc, 'function txTable()');
  const order = ["sortTh('tx', 'name'", "sortTh('tx', 'date'", "sortTh('tx', 'campaign'", "class=\"page-col\"", "paid-col", "tx.rateCol", "tx.dollarsCol", "tx.usedCol", "sortTh('tx', 'left'", "sortTh('tx', 'status'"];
  let last = -1;
  for (const marker of order) { const i = b.indexOf(marker); assert.ok(i > last, 'column order marker: ' + marker); last = i; }
  assert.ok(b.includes('showMargin ?') && b.includes('tx.marginCol'), 'v2.8.2: margin column only when the eye shows it (default hidden)');
  assert.ok(b.includes('truncWords(tx.page, 4)'), 'page truncated to ~4 words');
  assert.ok(b.includes("campCode(tx)") && b.includes("t('p2.bound')"), 'campaign compact: CAMP + status + Bound');
  const rows = fnBody(appSrc, 'function txRows()');
  for (const k of ['date', 'name', 'campaign', 'left', 'status']) assert.ok(rows.includes("key === '" + k + "'"), 'sortable key ' + k);
  assert.ok(appSrc.includes('sortCol: d =>'), 'sort action toggles asc/desc');
  assert.ok(appSrc.includes("cur.dir === 'desc' ? 'asc' : 'desc'"), 'second click reverses direction');
  assert.ok(appSrc.includes('sort-arrow'), 'active sort arrow rendered');
  const detail = fnBody(appSrc, 'function viewTxDetail(id)');
  assert.ok(detail.includes('tx.marginCol'), 'margin still visible in View');
});

check('281.4 every tab: sticky name + truncate + sortable where useful', () => {
  for (const scope of ['cust', 'fundLoad', 'fundCredit', 'repBal', 'repCamp', 'repCust', 'repMonth']) {
    assert.ok(appSrc.includes("sortTh('" + scope + "'"), 'sortable headers on ' + scope);
    assert.ok(appSrc.includes("applySort('" + scope + "'"), 'sort applied on ' + scope);
  }
  assert.ok((appSrc.match(/class="name-col"/g) || []).length >= 8, 'sticky Name column across tabs');
  assert.ok((appSrc.match(/truncWords\(/g) || []).length >= 10, 'truncation across tabs');
  assert.ok(appSrc.includes('ui.sort = {};'), 'sort resets when leaving a page');
});

check('281.5 duplicate CAMP text fixed (dashboard, detail, cards, picker)', () => {
  assert.ok(appSrc.includes('const campLabelCode'), 'dedupe helper exists');
  assert.ok(!appSrc.includes("campName(tx) + ' (' + campCode(tx) + ')'"), 'no CAMP (CAMP) in titles');
  assert.ok(!appSrc.includes('${esc(campName(tx))} (${esc(campCode(tx))})'), 'no CAMP (CAMP) in headers');
  assert.ok(!appSrc.includes('${esc(campName(tx))} · ${esc(campCode(tx))}'), 'no CAMP · CAMP in detail');
});

check('281.6 Settings: logo beside text, language merged, folds, diagnostics', () => {
  assert.ok(appSrc.includes('class="about-row"'), 'logo beside text row');
  assert.ok(!appSrc.includes("<section class=\"card\"><h3>${esc(t('set.langTitle'))}</h3>"), 'no separate Language card');
  assert.ok(appSrc.includes("data-act=\"setLang\""), 'language switch still reachable (General + top bar)');
  assert.ok(appSrc.includes('<details class="set-fold"><summary>${esc(t(\'set.invTitle\'))}'), 'Invoice folded by default');
  assert.ok(appSrc.includes("t('set.tplVars')"), 'template variables line lives in WhatsApp templates');
  assert.ok(appSrc.includes('audit-head') && appSrc.includes('audit-scroll'), 'v2.8.2: activity log always open, fixed-height scroll');
  const diag = appSrc.slice(appSrc.indexOf('diag-mini'));
  assert.ok(diag.includes('p2.retiredCodes') && diag.includes('p2.auditSynced') && diag.includes('Device ID'), 'retired/audit/Device ID collected in Diagnostics');
});

check('281.7 Meta-ID cutover: confirm + enabled only all-bound + sync healthy', () => {
  assert.ok(appSrc.includes("data-act=\"spendCutover\""), 'cutover button exists');
  assert.ok(appSrc.includes('cutoverReady'), 'readiness computed for the button');
  const b = fnBody(appSrc, 'spendCutover: async () =>');
  assert.ok(b.includes('cut.ready'), 'v2.8.2: re-checked via Running-only cutover eligibility');
  assert.ok(b.includes('pending') && b.includes('lastSyncError'), 're-checked: sync healthy');
  assert.ok(b.includes('confirmBox'), 'confirm before flipping');
  assert.ok(b.includes("db.settings.spendMatchMode = 'meta-id-only'"), 'flips to meta-id-only');
  assert.ok(appSrc.includes("t('p2.spendMatchLegacy')"), 'plain-language mode label, not raw legacy-page');
  assert.ok(appSrc.includes('migDone ? \'\' :'), 'migration buttons hidden once migration is done');
  assert.ok(appSrc.includes('unmatchedN ?'), 'unmatched button only when > 0');
});

check('281.8 new transaction form: editable name label, pending ID only, meta collapsed', () => {
  assert.ok(appSrc.includes("placeholder=\"${esc(t('p2.campaignNamePh'))}\""), 'campaign name is an editable label, not Pending sync');
  assert.ok(!appSrc.includes("t('p2.campaignIdPending')"), 'v2.8.6: auto Campaign ID field removed from form');
  assert.ok(appSrc.includes('<details class="full meta-fold"'), 'Meta binding section collapsed by default');
});

check('281.9 plain wording: fund limit vs Need, carry-forward, archive, audit, version', () => {
  assert.ok(I18n.STRINGS.en['fund.ok'].includes('low-fund limit'), 'fund ok label says what it means');
  assert.ok(!I18n.STRINGS.en['fund.ok'].includes('enough'), 'old confusing label gone');
  assert.ok(I18n.STRINGS.en['cf.carriedLine'].includes('not profit'), 'carry-forward wording: held is not profit');
  assert.ok(I18n.STRINGS.en['p2.archive'].includes('hide from active list'), 'archive wording explains itself');
  assert.ok(appSrc.includes("'p2.confirmArchive'") && appSrc.includes("'p2.confirmPause'"), 'archive/lifecycle checkbox has its own wording');
  assert.ok(appSrc.includes('function auditActLabel'), 'audit trail plain-language labels');
  assert.ok(I18n.STRINGS.en['audit.act.campaign.add'] && I18n.STRINGS.bn['audit.act.campaign.add'], 'audit labels EN+BN');
  assert.ok(appSrc.includes("t('upd.newerThanPublished')"), 'current > published wording');
  assert.ok(I18n.STRINGS.bn['upd.newerThanPublished'].includes('নতুন'), 'BN newer-than-published wording');
});

check('281.10 phone: sticky without eating space + 320px guards, cards preserved', () => {
  assert.ok(css.includes('@media(max-width:380px)'), '320px guard block');
  assert.ok(css.includes('.fund-tabs{position:sticky;top:-10px'), 'fund sub-tabs sticky on phone');
  assert.ok(css.includes('.toolbar{position:sticky;top:-10px'), 'toolbar (search/filter) sticky');
  assert.ok(css.includes('.phone-cards{display:flex'), 'phone card view preserved');
  assert.ok(css.includes('.tablewrap{display:none}'), 'tables still hidden on phone (cards instead)');
});

console.log('ui-fix-281 tests passed (' + passed + ' checks)');
