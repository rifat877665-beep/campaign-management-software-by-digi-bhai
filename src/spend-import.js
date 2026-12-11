'use strict';
/* Campaign Management Software by Digi Bhai — তারিখ-সহ খরচের নির্ধারিত লেখা
   (v2.3.0 Phase 3 — H2 থেকে; v2.4.6-এ CSV ফাইল-ইমপোর্ট তুলে দেওয়া হয়েছে)
   শুধু pure লজিক, কোনো DOM, কোনো Firebase, কোনো গণিতের সূত্র এখানে নেই।
   - Drive bridge (add_daily_spend) আর scripts/pc-firestore-sync.js এখান
     দিয়েই খরচ লেখে: applyDatedSpend।
   - Idempotent: date + source-এ dedup — একই দিনের একই উৎসের খরচ দুইবার
     যোগ হয় না; Meta অঙ্ক বদলালে ডেল্টা দিয়ে শুধরে নেওয়া হয়।
   - তারিখ-সহ খরচ tx.spendLog-এ জমে ([{date, amount, source}]) —
     report.js-এর datedSpendEvents() হুক ঠিক এই আকারই পড়ে, তাই
     days-left কাজ করে। একই সঙ্গে tx.used-ও বাড়ে — মোট টাকা আর
     তারিখের লগ একমত থাকে।
   - FUND IS MANUAL ALWAYS: এখানে শুধু SPEND যোগ হয়; ফান্ড, রেট বা
     ডলার কেনার লগ কখনো ছোঁয় না। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SpendImport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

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
     যোগ হয়; Running না থাকলে সারিটি ইমপোর্ট হয় না (নীরবে বানানো হয় না)।
     Phase 2: legacy-page mode only. In dual mode the bridge requires
     exactly ONE eligible campaign (never "latest wins"); in
     meta-id-only mode Page matching is rejected to unmatched review. */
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
  /* Phase 2: optional meta identity {metaCampaignId, metaAdAccountId,
     campaignId} — dedup identity becomes date+source+Meta ID+account,
     and the spendLog entry is stamped bindingVersion:2. A legacy
     {date, source} entry (no Meta ID) for the same date/source is the
     previous daily total for the first Meta-ID write: it is upgraded
     in place, never double-added (spec §6.3 / map §1.3). Without meta
     the legacy behaviour is byte-for-byte the old path. */
  function applyDatedSpend(tx, date, amount, source, meta) {
    var d = String(date || '').slice(0, 10);
    var amt = Math.round((+amount || 0) * 100) / 100;
    var src = String(source || 'mcp');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !(amt > 0)) {
      return { applied: false, duplicate: false, delta: 0, used: Math.round(((tx && +tx.used) || 0) * 100) / 100, error: 'invalid' };
    }
    if (!tx || typeof tx !== 'object') return { applied: false, duplicate: false, delta: 0, used: 0, error: 'invalid' };
    if (!Array.isArray(tx.spendLog)) tx.spendLog = [];
    var metaId = meta && meta.metaCampaignId != null ? String(meta.metaCampaignId).trim() : '';
    var acctId = meta && meta.metaAdAccountId != null ? String(meta.metaAdAccountId).trim() : '';
    var prev = null, legacyPrev = null;
    tx.spendLog.forEach(function (e) {
      if (!e || e.date !== d || String(e.source || '') !== src) return;
      if (!metaId) { prev = e; return; }
      if (String(e.metaCampaignId || '').trim() === metaId && String(e.metaAdAccountId || '').trim() === acctId) prev = e;
      else if (!String(e.metaCampaignId || '').trim()) legacyPrev = e;
    });
    if (metaId && !prev && legacyPrev) {
      legacyPrev.metaCampaignId = metaId;
      legacyPrev.metaAdAccountId = acctId;
      if (meta.campaignId) legacyPrev.campaignId = String(meta.campaignId);
      legacyPrev.bindingVersion = 2;
      prev = legacyPrev;
    }
    if (prev) {
      if (+prev.amount === amt) {
        return { applied: false, duplicate: true, delta: 0, used: Math.round(((+tx.used || 0)) * 100) / 100 };
      }
      var delta = Math.round((amt - (+prev.amount || 0)) * 100) / 100;
      prev.amount = amt;
      tx.used = Math.round(((+tx.used || 0) + delta) * 100) / 100;
      return { applied: true, duplicate: false, delta: delta, used: tx.used };
    }
    var entry = { date: d, amount: amt, source: src };
    if (metaId) {
      entry.metaCampaignId = metaId;
      entry.metaAdAccountId = acctId;
      if (meta.campaignId) entry.campaignId = String(meta.campaignId);
      entry.bindingVersion = 2;
    }
    tx.spendLog.push(entry);
    tx.used = Math.round(((+tx.used || 0) + amt) * 100) / 100;
    return { applied: true, duplicate: false, delta: amt, used: tx.used };
  }

  /* dedup চাবি: কাস্টমার + তারিখ + অঙ্ক। আগের ইমপোর্টের spendLog-এ
     থাকলে, বা একই ফাইলের ভেতরে দুইবার থাকলে — দ্বিতীয়টি ডুপ্লিকেট। */
  /* Optional meta identity: when supplied, the event must carry the
     same Meta Campaign ID + ad account (exact string match) — a legacy
     Page entry for the same date/amount is NOT the same event. */
  function hasSpendEvent(db, customerId, date, amount, meta) {
    var found = false;
    var metaId = meta && meta.metaCampaignId != null ? String(meta.metaCampaignId).trim() : '';
    var acctId = meta && meta.metaAdAccountId != null ? String(meta.metaAdAccountId).trim() : '';
    ((db && db.tx) || []).forEach(function (x) {
      if (x.customerId !== customerId) return;
      (x.spendLog || []).forEach(function (e) {
        if (!e || e.date !== date || +e.amount !== +amount) return;
        if (metaId && (String(e.metaCampaignId || '').trim() !== metaId || String(e.metaAdAccountId || '').trim() !== acctId)) return;
        found = true;
      });
    });
    return found;
  }

  return {
    findCustomerByPage: findCustomerByPage, findRunningTx: findRunningTx,
    hasSpendEvent: hasSpendEvent,
    applyDatedSpend: applyDatedSpend
  };
});
