'use strict';
/* Campaign Management Software by Digi Bhai — পেমেন্টের রসিদ / ইনভয়েস
   (v2.3.0 Phase 3 — Q1)
   শুধু pure লজিক — কোনো DOM, কোনো গণিতের সূত্র এখানে নেই: সব সংখ্যা
   core.js-এর calcTx() / customerSummary() / purchaseAvgRate() থেকেই
   আসে, এই মডিউল শুধু সাজায়।
   - রসিদ আসল পেমেন্টের রেকর্ড মাত্র: প্রদত্ত ৳, ডলার, রেট, তারিখ,
     এই পেমেন্টের পর কাস্টমারের অবশিষ্ট ব্যালান্স — সবই tx/fund
     রেকর্ড থেকে; কখনো কোনো সংখ্যা বানানো হয় না।
   - রেট: এই লেনদেনে আসলে যে রেট প্রয়োগ হয়েছে (tx.rate, calcTx
     থেকে) — গ্রাহককে যা চার্জ করা হয়েছে সেটাই। সঙ্গে মালিকের
     রেফারেন্সের জন্য ফান্ডের ডলার কেনার ভারিত গড় রেটও থাকে
     (Phase 1-এর core.purchaseAvgRate(db) — একই উৎস), তবে সেটা
     গ্রাহকের রসিদের মূল সংখ্যা নয়।
   - রসিদ টাকা বদলায় না — শুধু দেখায়। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Receipt = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function fmtDate(iso) {
    var s = String(iso || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    return s.split('-').reverse().join('/');
  }
  function usd2(n) {
    var v = +n || 0;
    return (v < 0 ? '-$' : '$') + Math.abs(v).toFixed(2);
  }
  function bdt2(n) {
    return '৳' + (+n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  /* একটি লেনদেনের রসিদের ডাটা — tx ও db-র আসল রেকর্ড থেকে।
     remaining: এই পেমেন্টসহ কাস্টমারের বর্তমান অবশিষ্ট ব্যালান্স
     (customerSummary থেকে — গ্রাহক "আমার ব্যালান্স কত" জানতে চাইলে
     এটাই উত্তর)।
     v2.4.6: মৃত ফিল্ড margin + txRemaining তুলে দেওয়া হয়েছে — রসিদ
     মোডাল বা শেয়ার-টেক্সট কোনোটাই এগুলো দেখাত না। */
  function buildReceipt(db, tx, C) {
    if (!db || !tx || !C) return null;
    var c = (db.customers || []).find(function (x) { return x.id === tx.customerId; }) || null;
    var k = C.calcTx(tx, db.settings);
    var s = c ? C.customerSummary(db, c) : null;
    return {
      txId: tx.id,
      customerId: tx.customerId,
      customerName: c ? c.name : '',
      page: (tx.page || (c && c.page) || ''),
      phone: (c && c.phone) || '',
      dateISO: String(tx.date || '').slice(0, 10),
      dateLabel: fmtDate(tx.date),
      paid: k.paid,
      rate: k.rate,
      dollars: k.dollars,
      used: k.used,
      remaining: s ? s.remaining : k.remaining,
      status: k.status,
      avgPurchaseRate: C.purchaseAvgRate(db)
    };
  }

  /* WhatsApp-এ পাঠানোর রসিদের টেক্সট (বাংলা, গ্রাহককে দেখানোর মতো —
     শুধু রসিদের মূল সংখ্যা; ফান্ডের গড় কেনার রেট এখানে নয়)। */
  function receiptShareText(r) {
    if (!r) return '';
    var lines = [
      '🧾 পেমেন্টের রসিদ',
      'নাম: ' + r.customerName,
      (r.page ? 'পেইজ: ' + r.page : null),
      'তারিখ: ' + r.dateLabel,
      'প্রদত্ত টাকা: ' + bdt2(r.paid),
      'রেট: ৳' + (+r.rate || 0).toFixed(2) + '/$',
      'প্রাপ্ত ডলার: ' + usd2(r.dollars),
      'ব্যবহৃত: ' + usd2(r.used),
      'অবশিষ্ট ব্যালান্স: ' + usd2(r.remaining),
      'ধন্যবাদ।'
    ];
    return lines.filter(function (x) { return x != null; }).join('\n');
  }

  /* v2.5.0 — ইনভয়েসের ডাটা: কাস্টমারের সব লেনদেন (লাইন আইটেম)
     + মোট (প্রদত্ত, প্রাপ্ত ডলার, ব্যবহৃত, অবশিষ্ট/বকেয়া)।
     রসিদের মতোই: সব সংখ্যা আসল tx রেকর্ড থেকে (core.calcTx /
     customerSummary) — কখনো কোনো সংখ্যা বানানো হয় না। তারিখ,
     কাস্টমার, লাইন আইটেম, মোট — সব নিজে থেকে বসে; লেখা
     (invoiceText) আর লোগো (invoiceLogo) Settings থেকে আসে। */
  function buildInvoice(db, customer, C) {
    if (!db || !customer || !C) return null;
    var txs = ((db.tx || []).filter(function (x) { return x.customerId === customer.id; }) || [])
      .sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')); });
    var s = C.customerSummary(db, customer);
    var items = txs.map(function (tx) {
      var k = C.calcTx(tx, db.settings);
      return {
        txId: tx.id,
        dateISO: String(tx.date || '').slice(0, 10),
        dateLabel: fmtDate(tx.date),
        paid: k.paid,
        rate: k.rate,
        dollars: k.dollars,
        used: k.used,
        remaining: k.remaining,
        status: k.status,
        note: String(tx.note || '')
      };
    });
    var today = new Date();
    var stamp = today.getFullYear() + String(today.getMonth() + 1).padStart(2, '0') + String(today.getDate()).padStart(2, '0');
    var todayISO = (C.todayISO ? C.todayISO() : today.toISOString().slice(0, 10));
    return {
      invoiceNo: 'INV-' + String(customer.code || customer.id || '').replace(/[^A-Za-z0-9]/g, '') + '-' + stamp,
      dateISO: todayISO,
      dateLabel: fmtDate(todayISO),
      customerId: customer.id,
      customerName: customer.name || '',
      page: customer.page || '',
      phone: customer.phone || '',
      ownerName: (db.settings && db.settings.ownerName) || '',
      text: (db.settings && typeof db.settings.invoiceText === 'string' && db.settings.invoiceText.trim())
        ? db.settings.invoiceText : (C.DEFAULT_INVOICE_TEXT || ''),
      logo: (db.settings && typeof db.settings.invoiceLogo === 'string') ? db.settings.invoiceLogo : '',
      items: items,
      totals: {
        count: items.length,
        paid: s.paid,
        dollars: s.received,
        used: s.used,
        remaining: s.remaining,
        dueBdt: s.dueBdt || 0,
        status: s.status
      }
    };
  }

  return {
    fmtDate: fmtDate, usd2: usd2, bdt2: bdt2,
    buildReceipt: buildReceipt, receiptShareText: receiptShareText,
    buildInvoice: buildInvoice
  };
});
