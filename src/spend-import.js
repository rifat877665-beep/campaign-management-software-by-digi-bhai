'use strict';
/* Campaign Management Software by Digi Bhai — দৈনিক খরচের CSV ইমপোর্ট
   (v2.3.0 Phase 3 — H2)
   Ads Manager-এর daily-spend এক্সপোর্ট (long format: তারিখ, ক্যাম্পেইন/
   পেইজ, খরচ) থেকে বাল্ক স্পেন্ড এন্ট্রি আনা — শুধু pure লজিক, কোনো DOM,
   কোনো Firebase, কোনো গণিতের সূত্র এখানে নেই।
   - পার্স: dd/mm/yyyy (অ্যাপের নিয়ম), mm/dd/yyyy (শুধু যখন দ্বিতীয়
     অংশ > ১২ হলে নিশ্চিত), ISO yyyy-mm-dd, Excel সিরিয়াল নম্বর।
     দুই অংশই ≤ ১২ হলে dd/mm ধরা হয় (অ্যাপের dd/mm/yyyy নিয়ম)।
   - হেডার সারি: case-insensitive কলাম মেলানো, অতিরিক্ত কলাম সহ্য হয়।
   - ম্যাচ: Page নামে (case-insensitive, trimmed) — কখনো আন্দাজে নয়।
   - প্রিভিউ: মিলেছে / মেলেনি — ইমপোর্টের আগে ব্যবহারকারী দেখে নিশ্চিত করে।
   - Idempotent: date + campaign + amount-এ dedup — একই ফাইল দুইবার
     ইমপোর্ট করলে দ্বিতীয়বার ০টি নতুন এন্ট্রি।
   - তারিখ-সহ খরচ tx.spendLog-এ জমে ([{date, amount}]) — report.js-এর
     datedSpendEvents() হুক ঠিক এই আকারই পড়ে, তাই days-left কাজ করে।
     একই সঙ্গে tx.used-ও বাড়ে — মোট টাকা আর তারিখের লগ একমত থাকে।
   - FUND IS MANUAL ALWAYS: ইমপোর্ট শুধু SPEND যোগ করে; ফান্ড, রেট বা
     ডলার কেনার লগ কখনো ছোঁয় না। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SpendImport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* হেডার নামের ওরফে (ছোট হাতের, trim করা) — Ads Manager এক্সপোর্টে
     কলামের নামের ধরন বদলায়, তাই কয়েকটি পরিচিত নাম মেনে নেওয়া হয়। */
  var DATE_COLS = ['date', 'day', 'তারিখ'];
  var PAGE_COLS = ['page', 'campaign', 'campaign name', 'ad name', 'পেইজ', 'ক্যাম্পেইন'];
  var SPEND_COLS = ['spend', 'spent', 'amount', 'amount spent', 'spend ($)', 'amount ($)', 'spend (usd)', 'amount (usd)', 'খরচ'];

  function normHeader(h) {
    return String(h == null ? '' : h).trim().toLowerCase().replace(/\s+/g, ' ');
  }
  function isRealDate(y, m, d) {
    if (!(y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
    var dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  function isoOf(y, m, d) {
    return String(y) + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }

  /* তারিখ পার্স → 'YYYY-MM-DD' বা '' (অবৈধ হলে)।
     - সংখ্যা (Excel সিরিয়াল): core.js-এর toISODate-এর একই সূত্র।
     - ISO: yyyy-mm-dd (বা / দিয়ে)।
     - d/m/yyyy: প্রথম অংশ > ১২ → dd/mm; দ্বিতীয় অংশ > ১২ → mm/dd;
       দুটোই ≤ ১২ → dd/mm (অ্যাপের নিয়ম)। */
  function parseSpendDate(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number' && isFinite(v)) {
      if (v < 20000 || v > 80000) return '';
      var d = new Date(Math.round((v - 25569) * 86400000));
      return d.toISOString().slice(0, 10);
    }
    if (v instanceof Date && !isNaN(v.getTime())) {
      return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    }
    var s = String(v).trim();
    if (!s) return '';
    var m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/.exec(s);
    if (m) {
      var y = +m[1], mo = +m[2], da = +m[3];
      return isRealDate(y, mo, da) ? isoOf(y, mo, da) : '';
    }
    m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/.exec(s);
    if (m) {
      var a = +m[1], b = +m[2]; y = +m[3];
      var day, mon;
      if (a > 12 && b <= 12) { day = a; mon = b; }        /* নিশ্চিত dd/mm */
      else if (b > 12 && a <= 12) { day = b; mon = a; }   /* নিশ্চিত mm/dd */
      else if (a <= 12 && b <= 12) { day = a; mon = b; }  /* অস্পষ্ট → dd/mm (অ্যাপের নিয়ম) */
      else return '';
      return isRealDate(y, mon, day) ? isoOf(y, mon, day) : '';
    }
    return '';
  }

  /* টাকার অঙ্ক: কমা/ডলার চিহ্ন/$ সহ্য হয়; শূন্য বা নেতিবাচক নয়। */
  function parseSpendAmount(v) {
    if (v == null || v === '') return NaN;
    var s = String(v).trim().replace(/[$,৳\s]/g, '');
    if (!s) return NaN;
    var n = parseFloat(s);
    return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : NaN;
  }

  /* ---------- CSV পার্সার (কোট করা ফিল্ড, "" এস্কেপ, CRLF) ---------- */
  function splitCsvLines(text) {
    var rows = [], cur = [], field = '', inQ = false;
    var s = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (inQ) {
        if (ch === '"') {
          if (s[i + 1] === '"') { field += '"'; i++; }
          else inQ = false;
        } else field += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ',') { cur.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && s[i + 1] === '\n') i++;
        cur.push(field); field = '';
        rows.push(cur); cur = [];
      } else field += ch;
    }
    if (field !== '' || cur.length) { cur.push(field); rows.push(cur); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }

  function findCol(headers, aliases) {
    for (var i = 0; i < headers.length; i++) {
      if (aliases.indexOf(normHeader(headers[i])) !== -1) return i;
    }
    return -1;
  }

  /* CSV টেক্সট → { rows, errors }
     rows: [{ line, date (ISO বা ''), page, amount (সংখ্যা বা NaN), error }]
     error: '' | 'invalidDate' | 'invalidAmount' | 'missingPage'
     হেডার না পেলে (তিন কলামের একটিও মেলেনি) errors-এ জানানো হয়। */
  function parseSpendCsv(text) {
    var lines = splitCsvLines(text);
    var out = { rows: [], errors: [] };
    if (!lines.length) { out.errors.push('empty'); return out; }
    var headers = lines[0];
    var di = findCol(headers, DATE_COLS);
    var pi = findCol(headers, PAGE_COLS);
    var si = findCol(headers, SPEND_COLS);
    if (di < 0 || pi < 0 || si < 0) {
      out.errors.push('missingColumns');
      return out;
    }
    for (var i = 1; i < lines.length; i++) {
      var r = lines[i];
      var rawDate = r[di] == null ? '' : String(r[di]).trim();
      var page = r[pi] == null ? '' : String(r[pi]).trim();
      var rawAmt = r[si] == null ? '' : String(r[si]).trim();
      var date = parseSpendDate(rawDate);
      var amount = parseSpendAmount(rawAmt);
      var error = '';
      if (!page) error = 'missingPage';
      else if (!date) error = 'invalidDate';
      else if (!isFinite(amount)) error = 'invalidAmount';
      out.rows.push({ line: i + 1, date: date, page: page, amount: amount, rawDate: rawDate, error: error });
    }
    return out;
  }

  /* ---------- ম্যাচিং ও প্রিভিউ ---------- */
  function normPage(p) { return String(p == null ? '' : p).trim().toLowerCase(); }

  function findCustomerByPage(db, page) {
    var want = normPage(page);
    if (!want) return null;
    var list = (db && db.customers) || [];
    for (var i = 0; i < list.length; i++) {
      if (normPage(list[i].page) === want) return list[i];
    }
    return null;
  }

  /* কাস্টমারের সর্বশেষ Running লেনদেন (তারিখে নতুন আগে) — খরচ এখানেই
     যোগ হয়; Running না থাকলে সারিটি ইমপোর্ট হয় না (নীরবে বানানো হয় না)। */
  function findRunningTx(db, customerId) {
    var best = null;
    ((db && db.tx) || []).forEach(function (x) {
      if (x.customerId !== customerId || x.status !== 'Running') return;
      if (!best || String(x.date || '') > String(best.date || '')) best = x;
    });
    return best;
  }

  /* ---------- তারিখ-সহ খরচের নির্ধারিত লেখা (v2.3.1 — H1 ডুয়াল মোড) ----------
     একই দিনের একই উৎসের খরচের নির্ধারিত পরিচয়: spendLog এন্ট্রি
     {date, source} — source 'mcp' (PC-Muse-র দৈনিক টান) বা 'csv'।
     - একই তারিখ + একই উৎস + একই অঙ্ক আবার এলে: কিছুই বদলায় না
       (duplicate: true) — চক্র দুইবার চললেও, বা MCP + Firestore
       দুই পথে একই খরচ লেখা হলেও, টাকা দুইবার যোগ হয় না।
     - একই তারিখ + একই উৎস, কিন্তু অঙ্ক বদলেছে (Meta-র সংখ্যা শুধরে
       গেছে): পার্থক্য (delta) দিয়ে tx.used শুধরে নেওয়া হয় — পুরো
       অঙ্ক আবার যোগ করা হয় না।
     - নতুন তারিখ/উৎস: এন্ট্রি যোগ হয় + tx.used বাড়ে।
     হাতে যোগ করা খরচ (+Spend) spendLog-এ থাকে না, তাই delta শুধু
     এই উৎসের আগের এন্ট্রির সঙ্গেই হিসাব হয় — হাতের এন্ট্রি অক্ষত।
     ফেরত: { applied, duplicate, delta, used } — pure লজিক, tx-কে
     জায়গাতেই বদলায় (applySpendImport-এর মতো); সংরক্ষণ ডাকার কাজ। */
  function applyDatedSpend(tx, date, amount, source) {
    var d = String(date || '').slice(0, 10);
    var amt = Math.round((+amount || 0) * 100) / 100;
    var src = String(source || 'mcp');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !(amt > 0)) {
      return { applied: false, duplicate: false, delta: 0, used: Math.round(((tx && +tx.used) || 0) * 100) / 100, error: 'invalid' };
    }
    if (!tx || typeof tx !== 'object') return { applied: false, duplicate: false, delta: 0, used: 0, error: 'invalid' };
    if (!Array.isArray(tx.spendLog)) tx.spendLog = [];
    var prev = null;
    tx.spendLog.forEach(function (e) {
      if (e && e.date === d && String(e.source || '') === src) prev = e;
    });
    if (prev) {
      if (+prev.amount === amt) {
        return { applied: false, duplicate: true, delta: 0, used: Math.round(((+tx.used || 0)) * 100) / 100 };
      }
      var delta = Math.round((amt - (+prev.amount || 0)) * 100) / 100;
      prev.amount = amt;
      tx.used = Math.round(((+tx.used || 0) + delta) * 100) / 100;
      return { applied: true, duplicate: false, delta: delta, used: tx.used };
    }
    tx.spendLog.push({ date: d, amount: amt, source: src });
    tx.used = Math.round(((+tx.used || 0) + amt) * 100) / 100;
    return { applied: true, duplicate: false, delta: amt, used: tx.used };
  }

  /* dedup চাবি: কাস্টমার + তারিখ + অঙ্ক। আগের ইমপোর্টের spendLog-এ
     থাকলে, বা একই ফাইলের ভেতরে দুইবার থাকলে — দ্বিতীয়টি ডুপ্লিকেট। */
  function hasSpendEvent(db, customerId, date, amount) {
    var found = false;
    ((db && db.tx) || []).forEach(function (x) {
      if (x.customerId !== customerId) return;
      (x.spendLog || []).forEach(function (e) {
        if (e && e.date === date && +e.amount === +amount) found = true;
      });
    });
    return found;
  }

  /* rows → { matched, skipped }
     matched: [{ row, customer, tx, date, amount }]
     skipped: [{ row, reason }] — reason: 'invalid' | 'noCustomer' |
       'noRunningTx' | 'duplicate' (কখনো নীরবে বাদ নয়)। */
  function previewSpendImport(db, rows) {
    var matched = [], skipped = [];
    var seen = {};
    (rows || []).forEach(function (row) {
      if (row.error) { skipped.push({ row: row, reason: 'invalid' }); return; }
      var c = findCustomerByPage(db, row.page);
      if (!c) { skipped.push({ row: row, reason: 'noCustomer' }); return; }
      var key = c.id + '|' + row.date + '|' + row.amount;
      if (seen[key] || hasSpendEvent(db, c.id, row.date, row.amount)) {
        skipped.push({ row: row, reason: 'duplicate' });
        return;
      }
      var tx = findRunningTx(db, c.id);
      if (!tx) { skipped.push({ row: row, reason: 'noRunningTx' }); return; }
      seen[key] = true;
      matched.push({ row: row, customer: c, tx: tx, date: row.date, amount: row.amount });
    });
    return { matched: matched, skipped: skipped };
  }

  /* প্রিভিউ অনুযায়ী আসল ইমপোর্ট: tx.used বাড়ে + spendLog-এ তারিখ-সহ
     এন্ট্রি জমে। ফান্ড/রেট/কেনা — কিছুই ছোঁয় না।
     ফেরত: { imported, totalUsd, txIds } — app.js এগুলো outbox-এ তোলে। */
  function applySpendImport(db, preview) {
    var imported = 0, totalUsd = 0;
    var txIds = {};
    (preview.matched || []).forEach(function (m) {
      var tx = m.tx;
      if (!tx) return;
      /* একই ফাইল দুইবার apply হলে দ্বিতীয়বার dedup ধরে — apply-ও
         নিজে যাচাই করে, যাতে preview ছাড়া ডাকলেও ডুপ্লিকেট না হয়। */
      if (hasSpendEvent(db, m.customer.id, m.date, m.amount)) return;
      if (!Array.isArray(tx.spendLog)) tx.spendLog = [];
      tx.spendLog.push({ date: m.date, amount: m.amount, source: 'csv' });
      tx.used = Math.round(((+tx.used || 0) + m.amount) * 100) / 100;
      txIds[tx.id] = true;
      imported++;
      totalUsd = Math.round((totalUsd + m.amount) * 100) / 100;
    });
    return { imported: imported, totalUsd: totalUsd, txIds: Object.keys(txIds) };
  }

  return {
    DATE_COLS: DATE_COLS, PAGE_COLS: PAGE_COLS, SPEND_COLS: SPEND_COLS,
    parseSpendDate: parseSpendDate, parseSpendAmount: parseSpendAmount,
    parseSpendCsv: parseSpendCsv, splitCsvLines: splitCsvLines,
    findCustomerByPage: findCustomerByPage, findRunningTx: findRunningTx,
    hasSpendEvent: hasSpendEvent,
    previewSpendImport: previewSpendImport, applySpendImport: applySpendImport,
    applyDatedSpend: applyDatedSpend
  };
});
