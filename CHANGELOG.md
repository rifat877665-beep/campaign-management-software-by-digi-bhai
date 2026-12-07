# Changelog — Campaign Management Software by Digi Bhai

> **নিয়ম:** সব সংস্করণ এখানে তারিখসহ লেখা হবে। কোনো ফিচার, দাম বা সংখ্যা অনুমান করে লেখা যাবে না — শুধু যা সত্যিই করা হয়েছে, তা-ই লিখতে হবে।

---

## v2.5.1 — ফোনের আপডেটার ঠিক করা (ব্রাউজার ডাউনলোড), PC ডাউনলোড প্রগ্রেস, "Run installer"-এ অ্যাপ আগে বন্ধ (7 Dec 2026)

**আগের সংস্করণ:** v2.5.0। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **সংস্করণ সর্বত্র:** 2.5.1 / Android versionCode 24।

> ℹ️ **ফোনে** আপডেটের পর আগের মতো একবার আবার লগইন চাইবে (versionCode 23 → 24) — ডেটা Firestore থেকে আবার সিঙ্ক হয়। **Google আবার লিংক করতে হবে না** — v2.4.4-এর Drive স্কোপই আছে, নতুন consent লাগে না।

### কেন এই সংস্করণ

v2.5.0-তে ফোনের ইন-অ্যাপ আপডেটার "Download update" চাপলে "Download failed: Failed to fetch" দিত — GitHub-এর asset ডাউনলোডে CORS হেডার নেই বলে Android WebView-এর fetch() আটকে যায়। আর PC-তে "Run installer" চাপলে চালু থাকা অ্যাপের ওপরে ইনস্টলার বসতে গিয়ে Windows ফাইল-লক এরর দিত। এই সংস্করণ শুধু সেই তিনটি ঠিক করে — আর কিছু বদলায়নি। Add Spend / Set Total Spend আগের মতোই; `src/core.js`-এর গণিত ছোঁয়া হয়নি; লোগো আঁকা/রং বদলানো হয়নি।

### কী বদলেছে

- **ফোনের আপডেট ডাউনলোড এখন ব্রাউজারে:** "Download update" চাপলে APK-র লিংক সিস্টেম ব্রাউজারে খোলে — ব্রাউজারের DownloadManager APK ডাউনলোড করে (ব্রাউজারের নোটিফিকেশনেই প্রগ্রেস দেখায়)। fetch+blob পথটি ফোন থেকে তুলে দেওয়া হয়েছে — ওটাই "Failed to fetch"-এর কারণ ছিল। নতুন কোনো প্লাগইন বা নেটিভ কোড লাগেনি (Capacitor-এর নিজের বাইরের-লিংক পথেই ব্রাউজার খোলে); `window.open` ব্যবহার করা হয়নি — Capacitor-এর WebView-এ সেটা চুপচাপ কিছুই করে না। ডাউনলোড শেষে ফাইলটিতে ট্যাপ করে সিস্টেম ইনস্টলারে ইনস্টল করতে হয় — Android কখনো নিজে থেকে ইনস্টল করে না, অ্যাপও সে প্রতিশ্রুতি দেয় না। আপডেট চেক (GitHub API) আগের মতোই আছে।
- **PC ডাউনলোড প্রগ্রেস:** Settings-এর আপডেটার জায়গায় ডাউনলোডের সময় আসল প্রগ্রেস বার + শতাংশ দেখায় (main প্রসেস থেকে আসে)। ফোনে ব্রাউজারের নোটিফিকেশনেই প্রগ্রেস দেখায়, আর অ্যাপে "ব্রাউজারে ডাউনলোড হচ্ছে" লেখা থাকে।
- **PC "Run installer" — অ্যাপ আগে বন্ধ:** ইনস্টলার চালু হওয়ার পর অ্যাপ বন্ধ হয় (আগে ইনস্টলার detached-ভাবে চালু, তারপর অ্যাপ quit) — তাই ইনস্টলার আর চালু অ্যাপের ফাইল-লক এরর দেয় না। বোতাম চাপলে "ইনস্টলার চালু হচ্ছে — অ্যাপটি এখন বন্ধ হবে" জানিয়ে দেওয়া হয়।
- **Portable আর নেই:** রিলিজে এখন শুধু ৫টি ফাইল — Setup.exe, APK, Windows zip, source zip, INSTALL-BINARIES.md। Portable বিল্ড আর বানানো হয় না, `package.json`-এর portable টার্গেটও তুলে দেওয়া হয়েছে। আপডেটার আগের মতোই PC-তে Setup.exe আর ফোনে APK নেয়।
- **সংস্করণ:** `package.json` 2.5.1; `src/drive-updater.js` APP_VERSION 2.5.1 + APP_VERSION_CODE 24; `android/app/build.gradle` versionCode 23 → 24, versionName 2.5.1; `MainActivity.java` error.html `?v=2.5.1`; `src/index.html` verTxt 2.5.1; `src/app.js`-এর fallback `'2.5.1'`।

---

## v2.5.0 — সম্পূর্ণ সংযোগ: হেডারে কমান্ড চেক, ইনভয়েস, ব্রিজের পূর্ণ পরিসর (7 Dec 2026)

**আগের সংস্করণ:** v2.4.6। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **সংস্করণ সর্বত্র:** 2.5.0 / Android versionCode 23।

> ℹ️ **ফোনে** আপডেটের পর আগের মতো একবার আবার লগইন চাইবে (versionCode 22 → 23) — ডেটা Firestore থেকে আবার সিঙ্ক হয়। **Google আবার লিংক করতে হবে না** — v2.4.4-এর Drive স্কোপই আছে, নতুন consent লাগে না।

### কেন এই সংস্করণ

ব্যবহারকারীর জমানো ছোট বদলগুলো একসাথে — হেডারে কমান্ড চেক, অপ্রয়োজনীয় "ডলার কেনা" সেকশন ফেলে দেওয়া, ছোট আইকন-মাত্র মুছার বোতাম, আসল ইনভয়েস, আর ব্রিজের সম্পূর্ণ পরিসর (DRIVE-BRIDGE.md দেখুন)। Add Spend / Set Total Spend হুবহু আগের মতোই আছে; `src/core.js`-এর গণিত ছোঁয়া হয়নি; লোগো আঁকা/রং বদলানো হয়নি।

### কী বদলেছে

- **হেডারে "কমান্ড চেক" বোতাম:** সিঙ্ক পিলের পাশে — PC-তে আইকন + "কমান্ড চেক" লেখা, ফোনে আইকন-মাত্র। Settings-এর বোতামের মতোই একই কাজ করে; পাশে ছোট করে শেষ চেকের সময় দেখায় (শেষ কমান্ড / শেষ state তাজা করার সময়)। Settings-এর বোতামও আছে — সরানো হয়নি।
- **"ডলার কেনা" সেকশন তুলে দেওয়া হয়েছে:** Fund পাতা থেকে কেনার লগের তালিকা, "+ New" বোতাম, "Import fund loads" বোতাম, গড়ের দেখানো — আর গড়-রেটের KPI কার্ডও নেই। শুধু UI গেছে: `dollarPurchases` ডাটা, ফান্ড এন্ট্রি, রিপোর্টের ভেতরের গড়-রেটের হিসাব — সব আগের মতোই আছে। ফান্ড ফর্মের "ডলার কেনার লগেও যোগ করো" চেকবক্সও আছে (লগই রিপোর্টের গড় রেটের উৎস); ফান্ড টেবিলই এখন লোডের একমাত্র রেকর্ড।
- **কম-ব্যালেন্স সতর্কতা $5:** এটা সেটিং, কোড নয় — কোডের ডিফল্ট আগের মতোই $5; এই বিল্ড কোনো সেটিং রিসেট করে না।
- **মুছার বোতাম ছোট আইকন-মাত্র:** ফোনের কার্ডে (কাস্টমার, লেনদেন, ফান্ড) আর ফর্মের ফুটারে (কাস্টমার/লেনদেন/ফান্ড এডিট) — বড় পুরো-চওড়া "🗑 Delete" আর নেই; ছোট 44px 🗑 বোতাম এক পাশে, নাম শুধু title-এ। PC টেবিল আগের মতোই ছোট আইকন-মাত্র। নিশ্চিতকরণের পপআপ আগের মতোই আছে।
- **আসল ইনভয়েস:** প্রোফাইলের Print বোতাম এখন স্ক্রিন নয়, সাজানো ইনভয়েস ছাপে — লোগো (অ্যাপের লোগো / আপলোড করা লোগো / লোগো ছাড়া), ইনভয়েস নম্বর, তারিখ, কাস্টমার/Page/ফোন, Settings-এর ডিফল্ট লেখা, সব লেনদেন লাইন আইটেম হিসেবে (তারিখ, প্রদত্ত, রেট, ডলার, ব্যবহৃত, বাকি), আর মোট (প্রদত্ত, প্রাপ্ত ডলার, ব্যবহৃত, অবশিষ্ট/বকেয়া)। Settings → ইনভয়েস-এ ডিফল্ট লেখা বদলানো যায়, লোগো আপলোড করা যায় (PNG/JPG, ২০০ KB পর্যন্ত)। তারিখ, কাস্টমার, লাইন আইটেম, মোট — সব নিজে থেকে বসে; কোনো সংখ্যা বানানো হয় না।
- **ব্রিজ — সম্পূর্ণ সংযোগ (১৪টি কমান্ড):** নতুন — `update_customer` (কোড বা Page নামে; name/page/pageUrl/phone — Page URL এখন ব্রিজেই বসে), `add_transaction` (Running লেনদেন বানায়), `update_transaction` (paid/rate/date/note সংশোধন), `delete_transaction` / `delete_customer` / `delete_fund` (শুধু `confirm:true` থাকলে; ফলে ঠিক কী মোছা হয়েছে তা লেখা থাকে), `add_fund` / `update_fund` (ফান্ড ফর্মের মতোই — লোডের সঙ্গে কেনার লগও বাঁধা হয়), `set_total_spend` (Page নামে, Running লেনদেনের মোট খরচ), `get_data` (পুরো ডাটা: কাস্টমার, লেনদেন, ফান্ড, কেনার লগ)। `update_setting`-এ নতুন key: `invoiceText`, `invoiceLogo`, `syncIntervalHours` (প্রিসেট ১/২/৪/৬/১২ ঘণ্টা)। নিরাপত্তা আগের মতোই কঠোর: ডলার রেট কমান্ড দিয়ে কখনো বদলায় না; Meta ক্যাম্পেইন বা WhatsApp-এ হাত দেওয়ার কমান্ড নেই; মোছা শুধু ব্যবহারকারী ঠিক সেই মোছাটা স্পষ্ট করে বললে আর `confirm:true` থাকলে; ফান্ড রুটিনে হাতে লোড করাই নিয়ম। DRIVE-BRIDGE.md-ই চুক্তি — সেখানেই ১৪টি কমান্ডের পূর্ণ বিবরণ।
- **ইন-অ্যাপ আপডেটার ঠিক করা (PC):** আপডেটার Setup.exe-কেই নেয় — আগের কোডে GitHub API-র তালিকায় Portable আগে থাকলে ভুল করে Portable ডাউনলোড হতো (ইনস্টলারের বদলে পোর্টেবল চলত, ইনস্টল করা অ্যাপ পুরনোই থাকত)। Setup না থাকলে যেকোনো .exe-ই ফলব্যাক। ফোনের APK বাছাই আগের মতোই আছে।
- **সংস্করণ:** `package.json` 2.5.0; `src/drive-updater.js` APP_VERSION 2.5.0 + APP_VERSION_CODE 23; `android/app/build.gradle` versionCode 22 → 23, versionName 2.5.0; `MainActivity.java` error.html `?v=2.5.0`; `src/index.html` verTxt 2.5.0; `src/app.js`-এর fallback `'2.5.0'`।

---

## v2.4.6 — রিভিউ-ফিক্স (7 Dec 2026)

**আগের সংস্করণ:** v2.4.5। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **সংস্করণ সর্বত্র:** 2.4.6 / Android versionCode 22।

> ℹ️ **ফোনে** আপডেটের পর আগের মতো একবার আবার লগইন চাইবে (versionCode 21 → 22) — ডেটা Firestore থেকে আবার সিঙ্ক হয়। **Google আবার লিংক করতে হবে না** — v2.4.4-এর Drive স্কোপই আছে, নতুন consent লাগে না।

### কেন এই সংস্করণ

v2.4.4-এর কোড রিভিউ (দুই দফা) থেকে পাওয়া টাকার নিরাপত্তা, ফোনের ভাঙা জিনিস আর মৃত কোডের ফিক্স — ব্যবহারকারীর সিদ্ধান্ত অনুযায়ী। Add Spend / Set Total Spend হুবহু আগের মতোই আছে; শুধু একই দুটো বোতাম কাস্টমার প্রোফাইল আর PC Customers টেবিলেও যোগ হয়েছে।

### কী বদলেছে

- **Delete-all:** মোডাল এখন সতর্ক করে — মুছলে অন্য ডিভাইসের ডাটাও মুছে যাবে (সিঙ্ক), সেটিংস থাকবে। মোছার আগে আসল safety backup — PC-তে আগের মতোই; ফোনে Google লিংক থাকলে Drive ব্যাকআপ, না থাকলে .itcb ডাউনলোড। মোছার পর Drive স্বয়ংক্রিয় ব্যাকআপ + সংযোগের নিজে থেকে তাজা করা বন্ধ হয়ে যায়।
- **Restore:** ফোনেও রিস্টোরের আগে safety net (Drive ব্যাকআপ বা .itcb ডাউনলোড), সত্যি লেখাসহ।
- **WhatsApp টেমপ্লেট Reset:** নিশ্চিতকরণ ছাড়া আর হয় না; Reset বোতাম Save থেকে সরিয়ে ওপরে নেওয়া হয়েছে। পৌঁছানো-যায়-না এমন ২ টেমপ্লেট (complete, payment) তুলে দেওয়া হয়েছে — ৫টি আছে।
- **দৈনিক রিপোর্ট:** 12:00-তে আর Reports ভিউতে জোর করে নেওয়া হয় না — শুধু টোস্ট। দৈনিক রিপোর্ট আর কম-ব্যালেন্স সতর্কতার on/off সুইচ (Settings → সাধারণ, সিঙ্কড সেটিং, ডিফল্ট চালু)।
- **সরানো হয়েছে:** legacy Excel/Sheets ইমপোর্ট, CSV খরচ ইমপোর্ট, CSV এক্সপোর্ট (৪টি), MCP screen-state চেইন, Diagnostics-এর Test save বোতাম, মৃত কোড (`Core.monthly()`, `STATUS_BN`, `Store.stampRecord()`, রসিদের margin/txRemaining, `cancelFirstBridgeCycle` হুক), ৩৩টি মৃত i18n কী, মৃত আইকন ফাইল, মৃত CSS `.mcp-conn`। `pc-firestore-sync.js`-এর overspend গার্ড তুলে দেওয়া হয়েছে — অ্যাপের মতোই overspend এখন Due হয়।
- **ফোন:** Open-folder বোতাম লুকানো (ফোনে লোকাল ফোল্ডার নেই), ভুল "cloud off" লেখা আর "Documents ফোল্ডারে ব্যাকআপ" লেখা ঠিক করা হয়েছে। টগল Google লিংক না থাকলে আর ON দেখায় না।
- **সাজানো:** Show Mumax এখন Bridge সেকশনে ("Check for commands now"-এর পাশে); "Load dollars!" ব্যানার এখন Fund ভিউ খোলা বোতাম; ডলার রেট/মার্জিন শুধু Dashboard-এ; ফান্ড লোড মানেই ডলার কেনা — সব লোড লগে থাকলে "Import fund loads" বোতাম লুকায়; App update এখন About কার্ডের ভেতরের সারি; Activity log ভাঁজ করা, Backup-এর নিচে।
- **নতুন:** কাস্টমার প্রোফাইলে ছবি (শুধু এই ডিভাইসেই থাকে — সিঙ্ক হয় না) + পেইজের লিংক (টেক্সট, সিঙ্ক হয়)। প্রোফাইলে ছবি ও ক্লিক করা যায় এমন পেইজ লিংক দেখায়।
- **লেখা:** "See SYNC-SETUP.md / PC-SCHEDULE.md" লেখা সরানো; "Running with Due" → "Due"; তারিখ ফিল্টারের dd/mm hint সরানো; Reports-এ "Days left" কলাম শুধু dated খরচ থাকলে দেখায়; ৫টি অনুপস্থিত অডিট লেবেল (BN+EN) যোগ করা হয়েছে।
- **সংস্করণ:** `package.json` 2.4.6; `src/drive-updater.js` APP_VERSION 2.4.6 + APP_VERSION_CODE 22; `android/app/build.gradle` versionCode 21 → 22, versionName 2.4.6; `MainActivity.java` error.html `?v=2.4.6`; `src/index.html` verTxt 2.4.6; `src/app.js`-এর fallback `'2.4.6'`। `src/core.js`-এর গণিত ছোঁয়া হয়নি; লোগো আঁকা/রং বদলানো হয়নি।

---

## v2.4.5 — আইকন আপডেট (7 Dec 2026)

**আগের সংস্করণ:** v2.4.4। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **সংস্করণ সর্বত্র:** 2.4.5 / Android versionCode 21।

> ℹ️ **ফোনে** আপডেটের পর আগের মতো একবার আবার লগইন চাইবে (versionCode 20 → 21) — ডেটা Firestore থেকে আবার সিঙ্ক হয়। **Google আবার লিংক করতে হবে না** — v2.4.4-এর Drive স্কোপই আছে, নতুন consent লাগে না।

### কেন এই সংস্করণ

ব্যবহারকারী 7 Dec 2026-এ নতুন CAS আইকন ফাইল (৪টি PNG) দিয়েছেন। PC-তে অ্যাপের আইকন ভুল দেখাত (টাস্কবার/উইন্ডোতে অন্য আইকন আসত), আর ফোন ও PC দুটোতেই আইকন বদলে নতুন CAS লোগো বসানো দরকার ছিল। শুধু আইকন/লোগো বদলানো হয়েছে — কোনো ফিচার, সেটিং বা আচরণ বদলায়নি।

### কী বদলেছে

- **Launcher / taskbar / window আইকন — symbol-only (মেগাফোন + বার চার্ট, লেখা ছাড়া):** ব্যবহারকারীর `icon-1.png` থেকে। ছোট সাইজে লেখা পড়া যায় না বলেই symbol-only। PC: `build/icon.png` (512) + `build/icon.ico` (16/20/24/32/40/48/64/128/256) একসঙ্গে একই আর্টওয়ার্ক থেকে বানানো। Android: পুরো mipmap সেট (`ic_launcher.png` + `ic_launcher_round.png`: 48/72/96/144/192) + adaptive foreground (`ic_launcher_foreground.png`: 108/162/216/324/432)।
- **PC-তে ভুল আইকনের আসল কারণ ঠিক করা:** `package.json`-এ `signAndEditExecutable: false` ছিল v2.1.0 থেকে — তাই electron-builder অ্যাপের exe-তে কখনো আইকন বসাতই না; ইনস্টলারের নিজের আইকন ঠিক ছিল, কিন্তু ভেতরের অ্যাপের exe-তে Electron-এর ডিফল্ট (atom) আইকন থাকত — এটাই ব্যবহারকারী টাস্কবারে দেখতেন। এখন `true` করা হয়েছে। VM-এ rcedit-এর ৩২-বিট Wine সাপোর্ট নেই বলে electron-builder-এর ক্যাশে `rcedit-ia32.exe`-এর জায়গায় ৬৪-বিট `rcedit-x64.exe` বসানো হয়েছে (VM টুলচেইন ঠিক করা, অ্যাপের কোড নয়) — dist এখন exe-তে নতুন আইকন বসায় (48px পিক্সেল-মিল যাচাই করা হয়েছে)।
- **অ্যাপের ভেতরে — full glossy artwork (লেখাসহ):** ব্যবহারকারীর `Glossy_CAS_Campaign_Management_Icon__1.png` (1254×1254) থেকে `src/assets/logo-full.png` (1024, শুধু resize)। Login gate-এর লোগো আর About অংশে এখন এটাই; sidebar/topbar-এর ছোট মার্ক symbol-only (`src/assets/logo.png`) আগের মতোই।
- **Splash:** ১০টি drawable (port/land × mdpi–xxxhdpi) — full glossy artwork সাদা ব্যাকগ্রাউন্ডে মাঝখানে।
- **ডান-ধারের ত্রুটি পরীক্ষা:** পুরনো মাস্টারের ডান-ধার কাটা (dark blue sliver) নতুন ফাইলগুলোতে নেই — নতুন glossy ফাইলগুলোর ডান ধার মাঝ-উচ্চতায় পুরো transparent, আর্টওয়ার্ক ক্যানভাসের ১৬px ভেতরে শেষ হয়। তবে glossy মাস্টার থেকে symbol crop করলে ডান ধারে "CAS"-এর C ঢুকে পড়ে (x≥470) — তাই symbol-এর বড় সাইজগুলো (512/432/256) `icon-1.png` থেকে Lanczos upscale + sharpening দিয়ে বানানো হয়েছে, আঁকা/রং বদলানো হয়নি। 16/32/48px-এ যাচাই করা হয়েছে।
- **সংস্করণ:** `package.json` 2.4.5; `src/drive-updater.js` APP_VERSION 2.4.5 + APP_VERSION_CODE 21; `android/app/build.gradle` versionCode 20 → 21, versionName 2.4.5; `MainActivity.java` error.html `?v=2.4.5`; `src/index.html` verTxt 2.4.5; `src/app.js`-এর দুটো fallback `'2.4.5'`। `src/core.js`-এর গণিত ছোঁয়া হয়নি; লোগো আঁকা/রং বদলানো হয়নি — শুধু resize/crop।

---

## v2.4.4 — Drive bridge-এর নীরব ব্যর্থতা ঠিক করা + MCP তুলে দেওয়া (6 Dec 2026)

**আগের সংস্করণ:** v2.4.3। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **সংস্করণ সর্বত্র:** 2.4.4 / Android versionCode 20।

> ⚠️ **ইনস্টলের পর একবার Google আবার লিংক করতে হবে (PC + ফোন, দুটোতেই):** এই সংস্করণ থেকে অ্যাপ Drive-এর পুরো স্কোপ (`https://www.googleapis.com/auth/drive`) চায় — পুরনো টোকেনে এই স্কোপ নিজে থেকে আসে না, Google শুধু নতুন consent-এই দেয়। Settings → Drive → "🔍 Check Drive permission" চাপলে কোন স্কোপ নেই তা দেখাবে, আর Bridge অংশে "🔗 Google আবার লিংক করুন" বোতাম আসবে — একবার চাপলেই নতুন স্কোপসহ টোকেন আসে, ডেটা কিছু মোছা হয় না। **ফোনে** আপডেটের পর আগের মতো একবার আবার লগইনও চাইবে (versionCode 19 → 20) — ডেটা Firestore থেকে আবার সিঙ্ক হয়।

### কেন এই সংস্করণ

6 Dec 2026 রাতে Drive bridge-এর ৬টি কমান্ড (Mumax-এর লেখা `cmd-mumax-20261206-2156-*.json`) ঘণ্টার পর ঘণ্টা Drive-এ পড়ে ছিল — অ্যাপ টোকেন সচল থাকা সত্ত্বেও কিছুই চালায়নি, কোনো অডিট লেখেনি, কোনো result ফাইল বানায়নি, Bridge status-এ "Ready" আর "Last command: No commands yet" দেখাচ্ছিল। কোড + Drive প্রমাণ থেকে মূল কারণ পাওয়া গেছে: **OAuth স্কোপ**। অ্যাপ শুধু `drive.appdata` + `drive.file` চাইত — `drive.file`-এ অ্যাপ শুধু নিজের বানানো/খোলা ফাইলই দেখতে পায়; Mumax-এর cmd ফাইল বানিয়েছিল আরেকটি OAuth ক্লায়েন্ট (Hatch Drive কানেক্টর), তাই অ্যাপের `listCommandFiles` প্রশ্ন সবসময় `[]` ফেরাত। প্রতিটা চক্র তাই "সফলভাবে" ০ ফাইল পেত, `state.json` রিফ্রেশ করত (22:01/22:17-এর লেখাগুলো এটাই), আর কিছুই করত না। বোতামের ওয়্যারিং, প্রশ্ন, ফোল্ডার, টোকেন, চক্রের লজিক — সব ঠিক ছিল; শুধু স্কোপটাই ভুল ছিল।

একই রাতে ব্যবহারকারী দুটো সিদ্ধান্ত জানিয়েছেন: (1) **MCP আর দরকার নেই — তুলে দাও**; (2) **"Save diagnostics" অংশটা বিভ্রান্তিকর — ছোট করো**। আর আপডেটার স্ক্রিনে "Could not check for updates (http-403)" দেখাচ্ছিল — রিপো PUBLIC হওয়া সত্ত্বেও — সেটাও তদন্ত করতে বলেছেন।

### ঠিক করা

- **Bridge — পুরো Drive স্কোপ (মূল কাজ):** `src/sync-firebase.js`-এর `googleProvider()` আর ফোনের `GoogleAuth.java`-র `DRIVE_AUTH_TOKEN_TYPE` — দুই পথেই এখন `https://www.googleapis.com/auth/drive` চাওয়া হয় (`drive.appdata` + `drive.file`-এর সঙ্গে)। `drive.readonly` + `drive.file` যথেষ্ট নয় — bridge-কে Mumax-এর লেখা ফাইল পড়তে হয়, result ফাইল লিখতে হয়, আর cmd ফাইল মুছতে হয় যা অ্যাপ নিজে বানায়নি। `src/drive-updater.js`-এ `DRIVE_FULL_SCOPE` ধ্রুবক + `DRIVE_SCOPES_NEEDED` (৩ স্কোপ) যোগ করা হয়েছে; পুরনো "পুরো Drive কখনো চাওয়া হয় না" দাবি সরিয়ে কেন লাগে তা লেখা হয়েছে।
- **Bridge — স্কোপ নেই তা ধরা পড়ে, আবার লিংক করতে বলা হয়:** `src/app.js`-এর `checkDrivePermissionNow()` এখন ৩ স্কোপই চায়; কোনটা নেই তা `driveState.scopeMissing`-এ রেখে Bridge অংশে দেখায় ("⚠️ এই স্কোপটি নেই" লাইন + "🔗 Google আবার লিংক করুন" বোতাম → `relinkGoogleForDriveScope()`; পরের re-auth-এ নতুন স্কোপ আসে)। সব নতুন স্ট্রিং EN+BN।
- **Bridge — প্রতিটা চক্রের ফলাফল দেখা যায়:** `runBridgeCycle`-এর সব early return এখন `noteCycleSkipped(reason)`-এ অডিট হয় (`bridge.cycleSkipped` + কারণ: unavailable/not-linked/busy/error) আর Bridge status লাইনে শেষ চক্রের সময় + কারণ দেখায় — একটা ট্যাপেই বোঝা যাবে কেন কিছু চলেনি।
- **Bridge — busy watchdog:** `bridgeState.busy` ৩ মিনিটের বেশি আটকে থাকলে পরের চক্র জোর করে রিসেট করে আর অডিট করে (`bridge.busyReset`)।
- **Bridge — re-auth কখনো চিরকাল আটকায় না:** `ensureDriveToken`-এর re-auth অপেক্ষা ৯০ সেকেন্ডে ক্যাপ করা হয়েছে (`Promise.race`; timeout-এ `lastReauthError` = `reauth-timeout`, false ফেরে)।
- **Bridge — "Check for commands now" সবসময় নির্দিষ্ট উত্তর দেয়:** চালানো হয়েছে Nটি / ০টি কমান্ড পাওয়া গেছে / বাদ গেছে: কারণ — খালি "Could not check for commands: " আর আসে না।
- **MCP পুরোপুরি তুলে দেওয়া:** Settings-এর MCP অংশ (UI + `refreshMcpSection` + `mcpToggle`/`mcpCopyConn`/`mcpRefreshAudit` অ্যাকশন + `mcp:navigate` লিসনার), `main.js`-এর MCP সার্ভার spawn + `mcp:*` IPC, `preload.js`-এর `mcp` অবজেক্ট, `mcp-server.js` + `test/mcp.test.js` + `package.json`-এর MCP এন্ট্রি — সব গেছে। `src/bridge-commands.js` আছে (bridge ব্যবহার করে); `main.js`-এর ফাইল-ওয়াচার/`handleExternalDbChange` আছে; খরচের নির্ধারিত পরিচয় `{date, source:'mcp'}` আগের মতোই (পুরনো spendLog এন্ট্রির সঙ্গে dedup মিল রাখতে)। ডকুমেন্টে "removed in v2.4.4" নোট: DRIVE-BRIDGE.md, PC-SCHEDULE.md (Mode 1 আর চলে না), README.md, `scripts/pc-firestore-sync.js`। ২৪টি `mcp.*` i18n কী প্রতি ভাষায় সরানো হয়েছে।
- **"Save diagnostics" ছোট করা:** এখন ছোট "Diagnostics (for support)" / "ডায়াগনস্টিক (সাপোর্টের জন্য)" collapsed `<details>` সারি — Test save বোতাম ভেতরে, কাজ আগের মতোই।
- **আপডেটার http-403 — তদন্ত + ঠিক করা:** `checkForUpdate` এখন GitHub API-র এরর body পড়ে: rate-limit (403 + "rate limit" বার্তা) আলাদা, not-found (404) আলাদা, অন্য http-XXX আলাদা — GitHub-এর আসল বার্তা রাখা হয়। "repo may be private" বিভ্রান্তিকর বার্তা সরানো হয়েছে। ফলব্যাক: API ব্যর্থ হলে `https://github.com/<repo>/releases/latest` পাতা থেকে ট্যাগ পড়ে (redirect URL, তারপর HTML-এর প্রথম `/releases/tag/vX.Y.Z` লিংক) — ফলব্যাকের ফলে `viaFallback:true`, `assets:[]`। হেডলেস যাচাইয়ে: 403 rate-limit বার্তা সঠিকভাবে ধরা পড়ে, আর ফলব্যাক সত্যিই কাজ করে (নিচে দেখুন)।
- **সংস্করণ:** `package.json` 2.4.4; `src/drive-updater.js` APP_VERSION 2.4.4 + APP_VERSION_CODE 20; `android/app/build.gradle` versionCode 19 → 20, versionName 2.4.4; `MainActivity.java` error.html `?v=2.4.4`; `src/index.html` verTxt 2.4.4; `src/app.js`-এর দুটো fallback `'2.4.4'`। নতুন স্ট্রিং EN+BN (স্কোপ-নেই, আবার লিংক, বাদ-গেছে, শেষ চক্র, চক্রের কারণ ৪টি, আপডেটার rate-limit/not-found)। `src/core.js`-এর গণিত ছোঁয়া হয়নি; লোগো ছোঁয়া হয়নি।

### যাচাই (Verification)

- **টেস্ট:** `npm test` — সব স্যুট পাস (নতুন `test/drive-bridge-244.test.js` 24/24: দুই OAuth পথে স্কোপ, permission চেক + স্কোপ সারফেসিং, দৃশ্যমান skip, watchdog, ৯০ সেকেন্ড timeout, নির্দিষ্ট টোস্ট, MCP অপসারণ, bridge-commands থাকে, আপডেটার rate-limit/not-found/fallback, ডায়াগনস্টিক, i18n parity, সংস্করণ 2.4.4/code 20; পুরনো স্যুটগুলো v2.4.4 চুক্তি অনুযায়ী হালনাগাদ — drive-bridge-241 19/19, drive-bridge-242 43/43)।
- **Smoke (headless Electron, scratch প্রোফাইল + DEMO ডাটা, 0 JS console error):** src মোড 46/46 + PACKAGED `app.asar` মোড 46/46 — মক Drive-এ কমান্ড ফাইল দিয়ে পূর্ণ চক্র চালানো হয়েছে (কমান্ড প্রসেস হয়, result ফাইল লেখা হয়, ব্যালেন্স আপডেট হয়; স্কোপ-নেই ধরা পড়ে + এক চাপে আবার লিংক, দৃশ্যমান skip, busy watchdog, ৯০ সেকেন্ড re-auth ক্যাপ, আপডেটার rate-limit + fallback — সব যাচাই করা)। আসল ব্যবহারকারীর `data.json` অপরিবর্তিত (SHA-256 `a2d2cc8a…e9325`, 10,372 বাইট)।
- **রিলিজ:** GitHub Release v2.4.4 — https://github.com/rifat877665-beep/campaign-management-software-by-digi-bhai/releases/tag/v2.4.4 — ৬টি ফাইল (Setup.exe, APK, Portable, Windows zip, source zip, INSTALL-BINARIES.md)। aapt2: versionCode 20, versionName 2.4.4, minSdk 29, targetSdk 34; apksigner OK, একই সার্টিফিকেট (SHA-1 `35e1d6e5…`)। রিলিজ থেকে নামানো APK + Setup.exe staging ফাইলের সঙ্গে byte-identical (SHA-256 মিলেছে)।

## v2.4.3 — মোট খরচে ডিউ লেখা যায় + আধুনিক ON/OFF সুইচ (6 Dec 2026)

**আগের সংস্করণ:** v2.4.2। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **সংস্করণ সর্বত্র:** 2.4.3 / Android versionCode 19।

> ⚠️ **ফোনে আপডেটের পর একবার আবার লগইন চাইবে** (শুধু ফোন): versionCode 18 → 19 হওয়ায় v2.4.2 থেকে আপডেট করলে প্রথমবার খুললে একবার আবার লগইন চাইবে — ডেটা কিছু মোছা হয় না, একই অ্যাকাউন্টে লগইন করলেই Firestore থেকে ডেটা আবার সিঙ্ক হয়। দ্বিতীয়বার আর চাইবে না। PC-তে এই নিয়ম নেই।

### কেন এই সংস্করণ

দুটো ছোট ঠিক-করা — ব্যবহারকারী নিজে 6 Dec 2026 রাতে জানিয়েছেন:

1. **মোট খরচের সীমা ভুল ছিল:** Campaigns & Transactions-এ "মোট খরচ" (Total spend) লিখতে গেলে প্রাপ্ত ডলারের বেশি লেখা যেত না — যেমন প্রাপ্ত $80.77, বাকি $64.12 থাকতে $82 লিখলে "0 থেকে প্রাপ্ত ডলারের মধ্যে হতে হবে" বলে ফিরিয়ে দিত। অথচ খরচ প্রাপ্তের চেয়ে বেশি হলে বাড়তি অংশ ডিউ (Due) হওয়ার কথা — আর দৈনিক "Spend" বোতামে (addUse) এমন কোনো সীমা ছিলই না, তাই দুই পথে দুই নিয়ম ছিল। সীমাটা ছিল Mumax-এর নিজের v2.4.1-এর স্কোপ-নির্দেশের ভুল — গণিত (core.js) আগে থেকেই ডিউ দেখাতে পারে: বাকি ঋণাত্মক হলে স্ট্যাটাস Due, কাস্টমার সারাংশে "Running with Due"/"Due" + ডিউ টাকা।
2. **ON/OFF বোতাম বোঝা যেত না:** Settings-এ Drive auto-backup আর bridge auto-refresh — দুটোই শুধু ছোট "ON"/"OFF" লেখা বোতাম ছিল — চালু না বন্ধ, এক নজরে বোঝা যেত না।

### ঠিক করা

- **মোট খরচ — উপরের সীমা তুলে দেওয়া (মূল কাজ):** `src/app.js`-এর `setTotalSpend` যাচাই এখন শুধু "সংখ্যা হতে হবে, ০ বা তার বেশি" — প্রাপ্ত ডলারের সীমা নেই। প্রাপ্তের চেয়ে বেশি লিখলে বাড়তি অংশ ডিউ হয়: লেনদেনের স্ট্যাটাস Due, বাকি ঋণাত্মক লাল রঙে, কাস্টমার সারাংশে "Running with Due"/"Due" + ডিউ টাকা, Dashboard-এ মোট ডিউ, WhatsApp-এ ডিউ টেমপ্লেট — সবই আগের মতোই কাজ করে (কোড থেকে যাচাই করা হয়েছে: প্রোগ্রেস বার 100%-এ আটকায়, used% 100%-এর বেশি লাল দেখায়, Fund-এর বাকি, Reports, CSV, bridge-এর state.json — কোথাও বাকি ≥ 0 ধরে নেওয়া হয়নি)। `src/core.js`-এর গণিত ছোঁয়া হয়নি। নেতিবাচক আর সংখ্যা-নয় ইনপুট আগের মতোই ফেরানো হয়। মডালের হিন্ট আর এরর বার্তা নতুন নিয়ম বলে (EN+BN)।
- **আধুনিক ON/OFF সুইচ:** দুই টগলই (Drive auto-backup, bridge auto-refresh) এখন ট্র্যাক + স্লাইডিং নবের সুইচ — চালু: সবুজ ট্র্যাক + নব ডানে + "চালু/ON" লেখা; বন্ধ: ধূসর ট্র্যাক + নব বামে + "বন্ধ/OFF" লেখা। নবের জায়গা, রং আর লেখা — যেকোনো একটাতেই অবস্থা বোঝা যায়। ট্যাপের জায়গা 44px, হালকা + গাঢ় দুই থিমেই চলে। হ্যান্ডলার আর সেটিংসের চাবি আগের মতোই — শুধু চেহারা বদলেছে; মার্জিনের চোখের বোতাম ছোঁয়া হয়নি। MCP-এর Enable/Disable বোতাম অন্য ধরনের (লেখাতেই অবস্থা বোঝা যায়), তাই সেটা আগের মতোই আছে।
- **সংস্করণ:** `package.json` 2.4.3; `mcp-server.js` SERVER_VERSION 2.4.3; `android/app/build.gradle` versionCode 18 → 19, versionName 2.4.3; `MainActivity.java` error.html `?v=2.4.3`; `src/index.html` verTxt 2.4.3; `src/drive-updater.js` APP_VERSION 2.4.3 + APP_VERSION_CODE 19; `src/app.js`-এর দুটো fallback `'2.4.3'`। নতুন স্ট্রিং ৪টি EN+BN (সুইচের চালু/বন্ধ ২টি + মোট খরচের হিন্ট/এরর ২টি)। `src/core.js`-এর গণিত ছোঁয়া হয়নি; লোগো ছোঁয়া হয়নি।

### যাচাই (Verification)

- **টেস্ট:** `npm test` — নতুন `test/total-spend-243.test.js` সহ সব স্যুট পাস (বিস্তারিত নিচে দেখুন — রিলিজের আগে যাচাই করা হবে)।
- **Smoke (headless Electron, scratch প্রোফাইল + DEMO ডাটা, 0 JS console error):** ব্যবহারকারীর উদাহরণ দিয়েই — প্রাপ্ত $80.77-এ মোট খরচ $82 লিখলে used $82, বাকি −$1.23, স্ট্যাটাস Due, ডিউ $1.23 দেখায়; নেতিবাচক আর সংখ্যা-নয় ইনপুট ফেরানো হয়; সুইচের ON/OFF ফোন + PC প্রস্থে স্ক্রিনশটে এক নজরে আলাদা; টগলে সেটিংস সংরক্ষণ + অডিট হয়। আসল ব্যবহারকারীর `data.json` অপরিবর্তিত (SHA-256 `a2d2cc8a…e9325`, 10,372 বাইট)।

## v2.4.2 — Drive এরর এখন আসল কারণ দেখায়: 403/400/401 আর লুকানো নয় (6 Dec 2026)

**আগের সংস্করণ:** v2.4.1। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **সংস্করণ সর্বত্র:** 2.4.2 / Android versionCode 18।

> ⚠️ **ফোনে আপডেটের পর একবার আবার লগইন চাইবে** (শুধু ফোন): versionCode 17 → 18 হওয়ায় v2.4.1 থেকে আপডেট করলে প্রথমবার খুললে একবার আবার লগইন চাইবে — ডেটা কিছু মোছা হয় না, একই অ্যাকাউন্টে লগইন করলেই Firestore থেকে ডেটা আবার সিঙ্ক হয়। দ্বিতীয়বার আর চাইবে না। PC-তে এই নিয়ম নেই।

### কেন এই সংস্করণ

v2.4.1 ফোনে (6 Dec 2026 ~05:11–05:13, ব্যবহারকারীর স্ক্রিনশট) প্রতিটি Drive কাজে শুধু জেনেরিক `drive-error` দেখাত — \"Drive backup failed: drive-error\", \"Bridge error (drive-error)\" — আসল কারণটা কোডের ভেতরেই ফেলে দেওয়া হতো (`src/drive-updater.js`-এর `driveError`/`authed()` HTTP status আর Google-এর এরর বডি পড়তই না)। তাই আসল ফোনে কী ভুল — টোকেনের Drive স্কোপ নেই (`insufficientPermissions`), নাকি প্রজেক্টে Drive API-ই চালু নেই (`accessNotConfigured`) — তা জানার কোনো উপায় ছিল না। এই সংস্করণের মূল কাজ সেই কারণটা দৃশ্যমান করা; নতুন কোনো ফিচার নয়।

### ঠিক করা

- **এররের আসল কারণ দেখানো (F1 — মূল কাজ):** প্রতিটি Drive এরর এখন `Drive API <status>: <google code>: <google message>` আকারে দেখায় — যেমন `Drive API 403: insufficientPermissions: Insufficient Permission: Request had insufficient authentication scopes.` বা `Drive API 403: accessNotConfigured: Access Not Configured. Drive API has not been used in project … before or it is disabled.`। টোস্ট, Settings → Drive-এর স্ট্যাটাস লাইন আর Activity log — তিন জায়গাতেই একই লেখা; কোথাও আর খালি `drive-error` নেই (নেটওয়ার্ক ভাঙলে `Failed to fetch`, আটকে গেলে `drive-timeout` — আসল বার্তাটাই)। সব Drive catch এখন একটাই `driveErrorText(e)` helper ব্যবহার করে।
- **Drive অনুমতি যাচাই (F6 — নতুন ডায়াগনস্টিক):** Settings → Drive-এ \"🔍 Check Drive permission\" বোতাম — টোকেনে কোন Drive স্কোপ আছে তা Google tokeninfo থেকে দেখায় (\"Drive permission OK — scopes: drive.appdata, drive.file\" বা \"missing scopes: drive.appdata, drive.file — Google দিয়ে আবার সাইন-ইন করে Drive অনুমতি দিন\")। `insufficientPermissions` আর `accessNotConfigured` — এই দুই সন্দেহের ফারাক এখানেই ধরা পড়ে। tokeninfo কলে Bearer হেডারও পাঠানো হয় (কঠোর মক/প্রক্সিতে হেডার ছাড়া 401 হতো)।
- **আংশিক স্বয়ংক্রিয় ঠিক-করা (F2 — শুধু নিরাপদ দুটি পথ):** 5xx/429-এ একবার backoff retry (শুধু GET/DELETE — POST/PATCH-এ কখনো নয়, ডুপ্লিকেট ফোল্ডার/ফাইলের ঝুঁকি বলে); `insufficientPermissions`-এ একবার re-consent (আবার Google অনুমতি) চেষ্টা — শুধু হাতে চাপা কাজে, স্বয়ংক্রিয় চক্রে পপ-আপ/consent কখনো নয়। এর বাইরে আর কোনো শাখা অনুমান করে বানানো হয়নি — পরের শাখা একটিমাত্র আসল ট্যাপের টোস্ট দেখে ঠিক হবে।
- **টোকেনের পথের ফাঁক (F3):** 401 (টোকেনের মেয়াদ শেষ) হলে প্রথমে একবার নীরব `plugin.refresh()` চেষ্টা হয়; ফোনে redirect-লগইনে আটকে গেলে (নেটিভ সাইন-ইন ব্যর্থ) এখন ওয়েব পথে ফিরে যাওয়া হয় — আগের মতো dead-end নয়। `markGoogleLogin` ফ্ল্যাগের ভুল মন্তব্য ঠিক করা হয়েছে — \"Google লিংক আছে\" আর \"Drive টোকেন আছে\" এখন আলাদা দুটি ফ্ল্যাগ (`cmsdb_drive_token`)।
- **Auto-refresh OFF দেখানো (F4 — নীরব রিসেট নয়):** সংরক্ষিত OFF এখন আর চুপচাপ ON করা হয় না — OFF থাকলে Settings-এ তার পরিণতি + কখন বন্ধ করা হয়েছিল + \"সংযোগ এখনো একবারও সফল হয়নি\" (যদি তাই হয়) দেখায়, আর এক চাপে চালু করার বোতাম থাকে।
- **ডিভাইসের পথ (F5):** ডিভাইসের রেকর্ড এখন `users/{uid}/devices/{deviceId}`-এ (আগের `users/{uid}/meta/devices/{deviceId}` পথটি গঠনগতভাবেই অসম্ভব ছিল — সেখানে কখনো কিছু লেখা হয়নি, তাই মাইগ্রেশন লাগে না)। ডিভাইস রেজিস্ট্রেশন ব্যর্থ হলে এখন Activity log-এ অডিট হয় — আগে চুপচাপ গিলে ফেলা হতো।
- **সংস্করণ:** `package.json` 2.4.2; `mcp-server.js` SERVER_VERSION 2.4.2; `android/app/build.gradle` versionCode 17 → 18, versionName 2.4.2; `MainActivity.java` error.html `?v=2.4.2`; `src/index.html` verTxt 2.4.2; `src/drive-updater.js` APP_VERSION 2.4.2 + APP_VERSION_CODE 18; `src/app.js`-এর দুটো fallback `'2.4.2'`। নতুন স্ট্রিং ১২টি EN+BN (Drive অনুমতি যাচাই ৬টি + auto-refresh OFF ৪টি + অডিট ২টি)। `src/core.js`-এর গণিত ছোঁয়া হয়নি; লোগো ছোঁয়া হয়নি। টাইমআউট আগের মতোই (৬০s মেটা / ১৮০s মিডিয়া) + নেটওয়ার্কে একবার retry।

### যাচাই (Verification)

- **টেস্ট:** `npm test` — ১৭টি স্যুটই পাস (নতুন `test/drive-bridge-242.test.js` **৪৩/৪৩**: 403 `insufficientPermissions` বনাম `accessNotConfigured` আলাদা করা যায়, 400, 401, 500-এ একবার retry, no-id, `driveErrorText` সর্বত্র, redirect ফলব্যাক, নীরব refresh, re-consent, auto-refresh OFF-এর দৃশ্যমানতা, ডিভাইসের নতুন পথ, tokeninfo স্কোপ — দুই স্কোপ থাকা/না-থাকা/400)।
- **Smoke (headless Electron, scratch প্রোফাইল + DEMO ডাটা, 0 JS console error):** `~/workspace/.build-tools/scratch/v242-verify/smoke242.js` — **৬৫/৬৫ চেক পাস** — মক Drive-এ 403 `insufficientPermissions` টোস্টে `Drive API 403: insufficientPermissions: …`, 403 `accessNotConfigured` আলাদা টোস্ট + স্ট্যাটাস লাইনে, 400 `Drive API 400: invalid:`, 401-এ একবার re-auth করে ব্যাকআপ সফল, 403-এ একবার re-consent করে ব্যাকআপ সফল, নেটওয়ার্ক ভাঙলে `Failed to fetch` (খালি `drive-error` নয়), tokeninfo-তে দুই স্কোপ OK / স্কোপ না-থাকলে missing দেখায়, auto-refresh OFF লাইন + শেষ-বন্ধের সময় + এক চাপে চালু, প্রথম চক্র ~৬০ সেকেন্ডে (আলাদা প্রোব: ৬০,২৫০ms-এ done), v2.4.1-এর সব চেকও পাস। আসল ব্যবহারকারীর `data.json` অপরিবর্তিত (SHA-256 `a2d2cc8a…e9325`, 10,372 বাইট)।
- **APK যাচাই:** `aapt2 dump badging` — package `com.digibhai.campaignmanager`, versionCode 18, versionName 2.4.2, targetSdk 34, **minSdk 29**, label `CM Software`; সাইনিং সার্টিফিকেট SHA-1 `35e1d6e5…` / SHA-256 `a007c3e0…` (v2.4.1-এর কি-ই — উপরে সরাসরি ইনস্টল হবে)। প্যাকেজ করা `src/app.js`-এর SHA-256 রিপোর সোর্সের সঙ্গে মিলেছে; `classes5.dex` (GoogleAuth প্লাগইন) v2.4.1-এর সঙ্গে byte-identical; `classes4.dex` নতুন করে বানানো (MainActivity `?v=2.4.2`)। Setup.exe যাচাই: PE32 Nullsoft Installer।
- **লাইভ যাচাই হয়নি (আসল ফোনে/PC-তে করতে হবে):** আসল ফোনে \"Mumax-কে দেখাও\" একবার চাপলে যে টোস্ট আসে সেটাই আসল এরর — সেটা না দেখা পর্যন্ত `insufficientPermissions` বনাম `accessNotConfigured` চূড়ান্তভাবে বলা যাবে না। আর Cloud Console-এ প্রজেক্ট `digi-bhai-campaign`-এ Drive API চালু আছে কি না — সেটা মালিকের দিকের আলাদা যাচাই।

### ব্যবহারকারীকে যা জানাতে হবে (ইনস্টলের পর)

- ফোনে আপডেট করলে প্রথমবার একবার আবার লগইন চাইবে (উপরে দেখুন) — ডেটা কিছু মোছা হয় না।
- **ফোনে \"Mumax-কে দেখাও\" একবার চাপুন — এবার যে বার্তাটা আসবে সেটাই আসল কারণ** (যেমন `Drive API 403: insufficientPermissions: …` বা `Drive API 403: accessNotConfigured: …`)। সেই পুরো বার্তাটা জানাবেন — এরপরের ঠিক-করা সেটা দেখেই হবে।
- Settings → Drive-এ নতুন \"🔍 Check Drive permission\" বোতামও চাপতে পারেন — টোকেনে Drive স্কোপ আছে কি না সেটা দেখাবে।

## v2.4.1 — Drive সংযোগ ঠিক করা: ফোনের ট্যাপ, টোকেন ফেরানো, প্রথম লেখা তাড়াতাড়ি (6 Dec 2026)

**আগের সংস্করণ:** v2.4.0। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **সংস্করণ সর্বত্র:** 2.4.1 / Android versionCode 17।

> ⚠️ **ফোনে আপডেটের পর একবার আবার লগইন চাইবে** (শুধু ফোন): versionCode 16 → 17 হওয়ায় v2.4.0 থেকে আপডেট করলে প্রথমবার খুললে একবার আবার লগইন চাইবে — ডেটা কিছু মোছা হয় না, একই অ্যাকাউন্টে লগইন করলেই Firestore থেকে ডেটা আবার সিঙ্ক হয়। দ্বিতীয়বার আর চাইবে না। PC-তে এই নিয়ম নেই।

### কেন এই সংস্করণ

v2.4.0 ইনস্টলের পর 6 Dec 2026 ~03:33-এ ফোনে ও PC-তে "Mumax-কে দেখাও" চাপলে দুই জায়গাতেই এরর আসে, আর Drive-এ "CM Software" ফোল্ডারটাই তৈরি হয়নি। কোড পড়ে + মক Drive দিয়ে প্রমাণিত কারণগুলো:

- **ফোনে:** বোতামটি শুরুতেই "শুধু PC-তে চলে" বলে থেমে যেত — স্ক্রিনশট না থাকলেও `state.json` লেখা যেত, কিন্তু কোড সেই পথে যেতই না।
- **PC-তে:** Google লগইনের OAuth টোকেন শুধু মেমরিতে থাকে — অ্যাপ রিস্টার্ট হলে বা সেশন restore হলে টোকেন থাকে না, অথচ অ্যাপ তখনো "লগইন করা" দেখায়। আর PC-তে টোকেন ফেরানোর কোনো ইন-অ্যাপ পথই ছিল না (লগআউট করে আবার Google লগইন ছাড়া)।
- **দুটোতেই:** `state.json` লেখা হতো স্ক্রিনশটের পরে (বড় PNG আটকালে ছোট ফাইলটাও যেত না), Drive কলে কোনো টাইমআউট ছিল না (ধীর লাইনে "দেখানো হচ্ছে…" চিরকাল ঝুলে থাকত), আর স্বয়ংক্রিয় প্রথম লেখার জন্য পুরো ২ ঘণ্টা অপেক্ষা করতে হতো।

### ঠিক করা

- **ফোনের ট্যাপ এখন কাজ করে (F2):** ফোনে "Mumax-কে দেখাও" চাপলে শুধু `state.json` লেখা হয় — স্ক্রিনশট ছাড়া, কোনো এরর নয়। PC-তে আগের মতো `state.json` + `screen.png` দুটোই যায়। বোতামের নিচের বিবরণ এখন প্ল্যাটফর্ম অনুযায়ী সত্যি কথা বলে (ফোনে: স্ক্রিনশট যায় না; PC-তে: দুটোই যায়)। পুরনো "নিয়ন্ত্রণ শুধু PC-র লোকাল MCP-র হাতে" লেখাটাও ঠিক করা হয়েছে — Drive সংযোগ এখন একটি নিয়ন্ত্রণের পথও বটে (নিরাপদ কমান্ড PC-ফোন দুই জায়গাতেই চলে)।
- **টোকেন ফেরানো (F1):** টোকেন না থাকলে "Mumax-কে দেখাও" / "এখনই কমান্ড দেখুন" / state তাজা করা — যেকোনো চাপেই আবার Google সাইন-ইন চেষ্টা হয়। PC-তে তাজা Google পপ-আপ দিয়ে (সাইন-ইন করা থাকলে একই অ্যাকাউন্টে লিঙ্ক করে — uid বদলায় না), ফোনে আগের নেটিভ অনুমতির পথেই। এক চাপেই ঠিক কাজটা হয় — টোকেন পেলে লেখা চলতে থাকে। ব্যর্থ হলে আসল কোড+বার্তা দেখানো হয় (যেমন `[auth/popup-closed-by-user]`), জেনেরিক "কিছু একটা ভুল হয়েছে" নয়। স্বয়ংক্রিয় চক্রে কখনো পপ-আপ খোলা হয় না। টোকেন আগের মতোই শুধু মেমরিতে থাকে — ডিস্কে/localStorage-এ লেখা হয় না।
- **state.json আগে, স্ক্রিনশট পরে (F3):** `showMumax` এখন ছোট `state.json` আগে লেখে, তারপর `screen.png`। স্ক্রিনশট আপলোড ব্যর্থ হলেও `state.json`-এর লেখা থাকে, আর টোস্টে সৎভাবে জানানো হয় ("স্ক্রিনশট আপলোড হয়নি, তবে state.json পাঠানো হয়েছে")। ব্যর্থ আপলোডের পেছনে খালি ফাইলও আর পড়ে থাকে না (নতুন বানানো খালি ফাইলটি মুছে দেওয়া হয়)।
- **টাইমআউট (F4):** প্রতিটি Drive কলে টাইমআউট আছে — মেটাডাটা/তালিকা ৬০ সেকেন্ড, মিডিয়া আপলোড ১৮০ সেকেন্ড — নেটওয়ার্ক ব্যর্থতায় একবার retry। আটকে গেলে এখন `drive-timeout` এরর আসে, "দেখানো হচ্ছে…" চিরকাল ঝুলে থাকে না।
- **সত্যি অবস্থা দেখানো (F5):** Google লগইন ছিল কিন্তু টোকেন নেই — এখন স্ট্যাটাস লাইনে "লিংক হয়নি" নয়, "Drive-এর অনুমতির মেয়াদ শেষ হয়ে গেছে — আবার Google দিয়ে সাইন-ইন করুন" দেখায়, শেষ এররের কোড+সময়সহ। "Mumax-কে দেখাও" ও "এখনই কমান্ড দেখুন" বোতাম টোকেন না থাকলেও চাপা যায় — চাপ দিলেই F1 re-auth চলে। 401 এলে bridge-এর নিজের বার্তা ("তারপর আবার চেষ্টা করুন" — ব্যাকআপের কথা নয়)।
- **প্রথম লেখা তাড়াতাড়ি (F6):** বুট/লগইনের ~৬০ সেকেন্ড পর (টোকেন থাকলে) প্রথম bridge চক্র চলে — ২ ঘণ্টার প্রথম টিকের অপেক্ষায় নয়; F1 দিয়ে টোকেন পাওয়ার পরপরই একবার চক্র চলে। টোকেন না থাকলে চক্রটি "not-linked" হয়ে স্ট্যাটাস লাইনে দেখায় — আর চুপচাপ নয়।
- **সংস্করণ:** `package.json` 2.4.1; `mcp-server.js` SERVER_VERSION 2.4.1; `android/app/build.gradle` versionCode 16 → 17, versionName 2.4.1; `MainActivity.java` error.html `?v=2.4.1`; `src/index.html` verTxt 2.4.1; `src/drive-updater.js` APP_VERSION 2.4.1 + APP_VERSION_CODE 17; `src/app.js`-এর দুটো fallback `'2.4.1'`। নতুন স্ট্রিং ৬টি EN+BN (`bridge.descPhone`, `bridge.donePhone`, `bridge.screenNote`, `bridge.reauthFailed`, `bridge.tokenExpired` + `bridge.desc` ঠিক করা) — i18n এখন ৬৬০টি কি। `src/core.js`-এর গণিত ছোঁয়া হয়নি; লোগো ছোঁয়া হয়নি। দ্বিমুখী কমান্ডের নিয়ম আগের মতোই (allow-list, executed-id, অডিট, ফান্ড/baseRate/মোছা কখনো নয়)।

### যাচাই (Verification)

- **টেস্ট:** `npm test` — ১৬টি স্যুটই পাস (নতুন `test/drive-bridge-241.test.js` ১৯/১৯: PC পপ-আপ re-auth — লিঙ্ক/সাইন-ইন/account-exists পথ, নেটিভ delegation, আসল এরর কোড; state.json আগে + স্ক্রিনশট best-effort + খালি ফাইলের cleanup; state-only ট্যাপ; সব Drive কলে AbortSignal + আটকে থাকা fetch-এ দ্রুত `drive-timeout` + নেটওয়ার্কে একবার retry + HTTP-তে retry নয়; bridge স্ট্যাটাস/প্রথম-চক্রের স্ট্যাটিক যাচাই; সংস্করণ 2.4.1/code 17)।
- **Smoke (headless Electron, scratch প্রোফাইল + DEMO ডাটা, 0 JS console error):** `~/workspace/.build-tools/scratch/v241-verify/smoke241.js` — **৪৯/৪৯ চেক পাস** — মক Drive-এ PC ট্যাপে state.json আগে + screen.png পরে (দুটোই লেখা), স্ক্রিন আপলোড ব্যর্থ হলেও state.json লেখা + সৎ নোট, ফোনের ট্যাপে (forced phone পথ) শুধু state.json — স্ক্রিনশটের চেষ্টাই নেই, টোকেন না থাকলে এক চাপে re-auth + লেখা, re-auth ব্যর্থ হলে আসল `[auth/popup-closed-by-user]` কোড টোস্ট + স্ট্যাটাস লাইনে, স্বয়ংক্রিয় চক্রে re-auth না-ডাকা + not-linked দৃশ্যমান, F1-এর পর ~৫ সেকেন্ডে প্রথম চক্র, কমান্ড round-trip (খরচ যোগ + বাতিল + ডুপ্লিকেট + baseRate/fund বাতিল), auto-refresh ON/OFF, আটকে থাকা fetch-এ ২০২ms-এ `drive-timeout`, relogin ম্যাট্রিক্স code 17-এ, আগের v2.4.0 চেকগুলোও পাস। আসল ব্যবহারকারীর `data.json` অপরিবর্তিত (SHA-256 `a2d2cc8a…e9325`, 10,372 বাইট)।
- **APK যাচাই:** `aapt2 dump badging` — package `com.digibhai.campaignmanager`, versionCode 17, versionName 2.4.1, targetSdk 34, **minSdk 29**, label `CM Software`; সাইনিং সার্টিফিকেট SHA-1 `35e1d6e5…` / SHA-256 `a007c3e0…` (v2.4.0-এর কি-ই — উপরে সরাসরি ইনস্টল হবে)। প্যাকেজ করা `src/app.js`-এর SHA-256 রিপোর সোর্সের সঙ্গে মিলেছে; `classes5.dex` (GoogleAuth প্লাগইন) v2.4.0-এর সঙ্গে byte-identical; `classes4.dex` নতুন করে বানানো (MainActivity `?v=2.4.1`)। Setup.exe যাচাই: PE32 Nullsoft Installer।
- **লাইভ যাচাই হয়নি (আসল ফোনে/PC-তে করতে হবে):** আসল Google লগইন দিয়ে Drive-এ সত্যিকারের round-trip — ফোনে "Mumax-কে দেখাও" চাপলে `state.json` লেখা হয় কি না; PC-তে সেশন restore-এর পর (অ্যাপ বন্ধ করে আবার খুলে) চাপ দিলে Google পপ-আপ এসে টোকেন ফিরিয়ে দেয় কি না; ফোনে আপডেটের পর একবার আবার লগইন চাওয়া হয় কি না (code 17-এর মার্কার); ধীর লাইনে টাইমআউটের আচরণ।

### ব্যবহারকারীকে যা জানাতে হবে (ইনস্টলের পর)

- ফোনে আপডেট করলে প্রথমবার একবার আবার লগইন চাইবে (উপরে দেখুন) — ডেটা কিছু মোছা হয় না।
- **ফোনে "Mumax-কে দেখাও" এখন কাজ করবে** — চাপলে `state.json` যাবে (স্ক্রিনশট ফোন থেকে যায় না, সেটাই স্বাভাবিক)। না গেলে যে বার্তাটা দেখায় সেটা জানাবেন।
- **PC-তে অ্যাপ বন্ধ করে আবার খুলে** "Mumax-কে দেখাও" চাপুন — Google পপ-আপ এলে অনুমতি দিন; তখন `state.json` + `screen.png` দুটোই যাবে। পপ-আপ না এলে বা এরর এলে `[…]`-এর ভেতরের কোডটি জানাবেন।
- Drive সংযোগ চালু করতে: Google দিয়ে লগইন করা থাকলেই হবে — অ্যাপ খোলা থাকলে বুটের ~১ মিনিট পরেই প্রথমবার `state.json` তাজা হয়, তারপর প্রতি সিঙ্ক-চক্রে।

## v2.4.0 — দ্বিমুখী Drive সংযোগ: Mumax কমান্ড পাঠাতে পারে, অ্যাপ চালায় (6 Dec 2026)

**আগের সংস্করণ:** v2.3.4। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **সংস্করণ সর্বত্র:** 2.4.0 / Android versionCode 16।

> ⚠️ **ফোনে আপডেটের পর একবার আবার লগইন চাইবে** (শুধু ফোন): versionCode 15 → 16 হওয়ায় v2.3.4 থেকে আপডেট করলে প্রথমবার খুললে একবার আবার লগইন চাইবে — ডেটা কিছু মোছা হয় না, একই অ্যাকাউন্টে লগইন করলেই Firestore থেকে ডেটা আবার সিঙ্ক হয়। দ্বিতীয়বার আর চাইবে না। PC-তে এই নিয়ম নেই।

### নতুন কী

- **দ্বিমুখী Drive সংযোগ (MCP-এর বিকল্প):** PC-র Muse MCP দিয়ে অ্যাপের সঙ্গে যুক্ত হতে পারে না — তাই Drive দিয়েই দুইদিকের সংযোগ বানানো হয়েছে। Mumax Drive-এর দৃশ্যমান "CM Software" ফোল্ডারে `cmd-<id>.json` ফাইল লেখে; অ্যাপ (খোলা থাকলে, Google লিংক থাকলে) সিঙ্ক-চক্রে (ডিফল্ট ২ ঘণ্টা — আলাদা টাইমার নয়) সেটা পড়ে চালায়, `cmd-<id>.result.json` ফাইলে ফল লেখে, তারপর কমান্ড ফাইলটি মুছে ফেলে। ফাইলের নামের id আর body-র id না মিললে কমান্ড চলবে না। বিস্তারিত চুক্তি: `DRIVE-BRIDGE.md`।
- **শুধু নিরাপদ কমান্ড — MCP-র allow-list-এর হুবহু একই:** `add_daily_spend` (Page নামে, Running লেনদেনে; MCP-র সঙ্গে একই dedup পরিচয় `{date, source:'mcp'}` — একই তারিখ+অঙ্ক দুইবার লিখলে দ্বিতীয়বার কিছুই যোগ হয় না, অঙ্ক বদলালে শুধু পার্থক্যটুকু যোগ হয়), `add_customer`, `update_setting` (শুধু language/theme/lowBalanceUsd/lowFundUsd/marginPct/ownerName/WhatsApp templates), `get_state` (state.json তাজা করা)। **ফান্ড, ডলার রেট (baseRate), মুছে ফেলা — কোনো কমান্ডে নেই।** ভুল কমান্ড আংশিক চলে না — ফল ফাইলে error কোড লেখা হয়।
- **একই id কখনো দুইবার চলে না:** চলা কমান্ডের id `db.settings.bridgeExecutedIds`-এ থাকে (সর্বশেষ ২০০টি, রিস্টার্টেও থাকে, PC-ফোনে সিঙ্ক হয়)। ফাইল আবার এলে ডুপ্লিকেট-বাদ হয়।
- **state.json auto-refresh:** এখন সিঙ্ক-চক্রে `state.json` নিজে থেকেও তাজা হয় (ডিফল্ট ON — Settings → Drive-এ বন্ধ করা যায়), যাতে Mumax তাজা ব্যালেন্স দেখতে পায়। `screen.png` আগের মতোই শুধু "Mumax-কে দেখাও" চাপলে যায়।
- **Settings → Drive-এ নতুন অংশ:** সংযোগের অবস্থা, state.json শেষ তাজা হওয়ার সময়, শেষ কমান্ড (id + kind + সময়) বা "এখনো কোনো কমান্ড আসেনি", auto-refresh টগল, "এখনই কমান্ড দেখুন" বোতাম। প্রতিটি কমান্ড Activity log-এ অডিট হয়।
- **MCP-ও একই পথে:** `mcp-server.js`-এর `add_daily_spend` / `add_customer` / `update_setting` এখন `src/bridge-commands.js`-এর ভাগ করা helper দিয়ে চলে (নিজের customer-resolver সহ) — দুই পথের গণিত আর allow-list কখনো আলাদা হতে পারে না। MCP টুলের সংখ্যা আগের মতোই ৮টি, বার্তা আর ফলাফলের আকারও আগের মতোই।
- **সংস্করণ:** `package.json` 2.4.0; `mcp-server.js` SERVER_VERSION 2.4.0; `android/app/build.gradle` versionCode 15 → 16, versionName 2.4.0; `MainActivity.java` error.html `?v=2.4.0`; `src/index.html` verTxt 2.4.0; `src/drive-updater.js` APP_VERSION 2.4.0 + APP_VERSION_CODE 16; `src/app.js`-এর দুটো fallback `'2.4.0'`। নতুন স্ট্রিং EN+BN — i18n এখন ৬৫৫টি কি (bridge ১৯টি + PC পপ-আপ এরর ১টি + গেট ৪টি + মোট-খরচ ৮টি, পুরনো ব্যালান্সের ৭টি কি তুলে দেওয়া হয়েছে)। `src/core.js`-এর গণিত ছোঁয়া হয়নি; লোগো ছোঁয়া হয়নি।
- **PC Google লগইন ঠিক করা (v2.3.4-এ PC-তে চলত না):** আসল কারণ দুটো পাওয়া গেছে — (১) CSP-তে `apis.google.com` ছিল না বলে Firebase SDK-র gapi স্ক্রিপ্ট লোড হতো না, পপ-আপ খোলার আগেই `auth/internal-error` আসত; (২) অ্যাপ `file://` থেকে চলত বলে Firebase-এর authorized-domains যাচাইয়ে `auth/unauthorized-domain` আসত। এখন PC-তে অ্যাপ `http://localhost:<port>/`-এ পরিবেশন হয় (`main.js`-এ loopback সার্ভার; চালু না হলে আগের loadFile ফলব্যাক), আর CSP-তে `apis.google.com` (script-src) ও `*.firebaseapp.com` (frame-src) যোগ হয়েছে — `localhost` Firebase-এর ডিফল্ট authorized domain-এ আছে। ম্যাপ করা হয়নি এমন পপ-আপ এরর আর জেনেরিক টোস্টের আড়ালে হারায় না — আসল কোড `[auth/...]`-সহ দেখায়; `auth/operation-not-supported-in-this-environment`-এর নিজের বার্তাও আছে।
- **রেজিস্ট্রেশন গেট ঠিক করা:** পাসওয়ার্ড আবার লেখার (confirm) ঘর যোগ হয়েছে — Register-এ দুটো না মিললে Firebase-এ যাওয়ার আগেই থামে। গেটে লেখা থাকে Register করলে উপরের ইমেইল+পাসওয়ার্ড দিয়ে অ্যাকাউন্ট তৈরি হবে, নাম/ফোন পরে Settings-এ বসবে (নাম/ফোনের ঘর রেজিস্ট্রেশনে যোগ করা হয়নি — Firebase-এ শুধু ইমেইল+পাসওয়ার্ড লাগে)। এই ইমেইলে আগেই রেজিস্টার করা থাকলে এখন বলে পাসওয়ার্ড দিয়ে লগইন করতে, ইমেইল ভরা থাকে, পাসওয়ার্ড ঘরে ফোকাস যায়।
- **লেনদেন ট্যাবে নোট কলাম তুলে দেওয়া:** নোটের লেখা আর 📝 বাটন দুটোই থাকায় নোট দুইবার দেখাত — এখন মূল টেবিলে নোট কলাম নেই, নোট শুধু 📝 বাটনে এক ট্যাপে। কাস্টমারের লেনদেনের তালিকাতেও নোটের লেখার জায়গায় 📝 বাটন বসেছে (🧾 রসিদ বাটন আগের মতোই আছে)। ফান্ড টেবিলের নোট কলাম আগের মতোই আছে (সেখানে বাটনের বিকল্প নেই)।
- **"ব্যালান্স" বোতাম এখন "মোট খরচ":** আগে মডাল বাকি ব্যালান্স চাইত (বিভ্রান্তিকর ছিল) — এখন মোট কত খরচ হয়েছে তা সরাসরি লেখা যায় (বর্তমান মান ভরা থাকে), যাচাই 0 ≤ খরচ ≤ প্রাপ্ত ডলার। যেমন: $৫০ পেয়েছেন, $৩০ খরচ হয়েছে — ৩৫ লিখে সংরক্ষণ করলে মোট খরচ $৩৫ হয়, বাকি $১৫, ফান্ড থেকে $৩৫ কাটে। পদ্ধতি আগের মতোই (tx.used-এ সরাসরি বসানো + commit + audit); `core.js`-এর গণিত ছোঁয়া হয়নি।

### যাচাই (Verification)

- **টেস্ট:** `npm test` — ১৫টি স্যুটই পাস (নতুন `test/bridge-commands.test.js`: কমান্ড যাচাই — ভালো/বিকৃত/অচেনা kind/id ছাড়া/ভুল arg, allow-list বাতিল — baseRate/fund/muছে ফেলা/অচেনা key, executed-id স্মৃতি — cap ২০০ + রিস্টার্টে টিকে থাকা, auto-refresh ডিফল্ট ON, খরচের dedup — একই তারিখ+অঙ্ক → duplicate:true, অঙ্ক বদলালে শুধু delta, overspend, Page খোঁজা, MCP+bridge একই spend পরিচয়, মক Drive সার্ভারে list/download/result/delete round-trip; `test/firebase-auth.test.js`-এ `auth/operation-not-supported-in-this-environment` ম্যাপিং যাচাই)। MCP স্যুট আগের মতোই পাস (লাইভ stdio + managed mode)।
- **Smoke (headless Electron, scratch প্রোফাইল + DEMO ডাটা, 0 JS console error):** `~/workspace/.build-tools/scratch/v240-verify/smoke240.js` — **৫৪/৫৪ চেক পাস** — মক Drive সার্ভারের দিকে stub করা fetch + মেমরিতে টোকেন দিয়ে পুরো round-trip: কমান্ড ফাইল পড়া → খরচ যোগ (dedup-সহ) → ফল ফাইল → কমান্ড ফাইল মোছা; বাতিল কমান্ডে error কোডসহ ফল; ডুপ্লিকেট id দ্বিতীয়বার চলে না; auto-refresh ON-এ state.json তাজা হয়, OFF-এ হয় না; Settings-এ bridge লাইনগুলো (অবস্থা/শেষ তাজা/শেষ কমান্ড/টগল) EN+BN-এ দেখায়; আগের v2.3.4 চেকগুলোও পাস (সংস্করণ 2.4.0 / code 16, নেটিভ এরর দেখানো, relogin ম্যাট্রিক্স code 16-এ, আসল Web Client ID, updater 403 সাধারণ হিন্ট, 220px স্ক্রল বাক্স)। নতুন fold-in চেকগুলোও পাস: আসল PC Google পপ-আপ Firebase handler খোলে, কোনো এরর আসে না; ম্যাপ না-করা এররে আসল `[কোড]` দেখায়; গেটে confirm-পাসওয়ার্ড + ভুল মিললে থামা + আগেই-রেজিস্টার করা ইমেইলে লগইনের নির্দেশনা (ইমেইল ভরা থাকে, পাসওয়ার্ড ঘরে ফোকাস); লেনদেন টেবিলে নোট কলাম নেই, নোট শুধু 📝-এ; মোট-খরচ মডাল $৫০/$৩০-এর উদাহরণে ৩৫ লিখলে used ৩৫, বাকি ১৫, ফান্ড থেকে $৩৫ কাটে; $৫১ ও −$১ বাতিল হয়। আসল ব্যবহারকারীর `data.json` অপরিবর্তিত (SHA-256 `a2d2cc8a…e9325`, 10,372 বাইট)।
- **লাইভ যাচাই হয়নি (আসল ফোনে/PC-তে করতে হবে):** আসল Google লগইন দিয়ে Drive-এ সত্যিকারের round-trip — Mumax `cmd-….json` লিখলে অ্যাপ সেটা চালিয়ে `cmd-….result.json` ফেরত দেয় কি না; ফোনে আপডেটের পর একবার আবার লগইন চাওয়া হয় কি না (code 16-এর মার্কার); **PC-তে Google দিয়ে সত্যিকারের লগইন শেষ করা** — headless-এ পপ-আপ খোলে ও কোনো এরর আসে না, কিন্তু এই VM-এ handler পাতাটি Google-এর সাইন-ইন পাতায় যায় না (কোনো এরর ছাড়াই থেমে থাকে — মূল উইন্ডো থেকে একই ঠিকানায় fetch/XHR 200 আসে, curl-ও 200 দেয়, তাই সম্ভবত VM-এর প্রক্সি/পপ-আপ নেটওয়ার্কের বিশেষত্ব; আসল PC-তে যাচাই করতে হবে)। APK/EXE বানানো হয়নি — আলাদা বিল্ড এজেন্ট করবে।

### ব্যবহারকারীকে যা জানাতে হবে (ইনস্টলের পর)

- ফোনে আপডেট করলে প্রথমবার একবার আবার লগইন চাইবে (উপরে দেখুন) — ডেটা কিছু মোছা হয় না।
- PC-তে Google লগইন আবার চেষ্টা করুন — v2.3.4-এ PC-তে "Something went wrong" আসত, এই ভার্সনে ঠিক করা হয়েছে। না চললে যে কোডটা `[…]`-এর ভেতরে দেখায় সেটা জানাবেন।
- Drive সংযোগ চালু করতে: Google দিয়ে লগইন করা থাকলেই হবে — অ্যাপ খোলা থাকলে প্রতি সিঙ্ক-চক্রে (ডিফল্ট ২ ঘণ্টা) কমান্ড দেখবে; এখনই দেখতে Settings → Drive → **"এখনই কমান্ড দেখুন"** চাপুন। Settings → Drive-এই দেখা যাবে শেষ কমান্ডটি চলেছে কি না।

---

## v2.3.4 — নেটিভ Google সাইন-ইন ঠিক করা: আসল এরর কোড দেখানো + Drive টোকেন আলাদা করে চাওয়া (6 Dec 2026)

**আগের সংস্করণ:** v2.3.3। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **সংস্করণ সর্বত্র:** 2.3.4 / Android versionCode 15।

### সমস্যা (আসল ফোনে যাচাই করা, 6 Dec)
- v2.3.3 ফোনে: অ্যাকাউন্ট পিকার আসে, অ্যাকাউন্ট চাপলে জেনেরিক লাল এরর "Something went wrong — please try again." — ইমেইল লগইন চলে। Android অ্যাপ Firebase Console-এ রেজিস্টার করার পরও (package + SHA-1 মিলেছে, Google provider Enabled, consent screen Production) একই এরর — তাই missing registration কারণ ছিল না।
- মূল কারণ (কোড পড়ে যাচাই): ভেন্ডর করা প্লাগইনের `signInResult()` সাইন-ইনের ভেতরেই Drive access token চাইত (`getAuthToken`, silent — consent UI দেখাতে পারে না)। ব্যবহারকারী Drive স্কোপে আগে অনুমতি না দিয়ে থাকলে bundle-এ `KEY_INTENT` আসে, টোকেন আসে না — আর পুরো সাইন-ইন reject হয়ে যেত, যদিও idToken (Firebase-এর যা লাগে) হাতে ছিল। এই ব্যর্থতা v2.3.3-এর fork-patch (Drive স্কোপ যোগ) দিয়েই এসেছিল বলে মনে হয়। দ্বিতীয় সন্দেহ ছিল ApiException status code (10/12500/7) — কিন্তু অ্যাপ সেটা কখনো দেখাত না: `authErrorKey`-এর default-এ গিয়ে জেনেরিক বার্তা হয়ে যেত।

### ঠিক করা
- **আসল এরর দেখানো:** `sync-firebase.js`-এ `normalizeNativeGoogleError` / `describeNativeGoogleError` — Capacitor bridge যাচাই করা হয়েছে (`native-bridge.js` fromNative + `PluginCall.java` reject): Java-র `call.reject(message, code)` JS-এ CapacitorException হয়ে আসে (`.message`/`.code`)। `app.js`-এ `authErrorDisplay` / `showAuthError` — টোস্ট + স্ট্যাটাস লাইন + অডিট লগে "বার্তা [কোড] + ইঙ্গিত" দেখায়। কোড 10/7/8/12500/12501-এর বাংলা+ইংরেজি ইঙ্গিত; টোকেন-ব্যর্থতা (code থাকে না, শুধু "while retrieving access token" বার্তা) আলাদা বার্তায় দেখায়।
- **সাইন-ইন আর টোকেনে আটকায় না:** Java fork patch (5) — `signInResult()` টোকেন না পেলেও idToken দিয়ে resolve করে (accessToken খালি + `driveTokenMissing=true`); JS-এ login/link সফল হয়, টোকেনের অভাব ফ্ল্যাগ থাকে (`isDriveTokenMissing()`)।
- **Drive টোকেন পরে, অনুমতিসহ:** Java fork patch (6) — নতুন `requestDriveToken()` `AccountManager.getAuthToken`-কে Activity দিয়ে ডাকে, তাই ব্যবহারকারী Drive স্কোপে অনুমতি না দিয়ে থাকলে Google-এর consent স্ক্রিন দেখায়; টোকেন verify মূল থ্রেডের বাইরে হয়। JS-এ `requestDriveToken()` + `app.js`-এ `driveBackupNow`/`driveRestore` — টোকেন না থাকলে শুধু ব্যবহারকারী চাপ দিলে এটা চেষ্টা করে। `getAuthToken`-এ null টোকেনে `drive-consent-required` sentinel; `refresh()` সেই code-সহ reject করে।
- **ভুল হিন্ট ঠিক করা:** `auth.googleTestUserHint` — consent screen **Production**, কোনো test user লাগে না; Google অ্যাক্সেস বন্ধ করলে দেখানো এরর কোডটাই জানাতে বলে। `SYNC-SETUP.md` ও `INSTALL-BINARIES.md`-এর Testing-mode লেখাও ঠিক করা হয়েছে।
- **সংস্করণ:** `package.json` 2.3.4; `mcp-server.js` SERVER_VERSION 2.3.4; `android/app/build.gradle` versionCode 14 → 15, versionName 2.3.4; `MainActivity.java` error.html `?v=2.3.4`; `src/index.html` verTxt 2.3.4; `src/drive-updater.js` APP_VERSION 2.3.4 + APP_VERSION_CODE 15; `src/app.js`-এর দুটো fallback `'2.3.4'`। নতুন স্ট্রিং ৮টি EN+BN (`auth.errNativeSigninFailed`, `auth.errNativeTokenFailed`, `auth.nativeHint10/7/8/12500/12501/Token`) — i18n এখন ৬৩০টি কি। `src/core.js`-এর গণিত ছোঁয়া হয়নি; লোগো ছোঁয়া হয়নি।

### যাচাই (Verification)
- **টেস্ট:** `npm test` — ১৪টি স্যুটই পাস (নতুন `test/native-google-auth.test.js` এখন ১৭ গ্রুপ: error-mapping, code-10 reject-এ কোড অক্ষত থাকা, idToken-only লগইন/লিঙ্ক, deferred Drive token, i18n EN+BN parity)।
- **Smoke (headless Electron, scratch প্রোফাইল + DEMO ডাটা, 0 JS console error):** `~/workspace/.build-tools/scratch/v234-verify/smoke234.js` — **24/24 চেক পাস** — ডেস্কটপ EN + 390px BN: সংস্করণ 2.3.4 / code 15, stub করা Capacitor bridge-এর code-10 reject টোস্ট + স্ট্যাটাস লাইন + অডিট লগে `[10]` দেখায় (ইঙ্গিতসহ), টোকেন-ব্যর্থতা ও cancel (12501) আলাদা বার্তায়, Production হিন্ট (EN+BN, Settings-এ পুরনো Testing লেখা নেই), আগের v2.3.3 চেকগুলোও পাস (মোডাল drag-ঠিক, relogin ম্যাট্রিক্স code 15-এ, আসল Web Client ID)। একমাত্র resource ব্যর্থতা VM-এর পুরনো Firebase CDN cert সমস্যা (`ERR_CERT_AUTHORITY_INVALID`, gstatic) — এই ভার্সনের রিগ্রেশন নয়। আসল ব্যবহারকারীর `data.json` অপরিবর্তিত (SHA-256 `a2d2cc8a…e9325`, 10,372 বাইট)।
- **javac:** `GoogleAuth.java` v2.3.3 বিল্ডের একই classpath-এ কম্পাইল হয় (exit 0, শুধু আগের bootstrap warning)। পথে একটা আসল কম্পাইল এরর ধরা পড়ে ঠিক করা হয়েছে — `call.reject(msg, code, null)` overload ambiguity (`(Exception) null` কাস্ট)।
- **লাইভ যাচাই হয়নি (আসল ফোনে করতে হবে):** আসল ফোনে নেটিভ Google সাইন-ইন (পিকার → অ্যাকাউন্ট চাপ → লগইন হয় কি না, একই uid কি না), Drive ব্যাকআপ/bridge-এ নতুন consent-UI টোকেন পথ (প্রথমবার Drive ব্যাকআপ চাপলে Google অনুমতি চায় কি না), v2.3.3 থেকে আপডেটের পর একবার আবার লগইন চাওয়া হয় কি না (code 15-এর মার্কার)। APK/EXE বানানো হয়নি — আলাদা বিল্ড এজেন্ট করবে।

### ব্যবহারকারীকে যা জানাতে হবে (ফোনে ইনস্টলের পর)
- Google বোতাম চাপুন — সাইন-ইন হওয়ার কথা। না হলে যে বার্তা দেখাবে তার **[বন্ধনীর ভেতরের কোড]** লিখে জানান — যেমন [10], [7], [12500], অথবা Drive-সংক্রান্ত বার্তা। কোড দেখেই কারণ বোঝা যাবে।
- সাইন-ইন হলে Settings → Drive ব্যাকআপ চাপুন — প্রথমবার Google Drive অনুমতি চাইতে পারে, অনুমতি দিন।

### 6 Dec 2026 — Settings-এর লম্বা তালিকা + আপডেটার 403 বার্তা (v2.3.3-এর PC টেস্টের ফলো-আপ, সংস্করণ একই 2.3.4)
- **Settings কমপ্যাক্ট:** MCP activity log (`#mcpAuditList`), system activity log (`#auditList`) ও ব্যাকআপ তালিকা (`#bl`) — তিনটেই এখন `list-scroll` বাক্স (max-height 220px, ভেতরে স্ক্রল); তালিকা যত লম্বাই হোক Settings আর লম্বা হয় না। ব্যাকআপ তালিকার ৬টি ক্যাপ আগের মতোই আছে। শুধু CSS + ক্লাস।
- **আপডেটার ব্যর্থতার বার্তা:** চেক ব্যর্থ হলে এখন একটাই সাধারণ হিন্ট দেখায় (EN+BN, `upd.failedHint`): GitHub-এ পৌঁছানো যাচ্ছে না — রিপো প্রাইভেট হতে পারে, অথবা GitHub এই নেটওয়ার্ক থেকে অনুরোধ সীমিত করছে; সংযোগ দেখে একটু পরে আবার চেষ্টা করুন। কোনো কারণকে নিশ্চিত বলে ধরা হয় না — রিপো 6 Dec ~01:18 থেকে পাবলিক, তাই 403 এখন শুধু fallback (নেটওয়ার্ক/rate-limit) হিসেবে আসে; চেক/ডাউনলোড/ইনস্টল প্রবাহ ছোঁয়া হয়নি। নতুন কি নেই — `upd.failedHint`-এর লেখাই বদলেছে (i18n ৬৩০টি কি-ই আছে)।
- **যাচাই:** `npm test` পাস (নতুন ইউনিট: mock GitHub-এ 403 → `http-403`)। Headless Electron smoke `~/workspace/.build-tools/scratch/v234-fix/smoke234fix.js` — **29/29 চেক পাস, 0 JS console error** (stub করা fetch দিয়ে 403 পথে EN+BN সাধারণ হিন্ট যাচাই; ৩০ সারির তালিকায় তিনটে বাক্সই 220px-এ ভেতরে স্ক্রল করে; লাইভ-পথ: authenticated `gh api`-তে পাওয়া আসল v2.3.3 রিলিজ payload দিয়ে চেক চালিয়ে 2.3.4 বিল্ড 'up to date' দেখায়)। সত্যিকারের লাইভ unauthenticated কল VM থেকে চলে না — শেয়ার্ড egress IP-তে GitHub-এর unauthenticated rate limit শেষ (curl-এ `API rate limit exceeded`, অ্যাপের দোষ নয়); ব্যবহারকারীর PC-তে (নিজের নেটওয়ার্ক) চেক চলার কথা। আসল ব্যবহারকারীর `data.json` অপরিবর্তিত (SHA-256 `a2d2cc8a…e9325`, 10,372 বাইট)।

## v2.3.3 — নেটিভ Google লগইন (fork-patch), আপডেটের পর আবার লগইন, PC রাইট-ক্লিক মেনু + মোডাল ড্র্যাগ ঠিক করা (5 Dec 2026)

**আগের সংস্করণ:** v2.3.2। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)। **সংস্করণ সর্বত্র:** 2.3.3 / Android versionCode 14।

> এই সংস্করণে C (ফোন UI minimalism) আগের কমিটেই ঢুকেছে (c3677fd) — নিচে A, B, D, E, H এই কমিটের কাজ। F (APK ফাইলের নাম) ও G (Web Client ID) এই ডেলিভারিতে সমাধান হয়েছে — নিচে দেখুন। `src/core.js`-এর গণিত ছোঁয়া হয়নি; লোগো ছোঁয়া হয়নি।

### A — নেটিভ Google লগইন (fork-patch, ব্যবহারকারী-অনুমোদিত)
- **প্লাগইন:** `@codetrix-studio/capacitor-google-auth@3.4.0-rc.4` — প্রকাশিত tarball আবার ডাউনলোড করে মিলিয়ে যাচাই করা হয়েছে (সব ফাইল byte-identical), তারপর ভেন্ডর করা হয়েছে।
- **Java (fork):** `android/app/src/main/java/com/codetrixstudio/capacitor/GoogleAuth/GoogleAuth.java` — (১) `getAuthToken()`-এর স্কোপে Drive স্কোপ যোগ হয়েছে (`drive.appdata` + `drive.file`), যাতে নেটিভ সাইন-ইনেও Drive ব্যাকআপ/bridge-এর টোকেন আসে; (২) raw access token ছাপানো `Log.d` তোলা হয়েছে (একটাই ছিল — `verifyToken()`-এর ভেতরে, ২৩৯ নম্বর লাইন; দ্বিতীয় কোনো token-Log.d ছিল না); (৩) R import প্লাগইন-লাইব্রেরির বদলে অ্যাপ মডিউলের R (`com.digibhai.campaignmanager.R`) — ফাইলটি এখন অ্যাপ মডিউলে কম্পাইল হয় বলে। ফাইলের মাথায় fork-নোট আছে।
- **JS (fork):** `src/vendor/google-auth/` (`index.js`, `web.js`, `definitions.js`) + `src/vendor/capacitor-core-shim.js` + `src/vendor/google-auth-loader.js` — অ্যাপে কোনো বান্ডলার নেই বলে `@capacitor/core`-এর bare import-এর বদলে relative shim; inline importmap CSP-তে আটকাত বলে ব্যবহার করা হয়নি। ব্রাউজার extensionless ESM import নেয় না বলে `./definitions` → `./definitions.js`, `./web` → `./web.js` (এই দুটোও fork-প্যাচ হিসেবে নোট করা)। Capacitor UMD ভেন্ডর করা হয়নি — Android WebView-এ রানটাইম নিজেই `window.Capacitor` দেয়; PC/ওয়েবে লোডার কিছুই করে না (`GoogleAuthNative = null`, 0 console error)।
- **রেজিস্ট্রেশন (গুরুত্বপূর্ণ):** `npx cap sync android` এখন `capacitor.plugins.json`-এ প্লাগইনটি তালিকাভুক্ত করে (`{"pkg": "@codetrix-studio/capacitor-google-auth", "classpath": "com.codetrixstudio.capacitor.GoogleAuth.GoogleAuth"}`) — আগের `[]` অবস্থা ছিল প্লাগইন ইনস্টলের আগের; `npm install @codetrix-studio/capacitor-google-auth@3.4.0-rc.4` + `cap sync` চালিয়ে যাচাই করা হয়েছে। `MainActivity.onCreate()`-এ `super.onCreate`-এর আগেই `registerPlugin(GoogleAuth.class)` ডাকা হয়েছে — Capacitor 6-এ একই প্লাগইন দুবার রেজিস্টার হলে harmless Map overwrite হয় বলে এটিকে fallback হিসেবে রাখা হয়েছে। `android/app/build.gradle`-এ `play-services-auth:20.7.0` যোগ হয়েছে (আপস্ট্রিম `18.+` পিন করা)।
- **ফ্লো:** `GoogleAuth.initialize({clientId, scopes: [profile, email, drive.appdata, drive.file], grantOfflineAccess: false})` → `signIn()` (ডিভাইসের অ্যাকাউন্ট পিকার) → `authentication {idToken, accessToken}` → `GoogleAuthProvider.credential(...)` → `signInWithCredential` — Firebase-এ একই uid। `account-exists` এরর হলে v2.3.0-এর pending-credential পথই চলে (credential ধরে রেখে ইমেইল+পাসওয়ার্ডে লগইন করলে লিঙ্ক)। প্লাগইন/ID না থাকলে `auth/native-unavailable` — app.js তখন redirect-ফ্লোতে ফিরে যায় (fallback আগের মতোই আছে; `server.allowNavigation` ছোঁয়া হয়নি)। নেটিভ লিঙ্কও আছে (`linkWithGoogle` — `linkWithCredential`)।
- **Web Client ID (G) — সমাধান হয়েছে:** আসল ID Google Cloud Console থেকে পাওয়া গেছে (project `digi-bhai-campaign` → APIs & Services → Credentials → "Web client (auto created by Google Service)", type Web application): `740436569688-s7mn0tsttepkgscl457idva7l2kpau0a.apps.googleusercontent.com` — শুরুর `740436569688` Firebase project number / `messagingSenderId`-এর সঙ্গে মিলেছে। তিন জায়গায় একই মান বসানো হয়েছে: (১) `android/app/src/main/res/values/strings.xml` (`server_client_id`); (২) রুট `capacitor.config.json` (`plugins.GoogleAuth.androidClientId`); (৩) `src/sync-firebase.js` (`GOOGLE_WEB_CLIENT_ID`)। `src/sync-firebase.js`-এ `__WEB_CLIENT_ID__` এখন শুধু guard-লজিকের literal হিসেবে আছে (লাইন ৫০৪/৫২১) — সেটাই ঠিক। `google-services.json` লাগে না — বানানো হয়নি।
- **APK ফাইলের নাম (F) — তদন্তের ফল:** v2.3.2 ও v2.3.1 রিলিজের asset নাম ঠিকই ছিল (`Campaign-Management-Software-by-Digi-Bhai-2.3.2.apk` / `...-2.3.1.apk`, `.apk` দিয়ে শেষ) — পুরনো asset-এর নাম ভুল ছিল না; ব্যবহারকারীর rename-এর কারণ আমাদের নিয়ন্ত্রণের বাইরে (সম্ভবত ডাউনলোডের পথ)। তবু v2.3.3-এর asset-এর নাম ঠিক `Campaign-Management-Software-by-Digi-Bhai-2.3.3.apk` রাখা হয়েছে এবং রিলিজ ডাউনলোডে নাম অক্ষত থাকে কি না curl দিয়ে যাচাই করা হয়েছে (নিচে যাচাই দেখুন)।

### B — আপডেটের পর আবার লগইন (শুধু ফোন)
- **নিয়ম:** বুটে `localStorage`-এর `cmsdb_last_version_code` মার্কার বর্তমান versionCode-এর সঙ্গে মেলানো হয় (`DriveUpdater.APP_VERSION_CODE = 14` — build.gradle-এর versionCode 14-এর সঙ্গে মিলিয়ে রাখতে হবে; `@capacitor/app` ইনস্টল করা নেই বলে রানটাইমে `App.getInfo()` ব্যবহার করা হয়নি — versionCode বিল্ড-সময়ে `src/drive-updater.js`-এ লেখা কনস্ট্যান্ট থেকেই আসে, `cap sync`-এ `src/` থেকে `assets/public/`-এ যায়)।
- **এজ কেস:** মার্কারটি 2.3.3-এ নতুন — v2.3.2 থেকে আপডেট করা ব্যবহারকারীর মার্কার নেই; সেশন থাকলে সেটাকেই আপডেট ধরা হয় (একবার আবার লগইন)। মার্কার মিলে গেলে কিছু হয় না; সেশন না থাকলে (নতুন ইনস্টল) শুধু মার্কার লেখা হয়।
- **শুধু Auth সেশন সাইন-আউট হয় (`logout`) — লোকাল ডাটা কখনো মোছা হয় না;** একই অ্যাকাউন্টে লগইন করলে Firestore থেকে ডাটা আবার সিঙ্ক হয়। গেটে বাংলায় কারণ দেখায় (`auth.reloginAfterUpdate`)। **PC (Electron) এই পথে আসে না** — সেখানকার সেশন আগের মতোই থাকে (স্মোকে যাচাই: PC বুটে কোনো মার্কার লেখা হয় না)। সীমা: আপডেটের পর প্রথম বুটে ফোন অফলাইন থাকলে গেট দেখাবে (লগইন ছাড়া ঢোকা যাবে না) — ডাটা ডিভাইসেই অক্ষত থাকে, ইন্টারনেট ফিরলেই লগইন করা যায়।

### D — PC রাইট-ক্লিক মেনু
- Electron ডিফল্টে কোনো মেনু দেয় না — `main.js`-এ `webContents 'context-menu'` যোগ হয়েছে: শুধু টেক্সট-এডিটিং অ্যাকশন (Undo/Redo/Cut/Copy/Paste/Select All), `params.editFlags` (`canCut/canCopy/canPaste/canSelectAll/canUndo/canRedo`) অনুযায়ী চালু/বন্ধ; এডিট করা যায় না এমন জায়গায় সিলেক্ট করা টেক্সট থাকলেও Copy দেখায়। লেবেল OS-স্ট্যান্ডার্ড ইংরেজি (Cut/Copy/Paste…) — অ্যাপের অনুবাদ-কপি নয়।

### E — PC মোডাল ড্র্যাগ-বন্ধ ঠিক করা
- **মূল কারণ:** `modal()`-এর overlay click হ্যান্ডলার `e.target === ov` হলেই বন্ধ করত — ভেতরে টেক্সট সিলেক্ট করে টেনে ব্যাকড্রপে ছাড়লেও click ইভেন্ট ব্যাকড্রপে পড়ত। **ঠিক করা:** mousedown-এর টার্গেটও ব্যাকড্রপ হতে হবে (ফ্ল্যাগ `ov._downOnBackdrop`) — আসল ক্লিকেই শুধু বন্ধ হয়, drag-এ নয়। `confirmBox`-এর wrapper-ও একই নিয়ম মানে (নইলে drag-এ modal না বন্ধ হলেও confirm false হয়ে যেত)।
- **অডিট (সব পপআপ):** সব পপআপ `modal()` দিয়েই খোলে — ফান্ড/লেনদেন/কাস্টমার ফর্ম, প্রুফ ভিউয়ার (`renderProofViewer`), কাস্টমার প্রুফ তালিকা, `confirmBox` — প্রতিটির হেডারে দৃশ্যমান × বোতাম আগেই ছিল; কোথাও × যোগ করতে হয়নি। বুট-ডায়াগনস্টিক overlay (boot-diag.js) মোডাল নয় — পূর্ণ-স্ক্রিন ডায়াগনস্টিক অবস্থা, Retry/Copy বোতাম আছে, app.js চালু হলেই সরে যায়।

### H — সংস্করণ
- `package.json` 2.3.3; `mcp-server.js` SERVER_VERSION 2.3.3 (+ টেস্টের দুটো assert); `android/app/build.gradle` versionCode 13 → 14, versionName 2.3.3; `MainActivity.java` error.html `?v=2.3.1` → `?v=2.3.3`; `src/index.html` verTxt 2.3.1 → 2.3.3; `src/drive-updater.js` APP_VERSION 2.3.3 + APP_VERSION_CODE 14; `src/app.js`-এর দুটো fallback `'2.3.2'` → `'2.3.3'`। নতুন স্ট্রিং ২টি EN+BN (`auth.reloginAfterUpdate`, `auth.errNativeUnavailable`) — i18n এখন ৬২২টি কি।

### যাচাই (Verification)
- **টেস্ট:** `npm test` — ১৪টি স্যুটই পাস (নতুন `test/native-google-auth.test.js` সহ: placeholder, relogin ম্যাট্রিক্স, মার্কার, নেটিভ লগইন/লিঙ্ক/রাউটিং, টোকেন fallback, unavailable, cancel, account-exists — মক Firebase SDK + stub প্লাগইন, আসল নেটওয়ার্ক/অ্যাকাউন্ট নয়)।
- **Smoke (headless Electron, scratch প্রোফাইল + DEMO ডাটা, 0 JS console error):** `~/workspace/.build-tools/scratch/v233-code/smoke233.js` — ১৭/১৭ চেক পাস — ডেস্কটপ EN + 390px BN: সংস্করণ 2.3.3 / code 14, নতুন i18n কি EN+BN, লোডার PC-তে no-op, stub করা Capacitor bridge-এ ভেন্ডর করা plugin ESM লোড হয় (registerPlugin GoogleAuth + GoogleAuthWeb fallback), PC বুটে কোনো version মার্কার লেখা হয় না, relogin ম্যাট্রিক্স পেইজে, আসল Web Client ID পেইজে (PC-তে native unavailable), মোডাল drag-এ বন্ধ হয় না + আসল ব্যাকড্রপ ক্লিকে বন্ধ হয়, confirmBox ও প্রুফ ভিউয়ারে × আছে ও ×-এ বন্ধ হয় (কিছু মোছে না)। স্ক্রিনশট: `en-desktop-dashboard.png`, `en-desktop-tx.png`, `bn390-dashboard.png` (একই scratch ফোল্ডারে)। একমাত্র resource ব্যর্থতা VM-এর পুরনো Firebase CDN cert সমস্যা (`ERR_CERT_AUTHORITY_INVALID`, gstatic) — এই ভার্সনের রিগ্রেশন নয়। আসল ব্যবহারকারীর `data.json` অপরিবর্তিত (SHA-256 `a2d2cc8a…e9325`, 10,372 বাইট)।
- **APK বিল্ড হয়েছে (ম্যানুয়াল aapt2 পাইপলাইন — VM-এ Gradle বন্ধ):** `base233.apk` (aapt2 link, `--stable-ids` — পুরনো ১৩৮৮টি resource ID-র একটিও বদলায়নি; নতুন ৬৬টি GMS resource + `string/server_client_id` যোগ হয়েছে; মুছে ফেলা দুটি drawable unreferenced বলে যাচাই করা); `classes.dex/.2/.3` অপরিবর্তিত (frozen v2.1.4 dex); `classes4.dex` নতুন করে কম্পাইল করা `MainActivity` (error.html?v=2.3.3 + registerPlugin); `classes5.dex` নতুন — ভেন্ডর করা `GoogleAuth.java` (fork-patch ৪: `server_client_id` নামে runtime-এ খোঁজা হয়, কারণ frozen R ক্লাসে এই স্ট্রিং নেই — eager `R.string.server_client_id` পড়লে `NoSuchFieldError` হতো) + play-services-auth 20.7.0 ও তার transitive ৭টি AAR-এর ক্লাস (১৫৩৮টি ক্লাস, frozen dex-এর সঙ্গে ০ overlap) + GMS R ক্লাস। ridcheck পাস (৩৮টি dex resource ref, ০ missing)। `apksigner verify` OK, cert SHA-256 `a007c3e0…c9d0` (v2.3.2-এর মতোই — ওপরে ইনস্টল হয়)। APK-র ২৭টি আইকনই বর্তমান tree-র সঙ্গে pixel-সমান (hdpi launcher/round-এ শুধু অদৃশ্য transparent পিক্সেলের RGB-তে aapt2 crunch-এর পার্থক্য) — v2.3.2-এর পুরনো আইকন নয় (launcher-এ ৪০৮৭/৫১৮৪ পিক্সেল আলাদা)। EXE দুটির আইকন `build/icon.ico`-র ৬টি ছবির সঙ্গে byte-identical।
- **লাইভ যাচাই হয়নি (আসল ফোনে করতে হবে):** আসল ফোনে APK ইনস্টল করে নেটিভ Google সাইন-ইন (অ্যাকাউন্ট পিকার আসে কি না, একই uid-তে লগইন হয় কি না), Drive ব্যাকআপ/bridge-এ নেটিভ টোকেন কাজ করে কি না, v2.3.2 থেকে আপডেটের পর একবার আবার লগইন চাওয়া হয় কি না (আর দ্বিতীয়বার নয়), PC-তে রাইট-ক্লিক মেনু আসল উইন্ডোতে, Setup.exe ইনস্টল, আসল Firebase দুই দিকের সিঙ্ক।

## v2.3.2 — UI ঠিক করা (UI-PLAN-v231, ২৩টি আইটেম) + Google লগইন রিডিরেক্ট ঠিক করা (5 Dec 2026)

**আগের সংস্করণ:** v2.3.1। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)। **সংস্করণ সর্বত্র:** 2.3.2 / Android versionCode 13।

> v2.3.1-এর ছোট ঠিক করা সংস্করণ (fix version) — নতুন সম্মিলিত ফিচার নয়। ব্যবহারকারীর পাঠানো ৬ পেইজের ফোন স্ক্রিনশটের ভিত্তিতে লেখা UI-PLAN-v231.md-এর ২৩টি আইটেম + Google সাইন-ইনের রিডিরেক্ট বাগের কনফিগ-ঠিক করা। `src/core.js`-এর গণিত ছোঁয়া হয়নি; ফান্ড ম্যানুয়ালই আছে; লাভ/মার্জিন ডিফল্টে লুকানোই থাকে।

### UI ঠিক করা (পরিকল্পনার ক্রমে)
- **G-01 (P0) — নিচের ন্যাভিগেশন:** ফোনে লেবেল 10px + ellipsis + `overflow:hidden` — "Transactions" না আঁটলে "Transacti…" হয়, পাশের লেবেলের উপর আর ওঠে না। 360px ও 390px-এ ৬টি লেবেল আলাদা পড়া যায়।
- **D-01 (P0) — মার্জিন কার্ড:** ফোনে পুরো-চওড়া (`.margin-kpi{grid-column:1/-1}`) — "Margin" + 👁️ Show বোতাম দুটোই আঁটে; EN ও BN ("মার্জিন") দুটোতেই যাচাই করা।
- **G-02 (P1) — পেইজ শিরোনাম:** ফোনে (≤820px) ছোট শিরোনাম বসে (`nav.short.*` — "Transactions" / "Settings"); ডেস্কটপে আগের লম্বা নামই থাকে। নতুন স্ট্রিং লাগেনি।
- **D-02 (P1) — Dashboard ফান্ড কার্ড:** "✔ Fund is enough" সবুজ পিল আর দেখায় না — ফান্ড ঠিক থাকলে পিল একদম থাকে না, শুধু তিন-অবস্থার লাইনই যথেষ্ট। অবশিষ্ট $50-এর নিচে নামলে লাল "⚠️ Load dollars!" পিল আগের মতোই আসে। Fund পেইজের নিজের স্ট্যাটাস কার্ডে পিল যেমন ছিল তেমনই আছে।
- **C-01 (P1) — কাস্টমার কার্ড:** পেইজের নাম আর ফোন নম্বর আলাদা দুই লাইনে — লম্বা পেইজের নাম আর নম্বর কাটে না। নম্বর না থাকলে ২য় লাইন দেখায় না।
- **T-02 (P1) — নোট বোতাম:** লেনদেন কার্ডে শুধু 📝 আইকনের বদলে দৃশ্যমান লেবেল — "📝 Note" / "📝 নোট" (নতুন কি `tx.noteBtn`)।
- **F-01 (P1) — গড় রেটের লেবেল:** কেনার লগ খালি থাকলে "Hand-set rate (purchase log is empty)" (`buy.avgFallback`), লগে কেনা থাকলে "Weighted average" — আগের `purchaseRateInfo()`-এর শর্তই KPI কার্ডে বসানো হয়েছে।
- **F-02 (P1) — ফান্ড লোড ↔ কেনার লগ:** (১) ফান্ড লোডের ফর্মে (নতুন/এডিট) চেকবক্স "💱 ডলার কেনার লগেও যোগ করো" (ডিফল্ট: চেক করা) — চেক থাকলে একই তারিখ/$/রেট/মোট ৳ দিয়ে কেনার লগেও এন্ট্রি বানায়; `fund.purchaseId` দিয়ে লিংক থাকে বলে এডিট করলে লিংকড এন্ট্রিটাই আপডেট হয়, ডুপ্লিকেট হয় না। (২) "Dollar purchases" সেকশনে এককালীন "Import fund loads" বোতাম — তারিখ+$+রেট মিলিয়ে যেসব ফান্ড লোড এখনো লগে নেই সেগুলো আনে; দুবার চালালে ডুপ্লিকেট হয় না। ফান্ডের অঙ্ক কখনো বদলায় না — শুধু কেনার লগে কপি যায়, আর গড় রেট তখন ভারিত গড়ে বদলায়। নতুন কেনার এন্ট্রি outbox-এ চিহ্নিত হয় (সিঙ্কে যায়)।
- **R-01 (P1) — Reports:** "Your margin / commission" KPI কার্ড তুলে দেওয়া হয়েছে — "Estimated net profit" কার্ডই থাকে (মার্জিন "By customer" তালিকায় প্রত্যেকের পাশে আগের মতোই দেখা যায়)। "This month"-এ এখন ৪টি কার্ড। মৃত CSS `.rep-kpis .kpi:nth-child(5)` নিয়মটাও তোলা হয়েছে। মার্জিন masking-এর লজিক ছোঁয়া হয়নি (ডিফল্টে লুকানোই থাকে)।
- **R-02 (P1) — "Days left —":** দৈনিক ব্যালেন্স রিপোর্ট কার্ডের বিবরণের নিচে হিন্ট লাইন (নতুন কি `rep.daysLeftHint`) — তারিখ-সহ দৈনিক খরচ থাকলেই "আর কত দিন" দেখাবে, CSV ইমপোর্ট বা PC-Muse শিডিউল সিঙ্ক দিয়ে যোগ করতে হয়; শুধু "+ Spend" দিলে তারিখ লেখা হয় না। "≈" আনুমানিক হিসাব এই ভার্সনে করা হয়নি (পরিকল্পনা অনুযায়ী বাদ)।
- **G-03 (P1) — বহুবচন:** EN-এ "1 transaction" / "1 customer" / "1 customer owes" (0 = plural, আগের মতো); BN-এ আগের মতোই। Dashboard, লেনদেন সারাংশ-স্ট্রিপ, Reports (By customer / By month), Customers-এর সংখ্যা — সব জায়গায় প্রযোজ্য।
- **S-02 (P1) — ডিভাইস তালিকা:** লোড ব্যর্থ হলে আসল এরর `console.error` + অডিট লগে লেখা হয় (`audit.act.devices.loadFail`), একবার ২ সেকেন্ড পরে আবার চেষ্টা করা হয়, তারপরও না হলে এররের কারণসহ বার্তা + "Refresh চাপুন" হিন্ট দেখায়। ডিভাইস রেজিস্ট্রেশন কোডে যাচাই করা আছে — লগইনে `maybeRegisterDevice(true)` + সফল সিঙ্কে throttle-সহ লেখা হয়; রেজিস্ট্রেশন না হলে তালিকা খালি দেখাবে ("No devices yet"), "loadFailed" নয়।
- **D-03 (P2) — "+ New transaction / campaign":** লেবেল ছোট করা হয়েছে — EN "New transaction", BN "নতুন লেনদেন" (তথ্য হারায় না — লেনদেন পেইজের শিরোনামেই "Campaigns & Transactions" লেখা থাকে)।
- **D-04 (P2) — সাম্প্রতিক লেনদেনের নাম:** ফোনে নাম ২ লাইন পর্যন্ত ভাঙতে পারে (`-webkit-line-clamp:2`)।
- **G-05 (P2) — সিঙ্ক-ডট:** ট্যাপ করলে টোস্টে সিঙ্কের লেখা + শেষ সিঙ্কের সময় দেখায়; `aria-label`-ও বসানো হয়েছে। (আগে ডট চাপলে সরাসরি সিঙ্ক চলত — এখন সিঙ্ক চালাতে Settings → "এখনই সিঙ্ক করুন" বোতাম।)
- **C-02 (P2) — লেনদেন নেই এমন কাস্টমার:** কার্ডে পুরো-চওড়া "+ New transaction" বোতাম দেখায় (আগের নতুন-লেনদেন মোডালই খোলে, কাস্টমার সিলেক্ট করা যায়)।
- **C-03 (P2) — "Spent %":** বাড়তি "%" তোলা হয়েছে — EN `tx.spentCol` = "spent", BN "খরচ" → "26% spent" / "২৬% খরচ"।
- **C-04 (P2) — "Used $0.00 · —":** প্রাপ্ত ০ হলে "· —" অংশ দেখায় না, শুধু "Used $0.00"।
- **S-03 (P2) — Activity log খালি:** লেখা বদলানো হয়েছে — EN "No changes recorded on this device yet — the log records changes made here after this update, and is not synced." / BN "এই ডিভাইসে এখনো কোনো পরিবর্তন লেখা হয়নি — এই আপডেটের পর এখানে যা বদলাবে তা-ই লগে আসবে; লগ সিঙ্ক হয় না।"
- **G-04 (P2) — তারিখের "mm/dd/yyyy":** লেনদেন ফিল্টারের From/To তারিখ ঘরের পাশে ছোট "dd/mm/yyyy" হিন্ট লেখা। আগের `lang="en-GB"` চেষ্টা আবার করা হয়নি।

### Google লগইন রিডিরেক্ট ঠিক করা (Option B, কনফিগ-শুধু)
- **মূল কারণ:** Capacitor অ্যাপ Firebase JS SDK-র `signInWithRedirect` ব্যবহার করে; `capacitor.config.json`-এ `server.allowNavigation` ছিল না বলে অথ-ফ্লো WebView ছেড়ে সিস্টেম Chrome-এ চলে যেত, আর `https://localhost`-এ ফেরা Chrome খুলতে পারত না।
- **ঠিক করা:** রুট `capacitor.config.json`-এর `server`-এ `allowNavigation` যোগ করা হয়েছে: `["digi-bhai-campaign.firebaseapp.com", "accounts.google.com", "*.google.com"]` — Firebase auth handler হোস্ট (`firebase-config.js`-এর `authDomain` থেকে নেওয়া) + Google অ্যাকাউন্ট হোস্ট। নেটিভ `@capacitor-firebase/authentication` প্লাগইনে যাওয়া হয়নি। `src/app.js`-এ কোনো বদল লাগেনি — বুটে আগেই `handleGoogleRedirectResult` ডাকা হয় (`src/app.js:2335`)।
- **APK-তে কীভাবে যাবে:** `npx cap sync android` রুট কনফিগ থেকে `android/app/src/main/assets/capacitor.config.json` তৈরি করে (এই ভার্সনে চালিয়ে যাচাই করা হয়েছে — কপিতে `allowNavigation` আছে) + `src/`-এর নতুন কোড `assets/public/`-এ যায়। Phase 2-র বিল্ডের আগে আবার `cap sync` চালালেই হবে।

### যা বদলানো হয়নি (পরিকল্পনা অনুযায়ী)
- **D-05 / R-04 — বাগ নয়:** সকালের সারাংশ স্ক্রলেই পুরো দেখা যায়; Reports-এ মার্জিন ডিফল্টে লুকানোই থাকে (পেইজ বদলালে `marginVisible = false`) — কোনো বদল নেই।
- **S-04 / S-05 — স্কোপের বাইরে:** Drive "Not linked" (রিডিরেক্ট বাগের ফল — এখন ঠিক করা হয়েছে, লাইভ যাচাই বাকি) ও ইন-অ্যাপ আপডেটার (private রিপো 404 — আগের জানা সীমা) — ছোঁয়া হয়নি।
- **ডাবল "$"** v2.3.1-এ ঠিক ছিল — আবার যাচাই করা হয়েছে, ঠিকই আছে (স্মোকে কোথাও `$ $` / `৳ ৳` নেই)।

### যাচাই (Verification)
- **টেস্ট:** `npm test` — ১৩টি স্যুটই পাস (i18n এখন ৬২০টি কি EN+BN, app.js-এ ব্যবহৃত ৫২৮টি কি; `test/mcp.test.js`-এ SERVER_VERSION 2.3.1 → 2.3.2 আপডেট করা হয়েছে)।
- **Smoke (headless Electron, scratch প্রোফাইল + DEMO ডাটা, 0 JS console error):** CDP-চালিত ৩৮টি যাচাই সব পাস — 360px EN + 390px BN: ন্যাভ লেবেলে ওভারল্যাপ নেই ("Transacti…" ellipsis হয়), মার্জিন কার্ড পুরো-চওড়া + "Margin"/"মার্জিন" পুরো দেখা যায়, Dashboard-এ ফান্ড ঠিক থাকলে কোনো পিল নেই, ফোন নম্বর নিজের লাইনে পুরো, Test 1 কার্ডে "+ New transaction", "0% spent"/"0% খরচ", "Used $0.00"-এ ড্যাশ নেই, Note বোতামে লেবেল, তারিখ হিন্ট, অডিট খালি-লেখা, ডিভাইস তালিকায় mock ব্যর্থতায় কারণ + retry হিন্ট + ২ সেকেন্ডে একবার retry + mock সফল হলে ডিভাইস দেখায়, সিঙ্ক-ডট ট্যাপে টোস্ট + aria-label, লগ খালি থাকতে "Hand-set rate…" → ইমপোর্টে ২টি কেনা যোগ হয় + দ্বিতীয়বারে ০টি (dedup) + লেবেল "Weighted average"-এ বদলায়, ফান্ড ফর্মের চেকবক্স ডিফল্ট চেক করা + সেভে ৩য় কেনা যোগ হয়, Reports-এ ৪টি KPI কার্ড + days-left হিন্ট + "1 transaction" / "6 transactions"। ৯টি স্ক্রিনশট `~/workspace/.build-tools/scratch/v232-code/`-এ (en360-*.png ×6, bn390-*.png ×3)। স্ক্রিনশটে চোখে দেখা: Fund পেইজে "Average purchase rate ৳137.17 / Weighted average" + "✔ Fund is enough" পিল (Fund পেইজেই ঠিক জায়গা), Reports-এ হিন্ট লাইন।
- **নোট:** VM-এ Electron Firebase CDN (`gstatic.com/firebasejs`) লোড করতে পারে না (proxy cert `ERR_CERT_AUTHORITY_INVALID`) — এটা VM-পরিবেশের পুরনো সীমা, এই ভার্সনের রিগ্রেশন নয়; JS console error হিসেবে গোনা হয়নি। আসল ব্যবহারকারীর `data.json` অপরিবর্তিত (SHA-256 `a2d2cc8a…e9325`, 10,372 বাইট)।
- **লাইভ যাচাই হয়নি (ব্যবহারকারীকে করতে হবে):** আসল ফোনে APK ইনস্টল করে Google সাইন-ইন (রিডিরেক্ট ফিরে আসে কি না — এটাই এই ফিক্সের আসল পরীক্ষা), Drive লিঙ্ক, PC-তে Setup.exe ইনস্টল, আসল Firebase দুই দিকের সিঙ্ক, ডিভাইস তালিকায় আসল ফোন দেখা, ডার্ক থিম, মোডালগুলো (নতুন লেনদেন/ফান্ড ফর্ম) আসল ফোনে।

### Windows / APK (Phase 2-র জন্য — এই ধাপে বানানো হয়নি)
- **Windows:** বানানো হয়নি — `INSTALL-BINARIES.md`-এর hash বদলানো হয়নি (Phase 2 বিল্ডের পর বসাবে)।
- **APK:** বানানো হয়নি — তবে `npx cap sync android` চালিয়ে যাচাই করা হয়েছে: `assets/capacitor.config.json`-এ `allowNavigation` আছে, `assets/public/`-এ নতুন কোড (app.js-এ `margin-kpi`/`importFundLoads`/`daysLeftHint`, `APP_VERSION 2.3.2`) আছে।

---

## v2.3.1 — ইন্টারভাল সিঙ্ক: সেট করা বিরতিতে ব্যালেন্স চেক + PC-Muse ডুয়াল মোড (5 Dec 2026)

**আগের সংস্করণ:** v2.3.0। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)। **সংস্করণ সর্বত্র:** 2.3.1 / Android versionCode 12।

> v2.3.0-র ছোট ঠিক করা সংস্করণ (fix version) — নতুন সম্মিলিত ফিচার নয়। ব্যবহারকারীর নির্দেশে ১২:০০ একমাত্র সময়সূচি আর নেই; বিরতি এখন সেটিংসে বদলানো যায়। Firebase Cloud Function পথটি মৃত (ব্যবহারকারীর ফ্রি-শুধু নিয়ম — Blaze প্ল্যান/কার্ড লাগত); খরচ টানে PC-র Muse।

### নতুন/বদল
- **সিঙ্ক ইন্টারভাল (Settings):** বিরতি বেছে নেওয়া যায় — ১ / ২ / ৪ / ৬ / ১২ ঘণ্টা, **ডিফল্ট ২ ঘণ্টা**। সেটিংস সিঙ্কের সঙ্গে অন্য ডিভাইসেও যায়।
- **ইন-অ্যাপ চেক:** অ্যাপ খোলা থাকলে প্রতি বিরতিতে লোকাল ডাটা থেকে সব ব্যালেন্স আবার হিসাব হয়, রিপোর্ট ও সকালের সারাংশ তাজা হয়, আর Reports-এ "শেষ চেক" সময় দেখায়। এই টাইমার কখনো খরচ টানে না — অ্যাপের কোনো Meta সংযোগ নেই, কখনো "সিঙ্ক হয়েছে" বলে ভান করা হয় না (সিঙ্কের কঠোর নিয়ম আগের মতোই)।
- **১২:০০ দৈনিক রিপোর্ট আগের মতোই আছে** — আলাদা দৈনিক সারাংশ (সময় বদলানো যায়, ডিফল্ট ১২:০০) + "এখনই রিপোর্ট বানান" বোতাম; একই রিপোর্ট ভিউ, একই $৫ নিয়ম, একই WhatsApp বোতাম।
- **$৫ সতর্কতা:** কাস্টমার প্রথমবার $৫-এর নিচে নামলে সতর্কতা (টোস্ট + অডিট এন্ট্রি), তারপর একই দিনে আর নয় — এখনো নিচে থাকলে পরের দিন আবার একবার। Due আলাদা — Due-র সারি সকালের সারাংশেই আছে।
- **MCP ডুয়াল মোড (PC-SCHEDULE.md দেখুন):** প্রতি চক্রে PC-র Muse Meta Ads থেকে আজকের খরচ পড়ে (শুধু-পড়া) — অ্যাপ খোলা থাকলে MCP `add_daily_spend` দিয়ে data.json-এ লেখে; অ্যাপ বন্ধ থাকলে একই খরচ সরাসরি Firestore-এ (`users/{uid}/tx/...`) লেখে `scripts/pc-firestore-sync.js` দিয়ে, যাতে ফোন PC অ্যাপ না খুলেই সিঙ্কে পায়। এক চক্রে একটাই মোড। Firebase লেখার একবারের সেটআপ: service-account কী (শুধু PC-তে, কখনো চ্যাটে/git-এ নয়)। Cloud Function নেই, Blaze লাগে না।
- **Dedup (দুই মোডেই একই নিয়ম):** একদিনের খরচের নির্ধারিত পরিচয় spendLog এন্ট্রি `{date, source:'mcp'}`। `add_daily_spend`-এ এখন `date` প্যারামিটার (ডিফল্ট আজ) — একই তারিখ + একই অঙ্ক আবার এলে `duplicate: true`, কিছুই যোগ হয় না; অঙ্ক বদলালে শুধু পার্থক্যটুকু যোগ হয়। ওভারস্পেন্ড যাচাই পার্থক্যের ওপর। CSV ইমপোর্টের dedup আগের মতোই।
- **অডিট লগ এখন PC-তেও দেখায়:** আগে সাধারণ অডিট সেকশন শুধু ফোনে দেখাত, PC-তে একই লগ শুধু MCP অংশে ছিল; এখন Settings-এ দুই জায়গাতেই একই `audit.log` দেখায় (নতুন স্টোরেজ নয়)।
- **ছোট ঠিক (v2.2.2 ফুল অডিটের কসমেটিক নোট):** ফোনের লেনদেন সারাংশে ডাবল `$` ছিল ("বাকি $ $308.45") — লেবেল থেকে `$`/`৳` সরানো হয়েছে সব জায়গায়, যেখানে মানের সঙ্গে একই চিহ্ন আবার আসত (যেমন "প্রাপ্ত $ $৪৬.৪১", "ব্যবহৃত $ $১০.০০")। খালি date ইনপুটে ব্রাউজারের `mm/dd/yyyy` placeholder দেখাত — `lang="en-GB"` বসিয়ে দেখা হয়েছে, কিন্তু headless Chromium-এ placeholder বদলায়নি (স্ক্রিনশটে যাচাই করা), তাই সেটা সরিয়ে দেওয়া হয়েছে — ভান করে ঠিক করা হয়নি। placeholder আপাতত `mm/dd/yyyy`-ই থাকবে (শুধু কসমেটিক; দেখানো লেনদেনের তারিখ ঠিক dd/mm/yyyy)।
- **PC-SCHEDULE.md (নতুন, বাংলায়):** PC-র Muse-র প্রতি চক্রের ধাপ, দুই মোডের সিদ্ধান্ত, dedup, service-account সেটআপ, কপি-পেস্ট নির্দেশ, troubleshooting। PC-র সময়সূচি VM থেকে বানানো যায় না — ব্যবহারকারীকে PC-তে বসাতে হবে।

### যাচাই (Verification)
- **টেস্ট:** `npm test` — ১৩টি স্যুটই পাস (আগের ১২টি + নতুন interval স্যুট: প্রিসেট/ডিফল্ট, পুনঃহিসাব, $৫ প্রথমবার + দিনে একবার; spend-import-এ applyDatedSpend; mcp-তে date + dedup + ডেল্টা-ওভারস্পেন্ড)।
- **Smoke (headless Electron, 0 console error):** interval select ডিফল্ট ২, প্রিসেট [1,2,4,6,12]; ৬-এ বদলালে data.json-এ `syncIntervalHours: 6` থাকে + অডিট লাইন (`syncInterval 2h`); Reports-এ "শেষ চেক: 12/5/2026, 1:35:30 PM"; লাইভ `runIntervalCheck()`-এ টোস্ট "কম ব্যালেন্স সতর্কতা: Low Bala ($4.30)" + `lowBalanceAlerted: {c-low: '2026-12-05'}` থাকে, একই দিনে দ্বিতীয়বারে আর কোনো `report.lowAlert` অডিট লাইন যোগ হয় না (মোট ১টি); `#auditSection` Electron-এ রেন্ডার হয় (সিড করা অডিট এন্ট্রিসহ) + `#mcpAuditList` আগের মতোই আছে; ফোনের লেনদেন সারাংশে "মোট: প্রদত্ত টাকা ৳1,33,456 · বাকি -$509.53 · 3 টি লেনদেন" — কোথাও `$ $` / `৳ ৳` নেই; date ইনপুটে `lang` অ্যাট্রিবিউট নেই (revert করা হয়েছে — placeholder `mm/dd/yyyy`-ই থাকবে); About-এ "সংস্করণ 2.3.1" (About + আপডেটার, ২ জায়গায়); MCP লাইভ stdio — ৮ টুল, `datedSpendDedup = {first: 5, dup: true, restatedDelta: 2}`, `get_screen_image`-এ আসল PNG 291,949 বাইট; স্টিকি নাম কলাম পাস (tx + customers); Google পপ-আপ allow-list + account-exists auto-link + ৭ টেমপ্লেট + সকালের সারাংশ + দৈনিক রিপোর্ট + ফান্ড ওজনযুক্ত গড় 135 + রসিদ আগের মতোই পাস।
- **Windows:** `npm run dist` (electron-builder) — Setup.exe 85,890,281 বাইট + Portable 85,606,569 বাইট, দুটোই PE32 Nullsoft Installer; NSIS যাচাই — ভেতরে uninstaller PE ব্লক 234,895 বাইট + 7z পেলোড ব্লক 85,190,161 বাইট। app.asar-এ package.json 2.3.1 + নতুন কোড (report.js-এ syncIntervalHours/lowBalanceAlerts, spend-import.js-এ applyDatedSpend, i18n-এ ৬টি নতুন কি) আছে; `mcp-server.js` app.asar.unpacked-এ আছে (SERVER_VERSION 2.3.1, applyDatedSpend dedup)। Windows zip 121,849,666 বাইট, `unzip -t` পরিষ্কার।
- **APK:** `aapt2 dump badging` — package `com.digibhai.campaignmanager`, versionCode **12**, versionName **2.3.1**, sdkVersion 29, targetSdk 34, label "CM Software"। `zipalign -c` পাস, `unzip -t` পরিষ্কার। `apksigner verify --print-certs` পাস — সার্টিফিকেট SHA-256 `a007c3e0102db7b0b48ac570be6a327d8d76b183a79c7d3894589a0fce69c9d0` (v2.1.2/v2.1.3/v2.1.4/v2.2.0/v2.2.1/v2.2.2/v2.3.0-এর সঙ্গে মিলেছে — v2.3.0-এর উপরে সরাসরি ইনস্টল হবে)। `resources.arsc` v2.1.4-এর সঙ্গে বাইটে বাইটে এক (SHA-256 `d86a848c…88e8e`)। **দুটো কনফিগ ফাইলই আছে ও হুবহু ঠিক:** `assets/capacitor.config.json` ১৯৪ বাইট SHA-256 `68908c7c…7906` = v2.1.4-এর সঙ্গে এক; `assets/capacitor.plugins.json` ৩ বাইট SHA-256 `37517e5f…b570` = v2.1.4-এর সঙ্গে এক। R-ID যাচাই — **০ missing**। classes4.dex নতুন কম্পাইল — ভেতরে `error.html?v=2.3.1` আছে। `assets/public/app.js`-এ নতুন কোড আছে (syncIntervalHours, lowBalanceAlerts, runIntervalCheck, sSyncInterval) — cap sync 2.3.1-এর ফ্রেশ কোড দিয়েই চালানো হয়েছে।
- **লাইভ যাচাই হয়নি (ব্যবহারকারীকে করতে হবে):** PC-তে Setup.exe ইনস্টল; ফোনে APK ইনস্টল; PC-র সময়সূচি বসিয়ে এক চক্র চালিয়ে দেখা (Mode 1 অ্যাপ খোলা + Mode 2 অ্যাপ বন্ধ, দুই দিকের সিঙ্ক); আসল Google সাইন-ইন; আসল Firebase দুই দিকের সিঙ্ক; Drive ব্রিজ ট্যাপ-টেস্ট।

---

## v2.3.0 — শেষ সম্মিলিত ফিচার বিল্ড: দৈনিক ১২:০০ ব্যালান্স রিপোর্ট, CSV খরচ ইমপোর্ট, রসিদ, ডলার কেনার হিসাব, অডিট লগ, সকালের সারাংশ, "ক্যাম্পেইন চালু হয়েছে" টেমপ্লেট, Drive ব্রিজ "Mumax-কে দেখাও" (5 Dec 2026)

**আগের সংস্করণ:** v2.2.2। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)। **সংস্করণ সর্বত্র:** 2.3.0 / Android versionCode 11।

> **এটাই শেষ সম্মিলিত ফিচার বিল্ড।** এর পর থেকে সংস্করণ বদলাবে শুধু ঠিক করার (fix) জন্য — নতুন ফিচার আর একসাথে জোড়া হবে না। PC (Windows) আগে বানানো হয়েছে, তারপর একই সোর্স থেকে APK।

### নতুন — ৮টি ফিচার + Google লগইন ঠিক করা (৯ম কাজ)

- **H1 — দৈনিক ১২:০০ ব্যালান্স রিপোর্ট (Reports):** প্রত্যেক কাস্টমারের ফান্ড − খরচ = বাকি ব্যালান্স + কত দিন চলবে তার হিসাব। ব্যালান্স **$5-এর নিচে** গেলে সতর্কতা + তৈরি WhatsApp বার্তা (এক চাপে wa.me লিংক — ব্যবহারকারী নিজে পাঠান; কোনো অটো-সেন্ড নয়)। অ্যাপ খোলা থাকলে প্রতিদিন ডিফল্ট ১২:০০-এ (বদলানো যায়) রিপোর্ট তৈরি হয়, সাথে "এখনই রিপোর্ট বানান" বোতাম। অ্যাপ বন্ধ থাকলে চলতে পারে না — এটা সৎভাবে বলা আছে, ব্যাকগ্রাউন্ড সময়সূচি ভান করা হয়নি। ফান্ড হাতে এন্ট্রি-ই থাকে; Meta অটো-সিঙ্ক নেই।
- **H2 — দৈনিক খরচের CSV ইমপোর্ট (Settings → Import):** Ads Manager-এর দৈনিক খরচের এক্সপোর্ট (তারিখ, ক্যাম্পেইন/পেইজ, খরচ) একবারে অনেকগুলো খরচ এন্ট্রি হিসেবে আনা যায় — একটা একটা করে টাইপ করতে হয় না। ইমপোর্টের আগে **প্রিভিউ** দেখায়; প্রতিটি সারি পেইজের নামে কাস্টমারের সাথে মেলানো হয়, না-মেলা সারি চিহ্নিত হয় (চুপচাপ অনুমান করে না); তারিখ + ক্যাম্পেইন + পরিমাণ এক হলে ডুপ্লিকেট হয় না। সাধারণ তারিখ ফরম্যাটগুলো নেয়, অ্যাপের dd/mm/yyyy নিয়মে দেখায়। ইমপোর্ট করা এন্ট্রি সাধারণ outbox দিয়ে সিঙ্কে যায়।
- **Q1 — রসিদ / ইনভয়েস:** প্রতিটি পেমেন্টের রসিদ — টাকার পরিমাণ ৳, ডলার, রেট, তারিখ, এই পেমেন্টের পর বাকি ব্যালান্স। অ্যাপের ভেতরে বাংলা রসিদ দেখা যায়, সিস্টেম প্রিন্ট ডায়ালগ দিয়ে PDF-এ ছাপা যায়, আর রসিদের লেখা WhatsApp-এ (wa.me) শেয়ার করা যায়। রসিদ শুধু আসল পেমেন্টেরই রেকর্ড — কোনো সংখ্যা বানানো হয় না।
- **Q2 — ডলার কেনার হিসাব (Fund):** ডলার কেনার লগ — প্রতিবার কেনার তারিখ, পরিমাণ ($), রেট (৳/$), মোট ৳। ফান্ডের গড় রেট এখন কেনার লগের **ওজনযুক্ত গড়** (শুধু হাতে বসানো রেট নয়); লগ খালি থাকলে হাতে বসানো বেইস রেট-ই ফলব্যাক। `src/core.js`-এর হিসাব (calcTx / customerSummary / fundSummary) একটুও বদলায়নি — শুধু avgRate-এর উৎস বদলেছে। হাতে-গোনা কেস দিয়ে টেস্টে যাচাই করা হয়েছে।
- **Q3 — পূর্ণ অডিট লগ (Settings):** আগে শুধু MCP-র অডিট লগ ছিল; এখন অ্যাপের **সব পরিবর্তন** — কাস্টমার/লেনদেন/ফান্ড এন্ট্রি যোগ-বদল-মোছা, সেটিংস বদল, রিস্টোর, ইমপোর্ট, MCP লেখা — সময়, ডিভাইস, কাজ, আগে/পরে সংক্ষেপসহ লেখা হয়। Settings-এ শুধু-পড়া ভিউয়ার (নতুন আগে)। লগ UI থেকে বদলানো বা মোছা যায় না (সব ডাটা মুছলেই শুধু মুছে যায়)। অডিট রেকর্ড লোকাল-শুধু, সিঙ্ক হয় না (পেমেন্ট প্রুফের মতো)।
- **Q4 — সকালের সারাংশ (Dashboard-এর ওপরে):** "সকালের সারাংশ" — আজ কাদের দিকে নজর দিতে হবে (ব্যালান্স $5-এর নিচে, Due, খরচ থেমে আছে / আটকে আছে, পেসিং গড়বড়), কাকে আজ সতর্ক করতে হবে, কার কাছ থেকে টাকা তুলতে হবে — প্রত্যেকের পাশে এক চাপে WhatsApp বোতাম। আগের "Needs attention" তালিকার ওপরেই বানানো — দ্বিতীয় প্রতিদ্বন্দ্বী তালিকা নয়। সারাংশের লেখা কপি / WhatsApp-এ শেয়ার করা যায়।
- **W1 — "ক্যাম্পেইন চালু হয়েছে" টেমপ্লেট (৭ম WhatsApp টেমপ্লেট):** নতুন ক্যাম্পেইন/কাস্টমার যোগ হলে শেয়ারে এই টেমপ্লেট বেছে নেওয়া যায় — "আসসালামু আলাইকুম {name}, আপনার '{page}' পেইজের ক্যাম্পেইনটি চালু হয়েছে — {date} {time}।…" — তারিখ (dd/mm/yyyy) ও সময় ক্যাম্পেইনের তৈরির রেকর্ড থেকে আসে। Settings-এ টেমপ্লেটের তালিকা এখন ৭টি; MCP `update_setting`-এর allow-list-ও ৭টি টেমপ্লেটই জানে।
- **D1 — Drive ব্রিজ "Mumax-কে দেখাও" (Settings → Diagnostics):** ব্যবহারকারীর অনুমোদিত ফিচার — বোতাম চাপলেই শুধু (নিজে থেকে কিছু আপলোড হয় না) অ্যাপ তার নিজের Google Drive-এর দৃশ্যমান "CM Software" ফোল্ডারে দুটো ফাইল লেখে: `screen.png` (এই উইন্ডোর স্ক্রিনশট) ও `state.json` (বর্তমান ভিউ, অ্যাপ সংস্করণ, সেটিংস — কোনো সিক্রেট নয়, ফান্ড সারাংশ, প্রত্যেক কাস্টমারের ব্যালান্স, সিঙ্ক অবস্থা, সাম্প্রতিক অডিট এন্ট্রি, সময়)। কোনো ফাইলেই Firebase কনফিগ, টোকেন বা পাসওয়ার্ড থাকে না। Google লগইন থাকলেই চলে; না থাকলে সৎ বাংলা বার্তা ("Google লগইন করুন")। এজন্য Google সাইন-ইনে `drive.file` স্কোপ যোগ হয়েছে। ক্লাউড-Mumax-এর জন্য এটা শুধু-দেখা (read-only) — বোতাম চাপা বা সেটিংস বদলানো যায় না; PC থেকে নিয়ন্ত্রণের পথ আগের মতোই MCP।
- **Google লগইন ঠিক করা (৯ম কাজ — ব্যবহারকারী জানিয়েছেন 5 Dec 2026, Google বোতাম চাপলেই এরর আসত):** দুটো আসল বাগ পাওয়া গেছে ও ঠিক করা হয়েছে — (১) PC অ্যাপের `main.js` সব পপ-আপ বন্ধ করে দিত (`setWindowOpenHandler` deny), তাই Firebase-এর Google সাইন-ইন উইন্ডোই খুলত না; এখন শুধু Firebase-এর auth handler (`https://*.firebaseapp.com/__/auth/handler`) পপ-আপ হিসেবে খুলতে দেওয়া হয়, অন্য কোনো সাইটের পপ-আপ আগের মতোই বন্ধ, আর পপ-আপ উইন্ডোতে Node/preload নেই। (২) একই Gmail-এ আগে email/password অ্যাকাউন্ট থাকলে শুধু এরর বার্তা দেখানো হতো — এখন লিঙ্ক করা যায়: Google চাপার পর ইমেইল+পাসওয়ার্ডে লগইন করলেই Google একই অ্যাকাউন্টের সঙ্গে নিজে থেকে লিঙ্ক হয়ে যায় (ধরে রাখা credential দিয়ে; credential শুধু মেমরিতে থাকে), অথবা লগইন করা থাকলে Settings → অ্যাকাউন্ট → "Google দিয়ে লিঙ্ক করুন"। লিঙ্কের পর Google সাইন-ইন একই uid-এ ফেরে, ডাটা একই থাকে। OAuth consent screen Testing মোডে থাকলে শুধু Test users-রাই সাইন-ইন করতে পারে — SYNC-SETUP.md-এ বাংলায় ধাপ আছে (Test users-এ Gmail যোগ করা বা অ্যাপ Publish করা); এটা প্রজেক্ট মালিককে Console-এ করতে হয়। Firebase-এ Google provider আগেই চালু ছিল (16:33 যাচাই করা) — সমস্যাটা অ্যাপের দিকেই ছিল।

### যাচাই (Verification)

- **টেস্ট:** `npm test` — ১২টি স্যুটই পাস (core, i18n ৬০৬টি কি en+bn, sync ডলার-কেনা/pull-first/audit-exclusion, audit, report H1+Q4, spend-import, receipt, firebase-auth, auth-gate Google লগইন + লিঙ্কিং, proof, mcp ৮ টুল, drive-updater)।
- **Google লগইন ঠিক করা — যাচাই:** headless Electron smoke-এ লাইভ — Firebase auth-handler পপ-আপ খোলে (`firebaseapp.com/__/auth/handler` টার্গেট দেখা গেছে), `example.com` পপ-আপ বন্ধ থাকে; account-exists এররে গেটে লিঙ্ক-নির্দেশনা দেখায় + ইমেইল prefill হয়, তারপর ইমেইল+পাসওয়ার্ড লগইনে ধরে রাখা credential দিয়ে auto-link হয় (linked toast); Settings-এ "Google দিয়ে লিঙ্ক করুন" বোতাম কাজ করে। unit টেস্টে প্রতিটি Firebase auth এরর কোড → বাংলা বার্তার ম্যাপিং আছে। আসল Google অ্যাকাউন্ট দিয়ে লাইভ সাইন-ইন VM থেকে করা যায় না — ব্যবহারকারীকে PC-তে যাচাই করতে হবে।
- **Smoke (headless Electron, 0 console error):** About 2.3.0; ৭ টেমপ্লেট (tSt সহ); রিপোর্ট সময় 12:00; ব্রিজ বোতাম লগইন ছাড়া সৎ বার্তা দেয়; সকালের সারাংশে Low Bala; দৈনিক রিপোর্টে ৩ কাস্টমার + WhatsApp বোতাম; ফান্ডে ওজনযুক্ত গড় ৳135 (100$@130 + 100$@140); রসিদে ৳1,23,456 / $696.42 / গড় ৳135; ফোন 390/360-এ overflow নেই; স্টিকি নাম কলাম পাস (tx + customers, scrollLeft 250); Settings-এ About উপরে / Delete-all নিচে; পিল "🔑 লগইন প্রয়োজন" বনাম অ্যাকাউন্ট লাইন "অফলাইনে লগইন আছে…"। লাইভ MCP stdio — ৮ টুল, `get_screen_image`-এ আসল PNG ২৮৮,২২৩ বাইট, `go_to_view` settings, theme dark ডাটা+UI-তে, baseRate প্রত্যাখ্যাত, `templates.started` গৃহীত, audit.log-এ MCP লেখা আছে। আসল ব্যবহারকারীর data.json অপরিবর্তিত (SHA-256 `a2d2cc8a…e9325`)।
- **Windows:** `npm run dist` (electron-builder) — Setup.exe 85,887,459 বাইট + Portable 85,603,671 বাইট, দুটোই PE32 Nullsoft Installer; NSIS যাচাই — ভেতরে uninstaller PE ব্লক 234,938 বাইট + 7z পেলোড ব্লক 85,187,264 বাইট। app.asar-এ package.json 2.3.0 + নতুন মডিউল (report.js, spend-import.js, receipt.js, audit.js) + Google লগইন ঠিক করার কোড (linkWithGoogle, authLinkGoogle, firebaseapp allow-list) আছে; `mcp-server.js` app.asar.unpacked-এ আছে। Windows zip 121,846,713 বাইট, `unzip -t` পরিষ্কার। **নোট:** wine32 এই VM-এ ইনস্টল করা যায়নি (i386 multiarch resolver ভাঙে) — তাই electron-builder-এর wine ধাপের বদলে স্থানীয় `UninstallerReader` দিয়ে স্টাব থেকে uninstaller বের করা হয়েছে (node_modules-এ শুধু বিল্ড-টুল প্যাচ, অ্যাপে নয়; uninstaller-এর বাইট WriteUninstaller-এর লেখা বাইটের সঙ্গে একই)।
- **APK:** `aapt2 dump badging` — package `com.digibhai.campaignmanager`, versionCode **11**, versionName **2.3.0**, sdkVersion 29, targetSdk 34, label "CM Software"। `zipalign -c` পাস, `unzip -t` পরিষ্কার। `apksigner verify --print-certs` পাস — সার্টিফিকেট SHA-256 `a007c3e0102db7b0b48ac570be6a327d8d76b183a79c7d3894589a0fce69c9d0` (v2.1.2/v2.1.3/v2.1.4/v2.2.0/v2.2.1/v2.2.2-এর সঙ্গে মিলেছে — v2.1.4 / v2.2.0 / v2.2.1 / v2.2.2-এর উপরে সরাসরি ইনস্টল হবে)। `resources.arsc` v2.1.4-এর সঙ্গে বাইটে বাইটে এক (SHA-256 `d86a848c…88e8e`)। **দুটো কনফিগ ফাইলই আছে ও হুবহু ঠিক:** `assets/capacitor.config.json` ১৯৪ বাইট SHA-256 `68908c7c…7906` = v2.1.4-এর সঙ্গে এক; `assets/capacitor.plugins.json` ৩ বাইট SHA-256 `37517e5f…b570` = v2.1.4-এর সঙ্গে এক। R-ID যাচাই — **০ missing**। classes4.dex নতুন কম্পাইল — ভেতরে `error.html?v=2.3.0` আছে। `assets/public/app.js`-এ Google লগইন ঠিক করার কোড আছে (cap sync ফিক্সের পরে আবার চালানো হয়েছে)।
- **FULL REVIEW (audit230.js, headless Electron, ১০৫টি যাচাই, ০ console error, ২৬টি স্ক্রিনশট):** লগইন গেট (Google বোতাম, ইমেইল+পাসওয়ার্ড ফর্ম, ড্যাশবোর্ড লুকানো, mock লগইনে গেট খোলে, পিল "🔑 লগইন প্রয়োজন") ✓; ড্যাশবোর্ড + সকালের সারাংশ (Low Bala, কপি/শেয়ার) ✓; কাস্টমার (৩ জন, name-col th:1 td:3) ✓; লেনদেন (টেবিল, %, তারিখ, spend/balance/note মডাল, ফিল্টার, নতুন ফর্ম + প্রুফ) ✓; ফান্ড + কেনার লগ (newPurchase, CSV import/template, গড় ৳135, লাইন "100.00 130 ৳13,000") ✓; রিপোর্ট + ১২:০০ দৈনিক রিপোর্ট (gen/copy, Rahim + Low Bala + WhatsApp) ✓; Settings — ৭ টেমপ্লেট (tSt সহ), রিপোর্ট সময় 12:00, ব্রিজ বোতাম, লিঙ্ক বোতাম, MCP টগল "MCP বন্ধ করুন" (চালু) + স্ট্যাটাস "চলছে", অ্যাকাউন্ট লাইন, Drive ব্যাকআপ বোতাম, আপডেটার বোতাম, ডিভাইস, ডায়াগনস্টিক, About উপরে / Delete-all নিচে ✓; রসিদ মডাল (৳1,23,456 / $696.42 / গড় ৳135) ✓; i18n EN-এ raw key নেই, BN-এ ফিরে আসে ✓; ফোন 390/360 + ডেস্কটপ 1280 — কোথাও overflow নেই ✓; লাইভ MCP stdio — ৮ টুল, `get_screen_image`-এ আসল PNG (১০৪,৭৭১ অক্ষর), `go_to_view` settings, `update_setting` theme dark, baseRate প্রত্যাখ্যাত, `add_customer` CUST-004 তৈরি, `add_daily_spend` সঠিকভাবে এরর দিয়েছে (নতুন কাস্টমারের Running লেনদেন নেই) ✓। **পর্যবেক্ষণ (বাগ নয়):** (১) Electron-এ সাধারণ `#auditSection` রেন্ডার হয় না — শুধু `#mcpAuditList` (v2.2.2-এও তাই ছিল); (২) Settings পাতায় MCP টুলের নামগুলো লেখা থাকে না (টুলগুলো stdio-তে লাইভ যাচাই করা হয়েছে); (৩) স্টিকি-কলাম প্রোব audit হাতে-ধরা স্ক্রিপ্টে `{}` ফেরায় (awaitPromise অভাব) — স্টিকি আচরণ smoke-এ লাইভ যাচাই করা হয়েছে (scrollLeft 250-এ নাম আটকে থাকে, % ঢাকা পড়ে না)। **আপডেটার:** VM-এর Electron-এ চেক ব্যর্থ হয় (network এরর — VM-এর ইন্টারনেট প্রক্সি দিয়ে যায়, Electron তা ব্যবহার করে না; drive-updater ইউনিট টেস্ট মক fetch-এ পাস)। এছাড়া GitHub রিপোটি **PRIVATE** — তাই unauthenticated updater fetch এমনিতেও 404 পাবে; এটা v2.2.2 থেকেই আগের ডিজাইন-সীমা, v2.3.0-এর রিগ্রেশন নয় (ঠিক করতে টোকেন লাগবে বা রিপো public করতে হবে — এই বিল্ডের সীমানার বাইরে)।
- **লাইভ যাচাই হয়নি (ব্যবহারকারীকে করতে হবে):** আসল ফোনে APK ইনস্টল করে খুলে দেখা; আসল Google অ্যাকাউন্ট দিয়ে সাইন-ইন (account-exists কেসসহ); PC-তে Setup.exe চালিয়ে আসল ইনস্টল/আনইনস্টল; আসল Firebase-এ দুই দিকের সিঙ্ক; লাইভ Drive লেখা; PC-Muse থেকে লাইভ MCP সংযোগ।

---

## v2.2.2 — MCP সম্প্রসারণ: Muse অ্যাপের পেজ দেখতে ও নিরাপদ সেটিংস বদলাতে পারবে + স্টিকি নাম কলাম + অ্যাকাউন্ট-লাইন ঠিক করা (5 Dec 2026)

**আগের সংস্করণ:** v2.2.1। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)। **সংস্করণ সর্বত্র:** 2.2.2 / Android versionCode 10।

### নতুন (MCP সম্প্রসারণ — আগের ৪টি টুল আগের মতোই আছে)

- **৮টি টুল** (আগে ৪টি): নতুন ৪টি —
  - `get_app_state` — শুধু পড়া: বর্তমান ভিউ, সব সেটিংস, ফান্ড সারাংশ, প্রত্যেক কাস্টমারের ব্যালান্স, সিঙ্ক অবস্থা, এই ডিভাইস, WhatsApp টেমপ্লেট, MCP অবস্থা। কোনো সিক্রেট (Firebase কনফিগ, টোকেন, পাসওয়ার্ড) কখনো ফেরে না।
  - `get_screen_image` — অ্যাপের বর্তমান উইন্ডোর স্ক্রিনশট (PNG, MCP image content) — সংযুক্ত Muse পেজের লেআউট সত্যিই দেখতে পারে। Electron-চালিত MCP ইনস্ট্যান্স main-কে IPC দিয়ে `capturePage()` চালায়; standalone ইনস্ট্যান্স লোকাল ফাইল-জোড়া (`mcp-cmd-request.json` / `mcp-cmd-response.json`) দিয়ে অ্যাপকে জিজ্ঞেস করে। অ্যাপ না চললে স্পষ্ট error ফেরে — crash নয়।
  - `go_to_view` — অ্যাপকে নির্দিষ্ট ভিউতে নিয়ে যায় (dashboard, customers, tx, fund, reports, settings); ভুল নাম দিলে error; নতুন ভিউ + সংক্ষিপ্ত অবস্থা ফেরে।
  - `update_setting` — শুধু নিরাপদ সেটিংস: ভাষা (bn/en), থিম (light/dark/system), lowBalanceUsd, lowFundUsd, marginPct (০–৯৯), ownerName, আর ৬টি WhatsApp টেমপ্লেট। **সবসময় নিষিদ্ধ:** baseRate (ডলার রেট), ফান্ড-সম্পর্কিত যেকোনো কিছু, mcpEnabled, যেকোনো মোছা — এগুলো হাতে অ্যাপেই বদলাতে হবে। প্রতিটি সফল বদল audit.log-এ যায়, আর পরের সাধারণ সিঙ্কেই সেটিংস ক্লাউডে যায় (trySync সেটিংস হুবহু push করে — outbox-এ 'settings' যোগ করা হয় না, কারণ pruneOutbox সেটা array ধরে নিয়ে crash করত)।
- Settings-এর MCP অংশে নতুন টুলগুলোর বর্ণনা যোগ করা হয়েছে (EN + BN) — MCP আগের মতোই ঐচ্ছিক, opt-in, ডিফল্টে বন্ধ; অ্যাপ MCP ছাড়া পুরোপুরি চলে।

### ঠিক করা হয়েছে (Fixed)

- **Settings-এর অ্যাকাউন্ট লাইন বনাম পিল (v2.2.0 অডিটের #১):** অফলাইন/ফ্ল্যাগ-শুধু অবস্থায় লাইনটি "লগইন হয়েছে ✔ — সিঙ্ক চালু আছে" বলত, অথচ পিল বলত "🔑 লগইন প্রয়োজন"। এখন লাইনটি পিলের মতোই লাইভ Firebase ব্যবহারকারী দেখে (`authStatusText()` — syncAdapter থাকলেই "সিঙ্ক চালু আছে", লোকাল ফ্ল্যাগে খোলা থাকলে "অফলাইনে লগইন আছে — ইন্টারনেট ফিরলে সিঙ্ক চালু হবে।", লগইন না থাকলে "লগইন করা হয়নি")। লাইনটি updateSyncPill()-এর সঙ্গে একই সময়ে আপডেট হয় — পিল আর লাইন কখনো আলাদা কথা বলতে পারবে না।
- **স্টিকি নাম কলাম (ব্যবহারকারীর অনুরোধ, v2.2.0-এর লাইভ PC স্ক্রিনশট থেকে):** Transactions টেবিলে Actions কলাম ডানে sticky ছিল, কিন্তু কাস্টমারের নাম স্ক্রল করে হারিয়ে যেত। এখন নাম কলামটাও বামে sticky (`position: sticky; left: 0`) — অস্বচ্ছ ব্যাকগ্রাউন্ড (স্ক্রল করা কনটেন্ট কখনো ভেতর দিয়ে দেখা যায় না), ডান কিনারায় হালকা সীমানা, হেডার সেলের z-index সবচেয়ে বেশি (sticky-top + sticky-left দুটোই)। Customers টেবিলেও একই প্যাটার্ন। ফোনের কার্ড লেআউট (≤820px) টেবিল নয় — সেটা ছোঁয়া হয়নি।

### যাচাই (Verification)

- `npm test` পাস — ৮টি স্যুট: core, i18n (৪৯৮ keys EN+BN), sync (normal-path + pull-first), firebase-auth OK, auth-gate OK, proof, mcp (লাইভ stdio ট্রান্সক্রিপ্টসহ), drive-updater OK।
- টেস্টে ধরা বাগ, ঠিক করা হয়েছে: `update_setting`-এর audit এন্ট্রিতে `args: { changed }` লেখা ছিল — `changed` নামে কোনো ভেরিয়েবল নেই, তাই প্রতিটি সফল `update_setting` ReferenceError-এ ভাঙত (ডাটা বদলানোর আগেই)। ঠিক করা হয়েছে: `args: { changed: changes }` (mcp-server.js:641)। এছাড়া Phase 1 কোডে আর কোনো বদল নেই।
- Headless Electron smoke (`scratch/apk222/smoke222.js`): desktop 1280×800 + ফোন 390×844/360 — **0 console errors**; About-এ "সংস্করণ 2.2.2", About সবার ওপরে, সব ডাটা মুছুন একদম নিচে। **ফ্ল্যাগ-শুধু অবস্থা:** পিল "🔑 লগইন প্রয়োজন", Settings অ্যাকাউন্ট লাইন "অফলাইনে লগইন আছে — ইন্টারনেট ফিরলে সিঙ্ক চালু হবে।" — কখনো "সিঙ্ক চালু আছে" নয়। **স্টিকি নাম কলাম:** 900px-এ Transactions টেবিল scrollLeft=250-এ নাম th/td-র বাম কিনারা wrapper-এর বাম কিনারায় (275 বনাম 274), মাঝের কলাম ২৫০px সরে গেছে, % মান (17%) নাম কলামের নিচে ঢাকা পড়েনি; Customers টেবিলেও একই। **লাইভ MCP (চলমান অ্যাপের বিরুদ্ধে, ৮টি টুল):** get_screen_image আসল PNG (287,993 বাইট, magic 89 50 4E 47); go_to_view settings — screen-state.json-এর view settings হয়েছে; update_setting theme dark data.json-এ ও রিলোডের পর UI-তে (dataset.theme dark) প্রযোজ্য হয়েছে; update_setting baseRate স্পষ্ট error-সহ প্রত্যাখ্যাত, ডাটা বদলায়নি।
- **APK:** `aapt2 dump badging` — package `com.digibhai.campaignmanager`, versionCode **10**, versionName **2.2.2**, sdkVersion 29, targetSdk 34, label "CM Software"। `zipalign -c` পাস, `unzip -t` পরিষ্কার। `apksigner verify --print-certs` পাস — সার্টিফিকেট SHA-256 `a007c3e0102db7b0b48ac570be6a327d8d76b183a79c7d3894589a0fce69c9d0` (v2.1.2/v2.1.3/v2.1.4/v2.2.0/v2.2.1-এর সঙ্গে মিলেছে — v2.1.4 / v2.2.0 / v2.2.1-এর উপরে সরাসরি ইনস্টল হবে)। `resources.arsc` v2.1.4-এর সঙ্গে বাইটে বাইটে এক (SHA-256 `d86a848c…88e8e`)। **দুটো কনফিগ ফাইলই আছে ও হুবহু ঠিক:** `assets/capacitor.config.json` ১৯৪ বাইট SHA-256 `68908c7c…7906` = v2.1.4-এর সঙ্গে এক; `assets/capacitor.plugins.json` ৩ বাইট SHA-256 `37517e5f…b570` = v2.1.4-এর সঙ্গে এক। R-ID যাচাই — dex-এর ৩২টি আসল রিসোর্স রেফারেন্স সবই arsc-তে আছে, **০ missing**। প্যাকেজ করা ১৩টি `src/` ফাইলের SHA-256 রিপোর সোর্সের সঙ্গে মিলেছে। classes4.dex-এ `error.html?v=2.2.2` আছে।
- **Windows:** Setup.exe PE32 Nullsoft Installer, ৮৫,৮৬৩,৫৮২ বাইট, SHA-256 `e858783e…d412e`; Portable PE32 Nullsoft Installer, ৮৫,৫৭৯,৮৮০ বাইট, SHA-256 `de3e5206…f2974f9d`। Setup.exe-র NSIS ডাটায় uninstaller PE ব্লক ২৩৪,৮৯২ বাইট (বের করা ফাইলের আকারের সঙ্গে হুবহু মিল) ও ৭z পেলোড ৮৫,১৬৩,৪৭২ বাইট। win-unpacked-এর `resources/app.asar`-এ `package.json` সংস্করণ 2.2.2, `src/app.js`-এ 2.2.2 (৫ বার), `mcp-server.js` + `src/core.js` `app.asar.unpacked`-এ আছে। Windows zip ১২১,৮১৪,৮২৮ বাইট, `unzip -t` পরিষ্কার।
- **রিলিজ:** GitHub Release v2.2.2 — https://github.com/rifat877665-beep/campaign-management-software-by-digi-bhai/releases/tag/v2.2.2 — ৬টি asset-ই আছে (APK + Setup.exe + Portable + Windows zip + source zip + INSTALL-BINARIES.md)। `gh release download` দিয়ে নামানো APK-র SHA-256 `bdbfa24d…dd37` = লোকাল ফাইলের সঙ্গে হুবহু মিলেছে।
- **নোট — package.json দুর্ঘটনা ও ঠিক করা:** যাচাইয়ের সময় `asar extract-file` দিয়ে app.asar-এর ভেতরের package.json দেখতে গিয়ে ধরা পড়ে যে এই কমান্ডটি ফাইলটি stdout-এ না দিয়ে বর্তমান ফোল্ডারে `package.json` নামে লিখে দেয় — তাতে রিপোর আসল package.json (scripts + build কনফিগসহ) app.asar-এর ছাঁটা সংস্করণ দিয়ে ওভাররাইট হয়ে গিয়েছিল, আর সেই অবস্থাতেই প্রথম কমিট (348a97a) হয়ে যায়। ধরা পড়ার পর package.json আগের পূর্ণ সংস্করণে ফেরানো হয়েছে (v2.2.1 থেকে পার্থক্য শুধু version লাইন 2.2.2), `npm test` আবার পুরো পাস করেছে, আর রিলিজের source zip-টি এই Verification-সহ চূড়ান্ত গাছ থেকে আবার বানিয়ে প্রতিস্থাপন করা হয়েছে (SHA-256 INSTALL-BINARIES.md-এ; INSTALL-BINARIES.md-ও সেই অনুযায়ী আপডেট করে আবার আপলোড করা হয়েছে)। APK / Setup.exe / Portable / Windows zip বাইনারিগুলো এই ঘটনায় আক্রান্ত হয়নি — সেগুলো ছাঁটাইয়ের আগেই ঠিক package.json দিয়ে বানানো হয়েছিল, আর app.asar-এর ভেতরের ছাঁটা package.json electron-builder-এর স্বাভাবিক আচরণ (প্যাকেজ করা অ্যাপে scripts/build থাকে না)। **সতর্কতা (ভবিষ্যতের জন্য): `asar extract-file` কখনো রিপো ফোল্ডারে চালানো যাবে না — সবসময় খালি স্ক্র্যাচ ফোল্ডারে `asar extract` (পুরো) ব্যবহার করতে হবে।**
- **লাইভ যাচাই হয়নি (ব্যবহারকারীকে করতে হবে):** আসল ফোনে APK ইনস্টল করে খুলে দেখা (এটাই এই রিলিজের মূল পরীক্ষা); আসল Firebase-এ দুই দিকের সিঙ্ক; PC-তে Setup.exe চালিয়ে আসল ইনস্টল।

---

## v2.2.1 — APK ত্রুটি ঠিক করা: Capacitor কনফিগ ফাইল ফেরানো (5 Dec 2026)

**আগের সংস্করণ:** v2.2.0। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)। **সংস্করণ সর্বত্র:** 2.2.1 / Android versionCode 9।

### ঠিক করা হয়েছে (Fixed)

- **APK-তে Capacitor কনফিগ ফাইল ছিল না (v2.2.0-এর ত্রুটি):** v2.2.0-এর APK বানানোর সময় `assets/capacitor.config.json` ও `assets/capacitor.plugins.json` প্যাকেজে ঢোকেনি — দুটো ফাইলই v2.1.4-এর APK-তে ছিল। Capacitor এই কনফিগ ছাড়া WebView ঠিকমতো চালাতে পারে না, তাই v2.2.0-এর APK ফোনে "There was a problem parsing the package" দেখাচ্ছিল। v2.2.1-এ দুটো ফাইলই আগের মতো করে প্যাকেজ করা হয়েছে (কনফিগের বিষয়বস্তু v2.1.4-এর সঙ্গে হুবহু এক — `{"appId":"com.digibhai.campaignmanager","appName":"CM Software","backgroundColor":"#0a1e5b","server":{"androidScheme":"https","errorPath":"error.html"},"webDir":"src"}`, plugins `[]`)।
- **ডেলিভারি:** v2.2.0-এর APK চ্যাট/Drive লিংক দিয়ে ফোনে পুরো পৌঁছাচ্ছিল না (ডাউনলোড মাঝপথে কেটে যাচ্ছিল) — তাই v2.2.1 সরাসরি **GitHub Release** থেকে দেওয়া হচ্ছে, যেখান থেকে আগের সংস্করণগুলো ঠিকমতো ফোনে পৌঁছেছিল।
- এছাড়া আর কোনো বদল নেই — v2.2.0-এর সব ফিচার (UI, ফোন রিডিজাইন, লগইন গেট, Google লগইন, ডিভাইস, MCP, Drive ব্যাকআপ, আপডেটার) হুবহু একই আছে।

### যাচাই (Verification)

- `npm test` পাস (core, i18n ৪৯৫ keys, sync, firebase-auth, auth-gate, proof, mcp — লাইভ stdio ট্রান্সক্রিপ্টসহ, drive-updater)।
- Headless Electron smoke (`scratch/apk221/smoke221.js`): desktop 1280×800 + ফোন 390×844 — **0 console errors**; About-এ "সংস্করণ 2.2.1", About সবার ওপরে, সব ডাটা মুছুন একদম নিচে।
- **APK:** `aapt2 dump badging` — package `com.digibhai.campaignmanager`, versionCode **9**, versionName **2.2.1**, sdkVersion 29, targetSdk 34, label "CM Software"। `zipalign -c` পাস, `unzip -t` পরিষ্কার। `apksigner verify --print-certs` পাস — সার্টিফিকেট SHA-256 `a007c3e0102db7b0b48ac570be6a327d8d76b183a79c7d3894589a0fce69c9d0` (v2.1.2/v2.1.3/v2.1.4/v2.2.0-এর সঙ্গে মিলেছে — v2.1.4 / v2.2.0-এর উপরে সরাসরি ইনস্টল হবে)। `resources.arsc` v2.1.4-এর সঙ্গে বাইটে বাইটে এক (SHA-256 `d86a848c…e8e`)। **দুটো কনফিগ ফাইলই আছে ও হুবহু ঠিক:** `assets/capacitor.config.json` ১৯৪ বাইট SHA-256 `68908c7c…7906` = v2.1.4-এর সঙ্গে এক; `assets/capacitor.plugins.json` ৩ বাইট SHA-256 `37517e5f…b570` = v2.1.4-এর সঙ্গে এক। R-ID যাচাই — dex-এর ৩২টি আসল রিসোর্স রেফারেন্স সবই arsc-তে আছে, **০ missing**। প্যাকেজ করা ১৩টি `src/` ফাইলের SHA-256 রিপোর সোর্সের সঙ্গে মিলেছে।
- **Windows:** Setup.exe PE32 Nullsoft Installer, ৮৫,৮৫৯,৩০০ বাইট, SHA-256 `b4352a27…ee353`; Portable PE32 Nullsoft Installer, ৮৫,৫৭৫,৫৮৮ বাইট, SHA-256 `7ae18dc8…504aa`। Setup.exe-র NSIS ডাটায় uninstaller PE ব্লক ২৩৪,৮৯৪ বাইট (বের করা ফাইলের আকারের সঙ্গে হুবহু মিল) ও ৭z পেলোড ৮৫,১৫৯,১৮৩ বাইট। win-unpacked-এর `resources/app.asar`-এ `package.json` সংস্করণ 2.2.1, `src/app.js` ও `src/index.html`-এ 2.2.1; `mcp-server.js` + `src/core.js` `app.asar.unpacked`-এ আছে। Windows zip ১২১,৮০৯,৭৬৮ বাইট, `unzip -t` পরিষ্কার।
- **লাইভ যাচাই হয়নি (ব্যবহারকারীকে করতে হবে):** আসল ফোনে APK ইনস্টল করে খুলে দেখা (এটাই এই রিলিজের মূল পরীক্ষা); আসল Firebase-এ দুই দিকের সিঙ্ক; PC-তে Setup.exe চালিয়ে আসল ইনস্টল।

### বিল্ড নোট — Windows (ভবিষ্যতের বিল্ডের জন্য, v2.2.0-এর পদ্ধতির সঙ্গে পার্থক্য)

- electron-builder প্রথমে BUILD_UNINSTALLER মোডে makensis চালিয়ে একটা ছোট স্টাব ইনস্টলার (`dist/Setup-*.exe`, ~৩২১ KB) বানায় — এর `.onInit` রানটাইমে uninstaller লেখে। তারপর `execWine(installerPath)` দিয়ে স্টাবটি wine-এ চালিয়ে uninstaller ফাইলটি তৈরি করার কথা — কিন্তু **আসল wine নেই, শুধু shim** (exit 0 করে, কিছু চালায় না), তাই uninstaller ফাইল কখনো তৈরি হয় না। প্রথম `npm run dist` তাই মূল makensis-এ `File: ".../__uninstaller-...exe" -> no files found` দিয়ে ব্যর্থ হয় — এটা স্বাভাবিক, ভয় পাওয়ার কিছু নেই।
- **সমাধান (v2.2.1-এ প্রমাণিত):** (১) স্টাব থেকে electron-builder-এর নিজের `UninstallerReader` (pure-JS, `app-builder-lib/.../nsisUtil.js`, `UninstallerReader.exec(stubPath, outPath)`) দিয়ে uninstaller বের করুন — v2.2.1-এ ২৩৪,৮৯৪ বাইট, MZ হেডারসহ বৈধ PE। (২) বের করা ফাইলটি **তিন জায়গায়** রাখুন: `dist/__uninstaller-nsis-….exe` (সই/মুছে ফেলার ধাপের জন্য) **এবং** makensis-এর cwd (`node_modules/app-builder-lib/templates/nsis/`) **এবং** প্রজেক্টের রুট — শেষ দুটোতে ফাইলের নাম হবে ব্যাকস্ল্যাশসহ আসল Windows পাথটি (`Z:\home\hatch\workspace\goals\…\dist\__uninstaller-nsis-….exe` — একটাই ফাইল, নামের মধ্যে ব্যাকস্ল্যাশ)। কারণ: electron-builder `UNINSTALLER_OUT_FILE`-এ `Z:\…` পাথ দেয়, আর **নেটিভ Linux makensis `Z:` পাথ একদমই বোঝে না** (পরীক্ষা করা: `File "Z:\…"` সবসময় "no files found") — কিন্তু cwd-তে ব্যাকস্ল্যাশ-নামের ফাইল থাকলে সেটাকে আপেক্ষিক পাথ হিসেবে পেয়ে যায়। Node-র শেষের `unlink(Z:…)` প্রজেক্ট রুটের ব্যাকস্ল্যাশ-নামের ফাইলটি মোছে। (৩) আবার `npm run dist` চালান (wine shim PATH-এ রেখে) — এবার সফল হয় (EXIT=0)। বিল্ডের পর templates ও প্রজেক্ট রুটের ব্যাকস্ল্যাশ-নামের ফাইল দুটো মুছে ফেলুন।

---

## v2.2.0 — সম্মিলিত রিলিজ: UI + ফোন রিডিজাইন + লগইন গেট + Google লগইন + ডিভাইস + MCP + Drive ব্যাকআপ + আপডেটার (5 Dec 2026)

**আগের সংস্করণ:** v2.1.4। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)। **সংস্করণ সর্বত্র:** 2.2.0 / Android versionCode 8। নিচের Phase B–E-এর সব কাজ এই এক রিলিজে — প্রতিটি ফেজের বিস্তারিত তার নিজের অংশে (নিচে) আছে।

### এই রিলিজে নতুন কী (সব ফেজ একসাথে)

- **Phase A — UI quick wins:** এই রিলিজের প্রথম ধাপ (v2.1.4-এর ওপরে); আলাদা চেঞ্জলগ অংশ লেখা হয়নি, এর বদলগুলো v2.2.0 গাছেই আছে।
- **Phase B — ফোন রিডিজাইন:** ≤820px-এ টেবিল নেই, সব কার্ড; Topbar ৫৬px + bottom nav ৬০px; Dashboard পুনর্গঠন (KPI → নজর দিন → অ্যাড ফান্ড → রেট → সাম্প্রতিক লেনদেন); Settings ব্যবহারকারীর ক্রমে (About সবার ওপরে, সব ডাটা মুছুন একদম নিচে); মডাল bottom sheet; পেমেন্ট প্রুফ 📎 (local-only v1 — কখনো সিঙ্ক হয় না, কখনো ব্যাকআপে যায় না)।
- **Phase C — লগইন গেট + Google লগইন + ডিভাইস তালিকা:** অ্যাপ খুললেই পূর্ণ-পর্দার গেট (ইমেইল+পাসওয়ার্ড + Google বোতাম); একবার লগইন করলে ডিভাইস মনে রাখে — অফলাইনেও চলে; PC-তে `signInWithPopup`, ফোনে `signInWithRedirect`; Settings-এ ডিভাইস তালিকা (নাম/প্ল্যাটফর্ম/শেষ দেখা, "এই ডিভাইস" চিহ্ন) ও অন্য ডিভাইস সরানো (সরানো = শুধু সাইন-আউট, লোকাল ডাটা মোছা হয় না)।
- **Phase D — লোকাল MCP সার্ভার (Muse-only, opt-in, ডিফল্ট OFF):** stdio ONLY (কোনো TCP/HTTP নয়); ঠিক ৪টি টুল (`get_client_spend`, `add_daily_spend`, `add_customer`, `get_screen_state`); ফান্ড কখনো টুল দিয়ে লেখা/পড়া যায় না; কোনো গোপন কিছু (Firebase কনফিগ, টোকেন, পাসওয়ার্ড) টুল আউটপুটে যায় না; প্রতিটি লেখা `audit.log`-এ; Settings-এ MCP বাক্স (টগল, স্ট্যাটাস, সংযোগের JSON, অডিট ভিউয়ার)। **সংযোগের নোট:** Settings-এর JSON ব্লকে কমান্ড `node`, আর্গুমেন্টে `mcp-server.js`-এর আসল path — তাই ব্যবহারকারীর Muse যে PC-তে চলে, সেখানে **Node.js ইনস্টল থাকতে হবে ও PATH-এ থাকতে হবে**; না থাকলে Muse সার্ভার চালাতে পারবে না ("`node` not found")। ফোনে MCP পাওয়া যায় না।
- **Phase E — Google Drive ব্যাকআপ + ইন-অ্যাপ আপডেটার:** শুধু লুকানো appDataFolder, শুধু `drive.appdata` স্কোপ; একটাই ফাইল `cm-software-backup.json` (overwrite); হাতে ব্যাকআপ/রিস্টোর/দেখুন + স্বয়ংক্রিয় ব্যাকআপ টগল (সফল সিঙ্কের পর ১ ঘণ্টায় সর্বোচ্চ ১ বার); টোকেনের মেয়াদ ~১ ঘণ্টা — 401 এলে বাংলায় আবার Google দিয়ে সাইন-ইন করতে বলা হয়। আপডেটার: শুধু চাপ দিলে GitHub Releases দেখে (কখনো স্বয়ংক্রিয় নয়); PC-তে মিলে যাওয়া `Setup-*.exe` Downloads-এ নামে, তারপর ইনস্টলার চালানো যায়; ফোনে `.apk` Downloads-এ নামে, ফাইল ম্যানেজারে ট্যাপ করে ইনস্টল করতে হয় (এক ট্যাপে নয়)।

### ইনস্টল — v2.1.4-এর উপরে সরাসরি (আনইনস্টল নয়)

- **APK:** একই সাইনিং কি (সার্টিফিকেট SHA-256 `a007c3e0…c9d0`) — **v2.1.4 APK-এর উপরে সরাসরি ইনস্টল হবে**, ডেটা থাকবে; Firebase-এ লগইন করা থাকলে লগইন করলেই ডেটা ফিরে আসবে। (v2.1.0/v2.1.1 থেকে আপডেটে আগের মতোই আনইনস্টল লাগে — সেই সংস্করণগুলোর কি আলাদা ছিল।)
- **Windows:** Setup.exe পুরনো সংস্করণের ওপরে বসে; userData-র ডাটা থাকে। Portable/zip-ও আগের মতোই চলে।
- **সোর্স zip:** `git archive` (tracked ফাইল মাত্র, ১৯৭টি) — v2.1.4-এর zip-এর (২৭৭টি) চেয়ে ৮০টি কম, কারণ v2.1.4-এর zip-এ gitignore-করা `android/app/src/main/assets/public/` (cap sync-এর আউটপুট) ঢুকেছিল; সোর্স থেকে APK বানাতে `npx cap sync android` চালালেই ওই ফোল্ডার আবার তৈরি হয়।

### ⚠️ ব্যবহারকারীকে ১ মিনিটের কাজ করতে হবে (VM থেকে করা যায় না): Google লগইন চালু করা

Firebase Console → `digi-bhai-campaign` প্রজেক্ট → **Build > Authentication → Sign-in method → Google → Enable** → support email দিয়ে **Save**। চালু না থাকলে অ্যাপ ভাঙে না — Google বোতাম চাপলে বাংলায় জানিয়ে দেবে, ইমেইল+পাসওয়ার্ড লগইন তখনো চলবে। Drive ব্যাকআপের আলাদা কোনো সেটআপ লাগে না (Google চালু থাকলেই চলে); তবে Google এই অ্যাপ যাচাই না করা পর্যন্ত সাইন-ইনে "unverified app" সতর্কবার্তা দেখাতে পারে। বিস্তারিত: `SYNC-SETUP.md` ধাপ ৪খ/৪গ।

### বিল্ড নোট (ভবিষ্যতের বিল্ডের জন্য)

- **Windows (electron-builder 25.1.8):** VM রিস্টার্টে apt-ইনস্টল করা wine আবার মুছে গিয়েছিল; `wine64` একা ৩২-বিট NSIS স্টাব চালাতে পারে না (`syswow64/ntdll.dll` c0000135), আর `wine32` ইনস্টল ব্যর্থ হয় (আগের মতোই)। তাই এবার: (১) apt দিয়ে `wine` (9.0) ইনস্টল করা হয়েছিল — তবে অনুমোদন (approval) সময়মতো না পাওয়ায় সেটি আবার চাওয়া যাবে না, ব্যবহারকারীকে বলতে হবে; (২) আসল কাজটি wine ছাড়াই করা হয়েছে — electron-builder-এর নিজের `UninstallerReader` (pure-JS, `app-builder-lib/.../nsisUtil.js`) দিয়ে স্টাব ইনস্টলার থেকে `__uninstaller-…exe` (২৩৪,৯৪১ বাইট) বের করা হয়েছে, আর PATH-এ একটা ছোট `wine` shim (`scratch/apk220/bin/wine` — `--version`-এ `wine-9.0` বলে, বাকি সব কলে শুধু exit 0) বসিয়ে electron-builder-কে wine ধাপ পার করানো হয়েছে। ফলাফল যাচাই করা হয়েছে: Setup.exe-র NSIS ডাটায় ২৩৪,৯৪১ বাইটের uninstaller PE ব্লক আছে (বের করা ফাইলের আকারের সঙ্গে হুবহু মিল), ৭z পেলোড ৮৫,১৬০,৫৭৬ বাইট। নেটিভ Linux makensis 3.0.4.1 (electron-builder ক্যাশ) দিয়ে বানানো — apt makensis লাগেনি।
- **APK (হাতে, Gradle চলে না):** আগের মতোই — Gradle বিল্ডের `stableIds.txt` + মার্জ ম্যানিফেস্ট (শুধু versionCode 8 / versionName 2.2.0 / minSdk 29, লেবেল literal "CM Software") + মার্জ রিসোর্স (`flat/`, v2.1.4 থেকে নেওয়া — রিসোর্স বদলায়নি) দিয়ে `aapt2 link`; MainActivity `javac -encoding UTF-8` + `d8` (নতুন `classes4.dex`, `error.html?v=2.2.0`); dex ১/২/৩ v2.1.4 APK থেকে বাইটে বাইটে এক; `zipalign` + `apksigner` (একই keystore)। নতুন `resources.arsc` v2.1.4-এর সঙ্গে বাইটে বাইটে এক (SHA-256 `d86a848c…e8e`)। **কখনো পুরনো dex-এর সঙ্গে নতুন রিসোর্স জোড়া দেওয়া যাবে না** (v2.1.2-এর ক্র্যাশ বাগ)।
- **VM রিস্টার্টের সময় wine আবার মুছে গেছে** — Portable-কে wine-এ চালিয়ে যাচাই করা যায়নি (নিচে দেখুন)। `/tmp` ব্যবহার করা হয়নি — সব কাজের ফাইল `~/workspace/.build-tools/scratch/apk220/`-এ।

### যাচাই (Verification) — এই রিলিজ বিল্ডে

- `npm test` পাস (core, i18n ৪৯৫ keys, sync, firebase-auth, auth-gate, proof, mcp, drive-updater)।
- Headless Electron smoke (`scratch/apk220/smoke220final.js`, লগ `smoke220final.log`, ছবি `final-shots/`): desktop 1280×800, ফোন 390×844 ও 360px — **0 console errors**; (a) নতুন প্রোফাইলে লগইন গেট দেখায়, মূল UI লুকানো; (b) mock লগইনে (লোকাল ফ্ল্যাগ) পূর্ণ ইন্টারফেস খোলে; (c) ডেস্কটপে কাস্টমার টেবিল + Settings-এ MCP/Drive/Updater তিন বাক্সই আছে, About-এ সংস্করণ 2.2.0; (d) ফোনে টেবিল নেই (0টি), কার্ড লেআউট, কোনো horizontal overflow নেই (390 ও 360 দুটোতেই docScrollW == innerW), বড় অঙ্ক `$1,234.56` / `৳1,23,456 → $696.42` কাটা ছাড়াই দেখায়; (e) Settings-এ About সবার ওপরে (idx 3), সব ডাটা মুছুন একদম নিচে। ছবিগুলো নিজে পড়ে যাচাই করা হয়েছে (গেট, ড্যাশবোর্ড, ফোনের কাস্টমার/লেনদেন কার্ড, Settings)।
- **APK:** `aapt2 dump badging` — package `com.digibhai.campaignmanager`, versionCode 8, versionName 2.2.0, sdkVersion 29, targetSdk 34, label "CM Software"। R-ID যাচাই — dex-এর ৩২টি আসল রিসোর্স রেফারেন্স সবই arsc-তে আছে, **০ missing** (রেফারেন্সের সেট v2.1.4-এর সঙ্গে হুবহু এক)। `apksigner verify --print-certs` পাস — সার্টিফিকেট SHA-256 `a007c3e0102db7b0b48ac570be6a327d8d76b183a79c7d3894589a0fce69c9d0` (v2.1.2/v2.1.3/v2.1.4-এর সঙ্গে মিলেছে)। প্যাকেজ করা `src/app.js`/`sync.js`/`core.js`/`i18n.js`/`sync-firebase.js`/`drive-updater.js`/`proofs.js`/`store.js`/`styles.css`/`index.html`/`boot-diag.js`/`error.html`/`xlsxReader.js` — ১৩টি ফাইলেরই SHA-256 রিপোর সোর্সের সঙ্গে মিলেছে।
- **Windows:** Setup.exe PE32 Nullsoft Installer, ৮৫,৮৬০,৭৪৪ বাইট; Portable PE32 Nullsoft Installer, ৮৫,৫৭৬,৯৮২ বাইট; win-unpacked-এর `resources/app.asar`-এর ১৭টি মূল ফাইল রিপোর সঙ্গে বাইটে বাইটে মিলেছে (শুধু `package.json` আলাদা — electron-builder স্বাভাবিকভাবে `build` কনফিগ ছেঁটে দেয়, রানটাইম ফিল্ড অপরিবর্তিত); `mcp-server.js` + `src/core.js` `app.asar.unpacked`-এ আছে (plain node-এ চালানোর জন্য)।
- **লাইভ যাচাই হয়নি (ব্যবহারকারীকে করতে হবে):** আসল ফোনে APK খুলে দেখা; আসল Firebase-এ PC-তে রেজিস্টার + ফোনে লগইন করে দুই দিকের সিঙ্ক; আসল Google অ্যাকাউন্টে সাইন-ইন (Firebase Console-এ Google চালু করার পরে); আসল Drive-এ ব্যাকআপ/রিস্টোর ও টোকেন-মেয়াদের re-auth; ব্যবহারকারীর নিজের Muse দিয়ে Settings-এর JSON ব্লক পেস্ট করে MCP সংযোগ (Node PATH-এ থাকতে হবে); GitHub রিলিজ থেকে আপডেট দেখা/ডাউনলোড/ইনস্টল (PC-তে Setup.exe চালানো, ফোনে APK ট্যাপ করে ইনস্টল); PC-তে Setup.exe চালিয়ে আসল ইনস্টল + আনইনস্টলার। Portable-কে VM-এ wine দিয়ে চালানো যায়নি — বিল্ডের সময় ইনস্টল করা wine VM রিস্টার্টে মুছে গেছে, আর wine32 ইনস্টল আগের মতোই ব্যর্থ; Portable-এর ভেতরের ৭z পেলোড (৭৬টি ফাইল, `app.asar` সহ) ও asar-এর বিষয়বস্তু যাচাই করা হয়েছে, কিন্তু Windows-এ চালিয়ে দেখা হয়নি।

---

## v2.2.0 Phase E — Google Drive ব্যাকআপ + ইন-অ্যাপ আপডেটার (5 Dec 2026, Phase D-এর পর)

**আগের সংস্করণ:** v2.2.0 Phase D। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)। **এই ফেজে কোনো নতুন বাইনারি (APK/EXE) বানানো হয়নি** — শুধু কোড + যাচাই।

### Google Drive ব্যাকআপ — শুধু লুকানো appDataFolder, শুধু `drive.appdata` স্কোপ

- Google লগইনে (Phase C) এখন `https://www.googleapis.com/auth/drive.appdata` স্কোপও চাওয়া হয় (`provider.addScope()`) — পুরো Drive কখনো চাওয়া হয় না। ব্যাকআপ যায় শুধু আপনার নিজের Drive-এর লুকানো **app data folder**-এ; আপনার Drive-এর অন্য কোনো ফাইল অ্যাপ দেখতেও পায় না।
- **একটাই ফাইল:** `cm-software-backup.json` — প্রতিটি ব্যাকআপ আগেরটির ওপরে লেখা হয় (overwrite), তাই রিস্টোরে কোন ফাইলটি নিতে হবে তা নিয়ে দ্বিধা নেই। ভেতরের জিনিস লোকাল `.itcb` ব্যাকআপের মতোই এনভেলপ (`{ app: 'CMS-DB', formatVersion: 1, createdAt, checksum, data }`) — দ্বিতীয় কোনো ফরম্যাট বানানো হয়নি; লোকাল `.itcb` ব্যাকআপ/রিস্টোর আগের মতোই চলবে।
- **Settings → Google Drive ব্যাকআপ:** **এখনই ব্যাকআপ নিন** (হাতে), **Drive থেকে রিস্টোর** (ফাইলের নাম + সময় দেখিয়ে, তারপর সাধারণ রিস্টোরের নিশ্চিতকরণ — `doRestore` পথেই যায়, `queueAll` হয়ে আবার সিঙ্ক হয়), **Drive ব্যাকআপ দেখুন**, শেষ ব্যাকআপের সময়। **স্বয়ংক্রিয় ব্যাকআপ** টগল — Google যুক্ত থাকলে ডিফল্টে চালু; সফল সিঙ্কের পর ১ ঘণ্টায় সর্বোচ্চ ১ বার।
- **ইমেইল + পাসওয়ার্ড লগইনে Drive ব্যাকআপ হয় না** — Drive বাক্স সেটা স্পষ্ট করে বলে আর Google দিয়ে লগইন করতে বলে; বোতামগুলো তখন নিষ্ক্রিয় থাকে।
- **টোকেনের মেয়াদ (~১ ঘণ্টা):** OAuth access token সাইন-ইনের ফল (`credentialFromResult(result).accessToken`) থেকে নিয়ে শুধু মেমরিতে রাখা হয় — কখনো localStorage/ডিস্কে নয়; লগআউটে মুছে যায়। Firebase SDK টোকেন refresh করে না — 401 এলে অ্যাপ বাংলায় বলে আবার Google দিয়ে সাইন-ইন করতে (এক ট্যাপ), চুপচাপ ব্যর্থ হয় না, বারবার retry-ও করে না। অ্যাপ আবার খুললে পুরনো সেশনে Google টোকেন ফেরে না — তখন Drive বাক্স "অনুমতির মেয়াদ শেষ" বলে।
- ⚠️ **"unverified app" সতর্কবার্তা:** Google এই অ্যাপ যাচাই (verify) না করা পর্যন্ত সাইন-ইন পর্দায় Drive অনুমতির জন্য "unverified app" সতর্কবার্তা দেখাতে পারে — এটা UI-তেও লেখা আছে ও SYNC-SETUP.md-এর ধাপ ৪গ-তে আছে। Google-এর যাচাই এই সংস্করণে করা হয়েছে বলে দাবি করা হচ্ছে না।

### ইন-অ্যাপ আপডেটার — GitHub Releases, শুধু চাপ দিলে

- **Settings → অ্যাপ আপডেট:** **আপডেট আছে কি না দেখুন** বোতাম — শুধু তখনই `https://api.github.com/repos/rifat877665-beep/campaign-management-software-by-digi-bhai/releases/latest` ডাকা হয়; কখনো স্বয়ংক্রিয় নয়, কখনো ব্যাকগ্রাউন্ডে নয়। ফলাফল: সর্বশেষ সংস্করণই আছে / নতুন সংস্করণ এসেছে (সংস্করণ + রিলিজ নোটের অংশ) / দেখা যায়নি (অফলাইন/API এরর, সাধারণ ভাষায়)।
- শুধু `vX.Y.Z` রিলিজ ট্যাগ গোনা হয় — draft/prerelease কখনো নয়; সংস্করণ **সংখ্যায়** তুলনা করা হয় (2.10.0 > 2.2.0 ঠিকমতো ধরা পড়ে); কখনো downgrade নয়।
- **PC (Electron):** আপডেট থাকলে **আপডেট ডাউনলোড করুন** — মিলে যাওয়া `Setup-*.exe` অ্যাসেট Downloads ফোল্ডারে নামে, তারপর **ইনস্টলার চালান** (`shell.openPath`) — NSIS ইনস্টলার পুরনো সংস্করণের ওপরে বসে, userData-র ডাটা থাকে। কখনো নিজে থেকে ইনস্টল নয়, কখনো নিজে থেকে রিস্টার্ট নয়। ডাউনলোড শুধু GitHub-এর রিলিজ হোস্ট থেকেই হয় (main.js-এ হোস্ট যাচাই), ফাইলের নাম শুধু `.exe`/`.apk`।
- **ফোন (Android/Capacitor):** একই চেক; ডাউনলোডে মিলে যাওয়া `.apk` Downloads ফোল্ডারে যায়, তারপর UI স্পষ্ট করে বলে ফাইল ম্যানেজারে ফাইলটিতে ট্যাপ করে ইনস্টল করতে হবে — একবার "Install unknown apps" অনুমতি চাইতে পারে। অর্থাৎ ফোনে ইনস্টল **এক ট্যাপে নয়, হাতে ট্যাপ করে** — UI-তে সেটাই লেখা আছে, এক ট্যাপ বলে দাবি করা হয়নি।

### বদলানো হয়েছে (Changed)

- `src/drive-updater.js` (নতুন) — শুদ্ধ ফাংশন + fetch-ইনজেকশন: সংস্করণ তুলনা, রিলিজ পার্স (draft/prerelease বাদ), অ্যাসেট বাছাই (Setup .exe / .apk), `checkForUpdate` (কখনো throw করে না), DriveClient (list/upload-overwrite/download, multipart বডি, `parents: ['appDataFolder']`, 401 → `drive-token-expired`), অটো-ব্যাকআপ থ্রটল (১ ঘণ্টা)।
- `src/sync-firebase.js` — Google লগইনে `drive.appdata` স্কোপ + OAuth টোকেন ধরা (popup ও redirect দুটোতেই, `credentialFromResult`); `getGoogleAccessToken`/`hasGoogleAccessToken`/`clearGoogleAccessToken` (লগআউটে মুছে যায়); `DRIVE_SCOPE` export।
- `src/app.js` — Settings-এ Drive বাক্স + আপডেটার বাক্স (ব্যাকআপ বাক্সের পরে, ইমপোর্টের আগে); `driveBackupNow`/`driveRestore`/`driveCheck`/`driveAutoToggle`/`updCheck`/`updDownload`/`updRun` অ্যাকশন; সফল সিঙ্কের পর থ্রটলড অটো-ব্যাকআপ (`trySync`-এ); Google লগইন চিহ্নিত করা (`cmsdb_auth_google` ফ্ল্যাগ — মেয়াদ শেষ হলে "আবার সাইন-ইন করুন" দেখাতে); `window.__CMSDB_TEST__`-এ Drive/Updater smoke হুক।
- `main.js` + `preload.js` — `updater:download` (GitHub হোস্ট যাচাই + redirect ধরা + Downloads-এ লেখা) ও `updater:open` (শুধু Downloads-এর ফাইল) IPC; `src/index.html` — `drive-updater.js` স্ক্রিপ্ট + CSP-তে `www.googleapis.com`, `drive.googleapis.com`, `api.github.com`।
- `src/i18n.js` — ৪২টি নতুন key (EN + BN, মোট ৪৯৫টি); `src/styles.css` — `.btn:disabled` (নিষ্ক্রিয় বোতাম এখন ফিকে দেখায়)।
- `test/drive-updater.test.js` (নতুন) + `package.json` test স্ক্রিপ্ট — সংস্করণ তুলনা (2.2.0 বনাম 2.10.0), রিলিজ পার্স, Drive হেল্পার, মক Drive সার্ভারে (লোকাল HTTP) আসল `.itcb` এনভেলপের round-trip (create + overwrite, একটাই ফাইল, checksum যাচাই), মক GitHub সার্ভারে চেক (up-to-date / available / draft বাদ / HTTP 500 / অফলাইন), Google সাইন-ইনে স্কোপ + টোকেন ধরা (মক SDK)।
- `SYNC-SETUP.md` — ধাপ ৪গ (Drive ব্যাকআপ: সেটআপ নেই, মেয়াদ, "unverified app" নোট); `README.md` — v2.2 লাইন আপডেট (Drive ব্যাকআপ + আপডেটার হয়েছে)।

### যাচাই (Verification)

- `npm test` পাস (core, i18n ৪৯৫ keys, sync, firebase-auth, auth-gate, proof, mcp, drive-updater)।
- Headless Electron smoke (`~/workspace/.build-tools/scratch/apk220/smoke220e.js`, ছবি `phase-e-shots/`): desktop 1280×800, **0 console errors**; Drive not-linked অবস্থা (স্পষ্ট বার্তা + Google সাইন-ইন নির্দেশ, বোতাম নিষ্ক্রিয়); টেস্ট টোকেন + মক Drive fetch-এ "এখনই ব্যাকআপ নিন" → আসল এনভেলপ মক appDataFolder-এ যায়, `driveLastBackupAt` data.json-এ বসে; বাইরে থেকে কাস্টমার মুছে "Drive থেকে রিস্টোর" → নিশ্চিতকরণে ২ কাস্টমার/১ লেনদেন দেখিয়ে রিস্টোর, দুজন কাস্টমারই ফেরে; মেয়াদোত্তীর্ণ টোকেনে (401) বাংলায় আবার সাইন-ইন করতে বলা হয়; আপডেটার: v2.2.0 পেলোডে "সর্বশেষ সংস্করণই আছে ✔", v2.3.0 পেলোডে "নতুন সংস্করণ এসেছে — v2.3.0" + ডাউনলোড বোতাম, অফলাইন স্টাবে "আপডেট দেখা যায়নি (network)"; ফোন 390×844-এ দুটো বাক্সই রেন্ডার হয়। স্ক্রল করা ছবি (`e-drive-section.png`, `e-drive-linked-section.png`, `e-updater-available-section.png`) নিজে পড়ে যাচাই করা হয়েছে।
- **লাইভ যাচাই হয়নি:** আসল Google অ্যাকাউন্টে Drive ব্যাকআপ/রিস্টোর, আসল Google re-auth, আসল GitHub রিলিজ থেকে আপডেট ডাউনলোড/ইনস্টল (PC-তে Setup.exe চালানো, ফোনে APK ট্যাপ করে ইনস্টল) — এগুলো ব্যবহারকারীর অ্যাকাউন্ট, ডিভাইস ও নেটওয়ার্ক লাগে; VM-এ যাচাই করা যায় না। ফোনে APK ইনস্টল এক ট্যাপে নয় — ফাইল ম্যানেজারে ট্যাপ করতে হয় (UI-তে লেখা আছে)।

---

## v2.2.0 Phase D — লোকাল MCP সার্ভার (Muse-only, opt-in) (5 Dec 2026, Phase C-এর পর)

**আগের সংস্করণ:** v2.2.0 Phase C। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)। **এই ফেজে কোনো নতুন বাইনারি (APK/EXE) বানানো হয়নি** — শুধু কোড + যাচাই।

### লোকাল MCP সার্ভার — শুধু আপনার নিজের Muse, শুধু এই PC-তে

- Transport **stdio ONLY** (newline-delimited JSON-RPC 2.0, MCP-style) — কোনো TCP পোর্ট নেই, কোনো HTTP সার্ভার নেই, কোনো সকেটে listen করা হয় না। **OPT-IN, ডিফল্ট OFF** — চালু না করলে অ্যাপ আগের মতোই চলে, কিছুই বদলায় না।
- Entry point: রিপোর মূল `mcp-server.js` — `node mcp-server.js` দিয়ে সরাসরি চলে। Electron `main.js` শুধু Settings-এ চালু করলে এটাকে fork করে (managed ইনস্ট্যান্স); Settings-এ দেখানো কমান্ড দিয়ে ব্যবহারকারীর নিজের Muse আলাদা করে চালাতে পারে (standalone ইনস্ট্যান্স)। দুই ইনস্ট্যান্সই একই `data.json` পড়ে/লেখে — প্রতিটি টুল কল `data.json` নতুন করে পড়ে, লেখা atomic (tmp → rename + `.bak`, main.js-এর মতোই)।
- **ঠিক ৪টি টুল, আর কিছু নয়:** `get_client_spend` (read — কাস্টমারপ্রতি খরচ + অবশিষ্ট ব্যালেন্স; id/code/নাম দিয়ে একজন, বা `all:true` দিয়ে সবাই), `add_daily_spend` (write — লেনদেনের `used`-এ দৈনিক খরচ $ যোগ করে; ডিফল্টে কাস্টমারের সর্বশেষ Running লেনদেন; amount > 0 হতে হবে আর অবশিষ্ট ব্যালেন্স + সামান্য tolerance-এর বেশি হলে স্পষ্ট `allowOverspend: true` ছাড়া এরর হয়), `add_customer` (write — নাম/পেইজ/ফোন দিয়ে নতুন কাস্টমার; কোড `Core.nextCustId` দিয়ে বসে — গণিত আবার লেখা হয়নি; একই নাম থাকলে ডুপ্লিকেট না বানিয়ে এরর দেয়), `get_screen_state` (READ-ONLY — বর্তমান view/route + কী দেখা যাচ্ছে তার সারাংশ: counts, নির্বাচিত কাস্টমার, ব্যালেন্স; কখনো স্ক্রিনশট নয়, কখনো গোপন কিছু নয়)।
- **ফান্ড সবসময় ম্যানুয়াল:** কোনো ফান্ড টুল নেই, ফান্ড লেখা/পড়া নেই — শুধু টুল ১-এর কাস্টমারপ্রতি ব্যালেন্স সারাংশ।
- **কোনো গোপন কিছু কোনো টুল আউটপুটে নেই:** Firebase কনফিগ, টোকেন, Meta সিক্রেট, পাসওয়ার্ড — কিছুই ফেরত যায় না (আউটপুট `sanitizeOutput()` দিয়ে ছাঁকা হয়; `test/mcp.test.js` এটা assert করে, এমনকি screen-state-এ গোপন ফিল্ড ঢুকিয়ে দিলেও)।
- Protocol: ন্যূনতম MCP surface — `initialize` handshake (protocol version + capabilities + server info), `notifications/initialized`, `tools/list`, `tools/call`, `ping`; সঠিক JSON-RPC 2.0 এরর অবজেক্ট; ভুল লাইন এলে parse error দিয়ে চলতে থাকে, ক্র্যাশ করে না।

### লেখার হাতবদল — renderer যেন MCP-র লেখা চুপচাপ মুছে না ফেলে

- Managed ইনস্ট্যান্স (Electron fork): লেখা IPC-তে (`{type:'mcp-write'}`) main প্রসেসে যায়; main নিজের সারিতে (একটার পর একটা) `data.json`-এ লেখে + `audit.log`-এ যোগ করে → `{type:'mcp-write-result'}` ফেরত দেয় → renderer-কে reload জানায়। IPC জবাব না এলে (১০ সেকেন্ড) সরাসরি atomic লেখায় ফিরে যায় — খরচ হারায় না।
- Standalone ইনস্ট্যান্স (ব্যবহারকারীর Muse চালায়): নিজে atomic লেখে; main `data.json` watch করে (polling — `fs.watchFile`, ১ সেকেন্ড) বদল ধরে renderer-কে `'db:external-change'` পাঠায়; renderer আবার লোড করে (মোডাল খোলা থাকলে বন্ধ হওয়ার পর)। main-এর নিজের লেখায় watcher দমন করা হয়।
- MCP-র লেখা সিঙ্কের আওতায় আসে: বদলানো রেকর্ডে `updatedAt` বসে ও `syncMeta.outbox`-এ চিহ্নিত হয় — renderer-এর সাধারণ সিঙ্ক সেটা পরে ক্লাউডে পাঠায়। MCP কখনো Firestore/Firebase-এ সরাসরি কথা বলে না।

### অডিট লগ + Settings-এ MCP বাক্স

- প্রতিটি সফল MCP লেখা `audit.log`-এ (app data dir, append-only JSONL — timestamp, tool, args সারাংশ, result) যায়; শুধু পড়া (read টুল) বা ব্যর্থ ভ্যালিডেশন লগে আসে না। অ্যাপের ভেতরের লেখা এই লগে আসে না।
- Settings-এ MCP বাক্স (Electron/PC-তেই; ফোনে "ফোনে MCP পাওয়া যায় না" লেখা দেখায়, টগল লুকানো থাকে): চালু/বন্ধ টগল (ডিফল্ট OFF), স্ট্যাটাস (চলছে/বন্ধ আছে), **সংযোগের বিবরণ** — আসল installed path দিয়ে হিসাব করা ঠিক JSON ব্লক (dev-এ রিপো path; ইনস্টল করা অ্যাপে `resources/app.asar.unpacked/mcp-server.js` — `asarUnpack`-এ `mcp-server.js` + `src/core.js` রাখা হয়েছে, নইলে plain node asar-এর ভেতরের ফাইল চালাতে পারত না), কপি বোতাম, আর সর্বশেষ ~৫০টি এন্ট্রির read-only অডিট ভিউয়ার।
- `get_screen_state`-এর জন্য renderer প্রতিটি render-এর পর (debounce) `screen-state.json` লেখে (view, counts, নির্বাচিত কাস্টমার, ব্যালেন্স সারাংশ — কোনো গোপন কিছু নয়)।

### বদলানো হয়েছে (Changed)

- `mcp-server.js` (নতুন) — stdio সার্ভার, ৪টি টুল, atomic লেখা, audit, secrets guard, managed/standalone দুই মোড; `require.main === module` হলে চলে, require করলে ফাংশন export করে (টেস্টের জন্য)।
- `main.js` — MCP ম্যানেজার (`startMcp`/`stopMcp`, fork + IPC লেখার সারি, `mcp:status`/`mcp:setEnabled`/`mcp:connection`/`mcp:audit`, `screen:report`, `audit.log` পড়া/লেখা), `data.json` watcher + renderer-কে `db:external-change`, চালুতে `mcpEnabled` থাকলে auto-start, বন্ধে child থামানো; `writeDb`-তে নিজের লেখার watcher-দমন।
- `preload.js` — `window.api.mcp` (status/setEnabled/connection/audit), `window.api.screen.report`, `window.api.onExternalChange`।
- `src/app.js` — Settings-এ MCP বাক্স + `mcpToggle`/`mcpCopyConn`/`mcpRefreshAudit` অ্যাকশন + `refreshMcpSection()`; `reportScreenState()` (প্রতি render-এ), `handleExternalDbChange()` (মোডাল খোলা থাকলে reload পিছিয়ে যায়), `profileOpenId` ট্র্যাকিং; `src/styles.css` — `.mcp-conn` (থিম-সচেতন)।
- `src/i18n.js` — ২৪টি নতুন key (EN + BN, মোট ৪৫৩টি); `test/i18n.test.js`-এ count assert নেই, তাই বদল লাগেনি।
- `test/mcp.test.js` (নতুন) + `package.json` test স্ক্রিপ্ট — handshake, ঠিক ৪টি টুল, প্রতিটি টুল TEMP data dir-এ, spend ভ্যালিডেশন + overspend ফ্ল্যাগ, CUST-xxx কোড, screen-state-এ গোপন কিছু নেই, শুধু লেখাতেই audit লাইন, ভুল ইনপুটে সার্ভার বাঁচে; live stdio ড্রাইভ + managed-mode IPC ড্রাইভ।
- `package.json` — build `files`-এ `mcp-server.js`, `asarUnpack: ["mcp-server.js", "src/core.js"]` (ইনস্টল করা অ্যাপে plain node-এ চালানোর জন্য)।
- `README.md` — Roadmap: MCP এখন v2.2.0 Phase D-তে হয়েছে; v2.3 এখন Meta খরচ সিঙ্ক + ব্যালেন্স সতর্কতা।

### যাচাই (Verification)

- `npm test` পাস (core, i18n ৪৫৩ keys, sync, firebase-auth, auth-gate, proof, mcp) — আউটপুট `~/workspace/.build-tools/scratch/apk220/npm-test-d.log`।
- Live stdio টেস্ট (`test/mcp.test.js`-এর ভেতরে, ট্রান্সক্রিপ্ট `~/workspace/.build-tools/scratch/apk220/mcp-test-output.log`): initialize → tools/list (ঠিক ৪টি) → get_client_spend (২ কাস্টমার) → ভুল লাইন (`this is not json {`) → `-32700` parse error → ping-এ `{}` (সার্ভার বেঁচে আছে) → add_daily_spend $5 (used 10 → 15, remaining $41.41) → data.json-এ যাচাই + audit.log-এ এন্ট্রি → add_customer (CUST-003) → যাচাই। Managed-mode IPC ড্রাইভও পাস (parent-এর মাধ্যমে লেখা, data.json + audit.log যাচাই)।
- Headless Electron smoke (`~/workspace/.build-tools/scratch/apk220/smoke220d.js`, লগ `smoke220d.log`, ছবি `phase-d-shots/`): desktop 1280×800, **0 console errors**; MCP ডিফল্ট OFF (enabled false, running false); Settings MCP বাক্স রেন্ডার (টগল "MCP চালু করুন", স্ট্যাটাস "বন্ধ আছে", সংযোগের JSON-এ আসল path, অডিটে "এখনো MCP দিয়ে কোনো পরিবর্তন হয়নি।"); টগলে চালু করলে managed সার্ভার running (স্ট্যাটাস "চলছে") + `screen-state.json` ডিস্কে (view settings, counts, ব্যালেন্স — গোপন কিছু নেই); বাইরে থেকে data.json-এ কাস্টমার যোগ করলে অ্যাপ reload করে দেখায়; আসল standalone `node mcp-server.js` দিয়ে $3 খরচ লিখলে data.json (used 13) + audit.log + Settings অডিট ভিউয়ার — তিন জায়গাতেই আসে। রিলঞ্চে MCP auto-start হয় (smoke220d2.js, 0 console errors)।
- **লাইভ যাচাই হয়নি:** ব্যবহারকারীর নিজের Muse দিয়ে আসল সংযোগ (Settings-এর JSON ব্লক পেস্ট করে) — সেটা ব্যবহারকারীর PC-তে তাঁর Muse দিয়েই করতে হবে; VM-এ যাচাই করা যায় না।

## v2.2.0 Phase C — লগইন গেট + Google লগইন + ডিভাইস তালিকা (5 Dec 2026, Phase B-এর পর)

**আগের সংস্করণ:** v2.2.0 Phase B। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)। **এই ফেজে কোনো নতুন বাইনারি (APK/EXE) বানানো হয়নি** — শুধু কোড + যাচাই।

### লগইন গেট — লগইন ছাড়া আর মূল ইন্টারফেস নয়

- অ্যাপ খুললেই প্রথমে পূর্ণ-পর্দার গেট আসে (লোগো, অ্যাপের নাম, ইমেইল+পাসওয়ার্ড + Google বোতাম, রেজিস্টার/লগইন/পাসওয়ার্ড-ভুলে-গেছেন)। রেজিস্টার বা লগইন হলেই মূল ইন্টারফেস খোলে — PC ও ফোন, দুটোতেই। গেটের ফর্মটাই Settings-এর লগইন ফর্ম (একই হ্যান্ডলার)।
- **অফলাইনে:** Firebase Auth-এর স্থায়ী সেশন ফিরে এলে গেট ছাড়াই খোলে; SDK/নেট না থাকলেও আগে সফল লগইনের লোকাল ফ্ল্যাগ (`cmsdb_auth_uid` + ইমেইল, সফল লগইনে বসে, লগআউটে মুছে) থাকলে অ্যাপ খোলে — অর্থাৎ আগে লগইন করা ডিভাইস অফলাইনেও পুরোপুরি চলে। ফ্ল্যাগও নেই, SDK-ও লোড হয়নি — এমন হলে গেটের সঙ্গে পরিষ্কার অফলাইন নোটিশ দেখায়। নিয়মটি `src/sync-firebase.js`-এর `decideGate`-এ শুদ্ধ ফাংশন হিসেবে আছে ও ইউনিট-টেস্ট করা (লাইভ ব্যবহারকারী → খোলে; ফ্ল্যাগ → খোলে; দুটোই নেই → গেট; SDK ব্যর্থ → গেট+অফলাইন নোটিশ)।
- Firebase কনফিগ না থাকলে (dev বিল্ড) গেট প্রযোজ্য নয় — নইলে কনফিগ ছাড়া বিল্ডে লগইন অসম্ভব বলে অ্যাপ চিরকাল আটকে যেত। ইনস্টল করা অ্যাপে কনফিগ শেয়ার করা প্রজেক্টসহ আসে, তাই সেখানে গেট প্রযোজ্য।

### Google লগইন (ইমেইল+পাসওয়ার্ডের পাশে, বদলে নয়)

- PC (Electron): `signInWithPopup`; ফোন (Capacitor/Android): `signInWithRedirect` — WebView-এ পপ-আপ চলে না বলে Google-এ গিয়ে অ্যাপে ফেরা হয়, ফেরার পর `getRedirectResult` লগইন ধরে। একই ইমেইল হলে একই Firebase ব্যবহারকারী (uid একই থাকে) — সিঙ্কে কিছু বদলায় না।
- একই ইমেইলে আগে email/password অ্যাকাউন্ট থাকলে নতুন অ্যাকাউন্ট বানানো হয় না — বাংলায় জানানো হয় প্রথমে ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করতে (`auth/account-exists-with-different-credential`)।
- **⚠️ ব্যবহারকারীকে Firebase Console-এ ১ মিনিটের কাজ করতে হবে (VM থেকে করা যায় না):** Firebase Console → `digi-bhai-campaign` প্রজেক্ট → Build > Authentication → Sign-in method → **Google → Enable** → support email দিয়ে Save। চালু না থাকলে অ্যাপ ভাঙে না — Google বোতাম চাপলে বাংলায় জানায় Google লগইন এখনো চালু হয়নি (`auth/operation-not-supported`), ইমেইল+পাসওয়ার্ড তখনো চলবে। ধাপটি SYNC-SETUP.md-এর ধাপ ৪খ-তে ও INSTALL-BINARIES.md-এ লেখা আছে।
- **লাইভ যাচাই হয়নি:** Android-এ Google সাইন-ইন headless যাচাই করা যায় না — দুই পথই (popup/redirect) কোড করা হয়েছে ও মক দিয়ে ইউনিট-টেস্ট করা, কিন্তু আসল ফোনে Google বোতাম চেপে দেখা ব্যবহারকারীকে করতে হবে।

### ডিভাইস তালিকা (Settings → সিঙ্ক বাক্স)

- প্রতিটি ডিভাইস লগইনে ও প্রতিটি সফল সিঙ্কে (৫ মিনিটে সর্বোচ্চ ১ বার — throttle) `{deviceId, deviceName, platform, lastSeen}` লেখে `users/{uid}/meta/devices/{deviceId}`-এ। Settings-এ সব ডিভাইসের তালিকা দেখায় — নাম, প্ল্যাটফর্ম, শেষ দেখা (আপেক্ষিক সময়), "এই ডিভাইস" চিহ্ন।
- **Firestore Rules-এ কোনো বদল লাগে না — যাচাই করা হয়েছে:** নিয়মটি `match /users/{userId}/{document=**}` (SYNC-SETUP.md ধাপ ৩), `{document=**}` পুনরাবৃত্ত wildcard বলে `meta/devices/…` সহ `users/{uid}/`-এর নিচের যেকোনো গভীরতার পথই ওই নিয়মের আওতায় পড়ে। ইউনিট-টেস্টে SYNC-SETUP.md-তে নিয়মটি থাকা যাচাই করা হয়।
- অন্য ডিভাইসের পাশে **সরান** চাপলে (নিশ্চিতকরণসহ) সেই ডিভাইসের Firestore রেকর্ড মোছা হয়। সরানো ডিভাইস নিজে থেকে ধরে — লঞ্চে (নিজের রেকর্ড লেখার পরে) ও প্রতিটি সফল সিঙ্কের পরে নিজের রেকর্ড পড়া হয়; রেকর্ড না থাকলে + আগে রেজিস্টার করা থাকলে লোকাল সাইন-আউট হয়ে গেটে ফেরে (আবার আইডি/পাসওয়ার্ড দিয়ে লগইন করতে হবে)। **Remove = শুধু সাইন-আউট — ওই ডিভাইসের লোকাল ডাটা মোছা হয় না।** পড়তে ব্যর্থ হলে (অফলাইন/এরর) কখনো সাইন-আউট নয় — শুধু নিশ্চিত "নেই" হলেই। গার্ড: রেকর্ড অন্তত একবার লেখার আগেই (লগইনের ঠিক পরে) removed-চেক চলে না। ডিভাইস-সংখ্যার কোনো সীমা নেই। নিজের ডিভাইসে সরানোর বোতাম নেই।

### বদলানো হয়েছে (Changed)

- `src/sync-firebase.js` — `loginWithGoogle` (popup/redirect), `handleGoogleRedirectResult`, `waitForAuthUser` (প্রথম auth ইভেন্টই সিদ্ধান্তমূলক — persistence পুনরুদ্ধার শেষেই প্রথমবার ডাকে), `decideGate`, লোকাল ফ্ল্যাগ helpers (`cmsdb_auth_uid`/`cmsdb_auth_email`), ডিভাইস helpers (`deviceRecord`, `shouldWriteDevice` ৫ মিনিট, `isDeviceRemoved`, `sortDevices`, registered-ফ্ল্যাগ), অ্যাডাপ্টারে `registerDevice`/`listDevices`/`getDevice`/`removeDevice`; Google এরর ম্যাপিং (`operation-not-supported`, `account-exists-with-different-credential`, `popup-blocked`, `popup-closed-by-user`)।
- `src/app.js` — গেট (`body.gated` + `renderGate`, `openGate`/`showGate`, `authFormValues` গেট/Settings দুই ফর্মেই চলে), `setupFirebaseAuth` (লগইনে ডিভাইস লেখা + removed-চেক; আসল সাইন-আউটেই গেটে ফেরা — প্রথমবারের null-এ নয়), `maybeRegisterDevice`/`checkOwnDeviceRecord`/`forceSignOut`/`refreshDeviceList`, Settings-এ Google বোতাম + আসল ডিভাইস তালিকা, সফল সিঙ্কে ডিভাইস-লেখা + removed-চেক; `window.__CMSDB_TEST__` (শুধু headless smoke টেস্টের হুক — প্রোডাকশন কোড কখনো ডাকে না)।
- `src/index.html` — `body.gated` + `#gate` খোলস (লোড হওয়ার আগেও মূল ইন্টারফেস দেখা যায় না); `src/styles.css` — গেটের নেভি/নীল/ভায়োলেট ফুল-স্ক্রিন স্টাইল (ফোনেও)।
- `src/i18n.js` — ২৪টি নতুন key (EN + BN, মোট ৪২৯টি); `set.devicesSoon` মুছে ফেলা হয়েছে (তালিকা এখন আসল)।
- `test/auth-gate.test.js` (নতুন) + `package.json` test স্ক্রিপ্ট — গেট সিদ্ধান্ত, ফ্ল্যাগ round-trip, throttle, removed-সিদ্ধান্ত, সর্ট, Google popup/redirect/ব্যর্থতা, ডিভাইস অ্যাডাপ্টার, Rules-দাবির নথি-যাচাই।
- `SYNC-SETUP.md` — গেটের আচরণ, ধাপ ৪খ (Google চালু করা, ১ মিনিট), Rules-এ `meta/devices` নোট, ডিভাইস তালিকা অংশ, ধাপ ৭/৮-এ গেটের উল্লেখ; `README.md`-এ v2.2 লাইন আপডেট (Google লগইন হয়েছে, Drive ব্যাকআপ + আপডেটার এখনো বাকি)।

### যাচাই (Verification)

- `npm test` পাস (core, i18n ৪২৯ key, sync, firebase-auth, auth-gate, proof)।
- Headless Electron smoke test (xvfb + CDP, scratch `apk220/smoke220c.js`): ডেস্কটপ 1280×800 ও ফোন 390×844 — ০ console error; (a) নতুন প্রোফাইলে গেট দেখায়, মূল ইন্টারফেস লুকানো; (b) লোকাল ফ্ল্যাগ (mock লগইন) থাকলে পূর্ণ ইন্টারফেস খোলে; (c) ভুয়া অ্যাডাপ্টারে Settings-এ ডিভাইস তালিকা রেন্ডার হয় (নাম/প্ল্যাটফর্ম/শেষ দেখা/এই ডিভাইস চিহ্ন); (d) removed-প্রবাহ — রেকর্ড নেই + রেজিস্টার করা ছিল → সাইন-আউট + গেট। স্ক্রিনশটগুলো `apk220/phase-c-shots/`-এ।
- **লাইভ যাচাই হয়নি:** আসল ফোনে Google সাইন-ইন (popup নয়, redirect পথ), আসল Firebase-এ দুই ডিভাইসের তালিকা ও remove → অন্য ডিভাইসে সাইন-আউট, এবং আসল অ্যাকাউন্টে গেট — ব্যবহারকারীকে করতে হবে। আসল Firebase অ্যাকাউন্ট বানানো বা Firestore-এ লেখা VM থেকে করা হয়নি (নিয়ম অনুযায়ী)।

### বাদ দেওয়া হয়েছে (Deliberately left out)

- MCP, Drive ব্যাকআপ, আপডেটার — পরের ফেজের কাজ (নির্দেশ অনুযায়ী বানানো হয়নি)।
- নতুন বাইনারি (APK/EXE) বানানো হয়নি — এই ফেজ কোড-মাত্র; বিল্ড পরের ধাপে।
- GitHub release / push করা হয়নি — কমিট শুধু লোকাল।

---

## v2.2.0 Phase B — ফোন রিডিজাইন (5 Dec 2026, Phase A-এর পর)

**আগের সংস্করণ:** v2.1.4 + Phase A (UI quick wins)। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)।

### ফোন লেআউট (≤820px; ডেস্কটপের টেবিল অপরিবর্তিত)

- **শেল:** Topbar ৫৬px (টাইটেল + সিঙ্ক ডট + ভাষা) + bottom nav ৬০px, এক লাইনের লেবেল (ড্যাশবোর্ড/কাস্টমার/লেনদেন/ফান্ড/রিপোর্ট/সেটিংস)। ক্রোম ২৩৪px → ~১১৬px। CSV ও "+ নতুন…" Topbar থেকে পেজের ভেতরে গেছে (প্রাইমারি বাটন পূর্ণ প্রস্থে, CSV ⋯ মেনুতে)।
- **Grid-blowout ফিক্স:** রেট ফর্মের inline `1fr 1fr` তোলা হয়েছে (১ কলামে), `minmax(0,1fr)` + `min-width:0` গার্ড — ফান্ড কার্ড আর ৪৭২px হয়ে কাটে না, "আপডেট" বাটন দেখা যায়।
- **Dashboard পুনর্গঠন:** KPI → নজর দিন (ওপরে, Due আগে) → অ্যাড ফান্ড (পূর্ণ প্রস্থ, ২×২ মিনি-গ্রিড) → রেট ১-কলাম → সাম্প্রতিক লেনদেন (কমপ্যাক্ট সারি + "সব লেনদেন দেখুন →")। স্ট্যাটাস ডোনাট ফোনে Reports-এর ওপরে, PC-তে Dashboard-এই আছে।
- **কার্ড লেআউট (ফোনে টেবিল নেই):** লেনদেন, কাস্টমার, ফান্ড ইতিহাস, Reports (কাস্টমার/মাস অনুযায়ী) ও প্রোফাইল ইতিহাস — সব কার্ড। প্রতি কার্ডে বড় বাকি $, প্রোগ্রেস বার + %, Spend/Balance/নোট/এডিট/মুছুন (সারিতে সর্বোচ্চ ৩টি)। সব অ্যাকশন আগের হ্যান্ডলারই ব্যবহার করে — নতুন ডাটা-ফ্লো নেই।
- **Reports:** প্রফিট আগের মতোই 👁️ দিয়ে ঢাকা; "নিট লাভ কীভাবে হিসাব হয়" ডিফল্টে ভাঁজ করা; ৫ম KPI পূর্ণ প্রস্থের ছোট স্ট্রিপ।
- **Settings পুনর্বিন্যাস (ইউজারের ক্রমে):** About (ছোট লোগো ৬৪px + গাইডলাইন) → ভাষা → লগইন (আলাদা সেকশন) → ডিভাইস সিঙ্ক (আপেক্ষিক "শেষ সিঙ্ক", ডিভাইস আইডি কাটা + কপি) → সাধারণ (থিমে Light/Dark/Follow system) → ব্যাকআপ ও রিস্টোর → ইমপোর্ট (ফরম্যাট গাইড + টেমপ্লেট ডাউনলোড) → WhatsApp টেমপ্লেট (ভাঁজ করা) → Diagnostics (ভাঁজ করা) → সব ডাটা মুছুন (একদম নিচে)। কিছুই মোছা হয়নি।
- **মডাল:** +Spend/ব্যালান্স/নোট bottom sheet (সর্বোচ্চ ৫৫% উচ্চতা); ফর্মে sticky ফুটার — Save স্ক্রল ছাড়াই দৃশ্যমান; ডিলিট ছোট কেন্দ্রীয় ডায়ালগ (সর্বোচ্চ ৩২০px)। মুছুন এখন এডিট ফর্মের নিচেও আছে (নিশ্চিতকরণসহ)।
- **খালি সার্চ:** "সার্চ মুছুন" বাটন; পেজ ছাড়লে সার্চ state মুছে যায়।
- **ট্যাপ টার্গেট:** প্রাইমারি ৪৮px, WhatsApp/ফিল্টার ৪৪px, সারির আইকন চোখে ৩৬px কিন্তু hit area ৪৪px, চিপ ৩৬px।

### পেমেন্ট প্রুফ 📎 — LOCAL-ONLY v1

- লেনদেন ফর্মে 📎 attach বাটন (ক্যামেরা/ফাইল, শুধু ছবি) → max 480px JPEG (~q0.55)-এ ছোট করে সংরক্ষণ। Electron: app-data `proofs/` ফোল্ডারে; ফোন/ওয়েব: আলাদা localStorage key `cmsdb_proofs` — কখনো synced db-তে ঢোকে না, কখনো Firestore-এ যায় না, কখনো .itcb ব্যাকআপে যায় না। লেনদেন কার্ড/সারি ও কাস্টমার প্রোফাইলে 📎+সংখ্যা, ট্যাপে ভিউয়ার মডাল, মুছুন বাটনসহ। v1-এ প্রুফের কোনো সিঙ্ক নেই।

### বদলানো হয়েছে (Changed)

- `src/app.js` — কার্ড রেন্ডার, Settings পুনর্বিন্যাস, bottom-sheet/confirm মডাল, প্রুফ ভিউয়ার/attach, সার্চ রিসেট, Follow-system থিম।
- `src/styles.css` — ≤820px মিডিয়া কোয়েরি পুনর্লিখন (শেল, কার্ড, মডাল, ট্যাপ টার্গেট)।
- `src/i18n.js` — ৪৩টি নতুন key (EN + BN, মোট ৪০৫টি)।
- `src/proofs.js` (নতুন) + `test/proof.test.js` (নতুন) — local-only প্রুফ স্টোরেজ; `main.js`/`preload.js` — `proofs/` IPC।
- `src/core.js`-এর গণিত অপরিবর্তিত। লগইন গেট, Google লগইন, ডিভাইস তালিকা, Drive ব্যাকআপ — পরের ফেজের কাজ, এখানে বানানো হয়নি।

---

## v2.1.4 — বর্তমান সংস্করণ (5 Dec 2026)

**আগের সংস্করণ:** v2.1.3। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)।

### আসল কারণ (Root cause) — কেন শুধু শেষ ৩টি আপডেট সিঙ্ক হতো

ব্যবহারকারী জানালেন: PC-তে করা আপডেটের মধ্যে শুধু শেষ ৩টি ফোনে
এসেছে, আগেরগুলো আসেনি। কোড পড়ে কারণ পাওয়া গেছে — `doRestore`
(`src/app.js`): ব্যাকআপ রিস্টোর করলে অ্যাপ পুরো ডাটাবেজ বদলে নিত ঠিকই,
কিন্তু `commit()`-কে কোনো `changed` তালিকা না দিয়ে ডাকত — তাই রিস্টোর
করা রেকর্ডগুলো কখনো outbox-এ উঠত না, অর্থাৎ কখনোই Firebase-এ
আপলোড হতো না। সেগুলো শুধু ওই ডিভাইসের ডিস্কেই থাকত। রিস্টোরের পরে করা
আপডেটগুলো স্বাভাবিক পথে (`markChanged` → outbox → push) যেত বলে
শুধু সেগুলোই সিঙ্ক হতো। আরও দুটি জড়িত ত্রুটি: (১) রিস্টোর করা ব্যাকআপের
পুরনো `lastPulledAt` থেকে যেত — ফলে `pull(since)` ক্লাউডের পুরনো
পরিবর্তন আর টানত না; (২) "Synced ✅" পিল শুধু বলত outbox খালি — ক্লাউডে
সব ডেটা আছে কি না, তা বলত না। একইভাবে Settings-এর সিঙ্ক-অবস্থা আর
উপরের পিল মিলত না: `trySync` সিঙ্ক চলার সময় `render()` ডাকত (তখনো
`syncing=true`), তাই Settings "syncing"-এ আটকে থাকত, আর `finally`-তে
পিল "synced" হয়ে যেত।

### v2.1.4-এ যা ঠিক করা হয়েছে

- **রিস্টোরের পর সব রেকর্ড আপলোডের জন্য চিহ্নিত হয়** — নতুন
  `Sync.queueAll(db)` (`src/sync.js`): রিস্টোরের পর প্রতিটি কাস্টমার,
  লেনদেন ও ফান্ড রেকর্ড outbox-এ ওঠে (তাদের `updatedAt` না বদলে — যাতে
  last-write-wins মার্জ সঠিক থাকে), আর `lastPulledAt` ও `lastSyncAt`
  শূন্য করা হয়, যাতে পরের সিঙ্ক পুরো push + পুরো pull করে। ব্যাকআপ
  থেকে আসা পুরনো "সিঙ্ক হয়েছে" সময় আর কখনো দেখাবে না।
- **"সম্পূর্ণ সিঙ্ক" (Repair sync) বোতাম** — Settings → সিঙ্ক (পিসি ↔
  ফোন) বাক্সে, "এখনই সিঙ্ক করুন"-এর পাশে। চাপলে নিশ্চিতকরণ ডায়ালগ
  আসে, তারপর সব রেকর্ড আবার আপলোডের জন্য চিহ্নিত হয়ে পুরো সিঙ্ক চলে।
  লোকাল ডাটা মোছা হয় না, অন্য ডিভাইসের ডাটা ছোঁয়া হয় না। অফলাইনে
  থাকলে জমা রেখে জানানো হয় ("মেরামত জমা আছে — অনলাইনে এলে পুরো সিঙ্ক
  হবে")। লগইন না করা থাকলে লগইনের কথা জানায়।
- **pull-first নিরাপত্তা** — `syncNow`-এ: পুরো চক্র বাকি থাকলে
  (রিস্টোর/মেরামতের পর: `lastPulledAt` শূন্য + outbox ভরা) push-এর
  আগে পুরো pull হয় — তাই পুরনো লোকাল কপি কখনো ক্লাউডের নতুন এডিট
  মুছে দিতে পারে না। pull ব্যর্থ হলে push না করে থেমে যাওয়া হয়।
  নতুন `pruneOutbox` outbox থেকে সেই এন্ট্রি ছেঁটে ফেলে, যার রেকর্ড আর
  লোকাল db-তে নেই (যেমন ক্লাউডের tombstone-এ মোছা)।
- **"সিঙ্ক হয়েছে" — কঠোর নিয়ম, আর কখনো মিথ্যা নয়** — `getStatus`:
  "synced" দেখায় শুধু তখনই, যখন একটি সিঙ্ক চক্র আসলেই সম্পন্ন হয়েছে
  (`lastSyncAt` আছে) + outbox খালি + অনলাইন + কোনো এরর নেই। কখনো
  সিঙ্ক না হলে (নতুন লগইন/ইনস্টল) "সিঙ্ক হচ্ছে" দেখাবে; outbox ভরা
  থাকলে "N টি বাকি"; ব্যর্থ হলে এরর; অফলাইনে অফলাইন। নতুন i18n key
  নেই — আগের লেখাগুলোই ব্যবহৃত হয়।
- **Settings আর পিল সবসময় একই কথা বলে** — Settings-এর সিঙ্ক-অবস্থার
  লাইনে `id="settingsSyncStatus"` দেওয়া হয়েছে, আর `updateSyncPill()`
  এখন পিলের সঙ্গে সঙ্গে ওই লাইনটাও আপডেট করে — সিঙ্ক চলার সময় দুটোতেই
  "সিঙ্ক হচ্ছে…", শেষে দুটোতেই "সিঙ্ক হয়েছে"। পুরো re-render ছাড়াই।

### বদলানো হয়েছে (Changed)

- `src/sync.js` — নতুন `queueAll(db)`, `pruneOutbox(db)`; `syncNow`-এ
  pull-first; `getStatus`-এ কঠোর "synced" নিয়ম।
- `src/app.js` — `doRestore`-এ `queueAll`; নতুন `repairSync()` +
  `trySync` এখন সফল/ব্যর্থ (true/false) ফেরায়; Settings-এ "সম্পূর্ণ
  সিঙ্ক" বোতাম + হিন্ট; সিঙ্ক-অবস্থার লাইনে `settingsSyncStatus` id;
  `updateSyncPill()` দুই জায়গাই আপডেট করে; সংস্করণ 2.1.4।
- `src/i18n.js` — নতুন ৫টি key, EN + BN দুটোতেই: `sync.repair`,
  `sync.repairHint`, `sync.repairConfirm`, `sync.repairQueued`,
  `sync.repairDone` (মোট key ৩৪৫)।
- সংস্করণ 2.1.4 সর্বত্র (package.json, Android versionCode 7 /
  versionName 2.1.4, `src/index.html`, `installer/installer.nsi`)।
- **বিল্ড নোট:** VM রিস্টার্টে `/tmp` মুছে গিয়েছিল (v2.1.3-এর হাতে
  বানানো APK-র সব ইন্টারমিডিয়েটসহ) — v2.1.4-এর APK আবার একই পদ্ধতিতে
  বানানো হয়েছে, তবে এবার সব কাজের ফাইল
  `~/workspace/.build-tools/scratch/apk214/`-এ রাখা হয়েছে (স্থায়ী)।
  `makensis` ও apt-ইনস্টল করা টুলও রিস্টার্টে মুছে গিয়েছিল —
  Setup.exe এবার electron-builder ক্যাশের নেটিভ Linux makensis
  (3.0.4.1) দিয়ে বানানো হয়েছে। ভবিষ্যতের বিল্ডে `/tmp` ব্যবহার করা
  যাবে না — scratch ফোল্ডারই ব্যবহার করতে হবে।

### যাচাই (Verification)

- `npm test` পাস (core, i18n ৩৪৫ key, sync, firebase-auth) — নতুন
  টেস্ট: `queueAll` (সব রেকর্ড চিহ্নিত হয়, `updatedAt` বদলায় না,
  `lastPulledAt`/`lastSyncAt` শূন্য হয়, ডিডুপ হয়, পিল "pending-2"
  দেখায়); `pruneOutbox`; pull-first এন্ড-টু-এন্ড (ক্লাউডের নতুন এডিট
  রিস্টোর-সিঙ্কে বেঁচে থাকে, push মার্জ করা রেকর্ড পাঠায়); সাধারণ
  সিঙ্কে pull-first হয় না (একটাই pull, `since` সহ); কখনো সিঙ্ক না
  হলে `getStatus` "syncing", ব্যর্থ হলে "error"।
- Headless Electron smoke test (xvfb + CDP) — ০ console error;
  শিরোনাম "CM Software", `__CMSDB_READY__` true, সংস্করণ 2.1.4;
  Settings-এ "🛠️ সম্পূর্ণ সিঙ্ক" বোতাম + হিন্ট + নিশ্চিতকরণ ডায়ালগ
  যাচাই; ভুয়া (ধীর) অ্যাডাপ্টার দিয়ে লাইভ সিঙ্ক: সিঙ্ক চলার সময় পিল
  ও Settings দুটোতেই "🔄 সিঙ্ক হচ্ছে…", শেষে দুটোতেই "✅ সিঙ্ক
  হয়েছে"; ব্যর্থ সিঙ্কে দুটোতেই "⚠️ সিঙ্কে সমস্যা"; `Sync.getStatus`
  সরাসরি যাচাই: নতুন অবস্থায় "syncing", সম্পন্ন হলে "synced",
  এররে "error", বাকি থাকলে "pending-1"। (একবার ভুল করে পুরনো Electron
  প্রসেসের সঙ্গে যুক্ত হয়ে ভুল ফল এসেছিল — প্রসেস মেরে নতুন করে
  চালিয়ে সঠিক ফল যাচাই করা হয়েছে।)
- `aapt2 dump badging` — package `com.digibhai.campaignmanager`,
  versionCode 7, versionName 2.1.4, sdkVersion 29, targetSdk 34,
  label "CM Software"।
- R-ID যাচাই — dex-এর রিসোর্স-পরিসরের ৩২টি রেফারেন্স সবই arsc-তে আছে,
  ০ missing; নতুন `resources.arsc` v2.1.3-এর সঙ্গে বাইটে বাইটে এক;
  classes.dex/2/3 v2.1.3-এর সঙ্গে বাইটে বাইটে এক; classes4.dex নতুন
  (MainActivity, `error.html?v=2.1.4`)।
- `apksigner verify` পাস; সার্টিফিকেট SHA-256 v2.1.2/v2.1.3-এর সঙ্গে
  মিলেছে (`a007c3e0…c9d0`) — **v2.1.3-এর উপরে সরাসরি ইনস্টল হবে**।
- লাইভ যাচাই হয়নি: আসল ফোনে APK খুলে দেখা + PC-তে Register ও ফোনে
  Login করে আসল Firebase সিঙ্ক যাচাই — ব্যবহারকারীকে করতে হবে।

## v2.1.3 — (5 Dec 2026)

**আগের সংস্করণ:** v2.1.2। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নাম:** CM Software (আগের মতোই)।

### আসল কারণ (Root cause) — কেন v2.1.1 / v2.1.2 APK খুলত না

v2.1.1 ও v2.1.2-এর APK হাতে `aapt2` দিয়ে বানানো হয়েছিল (Gradle
চলছিল না বলে) — পুরনো Gradle-বিল্ডের dex-এর সঙ্গে নতুন করে কম্পাইল করা
রিসোর্স জোড়া দেওয়া হয়েছিল। তাতে **রিসোর্স আইডি মিলছিল না**: dex-এ
`id/webview = 0x7F0800BF` লেখা, কিন্তু নতুন `resources.arsc`-তে
`0x7F0800BF` হলো অন্য রিসোর্স (`wrap_content`); `layout/no_webview`
dex-এ `0x7F0B0022`, arsc-তে `0x7F0B0020`; `string/no_webview_text`
dex-এ `0x7F0D0025`, arsc-তে `0x7F0D001E`। ফলে Capacitor-এর Bridge
`findViewById(R.id.webview)`-এ কোনো ভিউ পেত না (null) → চালুর আগেই
ক্র্যাশ। v2.1.0-এর Gradle-বিল্ড APK-তে dex ও arsc হুবহু মিলত — সেটাই
ফোনে চলত। একই হাতে-বানানো APK-তে আরও দুটি ত্রুটি ছিল: ম্যানিফেস্টে
Gradle-এর মার্জ করা এন্ট্রি ছিল না (`InitializationProvider`,
`appComponentFactory`, ProfileInstallReceiver), আর সোর্সে
`usesCleartextTraffic` থাকলেও প্যাকেজ করা ম্যানিফেস্টে তা ছিল না —
তাই v2.1.2-এর http স্কিম বদল কখনো কাজই করেনি।

### v2.1.3-এ যা ঠিক করা হয়েছে

- **APK সঠিক পদ্ধতিতে আবার বানানো হয়েছে** — Gradle-এর নিজের
  ইন্টারমিডিয়েট ব্যবহার করে: Dec 4-এর Gradle বিল্ডের `stableIds.txt`
  (রিসোর্স আইডি হুবহু আগের মতোই থাকে), মার্জ করা ম্যানিফেস্ট
  (সব মার্জ এন্ট্রিসহ), মার্জ করা রিসোর্স, আর MainActivity
  `javac` + `d8` দিয়ে নতুন করে কম্পাইল। যাচাই: dex-এর ২৪০২টি রিসোর্স
  রেফারেন্সের একটিও মিলছে না — এমন নেই (০ mismatch); নতুন
  `resources.arsc` v2.1.0-এর সঙ্গে হুবহু এক (১৩৩৮টি রিসোর্স, ০ পার্থক্য)।
- **সার্ভার স্কিম আবার `https`-এ ফেরানো হয়েছে** — `http` + cleartext
  বদল বাতিল (সেটি আসল কারণ ছিল না, আর কাজও করেনি)।
- **সাইনিং একই keystore** (`~/workspace/.build-tools/debug.keystore`,
  সার্টিফিকেট SHA-256 `a007c3e0…c9d0`) — **v2.1.2-এর উপরে সরাসরি
  ইনস্টল হবে, আনইনস্টল করতে হবে না**। ডেটা Firebase লগইনেই ফিরে আসবে।
- **ডায়াগনস্টিক পাতা আরও ভালো** — `error.html` এখন দেখায় অ্যাপের
  সংস্করণ, Android ও WebView সংস্করণ, ব্যর্থ URL, আসল ভুলের বার্তা,
  আর "কপি করুন" বোতাম; `boot-diag.js` ওয়াচডগেও সংস্করণ + "Copy
  diagnostics" বোতাম আছে। MainActivity-র ফলব্যাক এখন
  `error.html?v=2.1.3&url=<ব্যর্থ URL>` খোলে।

### বদলানো হয়েছে (Changed)

- `capacitor.config.json` — `server` আবার
  `{"androidScheme":"https","errorPath":"error.html"}` (cleartext নেই)।
- `android/app/src/main/AndroidManifest.xml` —
  `android:usesCleartextTraffic="true"` সরানো হয়েছে।
- `android/.../MainActivity.java` — ফলব্যাকে সংস্করণ + ব্যর্থ URL পাঠানো হয়।
- `src/error.html`, `src/boot-diag.js` — ডায়াগনস্টিকে সংস্করণ,
  Android/WebView সংস্করণ, ব্যর্থ URL, আসল ভুল, কপি বোতাম।
- সংস্করণ 2.1.3 সর্বত্র (package.json, Android versionCode 6 /
  versionName 2.1.3, `src/app.js` About কার্ড, `src/index.html`,
  `installer/installer.nsi`)।
- **বিল্ড নোট (ভবিষ্যতের জন্য):** এই VM-এ Gradle-এর daemon সকেট
  স্যান্ডবক্সে আটকে যায় (Java → loopback TCP বন্ধ), আর Gradle wrapper
  ও sdkmanager-এর ডাউনলোড প্রক্সিতে ব্যর্থ হয় — তাই Gradle দিয়ে APK
  বানানো যায়নি। APK বানানো হয়েছে Android build-tools দিয়ে
  (`aapt2 link` + `javac` + `d8` + `zipalign` + `apksigner`), Gradle
  বিল্ডের নিজের ইন্টারমিডিয়েট (stable-ids, মার্জ ম্যানিফেস্ট, মার্জ
  রিসোর্স, কম্পাইল করা ক্লাস) ব্যবহার করে। **আর কখনো পুরনো dex-এর
  সঙ্গে নতুন রিসোর্স aapt2 দিয়ে জোড়া দেওয়া যাবে না — সেটাই এই
  বাগের কারণ।** Gradle চললে Gradle-ই ব্যবহার করতে হবে; না চললে এই
  পদ্ধতিই ফলব্যাক। Emulator-ও এই VM-এ চলে না (KVM নেই, CPU-তে VT-x
  নেই, ফ্রি RAM ~২৫৭ MB, সিস্টেম ইমেজ ডাউনলোড হয় না) — ফোনে চালিয়ে
  যাচাই করতে হবে।

### যাচাই (Verification)

- `npm test` ৪/৪ পাস (core, i18n ৩৪০ key, sync, firebase-auth)।
- `aapt2 dump badging` — package `com.digibhai.campaignmanager`,
  versionCode 6, versionName 2.1.3, sdkVersion 29, targetSdk 34,
  label "CM Software"।
- ম্যানিফেস্টে `InitializationProvider` + `appComponentFactory` আছে;
  `usesCleartextTraffic` নেই।
- R-ID যাচাই — dex বনাম নতুন arsc: ২৪০২টি রেফারেন্স মিলেছে, ০ mismatch;
  arsc v2.1.0-এর সঙ্গে হুবহু এক।
- `apksigner verify` পাস; সার্টিফিকেট SHA-256 v2.1.2-এর সঙ্গে মিলেছে
  (`a007c3e0…c9d0`)।
- লাইভ যাচাই হয়নি: ফোনে APK খুলে দেখা + PC-তে Register ও ফোনে Login
  করে সিঙ্ক যাচাই — ব্যবহারকারীকে করতে হবে।

## v2.1.2 — (5 Dec 2026)

**আগের সংস্করণ:** v2.1.1। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)। **নতুন ডিসপ্লে নাম:** CM Software (আগে পুরো নাম দেখাত)।

### কেন v2.1.2 — ব্যবহারকারীর চারটি ফিডব্যাক

1. **সাইডবারের আইকন পড়া যাচ্ছিল না** — উজ্জ্বল gradient-এর ওপর রঙিন আইকন
   মিশে যাচ্ছিল। আইকনের রং বদলানো হয়নি (ব্যবহারকারী রং পছন্দ করেছেন);
   বদলে প্রতিটি আইকনের পেছনে গাঢ় কাচের চিপ (৩৬px, অর্ধ-স্বচ্ছ গাঢ় নেভি,
   হালকা বর্ডার) বসানো হয়েছে, আর সাইডবারের gradient এক ধাপ গাঢ় করা হয়েছে।
2. **অ্যাপের নাম বদলানো হয়েছে: CM Software** — "Campaign Management
   Software by Digi Bhai" নামটা ফোনের লঞ্চারে অনেক বড় লাগত; আর CMS লিখলে
   Content Management System-এর সঙ্গে গুলিয়ে যায়, তাই **CM Software**।
   পুরো নাম ছোট সাবটাইটেল/ট্যাগলাইন হিসেবে আছে (হেডার + Settings → About)।
   Windows-এর ডেটা ফোল্ডারের নাম বদলানো হয়নি, তাই পুরনো ডেটা আগের জায়গাতেই
   থাকবে।
3. **Android APK খুলছিল না (v2.1.1)** — ফোনে ইনস্টল হলেও অ্যাপ খুলত না;
   দেখাত "Failed to start server" ধরনের ত্রুটি। ওই লেখা অ্যাপের কোডে,
   Capacitor-এ বা APK-তে কোথাও নেই — এটি ফোনের System WebView / লোকাল
   সার্ভার স্তরের ত্রুটির পাতা। সবচেয়ে সম্ভাব্য কারণ: ফোনের WebView-এর
   ডেটা নষ্ট/পুরনো হওয়া, বা `https://localhost` ভার্চুয়াল সার্ভার ওই
   ফোনের WebView-এ লোড হতে না পারা। ঠিক করা হয়েছে চার স্তরে:
   (ক) লোকাল সার্ভারের স্কিম `https` থেকে `http`-তে বদলানো হয়েছে
   (TLS আর জড়িত নয় — Capacitor-এর পরিচিত ফলব্যাক); (খ) মূল পাতা লোড
   না হলে Capacitor-এর `errorPath` এখন `error.html` ডায়াগনস্টিক পাতা
   দেখায়; (গ) অ্যাপ ১০ সেকেন্ডে চালু না হলে `boot-diag.js` ওয়াচডগ
   বাংলায় ডায়াগনস্টিক ওভারলে দেখায় (ডিভাইসের তথ্যসহ); (ঘ) MainActivity-তে
   নেটিভ ফলব্যাক — লোড ত্রুটির ৪ সেকেন্ড পরেও পাতা না খুললে APK-র ভেতর
   থেকেই `file:///android_asset/public/error.html` খোলে (লোকাল সার্ভার
   ছাড়াই চলে)। আর কখনো ফাঁকা/মরা স্ক্রিন নয় — সবসময় কারণ ও করণীয় দেখাবে।
   **সতর্কতা:** স্কিম বদলের কারণে ফোনের পুরনো লোকাল ডেটা
   (`https://localhost` origin) নতুন origin-এ দেখা যাবে না; লগইন করলে
   Firebase থেকে ডেটা ফিরে আসবে (আর `.itcb` ব্যাকআপ তো আছেই)।
4. **চওড়া টেবিলের স্ক্রলবার নিচে হারিয়ে যেত (Campaigns & Transactions,
   Customers)** — টেবিল স্ক্রিনের চেয়ে চওড়া হলে তার horizontal scrollbar
   থাকত লম্বা টেবিলের একদম নিচে; অনেক row থাকলে স্ক্রলবার খুঁজতে পুরো
   টেবিলের শেষ পর্যন্ত যেতে হতো। এখন প্রতিটি `.tablewrap`-এর উচ্চতা
   viewport-এর সঙ্গে বাঁধা (ডেস্কটপে `100dvh − 230px`, ফোনে
   `100dvh − 480px` — ফোনে ফিল্টার টুলবার ~৪ লাইনে ভাঁজ হয় বলে বেশি
   জায়গা রাখা হয়েছে), তাই row গুলো wrapper-এর ভেতরেই স্ক্রল হয় আর
   horizontal scrollbar সবসময় wrapper-এর নিচের কিনারায় — অর্থাৎ
   স্ক্রিনের নিচে — চোখের সামনে থাকে। Sticky হেডার (`th`) আগের মতোই
   row স্ক্রল করলেও ওপরে আটকে থাকে। ৩০টি লেনদেন + ২৫ জন কাস্টমার দিয়ে
   যাচাই: ডেস্কটপ ও ফোন — দুই জায়গাতেই row একদম নিচে স্ক্রল করার পরও
   scrollbar স্ক্রিনের ভেতরে থাকে ও কাজ করে (Transactions: ডেস্কটপে
   নিচের কিনারা ৭৫০/৮০০px, ফোনে ৭৫১/৮৪৪px; Customers: ৭০১/৮০০px ও
   ৬৪৭/৮৪৪px)। এই নিয়ম সব চওড়া টেবিলে একইভাবে লাগে (লেনদেন,
   কাস্টমার, ফান্ড, রিপোর্ট)।

### আরও বদল

- **ন্যূনতম Android সংস্করণ এখন Android 10 (API 29)** — নিরাপত্তার জন্য
  (আগে API 22 ছিল)। Android 10-এর নিচে অ্যাপ ইনস্টল/চলবে না। targetSdk 34-ই
  আছে।
- **GitHub Release চালু হয়েছে** — v2.1.2 থেকে প্রতিটি সংস্করণ
  [Releases](https://github.com/rifat877665-beep/campaign-management-software-by-digi-bhai/releases)-এ
  পাওয়া যাবে (Setup.exe, APK, Portable, Windows zip, সোর্স zip)।
- **GitHub সিঙ্ক পুরোপুরি তুলে দেওয়া হয়েছে (v2.1.2, ব্যবহারকারীর সিদ্ধান্ত)**
  — Firebase-ই এখন একমাত্র সিঙ্ক পদ্ধতি। Settings-এর GitHub সেকশন
  (repo owner/name, token, Test connection, Save) নেই; GitHub অ্যাডাপ্টার
  (`src/sync-github.js`), তার Settings UI, main/preload-এর GitHub IPC,
  GitHub টেস্ট ও `GITHUB-SYNC-SETUP.md` ডক — সব মুছে দেওয়া হয়েছে। CSP
  থেকে `api.github.com` সরানো হয়েছে। `.itcb` ব্যাকআপ/রিস্টোর আলাদা
  ফিচার হিসেবে আগের মতোই আছে। (যারা আগে GitHub সিঙ্ক ব্যবহার করতেন:
  Firebase-এ রেজিস্টার/লগইন করলেই সিঙ্ক চলবে; পুরনো `github-config.json`
  থাকলে তা আর পড়া হয় না।)
- **নতুন ওপেন-সোর্স README.md** — রিপো রুটে ইংরেজি মূল লেখা + সংক্ষিপ্ত
  বাংলা সারাংশ: অ্যাপটি কী, কেন, কীভাবে চলে, ফিচার, ডাউনলোড, রোডম্যাপ।
- **সাইনিং সতর্কতা:** আগের ডিবাগ keystore এই VM-এ আর নেই (আগের
  বিল্ড `/root/.android/debug.keystore` ব্যবহার করেছিল, যা VM বদলে মুছে
  গেছে)। v2.1.2 APK নতুন keystore
  (`~/workspace/.build-tools/debug.keystore`, ভবিষ্যতের বিল্ডেও এটাই
  ব্যবহার করতে হবে) দিয়ে সাইন করা — তাই **পুরনো অ্যাপ আনইনস্টল করে
  তারপর v2.1.2 ইনস্টল করতে হবে** (আপডেট হিসেবে বসবে না)। লগইন করলে ডেটা
  Firebase থেকে ফিরে আসবে।

### বদলানো হয়েছে (Changed)

- `capacitor.config.json` — `appName` "CM Software"; `server` এখন
  `{"androidScheme":"http","cleartext":true,"errorPath":"error.html"}`।
- `android/variables.gradle` — `minSdkVersion` 22 → 29।
- `android/app/src/main/res/values/strings.xml` — `app_name` ও
  `title_activity_main` "CM Software"।
- `android/app/src/main/AndroidManifest.xml` —
  `android:usesCleartextTraffic="true"` যোগ।
- `android/.../MainActivity.java` — WebViewListener ফলব্যাক (ওপরে দেখুন)।
- `src/index.html` — `<title>` ও ব্র্যান্ড "CM Software", সাবটাইটেলে পুরো
  নাম; `boot-diag.js` স্ক্রিপ্ট যোগ; সংস্করণ 2.1.2।
- `src/i18n.js` — `app.name` "CM Software" / "সিএম সফটওয়্যার"; নতুন
  `app.full` (পুরো নাম, EN+BN)।
- `src/app.js` — Settings → About কার্ডে "CM Software" + পুরো নাম;
  সংস্করণ 2.1.2; `window.__CMSDB_READY__` ফ্ল্যাগ (boot watchdog-এর জন্য)।
- `main.js` — উইন্ডো টাইটেল "CM Software"; ডেটা ফোল্ডারের নাম আগেরটাই
  (`APP_NAME` আলাদা রাখা হয়েছে)।
- `package.json` — সংস্করণ 2.1.2; `cap:init` নাম "CM Software"।
- `android/app/build.gradle` — versionCode 5, versionName 2.1.2।
- `installer/installer.nsi` — APPVER 2.1.2 (APPNAME/EXE আগেরটাই, তাই
  ইনস্টল ফোল্ডার ও ডেটা ফোল্ডার বদলাবে না)।
- নতুন ফাইল: `src/error.html` (ডায়াগনস্টিক পাতা), `src/boot-diag.js`
  (স্টার্টআপ ওয়াচডগ)।
- README.md — নতুন ওপেন-সোর্স README (ইংরেজি + বাংলা সারাংশ)।
- পরীক্ষা: `npm test` ৫/৫ পাস (i18n ৩৫৫টি key); আসল Electron অ্যাপ
  headless QA (xvfb + CDP) — টাইটেল/ব্র্যান্ড "CM Software", আইকন চিপ
  ৩৬px গাঢ় ব্যাকগ্রাউন্ড, সংস্করণ 2.1.2, Margin ডিফল্টভাবে লুকানো,
  eye বাটনে দেখা/লুকানো কাজ করে, লগইন স্ক্রিন আছে, ডেস্কটপ ১২৮০px ও
  ফোন ৩৯০px স্ক্রিনশট যাচাই করা হয়েছে। APK: `aapt2 dump badging` —
  package `com.digibhai.campaignmanager`, versionCode 5, versionName
  2.1.2, sdkVersion 29, targetSdk 34, label "CM Software"; apksigner
  verify পাস। টেবিল স্ক্রলবার QA (২৫ কাস্টমার + ৩০ লেনদেন): ডেস্কটপ
  ১২৮০×৮০০ ও ফোন ৩৯০×৮৪৪ — দুই জায়গাতেই Transactions ও Customers
  টেবিলে row একদম নিচে স্ক্রল করার পরও horizontal scrollbar স্ক্রিনের
  ভেতরে থাকে ও কাজ করে; কনসোল এরর ০। লাইভ লগইন/সিঙ্ক যাচাই হয়নি (ব্যবহারকারীকে PC-তে Register
  ও ফোনে Login করে দেখতে হবে)।

## v2.1.1 — (5 Dec 2026)

**আগের সংস্করণ:** v2.1.0। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)।

### কেন v2.1.1

1. **সাধারণ ব্যবহারকারীর জন্য সিঙ্কের সেটআপ আর নেই** — v2.1.0-তে প্রত্যেক
   ব্যবহারকারীকে নিজে Firebase প্রজেক্ট বানিয়ে কনফিগ বসাতে হতো, যা সাধারণ
   মানুষের জন্য খুব জটিল ছিল। v2.1.1-এ Digi Bhai-এর শেয়ার করা Firebase
   প্রজেক্ট (`digi-bhai-campaign`, ফ্রি Spark plan) অ্যাপের সঙ্গেই বসানো
   থাকে — ব্যবহারকারী শুধু অ্যাপে রেজিস্টার করলেই সিঙ্ক চালু হয়। apiKey
   প্রকাশ্য (public) by design; আসল সুরক্ষা Firebase Auth + Firestore
   Rules-এ (প্রত্যেকে শুধু নিজের `uid`-র ডেটাই পড়তে/লিখতে পারে)।
2. **ফোনের UI ঠিক করা হয়েছে** — Settings স্ক্রিন ফোনে দুই কলামে ভেঙে
   যাচ্ছিল (ইনলাইন স্টাইল মোবাইল নিয়মকে হারিয়ে দিচ্ছিল), এখন এক কলামে
   পরিষ্কারভাবে দেখায়। টপবারের EN | বাংলা সুইচারের হাইলাইট এখন ভাষা
   বদলালেই সঙ্গে সঙ্গে বদলায় (আগে পুরনো ভাষাতেই আটকে থাকত — ভাষা বদলাত
   ঠিকই, শুধু রং বদলাত না)। সব বোতামে চাপলে (:active) স্পষ্ট রং বদল
   যোগ হয়েছে, প্রাইমারি বোতাম ও ইনপুট ফোনে ৪৪px টাচ-টার্গেট, লম্বা মান
   (ডিভাইস আইডি, ইমেইল) এখন ভেঙে দেখায়।

### বদলানো হয়েছে (Changed)

- `src/firebase-config.js` এখন রিপো ও সোর্স zip-এ থাকে (শেয়ার করা প্রজেক্ট) —
  `.gitignore` থেকে সরানো হয়েছে; `firebase-config.example.js` এখন শুধু
  নিজের প্রজেক্ট চাইলে ব্যবহারের জন্য।
- সিঙ্কের হিন্ট লেখা (`sync.cloudHint`, `auth.notConfigured`) v2.1.1-এর
  সঙ্গে মিলিয়ে বদলানো হয়েছে — এখন "লগইন করলেই সিঙ্ক চালু হবে" লেখা দেখায়।
- README, SYNC-SETUP.md, INSTALL-BINARIES.md — v2.1.1 অনুযায়ী হালনাগাদ:
  সাধারণ ব্যবহারকারীর আর Firebase সেটআপ লাগে না; নিজের প্রজেক্টের ধাপগুলো
  শুধু ডেভেলপারদের জন্য রাখা হয়েছে।
- **লোগো রিফ্রেশ (CAS ব্র্যান্ড প্যাকেজ)** — ব্যবহারকারীর দেওয়া
  `CAS_Original_Logo_Software_Asset_Package` থেকে: নতুন symbol হেডারে
  (`src/assets/logo.png`), হরাইজন্টাল মাস্টার লোগো Settings → About
  কার্ডে সাদা টাইলে (`src/assets/cas/CAS-Primary-Horizontal-1200x617.png`
  — লোগো সাদা ব্যাকগ্রাউন্ডের, তাই ডার্ক হেডারে সরাসরি বসানো যায়নি);
  `build/icon.png` + `build/icon.ico` নতুন 512 symbol থেকে; APK আইকন
  `CAS-Android-Icon` (সব density: 48/72/96/144/192); favicon নতুন
  (ICO/PNG/Apple touch); পুরনো লোগো `src/assets/logo-original.png`
  হিসেবে ব্যাকআপে রাখা হয়েছে। লোগো আবার আঁকা বা রং বদলানো হয়নি।
- **ফিচার আইকন (নেভিগেশন)** — ১৬টি আইকন `src/assets/icons/`-এ
  (SVG + PNG): নেভিগেশনে SVG বসেছে — Dashboard → analytics, Customers →
  audience, Campaigns → campaigns, Ad Fund → billing, Reports → reports,
  Settings → settings। বাকি আইকন (automation, funnels, leads, messages,
  scheduler, tasks, team, templates ইত্যাদি) ভবিষ্যতের মডিউলের জন্য রাখা
  হয়েছে।
- **থিম ও ফন্ট** — CAS রং ঠিকমতো বসানো হয়েছে (navy `#0B1F4E`, blue
  `#006CFF`, cyan `#00C6FF`, purple `#7A00FF`, magenta `#FF22FF`, হালকা
  ব্যাকগ্রাউন্ড `#F5F7FF`; গ্রেডিয়েন্ট cyan → blue → purple)।
  Poppins (শিরোনাম) + Inter (মূল লেখা) ফন্ট অফলাইনে বান্ডল করা হয়েছে
  (`src/assets/fonts/`) — ইন্টারনেট ছাড়াই চলে; বাংলা লেখা আগের মতো
  সিস্টেমের বাংলা ফন্টে দেখায়।
- **স্ক্রলবার + পলিশ** — PC-তে স্ক্রলবার এখন পাতলা, গোল ও থিমযুক্ত
  (light/dark দুটোতেই); বোতাম/কার্ড/ফোকাস রং ব্র্যান্ড রঙের সঙ্গে মিলানো
  হয়েছে। লেআউট ও থিমের ধরন একই আছে।
- **মার্জিন গোপনীয়তা (Dashboard)** — "আপনার মার্জিন / কমিশন" ও
  আনুমানিক লাভ ডিফল্টে লুকানো (`•••`) থাকে — প্রত্যেকবার লোডে, কখনো
  সংরক্ষণ করা হয় না। 👁️ **দেখান** বোতামে চাপলে দেখা যায়, আবার চাপলে
  বা পেজ ছেড়ে গেলে আবার লুকিয়ে যায়। মাসিক চার্টের লাভের বার ও লেজেন্ডও
  লুকানো থাকলে দেখায় না। কারণ: ক্লায়েন্ট কখনো ড্যাশবোর্ড দেখে — লাভ
  তাদের চোখে পড়া যাবে না। নতুন i18n key: `dash.showMargin` /
  `dash.hideMargin` (EN + BN)।
- **বিল্ড নোট** — এই VM-এ `SetCompressor /SOLID lzma` দিয়ে NSIS
  Setup.exe বানাতে গেলে makensis বাস এররে (exit 135) ভেঙে যায় —
  তাই `installer/installer.nsi`-এ এখন সাধারণ (non-solid) `lzma`
  কমপ্রেশন ব্যবহার করা হয়; Setup.exe একটু বড় হয় (~৮৬ MB), কাজ একই।

### জানা সীমা (Notes / Limits — সত্য কথা, স্পষ্ট করে)

- **লাইভ Firebase-এ লগইন এই VM-এ যাচাই করা যায়নি** — কোনো আসল
  ব্যবহারকারী অ্যাকাউন্ট বানানো হয়নি, Firestore-এ কিছু লেখা হয়নি।
  যাচাই করা হয়েছে: `npm test` (৫/৫), headless Electron smoke test
  (পিল 🔑 লগইন প্রয়োজন, Register/Login/Forgot বোতাম আছে, কোনো console
  error নেই), ফোন ভিউপোর্টে (৩৯০×৮৪৪) স্ক্রিনশট যাচাই, ভাষা সুইচারের
  হাইলাইট পরীক্ষা।
- কোড-সাইনিং সার্টিফিকেট নেই (SmartScreen সতর্কবার্তা থাকবে), APK
  debug-signed — v2.1.0-এর মতোই।

---

## v2.1.0 (5 Dec 2026)

**আগের সংস্করণ:** v2.0.0। **অ্যাপ আইডি:** `com.digibhai.campaignmanager` (একই)।

### কেন v2.1.0 (ব্যবহারকারীর রিপোর্ট থেকে)

1. Windows Portable EXE "ইনস্টল হয় না" — সেটা ডিজাইন অনুযায়ীই ছিল (পোর্টেবল
   ইনস্টলার নয়)। এবার আসল **NSIS Setup.exe** বানানো হয়েছে (ডেস্কটপ শর্টকাট,
   Start Menu, Uninstall এন্ট্রিসহ)।
2. PC ↔ ফোন সিঙ্ক কোনো দিকেই কাজ করছিল না — কারণ কোনো ক্লাউডই সেটআপ করা
   ছিল না (Firebase কখনো কনফিগার হয়নি, অ্যাপ সৎভাবে `cloud-off` দেখাচ্ছিল)।
   ব্যবহারকারীর সিদ্ধান্ত অনুযায়ী **Firebase Email/Password লগইন + Firestore
   সিঙ্ক এখন প্রাথমিক পদ্ধতি**: অ্যাপে একবার রেজিস্টার করে PC ও ফোনে একই
   অ্যাকাউন্টে লগইন করলেই দুই দিকে আপনা-আপনি সিঙ্ক হয় (রিয়েলটাইম)।
   GitHub সিঙ্ক (প্রাইভেট repo + প্রতি-ডিভাইস টোকেন) ঐচ্ছিক বিকল্প হিসেবে
   আছে — GitHub অ্যাকাউন্ট বাধ্যতামূলক নয়।
3. "ডেটা ইনপুট নেয় না" — আসল অ্যাপ headless চালিয়ে (Electron + ফোনের
   localStorage পথ, দুটোতেই) পুনরায় যাচাই করা হয়েছে: কাস্টমার/লেনদেন/ফান্ড
   সংরক্ষণ, ডিস্কে লেখা, আবার চালু করলে ডেটা থাকা, v1 থেকে মাইগ্রেশন — সব
   ঠিকঠাক কাজ করে। স্থানীয় সংরক্ষণে কোনো বাগ পাওয়া যায়নি; সমস্যাটি ছিল
   সিঙ্কের অভাব (এক ডিভাইসের ডেটা অন্য ডিভাইসে কখনো যেত না)। বিস্তারিত:
   `build-logs/v2.1-diagnosis.md`।

### যোগ করা হয়েছে (Added)

- **Firebase Email/Password লগইন + Firestore সিঙ্ক — প্রাথমিক পদ্ধতি
  (`src/sync-firebase.js`)** — v2.0.0-এর anonymous auth সরিয়ে আসল
  ব্যবহারকারী-অ্যাকাউন্ট আনা হয়েছে: Settings → অ্যাকাউন্ট-এ **রেজিস্টার**,
  **লগইন**, **লগআউট** ও **পাসওয়ার্ড ভুলে গেছেন?** (Firebase নিজেই রিসেট
  ইমেইল পাঠায় — নিজের সার্ভার লাগে না)। Google সাইন-ইন নেই। ডেটা প্রতি
  ব্যবহারকারীর আলাদা (`users/{uid}/`), Firestore Rules শুধু নিজের `uid`-ই
  পড়তে/লিখতে দেয়। লগইন করা থাকলে অন্য ডিভাইসের বদল রিয়েলটাইম লিসেনারে
  কয়েক সেকেন্ডের মধ্যে চলে আসে। লগইন না করা থাকলে পিল 🔑 **লগইন প্রয়োজন**
  দেখায় — ডেটা তবুও এই ডিভাইসে ঠিকঠাক চলে। সেটআপ: [SYNC-SETUP.md](SYNC-SETUP.md)
  (ফ্রি Firebase প্রজেক্ট, Email/Password auth + Firestore চালু, কনফিগ
  বসানো, Rules পেস্ট করা; apiKey প্রকাশ্য — সুরক্ষা Auth + Rules-এ)।
- **GitHub সিঙ্ক (`src/sync-github.js`) — ঐচ্ছিক বিকল্প** — প্রাইভেট repo-তে একটাই ফাইল
  (`cmsdb-data.json`); GitHub REST Contents API; GET → `Sync.mergeDb`
  (last-write-wins) → PUT (sha সহ); 409 হলে একবার pull-merge-retry; ৬০
  সেকেন্ডে poll + online/focus-এ সিঙ্ক। Settings → Sync-এ GitHub অংশ:
  owner/repo/token (password ফিল্ড), Test connection, Save, Sync now।
  স্ট্যাটাস পিলে GitHub অবস্থা দেখায়: `github-off` / `syncing` / `synced` /
  `pending-N` / `error`। সেটআপ: [GITHUB-SYNC-SETUP.md](GITHUB-SYNC-SETUP.md)।
  Firebase কনফিগ থাকলে অ্যাপ Firebase-ই ব্যবহার করে — GitHub তখন লাগে না।
- **টোকেন নিরাপত্তা** — টোকেন শুধু এই ডিভাইসে থাকে: Electron-এ
  `userData/github-config.json` (mode 0600, IPC দিয়ে পড়া/লেখা), ফোন/ওয়েবে
  আলাদা localStorage key। টোকেন কখনো db-তে, সিঙ্কের পেলোডে, `.itcb`
  ব্যাকআপে বা লগে যায় না (main.js ও sync-github.js — দুই জায়গাতেই ছেঁটে
  ফেলা হয়; `test/github-sync.test.js` এটি যাচাই করে)।
- **আসল NSIS ইনস্টলার** — `Campaign-Management-Software-by-Digi-Bhai-Setup-2.1.0.exe`
  (Linux-এ নেটিভ makensis 3.09 দিয়ে বানানো; electron-builder-এর wine ধাপ
  ব্যর্থ হয়েছিল — wine32 প্যাকেজ ইনস্টল করা যায়নি, দেখুন নিচে জানা সীমা)।
- **Settings-এ সংরক্ষণ diagnostics + "Test save" বোতাম** — শেষ সংরক্ষণের
  ফলাফল (ঠিক আছে/ব্যর্থ + কারণ) Settings-এ লেখা থাকে; Test save একটি
  পরীক্ষার রেকর্ড লিখে ডিস্ক থেকে আবার পড়ে পাস/ফেল জানায়।
- **CSP ঠিক করা** — `index.html`-এর inline `onerror` হ্যান্ডলার সরানো হয়েছে
  (CSP সেটি আটকে কনসোল এরর দিচ্ছিল); `connect-src`-এ `https://api.github.com`
  যোগ করা হয়েছে।
- **টেস্ট** — `test/github-sync.test.js` যোগ হয়েছে: mocked GitHub API দিয়ে
  দুই-ডিভাইস সিমুলেশন (A→B, B→A), tombstone ডিলিট, 409 retry, টোকেন কখনো
  পেলোডে যায় না, testConnection-এর সব পথ। `test/firebase-auth.test.js`
  যোগ হয়েছে: mocked Firebase SDK দিয়ে রেজিস্টার/লগইন/লগআউট, পাসওয়ার্ড
  রিসেট, ভুল লগইনে এরর-কোড ম্যাপিং, দুই-ডিভাইস সিমুলেশন (A→B, B→A),
  tombstone ডিলিট অন্য ডিভাইসে পৌঁছানো, সেটিংস রাউন্ড-ট্রিপ, রিয়েলটাইম
  subscribe, অন্য ব্যবহারকারীর ডেটা আলাদা থাকা। `npm test`-এ পাঁচটি টেস্টই
  পাস করে (পরপর পাঁচবার চালিয়ে যাচাই করা)।
- **সিঙ্কের দুটি আসল ত্রুটি ঠিক করা** — (১) Firebase-এ মুছে ফেলা রেকর্ড অন্য
  ডিভাইসে মুছত না (tombstone শুধু লোকালেই থাকত): এখন `users/{uid}/meta/tombstones`
  ডকুমেন্টে tombstone ক্লাউডেও লেখা হয় (আগেরটার সঙ্গে মিলিয়ে), pull-এ পড়া
  হয়। (২) pull-এর `updatedAt > since` ফিল্টারে একই মিলিসেকেন্ডে তৈরি রেকর্ড
  বাদ পড়ে যেত: এখন `>=` ব্যবহার হয় (mergeDb idempotent বলে দুবার এলেও ক্ষতি নেই)।

### বদলানো হয়েছে (Changed)

- সংস্করণ 2.1.0 (Android `versionCode` 3, `versionName` "2.1.0")।
- সিঙ্কের সুপারিশ করা পথ এখন **Firebase লগইন সিঙ্ক** ([SYNC-SETUP.md](SYNC-SETUP.md));
  GitHub ঐচ্ছিক বিকল্প হিসেবে আছে ([GITHUB-SYNC-SETUP.md](GITHUB-SYNC-SETUP.md))।
  Firebase কনফিগ থাকলে অ্যাপ Firebase-ই ব্যবহার করে; না থাকলে GitHub।
- Firebase অ্যাডাপ্টার আর anonymous নয় — লগইন করা ব্যবহারকারী ছাড়া সিঙ্ক
  হয় না; v2.0.0-এর anonymous পথ সরানো হয়েছে।
- i18n কী 304 → 352 (Firebase অ্যাকাউন্ট + GitHub + diagnostics)।

### জানা সীমা (Notes / Limits — সত্য কথা, স্পষ্ট করে)

- **সিঙ্ক চালাতে ব্যবহারকারীকে নিজে Firebase সেটআপ করতে হবে** — ফ্রি প্রজেক্ট,
  Email/Password auth + Firestore চালু, কনফিগ বসানো, Rules পেস্ট করা
  ([SYNC-SETUP.md](SYNC-SETUP.md), প্রায় ১৫ মিনিট)। সেটআপ না হওয়া পর্যন্ত
  পিল 🔑 লগইন প্রয়োজন / `GitHub বন্ধ` দেখাবে। লাইভ Firebase-এ লগইন এই
  VM-এ যাচাই করা যায়নি (ব্যবহারকারীর Firebase প্রজেক্ট লাগে) — কোড +
  mocked টেস্ট + UI যাচাই করা হয়েছে।
- **GitHub সিঙ্ক ঐচ্ছিক** — ব্যবহার করতে চাইলে প্রাইভেট repo +
  fine-grained টোকেন (Contents read+write, শুধু ওই repo) নিজে বানাতে হবে।
- **কোড-সাইনিং সার্টিফিকেট নেই** — প্রথমবার ইনস্টলের সময় Windows SmartScreen
  সতর্কবার্তা দেখাতে পারে (More info → Run anyway)।
- **NSIS ইনস্টলার সম্পর্কে** — electron-builder-এর NSIS ধাপ Linux-এ wine
  দিয়ে চলে; এই VM-এ wine32 ইনস্টল করা যায়নি (apt resolver ভেঙে যায়),
  তাই electron-builder ব্যর্থ হয় (আংশিক ২৯১ KB ফাইল তৈরি হয়েছিল — সেটি
  মুছে ফেলা হয়েছে)। আসল ইনস্টলারটি নেটিভ makensis 3.09 দিয়ে প্রজেক্টের
  `installer/installer.nsi` থেকে বানানো হয়েছে ও যাচাই করা হয়েছে (PE32
  Nullsoft Installer, ৮২,৯৫৫,১৫৩ বাইট)। VM রিস্টার্ট হলে apt-ইনস্টল করা
  makensis/wine মুছে যেতে পারে — তখন apt cache-এর `.deb` থেকে আবার বের
  করে (`dpkg-deb -x`) চালানো যায়।
- APK debug-signed (Play Store সাইন নয়) — ফোনে "Install unknown apps"
  অনুমতি একবার দিতে হয়।
- ভাষা, থিম, ডিভাইসের নাম ও GitHub টোকেন — প্রতি ডিভাইসে আলাদা থাকে, সিঙ্ক হয় না।

---

## পরিকল্পনা (Roadmap — ভবিষ্যতের সংস্করণ, এখনো বানানো হয়নি)

### v2.2 (পরিকল্পিত) — Google লগইন + Drive ব্যাকআপ + ইন-অ্যাপ আপডেট

**Google লগইন (ইমেইল/পাসওয়ার্ডের পাশাপাশি, বদলে নয়)** — Google
সাইন-ইন আসবে, তবে ইমেইল/পাসওয়ার্ড লগইন থাকবেই; ব্যবহারকারী যেকোনো
একটি দিয়ে লগইন করতে পারবে। Google লগইন, Drive ব্যাকআপ ও ইন-অ্যাপ
আপডেটার — তিনটিই একই Google OAuth সেটআপে চলে বলে একসঙ্গে v2.2-এ আসছে।

**ইন-অ্যাপ আপডেটার (ডিজাইন — v2.1.1-এ বানানো হয়নি, v2.2-এ আসবে):**
Settings-এ "আপডেট চেক করুন / নতুন সংস্করণ" বোতাম থাকবে; অ্যাপ GitHub
Release থেকে সর্বশেষ সংস্করণের খবর নেবে, নতুন Setup.exe (PC) বা APK
(Android) GitHub Releases থেকে ডাউনলোড করে একই জায়গায় ইনস্টল করবে —
PC: একই ইনস্টল লোকেশন; Android: একই প্যাকেজ + বেশি versionCode, আনইনস্টল
ছাড়াই — ব্যবহারকারীর ডেটা অপরিবর্তিত থাকবে। APK ডাউনলোড লিংক অ্যাপের
ভেতরেও দেখানো হবে।

Google লগইন + ব্যবহারকারীর নিজের Google Drive-এ (লুকানো `appDataFolder`)
স্বয়ংক্রিয় ব্যাকআপ ও সেখান থেকে রিস্টোর — সফটওয়্যার মুছে গেলেও ডেটা ফিরে
পাওয়া যাবে। মনে রাখবেন: Firebase সিঙ্ক থাকলেই লগইন করলে ডেটা ফিরে আসে;
Drive ব্যাকআপ হবে দ্বিতীয় নিরাপত্তা-জাল + ব্যবহারকারীর চোখে দেখা ব্যাকআপ।
এর জন্য Google Cloud OAuth সেটআপ ও consent-screen যাচাইয়ের বিষয় আছে।

### v2.3 (পরিকল্পিত) — Meta খরচ সিঙ্ক, হাইব্রিড মডেল (লোকাল MCP সার্ভার — optional, opt-in, off by default)

ব্যবহারকারীর দীর্ঘমেয়াদি ভিশন: **সার্ভার ছাড়া (serverless) ক্যাম্পেইন
ম্যানেজমেন্ট সফটওয়্যার**। আজকের কাজের ধারা: ক্লায়েন্ট টাকা পাঠায় →
ব্যবহারকারী ডলার কেনে → ক্যাম্পেইন চালায় → খরচ হাতে লিখে → প্রত্যেক
ক্লায়েন্টকে মেসেজ বানিয়ে পাঠায়। v2.3-এ এই ধারার খরচ আপডেটের অংশটি
আধা-স্বয়ংক্রিয় হবে — হাইব্রিড মডেলে:

1. **লোকাল MCP সার্ভার (অ্যাপের ভেতরে, Electron/PC)** — অ্যাপের ভেতরেই
   একটি ছোট MCP সার্ভার চলবে, যার সঙ্গে শুধু ব্যবহারকারীর নিজের Muse
   যুক্ত হতে পারবে। অন্য কোনো AI এজেন্ট নয়, অন্য কোনো ওয়েবসাইট নয়;
   অ্যাপে কোনো Meta টোকেন রাখা হবে না।
2. **MCP সংযোগ ঐচ্ছিক (optional, opt-in, off by default)** — MCP
   ডিফল্টে বন্ধ থাকবে; অ্যাপ MCP ছাড়াই পুরোপুরি চলবে। যার ইচ্ছা সে
   Settings-এর টগল দিয়ে চালু করে যুক্ত করবে, যার ইচ্ছা নেই সে
   কেবল চালুই করবে না — কোনো কিছু আটকাবে না।
3. **MCP-এর কাজ ঠিক তিনটি — এর বাইরে কিছু নয়** — (১) প্রতি-ক্লায়েন্ট
   খরচ ও বাকি ব্যালান্স পড়া/ট্র্যাক করা; (২) দৈনিক খরচের হিসাব দেওয়া
   (ইনপুট); (৩) ব্যবহারকারী বললে নতুন কাস্টমার যোগ করা — নাম, পেজের
   নাম, ফোন নম্বর, ঠিক যেমন বলা হয়। ফান্ড/রেট/পার্সেন্টেজের কোনো টুল
   নেই, অন্য কোনো লেখা নেই, কোনো ডিলিট নেই। বাকি সবকিছু অ্যাপে হাতে
   করতে হয়।
4. **অডিট লগ** — MCP দিয়ে করা প্রতিটি লেখা (write) অডিট লগে রেকর্ড
   থাকবে — কখন, কী বদলানো হয়েছে, তা দেখা যাবে।
5. **কাজের ধারা** — Muse আগের মতো Ads Manager থেকে খরচ দেখে
   (read-only); ব্যবহারকারী বললে Muse MCP দিয়ে অ্যাপে খরচ আপডেট করে
   দেয়। ফান্ড − খরচ = প্রতি ক্লায়েন্ট/ক্যাম্পেইন ব্যালান্স (ফান্ড
   ঢোকানোর সময় ডলার কেনার রেটসহ)।
6. **$5 সতর্কবার্তা** — কোনো ক্লায়েন্টের ব্যালান্স $5-এর নিচে নামলে
   Muse সেটা চিহ্নিত করে তৈরি WhatsApp মেসেজ + এক-ট্যাপ wa.me লিংক দেবে;
   ব্যবহারকারী নিজে পাঠাবে। WhatsApp Business API দিয়ে পুরো স্বয়ংক্রিয়
   পাঠানো পরের ধাপ, v2.3-এ নয়।
7. **হাতে লেখা সবসময় থাকবে** — ম্যানুয়াল এন্ট্রি কখনো বন্ধ হবে না;
   MCP শুধু একটি অতিরিক্ত পথ।

**ফান্ড ম্যানেজমেন্ট সবসময় হাতে (HARD RULE)** — ফান্ড ব্যবহারকারীর
নিজের হিসাব: কত ডলার কিনবে, রেট ও পার্সেন্টেজ কখনো বাড়ে কখনো কমে —
এই সমন্বয়গুলো শুধু অ্যাপের ভেতরে হাতে করা কন্ট্রোল দিয়েই হবে (ডলার
যোগ করা, রেট বদলানো, পার্সেন্টেজ বদলানো)। কখনো স্বয়ংক্রিয় নয়, কখনো
MCP দিয়ে নয়। তাই v2.3-এ ঠিক দুটো জিনিস যোগ হবে: (১) ম্যানুয়াল ফান্ড
কন্ট্রোল (ডলার যোগ, রেট ও পার্সেন্টেজ সমন্বয়) এবং (২) Muse/MCP
হাইব্রিডে স্বয়ংক্রিয় দৈনিক খরচ ইনপুট।

আগের পরিকল্পনা (অ্যাপের ভেতরে সরাসরি Meta Marketing API + Firebase
scheduled function) এই হাইব্রিড মডেল দিয়ে বদলে গেছে (৫ Dec 2026,
ব্যবহারকারীর নিশ্চিত সিদ্ধান্ত)। v2.1.1-এ এর কোনো কোড নেই।

**নিশ্চিত (৫ Dec 2026, ব্যবহারকারীর সিদ্ধান্ত):** v2.3 হবে হাইব্রিড —
(১) প্রতিদিন ১২:০০-এ প্রতি-ক্লায়েন্ট ব্যালান্স রিপোর্ট (ফান্ড − খরচ =
বাকি ব্যালান্স, $5-এর নিচে সতর্কতা + তৈরি WhatsApp মেসেজ), (২) দৈনিক
খরচের CSV ইমপোর্ট — Ads Manager থেকে এক্সপোর্ট করা খরচ একসাথে ঢোকানো
যাবে, হাতে একটা একটা লেখার বদলে। ম্যানুয়াল এন্ট্রি সবসময় থাকবে; পুরো
স্বয়ংক্রিয় Meta API সিঙ্ক নয়। MCP-এর ৪টি টুল v2.2.0-এ বানানো হয়েছে,
তাই v2.3-এ নতুন থাকবে এই দুটোই (রিপোর্ট + ইমপোর্ট)।

---

## v2.0.0

**আগের সংস্করণ:** v1.0.0 “ITC-CB Tracker” (Electron Windows ডেস্কটপ অ্যাপ)
**নতুন নাম:** Campaign Management Software by Digi Bhai
**অ্যাপ আইডি:** `com.digibhai.campaignmanager`
**প্ল্যাটফর্ম:** Windows ডেস্কটপ (Electron 33) + Android (Capacitor 6.2.4) — একটাই `src/` কোডবেস

---

### রাখা হয়েছে (Kept — v1-এর সবকিছু)

v1-এর সব ফিচার v2-তেও আছে, একইভাবে কাজ করে:

- কাস্টমার পরিচালনা (customers)
- লেনদেন (transactions)
- অ্যাড ফান্ড (ad fund)
- রিপোর্ট (reports)
- WhatsApp মেসেজ
- Excel ইমপোর্ট
- `.itcb` ব্যাকআপ (Export/Import)

**সবচেয়ে গুরুত্বপূর্ণ:** হিসাবের নিয়ম (`src/core.js`) v1 থেকে **হুবহু একই** — গণিত একটুও বদলানো হয়নি।

ডেটার গঠনও v1-এর মতোই (`settings` / `customers` / `tx` / `fund`) — শুধু `db.syncMeta` যোগ হয়েছে। তাই পুরোনো `.itcb` ব্যাকআপ ও পুরোনো `data.json` এখনো Restore করা যায়।

---

### বদলানো হয়েছে (Changed)

| বিষয় | আগে (v1.0.0) | এখন (v2.0.0) |
|---|---|---|
| নাম | ITC-CB Tracker | Campaign Management Software by Digi Bhai |
| ব্র্যান্ড/লোগো | পুরোনো | ব্যবহারকারীর দেওয়া নতুন লোগো; `build/icon.png` (512×512) ও `build/icon.ico` লোগো থেকে বানানো |
| ইনস্টলার | পুরোনো ব্র্যান্ডের | `installer/installer.nsi` — নতুন ব্র্যান্ডের NSIS স্ক্রিপ্ট |
| UI | আগের চেহারা | আধুনিক থিম — লোগোর রং থেকে গ্রেডিয়েন্ট: নেভি `#0A1E5B`, নীল `#2563EB` / `#0EA5E9`, ভায়োলেট `#7C3AED`, পার্পল `#A855F7`; গ্লাস KPI কার্ড |
| ডার্ক মোড | ছিল | রাখা হয়েছে |
| ডেটার জায়গা (Windows) | `%APPDATA%\ITC-CB Tracker` | `%APPDATA%\Campaign Management Software by Digi Bhai\data.json` |
| ব্যাকআপ আইডি | `"ITC-CB"` | নতুন `"CMS-DB"` — তবে Restore দুটোই মানে (`"CMS-DB"` ও `"ITC-CB"`) |

---

### যোগ করা হয়েছে (Added)

- **Android অ্যাপ (Capacitor 6.2.4)** — একই `src/` থেকে Android প্রজেক্ট (`android/`, `npx cap add android` দিয়ে তৈরি)। `webDir` হলো `src`।
- **সিঙ্ক ইঞ্জিন (`src/sync.js`)** — local-first: `deviceId`, outbox queue, প্রতি রেকর্ডে `updatedAt` দিয়ে last-write-wins মার্জ, ডিলিটের জন্য tombstone। অফলাইনে পুরোপুরি চলে।
- **Firebase অ্যাডাপ্টার (`src/sync-firebase.js`)** — ঐচ্ছিক Firestore সিঙ্ক; শুধু `src/firebase-config.js` থাকলে লোড হয়। সেটআপ: [SYNC-SETUP.md](SYNC-SETUP.md)।
- **ভাষা সেটিং (EN | বাংলা)** — `src/i18n.js`-এ EN + BN শব্দকোষ, 304টি কী। টপবার ও Settings > Language থেকে বদলানো যায়; ডিফল্ট বাংলা; `settings.language`-এ সংরক্ষিত থাকে। ব্যবহারকারীর লেখা ডেটা (নাম/পেজ/নোট) কখনো অনুবাদ হয় না।
- **মোবাইল রেসপন্সিভ UI + নিচের নেভিগেশন** — 820px-এর নিচে bottom nav দেখায়।
- **v1 ডেটা অটো-মাইগ্রেশন** — v2 প্রথমবার চালালে `%APPDATA%\ITC-CB Tracker` থেকে ডেটা নিজে থেকে চলে আসে (একবারই)।
- **দুই ধরনের `.itcb` আইডি গ্রহণ** — Restore নতুন `"CMS-DB"` ও v1-এর `"ITC-CB"` — দুটোই মানে।
- **টেস্ট** — `test/core.test.js`, `test/i18n.test.js`, `test/sync.test.js` — `npm test` চালালে তিনটিই পাস করে।
- **স্ট্যাটাস পিল** — সিঙ্কের অবস্থা দেখায়: `cloud-off` / `offline` / `synced` / `syncing` / `pending-N` / `error`।

---

### জানা সীমা (Notes / Limits — সত্য কথা, স্পষ্ট করে)

- **কোনো .apk বাইনারি দেওয়া হয়নি** — APK Android Studio-তে বানাতে হবে ([BUILD-APK.md](BUILD-APK.md))।
- **কোনো Windows ইনস্টলার বানানো হয়নি** — `npm run dist` Windows-এ চালাতে হবে।
- **Firebase সেটআপ করা হয়নি** — ব্যবহারকারীকে প্রায় ১৫ মিনিটের ফ্রি সেটআপ করতে হবে ([SYNC-SETUP.md](SYNC-SETUP.md))। সেটআপ না হলে সিঙ্ক `cloud-off` দেখাবে; তখন `.itcb` Export/Import-ই PC–ফোনের মধ্যে ডেটা নেওয়ার উপায়।
- **কোড-সাইনিং সার্টিফিকেট নেই** — প্রথমবার ইনস্টলের সময় Windows SmartScreen সতর্কবার্তা দেখাতে পারে।
- ভাষা ও থিম সেটিংস প্রতি ডিভাইসে আলাদা থাকে — সিঙ্ক হয় না।
- কোনো ট্র্যাকিং/অ্যানালিটিক্স নেই; রিপোতে কোনো গোপন কী নেই।

---

## v1.0.0 — ITC-CB Tracker

- Electron Windows ডেস্কটপ অ্যাপ।
- কাস্টমার, লেনদেন, অ্যাড ফান্ড পরিচালনা; রিপোর্ট, WhatsApp মেসেজ, Excel ইমপোর্ট, `.itcb` ব্যাকআপ।
- ডেটা: `%APPDATA%\ITC-CB Tracker`।
- ব্যাকআপ আইডি: `"ITC-CB"`।
- Android সংস্করণ ছিল না; সিঙ্ক ছিল না; ভাষা বদলানোর সেটিং ছিল না।

---

## আরও পড়ুন

- [README.md](README.md) — অ্যাপটি কী, কীভাবে চালাবেন
- [ARCHITECTURE.md](ARCHITECTURE.md) — কোডের গঠন ও ডেটা মডেল
- [SYNC-SETUP.md](SYNC-SETUP.md) — Firebase সেটআপ
- [BUILD-APK.md](BUILD-APK.md) — APK বানানো
