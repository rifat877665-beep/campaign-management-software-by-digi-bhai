# CM Software — Campaign Management Software by Digi Bhai

> **Free and open source** campaign & ad-fund manager for **Windows + Android** — one codebase, your data stays yours.

**App name:** CM Software · **Full name:** Campaign Management Software by Digi Bhai · **App ID:** `com.digibhai.campaignmanager` · **Current version:** 2.1.2 · **Former name (v1.0.0):** ITC-CB Tracker

---

## What is this?

CM Software helps small agencies and freelancers who run Facebook ad campaigns for many clients keep the money side organised:

- **Customers** — add customers with their Page name and phone number, search and manage them.
- **Campaigns & transactions** — record collections, spending and campaign status (Running / Completed / Pending / Due).
- **Ad fund** — track how much money each client loaded, how much was used, and how much is left.
- **Dollar rate & margin** — base dollar rate and margin percentage, with a per-customer rate. The customer rate applies only to new transactions; earlier ones keep their old rate.
- **Reports** — monthly collection and estimated profit, campaign status overview.
- **WhatsApp messages** — ready-made message templates; one tap opens WhatsApp with the message filled in.
- **Excel import** — bring in old data from an Excel / Google Sheet file.
- **Backup & restore** — `.itcb` backup files; old v1 (ITC-CB Tracker) data and backups still restore.
- **English + Bangla** — switch language inside the app; Bangla is the default.
- **Dark mode, modern UI** — navy / blue / violet theme from the Digi Bhai brand.
- **Your margin stays private** — the "Your Margin" figure on the Dashboard is masked by default and only shows when you tap the eye button.

## Why does it exist?

Running campaigns for many clients means many Pages, many payments and many dollar purchases. Before this software, that was tracked in scattered sheets and chat messages. CM Software puts customers, funds, dollar rates and balances in one place, on the PC and on the phone, so the numbers are always at hand.

## How it works

1. **Install** — download the Windows installer (`Setup-*.exe`) or the Android APK from [GitHub Releases](https://github.com/rifat877665-beep/campaign-management-software-by-digi-bhai/releases). On Android, allow "Install unknown apps" once for this file.
2. **Register once** — on the PC, create one account (email + password).
3. **Log in on the phone** — use the same account in the Android app. Your data syncs between PC and phone automatically when the internet is available.
4. **Local-first** — your data is saved on your own device first and works offline. Sync copies it to your own private cloud space (Firebase, per-account) so the other device can pick it up.

**Fund management is always manual, by design.** How many dollars you buy, and when the dollar rate or the percentage goes up or down, are your own business decisions — the app never changes fund, rate or percentage automatically. Only the daily spend figures can be entered automatically (a later version will offer this through a Muse-only connection; see the roadmap).

## Sync

- **Firebase login** (email + password) — the only sync method. No setup needed — the shared Digi Bhai project is built into the app. Register once, log in everywhere.
- **Offline queue** — changes made offline sync when you are back online. Deletions propagate too.

## Download

Get the latest release (Windows installer, portable EXE, Windows zip, Android APK, source code) here:

**https://github.com/rifat877665-beep/campaign-management-software-by-digi-bhai/releases**

## Roadmap

- **v2.2** — Google sign-in (alongside email/password, not replacing it — Phase C-তে হয়েছে, তবে Firebase Console-এ Google একবার চালু করতে হয়), login gate + devices list (Phase C-তে হয়েছে), local MCP server (Muse-only, opt-in, off by default — Phase D-তে হয়েছে), Google Drive backup/restore (hidden `appDataFolder` — Phase E-তে হয়েছে), in-app updater from GitHub Releases (Phase E-তে হয়েছে).
- **v2.3** — Meta spend sync + balance alerts: connect the ad account (Meta Marketing API, read-only), auto-discover new campaigns, pull spend on a daily schedule, fund − spend = balance per client; balance below $5 → a ready WhatsApp message (one-tap send). Fund management stays manual always.

## For developers

- Single shared codebase: Electron (Windows) + Capacitor (Android), `src/` is the app.
- Calculation rules in `src/core.js` are copied verbatim from v1 and must never be rewritten.
- Build docs: `ARCHITECTURE.md`, `SYNC-SETUP.md`, `BUILD-APK.md`, `CHANGELOG.md`.
- Run from source: `npm install && npm start` (Windows app), `npm run android:build` (Android APK).

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file. The software is provided as-is, without warranty.

---

## সংক্ষেপে (বাংলা)

**CM Software** (Campaign Management Software by Digi Bhai) — ছোট এজেন্সি ও ফ্রিল্যান্সারদের জন্য ফ্রি, ওপেন সোর্স ক্যাম্পেইন ও অ্যাড-ফান্ড ম্যানেজার; Windows ও Android — দুটোতেই চলে।

**কী করা যায়:** কাস্টমার রাখা, ক্যাম্পেইন ও লেনদেনের হিসাব, অ্যাড ফান্ড, ডলার রেট ও মার্জিন, রিপোর্ট, WhatsApp মেসেজ টেমপ্লেট, Excel ইমপোর্ট, `.itcb` ব্যাকআপ/রিস্টোর, বাংলা/ইংরেজি, ডার্ক মোড। Dashboard-এ আপনার Margin ডিফল্টভাবে লুকানো থাকে।

**কীভাবে চলে:** Windows-এ ইনস্টল করে একবার Register করুন, ফোনে একই অ্যাকাউন্টে Login করুন — ডেটা নিজে নিজে সিঙ্ক হবে। ডেটা প্রথমে আপনার ডিভাইসেই থাকে, অফলাইনেও চলে। **ফান্ড/রেট/পার্সেন্টেজ সবসময় ম্যানুয়াল** — এগুলো অ্যাপ কখনো নিজে বদলাবে না, এটা ডিজাইনের সিদ্ধান্ত।

**ডাউনলোড:** [GitHub Releases](https://github.com/rifat877665-beep/campaign-management-software-by-digi-bhai/releases) থেকে Windows installer / Portable / Android APK নিন।

**পরের ধাপ:** v2.2-তে Google লগইন (Phase C-তে হয়েছে — Firebase Console-এ Google একবার চালু করতে হয়, SYNC-SETUP.md ধাপ ৪খ দেখুন) + লগইন গেট + ডিভাইস তালিকা (Phase C-তে হয়েছে) + লোকাল MCP সার্ভার (Phase D-তে হয়েছে — শুধু আপনার নিজের Muse, opt-in) + Drive ব্যাকআপ + ইন-অ্যাপ আপডেটার (Phase E-তে হয়েছে); v2.3-তে Meta খরচ সিঙ্ক + ব্যালেন্স সতর্কতা — খরচের হিসাব দেখা ও বসানো, নতুন কাস্টমার যোগ করা (MCP দিয়ে) এখনই করা যায়। **v2.4.4-এ MCP তুলে দেওয়া হয়েছে** — এখন খরচ আসে Drive bridge-এর `add_daily_spend` কমান্ড দিয়ে (DRIVE-BRIDGE.md) বা সরাসরি Firestore লেখা দিয়ে (PC-SCHEDULE.md Mode 2)।
