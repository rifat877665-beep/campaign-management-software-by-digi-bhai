'use strict';
/* v2.8.7 URGENT regression (12 Dec 2026 user screenshot): Sync error
   "settings: setDoc() called with invalid data. Unsupported field
   value: undefined (field deviceName in meta/settings)", pending 23.
   Root: mergeDb spread local deviceName:undefined over remote
   settings; pushSettings then wrote undefined and Firestore rejected
   the whole settings doc every retry. Fix: sanitizeForFirestore on
   EVERY Firestore write (undefined fields omitted, array undefined
   -> null, deleteField sentinel untouched), deviceName default '',
   merge keeps only defined local-only values.
   Mock Firestore here rejects undefined exactly like the real SDK. */
const assert = require('assert');
const Sync = require('../src/sync.js');
global.window = { __FIREBASE_CONFIG__: { apiKey: 'test-key' } };
const FB = require('../src/sync-firebase.js');

let checks = 0;
function ok(c, m) { checks++; assert.ok(c, m); }
function eq(a, b, m) { checks++; assert.strictEqual(a, b, m); }
function deepEq(a, b, m) { checks++; assert.deepStrictEqual(a, b, m); }

/* ---- sanitizeForFirestore unit ---- */
{
  const sentinel = new (class DeleteField {})();
  const out = FB.sanitizeForFirestore({
    deviceName: undefined, rate: 136.5,
    nested: { a: undefined, b: 2, deep: { c: undefined, d: 'x' } },
    list: [1, undefined, { e: undefined, f: 3 }],
    gone: sentinel, when: new Date('2026-12-12T00:00:00Z'), nil: null
  });
  ok(!('deviceName' in out), 'undefined field omitted');
  eq(out.rate, 136.5, 'defined value kept');
  deepEq(out.nested, { b: 2, deep: { d: 'x' } }, 'nested undefined omitted');
  deepEq(out.list, [1, null, { f: 3 }], 'array undefined -> null, nested object cleaned');
  eq(out.gone, sentinel, 'deleteField sentinel untouched (same object)');
  ok(out.when instanceof Date, 'Date untouched');
  eq(out.nil, null, 'null kept');
}

/* ---- mergeDb: undefined local deviceName must not poison settings ---- */
{
  const local = { settings: { language: 'bn', theme: 'light', _updatedAt: '2026-12-12T00:00:00Z' }, syncMeta: { tombstones: [] } };
  const remote = { settings: { baseRate: 136.5, deviceName: 'Phone', _updatedAt: '2026-12-12T01:00:00Z' }, syncMeta: { tombstones: [] } };
  const merged = Sync.mergeDb(JSON.parse(JSON.stringify(local)), remote);
  eq(merged.settings.deviceName, 'Phone', 'remote deviceName survives undefined local');
  eq(merged.settings.language, 'bn', 'local language kept');
  const local2 = { settings: { _updatedAt: '2026-12-12T00:00:00Z' }, syncMeta: { tombstones: [] } };
  const remote2 = { settings: { baseRate: 136.5, _updatedAt: '2026-12-12T01:00:00Z' }, syncMeta: { tombstones: [] } };
  const merged2 = Sync.mergeDb(local2, remote2);
  eq(merged2.settings.deviceName, '', 'deviceName defaults to empty string, never undefined');
}

/* ---- adapter writes against undefined-rejecting mock Firestore ---- */
function assertNoUndefined(v, path) {
  if (v === undefined) throw new Error('Unsupported field value: undefined (found in field ' + path + ')');
  if (Array.isArray(v)) v.forEach((x, i) => assertNoUndefined(x, path + '.' + i));
  else if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    for (const k of Object.keys(v)) assertNoUndefined(v[k], path ? path + '.' + k : k);
  }
}
async function main() {
  const store = new Map();
  const key = ref => ref.path;
  const fsMod = {
    getFirestore: () => ({}),
    collection: (db, ...parts) => ({ path: parts.join('/') }),
    doc: (dbOrCol, ...parts) => ({ path: [dbOrCol.path, ...parts].filter(Boolean).join('/') }),
    setDoc: async (ref, data) => { assertNoUndefined(data, ''); store.set(key(ref), { ...(store.get(key(ref)) || {}), ...data }); },
    getDoc: async ref => ({ exists: () => store.has(key(ref)), data: () => store.get(key(ref)) }),
    deleteDoc: async ref => { store.delete(key(ref)); },
    getDocs: async () => ({ forEach: () => {} }),
    query: q => q, where: () => ({}), onSnapshot: () => () => {},
    deleteField: () => new (class DeleteField {})(),
    runTransaction: async (db, fn) => fn({
      get: async ref => ({ exists: () => store.has(key(ref)), data: () => store.get(key(ref)) }),
      set: (ref, data) => { assertNoUndefined(data, ''); store.set(key(ref), data); }
    })
  };
  const modules = {
    appMod: { initializeApp: () => ({}) },
    authMod: { getAuth: () => ({ currentUser: { uid: 'uid-1', email: 'a@b.c' } }) },
    fsMod
  };
  const adapter = FB.createAdapter(modules);

  // The exact screenshot case: settings without deviceName.
  await adapter.pushSettings({ baseRate: 136.5, margin: 23 });
  let saved = store.get('users/uid-1/meta/settings');
  eq(saved.deviceName, '', 'pushSettings without deviceName writes empty string');
  eq(saved.baseRate, 136.5, 'settings values preserved');

  // Settings with explicit undefined fields everywhere.
  await adapter.pushSettings({ baseRate: 137, deviceName: undefined, theme: undefined, nested: { x: undefined } });
  saved = store.get('users/uid-1/meta/settings');
  eq(saved.deviceName, '', 'explicit undefined deviceName -> empty string');
  ok(!('theme' in saved) || saved.theme !== undefined, 'undefined theme never written');
  eq(saved.baseRate, 137, 'new rate written, no data loss');

  // Record push with undefined fields (pending records clear).
  const res = await adapter.push([
    { type: 'customers', record: { id: 'c1', name: 'Israt', phone: undefined, updatedAt: '2026-12-12T00:00:00Z' } },
    { type: 'tx', record: { id: 't1', paid: 100, note: undefined, tags: ['a', undefined], updatedAt: '2026-12-12T00:00:00Z' } }
  ], []);
  eq(res.pushed, 2, 'both pending records push despite undefined fields');
  eq(res.failed.length, 0, 'no failed writes');
  eq(store.get('users/uid-1/customers/c1').name, 'Israt', 'customer data intact');
  deepEq(store.get('users/uid-1/tx/t1').tags, ['a', null], 'array undefined stored as null');

  // Device register without name.
  const rec = await adapter.registerDevice({ deviceId: 'dev-1', platform: 'capacitor' });
  eq(rec.deviceName, '', 'deviceName default on register');

  console.log('sync-undefined-287: ' + checks + ' checks PASS');
}
main().catch(e => { console.error(e); process.exit(1); });

/* v2.8.7 invoice defects: CSS guards (geometry proven in smoke) */
{
  const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'styles.css'), 'utf8');
  ok(css.includes('.invoice th,.invoice td,.receipt th,.receipt td,.rc-table th,.rc-table td{position:static!important'), 'no sticky inside invoice/receipt');
  ok(css.includes('.invoice .rc-table,.receipt .rc-table{table-layout:fixed;width:100%}'), 'invoice table fixed layout, totals visible');
  ok(css.includes('.modal>.body{overflow-x:hidden}'), 'modal body never clips sideways');
}
