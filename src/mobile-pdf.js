'use strict';
/* Campaign Management Software by Digi Bhai — ফোনে আসল PDF রসিদ/ইনভয়েস
   (v2.5.9, item 48)
   PC-তে printToPDF আছে; ফোনে (Capacitor WebView) window.print()-এ
   "Save as PDF" আসে না — ব্যবহারকারী দেখতে পেতেন, সংরক্ষণ করতে
   পারতেন না। তাই ফোনে PDF বাইট এখানেই বানানো হয়:
   - একই রসিদ HTML (receiptBodyHtml/invoiceBodyHtml — স্ক্রিনের
     রসিদটাই) লুকানো div-এ বসিয়ে html2canvas দিয়ে ছবি করা হয়
     (বাংলা সঠিকভাবে আসে — ব্রাউজারই আঁকে; jsPDF-এর বিল্ট-ইন
     ফন্টে বাংলা গ্লিফ নেই, তাই সরাসরি টেক্সট লেখা যেত না),
   - সেই ছবি jsPDF-এ A4 পাতায় বসিয়ে আসল PDF বাইট বের করা হয়
     (প্রয়োজনে একাধিক পাতা)।
   - বাইট Filesystem-এ (app-এর নিজের জায়গা, অনুমতি লাগে না) লিখে
     Share প্লাগইন দিয়ে শেয়ার করা হয় — WhatsApp / Drive /
     "Save to Files" (সেখান থেকে Downloads-এ রাখা যায়)। সরাসরি
     Downloads-এ লেখা যায় না: Filesystem v6-এ Downloads ডিরেক্টরি
     নেই, আর Android 11+ scoped storage সরাসরি public ফোল্ডারে
     লেখা আটকায় — এটা Share-ই সঠিক পথ।
   jsPDF + html2canvas দুটোই vendored (src/vendor/) — CDN নয়, অফলাইনেও
   চলে; শুধু PDF বানানোর সময় লোড হয় (প্রতি লঞ্চে নয়)।
   Pure লজিক + DOM লোডার; কোনো গণিত নেই — সংখ্যা Receipt.* থেকেই আসে। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MobilePdf = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VENDOR_BASE = 'vendor/';
  var loadedScripts = {};
  function loadScript(src) {
    if (typeof document === 'undefined') return Promise.reject(new Error('no-document'));
    if (loadedScripts[src]) return loadedScripts[src];
    loadedScripts[src] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(true); };
      /* v2.7.0 — ব্যর্থ লোড ক্যাশে রাখা যাবে না: আগের কোড rejected
         promise ধরে রাখত, ফলে একবার ব্যর্থ হলে আর কখনো আবার চেষ্টা
         করা যেত না (অফলাইন → অনলাইন হলেও PDF বানানো যেত না)। */
      s.onerror = function () { delete loadedScripts[src]; reject(new Error('script-load-failed: ' + src)); };
      document.head.appendChild(s);
    });
    return loadedScripts[src];
  }
  async function ensureLibs() {
    if (typeof window !== 'undefined' && window.jspdf && window.html2canvas) return true;
    await loadScript(VENDOR_BASE + 'html2canvas.min.js');
    await loadScript(VENDOR_BASE + 'jspdf.umd.min.js');
    if (!window.jspdf || !window.html2canvas) throw new Error('pdf-libs-missing');
    return true;
  }

  /* রসিদ HTML → A4 PDF বাইট। লুকানো div off-screen-এ থাকে, কিন্তু
     দৃশ্যমান (html2canvas display:none আঁকতে পারে না); নির্দিষ্ট
     প্রস্থ (720px) যাতে লেআউট সব ডিভাইসে একই হয়। লম্বা ইনভয়েস
     একাধিক A4 পাতায় ভাগ হয় (ছবি কেটে বসানো)। */
  async function htmlToPdfBytes(html) {
    if (!html) throw new Error('empty-html');
    await ensureLibs();
    var holder = document.createElement('div');
    holder.setAttribute('style', 'position:fixed;left:-10000px;top:0;width:720px;background:#fff;color:#000;padding:24px;');
    holder.innerHTML = html;
    document.body.appendChild(holder);
    try {
      var canvas = await window.html2canvas(holder, { backgroundColor: '#ffffff', scale: 2 });
      var imgData = canvas.toDataURL('image/png');
      var JsPdf = window.jspdf.jsPDF;
      var doc = new JsPdf({ unit: 'pt', format: 'a4', compress: true });
      var pageW = 595.28, pageH = 841.89, margin = 36;
      var imgW = pageW - margin * 2;
      var imgH = (canvas.height / canvas.width) * imgW;
      var pageContentH = pageH - margin * 2;
      var remaining = imgH;
      var page = 0;
      while (remaining > 0) {
        if (page > 0) doc.addPage();
        /* ছবির উপরের (ইতিমধ্যে দেখানো) অংশ পাতার বাইরে ঠেলে দেওয়া হয় —
           PDF ভিউয়ার সেটা কেটে দেয়, শুধু এই পাতার অংশটুকু দেখায়। */
        doc.addImage(imgData, 'PNG', margin, margin - (imgH - remaining), imgW, imgH);
        remaining -= pageContentH;
        page++;
        if (page > 10) break; /* নিরাপত্তা: ১০ পাতার বেশি নয় */
      }
      return new Uint8Array(doc.output('arraybuffer'));
    } finally {
      if (holder.parentNode) holder.parentNode.removeChild(holder);
    }
  }

  function asciiOnly(s) { return String(s == null ? '' : s).replace(/[^\x20-\x7E]/g, '').trim(); }
  function money(n) { var v = +n || 0; return (v < 0 ? '-$' : '$') + Math.abs(v).toFixed(2); }
  function bdt(n) { return 'Tk ' + (+n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); }

  /* v2.7.0 — টেক্সট-শুধু ফলব্যাক: html2canvas ফোনে ব্যর্থ হলে
     (WebView ক্যানভাস/ফন্ট সীমা) রসিদের আসল সংখ্যাগুলো দিয়ে সরল
     PDF বানানো হয়। jsPDF-এর বিল্ট-ইন ফন্টে বাংলা গ্লিফ নেই, তাই
     লেবেল ইংরেজিতে আর বাংলা লেখা বাদ পড়ে — কিন্তু সংখ্যা, তারিখ
     আর রসিদ নম্বর আসল থাকে; কিছু না পাওয়ার চেয়ে এটাই ভালো।
     doc হলো receiptDocHtml/invoiceDocHtml-এর আউটপুট ({html,
     filename, kind, data, receiptNo}) — সংখ্যা Receipt.* থেকেই। */
  function textPdfBytes(doc) {
    if (!doc || !doc.data) throw new Error('no-receipt-data');
    if (typeof window === 'undefined' || !window.jspdf) throw new Error('pdf-libs-missing');
    var JsPdf = window.jspdf.jsPDF;
    var pdf = new JsPdf({ unit: 'pt', format: 'a4', compress: true });
    var d = doc.data;
    var rows = [];
    var title = asciiOnly((d.display && d.display.title) || d.title || '') || (doc.kind === 'invoice' ? 'Invoice' : 'Receipt');
    rows.push({ t: title, s: 16, b: true });
    if (doc.kind === 'invoice') {
      rows.push({ t: 'Invoice: ' + asciiOnly(d.invoiceNo || ''), s: 12, b: true });
      rows.push({ t: 'Date: ' + asciiOnly(d.dateISO || d.dateLabel || ''), s: 11 });
      rows.push({ t: 'Customer: ' + asciiOnly(d.customerName || ''), s: 11 });
      if (asciiOnly(d.page || '')) rows.push({ t: 'Page: ' + asciiOnly(d.page), s: 11 });
      if (asciiOnly(d.phone || '')) rows.push({ t: 'Phone: ' + asciiOnly(d.phone), s: 11 });
      rows.push({ t: '', s: 11 });
      (d.items || []).forEach(function (it) {
        rows.push({ t: asciiOnly(it.campId || '') + '  |  ' + asciiOnly(it.dateISO || it.dateLabel || '') + (asciiOnly(it.page || '') ? '  |  Page: ' + asciiOnly(it.page) : '') + '  |  Paid ' + bdt(it.paid) + '  |  Received ' + money(it.dollars) + '  |  Used ' + money(it.used) + '  |  ' + ((it.due || 0) > 0 ? 'Due ' + money(it.due) : 'Left ' + money(it.remaining)) + '  |  ' + asciiOnly(it.status || ''), s: 10 });
      });
      rows.push({ t: '', s: 11 });
      var tot = d.totals || {};
      /* v2.8.3: fallback shows the D6 three figures separately —
         remaining is never the net of surplus minus Due. */
      rows.push({ t: 'Total paid: ' + bdt(tot.paid) + '   Received: ' + money(tot.dollars) + '   Used: ' + money(tot.used), s: 11, b: true });
      rows.push({ t: 'Remaining balance: ' + money(d.customerRemaining != null ? d.customerRemaining : tot.customerRemaining) + '   Overall Due: ' + money(d.overallDue || 0) + '   Carry Forward held: ' + money(d.heldCarryForward || 0), s: 11, b: true });
    } else {
      rows.push({ t: 'Receipt: ' + asciiOnly(doc.receiptNo || ''), s: 12, b: true });
      rows.push({ t: 'Date: ' + asciiOnly(d.dateISO || d.dateLabel || ''), s: 11 });
      rows.push({ t: 'Customer: ' + asciiOnly(d.customerName || ''), s: 11 });
      if (asciiOnly(d.page || '')) rows.push({ t: 'Page: ' + asciiOnly(d.page), s: 11 });
      if (asciiOnly(d.phone || '')) rows.push({ t: 'Phone: ' + asciiOnly(d.phone), s: 11 });
      rows.push({ t: '', s: 11 });
      rows.push({ t: 'Paid (BDT): ' + bdt(d.paid), s: 11 });
      rows.push({ t: 'Received: ' + money(d.dollars), s: 11 });
      rows.push({ t: 'Used: ' + money(d.used), s: 11 });
      rows.push({ t: (d.campaignDue > 0 ? 'Campaign Due: ' + money(d.campaignDue) : 'Campaign remaining: ' + money(d.campaignRemaining != null ? d.campaignRemaining : d.remaining)), s: 11 });
      rows.push({ t: 'Remaining balance: ' + money(d.customerRemaining != null ? d.customerRemaining : d.remaining) + '   Overall Due: ' + money(d.overallDue || 0) + '   Carry Forward held: ' + money(d.heldCarryForward || 0), s: 11 });
      rows.push({ t: 'Status: ' + asciiOnly(d.status || ''), s: 11 });
    }
    var y = 56;
    rows.forEach(function (r) {
      if (y > 780) { pdf.addPage(); y = 56; }
      if (!r.t) { y += 8; return; }
      pdf.setFont('helvetica', r.b ? 'bold' : 'normal');
      pdf.setFontSize(r.s || 11);
      pdf.text(r.t, 48, y);
      y += (r.s || 11) + 7;
    });
    return new Uint8Array(pdf.output('arraybuffer'));
  }

  return { ensureLibs, htmlToPdfBytes, textPdfBytes, loadScript };
});
