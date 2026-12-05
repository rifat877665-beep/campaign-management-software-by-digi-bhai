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
   and captures the OAuth access token (mock SDK) — popup and redirect. */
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

/* ---------- mock GitHub releases server ---------- */
function startMockGitHub(payloads) {
  // payloads: { '/releases/latest': object | { status, body } }
  const server = http.createServer((req, res) => {
    const p = payloads[req.url];
    if (!p) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"message":"Not Found"}'); }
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
    '/broken': { status: 500, body: { message: 'boom' } }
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
  r = await DU.checkForUpdate({ fetchImpl: fetch, currentVersion: '2.2.0', apiUrl: ghBase + '/broken' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'http-500');
  // Offline / unreachable host → { ok:false, error:'network' }, never throws.
  r = await DU.checkForUpdate({ fetchImpl: fetch, currentVersion: '2.2.0', apiUrl: 'http://127.0.0.1:1/releases/latest' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'network');
  gh.server.close();

  /* ---------- 6. Google sign-in requests the Drive scope + captures the token ---------- */
  const FB = freshFirebase();
  assert.strictEqual(FB.DRIVE_SCOPE, DU.DRIVE_SCOPE);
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
  assert.deepStrictEqual(scopes, [DU.DRIVE_SCOPE], 'Google sign-in must request drive.appdata (only)');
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

  console.log('drive-updater tests: OK');
})().catch(e => { console.error('drive-updater tests FAILED:', e); process.exit(1); });
