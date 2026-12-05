/* Payment proof (v2.2.0 Phase B) — LOCAL-ONLY v1 tests.
   1. Proofs live under their own localStorage key, never the db key.
   2. add/list/count/remove work; invalid ids are rejected.
   3. File names are safe (no path traversal).
   4. Only JPEG data URLs are accepted as proofs. */
const assert = require('assert');
const Proofs = require('../src/proofs.js');
const Store = require('../src/store.js');

assert.notStrictEqual(Proofs.PROOF_LS_KEY, Store.LS_KEY, 'proof key must differ from db key');
assert.strictEqual(Proofs.PROOF_LS_KEY, 'cmsdb_proofs');
assert.strictEqual(Proofs.MAX_DIM, 480);
assert.ok(Proofs.JPEG_QUALITY <= 0.6, 'proof JPEG quality must stay small');

// Fake localStorage.
function fakeStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, v),
    _map: m
  };
}

const st = fakeStorage();
const store = new Proofs.WebProofStore(st);
assert.strictEqual(store.count('tx123'), 0);
assert.deepStrictEqual(store.list('tx123'), []);

const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const p1 = store.add('tx123', jpeg);
const p2 = store.add('tx123', jpeg);
assert.strictEqual(store.count('tx123'), 2);
assert.strictEqual(store.list('tx123').length, 2);
assert.strictEqual(store.countForTxIds(['tx123', 'tx999']), 2);
assert.ok(store.remove('tx123', p1.id));
assert.strictEqual(store.count('tx123'), 1);
assert.strictEqual(store.remove('tx123', 'nope'), false);
assert.strictEqual(store.remove('tx123', p2.id), true);
assert.strictEqual(store.count('tx123'), 0);
// The proof key itself must be the only key written.
assert.deepStrictEqual([...st._map.keys()], ['cmsdb_proofs']);

// Invalid ids / payloads are rejected, never stored.
assert.throws(() => store.add('../evil', jpeg), /invalid tx id/);
assert.throws(() => store.add('tx123', 'data:image/png;base64,xxx'), /JPEG/);
assert.throws(() => store.add('tx123', 'not-a-data-url'), /JPEG/);
assert.deepStrictEqual(store.list('../evil'), []);
assert.strictEqual(store.count(''), 0);

// File names: safe, and traversal is impossible.
assert.strictEqual(Proofs.proofFileName('tx123', 'abc123'), 'tx123_abc123.jpg');
assert.throws(() => Proofs.proofFileName('../x', 'a'), /invalid/);
assert.throws(() => Proofs.proofFileName('tx123', '../../etc'), /invalid/);
assert.strictEqual(Proofs.isValidTxId(''), false);
assert.strictEqual(Proofs.isValidTxId('ok-id_1'), true);

console.log('proof tests passed (local-only v1: separate key, no db involvement)');
