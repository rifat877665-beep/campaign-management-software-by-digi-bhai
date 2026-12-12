'use strict';
/* Campaign Management Software by Digi Bhai — v2.5.8 build tests.
   Master Prompt 9 Dec 2026 (25 corrections, base v2.5.6).
   P1: update system (items 1+24), margin/dollar fallbacks (3+4),
   completed-customer summary (5), mobile scrolling (14), bridge
   errors + login (22+23). P2: receipt PDF (6), print invoice (7),
   spend controls (17), reports + history (12+13), profit credit
   (21). P3: view-first (25), sorting (19+20), dashboard (8+9+10+11),
   UI polish + icons (15+16, last).
   Financial rules (absolute): usedShown (Completed Used = full
   dollars) unchanged; Customer List active-only via a SEPARATE
   aggregation; Dashboard/Reports keep all values. Version 2.8.10 /
   versionCode 52. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const coreSrc = fs.readFileSync(path.join(SRC, 'core.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const mainSrc = fs.readFileSync(path.join(REPO, 'main.js'), 'utf8');
const preloadSrc = fs.readFileSync(path.join(REPO, 'preload.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
const C = require('../src/core.js');
const DU = require('../src/drive-updater.js');
const Receipt = require('../src/receipt.js');

let passed = 0;
const pending = [];
function check(name, fn) {
  const r = fn();
  if (r && typeof r.then === 'function') {
    pending.push(r.then(() => { passed++; console.log('PASS ' + name); }));
    return;
  }
  passed++;
  console.log('PASS ' + name);
}
const approx = (a, b, eps) => Math.abs(a - b) < (eps || 0.01);
const SETTINGS = { marginPct: 23, baseRate: 136.5, lowFundUsd: 5 };

/* ---------- Items 3+4: margin + rate fall back to Settings defaults ---------- */
check('item 3+4: ৳5000, no margin/rate stored → 23% margin = ৳1150, net ৳3850, $28.21 at 136.5', () => {
  const k = C.calcTx({ paid: 5000, marginPct: 0, rate: 0, used: 0, status: 'Running' }, SETTINGS);
  assert.strictEqual(k.marginPct, 23);
  assert.strictEqual(k.marginCost, 1150);
  assert.strictEqual(k.net, 3850);
  assert.strictEqual(k.rate, 136.5);
  assert.ok(approx(k.dollars, 28.21), 'dollars ' + k.dollars);
});
check('item 3+4: tx with its own margin/rate keeps them (old correct records unchanged)', () => {
  const k = C.calcTx({ paid: 5000, marginPct: 10, rate: 140, used: 0, status: 'Running' }, SETTINGS);
  assert.strictEqual(k.marginPct, 10);
  assert.strictEqual(k.marginCost, 500);
  assert.strictEqual(k.net, 4500);
  assert.strictEqual(k.rate, 140);
  assert.ok(approx(k.dollars, 32.14), 'dollars ' + k.dollars);
});
check('item 3+4: old tx with stored marginPct but no rate → rate falls back, margin kept', () => {
  const k = C.calcTx({ paid: 5000, marginPct: 20, rate: 0, used: 0, status: 'Running' }, SETTINGS);
  assert.strictEqual(k.marginPct, 20);
  assert.strictEqual(k.rate, 136.5);
  assert.ok(approx(k.dollars, 4000 / 136.5), 'dollars ' + k.dollars);
});
check('item 3+4: calcTx without settings keeps the old behaviour (no crash, 0 margin/rate)', () => {
  const k = C.calcTx({ paid: 5000, marginPct: 0, rate: 0, used: 0, status: 'Running' });
  assert.strictEqual(k.marginPct, 0);
  assert.strictEqual(k.marginCost, 0);
  assert.strictEqual(k.dollars, 0);
});
check('item 3: margin % label source — calcTx returns marginPct (marginCell no longer reads undefined)', () => {
  assert.ok(coreSrc.includes('return { paid, marginPct,'), 'calcTx return object carries marginPct');
});

/* ---------- Item 5: Customer List active-only (separate aggregation) ---------- */
function faisalDb() {
  // Faisal example from the Master Prompt: $25.26 spent / $27.64 received / Used $27.64 / Remaining $0.
  const c = { id: 'c1', name: 'Md Faisal Habib', phone: '01700000000', page: 'Faisal Page' };
  const tx = { id: 't1', customerId: 'c1', date: '2026-12-08', paid: 4890, marginPct: 23, rate: 136.5, used: 25.26, status: 'Completed' };
  // 4890 − 23% = 3765.3; 3765.3 / 136.5 = 27.585… ≈ $27.59 — use the
  // canonical $27.64 case by construction below instead.
  const tx2 = { id: 't2', customerId: 'c1', date: '2026-12-08', paid: 4902, marginPct: 23, rate: 136.5, used: 25.26, status: 'Completed' };
  void tx;
  return { settings: SETTINGS, customers: [c], tx: [tx2], fund: [], dollarPurchases: [] };
}
check('item 5: fully-Completed customer → active summary is all zeros, status stays Completed', () => {
  const db = faisalDb();
  const k = C.calcTx(db.tx[0], db.settings);
  assert.ok(approx(k.dollars, 27.64, 0.02), 'received $' + k.dollars);
  assert.strictEqual(k.usedShown, k.dollars, 'usedShown = full dollars');
  assert.strictEqual(k.remaining, 0);
  const a = C.customerActiveSummary(db, db.customers[0]);
  assert.strictEqual(a.status, 'Completed');
  assert.strictEqual(a.paid, 0);
  assert.strictEqual(a.received, 0);
  assert.strictEqual(a.used, 0);
  assert.strictEqual(a.usedShown, 0);
  assert.strictEqual(a.remaining, 0);
  assert.strictEqual(a.count, 1, 'tx count kept from the full summary');
});
check('item 5: full customerSummary still keeps all values (Dashboard/Reports/WhatsApp/receipt untouched)', () => {
  const db = faisalDb();
  const f = C.customerSummary(db, db.customers[0]);
  assert.ok(f.paid > 0 && f.received > 0 && f.usedShown > 0, 'full summary keeps history');
  assert.strictEqual(f.status, 'Completed');
});
check('item 5: mixed customer → active summary counts only the active tx', () => {
  const db = faisalDb();
  db.tx.push({ id: 't3', customerId: 'c1', date: '2026-12-09', paid: 1000, marginPct: 23, rate: 136.5, used: 2, status: 'Running' });
  const a = C.customerActiveSummary(db, db.customers[0]);
  assert.strictEqual(a.count, 2, 'count is the full count');
  assert.strictEqual(a.paid, 1000, 'only the active tx is counted');
  assert.ok(approx(a.received, 770 / 136.5), 'received ' + a.received);
  assert.strictEqual(a.status, 'Active');
});
check('item 5: only custTable/custCards use the active summary', () => {
  assert.ok(appSrc.includes('customerActiveSummary'), 'app.js calls customerActiveSummary');
  assert.ok(coreSrc.includes('function customerActiveSummary'), 'core.js defines it');
  const dash = appSrc.slice(appSrc.indexOf('function viewDashboard'), appSrc.indexOf('function custRows'));
  assert.ok(!dash.includes('customerActiveSummary'), 'Dashboard does not use the active summary');
});

/* ---------- Items 19+20: status-rank sort ---------- */
check('item 19+20: sort order Due → Pending → Running → Completed; date-desc inside a rank', () => {
  const rows = [
    { id: 'a', date: '2026-12-09', paid: 1000, marginPct: 23, rate: 100, used: 0, status: 'Completed' },
    { id: 'b', date: '2026-12-08', paid: 1000, marginPct: 23, rate: 100, used: 0, status: 'Running' },
    { id: 'c', date: '2026-12-09', paid: 1000, marginPct: 23, rate: 100, used: 0, status: 'Pending' },
    { id: 'd', date: '2026-12-07', paid: 1000, marginPct: 23, rate: 100, used: 20, status: 'Running' }, // overspent → Due
    { id: 'e', date: '2026-12-09', paid: 1000, marginPct: 23, rate: 100, used: 0, status: 'Running' },
    { id: 'f', date: '2026-12-06', paid: 1000, marginPct: 23, rate: 100, used: 0, status: 'Pending' },
  ];
  const out = C.sortTxByStatus(rows).map(r => r.id);
  assert.deepStrictEqual(out, ['d', 'c', 'f', 'e', 'b', 'a']);
  assert.strictEqual(C.calcTx(rows[3]).status, 'Due', 'overspent Running derives Due');
});

/* ---------- Item 21 (v2.7.4): the Bought suggestion is GONE ---------- */
check('item 21 (v2.7.4): no profitLoadSuggestion any more — the fund form has no Bought field, Credit is a separate entry', () => {
  assert.strictEqual(typeof C.profitLoadSuggestion, 'undefined', 'profitLoadSuggestion removed in v2.7.4');
  assert.strictEqual(typeof C.profitAppliedAmount, 'undefined', 'profitAppliedAmount removed in v2.7.4');
  assert.ok(!appSrc.includes('name="boughtUsd"'), 'no Bought ($) field in the fund form');
  assert.ok(!appSrc.includes('fund.creditZero'), 'the $0-credit hint keys are gone');
  assert.ok(!appSrc.includes('fund.creditZeroBought'), 'the bought-amount hint key is gone');
  assert.ok(appSrc.includes("t('fund.creditSection')"), 'the fund view shows a Credit (expense) section');
  const db = { settings: SETTINGS, customers: [], tx: [], fund: [], dollarPurchases: [] };
  assert.deepStrictEqual(C.profitCreditSummary(db), { total: 0, applied: 0, outstanding: 0 }, '$0 credit with no orders');
});

/* ---------- Item 6: receipt/invoice show the CUSTOMER view ----------
   v2.5.9 (item 49, user-confirmed): the customer receipt/invoice shows
   Used = usedShown — for a Completed order the FULL received dollars
   ($27.64), Remaining $0. The real Meta spend ($25.26) and the $2.38
   Additional Profit gap are owner-internal and never appear on a
   customer document. (Fund + audit still keep the raw spend.) */
check('item 6: buildReceipt/buildInvoice show usedShown (customer view)', () => {
  const db = faisalDb();
  const r = Receipt.buildReceipt(db, db.tx[0], C);
  /* Fixture: paid 4902, margin 23%, rate 136.5 -> dollars 27.6523...,
     displayed $27.65; the live Faysal case is $27.64. Either way the
     receipt shows the FULL received dollars, not the $25.26 Meta spend. */
  assert.ok(approx(r.used, 27.65, 0.01), 'receipt used = usedShown $27.65 for the Completed order, got ' + r.used);
  assert.strictEqual(r.remaining, 0, 'receipt remaining is $0 for the Completed order');
  const inv = Receipt.buildInvoice(db, db.customers[0], C);
  assert.ok(inv.items.length >= 1 && approx(inv.items[0].used, 27.65, 0.01), 'invoice item used = usedShown');
  assert.ok(approx(inv.totals.used, 27.65, 0.01), 'invoice totals used = usedShown');
});

/* ---------- Items 1+24: updater — auto-check + cache-buster ---------- */
check('item 1+24: version constants are 2.7.4 / 38 everywhere', () => {
  assert.strictEqual(DU.APP_VERSION, '2.8.10');
  assert.strictEqual(DU.APP_VERSION_CODE, 52);
  assert.strictEqual(pkg.version, '2.8.10');
  assert.ok(/versionCode 52/.test(gradle), 'gradle versionCode 52');
  assert.ok(/versionName "2.8.10"/.test(gradle), 'gradle versionName 2.8.1');
  assert.ok(htmlSrc.includes('Version 2.8.10'), 'index.html verTxt 2.7.4');
});
check('item 1: auto update check scheduled once after launch (~30s), silent unless an update exists', () => {
  assert.ok(appSrc.includes('function scheduleAutoUpdateCheck'), 'scheduler defined');
  assert.ok(appSrc.includes('scheduleAutoUpdateCheck()'), 'scheduler called at init');
  assert.ok(appSrc.includes('30 * 1000'), '30s delay');
  assert.ok(appSrc.includes('upd.availableToast'), 'toast only when an update is available');
});
check('item 24: cache-buster — checkForUpdate sends ?_= on the API URL', async () => {
  let seenUrl = '';
  const fakeFetch = async (url) => {
    seenUrl = String(url);
    return { ok: true, status: 200, json: async () => ({ tag_name: 'v2.5.9', draft: false, prerelease: false, body: 'x', assets: [] }) };
  };
  const r = await DU.checkForUpdate({ fetchImpl: fakeFetch, currentVersion: '2.5.8', apiUrl: 'https://api.github.com/repos/x/y/releases/latest' });
  assert.ok(seenUrl.includes('_='), 'API URL carries a cache-buster: ' + seenUrl);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.available, true);
  assert.strictEqual(r.latest, '2.5.9'); /* মক রিলিজের tag — বর্তমান ভার্সন নয়, বদলানো যাবে না */
  assert.ok(typeof DU.cacheBustedUrl === 'function', 'cacheBustedUrl exported');
  assert.ok(DU.cacheBustedUrl('https://example.invalid/a').includes('_='), 'cacheBustedUrl appends ?_=');
  assert.strictEqual(DU.cacheBustedUrl('https://example.invalid/a', true), 'https://example.invalid/a', 'noCacheBuster opt-out works');
});

/* ---------- Item 14: phone #view scroll root cause ---------- */
check('item 14: main has min-height:0 so #view can shrink and scroll', () => {
  assert.ok(cssSrc.includes('main{flex:1;min-width:0;min-height:0;'), 'main flex rule carries min-height:0');
  assert.ok(cssSrc.includes('#view{flex:1;overflow:auto;padding:10px 26px 30px}'), '#view is the scroll container');
});

/* ---------- Item 2: Completed bar is blue, not red ---------- */
check('item 2: Completed progress bar / % use the blue class, not red', () => {
  assert.ok(cssSrc.includes('.pbar.b i{background:#006CFF}'), 'blue bar CSS');
  assert.ok(cssSrc.includes('.used-pct.b{color:#006CFF}'), 'blue % CSS');
  assert.ok(appSrc.includes("spentBarClsOf"), 'bar class helper present');
  assert.ok(/spentBarClsOf[\s\S]{0,300}?'b'/.test(appSrc), 'Completed maps to the blue class');
});

/* ---------- Item 25: view-first ---------- */
check('item 25: tx + fund detail views exist; list rows no longer carry Edit/Delete', () => {
  assert.ok(appSrc.includes('function viewTxDetail'), 'tx detail view');
  assert.ok(appSrc.includes('function viewFundDetail'), 'fund detail view');
  assert.ok(appSrc.includes('data-act="viewTx"'), 'View action on tx rows/cards');
  assert.ok(appSrc.includes('data-act="viewFund"'), 'View action on fund rows/cards');
  const txTable = appSrc.slice(appSrc.indexOf('function txTable()'), appSrc.indexOf('function txCards()'));
  const txCards = appSrc.slice(appSrc.indexOf('function txCards()'), appSrc.indexOf('function viewTx('));
  assert.ok(!txTable.includes('data-act="editTx"') && !txTable.includes('data-act="delTx"'), 'tx table has no Edit/Delete');
  assert.ok(!txCards.includes('data-act="editTx"') && !txCards.includes('data-act="delTx"'), 'tx phone cards have no Edit/Delete');
  assert.ok(txTable.includes('data-act="viewTx"'), 'tx table has View');
  // Edit/Delete still exist — inside the detail views, not on the lists.
  assert.ok(appSrc.includes('data-act="editTx"'), 'Edit kept in the detail view');
  assert.ok(appSrc.includes('data-act="delTx"'), 'Delete kept in the detail view');
});

/* ---------- Item 17: spend buttons only on active orders ---------- */
check('item 17: + Spend / Set Total Spend are gated on status !== Completed and !== Carry Forward', () => {
  const gated = (appSrc.match(/tx\.status !== 'Completed' && tx\.status !== 'Carry Forward' && tx\.lifecycleStatus !== 'Archived' \? `<button class="btn pri sm" data-act="addUse"/g) || []).length;
  assert.ok(gated >= 1, 'tx detail view gates spend buttons');
  const table = appSrc.slice(appSrc.indexOf('function txTable()'), appSrc.indexOf('function txCards()'));
  assert.ok(table.includes("tx.status !== 'Completed' && tx.status !== 'Carry Forward' && tx.lifecycleStatus !== 'Archived' ? `<button class=\"btn sm\" data-act=\"addUse\""), 'tx table gates spend buttons on Completed and Carry Forward');
  assert.ok(appSrc.includes("tx.status !== 'Completed'"), 'spend gating present');
});

/* ---------- Items 8+9+10+11: dashboard ---------- */
check('item 8: Additional Profit is a collapsed bar with Show/Hide details + scroll box', () => {
  assert.ok(appSrc.includes('profitExpanded'), 'collapse state exists');
  assert.ok(appSrc.includes('settle.showDetails'), 'Show details key used');
  assert.ok(appSrc.includes('settle.hideDetails'), 'Hide details key used');
  assert.ok(appSrc.includes('profit-bar-total'), 'collapsed total bar');
  assert.ok(cssSrc.includes('.list-scroll{max-height:220px;overflow-y:auto'), 'fixed-height scroll box pattern');
});
check('item 9: Campaign Status donut stays visible on the Dashboard (phone too)', () => {
  assert.ok(!/\.dash-donut\{display:none\}/.test(cssSrc), 'no rule hides .dash-donut on mobile');
  assert.ok(appSrc.includes('dash-donut'), 'Dashboard renders the donut');
});
check('item 10: Dashboard has an inline dollar-rate editor', () => {
  assert.ok(appSrc.includes('dashRate'), 'rate input on the Dashboard');
  assert.ok(appSrc.includes('saveDashRate'), 'rate save action');
  assert.ok(appSrc.includes('dash.rateEditLabel'), 'rate editor label key');
});
check('item 11: Recent Transactions list is inside a fixed-height scroll container', () => {
  assert.ok(cssSrc.includes('.recent-scroll{max-height:340px;overflow-y:auto'), 'recent-scroll CSS');
  assert.ok(appSrc.includes('recent-scroll'), 'Dashboard recent list uses it');
});

/* ---------- Items 12+13: reports ---------- */
check('item 12: Generate report now produces a real snapshot + Copy/Share', () => {
  assert.ok(appSrc.includes('generatedReport'), 'generated snapshot state');
  assert.ok(appSrc.includes('rep.generatedTitle'), 'generated report card');
  assert.ok(appSrc.includes('copyGeneratedReport'), 'copy action');
  assert.ok(appSrc.includes('shareGeneratedReport'), 'share action');
  assert.ok(appSrc.includes('rep.reportReady'), 'ready toast');
});
check('item 13: Reports have a per-customer History button opening a full history modal', () => {
  assert.ok(appSrc.includes('function custHistory'), 'history modal');
  assert.ok(appSrc.includes('rep.historyBtn'), 'History button key');
  assert.ok(appSrc.includes('data-act="custHistory"'), 'History action on report rows');
});

/* ---------- Item 22: bridge errors are plain Bangla ---------- */
check('item 22: Command Check explains before re-auth and maps Drive errors to plain text', () => {
  assert.ok(appSrc.includes('function bridgePlainErrorText'), 'error mapper');
  assert.ok(appSrc.includes('bridge.notLinkedPlain'), 'plain not-linked message');
  assert.ok(appSrc.includes('bridge.reauthAsk'), 'asks before re-auth');
  assert.ok(appSrc.includes('bridge.errNetwork'), 'network error text');
  assert.ok(appSrc.includes('bridge.errTokenExpired'), 'token-expired text');
  assert.ok(appSrc.includes("t('bridge.skipped')"), 'failure toast keeps the skipped prefix (v2.4.4) with the plain error as its reason');
  assert.ok(appSrc.includes("if (e === 'busy') return t('bridge.cycleReason.busy');"), 'known cycle reasons map to their plain translated text');
  assert.ok(appSrc.includes('await ensureDriveToken({ interactive: !!(opts && opts.manual) });'), 'runBridgeCycle passes manual through — re-auth only when the user tapped, after the ask');
  const cb = appSrc.slice(appSrc.indexOf('checkBridge: async ()'), appSrc.indexOf('checkBridge: async ()') + 2000);
  /* v2.5.8 (item 44) — checkBridge now runs runFullSync({ allowReauth });
     the ask still comes first and gates re-auth: declining sets
     allowReauth = false, so runBridgeCycle runs non-interactively. */
  assert.ok(cb.indexOf('bridge.reauthAsk') < cb.indexOf('runFullSync({ allowReauth })'), 'the ask comes before any re-auth attempt');
  assert.ok(cb.includes('allowReauth = false'), 'declining the ask disables re-auth (Firestore still syncs)');
});

/* ---------- Item 6: real PDF path ---------- */
check('item 6: PDF via Electron printToPDF (PC) + Save-as-PDF hint (phone)', () => {
  assert.ok(mainSrc.includes("ipcMain.handle('pdf:print'"), 'main pdf:print handler');
  assert.ok(mainSrc.includes('printToPDF'), 'printToPDF used');
  assert.ok(preloadSrc.includes('printPdf:'), 'preload exposes printPdf');
  assert.ok(appSrc.includes('window.api.printPdf'), 'renderer calls printPdf');
  assert.ok(appSrc.includes('rc.pdf'), 'Download PDF button key');
  assert.ok(!appSrc.replace(/\/\*[\s\S]*?\*\//g,'').includes('window.print()'), 'v2.8.6 print removed, Download PDF only');
});

/* ---------- Item 7: print CSS — no blank first page ---------- */
check('item 7: print CSS has @page, visible modal overflow, static footer, break rules', () => {
  const printBlock = cssSrc.slice(cssSrc.indexOf('@media print{'));
  assert.ok(printBlock.includes('@page{size:A4;margin:12mm}'), '@page A4 + margins');
  assert.ok(printBlock.includes('.modal{box-shadow:none;width:100%;max-height:none;overflow:visible}'), 'modal overflow visible in print');
  assert.ok(printBlock.includes('.modal footer{position:static}'), 'footer static in print');
  assert.ok(printBlock.includes('break-inside:avoid'), 'rows do not split across pages');
  assert.ok(appSrc.includes("document.body.classList.add('has-modal')"), 'modal() sets has-modal (whole app hidden in print)');
});

/* ---------- Item 16: inline SVG icons, no emoji in the replaced spots ---------- */
check('item 16: inline SVG icon set (ic()) + cmd-check button is an SVG, not 🔄', () => {
  assert.ok(appSrc.includes('const ICONS = {'), 'ICONS set defined');
  assert.ok(appSrc.includes('const ic = n =>'), 'ic() helper defined');
  assert.ok(htmlSrc.includes('<svg class="ic-svg"'), 'header cmd-check is inline SVG');
  assert.ok(!htmlSrc.includes('🔄'), 'no 🔄 emoji left in index.html');
  assert.ok(cssSrc.includes('.ic-svg{width:20px;height:20px'), 'icon sizing CSS (v2.5.8 item 32: 20px, bolder)');
  assert.ok(appSrc.includes('stroke-width="2.25"'), 'icons use a bolder stroke (v2.5.8 item 32)');
});

Promise.all(pending).then(() => {
  console.log('\nreview-fixes-257 tests: ' + passed + ' checks passed');
}).catch(e => { console.error(e); process.exit(1); });
