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
