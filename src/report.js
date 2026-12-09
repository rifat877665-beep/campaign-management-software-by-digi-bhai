'use strict';
/* Campaign Management Software by Digi Bhai — দৈনিক ব্যালেন্স রিপোর্ট +
   সকালের সারাংশ (v2.3.0 Phase 2 — H1 + Q4)
   শুধু pure লজিক — কোনো DOM, কোনো i18n, কোনো গণিতের সূত্র এখানে নেই:
   ফান্ড − খরচ = অবশিষ্ট, Due/কম-ব্যালেন্সের সংজ্ঞা — সবই core.js-এর
   customerSummary() থেকে আসে; এই মডিউল শুধু সাজায়, সারি বানায়,
   সারাংশ লেখে আর সময় হিসাব করে।
   - H1: প্রত্যেক কাস্টমারের ব্যালেন্স (fund − spend), $৫-এর নিচে
     ফ্ল্যাগ, days-left শুধু আসল তারিখ-সহ খরচের ডাটা থাকলে।
   - Q4: "Needs attention" কিউ-এর বর্ধিত রূপ — Due / কম ব্যালেন্স /
     খরচ হয়নি (stalled) / দ্রুত শেষ হচ্ছে (pacing) — একটাই তালিকা,
     সবচেয়ে জরুরি আগে।
   - FUND IS MANUAL ALWAYS: এখানে কিছুই ফান্ড/রেট/ক্রয় ছোঁয় না;
     শুধু পড়ে। WhatsApp-ও শুধু wa.me লিংক (core.js-এর টেমপ্লেট)
     — কোনো অটো-সেন্ড নয়, কোনো Meta API নয়। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Report = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EPS = 0.005; // core.js-এর EPS-এর মতোই: Due ধরা হয় remaining < -EPS হলে
  var DEFAULT_REPORT_TIME = '12:00';
  /* খরচ হয়নি (stalled): Running লেনদেনে $০ খরচ, আর লেনদেনের তারিখ
     আজ থেকে অন্তত এত দিন পুরনো। সদ্য খোলা ক্যাম্পেইন (আজ/গতকালের)
     আটকে আছে বলা যায় না — তাই ৭ দিনের সীমা। */
  var STALLED_DAYS = 7;
  /* দ্রুত শেষ হচ্ছে (pacing): Running অবস্থায় প্রাপ্ত ডলারের অন্তত
     ৯০% খরচ হয়ে গেছে — ব্যালেন্স ফুরিয়ে আসছে। ক্যাম্পেইনের শেষ
     তারিখ বা তারিখ-সহ খরচের লগ অ্যাপে নেই, তাই সময়-ভিত্তিক pacing
     হিসাব করা যায় না; এটাই সৎ সংকেত। */
  var PACING_PCT = 90;

  /* "HH:MM" যাচাই — ঠিক হলে সেটাই, না হলে ডিফল্ট 12:00। */
  function parseReportTime(v) {
    var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v == null ? '' : v).trim());
    return m ? m[1] + ':' + m[2] : DEFAULT_REPORT_TIME;
  }
  function reportTime(db) {
    return parseReportTime(db && db.settings ? db.settings.reportTime : null);
  }

  /* Dashboard-এর কম-ব্যালেন্স নিয়মেরই পুনর্ব্যবহার (কোনো নতুন সংজ্ঞা
     নয়): লেনদেন আছে, Completed নয়, Due নয়, আর অবশিষ্ট সীমার নিচে।
     v2.5.5 — 'Settled' আর নেই; Completed অর্ডারের remaining $0, তাই
     Completed কাস্টমারকে কম-ব্যালেন্স হিসেবে ধরা যাবে না।
     কঠোর `<` — $৫.০০ ঠিক সীমায় ফ্ল্যাগ হয় না, $৪.৯৯ হয়। */
  function isLowBalance(db, s) {
    var limit = db && db.settings ? (+db.settings.lowBalanceUsd || 0) : 0;
    return s.count > 0 && s.status !== 'Completed' && s.status !== 'Carry Forward' && s.remaining >= -EPS && s.remaining < limit;
  }
  function isDue(s) { return s.remaining < -EPS; }

  /* ---------- Days-left: শুধু আসল তারিখ-সহ খরচের ডাটা থাকলে ----------
     তারিখ-সহ খরচের উৎস: প্রতিটি লেনদেনের spendLog ([{date, amount}])
     — PC-Muse-র শিডিউল সিঙ্ক / bridge এখানেই লেখে (src/spend-import.js)।
     +Spend ফ্লো শুধু tx.used বাড়ায়, তার তারিখ কোথাও লেখা হয় না —
     তাই হাতে যোগ করা খরচ এখানে আসে না, days-left-ও তার ওপর ভরসা
     করে না। লগ খালি হলে [] ফেরে আর days-left হয় "—" — কখনো
     আন্দাজি সংখ্যা নয়। সূত্র (মোট খরচ ÷ দিনের ব্যবধান) আগেই তৈরি।
     events: [{ date: 'YYYY-MM-DD', amount: ডলার }, ...] */
  function datedSpendEvents(db, customerId) {
    var events = [];
    ((db && db.tx) || []).forEach(function (x) {
      if (x.customerId !== customerId) return;
      (x.spendLog || []).forEach(function (e) {
        var d = String((e && e.date) || '').slice(0, 10);
        var a = +(e && e.amount) || 0;
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && a > 0) events.push({ date: d, amount: a });
      });
    });
    events.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
    return events;
  }

  /* events থেকে গড় দৈনিক খরচ → অবশিষ্ট দিয়ে কত দিন চলবে।
     শর্ত: অন্তত ২টি আলাদা তারিখ, ব্যবধান ≥ ১ দিন, মোট খরচ > ০,
     অবশিষ্ট > ০। না হলে null (UI-তে "—") — কখনো আন্দাজি সংখ্যা নয়। */
  function daysLeftFromEvents(remaining, events) {
    if (!(remaining > EPS)) return null;
    var byDay = {};
    (events || []).forEach(function (e) {
      var d = String((e && e.date) || '').slice(0, 10);
      var a = +(e && e.amount) || 0;
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && a > 0) byDay[d] = (byDay[d] || 0) + a;
    });
    var days = Object.keys(byDay).sort();
    if (days.length < 2) return null;
    var total = days.reduce(function (s, d) { return s + byDay[d]; }, 0);
    var spanMs = new Date(days[days.length - 1] + 'T00:00:00Z').getTime() - new Date(days[0] + 'T00:00:00Z').getTime();
    var spanDays = spanMs / 86400000;
    if (!(spanDays >= 1) || !(total > 0)) return null;
    var avgDaily = total / spanDays;
    if (!(avgDaily > 0)) return null;
    return Math.round((remaining / avgDaily) * 10) / 10;
  }

  function daysLeftFor(db, c, s) {
    return daysLeftFromEvents(s.remaining, datedSpendEvents(db, c.id));
  }

  /* ---------- H1: দৈনিক ব্যালেন্স রিপোর্ট ----------
     প্রত্যেক কাস্টমার — লেনদেন না থাকলেও। সারি: অবশিষ্ট কম থেকে বেশি
     (সবচেয়ে জরুরি আগে: Due → কম ব্যালেন্স → বাকিরা)। */
  function balanceRows(db, core) {
    var rows = db.customers.map(function (c) {
      var s = core.customerSummary(db, c);
      return {
        c: c, s: s,
        /* v2.5.6 — Reports-এও দেখানোর Used (usedShown): Completed
           অর্ডারে পুরো প্রাপ্ত ডলার — Transactions-এর সঙ্গে মেলে। */
        received: s.received, used: s.usedShown, remaining: s.remaining,
        due: isDue(s), low: isLowBalance(db, s),
        daysLeft: daysLeftFor(db, c, s)
      };
    });
    rows.sort(function (a, b) {
      if (a.remaining !== b.remaining) return a.remaining - b.remaining;
      return String(a.c.name).localeCompare(String(b.c.name));
    });
    return rows;
  }

  /* রিপোর্টের সারির WhatsApp টেমপ্লেট: Due → due, কম ব্যালেন্স →
     lowbalance, বাকিদের আপডেট (core.js-এর messageFor/waLink-ই
     টেক্সট বানায়)। */
  function waKindForRow(row) {
    return row.due ? 'due' : (row.low ? 'lowbalance' : 'update');
  }

  /* ---------- Q4: সকালের সারাংশ (Needs-attention কিউ-এর বর্ধিত রূপ) ----------
     একটাই তালিকা — এক কাস্টমার একবারই আসে, সবচেয়ে জরুরি কারণে।
     র‍্যাঙ্ক: Due (বকেয়া বেশি আগে) → কম ব্যালেন্স (অবশিষ্ট কম আগে)
     → দ্রুত শেষ হচ্ছে (ব্যবহৃত % বেশি আগে) → খরচ হয়নি (পুরনো
     লেনদেন আগে)। */
  var KIND_RANK = { due: 0, low: 1, pacing: 2, stalled: 3 };
  function waKindForItem(it) {
    return it.kind === 'due' ? 'due' : (it.kind === 'low' ? 'lowbalance' : 'update');
  }

  function morningItems(db, core, todayISO) {
    var today = String(todayISO || '').slice(0, 10);
    var items = [];
    db.customers.forEach(function (c) {
      var s = core.customerSummary(db, c);
      if (!s.count) return;
      var txs = db.tx.filter(function (x) { return x.customerId === c.id; });
      if (isDue(s)) {
        items.push({ c: c, s: s, kind: 'due', impact: -s.remaining, detail: s.remaining });
        return;
      }
      if (isLowBalance(db, s)) {
        items.push({ c: c, s: s, kind: 'low', impact: -s.remaining, detail: s.remaining });
        return;
      }
      /* দ্রুত শেষ হচ্ছে: Running, অবশিষ্ট আছে, কিন্তু প্রাপ্তের
         ≥৯০% খরচ হয়ে গেছে। */
      var running = txs.filter(function (x) { return x.status === 'Running'; });
      var pacingTx = null, pacingPct = 0;
      running.forEach(function (x) {
        var k = core.calcTx(x, db.settings);
        if (k.dollars > 0) {
          var p = k.used / k.dollars * 100;
          if (p >= PACING_PCT && p > pacingPct) { pacingPct = p; pacingTx = x; }
        }
      });
      if (pacingTx) {
        items.push({ c: c, s: s, kind: 'pacing', impact: pacingPct, detail: pacingPct });
        return;
      }
      /* খরচ হয়নি: Running লেনদেনে $০ খরচ, তারিখ অন্তত ৭ দিন পুরনো। */
      var stalled = null;
      running.forEach(function (x) {
        var used = +x.used || 0;
        var d = String(x.date || '').slice(0, 10);
        if (used === 0 && /^\d{4}-\d{2}-\d{2}$/.test(d) && today) {
          var ageDays = (new Date(today + 'T00:00:00Z').getTime() - new Date(d + 'T00:00:00Z').getTime()) / 86400000;
          if (ageDays >= STALLED_DAYS && (!stalled || d < stalled.date)) stalled = x;
        }
      });
      if (stalled) {
        items.push({ c: c, s: s, kind: 'stalled', impact: 0, detail: stalled.date });
      }
    });
    items.sort(function (a, b) {
      var r = KIND_RANK[a.kind] - KIND_RANK[b.kind];
      if (r) return r;
      if (a.kind === 'due' || a.kind === 'low') return b.impact - a.impact;
      if (a.kind === 'pacing') return b.impact - a.impact;
      return String(a.detail || '').localeCompare(String(b.detail || ''));
    });
    return items;
  }

  /* ---------- দৈনিক ট্রিগার: পরের নির্ধারিত সময় পর্যন্ত মিলিসেকেন্ড ----------
     লোকাল-ফার্স্ট অ্যাপ ব্যাকগ্রাউন্ডে চলে না — এই টাইমার শুধু অ্যাপ
     খোলা থাকলে ফায়ার করে; আজকের সময় পেরিয়ে গেলে আগামীকাল। */
  function msUntilReportTime(now, timeStr) {
    var t = parseReportTime(timeStr);
    var parts = t.split(':');
    var target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), +parts[0], +parts[1], 0, 0);
    var ms = target.getTime() - now.getTime();
    if (ms <= 0) ms += 24 * 60 * 60 * 1000;
    return ms;
  }

  /* ---------- সিঙ্ক ইন্টারভাল (v2.3.1 — H1) ----------
     Settings-এ বসানো যায়: ১ / ২ / ৪ / ৬ / ১২ ঘণ্টা, ডিফল্ট ২।
     ইন্টারভাল নিজে খরচ টানে না — অ্যাপের কোনো Meta সংযোগ নেই;
     PC-র Muse প্রতি ইন্টারভালে MCP (অ্যাপ খোলা) বা Firestore
     (অ্যাপ বন্ধ) দিয়ে খরচ লেখে (PC-র Muse-র শিডিউল সিঙ্ক)। অ্যাপ খোলা থাকলে
     এই ইন্টারভালে শুধু লোকাল ডাটা থেকে ব্যালেন্স আবার হিসাব হয়,
     রিপোর্ট/সতর্কতা তাজা হয়, আর "শেষ চেক" সময় দেখায়। */
  var SYNC_INTERVAL_PRESETS = [1, 2, 4, 6, 12];
  var DEFAULT_SYNC_INTERVAL_HOURS = 2;
  function parseSyncIntervalHours(v) {
    var n = +v;
    if (SYNC_INTERVAL_PRESETS.indexOf(n) !== -1) return n;
    return DEFAULT_SYNC_INTERVAL_HOURS;
  }
  function syncIntervalHours(db) {
    return parseSyncIntervalHours(db && db.settings ? db.settings.syncIntervalHours : null);
  }
  function intervalMs(hours) {
    return parseSyncIntervalHours(hours) * 60 * 60 * 1000;
  }

  /* ---------- $৫ সতর্কতা: প্রথমবার নিচে নামলে, তারপর দিনে ১ বার ----------
     prevAlerted: { customerId: 'YYYY-MM-DD' } — কোন কাস্টমারকে শেষ
     কোন দিন সতর্ক করা হয়েছে (db.settings.lowBalanceAlerted-এ থাকে,
     লোকাল সেটিংসের মতোই সংরক্ষিত হয়; সিঙ্কে গেলে অন্য ডিভাইসও জানে)।
     নিয়ম: ব্যালেন্স সীমার নিচে (isLowBalance — Due নয়, Due-র নিজের
     সারি সকালের সারাংশে আছে) আর আজ এখনো সতর্ক করা হয়নি → নতুন সতর্কতা।
     একই দিনে একই কাস্টমারকে দ্বিতীয়বার নয় — চক্র যতবারই চলুক।
     ফেরত: { newlyLow: [সারি], alerted: আপডেট করা ম্যাপ } — pure, কোনো
     মিউটেশন নয়; ম্যাপ সংরক্ষণ app.js-এর কাজ। */
  function lowBalanceAlerts(db, core, prevAlerted, todayISO) {
    var today = String(todayISO || '').slice(0, 10);
    var prev = (prevAlerted && typeof prevAlerted === 'object') ? prevAlerted : {};
    var alerted = {};
    Object.keys(prev).forEach(function (k) { alerted[k] = prev[k]; });
    var newlyLow = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return { newlyLow: newlyLow, alerted: alerted };
    balanceRows(db, core).forEach(function (r) {
      if (!r.low) return;
      if (alerted[r.c.id] === today) return;
      alerted[r.c.id] = today;
      newlyLow.push(r);
    });
    return { newlyLow: newlyLow, alerted: alerted };
  }

  /* ---------- শেয়ার করার টেক্সট (বাংলা, ব্যবহারকারীর নিজের ব্যবহারের জন্য) ---------- */
  function usd2(n) {
    var v = +n || 0;
    return (v < 0 ? '-$' : '$') + Math.abs(v).toFixed(2);
  }
  function reportShareText(db, rows, dateLabel) {
    var lines = ['দৈনিক ব্যালেন্স রিপোর্ট — ' + (dateLabel || '')];
    rows.forEach(function (r) {
      var flag = r.due ? ' ⚠️ বকেয়া' : (r.low ? ' ⚠️ কম ব্যালেন্স' : '');
      lines.push('• ' + r.c.name + ': প্রাপ্ত ' + usd2(r.received) + ', ব্যবহৃত ' + usd2(r.used) + ', অবশিষ্ট ' + usd2(r.remaining) + flag);
    });
    var dueTotal = rows.reduce(function (a, r) { return a + (r.due ? -r.remaining : 0); }, 0);
    var lowN = rows.filter(function (r) { return r.low; }).length;
    lines.push('মোট বকেয়া: ' + usd2(dueTotal) + ' · কম ব্যালেন্স: ' + lowN + ' জন');
    return lines.join('\n');
  }
  function morningShareText(db, items, dateLabel) {
    var lines = ['সকালের সারাংশ — ' + (dateLabel || '')];
    if (!items.length) {
      lines.push('আজ কারো কাছে নজর দেওয়ার কিছু নেই।');
      return lines.join('\n');
    }
    var reason = { due: 'বকেয়া', low: 'কম ব্যালেন্স', pacing: 'দ্রুত শেষ হচ্ছে', stalled: 'খরচ হয়নি' };
    items.forEach(function (it) {
      var amt = it.kind === 'due' ? usd2(-it.s.remaining) : usd2(it.s.remaining);
      lines.push('• ' + it.c.name + ' — ' + reason[it.kind] + ' ' + amt);
    });
    var dues = items.filter(function (it) { return it.kind === 'due'; });
    if (dues.length) {
      var total = dues.reduce(function (a, it) { return a + (-it.s.remaining); }, 0);
      lines.push('আদায় করতে হবে: ' + dues.map(function (it) { return it.c.name + ' ' + usd2(-it.s.remaining); }).join(', ') + ' (মোট ' + usd2(total) + ')');
    }
    return lines.join('\n');
  }

  return {
    EPS, DEFAULT_REPORT_TIME, STALLED_DAYS, PACING_PCT,
    parseReportTime, reportTime, isLowBalance, isDue,
    datedSpendEvents, daysLeftFromEvents, daysLeftFor,
    balanceRows, waKindForRow,
    morningItems, waKindForItem, KIND_RANK,
    msUntilReportTime, reportShareText, morningShareText,
    SYNC_INTERVAL_PRESETS, DEFAULT_SYNC_INTERVAL_HOURS,
    parseSyncIntervalHours, syncIntervalHours, intervalMs,
    lowBalanceAlerts
  };
});
