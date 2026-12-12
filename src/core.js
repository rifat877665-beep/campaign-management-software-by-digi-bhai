/* Campaign Management Software by Digi Bhai – হিসাব-নিকাশের মূল লজিক (UI ও টেস্ট দুই জায়গায় ব্যবহৃত) — v2.1.0: হিসাবের গণিত v1.0.0 থেকে অপরিবর্তিত (verbatim)। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EPS = 0.005;
  const DEFAULT_TEMPLATES = {
    welcome: "আসসালামু আলাইকুম, মোকাম্মেল হক মান্নুর পক্ষ থেকে আপনাকে স্বাগতম।",
    update: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইন আপডেট: মোট প্রাপ্ত ${received}, ব্যবহৃত ${used} এবং অবশিষ্ট ব্যালেন্স ${remaining} (স্ট্যাটাস: {status})। ধন্যবাদ।",
    due: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের অ্যাড ক্যাম্পেইনের ${due} বকেয়া (Due) রয়েছে। আপনার ডিউ খুব জরুরি পরিশোধ করার জন্য অনুরোধ করা গেল। ধন্যবাদ।",
    paused: "আসসালামু আলাইকুম {name}, বিশেষ কোনো কারণে আপনার '{page}' পেইজের ক্যাম্পেইনটি এখন বন্ধ আছে। দয়া করে {owner} এর সাথে যোগাযোগ করুন। ধন্যবাদ।",
    /* v2.8.6 (R): Pending is NOT paused/closed — its own wording. */
    pending: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইনটি এখন Pending অবস্থায় আছে — চালু হলেই আমরা জানিয়ে দেবো। ধন্যবাদ।",
    /* v2.1.5: নতুন ৩টি টেমপ্লেট — কম ব্যালেন্সের সতর্কতা, ক্যাম্পেইন সম্পন্ন, পেমেন্ট পাওয়া গেছে।
       শুধু টেক্সট; কোনো গণিত বদলানো হয়নি। {name} {page} {received} {used} {remaining} {due} {status} চলকগুলো আগের মতোই। */
    lowbalance: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইনের ব্যালেন্স কমে গেছে — অবশিষ্ট ${remaining}। ক্যাম্পেইন চালু রাখতে দয়া করে টপ-আপ করুন। ধন্যবাদ।",
    /* v2.4.6: complete + payment টেমপ্লেট তুলে দেওয়া হয়েছে — পাঠানোর
       কোনো পথ কখনো এগুলো বেছে নিত না (বাকি ৫টাই সব পাঠানোর পথ ঢাকে)। */
    /* v2.3.0 Phase 3 (W1): 7th template - campaign started.
       Text only; no maths changed. {date} {time} come from the
       messageFor map below (from the campaign record). */
    started: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইনটি চালু হয়েছে — {date} {time}। আশা করি আপনার ক্যাম্পেইনটি খুব ভালো রেজাল্ট করবে। শুভকামনা রইলো! ধন্যবাদ।",
    /* v2.8.3: Completed / Carry Forward templates — campaign-first
       numbers ({received}/{used}/{remaining} are THIS campaign). */
    completed: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইনটি সম্পন্ন হয়েছে। এই ক্যাম্পেইনে প্রাপ্ত ${received}, ব্যবহৃত ${used} এবং অবশিষ্ট ব্যালেন্স ${remaining} (স্ট্যাটাস: {status})। ধন্যবাদ।",
    carryforward: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইনের অবশিষ্ট ${remaining} Carry Forward-এ রাখা হয়েছে — পরের ক্যাম্পেইনে ব্যবহার করা যাবে (স্ট্যাটাস: {status})। ধন্যবাদ।"
  };


  /* v2.5.0 — ইনভয়েসের ডিফল্ট সেটিংস: invoiceText (Settings-এ
     বদলানো যায়), invoiceLogo ('' = বিল্ট-ইন DIGIBHAI লোগো,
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
           (স্বাক্ষর: '' = নেই; সিল: '' = বিল্ট-ইন সিল, 'none' = নেই;
           data URL, 200 KB-এর নিচে)। v2.7.4 — সিলের ডিফল্ট বিল্ট-ইন
           (assets/receipt-seal.png), তাই আপডেট/ইনস্টলেও হারায় না;
           স্বাক্ষর ফাঁকাই থাকে (ব্যবহার করা হয় না)। */
        invoiceTitle: '', invoiceSubtitle: '', invoiceExtraText: '', invoiceSignature: '', invoiceSeal: '',
        /* Phase 2: spendMatchMode changes only at approved gates; counters/retired are display projections only. */
        spendMatchMode: 'legacy-page', modelVersion: 1, nextCustomerNumber: 0, nextCampaignNumber: 0,
        retiredCustomerCodes: [], retiredCampaignNumbers: [], alertState: {}
      },
      customers: [], tx: [], fund: [], fundCredit: [], dollarPurchases: [],
      deposits: [], expenseEvents: [], expenseAllocations: [], unmatchedExpenses: [], auditEvents: []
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
    /* v2.7.4 — Fund Credit (খরচ): হাতে লেখা খরচের এন্ট্রি (কার্ড ফি,
       ভুলে হারানো, ডিক্লাইন ফি…) — ফান্ডের অবশিষ্ট থেকে বাদ যায়।
       পরিমাণ ≤ 0 বা ভুল আকারের এন্ট্রি বাদ যায়; backward compatible
       (পুরনো db-তে ফিল্ড নেই = খরচ $0)। */
    db.fundCredit = Array.isArray(db.fundCredit) ? db.fundCredit : [];
    db.fundCredit = db.fundCredit.filter(e => e && typeof e === 'object' && (+e.amountUsd || 0) > 0).map(e => ({
      id: typeof e.id === 'string' ? e.id : uid(),
      amountUsd: Math.round((+e.amountUsd || 0) * 100) / 100,
      date: typeof e.date === 'string' ? e.date.slice(0, 10) : '',
      purpose: typeof e.purpose === 'string' ? e.purpose.slice(0, 200) : '',
      note: typeof e.note === 'string' ? e.note.slice(0, 500) : '',
      createdAt: typeof e.createdAt === 'string' ? e.createdAt : '',
      deviceId: typeof e.deviceId === 'string' ? e.deviceId.slice(0, 64) : ''
    }));
    db.dollarPurchases = Array.isArray(db.dollarPurchases) ? db.dollarPurchases : [];
    for (const key of ['deposits','expenseEvents','expenseAllocations','unmatchedExpenses','auditEvents']) {
      db[key] = Array.isArray(db[key]) ? db[key].filter(e => e && typeof e === 'object' && typeof e.id === 'string' && e.id) : [];
    }
    if (!['legacy-page','dual','meta-id-only'].includes(db.settings.spendMatchMode)) db.settings.spendMatchMode = 'legacy-page';
    db.settings.modelVersion = +db.settings.modelVersion || 1;
    db.settings.nextCustomerNumber = Math.max(0, Math.floor(+db.settings.nextCustomerNumber || 0));
    db.settings.nextCampaignNumber = Math.max(0, Math.floor(+db.settings.nextCampaignNumber || 0));
    db.settings.retiredCustomerCodes = Array.isArray(db.settings.retiredCustomerCodes) ? db.settings.retiredCustomerCodes.filter(x => typeof x === 'string') : [];
    db.settings.retiredCampaignNumbers = Array.isArray(db.settings.retiredCampaignNumbers) ? db.settings.retiredCampaignNumbers.filter(x => typeof x === 'string') : [];
    db.settings.alertState = (db.settings.alertState && typeof db.settings.alertState === 'object' && !Array.isArray(db.settings.alertState)) ? db.settings.alertState : {};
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
        date: typeof e.date === 'string' ? e.date.slice(0, 10) : '',
        ...(Array.isArray(e.slices) ? { slices: e.slices.filter(x => x && typeof x === 'object') } : {}),
        ...(typeof e.sourceCampaignNumber === 'number' ? { sourceCampaignNumber: e.sourceCampaignNumber } : {}),
        ...(typeof e.sourceCampaignName === 'string' ? { sourceCampaignName: e.sourceCampaignName } : {}),
        ...(typeof e.crossBusiness === 'boolean' ? { crossBusiness: e.crossBusiness } : {})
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
  /* v2.8.3: a WhatsApp number is usable only when it normalises to a
     plausible international length (BD mobile = 8801XXXXXXXXX, 13
     digits; other countries 11-15). Short/garbled numbers are
     rejected instead of opening a wrong chat. */
  function waNumberValid(phone) {
    const n = waNumber(phone);
    return /^[0-9]{11,15}$/.test(n) && !/^880(?!1[3-9])/.test(n);
  }
  /* v2.8.3: every WhatsApp number for a customer — primary phone
     first, then any valid number found in the customer note (Sahin's
     second Page number lives there as a labelled note). Deduped by
     normalised number; invalid candidates dropped. */
  function waNumbersFor(c) {
    const out = [], seen = new Set();
    const push = (raw, source, label) => {
      if (!waNumberValid(raw)) return;
      const n = waNumber(raw);
      if (seen.has(n)) return;
      seen.add(n); out.push({ raw: String(raw).trim(), number: n, source: source || 'primary', label: label || '' });
    };
    if (c) {
      push(c.phone, 'primary', '');
      const note = String(c.note || '');
      const re = /\+?880[\s-]?1[3-9][0-9\s-]{8,11}|\b01[3-9][0-9\s-]{8,10}\b/g;
      let m;
      while ((m = re.exec(note))) {
        const lineStart = note.lastIndexOf('\n', m.index) + 1;
        const label = note.slice(lineStart, m.index).replace(/[\s:\-–—]+$/, '').trim().slice(0, 60);
        push(m[0], 'note', label);
      }
    }
    return out;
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
    const marginPct = tx.marginExplicit === true ? (+tx.marginPct || 0) : ((+tx.marginPct || 0) || (settings ? (+settings.marginPct || 0) : 0));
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
       পুরনো লেনদেনের backward compat-এর জন্য।
       v2.7.3 — DEFENCE-IN-DEPTH (carriedIn merge bug, 10 Dec 2026):
       paid > 0 AND সংরক্ষিত rate > 0 থাকলে ডলার পুরোপুরি
       paid/rate/margin থেকেই আসে — তখন carriedIn শুধুই বাসি
       ডুপ্লিকেট হতে পারে (v2.7.2-র repair-এর delete merge push-এ
       বাঁচেনি, তাই ফিরে এসে ডলার দুইবার গুনছিল), তাই হিসাবে ধরা
       হয় না। v2.7.0-র পুরনো লেনদেনে paid 0 / rate 0 — সেগুলোর
       ডলার আগের মতোই carriedIn থেকেই আসে, অপরিবর্তিত। ফেরত
       দেওয়া carriedIn ফিল্ডে সংরক্ষিত মানই থাকে — শুধু dollars-এর
       হিসাব থেকে বাদ যায় (অন্য কোনো সূত্র ছোঁয়া হয়নি)। */
    const carriedIn = +tx.carriedIn || 0;
    const carriedInEff = (paid > 0 && (+tx.rate || 0) > 0) ? 0 : carriedIn;
    const dollars = (rate > 0 ? net / rate : 0) + carriedInEff;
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

  /* v2.7.4 — Fund Credit (খরচ) মোট: সব খরচের এন্ট্রির ডলার যোগফল।
     পুরনো db-তে fundCredit নেই = $0 — পুরনো হিসাব বদলায় না। */
  function fundCreditTotal(db) {
    const rows = (db && Array.isArray(db.fundCredit)) ? db.fundCredit : [];
    return rows.reduce((s, e) => s + (+e.amountUsd || 0), 0);
  }

  function fundSummary(db) {
    const loaded = db.fund.reduce((s, f) => s + (+f.usd || 0), 0);
    const cost = db.fund.reduce((s, f) => s + (+f.usd || 0) * (+f.rate || 0), 0);
    const used = db.tx.reduce((s, t) => s + (+t.used || 0), 0);
    /* v2.7.4 — অবশিষ্ট = লোড − Meta খরচ − Credit খরচ। খরচ $0 হলে
       আগের সূত্রেরই সমান (loaded − used) — পুরনো অঙ্ক বদলায় না। */
    const credit = fundCreditTotal(db);
    const remaining = loaded - used - credit;
    const avgRate = purchaseAvgRate(db);
    const low = remaining < db.settings.lowFundUsd;
    return { loaded, cost, used, credit, remaining, avgRate, low };
  }

  /* v2.7.4 — Fund Need / Extra Balance (Fund ভিউতে দেখানোর জন্য):
     total customer remaining = সব কাস্টমারের অবশিষ্টের যোগফল
     (customerSummary — Completed অর্ডারের অবশিষ্ট $0, Due-এর
     অবশিষ্ট ঋণাত্মক; সরল যোগফল, spec §1d)। need = max(0,
     customerRemaining − fund remaining): মোট হিসাব অনুযায়ী আরও কত
     ডলার ঢোকাতে হবে। extra = max(0, fund remaining −
     customerRemaining): বাড়তি কত আছে। */
  function fundNeedExtra(db) {
    const f = fundSummary(db);
    let customerRemaining = 0;
    for (const c of ((db && Array.isArray(db.customers)) ? db.customers : [])) {
      /* v2.8.6: Need basis is GROSS positive remaining + held carry —
         a Due campaign never nets away money still needed for the
         running campaigns, and held dollars are not Extra. */
      const f = customerThreeFigures(db, c);
      customerRemaining += (+f.remaining || 0) + (+f.heldCarryForward || 0);
    }
    customerRemaining = r2(customerRemaining);
    return {
      customerRemaining,
      need: Math.max(0, r2(customerRemaining - f.remaining)),
      extra: Math.max(0, r2(f.remaining - customerRemaining))
    };
  }

  /* v2.7.2 (Item D) — ROOT CAUSE, first principles (user 10 Dec 2026
     ~07:28: logical + critical thinking — the visible $60.73/$10 was
     a SYMPTOM, not the bug).
     FACTS. Carried money is the SAME money in two records: the source
     tx's dollars still contain the leftover, and the new tx's dollars
     contain it again. A customer summary that sums dollars over all
     txs therefore counts each carried dollar TWICE until the source
     is finalized (finalize rewrites the source's dollars to its used
     dollars, so the carried part drops out of the source — only then
     is the naive sum right). The v2.7.2-first-pass fix subtracted the
     carried amount from the new tx, CAPPED at the new tx's own
     dollars — which is wrong in general: the over-count lives in the
     SOURCE's dollars, not the target's, and it is TRANSITIVE.
     Counter-example (verified against this code before the fix):
     A (fresh $100, used $60) -> B on v2.7.0 (carried $40) -> B
     carried forward again on v2.7.1 (C created, B finalized to
     dollars $10). The naive sum is $140; the true received is $100.
     The capped fix deducted min($40, B's $10) = $10 from B and $0
     from C (B is Completed) — received $130, still wrong by $30.
     The $30 lives in C, whose chain runs through finalized B to
     unfinalized A: it is STILL double-counted, and no per-tx cap on
     the target can see it.
     INVARIANT. For each tx, its dollars are either FRESH (a real
     customer deposit — counted once) or CARRIED (money that arrived
     from another tx). A carried dollar is double-counted exactly
     while some tx on its provenance chain still counts it — i.e.
     while any ancestor (following carriedFrom) is unfinalized (not
     Completed): an unfinalized tx counts its FULL dollars, including
     money that already moved on; a Completed tx counts only its used
     dollars, so money that moved on is no longer counted there.
     So: unfinalizedShare(tx) = the fraction of tx's dollars that are
     still counted in an unfinalized tx — 1 if tx itself is
     unfinalized, 0 if tx is fresh-funded and Completed, else (tx
     Completed and carry-funded) the dollar-weighted mix of its
     sources' shares (money is fungible). unfinalizedCarriedDollars
     then returns THIS tx's own double-counted dollars: its current
     dollars x the weighted share of its carriedFrom entries.
     Charged per tx on its OWN current dollars, the deductions sum
     to exactly the over-count in every case: one hop, clean chains
     (all Completed -> 0, naive sum already right), mixed chains,
     multi-source with mixed finalization, deleted sources (share 0 —
     the new tx is the only record), a source flipped back to Running
     (share 1 — still deducted). Received/paid/margin/remaining all
     use the same dup: paid and margin proportionally to the tx's own
     recorded paid/marginCost (exact — no recompute from rate), so a
     v2.7.0 tx with paid 0 deducts 0 from paid (its paid was never
     double-counted) while a repaired/finalized one deducts its full
     share. Used/usedShown are real Meta spend — never deducted.
     ASSUMPTIONS. carriedFrom always points at older txs (no cycles
     — a corrupt cycle returns 0 for that branch, i.e. no deduction
     on unprovable data, never a crash). A tx is either fresh-funded
     or carry-funded (the form offers one deposit type, never both).
     RISKS. This fix makes SUMMARIES right for every chain shape,
     but it cannot fix a tx whose OWN dollars are wrong: a v2.7.0 tx
     finalized by v2.7.1 keeps a stale carriedIn, so its dollars are
     used + carriedIn (phantom Additional Profit, inflated usedShown)
     — that is DATA, fixed by finalizeCarriedSources (deletes
     carriedIn) and by the repair's second pattern, not here. */
  function unfinalizedShare(db, tx, seen) {
    if (!tx) return 0;
    /* Unfinalized tx counts its FULL dollars — every dollar that
       flowed through it, including money that already moved on. */
    if (tx.status !== 'Completed') return 1;
    /* Completed + fresh-funded: nothing it sent on is counted here
       any more (its dollars are its used dollars only). */
    if (!Array.isArray(tx.carriedFrom) || !tx.carriedFrom.length) return 0;
    /* Completed + carry-funded: the money that moved on traces to
       this tx's own sources, in proportion (fungible). `seen` is the
       current chain (a fresh array per branch) — a cycle means
       corrupt data, and that branch contributes 0, never a loop. */
    const path = (seen || []).concat(tx.id);
    let tot = 0, w = 0;
    for (const s of tx.carriedFrom) {
      const amt = +((s && s.amount) || 0);
      if (!(amt > 0)) continue;
      tot += amt;
      const stx = (db.tx || []).find(x => x.id === (s && s.sourceTxId));
      if (!stx || stx.customerId !== tx.customerId) continue;
      if (path.includes(stx.id)) continue;
      w += amt * unfinalizedShare(db, stx, path);
    }
    if (!(tot > 0)) return 0;
    return w / tot;
  }
  function unfinalizedCarriedDollars(db, tx) {
    if (!tx || !Array.isArray(tx.carriedFrom) || !tx.carriedFrom.length) return 0;
    const dollars = calcTx(tx, db.settings).dollars;
    if (!(dollars > 0)) return 0;
    /* This tx's current dollars are a fungible mix of its carriedFrom
       entries: the double-counted part is the share-weighted slice.
       Entries whose source is missing or belongs to another customer
       count in `tot` but not in `w` (share 0) — that money is only
       recorded here, so it is NOT deducted. No cap against the tx's
       own dollars is applied: dup IS a part of this tx's dollars
       (share <= 1), and capping it was the original flaw — the
       over-count lives upstream, this tx only reports its own part. */
    let tot = 0, w = 0;
    for (const s of tx.carriedFrom) {
      const amt = +((s && s.amount) || 0);
      if (!(amt > 0)) continue;
      tot += amt;
      const stx = (db.tx || []).find(x => x.id === (s && s.sourceTxId));
      if (!stx || stx.customerId !== tx.customerId) continue;
      w += amt * unfinalizedShare(db, stx, []);
    }
    if (!(tot > 0)) return 0;
    /* Unrounded on purpose: the callers divide by the tx's own
       (unrounded) dollars to get the paid/margin fraction — rounding
       dup first would make that fraction slightly less than 1 and
       leak float dust into paid (proven: 17727.05 instead of 17727).
       Display rounds to 2dp; tests allow 0.005. */
    return dollars * (w / tot);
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
      /* v2.7.2 (Item D) — carried ডলার কখনো দুইবার গোনা যাবে না:
         unfinalizedCarriedDollars এই লেনদেনের নিজের double-counted
         ডলার ফেরে (transitive — উপরের helper দেখুন)। received/
         paid/margin/remaining থেকে সেই অংশ বাদ যায়; Used/UsedShown
         আসল Meta খরচ — ছোঁয়া হয় না। dup <= এই লেনদেনের dollars
         (একটি share) — তাই কোনো cap দরকার নেই, cap-ই আসল ভুল ছিল।
         Paid/margin লেনদেনের নিজের রেকর্ড করা paid-এর আনুপাতিক
         অংশ (paid 0 হলে বাদ 0 — v2.7.0-এর লেনদেনের paid কখনো
         double-count হয়নি)। */
      const dup = unfinalizedCarriedDollars(db, t);
      if (dup > 0 && k.dollars > 0) {
        const frac = Math.min(1, dup / k.dollars);
        const paidDup = Math.round(k.paid * frac * 100) / 100;
        const marginDup = Math.round(k.marginCost * frac * 100) / 100;
        received -= dup; paid -= paidDup; margin -= marginDup; remaining -= dup;
      }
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
  /* v2.8.6 (research H2): carried dedup for the ACTIVE list only.
     A carried dollar is double-counted in the list only while an
     ancestor is itself counted in the list (Running/Pending, not
     Archived). A Carry Forward source is excluded from the list, so
     its target must NOT be deducted (272-16: before repair the list
     showed the $5.45; deducting would zero it). Completed
     intermediates pass their sources' share through. */
  function activeShare(db, tx, seen) {
    if (!tx) return 0;
    if (tx.status !== 'Completed' && tx.status !== 'Carry Forward' && tx.lifecycleStatus !== 'Archived') return 1;
    if (tx.status !== 'Completed' || !Array.isArray(tx.carriedFrom) || !tx.carriedFrom.length) return 0;
    const path = (seen || []).concat(tx.id);
    let tot = 0, w = 0;
    for (const e of tx.carriedFrom) {
      const amt = +((e && e.amount) || 0); if (!(amt > 0)) continue;
      tot += amt;
      const stx = (db.tx || []).find(x => x.id === (e && e.sourceTxId));
      if (!stx || stx.customerId !== tx.customerId || path.includes(stx.id)) continue;
      w += amt * activeShare(db, stx, path);
    }
    return tot > 0 ? w / tot : 0;
  }
  function activeCarriedDup(db, tx) {
    if (!tx || !Array.isArray(tx.carriedFrom) || !tx.carriedFrom.length) return 0;
    const dollars = calcTx(tx, db.settings).dollars;
    if (!(dollars > 0)) return 0;
    let tot = 0, w = 0;
    for (const e of tx.carriedFrom) {
      const amt = +((e && e.amount) || 0); if (!(amt > 0)) continue;
      tot += amt;
      const stx = (db.tx || []).find(x => x.id === (e && e.sourceTxId));
      if (!stx || stx.customerId !== tx.customerId) continue;
      w += amt * activeShare(db, stx, []);
    }
    return tot > 0 ? dollars * (w / tot) : 0;
  }

  function customerActiveSummary(db, c) {
    const full = customerSummary(db, c);
    let paid = 0, received = 0, used = 0, usedShown = 0, margin = 0, remaining = 0;
    /* v2.7.0 — Carry Forward অর্ডারও Completed-এর মতোই list-এ 0:
       held/বাইরে যাওয়া ডলার চলমান হিসাব নয়। */
    for (const t of db.tx.filter(t => t.customerId === c.id && t.status !== 'Completed' && t.status !== 'Carry Forward' && t.lifecycleStatus !== 'Archived')) { /* v2.8.6 (Q) archived never adds to Customers remaining */
      const k = calcTx(t, db.settings);
      paid += k.paid; received += k.dollars; used += k.used; usedShown += k.usedShown; margin += k.marginCost;
      remaining += k.remaining;
      /* v2.8.6 (research H2): same unfinalized-carried dedup as
         customerSummary — the Customers list must not double-count
         carried dollars or disagree with the profile. */
      const dup = activeCarriedDup(db, t);
      if (dup > 0 && k.dollars > 0) {
        const frac = Math.min(1, dup / k.dollars);
        received -= dup; remaining -= dup;
        paid -= Math.round(k.paid * frac * 100) / 100;
        margin -= Math.round(k.marginCost * frac * 100) / 100;
      }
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
    if (tx.lifecycleStatus === 'Archived') return 4; /* v2.8.6 (T) Archived separate, last */
    if (s === 'Active' || s === 'Running') return tx.lifecycleStatus === 'Paused' ? 2.5 : 2; /* Paused own group */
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
      if (!(m > 0) && !(t && t.marginExplicit === true)) m = settings ? (+settings.marginPct || 0) : 0;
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
  /* v2.7.2 (Item D) — carriedFrom উৎসগুলোর সংরক্ষিত rate/margin-এর
     ডলার-ভারিত গড় (carryForwardSplit / repair-এর মতোই); উৎস না
     থাকলে Settings ডিফল্ট। v2.7.0-এর লেনদেনের নিজের rate/margin 0
     হলে তার টাকার আসল হার এটাই — Settings ডিফল্ট নয় (Priya
     শিক্ষা: সংরক্ষিত মানই সত্য)। */
  function carriedSourceRateMargin(db, tx) {
    let tot = 0, rateW = 0, marginW = 0;
    if (tx && Array.isArray(tx.carriedFrom)) {
      for (const s of tx.carriedFrom) {
        const amt = +((s && s.amount) || 0);
        if (!(amt > 0)) continue;
        const stx = (db.tx || []).find(x => x.id === (s && s.sourceTxId));
        const r = +((stx && stx.rate) || 0) || +(((db.settings || {}).baseRate) || 0);
        const m = +((stx && stx.marginPct) || 0) || +(((db.settings || {}).marginPct) || 0);
        tot += amt; rateW += amt * r; marginW += amt * m;
      }
    }
    if (!(tot > 0)) {
      return { rate: +(((db.settings || {}).baseRate) || 0), marginPct: +(((db.settings || {}).marginPct) || 0) };
    }
    return { rate: Math.round((rateW / tot) * 100) / 100, marginPct: Math.round((marginW / tot) * 100) / 100 };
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
      /* v2.7.2 (Item D, root cause #2) — finalize হওয়া লেনদেনের
         dollars তার paid থেকেই আসে (Received = Used)। v2.7.0-এর
         লেনদেনে carriedIn থাকলে সেটা রেখে দিলে dollars = used +
         carriedIn হয়ে যেত — ভুয়া Additional Profit + ফোলা
         usedShown (প্রমাণ: মিশ্র চেইনে B-র dollars $50 দেখাত,
         Additional Profit $40)।
         v2.7.3 — carriedIn মুছে ফেলা হয় না, 0 বসানো হয়: Firestore
         push {merge:true} — লেখা ডকুমেন্টে যে ফিল্ড নেই সেটা merge
         মুছে না, আগের মানই রেখে দেয় — তাই v2.7.2-র `delete` ক্লাউডে
         পৌঁছায়নি, carriedIn ফিরে এসে ডলার আবার দুইবার গুনেছে
         (10 Dec 2026, live get_data)। 0 বসানো VALUE-পরিবর্তন —
         merge সেটা ঠিকমতো বয়ে নেয়। সাধারণ (v2.7.1) উৎসে
         carriedIn নেই, তখন no-op — ফিল্ড না থাকলে যোগও করা হয়
         না (`in` চেক), যাতে রেকর্ডের আকার না বদলায়। একই কারণে rate/margin 0 থাকলে
         carriedFrom উৎসের ভারিত গড় বসানো হয় (নইলে calcTx
         Settings ডিফল্ট দিয়ে dollars বের করত)। */
      if ('carriedIn' in tx) tx.carriedIn = 0;
      if (((+tx.rate || 0) === 0 || (+tx.marginPct || 0) === 0) && Array.isArray(tx.carriedFrom) && tx.carriedFrom.length) {
        const rm = carriedSourceRateMargin(db, tx);
        if ((+tx.rate || 0) === 0 && rm.rate > 0) tx.rate = rm.rate;
        if ((+tx.marginPct || 0) === 0 && rm.marginPct > 0) tx.marginPct = rm.marginPct;
      }
      delete tx.carriedOut;
      finalized.push(tx);
    }
    return finalized;
  }
  /* v2.7.2 — ONE-TIME DATA REPAIR for carry-funded campaigns created
     by v2.7.0 (user 10 Dec 2026, on her real phone — ground truth).
     v2.7.0's new-transaction carry path wrote paid: 0, rate: 0,
     marginPct: 0 and never finalized the source; v2.7.1 fixed the flow
     for NEW actions only. v2.7.0 ALSO consumed the held entry (its
     amount-based consume step removed it from the customer), so
     carryForwardSplit — which reads the customer's HELD entries —
     CANNOT repair these records: the split is recomputed from the new
     tx's surviving carriedFrom (amount + sourceTxId) with each SOURCE
     tx's STORED rate/margin, using the same bdtForDollars maths and
     the same dollar-weighted-average rate/margin as carryForwardSplit;
     the source is then finalized with finalizeCarriedSources (the same
     call the v2.7.1 flow makes). Exact broken pattern — anything else
     is left alone and reported in `skipped`:
     carriedFrom present AND paid == 0 AND rate == 0 AND marginPct == 0
     AND status Running/Active AND at least one carriedFrom source
     still in 'Carry Forward' status. Only those sources are finalized.
     carriedIn is set to 0 on the repaired tx (v2.7.3 — NOT deleted:
     the v2.7.2 `delete` did not survive the {merge:true} push and the
     stale carriedIn came back, double-counting the dollars): after
     the repair the dollars come from paid/rate/margin, so keeping
     carriedIn would double-count them (calcTx adds carriedIn to
     net/rate). Any stale
     held entry for a finalized source is removed — its dollars now
     live in the new campaign and must not be usable a second time.
     IDEMPOTENT: after a repair the new tx has paid > 0 and the source
     is Completed, so the pattern no longer matches and a second run
     changes nothing. Pure logic — no I/O; the caller saves the db,
     writes one audit entry per repaired pair and toasts a summary.
     v2.7.2 (Item D, chains) — NEWEST FIRST: db.tx is creation order,
     so a two-hop v2.7.0 chain A -> B -> C must be repaired from C
     backwards. In creation order the repair would fix B first (and
     finalize A), then SKIP C ('source-not-carry-forward') — leaving a
     LIVE campaign with Paid ৳0 (proven in the scratch proof). In
     reverse order C repairs first (finalizing B, whose paid then
     correctly becomes BDT(used)), B is already in its final state,
     and A stays Carry Forward as an orphan — its money is fully
     downstream and the defensive summary (unfinalizedCarriedDollars)
     keeps every total exact, and its held entry was consumed long
     ago so it can never be carried a second time.
     SECOND PATTERN (`cleaned`): a v2.7.0 tx ALREADY finalized by the
     v2.7.1 flow (B -> C on v2.7.1) keeps a stale carriedIn — its
     dollars read used + carriedIn (phantom Additional Profit). It
     matches Completed + carriedIn > 0 + paid > 0 + the paid, at the
     tx's own (or its carriedFrom sources') stored rate/margin, is
     exactly the BDT of its used dollars (within $0.05) — proof that
     finalization already happened and carriedIn is stale, not live
     money. Only then is carriedIn set to 0 (v2.7.3 — a delete does
     not survive the {merge:true} push) and a 0 rate/margin
     restored from the sources. A Completed v2.7.0 tx with paid 0
     (manually completed, never finalized) does NOT match — its
     dollars legitimately come from carriedIn. Anything else is left
     alone and reported in `skipped`. */
  function repairV270Carried(db) {
    const repaired = [], skipped = [], cleaned = [];
    if (!db || !Array.isArray(db.tx)) return { repaired, skipped, cleaned };
    const custNameOf = (id) => { const c = (db.customers || []).find(x => x.id === id); return (c && c.name) || ''; };
    /* Newest first — see the chain note above. */
    for (const tx of [...db.tx].reverse()) {
      if (!tx || typeof tx !== 'object') continue;
      if (!Array.isArray(tx.carriedFrom) || !tx.carriedFrom.length) continue;
      const base = { txId: tx.id, customerId: tx.customerId, customerName: custNameOf(tx.customerId) };
      /* Pattern 2 first: already-finalized v2.7.0 tx with stale
         carriedIn (Completed + paid > 0). Pattern 1 needs paid 0, so
         the two patterns never overlap. */
      if (tx.status === 'Completed' && (+tx.carriedIn || 0) > 0 && (+tx.paid || 0) > 0) {
        const own = { rate: +tx.rate || 0, marginPct: +tx.marginPct || 0 };
        const rm = (own.rate > 0 && own.marginPct > 0) ? own : carriedSourceRateMargin(db, tx);
        const paidDollars = (rm.rate > 0 && rm.marginPct < 100) ? (+tx.paid * (1 - rm.marginPct / 100) / rm.rate) : 0;
        if (paidDollars > 0 && Math.abs(paidDollars - (+tx.used || 0)) <= 0.05) {
          const stale = +tx.carriedIn || 0;
          /* v2.7.3 — delete নয়, 0: merge push-এ delete বাঁচে না।
             ফিল্ড থাকলেই 0 বসে (এখানে সবসময়ই থাকে — প্যাটার্নে
             carriedIn > 0 লাগে)। */
          tx.carriedIn = 0;
          if ((+tx.rate || 0) === 0 && rm.rate > 0) tx.rate = rm.rate;
          if ((+tx.marginPct || 0) === 0 && rm.marginPct > 0) tx.marginPct = rm.marginPct;
          cleaned.push({ ...base, carriedIn: stale, paidDollars: Math.round(paidDollars * 100) / 100 });
        } else {
          skipped.push({ ...base, reason: 'completed-stale-carriedin-unproven' });
        }
        continue;
      }
      if (!((+tx.paid || 0) === 0 && (+tx.rate || 0) === 0 && (+tx.marginPct || 0) === 0)) { skipped.push({ ...base, reason: 'not-zero-paid-rate-margin' }); continue; }
      if (!(tx.status === 'Running' || tx.status === 'Active')) { skipped.push({ ...base, reason: 'bad-status:' + tx.status }); continue; }
      const sources = [];
      for (const s of tx.carriedFrom) {
        const amt = Math.round((+(s && s.amount) || 0) * 100) / 100;
        if (!(amt > 0)) { skipped.push({ ...base, reason: 'zero-amount-source' }); continue; }
        const stx = (db.tx || []).find(x => x.id === (s && s.sourceTxId));
        if (!stx) { skipped.push({ ...base, reason: 'missing-source:' + (s && s.sourceTxId) }); continue; }
        if (stx.status !== 'Carry Forward') { skipped.push({ ...base, reason: 'source-not-carry-forward:' + stx.id }); continue; }
        sources.push({ amount: amt, sourceTxId: stx.id, sourceName: (s && s.sourceName) || custNameOf(stx.customerId), sourcePage: (s && s.sourcePage) || stx.page || '', date: (s && s.date) || '' });
      }
      if (!sources.length) continue;
      let paid = 0, rateW = 0, marginW = 0, dollars = 0;
      const sourceDetails = [];
      for (const s of sources) {
        const stx = db.tx.find(x => x.id === s.sourceTxId);
        paid += bdtForDollars(db, stx, s.amount);
        const r = +((stx && stx.rate) || 0) || +(((db.settings || {}).baseRate) || 0);
        const m = +((stx && stx.marginPct) || 0) || +(((db.settings || {}).marginPct) || 0);
        rateW += s.amount * r; marginW += s.amount * m; dollars += s.amount;
        const used = Math.round((+stx.used || 0) * 100) / 100;
        sourceDetails.push({ sourceTxId: s.sourceTxId, sourceName: s.sourceName, amount: s.amount, sourceUsed: used, sourcePaid: bdtForDollars(db, stx, used) });
      }
      dollars = Math.round(dollars * 100) / 100;
      tx.paid = Math.round(paid);
      tx.rate = dollars > 0 ? Math.round((rateW / dollars) * 100) / 100 : 0;
      tx.marginPct = dollars > 0 ? Math.round((marginW / dollars) * 100) / 100 : 0;
      /* v2.7.3 — delete নয়, 0: merge push-এ delete বাঁচে না
         (10 Dec 2026, live get_data — এই delete-ই ফিরে এসেছিল)।
         ফিল্ড না থাকলে যোগ করা হয় না, যাতে রেকর্ডের আকার না বদলায়। */
      if ('carriedIn' in tx) tx.carriedIn = 0;
      const finalized = finalizeCarriedSources(db, sources);
      for (const s of sources) {
        const c = (db.customers || []).find(x => x.id === tx.customerId);
        if (c && Array.isArray(c.carriedForward)) c.carriedForward = c.carriedForward.filter(e => !(e && e.sourceTxId === s.sourceTxId));
      }
      repaired.push({ ...base, dollars, paid: tx.paid, rate: tx.rate, marginPct: tx.marginPct, sources: sourceDetails, finalized: finalized.map(f => f.id) });
    }
    return { repaired, skipped, cleaned };
  }
  /* v2.7.3 — ONE-TIME DATA REPAIR for the v2.7.2 repair's own leftover
     (user 10 Dec 2026, live get_data — ground truth). The v2.7.2 repair
     DID set paid/rate/margin on the 4 new carry-funded txs and DID
     finalize their sources, but its `delete tx.carriedIn` did NOT
     survive the Firestore merge push ({merge:true} keeps a field that
     is absent from the written document), so the 4 txs still carry a
     stale carriedIn and calcTx doubles their dollars — Abul $9.88 not
     $4.43, Priya $98.38 not $48.06, Aslam $13.65 not $5.95, Israt
     $22.29 not $10.20. The same stale $75.56 also made "More reserve
     needed" read $112 instead of the correct ~$37.
     Exact pattern — anything else is left alone and reported in
     `skipped`: carriedFrom present AND carriedIn > 0 AND paid > 0 AND
     stored rate > 0 AND status NOT Completed AND the paid-derived
     dollars equal carriedIn within $0.05 — proof the carriedIn is a
     stale duplicate of the dollars the paid already gives, not live
     money. The fix sets carriedIn = 0 — a VALUE change, which the
     merge push DOES carry (unlike delete). IDEMPOTENT: after the
     repair carriedIn = 0, so the pattern no longer matches and a
     second run changes nothing. Completed txs with stale carriedIn
     are NOT matched here — the (now =0, v2.7.3) Pattern 2 of
     repairV270Carried handles those. Pure logic — no I/O; the caller
     saves the db, writes one audit entry per repaired tx and toasts. */
  function repairV273CarriedIn(db) {
    const repaired = [], skipped = [];
    if (!db || !Array.isArray(db.tx)) return { repaired, skipped };
    const custNameOf = (id) => { const c = (db.customers || []).find(x => x.id === id); return (c && c.name) || ''; };
    for (const tx of db.tx) {
      if (!tx || typeof tx !== 'object') continue;
      if (!Array.isArray(tx.carriedFrom) || !tx.carriedFrom.length) continue;
      if (!((+tx.carriedIn || 0) > 0)) continue;
      const base = { txId: tx.id, customerId: tx.customerId, customerName: custNameOf(tx.customerId) };
      if (tx.status === 'Completed') { skipped.push({ ...base, reason: 'completed-see-repair272-pattern2' }); continue; }
      if (!((+tx.paid || 0) > 0)) { skipped.push({ ...base, reason: 'zero-paid' }); continue; }
      const rate = +tx.rate || 0;
      if (!(rate > 0)) { skipped.push({ ...base, reason: 'zero-rate' }); continue; }
      const marginPct = (+tx.marginPct || 0) || (db.settings ? (+db.settings.marginPct || 0) : 0);
      if (marginPct >= 100) { skipped.push({ ...base, reason: 'bad-margin' }); continue; }
      const paidDollars = (+tx.paid * (1 - marginPct / 100)) / rate;
      if (!(paidDollars > 0) || Math.abs(paidDollars - (+tx.carriedIn || 0)) > 0.05) {
        skipped.push({ ...base, reason: 'carriedin-not-duplicate', paidDollars: Math.round(paidDollars * 100) / 100 });
        continue;
      }
      const stale = +tx.carriedIn || 0;
      tx.carriedIn = 0;
      repaired.push({ ...base, carriedIn: stale, paidDollars: Math.round(paidDollars * 100) / 100 });
    }
    return { repaired, skipped };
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

  /* v2.7.4 — REMOVED: profitLoadSuggestion / profitAppliedAmount
     (Bought ($) ফিল্ডের সঙ্গে তুলে দেওয়া হয়েছে — ব্যবহারকারীর
     সিদ্ধান্ত, 11 Dec 2026: Bought ($) দরকার নেই, লাভ ক্যাম্পেইন
     স্তরেই আলাদা হয় আর Additional Profit এমনিতেই ফান্ডে থাকে।
     profitCreditSummary / profitSummary আগের মতোই আছে — Dashboard-এর
     Additional Profit দেখানো বদলায়নি; পুরনো ফান্ড এন্ট্রির
     profitApplied-ও ছোঁয়া হয়নি। */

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
      lowFundUsd: s.lowFundUsd, lowBalanceUsd: s.lowBalanceUsd, spendMatchMode: s.spendMatchMode, modelVersion: s.modelVersion,
      language: s.language, theme: s.theme
    };
    return JSON.stringify({
      customers: db.customers || [], tx: db.tx || [], fund: db.fund || [],
      fundCredit: db.fundCredit || [],
      dollarPurchases: db.dollarPurchases || [], deposits: db.deposits || [], expenseEvents: db.expenseEvents || [], expenseAllocations: db.expenseAllocations || [], unmatchedExpenses: db.unmatchedExpenses || [], auditEvents: db.auditEvents || [],
      settings: viewSettings
    });
  }

  function profitOf(db, txs) {
    const f = fundSummary(db);
    let paid = 0, margin = 0, dollars = 0, used = 0, usedShown = 0;
    for (const t of txs) {
      const k = calcTx(t, db.settings);
      paid += k.paid; margin += k.marginCost; dollars += k.dollars; used += k.used; usedShown += k.usedShown;
      /* v2.7.2 (Item D) — Dashboard/Reports-এর মোটেও carried ডলার
         দুইবার গোনা যাবে না (customerSummary-এর মতোই, একই dup)। */
      const dup = unfinalizedCarriedDollars(db, t);
      if (dup > 0 && k.dollars > 0) {
        const frac = Math.min(1, dup / k.dollars);
        dollars -= dup; paid -= Math.round(k.paid * frac * 100) / 100; margin -= Math.round(k.marginCost * frac * 100) / 100;
      }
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

  function customerThreeFigures(db, c) {
    let remaining = 0, overallDue = 0;
    for (const t of (db.tx || []).filter(x => x.customerId === c.id)) {
      const k = calcTx(t, db.settings);
      /* v2.8.6 (research H1): a Completed/Archived/Carry campaign that
         overspent still owes money — its Due must stay visible in
         profile/receipt/WhatsApp. Only its positive leftover is
         excluded (Additional Profit / held carry, counted elsewhere). */
      if (t.status === 'Completed' || t.status === 'Carry Forward' || t.lifecycleStatus === 'Archived') {
        if (k.remaining < -EPS) overallDue += -k.remaining;
        continue;
      }
      if (k.remaining > EPS) remaining += k.remaining;
      else if (k.remaining < -EPS) overallDue += -k.remaining;
    }
    const r2 = n => Math.round(n * 100) / 100;
    return { remaining: r2(remaining), overallDue: r2(overallDue), heldCarryForward: heldCredit(c) };
  }
  /* v2.8.3 — WhatsApp campaign-first. The MAIN sentence always uses
     the SELECTED campaign's numbers; customer totals appear only in
     the separately labelled lines at the end (never netted, Due
     never hidden by another campaign's surplus). Message type is
     decided AFTER campaign selection: a generic/update request
     becomes due / lowbalance / paused / completed / carryforward
     from that campaign's own state; explicit due/paused/started/
     completed/carryforward requests are honoured. 'started' with no
     campaign picks the NEWEST campaign. */
  function newestTx(db, c) {
    const txs = ((db && db.tx) || []).filter(x => x.customerId === c.id);
    txs.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) ||
      String(b.createdAt || b.updatedAt || '').localeCompare(String(a.createdAt || a.updatedAt || '')));
    return txs[0] || null;
  }
  function waTypeFor(db, c, kind, tx) {
    if (kind === 'welcome') return 'welcome';
    /* v2.8.6 (R): an explicit type is honoured ONLY when the campaign
       really is in that state — Due with $0.00 due, Paused on a Running
       campaign and Started on a Completed one can never be sent; the
       type falls back to the campaign's true state. Pending has its
       own type (never "paused/closed"). Low is strict < limit, exactly
       like Report.campaignKind ($5.00 at a $5 limit is NOT low). */
    const low = +(db.settings && db.settings.lowBalanceUsd) || 5;
    const stateOf = () => {
      if (tx) {
        const k = calcTx(tx, db.settings);
        if (tx.status === 'Completed') return 'completed';
        if (tx.status === 'Carry Forward') return 'carryforward';
        if (k.remaining < -EPS) return 'due';
        if (tx.status === 'Pending') return 'pending';
        if (tx.lifecycleStatus === 'Paused') return 'paused';
        if (k.remaining >= -EPS && k.remaining < low) return 'lowbalance';
        return 'update';
      }
      const txs = ((db && db.tx) || []).filter(x => x.customerId === c.id);
      if (txs.length && txs.every(x => x.status === 'Completed')) return 'completed';
      if (txs.length && txs.every(x => x.status === 'Completed' || x.status === 'Carry Forward') &&
          txs.some(x => x.status === 'Carry Forward')) return 'carryforward';
      const three = customerThreeFigures(db, c);
      if (three.overallDue > EPS) return 'due';
      const s = customerSummary(db, c);
      if (s.status === 'Pending') return 'pending';
      if (s.count && s.remaining >= -EPS && s.remaining < low) return 'lowbalance';
      return 'update';
    };
    const state = stateOf();
    if (!kind || kind === 'update' || kind === 'lowbalance') return state;
    if (kind === 'due') return state === 'due' ? 'due' : state;
    if (kind === 'paused') return (state === 'paused' || state === 'pending') ? state : state;
    if (kind === 'pending') return state;
    if (kind === 'started') return (state === 'completed' || state === 'carryforward') ? state : 'started';
    if (kind === 'completed') return state === 'completed' ? 'completed' : state;
    if (kind === 'carryforward') return state === 'carryforward' ? 'carryforward' : state;
    return state;
  }
  function messageFor(db, c, kind, tx) {
    if (!tx && kind === 'started') tx = newestTx(db, c); /* started = newest campaign */
    const type = waTypeFor(db, c, kind, tx);
    const tpl = (db.settings.templates && db.settings.templates[type]) || DEFAULT_TEMPLATES[type] || DEFAULT_TEMPLATES.update;
    const f2 = n => (+n || 0).toFixed(2);
    const dt = campaignDateTime(db, c, tx);
    const three = customerThreeFigures(db, c);
    const k = tx ? calcTx(tx, db.settings) : null;
    const s = tx ? null : customerSummary(db, c);
    const campId = tx ? (+tx.campaignNumber > 0 && tx.campaignNumberStatus !== 'pending-sync'
      ? 'CAMP-' + String(Math.floor(+tx.campaignNumber)).padStart(4, '0') : 'CAMP-pending') : '';
    const map = {
      name: c.name, page: (tx && tx.page) || c.page || '', owner: db.settings.ownerName || '',
      /* campaign-first: main-sentence figures are THIS campaign's */
      received: f2(k ? k.dollars : s.received),
      used: f2(k ? k.usedShown : s.usedShown),
      remaining: f2(k ? k.remaining : s.remaining),
      due: f2(k ? Math.abs(Math.min(0, k.remaining)) : Math.abs(Math.min(0, s.remaining))),
      status: k ? k.status : s.status,
      date: dt.date, time: dt.time,
      campaign: tx ? (tx.campaignName || campId) : '', campId,
      campaignReceived: k ? f2(k.dollars) : '', campaignUsed: k ? f2(k.usedShown) : '',
      campaignRemaining: k ? f2(k.remaining) : '', campaignDue: k ? f2(Math.abs(Math.min(0, k.remaining))) : '',
      customerTotalBalance: f2(three.remaining), customerTotalDue: f2(three.overallDue),
      heldCarryForward: f2(three.heldCarryForward)
    };
    let msg = tpl.replace(/\{(\w+)\}/g, (m, key) => (key in map ? map[key] : m));
    if (type !== 'welcome' && tx && !/\{(campaignRemaining|customerTotalBalance|customerTotalDue|heldCarryForward)\}/.test(tpl)) {
      msg += '\nক্যাম্পেইন: ' + map.campaign + ' (' + campId + ') — অবশিষ্ট ব্যালেন্স $' + map.campaignRemaining +
        '\nসর্বমোট অবশিষ্ট ব্যালেন্স: $' + map.customerTotalBalance +
        '\nসর্বমোট বকেয়া (Due): $' + map.customerTotalDue +
        '\nCarry Forward-এ রাখা: $' + map.heldCarryForward;
    }
    return msg;
  }

  function waLink(db, c, kind, tx, phoneOverride) {
    const num = waNumber(phoneOverride || c.phone);
    if (!waNumberValid(phoneOverride || c.phone)) return '';
    return 'https://wa.me/' + num + '?text=' + encodeURIComponent(messageFor(db, c, kind, tx));
  }

  return {
    EPS, DEFAULT_TEMPLATES, DEFAULT_INVOICE_TEXT, defaultDb, ensure, uid, todayISO, nextCustId, customerRate, waNumber,
    calcTx, fundSummary, fundCreditTotal, fundNeedExtra, purchaseAvgRate, customerSummary, customerActiveSummary, txStatusRank, sortTxByStatus, custStatusRank, sortCustRows, profitOf, profitSummary, profitCreditSummary,
    dbFingerprint, messageFor, waLink, waTypeFor, waNumbersFor, waNumberValid, campaignDateTime, customerThreeFigures,
    heldEntries, heldCredit, carryForwardLeftover, applyCarryForward, voidCarryForward, consumeHeldEntry,
    bdtForDollars, carryForwardSplit, finalizeCarriedSources, repairV270Carried, repairV273CarriedIn,
  };
});
