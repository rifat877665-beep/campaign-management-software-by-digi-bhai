# Campaign Management Software by Digi Bhai — v2.1.0

> **বাংলা প্রথম:** এই ডকুমেন্টটি বাংলায় লেখা; প্রয়োজনে ইংরেজি শব্দ ব্যবহার করা হয়েছে।
> **English first line:** One app for campaign and ad-fund management — on Windows and on Android, from a single codebase.

**অ্যাপ:** Campaign Management Software by Digi Bhai
**সংস্করণ:** 2.1.0
**অ্যাপ আইডি:** `com.digibhai.campaignmanager`
**আগের নাম (v1.0.0):** ITC-CB Tracker

v1 ছিল শুধু Windows ডেস্কটপ অ্যাপ (Electron)। v2-তে একই কোডবেস থেকে Windows ডেস্কটপ **এবং** Android — দুটোতেই চলে। আপনার পুরোনো v1 ডেটা ও ব্যাকআপ v2-তে চলবে (নিচে “পুরোনো ডেটা” দেখুন)।

---

## এই অ্যাপ দিয়ে কী করা যায়

- **কাস্টমার পরিচালনা** — কাস্টমার যোগ করা, খোঁজা, তথ্য রাখা।
- **লেনদেন (Transactions)** — আয়-ব্যয়ের হিসাব রাখা।
- **অ্যাড ফান্ড (Ad Fund)** — বিজ্ঞাপনের টাকার হিসাব।
- **রিপোর্ট** — হিসাবের সারাংশ দেখা।
- **WhatsApp মেসেজ** — কাস্টমারকে মেসেজ পাঠানোর ব্যবস্থা।
- **Excel ইমপোর্ট** — Excel ফাইল থেকে ডেটা আনা।
- **ব্যাকআপ (.itcb)** — `.itcb` ফাইলে ব্যাকআপ নেওয়া ও ফেরত আনা (Restore)।

v1-এর সব ফিচার v2-তেও আছে। হিসাবের নিয়ম (`src/core.js`) v1 থেকে হুবহু একই — বদলানো হয়নি।

### v2-তে যা নতুন

| নতুন বিষয় | সংক্ষেপে |
|---|---|
| Android অ্যাপ | একই `src/` থেকে Capacitor দিয়ে Android অ্যাপ |
| সিঙ্ক (Sync) | PC ও ফোনের মধ্যে ডেটা মেলানো (Firebase লগইন — সুপারিশ করা; GitHub ঐচ্ছিক বিকল্প) |
| ভাষা | অ্যাপের ভেতরে EN \| বাংলা বদলানো যায়; ডিফল্ট বাংলা |
| মোবাইল ডিজাইন | ছোট স্ক্রিনে মানানসই, 820px-এর নিচে নিচের নেভিগেশন বার |
| আধুনিক চেহারা | লোগোর রং থেকে নেওয়া নতুন থিম, ডার্ক মোড সহ |
| v1 ডেটা মাইগ্রেশন | v1-এর ডেটা প্রথমবার চালালে নিজে থেকে চলে আসে |

---

## Windows-এ চালানো

### যা লাগবে

- Windows PC
- Node.js ইনস্টল করা থাকতে হবে (প্রথমবার সেটআপের জন্য)

### ধাপ

```bash
npm install
npm start
```

- `npm install` — প্রথমবার একবার চালালেই হবে; প্রয়োজনীয় প্যাকেজ নামে।
- `npm start` — Electron ডেস্কটপ অ্যাপ চালু করে।

### Windows ইনস্টলার বানানো

```bash
npm run dist
```

> ⚠️ **সত্য কথা:** ইনস্টলার বানাতে Windows লাগে। এই বিল্ডে কোনো Windows ইনস্টলার বানানো হয়নি — `npm run dist` Windows-এ চালাতে হবে। আরও দেখুন: [CHANGELOG.md](CHANGELOG.md)।

---

## ফোনে (Android) চালানো — সংক্ষেপে

ফোনে চালাতে APK বানাতে হয়। **এই ফোল্ডারে কোনো .apk ফাইল দেওয়া নেই** — APK বানাতে Android Studio লাগে (বিল্ড করা কম্পিউটারে Java/Android SDK ছিল না)।

পুরো ধাপে ধাপে নির্দেশনা এখানে: **[BUILD-APK.md](BUILD-APK.md)**

সংক্ষেপে:

1. Windows-এ Android Studio + SDK ইনস্টল করুন।
2. `android/` ফোল্ডারটি Android Studio-তে খুলুন।
3. `npx cap sync android` চালান।
4. **Build > Build APK(s)** থেকে APK বানান।
5. ফোনে APK ইনস্টল করুন (Unknown sources অনুমতি দিতে হতে পারে)।

---

## ভাষা বদলানো (EN | বাংলা)

- উপরের বার (topbar)-এ **EN | বাংলা** সুইচার আছে।
- অথবা **Settings > Language** থেকে বদলান।
- পছন্দ `settings.language`-এ সংরক্ষিত থাকে; ডিফল্ট ভাষা **বাংলা**।
- **মনে রাখবেন:** আপনার লেখা ডেটা (কাস্টমারের নাম, পেজের নাম, নোট) কখনো অনুবাদ হয় না — শুধু অ্যাপের মেনু/বোতাম/লেখা বদলায়।

---

## সিঙ্ক (Sync) কীভাবে কাজ করে

অ্যাপটি **local-first** — অর্থাৎ ডেটা প্রথমে আপনার ডিভাইসেই থাকে, ইন্টারনেট ছাড়াই পুরোপুরি চলে।

1. আপনি কিছু বদলালে তা প্রথমে আপনার ডিভাইসে সংরক্ষিত হয়।
2. বদলটি একটি **outbox** (অপেক্ষমাণ তালিকা)-তে জমা হয়।
3. ইন্টারনেট থাকলে **এবং** সিঙ্ক সেটআপ করা থাকলে (Firebase লগইন — সুপারিশ করা; অথবা GitHub), অ্যাপ push/pull করে — অর্থাৎ আপনার বদল ক্লাউডে পাঠায়, আর অন্য ডিভাইসের বদল নামিয়ে আনে। Firebase-এ অন্য ডিভাইসের বদল কয়েক সেকেন্ডের মধ্যে রিয়েলটাইমে চলে আসে।
4. দুই ডিভাইসে একই রেকর্ড বদলালে, যেটি পরে বদলানো হয়েছে (`updatedAt` অনুযায়ী) সেটিই থাকে — একে বলে **last-write-wins**।
5. ডিলিট করা রেকর্ড **tombstone** (মুছে ফেলার চিহ্ন) হিসেবে সিঙ্ক হয়, যাতে অন্য ডিভাইস থেকেও মুছে যায়।

### স্ট্যাটাস পিল (Status pill)

অ্যাপে সিঙ্কের অবস্থা দেখা যায়:

| অবস্থা | অর্থ |
|---|---|
| `github-off` | GitHub সিঙ্ক সেটআপ করা হয়নি — ক্লাউড সিঙ্ক বন্ধ |
| `cloud-off` | Firebase সেটআপ করা হয়নি, অথবা Firebase সেটআপ আছে কিন্তু লগইন করা হয়নি (পিলে 🔑 লগইন প্রয়োজন দেখায়) |
| `offline` | ইন্টারনেট নেই |
| `synced` | সব মিলে গেছে |
| `syncing` | এখন সিঙ্ক চলছে |
| `pending-N` | Nটি বদল সিঙ্কের অপেক্ষায় আছে |
| `error` | সিঙ্কে সমস্যা হয়েছে |

### সিঙ্কের সৎ সীমা (honest limits)

- **সিঙ্ক সেটআপ করা হয়নি।** সিঙ্ক চালাতে আপনাকে নিজে প্রায় ১৫ মিনিটের ফ্রি সেটআপ করতে হবে — সুপারিশ করা পদ্ধতি: Firebase লগইন সিঙ্ক, দেখুন [SYNC-SETUP.md](SYNC-SETUP.md) (ফ্রি Firebase প্রজেক্ট + অ্যাপে ইমেইল/পাসওয়ার্ডে রেজিস্টার ও লগইন)। ঐচ্ছিক বিকল্প: GitHub সিঙ্ক, দেখুন [GITHUB-SYNC-SETUP.md](GITHUB-SYNC-SETUP.md) (প্রাইভেট repo + টোকেন)।
- সিঙ্ক সেটআপ না থাকলে অ্যাপ `github-off` (GitHub পথে) বা 🔑 লগইন প্রয়োজন (Firebase পথে) দেখাবে — এটাই সঠিক আচরণ, কোনো ভুল নয়।
- সিঙ্ক ছাড়াও PC ও ফোনের মধ্যে ডেটা নেওয়া যায়: `.itcb` **Export/Import** দিয়ে (নিচে দেখুন)।
- ভাষা (language) ও থিম (theme) সেটিংস **প্রতি ডিভাইসে আলাদা** থাকে — এগুলো সিঙ্ক হয় না। GitHub টোকেনও প্রতি ডিভাইসে আলাদা থাকে — কখনো সিঙ্ক হয় না।
- বিস্তারিত: [ARCHITECTURE.md](ARCHITECTURE.md) ও [SYNC-SETUP.md](SYNC-SETUP.md)।

---

## ব্যাকআপ ও পুরোনো ডেটা

### Windows-এ ডেটা কোথায় থাকে

- মূল ডেটা: `%APPDATA%\Campaign Management Software by Digi Bhai\data.json`
- অটো-ব্যাকআপ: `Documents\Campaign Management Software by Digi Bhai Backups`

### v1 থেকে মাইগ্রেশন

v1 ব্যবহার করে থাকলে, v2 প্রথমবার চালালে v1-এর ডেটা নিজে থেকে চলে আসে:

- পুরোনো জায়গা: `%APPDATA%\ITC-CB Tracker`
- মাইগ্রেশন একবারই হয়; আপনার v1 ডেটা মুছে ফেলা হয় না।

### .itcb ব্যাকআপ

- ডেটার গঠন (shape) v1-এর মতোই (`settings` / `customers` / `tx` / `fund`) — শুধু `db.syncMeta` যোগ হয়েছে।
- তাই পুরোনো `.itcb` ব্যাকআপ ও পুরোনো `data.json` এখনো Restore করা যায়।
- Restore দুই ধরনের অ্যাপ আইডিই মানে: নতুন `"CMS-DB"` এবং v1-এর `"ITC-CB"`।

---

## ফোল্ডার পরিচিতি (আরেকজন AI / ডেভেলপারের জন্য)

```
main.js                    Electron-এর মূল প্রক্রিয়া (main process)
preload.js                 Electron preload — window.api তৈরি করে
package.json               স্ক্রিপ্ট, ভার্সন 2.1.0, Electron 33, Capacitor 6.2.4
capacitor.config.json      Capacitor সেটিংস (appId, webDir: src)
.gitignore                 firebase-config.js সহ গোপন ফাইল বাদ দেয়
src/
  core.js                  হিসাবের নিয়ম — v1 থেকে হুবহু; গণিত কখনো বদলাবেন না
  i18n.js                  EN + BN শব্দকোষ, 352টি কী
  store.js                 ডেটা সংরক্ষণ (Electron-এ window.api, না হলে localStorage)
  sync.js                  লোকাল-ফার্স্ট সিঙ্ক ইঞ্জিন (outbox, last-write-wins, tombstone)
  sync-github.js           GitHub অ্যাডাপ্টার — প্রাইভেট repo + প্রতি-ডিভাইস টোকেন (ঐচ্ছিক বিকল্প)
  sync-firebase.js         Firebase Auth (Email/Password) + Firestore অ্যাডাপ্টার — শুধু firebase-config.js থাকলে চলে (সুপারিশ করা)
  firebase-config.example.js  নমুনা কনফিগ — আসল কী এখানে কখনো লিখবেন না
  app.js                   সব UI
  index.html               মূল পেজ
  styles.css               আধুনিক থিম (নেভি/নীল/ভায়োলেট গ্রেডিয়েন্ট, ডার্ক মোড)
  assets/logo.png          আপনার দেওয়া লোগো — অপরিবর্তিত
  xlsxReader.js            Excel পড়ার কোড
build/
  icon.png                 512×512 আইকন (লোগো থেকে বানানো)
  icon.ico                 Windows আইকন
android/                   আসল Capacitor Android প্রজেক্ট (npx cap add android দিয়ে বানানো)
installer/
  installer.nsi            NSIS ইনস্টলার স্ক্রিপ্ট (নতুন ব্র্যান্ড)
test/
  core.test.js  i18n.test.js  sync.test.js  github-sync.test.js  firebase-auth.test.js
```

বিস্তারিত স্থাপত্য: [ARCHITECTURE.md](ARCHITECTURE.md)।

---

## কমান্ডের তালিকা

| কমান্ড | কাজ |
|---|---|
| `npm install` | প্যাকেজ ইনস্টল (প্রথমবার) |
| `npm start` | Electron ডেস্কটপ অ্যাপ চালু |
| `npm test` | পাঁচটি টেস্ট ফাইল চালায় — সব পাস করে |
| `npm run dist` | Windows ইনস্টলার বানায় (Windows লাগে) |
| `npx cap sync android` | `src/`-এর নতুন কোড Android প্রজেক্টে কপি করে |
| `npx cap open android` | Android Studio-তে `android/` খোলে |
| `npm run android:build` | Sync + Android ডিবাগ বিল্ড (Gradle) চালায় |

---

## গোপনীয়তা ও নিরাপত্তা

- কোনো ট্র্যাকিং/অ্যানালিটিক্স নেই।
- রিপোতে কোনো গোপন কী (secret) নেই।
- আসল Firebase কনফিগ `src/firebase-config.js`-এ থাকে — ফাইলটি `.gitignore`-এ আছে, তাই গিটে যায় না। শুধু `src/firebase-config.example.js` (নমুনা) রিপোতে থাকে। Firebase-এর `apiKey` ইচ্ছে করেই প্রকাশ্য — আসল সুরক্ষা লগইন (Auth) + Firestore Rules-এ, কী লুকিয়ে রাখায় নয়। GitHub টোকেনও একইভাবে গিটে যায় না — সেটি প্রতি ডিভাইসের আলাদা ফাইলে থাকে (`userData/github-config.json`, বা ফোনে আলাদা localStorage key)।

---

## সীমাবদ্ধতা — সংক্ষেপে (আবার, স্পষ্ট করে)

1. **কোনো .apk দেওয়া নেই** — Android Studio-তে বানাতে হবে।
2. **কোনো Windows ইনস্টলার বানানো হয়নি** — `npm run dist` Windows-এ চালাতে হবে।
3. **সিঙ্ক সেটআপ করা হয়নি** — প্রায় ১৫ মিনিটের ফ্রি সেটআপ আপনাকেই করতে হবে ([SYNC-SETUP.md](SYNC-SETUP.md) — Firebase লগইন সিঙ্ক, সুপারিশ করা)।
4. **কোড-সাইনিং সার্টিফিকেট নেই** — তাই প্রথমবার ইনস্টলের সময় Windows SmartScreen সতর্কবার্তা দেখাতে পারে।

---

## পরিকল্পনা (Roadmap — ভবিষ্যতের সংস্করণ, এখনো বানানো হয়নি)

### v2.2 (পরিকল্পিত) — Google Drive ব্যাকআপ

Google লগইন + ব্যবহারকারীর নিজের Google Drive-এ (লুকানো `appDataFolder`)
স্বয়ংক্রিয় ব্যাকআপ ও সেখান থেকে রিস্টোর — সফটওয়্যার মুছে গেলেও ডেটা ফিরে
পাওয়া যাবে। Firebase সিঙ্ক থাকলেই লগইন করলে ডেটা ফিরে আসে; Drive ব্যাকআপ
হবে দ্বিতীয় নিরাপত্তা-জাল।

### v2.3 (পরিকল্পিত) — Meta অটোমেশন (সার্ভার ছাড়াই)

Meta Marketing API (`ads_read`) দিয়ে অ্যাড অ্যাকাউন্ট যুক্ত করা (টোকেন
এনক্রিপ্ট করে রাখা); Ads Manager-এর ক্যাম্পেইন পরের সিঙ্কেই CMS-এ এসে
একবার ক্লায়েন্টের সঙ্গে মিলিয়ে দিলেই লিংকড থাকে; ব্যবহারকারীর ঠিক করা
সময়ে প্রতিদিন Insights API থেকে খরচ/impressions/reach/clicks/leads আনা
(নির্ধারিত টান Firebase scheduled function দিয়ে — ফ্রি টিয়ার, তবুও
serverless) + Sync Now বোতাম; ফান্ড − খরচ = প্রতি ক্লায়েন্ট/ক্যাম্পেইন
ব্যালান্স (ফান্ড ঢোকানোর সময় ডলার কেনার রেটসহ), $5 বাকি থাকলে সতর্ক;
দৈনিক প্রতি-ক্লায়েন্ট রিপোর্ট মেসেজ নিজে থেকে তৈরি — প্রথমে এক-ট্যাপ
WhatsApp পাঠানো, পরে WhatsApp Business API দিয়ে পুরো স্বয়ংক্রিয় পাঠানো।
বিস্তারিত: [CHANGELOG.md](CHANGELOG.md)।

## আরও পড়ুন

- [ARCHITECTURE.md](ARCHITECTURE.md) — কোডের গঠন, ডেটা মডেল, নতুন ফিচার যোগ করার নিয়ম
- [SYNC-SETUP.md](SYNC-SETUP.md) — Firebase লগইন সিঙ্ক সেটআপ (প্রায় ১৫ মিনিট, ফ্রি, সুপারিশ করা)
- [GITHUB-SYNC-SETUP.md](GITHUB-SYNC-SETUP.md) — GitHub সিঙ্ক সেটআপ (ঐচ্ছিক বিকল্প)
- [BUILD-APK.md](BUILD-APK.md) — Android Studio দিয়ে APK বানানো
- [CHANGELOG.md](CHANGELOG.md) — v1.0.0 → v2.1.0-তে কী বদলেছে
