'use strict';
/* v2.8.0 final migration: model, bridge validation, Firestore seed.
   Synthetic clone-shaped data only; no live data or Firestore. */
const assert = require('assert');
const C = require('../src/core.js');
const M = require('../src/campaign-model.js');
const B = require('../src/bridge-commands.js');
const SpendImport = require('../src/spend-import.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.strictEqual(a, b, m + ` (${a} !== ${b})`); n++; };

function shapedDb() {
  const d = C.ensure(C.defaultDb());
  d.settings.baseRate = 136.5; d.settings.marginPct = 23;
  const pages = {
    'CUST-001': 'Adif Real Estate', 'CUST-002': 'Butterfly Real Estate company',
    'CUST-003': 'Md Faisal Habib', 'CUST-004': 'Mohammad Aslam Mridha',
    'CUST-005': 'Hotel and Resort Project - BD', 'CUST-006': 'Payra international',
    'CUST-007': 'Israt Investment Property', 'CUST-008': 'Halal Investment Hub',
    'CUST-009': 'Seablue Capital', 'CUST-010': 'Bangladesh Agro Resort - Pirojpur',
    'CUST-011': 'BA Mizanur Rahman Tuhin', 'CUST-012': 'Md Faisal Habib - Bahrain Oman'
  };
  for (let i = 1; i <= 12; i++) {
    const code = 'CUST-' + String(i).padStart(3, '0');
    d.customers.push({
      id: 'cust' + i, code, name: code === 'CUST-003' || code === 'CUST-012' ? 'Faysal Habib' :
        code === 'CUST-005' || code === 'CUST-010' ? 'Sahin' : 'Customer ' + i,
      page: pages[code], pageUrl: '',
      phone: code === 'CUST-003' ? '+880 1958-183123' : code === 'CUST-012' ? '+8801958183123' :
        code === 'CUST-005' ? '8801958179619' : code === 'CUST-010' ? '+880 1704-675306' : '01' + i,
      carriedForward: []
    });
  }
  const plan = [
    ['CUST-001','2026-12-02','Completed'],['CUST-002','2026-12-03','Completed'],
    ['CUST-003','2026-12-03','Completed'],['CUST-004','2026-12-03','Completed'],
    ['CUST-005','2026-12-03','Completed'],['CUST-006','2026-12-04','Completed'],
    ['CUST-007','2026-12-05','Completed'],['CUST-008','2026-12-09','Running'],
    ['CUST-006','2026-12-09','Running'],['CUST-007','2026-12-10','Running'],
    ['CUST-002','2026-12-10','Running'],['CUST-004','2026-12-10','Completed'],
    ['CUST-001','2026-12-10','Running'],['CUST-009','2026-12-10','Running'],
    ['CUST-003','2026-12-11','Running'],['CUST-005','2026-12-11','Running'],
    ['CUST-010','2026-12-11','Running'],['CUST-011','2026-12-11','Running'],
    ['CUST-004','2026-12-11','Running'],['CUST-012','2026-12-11','Running']
  ];
  plan.forEach(([code, date, status], i) => {
    const cust = d.customers.find(c => c.code === code);
    d.tx.push({
      id: 'tx' + String(i + 1).padStart(2, '0'), customerId: cust.id, date,
      createdAt: date + 'T00:00:' + String(i).padStart(2, '0') + '.000Z',
      page: cust.page, paid: 1370 + i * 137, rate: 137, marginPct: 23,
      used: i === 19 ? 0 : 1 + i / 10, status, note: ''
    });
  });
  d.fund.push({ id: 'fund1', amountUsd: 500, rate: 137, date: '2026-12-01' });
  d.fundCredit.push({ id: 'credit1', amountUsd: 9.5, date: '2026-12-11', purpose: 'fees', note: '' });
  return d;
}

/* Preview is read-only and cent-exact; Shahin cannot jump the queue. */
{
  const d = shapedDb(); const before = JSON.stringify(d);
  const p = M.migrationPreview(d, { stage: 'faisal', migrationId: 'v280-final-migration', expectedCustomerCount: 12, expectedCampaignCount: 20 });
  ok(p.ok, 'Faisal preview reconciles');
  eq(JSON.stringify(d), before, 'preview does not mutate db');
  eq(p.numbering[0].campaignCode, 'CAMP-0001', 'numbering starts CAMP-0001');
  eq(p.numbering[19].campaignCode, 'CAMP-0020', 'numbering ends CAMP-0020');
  eq(p.numbering[14].customerCode, 'CUST-003', 'Europe is CAMP-0015 under CUST-003');
  eq(p.numbering[19].customerCode, 'CUST-012', 'Bahrain-Oman planned CAMP-0020 before merge');
  eq(p.reservations.length, 32, '12 customer + 20 campaign reservations');
  eq(p.nextCustomerNumber, 13, 'next customer counter');
  eq(p.nextCampaignNumber, 21, 'next campaign counter');
  eq(M.migrationPreview(d, { stage: 'shahin', migrationId: 'v280-final-migration' }).error, 'faisal-stage-required', 'Shahin stage blocked before Faisal');
  eq(M.migrationPreview(d, { stage: 'faisal', migrationId: 'x', expectedCustomerCount: 11 }).error, 'migration-count-mismatch', 'count guard stops migration');
}

/* Faisal then Shahin, idempotent reruns, phone decision, provenance. */
{
  const d = shapedDb();
  const before = M.snapshotFigures(d);
  let r = M.applyMigration(d, { stage: 'faisal', approved: true, migrationId: 'v280-final-migration', expectedCustomerCount: 12, expectedCampaignCount: 20 });
  ok(r.ok, 'Faisal apply');
  eq(d.customers.length, 11, 'Faisal duplicate removed');
  eq(d.tx.filter(t => t.campaignNumber > 0).length, 20, 'all campaigns numbered');
  eq(d.deposits.length, 20, 'opening lots created');
  eq(d.expenseEvents.length, 19, 'opening expenses created (one zero-used campaign)');
  eq(r.tombstones.length, 1, 'Faisal tombstone returned');
  eq(r.tombstones[0].id, 'cust12', 'CUST-012 internal id tombstoned');
  ok(d.settings.retiredCustomerCodes.includes('CUST-012'), 'CUST-012 retired projection');
  const faisal = d.customers.find(c => c.code === 'CUST-003');
  eq(faisal.phone, '+880 1958-183123', 'Faisal surviving phone kept');
  eq(faisal.mergedFrom[0].phone, '+8801958183123', 'Faisal duplicate phone provenance kept');
  eq(d.tx.find(t => t.id === 'tx20').customerId, 'cust3', 'Bahrain-Oman moved under CUST-003');
  eq(d.tx.find(t => t.id === 'tx20').legacyCustomerCode, 'CUST-012', 'legacy customer code provenance');
  eq(d.deposits.find(x => x.campaignId === 'tx20').customerId, 'cust12', 'append-only lot customerId never rewritten');
  const counts = [d.deposits.length, d.expenseEvents.length, d.expenseAllocations.length, d.auditEvents.length];
  r = M.applyMigration(d, { stage: 'faisal', approved: true, migrationId: 'v280-final-migration' });
  ok(r.ok && r.duplicate, 'Faisal rerun duplicate');
  eq(r.changed.length, 0, 'Faisal rerun changes nothing');
  assert.deepStrictEqual([d.deposits.length, d.expenseEvents.length, d.expenseAllocations.length, d.auditEvents.length], counts); n++;

  r = M.applyMigration(d, { stage: 'shahin', approved: true, migrationId: 'v280-final-migration', expectedCustomerCount: 11, expectedCampaignCount: 20 });
  ok(r.ok, 'Shahin apply');
  eq(d.customers.length, 10, 'Shahin duplicate removed');
  const shahin = d.customers.find(c => c.code === 'CUST-005');
  eq(shahin.phone, '8801958179619', 'Hotel number is primary');
  ok(shahin.note.includes('Agro Resort phone (CUST-010'), 'Agro number labelled in customer note');
  ok(shahin.note.includes('+880 1704-675306'), 'Agro number preserved in note');
  eq(shahin.phoneNotes[0].sourceCustomerCode, 'CUST-010', 'Agro phone structured provenance');
  eq(d.tx.find(t => t.id === 'tx17').customerId, 'cust5', 'Agro campaign moved under CUST-005');
  ok(d.settings.retiredCustomerCodes.includes('CUST-010'), 'CUST-010 retired projection');
  const after = M.snapshotFigures(d);
  eq(after.global.fundRemaining, before.global.fundRemaining, 'fund remaining identical');
  eq(after.global.need, before.global.need, 'Need identical');
  eq(after.global.extra, before.global.extra, 'Extra identical');
  eq(after.global.additionalProfit, before.global.additionalProfit, 'Additional Profit identical');
  for (const id of Object.keys(before.perCampaign)) {
    eq(after.perCampaign[id].remaining, before.perCampaign[id].remaining, 'campaign remaining identical ' + id);
  }
  r = M.applyMigration(d, { stage: 'shahin', approved: true, migrationId: 'v280-final-migration' });
  ok(r.ok && r.duplicate && r.changed.length === 0, 'Shahin rerun idempotent');
  eq(r.reservations.length, 32, 'rerun seed plan still includes retired customer reservations');
}

/* Bridge validation + execution shape. */
{
  ok(B.COMMAND_KINDS.includes('migration_preview'), 'bridge preview kind');
  ok(B.COMMAND_KINDS.includes('migration_apply'), 'bridge apply kind');
  assert.throws(() => B.validateCommand({ id: 'm1', kind: 'migration_apply', args: { stage: 'faisal', migrationId: 'v280-final-migration', reason: 'x' } }),
    e => e.code === 'confirm-required'); n++;
  assert.throws(() => B.validateCommand({ id: 'm1', kind: 'migration_apply', args: { stage: 'faisal', migrationId: 'v280-final-migration', confirmed: true, reason: 'x' } }),
    e => e.code === 'confirm-required'); n++;
  const d = shapedDb();
  const deps = { Core: C, SpendImport, CampaignModel: M, nowISO: '2026-12-12T00:00:00.000Z' };
  const preview = B.executeCommand(d, { id: 'm-preview', kind: 'migration_preview', args: { stage: 'faisal', migrationId: 'v280-final-migration' } }, deps);
  ok(preview.result.ok && !preview.changed, 'bridge preview read-only');
  const applied = B.executeCommand(d, { id: 'm-apply', kind: 'migration_apply', args: { stage: 'faisal', migrationId: 'v280-final-migration', confirmed: true, backupConfirmed: true, reason: 'approved', expectedCustomerCount: 12, expectedCampaignCount: 20 } }, { ...deps, migrationFirestoreSeeded: true });
  ok(applied.changed, 'bridge apply changed');
  eq(applied.result.firestoreSeeded, true, 'bridge result reports Firestore seed');
  eq(applied.tombstones[0].id, 'cust12', 'bridge apply tombstone');
}

/* Firestore seed transaction: exact write, rerun no-op, mismatch stop. */
async function firestoreSeedTests() {
  global.window = { __FIREBASE_CONFIG__: { apiKey: 'test-only' } };
  delete require.cache[require.resolve('../src/sync-firebase.js')];
  const FB = require('../src/sync-firebase.js');
  const store = new Map(); const clone = v => JSON.parse(JSON.stringify(v));
  const pathOf = ref => ref._path.join('/');
  const fsMod = {
    getFirestore: () => ({}),
    collection: (db, ...path) => ({ _path: path }),
    doc: (first, ...rest) => ({ _path: first && first._path ? [...first._path, ...rest] : rest }),
    runTransaction: async (db, fn) => {
      const writes = [];
      const tx = {
        get: async ref => { const data = store.get(pathOf(ref)); return { exists: () => data !== undefined, data: () => data ? clone(data) : undefined }; },
        set: (ref, data) => writes.push([pathOf(ref), clone(data)])
      };
      const result = await fn(tx);
      for (const [k, v] of writes) store.set(k, v);
      return result;
    }
  };
  const adapter = FB.createAdapter({ appMod: { initializeApp: () => ({}) }, authMod: { getAuth: () => ({ currentUser: { uid: 'uid-test' } }) }, fsMod });
  const d = shapedDb();
  const preview = M.migrationPreview(d, { stage: 'faisal', migrationId: 'v280-final-migration' });
  const seedArgs = {
    migrationId: preview.migrationId, reservations: preview.reservations, retirements: preview.retirements,
    nextCustomerNumber: preview.nextCustomerNumber, nextCampaignNumber: preview.nextCampaignNumber,
    now: '2026-12-12T00:00:00.000Z'
  };
  const seeded = await adapter.seedMigrationNumbering(seedArgs);
  ok(seeded.ok && !seeded.duplicate, 'Firestore migration seed writes');
  assert.deepStrictEqual(store.get('users/uid-test/meta/numbering'), { nextCustomerNumber: 13, nextCampaignNumber: 21, schemaVersion: 1 }); n++;
  eq([...store.keys()].filter(k => k.includes('/numberReservations/')).length, 32, 'all reservations seeded');
  ok(store.get('users/uid-test/retiredNumbers/CUST-012'), 'CUST-012 retired in Firestore');
  const rerun = await adapter.seedMigrationNumbering(seedArgs);
  ok(rerun.ok && rerun.duplicate, 'Firestore seed rerun no-op');
  const bad = clone(seedArgs); bad.reservations[0].internalId = 'other';
  await assert.rejects(adapter.seedMigrationNumbering(bad), e => e.code === 'number-reservation-mismatch'); n++;
  const partialPreview = M.migrationPreview(shapedDb(), { stage: 'shahin', migrationId: 'v280-final-migration' });
  eq(partialPreview.ok, false, 'Shahin preview still gated in model');
}

firestoreSeedTests().then(() => {
  console.log(`phase2 migration tests passed (${n} checks)`);
}).catch(e => { console.error(e); process.exit(1); });
