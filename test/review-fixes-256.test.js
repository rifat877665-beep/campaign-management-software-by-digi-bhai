'use strict';
/* Campaign Management Software by Digi Bhai — v2.5.6 build tests.
   UI-only fix version (user, 8 Dec 2026, 20:12, phone screenshot
   1000086008_0_vmdf.jpg): the Dashboard "Recent transactions" phone
   list (.pr-row) overflowed a ~360px phone — "+ Spend" cut off at the
   right edge, customer name invisible (squeezed to nothing), "left"
   crowding the status badge. Root cause: .pr-row was a single
   non-wrapping flex row (.pr-main flex:1 + .pr-money flex-shrink:0 +
   two flex-shrink:0 buttons); the fixed children exceeded the phone
   width. The component is separate from the Transactions-tab cards
   (.pcard) fixed in v2.5.5 — that is why it was missed.
   Fix: .pr-row is a stacked card (name+date / money+badge / buttons);
   the same structure is applied to the customer-profile tx list and
   the Reports monthly list; the .pr-name CSS conflict (nowrap/ellipsis
   vs -webkit-box line-clamp:2) is resolved to one single-line ellipsis
   rule. PC tables unchanged; settlement model, updater, login and fund
   accounting untouched. Version 2.8.5 / versionCode 47. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
const mainJava = fs.readFileSync(path.join(REPO, 'android/app/src/main/java/com/digibhai/campaignmanager/MainActivity.java'), 'utf8');
const DU = require('../src/drive-updater.js');

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('PASS ' + name);
}

/* ---------- 1. Dashboard recent list: stacked card, no flat row ----------
   v2.5.7: profile button icon is now the inline SVG (item 16), and
   + Spend is gated on active orders (item 17) — the stacked
   name+date / money+badge / buttons structure is unchanged. */
check('dashboard recent list: stacked .pr-row (name+date / money+badge / two buttons)', () => {
  const dash = '<div class="pr-row"><div class="pr-top"><div class="pr-name">${esc(custName(tx.customerId))} · ${esc(campLabel(tx))}</div><div class="pr-date">${fdate(tx.date)}</div></div><div class="pr-row2">${esc(truncWords(tx.page || \'\', 4))}</div><div class="pr-mid"><div class="pr-money"><b class="amt">${usd(k.remaining)}</b><small class="muted">${esc(t(\'tx.left\'))}</small></div>${settleBadge(tx, k)}</div><div class="pr-actions"><button class="btn sm" data-act="profile" data-id="${tx.customerId}">${ic(\'user\')} ${esc(t(\'common.viewProfile\'))}</button>${tx.status !== \'Completed\' && tx.status !== \'Carry Forward\' ? `<button class="btn sm" data-act="addUse" data-id="${tx.id}">${esc(t(\'tx.addSpend\'))}</button>` : \'\'}</div></div>';
  assert.ok(appSrc.includes(dash), 'dashboard phone-list uses the stacked .pr-row');
  assert.ok(!appSrc.includes('<div class="pr-row"><div class="pr-main">'), 'no old flat .pr-row with .pr-main left anywhere');
  // The badge sits in the money row (row 2), not inside the name block —
  // that is what kept it from crowding the "left" label.
  const dashRow = appSrc.slice(appSrc.indexOf(dash), appSrc.indexOf(dash) + dash.length);
  assert.ok(dashRow.indexOf('${settleBadge(tx, k)}') > dashRow.indexOf('<div class="pr-mid">'), 'badge is in the money row');
  assert.ok(dashRow.indexOf('${settleBadge(tx, k)}') < dashRow.indexOf('<div class="pr-actions">'), 'badge is before the buttons row');
  // Both buttons keep their actions (profile opens the customer, + Spend adds spend).
  assert.ok(dashRow.includes('data-act="profile"'), 'View Profile action kept');
  assert.ok(dashRow.includes('data-act="addUse"'), 'Add Spend action kept');
});

/* ---------- 2. Profile tx list + Reports monthly rows: same structure ---------- */
check('profile tx list + reports monthly rows use the same stacked .pr-row', () => {
  const prof = '<div class="pr-row"><div class="pr-top"><div class="pr-name">${esc(campLabel(tx))}<br>${bdt(k.paid)} → ${usd(k.dollars)}</div><div class="pr-date">${fdate(tx.date)}</div></div><div class="pr-mid"><div class="pr-money"><b class="amt ${negCls(k.remaining)}">${usd(k.remaining)}</b><small class="muted">${esc(t(\'tx.left\'))}</small></div>${settleBadge(tx, k)}</div><div class="pr-actions profile-camp-actions">';
  assert.ok(appSrc.includes(prof), 'profile phone-list uses the stacked .pr-row');
  assert.ok(appSrc.includes('data-act="receipt" data-id="${tx.id}"'), 'profile receipt button kept');
  const rep = '<div class="pr-row"><div class="pr-top"><div class="pr-name">${esc(txCountText(x.n))} · ${bdt(x.paid)}</div><div class="pr-date">${x.k.slice(5)}/${x.k.slice(0, 4)}</div></div><div class="pr-mid"><div class="pr-money"><b class="amt">${bdt(x.paid)}</b><small class="muted">${esc(t(\'rep.collectedCol\'))}</small></div></div></div>';
  assert.ok(appSrc.includes(rep), 'reports monthly rows use the stacked .pr-row (no buttons)');
  assert.strictEqual((appSrc.match(/<div class="pr-row">/g) || []).length, 4, 'exactly four .pr-row sites, all stacked (v2.5.7 item 13 adds the Reports History modal, same pattern)');
});

/* ---------- 3. CSS: stacked card, 44px buttons, one .pr-name rule ---------- */
check('CSS: .pr-row is a stacked column card; buttons 44px; one .pr-name rule', () => {
  assert.ok(cssSrc.includes('.pr-row{display:flex;flex-direction:column;align-items:stretch;gap:8px;'), '.pr-row stacks vertically');
  assert.ok(cssSrc.includes('.pr-top{display:flex;align-items:baseline;gap:8px;min-width:0}'), '.pr-top row exists');
  assert.ok(cssSrc.includes('.pr-mid{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}'), '.pr-mid row exists');
  assert.ok(cssSrc.includes('.pr-actions{display:flex;gap:8px}'), '.pr-actions row exists');
  assert.ok(cssSrc.includes('.pr-actions .btn{flex:1 1 0;min-width:0;min-height:44px;'), 'action buttons share the width, 44px tall');
  assert.ok(cssSrc.includes('.pr-actions .btn.icon-only{flex:0 0 auto;width:44px;min-width:44px;padding:0}'), 'icon-only actions stay 44px');
  // The .pr-name conflict is resolved: exactly one .pr-name rule, single-line ellipsis.
  assert.strictEqual((cssSrc.match(/\.pr-name\{/g) || []).length, 1, 'exactly one .pr-name rule');
  assert.ok(cssSrc.includes('.pr-name{flex:1;min-width:0;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'), '.pr-name is single-line ellipsis');
  assert.ok(!cssSrc.includes('.pr-name{display:-webkit-box'), 'the -webkit-box line-clamp override is gone');
  assert.ok(!/\.pr-name\{[^}]*line-clamp/.test(cssSrc), 'no line-clamp in the .pr-name rule');
  assert.ok(!cssSrc.includes('.pr-row .btn{flex-shrink:0}'), 'the flat-row button rule is gone');
});

/* ---------- 4. PC Dashboard table unchanged ---------- */
check('PC dashboard recent table: v2.8.1 Name first (sticky) + Campaign + Page truncated', () => {
  assert.ok(appSrc.includes('<th class="name-col">${esc(t(\'common.name\'))}</th><th class="date-col">${esc(t(\'common.date\'))}</th><th>${esc(t(\'p2.campaign\'))}</th><th class="trans-col">${esc(t(\'tx.transCol\'))}</th><th class="page-col">${esc(t(\'common.page\'))}</th>'), 'PC recent table v2.8.1 column order');
  assert.ok(appSrc.includes('<td class="act"><button class="btn sm" data-act="profile" data-id="${tx.customerId}">'), 'PC table keeps the View Profile button');
});

/* ---------- 5. Version 2.8.5 / versionCode 47 everywhere ---------- */
check('version 2.8.2 / versionCode 47 stamped everywhere; no Portable', () => {
  assert.strictEqual(pkg.version, '2.8.5', 'package.json version');
  assert.strictEqual(DU.APP_VERSION, '2.8.5', 'drive-updater APP_VERSION');
  assert.strictEqual(DU.APP_VERSION_CODE, 47, 'drive-updater APP_VERSION_CODE');
  assert.ok(/versionCode 47\b/.test(gradle), 'build.gradle versionCode 47');
  assert.ok(/versionName "2.8.5"/.test(gradle), 'build.gradle versionName 2.8.1');
  assert.ok(htmlSrc.includes('Version 2.8.5'), 'index.html verTxt 2.5.6');
  assert.ok(appSrc.includes("DriveUpdater ? DriveUpdater.APP_VERSION : '2.8.5'"), 'app.js fallback version 2.7.4');
  assert.ok(mainJava.includes('?v=2.8.5'), 'MainActivity error.html ?v=2.8.5');
  assert.ok(!/portable/i.test(JSON.stringify(pkg.scripts || {})), 'no Portable in package scripts');
});

/* ---------- 6. i18n parity (no new strings were needed, but prove it) ---------- */
check('i18n EN+BN parity holds (0 missing keys)', () => {
  const I18n = require('../src/i18n.js');
  const en = I18n.STRINGS.en;
  const bn = I18n.STRINGS.bn;
  const enKeys = Object.keys(en);
  const bnKeys = new Set(Object.keys(bn));
  const missing = enKeys.filter(k => !bnKeys.has(k));
  assert.strictEqual(missing.length, 0, 'missing BN keys: ' + missing.join(', '));
  assert.ok(enKeys.length > 0, 'i18n has keys');
});

/* ---------- 7. usedShown everywhere (v2.5.6, full-review finding) ----------
   The v2.5.5 usedShown rule (Completed = Used full received dollars)
   applied ONLY in the Transactions view. Customers/profile/Reports/
   Dashboard still showed raw Meta spend (Faisal $25.26 · 91% vs
   $27.64 · 100%; Dashboard Remaining $141.12 vs Transactions Left
   $130.53, diff $10.59 = Additional Profit). v2.5.6 applies the rule
   to every display of a Completed order's Used/remaining/percent.
   Display-only: calcTx `used` (real Meta spend) stays unchanged for
   accounting/fund; the receipt/invoice still shows the real spend
   (a customer document — the profit stays hidden from customers). */
const Core = require('../src/core.js');
const Report = require('../src/report.js');
const approx = (a, b) => Math.abs(a - b) < 0.005;
/* Faisal's live order (8 Dec 2026): paid ৳4900, rate 136.5, margin 23%,
   Meta spend $25.26, status Completed -> dollars $27.64, profit $2.38. */
function faisalDb() {
  const db = Core.defaultDb();
  db.customers = [{ id: 'c-faisal', code: 'CUST-001', name: 'Md Faisal Habib', page: 'Md Faisal Habib', phone: '01700000000' }];
  db.tx = [{ id: 'tx-faisal', date: '2026-12-05', customerId: 'c-faisal', page: 'Md Faisal Habib', paid: 4900, marginPct: 23, rate: 136.5, used: 25.26, status: 'Completed', note: '' }];
  return db;
}
function runningDb() {
  const db = faisalDb();
  db.tx[0].status = 'Running';
  return db;
}

check('customerSummary: Completed -> usedShown $27.64, used stays $25.26 (raw), remaining $0', () => {
  const db = faisalDb();
  const s = Core.customerSummary(db, db.customers[0]);
  assert.ok(approx(s.usedShown, 27.641), 'usedShown ' + s.usedShown);
  assert.strictEqual(s.used, 25.26, 'used stays the real Meta spend');
  assert.strictEqual(s.remaining, 0, 'remaining $0');
  assert.strictEqual(s.status, 'Completed', 'status Completed');
});
check('customerSummary: Running -> usedShown == used (no Completed uplift)', () => {
  const db = runningDb();
  const s = Core.customerSummary(db, db.customers[0]);
  assert.ok(approx(s.usedShown, 25.26), 'usedShown == raw used while Running');
  assert.ok(approx(s.remaining, 27.641 - 25.26), 'remaining is dollars - used while Running');
});
check('profitOf: usedShown $27.64 for a Completed order; Dashboard Left == Transactions Left', () => {
  const db = faisalDb();
  const p = Core.profitOf(db, db.tx);
  assert.ok(approx(p.usedShown, 27.641), 'profitOf usedShown ' + p.usedShown);
  assert.strictEqual(p.used, 25.26, 'profitOf used stays raw');
  assert.ok(approx(p.dollars - p.usedShown, 0), 'Dashboard remaining (dollars - usedShown) is $0, matching Transactions Left');
  assert.ok(approx(p.dollars - p.used, 2.381), 'raw dollars - used is the $2.38 Additional Profit, not "left"');
});
check('fundSummary unchanged: fund used is the raw Meta spend ($25.26), not usedShown', () => {
  const db = faisalDb();
  db.fund = [{ id: 'f-1', date: '2026-12-01', source: 'bKash', rate: 130, usd: 100, note: '' }];
  const f = Core.fundSummary(db);
  assert.strictEqual(f.used, 25.26, 'fund used is raw spend');
  assert.ok(approx(f.remaining, 100 - 25.26), 'fund remaining = loaded - raw used');
});
check('Reports balanceRows: Faisal row shows Used $27.64 (usedShown), remaining $0', () => {
  const db = faisalDb();
  const rows = Report.balanceRows(db, Core);
  assert.strictEqual(rows.length, 1, 'one balance row');
  assert.ok(approx(rows[0].used, 27.641), 'balance row used ' + rows[0].used);
  assert.strictEqual(rows[0].remaining, 0, 'balance row remaining $0');
  assert.strictEqual(rows[0].s.used, 25.26, 'the summary underneath still carries raw used');
});
check('WhatsApp messageFor: Completed customer hears Used $27.64, remaining $0.00', () => {
  const db = faisalDb();
  const msg = Core.messageFor(db, db.customers[0], 'update');
  assert.ok(msg.includes('ব্যবহৃত $27.64'), 'message shows usedShown: ' + msg);
  assert.ok(msg.includes('অবশিষ্ট ব্যালেন্স $0.00'), 'message shows $0 remaining: ' + msg);
  assert.ok(msg.includes('প্রাপ্ত $27.64'), 'message shows received $27.64');
});
check('display sites use usedShown; fund/audit keep the raw used', () => {
  const coreSrc = fs.readFileSync(path.join(SRC, 'core.js'), 'utf8');
  const repSrc = fs.readFileSync(path.join(SRC, 'report.js'), 'utf8');
  // Dashboard KPI (totalUsed + Remaining sub).
  assert.ok(appSrc.includes('<b>${usd(all.usedShown)}</b>'), 'dashboard totalUsed KPI uses usedShown');
  assert.ok(appSrc.includes('${esc(t(\'dash.totalUsedSub\'))} ${usd(all.dollars - all.usedShown)}'), 'dashboard Remaining sub uses usedShown');
  // Customers table + phone cards.
  assert.ok(appSrc.includes("usedCellHtml(s.usedShown, s.received, s.status === 'Completed')"), 'customers table uses usedShown fixed-width cell (blue % for Completed)');
  assert.ok(appSrc.includes('const q = usedPct(s.usedShown, s.received, s.status === \'Completed\');'), 'customer cards percent uses usedShown (v2.5.7 item 2: blue % for Completed)');
  assert.ok(appSrc.includes('${esc(t(\'cust.used\'))} ${usd(s.usedShown)}'), 'customer cards amount uses usedShown');
  // Customer profile KPI + per-order table.
  assert.ok(appSrc.includes('<b class="amt">${usd(s.usedShown)}</b>'), 'profile Used KPI uses usedShown');
  assert.ok(appSrc.includes('${usedPctHtml(s.usedShown, s.received, \'\', s.status === \'Completed\')}'), 'profile percent uses usedShown (v2.5.7 item 2: blue % for Completed)');
  assert.ok(appSrc.includes('<td class="r">${usd(k.usedShown)}</td>'), 'profile per-order Used uses usedShown');
  // Add-spend / set-total-spend dialog text (the editable input keeps raw k.used).
  assert.ok(appSrc.includes('${esc(t(\'tx.spentSoFar\'))} ${usd(k.usedShown)}'), 'add-spend dialog shows usedShown');
  assert.ok(appSrc.includes('${esc(t(\'tx.usedCol\'))} ${usd(k.usedShown)}'), 'set-total-spend dialog shows usedShown');
  assert.ok(appSrc.includes('name="used" value="${k.used.toFixed(2)}"'), 'set-total-spend input still edits the raw total');
  // Reports by-customer phone-card Left.
  assert.ok(appSrc.includes('${usd(x.dollars - x.usedShown)}'), 'reports by-customer Left uses usedShown');
  // Reports balanceRows source.
  assert.ok(repSrc.includes('received: s.received, used: s.usedShown, remaining: s.remaining,'), 'balanceRows returns usedShown');
  // Deliberate raw sites: fund + audit keep the real Meta spend.
  assert.ok(coreSrc.includes('const used = db.tx.reduce((s, t) => s + (+t.used || 0), 0);'), 'fundSummary still sums raw tx.used');
  assert.ok(appSrc.includes('audit(\'tx.spend\', custName(tx.customerId) + \' \' + campCode(tx) + \': Used $\' + oldUsed.toFixed(2) + \' → $\' + tx.used.toFixed(2))'), 'audit log keeps raw values');
  /* v2.5.9 (item 49) — the CUSTOMER receipt/invoice now shows usedShown
     (Completed -> full received dollars, Remaining $0): the real Meta
     spend and the Additional Profit gap are owner-internal and must not
     appear on a customer document. */
  const rcSrc = fs.readFileSync(path.join(SRC, 'receipt.js'), 'utf8');
  assert.ok(rcSrc.includes('used: k.usedShown,'), 'receipt shows usedShown (customer view)');
  assert.ok(rcSrc.includes('Math.round(it.usedShown * 100)'), 'invoice totals show usedShown (customer view)');
  assert.ok(!rcSrc.includes('used: k.used,'), 'receipt no longer shows the raw Meta spend');
  assert.ok(!rcSrc.includes('used: s.used,'), 'invoice totals no longer show the raw Meta spend');
});

console.log(`review-fixes-256 tests passed (${passed} checks)`);
