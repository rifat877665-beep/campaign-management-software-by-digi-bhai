# Changelog — Campaign Management Software by Digi Bhai

> **নিয়ম:** সব সংস্করণ এখানে তারিখসহ লেখা হবে। কোনো ফিচার, দাম বা সংখ্যা অনুমান করে লেখা যাবে না — শুধু যা সত্যিই করা হয়েছে, তা-ই লিখতে হবে।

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
