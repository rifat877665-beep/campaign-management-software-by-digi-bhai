'use strict';
/* Campaign Management Software by Digi Bhai — Drive backup + updater tests (v2.2.0 Phase E)
   No real Google account, no real GitHub API, no network to the outside:
   - version compare (incl. 2.2.0 vs 2.10.0 — numeric, not string),
   - release parsing (draft/prerelease/bad tag rejected, never downgrade),
   - asset picking (Setup .exe on Electron, .apk on Capacitor),
   - Drive helpers: one file name, appDataFolder parent, list/download URLs,
     multipart body carries the backup, token-expiry classification,
     auto-backup throttle (1h),
   - DriveClient against a MOCK Drive server (local HTTP): list → upload
     (create + overwrite) → download round-trip of the REAL .itcb envelope
     (built by app.js's makeEnvelopeWeb logic — checksum verified on parse),
   - checkForUpdate against a MOCK GitHub server (local HTTP): up-to-date,
     update-available, draft ignored, network failure reported, never throws.
   Also: sync-firebase.js requests the drive.appdata scope at Google sign-in
   and captures the OAuth access token (mock SDK) — popup and redirect.
   v2.3.0 Phase 3b (D1 — Drive bridge "Mumax-কে দেখাও"): Google sign-in
   also requests the drive.file scope; the bridge writes screen.png +
   state.json into a VISIBLE "CM Software" folder (never appDataFolder);
   state.json is built by a settings whitelist + secret sanitizer and
   assertNoSecrets — a tainted settings object must leave no trace. */
const assert = require('assert');
const http = require('http');
const DU = require('../src/drive-updater.js');

const FAKE_CONFIG = { apiKey: 'fake-key', authDomain: 'fake.firebaseapp.com', projectId: 'fake-project' };

/* --- the real .itcb envelope, as app.js builds it (makeEnvelopeWeb) --- */
async function sha256Hex(str) {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(str).digest('hex');
}
async function makeEnvelopeWeb(data) {
  return JSON.stringify({ app: 'CMS-DB', formatVersion: 1, createdAt: new Date().toISOString(), checksum: await sha256Hex(JSON.stringify(data)), data }, null, 1);
}
async function parseEnvelopeWeb(text) {
  const o = JSON.parse(text);
  assert.ok(['CMS-DB', 'ITC-CB'].includes(o.app));
  assert.strictEqual(await sha256Hex(JSON.stringify(o.data)), o.checksum, 'envelope checksum must verify');
  return o;
}
function seedDb() {
  return {
    version: 1,
    settings: { baseRate: 136.5, marginPct: 23, lowFundUsd: 50, lowBalanceUsd: 5, ownerName: 'Test', theme: 'light', templates: {} },
    customers: [{ id: 'c-1', code: 'CUST-001', name: 'Rahim', page: 'Rahim Shop', phone: '01711111111' }],
    tx: [{ id: 'tx-1', date: '2026-12-01', customerId: 'c-1', page: 'Rahim Shop', paid: 10000, marginPct: 23, rate: 136.5, used: 10, status: 'Running', note: '' }],
    fund: [{ id: 'f-1', date: '2026-12-01', source: 'bKash', rate: 130, usd: 100, note: '' }]
  };
}

/* ---------- mock Drive server (in-memory appDataFolder) ---------- */
function startMockDrive() {
  const files = new Map(); // id -> { id, name, modifiedTime, size, content }
  let idCounter = 0;
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization || '' });
      const u = new URL(req.url, 'http://127.0.0.1');
      const send = (code, obj, type) => {
        res.writeHead(code, { 'Content-Type': type || 'application/json' });
        res.end(typeof obj === 'string' ? obj : JSON.stringify(obj));
      };
      if (req.headers.authorization !== 'Bearer good-token') return send(401, { error: { code: 401, message: 'unauthorized' } });
      if (req.method === 'GET' && u.pathname === '/drive/v3/files') {
        // list: must ask for appDataFolder space
        assert.strictEqual(u.searchParams.get('spaces'), 'appDataFolder', 'list must use spaces=appDataFolder');
        assert.ok(decodeURIComponent(u.searchParams.get('q') || '').includes("'appDataFolder' in parents"), 'list query must scope to appDataFolder');
        const rows = [...files.values()].map(f => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime, size: f.size }));
        return send(200, { files: rows });
      }
      const dl = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
      if (req.method === 'GET' && dl && u.searchParams.get('alt') === 'media') {
        const f = files.get(decodeURIComponent(dl[1]));
        if (!f) return send(404, { error: { code: 404 } });
        return send(200, f.content, 'application/json');
      }
      const up = /^\/upload\/drive\/v3\/files(?:\/([^/]+))?$/.exec(u.pathname);
      if ((req.method === 'POST' || req.method === 'PATCH') && up) {
        // multipart/related: metadata part must carry appDataFolder parent on create
        const metaMatch = /\{\s*"name"\s*:\s*"cm-software-backup\.json"[^}]*\}/.exec(body);
        assert.ok(metaMatch, 'upload metadata must name ' + DU.DRIVE_FILE_NAME);
        if (req.method === 'POST') assert.ok(metaMatch[0].includes('appDataFolder'), 'create metadata must include parents: [appDataFolder]');
        // envelope JSON is the second part of the multipart body
        // (pretty-printed: starts with "{\n  \"app\": ...", ends before the closing boundary)
        const appIdx = body.indexOf('"app"');
        assert.ok(appIdx >= 0, 'upload body must contain the .itcb envelope JSON');
        const envStart = body.lastIndexOf('{', appIdx);
        const envEndMarker = body.indexOf('\r\n--', envStart);
        assert.ok(envStart >= 0 && envEndMarker > envStart, 'upload body must contain a complete envelope part');
        const envelope = body.slice(envStart, envEndMarker);
        let id;
        if (req.method === 'PATCH' && up[1]) { id = decodeURIComponent(up[1]); assert.ok(files.has(id), 'overwrite must target the existing file'); }
        else { id = 'file-' + (++idCounter); }
        const now = new Date().toISOString();
        files.set(id, { id, name: DU.DRIVE_FILE_NAME, modifiedTime: now, size: Buffer.byteLength(envelope), content: envelope });
        return send(200, { id, name: DU.DRIVE_FILE_NAME, modifiedTime: now });
      }
      return send(404, { error: { code: 404 } });
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, files, calls })));
}

/* ---------- mock VISIBLE Drive server (D1 bridge — folders + media upload) ----------
   In-memory VISIBLE Drive (no appDataFolder anywhere): list by query
   (folder by name+mimeType, file by name+parent), create folder/file
   metadata (POST /drive/v3/files), media upload (PATCH
   /upload/drive/v3/files/{id}?uploadType=media), download (GET alt=media).
   Auth: Bearer good-token only — anything else is 401. */
function startMockVisibleDrive() {
  const files = new Map(); // id -> { id, name, mimeType, parents, modifiedTime, size, content }
  let idCounter = 0;
  const calls = [];
  const publicRow = f => ({ id: f.id, name: f.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime, size: f.size });
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization || '' });
      const u = new URL(req.url, 'http://127.0.0.1');
      const send = (code, obj, type) => {
        res.writeHead(code, { 'Content-Type': type || 'application/json' });
        res.end(typeof obj === 'string' ? obj : JSON.stringify(obj));
      };
      if (req.headers.authorization !== 'Bearer good-token') return send(401, { error: { code: 401, message: 'unauthorized' } });
      if (req.method === 'GET' && u.pathname === '/drive/v3/files') {
        const q = decodeURIComponent(u.searchParams.get('q') || '');
        assert.ok(!q.includes('appDataFolder'), 'visible-Drive list must never mention appDataFolder');
        const folderM = /name = '([^']+)' and mimeType = 'application\/vnd\.google-apps\.folder'/.exec(q);
        if (folderM) {
          const rows = [...files.values()].filter(f => f.name === folderM[1] && f.mimeType === 'application/vnd.google-apps.folder').map(publicRow);
          return send(200, { files: rows });
        }
        const fileM = /name = '([^']+)' and '([^']+)' in parents/.exec(q);
        if (fileM) {
          const rows = [...files.values()].filter(f => f.name === fileM[1] && (f.parents || []).includes(fileM[2])).map(publicRow);
          return send(200, { files: rows });
        }
        return send(200, { files: [] });
      }
      const dl = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
      if (req.method === 'GET' && dl && u.searchParams.get('alt') === 'media') {
        const f = files.get(decodeURIComponent(dl[1]));
        if (!f) return send(404, { error: { code: 404 } });
        return send(200, f.content || '', f.mimeType || 'application/octet-stream');
      }
      if (req.method === 'POST' && u.pathname === '/drive/v3/files') {
        let meta;
        try { meta = JSON.parse(body); } catch (e) { return send(400, { error: { code: 400 } }); }
        assert.ok(!((meta.parents || []).includes('appDataFolder')), 'bridge metadata must never parent under appDataFolder');
        const id = 'file-' + (++idCounter);
        const now = new Date().toISOString();
        files.set(id, { id, name: String(meta.name || ''), mimeType: String(meta.mimeType || ''), parents: Array.isArray(meta.parents) ? meta.parents : [], modifiedTime: now, size: 0, content: '' });
        return send(200, { id, name: meta.name, mimeType: meta.mimeType, modifiedTime: now });
      }
      const up = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
      if (req.method === 'PATCH' && up && u.searchParams.get('uploadType') === 'media') {
        const f = files.get(decodeURIComponent(up[1]));
        if (!f) return send(404, { error: { code: 404 } });
        f.content = body; f.size = Buffer.byteLength(body); f.modifiedTime = new Date().toISOString();
        return send(200, { id: f.id, name: f.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime });
      }
      return send(404, { error: { code: 404 } });
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, files, calls })));
}

/* ---------- mock GitHub releases server ---------- */
function startMockGitHub(payloads) {
  // payloads: { '/releases/latest': object | { status, body } }
  const server = http.createServer((req, res) => {
    const p = payloads[req.url.split('?')[0]]; // v2.5.7: cache-buster query (?_=...) is ignored
    if (!p) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"message":"Not Found"}'); }
    if (p.raw != null) { res.writeHead(p.status || 200, { 'Content-Type': 'text/html' }); return res.end(p.raw); }
    if (p.status) { res.writeHead(p.status, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(p.body)); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(p));
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

function freshFirebase() {
  delete require.cache[require.resolve('../src/sync-firebase.js')];
  global.window = { __FIREBASE_CONFIG__: FAKE_CONFIG };
  return require('../src/sync-firebase.js');
}

(async () => {
  /* ---------- 1. version compare ---------- */
  assert.deepStrictEqual(DU.parseVersion('v2.10.0'), [2, 10, 0]);
  assert.deepStrictEqual(DU.parseVersion('2.2'), [2, 2, 0]);
  assert.strictEqual(DU.parseVersion('2.2.0-beta'), null);
  assert.strictEqual(DU.parseVersion('latest'), null);
  assert.strictEqual(DU.compareVersions('2.2.0', '2.10.0'), -1, '2.10.0 is newer than 2.2.0 (numeric, not string)');
  assert.strictEqual(DU.compareVersions('2.10.0', '2.2.0'), 1);
  assert.strictEqual(DU.compareVersions('2.2.0', '2.2.0'), 0);
  assert.strictEqual(DU.compareVersions('2.2.1', '2.2.0'), 1);
  assert.strictEqual(DU.compareVersions('3.0.0', '2.99.9'), 1);
  assert.strictEqual(DU.compareVersions('bogus', '2.2.0'), null);
  assert.strictEqual(DU.isNewerVersion('2.10.0', '2.2.0'), true);
  assert.strictEqual(DU.isNewerVersion('2.2.0', '2.2.0'), false);
  assert.strictEqual(DU.isNewerVersion('2.1.9', '2.2.0'), false, 'never downgrade');
  assert.strictEqual(DU.isReleaseTag('v2.3.0'), true);
  assert.strictEqual(DU.isReleaseTag('2.3.0'), false, 'tag must carry the v prefix');
  assert.strictEqual(DU.isReleaseTag('v2.3'), false);
  assert.strictEqual(DU.isReleaseTag('v2.3.0-rc1'), false);

  /* ---------- 2. release parsing ---------- */
  const rel230 = {
    tag_name: 'v2.3.0', draft: false, prerelease: false, name: 'v2.3.0',
    body: 'Faster sync.',
    assets: [
      { name: 'Campaign-Management-Software-by-Digi-Bhai-Setup-2.3.0.exe', browser_download_url: 'https://example.invalid/setup.exe', size: 80000000 },
      { name: 'Campaign-Management-Software-by-Digi-Bhai-2.3.0.apk', browser_download_url: 'https://example.invalid/app.apk', size: 9000000 }
    ]
  };
  let p = DU.parseRelease(rel230, '2.2.0');
  assert.strictEqual(p.ok, true);
  assert.strictEqual(p.available, true);
  assert.strictEqual(p.latest, '2.3.0');
  assert.strictEqual(p.notes, 'Faster sync.');
  assert.strictEqual(DU.pickUpdateAsset(p, 'electron').name, 'Campaign-Management-Software-by-Digi-Bhai-Setup-2.3.0.exe');
  assert.strictEqual(DU.pickUpdateAsset(p, 'capacitor').name, 'Campaign-Management-Software-by-Digi-Bhai-2.3.0.apk');
  assert.strictEqual(DU.pickUpdateAsset(p, 'web').name, 'Campaign-Management-Software-by-Digi-Bhai-Setup-2.3.0.exe');
  // v2.5.0: GitHub API-র আসল ক্রমে Portable আগে, Setup পরে আসে —
  // তবু Electron-এ Setup-ই নিতে হবে (আগে একটাই find() ছিল বলে
  // Portable নেওয়া হতো)। Setup না থাকলে যেকোনো .exe ফলব্যাক।
  const relLiveOrder = DU.parseRelease({ ...rel230, assets: [
    { name: 'Campaign-Management-Software-by-Digi-Bhai-2.3.0.apk', browser_download_url: 'https://example.invalid/app.apk', size: 9000000 },
    { name: 'Campaign-Management-Software-by-Digi-Bhai-Portable-2.3.0.exe', browser_download_url: 'https://example.invalid/portable.exe', size: 83000000 },
    { name: 'Campaign-Management-Software-by-Digi-Bhai-Setup-2.3.0.exe', browser_download_url: 'https://example.invalid/setup.exe', size: 80000000 }
  ] }, '2.2.0');
  assert.strictEqual(DU.pickUpdateAsset(relLiveOrder, 'electron').name, 'Campaign-Management-Software-by-Digi-Bhai-Setup-2.3.0.exe');
  assert.strictEqual(DU.pickUpdateAsset(relLiveOrder, 'capacitor').name, 'Campaign-Management-Software-by-Digi-Bhai-2.3.0.apk');
  const relNoSetup = DU.parseRelease({ ...rel230, assets: [
    { name: 'Campaign-Management-Software-by-Digi-Bhai-Portable-2.3.0.exe', browser_download_url: 'https://example.invalid/portable.exe', size: 83000000 }
  ] }, '2.2.0');
  assert.strictEqual(DU.pickUpdateAsset(relNoSetup, 'electron').name, 'Campaign-Management-Software-by-Digi-Bhai-Portable-2.3.0.exe');
  // Same version → up to date, not "available".
  p = DU.parseRelease({ ...rel230, tag_name: 'v2.2.0' }, '2.2.0');
  assert.strictEqual(p.ok, true);
  assert.strictEqual(p.available, false);
  // Older tag → never a downgrade.
  p = DU.parseRelease({ ...rel230, tag_name: 'v2.1.0' }, '2.2.0');
  assert.strictEqual(p.ok, true);
  assert.strictEqual(p.available, false);
  // Draft / prerelease / bad tag → not a release at all.
  assert.strictEqual(DU.parseRelease({ ...rel230, draft: true }, '2.2.0').ok, false);
  assert.strictEqual(DU.parseRelease({ ...rel230, prerelease: true }, '2.2.0').ok, false);
  assert.strictEqual(DU.parseRelease({ ...rel230, tag_name: 'nightly' }, '2.2.0').ok, false);
  assert.strictEqual(DU.parseRelease(null, '2.2.0').ok, false);
  assert.strictEqual(DU.parseRelease({ tag_name: 'v2.3.0', draft: false, prerelease: false, assets: [] }, '2.2.0').available, true);
  assert.strictEqual(DU.pickUpdateAsset({ assets: [] }, 'electron'), null);

  /* ---------- 3. Drive pure helpers ---------- */
  assert.strictEqual(DU.DRIVE_FILE_NAME, 'cm-software-backup.json');
  assert.strictEqual(DU.DRIVE_SCOPE, 'https://www.googleapis.com/auth/drive.appdata');
  assert.deepStrictEqual(DU.driveCreateMetadata(), { name: 'cm-software-backup.json', mimeType: 'application/json', parents: ['appDataFolder'] });
  const listUrl = DU.driveListUrl('https://www.googleapis.com');
  assert.ok(listUrl.includes('spaces=appDataFolder'), 'list URL scopes to appDataFolder');
  assert.ok(decodeURIComponent(listUrl).includes("'appDataFolder' in parents"));
  assert.ok(DU.driveDownloadUrl('https://www.googleapis.com', 'abc').includes('/drive/v3/files/abc?alt=media'));
  const env = await makeEnvelopeWeb(seedDb());
  const up = DU.buildDriveUploadBody(env);
  assert.ok(up.contentType.startsWith('multipart/related; boundary='));
  assert.ok(up.body.includes(env), 'upload body carries the envelope verbatim');
  assert.ok(up.body.includes('"name":"cm-software-backup.json"') || up.body.includes('"name": "cm-software-backup.json"'));
  // Token expiry: 401 only.
  assert.strictEqual(DU.isTokenExpiredError({ status: 401 }), true);
  assert.strictEqual(DU.isTokenExpiredError({ code: 'drive-token-expired' }), true);
  assert.strictEqual(DU.isTokenExpiredError({ status: 403 }), false);
  assert.strictEqual(DU.isTokenExpiredError({ status: 500 }), false);
  assert.strictEqual(DU.isTokenExpiredError(null), false);
  // Auto-backup throttle: at most once an hour, only when linked + enabled.
  const now = Date.now();
  assert.strictEqual(DU.shouldAutoBackup({ hasToken: false, autoEnabled: true, lastBackupMs: null, nowMs: now }), false, 'no token → no auto-backup');
  assert.strictEqual(DU.shouldAutoBackup({ hasToken: true, autoEnabled: false, lastBackupMs: null, nowMs: now }), false, 'toggle off → no auto-backup');
  assert.strictEqual(DU.shouldAutoBackup({ hasToken: true, autoEnabled: true, lastBackupMs: null, nowMs: now }), true, 'never backed up → back up');
  assert.strictEqual(DU.shouldAutoBackup({ hasToken: true, autoEnabled: undefined, lastBackupMs: null, nowMs: now }), true, 'default ON once Google is linked');
  assert.strictEqual(DU.shouldAutoBackup({ hasToken: true, autoEnabled: true, lastBackupMs: now - 30 * 60 * 1000, nowMs: now }), false, '30 min ago → throttled');
  assert.strictEqual(DU.shouldAutoBackup({ hasToken: true, autoEnabled: true, lastBackupMs: now - 61 * 60 * 1000, nowMs: now }), true, '61 min ago → allowed');

  /* ---------- 4. DriveClient vs mock Drive server ---------- */
  const mockDrive = await startMockDrive();
  const driveBase = 'http://127.0.0.1:' + mockDrive.port;
  const client = DU.createDriveClient({ fetchImpl: fetch, getToken: () => 'good-token', apiBase: driveBase });
  assert.strictEqual(await client.findBackup(), null, 'empty appDataFolder → no backup');
  const r1 = await client.uploadBackup(env);
  assert.strictEqual(r1.ok, true);
  assert.ok(r1.id);
  const found = await client.findBackup();
  assert.ok(found, 'backup listed after upload');
  assert.strictEqual(found.name, DU.DRIVE_FILE_NAME);
  assert.strictEqual(mockDrive.files.size, 1, 'exactly ONE file in appDataFolder');
  // Round-trip: download → parse envelope → same data as the seed db.
  const downloaded = await client.downloadBackup(found.id);
  const parsed = await parseEnvelopeWeb(downloaded);
  assert.strictEqual(parsed.data.customers[0].name, 'Rahim');
  assert.strictEqual(parsed.data.tx[0].used, 10);
  assert.strictEqual(parsed.data.fund[0].usd, 100);
  // Second backup overwrites the same single file (no second file).
  const env2 = await makeEnvelopeWeb({ ...seedDb(), tx: [{ ...seedDb().tx[0], used: 15 }] });
  const r2 = await client.uploadBackup(env2);
  assert.strictEqual(r2.id, r1.id, 'overwrite keeps the same file id');
  assert.strictEqual(mockDrive.files.size, 1, 'still exactly ONE file after overwrite');
  const downloaded2 = await client.downloadBackup(found.id);
  assert.strictEqual((await parseEnvelopeWeb(downloaded2)).data.tx[0].used, 15);
  // Every call carried the Bearer token.
  assert.ok(mockDrive.calls.length > 0 && mockDrive.calls.every(c => c.auth === 'Bearer good-token'), 'all Drive calls use the OAuth token');
  // Bad token → 401 → drive-token-expired, never a silent success.
  const badClient = DU.createDriveClient({ fetchImpl: fetch, getToken: () => 'expired-token', apiBase: driveBase });
  await assert.rejects(badClient.findBackup(), e => DU.isTokenExpiredError(e) && e.status === 401);
  await assert.rejects(badClient.uploadBackup(env), e => DU.isTokenExpiredError(e));
  // No token at all → same expired error, no request sent.
  const noTokenClient = DU.createDriveClient({ fetchImpl: fetch, getToken: () => null, apiBase: driveBase });
  await assert.rejects(noTokenClient.findBackup(), e => DU.isTokenExpiredError(e));
  mockDrive.server.close();

  /* ---------- 5. checkForUpdate vs mock GitHub server ---------- */
  const gh = await startMockGitHub({
    '/releases/latest': rel230,
    '/same': { ...rel230, tag_name: 'v2.2.0' },
    '/draft': { ...rel230, draft: true },
    '/broken': { status: 500, body: { message: 'boom' } },
    '/forbidden': { status: 403, body: { message: 'Not Found' } },
    '/ratelimit': { status: 403, body: { message: 'API rate limit exceeded for 1.2.3.4. (But here is the good news: Authenticated requests get a higher rate limit.)' } },
    '/page-latest': { raw: '<html><head><title>Release v2.3.0</title></head><body><a href="/rifat877665-beep/campaign-management-software-by-digi-bhai/releases/tag/v2.3.0">v2.3.0</a></body></html>' }
  });
  const ghBase = 'http://127.0.0.1:' + gh.port;
  let r = await DU.checkForUpdate({ fetchImpl: fetch, currentVersion: '2.2.0', apiUrl: ghBase + '/releases/latest' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.available, true);
  assert.strictEqual(r.latest, '2.3.0');
  r = await DU.checkForUpdate({ fetchImpl: fetch, currentVersion: '2.2.0', apiUrl: ghBase + '/same' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.available, false, 'same version → up to date');
  r = await DU.checkForUpdate({ fetchImpl: fetch, currentVersion: '2.2.0', apiUrl: ghBase + '/draft' });
  assert.strictEqual(r.ok, false, 'draft is never offered as an update');
  assert.strictEqual(r.error, 'not-a-release');
  r = await DU.checkForUpdate({ fetchImpl: fetch, currentVersion: '2.2.0', apiUrl: ghBase + '/broken', releasesPageUrl: ghBase + '/no-page' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'http-500');
  // v2.4.4: 403 is classified from the body — 'Not Found' (not a
  // rate limit) stays http-403; the releases-page fallback is pointed
  // at the mock here so it fails too (hermetic — no real GitHub).
  r = await DU.checkForUpdate({ fetchImpl: fetch, currentVersion: '2.2.0', apiUrl: ghBase + '/forbidden', releasesPageUrl: ghBase + '/no-page' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'http-403');
  assert.strictEqual(r.message, 'Not Found');
  // 403 with a rate-limit body -> error 'rate-limit' + GitHub's message.
  r = await DU.checkForUpdate({ fetchImpl: fetch, currentVersion: '2.2.0', apiUrl: ghBase + '/ratelimit', releasesPageUrl: ghBase + '/no-page' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'rate-limit');
  assert.ok(String(r.message).includes('API rate limit exceeded'), 'rate-limit message kept');
  // API 403 but the releases page has the tag -> fallback succeeds.
  r = await DU.checkForUpdate({ fetchImpl: fetch, currentVersion: '2.2.0', apiUrl: ghBase + '/forbidden', releasesPageUrl: ghBase + '/page-latest' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.latest, '2.3.0');
  assert.strictEqual(r.available, true);
  assert.strictEqual(r.viaFallback, true);
  // Offline / unreachable host → { ok:false, error:'network' }, never throws.
  // (Fallback URL is unreachable too — otherwise the real GitHub page
  // would answer and the check would succeed.)
  r = await DU.checkForUpdate({ fetchImpl: fetch, currentVersion: '2.2.0', apiUrl: 'http://127.0.0.1:1/releases/latest', releasesPageUrl: 'http://127.0.0.1:1/releases/latest' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'network');
  gh.server.close();

  /* ---------- 6. Google sign-in requests the Drive scope + captures the token ---------- */
  const FB = freshFirebase();
  assert.strictEqual(FB.DRIVE_SCOPE, DU.DRIVE_SCOPE);
  assert.strictEqual(FB.DRIVE_FILE_SCOPE, DU.DRIVE_FILE_SCOPE);
  const scopes = [];
  const mock = {
    appMod: { initializeApp: () => ({}) },
    authMod: {
      getAuth: () => ({ currentUser: null }),
      GoogleAuthProvider: class GoogleAuthProvider {
        addScope(s) { scopes.push(s); }
        static credentialFromResult(result) { return result && result._cred ? result._cred : null; }
      },
      onAuthStateChanged: (a, cb) => { cb(null); return () => {}; },
      signInWithPopup: async (a, provider) => {
        if (!(provider instanceof mock.authMod.GoogleAuthProvider)) throw new Error('not a Google provider');
        return { user: { uid: 'uid-g', email: 'g@example.com' }, _cred: { accessToken: 'good-token' } };
      },
      signInWithRedirect: async () => {},
      getRedirectResult: async () => ({ user: { uid: 'uid-g', email: 'g@example.com' }, _cred: { accessToken: 'redirect-token' } })
    },
    fsMod: {}
  };
  // Popup flow: scope requested, token captured.
  const u = await FB.loginWithGoogle(mock, { method: 'popup' });
  assert.strictEqual(u.email, 'g@example.com');
  assert.deepStrictEqual(scopes, [DU.DRIVE_SCOPE, DU.DRIVE_FILE_SCOPE, DU.DRIVE_FULL_SCOPE], 'Google sign-in must request drive.appdata + drive.file + full drive (v2.4.4: bridge must read Mumax-written cmd files)');
  assert.strictEqual(FB.getGoogleAccessToken(), 'good-token');
  assert.strictEqual(FB.hasGoogleAccessToken(), true);
  // Redirect flow: token captured from the redirect result too.
  FB.clearGoogleAccessToken();
  const ru = await FB.handleGoogleRedirectResult(mock);
  assert.strictEqual(ru.email, 'g@example.com');
  assert.strictEqual(FB.getGoogleAccessToken(), 'redirect-token');
  // Logout clears the token (never kept on disk — memory only).
  FB.clearGoogleAccessToken();
  assert.strictEqual(FB.getGoogleAccessToken(), null);
  assert.strictEqual(FB.hasGoogleAccessToken(), false);
  // No credentialFromResult in the SDK (older mock) → login still works, token just stays null.
  delete mock.authMod.GoogleAuthProvider.credentialFromResult;
  const u2 = await FB.loginWithGoogle(mock, { method: 'popup' });
  assert.strictEqual(u2.email, 'g@example.com');
  assert.strictEqual(FB.getGoogleAccessToken(), null);

  /* ---------- 7. Bridge state.json: whitelist + no secrets ---------- */
  assert.strictEqual(DU.DRIVE_FILE_SCOPE, 'https://www.googleapis.com/auth/drive.file');
  assert.strictEqual(DU.BRIDGE_FOLDER_NAME, 'CM Software');
  assert.strictEqual(DU.BRIDGE_SCREEN_NAME, 'screen.png');
  assert.strictEqual(DU.BRIDGE_STATE_NAME, 'state.json');
  assert.strictEqual(DU.BRIDGE_FOLDER_MIME, 'application/vnd.google-apps.folder');
  assert.ok(DU.bridgeFolderQuery().includes("'CM Software'"));
  assert.ok(DU.bridgeFolderQuery().includes('application/vnd.google-apps.folder'));
  assert.ok(DU.bridgeFileQuery('folder-1', 'screen.png').includes("'folder-1' in parents"));
  assert.ok(!DU.driveVisibleListUrl('https://www.googleapis.com', "name = 'x'").includes('appDataFolder'), 'visible list never scopes to appDataFolder');
  const tainted = {
    version: '2.3.0', view: 'settings',
    settings: {
      baseRate: 136.5, marginPct: 23, lowFundUsd: 50, lowBalanceUsd: 5, ownerName: 'Test', theme: 'dark',
      apiKey: 'AIzaFakeKey123', firebaseConfig: { apiKey: 'AIzaFakeKey123' }, password: 'hunter2-secret',
      accessToken: 'ya29.fake-token', refreshToken: '1//fake-refresh', privateKey: '-----BEGIN PRIVATE KEY-----',
      driveLastBackupAt: '2026-12-05T00:00:00.000Z'
    },
    fund: { loaded: 100, cost: 13000, used: 40, remaining: 60, avgRate: 130, low: false },
    customers: [{ code: 'CUST-001', name: 'Rahim', page: 'Rahim Shop', remaining: 41.41, status: 'Active', dueBdt: 0 }],
    sync: { state: 'synced', pending: 0, lastSyncAt: '2026-12-05T10:00:00.000Z', online: true },
    audit: [{ ts: '2026-12-05T10:00:00.000Z', device: 'PC', action: 'customer.add', summary: 'Rahim যোগ হয়েছে' }]
  };
  const built = DU.buildBridgeState(tainted);
  const builtText = JSON.stringify(built);
  for (const secret of ['AIzaFakeKey123', 'hunter2-secret', 'ya29.fake-token', '1//fake-refresh', 'BEGIN PRIVATE KEY']) {
    assert.ok(!builtText.includes(secret), 'state.json must never contain: ' + secret);
  }
  assert.ok(!/apiKey|password|accessToken|refreshToken|privateKey|firebaseConfig/i.test(builtText), 'no secret-like keys in state.json');
  assert.strictEqual(built.app, 'CM Software');
  assert.strictEqual(built.feature, 'show-mumax');
  assert.strictEqual(built.version, '2.3.0');
  assert.strictEqual(built.view, 'settings');
  assert.strictEqual(built.settings.baseRate, 136.5, 'safe settings survive the whitelist');
  assert.strictEqual(built.settings.theme, 'dark');
  assert.strictEqual(built.settings.driveLastBackupAt, undefined, 'non-whitelisted settings are dropped');
  assert.strictEqual(built.fund.remaining, 60);
  assert.strictEqual(built.fund.avgRate, 130);
  assert.strictEqual(built.customers[0].name, 'Rahim');
  assert.strictEqual(built.customers[0].remaining, 41.41);
  assert.strictEqual(built.sync.state, 'synced');
  assert.strictEqual(built.audit[0].action, 'customer.add');
  // assertNoSecrets refuses a tainted object outright.
  assert.throws(() => DU.assertNoSecrets({ settings: { apiKey: 'x' } }), /secret-like field/);
  assert.throws(() => DU.assertNoSecrets({ nested: { password: 'x' } }), /secret-like field/);
  DU.assertNoSecrets(built); // clean output passes
  // sanitizeBridgeValue strips secret keys recursively, keeping the rest.
  const cleaned = DU.sanitizeBridgeValue({ ok: 1, nested: { accessToken: 't', keep: 'yes' }, arr: [{ password: 'p', v: 2 }] });
  assert.deepStrictEqual(cleaned, { ok: 1, nested: { keep: 'yes' }, arr: [{ v: 2 }] });
  // Empty / missing input still builds a safe, empty state (never throws).
  const emptyBuilt = DU.buildBridgeState({});
  assert.strictEqual(emptyBuilt.customers.length, 0);
  assert.strictEqual(emptyBuilt.fund.remaining, 0);
  DU.assertNoSecrets(emptyBuilt);

  /* ---------- 8. Bridge vs mock visible Drive: one tap writes both files ---------- */
  const mockVisible = await startMockVisibleDrive();
  const visBase = 'http://127.0.0.1:' + mockVisible.port;
  // Nothing uploads without a tap: a client alone makes zero calls.
  const bridgeClient = DU.createDriveClient({ fetchImpl: fetch, getToken: () => 'good-token', apiBase: visBase });
  assert.strictEqual(mockVisible.calls.length, 0, 'no Drive call before the tap');
  // The tap: writes screen.png + state.json into a VISIBLE "CM Software" folder.
  const fakePng = 'FAKE-PNG-BYTES-1234';
  const stateText = JSON.stringify(built, null, 2);
  const shown = await bridgeClient.showMumax({ screenPng: fakePng, stateJson: stateText });
  assert.strictEqual(shown.ok, true);
  assert.strictEqual(shown.folderName, 'CM Software');
  assert.ok(shown.folderId);
  assert.strictEqual(shown.screen.name, 'screen.png');
  assert.strictEqual(shown.state.name, 'state.json');
  // Exactly one folder + two files; nothing in appDataFolder.
  assert.strictEqual(mockVisible.files.size, 3, 'one folder + two files');
  const folder = [...mockVisible.files.values()].find(f => f.mimeType === 'application/vnd.google-apps.folder');
  assert.ok(folder, 'a real Drive folder was created');
  assert.strictEqual(folder.name, 'CM Software');
  assert.deepStrictEqual(folder.parents, [], 'the bridge folder sits at Drive root (visible), not under appDataFolder');
  for (const f of [...mockVisible.files.values()].filter(f => f.mimeType !== 'application/vnd.google-apps.folder')) {
    assert.deepStrictEqual(f.parents, [folder.id], 'bridge files live inside the visible folder');
  }
  assert.ok(!mockVisible.calls.some(c => c.url.includes('appDataFolder') || c.url.includes('spaces=appDataFolder')), 'no bridge call touches appDataFolder');
  assert.ok(mockVisible.calls.every(c => c.auth === 'Bearer good-token'), 'all bridge calls use the OAuth token');
  // Round-trip: download both files, contents match what the tap sent.
  assert.strictEqual(await bridgeClient.downloadBackup(shown.screen.id), fakePng);
  const stateBack = JSON.parse(await bridgeClient.downloadBackup(shown.state.id));
  assert.strictEqual(stateBack.customers[0].name, 'Rahim');
  assert.strictEqual(stateBack.fund.remaining, 60);
  assert.ok(!JSON.stringify(stateBack).includes('AIzaFakeKey123'), 'downloaded state.json has no secrets');
  // Second tap overwrites the same two files (no third file, no second folder).
  const shown2 = await bridgeClient.showMumax({ screenPng: 'FAKE-PNG-BYTES-5678', stateJson: stateText });
  assert.strictEqual(shown2.folderId, shown.folderId, 'second tap reuses the same folder');
  assert.strictEqual(shown2.screen.id, shown.screen.id, 'second tap overwrites screen.png');
  assert.strictEqual(shown2.state.id, shown.state.id, 'second tap overwrites state.json');
  assert.strictEqual(mockVisible.files.size, 3, 'still one folder + two files after second tap');
  assert.strictEqual(await bridgeClient.downloadBackup(shown.screen.id), 'FAKE-PNG-BYTES-5678');
  // Missing inputs → refused before any call. v2.4.1 (F2): screenPng is
  // optional now — a phone tap writes state.json only; only a missing
  // stateJson is refused.
  const callsBeforeBad = mockVisible.calls.length;
  const stateOnly = await bridgeClient.showMumax({ stateJson: stateText });
  assert.strictEqual(stateOnly.ok, true, 'state-only tap succeeds (phone path)');
  assert.strictEqual(stateOnly.screen, null, 'no screenshot on a state-only tap');
  assert.strictEqual(stateOnly.screenError, null);
  assert.ok(mockVisible.calls.some(c => c.url.includes('state.json')), 'state.json was uploaded on the state-only tap');
  assert.ok(!mockVisible.calls.slice(callsBeforeBad).some(c => c.url.includes('screen.png')), 'no screen.png call on a state-only tap');
  const callsBeforeRejects = mockVisible.calls.length;
  await assert.rejects(bridgeClient.showMumax({ screenPng: fakePng, stateJson: '' }), /no-id/);
  await assert.rejects(bridgeClient.showMumax({}), /no-id/); // v2.4.2: missing stateJson -> 'Drive API: no-id: ...', never bare drive-error
  assert.strictEqual(mockVisible.calls.length, callsBeforeRejects, 'refused tap sends nothing');
  // Bad token → 401 → drive-token-expired, never a silent success.
  const badBridge = DU.createDriveClient({ fetchImpl: fetch, getToken: () => 'expired-token', apiBase: visBase });
  await assert.rejects(badBridge.showMumax({ screenPng: fakePng, stateJson: stateText }), e => DU.isTokenExpiredError(e) && e.status === 401);
  // Not logged in → nothing is written, no call is even sent (honest message path in app.js).
  const noTokenBridge = DU.createDriveClient({ fetchImpl: fetch, getToken: () => null, apiBase: visBase });
  const callsBeforeNoToken = mockVisible.calls.length;
  await assert.rejects(noTokenBridge.showMumax({ screenPng: fakePng, stateJson: stateText }), e => DU.isTokenExpiredError(e));
  assert.strictEqual(mockVisible.calls.length, callsBeforeNoToken, 'not logged in → zero Drive calls');
  mockVisible.server.close();

  console.log('drive-updater tests: OK');
})().catch(e => { console.error('drive-updater tests FAILED:', e); process.exit(1); });
