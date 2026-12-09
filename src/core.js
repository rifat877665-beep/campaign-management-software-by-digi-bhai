/* Campaign Management Software by Digi Bhai – হিসাব-নিকাশের মূল লজিক (UI ও টেস্ট দুই জায়গায় ব্যবহৃত) — v2.1.0: হিসাবের গণিত v1.0.0 থেকে অপরিবর্তিত (verbatim)। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EPS = 0.005;
  const DEFAULT_TEMPLATES = {
    update: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইন আপডেট: মোট প্রাপ্ত ${received}, ব্যবহৃত ${used} এবং অবশিষ্ট ব্যালেন্স ${remaining} (স্ট্যাটাস: {status})। ধন্যবাদ।",
    due: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের অ্যাড ক্যাম্পেইনের ${due} বকেয়া (Due) রয়েছে। আপনার ডিউ খুব জরুরি পরিশোধ করার জন্য অনুরোধ করা গেল। ধন্যবাদ।",
    paused: "আসসালামু আলাইকুম {name}, বিশেষ কোনো কারণে আপনার '{page}' পেইজের ক্যাম্পেইনটি এখন বন্ধ আছে। দয়া করে {owner} এর সাথে যোগাযোগ করুন। ধন্যবাদ।",
    /* v2.1.5: নতুন ৩টি টেমপ্লেট — কম ব্যালেন্সের সতর্কতা, ক্যাম্পেইন সম্পন্ন, পেমেন্ট পাওয়া গেছে।
       শুধু টেক্সট; কোনো গণিত বদলানো হয়নি। {name} {page} {received} {used} {remaining} {due} {status} চলকগুলো আগের মতোই। */
    lowbalance: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইনের ব্যালেন্স কমে গেছে — অবশিষ্ট ${remaining}। ক্যাম্পেইন চালু রাখতে দয়া করে টপ-আপ করুন। ধন্যবাদ।",
    /* v2.4.6: complete + payment টেমপ্লেট তুলে দেওয়া হয়েছে — পাঠানোর
       কোনো পথ কখনো এগুলো বেছে নিত না (বাকি ৫টাই সব পাঠানোর পথ ঢাকে)। */
    /* v2.3.0 Phase 3 (W1): 7th template - campaign started.
       Text only; no maths changed. {date} {time} come from the
       messageFor map below (from the campaign record). */
    started: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইনটি চালু হয়েছে — {date} {time}। আশা করি আপনার ক্যাম্পেইনটি খুব ভালো রেজাল্ট করবে। শুভকামনা রইলো! ধন্যবাদ।"
  };


  /* v2.5.0 — ইনভয়েসের ডিফল্ট সেটিংস: invoiceText (Settings-এ
     বদলানো যায়), invoiceLogo ('' = অ্যাপের নিজের লোগো,
     'none' = লোগো ছাড়া, data:image/... = আপলোড করা লোগো)।
     ensure() পুরনো db-তেও এগুলো যোগ করে — আগের সেটিংস কিছু
     বদলায় না (lowBalanceUsd-এর ডিফল্ট আগের মতোই ৫)। */
  const DEFAULT_INVOICE_TEXT = 'ধন্যবাদ — আপনার পেমেন্টের জন্য কৃতজ্ঞ। উপরের তালিকায় আপনার সব লেনদেন ও বর্তমান ব্যালান্স দেওয়া আছে। কোনো প্রশ্ন থাকলে আমাদের সঙ্গে যোগাযোগ করুন।';
  function defaultDb() {
    return {
      version: 1,
      settings: {
        baseRate: 136.5, marginPct: 23, lowFundUsd: 50, lowBalanceUsd: 5,
        ownerName: 'এম হক মান্না', theme: 'light', templates: { ...DEFAULT_TEMPLATES },
        invoiceText: DEFAULT_INVOICE_TEXT, invoiceLogo: '',
        /* v2.5.8, item 42 — রসিদ কাস্টমাইজ: শিরোনাম ('' = মালিকের
           নাম/অ্যাপের নাম), অতিরিক্ত লেখা, স্বাক্ষর + সিল PNG
           ('' = নেই; data URL, 200 KB-এর নিচে)। */
        invoiceTitle: '', invoiceSubtitle: '', invoiceExtraText: '', invoiceSignature: '', invoiceSeal: ''
      },
      customers: [], tx: [], fund: [], dollarPurchases: []
      /* v2.5.5 — NO profit ledger any more: Additional Profit is
         DERIVED live from Completed orders (received − used), not a
         snapshot. The v2.5.3/v2.5.4 db.profit ledger is dropped
         (ensure() migrates + deletes it). */
    };
  }

  function ensure(db) {
    const d = defaultDb();
    db = db && typeof db === 'object' ? db : d;
    db.settings = Object.assign({}, d.settings, db.settings || {});
    db.settings.templates = Object.assign({}, DEFAULT_TEMPLATES, db.settings.templates || {});
    db.customers = Array.isArray(db.customers) ? db.customers : [];
    db.tx = Array.isArray(db.tx) ? db.tx : [];
    db.fund = Array.isArray(db.fund) ? db.fund : [];
    db.dollarPurchases = Array.isArray(db.dollarPurchases) ? db.dollarPurchases : [];
    /* v2.5.5 — migration from the Settled snapshot model: an old
       settled tx becomes a plain Completed order (its leftover is now
       Additional Profit, derived live from the order itself); the
       db.profit ledger is deleted. fund profitApplied is untouched
       (the fund credit still counts what was already applied).
       Idempotent — running it again changes nothing. */
    for (const t of db.tx) {
      if (t && t.settled) {
        t.status = 'Completed';
        delete t.settled; delete t.settledProfit; delete t.settledAt;
        /* v2.7.0 (D7) — পুরনো settled অর্ডার Completed হওয়ার সঙ্গে
           তার enabled অ্যালার্মও বন্ধ (reconcileAlarms আগেই এটা
           ঢাকত, এখন মাইগ্রেশনেই হয়)। ফ্ল্যাগ বদল মাত্র — হিসাবের
           লাইন একটিও ছোঁয়া হয়নি। */
        if (t.alarm && t.alarm.enabled) t.alarm.enabled = false;
      }
    }
    /* v2.6.0 (alarm) — পুরনো transaction-এ alarm ফিল্ড নেই =
       অ্যালার্ম নেই; ভুল/অসম্পূর্ণ alarm (fireAt ছাড়া) মুছে যায় —
       অ্যালার্ম কখনো ভুল সময়ে বাজবে না। হিসাব/টাকার কিছু বদলায় না। */
    for (const t of db.tx) {
      if (t && t.alarm !== undefined && t.alarm !== null) {
        const a = t.alarm;
        if (typeof a !== 'object' || !(+a.fireAt > 0)) delete t.alarm;
        else { a.enabled = a.enabled === true; a.note = typeof a.note === 'string' ? a.note.slice(0, 200) : ''; a.mode = a.mode === 'relative' ? 'relative' : 'date'; }
      }
    }
    /* v2.7.0 (carry forward) — পুরনো কাস্টমার/লেনদেনে carry-forward
       ফিল্ড নেই = held $0, carried $0 — কোনো এরর নয় (backward
       compatible)। ভুল এন্ট্রি (পরিমাণ ≤ 0, source ছাড়া) বাদ যায়;
       carriedOut/carriedIn সংখ্যায় বসে। হিসাবের সূত্র ছোঁয়া হয়নি। */
    for (const c of db.customers) {
      if (!c || typeof c !== 'object') continue;
      if (c.carriedForward === undefined || c.carriedForward === null) c.carriedForward = [];
      else if (!Array.isArray(c.carriedForward)) c.carriedForward = [];
      else c.carriedForward = c.carriedForward.filter(e => e && typeof e === 'object' && (+e.amount || 0) > 0 && typeof e.sourceTxId === 'string').map(e => ({
        amount: Math.round((+e.amount || 0) * 100) / 100,
        sourceTxId: e.sourceTxId, sourceName: typeof e.sourceName === 'string' ? e.sourceName : '',
        sourcePage: typeof e.sourcePage === 'string' ? e.sourcePage : '',
        date: typeof e.date === 'string' ? e.date.slice(0, 10) : ''
      }));
    }
    for (const t of db.tx) {
      if (!t || typeof t !== 'object') continue;
      if (t.carriedOut !== undefined && !(+t.carriedOut >= 0)) delete t.carriedOut;
      if (t.carriedIn !== undefined && !(+t.carriedIn >= 0)) delete t.carriedIn;
      if (t.carriedFrom !== undefined && !Array.isArray(t.carriedFrom)) delete t.carriedFrom;
    }
    if ('profit' in db) delete db.profit;
    db.version = 1;
    return db;
  }

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  function todayISO() {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function nextCustId(db) {
    let max = 0;
    for (const c of db.customers) {
      const m = /(\d+)$/.exec(c.code || '');
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return 'CUST-' + String(max + 1).padStart(3, '0');
  }

  function customerRate(settings) {
    const m = (+settings.marginPct || 0) / 100;
    return m < 1 ? settings.baseRate / (1 - m) : settings.baseRate;
  }

  /* বাংলাদেশি নাম্বার → WhatsApp (wa.me) ফরম্যাট */
  function waNumber(phone) {
    const d = String(phone == null ? '' : phone).replace(/[^0-9]/g, '');
    if (!d) return '';
    if (d.startsWith('880')) return d;
    if (d.startsWith('0')) return '88' + d;
    if (d.startsWith('1')) return '880' + d;
    return d;
  }

  /* একটি লেনদেনের হিসাব। marginPct ও rate লেনদেনের সময়ের মান ধরে রাখা হয়।
     v2.5.5 (live Additional Profit — Settled স্টেট/স্ন্যাপশট তুলে দেওয়া
     হয়েছে): Completed অর্ডারের বাকি টাকা (প্রাপ্ত − ব্যবহৃত) নিজে
     থেকেই Additional Profit — derived, কোনো লেজারে জমা নয়। তাই
     Completed অর্ডারে DISPLAY-তে Used = পুরো প্রাপ্ত ডলার (usedShown),
     100%, বাকি $0 — পুরো টাকার হিসাব হয়েছে (Meta খরচ + লাভ)। খরচ
     প্রাপ্ত ছাড়িয়ে গেলে Due (লাভ $0)। Running/Pending-এ আগের মতোই
     সাধারণ হিসাব। আসল Meta খরচ `used`-এই থাকে — শুধু দেখানোর
     সংখ্যাটা (usedShown) আলাদা; ফান্ড/মোট হিসাব `used` দিয়েই হয়। */
  function calcTx(tx, settings) {
    const paid = +tx.paid || 0;
    /* v2.5.7 (items 3+4) — লেনদেনের নিজের marginPct/rate না থাকলে
       (পুরনো/খালি/ইমপোর্ট করা লেনদেন) Settings-এর ডিফল্ট ব্যবহার হয়:
       marginPct না থাকলে/0 হলে ডিফল্ট মার্জিন (২৩%), rate না থাকলে
       ডিফল্ট ডলার রেট। লেনদেনে নিজের মান থাকলে সেটাই থাকে — পুরনো
       সঠিক রেকর্ড কখনো বদলায় না। settings না দিলে আগের মতোই 0। */
    const marginPct = (+tx.marginPct || 0) || (settings ? (+settings.marginPct || 0) : 0);
    const pct = marginPct / 100;
    const marginCost = paid * pct;
    const net = paid - marginCost;
    const rate = (+tx.rate || 0) || (settings ? (+settings.baseRate || 0) : 0);
    /* v2.7.0 (carry forward) — carriedIn = আগের ক্যাম্পেইন থেকে আনা
       ডলার (কোনো মার্জিন/রেট নয় — প্রথম পাওয়ার সময়ই কাটা হয়েছে);
       dollars-এ যোগ হয়, paid/rate-এর হিসাব (marginCost/net)
       ছোঁয়া হয় না। v2.7.1 থেকে নতুন carry-ক্যাম্পেইনে আর
       carriedIn বসে না — তার paid/rate/margin-ই ডলার দেয়
       (carriedFrom শুধু উৎসের প্রমাণ); এই লাইনটি শুধু v2.7.0-এর
       পুরনো লেনদেনের backward compat-এর জন্য। */
    const carriedIn = +tx.carriedIn || 0;
    const dollars = (rate > 0 ? net / rate : 0) + carriedIn;
    const used = +tx.used || 0;
    const complete = tx.status === 'Completed';
    /* v2.7.1 (carry forward CORRECTION, user 10 Dec 2026) — ৫ম
       স্ট্যাটাস 'Carry Forward' হলো HOLDING/অন্তর্বর্তী স্ট্যাটাস:
       বাকি টাকা কাস্টমারের নামে HOLD থাকে, কিন্তু ক্যাম্পেইনের
       সংখ্যা একদম আগের মতোই থাকে — Received/Used/Remaining/Paid
       কিছুই বদলায় না (Remaining = আসল বাকি, profit $0)। ফান্ড
       তখনো কোথাও যায় না — নতুন ক্যাম্পেইন বানিয়ে carry forward
       নিলে তবেই transfer হয় (finalizeCarriedSources): পুরনো
       ক্যাম্পেইন Completed হয় Received = Used (100%), Paid =
       ব্যবহৃত ডলারের টাকা; নতুন ক্যাম্পেইন বাকি ডলার + তার টাকা
       নিয়ে শুরু করে। carriedOut আর ব্যবহার হয় না (v2.7.0-এর
       আংশিক carry + Remaining $0 মডেলটি ভুল ছিল)। */
    const isCarryFwd = tx.status === 'Carry Forward';
    const carriedOut = 0;
    const leftover = dollars - used;
    const isDue = leftover < -EPS;
    const additionalProfit = (complete && !isDue) ? Math.max(0, leftover) : 0;
    const remaining = (complete && !isDue) ? 0 : leftover;
    const usedShown = (complete && !isDue) ? dollars : used;
    let status;
    if (isDue) status = 'Due';
    else if (!tx.status || tx.status === 'Running') status = 'Active';
    else status = tx.status;
    const perDollarCommission = dollars > 0 ? marginCost / dollars : 0;
    return { paid, marginPct, marginCost, net, rate, dollars, used, usedShown, remaining, status, perDollarCommission, complete, additionalProfit, carriedIn, carriedOut, isCarryFwd };
  }

  /* v2.3.0 Phase 1 (Q2): ডলার কেনার লগের ভারিত গড় রেট —
     sum(usd × rate) / sum(usd)। লগ খালি হলে হাতে বসানো baseRate।
     শুধু avgRate-এর INPUT-এর উৎস বদলেছে; কোনো সূত্র বদলানো হয়নি। */
  function purchaseAvgRate(db) {
    const ps = (db && Array.isArray(db.dollarPurchases)) ? db.dollarPurchases : [];
    let usd = 0, cost = 0;
    for (const p of ps) { const u = +p.usd || 0; usd += u; cost += u * (+p.rate || 0); }
    return usd > 0 ? cost / usd : (+((db && db.settings) || {}).baseRate || 0);
  }

  function fundSummary(db) {
    const loaded = db.fund.reduce((s, f) => s + (+f.usd || 0), 0);
    const cost = db.fund.reduce((s, f) => s + (+f.usd || 0) * (+f.rate || 0), 0);
    const used = db.tx.reduce((s, t) => s + (+t.used || 0), 0);
    const remaining = loaded - used;
    const avgRate = purchaseAvgRate(db);
    const low = remaining < db.settings.lowFundUsd;
    return { loaded, cost, used, remaining, avgRate, low };
  }

  function customerSummary(db, c) {
    const txs = db.tx.filter(t => t.customerId === c.id);
    let paid = 0, received = 0, used = 0, usedShown = 0, margin = 0, running = 0, pending = 0, remaining = 0;
    for (const t of txs) {
      const k = calcTx(t, db.settings);
      paid += k.paid; received += k.dollars; used += k.used; usedShown += k.usedShown; margin += k.marginCost;
      /* v2.5.5: remaining সরাসরি k.remaining-এর যোগফল — Completed
         লেনদেনের remaining calcTx-এই 0 (বাকি টাকা Additional Profit-এ
         গেছে), তাই সেটা আর বাকি হিসেবে গোনা হয় না। অমীমাংসিত
         লেনদেনের জন্য k.remaining = dollars − used, আগের মতোই। */
      remaining += k.remaining;
      if (t.status === 'Running') running++;
      if (t.status === 'Pending') pending++;
    }
    let status;
    if (!txs.length) status = 'New';
    else if (remaining < -EPS) status = 'Due'; /* v2.4.6: 'Running with Due' নয় — লেনদেনের মতোই 'Due' (একই অবস্থা, একই ভাষা) */
    /* v2.5.5 — 'Settled' কাস্টমার স্ট্যাটাস আর নেই (Settled মডেল
       তুলে দেওয়া হয়েছে): সব অর্ডার Completed আর বাকি $0 হলে
       কাস্টমার 'Completed'। শুধু বাকি $0 হলেই নয় — অর্ডারগুলো
       আসলেই Completed হতে হবে (Running অর্ডার পুরো খরচ হয়ে
       গেলেও Completed নয়)। */
    /* v2.7.0 — 'Carry Forward' অর্ডারও DONE: সব অর্ডার Completed
       বা Carry Forward হলে কাস্টমারও done-গ্রুপে — সব Carry
       Forward হলে স্ট্যাটাস 'Carry Forward', মিশ্র হলে 'Completed'। */
    else if (txs.every(t => t.status === 'Completed' || t.status === 'Carry Forward')) status = txs.every(t => t.status === 'Carry Forward') ? 'Carry Forward' : 'Completed';
    else if (running) status = 'Active';
    else if (pending) status = 'Pending';
    else status = 'Active';
    const rate = customerRate(db.settings);
    /* v2.5.6 — `used` আসল Meta খরচই থাকে (ফান্ড/হিসাব/রসিদের জন্য);
       `usedShown` দেখানোর সংখ্যা: Completed অর্ডারে পুরো প্রাপ্ত
       ডলার, Running/Pending-এ আসল খরচ — সব ভিউ একই সংখ্যা দেখায়। */
    return { count: txs.length, paid, received, used, usedShown, remaining, margin, status, dueBdt: remaining < -EPS ? -remaining * rate : 0 };
  }

  /* v2.5.7 (item 5) — কাস্টমার লিস্টের (শুধু লিস্টের) সারাংশ:
     শুধু চলমান (Running/Pending/Due) অর্ডারের টাকা গোনা হয়;
     Completed অর্ডার 0 ধরা হয় — পুরো Completed কাস্টমার তাই
     Paid/Received/Used/Remaining সব 0 দেখায়, স্ট্যাটাস 'Completed'।
     স্ট্যাটাস + লেনদেনের সংখ্যা পুরো সারাংশ থেকেই থাকে (ইতিহাস
     লুকানো হয় না — History/প্রোফাইলে সবই আছে)। Dashboard KPI,
     Reports, WhatsApp, রসিদ/ইনভয়েস — সব আগের মতোই পুরো
     customerSummary ব্যবহার করে (ব্যবসার মোট হিসাব)। */
  function customerActiveSummary(db, c) {
    const full = customerSummary(db, c);
    let paid = 0, received = 0, used = 0, usedShown = 0, margin = 0, remaining = 0;
    /* v2.7.0 — Carry Forward অর্ডারও Completed-এর মতোই list-এ 0:
       held/বাইরে যাওয়া ডলার চলমান হিসাব নয়। */
    for (const t of db.tx.filter(t => t.customerId === c.id && t.status !== 'Completed' && t.status !== 'Carry Forward')) {
      const k = calcTx(t, db.settings);
      paid += k.paid; received += k.dollars; used += k.used; usedShown += k.usedShown; margin += k.marginCost;
      remaining += k.remaining;
    }
    const rate = customerRate(db.settings);
    return { ...full, paid, received, used, usedShown, margin, remaining, dueBdt: remaining < -EPS ? -remaining * rate : 0 };
  }

  /* v2.5.7 (items 19+20) — লেনদেন সাজানোর ক্রম: Due (টাকা বাকি/
     ওভারস্পেন্ড — সবচেয়ে জরুরি) → Pending → Running/Active →
     Completed (সবার নিচে)। স্ট্যাটাস calcTx-এর derived স্ট্যাটাস
     (Due ওভারস্পেন্ড থেকেও আসে) — সংরক্ষিত status নয়। একই
     স্ট্যাটাসে নতুন তারিখ আগে। */
  function txStatusRank(tx) {
    const s = calcTx(tx).status;
    if (s === 'Due') return 0;
    if (s === 'Pending') return 1;
    if (s === 'Active' || s === 'Running') return 2;
    return 3; /* Completed + Carry Forward (done — সবার নিচে) */
  }
  function sortTxByStatus(rows) {
    return [...(rows || [])].sort((a, b) => {
      const r = txStatusRank(a) - txStatusRank(b);
      if (r) return r;
      return String(b.date || '').localeCompare(String(a.date || ''));
    });
  }

  /* v2.5.8, item 29/37 — কাস্টমার লিস্ট সাজানো: Due → Pending →
     Active (Active + নতুন ক্যাম্পেইনহীন) → Completed সবসময় নিচে।
     একই গ্রুপে Customer ID (সিরিয়াল) অনুযায়ী। v2.5.7 পর্যন্ত
     custRows()-এ কোনো status sort ছিল না (insertion order) — তাই
     Completed কাস্টমার উপরে/মাঝে থেকে যেত। নতুন ক্যাম্পেইন শুরু
     হলে কাস্টমার Active গ্রুপে নিজের Customer-ID জায়গায় ফিরে আসে। */
  function custStatusRank(status) {
    if (status === 'Due') return 0;
    if (status === 'Pending') return 1;
    if (status === 'Active' || status === 'New') return 2;
    return 3; /* Completed + Carry Forward (done — সবার নিচে) */
  }
  function sortCustRows(rows) {
    return [...(rows || [])].sort((a, b) => {
      const r = custStatusRank(a.s.status) - custStatusRank(b.s.status);
      if (r) return r;
      const code = String(a.c.code || '').localeCompare(String(b.c.code || ''), 'en', { numeric: true });
      if (code) return code;
      return String(a.c.name || '').localeCompare(String(b.c.name || ''));
    });
  }
  /* ---------- v2.7.1 — Carry Forward (CORRECTED model, pure লজিক) ----------
     Held credit কাস্টমার রেকর্ডেই থাকে: c.carriedForward = [{amount,
     sourceTxId, sourceName, sourcePage, date}] — Firestore-এ পুরো
     কাস্টমার রেকর্ড সিঙ্ক হয় আর .itcb-তেও পুরো db যায়, তাই held
     credit দুই জায়গাতেই এমনিই যায় (আলাদা সিঙ্ক কোড লাগে না)।
     - applyCarryForward: Running/Pending/Due ক্যাম্পেইনের FULL
       leftover HOLD করে — স্ট্যাটাস 'Carry Forward'; ক্যাম্পেইনের
       সংখ্যা (Received/Used/Remaining/Paid) একদম আগের মতোই থাকে,
       Additional Profit $0, ফান্ড কোথাও যায় না। আংশিক carry নেই।
     - carryForwardSplit: নতুন ক্যাম্পেইনের জন্য FULL held ব্যালেন্সের
       ভাগ — প্রতিটি উৎসের নিজের rate/margin দিয়ে তার BDT হিসাব,
       নতুন ক্যাম্পেইনের paid/rate/marginPct (ভারিত গড়)। read-only
       (কিছু বদলায় না) — preview আর save দুটোতেই একই হিসাব।
     - finalizeCarriedSources: নতুন ক্যাম্পেইন held ডলার নিলে
       পুরনো ক্যাম্পেইনগুলো AUTOMATICALLY Completed হয় — Received =
       Used (100%), Paid = ব্যবহৃত ডলারের টাকা (BDT = dollars ×
       rate / (1 − margin))। মূল ৳ ভাগ হয়: পুরনো (ব্যবহৃত অংশ) +
       নতুন (বাকি অংশ) ≈ মূল টাকা (rounding-এর মধ্যে)।
     - bdtForDollars: ডলারের টাকা-মূল্য — লেনদেনের নিজের
       rate/margin দিয়ে; না থাকলে (carriedIn-দিয়ে তৈরি পুরনো
       লেনদেন) তার carriedFrom উৎসগুলোর rate/margin দিয়ে, শেষে
       Settings ডিফল্ট।
     - consumeHeldEntry: নতুন ক্যাম্পেইনে held ডলার আনা — বেছে
       নেওয়া উৎসের FULL এন্ট্রি (sourceTxId দিয়ে); sources-এ
       উৎসের পরিমাণ + পুরনো ক্যাম্পেইন থাকে, যাতে নতুন ক্যাম্পেইনে
       "Includes $X carried forward from ..." লেখা যায়। অন্য
       held এন্ট্রিগুলো ছোঁয়া হয় না।
     - voidCarryForward: স্ট্যাটাস 'Carry Forward' থেকে ফেরানো/মোছা
       হলে এখনো-held এন্ট্রি ফেরত — Completed-এর flip-back-এর মতোই
       হিসাব আগের অবস্থায় ফেরে (ইতিমধ্যে খরচ হওয়া held ডলার
       ফেরে না — সেটা নতুন ক্যাম্পেইনেরই টাকা)।
     carried ডলার কখনো Additional Profit নয়, কোনো নতুন মার্জিন/
     রেট কাটা হয় না, ফান্ড ছোঁয়া হয় না (fundSummary শুধু
     tx.used গোনে) — profitSummary/profitCreditSummary শুধু
     calcTx.additionalProfit থেকেই আসে, তাই carried অংশ এমনিই
     বাইরে থাকে। */
  function heldEntries(customer) {
    if (!customer || !Array.isArray(customer.carriedForward)) return [];
    return customer.carriedForward.filter(e => e && (+e.amount || 0) > 0);
  }
  function heldCredit(customer) {
    let total = 0;
    for (const e of heldEntries(customer)) total += +e.amount || 0;
    return Math.round(total * 100) / 100;
  }
  function carryForwardLeftover(tx, settings) {
    const k = calcTx(tx, settings);
    return Math.max(0, Math.round(k.remaining * 100) / 100);
  }
  /* ডলারের টাকা-মূল্য: BDT = dollars × rate / (1 − margin) — dollars
     হিসাবের (paid × (1 − margin) / rate) উল্টো। লেনদেনের নিজের
     rate/margin না থাকলে (carriedIn-দিয়ে তৈরি পুরনো লেনদেন) তার
     carriedFrom উৎসগুলোর ভারিত গড় দিয়ে, শেষে Settings ডিফল্ট। */
  function bdtForDollars(db, tx, dollars) {
    const d = Math.round((+dollars || 0) * 100) / 100;
    if (!(d > 0)) return 0;
    const settings = (db && db.settings) || null;
    const rateOf = (t) => {
      let r = +((t && t.rate) || 0);
      if (!(r > 0)) r = settings ? (+settings.baseRate || 0) : 0;
      let m = +((t && t.marginPct) || 0);
      if (!(m > 0)) m = settings ? (+settings.marginPct || 0) : 0;
      return { rate: r, marginPct: m };
    };
    const own = rateOf(tx);
    if (own.rate > 0 && own.marginPct < 100) return Math.round(d * own.rate / (1 - own.marginPct / 100));
    /* carriedIn-দিয়ে তৈরি লেনদেন: উৎসগুলোর ভারিত গড় BDT/ডলার। */
    if (tx && Array.isArray(tx.carriedFrom)) {
      let totD = 0, totBdt = 0;
      for (const s of tx.carriedFrom) {
        const amt = +((s && s.amount) || 0);
        if (!(amt > 0)) continue;
        const stx = (db && Array.isArray(db.tx)) ? db.tx.find(x => x.id === s.sourceTxId) : null;
        const sr = rateOf(stx);
        if (sr.rate > 0 && sr.marginPct < 100) { totD += amt; totBdt += amt * sr.rate / (1 - sr.marginPct / 100); }
      }
      if (totD > 0) return Math.round(d * (totBdt / totD));
    }
    return 0;
  }
  function applyCarryForward(db, tx) {
    if (!db || !tx) return { ok: false, error: 'no-tx' };
    if (tx.status === 'Completed') return { ok: false, error: 'bad-status' };
    const c = (db.customers || []).find(x => x.id === tx.customerId);
    if (!c) return { ok: false, error: 'no-customer' };
    if (heldEntries(c).some(e => e.sourceTxId === tx.id)) return { ok: false, error: 'already-held' };
    const k = calcTx(tx, db.settings);
    const leftover = Math.round(Math.max(0, k.dollars - k.used) * 100) / 100;
    if (!(leftover > 0)) return { ok: false, error: 'no-leftover' };
    if (!Array.isArray(c.carriedForward)) c.carriedForward = [];
    const entry = {
      amount: leftover, sourceTxId: tx.id,
      sourceName: c.name || '', sourcePage: tx.page || c.page || '',
      date: todayISO()
    };
    c.carriedForward.push(entry);
    tx.status = 'Carry Forward';
    delete tx.carriedOut;
    return { ok: true, carried: leftover, remainderProfit: 0, entry };
  }
  /* নতুন ক্যাম্পেইনের জন্য held ব্যালেন্সের ভাগ (read-only) —
     প্রতিটি উৎসের নিজের rate/margin দিয়ে তার BDT, নতুন ক্যাম্পেইনের
     paid/rate/marginPct (ডলার-ভারিত গড়)। sourceTxId দিলে শুধু ওই
     উৎসের এন্ট্রিটাই নেওয়া হয় (একাধিক held credit থাকলে যেটা
     বেছে নেওয়া হয়েছে); না দিলে সব এন্ট্রি (একটাই থাকলে সেটাই)।
     v2.7.1 REFINEMENT (user 10 Dec 2026 ~04:28): নতুন ক্যাম্পেইন
     regular fund-এ বানালে held credit ছোঁয়া হয় না — শুধু
     deposit type 'Carry forward' বেছে নিলেই এই ভাগ ব্যবহার হয়,
     আর তখন শুধু বেছে নেওয়া উৎসটারই finalization হয়। */
  function carryForwardSplit(db, customer, sourceTxId) {
    if (!db || !customer) return { ok: false, error: 'no-customer' };
    let entries = heldEntries(customer);
    if (sourceTxId) entries = entries.filter(e => e.sourceTxId === sourceTxId);
    const dollars = Math.round(entries.reduce((s, e) => s + (+e.amount || 0), 0) * 100) / 100;
    if (!(dollars > 0)) return { ok: false, error: 'no-held' };
    let paid = 0, rateW = 0, marginW = 0;
    const sources = [];
    for (const e of entries) {
      const amt = Math.round((+e.amount || 0) * 100) / 100;
      if (!(amt > 0)) continue;
      const stx = (db.tx || []).find(x => x.id === e.sourceTxId);
      paid += bdtForDollars(db, stx || { rate: 0, marginPct: 0 }, amt);
      const r = +((stx && stx.rate) || 0) || +(((db.settings || {}).baseRate) || 0);
      const m = +((stx && stx.marginPct) || 0) || +(((db.settings || {}).marginPct) || 0);
      rateW += amt * r; marginW += amt * m;
      sources.push({ amount: amt, sourceTxId: e.sourceTxId, sourceName: e.sourceName || '', sourcePage: e.sourcePage || '', date: e.date || '' });
    }
    return {
      ok: true, dollars, paid: Math.round(paid),
      rate: dollars > 0 ? Math.round((rateW / dollars) * 100) / 100 : 0,
      marginPct: dollars > 0 ? Math.round((marginW / dollars) * 100) / 100 : 0,
      sources
    };
  }
  /* held ডলার নতুন ক্যাম্পেইনে গেলে উৎস ক্যাম্পেইনগুলো AUTOMATICALLY
     Completed হয় — Received = Used (100%), Paid = ব্যবহৃত ডলারের
     টাকা। sources = consumeHeldEntry-এর ফেরত (বেছে নেওয়া উৎসটি পুরোপুরি
     খরচ হয়েছে ধরে)। */
  function finalizeCarriedSources(db, sources) {
    const finalized = [];
    if (!db || !Array.isArray(sources)) return finalized;
    for (const s of sources) {
      const tx = (db.tx || []).find(x => x.id === (s && s.sourceTxId));
      if (!tx || tx.status !== 'Carry Forward') continue;
      const used = Math.round((+tx.used || 0) * 100) / 100;
      const paid = bdtForDollars(db, tx, used);
      tx.status = 'Completed';
      tx.paid = paid;
      delete tx.carriedOut;
      finalized.push(tx);
    }
    return finalized;
  }
  function voidCarryForward(db, tx) {
    /* v2.7.1 — the still-held dollars sourced from this campaign
       are returned to it (their entries are removed from the
       customer). Works whether the caller already flipped the
       status away or not — the txForm/bridge/delete paths call it
       in both orders. A tx that never carried anything voids $0.
       (v2.7.0-এর আংশিক-খরচের ক্ষেত্রে শুধু বাকিটা ফিরত — নতুন
       মডেলে নতুন ক্যাম্পেইন সবসময় FULL held নেয়, তাই held
       এন্ট্রি হয় পুরোটাই আছে, নয়তো নেই।) */
    if (!db || !tx) return 0;
    const c = (db.customers || []).find(x => x.id === tx.customerId);
    let removed = 0;
    if (c && Array.isArray(c.carriedForward)) {
      const keep = [];
      for (const e of c.carriedForward) {
        if (e && e.sourceTxId === tx.id) removed += +e.amount || 0;
        else keep.push(e);
      }
      c.carriedForward = keep;
    }
    delete tx.carriedOut;
    return Math.round(removed * 100) / 100;
  }
  /* v2.7.1 REFINEMENT — held credit is consumed by SOURCE, not by
     amount: the new campaign picks WHICH held credit to use (its
     source campaign + amount); consuming one finalizes ONLY its
     source campaign. The full entry is always taken (no partial
     apply) — the other held credits stay untouched. */
  function consumeHeldEntry(db, customer, sourceTxId) {
    if (!db || !customer) return { ok: false, error: 'no-customer' };
    if (!Array.isArray(customer.carriedForward)) customer.carriedForward = [];
    const idx = customer.carriedForward.findIndex(e => e && e.sourceTxId === sourceTxId && (+e.amount || 0) > 0);
    if (idx < 0) return { ok: false, error: 'no-held' };
    const e = customer.carriedForward[idx];
    const sources = [{ amount: Math.round((+e.amount || 0) * 100) / 100, sourceTxId: e.sourceTxId, sourceName: e.sourceName || '', sourcePage: e.sourcePage || '', date: e.date || '' }];
    customer.carriedForward.splice(idx, 1);
    return { ok: true, applied: sources[0].amount, sources, remainingHeld: heldCredit(customer) };
  }
  /* v2.5.5 — Additional Profit, LIVE derived (কোনো স্ন্যাপশট লেজার
     নয়): প্রতিটি Completed (Due নয়) অর্ডারের বাকি টাকা (প্রাপ্ত −
     ব্যবহৃত) অতিরিক্ত লাভ। স্ট্যাটাস আবার Running/Pending করলে
     লাভটাও আপনা-আপনি ফিরে যায় — হিসাব স্ট্যাটাসের সঙ্গেই চলে।
     এন্ট্রির আকার পুরনো লেজারের মতোই {customerId, txId, amount,
     date} — ড্যাশবোর্ডের তালিকা + ব্রিজ state-এ কিছু বদলাতে হয় না। */
  function profitSummary(db) {
    const txs = (db && Array.isArray(db.tx)) ? db.tx : [];
    const entries = [];
    let total = 0;
    for (const t of txs) {
      const k = calcTx(t, db.settings);
      if (k.additionalProfit > EPS) {
        total += k.additionalProfit;
        entries.push({ id: t.id, customerId: t.customerId, txId: t.id, amount: r2(k.additionalProfit), date: String(t.date || '').slice(0, 10) });
      }
    }
    return { total: r2(total), count: entries.length, entries };
  }

  const r2 = n => Math.round((+n || 0) * 100) / 100;

  /* v2.5.4 — Additional Profit ক্রেডিট (ফান্ড লোডের বিপরীতে):
     সমন্বিত লাভের ডলার আগেই ফান্ডে কেনা হয়ে আছে (বণ্টন করা, Meta-তে
     খরচ হয়নি) — তাই পরের ফান্ড লোডে সেই ডলার আবার কেনা হয় না।
     outstanding = মোট সমন্বিত লাভ − ফান্ড এন্ট্রিতে ইতিমধ্যে বসানো
     (profitApplied) লাভ। ফান্ড এন্ট্রির profitApplied পুরো সারি
     হিসেবে সিঙ্ক হয়, তাই সিঙ্ক-স্তরে কিছু বদলাতে হয় না। */
  function profitCreditSummary(db) {
    const total = r2(profitSummary(db).total);
    let applied = 0;
    for (const f of ((db && Array.isArray(db.fund)) ? db.fund : [])) applied += +f.profitApplied || 0;
    applied = r2(applied);
    return { total, applied, outstanding: Math.max(0, r2(total - applied)) };
  }

  /* ফান্ড লোডের পরামর্শ: কেনা ডলার − বকেয়া ক্রেডিট (কখনো ০-এর
     নিচে নয়)। ক্রেডিট $0 হলে পরামর্শ কেনা অঙ্কেরই সমান। */
  function profitLoadSuggestion(db, bought) {
    const credit = profitCreditSummary(db).outstanding;
    const b = Math.max(0, +bought || 0);
    return { bought: r2(b), credit, suggestedAdd: Math.max(0, r2(b - credit)) };
  }

  /* আসলে কত লাভ বসানো হলো: কেনা − ফান্ডে যোগ করা, বকেয়া ক্রেডিটে
     সীমাবদ্ধ, কখনো ঋণাত্মক নয় (দ্বিতীয়বার একই ক্রেডিট বাদ যায় না)। */
  function profitAppliedAmount(db, bought, added) {
    const credit = profitCreditSummary(db).outstanding;
    return Math.max(0, Math.min(credit, r2(Math.max(0, (+bought || 0) - (+added || 0)))));
  }

  /* v2.5.4 — ভিউয়ের ফিঙ্গারপ্রিন্ট: রেন্ডার করা ভিউগুলোকে প্রভাবিত
     করে এমন অংশের সস্তা JSON স্ন্যাপশট। ইন্টারভাল চেক / বাইরের বদল
     এটা দিয়ে বোঝে ডাটা আসলেই বদলেছে কি না — না বদলালে রি-রেন্ডার
     বাদ যায় (স্ক্রল ঝাঁকুনি থাকে না)। syncMeta / alert-অবস্থা /
     bridgeExecutedIds ইচ্ছা করেই বাইরে — সেগুলো ভিউ বদলায় না। */
  function dbFingerprint(db) {
    if (!db || typeof db !== 'object') return '';
    const s = (db.settings || {});
    const viewSettings = {
      baseRate: s.baseRate, marginPct: s.marginPct,
      lowFundUsd: s.lowFundUsd, lowBalanceUsd: s.lowBalanceUsd,
      language: s.language, theme: s.theme
    };
    return JSON.stringify({
      customers: db.customers || [], tx: db.tx || [], fund: db.fund || [],
      dollarPurchases: db.dollarPurchases || [],
      settings: viewSettings
    });
  }

  function profitOf(db, txs) {
    const f = fundSummary(db);
    let paid = 0, margin = 0, dollars = 0, used = 0, usedShown = 0;
    for (const t of txs) {
      const k = calcTx(t, db.settings);
      paid += k.paid; margin += k.marginCost; dollars += k.dollars; used += k.used; usedShown += k.usedShown;
    }
    const estCost = dollars * f.avgRate;
    /* v2.5.6 — `usedShown`: দেখানোর মোট Used (Completed = পুরো প্রাপ্ত
       ডলার)। `used` আসল Meta খরচই থাকে — ফান্ড/হিসাব বদলায় না। */
    return { paid, margin, dollars, used, usedShown, estCost, estProfit: paid - estCost, avgRate: f.avgRate };
  }

  /* v2.3.0 Phase 3 (W1): {date} {time} — ক্যাম্পেইনের রেকর্ড থেকে।
     tx দিলে সেটাই ক্যাম্পেইন, না দিলে কাস্টমারের সর্বশেষ লেনদেন।
     date: tx.date → dd/mm/yyyy (অ্যাপের নিয়ম); লেনদেন না থাকলে আজ।
     time: tx.createdAt || tx.updatedAt থেকে স্থানীয় HH:MM; না থাকলে
     মেসেজ বানানোর সময়। শুধু টেক্সটের ম্যাপ — কোনো গণিত ছোঁয়া হয়নি। */
  function campaignDateTime(db, c, tx) {
    var rec = tx || null;
    if (!rec) {
      var txs = ((db && db.tx) || []).filter(function (x) { return x.customerId === c.id; });
      txs.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')); });
      rec = txs[0] || null;
    }
    var dateISO = (rec && rec.date) ? String(rec.date).slice(0, 10) : todayISO();
    var date = /^\d{4}-\d{2}-\d{2}$/.test(dateISO) ? dateISO.split('-').reverse().join('/') : dateISO;
    var stamp = (rec && (rec.createdAt || rec.updatedAt)) || '';
    var d = stamp ? new Date(stamp) : new Date();
    var time = isNaN(d.getTime()) ? '' : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (!time) { var now = new Date(); time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'); }
    return { date: date, time: time };
  }

  function messageFor(db, c, kind, tx) {
    const s = customerSummary(db, c);
    const f2 = n => (+n || 0).toFixed(2);
    const type = kind || (s.status === 'Pending' ? 'paused' : s.remaining < -EPS ? 'due' : 'update');
    const tpl = db.settings.templates[type] || DEFAULT_TEMPLATES[type];
    const dt = campaignDateTime(db, c, tx);
    const map = {
      name: c.name, page: c.page || '', owner: db.settings.ownerName || '',
      /* v2.5.6 — গ্রাহককে পাঠানো মেসেজেও দেখানোর Used (usedShown):
         Completed অর্ডারে পুরো প্রাপ্ত ডলার, অবশিষ্ট $0 — সব ভিউয়ের
         সঙ্গে মেলে (ব্যবহৃত + অবশিষ্ট = প্রাপ্ত)। */
      received: f2(s.received), used: f2(s.usedShown), remaining: f2(s.remaining),
      due: f2(Math.abs(Math.min(0, s.remaining))), status: s.status,
      date: dt.date, time: dt.time
    };
    return tpl.replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
  }

  function waLink(db, c, kind, tx) {
    const num = waNumber(c.phone);
    if (!num) return '';
    return 'https://wa.me/' + num + '?text=' + encodeURIComponent(messageFor(db, c, kind, tx));
  }

  return {
    EPS, DEFAULT_TEMPLATES, DEFAULT_INVOICE_TEXT, defaultDb, ensure, uid, todayISO, nextCustId, customerRate, waNumber,
    calcTx, fundSummary, purchaseAvgRate, customerSummary, customerActiveSummary, txStatusRank, sortTxByStatus, custStatusRank, sortCustRows, profitOf, profitSummary, profitCreditSummary,
    profitLoadSuggestion, profitAppliedAmount, dbFingerprint, messageFor, waLink, campaignDateTime,
    heldEntries, heldCredit, carryForwardLeftover, applyCarryForward, voidCarryForward, consumeHeldEntry,
    bdtForDollars, carryForwardSplit, finalizeCarriedSources,
  };
});
