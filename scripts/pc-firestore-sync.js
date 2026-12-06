'use strict';
/* Campaign Management Software by Digi Bhai — PC Firestore সরাসরি সিঙ্ক (v2.3.1, Mode 2)
   =====================================================================================
   কখন চলে: PC Muse-র নির্ধারিত চক্রে, যখন অ্যাপ বন্ধ থাকে (Mode 2)।
   Mode 1 (অ্যাপ খোলা) হলে এই স্ক্রিপ্ট চলে না — তখন অ্যাপের Drive bridge-ই
   লেখে (v2.4.4-এ MCP তুলে দেওয়া হয়েছে — PC-SCHEDULE.md দেখুন)।
   একই (তারিখ, ক্যাম্পেইন)-এ এক চক্রে কখনো দুই মোড চলে না।

   কাজ: Meta Ads থেকে পড়া আজকের খরচ (PC Muse-র দেওয়া JSON ফাইল) সরাসরি
   Firestore-এ লেখা, যাতে ফোন অ্যাপ না খুললেও সিঙ্কে পেয়ে যায়, আর PC অ্যাপ
   পরের বার খুললে নিজের pull()-এ টেনে নেয়।

   Firestore লেআউট (src/sync-firebase.js-এর মতোই):
     users/{uid}/customers/{id}, users/{uid}/tx/{id}, users/{uid}/fund/{id},
     users/{uid}/meta/settings — এই স্ক্রিপ্ট শুধু users/{uid}/tx/{id} ছোঁয়।

   প্রতি আইটেমে যা হয় (সবই src/spend-import.js-এর নিয়ম মেনে):
     (a) সব customers + tx ডক পড়া হয়; (b) Page নামে মেলানো হয়
         (case-insensitive + trim — কখনো আন্দাজে নয়);
     (c) কাস্টমারের সর্বশেষ Running tx বের করা হয়;
     (d) শুধু ওই ONE tx ডক read-modify-write করা হয়: dedup নিয়ম মেনে
         spendLog-এ {date, amount, source:'mcp'} এন্ট্রি যোগ/বদল, tx.used
         ডেল্টা অনুযায়ী বদল, আর updatedAt ও _syncedAt — দুটোই এখনকার
         ISO সময় — বসিয়ে setDoc merge-এ লেখা (যাতে অ্যাপের pull()
         updatedAt >= lastPulledAt শর্তে এটা তুলে নেয়)।
     (e) Overspend গার্ড: (নতুন অঙ্ক − পুরনো এন্ট্রি, থাকলে) > remaining + 0.005
         হলে লেখা হয় না, রিপোর্টে flagged হয়। নতুন এন্ট্রিতে ডেল্টা = অঙ্ক নিজেই,
         তাই নিয়মটি তখন হুবহু "amount > remaining + 0.005"।
     (f) মেলেনি / Running tx নেই → রিপোর্টে flagged, কখনো কিছু বানানো হয় না।
     (g) fund, রেট, dollarPurchases, settings বা অন্য কোনো ডক ছোঁয়া হয় না।

   DEDUP (Mode 1-এর MCP add_daily_spend-এর সঙ্গে একই নিয়ম):
     একদিনের খরচ চেনা হয় spendLog এন্ট্রির চাবি {date, source:'mcp'}-এ।
     - একই তারিখ + একই অঙ্ক আবার এলে → duplicate, no-op (কিছু লেখা হয় না)।
     - Meta একই তারিখের অঙ্ক বদলে জানালে → DELTA-তে আপডেট: নতুন used =
       পুরনো used − পুরনো এন্ট্রির অঙ্ক + নতুন অঙ্ক; এন্ট্রির অঙ্ক বদলে যায়।
     - একই দিনের খরচ কখনো দুইবার যোগ হয় না।

   নিরাপত্তা: এই স্ক্রিপ্টে কোনো সিক্রেট নেই। Service-account কী ফাইল শুধু
   PC-তেই থাকে, --service-account বা CMSDB_SERVICE_ACCOUNT env var দিয়ে
   পথ দেওয়া হয় — ফাইলের ভেতরের কিছু কখনো চ্যাটে পেস্ট করবেন না, git-এ
   কমিট করবেন না, কোথাও পাঠাবেন না। এই কী Admin SDK দিয়ে পুরো প্রজেক্টে
   (digi-bhai-campaign) লেখার ক্ষমতা দেয় — তাই শুধু এই PC-তেই রাখুন।
   Firestore লেখা ফ্রি tier-এই হয়; Cloud Functions ব্যবহার করা হয় না বলে
   Blaze প্ল্যানের দরকার নেই।

   ব্যবহার (PC-তে, একবার: npm init -y তারপর npm install firebase-admin):
     node pc-firestore-sync.js --service-account C:\Users\Qbits\cm-software-service-account.json --email <লগইন ইমেইল> --spend spend-today.json [--date YYYY-MM-DD] [--dry-run]

   spend JSON ফাইল: [{ "page": "<Page নাম>", "amount": <ডলার> }, ...]
     — PC Muse প্রতি চক্রে Meta Ads (read-only) থেকে পড়ে এই ফাইল লেখে।
   --date না দিলে PC-র স্থানীয় আজকের তারিখ ধরা হয় (Meta রিপোর্টের
     তারিখ আলাদা হলে --date দিয়ে সেটাই দিন)।
   --dry-run দিলে কিছু লেখা হয় না, শুধু রিপোর্ট দেখায়।

   Exit code: 0 = চক্র শেষ (বাদ পড়া আইটেম থাকলেও — সেগুলো রিপোর্টেই থাকে);
   1 = Firebase/নেটওয়ার্ক/পড়ার এরর; 2 = আর্গুমেন্ট ভুল।
   ===================================================================================== */

const fs = require('fs');
const path = require('path');

const OVERSPEND_EPS = 0.005;   /* core.js-এর EPS-এর সমান */
const LOW_BALANCE_USD = 5;     /* $5 সতর্কতার সীমা (অ্যাপেই হিসাব হয়) */

function round2(n) { return Math.round((+n || 0) * 100) / 100; }

/* spend-import.js-এর normPage-এর হুবহু নিয়ম: trim + ছোট হাতের। */
function normPage(p) { return String(p == null ? '' : p).trim().toLowerCase(); }

function todayLocalISO(d) {
  const t = d || new Date();
  const y = t.getFullYear();
  const m = String(t.getMonth() + 1).padStart(2, '0');
  const day = String(t.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function isValidISODate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  const parts = String(s).split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return dt.getUTCFullYear() === parts[0] && dt.getUTCMonth() === parts[1] - 1 && dt.getUTCDate() === parts[2];
}

/* টাকার অঙ্ক: সংখ্যা হতে হবে, 0-র বেশি; সেন্টে গোল করা হয়। */
function parseAmount(v) {
  if (v == null || v === '') return NaN;
  const n = parseFloat(String(v).trim().replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? round2(n) : NaN;
}

/* core.js-এর calcTx()-এর হুবহু সূত্র: dollars = (paid − margin) / rate;
   remaining = dollars − used। শুধু পড়ার জন্য — কোনো গণিত বদলানো হয়নি। */
function calcTxRemaining(tx) {
  const paid = +tx.paid || 0;
  const pct = (+tx.marginPct || 0) / 100;
  const net = paid - paid * pct;
  const rate = +tx.rate || 0;
  const dollars = rate > 0 ? net / rate : 0;
  const used = +tx.used || 0;
  return round2(dollars - used);
}

function findCustomerByPage(customers, page) {
  const want = normPage(page);
  if (!want) return null;
  const list = customers || [];
  for (let i = 0; i < list.length; i++) {
    if (normPage(list[i].page) === want) return list[i];
  }
  return null;
}

/* কাস্টমারের সর্বশেষ Running লেনদেন (তারিখে নতুন আগে) — spend-import.js-এর
   findRunningTx-এর একই নিয়ম। Running না থাকলে null (বানানো হয় না)। */
function findRunningTx(txs, customerId) {
  let best = null;
  (txs || []).forEach(function (x) {
    if (x.customerId !== customerId || x.status !== 'Running') return;
    if (!best || String(x.date || '') > String(best.date || '')) best = x;
  });
  return best;
}

/* এই তারিখের 'mcp' এন্ট্রি (থাকলে) — dedup চাবি {date, source:'mcp'}। */
function findMcpEntry(tx, date) {
  const log = Array.isArray(tx.spendLog) ? tx.spendLog : [];
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    if (e && e.date === date && e.source === 'mcp') return e;
  }
  return null;
}

/* একটিমাত্র tx-এ একদিনের খরচ প্রয়োগ (in-memory; লেখা main()-এ)।
   ফেরত: { outcome, delta, remainingBefore, remainingAfter }
   outcome: 'added' | 'updated' | 'duplicate' | 'overspend'
   - duplicate / overspend হলে tx-এ কিছু বদলানো হয় না। */
function applySpendToTx(tx, date, amount) {
  const remainingBefore = calcTxRemaining(tx);
  const existing = findMcpEntry(tx, date);
  const oldAmount = existing ? round2(existing.amount) : 0;
  const newAmount = round2(amount);
  const delta = round2(newAmount - oldAmount);

  if (existing && round2(existing.amount) === newAmount) {
    return { outcome: 'duplicate', delta: 0, remainingBefore, remainingAfter: remainingBefore };
  }
  /* Overspend গার্ড: বাড়তি অংশ (ডেল্টা) remaining + 0.005 ছাড়ালে বাদ।
     নতুন এন্ট্রিতে ডেল্টা = অঙ্ক নিজেই। */
  if (delta > remainingBefore + OVERSPEND_EPS) {
    return { outcome: 'overspend', delta, remainingBefore, remainingAfter: remainingBefore };
  }
  if (!Array.isArray(tx.spendLog)) tx.spendLog = [];
  if (existing) {
    existing.amount = newAmount; /* ডেল্টা-আপডেট: এন্ট্রি বদলায়, নতুন যোগ হয় না */
  } else {
    tx.spendLog.push({ date, amount: newAmount, source: 'mcp' });
  }
  tx.used = round2((+tx.used || 0) + delta);
  const remainingAfter = calcTxRemaining(tx);
  return {
    outcome: existing ? 'updated' : 'added',
    delta, remainingBefore, remainingAfter
  };
}

/* spend আইটেমের তালিকা প্রক্রিয়া করা (শুদ্ধ লজিক — Firebase লাগে না)।
   একই ফাইলে একই পেইজ দুইবার থাকলে দ্বিতীয়টি স্বাভাবিকভাবে duplicate/
   ডেল্টা-আপডেট হয়, কারণ tx অবজেক্ট ক্রমান্বয়ে বদলানো হয়।
   ফেরত: { results, changedTxIds } — results-এ প্রতিটি আইটেমের outcome। */
function processSpend(customers, txs, items, date) {
  const results = [];
  const changedTxIds = new Set();
  (items || []).forEach(function (item) {
    const page = String((item && item.page) || '').trim();
    const amount = parseAmount(item && item.amount);
    const base = { page, amount: Number.isFinite(amount) ? amount : ((item && item.amount) || null) };
    if (!page || !Number.isFinite(amount)) {
      results.push(Object.assign(base, { outcome: 'invalid', reason: 'page খালি বা amount 0/অবৈধ' }));
      return;
    }
    const customer = findCustomerByPage(customers, page);
    if (!customer) {
      results.push(Object.assign(base, { outcome: 'noCustomer', reason: 'এই Page নামে কাস্টমার নেই — আন্দাজে বানানো হয়নি' }));
      return;
    }
    const tx = findRunningTx(txs, customer.id);
    if (!tx) {
      results.push(Object.assign(base, {
        outcome: 'noRunningTx', customerCode: customer.code || '', customerName: customer.name || '',
        reason: 'কাস্টমারের কোনো Running লেনদেন নেই — অ্যাপে লেনদেন বানাতে হবে'
      }));
      return;
    }
    const r = applySpendToTx(tx, date, amount);
    const rec = Object.assign(base, {
      outcome: r.outcome, customerCode: customer.code || '', customerName: customer.name || '',
      txId: tx.id, delta: r.delta,
      remainingBefore: r.remainingBefore, remainingAfter: r.remainingAfter,
      newlyBelow5: r.remainingBefore >= LOW_BALANCE_USD && r.remainingAfter < LOW_BALANCE_USD
    });
    if (r.outcome === 'added') rec.note = 'নতুন খরচ লেখা হয়েছে';
    else if (r.outcome === 'updated') rec.note = 'Meta অঙ্ক বদলেছে — ডেল্টা ' + (r.delta >= 0 ? '+' : '') + r.delta + ' $ প্রয়োগ হয়েছে';
    else if (r.outcome === 'duplicate') rec.note = 'একই তারিখ + একই অঙ্ক আগেই আছে — কিছু লেখা হয়নি';
    else if (r.outcome === 'overspend') rec.note = 'অবশিষ্ট ' + r.remainingBefore + ' $ — অঙ্ক বেশি, লেখা হয়নি (allowOverspend এই স্ক্রিপ্টে নেই)';
    if (r.outcome === 'added' || r.outcome === 'updated') changedTxIds.add(tx.id);
    results.push(rec);
  });
  return { results, changedTxIds: Array.from(changedTxIds) };
}

/* ---------- CLI ---------- */

function printHelp() {
  console.log([
    'ব্যবহার:',
    '  node pc-firestore-sync.js --service-account <key.json-এর পথ> --email <লগইন ইমেইল> --spend <spend.json> [--date YYYY-MM-DD] [--dry-run]',
    '',
    '  --service-account : service-account JSON ফাইলের পথ (বা env var CMSDB_SERVICE_ACCOUNT)',
    '  --email           : অ্যাপে লগইন করা ইমেইল (uid বের করতে ব্যবহৃত হয়)',
    '  --spend           : spend JSON ফাইল: [{ "page": "<Page নাম>", "amount": <ডলার> }, ...]',
    '  --date            : খরচের তারিখ, YYYY-MM-DD (না দিলে PC-র স্থানীয় আজকের তারিখ)',
    '  --dry-run         : কিছু লেখা হবে না, শুধু রিপোর্ট দেখাবে',
    ''
  ].join('\n'));
}

function parseArgs(argv) {
  const out = { date: '', dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--service-account') out.serviceAccount = argv[++i];
    else if (a === '--email') out.email = argv[++i];
    else if (a === '--spend') out.spend = argv[++i];
    else if (a === '--date') out.date = argv[++i];
    else if (a.startsWith('--service-account=')) out.serviceAccount = a.slice('--service-account='.length);
    else if (a.startsWith('--email=')) out.email = a.slice('--email='.length);
    else if (a.startsWith('--spend=')) out.spend = a.slice('--spend='.length);
    else if (a.startsWith('--date=')) out.date = a.slice('--date='.length);
    else throw new Error('অচেনা আর্গুমেন্ট: ' + a);
  }
  return out;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error('ভুল: ' + e.message);
    printHelp();
    process.exitCode = 2;
    return;
  }
  if (args.help) { printHelp(); return; }
  const serviceAccountPath = args.serviceAccount || process.env.CMSDB_SERVICE_ACCOUNT || '';
  const email = String(args.email || '').trim();
  const spendPath = args.spend || '';
  const date = args.date ? String(args.date).trim() : todayLocalISO();
  if (!serviceAccountPath) {
    console.error('ভুল: service-account ফাইলের পথ দিন (--service-account) বা CMSDB_SERVICE_ACCOUNT env var বসান।');
    console.error('ফাইলটি শুধু এই PC-তেই রাখুন — এর ভেতরের কিছু কখনো চ্যাটে পেস্ট করবেন না, git-এ কমিট করবেন না।');
    process.exitCode = 2;
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('ভুল: সঠিক লগইন ইমেইল দিন (--email)।');
    process.exitCode = 2;
    return;
  }
  if (!spendPath) {
    console.error('ভুল: spend JSON ফাইলের পথ দিন (--spend)। ফরম্যাট: [{ "page": "<Page নাম>", "amount": <ডলার> }, ...]');
    process.exitCode = 2;
    return;
  }
  if (!isValidISODate(date)) {
    console.error('ভুল: তারিখ YYYY-MM-DD আকারে দিন (যেমন 2026-12-05)। পেয়েছি: ' + date);
    process.exitCode = 2;
    return;
  }
  let items;
  try {
    const raw = fs.readFileSync(spendPath, 'utf8');
    items = JSON.parse(raw);
    if (!Array.isArray(items)) throw new Error('spend ফাইলে অ্যারে থাকতে হবে: [{page, amount}, ...]');
  } catch (e) {
    console.error('ভুল: spend ফাইল পড়া যায়নি (' + spendPath + '): ' + e.message);
    process.exitCode = 2;
    return;
  }
  if (!fs.existsSync(serviceAccountPath)) {
    console.error('ভুল: service-account ফাইল পাওয়া যায়নি: ' + serviceAccountPath);
    console.error('Firebase Console → Project settings → Service accounts থেকে Generate new private key করে ফাইলটি এই PC-তে রাখুন।');
    process.exitCode = 2;
    return;
  }

  let admin;
  try {
    admin = require('firebase-admin'); /* দেরিতে লোড: শুদ্ধ লজিক টেস্টে firebase-admin লাগে না */
  } catch (e) {
    console.error('ভুল: firebase-admin পাওয়া যায়নি। স্ক্রিপ্টের ফোল্ডারে একবার চালান: npm install firebase-admin');
    process.exitCode = 1;
    return;
  }

  const nowISO = new Date().toISOString();
  try {
    admin.initializeApp({ credential: admin.credential.cert(serviceAccountPath) });
    const user = await admin.auth().getUserByEmail(email);
    const uid = user.uid;
    const db = admin.firestore();
    const base = db.collection('users').doc(uid);
    const [custSnap, txSnap] = await Promise.all([
      base.collection('customers').get(),
      base.collection('tx').get()
    ]);
    const customers = [];
    custSnap.forEach(d => customers.push(Object.assign({ id: d.id }, d.data())));
    const txs = [];
    txSnap.forEach(d => txs.push(Object.assign({ id: d.id }, d.data())));

    const { results, changedTxIds } = processSpend(customers, txs, items, date);

    if (!args.dryRun && changedTxIds.length) {
      /* শুধু বদলানো tx ডকগুলোই লেখা হয় — fund/রেট/settings কিছু নয়।
         setDoc merge: শুধু এই ফিল্ডগুলো বদলায়, বাকি সব আগের মতো থাকে। */
      const batch = db.batch();
      changedTxIds.forEach(function (id) {
        const tx = txs.find(t => t.id === id);
        batch.set(base.collection('tx').doc(id), {
          spendLog: tx.spendLog || [],
          used: round2(+tx.used || 0),
          updatedAt: nowISO,
          _syncedAt: nowISO
        }, { merge: true });
      });
      await batch.commit();
    }

    const counts = { added: 0, updated: 0, duplicate: 0, overspend: 0, noCustomer: 0, noRunningTx: 0, invalid: 0 };
    results.forEach(r => { if (counts[r.outcome] !== undefined) counts[r.outcome]++; });
    const newlyBelow5 = results
      .filter(r => r.newlyBelow5)
      .map(r => ({ page: r.page, customerCode: r.customerCode, customerName: r.customerName, remainingAfter: r.remainingAfter }));
    const summary = {
      date, dryRun: !!args.dryRun, mode: 'firestore-direct (Mode 2 — অ্যাপ বন্ধ)',
      total: results.length, counts,
      writtenTxCount: args.dryRun ? 0 : changedTxIds.length,
      newlyBelow5, results
    };

    console.log('— চক্রের রিপোর্ট (' + date + ') — Mode 2: Firestore সরাসরি' + (args.dryRun ? ' [DRY RUN — কিছু লেখা হয়নি]' : ''));
    console.log('মোট আইটেম: ' + results.length + ' | নতুন লেখা: ' + counts.added + ' | ডেল্টা-আপডেট: ' + counts.updated +
      ' | ডুপ্লিকেট (বাদ): ' + counts.duplicate + ' | Overspend (বাদ): ' + counts.overspend +
      ' | কাস্টমার মেলেনি: ' + counts.noCustomer + ' | Running লেনদেন নেই: ' + counts.noRunningTx +
      ' | অবৈধ: ' + counts.invalid);
    console.log('লেখা tx ডক: ' + summary.writtenTxCount);
    if (newlyBelow5.length) {
      console.log('নতুন $5-এর নিচে: ' + newlyBelow5.map(c => (c.customerName || c.page) + ' (' + c.customerCode + ', অবশিষ্ট $' + c.remainingAfter + ')').join('; '));
      console.log('  (সতর্কতা + WhatsApp মেসেজ অ্যাপেই তৈরি হবে — এই স্ক্রিপ্ট মেসেজ পাঠায় না।)');
    } else {
      console.log('নতুন $5-এর নিচে: কেউ নেই');
    }
    results.forEach(r => {
      console.log('  - ' + r.page + ' $' + r.amount + ' → ' + r.outcome +
        (r.customerCode ? ' [' + r.customerCode + ']' : '') +
        (r.remainingAfter !== undefined ? ' (অবশিষ্ট $' + r.remainingAfter + ')' : '') +
        (r.note ? ' — ' + r.note : ''));
    });
    console.log('--- JSON ---');
    console.log(JSON.stringify(summary, null, 2));
  } catch (e) {
    if (e && e.code === 'auth/user-not-found') {
      console.error('ভুল: এই ইমেইলে কোনো Firebase ব্যবহারকারী নেই: ' + email + ' — অ্যাপে যে ইমেইলে লগইন করেন, সেটাই দিন।');
    } else {
      console.error('ভুল: Firestore লেখা/পড়া ব্যর্থ: ' + (e && e.message ? e.message : String(e)));
    }
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch(function (e) {
    console.error('ভুল: ' + (e && e.message ? e.message : String(e)));
    process.exitCode = 1;
  });
}

module.exports = {
  OVERSPEND_EPS, LOW_BALANCE_USD,
  round2, normPage, todayLocalISO, isValidISODate, parseAmount,
  calcTxRemaining, findCustomerByPage, findRunningTx, findMcpEntry,
  applySpendToTx, processSpend
};
