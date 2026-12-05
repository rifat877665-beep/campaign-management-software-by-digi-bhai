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
    complete: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইনটি সম্পন্ন হয়েছে। মোট প্রাপ্ত ${received}, ব্যবহৃত ${used}। ধন্যবাদ।",
    payment: "আসসালামু আলাইকুম {name}, আপনার পেমেন্ট পেয়েছি — ধন্যবাদ। আপনার '{page}' পেইজের ক্যাম্পেইনের অবশিষ্ট ব্যালেন্স এখন ${remaining}।",
    /* v2.3.0 Phase 3 (W1): 7th template - campaign started.
       Text only; no maths changed. {date} {time} come from the
       messageFor map below (from the campaign record). */
    started: "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইনটি চালু হয়েছে — {date} {time}। আশা করি আপনার ক্যাম্পেইনটি খুব ভালো রেজাল্ট করবে। শুভকামনা রইলো! ধন্যবাদ।"
  };

  const STATUS_BN = {
    'Active': 'সক্রিয়', 'Running': 'চলমান', 'Completed': 'সম্পন্ন', 'Pending': 'পেন্ডিং',
    'Due': 'বকেয়া', 'Settled': 'সমন্বিত', 'Running with Due': 'চলমান (বকেয়াসহ)', 'New': 'নতুন'
  };

  function defaultDb() {
    return {
      version: 1,
      settings: {
        baseRate: 136.5, marginPct: 23, lowFundUsd: 50, lowBalanceUsd: 5,
        ownerName: 'এম হক মান্না', theme: 'light', templates: { ...DEFAULT_TEMPLATES }
      },
      customers: [], tx: [], fund: [], dollarPurchases: []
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

  /* একটি লেনদেনের হিসাব। marginPct ও rate লেনদেনের সময়ের মান ধরে রাখা হয়। */
  function calcTx(tx) {
    const paid = +tx.paid || 0;
    const pct = (+tx.marginPct || 0) / 100;
    const marginCost = paid * pct;
    const net = paid - marginCost;
    const rate = +tx.rate || 0;
    const dollars = rate > 0 ? net / rate : 0;
    const used = +tx.used || 0;
    const remaining = dollars - used;
    let status;
    if (remaining < -EPS) status = 'Due';
    else if (!tx.status || tx.status === 'Running') status = 'Active';
    else status = tx.status;
    const perDollarCommission = dollars > 0 ? marginCost / dollars : 0;
    return { paid, marginCost, net, rate, dollars, used, remaining, status, perDollarCommission };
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
    let paid = 0, received = 0, used = 0, margin = 0, running = 0, pending = 0;
    for (const t of txs) {
      const k = calcTx(t);
      paid += k.paid; received += k.dollars; used += k.used; margin += k.marginCost;
      if (t.status === 'Running') running++;
      if (t.status === 'Pending') pending++;
    }
    const remaining = received - used;
    let status;
    if (!txs.length) status = 'New';
    else if (remaining < -EPS) status = running ? 'Running with Due' : 'Due';
    else if (Math.abs(remaining) <= EPS) status = 'Settled';
    else if (running) status = 'Active';
    else if (pending) status = 'Pending';
    else status = 'Active';
    const rate = customerRate(db.settings);
    return { count: txs.length, paid, received, used, remaining, margin, status, dueBdt: remaining < -EPS ? -remaining * rate : 0 };
  }

  function profitOf(db, txs) {
    const f = fundSummary(db);
    let paid = 0, margin = 0, dollars = 0, used = 0;
    for (const t of txs) {
      const k = calcTx(t);
      paid += k.paid; margin += k.marginCost; dollars += k.dollars; used += k.used;
    }
    const estCost = dollars * f.avgRate;
    return { paid, margin, dollars, used, estCost, estProfit: paid - estCost, avgRate: f.avgRate };
  }

  function monthly(db, n) {
    const now = new Date();
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      const txs = db.tx.filter(t => (t.date || '').slice(0, 7) === key);
      const p = profitOf(db, txs);
      out.push({ key, paid: p.paid, profit: p.estProfit, margin: p.margin, count: txs.length });
    }
    return out;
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
      received: f2(s.received), used: f2(s.used), remaining: f2(s.remaining),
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

  /* ---------- Google Sheet/Excel থেকে ইমপোর্ট ---------- */
  function toISODate(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number') {
      const d = new Date(Math.round((v - 25569) * 86400000));
      return d.toISOString().slice(0, 10);
    }
    if (v instanceof Date) {
      return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    }
    const s = String(v).trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/.exec(s);
    if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return '';
  }
  const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : NaN; };
  const str = v => (v == null ? '' : String(v).trim());

  function parseLegacy(sheets) {
    const warnings = [];
    const out = { settings: {}, customers: [], tx: [], fund: [], warnings };
    const dash = sheets.dashboard || [];
    const base = num(dash[8] && dash[8][1]); const mg = num(dash[8] && dash[8][5]);
    if (base > 0) out.settings.baseRate = base;
    if (mg >= 0 && mg < 1) out.settings.marginPct = Math.round(mg * 10000) / 100;
    const marginDefault = out.settings.marginPct != null ? out.settings.marginPct : 23;
    const baseDefault = out.settings.baseRate != null ? out.settings.baseRate : 136.5;

    const byName = new Map();
    (sheets.customers || []).slice(4).forEach(r => {
      const name = str(r[2]); if (!name) return;
      const c = { id: uid(), code: str(r[1]), name, page: str(r[3]), phone: str(r[4]).replace(/^'+/, '') };
      if (str(r[3]).toLowerCase() === 'non') c.page = '';
      out.customers.push(c); byName.set(name.toLowerCase(), c);
    });
    const ensureCust = (name, page) => {
      let c = byName.get(name.toLowerCase());
      if (!c) { c = { id: uid(), code: '', name, page: page || '', phone: '' }; out.customers.push(c); byName.set(name.toLowerCase(), c); warnings.push('কাস্টমার লিস্টে ছিল না, নতুন যোগ হয়েছে: ' + name); }
      return c;
    };
    (sheets.tracker || []).slice(4).forEach(r => {
      const name = str(r[2]); const paid = num(r[4]);
      if (!name || !(paid > 0)) return;
      const c = ensureCust(name, str(r[3]));
      const fm = num(r[5]);
      const pct = fm >= 0 && paid > 0 ? Math.round((fm / paid) * 10000) / 100 : marginDefault;
      const rate = num(r[7]);
      const st = str(r[11]);
      out.tx.push({
        id: uid(), date: toISODate(r[1]) || todayISO(), customerId: c.id,
        page: (str(r[3]).toLowerCase() === 'non' ? '' : str(r[3])) || c.page,
        paid, marginPct: pct, rate: rate > 0 ? rate : baseDefault,
        used: isFinite(num(r[9])) ? num(r[9]) : 0,
        status: ['Running', 'Completed', 'Pending', 'Due'].includes(st) ? st : 'Running',
        note: str(r[13])
      });
    });
    (sheets.fund || []).slice(7).forEach(r => {
      const usd = num(r[4]); const rate = num(r[3]);
      if (!(usd > 0) || !(rate > 0)) return;
      out.fund.push({ id: uid(), date: toISODate(r[1]) || todayISO(), source: str(r[2]), rate, usd, note: str(r[6]) });
    });
    // কাস্টমার আইডি পূরণ
    const tmp = { customers: [] };
    out.customers.forEach(c => { if (!c.code) { c.code = nextCustId(tmp); } tmp.customers.push(c); });
    return out;
  }

  function mergeImport(db, parsed, mode) {
    if (mode === 'replace') {
      const nd = defaultDb();
      nd.settings = Object.assign(nd.settings, db.settings, parsed.settings);
      nd.customers = parsed.customers; nd.tx = parsed.tx; nd.fund = parsed.fund;
      /* v2.3.0 Phase 1 (Q2): পুরনো স্প্রেডশিট ইমপোর্টে ডলার কেনার লগ
         থাকে না — replace-এও লগটি মুছে যাবে না (নইলে নীরবে ডাটা হারাত)। */
      nd.dollarPurchases = (db.dollarPurchases || []).slice();
      return ensure(nd);
    }
    const idMap = new Map();
    for (const c of parsed.customers) {
      const ex = db.customers.find(x => x.name.toLowerCase() === c.name.toLowerCase());
      if (ex) idMap.set(c.id, ex.id);
      else { const nc = { ...c, code: nextCustId(db) }; db.customers.push(nc); idMap.set(c.id, nc.id); }
    }
    for (const t of parsed.tx) db.tx.push({ ...t, customerId: idMap.get(t.customerId) || t.customerId });
    for (const f of parsed.fund) db.fund.push(f);
    return db;
  }

  return {
    EPS, STATUS_BN, DEFAULT_TEMPLATES, defaultDb, ensure, uid, todayISO, nextCustId, customerRate, waNumber,
    calcTx, fundSummary, purchaseAvgRate, customerSummary, profitOf, monthly, messageFor, waLink, campaignDateTime, toISODate, parseLegacy, mergeImport
  };
});
