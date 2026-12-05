'use strict';
/* Campaign Management Software by Digi Bhai — Drive bridge command tests (v2.4.0)
   1. Pure: file naming, command parsing/validation (good / malformed /
      unknown kind / missing id / wrong arg types / forbidden settings),
      executed-id store (cap 200, survives a settings round-trip =
      restart), auto-refresh toggle default ON.
   2. Shared executors (same code path as MCP): add_daily_spend dedup
      (same date+amount -> duplicate:true, no change; changed amount ->
      delta only), overspend, customer-not-found, no-Running-tx;
      add_customer (+ duplicate name); update_setting allow-list
      (baseRate / fund / unknown setting rejected, safe change applied).
   3. MCP + bridge share one allow-list and one spend identity:
      the SAME object (not a copy) and an MCP-written spend is a
      duplicate for the bridge.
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
const Mcp = require('../mcp-server.js');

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
  bad(JSON.stringify(goodCmd({ kind: 'add_fund' })), 'unknown-kind');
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
  assert.strictEqual(out.result.code, 'CUST-003', 'next code is assigned');
  assert.strictEqual(out.result.name, 'New Person');
  assert.deepStrictEqual(out.outbox, [{ type: 'customers', id: out.result.id }]);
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

/* ---------- 10. MCP + bridge share ONE allow-list and ONE spend identity ---------- */
async function sharedWithMcp() {
  assert.strictEqual(Mcp.SETTING_VALIDATORS, Bridge.SETTING_VALIDATORS, 'MCP must use the bridge allow-list object, not a copy');
  assert.strictEqual(Mcp.TEMPLATE_KEYS, Bridge.TEMPLATE_KEYS);
  // MCP's own refusal message is built from the same rule:
  const dir0 = fs.mkdtempSync(path.join(os.tmpdir(), 'cmsdb-bridge-mcp0-'));
  fs.writeFileSync(path.join(dir0, 'data.json'), JSON.stringify(Core.ensure(seedDb())), 'utf8');
  let refuse = null;
  try { await Mcp.callTool(dir0, 'update_setting', { settings: { baseRate: 140 } }); } catch (e) { refuse = e; }
  assert.ok(refuse && refuse.message.includes(Bridge.forbiddenSettingReason('baseRate')), 'MCP refusal must come from the shared rule');
  // MCP writes a spend; the bridge sees the same date+amount as a duplicate.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmsdb-bridge-mcp-'));
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify(Core.ensure(seedDb())), 'utf8');
  const viaMcp = await Mcp.callTool(dir, 'add_daily_spend', { code: 'CUST-001', amount: 5, date: '2026-12-06' });
  assert.strictEqual(viaMcp.duplicate, false);
  const db = JSON.parse(fs.readFileSync(path.join(dir, 'data.json'), 'utf8'));
  assert.strictEqual(db.tx[0].used, 15, 'MCP wrote $5');
  const viaBridge = Bridge.executeCommand(db, goodCmd(), bridgeDeps(db));
  assert.strictEqual(viaBridge.result.duplicate, true, 'bridge must see the MCP-written spend as a duplicate');
  assert.strictEqual(viaBridge.changed, false);
  assert.strictEqual(db.tx[0].used, 15, 'no double-count across MCP + bridge');
  console.log('bridge/MCP shared path: ok (same validators, same spend identity)');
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

(async () => {
  await sharedWithMcp();
  await driveClientTests();
  console.log('bridge-commands tests passed');
})().catch(e => { console.error(e); process.exit(1); });
