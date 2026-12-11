'use strict';
/* Campaign Management Software by Digi Bhai — v2.7.4 regression tests.
   Fund Credit (খরচ) — user decisions 11 Dec 2026 (spec
   hidden_files/v274-spec-credit-fund.md):
   1. Fund button renamed "ফান্ড লেনদেন" / "Fund Transaction"; one form
      with a Debit/Credit toggle at the top. Debit = load dollars (the
      old fields); Credit = expense — no rate, only amount/date/purpose/
      note — and it deducts from the fund. The "Bought ($)" field and
      its bought−credit suggestion are GONE (profitLoadSuggestion /
      profitAppliedAmount removed from core.js).
   2. Fund maths: remaining = loaded − used − credit. Additional Profit
      is already inside remaining via Completed orders — never added
      again. No separate bonus/income entry anywhere.
   3. Fund display: Total Fund Loaded, Total Used, Remaining Balance,
      plus Need Balance (only when short) and Extra Balance (only when
      surplus). Credit lives INSIDE the Fund tab — no new bottom tab
      (phone stays at 5 tabs); phone shows two sub-sections inside the
      Fund screen, PC shows the same Credit section in the Fund view.
   4. Credit entries sync phone↔PC via Firestore (merge + tombstone),
      survive .itcb backup/restore, appear in the audit log, and are
      editable/deletable. Bridge commands add/update/delete_fund_credit
      + get_data returns fundCredit.
   5. EN/BN parity for every new string (covered by i18n.test.js +
      the 254 §6 check); this file asserts the fund button name. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const Core = require('../src/core.js');
const Sync = require('../src/sync.js');
const Bridge = require('../src/bridge-commands.js');
const SpendImport = require('../src/spend-import.js');
const I18n = require('../src/i18n.js');

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('PASS ' + name);
}

/* Extract one function body from a source string (brace-matched). */
function fnBody(src, sig) {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, sig + ' not found');
  let depth = 0, j = src.indexOf('{', i);
  assert.ok(j > i, 'no body for ' + sig);
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}') { depth--; if (depth === 0) return src.slice(i, k + 1); }
  }
  throw new Error('unbalanced braces for ' + sig);
}

function approx(a, b, tol) { return Math.abs(a - b) <= (tol || 0.01); }
function bridgeDeps() {
  return {
    Core, SpendImport,
    resolveSpendCustomer: (d, args) => Bridge.resolveSpendCustomerByPage(d, args, { SpendImport }),
    nowISO: '2026-12-08T02:00:00.000Z'
  };
}
/* The 3 real expense entries the user will add after installing v2.7.4
   (card fee $2, accidental loss $6, decline fees $1.50 — spec §3). */
const REAL_CREDITS = [
  { id: 'fc-fee', date: '2026-12-11', amountUsd: 2, purpose: 'Card fee', note: 'Card purchase charge' },
  { id: 'fc-loss', date: '2026-12-11', amountUsd: 6, purpose: 'Accidental loss', note: 'Lost by a mistaken press' },
  { id: 'fc-decline', date: '2026-12-11', amountUsd: 1.5, purpose: 'Card decline fee', note: '3 declines × $0.50' }
];
function fundDb() {
  const db = Core.defaultDb();
  Core.ensure(db);
  db.fund.push({ id: 'f1', date: '2026-12-10', source: 'Binance', rate: 135.87, usd: 150, note: '' });
  return db;
}
function customerDb() {
  const db = fundDb();
  db.customers.push({ id: 'c1', name: 'Test Customer', page: 'Test Page', phone: '', createdAt: '2026-12-10T00:00:00.000Z' });
  // ৳10000, 23% margin, rate 136.5 → received $56.41, used $0 → remaining $56.41.
  db.tx.push({ id: 't1', customerId: 'c1', date: '2026-12-10', paid: 10000, marginPct: 23, rate: 136.5, used: 0, status: 'Running' });
  return db;
}

/* ---------- 1. Storage: defaultDb / ensure ---------- */
check('fundCredit: defaultDb has an empty array; ensure adds it to an old db and drops amount <= 0 entries', () => {
  assert.deepStrictEqual(Core.defaultDb().fundCredit, [], 'new db starts with no credit entries');
  const old = { settings: { baseRate: 136.5 }, customers: [], tx: [], fund: [], dollarPurchases: [] };
  Core.ensure(old);
  assert.deepStrictEqual(old.fundCredit, [], 'old db without fundCredit gets an empty array (old maths unchanged)');
  const dirty = Core.defaultDb();
  dirty.fundCredit = [
    { id: 'a', date: '2026-12-11', amountUsd: 2, purpose: 'Card fee', note: '' },
    { id: 'b', date: '2026-12-11', amountUsd: 0, purpose: 'Zero', note: '' },
    { id: 'c', date: '2026-12-11', amountUsd: -5, purpose: 'Negative', note: '' },
    null, 'junk'
  ];
  Core.ensure(dirty);
  assert.strictEqual(dirty.fundCredit.length, 1, 'only the valid entry survives ensure');
  assert.strictEqual(dirty.fundCredit[0].id, 'a');
  assert.strictEqual(dirty.fundCredit[0].amountUsd, 2);
});

/* ---------- 2. Fund maths ---------- */
check('fundCreditTotal sums entries; $0 credit leaves the old maths identical', () => {
  const db = fundDb();
  assert.strictEqual(Core.fundCreditTotal(db), 0, 'no credit entries = $0');
  const s0 = Core.fundSummary(db);
  assert.strictEqual(s0.loaded, 150, 'loaded $150');
  assert.strictEqual(s0.used, 0);
  assert.strictEqual(s0.credit, 0);
  assert.strictEqual(s0.remaining, 150, 'remaining = loaded - used when credit is $0');
  db.fundCredit.push(...REAL_CREDITS.map(e => ({ ...e })));
  assert.ok(approx(Core.fundCreditTotal(db), 9.5), 'the 3 real expenses total $9.50');
  const s = Core.fundSummary(db);
  assert.strictEqual(s.credit, 9.5, 'fundSummary carries the credit total');
  assert.ok(approx(s.remaining, 140.5), 'remaining = loaded - used - credit (150 - 0 - 9.50)');
});

check('fund remaining = loaded - used - credit, with Meta spend in the middle', () => {
  const db = customerDb();
  db.tx[0].used = 20; // $20 Meta spend on the Running order
  db.fundCredit.push(...REAL_CREDITS.map(e => ({ ...e })));
  const s = Core.fundSummary(db);
  assert.strictEqual(s.loaded, 150);
  assert.strictEqual(s.used, 20);
  assert.strictEqual(s.credit, 9.5);
  assert.ok(approx(s.remaining, 120.5), '150 - 20 - 9.50 = 120.50');
  // Additional Profit is already inside remaining via Completed orders —
  // completing the order must not change the fund at all.
  db.tx[0].status = 'Completed';
  const s2 = Core.fundSummary(db);
  assert.deepStrictEqual(s2, s, 'completing an order never touches the fund (no double-count)');
  assert.ok(approx(Core.profitSummary(db).total, 36.41), 'the Completed leftover is $36.41 of Additional Profit, derived only');
});

/* ---------- 3. Need / Extra Balance ---------- */
check('fundNeedExtra: surplus -> extra only; shortfall -> need only; exact -> both 0', () => {
  const db = customerDb(); // customer remaining $56.41, fund remaining $150
  const ne0 = Core.fundNeedExtra(db);
  assert.ok(approx(ne0.customerRemaining, 56.41), 'total customer remaining $56.41');
  assert.strictEqual(ne0.need, 0, 'no need when the fund covers the customers');
  assert.ok(approx(ne0.extra, 93.59), 'extra = 150 - 56.41 = $93.59');
  // The 3 real expenses ($9.50) shrink the surplus, they do not create a need.
  db.fundCredit.push(...REAL_CREDITS.map(e => ({ ...e })));
  const ne1 = Core.fundNeedExtra(db);
  assert.strictEqual(ne1.need, 0);
  assert.ok(approx(ne1.extra, 84.09), 'extra = 140.50 - 56.41 = $84.09');
  // A big expense flips it into a shortfall: fund remaining $50 < $56.41.
  db.fundCredit.push({ id: 'fc-big', date: '2026-12-11', amountUsd: 90.5, purpose: 'Test', note: '' });
  const ne2 = Core.fundNeedExtra(db);
  assert.ok(approx(ne2.need, 6.41), 'need = 56.41 - 50 = $6.41');
  assert.strictEqual(ne2.extra, 0, 'no extra while short');
  // Exact cover: remove the big expense, add exactly the surplus.
  db.fundCredit = db.fundCredit.filter(e => e.id !== 'fc-big');
  db.fundCredit.push({ id: 'fc-exact', date: '2026-12-11', amountUsd: 84.09, purpose: 'Test', note: '' });
  const ne3 = Core.fundNeedExtra(db);
  assert.strictEqual(ne3.need, 0, 'exact cover: no need');
  assert.strictEqual(ne3.extra, 0, 'exact cover: no extra');
});

/* ---------- 4. Merge sync: credit entries + deletion tombstones ---------- */
check('merge sync: a credit entry added on one device appears on the other; a deletion propagates via tombstone', () => {
  const a = fundDb();
  a.syncMeta = { deviceId: 'dev-a', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null };
  const b = fundDb();
  b.syncMeta = { deviceId: 'dev-b', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null };
  // A adds the card-fee expense.
  a.fundCredit.push({ ...REAL_CREDITS[0], createdAt: '2026-12-11T00:00:00.000Z', deviceId: 'dev-a', updatedAt: '2026-12-11T00:00:00.000Z' });
  Sync.markChanged(a, 'fundCredit', 'fc-fee');
  const merged = Sync.mergeDb(b, a);
  assert.strictEqual(merged.fundCredit.length, 1, 'the entry arrives on B');
  assert.strictEqual(merged.fundCredit[0].purpose, 'Card fee');
  // A deletes it — exactly like the app's delCredit: remove the record,
  // then record the tombstone (a bare JS delete never survives the merge).
  a.fundCredit = a.fundCredit.filter(e => e.id !== 'fc-fee');
  Sync.markDeleted(a, 'fundCredit', 'fc-fee');
  assert.strictEqual(a.fundCredit.length, 0, 'A no longer holds the entry');
  assert.strictEqual(a.syncMeta.tombstones.length, 1, 'A records a tombstone');
  assert.strictEqual(a.syncMeta.tombstones[0].type, 'fundCredit');
  const merged2 = Sync.mergeDb(merged, a);
  assert.strictEqual(merged2.fundCredit.length, 0, 'the deletion propagates to B');
  assert.strictEqual(merged2.syncMeta.tombstones.length, 1, 'the tombstone itself merges');
  // A record edited AFTER the tombstone still wins (same rule as tx).
  const c = fundDb();
  c.syncMeta = { deviceId: 'dev-c', outbox: [], tombstones: [], lastSyncAt: null, lastPulledAt: null };
  c.fundCredit.push({ ...REAL_CREDITS[0], updatedAt: '2026-12-12T00:00:00.000Z' });
  const merged3 = Sync.mergeDb(c, { customers: [], tx: [], fund: [], fundCredit: [], syncMeta: { tombstones: [{ type: 'fundCredit', id: 'fc-fee', deletedAt: '2026-12-11T00:00:00.000Z' }] } });
  assert.strictEqual(merged3.fundCredit.length, 1, 'a post-tombstone edit survives the merge');
});

/* ---------- 5. Fingerprint + backup/restore ---------- */
check('dbFingerprint changes when a credit entry changes (sync detects it)', () => {
  const db = fundDb();
  const f0 = Core.dbFingerprint(db);
  db.fundCredit.push({ ...REAL_CREDITS[0] });
  assert.notStrictEqual(Core.dbFingerprint(db), f0, 'adding a credit entry changes the fingerprint');
  db.fundCredit[0].amountUsd = 3;
  const f1 = Core.dbFingerprint(db);
  assert.notStrictEqual(f1, Core.dbFingerprint(fundDb()), 'editing a credit entry changes the fingerprint');
  db.fundCredit = [];
  assert.strictEqual(Core.dbFingerprint(db), f0, 'removing the entries restores the original fingerprint');
});

check('.itcb backup/restore round-trip keeps every credit entry with all fields', () => {
  const db = fundDb();
  db.fundCredit.push(...REAL_CREDITS.map(e => ({ ...e, createdAt: '2026-12-11T00:00:00.000Z', deviceId: 'dev-a' })));
  // The .itcb backup serializes the whole db as JSON.
  const restored = JSON.parse(JSON.stringify(db));
  Core.ensure(restored);
  assert.strictEqual(restored.fundCredit.length, 3, 'all 3 entries survive the round-trip');
  assert.deepStrictEqual(restored.fundCredit.map(e => e.amountUsd), [2, 6, 1.5]);
  assert.deepStrictEqual(restored.fundCredit.map(e => e.purpose), ['Card fee', 'Accidental loss', 'Card decline fee']);
  assert.ok(approx(Core.fundCreditTotal(restored), 9.5), 'the total is intact after restore');
});

/* ---------- 6. UI: Fund tab, form, Need/Extra cards ---------- */
check('no new bottom tab: NAV is still dashboard/customers/tx/fund/reports/settings — Credit lives inside the Fund view', () => {
  const navStart = appSrc.indexOf('const NAV = [');
  const nav = appSrc.slice(navStart, appSrc.indexOf('];', navStart));
  assert.ok(!nav.includes("'credit'"), 'no credit tab in the bottom nav');
  assert.ok(nav.includes("'fund'"), 'the Fund tab is still there');
  assert.strictEqual((nav.match(/\['/g) || []).length, 6, 'exactly 6 nav entries (5 on the phone, settings is the gear)');
  const fund = fnBody(appSrc, 'function viewFund(v, top)');
  assert.ok(fund.includes("t('fund.creditSection')"), 'the Fund view shows the Credit section');
  assert.ok(fund.includes("data-act=\"fundSubTab\""), 'phone + PC switch loads/credit inside the Fund view');
  assert.ok(fund.includes('fundSubTab'), 'the sub-tab state drives which list renders');
});

check('fund view: Need/Extra KPI cards render only when > 0; Remaining shows the credit sub-line when credit > 0', () => {
  const fund = fnBody(appSrc, 'function viewFund(v, top)');
  assert.ok(fund.includes('ne.need > 0'), 'Need card only when short');
  assert.ok(fund.includes('ne.extra > 0'), 'Extra card only when surplus');
  assert.ok(fund.includes("t('fund.needBalance')"), 'Need card uses the Need Balance label');
  assert.ok(fund.includes("t('fund.extraBalance')"), 'Extra card uses the Extra Balance label');
  assert.ok(fund.includes("t('fund.needHint')"), 'Need card explains what it means');
  assert.ok(fund.includes("t('fund.extraHint')"), 'Extra card explains what it means');
  assert.ok(fund.includes('C.fundNeedExtra(db)'), 'the view reads fundNeedExtra');
  assert.ok(fund.includes('f.credit > 0'), 'Remaining shows a credit sub-line only when credit exists');
});

check('fund button is renamed Fund Transaction / ফান্ড লেনদেন; the old Load Dollar label is gone', () => {
  assert.strictEqual(I18n.STRINGS.en['fund.new'], 'Fund Transaction');
  assert.strictEqual(I18n.STRINGS.bn['fund.new'], 'ফান্ড লেনদেন');
  assert.ok(!appSrc.includes('Load Dollar to Add Fund'), 'the old button label is gone');
  const fund = fnBody(appSrc, 'function viewFund(v, top)');
  assert.ok(fund.includes("t('fund.new')"), 'the Fund view button uses the new label');
});

check('fundTxnForm: Debit/Credit toggle at top; no Bought field; Credit has no rate; Debit keeps the purchase-log link', () => {
  const form = fnBody(appSrc, 'function fundTxnForm(r, opts)');
  assert.ok(form.includes('name="txnKind"'), 'Debit/Credit toggle at the top');
  assert.ok(form.includes("value=\"debit\""), 'Debit option exists');
  assert.ok(form.includes("value=\"credit\""), 'Credit option exists');
  assert.ok(!form.includes('boughtUsd'), 'no Bought ($) field anywhere in the form');
  assert.ok(form.includes('name="amountUsd"'), 'Credit amount field');
  assert.ok(form.includes('name="purpose"'), 'Credit purpose field');
  assert.ok(form.includes('name="cnote"'), 'Credit note field');
  assert.ok(form.includes('data-txn="credit"'), 'Credit fields are tagged credit-only');
  assert.ok(form.includes('data-txn="debit"'), 'Debit fields are tagged debit-only');
  assert.ok(form.includes('<label data-txn="debit">${esc(t(\'tx.rateLabel\'))}'), 'the rate field belongs to the Debit set only');
  assert.ok(form.includes('const pid = rec.usd > 0 ? upsertPurchase(nf) : null;'), 'a Debit load still links the purchase log');
  assert.ok(form.includes("audit('fund.credit.add'"), 'Credit add is audited');
  assert.ok(form.includes("audit('fund.credit.edit'"), 'Credit edit is audited');
  assert.ok(form.includes("t('fund.creditInvalid')"), 'empty amount/purpose is rejected with a message');
  assert.ok(form.includes('kind === \'credit\''), 'the save branches on the toggle');
  assert.ok(form.includes("type: 'fundCredit'"), 'a Credit save commits a fundCredit record');
});

/* ---------- 7. Bridge credit commands ---------- */
check('bridge add_fund_credit: valid entry is added + outboxed; bad amount/purpose are rejected at validation', () => {
  const db = fundDb();
  const r = Bridge.executeCommand(db, { kind: 'add_fund_credit', args: { date: '2026-12-11', amountUsd: 2, purpose: 'Card fee', note: 'Card purchase charge' } }, bridgeDeps());
  assert.strictEqual(r.changed, true);
  assert.strictEqual(db.fundCredit.length, 1, 'the entry is in the db');
  assert.strictEqual(db.fundCredit[0].amountUsd, 2);
  assert.strictEqual(db.fundCredit[0].purpose, 'Card fee');
  assert.strictEqual(db.fundCredit[0].date, '2026-12-11');
  assert.deepStrictEqual(r.outbox, [{ type: 'fundCredit', id: db.fundCredit[0].id }], 'the new entry is queued for sync');
  assert.ok(approx(Core.fundSummary(db).remaining, 148), 'the fund drops by $2 immediately');
  // Validation runs at parse time (validateCommand), before execution.
  const bad = (args) => () => Bridge.validateCommand({ id: 'mumax-20261211-000001-a1b2', kind: 'add_fund_credit', args });
  assert.throws(bad({ amountUsd: 0, purpose: 'Card fee' }), e => /invalid-amount/.test(e.code || e.message), '$0 expense is rejected');
  assert.throws(bad({ amountUsd: -3, purpose: 'Card fee' }), e => /invalid-amount/.test(e.code || e.message), 'negative expense is rejected');
  assert.throws(bad({ amountUsd: 2, purpose: '   ' }), e => /invalid-args/.test(e.code || e.message), 'empty purpose is rejected');
  assert.throws(bad({ amountUsd: 2 }), e => /invalid-args/.test(e.code || e.message), 'missing purpose is rejected');
  assert.throws(bad({ amountUsd: 2, purpose: 'Card fee', rate: 136 }), e => /invalid-args/.test(e.code || e.message), 'a rate arg is rejected — Credit has no rate');
});

check('bridge update/delete_fund_credit: edit changes the entry; delete removes it and returns a tombstone; unknown id is not-found', () => {
  const db = fundDb();
  const added = Bridge.executeCommand(db, { kind: 'add_fund_credit', args: { date: '2026-12-11', amountUsd: 6, purpose: 'Accidental loss' } }, bridgeDeps());
  const id = added.result.fundCreditId;
  const up = Bridge.executeCommand(db, { kind: 'update_fund_credit', args: { id, amountUsd: 6.5, purpose: 'Accidental loss (corrected)' } }, bridgeDeps());
  assert.strictEqual(db.fundCredit[0].amountUsd, 6.5, 'the amount is updated');
  assert.strictEqual(db.fundCredit[0].purpose, 'Accidental loss (corrected)', 'the purpose is updated');
  assert.strictEqual(up.result.changed.amountUsd.to, 6.5, 'the change is reported');
  assert.deepStrictEqual(up.outbox, [{ type: 'fundCredit', id }], 'the edit is queued for sync');
  assert.throws(() => Bridge.executeCommand(db, { kind: 'update_fund_credit', args: { id: 'no-such-id', amountUsd: 1 } }, bridgeDeps()), e => /not-found/.test(e.code || e.message), 'updating an unknown id is not-found');
  const del = Bridge.executeCommand(db, { kind: 'delete_fund_credit', args: { id } }, bridgeDeps());
  assert.strictEqual(db.fundCredit.length, 0, 'the entry is gone');
  assert.deepStrictEqual(del.tombstones, [{ type: 'fundCredit', id }], 'the delete returns a tombstone for the merge sync');
  assert.strictEqual(del.result.deleted.amountUsd, 6.5, 'the deleted entry is reported');
  assert.throws(() => Bridge.executeCommand(db, { kind: 'delete_fund_credit', args: { id } }, bridgeDeps()), e => /not-found/.test(e.code || e.message), 'deleting twice is not-found');
  // A delete command needs confirm:true at validation (like delete_fund).
  assert.throws(() => Bridge.validateCommand({ id: 'mumax-20261211-000002-a1b2', kind: 'delete_fund_credit', args: { id: 'x' } }), e => /confirm/.test(e.code || e.message), 'delete without confirm is rejected');
  assert.doesNotThrow(() => Bridge.validateCommand({ id: 'mumax-20261211-000003-a1b2', kind: 'delete_fund_credit', args: { id: 'x', confirm: true } }), 'delete with confirm:true validates');
});

check('bridge get_data returns fundCredit + its count', () => {
  const db = fundDb();
  db.fundCredit.push(...REAL_CREDITS.map(e => ({ ...e })));
  const r = Bridge.executeCommand(db, { kind: 'get_data', args: {} }, bridgeDeps());
  assert.strictEqual(r.result.counts.fundCredit, 3, 'count includes fundCredit');
  assert.strictEqual(r.result.fundCredit.length, 3, 'the entries are returned');
  assert.deepStrictEqual(r.result.fundCredit.map(e => e.purpose), ['Card fee', 'Accidental loss', 'Card decline fee']);
});

/* ---------- 8. Receipt seal/logo persistence (v2.7.4 §8) ----------
   The receipt logo + seal used to disappear on update/reinstall.
   They are now baked into the build as built-in defaults:
   - logo: src/assets/receipt-logo.png (the DigiBhai wordmark),
   - seal: src/assets/receipt-seal.png (only the circular stamp,
     cropped out of 1__3.png — the signature scribble is NOT used).
   A custom upload still wins; 'none' hides the logo/seal; the
   signature stays blank by default (the user confirmed it is empty). */
function readPng(path) {
  const b = fs.readFileSync(path);
  assert.ok(b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47, 'not a PNG: ' + path);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), colorType: b[25], bytes: b.length };
}
check('receipt assets: bundled logo + seal exist, are real PNGs, right sizes', () => {
  const logo = readPng(path.join(SRC, 'assets/receipt-logo.png'));
  assert.strictEqual(logo.width, 624, 'receipt logo is 624px wide');
  assert.strictEqual(logo.height, 155, 'receipt logo is 155px tall');
  assert.strictEqual(logo.colorType, 6, 'receipt logo is RGBA');
  const seal = readPng(path.join(SRC, 'assets/receipt-seal.png'));
  /* v2.7.5 — seal asset replaced by user-supplied Sil.png
     (signature + seal together, 400x178). */
  assert.strictEqual(seal.width, 400, 'receipt seal is Sil.png 400px wide');
  assert.strictEqual(seal.height, 178, 'receipt seal is Sil.png 178px tall');
  assert.strictEqual(seal.colorType, 6, 'receipt seal is RGBA');
  assert.ok(seal.bytes > 10000 && seal.bytes < 500000, 'seal file is a plausible size, got ' + seal.bytes);
  // Both are bundled by the build: Electron packs src/**, Capacitor syncs webDir=src.
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  assert.ok((pkg.build.files || []).includes('src/**/*'), 'electron-builder packs src/** (assets included)');
  const cap = JSON.parse(fs.readFileSync(path.join(REPO, 'capacitor.config.json'), 'utf8'));
  assert.strictEqual(cap.webDir, 'src', 'Capacitor webDir is src (assets ship to Android)');
});

check('receipt logo default is the bundled DigiBhai wordmark (not the CAS app logo)', () => {
  assert.ok(appSrc.includes("fetch('assets/receipt-logo.png')"), 'logo preload fetches the receipt logo');
  assert.ok(appSrc.includes("return 'assets/receipt-logo.png';"), 'invoiceLogoSrc falls back to the receipt logo');
  assert.ok(!appSrc.includes("invoiceLogoSrc") || !/invoiceLogoSrc\([^)]*\)[\s\S]{0,400}assets\/logo-full\.png/.test(appSrc), 'invoiceLogoSrc never falls back to the app logo');
  const preview = fnBody(appSrc, 'function refreshInvoiceLogoPreview()');
  assert.ok(preview.includes("'assets/receipt-logo.png'"), 'Settings logo preview shows the receipt logo');
  // The CAS app logo is still the app logo — gate + About are untouched.
  assert.ok(appSrc.includes('<img class="gate-logo" src="assets/logo-full.png"'), 'login gate still uses the app logo');
  assert.ok(appSrc.includes('<img src="assets/logo-full.png" alt="CAS'), 'About still uses the app logo');
  assert.strictEqual(I18n.STRINGS.en['set.invLogoDefault'], 'Use default logo', 'EN Default button says default logo');
  assert.strictEqual(I18n.STRINGS.bn['set.invLogoDefault'], 'ডিফল্ট লোগো ব্যবহার করুন', 'BN Default button says default logo');
});

check('receipt seal default is the bundled seal; none hides it; a custom upload wins', () => {
  assert.ok(appSrc.includes('function ensureDefaultSealDataUrl()'), 'seal preload helper exists');
  assert.ok(appSrc.includes("fetch('assets/receipt-seal.png')"), 'seal preload fetches the bundled seal');
  assert.ok(appSrc.includes('downscaleDataUrl(dataUrl, 480)'), 'seal data URL is downscaled to 480px (PDF size guard)');
  assert.ok(appSrc.includes('function defaultSealSrc(v)'), 'seal resolver exists');
  const resolver = fnBody(appSrc, 'function defaultSealSrc(v)');
  assert.ok(resolver.includes("if (v === 'none') return '';"), "'none' hides the seal");
  assert.ok(resolver.includes("v.indexOf('data:image/') === 0"), 'a custom uploaded seal (data URL) wins');
  assert.ok(resolver.includes("return 'assets/receipt-seal.png';"), "unset seal falls back to the bundled seal");
  assert.ok(resolver.includes('defaultSealDataUrl'), 'preloaded data URL is used when available (PDF data: window)');
  // The PDF actions wait for the seal preload, like the logo preload.
  assert.ok(appSrc.includes('receiptPdf: async d => { await ensureDefaultLogoDataUrl(); await ensureDefaultSealDataUrl();'), 'receipt PDF waits for the seal preload');
  assert.ok(appSrc.includes('invoicePdf: async d => { await ensureDefaultLogoDataUrl(); await ensureDefaultSealDataUrl();'), 'invoice PDF waits for the seal preload');
});

check('receiptSealSigHtml: built-in seal shows by default; no signature image unless one is set', () => {
  const fn = fnBody(appSrc, 'function receiptSealSigHtml(disp)');
  assert.ok(fn.includes('defaultSealSrc(disp.seal)'), 'the stack resolves the seal through the default');
  assert.ok(fn.includes('rc-seal'), 'the seal img renders');
  assert.ok(fn.includes("if (!seal && !disp.signature) return '';"), 'nothing renders when seal is none and no signature is set');
  assert.ok(fn.includes('disp.signature ?'), 'the signature img renders only when a signature is set');
  assert.ok(!fn.includes('invSigLabel') && !fn.includes('invSealLabel'), 'no labels under the images');
  // The signature default is blank — the user confirmed it is empty.
  assert.strictEqual(Core.defaultDb().settings.invoiceSignature, '', 'default signature is empty');
  assert.strictEqual(Core.defaultDb().settings.invoiceSeal, '', 'default seal setting is empty (= built-in seal)');
});

check('Settings seal: Upload / Default / Remove buttons + actions; preview shows the built-in seal', () => {
  assert.ok(appSrc.includes('data-act="invSealUpload"'), 'Upload seal button exists');
  assert.ok(appSrc.includes('data-act="invSealDefault"'), 'Default seal button exists (back to the built-in seal)');
  assert.ok(appSrc.includes('data-act="invSealRemove"'), 'Remove seal button exists');
  assert.ok(appSrc.includes("invSealDefault: () => { pendingInvoiceSeal = ''; refreshInvoiceSealPreview(); }"), 'Default sets the seal back to built-in');
  assert.ok(appSrc.includes("invSealRemove: () => { pendingInvoiceSeal = 'none'; refreshInvoiceSealPreview(); }"), 'Remove sets the seal to none');
  const preview = fnBody(appSrc, 'function refreshInvoiceSealPreview()');
  assert.ok(preview.includes("t('set.invSealNone')"), "the 'none' state shows the No-seal text");
  assert.ok(preview.includes("'assets/receipt-seal.png'"), 'the preview shows the built-in seal when unset');
  for (const k of ['set.invSealDefault', 'set.invSealNone']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], 'i18n EN+BN: ' + k);
  }
  assert.strictEqual(I18n.STRINGS.en['set.invSealDefault'], 'Use default seal');
  assert.strictEqual(I18n.STRINGS.bn['set.invSealDefault'], 'ডিফল্ট সিল ব্যবহার করুন');
  assert.strictEqual(I18n.STRINGS.en['set.invSealNone'], 'No seal');
  assert.strictEqual(I18n.STRINGS.bn['set.invSealNone'], 'সিল নেই');
});

check('bridge: invoiceSeal accepts none (hide) and empty (built-in); garbage is still rejected', () => {
  const none = Bridge.validateSettingsUpdate({ invoiceSeal: 'none' });
  assert.ok(none && none.invoiceSeal === 'none', "'none' validates for the seal");
  const empty = Bridge.validateSettingsUpdate({ invoiceSeal: '' });
  assert.ok(empty && empty.invoiceSeal === '', 'empty seal validates (= built-in seal)');
  const custom = Bridge.validateSettingsUpdate({ invoiceSeal: 'data:image/png;base64,BBB' });
  assert.ok(custom && custom.invoiceSeal === 'data:image/png;base64,BBB', 'custom seal data URL validates');
  assert.throws(() => Bridge.validateSettingsUpdate({ invoiceSeal: 'data:text/plain;base64,AAA' }), e => /invalid-setting-value/.test(e.code || e.message), 'non-image seal is rejected');
});

console.log(`review-fixes-274 tests passed (${passed} checks)`);
