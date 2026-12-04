# Changelog — Campaign Management Software by Digi Bhai

> **নিয়ম:** সব সংস্করণ এখানে তারিখসহ লেখা হবে। কোনো ফিচার, দাম বা সংখ্যা অনুমান করে লেখা যাবে না — শুধু যা সত্যিই করা হয়েছে, তা-ই লিখতে হবে।

---

## v2.1.0 — বর্তমান সংস্করণ (5 Dec 2026)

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

### v2.2 (পরিকল্পিত) — Google Drive ব্যাকআপ

Google লগইন + ব্যবহারকারীর নিজের Google Drive-এ (লুকানো `appDataFolder`)
স্বয়ংক্রিয় ব্যাকআপ ও সেখান থেকে রিস্টোর — সফটওয়্যার মুছে গেলেও ডেটা ফিরে
পাওয়া যাবে। মনে রাখবেন: Firebase সিঙ্ক থাকলেই লগইন করলে ডেটা ফিরে আসে;
Drive ব্যাকআপ হবে দ্বিতীয় নিরাপত্তা-জাল + ব্যবহারকারীর চোখে দেখা ব্যাকআপ।
এর জন্য Google Cloud OAuth সেটআপ ও consent-screen যাচাইয়ের বিষয় আছে।

### v2.3 (পরিকল্পিত) — Meta অটোমেশন (সার্ভার ছাড়াই)

ব্যবহারকারীর দীর্ঘমেয়াদি ভিশন: **সার্ভার ছাড়া (serverless) ক্যাম্পেইন
ম্যানেজমেন্ট সফটওয়্যার**। আজকের কাজের ধারা: ক্লায়েন্ট টাকা পাঠায় →
ব্যবহারকারী ডলার কেনে → ক্যাম্পেইন চালায় → খরচ হাতে লিখে → প্রত্যেক
ক্লায়েন্টকে মেসেজ বানিয়ে পাঠায়। v2.3-এ এই ধারাটি স্বয়ংক্রিয় হবে:

1. **অ্যাড অ্যাকাউন্ট সংযোগ** — Meta Marketing API (`ads_read` অনুমতি)
   দিয়ে অ্যাড অ্যাকাউন্ট যুক্ত করা; টোকেন প্রতি ব্যবহারকারীর জন্য
   এনক্রিপ্ট করে রাখা।
2. **ক্যাম্পেইন নিজে থেকে খুঁজে আনা** — Ads Manager-এ চালু করা ক্যাম্পেইন
   পরের সিঙ্কেই CMS-এ দেখা যাবে; ব্যবহারকারী একবার ক্লায়েন্টের সঙ্গে
   মিলিয়ে (map) দিলে এরপর থেকে সেটি লিংকড থাকে।
3. **দৈনিক খরচ টেনে আনা** — ব্যবহারকারীর ঠিক করা সময়ে প্রতিদিন Insights
   API থেকে খরচ (spend), impressions, reach, clicks, leads আনা, সাথে
   **Sync Now** বোতাম। কোনো সবসময়-চালু সার্ভার নেই বলে নির্ধারিত সময়ের
   টান Firebase-এর scheduled function দিয়ে চলবে (ফ্রি টিয়ার, তবুও
   serverless)।
4. **ফান্ড − খরচ = ব্যালান্স** — প্রতি ক্লায়েন্ট/ক্যাম্পেইনে ব্যালান্স
   হিসাব; ফান্ড ঢোকানোর সময় ডলার কেনার রেটও রেকর্ড থাকে। ব্যালান্স কমে
   গেলে (যেমন $5 বাকি থাকলে) সতর্ক করা।
5. **দৈনিক রিপোর্ট/মেসেজ** — প্রত্যেক ক্লায়েন্টের জন্য দৈনিক রিপোর্ট
   মেসেজ নিজে থেকে তৈরি; প্রথমে **এক-ট্যাপ WhatsApp পাঠানো** (wa.me),
   পরে WhatsApp Business API দিয়ে পুরো স্বয়ংক্রিয় পাঠানো (অনুমোদিত
   টেমপ্লেট লাগবে)।

v2.1.0-এ এর কোনো কোড নেই।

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
