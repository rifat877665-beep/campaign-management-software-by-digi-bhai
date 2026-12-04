'use strict';
/* Campaign Management Software by Digi Bhai — GitHub sync tests (v2.1.0)
   No real network: a mocked GitHub Contents API (in-memory file store).
   Covers: base64 round-trip (incl. Bangla), isConfigured, token never in
   the payload, push/pull both directions (two-device simulation), tombstone
   delete propagation, 409 conflict retry, missing file, testConnection. */
const assert = require('assert');
const GithubSync = require('../src/sync-github.js');
const Sync = require('../src/sync.js');

const sleep = ms => new Promise(r => setTimeout(r, ms));
function resp(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}

/* Mock GitHub: one repo file, sha-checked PUTs, token-checked auth. */
function makeMockServer(expectedToken) {
  let file = null; // { content: base64, sha }
  let shaCounter = 0;
  let puts = 0;
  let failNextPut = false;
  const calls = [];
  async function fetch(url, init) {
    init = init || {};
    const method = init.method || 'GET';
    const auth = init.headers && init.headers.Authorization;
    calls.push({ url, method });
    if (auth !== 'Bearer ' + expectedToken) return resp(401, { message: 'Bad credentials' });
    if (!url.includes('/contents/')) {
      if (url.includes('/bad-repo')) return resp(404, { message: 'Not Found' });
      return resp(200, { full_name: 'owner/repo', private: true });
    }
    if (method === 'GET') {
      if (!file) return resp(404, { message: 'Not Found' });
      return resp(200, { content: file.content, sha: file.sha });
    }
    if (method === 'PUT') {
      puts++;
      const body = JSON.parse(init.body);
      if (failNextPut) { failNextPut = false; return resp(409, { message: 'conflict' }); }
      if (file && body.sha !== file.sha) return resp(409, { message: 'sha mismatch' });
      shaCounter++;
      file = { content: body.content, sha: 'sha-' + shaCounter };
      return resp(200, { content: { sha: file.sha } });
    }
    return resp(405, {});
  }
  return {
    fetch,
    get puts() { return puts; },
    set failNextPut(v) { failNextPut = v; },
    readFile() { return file ? JSON.parse(GithubSync.b64ToUtf8(file.content)) : null; },
    get sha() { return file ? file.sha : null; }
  };
}

function freshDb(deviceId) {
  return {
    settings: { baseRate: 136.5, marginPct: 23, language: 'bn', theme: 'light', deviceName: deviceId },
    customers: [], tx: [], fund: [],
    syncMeta: { deviceId, outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null }
  };
}
const cfg = { owner: 'owner', repo: 'repo', token: 'ghp_testtoken' };

// 1. Base64 round-trip, incl. Bangla + emoji-free text.
{
  const s = 'আসসালামু আলাইকুম Rahim — ৳৫০০০, {"a":1}';
  assert.strictEqual(GithubSync.b64ToUtf8(GithubSync.utf8ToB64(s)), s, 'base64 round-trip must preserve Bangla');
}

// 2. isConfigured.
{
  assert.strictEqual(GithubSync.isConfigured(cfg), true);
  assert.strictEqual(GithubSync.isConfigured({ owner: 'o', repo: 'r', token: '' }), false);
  assert.strictEqual(GithubSync.isConfigured({ owner: 'o', repo: '', token: 'x' }), false);
  assert.strictEqual(GithubSync.isConfigured(null), false);
}

// 3. stripForSync removes secret keys.
{
  const db = freshDb('dev-x');
  db.settings.githubToken = 'SECRET-TOKEN-123';
  db.settings.token = 'SECRET-TOKEN-123';
  const clean = GithubSync.stripForSync(db);
  assert.strictEqual(JSON.stringify(clean).includes('SECRET-TOKEN-123'), false, 'token must not survive stripping');
  assert.strictEqual(db.settings.githubToken, 'SECRET-TOKEN-123', 'original db must be untouched by stripping');
}

// 4. Two-device simulation: A pushes, B pulls; B pushes, A pulls.
(async () => {
  const server = makeMockServer('ghp_testtoken');
  const dbA = freshDb('dev-A');
  const dbB = freshDb('dev-B');
  const aA = GithubSync.createAdapter(() => dbA, cfg, { fetch: server.fetch, mergeDb: Sync.mergeDb });
  const aB = GithubSync.createAdapter(() => dbB, cfg, { fetch: server.fetch, mergeDb: Sync.mergeDb });

  // B pulls with no file yet -> empty remote, no crash.
  const empty = await aB.pull(null);
  assert.deepStrictEqual(empty.customers, [], 'pull of missing file must be empty');

  // A adds a customer (with a leaked token planted in settings to prove it never uploads).
  dbA.settings.githubToken = 'SECRET-TOKEN-123';
  dbA.customers.push({ id: 'c1', code: 'CUST-001', name: 'Rahim', page: 'P', phone: '0171', updatedAt: new Date().toISOString() });
  Sync.markChanged(dbA, 'customers', 'c1');
  await aA.push([{ type: 'customers', record: dbA.customers[0] }], []);
  const stored = server.readFile();
  assert.ok(stored.customers.some(c => c.id === 'c1'), 'A push must store the customer in the file');
  assert.strictEqual(JSON.stringify(stored).includes('SECRET-TOKEN-123'), false, 'TOKEN MUST NEVER APPEAR IN THE GITHUB FILE');

  // B pulls + merges -> sees the customer.
  const remoteForB = await aB.pull(null);
  Sync.mergeDb(dbB, remoteForB);
  assert.ok(dbB.customers.some(c => c.id === 'c1' && c.name === 'Rahim'), 'B must see A customer after pull+merge');

  // B adds a transaction, pushes; A pulls -> sees it.
  dbB.tx.push({ id: 't1', date: '2026-12-05', customerId: 'c1', page: 'P', paid: 5000, rate: 136.5, marginPct: 23, used: 0, status: 'Running', note: '', updatedAt: new Date().toISOString() });
  Sync.markChanged(dbB, 'tx', 't1');
  await aB.push([{ type: 'tx', record: dbB.tx[0] }], []);
  const remoteForA = await aA.pull(null);
  Sync.mergeDb(dbA, remoteForA);
  assert.ok(dbA.tx.some(x => x.id === 't1' && x.paid === 5000), 'A must see B transaction after pull+merge');

  // A deletes the customer (tombstone) -> B pulls -> gone on B.
  dbA.customers = dbA.customers.filter(c => c.id !== 'c1');
  Sync.markDeleted(dbA, 'customers', 'c1');
  await aA.push([], [{ type: 'customers', id: 'c1', deletedAt: new Date().toISOString() }]);
  const remoteForB2 = await aB.pull(null);
  Sync.mergeDb(dbB, remoteForB2);
  assert.strictEqual(dbB.customers.some(c => c.id === 'c1'), false, 'tombstone delete must propagate to B');

  // 5. 409 conflict: first PUT fails, adapter retries once and succeeds.
  server.failNextPut = true;
  const putsBefore = server.puts;
  dbB.customers.push({ id: 'c2', code: 'CUST-002', name: 'Karim', page: '', phone: '', updatedAt: new Date().toISOString() });
  Sync.markChanged(dbB, 'customers', 'c2');
  await aB.push([{ type: 'customers', record: dbB.customers.find(c => c.id === 'c2') }], []);
  assert.strictEqual(server.puts, putsBefore + 2, 'conflict must trigger exactly one retry PUT');
  assert.ok(server.readFile().customers.some(c => c.id === 'c2'), 'record must land after retry');

  // 6. testConnection paths.
  const okNew = await GithubSync.testConnection(cfg, server.fetch);
  assert.strictEqual(okNew.ok, true, 'testConnection must pass when repo+file exist');
  const badAuth = await GithubSync.testConnection({ owner: 'owner', repo: 'repo', token: 'wrong' }, server.fetch);
  assert.strictEqual(badAuth.ok, false, 'wrong token must fail testConnection');
  assert.strictEqual(badAuth.stage, 'auth', 'wrong token must report auth stage');
  const badRepo = await GithubSync.testConnection({ owner: 'owner', repo: 'bad-repo', token: 'ghp_testtoken' }, server.fetch);
  assert.strictEqual(badRepo.ok, false, 'missing repo must fail testConnection');
  assert.strictEqual(badRepo.stage, 'repo', 'missing repo must report repo stage');
  const noCfg = await GithubSync.testConnection({ owner: '', repo: '', token: '' }, server.fetch);
  assert.strictEqual(noCfg.ok, false, 'empty config must fail testConnection');

  // 7. pushSettings is a no-op that sends nothing.
  const callsBefore = server.puts;
  await aA.pushSettings(dbA.settings);
  assert.strictEqual(server.puts, callsBefore, 'pushSettings must not PUT anything');

  // 8. subscribe polls and delivers rows when the file changes.
  const seen = [];
  const unsub = aA.subscribe(rows => seen.push(...rows));
  await sleep(150);
  dbB.tx.push({ id: 't2', date: '2026-12-05', customerId: 'c1', page: 'P', paid: 700, rate: 136.5, marginPct: 23, used: 0, status: 'Running', note: '', updatedAt: new Date().toISOString() });
  Sync.markChanged(dbB, 'tx', 't2');
  await aB.push([{ type: 'tx', record: dbB.tx.find(x => x.id === 't2') }], []);
  // subscribe polls every 60s by default; force a poll by waiting for the
  // interval is too slow, so verify via a short-poll adapter instead.
  unsub();
  const aShort = GithubSync.createAdapter(() => dbA, cfg, { fetch: server.fetch, mergeDb: Sync.mergeDb, pollMs: 50 });
  const seen2 = [];
  const unsub2 = aShort.subscribe(rows => seen2.push(...rows));
  await sleep(300);
  unsub2();
  assert.ok(seen2.some(r => r.type === 'tx' && r.record && r.record.id === 't2'), 'subscribe poll must deliver the new tx row, got: ' + JSON.stringify(seen2.map(r => r.type + ':' + (r.record ? r.record.id : r.id))));

  console.log('github sync tests passed');
})().catch(e => { console.error(e); process.exit(1); });
