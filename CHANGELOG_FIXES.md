# CHANGELOG_FIXES.md — v2.7.5 (অটো-স্ক্রল + ফান্ড ট্যাব + সিগনেচার-সিল + Dashboard Need এক হিসাব)

## v2.8.8 — Sync conflict জরুরি fix: pending আটকে থাকা শেষ (12 Dec 2026)

**আগের সংস্করণ:** v2.8.7। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **সংস্করণ সর্বত্র:** 2.8.8 / Android versionCode 50 (কোনো build marker নেই)।

- **Sync error fix:** একই append-only record PC+phone দুই ডিভাইসে তৈরি হলে metadata (actor/সময়/totalBefore/payloadHash) আলাদা হলেও টাকার হিসাব এক হলে এখন একই record বলে মিলিয়ে নেওয়া হয় — pending আটকে থাকে না।
- টাকার অঙ্ক সত্যিই আলাদা হলে record-টি review-এর জন্য রাখা হয় (দুই copy-ই সংরক্ষিত, cloud-এর হিসাব বদলায় না), কিন্তু পুরো sync আটকায় না এবং pending clear হয়।
- হিসাব/UI বদলায়নি। Portable build নেই।

---

> **শাখা:** `dev/v2.7.5` (ভিত্তি `dev/v2.7.4` `fc6876a`)। **কোড কমিট:** `882874e`। **সংস্করণ সর্বত্র:** 2.7.5 / Android versionCode 39। **GitHub-এ push করা হয়নি, Release বানানো হয়নি** — ব্যবহারকারীর অনুমতি ছাড়া হবে না।

## ১. অটো-স্ক্রল — মূল কারণ ও ফিক্স (`src/app.js`, `src/drive-bridge.js`)

- কারণ: `doSync()` প্রতিটি সফল সিঙ্কের পর শর্তহীন `render()` করত; `scheduleSync()` প্রতিটি commit ও Bridge কমান্ডের পর চলত; Firestore-এর নিজের লেখার echo-তেও `handleRemoteRows()` শর্তহীন render করত। `render()` শুধু `#view`-র স্ক্রল রাখত — ভেতরের `.tablewrap`/`.list-scroll`/`.recent-scroll` প্রতিবার উপরে ফিরত। Bridge ব্যাকলগে (~৭ সেকেন্ড/কমান্ড) এটাই ছিল টানা স্ক্রল/লাফ।
- ফিক্স: ডেটা-ফিঙ্গারপ্রিন্ট বদলালেই কেবল render; `backgroundRender()` খোলা মোডালের পেছনে অপেক্ষা করে (`closeModal`-এ flush); Bridge চক্রে ফিঙ্গারপ্রিন্ট বদলালেই render; `render()` ভেতরের স্ক্রলারগুলোর অবস্থান রাখে; audit তালিকার স্ক্রলও থাকে।
- `handleRemoteRows`-এ `fundCredit` ছিল না — Credit এন্ট্রির realtime echo-তে TypeError হতো; যোগ করা হয়েছে + অজানা type-এ সুরক্ষা।
- Bridge কমান্ড-ফাইল মোছায় 404 (অন্য ডিভাইস আগেই মুছেছে) এখন সফল ধরা হয় — অডিটে অকারণ এরর/duplicate শব্দ নেই।
- মোডাল সেভে unchecked radio-ও গোনা হতো — শেষ radio সবসময় জিতত (Debit সেভ Credit হয়ে যেত); ঠিক করা হয়েছে, smoke-এ প্রমাণিত।

## ২. ফোনে ফান্ড ট্যাব + PC সেগমেন্টেড বাছাই (`src/app.js`, `src/styles.css`)

- ফান্ড পাতায় বড় পরিষ্কার `.fund-tabs` (52–54px, গ্রেডিয়েন্ট active, সংখ্যা-ব্যাজ, ＋/− আইকন); নিচের নেভিগেশন ৫টাই। PC ফর্মে প্রিমিয়াম `.seg` সেগমেন্টেড কন্ট্রোল (গ্রেডিয়েন্ট active, ＋ সবুজ / − লাল চিপ, 54–56px); লুকানো radio-তে আগের সেভ-লজিকই।
- **v2.7.4 APK-তে বাসি ওয়েব-অ্যাসেট:** manifest 38/2.7.4 হলেও `assets/public/`-এ 2.7.3-র JS ছিল (cap sync ছাড়া প্যাকেজিং) — তাই ফোনে নতুন UI/সংস্করণ দেখায়নি। v2.7.5-এ `npx cap sync android`-এর পর APK বানানো এবং তৈরি APK-র ভেতরের ফাইলে `APP_VERSION '2.7.5'`/code 39 + নতুন মার্কার যাচাই করা।

## ৩. রসিদের সিল = সিগনেচার+সিল (`Sil.png`)

`src/assets/receipt-seal.png` এখন ব্যবহারকারীর দেওয়া `Sil.png`-এর হুবহু কপি (400×178, SHA-256 `24cb40fd…9e80`); `.rc-sign img` সর্বোচ্চ 92×264px (স্ক্রিন + PDF), data-URL ডাউনস্কেল 480px। Settings override + "সিল নেই" আগের মতোই।

## ৪. Dashboard Need = Fund Need Balance

Dashboard-এর পুরনো `loaded − মোট দেওয়া ডলার` সূত্র সরিয়ে `C.fundNeedExtra(db)` বসানো হয়েছে — ফান্ড পাতার সঙ্গে হুবহু একই সংখ্যা (খরচ/Creditসহ)। `core.js` গণিত অপরিবর্তিত (test 275.12)।

## পরীক্ষা

`npm test` 441 PASS, 0 FAIL (নতুন `test/review-fixes-275.test.js`, 12টি চেক); headless smoke 279/279 × 2 (src + asar), 0 JS console এরর; PC exe আইকন 48px/256px পিক্সেল-হুবহু; APK badging 39/2.7.5, একই debug keystore। আসল ডিভাইস যাচাই বাকি।

---

# CHANGELOG_FIXES.md — v2.7.4 (ফান্ড লেনদেন — খরচ/Credit + Need/Extra + রসিদের লোগো-সিল ভেতরে বসানো)

> **শাখা:** `dev/v2.7.4` (ভিত্তি `dev/v2.7.3` `d113f92`)। **কোড কমিট:** `85c5d69` (৩৮টি ফাইল, +1155/−384)। **সংস্করণ সর্বত্র:** 2.7.4 / Android versionCode 38। **GitHub-এ push করা হয়নি, Release বানানো হয়নি** — ব্যবহারকারীর অনুমতি ছাড়া হবে না। v2.7.3 রিলিজ হবে না — v2.7.4 সেটাকে supersede করে।

## ১. ফান্ড Credit (খরচ) — নতুন রেকর্ডের ধরন (`src/core.js`, `src/app.js`)

- `db.fundCredit` — নতুন অ্যারে; প্রতিটি এন্ট্রি: id, amountUsd (>0), date, purpose, note, createdAt, deviceId। `Core.ensure` এন্ট্রি normalize করে (amount ≤ 0 বাদ)।
- `Core.fundCreditTotal(db)` — মোট খরচ; `fundSummary` এখন `credit` ফেরায় আর `remaining = loaded − used − credit` (credit $0 হলে আগের হিসাবের সঙ্গে হুবহু একই)। `Core.fundNeedExtra(db)` — `{customerRemaining, need, extra}`; need = max(0, মোট কাস্টমার-বাকি − ফান্ড-বাকি), extra = max(0, ফান্ড-বাকি − মোট কাস্টমার-বাকি)। Additional Profit আলাদাভাবে যোগ করা হয় না — সেটা Completed ক্যাম্পেইন থেকে ফান্ডের বাকিতে এমনিতেই আছে (দুইবার গোনা হয় না)।
- ফান্ডের পাতা (`viewFund`): Total Loaded / Total Used / Remaining Balance-এর সঙ্গে Need Balance কার্ড (শুধু need > 0 হলে) আর Extra Balance কার্ড (শুধু extra > 0 হলে); Remaining কার্ডে credit > 0 হলে খরচের সাব-লাইন। ফান্ডের ভেতরে "ফান্ড লোড" / "ক্রেডিট (খরচ)" টগল — নতুন নিচের ট্যাব নেই।
- ফর্ম (`fundTxnForm`): নতুন এন্ট্রিতে ওপরে Debit/Credit রেডিও (এডিটে লক); Debit = আগের লোড ফিল্ড (ডলার, রেট, তারিখ, সোর্স, নোট); Credit = তারিখ/amountUsd/purpose (datalist: কার্ড ফি / হারানো / ডিক্লাইন ফি)/নোট — রেটের ঘর নেই। Credit সেভে amount > 0 + purpose যাচাই, audit `fund.credit.add/edit`; মুছতে `Sync.markDeleted` + audit `fund.credit.delete`।

## ২. "Bought ($)" তুলে দেওয়া (`src/core.js`, `src/app.js`, `src/i18n.js`)

প্রফিট ক্যাম্পেইনে ডলার দেওয়ার সময়ই আলাদা হয়ে প্রফিটে চলে যায় (ব্যবহারকারীর ব্যাখ্যা, ১১ ডিসেম্বর) — তাই লোডের ফর্মে Bought ($) লেখার দরকার নেই। `profitLoadSuggestion` / `profitAppliedAmount` (সংজ্ঞা + export) সরানো হয়েছে; `profitSummary` / `profitCreditSummary` অপরিবর্তিত — পুরনো fund এন্ট্রির `profitApplied` ডেটা ছোঁয়া হয়নি। Debit-এ এখন পুরো amount-ই ফান্ডে যোগ হয়। i18n থেকে `fund.boughtLabel`, `fund.creditAvailable`, `fund.creditHint`, `fund.creditCoversAll`, `fund.creditZero`, `fund.creditZeroBought`, `audit.act.fund.load` সরানো হয়েছে; `fund.new`/`fund.newShort` এখন "ফান্ড লেনদেন" / "Fund Transaction"।

## ৩. সিঙ্ক + মুছে ফেলা — merge-এ ঠিকভাবে যায় (`src/sync.js`, `src/sync-firebase.js`, `src/bridge-commands.js`)

- `fundCredit` এখন `COLLECTIONS`-এ (mergeDb/pendingChanges/queueAll জেনেরিক) — ফোন↔PC Firestore সিঙ্ক, `.itcb` ব্যাকআপে পুরো db যায় বলে রিস্টোরেও থাকে।
- মুছে ফেলা v2.7.3-র প্যাটার্নেই: `Sync.markDeleted` tombstone লেখে + push `deleteDoc` করে আর tombstone ডকুমেন্ট লেখে — bare JS `delete` কখনো ব্যবহার করা হয় না (v2.7.3 carriedIn শিক্ষা)।
- Bridge কমান্ড ৩টি নতুন kind: `add_fund_credit` / `update_fund_credit` / `delete_fund_credit` — মোট kind ১৪ → **১৭**; `execGetData`-তে `fundCredit` + count ফেরে। DRIVE-BRIDGE.md §৩.১৬–৩.১৮ নতুন, Complete §৩.১৯।

## ৪. রসিদের লোগো + সিল — build-এর ভেতরে বসানো (§৮, `src/app.js`, `src/assets/`)

সমস্যা: রসিদের সিগনেচার/লোগো আপডেট/রি-ইনস্টলে হারিয়ে যেত। সমাধান: দুটোই build-এর ভেতরে বসানো (PC + Android — electron-builder `files`-এ `src/**/*`, Capacitor `webDir` = `src`)।

- **সিল** (`src/assets/receipt-seal.png`, 757×757, 289,914 বাইট): `1__3.png` (1879×837) থেকে শুধু ডানদিকের গোল সিলটা — বৃত্ত-ফিট crop x[1046,1802] y[53,808], কেন্দ্র (1424.3, 430.6), r=377.7; বৃত্তের বাইরের নীল পিক্সেল মাস্ক করে সরানো হয়েছে (সিগনেচারের দাগ যাতে না আসে) — মাস্কের পর বাইরে ০টি, ভেতরে 203,689টি নীল পিক্সেল; স্বচ্ছ কোণা। বাঁয়ের সিগনেচারের লেখা ব্যবহার করা হয়নি (ব্যবহারকারী নিশ্চিত করেছেন সিগনেচার ফাঁকা)। রিংয়ের বাঁ কিনারায় একটা ছোট দাগ ভেতরে রয়ে গেছে (সরাতে গেলে রিং ভাঙে; চোখে প্রায় পড়ে না)।
- **লোগো** (`src/assets/receipt-logo.png`, 11,022 বাইট): `logo_digibhai-03.png`-এর হুবহু কপি (`cmp` যাচাই)। ⚠️ **ফ্ল্যাগ:** এই wordmark-এর দুই পাশ ছবির কিনারায় কাটা ("D" বাঁয়ে, শেষ "I" ডানে — content bbox x 0–623, y 1–153)। লোগো কখনো আঁকা হয় না বলে যেমন দেওয়া হয়েছে তেমনই বসানো হয়েছে; পরিষ্কার পুরো wordmark পেলে বদলে দেওয়া যাবে।
- **ডিফল্ট আচরণ:** `invoiceLogo ''` = ভেতরের DigiBhai লোগো; `invoiceSeal ''` = ভেতরের সিল (320px-এ downscale করে preload), `'none'` = সিল নেই, data URL = নিজের সিল। রসিদে লোগো ওপরে, সিল নিচে; সিগনেচারের ছবি নেই (ডিফল্ট `invoiceSignature ''`)। Settings-এ সিলের ঘরে Upload / Default / Remove (এখন `'none'` বসায়) বোতাম। PC PDF পথে `data:` উইন্ডো (2 MB গার্ড), ফোনে একই HTML live document-এ render হয় — দুই পথেই relative path চলে।

## ৫. পরীক্ষা

`test/review-fixes-274.test.js` — ২০টি চেক (274-1…274-20), সব PASS: Credit ১৪টি (ensure/defaultDb, fundCreditTotal, remaining = loaded − used − credit — আসল $2/$6/$1.50 এন্ট্রিতে মোট $9.50, fundNeedExtra surplus/shortfall/exact, merge-sync tombstone রাউন্ড-ট্রিপ + tombstone-এর পর এডিট বাঁচে, dbFingerprint বদলায়, .itcb রাউন্ড-ট্রিপ, নতুন নিচের ট্যাব নেই, Need/Extra কার্ড শুধু > 0 হলে, বোতামের নাম, fundTxnForm টগল/Bought-নেই/Credit-এ-রেট-নেই, bridge add/update/delete/get_data + validation + confirm-সহ delete) + রসিদ §৮ ৬টি (অ্যাসেট আছে/সঠিক PNG, লোগো ডিফল্ট = ভেতরের wordmark, সিল ডিফল্ট/none/custom, receiptSealSigHtml ডিফল্ট/no-signature, Settings সিল বোতাম/প্রিভিউ, bridge `invoiceSeal` 'none'/''/data URL নেয়)। পুরনো টেস্টগুলো নতুন আচরণে আপডেট করা হয়েছে (254 §৫, 257 আইটেম ২১, carry-forward profit-credit চেক, version pin 2.7.4/38, bridge kind ১৪→১৭)। `npm test` মোট ৪২৯ PASS, ০ FAIL (৪১টি ফাইল); headless smoke ২৭২/২৭২ × ২ (src + asar), ০ JS console এরর, আসল data.json অপরিবর্তিত।

---

# CHANGELOG_FIXES.md — v2.7.3 (v2.7.2-র মেরামতের বাকি বাসি carriedIn ঠিক + merge-এ ফিল্ড মুছে ফেলার দুর্বলতা ঠিক + calcTx সুরক্ষা)

> **শাখা:** `dev/v2.7.3` (ভিত্তি v2.7.2 `c068ceb`)। **সংস্করণ সর্বত্র:** 2.7.3 / Android versionCode 37। **GitHub-এ push করা হয়নি, Release বানানো হয়নি** — ব্যবহারকারীর অনুমতি ছাড়া হবে না।

## ১. মূল কারণ — `delete` merge push-এ বাঁচে না (live get_data দিয়ে প্রমাণিত, 10 Dec 2026)

v2.7.2-র মেরামত চলেছিল (audit `cf.repair` 15:51), পুরনো ৪টি ক্যাম্পেইন ঠিকমতো Completed হয়েছিল (Paid ৳8,834 / ৳5,542 / ৳4,575 / ৳2,858), নতুন ৪টির paid/rate/margin-ও ঠিক ছিল — কিন্তু নতুন tx-গুলোর `carriedIn` ফিল্ড মুছে যায়নি। কারণ: Firestore push `setDoc(..., {merge:true})` (`src/sync-firebase.js:295`) — merge শুধু লেখা ডকুমেন্টের ফিল্ডগুলোই মেলায়, যে ফিল্ড লেখা হয়নি সেটা আগের মানই রেখে দেয়। JS-এ `delete tx.carriedIn` করলে লোকাল অবজেক্ট থেকে ফিল্ড যায়, push-এর ডকুমেন্টে সেটা থাকে না, তাই merge ক্লাউডের পুরনো `carriedIn` রেখে দেয়; পরের pull-এ সেটা ফিরে আসে আর `calcTx` (dollars = net/rate + carriedIn) ডলার দুইবার গোনে। মেরামত দুইবারও চলেছিল (09:51:35Z + 09:57:00Z) — একই কারণে দুইবারই delete ব্যর্থ। value-পরিবর্তন (paid/rate/margin/status) ঠিকমতো গেছে, শুধু deletion যায়নি।

## ২. একবারের মেরামত — `Core.repairV273CarriedIn(db)` (`src/core.js`)

নতুন প্যাটার্ন (কঠোর প্রমাণসহ — অন্য কিছু ছোঁয়া হয় না): `carriedFrom` আছে + `carriedIn > 0` + `paid > 0` + সংরক্ষিত `rate > 0` + status Completed নয় + paid থেকে বের করা ডলার (`paid×(1−margin%)/rate`) carriedIn-এর সমান ($0.05-এর মধ্যে) — প্রমাণ যে carriedIn বাসি ডুপ্লিকেট, আসল টাকা নয়। ঠিক: `carriedIn = 0` বসানো (VALUE-পরিবর্তন — merge সেটা বয়ে নেয়, delete নয়)। Idempotent (দ্বিতীয় চালুতে কিছুই মেরামত করে না)। Completed tx-এর বাসি carriedIn এখানে ধরা হয় না — সেটা repairV270Carried-এর প্যাটার্ন ২-ই দেখে (এখন =0, §৩)। প্রতিটি tx-এ একটা `cf.repair273` audit এন্ট্রি; টোস্টের সংখ্যায় যোগ হয় (আলাদা টোস্ট নয়)। launch + restore দুই জায়গাতেই চলে।

**মেরামতের ফল (আসল চার tx, live get_data 16:23):** Abul `mxguh5v495m60u` carriedIn $5.45 → 0 (বাকি $9.88 → **$4.43**) · Priya `mxguf7qicy457v` $50.32 → 0 (বাকি $98.38 → **$48.06**) · Aslam `mxgugiiveggrjs` $7.70 → 0 (বাকি $13.65 → **$5.95**) · Israt `mxgotw8kzrlowe` $12.09 → 0 (বাকি $22.29 → **$10.20**)। মোট বাসি $75.56। "More reserve needed" $112.31 → $36.75 (একই $75.56 — আলাদা সমস্যা নয়); ফান্ডে কোনো লোড বাদ যায়নি (ফজলে রাব্বির ৳6,870 → $38.75 একই দিনের $48.13 লোডে কভার); আসল ঘাটতি ~$37 — স্বাভাবিক, পরে লোড করলেই হবে।

## ৩. `delete` → `= 0` — repairV270Carried + finalizeCarriedSources (`src/core.js`)

দুই জায়গার `delete tx.carriedIn` এখন `tx.carriedIn = 0` (প্যাটার্ন ১, প্যাটার্ন ২, finalize) — একই merge কারণে। `carriedOut`-এর delete রাখা হয়েছে — calcTx সংরক্ষিত carriedOut দেখে না (সবসময় 0 ফেরায়), তাই সেটা ফিরে এলেও হিসাবে কিছু বদলায় না।

## ৪. calcTx সুরক্ষা (`src/core.js`)

paid > 0 AND সংরক্ষিত rate > 0 থাকলে carriedIn হিসাবে ধরা হয় না (`carriedInEff = 0`) — ডলার তখন পুরোপুরি paid/rate/margin থেকেই আসে। ফেরত দেওয়া `carriedIn` ফিল্ডে সংরক্ষিত মানই থাকে। অপরিবর্তিত থাকার প্রমাণ (টেস্ট 273-5): v2.7.0-র পুরনো tx (paid 0 / rate 0) আগের মতোই carriedIn থেকে ডলার পায়; fresh tx-এ carriedIn নেই বলে কিছু বদলায় না; paid > 0 কিন্তু সংরক্ষিত rate 0 থাকলে carriedIn আগের মতোই গোনা হয় (রক্ষণশীল — প্রমাণ ছাড়া বদলানো হয়নি)।

## ৫. সিঙ্ক স্তর — ফিল্ড মুছে ফেলা এখন আসলেই পৌঁছায় (`src/sync.js`, `src/sync-firebase.js`, `src/app.js`)

- `Sync.markChanged(db, type, id, deletedFields)` — মুছে ফেলা ফিল্ডের নাম outbox এন্ট্রিতে রাখা হয় (রেকর্ডে নয়); `pendingChanges` সেটা চেঞ্জে বয়ে নেয়।
- `FirebaseSync.push` — চেঞ্জে `deletedFields` থাকলে সেসব ফিল্ডে `deleteField()` সেন্টিনেল লেখা হয় (merge সেটা প্রয়োগ করে, ফিল্ড মুছে যায়); SDK-তে `deleteField` না থাকলে জোরে console সতর্কতা (ভান নয়)। ফেরত দেয় `{ pushed, fieldDeletions }`।
- `Sync.syncNow` ফেরতে `fieldDeletions` যোগ করে; `doSync` সফল সিঙ্কে প্রতিটি `sync.fieldDelete` audit এন্ট্রি লেখে — ভবিষ্যতে কোনো delete আবার না পৌঁছালে এখানেই ধরা পড়বে।
- v2.7.3-এ এই মেকানিজমের কোনো লাইভ প্রডিউসার নেই — ডিজাইন অনুযায়ী (সব বর্তমান deletion =0-তে বদলে দেওয়া হয়েছে); রিগ্রেশন টেস্ট (273-9/273-10) মক অ্যাডাপ্টার দিয়ে প্রমাণ করে যে মেকানিজমটি কাজ করে।

## ৬. পরীক্ষা

`test/review-fixes-273.test.js` — ১২টি চেক (273-1…273-12), সব PASS: লাইভ ৪ tx-এর মেরামত + সঠিক বাকি ($4.43/$48.06/$5.95/$10.20) · idempotency · না-মেলা রেকর্ড অপরিবর্তিত · পুরো-ডাটাসেট স্ন্যাপশট (শুধু ৪টি tx বদলায়) · calcTx গার্ড (মেরামতের আগেও ডলার ঠিক; পুরনো আকৃতি অপরিবর্তিত) · merge-push রাউন্ড-ট্রিপ সিমুলেশন (repair → merge → pull-এ carriedIn ফিরে আসে না; পুরনো delete-পথে ফিরে আসে — প্রমাণ) · finalizeCarriedSources =0 · repairV270Carried প্যাটার্ন ২ =0 · সিঙ্ক স্তর (markChanged/pendingChanges/push deleteField সেন্টিনেল + fallback সতর্কতা + syncNow fieldDeletions) · app.js ওয়্যারিং (init + restore, cf.repair273 audit, টোস্ট)। `npm test` মোট ৪৩৬ PASS, ০ FAIL; headless smoke ২৬৫/২৬৫ × ২।

---

# CHANGELOG_FIXES.md — v2.7.2 (v2.7.0 carry-করা ক্যাম্পেইনের একবারের মেরামত + ক্লায়েন্ট মেসেজ দুইবার-গোনা ঠিক + Drive টোকেন re-auth + অ্যালার্ম চ্যানেল + margin অপরিবর্তিত + মেরামত-টোস্টের ভাষা)

> **শাখা:** `dev/v2.7.2` (ভিত্তি v2.7.1 `f3818a1`)। **কোড কমিট:** `2c7fb5b` (৩০টি ফাইল, +1651/−167)। **সংস্করণ সর্বত্র:** 2.7.2 / Android versionCode 36। **GitHub-এ push করা হয়নি, Release বানানো হয়নি** — ব্যবহারকারীর অনুমতি ছাড়া হবে না।

## ১. একবারের মেরামত — v2.7.0-এর ভাঙা carry (launch + restore, idempotent)

নতুন `Core.repairV270Carried(db)` (`src/core.js`) — অ্যাপ চালু ও restore-এ একবার চলে, `_v272RepairChecked` ফ্ল্যাগ থাকলে আর চলে না। দুই প্যাটার্ন:

- **প্যাটার্ন ১ (মেরামত):** নতুন tx-এ `carriedFrom` আছে + paid==0 + rate==0 + marginPct==0 + status Running/Active + অন্তত একটা সোর্স এখনো 'Carry Forward' — Paid = সোর্সের সংরক্ষিত rate/margin দিয়ে BDT(ডলার), rate/margin = ডলার-ওজনযুক্ত গড়, `carriedIn` মুছে যায়, `finalizeCarriedSources` সোর্সকে Completed করে (Received = Used, 100%), সোর্সের বাসি held এন্ট্রি মুছে যায়।
- **প্যাটার্ন ২ (`cleaned`):** v2.7.1-এ finalize হয়ে গেছে কিন্তু `carriedIn` রয়ে গেছে — শুধু তখনই মোছা হয় যখন সংরক্ষিত rate-এ paid প্রমাণযোগ্যভাবে BDT(used)-এর সমান ($0.05-এর মধ্যে)।
- **নতুন থেকে পুরনো ক্রমে** চলে — দুই-হপ চেইনে C ঠিক হওয়ার পর B-ও ঠিক হয়। প্রতিটি জোড়ায় একটা `cf.repair` audit এন্ট্রি; টোস্ট দেখায়। কোনো কিছু বদলায় না — দ্বিতীয় চালুতে কিছুই মেরামত করে না (idempotent, smoke-এ যাচাই)।

**মেরামতের ফল (আসল চার জোড়া):** Abul ৳966 / পুরনো ৳8,834 (ভাগ ৳9,800) · Israt ৳2,143 / ৳2,858 (ভাগ ৳5,000 ± ২ টাকা রাউন্ডিং — 2143+2858=5001) · Aslam ৳1,365 / ৳4,575 (ভাগ ৳5,940) · Priya ৳9,158 / ৳5,542 (ভাগ ৳14,700, তার নিজের 25% margin)।

## ২. আইটেম D — ক্লায়েন্ট মেসেজ দুইবার গোনে না (তিনটি মূল কারণ)

- **RC1 — সারাংশে ডলার দুইবার গোনা:** `unfinalizedShare` + নতুন `unfinalizedCarriedDollars` — প্রতিটি tx নিজের বর্তমান ডলারের উপর, ক্যাপ ছাড়া, paid/margin তার নিজের রেকর্ড করা paid-এর অনুপাতে। একটা carried ডলার শুধু তখনই লক্ষ্যে গোনা হয়, যখন কোনো unfinalized পূর্বসূরি এখনো সেটা গোনে।
- **RC2 — finalize-এ বাসি `carriedIn`:** `finalizeCarriedSources` এখন `carriedIn` মুছে দেয় আর সোর্সের সংরক্ষিত rate/margin থেকে 0 rate/margin ফেরায় (আগে B-তে $50.00, ভূত Additional Profit $40, usedShown $115, remaining −$15 দেখাত)।
- **RC3 — মেরামতের ক্রম:** মেরামত নতুন-থেকে-পুরনো ক্রমে চলে, তাই দুই-হপ চেইনে C-ও ঠিক হয়।
- **অপরিবর্তনীয় নিয়ম:** প্রতিটি ডলার/টাকা একবারই গোনা হয়; Used/UsedShown কখনো বাদ যায় না; `fundSummary`, `profitSummary`, `customerActiveSummary` ছোঁয়া হয়নি; ঋণাত্মক remaining-এ কোনো clamping নেই।
- **এজ কেস (টেস্ট 272-21…272-27):** বহু-হপ চেইন · দুটি held ক্রেডিট একে একে · regular + carry একসঙ্গে · carry-ফান্ডেড Completed (সব খরচ → $0; বাকি → ঠিক $10 Additional Profit) · BDT দিক (মিক্সড-চেইন paid ৳17,727 / margin ৳4,077.21; ভিন্ন rate 136.5/23% + 140/20% ঠিক মিলে)।
- **Abul মেসেজ:** মেরামতের আগে ও পরে একই — মোট প্রাপ্ত $55.28, ব্যবহৃত $49.83, বাকি $5.45, Active (আগের ভুল $60.73 / ~$10 নয়); wa.me লিংকেও একই সংখ্যা।

## ৩. আইটেম A — Drive টোকেন re-auth (`src/sync-firebase.js`)

**মূল কারণ:** `linkWithPopup` আগেই-লিংক-থাকা অ্যাকাউন্টে টোকেন না দিয়ে `auth/credential-already-in-use` / `auth/provider-already-linked` ছোঁড়ে; Firebase একসঙ্গে একটাই পপ-আপ দেয় — বুটের অটো-চক্র + ম্যানুয়াল Command Check + 401 রিকভারি একসঙ্গে চললে `auth/cancelled-popup-request` হতো; আর এররের সঙ্গে আসা তাজা টোকেন ফেলে দেওয়া হতো। **ঠিক:** পপ-আপ সিরিয়ালাইজেশন (single-flight চেইন); প্রথমে `reauthenticateWithPopup`, ব্যর্থ হলে `linkWithPopup` ফলব্যাক; এরর থেকে টোকেন উদ্ধার (interactive + silent দুই পথেই); silent পথ এখন টোকেন সংরক্ষণ করে। **টেস্ট:** `test/drive-token-272.test.js` ১০টি চেক (A1–A10), সব PASS। **সৎ সীমা:** এররে টোকেন না থাকলে আর re-auth বারবার ব্যর্থ হলে ব্যবহারকারীকে একবার Google আবার লিংক করতে হবে — Settings & Backup → Drive bridge সেকশনের "🔗 Google আবার লিংক করুন" বোতাম দিয়ে। লাইভ যাচাই বাকি (আসল PC-তে একবার Command Check)।

## ৪. আইটেম B — অ্যালার্ম চ্যানেল `cm-alarm` (`src/alarm.js`)

আগে শিডিউলে কোনো `sound`/`channelId` ছিল না — ডিফল্ট চ্যানেল, `IMPORTANCE_DEFAULT`, চোখ এড়াত। এখন নিজস্ব চ্যানেল `cm-alarm`, importance 4 (HIGH), ভাইব্রেশন, প্রতি শিডিউলে `channelId: 'cm-alarm'`; সেশনপ্রতি একবার `createChannel` (ব্যর্থ হলে চুপচাপ ফলব্যাক); AndroidManifest-এ VIBRATE অনুমতি। চ্যানেলে `sound` ইচ্ছে করে সেট করা হয়নি — Android-এর ডিফল্ট নোটিফিকেশন শব্দ বাজে। ডিজাইন আগের মতোই নোটিফিকেশন-স্টাইল (শব্দ + ভাইব্রেশন), পূর্ণ-স্ক্রিন রিংগিং অ্যালার্ম নয়। **কোডে বাজা যাচাই হয়েছে (mock প্লাগইন, smoke-এ চ্যানেল চেক PASS), আসল ফোনে অ্যাপ-বন্ধ অবস্থায় বাজা + রিবুট-পরবর্তী অবস্থা যাচাই বাকি।**

## ৫. আইটেম C — margin % অপরিবর্তিত

carry-তে নতুন tx-এর `marginPct` সোর্সেরটাই হয় — টেস্ট 272-19 যাচাই করে (23%; Priya 25%)।

## ৬. মেরামত-টোস্টের ভাষা (smoke-এ ধরা ছোট বাগ — `src/app.js`)

মেরামতের টোস্ট `applyLanguage()`-এর আগে `t()` দিয়ে বানানো হতো — তাই EN ব্যবহারকারীর কাছেও প্রথম চালুতে সবসময় বাংলা টোস্ট আসত। এখন শুধু key + সংখ্যা জমা রাখা হয়, `render()`-এর পর (ভাষা প্রয়োগের পর) অনুবাদ করে দেখানো হয়। Smoke-এ EN বীজে "Carry-forward repair: fixed 6 campaign(s) — see Activity log" যাচাই।

## ৭. পরীক্ষা (test summary)

- **`npm test`: ৪২৪ PASS, ০ FAIL, exit 0** (৩৯৭টি `PASS` লাইন + `test/review-fixes-272.test.js`-এর ২৭টি চেক; ৩১টি ফাইল "tests passed")। লগ `/tmp/npm272-final3.log`।
- **Headless smoke (src রান): ২৫৩/২৫৩ PASS, exit 0, ০ JS console এরর** — PC 1280px + ফোন 360px/320px; GATE (v2.7.1 CF প্রবাহ, (i)–(vi)) PASS; অ্যালার্ম চ্যানেল PASS; মেরামত (i)–(vii) PASS — Abul ৳966/৳8,834, Israt ৳2,143/৳2,858, Aslam ৳1,365/৳4,575, Priya ৳9,158/৳5,542 (25%), দুই-হপ + মিক্সড চেইন, Abul মেসেজ $55.28/$49.83/$5.45, ৬টি `cf.repair` audit, no-data-loss (শুধু ১১টি রেকর্ড), reconciliation (ভূত Additional Profit $40 গেছে, remaining −$15 → $25), idempotency। রিগ্রেশন: v2.5.8 আইটেম ১–৪৪, v2.5.9 আইটেম ৪৫–৪৯, v2.6.0 অ্যালার্ম, v2.7.0 CF, v2.7.1 CF সংশোধন — কোনো রিগ্রেশন নেই।
- **Smoke-এ ধরা ৪টি সমস্যা, সব ঠিক:** (ii) টোস্ট সবসময় বাংলা (§৬-এর আসল বাগ) + চেকের ভাষা; (iii) Abul-এর বাসি held এন্ট্রি না মোছা — **আসলে অ্যাপের বাগ নয়, আমার smoke ফিক্সচারের টাইপো ছিল** (held এন্ট্রির `sourceTxId` ভুল: 'tx-old-abul272' বনাম আসল 'tx-old-c-abul272' — মেরামত সঠিকভাবে শুধু আসল সোর্সের সঙ্গে মেলা এন্ট্রিই মোছে; Node-এ আসল `.bak` ডাটাবেস দিয়ে প্রমাণিত); (iv) no-data-loss ডিফে `Core.ensure`-এর `carriedForward: []` যোগ করা — চেক নরমালাইজ করা হয়েছে; (v) Israt ভাগের রাউন্ডিং (5001 বনাম 5000) — চেকের tolerance paid ±৳2, margin ±৳0.5।
- **আসল `data.json` ছোঁয়া হয়নি** — hash আগে/পরে একই (`a2d2cc8a…e9325`)।
- **Headless smoke (asar রান): ২৫৩/২৫৩ PASS, exit 0, ০ JS console এরর** — প্যাকেজ করা `dist/win-unpacked/resources/app.asar` থেকে চালানো; মেরামতের স্ক্রিনশট src রানের সঙ্গে byte-identical (repair-after, Abul profile); GATE, অ্যালার্ম চ্যানেল, মেরামত (i)–(vii), রিগ্রেশন — সব PASS।

## ৮. স্ক্রিনশট পড়া হয়েছে (শুধু ধরা হয়নি)

- `v272-repair-after.png` — মেরামতের টোস্ট (EN) + মেরামত করা 10/12/2026 সারি (Abul/Aslam/Priya/Chain/Chain2)।
- `v272-repair-profile-abul.png` — প্রোফাইল: মোট ৳9,800, প্রাপ্ত $55.28, ব্যবহৃত $49.83 (90%), বাকি $5.45; টেবিলে নতুন ৳966 (Active) ও পুরনো ৳8,834 (Completed, 100%)।
- `v272-preview-pc-dark.png` — অ্যালার্ম প্রিভিউ: "Will ring at: 12 Dec 2026, 05:09" সাদা লেখা, কাস্টম-নোট ইনপুট চিপের উপরে।
- `v272-preview-phone320-dark-bn.png` — ৩২০px BN: "বাজবে: 12 Dec 2026, 05:10" পড়া যায়।
- `v272-drive-banner.png` — Drive মেয়াদোত্তীর্ণ ব্যানার + "Sign in again" বোতাম।
- `v272-d1-banner-1280.png` — D1 অ্যালার্ম ব্যানার সম্পূর্ণ ভেতরে (Dismiss / After 1/2/3 hours / Go to campaign)।

## ৯. এখনো যাচাই বাকি (আসল ফোন/PC — ব্যবহারকারীর ডিভাইসে)

- আসল ফোনে অ্যালার্ম বাজা (অ্যাপ বন্ধ + রিবুটের পর); আসল ফোনে PDF save/share।
- আসল PC-তে Command Check একবার (silent re-auth / bridge চক্র; প্রয়োজনে একবার Re-link Google)।
- আসল PC↔ফোন Carry Forward সিঙ্ক; আসল ডাটায় v2.7.2 মেরামত (চার জোড়া + পরে তৈরি চেইন)।
- ফোনে ক্লায়েন্ট মেসেজের সংখ্যা (Abul $55.28/$49.83/$5.45, Active)।
- খোলা কসমেটিক আইটেম (v2.6.0): D2 (৩২০px nav কাটা), D3 (FAB ব্যাজ, ৩২০px), D4 (FAB শেভরন, ৩৬০px)।


# CHANGELOG_FIXES.md — v2.7.1 (Carry Forward প্রবাহের সংশোধন — বোতাম সরানো + পুরনো ক্যাম্পেইনের সংখ্যা অপরিবর্তিত + শুধু ব্যবহার করলেই finalization + অ্যালার্ম "Will ring at" কনট্রাস্ট ঠিক)

> **শাখা:** `dev/v2.7.1` (ভিত্তি v2.7.0 master `0887eda`)। **কোড কমিট:** `66bd742` (২৮টি ফাইল, +902/−426)। **সংস্করণ সর্বত্র:** 2.7.1 / Android versionCode 35। **GitHub-এ push করা হয়নি, Release বানানো হয়নি** — ব্যবহারকারীর অনুমতি ছাড়া হবে না।
>
> **ব্যবহারকারীর রিপোর্ট (10 Dec 2026, নিজের ডিভাইস থেকে — ground truth, ~04:21; সংশোধন ~04:28; উদাহরণ ~04:31):** v2.7.0-এর Carry Forward ভুল ছিল তিনভাবে — (১) Total Spend-এর পাশে Carry Forward বোতাম থাকা যাবে না; (২) Carry Forward-এর পর পুরনো ক্যাম্পেইনের সংখ্যা বদলাবে না (Received $28.21, Used $16.12, Remaining $12.09, Paid ৳5,000 — ইসরাতের ক্যাম্পেইন); (৩) পুরনো ক্যাম্পেইন Completed হবে শুধু তখনই, যখন নতুন ক্যাম্পেইন আসলেই জমা টাকা ব্যবহার করবে — Regular জমায় জমা টাকা ছোঁয়া যাবে না; একাধিক জমা থাকলে কোনটা ব্যবহার করবেন তা বেছে নিতে হবে। আর (৪) অ্যালার্মের "Will ring at" লেখা সাদা-সাদা, পড়া যায় না।
>
> **আর্থিক নিয়ম (অপরিবর্তনীয়):** Complete-এর Additional Profit আচরণ একদম বদলায়নি — Complete মানে done, বাকি নিজে থেকে Additional Profit (live হিসাব, snapshot নয়), শুধু Dashboard-এর আলাদা masked সেকশনে; Main Profit/margin অপরিবর্তিত। carried ডলার কখনো Additional Profit নয়; ফান্ড ছোঁয়া হয় না; profit credit-এ বাদ যায়।

## পরীক্ষার সারাংশ

- **`npm test`:** **৩৬০ PASS, ০ FAIL**, exit 0 (ভিত্তি v2.7.0: ৩৫৩ PASS; নতুন: `test/carry-forward.test.js` নতুন করে লেখা ২০টি চেক, `test/review-fixes-271.test.js` ৫টি চেক; প্রতি রিলিজে আপডেট হওয়া ভার্সন-পিন টেস্টগুলো 2.7.1 / code 35-এ আনা হয়েছে)।
- **Headless Electron smoke (`~/workspace/.build-tools/scratch/v271-build/smoke271.js`, ২৩৪টি চেক):** src রান: **২৩৪/২৩৪ PASS**, ০ JS console এরর/এক্সেপশন; packaged asar রান ১: **২৩৩/২৩৪ PASS** — ১টি Firebase SDK flake (`@firebase/auth` internal assertion, PopupOperation.reject — Firebase CDN কোড, অ্যাপের কোড নয়; কমিট auth কোড ছোঁয়নি; একই বিল্ডের আবার চালানোয় ২৩৪/২৩৪ PASS); asar রান ২ (আবার চালানো): **২৩৪/২৩৪ PASS**, ০ JS console এরর। আসল `data.json` অপরিবর্তিত (sha256 `a2d2cc8a…`)। PC 1280px + ফোন 360px/320px; সব স্ক্রিনশট পড়ে দেখা হয়েছে (৪৩টি করে প্রতি রানে)। ব্যর্থ রানটি `smoke271-asar.log` হিসেবে সংরক্ষিত, পরিষ্কার আবার-চালানোটি `smoke271-asar2.log`।
- **Asar যাচাই:** প্যাকেজ করা asar-এর সব src ফাইল রিপোর সঙ্গে হুবহু মেলে (SHA-256); `package.json`-এর পার্থক্য শুধু electron-builder-এর স্ট্যান্ডার্ড rewrite (version 2.7.1 একই)। asar 4,321,828 বাইট, 173 এন্ট্রি। `src/core.js` asar-এর ভেতরে নেই (ডিজাইন অনুযায়ী `asarUnpack`) — `app.asar.unpacked/src/core.js` হিসেবে loose থাকে, SHA-256 মেলে।
- **E2E (smoke):** Israt-ফিক্সচার ক্যাম্পেইন (Paid ৳5,000, Received $28.21, Used $16.12, Remaining $12.09) → Edit-এ স্ট্যাটাস Carry Forward → সংখ্যা অপরিবর্তিত, Held $12.09 → দ্বিতীয় জমা ($43.16) → মোট held $55.25 → Regular জমায় নতুন ক্যাম্পেইন (held অপরিবর্তিত $55.25) → Carry forward-এ নতুন ক্যাম্পেইন (সোর্স বেছে নেওয়া: tx-israt $12.09) → পুরনো ক্যাম্পেইন Completed 100% (Paid ৳2,858), নতুন ক্যাম্পেইন Received $12.09 / Paid ৳2,143 / Used $0 / Remaining $12.09, "Includes $12.09 carried forward from Israt Jahan · Israt Investment Property" লাইন; tx-israt2 অপরিবর্তিত; held $43.16; BDT ভাগের যোগফল ৳5,001 (±2)। Bridge `update_transaction` tx-1 → Carry Forward: held $35.41, সংখ্যা অপরিবর্তিত, অ্যালার্ম auto-cancelled।
- **যা যাচাই হয়নি (স্পষ্ট করে):** আসল Android ফোনে অ্যাপ-বন্ধ অবস্থায় অ্যালার্ম বাজা, রিস্টার্টের পর অ্যালার্ম থাকা, লাইভ PC ↔ ফোন অ্যালার্ম সিঙ্ক; আসল ফোনে PDF সেভ/শেয়ার (smoke-এ mocked Capacitor — আসল ফোনে বাকি); লাইভ Google-এ PC নীরব re-auth; লাইভ Firestore-এ আসল PC ↔ আসল ফোন দুই ডিভাইসে Carry Forward সিঙ্ক (কোডে whole-customer doc-এর অংশ, মকে যাচাই হয়নি — লাইভ বাকি)।

## স্ক্রিনশট যাচাই (সব পড়ে দেখা হয়েছে — src রান + asar রান)

- **PC 1280px:** **tx টেবিল — কোনো Carry Forward বোতাম নেই** (শুধু View / + Spend / Total spend / প্রোফাইল / অ্যালার্ম বেল; ফুটারে "Version 2.7.1"); **Edit ডায়ালগ — Israt Jahan, Paid 5000, rate 136.5, margin 23, Used 16.12, Status dropdown, প্রিভিউ margin ৳1,150 / net ৳3,850 / Customer gets $28.21**; **Carry Forward-এর পর detail — Status "Carry Forward" (teal ব্যাজ), Paid ৳5,000, Received $28.21, Used $16.12 · 57%, Left $12.09, "Carried forward — Held $12.09"**; **নতুন ক্যাম্পেইন ফর্ম — Deposit type "Carry forward", "Carried forward available: $55.25", "Use the carried-forward balance from" সোর্স পিকার ("Israt Jahan — $12.09"), paid/rate ফিল্ড disabled**; **carry-করা নতুন ক্যাম্পেইনের detail — Status Active, Paid ৳2,143, Received $12.09, Used $0.00 · 0%, Left $12.09, "Includes $12.09 carried forward from Israt Jahan · Israt Investment Property"**; **অ্যালার্ম প্রিভিউ (dark, EN, relative) — "Will ring at: 12 Dec 2026, 01:49" সাদা অক্ষরে নীল-বেগুনি গ্রেডিয়েন্টে, স্পষ্ট**; **অ্যালার্ম প্রিভিউ (dark, BN, date mode) — "বাজবে: 9 Dec 2026, 23:49" একইভাবে স্পষ্ট**; dashboard, customers, fund, reports, settings (Version 2.7.1), audit, receipt।
- **ফোন 320px (dark, BN, relative):** অ্যালার্ম প্রিভিউ **"বাজবে: 12 Dec 2026, 01:51"** সাদা অক্ষরে গ্রেডিয়েন্টে স্পষ্ট; কাস্টম নোট "৩২০-তে নিজের নোট" টাইপ করা ও পড়া যাচ্ছে; চিপগুলো দেখা যাচ্ছে।
- **ফোন 360px (light, EN, relative):** অ্যালার্ম প্রিভিউ **"Will ring at: 12 Dec 2026, 01:50"** স্পষ্ট; কাস্টম নোট "ফোনে নিজের নোট" টাইপ করা ও পড়া যাচ্ছে; ৮টি চিপ দেখা যাচ্ছে।

## কী বানানো/ঠিক হয়েছে

### ১. Carry Forward প্রবাহের সংশোধন (ব্যবহারকারীর রিপোর্ট, spec-এ `## CORRECTION` সেকশন যোগ)

- **বোতাম সরানো:** `carryForwardTx(id)` ডায়ালগ + `carryFwd` dispatch মুছে দেওয়া হয়েছে — কার্ড/টেবিল/detail-এ আর Carry Forward বোতাম নেই। শুধু View → Edit → স্ট্যাটাস dropdown-এ "Carry Forward" বেছে নেওয়া যায়।
- **HOLDING স্ট্যাটাস:** Carry Forward-এর পর পুরনো ক্যাম্পেইনের সংখ্যা হুবহু আগের মতো (Received/Used/Remaining/Paid অপরিবর্তিত); বাকি ডলার ওই কাস্টমারের নামে HELD থাকে, কোথাও যায় না। `calcTx`-এ CF-র `remaining = leftover` (আগে 0 ছিল), `additionalProfit = 0`, `carriedOut = 0`। আংশিক carry নেই — `applyCarryForward(db, tx)`-এ আর amount প্যারামিটার নেই, সবসময় পুরো বাকিটাই held হয়। $0 বাকি carry করা যায় না (UI + bridge — দুই জায়গাতেই `cf.noLeftover` দিয়ে save ব্লক)।
- **Finalization শুধু ব্যবহার করলেই:** নতুন ক্যাম্পেইন deposit type "Carry forward" দিয়ে বানালে তবেই পুরনো ক্যাম্পেইন AUTOMATICALLY Completed হয় — Received = Used (100%), Paid = ব্যবহৃত ডলারের টাকা; নতুন ক্যাম্পেইন শুরু হয় carried ডলার + তার টাকা নিয়ে, Used $0, Remaining = carried ডলার, "Includes $X carried forward from [পুরনো ক্যাম্পেইন]" লাইনসহ। আসল ৳5,000 ভাগ হয় (ইসরাতের উদাহরণ: ৳2,858 + ৳2,143 = ৳5,001 — rounding-এর মধ্যে)। সূত্র: BDT = dollars × rate / (1 − margin), সোর্স লেনদেনের নিজের rate/margin দিয়ে। নতুন হেলপার: `bdtForDollars`, `carryForwardSplit` (read-only ভাগ — প্রতি সোর্সের BDT, ডলার-ভারিত গড় rate/marginPct), `finalizeCarriedSources`।
- **Regular জমায় ছোঁয়া হয় না (সংশোধন ~04:28):** deposit-type পছন্দ ডিফল্ট Regular, স্পষ্টভাবে বেছে নিতে হয় — held credit কখনো auto-consume হয় না। জমা টাকা ওই কাস্টমারের যেকোনো পরের ক্যাম্পেইনে ব্যবহার করা যায় (একসঙ্গে দুটি ক্যাম্পেইন চললেও — একটিতে নতুন টাকা, আরেকটিতে জমা টাকা — কোনো গোলমাল নেই)।
- **একাধিক জমা:** একই কাস্টমারের একাধিক ক্যাম্পেইন থেকে জমা থাকলে সেগুলো কাস্টমার রেকর্ডে LIST হিসেবে থাকে; নতুন ক্যাম্পেইন বানানোর সময় কোনটা ব্যবহার করবেন তা সোর্স পিকার দিয়ে বেছে নিতে হয় (সোর্স ক্যাম্পেইন + পরিমাণ দেখিয়ে); একটা ব্যবহার করলে শুধু ওর সোর্সটাই finalize হয়। একটাই জমা থাকলে সরাসরি ব্যবহার হয়। খরচ হয় সোর্স দিয়ে (`consumeHeldEntry(db, customer, sourceTxId)` — পুরো এন্ট্রি, আংশিক নয়); পুরনো amount-ভিত্তিক `consumeHeldCredit` FIFO সর্বত্র তুলে দেওয়া হয়েছে।
- **Bridge:** `update_transaction` status 'Carry Forward' নেয় (নতুন মান থেকে leftover যাচাই করে, পুরনো held void করে, বর্তমান leftover আবার hold করে — তাই CF ক্যাম্পেইনের paid/rate বদলালেও held পরিমাণ ঠিক হয়); ফলাফলে `carriedForwardUsd` এখন ওই ক্যাম্পেইনের জন্য HELD ডলার (আগের `carriedOut` নয়)। `add_transaction`-এ নতুন ঐচ্ছিক `depositType: 'carry'` + ঐচ্ছিক `sourceTxId` (একটাই জমা থাকলে সরাসরি; একাধিক আর `sourceTxId` না দিলে reject; `carry` + paid/rate দিলে reject)। `get_data` পুরো কাস্টমার রেকর্ড দেয় (`carriedForward`-সহ), তাই bridge থেকে জমার তালিকা দেখে বেছে নেওয়া যায়।
- **i18n:** মুছে দেওয়া কী (EN+BN): `cf.button`, `cf.title`, `cf.leftover`, `cf.amountLabel`, `cf.note`, `cf.done`, `cf.carryAmountLabel`, `cf.depositRegularHint`, `cf.heldEmpty`। বদলানো: `cf.depositCarryHint` (টাকার মান সোর্সের নিজের rate/margin থেকে; নতুন margin/rate কাটা হয় না), `cf.invalidAmount`, `cf.heldTotal`, `cf.carriedLine`। নতুন: `cf.carrySourceLabel`।
- **টেস্ট:** `test/carry-forward.test.js` নতুন করে লেখা (২০টি চেক — ইসরাতের ফিক্সচার, BDT ভাগ, সংশোধন a/c/d, recursion A/B, profit-credit বাদ, ফান্ড অপরিবর্তিত, কাস্টমার সামারি, গার্ড, void, backward compat, আগের maths pinned, UI + bridge wiring, i18n parity); `test/review-fixes-271.test.js` (৫টি চেক — বোতাম নেই, bridge-এ Israt-এর সংখ্যা অপরিবর্তিত, bridge-এ regular বনাম carry + একাধিক জমায় সোর্স বাছাই, অ্যালার্ম কনট্রাস্ট CSS, core wiring + spec CORRECTION)।

### ২. অ্যালার্ম "Will ring at" কনট্রাস্ট ঠিক

- **মূল কারণ:** `.alarm-preview`-এর `background: var(--card2, #f7f8fc)` — কিন্তু `--card2` কোথাও define করা নেই, তাই পটভূমি সবসময় প্রায়-সাদা `#f7f8fc` হতো; অক্ষরের রঙ `var(--ink)` — অন্ধকার থিমে প্রায়-সাদা `#e8ecf8` (সাদা-সাদা, পড়া যায় না)। হালকা থিমে পড়া যেত, তাই ধরা পড়েনি।
- **ঠিক (ব্যবহারকারীর পরামর্শ অনুযায়ী):** `.alarm-preview`-এ এখন Save বোতামের গ্রেডিয়েন্ট — `background: var(--grad); color: #fff` (`.btn.pri`-এর মতোই), দুই থিমেই পড়া যায়। কাস্টম-নোট input যাচাই করা হয়েছে — `var(--card)`/`var(--ink)` থিম-সচেতন, ঠিক আছে, কিছু বদলানো হয়নি।
- **ফাইল:** `src/styles.css` (`.alarm-preview` নিয়মটিই)।

---

# CHANGELOG_FIXES.md — v2.7.0 (নতুন ফিচার: Carry Forward — বাকি ডলার পরের ক্যাম্পেইনে + অ্যালার্ম কাস্টম-নোট ঠিক + ফোনে PDF ঠিক + Drive টোকেন মেয়াদোত্তীর্ণ ঠিক)

> **শাখা:** `dev/v2.7.0` (ভিত্তি v2.6.0 master `829f35d`)। **কোড কমিট:** `4cf4c05` (৩৫টি ফাইল, +1341/−210)। **সংস্করণ সর্বত্র:** 2.7.0 / Android versionCode 34। **GitHub-এ push করা হয়নি, Release বানানো হয়নি** — ব্যবহারকারীর অনুমতি ছাড়া হবে না।
>
> **v2.6.1 আলাদা রিলিজ হবে না** (ব্যবহারকারীর সিদ্ধান্ত, 10 Dec 02:53) — অ্যালার্মের ঠিকটি এই সংস্করণেই মার্জ হয়েছে (`dev/v2.6.1` থেকে cherry-pick: কোড `9d917d3` → `fb2aa2d`, changelog `91ccd71` → `3688f9b`)। `3688f9b`-এর v2.6.1 সেকশনটি এই v2.7.0 সেকশনে ভাঁজ করা হয়েছে; আলাদা v2.6.1 বলে কিছু থাকল না।
>
> **ব্যবহারকারীর অনুমোদন (10 Dec 02:52):** Carry Forward ফিচার বানানোর অনুমোদন — ডিজাইন আলোচনার পর। আলোচনার $2/$30/$80 ছিল শুধু উদাহরণ — যেকোনো পরিমাণ চলে, কোথাও hard-code করা হয়নি।
>
> **ব্যবহারকারীর রিপোর্ট (10 Dec, নিজের ডিভাইস থেকে — ground truth):** (১) ফোনে PDF generate হয় না, ফোন থেকে PDF download করা যায় না; (২) একটু আগে সাইন-ইন করার পরেও "কিছু একটা মেয়াদোত্তীর্ণ" বলে — আবার সাইন-ইন করলেও একই লাল নোটিফিকেশন আসে। দুটোই এই সংস্করণে ঠিক হয়েছে (নিচে ৩ ও ৪ দেখুন)।
>
> **আর্থিক নিয়ম (অপরিবর্তনীয়):** Complete-এর Additional Profit আচরণ একদম বদলায়নি (DEEPTEST-REPORT-260 §D) — Complete মানে done, বাকি নিজে থেকে Additional Profit (live হিসাব, snapshot নয়), শুধু Dashboard-এর আলাদা masked সেকশনে; Main Profit/margin অপরিবর্তিত; Complete অর্ডারে Used = পুরো প্রাপ্ত ডলার, 100%, Left $0। `profitSummary` / `profitCreditSummary` / `fundSummary`-এর লাইন একটিও বদলায়নি — carried ডলার সেগুলো থেকে নিজে থেকেই বাদ যায়।

## পরীক্ষার সারাংশ

- **`npm test`:** **৩৫৩ PASS, ০ FAIL**, exit 0 (ভিত্তি v2.6.0: ৩২৩ PASS; নতুন: `test/carry-forward.test.js` ১৮টি চেক, `test/mobile-pdf-270.test.js` ৯টি, `test/drive-token-270.test.js` ৬টি, `test/review-fixes-261.test.js` ১৮টি — অ্যালার্ম; পুরনো টেস্টে স্ট্যাটাস তালিকায় 'Carry Forward' যোগ)।
- **Headless Electron smoke (`~/workspace/.build-tools/scratch/v270-build/smoke270.js`, ২২১টি চেক):** src রান ২: **২২১/২২১ PASS**, ০ JS console এরর/এক্সেপশন; packaged asar রান ১: **২২১/২২১ PASS**, ০ JS console এরর। আসল `data.json` অপরিবর্তিত (sha256 `a2d2cc8a…`)। PC 1280px + ফোন 360px/320px; সব স্ক্রিনশট পড়ে দেখা হয়েছে। রান ১: ২১৪/২২১ — ৭টি ব্যর্থতাই smoke স্ক্রিপ্টের ভুল ছিল, অ্যাপের বাগ নয় (বুট-চক্রের race — reason পড়ার আগেই done=true; updater mock-এ 2.6.2 < অ্যাপ 2.7.0 বলে 'uptodate'; নতুন tx-cf ফিক্সচারের জন্য item 33-এর সংখ্যা, E2E aggregate $36.71→$79.87, item 19 সর্ট-অর্ডার; CF চেকে মোট profit-এ আগে থেকে থাকা tx-2-এর $8.21 ধরা হয়নি)। স্ক্রিপ্ট ঠিক করে পুরো রান আবার চালানো হয়েছে।
- **Asar যাচাই:** প্যাকেজ করা asar-এর সব src ফাইল রিপোর সঙ্গে হুবহু মেলে (SHA-256: `src/app.js`, `src/core.js`, `src/i18n.js`, `src/bridge-commands.js`, `src/mobile-pdf.js`, `src/alarm.js`, `src/report.js`, `src/styles.css`, `src/sync-firebase.js` — সব MATCH); `package.json`-এর পার্থক্য শুধু electron-builder-এর স্ট্যান্ডার্ড rewrite (scripts/devDependencies তোলা, version 2.7.0 একই)। asar 4,318,195 বাইট।
- **E2E:** লগইন → Dashboard → Customer list → কাস্টমার খোলা → Add Spend +$2 (tx-3) → Dashboard KPI + কাস্টমার সারি বদলায় ($79.87 → $77.87 — tx-cf-এর $43.16-সহ) → Set Total Spend দিয়ে ফেরত — ডাটা এক স্ক্রিন থেকে অন্য স্ক্রিনে ঠিকমতো যায় (২২১টি চেকের ভেতরে)।
- **যা যাচাই হয়নি (স্পষ্ট করে):** আসল Android ফোনে অ্যাপ-বন্ধ অবস্থায় অ্যালার্ম বাজা, রিস্টার্টের পর অ্যালার্ম থাকা, লাইভ PC ↔ ফোন অ্যালার্ম সিঙ্ক; আসল ফোনে PDF সেভ/শেয়ার (smoke-এ mocked Capacitor — আসল ফোনে বাকি); লাইভ Google-এ PC নীরব re-auth (আইটেম ৪৩ — আসল ডিভাইসে কারণ কোড থেকে প্রমাণ করা যায় না, ব্যবহারকারীর লাইভ যাচাই বাকি); লাইভ Firestore-এ আসল PC ↔ আসল ফোন দুই ডিভাইসে Carry Forward সিঙ্ক (কোডে whole-customer doc-এর অংশ, মকে যাচাই হয়নি — লাইভ বাকি)।

## স্ক্রিনশট যাচাই (সব পড়ে দেখা হয়েছে — src রান ২ + asar রান ১)

- **PC 1280px:** **Carry Forward ডায়ালগ — "Carry forward — Test Customer", Leftover $43.16, Used $13.25, amount 43.16 (পুরো), "Any rest becomes Additional Profit" নোট, Cancel / Carry forward**; **প্রোফাইল — "Carried forward" সেকশন: Held $30.00, "from Test Customer · Test Page 09/12/2026", টেবিলে teal "Carry Forward" ব্যাজ, Used $13.25 / Left $0.00, টোস্ট "Carried forward $30.00 for Test Customer"**; **অ্যালার্ম ডায়ালগ (typed) — এক কলাম; "Write your own note" লেবেল + পুরো-চওড়া input চিপের ওপরে, "আমার নিজের নোট" ফোকাস রিংসহ; "Will ring at" এক লাইনে; ৮টি চিপ নিচে**; **অ্যালার্ম ব্যানার @1280 ও @1360 — নাম → নোট → সময়, ৫টি বোতামই পুরো দেখা যায় ("Go to campaign" কাটা নেই — D1 ভুল ছিল, নিচে দেখুন)**; **Drive ব্যানার (401-এর পর) — amber "Google Drive connection expired — command sync is paused. Sign in with Google again to resume." + "Sign in again" বোতাম**; tx টেবিল (খোলা সারিতে "Carry forward" বোতাম, CF সারিতে শুধু View + প্রোফাইল — spend/alarm বোতাম নেই), dashboard, customers, fund, reports, settings (Version 2.7.0), audit, receipt modal, invoice modal।
- **ফোন 360px:** অ্যালার্ম ডায়ালগ (input স্ক্রল ছাড়াই দেখা যায়), dashboard, customers, fund, reports, settings, audit, receipt।
- **ফোন 320px:** অ্যালার্ম ডায়ালগ EN + BN, dashboard, tx, customers, profile, reports, fund।

## কী বানানো/ঠিক হয়েছে

### ১. Carry Forward — নতুন ফিচার (ব্যবহারকারী-অনুমোদিত, spec §§3–9)

- **৫ম স্ট্যাটাস "Carry Forward"** (Running/Pending/Due/Completed/Carry Forward)। CF ক্যাম্পেইন DONE: Completed-এর সঙ্গে নিচে সর্ট হয়; spend বোতাম নেই, অ্যালার্ম ঘণ্টা নেই, Set Total Spend / + Spend নেই। ব্যাজ আলাদা — teal `#ccfbf1`/`#0f766e` (`.b-CarryForward`; Completed-এর নীল `#dbeafe` নয়, Running-এর সবুজ নয়)। EN + BN লেবেল। Dashboard + Report donut-এ teal স্লাইস; ফিল্টার ড্রপডাউনে 'Carry Forward'।
- **Carry Forward অ্যাকশন:** শুধু Running/Pending/Due ক্যাম্পেইনে, বাকি > $0 হলে (Completed-এ নয়, CF-এ নয়)। ডায়ালগে বাকি দেখায় (ডিফল্ট = পুরো বাকি), পরিমাণ বদলানো যায়। কম নিলে বাকিটা (leftover − carried) Additional Profit হয় — ঠিক যেন ওই অংশ Complete করা হয়েছে। কনফার্মে: স্ট্যাটাস → Carry Forward; Used = আসল Meta খরচ, Remaining $0; "Carried forward $X" লাইন; টোস্টে পরিমাণ + কাস্টমার। ধোঁয়া-পরীক্ষা: $43.16-এর মধ্যে $30 carry → $13.16 Additional Profit (delta-তে যাচাই), held $30।
- **Held credit কাস্টমার রেকর্ডে:** প্রতিটি এন্ট্রি — পরিমাণ $, সোর্স ক্যাম্পেইন (নাম/Page + tx ID), তারিখ। প্রোফাইলে "Carried forward" সেকশন: মোট held + প্রতিটি এন্ট্রি সোর্স + তারিখসহ। দৃশ্যমানতা: held credit দেখা যায় শুধু ওই কাস্টমারের নতুন ক্যাম্পেইন বানানোর সময় — Dashboard মোট, অন্য কাস্টমার, ফান্ড, Additional Profit, রিপোর্ট — কোথাও নয়। Firestore-এ whole-customer doc-এর অংশ হিসেবে সিঙ্ক হয়; `.itcb` ব্যাকআপে যায়। পুরনো কাস্টমার (ফিল্ড নেই) → $0 held, কোনো এরর নয়।
- **নতুন ক্যাম্পেইন ফর্ম — deposit-type পছন্দ, শুধু held > $0 হলে:** (a) Regular deposit — টাকা লিখে স্বাভাবিক ফ্লো (২৩% margin কেটে কাস্টমার রেটে ডলার); (b) Carry forward — held ডলার আসে, নতুন ক্যাম্পেইনের Received = held পরিমাণ (ডিফল্ট পুরো, বদলানো যায় — কিছু রেখে দেওয়া যায়)। held না থাকলে ফর্ম একদম আগের মতো। carried ডলারে **কোনো margin / কোনো rate নয়**; paid/rate ইনপুট carry-তে disabled। নতুন ক্যাম্পেইনের detail-এ লাইন: "Includes $X carried forward from [পুরনো ক্যাম্পেইন নাম/Page]"।
- **চক্র (recursion):** carry-করা ডলারে চলা ক্যাম্পেইন শেষে বাকি থাকলে আবার Completed (বাকি → Additional Profit) অথবা আবার Carry Forward করা যায় — যেকোনো পরিমাণ, যেকোনো রাউন্ড। ধোঁয়া-পরীক্ষায় carry → নতুন ক্যাম্পেইন → আবার carry ($30 → $30 → held $30) যাচাই হয়েছে।
- **হিসাবের নিয়ম (সব ধরে):** carried ডলার কখনো Additional Profit নয়; margin/rate আবার লাগে না; ফান্ড ছোঁয়া হয় না; Additional Profit সেকশনে carried পরিমাণ বাদ; ফান্ড লোডে profit credit-এ carried পরিমাণ বাদ; টাকার পুরো trail আছে দুই দিকেই।
- **Bridge:** `update_transaction`-এর status allow-list-এ 'Carry Forward' যোগ; bridge থেকে CF করলে পুরো বাকি carry হয়, কাস্টমার outbox-এ যায়, result-এ `carriedForwardUsd` + `heldCreditUsd` ফেরে; CF থেকে অন্য স্ট্যাটাসে গেলে held credit void হয়; CF tx ডিলিট করলে held credit void হয়। নতুন bridge কমান্ড kind যোগ হয়নি।
- **ফাইল:** `src/core.js` — `heldEntries`, `heldCredit`, `carryForwardLeftover`, `applyCarryForward`, `voidCarryForward`, `consumeHeldCredit` (FIFO); `calcTx`-এ `carriedIn`/`isCarryFwd`, CF-এ `additionalProfit = max(0, leftover − carriedOut)`; `src/app.js` — ব্যাজ, ৭ জায়গায় spend-guard, `carryForwardTx(id)` ডায়ালগ, deposit-type ফর্ম, প্রোফাইল সেকশন, detail লাইন, অ্যালার্ম লুকানো; `src/i18n.js` — ২২টি `cf.*` কী + স্ট্যাটাস (EN + BN, মোট ৭৬৬ কী); `src/bridge-commands.js`; `src/report.js` (low-balance চেকে CF বাদ); `src/styles.css` (`.b-CarryForward`)। `src/alarm.js` ছোঁয়া হয়নি।

### ২. অ্যালার্ম কাস্টম-নোট ঠিক (dev/v2.6.1 থেকে মার্জ — আলাদা রিলিজ নয়)

- **মূল কারণ (প্রমাণিত):** কাস্টম-নোট input ডায়ালগের সবার শেষে ছিল (লেবেল → ৮টি চিপ → input); কনটেন্ট মোডাল ভিউপোর্ট ছাড়িয়ে যেত — PC 1280px-এ 766px বনাম 736px; ফোন 360px-এ 52px নিচে, 320px-এ 222px নিচে; স্ক্রলের ইঙ্গিত ছিল না, তাই ব্যবহারকারী ঘরটি দেখতেই পাননি।
- **ঠিক:** input এখন **চিপের ওপরে** ("Write your own note" / "নিজের নোট লিখুন"); PC-তে ডায়ালগ এক কলাম; টগল/রেডিও লেবেলের পাশে; "Will ring at" প্রিভিউ এক লাইনে (39px)। CDP টাইপিংয়ে যাচাই: টাইপ → সেভ → আবার খুললে কাস্টম নোট থাকে; চিপ → টাইপ → সেভে "চিপ + আরও"; খালি রাখলে চিপের নোট; ২৫০ অক্ষরে ২০০-তে থামে। D5 (`alarm.invalid` কী EN+BN — Feb-30-এ সঠিক মেসেজ), D6 (relative মোডে ঘণ্টা ২৩/মিনিট ৫৯ clamp), D7 (settled→Completed migration-এ অ্যালার্ম বন্ধ), D8 (অব্যবহৃত `isDue` তোলা, নোট ২০০ অক্ষরে কাটা)।
- **D1 — ব্যানারের "Go to campaign" কাটা (বাতিল — ভুল রিপোর্ট ছিল):** নিজে আবার মেপেছি — 1280px-এ বোতামের right=1265, 1360px-এ right=1345; ব্যানার + ভিউপোর্ট দুটোর ভেতরেই পুরো; স্ক্রিনশট পড়ে দেখা হয়েছে, ৫টি বোতামই পুরো দেখা যায়। D1-এ কোনো বদল করা হয়নি।
- **ফাইল (মার্জ `fb2aa2d`, ২৭টি ফাইল):** `src/app.js` (ফর্ম এক কলাম, input চিপের ওপরে), `src/styles.css`, `src/i18n.js` (`alarm.invalid`), `src/alarm.js` (D6/D8), `src/core.js` (D7 ফ্ল্যাগ + D8 slice — শুধু এটুকুই, গণিত ছোঁয়া হয়নি)।

### ৩. ফোনে PDF ঠিক (ব্যবহারকারীর রিপোর্ট — আসল ফোনে PDF তৈরি/ডাউনলোড হতো না)

- **মূল কারণ (প্রমাণিত, কোড পড়ে):** `src/app.js`-এর `downloadPdfDoc` ডাকত `isCapacitorEnv()` — কিন্তু ওই ফাংশন ছিল শুধু `src/sync-firebase.js`-এর factory closure-এর ভেতরে (কখনো global হয়নি)। ফোনে `isElectron()` false, তাই `downloadPdfDoc` `savePdfOnPhone`-এ পৌঁছনোর আগেই `ReferenceError: isCapacitorEnv is not defined` খেয়ে থেমে যেত — ট্যাপে কিছুই হতো না, টোস্ট নেই, এরর নেই — ঠিক ব্যবহারকারীর রিপোর্টের মতো। PC-তে Electron শাখা আগে ফেরে, তাই PC কখনো ভাঙেনি। v2.5.9-এর টেস্ট শুধু সোর্স-স্ট্রিং দেখত আর `savePdfOnPhone` সরাসরি ডাকত — আসল dispatch পথ কখনো চলেনি, তাই বাগটি শিপ হয়েছিল।
- **ঠিক:** `app.js`-এ স্থানীয় `isCapacitorEnv` সংজ্ঞা (window.Capacitor চেক); `savePdfOnPhone` এখন `{ok, method}` / `{ok:false, error}` ফেরে আর ঠিক একটাই সত্য টোস্ট দেয় — Filesystem লেখা ব্যর্থ হলে চেপে যাওয়া এরর আর নয়, Share বাতিল (ফাইল ফোনেই আছে → saved টোস্ট) বনাম আসল Share এরর (কারণসহ এরর টোস্ট) আলাদা; মরা `window.open` পথ তোলা হয়েছে (Capacitor WebView-এ ওটা কিছু করে না, তবু success টোস্ট দিত); `loadScript`-এর ব্যর্থ-ক্যাশ ঠিক — ব্যর্থ লোড আবার চেষ্টা করা যায়।
- **Fallback:** html2canvas ভাঙলে এখন text-only jsPDF পথ (`MobilePdf.textPdfBytes`) — ইংরেজি লেবেল/সংখ্যা/রসিদ নম্বর ঠিক থাকে; jsPDF-এর built-in ফন্টে বাংলা glyph নেই, তাই বাংলা লেবেল/নাম fallback-এ বাদ যায় (শুধু শেষ-ভরসার পথ; মূল পথে বাংলা ঠিক থাকে)। ধোঁয়া-পরীক্ষায় html2canvas জোর করে ভাঙিয়ে যাচাই: text PDF-ই সেভ + Share হয় (`viaText`, আসল `%PDF` bytes)।
- **PC পথ অপরিবর্তিত** (`window.print` / `printToPDF`) — রসিদ + ইনভয়েস PDF আগের মতোই ১ পৃষ্ঠায় Downloads-এ যায় (ধোঁয়া-পরীক্ষায় যাচাই)।
- **ফাইল:** `src/app.js` (`isCapacitorEnv`, `savePdfOnPhone` পুনর্লেখন, `downloadPdfDoc` smoke হুক), `src/mobile-pdf.js` (`loadScript` retry, `textPdfBytes`)। নতুন টেস্ট `test/mobile-pdf-270.test.js` (৯টি চেক)।

### ৪. Drive টোকেন মেয়াদোত্তীর্ণ ঠিক (আইটেম ৪৩ — ব্যবহারকারীর রিপোর্ট: সাইন-ইনের পরেও একই লাল নোটিফিকেশন)

- **মূল কারণ (প্রমাণিত, কোড পড়ে — ২টি আসল ত্রুটি):** **D1 — stale state:** `bridgeState.lastError` মুছত শুধু সফল Drive কলের পর (`setBridgeError(null)`); সফল সাইন-ইন/re-auth কখনো মুছত না — তাই নতুন টোকেন নিয়েও পুরনো "expired" ব্যানার/টোস্ট থেকে যেত। আর `ensureDriveToken` সফলের পর `scheduleFirstBridgeCycle(5000)` ছিল no-op (টাইমার আগেই বসা থাকলে বা `firstBridgeCycleDone` true হলে কিছু করত না) — তাজা টোকেন যাচাইয়ের চক্র চলত না। **D2 — নীরব recovery চেষ্টাই হতো না:** টোকেন শুধু না থাকলে অটো চক্র `ensureDriveToken({interactive:false})` থেকে সঙ্গে সঙ্গে false ফিরত — নীরব refresh-এর চেষ্টা ছাড়াই। (টোকেন শুধু মেমরিতে থাকে — দাঁড়িয়ে থাকা নিয়ম, বদলায়নি; Google access টোকেন ~১ ঘণ্টা চলে; Firebase SDK নিজে refresh করে না। লাল নোটিফিকেশনটি লাল এরর টোস্ট `.toast.err`; ব্যানার নিজে amber।)
- **ঠিক:** নতুন `clearStaleDriveError()` (`driveState.lastReauthError = null` + `setBridgeError(null)` → ব্যানার লুকায়) — প্রতিটি তাজা-টোকেন পথে ডাকা হয় (`ensureDriveToken` সফল, `authGoogle` সফল, `authLinkGoogle` সফল, বুট redirect ফেরত); তারপর জোর করে যাচাই-চক্র `scheduleFirstBridgeCycle(5000, true)` — নতুন টোকেন আসলেই খারাপ হলে সেই চক্রই আবার এরর দেখাবে। নতুন `trySilentDriveRefresh()` (ফোন: নেটিভ refresh; PC: `prompt:'none'` নীরব re-auth; পপ-আপ নয়) — টোকেন না থাকা শাখায় (`runBridgeCycle` + `refreshBridgeStateFile`) হাল ছাড়ার আগে চেষ্টা হয়। `scheduleFirstBridgeCycle(delayMs, force)` — force=true হলে আসলেই আবার বসে (পুরনো টাইমার মুছে, `firstBridgeCycleDone=false`); force ছাড়া আগের no-op আচরণ একই। আগের recovery (401 → মরা টোকেন মুছে → নেটিভ refresh → নীরব web → interactive, সর্বোচ্চ একবার) ছোঁয়া হয়নি; টোকেন কখনো ডিস্কে লেখা হয় না।
- **যাচাই (ধোঁয়া-পরীক্ষা, ব্যবহারকারীর রিপোর্টের হুবহু পুনরাবৃত্তি):** 401 সিড করে ব্যানার দেখানো → re-auth stub (তাজা টোকেন) + manual চক্র → **`lastError === null`, ব্যানার লুকানো** (একটাই সাইন-ইনে, লাল নোটিফিকেশন আর নেই); ৫ সেকেন্ড পর জোর-করা যাচাই-চক্র চলে (`done`, reason `ok`); টোকেন না থাকলে অটো চক্র নীরব refresh-এ ফেরে (silent একবার, reason `ok`, `not-linked` নয়)।
- **ফাইল:** `src/app.js` (`clearStaleDriveError`, `trySilentDriveRefresh`, `scheduleFirstBridgeCycle` force, `ensureDriveToken`/`authGoogle`/`authLinkGoogle`/বুট পথ)। নতুন টেস্ট `test/drive-token-270.test.js` (৬টি চেক)। **সৎ সীমা:** আসল ডিভাইসের ঠিক কারণ কোড থেকে প্রমাণ করা যায় না (ফোন/PC হাতে নেই) — ঠিকটি প্রমাণিত stale-state + অনুপস্থিত-silent-recovery ত্রুটির ওপর; লাইভ PC ↔ ফোন যাচাই ব্যবহারকারীর হাতে বাকি।

### ফাইল (কোড কমিট `4cf4c05`, ৩৫টি ফাইল, +1341/−210)

- `src/core.js` — Carry Forward মডেল + ফাংশন (উপরে ১); `src/app.js` — CF UI + PDF dispatch/ফলব্যাক + Drive D1/D2/D3; `src/i18n.js` — `cf.*` ২২টি কী + `status.Carry Forward` (EN + BN); `src/bridge-commands.js` — CF স্ট্যাটাস; `src/report.js`; `src/styles.css` — `.b-CarryForward`; `src/mobile-pdf.js` — retry + text fallback; `src/alarm.js` — শুধু মার্জ করা D6/D8; `src/drive-updater.js`, `src/index.html`, `package.json`, `android/app/build.gradle`, `MainActivity.java` — version 2.7.0 / code 34।
- Tests: নতুন `test/carry-forward.test.js` (১৮), `test/mobile-pdf-270.test.js` (৯), `test/drive-token-270.test.js` (৬), `test/review-fixes-261.test.js` (১৮, অ্যালার্ম মার্জ); স্ট্যাটাস তালিকা যাচাই করে এমন পুরনো টেস্ট আপডেট (`review-fixes-254/256/257/258/260`, `i18n.test.js`)।

### এখনো খোলা (এই সংস্করণের বাইরে)

- v2.6.0-এর D2 (320px nav "Transactions" কাটা), D3 (FAB Active badge ঢাকে, 320px), D4 (FAB chevron ছোঁয়, 360px) — ঠিক করা হয়নি, খোলা আছে।
- ফোনের অ্যালার্ম ডায়ালগে শেষ চিপের সারির নিচের ~৮px sticky ফুটারের নিচে যায় (360px-এ chips bottom 735, footer top 727) — input-এ কোনো প্রভাব নেই (সেটা পুরো দেখা যায়); চিপ দেখতে ৩২px স্ক্রল করতে হয়। Cosmetic, রেকর্ড করা হলো।
- উপরের "যা যাচাই হয়নি" দেখুন — আসল ফোনে অ্যালার্ম বাজা, লাইভ Drive নীরব re-auth, লাইভ PC ↔ ফোন Carry Forward সিঙ্ক, আসল ফোনে PDF সেভ/শেয়ার।

---

# CHANGELOG_FIXES.md — v2.6.0 (নতুন ফিচার: অ্যালার্ম সিস্টেম — ক্যাম্পেইনের অ্যালার্ম, ফোন বন্ধ থাকলেও বাজবে)

> **শাখা:** `dev/v2.6.0` (ভিত্তি v2.5.9, commit `5594cee`)। **কোড কমিট:** `9629727` (অ্যালার্ম সিস্টেম, ৩০টি ফাইল)। **সংস্করণ সর্বত্র:** 2.6.0 / Android versionCode 33। **GitHub-এ push করা হয়নি, Release
> বানানো হয়নি** — ব্যবহারকারীর অনুমতি ছাড়া হবে না।
>
> **আর্থিক নিয়ম (অপরিবর্তনীয়):** `usedShown` (Completed Used = পুরো প্রাপ্ত ডলার) বদলানো হয়নি।
> **`src/core.js`-এর গণিত একদম ছোঁয়া হয়নি** — শুধু `ensure()`-এ অ্যালার্ম ফিল্ডের ন্যূনতম
> additive normalization যোগ হয়েছে (টাকার হিসাবের লাইন একটিও বদলায়নি)।
>
> **ব্যবহারকারীর নির্দেশ (9 Dec 07:41–07:49):** ফোনে অ্যালার্ম ম্যান্ডেটরি — অ্যাপ বন্ধ থাকলেও
> যাতে কাজ করে। ডিজাইন অনুমোদিত 07:49 ("তোমার প্রত্যেকটা আইডিয়াই আমার ভালো লেগেছে")। প্রতিটি
> ঠিক আসল রেন্ডার করা আউটপুটে (headless smoke, ফোন 360px/320px + PC 1280px) যাচাই করা হয়েছে,
> শুধু কোড পড়ে নয়। v2.6.0-এর প্রতিটি স্ক্রিনশট পড়ে দেখা হয়েছে (তালিকা নিচে)।

## পরীক্ষার সারাংশ

- **`npm test`:** ৩১টি ফাইল, **৩২৩ PASS, ০ FAIL** (ভিত্তি v2.5.9: ২৮২ PASS; নতুন
  `test/alarm.test.js`-এ ২১টি চেক + `test/review-fixes-260.test.js`-এ ২০টি চেক = +৪১। পুরনো
  টেস্টগুলোতে সংস্করণ 2.5.9/code 32 → 2.6.0/code 33 আপডেট করা হয়েছে — ব্যতিক্রম: 257-এর
  মক GitHub release `tag_name: 'v2.5.9'` / `r.latest === '2.5.9'` মক ডাটা, সংস্করণ স্ট্যাম্প
  নয়, তাই অপরিবর্তিত রাখা হয়েছে।)
- **Headless Electron smoke (`~/workspace/.build-tools/scratch/v260-verify/smoke260.js`, ১৮৮টি চেক):**
  src mode — রান ৪: **১৮৮/১৮৮ PASS**; প্রতিটিতে **০ JS console এরর/এক্সেপশন**। আসল `data.json`
  অপরিবর্তিত। (রান ৩: ১৮৬/১৮৮ — ২টি ব্যর্থতা ছিল smoke স্ক্রিপ্টের ভুল চেক, অ্যাপের বাগ নয়:
  অ্যাপ সঠিক টোস্ট দেখিয়েছিল "Alarm cancelled — the campaign is completed" ও সঠিক updater
  রিলিজ v2.6.1 ফেরত দিয়েছিল; চেক দুটি ঠিক করে পুরো রান আবার চালানো হয়েছে। রান ১–২-এও
  smoke স্ক্রিপ্টের বাগ ধরা পড়ে — eval `\n` escaping, `#tbl editTx` ভুল সিলেক্টর (PC
  টেবিলে edit বোতাম নেই — Edit থাকে tx detail মোডালের ভেতরে)।) asar (packaged) mode:
  রান ১: **১৮৮/১৮৮ PASS**; রান ২ (repeat): **১৮৮/১৮৮ PASS**; প্রতিটিতে **০ JS console এরর/এক্সেপশন** (নতুন dist থেকে — v2.6.0 asar-এ অ্যালার্ম কোড আছে) — Desktop 1280px + ফোন 360px + 320px, স্ক্রিনশট (gate, alarm banner, alarm dialog, receipt modal, receipt modal signed, phone PDF)।
- **E2E:** লগইন → Dashboard → Customer list → কাস্টমার খোলা → Add Spend +$2 (tx-3) →
  Dashboard KPI + কাস্টমার সারি বদলায় ($36.71 → $34.71) → Set Total Spend দিয়ে ফেরত ($30) —
  ডাটা এক স্ক্রিন থেকে অন্য স্ক্রিনে ঠিকমতো যায় (v2.5.9-এর E2E-ই, ১৮৮টি চেকের ভেতরে)।
- **APK:** versionCode 33 / versionName 2.6.0, 9,377,849 বাইট (সাইন করা), SHA-256 `6e53a1b72aaca1fc0711936ec37779d723de1ae29699461699dba8347a2e8ba4`; একই debug keystore দিয়ে সাইন (signer SHA-256 `a007c3e0…c9d0`, SHA-1
  `35e1d6e5…69ba` — আগের সব সংস্করণের সঙ্গে একই); ভেতরের src ফাইল কমিট করা src-এর সঙ্গে
  হুবহু মেলে (SHA-256 যাচাই); dex ৭টি (frozen .dex/.2/.3 + 4 + 5 + 6 + **7 নতুন** —
  LocalNotifications), ০ overlap (dexdump-এ যাচাই); capacitor.plugins.json-এ
  LocalNotifications + Filesystem + Share + GoogleAuth।
- **PC exe আইকন:** win-unpacked exe থেকে আইকন বের করে `build/icon.png`-এর সঙ্গে তুলনা —
  **48px: 2304/2304 পিক্সেল হুবহু, 256px: 65536/65536 পিক্সেল হুবহু (max diff 0)**। Setup.exe
  84,498,896 বাইট, SHA-256 `7829106e684129cce1bfe271efd88a8d875ee84c4377fa299fcb671f51412c58`; Portable-2.6.0.exe নেই।
- **যা যাচাই হয়নি (স্পষ্ট করে):** আসল Android ফোনে অ্যাপ-বন্ধ অবস্থায় অ্যালার্ম বাজা,
  exact-alarm অনুমতির ফ্লো, রিস্টার্টের পর অ্যালার্ম থাকা, লাইভ PC ↔ ফোন অ্যালার্ম সিঙ্ক
  (মক Capacitor-এ প্রমাণিত, আসল ফোনে বাকি); আসল ফোনে PDF সেভ/শেয়ার (আইটেম ৪৮ — মক-এ
  প্রমাণিত, আসল ফোনে বাকি), আসল PC-তে পপ-আপ Google লগইন (আইটেম ৪৬), লাইভ Google-এ PC
  নীরব re-auth (আইটেম ৪৩), লাইভ Firestore-এ আসল PC ↔ আসল ফোন দুই ডিভাইসে সিঙ্ক (আইটেম
  ৪৪), ব্যবহারকারীর আসল db-তে লাইভ Additional Profit ক্রেডিটের মান (আইটেম ২১),
  `window.print()` ডায়ালগ (আইটেম ৭), ফোনের আপডেটার (আইটেম ২৪), আর ফোনে কোন ভার্সন চলছে
  (Settings-এ দেখে নিশ্চিত করতে হবে)।

## স্ক্রিনশট যাচাই (সব পড়ে দেখা হয়েছে — src রান ৪)

- **PC 1280px:** gate (locked), **অ্যালার্ম ব্যানার — Test Customer (নাম) → খরচ চেক করতে হবে
  (নোট) → 9 Dec 2026, 03:24 (সময়), Dismiss / After 1 hour / After 2 hours / After 3
  hours / Go to campaign**, transactions (Running সারিতে ঘণ্টা আইকন, tx-3-এ হলুদ/চালু আইকন,
  Karim-এর Completed সারিতে কোনো আইকন নেই), dashboard, customers, fund, reports, settings
  (Version 2.6.0), audit, receipt modal (লোগো + দুই টাইটেল + ফুটার + তারিখ, Used $28.21 /
  $0.00 — অপরিবর্তিত), receipt modal signed (seal + signature উপরে-নিচে, কোনো লেবেল নেই),
  invoice modal, profile।
- **ফোন 360px:** **অ্যালার্ম ডায়ালগ — "Set alarm — Rahim Uddin", তারিখ মোড (Date 12/09/2026
  + Time 04:26 AM), "Alarm off" প্রিভিউ, নোটে ৮টি চিপ সব দেখা যায় ("ফান্ড লোড করতে হবে"
  চিপটি সিলেক্টেড — আগের সেভ করা নোট), Cancel/Save ফিট**, dashboard, customers, fund,
  reports, settings, audit, receipt modal।
- **ফোন 320px:** **অ্যালার্ম ডায়ালগ — আপেক্ষিক মোড ("After some time" সিলেক্টেড, Days 0 /
  Hours 2 / Minutes 0 — আগের সেভ করা মোড), ৮টি চিপ, কোনো horizontal overflow নেই**,
  tx কার্ড (Running কার্ডে ঘণ্টা আইকন, Karim-এর Completed কার্ডে কোনো আইকন নেই — শুধু
  View/Note/Profile), dashboard, customers, profile।
- **PDF (pdftoppm-এ রেন্ডার করে দেখা + pdftotext):** PC receipt PDF (1 পাতা A4), phone PDF
  (1 পাতা A4), invoice PDF (1 পাতা) — সব অপরিবর্তিত লেআউট।

---

## ১–৪৯: v2.5.8 (৪৪টি) + v2.5.9 (৫টি) — v2.6.0-এ regression যাচাই (সব PASS)

v2.5.8-এর ৪৪টি ও v2.5.9-এর ৫টি সংশোধন v2.6.0-এর smoke-এ (source + asar) আবার রেন্ডার করা
আউটপুটে যাচাই করা হয়েছে — কোনোটিতেই regression নেই। বিস্তারিত মূল কারণ/পরিবর্তন v2.5.8 ও
v2.5.9 অংশে (নিচে); এখানে v2.6.0-এর যাচাই-ফল: সব PASS (আইটেম ২ Completed নীল বার, ৫ Karim
তালিকায় $0, ৬ আসল PDF, ৮ Additional Profit $8.21 + ক্রেডিট, ১২ Generate Report Now, ১৩
Reports History, ১৯ tx সাজানো, ২৬/২৭/২৮ Completed কার্ড, ২৯/৩৭ কাস্টমার সাজানো, ৩০/৩১/৩৩
tx কার্ড, ৩২ আইকন 20px/stroke 2.25, ৩৪ Fund মোবাইল View+Edit, ৩৫/৪১ Reports Receipt, ৩৬
Dashboard লেআউট, ৪২/K Settings রসিদ কাস্টমাইজেশন, ৪৩ নীরব re-auth + ব্যানার (মক), ৪৪
তিনমুখী সিঙ্ক (মক), ৪৫ Activity log (PC 24 / ফোন 25 এন্ট্রি), ৪৬ gate-এ শুধু popup Google,
৪৭ রসিদ মোডাল অপরিবর্তিত, ৪৮ ফোন PDF bytes (%PDF header), ৪৯ কাস্টমার-ভিউ হিসাব)।

---

## অ্যালার্ম সিস্টেম (নতুন ফিচার — ব্যবহারকারীর অনুমোদিত ডিজাইন, issue-list section S, 9 Dec 2026 07:49)

- **এক ক্যাম্পেইনে এক অ্যালার্ম।** প্রতিটি ক্যাম্পেইন কার্ডে (ফোন) ও PC transactions টেবিলে
  ঘণ্টার আইকন — চাপ দিলে অ্যালার্ম ডায়ালগ। Completed ক্যাম্পেইনে আইকন নেই, অ্যালার্ম নেই।
- **On/Off টগল।** OFF = অ্যালার্ম বাতিল, কখনো বাজবে না। ON = সময় সেট।
- **দুইভাবে সময়:** (ক) তারিখ দিয়ে — তারিখ + সময় (যেমন 10 Dec, 15:00); (খ) আপেক্ষিক —
  "X দিন, Y ঘণ্টা, Z মিনিট পর" (যেমন ২ দিন ৩ ঘণ্টা পর)। দুইভাবেই সেভের আগে সঠিক
  তারিখ+সময় প্রিভিউ দেখায় ("Will ring at: …")।
- **নোট:** ৮টি আগে-থেকে-ঠিক-করা নোট চিপ হিসেবে, ঠিক এই ক্রমে — খরচ চেক করতে হবে / টাকার
  জন্য ফোন দিতে হবে / অর্ডার কমপ্লিট হওয়ার শেষ সময় / ক্যাম্পেইন শেষ হচ্ছে / ব্যালেন্স কম —
  ক্লায়েন্টকে জানাতে হবে / ফান্ড লোড করতে হবে / ক্লায়েন্টকে আপডেট দিতে হবে / লিড চেক করতে
  হবে — সাথে custom নোটের ফিল্ড। **নিজের নোট লিখলে সেটাই ব্যবহৃত হয়** (চিপ override করে না);
  চিপে চাপ দিলে নোট ফিল্ডে বসে।
- **বাজলে যা দেখায়:** মালিকের নাম (ওপরে) → নোট → সময়। অ্যাকশন: Dismiss, Snooze **১/২/৩
  ঘণ্টা** (১০ মিনিট নয়), "Go to campaign" (ক্যাম্পেইন খোলে)।
- **ফোন (ম্যান্ডেটরি):** অ্যাপ বন্ধ থাকলেও বাজে — `@capacitor/local-notifications@6.1.0`
  (Capacitor 6 compatible) দিয়ে OS-স্তরে সিডিউল; শব্দ + ভাইব্রেশন; নোটিফিকেশনে চাপ দিলে
  ক্যাম্পেইন খোলে; Snooze/Dismiss অ্যাকশন। AndroidManifest-এ POST_NOTIFICATIONS (Android
  13+), SCHEDULE_EXACT_ALARM (Android 12+ — প্লাগইন নিজে ঘোষণা করে না, অ্যাপ ঘোষণা করে),
  RECEIVE_BOOT_COMPLETED, WAKE_LOCK। ডায়ালগ খুললে `checkExactNotificationSetting()` দিয়ে
  exact-alarm অনুমতি চেক হয় — না থাকলে সতর্কতা + সেটিংস খোলার বোতাম (অনুমতি ছাড়া অ্যালার্ম
  ১০–৩০ মিনিট দেরি হতে পারে)। `allowWhileIdle` (Doze-এও বাজে)। রিস্টার্টের পর প্লাগইনের
  নেটিভ রিসিভারগুলো (TimedNotificationPublisher, NotificationDismissReceiver,
  LocalNotificationRestoreReceiver, directBootAware) অ্যালার্ম আবার রেজিস্টার করে; অ্যাপের
  `reconcileAlarms()` (প্রতি স্টার্টে) দ্বিতীয় নিরাপত্তা। JS timer/setTimeout ব্যবহার করা
  হয়নি (অ্যাপ বন্ধ হলে মরে যায়)। `@capgo/capacitor-rich-notifications` ব্যবহার করা হয়নি
  (Capacitor 9 লক্ষ্য করে; অ্যাপ Capacitor 6.2.4)।
- **PC:** একই ডায়ালগ, একই ফিল্ড। সফটওয়্যার খোলা থাকলে হলুদ ব্যানার (নাম → নোট → সময়) +
  শব্দ (WebAudio ৩× 880 Hz বীপ); বন্ধ থাকলে কিছু নয় — ব্যবহারকারী এটা মেনে নিয়েছেন।
- **সিঙ্ক:** অ্যালার্ম transaction-এর ওপরেই থাকে (`tx.alarm = {enabled, mode, fireAt, note,
  days, hours, minutes}`) — আলাদা store নেই। বিদ্যমান whole-record Firestore push-এ সিঙ্ক
  হয় — PC-তে সেট করলে ফোনে বাজে, ফোনে সেট করলে PC-তে আসে (একই absolute timestamp ms-এ,
  একই notification id — tx id-র djb2 hash, ধনাত্মক 31-bit int, সব ডিভাইসে একই; smoke-এ
  প্রমাণিত tx-1 → 90774512)। পুরনো transaction (alarm ফিল্ড নেই) = কোনো অ্যালার্ম নেই
  (backward compat)। `.itcb` ব্যাকআপে অ্যালার্ম স্বয়ংক্রিয়ভাবে থাকে (পুরো db-ই ব্যাকআপ)।
- **অটো-ক্যানসেল:** ক্যাম্পেইন Completed হলে (tx ফর্ম, ব্রিজ কমান্ড, বা delete — যেভাবেই হোক)
  অ্যালার্ম নিজে থেকে বাতিল হয় — pending নোটিফিকেশন ক্যানসেল + অ্যালার্ম মোছা + টোস্ট "Alarm
  cancelled — the campaign is completed"। Completed ক্যাম্পেইনের অ্যালার্ম কখনো বাজে না।
  `applyCompleted` status-guarded (non-Completed tx-এ চালানো যায় না — unit টেস্ট এই ফাঁক
  ধরে, implementation ঠিক করা হয়েছে)।
- **v1 স্কোপ:** ONE-TIME অ্যালার্ম মাত্র — repeat (daily/weekly) নেই। সময় device local
  (Asia/Dhaka) — fire time absolute timestamp (ms) হিসেবে সংরক্ষিত হয়, তাই PC ও ফোন একমত।
- **ফাইল:** নতুন `src/alarm.js` (~17 KB UMD — preset, snooze, compute/normalize/payload/id,
  প্লাগইন ব্রিজ, reconcile, isDue/isMissed — missed ৫ মিনিট পর); `src/app.js` (ঘণ্টা আইকন +
  `alarmBtnHtml`, `openAlarmDialog` — সেভের সময় overlay DOM সরাসরি পড়ে, modal-এর সংগৃহীত
  `data` দিয়ে নয়, কারণ checkbox/radio মান সেখানে নির্ভরযোগ্য নয় — `scheduleAlarmForTx`,
  ব্যানার, শব্দ, 30 সেকেন্ডের চেকার, reconcile, action handler; hook: txForm onSave,
  bridge apply, delTx/delTxForm, doSync, init, `#alarmBanner` ক্লিক, ৬টি actions-map এন্ট্রি,
  ৮টি `__CMSDB_TEST__` hook); `src/i18n.js` (৩০টি `alarm.*` কী EN+BN); `src/core.js`
  (`ensure()`-এ শুধু অ্যালার্ম normalization); `src/index.html` (`alarm.js` script +
  `#alarmBanner`); `src/styles.css` (`.alarm-btn.on` হলুদ, `.alarm-toggle`, `.note-chip`,
  `.alarm-warn`, `#alarmBanner` — ব্রিজ ব্যানার থেকে আলাদা হলুদ, ≤820px-এ stack);
  AndroidManifest (৪টি permission), build.gradle (versionCode 33), package.json
  (local-notifications 6.1.0 + version 2.6.0), package-lock.json।
- **পরীক্ষা:** unit ২১টি চেক (দুই compute মোড, ভুল/খালি/অতীত সময় বাতিল — 2026-02-30 সহ,
  >365 দিন বাতিল, ৮টি preset নোট ঠিক ক্রমে, snooze [1,2,3], payload ক্রম নাম→নোট→সময়,
  notificationId স্থিতিশীলতা, normalizeAlarm, isDue/isMissed, applyCompleted-এর status
  guard, core.ensure backward compat, মক Capacitor schedule/cancel/checkExactAlarm/
  reconcile) + `review-fixes-260` ২০টি চেক (সংস্করণ স্ট্যাম্প, manifest permission,
  plugins.json এন্ট্রি, local-notifications 6.x, rich-notifications নেই, setTimeout সিডিউল
  নেই, repeat নেই, ডায়ালগ/ব্যানার কাঠামো, অটো-ক্যানসেল, আলাদা alarm store নেই, alarm.js
  লোড ক্রম, i18n EN+BN ৩০টি কী, Completed-এ আইকন নেই, src-এ Portable নেই)। Smoke
  (মক `window.Capacitor` LocalNotifications): PC ডায়ালগ — ৮টি চিপ ঠিক ক্রমে, প্রিভিউ
  "Will ring at: 9 Dec 2026, 04:16", আপেক্ষিক 2d/3h → "11 Dec 2026, 06:16", fireAt ঠিক
  save+51h, চিপ নোট ভরে, custom নোট override করে, মক schedule payload (id 90774512,
  title = নাম, body = custom নোট + newline + সময়, allowWhileIdle, ALARM, dismiss/
  snooze-1/2/3 অ্যাকশন), toggle-off ক্যানসেল করে, PC ব্যানার (নাম→নোট→সময়, স্ক্রিনশট),
  Snooze 2h ঠিক +7,200,000 ms, Dismiss, Go to campaign, OS নোটিফিকেশন ট্যাপে ক্যাম্পেইন
  খোলে, Completed অটো-ক্যানসেল (tx detail মোডাল দিয়ে — status পরে Running-এ ফেরানো
  হয়েছে)। ফোন 360px + 320px: Running কার্ডে ঘণ্টা, Completed কার্ডে নেই, ডায়ালগে ৮টি চিপ,
  কোনো horizontal overflow নেই (স্ক্রিনশট পড়ে দেখা)।
- **Smoke-এ ধরা ঠিক (এই বিল্ড):** (১) ডায়ালগ টগল প্রথমে অ্যাপের `.switch` বোতাম কম্পোনেন্ট
  দিয়ে বানানো হয়েছিল — টেস্টের আগেই ধরা পড়ে; native styled checkbox `class="alarm-toggle"`
  দিয়ে বদলানো হয়েছে (`.switch` ডায়ালগ সেভ পথে নির্ভরযোগ্য boolean দেয় না)। (২)
  `applyCompleted`-এর status guard — unit টেস্ট প্রমাণ করে non-Completed tx-ও "completed"
  করা যেত; implementation ঠিক করা হয়েছে, টেস্ট রাখা হয়েছে।

---

# CHANGELOG_FIXES.md — v2.5.9 (৫টি সংশোধন: Activity log + ব্রাউজার লগইন তোলা + পেশাদার রসিদ + ফোনে PDF সেভ + কাস্টমার-ভিউ হিসাব)

> **শাখা:** `dev/v2.5.9` (ভিত্তি v2.5.8, commit `d658eb3`)। **কোড কমিট:** `6a3018d` (৫টি আইটেম + smoke-এ ধরা ৩টি regression, ৩৫টি ফাইল)।. **সংস্করণ সর্বত্র:** 2.5.9 / Android versionCode 32। **GitHub-এ push করা হয়নি, Release বানানো হয়নি** — ব্যবহারকারীর অনুমতি ছাড়া হবে না।
>
> **আর্থিক নিয়ম (অপরিবর্তনীয়):** `usedShown` (Completed Used = পুরো প্রাপ্ত ডলার, যেমন Faisal $25.26 খরচ / $27.64 প্রাপ্ত / Used $27.64 / ১০০% / বাকি $0) বদলানো হয়নি। **`src/core.js`-এর গণিত একদম ছোঁয়া হয়নি।** আইটেম ৪৯-এ শুধু কাস্টমার-মুখী রসিদ/ইনভয়েসে `used` (আসল Meta খরচ)-এর বদলে `usedShown` দেখানো হয় — ব্যবহারকারীর নিশ্চিত সিদ্ধান্ত (9 Dec ~07:39)। Dashboard/profile/internal ভিউয়ে আসল খরচ + Additional Profit আগের মতোই থাকে।
>
> **ব্যবহারকারীর নির্দেশ (9 Dec 07:24 + 07:37):** ভালোভাবে রিভিউ করো; যা বলা হয়েছে সেই অনুযায়ী ভালোভাবে যাচাই করো; বারবার স্মোক টেস্ট করো; এন্ড-টু-এন্ড টেস্ট করো; প্রত্যেকটা UI স্ক্রিনশট অনুযায়ী দেখো, তারপরে ফাইল বানাও। প্রতিটি ঠিক আসল রেন্ডার করা আউটপুটে (headless smoke, ফোন 360px/320px + PC 1280px) যাচাই করা হয়েছে, শুধু কোড পড়ে নয়। v2.5.9-এর প্রতিটি স্ক্রিনশট পড়ে দেখা হয়েছে (তালিকা নিচে)।

## পরীক্ষার সারাংশ

- **`npm test`:** ২৯টি ফাইল, **২৮২ PASS, ০ FAIL** (ভিত্তি v2.5.8: ২৬৬ PASS; নতুন `test/review-fixes-259.test.js`-এ ১৭টি চেক — আইটেম ৪৫–৪৯ + regression; ২৫৫-এর ব্রাউজার-লগইন দুটি চেকের বদলে একটি removal চেক: ২৬৫ + ১৭ = ২৮২। ২৫৬/২৫৭/২৫৮-এর রসিদ-সংক্রান্ত চেক আইটেম ৪৯-এর নতুন নিয়মে (`usedShown`) আপডেট — Fund + audit এখনো raw `used` যাচাই করে।)
- **Headless Electron smoke (`~/workspace/.build-tools/scratch/v259-verify/smoke259.js`, ১৬৯টি চেক):** src mode — রান ৬: **১৬৭/১৬৭ PASS**; রান ৮: **১৬৯/১৬৯ PASS**; রান ৯ (repeat): **১৬৯/১৬৯ PASS**; প্রতিটিতে **০ JS console এরর/এক্সেপশন**। আসল `data.json` অপরিবর্তিত। (রান ১–৫ ও ৭-এ ধরা পড়া বাগগুলো নিচে "Smoke-এ পাওয়া বাড়তি ঠিক"-এ — সব ঠিক করে আবার চালানো হয়েছে।) asar (packaged) mode: রান ১: **১৬৯/১৬৯ PASS**; রান ২ (repeat): **১৬৯/১৬৯ PASS**; প্রতিটিতে **০ JS console এরর/এক্সেপশন** (নতুন dist থেকে — v2.5.9 asar-এ আইটেম ৪৫–৪৯-এর কোড আছে) — Desktop 1280px + ফোন 360px + 320px, স্ক্রিনশট (gate, audit, receipt modal, receipt modal signed, phone PDF)।
- **E2E:** লগইন → Dashboard → Customer list → কাস্টমার খোলা → Add Spend +$2 (tx-3) → Dashboard KPI + কাস্টমার সারি বদলায় ($36.71 → $34.71) → Set Total Spend দিয়ে ফেরত ($30) — ডাটা এক স্ক্রিন থেকে অন্য স্ক্রিনে ঠিকমতো যায়।
- **APK:** versionCode 32 / versionName 2.5.9, 9,340,782 বাইট, SHA-256 `28dfefdb14745639a7afde735e27dd6972d2b97c1ea04f291bc10342b6b55f1f`; একই debug keystore দিয়ে সাইন (signer SHA-256 `a007c3e0…c9d0`, SHA-1 `35e1d6e5…69ba` — v2.5.8-এর সঙ্গে একই); ভেতরের ১৪টি src ফাইল + ৩টি vendor ফাইল কমিট করা src-এর সঙ্গে হুবহু মেলে (SHA-256 যাচাই); dex ৬টি (frozen .dex/.2/.3 + 4 + 5 + 6), ০ overlap (dexdump-এ যাচাই); capacitor.plugins.json-এ Filesystem + Share + GoogleAuth।
- **PC exe আইকন:** win-unpacked exe থেকে আইকন বের করে `build/icon.png`-এর সঙ্গে তুলনা — **48px: 2304/2304 পিক্সেল হুবহু, 256px: 65536/65536 পিক্সেল হুবহু (max diff 0)**। Setup.exe 84,454,428 বাইট, SHA-256 `c008c756f57243c70d07c3f66afd2b9365045bda43c88e1cd1ba7a5f9474a83c`; Portable-2.5.9.exe নেই।
- **যা যাচাই হয়নি (স্পষ্ট করে):** আসল Android ফোনে PDF সেভ/শেয়ার (আইটেম ৪৮ — মক Capacitor-এ প্রমাণিত, আসল ফোনে বাকি), আসল PC-তে পপ-আপ Google লগইন (আইটেম ৪৬ — কোড পথ ঠিক, লাইভ Google-এ বাকি), লাইভ Google-এ PC নীরব re-auth (আইটেম ৪৩), লাইভ Firestore-এ আসল PC ↔ আসল ফোন দুই ডিভাইসে সিঙ্ক (আইটেম ৪৪), ব্যবহারকারীর আসল db-তে লাইভ Additional Profit ক্রেডিটের মান (আইটেম ২১), `window.print()` ডায়ালগ (আইটেম ৭), ফোনের আপডেটার (আইটেম ২৪), আর ফোনে কোন ভার্সন চলছে (Settings-এ দেখে নিশ্চিত করতে হবে)।

## স্ক্রিনশট যাচাই (সব পড়ে দেখা হয়েছে — run 8/9)

- **PC 1280px:** gate (locked — শুধু পপ-আপ "Continue with Google", ব্রাউজার বোতাম নেই), dashboard (আসল সংখ্যা), customers (সাজানো, Karim শেষে, শুধু WhatsApp + View), transactions (সাজানো, মোট ৳39,902 / $241.72), fund ($100.00 / $92.65 / $7.35), reports (বাংলা Generated report + Receipt বোতাম), settings (Version 2.5.9), **audit (expanded — 24 entries, আসল এন্ট্রি দেখা যায়)**, receipt modal (লোগো + দুই টাইটেল + টেবিল + ফুটার + তারিখ, Used $28.21 / $0.00), receipt modal signed (seal + signature উপরে-নিচে, কোনো লেবেল নেই), invoice modal (6 কলামের টেবিল, Used $28.21 / Left $0.00), profile।
- **ফোন 360px:** dashboard, dashboard (item 36), customers (কার্ডে Delete নেই, Total spend + + Spend + WhatsApp + View), fund (View + Edit সামনে + "PDF saved on the phone" টোস্ট দেখা যায়), reports (Receipt + WhatsApp), settings (Version 2.5.9), **audit (expanded — 25 entries)**, receipt modal (360px-এ টেবিল পুরো ফিট — Amount কলাম কাটা যায় না)।
- **ফোন 320px:** dashboard, customers, tx, profile — কোনো horizontal overflow নেই।
- **PDF (pdftoppm-এ রেন্ডার করে দেখা + pdftotext):** PC receipt PDF (1 পাতা A4 — লোগো + দুই টাইটেল + RCP নম্বর + তারিখ + টেবিল + মোট + ফুটার; profit/rate/margin কোথাও নেই), phone PDF (1 পাতা A4 — একই লেআউট, ছবি-ভিত্তিক), invoice PDF (1 পাতা)।

---

## ১–৪৪: v2.5.8-এর ঠিক, v2.5.9-এ regression যাচাই (সব PASS)

v2.5.8-এর ৪৪টি সংশোধন v2.5.9-এর smoke-এ (source + asar) আবার রেন্ডার করা আউটপুটে যাচাই করা হয়েছে — কোনোটিতেই regression নেই। বিস্তারিত মূল কারণ/পরিবর্তন v2.5.8 অংশে (নিচে); এখানে v2.5.9-এর যাচাই-ফল: সব PASS (আইটেম ২ Completed নীল বার, ৫ Karim তালিকায় $0, ৬ আসল PDF, ৮ Additional Profit $8.21 + ক্রেডিট, ১২ Generate Report Now, ১৩ Reports History, ১৯ tx সাজানো, ২৬/২৭/২৮ Completed কার্ড, ২৯/৩৭ কাস্টমার সাজানো, ৩০/৩১/৩৩ tx কার্ড, ৩২ আইকন 20px/stroke 2.25, ৩৪ Fund মোবাইল View+Edit, ৩৫/৪১ Reports Receipt, ৩৬ Dashboard লেআউট, ৪২/K Settings রসিদ কাস্টমাইজেশন, ৪৩ নীরব re-auth + ব্যানার (মক), ৪৪ তিনমুখী সিঙ্ক (মক))।

---

## ৪৫. Activity log পুরো section blank — FIXED & TESTED

- **মূল কারণ (probe-এ প্রমাণিত, অনুমান নয়):** লগের কোড ঠিকই কাজ করত — `Audit.record` + `Audit.list` src ও asar দুটোতেই চলে, Settings-এ `#auditList` রেন্ডারে ভরে (১১টি seeded এন্ট্রি), Refresh-এ আবার ভরে (১২)। আসল বাগ: অ্যাপ নিজে `audit('tx.spend',…)` করে নতুন এন্ট্রি লিখলে `Audit.list` ১২টি ফেরালেও দৃশ্যমান `#auditList` পুরনো ১১টিই দেখাত — কোনো action-এর পর লিস্ট আর re-render হতো না। শুধু Settings আবার খুললে বা হাতে Refresh চাপলে আপডেট হতো। আরও: লগ LOCAL-ONLY (কখনো সিঙ্ক হয় না); খালি ডিভাইসে শুধু এক লাইন muted লেখা থাকত, যা ভাঙা মনে হয়। আর `refreshAuditSection()` `!Audit` হলে চুপচাপ return করত — "loading…" চিরকাল থেকে যেত, কোনো এরর দেখাত না।
- **পরিবর্তন:** (ক) `audit()` এখন `Audit.record(…)` resolve হওয়ার পর `.then(() => scheduleAuditRefresh())` চালায় — 300ms ডিবাউন্সড `scheduleAuditRefresh()` → `refreshAuditSection()`; (খ) `!Audit` হলে এখন `.audit-empty` বাক্সে দৃশ্যমান এরর (`audit.unavailable`) দেখায়, চুপচাপ return নয়; (গ) section summary-তে এন্ট্রি COUNT (`#auditCountLine` — `· N entries` / `· N টি এন্ট্রি`); (ঘ) স্পষ্ট empty state (`.audit-empty` dashed বাক্স — `audit.emptyTitle` + `audit.empty`), এক লাইন muted লেখার বদলে। নতুন i18n কী EN+BN: `audit.unavailable`, `audit.emptyTitle`, `audit.entries`। CSS: `.audit-empty`।
- **ফাইল:** `src/app.js`, `src/i18n.js`, `src/styles.css`, `test/review-fixes-259.test.js`।
- **পরীক্ষা:** unit ৪টি চেক + smoke: হাতে Refresh না চাপলেও, Settings আবার না খুললেও এন্ট্রি দেখায় (drive-switch OFF/ON অডিট সঙ্গে সঙ্গে লিস্টে + count line "· 23 entries"); লগ খোলা থাকতে নতুন `audit()` ~১ সেকেন্ডে দেখায়; manual Refresh-এ এন্ট্রি থাকে। স্ক্রিনশট: `v259-audit.png` (PC, 24 entries expanded) + `v259-phone360-audit.png` (ফোন, 25 entries)।
- **সীমা:** লগ ডিজাইন অনুযায়ীই local-only — কখনো সিঙ্ক হয় না; নতুন ডিভাইসে নিজের action না হওয়া পর্যন্ত empty state দেখাবে।

## ৪৬. ব্রাউজারে Google লগইন "action invalid" — REMOVED (আসল PC-তে ভাঙা প্রমাণিত)

- **মূল কারণ:** ব্রাউজার-redirect লগইন তার আসল PC-তে কখনো নির্ভরযোগ্যভাবে চলেনি — তিনি নিজে পরীক্ষা করে দেখেছেন (ব্রাউজার redirect হয়ে ফিরে আসে, তারপর "action invalid")। তার স্থায়ী নির্দেশ (v2.5.5 থেকে, 9 Dec 07:19-এ আবার): ব্রাউজার লগইন নির্ভরযোগ্যভাবে না চললে তুলে ফেলতে হবে, শুধু popup লগইন থাকবে। এটা লাইভে কখনো যাচাই হয়নি — শুধু কোড পড়া হয়েছিল।
- **পরিবর্তন:** পুরো ব্রাউজার-লগইন পথ তোলা হয়েছে — main.js: `buildBrowserLoginUrl()`, `startBrowserLogin()`, `resolveBrowserLogin()`, `browserLoginPending`, `BROWSER_LOGIN_TIMEOUT_MS`, `firebaseWebConfig()`, IPC `auth:browser-login` + `auth:browser-login-cancel`, `/__auth/token` POST handler ও `/__auth/callback` route; preload.js: `authBrowserLogin`/`authBrowserLoginCancel`; sync-firebase.js: `buildBrowserLoginUrl`, `pendingRedirectKey`, `isBrowserLoginAvailable`, `signInWithGoogleBrowser`; app.js: gate + Settings-এর ব্রাউজার বোতাম ও `authGoogleBrowser` action; i18n: ৮টি কী × EN+BN; `src/auth-callback.html` মুছে ফেলা হয়েছে। test 255-এর section 6 এখন REMOVAL চেক।
- **রাখা হয়েছে (তুলতে নেই):** loopback local server (`startLocalServer`, `localServerPort`) — মূল window `http://localhost:<port>/index.html` থেকে লোড হয়, আর Firebase POPUP লগইনের জন্য localhost authorized domain দরকার। `setWindowOpenHandler`-এ `https://*.firebaseapp.com/__/auth/handler` অনুমতি — POPUP লগইন এই handler URL নতুন window-এ খোলে। আইটেম ৪৩-এর নীরব re-auth (`trySilentGoogleReauth`, `linkWithPopup`/`signInWithPopup`, `prompt:'none'`) — এটা POPUP পথ, ব্রাউজার redirect নয়। v2.5.8-এর ব্যানার + এক চাপে re-auth পপ-আপ দিয়েই চলবে।
- **ফাইল:** `main.js`, `preload.js`, `src/sync-firebase.js`, `src/app.js`, `src/i18n.js`, `src/auth-callback.html` (deleted), `test/review-fixes-255.test.js`, `test/review-fixes-259.test.js`।
- **পরীক্ষা:** unit ২টি চেক + smoke: gate-এ ব্রাউজার-লগইন বোতাম নেই + পপ-আপ Google বোতাম আছে; preload-এ ব্রাউজার IPC নেই + `FirebaseSync.loginWithGoogle` আছে; তোলা i18n কীগুলো key-তে fallback করে। স্ক্রিনশট: `v259-gate.png` (locked gate — email/password + একটি "Continue with Google" পপ-আপ বোতাম, ব্রাউজার বোতাম কোথাও নেই)। grep-এ যাচাই: src/-এ `authBrowserLogin`/`startBrowserLogin`-এর কোনো উল্লেখ নেই (শুধু টেস্ট ফাইলের assertion-এ নাম আছে)।
- **সীমা:** পপ-আপ লগইন নিজেও এই রিলিজে লাইভ Google দিয়ে যাচাই হয়নি (VM-এ লাইভ Google সেশন নেই) — কোড পথ ঠিক আছে, unit/smoke-এ প্রমাণিত। আইটেম ৪৩-এর PC নীরব re-auth (`prompt:'none'`) তার PC-তে লাইভ Google দিয়ে যাচাই বাকি।

## ৪৭. রসিদ জেনারেটর — FIXED & TESTED (ব্যবহারকারীর ঠিক করা পেশাদার লেআউট)

- **মূল কারণ (probe-এ প্রমাণিত, src + asar):** (ক) PDF-এর doc HTML (`receiptDocHtml`/`invoiceDocHtml`)-এ লোগোর `<img>`-ই ছিল না — আর PDF window `data:text/html` URL-এ লোড হয়, তাই relative path ওখানে কখনো resolve হতো না; PDF-এর লোগো `data:` URL হতেই হবে। স্ক্রিনের মোডালের লোগো ঠিকই লোড হতো (`<img src="assets/logo-full.png">`, complete, naturalWidth 1024)। (খ) `receiptSignHtml` EITHER ছবি থাকলেই BOTH বাক্স লেবেলসহ দেখাত — শুধু signature থাকলে seal বাক্সে "Seal (PNG)" লেবেল দেখাত, ছবি ছাড়া; উল্টোটাও। PDF-এর signRow-ও ছবির নিচে Settings-এর লেবেল "Signature (PNG)" / "Seal (PNG)" লিখত। (গ) রসিদ মোডালে তারিখ শুধু ওপরের meta-তে ছিল, নিচে তারিখ/ফুটার ছিল না; PDF-এ তারিখ টেবিলের সারিতে ছিল, কিন্তু ফুটার section ছিল না।
- **ব্যবহারকারীর ঠিক করা লেআউট (side-by-side সারির বদলে):** (১) ওপরে: LOGO + কোম্পানির TWO TITLES (লাইন ১ = কোম্পানি/ব্যবসার নাম, লাইন ২ = দ্বিতীয় টাইটেল/সাবটাইটেল) — দুটোই Settings থেকে সেট হয় (Settings-এর রসিদ section-এ TWO title লাইন)। (২) SEAL + SIGNATURE — STACKED VERTICALLY (একটির ওপরে আরেকটি), পাশাপাশি নয়। (৩) seal/signature-এর নিচে কোনো লেখা নেই — ছবি থাকলে শুধু ছবি, না থাকলে কিছুই না (পরিষ্কার খালি জায়গা) — লেবেল, ফাইলনাম, placeholder শব্দ কখনো নয়।
- **চূড়ান্ত রসিদের ক্রম:** লোগো + দুই টাইটেল → রসিদ নম্বর + তারিখ → payer → itemized লেনদেনের টেবিল → মোট → payment details → seal + signature STACKED VERTICALLY (লেবেল ছাড়া) → ফুটার (ধন্যবাদ + Settings-এর বাড়তি লেখা + তারিখ + যোগাযোগ)। রেফারেন্স (Stripe / receep.io / brandboutique / billed.app): header, "PAYMENT RECEIPT" টাইটেল, রসিদ তথ্য (নম্বর RCP-YYYYMMDD-<id> + তারিখ — পেমেন্ট পাওয়ার তারিখ, রসিদ বানানোর তারিখ নয়), payer ("Received from"), itemized টেবিল description | date | amount, মোট (Subtotal, Total Paid bold, Balance left পুরো পেমেন্টে 0.00), payment details (method, reference/transaction ID, date paid), signature & seal, ফুটার (ধন্যবাদ + কাস্টম বাড়তি লেখা + যোগাযোগ)।
- **পরিবর্তন:** (ক) `invoiceSubtitle` সেটিং যোগ — core.js `defaultDb` (`invoiceSubtitle: ''`), Settings-এ দ্বিতীয় টাইটেল input (`#sInvSubtitle`, `set.invSubtitleLabel`), `saveInvoiceSettings`-এ সংরক্ষণ (+ audit লাইন), ব্রিজ `update_setting` allow-list (invoiceTitle-এর মতোই ≤200 অক্ষরের validator), receipt.js `receiptDisplay`-এ পড়া, `buildInvoice`-এ পাস, edit-text মোডালে subtitle ফিল্ড; (খ) লোগো data URL হিসেবে — app.js-এ `ensureDefaultLogoDataUrl()` `assets/logo-full.png` fetch করে blob → data URL, cache-এ রাখে; `invoiceLogoSrc()` ব্যবহারকারীর আপলোড করা data URL ফেরায়, না থাকলে cache করা default data URL, শেষে মোডালের জন্য relative-path fallback; boot-এ fire-and-forget ডাকা হয়; PDF action (`receiptPdf`/`invoicePdf`, এখন async) বানানোর আগে preload-এর অপেক্ষা করে; (গ) পুরো রসিদ ব্যবহারকারীর ঠিক করা ক্রমে সাজানো — স্ক্রিনের মোডাল ও PDF দুটোতেই SHARED builder: `receiptHeaderHtml` (লোগো + title1 + subtitle + doc title), `receiptKvHtml`, `receiptTotalsHtml`, `receiptSealSigHtml` (vertical stack, শুধু ছবি, লেবেল নেই; তোলা `receiptSignHtml`-এর বদলে), `receiptFooterHtml` (ধন্যবাদ + বাড়তি লেখা + তারিখ + owner যোগাযোগ), `receiptBodyHtml`, `invoiceBodyHtml` (ইনভয়েস টেবিল Description|Date|Paid|Received|Used|Left — Rate কলাম আইটেম ৪৯-এ তোলা), `receiptDocHtml`/`invoiceDocHtml` একই builder ডাকে, `docHtml`-এ wrap করে (inline CSS-এ একই `rc-*` class); doc object-এ `kind` + `data` (+ রসিদে `receiptNo`) — মোবাইল PDF পথের জন্য; (ঘ) "(PNG)" caption রসিদ/PDF আউটপুট থেকে পুরো তোলা; (ঙ) styles.css: মৃত class তোলা (`.invoice-head`, `.invoice-logo`, `.invoice-meta`, `.invoice-text`, `.receipt-sign`, `.receipt-sign-box`, `.invoice-totals` + children) ও নতুন `rc-*` সেট যোগ (`.rc-head`, `.rc-logo`, `.rc-titles`, `.rc-title1`, `.rc-title2`, `.rc-doctitle`, `.rc-kv`, `.rc-h`, `.rc-payer`, `.rc-table`, `.rc-tot`, `.rc-sign` — `flex-direction:column`, `.rc-foot`, `.rc-foot-date`, `.rc-contact`); মোডাল wrapper-এ class `receipt`/`invoice` আগের মতোই (print break নিয়ম)। নতুন i18n কী EN+BN: `set.invSubtitleLabel`, `rc.docTitle`, `inv.docTitle`, `rc.receivedFrom`, `rc.payDesc`, `rc.itemDesc`, `rc.itemAmount`, `rc.subtotal`, `rc.payDetails`, `rc.ref`, `rc.datePaid`; `set.invDesc` দুই টাইটেল লাইনের কথা বলে আপডেট।
- **ফাইল:** `src/core.js`, `src/receipt.js`, `src/app.js`, `src/bridge-commands.js`, `src/i18n.js`, `src/index.html`, `src/styles.css`, `test/review-fixes-259.test.js`।
- **পরীক্ষা:** unit ৪টি চেক + smoke: রসিদ মোডাল — লোগো রেন্ডার (data-URL img, complete) + TWO টাইটেল + PAYMENT RECEIPT টাইটেল + রসিদ নম্বর + itemized টেবিল Description|Date|Amount + তারিখসহ ফুটার + বাংলা ধন্যবাদ; কিছু সেট না থাকলে seal/signature slot পরিষ্কার খালি জায়গা (`.rc-sign` div-ই নেই), লেবেল নেই; ছবি সেট থাকলে — seal + signature BOTH রেন্ডার, উপরে-নিচে stacked, লেবেল নেই; রসিদ PDF (Downloads-এ আসল ফাইল, ১ পাতা A4) — pdftotext-এ রসিদ নম্বর + দুই টাইটেল + Used $28.21 / Remaining $0.00, profit/rate/margin কোথাও নেই; ইনভয়েস PDF ১ পাতা; ইনভয়েস print ১ পাতা। স্ক্রিনশট: `v259-receipt-modal.png`, `v259-receipt-modal-signed.png`, `v259-receipt-pdf-1.png` (রেন্ডার করা PDF), `v259-profile-pc.png` (ইনভয়েস মোডাল), `v259-phone360-receipt.png`।
- **সীমা:** `window.print()` ডায়ালগ নিজে (আইটেম ৭) তার PC-তে এখনো লাইভে যাচাই হয়নি — print CSS পথ যাচাই হয়েছে (printToPDF-এ ১ পাতা), আসল ডায়ালগ নয়।

## ৪৮. ফোনে PDF বানানো যায়, ডাউনলোড হয় না — FIXED & TESTED (মক Capacitor-এ)

- **মূল কারণ:** v2.5.7-এ ফোনে শুধু `window.print` fallback + WhatsApp share ছিল — আসল সেভের পথ ছিল না। তিনি PDF দেখতে পেতেন, সেভ করতে পারতেন না।
- **পরিবর্তন:** আসল মোবাইল ডাউনলোড/সেভ — (১) ফোনেই আসল PDF bytes বানানো হয়: নতুন `src/mobile-pdf.js` একই রসিদ HTML (`receiptBodyHtml`/`invoiceBodyHtml`) লুকানো off-screen div-এ রেন্ডার করে (position:fixed, left:-10000px, width 720px — দৃশ্যমান রাখতে হয়, html2canvas display:none আঁকতে পারে না), vendored html2canvas 1.4.1 দিয়ে (বাংলা ঠিকমতো রেন্ডার করে — ব্রাউজার আঁকে; jsPDF-এর built-in Helvetica-তে বাংলা glyph নেই, তাই সরাসরি text আঁকা যেত না), তারপর canvas PNG vendored jsPDF 2.5.2-এ A4 পাতা হিসেবে বসানো হয় (scale 2, margin 36pt, ছবি সরিয়ে multi-page, সর্বোচ্চ ১০ পাতা)। দুটো lib-ই `src/vendor/`-এ local (`jspdf.umd.min.js` 365,730 B, `html2canvas.min.js` 198,689 B, npm pack থেকে) — CDN ছাড়া, অফলাইন-নিরাপদ, শুধু PDF বানানোর সময় লোড হয়; index.html-এ receipt.js-এর পর `<script src="mobile-pdf.js">`। (২) app.js-এ `savePdfOnPhone(doc)`: bytes বানিয়ে Capacitor Filesystem plugin দিয়ে অ্যাপের নিজের External directory-তে লেখে (`directory: 'EXTERNAL'` — অনুমতি লাগে না, সবসময় চলে), তারপর নেটিভ Share plugin-এর sheet খোলে (WhatsApp / Drive / "Save to Files" — সেখান থেকে Downloads বাছা যায়); নিশ্চিতকরণ টোস্ট `rc.pdfSavedPhone` ("PDF saved on the phone: {path} — use Share to send it on WhatsApp or save it to Downloads/Drive.")। Fallback: নেটিভ plugin না থাকলে Web Share API (`navigator.share`/`canShare` + File); শেষ উপায়ে ব্রাউজারে PDF blob খোলা। share sheet cancel করলেও ফাইল ফোনে সেভ থাকে। `downloadPdfDoc` Capacitor-এ (`isCapacitorEnv()`) `savePdfOnPhone`-এ যায়, PC-তে Electron printToPDF, web fallback-এ শুধু window.print। নতুন i18n কী EN+BN: `rc.pdfShareTitle`, `rc.pdfSavedPhone`, `rc.pdfOpenBrowser`। Filesystem `writeFile` base64 data + `encoding` ছাড়া raw bytes লেখে (plugin source-এ যাচাই: charset null হলে `saveFile` Base64-decode করে)।
- **নেটিভ plugin:** `npm install --save @capacitor/filesystem@^6.0.4 @capacitor/share@^6.0.4` (package.json dependencies); `npx cap sync android` দুবার — `android/app/src/main/assets/capacitor.plugins.json`-এ Filesystem (`com.capacitorjs.plugins.filesystem.FilesystemPlugin`), Share (`com.capacitorjs.plugins.share.SharePlugin`), GoogleAuth; vendor JS ফাইল `android/app/src/main/assets/public/vendor/`-এ; `android/app/capacitor.build.gradle` ও `android/capacitor.settings.gradle` cap sync-এ আপডেট। MainActivity বদলাতে হয়নি — npm plugin capacitor.plugins.json থেকে auto-register হয়।
- **classes6.dex (নতুন):** `build-classes6-259.py`: javac `-source 11 -target 11` (FilesystemPlugin-এ Java 10+ `var`; d8 `--min-api 29` dex দেয়), classpath android.jar + Capacitor classes.jar + পুরো androidx closure + Gradle-cache jar, তারপর d8। ফল: `classes6.dex`, 28,732 B, DEX version 039, ঠিক ৯টি plugin class (Filesystem, FilesystemPlugin, Filesystem$FilesystemDownloadCallback, ৩টি exception, SharePlugin + ২টি synthetic/lambda class), frozen dex (classes.dex/.2/.3)-এর সঙ্গে **০ overlap** (dexdump-এ যাচাই)।
- **গুরুত্বপূর্ণ সত্য (স্পষ্ট করে):** Capacitor Filesystem দিয়ে Downloads ফোল্ডারে সরাসরি লেখা সম্ভব নয় — Filesystem v6.0.4-এর `Directory` enum-এ Downloads নেই (শুধু Documents, Data, Library, Cache, External, ExternalStorage), আর Android 11-এ (তার ফোন) scoped storage সরাসরি File লেখা public ফোল্ডারে আটকায় (plugin legacy File API ব্যবহার করে, MediaStore পথ নেই)। কাজের সমতুল্য পথ: ফাইল অ্যাপের নিজের storage-এ সেভ + Share sheet → "Save to Files" (Downloads) / Drive / WhatsApp। Share-এর জন্য দরকারি FileProvider আগেই `android/app/src/main/AndroidManifest.xml`-এ ঘোষিত (`androidx.core.content.FileProvider`, `${applicationId}.fileprovider`, `@xml/file_paths` — external-path + cache-path) ও base APK-তে আছে।
- **ফাইল:** `src/mobile-pdf.js` (নতুন), `src/vendor/jspdf.umd.min.js` (নতুন), `src/vendor/html2canvas.min.js` (নতুন), `src/app.js`, `src/index.html`, `src/i18n.js`, `package.json`, `package-lock.json`, `android/app/capacitor.build.gradle`, `android/capacitor.settings.gradle`, `test/review-fixes-259.test.js`।
- **পরীক্ষা:** unit ৪টি চেক + smoke (mock Capacitor layer): `savePdfOnPhone` আসল PDF bytes লেখে Filesystem-এ (EXTERNAL, path `Receipt-2026-11-20-tx-2.pdf`, base64 `JVBERi0` দিয়ে শুরু) + নেটিভ Share sheet খোলে + "saved on the phone" টোস্ট; ধরা bytes আসল PDF (`%PDF` header), `v259-phone-receipt.pdf` হিসেবে সেভ করে pdftoppm-এ রেন্ডার — রেন্ডারে লোগো + দুই টাইটেল + মোটসহ রসিদ দেখা যায়, ১ পাতা A4। টোস্টটি `v259-phone360-fund.png` স্ক্রিনশটেও দেখা যায়।
- **সীমা (সত্যভাবে):** আসল ডিভাইসে যাচাই PENDING — শুধু তিনিই তার আসল ফোনে প্রমাণ করতে পারবেন। smoke-এ শুধু মক Capacitor layer দিয়ে কোড পথ প্রমাণিত; Filesystem + Share plugin APK-তে নতুন নেটিভ কোড। আরও: মোবাইল PDF ছবি-ভিত্তিক (html2canvas → PNG in jsPDF), তাই এতে extractable text নেই — pdftoppm রেন্ডার দেখে যাচাই করা হয়েছে, pdftotext দিয়ে নয়।

## ৪৯. ক্যাম্পেইনের ভেতর থেকে ডাউনলোডে উল্টো হিসাব — FIXED & TESTED

- **মূল কারণ (receipt.js + ইনভয়েস জেনারেশন অডিট):** কাস্টমার-মুখী ডকুমেন্টে মালিকের ভেতরের সংখ্যা ফাঁস হতো — (ক) Used = আসল Meta খরচ ($25.26) অথচ Remaining = $0 — $2.38-এর অব্যাখ্যাত ফারাক, যা আসলে ভেতরের Additional Profit, হিসাবে ফাঁস হতো; (খ) rate কলাম/সারি (কাস্টমার rate-এ ২৩% মার্জিন লুকানো); (গ) রসিদ মোডালের ভেতরে fund average-purchase-rate hint (`rc.avgRate` + `rc.ownerOnly`)।
- **পরিবর্তন — দুই ভিউ এখন কঠোরভাবে আলাদা:**
  - CUSTOMER রসিদ/ইনভয়েসে শুধু: Paid (BDT), Received ডলার, Used, Remaining, তারিখ, campaign/Page নাম। NO profit, NO margin %, NO Additional Profit, NO ভেতরের rate, NO fund সংখ্যা।
  - OWNER-এর ভেতরের সংখ্যা (profit/margin/Additional Profit/rates/fund) শুধু Dashboard/profile/internal ভিউয়ে থাকে, কাস্টমার ডকুমেন্টে কখনো নয়।
  - receipt.js `buildReceipt` এখন `used: k.usedShown` ফেরায় (আগে `k.used`); `buildInvoice` আইটেমে `used: k.usedShown`; ইনভয়েস মোটে `used: s.usedShown` (আগে `s.used`); `receiptShareText`-এ rate লাইন নেই; নতুন রসিদ/ইনভয়েস builder-এ (আইটেম ৪৭) rate কলাম, avg-rate hint, margin, Additional Profit কিছুই নেই। core.js-এর গণিত ছোঁয়া হয়নি — `calcTx` এখনো raw `used` ($25.26) ও `usedShown` আলাদা ফেরায়; `customerSummary` দুটোই ফেরায়; fund/audit/internal ভিউ এখনো raw used ব্যবহার করে।
  - **ব্যবহারকারীর নিশ্চিতকরণ (9 Dec ~07:39 — উত্তর পাওয়া গেছে, খোলা নয়):** Completed অর্ডারে কাস্টমার রসিদে Used = usedShown, পুরো প্রাপ্ত ডলার (যেমন Faysal $27.64), Remaining $0। কাস্টমার রসিদে আসল Meta খরচ ($25.26) দেখানো যাবে না, $2.38-এর ফারাক বা কোনো Additional Profit সংখ্যাও নয়। আসল Meta খরচ ও Additional Profit মালিকের ভেতরের সংখ্যা — শুধু Dashboard/profile/internal ভিউয়ে থাকে।
- **ফাইল:** `src/receipt.js`, `src/app.js` (builder + share text), `test/review-fixes-259.test.js`, `test/review-fixes-256.test.js`, `test/review-fixes-257.test.js`, `test/review-fixes-258.test.js` (আচরণ বদলের জন্য আপডেট — v2.5.6-এর ডিজাইন "রসিদে আসল Meta খরচ থাকে" lock করা ছিল: ২৫৬-এর চেকের নাম "display sites use usedShown; fund/audit keep the raw used"; ২৫৭-এর item 6 চেক "buildReceipt/buildInvoice show usedShown (customer view)" — fixture usedShown 27.6523, 27.65 ± 0.01 হিসেবে; ২৫৮-এর Completed fixture used 20 থেকে usedShown 50 (paid 5000, margin 0, rate 100 → dollars 50, raw used 20)। Fund + audit এখনো raw used যাচাই করে।)
- **পরীক্ষা:** unit ২টি চেক (259) + আপডেট করা 256/257/258 চেক + smoke: রসিদ মোডাল (Completed tx-2) — Used $28.21 = usedShown, Remaining $0.00; profit / Additional Profit / rate / margin কোথাও নেই; রসিদ PDF text — একই সংখ্যা, profit/rate/margin নেই; ইনভয়েস মোডাল + PDF — একই। (Smoke fixture: tx-2 Karim, Completed, paid 5000, margin 23%, rate 136.5 → dollars 28.2051 → Used $28.21, Remaining $0। লাইভ Faysal কেস $27.64; unit-test fixture-এ usedShown $27.65।)
- **সীমা:** জানা সীমা নেই — কাস্টমার ডকুমেন্ট মোডাল, PDF text ও ইনভয়েসে পরিষ্কার যাচাই হয়েছে। Dashboard/profile/internal ভিউয়ে আসল Meta খরচ + Additional Profit এখনো দেখায় (ডিজাইন অনুযায়ী — শুধু মালিকের জন্য)।

---

## Smoke-এ পাওয়া বাড়তি ঠিক (v2.5.9-এর কাজের সময়)

- **urlPath0 blank-app বাগ (আইটেম ৪৬-এর removal বেশি মুছে ফেলেছিল) — আসল বাগ, FIXED & TESTED:** আইটেম ৪৬-এর removal `urlPath0`-এর definition মুছে ফেলেছিল (সেটা তোলা POST `/__auth/token` ব্লকের ভেতরে ছিল), তাই `const urlPath = urlPath0;` প্রতিটি local-server request-এ ReferenceError দিত, handler-এর try/catch 500 খালি ফেরাত, আর অ্যাপ পুরো BLANK খুলত (খালি document, কোনো script নেই, `__CMSDB_READY__` কখনো set হয় না)। প্রমাণ: পরিষ্কার v2.5.8 tree + smoke258 ঠিকমতো boot হয় ("app ready (src)"), v2.5.9 tree waitReady-তে ব্যর্থ; CDP boot probe-এ `title=''`, `bodyLen=0`, `scripts=0`, কোনো exception নেই। **ঠিক:** main.js-এ request handler-এর ওপরে `urlPath0` আবার define করা হয়েছে (কেন, তার comment-সহ)। **Regression test** test/review-fixes-259.test.js-এ আইটেম ৪৬-এ: main.js-এ `urlPath0` আছে ও `resolveBrowserLogin`/`browserLoginPending`-এর ঝুলন্ত উল্লেখ নেই।
- **512 KB PDF-limit বাগ (আইটেম ৪৭) — আসল বাগ, FIXED & TESTED:** smoke-এ রসিদ PDF, ইনভয়েস PDF ও ইনভয়েস print তিনটেই `Could not make the PDF: bad pdf html` দিয়ে ব্যর্থ হয়েছিল। মূল কারণ: main.js-এ `pdf:print` 512 KB-এর বেশি HTML reject করে, আর default লোগো data URL হিসেবে ~1.28 MB (959,899 B ফাইল → base64 +33%)। **ঠিক:** (ক) app.js-এ নতুন `downscaleDataUrl(dataUrl, maxW)` helper (canvas, PNG, ব্যর্থ হলে আসলটাই ফেরায়); `ensureDefaultLogoDataUrl()` এখন default লোগো 480px চওড়ায় downscale করে (সর্বোচ্চ 120px-এ দেখায়, তাই 4x crisp); (খ) main.js-এর guard 512 KB থেকে 2 MB (comment-এ ব্যাখ্যা: রসিদে সর্বোচ্চ ৪টি ছবি — downscale করা default লোগো + user logo/signature/seal, প্রতিটি upload handler-এ 200 KB-এ সীমাবদ্ধ)। **Unit test** আইটেম ৪৭-এর logo চেকে যোগ।
- **360px ফোনে রসিদ টেবিল কাটা যেত (আইটেম ৪৭, smoke রান ৭) — আসল বাগ, FIXED & TESTED:** নতুন geometry চেকে দেখা যায় রসিদ টেবিল 360px মোডালের ভেতরে 411px চওড়া — Amount কলাম 51px কাটা যেত। মূল কারণ: global `th{white-space:nowrap}` / `td{white-space:nowrap}` নিয়ম (মূল data টেবিলের জন্য) রসিদ/ইনভয়েস টেবিলেও লাগত, তাই Description cell "Payment received — Karim Store" কখনো wrap হতো না। **ঠিক:** `.rc-table th,.rc-table td` ও `.invoice th,.invoice td`-এ `white-space:normal;overflow-wrap:break-word`; সরু স্ক্রিনে (≤820px) ছোট cell (padding 5px 6px, font 12.5px)। **Regression test:** test/review-fixes-259.test.js-এ আইটেম ৪৭-এ unit assertion + smoke geometry চেক (360px-এ রসিদ টেবিলের ডান প্রান্ত viewport-এর ভেতরে — run 8-এ tableRight 340 ≤ 360, modalSW 360; ইনভয়েস মোডাল পাতা চওড়া করে না — 6 কলামের টেবিল 456px, মোডালের ভেতরেই scroll হয়, পাতা 360px-ই থাকে)।
- **Smoke হার্নেসের ঠিক (অ্যাপের বাগ নয়):** E2E কাস্টমার-সারির প্রত্যাশা ($34.71 — tx-3-এর ডলার $38.50, কারণ marginPct 0 হলে ২৩% default fallback হয়; $6.50 + tx-5 $28.21); ইনভয়েস হেডার Received/Left (Dollars/Balance নয়); receiptPdf ব্লকের আগে `go('tx')` নেই (signed টেস্ট Settings-এ গিয়েছিল); receipt PDF text চেক raw byte search-এর বদলে pdftotext দিয়ে (Chromium subset font-এ text ASCII হিসেবে থাকে না); audit স্ক্রিনশটে section-কে scrollIntoView; gate স্ক্রিনশট unlock-এর আগে; subtitle সেভ D4 ফোন-PDF টেস্টের আগে (যাতে মোবাইল PDF-এও দুই টাইটেল থাকে); E2E addUse input `[name=amt]`; item-45 refresh চেকে regex escape।

---

## খোলা প্রশ্ন / যা যাচাই হয়নি

- আইটেম ৪৯-এর খোলা প্রশ্নের উত্তর পাওয়া গেছে (9 Dec ~07:39) — Completed রসিদে Used = usedShown ($27.64), Remaining $0; $2.38-এর ফারাক/Additional Profit কাস্টমার রসিদে নয়। আর কোনো খোলা প্রশ্ন নেই।
- আসল ফোনে PDF সেভ/শেয়ার (আইটেম ৪৮), আসল PC-তে পপ-আপ Google লগইন (আইটেম ৪৬) ও `window.print()` ডায়ালগ (আইটেম ৭), লাইভ Google-এ PC নীরব re-auth (আইটেম ৪৩), লাইভ Firestore-এ আসল PC ↔ আসল ফোন (আইটেম ৪৪), ব্যবহারকারীর আসল db-তে লাইভ Additional Profit ক্রেডিটের মান (আইটেম ২১), ফোনের আপডেটার (আইটেম ২৪), ব্রিজ লাইভ Google auth/token/scope (আইটেম ২২) — এগুলো আসল ডিভাইস/লাইভ Google ছাড়া যাচাই করা যায় না।
- ব্যবহারকারীর ফোনে কোন ভার্সন চলছে — v2.5.9 ইনস্টল করার পর Settings-এ ভার্সন দেখে নিশ্চিত করতে হবে।

---

# CHANGELOG_FIXES.md — v2.5.8 (৪৪টি সংশোধন: মোবাইল তালিকা + Receipt + Dashboard + রসিদ কাস্টমাইজেশন + সিঙ্ক)

> **শাখা:** `dev/v2.5.8` (ভিত্তি v2.5.7, commit `6d6e4d7`)। **কোড কমিট:** `b9f5504` (৪৪টি সংশোধন, ২৬টি ফাইল)। **সংস্করণ সর্বত্র:** 2.5.8 / Android versionCode 31। **GitHub-এ push করা হয়নি, Release বানানো হয়নি** — ব্যবহারকারীর অনুমতি ছাড়া হবে না।
>
> **আর্থিক নিয়ম (অপরিবর্তনীয়):** `usedShown` (Completed Used = পুরো প্রাপ্ত ডলার, যেমন Faisal $25.26 খরচ / $27.64 প্রাপ্ত / Used $27.64 / ১০০% / বাকি $0) বদলানো হয়নি। Customer List-এ শুধু active-এর হিসাব (সম্পূর্ণ Completed হলে $0), আর Dashboard KPI + Reports + ইতিহাসে সব মান আগের মতোই। `src/core.js`-এর গণিত শুধু ন্যূনতম যোগ করা হয়েছে (নতুন `sortCustRows` — সাজানো মাত্র, কোনো হিসাব নয়; margin/rate fallback v2.5.7-এর)। রসিদ/ইনভয়েসে সংখ্যা আসল Meta খরচ (raw `used`) — `usedShown` নয় (আইটেম ৪২-এর খোলা প্রশ্ন দেখুন)।
>
> **ব্যবহারকারীর সংশোধন (9 Dec 05:37):** তাঁর ফোনে দেখা রিপোর্টই সত্য — কোড পড়ে কোনো রিপোর্ট বাতিল করা হয়নি। প্রতিটি ঠিক আসল রেন্ডার করা আউটপুটে (headless smoke, ফোন 360px/320px + PC 1280px) যাচাই করা হয়েছে, শুধু কোড পড়ে নয়। v2.5.7-এর কোডে ঠিক থাকলেও ফোনে v2.5.6/v2.5.5 চলছিল বলে অনেক রিপোর্ট v2.5.6-এর আচরণের সঙ্গে মিলেছে — সেটা কোড পড়ে বাতিল না করে রেন্ডার করা আউটপুটে প্রমাণ করা হয়েছে।

## পরীক্ষার সারাংশ

- **`npm test`:** ২৯টি ফাইল, **২৬৬ PASS, ০ FAIL** (ভিত্তি v2.5.7: ২৯ ফাইল, ২৫৪ PASS; নতুন `test/review-fixes-258.test.js`-এ ৩৩টি চেক — আইটেম ২৬–৪৪ + regression; আইটেম ৪৩/৪৪-এর কাজে পুরনো দুটি টেস্টের brittle string assertion (250: `render()`-এর ক্রম; 257: checkBridge-এর not-linked শাখা; 242-B4: checkBridge গঠন) v2.5.8 গঠনে আপডেট করা হয়েছে — আচরণ একই)।
- **Headless Electron smoke (`~/workspace/.build-tools/scratch/v258-verify/smoke258.js`):** **src mode 144/144 PASS, ০ JS console এরর/এক্সেপশন** (দুই রানে একই ফল); asar (packaged) mode: **144/144 PASS, ০ JS console এরর/এক্সেপশন** (নতুন dist থেকে — v2.5.8 asar-এ আইটেম ৪৩/৪৪-এর কোড আছে) — Desktop 1280px + ফোন 360px + 320px, স্ক্রিনশট (gate, settings, phone360-dash, phone320-dash, phone320-profile, phone360-dash36, phone360-customers)। আসল `data.json` অপরিবর্তিত (sha256 `a2d2cc8a…`)।
- **APK:** versionCode 31 / versionName 2.5.8, 9,160,337 বাইট, SHA-256 `1aac83132760aeb43c255cfec6b42817770afe6ceedbc23f17125c2a7181465b`; একই debug keystore দিয়ে সাইন (signer SHA-256 `a007c3e0…c9d0`, SHA-1 `35e1d6e5…69ba` — v2.5.7-এর সঙ্গে একই); ভেতরের `assets/public/app.js` + `index.html` + `i18n.js` + `styles.css` + `sync-firebase.js` কমিট করা src-এর সঙ্গে হুবহু মেলে (SHA-256 যাচাই)।
- **PC exe আইকন:** win-unpacked exe থেকে আইকন বের করে `build/icon.png`-এর সঙ্গে তুলনা — **48px: 2304/2304 পিক্সেল হুবহু, 256px: 65536/65536 পিক্সেল হুবহু (max diff 0)**। Setup.exe 84,281,379 বাইট; Portable-2.5.8.exe নেই।
- **যা যাচাই হয়নি (স্পষ্ট করে):** আসল Android ফোনে আপডেটার/ডাউনলোড (আইটেম ২৪), আসল PC-তে Google ব্রাউজার লগইন (আইটেম ২৩) ও `window.print()` ডায়ালগ (আইটেম ৭), লাইভ Google-এ PC নীরব re-auth (আইটেম ৪৩), লাইভ Firestore-এ আসল PC ↔ আসল ফোন দুই ডিভাইসে সিঙ্ক (আইটেম ৪৪), ব্যবহারকারীর আসল db-তে লাইভ Additional Profit ক্রেডিটের মান (আইটেম ২১), আর ফোনে কোন ভার্সন চলছে (Settings-এ দেখে নিশ্চিত করতে হবে)।

---

## ১–২৫: Master Prompt — v2.5.7-এর ঠিক, v2.5.8-এ regression যাচাই (সব PASS)

v2.5.7-এ করা ২৫টি সংশোধন v2.5.8-এর smoke-এ (source + asar) আবার রেন্ডার করা আউটপুটে যাচাই করা হয়েছে — কোনোটিতেই regression নেই। বিস্তারিত মূল কারণ/পরিবর্তন v2.5.7 অংশে (নিচে); এখানে v2.5.8-এর যাচাই-ফল:

| # | আইটেম | v2.5.8 যাচাই |
|---|--------|--------------|
| 1 | চালু হলেই আপডেট চেক (অটো-চেক ~৩০ সেকেন্ড পর) | PASS — অটো-চেক শিডিউল + মক GitHub-এ v2.5.9 শনাক্ত |
| 2 | Completed বার/% নীল (লাল নয়) | PASS — টেবিল + কার্ডে `.pbar.b` |
| 3 | মার্জিন ০.০০% → Settings ডিফল্ট ২৩% fallback | PASS — ৳5000 → ৳1150 |
| 4 | ডলার রেট fallback (Settings বেস রেট; মার্জিন আগে, তারপর কনভার্ট) | PASS — $28.21 |
| 5 | সম্পূর্ণ Completed কাস্টমার তালিকায় $0; ইতিহাস/Dashboard/Reports-এ সব মান | PASS — Karim তালিকায় $0.00, সব ভিউয়ে $28.21/১০০%/$0 |
| 6 | রসিদ/ইনভয়েস আসল PDF | PASS — আসল ১ পাতার PDF Downloads-এ জমা হয় |
| 7 | ইনভয়েস ছাপলে খালি প্রথম পাতা (print CSS) | FIXED — NOT FULLY VERIFIED (আসল PC-তে print ডায়ালগ বাকি) |
| 8 | Additional Profit বন্ধ করা বার + Show details + স্ক্রল বাক্স | PASS — $8.21 + ক্রেডিট $8.21 |
| 9 | Dashboard বাক্স ছোট করা | PASS (আইটেম ৩৬-এ নতুন লেআউট) |
| 10 | Dashboard-এ ডলার-রেট এডিটর | PASS — 136.5, আইটেম ৪৪-এ একই এডিটর দিয়ে লোকাল-এডিট পরীক্ষা |
| 11 | Recent Transactions নির্দিষ্ট উচ্চতার স্ক্রল বাক্সে | PASS |
| 12 | Generate Report Now — আসল স্ন্যাপশট + Copy/Share | PASS |
| 13 | Reports-এ প্রতি কাস্টমারে History বোতাম | PASS |
| 14 | ফোনে #view স্ক্রল হয় না (`main{min-height:0}`) | PASS — 320px-এ যাচাই |
| 15 | UI কমপ্যাক্ট পাস (44px টাচ টার্গেট) | PASS — ২৮টি বোতাম 44px |
| 16 | ইমোজির বদলে inline-SVG আইকন | PASS — v2.5.8-এ আরও উন্নত (আইটেম ৩২) |
| 17 | খরচের বোতাম শুধু active অর্ডারে | PASS |
| 18 | এডিটের ইতিহাস — রাখা হয়েছে | KEPT — VERIFIED |
| 19 | Completed নিচে + স্ট্যাটাস-ক্রমে সাজানো | PASS |
| 20 | সাজানো + Completed সারি কমপ্যাক্ট | PASS |
| 21 | Additional Profit ক্রেডিট $0 হলেও লাইন + পরামর্শ | PASS (লাইভ মান বাকি — আসল db-তে যাচাই হয়নি) |
| 22 | ব্রিজ কমান্ড চেক — সরল বার্তা, অনুমতি নিয়ে re-auth | PASS (লাইভ Google auth বাকি; আইটেম ৪৩-এ আরও জোরালো করা হয়েছে) |
| 23 | ব্রাউজারে Google লগইন — কোড পথ সুস্থ, রাখা হয়েছে | NOT VERIFIED (আসল PC-তে পরীক্ষা বাকি) |
| 24 | ফোনের আপডেটার — অটো-চেক + cache-buster + স্পষ্ট অবস্থা | FIXED — NOT FULLY VERIFIED (আসল ফোনে পরীক্ষা বাকি; v2.5.8 একবার সরাসরি APK দিয়ে ইনস্টল করতে হবে) |
| 25 | View-first — তালিকায় Edit/Delete নয়, detail মোডালে | PASS (ফান্ড কার্ডের নিয়ম আইটেম ৩৪-এ বদলেছে: Edit এখন সামনে) |

---

## ২৬–৩৫: মোবাইল — v2.5.7 ফোন টেস্টের রিপোর্ট (9 Dec 05:29)

### ২৬. কাস্টমার কার্ডে Delete সামনে থাকবে না — FIXED & TESTED
- **মূল কারণ:** v2.5.7 কোডে কার্ডে Delete ছিল না — কিন্তু ব্যবহারকারী ফোনে Delete দেখেছিলেন। প্রমাণ: রেন্ডার করা কার্ডে Delete 0টি। ফোনে v2.5.6/v2.5.5 চলছিল বলেই দেখা গিয়েছিল (সম্ভাব্য কারণ — Settings-এ ভার্সন দেখে নিশ্চিত করতে হবে, কোড পড়ে বাতিল করা হয়নি)।
- **পরিবর্তন:** কোনো কোড পরিবর্তন লাগেনি — `custCards`-এ Delete নেই, শুধু WhatsApp + View। Regression test যোগ করা হয়েছে।
- **ফাইল:** `test/review-fixes-258.test.js`।
- **পরীক্ষা:** smoke (ফোন 360px): `#ccards`-এ Delete 0টি।
- **সীমা:** ফোনের আসল ভার্সন (Settings) এখনো নিশ্চিত নয়।

### ২৭. Completed কাস্টমার কার্ডে Spend/Total Spend সামনে থাকবে না — FIXED & TESTED
- **মূল কারণ:** v2.5.7 কোডে spend বাটন `status !== 'Completed'`-এ গেট করা ছিল — রেন্ডারে Karim কার্ডে spend বাটন নেই।
- **পরিবর্তন:** কোড পরিবর্তন লাগেনি; regression test যোগ করা হয়েছে।
- **ফাইল:** `test/review-fixes-258.test.js`।
- **পরীক্ষা:** smoke: রেন্ডার করা Karim কার্ডে শুধু WhatsApp + View।

### ২৮. Completed কাস্টমারের প্রোগ্রেস বার নীল হবে — FIXED & TESTED (আসল গ্যাপ ছিল)
- **মূল কারণ:** সম্পূর্ণ Completed কাস্টমারের active-only summary-তে `received` $0 হয়, তাই `usedPct(0,0,true)` `—`/সবুজ ফেরত দিত — কার্ডের বার 0% সবুজ দেখাত, নীল নয়।
- **পরিবর্তন:** `usedPct` এখন `complete` হলে প্রথমেই 100%/`'b'` ফেরে; `custCards` Completed হলে `pct = 100` জোর করে। হিসাব বদলায়নি — শুধু Completed-এর প্রদর্শন।
- **ফাইল:** `src/app.js`।
- **পরীক্ষা:** unit (258 ফাইলে item 28) + smoke: Karim কার্ড `.pbar.b`, 100%, $0.00।

### ২৯. কাস্টমার লিস্ট সাজানো — Completed সবসময় নিচে — FIXED & TESTED (আসল গ্যাপ ছিল)
- **মূল কারণ:** `custRows()`-এ কোনো status sort ছিল না — শুধু insertion order। Transactions-এ `sortTxByStatus` ছিল, Customer list-এ ছিল না।
- **পরিবর্তন:** নতুন `custStatusRank` + `sortCustRows` (`src/core.js`, additive মাত্র — কোনো হিসাব বদলায়নি): Due 0 → Pending 1 → Active/New 2 → Completed 3; প্রতি গ্রুপে Customer ID ক্রমে (numeric `localeCompare`, name fallback)। `custRows()`-এ প্রয়োগ। নতুন ক্যাম্পেইন শুরু হলে কাস্টমার Active গ্রুপে তার Customer-ID জায়গায় ফিরে আসে।
- **ফাইল:** `src/core.js`, `src/app.js`, `test/review-fixes-258.test.js`।
- **পরীক্ষা:** unit (ক্রম + নতুন ক্যাম্পেইনে ফেরা + non-mutation) + smoke: ক্রম Rahim, Test, Due Test, Aslam, Karim (শেষে)।

### ৩০. ক্যাম্পেইন পেজ (মোবাইল): সামনে শুধু Note + View Profile — FIXED & TESTED
- **মূল কারণ:** v2.5.7 কোডে txCards-এ View + Note + Profile-ই ছিল (Edit/Delete ছিল না) — রেন্ডারে প্রমাণিত।
- **পরিবর্তন:** কোড পরিবর্তন লাগেনি; regression test যোগ করা হয়েছে।
- **ফাইল:** `test/review-fixes-258.test.js`।
- **পরীক্ষা:** smoke: Karim tx কার্ডে View + Note + View Profile, একটাই action row; Edit/Delete/spend নেই।

### ৩১. Running/Pending-এ Total Spend + + Spend সামনেই থাকবে — FIXED & TESTED
- **মূল কারণ:** v2.5.7 কোডে spend বাটন active tx-এই থাকে — রেন্ডারে প্রমাণিত।
- **পরিবর্তন:** কোড পরিবর্তন লাগেনি; regression test যোগ করা হয়েছে।
- **পরীক্ষা:** smoke: Rahim/Test কার্ডে দুটো বাটনই আছে।

### ৩২. আইকনের উন্নতি হয়নি — আরও স্পষ্ট/প্রিমিয়াম করতে হবে — FIXED & TESTED (আসল গ্যাপ ছিল)
- **মূল কারণ:** v2.5.7-এর 18px/stroke-2 SVG ব্যবহারকারীর চোখে "উন্নত" মনে হয়নি; আর হেডারের Command Check আইকন `index.html`-এ হার্ডকোড করা 18px/stroke-2 SVG ছিল (`ic()` দিয়ে নয়) — smoke-এ ধরা পড়ে ঠিক হয়েছে।
- **পরিবর্তন:** `ic()` এখন 20px, stroke-width 2.25; নতুন `settings` gear আইকন (`ICONS`); হেডার gear বোতাম এখন একই সেটের SVG (22px); Command Check আইকন 20px/stroke 2.25; `.ic-svg` 20px; icon-only বোতামে tinted chip (`rgba(0,108,255,.07)` + hover tint)।
- **ফাইল:** `src/app.js`, `src/index.html`, `src/styles.css`, `test/review-fixes-258.test.js`।
- **পরীক্ষা:** unit (আইকন সাইজ + stroke + হার্ডকোড করা হেডার আইকনের regression) + smoke: রেন্ডার করা পাতায় সব visible আইকন 20px/stroke 2.25, gear 22px।

### ৩৩. মোবাইলে Completed নিচে + প্রোগ্রেস বার নীল — FIXED & TESTED
- **মূল কারণ:** v2.5.7 কোডে `txRows` `sortTxByStatus` ব্যবহার করে, `spentBarClsOf` complete-এ `'b'` ফেরে — রেন্ডারে প্রমাণিত।
- **পরিবর্তন:** কোড পরিবর্তন লাগেনি; regression test যোগ করা হয়েছে।
- **পরীক্ষা:** smoke: tx কার্ডের ক্রম Pending → Running → Completed (Karim শেষে), নীল বার।

### ৩৪. ফান্ড (মোবাইল): View + Edit সামনে, Delete শুধু ভেতরে — FIXED & TESTED (আসল গ্যাপ ছিল)
- **মূল কারণ:** v2.5.7-এ ফোন ফান্ড কার্ডে শুধু View ছিল — Edit-ও ভেতরে ছিল, ব্যবহারকারী Edit-ও সামনে চেয়েছিলেন।
- **পরিবর্তন:** ফোন ফান্ড কার্ডে View-এর পাশে Edit বোতাম যোগ (শুধু phone-cards অংশ); Delete শুধু detail view-তে। PC ফান্ড টেবিল অপরিবর্তিত (আইটেম ৪০)।
- **ফাইল:** `src/app.js`, `test/review-fixes-258.test.js` (item-25 ফান্ড চেক item-34 নিয়মে আপডেট)।
- **পরীক্ষা:** unit + smoke: ফোন ফান্ড কার্ডে View + Edit, Delete নেই।

### ৩৫. Reports-এ প্রতি কাস্টমারের Receipt বোতাম — নতুন ফিচার — FIXED & TESTED
- **মূল কারণ:** নতুন দাবি — প্রতি কাস্টমারের সব লেনদেন + ক্যাম্পেইনের রসিদ এক চাপে।
- **পরিবর্তন:** Receipt বোতাম (`data-act="invoice"` — পুরো কাস্টমার ইনভয়েস খোলে) ৪ জায়গায়: daily-balance PC টেবিল (WhatsApp-এর পাশে), daily-balance ফোন কার্ড, by-customer PC টেবিল (History-র পাশে), by-customer ফোন কার্ড।
- **ফাইল:** `src/app.js`, `test/review-fixes-258.test.js`।
- **পরীক্ষা:** unit (৪টি Receipt স্পট) + smoke: রেন্ডার করা পাতায় ১৮টি Receipt বোতাম, একটিতে ক্লিক করে পুরো ইনভয়েস খোলা যাচাই।

---

## ৩৬–৪২: PC ফিডব্যাক (9 Dec 05:35) + Settings রসিদ কাস্টমাইজেশন

### ৩৬. Dashboard লেআউট (PC): Morning + Additional Profit পাশাপাশি; Campaign Status পুরো চওড়া — FIXED & TESTED
- **মূল কারণ:** নতুন দাবি — Morning Summary + Additional Profit দুই বাক্স পাশাপাশি; Campaign Status পুরো চওড়া, প্রোগ্রেস বার একপাশে + আরও মেট্রিক।
- **পরিবর্তন:** `viewDashboard`-এ `morningCard`/`profitCard` `<div class="grid two eq">`-এ পাশাপাশি (profit না থাকলে Morning একা পুরো চওড়া); Campaign Status পুরো চওড়া কার্ড (`dash-donut` ক্লাস রাখা হয়েছে) — `status-flex` (ডোনাট বামে, ডানে নীল overall প্রোগ্রেস বার + `status-metrics` টাইল: মোট লেনদেন, active কাস্টমার, Due $, Due সংখ্যা)। নতুন i18n কী `dash.activeCustomers` (EN+BN)।
- **ফাইল:** `src/app.js`, `src/styles.css` (`.status-flex`, `.status-donut`, `.status-side`, `.status-overall`, `.status-metrics`, `.status-metric`), `src/i18n.js`।
- **পরীক্ষা:** unit + smoke: Dashboard-এ grid + morning + profit + status কার্ড + ৪টি টাইল + নীল বার; ফোনেও একই লেআউট (স্ক্রিনশটে পাশাপাশি দেখা গেছে)। Additional Profit + Show Details আগের মতোই ভালো — বদলানো হয়নি।

### ৩৭. কাস্টমার লিস্ট সাজানো (PC-তেও) — FIXED & TESTED
- **মূল কারণ:** আইটেম ২৯-এর একই গ্যাপ PC-তেও।
- **পরিবর্তন:** একই `sortCustRows` PC টেবিলেও (`custTable` `custRows` ব্যবহার করে)।
- **ফাইল:** `src/core.js`, `src/app.js`।
- **পরীক্ষা:** unit + smoke (PC টেবিলের ক্রম)।

### ৩৮. কাস্টমার পেজের বাটন unresponsive লাগে — FIXED & TESTED
- **মূল কারণ:** বোতামে চাপের কোনো দৃশ্যমান ফিডব্যাক ছিল না।
- **পরিবর্তন:** `.btn`-এ `transition` + `touch-action:manipulation`; `.btn:active` scale(.97); `.icon-btn:active` scale(.92)।
- **ফাইল:** `src/styles.css`, `test/review-fixes-258.test.js`।
- **পরীক্ষা:** unit + smoke: ক্লিক ফ্লো যাচাই (View/Profile/FAB সব খোলে)।

### ৩৯. ক্যাম্পেইন পেজ (PC): Profile বাটন শুধু আইকন — FIXED & TESTED
- **মূল কারণ:** Profile বোতামে লেখা ছিল, জায়গা নিচ্ছিল।
- **পরিবর্তন:** txTable-এর Profile এখন `icon-only` + title/aria-label (Note বোতামের মতো)।
- **ফাইল:** `src/app.js`, `test/review-fixes-258.test.js`।
- **পরীক্ষা:** unit + smoke।

### ৪০. PC Add Fund ভালো আছে — KEPT — VERIFIED
- **পরিবর্তন:** কিছু বদলানো হয়নি (View → Delete/Edit আগের মতোই)।
- **পরীক্ষা:** smoke-এ PC ফান্ড টেবিল অপরিবর্তিত যাচাই।

### ৪১. Reports: WhatsApp-এর পাশে Receipt বোতাম — FIXED & TESTED
- **মূল কারণ:** আইটেম ৩৫-এর PC সংস্করণ।
- **পরিবর্তন:** আইটেম ৩৫-এর সঙ্গে একই কাজ (৪ জায়গায়)।
- **পরীক্ষা:** unit + smoke (১৮টি Receipt বোতাম)।

### ৪২. Campaign Receipt বোতাম View-এর পাশে; শেষে শুধু Note; Print অপশন তোলা যাবে — FIXED & TESTED
- **মূল কারণ:** Receipt বোতাম একদম শেষে ছিল; Print অপশন কাজে লাগত না।
- **পরিবর্তন:** প্রোফাইল tx তালিকা এখন View, Receipt, Proofs (লুকানো), Note — PC টেবিল + ফোন তালিকা দুটোতেই (ফোন তালিকায় Note বোতাম নতুন); রসিদ মোডালে Print বোতাম তোলা হয়েছে (PDF + Share আছে); ইনভয়েস মোডালে Print + PDF আগের মতোই।
- **ফাইল:** `src/app.js`, `test/review-fixes-258.test.js`।
- **পরীক্ষা:** unit (প্রোফাইল ক্রম + রসিদ মোডালে Print নেই) + smoke: রসিদ মোডালে রসিদ নম্বর + Edit-text + PDF + Share, Print নেই।

### ৪২ (K). Settings — রসিদ কাস্টমাইজেশন — নতুন ফিচার — FIXED & TESTED
- **মূল কারণ:** নতুন দাবি — Settings থেকে রসিদ সাজানো: কাস্টম লেখা; Signature + Seal PNG (অটো-বসানো); Logo + Title; পেশাদার ডিজিটাল রসিদ; বাড়তি লেখা; জেনারেটের আগে টেক্সট এডিটর।
- **পরিবর্তন:** (ক) `defaultDb` settings-এ `invoiceTitle`, `invoiceExtraText`, `invoiceSignature`, `invoiceSeal` (খালি স্ট্রিং); `ensure()` পুরনো db-তেও মার্জ করে। (খ) `receipt.js`-এ `receiptDisplay(db, C, over)` — title/text/extra/logo/signature/seal Settings বা per-receipt override থেকে; `buildReceipt`/`buildInvoice` display ফিল্ড ফেরে। সংখ্যা কখনো বদলায় না (raw `used`, `usedShown` নয়)। (গ) Settings → Invoice: Title input, Additional text textarea, Signature + Seal আপলোড + প্রিভিউ (200KB PNG/JPG, logo-র মতোই pending-until-Save); `saveInvoiceSettings`-এ সংরক্ষণ + audit। (ঘ) রসিদ/ইনভয়েস নতুন পেশাদার লেআউট: লোগো + টাইটেল + "Payment receipt", রসিদ নম্বর (`RCP-<yyyymmdd>-<txid8>`), তারিখ, bill-to, Page, লেনদেনের তালিকা, কাস্টম লেখা + বাড়তি লেখা, signature/seal সারি, Share + PDF + **Edit text** বোতাম। (ঙ) প্রতি রসিদ/ইনভয়েসে টেক্সট এডিটর (`receiptDrafts`/`invoiceDrafts`) — title/text/extra বদলানো যায়, শুধু ওই রসিদের জন্য; Reset-এ draft মুছে Settings-এর লেখায় ফেরত যায়; Settings বদলায় না। (চ) ব্রিজ `update_setting` allow-list-এ ৪টি নতুন কী (title ≤200, extra ≤2000, signature/seal = data-image data URL ≤300000 অক্ষর)।
- **ফাইল:** `src/core.js`, `src/receipt.js`, `src/app.js`, `src/bridge-commands.js`, `src/i18n.js` (১৪টি নতুন কী EN+BN), `src/styles.css` (`.receipt-sign`, `.receipt-sign-box`), `test/review-fixes-258.test.js`।
- **পরীক্ষা:** unit (defaults, ensure, display ফিল্ড, over override, bridge allow-list + bad/oversized image reject, Settings ফিল্ড, এডিটর ফ্লো, i18n parity) + smoke: Settings-এ ৪টি ফিল্ড আছে; রসিদ মোডালে Edit-text + PDF + Share।
- **সীমা:** Signature/Seal PNG/JPG 200KB পর্যন্ত; আসল PC-তে ছাপানো (print ডায়ালগ) যাচাই বাকি।

---

## ৪৩. Drive ব্রিজের টোকেন মেয়াদ শেষ (9 Dec 06:23, জরুরি) — FIXED & TESTED (মক-এ); PC নীরব re-auth লাইভে যাচাই বাকি

- **মূল কারণ:** Google OAuth access token ~১ ঘণ্টার; Firebase SDK রিফ্রেশ করে না; টোকেন শুধু মেমরিতে, ডিস্কে নয়। তাই Google সাইন-ইনের ~১ ঘণ্টা পর ব্রিজ 401 (`Drive API 401: drive-token-expired: Invalid Credentials`) দিয়ে মরে যেত — audit-এ 8 Dec 20:08/22:08 UTC-তে `bridge.cycleFailed`। শেষ সফল কমান্ড: 8 Dec 18:09 UTC (2300-Pending)। Firestore সিঙ্ক ঠিক ছিল (lastSyncAt 22:15 UTC) — শুধু Drive ব্রিজ মৃত ছিল। আর অটো চক্রে 401 হলে শুধু Settings-এর লাইনে + audit লগে লেখা হতো — কোনো টোস্ট/ব্যানার ছিল না; Bangla re-sign-in বার্তা শুধু হাতে Command Check-এ দেখাত।
- **পরিবর্তন:** (ক) **নীরব re-auth** — নতুন `FirebaseSync.trySilentGoogleReauth(modules)` (`src/sync-firebase.js`): ফোনে (Capacitor) null ফেরে (নেটিভ refresh-ই ফোনের পথ); PC-তে `provider.setCustomParameters({prompt:'none'})` দিয়ে `linkWithPopup` (সাইন-ইন থাকলে) বা `signInWithPopup` (না থাকলে) — Google সেশন + আগের consent থাকলে পপ-আপ নিজে খুলে বন্ধ হয়ে টোকেন দেয়, না থাকলে (`login_required`/`consent_required`) null ফেরে — **কখনো throw করে না**; টোকেন শুধু মেমরিতে (`captureGoogleToken`), ডিস্কে/localStorage-এ কখনো লেখা হয় না। (খ) **পুনরুদ্ধারের ক্রম** (`tryRecoverDriveAuth`, `src/app.js`): মেয়াদোত্তীর্ণ হলে প্রথমে মরা টোকেন মুছে ফেলা হয় (আর কখনো ব্যবহার হয় না), তারপর (1) ফোনের নেটিভ নীরব refresh, (1b) নতুন PC নীরব ওয়েব re-auth, (2) শুধু হাতে চাপলে (manual) interactive re-auth। চক্র সর্বোচ্চ একবার retry করে (`attempt < 2` — লুপ নয়)। (গ) **স্থায়ী ব্যানার** — নতুন `#bridgeBanner` (`src/index.html`, `<main>`-এ হেডারের নিচে) + `.bridge-banner` CSS (amber, dark-theme variant): "Google Drive সংযোগ শেষ হয়ে গেছে — কমান্ড সিঙ্ক বন্ধ আছে। আবার সাইন-ইন করলে চালু হবে।" + "আবার সাইন-ইন করুন" বোতাম (এক চাপই অনুমতি — confirmBox নয়)। ব্যানার `setBridgeError()` থেকে তৎক্ষণাৎ দেখায়/লুকায় — অটো চক্রের পর `render()` ডাকা হয় না বলে এটা জরুরি ছিল; সব ভিউয়ে থাকে; সফল চক্রে নিজে মুছে যায়। নতুন i18n কী `bridge.bannerExpired`/`bridge.bannerReauth` (EN+BN)। (ঘ) **smoke-এ ধরা পড়া আসল বাগ:** ব্যানারের বোতামে প্রথমে কোনো click handler ছিল না (`#bridgeBanner` `#view`-এর বাইরে — `#view`/`#topActions`/`#gate`-এর handler-এর আওতায় পড়ে না) — চাপলে কিছুই হতো না। নিজের delegated handler যোগ হয়েছে (`$('#bridgeBanner').addEventListener('click', …)` — `#topActions`-এর মতোই)।
- **ফাইল:** `src/sync-firebase.js`, `src/app.js`, `src/index.html`, `src/styles.css`, `src/i18n.js`, `test/review-fixes-258.test.js`।
- **পরীক্ষা:** unit ৭টি চেক (নীরব re-auth: prompt:none + টোকেন ধরা + সাইন-ইন থাকলে linkWithPopup + সাইন-আউট থাকলে signInWithPopup + পপ-আপ ব্যর্থতায় null/never-throws + ফোনে null; মরা টোকেন মুছে ফেলা + নীরব ধাপের ক্রম + `attempt < 2`; ব্যানার helpers + div + CSS + i18n + handler; `setBridgeError` থেকে তৎক্ষণাৎ ব্যানার) + smoke ৬টি চেক (43a: একবার 401 → নীরব re-auth ঠিক একবার, কমান্ড চলে used 15→17, ব্যানার লুকানো; 43b: নীরব ব্যর্থ → চক্র একবারেই ফেরে `reason:'error'`, ব্যানার তৎক্ষণাৎ + অন্য ভিউয়েও থাকে; 43c: ব্যানার এক চাপে re-auth → কমান্ড চলে used 17→19, ব্যানার মুছে যায়, টোস্টে '1 executed')।
- **সীমা (গুরুত্বপূর্ণ):** PC নীরব re-auth (`prompt:'none'`) আসল Google সেশন ছাড়া যাচাই করা যায় না — ব্যবহারকারীর PC-তে লাইভ Google দিয়ে যাচাই করতে হবে। নীরব পথ ব্যর্থ হলে ব্যানার + এক চাপে re-auth-ই পথ (মক-এ প্রমাণিত)। ফোনের নেটিভ refresh-ও আসল ফোনে যাচাই বাকি (কোড পথ v2.4.2 থেকে আছে, মক-এ নয়)।

---

## ৪৪. নির্ভরযোগ্য তিনমুখী সিঙ্ক — FIXED & TESTED (মক-এ পুরো লুপ); লাইভ দুই ডিভাইসে যাচাই বাকি

- **মূল কারণ:** Command Check শুধু Drive ব্রিজ চক্র চালাত — Firestore push/pull করত না, state.json রিফ্রেশ করত না। আর লোকাল এডিট state.json-এ যেত শুধু পরের ব্রিজ চক্রে (২ ঘণ্টা পর্যন্ত দেরি) — তাই "PC-তে বদলালে ফোনে + Mumax-এর কাছে যাবে" কথাটা সত্যি ছিল না। Drive ব্রিজ + state.json দুটোই মরা টোকেনের ওপর নির্ভর করত (আইটেম ৪৩) — Mumax ↔ অ্যাপ দুই দিকেই ভাঙত।
- **পরিবর্তন:** (ক) **Command Check = ফুল সিঙ্ক** — নতুন `runFullSync(opts)` (`src/app.js`): (1) Firestore push+pull (`doSync`, নতুন — `trySync`-এর বিস্তারিত রূপ, `{ok, reason, pushed, pulled}` ফেরে; `trySync` আগের মতোই boolean wrapper, `repairSync` অপরিবর্তিত), (2) Drive ব্রিজ চক্র (`manual: allowReauth`), (3) state.json রিফ্রেশ (চক্র নিজে রিফ্রেশ করে থাকলে আবার চালানো হয় না)। (খ) **তিন লাইনের রিপোর্ট** — নতুন `fullSyncReportText(out)`: ☁️ ক্লাউড সিঙ্ক / 📥 কমান্ড / 📤 Mumax-কে ডাটা — প্রতিটি লাইনে হয়েছে/হয়নি + কেন (অফলাইন/লগইন নেই/ব্যর্থ) + কী করতে হবে; টোস্ট ৮ সেকেন্ড থাকে, কোনো ধাপ ব্যর্থ হলে লাল হয়; কখনো নীরবে ব্যর্থ হয় না। re-auth-এ অনুমতি না দিলেও Firestore সিঙ্কটা চলে (শুধু Drive re-auth বাদ)। (গ) **লোকাল এডিট → state.json** — নতুন `scheduleBridgeStateRefresh()` (ডিবাউন্সড ৫ সেকেন্ড, টেস্টে বদলানো যায়): `commit()` + সফল Firestore সিঙ্ক থেকে ডাকা হয় — লোকাল এডিট ও অন্য ডিভাইস থেকে আসা (pull) এডিট দুটোই state.json-এ যায়; auto-refresh OFF থাকলে হয় না; অফলাইনে নীরবে বাদ; কখনো টোস্ট নয়, কখনো এডিট আটকায় না। (ঘ) **নতুন সিঙ্ক চ্যানেল বানানো হয়নি** — আগের Drive ব্রিজ + state.json + Firestore পথই ঠিক করা হয়েছে। (ঙ) টোস্টে `white-space:pre-line` (তিন লাইন দেখায়) + ঐচ্ছিক সময়কাল (`toast(msg, err, ms)`)। নতুন i18n কী `fullSync.*` ৮টি (EN+BN)।
- **ফাইল:** `src/app.js`, `src/i18n.js`, `src/styles.css`, `test/review-fixes-258.test.js`।
- **পরীক্ষা:** unit ৫টি চেক (doSync বিস্তারিত + trySync wrapper; runFullSync-এর তিন ধাপ + ক্রম + চক্র রিফ্রেশ করলে দ্বিতীয়বার নয়; রিপোর্টের তিন লাইন + EN+BN parity; checkBridge ফুল সিঙ্ক + রিপোর্ট টোস্ট ৮s + অনুমতি না দিলেও Firestore; ডিবাউন্সড state রিফ্রেশ — commit + doSync থেকে, toggle + অনলাইন গার্ড) + smoke ৯টি চেক — মক Firestore অ্যাডাপ্টার (push/pull/pushSettings, deep-clone রিমোট = "ফোন" পক্ষ) + মক Drive-এ পুরো তিনমুখী লুপ: (a) Command Check বোতামে ফুল সিঙ্ক: Drive কমান্ড চলে (used 19→21) + result ফাইল, Firestore push+pull চলে, তিন লাইনের রিপোর্ট টোস্ট ("☁️ Cloud sync: done (1 uploaded) · new data received | Commands checked: 1 executed… | 📤 Mumax data: updated"), পাঠানো ডাটা রিমোটে (tx-1 used 21); (b) PC-তে লোকাল এডিট (ড্যাশবোর্ড রেট 136.5→141.5, আসল UI পথে) state.json-এ (`"baseRate": 141.5`) + মক Firestore-এ যায়, তারপর 136.5-এ ফেরত যাচাই; (c) "ফোন" পক্ষের এডিট (রিমোটে tx-1 নোট) Command Check-এ PC-তে pull হয় + state.json তাজা হয় (content বদলায়)।
- **সীমা (গুরুত্বপূর্ণ):** লাইভ Firestore-এ আসল PC ↔ আসল ফোন — দুই ডিভাইসে যাচাই হয়নি। Headless-এ এক ইন্সট্যান্সে মক অ্যাডাপ্টার দিয়ে লুপের যুক্তি (push leg + pull leg + state leg) প্রমাণিত; আসল দুই ডিভাইসে v2.5.8 চালিয়ে যাচাই করতে হবে।

---

## Smoke-এ পাওয়া বাড়তি ঠিক (v2.5.8-এর কাজের সময়)

- **ব্যানারের বোতামে click handler ছিল না (আইটেম ৪৩) — আসল বাগ, FIXED & TESTED:** `#bridgeBanner` `#view`-এর বাইরে বলে চাপলে কিছুই হতো না; নিজের delegated handler যোগ হয়েছে; smoke-এ ব্যানার এক চাপে re-auth যাচাই (used 17→19, ব্যানার মুছে যায়)।
- **অটো চক্র ব্যর্থ হলে ব্যানার দেখাত না (আইটেম ৪৩) — FIXED & TESTED:** অটো চক্রের কলাররা `render()` ডাকে না; এখন `setBridgeError()` থেকেই ব্যানার তৎক্ষণাৎ দেখায়/লুকায়।
- **হেডারের Command Check আইকন 18px/stroke-2 হার্ডকোড করা ছিল — FIXED & TESTED:** 20px/stroke 2.25 করা হয়েছে (আইটেম ৩২)।
- **v2.5.7-এর item-25 ফান্ড চেক (কার্ডে Edit নয়) আইটেম ৩৪-এর নতুন নিয়মে আপডেট** — smoke-এ পুরনো চেক ভুলভাবে FAIL করছিল, অ্যাপের বাগ নয়।
- **smoke-এর Downloads ডিরেক্টরি প্রতি রানে পরিষ্কার হয়** — পুরনো তারিখের Invoice PDF নতুন রানে FAIL করাত (হার্নেস ঠিক)।
- **আইটেম ৪৩/৪৪-এর কাজে পুরনো টেস্টের brittle assertion আপডেট** (250, 257, 242-B4) — আচরণ একই, গঠন বদলেছে।
- **Windows dist-এর rcedit সমস্যা (বিল্ড-পরিবেশ, অ্যাপের বাগ নয়):** HOME redirect করায় electron-builder scratch cache-এ নতুন (৩২-বিট আসল) `rcedit-ia32.exe` ডাউনলোড করেছিল — wine64 (wine32 নেই) চালাতে পারেনি, dist ব্যর্থ হয়। আসল `~/.cache`-এর মতোই scratch cache-এও ৬৪-বিট `rcedit-x64.exe`-এর swap করা হয়েছে (আসল `.orig` ব্যাকআপ সহ); তারপর dist সফল (EXIT 0), exe আইকন pixel-identical।

---

## খোলা প্রশ্ন / যা যাচাই হয়নি

- Completed অর্ডারের **রসিদে** Used দেখায় আসল Meta খরচ ($25.26) + Remaining $0 — $2.38-এর ফারাক (Additional Profit) আলাদা করে লেখা নেই। রসিদে `usedShown` ($27.64) দেখানো উচিত কিনা, ব্যবহারকারী জানাবেন। (v2.5.6-এর টেস্টে রসিদে raw spend রাখার নিয়ম — তাই বদলানো হয়নি।)
- আসল ফোনে আপডেটার/ডাউনলোড (আইটেম ২৪), আসল PC-তে Google ব্রাউজার লগইন (আইটেম ২৩), লাইভ Google-এ PC নীরব re-auth (আইটেম ৪৩), লাইভ Firestore-এ আসল PC ↔ আসল ফোন (আইটেম ৪৪), ব্যবহারকারীর আসল db-তে লাইভ Additional Profit ক্রেডিটের মান (আইটেম ২১), `window.print()` ডায়ালগ দিয়ে ছাপানো (আইটেম ৭) — এগুলো আসল ডিভাইস/লাইভ Google ছাড়া যাচাই করা যায় না।
- ব্যবহারকারীর ফোনে কোন ভার্সন চলছে (v2.5.7 নাকি v2.5.6) — এখনো নিশ্চিত নয়। 05:29-এর মোবাইল রিপোর্টের বেশিরভাগই v2.5.6-এর আচরণের সঙ্গে মেলে; v2.5.8 ইনস্টল করার পর Settings-এ ভার্সন দেখে নিশ্চিত করতে হবে।

---

# CHANGELOG_FIXES.md — v2.5.7 (Master Prompt, 25টি সংশোধন)

> **শাখা:** `dev/v2.5.7` (ভিত্তি v2.5.6, commit `3d2404c`)। **কমিট:** `f9c8662` (২৫টি সংশোধন, P1–P3) + `6c8ba08` (smoke-এ পাওয়া বাড়তি ঠিক)। **সংস্করণ সর্বত্র:** 2.5.7 / Android versionCode 30। **GitHub-এ push করা হয়নি, Release বানানো হয়নি** — ব্যবহারকারীর অনুমতি ছাড়া হবে না।
>
> **আর্থিক নিয়ম (অপরিবর্তনীয়):** `usedShown` (Completed Used = পুরো প্রাপ্ত ডলার, যেমন Faisal $25.26 খরচ / $27.64 প্রাপ্ত / Used $27.64 / ১০০% / বাকি $0) বদলানো হয়নি। Customer List-এ শুধু active-এর হিসাব (সম্পূর্ণ Completed হলে $0), আর Dashboard KPI + Reports + ইতিহাসে সব মান আগের মতোই। `src/core.js`-এর গণিত শুধু ন্যূনতম যোগ করা হয়েছে (margin/rate fallback + active-only summary আলাদা ফাংশনে) — আগের সঠিক হিসাবের প্রমাণ নিচে প্রতিটি আইটেমে আছে।

## পরীক্ষার সারাংশ

- **`npm test`:** ২৮টি ফাইল, **২৩৩ PASS, ০ FAIL** (ভিত্তি v2.5.6: ২৭ ফাইল, ২০৪ PASS; নতুন `test/review-fixes-257.test.js`-এ ২৯টি চেক)।
- **Headless Electron smoke (`~/workspace/.build-tools/scratch/v257-verify/smoke257.js`):** **src mode 115/115 PASS, asar (packaged) mode 115/115 PASS** — Desktop 1280px + ফোন 360px + 320px, স্ক্রিনশট ৫টি (gate, settings, phone360-dash, phone320-dash, phone320-profile)। আসল `data.json` অপরিবর্তিত (sha256 `a2d2cc8a…`), ০টি JS console এরর/এক্সেপশন।
- **APK:** versionCode 30 / versionName 2.5.7, একই debug keystore দিয়ে সাইন (v2.5.6-এর signer fingerprint একই — আপডেট পুরনো সংস্করণের ওপরে বসবে); ভেতরের `assets/public/app.js` + `index.html` রেপোর সঙ্গে হুবহু মেলে।
- **PC exe আইকন:** win-unpacked exe থেকে আইকন বের করে `build/icon.png`-এর সঙ্গে তুলনা — **48px: 2304/2304 পিক্সেল হুবহু, 256px: 65536/65536 পিক্সেল হুবহু (max diff 0)**।
- **যা যাচাই হয়নি (স্পষ্ট করে):** আসল Android ফোনে আপডেটার/ডাউনলোড (আইটেম 24), আসল PC-তে Google ব্রাউজার লগইন (আইটেম 23), লাইভ Google-এ টোকেন মেয়াদোত্তীর্ণ/স্কোপের অবস্থা (আইটেম 22), ব্যবহারকারীর আসল db-তে লাইভ Additional Profit ক্রেডিটের মান (আইটেম 21), আর `window.print()` ডায়ালগ দিয়ে কাগজে/প্রিন্টারে ছাপানো (আইটেম 7 — print CSS-টা production printToPDF পথে ১ পাতা প্রমাণিত)।

---

## P1 — অগ্রাধিকার ১

### ১. চালু হলেই আপডেট চেক (অটো-চেক) — FIXED & TESTED
- **মূল কারণ:** আপডেট চেক ছিল শুধু হাতে চাপলে (Settings-এর "Check for update") — চালু হলে কখনো নিজে থেকে চলত না, তাই ব্যবহারকারী না চাপলে নতুন সংস্করণের খবরই পেতেন না।
- **পরিবর্তন:** চালুর ~৩০ সেকেন্ড পর একবার নীরবে চেক (`scheduleAutoUpdateCheck`, `src/app.js`); আপডেট থাকলেই টোস্ট দেখায়, না থাকলে কিছু বলে না; কখনো নিজে থেকে ডাউনলোড করে না। `src/drive-updater.js`-এ `APP_VERSION '2.5.7'`, `APP_VERSION_CODE 30`।
- **ফাইল:** `src/app.js`, `src/drive-updater.js`, `src/i18n.js` (`upd.availableToast`)।
- **পরীক্ষা:** unit (২৯-চেক ফাইলে "auto update check scheduled once after launch") + smoke: `updaterState.checkedAt` সেট (আসল GitHub latest v2.5.6-এর সঙ্গে তুলনা করে up-to-date)।
- **সীমা:** অফলাইনে চেক ব্যর্থ হলে `failed` দেখায়, নীরবে "আপ-টু-ডেট" বলে না।

### ২৪. ফোনের আপডেটার (আসল কারণ খুঁজে পাওয়া যায়নি — তদন্ত) — FIXED — NOT FULLY VERIFIED
- **মূল কারণ:** কোড থেকে নির্দিষ্ট ট্রিগার শনাক্ত করা যায়নি (প্রার্থী: চেক কখনো চাপা হয়নি; রিলিজ ট্যাগ/ড্রাফট সমস্যা; ফোনের WebView থেকে api.github.com-এ fetch ব্যর্থ; cache-বাস্টার ছিল না)।
- **পরিবর্তন:** (ক) আইটেম ১-এর অটো-চেক — আর হাতে চাপতে হয় না; (খ) API কলে cache-buster (`?_=<ms>`, `cacheBustedUrl`); (গ) Settings-এর আপডেটার লাইনে স্পষ্ট অবস্থা (Update available / Already up to date / Connection failed / Update check failed) — কখনো নীরবে ব্যর্থ হয় না; (ঘ) মক GitHub API দিয়ে আপডেটার শনাক্তকরণের unit test।
- **ফাইল:** `src/drive-updater.js`, `src/app.js`, `test/review-fixes-257.test.js`।
- **পরীক্ষা:** unit (403 rate-limit → releases পাতা থেকে v2.5.8 শনাক্ত, `releasesPageUrl` সহ; fallback ব্যর্থ হলে `rate-limit` এরর + GitHub মেসেজ) + smoke (একই মক কেস)।
- **সীমা (গুরুত্বপূর্ণ):** আসল ফোনে WebView fetch + সিস্টেম ব্রাউজারে APK ডাউনলোড যাচাই হয়নি — ব্যবহারকারীর ফোনে পরীক্ষা লাগবে। আর ঠিক করা আপডেটার নিজে নিজেকে পৌঁছে দিতে পারে না — **v2.5.7 একবার সরাসরি APK লিংক দিয়ে ইনস্টল করতে হবে**, তারপর থেকে অটো-চেক কাজ করবে।

### ৩+৪. মার্জিন ০.০০% + ডলার রেট fallback — FIXED & TESTED
- **মূল কারণ (দুটো বাগ):** (ক) `calcTx` (`src/core.js:115`) `(+tx.marginPct || 0)/100` ব্যবহার করত — Settings-এর ডিফল্ট ২৩%-এ fallback ছিল না; পুরনো/খালি লেনদেনে marginPct ০ থাকলে মার্জিন ০ হতো। (খ) `calcTx`-এর রিটার্নে `marginPct` ফিল্ডই ছিল না, তাই `marginCell` সবসময় ০% দেখাত — এমনকি সংরক্ষিত marginPct থাকলেও। রেটেরও কোনো fallback ছিল না (`+tx.rate || 0` → রেট না থাকলে ডলার ০)।
- **পরিবর্তন:** `calcTx(tx, settings)` — marginPct না থাকলে/০ হলে `settings.marginPct` (ডিফল্ট ২৩), রেট না থাকলে `settings.baseRate`; রিটার্নে কার্যকর `marginPct` ফিল্ড। নিজের margin/rate আছে এমন লেনদেন অপরিবর্তিত। সব internal caller এখন `db.settings` পাঠায়।
- **ফাইল:** `src/core.js`, `src/app.js` (`K` হেলপার), `src/report.js`, `src/bridge-commands.js`, `src/receipt.js` (শুধু caller)।
- **পরীক্ষা:** unit — ৳5000, margin/rate ছাড়া → ২৩% = ৳1150, net ৳3850, $28.21 (136.5 রেটে); নিজের মান থাকলে অপরিবর্তিত; settings ছাড়া পুরনো আচরণ। Smoke — নতুন `tx-5` (Pending, marginPct/rate একেবারে নেই): detail modal-এ ২৩% + $28.21; `tx-80` (marginPct 0, rate 100): ডলার 80.77 → 62.19, Total Spend $82-তে বাকি −$19.81, Due।
- **Desktop/Mobile:** Desktop টেবিল + ফোন কার্ড, দুটোতেই সঠিক।

### ৫. সম্পূর্ণ Completed কাস্টমারের তালিকায় $0 — FIXED & TESTED
- **মূল কারণ:** `customerSummary` সব লেনদেন (Completed-সহ) যোগ করত, তাই সম্পূর্ণ শেষ কাস্টমারও তালিকায় পুরনো টাকা দেখাত।
- **পরিবর্তন:** নতুন `customerActiveSummary(db, c)` — শুধু `custTable`/`custCards`-এ; `customerSummary` অপরিবর্তিত (WhatsApp, রসিদ, Reports, প্রোফাইল আগের মতোই)। সম্পূর্ণ Completed হলে $0.00 + Completed ব্যাজ; মিশ্র কাস্টমারে শুধু active লেনদেনের হিসাব।
- **ফাইল:** `src/core.js`, `src/app.js`।
- **পরীক্ষা:** unit (Faisal উদাহরণ: Completed → শূন্য, স্ট্যাটাস Completed; মিশ্র → শুধু active; Dashboard এটা ব্যবহার করে না) + smoke: Karim (সম্পূর্ণ Completed) তালিকায় $0.00 + Completed, অথচ প্রোফাইল/Reports/Dashboard-এ $28.21 / ১০০% / $0 — সব ভিউয়ে মিলেছে।

### ১৪. ফোনে #view স্ক্রল হয় না — FIXED & TESTED
- **মূল কারণ (নিশ্চিত):** `main{flex:1;min-width:0;display:flex;flex-direction:column}`-এ `min-height:0` ছিল না; flex-item-এর ডিফল্ট `min-height:auto` main-কে কনটেন্টের উচ্চতায় বাড়িয়ে দিত, তাই `#view` কখনো ছোট হতো না — ডকুমেন্ট স্ক্রল হতো, আর `render()`-এর স্ক্রল-রিস্টোর no-op ছিল।
- **পরিবর্তন:** `main{min-height:0}` (`src/styles.css`, ১ লাইন)।
- **ফাইল:** `src/styles.css`।
- **পরীক্ষা:** unit (CSS-এ `min-height:0` আছে) + smoke 320px: `#view` নিজে স্ক্রল হয় (`viewSt` 1572 = max, `docMax` 0), নিচে গেলে শেষ কার্ডের বোতাম FAB-এর গায়ে লাগে না, bottom nav-এর ওপরে থাকে (`actsBottom` 465 ≤ `navTop` 640)। (প্রথম রানে এই চেক ফেল করেছিল — কারণ শেষ recent সারি `.recent-scroll`-এর ভেতরে, নিজের স্ক্রল লাগে; চেক ঠিক করে দুটো স্ক্রলই চালানো হয়েছে — অ্যাপের বাগ নয়।)

### ২২+২৩. ব্রিজ কমান্ড চেক + ব্রাউজারে Google লগইন — FIXED — NOT FULLY VERIFIED (লাইভ auth বাকি)
- **মূল কারণ (আইটেম ২২):** টোকেন না থাকলে `runBridgeCycle` সঙ্গে সঙ্গে interactive re-auth পপ-আপ খুলত (কোনো ব্যাখ্যা ছাড়া); টোকেন থাকলেও Drive কল ব্যর্থ হলে টোস্টে গুপ্ত Drive API স্ট্রিং (`Drive API 403: …`) জুড়ে যেত, আর `error` কারণটা দেখাত শুধু "error"/"ত্রুটি"। ব্যবহারকারী যে টোস্ট দেখেছিলেন তার কারণ ছিল `'error'` (টোকেন থাকার পর Drive কল ব্যর্থ), `'not-linked'` নয়।
- **পরিবর্তন:** (ক) লিংক অবস্থা আগে দেখে সরল বার্তা ("Google লিংক করা নেই — লিংক করতে ট্যাপ করুন"); (খ) পপ-আপ খোলার আগে `checkBridge` জানিয়ে অনুমতি নেয় (`bridge.reauthAsk` কনফার্ম), তারপরই `runBridgeCycle({manual:true})` re-auth করে — অটো-চক্রে `interactive:false`, কখনো পপ-আপ খোলে না; (গ) সাধারণ Drive এরর সরল বাংলায় ম্যাপ (`bridgePlainErrorText`: 401/মেয়াদোত্তীর্ণ, স্কোপ নেই, API চালু নেই, টাইমআউট, নেটওয়ার্ক); চেনা চক্র-কারণ (busy / not-linked / unavailable) তাদের অনুবাদ করা `bridge.cycleReason.*` লেখাতেই দেখায় (smoke-এ পাওয়া বাড়তি ঠিক); (ঘ) ব্যর্থতার টোস্টে v2.4.4-এর `bridge.skipped` প্রিফিক্স আগের মতোই।
- **ফাইল:** `src/app.js`, `src/i18n.js` (EN+BN: `bridge.notLinkedPlain`, `bridge.reauthAsk`, `bridge.reauthing`, `bridge.err*`)।
- **পরীক্ষা:** unit (ম্যাপিং + ask-এর ক্রম + `opts.manual` re-auth) + smoke (busy / not-linked / re-auth timeout ৩০৩ms-এ fail-fast / scope-missing লাইন + re-link)।
- **সীমা:** টোকেন মেয়াদোত্তীর্ণ/স্কোপের আসল অবস্থা লাইভ Google ছাড়া পুনরুৎপাদন করা যায় না — ব্যবহারকারীর আসল অ্যাকাউন্টে যাচাই বাকি।
- **আইটেম ২৩:** ব্রাউজার লগইনের কোড পথ পরীক্ষা করা হয়েছে (`main.js` লোকাল সার্ভার + `/__auth/callback` + `signInWithGoogleBrowser`) — সুস্থ মনে হয়েছে, কোনো নির্দিষ্ট ত্রুটি পাওয়া যায়নি, তাই **রাখা হয়েছে, সরানো হয়নি**; পপ-আপ লগইন fallback হিসেবে আছে। আসল PC + লাইভ Google-এ যাচাই বাকি — **NOT VERIFIED**।

---

## P2 — অগ্রাধিকার ২

### ৬. রসিদ PDF (আসল PDF) — FIXED & TESTED
- **মূল কারণ:** PDF বানানোর কিছুই ছিল না (jsPDF/pdf-lib/html2canvas শূন্য) — রসিদ শুধু HTML মোডাল + `window.print` ছিল।
- **পরিবর্তন:** আসল PDF — Electron-এ `main.js`-এ `pdf:print` IPC (লুকানো উইন্ডোতে standalone HTML ছেপে `printToPDF` A4, Downloads-এ ফাইল), `preload.js`-এ `window.api.printPdf`; ফোনে সিস্টেম প্রিন্ট ডায়ালগ ("Save as PDF")। রসিদ/ইনভয়েসের সংখ্যা `Receipt.buildReceipt/buildInvoice` থেকেই — নতুন হিসাব নয়। ফাইলের নাম যাচাই (`pdfSafeName`: শুধু `.pdf`, path traversal অসম্ভব)। WhatsApp শেয়ার আগের মতোই আছে।
- **ফাইল:** `main.js`, `preload.js`, `src/app.js` (`docHtml`, `receiptDocHtml`, `invoiceDocHtml`, `downloadPdfDoc`, `receiptPdf`/`invoicePdf` অ্যাকশন), `src/i18n.js` (`rc.pdf*`)।
- **পরীক্ষা (smoke-এ দুটো আসল বাগ ধরা পড়ে ঠিক হয়েছে):** (ক) `printToPDF`-এর margins ইঞ্চিতে — 12 (mm ভেবে) দিলে `"margins must be less than or equal to pageSize"` এরর; 12mm ≈ **0.47in** করা হয়েছে। (খ) headless পরিবেশে `app.getPath('downloads')` `$HOME`-ই ফেরে (glib user-dirs ফাইল না থাকলে) — smoke-এ `~/.config/user-dirs.dirs` লিখে ঠিক করা হয়েছে; আসল মেশিনে এই ফাইল আগেই থাকে। ফল: রসিদ PDF (`Receipt-2026-11-20-tx-2.pdf`, `%PDF` দিয়ে শুরু) + ইনভয়েস PDF (১ পাতা) Downloads-এ জমা হয়।
- **খোলা প্রশ্ন (ব্যবহারকারীর সিদ্ধান্ত লাগবে):** Completed অর্ডারের রসিদে Used দেখায় আসল Meta খরচ ($25.26) + Remaining $0 — $2.38-এর ফারাকটা Additional Profit, রসিদে আলাদা করে লেখা নেই। রসিদে `usedShown` ($27.64) দেখানো উচিত কিনা, তা ব্যবহারকারী জানাবেন। (v2.5.6-এর টেস্ট স্পষ্ট করে "Deliberate raw sites: fund + receipt + audit" — তাই রসিদের Used বদলানো হয়নি।)

### ৭. ইনভয়েস ছাপলে খালি প্রথম পাতা — FIXED — NOT FULLY VERIFIED (প্রিন্ট ডায়ালগ বাকি)
- **মূল কারণ:** print CSS-এ `@page` নিয়ম ছিল না, পাতা-ভাঙার নিয়ম ছিল না; `has-modal` সেট হয় কিনা কোড থেকে নিশ্চিত ছিল না।
- **পরিবর্তন:** print CSS — `@page{size:A4;margin:12mm}`, মোডাল `overflow:visible`, ফুটার static, `break-inside` নিয়ম (`src/styles.css`)। `modal()` `has-modal` সেট করে — এটাই ছিল, তাই কারণ (a) বাতিল।
- **ফাইল:** `src/styles.css`, `src/app.js` (PDF পথ আইটেম ৬-এর সঙ্গে)।
- **পরীক্ষা:** unit (CSS-এ `@page` + overflow + static footer + break নিয়ম) + smoke: ইনভয়েস মোডাল খোলা অবস্থায় `has-modal` সেট (পেছনের অ্যাপ ছাপায় লুকানো থাকে) + মোডাল HTML + আসল `styles.css` production `printToPDF` পথে ছেপে **ঠিক ১ পাতা**। CDP `Page.printToPDF` Electron-এ নেই (`-32601 'Page.printToPDF' wasn't found`) — তাই এই পথে যাচাই করা যায়নি।
- **সীমা:** আসল PC-তে `window.print()` ডায়ালগ খুলে ছাপানো/প্রিন্ট-টু-PDF যাচাই বাকি — ব্যবহারকারীর PC-তে চূড়ান্ত নিশ্চিতকরণ লাগবে।

### ১৭. খরচের বোতাম শুধু active অর্ডারে — FIXED & TESTED (trade-off সহ)
- **মূল কারণ:** + Spend / Set Total Spend সব সারিতে দেখাত — Completed অর্ডারেও, যদিও Complete মানেই হিসাব শেষ।
- **পরিবর্তন:** `tx.status !== 'Completed'` হলে তবেই বোতাম (টেবিল, ফোন কার্ড, কাস্টমার টেবিল/কার্ড, প্রোফাইল)।
- **ফাইল:** `src/app.js`।
- **পরীক্ষা:** unit + smoke (Completed কার্ডে `hasAddUse`/`hasSetTotal` false; Running-এ ফিরলে আবার দেখায়)।
- **Trade-off (জানিয়ে রাখা):** বোতাম লুকানো মানে দেরিতে আসা Meta খরচের একমাত্র পথ বন্ধ — তখন live Additional Profit বেশি দেখাবে। Master Prompt স্পষ্ট করে লুকাতে বলেছে; ব্যবহারকারীর নিজের পথ: Edit → Pending/Running করলে বোতাম ফিরে আসে। **Bridge-এর `set_total_spend`/`add_daily_spend` পথ ইচ্ছে করে বন্ধ করা হয়নি** (Mumax-এর নিয়ন্ত্রিত পথ — দেরিতে আসা খরচের সংশোধন ওখান দিয়ে আসতে পারে)।

### ১২+১৩. রিপোর্ট বানানো + Reports-এ History — FIXED & TESTED
- **মূল কারণ (১২):** "Generate Report Now" শুধু `dailyReportAt` স্ট্যাম্প দিত — কোনো ফাইল, লেখা বা শেয়ার করার মতো আউটপুট ছিল না। **(১৩):** Reports-এ কাস্টমারভিত্তিক ইতিহাস দেখার কোনো উপায় ছিল না।
- **পরিবর্তন:** (১২) আসল স্ন্যাপশট কার্ড (তারিখসহ) + Copy/Share/WhatsApp অ্যাকশন (`genDailyReport`, `copyGeneratedReport`, `shareGeneratedReport`)। (১৩) Reports-এর প্রতি কাস্টমার সারিতে History বোতাম → মোডাল (পুরো লেনদেনের তালিকা + সংখ্যা + মোট)।
- **ফাইল:** `src/app.js`, `src/i18n.js` (`rep.generated*`, `rep.history*`)।
- **পরীক্ষা:** unit + smoke (Generated report কার্ড + Copy বোতাম; Karim-এর History মোডালে তার লেনদেন $28.21)।

### ২১. Additional Profit ক্রেডিট $0 হলেও দেখানো — FIXED & TESTED (লাইভ মান বাকি)
- **মূল কারণ:** ফান্ড-লোড ফর্মে ক্রেডিট লাইন + bought ঘর শুধু `credit > 0` হলে দেখাত — ক্রেডিট $0 হলে পরামর্শটাই উধাও হয়ে যেত।
- **পরিবর্তন:** ক্রেডিট লাইন সবসময় দেখায় ($0.00 + কেন) আর suggested add সবসময় হিসাব করে (`profitLoadSuggestion` $0 ক্রেডিটেও bought-ই ফেরে)।
- **ফাইল:** `src/app.js`, `src/i18n.js` (`fund.creditZero*`)।
- **পরীক্ষা:** unit + smoke (ক্রেডিট $0-তে hint "Additional Profit credit: $0.00 — …" + bought ঘর আছে; ক্রেডিট $8.21-তে bought $10 → suggested add $1.79)। লাভ কখনো দুবার গোনা হয় না (outstanding = মোট Additional Profit − profitApplied)।
- **সীমা:** লাইভ outstanding-ক্রেডিটের মান ব্যবহারকারীর আসল db ছাড়া যাচাই করা যায়নি।

---

## P3 — অগ্রাধিকার ৩

### ২৫. View-first (তালিকায় Edit/Delete নয়) — FIXED & TESTED
- **মূল কারণ:** Edit/Delete সরাসরি প্রতিটি সারি/কার্ডে ছিল — ভুলে চাপার ঝুঁকি।
- **পরিবর্তন:** তালিকা/কার্ড থেকে Edit/Delete সরিয়ে View বোতাম; লেনদেনের detail মোডাল (পুরো সংখ্যা + Edit/Note/Delete) আর ফান্ড-এন্ট্রির detail মোডাল (Edit/Delete) নতুন। কাস্টমার প্রোফাইল মোডাল আগেই ছিল। খরচের বোতাম active অর্ডারের কার্ডে আগের মতোই আছে (দৈনন্দিন প্রধান কাজ)।
- **ফাইল:** `src/app.js` (`viewTxDetail`, `viewFundDetail`, `custHistory` মোডাল), `src/i18n.js` (`tx.viewTitle`, `fund.viewTitle`)।
- **পরীক্ষা:** unit + smoke (tx-5 detail: ২৩% + $28.21, ভেতরে Edit + Delete; কার্ডে Edit/Delete নেই, View আছে; ফান্ড কার্ডেও একই)।

### ১৯+২০. Completed নিচে + স্ট্যাটাস-ক্রমে সাজানো — FIXED & TESTED
- **মূল কারণ:** সাজানো ছিল শুধু তারিখ-অবতরণ; Completed সারি active-এর মতোই দেখাত; 'Due' সংরক্ষিত নয় (derived) — সাজাতে হলে তা ব্যবহার করতে হয়।
- **পরিবর্তন:** নতুন `sortTxByStatus` — Due → Pending → Running/Active → Completed, প্রতি rank-এ তারিখ-অবতরণ (`src/core.js`); Completed সারি/কার্ডে `.tx-completed` কমপ্যাক্ট স্টাইল। ফিল্টার (স্ট্যাটাস, তারিখ, কাস্টমার) আগের মতোই কাজ করে।
- **ফাইল:** `src/core.js`, `src/app.js`, `src/styles.css`।
- **পরীক্ষা:** unit + smoke (সাজানো ক্রম `['tx-5','tx-4','tx-80','tx-3','tx-1','tx-2']` — Pending প্রথম, Completed শেষ)। Due প্রথম — কারণ বকেয়া/বেশি-খরচ সবচেয়ে জরুরি (Reports-এর `balanceRows`-ও সবচেয়ে-Due প্রথমে সাজায়)।

### ৮+৯+১০+১১. Dashboard — FIXED & TESTED
- **৮ Additional Profit:** আগে সবসময় খোলা বড় কার্ড (মোট + top-6 তালিকা) ছিল। এখন **বন্ধ করা একটাই বার** (মোট `•••` দিয়ে ঢাকা) — চোখের বোতামে মোট দেখায়, "Show details"-এ মোট $8.21 + ক্রেডিট $8.21 + ১টি Completed অর্ডার, নির্দিষ্ট উচ্চতার স্ক্রল বাক্সে (`.list-scroll` প্যাটার্ন)। লাভের অঙ্ক শুধু এখানেই — লেনদেন/প্রোফাইলে কোথাও নয়। Smoke: masked → eye → details, তিন ধাপেই যাচাই।
- **৯ Dashboard বাক্স:** Campaign Status ডোনাট ফোনের Dashboard-এ আর লুকানো হয় না (মোবাইল CSS থেকে `.dash-donut` লুকানো তুলে দেওয়া হয়েছে) — Status বড় থাকে। Smoke 360px: ডোনাট দেখা যায়।
- **১০ ডলার-রেট এডিটর:** Dashboard-এ কমপ্যাক্ট inline এডিটর (`#dashRate` 136.5 + সেভ) + Settings-এর লিংক; গ্রাহক-রেটের লাইন আগের মতোই এক লাইনে। Smoke: এডিটর 136.5 + রেট লাইন।
- **১১ Recent Transactions:** ফোনে নির্দিষ্ট উচ্চতা (340px) + `overflow:auto` কনটেইনার (`.recent-scroll`) — আর অসীম লম্বা তালিকা নয়। Smoke 360px/320px: নাম/বোতাম/ব্যাজ সব জায়গায় ঠিক।

### ১৫+১৬. UI সাজানো + আইকন (সবশেষে) — FIXED & TESTED
- **১৫ কমপ্যাক্ট পাস:** KPI সংখ্যা 25px→23px, clamp 15px→14px, `.btn` প্যাডিং 9px→8px, ফোন কার্ডের বোতাম flex-basis 130px→110px; 44px টাচ টার্গেট আগের মতোই। স্ক্রিনশট যাচাই (PC 1280px + ফোন 360px/320px) — কোনো বোতাম কাটা যায় না, লেখা হারায় না।
- **১৬ আইকন:** ইমোজির বদলে ছোট inline-SVG সেট (`ICONS`/`ic()`: edit, trash, eye, eyeOff, note, chat, receipt, search, sync, history, download, printer, user, clip, chevD, chevR) — একরকম আকার, `currentColor`। হেডারের কমান্ড-চেক বোতাম এখন SVG সিঙ্ক আইকন (🔍/🔄 ইমোজি নয়)। Smoke: SVG উপস্থিতি যাচাই।

### ১৮. এডিটের ইতিহাস — KEPT (পরিবর্তন নয়) — VERIFIED
- **সিদ্ধান্ত:** রাখা হয়েছে। এডিট ফর্মে লাইভ প্রিভিউ (মার্জিন/net/ডলার/প্রতি-ডলার) + প্রতিটি এডিট audit-লগে যায় (`audit('tx.edit', old→new)`) + Settings-এ Activity log (`#auditList`, সর্বশেষ ২০টি) — তিনটিই যাচাই করা হয়েছে (কোড + unit test + smoke-এর Settings স্ক্রিনশট)। আইটেম ৩/৪ এই ফর্মই ছোঁয় — প্রিভিউ regression-test করা হয়েছে।

---

## Smoke-এ পাওয়া বাড়তি ঠিক (Master Prompt-এর বাইরে, রিগ্রেশন নয়)

1. **ব্রিজ চক্রের পর ভিউ রিফ্রেশ হয় না (আসল বাগ):** `runBridgeCycle` কমান্ড চালিয়ে ডেটা বদলালেও চলতি ভিউ আবার আঁকত না — পর্দায় পুরনো সংখ্যাই থেকে যেত (smoke-এ Completed টেবিল-সারি Running 71% দেখাচ্ছিল, যদিও db-তে Completed ছিল)। ঠিক: চক্রে ≥১টি কমান্ড চললে, মোডাল খোলা না থাকলে `render()` — ফর্ম ভরার সময় রি-রেন্ডার নয়। ফাইল: `src/app.js`। পরীক্ষা: smoke-এর টেবিল-নীল-বার চেক (আগে FAIL, এখন PASS)।
2. **Completed কার্ডের % নীল ছিল না:** কার্ডের % ছিল সাধারণ `<small>` (টেবিলে `.used-pct.b` ছিল)। ঠিক: Completed হলে `<span class="used-pct b">`। ফাইল: `src/app.js`। পরীক্ষা: smoke (কার্ডে `hasBluePct` true)।
3. **PDF margins ইঞ্চি (আইটেম ৬-এর follow-up):** উপরে আইটেম ৬ দেখুন।
4. **`bridgePlainErrorText`-এ চেনা কারণের ম্যাপিং (আইটেম ২২-এর follow-up):** `busy`/`not-linked`/`unavailable` এখন তাদের অনুবাদ করা `bridge.cycleReason.*` লেখা ফেরে। ফাইল: `src/app.js`। পরীক্ষা: unit (নতুন assertion) + smoke (busy টোস্টে নির্দিষ্ট কারণ)।

---

## ফাইল পরিবর্তনের সারাংশ (কমিট `f9c8662` + `6c8ba08`)

33 + 3 ফাইল; `src/core.js` (calcTx fallback, `customerActiveSummary`, `sortTxByStatus`), `src/app.js` (সব UI/ব্রিজ/রিপোর্ট/PDF/আইকন), `src/styles.css` (min-height, নীল বার, ডোনাট, recent-scroll, print CSS, কমপ্যাক্ট), `src/i18n.js` (EN+BN 678 কী), `src/drive-updater.js` (2.5.7/30, cache-buster, অটো-চেক), `src/report.js`, `src/bridge-commands.js`, `src/receipt.js` (caller-মাত্র), `main.js` (PDF IPC + margins), `preload.js` (`printPdf`), `src/index.html` (verTxt 2.5.7), `android/app/build.gradle` (30/2.5.7), `MainActivity.java` (error.html?v=2.5.7), `package.json` (2.5.7 + টেস্টে 257 ফাইল), `test/review-fixes-257.test.js` (নতুন, ২৯ চেক) + পুরনো টেস্টে Master Prompt-অনুযায়ী আপডেট (প্রতিটিতে v2.5.7 নোট)।

## যা করা হয়নি / অনুমতি লাগবে

- GitHub-এ **push করা হয়নি**, Release বানানো হয়নি, ট্যাগ দেওয়া হয়নি — ব্যবহারকারীর অনুমতি ছাড়া হবে না।
- **Portable নেই** — রিলিজে শুধু Setup.exe + APK (Windows zip + সোর্স zip সহ); কোথাও Portable-এর উল্লেখ নেই।
- লাইভ যাচাই বাকি (উপরে "যা যাচাই হয়নি" দেখুন) — আসল ফোন, আসল PC, লাইভ Google, আসল db।

