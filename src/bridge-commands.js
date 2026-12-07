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
     validator-এ নেই। (v2.5.0: fund লোড/সংশোধন আর মোছা এখন
     আলাদা কমান্ডে আছে — add_fund / update_fund / delete_fund —
     কিন্তু শুধু ব্যবহারকারী স্পষ্ট করে বললেই, আর মোছা শুধু
     confirm:true থাকলে; baseRate কমান্ড দিয়ে কখনো বদলায় না।)
     ভুল কমান্ড কখনো আংশিক চলে না — validate-এ আটকালে, বা
     execute-এ ব্যর্থ হলে, error কোডসহ result ফাইল লেখা হয়, অ্যাপ
     কখনো crash করে না। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BridgeCommands = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- কমান্ডের আকার ---------- */

  const COMMAND_KINDS = ['add_daily_spend', 'add_customer', 'update_setting', 'get_state',
    'update_customer', 'add_transaction', 'update_transaction', 'delete_transaction',
    'delete_customer', 'add_fund', 'update_fund', 'delete_fund', 'set_total_spend', 'get_data',
    'settle_transaction', 'unsettle_transaction'];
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
    ownerName: v => (typeof v === 'string' && v.trim().length > 0 && v.trim().length <= 100) ? v.trim() : null,
    /* v2.5.0 — নতুন Settings: ইনভয়েসের ডিফল্ট লেখা (খালি = ডিফল্ট
       লেখা), ইনভয়েসের লোগো ('' = অ্যাপের লোগো, 'none' = লোগো
       ছাড়া, data:image/... = আপলোড করা লোগো), সিঙ্ক ইন্টারভাল
       (ঘণ্টা — অ্যাপের প্রিসেট [1,2,4,6,12]-এর একটা হতে হবে)। */
    invoiceText: v => (typeof v === 'string' && v.length <= 2000) ? v : null,
    invoiceLogo: v => (typeof v === 'string' && v.length <= 300000 &&
      (v === '' || v === 'none' || /^data:image\/(png|jpeg|jpg|gif|webp);base64,/.test(v))) ? v : null,
    syncIntervalHours: v => (typeof v === 'number' && [1, 2, 4, 6, 12].indexOf(v) !== -1) ? v : null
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

  /* ---------- v2.5.0 — নতুন কমান্ডের args যাচাই ----------
     সবগুলোই validate-এ ধরা পড়ে — ভুল args-এ db কখনো ছোঁয়া হয় না। */
  function validateCustomerRef(args, kind) {
    if (typeof args.customer !== 'string' || !args.customer.trim()) throw bridgeError('invalid-args', kind + ' needs a customer (code like CUST-001, or Page name)');
    if (args.customer.trim().length > 200) throw bridgeError('invalid-args', kind + ': customer reference is too long');
  }
  function validateUpdateCustomerArgs(args) {
    const extra = unknownArgs(args, ['customer', 'name', 'page', 'pageUrl', 'phone']);
    if (extra.length) throw bridgeError('invalid-args', 'update_customer: unknown arg(s): ' + extra.join(', '));
    validateCustomerRef(args, 'update_customer');
    const fields = ['name', 'page', 'pageUrl', 'phone'].filter(k => args[k] !== undefined);
    if (!fields.length) throw bridgeError('invalid-args', 'update_customer: nothing to change — pass at least one of name, page, pageUrl, phone');
    if (args.name !== undefined && (typeof args.name !== 'string' || !args.name.trim() || args.name.trim().length > 100)) throw bridgeError('invalid-args', 'update_customer: name must be text of 1–100 characters');
    if (args.page !== undefined && (typeof args.page !== 'string' || args.page.length > 200)) throw bridgeError('invalid-args', 'update_customer: page must be text of at most 200 characters');
    if (args.pageUrl !== undefined && (typeof args.pageUrl !== 'string' || args.pageUrl.length > 500)) throw bridgeError('invalid-args', 'update_customer: pageUrl must be text of at most 500 characters');
    if (args.pageUrl !== undefined && args.pageUrl.trim() !== '' && !/^https?:\/\//i.test(args.pageUrl.trim())) throw bridgeError('invalid-args', 'update_customer: pageUrl must start with http:// or https:// (or be empty to clear it)');
    if (args.phone !== undefined && (typeof args.phone !== 'string' || args.phone.length > 30)) throw bridgeError('invalid-args', 'update_customer: phone must be text of at most 30 characters');
  }
  function validateAddTransactionArgs(args) {
    const extra = unknownArgs(args, ['customer', 'paid', 'rate', 'date', 'note']);
    if (extra.length) throw bridgeError('invalid-args', 'add_transaction: unknown arg(s): ' + extra.join(', '));
    validateCustomerRef(args, 'add_transaction');
    if (typeof args.paid !== 'number' || !isFinite(args.paid) || args.paid <= 0) throw bridgeError('invalid-amount', 'add_transaction needs paid (BDT) as a number greater than 0 (got: ' + JSON.stringify(args.paid) + ')');
    if (typeof args.rate !== 'number' || !isFinite(args.rate) || args.rate <= 0) throw bridgeError('invalid-args', 'add_transaction needs rate (৳/$) as a number greater than 0 (got: ' + JSON.stringify(args.rate) + ')');
    if (args.date !== undefined && (typeof args.date !== 'string' || !isValidDateString(args.date))) throw bridgeError('invalid-date', 'add_transaction needs a valid date YYYY-MM-DD (got: ' + JSON.stringify(args.date) + ')');
    if (args.note !== undefined && (typeof args.note !== 'string' || args.note.length > 500)) throw bridgeError('invalid-args', 'add_transaction: note must be text of at most 500 characters');
  }
  function validateUpdateTransactionArgs(args) {
    const extra = unknownArgs(args, ['id', 'paid', 'rate', 'date', 'note']);
    if (extra.length) throw bridgeError('invalid-args', 'update_transaction: unknown arg(s): ' + extra.join(', '));
    if (typeof args.id !== 'string' || !args.id.trim()) throw bridgeError('invalid-args', 'update_transaction needs a transaction id (from get_data)');
    const fields = ['paid', 'rate', 'date', 'note'].filter(k => args[k] !== undefined);
    if (!fields.length) throw bridgeError('invalid-args', 'update_transaction: nothing to change — pass at least one of paid, rate, date, note');
    if (args.paid !== undefined && (typeof args.paid !== 'number' || !isFinite(args.paid) || args.paid <= 0)) throw bridgeError('invalid-amount', 'update_transaction: paid must be a number greater than 0 (got: ' + JSON.stringify(args.paid) + ')');
    if (args.rate !== undefined && (typeof args.rate !== 'number' || !isFinite(args.rate) || args.rate <= 0)) throw bridgeError('invalid-args', 'update_transaction: rate must be a number greater than 0 (got: ' + JSON.stringify(args.rate) + ')');
    if (args.date !== undefined && (typeof args.date !== 'string' || !isValidDateString(args.date))) throw bridgeError('invalid-date', 'update_transaction needs a valid date YYYY-MM-DD (got: ' + JSON.stringify(args.date) + ')');
    if (args.note !== undefined && (typeof args.note !== 'string' || args.note.length > 500)) throw bridgeError('invalid-args', 'update_transaction: note must be text of at most 500 characters');
  }
  function validateConfirmArgs(args, kind, what) {
    if (args.confirm !== true) throw bridgeError('confirm-required', kind + ' is destructive — it deletes ' + what + '. Pass confirm:true only when the user explicitly asked for this exact deletion.');
  }
  function validateDeleteTransactionArgs(args) {
    const extra = unknownArgs(args, ['id', 'confirm']);
    if (extra.length) throw bridgeError('invalid-args', 'delete_transaction: unknown arg(s): ' + extra.join(', '));
    if (typeof args.id !== 'string' || !args.id.trim()) throw bridgeError('invalid-args', 'delete_transaction needs a transaction id (from get_data)');
    validateConfirmArgs(args, 'delete_transaction', 'a transaction');
  }
  function validateDeleteCustomerArgs(args) {
    const extra = unknownArgs(args, ['customer', 'confirm']);
    if (extra.length) throw bridgeError('invalid-args', 'delete_customer: unknown arg(s): ' + extra.join(', '));
    validateCustomerRef(args, 'delete_customer');
    validateConfirmArgs(args, 'delete_customer', 'a customer and all of their transactions');
  }
  function validateAddFundArgs(args) {
    const extra = unknownArgs(args, ['date', 'source', 'rate', 'usd', 'note']);
    if (extra.length) throw bridgeError('invalid-args', 'add_fund: unknown arg(s): ' + extra.join(', '));
    if (typeof args.rate !== 'number' || !isFinite(args.rate) || args.rate <= 0) throw bridgeError('invalid-args', 'add_fund needs rate (৳/$) as a number greater than 0 (got: ' + JSON.stringify(args.rate) + ')');
    if (typeof args.usd !== 'number' || !isFinite(args.usd) || args.usd <= 0) throw bridgeError('invalid-amount', 'add_fund needs usd as a number greater than 0 (got: ' + JSON.stringify(args.usd) + ')');
    if (args.date !== undefined && (typeof args.date !== 'string' || !isValidDateString(args.date))) throw bridgeError('invalid-date', 'add_fund needs a valid date YYYY-MM-DD (got: ' + JSON.stringify(args.date) + ')');
    if (args.source !== undefined && (typeof args.source !== 'string' || !args.source.trim() || args.source.length > 100)) throw bridgeError('invalid-args', 'add_fund: source must be text of 1–100 characters');
    if (args.note !== undefined && (typeof args.note !== 'string' || args.note.length > 500)) throw bridgeError('invalid-args', 'add_fund: note must be text of at most 500 characters');
  }
  function validateUpdateFundArgs(args) {
    const extra = unknownArgs(args, ['id', 'date', 'source', 'rate', 'usd', 'note']);
    if (extra.length) throw bridgeError('invalid-args', 'update_fund: unknown arg(s): ' + extra.join(', '));
    if (typeof args.id !== 'string' || !args.id.trim()) throw bridgeError('invalid-args', 'update_fund needs a fund entry id (from get_data)');
    const fields = ['date', 'source', 'rate', 'usd', 'note'].filter(k => args[k] !== undefined);
    if (!fields.length) throw bridgeError('invalid-args', 'update_fund: nothing to change — pass at least one of date, source, rate, usd, note');
    if (args.date !== undefined && (typeof args.date !== 'string' || !isValidDateString(args.date))) throw bridgeError('invalid-date', 'update_fund needs a valid date YYYY-MM-DD (got: ' + JSON.stringify(args.date) + ')');
    if (args.source !== undefined && (typeof args.source !== 'string' || !args.source.trim() || args.source.length > 100)) throw bridgeError('invalid-args', 'update_fund: source must be text of 1–100 characters');
    if (args.rate !== undefined && (typeof args.rate !== 'number' || !isFinite(args.rate) || args.rate <= 0)) throw bridgeError('invalid-args', 'update_fund: rate must be a number greater than 0 (got: ' + JSON.stringify(args.rate) + ')');
    if (args.usd !== undefined && (typeof args.usd !== 'number' || !isFinite(args.usd) || args.usd <= 0)) throw bridgeError('invalid-amount', 'update_fund: usd must be a number greater than 0 (got: ' + JSON.stringify(args.usd) + ')');
    if (args.note !== undefined && (typeof args.note !== 'string' || args.note.length > 500)) throw bridgeError('invalid-args', 'update_fund: note must be text of at most 500 characters');
  }
  function validateDeleteFundArgs(args) {
    const extra = unknownArgs(args, ['id', 'confirm']);
    if (extra.length) throw bridgeError('invalid-args', 'delete_fund: unknown arg(s): ' + extra.join(', '));
    if (typeof args.id !== 'string' || !args.id.trim()) throw bridgeError('invalid-args', 'delete_fund needs a fund entry id (from get_data)');
    validateConfirmArgs(args, 'delete_fund', 'a fund entry');
  }
  function validateSetTotalSpendArgs(args) {
    const extra = unknownArgs(args, ['campaign', 'total']);
    if (extra.length) throw bridgeError('invalid-args', 'set_total_spend: unknown arg(s): ' + extra.join(', '));
    if (typeof args.campaign !== 'string' || !args.campaign.trim()) throw bridgeError('invalid-args', 'set_total_spend needs a campaign (Page name)');
    if (args.campaign.trim().length > 200) throw bridgeError('invalid-args', 'set_total_spend: campaign name is too long');
    if (typeof args.total !== 'number' || !isFinite(args.total) || args.total < 0) throw bridgeError('invalid-amount', 'set_total_spend needs total (cumulative used $) as a number of 0 or more (got: ' + JSON.stringify(args.total) + ')');
  }
  /* v2.5.3 — settle_transaction: match by transaction id, or by Page
     name + date (a customer can have several transactions, so the date
     is required when matching by Page). */
  function validateSettleTransactionArgs(args) {
    const extra = unknownArgs(args, ['id', 'campaign', 'date']);
    if (extra.length) throw bridgeError('invalid-args', 'settle_transaction: unknown arg(s): ' + extra.join(', '));
    const hasId = typeof args.id === 'string' && !!args.id.trim();
    const hasPage = typeof args.campaign === 'string' && !!args.campaign.trim();
    if (!hasId && !hasPage) throw bridgeError('invalid-args', 'settle_transaction needs a transaction id, or a campaign (Page name) + date');
    if (hasPage && (typeof args.date !== 'string' || !isValidDateString(args.date))) throw bridgeError('invalid-date', 'settle_transaction needs a valid date YYYY-MM-DD when matching by campaign (got: ' + JSON.stringify(args.date) + ')');
    if (hasPage && args.campaign.trim().length > 200) throw bridgeError('invalid-args', 'settle_transaction: campaign name is too long');
  }
  /* v2.5.4 — unsettle_transaction: same matching as settle (id, or
     Page name + date), same strictness — never auto-unsettles. */
  function validateUnsettleTransactionArgs(args) {
    const extra = unknownArgs(args, ['id', 'campaign', 'date']);
    if (extra.length) throw bridgeError('invalid-args', 'unsettle_transaction: unknown arg(s): ' + extra.join(', '));
    const hasId = typeof args.id === 'string' && !!args.id.trim();
    const hasPage = typeof args.campaign === 'string' && !!args.campaign.trim();
    if (!hasId && !hasPage) throw bridgeError('invalid-args', 'unsettle_transaction needs a transaction id, or a campaign (Page name) + date');
    if (hasPage && (typeof args.date !== 'string' || !isValidDateString(args.date))) throw bridgeError('invalid-date', 'unsettle_transaction needs a valid date YYYY-MM-DD when matching by campaign (got: ' + JSON.stringify(args.date) + ')');
    if (hasPage && args.campaign.trim().length > 200) throw bridgeError('invalid-args', 'unsettle_transaction: campaign name is too long');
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
      case 'update_customer': validateUpdateCustomerArgs(args); break;
      case 'add_transaction': validateAddTransactionArgs(args); break;
      case 'update_transaction': validateUpdateTransactionArgs(args); break;
      case 'delete_transaction': validateDeleteTransactionArgs(args); break;
      case 'delete_customer': validateDeleteCustomerArgs(args); break;
      case 'add_fund': validateAddFundArgs(args); break;
      case 'update_fund': validateUpdateFundArgs(args); break;
      case 'delete_fund': validateDeleteFundArgs(args); break;
      case 'set_total_spend': validateSetTotalSpendArgs(args); break;
      case 'settle_transaction': validateSettleTransactionArgs(args); break;
      case 'unsettle_transaction': validateUnsettleTransactionArgs(args); break;
      case 'get_data':
        if (Object.keys(args).length) throw bridgeError('invalid-args', 'get_data takes no args');
        break;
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
          marginPct: db.settings.marginPct, ownerName: db.settings.ownerName,
          syncIntervalHours: db.settings.syncIntervalHours,
          invoiceText: db.settings.invoiceText || '',
          invoiceLogo: (!db.settings.invoiceLogo ? 'default' : db.settings.invoiceLogo === 'none' ? 'none' : 'custom')
        }
      },
      changed: true, outbox: []
    };
  }

  /* ---------- v2.5.0 — নতুন কমান্ডের কার্যকর করা ----------
     নিয়ম (DRIVE-BRIDGE.md দেখুন): কাস্টমার মেলানো কোড (CUST-xxx)
     বা Page নামে — একাধিক মিললে আন্দাজে নয়, error। মোছা শুধু
     confirm:true থাকলে, আর ফলাফলে ঠিক কী মোছা হয়েছে তা লেখা থাকে।
     মোছা এন্ট্রির tombstone outbox-এ নয়, tombstones-এ ফেরে — app.js
     সেগুলো Sync.markDeleted দিয়ে সিঙ্কে তোলে (নইলে অন্য ডিভাইসে
     মোছা যেত না)। */

  /* কোড (CUST-001) বা Page নামে কাস্টমার খোঁজা — কোড আগে, তারপর
     Page। Page একাধিক কাস্টমারের হলে error, না মিললে error। */
  function resolveCustomerByCodeOrPage(db, ref) {
    const q = String(ref || '').trim();
    if (!q) throw bridgeError('invalid-args', 'customer reference is empty');
    const byCode = (db.customers || []).find(c => String(c.code || '').trim().toLowerCase() === q.toLowerCase());
    if (byCode) return byCode;
    const matches = (db.customers || []).filter(c => normPage(c.page) === normPage(q));
    if (!matches.length) throw bridgeError('customer-not-found', 'no customer with code or Page "' + q + '"');
    if (matches.length > 1) throw bridgeError('multiple-customers', 'more than one customer has Page "' + q + '" — use the customer code (CUST-xxx) instead');
    return matches[0];
  }
  function customerPublic(c) {
    return { code: c.code, id: c.id, name: c.name, page: c.page || '', pageUrl: c.pageUrl || '', phone: c.phone || '' };
  }

  function execUpdateCustomer(db, args, deps) {
    const c = resolveCustomerByCodeOrPage(db, args.customer);
    const changed = {};
    if (args.name !== undefined) {
      const nm = String(args.name).trim();
      const dup = (db.customers || []).find(x => x.id !== c.id && (x.name || '').toLowerCase() === nm.toLowerCase());
      if (dup) throw bridgeError('duplicate-customer', 'a customer named "' + nm + '" already exists (' + dup.code + ') — rename to a different name', { code: 'duplicate', existingCode: dup.code });
      changed.name = { from: c.name, to: nm }; c.name = nm;
    }
    if (args.page !== undefined) { changed.page = { from: c.page || '', to: String(args.page).trim() }; c.page = String(args.page).trim(); }
    if (args.pageUrl !== undefined) { changed.pageUrl = { from: c.pageUrl || '', to: String(args.pageUrl).trim() }; c.pageUrl = String(args.pageUrl).trim(); }
    if (args.phone !== undefined) { changed.phone = { from: c.phone || '', to: String(args.phone).trim() }; c.phone = String(args.phone).trim(); }
    c.updatedAt = deps.nowISO || new Date().toISOString();
    return { result: { customer: customerPublic(c), changed }, changed: true, outbox: [{ type: 'customers', id: c.id }] };
  }

  function execAddTransaction(db, args, deps) {
    const Core = deps.Core;
    const c = resolveCustomerByCodeOrPage(db, args.customer);
    const nt = {
      id: Core.uid(), createdAt: deps.nowISO || new Date().toISOString(),
      date: args.date || Core.todayISO(), customerId: c.id, page: c.page || '',
      paid: +args.paid, rate: +args.rate, marginPct: +((db.settings || {}).marginPct || 0),
      used: 0, status: 'Running', note: String(args.note || '').trim()
    };
    db.tx.push(nt);
    const k = Core.calcTx(nt);
    return {
      result: {
        transactionId: nt.id, customer: { code: c.code, name: c.name },
        date: nt.date, paid: nt.paid, rate: nt.rate,
        dollars: r2(k.dollars), remainingUsd: r2(k.remaining), status: k.status
      },
      changed: true, outbox: [{ type: 'tx', id: nt.id }]
    };
  }

  function execUpdateTransaction(db, args, deps) {
    const Core = deps.Core;
    const tx = (db.tx || []).find(x => x.id === args.id);
    if (!tx) throw bridgeError('not-found', 'no transaction with id "' + args.id + '" (use get_data to list transaction ids)');
    const changed = {};
    if (args.paid !== undefined) { changed.paid = { from: +tx.paid || 0, to: +args.paid }; tx.paid = +args.paid; }
    if (args.rate !== undefined) { changed.rate = { from: +tx.rate || 0, to: +args.rate }; tx.rate = +args.rate; }
    if (args.date !== undefined) { changed.date = { from: tx.date || '', to: args.date }; tx.date = args.date; }
    if (args.note !== undefined) { changed.note = { from: tx.note || '', to: String(args.note).trim() }; tx.note = String(args.note).trim(); }
    tx.updatedAt = deps.nowISO || new Date().toISOString();
    const k = Core.calcTx(tx);
    const c = (db.customers || []).find(x => x.id === tx.customerId);
    return {
      result: {
        transactionId: tx.id, customer: c ? { code: c.code, name: c.name } : null, changed,
        paid: k.paid, rate: k.rate, dollars: r2(k.dollars), used: r2(k.used),
        remainingUsd: r2(k.remaining), status: k.status
      },
      changed: true, outbox: [{ type: 'tx', id: tx.id }]
    };
  }

  function execDeleteTransaction(db, args, deps) {
    const Core = deps.Core;
    const tx = (db.tx || []).find(x => x.id === args.id);
    if (!tx) throw bridgeError('not-found', 'no transaction with id "' + args.id + '" (use get_data to list transaction ids)');
    const k = Core.calcTx(tx);
    const c = (db.customers || []).find(x => x.id === tx.customerId);
    const deleted = {
      transactionId: tx.id, customer: c ? { code: c.code, name: c.name } : null,
      date: tx.date || '', paid: k.paid, dollars: r2(k.dollars), used: r2(k.used)
    };
    db.tx = (db.tx || []).filter(x => x.id !== tx.id);
    return { result: { deleted }, changed: true, outbox: [], tombstones: [{ type: 'tx', id: tx.id }] };
  }

  function execDeleteCustomer(db, args, deps) {
    const c = resolveCustomerByCodeOrPage(db, args.customer);
    const txs = (db.tx || []).filter(x => x.customerId === c.id);
    const deleted = {
      code: c.code, id: c.id, name: c.name, page: c.page || '',
      transactions: txs.length, transactionIds: txs.map(x => x.id)
    };
    db.tx = (db.tx || []).filter(x => x.customerId !== c.id);
    db.customers = (db.customers || []).filter(x => x.id !== c.id);
    const tombstones = [{ type: 'customers', id: c.id }].concat(txs.map(x => ({ type: 'tx', id: x.id })));
    return { result: { deleted }, changed: true, outbox: [], tombstones };
  }

  function execAddFund(db, args, deps) {
    const Core = deps.Core;
    const nf = {
      id: Core.uid(), date: args.date || Core.todayISO(),
      source: String(args.source !== undefined ? args.source : 'Bkash').trim(),
      rate: +args.rate, usd: +args.usd, note: String(args.note || '').trim()
    };
    /* ফান্ড ফর্মের মতোই: লোড মানেই ডলার কেনা — একই তারিখ+$+রেটের
       কেনার লগ এন্ট্রি থাকলে সেটার সঙ্গে বাঁধা হয়, না থাকলে নতুন
       লগ এন্ট্রি বানানো হয় (রিপোর্টের গড় রেটের উৎস)। */
    const prec = { id: Core.uid(), date: nf.date, usd: nf.usd, rate: nf.rate, bdt: Math.round(nf.usd * nf.rate * 100) / 100, fundId: nf.id };
    db.dollarPurchases = db.dollarPurchases || [];
    const dup = db.dollarPurchases.find(p => p.date === nf.date && +p.usd === +nf.usd && +p.rate === +nf.rate);
    let purchaseId, purchaseCreated;
    if (dup) { nf.purchaseId = dup.id; purchaseId = dup.id; purchaseCreated = false; }
    else { db.dollarPurchases.push(prec); nf.purchaseId = prec.id; purchaseId = prec.id; purchaseCreated = true; }
    db.fund.push(nf);
    const outbox = [{ type: 'fund', id: nf.id }];
    if (purchaseCreated) outbox.push({ type: 'dollarPurchases', id: purchaseId });
    return {
      result: {
        fundId: nf.id, date: nf.date, source: nf.source, rate: nf.rate, usd: nf.usd,
        costBdt: Math.round(nf.usd * nf.rate * 100) / 100, purchaseId, purchaseCreated
      },
      changed: true, outbox
    };
  }

  function execUpdateFund(db, args, deps) {
    const f = (db.fund || []).find(x => x.id === args.id);
    if (!f) throw bridgeError('not-found', 'no fund entry with id "' + args.id + '" (use get_data to list fund ids)');
    const changed = {};
    if (args.date !== undefined) { changed.date = { from: f.date || '', to: args.date }; f.date = args.date; }
    if (args.source !== undefined) { changed.source = { from: f.source || '', to: String(args.source).trim() }; f.source = String(args.source).trim(); }
    if (args.rate !== undefined) { changed.rate = { from: +f.rate || 0, to: +args.rate }; f.rate = +args.rate; }
    if (args.usd !== undefined) { changed.usd = { from: +f.usd || 0, to: +args.usd }; f.usd = +args.usd; }
    if (args.note !== undefined) { changed.note = { from: f.note || '', to: String(args.note).trim() }; f.note = String(args.note).trim(); }
    f.updatedAt = deps.nowISO || new Date().toISOString();
    /* লিংকড কেনার লগ এন্ট্রি থাকলে সেটাও আপডেট হয় (ফান্ড ফর্মের
       মতোই) — গড় রেটের উৎস আর ফান্ডের রেকর্ড কখনো আলাদা হয় না। */
    let purchaseUpdated = false;
    const linked = f.purchaseId && (db.dollarPurchases || []).find(p => p.id === f.purchaseId);
    if (linked) {
      Object.assign(linked, { date: f.date, usd: f.usd, rate: f.rate, bdt: Math.round(f.usd * f.rate * 100) / 100 });
      purchaseUpdated = true;
    }
    const outbox = [{ type: 'fund', id: f.id }];
    if (purchaseUpdated) outbox.push({ type: 'dollarPurchases', id: linked.id });
    return {
      result: {
        fundId: f.id, changed, date: f.date, source: f.source, rate: f.rate, usd: f.usd,
        costBdt: Math.round(f.usd * f.rate * 100) / 100, purchaseUpdated
      },
      changed: true, outbox
    };
  }

  function execDeleteFund(db, args, deps) {
    const f = (db.fund || []).find(x => x.id === args.id);
    if (!f) throw bridgeError('not-found', 'no fund entry with id "' + args.id + '" (use get_data to list fund ids)');
    /* অ্যাপের হাতে মোছার মতোই: শুধু ফান্ড এন্ট্রি মোছে — লিংকড
       কেনার লগ এন্ট্রি থাকলে সেটা থেকে যায় (রিপোর্টের ইতিহাস)। */
    const deleted = { fundId: f.id, date: f.date || '', source: f.source || '', rate: +f.rate || 0, usd: +f.usd || 0, costBdt: Math.round((+f.usd || 0) * (+f.rate || 0) * 100) / 100 };
    db.fund = (db.fund || []).filter(x => x.id !== f.id);
    return { result: { deleted }, changed: true, outbox: [], tombstones: [{ type: 'fund', id: f.id }] };
  }

  function execSetTotalSpend(db, args, deps) {
    const Core = deps.Core;
    const target = deps.resolveSpendCustomer(db, args);
    const c = target.customer, tx = target.tx;
    if (!c || !tx) throw bridgeError('invalid-args', 'set_total_spend needs a customer with a Running transaction');
    const before = Core.calcTx(tx);
    const total = Math.max(0, +args.total || 0);
    tx.used = total;
    tx.updatedAt = deps.nowISO || new Date().toISOString();
    const after = Core.calcTx(tx);
    return {
      result: {
        customer: { code: c.code, name: c.name },
        transactionId: tx.id, previousUsedUsd: r2(before.used), usedUsd: r2(after.used),
        remainingUsd: r2(after.remaining), status: after.status,
        dueBdt: r2(Math.max(0, -after.remaining) * Core.customerRate(db.settings))
      },
      changed: true, outbox: [{ type: 'tx', id: tx.id }]
    };
  }

  /* ---------- v2.5.3 — Order Complete → Profit settlement ----------
     Two steps by design: (1) the transaction is marked Complete in the
     app (status 'Completed') — nothing is finalized yet, the leftover
     shows as expected profit; (2) Settle finalizes with the CURRENT
     recorded spend: profit = dollars received − spend used. The
     leftover moves to the db.profit ledger, the transaction's remaining
     becomes $0 and its status 'Settled'. The fund is never touched.
     Settle is shared by the bridge command and the app's Settle button
     (settleTransaction below) so both paths do exactly the same thing. */

  /* Match the transaction to settle / unsettle: by id, or by Page name
     + date. Ambiguous or missing matches error — never guess. verb is
     the action word used in the ambiguous-match error ('settle' or
     'unsettle'). */
  function resolveSettleTx(db, args, verb) {
    const action = verb || 'settle';
    if (typeof args.id === 'string' && args.id.trim()) {
      const tx = (db.tx || []).find(x => x.id === args.id.trim());
      if (!tx) throw bridgeError('not-found', 'no transaction with id "' + args.id.trim() + '" (use get_data to list transaction ids)');
      const c = (db.customers || []).find(x => x.id === tx.customerId);
      return { customer: c || null, tx };
    }
    const page = String(args.campaign || '').trim();
    const matches = ((db && db.customers) || []).filter(c => normPage(c.page) === normPage(page));
    if (!matches.length) throw bridgeError('customer-not-found', 'no customer with Page "' + page + '"');
    if (matches.length > 1) throw bridgeError('multiple-customers', 'more than one customer has Page "' + page + '" — use a unique Page name');
    const c = matches[0];
    const txs = (db.tx || []).filter(x => x.customerId === c.id && String(x.date || '').slice(0, 10) === args.date);
    if (!txs.length) throw bridgeError('not-found', 'no transaction for ' + c.code + ' (' + c.name + ') on ' + args.date + ' (use get_data to list transaction ids)');
    if (txs.length > 1) throw bridgeError('multiple-tx', 'more than one transaction for ' + c.code + ' (' + c.name + ') on ' + args.date + ' — ' + action + ' by transaction id instead');
    return { customer: c, tx: txs[0] };
  }

  /* The settle itself (pure logic, shared by bridge + app UI).
     Idempotent: settling an already-settled transaction is a no-op
     returning the settled state. A Due transaction cannot settle —
     profit is $0 and it stays Due. */
  function settleTransaction(db, tx, deps) {
    const Core = deps.Core;
    const now = deps.nowISO || new Date().toISOString();
    const c = (db.customers || []).find(x => x.id === tx.customerId) || null;
    if (tx.settled) {
      return {
        result: {
          alreadySettled: true,
          customer: c ? { code: c.code, name: c.name } : null,
          transactionId: tx.id, date: tx.date || '',
          profitUsd: r2(+tx.settledProfit || 0), remainingUsd: 0, status: 'Settled',
          settledAt: tx.settledAt || ''
        },
        changed: false, outbox: []
      };
    }
    if (tx.status !== 'Completed') throw bridgeError('not-completed', 'transaction ' + tx.id + ' is not marked Complete yet (status: ' + (tx.status || 'Running') + ') — mark it Complete first, then settle', { code: 'not-completed', transactionId: tx.id, status: tx.status || 'Running' });
    const k = Core.calcTx(tx);
    if (k.remaining < -Core.EPS) throw bridgeError('due', 'transaction ' + tx.id + ' is Due ($' + r2(-k.remaining).toFixed(2) + ') — it cannot settle; profit is $0 and the Due stays. Settle only after the Due is cleared.', { code: 'due', transactionId: tx.id, dueUsd: r2(-k.remaining) });
    const profit = r2(Math.max(0, k.remaining));
    tx.settled = true;
    tx.settledAt = now;
    tx.settledProfit = profit;
    tx.updatedAt = now;
    db.profit = db.profit || [];
    const entry = {
      id: Core.uid(), customerId: tx.customerId, txId: tx.id, amount: profit,
      date: String(tx.date || '').slice(0, 10) || Core.todayISO(), createdAt: now, updatedAt: now
    };
    db.profit.push(entry);
    return {
      result: {
        alreadySettled: false,
        customer: c ? { code: c.code, name: c.name } : null,
        transactionId: tx.id, date: tx.date || '',
        profitUsd: profit, remainingUsd: 0, status: 'Settled',
        settledAt: now, profitId: entry.id
      },
      changed: true, outbox: [{ type: 'tx', id: tx.id }, { type: 'profit', id: entry.id }]
    };
  }

  function execSettleTransaction(db, args, deps) {
    const target = resolveSettleTx(db, args);
    if (!target.tx) throw bridgeError('invalid-args', 'settle_transaction needs a transaction to settle');
    return settleTransaction(db, target.tx, deps);
  }

  /* ---------- v2.5.4 — Reopen: undo a settlement ----------
     Mirrors settleTransaction: removes ALL db.profit entries for the
     transaction, clears tx.settled / tx.settledProfit / tx.settledAt,
     and leaves tx.status as-is (it stays 'Completed', so calcTx
     naturally returns 'Completed' again, remaining = dollars − used,
     spend % back to the real value, spend buttons return). The fund
     is never touched. Idempotent: un-settling a transaction that was
     never settled is a no-op. A Due transaction was never settled, so
     re-opening it is a no-op too. Removed profit rows come back as
     tombstones so other devices delete them too. */
  function unsettleTransaction(db, tx, deps) {
    const Core = deps.Core;
    const now = deps.nowISO || new Date().toISOString();
    const c = (db.customers || []).find(x => x.id === tx.customerId) || null;
    const customer = c ? { code: c.code, name: c.name } : null;
    if (!tx.settled) {
      const k0 = Core.calcTx(tx);
      return {
        result: {
          alreadyUnsettled: true,
          customer, transactionId: tx.id, date: tx.date || '',
          profitUsd: 0, removedProfitEntries: 0,
          remainingUsd: r2(k0.remaining), status: k0.status
        },
        changed: false, outbox: [], tombstones: []
      };
    }
    const profit = r2(+tx.settledProfit || 0);
    const removed = ((db.profit || []).filter(p => p.txId === tx.id)).map(p => p.id);
    db.profit = (db.profit || []).filter(p => p.txId !== tx.id);
    delete tx.settled;
    delete tx.settledProfit;
    delete tx.settledAt;
    tx.updatedAt = now;
    const k = Core.calcTx(tx);
    return {
      result: {
        alreadyUnsettled: false,
        customer, transactionId: tx.id, date: tx.date || '',
        profitUsd: profit, removedProfitEntries: removed.length,
        remainingUsd: r2(k.remaining), status: k.status
      },
      changed: true,
      outbox: [{ type: 'tx', id: tx.id }],
      tombstones: removed.map(id => ({ type: 'profit', id }))
    };
  }

  function execUnsettleTransaction(db, args, deps) {
    const target = resolveSettleTx(db, args, 'unsettle');
    if (!target.tx) throw bridgeError('invalid-args', 'unsettle_transaction needs a transaction to reopen');
    return unsettleTransaction(db, target.tx, deps);
  }

  function execGetData(db, args, deps) {
    const copy = v => JSON.parse(JSON.stringify(v == null ? [] : v));
    return {
      result: {
        generatedAt: deps.nowISO || new Date().toISOString(),
        counts: {
          customers: (db.customers || []).length, transactions: (db.tx || []).length,
          fund: (db.fund || []).length, dollarPurchases: (db.dollarPurchases || []).length,
          profit: (db.profit || []).length
        },
        customers: copy(db.customers), transactions: copy(db.tx),
        fund: copy(db.fund), dollarPurchases: copy(db.dollarPurchases),
        profit: copy(db.profit)
      },
      changed: false, outbox: []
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
      case 'update_customer': return execUpdateCustomer(db, command.args || {}, deps);
      case 'add_transaction': return execAddTransaction(db, command.args || {}, deps);
      case 'update_transaction': return execUpdateTransaction(db, command.args || {}, deps);
      case 'delete_transaction': return execDeleteTransaction(db, command.args || {}, deps);
      case 'delete_customer': return execDeleteCustomer(db, command.args || {}, deps);
      case 'add_fund': return execAddFund(db, command.args || {}, deps);
      case 'update_fund': return execUpdateFund(db, command.args || {}, deps);
      case 'delete_fund': return execDeleteFund(db, command.args || {}, deps);
      case 'set_total_spend': return execSetTotalSpend(db, command.args || {}, deps);
      case 'settle_transaction': return execSettleTransaction(db, command.args || {}, deps);
      case 'unsettle_transaction': return execUnsettleTransaction(db, command.args || {}, deps);
      case 'get_data': return execGetData(db, command.args || {}, deps);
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
    resolveCustomerByCodeOrPage,
    execAddDailySpend, execAddCustomer, execUpdateSetting, executeCommand,
    execUpdateCustomer, execAddTransaction, execUpdateTransaction, execDeleteTransaction,
    execDeleteCustomer, execAddFund, execUpdateFund, execDeleteFund, execSetTotalSpend, execGetData,
    execSettleTransaction, settleTransaction, resolveSettleTx,
    execUnsettleTransaction, unsettleTransaction
  };
});
