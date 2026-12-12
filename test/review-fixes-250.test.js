'use strict';
/* Campaign Management Software by Digi Bhai — v2.5.0 build tests.
   Static source checks (no DOM, no Firebase) + pure-logic checks:
   1. Header "Command check" button + last-checked time (item 1).
   2. Dollar Purchase section + avg-rate card gone from the Fund page,
      data intact (item 4 — the P2 check in review-fixes-246 covers the
      removal; here the header/delete/invoice/bridge checks live).
   3. Low-balance threshold stays 5 (item 3 — a setting, not code).
   4. Delete buttons small icon-only on phone + PC, confirm kept (item 5).
   5. Proper invoice generator + Settings (item 6).
   6. Bridge full plan: 14 kinds, tombstones reach sync (item 7).
      v2.5.3 added settle_transaction (15 kinds); v2.5.4 added
      unsettle_transaction (16 kinds). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const cssSrc = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const I18n = require('../src/i18n.js');
const Core = require('../src/core.js');
const Bridge = require('../src/bridge-commands.js');
const Receipt = require('../src/receipt.js');

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('PASS ' + name);
}

/* ---------- 1. Header Command Check button ----------
   v2.5.2 — the "last checked" span was REMOVED from the header (item
   13: it caused the phone header overflow). The time still lives in
   Settings → Drive/Bridge ("last command" line, #bridgeCmdLine), and
   the i18n key stays (other surfaces use it). render() now also
   refreshes the FAB (updateFab) between the header and the badges. */
check('header Command Check button sits next to the sync pill (no last-checked span since v2.5.2)', () => {
  assert.ok(htmlSrc.includes('id="bridgeCheckBtn"'), 'header button exists');
  assert.ok(htmlSrc.includes('data-act="checkBridge"'), 'header button runs checkBridge');
  assert.ok(!htmlSrc.includes('id="bridgeLastChecked"'), 'v2.5.2: last-checked span removed from the header (overflow)');
  assert.ok(appSrc.includes('id="bridgeCmdLine"') || appSrc.includes("bridgeLastCommandText()"), 'last-checked time lives in Settings → Bridge');
  const pillIdx = htmlSrc.indexOf('id="syncPill"');
  const btnIdx = htmlSrc.indexOf('id="bridgeCheckBtn"');
  assert.ok(pillIdx > 0 && btnIdx > pillIdx, 'button is right after the sync pill');
  assert.ok(appSrc.includes('function updateBridgeHeader()'), 'updateBridgeHeader exists');
  assert.ok(appSrc.includes("$('#bridgeCheckBtn').addEventListener('click', () => actions.checkBridge())"), 'header button calls the same checkBridge action');
  assert.ok(appSrc.includes('updateBridgeHeader();\n  renderBridgeBanner();'), 'render() refreshes the header, then the expired-token banner (v2.5.8 item 43)');
  assert.ok(appSrc.includes('renderBridgeBanner();'), 'banner renders on every view');
  assert.ok(appSrc.includes('updateFab();\n  refreshProofBadges().then('), 'render() refreshes the FAB, then the badges (v2.5.4: scroll is re-applied after the badges resolve)');
  assert.ok(appSrc.includes('bridgeLastCommand') && appSrc.includes('bridgeLastStateAt'), 'last-checked time comes from bridgeLastCommand / bridgeLastStateAt');
  assert.ok(I18n.STRINGS.en['bridge.checkHeader'] && I18n.STRINGS.bn['bridge.checkHeader'], 'checkHeader key EN+BN');
  assert.ok(I18n.STRINGS.en['bridge.lastCheckedShort'] && I18n.STRINGS.bn['bridge.lastCheckedShort'], 'lastCheckedShort key EN+BN');
  assert.ok(cssSrc.includes('.cmd-check-btn'), 'header button styled');
  assert.ok(cssSrc.includes('.cmd-check-label{display:none}'), 'phone shows icon only');
  // Settings copy is kept — the header is an addition, not a replacement.
  assert.ok(appSrc.includes('<button class="btn sm" data-act="checkBridge">'), 'Settings check-commands button still exists');
});

/* ---------- 3. Low-balance threshold is a setting (default 5) ---------- */
check('low-balance threshold default is 5 and no code resets it', () => {
  assert.strictEqual(Core.defaultDb().settings.lowBalanceUsd, 5, 'code default is 5');
  assert.strictEqual(Core.ensure({ settings: { lowBalanceUsd: 5 } }).settings.lowBalanceUsd, 5, 'ensure() keeps an existing 5');
  assert.strictEqual(Core.ensure({}).settings.lowBalanceUsd, 5, 'ensure() gives a fresh db 5');
  assert.ok(!/lowBalanceUsd\s*=\s*3/.test(appSrc), 'no code sets the threshold to 3');
});

/* ---------- 5 (items list: delete buttons) — v2.5.7 item 25 (view-first):
   Edit/Delete no longer sit on any list row/card/table; Delete lives
   in the detail view (tx/fund) and the edit-form footer (customer),
   with the confirm popup kept. The v2.5.0 "icon-only delete on every
   row" contract is superseded by the Master Prompt (9 Dec 2026). ---------- */
check('delete buttons are view-first: none on list rows/cards; Delete in the detail view + form footer, confirm popup kept', () => {
  assert.ok(!appSrc.includes("🗑 ${esc(t('common.delete'))}"), 'no big full-width "🗑 Delete" button remains');
  // No Delete (and no Edit) on any list: tx table/cards, customer table/cards, fund table/cards.
  const txTable = appSrc.slice(appSrc.indexOf('function txTable()'), appSrc.indexOf('function txCards()'));
  const txCards = appSrc.slice(appSrc.indexOf('function txCards()'), appSrc.indexOf('function viewTx('));
  const custTable = appSrc.slice(appSrc.indexOf('function custRows()'), appSrc.indexOf('function custCards()'));
  for (const [name, region] of [['tx table', txTable], ['tx cards', txCards], ['customer table', custTable]]) {
    assert.ok(!region.includes('data-act="delTx"') && !region.includes('data-act="delCust"') && !region.includes('data-act="delFund"'), 'no Delete on the ' + name);
    assert.ok(!region.includes('data-act="editTx"') && !region.includes('data-act="editCust"') && !region.includes('data-act="editFund"'), 'no Edit on the ' + name);
  }
  assert.ok(!appSrc.includes('<button class="btn sm danger" data-act="delCust"'), 'PC customer table delete is gone (view-first)');
  assert.ok(!appSrc.includes('<button class="btn sm danger" data-act="delTx"'), 'PC tx table delete is gone (view-first)');
  assert.ok(!appSrc.includes('<button class="btn sm danger" data-act="delFund"'), 'PC fund table delete is gone (view-first)');
  // Delete still exists — in the detail views (tx + fund) with its name in title.
  assert.ok(appSrc.includes('data-act="delTx"'), 'tx detail view still has Delete');
  assert.ok(appSrc.includes('data-act="delFund"'), 'fund detail view still has Delete');
  assert.ok(appSrc.includes('title="${esc(t(\'common.delete\'))}"'), 'delete button carries its name in title');
  for (const act of ['delCustForm', 'delTxForm']) {
    assert.ok(appSrc.includes('icon-only" data-act="' + act + '"'), 'form-footer delete is small icon-only: ' + act);
  }
  // v2.7.4: the fund form serves Debit + Credit, so its footer delete picks
  // the action dynamically — still one small icon-only button.
  const fundFormSrc = appSrc.slice(appSrc.indexOf('function fundTxnForm(r, opts)'), appSrc.indexOf('function repRange()'));
  assert.ok(fundFormSrc.includes('icon-only'), 'fund form footer delete is small icon-only');
  assert.ok(fundFormSrc.includes("'delCreditForm'") && fundFormSrc.includes("'delFundForm'"), 'fund form footer deletes a Credit entry or a fund load, by kind');
  // Confirm is kept on every delete path: fund via confirmBox,
  // campaign/customer via owner-delete modal (confirm tick + reason, v2.8.11).
  const fundIdx = appSrc.indexOf('delFund: async');
  assert.ok(fundIdx > 0 && appSrc.slice(fundIdx, fundIdx + 1000).includes('confirmBox'), 'confirm popup kept for delFund');
  assert.ok(appSrc.slice(fundIdx, fundIdx + 1000).includes("t('fund.delConfirm')"), 'confirm uses fund.delConfirm');
  assert.ok(appSrc.includes('delCust: d => ownerDeleteCustomer(d.id)'), 'delCust owner-delete path');
  assert.ok(appSrc.includes('delTx: d => ownerDeleteTx(d.id)'), 'delTx owner-delete path');
  assert.ok(appSrc.includes('deleteConfirm') && appSrc.includes('deleteReason'), 'owner delete confirm tick + reason');
  assert.ok(cssSrc.includes('.btn.icon-only'), 'icon-only button style exists');
  assert.ok(cssSrc.includes('.pc-actions .btn.icon-only'), 'phone-card icon-only delete does not stretch');
});

/* ---------- 6. Invoice generator ---------- */
check('invoice: buildInvoice + view + Settings (text/logo) + profile Print opens it', () => {
  assert.ok(typeof Receipt.buildInvoice === 'function', 'Receipt.buildInvoice exists');
  assert.ok(appSrc.includes('function showInvoice(custId)'), 'showInvoice exists');
  assert.ok(appSrc.includes('invoice: d => showInvoice(d.id)'), 'invoice action exists');
  assert.ok(appSrc.includes('data-act="invoice"'), 'profile Print button opens the invoice');
  assert.ok(!appSrc.includes('data-act="print"'), 'v2.8.6 Print Invoice removed (Download PDF kept)');
  assert.ok(appSrc.includes('id="sInvText"'), 'Settings has the invoice text field');
  assert.ok(appSrc.includes('id="invLogoInput"'), 'Settings has the invoice logo file input');
  assert.ok(appSrc.includes('saveInvoiceSettings'), 'invoice settings save action exists');
  assert.ok(appSrc.includes("data-act=\"invLogoUpload\"") && appSrc.includes("data-act=\"invLogoDefault\"") && appSrc.includes("data-act=\"invLogoRemove\""), 'logo upload / default logo / no logo buttons exist');
  assert.ok(appSrc.includes('function invoiceLogoSrc('), 'invoice logo source helper exists (v2.5.8: optional value param for receipt drafts)');
  assert.ok(appSrc.includes('data-act="invoicePdf"'), 'invoice Download PDF button exists');
  assert.ok(cssSrc.includes('.invoice'), 'invoice styles exist');
  assert.ok(cssSrc.includes('@media print'), 'print rules exist');
  for (const k of ['inv.title', 'inv.number', 'inv.billTo', 'inv.from', 'inv.items', 'inv.totalPaid', 'inv.totalDollars', 'inv.totalUsed', 'inv.remaining', 'inv.due', 'inv.noTx', 'inv.print', 'set.invTitle', 'set.invDesc', 'set.invTextLabel', 'set.invLogoLabel', 'set.invLogoDefault', 'set.invLogoUpload', 'set.invLogoRemove', 'set.invLogoCurrent', 'set.invSaved', 'set.invLogoInvalid']) {
    assert.ok(I18n.STRINGS.en[k] && I18n.STRINGS.bn[k], 'invoice key EN+BN: ' + k);
  }
  const db = Core.defaultDb();
  assert.strictEqual(typeof db.settings.invoiceText, 'string', 'default db has invoiceText');
  assert.ok(db.settings.invoiceText.length > 0, 'default invoice text is non-empty');
  assert.strictEqual(db.settings.invoiceLogo, '', 'default invoice logo is empty (app logo)');
  const old = Core.ensure({ settings: { lowBalanceUsd: 5 } });
  assert.ok(typeof old.settings.invoiceText === 'string' && old.settings.invoiceText.length > 0, 'ensure() adds invoiceText to an old db');
  assert.strictEqual(old.settings.invoiceLogo, '', 'ensure() adds invoiceLogo to an old db');
  assert.strictEqual(old.settings.lowBalanceUsd, 5, 'ensure() does not touch the threshold');
});

/* ---------- 7. Bridge full plan ---------- */
check('bridge: 23 kinds (Phase 2 + v2.8.1 migration_preview/migration_apply), confirm-required deletes, tombstones reach sync', () => {
  const kinds = ['add_daily_spend', 'add_customer', 'update_setting', 'get_state',
    'update_customer', 'add_transaction', 'update_transaction', 'delete_transaction',
    'delete_customer', 'add_fund', 'update_fund', 'delete_fund', 'set_total_spend', 'get_data',
    'add_fund_credit', 'update_fund_credit', 'delete_fund_credit', 'add_topup', 'bind_meta_campaign', 'resolve_unmatched', 'migration_preview', 'migration_apply', 'merge_mistaken_topup'];
  /* v2.5.5 — settle_transaction / unsettle_transaction removed: Complete IS
     the settlement (live derived profit), so no settle command exists. */
  assert.deepStrictEqual([...Bridge.COMMAND_KINDS].sort(), [...kinds].sort(), 'all 23 command kinds are registered');
  assert.ok(Bridge.parseCommandFile(JSON.stringify({ id: 'x-1', kind: 'get_data' })).ok, 'get_data parses with no args');
  assert.ok(Bridge.parseCommandFile(JSON.stringify({ id: 'x-1', kind: 'get_data', args: {} })).ok, 'get_data parses with empty args');
  assert.ok(Bridge.parseCommandFile(JSON.stringify({ id: 'x-1', kind: 'update_customer', args: { customer: 'CUST-001', phone: '01' } })).ok, 'update_customer parses');
  assert.ok(appSrc.includes('for (const tb of (out.tombstones || [])) Sync.markDeleted(db, tb.type, tb.id);'), 'bridge deletes become sync tombstones');
  // update_setting new keys validate.
  assert.ok(Bridge.SETTING_VALIDATORS.invoiceText && Bridge.SETTING_VALIDATORS.invoiceLogo && Bridge.SETTING_VALIDATORS.syncIntervalHours, 'new setting validators exist');
  assert.strictEqual(Bridge.validateSettingsUpdate({ syncIntervalHours: 2 }).syncIntervalHours, 2);
  assert.strictEqual(Bridge.validateSettingsUpdate({ invoiceText: 'hi' }).invoiceText, 'hi');
  assert.strictEqual(Bridge.validateSettingsUpdate({ invoiceLogo: 'none' }).invoiceLogo, 'none');
  // The bridge description no longer claims fund/deletes never run.
  assert.ok(!/fund, dollar rate and deletes never run from a command/.test(I18n.STRINGS.en['bridge.desc']), 'bridge.desc no longer makes the false claim');
  assert.ok(!/Fund, dollar rate and deletes never run from a command/.test(I18n.STRINGS.en['bridge.commandsHint']), 'bridge.commandsHint no longer makes the false claim');
  assert.ok(I18n.STRINGS.en['bridge.commandsHint'].includes('confirm:true'), 'commands hint states the delete rule');
});

console.log(`review-fixes-250 tests passed (${passed} checks)`);
