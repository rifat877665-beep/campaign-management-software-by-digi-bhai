'use strict';
/* v2.8.6 checklist A-P (branch dev/v286-a): regression tests. */
const assert = require('assert'), fs = require('fs');
const js = fs.readFileSync('src/app.js', 'utf8'), css = fs.readFileSync('src/styles.css', 'utf8'),
  i18n = fs.readFileSync('src/i18n.js', 'utf8');
const C = require('../src/core.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const fn = (name, next) => js.slice(js.indexOf(name), next ? js.indexOf(next, js.indexOf(name) + 10) : undefined);

/* A/B Customers: View + WhatsApp welcome only, icon-only phone */
const cust = fn('function custTable()', 'function viewCustomers');
ok(!cust.includes('pickSpend') && !cust.includes('addUse'), 'A: no spend/total in Customers');
ok(cust.includes('data-act="waWelcome"') && cust.includes('data-act="profile"'), 'A: View + WhatsApp only');
ok(cust.includes('btn wa icon-only" data-act="waWelcome"'), 'A: phone WhatsApp icon-only green');
ok(css.includes('td.act.cust-act{width:132px'), 'A: PC action column narrow');
ok(cust.includes('${q.text}'), 'A/G: phone card % uses 2-decimal over text');
/* B welcome core */
const db = C.ensure(C.defaultDb());
const c1 = { id: 'c1', name: 'A', phone: '01712345678', note: 'second 01812345678' };
assert.strictEqual(C.messageFor(db, c1, 'welcome'),
  'আসসালামু আলাইকুম, মোকাম্মেল হক মান্নুর পক্ষ থেকে আপনাকে স্বাগতম।'); n++;
ok(!C.messageFor(db, c1, 'welcome').includes('$'), 'B: welcome has no figures');
assert.strictEqual(C.waNumbersFor(c1).length, 2); n++;
assert.strictEqual(C.waNumbersFor({ phone: '123', note: '' }).length, 0); n++;
ok(fn('function openWaWelcome', 'const actions').includes('numbers.length === 1'), 'B: single number opens directly');
ok(js.includes("['tWel', 'set.tplWelcome'"), 'B: welcome template editable in Settings');
ok(js.includes('function collectTemplates()') && js.includes("welcome: v('#tWel'"), 'B/D: welcome template saved via collectTemplates, not wiped');

/* C profile per-campaign, print removed */
const prof = fn('function profileCampActions', 'function txOrdinal');
ok(prof.includes('data-act="addUse"') && prof.includes('data-act="setTotalSpend"'), 'C: per-campaign spend+total');
ok(prof.includes('data-tx="${tx.id}" data-kind="update"'), 'C: per-campaign WhatsApp update');
ok(prof.includes('disabled title="${esc(t(\'p2.spendBlocked\'))}"'), 'C: Completed/Archived spend disabled with reason');
ok(!prof.includes('pickSpend') && !prof.includes('profile.print'), 'C: no picker detour, no Print');
ok(prof.includes("t('common.edit')") && prof.includes("t('profile.invoice')"), 'C: Edit + Invoice path kept');
ok(!js.replace(/\/\*[\s\S]*?\*\//g, '').includes('window.print()'), 'L: print removed everywhere (code, not comments)');
ok(!js.includes("data-act=\"print\""), 'L: no print button');

/* D WhatsApp preview editable + copy + type after campaign */
const wa = fn('function openWaPreview', 'const actions');
ok(wa.includes('name="waMsg"') && !wa.includes('readonly'), 'D: preview editable');
ok(wa.includes('copyWaMsg') && wa.includes('name="waType"'), 'D: copy + type selector');
ok(wa.includes('waPhone') && wa.includes('campLabelCode(tx)'), 'D: preview number+campaign+type+message');
ok(js.includes('openWaPreview({ c, tx, type: \'update\', msg: Receipt.receiptShareText(r)'), 'D: receipt share via preview+number');

/* E checkbox gating root cause + double-submit */
ok(js.includes("el.type === 'checkbox' ? (el.checked ? (el.value || 'on') : '')"), 'E: unticked checkbox is falsy');
ok(js.includes('if (ov._saving) return;'), 'E: double-submit guard');
for (const k of ['p2.confirmSpend', 'p2.confirmTotalSpend', 'p2.confirmPause', 'p2.confirmArchive', 'p2.confirmTopUp', 'p2.confirmCutover'])
  ok((i18n.split("'" + k + "':").length - 1) === 2, 'E: per-action confirm EN+BN ' + k);
ok(js.includes("if(!d.confirmTopUp)"), 'E: top-up tick gated');
ok(js.includes('checkboxLabel: t(\'p2.confirmCutover\')'), 'E: cutover tick gated');
ok((js.match(/check-row/g) || []).length >= 8, 'E: check-row same line in popups');

/* F dashboard donut Paused/Archived + recent columns */
ok(js.includes('statusDonutParts()') && js.includes("st.Archived++") && js.includes("st.Paused++"), 'F/K: donut Paused/Archived separate');
const dash = fn('function viewDashboard', 'function custRows');
ok(dash.includes('<th class="trans-col">') && dash.includes('class="trans-col" title='), 'F: recent header/body columns match');
ok(css.includes('--gap:14px') && css.includes('.kpi .sub{min-height'), 'F: spacing token + KPI sub one line');

/* G filter clarity + overspend real % */
ok(js.includes("f.status === 'Paused' ? (tx.lifecycleStatus === 'Paused' && tx.status !== 'Pending')"), 'G/I: Paused filter excludes Pending');
ok(js.includes("f.status === 'Active' ? ((k.status === 'Active' || k.status === 'Due') && tx.lifecycleStatus !== 'Paused')"), 'G/T: Active filter excludes Paused, includes Due');
ok(js.includes('complete && !(received > 0 && used > received + 0.005)'), 'G: completed overspend shows real %');

/* H form/lifecycle/carry */
ok(!js.includes("t('p2.campaignIdPending')"), 'H: auto Campaign/Customer ID fields removed');
ok(js.includes("t('p2.invalidCombo')") && js.includes("t('p2.invalidMargin')") && js.includes("t('p2.invalidMetaId')"), 'H: combo/margin/Meta-ID validation');
ok(js.includes('campCode(stx)') && js.includes('fdate(e.date)'), 'H: carry source CAMP/page/date');
ok(js.includes("['paid', 'rate', 'marginPct'].forEach(n => { if (g(n)) g(n).disabled = false; })"), 'H: carry customer change re-enables fields');

/* J/K fund + reports */
ok(js.includes('id="fundQ"') && js.includes('fund-status-badge'), 'J: fund search + small status badge');
ok(js.includes("t('rep.dateRangeInvalid')"), 'K/G: From>To validation');
ok(css.includes('.tablewrap.compact-table table{min-width:0'), 'K: small tables no forced 1060px scroll');
ok(js.includes('compact-table'), 'K: compact table used in reports');

/* O/P parity + version untouched */
for (const k of ['wa.welcomeBtn', 'wa.copy', 'profile.invoice', 'set.tplWelcome', 'rep.dateRangeInvalid', 'fund.searchPh'])
  ok((i18n.split("'" + k + "':").length - 1) === 2, 'O: EN/BN parity ' + k);
assert.strictEqual(JSON.parse(fs.readFileSync('package.json', 'utf8')).version, '2.8.10'); n++;
console.log('v286-checklist PASS', n);
