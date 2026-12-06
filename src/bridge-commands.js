'use strict';
/* Campaign Management Software by Digi Bhai — Drive bridge commands (v2.4.0)
   দুইদিকের Drive সংযোগের কমান্ড: Mumax "CM Software" Drive ফোল্ডারে
   cmd-<id>.json ফাইল লেখে, অ্যাপ সেটা পড়ে চালায়, cmd-<id>.result.json
   ফাইলে ফল লেখে। এই ফাইলটাই একমাত্র সত্য (single source of truth):
   - v2.4.4-এ MCP সার্ভার (mcp-server.js) তুলে দেওয়া হয়েছে — এখন
     শুধু Drive bridge (app.js) এই মডিউল ব্যবহার করে। খরচের
     নির্ধারিত পরিচয় {date, source:'mcp'} আগের মতোই আছে (পুরনো
     spendLog এন্ট্রির সঙ্গে dedup মিল রাখতে — নাম বদলালে পুরনো
     এন্ট্রি ডুপ্লিকেট ধরা পড়ত না)।
   - শুধু pure লজিক: কোনো DOM নেই, কোনো fetch নেই, কোনো Firebase নেই —
     Node (ইউনিট টেস্ট) আর renderer (app.js) দুই জায়গাতেই চলে। খরচ/
     কাস্টমার/সেটিংস বদলানো ফাংশনগুলো db-কে জায়গাতেই বদলায় (mutate)
     আর { result, changed, outbox } ফেরায় — সংরক্ষণ (Store.save /
     persistDb) আর অডিট ডাকার কাজ, তাই এই মডিউল নিজে কখনো লেখে না।
   - নিরাপত্তা: fund, baseRate, মুছে ফেলা — কোনো কমান্ডে নেই, কোনো
     validator-এ নেই। ভুল কমান্ড কখনো আংশিক চলে না — validate-এ
     আটকালে, বা execute-এ ব্যর্থ হলে, error কোডসহ result ফাইল লেখা
     হয়, অ্যাপ কখনো crash করে না। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BridgeCommands = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- কমান্ডের আকার ---------- */

  const COMMAND_KINDS = ['add_daily_spend', 'add_customer', 'update_setting', 'get_state'];
  const COMMAND_FILE_PREFIX = 'cmd-';
  const COMMAND_FILE_SUFFIX = '.json';
  const RESULT_FILE_SUFFIX = '.result.json';
  /* id: ছোট, অনন্য স্ট্রিং — অক্ষর/সংখ্যা/'-'/'_' ছাড়া আর কিছু নয়
     (ফাইলের নামেও বসে, তাই '/' বা '.' থাকা চলবে না)। */
  const COMMAND_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
  const MAX_EXECUTED_IDS = 200; /* চলা কমান্ডের id-র স্মৃতি — সর্বশেষ ২০০টি */
  /* খরচের নির্ধারিত পরিচয়: MCP-র মতোই source 'mcp' — একই দিনের
     একই অঙ্ক MCP দিয়ে লেখা হোক বা bridge দিয়ে, দুইবার যোগ হয় না। */
  const SPEND_SOURCE = 'mcp';

  function commandFileName(id) { return COMMAND_FILE_PREFIX + String(id) + COMMAND_FILE_SUFFIX; }
  function resultFileName(id) { return COMMAND_FILE_PREFIX + String(id) + RESULT_FILE_SUFFIX; }
  function isCommandFileName(name) {
    const n = String(name || '');
    return n.startsWith(COMMAND_FILE_PREFIX) && n.endsWith(COMMAND_FILE_SUFFIX) && !n.endsWith(RESULT_FILE_SUFFIX);
  }
  function isResultFileName(name) {
    const n = String(name || '');
    return n.startsWith(COMMAND_FILE_PREFIX) && n.endsWith(RESULT_FILE_SUFFIX);
  }
  function commandIdFromFileName(name) {
    const n = String(name || '');
    if (!isCommandFileName(n)) return null;
    return n.slice(COMMAND_FILE_PREFIX.length, -COMMAND_FILE_SUFFIX.length);
  }

  /* ---------- এরর (code + বার্তা — MCP-র toolError-এর মতো) ---------- */

  function bridgeError(code, message, extra) {
    const e = new Error(message);
    e.code = code;
    e.isBridgeError = true;
    if (extra) e.extra = extra;
    return e;
  }

  const r2 = n => Math.round((+n || 0) * 100) / 100;

  /* ---------- সেটিংসের allow-list (v2.2.2-এর নিয়ম — হুবহু) ----------
     নিরাপদ key ছাড়া আর কিছু কখনো বদলানো যায় না:
     baseRate (ডলার রেট), fund-সংক্রান্ত কিছু, mcpEnabled, deviceName,
     token/secret — সব নিষিদ্ধ। (v2.4.4-এ MCP তুলে দেওয়া হয়েছে —
     তালিকাটা এখন শুধু bridge-এর, নিয়ম আগের মতোই।) */
  const TEMPLATE_KEYS = ['update', 'due', 'paused', 'lowbalance', 'started']; /* v2.4.6: complete + payment তুলে দেওয়া হয়েছে (পাঠানোর পথ নেই) */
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

  /* settings অবজেক্ট যাচাই → { changes } (বদলানো মানগুলো), অথবা
     bridgeError throw। বার্তাগুলো আগের MCP update_setting-এর হুবহু —
     test/bridge-commands.test.js সেগুলোই আশা করে (v2.4.4-এ MCP
     তুলে দেওয়া হয়েছে, বার্তার শব্দ একই রাখা হয়েছে)। */
  function validateSettingsUpdate(incoming) {
    const keys = Object.keys(incoming);
    if (!keys.length) throw bridgeError('invalid-args', 'update_setting: nothing to change — pass settings to update');
    const rejected = keys.filter(k => !(k in SETTING_VALIDATORS) && k !== 'templates');
    if (rejected.length) {
      throw bridgeError('forbidden-setting', 'refused to change: ' + rejected.map(forbiddenSettingReason).join('; '), { rejected });
    }
    const changes = {};
    for (const k of keys) {
      if (k === 'templates') {
        const tpls = incoming.templates;
        if (!tpls || typeof tpls !== 'object' || Array.isArray(tpls)) throw bridgeError('invalid-args', 'templates must be an object of template texts');
        const bad = Object.keys(tpls).filter(x => !TEMPLATE_KEYS.includes(x));
        if (bad.length) throw bridgeError('invalid-args', 'unknown template(s): ' + bad.join(', ') + ' — allowed: ' + TEMPLATE_KEYS.join(', '));
        const applied = {};
        for (const [tk, tv] of Object.entries(tpls)) {
          if (typeof tv !== 'string' || !tv.trim() || tv.length > 1000) throw bridgeError('invalid-args', 'template "' + tk + '" must be text of 1–1000 characters');
          applied[tk] = tv;
        }
        changes.templates = applied;
        continue;
      }
      const v = SETTING_VALIDATORS[k](incoming[k]);
      if (v === null || v === undefined) throw bridgeError('invalid-setting-value', 'invalid value for "' + k + '": ' + JSON.stringify(incoming[k]));
      changes[k] = v;
    }
    return changes;
  }

  /* ---------- কমান্ড যাচাই (কঠোর — ফাইল পড়ার সময়) ---------- */

  function isRealDate(y, m, d) {
    if (!(y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  function isValidDateString(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    return !!m && isRealDate(+m[1], +m[2], +m[3]);
  }
  function unknownArgs(args, allowed) {
    return Object.keys(args).filter(k => !allowed.includes(k));
  }

  function validateSpendArgs(args) {
    const extra = unknownArgs(args, ['date', 'campaign', 'amount', 'allowOverspend']);
    if (extra.length) throw bridgeError('invalid-args', 'add_daily_spend: unknown arg(s): ' + extra.join(', '));
    if (typeof args.date !== 'string' || !isValidDateString(args.date)) throw bridgeError('invalid-date', 'add_daily_spend needs a valid date YYYY-MM-DD (got: ' + JSON.stringify(args.date) + ')');
    if (typeof args.campaign !== 'string' || !args.campaign.trim()) throw bridgeError('invalid-args', 'add_daily_spend needs a campaign (Page name)');
    if (args.campaign.trim().length > 200) throw bridgeError('invalid-args', 'add_daily_spend: campaign name is too long');
    if (typeof args.amount !== 'number' || !isFinite(args.amount) || args.amount <= 0) throw bridgeError('invalid-amount', 'amount must be a number greater than 0 (got: ' + JSON.stringify(args.amount) + ')');
    if (args.allowOverspend !== undefined && typeof args.allowOverspend !== 'boolean') throw bridgeError('invalid-args', 'allowOverspend must be true or false');
  }
  function validateCustomerArgs(args) {
    const extra = unknownArgs(args, ['name', 'page', 'phone']);
    if (extra.length) throw bridgeError('invalid-args', 'add_customer: unknown arg(s): ' + extra.join(', '));
    if (typeof args.name !== 'string' || !args.name.trim() || args.name.trim().length > 100) throw bridgeError('invalid-args', 'add_customer needs a name of 1–100 characters');
    if (args.page !== undefined && (typeof args.page !== 'string' || args.page.length > 200)) throw bridgeError('invalid-args', 'add_customer: page must be text of at most 200 characters');
    if (args.phone !== undefined && (typeof args.phone !== 'string' || args.phone.length > 30)) throw bridgeError('invalid-args', 'add_customer: phone must be text of at most 30 characters');
  }
  function validateUpdateSettingArgs(args) {
    const extra = unknownArgs(args, ['settings']);
    if (extra.length) throw bridgeError('invalid-args', 'update_setting: unknown arg(s): ' + extra.join(', '));
    if (!args.settings || typeof args.settings !== 'object' || Array.isArray(args.settings)) throw bridgeError('invalid-args', 'update_setting needs a {settings: {...}} object');
    validateSettingsUpdate(args.settings); /* নিষিদ্ধ key / ভুল মান এখানেই ধরা পড়ে */
  }

  /* কমান্ড অবজেক্ট যাচাই → সাধারণীকৃত কমান্ড (args ডিফল্ট {}),
     অথবা bridgeError throw। */
  function validateCommand(cmd) {
    if (!cmd || typeof cmd !== 'object' || Array.isArray(cmd)) throw bridgeError('not-an-object', 'command must be a JSON object');
    if (typeof cmd.id !== 'string' || !COMMAND_ID_RE.test(cmd.id)) throw bridgeError('invalid-id', 'command id must be a short string of letters, digits, "-" and "_" (got: ' + JSON.stringify(cmd.id) + ')');
    if (typeof cmd.kind !== 'string' || !COMMAND_KINDS.includes(cmd.kind)) throw bridgeError('unknown-kind', 'unknown command kind: ' + JSON.stringify(cmd.kind) + ' — allowed: ' + COMMAND_KINDS.join(', '));
    if (cmd.requestedBy !== undefined && cmd.requestedBy !== 'mumax') throw bridgeError('invalid-requested-by', 'requestedBy must be "mumax"');
    if (cmd.requestedAt !== undefined && (typeof cmd.requestedAt !== 'string' || Number.isNaN(Date.parse(cmd.requestedAt)))) throw bridgeError('invalid-args', 'requestedAt must be an ISO date string');
    const args = cmd.args === undefined ? {} : cmd.args;
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw bridgeError('invalid-args', 'args must be an object');
    switch (cmd.kind) {
      case 'add_daily_spend': validateSpendArgs(args); break;
      case 'add_customer': validateCustomerArgs(args); break;
      case 'update_setting': validateUpdateSettingArgs(args); break;
      case 'get_state':
        if (Object.keys(args).length) throw bridgeError('invalid-args', 'get_state takes no args');
        break;
    }
    return { id: cmd.id, kind: cmd.kind, args, requestedAt: cmd.requestedAt || null, requestedBy: cmd.requestedBy || 'mumax' };
  }

  /* ফাইলের টেক্সট → { ok:true, command } অথবা
     { ok:false, error:'<code>', message, command? } — কখনো throw নয়। */
  function parseCommandFile(text) {
    let raw;
    try { raw = JSON.parse(String(text)); }
    catch (e) { return { ok: false, error: 'malformed-json' }; }
    try {
      return { ok: true, command: validateCommand(raw) };
    } catch (e) {
      return {
        ok: false,
        error: (e && e.code) || 'invalid-args',
        message: (e && e.message) ? e.message : '',
        command: (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : null
      };
    }
  }

  /* ---------- result ফাইল ---------- */

  function buildResult(id, ok, payload, executedAt) {
    const at = executedAt || new Date().toISOString();
    if (ok) return { id: String(id), ok: true, result: payload, executedAt: at };
    const code = (payload && typeof payload === 'object' && payload.code) ? String(payload.code)
      : (typeof payload === 'string' ? payload : 'execution-failed');
    const out = { id: String(id), ok: false, error: code, executedAt: at };
    if (payload && typeof payload === 'object' && payload.message) out.message = String(payload.message);
    return out;
  }

  /* ---------- চলা id-র স্মৃতি (db.settings.bridgeExecutedIds) ---------- */

  function loadExecutedIds(settings) {
    const s = settings || {};
    if (!Array.isArray(s.bridgeExecutedIds)) return [];
    return s.bridgeExecutedIds.filter(x => typeof x === 'string').slice(-MAX_EXECUTED_IDS);
  }
  function recordExecutedId(ids, id) {
    const list = (Array.isArray(ids) ? ids.slice() : []).filter(x => typeof x === 'string');
    if (!list.includes(id)) list.push(id);
    return list.slice(-MAX_EXECUTED_IDS);
  }

  /* auto-refresh টগল: settings-এ না থাকলে (undefined) ডিফল্ট ON। */
  function isAutoRefreshEnabled(settings) {
    const s = settings || {};
    if (s.bridgeAutoRefresh === undefined) return true;
    return !!s.bridgeAutoRefresh;
  }

  /* ---------- খরচের লক্ষ্য খোঁজা (bridge: Page নামে) ---------- */

  function normPage(p) { return String(p == null ? '' : p).trim().toLowerCase(); }

  /* Bridge-এর resolver: campaign = কাস্টমারের Page নাম, হুবহু
     (case-insensitive, trim করা)। একাধিক কাস্টমারের একই Page হলে,
     বা Page না মিললে — আন্দাজে নয়, error। Running লেনদেন না থাকলে
     বানানো হয় না — error। */
  function resolveSpendCustomerByPage(db, args, deps) {
    const page = String((args && args.campaign) || '').trim();
    if (!page) throw bridgeError('invalid-args', 'add_daily_spend needs a campaign (Page name)');
    const matches = ((db && db.customers) || []).filter(c => normPage(c.page) === normPage(page));
    if (!matches.length) throw bridgeError('customer-not-found', 'no customer with Page "' + page + '"');
    if (matches.length > 1) throw bridgeError('multiple-customers', 'more than one customer has Page "' + page + '" — use a unique Page name');
    const c = matches[0];
    const tx = deps.SpendImport.findRunningTx(db, c.id);
    if (!tx) throw bridgeError('no-running-tx', 'customer ' + c.code + ' (' + c.name + ') has no Running transaction — add a transaction in the app first, then add spend to it');
    return { customer: c, tx };
  }

  /* ---------- কার্যকর করা (shared — MCP + bridge একই পথ) ----------
     deps: { Core, SpendImport, resolveSpendCustomer(db, args) -> { customer, tx }, nowISO }
     ফেরত: { result, changed, outbox } — changed=false মানে db-তে
     কিছু বদলায়নি (ডুপ্লিকেট খরচ), তবু result ফেরে। */

  function execAddDailySpend(db, args, deps) {
    const Core = deps.Core, SpendImport = deps.SpendImport;
    const amount = Math.round((+args.amount || 0) * 100) / 100;
    if (!isFinite(amount) || amount <= 0) throw bridgeError('invalid-amount', 'amount must be a number greater than 0 (got: ' + JSON.stringify(args.amount) + ')');
    /* MCP-র মতোই: বৈধ YYYY-MM-DD হলে সেটাই, না হলে আজ (লোকাল)।
       Bridge-এর validate আগেই বৈধ তারিখ চায়, তাই bridge পথে
       ডিফল্ট কখনো লাগে না — MCP পথে লাগে (সেখানে date ঐচ্ছিক)। */
    const date = (typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date)) ? args.date : Core.todayISO();
    const target = deps.resolveSpendCustomer(db, args);
    const c = target.customer, tx = target.tx;
    if (!c || !tx) throw bridgeError('invalid-args', 'add_daily_spend needs a customer with a Running transaction');
    const before = Core.calcTx(tx);
    /* নির্ধারিত পরিচয় {date, source:'mcp'} — একই দিনের খরচ দুইবার
       লেখা হলেও (চক্র আবার চললে, বা MCP + bridge দুই পথে লেখা হলে)
       টাকা দুইবার যোগ হয় না; অঙ্ক বদলালে শুধু পার্থক্যটুকু যোগ হয়। */
    const prevEntry = (tx.spendLog || []).find(e => e && e.date === date && String(e.source || '') === SPEND_SOURCE);
    const prevAmt = prevEntry ? (+prevEntry.amount || 0) : 0;
    const delta = Math.round((amount - prevAmt) * 100) / 100;
    if (delta === 0 && prevEntry) {
      return {
        result: {
          customer: { code: c.code, name: c.name },
          transactionId: tx.id, date: date, amountAddedUsd: 0,
          usedUsd: r2(before.used), remainingUsd: r2(before.remaining),
          status: before.status, dueBdt: r2(Math.max(0, -before.remaining) * Core.customerRate(db.settings)),
          overspend: before.remaining < -Core.EPS, duplicate: true
        },
        changed: false, outbox: []
      };
    }
    if (delta > before.remaining + Core.EPS && !args.allowOverspend) {
      throw bridgeError('overspend',
        'spend $' + r2(delta).toFixed(2) + ' for ' + date + ' exceeds the remaining balance $' + r2(before.remaining).toFixed(2) +
        ' for ' + c.code + ' (' + c.name + '). Pass allowOverspend:true to record it anyway (it will create a Due).',
        { code: 'overspend', customerCode: c.code, transactionId: tx.id, amount: r2(delta), remainingUsd: r2(before.remaining) });
    }
    const applied = SpendImport.applyDatedSpend(tx, date, amount, SPEND_SOURCE);
    if (!applied.applied) throw bridgeError('invalid-amount', 'could not record spend for ' + date + ' (invalid date or amount)');
    tx.updatedAt = deps.nowISO || new Date().toISOString();
    const after = Core.calcTx(tx);
    return {
      result: {
        customer: { code: c.code, name: c.name },
        transactionId: tx.id, date: date, amountAddedUsd: r2(applied.delta),
        usedUsd: r2(after.used), remainingUsd: r2(after.remaining),
        status: after.status, dueBdt: r2(Math.max(0, -after.remaining) * Core.customerRate(db.settings)),
        overspend: after.remaining < -Core.EPS, duplicate: false
      },
      changed: true, outbox: [{ type: 'tx', id: tx.id }]
    };
  }

  function execAddCustomer(db, args, deps) {
    const Core = deps.Core;
    const custName = String(args.name || '').trim();
    if (!custName) throw bridgeError('invalid-args', 'add_customer needs a name');
    const dup = (db.customers || []).find(x => (x.name || '').toLowerCase() === custName.toLowerCase());
    if (dup) throw bridgeError('duplicate-customer', 'a customer named "' + custName + '" already exists (' + dup.code + ') — use that customer instead of adding a duplicate', { code: 'duplicate', existingCode: dup.code });
    const nc = {
      id: Core.uid(), code: Core.nextCustId(db), name: custName,
      page: String(args.page || '').trim(), phone: String(args.phone || '').trim()
    };
    db.customers.push(nc);
    return {
      result: { code: nc.code, id: nc.id, name: nc.name, page: nc.page, phone: nc.phone },
      changed: true, outbox: [{ type: 'customers', id: nc.id }]
    };
  }

  function execUpdateSetting(db, settingsArg, deps) {
    const incoming = settingsArg;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw bridgeError('invalid-args', 'update_setting needs a {settings: {...}} object');
    const changes = validateSettingsUpdate(incoming);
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
       'settings' type দিলে সেটা crash করবে (MCP-র একই নিয়ম)। */
    return {
      result: {
        changed: changes,
        settings: {
          language: db.settings.language, theme: db.settings.theme,
          lowBalanceUsd: db.settings.lowBalanceUsd, lowFundUsd: db.settings.lowFundUsd,
          marginPct: db.settings.marginPct, ownerName: db.settings.ownerName
        }
      },
      changed: true, outbox: []
    };
  }

  /* যাচাই করা কমান্ড চালানো — kind অনুযায়ী dispatch। Bridge পথে
     parseCommandFile আগেই যাচাই করেছে; MCP পথে নিজের args আসে। */
  function executeCommand(db, command, deps) {
    if (!command || typeof command !== 'object' || Array.isArray(command)) throw bridgeError('not-an-object', 'command must be a JSON object');
    switch (command.kind) {
      case 'add_daily_spend': return execAddDailySpend(db, command.args || {}, deps);
      case 'add_customer': return execAddCustomer(db, command.args || {}, deps);
      case 'update_setting': return execUpdateSetting(db, (command.args || {}).settings, deps);
      case 'get_state':
        /* no-op — আসল state লেখা app.js-এর কাজ (refreshBridgeStateFile),
           এখানে শুধু ফল জানানো হয়। */
        return { result: { stateRefreshed: true }, changed: false, outbox: [] };
      default:
        throw bridgeError('unknown-kind', 'unknown command kind: ' + JSON.stringify(command.kind) + ' — allowed: ' + COMMAND_KINDS.join(', '));
    }
  }

  return {
    COMMAND_KINDS, COMMAND_FILE_PREFIX, COMMAND_FILE_SUFFIX, RESULT_FILE_SUFFIX,
    COMMAND_ID_RE, MAX_EXECUTED_IDS, SPEND_SOURCE,
    commandFileName, resultFileName, isCommandFileName, isResultFileName, commandIdFromFileName,
    bridgeError, TEMPLATE_KEYS, SETTING_VALIDATORS, FORBIDDEN_SETTINGS, forbiddenSettingReason,
    validateSettingsUpdate, validateCommand, parseCommandFile, buildResult,
    loadExecutedIds, recordExecutedId, isAutoRefreshEnabled,
    resolveSpendCustomerByPage,
    execAddDailySpend, execAddCustomer, execUpdateSetting, executeCommand
  };
});
