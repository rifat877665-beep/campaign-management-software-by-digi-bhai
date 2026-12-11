'use strict';
/* Campaign Management Software by Digi Bhai — Google Drive backup + in-app updater (v2.2.0 Phase E)
   দুটো আলাদা কাজ, একটাই ফাইল — দুটোই শুদ্ধ (pure) ফাংশন + fetch-ইনজেকশন
   দিয়ে লেখা, যাতে আসল Google/GitHub অ্যাকাউন্ট ছাড়াই ইউনিট-টেস্ট করা যায়।

   DRIVE BACKUP (Google Drive appDataFolder — লুকানো অ্যাপ-ডাটা):
   - শুধু `drive.appdata` স্কোপ (sync-firebase.js-এ Google লগইনে
     provider.addScope() দিয়ে চাওয়া হয়)। ব্যাকআপের জন্য পুরো
     Drive চাওয়া হয় না — শুধু appDataFolder। (v2.4.4-এ bridge-এর
     জন্য পুরো Drive স্কোপ আলাদাভাবে চাওয়া হয় — নিচে দেখুন।)
   DRIVE BRIDGE (v2.3.0 Phase 3b — D1 "Mumax-কে দেখাও"):
   - শুধু চাপ দিলে দৃশ্যমান "CM Software" ফোল্ডারে screen.png +
     state.json লেখে — এজন্য `drive.file` স্কোপও লাগে (একই সাইন-ইনে
     চাওয়া হয়)। state.json-এ কখনো গোপন কিছু যায় না (whitelist +
     sanitizeBridgeValue + assertNoSecrets — নিচে দেখুন)।
   v2.4.4 — পুরো Drive স্কোপ কেন লাগে: `drive.file` শুধু অ্যাপের
   নিজের বানানো/খোলা ফাইলেই চলে — Mumax-এর (অন্য OAuth ক্লায়েন্টের)
   লেখা cmd-<id>.json ফাইল অ্যাপ `drive.file` দিয়ে দেখতেই পায় না,
   তাই bridge চক্র সবসময় ০ ফাইল পেয়ে "সফল" হতো। ব্রিজকে অন্য অ্যাপের
   লেখা কমান্ড ফাইল পড়তে, ফল ফাইল লিখতে আর কমান্ড ফাইল মুছতে হয় —
   তাই একই সাইন-ইনে `https://www.googleapis.com/auth/drive` (পুরো
   Drive) স্কোপও চাওয়া হয় (DRIVE_FULL_SCOPE)। পুরনো টোকেনে এই
   স্কোপ নিজে থেকে আসে না — একবার আবার Google লিংক করতে হয়
   (app.js-এর checkDrivePermissionNow + bridge.scopeMissing দেখুন)।
   ব্যাকআপ (appDataFolder) আগের মতোই শুধু drive.appdata-তেই চলে।
   TWO-WAY BRIDGE (v2.4.0 — দ্বিমুখী কমান্ড):
   - একই "CM Software" ফোল্ডারে Mumax cmd-<id>.json ফাইল লেখে,
     অ্যাপ সিঙ্ক-চক্রে সেটা পড়ে চালায় (শুধু নিরাপদ কমান্ড — খরচ,
     কাস্টমার, নিরাপদ সেটিংস, state তাজা করা), cmd-<id>.result.json
     ফাইলে ফল লেখে, তারপর কমান্ড ফাইলটি মুছে ফেলে। কমান্ডের
     যাচাই/allow-list/execute লজিক src/bridge-commands.js-এ — MCP-র
     সঙ্গে ভাগ করা, এই ফাইলে শুধু Drive-এর list/download/upload/
     delete। state.json এখন সিঙ্ক-চক্রে নিজে থেকেও তাজা হয়
     (ডিফল্ট ON, Settings-এ বন্ধ করা যায়); screen.png আগের মতোই
     শুধু চাপ দিলে। বিস্তারিত: DRIVE-BRIDGE.md।
   - ব্যাকআপের ভেতরের জিনিস লোকাল `.itcb` ব্যাকআপের মতোই এনভেলপ
     (app.js-এর makeEnvelopeWeb / main.js-এর makeEnvelope — একই ফরম্যাট:
     { app: 'CMS-DB', formatVersion: 1, createdAt, checksum, data }) —
     দ্বিতীয় কোনো ফরম্যাট বানানো হয়নি। appDataFolder-এ একটাই ফাইল
     (`cm-software-backup.json`), প্রতিবার overwrite হয় — restore-এ
     কোন ফাইলটি নিতে হবে তা নিয়ে দ্বিধা থাকে না।
   - OAuth access token স্বল্পমেয়াদি (~১ ঘণ্টা); Firebase SDK সেটা
     refresh করে না। 401 এলে DriveClient 'drive-token-expired' এরর দেয়
     — app.js তখন বাংলায় বলে Google দিয়ে আবার সাইন-ইন করতে (এক ট্যাপ),
     চুপচাপ ব্যর্থ হয় না, বারবার retry-ও করে না।
   - টোকেন কখনো localStorage/ডিস্কে রাখা হয় না — শুধু মেমরিতে
     (sync-firebase.js-এর _googleAccessToken)।

   UPDATER (GitHub Releases — রিপো rifat877665-beep/campaign-management-software-by-digi-bhai):
   - চালু হওয়ার ~৩০ সেকেন্ড পর একবার নিজে থেকে চেক করে (v2.5.7 —
     নীরব; নতুন সংস্করণ থাকলেই শুধু জানায়), আর Settings → Check for
     update চাপলেও চেক করে। ডাউনলোড/ইনস্টল কখনো নিজে থেকে হয় না —
     ব্যবহারকারী চাপ দিলেই হয়। শুধু `vX.Y.Z` রিলিজ ট্যাগ গোনা হয় — draft /
     prerelease কখনো নয়; সংস্করণ সংখ্যায় তুলনা করা হয় (স্ট্রিং নয়),
     তাই 2.10.0 > 2.2.0 ঠিকমতো ধরা পড়ে। কখনো downgrade নয়।
   - প্রতিটি চেকে cache-buster (`?_=<ms>`) থাকে — পুরনো ক্যাশ করা
     ট্যাগ যাতে আর না আসে (v2.5.7, item 24)। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DriveUpdater = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const APP_VERSION = '2.8.1';
  /* v2.3.3 (B): Android versionCode — build.gradle-এর versionCode-এর
     সঙ্গে মিলিয়ে রাখতে হবে (এখন 43, v2.8.1)। বুটে এই কোডের সঙ্গে
     localStorage-এর `cmsdb_last_version_code` মার্কার মেলানো হয় —
     না মিললে ফোনে একবার আবার লগইন করতে হয় (sync-firebase.js-এর
     shouldForceRelogin দেখুন)। শুধু ফোনের (Capacitor) পথে ব্যবহৃত হয়;
     PC (Electron) এই কোড দেখে না। */
  const APP_VERSION_CODE = 43;
  /* v2.8.1 fix build (sync regression + UI). BUILD_MARKER distinguishes this
     build in UI, state.json and inside-file verification. */
  const BUILD_MARKER = 'fix';
  const GITHUB_REPO = 'rifat877665-beep/campaign-management-software-by-digi-bhai';
  const RELEASES_API_URL = 'https://api.github.com/repos/' + GITHUB_REPO + '/releases/latest';
  const RELEASES_PAGE_URL = 'https://github.com/' + GITHUB_REPO + '/releases/latest';
  const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  const DRIVE_FILE_NAME = 'cm-software-backup.json';
  /* v2.3.0 Phase 3b (D1) — Drive bridge "Mumax-কে দেখাও":
     - শুধু চাপ দিলে (on tap) — কখনো স্বয়ংক্রিয় নয়, কখনো ব্যাকগ্রাউন্ডে নয়।
     - ব্যবহারকারীর নিজের Drive-এ দৃশ্যমান "CM Software" ফোল্ডারে দুটো ফাইল:
       screen.png (বর্তমান উইন্ডোর স্ক্রিনশট) + state.json (অবস্থার সারাংশ)।
     - এজন্য Google সাইন-ইনে `drive.file` স্কোপও চাওয়া হয় (sync-firebase.js)
       — appDataFolder-এর লুকানো ব্যাকআপের সঙ্গে এর কোনো সম্পর্ক নেই; এই
       ফাইলগুলো সাধারণ দৃশ্যমান Drive ফাইল, যাতে ব্যবহারকারী নিজে আর
       Mumax-এর Drive কানেক্টর সেগুলো পড়তে পারে।
     - state.json-এ কখনো গোপন কিছু যায় না: সেটিংস শুধু whitelist-এর
       নিরাপদ key, তার ওপরে sanitizeBridgeValue (MCP-র sanitizeOutput-এর
       মতো) আর assertNoSecrets — দুই স্তর। */
  const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
  /* v2.4.4 — পুরো Drive স্কোপ: bridge-কে Mumax-এর (অন্য অ্যাপের)
     লেখা cmd ফাইল পড়তে + ফল লিখতে + cmd মুছতে হয় — drive.file /
     drive.readonly দিয়ে হয় না (drive.file শুধু অ্যাপের নিজের
     বানানো/খোলা ফাইল দেখে)। sync-firebase.js + নেটিভ GoogleAuth-এও
     একই স্কোপ চাওয়া হয়; DRIVE_SCOPES_NEEDED-এও আছে। */
  const DRIVE_FULL_SCOPE = 'https://www.googleapis.com/auth/drive';
  const BRIDGE_FOLDER_NAME = 'CM Software';
  const BRIDGE_SCREEN_NAME = 'screen.png';
  const BRIDGE_STATE_NAME = 'state.json';
  /* v2.4.0 — দ্বিমুখী bridge: কমান্ড ফাইল (Mumax লেখে, অ্যাপ পড়ে)।
     একই দৃশ্যমান "CM Software" ফোল্ডার, একই টোকেন — নতুন auth নয়।
     - কমান্ড: cmd-<id>.json (body: { id, kind, args, requestedAt, requestedBy })
     - ফল: cmd-<id>.result.json (body: { id, ok, result|error, executedAt })
     - চালানোর পর কমান্ড ফাইলটি মুছে ফেলা হয় (deleteFile) — ফল
       ফাইলটাই রেকর্ড হিসেবে থাকে। ফাইলের নামের id আর body-র id
       না মিললে কমান্ড চলবে না (app.js যাচাই করে)।
     - .result.json ফাইল কখনো কমান্ড নয় — listCommandFiles সেগুলো
       বাদ দেয়। বিস্তারিত: DRIVE-BRIDGE.md (রিপোর মূল ফোল্ডার)। */
  const BRIDGE_COMMAND_PREFIX = 'cmd-';
  const BRIDGE_COMMAND_SUFFIX = '.json';
  const BRIDGE_RESULT_SUFFIX = '.result.json';
  const BRIDGE_FOLDER_MIME = 'application/vnd.google-apps.folder';
  const DRIVE_API_BASE = 'https://www.googleapis.com';
  const DRIVE_UPLOAD_URL = DRIVE_API_BASE + '/upload/drive/v3/files?uploadType=multipart';
  const DRIVE_FILES_URL = DRIVE_API_BASE + '/drive/v3/files';
  const DRIVE_AUTO_BACKUP_THROTTLE_MS = 60 * 60 * 1000; // সফল সিঙ্কের পর ১ ঘণ্টায় সর্বোচ্চ ১ বার
  /* v2.4.1 (F4) — Drive কলে টাইমআউট: ধীর লাইনে (২–৭ KB/s) বড়
     স্ক্রিনশট আপলোড মিনিটের পর মিনিট ঝুলে "uploading…" দেখাত, কখনো
     এরর আসত না (RC5)। এখন প্রতিটি Drive কলে AbortController-সহ
     টাইমআউট আছে — মেটাডাটা/তালিকা ৬০ সেকেন্ড, মিডিয়া আপলোড
     ১৮০ সেকেন্ড — আর নেটওয়ার্ক ব্যর্থতায় একবার retry। টাইমআউটে
     আলাদা 'drive-timeout' এরর আসে (জেনেরিক drive-error নয়)।
     POST মেটাডাটা-তৈরিতে (ফোল্ডার/ফাইল বানানো) retry নেই — সেটা
     idempotent নয়, হারিয়ে যাওয়া উত্তরে retry করলে ডুপ্লিকেট
     ফোল্ডার/ফাইল হতে পারে। */
  const DRIVE_TIMEOUT_META_MS = 60 * 1000;
  const DRIVE_TIMEOUT_MEDIA_MS = 180 * 1000;

  function isTimeoutError(err) {
    if (!err) return false;
    if (err.code === 'drive-timeout') return true;
    if (err.name === 'TimeoutError') return true;
    return /timed out/i.test(String(err.message || ''));
  }

  function driveTimeoutError(ms) {
    const e = new Error('drive-timeout: Drive request timed out after ' + Number(ms) + 'ms');
    e.code = 'drive-timeout';
    e.timeoutMs = Number(ms);
    return e;
  }

  // টাইমআউটসহ fetch + নেটওয়ার্ক ব্যর্থতায় একবার retry (HTTP এররে
  // নয় — 401/403/500-এ retry করে লাভ নেই)। মক fetch signal না
  // মানলে AbortController-এর abort-এ promise ঝুলে থাকতে পারে — আসল
  // fetch (ব্রাউজার/Electron/Node) signal মানেই, তাই প্রোডাকশনে
  // টাইমআউটে সবসময় reject হয়।
  async function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
    const timeout = Number(timeoutMs) || DRIVE_TIMEOUT_META_MS;
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      let timer = null;
      try {
        if (ctrl) timer = setTimeout(() => { try { ctrl.abort(); } catch (e) { /* ignore */ } }, timeout);
        const res = await fetchImpl(url, { ...(init || {}), ...(ctrl ? { signal: ctrl.signal } : {}) });
        if (timer) clearTimeout(timer);
        return res;
      } catch (e) {
        if (timer) clearTimeout(timer);
        if (e && (e.name === 'AbortError' || (ctrl && ctrl.signal && ctrl.signal.aborted))) lastErr = driveTimeoutError(timeout);
        else lastErr = e;
        // POST মেটাডাটা-তৈরি ছাড়া বাকি সব কলে একবার retry।
        const method = String((init && init.method) || 'GET').toUpperCase();
        const isMetaCreate = method === 'POST' && String(url).indexOf('/drive/v3/files') >= 0 && String(url).indexOf('/upload/') < 0;
        if (attempt === 0 && !isMetaCreate) continue;
        throw lastErr;
      }
    }
    throw lastErr;
  }

  /* ---------- সংস্করণ তুলনা (সংখ্যায় — স্ট্রিং-তুলনা নয়) ---------- */

  // 'v2.10.0' / '2.2' / '2.2.0' → [2,10,0] / [2,2,0]; বাজে লেখা → null।
  function parseVersion(v) {
    const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(String(v || '').trim());
    if (!m) return null;
    return [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)];
  }

  // -1: a < b; 0: সমান; 1: a > b; কোনো একটা বাজে হলে null।
  function compareVersions(a, b) {
    const pa = parseVersion(a), pb = parseVersion(b);
    if (!pa || !pb) return null;
    for (let i = 0; i < 3; i++) {
      if (pa[i] < pb[i]) return -1;
      if (pa[i] > pb[i]) return 1;
    }
    return 0;
  }

  function isNewerVersion(latest, current) {
    const c = compareVersions(latest, current);
    return c === 1;
  }

  /* ---------- GitHub রিলিজ পার্স করা ---------- */

  // শুধু vX.Y.Z ট্যাগের, draft/prerelease নয় এমন রিলিজই গোনা হয়।
  function isReleaseTag(tag) {
    return /^v\d+\.\d+\.\d+$/.test(String(tag || ''));
  }

  // GitHub latest-release JSON → { ok, available, latest, tagName, notes, assets }
  // draft/prerelease/বাজে ট্যাগ হলে { ok:false, error:'not-a-release' }।
  function parseRelease(json, currentVersion) {
    if (!json || typeof json !== 'object') return { ok: false, error: 'bad-response' };
    if (json.draft || json.prerelease) return { ok: false, error: 'not-a-release' };
    if (!isReleaseTag(json.tag_name)) return { ok: false, error: 'not-a-release' };
    const latest = String(json.tag_name).slice(1); // 'v2.3.0' → '2.3.0'
    if (compareVersions(latest, currentVersion) === null) return { ok: false, error: 'bad-response' };
    const assets = Array.isArray(json.assets) ? json.assets.map(a => ({
      name: String(a.name || ''),
      url: String(a.browser_download_url || a.url || ''),
      size: Number(a.size || 0)
    })).filter(a => a.name && a.url) : [];
    return {
      ok: true,
      available: isNewerVersion(latest, currentVersion),
      latest, tagName: String(json.tag_name),
      notes: String(json.body || json.name || '').slice(0, 500),
      assets
    };
  }

  // প্ল্যাটফর্ম অনুযায়ী ডাউনলোডের ফাইল: Electron → Setup-*.exe; Capacitor/Android → *.apk।
  // v2.5.0: Setup-কে আগে খোঁজা হয় — GitHub API asset-এর তালিকায়
  // Portable-কে আগে দিলেও (v2.4.6/v2.5.0 রিলিজে তাই-ই হয়) PC
  // আপডেটার ভুল করে Portable নিত। v2.5.1 থেকে Portable আর রিলিজেই
  // নেই; Setup না থাকলে যেকোনো .exe-ই ফলব্যাক।
  function pickUpdateAsset(release, platform) {
    if (!release || !Array.isArray(release.assets)) return null;
    if (platform === 'capacitor' || platform === 'android') {
      return release.assets.find(a => /\.apk$/i.test(a.name)) || null;
    }
    return release.assets.find(a => /setup.*\.exe$/i.test(a.name))
      || release.assets.find(a => /\.exe$/i.test(a.name)) || null;
  }

  /* ---------- আপডেট চেক (fetch ইনজেকশন — টেস্টে মক সার্ভার) ---------- */

  // GitHub API-র এরর বডি থেকে আসল বার্তা তোলা — { message: "API rate
  // limit exceeded …", documentation_url: … }। বডি না পড়লে 403-এর
  // কারণ কখনো জানা যায় না (v2.4.3-এর ভুল: শুধু 'http-403' ফিরত)।
  // ফেরায় { message } — JSON-নয়/খালি বডিতে { message: '' }।
  function parseGitHubApiError(text) {
    let parsed = null;
    try { parsed = JSON.parse(String(text || '')); } catch (e) { parsed = null; }
    const msg = (parsed && typeof parsed.message === 'string') ? parsed.message : '';
    return { message: msg };
  }

  // GitHub API-র HTTP এররকে শ্রেণিতে ভাগ করা — rate-limit (403 +
  // 'rate limit' বার্তা) বনাম repo পাওয়া যায়নি (404) বনাম অন্য HTTP।
  // রিপো 6 Dec 2026 থেকে পাবলিক, তাই 404/403 কখনো "প্রাইভেট হতে
  // পারে" নয় — সেই বিভ্রান্তিকর হিন্ট v2.4.4-এ তুলে দেওয়া হয়েছে।
  function classifyGitHubApiError(status, text) {
    const st = Number(status) || 0;
    const msg = parseGitHubApiError(text).message;
    if (st === 403 && /rate limit/i.test(msg)) return { error: 'rate-limit', message: msg };
    if (st === 404) return { error: 'not-found', message: msg };
    return { error: 'http-' + st, message: msg };
  }

  // রিলিজ পাতা (https://github.com/<repo>/releases/latest) থেকে
  // ট্যাগ তোলা — API rate-limit হলে fallback পথ। পাতাটি /releases/
  // tag/vX.Y.Z-এ redirect করে (res.url-এ ট্যাগ থাকে), না হলে HTML-এ
  // প্রথম '/releases/tag/vX.Y.Z' লিংকটি দেখা হয়। ট্যাগ না পেলে null।
  function parseReleasesPageTag(html, finalUrl) {
    const u = String(finalUrl || '');
    let m = /\/releases\/tag\/(v\d+\.\d+\.\d+)(?:[/?#]|$)/.exec(u);
    if (m) return m[1];
    m = /\/releases\/tag\/(v\d+\.\d+\.\d+)/.exec(String(html || ''));
    if (m) return m[1];
    m = /["']v(\d+\.\d+\.\d+)["']/.exec(String(html || ''));
    return m ? ('v' + m[1]) : null;
  }

  // v2.5.5 — রিলিজ ট্যাগের পাতা: ফোনে ডাউনলোডের জন্য ব্রাউজারে এই
  // পাতাটাই খোলা হয় (সরাসরি APK লিংকে নয় — binary URL-এ WebView
  // নিজে নেভিগেট করে ব্রাউজার ইনটেন্ট নাও ফায়ার করতে পারে, কিন্তু
  // HTML পাতায় নেভিগেট করলে Capacitor-এর shouldOverrideUrlLoading
  // ব্রাউজার খোলে — github.com allowNavigation-এ নেই)।
  function releasesTagUrl(tagName) {
    const tag = String(tagName || '').trim();
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) return RELEASES_PAGE_URL;
    return 'https://github.com/' + GITHUB_REPO + '/releases/tag/' + tag;
  }

  // রিলিজ পাতা দিয়ে fallback চেক: API ব্যর্থ হলে (rate-limit /
  // 404 / নেটওয়ার্ক) পাতাটি থেকে সর্বশেষ ট্যাগ পড়া হয়। সফল হলে
  // parseRelease-এর মতো ফল, assets: [] (পাতা থেকে asset লিংক
  // নির্ভরযোগ্যভাবে তোলা যায় না) + viaFallback: true + releasesPageUrl
  // (v2.5.5 — fallback-এও ডাউনলোডের পথ থাকে: রিলিজ পাতাটা ব্রাউজারে
  // খুলে APK-তে ট্যাপ করা যায়; "আপডেট আছে" বলে বোতাম না দেওয়ার
  // দশা আর নেই)।
  // ব্যর্থ হলে null — কলার তখন আসল API এররটাই ফেরায়।
  async function checkForUpdateViaReleasesPage(fetchImpl, current, pageUrl) {
    let res;
    try {
      res = await fetchImpl(pageUrl || RELEASES_PAGE_URL, { headers: { Accept: 'text/html' } });
    } catch (e) {
      return null;
    }
    if (!res || !res.ok) return null;
    let html = '';
    try { html = await res.text(); } catch (e) { return null; }
    const finalUrl = (res && typeof res.url === 'string') ? res.url : '';
    const tag = parseReleasesPageTag(html, finalUrl);
    if (!tag) return null;
    const parsed = parseRelease({ tag_name: tag, draft: false, prerelease: false, body: '', assets: [] }, current);
    if (!parsed.ok) return null;
    parsed.viaFallback = true;
    parsed.releasesPageUrl = releasesTagUrl(tag);
    return parsed;
  }

  // ফেরায় { ok:true, available, latest, tagName, notes, assets } অথবা
  // { ok:false, error:'network'|'not-a-release'|'bad-response'|
  // 'rate-limit'|'not-found'|'http-XXX', message? }।
  // v2.4.4: HTTP এররে বডি পড়ে GitHub-এর আসল বার্তা রাখা হয়
  // (rate-limit বনাম not-found আলাদা করা যায়), আর API ব্যর্থ হলে
  // রিলিজ পাতা দিয়ে fallback চেষ্টা হয় — শুধু 'http-403' বলে
  // থেমে যাওয়া হয় না। কখনো throw করে না — app.js সবসময় একটা
  // দেখানোর মতো ফল পায়।
  // v2.5.7 (item 24) — ক্যাশ-বাস্টার: GitHub API/রিলিজ পাতার উত্তরে
  // পুরনো ক্যাশ করা ট্যাগ (যেমন v2.5.5-এর চেকে v2.5.6 না দেখা) যাতে
  // আর না আসে — প্রতিটি চেকে আলাদা `_=<ms>` কোয়েরি থাকে। টেস্টে
  // opts.noCacheBuster দিয়ে বন্ধ করা যায়।
  function cacheBustedUrl(url, noBust) {
    if (noBust) return url;
    const u = String(url || '');
    return u + (u.indexOf('?') >= 0 ? '&' : '?') + '_=' + Date.now();
  }

  async function checkForUpdate(opts) {
    const o = opts || {};
    const fetchImpl = o.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    const current = o.currentVersion || APP_VERSION;
    const url = cacheBustedUrl(o.apiUrl || RELEASES_API_URL, o.noCacheBuster);
    if (!fetchImpl) return { ok: false, error: 'network' };
    let res;
    try {
      res = await fetchImpl(url, { headers: { Accept: 'application/vnd.github+json' } });
    } catch (e) {
      const fb = await checkForUpdateViaReleasesPage(fetchImpl, current, cacheBustedUrl(o.releasesPageUrl, o.noCacheBuster));
      if (fb) return fb;
      return { ok: false, error: 'network' };
    }
    if (!res || !res.ok) {
      const status = res ? res.status : 0;
      let bodyText = '';
      try {
        if (res && typeof res.text === 'function') bodyText = await res.text();
        else if (res && typeof res.json === 'function') bodyText = JSON.stringify(await res.json());
      } catch (e) { bodyText = ''; }
      const classified = classifyGitHubApiError(status, bodyText);
      const fb = await checkForUpdateViaReleasesPage(fetchImpl, current, cacheBustedUrl(o.releasesPageUrl, o.noCacheBuster));
      if (fb) return fb;
      return { ok: false, error: classified.error, message: classified.message || '' };
    }
    let json;
    try { json = await res.json(); } catch (e) { return { ok: false, error: 'bad-response' }; }
    return parseRelease(json, current);
  }

  /* ---------- Drive: শুদ্ধ সহায়ক ---------- */

  // appDataFolder-এ আমাদের একটাই ফাইল খোঁজার query।
  function driveListUrl(apiBase) {
    const base = (apiBase || DRIVE_API_BASE).replace(/\/+$/, '');
    const q = "name = '" + DRIVE_FILE_NAME + "' and 'appDataFolder' in parents and trashed = false";
    return base + '/drive/v3/files?q=' + encodeURIComponent(q) +
      '&spaces=appDataFolder&fields=files(id,name,modifiedTime,size)&pageSize=10';
  }

  function driveDownloadUrl(apiBase, fileId) {
    const base = (apiBase || DRIVE_API_BASE).replace(/\/+$/, '');
    return base + '/drive/v3/files/' + encodeURIComponent(String(fileId)) + '?alt=media';
  }

  /* ---------- Drive bridge (D1): দৃশ্যমান ফোল্ডার + ফাইল ---------- */

  // সাধারণ Drive-এর তালিকা — appDataFolder নয়, spaces=appDataFolder নয়।
  function driveVisibleListUrl(apiBase, query, pageSize) {
    const base = (apiBase || DRIVE_API_BASE).replace(/\/+$/, '');
    return base + '/drive/v3/files?q=' + encodeURIComponent(query) +
      '&fields=files(id,name,mimeType,modifiedTime,size)&pageSize=' + (pageSize || 10);
  }

  // "CM Software" নামের ফোল্ডার খোঁজার query (দৃশ্যমান Drive)।
  function bridgeFolderQuery(name) {
    return "name = '" + String(name || BRIDGE_FOLDER_NAME).replace(/'/g, "\\'") + "' and mimeType = '" + BRIDGE_FOLDER_MIME + "' and trashed = false";
  }

  // v2.4.0 — কমান্ড ফাইল খোঁজার query: নামে 'cmd-' আছে এমন ফাইল,
  // ব্রিজ ফোল্ডারের ভেতরে। Drive-এর q-তে startsWith নেই, তাই
  // 'contains' দিয়ে আনা হয় — .result.json বাদ দেওয়া আর সঠিক
  // নাম যাচাই ক্লায়েন্ট-পাশে (listCommandFiles) হয়।
  function bridgeCommandListQuery(folderId) {
    return "name contains '" + BRIDGE_COMMAND_PREFIX + "' and '" + String(folderId) + "' in parents and trashed = false";
  }

  // ফোল্ডারের ভেতরে নাম দিয়ে ফাইল খোঁজার query।
  function bridgeFileQuery(folderId, name) {
    return "name = '" + String(name).replace(/'/g, "\\'") + "' and '" + String(folderId) + "' in parents and trashed = false";
  }

  // multipart/related বডি (নতুন ফাইল / overwrite — দুটোতেই একই বডি)।
  function buildDriveUploadBody(envelopeText) {
    const boundary = 'cmsdb-drive-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const meta = JSON.stringify({ name: DRIVE_FILE_NAME, mimeType: 'application/json' });
    const body =
      '--' + boundary + '\r\n' +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n' +
      '--' + boundary + '\r\n' +
      'Content-Type: application/json\r\n\r\n' + envelopeText + '\r\n' +
      '--' + boundary + '--';
    return { body, contentType: 'multipart/related; boundary=' + boundary };
  }

  // নতুন আপলোডের মেটাডাটায় appDataFolder parent থাকতে হবে — নইলে
  // ফাইলটি ব্যবহারকারীর সাধারণ Drive-এ যাবে (এটাই ভুল হতো)।
  function driveCreateMetadata() {
    return { name: DRIVE_FILE_NAME, mimeType: 'application/json', parents: ['appDataFolder'] };
  }

  function isTokenExpiredError(err) {
    if (!err) return false;
    if (err.code === 'drive-token-expired') return true;
    return Number(err.status) === 401;
  }

  // অটো-ব্যাকআপের শর্ত: Google লিংকড (টোকেন আছে) + টগল অন + শেষ
  // ব্যাকআপ থেকে ১ ঘণ্টা পেরিয়েছে। কোনোটা না মিললে চুপচাপ নয়।
  function shouldAutoBackup(opts) {
    const o = opts || {};
    if (!o.hasToken) return false;
    if (o.autoEnabled === false) return false; // undefined = ডিফল্ট ON (লিংকড হলে)
    const last = o.lastBackupMs == null ? null : Number(o.lastBackupMs);
    if (last == null || !Number.isFinite(last)) return true;
    return (Number(o.nowMs || Date.now()) - last) >= DRIVE_AUTO_BACKUP_THROTTLE_MS;
  }

  /* ---------- Drive bridge (D1): state.json — গোপন কিছু কখনো নয় ---------- */

  // গোপন-মতো key-র তালিকা (আগের MCP-র sanitizeOutput-এর একই নিয়ম —
  // v2.4.4-এ MCP তুলে দেওয়া হয়েছে, তালিকাটা এখানেই থাকে)। কোনো key
  // মিললে পুরো key-টাই বাদ যায়।
  const SECRET_KEY_RE = /apiKey|api_key|authToken|idToken|refreshToken|accessToken|password|passwd|secret|privateKey|firebase|firestore|metaSecret/i;

  // গোপন-মতো key থাকা যেকোনো অবজেক্ট/অ্যারে থেকে সেগুলো ছেঁটে ফেলা —
  // মূল অবজেক্ট বদলানো হয় না, নতুন কপি ফেরে।
  function sanitizeBridgeValue(value) {
    if (Array.isArray(value)) return value.map(sanitizeBridgeValue);
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        if (SECRET_KEY_RE.test(k)) continue;
        out[k] = sanitizeBridgeValue(v);
      }
      return out;
    }
    return value;
  }

  // সিরিয়াল করা JSON-এ গোপন-মতো key থাকলে throw — state.json লেখার
  // আগে শেষ দরজা (MCP-র assertNoSecrets-এর মতো)।
  function assertNoSecrets(value) {
    const s = JSON.stringify(value);
    const m = /"[^"]*(apiKey|api_key|authToken|idToken|refreshToken|accessToken|password|passwd|secret|privateKey|firebase|firestore)[^"]*"\s*:/i.exec(s);
    if (m) throw new Error('refusing to build bridge state containing a secret-like field: ' + m[0].slice(0, 60));
  }

  // state.json-এ যাওয়া সেটিংসের whitelist — নিরাপদ key ছাড়া আর কিছু
  // কখনো ঢুকতে পারে না (টোকেন/পাসওয়ার্ড/কনফিগ তো দূরের কথা,
  // driveLastBackupAt-এর মতো অপ্রয়োজনীয় key-ও নয়)।
  const BRIDGE_SETTINGS_KEYS = ['baseRate', 'marginPct', 'lowFundUsd', 'lowBalanceUsd', 'ownerName', 'theme', 'driveAutoBackup', 'mcpEnabled', 'reportTime', 'dailyReportEnabled', 'lowBalanceAlertsEnabled', 'spendMatchMode', 'modelVersion'];

  // ব্রিজের state.json অবজেক্ট বানানো (pure): শুধু সারাংশ — কোনো
  // ফোন নম্বর নয়, কোনো নোট নয়, কোনো গোপন কিছু নয়। শেষে
  // assertNoSecrets + sanitizeBridgeValue — দুই স্তরের পরীক্ষা।
  function buildBridgeState(input) {
    const i = input || {};
    const srcSettings = (i.settings && typeof i.settings === 'object') ? i.settings : {};
    const settings = {};
    for (const k of BRIDGE_SETTINGS_KEYS) {
      const v = srcSettings[k];
      if (v === undefined) continue;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') settings[k] = v;
    }
    const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
    const f = (i.fund && typeof i.fund === 'object') ? i.fund : {};
    const fund = {
      loaded: num(f.loaded), cost: num(f.cost), used: num(f.used),
      credit: num(f.credit),
      remaining: num(f.remaining), avgRate: num(f.avgRate), low: !!f.low
    };
    const customers = Array.isArray(i.customers) ? i.customers.map(c => ({
      code: String((c && c.code) || ''),
      name: String((c && c.name) || ''),
      page: String((c && c.page) || ''),
      remaining: num(c && c.remaining),
      status: String((c && c.status) || ''),
      dueBdt: num(c && c.dueBdt)
    })) : [];
    const sy = (i.sync && typeof i.sync === 'object') ? i.sync : {};
    const sync = {
      state: String(sy.state || ''),
      pending: num(sy.pending),
      lastSyncAt: sy.lastSyncAt ? String(sy.lastSyncAt) : null,
      online: !!sy.online,
      /* v2.8.1: real sync error reason + review count in state.json
         (plain diagnostic text only — never a secret). */
      error: sy.error ? String(sy.error).slice(0, 500) : null,
      errorAt: sy.errorAt ? String(sy.errorAt) : null,
      appendOnlyConflicts: num(sy.appendOnlyConflicts)
    };
    const audit = Array.isArray(i.audit) ? i.audit.slice(0, 20).map(e => ({
      ts: String((e && e.ts) || ''),
      device: String((e && e.device) || '').slice(0, 64),
      action: String((e && e.action) || '').slice(0, 64),
      summary: String((e && e.summary) || '').slice(0, 500)
    })) : [];
    /* v2.5.5 — additional profit (DERIVED from Completed orders, not a
       ledger): total + count + recent entries. The fund is never
       touched by settlement. app.js passes C.profitSummary(db) here. */
    const pr = (i.profit && typeof i.profit === 'object') ? i.profit : {};
    const profit = {
      total: num(pr.total), count: num(pr.count),
      entries: Array.isArray(pr.entries) ? pr.entries.slice(0, 20).map(e => ({
        customer: String((e && e.customer) || ''),
        date: String((e && e.date) || ''),
        amount: num(e && e.amount)
      })) : []
    };
    /* Phase 2 (spec §2.11): whitelisted campaign summary + unmatched
       pending count ONLY. Input may be summary rows or raw campaign
       records — either way only the fields below survive; phone,
       notes, proofs, tokens, deposit lots and the new auditEvents
       collection are never copied. The existing last-20 LOCAL audit
       summaries above are retained for bridge compatibility
       (design-decisions #11) — they are not auditEvents. */
    const str = (v, max) => String(v == null ? '' : v).slice(0, max || 200);
    const campaigns = Array.isArray(i.campaigns) ? i.campaigns.slice(0, 500).map(tx => {
      const t = (tx && typeof tx === 'object') ? tx : {};
      const n = Math.floor(num(t.campaignNumber));
      return {
        campaignId: str(t.campaignId || t.id, 100),
        campaignNumber: str(t.campaignNumberDisplay || (typeof t.campaignNumber === 'string' && /^CAMP-(\d+|pending)$/.test(t.campaignNumber) ? t.campaignNumber : (n > 0 ? 'CAMP-' + String(n).padStart(4, '0') : 'CAMP-pending')), 20),
        campaignName: str(t.campaignName),
        customerCode: str(t.customerCode || t.code, 20),
        customerName: str(t.customerName || t.name),
        page: str(t.page),
        country: str(t.country, 100),
        lifecycleStatus: str(t.lifecycleStatus, 20),
        settlementStatus: str(t.settlementStatus || t.status, 20),
        remainingUsd: num(t.remainingUsd != null ? t.remainingUsd : t.remaining),
        metaCampaignId: str(t.metaCampaignId, 100),
        metaAdAccountId: str(t.metaAdAccountId, 100),
        metaBindingStatus: str(t.metaBindingStatus || 'unbound', 20)
      };
    }) : [];
    let unmatchedPending = 0;
    if (typeof i.unmatchedPending === 'number' && isFinite(i.unmatchedPending)) unmatchedPending = Math.max(0, Math.floor(i.unmatchedPending));
    else if (Array.isArray(i.unmatchedExpenses)) unmatchedPending = i.unmatchedExpenses.filter(x => x && x.status === 'pending').length;
    const out = {
      app: 'CM Software',
      feature: 'show-mumax',
      version: String(i.version || ''),
      view: String(i.view || ''),
      generatedAt: String(i.generatedAt || new Date().toISOString()),
      settings, fund, customers, campaigns, unmatchedPending, sync, audit, profit
    };
    assertNoSecrets(out);
    return sanitizeBridgeValue(out);
  }

  /* ---------- Drive ক্লায়েন্ট (fetch ইনজেকশন) ---------- */

  /* v2.4.2 (F1) — Drive এররের আসল রূপ, আর কখনো শুধু 'drive-error' নয়:
     e.message সবসময় চুক্তির স্ট্রিং —
     'Drive API <status>: <google code>: <google message>' (যেমন
     'Drive API 403: insufficientPermissions: Insufficient Permission:
     Request had insufficient authentication scopes.')। e.code
     যন্ত্রের জন্য স্থির থাকে: 401-এ 'drive-token-expired', অন্য HTTP
     এররে Google-এর reason (যেমন 'insufficientPermissions' /
     'accessNotConfigured'), HTTP ছাড়া ব্যর্থতায় 'no-id'। HTTP status
     + Google-এর reason/message/domain — সবই এররে লাগানো থাকে
     (e.status / e.googleCode / e.googleMessage / e.googleDomain),
     যাতে টোস্ট, Settings-এর স্ট্যাটাস লাইন আর অডিট লগ — তিন জায়গাতেই
     একই আসল বার্তা দেখানো যায়। Google reason না দিলে (খালি/HTML
     বডি) code 'drive-error'-ই থাকে — কিন্তু তখনো status-সহ চুক্তির
     স্ট্রিংয়ে আসে, শুধু 'drive-error' হিসেবে নয়। */
  function driveError(status, fallbackCode, detail) {
    const d = (detail && typeof detail === 'object') ? detail : {};
    const st = Number(status) || 0;
    const googleCode = d.googleCode || (st === 401 ? 'authError' : null);
    const googleMessage = d.googleMessage || null;
    const googleDomain = d.googleDomain || null;
    const code = st === 401 ? 'drive-token-expired' : (googleCode || fallbackCode || 'drive-error');
    const msgPart = String(googleMessage || d.message || '');
    let message;
    if (st > 0) message = 'Drive API ' + st + ': ' + code + (msgPart ? ': ' + msgPart : '');
    else if (code) message = 'Drive API: ' + code + (msgPart ? ': ' + msgPart : '');
    else message = fallbackCode || 'drive-error';
    const e = new Error(message);
    e.status = st;
    e.code = code;
    if (googleCode) e.googleCode = googleCode;
    if (googleMessage) e.googleMessage = googleMessage;
    if (googleDomain) e.googleDomain = googleDomain;
    return e;
  }

  // যেকোনো Drive এররকে চুক্তির স্ট্রিংয়ে বদলানো — app.js-এর সব
  // Drive catch-এ এটাই ব্যবহার করা হয় (driveErrorText)। HTTP এরর
  // হলে status + google code + message; নেটওয়ার্ক/timeout এররে
  // আসল বার্তাটাই ফেরে ('Failed to fetch' / 'drive-timeout')।
  // HTTP-ছাড়া এররে code থাকলে (যেমন re-auth এরর
  // 'auth/popup-closed-by-user') সেটাও '[code] message' আকারে
  // দেখানো হয় — v2.4.1-এর মতোই, শুধু বার্তাটা আর হারায় না।
  function driveErrorText(e) {
    if (!e) return '';
    const msg = String((e && e.message) || '');
    if (msg.indexOf('Drive API ') === 0) return msg;
    const st = (e && typeof e.status === 'number') ? e.status : null;
    const code = (e && (e.googleCode || e.code)) || '';
    const gmsg = String((e && e.googleMessage) || '');
    if (st !== null && st > 0) {
      return 'Drive API ' + st + ': ' + (code || 'error') +
        (gmsg ? ': ' + gmsg : (msg && msg !== code ? ': ' + msg : ''));
    }
    if (st === 0 && code) {
      return 'Drive API: ' + code + (gmsg ? ': ' + gmsg : (msg && msg !== code ? ': ' + msg : ''));
    }
    if (code && msg && msg.indexOf(code) !== 0) return '[' + code + '] ' + msg;
    return msg || code || String(e);
  }

  // Google-এর Drive এরর বডি থেকে reason/message/domain তোলা —
  // খালি/JSON-নয়/HTML বডিতেও কখনো throw করে না (lenient parse)।
  // Google-এর ডকুমেন্ট করা আকার: { error: { code, message,
  // errors: [{ domain, reason, message }] } }।
  function parseDriveErrorBody(text) {
    let parsed = null;
    try { parsed = JSON.parse(String(text || '')); } catch (e) { parsed = null; }
    const errObj = (parsed && parsed.error && typeof parsed.error === 'object') ? parsed.error : null;
    const first = (errObj && Array.isArray(errObj.errors) && errObj.errors[0] &&
      typeof errObj.errors[0] === 'object') ? errObj.errors[0] : null;
    const reason = (first && first.reason) || null;
    const domain = (first && first.domain) || null;
    const message = (first && first.message) || (errObj && errObj.message) || '';
    const code = (errObj && typeof errObj.code === 'string') ? errObj.code : null;
    return { googleCode: reason || code || null, googleMessage: String(message || ''), googleDomain: domain };
  }

  // এরর উত্তরের বডি একবার পড়ে detail বানানো — authed() আর
  // checkTokenScopes() — দুই জায়গাতেই একই পথ। .text() না থাকা
  // (পুরনো মক) fetch-এও কখনো throw করে না।
  async function readDriveErrorDetail(res) {
    let text = '';
    try {
      if (res && typeof res.text === 'function') text = await res.text();
    } catch (e) { text = ''; }
    return parseDriveErrorBody(text);
  }

  // v2.4.2 (F6) — টোকেনের স্কোপ যাচাই (tokeninfo): Google-এর
  // tokeninfo এন্ডপয়েন্টে টোকেন পাঠিয়ে granted scope দেখায় —
  // insufficientPermissions নাকি accessNotConfigured, এই দুই
  // সন্দেহের ফারাক এখানেই ধরা পড়ে। টোকেন আর কোথাও পাঠানো হয় না,
  // কখনো লগে লেখা হয় না। ফেরায় { ok, scopes, expiresIn, ... }।
  const TOKENINFO_URL = 'https://www.googleapis.com/oauth2/v1/tokeninfo';
  /* v2.4.4 — bridge-এর জন্য পুরো Drive স্কোপও দরকার (DRIVE_FULL_SCOPE)।
     checkDrivePermissionNow()-এ এই তালিকাই 'need' হিসেবে ব্যবহৃত হয়। */
  const DRIVE_SCOPES_NEEDED = [DRIVE_SCOPE, DRIVE_FILE_SCOPE, DRIVE_FULL_SCOPE];

  function createDriveClient(opts) {
    const o = opts || {};
    const fetchImpl = o.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    const getToken = o.getToken || (() => null);
    const apiBase = o.apiBase || DRIVE_API_BASE;
    // টেস্ট-ওভাররাইড (শুধু টেস্ট): প্রোডাকশনে ডিফল্ট 60s/180s-ই চলে।
    const timeoutMeta = Number(o.timeoutMetaMs) || DRIVE_TIMEOUT_META_MS;
    const timeoutMedia = Number(o.timeoutMediaMs) || DRIVE_TIMEOUT_MEDIA_MS;
    // v2.4.2 (F2 partial) — 5xx/429-এ backoff retry-র দেরি (শুধু
    // টেস্ট-ওভাররাইড; প্রোডাকশনে ১ সেকেন্ড)।
    const retryDelayMs = (o.retryDelayMs == null) ? 1000 : Number(o.retryDelayMs);
    const sleep = ms => new Promise(r => setTimeout(r, Math.max(0, Number(ms) || 0)));
    if (!fetchImpl) throw new Error('no fetch available');

    async function authed(url, init, timeoutMs) {
      const token = getToken();
      if (!token) throw driveError(401, 'drive-token-expired');
      const method = String((init && init.method) || 'GET').toUpperCase();
      // v2.4.2 (F2 partial) — 5xx/429-এ একবার backoff retry, শুধু
      // idempotent কলে (GET/DELETE)। POST/PATCH-এ (ফোল্ডার/ফাইল বানানো,
      // আপলোড) retry নেই — হারিয়ে যাওয়া উত্তরে retry করলে ডুপ্লিকেট
      // ফোল্ডার/ফাইল হতে পারে। 4xx-এ কখনো retry নয়।
      const safeToRetry = method === 'GET' || method === 'DELETE';
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await fetchWithTimeout(fetchImpl, url, {
          ...(init || {}),
          headers: { ...(init && init.headers ? init.headers : {}), Authorization: 'Bearer ' + token }
        }, timeoutMs || timeoutMeta);
        if (res.ok) return res;
        // v2.4.2 (F1) — এরর বডি একবার পড়ে তবে throw: HTTP status +
        // Google-এর reason/message/domain — আর কিছুই ফেলে দেওয়া হয় না।
        const detail = await readDriveErrorDetail(res);
        if (res.status === 401) throw driveError(401, 'drive-token-expired', detail);
        if (safeToRetry && attempt === 0 && (res.status === 429 || res.status >= 500)) {
          await sleep(retryDelayMs);
          continue;
        }
        throw driveError(res.status, 'drive-error', detail);
      }
    }

    // v2.4.2 (F6) — টোকেনে কোন Drive স্কোপ আছে, tokeninfo থেকে।
    async function checkTokenScopes() {
      const token = getToken();
      if (!token) throw driveError(401, 'drive-token-expired');
      const res = await fetchWithTimeout(fetchImpl,
        TOKENINFO_URL + '?access_token=' + encodeURIComponent(token),
        // v2.4.2 — Bearer হেডারও পাঠানো হয়: tokeninfo-তে টোকেন
        // কোয়েরিতেই যায়, তবে হেডার থাকলে কঠোর মক/প্রক্সিতেও 401
        // হয় না (স্মোকের স্টাবও এই হেডারেই প্রমাণ চায়)।
        { method: 'GET', headers: { Authorization: 'Bearer ' + token } }, timeoutMeta);
      if (!res.ok) throw driveError(res.status, 'drive-error', await readDriveErrorDetail(res));
      let json = {};
      try { json = await res.json(); } catch (e) { json = {}; }
      const scopes = String((json && json.scope) || '').split(/\s+/).filter(Boolean);
      return {
        ok: true,
        scopes,
        expiresIn: (json && json.expires_in != null) ? Number(json.expires_in) : null,
        audience: (json && json.audience) || null,
        email: (json && json.email) || null
      };
    }

    // appDataFolder-এ আমাদের ব্যাকআপ ফাইলটি আছে কি না।
    async function findBackup() {
      const res = await authed(driveListUrl(apiBase), { method: 'GET' });
      const json = await res.json();
      const files = Array.isArray(json.files) ? json.files : [];
      if (!files.length) return null;
      const f = files[0];
      return { id: String(f.id), name: String(f.name || DRIVE_FILE_NAME), modifiedTime: String(f.modifiedTime || ''), size: Number(f.size || 0) };
    }

    // ব্যাকআপ আপলোড: আগের ফাইল থাকলে overwrite (PATCH), না থাকলে নতুন (POST)।
    async function uploadBackup(envelopeText) {
      const existing = await findBackup().catch(e => { if (isTokenExpiredError(e)) throw e; throw e; });
      const { body, contentType } = buildDriveUploadBody(envelopeText);
      if (existing) {
        const res = await authed(apiBase.replace(/\/+$/, '') + '/upload/drive/v3/files/' + encodeURIComponent(existing.id) + '?uploadType=multipart', {
          method: 'PATCH', headers: { 'Content-Type': contentType }, body
        }, timeoutMedia);
        const json = await res.json().catch(() => ({}));
        return { ok: true, id: String(json.id || existing.id), modifiedTime: String(json.modifiedTime || new Date().toISOString()) };
      }
      // নতুন ফাইলের মেটাডাটায় parents: ['appDataFolder'] — multipart
      // বডির মেটা অংশেই এটা যায় (buildDriveUploadBody-এর সঙ্গে মিলিয়ে
      // এখানে আলাদা করে বানানো হয়, যাতে parent ভুলে না যায়)।
      const boundary = 'cmsdb-drive-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const meta = JSON.stringify(driveCreateMetadata());
      const createBody =
        '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n' +
        '--' + boundary + '\r\nContent-Type: application/json\r\n\r\n' + envelopeText + '\r\n' +
        '--' + boundary + '--';
      const res = await authed(DRIVE_UPLOAD_URL.replace(DRIVE_API_BASE, apiBase.replace(/\/+$/, '')), {
        method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body: createBody
      }, timeoutMedia);
      const json = await res.json().catch(() => ({}));
      return { ok: true, id: String(json.id || ''), modifiedTime: String(json.modifiedTime || new Date().toISOString()) };
    }

    // ব্যাকআপ ডাউনলোড — এনভেলপের JSON টেক্সট ফেরে (app.js parse করে)।
    // (যেকোনো দৃশ্যমান ফাইলের কনটেন্টও এই একই পথে নামে — ব্রিজের
    //  round-trip টেস্টে এটাই ব্যবহৃত হয়।)
    async function downloadBackup(fileId) {
      const res = await authed(driveDownloadUrl(apiBase, fileId), { method: 'GET' });
      return await res.text();
    }

    /* ----- Drive bridge (D1): দৃশ্যমান "CM Software" ফোল্ডার ----- */

    // নামের ফোল্ডারটি আছে কি না (দৃশ্যমান Drive-এ)।
    async function findFolder(name) {
      const res = await authed(driveVisibleListUrl(apiBase, bridgeFolderQuery(name)), { method: 'GET' });
      const json = await res.json();
      const files = Array.isArray(json.files) ? json.files : [];
      if (!files.length) return null;
      const f = files[0];
      return { id: String(f.id), name: String(f.name || name), mimeType: String(f.mimeType || BRIDGE_FOLDER_MIME) };
    }

    // দৃশ্যমান ফোল্ডার বানানো (মেটাডাটা POST — parents নেই: রুটে বসে)।
    async function createFolder(name) {
      const res = await authed(apiBase.replace(/\/+$/, '') + '/drive/v3/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ name: String(name), mimeType: BRIDGE_FOLDER_MIME })
      });
      const json = await res.json().catch(() => ({}));
      if (!json.id) throw driveError(0, 'no-id', { googleCode: 'no-id', googleMessage: 'createFolder returned no file id' });
      return { id: String(json.id), name: String(json.name || name), mimeType: BRIDGE_FOLDER_MIME };
    }

    // ব্রিজ ফোল্ডার: থাকলে সেটাই, না থাকলে বানানো — কখনো দুটো নয়।
    async function ensureBridgeFolder() {
      const found = await findFolder(BRIDGE_FOLDER_NAME);
      if (found) return found;
      return createFolder(BRIDGE_FOLDER_NAME);
    }

    // ফোল্ডারের ভেতরে নামের ফাইলটি আছে কি না।
    async function findFileInFolder(folderId, name) {
      const res = await authed(driveVisibleListUrl(apiBase, bridgeFileQuery(folderId, name)), { method: 'GET' });
      const json = await res.json();
      const files = Array.isArray(json.files) ? json.files : [];
      if (!files.length) return null;
      const f = files[0];
      return { id: String(f.id), name: String(f.name || name), mimeType: String(f.mimeType || ''), modifiedTime: String(f.modifiedTime || '') };
    }

    // একটা ফাইলের কনটেন্ট ওঠানো (media upload): আগের ফাইল থাকলে
    // overwrite (PATCH), না থাকলে মেটাডাটা POST → media PATCH।
    // content: string / Buffer / Uint8Array / Blob — fetch যেটা নেয়।
    async function uploadMediaFile(existingId, folderId, name, mimeType, content) {
      if (existingId) {
        const res = await authed(apiBase.replace(/\/+$/, '') + '/upload/drive/v3/files/' + encodeURIComponent(existingId) + '?uploadType=media', {
          method: 'PATCH', headers: { 'Content-Type': mimeType }, body: content
        }, timeoutMedia);
        const json = await res.json().catch(() => ({}));
        return { ok: true, id: String(json.id || existingId), name: String(json.name || name), modifiedTime: String(json.modifiedTime || new Date().toISOString()) };
      }
      const metaRes = await authed(apiBase.replace(/\/+$/, '') + '/drive/v3/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ name, mimeType, parents: [folderId] })
      });
      const meta = await metaRes.json().catch(() => ({}));
      if (!meta.id) throw driveError(0, 'no-id', { googleCode: 'no-id', googleMessage: 'uploadMediaFile metadata response had no file id' });
      try {
        return await uploadMediaFile(String(meta.id), folderId, name, mimeType, content);
      } catch (e) {
        // মিডিয়া আপলোড ব্যর্থ হলে নতুন বানানো খালি ফাইলটি (husk) মুছে
        // দেওয়া হয় — ব্যর্থ আপলোডের পেছনে খালি screen.png/state.json
        // পড়ে থাকে না। মুছতে না পারলেও আসল এররটাই ওপরে যায়।
        try { await deleteFile(String(meta.id)); } catch (e2) { /* best-effort cleanup */ }
        throw e;
      }
    }

    // ফোল্ডারের ভেতরে একটা ব্রিজ ফাইল লেখা (থাকলে overwrite)।
    async function uploadBridgeFile(folderId, name, mimeType, content) {
      const existing = await findFileInFolder(folderId, name);
      return uploadMediaFile(existing ? existing.id : null, folderId, name, mimeType, content);
    }

    // "Mumax-কে দেখাও" — এক চাপে দুটো ফাইল: state.json + (PC-তে)
    // screen.png। শুধু এই ফাংশন ডাকলেই কিছু ওঠে — app.js একে শুধু বোতামের
    // handler থেকে ডাকে, কখনো স্বয়ংক্রিয়ভাবে নয়।
    // v2.4.1 (F2/F3): state.json এখন প্রথমে ওঠে — ছোট, দ্রুত, সবচেয়ে
    // দরকারি ফাইলটি স্ক্রিনশটের পেছনে আটকে থাকে না (RC5)। screenPng
    // না দিলে (ফোনের ট্যাপ) শুধু state.json লেখা হয় — সেটাই ফোনের
    // পথ। screen.png আপলোড ব্যর্থ হলে state.json-এর লেখা নষ্ট হয় না:
    // ফলাফলে screenError-সহ ok:true ফেরে (best-effort স্ক্রিনশট)।
    async function showMumax(opts) {
      const o = opts || {};
      if (!o.stateJson) throw driveError(0, 'no-id', { googleCode: 'no-id', googleMessage: 'showMumax called without stateJson' });
      const folder = await ensureBridgeFolder();
      const state = await uploadBridgeFile(folder.id, BRIDGE_STATE_NAME, 'application/json', o.stateJson);
      let screen = null, screenError = null;
      if (o.screenPng) {
        try {
          screen = await uploadBridgeFile(folder.id, BRIDGE_SCREEN_NAME, 'image/png', o.screenPng);
        } catch (e) {
          screenError = { code: (e && e.code) || 'drive-error', message: (e && e.message) || String(e) };
        }
      }
      return { ok: true, folderId: folder.id, folderName: BRIDGE_FOLDER_NAME, screen, state, screenError };
    }

    /* ----- Drive bridge (v2.4.0): দ্বিমুখী কমান্ড ফাইল ----- */

    // ব্রিজ ফোল্ডারের কমান্ড ফাইলগুলোর তালিকা — শুধু cmd-*.json,
    // .result.json কখনো নয় (সেগুলো ফল, কমান্ড নয়)। পুরনো আগে
    // (modifiedTime অনুযায়ী) — এক চক্রে একাধিক কমান্ড এলে
    // আসার ক্রমেই চলবে।
    async function listCommandFiles(folderId) {
      const res = await authed(driveVisibleListUrl(apiBase, bridgeCommandListQuery(folderId), 100), { method: 'GET' });
      const json = await res.json();
      const files = Array.isArray(json.files) ? json.files : [];
      return files
        .filter(f => {
          const n = String(f.name || '');
          return n.startsWith(BRIDGE_COMMAND_PREFIX) && n.endsWith(BRIDGE_COMMAND_SUFFIX) && !n.endsWith(BRIDGE_RESULT_SUFFIX);
        })
        .map(f => ({ id: String(f.id), name: String(f.name), modifiedTime: String(f.modifiedTime || '') }))
        .sort((a, b) => String(a.modifiedTime || '').localeCompare(String(b.modifiedTime || '')));
    }

    // কমান্ড ফাইলের কনটেন্ট (JSON টেক্সট) নামানো — ব্যাকআপ
    // ডাউনলোডের একই পথ (downloadBackup), শুধু যেকোনো ফাইলের id।
    async function downloadCommandFile(fileId) {
      const res = await authed(driveDownloadUrl(apiBase, fileId), { method: 'GET' });
      return await res.text();
    }

    // ফল ফাইল লেখা (থাকলে overwrite) — ব্রিজ ফাইলের একই পথ।
    async function uploadResultFile(folderId, name, content) {
      return uploadBridgeFile(folderId, name, 'application/json', content);
    }

    // কমান্ড ফাইল মুছে ফেলা (চালানোর পর — আর কখনো চলবে না)।
    // ফল ফাইলটাই রেকর্ড হিসেবে থেকে যায়। মুছতে না পারলে throw —
    // app.js তখন ফাইলটি রেখে দেয়; পরের চক্রে executed-id স্মৃতি
    // (bridgeExecutedIds) ডুপ্লিকেট হিসেবে ধরে আবার চালাবে না।
    async function deleteFile(fileId) {
      await authed(apiBase.replace(/\/+$/, '') + '/drive/v3/files/' + encodeURIComponent(String(fileId)), { method: 'DELETE' });
      return { ok: true };
    }

    return { findBackup, uploadBackup, downloadBackup, findFolder, createFolder, ensureBridgeFolder, findFileInFolder, uploadMediaFile, uploadBridgeFile, showMumax, listCommandFiles, downloadCommandFile, uploadResultFile, deleteFile, checkTokenScopes };
  }

  return {
    APP_VERSION, APP_VERSION_CODE, BUILD_MARKER, GITHUB_REPO, RELEASES_API_URL, RELEASES_PAGE_URL,
    DRIVE_SCOPE, DRIVE_FILE_SCOPE, DRIVE_FULL_SCOPE, DRIVE_FILE_NAME, DRIVE_API_BASE, DRIVE_AUTO_BACKUP_THROTTLE_MS,
    BRIDGE_FOLDER_NAME, BRIDGE_SCREEN_NAME, BRIDGE_STATE_NAME, BRIDGE_FOLDER_MIME,
    BRIDGE_COMMAND_PREFIX, BRIDGE_COMMAND_SUFFIX, BRIDGE_RESULT_SUFFIX,
    parseVersion, compareVersions, isNewerVersion, isReleaseTag,
    parseRelease, pickUpdateAsset, checkForUpdate, cacheBustedUrl, parseReleasesPageTag, parseGitHubApiError, classifyGitHubApiError,
    releasesTagUrl,
    driveListUrl, driveDownloadUrl, buildDriveUploadBody, driveCreateMetadata,
    driveVisibleListUrl, bridgeFolderQuery, bridgeFileQuery, bridgeCommandListQuery,
    sanitizeBridgeValue, assertNoSecrets, buildBridgeState, BRIDGE_SETTINGS_KEYS,
    isTokenExpiredError, shouldAutoBackup, createDriveClient, driveErrorText, parseDriveErrorBody,
    TOKENINFO_URL, DRIVE_SCOPES_NEEDED,
    DRIVE_TIMEOUT_META_MS, DRIVE_TIMEOUT_MEDIA_MS, isTimeoutError
  };
});
