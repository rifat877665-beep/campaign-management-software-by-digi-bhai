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
  var invoiceSeq = 0; /* v2.8.6 (V) same-day invoice uniqueness */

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

  /* Phase 2 (spec §7.2/§7.3, D6) — campaign identity + three figures.
     Standalone UMD: no require of core/campaign-model (that would break
     the browser load order); Core is passed in by the caller as before.
     CAMP display mirrors campaign-model.displayCampaignNumber: a
     campaign with no assigned number yet is 'CAMP-pending', never a
     guessed number. */
  var EPS = 0.005;
  function campCode(tx) {
    var n = Math.floor(+((tx && tx.campaignNumber) || 0));
    if (!tx || tx.campaignNumberStatus === 'pending-sync' || !(n > 0)) return 'CAMP-pending';
    return 'CAMP-' + String(n).padStart(4, '0');
  }
  function campaignNameOf(tx) { return String((tx && tx.campaignName) || '').trim(); }
  function campaignLabelOf(tx) {
    var name = campaignNameOf(tx), code = campCode(tx);
    return name ? name + ' (' + code + ')' : code;
  }
  /* D6 three separate, non-overlapping figures. Prefer Core's
     customerThreeFigures (single source); fall back to the same
     derivation from calcTx so an older Core still renders correctly:
     remaining = Σ positive remaining of non-Completed/Carry
     Forward/Archived campaigns, overallDue = Σ |negative remaining|
     of the same set (surplus never nets Due away), held = unconsumed
     carry-forward entries (excluded from remaining). */
  function threeFigures(db, customer, C) {
    var empty = { remaining: 0, overallDue: 0, heldCarryForward: 0 };
    if (!db || !customer || !C) return empty;
    if (typeof C.customerThreeFigures === 'function') {
      var t = C.customerThreeFigures(db, customer) || {};
      return {
        remaining: +t.remaining || 0,
        overallDue: +t.overallDue || 0,
        heldCarryForward: +t.heldCarryForward || 0
      };
    }
    var remaining = 0, overallDue = 0;
    ((db.tx || []).filter(function (x) { return x.customerId === customer.id; })).forEach(function (tx) {
      if (tx.status === 'Completed' || tx.status === 'Carry Forward' || tx.lifecycleStatus === 'Archived') return;
      var k = C.calcTx(tx, db.settings);
      if (k.remaining > EPS) remaining += k.remaining;
      else if (k.remaining < -EPS) overallDue += -k.remaining;
    });
    var held = (typeof C.heldCredit === 'function')
      ? C.heldCredit(customer)
      : (customer.carriedForward || []).reduce(function (a, e) { return a + Math.max(0, +(e && e.amount) || 0); }, 0);
    var r2 = function (n) { return Math.round(n * 100) / 100; };
    return { remaining: r2(remaining), overallDue: r2(overallDue), heldCarryForward: r2(held) };
  }
  function dueOf(remaining) { return remaining < -EPS ? -remaining : 0; }

  /* একটি লেনদেনের রসিদের ডাটা — tx ও db-র আসল রেকর্ড থেকে।
     remaining: এই পেমেন্টসহ কাস্টমারের বর্তমান অবশিষ্ট ব্যালান্স
     (customerSummary থেকে — গ্রাহক "আমার ব্যালান্স কত" জানতে চাইলে
     এটাই উত্তর)।
     v2.4.6: মৃত ফিল্ড margin + txRemaining তুলে দেওয়া হয়েছে — রসিদ
     মোডাল বা শেয়ার-টেক্সট কোনোটাই এগুলো দেখাত না। */
  /* v2.5.8, item 42 — রসিদের দেখানোর লেখা/লোগো/স্বাক্ষর/সিল: Settings
     থেকে (invoiceTitle/invoiceText/invoiceExtraText/invoiceLogo/
     invoiceSignature/invoiceSeal); over দিলে সেই রসিদের জন্য ওটা
     জেতে (জেনারেটের আগের টেক্সট এডিটর)। শুধু দেখানো — কোনো সংখ্যা
     এখানে বদলায় না। */
  function receiptDisplay(db, C, over) {
    var s = (db && db.settings) || {};
    var o = over || {};
    var pick = function (key) {
      if (o && typeof o[key] === 'string') return o[key];
      return (typeof s[key] === 'string') ? s[key] : '';
    };
    var title = pick('invoiceTitle').trim();
    var text = pick('invoiceText').trim();
    return {
      title: title || (s.ownerName || ''),
      /* v2.5.9 (item 47) — দ্বিতীয় শিরোনাম (সাবটাইটেল/ট্যাগলাইন):
         Settings থেকে; খালি থাকলে কিছু দেখায় না। */
      subtitle: pick('invoiceSubtitle').trim(),
      text: text || (C.DEFAULT_INVOICE_TEXT || ''),
      extraText: pick('invoiceExtraText'),
      logo: pick('invoiceLogo'),
      signature: pick('invoiceSignature'),
      seal: pick('invoiceSeal')
    };
  }

  function buildReceipt(db, tx, C, over) {
    if (!db || !tx || !C) return null;
    var c = (db.customers || []).find(function (x) { return x.id === tx.customerId; }) || null;
    var k = C.calcTx(tx, db.settings);
    var s = c ? C.customerSummary(db, c) : null;
    var three = c ? threeFigures(db, c, C)
      : { remaining: Math.max(0, k.remaining), overallDue: dueOf(k.remaining), heldCarryForward: 0 };
    var campId = campCode(tx);
    var campaignDue = dueOf(k.remaining);
    /* Phase 2 §7.2: PRIMARY = this campaign (name/CAMP/Page, deposit,
       received, usedShown, remaining-or-Due); SECONDARY = D6 three
       figures for the whole customer. A Due campaign stays Due even
       when other campaigns hold a surplus — the surplus only appears
       in the secondary figures, it never replaces/hides the Due.
       Legacy fields (paid/dollars/used/remaining/status, and the
       internal-only rate/avgPurchaseRate the existing tests/app read)
       are kept unchanged for compatibility; rate/avgPurchaseRate must
       never be rendered on the customer document or in share text. */
    var primary = {
      campaignId: tx.id,
      campaignName: campaignNameOf(tx),
      campId: campId,
      campaignNumber: campId,
      campaignLabel: campaignLabelOf(tx),
      page: (tx.page || (c && c.page) || ''),
      deposit: k.paid,
      received: k.dollars,
      usedShown: k.usedShown,
      remaining: k.remaining,
      due: campaignDue,
      isDue: campaignDue > 0,
      status: k.status
    };
    return {
      txId: tx.id,
      campaignId: tx.id,
      campaignName: primary.campaignName,
      campId: campId,
      campaignNumber: campId,
      campaignLabel: primary.campaignLabel,
      customerId: tx.customerId,
      customerName: c ? c.name : '',
      page: primary.page,
      phone: (c && c.phone) || '',
      dateISO: String(tx.date || '').slice(0, 10),
      dateLabel: fmtDate(tx.date),
      paid: k.paid,
      deposit: k.paid,
      campaignDeposit: k.paid,
      rate: k.rate,
      dollars: k.dollars,
      received: k.dollars,
      campaignReceived: k.dollars,
      /* v2.5.9 (item 49) — গ্রাহকের রসিদে Used = usedShown: Completed
         অর্ডারে পুরো প্রাপ্ত ডলার ($27.64), Remaining $0 — আসল Meta
         খরচ ($25.26) আর $2.38 Additional Profit-এর ফাঁকটা ভেতরের
         হিসাব, গ্রাহকের কাগজে কখনো আসে না। */
      used: k.usedShown,
      usedShown: k.usedShown,
      campaignUsed: k.usedShown,
      campaignRemaining: k.remaining,
      campaignDue: campaignDue,
      isDue: campaignDue > 0,
      remaining: s ? s.remaining : k.remaining,
      customerRemaining: three.remaining,
      overallDue: three.overallDue,
      customerOverallDue: three.overallDue,
      heldCarryForward: three.heldCarryForward,
      threeFigures: three,
      customerThreeFigures: three,
      primary: primary,
      secondary: three,
      status: k.status,
      avgPurchaseRate: C.purchaseAvgRate(db),
      display: receiptDisplay(db, C, over)
    };
  }

  /* WhatsApp-এ পাঠানোর রসিদের টেক্সট (বাংলা, গ্রাহককে দেখানোর মতো)।
     Phase 2 §7.2: mirrors the receipt — primary campaign figures
     first (remaining, or Due when negative), then the labelled D6
     three figures. Separation rule (§7.1): rate, margin, profit,
     fund and avgPurchaseRate NEVER appear here, even though legacy
     internal fields exist on the receipt object. Older receipt
     objects without the Phase 2 fields still render from the legacy
     fields. */
  function receiptShareText(r) {
    if (!r) return '';
    var three = r.threeFigures || r.customerThreeFigures || r.secondary || null;
    var custRemaining = three ? three.remaining
      : (r.customerRemaining != null ? r.customerRemaining : r.remaining);
    var overallDue = three ? three.overallDue
      : (r.overallDue != null ? r.overallDue : (r.customerOverallDue || 0));
    var held = three ? three.heldCarryForward : (r.heldCarryForward || 0);
    var campRemaining = (r.campaignRemaining != null) ? r.campaignRemaining : r.remaining;
    var campDue = (r.campaignDue != null) ? r.campaignDue : dueOf(campRemaining);
    var label = r.campaignLabel
      || (r.campaignName ? r.campaignName + (r.campId ? ' (' + r.campId + ')' : '') : (r.campId || ''));
    var lines = [
      '🧾 পেমেন্টের রসিদ',
      'নাম: ' + r.customerName,
      (r.page ? 'পেইজ: ' + r.page : null),
      (label ? 'ক্যাম্পেইন: ' + label : null),
      'তারিখ: ' + r.dateLabel,
      'ক্যাম্পেইনে প্রদত্ত টাকা: ' + bdt2(r.campaignDeposit != null ? r.campaignDeposit : r.paid),
      'ক্যাম্পেইনে প্রাপ্ত ডলার: ' + usd2(r.campaignReceived != null ? r.campaignReceived : r.dollars),
      'ক্যাম্পেইনে ব্যবহৃত: ' + usd2(r.campaignUsed != null ? r.campaignUsed : r.used),
      (campDue > 0
        ? 'ক্যাম্পেইন বকেয়া (Due): ' + usd2(campDue)
        : 'ক্যাম্পেইন অবশিষ্ট ব্যালান্স: ' + usd2(campRemaining)),
      'সব ক্যাম্পেইন মিলিয়ে অবশিষ্ট ব্যালান্স: ' + usd2(custRemaining),
      'সব ক্যাম্পেইন মিলিয়ে মোট বকেয়া (Due): ' + usd2(overallDue),
      'Carry Forward-এ রাখা: ' + usd2(held),
      'ধন্যবাদ।'
    ];
    return lines.filter(function (x) { return x != null; }).join('\n');
  }

  /* v2.5.0 — ইনভয়েসের ডাটা: কাস্টমারের সব লেনদেন (লাইন আইটেম)
     + মোট (প্রদত্ত, প্রাপ্ত ডলার, ব্যবহৃত, অবশিষ্ট/বকেয়া)।
     রসিদের মতোই: সব সংখ্যা আসল tx রেকর্ড থেকে (core.calcTx /
     customerSummary) — কখনো কোনো সংখ্যা বানানো হয় না। তারিখ,
     কাস্টমার, লাইন আইটেম, মোট — সব নিজে থেকে বসে; শিরোনাম/লেখা/
     অতিরিক্ত লেখা/লোগো/স্বাক্ষর/সিল Settings থেকে আসে (v2.5.8:
     receiptDisplay) — over দিলে সেই ইনভয়েসের জন্য ওটা জেতে। */
  function buildInvoice(db, customer, C, over) {
    if (!db || !customer || !C) return null;
    var txs = ((db.tx || []).filter(function (x) { return x.customerId === customer.id; }) || [])
      .sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')); });
    var s = C.customerSummary(db, customer);
    var three = threeFigures(db, customer, C);
    var disp = receiptDisplay(db, C, over);
    /* Phase 2 §7.3: one line per campaign — never merged into one
       anonymous total. Each line carries name/CAMP/date/paid/
       dollars/usedShown/remaining-or-Due; legacy line fields kept. */
    var items = txs.map(function (tx) {
      var k = C.calcTx(tx, db.settings);
      var campId = campCode(tx);
      var lineDue = dueOf(k.remaining);
      return {
        txId: tx.id,
        campaignId: tx.id,
        campaignName: campaignNameOf(tx),
        campId: campId,
        campaignNumber: campId,
        campaignLabel: campaignLabelOf(tx),
        page: (tx.page || customer.page || ''),
        dateISO: String(tx.date || '').slice(0, 10),
        dateLabel: fmtDate(tx.date),
        paid: k.paid,
        deposit: k.paid,
        rate: k.rate,
        dollars: k.dollars,
        received: k.dollars,
        /* v2.5.9 (item 49) — গ্রাহকের ইনভয়েসে Used = usedShown
           (Completed -> পুরো প্রাপ্ত ডলার)। আসল Meta খরচ ভেতরের হিসাব। */
        used: k.usedShown,
        usedShown: k.usedShown,
        remaining: k.remaining,
        campaignRemaining: k.remaining,
        due: lineDue,
        campaignDue: lineDue,
        isDue: lineDue > 0,
        status: k.status,
        note: String(tx.note || '')
      };
    });
    var today = new Date();
    var stamp = today.getFullYear() + String(today.getMonth() + 1).padStart(2, '0') + String(today.getDate()).padStart(2, '0');
    /* v2.8.6: stable per issue — same customer/day/content reopens
       with the SAME number; different content gets a different one
       (deterministic content hash, no clock/sequence drift). */
    var hashSrc = items.map(function (it) { return it.campaignId + ':' + it.paid + ':' + it.received + ':' + it.used + ':' + it.remaining; }).join('|');
    var h = 5381; for (var hi = 0; hi < hashSrc.length; hi++) h = ((h << 5) + h + hashSrc.charCodeAt(hi)) >>> 0;
    stamp += '-' + String(h % 1000000000).padStart(9, '0');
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
      title: disp.title,
      subtitle: disp.subtitle,
      text: disp.text,
      extraText: disp.extraText,
      logo: disp.logo,
      signature: disp.signature,
      seal: disp.seal,
      items: items,
      /* D6 three figures, top-level and inside totals: customer
         remaining / overall Due / held carry-forward, each separate
         — overall Due is never netted away by a surplus. */
      customerRemaining: three.remaining,
      overallDue: three.overallDue,
      customerOverallDue: three.overallDue,
      heldCarryForward: three.heldCarryForward,
      threeFigures: three,
      customerThreeFigures: three,
      totals: {
        count: items.length,
        /* v2.8.3: totals are the sum of the PRINTED (cent-rounded)
           lines, so the invoice always adds up exactly as shown. */
        paid: Math.round(items.reduce(function (a, it) { return a + Math.round(it.paid * 100); }, 0)) / 100,
        dollars: Math.round(items.reduce(function (a, it) { return a + Math.round(it.dollars * 100); }, 0)) / 100,
        received: Math.round(items.reduce(function (a, it) { return a + Math.round(it.dollars * 100); }, 0)) / 100,
        used: Math.round(items.reduce(function (a, it) { return a + Math.round(it.usedShown * 100); }, 0)) / 100,
        usedShown: Math.round(items.reduce(function (a, it) { return a + Math.round(it.usedShown * 100); }, 0)) / 100,
        remaining: Math.round(items.reduce(function (a, it) { return a + Math.round(it.remaining * 100); }, 0)) / 100,
        customerRemaining: three.remaining,
        overallDue: three.overallDue,
        customerOverallDue: three.overallDue,
        heldCarryForward: three.heldCarryForward,
        threeFigures: three,
        dueBdt: s.dueBdt || 0,
        status: s.status
      }
    };
  }

  return {
    fmtDate: fmtDate, usd2: usd2, bdt2: bdt2,
    campCode: campCode, campaignLabelOf: campaignLabelOf, threeFigures: threeFigures,
    buildReceipt: buildReceipt, receiptShareText: receiptShareText,
    buildInvoice: buildInvoice
  };
});
