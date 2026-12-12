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
  if (typeof module === 'object' && module.exports) {
    let CM = null;
    try { CM = require('./campaign-model.js'); } catch (e) { CM = null; }
    module.exports = factory(root, CM);
  } else root.BridgeCommands = factory(root, null);
})(typeof self !== 'undefined' ? self : this, function (root, CampaignModelNode) {
  'use strict';

  /* ---------- কমান্ডের আকার ---------- */

  const COMMAND_KINDS = ['add_daily_spend', 'add_customer', 'update_setting', 'get_state',
    'update_customer', 'add_transaction', 'update_transaction', 'delete_transaction',
    'delete_customer', 'add_fund', 'update_fund', 'delete_fund', 'set_total_spend', 'get_data',
    /* v2.7.4 — Fund Credit (খরচ) এন্ট্রি: ফান্ড থেকে বাদ যায়। */
    'add_fund_credit', 'update_fund_credit', 'delete_fund_credit',
    /* Phase 2 — deposit-lot top-up, Meta binding, unmatched review.
       No command deletes/ignores unmatched or audit/financial records. */
    'add_topup', 'bind_meta_campaign', 'resolve_unmatched',
    /* v2.8.0 — approved final migration preview/apply. Apply is
       intercepted by app.js first for Firestore numbering seeding. */
    'migration_preview', 'migration_apply',
    /* v2.8.11 — safe merge of a mistaken top-up campaign into the
       real campaign (confirmed + reason, totals verified). */
    'merge_mistaken_topup'];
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
       লেখা), ইনভয়েসের লোগো ('' = বিল্ট-ইন DIGIBHAI লোগো, 'none' = লোগো
       ছাড়া, data:image/... = আপলোড করা লোগো), সিঙ্ক ইন্টারভাল
       (ঘণ্টা — অ্যাপের প্রিসেট [1,2,4,6,12]-এর একটা হতে হবে)। */
    invoiceText: v => (typeof v === 'string' && v.length <= 2000) ? v : null,
    invoiceLogo: v => (typeof v === 'string' && v.length <= 300000 &&
      (v === '' || v === 'none' || /^data:image\/(png|jpeg|jpg|gif|webp);base64,/.test(v))) ? v : null,
    /* v2.5.8, item 42 — রসিদ কাস্টমাইজ: শিরোনাম, অতিরিক্ত লেখা,
       স্বাক্ষর + সিল PNG (লোগোর মতোই 200 KB-এর নিচে data URL)।
       v2.7.4 — সিল: '' = বিল্ট-ইন সিল, 'none' = সিল নেই। */
    invoiceTitle: v => (typeof v === 'string' && v.length <= 200) ? v : null,
    /* v2.5.9 (item 47) — রসিদের দ্বিতীয় শিরোনাম (সাবটাইটেল/ট্যাগলাইন)। */
    invoiceSubtitle: v => (typeof v === 'string' && v.length <= 200) ? v : null,
    invoiceExtraText: v => (typeof v === 'string' && v.length <= 2000) ? v : null,
    invoiceSignature: v => (typeof v === 'string' && v.length <= 300000 &&
      (v === '' || /^data:image\/(png|jpeg|jpg|gif|webp);base64,/.test(v))) ? v : null,
    invoiceSeal: v => (typeof v === 'string' && v.length <= 300000 &&
      (v === '' || v === 'none' || /^data:image\/(png|jpeg|jpg|gif|webp);base64,/.test(v))) ? v : null,
    syncIntervalHours: v => (typeof v === 'number' && [1, 2, 4, 6, 12].indexOf(v) !== -1) ? v : null
  };
  const FORBIDDEN_SETTINGS = {
    baseRate: 'the dollar rate (baseRate) can only be changed by hand in the app — never via MCP',
    mcpEnabled: 'MCP itself cannot be switched on or off through MCP',
    deviceName: 'device name is set by hand in the app',
    token: 'secrets are never handled through MCP',
    spendMatchMode: 'spend matching mode changes only at an approved cutover gate in the app — never via bridge',
    nextCustomerNumber: 'numbering counters are projections of the reservation authority — never set via bridge',
    nextCampaignNumber: 'numbering counters are projections of the reservation authority — never set via bridge',
    retiredCustomerCodes: 'retired codes are managed by the reservation authority — never via bridge'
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

  /* Phase 2 spend addressing: EITHER legacy Page (campaign) OR Meta ID
     (metaCampaignId + metaAdAccountId, optional expectedCampaignId
     guard) — never both in one command (spec §6.6, X-22). Meta IDs are
     strings; a JSON number is rejected, never coerced. */
  function validateMetaAddressArgs(args, kind) {
    const hasPage = args.campaign !== undefined;
    const hasMeta = args.metaCampaignId !== undefined || args.metaAdAccountId !== undefined;
    if (hasPage && hasMeta) throw bridgeError('invalid-args', kind + ': never mix Page (campaign) and Meta ID keys in one command — send one addressing mode only');
    if (!hasPage && !hasMeta) throw bridgeError('invalid-args', kind + ' needs either campaign (legacy Page name) or metaCampaignId + metaAdAccountId');
    if (hasPage) {
      if (typeof args.campaign !== 'string' || !args.campaign.trim()) throw bridgeError('invalid-args', kind + ' needs a campaign (Page name)');
      if (args.campaign.trim().length > 200) throw bridgeError('invalid-args', kind + ': campaign name is too long');
      if (args.expectedCampaignId !== undefined) throw bridgeError('invalid-args', kind + ': expectedCampaignId is a Meta-ID guard — it cannot ride on a Page command');
      if (args.metaCampaignName !== undefined) throw bridgeError('invalid-args', kind + ': metaCampaignName belongs to Meta-ID addressing only');
    } else {
      for (const k of ['metaCampaignId', 'metaAdAccountId']) {
        if (typeof args[k] !== 'string' || !args[k].trim()) throw bridgeError('invalid-args', kind + ' needs ' + k + ' as a non-empty string (Meta IDs are never numbers)');
        if (args[k].trim().length > 100) throw bridgeError('invalid-args', kind + ': ' + k + ' is too long');
      }
      if (args.expectedCampaignId !== undefined && (typeof args.expectedCampaignId !== 'string' || !args.expectedCampaignId.trim())) throw bridgeError('invalid-args', kind + ': expectedCampaignId must be an internal campaign id string');
      if (args.metaCampaignName !== undefined && (typeof args.metaCampaignName !== 'string' || args.metaCampaignName.length > 300)) throw bridgeError('invalid-args', kind + ': metaCampaignName must be text of at most 300 characters');
    }
    return hasMeta ? 'meta-id' : 'legacy-page';
  }
  function validateSpendArgs(args) {
    const extra = unknownArgs(args, ['date', 'campaign', 'amount', 'allowOverspend', 'metaCampaignId', 'metaAdAccountId', 'expectedCampaignId', 'metaCampaignName']);
    if (extra.length) throw bridgeError('invalid-args', 'add_daily_spend: unknown arg(s): ' + extra.join(', '));
    if (typeof args.date !== 'string' || !isValidDateString(args.date)) throw bridgeError('invalid-date', 'add_daily_spend needs a valid date YYYY-MM-DD (got: ' + JSON.stringify(args.date) + ')');
    validateMetaAddressArgs(args, 'add_daily_spend');
    if (typeof args.amount !== 'number' || !isFinite(args.amount) || args.amount <= 0) throw bridgeError('invalid-amount', 'amount must be a number greater than 0 (got: ' + JSON.stringify(args.amount) + ')');
    if (args.allowOverspend !== undefined && typeof args.allowOverspend !== 'boolean') throw bridgeError('invalid-args', 'allowOverspend must be true or false');
  }
  function validateCustomerArgs(args) {
    const extra = unknownArgs(args, ['name', 'page', 'phone', 'pageUrl', 'defaultPage', 'defaultPageUrl']);
    if (extra.length) throw bridgeError('invalid-args', 'add_customer: unknown arg(s): ' + extra.join(', '));
    if (typeof args.name !== 'string' || !args.name.trim() || args.name.trim().length > 100) throw bridgeError('invalid-args', 'add_customer needs a name of 1–100 characters');
    for (const k of ['page', 'defaultPage']) {
      if (args[k] !== undefined && (typeof args[k] !== 'string' || args[k].length > 200)) throw bridgeError('invalid-args', 'add_customer: ' + k + ' must be text of at most 200 characters');
    }
    for (const k of ['pageUrl', 'defaultPageUrl']) {
      if (args[k] !== undefined && (typeof args[k] !== 'string' || args[k].length > 500)) throw bridgeError('invalid-args', 'add_customer: ' + k + ' must be text of at most 500 characters');
      if (args[k] !== undefined && args[k].trim() !== '' && !/^https?:\/\//i.test(args[k].trim())) throw bridgeError('invalid-args', 'add_customer: ' + k + ' must start with http:// or https:// (or be empty)');
    }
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
    const extra = unknownArgs(args, ['customer', 'name', 'page', 'pageUrl', 'phone', 'defaultPage', 'defaultPageUrl']);
    if (extra.length) throw bridgeError('invalid-args', 'update_customer: unknown arg(s): ' + extra.join(', '));
    validateCustomerRef(args, 'update_customer');
    const fields = ['name', 'page', 'pageUrl', 'phone', 'defaultPage', 'defaultPageUrl'].filter(k => args[k] !== undefined);
    if (!fields.length) throw bridgeError('invalid-args', 'update_customer: nothing to change — pass at least one of name, page, pageUrl, phone, defaultPage, defaultPageUrl');
    if (args.name !== undefined && (typeof args.name !== 'string' || !args.name.trim() || args.name.trim().length > 100)) throw bridgeError('invalid-args', 'update_customer: name must be text of 1–100 characters');
    if (args.page !== undefined && (typeof args.page !== 'string' || args.page.length > 200)) throw bridgeError('invalid-args', 'update_customer: page must be text of at most 200 characters');
    if (args.pageUrl !== undefined && (typeof args.pageUrl !== 'string' || args.pageUrl.length > 500)) throw bridgeError('invalid-args', 'update_customer: pageUrl must be text of at most 500 characters');
    if (args.pageUrl !== undefined && args.pageUrl.trim() !== '' && !/^https?:\/\//i.test(args.pageUrl.trim())) throw bridgeError('invalid-args', 'update_customer: pageUrl must start with http:// or https:// (or be empty to clear it)');
    if (args.phone !== undefined && (typeof args.phone !== 'string' || args.phone.length > 30)) throw bridgeError('invalid-args', 'update_customer: phone must be text of at most 30 characters');
    if (args.defaultPage !== undefined && (typeof args.defaultPage !== 'string' || args.defaultPage.length > 200)) throw bridgeError('invalid-args', 'update_customer: defaultPage must be text of at most 200 characters');
    if (args.defaultPageUrl !== undefined && (typeof args.defaultPageUrl !== 'string' || args.defaultPageUrl.length > 500)) throw bridgeError('invalid-args', 'update_customer: defaultPageUrl must be text of at most 500 characters');
    if (args.defaultPageUrl !== undefined && args.defaultPageUrl.trim() !== '' && !/^https?:\/\//i.test(args.defaultPageUrl.trim())) throw bridgeError('invalid-args', 'update_customer: defaultPageUrl must start with http:// or https:// (or be empty to clear it)');
  }
  function validateTextArg(args, kind, key, max, required) {
    if (args[key] === undefined) { if (required) throw bridgeError('invalid-args', kind + ' needs ' + key); return; }
    if (typeof args[key] !== 'string' || args[key].length > max || (required && !args[key].trim())) throw bridgeError('invalid-args', kind + ': ' + key + ' must be text of at most ' + max + ' characters');
  }
  function validateCampaignLabelArgs(args, kind) {
    validateTextArg(args, kind, 'campaignName', 200);
    validateTextArg(args, kind, 'country', 100);
    validateTextArg(args, kind, 'page', 200);
    validateTextArg(args, kind, 'pageId', 100);
    validateTextArg(args, kind, 'pageUrl', 500);
    if (args.pageUrl !== undefined && args.pageUrl.trim() !== '' && !/^https?:\/\//i.test(args.pageUrl.trim())) throw bridgeError('invalid-args', kind + ': pageUrl must start with http:// or https:// (or be empty)');
  }
  function validateAddTransactionArgs(args) {
    const extra = unknownArgs(args, ['customer', 'paid', 'rate', 'date', 'note', 'depositType', 'sourceTxId', 'campaignName', 'country', 'page', 'pageUrl', 'pageId', 'marginPct', 'crossBusinessConfirmed', 'reason']);
    if (extra.length) throw bridgeError('invalid-args', 'add_transaction: unknown arg(s): ' + extra.join(', '));
    validateCustomerRef(args, 'add_transaction');
    /* v2.7.1 — depositType 'carry': the new campaign is funded from
       the customer's held carried-forward dollars (no paid/rate —
       they come from the source's own rate/margin). The choice must
       be explicit; 'regular' is the default and never consumes held
       credit. With several held credits, sourceTxId picks which one;
       with one, it is used directly. */
    if (args.depositType !== undefined && args.depositType !== 'regular' && args.depositType !== 'carry') throw bridgeError('invalid-args', 'add_transaction: depositType must be "regular" or "carry" (got: ' + JSON.stringify(args.depositType) + ')');
    if (args.sourceTxId !== undefined && (typeof args.sourceTxId !== 'string' || !args.sourceTxId.trim())) throw bridgeError('invalid-args', 'add_transaction: sourceTxId must be a transaction id (from get_data)');
    if (args.depositType === 'carry') {
      if (args.paid !== undefined || args.rate !== undefined) throw bridgeError('invalid-args', 'add_transaction: depositType "carry" takes no paid/rate — the BDT comes from the carried source');
    } else {
      if (typeof args.paid !== 'number' || !isFinite(args.paid) || args.paid <= 0) throw bridgeError('invalid-amount', 'add_transaction needs paid (BDT) as a number greater than 0 (got: ' + JSON.stringify(args.paid) + ')');
      if (typeof args.rate !== 'number' || !isFinite(args.rate) || args.rate <= 0) throw bridgeError('invalid-args', 'add_transaction needs rate (৳/$) as a number greater than 0 (got: ' + JSON.stringify(args.rate) + ')');
    }
    if (args.date !== undefined && (typeof args.date !== 'string' || !isValidDateString(args.date))) throw bridgeError('invalid-date', 'add_transaction needs a valid date YYYY-MM-DD (got: ' + JSON.stringify(args.date) + ')');
    if (args.note !== undefined && (typeof args.note !== 'string' || args.note.length > 500)) throw bridgeError('invalid-args', 'add_transaction: note must be text of at most 500 characters');
    validateCampaignLabelArgs(args, 'add_transaction');
    if (args.marginPct !== undefined && (typeof args.marginPct !== 'number' || !isFinite(args.marginPct) || args.marginPct < 0 || args.marginPct > 99)) throw bridgeError('invalid-args', 'add_transaction: marginPct must be a number 0–99 (0 is a genuine 0% margin)');
    if (args.depositType === 'carry' && args.marginPct !== undefined) throw bridgeError('invalid-args', 'add_transaction: depositType "carry" takes no marginPct — margin comes from the carried slices');
    if (args.crossBusinessConfirmed !== undefined && typeof args.crossBusinessConfirmed !== 'boolean') throw bridgeError('invalid-args', 'add_transaction: crossBusinessConfirmed must be true or false');
    validateTextArg(args, 'add_transaction', 'reason', 500);
  }
  /* v2.5.5 — status বদলানো যায় (Running / Completed / Pending / Due):
     'Settled' আর নেই — Complete করলেই হিসাব শেষ (live Additional
     Profit), আর Running/Pending-এ ফেরালেই আগের হিসাব ফিরে আসে। */
  const TX_STATUSES = ['Running', 'Completed', 'Pending', 'Due', 'Carry Forward'];
  const LIFECYCLE_STATUSES = ['Running', 'Paused', 'Completed', 'Archived'];
  function validateUpdateTransactionArgs(args) {
    const extra = unknownArgs(args, ['id', 'paid', 'rate', 'date', 'note', 'status', 'marginPct', 'used', 'campaignName', 'country', 'page', 'pageUrl', 'pageId', 'lifecycleStatus', 'confirmed', 'reason']);
    if (extra.length) throw bridgeError('invalid-args', 'update_transaction: unknown arg(s): ' + extra.join(', '));
    if (typeof args.id !== 'string' || !args.id.trim()) throw bridgeError('invalid-args', 'update_transaction needs a transaction id (from get_data)');
    const fields = ['paid', 'rate', 'date', 'note', 'status', 'marginPct', 'used', 'campaignName', 'country', 'page', 'pageUrl', 'pageId', 'lifecycleStatus'].filter(k => args[k] !== undefined);
    if (!fields.length) throw bridgeError('invalid-args', 'update_transaction: nothing to change — pass at least one of paid, rate, date, note, status, marginPct, used, campaignName, country, page, pageUrl, pageId, lifecycleStatus');
    if (args.status !== undefined && (typeof args.status !== 'string' || !TX_STATUSES.includes(args.status))) throw bridgeError('invalid-args', 'update_transaction: status must be one of ' + TX_STATUSES.join(', ') + ' (got: ' + JSON.stringify(args.status) + ')');
    if (args.paid !== undefined && (typeof args.paid !== 'number' || !isFinite(args.paid) || args.paid < 0)) throw bridgeError('invalid-amount', 'update_transaction: paid must be a number of 0 or more (got: ' + JSON.stringify(args.paid) + ')');
    if (args.rate !== undefined && (typeof args.rate !== 'number' || !isFinite(args.rate) || args.rate <= 0)) throw bridgeError('invalid-args', 'update_transaction: rate must be a number greater than 0 (got: ' + JSON.stringify(args.rate) + ')');
    if (args.date !== undefined && (typeof args.date !== 'string' || !isValidDateString(args.date))) throw bridgeError('invalid-date', 'update_transaction needs a valid date YYYY-MM-DD (got: ' + JSON.stringify(args.date) + ')');
    if (args.note !== undefined && (typeof args.note !== 'string' || args.note.length > 500)) throw bridgeError('invalid-args', 'update_transaction: note must be text of at most 500 characters');
    if (args.marginPct !== undefined && (typeof args.marginPct !== 'number' || !isFinite(args.marginPct) || args.marginPct < 0 || args.marginPct > 99)) throw bridgeError('invalid-args', 'update_transaction: marginPct must be a number 0–99');
    if (args.used !== undefined && (typeof args.used !== 'number' || !isFinite(args.used) || args.used < 0)) throw bridgeError('invalid-amount', 'update_transaction: used must be a number of 0 or more');
    if (args.lifecycleStatus !== undefined && !LIFECYCLE_STATUSES.includes(args.lifecycleStatus)) throw bridgeError('invalid-args', 'update_transaction: lifecycleStatus must be one of ' + LIFECYCLE_STATUSES.join(', ') + ' (got: ' + JSON.stringify(args.lifecycleStatus) + ')');
    if (args.confirmed !== undefined && typeof args.confirmed !== 'boolean') throw bridgeError('invalid-args', 'update_transaction: confirmed must be true or false');
    validateCampaignLabelArgs(args, 'update_transaction');
    validateTextArg(args, 'update_transaction', 'reason', 500);
  }
  /* Phase 2 new-command validators. Confirmation + reason are part of
     the wire shape: a binding/top-up/unmatched command without them
     is rejected at parse time, before db is touched. */
  function validateAddTopupArgs(args) {
    const extra = unknownArgs(args, ['campaignId', 'paid', 'rate', 'marginPct', 'date', 'note', 'reason', 'backdatedApproved']);
    if (extra.length) throw bridgeError('invalid-args', 'add_topup: unknown arg(s): ' + extra.join(', '));
    if (typeof args.campaignId !== 'string' || !args.campaignId.trim()) throw bridgeError('invalid-args', 'add_topup needs campaignId (internal campaign id from get_data/state)');
    if (typeof args.paid !== 'number' || !isFinite(args.paid) || args.paid <= 0) throw bridgeError('invalid-amount', 'add_topup needs paid (BDT) as a number greater than 0');
    if (typeof args.rate !== 'number' || !isFinite(args.rate) || args.rate <= 0) throw bridgeError('invalid-args', 'add_topup needs rate (৳/$) as a number greater than 0');
    if (args.marginPct !== undefined && (typeof args.marginPct !== 'number' || !isFinite(args.marginPct) || args.marginPct < 0 || args.marginPct > 99)) throw bridgeError('invalid-args', 'add_topup: marginPct must be a number 0–99 (0 is a genuine 0% margin)');
    if (args.date !== undefined && (typeof args.date !== 'string' || !isValidDateString(args.date))) throw bridgeError('invalid-date', 'add_topup needs a valid date YYYY-MM-DD');
    if (args.backdatedApproved !== undefined && typeof args.backdatedApproved !== 'boolean') throw bridgeError('invalid-args', 'add_topup: backdatedApproved must be true or false');
    validateTextArg(args, 'add_topup', 'note', 500);
    validateTextArg(args, 'add_topup', 'reason', 500);
  }
  const BINDING_CONFIRMATION_KEYS = ['confirmed', 'campaignId', 'metaCampaignId', 'metaAdAccountId', 'customerName', 'customerCode', 'campaignName', 'campaignNumber', 'country', 'pageName', 'pageId', 'metaCampaignName', 'metaAdAccountName', 'metaStatus', 'remainingUsd', 'effectiveFrom'];
  function validateBindMetaCampaignArgs(args) {
    const extra = unknownArgs(args, ['campaignId', 'action', 'metaCampaignId', 'metaAdAccountId', 'metaCampaignName', 'metaAdAccountName', 'metaCountries', 'metaStatus', 'country', 'pageName', 'pageId', 'pageUrl', 'effectiveFrom', 'confirmation', 'confirmed', 'reason']);
    if (extra.length) throw bridgeError('invalid-args', 'bind_meta_campaign: unknown arg(s): ' + extra.join(', '));
    if (typeof args.campaignId !== 'string' || !args.campaignId.trim()) throw bridgeError('invalid-args', 'bind_meta_campaign needs campaignId (internal campaign id)');
    if (args.action !== undefined && args.action !== 'bind' && args.action !== 'unbind') throw bridgeError('invalid-args', 'bind_meta_campaign: action must be "bind" or "unbind"');
    if (typeof args.reason !== 'string' || !args.reason.trim() || args.reason.length > 500) throw bridgeError('invalid-args', 'bind_meta_campaign needs a reason (1–500 characters) — binding changes are always explained');
    if (args.action === 'unbind') {
      if (args.confirmed !== true) throw bridgeError('confirm-required', 'bind_meta_campaign unbind needs confirmed:true plus a reason');
      return;
    }
    for (const k of ['metaCampaignId', 'metaAdAccountId']) {
      if (typeof args[k] !== 'string' || !args[k].trim() || args[k].trim().length > 100) throw bridgeError('invalid-args', 'bind_meta_campaign needs ' + k + ' as a non-empty string (Meta IDs are never numbers)');
    }
    for (const k of ['metaCampaignName', 'metaAdAccountName', 'metaStatus', 'country', 'pageName', 'pageId']) validateTextArg(args, 'bind_meta_campaign', k, 300);
    validateTextArg(args, 'bind_meta_campaign', 'pageUrl', 500);
    if (args.metaCountries !== undefined && (!Array.isArray(args.metaCountries) || args.metaCountries.length > 50 || args.metaCountries.some(x => typeof x !== 'string' || x.length > 100))) throw bridgeError('invalid-args', 'bind_meta_campaign: metaCountries must be an array of country strings');
    if (args.effectiveFrom !== undefined && (typeof args.effectiveFrom !== 'string' || !isValidDateString(args.effectiveFrom))) throw bridgeError('invalid-date', 'bind_meta_campaign: effectiveFrom must be YYYY-MM-DD');
    const c = args.confirmation;
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw bridgeError('confirm-required', 'bind_meta_campaign needs a confirmation payload — read the confirmation data (customer, campaign/CAMP, country, Page, Meta Campaign ID, ad account, remaining) back and send confirmation:{confirmed:true, campaignId, metaCampaignId, ...}');
    const cExtra = unknownArgs(c, BINDING_CONFIRMATION_KEYS);
    if (cExtra.length) throw bridgeError('invalid-args', 'bind_meta_campaign: unknown confirmation arg(s): ' + cExtra.join(', '));
    if (c.confirmed !== true) throw bridgeError('confirm-required', 'bind_meta_campaign: confirmation.confirmed must be true');
    if (c.campaignId !== args.campaignId) throw bridgeError('invalid-args', 'bind_meta_campaign: confirmation.campaignId must equal campaignId');
    if (typeof c.metaCampaignId !== 'string' || c.metaCampaignId.trim() !== args.metaCampaignId.trim()) throw bridgeError('invalid-args', 'bind_meta_campaign: confirmation.metaCampaignId must equal metaCampaignId');
    if (c.metaAdAccountId !== undefined && (typeof c.metaAdAccountId !== 'string' || c.metaAdAccountId.trim() !== args.metaAdAccountId.trim())) throw bridgeError('invalid-args', 'bind_meta_campaign: confirmation.metaAdAccountId must equal metaAdAccountId');
    if (c.remainingUsd !== undefined && (typeof c.remainingUsd !== 'number' || !isFinite(c.remainingUsd))) throw bridgeError('invalid-args', 'bind_meta_campaign: confirmation.remainingUsd must be a number');
  }
  function validateResolveUnmatchedArgs(args) {
    const extra = unknownArgs(args, ['unmatchedId', 'action', 'campaignId', 'existingExpenseEventId', 'amountUsd', 'confirmed', 'reason']);
    if (extra.length) throw bridgeError('invalid-args', 'resolve_unmatched: unknown arg(s): ' + extra.join(', '));
    if (typeof args.unmatchedId !== 'string' || !args.unmatchedId.trim()) throw bridgeError('invalid-args', 'resolve_unmatched needs unmatchedId (from get_data)');
    if (!['assign', 'resolved-duplicate', 'resolved-invalid-source'].includes(args.action)) throw bridgeError('invalid-args', 'resolve_unmatched: action must be assign, resolved-duplicate or resolved-invalid-source — there is no delete/ignore');
    if (args.confirmed !== true) throw bridgeError('confirm-required', 'resolve_unmatched needs confirmed:true plus a reason');
    if (typeof args.reason !== 'string' || !args.reason.trim() || args.reason.length > 500) throw bridgeError('invalid-args', 'resolve_unmatched needs a reason (1–500 characters)');
    if (args.action === 'assign' && (typeof args.campaignId !== 'string' || !args.campaignId.trim())) throw bridgeError('invalid-args', 'resolve_unmatched assign needs campaignId (the confirmed-bound campaign)');
    if (args.action === 'resolved-duplicate' && (typeof args.existingExpenseEventId !== 'string' || !args.existingExpenseEventId.trim())) throw bridgeError('invalid-args', 'resolve_unmatched resolved-duplicate needs existingExpenseEventId (the event that already recorded this money)');
    if (args.amountUsd !== undefined && (typeof args.amountUsd !== 'number' || !isFinite(args.amountUsd))) throw bridgeError('invalid-amount', 'resolve_unmatched: amountUsd must be a number');
  }

  function validateMigrationArgs(args, kind) {
    const allowed = ['stage', 'migrationId', 'confirmed', 'backupConfirmed', 'reason', 'expectedCustomerCount', 'expectedCampaignCount'];
    const extra = Object.keys(args).filter(k => !allowed.includes(k));
    if (extra.length) throw bridgeError('invalid-args', kind + ': unknown arg(s): ' + extra.join(', '));
    if (args.stage !== undefined && !['faisal', 'shahin', 'all'].includes(args.stage)) {
      throw bridgeError('invalid-args', kind + ': stage must be faisal, shahin or all');
    }
    if (kind === 'migration_apply' && !args.stage) throw bridgeError('invalid-args', 'migration_apply needs stage (faisal first, then shahin)');
    if (args.migrationId !== undefined && (typeof args.migrationId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(args.migrationId))) {
      throw bridgeError('invalid-args', kind + ': migrationId must be a short id string');
    }
    if (kind === 'migration_apply' && !args.migrationId) throw bridgeError('invalid-args', 'migration_apply needs migrationId');
    for (const k of ['expectedCustomerCount', 'expectedCampaignCount']) {
      if (args[k] !== undefined && (!Number.isInteger(args[k]) || args[k] < 0)) throw bridgeError('invalid-args', kind + ': ' + k + ' must be a non-negative integer');
    }
    validateTextArg(args, kind, 'reason', 500, kind === 'migration_apply');
    if (kind === 'migration_apply') {
      if (args.confirmed !== true) throw bridgeError('confirm-required', 'migration_apply needs confirmed:true — it merges duplicate customers and retires codes');
      if (args.backupConfirmed !== true) throw bridgeError('confirm-required', 'migration_apply needs backupConfirmed:true — a fresh verified backup/clone must exist before apply');
    }
  }
  function validateConfirmArgs(args, kind, what) {
    if (args.confirm !== true) throw bridgeError('confirm-required', kind + ' is destructive — it deletes ' + what + '. Pass confirm:true only when the user explicitly asked for this exact deletion.');
  }
  function validateDeleteTransactionArgs(args) {
    const extra = unknownArgs(args, ['id', 'confirm', 'confirmed', 'reason']);
    if (extra.length) throw bridgeError('invalid-args', 'delete_transaction: unknown arg(s): ' + extra.join(', '));
    if (typeof args.id !== 'string' || !args.id.trim()) throw bridgeError('invalid-args', 'delete_transaction needs a transaction id (from get_data)');
    if (args.confirm !== true && args.confirmed !== true) throw bridgeError('confirm-required', 'delete_transaction is destructive — pass confirm:true (or confirmed:true) only when the user explicitly asked for this exact deletion; a campaign with financial history also needs a reason and is deleted with audit + preserved history, never hard-blocked.');
    validateTextArg(args, 'delete_transaction', 'reason', 500);
  }
  function validateDeleteCustomerArgs(args) {
    const extra = unknownArgs(args, ['customer', 'confirm', 'confirmed', 'reason']);
    if (extra.length) throw bridgeError('invalid-args', 'delete_customer: unknown arg(s): ' + extra.join(', '));
    validateCustomerRef(args, 'delete_customer');
    if (args.confirm !== true && args.confirmed !== true) throw bridgeError('confirm-required', 'delete_customer is destructive — pass confirm:true (or confirmed:true) only when the user explicitly asked for this exact deletion; a customer with financial history also needs a reason and is deleted with audit + preserved history, never hard-blocked.');
    validateTextArg(args, 'delete_customer', 'reason', 500);
  }
  function validateMergeMistakenTopupArgs(args) {
    const extra = unknownArgs(args, ['sourceCampaignId', 'targetCampaignId', 'confirmed', 'reason']);
    if (extra.length) throw bridgeError('invalid-args', 'merge_mistaken_topup: unknown arg(s): ' + extra.join(', '));
    for (const k of ['sourceCampaignId', 'targetCampaignId']) {
      if (typeof args[k] !== 'string' || !args[k].trim()) throw bridgeError('invalid-args', 'merge_mistaken_topup needs ' + k + ' (internal campaign id from get_data)');
    }
    if (args.sourceCampaignId.trim() === args.targetCampaignId.trim()) throw bridgeError('invalid-args', 'merge_mistaken_topup: source and target must be different campaigns');
    if (args.confirmed !== true) throw bridgeError('confirm-required', 'merge_mistaken_topup needs confirmed:true plus a reason — read source/target CAMP, paid and remaining back and get the user\'s explicit confirmation first');
    if (typeof args.reason !== 'string' || !args.reason.trim() || args.reason.length > 500) throw bridgeError('invalid-args', 'merge_mistaken_topup needs a reason (1–500 characters)');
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
  /* v2.7.4 — Fund Credit (খরচ) কমান্ডের আর্গ যাচাই: রেট নেই — শুধু
     ডলার, তারিখ, পারপাস, নোট (অ্যাপের Credit ফর্মের মতোই)। */
  function validateAddFundCreditArgs(args) {
    const extra = unknownArgs(args, ['date', 'amountUsd', 'purpose', 'note']);
    if (extra.length) throw bridgeError('invalid-args', 'add_fund_credit: unknown arg(s): ' + extra.join(', '));
    if (typeof args.amountUsd !== 'number' || !isFinite(args.amountUsd) || args.amountUsd <= 0) throw bridgeError('invalid-amount', 'add_fund_credit needs amountUsd as a number greater than 0 (got: ' + JSON.stringify(args.amountUsd) + ')');
    if (typeof args.purpose !== 'string' || !args.purpose.trim() || args.purpose.length > 200) throw bridgeError('invalid-args', 'add_fund_credit needs purpose as text of 1–200 characters');
    if (args.date !== undefined && (typeof args.date !== 'string' || !isValidDateString(args.date))) throw bridgeError('invalid-date', 'add_fund_credit needs a valid date YYYY-MM-DD (got: ' + JSON.stringify(args.date) + ')');
    if (args.note !== undefined && (typeof args.note !== 'string' || args.note.length > 500)) throw bridgeError('invalid-args', 'add_fund_credit: note must be text of at most 500 characters');
  }
  function validateUpdateFundCreditArgs(args) {
    const extra = unknownArgs(args, ['id', 'date', 'amountUsd', 'purpose', 'note']);
    if (extra.length) throw bridgeError('invalid-args', 'update_fund_credit: unknown arg(s): ' + extra.join(', '));
    if (typeof args.id !== 'string' || !args.id.trim()) throw bridgeError('invalid-args', 'update_fund_credit needs a fund credit entry id (from get_data)');
    const fields = ['date', 'amountUsd', 'purpose', 'note'].filter(k => args[k] !== undefined);
    if (!fields.length) throw bridgeError('invalid-args', 'update_fund_credit: nothing to change — pass at least one of date, amountUsd, purpose, note');
    if (args.date !== undefined && (typeof args.date !== 'string' || !isValidDateString(args.date))) throw bridgeError('invalid-date', 'update_fund_credit needs a valid date YYYY-MM-DD (got: ' + JSON.stringify(args.date) + ')');
    if (args.amountUsd !== undefined && (typeof args.amountUsd !== 'number' || !isFinite(args.amountUsd) || args.amountUsd <= 0)) throw bridgeError('invalid-amount', 'update_fund_credit needs amountUsd as a number greater than 0 (got: ' + JSON.stringify(args.amountUsd) + ')');
    if (args.purpose !== undefined && (typeof args.purpose !== 'string' || !args.purpose.trim() || args.purpose.length > 200)) throw bridgeError('invalid-args', 'update_fund_credit: purpose must be text of 1–200 characters');
    if (args.note !== undefined && (typeof args.note !== 'string' || args.note.length > 500)) throw bridgeError('invalid-args', 'update_fund_credit: note must be text of at most 500 characters');
  }
  function validateDeleteFundCreditArgs(args) {
    const extra = unknownArgs(args, ['id', 'confirm']);
    if (extra.length) throw bridgeError('invalid-args', 'delete_fund_credit: unknown arg(s): ' + extra.join(', '));
    if (typeof args.id !== 'string' || !args.id.trim()) throw bridgeError('invalid-args', 'delete_fund_credit needs a fund credit entry id (from get_data)');
    validateConfirmArgs(args, 'delete_fund_credit', 'a fund credit entry');
  }
  function validateSetTotalSpendArgs(args) {
    const extra = unknownArgs(args, ['campaign', 'total', 'metaCampaignId', 'metaAdAccountId', 'expectedCampaignId', 'metaCampaignName', 'date', 'reason']);
    if (extra.length) throw bridgeError('invalid-args', 'set_total_spend: unknown arg(s): ' + extra.join(', '));
    validateMetaAddressArgs(args, 'set_total_spend');
    if (typeof args.total !== 'number' || !isFinite(args.total) || args.total < 0) throw bridgeError('invalid-amount', 'set_total_spend needs total (cumulative used $) as a number of 0 or more (got: ' + JSON.stringify(args.total) + ')');
    if (args.date !== undefined && (typeof args.date !== 'string' || !isValidDateString(args.date))) throw bridgeError('invalid-date', 'set_total_spend needs a valid date YYYY-MM-DD');
    validateTextArg(args, 'set_total_spend', 'reason', 500);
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
      case 'add_fund_credit': validateAddFundCreditArgs(args); break;
      case 'update_fund_credit': validateUpdateFundCreditArgs(args); break;
      case 'delete_fund_credit': validateDeleteFundCreditArgs(args); break;
      case 'set_total_spend': validateSetTotalSpendArgs(args); break;
      case 'add_topup': validateAddTopupArgs(args); break;
      case 'bind_meta_campaign': validateBindMetaCampaignArgs(args); break;
      case 'resolve_unmatched': validateResolveUnmatchedArgs(args); break;
      case 'migration_preview': validateMigrationArgs(args, 'migration_preview'); break;
      case 'migration_apply': validateMigrationArgs(args, 'migration_apply'); break;
      case 'merge_mistaken_topup': validateMergeMistakenTopupArgs(args); break;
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


  /* ---------- Phase 2 helpers ---------- */
  function campaignModel(deps) {
    const CM = (deps && deps.CampaignModel) || CampaignModelNode || (root && root.CampaignModel) || null;
    if (!CM) throw bridgeError('campaign-model-unavailable', 'Phase 2 campaign model is not loaded — campaign-model.js must load before bridge-commands.js');
    return CM;
  }
  function spendMatchMode(db) {
    const m = db && db.settings && db.settings.spendMatchMode;
    return ['legacy-page', 'dual', 'meta-id-only'].includes(m) ? m : 'legacy-page';
  }
  function actor(deps) { return { type: 'mumax', deviceId: '', deviceName: 'drive-bridge' }; }
  function cmdKey(deps, suffix) {
    const id = deps && deps.commandId;
    return id ? 'bridge:' + id + (suffix ? ':' + suffix : '') : '';
  }
  function ensurePhase2Collections(db) {
    for (const k of ['deposits', 'expenseEvents', 'expenseAllocations', 'unmatchedExpenses', 'auditEvents']) {
      if (!Array.isArray(db[k])) db[k] = [];
    }
  }
  function displayCode(CM, c) { return c ? (CM ? CM.displayCustomerCode(c) : (c.code || 'CUST-pending')) : ''; }
  function tryCampaignModel(deps) { return (deps && deps.CampaignModel) || CampaignModelNode || (root && root.CampaignModel) || null; }
  function campaignSummaryFields(CM, tx) {
    return {
      campaignId: tx ? tx.id : '',
      campaignNumber: tx ? (CM ? CM.displayCampaignNumber(tx) : (+tx.campaignNumber > 0 ? 'CAMP-' + String(Math.floor(+tx.campaignNumber)).padStart(4, '0') : 'CAMP-pending')) : '',
      campaignName: tx ? (tx.campaignName || '') : '',
      lifecycleStatus: tx ? (CM ? CM.lifecycleOf(tx) : (tx.lifecycleStatus || '')) : '',
      metaCampaignId: tx ? (tx.metaCampaignId || '') : '',
      metaAdAccountId: tx ? (tx.metaAdAccountId || '') : '',
      metaBindingStatus: tx ? (tx.metaBindingStatus || 'unbound') : ''
    };
  }
  function hasFinancialHistory(db, tx) {
    if (!tx) return false;
    if (+tx.campaignNumber > 0) return true;
    if (tx.metaBindingStatus && tx.metaBindingStatus !== 'unbound') return true;
    if (String(tx.metaCampaignId || '').trim()) return true;
    const hit = list => (list || []).some(r => r && r.campaignId === tx.id);
    return hit(db.deposits) || hit(db.expenseEvents) || hit(db.expenseAllocations) ||
      (db.unmatchedExpenses || []).some(r => r && r.assignedCampaignId === tx.id);
  }
  function protectedError(what) {
    return bridgeError('confirm-required',
      what + ' — this campaign has deposit lots / expense events / a Meta binding / an assigned CAMP number. Owner correction is allowed (never hard-blocked) with confirmed:true plus a reason: the edit/delete is then recorded append-only with audit and preserved history. New money still uses add_topup; spend totals use set_total_spend (Meta-ID addressed). Nothing was changed.');
  }
  /* Eligible automated-spend campaigns for a Page name (dual mode):
     settlement Running + lifecycle Running + identity not needs-review,
     across every customer carrying that Page. Exactly one may match. */
  function eligiblePageCampaigns(db, CM, page) {
    const out = [];
    for (const c of db.customers || []) {
      if (normPage(c.page) !== normPage(page)) continue;
      if (c.identityReviewStatus === 'needs-review') continue;
      for (const tx of db.tx || []) {
        if (tx.customerId !== c.id) continue;
        if (tx.identityReviewStatus === 'needs-review') continue;
        if (!CM.expenseEligibility(tx, 'automated').ok) continue;
        out.push({ customer: c, tx });
      }
    }
    return out;
  }
  function unmatchedResult(db, deps, CM, args, reason, amountUsd, dailyTotalUsd, extra) {
    ensurePhase2Collections(db);
    const un = CM.createUnmatched(db, {
      expenseDate: args.date || deps.Core.todayISO(),
      amountUsd, dailyTotalUsd: dailyTotalUsd == null ? null : dailyTotalUsd,
      metaCampaignId: String(args.metaCampaignId || '').trim(),
      metaAdAccountId: String(args.metaAdAccountId || '').trim(),
      metaCampaignName: args.metaCampaignName || '',
      reason, source: 'bridge', sourceCommandId: (deps && deps.commandId) || '',
      dedupKey: [String(args.metaCampaignId || '').trim(), String(args.metaAdAccountId || '').trim(), args.date || '', args.campaign || ''].join('|')
    }, { actor: actor(deps), idempotencyKey: cmdKey(deps, 'unmatched'), now: deps.nowISO });
    return {
      result: {
        unmatched: true, assigned: false, reason,
        unmatchedId: un.record ? un.record.id : '',
        unmatchedStatus: un.record ? un.record.status : 'pending',
        duplicate: !!un.duplicate,
        amountUsd: r2(amountUsd),
        dailyTotalUsd: dailyTotalUsd == null ? null : r2(dailyTotalUsd),
        date: args.date || deps.Core.todayISO(),
        spendMatchMode: spendMatchMode(db),
        warning: 'UNMATCHED — spend was NOT assigned to any campaign; it is held in the unmatched review area (' + reason + '). Fix the binding/mapping, then resolve_unmatched.',
        ...(extra || {})
      },
      changed: !un.duplicate, outbox: un.changed || []
    };
  }

  function execAddDailySpend(db, args, deps) {
    const Core = deps.Core, SpendImport = deps.SpendImport;
    const amount = Math.round((+args.amount || 0) * 100) / 100;
    if (!isFinite(amount) || amount <= 0) throw bridgeError('invalid-amount', 'amount must be a number greater than 0 (got: ' + JSON.stringify(args.amount) + ')');
    const date = (typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date)) ? args.date : Core.todayISO();
    const mode = spendMatchMode(db);
    const isMeta = args.metaCampaignId !== undefined || args.metaAdAccountId !== undefined;
    if (isMeta && args.campaign !== undefined) throw bridgeError('invalid-args', 'add_daily_spend: never mix Page (campaign) and Meta ID keys in one command');
    ensurePhase2Collections(db);

    /* ---- Meta-ID addressing (any mode): exact resolver, daily-total
       delta/dedup, overspend guard; any failure -> unmatched review,
       never a guess and never a silent error. ---- */
    if (isMeta) {
      const CM = campaignModel(deps);
      if (typeof args.metaCampaignId !== 'string' || typeof args.metaAdAccountId !== 'string') {
        throw bridgeError('invalid-args', 'add_daily_spend: metaCampaignId and metaAdAccountId must both be strings');
      }
      /* First Meta-ID write for a date that already has a legacy
         {date, source:'mcp'} entry: that entry is the previous daily
         total — upgrade its identity so the delta is not double-added.
         Only after the resolver proves the binding. */
      const resolved = CM.resolveMetaExpense(db, {
        metaCampaignId: args.metaCampaignId, metaAdAccountId: args.metaAdAccountId,
        expectedCampaignId: args.expectedCampaignId, expenseDate: date
      });
      if (resolved.ok) {
        const tx0 = resolved.tx;
        const hasMetaEntry = (tx0.spendLog || []).some(e => e && e.date === date && String(e.source || '') === SPEND_SOURCE &&
          String(e.metaCampaignId || '').trim() === args.metaCampaignId.trim());
        if (!hasMetaEntry) {
          const legacy = (tx0.spendLog || []).find(e => e && e.date === date && String(e.source || '') === SPEND_SOURCE && !String(e.metaCampaignId || '').trim());
          if (legacy) {
            legacy.metaCampaignId = args.metaCampaignId.trim();
            legacy.metaAdAccountId = args.metaAdAccountId.trim();
            legacy.campaignId = tx0.id;
            legacy.bindingVersion = 2;
          }
        }
      }
      const r = CM.recordAutomatedMetaSpend(db, {
        date, dailyTotalUsd: amount,
        metaCampaignId: args.metaCampaignId, metaAdAccountId: args.metaAdAccountId,
        metaCampaignName: args.metaCampaignName || '',
        expectedCampaignId: args.expectedCampaignId,
        allowOverspend: !!args.allowOverspend,
        source: SPEND_SOURCE, sourceCommandId: (deps && deps.commandId) || ''
      }, { actor: actor(deps), idempotencyKey: cmdKey(deps, 'meta-spend'), now: deps.nowISO });
      if (!r.ok) {
        return {
          result: {
            unmatched: true, assigned: false, reason: r.reason,
            unmatchedId: r.record ? r.record.id : '',
            unmatchedStatus: r.record ? r.record.status : 'pending',
            date, amountUsd: amount, dailyTotalUsd: amount,
            metaCampaignId: args.metaCampaignId.trim(), metaAdAccountId: args.metaAdAccountId.trim(),
            spendMatchMode: mode, matchMode: 'meta-id',
            warning: 'UNMATCHED — spend was NOT assigned to any campaign; it is held in the unmatched review area (' + r.reason + '). Fix the binding/mapping, then resolve_unmatched.'
          },
          changed: !r.duplicate, outbox: r.changed || []
        };
      }
      const tx = r.tx;
      const c = (db.customers || []).find(x => x.id === tx.customerId);
      const after = Core.calcTx(tx, db.settings);
      tx.updatedAt = deps.nowISO || new Date().toISOString();
      return {
        result: {
          customer: c ? { code: displayCode(CM, c), name: c.name } : null,
          transactionId: tx.id, date, amountAddedUsd: r2(r.delta || 0),
          dailyTotalUsd: amount, previousDailyTotalUsd: r2(r.previousDailyTotalUsd || 0),
          usedUsd: r2(after.used), remainingUsd: r2(after.remaining),
          status: after.status, dueBdt: r2(Math.max(0, -after.remaining) * Core.customerRate(db.settings)),
          overspend: after.remaining < -Core.EPS, duplicate: !!r.duplicate,
          lateSpendAfterPause: !!r.lateSpend, /* v2.8.12 delta reconciled while Paused/Pending */
          spendMatchMode: mode, matchMode: 'meta-id',
          ...campaignSummaryFields(CM, tx)
        },
        changed: !r.duplicate, outbox: r.duplicate ? [] : (r.changed || [{ type: 'tx', id: tx.id }])
      };
    }

    /* ---- Legacy Page addressing, governed by spendMatchMode ---- */
    if (mode === 'meta-id-only') {
      const CM = campaignModel(deps);
      return unmatchedResult(db, deps, CM, { ...args, date }, 'no-match', amount, amount, {
        matchMode: 'legacy-page-rejected', campaign: args.campaign,
        warning: 'UNMATCHED — spendMatchMode is meta-id-only: Page-name spend is rejected to the unmatched review area, never assigned. Resend with metaCampaignId + metaAdAccountId + expectedCampaignId.'
      });
    }
    let target;
    let warning = null;
    if (mode === 'dual') {
      const CM = campaignModel(deps);
      const eligible = eligiblePageCampaigns(db, CM, args.campaign);
      if (eligible.length !== 1) {
        return unmatchedResult(db, deps, CM, { ...args, date }, eligible.length ? 'duplicate-binding' : 'no-match', amount, amount, {
          matchMode: 'legacy-page', campaign: args.campaign, eligibleCampaigns: eligible.map(e => e.tx.id),
          warning: 'UNMATCHED — dual mode: legacy Page spend must resolve to exactly one eligible Running campaign; found ' + eligible.length + ' for Page "' + args.campaign + '". Nothing was assigned; resend Meta-ID addressed or resolve_unmatched after fixing the mapping.'
        });
      }
      target = eligible[0];
      warning = 'LEGACY-PAGE-MATCH (dual mode) — spend matched by Page name "' + args.campaign + '" to exactly one eligible campaign. This path is temporary: switch the sender to metaCampaignId + metaAdAccountId + expectedCampaignId.';
    } else {
      target = deps.resolveSpendCustomer(db, args);
    }
    const c = target.customer, tx = target.tx;
    if (!c || !tx) throw bridgeError('invalid-args', 'add_daily_spend needs a customer with a Running transaction');
    const before = Core.calcTx(tx, db.settings);
    const prevEntry = (tx.spendLog || []).find(e => e && e.date === date && String(e.source || '') === SPEND_SOURCE && !String(e.metaCampaignId || '').trim());
    const prevAmt = prevEntry ? (+prevEntry.amount || 0) : 0;
    const delta = Math.round((amount - prevAmt) * 100) / 100;
    const CM2 = tryCampaignModel(deps);
    if (delta === 0 && prevEntry) {
      return {
        result: {
          customer: { code: displayCode(CM2, c), name: c.name },
          transactionId: tx.id, date: date, amountAddedUsd: 0,
          usedUsd: r2(before.used), remainingUsd: r2(before.remaining),
          status: before.status, dueBdt: r2(Math.max(0, -before.remaining) * Core.customerRate(db.settings)),
          overspend: before.remaining < -Core.EPS, duplicate: true,
          spendMatchMode: mode, matchMode: 'legacy-page', ...(warning ? { warning } : {}),
          ...campaignSummaryFields(CM2, tx)
        },
        changed: false, outbox: []
      };
    }
    if (delta > before.remaining + Core.EPS && !args.allowOverspend) {
      if (mode === 'dual') {
        return unmatchedResult(db, deps, CM2, { ...args, date }, 'guard-mismatch', delta, amount, {
          matchMode: 'legacy-page', campaign: args.campaign, transactionId: tx.id,
          warning: 'UNMATCHED — dual mode legacy Page spend $' + r2(delta).toFixed(2) + ' exceeds remaining $' + r2(before.remaining).toFixed(2) + ' and allowOverspend was not set. Nothing was assigned.'
        });
      }
      throw bridgeError('overspend',
        'spend $' + r2(delta).toFixed(2) + ' for ' + date + ' exceeds the remaining balance $' + r2(before.remaining).toFixed(2) +
        ' for ' + displayCode(CM2, c) + ' (' + c.name + '). Pass allowOverspend:true to record it anyway (it will create a Due).',
        { code: 'overspend', customerCode: displayCode(CM2, c), transactionId: tx.id, amount: r2(delta), remainingUsd: r2(before.remaining) });
    }
    /* Lot/bound/numbered campaigns record an expense event (FIFO
       allocations); a plain legacy campaign keeps the exact old
       applyDatedSpend path. */
    let outbox;
    if (hasFinancialHistory(db, tx)) {
      if (!CM2) throw bridgeError('campaign-model-unavailable', 'Phase 2 campaign model is not loaded — campaign-model.js must load before bridge-commands.js');
      const ev = CM2.recordExpense(db, {
        tx, amountUsd: delta, kind: 'automated-daily-delta', date,
        actor: actor(deps), source: SPEND_SOURCE, mode: 'automated',
        dedupKey: ['', '', date, SPEND_SOURCE].join('|'),
        idempotencyKey: cmdKey(deps, 'page-spend'),
        sourceCommandId: (deps && deps.commandId) || '',
        createOpeningIfNeeded: true,
        spendLogEntry: { date, amount, source: SPEND_SOURCE, campaignId: tx.id },
        now: deps.nowISO, reason: warning || ''
      });
      if (!ev.ok) throw bridgeError(ev.error || 'execution-failed', 'could not record spend: ' + (ev.error || 'unknown'));
      outbox = ev.changed || [{ type: 'tx', id: tx.id }];
      if (warning) {
        const audit = CM2.appendAudit(db, { action: 'spend.legacy-page-match', entityType: 'campaign', entityId: tx.id, customerId: c.id, campaignId: tx.id, newValue: { page: args.campaign, date, amount, delta }, reason: warning, actor: actor(deps), sourceCommandId: (deps && deps.commandId) || '', idempotencyKey: cmdKey(deps, 'legacy-page-audit'), now: deps.nowISO });
        outbox = CM2.mergeChanged(outbox, audit.changed);
      }
    } else {
      const applied = SpendImport.applyDatedSpend(tx, date, amount, SPEND_SOURCE);
      if (!applied.applied) throw bridgeError('invalid-amount', 'could not record spend for ' + date + ' (invalid date or amount)');
      outbox = [{ type: 'tx', id: tx.id }];
      if (warning && CM2) {
        const audit = CM2.appendAudit(db, { action: 'spend.legacy-page-match', entityType: 'campaign', entityId: tx.id, customerId: c.id, campaignId: tx.id, newValue: { page: args.campaign, date, amount, delta: applied.delta }, reason: warning, actor: actor(deps), sourceCommandId: (deps && deps.commandId) || '', idempotencyKey: cmdKey(deps, 'legacy-page-audit'), now: deps.nowISO });
        outbox = CM2.mergeChanged(outbox, audit.changed);
      }
    }
    tx.updatedAt = deps.nowISO || new Date().toISOString();
    const after = Core.calcTx(tx, db.settings);
    return {
      result: {
        customer: { code: displayCode(CM2, c), name: c.name },
        transactionId: tx.id, date: date, amountAddedUsd: r2(delta),
        usedUsd: r2(after.used), remainingUsd: r2(after.remaining),
        status: after.status, dueBdt: r2(Math.max(0, -after.remaining) * Core.customerRate(db.settings)),
        overspend: after.remaining < -Core.EPS, duplicate: false,
        spendMatchMode: mode, matchMode: 'legacy-page', ...(warning ? { warning } : {}),
        ...campaignSummaryFields(CM2, tx)
      },
      changed: true, outbox
    };
  }

  function execAddCustomer(db, args, deps) {
    const Core = deps.Core;
    const CM = campaignModel(deps);
    ensurePhase2Collections(db);
    const custName = String(args.name || '').trim();
    if (!custName) throw bridgeError('invalid-args', 'add_customer needs a name');
    const dup = (db.customers || []).find(x => (x.name || '').toLowerCase() === custName.toLowerCase());
    if (dup) throw bridgeError('duplicate-customer', 'a customer named "' + custName + '" already exists (' + displayCode(CM, dup) + ') — use that customer instead of adding a duplicate', { code: 'duplicate', existingCode: displayCode(CM, dup) });
    /* Phase 2 pending-number flow: NO final CUST code is allocated
       locally (nextCustId is retired as an allocator). The customer is
       CUST-pending until the Firestore reservation assigns a number;
       the stable reservation request id is retained for audit/retry. */
    const page = String(args.page || args.defaultPage || '').trim();
    const nc = {
      id: Core.uid(), code: '', codeStatus: 'pending-sync', name: custName,
      page, pageUrl: String(args.pageUrl || args.defaultPageUrl || '').trim(),
      defaultPage: String(args.defaultPage || page).trim(),
      defaultPageUrl: String(args.defaultPageUrl || args.pageUrl || '').trim(),
      phone: String(args.phone || '').trim(), carriedForward: [],
      identityVersion: 2, updatedAt: deps.nowISO || new Date().toISOString()
    };
    CM.preparePendingCustomer(nc);
    db.customers.push(nc);
    const audit = CM.appendAudit(db, { action: 'customer.create-pending', entityType: 'customer', entityId: nc.id, customerId: nc.id, newValue: { name: nc.name, codeStatus: nc.codeStatus, numberReservationRequestId: nc.numberReservationRequestId }, actor: actor(deps), sourceCommandId: (deps && deps.commandId) || '', idempotencyKey: cmdKey(deps, 'add-customer-audit'), now: deps.nowISO });
    return {
      result: {
        code: displayCode(CM, nc), codeStatus: nc.codeStatus,
        numberReservationRequestId: nc.numberReservationRequestId,
        id: nc.id, name: nc.name, page: nc.page, pageUrl: nc.pageUrl, phone: nc.phone
      },
      changed: true, outbox: CM.mergeChanged([{ type: 'customers', id: nc.id }], audit.changed)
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
    const byId = (db.customers || []).find(c => c.id === q);
    if (byId) return byId;
    const byCode = (db.customers || []).find(c => String(c.code || '').trim() && String(c.code || '').trim().toLowerCase() === q.toLowerCase());
    if (byCode) return byCode;
    const matches = (db.customers || []).filter(c => normPage(c.page) === normPage(q));
    if (!matches.length) throw bridgeError('customer-not-found', 'no customer with code or Page "' + q + '"');
    if (matches.length > 1) throw bridgeError('multiple-customers', 'more than one customer has Page "' + q + '" — use the customer code (CUST-xxx) instead');
    return matches[0];
  }
  function customerPublic(c) {
    return {
      code: c.code || 'CUST-pending', codeStatus: c.codeStatus || (c.code ? 'assigned' : 'pending-sync'),
      id: c.id, name: c.name, page: c.page || '', pageUrl: c.pageUrl || '',
      defaultPage: c.defaultPage || '', defaultPageUrl: c.defaultPageUrl || '', phone: c.phone || ''
    };
  }

  function execUpdateCustomer(db, args, deps) {
    const c = resolveCustomerByCodeOrPage(db, args.customer);
    const changed = {};
    if (args.name !== undefined) {
      const nm = String(args.name).trim();
      const dup = (db.customers || []).find(x => x.id !== c.id && (x.name || '').toLowerCase() === nm.toLowerCase());
      if (dup) throw bridgeError('duplicate-customer', 'a customer named "' + nm + '" already exists (' + (dup.code || 'CUST-pending') + ') — rename to a different name', { code: 'duplicate', existingCode: dup.code || 'CUST-pending' });
      changed.name = { from: c.name, to: nm }; c.name = nm;
    }
    if (args.page !== undefined) { changed.page = { from: c.page || '', to: String(args.page).trim() }; c.page = String(args.page).trim(); }
    if (args.pageUrl !== undefined) { changed.pageUrl = { from: c.pageUrl || '', to: String(args.pageUrl).trim() }; c.pageUrl = String(args.pageUrl).trim(); }
    if (args.phone !== undefined) { changed.phone = { from: c.phone || '', to: String(args.phone).trim() }; c.phone = String(args.phone).trim(); }
    if (args.defaultPage !== undefined) { changed.defaultPage = { from: c.defaultPage || '', to: String(args.defaultPage).trim() }; c.defaultPage = String(args.defaultPage).trim(); }
    if (args.defaultPageUrl !== undefined) { changed.defaultPageUrl = { from: c.defaultPageUrl || '', to: String(args.defaultPageUrl).trim() }; c.defaultPageUrl = String(args.defaultPageUrl).trim(); }
    c.updatedAt = deps.nowISO || new Date().toISOString();
    return { result: { customer: customerPublic(c), changed }, changed: true, outbox: [{ type: 'customers', id: c.id }] };
  }

  function execAddTransaction(db, args, deps) {
    const Core = deps.Core;
    const CM = campaignModel(deps);
    ensurePhase2Collections(db);
    const c = resolveCustomerByCodeOrPage(db, args.customer);
    const now = deps.nowISO || new Date().toISOString();
    const page = String(args.page !== undefined ? args.page : (c.page || c.defaultPage || '')).trim();
    function newCampaignShell(extra) {
      const nt = {
        id: Core.uid(), createdAt: now,
        date: args.date || Core.todayISO(), customerId: c.id, page,
        pageUrl: String(args.pageUrl !== undefined ? args.pageUrl : (c.pageUrl || c.defaultPageUrl || '')).trim(),
        pageId: String(args.pageId || '').trim(),
        campaignName: String(args.campaignName || '').trim(),
        country: String(args.country || '').trim(),
        used: 0, status: 'Running', lifecycleStatus: 'Running',
        note: String(args.note || '').trim(),
        metaCampaignId: '', metaCampaignName: '', metaAdAccountId: '', metaAdAccountName: '',
        metaCountries: [], metaBindingStatus: 'unbound',
        updatedAt: now, ...(extra || {})
      };
      /* CAMP-pending until the reservation assigns a number; binding,
         receipt and WhatsApp stay blocked while pending (D2). */
      CM.preparePendingCampaign(nt);
      return nt;
    }
    /* depositType 'carry': only a campaign created this way USES the
       held fund. Slice path (lot campaigns) creates one target lot per
       FIFO slice and finalizes the source; legacy held entries keep
       the aggregate split (CM.consumeCarryForward delegates to
       Core.consumeHeldEntry + Core.finalizeCarriedSources there). Cross-business transfer needs explicit
       confirmation + reason, checked BEFORE anything mutates. */
    if (args.depositType === 'carry') {
      if (args.paid !== undefined || args.rate !== undefined) throw bridgeError('invalid-args', 'add_transaction: depositType "carry" takes no paid/rate — the BDT comes from the carried source');
      const entries = Core.heldEntries(c);
      const sourceTxId = args.sourceTxId || (entries.length === 1 ? entries[0].sourceTxId : undefined);
      if (!sourceTxId) throw bridgeError('invalid-args', 'add_transaction: depositType "carry" needs sourceTxId — the customer has ' + entries.length + ' held credit(s), pick one (use get_data to list them)');
      const split = CM.carryForwardSplit(db, c, sourceTxId);
      if (!split.ok) throw bridgeError('invalid-args', 'add_transaction: no held credit for sourceTxId "' + sourceTxId + '"');
      const sourceTx = (db.tx || []).find(x => x.id === sourceTxId);
      const crossBusiness = !!(sourceTx && String(sourceTx.page || '').trim() && page && String(sourceTx.page).trim() !== page);
      if (crossBusiness && (!args.crossBusinessConfirmed || !String(args.reason || '').trim())) {
        throw bridgeError('cross-business-confirmation-required',
          'add_transaction: carry-forward from "' + String(sourceTx.page).trim() + '" to "' + page + '" crosses businesses — pass crossBusinessConfirmed:true and a reason, with source/target shown to the user first. Nothing was changed.');
      }
      const nt = newCampaignShell({
        paid: split.paid, rate: split.rate, marginPct: split.marginPct,
        marginExplicit: split.marginExplicit === true,
        carriedFrom: split.sources
      });
      db.tx.push(nt);
      const consumed = CM.consumeCarryForward(db, c, sourceTxId, nt, {
        actor: actor(deps), crossBusiness, crossBusinessConfirmed: !!args.crossBusinessConfirmed,
        reason: args.reason || '', date: nt.date, now: deps.nowISO,
        idempotencyKey: cmdKey(deps, 'carry-consume')
      });
      if (!consumed.ok) {
        db.tx = db.tx.filter(x => x.id !== nt.id);
        throw bridgeError(consumed.error || 'execution-failed', 'add_transaction: could not use the held credit (' + (consumed.error || 'unknown') + ')');
      }
      const k = Core.calcTx(nt, db.settings);
      return {
        result: {
          transactionId: nt.id, customer: { code: displayCode(CM, c), name: c.name },
          date: nt.date, paid: nt.paid, rate: nt.rate,
          dollars: r2(k.dollars), remainingUsd: r2(k.remaining), status: k.status,
          depositType: 'carry', crossBusiness,
          carriedFrom: (consumed.sources || split.sources).map(sx => ({ amount: sx.amount, sourceTxId: sx.sourceTxId, sourceName: sx.sourceName || '' })),
          finalizedSourceIds: (consumed.finalized || []).map(f => f.id),
          depositLotIds: (consumed.targetLots || []).map(l => l.id),
          ...campaignSummaryFields(CM, nt)
        },
        changed: true,
        outbox: CM.mergeChanged([{ type: 'tx', id: nt.id }, { type: 'customers', id: c.id }], consumed.changed)
      };
    }
    const marginPct = args.marginPct !== undefined ? +args.marginPct : +((db.settings || {}).marginPct || 0);
    const nt = newCampaignShell({
      paid: +args.paid, rate: +args.rate, marginPct, marginExplicit: true
    });
    db.tx.push(nt);
    /* Initial deposit lot — the campaign's money history starts here;
       tx.paid/rate/marginPct are its reconciled projection. */
    const lot = CM.recordDepositLot(db, {
      tx: nt, kind: 'initial', paidBdt: +args.paid, marginPct, marginExplicit: true,
      rate: +args.rate, date: nt.date, actor: actor(deps),
      note: nt.note, reason: args.reason || '',
      idempotencyKey: cmdKey(deps, 'initial-lot'), now: deps.nowISO, settleDue: false
    });
    if (!lot.ok) {
      db.tx = db.tx.filter(x => x.id !== nt.id);
      throw bridgeError(lot.error || 'execution-failed', 'add_transaction: could not record the initial deposit lot (' + (lot.error || 'unknown') + ')');
    }
    const k = Core.calcTx(nt, db.settings);
    return {
      result: {
        transactionId: nt.id, customer: { code: displayCode(CM, c), name: c.name },
        date: nt.date, paid: nt.paid, rate: nt.rate, marginPct: nt.marginPct,
        dollars: r2(k.dollars), remainingUsd: r2(k.remaining), status: k.status,
        depositType: 'regular', depositLotId: lot.record ? lot.record.id : '',
        ...campaignSummaryFields(CM, nt)
      },
      changed: true, outbox: CM.mergeChanged([{ type: 'tx', id: nt.id }], lot.changed)
    };
  }

  function execUpdateTransaction(db, args, deps) {
    const Core = deps.Core;
    const CM = campaignModel(deps);
    ensurePhase2Collections(db);
    if (args.status !== undefined && (typeof args.status !== 'string' || !TX_STATUSES.includes(args.status))) throw bridgeError('invalid-args', 'update_transaction: status must be one of ' + TX_STATUSES.join(', ') + ' (got: ' + JSON.stringify(args.status) + ')');
    if (args.lifecycleStatus !== undefined && !LIFECYCLE_STATUSES.includes(args.lifecycleStatus)) throw bridgeError('invalid-args', 'update_transaction: lifecycleStatus must be one of ' + LIFECYCLE_STATUSES.join(', '));
    let tx = (db.tx || []).find(x => x.id === args.id);
    if (!tx) throw bridgeError('not-found', 'no transaction with id "' + args.id + '" (use get_data to list transaction ids)');
    let c = (db.customers || []).find(x => x.id === tx.customerId);
    const isProtected = hasFinancialHistory(db, tx);
    /* v2.8.11 owner access: money fields on a history campaign are
       never hard-blocked and never silently overwritten — with
       confirmed:true + reason they go through the append-only
       correction (superseded lots, expense correction event, audit).
       Without confirmation/reason nothing changes. Legacy no-history
       campaigns keep the old direct edit. */
    const moneyFields = ['paid', 'rate', 'marginPct', 'used'].filter(k => args[k] !== undefined);
    const ownerCorrection = isProtected && moneyFields.length > 0;
    if (ownerCorrection && (args.confirmed !== true || !String(args.reason || '').trim())) {
      throw protectedError('update_transaction cannot overwrite ' + moneyFields.join(', ') + ' without confirmed:true and a reason');
    }
    const nextStatus = args.status !== undefined ? args.status : (tx.status || 'Running');
    const nextLifecycle = args.lifecycleStatus;
    if (nextLifecycle === 'Archived') {
      if (args.confirmed !== true) throw bridgeError('confirm-required', 'update_transaction: archiving needs confirmed:true (history is preserved; unarchive returns to Completed)');
      if (nextStatus !== 'Completed' && nextStatus !== 'Carry Forward') throw bridgeError('invalid-args', 'update_transaction: only a Completed or finalized Carry Forward campaign can be archived');
    }
    if (nextLifecycle === 'Completed' && nextStatus !== 'Completed' && nextStatus !== 'Carry Forward') throw bridgeError('invalid-args', 'update_transaction: lifecycleStatus Completed conflicts with status ' + nextStatus + ' — complete the campaign (status Completed) or keep lifecycle Running/Paused');
    if ((nextLifecycle === 'Running' || nextLifecycle === 'Paused') && (nextStatus === 'Completed' || nextStatus === 'Carry Forward') && CM.lifecycleOf(tx) !== 'Archived') throw bridgeError('invalid-args', 'update_transaction: lifecycleStatus ' + nextLifecycle + ' conflicts with status ' + nextStatus + ' — reopen first (status Running), then set lifecycle');
    /* Carry-forward leftover is validated on prospective values BEFORE
       anything mutates. */
    if (nextStatus === 'Carry Forward' && (args.status !== undefined || moneyFields.length)) {
      const prospective = { ...tx };
      for (const k of moneyFields) prospective[k] = +args[k];
      if (args.marginPct !== undefined) prospective.marginExplicit = true;
      const lf = (CM.hasLots(db, tx.id) && !moneyFields.length)
        ? CM.remainingSlices(db, tx).reduce((sum, x) => sum + x.dollars, 0)
        : Core.carryForwardLeftover(prospective, db.settings);
      if (!(lf > Core.EPS)) throw bridgeError('invalid-args', 'update_transaction: no leftover to carry forward (remaining $' + r2(lf).toFixed(2) + ')');
    }
    const changed = {};
    let outbox = [{ type: 'tx', id: tx.id }];
    const wasCfBefore = tx.status === 'Carry Forward';
    let correctionLotId = '';
    if (ownerCorrection) {
      const moneyBefore = { paid: tx.paid, rate: tx.rate, marginPct: tx.marginPct, used: tx.used };
      const corr = CM.correctCampaignMoney(db, {
        campaignId: tx.id,
        paid: args.paid !== undefined ? +args.paid : undefined,
        rate: args.rate !== undefined ? +args.rate : undefined,
        marginPct: args.marginPct !== undefined ? +args.marginPct : undefined,
        used: args.used !== undefined ? +args.used : undefined,
        confirmed: true, reason: args.reason, actor: actor(deps),
        sourceCommandId: (deps && deps.commandId) || '',
        idempotencyKey: cmdKey(deps, 'money-correction'), now: deps.nowISO
      });
      if (!corr.ok) throw bridgeError(corr.error || 'execution-failed', 'update_transaction owner correction rejected (' + (corr.error || 'unknown') + ') — nothing was changed');
      correctionLotId = corr.correctionLotId || '';
      outbox = CM.mergeChanged(outbox, corr.changed);
      /* Clone-commit replaced db contents: re-find live records. */
      tx = (db.tx || []).find(x => x.id === args.id);
      c = (db.customers || []).find(x => x.id === tx.customerId);
      for (const k of moneyFields) changed[k] = { from: moneyBefore[k] === undefined ? '' : moneyBefore[k], to: tx[k] };
    }
    const setField = (key, value) => { changed[key] = { from: tx[key] === undefined ? '' : tx[key], to: value }; tx[key] = value; };
    if (!ownerCorrection && args.paid !== undefined) setField('paid', +args.paid);
    if (!ownerCorrection && args.rate !== undefined) setField('rate', +args.rate);
    if (!ownerCorrection && args.marginPct !== undefined) { setField('marginPct', +args.marginPct); tx.marginExplicit = true; }
    if (!ownerCorrection && args.used !== undefined) setField('used', +args.used);
    if (args.date !== undefined) setField('date', args.date);
    if (args.note !== undefined) setField('note', String(args.note).trim());
    if (args.campaignName !== undefined) setField('campaignName', String(args.campaignName).trim());
    if (args.country !== undefined) setField('country', String(args.country).trim());
    if (args.page !== undefined) setField('page', String(args.page).trim());
    if (args.pageUrl !== undefined) setField('pageUrl', String(args.pageUrl).trim());
    if (args.pageId !== undefined) setField('pageId', String(args.pageId).trim());

    const wasCf = tx.status === 'Carry Forward';
    if (args.status !== undefined && args.status !== tx.status) {
      changed.status = { from: tx.status || '', to: args.status };
      if (wasCf) {
        const v = CM.voidCarryForward(db, tx, { actor: actor(deps), reason: args.reason || '', idempotencyKey: cmdKey(deps, 'void-carry'), now: deps.nowISO });
        outbox = CM.mergeChanged(outbox, v.changed);
      }
      if (args.status === 'Carry Forward') {
        const r = CM.applyCarryForward(db, tx, { actor: actor(deps), reason: args.reason || '', idempotencyKey: cmdKey(deps, 'hold-carry'), now: deps.nowISO });
        if (!r.ok) throw bridgeError('invalid-args', 'update_transaction: no leftover to carry forward (' + (r.error || 'unknown') + ')');
        outbox = CM.mergeChanged(outbox, r.changed);
      } else {
        tx.status = args.status;
        if (args.status === 'Completed') tx.lifecycleStatus = 'Completed';
        else if (args.status === 'Pending') tx.lifecycleStatus = 'Paused';
        else if (args.status === 'Running' || args.status === 'Due') tx.lifecycleStatus = 'Running';
      }
    } else if (!ownerCorrection && tx.status === 'Carry Forward' && moneyFields.length) {
      /* Legacy re-hold: held amount must match the new leftover. */
      const v = CM.voidCarryForward(db, tx, { actor: actor(deps), reason: args.reason || '', idempotencyKey: cmdKey(deps, 'void-carry'), now: deps.nowISO });
      outbox = CM.mergeChanged(outbox, v.changed);
      const r = CM.applyCarryForward(db, tx, { actor: actor(deps), reason: args.reason || '', idempotencyKey: cmdKey(deps, 'hold-carry'), now: deps.nowISO });
      if (!r.ok) throw bridgeError('invalid-args', 'update_transaction: no leftover to carry forward (remaining $' + Core.calcTx(tx, db.settings).remaining.toFixed(2) + ')');
      outbox = CM.mergeChanged(outbox, r.changed);
    }
    if (nextLifecycle !== undefined && nextLifecycle !== CM.lifecycleOf(tx)) {
      const from = CM.lifecycleOf(tx);
      /* setLifecycle also reconciles settlement for Completed/Running;
         archive/unarchive keep settlement history. When status was set
         in the same command it already agrees (validated above). */
      if (!(nextLifecycle === 'Running' && (tx.status === 'Completed' || tx.status === 'Carry Forward') && args.status === undefined && CM.lifecycleOf(tx) === 'Archived')) {
        const r = CM.setLifecycle(db, tx, nextLifecycle, {
          actor: actor(deps), confirmed: args.confirmed === true, reason: args.reason || '',
          idempotencyKey: cmdKey(deps, 'lifecycle'), now: deps.nowISO
        });
        if (!r.ok) throw bridgeError(r.error || 'invalid-args', 'update_transaction: lifecycle change rejected (' + (r.error || 'unknown') + ')');
        outbox = CM.mergeChanged(outbox, r.changed);
      } else {
        /* Unarchive: Archived -> Completed settlement display. */
        const r = CM.setLifecycle(db, tx, 'Completed', {
          actor: actor(deps), confirmed: true, reason: args.reason || 'Unarchive',
          idempotencyKey: cmdKey(deps, 'lifecycle'), now: deps.nowISO
        });
        if (!r.ok) throw bridgeError(r.error || 'invalid-args', 'update_transaction: unarchive rejected (' + (r.error || 'unknown') + ')');
        outbox = CM.mergeChanged(outbox, r.changed);
      }
      changed.lifecycleStatus = { from, to: tx.lifecycleStatus };
    }
    const nonMoneyChanged = Object.keys(changed).some(k => !moneyFields.includes(k));
    if ((isProtected && nonMoneyChanged) || args.campaignName !== undefined || args.country !== undefined || args.page !== undefined) {
      const audit = CM.appendAudit(db, {
        action: 'campaign.update', entityType: 'campaign', entityId: tx.id,
        customerId: tx.customerId, campaignId: tx.id,
        oldValue: Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.from])),
        newValue: Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.to])),
        reason: args.reason || '', actor: actor(deps),
        sourceCommandId: (deps && deps.commandId) || '',
        idempotencyKey: cmdKey(deps, 'update-audit'), now: deps.nowISO
      });
      outbox = CM.mergeChanged(outbox, audit.changed);
    }
    tx.updatedAt = deps.nowISO || new Date().toISOString();
    const k = Core.calcTx(tx, db.settings);
    const heldForTx = c ? Core.heldEntries(c).filter(e => e.sourceTxId === tx.id).reduce((sum, e) => sum + (+e.amount || 0), 0) : 0;
    if (tx.status === 'Carry Forward' || wasCf || wasCfBefore) outbox = CM.mergeChanged(outbox, [{ type: 'customers', id: tx.customerId }]);
    return {
      result: {
        transactionId: tx.id, customer: c ? { code: displayCode(CM, c), name: c.name } : null, changed,
        paid: k.paid, rate: k.rate, dollars: r2(k.dollars), used: r2(k.used),
        remainingUsd: r2(k.remaining), status: k.status, settlementStatus: tx.status,
        carriedForwardUsd: r2(heldForTx), heldCreditUsd: c ? r2(Core.heldCredit(c)) : 0,
        ...(correctionLotId ? { correctionLotId, ownerCorrection: true } : {}),
        ...campaignSummaryFields(CM, tx)
      },
      changed: true, outbox
    };
  }

  function execDeleteTransaction(db, args, deps) {
    const Core = deps.Core;
    const CM = campaignModel(deps);
    const tx = (db.tx || []).find(x => x.id === args.id);
    if (!tx) throw bridgeError('not-found', 'no transaction with id "' + args.id + '" (use get_data to list transaction ids)');
    ensurePhase2Collections(db);
    /* v2.8.11 owner access: a history campaign is deletable with
       confirm/confirmed + reason — tombstone + audit, CAMP number
       retired, lots/events/allocations/audit preserved. Without a
       reason nothing changes. Legacy no-history delete is unchanged. */
    if (hasFinancialHistory(db, tx) || String(args.reason || '').trim()) {
      if (args.confirm !== true && args.confirmed !== true) throw bridgeError('confirm-required', 'delete_transaction needs confirm:true (or confirmed:true) plus a reason');
      if (!String(args.reason || '').trim()) throw protectedError('delete_transaction needs a reason');
      const r = CM.deleteCampaign(db, {
        campaignId: tx.id, confirmed: true, reason: args.reason, actor: actor(deps),
        sourceCommandId: (deps && deps.commandId) || '',
        idempotencyKey: cmdKey(deps, 'delete-campaign'), now: deps.nowISO
      });
      if (!r.ok) throw bridgeError(r.error || 'execution-failed', 'delete_transaction rejected (' + (r.error || 'unknown') + ') — nothing was changed');
      const c = (db.customers || []).find(x => x.id === r.deleted.customerId);
      return {
        result: {
          deleted: {
            transactionId: r.deleted.campaignId, campaignNumber: r.deleted.campaignNumber,
            customer: c ? { code: displayCode(CM, c), name: c.name } : null,
            date: r.deleted.date, paid: r.deleted.paid, dollars: r.deleted.dollars, used: r.deleted.used,
            historyPreserved: true
          },
          duplicate: !!r.duplicate
        },
        changed: !r.duplicate, outbox: r.changed || [], tombstones: r.tombstones
      };
    }
    const k = Core.calcTx(tx, db.settings);
    const c = (db.customers || []).find(x => x.id === tx.customerId);
    const deleted = {
      transactionId: tx.id, customer: c ? { code: c.code, name: c.name } : null,
      date: tx.date || '', paid: k.paid, dollars: r2(k.dollars), used: r2(k.used)
    };
    const wasCf = tx.status === 'Carry Forward';
    if (wasCf) Core.voidCarryForward(db, tx);
    db.tx = (db.tx || []).filter(x => x.id !== tx.id);
    return { result: { deleted }, changed: true, outbox: wasCf ? [{ type: 'customers', id: tx.customerId }] : [], tombstones: [{ type: 'tx', id: tx.id }] };
  }

  function execDeleteCustomer(db, args, deps) {
    const CM = campaignModel(deps);
    const c = resolveCustomerByCodeOrPage(db, args.customer);
    ensurePhase2Collections(db);
    const txs = (db.tx || []).filter(x => x.customerId === c.id);
    const protectedTxs = txs.filter(x => hasFinancialHistory(db, x));
    const sliceHeld = (c.carriedForward || []).some(e => e && Array.isArray(e.slices) && e.slices.length);
    /* v2.8.11 owner access: history customers are deletable with
       confirm/confirmed + reason — campaigns cascade-delete with
       audit, CAMP numbers and customer code retired, append-only
       history preserved. Without a reason nothing changes. */
    if (protectedTxs.length || sliceHeld || String(args.reason || '').trim()) {
      if (args.confirm !== true && args.confirmed !== true) throw bridgeError('confirm-required', 'delete_customer needs confirm:true (or confirmed:true) plus a reason');
      if (!String(args.reason || '').trim()) throw protectedError('delete_customer needs a reason — customer ' + (c.code || 'CUST-pending') + ' has ' + protectedTxs.length + ' campaign(s) with financial history');
      const r = CM.deleteCustomer(db, {
        customerId: c.id, confirmed: true, reason: args.reason, actor: actor(deps),
        sourceCommandId: (deps && deps.commandId) || '',
        idempotencyKey: cmdKey(deps, 'delete-customer'), now: deps.nowISO
      });
      if (!r.ok) throw bridgeError(r.error || 'execution-failed', 'delete_customer rejected (' + (r.error || 'unknown') + ') — nothing was changed');
      return {
        result: {
          deleted: {
            code: r.deleted.code, id: r.deleted.customerId, name: r.deleted.name, page: r.deleted.page,
            transactions: r.deleted.campaignIds.length, transactionIds: r.deleted.campaignIds,
            historyPreserved: true
          },
          duplicate: !!r.duplicate
        },
        changed: !r.duplicate, outbox: r.changed || [], tombstones: r.tombstones
      };
    }
    const deleted = {
      code: c.code || 'CUST-pending', id: c.id, name: c.name, page: c.page || '',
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

  /* v2.7.4 — Fund Credit (খরচ) এন্ট্রি: ফান্ড থেকে বাদ যায়
     (fundSummary: remaining − credit)। মোছা tombstone দিয়ে যায় —
     অ্যাপের হাতে মোছার মতোই (deleteDoc + tombstone), merge-এ ফিরে
     আসে না। */
  function execAddFundCredit(db, args, deps) {
    const Core = deps.Core;
    const nc = {
      id: Core.uid(), date: args.date || Core.todayISO(),
      amountUsd: +args.amountUsd, purpose: String(args.purpose).trim(),
      note: String(args.note || '').trim(),
      createdAt: deps.nowISO || new Date().toISOString(), deviceId: ''
    };
    db.fundCredit = db.fundCredit || [];
    db.fundCredit.push(nc);
    return {
      result: { fundCreditId: nc.id, date: nc.date, amountUsd: nc.amountUsd, purpose: nc.purpose, note: nc.note },
      changed: true, outbox: [{ type: 'fundCredit', id: nc.id }]
    };
  }

  function execUpdateFundCredit(db, args, deps) {
    const f = (db.fundCredit || []).find(x => x.id === args.id);
    if (!f) throw bridgeError('not-found', 'no fund credit entry with id "' + args.id + '" (use get_data to list fund credit ids)');
    const changed = {};
    if (args.date !== undefined) { changed.date = { from: f.date || '', to: args.date }; f.date = args.date; }
    if (args.amountUsd !== undefined) { changed.amountUsd = { from: +f.amountUsd || 0, to: +args.amountUsd }; f.amountUsd = +args.amountUsd; }
    if (args.purpose !== undefined) { changed.purpose = { from: f.purpose || '', to: String(args.purpose).trim() }; f.purpose = String(args.purpose).trim(); }
    if (args.note !== undefined) { changed.note = { from: f.note || '', to: String(args.note).trim() }; f.note = String(args.note).trim(); }
    f.updatedAt = deps.nowISO || new Date().toISOString();
    return {
      result: { fundCreditId: f.id, changed, date: f.date, amountUsd: f.amountUsd, purpose: f.purpose, note: f.note },
      changed: true, outbox: [{ type: 'fundCredit', id: f.id }]
    };
  }

  function execDeleteFundCredit(db, args, deps) {
    const f = (db.fundCredit || []).find(x => x.id === args.id);
    if (!f) throw bridgeError('not-found', 'no fund credit entry with id "' + args.id + '" (use get_data to list fund credit ids)');
    const deleted = { fundCreditId: f.id, date: f.date || '', amountUsd: +f.amountUsd || 0, purpose: f.purpose || '', note: f.note || '' };
    db.fundCredit = (db.fundCredit || []).filter(x => x.id !== f.id);
    return { result: { deleted }, changed: true, outbox: [], tombstones: [{ type: 'fundCredit', id: f.id }] };
  }

  function execSetTotalSpend(db, args, deps) {
    const Core = deps.Core;
    const CM = campaignModel(deps);
    ensurePhase2Collections(db);
    const mode = spendMatchMode(db);
    const total = Math.max(0, +args.total || 0);
    const date = args.date || Core.todayISO();
    const isMeta = args.metaCampaignId !== undefined || args.metaAdAccountId !== undefined;
    if (isMeta && args.campaign !== undefined) throw bridgeError('invalid-args', 'set_total_spend: never mix Page (campaign) and Meta ID keys in one command');

    function applyTotal(c, tx, matchMode, warning) {
      const before = Core.calcTx(tx, db.settings);
      let outbox;
      if (hasFinancialHistory(db, tx) || matchMode === 'meta-id') {
        /* Exact-campaign correction event (delta vs current used,
           FIFO consume/release) — never a direct used overwrite.
           Paused/Pending settling spend needs a reason (§8.3). */
        const ev = CM.recordExpense(db, {
          tx, totalUsd: total, kind: 'set-total-delta', date,
          actor: actor(deps), source: 'bridge-set-total', mode: 'manual',
          metaCampaignId: String(args.metaCampaignId || tx.metaCampaignId || '').trim(),
          metaAdAccountId: String(args.metaAdAccountId || tx.metaAdAccountId || '').trim(),
          idempotencyKey: cmdKey(deps, 'set-total'),
          sourceCommandId: (deps && deps.commandId) || '',
          createOpeningIfNeeded: true, reason: args.reason || warning || '', now: deps.nowISO
        });
        if (!ev.ok) {
          if (ev.error === 'reason-required') throw bridgeError('reason-required', 'set_total_spend: campaign is Paused/Pending (settling) — pass a reason for this final-spend correction');
          throw bridgeError(ev.error || 'execution-failed', 'set_total_spend rejected (' + (ev.error || 'unknown') + ') — Completed/Archived/Carry Forward campaigns cannot receive spend; reopen first if truly needed');
        }
        outbox = ev.changed || [{ type: 'tx', id: tx.id }];
        if (warning) {
          const audit = CM.appendAudit(db, { action: 'spend.legacy-page-match', entityType: 'campaign', entityId: tx.id, customerId: c.id, campaignId: tx.id, newValue: { page: args.campaign, total }, reason: warning, actor: actor(deps), sourceCommandId: (deps && deps.commandId) || '', idempotencyKey: cmdKey(deps, 'legacy-page-audit'), now: deps.nowISO });
          outbox = CM.mergeChanged(outbox, audit.changed);
        }
      } else {
        tx.used = total;
        outbox = [{ type: 'tx', id: tx.id }];
        if (warning) {
          const audit = CM.appendAudit(db, { action: 'spend.legacy-page-match', entityType: 'campaign', entityId: tx.id, customerId: c.id, campaignId: tx.id, newValue: { page: args.campaign, total }, reason: warning, actor: actor(deps), sourceCommandId: (deps && deps.commandId) || '', idempotencyKey: cmdKey(deps, 'legacy-page-audit'), now: deps.nowISO });
          outbox = CM.mergeChanged(outbox, audit.changed);
        }
      }
      tx.updatedAt = deps.nowISO || new Date().toISOString();
      const after = Core.calcTx(tx, db.settings);
      return {
        result: {
          customer: { code: displayCode(CM, c), name: c.name },
          transactionId: tx.id, previousUsedUsd: r2(before.used), usedUsd: r2(after.used),
          remainingUsd: r2(after.remaining), status: after.status,
          dueBdt: r2(Math.max(0, -after.remaining) * Core.customerRate(db.settings)),
          spendMatchMode: mode, matchMode, ...(warning ? { warning } : {}),
          ...campaignSummaryFields(CM, tx)
        },
        changed: true, outbox
      };
    }

    if (isMeta) {
      if (typeof args.metaCampaignId !== 'string' || typeof args.metaAdAccountId !== 'string') throw bridgeError('invalid-args', 'set_total_spend: metaCampaignId and metaAdAccountId must both be strings');
      const metaId = args.metaCampaignId.trim();
      const matches = (db.tx || []).filter(x => x.metaBindingStatus === 'active' && String(x.metaCampaignId || '').trim() === metaId);
      let reason = null, tx = null;
      if (!matches.length) reason = 'no-match';
      else if (matches.length > 1) reason = 'duplicate-binding';
      else {
        tx = matches[0];
        if (String(tx.metaAdAccountId || '').trim() !== args.metaAdAccountId.trim()) reason = 'account-mismatch';
        else if (args.expectedCampaignId && args.expectedCampaignId !== tx.id) reason = 'guard-mismatch';
        else if (tx.identityReviewStatus === 'needs-review') reason = 'identity-needs-review';
      }
      if (reason) {
        return unmatchedResult(db, deps, CM, { ...args, date }, reason, total, null, {
          matchMode: 'meta-id', totalUsd: total,
          warning: 'UNMATCHED — set_total_spend was NOT applied to any campaign (' + reason + '); the total is held in the unmatched review area. Fix the binding/guard, then resolve_unmatched or resend.'
        });
      }
      const c = (db.customers || []).find(x => x.id === tx.customerId);
      return applyTotal(c, tx, 'meta-id', null);
    }

    if (mode === 'meta-id-only') {
      return unmatchedResult(db, deps, CM, { ...args, date }, 'no-match', total, null, {
        matchMode: 'legacy-page-rejected', campaign: args.campaign, totalUsd: total,
        warning: 'UNMATCHED — spendMatchMode is meta-id-only: Page-name set_total_spend is rejected to the unmatched review area, never applied. Resend Meta-ID addressed.'
      });
    }
    if (mode === 'dual') {
      const eligible = eligiblePageCampaigns(db, CM, args.campaign);
      if (eligible.length !== 1) {
        return unmatchedResult(db, deps, CM, { ...args, date }, eligible.length ? 'duplicate-binding' : 'no-match', total, null, {
          matchMode: 'legacy-page', campaign: args.campaign, totalUsd: total, eligibleCampaigns: eligible.map(e => e.tx.id),
          warning: 'UNMATCHED — dual mode: legacy Page set_total_spend must resolve to exactly one eligible Running campaign; found ' + eligible.length + '. Nothing was applied.'
        });
      }
      return applyTotal(eligible[0].customer, eligible[0].tx, 'legacy-page',
        'LEGACY-PAGE-MATCH (dual mode) — set_total_spend matched by Page name "' + args.campaign + '" to exactly one eligible campaign. Switch the sender to Meta-ID addressing.');
    }
    const target = deps.resolveSpendCustomer(db, args);
    if (!target.customer || !target.tx) throw bridgeError('invalid-args', 'set_total_spend needs a customer with a Running transaction');
    return applyTotal(target.customer, target.tx, 'legacy-page', null);
  }

  /* ---------- Phase 2 new commands ---------- */
  function execAddTopup(db, args, deps) {
    const Core = deps.Core;
    const CM = campaignModel(deps);
    ensurePhase2Collections(db);
    const tx = (db.tx || []).find(x => x.id === args.campaignId);
    if (!tx) throw bridgeError('not-found', 'no campaign with id "' + args.campaignId + '" (use get_data to list campaign ids)');
    if (tx.status === 'Completed' || tx.status === 'Carry Forward' || CM.lifecycleOf(tx) === 'Archived') {
      throw bridgeError('invalid-args', 'add_topup: campaign is ' + tx.status + '/' + CM.lifecycleOf(tx) + ' — reopen it first, or create a new campaign; a top-up never silently reopens settlement');
    }
    const date = args.date || Core.todayISO();
    const lots = CM.activeLots(db, tx.id);
    const latestLotDate = lots.reduce((m, l) => (String(l.date || '') > m ? String(l.date) : m), '');
    if (latestLotDate && date < latestLotDate && !args.backdatedApproved) {
      const preview = CM.backdatedPreview(db, tx, { paidBdt: +args.paid, marginPct: args.marginPct !== undefined ? +args.marginPct : +((db.settings || {}).marginPct || 0), rate: +args.rate, date });
      throw bridgeError('backdated-approval-required',
        'add_topup: date ' + date + ' is before the latest deposit lot (' + latestLotDate + ') — backdated deposits can reallocate FIFO consumption. Preview: used $' + preview.usedUsd + ', due $' + preview.dueBalance + ', wouldReallocate=' + preview.wouldReallocate + '. Resend with backdatedApproved:true only after the user approves this preview.');
    }
    const marginPct = args.marginPct !== undefined ? +args.marginPct : +((db.settings || {}).marginPct || 0);
    const before = Core.calcTx(tx, db.settings);
    const lot = CM.recordDepositLot(db, {
      tx, kind: 'topup', paidBdt: +args.paid, marginPct, marginExplicit: true,
      rate: +args.rate, date, actor: actor(deps), note: String(args.note || '').trim(),
      reason: args.reason || '', createOpeningIfNeeded: true,
      backdatedApproved: !!args.backdatedApproved,
      idempotencyKey: cmdKey(deps, 'topup-lot'), now: deps.nowISO
    });
    if (!lot.ok) throw bridgeError(lot.error || 'execution-failed', 'add_topup rejected (' + (lot.error || 'unknown') + ')');
    tx.updatedAt = deps.nowISO || new Date().toISOString();
    const after = Core.calcTx(tx, db.settings);
    const c = (db.customers || []).find(x => x.id === tx.customerId);
    return {
      result: {
        transactionId: tx.id, customer: c ? { code: displayCode(CM, c), name: c.name } : null,
        depositLotId: lot.record ? lot.record.id : '', duplicate: !!lot.duplicate,
        paid: tx.paid, rate: tx.rate, marginPct: tx.marginPct,
        dollars: r2(after.dollars), usedUsd: r2(after.used),
        previousRemainingUsd: r2(before.remaining), remainingUsd: r2(after.remaining),
        status: after.status, ...campaignSummaryFields(CM, tx)
      },
      changed: !lot.duplicate, outbox: lot.changed || []
    };
  }

  function execBindMetaCampaign(db, args, deps) {
    const CM = campaignModel(deps);
    ensurePhase2Collections(db);
    const tx = (db.tx || []).find(x => x.id === args.campaignId);
    if (!tx) throw bridgeError('not-found', 'no campaign with id "' + args.campaignId + '" (use get_data to list campaign ids)');
    if (args.action === 'unbind') {
      if (args.confirmed !== true || !String(args.reason || '').trim()) throw bridgeError('confirm-required', 'bind_meta_campaign unbind needs confirmed:true plus a reason');
      const r = CM.unbindMetaCampaign(db, tx, { actor: actor(deps), reason: args.reason, idempotencyKey: cmdKey(deps, 'unbind'), now: deps.nowISO });
      if (!r.ok) throw bridgeError(r.error || 'execution-failed', 'bind_meta_campaign unbind rejected (' + (r.error || 'unknown') + ')');
      tx.updatedAt = deps.nowISO || new Date().toISOString();
      return { result: { transactionId: tx.id, action: 'unbind', ...campaignSummaryFields(CM, tx) }, changed: true, outbox: r.changed };
    }
    const binding = {
      metaCampaignId: args.metaCampaignId, metaAdAccountId: args.metaAdAccountId,
      metaCampaignName: args.metaCampaignName || '', metaAdAccountName: args.metaAdAccountName || '',
      metaCountries: args.metaCountries || [], metaStatus: args.metaStatus || '',
      country: args.country || '', pageName: args.pageName || '', pageId: args.pageId || '',
      pageUrl: args.pageUrl || '', effectiveFrom: args.effectiveFrom || ''
    };
    const r = CM.bindMetaCampaign(db, tx, binding, args.confirmation, {
      actor: actor(deps), reason: args.reason,
      sourceCommandId: (deps && deps.commandId) || '',
      idempotencyKey: cmdKey(deps, 'bind'), now: deps.nowISO
    });
    if (!r.ok) {
      const d = r.confirmationData || CM.bindingConfirmationData(db, tx, binding);
      throw bridgeError(r.error || 'execution-failed',
        'bind_meta_campaign rejected (' + (r.error || 'unknown') + '). Confirmation data to read back and confirm: customer ' + d.customerName + ' (' + d.customerCode + '), campaign "' + d.campaignName + '" ' + d.campaignNumber + ' [' + d.campaignId + '], country ' + (d.country || '-') + ', Page ' + (d.pageName || '-') + (d.pageId ? ' (' + d.pageId + ')' : '') + ', Meta Campaign ID ' + d.metaCampaignId + ', ad account ' + d.metaAdAccountId + (d.metaAdAccountName ? ' (' + d.metaAdAccountName + ')' : '') + ', Meta name "' + (d.metaCampaignName || '-') + '", Meta status ' + (d.metaStatus || '-') + ', remaining $' + d.remainingUsd + ', effective from ' + d.effectiveFrom + '. Nothing was bound.');
    }
    tx.updatedAt = deps.nowISO || new Date().toISOString();
    return {
      result: { transactionId: tx.id, action: 'bind', confirmationData: r.confirmationData, ...campaignSummaryFields(CM, tx) },
      changed: true, outbox: r.changed
    };
  }

  function execResolveUnmatched(db, args, deps) {
    const CM = campaignModel(deps);
    ensurePhase2Collections(db);
    const r = CM.resolveUnmatched(db, args.unmatchedId, {
      action: args.action, campaignId: args.campaignId,
      existingExpenseEventId: args.existingExpenseEventId,
      amountUsd: args.amountUsd, confirmed: args.confirmed === true, reason: args.reason
    }, { actor: actor(deps), idempotencyKey: cmdKey(deps, 'resolve-unmatched'), now: deps.nowISO });
    if (!r.ok) throw bridgeError(r.error || 'execution-failed', 'resolve_unmatched rejected (' + (r.error || 'unknown') + ') — assign requires the campaign to already carry the confirmed active binding for this Meta Campaign ID');
    const rec = r.record;
    return {
      result: {
        unmatchedId: rec.id, status: rec.status,
        assignedCampaignId: rec.assignedCampaignId || '',
        assignedExpenseEventId: rec.assignedExpenseEventId || '',
        amountUsd: r2(rec.amountUsd), reason: rec.reason,
        assignedAmountUsd: (() => { const e = (db.expenseEvents || []).find(x => x.id === rec.assignedExpenseEventId); return e ? r2(e.amountUsd) : 0; })(),
        unmatchedPending: (db.unmatchedExpenses || []).filter(x => x.status === 'pending').length
      },
      changed: true, outbox: r.changed
    };
  }

  /* ---------- v2.5.5 — Complete → Additional Profit (live) ----------
     There is NO settle/unsettle command any more. Marking a transaction
     'Completed' (via update_transaction, or the app UI) makes its
     leftover (received − used) Additional Profit automatically — it is
     DERIVED from the order (Core.profitSummary), not a ledger. Changing
     the status back to Running/Pending restores the ordinary accounting.
     The old settle_transaction / unsettle_transaction commands (v2.5.3 /
     v2.5.4) were removed in v2.5.5; sending one now is 'unknown-kind'. */
  function migrationArgs(args, deps) {
    return {
      stage: args.stage || 'all',
      migrationId: args.migrationId || 'v280-final-migration',
      expectedCustomerCount: args.expectedCustomerCount,
      expectedCampaignCount: args.expectedCampaignCount,
      reason: args.reason || 'Approved final migration',
      actor: actor(deps), now: deps.nowISO, approvedBy: 'user'
    };
  }
  function execMigrationPreview(db, args, deps) {
    const CM = campaignModel(deps);
    ensurePhase2Collections(db);
    const r = CM.migrationPreview(db, migrationArgs(args, deps));
    if (!r.ok) throw bridgeError(r.error || 'migration-preview-failed', 'migration_preview failed (' + (r.error || 'unknown') + ') — nothing was changed');
    return { result: r, changed: false, outbox: [] };
  }
  function execMigrationApply(db, args, deps) {
    const CM = campaignModel(deps);
    ensurePhase2Collections(db);
    const r = CM.applyMigration(db, { ...migrationArgs(args, deps), approved: true });
    if (!r.ok) throw bridgeError(r.error || 'migration-apply-failed', 'migration_apply failed (' + (r.error || 'unknown') + ') — local data was not partially changed');
    return {
      result: {
        stage: r.stage, migrationId: r.migrationId, duplicate: !!r.duplicate,
        firestoreSeeded: !!(deps && deps.migrationFirestoreSeeded),
        status: r.status, merges: r.merges, numbering: r.numbering,
        reservations: r.reservations, retirements: r.retirements,
        nextCustomerNumber: r.nextCustomerNumber, nextCampaignNumber: r.nextCampaignNumber,
        report: r.report, survivingFigures: r.survivingFigures,
        warning: deps && deps.migrationFirestoreSeeded ? '' : 'Local apply only: Firestore numbering seed was not confirmed by the app adapter.'
      },
      changed: r.changed.length > 0, outbox: r.changed, tombstones: r.tombstones
    };
  }


  function execMergeMistakenTopup(db, args, deps) {
    const Core = deps.Core;
    const CM = campaignModel(deps);
    ensurePhase2Collections(db);
    const r = CM.mergeMistakenTopup(db, {
      sourceCampaignId: args.sourceCampaignId, targetCampaignId: args.targetCampaignId,
      confirmed: args.confirmed === true, reason: args.reason, actor: actor(deps),
      sourceCommandId: (deps && deps.commandId) || '',
      idempotencyKey: cmdKey(deps, 'merge-topup'), now: deps.nowISO
    });
    if (!r.ok) throw bridgeError(r.error || 'execution-failed', 'merge_mistaken_topup rejected (' + (r.error || 'unknown') + ') — source must be same-customer, unbound, unused, with active lots; target must be Running. Nothing was changed.');
    const src = (db.tx || []).find(x => x.id === args.sourceCampaignId);
    const tgt = (db.tx || []).find(x => x.id === args.targetCampaignId);
    const c = tgt ? (db.customers || []).find(x => x.id === tgt.customerId) : null;
    const describe = tx => tx ? {
      ...campaignSummaryFields(CM, tx), status: tx.status, lifecycleStatus: CM.lifecycleOf(tx),
      paid: r2(tx.paid), used: r2(tx.used), remainingUsd: r2(Core.calcTx(tx, db.settings).remaining)
    } : null;
    return {
      result: {
        duplicate: !!r.duplicate,
        customer: c ? { code: displayCode(CM, c), name: c.name } : null,
        source: describe(src), target: describe(tgt),
        movedPaid: r.movedPaid, movedDollars: r.movedDollars, movedLots: r.movedLots,
        beforeTotals: r.beforeTotals, afterTotals: r.afterTotals, checks: r.checks
      },
      changed: !r.duplicate, outbox: r.changed || []
    };
  }

  function execGetData(db, args, deps) {
    const copy = v => JSON.parse(JSON.stringify(v == null ? [] : v));
    return {
      result: {
        generatedAt: deps.nowISO || new Date().toISOString(),
        counts: {
          customers: (db.customers || []).length, transactions: (db.tx || []).length,
          fund: (db.fund || []).length, fundCredit: (db.fundCredit || []).length, dollarPurchases: (db.dollarPurchases || []).length,
          deposits: (db.deposits || []).length, expenseEvents: (db.expenseEvents || []).length,
          expenseAllocations: (db.expenseAllocations || []).length,
          unmatchedExpenses: (db.unmatchedExpenses || []).length,
          auditEvents: (db.auditEvents || []).length
        },
        spendMatchMode: spendMatchMode(db),
        unmatchedPending: (db.unmatchedExpenses || []).filter(x => x && x.status === 'pending').length,
        customers: copy(db.customers), transactions: copy(db.tx),
        fund: copy(db.fund), fundCredit: copy(db.fundCredit), dollarPurchases: copy(db.dollarPurchases),
        deposits: copy(db.deposits), expenseEvents: copy(db.expenseEvents),
        expenseAllocations: copy(db.expenseAllocations),
        unmatchedExpenses: copy(db.unmatchedExpenses), auditEvents: copy(db.auditEvents),
        /* v2.5.5 — Additional Profit is derived (Completed orders), not a
           ledger: the live total + per-order entries, same shape as before. */
        additionalProfit: deps.Core.profitSummary(db)
      },
      changed: false, outbox: []
    };
  }

  /* যাচাই করা কমান্ড চালানো — kind অনুযায়ী dispatch। Bridge পথে
     parseCommandFile আগেই যাচাই করেছে; MCP পথে নিজের args আসে। */
  function executeCommand(db, command, deps) {
    if (!command || typeof command !== 'object' || Array.isArray(command)) throw bridgeError('not-an-object', 'command must be a JSON object');
    /* Command id drives per-record idempotency keys + sourceCommandId,
       so a replayed command cannot create a second money event even
       if the executed-id memory was lost. */
    deps = { ...(deps || {}), commandId: (deps && deps.commandId) || command.id || '' };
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
      case 'add_fund_credit': return execAddFundCredit(db, command.args || {}, deps);
      case 'update_fund_credit': return execUpdateFundCredit(db, command.args || {}, deps);
      case 'delete_fund_credit': return execDeleteFundCredit(db, command.args || {}, deps);
      case 'set_total_spend': return execSetTotalSpend(db, command.args || {}, deps);
      case 'add_topup': return execAddTopup(db, command.args || {}, deps);
      case 'bind_meta_campaign': return execBindMetaCampaign(db, command.args || {}, deps);
      case 'resolve_unmatched': return execResolveUnmatched(db, command.args || {}, deps);
      case 'migration_preview': return execMigrationPreview(db, command.args || {}, deps);
      case 'migration_apply': return execMigrationApply(db, command.args || {}, deps);
      case 'merge_mistaken_topup': return execMergeMistakenTopup(db, command.args || {}, deps);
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
    execAddFundCredit, execUpdateFundCredit, execDeleteFundCredit,
    execAddTopup, execBindMetaCampaign, execResolveUnmatched, execMigrationPreview, execMigrationApply, execMergeMistakenTopup,
    spendMatchMode, hasFinancialHistory, eligiblePageCampaigns, LIFECYCLE_STATUSES
  };
});
