'use strict';
/* Campaign Management Software by Digi Bhai — Google Drive backup + in-app updater (v2.2.0 Phase E)
   দুটো আলাদা কাজ, একটাই ফাইল — দুটোই শুদ্ধ (pure) ফাংশন + fetch-ইনজেকশন
   দিয়ে লেখা, যাতে আসল Google/GitHub অ্যাকাউন্ট ছাড়াই ইউনিট-টেস্ট করা যায়।

   DRIVE BACKUP (Google Drive appDataFolder — লুকানো অ্যাপ-ডাটা):
   - শুধু `drive.appdata` স্কোপ (sync-firebase.js-এ Google লগইনে
     provider.addScope() দিয়ে চাওয়া হয়)। পুরো Drive কখনো চাওয়া হয় না।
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
   - শুধু চাপ দিলে (on-demand) চেক করে — কখনো স্বয়ংক্রিয় নয়, কখনো
     ব্যাকগ্রাউন্ডে নয়। শুধু `vX.Y.Z` রিলিজ ট্যাগ গোনা হয় — draft /
     prerelease কখনো নয়; সংস্করণ সংখ্যায় তুলনা করা হয় (স্ট্রিং নয়),
     তাই 2.10.0 > 2.2.0 ঠিকমতো ধরা পড়ে। কখনো downgrade নয়।
   - ডাউনলোড/ইনস্টল কখনো নিজে থেকে হয় না — ব্যবহারকারী চাপ দিলেই হয়। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DriveUpdater = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const APP_VERSION = '2.2.0';
  const GITHUB_REPO = 'rifat877665-beep/campaign-management-software-by-digi-bhai';
  const RELEASES_API_URL = 'https://api.github.com/repos/' + GITHUB_REPO + '/releases/latest';
  const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  const DRIVE_FILE_NAME = 'cm-software-backup.json';
  const DRIVE_API_BASE = 'https://www.googleapis.com';
  const DRIVE_UPLOAD_URL = DRIVE_API_BASE + '/upload/drive/v3/files?uploadType=multipart';
  const DRIVE_FILES_URL = DRIVE_API_BASE + '/drive/v3/files';
  const DRIVE_AUTO_BACKUP_THROTTLE_MS = 60 * 60 * 1000; // সফল সিঙ্কের পর ১ ঘণ্টায় সর্বোচ্চ ১ বার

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
  function pickUpdateAsset(release, platform) {
    if (!release || !Array.isArray(release.assets)) return null;
    if (platform === 'capacitor' || platform === 'android') {
      return release.assets.find(a => /\.apk$/i.test(a.name)) || null;
    }
    return release.assets.find(a => /setup.*\.exe$/i.test(a.name) || /\.exe$/i.test(a.name)) || null;
  }

  /* ---------- আপডেট চেক (fetch ইনজেকশন — টেস্টে মক সার্ভার) ---------- */

  // ফেরায় { ok:true, available, latest, tagName, notes, assets } অথবা
  // { ok:false, error:'network'|'not-a-release'|'bad-response'|'http-XXX' }।
  // কখনো throw করে না — app.js সবসময় একটা দেখানোর মতো ফল পায়।
  async function checkForUpdate(opts) {
    const o = opts || {};
    const fetchImpl = o.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    const current = o.currentVersion || APP_VERSION;
    const url = o.apiUrl || RELEASES_API_URL;
    if (!fetchImpl) return { ok: false, error: 'network' };
    let res;
    try {
      res = await fetchImpl(url, { headers: { Accept: 'application/vnd.github+json' } });
    } catch (e) {
      return { ok: false, error: 'network' };
    }
    if (!res || !res.ok) return { ok: false, error: 'http-' + (res ? res.status : 0) };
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

  /* ---------- Drive ক্লায়েন্ট (fetch ইনজেকশন) ---------- */

  function driveError(status, fallbackCode) {
    const e = new Error(status === 401 ? 'drive-token-expired' : (fallbackCode || 'drive-error'));
    e.status = status;
    e.code = status === 401 ? 'drive-token-expired' : (fallbackCode || 'drive-error');
    return e;
  }

  function createDriveClient(opts) {
    const o = opts || {};
    const fetchImpl = o.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    const getToken = o.getToken || (() => null);
    const apiBase = o.apiBase || DRIVE_API_BASE;
    if (!fetchImpl) throw new Error('no fetch available');

    async function authed(url, init) {
      const token = getToken();
      if (!token) throw driveError(401, 'drive-token-expired');
      const res = await fetchImpl(url, {
        ...(init || {}),
        headers: { ...(init && init.headers ? init.headers : {}), Authorization: 'Bearer ' + token }
      });
      if (res.status === 401) throw driveError(401, 'drive-token-expired');
      if (!res.ok) throw driveError(res.status, 'drive-error');
      return res;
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
        });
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
      });
      const json = await res.json().catch(() => ({}));
      return { ok: true, id: String(json.id || ''), modifiedTime: String(json.modifiedTime || new Date().toISOString()) };
    }

    // ব্যাকআপ ডাউনলোড — এনভেলপের JSON টেক্সট ফেরে (app.js parse করে)।
    async function downloadBackup(fileId) {
      const res = await authed(driveDownloadUrl(apiBase, fileId), { method: 'GET' });
      return await res.text();
    }

    return { findBackup, uploadBackup, downloadBackup };
  }

  return {
    APP_VERSION, GITHUB_REPO, RELEASES_API_URL,
    DRIVE_SCOPE, DRIVE_FILE_NAME, DRIVE_API_BASE, DRIVE_AUTO_BACKUP_THROTTLE_MS,
    parseVersion, compareVersions, isNewerVersion, isReleaseTag,
    parseRelease, pickUpdateAsset, checkForUpdate,
    driveListUrl, driveDownloadUrl, buildDriveUploadBody, driveCreateMetadata,
    isTokenExpiredError, shouldAutoBackup, createDriveClient
  };
});
