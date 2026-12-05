'use strict';
/* Campaign Management Software by Digi Bhai — সাধারণ অডিট লগ টেস্ট (v2.3.0 Phase 1 — Q3)
   No real Electron/IPC: the Audit module runs on an in-memory backend here
   (the Electron backend just forwards the same entries to main's audit.log,
   and the localStorage backend is tested with a fake storage object).
   Covers: entries for a customer add, a tx add, a settings change and a
   purchase add; latest-first order; entry shape (ts/device/action/summary
   only — no secrets); the 500-entry cap; clear() (Delete-all-data path);
   localStorage backend round-trip. */
const assert = require('assert');
const Audit = require('../src/audit.js');

function freshMemory() {
  const b = Audit.memoryBackend();
  Audit.setBackend(b);
  return b;
}

(async () => {
  // 1. Entries for the four required change kinds — latest first.
  freshMemory();
  await Audit.record('customer.add', 'Faisal Habib', 'dev-test');
  await Audit.record('tx.add', 'Faisal Habib: ৳25000 → $141.24', 'dev-test');
  await Audit.record('settings.change', 'baseRate 136.5 → 137', 'dev-test');
  await Audit.record('purchase.add', '$100 @ 136.5 = ৳13650', 'dev-test');
  const list = await Audit.list(50);
  assert.strictEqual(list.length, 4, 'four entries must be recorded');
  assert.strictEqual(list[0].action, 'purchase.add', 'latest entry comes first');
  assert.strictEqual(list[0].summary, '$100 @ 136.5 = ৳13650');
  assert.strictEqual(list[3].action, 'customer.add', 'oldest entry comes last');
  assert.strictEqual(list[1].action, 'settings.change');
  assert.strictEqual(list[2].action, 'tx.add');
  for (const e of list) {
    // Entry shape: exactly these 4 fields — nothing else, no secrets.
    assert.deepStrictEqual(Object.keys(e).sort(), ['action', 'device', 'summary', 'ts']);
    assert.strictEqual(e.device, 'dev-test');
    assert.ok(!Number.isNaN(Date.parse(e.ts)), 'ts must be a valid ISO timestamp');
    assert.ok(!/password|token|secret|api[_-]?key/i.test(JSON.stringify(e)), 'no secrets in audit entries');
  }
  // Before/after summary (the tx.spend example from the spec).
  await Audit.record('tx.spend', 'Faisal Habib: Used $10.56 → $15.56', 'dev-test');
  const latest = (await Audit.list(1))[0];
  assert.strictEqual(latest.summary, 'Faisal Habib: Used $10.56 → $15.56');
  assert.strictEqual(latest.action, 'tx.spend');

  // 2. createEntry sanitizes: control chars stripped, summary capped at 500.
  const e = Audit.createEntry('settings.change', 'x'.repeat(600), 'd'.repeat(100));
  assert.strictEqual(e.summary.length, 500, 'summary must be capped at 500 chars');
  assert.strictEqual(e.device.length, 64, 'device must be capped at 64 chars');
  assert.strictEqual(Audit.createEntry('customer.add', 'a\tb\nc', 'dev').summary, 'a b c', 'control chars must be stripped');

  // 3. Cap: at most MAX_ENTRIES are kept; the oldest are dropped.
  freshMemory();
  for (let i = 0; i < Audit.MAX_ENTRIES + 20; i++) {
    await Audit.record('tx.spend', 'spend #' + i, 'dev');
  }
  const capped = await Audit.list(Audit.MAX_ENTRIES + 50);
  assert.strictEqual(capped.length, Audit.MAX_ENTRIES, 'log must cap at MAX_ENTRIES');
  assert.strictEqual(capped[0].summary, 'spend #' + (Audit.MAX_ENTRIES + 19), 'newest entry survives the cap');
  assert.strictEqual(capped[capped.length - 1].summary, 'spend #20', 'oldest 20 entries are dropped');

  // 4. clear() wipes everything (the Delete-all-data path).
  await Audit.clear();
  assert.deepStrictEqual(await Audit.list(10), [], 'clear must empty the log');
  await Audit.record('customer.add', 'After wipe', 'dev');
  assert.strictEqual((await Audit.list(10)).length, 1, 'logging works again after a wipe');

  // 5. localStorage backend (fake storage): append / latest-first / clear.
  const fakeStore = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = v; }, removeItem(k) { delete this._m[k]; } };
  const ls = Audit.localStorageBackend(fakeStore);
  Audit.setBackend(ls);
  await Audit.record('purchase.add', '$50 @ 138 = ৳6900', 'phone-1');
  await Audit.record('purchase.delete', '$50 @ 138 = ৳6900', 'phone-1');
  const lsList = await Audit.list(50);
  assert.strictEqual(lsList.length, 2, 'localStorage backend must persist entries');
  assert.strictEqual(lsList[0].action, 'purchase.delete', 'localStorage list is latest-first');
  assert.ok(fakeStore._m[Audit.LS_KEY], 'entries must live under the audit key, not the db key');
  assert.ok(!('cmsdb_v2' in fakeStore._m), 'audit must never write to the db key');
  await Audit.clear();
  assert.deepStrictEqual(await Audit.list(10), [], 'localStorage clear must empty the log');

  console.log('audit tests passed');
})().catch(e => { console.error('audit tests FAILED:', e); process.exit(1); });
