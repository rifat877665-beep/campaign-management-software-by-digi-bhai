'use strict';
/* Campaign Management Software by Digi Bhai — Drive bridge command tests (v2.4.0)
   1. Pure: file naming, command parsing/validation (good / malformed /
      unknown kind / missing id / wrong arg types / forbidden settings),
      executed-id store (cap 200, survives a settings round-trip =
      restart), auto-refresh toggle default ON.
   2. Bridge executors: add_daily_spend dedup (same date+amount ->
      duplicate:true, no change; changed amount -> delta only),
      overspend, customer-not-found, no-Running-tx; add_customer
      (+ duplicate name); update_setting allow-list (baseRate / fund /
      unknown setting rejected, safe change applied).
   3. (v2.4.4: MCP তুলে দেওয়া হয়েছে — shared-with-MCP পরীক্ষাটি
      এখন bridge-only: একই allow-list অবজেক্ট, আর bridge দিয়ে
      লেখা খরচ দ্বিতীয়বার bridge-এ ডুপ্লিকেট ধরা পড়ে।)
   4. Drive client against a MOCK Drive server (local HTTP): list
      command files (result files excluded, old-first), download,
      upload result round-trip, delete (consumed = never runs twice).
   No real Google account, no real Drive, no network, no Firebase.
   Never the real data.json (temp dirs only). */
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Core = require('../src/core.js');
const SpendImport = require('../src/spend-import.js');
const Bridge = require('../src/bridge-commands.js');
const DU = require('../src/drive-updater.js');

function seedDb() {
  const db = Core.defaultDb();
  db.customers = [
    { id: 'c-rahim', code: 'CUST-001', name: 'Rahim Uddin', page: 'Rahim Shop', phone: '01711111111' },
    { id: 'c-karim', code: 'CUST-002', name: 'Karim Mia', page: 'Karim Store', phone: '01822222222' }
  ];
  db.tx = [
    { id: 'tx-1', date: '2026-12-01', customerId: 'c-rahim', page: 'Rahim Shop', paid: 10000, marginPct: 23, rate: 136.5, used: 10, status: 'Running', note: '' },
    { id: 'tx-2', date: '2026-11-20', customerId: 'c-karim', page: 'Karim Store', paid: 5000, marginPct: 23, rate: 136.5, used: 20, status: 'Completed', note: '' }
  ];
  db.fund = [{ id: 'f-1', date: '2026-12-01', source: 'bKash', rate: 130, usd: 100, note: '' }];
  return db;
}
// tx-1: net 7700 / 136.5 = 56.41 dollars; used 10 -> remaining 46.41.
function bridgeDeps(db, nowISO) {
  return {
    Core, SpendImport,
    resolveSpendCustomer: (d, args) => Bridge.resolveSpendCustomerByPage(d, args, { SpendImport }),
    nowISO: nowISO || '2026-12-06T01:30:00.000Z'
  };
}
function goodCmd(over) {
  return {
    id: 'mumax-20261206-013000-a1b2',
    kind: 'add_daily_spend',
    args: { date: '2026-12-06', campaign: 'Rahim Shop', amount: 5 },
    requestedAt: '2026-12-06T01:30:00.000Z',
    requestedBy: 'mumax',
    ...(over || {})
  };
}

/* ---------- 1. file naming ---------- */
assert.strictEqual(Bridge.commandFileName('abc-1'), 'cmd-abc-1.json');
assert.strictEqual(Bridge.resultFileName('abc-1'), 'cmd-abc-1.result.json');
assert.strictEqual(Bridge.isCommandFileName('cmd-abc-1.json'), true);
assert.strictEqual(Bridge.isCommandFileName('cmd-abc-1.result.json'), false, 'result files are never commands');
assert.strictEqual(Bridge.isCommandFileName('mycmd-abc.json'), false, 'must start with cmd-');
assert.strictEqual(Bridge.isCommandFileName('cmd-abc.txt'), false, 'must end with .json');
assert.strictEqual(Bridge.isResultFileName('cmd-abc-1.result.json'), true);
assert.strictEqual(Bridge.commandIdFromFileName('cmd-abc-1.json'), 'abc-1');
assert.strictEqual(Bridge.commandIdFromFileName('cmd-abc-1.result.json'), null);
assert.strictEqual(Bridge.commandIdFromFileName('state.json'), null);
console.log('bridge naming: ok');

/* ---------- 2. parse + validate ---------- */
(function parseValidate() {
  const good = Bridge.parseCommandFile(JSON.stringify(goodCmd()));
  assert.strictEqual(good.ok, true, 'good command must parse');
  assert.strictEqual(good.command.id, 'mumax-20261206-013000-a1b2');
  assert.strictEqual(good.command.kind, 'add_daily_spend');

  const bad = (text, code) => {
    const r = Bridge.parseCommandFile(text);
    assert.strictEqual(r.ok, false, 'must reject: ' + text);
    assert.strictEqual(r.error, code, 'expected ' + code + ', got ' + r.error + ' for ' + text);
  };
  bad('{not json', 'malformed-json');
  bad('[1,2]', 'not-an-object');
  bad(JSON.stringify(goodCmd({ id: undefined })), 'invalid-id');
  bad(JSON.stringify(goodCmd({ id: '../etc/passwd' })), 'invalid-id');
  bad(JSON.stringify(goodCmd({ id: 'a/b' })), 'invalid-id');
  bad(JSON.stringify(goodCmd({ id: '' })), 'invalid-id');
  bad(JSON.stringify(goodCmd({ kind: 'delete_all' })), 'unknown-kind');
  bad(JSON.stringify(goodCmd({ kind: 'send_whatsapp' })), 'unknown-kind');
  bad(JSON.stringify(goodCmd({ requestedBy: 'someone-else' })), 'invalid-requested-by');
  bad(JSON.stringify(goodCmd({ requestedAt: 'yesterday' })), 'invalid-args');
  bad(JSON.stringify(goodCmd({ args: 'nope' })), 'invalid-args');
  bad(JSON.stringify(goodCmd({ args: { date: '2026-12-06', campaign: 'Rahim Shop', amount: '5' } })), 'invalid-amount');
  bad(JSON.stringify(goodCmd({ args: { date: '2026-12-06', campaign: 'Rahim Shop', amount: 0 } })), 'invalid-amount');
  bad(JSON.stringify(goodCmd({ args: { date: '2026-12-06', campaign: 'Rahim Shop', amount: -3 } })), 'invalid-amount');
  bad(JSON.stringify(goodCmd({ args: { date: '06/12/2026', campaign: 'Rahim Shop', amount: 5 } })), 'invalid-date');
  bad(JSON.stringify(goodCmd({ args: { date: '2026-02-30', campaign: 'Rahim Shop', amount: 5 } })), 'invalid-date');
  bad(JSON.stringify(goodCmd({ args: { date: '2026-13-01', campaign: 'Rahim Shop', amount: 5 } })), 'invalid-date');
  bad(JSON.stringify(goodCmd({ args: { date: '2026-12-06', campaign: '  ', amount: 5 } })), 'invalid-args');
  bad(JSON.stringify(goodCmd({ args: { date: '2026-12-06', campaign: 'Rahim Shop', amount: 5, fund: 100 } })), 'invalid-args');
  bad(JSON.stringify(goodCmd({ args: { date: '2026-12-06', campaign: 'Rahim Shop', amount: 5, allowOverspend: 'yes' } })), 'invalid-args');
  // get_state takes no args
  bad(JSON.stringify({ id: 'x-1', kind: 'get_state', args: { foo: 1 } }), 'invalid-args');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'x-1', kind: 'get_state' })).ok, true, 'get_state with no args is valid');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'x-1', kind: 'get_state', args: {} })).ok, true);
  // add_customer
  bad(JSON.stringify({ id: 'x-2', kind: 'add_customer', args: { name: '' } }), 'invalid-args');
  bad(JSON.stringify({ id: 'x-2', kind: 'add_customer', args: { name: 'A', page: 'P', delete: true } }), 'invalid-args');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'x-2', kind: 'add_customer', args: { name: 'New Person', page: 'New Page', phone: '019' } })).ok, true);
  // update_setting: forbidden + invalid values are caught at parse time too
  bad(JSON.stringify({ id: 'x-3', kind: 'update_setting', args: { settings: { baseRate: 140 } } }), 'forbidden-setting');
  bad(JSON.stringify({ id: 'x-3', kind: 'update_setting', args: { settings: { fund: 100 } } }), 'forbidden-setting');
  bad(JSON.stringify({ id: 'x-3', kind: 'update_setting', args: { settings: { mcpEnabled: true } } }), 'forbidden-setting');
  bad(JSON.stringify({ id: 'x-3', kind: 'update_setting', args: { settings: { deleteAll: true } } }), 'forbidden-setting');
  bad(JSON.stringify({ id: 'x-3', kind: 'update_setting', args: { settings: { marginPct: 150 } } }), 'invalid-setting-value');
  bad(JSON.stringify({ id: 'x-3', kind: 'update_setting', args: { settings: { language: 'xx' } } }), 'invalid-setting-value');
  bad(JSON.stringify({ id: 'x-3', kind: 'update_setting', args: { settings: { templates: { bogus: 'hi' } } } }), 'invalid-args');
  bad(JSON.stringify({ id: 'x-3', kind: 'update_setting', args: {} }), 'invalid-args');
  assert.strictEqual(Bridge.parseCommandFile(JSON.stringify({ id: 'x-3', kind: 'update_setting', args: { settings: { theme: 'dark', marginPct: 20 } } })).ok, true);
  console.log('bridge parse/validate: ok (malformed / unknown kind / missing id / wrong types / forbidden settings rejected)');
})();

/* ---------- 3. settings allow-list (direct) ---------- */
(function settingsAllowList() {
  const changes = Bridge.validateSettingsUpdate({ theme: 'dark', lowBalanceUsd: 10, ownerName: '  Digi Bhai ', templates: { update: 'hi {name}' } });
  assert.strictEqual(changes.theme, 'dark');
  assert.strictEqual(changes.lowBalanceUsd, 10);
  assert.strictEqual(changes.ownerName, 'Digi Bhai', 'ownerName is trimmed');
  assert.strictEqual(changes.templates.update, 'hi {name}');
  const throws = (obj, code, fragment) => {
    let e = null;
    try { Bridge.validateSettingsUpdate(obj); } catch (err) { e = err; }
    assert.ok(e && e.isBridgeError, 'must throw a bridge error for ' + JSON.stringify(obj));
    assert.strictEqual(e.code, code, 'expected code ' + code + ', got ' + e.code);
    if (fragment) assert.ok(e.message.includes(fragment), 'error must mention "' + fragment + '": ' + e.message);
    return e;
  };
  throws({ baseRate: 140 }, 'forbidden-setting', 'baseRate');
  throws({ fundLoaded: 5 }, 'forbidden-setting', 'fund');
  throws({ mcpEnabled: false }, 'forbidden-setting', 'mcpEnabled');
  throws({ deviceName: 'x' }, 'forbidden-setting', 'deviceName');
  throws({ someToken: 'x' }, 'forbidden-setting', 'secret');
  throws({ unknownKey: 1 }, 'forbidden-setting', 'not an allowed setting');
  throws({ marginPct: 100 }, 'invalid-setting-value', 'marginPct');
  throws({ lowFundUsd: -1 }, 'invalid-setting-value', 'lowFundUsd');
  throws({ theme: 'pink' }, 'invalid-setting-value', 'theme');
  throws({ templates: { nope: 'x' } }, 'invalid-args', 'unknown template');
  throws({ templates: { update: '' } }, 'invalid-args', 'template "update"');
  throws({}, 'invalid-args', 'nothing to change');
  console.log('bridge settings allow-list: ok (baseRate / fund / deletes / unknown keys rejected)');
})();

/* ---------- 4. executed-id store ---------- */
(function executedIds() {
  assert.deepStrictEqual(Bridge.loadExecutedIds({}), []);
  assert.deepStrictEqual(Bridge.loadExecutedIds({ bridgeExecutedIds: 'nope' }), []);
  assert.deepStrictEqual(Bridge.loadExecutedIds({ bridgeExecutedIds: ['a', 7, null, 'b'] }), ['a', 'b'], 'non-strings are dropped');
  let ids = [];
  ids = Bridge.recordExecutedId(ids, 'cmd-1');
  ids = Bridge.recordExecutedId(ids, 'cmd-2');
  ids = Bridge.recordExecutedId(ids, 'cmd-1');
  assert.deepStrictEqual(ids, ['cmd-1', 'cmd-2'], 'same id is never stored twice');
  for (let i = 0; i < 250; i++) ids = Bridge.recordExecutedId(ids, 'cmd-' + i);
  assert.strictEqual(ids.length, 200, 'cap is 200');
  assert.ok(!ids.includes('cmd-0'), 'oldest ids fall off the cap');
  assert.ok(ids.includes('cmd-249'), 'newest id is kept');
  // survives a restart: settings JSON round-trip keeps the memory
  const settings = { bridgeExecutedIds: ids };
  const reloaded = JSON.parse(JSON.stringify(settings));
  const afterRestart = Bridge.loadExecutedIds(reloaded);
  assert.ok(afterRestart.includes('cmd-249'), 'id store survives restart (settings round-trip)');
  assert.strictEqual(afterRestart.length, 200);
  console.log('bridge executed-id store: ok (dedup, cap 200, survives restart)');
})();

/* ---------- 5. auto-refresh toggle default ---------- */
(function autoRefreshDefault() {
  assert.strictEqual(Bridge.isAutoRefreshEnabled({}), true, 'default ON when unset');
  assert.strictEqual(Bridge.isAutoRefreshEnabled({ bridgeAutoRefresh: undefined }), true);
  assert.strictEqual(Bridge.isAutoRefreshEnabled({ bridgeAutoRefresh: true }), true);
  assert.strictEqual(Bridge.isAutoRefreshEnabled({ bridgeAutoRefresh: false }), false, 'OFF stays OFF');
  assert.strictEqual(Bridge.isAutoRefreshEnabled(null), true);
  console.log('bridge auto-refresh toggle: ok (default ON, OFF respected)');
})();

/* ---------- 6. add_daily_spend (shared path, Page resolver) ---------- */
(function spend() {
  const db = seedDb();
  const deps = bridgeDeps(db);
  const first = Bridge.executeCommand(db, goodCmd(), deps);
  assert.strictEqual(first.changed, true, 'first spend changes the db');
  assert.strictEqual(first.result.duplicate, false);
  assert.strictEqual(first.result.amountAddedUsd, 5);
  assert.strictEqual(first.result.usedUsd, 15);
  assert.ok(Math.abs(first.result.remainingUsd - 41.41) < 0.01, 'remaining 41.41, got ' + first.result.remainingUsd);
  assert.deepStrictEqual(first.outbox, [{ type: 'tx', id: 'tx-1' }]);
  // same date + same amount again -> duplicate, no change
  const dup = Bridge.executeCommand(db, goodCmd(), deps);
  assert.strictEqual(dup.changed, false, 'duplicate must not change the db');
  assert.strictEqual(dup.result.duplicate, true);
  assert.strictEqual(dup.result.amountAddedUsd, 0);
  assert.strictEqual(dup.result.usedUsd, 15, 'used must stay 15 on duplicate');
  assert.strictEqual(db.tx[0].used, 15);
  // changed amount for the same date -> delta only
  const changed = Bridge.executeCommand(db, goodCmd({ args: { date: '2026-12-06', campaign: 'Rahim Shop', amount: 7 } }), deps);
  assert.strictEqual(changed.changed, true);
  assert.strictEqual(changed.result.duplicate, false);
  assert.strictEqual(changed.result.amountAddedUsd, 2, 'only the $2 delta is added');
  assert.strictEqual(db.tx[0].used, 17);
  // a different date is a new entry
  const other = Bridge.executeCommand(db, goodCmd({ id: 'mumax-20261207-x', args: { date: '2026-12-07', campaign: 'Rahim Shop', amount: 3 } }), deps);
  assert.strictEqual(other.result.amountAddedUsd, 3);
  assert.strictEqual(db.tx[0].used, 20);
  // overspend is refused
  let e = null;
  try { Bridge.executeCommand(db, goodCmd({ id: 'over-1', args: { date: '2026-12-08', campaign: 'Rahim Shop', amount: 99 } }), deps); } catch (err) { e = err; }
  assert.ok(e && e.code === 'overspend', 'overspend must throw code overspend, got ' + (e && e.code));
  assert.strictEqual(db.tx[0].used, 20, 'overspend must not change used');
  // overspend with explicit allow -> applies, creates a Due
  const overOk = Bridge.executeCommand(db, goodCmd({ id: 'over-2', args: { date: '2026-12-08', campaign: 'Rahim Shop', amount: 99, allowOverspend: true } }), deps);
  assert.strictEqual(overOk.result.overspend, true);
  assert.ok(overOk.result.remainingUsd < 0, 'remaining goes negative with allowOverspend');
  assert.ok(overOk.result.dueBdt > 0);
  // unknown Page -> clear error, nothing changes
  e = null;
  try { Bridge.executeCommand(db, goodCmd({ id: 'nf-1', args: { date: '2026-12-06', campaign: 'No Such Shop', amount: 1 } }), deps); } catch (err) { e = err; }
  assert.ok(e && e.code === 'customer-not-found', 'unknown Page must throw customer-not-found, got ' + (e && e.code));
  // customer with no Running tx -> error, never auto-creates one
  e = null;
  try { Bridge.executeCommand(db, goodCmd({ id: 'nrt-1', args: { date: '2026-12-06', campaign: 'Karim Store', amount: 1 } }), deps); } catch (err) { e = err; }
  assert.ok(e && e.code === 'no-running-tx', 'no Running tx must throw no-running-tx, got ' + (e && e.code));
  // Page match is case-insensitive and trimmed
  const db2 = seedDb();
  const ci = Bridge.executeCommand(db2, goodCmd({ args: { date: '2026-12-06', campaign: '  rahim shop ', amount: 1 } }), bridgeDeps(db2));
  assert.strictEqual(ci.result.customer.code, 'CUST-001');
  console.log('bridge add_daily_spend: ok (dedup, delta-only, overspend, Page lookup)');
})();

/* ---------- 7. add_customer ---------- */
(function addCustomer() {
  const db = seedDb();
  const out = Bridge.executeCommand(db, { id: 'c-1', kind: 'add_customer', args: { name: 'New Person', page: 'New Page', phone: '01999999999' } }, bridgeDeps(db));
  assert.strictEqual(out.changed, true);
  assert.strictEqual(out.result.code, 'CUST-pending', 'Phase 2 D2: final code only after atomic reservation sync');
  assert.strictEqual(out.result.name, 'New Person');
  assert.ok(out.outbox.some(x => x.type === 'customers' && x.id === out.result.id), 'customer queued for sync');
  assert.strictEqual(db.customers.length, 3);
  let e = null;
  try { Bridge.executeCommand(db, { id: 'c-2', kind: 'add_customer', args: { name: 'rahim uddin' } }, bridgeDeps(db)); } catch (err) { e = err; }
  assert.ok(e && e.code === 'duplicate-customer', 'duplicate name (case-insensitive) must throw duplicate-customer');
  assert.strictEqual(db.customers.length, 3, 'duplicate must not add a customer');
  console.log('bridge add_customer: ok');
})();

/* ---------- 8. update_setting via executeCommand ---------- */
(function updateSetting() {
  const db = seedDb();
  const out = Bridge.executeCommand(db, { id: 's-1', kind: 'update_setting', args: { settings: { theme: 'dark', marginPct: 20 } } }, bridgeDeps(db));
  assert.strictEqual(out.changed, true);
  assert.deepStrictEqual(out.outbox, [], 'settings never go in the outbox (pushSettings carries them)');
  assert.strictEqual(db.settings.theme, 'dark');
  assert.strictEqual(db.settings.marginPct, 20);
  assert.strictEqual(db.settings.baseRate, 136.5, 'baseRate untouched');
  const before = db.settings.baseRate;
  let e = null;
  try { Bridge.executeCommand(db, { id: 's-2', kind: 'update_setting', args: { settings: { baseRate: 999 } } }, bridgeDeps(db)); } catch (err) { e = err; }
  assert.ok(e && e.code === 'forbidden-setting');
  assert.strictEqual(db.settings.baseRate, before, 'forbidden change must not apply');
  // get_state is a no-op that reports a refresh
  const gs = Bridge.executeCommand(db, { id: 'g-1', kind: 'get_state', args: {} }, bridgeDeps(db));
  assert.strictEqual(gs.changed, false);
  assert.strictEqual(gs.result.stateRefreshed, true);
  console.log('bridge update_setting + get_state: ok');
})();

/* ---------- 9. result file shape ---------- */
(function resultShape() {
  const ok = Bridge.buildResult('abc', true, { duplicate: false }, '2026-12-06T01:35:00.000Z');
  assert.deepStrictEqual(Object.keys(ok).sort(), ['executedAt', 'id', 'ok', 'result']);
  assert.strictEqual(ok.id, 'abc');
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.executedAt, '2026-12-06T01:35:00.000Z');
  const bad = Bridge.buildResult('abc', false, { code: 'unknown-kind', message: 'nope' }, '2026-12-06T01:35:00.000Z');
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.error, 'unknown-kind', 'error is the code string');
  assert.strictEqual(bad.message, 'nope');
  assert.strictEqual('result' in bad, false, 'a failed result carries error, not result');
  const bare = Bridge.buildResult('abc', false, 'malformed-json');
  assert.strictEqual(bare.error, 'malformed-json');
  console.log('bridge result shape: ok');
})();

/* ---------- 10. Bridge-only: one allow-list, one spend identity ----------
   (v2.4.4: MCP তুলে দেওয়া হয়েছে — এই অংশে আগে MCP দিয়ে লেখা খরচ
   bridge-এ ডুপ্লিকেট ধরা পড়ত কি না, তা যাচাই হতো। এখন একই যাচাই
   bridge দিয়েই দুইবার: প্রথমবার লেখে, দ্বিতীয়বার duplicate:true।) */
async function sharedWithMcp() {
  assert.ok(Array.isArray(Bridge.TEMPLATE_KEYS) && Bridge.TEMPLATE_KEYS.length === 5, 'bridge allow-list has 5 templates (v2.4.6: complete + payment removed)');
  assert.ok(Bridge.SETTING_VALIDATORS && typeof Bridge.SETTING_VALIDATORS.theme === 'function', 'bridge validators present');
  // Refusal message comes from the shared rule:
  const db0 = Core.ensure(seedDb());
  let refuse = null;
  try { Bridge.executeCommand(db0, { id: 'x-1', kind: 'update_setting', args: { settings: { baseRate: 140 } } }, bridgeDeps(db0)); } catch (e) { refuse = e; }
  assert.ok(refuse && refuse.message.includes(Bridge.forbiddenSettingReason('baseRate')), 'bridge refusal must come from the shared rule');
  // Bridge writes a spend; the bridge sees the same date+amount as a duplicate.
  const db = Core.ensure(seedDb());
  const first = Bridge.executeCommand(db, goodCmd(), bridgeDeps(db));
  assert.strictEqual(first.result.duplicate, false);
  assert.strictEqual(db.tx[0].used, 15, 'bridge wrote $5');
  const second = Bridge.executeCommand(db, goodCmd(), bridgeDeps(db));
  assert.strictEqual(second.result.duplicate, true, 'bridge must see its own earlier spend as a duplicate');
  assert.strictEqual(second.changed, false);
  assert.strictEqual(db.tx[0].used, 15, 'no double-count across two bridge runs');
  console.log('bridge-only shared path: ok (same validators, same spend identity)');
}

/* ---------- 11. Drive client: command files on a mock Drive ---------- */
function startMockDrive() {
  const files = new Map(); // id -> { id, name, mimeType, parent, content, modifiedTime }
  let idCounter = 0;
  const calls = [];
  let clock = Date.parse('2026-12-06T01:00:00.000Z');
  const nextTime = () => new Date(clock += 1000).toISOString();
  const seed = (name, mimeType, parent, content) => {
    const id = 'f-' + (++idCounter);
    files.set(id, { id, name, mimeType, parent: parent || null, content: content || '', modifiedTime: nextTime() });
    return id;
  };
  const folderId = seed('CM Software', 'application/vnd.google-apps.folder', null, '');
  const cmd1 = seed('cmd-mumax-20261206-013000-a1b2.json', 'application/json', folderId, JSON.stringify(goodCmd()));
  const cmd2 = seed('cmd-mumax-20261206-013100-c3d4.json', 'application/json', folderId, JSON.stringify(goodCmd({ id: 'mumax-20261206-013100-c3d4' })));
  seed('cmd-old.result.json', 'application/json', folderId, '{"ok":true}');
  seed('mycmd-stray.json', 'application/json', folderId, '{}');
  seed('notes.txt', 'text/plain', folderId, 'hello');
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
      if (req.headers.authorization !== 'Bearer <redacted>') return send(401, { error: { code: 401, message: 'unauthorized' } });
      if (req.method === 'GET' && u.pathname === '/drive/v3/files') {
        const q = decodeURIComponent(u.searchParams.get('q') || '');
        const parentM = /'([^']+)' in parents/.exec(q);
        const nameEq = /name = '([^']+)'/.exec(q);
        const nameHas = /name contains '([^']+)'/.exec(q);
        const mimeM = /mimeType = '([^']+)'/.exec(q);
        const rows = [...files.values()].filter(f => {
          if (parentM && f.parent !== parentM[1]) return false;
          if (nameEq && f.name !== nameEq[1]) return false;
          if (nameHas && !f.name.includes(nameHas[1])) return false;
          if (mimeM && f.mimeType !== mimeM[1]) return false;
          return true;
        }).map(f => ({ id: f.id, name: f.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime, size: f.content.length }));
        return send(200, { files: rows });
      }
      if (req.method === 'POST' && u.pathname === '/drive/v3/files') {
        const meta = JSON.parse(body || '{}');
        const id = 'f-' + (++idCounter);
        files.set(id, { id, name: meta.name, mimeType: meta.mimeType || 'application/json', parent: (meta.parents || [])[0] || null, content: '', modifiedTime: nextTime() });
        return send(200, { id, name: meta.name, mimeType: meta.mimeType || 'application/json', modifiedTime: files.get(id).modifiedTime });
      }
      const dl = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
      if (req.method === 'GET' && dl && u.searchParams.get('alt') === 'media') {
        const f = files.get(decodeURIComponent(dl[1]));
        if (!f) return send(404, { error: { code: 404 } });
        return send(200, f.content, 'application/json');
      }
      const up = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
      if (req.method === 'PATCH' && up && u.searchParams.get('uploadType') === 'media') {
        const f = files.get(decodeURIComponent(up[1]));
        if (!f) return send(404, { error: { code: 404 } });
        f.content = body;
        f.modifiedTime = nextTime();
        return send(200, { id: f.id, name: f.name, modifiedTime: f.modifiedTime });
      }
      if (req.method === 'DELETE' && dl) {
        const existed = files.delete(decodeURIComponent(dl[1]));
        if (!existed) return send(404, { error: { code: 404 } });
        return send(204, '');
      }
      return send(404, { error: { code: 404, message: 'mock: unhandled ' + req.method + ' ' + u.pathname } });
    });
  });
  return { server, files, calls, folderId, cmd1, cmd2 };
}

async function driveClientTests() {
  const mock = startMockDrive();
  await new Promise(res => mock.server.listen(0, '127.0.0.1', res));
  const port = mock.server.address().port;
  const apiBase = 'http://127.0.0.1:' + port;
  try {
    const client = DU.createDriveClient({ fetchImpl: fetch, getToken: () => '<redacted>', apiBase });
    // folder exists already
    const folder = await client.ensureBridgeFolder();
    assert.strictEqual(folder.id, mock.folderId);
    // list: only real command files, oldest first; result + stray files excluded
    const listed = await client.listCommandFiles(folder.id);
    assert.deepStrictEqual(listed.map(f => f.name), [
      'cmd-mumax-20261206-013000-a1b2.json',
      'cmd-mumax-20261206-013100-c3d4.json'
    ], 'list must exclude .result.json, mycmd-*.json and notes.txt');
    assert.ok(listed[0].modifiedTime < listed[1].modifiedTime, 'oldest first');
    // the list query must scope to the folder and to cmd- names
    const listCall = mock.calls.find(c => c.method === 'GET' && decodeURIComponent(c.url).includes("name contains 'cmd-'"));
    assert.ok(listCall, 'a list call must ask for cmd- names');
    assert.ok(decodeURIComponent(listCall.url).includes("'" + mock.folderId + "' in parents"), 'list query must scope to the bridge folder');
    // download
    const text = await client.downloadCommandFile(mock.cmd1);
    assert.strictEqual(JSON.parse(text).id, 'mumax-20261206-013000-a1b2');
    // upload a result file, then read it back (round-trip)
    const up = await client.uploadResultFile(folder.id, 'cmd-mumax-20261206-013000-a1b2.result.json', JSON.stringify({ id: 'mumax-20261206-013000-a1b2', ok: true, result: { duplicate: false }, executedAt: '2026-12-06T01:35:00.000Z' }));
    assert.strictEqual(up.ok, true);
    const found = await client.findFileInFolder(folder.id, 'cmd-mumax-20261206-013000-a1b2.result.json');
    assert.ok(found, 'result file must be findable after upload');
    assert.strictEqual(JSON.parse(await client.downloadCommandFile(found.id)).ok, true);
    // delete consumes the command file
    const del = await client.deleteFile(mock.cmd1);
    assert.strictEqual(del.ok, true);
    const after = await client.listCommandFiles(folder.id);
    assert.deepStrictEqual(after.map(f => f.name), ['cmd-mumax-20261206-013100-c3d4.json'], 'deleted command must not be listed again');
    // no token -> polling does nothing (401 surfaces as token-expired, never a crash)
    const noToken = DU.createDriveClient({ fetchImpl: fetch, getToken: () => null, apiBase });
    let e = null;
    try { await noToken.listCommandFiles(folder.id); } catch (err) { e = err; }
    assert.ok(e && DU.isTokenExpiredError(e), 'no token must surface as token-expired');
    console.log('bridge drive client: ok (list/download/result/delete, no-token safe)');
  } finally {
    await new Promise(res => mock.server.close(res));
  }
}

/* ---------- 12. v2.5.0 — full bridge: update_customer, transactions,
   fund, set_total_spend, get_data, new update_setting keys ---------- */
(function v250Commands() {
  const exec = (db, cmd) => Bridge.executeCommand(db, cmd, bridgeDeps(db));
  const throwsCode = (db, cmd, code) => {
    let e = null;
    try { exec(db, cmd); } catch (err) { e = err; }
    assert.ok(e && e.code === code, 'expected ' + code + ', got ' + (e && e.code) + ' for ' + JSON.stringify(cmd));
    return e;
  };
  // validate-time rejections (parseCommandFile) — executeCommand does not
  // re-validate; the bridge path always parses first.
  const badParse = (cmd, code) => {
    const r = Bridge.parseCommandFile(JSON.stringify(cmd));
    assert.strictEqual(r.ok, false, 'must reject: ' + JSON.stringify(cmd));
    assert.strictEqual(r.error, code, 'expected ' + code + ', got ' + r.error + ' for ' + JSON.stringify(cmd));
  };

  // --- update_customer: by code, by Page; pageUrl; errors ---
  let db = seedDb();
  let out = exec(db, { id: 'u-1', kind: 'update_customer', args: { customer: 'CUST-001', pageUrl: 'https://www.facebook.com/rahimshop' } });
  assert.strictEqual(out.result.customer.pageUrl, 'https://www.facebook.com/rahimshop', 'pageUrl is set by code');
  assert.strictEqual(out.result.changed.pageUrl.to, 'https://www.facebook.com/rahimshop');
  assert.deepStrictEqual(out.outbox, [{ type: 'customers', id: 'c-rahim' }]);
  out = exec(db, { id: 'u-2', kind: 'update_customer', args: { customer: 'karim store', phone: '01900000000', name: 'Karim Uddin' } });
  assert.strictEqual(out.result.customer.name, 'Karim Uddin', 'matched by Page name (case-insensitive)');
  assert.strictEqual(db.customers[1].phone, '01900000000');
  badParse({ id: 'u-3', kind: 'update_customer', args: { customer: 'CUST-001' } }, 'invalid-args'); // nothing to change
  badParse({ id: 'u-4', kind: 'update_customer', args: { customer: 'CUST-001', pageUrl: 'ftp://x' } }, 'invalid-args');
  throwsCode(db, { id: 'u-5', kind: 'update_customer', args: { customer: 'CUST-001', name: 'Karim Uddin' } }, 'duplicate-customer');
  throwsCode(db, { id: 'u-6', kind: 'update_customer', args: { customer: 'Nobody', phone: '01' } }, 'customer-not-found');
  badParse({ id: 'u-7', kind: 'update_customer', args: { customer: 'CUST-001', unknownField: 1 } }, 'invalid-args');
  const dbAmb = seedDb();
  dbAmb.customers.push({ id: 'c-dup', code: 'CUST-003', name: 'Rahim Two', page: 'Rahim Shop', phone: '' });
  throwsCode(dbAmb, { id: 'u-8', kind: 'update_customer', args: { customer: 'Rahim Shop', phone: '01' } }, 'multiple-customers');
  assert.strictEqual(db.customers.length, 2, 'rejected update must not change the db');

  // --- add_transaction: creates a Running tx (Israt case) ---
  db = seedDb();
  out = exec(db, { id: 't-1', kind: 'add_transaction', args: { customer: 'Karim Store', paid: 10000, rate: 136.5, date: '2026-12-06', note: 'top-up' } });
  assert.strictEqual(out.result.transactionId.length > 0, true);
  assert.strictEqual(out.result.status, 'Active', 'calcTx reports a Running tx as Active');
  assert.strictEqual(out.result.dollars, 56.41, 'net 7700 / 136.5 = 56.41 dollars');
  assert.strictEqual(out.result.remainingUsd, 56.41);
  assert.strictEqual(db.tx.length, 3, 'a new transaction is added');
  assert.ok(out.outbox.some(x => x.type === 'tx' && x.id === out.result.transactionId) && out.outbox.some(x => x.type === 'deposits') && out.outbox.some(x => x.type === 'auditEvents'), 'Phase 2: tx + initial lot + audit queued');
  const nt = db.tx.find(x => x.id === out.result.transactionId);
  assert.strictEqual(nt.status, 'Running', 'stored status is Running (like the app form)');
  assert.strictEqual(nt.marginPct, 23, 'margin snapshots current settings');
  assert.strictEqual(nt.used, 0);
  badParse({ id: 't-2', kind: 'add_transaction', args: { customer: 'Karim Store', paid: 0, rate: 136.5 } }, 'invalid-amount');
  throwsCode(db, { id: 't-3', kind: 'add_transaction', args: { customer: 'Ghost Page', paid: 100, rate: 100 } }, 'customer-not-found');

  // --- update_transaction: correct paid/rate/date/note ---
  out = exec(db, { id: 't-4', kind: 'update_transaction', args: { id: 'tx-1', paid: 11000, note: 'corrected' } });
  assert.strictEqual(out.result.changed.paid.from, 10000);
  assert.strictEqual(out.result.changed.paid.to, 11000);
  assert.strictEqual(out.result.changed.note.to, 'corrected');
  assert.strictEqual(db.tx[0].paid, 11000);
  badParse({ id: 't-5', kind: 'update_transaction', args: { id: 'tx-1' } }, 'invalid-args');
  throwsCode(db, { id: 't-6', kind: 'update_transaction', args: { id: 'nope', paid: 100 } }, 'not-found');

  // --- delete_transaction: confirm required; result reports what was deleted ---
  db = seedDb();
  badParse({ id: 'd-1', kind: 'delete_transaction', args: { id: 'tx-2' } }, 'confirm-required');
  assert.strictEqual(db.tx.length, 2, 'no confirm = no delete');
  out = exec(db, { id: 'd-2', kind: 'delete_transaction', args: { id: 'tx-2', confirm: true } });
  assert.strictEqual(out.result.deleted.transactionId, 'tx-2');
  assert.strictEqual(out.result.deleted.customer.code, 'CUST-002');
  assert.strictEqual(out.result.deleted.paid, 5000);
  assert.deepStrictEqual(out.tombstones, [{ type: 'tx', id: 'tx-2' }]);
  assert.strictEqual(db.tx.length, 1);
  throwsCode(db, { id: 'd-3', kind: 'delete_transaction', args: { id: 'tx-2', confirm: true } }, 'not-found');

  // --- delete_customer: customer + their transactions, tombstones for all ---
  db = seedDb();
  badParse({ id: 'd-4', kind: 'delete_customer', args: { customer: 'CUST-001' } }, 'confirm-required');
  assert.strictEqual(db.customers.length, 2, 'no confirm = no delete');
  out = exec(db, { id: 'd-5', kind: 'delete_customer', args: { customer: 'Rahim Shop', confirm: true } });
  assert.strictEqual(out.result.deleted.code, 'CUST-001');
  assert.strictEqual(out.result.deleted.transactions, 1);
  assert.deepStrictEqual(out.result.deleted.transactionIds, ['tx-1']);
  assert.deepStrictEqual(out.tombstones, [{ type: 'customers', id: 'c-rahim' }, { type: 'tx', id: 'tx-1' }]);
  assert.strictEqual(db.customers.length, 1);
  assert.strictEqual(db.tx.length, 1);

  // --- add_fund / update_fund / delete_fund ---
  db = seedDb();
  out = exec(db, { id: 'f-1', kind: 'add_fund', args: { date: '2026-12-06', source: 'Nagad', rate: 135, usd: 50, note: 'load' } });
  assert.strictEqual(out.result.fundId.length > 0, true);
  assert.strictEqual(out.result.costBdt, 6750);
  assert.strictEqual(out.result.purchaseCreated, true, 'a linked purchase-log entry is created (fund form behaviour)');
  assert.strictEqual(db.fund.length, 2);
  assert.strictEqual(db.dollarPurchases.length, 1, 'purchase log gains the linked entry');
  assert.strictEqual(db.dollarPurchases[0].fundId, out.result.fundId);
  const fundId = out.result.fundId;
  out = exec(db, { id: 'f-2', kind: 'update_fund', args: { id: fundId, usd: 60 } });
  assert.strictEqual(out.result.changed.usd.from, 50);
  assert.strictEqual(out.result.changed.usd.to, 60);
  assert.strictEqual(out.result.purchaseUpdated, true, 'linked purchase entry follows the fund edit');
  assert.strictEqual(db.dollarPurchases[0].usd, 60);
  badParse({ id: 'f-3', kind: 'update_fund', args: { id: fundId } }, 'invalid-args');
  badParse({ id: 'f-4', kind: 'delete_fund', args: { id: fundId } }, 'confirm-required');
  assert.strictEqual(db.fund.length, 2, 'no confirm = no delete');
  out = exec(db, { id: 'f-5', kind: 'delete_fund', args: { id: fundId, confirm: true } });
  assert.strictEqual(out.result.deleted.fundId, fundId);
  assert.strictEqual(out.result.deleted.usd, 60);
  assert.deepStrictEqual(out.tombstones, [{ type: 'fund', id: fundId }]);
  assert.strictEqual(db.fund.length, 1);
  assert.strictEqual(db.dollarPurchases.length, 1, 'linked purchase entry stays (app manual-delete behaviour)');

  // --- set_total_spend: cumulative used for the Running tx ---
  db = seedDb();
  out = exec(db, { id: 's-1', kind: 'set_total_spend', args: { campaign: 'Rahim Shop', total: 20 } });
  assert.strictEqual(out.result.previousUsedUsd, 10);
  assert.strictEqual(out.result.usedUsd, 20);
  assert.strictEqual(out.result.remainingUsd, 36.41);
  assert.strictEqual(db.tx[0].used, 20);
  throwsCode(db, { id: 's-2', kind: 'set_total_spend', args: { campaign: 'Karim Store', total: 5 } }, 'no-running-tx');
  badParse({ id: 's-3', kind: 'set_total_spend', args: { campaign: 'Rahim Shop', total: -1 } }, 'invalid-amount');

  // --- get_data: full read ---
  out = exec(db, { id: 'g-1', kind: 'get_data', args: {} });
  assert.strictEqual(out.changed, false);
  assert.deepStrictEqual(out.result.counts, { customers: 2, transactions: 2, fund: 1, fundCredit: 0, dollarPurchases: 0, deposits: 0, expenseEvents: 0, expenseAllocations: 0, unmatchedExpenses: 0, auditEvents: 0 });
  /* v2.5.5 — profit ledger is gone: get_data returns the DERIVED
     additionalProfit (Completed orders only). The seed has tx-2
     Completed (paid 5000, margin 23%, rate 136.5 -> $28.21, used $20)
     -> profit $8.21. */
  assert.ok(!('profit' in out.result), 'no profit ledger in get_data');
  assert.deepStrictEqual(out.result.additionalProfit, { total: 8.21, count: 1, entries: [{ id: 'tx-2', customerId: 'c-karim', txId: 'tx-2', amount: 8.21, date: '2026-11-20' }] });
  assert.strictEqual(out.result.customers.length, 2);
  assert.strictEqual(out.result.transactions[0].id, 'tx-1');
  assert.strictEqual(out.result.fund[0].id, 'f-1');
  out.result.customers[0].name = 'MUTATED';
  assert.notStrictEqual(db.customers[0].name, 'MUTATED', 'get_data returns copies, not live references');
  badParse({ id: 'g-2', kind: 'get_data', args: { foo: 1 } }, 'invalid-args');

  // --- update_setting: new keys (invoice text/logo, sync interval) ---
  db = seedDb();
  out = exec(db, { id: 's-4', kind: 'update_setting', args: { settings: { invoiceText: 'Thank you.', syncIntervalHours: 4 } } });
  assert.strictEqual(db.settings.invoiceText, 'Thank you.');
  assert.strictEqual(db.settings.syncIntervalHours, 4);
  assert.strictEqual(out.result.settings.invoiceLogo, 'default');
  out = exec(db, { id: 's-5', kind: 'update_setting', args: { settings: { invoiceLogo: 'none' } } });
  assert.strictEqual(db.settings.invoiceLogo, 'none');
  assert.strictEqual(out.result.settings.invoiceLogo, 'none');
  const logoUrl = 'data:image/png;base64,iVBORw0KGgo=';
  out = exec(db, { id: 's-6', kind: 'update_setting', args: { settings: { invoiceLogo: logoUrl } } });
  assert.strictEqual(out.result.settings.invoiceLogo, 'custom');
  throwsCode(db, { id: 's-7', kind: 'update_setting', args: { settings: { syncIntervalHours: 3 } } }, 'invalid-setting-value');
  throwsCode(db, { id: 's-8', kind: 'update_setting', args: { settings: { invoiceLogo: 'https://example.com/logo.png' } } }, 'invalid-setting-value');
  throwsCode(db, { id: 's-9', kind: 'update_setting', args: { settings: { invoiceText: 42 } } }, 'invalid-setting-value');
  console.log('bridge v2.5.0 commands: ok (update_customer, add/update/delete tx, fund, set_total_spend, get_data, new settings)');
})();

(async () => {
  await sharedWithMcp();
  await driveClientTests();
  console.log('bridge-commands tests passed');
})().catch(e => { console.error(e); process.exit(1); });
