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
      s.onerror = function () { reject(new Error('script-load-failed: ' + src)); };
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

  return { ensureLibs, htmlToPdfBytes, loadScript };
});
