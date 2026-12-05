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
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => win.show());
  // বাইরের কোনো লিংক অ্যাপের ভেতরে খুলবে না
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  migrateLegacyData();
  // দিনে একবার স্বয়ংক্রিয় ব্যাকআপ (চালুর সময়) – একই দিনে ফাইল overwrite হয়
  try { autoBackup('auto-', `auto-${stamp().slice(0, 10)}.itcb`); } catch { /* উপেক্ষা */ }
  createWindow();
});
app.on('before-quit', () => { try { autoBackup('auto-', `auto-${stamp().slice(0, 10)}.itcb`); } catch { /* উপেক্ষা */ } });
app.on('window-all-closed', () => app.quit());
