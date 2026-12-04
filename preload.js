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
  getGithubConfig: () => call('github:getConfig'),
  setGithubConfig: cfg => call('github:setConfig', cfg)
});
