# Drive Bridge — দ্বিমুখী সংযোগ (v2.4.0)

> **v2.8.11 (13 Dec 2026) — কমান্ড এখন ২৩টি:** ভুল top-up ক্যাম্পেইন
> নিরাপদে আসল ক্যাম্পেইনে merge (`merge_mistaken_topup`, নিচের ৩.২৫),
> আর মালিকের manual access সর্বত্র: আর্থিক ইতিহাস থাকলেও
> edit/delete/correct কখনো hard-block হয় না — `confirmed: true` +
> `reason` থাকলে append-only correction/reversal + audit দিয়ে হয়,
> ইতিহাস সংরক্ষিত থাকে (৩.৭–৩.৯ দেখুন)।

> **Phase 2 candidate (12 Dec 2026) — কমান্ড এখন ২০টি:** Meta-ID খরচ
> ঠিকানা (`metaCampaignId` + `metaAdAccountId` + `expectedCampaignId`
> guard), `spendMatchMode` অনুযায়ী legacy Page নিয়ম, unmatched
> review, deposit-lot top-up (`add_topup`), binding confirmation
> (`bind_meta_campaign`), unmatched নিষ্পত্তি
> (`resolve_unmatched`), pending CUST/CAMP নম্বর, আর্থিক ইতিহাসের
> সুরক্ষা। নিচের ৩.১, ৩.২০–৩.২২ দেখুন। **Candidate build only —
> live cutover অনুমোদিত gate ছাড়া নয়।**

> **v2.7.4 (11 Dec 2026) — কমান্ড এখন ১৭টি:** ফান্ড ক্রেডিট (খরচ) যোগ
> হয়েছে — `add_fund_credit`, `update_fund_credit`, `delete_fund_credit`
> (নিচের ৩.১৬–৩.১৮ দেখুন)। ফান্ড ফর্মে Debit/Credit টগল; Bought ($)
> ফিল্ড তুলে দেওয়া হয়েছে।

> **v2.5.5 (8 Dec 2026) — কমান্ড এখন ১৪টি:** v2.5.3-এর
> `settle_transaction` আর v2.5.4-এর `unsettle_transaction` তুলে দেওয়া
> হয়েছে — "Complete" মানেই হিসাব শেষ; বাকি টাকা নিজে থেকে Additional
> Profit হয় (live হিসাব, কোনো লেজার নয়)। নিচের ৩.১৯ দেখুন।

> **v2.5.0 (7 Dec 2026) — সম্পূর্ণ সংযোগ:** কমান্ড এখন ৪টি নয়, **১৪টি** —
> কাস্টমার/লেনদেন/ফান্ড এডিট, মোট খরচ বসানো, পুরো ডাটা পড়া, আর
> confirm:true-সহ মোছা। নিচের ৩.৫–৩.১৩ আর ৮ নম্বর দেখুন। ডলার রেট
> (`baseRate`) আগের মতোই কমান্ড দিয়ে কখনো বদলায় না; Meta ক্যাম্পেইন
> বা WhatsApp-এ হাত দেওয়ার কোনো কমান্ড নেই, কখনো ছিলও না।

> **v2.4.4 (6 Dec 2026) — দুটো বড় বদল:**
> 1. **পুরো Drive স্কোপ লাগে:** bridge-কে Mumax-এর লেখা cmd ফাইল পড়তে
>    হয় — `drive.file` শুধু অ্যাপের নিজের বানানো/খোলা ফাইল দেখে, তাই
>    v2.4.3 পর্যন্ত চক্র সবসময় ০ ফাইল পেয়ে "সফল" হতো। v2.4.4 থেকে
>    অ্যাপ `https://www.googleapis.com/auth/drive` স্কোপও চায় (PC +
>    ফোন, দুই পথেই)। পুরনো টোকেনে এই স্কোপ নিজে থেকে আসে না — **ইনস্টলের
>    পর একবার Google আবার লিংক করতে হবে** (Settings → Drive → "🔍
>    Check Drive permission" চাপলে কোন স্কোপ নেই তা দেখায়, আর Bridge
>    অংশে "🔗 Google আবার লিংক করুন" বোতাম আসে)। একবার লিংক করলেই
>    নতুন স্কোপসহ টোকেন আসে।
> 2. **MCP তুলে দেওয়া হয়েছে:** লোকাল MCP সার্ভার আর নেই — Settings-এর
>    MCP অংশ, main.js-এর MCP spawn, preload IPC — সব গেছে।
>    `src/bridge-commands.js` এখন শুধু bridge-এর জন্য। খরচের নির্ধারিত
>    পরিচয় `{date, source:'mcp'}` আগের মতোই আছে (পুরনো spendLog
>    এন্ট্রির সঙ্গে dedup মিল রাখতে — নাম বদলালে পুরনো এন্ট্রি
>    ডুপ্লিকেট ধরা পড়ত না)।
>
> **এই ফাইলটাই চুক্তি (contract)।** Mumax (বা ভবিষ্যতের কোনো এজেন্ট) এই ফাইল
> পড়েই কমান্ড লিখবে, আর অ্যাপ এই ফাইলের নিয়মেই কমান্ড চালাবে। নিয়মের
> বাইরে কিছু লিখলে অ্যাপ সেটা বাতিল করবে — ফল ফাইলে error কোড থাকবে।
> অ্যাপের দিকের কোড: `src/bridge-commands.js` (যাচাই + allow-list +
> চালানো — v2.4.4-এ MCP তুলে দেওয়া হয়েছে, এখন শুধু bridge-এর), `src/drive-updater.js` (Drive-এর
> list/download/upload/delete), `src/app.js` (চক্র + Settings UI)।

## ১. ফোল্ডার ও ফাইল

- **ফোল্ডার:** ব্যবহারকারীর নিজের Google Drive-এর দৃশ্যমান **`CM Software`**
  ফোল্ডার (v2.3.0-এর "Mumax-কে দেখাও"-এর একই ফোল্ডার)। অ্যাপ ফোল্ডারটি
  না থাকলে নিজে বানায়; থাকলে সেটাই ব্যবহার করে — কখনো দুটো নয়।
- **কমান্ড ফাইল:** `cmd-<id>.json` — একটা ফাইলে **একটাই** কমান্ড।
- **ফল ফাইল:** `cmd-<id>.result.json` — অ্যাপ কমান্ড চালিয়ে (বা বাতিল
  করে) এই ফাইলটি লেখে। ফল ফাইল কখনো কমান্ড নয় — অ্যাপ `.result.json`
  ফাইল পড়ে না, চালায় না।
- **চালানোর পর কমান্ড ফাইলটি মুছে ফেলা হয় (delete)।** ফল ফাইলটাই
  রেকর্ড হিসেবে থেকে যায়। মুছতে না পারলে ফাইলটি থেকে যায় — কিন্তু
  একই id দ্বিতীয়বার চালানো হয় না (নিচে ৫ নম্বর দেখুন)।

## ২. কমান্ড ফাইলের আকার (ঠিক এই আকারেই লিখতে হবে)

```json
{
  "id": "mumax-20261206-013000-a1b2",
  "kind": "add_daily_spend",
  "args": { "date": "2026-12-06", "campaign": "Rahim Shop", "amount": 12.5 },
  "requestedAt": "2026-12-06T01:30:00.000Z",
  "requestedBy": "mumax"
}
```

| ফিল্ড | নিয়ম |
|---|---|
| `id` | **আবশ্যক।** ছোট অনন্য স্ট্রিং — শুধু অক্ষর, সংখ্যা, `-`, `_` (প্রথম অক্ষর অক্ষর/সংখ্যা)। `/`, `.`, ফাঁকা — কিছুই চলবে না। উদাহরণ: `mumax-20261206-013000-a1b2`। **ফাইলের নামের id আর body-র id হুবহু এক হতে হবে** — না মিললে কমান্ড চলবে না (`id-mismatch`)। |
| `kind` | **আবশ্যক।** নিচের ২৩টির একটা — আর কিছু নয়। |
| `args` | **আবশ্যক** (শুধু `get_state`-এ `{}` বা না থাকলেও চলে)। kind অনুযায়ী আকার নিচে। অচেনা key থাকলে বাতিল। |
| `requestedAt` | ঐচ্ছিক। থাকলে ISO তারিখ-সময় হতে হবে (যেমন `2026-12-06T01:30:00.000Z`)। |
| `requestedBy` | ঐচ্ছিক। থাকলে শুধু `"mumax"` হতে হবে — অন্য কিছু হলে বাতিল। |

## ৩. অনুমোদিত কমান্ড (শুধু এই ২৩টি — v2.8.11-এ `merge_mistaken_topup` যোগ হয়েছে, নিচের ৩.২৫ দেখুন;  Phase 2-তে `add_topup`, `bind_meta_campaign`, `resolve_unmatched` যোগ হয়েছে, নিচের ৩.২০–৩.২২ দেখুন; আগে ১৭টি ছিল — v2.5.0-এ পূর্ণ করা হয়েছে; আগে MCP-র allow-list-এর হুবহু একই ছিল, v2.4.4-এ MCP তুলে দেওয়া হয়েছে, তালিকাটা এখন শুধু bridge-এর। v2.5.5-এ `settle_transaction` আর `unsettle_transaction` তুলে দেওয়া হয়েছে — নিচের ৩.১৯ দেখুন। v2.7.4-এ ফান্ড ক্রেডিটের ৩টি কমান্ড যোগ হয়েছে — নিচের ৩.১৬–৩.১৮ দেখুন।)

### ৩.১ `add_daily_spend` — দৈনিক খরচ যোগ করা

```json
{ "id": "…", "kind": "add_daily_spend",
  "args": { "date": "2026-12-06", "campaign": "Rahim Shop", "amount": 12.5 },
  "requestedAt": "…", "requestedBy": "mumax" }
```

| arg | নিয়ম |
|---|---|
| `date` | **আবশ্যক।** বৈধ `YYYY-MM-DD` (আসল ক্যালেন্ডারের তারিখ — `2026-02-30` চলবে না)। |
| `campaign` | **আবশ্যক।** কাস্টমারের **Page নাম, হুবহু** (case-insensitive, দুই পাশের ফাঁকা বাদ দিয়ে) — যেমন অ্যাপের Customers পাতায় Page কলামে লেখা আছে। নাম দিয়ে খোঁজা হয় না — Page না মিললে `customer-not-found`। একাধিক কাস্টমারের একই Page হলে `multiple-customers`। |
| `amount` | **আবশ্যক।** ডলারে সংখ্যা, **০-এর বেশি** হতে হবে। |
| `allowOverspend` | ঐচ্ছিক, `true`/`false`। না দিলে `false`। `false` থাকলে বাকি ব্যালেন্সের বেশি খরচ লেখা যায় না (`overspend`)। `true` দিলে লেখা হয় — Due তৈরি হয়। |
| `metaCampaignId` + `metaAdAccountId` | **Meta-ID ঠিকানা (Phase 2)।** `campaign`-এর বদলে — দুটো একসঙ্গে কখনো নয় (মিশিয়ে পাঠালে `invalid-args`)। দুটোই **string** হতে হবে (সংখ্যা পাঠালে বাতিল — Meta ID কখনো সংখ্যায় রূপান্তর হয় না)। |
| `expectedCampaignId` | ঐচ্ছিক গার্ড (শুধু Meta-ID ঠিকানায়): যে internal campaign id-তে খরচ যাওয়ার কথা — মিল না হলে খরচ **unmatched review**-তে যায় (`guard-mismatch`), অন্য কোথাও বসে না। |
| `metaCampaignName` | ঐচ্ছিক লেবেল (শুধু Meta-ID ঠিকানায়) — মেলানোর কাজে কখনো ব্যবহার হয় না। |

**কোন লেনদেনে যায়:** ওই কাস্টমারের **সর্বশেষ Running** লেনদেন। Running
লেনদেন না থাকলে `no-running-tx` — নতুন লেনদেন বানানো হয় না।

**Phase 2 — খরচ মেলানোর মোড (`settings.spendMatchMode`, bridge দিয়ে
বদলানো যায় না — শুধু অনুমোদিত cutover gate-এ):**

- **Meta-ID ঠিকানা (সব মোডে):** `amount` = ওই তারিখের **cumulative
  daily total**। হুবহু একটাই active binding মিলতে হবে, ad account
  মিলতে হবে, `expectedCampaignId` দিলে সেটাও মিলতে হবে, ক্যাম্পেইন
  Running হতে হবে। একই daily total আবার এলে `duplicate: true`;
  অঙ্ক বদলালে শুধু delta; কম total এলে negative correction event।
  যেকোনো মিল ব্যর্থ হলে (no-match / account-mismatch /
  guard-mismatch / duplicate-binding / not-running /
  completed-or-archived / before-binding / identity-needs-review)
  খরচ **কোথাও বসে না** — `unmatchedExpenses` review-তে জমে, ফলে
  `{ "unmatched": true, "reason": "…", "unmatchedId": "…", "warning": "…" }`
  আসে (সফল ফল, কিন্তু টাকা বসেনি)। Overspend অনুমতি ছাড়া হলেও
  একইভাবে review-তে যায় (`overspend-not-authorized`)।
  প্রথম Meta-ID খরচের দিনে পুরনো Page-ভিত্তিক spendLog এন্ট্রি থাকলে
  সেটাই আগের daily total ধরা হয় — দিনের টাকা দুইবার যোগ হয় না।
- **`legacy-page` মোডে Page ঠিকানা:** আগের আচরণ হুবহু (উপরে যেমন
  লেখা)।
- **`dual` মোডে Page ঠিকানা:** শুধু তখনই বসে যখন Page-এর জন্য
  **ঠিক একটাই** eligible Running ক্যাম্পেইন থাকে; ফলে জোরালো
  `warning: "LEGACY-PAGE-MATCH (dual mode) …"` আসে ও অডিটে লেখা হয়।
  শূন্য বা একাধিক eligible হলে খরচ unmatched review-তে যায়।
- **`meta-id-only` মোডে Page ঠিকানা:** সবসময় unmatched review-তে
  বাতিল — Page নামে টাকা কখনো বসে না। Meta-ID দিয়ে আবার পাঠান।

**Dedup (আগে MCP-র সঙ্গে একই পরিচয় ছিল):** খরচের পরিচয় `{date, source:'mcp'}` —
v2.4.4-এ MCP তুলে দেওয়া হয়েছে, তবু পরিচয়টি আগের মতোই আছে (পুরনো
spendLog এন্ট্রির সঙ্গে মিল রাখতে)। তাই:

- একই তারিখ + একই অঙ্ক আবার এলে — **কিছুই বদলায় না**, ফল
  `{ "duplicate": true, "amountAddedUsd": 0, … }` (সফল, ভুল নয়)।
- একই তারিখ, অঙ্ক বদলেছে — **শুধু পার্থক্যটুকু (delta)** যোগ হয়,
  পুরো অঙ্ক আবার নয়। যেমন আগে $12.50 লেখা ছিল, এখন $14.00 এলে
  শুধু $1.50 যোগ হবে।
- আলাদা তারিখ — আলাদা এন্ট্রি।

**সফল ফল (`result`):**

```json
{ "customer": { "code": "CUST-001", "name": "Rahim Uddin" },
  "transactionId": "tx-1", "date": "2026-12-06",
  "amountAddedUsd": 12.5, "usedUsd": 22.5, "remainingUsd": 33.91,
  "status": "Active", "dueBdt": 0, "overspend": false, "duplicate": false }
```

### ৩.২ `add_customer` — নতুন কাস্টমার যোগ করা

```json
{ "id": "…", "kind": "add_customer",
  "args": { "name": "New Person", "page": "New Page", "phone": "01999999999" },
  "requestedAt": "…", "requestedBy": "mumax" }
```

| arg | নিয়ম |
|---|---|
| `name` | **আবশ্যক।** ১–১০০ অক্ষর। একই নামে (case-insensitive) কাস্টমার থাকলে `duplicate-customer` — ডুপ্লিকেট বানানো হয় না। |
| `page` | ঐচ্ছিক। সর্বোচ্চ ২০০ অক্ষর। |
| `phone` | ঐচ্ছিক। সর্বোচ্চ ৩০ অক্ষর। |

**Phase 2 pending নম্বর:** bridge আর নিজে থেকে চূড়ান্ত `CUST-xxx`
কোড বসায় না। নতুন কাস্টমার `CUST-pending` থাকে
(`codeStatus: "pending-sync"`) যতক্ষণ না Firestore reservation আসল
নম্বর দেয়; ফলে স্থির `numberReservationRequestId` থাকে। ঐচ্ছিক
`pageUrl`, `defaultPage`, `defaultPageUrl`-ও দেওয়া যায় (default
Page শুধু ফর্মের সুবিধা — পরিচয়/মেলানোর কাজে নয়)।
সফল ফল: `{ "code": "CUST-pending", "codeStatus": "pending-sync", "numberReservationRequestId": "…", "id": "…", "name": "…", "page": "…", "phone": "…" }`।
Pending কাস্টমারকে পরে `customer`-এ তার internal `id` দিয়ে ধরা যায়।

### ৩.৩ `update_setting` — নিরাপদ সেটিংস বদলানো

```json
{ "id": "…", "kind": "update_setting",
  "args": { "settings": { "theme": "dark", "marginPct": 20 } },
  "requestedAt": "…", "requestedBy": "mumax" }
```

**বদলানো যায় (শুধু এগুলো):**

| key | মান |
|---|---|
| `language` | `"bn"` বা `"en"` |
| `theme` | `"light"`, `"dark"`, `"system"` |
| `lowBalanceUsd` | সংখ্যা, ০–১০০০০ |
| `lowFundUsd` | সংখ্যা, ০–১০০০০০ |
| `marginPct` | সংখ্যা, ০–৯৯ |
| `ownerName` | লেখা, ১–১০০ অক্ষর (দুই পাশের ফাঁকা বাদ দিয়ে) |
| `templates` | অবজেক্ট — শুধু এই ৫টি key: `update`, `due`, `paused`, `lowbalance`, `started`; প্রতিটি ১–১০০০ অক্ষরের লেখা (v2.4.6-এ `complete` + `payment` তুলে দেওয়া হয়েছে — পাঠানোর পথ নেই) |
| `invoiceText` | লেখা, ০–২০০০ অক্ষর — ইনভয়েসের ডিফল্ট লেখা (খালি থাকলে অ্যাপের ডিফল্ট লেখা বসে) |
| `invoiceLogo` | `''` (অ্যাপের লোগো), `'none'` (লোগো ছাড়া), বা `data:image/…;base64,…` (আপলোড করা লোগো, ৩০০,০০০ অক্ষর পর্যন্ত) |
| `syncIntervalHours` | সংখ্যা — সিঙ্ক ইন্টারভালের প্রিসেটের একটা: `1`, `2`, `4`, `6`, `12` (ঘণ্টা) |

**কখনো বদলানো যায় না (এগুলো থাকলে পুরো কমান্ড বাতিল — `forbidden-setting`):**
`baseRate` (ডলার রেট), fund-সংক্রান্ত যেকোনো key (`fund…`), `mcpEnabled`,
`deviceName`, token/secret/password-জাতীয় যেকোনো key, আর উপরের তালিকার
বাইরের যেকোনো key। ভুল মান হলে `invalid-setting-value`।

সফল ফল: `{ "changed": { "theme": "dark", … }, "settings": { "language": …, "theme": …, "lowBalanceUsd": …, "lowFundUsd": …, "marginPct": …, "ownerName": …, "syncIntervalHours": …, "invoiceText": …, "invoiceLogo": "default" | "custom" | "none" } }`।

### ৩.৪ `get_state` — state.json তাজা করা (no-op কমান্ড)

```json
{ "id": "…", "kind": "get_state", "args": {}, "requestedAt": "…", "requestedBy": "mumax" }
```

কোনো ডাটা বদলায় না — শুধু `state.json` এখনই আবার লেখা হয় (auto-refresh
বন্ধ থাকলেও)। সফল ফল: `{ "stateRefreshed": true }`।

### ৩.৫ `update_customer` — কাস্টমার এডিট করা (Page URL-সহ)

```json
{ "id": "…", "kind": "update_customer",
  "args": { "customer": "CUST-001", "pageUrl": "https://www.facebook.com/rahimshop" },
  "requestedAt": "…", "requestedBy": "mumax" }
```

| arg | নিয়ম |
|---|---|
| `customer` | **আবশ্যক।** কাস্টমার কোড (`CUST-001`) বা Page নাম — কোড আগে খোঁজা হয়, তারপর Page। Page একাধিক কাস্টমারের হলে `multiple-customers` (তখন কোড দিয়ে লিখুন)। |
| `name` | ঐচ্ছিক। ১–১০০ অক্ষর। অন্য কাস্টমারের নাম নিলে `duplicate-customer`। |
| `page` | ঐচ্ছিক। সর্বোচ্চ ২০০ অক্ষর। |
| `pageUrl` | ঐচ্ছিক। সর্বোচ্চ ৫০০ অক্ষর; খালি নয় এমন হলে `http://` বা `https://` দিয়ে শুরু হতে হবে (খালি দিলে লিংক মুছে যায়)। |
| `phone` | ঐচ্ছিক। সর্বোচ্চ ৩০ অক্ষর। |

অন্তত একটা ফিল্ড দিতে হবে — কিছু না বদলালে `invalid-args`। সফল ফল:
`{ "customer": { "code": "CUST-001", "id": "…", "name": "…", "page": "…", "pageUrl": "…", "phone": "…" }, "changed": { "pageUrl": { "from": "…", "to": "…" } } }`।

### ৩.৬ `add_transaction` — কাস্টমারের টাকা পাওয়া লেখা (নতুন Running লেনদেন)

```json
{ "id": "…", "kind": "add_transaction",
  "args": { "customer": "Rahim Shop", "paid": 10000, "rate": 136.5, "date": "2026-12-06", "note": "top-up" },
  "requestedAt": "…", "requestedBy": "mumax" }
```

| arg | নিয়ম |
|---|---|
| `customer` | **আবশ্যক।** কোড বা Page নাম (৩.৫-এর মতোই)। |
| `paid` | **আবশ্যক।** টাকা (৳), ০-এর বেশি সংখ্যা। |
| `rate` | **আবশ্যক।** রেট (৳/$), ০-এর বেশি সংখ্যা। |
| `date` | ঐচ্ছিক। বৈধ `YYYY-MM-DD`; না দিলে আজ (লোকাল)। |
| `note` | ঐচ্ছিক। সর্বোচ্চ ৫০০ অক্ষর। |
| `campaignName` / `country` / `page` / `pageUrl` / `pageId` | ঐচ্ছিক (Phase 2)। ক্যাম্পেইনের নাম শুধু লেবেল; `page` না দিলে কাস্টমারের Page। |
| `marginPct` | ঐচ্ছিক, ০–৯৯। না দিলে সেটিংসের মার্জিন snapshot। `0` দিলে সত্যিকারের ০% মার্জিন (explicit)। |
| `depositType` | ঐচ্ছিক: `"regular"` (ডিফল্ট) বা `"carry"`। `carry` হলে `paid`/`rate`/`marginPct` দেওয়া যাবে না — টাকা held carry-forward থেকে আসে; একাধিক held credit থাকলে `sourceTxId` দিয়ে বাছতে হয়। অন্য ব্যবসায় (Page বদলে) carry হলে `crossBusinessConfirmed: true` + `reason` লাগবেই, নইলে `cross-business-confirmation-required`। |

অ্যাপের "নতুন লেনদেন" ফর্মের মতোই বনে: `status: "Running"`, `used: 0`,
`marginPct` বর্তমান সেটিংস থেকে snapshot, `page` কাস্টমারের Page।
**Phase 2:** নতুন ক্যাম্পেইন `CAMP-pending` থাকে (reservation নম্বর
না দেওয়া পর্যন্ত Meta binding বসে না) এবং regular deposit-এর জন্য
**initial deposit lot** লেখা হয় — `paid`/`rate`/`marginPct` সেই
lot-এর reconciled projection। Carry হলে held FIFO slice অনুযায়ী
target lot বনে ও source ক্যাম্পেইন তখনই Completed হয় যখন held
টাকা সত্যিই ব্যবহৃত হয়।
সফল ফল: `{ "transactionId": "…", "customer": { "code": "…", "name": "…" }, "date": "…", "paid": …, "rate": …, "dollars": …, "remainingUsd": …, "status": "Active" }`।
(স্টোর করা স্ট্যাটাস `Running`; `calcTx` সেটা `Active` হিসেবে দেখায় —
অ্যাপের নিয়ম।)

### ৩.৭ `update_transaction` — লেনদেন সংশোধন করা

```json
{ "id": "…", "kind": "update_transaction",
  "args": { "id": "tx-1", "paid": 11000, "note": "corrected" },
  "requestedAt": "…", "requestedBy": "mumax" }
```

| arg | নিয়ম |
|---|---|
| `id` | **আবশ্যক।** লেনদেনের id — `get_data` (৩.১৪) থেকে পাওয়া যায়। |
| `paid` | ঐচ্ছিক। ০ বা তার বেশি সংখ্যা (`paid: 0`-ও চলবে — মালিকের সংশোধন)। |
| `rate` | ঐচ্ছিক। ০-এর বেশি সংখ্যা। |
| `date` | ঐচ্ছিক। বৈধ `YYYY-MM-DD`। |
| `note` | ঐচ্ছিক। সর্বোচ্চ ৫০০ অক্ষর। |

অন্তত একটা ফিল্ড দিতে হবে। id না মিললে `not-found`।
আরও ঐচ্ছিক ফিল্ড: `marginPct`, `used`, `campaignName`, `country`,
`page`, `pageUrl`, `pageId`, `lifecycleStatus`
(`Running`/`Paused`/`Completed`/`Archived` — settlement `status`-এর
থেকে আলাদা মাত্রা), `confirmed`, `reason`, আর `status`
(`Running`/`Completed`/`Pending`/`Due`/`Carry Forward`)।
**মালিকের সংশোধন (v2.8.11):** যে ক্যাম্পেইনে deposit lot / expense
event / Meta binding / CAMP নম্বর আছে, তারও
`paid`/`rate`/`marginPct`/`used` বদলানো যায় — কখনো hard-block নয়।
শর্ত: `confirmed: true` + `reason` আবশ্যক (না থাকলে
`confirm-required`, কিছুই বদলায় না)। বদলটি silent overwrite নয়:
পুরনো lot superseded হয়ে correction lot বসে, `used` বদলালে expense
correction event হয়, allocation নতুন করে মেলে, audit-এ old/new +
reason থাকে, ইতিহাস সংরক্ষিত থাকে। `paid: 0`-ও চলবে। নতুন টাকার
জন্য আগের মতোই `add_topup`, মোট খরচের জন্য Meta-ID
`set_total_spend`। নাম/দেশ/Page/lifecycle বদলানো যায় (অডিটসহ)। Archive শুধু Completed/Carry Forward থেকে,
`confirmed: true`সহ; unarchive (`lifecycleStatus: "Running"`)
Completed-এ ফেরায়। সফল ফল:
`{ "transactionId": "…", "customer": { "code": "…", "name": "…" }, "changed": { "paid": { "from": …, "to": … } }, "paid": …, "rate": …, "dollars": …, "used": …, "remainingUsd": …, "status": "…" }`।

### ৩.৮ `delete_transaction` — লেনদেন মোছা (শুধু `confirm:true` থাকলে)

```json
{ "id": "…", "kind": "delete_transaction",
  "args": { "id": "tx-2", "confirm": true },
  "requestedAt": "…", "requestedBy": "mumax" }
```

`confirm: true` না থাকলে `confirm-required` — কিছুই মোছে না। id না
মিললে `not-found`। সফল ফল — ঠিক কী মোছা হয়েছে তা-ই লেখা থাকে:
`{ "deleted": { "transactionId": "tx-2", "customer": { "code": "CUST-002", "name": "…" }, "date": "…", "paid": …, "dollars": …, "used": … } }`।
মোছা এন্ট্রি সিঙ্কে tombstone হয়ে অন্য ডিভাইসেও মোছে।
**মালিকের মোছা (v2.8.11):** deposit lot / expense event / Meta
binding / CAMP নম্বর থাকলেও মোছা যায় — কখনো hard-block নয়। শর্ত:
`confirm: true` (বা `confirmed: true`) + `reason` আবশ্যক (reason না
থাকলে `confirm-required`)। ক্যাম্পেইন সক্রিয় তালিকা থেকে সরে যায়,
tombstone সিঙ্কে মোছে, CAMP নম্বর retired হয় (কখনো আবার ব্যবহার
নয়), held carry void হয়, আর lot/event/allocation/audit ইতিহাস
সংরক্ষিত থাকে।

### ৩.৯ `delete_customer` — কাস্টমার মোছা (তার সব লেনদেনসহ, শুধু `confirm:true` থাকলে)

```json
{ "id": "…", "kind": "delete_customer",
  "args": { "customer": "CUST-001", "confirm": true },
  "requestedAt": "…", "requestedBy": "mumax" }
```

`customer` কোড বা Page নাম (৩.৫-এর মতোই)। `confirm: true` না থাকলে
`confirm-required`। সফল ফল:
`{ "deleted": { "code": "CUST-001", "id": "…", "name": "…", "page": "…", "transactions": 1, "transactionIds": ["tx-1"] } }`।
কাস্টমার + তার সব লেনদেন — দুটোই tombstone হয়ে সিঙ্কে মোছে।
**মালিকের মোছা (v2.8.11):** কাস্টমারের ক্যাম্পেইনে আর্থিক ইতিহাস
বা held carry slice থাকলেও মোছা যায় — কখনো hard-block নয়। শর্ত:
`confirm: true` (বা `confirmed: true`) + `reason` আবশ্যক। সব
ক্যাম্পেইন cascade-delete হয় (প্রতিটির audit, CAMP নম্বর retired),
কাস্টমার কোড retired হয়, ইতিহাস সংরক্ষিত থাকে।

### ৩.১০ `add_fund` — ফান্ডে ডলার লোড করা

```json
{ "id": "…", "kind": "add_fund",
  "args": { "date": "2026-12-06", "source": "Nagad", "rate": 135, "usd": 50, "note": "load" },
  "requestedAt": "…", "requestedBy": "mumax" }
```

| arg | নিয়ম |
|---|---|
| `rate` | **আবশ্যক।** ০-এর বেশি সংখ্যা। |
| `usd` | **আবশ্যক।** ০-এর বেশি সংখ্যা। |
| `date` | ঐচ্ছিক। বৈধ `YYYY-MM-DD`; না দিলে আজ। |
| `source` | ঐচ্ছিক। ১–১০০ অক্ষর; না দিলে `Bkash` (অ্যাপের ফর্মের ডিফল্ট)। |
| `note` | ঐচ্ছিক। সর্বোচ্চ ৫০০ অক্ষর। |

অ্যাপের "অ্যাড ফান্ড" ফর্মের মতোই: একই তারিখ+$+রেটের কেনার লগ
এন্ট্রি থাকলে সেটার সঙ্গে বাঁধা হয়, না থাকলে নতুন লগ এন্ট্রি বনে
(রিপোর্টের গড় রেটের উৎস)। **রুটিন ফান্ড লোড হাতে করাই নিয়ম** —
এই কমান্ড শুধু সংশোধন/সম্পূর্ণতার জন্য। সফল ফল:
`{ "fundId": "…", "date": "…", "source": "…", "rate": …, "usd": …, "costBdt": …, "purchaseId": "…", "purchaseCreated": true }`।

### ৩.১১ `update_fund` — ফান্ড এন্ট্রি সংশোধন করা

```json
{ "id": "…", "kind": "update_fund",
  "args": { "id": "f-1", "usd": 60 },
  "requestedAt": "…", "requestedBy": "mumax" }
```

| arg | নিয়ম |
|---|---|
| `id` | **আবশ্যক।** ফান্ড এন্ট্রির id — `get_data` (৩.১৪) থেকে। |
| `date` / `source` / `rate` / `usd` / `note` | ঐচ্ছিক — ৩.১০-এর নিয়মই। অন্তত একটা দিতে হবে। |

লিংকড কেনার লগ এন্ট্রি থাকলে সেটাও আপডেট হয় (ফান্ড ফর্মের মতোই)।
সফল ফল: `{ "fundId": "…", "changed": { "usd": { "from": …, "to": … } }, "date": "…", "source": "…", "rate": …, "usd": …, "costBdt": …, "purchaseUpdated": true }`।

### ৩.১২ `delete_fund` — ফান্ড এন্ট্রি মোছা (শুধু `confirm:true` থাকলে)

```json
{ "id": "…", "kind": "delete_fund",
  "args": { "id": "f-1", "confirm": true },
  "requestedAt": "…", "requestedBy": "mumax" }
```

`confirm: true` না থাকলে `confirm-required`। অ্যাপের হাতে মোছার
মতোই: শুধু ফান্ড এন্ট্রি মোছে — লিংকড কেনার লগ এন্ট্রি থাকলে সেটা
থেকে যায় (রিপোর্টের ইতিহাস)। সফল ফল:
`{ "deleted": { "fundId": "…", "date": "…", "source": "…", "rate": …, "usd": …, "costBdt": … } }`।

### ৩.১৩ `set_total_spend` — লেনদেনের মোট খরচ বসানো

```json
{ "id": "…", "kind": "set_total_spend",
  "args": { "campaign": "Rahim Shop", "total": 20 },
  "requestedAt": "…", "requestedBy": "mumax" }
```

| arg | নিয়ম |
|---|---|
| `campaign` | **আবশ্যক।** কাস্টমারের **Page নাম, হুবহু** (৩.১-এর মতোই) — একাধিক মিললে `multiple-customers`, না মিললে `customer-not-found`। |
| `total` | **আবশ্যক।** এখন পর্যন্ত মোট ব্যবহৃত ডলার — ০ বা তার বেশি সংখ্যা। |

অ্যাপের "Set Total Spend" বোতামের মতোই: ওই কাস্টমারের **সর্বশেষ
Running** লেনদেনের `used`-এ সরাসরি বসে (কোনো উপরের সীমা নেই —
প্রাপ্তের বেশি হলে বাড়তি অংশ Due হয়)। Running লেনদেন না থাকলে
`no-running-tx`।
**Phase 2:** `campaign`-এর বদলে Meta-ID ঠিকানা
(`metaCampaignId` + `metaAdAccountId` + ঐচ্ছিক
`expectedCampaignId`, ঐচ্ছিক `date`/`reason`) দেওয়া যায় — তখন
সংশোধনটা exact ক্যাম্পেইনে **correction event** হিসেবে লেখা হয়
(delta, FIFO consume/release), সরাসরি overwrite নয়। Binding/guard
না মিললে total unmatched review-তে যায়। Paused/Pending
(settling) ক্যাম্পেইনে `reason` লাগবে। Page ঠিকানায়
`spendMatchMode`-এর নিয়ম ৩.১-এর মতোই (dual = ঠিক একটা eligible +
জোরালো warning; meta-id-only = review-তে বাতিল)। সফল ফল:
`{ "customer": { "code": "…", "name": "…" }, "transactionId": "…", "previousUsedUsd": …, "usedUsd": …, "remainingUsd": …, "status": "…", "dueBdt": … }`।

### ৩.১৪ `get_data` — পুরো ডাটা পড়া

```json
{ "id": "…", "kind": "get_data", "args": {}, "requestedAt": "…", "requestedBy": "mumax" }
```

কিছুই বদলায় না — শুধু পুরো ডাটা ফেরে (লেনদেন/ফান্ডের id পেতে এটাই
ব্যবহার করুন): `{ "generatedAt": "…", "counts": { "customers": …, "transactions": …, "fund": …, "fundCredit": …, "dollarPurchases": …, "deposits": …, "expenseEvents": …, "expenseAllocations": …, "unmatchedExpenses": …, "auditEvents": … }, "spendMatchMode": "…", "unmatchedPending": …, "customers": […], "transactions": […], "fund": […], "fundCredit": […], "dollarPurchases": […], "deposits": […], "expenseEvents": […], "expenseAllocations": […], "unmatchedExpenses": […], "auditEvents": […], "additionalProfit": { "total": …, "count": …, "entries": […] } }`।
Phase 2-র পাঁচটি append-only collection-ও (deposit lot, expense
event/allocation, unmatched, audit) এতে থাকে — unmatched review-র
id এখান থেকেই পাওয়া যায়।
v2.5.5 — `profit` লেজার আর নেই: Additional Profit এখন live হিসাব
(সব Completed অর্ডারের প্রাপ্ত − ব্যবহৃত-র যোগফল), তাই `get_data`
সেটাই ফেরে। এতে টোকেন/পাসওয়ার্ড/কনফিগ কিছু থাকে না — শুধু
ব্যবহারকারীর নিজের রেকর্ড (নাম, Page, ফোন, টাকা, খরচ)।

### ৩.১৬ `add_fund_credit` — ফান্ডে খরচ (Credit) যোগ করা (v2.7.4)

```json
{ "id": "…", "kind": "add_fund_credit",
  "args": { "date": "2026-12-11", "amountUsd": 2, "purpose": "Card fee", "note": "" },
  "requestedAt": "…", "requestedBy": "mumax" }
```

| arg | নিয়ম |
|---|---|
| `amountUsd` | **আবশ্যক।** ০-এর বেশি সংখ্যা (ডলার)। |
| `purpose` | **আবশ্যক।** ১–২০০ অক্ষর — খরচের কারণ (যেমন কার্ড ফি, ভুলে হারানো, ডিক্লাইন ফি)। |
| `date` | ঐচ্ছিক। বৈধ `YYYY-MM-DD`; না দিলে আজ। |
| `note` | ঐচ্ছিক। সর্বোচ্চ ৫০০ অক্ষর। |

অ্যাপের "ফান্ড লেনদেন → Credit" ফর্মের মতোই: রেট নেই — খরচ সরাসরি
ডলারে। ফান্ডের অবশিষ্ট থেকে বাদ যায় (`remaining = loaded − used −
credit`)। সফল ফল:
`{ "fundCreditId": "…", "date": "…", "amountUsd": …, "purpose": "…", "note": "…" }`।

### ৩.১৭ `update_fund_credit` — খরচের এন্ট্রি সংশোধন করা (v2.7.4)

```json
{ "id": "…", "kind": "update_fund_credit",
  "args": { "id": "fc-1", "amountUsd": 1.5 },
  "requestedAt": "…", "requestedBy": "mumax" }
```

| arg | নিয়ম |
|---|---|
| `id` | **আবশ্যক।** খরচের এন্ট্রির id — `get_data` (৩.১৪) থেকে। |
| `date` / `amountUsd` / `purpose` / `note` | ঐচ্ছিক — ৩.১৬-এর নিয়মই। অন্তত একটা দিতে হবে। |

সফল ফল: `{ "fundCreditId": "…", "changed": { "amountUsd": { "from": …, "to": … } }, "date": "…", "amountUsd": …, "purpose": "…", "note": "…" }`।

### ৩.১৮ `delete_fund_credit` — খরচের এন্ট্রি মোছা (শুধু `confirm:true` থাকলে) (v2.7.4)

```json
{ "id": "…", "kind": "delete_fund_credit",
  "args": { "id": "fc-1", "confirm": true },
  "requestedAt": "…", "requestedBy": "mumax" }
```

`confirm: true` না থাকলে `confirm-required`। অ্যাপের হাতে মোছার
মতোই: tombstone হয়ে সিঙ্কে মোছে। সফল ফল:
`{ "deleted": { "fundCreditId": "…", "date": "…", "amountUsd": …, "purpose": "…", "note": "…" } }`।

### ৩.১৯ Complete = হিসাব শেষ (v2.5.5 — কোনো আলাদা কমান্ড নেই)

`settle_transaction` (v2.5.3) আর `unsettle_transaction` (v2.5.4) —
দুটোই **তুলে দেওয়া হয়েছে**। "Complete" এখন শুধু একটা স্ট্যাটাস:
`update_transaction` (৩.৬) দিয়ে স্ট্যাটাস `Completed` করলেই হিসাব
শেষ — বাকি টাকা (প্রাপ্ত ডলার − ব্যবহৃত ডলার) **নিজে থেকে**
Additional Profit হয় (live হিসাব — কোনো লেজার লেখা হয় না, কোনো
স্ন্যাপশট নয়)। Completed অর্ডারে Used = পুরো প্রাপ্ত ডলার, ১০০%,
বাকি $0 দেখায়। স্ট্যাটাস আবার Running/Pending করলেই আগের সাধারণ
হিসাব ফিরে আসে — আলাদা করে "খুলতে" হয় না। **ফান্ড কখনো ছোঁয়া হয়
না।** পুরনো `settle_transaction` / `unsettle_transaction` কমান্ড
পাঠালে `unknown-kind` দিয়ে বাতিল হয়।

### ৩.২০ `add_topup` — ক্যাম্পেইনে নতুন deposit lot (Phase 2)

```json
{ "id": "…", "kind": "add_topup",
  "args": { "campaignId": "tx-1", "paid": 5000, "rate": 136.5, "marginPct": 23, "date": "2026-12-12" },
  "requestedAt": "…", "requestedBy": "mumax" }
```

| arg | নিয়ম |
|---|---|
| `campaignId` | **আবশ্যক।** Internal campaign id (`get_data`/`state.json` থেকে)। |
| `paid` / `rate` | **আবশ্যক।** টাকা (৳) ও রেট (৳/$), ০-এর বেশি। |
| `marginPct` | ঐচ্ছিক, ০–৯৯ (`0` = সত্যিকারের ০%)। না দিলে সেটিংসের মার্জিন। |
| `date` / `note` / `reason` | ঐচ্ছিক। |
| `backdatedApproved` | ঐচ্ছিক। সর্বশেষ lot-এর আগের তারিখ হলে preview দেখে ব্যবহারকারীর অনুমোদনের পরই `true` — নইলে `backdated-approval-required`। |

নতুন টাকা সবসময় **নতুন lot** হিসেবে যোগ হয় (পুরনো lot বদলায় না);
Due থাকলে top-up আগে Due শোধ করে। Completed/Carry
Forward/Archived ক্যাম্পেইনে top-up বসে না — আগে reopen বা নতুন
ক্যাম্পেইন। সফল ফলে `depositLotId`, আগের/পরের remaining ও
`campaignNumber` থাকে।

### ৩.২১ `bind_meta_campaign` — Meta Campaign ID binding (Phase 2)

```json
{ "id": "…", "kind": "bind_meta_campaign",
  "args": { "campaignId": "tx-1", "metaCampaignId": "120001", "metaAdAccountId": "act_9",
            "metaCampaignName": "Hotel Leads", "country": "Bahrain", "pageName": "Hotel Page",
            "effectiveFrom": "2026-12-01", "reason": "user confirmed the binding",
            "confirmation": { "confirmed": true, "campaignId": "tx-1", "metaCampaignId": "120001",
                              "metaAdAccountId": "act_9", "remainingUsd": 100 } },
  "requestedAt": "…", "requestedBy": "mumax" }
```

- **Confirmation payload + `reason` ছাড়া binding হয় না**
  (`confirm-required` / `invalid-args`)। Confirmation-এ customer
  নাম/কোড, campaign নাম/CAMP নম্বর, দেশ, Page নাম/ID, Meta
  Campaign ID, ad account, Meta নাম/status, remaining ও
  effective-from পড়ে শুনিয়ে ব্যবহারকারীর স্পষ্ট সম্মতি নিতে হয়;
  ব্যর্থ ফলের `message`-এ সেই confirmation data লেখা থাকে।
- `CAMP-pending` ক্যাম্পেইনে binding বসে না
  (`pending-campaign-number`)। একই Meta Campaign ID-র দ্বিতীয়
  active binding বাতিল (`duplicate-binding`)।
- Unbind: `"action": "unbind"`, `confirmed: true` + `reason`
  আবশ্যক। পুরনো binding `superseded` হয়, ID ফাঁকা string দিয়ে
  মোছে — ইতিহাসের খরচ কখনো সরে না।

### ৩.২২ `resolve_unmatched` — unmatched খরচের নিষ্পত্তি (Phase 2)

```json
{ "id": "…", "kind": "resolve_unmatched",
  "args": { "unmatchedId": "unmatched-…", "action": "assign", "campaignId": "tx-1",
            "confirmed": true, "reason": "binding confirmed, amount verified" },
  "requestedAt": "…", "requestedBy": "mumax" }
```

| `action` | নিয়ম |
|---|---|
| `assign` | `campaignId` আবশ্যক; ওই ক্যাম্পেইনে এই Meta Campaign ID-র **confirmed active binding** আগে থাকতে হবে (`binding-not-confirmed` নইলে)। Expense event + allocation বনে, রেকর্ড `assigned` হয়। |
| `resolved-duplicate` | `existingExpenseEventId` আবশ্যক — যে event-এ এই টাকা আগেই লেখা হয়েছে। |
| `resolved-invalid-source` | `reason`-এ প্রমাণ/কারণ লিখতে হবে। রেকর্ড ইতিহাসে থেকে যায়। |

সব action-এ `confirmed: true` + `reason` লাগে। **Delete/Ignore
বলে কোনো action নেই** — unmatched বা audit/আর্থিক রেকর্ড মোছার
কোনো bridge কমান্ড নেই। একবার নিষ্পত্তি হলে আবার হয় না
(`already-resolved`)।

### ৩.২৩ `migration_preview` — চূড়ান্ত মাইগ্রেশন প্রিভিউ (v2.8.0)

```json
{ "id": "…", "kind": "migration_preview",
  "args": { "stage": "faisal", "migrationId": "v280-final-migration",
            "expectedCustomerCount": 12, "expectedCampaignCount": 20 },
  "requestedAt": "…", "requestedBy": "mumax" }
```

- Read-only: clone-এ CAMP numbering plan, opening lot/event,
  merge, tombstone/retirement plan ও cent-exact reconciliation
  দেখায়। আসল ডাটা বদলায় না।
- `stage`: `faisal` (numbering/opening + CUST-012 → CUST-003),
  `shahin` (CUST-010 → CUST-005; Faisal আগে শেষ হতে হবে), বা
  `all` (শুধু preview-র জন্য দুটো একসঙ্গে দেখা)।

### ৩.২৪ `migration_apply` — অনুমোদিত চূড়ান্ত মাইগ্রেশন (v2.8.0)

```json
{ "id": "…", "kind": "migration_apply",
  "args": { "stage": "faisal", "migrationId": "v280-final-migration",
            "confirmed": true, "backupConfirmed": true,
            "expectedCustomerCount": 12, "expectedCampaignCount": 20,
            "reason": "user approved final migration after verified backup/clone" },
  "requestedAt": "…", "requestedBy": "mumax" }
```

- শুধু নির্দিষ্ট অনুমোদিত দুই merge; generic merge নয়।
  Faisal আগে, তারপর আলাদা command-এ Shahin।
- App আগে Firestore-এ এক transaction-এ numbering seed,
  historical reservation ও stage retirement লিখে/যাচাই করে;
  সেটা ব্যর্থ হলে local merge হয় না। তারপর clone-first local
  apply + reconciliation; $0.01 অমিল হলেও থামে, আংশিক বদল হয় না।
- Shahin-এর Hotel নম্বর primary থাকে; Agro নম্বর labelled
  customer note + provenance-এ থাকে, হারায় না।
- একই stage আবার চালালে idempotent duplicate ফল আসে; নতুন
  lot/event/merge তৈরি হয় না। Rollback মানে যাচাই করা
  `.itcb` backup restore — retired code কখনো পুনরায় দেওয়া হয় না।


### ৩.২৫ `merge_mistaken_topup` — ভুল top-up ক্যাম্পেইন আসল ক্যাম্পেইনে merge (v2.8.11)

```json
{ "id": "…", "kind": "merge_mistaken_topup",
  "args": { "sourceCampaignId": "tx-mistake", "targetCampaignId": "tx-hotel",
            "confirmed": true, "reason": "top-up added to a new campaign by mistake" },
  "requestedAt": "…", "requestedBy": "mumax" }
```

- `confirmed: true` + `reason` আবশ্যক (`confirm-required` নইলে)।
  পাঠানোর আগে source/target CAMP, paid, remaining পড়ে শুনিয়ে
  ব্যবহারকারীর স্পষ্ট সম্মতি নিতে হয়।
- Guard: একই কাস্টমার, আলাদা ক্যাম্পেইন; source unbound (Meta ID
  নেই), `used` ০ ও expense event যোগফল ০, consume/due allocation
  নেই, active lot আছে; target `Running` (Completed/Carry
  Forward/Archived নয়)। Guard ব্যর্থ হলে কিছুই বদলায় না।
- প্রয়োগ: source-এর প্রতিটা active lot-এর পুরো basis-এ
  transfer-out allocation + negative refund/reversal lot বসে
  (source paid/dollars ০ হয়), target-এ একই paid/margin/rate/date-এর
  top-up lot বসে (`sourceCampaignId`/`sourceLotId` provenance +
  note/reasonসহ)। Source `Completed` + `Archived`, alarm বন্ধ,
  note-এ "Merged into CAMP-…"। দুই ক্যাম্পেইনেই audit event।
- Atomic: clone-এ পুরো কাজ হয়ে কাস্টমারের মোট paid/remaining
  (এবং dollars/used, fund, profit) আগের সঙ্গে মিললেই commit;
  অমিল হলে rollback, কিছুই বদলায় না।
- একই command id আবার পাঠালে `duplicate: true` — টাকা দুইবার
  সরে না।

## ৪. ফল ফাইলের আকার

সফল:

```json
{ "id": "mumax-20261206-013000-a1b2", "ok": true,
  "result": { …kind অনুযায়ী… }, "executedAt": "2026-12-06T01:35:00.000Z" }
```

ব্যর্থ (বাতিল):

```json
{ "id": "mumax-20261206-013000-a1b2", "ok": false,
  "error": "unknown-kind", "message": "…মানুষের পড়ার মতো বিস্তারিত…",
  "executedAt": "2026-12-06T01:35:00.000Z" }
```

`error` সবসময় একটা কোড স্ট্রিং — `message` শুধু বাড়তি বিস্তারিত
(থাকতেও পারে, নাও পারে)।

## ৫. Dedup — একই id কখনো দুইবার চলে না

- অ্যাপ চলা কমান্ডের id মনে রাখে — `db.settings.bridgeExecutedIds`-এ,
  **সর্বশেষ ২০০টি**। রিস্টার্টেও থাকে, PC-ফোনে সিঙ্কও হয়।
- কমান্ড ফাইল আবার এলে (মোছা যায়নি, বা ফাইলটি আবার লেখা হয়েছে) —
  অ্যাপ সেটা **চালাবে না**। ফল ফাইলে লিখবে
  `{ "ok": true, "result": { "duplicate": true, "note": "already executed" } }`,
  তারপর ফাইলটি মুছে ফেলবে। অডিটে `bridge.duplicate` হিসেবে যাবে।
- ফল লিখতে গিয়ে ব্যর্থ হলে id আগেই মনে রাখা থাকে — তাই পরের চক্রে
  সেটা ডুপ্লিকেট-বাদ হবে, আবার চলবে না।

## ৬. কখন চলে, কখন চলে না (polling)

- অ্যাপ **খোলা** থাকলে আর **Google লিংক** থাকলে (Drive টোকেন আছে) —
  প্রতি **সিঙ্ক-চক্রে** (Settings-এ "ব্যালেন্স চেকের বিরতি", ডিফল্ট
  **২ ঘণ্টা**) একবার ফোল্ডারটি দেখা হয়। আলাদা আগ্রাসী টাইমার নেই।
  v2.4.1 থেকে: বুট/লগইনের **~৬০ সেকেন্ড পর** প্রথম চক্রটি চলে (টোকেন
  থাকলে) — ২ ঘণ্টার প্রথম টিকের অপেক্ষায় নয়; টোকেন না থাকলে চক্রটি
  `not-linked` হয়ে স্ট্যাটাস লাইনে দেখায়।
- Settings → Drive-এ **"এখনই কমান্ড দেখুন"** বোতাম চাপলে এখনই একবার
  দেখা হয় — v2.5.0 থেকে **হেডারেও একই বোতাম** আছে (সিঙ্ক পিলের পাশে,
  "কমান্ড চেক" — ফোনে আইকন-মাত্র), পাশে শেষ চেকের সময়সহ।
  v2.4.1 থেকে: টোকেন না থাকলেও বোতামটি চাপা যায় — চাপ দিলে
  আবার Google সাইন-ইন চেষ্টা হয় (PC-তে পপ-আপ, ফোনে consent), তারপর
  দেখা চলতে থাকে।
- Google লিংক না থাকলে কমান্ড **কখনো চলে না** — ফাইল পড়াও হয় না,
  কিছুই লেখা হয় না।
- এক চক্রে একাধিক কমান্ড ফাইল থাকলে পুরনো (modifiedTime অনুযায়ী)
  আগে চলে।
- একটা কমান্ডের ব্যর্থতা অন্য কমান্ডকে আটকায় না, চক্রকেও থামায় না।
- **Auto-refresh:** একই চক্রে `state.json`-ও আবার লেখা হয় (টগল ON
  থাকলে — ডিফল্ট ON; Settings → Drive-এ বন্ধ করা যায়)। `screen.png`
  কখনো নিজে থেকে যায় না — শুধু "Mumax-কে দেখাও" চাপলে (v2.4.1 থেকে:
  `state.json` আগে লেখা হয়, `screen.png` পরে — স্ক্রিনশট ব্যর্থ হলেও
  `state.json`-এর লেখা থাকে)।

## ৬ক. "Mumax-কে দেখাও" — ফোন বনাম PC (v2.4.1)

- **ফোনে:** বোতাম চাপলে শুধু `state.json` লেখা হয় — ফোনে স্ক্রিনশট
  নেওয়া যায় না, তাই `screen.png` যায় না। এটা এরর নয়।
- **PC-তে:** `state.json` + `screen.png` দুটোই যায় (এই ক্রমেই)।
- **টোকেন না থাকলে** (সেশন restore/রিস্টার্টের পর টোকেন মেমরি থেকে
  গেছে): চাপ দিলেই আবার Google সাইন-ইন চেষ্টা হয় — PC-তে তাজা
  পপ-আপ (সাইন-ইন করা থাকলে একই অ্যাকাউন্টে লিঙ্ক, uid বদলায় না),
  ফোনে নেটিভ অনুমতির পথ। টোকেন পেলে একই চাপে লেখা চলতে থাকে।
  ব্যর্থ হলে আসল এরর কোড+বার্তা দেখানো হয়। স্বয়ংক্রিয় চক্রে কখনো
  পপ-আপ খোলা হয় না।
- **টাইমআউট:** প্রতিটি Drive কলে টাইমআউট আছে — মেটাডাটা/তালিকা
  ৬০ সেকেন্ড, মিডিয়া আপলোড ১৮০ সেকেন্ড; নেটওয়ার্ক ব্যর্থতায়
  একবার retry; আটকে গেলে `drive-timeout` এরর আসে।

## ৭. Error কোড (ফল ফাইলের `error` ফিল্ডে যা আসতে পারে)

| কোড | মানে |
|---|---|
| `malformed-json` | ফাইলটি বৈধ JSON নয় |
| `not-an-object` | JSON অবজেক্ট নয় (অ্যারে/সংখ্যা/লেখা) |
| `invalid-id` | id নেই বা ভুল আকারের |
| `id-mismatch` | ফাইলের নামের id আর body-র id মেলে না |
| `unknown-kind` | kind ২০টির একটা নয় |
| `invalid-requested-by` | `requestedBy` `"mumax"` নয় |
| `invalid-args` | args ভুল আকারের / অচেনা key / `get_state`/`get_data`-এ args আছে / বদলানোর মতো কিছু দেওয়া হয়নি |
| `invalid-date` | `date` বৈধ `YYYY-MM-DD` নয় |
| `invalid-amount` | `amount` সংখ্যা নয় বা ০-এর বেশি নয় |
| `forbidden-setting` | নিষিদ্ধ সেটিংস key (baseRate / fund / mcpEnabled / …) |
| `invalid-setting-value` | সেটিংসের মান সীমার বাইরে |
| `customer-not-found` | ওই কোড বা Page নামে কোনো কাস্টমার নেই |
| `multiple-customers` | একাধিক কাস্টমারের একই Page নাম |
| `no-running-tx` | কাস্টমারের কোনো Running লেনদেন নেই |
| `overspend` | বাকি ব্যালেন্সের বেশি খরচ (`allowOverspend` ছাড়া) |
| `duplicate-customer` | একই নামে কাস্টমার আগেই আছে |
| `confirm-required` | মোছার কমান্ডে `confirm: true` নেই — কিছুই মোছে না |
| `not-found` | ওই id-র লেনদেন/ফান্ড এন্ট্রি নেই (`get_data` দিয়ে id দেখুন) |
| `execution-failed` | চালাতে গিয়ে অন্য কোনো ব্যর্থতা |
| `financial-history-protected` | lot/event/binding/CAMP নম্বর থাকা ক্যাম্পেইনের টাকা overwrite বা মোছা বাতিল — নিরাপদ পথ message-এ |
| `cross-business-confirmation-required` | অন্য ব্যবসায় carry — `crossBusinessConfirmed:true` + `reason` লাগবে |
| `backdated-approval-required` | পেছনের তারিখের top-up — preview অনুমোদন লাগবে |
| `pending-campaign-number` | `CAMP-pending` ক্যাম্পেইনে binding বসে না |
| `duplicate-binding` | একই Meta Campaign ID-র active binding আগেই আছে |
| `binding-not-confirmed` | unmatched assign-এর আগে confirmed binding নেই |
| `already-resolved` | unmatched রেকর্ড আগেই নিষ্পত্তি হয়েছে |
| `reason-required` | Paused/Pending settling খরচে কারণ লাগবে |
| `campaign-model-unavailable` | অ্যাপে `campaign-model.js` লোড হয়নি (Phase 2 wiring অসম্পূর্ণ) |

**Unmatched ফল error নয়:** Meta-ID/dual/meta-id-only পথে মিল ব্যর্থ
হলে ফল `ok: true` কিন্তু `result.unmatched: true` + `reason` +
জোরালো `warning` — টাকা কোথাও বসেনি, review-তে আছে। Sender-কে
এটা অবশ্যই পড়তে হবে; `ok: true` মানেই খরচ বসেছে নয়।

কোনো ভুল কমান্ড **আংশিক চলে না** — যাচাইয়ে আটকালে কিছুই বদলায় না,
শুধু ফল ফাইলে error কোড লেখা হয়।

## ৮. যা কখনো হয় না (নিরাপত্তা)

- **ডলার রেট (`baseRate`) কখনো বদলায় না** — `update_setting`-এও
  নিষিদ্ধ (`forbidden-setting`)।
- **অনুমতি ছাড়া কিছু হয় না** — কমান্ড শুধু তখনই লেখা হয় যখন
  ব্যবহারকারী ঠিক সেই কাজটাই বলেন/অনুমোদন করেন। একমাত্র ব্যতিক্রম
  অনুমোদিত শিডিউল (২ ঘণ্টার খরচ সিঙ্ক, ক্যাম্পেইন চেক)।
- **চুপচাপ মোছা হয় না** — `delete_customer` / `delete_transaction` /
  `delete_fund` শুধু `confirm: true` থাকলেই চলে, আর ফল ফাইলে ঠিক কী
  মোছা হয়েছে তা লেখা থাকে। ব্যবহারকারী ঠিক সেই মোছাটা স্পষ্ট করে
  না বললে মোছার কমান্ড লেখাই হয় না।
- **ফান্ড রুটিনে বদলায় না** — ফান্ড লোড হাতে করাই নিয়ম;
  `add_fund` / `update_fund` শুধু সংশোধন/সম্পূর্ণতার জন্য।
- **Meta ক্যাম্পেইন / WhatsApp কখনো ছোঁয়া হয় না** — bridge শুধু
  অ্যাপের নিজের ডাটার জন্য; ক্যাম্পেইনের বাজেট/টার্গেটিং/কপি/
  স্ট্যাটাস বদলানো বা WhatsApp পাঠানোর কোনো কমান্ড নেই।
- **টাকা চুপচাপ ছোঁয়া হয় না** — খরচ শুধু `add_daily_spend`-এর
  নির্ধারিত পথে (Running লেনদেনে, dedup-সহ) বা `set_total_spend`-এ
  যোগ হয়। মালিকের edit/delete/correct কখনো hard-block নয়
  (v2.8.11): lot/bound/numbered ক্যাম্পেইনেও `confirmed: true` +
  `reason` দিয়ে append-only correction/reversal + audit-এ হয়,
  ইতিহাস কখনো মোছে না। নতুন টাকা `add_topup` lot হিসেবে যায়।
  Unmatched/audit/আর্থিক রেকর্ড নিজে মোছার কোনো কমান্ড নেই।
- **`state.json` whitelist (Phase 2)** — ক্যাম্পেইনের সারাংশ
  (CAMP নম্বর/নাম, customer কোড/নাম, Page, দেশ, lifecycle/settlement
  status, remaining, Meta Campaign ID/account, binding status) ও
  `unmatchedPending` সংখ্যা যোগ হয়েছে। ফোন, নোট, proof, token,
  deposit lot ও নতুন `auditEvents` কখনো `state.json`-এ যায় না
  (আগের শেষ-২০ local audit summary আগের মতোই থাকে)।
- **গোপন কিছু কখনো Drive-এ যায় না** — `state.json` আগের মতোই
  whitelist + sanitizer + assertNoSecrets দিয়ে বানানো হয়; কমান্ড
  বা ফল ফাইলে টোকেন/পাসওয়ার্ড/কনফিগ থাকে না।

## ৯. অ্যাপে যা দেখা যায়

Settings → Drive-এ **"দ্বিমুখী Drive সংযোগ"** অংশে: সংযোগের অবস্থা
(Google লিংক আছে কি না), `state.json` শেষ কখন তাজা হয়েছে, শেষ
কমান্ড (id + kind + সময়) বা "এখনো কোনো কমান্ড আসেনি", auto-refresh
টগল (ডিফল্ট ON), "এখনই কমান্ড দেখুন" বোতাম। প্রতিটি কমান্ড
(received / executed / rejected / duplicate-skipped) Settings-এর
Activity log-এ অডিট এন্ট্রি হিসেবে থাকে। v2.5.0 থেকে হেডারেও
"কমান্ড চেক" বোতাম আছে (সিঙ্ক পিলের পাশে) — শেষ চেকের সময়সহ।

## ১০. লেখার সময় মনে রাখার তালিকা (Mumax-এর জন্য)

1. ফোল্ডার: Drive-এর **`CM Software`** (দৃশ্যমান ফোল্ডার)।
2. ফাইলের নাম: `cmd-<id>.json` — id ছোট, অনন্য, শুধু
   অক্ষর/সংখ্যা/`-`/`_`।
3. body-র `id` আর ফাইলের নামের `id` **একই** হতে হবে।
4. `kind` শুধু ২২টির একটা; `args` ঠিক আকারে (অচেনা arg থাকলেই বাতিল); `requestedBy: "mumax"`।
5. খরচে Page নাম আর Meta ID **কখনো মেশাবেন না** — Meta-ID ঠিকানাই নিয়ম (`metaCampaignId` + `metaAdAccountId` + `expectedCampaignId` guard); Page ঠিকানা শুধু `spendMatchMode` অনুযায়ী। `result.unmatched: true` এলে টাকা বসেনি — review দেখুন।
6. ফল দেখতে `cmd-<id>.result.json` পড়ুন — `ok: true` হলে চলেছে,
   `ok: false` হলে `error` কোড দেখুন (উপরে ৭ নম্বর)।
7. অ্যাপ খোলা + Google লিংক থাকলেই কমান্ড চলবে — সাধারণত পরের
   সিঙ্ক-চক্রে (ডিফল্ট ২ ঘণ্টা), অথবা ব্যবহারকারী "এখনই কমান্ড
   দেখুন" চাপলে। অ্যাপ বন্ধ থাকলে কমান্ড অপেক্ষা করবে — হারাবে না।
8. একই id দিয়ে দুইবার লিখবেন না — দ্বিতীয়বার ডুপ্লিকেট-বাদ হবে।
9. মোছার কমান্ড (`delete_*`) শুধু ব্যবহারকারী ঠিক সেই মোছাটা
   স্পষ্ট করে বললেই, `confirm: true`-সহ লিখুন — ফল ফাইলে ঠিক কী
   মোছা হয়েছে তা দেখে নিন।
10. লেনদেন/ফান্ডের id লাগলে আগে `get_data` চালান — id ছাড়া
    `update_transaction` / `delete_transaction` / `update_fund` /
    `delete_fund` লেখা যায় না।
