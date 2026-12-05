'use strict';
/* Campaign Management Software by Digi Bhai — local MCP server (v2.2.2 Phase D)
   Muse-only, OPT-IN, OFF BY DEFAULT. stdio transport ONLY (newline-delimited
   JSON-RPC 2.0, MCP-style) — no TCP port, no HTTP server, never listens on
   any socket. Runnable two ways:
     1. Directly by the user's own Muse:  node mcp-server.js
        (command + data dir shown in the app's Settings → MCP section).
     2. Spawned by Electron main.js (fork, env CMSDB_MCP_MANAGED=1) when the
        user enables MCP in Settings — this instance has no external client
        on its stdio; it exists so the app can show status and so its writes
        go through the main process (see below).
   DATA: reads/writes the LOCAL data.json only (the same file main.js owns).
   NEVER talks to Firestore or Firebase directly; the renderer's normal sync
   carries MCP-made changes to the cloud afterwards. Every tool call re-reads
   data.json fresh (no in-memory cache), and every write is atomic
   (tmp → rename, previous copy kept as .bak — same as main.js), so a
   standalone instance and the app can both write safely.
   WRITE HANDOFF (no silent overwrite of MCP writes):
     - Standalone mode: write data.json atomically + append audit.log.
       main.js watches data.json and tells the renderer to reload.
     - Managed mode (Electron fork): the new db + audit entry are sent to
       the main process over the fork IPC channel ({type:'mcp-write'}); the
       main process applies them through its own in-process write queue and
       replies ({type:'mcp-write-result'}), then notifies the renderer to
       reload. If the IPC channel is missing, it falls back to a direct
       atomic write (same as standalone).
   COMMAND CHANNEL (v2.2.2 — go_to_view / get_screen_image): commands that
   need the live app window go through main.js:
     - Managed mode: IPC {type:'mcp-command'} → {type:'mcp-command-result'}.
     - Standalone mode: a file pair mcp-cmd-request.json /
       mcp-cmd-response.json in the data dir; main.js watches the request
       file and writes the response. If the app is not running, the call
       times out with a clear error — never a crash.
   FUND IS MANUAL ALWAYS: there is no fund tool, no fund write, and no fund
   read beyond the per-client balance summary inside get_client_spend.
   update_setting refuses baseRate, anything fund-related, and deletes.
   NO SECRETS: no tool output ever contains Firebase config, tokens, Meta
   secrets or passwords — outputs pass through sanitizeOutput() and the
   unit test asserts it (test/mcp.test.js). */
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const Core = require('./src/core.js');
const SpendImport = require('./src/spend-import.js'); /* v2.3.1 — তারিখ-সহ খরচের নির্ধারিত লেখা (applyDatedSpend) */

const APP_NAME = 'Campaign Management Software by Digi Bhai';
const SERVER_NAME = 'cm-software-mcp';
const SERVER_VERSION = '2.3.3';
const PROTOCOL_VERSION = '2024-11-05';
const SECRET_KEY_RE = /apiKey|api_key|authToken|idToken|refreshToken|accessToken|password|passwd|secret|privateKey|firebase|firestore|metaSecret/i;
const WRITE_TIMEOUT_MS = 10000;

/* ---------- data dir ---------- */
function defaultUserDataDir() {
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), APP_NAME);
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', APP_NAME);
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), APP_NAME);
}
function resolveDataDir() {
  if (process.env.CMSDB_MCP_DATA_DIR) return process.env.CMSDB_MCP_DATA_DIR;
  if (process.env.CMSDB_USERDATA) return process.env.CMSDB_USERDATA;
  return defaultUserDataDir();
}
const dataFile = dir => path.join(dir, 'data.json');
const auditFile = dir => path.join(dir, 'audit.log');
const screenStateFile = dir => path.join(dir, 'screen-state.json');

/* ---------- db read/write (atomic, mirrors main.js) ---------- */
function readDb(dir) {
  for (const f of [dataFile(dir), dataFile(dir) + '.bak']) {
    try { if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { /* next */ }
  }
  return null;
}
function writeDbAtomic(dir, db) {
  fs.mkdirSync(dir, { recursive: true });
  const tmp = dataFile(dir) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db), 'utf8');
  if (fs.existsSync(dataFile(dir))) fs.copyFileSync(dataFile(dir), dataFile(dir) + '.bak');
  fs.renameSync(tmp, dataFile(dir));
}

/* ---------- audit log (MCP writes only, append-only JSONL) ---------- */
function appendAudit(dir, entry) {
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(auditFile(dir), JSON.stringify(entry) + '\n', 'utf8');
}
function readAudit(dir, n) {
  try {
    const lines = fs.readFileSync(auditFile(dir), 'utf8').split('\n').filter(l => l.trim());
    return lines.slice(-n).map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
  } catch (e) { return []; }
}

/* ---------- secrets guard ---------- */
function sanitizeOutput(value) {
  if (Array.isArray(value)) return value.map(sanitizeOutput);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY_RE.test(k)) continue;
      out[k] = sanitizeOutput(v);
    }
    return out;
  }
  return value;
}
function assertNoSecrets(value) {
  const s = JSON.stringify(value);
  const m = /"[^"]*(apiKey|api_key|authToken|idToken|refreshToken|accessToken|password|passwd|secret|privateKey|firebase|firestore)[^"]*"\s*:/i.exec(s);
  if (m) throw new Error('refusing to return output containing a secret-like field: ' + m[0].slice(0, 60));
}

const r2 = n => Math.round((+n || 0) * 100) / 100;

/* ---------- customer lookup ---------- */
function findCustomer(db, args) {
  const id = String(args.customerId || '').trim();
  const code = String(args.code || '').trim();
  const name = String(args.name || '').trim();
  if (id) {
    const c = db.customers.find(x => x.id === id);
    if (c) return c;
    throw toolError('customer not found for id: ' + id);
  }
  if (code) {
    const c = db.customers.find(x => (x.code || '').toLowerCase() === code.toLowerCase());
    if (c) return c;
    throw toolError('customer not found for code: ' + code);
  }
  if (name) {
    const low = name.toLowerCase();
    const exact = db.customers.filter(x => (x.name || '').toLowerCase() === low);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) throw toolError('multiple customers named "' + name + '": ' + exact.map(x => x.code).join(', ') + ' — use code instead');
    const partial = db.customers.filter(x => (x.name || '').toLowerCase().includes(low));
    if (partial.length === 1) return partial[0];
    if (partial.length > 1) throw toolError('multiple customers match "' + name + '": ' + partial.map(x => x.code + ' ' + x.name).join('; ') + ' — use code instead');
    throw toolError('customer not found for name: ' + name);
  }
  return null;
}
function customerBalance(db, c) {
  const s = Core.customerSummary(db, c);
  return {
    code: c.code, name: c.name, page: c.page || '', phone: c.phone || '',
    transactions: s.count, receivedUsd: r2(s.received), usedUsd: r2(s.used),
    remainingUsd: r2(s.remaining), dueBdt: r2(s.dueBdt), status: s.status
  };
}
function markOutbox(db, type, id) {
  if (!db.syncMeta || !Array.isArray(db.syncMeta.outbox)) return;
  db.syncMeta.outbox = db.syncMeta.outbox.filter(o => !(o.type === type && o.id === id));
  db.syncMeta.outbox.push({ type, id, updatedAt: new Date().toISOString() });
}

/* ---------- tool errors ---------- */
function toolError(message, extra) {
  const e = new Error(message);
  e.isToolError = true;
  if (extra) e.extra = extra;
  return e;
}

/* ---------- tools ---------- */
const TOOLS = [
  {
    name: 'get_client_spend',
    description: 'Per-client ad spend and remaining balance. Give a customer id, code (CUST-xxx) or name for one client, or all:true (or nothing) for every client with balances.',
    inputSchema: {
      type: 'object',
      properties: {
        customerId: { type: 'string', description: 'Internal customer id' },
        code: { type: 'string', description: 'Customer code, e.g. CUST-001' },
        name: { type: 'string', description: 'Customer name (exact, or unique partial match)' },
        all: { type: 'boolean', description: 'List all customers with balances' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'add_daily_spend',
    description: 'Add daily ad spend ($) to a transaction. Uses the customer\'s latest Running transaction unless transactionId is given. date is YYYY-MM-DD (default: today). Idempotent per date: the same date + amount twice is a no-op (duplicate:true); a changed amount for the same date updates by the difference only — so a repeated cycle, or MCP + Firestore writing the same day\'s spend, never double-counts. Amount must be > 0 and not exceed the remaining balance (plus a tiny tolerance) unless allowOverspend:true is passed explicitly.',
    inputSchema: {
      type: 'object',
      properties: {
        customerId: { type: 'string' },
        code: { type: 'string', description: 'Customer code, e.g. CUST-001' },
        name: { type: 'string', description: 'Customer name' },
        transactionId: { type: 'string', description: 'Transaction id; defaults to the latest Running transaction' },
        amount: { type: 'number', description: 'Spend in USD, must be > 0' },
        date: { type: 'string', description: 'Spend date YYYY-MM-DD; default today' },
        allowOverspend: { type: 'boolean', description: 'Allow spend past the remaining balance (creates a Due). Default false.' }
      },
      required: ['amount'],
      additionalProperties: false
    }
  },
  {
    name: 'add_customer',
    description: 'Add a new customer. Name is required; page name and phone as dictated. Assigns the next CUST-xxx code automatically.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Customer name (required)' },
        page: { type: 'string', description: 'Facebook Page name' },
        phone: { type: 'string', description: 'Phone number' }
      },
      required: ['name'],
      additionalProperties: false
    }
  },
  {
    name: 'get_screen_state',
    description: 'READ-ONLY: the app\'s current view/route and a summary of what is visible (counts, selected customer, balances). Returns state only — never screenshots, never secrets.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'get_app_state',
    description: 'READ-ONLY: full snapshot of the app — current view, ALL settings, fund summary, per-customer balances, sync status, this device, WhatsApp templates, MCP status. No secrets, ever.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'get_screen_image',
    description: 'A screenshot of the app\'s current window as an image, so you can SEE the layout and the page. Needs the app open on this PC (managed instances ask the main process directly; standalone servers ask the app through a local file). Returns a clear error — never a crash — when the app is not running.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'go_to_view',
    description: 'Switch the app to a named view: dashboard, customers, tx, fund, reports, settings. Returns the new view plus a short state summary.',
    inputSchema: {
      type: 'object',
      properties: { view: { type: 'string', description: 'One of: dashboard, customers, tx, fund, reports, settings' } },
      required: ['view'],
      additionalProperties: false
    }
  },
  {
    name: 'update_setting',
    description: 'Change SAFE settings only, inside {settings: {...}}: language (bn/en), theme (light/dark/system), lowBalanceUsd, lowFundUsd, marginPct (0-99), ownerName, and the 7 WhatsApp templates (update/due/paused/lowbalance/complete/payment/started). NEVER allowed: baseRate (dollar rate), anything fund-related, mcpEnabled, or deletes — those stay hand-only in the app. Every change is audit-logged and carried by the next normal sync.',
    inputSchema: {
      type: 'object',
      properties: {
        settings: {
          type: 'object',
          properties: {
            language: { type: 'string' },
            theme: { type: 'string' },
            lowBalanceUsd: { type: 'number' },
            lowFundUsd: { type: 'number' },
            marginPct: { type: 'number' },
            ownerName: { type: 'string' },
            templates: {
              type: 'object',
              properties: {
                update: { type: 'string' }, due: { type: 'string' }, paused: { type: 'string' },
                lowbalance: { type: 'string' }, complete: { type: 'string' }, payment: { type: 'string' }, started: { type: 'string' }
              },
              additionalProperties: false
            }
          },
          additionalProperties: false
        }
      },
      required: ['settings'],
      additionalProperties: false
    }
  }
];

/* Persist a mutated db + audit entry.
   Managed mode: via the main process IPC queue (with direct-write fallback).
   Standalone mode: atomic write + audit append, directly. */
let writeSeq = 0;
const pendingWrites = new Map();
function persistDb(dir, db, auditEntry) {
  const managed = process.env.CMSDB_MCP_MANAGED === '1' && typeof process.send === 'function';
  if (!managed) {
    writeDbAtomic(dir, db);
    if (auditEntry) appendAudit(dir, auditEntry);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const id = 'w' + (++writeSeq) + '-' + Date.now().toString(36);
    const timer = setTimeout(() => {
      pendingWrites.delete(id);
      // IPC reply never came (main busy/gone) — fall back to a direct
      // atomic write so the user's spend is not lost silently.
      try {
        writeDbAtomic(dir, db);
        if (auditEntry) appendAudit(dir, auditEntry);
        resolve();
      } catch (e) { reject(e); }
    }, WRITE_TIMEOUT_MS);
    pendingWrites.set(id, { resolve, reject, timer, dir, db, auditEntry });
    try {
      process.send({ type: 'mcp-write', id, db, audit: auditEntry || null });
    } catch (e) {
      clearTimeout(timer);
      pendingWrites.delete(id);
      try {
        writeDbAtomic(dir, db);
        if (auditEntry) appendAudit(dir, auditEntry);
        resolve();
      } catch (e2) { reject(e2); }
    }
  });
}
function handleIpcWriteResult(msg) {
  if (!msg || msg.type !== 'mcp-write-result' || !pendingWrites.has(msg.id)) return;
  const p = pendingWrites.get(msg.id);
  pendingWrites.delete(msg.id);
  clearTimeout(p.timer);
  if (msg.ok) p.resolve();
  else {
    try {
      writeDbAtomic(p.dir, p.db);
      if (p.auditEntry) appendAudit(p.dir, p.auditEntry);
      p.resolve();
    } catch (e) { p.reject(new Error(msg.error || e.message)); }
  }
}

/* ---------- command channel (v2.2.2 — go_to_view / get_screen_image) ----------
   Commands that need the live app window go through Electron main.js
   (main.js handleMcpCommand): managed mode via fork IPC, standalone mode
   via the mcp-cmd-request.json / mcp-cmd-response.json file pair in the
   data dir. A command the app never answers times out with a clear
   error — the server never crashes and never hangs the client. */
const CMD_TIMEOUT_MS = +(process.env.CMSDB_MCP_CMD_TIMEOUT_MS || 10000);
const cmdRequestFile = dir => path.join(dir, 'mcp-cmd-request.json');
const cmdResponseFile = dir => path.join(dir, 'mcp-cmd-response.json');
let cmdSeq = 0;
const pendingCmds = new Map();
function requestCommand(dir, cmd) {
  const managed = process.env.CMSDB_MCP_MANAGED === '1' && typeof process.send === 'function';
  const id = 'c' + (++cmdSeq) + '-' + Date.now().toString(36);
  if (managed) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingCmds.delete(id);
        reject(toolError('the app did not answer the command in ' + (CMD_TIMEOUT_MS / 1000) + 's — it may be busy or the window may be closed'));
      }, CMD_TIMEOUT_MS);
      pendingCmds.set(id, { resolve, reject, timer });
      try { process.send({ type: 'mcp-command', id, cmd }); }
      catch (e) {
        clearTimeout(timer);
        pendingCmds.delete(id);
        reject(toolError('could not reach the app: ' + e.message));
      }
    });
  }
  return new Promise((resolve, reject) => {
    const req = { id, ...cmd, ts: new Date().toISOString() };
    try {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = cmdRequestFile(dir) + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(req), 'utf8');
      fs.renameSync(tmp, cmdRequestFile(dir));
    } catch (e) { return reject(toolError('could not write the command request: ' + e.message)); }
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > CMD_TIMEOUT_MS) {
        clearInterval(timer);
        try { fs.unlinkSync(cmdRequestFile(dir)); } catch (e) { /* উপেক্ষা */ }
        return reject(toolError('the app did not answer in ' + (CMD_TIMEOUT_MS / 1000) + 's — open the app on this PC (with MCP enabled in Settings) and try again'));
      }
      let res = null;
      try { res = JSON.parse(fs.readFileSync(cmdResponseFile(dir), 'utf8')); } catch (e) { return; }
      if (!res || res.id !== id) return;
      clearInterval(timer);
      try { fs.unlinkSync(cmdRequestFile(dir)); } catch (e) { /* উপেক্ষা */ }
      try { fs.unlinkSync(cmdResponseFile(dir)); } catch (e) { /* উপেক্ষা */ }
      if (res.ok) resolve(res);
      else reject(toolError(res.error || 'command failed'));
    }, 250);
  });
}
function handleIpcCmdResult(msg) {
  if (!msg || msg.type !== 'mcp-command-result' || !pendingCmds.has(msg.id)) return;
  const p = pendingCmds.get(msg.id);
  pendingCmds.delete(msg.id);
  clearTimeout(p.timer);
  if (msg.ok) p.resolve(msg);
  else p.reject(toolError(msg.error || 'command failed'));
}

/* ---------- update_setting rules (v2.2.2 — safe settings only) ---------- */
const MCP_VIEWS = ['dashboard', 'customers', 'tx', 'fund', 'reports', 'settings'];
const TEMPLATE_KEYS = ['update', 'due', 'paused', 'lowbalance', 'complete', 'payment', 'started']; /* v2.3.0 Phase 3 (W1): 7th template — campaign started */
const SETTING_VALIDATORS = {
  language: v => (v === 'bn' || v === 'en') ? v : null,
  theme: v => (['light', 'dark', 'system'].includes(v)) ? v : null,
  lowBalanceUsd: v => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= 10000) ? v : null,
  lowFundUsd: v => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= 100000) ? v : null,
  marginPct: v => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= 99) ? v : null,
  ownerName: v => (typeof v === 'string' && v.trim().length > 0 && v.trim().length <= 100) ? v.trim() : null
};
const FORBIDDEN_SETTINGS = {
  baseRate: 'the dollar rate (baseRate) can only be changed by hand in the app — never via MCP',
  mcpEnabled: 'MCP itself cannot be switched on or off through MCP',
  deviceName: 'device name is set by hand in the app',
  token: 'secrets are never handled through MCP'
};
function forbiddenSettingReason(key) {
  if (FORBIDDEN_SETTINGS[key]) return key + ' — ' + FORBIDDEN_SETTINGS[key];
  if (/fund/i.test(key)) return key + ' — fund can only be changed by hand in the app — never via MCP';
  if (/token|secret|password|apiKey/i.test(key)) return key + ' — secrets are never handled through MCP';
  return key + ' — not an allowed setting';
}

function readScreenState(dir) {
  try {
    const raw = fs.readFileSync(screenStateFile(dir), 'utf8');
    const st = JSON.parse(raw);
    if (!st || typeof st !== 'object') return null;
    return st;
  } catch (e) { return null; }
}

/* Tool implementations. Each receives (dir, args) and returns a plain
   result object (already sanitized); writes persist + audit. */
async function callTool(dir, name, args) {
  args = (args && typeof args === 'object' && !Array.isArray(args)) ? args : {};
  const db = Core.ensure(readDb(dir));
  const now = new Date().toISOString();
  const source = process.env.CMSDB_MCP_MANAGED === '1' ? 'mcp-managed' : 'mcp-standalone';

  if (name === 'get_client_spend') {
    const c = findCustomer(db, args);
    const list = c ? [c] : db.customers.slice().sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')));
    const out = { customers: list.map(x => customerBalance(db, x)) };
    assertNoSecrets(out);
    return sanitizeOutput(out);
  }

  if (name === 'add_daily_spend') {
    const amount = Math.round((+args.amount || 0) * 100) / 100;
    if (!isFinite(amount) || amount <= 0) throw toolError('amount must be a number greater than 0 (got: ' + JSON.stringify(args.amount) + ')');
    /* v2.3.1 — তারিখ: বৈধ YYYY-MM-DD হলে সেটাই, না হলে আজ (লোকাল)।
       নির্ধারিত পরিচয় {date, source:'mcp'} — একই দিনের খরচ দুইবার
       লেখা হলেও (চক্র আবার চললে, বা Firestore মোডেও লেখা হলে)
       টাকা দুইবার যোগ হয় না; অঙ্ক বদলালে শুধু পার্থক্যটুকু যোগ হয়। */
    const date = (typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date)) ? args.date : Core.todayISO();
    const c = findCustomer(db, args);
    if (!c) throw toolError('add_daily_spend needs a customer: pass customerId, code or name');
    let tx = null;
    if (args.transactionId) {
      tx = db.tx.find(t => t.id === String(args.transactionId));
      if (!tx) throw toolError('transaction not found: ' + args.transactionId);
      if (tx.customerId !== c.id) throw toolError('transaction ' + args.transactionId + ' does not belong to customer ' + c.code);
    } else {
      const running = db.tx.filter(t => t.customerId === c.id && t.status === 'Running')
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      tx = running[0] || null;
      if (!tx) throw toolError('customer ' + c.code + ' (' + c.name + ') has no Running transaction — add a transaction in the app first, then add spend to it');
    }
    const before = Core.calcTx(tx);
    /* ওভারস্পেন্ড যাচাই পার্থক্যের (delta) ওপর — আগের এন্ট্রি থাকলে
       পুরো অঙ্ক নয়, শুধু বাড়তি অংশটুকু বাকির সঙ্গে মেলানো হয়।
       ডুপ্লিকেট (delta ০) হলে কিছুই লেখা হয় না — সফলভাবে ফেরে। */
    const prevEntry = (tx.spendLog || []).find(e => e && e.date === date && String(e.source || '') === 'mcp');
    const prevAmt = prevEntry ? (+prevEntry.amount || 0) : 0;
    const delta = Math.round((amount - prevAmt) * 100) / 100;
    if (delta === 0 && prevEntry) {
      const dup = sanitizeOutput({
        customer: { code: c.code, name: c.name },
        transactionId: tx.id, date: date, amountAddedUsd: 0,
        usedUsd: r2(before.used), remainingUsd: r2(before.remaining),
        status: before.status, dueBdt: r2(Math.max(0, -before.remaining) * Core.customerRate(db.settings)),
        overspend: before.remaining < -Core.EPS, duplicate: true
      });
      assertNoSecrets(dup);
      return dup;
    }
    if (delta > before.remaining + Core.EPS && !args.allowOverspend) {
      throw toolError(
        'spend $' + r2(delta).toFixed(2) + ' for ' + date + ' exceeds the remaining balance $' + r2(before.remaining).toFixed(2) +
        ' for ' + c.code + ' (' + c.name + '). Pass allowOverspend:true to record it anyway (it will create a Due).',
        { code: 'overspend', customerCode: c.code, transactionId: tx.id, amount: r2(delta), remainingUsd: r2(before.remaining) }
      );
    }
    const applied = SpendImport.applyDatedSpend(tx, date, amount, 'mcp');
    if (!applied.applied) throw toolError('could not record spend for ' + date + ' (invalid date or amount)');
    tx.updatedAt = now;
    markOutbox(db, 'tx', tx.id);
    const after = Core.calcTx(tx);
    const result = sanitizeOutput({
      customer: { code: c.code, name: c.name },
      transactionId: tx.id, date: date, amountAddedUsd: r2(applied.delta),
      usedUsd: r2(after.used), remainingUsd: r2(after.remaining),
      status: after.status, dueBdt: r2(Math.max(0, -after.remaining) * Core.customerRate(db.settings)),
      overspend: after.remaining < -Core.EPS, duplicate: false
    });
    assertNoSecrets(result);
    await persistDb(dir, db, {
      ts: now, tool: name, source,
      args: { customerCode: c.code, transactionId: tx.id, date: date, amount: r2(amount), allowOverspend: !!args.allowOverspend },
      result: { usedUsd: result.usedUsd, remainingUsd: result.remainingUsd, status: result.status }
    });
    return result;
  }

  if (name === 'add_customer') {
    const custName = String(args.name || '').trim();
    if (!custName) throw toolError('add_customer needs a name');
    const dup = db.customers.find(x => (x.name || '').toLowerCase() === custName.toLowerCase());
    if (dup) throw toolError('a customer named "' + custName + '" already exists (' + dup.code + ') — use that customer instead of adding a duplicate', { code: 'duplicate', existingCode: dup.code });
    const nc = {
      id: Core.uid(), code: Core.nextCustId(db), name: custName,
      page: String(args.page || '').trim(), phone: String(args.phone || '').trim()
    };
    db.customers.push(nc);
    markOutbox(db, 'customers', nc.id);
    const result = sanitizeOutput({ code: nc.code, id: nc.id, name: nc.name, page: nc.page, phone: nc.phone });
    assertNoSecrets(result);
    await persistDb(dir, db, {
      ts: now, tool: name, source,
      args: { code: nc.code, name: nc.name, page: nc.page, phone: nc.phone },
      result: { code: nc.code }
    });
    return result;
  }

  if (name === 'get_screen_state') {
    const st = readScreenState(dir);
    if (!st) {
      const out = { appOpen: false, view: null, note: 'app is not reporting its screen state right now (app closed, or MCP was just enabled — open the app and it will report)' };
      assertNoSecrets(out);
      return sanitizeOutput(out);
    }
    const out = sanitizeOutput({
      appOpen: true, view: st.view || null, viewLabel: st.viewLabel || null,
      selectedCustomer: st.selectedCustomer || null,
      counts: st.counts || {}, balances: st.balances || {},
      updatedAt: st.updatedAt || null,
      stale: st.updatedAt ? (Date.now() - new Date(st.updatedAt).getTime() > 10 * 60 * 1000) : true
    });
    assertNoSecrets(out);
    return out;
  }

  if (name === 'get_app_state') {
    const st = readScreenState(dir);
    const s = db.settings || {};
    /* Settings-এর কপি: token-জাতীয় কোনো কি থাকলে (থাকার কথা নয়)
       সেটা বাদ দেওয়া হয় — sanitizeOutput-এর দ্বিতীয় স্তর। */
    const settingsCopy = {};
    for (const [k, v] of Object.entries(s)) {
      if (SECRET_KEY_RE.test(k) || /token/i.test(k)) continue;
      settingsCopy[k] = (k === 'templates' && v && typeof v === 'object') ? { ...v } : v;
    }
    const f = Core.fundSummary(db);
    const m = db.syncMeta || {};
    const outbox = Array.isArray(m.outbox) ? m.outbox.length : 0;
    /* সিঙ্ক অবস্থা — কখনো ভুয়া "synced" নয়: synced শুধু যখন একটি
       সিঙ্ক চক্র আসলেই শেষ হয়েছে (lastSyncAt আছে) আর outbox খালি। */
    let syncState;
    if (outbox > 0) syncState = 'pending-' + outbox;
    else if (!m.lastSyncAt) syncState = 'never-synced';
    else syncState = 'synced';
    const out = {
      appOpen: !!st,
      view: st ? (st.view || null) : null,
      viewLabel: st ? (st.viewLabel || null) : null,
      screenStateStale: st ? (st.updatedAt ? (Date.now() - new Date(st.updatedAt).getTime() > 10 * 60 * 1000) : true) : true,
      settings: settingsCopy,
      fund: { loaded: r2(f.loaded), cost: r2(f.cost), used: r2(f.used), remaining: r2(f.remaining), avgRate: r2(f.avgRate), low: !!f.low },
      customers: db.customers.slice().sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''))).map(x => customerBalance(db, x)),
      sync: {
        state: syncState, lastSyncAt: m.lastSyncAt || null, lastPulledAt: m.lastPulledAt || null,
        outboxCount: outbox, deviceId: m.deviceId || null,
        note: 'from local data.json only — "synced" means a cycle completed here with an empty outbox, not a live check'
      },
      devices: { thisDevice: { id: m.deviceId || null, name: s.deviceName || '' }, cloudList: 'the full devices list lives in the cloud — see Settings → Devices in the app' },
      templates: { ...(s.templates || {}) },
      mcp: { enabled: !!s.mcpEnabled, mode: source, serverVersion: SERVER_VERSION, tools: TOOLS.length }
    };
    assertNoSecrets(out);
    return sanitizeOutput(out);
  }

  if (name === 'get_screen_image') {
    const res = await requestCommand(dir, { type: 'shot' });
    const dataUrl = res.dataUrl || '';
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!m) throw toolError('the app returned a screenshot in an unexpected format');
    /* Image content — handleRequest এটাকে MCP image content হিসেবে
       ফেরায় (নিচে দেখুন); সরাসরি callTool করলে এই marker-ই ফেরে। */
    return { __mcpImage: { data: m[1], mimeType: 'image/png' } };
  }

  if (name === 'go_to_view') {
    const view = String(args.view || '').trim();
    if (!MCP_VIEWS.includes(view)) throw toolError('unknown view: "' + view + '" — allowed: ' + MCP_VIEWS.join(', '));
    const res = await requestCommand(dir, { type: 'goto', view });
    const f = Core.fundSummary(db);
    const out = sanitizeOutput({
      view: res.view || view,
      summary: {
        customers: db.customers.length, transactions: db.tx.length,
        runningTransactions: db.tx.filter(x => x.status === 'Running').length,
        fundRemainingUsd: r2(f.remaining)
      }
    });
    assertNoSecrets(out);
    return out;
  }

  if (name === 'update_setting') {
    const incoming = args.settings;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw toolError('update_setting needs a {settings: {...}} object');
    const keys = Object.keys(incoming);
    if (!keys.length) throw toolError('update_setting: nothing to change — pass settings to update');
    const rejected = keys.filter(k => !(k in SETTING_VALIDATORS) && k !== 'templates');
    if (rejected.length) {
      throw toolError('refused to change: ' + rejected.map(forbiddenSettingReason).join('; '), { rejected });
    }
    const changes = {};
    for (const k of keys) {
      if (k === 'templates') {
        const tpls = incoming.templates;
        if (!tpls || typeof tpls !== 'object' || Array.isArray(tpls)) throw toolError('templates must be an object of template texts');
        const bad = Object.keys(tpls).filter(x => !TEMPLATE_KEYS.includes(x));
        if (bad.length) throw toolError('unknown template(s): ' + bad.join(', ') + ' — allowed: ' + TEMPLATE_KEYS.join(', '));
        const applied = {};
        for (const [tk, tv] of Object.entries(tpls)) {
          if (typeof tv !== 'string' || !tv.trim() || tv.length > 1000) throw toolError('template "' + tk + '" must be text of 1–1000 characters');
          applied[tk] = tv;
        }
        changes.templates = applied;
        continue;
      }
      const v = SETTING_VALIDATORS[k](incoming[k]);
      if (v === null || v === undefined) throw toolError('invalid value for "' + k + '": ' + JSON.stringify(incoming[k]));
      changes[k] = v;
    }
    if (!db.settings.templates) db.settings.templates = {};
    for (const [k, v] of Object.entries(changes)) {
      if (k === 'templates') {
        for (const [tk, tv] of Object.entries(v)) db.settings.templates[tk] = tv;
      } else {
        db.settings[k] = v;
      }
    }
    /* সিঙ্ক: trySync সফল চক্রে db.settings হুবহু push করে (app.js),
       তাই outbox-এ কিছু যোগ করতে হয় না — বরং যোগ করা যাবে না:
       pruneOutbox() outbox type-কে array collection ধরে নেয়, আর
       'settings' type দিলে সেটা crash করবে। */
    const result = sanitizeOutput({
      changed: changes,
      settings: {
        language: db.settings.language, theme: db.settings.theme,
        lowBalanceUsd: db.settings.lowBalanceUsd, lowFundUsd: db.settings.lowFundUsd,
        marginPct: db.settings.marginPct, ownerName: db.settings.ownerName
      }
    });
    assertNoSecrets(result);
    await persistDb(dir, db, {
      ts: now, tool: name, source,
      args: { changed: changes },
      result: { changed: Object.keys(changes) }
    });
    return result;
  }

  throw toolError('unknown tool: ' + name);
}

/* ---------- JSON-RPC 2.0 over stdio ---------- */
function rpcError(id, code, message, data) {
  const e = { jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } };
  if (data !== undefined) e.error.data = data;
  return e;
}
function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}
function toolResultText(result) {
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: false };
}
function toolErrorText(err) {
  const payload = { error: err.message };
  if (err.extra) payload.details = err.extra;
  return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], isError: true };
}

async function handleRequest(dir, msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return rpcError(null, -32600, 'Invalid Request: expected a JSON-RPC object');
  }
  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return rpcError(msg.id === undefined ? null : msg.id, -32600, 'Invalid Request: missing jsonrpc "2.0" or method');
  }
  const isNotification = msg.id === undefined;
  const id = msg.id === undefined ? null : msg.id;

  switch (msg.method) {
    case 'initialize': {
      const clientVersion = (msg.params && msg.params.protocolVersion) || PROTOCOL_VERSION;
      return rpcResult(id, {
        protocolVersion: clientVersion,
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION }
      });
    }
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null; // notification: no reply
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, { tools: TOOLS });
    case 'tools/call': {
      const params = msg.params || {};
      const toolName = params.name;
      if (typeof toolName !== 'string' || !toolName) return rpcError(id, -32602, 'Invalid params: tools/call needs a tool name');
      if (!TOOLS.some(t => t.name === toolName)) return rpcError(id, -32602, 'Unknown tool: ' + toolName);
      try {
        const result = await callTool(dir, toolName, params.arguments || {});
        /* v2.2.2: get_screen_image returns MCP image content, not text. */
        if (result && result.__mcpImage) {
          return rpcResult(id, { content: [{ type: 'image', data: result.__mcpImage.data, mimeType: result.__mcpImage.mimeType }], isError: false });
        }
        return rpcResult(id, toolResultText(result));
      } catch (e) {
        if (e && e.isToolError) return rpcResult(id, toolErrorText(e));
        return rpcError(id, -32603, 'Internal error: ' + (e && e.message ? e.message : String(e)));
      }
    }
    default:
      if (isNotification) return null;
      return rpcError(id, -32601, 'Method not found: ' + msg.method);
  }
}

function startServer() {
  const dir = resolveDataDir();
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  if (typeof process.send === 'function') process.on('message', msg => { handleIpcWriteResult(msg); handleIpcCmdResult(msg); });
  rl.on('line', line => {
    (async () => {
      if (!line.trim()) return;
      let msg;
      try { msg = JSON.parse(line); } catch (e) {
        process.stdout.write(JSON.stringify(rpcError(null, -32700, 'Parse error: ' + e.message)) + '\n');
        return;
      }
      let res;
      try { res = await handleRequest(dir, msg); } catch (e) {
        res = rpcError(msg && msg.id !== undefined ? msg.id : null, -32603, 'Internal error: ' + (e && e.message ? e.message : String(e)));
      }
      if (res) process.stdout.write(JSON.stringify(res) + '\n');
    })().catch(e => {
      // Never crash on a bad line: report and keep serving.
      try { process.stdout.write(JSON.stringify(rpcError(null, -32603, 'Internal error: ' + (e && e.message ? e.message : String(e)))) + '\n'); } catch (_) { /* ignore */ }
      process.stderr.write('mcp-server error: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    });
  });
  rl.on('close', () => process.exit(0));
  process.on('SIGTERM', () => process.exit(0));
  process.on('SIGINT', () => process.exit(0));
}

if (require.main === module) startServer();

module.exports = {
  SERVER_NAME, SERVER_VERSION, PROTOCOL_VERSION, TOOLS,
  MCP_VIEWS, TEMPLATE_KEYS, SETTING_VALIDATORS,
  resolveDataDir, readDb, writeDbAtomic, appendAudit, readAudit,
  sanitizeOutput, assertNoSecrets, callTool, handleRequest, findCustomer,
  customerBalance, readScreenState, requestCommand, startServer
};
