'use strict';
/* Campaign Management Software by Digi Bhai — v2.5.8 build tests.
   User correction 9 Dec 2026 (05:37): her on-device reports are ground
   truth — verify + fix ALL items per her list, each in the RENDERED
   output (smoke258.js), not just by reading code.
   Items 26–35: mobile v2.5.7 test (customer/tx/fund cards, sort,
   icons, Reports Receipt). Items 36–42: PC feedback + Settings
   receipt customization. Items 1–25: Master Prompt regressions.
   Financial rules (absolute): usedShown (Completed Used = full
   dollars) unchanged; Customer List active-only via a SEPARATE
   aggregation; Dashboard/Reports keep all values; receipt/invoice
   keep the REAL Meta spend (used), never usedShown. Version 2.8.2 /
   versionCode 44. */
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
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
const C = require('../src/core.js');
const DU = require('../src/drive-updater.js');
const Receipt = require('../src/receipt.js');
const Bridge = require('../src/bridge-commands.js');
const I18n = require('../src/i18n.js');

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
function fnBody(src, sig) {
  const i = src.indexOf(sig);
  if (i < 0) return '';
  let d = 0, j = i;
  for (; j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (d === 0) return src.slice(i, j + 1); }
  }
  return src.slice(i);
}

/* ---------- Version 2.8.2 / versionCode 44 everywhere ---------- */
check('version 2.8.2 / versionCode 44 stamped everywhere', () => {
  assert.strictEqual(pkg.version, '2.8.2', 'package.json version');
  assert.strictEqual(DU.APP_VERSION, '2.8.2', 'drive-updater APP_VERSION');
  assert.strictEqual(DU.APP_VERSION_CODE, 44, 'drive-updater APP_VERSION_CODE');
  assert.ok(/versionCode 44\b/.test(gradle), 'build.gradle versionCode 44');
  assert.ok(/versionName "2.8.2"/.test(gradle), 'build.gradle versionName 2.8.1');
  assert.ok(htmlSrc.includes('Version 2.8.2'), 'index.html verTxt 2.7.4');
  assert.ok(appSrc.includes("DriveUpdater ? DriveUpdater.APP_VERSION : '2.8.2'"), 'app.js fallback version 2.7.4');
  const mainJava = fs.readFileSync(path.join(REPO, 'android/app/src/main/java/com/digibhai/campaignmanager/MainActivity.java'), 'utf8');
  assert.ok(mainJava.includes('?v=2.8.2'), 'MainActivity error.html ?v=2.8.2');
  assert.strictEqual(pkg.build.win.target.length, 1, 'exactly one win target');
  assert.strictEqual(pkg.build.win.target[0].target, 'nsis', 'the only win target is nsis');
  assert.ok(!pkg.build.portable, 'no portable build config');
  assert.ok(!/portable/i.test(pkg.scripts.dist), 'dist script has no portable');
  assert.ok(pkg.build.win.signAndEditExecutable === true, 'signAndEditExecutable stays true (exe icon)');
});

/* ---------- Items 29/37: customer list sort (Due → Pending → Active/New → Completed) ---------- */
function sortDb() {
  const db = C.ensure(C.defaultDb());
  db.settings.marginPct = 0; db.settings.baseRate = 100;
  const mk = (code, name) => { const c = { id: C.uid(), code, name, page: name + ' Page', phone: '' }; db.customers.push(c); return c; };
  const due = mk('CUST-001', 'Due Man');
  const pend = mk('CUST-002', 'Pend Man');
  const comp3 = mk('CUST-003', 'Done Three');
  const act = mk('CUST-004', 'Act Man');
  mk('CUST-005', 'New Man');
  const comp10 = mk('CUST-010', 'Done Ten');
  db.tx.push(
    { id: 't-due', date: '2026-12-08', customerId: due.id, page: 'Due Man Page', paid: 10000, marginPct: 0, rate: 100, used: 120, status: 'Running', note: '' },
    { id: 't-pend', date: '2026-12-08', customerId: pend.id, page: 'Pend Man Page', paid: 5000, marginPct: 0, rate: 100, used: 0, status: 'Pending', note: '' },
    { id: 't-c3', date: '2026-12-01', customerId: comp3.id, page: 'Done Three Page', paid: 5000, marginPct: 0, rate: 100, used: 20, status: 'Completed', note: '' },
    { id: 't-act', date: '2026-12-08', customerId: act.id, page: 'Act Man Page', paid: 5000, marginPct: 0, rate: 100, used: 10, status: 'Running', note: '' },
    { id: 't-c10', date: '2026-12-07', customerId: comp10.id, page: 'Done Ten Page', paid: 3000, marginPct: 0, rate: 100, used: 5, status: 'Completed', note: '' }
  );
  return { db, comp3 };
}
check('item 29/37: sortCustRows — Due → Pending → Active → New → Completed; same group by Customer ID', () => {
  const { db } = sortDb();
  const rows = db.customers.map(c => ({ c, s: C.customerActiveSummary(db, c) }));
  const sorted = C.sortCustRows(rows).map(r => r.c.code);
  assert.deepStrictEqual(sorted, ['CUST-001', 'CUST-002', 'CUST-004', 'CUST-005', 'CUST-003', 'CUST-010'],
    'Completed always at the bottom, CUST-003 before CUST-010 by ID: ' + sorted.join(','));
  assert.strictEqual(C.custStatusRank('Due'), 0);
  assert.strictEqual(C.custStatusRank('Pending'), 1);
  assert.strictEqual(C.custStatusRank('Active'), 2);
  assert.strictEqual(C.custStatusRank('New'), 2);
  assert.strictEqual(C.custStatusRank('Completed'), 3);
});
check('item 29/37: a new campaign moves a Completed customer back up to their Customer-ID spot', () => {
  const { db, comp3 } = sortDb();
  db.tx.push({ id: 't-c3-new', date: '2026-12-09', customerId: comp3.id, page: 'Done Three Page', paid: 5000, marginPct: 0, rate: 100, used: 0, status: 'Running', note: '' });
  const rows = db.customers.map(c => ({ c, s: C.customerActiveSummary(db, c) }));
  const sorted = C.sortCustRows(rows).map(r => r.c.code);
  assert.deepStrictEqual(sorted, ['CUST-001', 'CUST-002', 'CUST-003', 'CUST-004', 'CUST-005', 'CUST-010'],
    'CUST-003 is Active again, back at its ID spot: ' + sorted.join(','));
  assert.strictEqual(C.customerActiveSummary(db, comp3).status, 'Active');
});
check('item 29/37: sortCustRows does not mutate the input and customerActiveSummary is unchanged', () => {
  const { db } = sortDb();
  const rows = db.customers.map(c => ({ c, s: C.customerActiveSummary(db, c) }));
  const before = rows.map(r => r.c.code).join(',');
  C.sortCustRows(rows);
  assert.strictEqual(rows.map(r => r.c.code).join(','), before, 'input order untouched');
  const done = rows.find(r => r.c.code === 'CUST-003');
  assert.strictEqual(done.s.status, 'Completed');
  assert.strictEqual(done.s.received, 0, 'fully-Completed customer still shows active-only $0 in the list (v2.5.7 item 5)');
});

/* ---------- Item 28: Completed customer bar is blue 100% (not green 0%) ---------- */
check('item 28: usedPct(Complete) is 100% blue even when received is $0 (active-only summary)', () => {
  assert.ok(appSrc.includes("if (complete) return { text: '100%', cls: 'b' };"), 'usedPct returns 100%/blue for Complete first');
  const cards = fnBody(appSrc, 'function custCards()');
  assert.ok(cards.includes("const pct = s.status === 'Completed' ? 100 :"), 'customer card forces 100% for a Completed customer');
  assert.ok(cards.includes("class=\"pbar ${q.cls || 'g'}\""), 'card bar uses the usedPct class (b = blue for Completed)');
});
check('item 26/27: customer card has no Delete in front; Completed card has no spend buttons, only WhatsApp + View', () => {
  const cards = fnBody(appSrc, 'function custCards()');
  assert.ok(!cards.includes('data-act="delCust"'), 'no Delete on the customer card');
  assert.ok(cards.includes("db.tx.some(tx=>tx.customerId===c.id && tx.status!=='Completed' && tx.status!=='Carry Forward')"), 'Phase 2 picker spend buttons gated on any eligible campaign, not latest');
  assert.ok(cards.includes('data-act="wa"'), 'WhatsApp stays in front');
  assert.ok(cards.includes('data-act="profile"'), 'View stays in front');
});

/* ---------- Items 30/31/33: campaign cards — Note + View Profile in front, spend stays for active ---------- */
check('item 30/31/33: tx card — View + Note + View Profile in front; no Edit/Delete; spend only for active orders', () => {
  const cards = fnBody(appSrc, 'function txCards()');
  assert.ok(cards.includes('data-act="viewTx"'), 'View in front');
  assert.ok(cards.includes('data-act="viewNote"'), 'Note in front');
  assert.ok(cards.includes('data-act="profile"'), 'View Profile in front');
  assert.ok(!cards.includes('data-act="editTx"') && !cards.includes('data-act="delTx"'), 'no Edit/Delete on the tx card');
  assert.ok(cards.includes("tx.status !== 'Completed'"), 'spend buttons only for active orders (item 31)');
  assert.ok(cards.includes('spentBarClsOf(k)'), 'bar class comes from spentBarClsOf (blue for Completed, item 33)');
  assert.ok(coreSrc.includes('function sortTxByStatus'), 'tx sort exists in core (Completed last, item 33)');
});

/* ---------- Item 34: fund mobile — View + Edit in front, Delete only inside ---------- */
check('item 34: phone fund card has View + Edit in front, no Delete; PC fund table has View only', () => {
  const body = fnBody(appSrc, 'function viewFund(v, top)');
  const tablePart = body.slice(0, body.indexOf('phone-cards'));
  const cardsPart = body.slice(body.indexOf('phone-cards'));
  assert.ok(cardsPart.includes('data-act="viewFund"') && cardsPart.includes('data-act="editFund"'), 'phone fund card: View + Edit in front');
  assert.ok(!body.includes('data-act="delFund"'), 'no Delete on the fund table or card (detail view only)');
  assert.ok(!tablePart.includes('data-act="editFund"'), 'PC fund table unchanged (item 40)');
});

/* ---------- Items 35/41: Reports — Receipt button per customer ---------- */
check('item 35/41: Reports has a Receipt button next to WhatsApp (daily balance) and next to History (by customer), table + phone cards', () => {
  const body = fnBody(appSrc, 'function viewReports(v, top)');
  const count = (body.match(/data-act="invoice"/g) || []).length;
  assert.ok(count >= 4, 'Receipt (invoice) button in all four Reports spots, found ' + count);
  assert.ok(body.includes('data-act="invoice"'), 'Receipt opens the full customer invoice (all transactions + campaigns)');
  for (const k of ['rep.receiptBtn']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], 'i18n EN+BN: ' + k);
  }
});

/* ---------- Item 36: Dashboard — Morning + Profit side by side; Status full-width ---------- */
check('item 36: Dashboard — Morning Summary + Additional Profit side by side; Campaign Status full-width with bar + metrics', () => {
  assert.ok(appSrc.includes('const morningCard ='), 'morning card extracted');
  assert.ok(appSrc.includes('const profitCard ='), 'profit card extracted');
  assert.ok(appSrc.includes('<div class="grid two eq"'), 'Morning + Profit in a two-equal grid');
  assert.ok(appSrc.includes('const statusCard ='), 'status card extracted');
  assert.ok(appSrc.includes('class="card dash-status dash-donut"'), 'Campaign Status is a full-width card (donut class kept)');
  assert.ok(appSrc.includes('status-flex') && appSrc.includes('status-metrics'), 'status card has the flex layout + metric tiles');
  assert.ok(appSrc.includes('class="pbar b"><i style="width:${completedPct}%'), 'overall completion bar (blue) inside the status card');
  assert.ok(appSrc.includes('dash.activeCustomers'), 'active-customers metric present');
  assert.ok(cssSrc.includes('.status-flex{display:flex'), 'status flex CSS exists');
  assert.ok(cssSrc.includes('.status-metric{'), 'status metric tile CSS exists');
  assert.ok(I18n.STRINGS.en['dash.activeCustomers'] && I18n.STRINGS.bn['dash.activeCustomers'], 'dash.activeCustomers EN+BN');
});

/* ---------- Item 38: customer page buttons respond (press feedback + layout) ---------- */
check('item 38: buttons have press feedback (transition + scale) and touch-action', () => {
  assert.ok(cssSrc.includes('transition:transform .08s ease'), 'button transition exists');
  assert.ok(cssSrc.includes('.btn:active{transform:translateY(1px) scale(.97)'), 'pressed button shrinks + changes colour');
  assert.ok(cssSrc.includes('.icon-btn:active{transform:scale(.92)}'), 'icon buttons shrink on press');
  assert.ok(cssSrc.includes('touch-action:manipulation'), 'no tap delay on buttons');
});

/* ---------- Item 39: campaign table Profile button is icon-only ---------- */
check('item 39: tx table Profile button is icon-only (like Note), with title + aria-label', () => {
  const table = fnBody(appSrc, 'function txTable()');
  assert.ok(table.includes('class="btn sm icon-only" data-act="profile"'), 'Profile is icon-only in the tx table');
  assert.ok(!table.includes("${ic('user')} ${esc(t('common.viewProfile'))}"), 'no Profile text label in the tx table');
});

/* ---------- Item 42: profile receipt order + receipt modal has no Print ---------- */
check('item 42: profile tx list — Receipt next to View, Note last (table + phone list)', () => {
  const prof = fnBody(appSrc, 'function profile(id)');
  const row = prof.slice(prof.indexOf('<td class="act">'));
  const order = ['data-act="viewTx"', 'data-act="receipt"', 'data-act="viewNote"'];
  let last = -1;
  for (const a of order) { const i = row.indexOf(a); assert.ok(i > last, a + ' comes after the previous action'); last = i; }
  assert.ok(prof.includes('data-act="receipt"'), 'phone profile list also has Receipt next to View');
});
check('item 42: receipt modal has NO Print button; invoice modal KEEPS Print + PDF', () => {
  const rec = fnBody(appSrc, 'function showReceipt(txId)');
  assert.ok(!rec.includes('data-act="print"'), 'no Print in the receipt modal');
  assert.ok(rec.includes('data-act="receiptPdf"'), 'receipt PDF download stays');
  const inv = fnBody(appSrc, 'function showInvoice(custId)');
  assert.ok(inv.includes('data-act="print"'), 'invoice Print stays (item 7 flow)');
  assert.ok(inv.includes('data-act="invoicePdf"'), 'invoice PDF download stays');
});

/* ---------- Item 32: icons visibly better (bolder, bigger, chip background, unified gear) ---------- */
check('item 32: icons are bolder + bigger (20px, stroke 2.25), icon-only buttons are tinted chips, gear is unified', () => {
  assert.ok(appSrc.includes('stroke-width="2.25"'), 'ic() uses stroke 2.25');
  assert.ok(appSrc.includes('width="20" height="20"'), 'ic() renders at 20px');
  assert.ok(appSrc.includes("settings: '<circle cx=\"12\" cy=\"12\" r=\"3\""), 'settings gear icon added to ICONS');
  assert.ok(appSrc.includes("gear.innerHTML = ic('settings')"), 'header gear uses the unified settings icon');
  assert.ok(cssSrc.includes('.ic-svg{width:20px;height:20px'), 'icon sizing CSS is 20px');
  assert.ok(cssSrc.includes('.btn.icon-only{background:rgba(0,108,255,.07)}'), 'icon-only buttons are tinted chips');
  assert.ok(cssSrc.includes('.settings-gear .ic-svg{width:22px;height:22px;color:var(--brand)}'), 'header gear is bigger + brand coloured');
  /* the header Command Check icon was a HARDCODED 18px / stroke-2 svg in
     index.html (not ic()) — the rendered smoke caught it: every visible
     icon must be 20px / stroke 2.25, no exceptions. */
  assert.ok(htmlSrc.includes('id="bridgeCheckBtn"'), 'bridgeCheckBtn exists in index.html');
  const m = htmlSrc.match(/<button id="bridgeCheckBtn"[^>]*>([\s\S]*?)<\/button>/);
  assert.ok(m, 'bridgeCheckBtn markup found');
  assert.ok(m[1].includes('width="20" height="20"'), 'bridge icon is 20px, not 18px');
  assert.ok(m[1].includes('stroke-width="2.25"'), 'bridge icon stroke is 2.25, not 2');
  assert.ok(!htmlSrc.includes('width="18" height="18"'), 'no 18px hardcoded icon left in index.html');
});

/* ---------- Item 42 / section K: Settings receipt customization ---------- */
check('receipt customization: new Settings defaults exist and ensure() adds them to old databases', () => {
  const fresh = C.defaultDb();
  for (const k of ['invoiceTitle', 'invoiceExtraText', 'invoiceSignature', 'invoiceSeal']) {
    assert.strictEqual(fresh.settings[k], '', 'default ' + k + ' is empty');
  }
  const old = C.defaultDb();
  delete old.settings.invoiceTitle; delete old.settings.invoiceExtraText;
  delete old.settings.invoiceSignature; delete old.settings.invoiceSeal;
  const merged = C.ensure(old);
  for (const k of ['invoiceTitle', 'invoiceExtraText', 'invoiceSignature', 'invoiceSeal']) {
    assert.strictEqual(merged.settings[k], '', 'ensure() adds ' + k + ' to an old db');
  }
});
check('receipt customization: buildReceipt/buildInvoice carry title/text/extra/logo/signature/seal from Settings', () => {
  const db = C.ensure(C.defaultDb());
  db.settings.marginPct = 0; db.settings.baseRate = 100;
  const c = { id: C.uid(), code: 'CUST-001', name: 'Rahim', page: 'Rahim Page', phone: '01711111111' };
  db.customers.push(c);
  db.tx.push({ id: 'tx-1', date: '2026-12-08', customerId: c.id, page: 'Rahim Page', paid: 5000, marginPct: 0, rate: 100, used: 20, status: 'Completed', note: '' });
  const r0 = Receipt.buildReceipt(db, db.tx[0], C);
  assert.strictEqual(r0.display.title, db.settings.ownerName, 'empty title falls back to the owner name');
  assert.strictEqual(r0.display.text, C.DEFAULT_INVOICE_TEXT, 'empty text falls back to the default text');
  assert.strictEqual(r0.display.extraText, '', 'no extra text by default');
  assert.strictEqual(r0.display.signature, '', 'no signature by default');
  assert.strictEqual(r0.display.seal, '', 'no seal by default');
  assert.strictEqual(r0.used, 50, 'v2.5.9 (item 49): Completed receipt shows usedShown ($50 full dollars), not the raw Meta spend ($20)');
  db.settings.invoiceTitle = 'DigiBhai Agency';
  db.settings.invoiceText = 'ধন্যবাদ।';
  db.settings.invoiceExtraText = 'পরের বার আবার আসবেন।';
  db.settings.invoiceSignature = 'data:image/png;base64,AAA';
  db.settings.invoiceSeal = 'data:image/png;base64,BBB';
  const r1 = Receipt.buildReceipt(db, db.tx[0], C);
  assert.strictEqual(r1.display.title, 'DigiBhai Agency');
  assert.strictEqual(r1.display.text, 'ধন্যবাদ।');
  assert.strictEqual(r1.display.extraText, 'পরের বার আবার আসবেন।');
  assert.strictEqual(r1.display.signature, 'data:image/png;base64,AAA');
  assert.strictEqual(r1.display.seal, 'data:image/png;base64,BBB');
  assert.strictEqual(r1.used, 50, 'custom display does not change the numbers (still usedShown $50)');
  const inv = Receipt.buildInvoice(db, c, C);
  assert.strictEqual(inv.title, 'DigiBhai Agency');
  assert.strictEqual(inv.text, 'ধন্যবাদ।');
  assert.strictEqual(inv.extraText, 'পরের বার আবার আসবেন।');
  assert.strictEqual(inv.signature, 'data:image/png;base64,AAA');
  assert.strictEqual(inv.seal, 'data:image/png;base64,BBB');
  assert.strictEqual(inv.totals.used, 50, 'v2.5.9 (item 49): invoice totals show usedShown ($50), not the raw spend ($20)');
});
check('receipt customization: per-receipt text editor overrides (over) change only the display, never the numbers', () => {
  const db = C.ensure(C.defaultDb());
  db.settings.marginPct = 0; db.settings.baseRate = 100;
  const c = { id: C.uid(), code: 'CUST-001', name: 'Rahim', page: 'Rahim Page', phone: '' };
  db.customers.push(c);
  db.tx.push({ id: 'tx-1', date: '2026-12-08', customerId: c.id, page: 'Rahim Page', paid: 5000, marginPct: 0, rate: 100, used: 20, status: 'Completed', note: '' });
  const over = { invoiceTitle: 'Edited Title', invoiceText: 'Edited text.', invoiceExtraText: 'Edited extra.' };
  const r = Receipt.buildReceipt(db, db.tx[0], C, over);
  assert.strictEqual(r.display.title, 'Edited Title');
  assert.strictEqual(r.display.text, 'Edited text.');
  assert.strictEqual(r.display.extraText, 'Edited extra.');
  assert.strictEqual(r.paid, 5000);
  assert.strictEqual(r.dollars, 50);
  assert.strictEqual(r.used, 50); /* v2.5.9 (item 49): usedShown */
  const inv = Receipt.buildInvoice(db, c, C, over);
  assert.strictEqual(inv.title, 'Edited Title');
  assert.strictEqual(inv.text, 'Edited text.');
  assert.strictEqual(inv.extraText, 'Edited extra.');
  assert.strictEqual(inv.totals.paid, 5000);
  assert.strictEqual(inv.totals.used, 50); /* v2.5.9 (item 49): usedShown */
});
check('receipt customization: bridge allow-list accepts the new receipt settings (and rejects bad images)', () => {
  const good = Bridge.validateSettingsUpdate({
    invoiceTitle: 'DigiBhai Agency',
    invoiceExtraText: 'Extra.',
    invoiceSignature: 'data:image/png;base64,AAA',
    invoiceSeal: ''
  });
  assert.ok(good && good.invoiceTitle === 'DigiBhai Agency', 'title validates');
  assert.ok(good && good.invoiceSignature === 'data:image/png;base64,AAA', 'signature data URL validates');
  assert.ok(good && good.invoiceSeal === '', 'empty seal validates');
  const badSig = (() => { try { Bridge.validateSettingsUpdate({ invoiceSignature: 'data:text/plain;base64,AAA' }); return null; } catch (e) { return e; } })();
  assert.ok(badSig && badSig.code === 'invalid-setting-value', 'non-image signature is rejected');
  const bigSeal = (() => { try { Bridge.validateSettingsUpdate({ invoiceSeal: 'data:image/png;base64,' + 'A'.repeat(300001) }); return null; } catch (e) { return e; } })();
  assert.ok(bigSeal && bigSeal.code === 'invalid-setting-value', 'oversized seal is rejected');
});
check('receipt customization: Settings has title/extra/signature/seal fields + save; receipt/invoice have the Edit-text flow', () => {
  assert.ok(appSrc.includes('id="sInvTitle"'), 'Settings has the receipt title field');
  assert.ok(appSrc.includes('id="sInvSubtitle"'), 'Settings has the second title line field (v2.5.9, item 47)');
  assert.ok(appSrc.includes('id="sInvExtraText"'), 'Settings has the additional-text field');
  assert.ok(appSrc.includes('id="invSigInput"') && appSrc.includes('id="invSealInput"'), 'Settings has signature + seal file inputs');
  assert.ok(appSrc.includes('data-act="invSigUpload"') && appSrc.includes('data-act="invSealUpload"'), 'signature + seal upload buttons exist');
  assert.ok(appSrc.includes('pendingInvoiceSignature') && appSrc.includes('pendingInvoiceSeal'), 'signature + seal are pending until Save (like the logo)');
  assert.ok(appSrc.includes("$('#sInvTitle')") && appSrc.includes("$('#sInvExtraText')"), 'saveInvoiceSettings reads title + extra text');
  assert.ok(appSrc.includes('function receiptSealSigHtml('), 'signature/seal stack helper exists (v2.5.9: vertical, no labels)');
  assert.ok(appSrc.includes('data-act="editReceiptText"') && appSrc.includes('data-act="editInvoiceText"'), 'Edit-text buttons exist on receipt + invoice');
  assert.ok(appSrc.includes('applyReceiptText') && appSrc.includes('resetReceiptText'), 'receipt editor apply/reset actions exist');
  assert.ok(appSrc.includes('applyInvoiceText') && appSrc.includes('resetInvoiceText'), 'invoice editor apply/reset actions exist');
  assert.ok(appSrc.includes('receiptDrafts') && appSrc.includes('invoiceDrafts'), 'per-receipt/invoice drafts exist (Settings untouched by the editor)');
  assert.ok(cssSrc.includes('.rc-sign{'), 'signature/seal stack CSS exists (v2.5.9: vertical stack)');
  for (const k of ['set.invTitleLabel', 'set.invExtraTextLabel', 'set.invSigLabel', 'set.invSealLabel', 'set.invSigUpload', 'set.invSealUpload', 'set.invSigRemove', 'set.invSealRemove', 'set.invSealDefault', 'set.invSealNone', 'rc.editText', 'rc.applyText', 'rc.resetText', 'rc.receiptNo', 'rc.editHint']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], 'i18n EN+BN: ' + k);
  }
});

/* ---------- Regression: Master Prompt items still hold ---------- */
check('regression: usedShown everywhere (Completed $28.21/100%/$0) and active-only list still hold', () => {
  const db = C.ensure(C.defaultDb());
  db.settings.marginPct = 23; db.settings.baseRate = 136.5;
  const c = { id: C.uid(), code: 'CUST-002', name: 'Karim Mia', page: 'Karim Store', phone: '' };
  db.customers.push(c);
  db.tx.push({ id: 'tx-2', date: '2026-11-20', customerId: c.id, page: 'Karim Store', paid: 5000, marginPct: 23, rate: 136.5, used: 20, status: 'Completed', note: '' });
  const k = C.calcTx(db.tx[0], db.settings);
  assert.ok(Math.abs(k.usedShown - 28.21) < 0.01, 'Completed Used = full received dollars: ' + k.usedShown);
  assert.strictEqual(k.remaining, 0, 'Completed Left is $0');
  assert.strictEqual(k.used, 20, 'raw Meta spend stays 20');
  const s = C.customerActiveSummary(db, c);
  assert.strictEqual(s.status, 'Completed');
  assert.strictEqual(s.received, 0, 'fully-Completed customer shows $0 in the list');
  assert.strictEqual(C.profitSummary(db).total, 8.21, 'Additional Profit is still live-derived');
});

/* ---------- Item 43: Drive bridge token expiry — silent refresh + loud banner ---------- */
/* Mock Firebase SDK (compact version of drive-bridge-241.test.js) for the
   silent re-auth unit tests. No live Google, no real Drive. */
function makeMockFirebase43(opts) {
  const o = opts || {};
  const auth = { currentUser: o.signedInUser || null };
  const calls = { signInWithPopup: 0, linkWithPopup: 0 };
  let popupCred = o.popupCred === undefined ? { accessToken: 'silent-reauth-token' } : o.popupCred;
  let popupError = o.popupError || null;
  let lastProviderParams = null;
  class GoogleAuthProvider {
    constructor() { this.scopes = []; this.params = null; }
    addScope(s) { this.scopes.push(s); }
    setCustomParameters(p) { this.params = p; lastProviderParams = p; }
    static credential(idToken, accessToken) { return { providerId: 'google.com', idToken, accessToken }; }
    static credentialFromResult(res) { return res && res._cred ? res._cred : null; }
  }
  const authMod = {
    getAuth: () => auth,
    GoogleAuthProvider,
    signInWithPopup: async (a) => {
      calls.signInWithPopup++;
      if (popupError) throw popupError;
      a.currentUser = { uid: 'uid-silent', email: 's@example.com' };
      return { user: a.currentUser, _cred: popupCred };
    },
    linkWithPopup: async (user, provider) => {
      calls.linkWithPopup++;
      if (popupError) throw popupError;
      return { user, _cred: popupCred };
    },
    signInWithCredential: async (a, cred) => {
      a.currentUser = { uid: 'uid-x', email: 'x@example.com' };
      return { user: a.currentUser, _cred: cred && cred.accessToken ? { accessToken: cred.accessToken } : null };
    },
    signOut: async (a) => { a.currentUser = null; },
    onAuthStateChanged: (a, cb) => { setTimeout(() => cb(a.currentUser), 0); return () => {}; }
  };
  const appMod = { initializeApp: () => ({}) };
  return {
    auth, calls, modules: { authMod, appMod, fsMod: {} },
    getLastProviderParams: () => lastProviderParams,
    setPopupError(e) { popupError = e; }
  };
}
function freshFirebase43(mock) {
  delete require.cache[require.resolve('../src/sync-firebase.js')];
  global.window = { __FIREBASE_CONFIG__: { apiKey: 'fake-key', authDomain: 'digi-bhai-campaign.firebaseapp.com', projectId: 'digi-bhai-campaign', storageBucket: 'digi-bhai-campaign.firebasestorage.app', messagingSenderId: '740436569688', appId: '1:740436569688:web:2140dd00d3274522a1642d' } };
  if (mock && mock.capacitor) global.window.Capacitor = {};
  return require('../src/sync-firebase.js');
}
check('item 43: silent re-auth (PC) — prompt:none, token captured, signed-in user uses linkWithPopup', async () => {
  const mock = makeMockFirebase43({ signedInUser: { uid: 'uid-1', email: 'u@example.com' } });
  const F = freshFirebase43(mock);
  assert.strictEqual(typeof F.trySilentGoogleReauth, 'function', 'trySilentGoogleReauth exported');
  const tok = await F.trySilentGoogleReauth(mock.modules);
  assert.strictEqual(tok, 'silent-reauth-token', 'silent re-auth returns the fresh token');
  assert.strictEqual(F.getGoogleAccessToken(), 'silent-reauth-token', 'token stored in memory (never on disk)');
  assert.deepStrictEqual(mock.getLastProviderParams(), { prompt: 'none' }, 'prompt:none was set on the provider');
  assert.strictEqual(mock.calls.linkWithPopup, 1, 'signed-in user re-auths via linkWithPopup');
  assert.strictEqual(mock.calls.signInWithPopup, 0, 'no sign-in popup for a signed-in user');
});
check('item 43: silent re-auth — signed-out user uses signInWithPopup; popup failure returns null, never throws', async () => {
  const mock = makeMockFirebase43({ signedInUser: null });
  const F = freshFirebase43(mock);
  const tok = await F.trySilentGoogleReauth(mock.modules);
  assert.strictEqual(tok, 'silent-reauth-token', 'signed-out user gets a token via signInWithPopup');
  assert.strictEqual(mock.calls.signInWithPopup, 1, 'signInWithPopup used when signed out');
  mock.setPopupError(Object.assign(new Error('login_required'), { code: 'auth/popup-closed-by-user' }));
  const tok2 = await F.trySilentGoogleReauth(mock.modules);
  assert.strictEqual(tok2, null, 'silent failure (no session/consent) returns null, never throws');
});
check('item 43: silent re-auth — Capacitor (phone) returns null immediately (native refresh owns the phone)', async () => {
  const F = freshFirebase43({ capacitor: true });
  const tok = await F.trySilentGoogleReauth({ authMod: {}, appMod: { initializeApp: () => ({}) }, fsMod: {} });
  assert.strictEqual(tok, null, 'phone never takes the web silent path');
});
check('item 43: recovery clears the dead token, tries silent re-auth, never loops (attempt < 2)', () => {
  assert.ok(appSrc.includes('trySilentDriveReauth'), 'app has the silent re-auth helper');
  assert.ok(appSrc.includes("testSilentReauthImpl"), 'test hook for silent re-auth exists');
  assert.ok(appSrc.includes('setSilentReauthForTest'), '__CMSDB_TEST__ exposes setSilentReauthForTest');
  const rec = appSrc.slice(appSrc.indexOf('async function tryRecoverDriveAuth'));
  assert.ok(rec.includes('clearGoogleAccessToken'), 'dead token is cleared before any refresh attempt');
  assert.ok(rec.indexOf('clearGoogleAccessToken') < rec.indexOf('refreshDriveToken'), 'clear happens BEFORE the refresh attempt');
  assert.ok(rec.includes('trySilentDriveReauth()'), 'silent web re-auth is attempted after native refresh');
  assert.ok(rec.indexOf('trySilentDriveReauth()') > rec.indexOf('refreshDriveToken'), 'order: native refresh first, silent web second');
  const cyc = appSrc.slice(appSrc.indexOf('async function runBridgeCycle'));
  assert.ok(cyc.includes('for (let attempt = 0; attempt < 2; attempt++)'), 'cycle retries at most once (no infinite loop)');
  assert.ok(cyc.includes('tryRecoverDriveAuth(e,'), 'cycle calls the recovery helper on failure');
});
check('item 43: expired-token banner — persistent, on all views, one-tap re-sign-in', () => {
  assert.ok(htmlSrc.includes('id="bridgeBanner"'), 'banner container exists in index.html (under the topbar)');
  assert.ok(appSrc.includes('function bridgeTokenExpired'), 'bridgeTokenExpired() exists');
  assert.ok(appSrc.includes('function renderBridgeBanner'), 'renderBridgeBanner() exists');
  assert.ok(appSrc.includes('renderBridgeBanner();'), 'render() renders the banner on every view');
  assert.ok(appSrc.includes('data-act="bridgeReauthBanner"'), 'banner has the one-tap re-sign-in button');
  assert.ok(appSrc.includes('bridgeReauthBanner: async'), 'banner action exists (no confirmBox — the tap itself is consent)');
  assert.ok(cssSrc.includes('.bridge-banner{display:flex'), 'banner CSS exists');
  assert.ok(cssSrc.includes('[data-theme=dark] .bridge-banner'), 'banner has a dark-theme variant');
  assert.ok(!appSrc.includes("confirmBox(esc(t('bridge.bannerExpired'))"), 'banner re-auth does not ask again with a confirm');
  for (const k of ['bridge.bannerExpired', 'bridge.bannerReauth']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], 'i18n EN+BN: ' + k);
  }
  assert.ok(I18n.STRINGS.bn['bridge.bannerExpired'].includes('আবার সাইন-ইন'), 'banner text tells her to sign in again (BN)');
});

/* ---------- Item 44: reliable three-way sync (Command Check = full sync) ---------- */
check('item 43: banner button is actually clickable (its own delegated handler)', () => {
  assert.ok(appSrc.includes("$('#bridgeBanner').addEventListener('click'"), 'bridgeBanner has a click listener');
  const h = appSrc.slice(appSrc.indexOf("$('#bridgeBanner').addEventListener('click'"));
  assert.ok(h.includes("e.target.closest('[data-act]')") && h.includes('actions[a.dataset.act]'), 'banner clicks dispatch to actions (bridgeReauthBanner)');
  /* ব্যানার #view/#topActions-এর বাইরে — ওই দুই handler-এর আওতায় পড়ে না। */
  assert.ok(htmlSrc.includes('id="bridgeBanner"'), 'banner element exists in index.html');
});
check('item 43: banner appears immediately on auto-cycle failure (no render() needed)', () => {
  const fn = appSrc.slice(appSrc.indexOf('function setBridgeError'));
  assert.ok(fn.includes('renderBridgeBanner();'), 'setBridgeError renders the banner at once — the auto cycle has no render() after it');
  const rb = appSrc.slice(appSrc.indexOf('function renderBridgeBanner'));
  assert.ok(rb.includes("if (!el) return;"), 'banner render is null-safe (early boot)');
  /* অটো চক্রের কলাররা render() ডাকে না — ব্যানার setBridgeError-এর ওপর নির্ভর করে। */
  const autoCallers = (appSrc.match(/runBridgeCycle\(\{ manual: false \}\)/g) || []).length;
  assert.ok(autoCallers >= 2, 'auto cycles exist (interval + first cycle)');
});
check('item 44: doSync returns detail, trySync stays a boolean wrapper (repairSync safe)', () => {
  assert.ok(appSrc.includes('async function doSync(manual, opts)'), 'doSync(manual, opts) exists');
  assert.ok(appSrc.includes('pushed: pendingBefore, pulled: !!r.pulled'), 'doSync reports pushed count + pulled flag on success');
  assert.ok(appSrc.includes('partial: !!r.partial'), 'v2.8.1: doSync reports partial sync (per-record isolation)');
  assert.ok(appSrc.includes("return { ok: false, reason: !syncAdapter ? 'cloud-off' : 'busy'"), 'doSync reports cloud-off/busy reasons');
  assert.ok(appSrc.includes('async function trySync(manual) { return (await doSync(manual)).ok; }'), 'trySync is a boolean wrapper over doSync');
  assert.ok(appSrc.includes('const ok = await trySync(false);'), 'repairSync still uses the boolean trySync');
  assert.ok(appSrc.includes('opts.quiet'), 'doSync has a quiet mode (full sync reports once, not per part)');
});
check('item 44: runFullSync runs all three parts in order, no silent step', () => {
  assert.ok(appSrc.includes('async function runFullSync(opts)'), 'runFullSync exists');
  const fn = appSrc.slice(appSrc.indexOf('async function runFullSync'));
  assert.ok(fn.indexOf('doSync(true, { quiet: true })') > -1, 'step 1: Firestore push+pull (quiet)');
  assert.ok(fn.indexOf('runBridgeCycle({ manual: allowReauth })') > -1, 'step 2: Drive bridge cycle (manual = re-auth allowed)');
  assert.ok(fn.indexOf('refreshBridgeStateFile({ silent: true })') > -1, 'step 3: state.json refresh');
  assert.ok(fn.indexOf('doSync(true') < fn.indexOf('runBridgeCycle('), 'order: Firestore first');
  assert.ok(fn.indexOf('runBridgeCycle(') < fn.indexOf('refreshBridgeStateFile('), 'order: bridge before state refresh');
  assert.ok(fn.includes('refreshedByCycle'), 'state refresh skipped when the cycle already refreshed it (no double upload)');
  assert.ok(fn.includes('out.state = refreshedByCycle ? true :'), 'state result recorded either way');
});
check('item 44: full-sync report names every part and its outcome (BN, plain)', () => {
  assert.ok(appSrc.includes('function fullSyncReportText(out)'), 'fullSyncReportText exists');
  assert.ok(appSrc.includes("lines.join('\\n')"), 'report is multi-line (one line per part)');
  const fn = appSrc.slice(appSrc.indexOf('function fullSyncReportText'));
  assert.ok(fn.includes("t('fullSync.fsOk')") && fn.includes("t('fullSync.fsOffline')") && fn.includes("t('fullSync.fsNoCloud')") && fn.includes("t('fullSync.fsFail')"), 'Firestore line covers ok/offline/not-signed-in/failed');
  assert.ok(fn.includes("t('bridge.checkedDone')") && fn.includes("t('bridge.checkedNone')") && fn.includes("t('bridge.notLinkedPlain')"), 'bridge line reuses the clear cycle messages');
  assert.ok(fn.includes("t('fullSync.stateOk')") && fn.includes("t('fullSync.stateFail')"), 'state.json line covers updated / could-not-update');
  for (const k of ['fullSync.fsOk', 'fullSync.pushed', 'fullSync.pulled', 'fullSync.fsOffline', 'fullSync.fsNoCloud', 'fullSync.fsFail', 'fullSync.stateOk', 'fullSync.stateFail']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], 'i18n EN+BN: ' + k);
  }
  assert.ok(I18n.STRINGS.bn['fullSync.fsNoCloud'].includes('লগইন'), 'not-signed-in line tells her to log in (BN)');
  assert.ok(I18n.STRINGS.bn['fullSync.stateFail'].includes('Google Drive'), 'state-fail line names the Drive connection (BN)');
});
check('item 44: checkBridge runs the full sync and shows the report (never silent)', () => {
  const fn = appSrc.slice(appSrc.indexOf('checkBridge: async () => {'));
  assert.ok(fn.includes('runFullSync({ allowReauth })'), 'checkBridge runs runFullSync');
  assert.ok(fn.includes('fullSyncReportText(out)'), 'checkBridge shows the three-line report');
  assert.ok(fn.includes('toast(fullSyncReportText(out), anyFail, 8000)'), 'report toast stays 8s and is red when any part failed');
  assert.ok(fn.includes('allowReauth = false'), 'declining re-auth still runs the sync (Firestore part) — only Drive re-auth is skipped');
  assert.ok(!fn.includes('actions.toastBridgeCycleResult(r)'), 'old single-cycle toast is gone from checkBridge');
  assert.ok(appSrc.includes('function toast(msg, err, ms)'), 'toast takes an optional duration');
  assert.ok(cssSrc.includes('.toast{') && cssSrc.includes('white-space:pre-line'), 'toast CSS keeps newlines (multi-line report renders as lines)');
});
check('item 44: local edit triggers a debounced state.json refresh (not just on cycles)', () => {
  assert.ok(appSrc.includes('function scheduleBridgeStateRefresh()'), 'scheduleBridgeStateRefresh exists');
  const fn = appSrc.slice(appSrc.indexOf('function scheduleBridgeStateRefresh()'));
  assert.ok(fn.includes('clearTimeout(bridgeStateTimer)'), 'debounced (rapid edits refresh once)');
  assert.ok(fn.includes('bridgeAutoRefreshEnabled()'), 'honours the auto-refresh toggle (user can turn it off)');
  assert.ok(fn.includes('Sync.isOnline()'), 'skips quietly when offline (no error noise)');
  assert.ok(fn.includes("refreshBridgeStateFile({ silent: true })"), 'silent refresh — never a toast, never blocks the edit');
  const commitFn = appSrc.slice(appSrc.indexOf('async function commit('), appSrc.indexOf('async function commit(') + 800);
  assert.ok(commitFn.includes('scheduleBridgeStateRefresh()'), 'commit() schedules the refresh (local edits reach Mumax)');
  const syncFn = appSrc.slice(appSrc.indexOf('async function doSync'));
  assert.ok(syncFn.includes('scheduleBridgeStateRefresh()'), 'successful Firestore sync also schedules it (pulled edits from the other device reach Mumax)');
  assert.ok(appSrc.includes('setBridgeStateDelayForTest'), 'test hook for the debounce delay');
  assert.ok(appSrc.includes('runFullSync: (opts) => runFullSync(opts)'), 'test hook exposes runFullSync');
  assert.ok(appSrc.includes('fullSyncReportText: (out) => fullSyncReportText(out)'), 'test hook exposes fullSyncReportText');
  assert.ok(appSrc.includes('doSync: (manual, opts) => doSync(manual, opts)'), 'test hook exposes doSync');
});

Promise.all(pending).then(() => {
  console.log('\nreview-fixes-258 tests: ' + passed + ' checks passed');
}).catch(e => { console.error(e); process.exit(1); });
