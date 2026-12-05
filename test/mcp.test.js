/* Campaign Management Software by Digi Bhai — MCP tests (v2.2.2 Phase D)
   1. Unit: tool logic against TEMP data dirs (never the real one) —
      initialize handshake, tools/list returns exactly the 8 tools,
      get_client_spend, add_daily_spend validation + overspend flag,
      add_customer code assignment (reuses Core.nextCustId), get_screen_state
      returns no secrets, audit.log lines written for writes only.
      NEW in v2.2.2: get_app_state shape + never-synced rule,
      go_to_view validation (bad view rejected before any command is sent),
      update_setting allow-list + rejections + outbox-unchanged rule,
      get_screen_image rejects cleanly when the app is not running
      (child process with CMSDB_MCP_CMD_TIMEOUT_MS=2000 — the timeout is
      read once at module load, so the env var must be set before require).
   2. Live stdio: spawn `node mcp-server.js` with a temp data dir, drive it
      over stdio with real JSON-RPC (initialize → tools/list → read →
      add_daily_spend → verify data.json + audit.log → add_customer →
      verify), malformed input must not crash the server (parse error,
      then ping still answers). Also: get_app_state + update_setting over
      live stdio, and get_screen_image with a 2s command timeout against
      a second server instance with no app running → clear error.
   3. Managed mode: fork with CMSDB_MCP_MANAGED=1 — writes go through the
      parent (acting as Electron main) over IPC, then data.json + audit.log
      are verified on disk.
   No real Firebase account, no Firestore, no network anywhere. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, fork, execFileSync } = require('child_process');
const readline = require('readline');
const Core = require('../src/core.js');
const Mcp = require('../mcp-server.js');

const SERVER = path.join(__dirname, '..', 'mcp-server.js');
const TMP_BASE = process.env.CMSDB_MCP_TEST_TMP || os.tmpdir();
const SECRET_RE = /apiKey|api_key|authToken|idToken|refreshToken|accessToken|password|passwd|secret|privateKey|firebase|firestore/i;

function tmpDir(tag) { return fs.mkdtempSync(path.join(TMP_BASE, 'cmsdb-mcp-' + tag + '-')); }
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
// tx-1: net 10000-2300=7700; dollars 7700/136.5 = 56.410256…; used 10 → remaining 46.410256…
function writeSeed(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify(Core.ensure(seedDb())), 'utf8');
}
function readDbOnDisk(dir) { return JSON.parse(fs.readFileSync(path.join(dir, 'data.json'), 'utf8')); }
function auditLines(dir) {
  try { return fs.readFileSync(path.join(dir, 'audit.log'), 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l)); }
  catch (e) { return []; }
}
function assertClean(value, label) {
  assert.ok(!SECRET_RE.test(JSON.stringify(value)), label + ' must not contain secret-like fields: ' + JSON.stringify(value).slice(0, 200));
}
async function assertToolError(promise, fragment) {
  let err = null;
  try { await promise; } catch (e) { err = e; }
  assert.ok(err && err.isToolError, 'expected a tool error' + (fragment ? ' (' + fragment + ')' : ''));
  if (fragment) assert.ok(err.message.includes(fragment), 'error should mention "' + fragment + '": ' + err.message);
  return err;
}

/* ---------- 1. unit: handshake + tools/list ---------- */
async function unitProtocol() {
  const init = await Mcp.handleRequest('/nonexistent-dir', { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '0' } } });
  assert.strictEqual(init.result.protocolVersion, '2024-11-05');
  assert.strictEqual(init.result.serverInfo.name, 'cm-software-mcp');
  assert.strictEqual(init.result.serverInfo.version, '2.4.1');
  assert.ok(init.result.capabilities.tools);

  const ping = await Mcp.handleRequest('/nonexistent-dir', { jsonrpc: '2.0', id: 2, method: 'ping' });
  assert.deepStrictEqual(ping.result, {});
  const unknown = await Mcp.handleRequest('/nonexistent-dir', { jsonrpc: '2.0', id: 3, method: 'nope/nothing' });
  assert.strictEqual(unknown.error.code, -32601);
  const note = await Mcp.handleRequest('/nonexistent-dir', { jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.strictEqual(note, null);

  const list = await Mcp.handleRequest('/nonexistent-dir', { jsonrpc: '2.0', id: 4, method: 'tools/list' });
  assert.strictEqual(list.result.tools.length, 8, 'exactly 8 tools, nothing else');
  assert.deepStrictEqual(list.result.tools.map(t => t.name), ['get_client_spend', 'add_daily_spend', 'add_customer', 'get_screen_state', 'get_app_state', 'get_screen_image', 'go_to_view', 'update_setting']);
  for (const t of list.result.tools) assert.ok(t.inputSchema && t.inputSchema.type === 'object', t.name + ' needs an inputSchema');
  // No fund tool, no fund reads/writes in the tool list.
  assert.ok(!list.result.tools.some(t => /fund/i.test(t.name)), 'no fund tool allowed');
  console.log('mcp unit: handshake + tools/list ok (exactly 8 tools)');
}

/* ---------- 2. unit: tool logic ---------- */
async function unitTools() {
  // Reads + validation errors: no writes, no audit lines.
  const dirA = tmpDir('unit-reads');
  writeSeed(dirA);
  const all = await Mcp.callTool(dirA, 'get_client_spend', { all: true });
  assert.strictEqual(all.customers.length, 2);
  assert.ok(!('fund' in all), 'get_client_spend must not expose fund totals');
  const rahim = all.customers.find(c => c.code === 'CUST-001');
  assert.ok(Math.abs(rahim.remainingUsd - 46.41) < 0.01, 'rahim remaining ~46.41, got ' + rahim.remainingUsd);
  assert.ok(Math.abs(rahim.usedUsd - 10) < 0.01);
  assertClean(all, 'get_client_spend(all)');
  const one = await Mcp.callTool(dirA, 'get_client_spend', { code: 'CUST-002' });
  assert.strictEqual(one.customers.length, 1);
  assert.strictEqual(one.customers[0].name, 'Karim Mia');
  const byName = await Mcp.callTool(dirA, 'get_client_spend', { name: 'rahim' });
  assert.strictEqual(byName.customers.length, 1, 'unique partial name match');
  assert.strictEqual(byName.customers[0].code, 'CUST-001');
  await assertToolError(Mcp.callTool(dirA, 'get_client_spend', { name: 'nobody here' }), 'not found');
  await assertToolError(Mcp.callTool(dirA, 'add_daily_spend', { code: 'CUST-001', amount: 0 }), 'greater than 0');
  await assertToolError(Mcp.callTool(dirA, 'add_daily_spend', { code: 'CUST-001', amount: -5 }), 'greater than 0');
  await assertToolError(Mcp.callTool(dirA, 'add_daily_spend', { code: 'CUST-002', amount: 1 }), 'no Running transaction');
  const over = await assertToolError(Mcp.callTool(dirA, 'add_daily_spend', { code: 'CUST-001', amount: 50 }), 'exceeds the remaining balance');
  assert.strictEqual(over.extra.code, 'overspend');
  assert.strictEqual(auditLines(dirA).length, 0, 'failed/validation-only calls must not write audit lines');
  assert.strictEqual(readDbOnDisk(dirA).tx.find(t => t.id === 'tx-1').used, 10, 'failed calls must not change data.json');

  // Overspend with the explicit flag: allowed, creates a Due.
  const dirB = tmpDir('unit-overspend');
  writeSeed(dirB);
  const spent = await Mcp.callTool(dirB, 'add_daily_spend', { code: 'CUST-001', amount: 50, allowOverspend: true });
  assertClean(spent, 'add_daily_spend result');
  assert.strictEqual(spent.usedUsd, 60);
  assert.ok(Math.abs(spent.remainingUsd - (-3.59)) < 0.01, 'remaining -3.59, got ' + spent.remainingUsd);
  assert.strictEqual(spent.status, 'Due');
  assert.strictEqual(spent.overspend, true);
  assert.strictEqual(readDbOnDisk(dirB).tx.find(t => t.id === 'tx-1').used, 60);
  const auditB = auditLines(dirB);
  assert.strictEqual(auditB.length, 1, 'exactly one audit line for one write');
  assert.strictEqual(auditB[0].tool, 'add_daily_spend');
  assert.strictEqual(auditB[0].args.amount, 50);
  assert.strictEqual(auditB[0].args.allowOverspend, true);

  // Valid spend + add_customer: codes from Core.nextCustId, audit for both.
  const dirC = tmpDir('unit-writes');
  writeSeed(dirC);
  const ok = await Mcp.callTool(dirC, 'add_daily_spend', { code: 'CUST-001', amount: 5 });
  assert.strictEqual(ok.usedUsd, 15);
  assert.ok(Math.abs(ok.remainingUsd - 41.41) < 0.01);
  assert.strictEqual(ok.overspend, false);
  const nc = await Mcp.callTool(dirC, 'add_customer', { name: 'New Person', page: 'New Page', phone: '01933333333' });
  assertClean(nc, 'add_customer result');
  assert.strictEqual(nc.code, 'CUST-003', 'next code assigned via Core.nextCustId');
  assert.strictEqual(nc.name, 'New Person');
  const dbC = readDbOnDisk(dirC);
  assert.strictEqual(dbC.customers.length, 3);
  assert.strictEqual(dbC.customers[2].code, 'CUST-003');
  assert.strictEqual(dbC.tx.find(t => t.id === 'tx-1').used, 15);
  await assertToolError(Mcp.callTool(dirC, 'add_customer', { name: 'rahim uddin' }), 'already exists');
  await assertToolError(Mcp.callTool(dirC, 'add_customer', { name: '   ' }), 'needs a name');
  const auditC = auditLines(dirC);
  assert.strictEqual(auditC.length, 2, 'one audit line per successful write');
  assert.deepStrictEqual(auditC.map(a => a.tool), ['add_daily_spend', 'add_customer']);

  // v2.3.1 — add_daily_spend idempotency: same date + amount twice is a
  // no-op (duplicate:true, no second audit line, used unchanged);
  // a restated amount for the same date updates by the delta only.
  const dirD = tmpDir('unit-dedup');
  writeSeed(dirD);
  const first = await Mcp.callTool(dirD, 'add_daily_spend', { code: 'CUST-001', amount: 5, date: '2026-12-05' });
  assert.strictEqual(first.duplicate, false);
  assert.strictEqual(first.date, '2026-12-05');
  assert.strictEqual(first.amountAddedUsd, 5);
  assert.strictEqual(first.usedUsd, 15);
  assert.deepStrictEqual(readDbOnDisk(dirD).tx.find(t => t.id === 'tx-1').spendLog, [{ date: '2026-12-05', amount: 5, source: 'mcp' }]);
  const again = await Mcp.callTool(dirD, 'add_daily_spend', { code: 'CUST-001', amount: 5, date: '2026-12-05' });
  assert.strictEqual(again.duplicate, true, 'same date + same amount -> duplicate, no double-count');
  assert.strictEqual(again.amountAddedUsd, 0);
  assert.strictEqual(again.usedUsd, 15);
  assert.strictEqual(readDbOnDisk(dirD).tx.find(t => t.id === 'tx-1').used, 15);
  assert.strictEqual(auditLines(dirD).length, 1, 'duplicate write adds no audit line');
  const restated = await Mcp.callTool(dirD, 'add_daily_spend', { code: 'CUST-001', amount: 7, date: '2026-12-05' });
  assert.strictEqual(restated.duplicate, false);
  assert.strictEqual(restated.amountAddedUsd, 2, 'restated $5 -> $7 adds only the $2 delta');
  assert.strictEqual(restated.usedUsd, 17);
  assert.deepStrictEqual(readDbOnDisk(dirD).tx.find(t => t.id === 'tx-1').spendLog, [{ date: '2026-12-05', amount: 7, source: 'mcp' }]);
  const otherDay = await Mcp.callTool(dirD, 'add_daily_spend', { code: 'CUST-001', amount: 3, date: '2026-12-06' });
  assert.strictEqual(otherDay.usedUsd, 20, 'a different date is a separate entry');
  assert.strictEqual(auditLines(dirD).length, 3, 'three real writes -> three audit lines');
  // Overspend guard is judged on the delta, not the full amount:
  // remaining is 36.41; restating 2026-12-06 from $3 to $40 would add $37 -> rejected.
  await assertToolError(Mcp.callTool(dirD, 'add_daily_spend', { code: 'CUST-001', amount: 40, date: '2026-12-06' }), 'exceeds the remaining balance');
  assert.strictEqual(readDbOnDisk(dirD).tx.find(t => t.id === 'tx-1').used, 20, 'rejected restatement changes nothing');

  // get_screen_state: app closed → appOpen false; planted secret is stripped.
  const noState = await Mcp.callTool(dirC, 'get_screen_state', {});
  assert.strictEqual(noState.appOpen, false);
  assertClean(noState, 'get_screen_state (no app)');
  fs.writeFileSync(path.join(dirC, 'screen-state.json'), JSON.stringify({
    view: 'customers', viewLabel: 'Customers', apiKey: 'SHOULD-NOT-LEAK', firebaseConfig: { apiKey: 'x' },
    selectedCustomer: { code: 'CUST-001', name: 'Rahim Uddin' },
    counts: { customers: 3, transactions: 2, runningTransactions: 1 },
    balances: { totalRemainingUsd: 54.62, totalDueUsd: 0, totalDueBdt: 0 },
    updatedAt: new Date().toISOString()
  }), 'utf8');
  const st = await Mcp.callTool(dirC, 'get_screen_state', {});
  assert.strictEqual(st.appOpen, true);
  assert.strictEqual(st.view, 'customers');
  assert.strictEqual(st.selectedCustomer.code, 'CUST-001');
  assert.ok(!JSON.stringify(st).includes('SHOULD-NOT-LEAK'), 'screen state must never leak secrets');
  assertClean(st, 'get_screen_state');
  console.log('mcp unit: tool logic ok (spend validation, overspend flag, CUST-003, screen state, audit)');
}

/* ---------- 2b. unit: v2.2.2 new tools ---------- */
async function unitNewTools() {
  // get_app_state: full shape, no secrets, never 'synced' without lastSyncAt.
  const dirA = tmpDir('unit-appstate');
  writeSeed(dirA);
  const appState = await Mcp.callTool(dirA, 'get_app_state', {});
  assertClean(appState, 'get_app_state');
  assert.strictEqual(appState.appOpen, false, 'no screen-state.json → appOpen false');
  for (const k of ['settings', 'fund', 'customers', 'sync', 'devices', 'templates', 'mcp']) {
    assert.ok(k in appState, 'get_app_state must include ' + k);
  }
  assert.strictEqual(appState.mcp.tools, 8);
  assert.strictEqual(appState.mcp.serverVersion, '2.4.1');
  assert.strictEqual(appState.mcp.enabled, false, 'MCP off by default in seed db');
  assert.strictEqual(appState.customers.length, 2);
  assert.ok(Math.abs(appState.customers[0].remainingUsd - 46.41) < 0.01);
  assert.ok('loaded' in appState.fund && 'remaining' in appState.fund && 'avgRate' in appState.fund, 'fund summary keys');
  assert.strictEqual(appState.sync.lastSyncAt, null);
  assert.notStrictEqual(appState.sync.state, 'synced', 'sync must never claim "synced" when lastSyncAt is null');
  assert.strictEqual(appState.sync.state, 'never-synced');
  assert.strictEqual(appState.sync.outboxCount, 0);
  // With a pending outbox entry the state reports pending, never 'synced'.
  const dirA2 = tmpDir('unit-appstate-pending');
  const seeded = seedDb();
  seeded.syncMeta = { deviceId: 'dev-test', outbox: [{ type: 'tx', id: 'tx-1', updatedAt: '2026-12-05T00:00:00.000Z' }] };
  fs.mkdirSync(dirA2, { recursive: true });
  fs.writeFileSync(path.join(dirA2, 'data.json'), JSON.stringify(Core.ensure(seeded)), 'utf8');
  const pending = await Mcp.callTool(dirA2, 'get_app_state', {});
  assert.strictEqual(pending.sync.state, 'pending-1');
  assert.strictEqual(pending.sync.outboxCount, 1);
  assert.strictEqual(pending.sync.deviceId, 'dev-test');
  console.log('mcp unit: get_app_state ok (shape, no secrets, never-synced / pending rules)');

  // go_to_view validation: bad view rejected BEFORE any command is sent.
  const dirB = tmpDir('unit-goto');
  writeSeed(dirB);
  await assertToolError(Mcp.callTool(dirB, 'go_to_view', { view: 'nowhere' }), 'unknown view');
  await assertToolError(Mcp.callTool(dirB, 'go_to_view', {}), 'unknown view');
  await assertToolError(Mcp.callTool(dirB, 'go_to_view', { view: 'Settings' }), 'unknown view');
  assert.ok(!fs.existsSync(path.join(dirB, 'mcp-cmd-request.json')), 'rejected go_to_view must not send any command (no request file)');
  console.log('mcp unit: go_to_view validation ok (bad views rejected, no command sent)');

  // update_setting: valid changes apply + persist + audit; outbox UNCHANGED.
  const dirC = tmpDir('unit-updatesetting');
  const seededC = seedDb();
  seededC.syncMeta = { deviceId: 'dev-test', outbox: [{ type: 'tx', id: 'tx-1', updatedAt: '2026-12-05T00:00:00.000Z' }] };
  fs.mkdirSync(dirC, { recursive: true });
  fs.writeFileSync(path.join(dirC, 'data.json'), JSON.stringify(Core.ensure(seededC)), 'utf8');
  const beforeOutbox = JSON.parse(JSON.stringify(readDbOnDisk(dirC).syncMeta.outbox));
  const changed = await Mcp.callTool(dirC, 'update_setting', { settings: { language: 'en', theme: 'dark', marginPct: 25, ownerName: 'Test Owner', templates: { due: 'New due text — pay soon.' } } });
  assertClean(changed, 'update_setting result');
  assert.strictEqual(changed.settings.language, 'en');
  assert.strictEqual(changed.settings.theme, 'dark');
  assert.strictEqual(changed.settings.marginPct, 25);
  assert.strictEqual(changed.settings.ownerName, 'Test Owner');
  assert.strictEqual(changed.changed.templates.due, 'New due text — pay soon.');
  const dbC = readDbOnDisk(dirC);
  assert.strictEqual(dbC.settings.language, 'en', 'language persisted to data.json');
  assert.strictEqual(dbC.settings.theme, 'dark');
  assert.strictEqual(dbC.settings.marginPct, 25);
  assert.strictEqual(dbC.settings.ownerName, 'Test Owner');
  assert.strictEqual(dbC.settings.templates.due, 'New due text — pay soon.');
  assert.deepStrictEqual(dbC.syncMeta.outbox, beforeOutbox, 'update_setting must NOT mark the outbox (settings ride the next trySync wholesale; a settings outbox entry would crash pruneOutbox)');
  const auditC = auditLines(dirC);
  assert.strictEqual(auditC.length, 1, 'one audit line for the successful update_setting');
  assert.strictEqual(auditC[0].tool, 'update_setting');
  assert.deepStrictEqual(Object.keys(auditC[0].args.changed).sort(), ['language', 'marginPct', 'ownerName', 'templates', 'theme']);
  // Second valid change: numeric bounds.
  await Mcp.callTool(dirC, 'update_setting', { settings: { lowBalanceUsd: 0, lowFundUsd: 100000 } });
  assert.strictEqual(readDbOnDisk(dirC).settings.lowBalanceUsd, 0);
  assert.strictEqual(readDbOnDisk(dirC).settings.lowFundUsd, 100000);
  assert.strictEqual(auditLines(dirC).length, 2);
  console.log('mcp unit: update_setting allow-list ok (applies, persists, audit, outbox unchanged)');
  // v2.3.0 Phase 3 (W1): the 7th template is accepted by update_setting.
  assert.deepStrictEqual(Mcp.TEMPLATE_KEYS, ['update', 'due', 'paused', 'lowbalance', 'complete', 'payment', 'started']);
  const changedStarted = await Mcp.callTool(dirC, 'update_setting', { settings: { templates: { started: 'Started text {date} {time}.' } } });
  assertClean(changedStarted, 'update_setting started template');
  assert.strictEqual(changedStarted.changed.templates.started, 'Started text {date} {time}.');
  assert.strictEqual(readDbOnDisk(dirC).settings.templates.started, 'Started text {date} {time}.');
  console.log('mcp unit: update_setting accepts the 7th (started) template');

  // update_setting rejections: each with a clear error and NO data change.
  const dirD = tmpDir('unit-updatesetting-reject');
  writeSeed(dirD);
  const snapshot = fs.readFileSync(path.join(dirD, 'data.json'), 'utf8');
  const rejects = [
    [{ settings: { baseRate: 140 } }, 'baseRate'],
    [{ settings: { fundUsd: 10 } }, 'fund'],
    [{ settings: { fund: [] } }, 'fund'],
    [{ settings: { mcpEnabled: true } }, 'mcpEnabled'],
    [{ settings: { unknownKey: 1 } }, 'unknownKey'],
    [{ settings: { marginPct: 150 } }, 'marginPct'],
    [{ settings: { marginPct: -1 } }, 'marginPct'],
    [{ settings: { theme: 'purple' } }, 'theme'],
    [{ settings: { language: 'fr' } }, 'language'],
    [{ settings: { ownerName: '' } }, 'ownerName'],
    [{ settings: { ownerName: '   ' } }, 'ownerName'],
    [{ settings: { lowBalanceUsd: 10001 } }, 'lowBalanceUsd'],
    [{ settings: { templates: { nope: 'x' } } }, 'nope'],
    [{ settings: { templates: { due: '' } } }, 'due'],
    [{ settings: {} }, 'nothing to change'],
    [{}, 'needs a {settings'],
    [{ settings: { templates: 'not-an-object' } }, 'templates must be an object']
  ];
  for (const [args, fragment] of rejects) {
    await assertToolError(Mcp.callTool(dirD, 'update_setting', args), fragment);
    assert.strictEqual(fs.readFileSync(path.join(dirD, 'data.json'), 'utf8'), snapshot, 'rejected update_setting must not change data.json: ' + JSON.stringify(args));
  }
  assert.strictEqual(auditLines(dirD).length, 0, 'rejected calls must not write audit lines');
  console.log('mcp unit: update_setting rejections ok (' + rejects.length + ' cases, no data change, no audit)');
}

/* get_screen_image via callTool when the app is NOT running: standalone
   mode must reject with a clear error, never hang or crash. The command
   timeout is read once at module load, so this runs in a child process
   with CMSDB_MCP_CMD_TIMEOUT_MS=2000 set before the require. */
function unitScreenImageNotRunning() {
  const dir = tmpDir('unit-shot');
  writeSeed(dir);
  const script = "const M=require(process.argv[1]);(async()=>{try{await M.callTool(process.argv[2],'get_screen_image',{});console.log('NO-ERROR')}catch(e){console.log('REJECTED:'+(e.isToolError?'toolError:':'')+e.message)}})()";
  const out = execFileSync(process.execPath, ['-e', script, SERVER, dir], {
    env: { ...process.env, CMSDB_MCP_CMD_TIMEOUT_MS: '2000' }, encoding: 'utf8', timeout: 15000
  }).trim();
  assert.ok(out.startsWith('REJECTED:toolError:'), 'get_screen_image with no app must reject as a tool error, got: ' + out);
  assert.ok(/did not answer|open the app/i.test(out), 'error must say the app did not answer / to open the app: ' + out);
  assert.ok(!fs.existsSync(path.join(dir, 'mcp-cmd-request.json')), 'timed-out command request file must be cleaned up');
  console.log('mcp unit: get_screen_image (no app) ok — rejected in ~2s: ' + out.slice(0, 160));
}

/* ---------- 3. live stdio ---------- */
function makeRpcClient(child, transcript) {
  const rl = readline.createInterface({ input: child.stdout, terminal: false });
  const pending = new Map();
  const rawLines = [];
  rl.on('line', line => {
    rawLines.push(line);
    let msg = null;
    try { msg = JSON.parse(line); } catch (e) { return; }
    if (msg && msg.id !== undefined && msg.id !== null && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  let nextId = 1;
  const call = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => reject(new Error('timeout waiting for ' + method)), 15000);
    pending.set(id, m => { clearTimeout(timer); resolve(m); });
    const line = JSON.stringify({ jsonrpc: '2.0', id, method, params: params || {} });
    transcript.push('>> ' + line);
    child.stdin.write(line + '\n');
  });
  const sendRaw = line => { transcript.push('>> ' + line); child.stdin.write(line + '\n'); };
  return { call, sendRaw, rawLines, pending };
}

async function liveStdio() {
  const dir = tmpDir('stdio');
  writeSeed(dir);
  const transcript = [];
  const env = { ...process.env, CMSDB_MCP_DATA_DIR: dir };
  delete env.CMSDB_MCP_MANAGED;
  const child = spawn(process.execPath, [SERVER], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', d => { stderr += String(d); });
  const rpc = makeRpcClient(child, transcript);
  const kill = () => new Promise(res => { try { child.kill('SIGTERM'); } catch (e) {} child.on('exit', () => res()); setTimeout(res, 3000); });

  try {
    const init = await rpc.call('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'mcp-test', version: '1' } });
    transcript.push('<< ' + JSON.stringify(init));
    assert.strictEqual(init.result.serverInfo.name, 'cm-software-mcp');
    rpc.sendRaw(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));

    const list = await rpc.call('tools/list', {});
    transcript.push('<< ' + JSON.stringify(list));
    assert.strictEqual(list.result.tools.length, 8);
    assert.deepStrictEqual(list.result.tools.map(t => t.name), ['get_client_spend', 'add_daily_spend', 'add_customer', 'get_screen_state', 'get_app_state', 'get_screen_image', 'go_to_view', 'update_setting']);

    const read = await rpc.call('tools/call', { name: 'get_client_spend', arguments: { all: true } });
    transcript.push('<< ' + JSON.stringify(read).slice(0, 300));
    const readText = JSON.parse(read.result.content[0].text);
    assert.strictEqual(readText.customers.length, 2);
    assert.strictEqual(read.result.isError, false);
    assertClean(readText, 'live get_client_spend');

    // Malformed input must not crash the server: parse error, then ping answers.
    rpc.sendRaw('this is not json {');
    await new Promise(r => setTimeout(r, 500));
    const parseErr = rpc.rawLines.map(l => { try { return JSON.parse(l); } catch (e) { return null; } })
      .find(m => m && m.error && m.error.code === -32700);
    assert.ok(parseErr, 'malformed line must produce a -32700 parse error, got: ' + rpc.rawLines.slice(-3).join(' | '));
    transcript.push('<< parse-error: ' + JSON.stringify(parseErr));
    const ping = await rpc.call('ping', {});
    transcript.push('<< ' + JSON.stringify(ping));
    assert.deepStrictEqual(ping.result, {});

    const spend = await rpc.call('tools/call', { name: 'add_daily_spend', arguments: { code: 'CUST-001', amount: 5 } });
    transcript.push('<< ' + JSON.stringify(spend));
    assert.strictEqual(spend.result.isError, false);
    const spendText = JSON.parse(spend.result.content[0].text);
    assert.strictEqual(spendText.usedUsd, 15);
    assert.strictEqual(readDbOnDisk(dir).tx.find(t => t.id === 'tx-1').used, 15, 'data.json changed by live stdio call');
    const audit = auditLines(dir);
    assert.strictEqual(audit.length, 1);
    assert.strictEqual(audit[0].tool, 'add_daily_spend');
    assert.strictEqual(audit[0].source, 'mcp-standalone');

    const add = await rpc.call('tools/call', { name: 'add_customer', arguments: { name: 'Live Person', page: 'Live Page', phone: '01644444444' } });
    transcript.push('<< ' + JSON.stringify(add));
    const addText = JSON.parse(add.result.content[0].text);
    assert.strictEqual(addText.code, 'CUST-003');
    assert.strictEqual(readDbOnDisk(dir).customers.length, 3);
    assert.strictEqual(auditLines(dir).length, 2);

    const screen = await rpc.call('tools/call', { name: 'get_screen_state', arguments: {} });
    transcript.push('<< ' + JSON.stringify(screen));
    assert.strictEqual(JSON.parse(screen.result.content[0].text).appOpen, false);

    // v2.2.2 over live stdio: get_app_state + update_setting (valid + rejected).
    const appState = await rpc.call('tools/call', { name: 'get_app_state', arguments: {} });
    transcript.push('<< ' + JSON.stringify(appState).slice(0, 300));
    const appStateText = JSON.parse(appState.result.content[0].text);
    assert.strictEqual(appState.result.isError, false);
    assert.strictEqual(appStateText.mcp.tools, 8);
    assert.strictEqual(appStateText.sync.state, 'never-synced');
    assert.strictEqual(appStateText.customers.length, 3);
    assertClean(appStateText, 'live get_app_state');
    const upd = await rpc.call('tools/call', { name: 'update_setting', arguments: { settings: { theme: 'dark', marginPct: 20 } } });
    transcript.push('<< ' + JSON.stringify(upd));
    assert.strictEqual(upd.result.isError, false);
    assert.strictEqual(JSON.parse(upd.result.content[0].text).settings.theme, 'dark');
    assert.strictEqual(readDbOnDisk(dir).settings.theme, 'dark');
    assert.strictEqual(readDbOnDisk(dir).settings.marginPct, 20);
    const updBad = await rpc.call('tools/call', { name: 'update_setting', arguments: { settings: { baseRate: 140 } } });
    transcript.push('<< ' + JSON.stringify(updBad));
    assert.strictEqual(updBad.result.isError, true);
    assert.ok(JSON.parse(updBad.result.content[0].text).error.includes('baseRate'), 'live rejection must name baseRate');
    assert.strictEqual(readDbOnDisk(dir).settings.baseRate, 136.5, 'rejected live update must not change baseRate');
    assert.strictEqual(auditLines(dir).length, 3, 'audit: spend + add_customer + update_setting');
    console.log('mcp live stdio: ok (initialize → list → read → spend → add_customer; malformed input survived; get_app_state + update_setting live)');
  } finally {
    await kill();
    if (stderr.trim()) console.log('mcp server stderr (live stdio): ' + stderr.trim().slice(0, 500));
    console.log('--- live stdio transcript ---');
    for (const line of transcript) console.log(line);
  }
}

/* ---------- 3b. live stdio: get_screen_image with no app running ----------
   Second server instance with CMSDB_MCP_CMD_TIMEOUT_MS=2000: the call must
   come back as a tool error (isError true) in ~2s, with a clear message,
   and the server must stay alive afterwards (ping still answers). */
async function liveScreenImageTimeout() {
  const dir = tmpDir('stdio-shot');
  writeSeed(dir);
  const env = { ...process.env, CMSDB_MCP_DATA_DIR: dir, CMSDB_MCP_CMD_TIMEOUT_MS: '2000' };
  delete env.CMSDB_MCP_MANAGED;
  const child = spawn(process.execPath, [SERVER], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', d => { stderr += String(d); });
  const rpc = makeRpcClient(child, []);
  const kill = () => new Promise(res => { try { child.kill('SIGTERM'); } catch (e) {} child.on('exit', () => res()); setTimeout(res, 3000); });
  try {
    await rpc.call('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'mcp-test-shot', version: '1' } });
    const t0 = Date.now();
    const shot = await rpc.call('tools/call', { name: 'get_screen_image', arguments: {} });
    const tookMs = Date.now() - t0;
    assert.strictEqual(shot.result.isError, true, 'get_screen_image with no app must be a tool error');
    const errText = JSON.parse(shot.result.content[0].text).error;
    assert.ok(/did not answer|open the app/i.test(errText), 'error must be clear: ' + errText);
    assert.ok(tookMs >= 1500 && tookMs < 10000, 'should time out in ~2s, took ' + tookMs + 'ms');
    const ping = await rpc.call('ping', {});
    assert.deepStrictEqual(ping.result, {}, 'server must stay alive after the timeout');
    console.log('mcp live stdio: get_screen_image (no app) ok — clear error in ' + tookMs + 'ms, server alive: ' + errText.slice(0, 120));
  } finally {
    await kill();
    if (stderr.trim()) console.log('mcp server stderr (live shot): ' + stderr.trim().slice(0, 500));
  }
}

/* ---------- 4. managed mode (fork + IPC, parent acts as main) ---------- */
async function managedMode() {
  const dir = tmpDir('managed');
  writeSeed(dir);
  const transcript = [];
  const env = { ...process.env, CMSDB_MCP_DATA_DIR: dir, CMSDB_MCP_MANAGED: '1' };
  const child = fork(SERVER, [], { env, silent: true });
  let stderr = '';
  if (child.stderr) child.stderr.on('data', d => { stderr += String(d); });
  const rpc = makeRpcClient(child, transcript);
  child.on('message', msg => {
    if (!msg || msg.type !== 'mcp-write' || !msg.db) return;
    try {
      Mcp.writeDbAtomic(dir, msg.db);
      if (msg.audit) Mcp.appendAudit(dir, msg.audit);
      child.send({ type: 'mcp-write-result', id: msg.id, ok: true });
    } catch (e) {
      child.send({ type: 'mcp-write-result', id: msg.id, ok: false, error: e.message });
    }
  });
  const kill = () => new Promise(res => { try { child.kill('SIGTERM'); } catch (e) {} child.on('exit', () => res()); setTimeout(res, 3000); });
  try {
    const init = await rpc.call('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'mcp-test-managed', version: '1' } });
    assert.strictEqual(init.result.serverInfo.name, 'cm-software-mcp');
    const spend = await rpc.call('tools/call', { name: 'add_daily_spend', arguments: { code: 'CUST-001', amount: 7 } });
    transcript.push('<< ' + JSON.stringify(spend));
    assert.strictEqual(spend.result.isError, false);
    assert.strictEqual(JSON.parse(spend.result.content[0].text).usedUsd, 17);
    assert.strictEqual(readDbOnDisk(dir).tx.find(t => t.id === 'tx-1').used, 17, 'managed write reached data.json via IPC');
    const audit = auditLines(dir);
    assert.strictEqual(audit.length, 1);
    assert.strictEqual(audit[0].source, 'mcp-managed');
    console.log('mcp managed mode: ok (write went through parent IPC, data.json + audit.log verified)');
  } finally {
    await kill();
    if (stderr.trim()) console.log('mcp server stderr (managed): ' + stderr.trim().slice(0, 500));
  }
}

(async () => {
  const timer = setTimeout(() => { console.error('mcp tests timed out'); process.exit(1); }, 120000);
  try {
    await unitProtocol();
    await unitTools();
    await unitNewTools();
    unitScreenImageNotRunning();
    await liveStdio();
    await liveScreenImageTimeout();
    await managedMode();
    console.log('mcp tests passed');
  } finally {
    clearTimeout(timer);
  }
})().catch(e => { console.error('mcp tests FAILED:', e); process.exit(1); });
