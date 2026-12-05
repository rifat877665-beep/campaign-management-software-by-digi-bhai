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
  importXlsx: () => call('import:xlsx'),
  exportCsv: (name, text) => call('export:csv', name, text),
  openWhatsApp: url => call('wa:open', url),
  /* v2.2.0 Phase E — ইন-অ্যাপ আপডেটার (GitHub Releases, on-demand only) */
  updater: {
    download: (url, filename) => call('updater:download', url, filename),
    open: filePath => call('updater:open', filePath)
  },
  proofs: {
    list: txId => call('proof:list', txId),
    get: (txId, proofId) => call('proof:get', txId, proofId),
    save: (txId, dataUrl) => call('proof:save', txId, dataUrl),
    del: (txId, proofId) => call('proof:delete', txId, proofId)
  },
  /* v2.2.0 Phase D — লোকাল MCP সার্ভার (Muse-only, opt-in, PC only) */
  mcp: {
    status: () => call('mcp:status'),
    setEnabled: on => call('mcp:setEnabled', !!on),
    connection: () => call('mcp:connection'),
    audit: () => call('mcp:audit'),
    /* v2.2.2 — MCP go_to_view: main থেকে mcp:navigate এলে ভিউ বদলানো */
    onNavigate: cb => ipcRenderer.on('mcp:navigate', (_e, v) => { try { cb(v); } catch (e) {} })
  },
  /* v2.3.0 Phase 1 — সাধারণ অডিট লগ (Q3): renderer-এর audit() এই
     ব্রিজ দিয়ে main-এর audit.log ফাইলে লেখে (MCP-র মতোই)। */
  audit: {
    append: entry => call('audit:append', entry),
    list: n => call('audit:list', n),
    clear: () => call('audit:clear')
  },
  screen: {
    report: state => call('screen:report', state),
    /* v2.3.0 Phase 3b (D1) — "Mumax-কে দেখাও": বর্তমান উইন্ডোর
       স্ক্রিনশট (main-এ MCP get_screen_image-এর একই capturePage পথ) */
    capture: () => call('screen:capture')
  },
  onExternalChange: cb => ipcRenderer.on('db:external-change', () => { try { cb(); } catch (e) {} })
});
