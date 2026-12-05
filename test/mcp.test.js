/* Campaign Management Software by Digi Bhai — MCP tests (v2.2.0 Phase D)
   1. Unit: tool logic against TEMP data dirs (never the real one) —
      initialize handshake, tools/list returns exactly the 4 tools,
      get_client_spend, add_daily_spend validation + overspend flag,
      add_customer code assignment (reuses Core.nextCustId), get_screen_state
      returns no secrets, audit.log lines written for writes only.
   2. Live stdio: spawn `node mcp-server.js` with a temp data dir, drive it
      over stdio with real JSON-RPC (initialize → tools/list → read →
      add_daily_spend → verify data.json + audit.log → add_customer →
      verify), malformed input must not crash the server (parse error,
      then ping still answers).
   3. Managed mode: fork with CMSDB_MCP_MANAGED=1 — writes go through the
      parent (acting as Electron main) over IPC, then data.json + audit.log
      are verified on disk.
   No real Firebase account, no Firestore, no network anywhere. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, fork } = require('child_process');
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
  assert.strictEqual(init.result.serverInfo.version, '2.2.1');
  assert.ok(init.result.capabilities.tools);

  const ping = await Mcp.handleRequest('/nonexistent-dir', { jsonrpc: '2.0', id: 2, method: 'ping' });
  assert.deepStrictEqual(ping.result, {});
  const unknown = await Mcp.handleRequest('/nonexistent-dir', { jsonrpc: '2.0', id: 3, method: 'nope/nothing' });
  assert.strictEqual(unknown.error.code, -32601);
  const note = await Mcp.handleRequest('/nonexistent-dir', { jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.strictEqual(note, null);

  const list = await Mcp.handleRequest('/nonexistent-dir', { jsonrpc: '2.0', id: 4, method: 'tools/list' });
  assert.strictEqual(list.result.tools.length, 4, 'exactly 4 tools, nothing else');
  assert.deepStrictEqual(list.result.tools.map(t => t.name), ['get_client_spend', 'add_daily_spend', 'add_customer', 'get_screen_state']);
  for (const t of list.result.tools) assert.ok(t.inputSchema && t.inputSchema.type === 'object', t.name + ' needs an inputSchema');
  // No fund tool, no fund reads/writes in the tool list.
  assert.ok(!list.result.tools.some(t => /fund/i.test(t.name)), 'no fund tool allowed');
  console.log('mcp unit: handshake + tools/list ok (exactly 4 tools)');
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
    assert.strictEqual(list.result.tools.length, 4);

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
    console.log('mcp live stdio: ok (initialize → list → read → spend → add_customer; malformed input survived)');
  } finally {
    await kill();
    if (stderr.trim()) console.log('mcp server stderr (live stdio): ' + stderr.trim().slice(0, 500));
    console.log('--- live stdio transcript ---');
    for (const line of transcript) console.log(line);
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
  const timer = setTimeout(() => { console.error('mcp tests timed out'); process.exit(1); }, 60000);
  try {
    await unitProtocol();
    await unitTools();
    await liveStdio();
    await managedMode();
    console.log('mcp tests passed');
  } finally {
    clearTimeout(timer);
  }
})().catch(e => { console.error('mcp tests FAILED:', e); process.exit(1); });
