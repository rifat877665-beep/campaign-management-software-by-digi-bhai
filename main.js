'use strict';
/* Campaign Management Software by Digi Bhai — Electron main process (v2.1.0)
   v1 (ITC-CB Tracker) থেকে: নিরাপদ লেখা (tmp → rename → .bak), .itcb ব্যাকআপ
   এনভেলপ (checksum), স্বয়ংক্রিয় ব্যাকআপ, Excel ইমপোর্ট, CSV এক্সপোর্ট।
   নতুন: নাম/পাথ বদল; .itcb রিস্টোরে পুরনো "ITC-CB" আইডিও গৃহীত হয়;
   v1 থেকে আপগ্রেডে পুরনো ডাটা ফাইল একবার কপি করে আনা হয়।
   v2.1.0: Firebase Email/Password Auth + Firestore সিঙ্ক। */
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { fork } = require('child_process');
const { readLegacy } = require('./src/xlsxReader');

const APP_NAME = 'Campaign Management Software by Digi Bhai';
// v2.1.2: user-facing display name. APP_NAME must NOT change — it is the
// Windows data folder name (userData) and backup folder name; renaming it
// would orphan the user's existing data.
const DISPLAY_NAME = 'CM Software';
const APP_ID = 'CMS-DB';
const LEGACY_APP_ID = 'ITC-CB'; // v1 ব্যাকআপ রিস্টোরের জন্য গৃহীত হয়
const LEGACY_USERDATA = 'ITC-CB Tracker';

// ডাটা সবসময় একই ফোল্ডারে থাকবে (আনইনস্টল করলেও মোছে না)
if (process.env.CMSDB_USERDATA) app.setPath('userData', process.env.CMSDB_USERDATA);
else if (process.env.ITCCB_USERDATA) app.setPath('userData', process.env.ITCCB_USERDATA);
else app.setPath('userData', path.join(app.getPath('appData'), APP_NAME));
if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
const dataFile = () => path.join(app.getPath('userData'), 'data.json');
const backupDir = () => path.join(app.getPath('documents'), APP_NAME + ' Backups');
const stamp = () => {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
};
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

/* v1 থেকে আপগ্রেড: পুরনো ফোল্ডারে ডাটা থাকলে একবার নতুন ফোল্ডারে কপি করো। */
function migrateLegacyData() {
  try {
    if (fs.existsSync(dataFile())) return;
    const legacy = path.join(app.getPath('appData'), LEGACY_USERDATA, 'data.json');
    if (fs.existsSync(legacy)) {
      fs.mkdirSync(path.dirname(dataFile()), { recursive: true });
      fs.copyFileSync(legacy, dataFile());
    }
  } catch (e) { /* উপেক্ষা — নতুন ডাটা দিয়ে শুরু হবে */ }
}

/* ---------- ডাটা ফাইল (নিরাপদ লেখা: আগে tmp, তারপর rename, পুরনোটা .bak) ---------- */
function readDb() {
  for (const f of [dataFile(), dataFile() + '.bak']) {
    try { if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { /* পরেরটা চেষ্টা */ }
  }
  return null;
}
function writeDb(db) {
  fs.mkdirSync(path.dirname(dataFile()), { recursive: true });
  const tmp = dataFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db), 'utf8');
  if (fs.existsSync(dataFile())) fs.copyFileSync(dataFile(), dataFile() + '.bak');
  fs.renameSync(tmp, dataFile());
  /* নিজের লেখা — watcher যেন এটাকে বাইরের বদল ভেবে reload না করে। */
  suppressWatchUntil = Date.now() + 1500;
}

/* ---------- ব্যাকআপ ফাইল (.itcb = JSON + checksum) ---------- */
/* গোপন কিছু ভুল করে db.settings-এ ঢুকে গেলেও ব্যাকআপে যাবে না —
   টোকেন/কনফিগ কখনো .itcb ফাইলে থাকে না। */
const SECRET_SETTING_KEYS = ['token'];
function stripSecrets(data) {
  if (!data || typeof data !== 'object') return data;
  const copy = JSON.parse(JSON.stringify(data));
  if (copy.settings && typeof copy.settings === 'object') {
    for (const k of SECRET_SETTING_KEYS) delete copy.settings[k];
  }
  return copy;
}
function makeEnvelope(data) {
  const clean = stripSecrets(data);
  return JSON.stringify({ app: APP_ID, formatVersion: 1, createdAt: new Date().toISOString(), checksum: sha(JSON.stringify(clean)), data: clean }, null, 1);
}
function parseEnvelope(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error('ফাইলটি ব্যাকআপ ফাইল নয় বা নষ্ট হয়ে গেছে।'); }
  if (!o || (o.app !== APP_ID && o.app !== LEGACY_APP_ID) || !o.data) throw new Error('এটি এই অ্যাপের ব্যাকআপ ফাইল নয়।');
  if (sha(JSON.stringify(o.data)) !== o.checksum) throw new Error('ব্যাকআপ ফাইলটি অক্ষত নয় (checksum মেলেনি)। ফাইলটি পরিবর্তিত বা নষ্ট।');
  o.data = stripSecrets(o.data);
  return o;
}
function prune(prefix, keep) {
  try {
    const files = fs.readdirSync(backupDir()).filter(f => f.startsWith(prefix) && f.endsWith('.itcb')).sort().reverse();
    files.slice(keep).forEach(f => fs.unlinkSync(path.join(backupDir(), f)));
  } catch { /* উপেক্ষা */ }
}
function autoBackup(prefix, fixedName) {
  const db = readDb();
  if (!db || !(db.customers && (db.customers.length || (db.tx && db.tx.length) || (db.fund && db.fund.length)))) return null;
  fs.mkdirSync(backupDir(), { recursive: true });
  const name = fixedName || `${prefix}${stamp()}.itcb`;
  const file = path.join(backupDir(), name);
  fs.writeFileSync(file, makeEnvelope(db), 'utf8');
  prune(prefix, prefix === 'auto-' ? 30 : 15);
  return file;
}
function listBackups() {
  try {
    return fs.readdirSync(backupDir()).filter(f => f.endsWith('.itcb')).map(f => {
      const st = fs.statSync(path.join(backupDir(), f));
      return { name: f, path: path.join(backupDir(), f), size: st.size, mtime: st.mtimeMs };
    }).sort((a, b) => b.mtime - a.mtime);
  } catch { return []; }
}

/* ---------- IPC ---------- */
ipcMain.handle('db:load', () => ({ db: readDb(), dataPath: dataFile(), backupDir: backupDir() }));
ipcMain.handle('db:save', (_e, db) => { writeDb(db); return true; });

ipcMain.handle('backup:export', async (_e, db) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'ব্যাকআপ ফাইল সংরক্ষণ করুন',
    defaultPath: path.join(app.getPath('documents'), `Campaign-Management-Software-Backup_${stamp().slice(0, 10)}.itcb`),
    filters: [{ name: 'Campaign Management Software Backup', extensions: ['itcb'] }]
  });
  if (r.canceled || !r.filePath) return { canceled: true };
  fs.writeFileSync(r.filePath, makeEnvelope(db), 'utf8');
  return { ok: true, path: r.filePath };
});
ipcMain.handle('backup:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'ব্যাকআপ ফাইল বেছে নিন', properties: ['openFile'],
    filters: [{ name: 'Campaign Management Software Backup', extensions: ['itcb'] }]
  });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  try {
    const o = parseEnvelope(fs.readFileSync(r.filePaths[0], 'utf8'));
    return { ok: true, data: o.data, createdAt: o.createdAt, path: r.filePaths[0] };
  } catch (e) { return { error: e.message }; }
});
ipcMain.handle('backup:read', (_e, file) => {
  try {
    if (path.dirname(file) !== backupDir()) throw new Error('অনুমোদিত নয়');
    const o = parseEnvelope(fs.readFileSync(file, 'utf8'));
    return { ok: true, data: o.data, createdAt: o.createdAt };
  } catch (e) { return { error: e.message }; }
});
ipcMain.handle('backup:safety', () => autoBackup('before-change-'));
ipcMain.handle('backup:list', () => listBackups());
ipcMain.handle('backup:openFolder', () => { fs.mkdirSync(backupDir(), { recursive: true }); shell.openPath(backupDir()); return true; });

ipcMain.handle('import:xlsx', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'পুরনো Excel / Google Sheet ফাইল বেছে নিন', properties: ['openFile'],
    filters: [{ name: 'Excel', extensions: ['xlsx', 'xlsm'] }]
  });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  try { return { ok: true, sheets: readLegacy(r.filePaths[0]) }; }
  catch (e) { return { error: 'ফাইলটি পড়া যায়নি: ' + e.message }; }
});

ipcMain.handle('export:csv', async (_e, name, text) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'CSV সংরক্ষণ', defaultPath: path.join(app.getPath('documents'), name),
    filters: [{ name: 'CSV (Excel এ খোলে)', extensions: ['csv'] }]
  });
  if (r.canceled || !r.filePath) return { canceled: true };
  fs.writeFileSync(r.filePath, '﻿' + text, 'utf8'); // BOM: Excel এ বাংলা ঠিকমতো দেখাতে
  return { ok: true, path: r.filePath };
});

ipcMain.handle('wa:open', (_e, url) => {
  if (typeof url === 'string' && url.startsWith('https://wa.me/')) { shell.openExternal(url); return true; }
  return false;
});

/* ---------- ইন-অ্যাপ আপডেটার (v2.2.0 Phase E) — GitHub Releases ----------
   শুধু ব্যবহারকারী চাপ দিলেই (Settings → App update → Check) renderer
   GitHub API-তে চেক করে; ডাউনলোডও শুধু Download বোতামে। এই IPC শুধু
   ডাউনলোড + চালানো করে — কখনো নিজে থেকে নয়, কখনো রিস্টার্ট নয়।
   - URL শুধু GitHub-এর রিলিজ হোস্ট থেকেই নেওয়া হয় (github.com /
     objects.githubusercontent.com / release-assets.githubusercontent.com);
     অন্য কোনো হোস্টে যাওয়া হয় না। ফাইলের নাম শুধু basename, শুধু
     .exe/.apk — path traversal অসম্ভব।
   - GitHub asset URL redirect দেয় (objects.githubusercontent.com-এ) —
     ৫ বার পর্যন্ত redirect ধরা হয়। ডাউনলোড Downloads ফোল্ডারে যায়;
     NSIS ইনস্টলার পুরনো সংস্করণের ওপরে বসে, userData-র ডাটা থাকে।
   - ইনস্টলার চালানো শুধু shell.openPath — ব্যবহারকারী নিজে চালায়। */
const https = require('https');
const UPDATER_HOSTS = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'api.github.com']);
function updaterSafeName(name) {
  const base = path.basename(String(name || ''));
  if (!/^[A-Za-z0-9][A-Za-z0-9._\- ]*\.(exe|apk)$/i.test(base)) return null;
  return base;
}
function updaterDownload(url, filename, redirectsLeft) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error('bad update URL')); }
    if (u.protocol !== 'https:' || !UPDATER_HOSTS.has(u.hostname)) return reject(new Error('update URL host not allowed: ' + u.hostname));
    const safe = updaterSafeName(filename);
    if (!safe) return reject(new Error('bad update filename'));
    const dest = path.join(app.getPath('downloads'), safe);
    const req = https.get(u, { headers: { 'User-Agent': 'CM-Software-Updater' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        if ((redirectsLeft || 5) <= 0) return reject(new Error('too many redirects'));
        res.resume();
        return updaterDownload(res.headers.location, filename, (redirectsLeft || 5) - 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) return reject(new Error('download failed: HTTP ' + res.statusCode));
      const ws = fs.createWriteStream(dest);
      res.pipe(ws);
      ws.on('finish', () => ws.close(() => resolve(dest)));
      ws.on('error', e => reject(e));
      res.on('error', e => reject(e));
    });
    req.on('error', e => reject(e));
    req.setTimeout(120000, () => { try { req.destroy(new Error('download timed out')); } catch (e) {} });
  });
}
ipcMain.handle('updater:download', async (_e, url, filename) => {
  try { const p = await updaterDownload(url, filename, 5); return { ok: true, path: p }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('updater:open', async (_e, filePath) => {
  try {
    const dl = app.getPath('downloads');
    if (path.dirname(path.resolve(filePath)) !== dl) return { ok: false, error: 'file is not in Downloads' };
    const err = await shell.openPath(filePath);
    if (err) return { ok: false, error: err };
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

/* ---------- পেমেন্ট প্রুফ 📎 (v2.2.0 Phase B) — LOCAL-ONLY v1 ----------
   প্রুফ শুধু এই ডিভাইসে থাকে: userData/proofs/ ফোল্ডারে JPEG ফাইল।
   কখনো সিঙ্ক হয় না, কখনো db/backups-এ ঢোকে না। txId/proofId যাচাই
   করা হয় (path traversal অসম্ভব); data URL ছাড়া কিছুই লেখা হয় না। */
const proofsDir = () => path.join(app.getPath('userData'), 'proofs');
const PROOF_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const proofFile = (txId, proofId) => {
  if (!PROOF_ID_RE.test(txId || '') || !PROOF_ID_RE.test(proofId || '')) throw new Error('invalid proof id');
  return path.join(proofsDir(), txId + '_' + proofId + '.jpg');
};
ipcMain.handle('proof:list', (_e, txId) => {
  try {
    if (!PROOF_ID_RE.test(txId || '')) return [];
    fs.mkdirSync(proofsDir(), { recursive: true });
    return fs.readdirSync(proofsDir()).filter(f => f.startsWith(txId + '_') && f.endsWith('.jpg')).map(f => {
      const st = fs.statSync(path.join(proofsDir(), f));
      return { id: f.slice(txId.length + 1, -4), name: f, size: st.size, mtime: st.mtimeMs };
    }).sort((a, b) => a.mtime - b.mtime);
  } catch { return []; }
});
ipcMain.handle('proof:get', (_e, txId, proofId) => {
  try {
    const buf = fs.readFileSync(proofFile(txId, proofId));
    return { ok: true, dataUrl: 'data:image/jpeg;base64,' + buf.toString('base64') };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('proof:save', (_e, txId, dataUrl) => {
  try {
    if (!PROOF_ID_RE.test(txId || '')) throw new Error('invalid tx id');
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw new Error('proof must be a JPEG data URL');
    const buf = Buffer.from(m[1], 'base64');
    if (!buf.length || buf.length > 2 * 1024 * 1024) throw new Error('proof too large');
    const proofId = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    fs.mkdirSync(proofsDir(), { recursive: true });
    fs.writeFileSync(proofFile(txId, proofId), buf);
    return { ok: true, id: proofId };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('proof:delete', (_e, txId, proofId) => {
  try { fs.unlinkSync(proofFile(txId, proofId)); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message }; }
});

/* ---------- লোকাল MCP সার্ভার 🤖 (v2.2.0 Phase D) — Muse-only, opt-in ----------
   stdio ONLY — কোনো TCP/HTTP নয়। দুইভাবে চলে:
   (ক) ব্যবহারকারীর নিজের Muse সরাসরি চালায়: node mcp-server.js
       (Settings → MCP-তে দেখানো কমান্ড + data dir)।
   (খ) এই অ্যাপ fork() করে চালায় — শুধু Settings-এ চালু করলে। এই
       ইনস্ট্যান্সের stdio-তে বাইরের কোনো ক্লায়েন্ট থাকে না; এর কাজ
       স্ট্যাটাস দেখানো আর লেখা মূল প্রসেসের সারি (queue) দিয়ে নেওয়া।
   লেখার হাতবদল (renderer যেন MCP-র লেখা চুপচাপ মুছে না ফেলে):
   - Managed ইনস্ট্যান্স IPC-তে {type:'mcp-write'} পাঠায় → main
     সারিবদ্ধভাবে (একটার পর একটা) data.json-এ লেখে + audit.log-এ যোগ
     করে → {type:'mcp-write-result'} ফেরত দেয় → renderer-কে জানায়।
   - Standalone ইনস্ট্যান্স নিজে atomic লেখে; নিচের file watcher
     data.json-এর বদল ধরে renderer-কে 'db:external-change' পাঠায়।
   main-এর নিজের লেখা (db:save) watcher-কে দমন করা হয়
   (suppressWatchUntil) — নইলে নিজের লেখাতেই reload হতো। */
const mcpServerFile = () => app.isPackaged
  ? path.join(process.resourcesPath, 'app.asar.unpacked', 'mcp-server.js')
  : path.join(app.getAppPath(), 'mcp-server.js');
const auditLogFile = () => path.join(app.getPath('userData'), 'audit.log');
const screenStateFile = () => path.join(app.getPath('userData'), 'screen-state.json');
let mcpChild = null, mcpStatus = 'stopped', mcpLastError = '', mcpWriteChain = Promise.resolve();
let suppressWatchUntil = 0;
function mcpConnectionDetails() {
  return {
    mcpServers: {
      'cm-software': {
        command: 'node',
        args: [mcpServerFile()],
        env: { CMSDB_MCP_DATA_DIR: app.getPath('userData') }
      }
    }
  };
}
function appendAuditLog(entry) {
  try { fs.mkdirSync(path.dirname(auditLogFile()), { recursive: true }); fs.appendFileSync(auditLogFile(), JSON.stringify(entry) + '\n', 'utf8'); } catch (e) { /* উপেক্ষা */ }
}
function readAuditTail(n) {
  try {
    const lines = fs.readFileSync(auditLogFile(), 'utf8').split('\n').filter(l => l.trim());
    return lines.slice(-n).map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
  } catch (e) { return []; }
}
function notifyRendererExternalChange() {
  if (win && !win.isDestroyed()) { try { win.webContents.send('db:external-change'); } catch (e) { /* উপেক্ষা */ } }
}
/* v2.2.2 — MCP command channel (go_to_view / get_screen_image)।
   Managed MCP instance: IPC {type:'mcp-command'} → {type:'mcp-command-result'}।
   Standalone instance: ফাইল-জোড়া mcp-cmd-request.json /
   mcp-cmd-response.json (userData) — নিচে watchFile দেখে। দুটোই একই
   handleMcpCommand() দিয়ে যায় — একটাই কোড পথ, একটাই validation।
   অ্যাপ না চললে স্পষ্ট error ফেরে, কখনো crash নয়। */
const MCP_VIEWS = ['dashboard', 'customers', 'tx', 'fund', 'reports', 'settings'];
const mcpCmdRequestFile = () => path.join(app.getPath('userData'), 'mcp-cmd-request.json');
const mcpCmdResponseFile = () => path.join(app.getPath('userData'), 'mcp-cmd-response.json');
let mcpCmdLastId = null;
async function handleMcpCommand(cmd) {
  if (!cmd || typeof cmd !== 'object') return { ok: false, error: 'bad command' };
  if (cmd.type === 'goto') {
    if (!MCP_VIEWS.includes(cmd.view)) return { ok: false, error: 'unknown view: ' + String(cmd.view) + ' (allowed: ' + MCP_VIEWS.join(', ') + ')' };
    if (!win || win.isDestroyed()) return { ok: false, error: 'app window is not open right now' };
    try { win.webContents.send('mcp:navigate', cmd.view); } catch (e) { return { ok: false, error: e.message }; }
    /* renderer-কে view বদলাতে + আবার render করতে একটু সময় দিন। */
    await new Promise(r => setTimeout(r, 700));
    return { ok: true, view: cmd.view };
  }
  if (cmd.type === 'shot') {
    if (!win || win.isDestroyed()) return { ok: false, error: 'app window is not open right now' };
    try {
      const img = await win.webContents.capturePage();
      return { ok: true, dataUrl: img.toDataURL() };
    } catch (e) { return { ok: false, error: e.message }; }
  }
  return { ok: false, error: 'unknown command: ' + String(cmd.type) };
}
function writeMcpCmdResponse(res) {
  try { fs.writeFileSync(mcpCmdResponseFile(), JSON.stringify(res), 'utf8'); } catch (e) { /* উপেক্ষা */ }
}
function startMcp() {
  if (mcpChild) return { running: true, status: mcpStatus };
  const serverPath = mcpServerFile();
  if (!fs.existsSync(serverPath)) {
    mcpStatus = 'error'; mcpLastError = 'mcp-server.js not found: ' + serverPath;
    return { running: false, status: mcpStatus, error: mcpLastError };
  }
  try {
    mcpChild = fork(serverPath, [], {
      env: { ...process.env, CMSDB_MCP_DATA_DIR: app.getPath('userData'), CMSDB_MCP_MANAGED: '1' },
      stdio: ['pipe', 'pipe', 'pipe', 'ipc'], silent: true
    });
    mcpStatus = 'running'; mcpLastError = '';
    /* stdout/stderr পাইপ — কেউ না পড়লে ভরে গিয়ে child আটকে যেত;
       এখানে শুধু ফেলে দেওয়া হয় (stderr ডিবাগের জন্য console-এ)। */
    if (mcpChild.stdout) mcpChild.stdout.on('data', () => {});
    if (mcpChild.stderr) mcpChild.stderr.on('data', d => { try { console.error('[mcp]', String(d).slice(0, 500)); } catch (e) {} });
    mcpChild.on('message', msg => {
      if (!msg || typeof msg !== 'object') return;
      /* v2.2.2: MCP command (go_to_view / get_screen_image) — একই
         handleMcpCommand; ফল IPC দিয়ে ফেরত। */
      if (msg.type === 'mcp-command') {
        handleMcpCommand(msg.cmd).then(res => {
          if (mcpChild) { try { mcpChild.send({ type: 'mcp-command-result', id: msg.id, ...res }); } catch (e) {} }
        }).catch(e => {
          if (mcpChild) { try { mcpChild.send({ type: 'mcp-command-result', id: msg.id, ok: false, error: e.message }); } catch (e2) {} }
        });
        return;
      }
      if (msg.type !== 'mcp-write' || !msg.db) return;
      /* লেখার সারি: একটার পর একটা — দুই লেখা কখনো একসঙ্গে নয়। */
      mcpWriteChain = mcpWriteChain.then(() => {
        try {
          suppressWatchUntil = Date.now() + 1500;
          writeDb(msg.db);
          if (msg.audit) appendAuditLog(msg.audit);
          if (mcpChild) { try { mcpChild.send({ type: 'mcp-write-result', id: msg.id, ok: true }); } catch (e) {} }
          notifyRendererExternalChange();
        } catch (e) {
          if (mcpChild) { try { mcpChild.send({ type: 'mcp-write-result', id: msg.id, ok: false, error: e.message }); } catch (_) {} }
        }
      }).catch(() => { /* সারি কখনো ভাঙবে না */ });
    });
    mcpChild.on('exit', (code, signal) => {
      if (mcpChild) { mcpChild = null; mcpStatus = 'stopped'; mcpLastError = code ? ('exited with code ' + code) : ''; }
    });
    mcpChild.on('error', e => { mcpStatus = 'error'; mcpLastError = e.message; });
    return { running: true, status: mcpStatus };
  } catch (e) {
    mcpStatus = 'error'; mcpLastError = e.message;
    return { running: false, status: mcpStatus, error: mcpLastError };
  }
}
function stopMcp() {
  if (mcpChild) { try { mcpChild.kill('SIGTERM'); } catch (e) {} mcpChild = null; }
  mcpStatus = 'stopped'; mcpLastError = '';
  return { running: false, status: mcpStatus };
}
ipcMain.handle('mcp:status', () => {
  let enabled = false;
  try { const d = readDb(); enabled = !!(d && d.settings && d.settings.mcpEnabled); } catch (e) { /* উপেক্ষা */ }
  return {
    enabled, running: !!mcpChild, status: mcpStatus, error: mcpLastError,
    serverPath: mcpServerFile(), serverExists: fs.existsSync(mcpServerFile()),
    dataDir: app.getPath('userData')
  };
});
ipcMain.handle('mcp:setEnabled', (_e, enabled) => (enabled ? startMcp() : stopMcp()));
ipcMain.handle('mcp:connection', () => mcpConnectionDetails());
ipcMain.handle('mcp:audit', () => readAuditTail(50));
/* v2.3.0 Phase 1 — সাধারণ অডিট লগ (Q3): renderer-এর audit() এখান দিয়ে
   একই audit.log ফাইলে লেখে (MCP এন্ট্রিও একই ফাইলে) — একটাই লগ।
   শুধু ৪টি ফিল্ড রাখা হয় (ts/device/action/summary), বাকি কিছু ফেলে
   দেওয়া হয় — গোপন কিছু কখনো লগে ঢুকতে পারবে না। */
function sanitizeAuditEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const s = v => String(v == null ? '' : v).replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  const ts = typeof entry.ts === 'string' && entry.ts ? entry.ts.slice(0, 32) : new Date().toISOString();
  return { ts, device: s(entry.device).slice(0, 64), action: s(entry.action).slice(0, 64), summary: s(entry.summary).slice(0, 500) };
}
ipcMain.handle('audit:append', (_e, entry) => { const clean = sanitizeAuditEntry(entry); if (clean) appendAuditLog(clean); return { ok: true }; });
ipcMain.handle('audit:list', (_e, n) => readAuditTail(Number(n) > 0 ? Math.min(Number(n), 200) : 100));
/* Delete-all-data-ই একমাত্র মুছে ফেলা — লগের ফাইলটাও খালি করা হয়। */
ipcMain.handle('audit:clear', () => { try { fs.writeFileSync(auditLogFile(), '', 'utf8'); } catch (e) { /* উপেক্ষা */ } return { ok: true }; });
/* Renderer তার বর্তমান পর্দার অবস্থা জানায় (get_screen_state টুলের
   জন্য) — শুধু view/counts/ব্যালেন্স সারাংশ; কোনো গোপন কিছু নয়, আর
   64 KB-র বেশি হলে ফেলে দেওয়া হয়। */
/* v2.3.0 Phase 3b (D1) — "Mumax-কে দেখাও": স্ক্রিনশটের জন্য MCP
   get_screen_image-এর একই handleMcpCommand({type:'shot'}) পথ —
   win.webContents.capturePage() — দ্বিতীয় কোনো স্ক্রিনশট পথ
   বানানো হয়নি। */
ipcMain.handle('screen:capture', async () => handleMcpCommand({ type: 'shot' }));
let screenStateTimer = null;
ipcMain.handle('screen:report', (_e, state) => {
  if (!state || typeof state !== 'object') return false;
  clearTimeout(screenStateTimer);
  screenStateTimer = setTimeout(() => {
    try {
      const s = JSON.stringify(state);
      if (s.length > 64 * 1024) return;
      fs.mkdirSync(path.dirname(screenStateFile()), { recursive: true });
      fs.writeFileSync(screenStateFile(), s, 'utf8');
    } catch (e) { /* উপেক্ষা */ }
  }, 400);
  return true;
});

/* ---------- লোকাল স্ট্যাটিক সার্ভার (v2.4.0, PC Google লগইন) ----------
   Firebase-এর signInWithPopup শুধু http/https (বা chrome-extension)
   origin থেকে চলে — file:// থেকে নয়। PC Google লগইন দুটো কারণে
   ব্যর্থ হতো:
   (১) CSP-তে apis.google.com ছিল না বলে SDK-র gapi স্ক্রিপ্ট লোড
       হতো না → auth/internal-error, পপ-আপ খোলার আগেই;
   (২) file:// origin Firebase-এর authorized-domains যাচাইয়ে পড়ে →
       auth/unauthorized-domain।
   তাই PC-তে অ্যাপটি এখন loopback-এ (http://localhost:<port>/)
   পরিবেশন করা হয় — localhost Firebase-এর ডিফল্ট authorized
   domain-এ আছে, তাই Google পপ-আপ চলে। সার্ভার শুধু 127.0.0.1-এ
   বাঁধা, শুধু src/ ফোল্ডারের ফাইল দেয় (path traversal বন্ধ), আর
   চালু না হলে আগের loadFile-এ ফেরা হয় (Google লগইন ছাড়া অ্যাপ
   তখনো চলে)। */
const SRC_DIR = path.join(__dirname, 'src');
const LOCAL_MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
function startLocalServer() {
  return new Promise(resolve => {
    try {
      const http = require('http');
      const server = http.createServer((req, res) => {
        try {
          if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
          const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
          const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
          const file = path.normalize(path.join(SRC_DIR, rel));
          if (!file.startsWith(SRC_DIR + path.sep)) { res.writeHead(403); res.end(); return; }
          fs.readFile(file, (err, data) => {
            if (err) { res.writeHead(404); res.end(); return; }
            res.writeHead(200, { 'Content-Type': LOCAL_MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
            res.end(req.method === 'HEAD' ? undefined : data);
          });
        } catch (e) { try { res.writeHead(500); res.end(); } catch (_) { /* ignore */ } }
      });
      server.on('error', () => resolve(null));
      server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    } catch (e) { resolve(null); }
  });
}

/* ---------- উইন্ডো ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 1100, minHeight: 680,
    backgroundColor: '#eef1fb', title: DISPLAY_NAME, show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false
    }
  });
  Menu.setApplicationMenu(null);
  /* v2.3.3 (D): PC-তে রাইট-ক্লিক মেনু — Electron ডিফল্টে কোনো মেনু দেয়
     না (আগে রাইট-ক্লিকে কিছুই আসত না)। শুধু টেক্সট-এডিটিং অ্যাকশন
     (Undo/Redo/Cut/Copy/Paste/Select All); কোনটা চালু থাকবে তা
     params.editFlags-ই ঠিক করে। এডিট করা যায় না এমন জায়গায় সিলেক্ট
     করা টেক্সট থাকলেও Copy দেখায়। লেবেলগুলো OS-স্ট্যান্ডার্ড ইংরেজি
     (Cut/Copy/Paste…) — এগুলো অ্যাপের অনুবাদ-কপি নয়, সব ডেস্কটপ
     অ্যাপেই একই লেবেল থাকে। */
  win.webContents.on('context-menu', (event, params) => {
    const f = params.editFlags || {};
    const items = [];
    if (f.canUndo) items.push({ label: 'Undo', click: () => win.webContents.undo() });
    if (f.canRedo) items.push({ label: 'Redo', click: () => win.webContents.redo() });
    if (items.length) items.push({ type: 'separator' });
    if (f.canCut) items.push({ label: 'Cut', click: () => win.webContents.cut() });
    if (f.canCopy || (params.selectionText || '').trim()) items.push({ label: 'Copy', click: () => win.webContents.copy() });
    if (f.canPaste) items.push({ label: 'Paste', click: () => win.webContents.paste() });
    if (f.canSelectAll) {
      if (items.length) items.push({ type: 'separator' });
      items.push({ label: 'Select All', click: () => win.webContents.selectAll() });
    }
    if (!items.length) return;
    Menu.buildFromTemplate(items).popup({ window: win });
  });
  /* v2.4.0: localhost-এ পরিবেশন — file:// থেকে Firebase পপ-আপ চলে
     না (উপরে দেখুন)। সার্ভার না চললে loadFile ফলব্যাক (অ্যাপ খোলে,
     শুধু PC Google লগইন কাজ করবে না)। */
  startLocalServer().then(port => {
    if (port) win.loadURL('http://localhost:' + port + '/index.html');
    else win.loadFile(path.join(__dirname, 'src', 'index.html'));
  });
  win.once('ready-to-show', () => win.show());
  // বাইরের কোনো লিংক অ্যাপের ভেতরে খুলবে না — ব্যতিক্রম শুধু Firebase
  // Google সাইন-ইনের পপ-আপ (v2.3.0 Google লগইন ঠিক করা): signInWithPopup
  // window.open দিয়ে auth handler খোলে; আগের deny-all-এ সেই উইন্ডোই
  // খুলত না বলে Google বোতাম চাপলেই এরর আসত। শুধু
  // https://*.firebaseapp.com/__/auth/handler খুলতে দেওয়া হয় — অন্য
  // কোনো সাইটের পপ-আপ আগের মতোই বন্ধ। পপ-আপ উইন্ডোতে Node/preload
  // নেই (Google-এর পেজে অ্যাপের ব্রিজ যাবে না), শুধু ওয়েব কনটেন্ট।
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (u.protocol === 'https:' && u.hostname.endsWith('.firebaseapp.com') && u.pathname.startsWith('/__/auth/handler')) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 500, height: 640, autoHideMenuBar: true, show: true,
            webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, spellcheck: false }
          }
        };
      }
    } catch (e) { /* ভুল URL — নিচে deny */ }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', e => e.preventDefault());
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  migrateLegacyData();
  // দিনে একবার স্বয়ংক্রিয় ব্যাকআপ (চালুর সময়) – একই দিনে ফাইল overwrite হয়
  try { autoBackup('auto-', `auto-${stamp().slice(0, 10)}.itcb`); } catch { /* উপেক্ষা */ }
  /* v2.2.0 Phase D: বাইরের লেখা (standalone MCP সার্ভার) ধরা — data.json
     বদলালে renderer-কে জানানো হয়, সে আবার লোড করে। polling (watchFile)
     ব্যবহার করা হয়েছে, কারণ atomic লেখা (tmp → rename) fs.watch-কে
     কিছু প্ল্যাটফর্মে থামিয়ে দেয়। নিজের লেখা দমন করা হয়। */
  try {
    fs.watchFile(dataFile(), { interval: 1000, persistent: false }, (curr, prev) => {
      if (!curr || !prev || curr.mtimeMs === prev.mtimeMs) return;
      if (Date.now() < suppressWatchUntil) return;
      notifyRendererExternalChange();
    });
  } catch (e) { /* উপেক্ষা — watcher ছাড়াই চলবে */ }
  /* v2.2.2: standalone MCP সার্ভারের কমান্ড ফাইল (go_to_view /
     get_screen_image) — নতুন id এলে handleMcpCommand চালিয়ে response
     ফাইলে ফল লেখা হয়। চালুর সময় আগের ফাইলের id দেখে নেওয়া হয়, যাতে
     পুরনো request আবার চালানো না হয়। */
  try {
    try { const o = JSON.parse(fs.readFileSync(mcpCmdRequestFile(), 'utf8')); if (o && o.id) mcpCmdLastId = o.id; } catch (e) { /* ফাইল নেই — ঠিক আছে */ }
    fs.watchFile(mcpCmdRequestFile(), { interval: 500, persistent: false }, () => {
      let req = null;
      try { req = JSON.parse(fs.readFileSync(mcpCmdRequestFile(), 'utf8')); } catch (e) { return; }
      if (!req || !req.id || req.id === mcpCmdLastId) return;
      mcpCmdLastId = req.id;
      handleMcpCommand(req).then(res => writeMcpCmdResponse({ id: req.id, ...res }))
        .catch(e => writeMcpCmdResponse({ id: req.id, ok: false, error: e.message }));
    });
  } catch (e) { /* উপেক্ষা — command channel ছাড়াই চলবে */ }
  /* MCP চালু থাকলে (Settings-এ আগে চালু করা) সার্ভার fork করা হয়। */
  try { const db0 = readDb(); if (db0 && db0.settings && db0.settings.mcpEnabled) startMcp(); } catch (e) { /* উপেক্ষা */ }
  createWindow();
});
app.on('before-quit', () => { stopMcp(); try { autoBackup('auto-', `auto-${stamp().slice(0, 10)}.itcb`); } catch { /* উপেক্ষা */ } });
app.on('window-all-closed', () => app.quit());
