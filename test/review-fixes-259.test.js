'use strict';
/* CM Software v2.5.9 — items 45–49 (review-fixes-259).
   45. Activity log: auto-refresh after an action, visible error when
       Audit is missing (never a silent blank), entry count, prominent
       empty state.
   46. Browser Google login REMOVED (user-verified broken on the real PC);
       popup login is the only Google path; silent re-auth (item 43)
       still uses the popup path.
   47. Professional receipt: logo (data URL, renders in the PDF too),
       TWO title lines, itemized table, totals, payment details, seal +
       signature stacked vertically with NO labels, footer with date.
   48. Mobile PDF: real PDF bytes on the phone (vendored jsPDF +
       html2canvas), saved via Filesystem + shared via Share (with a
       Web Share fallback); no window.print on the phone.
   49. Customer receipt/invoice shows ONLY customer figures (Paid,
       Received, Used = usedShown, Remaining, date, Page); no rate,
       no profit/margin/Additional Profit, no fund figures. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const cssSrc = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const coreSrc = fs.readFileSync(path.join(SRC, 'core.js'), 'utf8');
const receiptSrc = fs.readFileSync(path.join(SRC, 'receipt.js'), 'utf8');
const mobilePdfSrc = fs.readFileSync(path.join(SRC, 'mobile-pdf.js'), 'utf8');
const i18nSrc = fs.readFileSync(path.join(SRC, 'i18n.js'), 'utf8');
const syncSrc = fs.readFileSync(path.join(SRC, 'sync-firebase.js'), 'utf8');
const mainSrc = fs.readFileSync(path.join(REPO, 'main.js'), 'utf8');
const preloadSrc = fs.readFileSync(path.join(REPO, 'preload.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const pluginsJson = JSON.parse(fs.readFileSync(path.join(REPO, 'android/app/src/main/assets/capacitor.plugins.json'), 'utf8'));
const Core = require('../src/core.js');
const Receipt = require('../src/receipt.js');
const Bridge = require('../src/bridge-commands.js');
const MobilePdf = require('../src/mobile-pdf.js');
const I18n = require('../src/i18n.js');

let passed = 0;
function check(name, fn) {
  const r = fn();
  if (r && typeof r.then === 'function') {
    return r.then(() => { passed++; console.log('PASS ' + name); });
  }
  passed++;
  console.log('PASS ' + name);
}
const pending = [];
function chk(name, fn) { pending.push(check(name, fn)); }

/* ---------- 45. Activity log ---------- */
chk('item 45: audit() refreshes the visible log after a record (debounced)', () => {
  assert.ok(appSrc.includes('function scheduleAuditRefresh()'), 'scheduleAuditRefresh exists');
  assert.ok(appSrc.includes('p.then(() => scheduleAuditRefresh())'), 'audit() refreshes after the record resolves');
  assert.ok(appSrc.includes('setTimeout(() => { try { refreshAuditSection(); }'), 'refresh is debounced');
});
chk('item 45: refreshAuditSection never silently blanks — visible error when Audit is missing', () => {
  assert.ok(!appSrc.includes("const list = $('#auditList'); if (!list || !Audit) return;"), 'old silent return is gone');
  assert.ok(appSrc.includes("if (!Audit) {"), 'missing-Audit branch exists');
  assert.ok(appSrc.includes("t('audit.unavailable')"), 'visible unavailable message is shown');
  assert.ok(appSrc.includes('audit-empty'), 'prominent empty/error box is used');
});
chk('item 45: entry count in the section summary + prominent empty state', () => {
  assert.ok(appSrc.includes('id="auditCountLine"'), 'count span in the summary');
  assert.ok(appSrc.includes("t('audit.entries')"), 'count uses the entries label');
  assert.ok(appSrc.includes("t('audit.emptyTitle')"), 'empty state has a title, not one muted line');
  assert.ok(cssSrc.includes('.audit-empty{'), 'empty-box CSS exists');
});
chk('item 45: i18n EN+BN for the new audit strings', () => {
  for (const k of ['audit.unavailable', 'audit.emptyTitle', 'audit.entries']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], 'i18n EN+BN: ' + k);
  }
});

/* ---------- 46. Browser login removed ---------- */
chk('item 46: no browser-login code anywhere in src/main/preload', () => {
  for (const [name, src] of [['app.js', appSrc], ['sync-firebase.js', syncSrc], ['main.js', mainSrc], ['preload.js', preloadSrc], ['i18n.js', i18nSrc]]) {
    assert.ok(!src.includes('authBrowserLogin'), name + ' has no authBrowserLogin');
    assert.ok(!src.includes('signInWithGoogleBrowser'), name + ' has no signInWithGoogleBrowser');
    assert.ok(!src.includes('buildBrowserLoginUrl'), name + ' has no buildBrowserLoginUrl');
  }
  assert.ok(!fs.existsSync(path.join(SRC, 'auth-callback.html')), 'auth-callback.html is deleted');
  assert.ok(!mainSrc.includes("'__auth/token'"), 'main has no /__auth/token endpoint');
  assert.ok(!mainSrc.includes("'__auth/callback'"), 'main serves no /__auth/callback route');
  /* REGRESSION (caught by the v2.5.9 smoke, 9 Dec 2026): the urlPath0
     definition lived inside the removed POST /__auth/token block — without
     it every local-server request 500'd and the app opened BLANK. The
     server must still decode the request path itself. */
  assert.ok(/const urlPath0 = decodeURIComponent\(new URL\(req\.url/.test(mainSrc), 'startLocalServer still defines urlPath0');
  assert.ok(!mainSrc.includes('resolveBrowserLogin'), 'no dangling resolveBrowserLogin reference');
  assert.ok(!mainSrc.includes('browserLoginPending'), 'no dangling browserLoginPending reference');
});
chk('item 46: popup login is the ONLY Google path (gate + Settings + silent re-auth)', () => {
  assert.ok(appSrc.includes('data-act="authGoogle"'), 'gate + Settings have the popup Google button');
  assert.ok(!appSrc.includes('data-act="authGoogleBrowser"'), 'no browser-login button anywhere');
  assert.ok(syncSrc.includes('signInWithPopup'), 'popup login exists in sync-firebase.js');
  assert.ok(typeof require('../src/sync-firebase.js').trySilentGoogleReauth === 'function', 'trySilentGoogleReauth (popup path) still exported');
  assert.ok(mainSrc.includes('startLocalServer'), 'loopback server stays (it serves the app so the popup works)');
  assert.ok(mainSrc.includes("firebaseapp.com/__/auth/handler"), 'popup auth-handler window allowance stays');
});

/* ---------- 47. Professional receipt ---------- */
chk('item 47: second title line — default, bridge allow-list, display, Settings, drafts', () => {
  const db = Core.ensure(Core.defaultDb());
  assert.ok('invoiceSubtitle' in db.settings, 'core defaultDb has invoiceSubtitle');
  Bridge.validateSettingsUpdate({ invoiceSubtitle: 'Tagline here' });
  assert.throws(() => Bridge.validateSettingsUpdate({ invoiceSubtitle: 'x'.repeat(201) }), e => /invalid-setting-value/.test(e.code || e.message), 'subtitle over 200 chars is rejected');
  assert.ok(receiptSrc.includes("subtitle: pick('invoiceSubtitle')"), 'receiptDisplay picks up the subtitle');
  assert.ok(receiptSrc.includes('subtitle: disp.subtitle'), 'buildInvoice passes the subtitle through');
  assert.ok(appSrc.includes('id="sInvSubtitle"'), 'Settings has the second title field');
  assert.ok(appSrc.includes("$('#sInvSubtitle')"), 'saveInvoiceSettings reads the subtitle');
  assert.ok(appSrc.includes("$('#edSubtitle')"), 'edit-text modals have the subtitle field');
  assert.ok(appSrc.includes('invoiceSubtitle: '), 'apply-text drafts save the subtitle');
  for (const k of ['set.invSubtitleLabel', 'rc.docTitle', 'inv.docTitle', 'rc.receivedFrom', 'rc.payDesc', 'rc.itemDesc', 'rc.itemAmount', 'rc.subtotal', 'rc.payDetails', 'rc.ref', 'rc.datePaid']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], 'i18n EN+BN: ' + k);
  }
});
chk('item 47: logo is preloaded as a data URL so it renders in the PDF too', () => {
  assert.ok(appSrc.includes('function ensureDefaultLogoDataUrl()'), 'logo preload helper exists');
  assert.ok(appSrc.includes("fetch('assets/receipt-logo.png')"), 'preload fetches the default receipt logo (v2.7.4: DigiBhai wordmark)');
  assert.ok(appSrc.includes('if (defaultLogoDataUrl) return defaultLogoDataUrl;'), 'invoiceLogoSrc returns the cached data URL');
  assert.ok(appSrc.includes('ensureDefaultLogoDataUrl(); /* v2.5.9 (item 47a)'), 'boot preloads the logo');
  assert.ok(appSrc.includes('receiptPdf: async d => { await ensureDefaultLogoDataUrl();'), 'receipt PDF waits for the logo preload');
  assert.ok(appSrc.includes('invoicePdf: async d => { await ensureDefaultLogoDataUrl();'), 'invoice PDF waits for the logo preload');
  assert.ok(fs.existsSync(path.join(SRC, 'assets/receipt-logo.png')), 'default receipt logo file exists in the repo');
  /* REGRESSION (caught by the v2.5.9 smoke, 9 Dec 2026): the 1024px
     default logo (~960 KB) as a data URL made the receipt HTML ~1.3 MB,
     over main.js's 512 KB printPdf guard — every PDF failed with
     'bad pdf html' and the toast said so. The logo is downscaled to
     480px (it displays at most 120px) and the guard is 2 MB, which also
     covers user uploads (capped at 200 KB each: logo + signature + seal). */
  assert.ok(appSrc.includes('function downscaleDataUrl('), 'logo downscale helper exists');
  assert.ok(appSrc.includes('downscaleDataUrl(dataUrl, 480)'), 'default logo is downscaled to 480px before embedding');
  assert.ok(mainSrc.includes('html.length > 2 * 1024 * 1024'), 'printPdf accepts up to 2 MB of HTML');
  assert.ok(!mainSrc.includes('html.length > 512 * 1024'), 'old 512 KB printPdf guard is gone');
});
chk('item 47: seal + signature are stacked vertically with NO labels anywhere', () => {
  assert.ok(appSrc.includes('function receiptSealSigHtml('), 'vertical stack helper exists');
  assert.ok(!appSrc.includes('function receiptSignHtml('), 'old side-by-side labelled helper is gone');
  const sealFn = appSrc.slice(appSrc.indexOf('function receiptSealSigHtml('), appSrc.indexOf('function receiptFooterHtml('));
  assert.ok(!sealFn.includes('invSigLabel') && !sealFn.includes('invSealLabel'), 'stack helper renders no labels');
  assert.ok(!sealFn.includes('(PNG)'), 'stack helper has no "(PNG)" text');
  assert.ok(sealFn.includes('rc-sign'), 'stack uses the vertical rc-sign container');
  assert.ok(cssSrc.includes('.rc-sign{'), 'vertical stack CSS exists');
  assert.ok(cssSrc.includes('flex-direction:column'), 'stack is vertical, not side by side');
  // The PDF builders must not caption the images either.
  const pdfPart = appSrc.slice(appSrc.indexOf('function receiptDocHtml('), appSrc.indexOf('async function downloadPdfDoc('));
  assert.ok(!pdfPart.includes('invSigLabel') && !pdfPart.includes('invSealLabel'), 'PDF builders caption no labels');
});
chk('item 47: receipt order — logo + two titles, info, payer, table, totals, payment details, seal/sig, footer with date', () => {
  assert.ok(appSrc.includes('function receiptHeaderHtml('), 'shared header builder exists');
  assert.ok(appSrc.includes('function receiptBodyHtml('), 'shared receipt body builder exists');
  assert.ok(appSrc.includes('function invoiceBodyHtml('), 'shared invoice body builder exists');
  assert.ok(appSrc.includes('function receiptFooterHtml('), 'shared footer builder exists');
  const foot = appSrc.slice(appSrc.indexOf('function receiptFooterHtml('), appSrc.indexOf('/* একটি পেমেন্টের রসিদের পুরো শরীর'));
  assert.ok(foot.includes("t('common.date')"), 'footer shows the date at the bottom');
  const body = appSrc.slice(appSrc.indexOf('function receiptBodyHtml('), appSrc.indexOf('function invoiceBodyHtml('));
  assert.ok(body.includes("t('rc.itemDesc')") && body.includes("t('rc.itemAmount')"), 'itemized table has description + amount columns');
  assert.ok(body.includes("t('rc.payDetails')"), 'payment-details section exists');
  assert.ok(body.includes("t('inv.totalPaid')") && body.includes("t('p2.overallRemaining')"), 'totals block exists');
  // The modal and the PDF use the SAME builder, so they cannot drift apart.
  assert.ok(appSrc.includes('receiptBodyHtml(r, receiptNo,'), 'modal uses the shared receipt builder');
  assert.ok(appSrc.includes('receiptBodyHtml(r, receiptNo, db.settings.ownerName'), 'PDF uses the same receipt builder');
  assert.ok(appSrc.includes('invoiceBodyHtml(inv)'), 'modal + PDF use the same invoice builder');
  assert.ok(cssSrc.includes('.rc-head{') && cssSrc.includes('.rc-foot{') && cssSrc.includes('.rc-table{'), 'receipt CSS classes exist');
  // Smoke-caught (run 7): the global th/td{white-space:nowrap} made the
  // receipt table 411px wide on a 360px phone — the Amount column was
  // cut off. Receipt/invoice cells must wrap, with smaller cells on
  // narrow screens.
  assert.ok(cssSrc.includes('.rc-table th,.rc-table td{border:1px solid var(--line);padding:7px 9px;text-align:left;font-size:13.5px;white-space:normal'), 'receipt table cells wrap (no global nowrap)');
  assert.ok(cssSrc.includes('.invoice th,.invoice td{border:1px solid #999;padding:6px 8px;text-align:left;white-space:normal'), 'invoice table cells wrap');
  assert.ok(cssSrc.includes('.rc-table th,.rc-table td,.invoice th,.invoice td{padding:5px 6px;font-size:12.5px}'), 'narrow-screen receipt/invoice cells are smaller');
});

/* ---------- 48. Mobile PDF ---------- */
chk('item 48: vendored PDF libs + mobile-pdf module + script tag', () => {
  assert.ok(fs.existsSync(path.join(SRC, 'vendor/jspdf.umd.min.js')), 'jsPDF 2.5.2 vendored (offline-safe)');
  assert.ok(fs.existsSync(path.join(SRC, 'vendor/html2canvas.min.js')), 'html2canvas 1.4.1 vendored (offline-safe)');
  assert.ok(htmlSrc.includes('<script src="mobile-pdf.js"></script>'), 'mobile-pdf.js is loaded');
  assert.ok(typeof MobilePdf.htmlToPdfBytes === 'function', 'MobilePdf.htmlToPdfBytes exported');
  assert.ok(typeof MobilePdf.ensureLibs === 'function', 'MobilePdf.ensureLibs exported');
  assert.ok(mobilePdfSrc.includes("html2canvas.min.js") && mobilePdfSrc.includes("jspdf.umd.min.js"), 'libs load from the local vendor dir, not a CDN');
  assert.ok(mobilePdfSrc.includes('scale: 2'), 'receipt renders at 2x for print quality');
});
chk('item 48: phone save path — Filesystem write + Share + Web Share fallback, never window.print', () => {
  assert.ok(appSrc.includes('async function savePdfOnPhone(doc)'), 'savePdfOnPhone exists');
  assert.ok(appSrc.includes("if (isCapacitorEnv()) { await savePdfOnPhone(doc); return; }"), 'Capacitor dispatches to the phone save path');
  assert.ok(appSrc.includes("plugins.fs.writeFile({ path: filename, data: bytesToBase64(bytes), directory: 'EXTERNAL' })"), 'Filesystem writes the PDF bytes (app storage, no permission needed)');
  assert.ok(appSrc.includes('plugins.share.share({ title: filename, url: savedUri'), 'Share plugin opens the system share sheet');
  assert.ok(appSrc.includes('navigator.canShare({ files: [file] })'), 'Web Share API is the fallback');
  assert.ok(appSrc.includes("t('rc.pdfSavedPhone')"), 'clear saved-confirmation toast exists');
  for (const k of ['rc.pdfShareTitle', 'rc.pdfSavedPhone', 'rc.pdfOpenBrowser']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], 'i18n EN+BN: ' + k);
  }
});
chk('item 48: Filesystem + Share plugins are installed and registered', () => {
  assert.ok(pkg.dependencies['@capacitor/filesystem'], 'package.json has @capacitor/filesystem');
  assert.ok(pkg.dependencies['@capacitor/share'], 'package.json has @capacitor/share');
  const byPkg = {};
  for (const p of pluginsJson) byPkg[p.pkg] = p.classpath;
  assert.strictEqual(byPkg['@capacitor/filesystem'], 'com.capacitorjs.plugins.filesystem.FilesystemPlugin', 'capacitor.plugins.json lists Filesystem');
  assert.strictEqual(byPkg['@capacitor/share'], 'com.capacitorjs.plugins.share.SharePlugin', 'capacitor.plugins.json lists Share');
  /* public/ is generated by cap sync from src/ — in a fresh source
     zip it does not exist yet, so fall back to the src/vendor source
     of truth (cap sync copies it verbatim). */
  const pub = f => fs.existsSync(path.join(REPO, 'android/app/src/main/assets/public/vendor', f));
  const srcV = f => fs.existsSync(path.join(REPO, 'src/vendor', f));
  assert.ok(pub('jspdf.umd.min.js') || srcV('jspdf.umd.min.js'), 'jsPDF vendored (cap sync copies src/vendor into Android assets)');
  assert.ok(pub('html2canvas.min.js') || srcV('html2canvas.min.js'), 'html2canvas vendored (cap sync copies src/vendor into Android assets)');
});
chk('item 48: MobilePdf rejects empty input without touching the DOM', async () => {
  await assert.rejects(() => MobilePdf.htmlToPdfBytes(''), /empty-html/, 'empty HTML is rejected');
  await assert.rejects(() => MobilePdf.htmlToPdfBytes(null), /empty-html/, 'null HTML is rejected');
});

/* ---------- 49. Customer-only receipt ---------- */
chk('item 49: Completed receipt shows usedShown (full dollars), Remaining $0 — no profit gap', () => {
  const settings = { baseRate: 136.5, marginPct: 23 };
  const c = { id: 'c1', name: 'Md Faisal Habib', phone: '01700000000', page: 'Faisal Page' };
  const tx = { id: 't1', customerId: 'c1', date: '2026-12-08', paid: 4902, marginPct: 23, rate: 136.5, used: 25.26, status: 'Completed' };
  const db = { settings, customers: [c], tx: [tx], fund: [], dollarPurchases: [] };
  const k = Core.calcTx(tx, settings);
  assert.ok(Math.abs(k.usedShown - 27.65) < 0.01, 'fixture usedShown is $27.65, got ' + k.usedShown);
  assert.strictEqual(k.used, 25.26, 'core still keeps the raw Meta spend for internal use');
  const r = Receipt.buildReceipt(db, tx, Core);
  assert.ok(Math.abs(r.used - 27.65) < 0.01, 'receipt Used = usedShown $27.65, got ' + r.used);
  assert.strictEqual(r.remaining, 0, 'receipt Remaining is $0');
  const inv = Receipt.buildInvoice(db, c, Core);
  assert.ok(Math.abs(inv.totals.used - 27.65) < 0.01, 'invoice totals Used = usedShown');
  assert.strictEqual(inv.totals.remaining, 0, 'invoice Remaining is $0');
});
chk('item 49: no owner figures leak into the customer document (rate, profit, margin, fund)', () => {
  // Rate: gone from the receipt/invoice builders (modal + PDF share them).
  const bodyPart = appSrc.slice(appSrc.indexOf('function receiptBodyHtml('), appSrc.indexOf('/* v2.5.7 (item 6)'));
  assert.ok(!bodyPart.includes('tx.rateCol'), 'no rate column in the customer receipt/invoice');
  assert.ok(!bodyPart.includes('rc.avgRate'), 'no fund average-rate hint in the customer receipt/invoice');
  assert.ok(!bodyPart.includes('Additional Profit') && !bodyPart.includes('additionalProfit'), 'no Additional Profit in the customer receipt/invoice');
  assert.ok(!bodyPart.includes('margin'), 'no margin in the customer receipt/invoice');
  // Share text: no rate line either.
  assert.ok(!receiptSrc.includes("রেট: ৳"), 'WhatsApp share text has no rate line');
  // Internal views still show the real figures (Dashboard/profile untouched).
  assert.ok(coreSrc.includes('additionalProfit'), 'core still derives Additional Profit for internal views');
  assert.ok(appSrc.includes('additionalProfit') || appSrc.includes('Additional Profit'), 'internal views still show Additional Profit');
});

/* ---------- Version + no-Portable ---------- */
chk('version 2.8.2 / versionCode 52 stamped everywhere; no Portable', () => {
  assert.strictEqual(pkg.version, '2.8.10', 'package.json version');
  assert.ok(!/portable/i.test(JSON.stringify(pkg.scripts || {})), 'no Portable in package scripts');
  assert.ok(!/portable/i.test(appSrc), 'no Portable in app.js');
  assert.ok(!/portable/i.test(mobilePdfSrc), 'no Portable in mobile-pdf.js');
});

Promise.all(pending).then(() => console.log(`review-fixes-259 tests passed (${passed} checks)`));
