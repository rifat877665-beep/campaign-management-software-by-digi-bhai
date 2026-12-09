'use strict';
/* CM Software v2.7.0 — mobile PDF fix (item c).
   Root cause (proven by code reading, matches the user's on-device
   report "ফোনে PDF generate হয় না"): downloadPdfDoc called a bare
   isCapacitorEnv() that existed ONLY inside sync-firebase.js's
   factory closure — on the phone it threw ReferenceError BEFORE
   savePdfOnPhone was ever reached, so the tap did nothing at all
   (no toast, no error). PC never hit it (the Electron branch
   returns first). v2.5.9 tests only asserted the source string and
   called savePdfOnPhone directly — never the real dispatch path.
   Fixes under test here:
   - isCapacitorEnv is defined in app.js next to isElectron.
   - savePdfOnPhone returns a result and toasts exactly one
     truthful outcome: a failure surfaces a visible error with the
     reason, never silence; the dead window.open path (which does
     nothing in a Capacitor WebView yet toasted success) is gone.
   - html2canvas failure falls back to a text-only jsPDF PDF
     (MobilePdf.textPdfBytes) so the user still gets a receipt.
   - loadScript no longer caches a rejected load — a failed lib
     load can be retried.
   - downloadPdfDoc is exposed in the __smoke hooks so smoke tests
     exercise the real dispatch path.
   The real vendored libs + real receipt HTML producing a real PDF
   is verified in the headless smoke run, not here. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const mobilePdfSrc = fs.readFileSync(path.join(SRC, 'mobile-pdf.js'), 'utf8');

let passed = 0;
const pending = [];
function check(name, fn) {
  const r = fn();
  if (r && typeof r.then === 'function') return r.then(() => { passed++; console.log('PASS ' + name); });
  passed++;
  console.log('PASS ' + name);
}
function chk(name, fn) { pending.push(check(name, fn)); }

/* ---------- source checks: the dispatch bug is gone ---------- */
chk('isCapacitorEnv is defined in app.js (next to isElectron), so downloadPdfDoc can reach the phone path', () => {
  assert.ok(appSrc.includes("const isCapacitorEnv = () => typeof window !== 'undefined' && !!window.Capacitor;"), 'local isCapacitorEnv in app.js');
  assert.ok(appSrc.includes("if (isCapacitorEnv()) { await savePdfOnPhone(doc); return; }"), 'Capacitor still dispatches to the phone save path');
});

chk('savePdfOnPhone returns a result and surfaces real errors (never silence, no dead window.open)', () => {
  const fn = appSrc.slice(appSrc.indexOf('async function savePdfOnPhone(doc)'), appSrc.indexOf('const receiptDrafts'));
  assert.ok(fn.includes('return { ok: false, error:'), 'failure returns { ok:false, error }');
  assert.ok(fn.includes('return { ok: true, method:'), 'success returns { ok:true, method }');
  assert.ok(!fn.includes('window.open('), 'no dead window.open fallback inside savePdfOnPhone (the WebView drops it but it toasted success)');
  assert.ok(fn.includes('writeError'), 'Filesystem write failure is recorded, not swallowed');
  assert.ok(fn.includes("t('rc.pdfFailed') + (writeError"), 'write failure is toasted with its reason');
  assert.ok(fn.includes('/cancel/i.test'), 'Share cancel is distinguished from a real Share error');
  assert.ok(fn.includes('textPdfBytes'), 'html2canvas failure falls back to the text-only PDF');
  assert.ok(fn.includes("plugins.fs.writeFile({ path: filename, data: bytesToBase64(bytes), directory: 'EXTERNAL' })"), 'Filesystem write kept');
  assert.ok(fn.includes('plugins.share.share({ title: filename, url: savedUri'), 'Share plugin kept');
  assert.ok(fn.includes('navigator.canShare({ files: [file] })'), 'Web Share API fallback kept');
});

chk('downloadPdfDoc is exposed in the __smoke hooks (real dispatch path is testable)', () => {
  assert.ok(appSrc.includes('downloadPdfDoc: (doc) => downloadPdfDoc(doc),'), 'downloadPdfDoc smoke hook');
  assert.ok(appSrc.includes('savePdfOnPhone: (doc) => savePdfOnPhone(doc),'), 'savePdfOnPhone smoke hook kept');
});

chk('mobile-pdf.js exports textPdfBytes and retries a failed lib load', () => {
  assert.ok(mobilePdfSrc.includes('function textPdfBytes(doc)'), 'textPdfBytes exists');
  assert.ok(mobilePdfSrc.includes('return { ensureLibs, htmlToPdfBytes, textPdfBytes, loadScript };'), 'textPdfBytes exported');
  assert.ok(mobilePdfSrc.includes('delete loadedScripts[src];'), 'a failed loadScript is NOT cached — it can be retried');
});

/* ---------- behavioural: loadScript retry + textPdfBytes ---------- */
/* Fake DOM for the UMD module (it reads bare `document`/`window`). */
const appended = [];
global.document = {
  head: { appendChild(el) { appended.push(el); } },
  createElement(tag) { return { tagName: tag, src: '', onload: null, onerror: null }; },
  body: { appendChild() {}, removeChild() {} }
};
class FakeJsPdf {
  constructor() { this.lines = []; this.pages = 1; }
  setFont() {}
  setFontSize() {}
  text(t) { this.lines.push(t); FakeJsPdf.lastLines = this.lines; }
  addPage() { this.pages++; }
  output() {
    const s = '%PDF-1.4 fake';
    const buf = new ArrayBuffer(s.length);
    const u = new Uint8Array(buf);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return buf;
  }
}
global.window = { jspdf: { jsPDF: FakeJsPdf }, html2canvas: async () => ({}) };
const MobilePdf = require('../src/mobile-pdf.js');

chk('loadScript: a failed load can be retried (new script element, resolves the second time)', async () => {
  appended.length = 0;
  const p1 = MobilePdf.loadScript('vendor/retry-test.js');
  assert.strictEqual(appended.length, 1, 'first load appends one script');
  appended[0].onerror(new Error('offline'));
  await assert.rejects(p1, /script-load-failed/, 'first load rejects');
  const p2 = MobilePdf.loadScript('vendor/retry-test.js');
  assert.strictEqual(appended.length, 2, 'retry appends a NEW script element (the failed one was not cached)');
  appended[1].onload();
  assert.strictEqual(await p2, true, 'retry resolves');
});

chk('loadScript: a successful load is still cached (one element for two calls)', async () => {
  appended.length = 0;
  const p1 = MobilePdf.loadScript('vendor/cache-test.js');
  const p2 = MobilePdf.loadScript('vendor/cache-test.js');
  assert.strictEqual(appended.length, 1, 'second call reuses the pending load');
  appended[0].onload();
  assert.strictEqual(await p1, true, 'first resolves');
  assert.strictEqual(await p2, true, 'second resolves from the same load');
});

function receiptDoc() {
  return {
    html: '<html><body>receipt</body></html>',
    filename: 'Receipt-20261209-t1.pdf',
    kind: 'receipt',
    receiptNo: 'RCP-20261209-t1',
    data: {
      customerName: 'Md Faisal Habib', page: 'Faisal Page', phone: '01700000000',
      dateISO: '2026-12-09', dateLabel: '09/12/2026',
      paid: 4902, rate: 136.5, dollars: 27.65, used: 27.65, remaining: 0, status: 'Completed',
      display: { title: 'DigiBhai Receipt' }
    }
  };
}

chk('textPdfBytes: receipt -> a real PDF byte stream with the receipt number and the real amounts', () => {
  const bytes = MobilePdf.textPdfBytes(receiptDoc());
  assert.ok(bytes instanceof Uint8Array, 'returns bytes');
  assert.strictEqual(String.fromCharCode(...bytes.slice(0, 5)), '%PDF-', 'starts with the PDF magic');
  const text = FakeJsPdf.lastLines.join('\n');
  assert.ok(text.includes('RCP-20261209-t1'), 'receipt number in the PDF: ' + text);
  assert.ok(text.includes('$27.65'), 'received/used dollars in the PDF');
  assert.ok(text.includes('2026-12-09'), 'date in the PDF');
  assert.ok(text.includes('Md Faisal Habib'), 'Latin-script customer name in the PDF');
});

chk('textPdfBytes: invoice -> items + totals lines, no throw on many items', () => {
  const items = [];
  for (let i = 0; i < 30; i++) items.push({ dateISO: '2026-12-0' + (i % 9 + 1), paid: 1000 + i, dollars: 5 + i * 0.1, used: 4, remaining: 1 + i * 0.1, status: 'Running' });
  const doc = {
    html: '<html/>', filename: 'Invoice-INV-x.pdf', kind: 'invoice',
    data: {
      invoiceNo: 'INV-CUSTc1-20261209', dateISO: '2026-12-09', customerName: 'Test Customer',
      page: 'Test Page', phone: '01700000000', title: 'DigiBhai Invoice',
      items, totals: { paid: 30000, dollars: 150, used: 120, remaining: 30 }
    }
  };
  const bytes = MobilePdf.textPdfBytes(doc);
  assert.ok(bytes instanceof Uint8Array && bytes.length > 0, 'invoice PDF bytes');
  const text = FakeJsPdf.lastLines.join('\n');
  assert.ok(text.includes('INV-CUSTc1-20261209'), 'invoice number in the PDF');
  assert.ok(text.includes('Total paid:'), 'totals line in the PDF');
});

chk('textPdfBytes: rejects without receipt data or without jsPDF', () => {
  assert.throws(() => MobilePdf.textPdfBytes(null), /no-receipt-data/, 'null doc rejected');
  assert.throws(() => MobilePdf.textPdfBytes({ html: 'x' }), /no-receipt-data/, 'doc without data rejected');
  const saved = global.window.jspdf;
  global.window.jspdf = undefined;
  assert.throws(() => MobilePdf.textPdfBytes(receiptDoc()), /pdf-libs-missing/, 'missing jsPDF rejected');
  global.window.jspdf = saved;
});

Promise.all(pending).then(() => console.log(`mobile-pdf-270 tests passed (${passed} checks)`));
