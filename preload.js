'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('api', {
  load: () => call('db:load'),
  save: db => call('db:save', db),
  exportBackup: db => call('backup:export', db),
  pickBackup: () => call('backup:pick'),
  readBackup: f => call('backup:read', f),
  safetyBackup: () => call('backup:safety'),
  listBackups: () => call('backup:list'),
  openBackupFolder: () => call('backup:openFolder'),
  openWhatsApp: url => call('wa:open', url),
  /* v2.5.5 — বাইরের লিংক (শুধু GitHub রিলিজ পাতা) সিস্টেম ব্রাউজারে খোলা */
  openExternal: url => call('open:external', url),
  /* v2.5.5 — PC Google লগইন, সিস্টেম ব্রাউজারে (Firebase handler) */
  authBrowserLogin: () => call('auth:browser-login'),
  authBrowserLoginCancel: () => call('auth:browser-login-cancel'),
  /* v2.2.0 Phase E — ইন-অ্যাপ আপডেটার (GitHub Releases, on-demand only) */
  updater: {
    download: (url, filename) => call('updater:download', url, filename),
    open: filePath => call('updater:open', filePath),
    /* v2.5.1 — PC ডাউনলোড প্রগ্রেস: main 'updater:progress' ইভেন্ট পাঠায় */
    onProgress: cb => ipcRenderer.on('updater:progress', (_e, p) => { try { cb(p); } catch (e) {} })
  },
  /* v2.5.7 (item 6) — আসল PDF রসিদ/ইনভয়েস (PC printToPDF) */
  printPdf: (html, filename) => call('pdf:print', html, filename),
  proofs: {
    list: txId => call('proof:list', txId),
    get: (txId, proofId) => call('proof:get', txId, proofId),
    save: (txId, dataUrl) => call('proof:save', txId, dataUrl),
    del: (txId, proofId) => call('proof:delete', txId, proofId)
  },
  /* v2.3.0 Phase 1 — সাধারণ অডিট লগ (Q3): renderer-এর audit() এই
     ব্রিজ দিয়ে main-এর audit.log ফাইলে লেখে। */
  audit: {
    append: entry => call('audit:append', entry),
    list: n => call('audit:list', n),
    clear: () => call('audit:clear')
  },
  screen: {
    /* v2.3.0 Phase 3b (D1) — "Mumax-কে দেখাও": বর্তমান উইন্ডোর
       স্ক্রিনশট (main-এ handleScreenCommand-এর capturePage পথ) */
    capture: () => call('screen:capture')
  },
  onExternalChange: cb => ipcRenderer.on('db:external-change', () => { try { cb(); } catch (e) {} })
});
