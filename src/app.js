'use strict';
/* Campaign Management Software by Digi Bhai — ইউজার ইন্টারফেস (v2.1.0)
   v1-এর সব ফিচার আছে; নতুন: ভাষা (EN/বাংলা), লোকাল-ফার্স্ট সিঙ্ক,
   আধুনিক রেসপন্সিভ UI। সব হিসাব src/core.js-এ (অপরিবর্তিত)।
   সব স্ট্রিং I18n.t() দিয়ে আসে; সব সংরক্ষণ Store + Sync দিয়ে যায়।
   v2.1.0: Firebase Email/Password Auth + Firestore সিঙ্ক — একটাই অ্যাকাউন্ট
   PC ও ফোনে লগইন করলেই দুই দিকে সিঙ্ক হয়; Firebase-ই একমাত্র সিঙ্ক পদ্ধতি
   (v2.1.2-এ GitHub সিঙ্ক পুরোপুরি তুলে দেওয়া হয়েছে);
   Settings-এ সংরক্ষণ diagnostics + Test save। */
const C = window.Core;
const Model = window.CampaignModel || null; /* Phase 2 identity/lots/matching */
const I18n = window.I18n;
const Store = window.Store;
const Sync = window.Sync;
const FirebaseSync = window.FirebaseSync;
const DriveUpdater = window.DriveUpdater || null;
const SpendImport = window.SpendImport; /* v2.3.0 Phase 3 (H2) — দৈনিক খরচের CSV ইমপোর্ট */
const BridgeCmd = window.BridgeCommands || null; /* v2.4.0 — দ্বিমুখী Drive bridge কমান্ড (যাচাই + allow-list + চালানো) — v2.4.4-এ MCP তুলে দেওয়া হয়েছে, bridge-commands.js এখন শুধু bridge-এর জন্য */
const Receipt = window.Receipt; /* v2.3.0 Phase 3 (Q1) — পেমেন্টের রসিদ */
/* v2.2.0 Phase E — Drive ব্যাকআপ + ইন-অ্যাপ আপডেটার:
   driveState/updaterState শুধু এই সেশনের UI অবস্থা (কখনো db-তে নয়)।
   testDriveToken/testDriveFetch/testUpdaterFetch — শুধু headless smoke
   টেস্টের হুক (window.__CMSDB_TEST__ দিয়ে বসানো হয়); প্রোডাকশন
   কোড কখনো এগুলো বসায় না — আসল টোকেন FirebaseSync থেকে আসে। */
let driveState = { checking: false, found: null, lastError: null, lastReauthError: null, scopeMissing: null };
let updaterState = { status: 'idle', latest: null, notes: '', asset: null, downloadedPath: null, error: '', message: '', downloading: false, dlReceived: 0, dlTotal: 0, releasesPageUrl: '', tagName: '', checkedAt: '' };
/* v2.5.1 — PC ডাউনলোডের প্রগ্রেস হুক একবারই বসে (main-এর
   'updater:progress' ইভেন্ট); বারবার বসালে একই প্রগ্রেসে render()
   কয়েকবার চলত। */
let updaterProgressHooked = false;
/* v2.3.0 Phase 3b (D1) — Drive bridge "Mumax-কে দেখাও": শুধু এই
   সেশনের UI অবস্থা (কখনো db-তে নয় — শেষ দেখানোর সময়টুকু শুধু
   db.settings.bridgeLastShownAt-এ থাকে)। */
let bridgeState = { busy: false, busySince: null, lastError: null, lastErrorAt: null, lastCycleAt: null, lastCycleReason: '' };
/* v2.4.4 — busy watchdog: runBridgeCycle-এ busy ৩ মিনিটের বেশি আটকে
   থাকলে পরের চক্র জোর করে ছেড়ে দেয় (BRIDGE_BUSY_WATCHDOG_MS)।
   busySince বসে busy=true হওয়ার প্রতিটি জায়গায় (runBridgeCycle +
   showMumaxNow — দুটোই একই ফ্ল্যাগ ভাগ করে)। */
const BRIDGE_BUSY_WATCHDOG_MS = 3 * 60 * 1000;
/* v2.4.1 (F6) — প্রথম bridge চক্র: ২ ঘণ্টার ইন্টারভালের প্রথম টিকের
   জন্য অপেক্ষা নয় — বুট/লগইনের ~৬০ সেকেন্ড পর (টোকেন থাকলে) একবার
   runBridgeCycle চলে, তারপর থেকে ইন্টারভালের চক্র। এক বুটে একবারই। */
const BRIDGE_FIRST_CYCLE_MS = 60 * 1000;
let firstBridgeCycleTimer = null, firstBridgeCycleDone = false, testFirstBridgeDelayMs = null;
let testReauthImpl = null; // শুধু টেস্ট — ensureDriveToken-এ FirebaseSync.reauthGoogleForDrive-এর বদলে ডাকা হয়
let testSilentReauthImpl = null; // v2.5.8 (item 43) — শুধু টেস্ট: trySilentDriveReauth-এর বদলে ডাকা হয় (mock নীরব re-auth)
let testReauthTimeoutMs = null; // শুধু টেস্ট — ensureDriveToken-এর ৯০s টাইমআউটের বদলে এই মান (ms) ব্যবহার হয়
let testForcePhone = false; // শুধু টেস্ট — true হলে bridge পথ ফোনের মতো চলে (Electron-এ window.api থাকলেও), যাতে headless smoke-এ ফোনের ট্যাপ যাচাই করা যায়
/* bridge পথে প্ল্যাটফর্ম: প্রোডাকশনে isElectron() — PC-তে স্ক্রিনশটসহ,
   ফোনে শুধু state.json। টেস্ট-হুক (testForcePhone) শুধু smoke-এ ফোনের
   পথ চালায়; প্রোডাকশন কোড কখনো এটা বসায় না। */
function isElectronForBridge() { return !testForcePhone && isElectron(); }
let testDriveToken = null, testDriveApiBase = null, testDriveFetch = null;
let testUpdaterFetch = null, testUpdaterApiUrl = null;
const t = (...a) => I18n.t(...a);
const $ = (s, r = document) => r.querySelector(s);
let db = null, meta = {}, view = 'dashboard';
/* v2.7.2 — one-time carry-forward repair: the toast KEY + count are
   stashed here during init (before the first render) and translated +
   shown after render() — translating here would always be Bangla, since
   this runs before applyLanguage(). */
let pendingRepairToast272 = null;
/* v2.2.0 Phase D — MCP: profileOpenId = প্রোফাইল মোডাল খোলা থাকলে সেই
   কাস্টমারের id (get_screen_state-এর selectedCustomer); 
   pendingExternalReload = বাইরে থেকে (MCP) ডাটা বদলেছে কিন্তু মোডাল
   খোলা থাকায় এখনো reload হয়নি। */
let profileOpenId = null, pendingExternalReload = false;
/* v2.7.5 — background (sync/bridge/realtime) render পিছিয়ে দেওয়া:
   মোডাল খোলা থাকলে background render হয় না (ফর্মের লেখা/স্ক্রল
   নষ্ট হবে); মোডাল বন্ধ হলে একবার render হয়। */
let pendingBackgroundRender = false;
function modalOpen() { const ov = document.getElementById('overlay'); return !!(ov && !ov.classList.contains('hidden')); }
let settingsDirty = false;
function backgroundRender() {
  if (modalOpen()) { pendingBackgroundRender = true; return; }
  if (view === 'settings' && settingsDirty) { pendingBackgroundRender = true; return; } /* v2.8.6 (V) unsaved Settings text survives background sync */
  render();
}
/* Margin privacy: profit figure is hidden by default on every load.
   marginVisible is never persisted; it resets whenever the view changes.
   profitVisible is the same pattern for the Dashboard Additional Profit
   section (v2.5.4) — clients sometimes see the screen. */
let marginVisible = false, profitVisible = false, profitExpanded = false, lastView = 'dashboard';
let detailMarginRevealed = false; /* v2.8.12 (i) reveal: in-memory only, resets on close/page change */
/* v2.7.4 — Fund view sub-section: 'loads' (ফান্ড লোড) or 'credit'
   (ক্রেডিট খরচ). Module state like marginVisible — never persisted. */
let fundSubTab = 'loads';
let syncAdapter = null, syncing = false, lastSyncError = null, lastSyncErrorAt = null;
/* v2.8.1 — auto-retry after a failed/partial sync (backoff in
   Sync.nextSyncRetryDelay: 30s/1m/2m/5m cap). Attempt resets only
   on a completed push+pull cycle with an empty outbox. */
let syncRetryTimer = null, syncRetryAttempt = 0, testSyncRetryDelayMs = null;
let syncKind = null, lastSave = null;
let authUser = null;
/* v2.3.0 (Google লগইন ঠিক করা) — ধরে রাখা Google credential:
   Google চাপার পর account-exists এরর এলে Firebase-এর এররের .credential
   এখানে (শুধু মেমরিতে — কখনো ডিস্কে/localStorage-এ নয়) রাখা হয়; ব্যবহারকারী
   ইমেইল+পাসওয়ার্ডে লগইন করলেই tryLinkPendingGoogle() সেটা দিয়ে Google-কে
   একই uid-এর সঙ্গে লিঙ্ক করে দেয়। */
let pendingGoogleCredential = null, pendingGoogleEmail = '';
/* v2.2.0 Phase C — লগইন গেট + ডিভাইস:
   gateShown: true থাকলে মূল ইন্টারফেস লুকানো (body.gated) আর গেট দেখায়।
   hadFirebaseUser: Firebase সেশন ছিল কি না — onAuthChanged-এ null এলে
   শুধু তখনই গেটে ফেরা হয়, যখন আগে Firebase ব্যবহারকারী ছিল; নইলে
   অফলাইনে লোকাল ফ্ল্যাগে খোলা অ্যাপ ভুল করে গেটে ফিরত।
   devicePlatform: Store.load()-এর platform ('electron'/'capacitor'/'web')। */
let gateShown = true, hadFirebaseUser = false, forceSigningOut = false;
let devicePlatform = 'web', deviceListCache = [];
const ui = { cust: { q: '', status: '' }, tx: { q: '', status: '', cust: '', from: '', to: '' }, rep: { preset: 'month', from: '', to: '' }, fund: { q: '' }, sort: {}, showMarginColumn: false };

/* ---------- ছোট সহায়ক ফাংশন ---------- */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const N = (n, d = 2) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: d });
const bdt = n => '৳' + N(n, 2);
const usd = n => (n < 0 ? '-$' : '$') + Math.abs(Number(n || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fdate = d => (d ? d.split('-').reverse().join('/') : '');
const badge = s => `<span class="badge b-${esc(String(s).replace(/\s+/g, ''))}">${esc(t('status.' + s))}</span>`;
const negCls = n => (n < -C.EPS ? 'neg' : '');
const custById = id => db.customers.find(c => c.id === id);
const custName = id => (custById(id) || { name: t('cust.deletedName') }).name;
/* v2.5.7 (items 3+4) — হিসাবের শর্টকাট: সব ভিউ Settings-এর ডিফল্ট
   (মার্জিন ২৩% / ডলার রেট) দিয়ে calcTx ডাকে — পুরনো লেনদেনে নিজের
   marginPct/rate না থাকলে ডিফল্ট পড়ে, নিজের মান থাকলে সেটাই থাকে। */
const K = tx => C.calcTx(tx, db.settings);
const campCode = tx => Model ? Model.displayCampaignNumber(tx) : '';
const custCode = c => Model ? Model.displayCustomerCode(c) : (c && c.code || '');
const campName = tx => (tx && tx.campaignName) || campCode(tx);
/* v2.8.1 — duplicate CAMP text fix: when the campaign has no own
   name, campName() falls back to the CAMP code, and showing
   "CAMP-0015 (CAMP-0015)" / "CAMP-0015 · CAMP-0015" is duplicate
   text. campLabel = name-or-code once; campLabelCode adds the code
   in brackets ONLY when a real name exists. */
const campLabel = tx => campName(tx);
const campLabelCode = tx => { const n = String((tx && tx.campaignName) || '').trim(), c = campCode(tx); return n && n !== c ? n + ' (' + c + ')' : (n || c); };
/* Page names truncated to ~4 words in tables (full name in title/View). */
const truncWords = (str, n) => { const w = String(str || '').trim().split(/\s+/).filter(Boolean); return w.length > (n || 4) ? w.slice(0, n || 4).join(' ') + '…' : String(str || ''); };
/* Sortable table headers (v2.8.1): ui.sort[scope] = {key, dir};
   click = asc, click again = desc, arrow shows the active column.
   No sort chosen = each page's existing default order, untouched. */
function sortTh(scope, key, label, cls) {
  const cur = (ui.sort && ui.sort[scope]) || {};
  const active = cur.key === key;
  const arrow = active ? (cur.dir === 'desc' ? '▼' : '▲') : '';
  return `<th class="sortable ${cls || ''}" aria-sort="${active ? (cur.dir === 'desc' ? 'descending' : 'ascending') : 'none'}"><button type="button" class="sort-btn" data-act="sortCol" data-scope="${scope}" data-key="${key}" title="${esc(t('ui.sortBy').replace('{col}', label))}">${esc(label)}${arrow ? ` <span class="sort-arrow">${arrow}</span>` : ''}</button></th>`;
}
function applySort(scope, rows, valOf) {
  const cur = (ui.sort && ui.sort[scope]) || {};
  if (!cur.key) return rows;
  const dir = cur.dir === 'desc' ? -1 : 1;
  return rows.slice().sort((a, b) => {
    const va = valOf(a, cur.key), vb = valOf(b, cur.key);
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
    return String(va == null ? '' : va).localeCompare(String(vb == null ? '' : vb)) * dir;
  });
}
const actor = () => ({ type: 'user', deviceId: ownDeviceId(), deviceName: deviceDisplayName() });
function modelChanged(result) { return (result && result.changed) || []; }
async function tryReservePendingNumbers() {
  if (!Model || !syncAdapter || !syncAdapter.reserveNumber || !Sync.isOnline()) return;
  const pending = [];
  for (const c of db.customers || []) if (Model.isPendingCustomer(c) && c.numberReservationRequestId) pending.push({ kind: 'customer', id: c.id, requestId: c.numberReservationRequestId });
  for (const tx of db.tx || []) if (Model.isPendingCampaign(tx) && tx.numberReservationRequestId) pending.push({ kind: 'campaign', id: tx.id, requestId: tx.numberReservationRequestId });
  if (!pending.length) return;
  let changed = [];
  for (const item of pending) {
    try {
      const r = await syncAdapter.reserveNumber({ requestId: item.requestId, kind: item.kind, internalId: item.id, deviceId: ownDeviceId() });
      const assigned = r && (r.assignedNumber || r.number);
      if (assigned) {
        const applied = Model.assignReservedNumber(db, item.kind, item.id, assigned, { actor: actor() });
        if (applied.ok) changed = Model.mergeChanged(changed, applied.changed);
      }
    } catch (e) { audit('identity.reserveFail', item.kind + ' ' + item.id + ': ' + (e.message || e)); }
  }
  if (changed.length) await commit(null, changed);
}

async function seedMigrationFirestore(preview, sourceCommandId) {
  if (!syncAdapter || !syncAdapter.seedMigrationNumbering || !Sync.isOnline()) {
    const e = new Error('migration-firestore-unavailable: sign in and stay online before migration apply');
    e.code = 'migration-firestore-unavailable';
    throw e;
  }
  return syncAdapter.seedMigrationNumbering({
    migrationId: preview.migrationId,
    reservations: preview.reservations,
    retirements: preview.retirements,
    nextCustomerNumber: preview.nextCustomerNumber,
    nextCampaignNumber: preview.nextCampaignNumber,
    deviceId: ownDeviceId(), actor: actor(), sourceCommandId: sourceCommandId || ''
  });
}
function migrationPreviewFor(stage) {
  if (!Model || !Model.migrationPreview) return { ok: false, error: 'campaign-model-unavailable' };
  return Model.migrationPreview(db, {
    stage, migrationId: 'v280-final-migration',
    reason: 'Approved final migration', actor: actor(), approvedBy: 'user'
  });
}
async function runMigrationStage(stage) {
  const preview = migrationPreviewFor(stage);
  if (!preview.ok) throw new Error(preview.error || 'migration-preview-failed');
  await seedMigrationFirestore(preview, '');
  const r = Model.applyMigration(db, {
    stage, approved: true, migrationId: 'v280-final-migration',
    reason: 'Approved final migration', actor: actor(), approvedBy: 'user'
  });
  if (!r.ok) throw new Error(r.error || 'migration-apply-failed');
  for (const tb of (r.tombstones || [])) Sync.markDeleted(db, tb.type, tb.id);
  await commit(t('p2.migrationDone'), r.changed);
  audit('migration.' + stage, JSON.stringify({ merges: r.merges, report: r.report }));
  return r;
}
function migrationDialog(stage, apply) {
  const preview = migrationPreviewFor(stage);
  if (!preview.ok) { toast(t('p2.migrationFailed') + (preview.error || ''), true); return; }
  const rows = (preview.numbering || []).map(x => `<div class="it"><span>${esc(x.campaignCode)} · ${esc(x.customerCode)} · ${esc(x.legacyPage || '')}</span><small class="muted">${esc(x.date || '')} · ${esc(x.status || '')}</small></div>`).join('');
  const merges = (preview.merges || []).map(m => `<div class="it"><span>${esc(m.stage)}: ${esc(m.retiredCode)} → ${esc(m.survivingCode)}${m.duplicate ? ' ✓' : ''}</span><b>${(m.movedCampaignIds || []).length}</b></div>`).join('');
  modal({
    title: t('p2.migrationPreview') + ' — ' + stage, wide: true,
    saveLabel: apply ? (stage === 'shahin' ? t('p2.migrationApplyShahin') : t('p2.migrationApplyFaisal')) : t('common.close'),
    body: `<p class="hint">${esc(t('p2.migrationHint'))}</p>
      <div class="list">
        <div class="it"><span>${esc(t('p2.migrationStatus'))}</span><b>${preview.statusBefore.customers} → ${preview.statusAfter.customers} · CAMP ${preview.statusAfter.assignedCampaigns}/${preview.statusAfter.campaigns}</b></div>
        <div class="it"><span>Fund remaining</span><b>${usd(preview.report.before.fundRemaining)} → ${usd(preview.report.after.fundRemaining)}</b></div>
        <div class="it"><span>Need / Extra</span><b>${usd(preview.report.before.need)} / ${usd(preview.report.before.extra)} → ${usd(preview.report.after.need)} / ${usd(preview.report.after.extra)}</b></div>
        <div class="it"><span>Additional Profit</span><b>${usd(preview.report.before.additionalProfit)} → ${usd(preview.report.after.additionalProfit)}</b></div>
        ${merges}
      </div>
      <details style="margin-top:12px"><summary>CAMP-0001… (${(preview.numbering || []).length})</summary><div class="list">${rows}</div></details>
      ${apply ? `<label class="full check-row" style="margin-top:14px"><input type="checkbox" name="migrationBackupConfirm"><span>${esc(t('p2.migrationBackupConfirm'))}</span></label>` : ''}`,
    onSave: async () => {
      if (!apply) return true;
      const box = document.querySelector('#overlay [name="migrationBackupConfirm"]');
      if (!box || !box.checked) { toast(t('p2.migrationBackupConfirm'), true); return false; }
      try { await runMigrationStage(stage); return true; }
      catch (e) { toast(t('p2.migrationFailed') + (e.message || e), true); return false; }
    }
  });
}
/* v2.5.7 (item 16) — প্রিমিয়াম ইনলাইন SVG আইকন (Feather-ধাঁচ, stroke):
   অ্যাকশন বোতামে আর ইমোজি নয় — Edit/Delete/View/Note/WhatsApp/
   Receipt/Search/Sync/History/Print/Download সব একই স্ট্রোকে, একই
   সাইজে (18px, currentColor)। */
const ICONS = {
  edit: '<path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
  note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  chat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M8 7h8"/><path d="M8 11h8"/><path d="M8 15h5"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  sync: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  history: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  printer: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  clip: '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  chevD: '<polyline points="6 9 12 15 18 9"/>',
  chevR: '<polyline points="9 18 15 12 9 6"/>',
  /* v2.5.8, item 32 — Settings গিয়ার (Feather): হেডারের গিয়ার
     এখন এই আইকনই ব্যবহার করে, যাতে সব আইকন একই সেটের হয়। */
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  /* v2.6.0 (alarm) — ঘণ্টা/অ্যালার্ম (Feather bell): ক্যাম্পেইন
     কার্ডের অ্যালার্ম বাটন। চালু থাকলে .alarm-on (অ্যাম্বার)। */
  alarm: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>'
};
const waIc = () => `<svg class="ic-svg wa-ic" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413"/></svg>`;
const ic = n => `<svg class="ic-svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const isElectron = () => !!(window.api && window.api.load);
/* v2.7.0 — এটা আগে এখানে ছিল না (শুধু sync-firebase.js-এর
   ভেতরে ছিল): downloadPdfDoc ফোনে ReferenceError খেয়ে
   savePdfOnPhone-এ পৌঁছানোর আগেই মরত — ট্যাপে কিছুই হতো না,
   কোনো টোস্টও না। এটাই ছিল আসল বাগ। */
const isCapacitorEnv = () => typeof window !== 'undefined' && !!window.Capacitor;
const Proofs = window.Proofs;
const Audit = window.Audit;
const Alarm = window.Alarm; /* v2.6.0 — অ্যালার্ম সিস্টেম (src/alarm.js) */
const Report = window.Report; /* v2.3.0 Phase 2 — দৈনিক ব্যালেন্স রিপোর্ট + সকালের সারাংশ (pure লজিক, src/report.js) */

/* ---------- পেমেন্ট প্রুফ 📎 (LOCAL-ONLY v1, v2.2.0 Phase B) ----------
   প্রুফ কখনো db-তে ঢোকে না, কখনো সিঙ্ক/ব্যাকআপে যায় না।
   Electron: main.js-এর proofs/ ফোল্ডার; ওয়েব/Capacitor: আলাদা
   localStorage key `cmsdb_proofs` (src/proofs.js)। */
function fileToDataUrl(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('read failed')); r.readAsDataURL(file); });
}
async function proofAdd(txId, file) {
  if (!file || !String(file.type || '').startsWith('image/')) throw new Error('not image');
  const small = await Proofs.downscaleDataUrl(await fileToDataUrl(file));
  if (isElectron()) {
    const r = await window.api.proofs.save(txId, small);
    if (!r.ok) throw new Error(r.error || 'save failed');
    return { id: r.id };
  }
  return new Proofs.WebProofStore().add(txId, small);
}
async function proofList(txId) {
  if (isElectron()) { try { return await window.api.proofs.list(txId); } catch (e) { return []; } }
  return new Proofs.WebProofStore().list(txId);
}
async function proofCount(txId) { return (await proofList(txId)).length; }
async function proofDataUrls(txId) {
  if (isElectron()) {
    const out = [];
    for (const p of await proofList(txId)) { const r = await window.api.proofs.get(txId, p.id); if (r.ok) out.push({ id: p.id, dataUrl: r.dataUrl }); }
    return out;
  }
  return proofList(txId);
}
async function proofDelete(txId, proofId) {
  if (isElectron()) { const r = await window.api.proofs.del(txId, proofId); return !!r.ok; }
  return new Proofs.WebProofStore().remove(txId, proofId);
}
/* ---------- কাস্টমারের ছবি (v2.4.6, LOCAL-ONLY — প্রুফের মতোই) ----------
   ছবি db-তে ঢোকে না, কখনো সিঙ্ক/ব্যাকআপে যায় না — প্রুফ স্টোরেই
   'cust-<id>' চাবিতে থাকে (PC-তে proofs/ ফোল্ডার, ফোনে/ওয়েবে
   localStorage)। একটাই ছবি থাকে: নতুন ছবি বসালে পুরনোটা মুছে যায়। */
function custPhotoKey(custId) { return 'cust-' + custId; }
async function custPhotoSet(custId, file) {
  const key = custPhotoKey(custId);
  for (const p of await proofList(key)) { await proofDelete(key, p.id).catch(() => {}); }
  await proofAdd(key, file);
}
async function custPhotoRemove(custId) {
  const key = custPhotoKey(custId);
  for (const p of await proofList(key)) { await proofDelete(key, p.id).catch(() => {}); }
}
async function custPhotoDeleteBestEffort(custId) { try { await custPhotoRemove(custId); } catch (e) { /* উপেক্ষা */ } }

/* render()-এর পর 📎 ব্যাজগুলোতে আসল সংখ্যা বসানো হয় (async — render
নিজে sync থাকে)। সংখ্যা ০ হলে ব্যাজ লুকিয়ে যায়।
v2.5.4 — ফেরত promise সব ব্যাজের কাজ শেষ হলে resolve হয়, যাতে
render() ব্যাজ-বদলের পর স্ক্রল আবার বসাতে পারে; একটা ব্যাজের ব্যর্থতা
অন্যগুলোকে আটকায় না। */
async function refreshProofBadges() {
  const jobs = [];
  document.querySelectorAll('[data-proof-for]').forEach(el => {
    jobs.push((async () => {
      const n = await proofCount(el.dataset.proofFor);
      el.textContent = n > 0 ? '📎' + n : '📎';
      el.style.display = n > 0 ? '' : 'none';
    })().catch(() => {}));
  });
  document.querySelectorAll('[data-proof-for-cust]').forEach(el => {
    jobs.push((async () => {
      const ids = db.tx.filter(x => x.customerId === el.dataset.proofForCust).map(x => x.id);
      let n = 0;
      if (isElectron()) { for (const id of ids) n += await proofCount(id); }
      else n = new Proofs.WebProofStore().countForTxIds(ids);
      el.textContent = n > 0 ? '📎' + n : '';
      const btn = el.closest('button');
      if (btn && btn.closest('.cust-act')) { btn.style.display = ''; btn.style.visibility = n > 0 ? 'visible' : 'hidden'; }
      else if (btn) btn.style.display = n > 0 ? '' : 'none';
    })().catch(() => {}));
  });
  await Promise.all(jobs);
}
function relTime(iso) {
  if (!iso) return t('sync.never');
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60 * 1000) return t('sync.agoJustNow');
  if (ms < 60 * 60 * 1000) return Math.floor(ms / 60000) + ' ' + t('sync.agoMin');
  if (ms < 24 * 60 * 60 * 1000) return Math.floor(ms / 3600000) + ' ' + t('sync.agoHour');
  return Math.floor(ms / 86400000) + ' ' + t('sync.agoDay');
}

function toast(msg, err, ms) {
  const el = $('#toast'); el.textContent = msg; el.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hidden'), ms != null ? ms : (err ? 5000 : 2600));
}

/* v2.3.2 (G-03): একবচন/বহুবচন — EN-এ 1 = singular ("1 transaction",
   "1 customer", "1 customer owes"); 0 = plural ("0 customers owe")।
   BN-এ একবচন/বহুবচন একই রূপ, বদল নেই। */
function txCountText(n) {
  if (I18n.getLanguage() === 'bn') return n + ' ' + t('dash.totalCollectedSub');
  return n === 1 ? '1 transaction' : n + ' transactions';
}
function custCountText(n) {
  if (I18n.getLanguage() === 'bn') return n + ' ' + t('cust.countSuffix');
  return n === 1 ? '1 customer' : n + ' customers';
}
function dueCountText(n) {
  if (I18n.getLanguage() === 'bn') return n + ' ' + t('dash.totalDueSub');
  return n === 1 ? '1 customer owes' : n + ' customers owe';
}

/* ---------- সংরক্ষণ + সিঙ্ক ---------- */
function diagLineText() {
  if (!lastSave) return t('diag.never');
  const when = new Date(lastSave.at).toLocaleString();
  return t('diag.lastSave') + ': ' + when + ' — ' + (lastSave.ok ? t('diag.ok') : t('diag.failed') + (lastSave.error ? ': ' + lastSave.error : ''));
}
function updateDiagLine() {
  const line = $('#diagLine');
  if (line) line.textContent = diagLineText();
}
let lastSettingsFingerprint = null;
function settingsFingerprint(s) {
  const c = { ...(s || {}) };
  delete c._updatedAt; delete c.bridgeLastCommand; delete c.bridgeExecutedIds;
  return JSON.stringify(c);
}
async function commit(msg, changed) {
  const saveEl = $('#saveState');
  try {
    if (changed) for (const ch of changed) Sync.markChanged(db, ch.type, ch.id, ch.deletedFields);
    /* v2.8.6 (research C4): bump the settings timestamp ONLY when
       settings content changed — a tx-only commit must not make stale
       settings look newer than the other device's real change. */
    if (db.settings) {
      const fp = settingsFingerprint(db.settings);
      if (fp !== lastSettingsFingerprint) { db.settings._updatedAt = new Date().toISOString(); lastSettingsFingerprint = fp; }
    }
    if (saveEl) saveEl.textContent = t('app.saving');
    await Store.save(db);
    lastSave = { ok: true, at: new Date().toISOString(), error: '' };
    if (saveEl) saveEl.textContent = t('app.saved');
    if (msg) toast(msg);
    scheduleSync();
    scheduleBridgeStateRefresh(); /* v2.5.8 (item 44) — লোকাল এডিটের
      পর state.json-ও তাজা হয়, যাতে Mumax ডাটা দেখতে পায় — শুধু
      bridge/sync চক্রের অপেক্ষায় নয়। */
  } catch (e) {
    lastSave = { ok: false, at: new Date().toISOString(), error: e.message };
    toast(t('msg.saveFailed') + e.message, true);
  }
  updateDiagLine();
  render();
}
/* ---------- অডিট লগ (v2.3.0 Phase 1 — Q3) ----------
   সব পরিবর্তনের একটাই কেন্দ্রীয় লেখা: audit(action, summary)।
   Electron: main-এর audit.log ফাইল (MCP এন্ট্রিও একই ফাইলে);
   ওয়েব/ফোন: আলাদা localStorage key — কখনো db-তে নয়, কখনো সিঙ্কে নয়।
   লগ লেখা ব্যর্থ হলেও মূল কাজ কখনো থামবে না (fire-and-forget)।
   CSV ইমপোর্ট (পরের ফেজ) এই একই হুক ডাকবে। */
/* v2.5.9 (item 45) — লগে লেখার পর খোলা তালিকাটা নিজে আপডেট হয়:
   আগে নতুন এন্ট্রি লেখা হলেও #auditList পুরনোটাই দেখাত (শুধু Settings
   আবার খুললে বা Refresh চাপলে বদলাত) — ব্যবহারকারীর চোখে "লগ কাজ করে না"। */
let auditRefreshTimer = null;
function scheduleAuditRefresh() {
  clearTimeout(auditRefreshTimer);
  auditRefreshTimer = setTimeout(() => { try { refreshAuditSection(); } catch (e) { /* উপেক্ষা */ } }, 300);
}
function audit(action, summary) {
  try {
    const p = Audit ? Audit.record(action, summary, ownDeviceId() || devicePlatform) : null;
    if (p && p.then) p.then(() => scheduleAuditRefresh()).catch(() => {});
  } catch (e) { /* লগ ব্যর্থ হলে অ্যাপ থামবে না */ }
}
/* একটি অডিট এন্ট্রির HTML — MCP এন্ট্রি ({tool, args, result}) ও সাধারণ
   এন্ট্রি ({action, summary, device}) দুটোই একই তালিকায় দেখায়। */
/* v2.8.1 — plain-language audit action label (EN/BN via audit.act.*);
   unknown actions fall back to a readable form, never raw code. */
function auditActLabel(action) {
  const key = 'audit.act.' + (action || '');
  const v = t(key);
  return v !== key ? v : String(action || '').replace(/[._-]+/g, ' ');
}
function auditEntryHtml(en) {
  const when = esc(new Date(en.ts).toLocaleString());
  if (en.tool) {
    return `<div class="it"><span>${when} · <b>MCP ${esc(en.tool)}</b><br><small class="muted">${esc(en.args ? JSON.stringify(en.args) : '')}${en.result ? ' → ' + esc(JSON.stringify(en.result)) : ''}</small></span></div>`;
  }
  const act = auditActLabel(en.action);
  return `<div class="it"><span>${when} · <b>${esc(act)}</b><br><small class="muted">${esc(en.summary || '')}${en.device ? ' · ' + esc(en.device) : ''}</small></span></div>`;
}
async function refreshAuditSection() {
  const list = $('#auditList'); if (!list) return;
  /* v2.5.9 (item 45) — Audit না থাকলে নীরবে ফিরে যাওয়া যাবে না: আগে
     "loading..." আটকে থেকে পুরো সেকশন ফাঁকা দেখাত। এখন দৃশ্যমান ত্রুটি। */
  if (!Audit) {
    list.innerHTML = '<div class="audit-empty"><b>' + esc(t('audit.unavailable')) + '</b></div>';
    const c = $('#auditCountLine'); if (c) c.textContent = '';
    return;
  }
  try {
    const localEntries = await Audit.list(50);
    const syncedEntries = (db.auditEvents || []).slice().sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,50).map(e=>({ts:e.at,action:e.action,summary:(e.reason || ''),device:(e.actor&&e.actor.deviceName)||'synced'}));
    const entries = [...syncedEntries, ...localEntries].sort((a,b)=>String(b.ts).localeCompare(String(a.ts))).slice(0,80);
    const countEl = $('#auditCountLine');
    if (countEl) countEl.textContent = entries.length ? '· ' + entries.length + ' ' + t('audit.entries') : '';
    /* v2.7.5 — তালিকার স্ক্রল ধরে রাখা: প্রতিটি অডিট এন্ট্রিতে
       innerHTML বদলালে স্ক্রল ওপরে লাফ দিত। */
    const keepTop = list.scrollTop;
    list.innerHTML = entries.length ? entries.map(auditEntryHtml).join('') : '<div class="audit-empty"><b>' + esc(t('audit.emptyTitle')) + '</b><br><span class="muted">' + esc(t('audit.empty')) + '</span></div>';
    list.scrollTop = keepTop;
  } catch (e) { list.innerHTML = '<span class="muted">' + esc(e.message) + '</span>'; }
}
let syncTimer = null;
function scheduleSync() {
  if (!syncAdapter) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { trySync().catch(() => {}); }, 1500);
}
/* v2.8.1 — sync error state + auto-retry. The real reason is kept
   with its time (pill honesty: Sync.getStatus shows the error only
   while pending > 0 or no completed cycle postdates it) and mirrored
   into db.syncMeta.lastSyncError by syncNow, so Settings/state.json
   show the same reason after a restart. */
function setSyncError(message) {
  lastSyncError = message ? String(message) : null;
  lastSyncErrorAt = lastSyncError ? new Date().toISOString() : null;
}
function clearSyncError() {
  lastSyncError = null; lastSyncErrorAt = null;
  syncRetryAttempt = 0;
  if (syncRetryTimer) { clearTimeout(syncRetryTimer); syncRetryTimer = null; }
}
function scheduleSyncRetry() {
  if (!syncAdapter || syncRetryTimer) return;
  const delay = testSyncRetryDelayMs != null
    ? testSyncRetryDelayMs
    : (Sync.nextSyncRetryDelay ? Sync.nextSyncRetryDelay(syncRetryAttempt) : 30000);
  syncRetryAttempt++;
  syncRetryTimer = setTimeout(() => {
    syncRetryTimer = null;
    if (!Sync.isOnline()) { scheduleSyncRetry(); return; }
    doSync(false, { quiet: true }).catch(() => {});
  }, delay);
}
/* ---------- v2.5.8 (item 44) — লোকাল এডিট → state.json ----------
   commit()/সফল Firestore সিঙ্কের পর ডিবাউন্সড state.json রিফ্রেশ,
   যাতে Mumax লোকাল এডিট দেখতে পায় — ২ ঘণ্টার bridge চক্রের
   অপেক্ষায় নয়। শুধু auto-refresh ON থাকলে + অনলাইনে; টোকেন না
   থাকলে/মেয়াদ শেষ হলে নীরবে বাদ (ব্যানারই জানাবে) — কখনো এরর
   টোস্ট নয়, কখনো এডিট আটকায় না। */
let bridgeStateTimer = null, testBridgeStateDelayMs = null;
function scheduleBridgeStateRefresh() {
  if (!bridgeAutoRefreshEnabled()) return;
  clearTimeout(bridgeStateTimer);
  bridgeStateTimer = setTimeout(() => {
    if (!Sync.isOnline()) return;
    refreshBridgeStateFile({ silent: true }).catch(() => {});
  }, testBridgeStateDelayMs != null ? testBridgeStateDelayMs : 5000);
}
/* ---------- v2.5.8 (item 44) — Command Check = ফুল সিঙ্ক ----------
   এক চাপে তিন ধাপ: (1) Firestore push+pull (PC ↔ ফোন),
   (2) Drive bridge চক্র (Mumax-এর কমান্ড), (3) state.json
   রিফ্রেশ (Mumax-কে ডাটা)। চক্র নিজে রিফ্রেশ করে থাকলে ৩ নম্বর
   আবার চালানো হয় না। কোনো ধাপই নীরবে ব্যর্থ হয় না — ফল
   fullSyncReportText()-এ তিন লাইনে জানানো হয়। */
async function runFullSync(opts) {
  const allowReauth = !(opts && opts.allowReauth === false);
  const out = { firestore: null, bridge: null, state: null };
  out.firestore = await doSync(true, { quiet: true });
  out.bridge = await runBridgeCycle({ manual: allowReauth });
  const refreshedByCycle = !!(out.bridge && out.bridge.ok && out.bridge.refreshed);
  out.state = refreshedByCycle ? true : await refreshBridgeStateFile({ silent: true });
  return out;
}
function fullSyncReportText(out) {
  const lines = [];
  const fs = out.firestore || {};
  if (fs.ok) {
    lines.push(t('fullSync.fsOk')
      + (fs.pushed ? ' (' + fs.pushed + ' ' + t('fullSync.pushed') + ')' : '')
      + (fs.pulled ? ' · ' + t('fullSync.pulled') : ''));
  } else if (fs.reason === 'offline') lines.push(t('fullSync.fsOffline'));
  else if (fs.reason === 'cloud-off') lines.push(t('fullSync.fsNoCloud'));
  else lines.push(t('fullSync.fsFail'));
  const b = out.bridge || {};
  if (b.ok) {
    lines.push(!b.received
      ? (driveState.scopeMissing && driveState.scopeMissing.length
        ? t('bridge.checkedNone') + ' ' + t('bridge.scopeMissingShort')
        : t('bridge.checkedNone'))
      : t('bridge.checkedDone').replace('{done}', String(b.executed)).replace('{dup}', String(b.duplicates)).replace('{rej}', String(b.rejected)));
  } else if (b.reason === 'not-linked') lines.push(t('bridge.notLinkedPlain'));
  else lines.push(t('bridge.skipped').replace('{reason}', bridgePlainErrorText(b.error || b.reason || 'error')));
  lines.push(out.state === true ? t('fullSync.stateOk') : t('fullSync.stateFail'));
  return lines.join('\n');
}
/* v2.5.8 (item 44) — Firestore সিঙ্কের বিস্তারিত রূপ: সাফল্য/
   ব্যর্থতার কারণ + কতটা পাঠানো/আসা — যাতে Command Check-এর ফুল
   সিঙ্ক এক লাইনে পরিষ্কার জানাতে পারে। trySync() আগের মতোই
   শুধু true/false ফেরায় (repairSync/scheduleSync অপরিবর্তিত)। */
async function doSync(manual, opts) {
  const quiet = !!(opts && opts.quiet);
  if (!syncAdapter || syncing) {
    if (manual && !syncAdapter && !quiet) toast(syncKind === 'firebase' ? t('auth.loginNeeded') : t('sync.noCloud'), true);
    return { ok: false, reason: !syncAdapter ? 'cloud-off' : 'busy', pushed: 0, pulled: false };
  }
  if (!Sync.isOnline()) { updateSyncPill(); return { ok: false, reason: 'offline', pushed: 0, pulled: false }; }
  syncing = true; updateSyncPill(); /* v2.8.1: error clears only on a completed cycle (clearSyncError below), never at start */
  const pendingBefore = ((db.syncMeta || {}).outbox || []).length;
  /* v2.7.5 — সিঙ্কের আগে fingerprint: ডাটা আসলে না বদলালে
     (শুধু নিজের লেখা push হয়েছে) পুরো ভিউ re-render নয় —
     নইলে প্রতিটি bridge কমান্ড/commit-এর পর পর্দা লাফ দিত। */
  const beforeFp = C.dbFingerprint(db);
  try {
    const r = await Sync.syncNow(db, syncAdapter);
    if (r.ok || r.partial) {
      /* v2.7.3 — push-এ কোনো ফিল্ড মুছে দেওয়া হয়ে থাকলে (deleteField
         সেন্টিনেল) সেটা অডিটে লেখা হয় — ভবিষ্যতে কোনো delete আবার না
         পৌঁছালে এখানেই ধরা পড়বে। */
      for (const fd of (r.fieldDeletions || [])) audit('sync.fieldDelete', fd.type + ' ' + fd.id + ': deleted field(s) propagated to cloud — ' + fd.fields.join(', '));
      /* v2.8.6 (research C4): a failed settings push is NOT Synced —
         bridge dedup ids live in settings, so the pill must show the
         error and retry, never fake-synced. */
      let settingsError = '';
      if (db.settings) { try { await syncAdapter.pushSettings(db.settings); } catch (e) { settingsError = 'settings: ' + ((e && e.message) || e); } }
      await Store.save(db);
      /* v2.2.0 Phase C: সফল সিঙ্কে ডিভাইস-রেকর্ড লেখা (৫ মিনিটে ১ বার
         পর্যন্ত — throttle) + removed-চেক। removed হলে এই ফাংশন গেটে
         ফেরায়; তখন নিচের render()/toast আর মূল ইন্টারফেস দেখায় না
         (গেটের আড়ালে থাকে)। */
      await maybeRegisterDevice(false);
      await checkOwnDeviceRecord();
      if (r.ok && !settingsError) {
        /* Completed push+pull, outbox empty, no error: only now may
           the pill say Synced and the retry backoff reset. */
        clearSyncError();
        if (manual && !quiet) toast(t('sync.done'));
      } else {
        /* Partial (v2.8.1 per-record isolation): the rest synced and
           is saved above; the conflicting/failed records stay
           pending with the real reason shown + auto-retry armed. */
        setSyncError(settingsError || r.error || r.reason || 'sync incomplete');
        scheduleSyncRetry();
        if (manual && !quiet) toast(t('sync.failed'), true);
      }
      /* v2.2.0 Phase E: সফল সিঙ্কের পর Drive অটো-ব্যাকআপ (থ্রটলড:
         ১ ঘণ্টায় সর্বোচ্চ ১ বার; Google লিংকড না থাকলে কিছু হয় না)।
         fire-and-forget — সিঙ্কের ফলাফল এর ওপর নির্ভর করে না। */
      tryReservePendingNumbers().catch(() => {});
      maybeAutoDriveBackup().catch(() => {});
      /* v2.5.8 (item 44) — অন্য ডিভাইস থেকে আসা (pull) এডিটও
         state.json-এ যাবে, যাতে Mumax দেখতে পায়। */
      scheduleBridgeStateRefresh();
      if (C.dbFingerprint(db) !== beforeFp) backgroundRender();
      else { updateSyncPill(); updateBridgeHeader(); }
      /* v2.6.0 (alarm) — অন্য ডিভাইস থেকে আসা (pull) অ্যালার্মও
         এই ডিভাইসে শিডিউল করতে হবে (PC-তে সেট করা অ্যালার্ম
         ফোনে বাজবে, উল্টোটাও)। */
      reconcileAlarms().catch(() => {});
      return { ok: !!r.ok && !settingsError, partial: !!r.partial || !!settingsError, reason: r.reason, error: settingsError || r.error, pending: r.pending, pushed: pendingBefore, pulled: !!r.pulled };
    }
    if (manual && !quiet) toast(r.reason === 'cloud-off' ? t('sync.noCloud') : t('sync.failed'), true);
    return { ok: false, reason: r.reason || 'failed', pushed: 0, pulled: false };
  } catch (e) {
    setSyncError(e.message);
    scheduleSyncRetry();
    try { await Store.save(db); } catch (e2) { /* error state still in memory + pill */ }
    if (manual && !quiet) toast(t('sync.failed'), true);
    return { ok: false, reason: 'failed', error: e.message, pushed: 0, pulled: false };
  } finally { syncing = false; updateSyncPill(); }
}
async function trySync(manual) { return (await doSync(manual)).ok; }
/* ---------- সিঙ্ক মেরামত (Repair sync) ----------
   রিস্টোরের পর বা কোনো রেকর্ড সিঙ্ক না হলে: সব রেকর্ড আবার আপলোডের
   জন্য চিহ্নিত করা হয়, আর পরের সিঙ্ক পুরো চক্র করে (syncNow-এ pull-first
   থাকায় ক্লাউডের নতুন এডিট কখনো মুছে যায় না)। লোকাল ডাটা মোছা হয় না,
   অন্য ডিভাইসের ডাটা ছোঁয়া হয় না। অফলাইনে শুধু জমা রেখে জানানো হয়। */
async function repairSync() {
  if (!syncAdapter) { toast(syncKind === 'firebase' ? t('auth.loginNeeded') : t('sync.noCloud'), true); return; }
  Sync.queueAll(db);
  await Store.save(db);
  updateSyncPill(); render();
  if (!Sync.isOnline()) { toast(t('sync.repairQueued')); return; }
  const ok = await trySync(false);
  if (ok) toast(t('sync.repairDone'));
  else toast(t('sync.failed'), true);
}
function syncStatusText() {
  const st = Sync.getStatus(db, syncAdapter, syncing, lastSyncError ? { message: lastSyncError, at: lastSyncErrorAt } : null);
  switch (st.state) {
    case 'cloud-off':
      if (syncKind === 'firebase') return t('auth.loginNeeded');
      return t('sync.cloudOff');
    case 'offline': return t('sync.offline') + (st.pending ? ' · ' + st.pending + ' ' + t('sync.pending') : '');
    case 'syncing': return t('sync.syncing');
    case 'error': return t('sync.error');
    case 'synced': return t('sync.synced');
    default: return st.pending + ' ' + t('sync.pending');
  }
}
/* v2.2.2 (অডিট ফিক্স): Settings-এর অ্যাকাউন্ট লাইন পিলের মতোই লাইভ
   Firebase ব্যবহারকারী দেখে। syncAdapter শুধু লাইভ লগইনেই তৈরি হয় —
   তাই শুধু লোকাল ফ্ল্যাগে খোলা থাকলে (অফলাইন) লাইনটি কখনো "সিঙ্ক
   চালু আছে" বলবে না; পিলও একই অবস্থায় "লগইন প্রয়োজন" দেখায়। */
function authStatusText() {
  if (!authUser) return t('auth.notLoggedIn');
  if (syncAdapter) return t('auth.loggedIn');
  return t('auth.offlineLogin');
}

/* ---------- Firebase Auth (একমাত্র সিঙ্ক): ইমেইল + পাসওয়ার্ড + Google ----------
   Firebase-ই একমাত্র সিঙ্ক পদ্ধতি (v2.1.2-এ GitHub সিঙ্ক তুলে দেওয়া
   হয়েছে)। লগইন করা থাকলেই adapter তৈরি হয়। v2.2.0 Phase C-তে গেট যোগ
   হয়েছে: লগইন ছাড়া মূল ইন্টারফেস দেখা যায় না — বিস্তারিত নিচে
   "লগইন গেট" অংশে। */
function setupFirebaseAuth() {
  if (!FirebaseSync || !FirebaseSync.isConfigured()) return false;
  syncKind = 'firebase';
  FirebaseSync.onAuthChanged(user => {
    if (user) {
      hadFirebaseUser = true;
      authUser = user;
      FirebaseSync.writeLocalAuthFlag(user);
      syncAdapter = FirebaseSync.createAdapter();
      subscribeToAdapter();
      updateSyncPill();
      if (gateShown) openGate();
      /* লগইনে ডিভাইস-রেকর্ড লেখা (force) + তারপর removed-চেক — চেকটি
         শুধু লেখার পরেই চলে, যাতে লগইনের ঠিক পরেই নিজেকে সাইন-আউট
         করা না হয় (গার্ড: wasDeviceRegistered ফ্ল্যাগ)। */
      maybeRegisterDevice(true).then(() => checkOwnDeviceRecord()).catch(() => {});
      scheduleSync();
      scheduleFirstBridgeCycle(); /* v2.4.1 (F6): লগইনের পর প্রথম bridge চক্র — ২ ঘণ্টা নয়, ~৬০ সেকেন্ডে */
    } else if (hadFirebaseUser) {
      /* আসল সাইন-আউট (লগআউট / অন্য ডিভাইস থেকে remove / সেশন শেষ):
         গেটে ফেরা হয়। প্রথমবারের null-এ (কখনো লগইনই হয়নি) কিছু করা
         হয় না — গেট তখন আগেই দেখানো আছে, আর অফলাইনে লোকাল ফ্ল্যাগে
         খোলা অ্যাপকে null ভুল করে গেটে ফেরানো যাবে না। */
      hadFirebaseUser = false;
      authUser = null; syncAdapter = null;
      FirebaseSync.clearLocalAuthFlag();
      FirebaseSync.clearDeviceRegisteredFlag();
      updateSyncPill();
      showGate();
    } else {
      updateSyncPill();
    }
    if (view === 'settings') render();
  }).catch(() => { /* SDK লোড হয়নি (অফলাইন): সিঙ্ক ছাড়াই চলবে */ });
  return true;
}

/* ---------- লগইন গেট (v2.2.0 Phase C) ----------
   নিয়ম (sync-firebase.js-এর decideGate-এও আছে — একই নিয়ম দুই জায়গায়):
   ১. লাইভ Firebase ব্যবহারকারী থাকলে → অ্যাপ খোলে (গেট নয়)।
   ২. না থাকলে, আগে সফল লগইনের লোকাল ফ্ল্যাগ (localStorage
      `cmsdb_auth_uid` + ইমেইল; সফল লগইনে বসে, লগআউটে মুছে) থাকলে →
      অফলাইনেও অ্যাপ খোলে — Firebase Auth-এর persistence-ও একই কাজ
      করে, তবে SDK/নেট না থাকলে ফ্ল্যাগই ভরসা।
   ৩. দুটোই না থাকলে → গেট দেখায়। Firebase SDK-ই লোড না হলে (CDN-এ
      নেট নেই) গেটের সঙ্গে অফলাইন নোটিশ দেখায়।
   ৪. Firebase কনফিগ না থাকলে (dev বিল্ড) গেট প্রযোজ্য নয় — অ্যাপ
      আগের মতো লোকাল-অ্যাপ হিসেবে চলে (init-এ সিদ্ধান্ত)।
   গেটের ফর্মটাই Settings-এর লগইন ফর্ম — একই auth* অ্যাকশন দুই
   জায়গাতেই চলে (authFormValues গেট/Settings দেখে ঠিক ইনপুট নেয়)। */
function authFormValues() {
  if (gateShown && $('#gateEmail')) {
    return { email: $('#gateEmail').value.trim(), pass: $('#gatePass').value, pass2: ($('#gatePass2') || { value: '' }).value, line: $('#gateStatus') };
  }
  return { email: ($('#authEmail') || { value: '' }).value.trim(), pass: ($('#authPass') || { value: '' }).value, pass2: ($('#authPass2') || { value: '' }).value, line: $('#authStatus') };
}
function openGate() {
  gateShown = false;
  document.body.classList.remove('gated');
  render();
}
function showGate(notice) {
  gateShown = true;
  document.body.classList.add('gated');
  renderGate(notice);
}
function renderGate(notice) {
  const g = $('#gate'); if (!g) return;
  const lang = I18n.getLanguage();
  g.innerHTML = `<div class="gate-card">
    <img class="gate-logo" src="assets/logo-full.png" alt="CM Software logo">
    <h1>CM Software</h1>
    <div class="muted" style="font-size:13.5px">${esc(t('app.full'))}</div>
    <p style="line-height:1.7;margin:12px 0 0">${esc(t('gate.desc'))}</p>
    ${notice === 'offline' ? `<div class="note" style="margin-top:14px;text-align:left">${esc(t('gate.offlineNotice'))}</div>` : ''}
    ${notice === 'removed' ? `<div class="note" style="margin-top:14px;text-align:left">${esc(t('auth.removedDevice'))}</div>` : ''}
    ${notice === 'relogin' ? `<div class="note" style="margin-top:14px;text-align:left">${esc(t('auth.reloginAfterUpdate'))}</div>` : ''}
    <div class="form" style="margin-top:16px">
      <label class="full">${esc(t('auth.email'))}<input type="email" id="gateEmail" autocomplete="username"></label>
      <label class="full">${esc(t('auth.password'))}<span class="row"><input type="password" id="gatePass" autocomplete="current-password" style="flex:1"><button type="button" class="btn sm" data-act="gatePassEye" aria-label="${esc(t('auth.showPassword'))}">${ic('eye')}</button></span></label>
      <label class="full hidden" id="gatePass2Wrap">${esc(t('auth.confirmPassword'))}<input type="password" id="gatePass2" autocomplete="new-password"></label>
    </div>
    <p class="hint" style="margin-top:10px;text-align:left">${esc(t('auth.registerHint'))}</p>
    <div class="row" style="margin-top:14px"><button class="btn pri" style="flex:1" data-act="authLogin">${esc(t('auth.login'))}</button><button class="btn" style="flex:1" data-act="authRegister">${esc(t('auth.register'))}</button></div>
    <div class="row" style="margin-top:10px;justify-content:center"><button class="linklike" data-act="authForgot">${esc(t('auth.forgot'))}</button></div>
    <div class="gate-or">${esc(t('auth.or'))}</div>
    <button class="btn gate-google" data-act="authGoogle"><span style="color:#4285F4;font-weight:800">G</span> ${esc(t('auth.google'))}</button>
    <p class="hint" style="margin-top:10px">${esc(t('auth.googleSetupHint'))}</p>
    <div class="hint" id="gateStatus" style="margin-top:8px">${esc(t('auth.notLoggedIn'))}</div>
    <div class="row" style="margin-top:14px;justify-content:center"><button class="btn sm ${lang === 'en' ? 'pri' : ''}" data-act="gateLang" data-lang="en">English</button><button class="btn sm ${lang === 'bn' ? 'pri' : ''}" data-act="gateLang" data-lang="bn">বাংলা</button></div>
  </div>`;
  g.onkeydown = e => { if (e.key === 'Enter') { const b = g.querySelector('[data-act="authLogin"]'); if (b) b.click(); } };
  const em = $('#gateEmail'); if (em) em.focus();
}

/* ---------- ডিভাইস (v2.2.0 Phase C; পথ v2.4.2 F5-এ ঠিক করা) ----------
   প্রতিটি ডিভাইস users/{uid}/devices/{deviceId}-এ নিজের রেকর্ড লেখে
   (deviceId: Store-এর স্থায়ী cms_device_id; নাম: Settings-এর ডিভাইসের
   নাম, না থাকলে প্ল্যাটফর্ম অনুযায়ী PC/Phone/Web)।
   - লগইনে force-লেখা; সফল সিঙ্কে throttle-সহ লেখা (৫ মিনিটে ১ বার)।
   - removed-চেক: লঞ্চে (নিজের রেকর্ড লেখার পরে) ও প্রতিটি সফল সিঙ্কের
     পরে নিজের রেকর্ড পড়া হয়; রেকর্ড না থাকলে + আগে রেজিস্টার করা
     থাকলে → লোকাল সাইন-আউট + গেট (আবার লগইন করতে হবে)। পড়তে ব্যর্থ
     হলে (অফলাইন/এরর) কখনো সাইন-আউট নয় — শুধু নিশ্চিত "নেই" হলেই।
   - Remove = শুধু সাইন-আউট — ওই ডিভাইসের লোকাল ডাটা মোছা হয় না। */
function ownDeviceId() { return (db && db.syncMeta && db.syncMeta.deviceId) || ''; }
function deviceDisplayName() {
  return (db.settings && db.settings.deviceName) || (devicePlatform === 'electron' ? 'PC' : devicePlatform === 'capacitor' ? 'Phone' : 'Web');
}
async function maybeRegisterDevice(force) {
  if (!syncAdapter || !syncAdapter.registerDevice || !authUser || !FirebaseSync) return false;
  try {
    const last = FirebaseSync.readDeviceLastWrite();
    if (!force && !FirebaseSync.shouldWriteDevice(Date.now(), last)) return false;
    await syncAdapter.registerDevice(FirebaseSync.deviceRecord(ownDeviceId(), deviceDisplayName(), devicePlatform));
    FirebaseSync.markDeviceRegistered();
    FirebaseSync.writeDeviceLastWrite(Date.now());
    return true;
  } catch (e) {
    /* v2.4.2 (F5): রেজিস্ট্রেশন ব্যর্থতা আর চুপচাপ গিলে ফেলা হয় না —
       আসল কারণসহ অডিটে যায়, যাতে "তালিকা খালি কেন" ধরা যায়। */
    audit('devices.registerFail', (e && e.message) || String(e || 'unknown'));
    return false;
  }
}
async function registerAndVerifyDevice() {
  await maybeRegisterDevice(true);
  await checkOwnDeviceRecord();
}
async function checkOwnDeviceRecord() {
  if (!syncAdapter || !syncAdapter.getDevice || !authUser || !FirebaseSync) return false;
  if (!FirebaseSync.wasDeviceRegistered()) return false;
  let rec = null;
  try { rec = await syncAdapter.getDevice(ownDeviceId()); } catch (e) { return false; }
  if (rec) return false;
  if (FirebaseSync.isDeviceRemoved({ recordExists: false, wasRegistered: true })) {
    await forceSignOut('removed');
    return true;
  }
  return false;
}
async function forceSignOut(reason) {
  if (forceSigningOut) return;
  forceSigningOut = true;
  try { if (FirebaseSync) await FirebaseSync.logout(); } catch (e) { /* ignore */ }
  authUser = null; syncAdapter = null; hadFirebaseUser = false;
  markGoogleLogin(false);
  markDriveTokenFlag(); // লগআউটে টোকেন মুছে যায় — ফ্ল্যাগও মোছা হয়
  if (FirebaseSync) { FirebaseSync.clearLocalAuthFlag(); FirebaseSync.clearDeviceRegisteredFlag(); }
  updateSyncPill();
  showGate(reason === 'removed' ? 'removed' : null);
  toast(t(reason === 'removed' ? 'auth.removedDevice' : 'auth.loggedOut'));
  forceSigningOut = false;
}
async function refreshDeviceList(retried) {
  const box = $('#deviceList'); if (!box) return;
  if (!syncAdapter || !syncAdapter.listDevices) {
    box.innerHTML = `<p class="hint">${esc(t('devices.loginNeeded'))}</p>`;
    return;
  }
  box.innerHTML = `<p class="hint">${esc(t('common.loading'))}</p>`;
  try {
    const rows = await syncAdapter.listDevices();
    deviceListCache = FirebaseSync.sortDevices(rows.map(r => ({
      deviceId: r.deviceId || r.id || '',
      deviceName: r.deviceName || '',
      platform: r.platform || '',
      lastSeen: r.lastSeen || ''
    })), ownDeviceId());
    if (!deviceListCache.length) {
      box.innerHTML = `<p class="hint">${esc(t('devices.empty'))}</p>`;
      return;
    }
    box.innerHTML = `<div class="list">${deviceListCache.map(d => {
      const isOwn = d.deviceId === ownDeviceId();
      return `<div class="it"><span><b>${esc(d.deviceName || t('devices.unknown'))}</b>${isOwn ? ` <span class="badge b-Active dev-badge">${esc(t('devices.thisDevice'))}</span>` : ''}<br><small class="muted">${esc(d.platform || '')} · ${esc(t('devices.lastSeen'))}: ${esc(relTime(d.lastSeen))}</small></span>${isOwn ? '' : `<button class="btn sm danger" data-act="removeDevice" data-id="${esc(d.deviceId)}">${esc(t('devices.remove'))}</button>`}</div>`;
    }).join('')}</div>`;
  } catch (e) {
    /* v2.3.2 (S-02): আসল এরর console + অডিট লগে লেখা হয় (কারণ ধরা
       যায়), একবার ২ সেকেন্ড পরে আবার চেষ্টা করা হয়, তারপরও না হলে
       এররের কারণসহ বার্তা দেখায়। v2.4.2 (F5): রেজিস্ট্রেশন ব্যর্থ
       হলেও এখন অডিটে যায় (maybeRegisterDevice — 'devices.registerFail'),
       তাই তালিকা খালি হলে Activity log-এ কারণ খোঁজা যায়। */
    const reason = e && e.message ? String(e.message) : '';
    console.error('[devices] list failed:', e);
    audit('devices.loadFail', reason || 'unknown');
    box.innerHTML = `<p class="hint">${esc(t('devices.loadFailed'))}${reason ? ' (' + esc(reason) + ')' : ''} ${esc(t('devices.retryHint'))}</p>`;
    if (!retried) setTimeout(() => { if ($('#deviceList')) refreshDeviceList(true); }, 2000);
  }
}
function subscribeToAdapter() {
  if (!syncAdapter || !syncAdapter.subscribe) return;
  try {
    const r = syncAdapter.subscribe(handleRemoteRows);
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch (e) { /* লাইভ আপডেট ছাড়াই চলবে; হাতে/সময়মতো সিঙ্ক কাজ করবে */ }
}
async function handleRemoteRows(rows) {
  /* v2.7.5 — fundCredit যোগ: আগে এই তালিকায় ছিল না, তাই
     Credit এন্ট্রির realtime echo এলে remote['fundCredit']
     undefined-এ push হয়ে throw করত। অজানা type নিরাপদে বাদ। */
  const remote = { customers: [], tx: [], fund: [], fundCredit: [], dollarPurchases: [], deposits: [], expenseEvents: [], expenseAllocations: [], unmatchedExpenses: [], auditEvents: [], syncMeta: { tombstones: [] } };
  for (const row of rows) {
    if (row.deleted) remote.syncMeta.tombstones.push({ type: row.type, id: row.id, deletedAt: new Date().toISOString() });
    else if (Array.isArray(remote[row.type])) remote[row.type].push(row.record);
  }
  /* v2.7.5 — নিজের লেখার echo-তে ডাটা বদলায় না (merge
     idempotent): fingerprint একই থাকলে save/render কিছুই নয়।
     আগে প্রতিটি echo-তে পুরো ভিউ re-render হয়ে স্ক্রল লাফ দিত। */
  const beforeFp = C.dbFingerprint(db);
  Sync.mergeDb(db, remote);
  /* v2.8.1 (Bug 1): realtime merge is not a push+pull cycle, so it
     never clears a sync error by itself — but the pill/Settings
     line must still refresh (a stale error must not stick), and a
     pending outbox with a recorded error keeps its auto-retry. */
  if (((db.syncMeta || {}).outbox || []).length > 0 && lastSyncError) scheduleSyncRetry();
  if (C.dbFingerprint(db) === beforeFp) { updateSyncPill(); return; }
  await Store.save(db);
  updateSyncPill();
  backgroundRender();
}
/* v2.8.3 — "Records needing review" wording: the count is the
   accumulated append-only conflict copies (syncMeta), kept forever
   until reviewed — nothing is deleted. Most are the same record
   written by PC + phone before the v2.8.1 identity fix (money
   counted once); say so plainly instead of alarming. Only entries
   whose money content truly differs keep the review wording. */
function conflictsClassified() {
  const list = (db && db.syncMeta && db.syncMeta.appendOnlyConflicts) || [];
  return Sync.classifyAppendOnlyConflicts ? Sync.classifyAppendOnlyConflicts(list) : { total: list.length, duplicates: 0, genuine: list.length };
}
function conflictsLabelText() {
  const c = conflictsClassified();
  return t(c.total && !c.genuine ? 'sync.conflictsDupLabel' : 'sync.conflictsLabel');
}
function conflictsHintText() {
  const c = conflictsClassified();
  if (!c.total) return '';
  if (!c.genuine) return t('sync.conflictsDupHint');
  return t('sync.conflictsMixedHint').replace('{dup}', String(c.duplicates)).replace('{genuine}', String(c.genuine));
}
function updateSyncPill() {
  const pill = $('#syncPill'); if (!pill || !db) return;
  const st = Sync.getStatus(db, syncAdapter, syncing, lastSyncError ? { message: lastSyncError, at: lastSyncErrorAt } : null);
  pill.textContent = syncStatusText();
  pill.className = 'sync-pill st-' + (st.state.startsWith('pending') ? 'pending' : st.state);
  pill.title = st.lastSyncAt ? t('sync.lastSynced') + ': ' + new Date(st.lastSyncAt).toLocaleString() : t('sync.lastSynced') + ': ' + t('sync.never');
  /* v2.3.2 (G-05): ফোনে title/hover দেখা যায় না বলে স্ক্রিন রিডারের
     জন্য aria-label-ও একই সিঙ্ক-লেখা বসে; ট্যাপে টোস্ট দেখায় (নিচে)। */
  pill.setAttribute('aria-label', syncStatusText());
  /* Settings-এর সিঙ্ক-অবস্থার লাইনও একই সঙ্গে আপডেট করা হয় — নইলে
     সিঙ্ক চলার সময় render() হলে Settings "syncing"-এ আটকে থাকত, আর
     পিল "synced" দেখাত (v2.1.3-এর অসঙ্গতি)। দুটো সবসময় একই লেখা দেখাবে। */
  const settingsLine = $('#settingsSyncStatus');
  if (settingsLine) settingsLine.textContent = syncStatusText();
  /* v2.8.1: pending count + real error reason ride along with the
     pill so Settings never shows a stale sync state. */
  const pendingLine = $('#settingsSyncPending');
  if (pendingLine) pendingLine.textContent = String(st.pending);
  const errorLine = $('#settingsSyncError');
  if (errorLine) errorLine.textContent = lastSyncError || '';
  const errorRow = $('#settingsSyncErrorRow');
  if (errorRow) errorRow.style.display = lastSyncError ? '' : 'none';
  const conflictLine = $('#settingsSyncConflicts');
  if (conflictLine) conflictLine.textContent = String(st.appendOnlyConflicts || 0);
  const conflictRow = $('#settingsSyncConflictsRow');
  if (conflictRow) conflictRow.style.display = st.appendOnlyConflicts ? '' : 'none';
  const conflictLabel = $('#settingsSyncConflictsLabel');
  if (conflictLabel) conflictLabel.textContent = conflictsLabelText();
  const conflictHint = $('#settingsSyncConflictsHint');
  if (conflictHint) { conflictHint.textContent = conflictsHintText(); conflictHint.style.display = st.appendOnlyConflicts ? '' : 'none'; }
  /* v2.2.2 (অডিট ফিক্স): অ্যাকাউন্ট লাইনটাও পিলের সঙ্গে একই সময়ে
     আপডেট করা হয় — পিল আর লাইন কখনো আলাদা কথা বলতে পারবে না। */
  const authLine = $('#authStatus');
  if (authLine) authLine.textContent = authStatusText();
}
/* v2.5.0 — হেডারের "কমান্ড চেক" বোতাম: Settings-এর checkBridge
   বোতামের মতোই কাজ করে (একই অ্যাকশন)।
   v2.5.2 — "শেষ চেক" লেখাটা হেডার থেকে তোলা হয়েছে (item 13):
   শেষ কমান্ডের সময় Settings → Drive/Bridge-এর "শেষ কমান্ড" লাইনে
   (#bridgeCmdLine) already দেখায় — হেডারে আর দরকার নেই। */
function updateBridgeHeader() {
  const btn = $('#bridgeCheckBtn'); if (!btn) return;
  const lbl = btn.querySelector('.cmd-check-label');
  if (lbl) lbl.textContent = t('bridge.checkHeader');
  btn.title = t('bridge.checkCommands');
  btn.setAttribute('aria-label', t('bridge.checkCommands'));
}
function applyLanguage(lang) {
  I18n.setLanguage(lang);
  document.documentElement.lang = lang === 'bn' ? 'bn' : 'en';
  if (db && db.settings) db.settings.language = lang;
}
/* ---------- মডাল ---------- */
let modalInitialValues = null, modalUnsavedWarned = false, modalSaving = false, modalOnClose = null;
function modalValuesSnapshot() {
  const ov = $('#overlay'); if (!ov) return '';
  return [...ov.querySelectorAll('[name]')].map(el => el.name + '=' + (el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value)).join('|');
}
function requestCloseModal() {
  /* v2.8.6 (S): Escape/backdrop/Cancel with unsaved edits warns once
     instead of silently discarding the form. */
  if (modalInitialValues !== null && modalValuesSnapshot() !== modalInitialValues && !modalUnsavedWarned) {
    modalUnsavedWarned = true; toast(t('common.unsavedWarn'), true); return;
  }
  closeModal();
}
function closeModal() {
  modalInitialValues = null; modalUnsavedWarned = false; modalSaving = false;
  const oc = modalOnClose; modalOnClose = null; if (oc) { try { oc(); } catch (e) { /* cleanup best-effort */ } }
  $('#overlay').classList.add('hidden'); $('#overlay').innerHTML = ''; document.body.classList.remove('has-modal');
  profileOpenId = null;
  /* বাইরের বদল মোডাল খোলা থাকায় আটকে ছিল — এখন reload করা যায়। */
  if (pendingExternalReload) { pendingExternalReload = false; handleExternalDbChange(); }
  /* v2.7.5 — modal খোলা থাকায় পিছিয়ে যাওয়া background render। */
  if (pendingBackgroundRender) { pendingBackgroundRender = false; render(); }
}
function modal({ title, body, saveLabel, onSave, wide, noFooter, onOpen, onClose, extraFooter = '', sheet, confirm }) {
  modalOnClose = onClose || null;
  const ov = $('#overlay'); ov.oninput = null;
  ov.innerHTML = `<div class="modal ${wide ? 'wide' : ''} ${sheet ? 'sheet' : ''} ${confirm ? 'confirm' : ''}" role="dialog"><header><h2>${esc(title)}</h2><button class="x no-print" data-m="close" aria-label="${esc(t('common.close'))}">×</button></header><div class="body">${body}</div>${noFooter ? '' : `<footer class="no-print">${extraFooter ? extraFooter + '<span class="sp"></span>' : ''}<button class="btn" data-m="close">${esc(t('common.cancel'))}</button><button class="btn pri" data-m="save">${esc(saveLabel || t('common.save'))}</button></footer>`}</div>`;
  ov.classList.remove('hidden'); document.body.classList.add('has-modal');
  const first = ov.querySelector('input:not([type=hidden]),select'); if (first) first.focus();
  /* v2.3.3 (E): ব্যাকড্রপে ক্লিকেই শুধু বন্ধ হবে — ভেতরে টেক্সট সিলেক্ট
     করে টেনে ব্যাকড্রপে ছাড়লে (drag) নয়। mousedown-এর টার্গেটও
     ব্যাকড্রপ হতে হবে; ফ্ল্যাগটি ov-তেই রাখা হয় যাতে confirmBox-এর
     wrapper-ও একই নিয়ম মানতে পারে। */
  ov._downOnBackdrop = false;
  ov.onmousedown = e => { ov._downOnBackdrop = (e.target === ov); };
  const save = async () => {
    if (modalSaving) return; /* v2.8.6 (R/S): double-click/double-tap guard on every form */
    modalSaving = true;
    const saveBtn = ov.querySelector('[data-m="save"]'); if (saveBtn) saveBtn.disabled = true;
    try { await saveInner(); } finally { modalSaving = false; const b = ov.querySelector('[data-m="save"]'); if (b) b.disabled = false; }
  };
  const saveInner = async () => {
    /* v2.7.5 — unchecked radio বাদ: আগে দুটো radio-র value-ই
       বসত, শেষেরটা (credit/relative) সবসময় জিতত — Debit
       সেভ Credit হয়ে যেত। এখন শুধু checked radio-র value যায়। */
    if (ov._saving) return; /* double-submit guard: one save per modal */
    ov._saving = true;
    const saveBtn = ov.querySelector('[data-m=save]'); if (saveBtn) saveBtn.disabled = true;
    try {
      const data = {}; ov.querySelectorAll('[name]').forEach(el => { if (el.type === 'radio' && !el.checked) return; data[el.name] = el.type === 'checkbox' ? (el.checked ? (el.value || 'on') : '') : el.value; });
      if (onSave && (await onSave(data)) === false) return;
      closeModal();
    } finally { ov._saving = false; const b2 = ov.querySelector('[data-m=save]'); if (b2) b2.disabled = false; }
  };
  ov.onclick = async e => {
    if ((e.target === ov && ov._downOnBackdrop) || e.target.dataset.m === 'close') return requestCloseModal();
    if (e.target.dataset.m === 'save') return save();
    const a = e.target.closest('[data-act]'); if (a && actions[a.dataset.act]) actions[a.dataset.act](a.dataset, a);
  };
  if (onOpen) onOpen(ov);
  modalInitialValues = modalValuesSnapshot(); modalUnsavedWarned = false;
  refreshProofBadges();
}
function confirmBox(msg, okLabel, opts) {
  /* v2.8.6: confirm stacks ABOVE the current modal (cancel returns to
     the exact form underneath) and supports a required tick box. */
  return new Promise(res => {
    const tick = opts && opts.checkboxLabel ? `<div class="form mt"><label class="full check-row"><input type="checkbox" name="confirmTick"><span>${esc(opts.checkboxLabel)}</span></label></div>` : '';
    const wrap = document.createElement('div');
    wrap.className = 'overlay confirm-overlay';
    wrap.innerHTML = `<div class="modal confirm" role="dialog"><header><h2>${esc(t('common.confirm'))}</h2><button class="x no-print" data-c="no" aria-label="${esc(t('common.close'))}">×</button></header><div class="body"><p style="margin:4px 0;line-height:1.7">${msg}</p>${tick}</div><footer class="no-print"><button class="btn" data-c="no">${esc(t('common.cancel'))}</button><button class="btn pri" data-c="yes">${esc(okLabel || t('common.yesConfirm'))}</button></footer></div>`;
    document.body.appendChild(wrap);
    let downOnBackdrop = false;
    wrap.onmousedown = e => { downOnBackdrop = (e.target === wrap); };
    wrap.onclick = e => {
      if (e.target.dataset.c === 'yes') { const cb = wrap.querySelector('[name=confirmTick]'); if (cb && !cb.checked) { toast(opts.checkboxLabel, true); return; } wrap.remove(); res(true); }
      else if (e.target.dataset.c === 'no' || (e.target === wrap && downOnBackdrop)) { wrap.remove(); res(false); }
    };
    const yes = wrap.querySelector('[data-c="yes"]'); if (yes) yes.focus();
  });
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { const co = document.querySelector('.confirm-overlay'); if (co) { const no = co.querySelector('[data-c="no"]'); if (no) no.click(); } else if (!$('#overlay').classList.contains('hidden')) requestCloseModal(); } });

/* ---------- নেভিগেশন (feature icons: src/assets/icons/svg/) ---------- */
const NAV = [
  ['dashboard', 'analytics', 'nav.dashboard'], ['customers', 'audience', 'nav.customers'], ['tx', 'campaigns', 'nav.tx'],
  ['fund', 'billing', 'nav.fund'], ['reports', 'reports', 'nav.reports'], ['settings', 'settings', 'nav.settings']
];
function renderNav() {
  const html = NAV.map(([k, i, tk]) => `<button class="${view === k ? 'on' : ''}" data-go="${k}"><span class="ic"><img class="nav-ic" src="assets/icons/svg/${i}.svg" alt=""></span><span class="lbl">${esc(t(tk))}</span></button>`).join('');
  $('#nav').innerHTML = html;
  /* ফোনের bottom nav-এ এক লাইনের ছোট লেবেল (v2.2.0 Phase B §4):
     ড্যাশবোর্ড / কাস্টমার / লেনদেন / ফান্ড / রিপোর্ট।
     v2.3.3 (M-01): Settings নিচের ন্যাভে নেই — টপ বারের গিয়ার
     (index.html #settingsGear) থেকে খোলে; ডেস্কটপ সাইডবারে Settings
     আগের মতোই আছে। ৫টি আইটেম হলে লেবেল পুরো আঁটে। */
  const bn = $('#bottomNav'); if (bn) bn.innerHTML = NAV.filter(([k]) => k !== 'settings').map(([k, i]) => `<button class="${view === k ? 'on' : ''}" data-go="${k}"><span class="ic"><img class="nav-ic" src="assets/icons/svg/${i}.svg" alt=""></span><span class="lbl">${esc(t('nav.short.' + k))}</span></button>`).join('');
  /* v2.3.3 (M-01): টপ বারের গিয়ার — সব পেইজে একই জায়গায়; Settings
     পেইজে থাকলে হাইলাইট হয়। */
  const gear = $('#settingsGear'); if (gear) { gear.title = t('nav.short.settings'); gear.setAttribute('aria-label', t('nav.short.settings')); gear.classList.toggle('on', view === 'settings'); gear.innerHTML = ic('settings'); }
  /* v2.3.2 (G-02): ফোনে (≤820px) ছোট শিরোনাম — "Campaigns & Tr…" /
     "Settings & Back…" কাটা যেত; ডেস্কটপে আগের লম্বা নামই থাকে। */
  const isPhone = window.matchMedia('(max-width:820px)').matches;
  $('#title').textContent = isPhone ? t('nav.short.' + view) : t(NAV.find(n => n[0] === view)[2]);
}
/* ফোনে Topbar থেকে সরানো বাটনগুলো পেজের ভেতরে আসে (প্ল্যান §3):
   প্রাইমারি অ্যাকশন পূর্ণ প্রস্থে, CSV ⋯ মেনুতে। ডেস্কটপে এই সারি
   লুকানো থাকে (CSS)। */
function pageActions(primary, menuItems) {
  if (!menuItems) return `<div class="page-actions">${primary}</div>`;
  return `<div class="page-actions">${primary}<div class="more-wrap"><button class="btn more-btn" data-act="moreMenu" aria-label="${esc(t('common.more'))}">⋯</button><div class="more-menu">${menuItems}</div></div></div>`;
}
function resolveTheme() {
  const th = (db.settings && db.settings.theme) || 'light';
  if (th === 'system') return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  return th;
}
function renderLangSwitch() {
  const ls = $('#langSwitch'); if (!ls) return;
  const lang = I18n.getLanguage();
  ls.innerHTML = `<button class="lang-btn ${lang === 'en' ? 'on' : ''}" data-lang="en">EN</button><button class="lang-btn ${lang === 'bn' ? 'on' : ''}" data-lang="bn">বাংলা</button>`;
}
function go(k) { view = k; render(); }
document.addEventListener('click', e => {
  const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go);
  if (!e.target.closest('.more-wrap')) document.querySelectorAll('.more-menu.open').forEach(m => m.classList.remove('open'));
});

function render() {
  if (!db) return;
  /* Leaving a page hides the margin again (privacy: clients must never see profit). */
  const pageChanged = view !== lastView;
  if (pageChanged) {
    marginVisible = false; detailMarginRevealed = false; ui.showMarginColumn = false; profitVisible = false; profitExpanded = false; fundSubTab = 'loads'; lastView = view; /* v2.8.3: margin column re-hides on page change */
    /* Search state never persists across pages (v2.2.0 Phase B §8):
       পেজ ছাড়লেই খোঁজ মুছে যাবে — ফিরে এলে খালি সার্চের মৃত প্রান্ত নয়। */
    ui.cust = { q: '', status: '', filtersOpen: false, searchOpen: false };
    ui.tx = { q: '', status: '', cust: '', from: '', to: '', filtersOpen: false, searchOpen: false };
    ui.fund = { q: '' };
    ui.sort = {}; /* v2.8.1: header sort never persists across pages */
  }
  document.documentElement.dataset.theme = resolveTheme();
  renderNav();
  renderLangSwitch();
  const v = $('#view'), top = $('#topActions');
  /* v2.5.4 — scroll preservation: BOTH directions are saved and
     restored, and re-applied once the async proof badges resolve —
     a badge-driven height change must not shift the view. */
  /* v2.8.1: a page CHANGE starts at the top (phone defect: the new
     page opened half-scrolled from the previous page); a same-page
     background render preserves the scroll exactly as before. */
  const scrollTop = pageChanged ? 0 : v.scrollTop, scrollLeft = pageChanged ? 0 : v.scrollLeft;
  /* v2.7.5 — ভেতরের স্ক্রলারগুলোর (.tablewrap / .list-scroll /
     .recent-scroll) স্ক্রলও সংরক্ষণ: আগে শুধু #view রাখা হতো,
     তাই প্রতিটি background render-এ টেবিল/তালিকা লাফ দিয়ে
     ওপরে ফিরে যেত — ব্যবহারকারীর চোখে "নিজে নিজে স্ক্রল হয়"।
     class + ক্রম দিয়ে মিলিয়ে restore করা হয়। */
  const innerScroll = [];
  v.querySelectorAll('.tablewrap,.list-scroll,.recent-scroll').forEach((el, i) => {
    innerScroll.push({ key: el.className + '#' + i, top: el.scrollTop, left: el.scrollLeft });
  });
  const restoreScroll = () => {
    v.scrollTop = scrollTop; v.scrollLeft = scrollLeft;
    v.querySelectorAll('.tablewrap,.list-scroll,.recent-scroll').forEach((el, i) => {
      const s = innerScroll[i];
      if (s && s.key === el.className + '#' + i) { el.scrollTop = s.top; el.scrollLeft = s.left; }
    });
  };
  /* v2.8.1 (Bug 2 — Settings auto-scroll): viewSettings() is async;
     its sections (device list, backup list, audit, invoice previews)
     fill in AFTER render() returns, growing the page height. The
     immediate restore above clamps against the still-short page, so
     the view jumped to the top. Fix: re-restore after the async
     fills settle (rAF + short timers) — but ONLY if the user has
     not scrolled in between (scrollTop still equals what the last
     restore left). A user scroll always wins; a late restore must
     never drag the page back. Fixed-height placeholders in CSS
     keep the height stable in the first place. */
  let lastRestoredTop = null;
  const restoreScrollGuarded = () => {
    if (lastRestoredTop !== null && Math.abs(v.scrollTop - lastRestoredTop) > 2) return;
    restoreScroll();
    lastRestoredTop = v.scrollTop;
  };
  ({ dashboard: viewDashboard, customers: viewCustomers, tx: viewTx, fund: viewFund, reports: viewReports, settings: viewSettings })[view](v, top);
  /* v2.8.3: sticky table header sits BELOW the sticky toolbar(s) —
     measure their real height (wraps at small windows) into a CSS
     var the th top offset uses. No toolbar = header at the top. */
  try {
    let th2 = 0;
    v.querySelectorAll('.toolbar').forEach(el => { if (!el.classList.contains('collapsed')) th2 += el.offsetHeight + 6; });
    document.documentElement.style.setProperty('--toolbar-h', th2 + 'px');
  } catch (e) { /* header offset only */ }
  restoreScrollGuarded();
  updateSyncPill();
  updateBridgeHeader();
  renderBridgeBanner(); // v2.5.8 (item 43) — টোকেন মেয়াদোত্তীর্ণের স্থায়ী ব্যানার
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(restoreScrollGuarded);
  setTimeout(restoreScrollGuarded, 80);
  setTimeout(restoreScrollGuarded, 350);
  updateFab();
  refreshProofBadges().then(restoreScrollGuarded).catch(() => {});
}
/* v2.5.2 — FAB (phone-only): ভিউ অনুযায়ী প্রধান তৈরি-অ্যাকশন।
   ড্যাশবোর্ড/লেনদেন → নতুন লেনদেন; কাস্টমার → নতুন কাস্টমার;
   ফান্ড → ডলার লোড; রিপোর্ট/সেটিংস → লুকানো। PC-তে CSS-ই লুকায়
   (.fab{display:none}); এখানে শুধু ভিউ অনুযায়ী লেবেল/দৃশ্যতা। */
const FAB_ACTIONS = { dashboard: 'newTx', tx: 'newTx', customers: 'newCust', fund: 'newFund' };
function updateFab() {
  const fab = $('#fab'); if (!fab) return;
  const act = FAB_ACTIONS[view];
  const label = act === 'newTx' ? t('tx.new') : act === 'newCust' ? t('cust.new') : act === 'newFund' ? t('fund.newShort') : '';
  fab.classList.toggle('fab-hidden', !act);
  if (act) { fab.setAttribute('aria-label', label); fab.title = label; }
}

/* ---------- দৈনিক ব্যালেন্স রিপোর্টের সময়-ট্রিগার (v2.3.0 Phase 2 — H1) ----------
   লোকাল-ফার্স্ট: ব্যাকগ্রাউন্ড শিডিউল নেই — নির্ধারিত সময়ে (ডিফল্ট
   12:00, Settings-এ বদলানো যায়) অ্যাপ খোলা থাকলে টাইমার ফায়ার করে
   শুধু টোস্ট দেখায় (v2.4.6: Reports ভিউতে আর জোর করে নেওয়া হয় না)।
   আজকের সময় পেরিয়ে গেলে পরের দিনের জন্য আবার বসে। রিপোর্ট তৈরি
   নিজে শুধু পড়ে — কোনো মিউটেশন নয়, তাই অডিট লাগে না। বন্ধ করতে
   চাইলে Settings → দৈনিক ব্যালেন্স রিপোর্ট (সিঙ্কড সেটিং)। */
let dailyReportTimer = null, dailyReportAt = null, dailyReportAuto = false;
/* v2.5.7 (item 12) — তৈরি করা রিপোর্টের স্ন্যাপশট (শুধু এই সেশনে): তারিখ + টেক্সট — Reports ভিউয়ে কার্ড হিসেবে দেখায়। */
let generatedReport = null;
function scheduleDailyReport() {
  try {
    if (dailyReportTimer) { clearTimeout(dailyReportTimer); dailyReportTimer = null; }
    if (!db || !db.settings) return;
    dailyReportTimer = setTimeout(fireDailyReport, Report.msUntilReportTime(new Date(), Report.reportTime(db)));
  } catch (e) { /* টাইমার না বসলে মূল অ্যাপ থামবে না */ }
}
function fireDailyReport() {
  scheduleDailyReport();
  if (!dailyReportEnabled()) return; /* v2.4.6: বন্ধ থাকলে কিছু নয় */
  dailyReportAt = new Date().toISOString();
  dailyReportAuto = true;
  toast(t('rep.reportDueToast')); /* v2.4.6: টোস্ট শুধু — Reports ভিউতে আর জোর করে নেওয়া হয় না */
  if (view === 'reports') render();
}

/* ---------- সিঙ্ক ইন্টারভালের ইন-অ্যাপ চেক (v2.3.1 — H1) ----------
   অ্যাপ খোলা থাকলে প্রতি ইন্টারভালে (Settings, ডিফল্ট ২ ঘণ্টা)
   লোকাল ডাটা থেকে সব ব্যালেন্স আবার হিসাব হয়, রিপোর্ট/সকালের
   সারাংশ তাজা হয়, আর "শেষ চেক" সময় দেখায়। এই টাইমার কখনো
   খরচ টানে না — অ্যাপের কোনো Meta সংযোগ নেই; খরচ PC-র Muse
   প্রতি চক্রে MCP (অ্যাপ খোলা) বা Firestore (অ্যাপ বন্ধ) দিয়ে লেখে
   (PC-র Muse-র শিডিউল সিঙ্ক), আর অ্যাপের এই চেক সেটা দেখিয়ে দেয়।
   সতর্কতা: $৫-এর নিচে প্রথমবার নামলে টোস্ট + অডিট এন্ট্রি; একই
   কাস্টমারকে একই দিনে দ্বিতীয়বার নয় (Report.lowBalanceAlerts)।
   কখনো "সিঙ্ক হয়েছে" বলে ভান করা হয় না — এটা শুধু লোকাল চেক,
   সিঙ্কের পিল/অবস্থা আগের কঠোর নিয়মেই (v2.1.4) থাকে।
   মোডাল খোলা থাকলে রি-রেন্ডার নয় — ব্যবহারকারীর লেখা নষ্ট হবে না। */
let intervalCheckTimer = null, lastBalanceCheckAt = null;
function scheduleIntervalCheck() {
  try {
    if (intervalCheckTimer) { clearInterval(intervalCheckTimer); intervalCheckTimer = null; }
    if (!db || !db.settings) return;
    lastBalanceCheckAt = new Date().toISOString(); /* চালু হওয়াই একটা চেক — লোকাল ডাটা থেকে ব্যালেন্স দেখানো হয়েছে */
    intervalCheckTimer = setInterval(runIntervalCheck, Report.intervalMs(Report.syncIntervalHours(db)));
  } catch (e) { /* টাইমার না বসলে মূল অ্যাপ থামবে না */ }
}
async function runIntervalCheck() {
  try {
    if (!db) return;
    lastBalanceCheckAt = new Date().toISOString();
    /* v2.5.4 — চক্রের শুরুতে ফিঙ্গারপ্রিন্ট: ডাটা না বদলালে রি-রেন্ডার
       নয় (স্ক্রল ঝাঁকুনি থাকে না) — শুধু সিঙ্ক পিল / bridge হেডার
       জায়গাতেই তাজা হয়। */
    const beforeFp = C.dbFingerprint(db);
    const res = Report.lowBalanceAlerts(db, C, (db.settings && db.settings.lowBalanceAlerted) || {}, C.todayISO());
    if (lowBalanceAlertsEnabled() && res.newlyLow.length) {
      db.settings.lowBalanceAlerted = res.alerted;
      await Store.save(db).catch(() => {});
      scheduleSync(); /* সতর্কতার অবস্থা পরের সিঙ্কে অন্য ডিভাইসেও যাবে (সেটিংস সিঙ্ক) */
      toast(t('rep.lowAlertToast') + ': ' + res.newlyLow.map(r => r.c.name + ' ($' + r.s.remaining.toFixed(2) + ')').join(', '));
      audit('report.lowAlert', res.newlyLow.map(r => r.c.name + ' $' + r.s.remaining.toFixed(2)).join('; '));
    }
    /* v2.4.0 — দ্বিমুখী Drive bridge: একই চক্রে একবার কমান্ড দেখা
       + state.json তাজা করা (runBridgeCycle — আলাদা টাইমার নয়)।
       Google লিংক না থাকলে runBridgeCycle নিজেই কিছু করে না;
       ব্যর্থ হলেও এই চেক থামে না, পরের চক্রে আবার হবে। */
    try { await runBridgeCycle({ manual: false }); } catch (e) { /* চক্র নিজেই অডিট করে */ }
    const ov = $('#overlay');
    if (!ov || ov.classList.contains('hidden')) {
      if (C.dbFingerprint(db) !== beforeFp) backgroundRender();
      else { updateSyncPill(); updateBridgeHeader(); }
    }
  } catch (e) { /* চেক ব্যর্থ হলেও অ্যাপ চলবে; পরের চক্রে আবার হবে */ }
}

/* ---------- বাইরের বদল (v2.2.0 Phase D — standalone MCP লিখেছে) ----------
   main.js data.json-এর বদল ধরে 'db:external-change' পাঠায়। মোডাল খোলা
   থাকলে (ফর্মে লেখা চলছে) এখনই reload নয় — মোডাল বন্ধ হলে হবে
   (closeModal-এ pendingExternalReload দেখা হয়)। */
async function handleExternalDbChange() {
  if (!db) return;
  const ov = $('#overlay');
  if (ov && !ov.classList.contains('hidden')) { pendingExternalReload = true; toast(t('mcp.externalChangeDeferred')); return; }
  try {
    const r = await Store.load();
    if (r.db) {
      /* v2.5.4 — লোড করা db আসলেই আলাদা হলেই রি-রেন্ডার; একই ডাটা
         আবার এলে স্ক্রল/ভিউ নড়ে না। ভিন্ন না হলেও নতুন db-টাই নেওয়া
         হয় (সিঙ্ক-মেটা / টেমপ্লেটের মতো ভিউ-বহির্ভূত অংশ তাজা থাকে)। */
      const loaded = C.ensure(r.db);
      Store.ensureSyncMeta(loaded);
      if (C.dbFingerprint(loaded) !== C.dbFingerprint(db)) {
        db = loaded; render(); toast(t('mcp.externalChange'));
      } else {
        db = loaded;
      }
    }
  } catch (e) { /* উপেক্ষা */ }
}

/* ---------- Google Drive ব্যাকআপ + ইন-অ্যাপ আপডেটার (v2.2.0 Phase E) ----------
   Drive: শুধু appDataFolder (লুকানো অ্যাপ-ডাটা), `drive.appdata` স্কোপ।
   ব্যাকআপের ভেতরের জিনিস লোকাল .itcb এনভেলপের মতোই (makeEnvelopeWeb) —
   দ্বিতীয় কোনো ফরম্যাট নেই। একটাই ফাইল (cm-software-backup.json),
   প্রতিবার overwrite। টোকেন মেমরিতে (FirebaseSync) — মেয়াদ শেষ হলে
   (401) বাংলায় আবার Google সাইন-ইন করতে বলা হয়, চুপচাপ ব্যর্থ নয়।
   Updater: শুধু চাপ দিলে GitHub latest-release চেক করে; ডাউনলোড/
   ইনস্টল কখনো নিজে থেকে নয়; শুধু vX.Y.Z ট্যাগ, কখনো downgrade নয়। */
function driveToken() {
  if (testDriveToken) return testDriveToken;
  return (FirebaseSync && FirebaseSync.getGoogleAccessToken) ? FirebaseSync.getGoogleAccessToken() : null;
}
function wasGoogleLogin() {
  try { return localStorage.getItem('cmsdb_auth_google') === '1'; } catch (e) { return false; }
}
function markGoogleLogin(on) {
  try { if (on) localStorage.setItem('cmsdb_auth_google', '1'); else localStorage.removeItem('cmsdb_auth_google'); } catch (e) { /* ignore */ }
}
/* v2.4.2 (F3) — 'Google যুক্ত' আর 'Drive টোকেন আছে' — দুটো আলাদা
   কথা, তাই দুটো আলাদা ফ্ল্যাগ। cmsdb_auth_google মানে শুধু Google
   অ্যাকাউন্ট যুক্ত (লগইন/লিঙ্ক হয়েছে); Drive টোকেন মেমরিতে আছে কি
   না তা cmsdb_drive_token ফ্ল্যাগে থাকে — টোকেন পাওয়া/হারানোর
   সময়ই এটা বসানো/মোছা হয় (authGoogle/authLinkGoogle,
   ensureDriveToken, লগআউট)। driveStatusText() আগের মতোই লাইভ
   টোকেন দেখে সিদ্ধান্ত নেয় — ফ্ল্যাগ শুধু রেকর্ড, সিদ্ধান্ত নয়। */
function markDriveTokenFlag() {
  try {
    if (driveToken()) localStorage.setItem('cmsdb_drive_token', '1');
    else localStorage.removeItem('cmsdb_drive_token');
  } catch (e) { /* ignore */ }
}
function wasDriveTokenPresent() {
  try { return localStorage.getItem('cmsdb_drive_token') === '1'; } catch (e) { return false; }
}
function driveClient() {
  if (!DriveUpdater) return null;
  return DriveUpdater.createDriveClient({
    fetchImpl: testDriveFetch || fetch,
    getToken: driveToken,
    apiBase: testDriveApiBase || undefined
  });
}
/* v2.3.4 — Drive টোকেন না থাকলে (নেটিভ সাইন-ইনে টোকেন আসেনি — অনুমতি
   দেওয়া হয়নি) ব্যাকআপ/রিস্টোরের সময় অনুমতিসহ চাওয়া হয়।
   v2.4.1 (F1) — PC-তেও এখন টোকেন ফেরানো যায়: FirebaseSync
   .reauthGoogleForDrive() ফোনে আগের নেটিভ consent-UI পথেই যায়, PC-তে
   তাজা Google পপ-আপ দিয়ে আবার টোকেন নেয় (সাইন-ইন করা থাকলে
   linkWithPopup — একই uid; না থাকলে signInWithPopup)। টোকেন কখনো
   ডিস্কে লেখা হয় না — memory-only নকশাই থাকে।
   interactive:false হলে (স্বয়ংক্রিয় চক্র) কোনো পপ-আপ/consent UI
   খোলা হয় না — ব্যবহারকারীর চাপ ছাড়া Google উইন্ডো খোলা যাবে না।
   ফেরায় true (টোকেন আছে/পাওয়া গেছে) বা false; ব্যর্থতার আসল এরর
   (code + message) driveState.lastReauthError-এ থাকে — কলার সেটাই
   দেখায়, জেনেরিক টোস্ট নয়।
   v2.4.4 — re-auth কখনো চিরকাল ঝোলে না: পপ-আপ/consent-এর
   অপেক্ষায় ৯০ সেকেন্ডের বেশি আটকে থাকলে টাইমআউট হয়
   (code 'reauth-timeout', lastReauthError-এ থাকে)। */
const REAUTH_TIMEOUT_MS = 90 * 1000;
async function ensureDriveToken(opts) {
  if (driveToken()) return true;
  const interactive = !(opts && opts.interactive === false);
  driveState.lastReauthError = null;
  if (!FirebaseSync) return false;
  const hasUser = !!(FirebaseSync.getCurrentUser && FirebaseSync.getCurrentUser());
  if (!wasGoogleLogin() && !hasUser) return false;
  if (!interactive) return false; // স্বয়ংক্রিয় চক্র: পপ-আপ নয়, শুধু অবস্থা জানানো
  try {
    const timeoutMs = (testReauthTimeoutMs != null) ? testReauthTimeoutMs : REAUTH_TIMEOUT_MS;
    let timer = null;
    const timeoutP = new Promise((_, rej) => {
      timer = setTimeout(() => {
        const e = new Error('reauth timed out after ' + timeoutMs + 'ms');
        e.code = 'reauth-timeout';
        rej(e);
      }, timeoutMs);
    });
    const workP = (async () => {
      let tok = null;
      if (testReauthImpl) {
        tok = await testReauthImpl();
      } else if (FirebaseSync.reauthGoogleForDrive) {
        // ফোনে নেটিভ consent-UI; PC-তে তাজা Google পপ-আপ। ইমেইল-only
        // লগইনে ফোনের নেটিভ টোকেন অন্য Google অ্যাকাউন্টের হতে পারে —
        // তাই ফোনে wasGoogleLogin না থাকলে নেটিভ পথে যাওয়া হয় না।
        const nativeAvailable = !!(FirebaseSync.isNativeGoogleAuthAvailable && FirebaseSync.isNativeGoogleAuthAvailable());
        if (nativeAvailable && !wasGoogleLogin()) return null;
        tok = await FirebaseSync.reauthGoogleForDrive();
      } else if (FirebaseSync.requestDriveToken) {
        // পুরনো fallback (reauthGoogleForDrive নেই এমন বিল্ড) — ফোনের
        // নেটিভ পথ মাত্র; PC-তে requestDriveToken অনুপলব্ধ।
        if (!wasGoogleLogin()) return null;
        tok = await FirebaseSync.requestDriveToken();
      } else {
        return null;
      }
      return tok;
    })();
    let tok;
    try { tok = await Promise.race([workP, timeoutP]); }
    finally { if (timer) clearTimeout(timer); }
    if (tok) {
      markGoogleLogin(true);
      markDriveTokenFlag();
      // F6: F1 দিয়ে টোকেন পাওয়ার পরপরই একবার bridge চক্র — ২ ঘণ্টা
      // অপেক্ষা নয়। v2.7.0 — পুরনো expired অবস্থা তৎক্ষণাৎ মোছা
      // হয় (clearStaleDriveError) আর চক্রটি জোর করে (force) ৫
      // সেকেন্ডে চালানো হয় — বুটের টাইমার আগেই বসে থাকলে বা চক্র
      // একবার চলে গেলেও এটা আর no-op নয়।
      clearStaleDriveError();
      scheduleFirstBridgeCycle(5000, true);
      return true;
    }
    return false;
  } catch (e) {
    // consent বাতিল / পপ-আপ বন্ধ / নেটওয়ার্ক / টাইমআউট — আসল
    // কোড+বার্তা রেখে দেওয়া হলো, যাতে কলার সেটাই দেখাতে পারে।
    driveState.lastReauthError = e;
    audit('drive.tokenRequestFailed', String((e && (e.nativeCode || e.code)) || 'unknown') + (e && e.message ? ' — ' + e.message : ''));
    return false;
  }
}
/* v2.4.2 (F1) — Drive এররের আসল রূপ: 'Drive API <status>: <google
   code>: <google message>' — কখনো শুধু 'drive-error' নয়। সব Drive
   catch-এ এটাই ব্যবহার করা হয় (টোস্ট, Settings-এর স্ট্যাটাস লাইন,
   অডিট লগ)। বাস্তবায়ন DriveUpdater.driveErrorText-এ — এখানে শুধু
   নিরাপদ wrapper (DriveUpdater না থাকলে আসল বার্তা)। */
function driveErrorText(e) {
  if (DriveUpdater && typeof DriveUpdater.driveErrorText === 'function') return DriveUpdater.driveErrorText(e);
  return (e && e.message) || String(e || '');
}
/* v2.5.8 (item 43) — নীরব re-auth (টেস্ট-হুক সহ): ফোনে নেটিভ
   refresh নয়, PC-তে Firebase পপ-আপ prompt:'none' — সেশন থাকলে
   টোকেন নিজে থেকে ফেরে। ব্যর্থ হলে null (কখনো throw নয়) — কলার
   interactive পথে যায়। */
async function trySilentDriveReauth() {
  try {
    if (testSilentReauthImpl) return await testSilentReauthImpl();
    if (FirebaseSync && typeof FirebaseSync.trySilentGoogleReauth === 'function') {
      return await FirebaseSync.trySilentGoogleReauth();
    }
  } catch (e) { /* নীরব ব্যর্থতা — interactive পথে যাওয়া হবে */ }
  return null;
}
/* v2.7.0 — টোকেন শুধু নেই (মেয়াদ শেষের 401 নয় — যেমন অ্যাপ
   রিস্টার্টে মেমরির টোকেন হারিয়েছে): স্বয়ংক্রিয় চক্রেও নীরব
   refresh চেষ্টা করা হয় — ফোনে নেটিভ refresh, PC-তে prompt:'none'
   re-auth। কোনো পপ-আপ/consent UI খোলে না (নীরব পথ দুটোই আগে
   থেকে আছে — tryRecoverDriveAuth শুধু 401-এর পরে ডাকত)।
   সফল হলে টোকেন প্রোডাকশন পথেই মেমরিতে বসে (refreshDriveToken /
   trySilentGoogleReauth ভেতরে capture করে); টেস্ট-হুকের টোকেন
   smoke-এ setDriveTokenForTest দিয়ে বসানো হয়। */
async function trySilentDriveRefresh() {
  try {
    if (FirebaseSync && typeof FirebaseSync.refreshDriveToken === 'function') {
      const tok = await FirebaseSync.refreshDriveToken();
      if (tok) { markGoogleLogin(true); markDriveTokenFlag(); return true; }
    }
  } catch (e) { /* নিচে নীরব re-auth */ }
  const stok = await trySilentDriveReauth();
  if (stok) { markGoogleLogin(true); markDriveTokenFlag(); return true; }
  return false;
}
/* v2.4.2 (F2 partial + F3) — Drive auth ব্যর্থতার পর একবার
   পুনরুদ্ধারের চেষ্টা, তারপর কলার আবার Drive কল চালায়:
   (1) টোকেনের মেয়াদ শেষ (401) হলে নীরবে refresh — ফোনে
   plugin.refresh() (consent দরকার হলে ভেতরেই requestDriveToken-এ
   যায়); PC-তে নীরব re-auth (prompt:'none' পপ-আপ — v2.5.8, item 43),
   সেশন না থাকলে ব্যর্থ হয়ে interactive-এ যায়। মরা টোকেন আগেই
   মুছে ফেলা হয় — 401 খাওয়া টোকেন আর কখনো আবার ব্যবহার হয় না।
   (2) insufficientPermissions হলে interactive হলে একবার
   আবার consent (re-auth — নতুন স্কোপসহ টোকেন)। শুধু interactive
   চাপেই পপ-আপ/consent খোলে — স্বয়ংক্রিয় চক্রে কখনো নয়।
   ফেরায় true (আবার চেষ্টা করা যায়) / false। 5xx/429-এর backoff
   retry drive-updater.js-এর authed()-এ হয় (শুধু GET/DELETE)। */
async function tryRecoverDriveAuth(e, interactive) {
  if (!e || !FirebaseSync) return false;
  const expired = DriveUpdater ? DriveUpdater.isTokenExpiredError(e) : (e.code === 'drive-token-expired' || Number(e.status) === 401);
  const noScope = (e.googleCode === 'insufficientPermissions' || e.code === 'insufficientPermissions');
  if (!expired && !noScope) return false;
  if (expired) {
    /* মরা টোকেন মুছে ফেলো — এরপর driveToken() null ফেরে, ব্যানার
       দেখায়, আর কোনো পথই মরা টোকেন আবার ব্যবহার করে না। */
    if (typeof FirebaseSync.clearGoogleAccessToken === 'function') FirebaseSync.clearGoogleAccessToken();
    else if (testDriveToken) testDriveToken = null;
  }
  // (1) নীরব refresh — ফোনের নেটিভ প্লাগইন।
  if (expired && typeof FirebaseSync.refreshDriveToken === 'function') {
    try {
      const tok = await FirebaseSync.refreshDriveToken();
      if (tok) { markDriveTokenFlag(); return true; }
    } catch (re) { /* নিচে নীরব ওয়েব / interactive পথে যাওয়া হবে */ }
  }
  // (1b) নীরব re-auth — PC/ওয়েব (prompt:'none'); ফোনে null ফেরে।
  if (expired) {
    const stok = await trySilentDriveReauth();
    if (stok) { markGoogleLogin(true); markDriveTokenFlag(); return true; }
    if (!interactive) return false;
  }
  if (!interactive) return false;
  // (2) interactive re-auth — টোকেন থাকলেও জোর করে (re-consent)।
  try {
    let tok = null;
    if (testReauthImpl) tok = await testReauthImpl();
    else if (FirebaseSync.reauthGoogleForDrive) tok = await FirebaseSync.reauthGoogleForDrive();
    else return false;
    // redirect ফ্লো শুরু হয়েছে — পেজ Google-এর দিকে যাচ্ছে, এখানে
    // আর Drive কল চালানো যাবে না।
    if (tok && typeof tok === 'object' && tok.pendingRedirect) return false;
    if (tok) { markGoogleLogin(true); markDriveTokenFlag(); return true; }
    return false;
  } catch (re) {
    driveState.lastReauthError = re;
    return false;
  }
}
/* bridge এররের আসল কোড+সময় একসঙ্গে রাখা — bridgeStatusText() সেটা
   দেখায়, এমনকি টোকেন না থাকলেও (F5)। */
/* v2.7.0 — তাজা Drive টোকেন পাওয়া গেল (যে পথেই): পুরনো
   "মেয়াদোত্তীর্ণ" অবস্থা তৎক্ষণাৎ মোছা হয় — নইলে আবার সাইন-ইন
   করেও একই লাল নোটিফিকেশন/ব্যানার থেকে যেত (ব্যবহারকারীর
   রিপোর্ট, 10 Dec 2026: সাইন-ইনের পরেও একই expired নোটিফিকেশন)।
   ব্যানার setBridgeError(null)-এর ভেতরেই লুকানো হয়
   (renderBridgeBanner)। কলার তারপর জোর করে একবার আসল Drive চক্র
   চালায় — নতুন টোকেন আসলেই খারাপ হলে সেই চক্রই আবার এরর
   দেখাবে, তাই ভুল করে লুকানো হয় না। */
function clearStaleDriveError() {
  driveState.lastReauthError = null;
  setBridgeError(null);
}
function setBridgeError(e) {
  bridgeState.lastError = e || null;
  bridgeState.lastErrorAt = e ? new Date().toISOString() : null;
  /* v2.5.8 (item 43) — অটো চক্রের পর render() ডাকা হয় না, তাই
     মেয়াদোত্তীর্ণের ব্যানার এখানেই তৎক্ষণাৎ দেখানো/লুকানো হয় —
     নইলে 401-এর ব্যানার পরের নেভিগেশন পর্যন্ত অদৃশ্য থাকত। */
  renderBridgeBanner();
}
function bridgeErrorSuffix() {
  if (!bridgeState.lastError) return '';
  const e = bridgeState.lastError;
  return ' (' + driveErrorText(e) + ')' +
    (bridgeState.lastErrorAt ? ' · ' + new Date(bridgeState.lastErrorAt).toLocaleString() : '');
}
/* v2.5.8 (item 43) — Drive টোকেন মেয়াদোত্তীর্ণের স্থায়ী ব্যানার:
   স্বয়ংক্রিয় চক্র 401-এ ব্যর্থ হলে আগে শুধু Settings-এর লাইনে
   লেখা থাকত (ব্যবহারকারী দেখতেন না — কমান্ড জমে যেত)। এখন
   শেষ এরর টোকেন-মেয়াদোত্তীর্ণ হলে সব ভিউয়ের ওপরে ব্যানার থাকে —
   যতক্ষণ না চক্র সফল হয় (setBridgeError(null)) বা আবার সাইন-ইন
   হয়। শুধু টোকেন না থাকলে (বুটের পর) নয় — সেটা not-linked অবস্থা,
   মেয়াদোত্তীর্ণ নয়। */
function bridgeTokenExpired() {
  const e = bridgeState.lastError;
  if (!e) return false;
  if (DriveUpdater && typeof DriveUpdater.isTokenExpiredError === 'function') return DriveUpdater.isTokenExpiredError(e);
  return e.code === 'drive-token-expired' || Number(e.status) === 401;
}
function renderBridgeBanner() {
  const el = document.getElementById('bridgeBanner'); if (!el) return;
  if (!bridgeTokenExpired()) { el.classList.add('hidden'); el.innerHTML = ''; return; }
  el.classList.remove('hidden');
  el.innerHTML = '<span>' + esc(t('bridge.bannerExpired')) + '</span>' +
    '<button class="btn sm" data-act="bridgeReauthBanner">' + esc(t('bridge.bannerReauth')) + '</button>';
}
/* প্ল্যাটফর্ম অনুযায়ী সৎ বিবরণ (F2): ফোনে state.json মাত্র, স্ক্রিনশট
   নয়; PC-তে দুটোই। */
function bridgeDescText() {
  return isElectronForBridge() ? t('bridge.desc') : t('bridge.descPhone');
}
function driveAutoEnabled() {
  /* v2.4.6: Google লিংক না থাকলে কখনো ON নয় — সেটিং true থাকলেও নয়। */
  return !!driveToken() && db.settings.driveAutoBackup !== false;
}
/* দৈনিক রিপোর্ট / কম-ব্যালেন্স সতর্কতা চালু কি না (v2.4.6, সিঙ্কড সেটিং;
   পুরনো ডাটায় কী নেই = চালু — এটাই আগের আচরণ)। */
function dailyReportEnabled() { return !db || !db.settings || db.settings.dailyReportEnabled !== false; }
function lowBalanceAlertsEnabled() { return !db || !db.settings || db.settings.lowBalanceAlertsEnabled !== false; }
/* v2.4.3 — আধুনিক ON/OFF সুইচ: ট্র্যাক + স্লাইডিং নব। অবস্থা তিনভাবে
   বোঝা যায় — নবের জায়গা (ডানে = চালু, বামে = বন্ধ), রং (সবুজ = চালু,
   ধূসর = বন্ধ) আর লেখা (চালু/ON বা বন্ধ/OFF)। শুধু চেহারা — হ্যান্ডলার
   আর সেটিংসের চাবি আগের মতোই; টগল করলে commit() পুরো ভিউ আবার
   আঁকে, তাই সুইচের অবস্থাও সেখানেই আপডেট হয়। */
function switchHtml(on, id, act, disabled) {
  return `<button class="switch${on ? ' on' : ''}" id="${id}" data-act="${act}" role="switch" aria-checked="${on ? 'true' : 'false'}"${disabled ? ' disabled' : ''}><span class="sw-track"><span class="sw-knob"></span></span><span class="sw-text">${esc(t(on ? 'switch.on' : 'switch.off'))}</span></button>`;
}
function setSwitchState(btn, on) {
  if (!btn) return;
  btn.classList.toggle('on', !!on);
  btn.setAttribute('aria-checked', on ? 'true' : 'false');
  const tx = btn.querySelector('.sw-text'); if (tx) tx.textContent = t(on ? 'switch.on' : 'switch.off');
}
function driveLastBackupMs() {
  const v = db.settings.driveLastBackupAt;
  if (!v) return null;
  const n = new Date(v).getTime();
  return Number.isFinite(n) ? n : null;
}
function driveStatusText() {
  if (driveToken()) return t('drive.linked');
  if (wasGoogleLogin()) return t('drive.tokenGone');
  return t('drive.notLinked');
}
function driveLastBackupText() {
  const ms = driveLastBackupMs();
  if (!ms) return t('drive.never');
  return new Date(ms).toLocaleString();
}
async function refreshDriveSection() {
  const statusEl = $('#driveStatusLine'), lastEl = $('#driveLastLine'), foundEl = $('#driveFoundLine');
  if (!statusEl) return;
  statusEl.textContent = driveStatusText();
  if (lastEl) lastEl.textContent = driveLastBackupText();
  /* v2.4.6: টোকেন পরে এলে/গেলে সুইচের অবস্থা + disabled-ও তাজা হয় —
     শুধু render()-এর সময় বসানো disabled চিরকাল আটকে থাকত না। */
  const ab = $('#driveAutoBtn'); if (ab) { setSwitchState(ab, driveAutoEnabled()); ab.disabled = !driveToken(); }
  if (!driveToken()) {
    driveState.found = null;
    if (foundEl) foundEl.textContent = wasGoogleLogin() ? t('drive.tokenGone') : t('drive.notLinkedHint');
    return;
  }
  const client = driveClient();
  if (!client) return;
  if (foundEl) foundEl.textContent = t('drive.checking');
  try {
    const found = await client.findBackup();
    driveState.found = found;
    driveState.lastError = null;
    if (foundEl) {
      foundEl.textContent = found
        ? t('drive.foundBackup') + ': ' + found.name + ' · ' + new Date(found.modifiedTime).toLocaleString()
        : t('drive.noBackupFound');
    }
  } catch (e) {
    driveState.lastError = e;
    if (foundEl) foundEl.textContent = DriveUpdater.isTokenExpiredError(e) ? t('drive.tokenExpired') : t('drive.backupFailed') + ': ' + driveErrorText(e);
  }
}
/* v2.4.2 (F6) — "Drive অনুমতি দেখুন": টোকেনে কোন Drive স্কোপ আছে
   Google-এর tokeninfo থেকে দেখায় — টোকেন আর কোথাও পাঠানো হয় না,
   লগেও লেখা হয় না। insufficientPermissions (স্কোপ নেই) নাকি
   accessNotConfigured (Drive API বন্ধ) — এই দুই সন্দেহের ফারাক
   এখানেই ধরা পড়ে: স্কোপ দুটো থাকলে টোকেন ঠিক আছে, সমস্যা API
   চালু না থাকায়; স্কোপ না থাকলে আবার consent দিতে হবে।
   v2.4.4 — 'need' তালিকায় পুরো Drive স্কোপও আছে
   (DriveUpdater.DRIVE_SCOPES_NEEDED: appdata + file + drive) —
   পুরনো টোকেনে নতুন স্কোপ নিজে থেকে আসে না, তাই না থাকলে
   driveState.scopeMissing-এ রেখে Bridge অংশে দেখানো হয়
   (bridge.scopeMissing + "Google আবার লিংক করুন" বোতাম) — একবার
   আবার লিংক করলেই নতুন স্কোপসহ টোকেন আসে। */
async function checkDrivePermissionNow() {
  const line = $('#drivePermLine');
  if (!driveToken()) {
    if (line) line.textContent = t('drive.notLinkedHint');
    toast(t('drive.notLinkedHint'), true);
    return false;
  }
  const client = driveClient();
  if (!client || typeof client.checkTokenScopes !== 'function') return false;
  if (line) line.textContent = t('drive.permChecking');
  try {
    const r = await client.checkTokenScopes();
    const scopes = Array.isArray(r.scopes) ? r.scopes : [];
    const need = (DriveUpdater && Array.isArray(DriveUpdater.DRIVE_SCOPES_NEEDED) && DriveUpdater.DRIVE_SCOPES_NEEDED.length)
      ? DriveUpdater.DRIVE_SCOPES_NEEDED
      : ['https://www.googleapis.com/auth/drive.appdata', 'https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive'];
    const short = s => String(s).replace('https://www.googleapis.com/auth/', '');
    const missing = need.filter(s => !scopes.includes(s));
    const granted = scopes.length ? scopes.map(short).join(', ') : t('drive.permNone');
    driveState.scopeMissing = missing.length ? missing : null;
    if (line) {
      line.textContent = missing.length
        ? t('drive.permMissing').replace('{missing}', missing.map(short).join(', ')).replace('{scopes}', granted)
        : t('drive.permOk').replace('{scopes}', granted);
    }
    if (missing.length) audit('drive.permMissing', missing.map(short).join(', '));
    if (view === 'settings') refreshBridgeLines();
    return missing.length === 0;
  } catch (e) {
    const text = t('drive.permFailed') + ': ' + driveErrorText(e);
    if (line) line.textContent = text;
    toast(text, true);
    return false;
  }
}
/* v2.4.4 — Bridge অংশের স্কোপ-লাইন: পুরো Drive স্কোপ না থাকলে
   কমান্ড পড়া যাবে না — সেটা এখানেই বলা হয় + আবার লিংক করার
   বোতাম দেখানো হয়। স্কোপ ঠিক থাকলে লাইনটি লুকানো থাকে। */
function refreshBridgeScopeLine() {
  const line = $('#bridgeScopeLine'), row = $('#bridgeRelinkRow');
  if (!line) return;
  const missing = driveState.scopeMissing;
  if (!missing || !missing.length) { line.style.display = 'none'; if (row) row.style.display = 'none'; return; }
  const short = s => String(s).replace('https://www.googleapis.com/auth/', '');
  line.textContent = t('bridge.scopeMissing').replace('{missing}', missing.map(short).join(', '));
  line.style.display = '';
  if (row) row.style.display = '';
}
/* v2.4.4 — Google আবার লিংক করা (নতুন Drive স্কোপ পেতে): এক চাপে
   re-auth চেষ্টা হয়, তারপর অনুমতি আবার দেখা হয়। টোকেন পেয়েও
   স্কোপ না এলে (consent-এ Drive অনুমতি না দিলে) লাইনটি থেকেই যায়। */
async function relinkGoogleForDriveScope() {
  const ok = await ensureDriveToken({ interactive: true });
  if (!ok) {
    const re = driveState.lastReauthError;
    toast(re ? (t('bridge.reauthFailed') + ': ' + (re.code ? '[' + re.code + '] ' : '') + (re.message || '')) : t('bridge.notLoggedIn'), true);
    return false;
  }
  await checkDrivePermissionNow();
  if (view === 'settings') refreshBridgeLines();
  return true;
}
async function driveBackupNow(opts) {
  const silent = !!(opts && opts.silent);
  if (!DriveUpdater) return false;
  if (!driveToken()) await ensureDriveToken();
  if (!driveToken()) { if (!silent) toast(t('drive.notLinkedHint'), true); return false; }
  const client = driveClient();
  /* v2.4.2 (F2/F3): auth ব্যর্থতায় (401 / insufficientPermissions)
     একবার পুনরুদ্ধার করে আবার চেষ্টা করা হয় — নীরব ব্যাকআপে
     (silent) শুধু নীরব refresh, পপ-আপ/consent কখনো নয়। */
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const envelope = await makeEnvelopeWeb(db);
      await client.uploadBackup(envelope);
      db.settings.driveLastBackupAt = new Date().toISOString();
      await Store.save(db);
      driveState.lastError = null;
      if (!silent) toast(t('drive.backupDone'));
      if (view === 'settings') { const l = $('#driveLastLine'); if (l) l.textContent = driveLastBackupText(); refreshDriveSection(); }
      return true;
    } catch (e) {
      if (attempt === 0 && await tryRecoverDriveAuth(e, !silent)) continue;
      driveState.lastError = e;
      if (!silent) toast(DriveUpdater.isTokenExpiredError(e) ? t('drive.tokenExpired') : t('drive.backupFailed') + ': ' + driveErrorText(e), true);
      if (view === 'settings') refreshDriveSection();
      return false;
    }
  }
  return false;
}
async function maybeAutoDriveBackup() {
  if (!DriveUpdater || !db) return false;
  if (!DriveUpdater.shouldAutoBackup({ hasToken: !!driveToken(), autoEnabled: driveAutoEnabled(), lastBackupMs: driveLastBackupMs() })) return false;
  return driveBackupNow({ silent: true });
}
/* ---------- Drive bridge "Mumax-কে দেখাও" (v2.3.0 Phase 3b — D1) ----------
   শুধু বোতাম চাপলে (on tap) — কখনো স্বয়ংক্রিয় নয়, কখনো সিঙ্কের সঙ্গে
   নয়, কখনো ব্যাকগ্রাউন্ডে নয়। এক চাপে ব্যবহারকারীর নিজের Drive-এর
   দৃশ্যমান "CM Software" ফোল্ডারে যায়:
   1. state.json — বর্তমান view, সংস্করণ, নিরাপদ সেটিংস, ফান্ডের সারাংশ,
      প্রতি কাস্টমারের ব্যালেন্স, সিঙ্কের অবস্থা, সাম্প্রতিক অডিট, সময়।
      DriveUpdater.buildBridgeState() বানায় — whitelist + sanitizer +
      assertNoSecrets, তাই গোপন কিছু কখনো ঢুকতে পারে না।
   2. screen.png (শুধু PC) — main-এর screen:capture (MCP get_screen_image-এর
      একই capturePage পথ) দিয়ে বর্তমান উইন্ডোর স্ক্রিনশট।
   ফান্ড এখানে শুধু পড়া হয় (সারাংশের জন্য) — কখনো বদলানো হয় না।
   v2.4.1 (F1/F2/F3/F5):
   - ফোনের ট্যাপ আর pcOnly এররে থামে না (RC1) — ফোনে শুধু state.json
     লেখা হয়, স্ক্রিনশট ছাড়া।
   - টোকেন না থাকলে চাপ দিলেই F1 re-auth চলে (PC-তে তাজা Google পপ-আপ,
     ফোনে নেটিভ consent) — এক চাপেই ঠিক কাজটা হয়, dead-end এরর নয়।
     Re-auth ব্যর্থ হলে আসল কোড+বার্তা দেখানো হয়।
   - state.json এখন screen.png-এর আগে ওঠে (F3); স্ক্রিনশট ব্যর্থ হলেও
     state.json-এর লেখা থাকে (best-effort স্ক্রিনশট — নোটসহ জানানো হয়)।
   - 401 এলে bridge-এর নিজের বার্তা (bridge.tokenExpired — "আবার চেষ্টা
     করুন", ব্যাকআপের কথা নয়)। */
function bridgeLineText() {
  const at = db && db.settings ? db.settings.bridgeLastShownAt : null;
  if (!at) return t('bridge.lastShown') + ': ' + t('bridge.never');
  return t('bridge.lastShown') + ': ' + new Date(at).toLocaleString();
}
function dataUrlToBytes(dataUrl) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
async function buildBridgeStateText() {
  let auditEntries = [];
  try { if (Audit) auditEntries = await Audit.list(20); } catch (e) { auditEntries = []; }
  const st = Sync.getStatus(db, syncAdapter, syncing, lastSyncError ? { message: lastSyncError, at: lastSyncErrorAt } : null);
  const f = C.fundSummary(db);
  const customers = db.customers.map(c => {
    const s = C.customerSummary(db, c);
    return { code: c.code || '', name: c.name || '', page: c.page || '', remaining: s.remaining, status: s.status, dueBdt: s.dueBdt };
  });
  /* v2.5.5 — additional profit (DERIVED from Completed orders) in the bridge snapshot. */
  const ps = C.profitSummary(db);
  const profit = {
    total: ps.total, count: ps.count,
    entries: ps.entries.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 20).map(p => ({
      customer: custName(p.customerId), date: p.date || '', amount: +p.amount || 0
    }))
  };
  return JSON.stringify(DriveUpdater.buildBridgeState({
    version: DriveUpdater ? DriveUpdater.APP_VERSION : '',
    view,
    settings: db.settings,
    fund: f,
    customers,
    sync: { state: st.state, pending: st.pending, lastSyncAt: st.lastSyncAt || null, online: !!st.online, error: lastSyncError || null, errorAt: lastSyncErrorAt || null, appendOnlyConflicts: st.appendOnlyConflicts || 0 },
    audit: auditEntries,
    profit
  }), null, 2);
}
async function showMumaxNow() {
  if (bridgeState.busy) return false;
  if (!DriveUpdater) { toast(t('bridge.failed'), true); return false; }
  /* F1: টোকেন না থাকলে চাপ দিলেই আবার Google সাইন-ইন (PC-তে পপ-আপ,
     ফোনে consent) — তারপর লেখা চলবে। এক চাপেই ঠিক কাজটা হয়। */
  if (!driveToken()) {
    const recovered = await ensureDriveToken();
    if (!recovered) {
      const re = driveState.lastReauthError;
      setBridgeError(re || Object.assign(new Error('not-logged-in'), { code: 'not-logged-in' }));
      if (re) toast(t('bridge.reauthFailed') + ': ' + (re.code ? '[' + re.code + '] ' : '') + (re.message || ''), true);
      else toast(t('bridge.notLoggedIn'), true);
      if (view === 'settings') refreshBridgeLines();
      return false;
    }
  }
  bridgeState.busy = true;
  bridgeState.busySince = new Date().toISOString();
  toast(t('bridge.uploading'));
  try {
    /* v2.4.2 (F2/F3): auth ব্যর্থতায় (401 / insufficientPermissions)
       একবার পুনরুদ্ধার করে আবার চেষ্টা করা হয়। */
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const stateText = await buildBridgeStateText();
        const client = driveClient();
        if (!client) throw new Error('Drive unavailable');
        let result;
        const onPc = isElectronForBridge();
        if (onPc) {
          const shot = await window.api.screen.capture();
          if (!shot || !shot.ok || !shot.dataUrl) throw new Error(t('bridge.noShot'));
          const pngBytes = dataUrlToBytes(shot.dataUrl);
          if (!pngBytes) throw new Error(t('bridge.noShot'));
          result = await client.showMumax({ screenPng: pngBytes, stateJson: stateText });
        } else {
          /* F2: ফোনে স্ক্রিনশট নেই — শুধু state.json লেখা হয়। */
          result = await client.showMumax({ stateJson: stateText });
        }
        db.settings.bridgeLastShownAt = new Date().toISOString();
        await Store.save(db);
        setBridgeError(null);
        audit('bridge-show', onPc
          ? 'Mumax-কে দেখাও — screen.png + state.json → Drive "CM Software"'
          : 'Mumax-কে দেখাও (ফোন) — state.json → Drive "CM Software"');
        if (!onPc) toast(t('bridge.donePhone'));
        else if (result && result.screenError) toast(t('bridge.done') + ' ' + t('bridge.screenNote'));
        else toast(t('bridge.done'));
        if (view === 'settings') { const l = $('#bridgeLine'); if (l) l.textContent = bridgeLineText(); refreshBridgeLines(); }
        return true;
      } catch (e) {
        if (attempt === 0 && await tryRecoverDriveAuth(e, true)) continue;
        throw e;
      }
    }
    return false; // কখনো পৌঁছায় না — লুপ সবসময় return/throw করে
  } catch (e) {
    setBridgeError(e);
    toast(DriveUpdater.isTokenExpiredError(e) ? t('bridge.tokenExpired') : t('bridge.failed') + ': ' + driveErrorText(e), true);
    if (view === 'settings') { const l = $('#bridgeLine'); if (l) l.textContent = bridgeLineText(); refreshBridgeLines(); }
    return false;
  } finally {
    bridgeState.busy = false;
    bridgeState.busySince = null;
  }
}
/* ---------- Drive bridge — দ্বিমুখী কমান্ড (v2.4.0) ----------
   Mumax "CM Software" Drive ফোল্ডারে cmd-<id>.json ফাইল লেখে;
   অ্যাপ (খোলা থাকলে, Google লিংক থাকলে) সিঙ্ক-চক্রে (runIntervalCheck
   — আলাদা আগ্রাসী টাইমার নয়) সেগুলো পড়ে, কঠোর যাচাই করে চালায়,
   cmd-<id>.result.json ফাইলে ফল লেখে, তারপর কমান্ড ফাইলটি মুছে
   ফেলে। একই id কখনো দুইবার চলে না — db.settings.bridgeExecutedIds-এ
   (সর্বশেষ ২০০টি, রিস্টার্টেও থাকে, সিঙ্কও হয়) মনে রাখা হয়।
   Google লিংক না থাকলে কোনো কমান্ড চলে না, কিছুই লেখা হয় না।
   প্রতিটি কমান্ড (পাওয়া / চলা / বাতিল / ডুপ্লিকেট-বাদ) কেন্দ্রীয়
   audit() দিয়ে Activity log-এ যায়। state.json একই চক্রে নিজে
   থেকেও তাজা হয় (ডিফল্ট ON — Settings-এ বন্ধ করা যায়); screen.png
   আগের মতোই শুধু "Mumax-কে দেখাও" চাপলে যায়। বিস্তারিত:
   DRIVE-BRIDGE.md। */
function bridgeAutoRefreshEnabled() {
  if (!db || !db.settings) return true;
  return BridgeCmd ? BridgeCmd.isAutoRefreshEnabled(db.settings) : (db.settings.bridgeAutoRefresh !== false);
}
function bridgeExecutedIds() {
  if (!db || !db.settings || !BridgeCmd) return [];
  return BridgeCmd.loadExecutedIds(db.settings);
}
function bridgeStatusText() {
  /* F5: সত্যি অবস্থা দেখানো — Google লগইন ছিল কিন্তু টোকেন নেই
     (সেশন restore/রিস্টার্ট) তখন "লিংক হয়নি" নয়, tokenGone; আর
     শেষ এররের কোড+সময় টোকেন না থাকলেও লুকানো হয় না।
     v2.4.4: শেষ চক্রের ফলও এখানেই — কখন, কী হয়েছিল (ok /
     not-linked / busy / error / unavailable) — এক ট্যাপে ঠিক
     কেন কিছু চলেনি, তা দেখা যায়। স্কোপ না থাকলে সেটাও জানানো হয়। */
  let suffix = '';
  if (bridgeState.lastCycleAt) {
    const when = new Date(bridgeState.lastCycleAt).toLocaleString();
    const reason = bridgeState.lastCycleReason || '';
    const reasonText = t('bridge.cycleReason.' + reason) !== ('bridge.cycleReason.' + reason)
      ? t('bridge.cycleReason.' + reason)
      : reason;
    suffix = ' · ' + t('bridge.lastCycle').replace('{when}', when).replace('{reason}', reasonText);
  }
  if (driveState.scopeMissing && driveState.scopeMissing.length) {
    suffix += ' · ' + t('bridge.scopeMissingShort');
  }
  if (!driveToken()) {
    let base = wasGoogleLogin() ? t('drive.tokenGone') : t('drive.notLinked');
    if (bridgeState.lastError) base += ' — ' + t('bridge.error') + bridgeErrorSuffix();
    return base + suffix;
  }
  if (bridgeState.lastError) return t('bridge.error') + bridgeErrorSuffix() + suffix;
  return t('bridge.ready') + suffix;
}
function bridgeRefreshText() {
  const at = db && db.settings ? db.settings.bridgeLastStateAt : null;
  if (!at) return t('bridge.never');
  return new Date(at).toLocaleString();
}
function bridgeLastCommandText() {
  const c = db && db.settings ? db.settings.bridgeLastCommand : null;
  if (!c || !c.id) return t('bridge.noCommands');
  const when = c.at ? new Date(c.at).toLocaleString() : '';
  return c.id + ' · ' + c.kind + ' · ' + when + (c.ok ? ' ✔' : ' ✘' + (c.error ? ' ' + c.error : ''));
}
function refreshBridgeLines() {
  const s = $('#bridgeStatusLine'); if (s) s.textContent = bridgeStatusText();
  const r = $('#bridgeRefreshLine'); if (r) r.textContent = bridgeRefreshText();
  const c = $('#bridgeCmdLine'); if (c) c.textContent = bridgeLastCommandText();
  const b = $('#bridgeAutoBtn'); if (b) { setSwitchState(b, bridgeAutoRefreshEnabled() && !!driveToken()); b.disabled = !driveToken(); }
  refreshBridgeAutoOffLine();
  refreshBridgeScopeLine();
}
/* v2.4.2 (F4) — auto-refresh OFF থাকলে তার ফল + শেষ কবে বন্ধ করা
   হয়েছিল (অডিট থেকে) দেখানো হয়, আর এক চাপে আবার চালু করার
   বোতাম। সংরক্ষিত false কখনো চুপচাপ বদলানো হয় না — ব্যবহারকারী
   নিজে বন্ধ করে থাকতে পারেন। সংযোগ এখনো একবারও সফল না হলে
   (bridgeLastStateAt ও bridgeLastShownAt — দুটোই খালি) সেটাও জানানো
   হয়। */
async function refreshBridgeAutoOffLine() {
  const line = $('#bridgeAutoOffLine'), row = $('#bridgeAutoOnRow');
  if (!line) return;
  const off = !bridgeAutoRefreshEnabled();
  if (!off) { line.style.display = 'none'; if (row) row.style.display = 'none'; return; }
  const neverSucceeded = !(db && db.settings && (db.settings.bridgeLastStateAt || db.settings.bridgeLastShownAt));
  let when = '';
  try {
    if (Audit) {
      const entries = await Audit.list(100);
      const hit = (entries || []).find(en => en && en.action === 'settings.change' && String(en.summary || '').indexOf('Drive bridge auto-refresh OFF') >= 0);
      if (hit && hit.ts) when = new Date(hit.ts).toLocaleString();
    }
  } catch (e) { /* অডিট না পেলে শুধু সময় ছাড়াই দেখানো হয় */ }
  line.textContent = t('bridge.autoRefreshOff') +
    (when ? ' ' + t('bridge.autoRefreshOffSince').replace('{when}', when) : '') +
    (neverSucceeded ? ' ' + t('bridge.autoRefreshNeverSucceeded') : '');
  line.style.display = '';
  if (row) row.style.display = '';
}
function setBridgeLastCommand(id, kind, ok, error) {
  if (!db || !db.settings) return;
  db.settings.bridgeLastCommand = { id: String(id || ''), kind: String(kind || ''), at: new Date().toISOString(), ok: !!ok, error: error || '' };
  Store.save(db).catch(() => {});
  updateBridgeHeader();
  if (view === 'settings') refreshBridgeLines();
}
/* state.json শুধু (স্ক্রিনশট ছাড়া) তাজা করে লেখা — auto-refresh
   আর get_state কমান্ড, দুটোই এই একই পথে যায়। টোকেন না থাকলে F1
   re-auth চেষ্টা করা হয় (interactive চাইলে — স্বয়ংক্রিয় চক্রে
   পপ-আপ খোলা হয় না); তবুও না পেলে false — কিন্তু স্ট্যাটাস লাইনে
   সেটা দেখিয়ে দেওয়া হয়, চুপচাপ নয় (F6)। */
async function refreshBridgeStateFile(opts) {
  const silent = !!(opts && opts.silent);
  if (!DriveUpdater || !BridgeCmd) return false;
  if (!driveToken()) {
    /* v2.7.0 — টোকেন শুধু নেই: প্রথমে নীরব refresh চেষ্টা (পপ-আপ
       নয়); তারপরও না থাকলে কলারের interactive পথ। */
    if (!(await trySilentDriveRefresh())) await ensureDriveToken({ interactive: !!(opts && opts.interactive) });
    if (!driveToken()) { if (view === 'settings') refreshBridgeLines(); return false; }
  }
  /* v2.4.2 (F2/F3): auth ব্যর্থতায় একবার পুনরুদ্ধার করে আবার চেষ্টা। */
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const stateText = await buildBridgeStateText();
      const client = driveClient();
      if (!client) return false;
      const folder = await client.ensureBridgeFolder();
      await client.uploadBridgeFile(folder.id, DriveUpdater.BRIDGE_STATE_NAME, 'application/json', stateText);
      db.settings.bridgeLastStateAt = new Date().toISOString();
      await Store.save(db);
      setBridgeError(null);
      updateBridgeHeader();
      if (view === 'settings') refreshBridgeLines();
      return true;
    } catch (e) {
      if (attempt === 0 && await tryRecoverDriveAuth(e, !!(opts && opts.interactive))) continue;
      setBridgeError(e);
      if (!silent) toast(DriveUpdater.isTokenExpiredError(e) ? t('bridge.tokenExpired') : t('bridge.failed') + ': ' + driveErrorText(e), true);
      return false;
    }
  }
  return false;
}
/* v2.4.1 (F6) — প্রথম bridge চক্র: বুট/লগইনের অল্প পরেই (ডিফল্ট
   ৬০ সেকেন্ড — BRIDGE_FIRST_CYCLE_MS), ২ ঘণ্টার ইন্টারভালের প্রথম
   টিকের অপেক্ষায় নয়। টোকেন তখনো না থাকলে চক্রটি not-linked হয়ে
   স্ট্যাটাস লাইনে দেখায়; পরের চক্র ইন্টারভালেই চলবে। এক বুটে
   একবারই চলে; delayMs দিলে (টেস্ট/F1) সেই দেরিতে চলে। */
function scheduleFirstBridgeCycle(delayMs, force) {
  try {
    /* v2.7.0 — force=true হলে আগের টাইমার/চলা-চক্র আর no-op নয়:
       তাজা টোকেন পাওয়ার পর যাচাই-চক্র জোর করে আবার বসানো হয়। */
    if (!force && (firstBridgeCycleDone || firstBridgeCycleTimer)) return;
    if (firstBridgeCycleTimer) { clearTimeout(firstBridgeCycleTimer); firstBridgeCycleTimer = null; }
    if (force) firstBridgeCycleDone = false;
    const delay = (typeof delayMs === 'number') ? delayMs : (testFirstBridgeDelayMs != null ? testFirstBridgeDelayMs : BRIDGE_FIRST_CYCLE_MS);
    firstBridgeCycleTimer = setTimeout(async () => {
      firstBridgeCycleTimer = null;
      firstBridgeCycleDone = true;
      if (!db) return;
      try { await runBridgeCycle({ manual: false }); } catch (e) { /* চক্র নিজেই অডিট করে */ }
    }, delay);
  } catch (e) { /* টাইমার না বসলে মূল অ্যাপ থামবে না */ }
}
function bridgeDeps(extra) {
  return {
    Core: C,
    SpendImport,
    CampaignModel: Model,
    resolveSpendCustomer: (dbArg, args) => BridgeCmd.resolveSpendCustomerByPage(dbArg, args, { SpendImport }),
    nowISO: new Date().toISOString(),
    ...(extra || {})
  };
}
async function writeBridgeResult(client, folderId, id, ok, payload) {
  const content = JSON.stringify(BridgeCmd.buildResult(id, ok, payload), null, 2);
  return client.uploadResultFile(folderId, BridgeCmd.resultFileName(id), content);
}
/* কমান্ড ফাইল মুছে ফেলা (চালানোর পর)। মুছতে না পারলে ফাইলটি
   থেকে যায় — পরের চক্রে executed-id স্মৃতি ডুপ্লিকেট ধরে আবার
   চালাবে না, শুধু ফল আবার লিখে মুছতে চেষ্টা করবে। */
async function consumeBridgeCommand(client, fileId) {
  try { await client.deleteFile(fileId); return true; }
  catch (e) {
    /* v2.7.5 — 404 = ফাইল ইতিমধ্যে মোছা (PC + ফোন দুটোই একই
       queue দেখে; অন্য ডিভাইস আগে মুছে ফেলেছে)। এটা ব্যর্থতা
       নয় — cycleFailed অডিট/শব্দ নয়, queue-ও আটকায় না। */
    const msg = driveErrorText(e);
    if (Number(e && e.status) === 404 || /404|notFound|File not found/i.test(msg)) return true;
    audit('bridge.cycleFailed', 'command file could not be deleted — ' + msg); return false;
  }
}
/* একটা কমান্ড ফাইল: ডাউনলোড → যাচাই → (ডুপ্লিকেট হলে বাদ) →
   চালানো → ফল লেখা → মুছে ফেলা। ফেরত: 'executed' | 'rejected' |
   'duplicate' | 'error'। কখনো throw করে না — ব্যর্থতা ফল ফাইলে
   (error কোড) আর অডিটে যায়, অ্যাপ কখনো crash করে না। */
async function processBridgeCommandFile(client, folderId, file) {
  const nameId = BridgeCmd.commandIdFromFileName(file.name);
  let text;
  try {
    text = await client.downloadCommandFile(file.id);
  } catch (e) {
    audit('bridge.cycleFailed', (nameId || file.name) + ': download failed — ' + driveErrorText(e));
    return 'error';
  }
  const parsed = BridgeCmd.parseCommandFile(text);
  if (!parsed.ok) {
    const rid = (parsed.command && typeof parsed.command.id === 'string' && parsed.command.id) || nameId || 'unknown';
    const kind = (parsed.command && parsed.command.kind) || '';
    try { await writeBridgeResult(client, folderId, rid, false, { code: parsed.error, message: parsed.message || '' }); }
    catch (e) { return 'error'; } /* ফল লেখা যায়নি — ফাইল রেখে দেওয়া হলো, পরের চক্রে আবার হবে */
    audit('bridge.rejected', rid + (kind ? ' (' + kind + ')' : '') + ': ' + parsed.error);
    setBridgeLastCommand(rid, kind || '?', false, parsed.error);
    await consumeBridgeCommand(client, file.id);
    return 'rejected';
  }
  const cmd = parsed.command;
  /* ফাইলের নামের id আর body-র id না মিললে কখনো চালানো হয় না। */
  if (nameId && nameId !== cmd.id) {
    try { await writeBridgeResult(client, folderId, cmd.id, false, { code: 'id-mismatch', message: 'file name id "' + nameId + '" does not match body id "' + cmd.id + '"' }); }
    catch (e) { return 'error'; }
    audit('bridge.rejected', cmd.id + ' (' + cmd.kind + '): id-mismatch');
    setBridgeLastCommand(cmd.id, cmd.kind, false, 'id-mismatch');
    await consumeBridgeCommand(client, file.id);
    return 'rejected';
  }
  if (bridgeExecutedIds().includes(cmd.id)) {
    try { await writeBridgeResult(client, folderId, cmd.id, true, { duplicate: true, note: 'already executed' }); }
    catch (e) { return 'error'; }
    audit('bridge.duplicate', cmd.id + ' (' + cmd.kind + ') — already executed, skipped');
    setBridgeLastCommand(cmd.id, cmd.kind, true, null);
    await consumeBridgeCommand(client, file.id);
    return 'duplicate';
  }
  /* v2.8.1 single-executor claim: PC + phone polling the same
     Drive folder must not both execute. Firestore transaction
     claim (sync-firebase claimBridgeCommand); the loser leaves the
     command file untouched — the owner writes the result and
     deletes it. Fail OPEN on claim error / no adapter / no device
     id: the bridge must keep working exactly as before, and dual
     execution is sync-safe now (deterministic idempotency). */
  if (syncAdapter && syncAdapter.claimBridgeCommand && ownDeviceId()) {
    try {
      const claim = await syncAdapter.claimBridgeCommand(cmd.id, ownDeviceId());
      if (claim && claim.claimed === false) {
        audit('bridge.claimedElsewhere', cmd.id + ' (' + cmd.kind + ') — claimed by another device at ' + (claim.claimedAt || '?') + ', skipped here');
        return 'claimed';
      }
      if (claim && claim.takeover) audit('bridge.claimTakeover', cmd.id + ' (' + cmd.kind + ') — stale claim taken over');
    } catch (e) {
      audit('bridge.claimFailed', cmd.id + ' (' + cmd.kind + ') — claim failed, executing anyway: ' + ((e && e.message) || e));
    }
  }
  let out;
  /* v2.8.6 (research C6): snapshot before executing — executors mutate
     db in place, so a throw mid-command must roll back the partial
     mutation instead of persisting it via setBridgeLastCommand. */
  const bridgeSnapshot = JSON.parse(JSON.stringify(db));
  try {
    let migrationFirestoreSeeded = false;
    if (cmd.kind === 'migration_apply') {
      const preview = Model.migrationPreview(db, {
        stage: cmd.args.stage, migrationId: cmd.args.migrationId,
        expectedCustomerCount: cmd.args.expectedCustomerCount,
        expectedCampaignCount: cmd.args.expectedCampaignCount,
        reason: cmd.args.reason, actor: { type: 'mumax', deviceId: ownDeviceId(), deviceName: 'drive-bridge' },
        approvedBy: 'user'
      });
      if (!preview.ok) {
        const e = new Error('migration preview failed: ' + (preview.error || 'unknown'));
        e.code = preview.error || 'migration-preview-failed';
        throw e;
      }
      await seedMigrationFirestore(preview, cmd.id);
      migrationFirestoreSeeded = true;
    }
    out = BridgeCmd.executeCommand(db, cmd, bridgeDeps({ migrationFirestoreSeeded }));
  } catch (e) {
    db = bridgeSnapshot; /* rollback: nothing from this command persists */
    const code = (e && e.code) || 'execution-failed';
    try { await writeBridgeResult(client, folderId, cmd.id, false, { code, message: (e && e.message) || '' }); }
    catch (e2) { return 'error'; }
    audit('bridge.rejected', cmd.id + ' (' + cmd.kind + '): ' + code);
    /* Record the id too: if consuming the file fails, the rejected
       command must not run again next cycle. */
    if (db.settings) db.settings.bridgeExecutedIds = BridgeCmd.recordExecutedId(bridgeExecutedIds(), cmd.id);
    setBridgeLastCommand(cmd.id, cmd.kind, false, code);
    await consumeBridgeCommand(client, file.id);
    return 'rejected';
  }
  /* বদল চুপচাপ সংরক্ষণ (টোস্ট নয়, রি-রেন্ডার নয়) + সিঙ্কের
     জন্য outbox-এ তোলা — commit()-এর মতোই, শুধু নীরবে। */
  if (out.changed) {
    for (const ch of (out.outbox || [])) Sync.markChanged(db, ch.type, ch.id);
    /* v2.5.0 — মোছার কমান্ডের tombstone: Sync.markDeleted দিয়ে
       সিঙ্কে তোলা হয় — নইলে মোছা রেকর্ড অন্য ডিভাইসে থেকে যেত।
       (হাতে মোছার অ্যাকশনগুলো আগের মতোই নিজে markDeleted ডাকে।) */
    for (const tb of (out.tombstones || [])) Sync.markDeleted(db, tb.type, tb.id);
    /* v2.6.0 (alarm) — bridge-এ status Completed হলে অ্যালার্ম
       অটো-বাতিল; মুছে ফেলা transaction-এর OS শিডিউলও বাতিল।
       v2.7.0 — Carry Forward-ও শেষ স্ট্যাটাস: অ্যালার্ম একইভাবে
       বাতিল (bridge-এর executor নিজেই held credit সাজায়)। */
    if (Alarm) {
      for (const ch of (out.outbox || [])) {
        if (ch.type !== 'tx') continue;
        const btx = db.tx.find(x => x.id === ch.id);
        if (btx && btx.status === 'Completed' && Alarm.applyCompleted(btx)) {
          Alarm.cancel(btx.id).catch(() => {});
          audit('alarm.cancel', custName(btx.customerId) + ' — Completed (bridge)');
        } else if (btx && btx.status === 'Carry Forward' && btx.alarm && btx.alarm.enabled === true) {
          btx.alarm.enabled = false;
          Alarm.cancel(btx.id).catch(() => {});
          audit('alarm.cancel', custName(btx.customerId) + ' — Carry Forward (bridge)');
        }
      }
      for (const tb of (out.tombstones || [])) {
        if (tb.type === 'tx') Alarm.cancel(tb.id).catch(() => {});
      }
    }
    if (db.settings) db.settings._updatedAt = new Date().toISOString();
    await Store.save(db).catch(() => {});
    scheduleSync();
  }
  /* id আগেই মনে রাখা হয় — ফল লিখতে গিয়ে ব্যর্থ হলেও পরের চক্রে
     এটা ডুপ্লিকেট-বাদ হবে, আবার চলবে না। */
  db.settings.bridgeExecutedIds = BridgeCmd.recordExecutedId(bridgeExecutedIds(), cmd.id);
  await Store.save(db).catch(() => {});
  if (cmd.kind === 'get_state') await refreshBridgeStateFile({ silent: true });
  try { await writeBridgeResult(client, folderId, cmd.id, true, out.result); }
  catch (e) {
    audit('bridge.cycleFailed', cmd.id + ': result write failed — ' + driveErrorText(e));
    return 'error';
  }
  audit('bridge.executed', cmd.id + ' (' + cmd.kind + ')' + (out.result && out.result.duplicate ? ' — duplicate spend, no change' : ''));
  setBridgeLastCommand(cmd.id, cmd.kind, true, null);
  await consumeBridgeCommand(client, file.id);
  return 'executed';
}
/* v2.4.4 — চক্র বাদ গেলে সেটা দৃশ্যমান করা: প্রতিটি early return-এ
   শেষ চক্রের সময়+কারণ বসে (bridgeStatusText-এ দেখায়) আর Activity
   log-এ 'bridge.cycleSkipped' অডিট হয় — "Ready" লেখা থাকলেও
   আসলে কিছু না চলা আর চুপচাপ থাকে না। */
function noteCycleSkipped(reason, detail) {
  bridgeState.lastCycleAt = new Date().toISOString();
  bridgeState.lastCycleReason = reason;
  audit('bridge.cycleSkipped', reason + (detail ? ' — ' + detail : ''));
  if (view === 'settings') refreshBridgeLines();
}
/* একটা সম্মিলিত bridge চক্র: কমান্ড দেখা + (টগল ON থাকলে)
   state.json তাজা করা। অ্যাপ খোলা + Google লিংক থাকলেই চলে।
   টোকেন না থাকলে F1: হাতে চাপলে (manual) re-auth চেষ্টা হয়; স্বয়ংক্রিয়
   চক্রে পপ-আপ খোলা হয় না — তখন { ok:false, reason:'not-linked' } ফেরে,
   কিন্তু স্ট্যাটাস লাইনে সেটা দেখিয়ে দেওয়া হয় (F6 — আর চুপচাপ নয়)।
   হাতে চাপলে (manual) কলার টোস্ট দেখায়।
   v2.4.4 — busy watchdog: busy ৩ মিনিটের বেশি আটকে থাকলে (আগের
   চক্র crash/আটকে গেছে) পরের চক্র জোর করে ছেড়ে দেয় + অডিট করে। */
async function runBridgeCycle(opts) {
  if (!db || !BridgeCmd || !DriveUpdater) { noteCycleSkipped('unavailable'); return { ok: false, reason: 'unavailable' }; }
  /* v2.5.7 (item 22) — টোকেন না থাকলে: হাতে চাপলে (manual) একবার
     re-auth চেষ্টা হয় — কিন্তু পপ-আপ খোলার আগে কলার (checkBridge
     অ্যাকশন) পরিষ্কার ভাষায় জানিয়ে অনুমতি নেয়; স্বয়ংক্রিয় চক্রে
     (manual নয়) interactive:false, তাই পপ-আপ কখনো খোলে না — শুধু
     not-linked ফেরে। */
  if (!driveToken()) {
    /* v2.7.0 — টোকেন শুধু নেই: প্রথমে নীরব refresh চেষ্টা (পপ-আপ
       নয়); তারপরও না থাকলে কলারের interactive পথ (manual হলে)। */
    if (!(await trySilentDriveRefresh())) await ensureDriveToken({ interactive: !!(opts && opts.manual) });
  }
  if (!driveToken()) {
    const re = driveState.lastReauthError;
    noteCycleSkipped('not-linked', re ? ((re.code || '') + (re.message ? ' — ' + re.message : '')) : '');
    return { ok: false, reason: 'not-linked', error: re ? ((re.code || '') + (re.message ? ' — ' + re.message : '')) : '' };
  }
  if (bridgeState.busy) {
    const sinceMs = bridgeState.busySince ? (Date.now() - new Date(bridgeState.busySince).getTime()) : 0;
    if (bridgeState.busySince && sinceMs > BRIDGE_BUSY_WATCHDOG_MS) {
      audit('bridge.busyReset', 'busy flag held for ' + Math.round(sinceMs / 1000) + 's (since ' + bridgeState.busySince + ') — force-reset by watchdog');
      bridgeState.busy = false;
      bridgeState.busySince = null;
    } else {
      noteCycleSkipped('busy');
      return { ok: false, reason: 'busy' };
    }
  }
  bridgeState.busy = true;
  bridgeState.busySince = new Date().toISOString();
  try {
    /* v2.4.2 (F2/F3): auth ব্যর্থতায় (401 / insufficientPermissions)
       একবার পুনরুদ্ধার করে পুরো চক্র আবার চালানো হয় — হাতে চাপলে
       (manual) পপ-আপ/consent চলতে পারে, স্বয়ংক্রিয় চক্রে শুধু নীরব
       refresh। চলা কমান্ড executed-id স্মৃতিতে থাকে, তাই আবার
       চালানো চক্রে সেগুলো ডুপ্লিকেট-বাদ হয় — দুইবার চলে না। */
    for (let attempt = 0; attempt < 2; attempt++) {
      const summary = { received: 0, executed: 0, rejected: 0, duplicates: 0, claimed: 0, errors: 0, refreshed: false };
      const cycleBeforeFp = C.dbFingerprint(db);
      try {
        const client = driveClient();
        if (!client) return { ok: false, reason: 'unavailable' };
        const folder = await client.ensureBridgeFolder();
        const files = await client.listCommandFiles(folder.id);
        for (const f of files) {
          const r = await processBridgeCommandFile(client, folder.id, f);
          summary.received++;
          if (r === 'executed') summary.executed++;
          else if (r === 'rejected') summary.rejected++;
          else if (r === 'duplicate') summary.duplicates++;
          else if (r === 'claimed') summary.claimed++;
          else summary.errors++;
        }
        if (bridgeAutoRefreshEnabled()) summary.refreshed = await refreshBridgeStateFile({ silent: true });
        setBridgeError(null);
        bridgeState.lastCycleAt = new Date().toISOString();
        bridgeState.lastCycleReason = 'ok';
        if (view === 'settings') refreshBridgeLines();
        /* v2.5.7 (smoke found) — চক্রে কমান্ড চললে (খরচ/স্ট্যাটাস
           বদলালে) চলতি ভিউটাও নতুন করে দেখানো হয়, নইলে পর্দায় পুরনো
           সংখ্যাই থেকে যায় (যেমন Completed-এর নীল বার দেখা যেত না)।
           মোডাল খোলা থাকলে (ফর্ম ভরছেন) রি-রেন্ডার নয় — পরের
           নেভিগেশনে নতুন তথ্য আসবে। */
        /* v2.7.5 — শুধু ডাটা আসলে বদলালেই render (duplicate/
           get_state-এ নয়), আর modal খোলা থাকলে পিছিয়ে যায়। */
        if (summary.executed > 0 && C.dbFingerprint(db) !== cycleBeforeFp) backgroundRender();
        return { ok: true, ...summary };
      } catch (e) {
        if (attempt === 0 && await tryRecoverDriveAuth(e, !!(opts && opts.manual))) continue;
        throw e;
      }
    }
    return { ok: false, reason: 'error', error: 'unreachable' }; // কখনো পৌঁছায় না
  } catch (e) {
    setBridgeError(e);
    bridgeState.lastCycleAt = new Date().toISOString();
    bridgeState.lastCycleReason = 'error';
    audit('bridge.cycleFailed', driveErrorText(e));
    if (view === 'settings') refreshBridgeLines();
    return { ok: false, reason: 'error', error: driveErrorText(e) };
  } finally {
    bridgeState.busy = false;
    bridgeState.busySince = null;
  }
}
async function driveRestoreFromDrive() {
  if (!DriveUpdater) return;
  if (!driveToken()) await ensureDriveToken();
  if (!driveToken()) { toast(t('drive.notLinkedHint'), true); return; }
  const client = driveClient();
  /* v2.4.2 (F2/F3): auth ব্যর্থতায় একবার পুনরুদ্ধার করে আবার চেষ্টা। */
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      toast(t('drive.checking'));
      const found = await client.findBackup();
      if (!found) { toast(t('drive.noBackupFound'), true); return; }
      const text = await client.downloadBackup(found.id);
      const o = await parseEnvelopeWeb(text);
      // doRestore-এর ভেতরেই নিশ্চিতকরণ (কত কাস্টমার/লেনদেন আসছে) হয় —
      // এখানে দ্বিতীয়বার জিজ্ঞেস করা হয় না।
      await doRestore({ ok: true, data: o.data, createdAt: o.createdAt }, 'Drive: ' + found.name);
      return;
    } catch (e) {
      if (attempt === 0 && await tryRecoverDriveAuth(e, true)) continue;
      toast(DriveUpdater.isTokenExpiredError(e) ? t('drive.tokenExpired') : t('drive.restoreFailed') + ': ' + driveErrorText(e), true);
      return;
    }
  }
}
/* ---------- আপডেটার (GitHub Releases) ---------- */
function updaterPlatform() {
  return isElectron() ? 'electron' : (window.Capacitor ? 'capacitor' : 'web');
}
function updaterResultHtml() {
  switch (updaterState.status) {
    case 'checking': return esc(t('upd.checking'));
    case 'uptodate': {
      /* v2.8.1: current > latest PUBLISHED (e.g. installed 2.8.0,
         GitHub latest still 2.7.5) is not "latest (v2.7.5)" — say so. */
      const cur = DriveUpdater ? DriveUpdater.APP_VERSION : '';
      const cmp = (DriveUpdater && DriveUpdater.compareVersions && updaterState.latest)
        ? DriveUpdater.compareVersions(cur, updaterState.latest) : 0;
      if (cmp > 0) return esc(t('upd.newerThanPublished').replace('{v}', updaterState.latest));
      return esc(t('upd.upToDate')) + (updaterState.latest ? ' (v' + esc(updaterState.latest) + ')' : '');
    }
    case 'available': return '<b>' + esc(t('upd.available')) + ' — v' + esc(updaterState.latest || '') + '</b>' +
      (updaterState.notes ? '<br><small class="muted" style="white-space:pre-wrap">' + esc(t('upd.releaseNotes')) + ': ' + esc(updaterState.notes) + '</small>' : '') +
      /* v2.5.2 — নতুন সংস্করণ আছে কিন্তু এই ডিভাইসের ইনস্টলার ফাইল
         নেই (যেমন রিলিজে .apk নেই): ডাউনলোড বোতাম দেখায় না, তাই
         কারণটা এখানেই জানিয়ে দেওয়া হয় — নইলে "আপডেট আছে" দেখে
         বোতাম না পেয়ে ব্যবহারকারী আটকে যেত। */
      (updaterState.asset ? '' : (updaterState.releasesPageUrl ? '<br><small class="muted">' + esc(t('upd.noAssetButPage')) + '</small>' : '<br><small class="muted">' + esc(t('upd.noAsset')) + '</small>'));
    case 'failed': {
      /* v2.4.4 — ব্যর্থতার কারণ অনুযায়ী হিন্ট: rate-limit মানে রিপো
         ঠিক আছে, GitHub শুধু এই নেটওয়ার্ক থেকে অনুরোধ সীমিত করছে;
         not-found মানে রিলিজ পাওয়া যায়নি; বাকিগুলোতে সাধারণ হিন্ট।
         "রিপো প্রাইভেট হতে পারে" লেখাটা ভুল ছিল — রিপো পাবলিক। */
      const hint = updaterState.error === 'rate-limit' ? t('upd.failedRateLimit')
        : updaterState.error === 'not-found' ? t('upd.failedNotFound')
        : t('upd.failedHint');
      return esc(t('upd.failed')) + (updaterState.error ? ' (' + esc(updaterState.error) + (updaterState.message ? ': ' + esc(updaterState.message) : '') + ')' : '') + '<br><small class="muted">' + esc(hint) + '</small>';
    }
    default: return '';
  }
}
/* v2.5.7 (items 1+24) — লঞ্চের পর একবার স্বয়ংক্রিয় আপডেট চেক
   (নীরব): নতুন সংস্করণ থাকলেই শুধু টোস্ট জানায়; আপ-টু-ডেট বা
   ব্যর্থ হলে কিছু বলে না (Settings-এ গেলে অবস্থা দেখা যায়)।
   ডাউনলোড/ইনস্টল কখনো নিজে থেকে হয় না। */
let autoUpdateTimer = null, autoUpdateDone = false;
function scheduleAutoUpdateCheck() {
  if (autoUpdateDone) return;
  autoUpdateDone = true;
  /* v2.8.6 (W): also re-check periodically while the app stays open. */
  setInterval(() => { checkUpdate().then(() => { if (updaterState.status === 'available') toast(t('upd.availableToast').replace('{v}', updaterState.latest || '')); }).catch(() => {}); }, 6 * 60 * 60 * 1000);
  try {
    autoUpdateTimer = setTimeout(async () => {
      if (!DriveUpdater) return;
      try {
        await checkUpdate();
        if (updaterState.status === 'available') toast(t('upd.availableToast').replace('{v}', updaterState.latest || ''));
      } catch (e) { /* নীরব — Settings-এ গেলে অবস্থা দেখা যাবে */ }
    }, 30 * 1000);
  } catch (e) { /* ignore */ }
}
async function checkUpdate() {
  if (!DriveUpdater) return;
  const prevDownloadedPath = updaterState.downloadedPath || null; /* v2.8.6 (W) re-check keeps Run Installer */
  updaterState = { status: 'checking', latest: null, notes: '', asset: null, downloadedPath: prevDownloadedPath, error: '', downloading: false, dlReceived: 0, dlTotal: 0, releasesPageUrl: '', tagName: '', checkedAt: '' };
  if (view === 'settings') render();
  const r = await DriveUpdater.checkForUpdate({
    fetchImpl: testUpdaterFetch || fetch,
    currentVersion: DriveUpdater.APP_VERSION,
    apiUrl: testUpdaterApiUrl || undefined
  });
  /* v2.5.5 — চেকের সময় + রিলিজ পাতার লিংক মনে রাখা হয়: API/fallback
     যেভাবেই ট্যাগ পাওয়া যাক, ডাউনলোডের একটা পথ সবসময় থাকে (রিলিজ
     পাতা ব্রাউজারে খুলে APK-তে ট্যাপ)। checkedAt সেটিংসে দেখায়। */
  const checkedAt = new Date().toISOString();
  const releasesPageUrl = (r && r.ok && r.releasesPageUrl) ? String(r.releasesPageUrl)
    : (r && r.ok && r.tagName && DriveUpdater.releasesTagUrl) ? DriveUpdater.releasesTagUrl(r.tagName)
    : (DriveUpdater ? DriveUpdater.RELEASES_PAGE_URL : '');
  const tagName = (r && r.ok && r.tagName) ? String(r.tagName) : '';
  if (!r.ok) {
    updaterState = { status: 'failed', latest: null, notes: '', asset: null, downloadedPath: prevDownloadedPath, error: String(r.error || ''), message: String(r.message || ''), downloading: false, dlReceived: 0, dlTotal: 0, releasesPageUrl, tagName, checkedAt };
  } else if (r.available) {
    /* v2.8.6: a previously downloaded installer for an OLDER version
       is stale — never offer Run Installer for it. */
    const keepDl = prevDownloadedPath && String(prevDownloadedPath).includes(String(r.latest || '')) ? prevDownloadedPath : null;
    updaterState = { status: 'available', latest: r.latest, notes: r.notes || '', asset: DriveUpdater.pickUpdateAsset(r, updaterPlatform()), downloadedPath: keepDl, error: '', downloading: false, dlReceived: 0, dlTotal: 0, releasesPageUrl, tagName, checkedAt };
  } else {
    updaterState = { status: 'uptodate', latest: r.latest, notes: r.notes || '', asset: null, downloadedPath: null, error: '', downloading: false, dlReceived: 0, dlTotal: 0, releasesPageUrl, tagName, checkedAt };
  }
  if (view === 'settings') render();
}
async function downloadUpdate() {
  if (!DriveUpdater || updaterState.status !== 'available' || updaterState.downloading) return; /* v2.8.6 (W) double-click guard */
  const asset = updaterState.asset;
  if (!asset) { toast(t('upd.noAsset'), true); return; }
  toast(t('upd.downloading'));
  try {
    if (isElectron() && window.api.updater) {
      /* v2.5.1 — PC: main-এর ডাউনলোড প্রগ্রেস দেখানো হয় (নিচের
         onUpdaterProgress দেখুন — Settings-এর প্রগ্রেস বার তাজা করে)। */
      updaterState.downloading = true; updaterState.dlReceived = 0; updaterState.dlTotal = 0;
      if (window.api.updater.onProgress && !updaterProgressHooked) {
        updaterProgressHooked = true;
        window.api.updater.onProgress(p => onUpdaterProgress(p));
      }
      if (view === 'settings') render();
      const r = await window.api.updater.download(asset.url, asset.name);
      updaterState.downloading = false;
      if (!r.ok) throw new Error(r.error || 'download failed');
      updaterState.downloadedPath = r.path;
    } else if (window.Capacitor) {
      /* v2.5.5 — ফোন: সরাসরি APK (binary) URL-এ নয় — রিলিজ ট্যাগের
         পাতাটা (HTML) ব্রাউজারে খোলা হয়। binary URL-এ WebView নিজে
         নেভিগেট করে ব্রাউজার ইনটেন্ট নাও ফায়ার করতে পারে (ব্যবহারকারী
         কখনো ব্রাউজারেই পৌঁছায় না — v2.5.4-এর অভিযোগ); HTML পাতায়
         নেভিগেট করলে Capacitor-এর shouldOverrideUrlLoading →
         bridge.launchIntent → ACTION_VIEW ইনটেন্ট → সিস্টেম ব্রাউজার
         খোলে (github.com allowNavigation-এ নেই)। পাতায় APK-তে ট্যাপ
         করলে ব্রাউজারের DownloadManager ডাউনলোড করে (ব্রাউজারেই
         প্রগ্রেস দেখায়)। নতুন প্লাগইন/নেটিভ কোড লাগে না —
         @capacitor/browser ইনস্টল নেই, আর window.open('_blank') চলে না
         (Capacitor-এর WebChromeClient-এ onCreateWindow নেই)।
         Android কখনো নীরবে ইনস্টল করে না — ডাউনলোড করা ফাইলে
         ট্যাপ করে সিস্টেম ইনস্টলারে নিশ্চিত করতেই হয়। */
      toast(t('upd.openingBrowser'));
      const pageUrl = updaterState.releasesPageUrl || (DriveUpdater && DriveUpdater.releasesTagUrl ? DriveUpdater.releasesTagUrl(updaterState.tagName) : '') || (asset && asset.url) || '';
      updaterState.downloadedPath = 'browser:' + (updaterState.tagName || asset.name);
      window.location.assign(pageUrl);
      toast(t('upd.browserDownloading'));
      if (view === 'settings') render();
      return;
    } else {
      // শুধু সাধারণ ওয়েব (শিপ করা প্ল্যাটফর্ম নয় — PC/ফোনের বাইরে):
      // আগের মতো blob ডাউনলোড। ফোনের পথ এখানে আর আসে না।
      const fetchImpl = testUpdaterFetch || fetch;
      const res = await fetchImpl(asset.url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = asset.name; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
      updaterState.downloadedPath = 'Downloads/' + asset.name;
    }
    toast(t('upd.downloaded'));
    if (view === 'settings') render();
  } catch (e) {
    updaterState.downloading = false;
    toast(t('upd.downloadFailed') + (e.message ? ': ' + e.message : ''), true);
  }
}
/* v2.5.1 — PC ডাউনলোড প্রগ্রেস: main 'updater:progress' পাঠায়
   (received বাইট + total বাইট, total না জানা গেলে 0)। Settings-এর
   প্রগ্রেস বার থাকলে সেটা সরাসরি তাজা করা হয় — পুরো render() নয়,
   কারণ প্রগ্রেস ইভেন্ট ঘনঘন আসে। */
function onUpdaterProgress(p) {
  if (!p) return;
  updaterState.dlReceived = Number(p.received) || 0;
  updaterState.dlTotal = Number(p.total) || 0;
  const bar = document.getElementById('updProgress');
  if (bar) {
    if (updaterState.dlTotal > 0) { bar.max = updaterState.dlTotal; bar.value = updaterState.dlReceived; }
    else { bar.removeAttribute('value'); }
  }
  const txt = document.getElementById('updProgressTxt');
  if (txt) {
    txt.textContent = updaterState.dlTotal > 0
      ? t('upd.downloading') + ' ' + Math.floor(updaterState.dlReceived / updaterState.dlTotal * 100) + '%'
      : t('upd.downloading');
  }
}
/* v2.5.5 — রিলিজ পাতা ব্রাউজারে খোলা (চেক ব্যর্থ হলেও / asset না
   থাকলেও ডাউনলোডের পথ): ফোনে location.assign (HTML নেভিগেশন →
   ব্রাউজার ইনটেন্ট), PC-তে main-এর openExternal (শুধু github.com),
   সাধারণ ওয়েবে window.open। */
async function openReleasesPage() {
  const url = updaterState.releasesPageUrl || (DriveUpdater ? DriveUpdater.RELEASES_PAGE_URL : '');
  if (!url) { toast(t('upd.noAsset'), true); return; }
  toast(t('upd.openingBrowser'));
  try {
    if (window.Capacitor) { window.location.assign(url); }
    else if (isElectron() && window.api.openExternal) { const r = await window.api.openExternal(url); if (!r || !r.ok) throw new Error((r && r.error) || 'open failed'); }
    else if (typeof window !== 'undefined' && window.open) { window.open(url, '_blank'); }
    toast(t('upd.browserDownloading'));
  } catch (e) {
    toast(t('upd.openFailed') + (e && e.message ? ': ' + e.message : ''), true);
  }
}
async function runDownloadedUpdate() {
  if (!updaterState.downloadedPath) return;
  if (isElectron() && window.api.updater) {
    /* v2.5.1 — ইনস্টলার চালু হলে অ্যাপ বন্ধ হয় (main-এ spawn-তারপর-quit) —
       তাই আগেই জানিয়ে দেওয়া হয়, নইলে অ্যাপ হঠাৎ বন্ধ দেখে ঘাবড়ে যাবে। */
    toast(t('upd.installerStarting'));
    const r = await window.api.updater.open(updaterState.downloadedPath);
    if (!r.ok) toast(t('upd.openFailed') + (r.error ? ': ' + r.error : ''), true);
  } else {
    toast(t('upd.manualFile') + ': ' + updaterState.downloadedPath);
  }
}

/* ---------- ড্যাশবোর্ড ---------- */
function donut(parts) {
  const total = parts.reduce((s, p) => s + p.v, 0);
  if (!total) return '<div class="muted">' + esc(t('common.noData')) + '</div>';
  let acc = 0; const stops = parts.map(p => { const a = acc / total * 100; acc += p.v; return `${p.c} ${a}% ${acc / total * 100}%`; });
  return `<div class="donut"><div style="width:130px;height:130px;border-radius:50%;background:conic-gradient(${stops.join(',')});display:grid;place-items:center"><div style="width:78px;height:78px;border-radius:50%;background:var(--card);display:grid;place-items:center;font-weight:800;font-size:20px">${total}</div></div>
  <div class="list" style="flex:1">${parts.map(p => `<div class="it"><span><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${p.c};margin-right:7px"></i>${p.l}</span><b>${p.v}</b></div>`).join('')}</div></div>`;
}
function statusDonutParts() {
  const st = { Running: 0, Paused: 0, Completed: 0, Pending: 0, Due: 0, 'Carry Forward': 0, Archived: 0 };
  db.tx.forEach(tx => { const k = K(tx); const life = Model ? Model.lifecycleOf(tx) : '';
    if (life === 'Archived') st.Archived++;
    else if (k.status === 'Due') st.Due++;
    else if (tx.lifecycleStatus === 'Paused' && tx.status !== 'Pending') st.Paused++;
    else if (tx.status in st) st[tx.status]++;
    else st.Running++; });
  return { st, parts: [
    { l: t('dash.statusRunning'), v: st.Running, c: '#12a150' }, { l: t('status.Paused'), v: st.Paused, c: '#f59e0b' },
    { l: t('dash.statusCompleted'), v: st.Completed, c: '#6d63ff' }, { l: t('dash.statusPending'), v: st.Pending, c: '#d98a00' },
    { l: t('dash.statusDue'), v: st.Due, c: '#d92d20' }, { l: t('dash.statusCarryForward'), v: st['Carry Forward'], c: '#0f766e' },
    { l: t('status.Archived'), v: st.Archived, c: '#64748b' }] };
}
function viewDashboard(v, top) {
  /* v2.5.2 — "+ নতুন কাস্টমার" ড্যাশবোর্ড থেকে তোলা (Customers ভিউতে
     আছে; ফোনে FAB-ও সেখানে নতুন কাস্টমার দেয়)। */
  top.innerHTML = `<button class="btn" data-act="goTx">+ ${esc(t('tx.new'))}</button>`;
  const s = db.settings, f = C.fundSummary(db), all = C.profitOf(db, db.tx);
  /* v2.5.5 — Additional Profit (LIVE, derived): Completed অর্ডারের
     বাকি টাকা (প্রাপ্ত − ব্যবহৃত) নিজে থেকেই অতিরিক্ত লাভ — কোনো
     আলাদা হিসাব-শেষ ধাপ নেই, প্রত্যাশিত লাইনেরও দরকার নেই। Main
     Profit (মার্জিন) আলাদাই থাকে — এটা শুধু সম্পন্ন অর্ডারের বাকি টাকা। */
  const ps = C.profitSummary(db);
  const pc = C.profitCreditSummary(db);
  const psAll = ps.entries.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const sums = db.customers.map(c => ({ c, s: C.customerSummary(db, c) }));
  const campaignAlerts = Model ? Model.campaignAlertRows(db) : [];
  const dueUsd = campaignAlerts.filter(x => x.kind === 'due').reduce((a, x) => a + -x.remaining, 0);
  const unmatchedPending = (db.unmatchedExpenses || []).filter(x => x.status === 'pending');
  const identityConflicts = Model ? Model.identityConflicts(db) : [];
  /* v2.7.5 — Dashboard আর Fund পাতায় একই Need/Extra হিসাব:
     fundNeedExtra (customerRemaining − fund.remaining, যেখানে
     remaining = loaded − used − credit)। আগে Dashboard পুরনো
     loaded − মোট দেওয়া ডলার সূত্র ব্যবহার করত, তাই খরচ (Credit)/
     Additional Profit থাকলে দুই পাতায় দুই সংখ্যা দেখাত
     (ব্যবহারকারীর রিপোর্ট: Dashboard $20, Fund $24.91)। */
  const fne = C.fundNeedExtra(db);
  const fundDiff = fne.extra - fne.need;
  const fundState = fne.need > 0.005 ? 'needed' : fne.extra > 0.005 ? 'extra' : 'balanced';
  const st = statusDonutParts().st;
  const dues = campaignAlerts.filter(x => x.kind === 'due'); /* v2.8.6 (Q): gross campaign Due — count and amount, one basis */
  const recent = [...db.tx].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (+b.campaignNumber || 0) - (+a.campaignNumber || 0) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || String(b.id).localeCompare(String(a.id))).slice(0, 6); /* v2.8.6 (Q) same-date tie-breaker */
  const empty = !db.customers.length && !db.tx.length;
  /* v2.3.0 Phase 2 (Q4) — সকালের সারাংশ: আগের "Attention needed"
     কিউ-এরই বর্ধিত রূপ (Due / কম ব্যালেন্স / খরচ হয়নি / দ্রুত শেষ
     হচ্ছে — একটাই তালিকা, সবচেয়ে জরুরি আগে)। দ্বিতীয় কোনো তালিকা
     নেই — নিচের তিন-কলাম থেকে পুরনো alerts কার্ড তুলে দেওয়া হয়েছে। */
  const morn = Report.morningItems(db, C, C.todayISO());
  const mornReason = it => it.kind === 'due' ? t('status.Due') : it.kind === 'low' ? t('dash.lowBalance') : it.kind === 'pacing' ? t('dash.reasonPacing') : t('dash.reasonStalled');
  const mornAmt = it => it.kind === 'due' ? `<b class="neg">${usd(-it.s.remaining)}</b>` : it.kind === 'stalled' ? `<span class="muted">${fdate(it.detail)}</span>` : `<b>${usd(it.s.remaining)}</b>`;
  /* v2.5.8, item 36 — ড্যাশবোর্ড বিন্যাস: Morning Summary + Additional
     Profit পাশাপাশি দুই বক্স; Campaign Status পুরো চওড়া বক্স (একপাশে
     সামগ্রিক প্রোগ্রেস বার, ভেতরে আরও মেট্রিক্স)। */
  const morningCard = `<div class="card"><h3>${esc(t('dash.morningTitle'))}</h3>
    <p class="muted" style="margin-top:0">${esc(t('dash.morningSub'))} · ${fdate(C.todayISO())}</p>
    ${morn.length ? `<div class="list">${morn.slice(0, 12).map(it => `<div class="it"><span>${esc(it.c ? it.c.name : '')}${it.campaignLabel ? ' · ' + esc(it.campaignLabel) : ''} <small class="muted">${esc(mornReason(it))}</small></span><span>${mornAmt(it)} ${it.c && it.c.phone ? `<button class="btn wa sm" data-act="wa" data-id="${it.c.id}" ${it.tx ? `data-tx="${it.tx.id}"` : ''} data-kind="${it.kind === 'due' ? 'due' : it.kind === 'low' ? 'lowbalance' : ''}">${waIc()} WhatsApp</button>` : ''}</span></div>`).join('')}${morn.length > 12 ? `<div class="it"><span class="muted">${esc(t('dash.moreAlerts'))} ${morn.length - 12}</span><button class="btn sm" data-go="tx">${esc(t('dash.viewAllTx'))}</button></div>` : ''}</div>` : '<div class="muted">' + esc(t('dash.noAlerts')) + '</div>'}
    ${dues.length ? `<div class="muted" style="margin-top:10px">${esc(t('dash.collectFrom'))}: <b>${dues.map(x => esc(x.customer ? x.customer.name : '') + ' ' + esc(x.campaignNumber || '') + ' ' + usd(-x.remaining)).join(', ')}</b> · ${esc(t('dash.totalDue'))} ${usd(dueUsd)}</div>` : ''}
    <div class="row" style="margin-top:12px">${(typeof navigator !== 'undefined' && navigator.share) ? `<button class="linklike" data-act="shareMorning">${esc(t('dash.shareSummary'))}</button>` : `<button class="linklike" data-act="copyMorning">${esc(t('dash.copySummary'))}</button>`}</div></div>`;
  const profitCard = ps.count ? `<div class="card profit-bar"><div class="kpi-head"><h3 style="margin:0">${esc(t('settle.additionalProfitTitle'))}</h3><span class="profit-bar-total ${profitVisible ? '' : 'masked-val'}">${profitVisible ? usd(ps.total) : '•••'}</span><button class="eye-btn icon-only" data-act="toggleProfit" title="${esc(t(profitVisible ? 'settle.hideProfit' : 'settle.showProfit'))}" aria-label="${esc(t(profitVisible ? 'settle.hideProfit' : 'settle.showProfit'))}">${profitVisible ? ic('eyeOff') : ic('eye')}</button><button class="btn sm" data-act="toggleProfitDetails">${esc(t(profitExpanded ? 'settle.hideDetails' : 'settle.showDetails'))} ${ic(profitExpanded ? 'chevD' : 'chevR')}</button></div>
    ${profitExpanded ? `<div class="list" style="margin-top:10px"><div class="it"><span>${esc(t('settle.additionalProfit'))}</span><b class="${profitVisible ? '' : 'masked-val'}">${profitVisible ? usd(ps.total) : '•••'}</b></div><div class="it"><span>${esc(t('settle.appliedToFund'))}</span><b class="${profitVisible ? '' : 'masked-val'}">${profitVisible ? usd(pc.applied) : '•••'}</b></div><div class="it"><span>${esc(t('settle.outstandingCredit'))}</span><b class="${profitVisible ? '' : 'masked-val'}">${profitVisible ? usd(pc.outstanding) : '•••'}</b></div></div>
    ${psAll.length ? `<div class="list list-scroll" style="margin-top:8px">${psAll.map(p => `<div class="it"><span>${esc(custName(p.customerId))} <small class="muted">${fdate(p.date)}</small></span><b class="pos ${profitVisible ? '' : 'masked-val'}">${profitVisible ? usd(p.amount) : '•••'}</b></div>`).join('')}</div>` : ''}
    <div class="sub" style="margin-top:8px">${ps.count} ${esc(t('settle.completedOrders'))}</div>` : ''}</div>` : '';
  const totalTx = db.tx.length;
  const completedPct = totalTx ? Math.round(st.Completed / totalTx * 100) : 0;
  const activeCusts = sums.filter(x => ['Due', 'Pending', 'Active'].includes(x.s.status)).length;
  const statusCard = `<div class="card dash-status dash-donut" style="margin-bottom:14px"><h3>${esc(t('dash.statusTitle'))}</h3>
    <div class="status-flex"><div class="status-donut">${donut(statusDonutParts().parts)}</div>
    <div class="status-side"><div class="status-overall"><div class="row" style="justify-content:space-between"><span>${esc(t('dash.statusCompleted'))} ${st.Completed} / ${totalTx}</span><b>${completedPct}%</b></div><div class="pbar-wrap"><div class="pbar b"><i style="width:${completedPct}%"></i></div></div></div>
    <div class="status-metrics"><div class="status-metric"><small>${esc(t('rep.txCol'))}</small><b>${totalTx}</b></div><div class="status-metric"><small>${esc(t('dash.activeCustomers'))}</small><b>${activeCusts}</b></div><div class="status-metric"><small>${esc(t('status.Due'))}</small><b class="neg">${usd(dueUsd)}</b></div><div class="status-metric"><small>${esc(t('dash.statusDue'))} ${esc(t('rep.txCol'))}</small><b>${st.Due}</b></div></div>
    </div></div></div>`;
  v.innerHTML = `
  ${empty ? `<div class="card" style="margin-bottom:14px"><h3>${esc(t('dash.welcome'))}</h3><p class="muted" style="margin-top:0">${esc(t('dash.welcomeDesc'))}</p><div class="row"><button class="btn pri" data-act="newCust">+ ${esc(t('cust.new'))}</button><button class="btn" data-act="restoreFile">${esc(t('dash.restoreBackup'))}</button></div></div>` : ''}
  ${pageActions(`<button class="btn pri" data-act="goTx">+ ${esc(t('tx.new'))}</button>`)}
  ${unmatchedPending.length ? `<div class="alert bad" style="margin-bottom:14px"><b>${esc(t('p2.unmatched'))}:</b> ${unmatchedPending.length} ${esc(t('p2.unmatchedPending'))} · ${usd(unmatchedPending.reduce((a,x)=>a+Math.abs(+x.amountUsd||0),0))} <button class="btn sm" data-act="unmatchedReview">${esc(t('common.view'))}</button></div>` : ''}
  ${identityConflicts.length ? `<div class="alert bad" style="margin-bottom:14px"><b>${esc(t('p2.identityConflict'))}:</b> ${identityConflicts.map(x=>esc(x.type)).join(', ')}</div>` : ''}
  <!-- v2.8.6 (Q): Due/Low alerts live ONLY in Morning Summary (campaign grain) — no duplicate card. -->
  <div class="grid kpis">
    <div class="card kpi indigo"><small>${esc(t('dash.totalCollected'))}</small><b>${bdt(all.paid)}</b><div class="sub">${esc(txCountText(db.tx.length))}</div></div>
    <div class="card kpi"><small>${esc(t('dash.totalReceived'))}</small><b>${usd(all.dollars)}</b><div class="sub">${esc(t('dash.totalReceivedSub'))}</div></div>
    <!-- v2.5.6 — মোট Used + বাকি (sub): দেখানোর Used (usedShown) — Completed অর্ডারে পুরো প্রাপ্ত ডলার, তাই বাকি Transactions-এর Left-এর সঙ্গে মেলে। -->
    <div class="card kpi"><small>${esc(t('dash.totalUsed'))}</small><b>${usd(all.usedShown)}</b><div class="sub">${esc(t('dash.totalUsedSub'))} ${usd(all.dollars - all.usedShown)}</div></div>
    <div class="card kpi ${dueUsd > C.EPS ? 'bad' : 'ok'}"><small>${esc(t('dash.totalDue'))}</small><b>${usd(dueUsd)}</b><div class="sub">${dues.length} ${esc(t('dash.dueCampaigns'))}</div></div>
    <div class="card kpi ok margin-kpi"><div class="kpi-head"><small class="lbl-full">${esc(t('dash.margin'))}</small><small class="lbl-short">${esc(t('dash.marginShort'))}</small><button class="eye-btn icon-only" data-act="toggleMargin" title="${esc(t(marginVisible ? 'dash.hideMargin' : 'dash.showMargin'))}" aria-label="${esc(t(marginVisible ? 'dash.hideMargin' : 'dash.showMargin'))}">${marginVisible ? ic('eyeOff') : ic('eye')}</button></div><b class="${marginVisible ? '' : 'masked-val'}">${marginVisible ? bdt(all.margin) : '•••'}</b><div class="sub">${esc(t('dash.marginSub'))} ${marginVisible ? bdt(all.estProfit) : '•••'}</div></div>
  </div>
  ${ps.count ? `<div class="grid two eq" style="margin-bottom:14px">${morningCard}${profitCard}</div>` : `<div style="margin-bottom:14px">${morningCard}</div>`}
  ${statusCard}
  <div class="grid two" style="margin-bottom:14px">
    <div class="card dash-rate"><h3>${esc(t('dash.rateTitle'))}</h3>
      <div class="row" style="margin-top:4px"><div>${esc(t('dash.custRate'))} <b>${bdt(C.customerRate(s))}</b></div></div>
      <div class="row" style="margin-top:10px"><label class="muted" style="font-size:13px">${esc(t('dash.rateEditLabel'))} <input type="number" step="any" id="dashRate" value="${s.baseRate}" style="width:110px;min-height:36px;padding:6px 9px"></label><button class="btn sm" data-act="saveDashRate">${esc(t('common.save'))}</button></div>
      <div class="hint">${t('dash.rateHint')} ${esc(t('dash.rateWarn'))} <button class="linklike" data-go="settings">${esc(t('dash.rateSettingsLink'))}</button></div></div>
    <div class="card dash-fund"><h3>${esc(t('dash.fundTitle'))}</h3>
      <div class="list"><div class="it"><span>${esc(t('dash.fundLoaded'))}</span><b>${usd(f.loaded)}</b></div><div class="it"><span>${esc(t('dash.fundUsed'))}</span><b>${usd(f.used)}</b></div><div class="it"><span>${esc(t('dash.fundRemaining'))}</span><b>${usd(f.remaining)}</b></div>
      <div class="it"><span>${esc(t(fundState === 'extra' ? 'dash.fundExtra' : fundState === 'needed' ? 'dash.fundNeed' : 'dash.fundBalanced'))}</span><b class="${fundState === 'extra' ? 'pos' : fundState === 'needed' ? 'neg' : ''}">${usd(fundState === 'balanced' ? 0 : Math.abs(fundDiff))}</b></div></div>
      ${f.low ? `<button class="btn sm" data-go="fund" style="margin-top:10px">${esc(t('dash.fundLow'))}</button>` : ''}</div>
  </div>
  <div class="card"><h3>${esc(t('dash.recentTx'))}</h3>${recent.length ? `<div class="tablewrap recent-wrap" style="box-shadow:none"><table class="recent-table"><thead><tr><th class="name-col">${esc(t('common.name'))}</th><th class="date-col">${esc(t('common.date'))}</th><th>${esc(t('p2.campaign'))}</th><th class="trans-col">${esc(t('tx.transCol'))}</th><th class="page-col">${esc(t('common.page'))}</th><th class="r paid-col">${esc(t('cust.paid'))}</th><th class="r">${esc(t('tx.dollarsCol'))}</th><th class="r">${esc(t('tx.leftCol'))}</th><th class="status-col">${esc(t('common.status'))}</th><th></th></tr></thead><tbody>${recent.map(tx => { const k = K(tx); return `<tr><td class="name-col" title="${esc(custName(tx.customerId))}"><b>${esc(custName(tx.customerId))}</b></td><td class="date-col">${fdate(tx.date)}</td><td class="camp-col" title="${esc(campLabelCode(tx))}"><b>${esc(campCode(tx))}</b></td><td class="trans-col" title="${esc(t('tx.transTitle'))}">${txOrdinal(tx)}</td><td class="page-col" title="${esc(tx.page || '')}">${esc(truncWords(tx.page, 4))}</td><td class="r paid-col">${bdt(k.paid)}</td><td class="r">${usd(k.dollars)}</td><td class="r left-col ${negCls(k.remaining)}">${usd(k.remaining)}</td><td class="status-col">${settleBadge(tx, k)}</td><td class="act"><button class="btn sm" data-act="profile" data-id="${tx.customerId}">${ic('user')} ${esc(t('common.viewProfile'))}</button></td></tr>`; }).join('')}</tbody></table></div>
  <div class="phone-list">${recent.map(tx => { const k = K(tx); return `<div class="pr-row"><div class="pr-top"><div class="pr-name">${esc(custName(tx.customerId))} · ${esc(campLabel(tx))}</div><div class="pr-date">${fdate(tx.date)}</div></div><div class="pr-row2">${esc(truncWords(tx.page || '', 4))}</div><div class="pr-mid"><div class="pr-money"><b class="amt">${usd(k.remaining)}</b><small class="muted">${esc(t('tx.left'))}</small></div>${settleBadge(tx, k)}</div><div class="pr-actions"><button class="btn sm" data-act="profile" data-id="${tx.customerId}">${ic('user')} ${esc(t('common.viewProfile'))}</button>${tx.status !== 'Completed' && tx.status !== 'Carry Forward' && tx.lifecycleStatus !== 'Archived' ? `<button class="btn sm" data-act="addUse" data-id="${tx.id}">${esc(t('tx.addSpend'))}</button>` : ''}</div></div>`; }).join('')}</div>
  <div style="margin-top:12px"><button class="linklike" data-go="tx">${esc(t('dash.viewAllTx'))}</button></div>` : '<div class="muted">' + esc(t('dash.noTx')) + '</div>'}</div>`;
}

/* ---------- কাস্টমার ---------- */
function custRows() {
  const q = ui.cust.q.trim().toLowerCase();
  /* v2.5.8, item 29/37 — কাস্টমার লিস্ট সবসময় status sort-এ:
     Due → Pending → Active → Completed (নিচে); একই গ্রুপে
     Customer ID অনুযায়ী। */
  return applySort('cust', C.sortCustRows(db.customers.map(c => ({ c, s: C.customerActiveSummary(db, c) })).filter(x =>
    (!q || [x.c.name, x.c.page, x.c.phone, x.c.code, custCode(x.c), x.c.note, ...(C.waNumbersFor ? C.waNumbersFor(x.c).flatMap(n=>[n.raw,n.number,'+'+n.number]) : []), ...(db.tx.filter(tx=>tx.customerId===x.c.id).flatMap(tx=>[tx.campaignName,tx.campaignNumber,campCode(tx),tx.page,tx.country]))].some(val => String(val || '').toLowerCase().includes(q) || (q.replace(/[^0-9]/g,'').length>=6 && String(val||'').replace(/[^0-9]/g,'').includes(q.replace(/[^0-9]/g,''))))) &&
    (!ui.cust.status || x.s.status === ui.cust.status))),
    (x, key) => key === 'name' ? x.c.name : key === 'id' ? custCode(x.c) : key === 'count' ? x.s.count : key === 'paid' ? x.s.paid : key === 'received' ? x.s.received : key === 'used' ? x.s.usedShown : key === 'left' ? x.s.remaining : key === 'status' ? x.s.status : '');
}
function custTable() {
  const rows = custRows();
  if (!rows.length) return `<div class="empty">${db.customers.length ? esc(t('cust.emptySearch')) : esc(t('cust.emptyNone'))}${(ui.cust.q || ui.cust.status) ? `<div style="margin-top:12px"><button class="btn" data-act="clearCustSearch">${esc(t('common.clearFilter'))}</button></div>` : ''}</div>`;
  /* v2.8.1: Name first (sticky left), Page truncated, Paid wide,
     actions sticky right; sortable Name / Left / Status. */
  return `<table class="cust-table"><thead><tr>${sortTh('cust', 'name', t('common.name'), 'name-col')}${sortTh('cust', 'id', t('cust.id'))}<th class="page-col">${esc(t('common.page'))}</th><th>${esc(t('common.phone'))}</th>${sortTh('cust', 'count', t('cust.txCount'), 'r')}${sortTh('cust', 'paid', t('cust.paid'), 'r paid-col')}${sortTh('cust', 'received', t('cust.received'), 'r')}${sortTh('cust', 'used', t('cust.used'), 'r used-col')}${sortTh('cust', 'left', t('cust.remaining'), 'r')}${sortTh('cust', 'status', t('common.status'))}<th></th></tr></thead><tbody>
  ${rows.map(({ c, s }) => { const pages = [...new Set(db.tx.filter(tx=>tx.customerId===c.id).map(tx=>tx.page).filter(Boolean))].join(', ') || c.page || ''; return `<tr><td class="name-col" title="${esc(c.name)}"><b>${esc(c.name)}</b></td><td>${esc(custCode(c))}</td><td class="page-col" title="${esc(pages)}">${esc(truncWords(pages, 4))}</td><td>${esc(c.phone)}</td><td class="r">${s.count}</td><td class="r paid-col">${bdt(s.paid)}</td><td class="r">${usd(s.received)}</td><td class="r used-col">${usedCellHtml(s.usedShown, s.received, s.status === 'Completed')}</td><td class="r ${negCls(s.remaining)}">${usd(s.remaining)}</td><td>${badge(s.status)}</td>
  <td class="act cust-act">${latestNotedTx(c.id) ? `<button class="btn sm icon-only" data-act="viewNote" data-id="${latestNotedTx(c.id).id}" title="${esc(t('tx.viewNote'))}" aria-label="${esc(t('tx.viewNote'))}">${ic('note')}</button>` : '<span class="act-slot" aria-hidden="true"></span>'}<button class="btn sm icon-only" data-act="viewCustProofs" data-id="${c.id}" style="visibility:hidden" title="${esc(t('profile.proofs'))}">${ic('clip')} <span data-proof-for-cust="${c.id}"></span></button>${c.phone ? `<button class="btn wa sm icon-only" data-act="waWelcome" data-id="${c.id}" title="${esc(t('wa.welcomeBtn'))}" aria-label="${esc(t('wa.welcomeBtn'))}">${waIc()}</button>` : '<span class="act-slot" aria-hidden="true"></span>'}<button class="btn sm act-view" data-act="profile" data-id="${c.id}">${ic('eye')} ${esc(t('common.view'))}</button></td></tr>`; }).join('')}</tbody></table>`;
}
/* ফোনের কাস্টমার কার্ড (প্ল্যান §2.2): নাম + স্ট্যাটাস, পেইজ/ফোন,
   বড় বাকি $, প্রোগ্রেস বার + %, অ্যাকশন সর্বোচ্চ ৩টি/সারি।
   💵/⚖️ কাজ করে কাস্টমারের সবচেয়ে নতুন লেনদেনের ওপর। */
function latestTx(custId) {
  const list = db.tx.filter(x => x.customerId === custId).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return list[0] || null;
}
function latestNotedTx(custId) {
  const list = db.tx.filter(x => x.customerId === custId && String(x.note || '').trim()).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return list[0] || null;
}
function custCards() {
  const rows = custRows();
  if (!rows.length) return `<div class="empty">${db.customers.length ? esc(t('cust.emptySearch')) : esc(t('cust.emptyNone'))}${(ui.cust.q || ui.cust.status) ? `<div style="margin-top:12px"><button class="btn" data-act="clearCustSearch">${esc(t('common.clearFilter'))}</button></div>` : ''}</div>`;
  return rows.map(({ c, s }) => {
    const q = usedPct(s.usedShown, s.received, s.status === 'Completed');
    /* v2.5.8, item 28 — fully-Completed কাস্টমারের বার নীল 100%:
       active-only summary-তে received $0 বলে pct 0% হিসাব হতো। */
    const pct = s.status === 'Completed' ? 100 : (s.received > 0 ? Math.max(0, s.usedShown / s.received * 100) : 0);
    const lt = latestTx(c.id), nt = latestNotedTx(c.id);
    return `<article class="pcard${s.status === 'Completed' ? ' tx-completed' : ''}">
    <div class="pc-row1"><b class="pc-name">${esc(c.name)}</b><span class="pc-row1-right">${nt ? `<button class="icon-btn" data-act="viewNote" data-id="${nt.id}" title="${esc(t('tx.viewNote'))}" aria-label="${esc(t('tx.viewNote'))}">${ic('note')}</button>` : ''}${badge(s.status)}</span></div>
    <div class="pc-row2">${esc(custCode(c))} · ${esc([...new Set(db.tx.filter(tx=>tx.customerId===c.id).map(tx=>tx.page).filter(Boolean))].join(', ') || c.page || t('profile.noPage'))}</div>
    ${c.phone ? `<div class="pc-row2">${esc(c.phone)}</div>` : ''}
    <div class="pc-money"><div><small class="muted">${esc(t('cust.remaining'))}</small><br><b class="amt ${negCls(s.remaining)}">${usd(s.remaining)}</b></div><div class="pc-sub"><span>${esc(t('cust.received'))} ${usd(s.received)}</span><span>${esc(t('cust.used'))} ${usd(s.usedShown)}${s.received > 0 ? ' · ' + q.text : ''}</span></div></div>
    <div class="pbar-wrap"><div class="pbar ${q.cls || 'g'}${q.over ? ' over' : ''}"><i style="width:${Math.min(100,pct).toFixed(0)}%"></i></div><small class="${q.over ? 'neg' : ''}">${q.text} ${esc(t('tx.spentCol'))}</small></div>
    <div class="pc-actions"><button class="btn act-view" data-act="profile" data-id="${c.id}">${ic('eye')} ${esc(t('common.view'))}</button>${c.phone ? `<button class="btn wa icon-only" data-act="waWelcome" data-id="${c.id}" title="${esc(t('wa.welcomeBtn'))}" aria-label="${esc(t('wa.welcomeBtn'))}">${waIc()}</button>` : ''}</div>
    <div class="pc-proof"><button class="btn sm" data-act="viewCustProofs" data-id="${c.id}" style="display:none">${ic('clip')} <span data-proof-for-cust="${c.id}"></span> ${esc(t('profile.proofs'))}</button></div>
  </article>`;
  }).join('');
}
function viewCustomers(v, top) {
  top.innerHTML = `<button class="btn pri" data-act="newCust">+ ${esc(t('cust.new'))}</button>`;
  /* ফোনে স্ট্যাটাস ফিল্টার "🔍 ফিল্টার" টগলের পেছনে (Transactions-এর মতো)। */
  const filtersCollapsed = !ui.cust.filtersOpen && typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width:820px)').matches;
  /* v2.5.2 — সার্চ 🔍 আইকন + ফিল্টার একই সারিতে (আগে দুটো আলাদা
     পুরো-চওড়া সারি নিত)। সার্চ বন্ধ থাকলে ইনপুট লুকানো (শুধু ফোনে)। */
  const searchOpenCust = ui.cust.searchOpen || !!ui.cust.q;
  v.innerHTML = `${pageActions(`<button class="btn pri" data-act="newCust">+ ${esc(t('cust.new'))}</button>`, ``)}
  <div class="toolbar"><button class="icon-btn search-toggle" data-act="toggleCustSearch" aria-label="${esc(searchOpenCust ? t('common.close') : t('cust.searchPh'))}">${searchOpenCust ? '✕' : ic('search')}</button><input class="search${searchOpenCust ? '' : ' search-collapsed'}" id="fq" placeholder="${esc(t('cust.searchPh'))}" value="${esc(ui.cust.q)}"><select id="fs" class="status-filter" aria-label="${esc(t('cust.allStatus'))}"><option value="">${esc(t('cust.allStatus'))}</option>${['Active', 'Due', 'Pending', 'Completed', 'Carry Forward', 'New'].map(s => `<option value="${s}" ${ui.cust.status === s ? 'selected' : ''}>${esc(t('status.' + s))}</option>`).join('')}</select><span class="muted" id="fc"></span></div>
  <p class="hint" style="margin:-4px 0 6px">${esc(t('cust.activeNote'))}</p>
  <div class="tablewrap" id="tbl">${custTable()}</div>
  <div class="phone-cards" id="ccards">${custCards()}</div>`;
  const upd = () => { $('#tbl').innerHTML = custTable(); $('#ccards').innerHTML = custCards(); $('#fc').textContent = custCountText(custRows().length); refreshProofBadges(); };
  $('#fq').oninput = e => { ui.cust.q = e.target.value; upd(); };
  $('#fs').onchange = e => { ui.cust.status = e.target.value; upd(); };
  $('#fc').textContent = custCountText(custRows().length);
}
function custForm(c) {
  let custFormSaved = false;
  /* নতুন কাস্টমারের আইডি ফর্ম খোলার সময়ই ঠিক হয় — যাতে সংরক্ষণের
     আগেও ছবি attach করা যায় (ছবি cust id দিয়ে বাঁধা থাকে)। */
  const formCustId = c ? c.id : C.uid();
  modal({
    onClose: () => { if (!c && !db.customers.some(x=>x.id===formCustId)) custPhotoDeleteBestEffort(formCustId); }, /* v2.8.6 (Q) no orphan photo on cancel */
    title: c ? t('cust.edit') : t('cust.new'),
    extraFooter: c ? `<button class="btn sm danger icon-only" data-act="delCustForm" data-id="${c.id}" title="${esc(t('cust.deleteCust'))}" aria-label="${esc(t('cust.deleteCust'))}">🗑</button>` : '',
    body: `<div class="form"><label class="full">${esc(t('cust.nameLabel'))}<input name="name" value="${esc(c && c.name)}"></label>
      <label class="full">${esc(t('cust.pageLabel'))}<input name="page" value="${esc(c && c.page)}"></label>
      <label class="full">${esc(t('cust.pageUrlLabel'))}<input name="pageUrl" value="${esc(c && c.pageUrl)}" placeholder="https://www.facebook.com/..."></label>
      <label>${esc(t('cust.phoneLabel'))}<input name="phone" value="${esc(c && c.phone)}" placeholder="01XXXXXXXXX"></label>
      <label class="full">${esc(t('p2.customerNote'))}<textarea name="note" rows="3">${esc(c && c.note)}</textarea></label>${c && c.mergedFrom ? `<div class="full hint">${esc(t('p2.identityConflict'))}: ${esc(JSON.stringify(c.mergedFrom))}</div>` : ''}
      <div class="full"><div class="row"><button type="button" class="btn sm" data-act="attachCustPhoto" data-id="${formCustId}">${esc(t('cust.addPhoto'))}</button><button type="button" class="btn sm" data-act="removeCustPhoto" data-id="${formCustId}">${esc(t('cust.removePhoto'))}</button><span class="muted" id="custPhotoLbl"></span></div><input type="file" id="custPhotoInput" accept="image/*" capture="environment" style="display:none"><div class="hint">${esc(t('cust.photoHint'))}</div><div class="full" id="custPhotoPrev" style="margin-top:8px"></div></div></div>
      <div class="hint">${esc(t('cust.phoneHint'))}</div>`,
    onOpen: ov => {
      const prev = ov.querySelector('#custPhotoPrev');
      const lbl = ov.querySelector('#custPhotoLbl');
      const showPhoto = async () => {
        const items = await proofDataUrls(custPhotoKey(formCustId));
        if (prev) prev.innerHTML = items.length ? `<img src="${items[0].dataUrl}" alt="" style="max-width:120px;max-height:120px;border-radius:10px">` : '';
        if (lbl) lbl.textContent = items.length ? '📷' : '';
      };
      showPhoto();
      const inp = ov.querySelector('#custPhotoInput');
      if (inp) inp.addEventListener('change', async e => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try { await custPhotoSet(formCustId, file); toast(t('proof.added')); showPhoto(); }
        catch (err) { toast(t('proof.invalid'), true); }
      });
    },
    onSave: async d => {
      d.name = d.name.trim(); if (!d.name) { toast(t('cust.needName'), true); return false; }
      const phoneIn = String(d.phone || '').trim();
      if (phoneIn && C.waNumberValid && !C.waNumberValid(phoneIn)) { toast(t('cust.phoneInvalid'), true); return false; }
      if (phoneIn && C.waNumber) { const dupPhone = db.customers.find(x => x.phone && C.waNumber(x.phone) === C.waNumber(phoneIn) && (!c || x.id !== c.id)); if (dupPhone && !(await confirmBox(esc(t('cust.phoneDup')) + '<br>' + esc(dupPhone.name)))) return false; }
      custFormSaved = true;
      const dup = db.customers.find(x => x.name.toLowerCase() === d.name.toLowerCase() && (!c || x.id !== c.id));
      if (dup && !(await confirmBox(`"${esc(d.name)}" ${esc(t('cust.dupConfirm'))}`))) return false;
      if (c) { const oldName = c.name; Object.assign(c, { name: d.name, page: d.page.trim(), defaultPage: d.page.trim(), pageUrl: d.pageUrl.trim(), defaultPageUrl: d.pageUrl.trim(), phone: d.phone.trim(), note: String(d.note || '').trim() }); if (Model) Model.appendAudit(db,{action:'customer.edit',entityType:'customer',entityId:c.id,customerId:c.id,oldValue:{name:oldName},newValue:{name:d.name},actor:actor(),idempotencyKey:'customer-edit:'+c.id+':'+Date.now()}); await commit(t('cust.updated'), [{ type: 'customers', id: c.id }, ...((db.auditEvents||[]).slice(-1).map(e=>({type:'auditEvents',id:e.id})))]); audit('customer.edit', oldName === d.name ? d.name : oldName + ' → ' + d.name); }
      else { const nc = { id: formCustId, code: '', numberReservationRequestId: Model ? Model.newReservationRequestId('customer', formCustId) : '', identityVersion: 2, identityReviewStatus: 'confirmed', codeStatus: 'pending-sync', name: d.name, page: d.page.trim(), defaultPage: d.page.trim(), pageUrl: d.pageUrl.trim(), defaultPageUrl: d.pageUrl.trim(), phone: d.phone.trim(), note: String(d.note || '').trim(), heldCarry: [] }; db.customers.push(nc); if (Model) Model.appendAudit(db,{action:'customer.add',entityType:'customer',entityId:nc.id,customerId:nc.id,newValue:{name:nc.name,codeStatus:'pending-sync'},actor:actor(),idempotencyKey:'customer-add:'+nc.id}); await commit(t('cust.added'), [{ type: 'customers', id: nc.id }, ...((db.auditEvents||[]).slice(-1).map(e=>({type:'auditEvents',id:e.id})))]); audit('customer.add', nc.name); tryReservePendingNumbers().catch(()=>{}); }
    }
  });
}

function campaignPicker(customerId, purpose, kind, mode) {
  const c = custById(customerId); if (!c) return;
  const rows = Model ? Model.pickerCampaigns(db, customerId) : db.tx.filter(tx=>tx.customerId===customerId).map(tx=>({tx,campaignNumber:campCode(tx),campaignName:campName(tx),lifecycle:tx.status,settlement:tx.status,remaining:K(tx).remaining,eligible:tx.status!=='Completed'&&tx.status!=='Carry Forward',reason:''}));
  if (!rows.length) { toast(t('profile.noTx'), true); return; }
  const eligible = purpose==='wa' ? rows : rows.filter(x=>x.eligible); /* v2.8.3: WhatsApp can message Completed/Carry campaigns too */
  modal({ title: t('p2.pickCampaign') + ' — ' + c.name, body: `<div class="hint">${esc(t('p2.pickCampaignHint'))}</div><div class="form mt">${rows.map((x,i)=>{const canPick=purpose==='wa'||x.eligible;return `<label class="full" style="border:1px solid var(--line);border-radius:10px;padding:10px;opacity:${canPick?1:.55}"><span class="row"><input type="radio" name="pickTx" value="${x.tx.id}" ${!canPick?'disabled':''} ${eligible.length===1&&canPick?'checked':''}><span><b>${esc(x.campaignName && x.campaignName !== x.campaignNumber ? x.campaignName + ' (' + x.campaignNumber + ')' : x.campaignNumber)}</b> <small class="muted">${esc(truncWords(x.tx.page||'', 4))} · ${esc(x.lifecycleStatus||x.lifecycle||'')} / ${esc(x.settlementStatus||x.settlement||'')}</small><br>${esc(t('cust.remaining'))}: <b class="${negCls(x.remaining)}">${usd(x.remaining)}</b>${purpose!=='wa'&&x.disabledReason?`<br><small class="neg">${esc(x.disabledReason)}</small>`:''}</span></span></label>`;}).join('')}${purpose==='spend'?`<label class="full check-row"><input type="checkbox" name="pickConfirm"><span>${esc(t('p2.confirmSpend'))}</span></label>`:''}</div>`,
    onSave: d => {
      if (!d.pickTx) { toast(t('p2.pickCampaign'), true); return false; }
      if (purpose==='spend' && !d.pickConfirm) { toast(t('p2.confirmSpend'), true); return false; }
      const tx = db.tx.find(x=>x.id===d.pickTx); if (!tx) return false;
      setTimeout(()=>{ if (purpose==='spend') { if (mode==='total') setTotalSpend(tx.id); else addUse(tx.id); } else openWa(c.id, kind || 'update', tx.id); }, 0);
      return true;
    } });
}
function profileCampActions(tx, c) {
  const archived = Model && Model.lifecycleOf(tx) === 'Archived';
  const blocked = archived || tx.status === 'Completed' || tx.status === 'Carry Forward';
  const spend = blocked
    ? `<button class="btn sm" disabled title="${esc(t('p2.spendBlocked'))}">${esc(t('tx.addSpend'))}</button><button class="btn sm act-total" disabled title="${esc(t('p2.spendBlocked'))}">${esc(t('tx.setTotalSpend'))}</button>`
    : `<button class="btn sm" data-act="addUse" data-id="${tx.id}">${esc(t('tx.addSpend'))}</button><button class="btn sm act-total" data-act="setTotalSpend" data-id="${tx.id}">${esc(t('tx.setTotalSpend'))}</button>`;
  return `${spend}${c.phone ? `<button class="btn wa sm icon-only" data-act="wa" data-id="${c.id}" data-tx="${tx.id}" data-kind="update" title="${esc(t('profile.updateMsg'))}" aria-label="${esc(t('profile.updateMsg'))}">${waIc()}</button>` : ''}`;
}
function profile(id) {
  const c = custById(id); if (!c) return; const s = C.customerSummary(db, c);
  profileOpenId = id;
  const txs = C.sortTxByStatus(db.tx.filter(tx => tx.customerId === id));
  modal({
    title: c.name + ' ' + t('profile.titleSuffix'), wide: true, noFooter: true,
    onOpen: async ov => {
      const box = ov.querySelector('#custPhotoBox');
      if (!box) return;
      const items = await proofDataUrls(custPhotoKey(id));
      if (items.length) box.innerHTML = `<img src="${items[0].dataUrl}" alt="" style="max-width:120px;max-height:120px;border-radius:10px">`;
    },
    body: `<div id="custPhotoBox" style="margin-bottom:12px"></div>
    <div class="row" style="justify-content:space-between;margin-bottom:12px"><div><div class="muted">${esc(custCode(c))} · ${esc(c.page || [...new Set(txs.map(tx=>tx.page).filter(Boolean))].join(', ') || t('profile.noPage'))} · ${esc(c.phone || t('profile.noPhone'))}${c.pageUrl ? ` · <a href="${esc(c.pageUrl)}" target="_blank" rel="noopener">${esc(t('profile.pageLink'))}</a>` : ''}</div></div><div class="row no-print profile-wa">
      ${c.phone ? `<button class="btn wa sm" data-act="waWelcome" data-id="${id}">${waIc()} ${esc(t('wa.welcomeBtn'))}</button>` : ''}
      <button class="btn sm" data-act="invoice" data-id="${id}">${ic('receipt')} ${esc(t('profile.invoice'))}</button></div></div>
    <div class="row profile-actions" style="margin-bottom:12px"><button class="btn sm" data-act="viewCustProofs" data-id="${id}" style="display:none">${ic('clip')} <span data-proof-for-cust="${id}"></span> ${esc(t('profile.proofs'))}</button><button class="btn sm" data-act="editCust" data-id="${id}">${ic('edit')} ${esc(t('common.edit'))}</button><button class="btn sm pri" data-act="newTxForCust" data-id="${id}">+ ${esc(t('profile.newCampaign'))}</button></div>
    ${c.note ? `<div class="card" style="margin-bottom:12px"><h3 style="margin:0 0 6px">${esc(t('p2.customerNote'))}</h3><div style="white-space:pre-line">${esc(c.note)}</div></div>` : ''}
    <div class="grid profile-kpis">
      <div class="card kpi"><small>${esc(t('profile.totalPaid'))}</small><b class="amt">${bdt(s.paid)}</b></div><div class="card kpi"><small>${esc(t('profile.received'))}</small><b class="amt">${usd(s.received)}</b></div>
      <div class="card kpi"><small>${esc(t('profile.used'))} · ${esc(t('profile.usedScopeAll'))}</small><b class="amt">${usd(s.usedShown)}</b><div class="sub">${usedPctHtml(s.usedShown, s.received, '', s.status === 'Completed')} <span class="muted">(${esc(t('profile.usedScopeAll'))})</span></div></div><div class="card kpi ${s.remaining < -C.EPS ? 'bad' : 'ok'}"><small>${esc(t('profile.remaining'))} · ${esc(t('profile.usedScopeAll'))} (${esc(t('status.' + s.status))})</small><b class="amt">${usd(s.remaining)}</b>${s.dueBdt ? `<div class="sub">${esc(t('profile.dueBdt'))} ${bdt(s.dueBdt)}</div>` : ''}</div></div>
    <p class="hint" style="margin:-6px 0 10px">${esc(t('profile.scopeNote'))}</p>
    ${(() => { const f = C.customerThreeFigures(db,c); return `<div class="grid profile-kpis"><div class="card kpi"><small>${esc(t('p2.overallRemaining'))}</small><b class="amt">${usd(f.remaining)}</b></div><div class="card kpi ${f.overallDue>0?'bad':'ok'}"><small>${esc(t('p2.overallDue'))}</small><b class="amt">${usd(f.overallDue)}</b></div><div class="card kpi"><small>${esc(t('p2.heldCarry'))}</small><b class="amt">${usd(f.heldCarryForward)}</b></div></div>`; })()}
    ${(() => { const entries = C.heldEntries(c); if (!entries.length) return ''; return `<div class="card" style="margin-bottom:12px"><h3 style="margin:0 0 6px">${esc(t('cf.heldTitle'))}</h3><div class="list"><div class="it"><span>${esc(t('cf.heldTotal'))}</span><b>${usd(C.heldCredit(c))}</b></div>${entries.map(e => `<div class="it"><span>${esc(t('cf.heldFrom').replace('{name}', (e.sourceName || '') + (e.sourcePage ? ' · ' + e.sourcePage : '')))} <small class="muted">${fdate(e.date)}</small></span><b>${usd(e.amount)}</b></div>`).join('')}</div></div>`; })()}
    ${txs.length ? `<div class="tablewrap" style="box-shadow:none"><table><thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('p2.campaign'))}</th><th>${esc(t('common.page'))}</th><th class="r">${esc(t('cust.paid'))}</th><th class="r">${esc(t('tx.rateCol'))}</th><th class="r">${esc(t('tx.dollarsCol'))}</th><th class="r">${esc(t('tx.usedCol'))}</th><th class="r">${esc(t('tx.leftCol'))}</th><th>${esc(t('common.status'))}</th><th></th></tr></thead><tbody>${txs.map(tx => { const k = K(tx); return `<tr><td>${fdate(tx.date)}</td><td class="camp-col" title="${esc(campLabelCode(tx))}"><b>${esc(campCode(tx))}</b><br><small class="muted">${esc(t('status.'+(Model?Model.lifecycleOf(tx):tx.status)))}${tx.metaBindingStatus==='active'?' · '+esc(t('p2.bound')):''}</small></td><td class="page-col" title="${esc(tx.page||'')}">${esc(truncWords(tx.page||'', 4))}</td><td class="r">${bdt(k.paid)}</td><td class="r rate-col">${N(k.rate)}</td><td class="r">${usd(k.dollars)}</td><td class="r">${usd(k.usedShown)}</td><td class="r left-col ${negCls(k.remaining)}">${usd(k.remaining)}</td><td class="status-col">${settleBadge(tx, k)}</td><td class="act profile-camp-act">${profileCampActions(tx, c)}<button class="btn sm act-view" data-act="viewTx" data-id="${tx.id}" title="${esc(t('tx.viewTitle'))}">${ic('eye')}</button> <button class="btn sm" data-act="receipt" data-id="${tx.id}" title="${esc(t('profile.receipt'))}">${ic('receipt')}</button> <button class="btn sm" data-act="viewProofs" data-id="${tx.id}" data-proof-for="${tx.id}" style="display:none">${ic('clip')}</button> <button class="btn sm" data-act="viewNote" data-id="${tx.id}" title="${esc(t('tx.viewNote'))}">${ic('note')}</button></td></tr>`; }).join('')}</tbody></table></div>
    <div class="phone-list">${txs.map(tx => { const k = K(tx); return `<div class="pr-row"><div class="pr-top"><div class="pr-name">${esc(campLabel(tx))}<br>${bdt(k.paid)} → ${usd(k.dollars)}</div><div class="pr-date">${fdate(tx.date)}</div></div><div class="pr-mid"><div class="pr-money"><b class="amt ${negCls(k.remaining)}">${usd(k.remaining)}</b><small class="muted">${esc(t('tx.left'))}</small></div>${settleBadge(tx, k)}</div><div class="pr-actions profile-camp-actions">${profileCampActions(tx, c)}<button class="btn sm" data-act="viewTx" data-id="${tx.id}">${ic('eye')} ${esc(t('common.view'))}</button><button class="btn sm icon-only" data-act="receipt" data-id="${tx.id}" title="${esc(t('profile.receipt'))}" aria-label="${esc(t('profile.receipt'))}">${ic('receipt')}</button><button class="btn sm" data-act="viewProofs" data-id="${tx.id}" data-proof-for="${tx.id}" style="display:none">${ic('clip')}</button><button class="btn sm icon-only" data-act="viewNote" data-id="${tx.id}" title="${esc(t('tx.viewNote'))}" aria-label="${esc(t('tx.viewNote'))}">${ic('note')}</button></div></div>`; }).join('')}</div>` : '<div class="empty">' + esc(t('profile.noTx')) + '</div>'}`
  });
}

/* ---------- লেনদেন / ক্যাম্পেইন ---------- */
function txOrdinal(tx){ const mine=db.tx.filter(x=>x.customerId===tx.customerId).slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||String(a.id).localeCompare(String(b.id))); const i=mine.findIndex(x=>x.id===tx.id); return i<0?0:i+1; }
function txRows() {
  const f = ui.tx, q = f.q.trim().toLowerCase();
  const filtered = [...db.tx].filter(tx => {
    const k = K(tx);
    const cust = custById(tx.customerId);
    return (!q || [custName(tx.customerId), cust && custCode(cust), cust && cust.phone, cust && cust.note, tx.page, tx.note, tx.campaignName, tx.campaignNumber, campCode(tx), tx.country, tx.metaCampaignId, tx.metaCampaignName, tx.status, k.status, Model && Model.lifecycleOf(tx), tx.date, fdate(tx.date)].some(x => String(x || '').toLowerCase().includes(q))) &&
      (!f.cust || tx.customerId === f.cust) && (f.status === 'Archived' ? (Model && Model.lifecycleOf(tx) === 'Archived') : (!(Model && Model.lifecycleOf(tx) === 'Archived') && (!f.status || (f.status === 'Paused' ? (tx.lifecycleStatus === 'Paused' && tx.status !== 'Pending') : f.status === 'Active' ? ((k.status === 'Active' || k.status === 'Due') && tx.lifecycleStatus !== 'Paused') : k.status === f.status || (Model && Model.lifecycleOf(tx) === f.status))))) &&
      (!f.from || tx.date >= f.from) && (!f.to || tx.date <= f.to);
  });
  /* v2.5.7 (items 19+20) — ডিফল্ট সাজানো: Due → Pending → Running → Completed (নিচে); একই স্ট্যাটাসে নতুন তারিখ আগে।
     v2.8.1 — header sort (Date/Name/Campaign/Left/Status) chosen by
     the user overrides the default until the page is left. */
  return applySort('tx', C.sortTxByStatus(filtered), (tx, key) =>
    key === 'date' ? (tx.date || '') :
    key === 'name' ? custName(tx.customerId) :
    key === 'campaign' ? campCode(tx) :
    key === 'paid' ? K(tx).paid :
    key === 'margin' ? K(tx).marginCost :
    key === 'rate' ? K(tx).rate :
    key === 'received' ? K(tx).dollars :
    key === 'used' ? K(tx).usedShown :
    key === 'left' ? K(tx).remaining :
    key === 'status' ? K(tx).status :
    key === 'trans' ? txOrdinal(tx) : '');
}
/* v2.1.5 (আপডেট): ব্যবহৃত % — used ÷ received × 100; রঙ: <80% সবুজ,
   80–99% অ্যাম্বার, ≥100% লাল। 100% মানে বাকি ০ → Completed; 100%-এর বেশি
   মানে Due — core.js-এর নিয়মই % দেখে বোঝা যায়। received $0 হলে "—",
   কখনো শূন্য দিয়ে ভাগ নয়। শুধু দেখানো — কোনো গণিত বদলানো হয়নি। */
/* v2.5.7 (item 2) — Completed অর্ডারের বার/% নীল: ১০০% মানেই শেষ,
   লাল (বিপদ) নয়। complete=true হলে রং 'b' (নীল)। */
function usedPct(used, received, complete) {
  /* v2.5.8, item 28 — Completed মানে 100% নীল, received $0 হলেও
     (fully-Completed কাস্টমারের active-only summary-তে received $0
     হয় — v2.5.7 item 5 — তবু বার সবুজ 0% দেখানো যাবে না)। */
  if (complete && !(received > 0 && used > received + 0.005)) return { text: '100%', cls: 'b', over: false, real: 100 };
  if (!(received > 0)) return { text: '—', cls: '' };
  const p = used / received * 100;
  return { text: (p > 100 ? p.toFixed(2) : p.toFixed(0)) + '%', cls: p < 80 ? 'g' : p < 100 ? 'a' : 'r', over: p > 100, real: p };
}
const usedPctHtml = (used, received, sep, complete) => { const q = usedPct(used, received, complete); return `<span class="used-pct ${q.cls}">${sep === undefined ? '· ' : sep}${q.text}</span>`; };
/* v2.8.3 — Used cell: fixed standard track width, $ amount and %
   in fixed columns so every row aligns and a small window scrolls
   the table instead of shrinking/distorting the bar. */
function usedCellHtml(used, received, complete) {
  const q = usedPct(used, received, complete);
  const pct = complete ? 100 : (received > 0 ? Math.max(0, Math.min(100, used / received * 100)) : 0);
  return `<div class="used-cell"><span class="used-amt">${usd(used)}</span><span class="used-pct ${q.cls}">${q.text}</span><div class="pbar ${q.cls || 'g'}${q.over ? ' over' : ''}" title="${q.over ? q.text : '' }"><i style="width:${pct.toFixed(0)}%"></i></div></div>`;
}
/* v2.5.5 — Complete = done (live): NO Settle button, NO Settled state.
   A Completed order's leftover is Additional Profit automatically, so
   the whole received amount shows as Used (k.usedShown = dollars),
   100%, Left $0. Running/Pending show the real Meta spend. Profit
   AMOUNTS appear nowhere here — only in the Dashboard Additional
   Profit section. */
function settleBadge(tx, k) {
  if (tx && tx.lifecycleStatus === 'Archived') return badge('Archived');
  if (k.status === 'Due') return badge('Due');
  if (tx && tx.lifecycleStatus === 'Paused' && tx.status !== 'Pending') return badge('Paused');
  return badge(k.status);
}
function spentPctOf(k) { return k.complete ? 100 : (k.dollars > 0 ? Math.max(0, k.usedShown / k.dollars * 100) : 0); }
function spentBarClsOf(k) { if (k.complete) return 'b'; const q = usedPct(k.usedShown, k.dollars); return q.cls || 'g'; }
function txUsedPctHtml(k) { return usedPctHtml(k.usedShown, k.dollars, undefined, k.complete); }

/* v2.6.0 (alarm) — ক্যাম্পেইন কার্ড/সারির অ্যালার্ম বাটন (ঘণ্টা
   আইকন)। চালু থাকলে অ্যাম্বার + টাইটেলে বাজার সময়। Completed
   ক্যাম্পেইনে অ্যালার্ম থাকে না (অটো-বাতিল), তাই বাটনও নেই —
   spend বাটনের মতোই নিয়ম (item 17)। */
function alarmBtnHtml(tx) {
  if (!tx || tx.status === 'Completed' || tx.status === 'Carry Forward' || tx.lifecycleStatus === 'Archived') return '';
  const a = (Alarm && Alarm.normalizeAlarm) ? Alarm.normalizeAlarm(tx.alarm) : null;
  const on = !!(a && a.enabled);
  return `<button class="btn sm icon-only act-alarm alarm-btn${on ? ' on' : ''}" data-act="alarm" data-id="${tx.id}" title="${esc(t('alarm.title'))}${on ? ' · ' + esc(Alarm.formatFireTime(a.fireAt)) : ''}" aria-label="${esc(t('alarm.title'))}">${ic('alarm')}</button>`;
}
function txTable() {
  const rows = txRows();
  if (!rows.length) return `<div class="empty">${db.tx.length ? esc(t('tx.emptySearch')) : esc(t('tx.emptyNone'))}${(ui.tx.q || ui.tx.status || ui.tx.cust || ui.tx.from || ui.tx.to) ? `<div style="margin-top:12px"><button class="btn" data-act="clearTxSearch">${esc(t('common.clearFilter'))}</button></div>` : ''}</div>`;
  /* v2.5.5 — totals use the DISPLAYED Used (usedShown): a Completed order counts its full received dollars, so Left stays $0 for it. */
  const tot = rows.reduce((a, tx) => { const k = K(tx); a.p += k.paid; a.m += k.marginCost; a.d += k.dollars; a.u += k.usedShown; return a; }, { p: 0, m: 0, d: 0, u: 0 });
  /* v2.1.5: প্রতি সারিতে খরচের প্রোগ্রেস বার + ব্যবহৃত $-এর পাশে %
     ("$45.20 · 87%") — বার চোখের ঝলকে, % নির্ভুলতায়; রঙ একই নিয়মে
     (<80% সবুজ, 80–99% অ্যাম্বার, ≥100% লাল); ফোনে জায়গা কম বলে বার
     কলাম লুকানো থাকে (শুধু % দেখায়); মার্জিন কলাম 👁️ masking-এর
     আওতায় (লুকানো থাকলে '•••'); নোট আইকন ও মোট-খরচ বাটন
     অ্যাকশন কলামে। v2.4.0: নোটের আলাদা কলাম তুলে দেওয়া হয়েছে —
     নোটের লেখা ও 📝 বাটন দুটোই থাকায় নোট দুইবার দেখাত; এখন নোট
     শুধু 📝 বাটনে এক ট্যাপে (viewNote মডাল) — 📎 প্রুফ বাটনও
     অ্যাকশন কলামেই থাকে। */
  /* v2.5.7 (item 17) — Completed: Used = full received dollars
     (usedShown), 100%, Left $0; profit amounts are NOT shown here
     (Dashboard Additional Profit section only). Spend buttons show
     ONLY for active orders — a Completed order has no more dollar
     movement. (Edit → Pending/Running brings them back; the bridge
     spend commands are NOT blocked — late-spend corrections can
     still come through Mumax's controlled bridge path.) */
  const pct = k => spentPctOf(k);
  const barCls = k => spentBarClsOf(k);
  /* v2.8.1 column order (user-approved): Name (sticky left) → Date →
     Campaign compact (CAMP · status · Bound) → Page (~4 words) →
     Paid (wide) → Rate → Received → Used $/% → Left → Status →
     actions (sticky right). Margin column removed from the table —
     it stays in View (viewTxDetail) and the totals strip. */
  const showMargin = !!ui.showMarginColumn;
  return `<table><thead><tr>${sortTh('tx', 'name', t('common.name'), 'name-col')}${sortTh('tx', 'date', t('common.date'), 'date-col')}${sortTh('tx', 'campaign', t('p2.campaign'))}${sortTh('tx', 'trans', t('tx.transCol'), 'trans-col')}<th class="page-col">${esc(t('common.page'))}</th>${sortTh('tx', 'paid', t('cust.paid'), 'r paid-col')}${showMargin ? sortTh('tx', 'margin', t('tx.marginCol'), 'r margin-col') : ''}${sortTh('tx', 'rate', t('tx.rateCol'), 'r rate-col')}${sortTh('tx', 'received', t('tx.dollarsCol'), 'r')}${sortTh('tx', 'used', t('tx.usedCol'), 'r used-col')}${sortTh('tx', 'left', t('tx.leftCol'), 'r left-col')}${sortTh('tx', 'status', t('common.status'), 'status-col')}<th></th></tr></thead><tbody>
  ${rows.map(tx => { const k = K(tx); return `<tr class="${k.complete ? 'tx-completed' : ''}"><td class="name-col" title="${esc(custName(tx.customerId))}"><b>${esc(custName(tx.customerId))}</b></td><td class="date-col">${fdate(tx.date)}</td><td class="camp-col" title="${esc(campLabelCode(tx))}"><b>${esc(campCode(tx))}</b><br><small class="muted">${esc(tx.status === 'Pending' ? t('status.Pending') : t('status.' + (Model ? Model.lifecycleOf(tx) : tx.status)))}${tx.metaBindingStatus === 'active' ? ' · ' + esc(t('p2.bound')) : ''}</small></td><td class="trans-col" title="${esc(t('tx.transTitle'))}">${txOrdinal(tx)}</td><td class="page-col" title="${esc(tx.page || '')}">${esc(truncWords(tx.page, 4))}</td><td class="r paid-col">${bdt(k.paid)}</td>${showMargin ? `<td class="r margin-col">${bdt(k.marginCost)}</td>` : ''}<td class="r rate-col">${N(k.rate)}</td><td class="r">${usd(k.dollars)}</td><td class="r used-col">${usedCellHtml(k.usedShown, k.dollars, k.complete)}</td><td class="r left-col ${negCls(k.remaining)}">${usd(k.remaining)}</td><td class="status-col">${settleBadge(tx, k)}</td>
  <td class="act"><button class="btn sm act-view" data-act="viewTx" data-id="${tx.id}" title="${esc(t('tx.viewTitle'))}">${ic('eye')} ${esc(t('common.view'))}</button>${tx.status !== 'Completed' && tx.status !== 'Carry Forward' && tx.lifecycleStatus !== 'Archived' ? `<button class="btn sm" data-act="addUse" data-id="${tx.id}" title="${esc(t('tx.addSpendTitle'))}">${esc(t('tx.addSpend'))}</button><button class="btn sm act-total" data-act="setTotalSpend" data-id="${tx.id}" title="${esc(t('tx.setTotalSpendTitle'))}">${esc(t('tx.setTotalSpend'))}</button>` : ''}<span class="act-icons"><button class="btn sm icon-only" data-act="viewProofs" data-id="${tx.id}" data-proof-for="${tx.id}" title="${esc(t('proof.view'))}" style="display:none">${ic('clip')}</button><button class="btn sm icon-only act-profile" data-act="profile" data-id="${tx.customerId}" title="${esc(t('common.viewProfile'))}" aria-label="${esc(t('common.viewProfile'))}">${ic('user')}</button>${alarmBtnHtml(tx)}</span></td></tr>`; }).join('')}
  <tr class="total-row" style="font-weight:800;background:rgba(79,70,229,.06)"><td colspan="5">${esc(t('tx.totalRow'))} (${rows.length})</td><td class="r paid-col">${bdt(tot.p)}</td>${showMargin ? `<td class="r margin-col">${bdt(tot.m)}</td>` : ''}<td class="rate-col"></td><td class="r">${usd(tot.d)}</td><td class="r used-col">${usedCellHtml(tot.u, tot.d, false)}</td><td class="r">${usd(tot.d - tot.u)}</td><td colspan="2"></td></tr></tbody></table>`;
}
/* ফোনের লেনদেন কার্ড (প্ল্যান §2.3): নাম + তারিখ, টাকার লাইন
   (প্রদত্ত → প্রাপ্ত · ব্যবহৃত · বড় বাকি), প্রোগ্রেস বার + % +
   স্ট্যাটাস, অ্যাকশন সর্বোচ্চ ৩টি/সারি। 🗑️ কার্ডেও আছে (টাস্ক §4)
   আর এডিট ফর্মের নিচেও (প্ল্যান §3) — দুটোতেই নিশ্চিতকরণ লাগে। */
function txTotals(rows) {
  /* v2.5.5 — displayed Used (usedShown): a Completed order's leftover
     is Additional Profit, not "left", so Left = received − usedShown. */
  return rows.reduce((a, tx) => { const k = K(tx); a.p += k.paid; a.m += k.marginCost; a.d += k.dollars; a.u += k.usedShown; return a; }, { p: 0, m: 0, d: 0, u: 0 });
}
function txStripHtml(rows) {
  const tot = txTotals(rows);
  return `${esc(t('tx.totalRow'))}: ${esc(t('cust.paid'))} ${bdt(tot.p)} · ${esc(t('tx.leftCol'))} ${usd(tot.d - tot.u)} · ${esc(txCountText(rows.length))}`;
}
function txCards() {
  const rows = txRows();
  if (!rows.length) return `<div class="empty">${db.tx.length ? esc(t('tx.emptySearch')) : esc(t('tx.emptyNone'))}${(ui.tx.q || ui.tx.status || ui.tx.cust || ui.tx.from || ui.tx.to) ? `<div style="margin-top:12px"><button class="btn" data-act="clearTxSearch">${esc(t('common.clearFilter'))}</button></div>` : ''}</div>`;
  return rows.map(tx => {
    const k = K(tx);
    const pct = spentPctOf(k);
    return `<article class="pcard${k.complete ? ' tx-completed' : ''}">
    <div class="pc-row1"><b class="pc-name">${esc(custName(tx.customerId))} · ${esc(campName(tx))}</b><span class="muted pc-date">${fdate(tx.date)}</span></div>
    <div class="pc-row2">${esc(tx.campaignName && tx.campaignName !== campCode(tx) ? campCode(tx) + ' · ' : '')}${esc(truncWords(tx.page || '', 4))}${tx.country?' · '+esc(tx.country):''} · ${esc(tx.status==='Pending'?t('status.Pending'):t('status.'+(Model?Model.lifecycleOf(tx):tx.status)))}${tx.metaBindingStatus==='active'?' · '+esc(t('p2.bound')):''}</div>
    <div class="pc-money"><div class="pc-amounts"><span>${bdt(k.paid)} → ${usd(k.dollars)}</span><span class="muted">${esc(t('tx.usedCol'))} ${usd(k.usedShown)}${ui.showMarginColumn ? ' · ' + esc(t('tx.marginCol')) + ' ' + bdt(k.marginCost) : ''}</span></div><div class="pc-remaining"><small class="muted">${esc(t('tx.leftCol'))}</small><br><b class="amt ${negCls(k.remaining)}">${usd(k.remaining)}</b></div></div>
    <div class="pbar-wrap"><div class="pbar ${spentBarClsOf(k)}${pct > 100 ? ' over' : ''}"><i style="width:${Math.min(100,pct).toFixed(0)}%"></i></div><small>${txUsedPctHtml(k)} · ${settleBadge(tx, k)}</small></div>
    <!-- v2.5.7 (items 17+25) — ONE action row: View first; spend buttons only for active orders (Completed-এ আর খরচ নেই); Edit/Delete শুধু View-এর ভেতরে। -->
    <div class="pc-actions"><button class="btn act-view" data-act="viewTx" data-id="${tx.id}">${ic('eye')} ${esc(t('common.view'))}</button>${tx.status !== 'Completed' && tx.status !== 'Carry Forward' && tx.lifecycleStatus !== 'Archived' ? `<button class="btn act-total" data-act="setTotalSpend" data-id="${tx.id}">${esc(t('tx.setTotalSpend'))}</button><button class="btn" data-act="addUse" data-id="${tx.id}">${esc(t('tx.addSpend'))}</button>` : ''}<button class="btn sm icon-only" data-act="viewNote" data-id="${tx.id}" title="${esc(t('tx.viewNote'))}" aria-label="${esc(t('tx.viewNote'))}">${ic('note')}</button><button class="btn sm icon-only act-profile" data-act="profile" data-id="${tx.customerId}" title="${esc(t('common.viewProfile'))}" aria-label="${esc(t('common.viewProfile'))}">${ic('user')}</button>${alarmBtnHtml(tx)}<button class="btn" data-act="viewProofs" data-id="${tx.id}" data-proof-for="${tx.id}" style="display:none">${ic('clip')}</button></div>
  </article>`;
  }).join('');
}
function viewTx(v, top) {
  top.innerHTML = `<button class="btn pri" data-act="newTx">+ ${esc(t('tx.new'))}</button>`;
  const f = ui.tx;
  /* v2.1.5: ফোনে ফিল্টার ব্লক "🔍 ফিল্টার" টগলের পেছনে — ডিফল্টে বন্ধ,
     টেবিলই প্রথমে দেখা যাবে। ডেস্কটপে টগল লুকানো, ফিল্টার সবসময় খোলা। */
  const filtersCollapsed = !ui.tx.filtersOpen && typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width:820px)').matches;
  /* v2.5.2 — সার্চ 🔍 আইকন + ফিল্টার একই সারিতে; সার্চ এখন ফিল্টার
     ব্লকের বাইরে (বন্ধ ফিল্টারেও খোঁজা যায়)। বন্ধ থাকলে ইনপুট লুকানো
     (শুধু ফোনে)। */
  const searchOpenTx = ui.tx.searchOpen || !!f.q;
  v.innerHTML = `${pageActions(`<button class="btn pri" data-act="newTx">+ ${esc(t('tx.new'))}</button>`, ``)}
  <div class="tx-total-strip" id="txStrip">${txStripHtml(txRows())}</div>
  <div class="toolbar"><button class="icon-btn search-toggle" data-act="toggleTxSearch" aria-label="${esc(searchOpenTx ? t('common.close') : t('tx.searchPh'))}">${searchOpenTx ? '✕' : ic('search')}</button><input class="search${searchOpenTx ? '' : ' search-collapsed'}" id="tq" placeholder="${esc(t('tx.searchPh'))}" value="${esc(f.q)}"><select id="ts" class="status-filter" aria-label="${esc(t('tx.allStatus'))}"><option value="">${esc(t('tx.allStatus'))}</option>${['Active', 'Completed', 'Pending', 'Due', 'Carry Forward', 'Archived', 'Paused'].map(s => `<option value="${s}" ${f.status === s ? 'selected' : ''}>${esc(t('status.' + s))}</option>`).join('')}</select><button class="btn sm filter-toggle" id="filterToggle" data-act="toggleFilters">${esc(t('tx.filterToggle'))}</button></div>
  <div class="toolbar tx-filters ${filtersCollapsed ? 'collapsed' : ''}" id="txFilters"><select id="tc"><option value="">${esc(t('tx.allCust'))}</option>${db.customers.map(c => `<option value="${c.id}" ${f.cust === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
  <label class="muted">${esc(t('common.from'))} <input type="date" id="tf" value="${f.from}"></label><label class="muted">${esc(t('common.to'))} <input type="date" id="tt" value="${f.to}"></label>
  <button class="eye-btn icon-only" data-act="toggleMargin" aria-pressed="${ui.showMarginColumn ? 'true' : 'false'}" title="${esc(t(ui.showMarginColumn ? 'dash.hideMargin' : 'dash.showMargin'))}" aria-label="${esc(t(ui.showMarginColumn ? 'dash.hideMargin' : 'dash.showMargin'))}">${ui.showMarginColumn ? ic('eyeOff') : ic('eye')}</button></div>
  <div class="tablewrap" id="tbl">${txTable()}</div>
  <div class="phone-cards" id="tcards">${txCards()}</div>`;
  const upd = () => { $('#tbl').innerHTML = txTable(); $('#tcards').innerHTML = txCards(); $('#txStrip').innerHTML = txStripHtml(txRows()); refreshProofBadges(); };
  $('#tq').oninput = e => { f.q = e.target.value; upd(); };
  $('#tc').onchange = e => { f.cust = e.target.value; upd(); };
  $('#ts').onchange = e => { f.status = e.target.value; upd(); };
  const txDate = (key, val) => { const next = { from: f.from, to: f.to, [key]: val }; if (next.from && next.to && next.from > next.to) { toast(t('rep.dateRangeInvalid'), true); render(); return; } f[key] = val; upd(); };
  $('#tf').onchange = e => txDate('from', e.target.value);
  $('#tt').onchange = e => txDate('to', e.target.value);
}
function txForm(tx, presetCustomerId) {
  if (!db.customers.length) { toast(t('tx.needCustomer'), true); return; }
  const s = db.settings;
  const presetCust = (!tx && presetCustomerId && custById(presetCustomerId)) || db.customers[0];
  const v = tx || { date: C.todayISO(), customerId: presetCust.id, page: presetCust.page, paid: '', rate: s.baseRate, marginPct: s.marginPct, used: 0, status: 'Running', note: '' };
  /* v2.5.5 — Settled স্টেট/লক তুলে দেওয়া হয়েছে: স্ট্যাটাস শুধু
     Running / Completed / Pending / Due। Completed দিলেই বাকি টাকা
     Additional Profit-এ যায় (live) — আলাদা কোনো ধাপ নেই। */
  /* নতুন লেনদেনের আইডি ফর্ম খোলার সময়ই ঠিক হয় — যাতে সংরক্ষণের
     আগেও প্রুফ attach করা যায় (প্রুফ tx id দিয়ে বাঁধা থাকে)। */
  const formTxId = tx ? tx.id : C.uid();
  const moneyHistory = !!(tx && Model && Model.hasProtectedHistory(db, tx)); /* v2.8.12: same protected-history trigger as bridge — no active-lots bypass */
  modal({
    onClose: () => { if (!tx && !db.tx.some(x=>x.id===formTxId)) { /* v2.8.6 (S) proof orphan cleanup on cancel */ proofList(formTxId).then(items=>items.forEach(p=>proofDelete(formTxId,p.id).catch(()=>{}))).catch(()=>{}); } },
    title: tx ? t('tx.edit') : t('tx.new'), wide: true,
    extraFooter: tx ? `<button class="btn sm danger icon-only" data-act="delTxForm" data-id="${tx.id}" title="${esc(t('tx.deleteTx'))}" aria-label="${esc(t('tx.deleteTx'))}">🗑</button>` : '',
    body: `<div class="form"><label>${esc(t('tx.dateLabel'))}<input type="date" name="date" value="${v.date}"></label>
      <label>${esc(t('tx.custLabel'))}<select name="customerId">${db.customers.map(c => `<option value="${c.id}" ${c.id === v.customerId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      ${tx ? '' : '<div class="full" id="depositBox"></div>'}
      <label>${esc(t('p2.campaignName'))}<input name="campaignName" value="${esc(v.campaignName || '')}" placeholder="${esc(t('p2.campaignNamePh'))}"></label>
      <label>${esc(t('p2.country'))}<input name="country" value="${esc(v.country || '')}"></label>
      <label>${esc(t('tx.pageLabel'))}<input name="page" value="${esc(v.page)}"></label>
      <label>${esc(t('p2.lifecycle'))}<select name="lifecycleStatus">${['Running','Paused','Completed','Archived'].map(x=>`<option value="${x}" ${x===(tx&&Model?Model.lifecycleOf(tx):'Running')?'selected':''}>${esc(t('status.'+x))}</option>`).join('')}</select></label>
      <details class="full meta-fold" ${tx&&tx.metaBindingStatus==='active'?'open':''}><summary>${esc(t('p2.metaBinding'))} <small class="muted">${esc(tx&&tx.metaBindingStatus==='active'?t('p2.bound'):t('p2.unbound'))}</small><span class="chev">▾</span></summary><p class="hint" style="margin:4px 0 0">${esc(t('p2.metaBindingHint'))}</p><div class="form" style="margin-top:8px">
      <label>${esc(t('p2.metaCampaignId'))}<input name="metaCampaignId" value="${esc(v.metaCampaignId || '')}" inputmode="numeric"></label>
      <label>${esc(t('p2.metaCampaignName'))}<input name="metaCampaignName" value="${esc(v.metaCampaignName || '')}"></label>
      <label>${esc(t('p2.metaAccountId'))}<input name="metaAdAccountId" value="${esc(v.metaAdAccountId || '')}" inputmode="numeric"></label>
      <label>${esc(t('p2.metaAccountName'))}<input name="metaAdAccountName" value="${esc(v.metaAdAccountName || '')}"></label>
      <label class="full check-row"><input type="checkbox" name="bindingConfirm"> ${esc(t('p2.bindingConfirm'))}</label></div></details>
      <label>${esc(t('tx.paidLabel'))}<input type="number" step="any" name="paid" value="${v.paid}"></label>
      <label>${esc(t('tx.rateLabel'))}<input type="number" step="any" name="rate" value="${v.rate}"></label>
      <label>${esc(t('tx.marginLabel'))}<input type="number" step="any" name="marginPct" value="${v.marginPct}"></label>
      <label>${esc(t('tx.usedLabel'))}<input type="number" step="any" name="used" value="${v.used}"></label>
      <label>${esc(t('tx.statusLabel'))}<select name="status">${['Running', 'Completed', 'Pending', 'Due', 'Carry Forward'].map(x => `<option value="${x}" ${x === v.status ? 'selected' : ''}>${esc(t('status.' + x))}</option>`).join('')}</select></label>
      <label class="full">${esc(t('tx.noteLabel'))}<input name="note" value="${esc(v.note)}"></label>
      <div class="full"><div class="row"><button type="button" class="btn sm" data-act="attachProof" data-id="${formTxId}">${esc(t('proof.attach'))}</button><span class="muted" id="proofCountLbl"></span></div><input type="file" id="proofInput" accept="image/*" capture="environment" style="display:none"><div class="hint">${esc(t('proof.localOnly'))}</div></div>
      ${moneyHistory ? `<div class="full hint">${esc(t('p2.ownerCorrectionHint'))}</div><label class="full check-row"><input type="checkbox" name="correctionConfirm"><span>${esc(t('p2.ownerCorrection'))}</span></label><label class="full">${esc(t('p2.reason'))}<input name="correctionReason" placeholder="${esc(t('p2.correctionReasonRequired'))}"></label>` : ''}
      <div class="full preview" id="pv"></div></div>`,
    onOpen: ov => {
      let formMarginRevealed = false; /* v2.8.12: resets every form open/close */
      ov.addEventListener('click', e => { if (e.target.closest('[data-margin-info]')) { formMarginRevealed = !formMarginRevealed; pv(); } });
      const g = n => ov.querySelector(`[name=${n}]`);
      const pv = () => {
        const depSel = ov.querySelector('[name=depositType]');
        if (depSel && depSel.value === 'carry') {
          /* v2.7.1 — carried campaign: paid = the BDT value of the
             carried dollars (split from the source's own rate/margin),
             no NEW margin is charged, the full BDT value is the
             campaign's money. */
          const c = custById(g('customerId').value);
          const srcSel = ov.querySelector('[name=carrySource]');
          const split = c ? (Model ? Model.carryForwardSplit(db, c, srcSel ? srcSel.value : undefined) : C.carryForwardSplit(db, c, srcSel ? srcSel.value : undefined)) : null;
          if (split && split.ok) {
            ov.querySelector('#pv').innerHTML = `<div class="margin-tint"><small>${esc(t('cf.previewBasis'))} ${bdt(split.paid)}</small><b>৳0</b></div><div><small>${esc(t('tx.previewNet'))}</small><b>${bdt(split.paid)}</b></div><div><small>${esc(t('tx.previewDollars'))}</small><b>${usd(split.dollars)}</b></div><div><small>${esc(t('tx.previewPerDollar'))}</small><b>—</b></div>`;
          } else {
            ov.querySelector('#pv').innerHTML = `<div><small>${esc(t('cf.depositCarry'))}</small><b>—</b></div>`;
          }
          return;
        }
        const k = K({ paid: g('paid').value, rate: g('rate').value, marginPct: g('marginPct').value, marginExplicit: true, used: g('used').value });
        ov.querySelector('#pv').innerHTML = `<div class="margin-tint"><small>${esc(t('tx.previewMargin'))} (${N(k.marginPct)}%) <button type="button" class="margin-info-btn" data-margin-info title="${esc(t('p2.marginInfo'))}" aria-label="${esc(t('p2.marginInfo'))}">ⓘ</button></small><b>${formMarginRevealed ? bdt(k.marginCost) : '৳•••'}</b>${formMarginRevealed ? `<small class="muted">${esc(t('p2.marginFormula').replace('{pct}', N(k.marginPct)))}</small>` : ''}</div><div><small>${esc(t('tx.previewNet'))}</small><b>${bdt(k.net)}</b></div><div><small>${esc(t('tx.previewDollars'))}</small><b>${usd(k.dollars)}</b></div><div><small>${esc(t('tx.previewPerDollar'))}</small><b>${bdt(k.perDollarCommission)}</b></div>`;
      };
      /* v2.7.1 — Carry Forward: a NEW campaign for a customer with
         held carried-forward dollars offers the deposit choice
         (regular ৳ deposit / carried dollars). The choice defaults
         to Regular — the held credit is NEVER auto-consumed.
         REFINEMENT (user 10 Dec 2026 ~04:28): a regular-funded new
         campaign leaves the held credit untouched; only a campaign
         created with deposit type 'Carry forward' USES it. With
         several held credits she picks WHICH one (source campaign +
         amount); consuming one finalizes ONLY its source. Edit mode
         (existing campaign) never shows this box. No held credit →
         the box stays empty and the form is unchanged. */
      const renderDeposit = () => {
        const box = ov.querySelector('#depositBox');
        if (!box) return;
        if (tx) { box.innerHTML = ''; pv(); return; }
        const c = custById(g('customerId').value);
        const entries = c ? C.heldEntries(c) : [];
        if (!entries.length) { box.innerHTML = ''; ['paid', 'rate', 'marginPct'].forEach(n => { if (g(n)) g(n).disabled = false; }); pv(); return; }
        const held = C.heldCredit(c);
        const srcPicker = entries.length > 1
          ? `<label style="display:none;margin-top:6px" id="carrySrcLbl">${esc(t('cf.carrySourceLabel'))}<select name="carrySource" style="margin-top:4px">${entries.map(e => { const stx = db.tx.find(x => x.id === e.sourceTxId); return `<option value="${esc(e.sourceTxId)}">${esc(stx ? campCode(stx) : '')} · ${esc(e.sourceName || '')}${e.sourcePage ? ' · ' + esc(truncWords(e.sourcePage, 4)) : ''} · ${fdate(e.date)} — ${usd(e.amount)}</option>`; }).join('')}</select></label>`
          : `<input type="hidden" name="carrySource" value="${esc(entries[0].sourceTxId)}">`;
        box.innerHTML = `<div class="card" style="margin:0;padding:10px 12px"><label style="display:block;margin-bottom:6px">${esc(t('cf.depositTitle'))}<select name="depositType" style="margin-top:4px"><option value="regular">${esc(t('cf.depositRegular'))}</option><option value="carry">${esc(t('cf.depositCarry'))}</option></select></label><div class="hint">${esc(t('cf.heldAvailable').replace('{amount}', usd(held)))}</div>${srcPicker}<div class="hint" id="carryHint" style="display:none">${esc(t('cf.depositCarryHint'))}</div></div>`;
        const dep = box.querySelector('[name=depositType]');
        const syncDep = () => {
          const isCarry = dep.value === 'carry';
          const srcLbl = box.querySelector('#carrySrcLbl');
          if (srcLbl) srcLbl.style.display = isCarry ? '' : 'none';
          box.querySelector('#carryHint').style.display = isCarry ? '' : 'none';
          ['paid', 'rate', 'marginPct'].forEach(n => { g(n).disabled = isCarry; });
          pv();
        };
        dep.addEventListener('change', syncDep);
        const srcSel = box.querySelector('[name=carrySource]');
        if (srcSel) srcSel.addEventListener('change', pv);
      };
      renderDeposit();
      ov.oninput = pv; pv();
      let prevCustId = g('customerId').value;
      g('customerId').onchange = e => { const c = custById(e.target.value); const prev = custById(prevCustId); if (c && (!g('page').value.trim() || (prev && g('page').value.trim() === String(prev.page || '').trim()))) g('page').value = c.page || ''; prevCustId = e.target.value; renderDeposit(); }; /* v2.8.6 (S): manually typed Page is never wiped */
      const lbl = ov.querySelector('#proofCountLbl');
      const updLbl = async () => { if (lbl) { const n = await proofCount(formTxId); lbl.textContent = n > 0 ? '📎' + n : ''; } };
      updLbl();
      const inp = ov.querySelector('#proofInput');
      if (inp) inp.addEventListener('change', async e => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try { await proofAdd(formTxId, file); toast(t('proof.added')); updLbl(); }
        catch (err) { toast(t('proof.invalid'), true); }
      });
    },
    onSave: async d => {
      if (!d.date) { toast(t('tx.invalidDate'), true); return false; }
      /* v2.8.6 (S): full snapshot — any failure after mutation rolls
         back in place, never a half-saved record. */
      const dbSnapshot = JSON.stringify(db);
      const rollback = msg => { const restored = JSON.parse(dbSnapshot); for (const k of Object.keys(db)) delete db[k]; Object.assign(db, restored); if (tx) tx = db.tx.find(x => x.id === formTxId) || tx; toast(msg, true); return false; };
      if (d.date > C.todayISO() && !(await confirmBox(esc(t('tx.futureDateWarn'))))) return false;
      const metaIdIn = String(d.metaCampaignId || '').trim();
      const metaChanged = tx ? (metaIdIn !== String(tx.metaCampaignId || '').trim() || String(d.metaAdAccountId||'').trim() !== String(tx.metaAdAccountId||'').trim()) : !!metaIdIn;
      if (metaIdIn && (!tx || (Model && Model.isPendingCampaign(tx)))) { toast(t('p2.pendingSync') + ' — ' + t('p2.metaBinding'), true); return false; }
      if (metaChanged && metaIdIn && !d.bindingConfirm) { toast(t('p2.bindingConfirm'), true); return false; }
      if ((metaIdIn && !/^\d+$/.test(metaIdIn)) || (String(d.metaAdAccountId || '').trim() && !/^\d+$/.test(String(d.metaAdAccountId).trim()))) { toast(t('p2.invalidMetaId'), true); return false; }
      if (d.depositType !== 'carry' && (String(d.marginPct == null ? '' : d.marginPct).trim() === '' || !(+d.marginPct >= 0 && +d.marginPct < 100))) { toast(t('p2.invalidMargin'), true); return false; }
      if (+d.used < 0) { toast(t('tx.invalidSpend'), true); return false; }
      const lifeSel = d.lifecycleStatus || 'Running';
      const comboOk = d.status === 'Carry Forward' ? lifeSel !== 'Archived'
        : d.status === 'Completed' ? (lifeSel === 'Completed' || lifeSel === 'Archived')
        : d.status === 'Pending' ? (lifeSel === 'Running' || lifeSel === 'Paused')
        : (lifeSel === 'Running' || lifeSel === 'Paused');
      if (!comboOk) { toast(t('p2.invalidCombo'), true); return false; }
      if (tx && d.status === 'Carry Forward' && Model && lifeSel !== Model.lifecycleOf(tx) && Model.lifecycleOf(tx) !== 'Completed') { toast(t('p2.invalidCombo'), true); return false; }
      let ownerCorrection = false;
      if (tx && Model && Model.hasProtectedHistory(db, tx)) {
        const moneyChanged = Math.abs((+d.paid||0)-(+tx.paid||0))>0.004 || Math.abs((+d.rate||0)-(+tx.rate||0))>0.0001 || Math.abs((+d.marginPct||0)-(+tx.marginPct||0))>0.0001 || Math.abs((+d.used||0)-(+tx.used||0))>0.004 || d.customerId !== tx.customerId;
        if (moneyChanged) {
          if (!d.correctionConfirm || !String(d.correctionReason || '').trim()) { toast(t('p2.correctionReasonRequired'), true); return false; }
          ownerCorrection = true;
        }
      }
      /* v2.7.0 — Carry Forward: a NEW campaign funded from the
         customer's held carried-forward dollars skips the ৳ deposit
         checks entirely (no margin, no rate). */
      const isCarryNew = !tx && d.depositType === 'carry';
      if (!isCarryNew) {
        /* v2.8.11: editing may set paid to 0 (owner correction);
           a brand-new campaign still needs a positive deposit. */
        if (String(d.paid == null ? '' : d.paid).trim() === '' || (tx ? !(+d.paid >= 0) : !(+d.paid > 0))) { toast(t('tx.invalidPaid'), true); return false; }
        if (!(+d.rate > 0)) { toast(t('tx.invalidRate'), true); return false; }
      }
      const rec = { date: d.date, customerId: d.customerId, campaignName: String(d.campaignName||'').trim(), country: String(d.country||'').trim(), page: d.page.trim(), paid: +d.paid, rate: +d.rate, marginPct: +d.marginPct || 0, marginExplicit: true, used: +d.used || 0, status: d.status, note: d.note.trim() };
      if (!isCarryNew && rec.used > 0 && rec.used > K(rec).dollars + C.EPS && !(await confirmBox(esc(t('tx.usedOverWarn'))))) return false;
      if (tx) {
        const oldUsed = +tx.used || 0, oldPaid = +tx.paid || 0;
        let oldStatus = tx.status;
        let correctionChanged = [];
        if (ownerCorrection) {
          /* Append-only owner correction first (atomic in the model);
             the form then applies label/status changes on the fresh
             record. Money/customer fields are stripped from rec so
             the corrected projection is never overwritten. */
          const corr = Model.correctCampaignMoney(db, { campaignId: tx.id, paid: +d.paid, rate: +d.rate, marginPct: +d.marginPct || 0, used: +d.used || 0, customerId: d.customerId, confirmed: true, reason: String(d.correctionReason).trim(), actor: actor(), idempotencyKey: 'ui-money-correction:' + tx.id + ':' + Date.now() });
          if (!corr.ok) return rollback(spendErrorText(corr.error));
          correctionChanged = corr.changed || [];
          tx = db.tx.find(x => x.id === formTxId) || tx;
          oldStatus = tx.status;
          delete rec.paid; delete rec.rate; delete rec.marginPct; delete rec.marginExplicit; delete rec.used; delete rec.customerId;
        }
        /* v2.7.1 — Carry Forward is a HOLDING status: the campaign
           keeps its ORIGINAL numbers; the leftover is HELD (not
           moved) until a new campaign actually USES it. Flipping
           away voids the hold; flipping to (or staying in) Carry
           Forward re-holds the current leftover. The leftover is
           validated from the NEW values BEFORE anything is mutated
           — a $0 leftover cannot be carried, the save is blocked. */
        const wasCarryFwd = oldStatus === 'Carry Forward';
        const toCarryFwd = rec.status === 'Carry Forward';
        if (toCarryFwd) {
          const lf = C.carryForwardLeftover({ ...tx, ...rec }, db.settings);
          if (!(lf > 0)) { toast(t('cf.noLeftover'), true); return false; }
        }
        let modelChangedList = correctionChanged; if (wasCarryFwd) { const vr = Model ? Model.voidCarryForward(db, tx, {actor:actor(), reason:'Status changed in campaign form'}) : null; if (!Model) C.voidCarryForward(db, tx); if (vr) modelChangedList = Model.mergeChanged(modelChangedList, vr.changed); }
        Object.assign(tx, rec);
        let cfCarried = false;
        if (toCarryFwd) { const ar = Model ? Model.applyCarryForward(db, tx, {actor:actor()}) : C.applyCarryForward(db, tx); cfCarried = ar.ok; if (Model && ar.changed) modelChangedList = Model.mergeChanged(modelChangedList, ar.changed); if (!ar.ok) return rollback(t('cf.noLeftover')); }
        /* v2.6.0 (alarm) — Completed হলে অ্যালার্ম অটো-বাতিল (OS
           শিডিউলও বাতিল); ব্যবহারকারীকে জানানো হয়। v2.7.0 —
           Carry Forward-ও শেষ স্ট্যাটাস: অ্যালার্ম একইভাবে বাতিল। */
        let alarmCancelled = false;
        if (rec.status === 'Completed' && Alarm && Alarm.applyCompleted(tx)) {
          alarmCancelled = true;
          Alarm.cancel(tx.id).catch(() => {});
          audit('alarm.cancel', custName(tx.customerId) + ' — Completed');
        } else if (rec.status === 'Carry Forward' && tx.alarm && tx.alarm.enabled === true) {
          tx.alarm.enabled = false;
          alarmCancelled = true;
          if (Alarm && Alarm.cancel) Alarm.cancel(tx.id).catch(() => {});
          audit('alarm.cancel', custName(tx.customerId) + ' — Carry Forward');
        }
        if (Model && d.lifecycleStatus && d.lifecycleStatus !== Model.lifecycleOf(tx) && rec.status !== 'Carry Forward') {
          const lr = Model.setLifecycle(db, tx, d.lifecycleStatus, { actor: actor(), confirmed: true, reason: 'Campaign form' });
          if (!lr.ok) return rollback(spendErrorText(lr.error));
          modelChangedList = Model.mergeChanged(modelChangedList, lr.changed);
          if (d.lifecycleStatus === 'Archived' && Alarm && Alarm.cancel) Alarm.cancel(tx.id).catch(()=>{});
        }
        if (Model && metaChanged) {
          if (metaIdIn) {
            const br = Model.bindMetaCampaign(db, tx, { metaCampaignId: metaIdIn, metaCampaignName: String(d.metaCampaignName||'').trim(), metaAdAccountId: String(d.metaAdAccountId||'').trim(), metaAdAccountName: String(d.metaAdAccountName||'').trim(), country: rec.country, pageName: rec.page }, { confirmed: true, metaCampaignId: metaIdIn, campaignId: tx.id }, { actor: actor() });
            if (!br.ok) return rollback(spendErrorText(br.error));
            modelChangedList = Model.mergeChanged(modelChangedList, br.changed);
          } else if (tx.metaBindingStatus === 'active') {
            const ur = Model.unbindMetaCampaign(db, tx, { actor: actor(), reason: 'Unbound in campaign form' });
            if (!ur.ok) return rollback(spendErrorText(ur.error));
            modelChangedList = Model.mergeChanged(modelChangedList, ur.changed);
          }
        }
        if (rec.status === 'Carry Forward' && d.lifecycleStatus && Model && d.lifecycleStatus !== Model.lifecycleOf(tx)) toast(t('tx.lifecycleCarryWarn'), true);
        if (!metaChanged && tx) { /* v2.8.6 (S): Meta name-only edits are saved too */
          tx.metaCampaignName = String(d.metaCampaignName || '').trim();
          tx.metaAdAccountName = String(d.metaAdAccountName || '').trim();
        }
        if (Model) { const au = Model.appendAudit(db,{action:'campaign.edit',entityType:'campaign',entityId:tx.id,customerId:tx.customerId,campaignId:tx.id,oldValue:{status:oldStatus,used:oldUsed,paid:oldPaid},newValue:{status:tx.status,campaignName:tx.campaignName,country:tx.country,page:tx.page},actor:actor(),idempotencyKey:'campaign-edit:'+tx.id+':'+Date.now()}); modelChangedList = Model.mergeChanged(modelChangedList, au.changed); }
        const custChanged = wasCarryFwd || cfCarried;
        await commit(alarmCancelled && rec.status === 'Completed' ? t('alarm.autoCancelled') : t('tx.updated'), Model ? Model.mergeChanged([{ type: 'tx', id: tx.id }].concat(custChanged ? [{ type: 'customers', id: tx.customerId }] : []), modelChangedList) : [{ type: 'tx', id: tx.id }].concat(custChanged ? [{ type: 'customers', id: tx.customerId }] : []));
        const nm = custName(tx.customerId);
        audit('tx.edit', oldUsed !== (+tx.used || 0) ? nm + ': Used $' + oldUsed.toFixed(2) + ' → $' + (+tx.used || 0).toFixed(2)
          : oldPaid !== (+tx.paid || 0) ? nm + ': Paid ৳' + N(oldPaid) + ' → ৳' + N(tx.paid)
          : oldStatus !== rec.status ? nm + ': ' + oldStatus + ' → ' + rec.status : nm);
      }
      else if (isCarryNew) {
        /* v2.7.1 REFINEMENT — only a campaign created with deposit
           type 'Carry forward' USES the held fund. A regular-funded
           campaign leaves it untouched (the plain else branch below
           never touches the held credit). The chosen held credit
           (the single entry, or the one picked in the source picker)
           is taken in FULL; its source campaign finalizes to
           Completed with Received = Used and Paid = the BDT of the
           used dollars. The new campaign is a normal tx: paid = the
           BDT of the carried dollars (source's own rate/margin),
           used from the form, carriedFrom = the source for the
           "Includes ..." line. */
        const c = custById(d.customerId);
        if (!c) { toast(t('cf.invalidAmount'), true); return false; }
        const entries = C.heldEntries(c);
        const sourceTxId = d.carrySource || (entries.length === 1 ? entries[0].sourceTxId : undefined);
        if (!sourceTxId) { toast(t('cf.invalidAmount'), true); return false; }
        const split = Model ? Model.carryForwardSplit(db, c, sourceTxId) : C.carryForwardSplit(db, c, sourceTxId);
        if (!split.ok) { toast(t('cf.invalidAmount'), true); return false; }
        if ((+d.used || 0) > split.dollars + C.EPS && !(await confirmBox(esc(t('tx.usedOverWarn'))))) return false;
        if (d.status === 'Carry Forward' && !(split.dollars - (+d.used || 0) > C.EPS)) { toast(t('cf.noLeftover'), true); return false; }
        /* v2.8.6: a carry-funded campaign cannot be created directly
           Completed — carried leftover would become Additional Profit. */
        if (d.status === 'Completed') { toast(t('cf.invalidAmount'), true); return false; }
        const sourceTx = db.tx.find(x=>x.id===sourceTxId);
        const crossBusiness = !!(sourceTx && sourceTx.page && d.page.trim() && sourceTx.page.trim() !== d.page.trim());
        if (crossBusiness && !(await confirmBox(esc(t('p2.crossBusinessConfirm')) + '<br>' + esc(sourceTx.page) + ' → ' + esc(d.page.trim()) + ' · ' + usd(split.dollars)))) return false;
        const nt = { id: formTxId, createdAt: new Date().toISOString(), date: d.date, customerId: d.customerId, campaignName: String(d.campaignName||'').trim(), country: String(d.country||'').trim(), page: d.page.trim(), paid: split.paid, rate: split.rate, marginPct: split.marginPct, marginExplicit: split.marginExplicit !== false, used: 0, status: d.status, lifecycleStatus: d.lifecycleStatus || 'Running', note: d.note.trim(), carriedFrom: split.sources || [] };
        if (Model) Model.preparePendingCampaign(nt);
        db.tx.push(nt);
        const use = Model ? Model.consumeCarryForward(db, c, sourceTxId, nt, { actor: actor(), crossBusiness, crossBusinessConfirmed: crossBusiness, reason: crossBusiness ? 'Cross-business carry confirmed in campaign form' : 'Carry-forward campaign created', date: d.date }) : null;
        if (!use || !use.ok) return rollback(t('cf.invalidAmount'));
        let changedList = Model.mergeChanged([{ type: 'tx', id: nt.id }, { type: 'customers', id: nt.customerId }], use.changed || []);
        if ((+d.used || 0) > 0) {
          const er = Model.recordExpense(db, { tx: nt, amountUsd: +d.used, date: d.date, kind: 'manual', actor: actor(), reason: 'Initial used amount on carry-forward campaign', skipEligibility: true, idempotencyKey: 'initial-expense:' + nt.id });
          if (!er.ok) return rollback(spendErrorText(er.error));
          changedList = Model.mergeChanged(changedList, er.changed);
        }
        if (nt.status === 'Carry Forward') { /* v2.8.6 (S): carry-funded again -> new leftover held */
          const ar2 = Model.applyCarryForward(db, nt, { actor: actor() });
          if (!ar2.ok) return rollback(t('cf.noLeftover'));
          changedList = Model.mergeChanged(changedList, ar2.changed || []);
        }
        const au = Model.appendAudit(db,{action:'campaign.add',entityType:'campaign',entityId:nt.id,customerId:nt.customerId,campaignId:nt.id,newValue:{campaignName:nt.campaignName,page:nt.page,carryForwardUsd:use.applied},actor:actor(),idempotencyKey:'campaign-add:'+nt.id});
        changedList = Model.mergeChanged(changedList, au.changed);
        await commit(t('tx.added'), changedList);
        tryReservePendingNumbers().catch(()=>{});
        audit('tx.add', custName(nt.customerId) + ': ' + t('cf.carryFrom').replace('{name}', use.sources.map(s => s.sourceName).join(', ')) + ' ' + usd(use.applied));
      }
      else {
        if (rec.status === 'Carry Forward' && !(C.carryForwardLeftover(rec, db.settings) > 0)) { toast(t('cf.noLeftover'), true); return false; }
        const nt = { id: formTxId, createdAt: new Date().toISOString(), ...rec, used: 0, lifecycleStatus: d.lifecycleStatus || 'Running' };
        if (Model) Model.preparePendingCampaign(nt);
        db.tx.push(nt);
        let changedList = [{ type: 'tx', id: nt.id }];
        if (Model) {
          const lot = Model.recordDepositLot(db, { tx: nt, kind: 'initial', paidBdt: rec.paid, marginPct: rec.marginPct, marginExplicit: true, rate: rec.rate, date: rec.date, actor: actor(), idempotencyKey: 'initial-lot:' + nt.id, reason: 'Initial campaign deposit' });
          if (!lot.ok) return rollback(spendErrorText(lot.error));
          changedList = Model.mergeChanged(changedList, lot.changed);
          if ((+d.used || 0) > 0) {
            const er = Model.recordExpense(db, { tx: nt, amountUsd: +d.used, date: rec.date, kind: 'manual', actor: actor(), reason: 'Initial used amount on new campaign', skipEligibility: true, idempotencyKey: 'initial-expense:' + nt.id });
            if (!er.ok) return rollback(spendErrorText(er.error));
            changedList = Model.mergeChanged(changedList, er.changed);
          }
          if (nt.status === 'Carry Forward') { /* v2.8.6 (S): new campaign directly Carry Forward -> held credit created */
            const ar3 = Model.applyCarryForward(db, nt, { actor: actor() });
            if (!ar3.ok) return rollback(t('cf.noLeftover'));
            changedList = Model.mergeChanged(changedList, ar3.changed || []);
          }
          const au = Model.appendAudit(db,{action:'campaign.add',entityType:'campaign',entityId:nt.id,customerId:nt.customerId,campaignId:nt.id,newValue:{campaignName:nt.campaignName,page:nt.page,paidBdt:nt.paid},actor:actor(),idempotencyKey:'campaign-add:'+nt.id});
          changedList = Model.mergeChanged(changedList, au.changed);
        } else { nt.used = rec.used; if (nt.status === 'Carry Forward') C.applyCarryForward(db, nt); }
        await commit(t('tx.added'), changedList);
        tryReservePendingNumbers().catch(()=>{});
        audit('tx.add', custName(nt.customerId) + ': ৳' + N(nt.paid) + ' → $' + K(nt).dollars.toFixed(2));
      }
    }
  });
}
function spendErrorText(code) {
  const c = String(code || '');
  if (c.includes('completed') || c.includes('archived') || c.includes('not-running')) return t('spendErr.blocked');
  if (c.includes('reason')) return t('spendErr.reason');
  return t('spendErr.generic');
}
/* v2.8.11 owner delete: financial history never hard-blocks deletion.
   Confirm tick + reason are required; the model tombstones the record,
   retires its CAMP/customer code, voids held carry, preserves
   lots/events/allocations/audit, and writes an audit event. */
function ownerDeleteTx(id) {
  const tx = db.tx.find(x => x.id === id); if (!tx) return;
  const label = custName(tx.customerId) + ' · ' + campLabelCode(tx) + ' · ৳' + N(tx.paid);
  modal({
    title: t('common.delete'), saveLabel: t('common.delete'),
    body: `<p style="margin-top:0"><b>${esc(label)}</b></p><p class="hint">${esc(t('p2.deleteHistoryHint'))}</p><div class="form"><label class="full check-row"><input type="checkbox" name="deleteConfirm"><span>${esc(t('p2.deleteConfirmTick'))}</span></label><label class="full">${esc(t('p2.deleteReason'))}<input name="deleteReason"></label></div>`,
    onSave: async d => {
      if (!d.deleteConfirm || !String(d.deleteReason || '').trim()) { toast(t('p2.correctionReasonRequired'), true); return false; }
      const reason = String(d.deleteReason).trim();
      if (Alarm) Alarm.cancel(id).catch(() => {});
      if (Model) {
        const r = Model.deleteCampaign(db, { campaignId: id, confirmed: true, reason, actor: actor(), idempotencyKey: 'ui-delete-campaign:' + id + ':' + Date.now() });
        if (!r.ok) { toast(spendErrorText(r.error), true); return false; }
        for (const tb of (r.tombstones || [])) Sync.markDeleted(db, tb.type, tb.id);
        await commit(t('tx.deleted'), r.changed);
      } else {
        const wasCf = tx.status === 'Carry Forward';
        if (wasCf) C.voidCarryForward(db, tx);
        db.tx = db.tx.filter(x => x.id !== id);
        Sync.markDeleted(db, 'tx', id);
        await commit(t('tx.deleted'), wasCf ? [{ type: 'customers', id: tx.customerId }] : undefined);
      }
      audit('tx.delete', label + ' — ' + reason);
    }
  });
}
function ownerDeleteCustomer(id) {
  const c = custById(id); if (!c) return;
  const n = db.tx.filter(tx => tx.customerId === id).length;
  modal({
    title: t('common.delete'), saveLabel: t('common.delete'),
    body: `<p style="margin-top:0"><b>${esc(c.name)}</b> · ${n} ${esc(t('rep.txCol'))}</p><p class="hint">${esc(t('p2.deleteCustomerHistoryHint'))}</p><div class="form"><label class="full check-row"><input type="checkbox" name="deleteConfirm"><span>${esc(t('p2.deleteConfirmTick'))}</span></label><label class="full">${esc(t('p2.deleteReason'))}<input name="deleteReason"></label></div>`,
    onSave: async d => {
      if (!d.deleteConfirm || !String(d.deleteReason || '').trim()) { toast(t('p2.correctionReasonRequired'), true); return false; }
      const reason = String(d.deleteReason).trim();
      const campaignIds = db.tx.filter(tx => tx.customerId === id).map(tx => tx.id);
      if (Alarm) campaignIds.forEach(cid => Alarm.cancel(cid).catch(() => {}));
      if (Model) {
        const r = Model.deleteCustomer(db, { customerId: id, confirmed: true, reason, actor: actor(), idempotencyKey: 'ui-delete-customer:' + id + ':' + Date.now() });
        if (!r.ok) { toast(spendErrorText(r.error), true); return false; }
        for (const tb of (r.tombstones || [])) Sync.markDeleted(db, tb.type, tb.id);
        custPhotoDeleteBestEffort(id);
        await commit(t('cust.deleted'), r.changed);
      } else {
        db.tx = db.tx.filter(x => x.customerId !== id);
        db.customers = db.customers.filter(x => x.id !== id);
        Sync.markDeleted(db, 'customers', id);
        campaignIds.forEach(cid => Sync.markDeleted(db, 'tx', cid));
        custPhotoDeleteBestEffort(id);
        await commit(t('cust.deleted'));
      }
      audit('customer.delete', c.name + ' — ' + reason);
    }
  });
}

function addUse(id) {
  const tx = db.tx.find(x => x.id === id); if (!tx) return; if (tx.status === 'Completed' || tx.status === 'Carry Forward' || (Model && Model.lifecycleOf(tx) === 'Archived')) { toast(t('p2.spendBlocked'), true); return; } const k = K(tx);
  /* v2.1.5: দ্রুত চিপ ($5 / $10 / গতবারের অঙ্ক — গতবারেরটা settings-এ
     মনে রাখা হয়), সংখ্যা কিবোর্ড, Enter চাপলেই Save। */
  const lastAmt = +(db.settings.lastSpendAmt || 0);
  const chips = [5, 10].map(a => `<button type="button" class="chip" data-amt="${a}">$${a}</button>`).join('') + (lastAmt > 0 ? `<button type="button" class="chip" data-amt="${lastAmt}">${esc(t('tx.lastChip'))} $${lastAmt}</button>` : '');
  modal({
    title: t('tx.addSpendTitle'), saveLabel: t('tx.addSpendBtn'), sheet: true,
    body: `<p class="muted" style="margin-top:0"><b>${esc(custName(tx.customerId))}</b> · ${esc(campLabelCode(tx))} · ${esc(truncWords(tx.page||'', 4))} — ${esc(t('tx.spentSoFar'))} ${usd(k.usedShown)}, ${esc(t('tx.left'))} ${usd(k.remaining)}</p><div class="chips">${chips}</div><div class="form"><label class="full">${esc(t('tx.addSpendLabel'))}<input type="number" step="any" name="amt" placeholder="3.50" inputmode="decimal"></label><label class="full">${esc(t('tx.spendDate'))}<input type="date" name="spendDate" value="${C.todayISO()}"></label><label class="full">${esc(t('p2.reason'))}${(tx.lifecycleStatus==='Paused'||tx.status==='Pending') ? ' *' : ''}<input name="reason" placeholder="${(tx.lifecycleStatus==='Paused'||tx.status==='Pending') ? esc(t('spendErr.reason')) : ''}"></label><div class="full hint" id="spendPreview">${esc(t('tx.newLeft'))}: ${usd(k.remaining)}</div><label class="full check-row"><input type="checkbox" name="confirmSpend"><span>${esc(t('p2.confirmSpend'))}</span></label></div>`,
    onOpen: ov => {
      ov.querySelectorAll('.chip').forEach(ch => ch.onclick = () => { ov.querySelector('[name=amt]').value = ch.dataset.amt; ov.querySelector('[name=amt]').focus(); });
      const inp = ov.querySelector('[name=amt]');
      inp.addEventListener('input', () => { const p = ov.querySelector('#spendPreview'); if (p) p.textContent = t('tx.newLeft') + ': ' + usd(k.remaining - (+inp.value || 0)); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ov.querySelector('[data-m=save]').click(); } });
    },
    onSave: async d => { const a = +d.amt; if (!(a > 0)) { toast(t('tx.invalidSpend'), true); return false; } if (!d.confirmSpend) { toast(t('p2.confirmSpend'), true); return false; } const elig = Model ? Model.expenseEligibility(tx,'manual') : {ok:true}; if (!elig.ok) { toast(spendErrorText(elig.reason), true); return false; } if (elig.requiresReason && !String(d.reason||'').trim()) { toast(t('spendErr.reason'), true); return false; } const oldUsed = +tx.used || 0; let changedList=[{type:'tx',id:tx.id}]; if (Model) { const r=Model.recordExpense(db,{tx,amountUsd:a,date:d.spendDate||C.todayISO(),kind:'manual',actor:actor(),reason:String(d.reason||'').trim()||'Manual Add Spend',createOpeningIfNeeded:true,idempotencyKey:'manual-add:'+tx.id+':'+Date.now()+':'+a}); if(!r.ok){toast(spendErrorText(r.error),true);return false;} changedList=Model.mergeChanged(changedList,r.changed); } else tx.used = oldUsed + a; db.settings.lastSpendAmt = a; await commit(t('tx.addedSpend'), changedList); audit('tx.spend', custName(tx.customerId) + ' ' + campCode(tx) + ': Used $' + oldUsed.toFixed(2) + ' → $' + tx.used.toFixed(2)); }
  });
}
/* v2.4.0: মোট খরচ — এ পর্যন্ত মোট কত খরচ হয়েছে তা সরাসরি লিখলেই
   হয় (আগে "ব্যালান্স" নামে বাকি টাকা লিখতে হতো — বিভ্রান্তিকর
   ছিল)। পদ্ধতি আগের setBalance-এর মতোই: tx.used-এ সরাসরি বসানো
   + commit + audit; শুধু ইনপুট (মোট খরচ, বর্তমান মান ভরা থাকে),
   যাচাই আর লেবেল বদলেছে। গণিত core.js-এরই
   (calcTx) — এখানে কোনো হিসাব নেই।
   v2.4.3: উপরের সীমা তুলে দেওয়া হয়েছে — যাচাই এখন শুধু
   (খরচ ≥ 0, সংখ্যা হতে হবে); প্রাপ্তের চেয়ে বেশি খরচ লিখলে
   বাড়তি অংশ ডিউ হয় (core.js-এর calcTx/customerSummary
   আগে থেকেই সেটা দেখায় — বাকি ঋণাত্মক হলে স্ট্যাটাস Due)। */
function setTotalSpend(id) {
  const tx = db.tx.find(x => x.id === id); if (!tx) return; if (tx.status === 'Completed' || tx.status === 'Carry Forward' || (Model && Model.lifecycleOf(tx) === 'Archived')) { toast(t('p2.spendBlocked'), true); return; } const k = K(tx);
  modal({
    title: t('tx.setTotalSpendTitle'), saveLabel: t('tx.setTotalSpendBtn'), sheet: true,
    body: `<p class="muted" style="margin-top:0"><b>${esc(custName(tx.customerId))}</b> · ${esc(campLabelCode(tx))} · ${esc(truncWords(tx.page||'', 4))} — ${esc(t('tx.dollarsCol'))} ${usd(k.dollars)}, ${esc(t('tx.usedCol'))} ${usd(k.usedShown)}, ${esc(t('tx.left'))} ${usd(k.remaining)}</p><div class="form"><label class="full">${esc(t('tx.setTotalSpendLabel'))}<input type="number" step="any" name="used" value="${k.used.toFixed(2)}" inputmode="decimal"></label><label class="full">${esc(t('tx.spendDate'))}<input type="date" name="spendDate" value="${C.todayISO()}"></label><label class="full">${esc(t('p2.reason'))}${(tx.lifecycleStatus==='Paused'||tx.status==='Pending') ? ' *' : ''}<input name="reason" placeholder="${(tx.lifecycleStatus==='Paused'||tx.status==='Pending') ? esc(t('spendErr.reason')) : ''}"></label><div class="full hint" id="spendPreview">${esc(t('tx.newLeft'))}: ${usd(k.remaining)}</div><label class="full check-row"><input type="checkbox" name="confirmSpend"><span>${esc(t('p2.confirmTotalSpend'))}</span></label></div><p class="hint">${esc(t('tx.setTotalSpendHint'))}</p>`,
    onOpen: ov => {
      const inp = ov.querySelector('[name=used]');
      inp.addEventListener('input', () => { const p = ov.querySelector('#spendPreview'); if (p) p.textContent = t('tx.newLeft') + ': ' + usd(k.dollars - (+inp.value || 0)); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ov.querySelector('[data-m=save]').click(); } });
    },
    onSave: async d => {
      const used = +d.used;
      if (!isFinite(used) || used < 0) { toast(t('tx.invalidTotalSpend'), true); return false; }
      if (!d.confirmSpend) { toast(t('p2.confirmTotalSpend'), true); return false; }
      if (Math.abs(used - k.used) < 0.005) { toast(t('common.noChange')); return false; } /* v2.8.6 (R) no fake success */
      const elig = Model ? Model.expenseEligibility(tx,'manual') : {ok:true};
      if (!elig.ok) { toast(spendErrorText(elig.reason), true); return false; }
      if (elig.requiresReason && !String(d.reason||'').trim()) { toast(t('spendErr.reason'), true); return false; }
      let changedList=[{type:'tx',id:tx.id}];
      if (Model) { const r=Model.recordExpense(db,{tx,totalUsd:Math.max(0,used),date:d.spendDate||C.todayISO(),kind:'set-total',actor:actor(),reason:String(d.reason||'').trim()||'Manual Set Total Spend',createOpeningIfNeeded:true,idempotencyKey:'manual-total:'+tx.id+':'+Date.now()+':'+used}); if(!r.ok){toast(spendErrorText(r.error),true);return false;} changedList=Model.mergeChanged(changedList,r.changed); }
      else tx.used = Math.max(0, used);
      await commit(t('tx.totalSpendUpdated'), changedList);
      audit('tx.totalSpend', custName(tx.customerId) + ': $' + k.used.toFixed(2) + ' → $' + used.toFixed(2));
    }
  });
}
/* v2.1.5: নোট আইকন — নোট থাকলে মডালে দেখায়, না থাকলে জানায়। */
function viewNote(id) {
  const tx = db.tx.find(x => x.id === id); if (!tx) return;
  const note = String(tx.note || '').trim();
  modal({
    title: t('tx.noteTitle') + ' — ' + custName(tx.customerId), noFooter: true, sheet: true,
    body: note ? `<p style="margin:4px 0;line-height:1.8;white-space:pre-wrap">${esc(note)}</p>` : `<p class="muted" style="margin:4px 0">${esc(t('tx.noteEmpty'))}</p>`
  });
}

/* v2.5.7 (item 25) — ক্যাম্পেইনের বিস্তারিত ভিউ: লিস্টে Edit/Delete
   নেই — এখান থেকেই Edit / Note / Delete, আর চলমান অর্ডারে খরচের
   বোতামও এখানেই। */

function topUpForm(id) {
  const tx=db.tx.find(x=>x.id===id); if(!tx||!Model) return;
  modal({title:t('p2.topUp')+' — '+campLabelCode(tx),body:`<div class="hint">${esc(t('p2.topUpHint'))}</div><div class="form mt"><label>${esc(t('tx.dateLabel'))}<input type="date" name="date" value="${C.todayISO()}"></label><label>${esc(t('tx.paidLabel'))}<input type="number" step="any" name="paid"></label><label>${esc(t('tx.rateLabel'))}<input type="number" step="any" name="rate" value="${db.settings.baseRate}"></label><label>${esc(t('tx.marginLabel'))}<input type="number" step="any" name="marginPct" value="${db.settings.marginPct}"></label><label class="full">${esc(t('p2.reason'))}<input name="reason"></label><label class="full check-row"><input type="checkbox" name="confirmTopUp"><span>${esc(t('p2.confirmTopUp'))}</span></label><label class="full check-row"><input type="checkbox" name="backdatedConfirm"><span>${esc(t('p2.backdatedConfirm'))}</span></label></div>`,
  onSave:async d=>{
    if(!d.confirmTopUp){toast(t('p2.confirmTopUp'),true);return false;} if(!( +d.paid>0)||!(+d.rate>0)){toast(t('tx.invalidPaid'),true);return false;} if(String(d.marginPct==null?'':d.marginPct).trim()===''||!(+d.marginPct>=0&&+d.marginPct<100)){toast(t('p2.invalidMargin'),true);return false;}
    const lots=Model.campaignLots(db,tx.id).filter(x=>x.status==='active');
    const backdated=lots.some(x=>String(x.date)>String(d.date));
    if(backdated&&!d.backdatedConfirm){toast(t('p2.backdatedConfirm'),true);return false;}
    let changed=[];
    if(!lots.length){const op=Model.ensureOpeningRecords(db,tx,{actor:actor()});if(!op.ok){toast(op.error,true);return false;}changed=Model.mergeChanged(changed,op.changed);}
    const r=Model.recordDepositLot(db,{tx,kind:'topup',paidBdt:+d.paid,marginPct:+d.marginPct||0,marginExplicit:true,rate:+d.rate,date:d.date,actor:actor(),reason:String(d.reason||'').trim()||'Top-up deposit',idempotencyKey:'topup:'+tx.id+':'+Date.now()+':'+d.paid});
    if(!r.ok){toast(r.error,true);return false;}
    changed=Model.mergeChanged(changed,r.changed);
    if(backdated){const rr=Model.reallocateByBusinessDate(db,tx,{actor:actor(),reason:'Approved backdated top-up',idempotencyKey:'backdated:'+r.record.id});if(rr.ok)changed=Model.mergeChanged(changed,rr.changed);}
    await commit(t('p2.topUp'),changed); audit('tx.topup',custName(tx.customerId)+' '+campCode(tx)+': ৳'+N(+d.paid));
  }});
}
function lifecycleAction(id, lifecycle) {
  const tx=db.tx.find(x=>x.id===id); if(!tx||!Model) return;
  const confirmKey = lifecycle === 'Paused' ? 'p2.confirmPause' : lifecycle === 'Running' ? 'p2.confirmResume' : lifecycle === 'Archived' ? 'p2.confirmArchive' : 'p2.confirmUnarchive';
  modal({title:t('p2.lifecycle')+' — '+esc(t(lifecycle==='Paused'?'p2.pause':lifecycle==='Running'?'p2.resume':lifecycle==='Archived'?'p2.archive':'p2.unarchive'))+' · '+campLabelCode(tx),body:`<div class="form"><label class="full">${esc(t('p2.reason'))}<input name="reason"></label><label class="full check-row"><input type="checkbox" name="confirm"><span>${esc(t(confirmKey))}</span></label></div>`,
  onSave:async d=>{if(!d.confirm){toast(t(confirmKey),true);return false;}const r=Model.setLifecycle(db,tx,lifecycle,{actor:actor(),confirmed:true,reason:String(d.reason||'').trim()||lifecycle});if(!r.ok){toast(r.error,true);return false;}if((lifecycle==='Archived'||lifecycle==='Completed')&&Alarm&&Alarm.cancel)Alarm.cancel(tx.id).catch(()=>{});await commit(t('p2.lifecycle')+': '+t('status.'+lifecycle),r.changed);}});
}
function unmatchedReview() {
  const rows=(db.unmatchedExpenses||[]).slice().sort((a,b)=>String(b.receivedAt||b.createdAt).localeCompare(String(a.receivedAt||a.createdAt)));
  modal({title:t('p2.unmatched'),wide:true,noFooter:true,body:`<p class="hint">${esc(t('p2.unmatchedHint'))}</p>${rows.length?`<div class="list">${rows.map(u=>`<div class="it"><span><b>${usd(u.amountUsd)}</b> · ${esc(u.metaCampaignName||'')} <small class="muted">${esc(u.metaCampaignId||'')} · ${esc(u.metaAdAccountId||'')} · ${esc(u.reason||'')} · ${esc(u.status||'')}</small></span><span>${u.status==='pending'?`<button class="btn sm" data-act="unmatchedAssign" data-id="${u.id}">${esc(t('p2.assign'))}</button><button class="btn sm" data-act="unmatchedDuplicate" data-id="${u.id}">${esc(t('p2.resolveDuplicate'))}</button><button class="btn sm" data-act="unmatchedInvalid" data-id="${u.id}">${esc(t('p2.resolveInvalid'))}</button>`:''}</span></div>`).join('')}</div>`:'<div class="empty">'+esc(t('p2.unmatched'))+': 0</div>'}`});
}
function unmatchedResolve(id, action) {
  const u=(db.unmatchedExpenses||[]).find(x=>x.id===id); if(!u||!Model) return;
  const campaigns=db.tx.filter(tx=>tx.status!=='Completed'&&tx.status!=='Carry Forward');
  modal({title:t('p2.unmatched')+' — '+usd(u.amountUsd),body:`<div class="form">${action==='assign'?`<label class="full">${esc(t('p2.pickCampaign'))}<select name="campaignId">${campaigns.map(tx=>`<option value="${tx.id}">${esc(custName(tx.customerId))} · ${esc(campLabelCode(tx))} · ${esc(truncWords(tx.page||'', 4))}</option>`).join('')}</select></label>`:''}<label class="full">${esc(t('p2.reason'))}<input name="reason"></label><label class="full check-row"><input type="checkbox" name="confirm"><span>${esc(t('p2.confirmSpend'))}</span></label></div>`,
  onSave:async d=>{if(!d.confirm||!String(d.reason||'').trim()){toast(t('p2.reasonRequired'),true);return false;}const modelAction=action==='duplicate'?'resolved-duplicate':action==='invalid'?'resolved-invalid-source':action; const existing=(db.expenseEvents||[]).find(e=>e.metaCampaignId===u.metaCampaignId); const r=Model.resolveUnmatched(db,u.id,{action:modelAction,campaignId:d.campaignId,existingExpenseEventId:existing?existing.id:'',confirmed:true,reason:String(d.reason).trim(),actor:actor()});if(!r.ok){toast(r.error,true);return false;}await commit(t('p2.unmatched'),r.changed);setTimeout(unmatchedReview,0);}});
}
function viewTxDetail(id) {
  detailMarginRevealed = false; /* v2.8.12: masked again on every open */
  const tx = db.tx.find(x => x.id === id); if (!tx) return;
  const k = K(tx);
  const c = custById(tx.customerId);
  /* v2.7.1 — carried amount = the carriedFrom sources' sum (v2.7.1
     carry-funded txs have no carriedIn); v2.7.0 txs fall back to
     carriedIn. The held line shows the campaign's remaining (the
     held dollars), NOT carriedOut (always $0 now). */
  const carriedAmt = (tx.carriedFrom && tx.carriedFrom.length ? tx.carriedFrom.reduce((s, x) => s + (+x.amount || 0), 0) : (+k.carriedIn || 0));
  modal({
    title: t('tx.viewTitle') + ' — ' + (c ? c.name : '') + ' · ' + campLabelCode(tx), wide: true, noFooter: true,
    onClose: () => { detailMarginRevealed = false; },
    onOpen: ov => { const btn = ov.querySelector('[data-margin-info]'); if (btn) btn.addEventListener('click', () => { detailMarginRevealed = !detailMarginRevealed; const amt = ov.querySelector('[data-margin-amount]'); if (amt) amt.textContent = detailMarginRevealed ? bdt(k.marginCost) : '৳•••'; const f = ov.querySelector('[data-margin-formula]'); if (f) { f.style.display = detailMarginRevealed ? '' : 'none'; const b = f.querySelector('b'); if (b) b.textContent = detailMarginRevealed ? bdt(k.marginCost) : ''; } }); },
    body: `<div class="list">
      <div class="it"><span>${esc(t('p2.campaign'))}</span><b>${esc(campLabelCode(tx))}</b></div>
      <div class="it"><span>${esc(t('common.date'))}</span><b>${fdate(tx.date)}</b></div>
      <div class="it"><span>${esc(t('common.page'))}</span><b>${esc(tx.page || '')}${tx.country?' · '+esc(tx.country):''}</b></div>
      <div class="it"><span>${esc(t('p2.lifecycle'))}</span><b>${esc(tx.status==='Pending'?t('status.Pending'):t('status.'+(Model?Model.lifecycleOf(tx):tx.status)))}</b></div>
      <div class="it"><span>${esc(t('p2.settlement'))}</span><b>${settleBadge(tx, k)}</b></div>
      <div class="it"><span>${esc(t('p2.metaBinding'))}</span><b>${tx.metaBindingStatus==='active'?esc(t('p2.bound'))+' · '+esc(tx.metaCampaignId||'')+' · '+esc(tx.metaAdAccountId||''):esc(t('p2.unbound'))}</b></div>
      <div class="it"><span>${esc(t('cust.paid'))}</span><b>${bdt(k.paid)}</b></div>
      <div class="it margin-tint"><span>${esc(t('tx.marginCol'))} (${N(k.marginPct)}%) <button type="button" class="margin-info-btn" data-margin-info title="${esc(t('p2.marginInfo'))}" aria-label="${esc(t('p2.marginInfo'))}">ⓘ</button></span><b data-margin-amount>${detailMarginRevealed ? bdt(k.marginCost) : '৳•••'}</b></div>
      <div class="it margin-formula" data-margin-formula style="display:${detailMarginRevealed ? '' : 'none'}"><span class="muted">${esc(t('p2.marginFormula').replace('{pct}', N(k.marginPct)))}</span><b>${detailMarginRevealed ? bdt(k.marginCost) : ''}</b></div>
      <div class="it"><span>${esc(t('tx.rateCol'))}</span><b>৳${N(k.rate)}</b></div>
      <div class="it"><span>${esc(t('tx.dollarsCol'))}</span><b>${usd(k.dollars)}</b></div>
      <div class="it"><span>${esc(t('tx.usedCol'))}</span><b>${usd(k.usedShown)} ${txUsedPctHtml(k)}</b></div>
      <div class="it"><span>${esc(t('tx.leftCol'))}</span><b class="${negCls(k.remaining)}">${usd(k.remaining)}</b></div>
      ${carriedAmt > 0 && tx.carriedFrom ? `<div class="it"><span>${esc(t('cf.depositCarry'))}</span><b>${esc(t('cf.includesLine').replace('{amount}', usd(carriedAmt)).replace('{name}', tx.carriedFrom.map(s => (s.sourceName || '') + (s.sourcePage ? ' · ' + s.sourcePage : '')).join(', ')))}</b></div>` : ''}
      ${tx.status === 'Carry Forward' ? `<div class="it"><span>${esc(t('cf.heldTitle'))}</span><b>${esc(t('cf.carriedLine').replace('{amount}', usd(k.remaining)))}</b></div>` : ''}
      ${tx.note ? `<div class="it"><span>${esc(t('tx.noteLabel'))}</span><b>${esc(tx.note)}</b></div>` : ''}
    </div>
    ${Model&&Model.campaignLots(db,tx.id).length?`<details style="margin-top:14px"><summary><b>${esc(t('p2.depositLots'))}</b> <small class="muted">${esc(t('audit.openHint'))}</small></summary><div class="list">${Model.lotBalances(db,tx.id).lots.map(r=>`<div class="it"><span>#${r.lot.lotSequence} · ${esc(r.lot.kind)} · ${fdate(r.lot.date)} <small class="muted">${bdt(r.lot.paidBdt)} · ${N(r.lot.marginPct||0)}% · ৳${N(r.lot.rate)}</small></span><b>${usd(r.remaining)} / ${usd(r.lot.dollars)}</b></div>`).join('')}</div></details>`:''}
    ${Model&&Model.campaignEvents(db,tx.id).length?`<details style="margin-top:14px"><summary><b>${esc(t('p2.expenseHistory'))}</b> <small class="muted">${esc(t('audit.openHint'))}</small></summary><div class="list">${Model.campaignEvents(db,tx.id).slice(-20).reverse().map(e=>`<div class="it"><span>${fdate(e.date)} · ${esc(e.kind)} <small class="muted">${esc(e.reason||'')}</small></span><b>${usd(e.amountUsd)} → ${usd(e.totalAfterUsd)}</b></div>`).join('')}${Model.campaignEvents(db,tx.id).length>20?`<div class="it muted">${esc(t('common.moreHistory'))} (${Model.campaignEvents(db,tx.id).length})</div>`:''}</div></details>`:''}
    ${(db.auditEvents||[]).filter(e=>e.campaignId===tx.id).length?`<details style="margin-top:14px"><summary><b>${esc(t('p2.auditSynced'))}</b> <small class="muted">${esc(t('audit.openHint'))}</small></summary><div class="list">${(db.auditEvents||[]).filter(e=>e.campaignId===tx.id).slice(-20).reverse().map(e=>`<div class="it"><span>${esc(auditActLabel(e.action))} <small class="muted">${esc(e.reason||'')}</small></span><small>${esc(String(e.at||'').slice(0,16).replace('T',' '))}</small></div>`).join('')}${(db.auditEvents||[]).filter(e=>e.campaignId===tx.id).length>20?`<div class="it muted">${esc(t('common.moreHistory'))}</div>`:''}</div></details>`:''}
    <div class="row no-print tx-detail-actions">${Model&&Model.lifecycleOf(tx)==='Running'&&tx.status!=='Pending'?`<button class="btn pri sm act-pause" data-act="lifecycle" data-id="${tx.id}" data-life="Paused">${esc(t('p2.pause'))}</button>`:''}${Model&&tx.lifecycleStatus==='Paused'&&tx.status!=='Pending'?`<button class="btn pri sm act-resume" data-act="lifecycle" data-id="${tx.id}" data-life="Running">${esc(t('p2.resume'))}</button>`:''}${tx.status !== 'Completed' && tx.status !== 'Carry Forward' && tx.lifecycleStatus !== 'Archived' ? `<button class="btn pri sm" data-act="addUse" data-id="${tx.id}">${esc(t('tx.addSpend'))}</button><button class="btn sm act-total" data-act="setTotalSpend" data-id="${tx.id}">${esc(t('tx.setTotalSpend'))}</button><button class="btn sm act-profile" data-act="topUp" data-id="${tx.id}">${esc(t('p2.topUp'))}</button>` : ''}${(tx.status==='Completed'||tx.status==='Carry Forward')&&Model&&Model.lifecycleOf(tx)!=='Archived'?`<button class="btn sm act-archive" data-act="lifecycle" data-id="${tx.id}" data-life="Archived">${esc(t('p2.archive'))}</button>`:''}${Model&&Model.lifecycleOf(tx)==='Archived'?`<button class="btn sm act-profile" data-act="lifecycle" data-id="${tx.id}" data-life="Completed">${esc(t('p2.unarchive'))}</button>`:''}<button class="btn sm" data-act="viewNote" data-id="${tx.id}">${ic('note')} ${esc(t('tx.viewNote'))}</button><button class="btn sm act-total" data-act="receipt" data-id="${tx.id}">${ic('receipt')} ${esc(t('profile.receipt'))}</button><button class="btn sm act-view" data-act="editTx" data-id="${tx.id}">${ic('edit')} ${esc(t('common.edit'))}</button><button class="btn sm danger icon-only" data-act="delTx" data-id="${tx.id}" title="${esc(t('common.delete'))}" aria-label="${esc(t('common.delete'))}">${ic('trash')}</button></div>`
  });
}
/* v2.5.7 (item 25) — ফান্ড এন্ট্রির বিস্তারিত ভিউ: Edit/Delete এখানেই। */
function viewFundDetail(id) {
  const r = db.fund.find(x => x.id === id); if (!r) return;
  modal({
    title: t('fund.viewTitle'), wide: false, noFooter: true,
    body: `<div class="list">
      <div class="it"><span>${esc(t('common.date'))}</span><b>${fdate(r.date)}</b></div>
      <div class="it"><span>${esc(t('fund.source'))}</span><b>${esc(r.source || '')}</b></div>
      <div class="it"><span>${esc(t('tx.rateCol'))}</span><b>৳${N(r.rate)}</b></div>
      <div class="it"><span>${esc(t('fund.totalLoaded'))}</span><b>${usd(r.usd)}</b></div>
      <div class="it"><span>${esc(t('fund.totalCost'))}</span><b>${bdt(r.rate * r.usd)}</b></div>
      ${r.note ? `<div class="it"><span>${esc(t('common.note'))}</span><b>${esc(r.note)}</b></div>` : ''}
      ${r.profitApplied ? `<div class="it"><span>${esc(t('settle.appliedToFund'))}</span><b>${usd(r.profitApplied)}</b></div>` : ''}
    </div>
    <div class="row no-print" style="margin-top:14px"><button class="btn" data-act="editFund" data-id="${r.id}">${ic('edit')} ${esc(t('common.edit'))}</button><button class="btn danger" data-act="delFund" data-id="${r.id}" title="${esc(t('common.delete'))}">${ic('trash')} ${esc(t('common.delete'))}</button></div>`
  });
}
/* v2.7.4 — Credit (খরচ) এন্ট্রির বিস্তারিত: তারিখ, কারণ, পরিমাণ, নোট। */
function viewCreditDetail(id) {
  const r = (db.fundCredit || []).find(x => x.id === id); if (!r) return;
  modal({
    title: t('fund.creditViewTitle'), wide: false, noFooter: true,
    body: `<div class="list">
      <div class="it"><span>${esc(t('common.date'))}</span><b>${fdate(r.date)}</b></div>
      <div class="it"><span>${esc(t('fund.creditPurpose'))}</span><b>${esc(r.purpose || '')}</b></div>
      <div class="it"><span>${esc(t('fund.creditAmount'))}</span><b class="neg">−${usd(r.amountUsd)}</b></div>
      ${r.note ? `<div class="it"><span>${esc(t('common.note'))}</span><b>${esc(r.note)}</b></div>` : ''}
    </div>
    <div class="row no-print" style="margin-top:14px"><button class="btn" data-act="editCredit" data-id="${r.id}">${ic('edit')} ${esc(t('common.edit'))}</button><button class="btn danger" data-act="delCredit" data-id="${r.id}" title="${esc(t('common.delete'))}">${ic('trash')} ${esc(t('common.delete'))}</button></div>`
  });
}
/* v2.5.7 (item 13) — Reports-এর ভেতরের History: ওই কাস্টমারের পুরো
   হিস্ট্রি — কতবার লেনদেন, মোট কত টাকা, সব লেনদেনের তালিকা।
   বোতাম শুধু Reports-এই আছে (কাস্টমার সেকশনে নয়)। */
function custHistory(id) {
  const c = custById(id); if (!c) return;
  const s = C.customerSummary(db, c);
  const txs = C.sortTxByStatus(db.tx.filter(tx => tx.customerId === id));
  modal({
    title: t('rep.historyTitle') + ' — ' + c.name, wide: true, noFooter: true,
    body: `<div class="grid profile-kpis">
      <div class="card kpi"><small>${esc(t('rep.txCol'))}</small><b class="amt">${s.count}</b></div><div class="card kpi"><small>${esc(t('profile.totalPaid'))}</small><b class="amt">${bdt(s.paid)}</b></div>
      <div class="card kpi"><small>${esc(t('profile.received'))}</small><b class="amt">${usd(s.received)}</b></div><div class="card kpi"><small>${esc(t('profile.used'))}</small><b class="amt">${usd(s.usedShown)}</b></div></div>
    ${txs.length ? `<div class="tablewrap" style="box-shadow:none"><table><thead><tr><th class="name-col">${esc(t('p2.campaign'))}</th><th class="date-col">${esc(t('common.date'))}</th><th class="r paid-col">${esc(t('cust.paid'))}</th><th class="r">${esc(t('tx.rateCol'))}</th><th class="r">${esc(t('tx.dollarsCol'))}</th><th class="r">${esc(t('tx.usedCol'))}</th><th class="r">${esc(t('tx.leftCol'))}</th><th>${esc(t('common.status'))}</th><th></th></tr></thead><tbody>${txs.map(tx => { const k = K(tx); return `<tr class="${k.complete ? 'tx-completed' : ''}"><td class="name-col" title="${esc(campLabelCode(tx))}"><b>${esc(campCode(tx))}</b></td><td class="date-col">${fdate(tx.date)}</td><td class="r paid-col">${bdt(k.paid)}</td><td class="r">৳${N(k.rate)}</td><td class="r">${usd(k.dollars)}</td><td class="r">${usd(k.usedShown)}</td><td class="r left-col ${negCls(k.remaining)}">${usd(k.remaining)}</td><td class="status-col">${settleBadge(tx, k)}</td><td class="act"><button class="btn sm" data-act="viewTx" data-id="${tx.id}">${ic('eye')} ${esc(t('common.view'))}</button></td></tr>`; }).join('')}</tbody></table></div>
    <div class="phone-list">${txs.map(tx => { const k = K(tx); return `<div class="pr-row"><div class="pr-top"><div class="pr-name">${esc(campLabel(tx))} · ${bdt(k.paid)} → ${usd(k.dollars)}</div><div class="pr-date">${fdate(tx.date)}</div></div><div class="pr-mid"><div class="pr-money"><b class="amt ${negCls(k.remaining)}">${usd(k.remaining)}</b><small class="muted">${esc(t('tx.left'))}</small></div>${settleBadge(tx, k)}</div><div class="pr-actions"><button class="btn sm" data-act="viewTx" data-id="${tx.id}">${ic('eye')} ${esc(t('common.view'))}</button></div></div>`; }).join('')}</div>` : '<div class="empty">' + esc(t('rep.historyEmpty')) + '</div>'}
    ${c.phone ? `<div class="row" style="margin-top:12px"><button class="btn wa" data-act="wa" data-id="${id}">${waIc()} WhatsApp</button></div>` : ''}`
  });
}

/* ---------- পেমেন্ট প্রুফ ভিউয়ার ---------- */
function viewProofs(txId) {
  const tx = db.tx.find(x => x.id === txId);
  modal({
    title: t('proof.title') + (tx ? ' — ' + custName(tx.customerId) : ''), noFooter: true, sheet: true,
    body: `<div id="proofViewer"><p class="muted">${esc(t('common.loading'))}</p></div><p class="hint">${esc(t('proof.localOnly'))}</p>`,
    onOpen: ov => { renderProofViewer(ov, txId); }
  });
}
async function renderProofViewer(ov, txId) {
  const box = ov.querySelector('#proofViewer'); if (!box) return;
  const items = await proofDataUrls(txId);
  box.innerHTML = items.length ? items.map(p => `<figure class="proof-item"><img src="${p.dataUrl}" alt="proof"><figcaption><button class="btn sm danger" data-act="delProof" data-tx="${txId}" data-id="${p.id}">${esc(t('proof.delete'))}</button></figcaption></figure>`).join('') : `<p class="muted">${esc(t('proof.none'))}</p>`;
}
function viewCustProofs(custId) {
  const c = custById(custId); if (!c) return;
  modal({
    title: t('profile.proofs') + ' — ' + c.name, noFooter: true, sheet: true,
    body: `<div id="proofViewer"><p class="muted">${esc(t('common.loading'))}</p></div><p class="hint">${esc(t('proof.localOnly'))}</p>`,
    onOpen: async ov => {
      const box = ov.querySelector('#proofViewer'); if (!box) return;
      const txs = db.tx.filter(x => x.customerId === custId).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const rows = [];
      for (const tx of txs) {
        const n = await proofCount(tx.id);
        if (n > 0) rows.push(`<div class="it"><span>${fdate(tx.date)} · ${bdt(K(tx).paid)}</span><button class="btn sm" data-act="viewProofs" data-id="${tx.id}">${ic('clip')}${n} · ${esc(t('proof.view'))}</button></div>`);
      }
      box.innerHTML = rows.length ? `<div class="list">${rows.join('')}</div>` : `<p class="muted">${esc(t('proof.none'))}</p>`;
    }
  });
}

/* ---------- অ্যাড ফান্ড ---------- */
function viewFund(v, top) {
  top.innerHTML = `<button class="btn pri" data-act="newFund">+ ${esc(t('fund.new'))}</button>`;
  const f = C.fundSummary(db);
  const ne = C.fundNeedExtra(db);
  const fq = String(ui.fund.q || '').trim().toLowerCase();
  const fmatch = r => !fq || [r.date, r.source, r.purpose, r.note, r.usd, r.amountUsd].some(x => String(x || '').toLowerCase().includes(fq));
  const rows = applySort('fundLoad', [...db.fund].filter(fmatch).sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    (r, key) => key === 'date' ? (r.date || '') : key === 'amount' ? (+r.usd || 0) : '');
  const credits = applySort('fundCredit', [...(db.fundCredit || [])].filter(fmatch).sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    (r, key) => key === 'date' ? (r.date || '') : key === 'amount' ? (+r.amountUsd || 0) : '');
  /* v2.7.4 — Need / Extra Balance: শুধু তখনই দেখায় যখন শূন্য নয়।
     need > 0 = মোট হিসাব অনুযায়ী আরও ডলার ঢোকাতে হবে; extra > 0 =
     কাস্টমারদের প্রয়োজনের চেয়ে বাড়তি ডলার আছে। */
  const needCard = ne.need > 0 ? `<div class="card kpi bad"><small>${esc(t('fund.needBalance'))}</small><b>${usd(ne.need)}</b><div class="sub">${esc(t('fund.needHint'))}</div></div>` : '';
  const extraCard = ne.extra > 0 ? `<div class="card kpi ok"><small>${esc(t('fund.extraBalance'))}</small><b>${usd(ne.extra)}</b><div class="sub">${esc(t('fund.extraHint'))}</div></div>` : (ne.need > 0 ? '' : `<div class="card kpi ok"><small>${esc(t('fund.balanced'))}</small><b>${usd(0)}</b><div class="sub">${esc(t('fund.balancedHint'))}</div></div>`);
  const unmatchedFundN = (db.unmatchedExpenses || []).filter(x => x.status === 'pending').length;
  const creditSub = f.credit > 0 ? `<div class="sub">${esc(t('fund.creditTotal'))} −${usd(f.credit)}</div>` : '';
  /* v2.7.4 — Credit ফান্ড ট্যাবের ভেতরেই: নিচে নতুন ট্যাব নেই (ফোনে
     ৫টাই থাকে)। একই টগল ফোন + PC দুই জায়গাতেই চলে। */
  /* v2.7.5 — স্পষ্ট বড় ট্যাব (ফোন + PC): আগের ছোট বোতাম
     ফোনে চোখেই পড়ত না ("UI বদলায়নি" মনে হতো)। */
  const subToggle = `<div class="fund-tabs" role="tablist"><button role="tab" aria-selected="${fundSubTab === 'loads'}" class="fund-tab ${fundSubTab === 'loads' ? 'on' : ''}" data-act="fundSubTab" data-tab="loads"><span class="fund-tab-ic">＋</span>${esc(t('fund.loadsSection'))}<span class="fund-tab-count">${rows.length}</span></button><button role="tab" aria-selected="${fundSubTab === 'credit'}" class="fund-tab ${fundSubTab === 'credit' ? 'on' : ''}" data-act="fundSubTab" data-tab="credit"><span class="fund-tab-ic">−</span>${esc(t('fund.creditSection'))}<span class="fund-tab-count">${credits.length}</span></button></div>`;
  const loadsHtml = `<div class="tablewrap">${rows.length ? `<table><thead><tr>${sortTh('fundLoad', 'date', t('common.date'), 'date-col')}<th>${esc(t('fund.source'))}</th><th class="r">${esc(t('tx.rateCol'))} ৳</th>${sortTh('fundLoad', 'amount', t('fund.totalLoaded') + ' $', 'r')}<th class="r paid-col">${esc(t('fund.totalCost'))}</th><th>${esc(t('common.note'))}</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td class="date-col">${fdate(r.date)}</td><td class="src-col" title="${esc(r.source || '')}">${esc(truncWords(r.source, 4))}</td><td class="r">${N(r.rate)}</td><td class="r">${usd(r.usd)}</td><td class="r paid-col">${bdt(r.rate * r.usd)}</td><td class="note-col" title="${esc(r.note || '')}">${esc(truncWords(r.note, 5))}</td><td class="act"><button class="btn sm" data-act="viewFund" data-id="${r.id}">${ic('eye')} ${esc(t('common.view'))}</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">' + esc(t('fund.empty')) + '</div>'}</div>
  <div class="phone-cards">${rows.length ? rows.map(r => `<article class="pcard"><div class="pc-row1"><div class="pr-main"><div class="pr-date">${fdate(r.date)}</div><div class="pc-source">${esc(r.source)}${r.note ? ` <span class="muted">— ${esc(r.note)}</span>` : ''}</div></div><div class="pc-remaining"><b class="amt">${usd(r.usd)}</b><br><small class="muted">${bdt(r.rate * r.usd)} · ${esc(t('tx.rateCol'))} ${N(r.rate)}</small></div></div><div class="pc-actions"><button class="btn" data-act="viewFund" data-id="${r.id}">${ic('eye')} ${esc(t('common.view'))}</button><button class="btn" data-act="editFund" data-id="${r.id}">${ic('edit')} ${esc(t('common.edit'))}</button></div></article>`).join('') : '<div class="empty">' + esc(t('fund.empty')) + '</div>'}</div>`;
  const creditHtml = `<div class="row" style="margin-bottom:12px"><button class="btn pri sm" data-act="newCredit">+ ${esc(t('fund.txnCredit'))}</button><span class="sp"></span><span class="muted">${esc(t('fund.creditTotal'))}: <b class="neg">−${usd(f.credit)}</b></span></div>
  <div class="tablewrap">${credits.length ? `<table><thead><tr>${sortTh('fundCredit', 'date', t('common.date'), 'date-col')}<th>${esc(t('fund.creditPurpose'))}</th>${sortTh('fundCredit', 'amount', t('fund.creditAmount'), 'r')}<th>${esc(t('common.note'))}</th><th></th></tr></thead><tbody>${credits.map(r => `<tr><td class="date-col">${fdate(r.date)}</td><td class="src-col" title="${esc(r.purpose || '')}">${esc(truncWords(r.purpose, 5))}</td><td class="r neg">−${usd(r.amountUsd)}</td><td class="note-col" title="${esc(r.note || '')}">${esc(truncWords(r.note, 5))}</td><td class="act"><button class="btn sm" data-act="viewCredit" data-id="${r.id}">${ic('eye')} ${esc(t('common.view'))}</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">' + esc(t('fund.creditEmpty')) + '</div>'}</div>
  <div class="phone-cards">${credits.length ? credits.map(r => `<article class="pcard"><div class="pc-row1"><div class="pr-main"><div class="pr-date">${fdate(r.date)}</div><div class="pc-source">${esc(r.purpose)}${r.note ? ` <span class="muted">— ${esc(r.note)}</span>` : ''}</div></div><div class="pc-remaining"><b class="amt neg">−${usd(r.amountUsd)}</b></div></div><div class="pc-actions"><button class="btn" data-act="viewCredit" data-id="${r.id}">${ic('eye')} ${esc(t('common.view'))}</button><button class="btn" data-act="editCredit" data-id="${r.id}">${ic('edit')} ${esc(t('common.edit'))}</button></div></article>`).join('') : '<div class="empty">' + esc(t('fund.creditEmpty')) + '</div>'}</div>`;
  v.innerHTML = `${pageActions(`<button class="btn pri" data-act="newFund">+ ${esc(t('fund.new'))}</button>`, ``)}
  <div class="grid kpis fund-kpis">
    <div class="card kpi"><small>${esc(t('fund.totalLoaded'))}</small><b>${usd(f.loaded)}</b><div class="sub">${esc(t('fund.totalCost'))} ${bdt(f.cost)}</div></div>
    <div class="card kpi"><small>${esc(t('fund.totalUsed'))}</small><b>${usd(f.used)}</b><div class="sub">${esc(t('fund.creditTotal'))} −${usd(f.credit)}</div></div>
    <div class="card kpi ${f.low ? 'bad' : 'ok'}"><small>${esc(t('fund.remaining'))}</small><b>${usd(f.remaining)}</b>${creditSub}</div>
    <div class="card kpi"><small>${esc(t('fund.status'))}</small><div><span class="badge ${f.low ? 'b-Due' : 'b-Active'} fund-status-badge">${f.low ? esc(t('fund.low')) : esc(t('fund.ok'))}</span></div><div class="sub">${esc(t('fund.limitLabel'))} ${usd(db.settings.lowFundUsd)}</div></div>${needCard}${extraCard}</div>
  <div class="toolbar"><input class="search" id="fundQ" placeholder="${esc(t('fund.searchPh'))}" value="${esc(ui.fund.q || '')}"></div>
  ${unmatchedFundN ? `<div class="alert bad" style="margin-bottom:12px">${esc(t('fund.unmatchedWarn'))} (${unmatchedFundN}) <button class="btn sm" data-act="unmatchedReview">${esc(t('common.view'))}</button></div>` : ''}
  ${subToggle}
  ${fundSubTab === 'credit' ? creditHtml : loadsHtml}`;
  const fundQ = $('#fundQ'); if (fundQ) fundQ.oninput = e => { ui.fund.q = e.target.value; const pos = e.target.selectionStart; render(); const nq = $('#fundQ'); if (nq) { nq.focus(); try { nq.setSelectionRange(pos, pos); } catch (err) {} } };
}
/* ---------- v2.5.0: "ডলার কেনা" (buy) সেকশন তুলে দেওয়া হয়েছে
   (ব্যবহারকারীর সিদ্ধান্ত, 7 Dec 2026) — গড় রেটের KPI কার্ডসহ।
   শুধু UI গেছে: dollarPurchases ডাটা, ফান্ড এন্ট্রি, রিপোর্টের
   ভেতরের avgRate হিসাব — সব আগের মতোই আছে। ফান্ড ফর্মের
   "ডলার কেনার লগেও যোগ করো" চেকবক্সও আছে (লগই রিপোর্টের গড়
   রেটের উৎস); শুধু লগ দেখার/আলাদা কেনা যোগ করার পর্দাটাই নেই। */
/* v2.7.4 — Fund Transaction (ফান্ড লেনদেন): এক ফর্মে Debit / Credit।
   Debit = ডলার লোড (আগের Load Fund ফিল্ড — ডলার, রেট, তারিখ, সোর্স,
   নোট); Bought ($) ফিল্ড আর bought−credit সাজেশন তুলে দেওয়া হয়েছে
   (ব্যবহারকারীর সিদ্ধান্ত, 11 Dec 2026: Bought ($) দরকার নেই)।
   Credit = খরচ — রেট নেই, শুধু ডলার, তারিখ, পারপাস, নোট; ফান্ড
   থেকে বাদ যায়। নতুন এন্ট্রিতে উপরে Debit/Credit টগল থাকে; এডিটে
   ধরন লক থাকে। Additional Profit দেখানো (Dashboard) বদলায়নি;
   পুরনো ফান্ড এন্ট্রির profitApplied ছোঁয়া হয়নি। */
function fundTxnForm(r, opts) {
  const o = opts || {};
  const startKind = o.kind === 'credit' ? 'credit' : 'debit';
  const locked = !!o.lock;
  const isCredit = startKind === 'credit';
  const v = r || (isCredit
    ? { date: C.todayISO(), amountUsd: '', purpose: '', note: '' }
    : { date: C.todayISO(), source: 'Bkash', rate: '', usd: '', note: '' });
  modal({
    title: r ? (isCredit ? t('fund.creditEdit') : t('fund.edit')) : t('fund.new'),
    extraFooter: r ? `<button class="btn sm danger icon-only" data-act="${isCredit ? 'delCreditForm' : 'delFundForm'}" data-id="${r.id}" title="${esc(t(isCredit ? 'fund.deleteCredit' : 'fund.deleteFund'))}" aria-label="${esc(t(isCredit ? 'fund.deleteCredit' : 'fund.deleteFund'))}">🗑</button>` : '',
    body: `<div class="form">
    ${locked ? '' : `<div class="full"><label>${esc(t('fund.txnType'))}</label><div class="seg" role="radiogroup"><label class="seg-opt"><input type="radio" name="txnKind" value="debit" ${startKind === 'debit' ? 'checked' : ''}><span class="seg-face"><span class="seg-ic seg-plus">＋</span><span class="seg-txt">${esc(t('fund.txnDebit'))}</span></span></label><label class="seg-opt"><input type="radio" name="txnKind" value="credit" ${startKind === 'credit' ? 'checked' : ''}><span class="seg-face"><span class="seg-ic seg-minus">−</span><span class="seg-txt">${esc(t('fund.txnCredit'))}</span></span></label></div></div>`}
    <label data-txn="debit">${esc(t('common.date'))}<input type="date" name="date" value="${v.date}"></label>
    <label data-txn="debit">${esc(t('fund.source'))}<input name="source" list="srcs" maxlength="60" value="${esc(v.source || '')}"><datalist id="srcs"><option>Bkash<option>Nagad<option>Bank<option>Cash<option>Card<option>Binance</datalist></label>
    <label data-txn="debit">${esc(t('tx.rateLabel'))}<input type="number" step="any" min="0" inputmode="decimal" name="rate" value="${v.rate == null ? '' : v.rate}"></label>
    <label data-txn="debit">${esc(t('fund.totalLoaded'))} ($)<input type="number" step="any" min="0" inputmode="decimal" name="usd" value="${v.usd == null ? '' : v.usd}"></label>
    <label data-txn="credit">${esc(t('common.date'))}<input type="date" name="cdate" value="${v.date}"></label>
    <label data-txn="credit">${esc(t('fund.creditAmount'))}<input type="number" step="any" name="amountUsd" value="${v.amountUsd == null ? '' : v.amountUsd}" inputmode="decimal"></label>
    <label data-txn="credit">${esc(t('fund.creditPurpose'))}<input name="purpose" list="creditPurposes" placeholder="${esc(t('fund.creditPurposePh'))}" value="${esc(v.purpose || '')}"><datalist id="creditPurposes"><option value="${esc(t('fund.creditPurposeFee'))}"><option value="${esc(t('fund.creditPurposeLoss'))}"><option value="${esc(t('fund.creditPurposeDecline'))}"></datalist></label>
    <label class="full" data-txn="credit">${esc(t('common.note'))}<input name="cnote" value="${esc(v.note || '')}"></label>
    <label class="full" data-txn="debit">${esc(t('common.note'))}<input name="note" value="${esc(v.note || '')}"></label>
    <label class="full" data-txn="debit" style="flex-direction:row;align-items:flex-start;gap:8px"><input type="checkbox" name="addPurchase" ${(!r || r.purchaseId) ? 'checked' : ''} style="width:20px;height:20px;min-height:0;padding:0;flex-shrink:0;margin-top:2px">${esc(t('fund.addToPurchaseLog'))}</label>
    <div class="full preview" data-txn="debit" style="grid-template-columns:1fr"><div><small>${esc(t('fund.costLabel'))}</small><b id="ft">৳0</b></div></div></div>`,
    onOpen: ov => {
      const u = () => { const ft = ov.querySelector('#ft'); if (ft) ft.textContent = bdt((+ov.querySelector('[name=rate]').value || 0) * (+ov.querySelector('[name=usd]').value || 0)); };
      ov.oninput = u; u();
      const setKind = k => { ov.querySelectorAll('[data-txn]').forEach(el => { el.style.display = el.dataset.txn === k ? '' : 'none'; }); };
      if (!locked) {
        ov.querySelectorAll('input[name=txnKind]').forEach(rd => rd.addEventListener('change', () => { setKind(rd.value); u(); }));
      }
      setKind(startKind);
    },
    onSave: async d => {
      const kind = locked ? startKind : (d.txnKind || 'debit');
      /* ---- Credit (খরচ): রেট নেই — শুধু ডলার, তারিখ, পারপাস, নোট।
         ফান্ড থেকে বাদ যায় (fundSummary: remaining − credit)। */
      if (kind === 'credit') {
        const amt = +d.amountUsd || 0;
        const purpose = String(d.purpose || '').trim();
        if (!(amt > 0) || !purpose) { toast(t('fund.creditInvalid'), true); return false; }
        const rec = { date: d.cdate || C.todayISO(), amountUsd: amt, purpose: purpose.slice(0, 200), note: String(d.cnote || '').trim().slice(0, 500) };
        if (r) {
          Object.assign(r, rec);
          await commit(t('fund.creditSaved'), [{ type: 'fundCredit', id: r.id }]);
          audit('fund.credit.edit', (rec.purpose || '—') + ': −$' + rec.amountUsd);
        } else {
          const nc = { id: C.uid(), ...rec, createdAt: new Date().toISOString(), deviceId: ownDeviceId() || '' };
          db.fundCredit = db.fundCredit || [];
          db.fundCredit.push(nc);
          await commit(t('fund.creditSaved'), [{ type: 'fundCredit', id: nc.id }]);
          audit('fund.credit.add', (rec.purpose || '—') + ': −$' + rec.amountUsd);
        }
        return true;
      }
      /* ---- Debit (ডলার লোড): আগের Load Fund ফর্ম — Bought ($)
         ফিল্ড আর bought−credit সাজেশন ছাড়া। লাভের ক্রেডিট আর
         লোডে বসে না; Additional Profit এমনিতেই ফান্ডে থাকে। */
      const added = +d.usd || 0;
      /* $0 শুধু তখনই চলে যখন এডিট করা এন্ট্রিতে আগেই লাভ বসানো আছে
         (পুরনো v2.5.4 $0 লোড) — নতুন লোডে usd > 0 লাগবেই। */
      const zeroOk = r && (+r.profitApplied || 0) > 0 && added === 0;
      if (!(+d.rate > 0) || !isFinite(added) || added < 0 || (added === 0 && !zeroOk) || !String(d.source || '').trim() || String(d.source).trim().length > 60 || !d.date || d.date > C.todayISO() || String(d.note || '').length > 500) { toast(t('fund.invalidEntry'), true); return false; }
      const rec = { date: d.date || C.todayISO(), source: d.source.trim().slice(0, 60), rate: +d.rate, usd: +d.usd, note: d.note.trim().slice(0, 500) };
      /* v2.3.2 (F-02): চেকবক্স চেক থাকলে একই তারিখ/$/রেট/মোট ৳ দিয়ে
         ডলার কেনার লগেও এন্ট্রি বানানো হয় — ফান্ডের অঙ্ক বদলায় না,
         শুধু কেনার লগে কপি যায়। fund.purchaseId দিয়ে লগের এন্ট্রির
         সঙ্গে বাঁধা থাকে, যাতে এডিট করলে পুরনো এন্ট্রি না থেকে নতুন
         এন্ট্রি না বনে — লিংকড এন্ট্রিটাই আপডেট হয়। লিংক না থাকলে
         একই তারিখ+$+রেটের এন্ট্রি থাকলে সেটাই বাঁধা হয় (ডুপ্লিকেট নয়)। */
      const cb = document.querySelector('#overlay input[name="addPurchase"]');
      const addPurchase = cb ? cb.checked : false;
      const upsertPurchase = fundRec => {
        if (!addPurchase) return null;
        db.dollarPurchases = db.dollarPurchases || [];
        const bdtVal = Math.round(fundRec.usd * fundRec.rate * 100) / 100;
        const linked = fundRec.purchaseId && db.dollarPurchases.find(p => p.id === fundRec.purchaseId);
        if (linked) { Object.assign(linked, { date: fundRec.date, usd: fundRec.usd, rate: fundRec.rate, bdt: bdtVal }); return linked.id; }
        const dup = db.dollarPurchases.find(p => p.date === fundRec.date && +p.usd === +fundRec.usd && +p.rate === +fundRec.rate);
        if (dup) { fundRec.purchaseId = dup.id; return null; }
        const prec = { id: C.uid(), date: fundRec.date, usd: fundRec.usd, rate: fundRec.rate, bdt: bdtVal, fundId: fundRec.id };
        db.dollarPurchases.push(prec); fundRec.purchaseId = prec.id;
        audit('purchase.add', '$' + prec.usd + ' @ ' + prec.rate + ' = ৳' + N(prec.bdt) + ' (fund)');
        return prec.id;
      };
      if (r) {
        const oldUsd = +r.usd || 0, oldRate = +r.rate || 0;
        Object.assign(r, rec);
        let removedPid = null;
        if (!addPurchase && r.purchaseId) { removedPid = r.purchaseId; db.dollarPurchases = (db.dollarPurchases || []).filter(p => p.id !== removedPid); delete r.purchaseId; Sync.markDeleted(db, 'dollarPurchases', removedPid); }
        const pid = rec.usd > 0 ? upsertPurchase(r) : null;
        await commit(t('fund.saved'), pid ? [{ type: 'fund', id: r.id }, { type: 'dollarPurchases', id: pid }] : removedPid ? [{ type: 'fund', id: r.id, deletedFields: ['purchaseId'] }] : [{ type: 'fund', id: r.id }]);
        audit('fund.edit', (oldUsd !== rec.usd || oldRate !== rec.rate) ? (rec.source || '—') + ': $' + oldUsd + ' @ ' + oldRate + ' → $' + rec.usd + ' @ ' + rec.rate : (rec.source || '—'));
      }
      else {
        const nf = { id: C.uid(), ...rec };
        const pid = rec.usd > 0 ? upsertPurchase(nf) : null;
        db.fund.push(nf); await commit(t('fund.saved'), pid ? [{ type: 'fund', id: nf.id }, { type: 'dollarPurchases', id: pid }] : [{ type: 'fund', id: nf.id }]); audit('fund.add', (rec.source || '—') + ': $' + rec.usd + ' @ ' + rec.rate);
      }
    }
  });
}

/* ---------- রিপোর্ট ---------- */
function repRange() {
  const r = ui.rep, now = new Date(), p = n => String(n).padStart(2, '0'), iso = d => d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  if (r.preset === 'month') return [iso(new Date(now.getFullYear(), now.getMonth(), 1)), iso(now)];
  if (r.preset === 'last') return [iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), iso(new Date(now.getFullYear(), now.getMonth(), 0))];
  if (r.preset === '30') return [iso(new Date(now.getTime() - 29 * 86400000)), iso(now)];
  if (r.preset === 'custom') return [r.from || '0000-00-00', r.to || '9999-99-99'];
  return ['0000-00-00', '9999-99-99'];
}
function viewReports(v, top) {
  /* v2.5.2 — চোখের বোতাম আর আলাদা সারি নেয় না: সময়কাল select-এর
     পাশে টুলবারে বসে (নিচে)। PC হেডারেও আর দেখায় না। */
  top.innerHTML = '';
  const [from, to] = repRange();
  /* v2.3.0 Phase 2 (H1) — দৈনিক ব্যালেন্স রিপোর্ট: প্রত্যেক কাস্টমার
     (fund − spend = অবশিষ্ট), $৫-এর নিচে ফ্ল্যাগ, days-left শুধু
     আসল তারিখ-সহ খরচ থাকলে — নইলে "—" (অ্যাপে সেই লগ নেই বলে
     Report.datedSpendEvents() খালি; আন্দাজি সংখ্যা কখনো নয়)। */
  const balRows = applySort('repBal', Report.balanceRows(db, C), (r, key) => key === 'name' ? r.c.name : key === 'received' ? r.received : key === 'used' ? r.used : key === 'left' ? r.remaining : key === 'daysLeft' ? (r.daysLeft == null ? -1 : r.daysLeft) : key === 'status' ? (r.due ? 'Due' : r.low ? 'Low' : 'OK') : '');
  const campRows = applySort('repCamp', Report.campaignBalanceRows ? Report.campaignBalanceRows(db, C) : [], (r, key) => key === 'name' ? (r.customerName || r.c.name) : key === 'campaign' ? (r.campId || r.campaignLabel || '') : key === 'received' ? r.received : key === 'used' ? r.used : key === 'left' ? r.remaining : key === 'status' ? (r.settlementStatus || r.status || '') : '');
  /* v2.4.6: কোনো কাস্টমারের dated খরচ না থাকলে 'Days left' কলাম
     লুকানো — নইলে সবার কাছে চিরকাল '—' দেখাত। */
  const showDaysLeft = balRows.some(r => r.daysLeft != null);
  const balFlag = r => r.due ? `<span class="badge b-Due">${esc(t('status.Due'))}</span>` : r.low ? `<span class="badge b-Pending">${esc(t('dash.lowBalance'))}</span>` : '<span class="muted">—</span>';
  const balRowCls = r => r.due ? 'bal-due' : r.low ? 'bal-low' : '';
  const txs = db.tx.filter(tx => tx.date >= from && tx.date <= to);
  const funds = db.fund.filter(f => f.date >= from && f.date <= to);
  const P = C.profitOf(db, txs);
  const byC0 = db.customers.map(c => { const l = txs.filter(tx => tx.customerId === c.id); return { c, n: l.length, ...C.profitOf(db, l) }; }).filter(x => x.n).sort((a, b) => b.paid - a.paid);
  const byC = applySort('repCust', byC0, (x, key) => key === 'name' ? x.c.name : key === 'count' ? x.n : key === 'paid' ? x.paid : '');
  const months = {}; db.tx.forEach(tx => { const k = (tx.date || '').slice(0, 7); (months[k] = months[k] || []).push(tx); });
  const mrows = applySort('repMonth', Object.keys(months).sort().reverse().map(k => ({ k, n: months[k].length, ...C.profitOf(db, months[k]) })), (x, key) => key === 'month' ? x.k : key === 'count' ? x.n : key === 'paid' ? x.paid : '');
  /* v2.1.5: Reports পেজেও প্রফিট masking — ড্যাশবোর্ডের মতোই 👁️ দিয়ে
     লুকানো থাকে; ক্লায়েন্ট পাশে বসে থাকলে মার্জিন/লাভ দেখা যাবে না। */
  const msk = val => marginVisible ? val : '•••';
  /* Dashboard-এর স্ট্যাটাস ডোনাট ফোনে এখানে ওপরে আসে (প্ল্যান §2.5);
     PC-তে Dashboard-এই থাকে (CSS: .rep-donut ডেস্কটপে লুকানো)। */
  const st = statusDonutParts().st;
  v.innerHTML = `
  ${generatedReport ? `<div class="card rep-card"><div class="kpi-head"><h3 style="margin:0">${esc(t('rep.generatedTitle'))}</h3><span class="muted">${esc(new Date(generatedReport.at).toLocaleString())}</span></div>
  <p style="margin:10px 0;line-height:1.8;white-space:pre-wrap">${esc(generatedReport.text)}</p>
  <div class="row"><button class="btn sm" data-act="copyGeneratedReport">${esc(t('rep.generatedCopy'))}</button>${(typeof navigator !== 'undefined' && navigator.share) ? `<button class="btn sm" data-act="shareGeneratedReport">${esc(t('rep.generatedShare'))}</button>` : ''}</div></div>` : ''}
  <div class="card rep-card"><h3>${esc(t('rep.dailyTitle'))}</h3>
  ${dailyReportAuto ? `<div class="alert bad" style="margin-bottom:10px">${esc(t('rep.autoBanner'))}</div>` : ''}
  <p class="muted rep-desc">${esc(t('rep.dailyDesc'))} ${esc(t('rep.daysLeftHint'))}</p>
  <div class="row rep-actions"><button class="btn pri sm" data-act="genDailyReport">${esc(t('rep.generateNow'))}</button><button class="btn sm" data-act="copyDailyReport">${esc(t('rep.copyAll'))}</button>${dailyReportAt ? `<span class="muted">${esc(t('rep.generatedAt'))}: ${esc(new Date(dailyReportAt).toLocaleString())}</span>` : ''}${lastBalanceCheckAt ? `<span class="muted">${esc(t('rep.lastChecked'))}: ${esc(new Date(lastBalanceCheckAt).toLocaleString())}</span>` : ''}</div>
  ${balRows.length ? `<div class="tablewrap compact-table" style="box-shadow:none"><table><thead><tr>${sortTh('repBal', 'name', t('common.name'), 'name-col')}${sortTh('repBal', 'received', t('cust.received'), 'r')}${sortTh('repBal', 'used', t('cust.used'), 'r')}${sortTh('repBal', 'left', t('cust.remaining'), 'r')}${showDaysLeft ? sortTh('repBal', 'daysLeft', t('rep.daysLeft'), 'r') : ''}${sortTh('repBal', 'status', t('common.status'))}<th></th></tr></thead><tbody>${balRows.map(r => `<tr class="${balRowCls(r)}"><td class="name-col" title="${esc(r.c.name)}"><b>${esc(r.c.name)}</b></td><td class="r">${usd(r.received)}</td><td class="r">${usd(r.used)}</td><td class="r ${negCls(r.remaining)}">${usd(r.remaining)}</td>${showDaysLeft ? `<td class="r">${r.daysLeft == null ? '—' : r.daysLeft}</td>` : ''}<td>${balFlag(r)}</td><td class="act">${r.c.phone ? `<button class="btn wa sm" data-act="wa" data-id="${r.c.id}" data-kind="${Report.waKindForRow(r)}">${waIc()} WhatsApp</button>` : ''}<button class="btn sm" data-act="invoice" data-id="${r.c.id}" title="${esc(t('rep.receiptBtn'))}">${ic('receipt')} ${esc(t('rep.receiptBtn'))}</button></td></tr>`).join('')}</tbody></table></div>
  <div class="phone-cards">${balRows.map(r => `<article class="pcard ${balRowCls(r)}"><div class="pc-row1"><b class="pc-name">${esc(r.c.name)}</b>${balFlag(r)}</div><div class="pc-money"><div class="pc-amounts"><span>${esc(t('cust.received'))} ${usd(r.received)}</span><span class="muted">${esc(t('cust.used'))} ${usd(r.used)}${showDaysLeft ? ` · ${esc(t('rep.daysLeft'))} ${r.daysLeft == null ? '—' : r.daysLeft}` : ''}</span></div><div class="pc-remaining"><small class="muted">${esc(t('cust.remaining'))}</small><br><b class="amt ${negCls(r.remaining)}">${usd(r.remaining)}</b></div></div><div class="pc-actions"><button class="btn" data-act="invoice" data-id="${r.c.id}">${ic('receipt')} ${esc(t('rep.receiptBtn'))}</button>${r.c.phone ? `<button class="btn wa" data-act="wa" data-id="${r.c.id}" data-kind="${Report.waKindForRow(r)}">${waIc()} WhatsApp</button>` : ''}</div></article>`).join('')}</div>` : '<div class="empty">' + esc(t('rep.noClients')) + '</div>'}</div>
  <div class="card rep-card"><h3>${esc(t('p2.campaign'))}</h3>${campRows.length?`<div class="tablewrap" style="box-shadow:none"><table><thead><tr>${sortTh('repCamp', 'name', t('common.name'), 'name-col')}${sortTh('repCamp', 'campaign', t('p2.campaign'))}<th class="page-col">${esc(t('common.page'))}</th>${sortTh('repCamp', 'received', t('cust.received'), 'r')}${sortTh('repCamp', 'used', t('cust.used'), 'r')}${sortTh('repCamp', 'left', t('cust.remaining'), 'r')}${sortTh('repCamp', 'status', t('common.status'))}<th></th></tr></thead><tbody>${campRows.map(r=>`<tr class="${r.kind==='due'?'bal-due':r.kind==='low'?'bal-low':''}"><td class="name-col" title="${esc(r.customerName||r.c.name)}"><b>${esc(r.customerName||r.c.name)}</b></td><td class="camp-col" title="${esc(r.campaignLabel||r.campaignName||r.campId||'')}"><b>${esc(r.campId||r.campaignLabel||'')}</b><br><small class="muted">${esc(r.lifecycleStatus||'')}</small></td><td class="page-col" title="${esc(r.page||'')}">${esc(truncWords(r.page||'', 4))}</td><td class="r">${usd(r.received)}</td><td class="r">${usd(r.used)}</td><td class="r ${negCls(r.remaining)}">${usd(r.remaining)}</td><td>${r.kind==='due'?badge('Due'):r.kind==='low'?`<span class="badge b-Pending">${esc(t('dash.lowBalance'))}</span>`:badge(r.settlementStatus||r.status||'Running')}</td><td class="act">${r.c&&r.c.phone?`<button class="btn wa sm" data-act="wa" data-id="${r.c.id}" data-tx="${r.campaignId||r.tx.id}" data-kind="${Report.waKindForCampaignRow?Report.waKindForCampaignRow(r):'update'}">${waIc()} WhatsApp</button>`:''}<button class="btn sm act-view" data-act="viewTx" data-id="${r.campaignId||r.tx.id}">${ic('eye')} ${esc(t('common.view'))}</button></td></tr>`).join('')}</tbody></table></div><div class="phone-cards">${campRows.map(r=>`<article class="pcard"><div class="pc-row1"><b class="pc-name">${esc(r.customerName||r.c.name)} · ${esc(r.campaignLabel||'')}</b>${r.kind==='due'?badge('Due'):''}</div><div class="pc-row2">${esc(truncWords(r.page||'', 4))}</div><div class="pc-money"><div class="pc-amounts"><span>${esc(t('cust.received'))} ${usd(r.received)}</span><span class="muted">${esc(t('cust.used'))} ${usd(r.used)}</span></div><div class="pc-remaining"><b class="amt ${negCls(r.remaining)}">${usd(r.remaining)}</b></div></div><div class="pc-actions"><button class="btn act-view" data-act="viewTx" data-id="${r.campaignId||r.tx.id}">${ic('eye')} ${esc(t('common.view'))}</button>${r.c&&r.c.phone?`<button class="btn wa icon-only" data-act="wa" data-id="${r.c.id}" data-tx="${r.campaignId||r.tx.id}" data-kind="${Report.waKindForCampaignRow?Report.waKindForCampaignRow(r):'update'}" aria-label="WhatsApp">${waIc()}</button>`:''}</div></article>`).join('')}</div>`:'<div class="empty">—</div>'}</div>
  <div class="card rep-donut rep-card"><h3>${esc(t('dash.statusTitle'))}</h3>${donut(statusDonutParts().parts)}</div>
  <div class="toolbar"><select id="rp"><option value="month">${esc(t('rep.presetMonth'))}</option><option value="last">${esc(t('rep.presetLast'))}</option><option value="30">${esc(t('rep.preset30'))}</option><option value="all">${esc(t('rep.presetAll'))}</option><option value="custom">${esc(t('rep.presetCustom'))}</option></select>
  <button class="eye-btn icon-only" data-act="toggleMargin" title="${esc(t(marginVisible ? 'dash.hideMargin' : 'dash.showMargin'))}" aria-label="${esc(t(marginVisible ? 'dash.hideMargin' : 'dash.showMargin'))}">${marginVisible ? ic('eyeOff') : ic('eye')}</button>
  <span id="rc" class="row ${ui.rep.preset === 'custom' ? '' : 'hidden'}"><input type="date" id="rf" value="${ui.rep.from}"> — <input type="date" id="rt" value="${ui.rep.to}"></span></div>
  <p class="hint">${esc(t('rep.periodScope'))}</p>
  <div class="grid kpis rep-kpis"><div class="card kpi indigo"><small>${esc(t('rep.totalCollected'))}</small><b>${bdt(P.paid)}</b><div class="sub">${esc(txCountText(txs.length))}</div></div>
  <div class="card kpi"><small>${esc(t('rep.dollarsGiven'))}</small><b>${usd(P.dollars)}</b><div class="sub">${esc(t('rep.estCost'))} ${msk(bdt(Math.round(P.estCost * 100) / 100))}</div></div>
  <div class="card kpi ${P.estProfit >= 0 ? 'ok' : 'bad'}"><small>${esc(t('rep.estProfit'))}</small><b class="${marginVisible ? '' : 'masked-val'}">${msk(bdt(P.estProfit))}</b><div class="sub">${esc(t('rep.avgRate'))} ${msk(N(P.avgRate))}</div></div>
  <div class="card kpi"><small>${esc(t('rep.fundLoadedPeriod'))}</small><b>${usd(funds.reduce((s, f) => s + (+f.usd || 0), 0))}</b></div></div>
  <details class="how-note"><summary>${esc(t('rep.howTitle'))}</summary><div class="note" style="margin-top:8px">${t('rep.profitNote')}</div></details>
  <div class="grid two"><div><div class="sect">${esc(t('rep.byCustomer'))}</div><div class="tablewrap compact-table">${byC.length ? `<table><thead><tr>${sortTh('repCust', 'name', t('common.name'), 'name-col')}${sortTh('repCust', 'count', t('rep.txCol'), 'r')}${sortTh('repCust', 'paid', t('rep.collectedCol'), 'r paid-col')}<th></th></tr></thead><tbody>${byC.map(x => `<tr><td class="name-col" title="${esc(x.c.name)}"><b>${esc(x.c.name)}</b></td><td class="r">${x.n}</td><td class="r paid-col">${bdt(x.paid)}</td><td class="act"><button class="btn sm" data-act="custHistory" data-id="${x.c.id}">${ic('history')} ${esc(t('rep.historyBtn'))}</button><button class="btn sm" data-act="invoice" data-id="${x.c.id}" title="${esc(t('rep.receiptBtn'))}">${ic('receipt')} ${esc(t('rep.receiptBtn'))}</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">' + esc(t('rep.empty')) + '</div>'}</div>
  <div class="phone-cards">${byC.length ? byC.map(x => `<article class="pcard"><div class="pc-row1"><b class="pc-name">${esc(x.c.name)}</b><span class="muted">${esc(txCountText(x.n))}</span></div><div class="pc-money"><div class="pc-amounts"><span>${esc(t('rep.collectedCol'))} ${bdt(x.paid)}</span><span class="muted">${esc(t('cust.received'))} ${usd(x.dollars)}</span></div><div class="pc-remaining"><small class="muted">${esc(t('tx.leftCol'))}</small><br><b class="amt">${usd(x.dollars - x.usedShown)}</b></div></div><div class="pc-actions"><button class="btn" data-act="custHistory" data-id="${x.c.id}">${ic('history')} ${esc(t('rep.historyBtn'))}</button><button class="btn" data-act="invoice" data-id="${x.c.id}">${ic('receipt')} ${esc(t('rep.receiptBtn'))}</button>${x.c.phone ? `<button class="btn wa" data-act="wa" data-id="${x.c.id}">${waIc()} WhatsApp</button>` : ''}</div></article>`).join('') : '<div class="empty">' + esc(t('rep.empty')) + '</div>'}</div></div>
  <div><div class="sect">${esc(t('rep.byMonth'))}</div><div class="tablewrap compact-table">${mrows.length ? `<table><thead><tr>${sortTh('repMonth', 'month', t('rep.monthCol'), 'name-col')}${sortTh('repMonth', 'count', t('rep.txCol'), 'r')}${sortTh('repMonth', 'paid', t('rep.collectedCol'), 'r paid-col')}</tr></thead><tbody>${mrows.map(x => `<tr><td class="name-col">${/^\d{4}-\d{2}$/.test(x.k) ? x.k.slice(5) + '/' + x.k.slice(0, 4) : esc(t('rep.noDate'))}</td><td class="r">${x.n}</td><td class="r paid-col">${bdt(x.paid)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">' + esc(t('rep.noData')) + '</div>'}</div>
  <div class="phone-list">${mrows.length ? mrows.map(x => `<div class="pr-row"><div class="pr-top"><div class="pr-name">${esc(txCountText(x.n))}</div><div class="pr-date">${/^\d{4}-\d{2}$/.test(x.k) ? x.k.slice(5) + '/' + x.k.slice(0, 4) : esc(t('rep.noDate'))}</div></div><div class="pr-mid"><div class="pr-money"><b class="amt">${bdt(x.paid)}</b><small class="muted">${esc(t('rep.collectedCol'))}</small></div></div></div>`).join('') : '<div class="empty">' + esc(t('rep.noData')) + '</div>'}</div></div></div>`;
  $('#rp').value = ui.rep.preset;
  $('#rp').onchange = e => { ui.rep.preset = e.target.value; render(); };
  const rf = $('#rf'), rt = $('#rt');
  const repDate = (key, val) => { const next = { from: ui.rep.from, to: ui.rep.to, [key]: val }; if (next.from && next.to && next.from > next.to) { toast(t('rep.dateRangeInvalid'), true); render(); return; } ui.rep[key] = val; render(); };
  if (rf) { rf.onchange = e => repDate('from', e.target.value); rt.onchange = e => repDate('to', e.target.value); }
  viewReports.rows = { byC, mrows };
  dailyReportAuto = false; /* অটো-ব্যানার শুধু ট্রিগারের পরের এক রেন্ডারে দেখায় */
}

/* ---------- সেটিংস ও ব্যাকআপ ---------- */
async function viewSettings(v, top) {
  top.innerHTML = '';
  const s = db.settings;
  const st = Sync.getStatus(db, syncAdapter, syncing, lastSyncError ? { message: lastSyncError, at: lastSyncErrorAt } : null);
  const lang = I18n.getLanguage();
  const devId = (db.syncMeta || {}).deviceId || '';
  const shortDevId = devId.length > 14 ? devId.slice(0, 7) + '…' + devId.slice(-4) : devId;
  const tplPreview = x => esc(String(x || '').replace(/\s+/g, ' ').slice(0, 60));
  /* v2.8.1 Settings audit: binding card shows only what is needed
     daily; model/retired/audit/migration detail lives in Diagnostics.
     Cutover enables only when EVERY campaign is bound and sync is
     healthy (adapter + online + nothing pending + no error). */
  const boundN = (db.tx || []).filter(x => x.metaBindingStatus === 'active').length;
  const totalTxN = (db.tx || []).length;
  const cut = Model && Model.cutoverEligibility ? Model.cutoverEligibility(db, { hasAdapter: !!syncAdapter, online: Sync.isOnline(), pending: st.pending, error: lastSyncError }) : null;
  const unmatchedN = (db.unmatchedExpenses || []).filter(x => x.status === 'pending').length;
  const conflictN = Model ? Model.identityConflicts(db).length : 0;
  const migSt = Model ? Model.migrationStatus(db) : null;
  const migDone = !!(migSt && migSt.faisalDone && migSt.shahinDone);
  const spendMode = s.spendMatchMode || 'legacy-page';
  const spendModeLabel = spendMode === 'meta-id-only' ? t('p2.spendMatchMeta') : spendMode === 'dual' ? t('p2.spendMatchDual') : t('p2.spendMatchLegacy');
  const cutoverReady = !!(cut && cut.ready);
  const tplRows = [['tWel', 'set.tplWelcome', s.templates.welcome || C.DEFAULT_TEMPLATES.welcome], ['tUp', 'set.tplUpdate', s.templates.update], ['tDue', 'set.tplDue', s.templates.due], ['tPa', 'set.tplPaused', s.templates.paused], ['tPe', 'set.tplPending', s.templates.pending || C.DEFAULT_TEMPLATES.pending], ['tLow', 'set.tplLowBalance', s.templates.lowbalance], ['tSt', 'set.tplStarted', s.templates.started], ['tCo', 'set.tplCompleted', s.templates.completed], ['tCf', 'set.tplCarryForward', s.templates.carryforward]];
  /* v2.2.0 Phase B §2.6 — ইউজারের দেওয়া ক্রমে, প্রতিটি আলাদা বাক্সে:
     About (ওপরে) → ভাষা → লগইন → ডিভাইস সিঙ্ক → সাধারণ → ব্যাকআপ →
     ইমপোর্ট → WhatsApp টেমপ্লেট → Diagnostics (ভাঁজ করা) → Delete
     (একদম নিচে)। কিছুই মোছা হয়নি — শুধু সাজানো হয়েছে। */
  v.innerHTML = `<div class="set-stack">
  <section class="card span2"><div class="about-row"><div class="about-logo"><img src="assets/logo-full.png" alt="CAS — Campaign Management Software by Digi Bhai"></div>
    <div class="about-text"><h3 class="flush mb-sm">${esc(t('set.aboutTitle'))}</h3>
    <p class="muted flush lh">${esc(t('app.full'))}</p></div></div>
    <details class="mt-sm"><summary>${esc(t('set.aboutMore'))}</summary><p class="lh">${esc(t('set.aboutGuide'))}</p></details>
    <div class="row mt center-y"><span>${esc(t('upd.currentVersion'))}</span><b>${esc(DriveUpdater ? DriveUpdater.APP_VERSION : '2.8.12')}</b><span class="sp"></span><button class="btn sm" data-act="updCheck">${ic('search')} ${esc(t('upd.check'))}</button>${updaterState.status === 'available' && updaterState.asset ? `<button class="btn sm" data-act="updDownload">${esc(t('upd.download'))}</button>` : ''}${updaterState.status === 'available' && !updaterState.asset && updaterState.releasesPageUrl ? `<button class="btn sm" data-act="updOpenReleases">${esc(t('upd.openReleasesPage'))}</button>` : ''}${updaterState.status === 'failed' && updaterState.releasesPageUrl ? `<button class="btn sm" data-act="updOpenReleases">${esc(t('upd.openReleasesPage'))}</button>` : ''}${updaterState.downloadedPath && isElectron() && !String(updaterState.downloadedPath).startsWith('browser:') ? `<button class="btn sm" data-act="updRun">${esc(t('upd.runInstaller'))}</button>` : ''}</div>${updaterState.checkedAt ? `<p class="hint mt">${esc(t('upd.lastChecked'))}: ${esc(new Date(updaterState.checkedAt).toLocaleString())}</p>` : ''}
    ${updaterState.downloading ? `<div class="row mt center-y"><progress id="updProgress" max="100" value="0" style="flex:1;height:14px"></progress><span id="updProgressTxt" class="muted">${esc(t('upd.downloading'))}</span></div>` : ''}
    <div id="updaterResult" class="hint mt">${updaterResultHtml()}</div>
    ${updaterState.downloadedPath && String(updaterState.downloadedPath).startsWith('browser:') ? `<p class="hint">${esc(t('upd.browserDownloading'))}</p>` : (updaterState.downloadedPath ? `<p class="hint">${esc(t('upd.manualFile'))}: ${esc(updaterState.downloadedPath)}<br>${esc(isElectron() ? t('upd.installNote') : t('upd.apkNote'))}</p>` : (updaterState.status === 'available' ? `<p class="hint">${esc(isElectron() ? t('upd.installNote') : t('upd.apkNote'))}</p>` : ''))}
    <details><summary>${esc(t('set.moreDetails'))}</summary><p class="muted lh">${esc(t('set.dataDesc'))}<br><span class="data-path-line" style="font-size:12.5px;word-break:break-all">${esc(t('set.dataPath'))} ${esc(meta.dataPath || '')}</span><span class="phone-only">${esc(t('set.dataLocalOnly'))}</span></p></details>
  </section>
  <section class="card set-account"><h3>${esc(t('auth.title'))}</h3>
    <p class="muted flush lh">${esc(t('auth.desc'))}</p>
    ${authUser ? `<div class="list"><div class="it"><span>${esc(t('auth.loggedInAs'))}</span><b>${esc(authUser.email)}</b></div></div>
    <div class="row mt"><button class="btn danger sm" data-act="authLogout">${esc(t('auth.logout'))}</button></div>
    ${!wasGoogleLogin() ? `<p class="hint mt">${esc(t('auth.linkGoogleDesc'))}</p><div class="row mt"><button class="btn sm" data-act="authLinkGoogle">${esc(t('auth.linkGoogle'))}</button></div><p class="hint mt">${esc(t('auth.googleTestUserHint'))}</p>` : ''}`
    : `<div class="form">
      <label>${esc(t('auth.email'))}<input type="email" id="authEmail" value="" autocomplete="off"></label>
      <label>${esc(t('auth.password'))}<input type="password" id="authPass" value="" autocomplete="off"></label>
      <label>${esc(t('auth.confirmPassword'))}<input type="password" id="authPass2" value="" autocomplete="off"></label>
    </div>
    <p class="hint mt">${esc(t('auth.registerHint'))}</p>
    <div class="row mt"><button class="btn pri sm" data-act="authRegister">${esc(t('auth.register'))}</button><button class="btn sm" data-act="authLogin">${esc(t('auth.login'))}</button><button class="btn sm" data-act="authForgot">${esc(t('auth.forgot'))}</button></div>
    <div class="gate-or">${esc(t('auth.or'))}</div>
    <button class="btn gate-google" data-act="authGoogle"><span style="color:#4285F4;font-weight:800">G</span> ${esc(t('auth.google'))}</button>
    <p class="hint mt">${esc(t('auth.googleSetupHint'))}</p>`}
    <div class="hint mt-sm" id="authStatus">${esc(authStatusText())}</div>
  </section>
  <section class="card set-sync"><h3>${esc(t('set.syncTitle'))}</h3>
    <p class="muted flush lh">${esc(t('sync.desc'))}</p>
    <div class="list">
      <div class="it"><span>${esc(t('sync.title'))}</span><b id="settingsSyncStatus">${esc(syncStatusText())}</b></div>
      <div class="it"><span>${esc(t('sync.pendingLabel'))}</span><b id="settingsSyncPending">${esc(String(st.pending))}</b></div>
      <div class="it" id="settingsSyncErrorRow" style="${lastSyncError ? '' : 'display:none'}"><span>${esc(t('sync.errorReason'))}</span><span id="settingsSyncError" style="text-align:right;word-break:break-word">${esc(lastSyncError || '')}</span></div>
      <div class="it" id="settingsSyncConflictsRow" style="${st.appendOnlyConflicts ? '' : 'display:none'}"><span id="settingsSyncConflictsLabel">${esc(conflictsLabelText())}</span><b id="settingsSyncConflicts">${esc(String(st.appendOnlyConflicts || 0))}</b></div>
      <p class="hint" id="settingsSyncConflictsHint" style="${st.appendOnlyConflicts ? '' : 'display:none'}">${esc(conflictsHintText())}</p>
      <div class="it"><span>${esc(t('sync.lastSynced'))}</span><button class="btn sm" id="syncLastRel" data-act="toggleSyncExact" data-exact="${esc(st.lastSyncAt ? new Date(st.lastSyncAt).toLocaleString() : t('sync.never'))}" title="${esc(t('sync.showExact'))}">${esc(relTime(st.lastSyncAt))}</button></div>
      <div class="it"><span>${esc(t('sync.device'))}</span><b>${esc(s.deviceName || devId)}</b></div>
    </div>
    <div class="row mt"><button class="btn pri sm" data-act="syncNow">${ic('sync')} ${esc(t('sync.syncNow'))}</button><button class="btn sm" data-act="repairSync">${esc(t('sync.repair'))}</button></div>
    <p class="hint">${esc(t('sync.repairHint'))}</p>
    <p class="hint">${syncAdapter ? esc(t('sync.cloudOn')) : esc(t('sync.cloudHint'))}</p>
    <div class="sect">${esc(t('set.devicesTitle'))}</div>
    <div id="deviceList"><p class="hint">${esc(t('common.loading'))}</p></div>
    <div class="row mt"><button class="btn sm" data-act="refreshDevices">${esc(t('devices.refresh'))}</button></div>
    <p class="hint">${esc(t('devices.hint'))}</p>
    <div class="form mt"><label class="full">${esc(t('set.deviceLabel'))}<input id="sDevice" value="${esc(s.deviceName || '')}" placeholder="e.g. My PC / আমার ফোন"></label></div>
    <div class="row mt"><span class="sp"></span><button class="btn sm" data-act="saveDeviceName">${esc(t('common.save'))}</button></div>
  </section>
  <section class="card set-general"><h3>${esc(t('set.generalTitle'))}</h3>
    <p class="hint flush">${esc(t('set.rateOnDashboard'))}</p>
    <p class="hint">${esc(t('set.syncedNote'))}</p>
    <div class="form">
    <label>${esc(t('dash.baseRate'))}<input type="number" step="any" id="sBaseRate" value="${s.baseRate}"></label>
    <label>${esc(t('dash.baseMargin'))}<input type="number" step="any" id="sMarginPct" value="${s.marginPct}"></label>
    <label>${esc(t('set.lowFundLabel'))}<input type="number" step="any" id="sLow" value="${s.lowFundUsd}"></label>
    <label>${esc(t('set.lowBalLabel'))}<input type="number" step="any" id="sLowB" value="${s.lowBalanceUsd}"></label>
    <label>${esc(t('set.reportTimeLabel'))}<input type="time" id="sReportTime" value="${esc(Report.reportTime(db))}"></label>
    <label>${esc(t('set.syncIntervalLabel'))}<select id="sSyncInterval">${Report.SYNC_INTERVAL_PRESETS.map(h => `<option value="${h}" ${Report.syncIntervalHours(db) === h ? 'selected' : ''}>${esc(t('set.syncIntervalOpt').replace('{h}', String(h)))}</option>`).join('')}</select></label>
    <label>${esc(t('set.ownerLabel'))}<input id="sOwner" value="${esc(s.ownerName)}"></label>
    <label>${esc(t('set.themeLabel'))}<select id="sTheme"><option value="light" ${s.theme === 'light' ? 'selected' : ''}>${esc(t('set.themeLight'))}</option><option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>${esc(t('set.themeDark'))}</option><option value="system" ${s.theme === 'system' ? 'selected' : ''}>${esc(t('set.themeSystem'))}</option></select></label></div>
    <p class="hint">${esc(t('set.reportTimeHint'))}</p>
    <p class="hint">${esc(t('set.syncIntervalHint'))}</p>
    <div class="row mt"><span>${esc(t('set.dailyReportLabel'))}</span><span class="sp"></span>${switchHtml(dailyReportEnabled(), 'dailyReportBtn', 'dailyReportToggle')}</div>
    <p class="hint">${esc(t('set.dailyReportHint'))}</p>
    <div class="row mt"><span>${esc(t('set.lowAlertLabel'))}</span><span class="sp"></span>${switchHtml(lowBalanceAlertsEnabled(), 'lowAlertBtn', 'lowAlertToggle')}</div>
    <p class="hint">${esc(t('set.lowAlertHint'))}</p>
    ${lastBalanceCheckAt ? `<p class="hint">${esc(t('rep.lastChecked'))}: ${esc(new Date(lastBalanceCheckAt).toLocaleString())}</p>` : ''}
    <div class="row mt"><span>${esc(t('set.langTitle'))}</span><span class="sp"></span><button class="btn sm ${lang === 'en' ? 'pri' : ''}" data-act="setLang" data-lang="en">English</button><button class="btn sm ${lang === 'bn' ? 'pri' : ''}" data-act="setLang" data-lang="bn">বাংলা</button></div>
    <div class="row mt"><span class="sp"></span><button class="btn pri" data-act="saveSettings">${esc(t('set.saveSettings'))}</button></div></section>
  <section class="card set-invoice"><details class="set-fold"><summary>${esc(t('set.invTitle'))}<span class="chev">▾</span></summary>
    <p class="muted mt lh">${esc(t('set.invDesc'))}</p>
    <div class="form"><label class="full">${esc(t('set.invTitleLabel'))}<input id="sInvTitle" value="${esc(s.invoiceTitle || '')}" placeholder="${esc(s.ownerName || '')}"></label>
    <label class="full">${esc(t('set.invSubtitleLabel'))}<input id="sInvSubtitle" value="${esc(s.invoiceSubtitle || '')}"></label>
    <label class="full">${esc(t('set.invTextLabel'))}<textarea id="sInvText" rows="3" placeholder="${esc(C.DEFAULT_INVOICE_TEXT || '')}">${esc(s.invoiceText || '')}</textarea></label>
    <label class="full">${esc(t('set.invExtraTextLabel'))}<textarea id="sInvExtraText" rows="2">${esc(s.invoiceExtraText || '')}</textarea></label></div>
    <div class="sect">${esc(t('set.invLogoLabel'))}</div>
    <div id="invLogoPrev" class="mb"></div>
    <input type="file" id="invLogoInput" accept="image/png,image/jpeg,image/jpg,image/webp,image/gif" style="display:none">
    <div class="row"><button class="btn sm" data-act="invLogoUpload">${esc(t('set.invLogoUpload'))}</button><button class="btn sm" data-act="invLogoDefault">${esc(t('set.invLogoDefault'))}</button><button class="btn sm" data-act="invLogoRemove">${esc(t('set.invLogoRemove'))}</button></div>
    <div class="sect">${esc(t('set.invSigLabel'))}</div>
    <div id="invSigPrev" class="mb"></div>
    <input type="file" id="invSigInput" accept="image/png,image/jpeg,image/jpg,image/webp,image/gif" style="display:none">
    <div class="row"><button class="btn sm" data-act="invSigUpload">${esc(t('set.invSigUpload'))}</button><button class="btn sm" data-act="invSigRemove">${esc(t('set.invSigRemove'))}</button></div>
    <div class="sect">${esc(t('set.invSealLabel'))}</div>
    <div id="invSealPrev" class="mb"></div>
    <input type="file" id="invSealInput" accept="image/png,image/jpeg,image/jpg,image/webp,image/gif" style="display:none">
    <div class="row"><button class="btn sm" data-act="invSealUpload">${esc(t('set.invSealUpload'))}</button><button class="btn sm" data-act="invSealDefault">${esc(t('set.invSealDefault'))}</button><button class="btn sm" data-act="invSealRemove">${esc(t('set.invSealRemove'))}</button></div>
    <div class="row mt"><span class="sp"></span><button class="btn pri" data-act="saveInvoiceSettings">${esc(t('common.save'))}</button></div></details></section>
  <section class="card set-backup"><h3>${esc(t('set.backupTitle'))}</h3>
    <p class="muted flush lh">${t('set.backupDesc')}</p>
    <div class="row"><button class="btn pri" data-act="backup">${esc(t('set.backupBtn'))}</button><button class="btn" data-act="restoreFile">${esc(t('set.restoreBtn'))}</button></div>
    <div class="sect">${esc(t('set.autoTitle'))}</div>
    <p class="hint flush">${t(isElectron() ? 'set.autoDesc' : 'set.autoPhoneDesc')}</p>
    ${isElectron() ? `<div class="row"><button class="btn sm" data-act="openBackups">${esc(t('set.autoFolder'))}</button></div>` : ''}
    <div id="bl" class="list list-scroll mt"><span class="muted">${esc(t('common.loading'))}</span></div></section>
  <section class="card set-activity" id="auditSection"><div class="audit-head"><h3 class="flush">${esc(t('audit.title'))}</h3><span id="auditCountLine" class="muted"></span><span class="sp"></span><button class="btn sm" data-act="auditRefresh">${esc(t('audit.refresh'))}</button></div>
    <p class="muted mt-sm lh">${esc(t('audit.desc'))}</p>
    <div id="auditList" class="list list-scroll audit-scroll mt"><span class="muted">${esc(t('common.loading'))}</span></div></section>
  <section class="card set-drive" id="driveSection"><h3>${esc(t('drive.title'))}</h3>
    <p class="muted flush lh">${esc(t('drive.desc'))}</p>
    <div class="list">
      <div class="it"><span>Google Drive</span><b id="driveStatusLine">${esc(driveStatusText())}</b></div>
      <div class="it"><span>${esc(t('drive.lastBackup'))}</span><b id="driveLastLine">${esc(driveLastBackupText())}</b></div>
    </div>
    <div id="driveFoundLine" class="hint mt">${esc(driveToken() ? t('drive.checking') : (wasGoogleLogin() ? t('drive.tokenGone') : t('drive.notLinkedHint')))}</div>
    <div class="row mt"><button class="btn pri sm" data-act="driveBackupNow" ${driveToken() ? '' : 'disabled'}>${esc(t('drive.backupNow'))}</button><button class="btn sm" data-act="driveRestore" ${driveToken() ? '' : 'disabled'}>${esc(t('drive.restore'))}</button><button class="btn sm" data-act="driveCheck" ${driveToken() ? '' : 'disabled'}>${esc(t('drive.checkBackup'))}</button></div>
    <div class="row mt"><button class="btn sm" data-act="driveCheckPermission" ${driveToken() ? '' : 'disabled'}>${esc(t('drive.checkPermission'))}</button></div>
    <div id="drivePermLine" class="hint mt"></div>
    <div class="row mt"><span>${esc(t('drive.autoBackup'))}</span><span class="sp"></span>${switchHtml(driveAutoEnabled(), 'driveAutoBtn', 'driveAutoToggle', !driveToken())}</div>
    <p class="hint">${esc(t('drive.autoBackupHint'))}</p>
    <div class="sect">${esc(t('bridge.sectionTitle'))}</div>
    <div class="list">
      <div class="it"><span>${esc(t('bridge.status'))}</span><b id="bridgeStatusLine">${esc(bridgeStatusText())}</b></div>
      <div class="it"><span>${esc(t('bridge.lastRefresh'))}</span><b id="bridgeRefreshLine">${esc(bridgeRefreshText())}</b></div>
      <div class="it"><span>${esc(t('bridge.lastCommand'))}</span><b id="bridgeCmdLine">${esc(bridgeLastCommandText())}</b></div>
    </div>
    <div class="row mt"><span>${esc(t('bridge.autoRefresh'))}</span><span class="sp"></span>${switchHtml(bridgeAutoRefreshEnabled() && !!driveToken(), 'bridgeAutoBtn', 'bridgeAutoToggle', !driveToken())}</div>
    <p class="hint">${esc(t('bridge.autoRefreshHint'))}</p>
    <p class="hint" id="bridgeAutoOffLine" style="display:none"></p>
    <div class="row mt" style="display:none" id="bridgeAutoOnRow"><button class="btn sm" data-act="bridgeAutoEnable">${esc(t('bridge.autoRefreshTurnOn'))}</button></div>
    <div class="row mt"><button class="btn sm" data-act="checkBridge">${esc(t('bridge.checkCommands'))}</button><button class="btn pri sm" data-act="showMumax">${esc(t('bridge.button'))}</button></div>
    <p class="muted" id="bridgeLine">${esc(bridgeLineText())}</p>
    <p class="hint" id="bridgeScopeLine" style="display:none"></p>
    <div class="row mt" style="display:none" id="bridgeRelinkRow"><button class="btn sm" data-act="driveRelink">${esc(t('bridge.relinkGoogle'))}</button></div>
    <details class="mt-sm"><summary>${esc(t('set.moreDetails'))}</summary>
    <p class="muted lh">${esc(bridgeDescText())}</p>
    <p class="hint">${esc(t('bridge.commandsHint'))}</p>
    <p class="hint">${esc(t('drive.onlyOneFile'))}</p>
    <p class="hint">${esc(t('drive.unverifiedNote'))}</p></details></section>
  <section class="card set-tpl"><h3>${esc(t('set.tplTitle'))}</h3>
    <div class="hint mb">${esc(t('set.tplHint'))}</div>
    <div class="row mb"><button class="btn sm" data-act="resetTpl">${esc(t('set.resetTpl'))}</button></div>
    ${tplRows.map(([id, key, val]) => `<details class="tpl-item"><summary>${esc(t(key))} — <span class="muted">${tplPreview(val)}</span></summary><textarea id="${id}">${esc(val)}</textarea></details>`).join('')}
    <div class="row mt"><span class="sp"></span><button class="btn pri" data-act="saveTemplates">${esc(t('set.saveTemplates'))}</button></div>
    <p class="hint">${esc(t('set.tplSaveNote'))}</p><p class="hint">${esc(t('set.tplVars'))} {campaign} {campId} {campaignReceived} {campaignUsed} {campaignRemaining} {campaignDue} {customerTotalBalance} {customerTotalDue} {heldCarryForward}</p></section>
  <section class="card set-meta"><h3>${esc(t('p2.campaign'))} / ${esc(t('p2.metaBinding'))}</h3><div class="list">
    <div class="it"><span>${esc(t('p2.spendMatchMode'))}</span><b>${esc(spendModeLabel)}</b></div>
    <div class="it"><span>${esc(t('p2.runningBound'))}</span><b>${cut ? cut.runningBound + '/' + cut.runningTotal : boundN + '/' + totalTxN}</b></div>
    ${unmatchedN ? `<div class="it"><span>${esc(t('p2.unmatched'))}</span><b>${unmatchedN}</b></div>` : ''}
    ${conflictN ? `<div class="it"><span>${esc(t('p2.identityConflict'))}</span><b>${conflictN}</b></div>` : ''}
    </div>
    ${spendMode !== 'meta-id-only' ? `<p class="hint">${esc(t('p2.cutoverHint').replace('{bound}', String(cut ? cut.runningBound : boundN)).replace('{total}', String(cut ? cut.runningTotal : totalTxN)))}</p>
    <div class="row mt wrap"><button class="btn pri sm" data-act="spendCutover" ${cutoverReady ? '' : 'disabled'}>${esc(t('p2.cutoverBtn'))}</button></div>` : ''}
    <div class="row mt wrap">${unmatchedN ? `<button class="btn sm" data-act="unmatchedReview">${esc(t('p2.unmatched'))} (${unmatchedN})</button>` : ''}${migDone ? '' : `<button class="btn sm" data-act="migrationPreview">${esc(t('p2.migrationPreview'))}</button>${migSt && migSt.faisalDone ? '' : `<button class="btn sm" data-act="migrationApplyFaisal">${esc(t('p2.migrationApplyFaisal'))}</button>`}${migSt && migSt.shahinDone ? '' : `<button class="btn sm" data-act="migrationApplyShahin">${esc(t('p2.migrationApplyShahin'))}</button>`}`}</div>
    ${migDone ? '' : `<p class="hint">${esc(t('p2.migrationHint'))}</p>`}</section>
  <section class="card diag-mini set-diag"><details><summary><b>${esc(t('diag.title'))}</b></summary>
    <p class="muted mt lh" id="diagLine">${esc(diagLineText())}</p>
    <div class="list">
    <div class="it"><span>${esc(t('upd.currentVersion'))}</span><b>${esc(DriveUpdater ? DriveUpdater.APP_VERSION : '2.8.12')}</b></div>
    <div class="it"><span>Device ID</span><span><code>${esc(shortDevId)}</code> <button class="btn sm" data-act="copyDeviceId">${esc(t('set.copyId'))}</button></span></div>
    <div class="it"><span>${esc(t('sync.pendingLabel'))}</span><b>${esc(String(st.pending))}</b></div>
    ${lastSyncError ? `<div class="it"><span>${esc(t('sync.errorReason'))}</span><span style="text-align:right;word-break:break-word">${esc(lastSyncError)}</span></div>` : ''}
    <div class="it"><span>${esc(t('p2.retiredCodes'))}</span><b>${esc((s.retiredCustomerCodes||[]).join(', ') || '—')}</b></div>
    <div class="it"><span>${esc(t('p2.auditSynced'))}</span><b>${(db.auditEvents||[]).length}</b></div>
    </div></details></section>
  <section class="card danger-zone span2"><h3>${esc(t('set.deleteAll'))}</h3>
    <p class="muted flush lh">${t('set.deleteAllBody').split('<br>')[0]}</p>
    <div class="row"><button class="btn danger" data-act="resetAll">${esc(t('set.deleteAllBtn'))}</button></div></section>
  </div>`;
  v.oninput = e => { if (e.target.closest('input,textarea,select')) settingsDirty = true; };
  const themeSel = v.querySelector('#sTheme');
  if (themeSel) themeSel.onchange = () => { settingsDirty = true; document.documentElement.dataset.theme = themeSel.value === 'system' ? ((window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light') : themeSel.value; }; /* v2.8.6 (V) theme preview immediately */
  if (isElectron()) {
    try {
      const list = await window.api.listBackups();
      const el = $('#bl'); if (!el) return;
      el.innerHTML = list.length ? list.slice(0, 6).map(b => `<div class="it"><span>${esc(b.name)}<br><small class="muted">${new Date(b.mtime).toLocaleString()} · ${N(b.size / 1024, 0)} KB</small></span><button class="btn sm" data-act="restoreAuto" data-f="${esc(b.path)}">${esc(t('msg.restoreBtn'))}</button></div>`).join('') : '<span class="muted">' + esc(t('set.noBackups')) + '</span>';
    } catch (e) { /* ignore */ }
  } else {
    const el = $('#bl'); if (el) el.innerHTML = '<span class="muted">' + esc(t('set.autoPhoneDesc')) + '</span>';
  }
  /* v2.2.0 Phase C: ডিভাইস তালিকা লোড (লগইন থাকলে Firestore থেকে)। */
  refreshDeviceList();
  /* v2.2.0 Phase D: MCP স্ট্যাটাস + সংযোগের বিবরণ + অডিট লগ — v2.4.4-এ
     MCP তুলে দেওয়া হয়েছে, তাই এই কলটি আর নেই (অডিট সেকশন আলাদা)। */
  /* v2.3.0 Phase 1 (Q3): ফোন/ওয়েবে (MCP নেই) আলাদা অডিট সেকশন। */
  refreshAuditSection();
  /* v2.2.0 Phase E: Drive ব্যাকআপের অবস্থা (লিংকড থাকলে খুঁজে দেখায়)। */
  refreshDriveSection();
  /* v2.5.0 — ইনভয়েসের লোগো প্রিভিউ + ফাইল পিকার। */
  refreshInvoiceLogoPreview();
  const invInp = $('#invLogoInput');
  if (invInp) invInp.addEventListener('change', () => {
    const f = invInp.files && invInp.files[0];
    invInp.value = '';
    if (!f) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/.test(f.type || '') || f.size > 200 * 1024) { toast(t('set.invLogoInvalid'), true); return; }
    const rd = new FileReader();
    rd.onload = () => { pendingInvoiceLogo = String(rd.result || ''); refreshInvoiceLogoPreview(); };
    rd.readAsDataURL(f);
  });
  /* v2.5.8, item 42 — স্বাক্ষর + সিল PNG পিকার (লোগোর মতোই 200 KB)। */
  refreshInvoiceSigPreview();
  refreshInvoiceSealPreview();
  const invSigInp = $('#invSigInput');
  if (invSigInp) invSigInp.addEventListener('change', () => {
    const f = invSigInp.files && invSigInp.files[0];
    invSigInp.value = '';
    if (!f) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/.test(f.type || '') || f.size > 200 * 1024) { toast(t('set.invLogoInvalid'), true); return; }
    const rd = new FileReader();
    rd.onload = () => { pendingInvoiceSignature = String(rd.result || ''); refreshInvoiceSigPreview(); };
    rd.readAsDataURL(f);
  });
  const invSealInp = $('#invSealInput');
  if (invSealInp) invSealInp.addEventListener('change', () => {
    const f = invSealInp.files && invSealInp.files[0];
    invSealInp.value = '';
    if (!f) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/.test(f.type || '') || f.size > 200 * 1024) { toast(t('set.invLogoInvalid'), true); return; }
    const rd = new FileReader();
    rd.onload = () => { pendingInvoiceSeal = String(rd.result || ''); refreshInvoiceSealPreview(); };
    rd.readAsDataURL(f);
  });
}

/* v2.5.0 — ইনভয়েসের লোগো বাছাই: Save না চাপা পর্যন্ত শুধু
   pendingInvoiceLogo-তে থাকে (undefined = কোনো বদল নেই) — Settings
   খুলে বন্ধ করলেই সেটিংস বদলায় না। */
let pendingInvoiceLogo;
function refreshInvoiceLogoPreview() {
  const box = $('#invLogoPrev'); if (!box) return;
  const v = pendingInvoiceLogo !== undefined ? pendingInvoiceLogo : (db && db.settings ? db.settings.invoiceLogo || '' : '');
  if (v === 'none') { box.innerHTML = '<span class="muted">' + esc(t('set.invLogoRemove')) + '</span>'; return; }
  const src = (typeof v === 'string' && v.indexOf('data:image/') === 0) ? v : 'assets/receipt-logo.png';
  box.innerHTML = `<img class="invoice-logo-preview" src="${esc(src)}" alt="${esc(t('set.invLogoCurrent'))}">` + (pendingInvoiceLogo !== undefined ? ` <span class="badge b-Pending">${esc(t('set.pendingUnsaved'))}</span>` : '');
}

/* v2.5.8, item 42 — স্বাক্ষর + সিল PNG: লোগোর মতোই pending-এ
   থাকে, Save না চাপা পর্যন্ত সেটিংস বদলায় না। */
let pendingInvoiceSignature, pendingInvoiceSeal;
function refreshInvoiceSigPreview() {
  const box = $('#invSigPrev'); if (!box) return;
  const v = pendingInvoiceSignature !== undefined ? pendingInvoiceSignature : (db && db.settings ? db.settings.invoiceSignature || '' : '');
  box.innerHTML = (v ? `<img class="invoice-logo-preview" src="${esc(v)}" alt="${esc(t('set.invSigLabel'))}">` : '<span class="muted">—</span>') + (pendingInvoiceSignature !== undefined ? ` <span class="badge b-Pending">${esc(t('set.pendingUnsaved'))}</span>` : '');
}
function refreshInvoiceSealPreview() {
  const box = $('#invSealPrev'); if (!box) return;
  const v = pendingInvoiceSeal !== undefined ? pendingInvoiceSeal : (db && db.settings ? db.settings.invoiceSeal || '' : '');
  if (v === 'none') { box.innerHTML = '<span class="muted">' + esc(t('set.invSealNone')) + '</span>'; return; }
  const src = (typeof v === 'string' && v.indexOf('data:image/') === 0) ? v : 'assets/receipt-seal.png';
  box.innerHTML = `<img class="invoice-logo-preview" src="${esc(src)}" alt="${esc(t('set.invSealLabel'))}">` + (pendingInvoiceSeal !== undefined ? ` <span class="badge b-Pending">${esc(t('set.pendingUnsaved'))}</span>` : '');
}

/* ---------- ব্যাকআপ এনভেলপ (.itcb) — ফোন/ওয়েবে main.js ছাড়া ---------- */
const APP_IDS_ACCEPTED = ['CMS-DB', 'ITC-CB']; // নতুন + পুরনো — দুটোই রিস্টোর হয়
async function sha256Hex(str) {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  return 'fallback-' + (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
}
async function makeEnvelopeWeb(data) {
  return JSON.stringify({ app: 'CMS-DB', formatVersion: 1, createdAt: new Date().toISOString(), checksum: await sha256Hex(JSON.stringify(data)), data }, null, 1);
}
async function parseEnvelopeWeb(text) {
  let o;
  try { o = JSON.parse(text); } catch (e) { throw new Error(t('msg.fileNotBackup')); }
  if (!o || !APP_IDS_ACCEPTED.includes(o.app) || !o.data) throw new Error(t('msg.notOurBackup'));
  const sum = await sha256Hex(JSON.stringify(o.data));
  if (sum !== o.checksum) throw new Error(t('msg.checksumFail')); /* v2.8.6 (W): no fallback-prefix bypass — a fallback checksum must match exactly */
  return o;
}
function pickFile(accept) {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept || '*/*';
    inp.onchange = () => resolve(inp.files[0] || null);
    inp.click();
  });
}

/* ---------- ইমপোর্ট / রিস্টোর ---------- */
async function doRestore(res, label) {
  if (res.error) return toast(res.error, true);
  if (res.canceled) return;
  const d = res.data, nc = (d.customers || []).length, nt = (d.tx || []).length, nf = (d.fund || []).length;
  const boundN=(d.tx||[]).filter(x=>x.metaBindingStatus==='active').length, unmatchedN=(d.unmatchedExpenses||[]).filter(x=>x.status==='pending').length, modelV=(d.settings&&d.settings.modelVersion)||1;
  const when = res.createdAt ? new Date(res.createdAt).toLocaleString() : '';
  const curNc = (db.customers || []).length, curNt = (db.tx || []).length, curNf = (db.fund || []).length;
  if (!(await confirmBox(`${esc(label)} ${esc(t('msg.restoreConfirm'))}<br><b>${nc}</b> ${esc(t('msg.customersN'))}, <b>${nt}</b> ${esc(t('msg.txN'))}, <b>${nf}</b> ${esc(t('msg.fundN'))}<br><small>${esc(t('msg.restoreCurrent'))}: <b>${curNc}</b> ${esc(t('msg.customersN'))}, <b>${curNt}</b> ${esc(t('msg.txN'))}, <b>${curNf}</b> ${esc(t('msg.fundN'))}</small>${when ? `<br><small>${esc(t('msg.backupAt'))} ${esc(when)}</small>` : ''}<br><small>Model v${modelV} · ${esc(t('p2.bound'))}: ${boundN} · ${esc(t('p2.unmatched'))}: ${unmatchedN} · lots ${(d.deposits||[]).length} · audit ${(d.auditEvents||[]).length}</small><br><br>${esc(t(isElectron() ? 'msg.restoreReplace' : 'msg.restoreReplacePhone'))}`, t('msg.restoreBtn')))) return;
  /* v2.4.6: রিস্টোরের আগে safety net — PC-তে আগের মতোই; ফোনে Google
     লিংক থাকলে Drive ব্যাকআপ, না থাকলে .itcb ডাউনলোড। */
  try {
    if (isElectron()) { const sb = await window.api.safetyBackup(); if (sb && sb.ok === false) throw new Error(sb.error || 'safety backup failed'); }
    else if (driveToken()) { const sb = await driveBackupNow({ silent: true }); if (sb === false || (sb && sb.ok === false)) throw new Error(sb.error || 'safety backup failed'); }
    else await doBackupWeb();
  } catch (e) { toast(t('msg.safetyBackupFail'), true); return; } /* v2.8.6 (W) */
  db = C.ensure(d);
  Store.ensureSyncMeta(db);
  /* v2.7.2 — a restored backup may still hold v2.7.0-broken carry
     records: repair them here too (same idempotent pattern match);
     the commit() below saves + syncs them, one audit entry per pair. */
  try {
    const rep272 = C.repairV270Carried(db);
    for (const rp of rep272.repaired) {
      for (const s of rp.sources) audit('cf.repair', rp.customerName + ': v2.7.0 carry-forward repaired — new Paid ৳' + N(rp.paid) + ' for $' + rp.dollars.toFixed(2) + '; source Completed (Used $' + s.sourceUsed.toFixed(2) + ', Paid ৳' + N(s.sourcePaid) + ')');
    }
    for (const cl of (rep272.cleaned || [])) {
      audit('cf.repair', cl.customerName + ': v2.7.0 carry-forward cleanup — stale carried-in $' + cl.carriedIn.toFixed(2) + ' removed from the finalized campaign');
    }
  } catch (e) { /* repair never blocks restore */ }
  /* v2.7.3 — a restored backup may still hold the stale carriedIn the
     v2.7.2 repair could not delete (merge push): fix it here too (same
     idempotent pattern); the commit() below saves + syncs them, one
     audit entry per tx. */
  try {
    const rep273 = C.repairV273CarriedIn(db);
    for (const rp of rep273.repaired) {
      audit('cf.repair273', rp.customerName + ': stale carried-in $' + rp.carriedIn.toFixed(2) + ' set to $0 (paid-derived $' + rp.paidDollars.toFixed(2) + ') — dollars now counted once');
    }
  } catch (e) { /* repair never blocks restore */ }
  /* রিস্টোর করা রেকর্ডও সিঙ্কে উঠতে হবে: সবাইকে outbox-এ তোলা হয়
     (updatedAt না বদলে) আর lastPulledAt শূন্য করা হয়, যাতে পরের সিঙ্ক
     পুরো push + পুরো pull করে। নইলে রিস্টোর করা ডাটা শুধু এই ডিভাইসেই
     থেকে যেত — v2.1.3-এর সিঙ্ক-বাগের আসল কারণ। */
  Sync.queueAll(db);
  await commit(t('msg.restoreDone'));
  audit('backup.restore', label + ': ' + nc + ' customers, ' + nt + ' tx, ' + nf + ' fund');
}
async function doRestoreWeb() {
  const file = await pickFile('.itcb');
  if (!file) return;
  try {
    const o = await parseEnvelopeWeb(await Store.readFileText(file));
    await doRestore({ ok: true, data: o.data, createdAt: o.createdAt }, file.name);
  } catch (e) { toast(e.message, true); }
}
async function doBackupWeb() {
  const nowB = new Date(); const pB = n => String(n).padStart(2, '0');
  const stamp = nowB.getFullYear() + '-' + pB(nowB.getMonth() + 1) + '-' + pB(nowB.getDate()) + '_' + pB(nowB.getHours()) + pB(nowB.getMinutes()) + pB(nowB.getSeconds());
  const filename = `Campaign-Management-Software-Backup_${stamp}.itcb`;
  Store.downloadBackup(await makeEnvelopeWeb(db), filename);
  toast(t('msg.backupSaved') + filename);
}
/* ---------- v2.3.0 Phase 3 (Q1) — পেমেন্টের রসিদ ----------
   রসিদ শুধু দেখায় — টাকা বদলায় না। সব সংখ্যা আসল tx/fund রেকর্ড
   থেকে (Receipt.buildReceipt → core.calcTx/customerSummary/
   purchaseAvgRate)। প্রিন্ট: সিস্টেম ডায়ালগ (window.print);
   শেয়ার: wa.me-তে রসিদের টেক্সট। শেয়ার করলেই অডিট হয় (দেখা নয়)। */
/* v2.5.7 (item 6) — আসল PDF রসিদ/ইনভয়েস: PC-তে main-এর printToPDF
   (লুকানো উইন্ডোতে standalone HTML ছেপে Downloads-এ PDF ফাইল);
   ফোনে সিস্টেম প্রিন্ট ডায়ালগ (Android "Save as PDF")। রসিদের
   সংখ্যা Receipt.buildReceipt/buildInvoice থেকেই — কোনো নতুন হিসাব নয়। */
/* ---------- v2.5.9 (items 47+49) — পেশাদার রসিদ/ইনভয়েস ----------
   একটাই লেআউট, দুটো জায়গায়: স্ক্রিন মোডাল + PDF (printToPDF) —
   একই বিল্ডার (receiptBodyHtml / invoiceBodyHtml) দুটোতেই চলে, তাই
   স্ক্রিনে যা দেখায় PDF-এ ঠিক তা-ই থাকে।
   ক্রম (ব্যবহারকারীর ঠিক করা + পেশাদার রসিদের রেফারেন্স):
   লোগো + দুটি শিরোনাম → রসিদ নম্বর + তারিখ → প্রাপক → আইটেমের
   তালিকা (বিবরণ | তারিখ | পরিমাণ) → মোট → পেমেন্টের বিবরণ →
   সিল + স্বাক্ষর (একটার নিচে একটা, কোনো লেখা নয়) → ফুটার
   (ধন্যবাদ + অতিরিক্ত লেখা + তারিখ)।
   (item 49) গ্রাহকের কাগজে শুধু গ্রাহকের সংখ্যা: প্রদত্ত ৳, প্রাপ্ত
   ডলার, ব্যবহৃত (Completed-এ usedShown = পুরো প্রাপ্ত ডলার),
   অবশিষ্ট, তারিখ, পেইজ — রেট/মার্জিন/লাভ/Additional Profit/
   ফান্ডের গড় রেট কখনো নয়; সেগুলো শুধু Dashboard/প্রোফাইলে। */

/* --- লোগো (item 47a): PDF-এর data: URL উইন্ডোতে relative path চলে
   না, তাই ডিফল্ট লোগোটা data URL হিসেবে preload করা হয়; Settings-এ
   আপলোড করা লোগো আগে থেকেই data URL। মোডালেও একই src চলে।
   v2.7.4 — ডিফল্ট লোগো এখন বিল্ট-ইন DIGIBHAI লোগো
   (assets/receipt-logo.png), অ্যাপের CAS লোগো নয়। --- */
let defaultLogoDataUrl = '', defaultLogoPromise = null;
/* v2.5.9 (item 47a) — data URL ছবি ছোট করা: ডিফল্ট লোগো (1024px,
   ~960 KB) সরাসরি data URL করলে রসিদের HTML 1.3 MB হয়ে main.js-এর
   printPdf সীমা (512 KB) ছাড়িয়ে 'bad pdf html' দিয়ে PDF ভেঙে যেত —
   এই বাগটাই v2.5.9 smoke-এ ধরা পড়েছে। রসিদে লোগো সর্বোচ্চ 120px
   চওড়ায় দেখায়, তাই 480px-এ নামালেও দেখতে একই থাকে (4x)। ছবি
   ইতিমধ্যে ছোট হলে যেমন আছে তেমনই ফেরে; canvas ব্যর্থ হলে মূলটাই ফেরে। */
async function downscaleDataUrl(dataUrl, maxW) {
  try {
    if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:image/') !== 0) return dataUrl;
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = dataUrl; });
    if (!img.naturalWidth || img.naturalWidth <= maxW) return dataUrl;
    const scale = maxW / img.naturalWidth;
    const cv = document.createElement('canvas');
    cv.width = maxW; cv.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/png');
  } catch (e) { return dataUrl; }
}
function ensureDefaultLogoDataUrl() {
  if (defaultLogoDataUrl) return Promise.resolve(defaultLogoDataUrl);
  if (defaultLogoPromise) return defaultLogoPromise;
  defaultLogoPromise = (async () => {
    try {
      const res = await fetch('assets/receipt-logo.png');
      if (!res.ok) return '';
      const blob = await res.blob();
      const dataUrl = await new Promise((resolve, reject) => {
        const rd = new FileReader();
        rd.onload = () => resolve(String(rd.result || ''));
        rd.onerror = () => reject(new Error('logo-read-failed'));
        rd.readAsDataURL(blob);
      });
      /* ডিফল্ট লোগো 480px-এ নামানো হয় (উপরে দেখুন) — না হলে PDF ভাঙে। */
      defaultLogoDataUrl = await downscaleDataUrl(dataUrl, 480);
      return defaultLogoDataUrl;
    } catch (e) { return ''; }
  })();
  return defaultLogoPromise;
}
function invoiceLogoSrc(v) {
  /* v2.5.8 — v দিলে সেটাই (রসিদের draft থেকে), না দিলে Settings। */
  if (v === undefined) v = db && db.settings ? db.settings.invoiceLogo : '';
  if (v === 'none') return '';
  if (typeof v === 'string' && v.indexOf('data:image/') === 0) return v;
  /* v2.5.9 (item 47a) — ডিফল্ট লোগো data URL হিসেবে থাকলে সেটাই
     (PDF-এর data: উইন্ডোতেও চলে); preload না হলে relative path
     (মোডালে চলে, PDF অ্যাকশন preload-এর জন্য অপেক্ষা করে)।
     v2.7.4 — ডিফল্ট লোগো = বিল্ট-ইন DIGIBHAI লোগো (receipt-logo.png)। */
  if (defaultLogoDataUrl) return defaultLogoDataUrl;
  return 'assets/receipt-logo.png';
}

/* v2.7.4 (§8) — বিল্ট-ইন সিল: রসিদের ডিফল্ট সিল build-এর ভেতরেই
   থাকে (assets/receipt-seal.png), তাই আপডেট/রিইনস্টলেও হারায় না।
   Settings-এ আপলোড করা সিল থাকলে সেটাই জেতে; 'none' মানে সিল নেই;
   '' মানে বিল্ট-ইন সিল। v2.7.5 — বিল্ট-ইন ছবি এখন ব্যবহারকারীর
   দেওয়া Sil.png: স্বাক্ষর + গোল সিল একসাথে, হুবহু (redraw নয়)।
   PDF-এর data: উইন্ডোতে relative path চলে না, তাই লোগোর মতোই
   data URL-এ preload করা হয় — সিল 757px, 320px-এ নামানো হয়
   (রসিদে সর্বোচ্চ 200px চওড়ায় দেখায়; ছোট রাখলে PDF-এর HTML
   হালকা থাকে — printPdf 2 MB পর্যন্ত নেয়)। */
let defaultSealDataUrl = '', defaultSealPromise = null;
function ensureDefaultSealDataUrl() {
  if (defaultSealDataUrl) return Promise.resolve(defaultSealDataUrl);
  if (defaultSealPromise) return defaultSealPromise;
  defaultSealPromise = (async () => {
    try {
      const res = await fetch('assets/receipt-seal.png');
      if (!res.ok) return '';
      const blob = await res.blob();
      const dataUrl = await new Promise((resolve, reject) => {
        const rd = new FileReader();
        rd.onload = () => resolve(String(rd.result || ''));
        rd.onerror = () => reject(new Error('seal-read-failed'));
        rd.readAsDataURL(blob);
      });
      defaultSealDataUrl = await downscaleDataUrl(dataUrl, 480);
      return defaultSealDataUrl;
    } catch (e) { return ''; }
  })();
  return defaultSealPromise;
}
function defaultSealSrc(v) {
  if (v === undefined) v = db && db.settings ? db.settings.invoiceSeal : '';
  if (v === 'none') return '';
  if (typeof v === 'string' && v.indexOf('data:image/') === 0) return v;
  if (defaultSealDataUrl) return defaultSealDataUrl;
  return 'assets/receipt-seal.png';
}

/* --- শেয়ার্ড টুকরো: স্ক্রিন + PDF একই ক্লাস ব্যবহার করে, তাই দুটো
   একই রকম দেখায় (PDF-এর <style>-এ একই ক্লাসের নিয়ম আছে)। --- */
function receiptHeaderHtml(disp, docTitle) {
  const logo = invoiceLogoSrc(disp.logo);
  return `<div class="rc-head">${logo ? `<img class="rc-logo" src="${esc(logo)}" alt="logo">` : ''}<div class="rc-titles"><div class="rc-title1">${esc(disp.title || t('app.full'))}</div>${disp.subtitle ? `<div class="rc-title2">${esc(disp.subtitle)}</div>` : ''}<div class="rc-doctitle">${esc(docTitle)}</div></div></div>`;
}
function receiptKvHtml(rows) {
  return `<div class="rc-kv">${rows.map(x => `<div><span>${esc(x[0])}</span> <b>${esc(x[1])}</b></div>`).join('')}</div>`;
}
function receiptTotalsHtml(rows) {
  return `<div class="rc-tot">${rows.map(x => `<div class="${x.bold ? 't' : ''}"><span>${esc(x.label)}</span><b>${esc(x.value)}</b></div>`).join('')}</div>`;
}
/* v2.5.9 (item 47b) — সিল + স্বাক্ষর একটার নিচে একটা (vertical stack),
   ছবি থাকলে শুধু ছবি — নিচে কোনো লেখা নয়, কখনো "(PNG)" লেবেল নয়;
   না থাকলে কিছুই নয় (খালি জায়গা), ভাঙা ছবির আইকনও নয়।
   v2.7.4 (§8) — সিলের ডিফল্ট এখন বিল্ট-ইন সিল (defaultSealSrc):
   Settings-এ কিছু না থাকলেও সিল দেখায়; 'none' দিলে দেখায় না।
   স্বাক্ষরের ডিফল্ট ফাঁকা — সেট না করলে স্বাক্ষরের ছবি আসে না। */
function receiptSealSigHtml(disp) {
  if (!disp) return '';
  const seal = defaultSealSrc(disp.seal);
  if (!seal && !disp.signature) return '';
  return `<div class="rc-sign">${seal ? `<img class="rc-seal" src="${esc(seal)}" alt="">` : ''}${disp.signature ? `<img class="rc-sig" src="${esc(disp.signature)}" alt="">` : ''}</div>`;
}
function receiptFooterHtml(disp, dateLabel, ownerName) {
  return `<div class="rc-foot">${disp.text ? `<p>${esc(disp.text)}</p>` : ''}${disp.extraText ? `<p>${esc(disp.extraText)}</p>` : ''}<div class="rc-foot-date">${esc(t('common.date'))}: <b>${esc(dateLabel)}</b></div>${ownerName ? `<div class="rc-contact">${esc(ownerName)}</div>` : ''}</div>`;
}
/* একটি পেমেন্টের রসিদের পুরো শরীর (মোডাল + PDF — একই HTML)। */
function receiptBodyHtml(r, receiptNo, ownerName) {
  const d = r.display;
  const desc = (r.campaignLabel || t('rc.payDesc')) + (r.page ? ' — ' + r.page : '');
  return receiptHeaderHtml(d, t('rc.docTitle'))
    + receiptKvHtml([[t('rc.receiptNo'), receiptNo], [t('common.date'), r.dateLabel]])
    + `<div class="rc-h">${esc(t('rc.receivedFrom'))}</div>`
    + `<div class="rc-payer"><b>${esc(r.customerName)}</b>${r.page ? `<span> · ${esc(r.page)}</span>` : ''}${r.phone ? `<span> · ${esc(r.phone)}</span>` : ''}</div>`
    + `<table class="rc-table"><thead><tr><th>${esc(t('rc.itemDesc'))}</th><th>${esc(t('common.date'))}</th><th class="r">${esc(t('rc.itemAmount'))}</th></tr></thead><tbody><tr><td>${esc(desc)}</td><td>${esc(r.dateLabel)}</td><td class="r">${bdt(r.paid)}</td></tr></tbody></table>`
    + receiptTotalsHtml([
        { label: t('inv.totalPaid'), value: bdt(r.campaignDeposit != null ? r.campaignDeposit : r.paid), bold: true },
        { label: t('inv.totalDollars'), value: usd(r.campaignReceived != null ? r.campaignReceived : r.dollars) },
        { label: t('inv.totalUsed'), value: usd(r.campaignUsed != null ? r.campaignUsed : r.used) },
        { label: (r.campaignDue > 0 ? t('p2.campaignDue') : t('p2.campaignRemaining')), value: usd(r.campaignDue > 0 ? r.campaignDue : (r.campaignRemaining != null ? r.campaignRemaining : r.remaining)), bold: true },
        { label: t('p2.overallRemaining'), value: usd(r.customerRemaining != null ? r.customerRemaining : r.remaining) },
        { label: t('p2.overallDue'), value: usd(r.overallDue || 0) },
        { label: t('p2.heldCarry'), value: usd(r.heldCarryForward || 0) }
      ])
    + `<div class="rc-h">${esc(t('rc.payDetails'))}</div>`
    + receiptKvHtml([[t('rc.ref'), r.txId], [t('rc.datePaid'), r.dateLabel], [t('common.status'), t('status.' + r.status)]])
    + receiptSealSigHtml(d)
    + receiptFooterHtml(d, r.dateLabel, ownerName);
}
/* কাস্টমারের পুরো ইনভয়েসের শরীর (মোডাল + PDF — একই HTML)। */
function invoiceBodyHtml(inv) {
  const tot = inv.totals;
  const table = inv.items.length ? `<table class="rc-table"><thead><tr><th>${esc(t('rc.itemDesc'))}</th><th>${esc(t('common.page'))}</th><th>${esc(t('common.date'))}</th><th class="r">${esc(t('cust.paid'))}</th><th class="r">${esc(t('tx.dollarsCol'))}</th><th class="r">${esc(t('tx.usedCol'))}</th><th class="r">${esc(t('tx.leftCol'))}</th><th>${esc(t('common.status'))}</th></tr></thead><tbody>${inv.items.map(it => `<tr><td>${esc(it.campaignLabel || it.note || t('rc.payDesc'))}</td><td>${esc(it.page || '—')}</td><td>${esc(it.dateLabel)}</td><td class="r">${bdt(it.paid)}</td><td class="r">${usd(it.dollars)}</td><td class="r">${usd(it.used)}</td><td class="r ${negCls(it.remaining)}">${it.due > 0 ? esc(t('status.Due')) + ' ' + usd(it.due) : usd(it.remaining)}</td><td>${esc(t('status.' + it.status))}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">' + esc(t('inv.noTx')) + '</p>';
  const totRows = [];
  if (inv.items.length > 1) totRows.push({ label: t('rc.subtotal'), value: bdt(tot.paid) });
  totRows.push({ label: t('inv.totalPaid'), value: bdt(tot.paid), bold: true });
  totRows.push({ label: t('inv.totalDollars'), value: usd(tot.dollars) });
  totRows.push({ label: t('inv.totalUsed'), value: usd(tot.used) });
  totRows.push({ label: t('p2.overallRemaining'), value: usd(inv.customerRemaining != null ? inv.customerRemaining : tot.remaining), bold: true });
  totRows.push({ label: t('p2.overallDue'), value: usd(inv.overallDue || 0), bold: true });
  totRows.push({ label: t('p2.heldCarry'), value: usd(inv.heldCarryForward || 0) });
  return receiptHeaderHtml({ title: inv.title, subtitle: inv.subtitle, logo: inv.logo }, t('inv.docTitle'))
    + receiptKvHtml([[t('inv.number'), inv.invoiceNo], [t('common.date'), inv.dateLabel]])
    + `<div class="rc-h">${esc(t('inv.billTo'))}</div>`
    + `<div class="rc-payer"><b>${esc(inv.customerName)}</b>${inv.page ? `<span> · ${esc(inv.page)}</span>` : ''}${inv.phone ? `<span> · ${esc(inv.phone)}</span>` : ''}</div>`
    + table
    + receiptTotalsHtml(totRows)
    + `<div class="rc-h">${esc(t('rc.payDetails'))}</div>`
    + receiptKvHtml([[t('inv.number'), inv.invoiceNo], [t('rc.datePaid'), inv.dateLabel], [t('inv.items'), String(tot.count)]])
    + receiptSealSigHtml({ seal: inv.seal, signature: inv.signature })
    + receiptFooterHtml({ text: inv.text, extraText: inv.extraText }, inv.dateLabel, inv.ownerName);
}

/* v2.5.7 (item 6) — আসল PDF রসিদ/ইনভয়েস: PC-তে main-এর printToPDF
   (লুকানো উইন্ডোতে standalone HTML ছেপে Downloads-এ PDF ফাইল);
   ফোনে (item 48) jsPDF দিয়ে আসল PDF বাইট বানিয়ে Filesystem-এ
   সংরক্ষণ + Share — window.print নয়। রসিদের সংখ্যা
   Receipt.buildReceipt/buildInvoice থেকেই — কোনো নতুন হিসাব নয়। */
function docHtml(title, inner) {
  return '<!doctype html><html lang="bn"><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>body{font-family:Inter,"Nirmala UI",sans-serif;color:#000;margin:0;padding:24px;font-size:14px}h2{margin:0 0 4px;font-size:20px}.muted{color:#555}table{border-collapse:collapse;width:100%;margin-top:12px;table-layout:fixed}th,td{border:1px solid #999;padding:6px 8px;text-align:left;font-size:13px;overflow-wrap:anywhere}th{background:#eee}.r{text-align:right}.tot{margin-top:12px}.tot div{display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #ddd}.tot .t{font-weight:800;font-size:16px;border-bottom:none}'
    + '.rc-head{display:flex;gap:16px;align-items:flex-start;margin-bottom:14px}.rc-logo{max-width:120px;max-height:64px;object-fit:contain}.rc-title1{font-size:20px;font-weight:800}.rc-title2{font-size:13px;color:#444;margin-top:2px}.rc-doctitle{font-size:15px;font-weight:800;letter-spacing:2px;margin-top:8px;color:#0b1f4e}.rc-kv{display:flex;flex-wrap:wrap;gap:4px 24px;margin:6px 0 10px;font-size:13px}.rc-kv span{color:#555}.rc-h{font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:#0b1f4e;margin:14px 0 4px}.rc-payer{font-size:14px;margin-bottom:6px}.rc-table{margin-top:6px}.rc-table th,.rc-table td{border:1px solid #999;padding:6px 8px;text-align:left;font-size:13px}.rc-table th{background:#eee}.rc-tot{margin-top:12px}.rc-tot div{display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #ddd}.rc-tot .t{font-weight:800;font-size:16px;border-bottom:none}.rc-sign{margin-top:22px;display:flex;flex-direction:column;gap:10px;align-items:flex-start}.rc-sign img{max-height:92px;max-width:264px}.rc-foot{margin-top:22px;border-top:1px solid #999;padding-top:10px;font-size:13px}.rc-foot p{margin:4px 0}.rc-foot-date{margin-top:8px}.rc-contact{color:#555;margin-top:4px}'
    + '</style></head><body>' + inner + '</body></html>';
}
function receiptDocHtml(txId) {
  const tx = db.tx.find(x => x.id === txId); if (!tx) return null;
  const r = Receipt.buildReceipt(db, tx, C, receiptDrafts[txId]); if (!r) return null;
  const receiptNo = 'RCP-' + (r.dateISO || '').replace(/-/g, '') + '-' + String(tx.id).slice(0, 8);
  return { html: docHtml(t('rc.title'), receiptBodyHtml(r, receiptNo, db.settings.ownerName || '')), filename: 'Receipt-' + (r.dateISO || 'x') + '-' + String(tx.id).slice(0, 8) + '.pdf', kind: 'receipt', data: r, receiptNo };
}
function invoiceDocHtml(custId) {
  const c = custById(custId); if (!c) return null;
  const inv = Receipt.buildInvoice(db, c, C, invoiceDrafts[custId]); if (!inv) return null;
  return { html: docHtml(t('inv.title'), invoiceBodyHtml(inv)), filename: 'Invoice-' + inv.invoiceNo + '.pdf', kind: 'invoice', data: inv };
}
async function downloadPdfDoc(doc) {
  if (!doc) return;
  if (isElectron() && window.api.printPdf) {
    toast(t('rc.pdfMaking'));
    const r = await window.api.printPdf(doc.html, doc.filename);
    if (r && r.ok) toast(t('rc.pdfSaved').replace('{path}', r.path));
    else toast(t('rc.pdfFailed') + (r && r.error ? ': ' + r.error : ''), true);
    return;
  }
  /* v2.5.9 (item 48) — ফোনে window.print নয়: আসল PDF বাইট বানিয়ে
     ডিভাইসে সংরক্ষণ + Share (savePdfOnPhone)। */
  if (isCapacitorEnv()) { await savePdfOnPhone(doc); return; }
  toast(t('rc.pdfFailed'), true); /* print removed: Download PDF only */
}

/* v2.5.9 (item 48) — ফোনে PDF সংরক্ষণ + শেয়ার।
   ফোনে window.print()-এ "Save as PDF" আসে না (শুধু দেখা যেত) —
   তাই এখানে আসল PDF বাইট (MobilePdf: html2canvas + jsPDF) বানিয়ে
   প্রথমে Filesystem-এ app-এর নিজের জায়গায় (EXTERNAL — অনুমতি
   লাগে না, সবসময় চলে) লেখা হয়, তারপর Share প্লাগইন সিস্টেম
   শেয়ার শিট খোলে — WhatsApp / Drive / "Save to Files" (সেখান
   থেকে Downloads-এ রাখা যায়)। সরাসরি Downloads-এ লেখা যায় না:
   Filesystem v6-এ Downloads ডিরেক্টরি নেই, আর Android 11+
   scoped storage সরাসরি public ফোল্ডারে লেখা আটকায়।
   Share বাতিল হলেও ফাইলটা ফোনে লেখা থাকে — আবার PDF চাপলেই
   শেয়ার শিট আবার আসে। */
function getPhonePdfPlugins() {
  try {
    const caps = window.Capacitor && window.Capacitor.Plugins;
    if (!caps) return null;
    return { fs: caps.Filesystem || null, share: caps.Share || null };
  } catch (e) { return null; }
}
function bytesToBase64(bytes) {
  let out = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(out);
}
async function savePdfOnPhone(doc) {
  toast(t('rc.pdfMaking'));
  let bytes, viaText = false;
  try {
    if (!window.MobilePdf) throw new Error('mobile-pdf-missing');
    bytes = await window.MobilePdf.htmlToPdfBytes(doc.html);
    if (!bytes || !bytes.length) throw new Error('empty-pdf');
  } catch (e) {
    /* v2.7.0 — html2canvas ফোনে ব্যর্থ হতে পারে (WebView
       ক্যানভাস/ফন্ট সীমা): তখন টেক্সট-শুধু PDF ফলব্যাক —
       সংখ্যা/তারিখ/রসিদ নম্বর আসল থাকে (বাংলা লেবেল jsPDF-এর
       বিল্ট-ইন ফন্টে আঁকা যায় না বলে ইংরেজিতে)। কিছু না পাওয়ার
       চেয়ে এটাই ভালো। ফলব্যাকও ব্যর্থ হলে কারণসহ জানানো হয়। */
    try {
      if (!window.MobilePdf || !window.MobilePdf.textPdfBytes) throw e;
      bytes = await window.MobilePdf.textPdfBytes(doc);
      viaText = true;
      if (!bytes || !bytes.length) throw new Error('empty-pdf');
    } catch (e2) {
      toast(t('rc.pdfFailed') + (e2 && e2.message ? ': ' + e2.message : ''), true);
      return { ok: false, error: String((e2 && e2.message) || e2) };
    }
  }
  const filename = doc.filename || 'Receipt.pdf';
  const plugins = getPhonePdfPlugins();
  let savedUri = '', writeError = null;
  if (plugins && plugins.fs) {
    try {
      const r = await plugins.fs.writeFile({ path: filename, data: bytesToBase64(bytes), directory: 'EXTERNAL' });
      savedUri = (r && r.uri) || '';
    } catch (e) { writeError = e; /* নিচে আসল কারণ জানানো হয় */ }
  }
  /* ১) নেটিভ Share — ফাইল ফোনে + সিস্টেম শেয়ার শিট। */
  if (plugins && plugins.share && savedUri) {
    try {
      await plugins.share.share({ title: filename, url: savedUri, dialogTitle: t('rc.pdfShareTitle') });
    } catch (e) {
      /* Share বাতিল হলে ফাইলটা ফোনে লেখা আছে — সেটাই জানানো হয়;
         আসল ত্রুটি হলে কারণসহ জানানো হয়। */
      if (e && /cancel/i.test(String(e.message || e))) { toast(t('rc.pdfSavedPhone').replace('{path}', filename)); return { ok: true, method: 'saved', viaText }; }
      toast(t('rc.pdfFailed') + (e && e.message ? ': ' + e.message : ''), true);
      return { ok: false, error: String((e && e.message) || e) };
    }
    toast(t('rc.pdfSavedPhone').replace('{path}', filename));
    return { ok: true, method: 'share', viaText };
  }
  /* ২) Web Share API (নেটিভ প্লাগইন না থাকলে)। */
  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare) {
    try {
      const file = new File([bytes], filename, { type: 'application/pdf' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        toast(t('rc.pdfSavedPhone').replace('{path}', filename));
        return { ok: true, method: 'webshare', viaText };
      }
    } catch (e) { /* নিচে পড়ে */ }
  }
  /* ৩) ফাইল লেখা থাকলে তার নাম জানানো হয়; না থাকলে আসল কারণসহ
     ব্যর্থতা জানানো হয় — কখনো নীরবে কিছু হয় না। (আগের
     window.open পথটা ফোনের WebView-এ কিছুই খুলত না, তবু
     "খোলা হয়েছে" টোস্ট দিত — তুলে দেওয়া হয়েছে।) */
  if (savedUri) { toast(t('rc.pdfSavedPhone').replace('{path}', filename)); return { ok: true, method: 'saved', viaText }; }
  toast(t('rc.pdfFailed') + (writeError ? ': ' + (writeError.message || writeError) : ''), true);
  return { ok: false, error: String((writeError && writeError.message) || 'no-save-path') };
}

/* v2.5.8, item 42 — রসিদ/ইনভয়েসের পেশাদার ফরম্যাট: উপরে লোগো +
   দুটি শিরোনাম + নম্বর + তারিখ, তারপর প্রাপক, আইটেমের তালিকা,
   মোট, পেমেন্টের বিবরণ, নিচে সিল + স্বাক্ষর (একটার নিচে একটা),
   ফুটারে ধন্যবাদ + তারিখ। জেনারেটের আগে লেখা বদলাতে চাইলে Edit
   text — সেটা শুধু এই রসিদ/ইনভয়েসের জন্য (draft), Settings
   বদলায় না। */
const receiptDrafts = {}, invoiceDrafts = {};
function showReceipt(txId) {
  const tx = db.tx.find(x => x.id === txId); if (!tx) return;
  const r = Receipt.buildReceipt(db, tx, C, receiptDrafts[txId]); if (!r) return;
  const receiptNo = 'RCP-' + (r.dateISO || '').replace(/-/g, '') + '-' + String(tx.id).slice(0, 8);
  modal({
    title: t('rc.title'), wide: true, noFooter: true,
    body: `<div class="receipt">${receiptBodyHtml(r, receiptNo, db.settings.ownerName || '')}
      ${receiptDrafts[txId] ? `<p><span class="badge b-Pending">${esc(t('set.pendingUnsaved'))}</span></p>` : ''}
      <div class="row no-print doc-actions"><button class="btn pri" data-act="receiptShare" data-id="${tx.id}">${esc(t('rc.share'))}</button><button class="btn" data-act="receiptPdf" data-id="${tx.id}">${ic('download')} ${esc(t('rc.pdf'))}</button><button class="btn" data-act="editReceiptText" data-id="${tx.id}">${ic('edit')} ${esc(t('rc.editText'))}</button></div>
    </div>`
  });
}

function editReceiptText(txId) {
  const tx = db.tx.find(x => x.id === txId); if (!tx) return;
  const r = Receipt.buildReceipt(db, tx, C, receiptDrafts[txId]); if (!r) return;
  const d = r.display;
  modal({
    title: t('rc.editText'), wide: true, noFooter: true,
    body: `<div class="form"><label class="full">${esc(t('set.invTitleLabel'))}<input id="edTitle" value="${esc(d.title)}"></label>
    <label class="full">${esc(t('set.invSubtitleLabel'))}<input id="edSubtitle" value="${esc(d.subtitle || '')}"></label>
    <label class="full">${esc(t('set.invTextLabel'))}<textarea id="edText" rows="3">${esc(d.text)}</textarea></label>
    <label class="full">${esc(t('set.invExtraTextLabel'))}<textarea id="edExtra" rows="2">${esc(d.extraText)}</textarea></label></div>
    <p class="hint">${esc(t('rc.editHint'))}</p>
    <div class="row" style="margin-top:12px"><button class="btn pri" data-act="applyReceiptText" data-id="${txId}">${esc(t('rc.applyText'))}</button><button class="btn" data-act="resetReceiptText" data-id="${txId}">${esc(t('rc.resetText'))}</button><button class="btn" data-m="close">${esc(t('common.close'))}</button></div>`
  });
}
function editInvoiceText(custId) {
  const c = custById(custId); if (!c) return;
  const inv = Receipt.buildInvoice(db, c, C, invoiceDrafts[custId]); if (!inv) return;
  modal({
    title: t('rc.editText'), wide: true, noFooter: true,
    body: `<div class="form"><label class="full">${esc(t('set.invTitleLabel'))}<input id="edTitle" value="${esc(inv.title)}"></label>
    <label class="full">${esc(t('set.invSubtitleLabel'))}<input id="edSubtitle" value="${esc(inv.subtitle || '')}"></label>
    <label class="full">${esc(t('set.invTextLabel'))}<textarea id="edText" rows="3">${esc(inv.text)}</textarea></label>
    <label class="full">${esc(t('set.invExtraTextLabel'))}<textarea id="edExtra" rows="2">${esc(inv.extraText)}</textarea></label></div>
    <p class="hint">${esc(t('rc.editHint'))}</p>
    <div class="row" style="margin-top:12px"><button class="btn pri" data-act="applyInvoiceText" data-id="${custId}">${esc(t('rc.applyText'))}</button><button class="btn" data-act="resetInvoiceText" data-id="${custId}">${esc(t('rc.resetText'))}</button><button class="btn" data-m="close">${esc(t('common.close'))}</button></div>`
  });
}

/* ---------- v2.5.0 — আসল ইনভয়েস (প্রিন্ট বোতাম এখন এটাই ছাপে) ----------
   স্ক্রিন প্রিন্ট নয়: Receipt.buildInvoice() থেকে কাস্টমারের সব
   লেনদেন (লাইন আইটেম) + মোট (প্রদত্ত, প্রাপ্ত ডলার, ব্যবহৃত,
   অবশিষ্ট/বকেয়া) — তারিখ, কাস্টমার, মোট সব নিজে থেকে বসে। লেখা
   আর লোগো Settings-এর ইনভয়েস সেটিংস থেকে (invoiceText /
   invoiceLogo)। প্রিন্ট বোতাম window.print() ডাকে — @media print
   নিয়মে শুধু ইনভয়েসটাই ছাপে। */
function showInvoice(custId) {
  const c = custById(custId); if (!c) return;
  const inv = Receipt.buildInvoice(db, c, C, invoiceDrafts[custId]); if (!inv) return;
  modal({
    title: t('inv.title') + ' — ' + c.name, wide: true, noFooter: true,
    body: `<div class="invoice">${invoiceBodyHtml(inv)}
      ${invoiceDrafts[custId] ? `<p><span class="badge b-Pending">${esc(t('set.pendingUnsaved'))}</span></p>` : ''}
      <div class="row no-print doc-actions"><button class="btn pri" data-act="invoicePdf" data-id="${c.id}">${ic('download')} ${esc(t('rc.pdf'))}</button>${c.phone ? `<button class="btn wa" data-act="invoiceShareWa" data-id="${c.id}">${waIc()} ${esc(t('inv.shareWa'))}</button>` : ''}<button class="btn" data-act="editInvoiceText" data-id="${c.id}">${ic('edit')} ${esc(t('rc.editText'))}</button><button class="btn" data-m="close">${esc(t('common.close'))}</button></div>
    </div>`
  });
}
/* ---------- অ্যালার্ম সিস্টেম (v2.6.0) ----------
   প্রতি ক্যাম্পেইনে একটা অ্যালার্ম (ঘণ্টা আইকন): অন/অফ + টাইম সেট
   (তারিখ দিয়ে / এত দিন-ঘণ্টা-মিনিট পরে), ছোট নোট (প্রি-লোডেড ৮ চিপ
   + কাস্টম লেখা; কাস্টম লিখলে কাস্টমটাই চলে)।
   ফোনে OS-লেভেলে শিডিউল (Alarm.schedule → LocalNotifications) —
   অ্যাপ বন্ধ থাকলেও বাজে (MANDATORY)। PC-তে সফটওয়্যার খোলা থাকলে
   ইন-অ্যাপ ব্যানার + শব্দ; বন্ধ থাকলে কিছুই নয়। বাজার সময় দেখানোর
   ক্রম: নাম → নোট → অ্যালার্ম। Dismiss / Snooze ১/২/৩ ঘণ্টা /
   ক্যাম্পেইনে যান। Completed হলে অ্যালার্ম অটো-বাতিল।
   v1: একবারের অ্যালার্মই (repeat নয়)। */
const alarmBannerShownIds = new Set();
let alarmCheckTimer = null;
function alarmLabels() {
  return { dismiss: t('alarm.dismiss'), snooze1: t('alarm.snooze1'), snooze2: t('alarm.snooze2'), snooze3: t('alarm.snooze3'), channelName: t('alarm.channelName'), channelDesc: t('alarm.channelDesc') };
}
async function scheduleAlarmForTx(tx) {
  if (!Alarm || !tx) return { ok: false, reason: 'no-alarm-module' };
  return Alarm.schedule(tx, custName(tx.customerId), alarmLabels());
}
function p2(n) { return String(n).padStart(2, '0'); }
function updateAlarmPreview(ov) {
  const p = ov.querySelector('#alarmPreview'); if (!p || !Alarm) return;
  const on = ov.querySelector('[name="alarmOn"]');
  if (on && !on.checked) { p.textContent = t('alarm.off'); return; }
  const modeEl = ov.querySelector('[name="alarmMode"]:checked');
  const mode = modeEl ? modeEl.value : 'date';
  let r;
  if (mode === 'relative') {
    r = Alarm.computeFireTime('relative', {
      days: ov.querySelector('[name="alarmDays"]').value,
      hours: ov.querySelector('[name="alarmHours"]').value,
      minutes: ov.querySelector('[name="alarmMinutes"]').value
    });
  } else {
    r = Alarm.computeFireTime('date', {
      date: ov.querySelector('[name="alarmDate"]').value,
      time: ov.querySelector('[name="alarmTime"]').value
    });
  }
  p.textContent = r.error ? t(r.error === 'empty' ? 'alarm.invalidEmpty' : r.error === 'invalid' ? 'alarm.invalid' : 'alarm.invalidPast')
    : t('alarm.willRing') + ': ' + Alarm.formatFireTime(r.fireAt);
}
function openAlarmDialog(txId) {
  const tx = db.tx.find(x => x.id === txId); if (!tx || !Alarm) return;
  if (tx.status === 'Completed' || tx.status === 'Carry Forward' || tx.lifecycleStatus === 'Archived') { toast(t('alarm.blocked'), true); return; }
  const a = Alarm.normalizeAlarm(tx.alarm);
  const now = new Date();
  let dateVal, timeVal, relD = 0, relH = 0, relM = 0;
  if (a) {
    const d = new Date(a.fireAt);
    dateVal = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
    timeVal = p2(d.getHours()) + ':' + p2(d.getMinutes());
    const diffMin = Math.max(0, Math.round((a.fireAt - Date.now()) / 60000));
    relD = Math.floor(diffMin / 1440); relH = Math.floor((diffMin % 1440) / 60); relM = diffMin % 60;
  } else {
    const d1 = new Date(now.getTime() + 3600000);
    dateVal = d1.getFullYear() + '-' + p2(d1.getMonth() + 1) + '-' + p2(d1.getDate());
    timeVal = p2(d1.getHours()) + ':' + p2(d1.getMinutes());
  }
  const mode = (a && a.mode) || 'date';
  const note = (a && a.note) || '';
  const chips = Alarm.PRESET_NOTES.map(n =>
    `<button type="button" class="note-chip${n === note ? ' on' : ''}" data-act="alarmChip" data-note="${esc(n)}">${esc(n)}</button>`).join('');
  modal({
    title: t('alarm.setTitle') + ' — ' + custName(tx.customerId),
    body: `<div class="form alarm-form">
      <label class="full alarm-toggle-row"><span>${esc(t('alarm.on'))}</span><input type="checkbox" name="alarmOn" class="alarm-toggle" ${!a || a.enabled ? 'checked' : ''}></label>
      <div class="alarm-modes full">
        <label><input type="radio" name="alarmMode" value="date" ${mode === 'date' ? 'checked' : ''}> ${esc(t('alarm.modeDate'))}</label>
        <label><input type="radio" name="alarmMode" value="relative" ${mode === 'relative' ? 'checked' : ''}> ${esc(t('alarm.modeRelative'))}</label>
      </div>
      <div id="alarmDateFields" class="full ${mode === 'date' ? '' : 'hidden'}">
        <label>${esc(t('alarm.date'))} <input type="date" name="alarmDate" value="${dateVal}"></label>
        <label>${esc(t('alarm.time'))} <input type="time" name="alarmTime" value="${timeVal}"></label>
      </div>
      <div id="alarmRelFields" class="full ${mode === 'relative' ? '' : 'hidden'}">
        <label>${esc(t('alarm.days'))} <input type="number" name="alarmDays" min="0" max="365" value="${relD}"></label>
        <label>${esc(t('alarm.hours'))} <input type="number" name="alarmHours" min="0" max="23" value="${relH}"></label>
        <label>${esc(t('alarm.minutes'))} <input type="number" name="alarmMinutes" min="0" max="59" value="${relM}"></label>
      </div>
      <div class="alarm-preview full" id="alarmPreview"></div>
      <div class="alarm-notes full"><label>${esc(t('alarm.noteCustom'))}</label>
        <input name="alarmNote" placeholder="${esc(t('alarm.notePh'))}" value="${esc(note)}" autocomplete="off">
        <div class="note-chips">${chips}</div>
      </div>
      <div id="alarmExactWarn" class="alarm-warn full hidden"></div>
    </div>`,
    onOpen: ov => {
      const syncMode = () => {
        const mEl = ov.querySelector('[name="alarmMode"]:checked');
        const m = mEl ? mEl.value : 'date';
        const df = ov.querySelector('#alarmDateFields'), rf = ov.querySelector('#alarmRelFields');
        if (df) df.classList.toggle('hidden', m !== 'date');
        if (rf) rf.classList.toggle('hidden', m !== 'relative');
        updateAlarmPreview(ov);
      };
      ov.oninput = () => syncMode();
      ov.onchange = () => syncMode();
      syncMode();
      /* Android 12+ exact-alarm: না দিলে অ্যালার্ম দেরিতে বাজতে
         পারে — ডায়ালগেই জানানো হয় + সেটিংস খোলার বোতাম। */
      (async () => {
        try {
          const r = await Alarm.checkExactAlarm();
          if (r && r.supported && r.status === 'denied') {
            const w = ov.querySelector('#alarmExactWarn');
            if (w) {
              w.classList.remove('hidden');
              w.innerHTML = `<span>${esc(t('alarm.exactDenied'))}</span> <button type="button" class="btn sm" data-act="alarmOpenSettings">${esc(t('alarm.openExactSettings'))}</button>`;
            }
          }
        } catch (e) { /* সতর্কতা না দেখালে অ্যালার্ম তবু চলবে */ }
      })();
    },
    onSave: async () => {
      /* modal-এর data সংগ্রহ checkbox/radio-র জন্য ভরসাযোগ্য নয়
         (value সবসময় থাকে, checked নয়) — overlay থেকেই পড়া হয়। */
      const ov = document.querySelector('#overlay');
      const on = ov.querySelector('[name="alarmOn"]');
      if (!on || !on.checked) {
        if (tx.alarm && tx.alarm.enabled) {
          tx.alarm.enabled = false;
          if (Alarm) Alarm.cancel(tx.id).catch(() => {});
          audit('alarm.cancel', custName(tx.customerId));
          await commit(t('alarm.cancelled'), [{ type: 'tx', id: tx.id }]);
        }
        return true;
      }
      const modeEl = ov.querySelector('[name="alarmMode"]:checked');
      const m = modeEl ? modeEl.value : 'date';
      let r;
      if (m === 'relative') {
        r = Alarm.computeFireTime('relative', {
          days: ov.querySelector('[name="alarmDays"]').value,
          hours: ov.querySelector('[name="alarmHours"]').value,
          minutes: ov.querySelector('[name="alarmMinutes"]').value
        });
      } else {
        r = Alarm.computeFireTime('date', {
          date: ov.querySelector('[name="alarmDate"]').value,
          time: ov.querySelector('[name="alarmTime"]').value
        });
      }
      if (r.error) { toast(t(r.error === 'empty' ? 'alarm.invalidEmpty' : r.error === 'invalid' ? 'alarm.invalid' : 'alarm.invalidPast'), true); return false; }
      const noteVal = (ov.querySelector('[name="alarmNote"]').value || '').trim();
      tx.alarm = { enabled: true, fireAt: r.fireAt, note: noteVal, mode: m, setAt: Date.now() };
      await commit(t('alarm.saved'), [{ type: 'tx', id: tx.id }]);
      audit('alarm.set', custName(tx.customerId) + ' — ' + Alarm.formatFireTime(r.fireAt) + (noteVal ? ' · ' + noteVal : ''));
      const sr = await scheduleAlarmForTx(tx);
      if (sr && sr.reason === 'permission-denied') toast(t('alarm.permissionDenied'), true, 8000);
      return true;
    }
  });
}
/* বাজার সময়ের ব্যানার (নাম → নোট → অ্যালার্ম): #bridgeBanner-এর
   মতোই #view-এর বাইরে, তাই নিজের delegated handler লাগে। একটি
   অ্যালার্মের জবাব না দেওয়া পর্যন্ত ব্যানার থাকে; পরের due
   অ্যালার্ম জবাবের পর checkDueAlarms()-এ দেখাবে। */
function showAlarmBanner(tx, missed) {
  const el = $('#alarmBanner'); if (!el || !tx || !Alarm) return;
  const a = Alarm.normalizeAlarm(tx.alarm); if (!a) return;
  const name = custName(tx.customerId);
  const note = a.note ? a.note : t('alarm.noNote');
  el.innerHTML = `<div class="ab-body"><div class="ab-name">${esc(name)}</div><div class="ab-note">${esc(note)}</div><div class="ab-time muted">${esc((missed ? t('alarm.missed') + ' · ' : '') + Alarm.formatFireTime(a.fireAt))}</div></div><div class="ab-actions"><button class="btn sm" data-act="alarmDismiss" data-id="${tx.id}">${esc(t('alarm.dismiss'))}</button><button class="btn sm" data-act="alarmSnooze" data-id="${tx.id}" data-hours="1">${esc(t('alarm.snooze1'))}</button><button class="btn sm" data-act="alarmSnooze" data-id="${tx.id}" data-hours="2">${esc(t('alarm.snooze2'))}</button><button class="btn sm" data-act="alarmSnooze" data-id="${tx.id}" data-hours="3">${esc(t('alarm.snooze3'))}</button><button class="btn sm pri" data-act="alarmGo" data-id="${tx.id}">${esc(t('alarm.goToCampaign'))}</button></div>`;
  el.classList.remove('hidden');
  alarmBannerShownIds.add(tx.id);
  if (isElectron()) playAlarmSound();
  else if (typeof navigator !== 'undefined' && navigator.vibrate) { try { navigator.vibrate(200); } catch (e) { /* ignore */ } }
}
function hideAlarmBanner(txId) {
  const el = $('#alarmBanner'); if (!el) return;
  el.classList.add('hidden'); el.innerHTML = '';
  if (txId) alarmBannerShownIds.delete(txId);
}
function playAlarmSound() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const now = ctx.currentTime;
    [0, 0.35, 0.7].forEach(off => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = 880; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, now + off);
      g.gain.exponentialRampToValueAtTime(0.25, now + off + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.3);
      o.connect(g); g.connect(ctx.destination);
      o.start(now + off); o.stop(now + off + 0.32);
    });
  } catch (e) { /* শব্দ না বাজলে ব্যানারই যথেষ্ট */ }
}
/* ৩০ সেকেন্ডের due-চেক (PC-তে প্রাথমিক পথ; ফোনে missed-অ্যালার্মের
   safety net): ফোনে OS নোটিফিকেশন বাজার ৫ মিনিটের মধ্যে অ্যাপ খোলা
   থাকলে ব্যানার দেখানো হয় না (দ্বৈত অ্যালার্ম নয়); ৫ মিনিট পরেও
   enabled থাকলে (সোয়াইপ করে সরানো হয়েছে) missed ব্যানার দেখাবে। */
function checkDueAlarms() {
  if (!Alarm || !db || gateShown) return;
  const now = Date.now();
  const due = db.tx.filter(tx => {
    const a = Alarm.normalizeAlarm(tx.alarm);
    return a && a.enabled && tx.status !== 'Completed' && tx.status !== 'Carry Forward' && tx.lifecycleStatus !== 'Archived' && a.fireAt <= now && !alarmBannerShownIds.has(tx.id);
  }).sort((x, y) => x.alarm.fireAt - y.alarm.fireAt);
  if (!due.length) return;
  const tx = due[0];
  if (Alarm.isNativeAlarmAvailable() && tx.alarm.fireAt > now - Alarm.MISSED_AFTER_MS) return;
  showAlarmBanner(tx, Alarm.isMissed(tx.alarm, now));
}
/* বুটে + সফল সিঙ্কের পর: অন্য ডিভাইসে সেট করা / রিস্টার্টের পরের
   অ্যালার্ম আবার OS-এ শিডিউল করা। Completed-এর অ্যালার্ম বাতিল
   হলে ফ্ল্যাগ নামিয়ে commit করা হয় (সিঙ্কেও যায়)। */
async function reconcileAlarms() {
  if (!Alarm || !db) return { scheduled: 0, cancelled: 0, skipped: 0, changedTxIds: [] };
  const out = await Alarm.reconcile(db, tx => custName(tx.customerId));
  if (out.changedTxIds.length) {
    for (const id of out.changedTxIds) Sync.markChanged(db, 'tx', id);
    await Store.save(db).catch(() => {});
    if (out.cancelled) audit('alarm.cancel', out.cancelled + ' alarm(s) auto-cancelled (campaign completed)');
    render();
  }
  return out;
}
/* OS নোটিফিকেশনে চাপ (ফোন): actionId ছাড়া = body ট্যাপ →
   ক্যাম্পেইনে যান + অ্যালার্ম স্বীকৃত (একবারের অ্যালার্ম)।
   গেট খোলা থাকলে (লগইন হয়নি) নেভিগেশন নয় — শুধু অ্যালার্মের
   অবস্থা বদলায়; লগইনের পর missed ব্যানার দেখাবে। */
async function handleAlarmAction(ev) {
  if (!ev || !ev.notification || !ev.notification.extra) return;
  const tx = db.tx.find(x => x.id === ev.notification.extra.txId);
  if (!tx) return;
  const actionId = ev.actionId || '';
  hideAlarmBanner(tx.id);
  if (actionId === 'dismiss') { await dismissAlarm(tx); return; }
  const sm = /^snooze-(\d)$/.exec(actionId);
  if (sm) { await snoozeAlarm(tx, +sm[1]); return; }
  await acknowledgeAlarm(tx);
  if (!gateShown) viewTxDetail(tx.id);
}
async function dismissAlarm(tx) {
  if (tx.alarm) tx.alarm.enabled = false;
  if (Alarm && Alarm.cancel) Alarm.cancel(tx.id).catch(() => {});
  hideAlarmBanner(tx.id);
  await commit(t('alarm.cancelled'), [{ type: 'tx', id: tx.id }]);
  audit('alarm.dismiss', custName(tx.customerId));
}
async function snoozeAlarm(tx, hours) {
  if (!tx.alarm) return;
  tx.alarm.fireAt = Date.now() + (hours || 1) * 3600 * 1000;
  tx.alarm.enabled = true;
  hideAlarmBanner(tx.id);
  await commit(t('alarm.saved') + ' — ' + Alarm.formatFireTime(tx.alarm.fireAt), [{ type: 'tx', id: tx.id }]);
  const r = await scheduleAlarmForTx(tx);
  if (r && r.reason === 'permission-denied') toast(t('alarm.permissionDenied'), true, 8000);
  audit('alarm.snooze', custName(tx.customerId) + ' — +' + (hours || 1) + 'h');
  checkDueAlarms();
}
async function acknowledgeAlarm(tx) {
  if (tx.alarm) tx.alarm.enabled = false;
  if (Alarm && Alarm.cancel) Alarm.cancel(tx.id).catch(() => {});
  hideAlarmBanner(tx.id);
  await commit(undefined, [{ type: 'tx', id: tx.id }]);
  audit('alarm.ack', custName(tx.customerId));
}

/* v2.5.7 (item 22) — Drive এররকে সরল বাংলায়: "Drive API 403:
   insufficientPermissions: ..." নয় — কী করতে হবে, সেটাই বলে।
   আসল এরর স্ট্রিং অডিট লগে থাকে (runBridgeCycle-এ)। */
function bridgePlainErrorText(errText) {
  const e = String(errText || '');
  /* চক্রের কারণগুলো (busy / not-linked / unavailable) আগেই সরল ভাষায়
     আছে (bridge.cycleReason.*) — সেগুলোই দেখানো হয়, যাতে হাতে চাপলে
     সবসময় নির্দিষ্ট কারণসহ "Command check skipped:" টোস্ট আসে। */
  if (e === 'busy') return t('bridge.cycleReason.busy');
  if (e === 'not-linked') return t('bridge.cycleReason.not-linked');
  if (e === 'unavailable') return t('bridge.cycleReason.unavailable');
  if (/drive-token-expired|401/.test(e)) return t('bridge.errTokenExpired');
  if (/insufficientPermissions/.test(e)) return t('bridge.errNoScope');
  if (/accessNotConfigured/.test(e)) return t('bridge.errApiNotEnabled');
  if (/drive-timeout|timed out/i.test(e)) return t('bridge.errTimeout');
  if (/Failed to fetch|network|NetworkError/i.test(e)) return t('bridge.errNetwork');
  return t('bridge.errGeneric');
}

/* ---------- অ্যাকশন হ্যান্ডলার ---------- */

/* v2.3.0 (Google লগইন ঠিক করা): ধরে রাখা Google credential দিয়ে লিঙ্ক।
   শুধু তখনই চলে যখন pendingGoogleCredential আছে (Google চাপার পর
   account-exists এরর এসেছিল) আর ব্যবহারকারী এইমাত্র ইমেইল+পাসওয়ার্ডে
   লগইন করেছে। সফল হলে Drive টোকেনও মেমরিতে আসে — পরেরবার Google
   দিয়েই সাইন-ইন করা যাবে, একই uid, একই ডাটা। */
async function tryLinkPendingGoogle() {
  if (!pendingGoogleCredential || !FirebaseSync || !FirebaseSync.linkGoogleWithPendingCredential) return false;
  const cred = pendingGoogleCredential;
  pendingGoogleCredential = null; pendingGoogleEmail = '';
  try {
    const u = await FirebaseSync.linkGoogleWithPendingCredential(cred);
    if (u) authUser = u;
    markGoogleLogin(true);
    markDriveTokenFlag();
    scheduleFirstBridgeCycle(); /* v2.4.1 (F6): Google লিংক হলো — প্রথম bridge চক্র ~৬০ সেকেন্ডে */
    toast(t('auth.linked'));
    return true;
  } catch (e) {
    const key = FirebaseSync.authErrorKey(e.code || '');
    toast(t('auth.linkFailed') + ' ' + t(key), true);
    return false;
  }
}

/* ---------- Google সাইন-ইন এরর দেখানো (v2.3.4, v2.4.0) ----------
   v2.3.3-এ নেটিভ এরর শুধু authErrorKey → জেনেরিক "Something went wrong"
   হয়ে যেত — আসল status code (যেমন 10) ব্যবহারকারী কখনো দেখত না।
   এখন: FirebaseSync.describeNativeGoogleError(e) নেটিভ এরর হলে
   { key, nativeCode, hintKey } দেয় — দেখানো হয় "বার্তা [কোড] + ইঙ্গিত",
   যাতে ব্যবহারকারী আসল কোডটা পড়ে জানাতে পারে। Firebase এরর
   (auth/... কোড) আগের মতোই authErrorKey পথে যায় — তবে v2.4.0 থেকে
   ম্যাপ করা হয়নি এমন কোড আর জেনেরিক বার্তার আড়ালে হারায় না (PC
   পপ-আপের auth/internal-error এভাবেই হারিয়ে গিয়েছিল): তখন
   "জেনেরিক বার্তা [আসল কোড]" + SDK-র বার্তা দেখানো হয়। */
function authErrorDisplay(e) {
  const info = (FirebaseSync && FirebaseSync.describeNativeGoogleError) ? FirebaseSync.describeNativeGoogleError(e) : null;
  if (info) {
    let msg = t(info.key);
    if (info.nativeCode) msg += ' [' + info.nativeCode + ']';
    if (info.hintKey) msg += ' ' + t(info.hintKey);
    return msg;
  }
  const code = (e && e.code) || '';
  const key = FirebaseSync.authErrorKey(code);
  if (key !== 'auth.errUnknown') return t(key);
  let msg = t('auth.errUnknown');
  if (code) msg += ' [' + code + ']';
  const raw = (e && e.message) || '';
  const generic = code ? 'Firebase: Error (' + code + ').' : '';
  if (raw && raw !== generic) msg += ' — ' + raw;
  return msg;
}
// একই কম্পোজিশন + স্ট্যাটাস লাইন + টোস্ট + অডিট লগ — authGoogle ও
// authLinkGoogle-এর catch দুটোতেই এটাই ডাকা হয়।
let lastAuthErrorForTest = null; // শুধু টেস্ট — শেষ auth এররের আসল কোড/বার্তা
let testRegisterImpl = null; // শুধু টেস্ট — authRegister-এ FirebaseSync.register-এর বদলে ডাকা হয়
function showAuthError(e, line, prefix) {
  const msg = (prefix ? prefix + ' ' : '') + authErrorDisplay(e);
  if (line) line.textContent = msg;
  toast(msg, true);
  lastAuthErrorForTest = { code: (e && e.code) || '', nativeCode: (e && e.nativeCode) || '', message: (e && e.message) || '' };
  // অডিটে আসল কোড/বার্তা (টোকেন কখনো নয় — nativeMessage-এ টোকেন থাকে না)।
  const detail = (e && (e.nativeCode || e.code || '')) + (e && e.nativeMessage ? ' — ' + e.nativeMessage : (e && e.message ? ' — ' + e.message : ''));
  audit('auth.googleFailed', detail);
  return msg;
}

/* v2.5.2 — WhatsApp (wa.me) খোলা, প্ল্যাটফর্ম অনুযায়ী (item 11):
   PC (Electron) → main-এর shell.openExternal; ফোন (Capacitor) →
   location.assign — Capacitor-এর WebView window.open('_blank') চুপচাপ
   ফেলে দেয় (onCreateWindow নেই), তাই আগের window.open পথে ফোনে
   WhatsApp খুলতই না; location.assign-এ Capacitor-এর
   shouldOverrideUrlLoading ACTION_VIEW ইনটেন্ট চালায় (v2.5.1-এর
   আপডেটার ডাউনলোডের একই পথ)। সাধারণ ওয়েবে আগের মতোই নতুন ট্যাব। */
function openWaUrl(url) {
  if (isElectron()) window.api.openWhatsApp(url);
  else if (window.Capacitor) window.location.assign(url);
  else window.open(url, '_blank');
}
/* v2.8.3 — WhatsApp preview before send: number (selectable when
   the customer has more than one valid number, e.g. Sahin's second
   Page number in the note), campaign, message type (decided from
   the selected campaign) and the full text. Nothing opens until
   the user confirms — a wrong message is caught here, not in
   WhatsApp. */
function openWaPreview({ c, tx, type, msg, allowTypeChange }) {
  const numbers = C.waNumbersFor ? C.waNumbersFor(c) : [];
  if (!numbers.length) return toast(c.phone ? t('wa.invalidNumber') : t('cust.noPhone'), true);
  const types = ['update', 'due', 'lowbalance', 'paused', 'pending', 'started', 'completed', 'carryforward'];
  modal({ title: t('wa.previewTitle') + ' — ' + c.name, wide: true,
    saveLabel: t('wa.send'),
    extraFooter: `<button class="btn" data-act="copyWaMsg">${esc(t('wa.copy'))}</button>`,
    body: `<div class="list">
      <div class="it"><span>${esc(t('p2.campaign'))}</span><b>${esc(tx ? campLabelCode(tx) : '—')}</b></div>
      <div class="it"><span>${esc(t('wa.type'))}</span><b id="waTypeLabel">${esc(t('wa.type.' + type))}</b></div>
    </div>
    <div class="form mt">${allowTypeChange && tx ? `<label class="full">${esc(t('wa.type'))}<select name="waType">${types.map(x => `<option value="${x}" ${x === type ? 'selected' : ''}>${esc(t('wa.type.' + x))}</option>`).join('')}</select></label>` : ''}
    <label class="full">${esc(t('wa.number'))}${numbers.map((n, i) => `<span class="row mt-sm"><input type="radio" name="waPhone" value="${esc(n.raw)}" ${i === 0 ? 'checked' : ''}><span>${esc(n.raw)} <small class="muted">(+${esc(n.number)}) · ${esc(n.source==='note' ? (n.label || t('wa.noteNumber')) : t('wa.primaryNumber'))}</small></span></span>`).join('')}</label>
    <label class="full"><span class="muted">${esc(t('wa.editHint'))}</span><textarea name="waMsg" rows="8" style="white-space:pre-wrap">${esc(msg)}</textarea></label></div>`,
    onOpen: ov => {
      const sel = ov.querySelector('[name=waType]');
      if (sel) sel.onchange = () => { const ta = ov.querySelector('[name=waMsg]'); if (ta) ta.value = C.messageFor(db, c, sel.value, tx || undefined); const lb = ov.querySelector('#waTypeLabel'); if (lb) lb.textContent = t('wa.type.' + sel.value); };
    },
    onSave: d => {
      const phone = d.waPhone || numbers[0].raw;
      if (!C.waNumberValid(phone)) { toast(t('wa.invalidNumber'), true); return false; }
      const text = String(d.waMsg || '').trim();
      if (!text) { toast(t('wa.previewTitle'), true); return false; }
      openWaUrl('https://wa.me/' + C.waNumber(phone) + '?text=' + encodeURIComponent(text));
      audit('whatsapp.sent', c.name + ' · ' + type + (tx ? ' · ' + campCode(tx) : '') + ' · ' + phone); /* v2.8.6 (R) sent-history */
      return true;
    } });
}
function openWa(customerId, kind, txId) {
  const c = custById(customerId); if (!c) return;
  let tx = txId ? db.tx.find(x => x.id === txId) : null;
  if (!tx && kind === 'started') {
    tx = db.tx.filter(x => x.customerId === c.id).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || b.updatedAt || '').localeCompare(String(a.createdAt || a.updatedAt || '')))[0] || null;
  }
  const type = C.waTypeFor ? C.waTypeFor(db, c, kind || '', tx || undefined) : (kind || 'update');
  if (kind && ['due','paused','started','completed','carryforward'].includes(kind) && type !== kind && !(kind==='paused' && type==='pending')) return toast(t('wa.blockedType'), true); /* v2.8.6 (R) */
  openWaPreview({ c, tx, type, msg: C.messageFor(db, c, kind || '', tx || undefined), allowTypeChange: true });
}
/* Customers WhatsApp = welcome only: no campaign picker, no figures.
   One valid number opens the chat directly; several numbers ask
   which number first (Sahin's second number in the note). */
function openWaWelcome(customerId) {
  const c = custById(customerId); if (!c) return;
  const numbers = C.waNumbersFor ? C.waNumbersFor(c) : [];
  if (!numbers.length) return toast(c.phone ? t('wa.invalidNumber') : t('cust.noPhone'), true);
  const msg = C.messageFor(db, c, 'welcome');
  if (numbers.length === 1) { openWaUrl('https://wa.me/' + numbers[0].number + '?text=' + encodeURIComponent(msg)); return; }
  openWaPreview({ c, tx: null, type: 'welcome', msg, allowTypeChange: false });
}
/* v2.8.6: ONE template collector for both Save paths — all 9
   templates (welcome + pending included), never wiped. */
function collectTemplates() {
  const v = (id, fb) => { const el = $(id); return el ? el.value : fb; };
  return { welcome: v('#tWel', C.DEFAULT_TEMPLATES.welcome), update: v('#tUp', C.DEFAULT_TEMPLATES.update), due: v('#tDue', C.DEFAULT_TEMPLATES.due), paused: v('#tPa', C.DEFAULT_TEMPLATES.paused), pending: v('#tPe', C.DEFAULT_TEMPLATES.pending), lowbalance: v('#tLow', C.DEFAULT_TEMPLATES.lowbalance), started: v('#tSt', C.DEFAULT_TEMPLATES.started), completed: v('#tCo', C.DEFAULT_TEMPLATES.completed), carryforward: v('#tCf', C.DEFAULT_TEMPLATES.carryforward) };
}
const actions = {
  /* v2.8.1 sortable headers: same column toggles asc/desc. */
  sortCol: d => {
    const cur = ui.sort[d.scope] || {};
    ui.sort[d.scope] = cur.key === d.key
      ? { key: d.key, dir: cur.dir === 'desc' ? 'asc' : 'desc' }
      : { key: d.key, dir: 'asc' };
    render();
  },
  goTx: () => { view = 'tx'; render(); },
  /* v2.5.2 — FAB: বর্তমান ভিউ অনুযায়ী প্রধান তৈরি-অ্যাকশন
     (dashboard/tx → নতুন লেনদেনের ফর্ম; customers → নতুন কাস্টমার;
     fund → ডলার লোডের ফর্ম)। রিপোর্ট/সেটিংসে FAB লুকানো থাকে। */
  fab: () => { const act = FAB_ACTIONS[view]; if (act && actions[act]) actions[act](); },
  toggleMargin: () => {
    /* v2.8.3: on Campaigns the eye shows/hides the Margin COLUMN
       (persisted in ui.showMarginColumn); on Dashboard/Reports it
       keeps masking/unmasking the profit figures as before. */
    if (view === 'tx') { ui.showMarginColumn = !ui.showMarginColumn; marginVisible = ui.showMarginColumn; }
    else marginVisible = !marginVisible;
    render();
  },
  toggleProfit: () => { profitVisible = !profitVisible; render(); },
  toggleProfitDetails: () => { profitExpanded = !profitExpanded; render(); },
  saveDashRate: () => {
    const el = $('#dashRate'); if (!el) return;
    const b = +el.value;
    if (!(b > 0)) return toast(t('set.invalidRate'), true);
    const old = db.settings.baseRate;
    db.settings.baseRate = b;
    commit(t('dash.rateSaved'));
    audit('settings.change', 'baseRate ' + old + ' → ' + b + ' (dashboard)');
  },
  viewTx: d => viewTxDetail(d.id),
  /* v2.6.0 (alarm) — ডায়ালগ, চিপ, ব্যানার অ্যাকশন। */
  alarm: d => openAlarmDialog(d.id),
  alarmChip: (d, el) => {
    const inp = document.querySelector('#overlay [name="alarmNote"]');
    if (inp) { inp.value = d.note || ''; inp.dispatchEvent(new Event('input', { bubbles: true })); }
    const ov = document.querySelector('#overlay');
    if (ov) ov.querySelectorAll('.note-chip').forEach(c => c.classList.toggle('on', c === el));
  },
  alarmDismiss: async d => { const tx = db.tx.find(x => x.id === d.id); if (tx) await dismissAlarm(tx); checkDueAlarms(); },
  alarmSnooze: async d => { const tx = db.tx.find(x => x.id === d.id); if (tx) await snoozeAlarm(tx, +d.hours || 1); },
  alarmGo: async d => { const tx = db.tx.find(x => x.id === d.id); if (!tx) return; await acknowledgeAlarm(tx); if (!gateShown) viewTxDetail(tx.id); checkDueAlarms(); },
  alarmOpenSettings: async () => { if (Alarm) await Alarm.openExactAlarmSettings(); },
  viewFund: d => viewFundDetail(d.id),
  custHistory: d => custHistory(d.id),
  receiptPdf: async d => { await ensureDefaultLogoDataUrl(); await ensureDefaultSealDataUrl(); downloadPdfDoc(receiptDocHtml(d.id)); },
  /* v2.5.8, item 42 — জেনারেটের আগের টেক্সট এডিটর: বদল শুধু এই
     রসিদ/ইনভয়েসের draft-এ, Settings বদলায় না; Reset-এ draft মুছে
     Settings-এর লেখায় ফেরত যায়। */
  editReceiptText: d => editReceiptText(d.id),
  applyReceiptText: d => { receiptDrafts[d.id] = { invoiceTitle: ($('#edTitle') || {}).value || '', invoiceSubtitle: ($('#edSubtitle') || {}).value || '', invoiceText: ($('#edText') || {}).value || '', invoiceExtraText: ($('#edExtra') || {}).value || '' }; showReceipt(d.id); },
  resetReceiptText: d => { delete receiptDrafts[d.id]; showReceipt(d.id); },
  editInvoiceText: d => editInvoiceText(d.id),
  applyInvoiceText: d => { invoiceDrafts[d.id] = { invoiceTitle: ($('#edTitle') || {}).value || '', invoiceSubtitle: ($('#edSubtitle') || {}).value || '', invoiceText: ($('#edText') || {}).value || '', invoiceExtraText: ($('#edExtra') || {}).value || '' }; showInvoice(d.id); },
  resetInvoiceText: d => { delete invoiceDrafts[d.id]; showInvoice(d.id); },
  invoiceShareWa: d => {
    const c = custById(d.id); if (!c) return;
    const inv = Receipt.buildInvoice(db, c, C, invoiceDrafts[d.id]); if (!inv) return;
    const numbers = C.waNumbersFor ? C.waNumbersFor(c) : [];
    if (!numbers.length) return toast(t('wa.invalidNumber'), true);
    const text = inv.invoiceNo + '\n' + c.name + '\n' + t('cust.paid') + ': ' + bdt(inv.totals.paid) + '\n' + t('cust.remaining') + ': ' + usd(inv.customerRemaining) + '\n' + t('p2.overallDue') + ': ' + usd(inv.overallDue);
    modal({ title: t('wa.previewTitle') + ' — ' + c.name, saveLabel: t('wa.send'),
      body: `<div class="form"><label class="full">${esc(t('wa.number'))}${numbers.map((n,i)=>`<span class="row mt-sm"><input type="radio" name="waPhone" value="${esc(n.raw)}" ${i===0?'checked':''}><span>${esc(n.raw)} <small class="muted">(+${esc(n.number)}) · ${esc(n.source==='note' ? (n.label || t('wa.noteNumber')) : t('wa.primaryNumber'))}</small></span></span>`).join('')}</label><label class="full"><textarea name="waMsg" rows="6">${esc(text)}</textarea></label></div>`,
      onSave: dd => { const phone = dd.waPhone || numbers[0].raw; if (!C.waNumberValid(phone)) { toast(t('wa.invalidNumber'), true); return false; } openWaUrl('https://wa.me/' + C.waNumber(phone) + '?text=' + encodeURIComponent(String(dd.waMsg || '').trim())); audit('whatsapp.sent', c.name + ' · invoice ' + inv.invoiceNo + ' · ' + phone); return true; } });
  },
  invoicePdf: async d => { await ensureDefaultLogoDataUrl(); await ensureDefaultSealDataUrl(); downloadPdfDoc(invoiceDocHtml(d.id)); },
  newCust: () => custForm(null),
  editCust: d => custForm(custById(d.id)),
  profile: d => profile(d.id),
  delCust: d => ownerDeleteCustomer(d.id),
  wa: d => {
    const c = custById(d.id); if (!c) return;
    if (!d.tx) { /* v2.8.6 (R): Started also picks the campaign — never silently latest */
      const campaigns=db.tx.filter(tx=>tx.customerId===d.id);
      if (campaigns.length>1) return campaignPicker(d.id,'wa',d.kind||'');
      if (campaigns.length===1) return openWa(d.id,d.kind||'',campaigns[0].id);
    }
    openWa(d.id,d.kind||'',d.tx||'');
  },
  waWelcome: d => openWaWelcome(d.id),
  copyWaMsg: async () => { const ta = document.querySelector('#overlay [name=waMsg]'); if (!ta) return; try { await navigator.clipboard.writeText(ta.value); toast(t('wa.copied')); } catch (e) { ta.select(); toast(t('wa.copy'), true); } },
  pickSpend: d => campaignPicker(d.id,'spend','',d.mode||'add'),
  topUp: d => topUpForm(d.id),
  lifecycle: d => lifecycleAction(d.id,d.life),
  unmatchedReview: () => unmatchedReview(),
  /* v2.8.1 Meta-ID cutover: enabled in Settings only when every
     campaign is bound + sync healthy; re-checked here before the
     confirm, so a stale enabled button can never flip the mode. */
  spendCutover: async () => {
    const pending = ((db.syncMeta || {}).outbox || []).length;
    const cut = Model && Model.cutoverEligibility ? Model.cutoverEligibility(db, { hasAdapter: !!syncAdapter, online: Sync.isOnline(), pending, error: lastSyncError }) : null;
    const bound = cut ? cut.runningBound : 0, total = cut ? cut.runningTotal : 0;
    if (!cut || !cut.ready) {
      toast(t('p2.cutoverBlocked'), true); return;
    }
    if (!(await confirmBox(esc(t('p2.cutoverConfirm')), t('p2.cutoverBtn'), { checkboxLabel: t('p2.confirmCutover') }))) return;
    db.settings.spendMatchMode = 'meta-id-only';
    let changed = [];
    if (Model) {
      const au = Model.appendAudit(db, { action: 'spend-match.cutover', entityType: 'settings', entityId: 'spendMatchMode', newValue: { spendMatchMode: 'meta-id-only', bound, total }, actor: actor(), idempotencyKey: 'spend-match-cutover:' + Date.now() });
      changed = au.changed || [];
    }
    await commit(t('p2.cutoverDone'), changed);
    audit('settings.change', 'spendMatchMode -> meta-id-only (' + bound + '/' + total + ' bound)');
  },
  migrationPreview: () => migrationDialog('all', false),
  migrationApplyFaisal: () => migrationDialog('faisal', true),
  migrationApplyShahin: () => migrationDialog('shahin', true),
  unmatchedAssign: d => unmatchedResolve(d.id,'assign'),
  unmatchedDuplicate: d => unmatchedResolve(d.id,'duplicate'),
  unmatchedInvalid: d => unmatchedResolve(d.id,'invalid'),
  /* v2.3.0 Phase 2 (H1 + Q4) — রিপোর্ট তৈরি/কপি/শেয়ার: শুধু পড়ে,
     কোনো মিউটেশন নয় (অডিট লাগে না)। WhatsApp শেয়ার ফোনের শেয়ার
     শিট দিয়ে যায়; না থাকলে ক্লিপবোর্ডে কপি হয়। */
  genDailyReport: () => {
    /* v2.5.7 (item 12) — "Generate" চাপলে এখন আসলেই একটা রিপোর্ট
       তৈরি হয়: তারিখসহ স্ন্যাপশট কার্ড (মোট + প্রতি কাস্টমার) +
       Copy/Share — শুধু টাইমস্ট্যাম্প আর টোস্ট নয়। */
    dailyReportAt = new Date().toISOString();
    dailyReportAuto = false;
    generatedReport = { at: dailyReportAt, text: Report.reportShareText(db, Report.balanceRows(db, C), new Date().toLocaleDateString()) };
    if (view !== 'reports') go('reports'); else render();
    toast(t('rep.reportReady'));
  },
  copyGeneratedReport: async () => {
    if (!generatedReport) return;
    try { await navigator.clipboard.writeText(generatedReport.text); toast(t('rep.copiedAll')); }
    catch (e) { toast(t('rep.copyFailed'), true); }
  },
  shareGeneratedReport: async () => {
    if (!generatedReport) return;
    try {
      if (navigator.share) await navigator.share({ text: generatedReport.text });
      else { await navigator.clipboard.writeText(generatedReport.text); toast(t('rep.copiedAll')); }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      try { await navigator.clipboard.writeText(generatedReport.text); toast(t('rep.copiedAll')); }
      catch (e2) { toast(t('rep.copyFailed'), true); }
    }
  },
  copyDailyReport: async () => {
    const text = Report.reportShareText(db, Report.balanceRows(db, C), new Date().toLocaleDateString());
    try { await navigator.clipboard.writeText(text); toast(t('rep.copiedAll')); }
    catch (e) { toast(t('rep.copyFailed'), true); }
  },
  copyMorning: async () => {
    const text = Report.morningShareText(db, Report.morningItems(db, C, C.todayISO()), new Date().toLocaleDateString());
    try { await navigator.clipboard.writeText(text); toast(t('dash.morningCopied')); }
    catch (e) { toast(t('rep.copyFailed'), true); }
  },
  shareMorning: async () => {
    const text = Report.morningShareText(db, Report.morningItems(db, C, C.todayISO()), new Date().toLocaleDateString());
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast(t('dash.morningCopied')); }
    } catch (e) {
      if (e && e.name === 'AbortError') return; /* ব্যবহারকারী শেয়ার বাতিল করেছে */
      try { await navigator.clipboard.writeText(text); toast(t('dash.morningCopied')); }
      catch (e2) { toast(t('rep.copyFailed'), true); }
    }
  },
  newTx: () => txForm(null), newTxForCust: d => txForm(null, d.id), editTx: d => txForm(db.tx.find(tx => tx.id === d.id)), addUse: d => addUse(d.id), setTotalSpend: d => setTotalSpend(d.id), viewNote: d => viewNote(d.id),
  toggleFilters: () => { ui.tx.filtersOpen = !ui.tx.filtersOpen; const f = $('#txFilters'); if (f) f.classList.toggle('collapsed', !ui.tx.filtersOpen); },
  toggleCustFilters: () => { ui.cust.filtersOpen = !ui.cust.filtersOpen; const f = $('#custFilters'); if (f) f.classList.toggle('collapsed', !ui.cust.filtersOpen); },
  /* v2.5.2 — সার্চ আইকন (ফোন): 🔍 চাপলে পুরো-চওড়া ফিল্ড খোলে,
     ✕ চাপলে খোঁজ মুছে ফিল্ড বন্ধ হয়। খোলার সময় সরাসরি DOM-এ ক্লাস
     বদলে ফোকাস করা হয় (render() ছাড়া — কীবোর্ড নির্ভরযোগ্যভাবে
     খোলে); বন্ধ/মোছায় render() — তালিকা আবার ছাঁকা লাগে। PC-তে
     টগল লুকানো, ইনপুট সবসময় দেখায় (CSS) — আচরণ একই থাকে। */
  toggleCustSearch: () => {
    const isOpen = ui.cust.searchOpen || !!ui.cust.q;
    if (isOpen) { ui.cust.q = ''; ui.cust.searchOpen = false; render(); return; }
    ui.cust.searchOpen = true;
    const input = document.getElementById('fq');
    if (input) { input.classList.remove('search-collapsed'); input.focus(); }
    const btn = document.querySelector('[data-act="toggleCustSearch"]');
    if (btn) { btn.textContent = '✕'; btn.setAttribute('aria-label', t('common.close')); }
  },
  toggleTxSearch: () => {
    const isOpen = ui.tx.searchOpen || !!ui.tx.q;
    if (isOpen) { ui.tx.q = ''; ui.tx.searchOpen = false; render(); return; }
    ui.tx.searchOpen = true;
    const input = document.getElementById('tq');
    if (input) { input.classList.remove('search-collapsed'); input.focus(); }
    const btn = document.querySelector('[data-act="toggleTxSearch"]');
    if (btn) { btn.textContent = '✕'; btn.setAttribute('aria-label', t('common.close')); }
  },
  clearCustSearch: () => { ui.cust.q = ''; ui.cust.status = ''; render(); },
  clearTxSearch: () => { ui.tx.q = ''; ui.tx.status = ''; ui.tx.cust = ''; ui.tx.from = ''; ui.tx.to = ''; render(); },
  moreMenu: (d, el) => {
    const m = el.closest('.more-wrap').querySelector('.more-menu');
    const was = m.classList.contains('open');
    document.querySelectorAll('.more-menu.open').forEach(x => x.classList.remove('open'));
    if (!was) m.classList.add('open');
  },
  copyDeviceId: async () => {
    const id = (db.syncMeta || {}).deviceId || '';
    try { await navigator.clipboard.writeText(id); toast(t('set.copied')); }
    catch (e) { toast(id); }
  },
  toggleSyncExact: (d, el) => {
    if (el.dataset.showing === 'exact') { el.textContent = el.dataset.rel || ''; el.dataset.showing = 'rel'; }
    else { el.dataset.rel = el.textContent; el.textContent = el.dataset.exact || ''; el.dataset.showing = 'exact'; }
  },
  attachProof: (d) => { const inp = document.getElementById('proofInput'); if (inp) inp.click(); },
  attachCustPhoto: (d) => { const inp = document.getElementById('custPhotoInput'); if (inp) inp.click(); },
  removeCustPhoto: async (d) => {
    await custPhotoRemove(d.id);
    const prev = document.getElementById('custPhotoPrev'); if (prev) prev.innerHTML = '';
    const lbl = document.getElementById('custPhotoLbl'); if (lbl) lbl.textContent = '';
    toast(t('proof.deleted'));
  },
  viewProofs: d => viewProofs(d.id),
  viewCustProofs: d => viewCustProofs(d.id),
  delProof: async d => {
    if (await proofDelete(d.tx, d.id)) {
      toast(t('proof.deleted'));
      const ov = $('#overlay'); if (ov && !ov.classList.contains('hidden')) renderProofViewer(ov, d.tx);
      refreshProofBadges();
    } else toast(t('proof.invalid'), true);
  },
  delTxForm: d => ownerDeleteTx(d.id),
  delCustForm: d => ownerDeleteCustomer(d.id),
  delFundForm: async d => { const f = db.fund.find(x => x.id === d.id); if (await confirmBox(esc(t('fund.delConfirm')))) { db.fund = db.fund.filter(f => f.id !== d.id); Sync.markDeleted(db, 'fund', d.id); closeModal(); commit(t('fund.deleted')); if (f) audit('fund.delete', (f.source || '—') + ': $' + f.usd + ' @ ' + f.rate); } },
  delTx: d => ownerDeleteTx(d.id),
  /* v2.5.5 — NO settleTx / unsettleTx actions any more: there is no
     Settled state to settle into or reopen from. Marking a transaction
     'Completed' (status dropdown / txForm) makes its leftover
     Additional Profit automatically (live, derived); changing the
     status back restores the ordinary accounting. */
  newFund: () => fundTxnForm(null), editFund: d => fundTxnForm(db.fund.find(f => f.id === d.id), { kind: 'debit', lock: true }),
  newCredit: () => fundTxnForm(null, { kind: 'credit' }),
  editCredit: d => fundTxnForm((db.fundCredit || []).find(f => f.id === d.id), { kind: 'credit', lock: true }),
  viewCredit: d => viewCreditDetail(d.id),
  fundSubTab: d => { fundSubTab = d.tab === 'credit' ? 'credit' : 'loads'; render(); },
  delCreditForm: async d => { const f = (db.fundCredit || []).find(x => x.id === d.id); if (await confirmBox(esc(t('fund.creditDelConfirm')))) { db.fundCredit = (db.fundCredit || []).filter(f => f.id !== d.id); Sync.markDeleted(db, 'fundCredit', d.id); closeModal(); commit(t('fund.creditDeleted')); if (f) audit('fund.credit.delete', (f.purpose || '—') + ': −$' + f.amountUsd); } },
  delCredit: async d => { const f = (db.fundCredit || []).find(x => x.id === d.id); if (await confirmBox(esc(t('fund.creditDelConfirm')))) { closeModal(); db.fundCredit = (db.fundCredit || []).filter(f => f.id !== d.id); Sync.markDeleted(db, 'fundCredit', d.id); commit(t('fund.creditDeleted')); if (f) audit('fund.credit.delete', (f.purpose || '—') + ': −$' + f.amountUsd); } },
  delFund: async d => { const f = db.fund.find(x => x.id === d.id); if (await confirmBox(esc(t('fund.delConfirm')))) { closeModal(); db.fund = db.fund.filter(f => f.id !== d.id); Sync.markDeleted(db, 'fund', d.id); commit(t('fund.deleted')); if (f) audit('fund.delete', (f.source || '—') + ': $' + f.usd + ' @ ' + f.rate); } },
  /* v2.5.0: newPurchase / importFundLoads / delPurchase অ্যাকশন
     তুলে দেওয়া হয়েছে — "ডলার কেনা" সেকশন আর নেই (উপরে দেখুন)।
     dollarPurchases ডাটা + ফান্ড ফর্মের লগ-লিংক আগের মতোই আছে। */
  saveSettings: () => {
    const s = db.settings;
    /* v2.5.2 — রেট এডিটর ড্যাশবোর্ড থেকে এখানে এসেছে: ড্যাশবোর্ডের
       saveRate-এর মতোই যাচাই (base > 0, margin 0–99) — ভুল হলে
       কিছুই সংরক্ষণ হয় না। */
    const b = +$('#sBaseRate').value, mRaw = $('#sMarginPct').value, m = +mRaw;
    if (!(b > 0) || String(mRaw).trim() === '' || m < 0 || m >= 100) return toast(t('set.invalidLow'), true);
    const lowRaw = $('#sLow').value, lowBRaw = $('#sLowB').value;
    if (String(lowRaw).trim() === '' || String(lowBRaw).trim() === '' || +lowRaw < 0 || +lowBRaw < 0) return toast(t('set.invalidLow'), true);
    const old = { baseRate: s.baseRate, marginPct: s.marginPct, lowFundUsd: s.lowFundUsd, lowBalanceUsd: s.lowBalanceUsd, ownerName: s.ownerName, theme: s.theme, reportTime: Report.reportTime(db), syncIntervalHours: Report.syncIntervalHours(db), templates: JSON.stringify(s.templates || {}) };
    Object.assign(s, { baseRate: b, marginPct: m, lowFundUsd: +$('#sLow').value || 0, lowBalanceUsd: +$('#sLowB').value || 0, ownerName: $('#sOwner').value.trim(), theme: $('#sTheme').value, reportTime: Report.parseReportTime($('#sReportTime').value), syncIntervalHours: Report.parseSyncIntervalHours($('#sSyncInterval').value) });
    s.templates = collectTemplates();
    settingsDirty = false;
    commit(t('set.savedSettings'));
    scheduleDailyReport(); /* v2.3.0 Phase 2 (H1): রিপোর্টের সময় বদলালে টাইমার আবার বসে */
    scheduleIntervalCheck(); /* v2.3.1 (H1): ইন্টারভাল বদলালে চেকের টাইমার আবার বসে */
    const ch = [];
    if (old.baseRate !== s.baseRate) ch.push('baseRate ' + old.baseRate + ' → ' + s.baseRate);
    if (old.marginPct !== s.marginPct) ch.push('margin ' + old.marginPct + '% → ' + s.marginPct + '%');
    if (old.lowFundUsd !== s.lowFundUsd) ch.push('lowFund $' + old.lowFundUsd + ' → $' + s.lowFundUsd);
    if (old.lowBalanceUsd !== s.lowBalanceUsd) ch.push('lowBalance $' + old.lowBalanceUsd + ' → $' + s.lowBalanceUsd);
    if (old.reportTime !== s.reportTime) ch.push('reportTime ' + old.reportTime + ' → ' + s.reportTime);
    if (old.syncIntervalHours !== s.syncIntervalHours) ch.push('syncInterval ' + old.syncIntervalHours + 'h → ' + s.syncIntervalHours + 'h');
    if (old.ownerName !== s.ownerName) ch.push('owner ' + (old.ownerName || '—') + ' → ' + (s.ownerName || '—'));
    if (old.theme !== s.theme) ch.push('theme ' + old.theme + ' → ' + s.theme);
    if (old.templates !== JSON.stringify(s.templates)) ch.push('WhatsApp templates');
    if (ch.length) audit('settings.change', ch.join('; '));
  },
  saveTemplates: () => {
    const s = db.settings;
    s.templates = collectTemplates();
    settingsDirty = false;
    commit(t('set.savedSettings')); audit('settings.change', 'WhatsApp templates');
  },
  saveDeviceName: () => { const old = db.settings.deviceName || ''; db.settings.deviceName = $('#sDevice').value.trim(); commit(t('set.savedSettings')); if (old !== db.settings.deviceName) audit('settings.change', 'device: ' + (old || '—') + ' → ' + (db.settings.deviceName || '—')); maybeRegisterDevice(true); },
  /* v2.5.0 — ইনভয়েস সেটিংস: ডিফল্ট লেখা + লোগো (আপলোড / অ্যাপের
     লোগো / লোগো ছাড়া)। লোগো ২০০ KB-এর বেশি হলে আপলোডই হয় না
     (FileReader-এ যাচাই) — সিঙ্কে বড় data URL যাওয়া ঠেকাতে। */
  invLogoUpload: () => { const inp = document.getElementById('invLogoInput'); if (inp) inp.click(); },
  invLogoDefault: () => { pendingInvoiceLogo = ''; refreshInvoiceLogoPreview(); },
  invLogoRemove: () => { pendingInvoiceLogo = 'none'; refreshInvoiceLogoPreview(); },
  /* v2.5.8, item 42 — স্বাক্ষর + সিল আপলোড/সরানো (Settings)। */
  invSigUpload: () => { const inp = document.getElementById('invSigInput'); if (inp) inp.click(); },
  invSigRemove: () => { pendingInvoiceSignature = ''; refreshInvoiceSigPreview(); },
  invSealUpload: () => { const inp = document.getElementById('invSealInput'); if (inp) inp.click(); },
  invSealDefault: () => { pendingInvoiceSeal = ''; refreshInvoiceSealPreview(); },
  invSealRemove: () => { pendingInvoiceSeal = 'none'; refreshInvoiceSealPreview(); },
  saveInvoiceSettings: async () => {
    const s = db.settings;
    const oldText = s.invoiceText || '', oldLogo = s.invoiceLogo || '';
    const oldTitle = s.invoiceTitle || '', oldSubtitle = s.invoiceSubtitle || '', oldExtra = s.invoiceExtraText || '', oldSig = s.invoiceSignature || '', oldSeal = s.invoiceSeal || '';
    const ta = $('#sInvText');
    if (ta) s.invoiceText = ta.value;
    const ti = $('#sInvTitle'); if (ti) s.invoiceTitle = ti.value.trim();
    const tsub = $('#sInvSubtitle'); if (tsub) s.invoiceSubtitle = tsub.value.trim();
    const te = $('#sInvExtraText'); if (te) s.invoiceExtraText = te.value;
    if (pendingInvoiceLogo !== undefined) s.invoiceLogo = pendingInvoiceLogo;
    if (pendingInvoiceSignature !== undefined) s.invoiceSignature = pendingInvoiceSignature;
    if (pendingInvoiceSeal !== undefined) s.invoiceSeal = pendingInvoiceSeal;
    pendingInvoiceLogo = undefined; pendingInvoiceSignature = undefined; pendingInvoiceSeal = undefined;
    await commit(t('set.invSaved'));
    refreshInvoiceLogoPreview(); refreshInvoiceSigPreview(); refreshInvoiceSealPreview();
    const ch = [];
    if (oldText !== s.invoiceText) ch.push('invoice text');
    if (oldLogo !== s.invoiceLogo) ch.push('invoice logo');
    if (oldTitle !== s.invoiceTitle) ch.push('invoice title');
    if (oldSubtitle !== s.invoiceSubtitle) ch.push('invoice subtitle');
    if (oldExtra !== s.invoiceExtraText) ch.push('invoice extra text');
    if (oldSig !== s.invoiceSignature) ch.push('invoice signature');
    if (oldSeal !== s.invoiceSeal) ch.push('invoice seal');
    if (ch.length) audit('settings.change', 'invoice: ' + ch.join(', '));
  },
  refreshDevices: () => refreshDeviceList(),
  /* v2.4.4 — MCP অ্যাকশন (mcpToggle/mcpCopyConn/mcpRefreshAudit) তুলে
     দেওয়া হয়েছে: MCP আর নেই, চালু করার কোনো পথও নেই। */
  auditRefresh: () => refreshAuditSection(),
  removeDevice: async d => {
    if (!syncAdapter || !syncAdapter.removeDevice) return toast(t('devices.loadFailed'), true);
    if (!d.id || d.id === ownDeviceId()) return; // নিজের ডিভাইসে Remove বাটনই নেই
    if (!(await confirmBox(esc(t('devices.removeConfirm')), t('devices.remove')))) return;
    try {
      await syncAdapter.removeDevice(d.id);
      toast(t('devices.removed'));
      await refreshDeviceList();
    } catch (e) { toast(t('devices.removeFailed'), true); }
  },
  gatePassEye: (d, el) => { const inp = $('#gatePass'); if (!inp) return; const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; el.setAttribute('aria-label', t(show ? 'auth.hidePassword' : 'auth.showPassword')); },
  gateLang: async d => { applyLanguage(d.lang); await Store.save(db).catch(() => {}); renderGate(); renderLangSwitch(); },
  setLang: async d => { if (settingsDirty && !(await confirmBox(esc(t('set.unsaved')) + ' — ' + esc(t('common.unsavedWarn'))))) return; settingsDirty = false; applyLanguage(d.lang); await Store.save(db); render(); },
  syncNow: () => trySync(true),
  repairSync: async () => { if (await confirmBox(esc(t('sync.repairConfirm')), t('sync.repair'))) await repairSync(); },
  authRegister: async () => {
    const p2wrap = $('#gatePass2Wrap');
    if (p2wrap && p2wrap.classList.contains('hidden')) { p2wrap.classList.remove('hidden'); const p2 = $('#gatePass2'); if (p2) p2.focus(); return; } /* v2.8.6 (W) confirm field only for Register */
    if (!FirebaseSync || !FirebaseSync.isConfigured()) return toast(t('auth.notConfigured'), true);
    const { email, pass, pass2, line } = authFormValues();
    /* v2.4.0 — Register-এ পাসওয়ার্ড দুইবার মিলতে হবে; না মিললে
       Firebase-এ যাওয়ার আগেই থামুন (ভুল পাসওয়ার্ডে অ্যাকাউন্ট
       তৈরি হয়ে যাওয়ার ভুল আর হবে না)। */
    if (pass !== (pass2 || '')) {
      const msg = t('auth.errPasswordMismatch');
      if (line) line.textContent = msg;
      toast(msg, true);
      const c = gateShown ? $('#gatePass2') : $('#authPass2');
      if (c) c.focus();
      return;
    }
    try {
      const registerFn = testRegisterImpl || FirebaseSync.register;
      const u = await registerFn(email, pass);
      authUser = u;
      FirebaseSync.writeLocalAuthFlag(u);
      markGoogleLogin(false); // ইমেইল+পাসওয়ার্ড লগইনে Drive নেই
      markDriveTokenFlag();
      if (line) line.textContent = t('auth.registered');
      toast(t('auth.registered'));
      if (gateShown) openGate(); else render();
    } catch (e) {
      /* v2.4.0 — এই ইমেইলে আগেই রেজিস্টার করা থাকলে শুধু এরর
         টোস্ট নয়: লগইন করতে বলুন, ইমেইল ভরা রাখুন, পাসওয়ার্ড
         ঘরে ফোকাস নিন (ভিউ বদলানো বা পাসওয়ার্ড মোছা নয়)। */
      if (e.code === 'auth/email-already-in-use') {
        const msg = t('auth.errEmailInUseLogin');
        if (line) line.textContent = msg;
        toast(msg, true);
        const pw = gateShown ? $('#gatePass') : $('#authPass');
        if (pw) pw.focus();
        return;
      }
      const key = e.code === 'auth/validation' ? e.message : FirebaseSync.authErrorKey(e.code || '');
      const msg = t(key);
      if (line) line.textContent = msg;
      toast(msg, true);
    }
  },
  authLogin: async () => {
    if (!FirebaseSync || !FirebaseSync.isConfigured()) return toast(t('auth.notConfigured'), true);
    const { email, pass, line } = authFormValues();
    try {
      const u = await FirebaseSync.login(email, pass);
      authUser = u;
      FirebaseSync.writeLocalAuthFlag(u);
      markGoogleLogin(false); // ইমেইল+পাসওয়ার্ড লগইনে Drive নেই
      markDriveTokenFlag();
      if (line) line.textContent = t('auth.loggedIn');
      toast(t('auth.loggedIn'));
      await tryLinkPendingGoogle(); // v2.3.0: Google চাপার পর account-exists হলে এখানেই লিঙ্ক হয়
      if (gateShown) openGate(); else render();
    } catch (e) {
      const key = e.code === 'auth/validation' ? e.message : FirebaseSync.authErrorKey(e.code || '');
      const msg = t(key);
      if (line) line.textContent = msg;
      toast(msg, true);
    }
  },
  authGoogle: async () => {
    if (!FirebaseSync || !FirebaseSync.isConfigured()) return toast(t('auth.notConfigured'), true);
    const line = gateShown ? $('#gateStatus') : $('#authStatus');
    try {
      /* v2.3.3 (A): ফোনে (Capacitor) আগে নেটিভ অ্যাকাউন্ট পিকার চেষ্টা
         করুন — প্লাগইন/ID না থাকলে (native-unavailable) redirect-ফ্লোতে
         ফিরে যান; অন্য এরর (যেমন account-exists) নিচের catch-এ যায়। */
      let u;
      if (FirebaseSync.isNativeGoogleAuthAvailable && FirebaseSync.isNativeGoogleAuthAvailable()) {
        try { u = await FirebaseSync.loginWithGoogle(null, { method: 'native' }); }
        catch (e) {
          if (e && e.code === 'auth/native-unavailable') u = await FirebaseSync.loginWithGoogle();
          else throw e;
        }
      } else {
        u = await FirebaseSync.loginWithGoogle();
      }
      /* Android redirect: পেজ এখন Google-এর দিকে যাচ্ছে — ফিরে এলে
         handleGoogleRedirectResult + onAuthChanged লগইন ধরবে। */
      if (u && u.pendingRedirect) { toast(t('auth.googleRedirecting')); return; }
      authUser = u;
      FirebaseSync.writeLocalAuthFlag(u);
      markGoogleLogin(true); // Google অ্যাকাউন্ট যুক্ত হলো (Drive টোকেন আলাদা — markDriveTokenFlag দেখুন)
      markDriveTokenFlag();
      /* v2.7.0 — তাজা সাইন-ইনের পর পুরনো expired অবস্থা মোছা হয়
         আর যাচাই-চক্র জোর করে ৫ সেকেন্ডে চালানো হয়। */
      clearStaleDriveError();
      scheduleFirstBridgeCycle(5000, true); /* v2.4.1 (F6): Google লগইন হলো — প্রথম bridge চক্র ~৬০ সেকেন্ডে */
      if (line) line.textContent = t('auth.loggedIn');
      toast(t('auth.loggedIn'));
      if (gateShown) openGate(); else render();
    } catch (e) {
      if (e.code === 'auth/account-exists-with-different-credential') {
        // v2.3.0: credential ধরে রাখা হলো — ইমেইল+পাসওয়ার্ডে লগইন করলেই
        // tryLinkPendingGoogle() Google-কে একই অ্যাকাউন্টে লিঙ্ক করবে।
        pendingGoogleCredential = e.credential || null;
        pendingGoogleEmail = e.email || '';
        const em = $('#gateEmail') || $('#authEmail');
        if (em && e.email) em.value = e.email;
        const msg = t('auth.linkAfterLogin');
        if (line) line.textContent = msg;
        toast(msg, true);
        return;
      }
      showAuthError(e, line);
    }
  },
  /* v2.3.0 (Google লগইন ঠিক করা): লগইন করা অ্যাকাউন্টের সঙ্গে Google লিঙ্ক
     করুন — Settings → অ্যাকাউন্ট থেকে। একই uid থাকে, ডাটা একই থাকে। */
  authLinkGoogle: async () => {
    if (!FirebaseSync || !FirebaseSync.isConfigured()) return toast(t('auth.notConfigured'), true);
    if (!authUser) return toast(t('auth.errNotLoggedIn'), true);
    const line = $('#authStatus');
    try {
      /* v2.3.3 (A): ফোনে আগে নেটিভ পিকার; না হলে redirect/popup-এ ফেরা। */
      let u;
      if (FirebaseSync.isNativeGoogleAuthAvailable && FirebaseSync.isNativeGoogleAuthAvailable()) {
        try { u = await FirebaseSync.linkWithGoogle(null, { method: 'native' }); }
        catch (e) {
          if (e && e.code === 'auth/native-unavailable') u = await FirebaseSync.linkWithGoogle();
          else throw e;
        }
      } else {
        u = await FirebaseSync.linkWithGoogle();
      }
      if (u && u.pendingRedirect) { toast(t('auth.googleRedirecting')); return; }
      markGoogleLogin(true); // Google অ্যাকাউন্ট যুক্ত হলো (Drive টোকেন আলাদা — markDriveTokenFlag দেখুন)
      markDriveTokenFlag();
      /* v2.7.0 — তাজা লিঙ্কের পর পুরনো expired অবস্থা মোছা হয়
         আর যাচাই-চক্র জোর করে ৫ সেকেন্ডে চালানো হয়। */
      clearStaleDriveError();
      scheduleFirstBridgeCycle(5000, true); /* v2.4.1 (F6): Google লিংক হলো — প্রথম bridge চক্র ~৬০ সেকেন্ডে */
      if (line) line.textContent = t('auth.linked');
      toast(t('auth.linked'));
      render();
    } catch (e) {
      showAuthError(e, line, t('auth.linkFailed'));
    }
  },
  authLogout: async () => {
    const pendingSync = ((db.syncMeta || {}).outbox || []).length;
    if (pendingSync && !(await confirmBox(esc(t('auth.logoutPending')) + ' (' + pendingSync + ')'))) return;
    try { if (FirebaseSync) await FirebaseSync.logout(); } catch (e) { /* ignore */ }
    authUser = null; syncAdapter = null; hadFirebaseUser = false;
    markGoogleLogin(false);
    markDriveTokenFlag(); // লগআউটে টোকেন মুছে যায় — ফ্ল্যাগও মোছা হয়
    if (FirebaseSync) { FirebaseSync.clearLocalAuthFlag(); FirebaseSync.clearDeviceRegisteredFlag(); }
    toast(t('auth.loggedOut'));
    updateSyncPill();
    showGate();
  },
  authForgot: async () => {
    if (!FirebaseSync || !FirebaseSync.isConfigured()) return toast(t('auth.notConfigured'), true);
    const { email, line } = authFormValues();
    try {
      await FirebaseSync.sendPasswordReset(email);
      if (line) line.textContent = t('auth.resetSent');
      toast(t('auth.resetSent'));
    } catch (e) {
      const key = e.code === 'auth/validation' ? e.message : FirebaseSync.authErrorKey(e.code || '');
      const msg = t(key);
      if (line) line.textContent = msg;
      toast(msg, true);
    }
  },
  resetTpl: async () => {
    if (!(await confirmBox(esc(t('set.resetTplConfirm')), t('set.resetTpl')))) return;
    db.settings.templates = { ...C.DEFAULT_TEMPLATES }; commit(t('set.tplReset')); audit('settings.change', 'WhatsApp templates reset');
  },
  backup: async () => {
    if (isElectron()) { const r = await window.api.exportBackup(db); if (r.ok) toast(t('msg.backupSaved') + r.path); }
    else await doBackupWeb();
  },
  restoreFile: async () => {
    if (isElectron()) doRestore(await window.api.pickBackup(), t('msg.selectBackup'));
    else doRestoreWeb();
  },
  restoreAuto: async d => doRestore(await window.api.readBackup(d.f), t('msg.restoreBtn')),
  /* v2.2.0 Phase E — Drive ব্যাকআপ + আপডেটার */
  driveBackupNow: async () => { await driveBackupNow({ silent: false }); },
  driveRestore: async () => { await driveRestoreFromDrive(); },
  driveCheck: async () => { await refreshDriveSection(); },
  /* v2.4.2 (F6) — টোকেনের Drive স্কোপ দেখা (tokeninfo)। */
  driveCheckPermission: async () => { await checkDrivePermissionNow(); },
  /* v2.3.0 Phase 3b (D1) — "Mumax-কে দেখাও": শুধু এই বোতাম থেকেই
     ডাকা হয়; কখনো স্বয়ংক্রিয়ভাবে নয়। */
  showMumax: async () => { await showMumaxNow(); },
  dailyReportToggle: async () => {
    db.settings.dailyReportEnabled = !dailyReportEnabled();
    await commit(t('set.savedSettings'));
    audit('settings.change', 'Daily balance report ' + (db.settings.dailyReportEnabled ? 'ON' : 'OFF'));
    scheduleDailyReport();
  },
  lowAlertToggle: async () => {
    db.settings.lowBalanceAlertsEnabled = !lowBalanceAlertsEnabled();
    await commit(t('set.savedSettings'));
    audit('settings.change', 'Low-balance alerts ' + (db.settings.lowBalanceAlertsEnabled ? 'ON' : 'OFF'));
  },
  driveAutoToggle: async () => {
    db.settings.driveAutoBackup = !driveAutoEnabled();
    await commit(t('set.savedSettings'));
    audit('settings.change', 'Drive auto-backup ' + (db.settings.driveAutoBackup ? 'ON' : 'OFF'));
    if (view === 'settings') refreshDriveSection();
  },
  /* v2.4.0 — দ্বিমুখী Drive bridge: হাতে কমান্ড দেখা + auto-refresh টগল */
  /* v2.5.8 (item 43) — চক্রের ফলের টোস্ট (checkBridge + ব্যানারের
     বোতাম — দুই জায়গাতেই একই): কতটা চলেছে / কোনো কমান্ড নেই / কেন
     বাদ গেছে — খালি এররসহ "Could not check for commands: " নয়। */
  toastBridgeCycleResult: (r) => {
    if (!r.ok) {
      toast(t('bridge.skipped').replace('{reason}', bridgePlainErrorText(r.error || r.reason || 'error')), true);
      return;
    }
    if (!r.received) {
      toast(driveState.scopeMissing && driveState.scopeMissing.length
        ? t('bridge.checkedNone') + ' ' + t('bridge.scopeMissingShort')
        : t('bridge.checkedNone'));
      return;
    }
    toast(t('bridge.checkedDone').replace('{done}', String(r.executed)).replace('{dup}', String(r.duplicates)).replace('{rej}', String(r.rejected)));
  },
  /* v2.5.8 (item 43) — ব্যানারের "আবার সাইন-ইন করুন" বোতাম: এক
     চাপই অনুমতি — confirmBox নয়। সরাসরি manual চক্র (ভেতরে
     নীরব re-auth, তারপর দরকারে interactive পপ-আপ)। */
  bridgeReauthBanner: async () => {
    toast(t('bridge.reauthing'));
    const r = await runBridgeCycle({ manual: true });
    if (!r.ok && r.reason === 'not-linked') {
      const re = driveState.lastReauthError;
      toast(re ? (t('bridge.reauthFailed') + ': ' + (re.code ? '[' + re.code + '] ' : '') + (re.message || '')) : t('bridge.notLinkedPlain'), true);
      return;
    }
    actions.toastBridgeCycleResult(r);
    render();
  },
  checkBridge: async () => {
    /* v2.5.7 (item 22) — Google লিংক না থাকলে পরিষ্কার বার্তা, পপ-আপ
       নয়; লিংক ছিল কিন্তু সেশন শেষ হলে আগে জানিয়ে অনুমতি নেওয়া
       হয়, তারপরই re-auth পপ-আপ। */
    let allowReauth = true;
    if (!driveToken()) {
      if (!wasGoogleLogin() && !authUser) { toast(t('bridge.notLinkedPlain'), true); return; }
      /* v2.5.8 (item 44) — অনুমতি না দিলেও Firestore সিঙ্কটা চলবে;
         শুধু Drive re-auth হবে না — রিপোর্টে Drive লাইনেই জানাবে। */
      if (!(await confirmBox(esc(t('bridge.reauthAsk')), t('common.yesConfirm')))) allowReauth = false;
      else toast(t('bridge.reauthing'));
      /* re-auth-টা runBridgeCycle-এর ভেতরে হয় (manual বলে interactive) —
         পপ-আপ খোলার আগে উপরের জানানো + অনুমতিই আসল অনুমতি। */
    }
    /* v2.5.8 (item 44) — Command Check = ফুল সিঙ্ক: Firestore +
       bridge চক্র + state.json; ফল তিন লাইনে, কোনো ধাপ নীরবে নয়। */
    const out = await runFullSync({ allowReauth });
    if (!out.bridge.ok && out.bridge.reason === 'not-linked' && driveState.lastReauthError) {
      toast(t('bridge.reauthFailed') + ': ' + (driveState.lastReauthError.code ? '[' + driveState.lastReauthError.code + '] ' : '') + (driveState.lastReauthError.message || ''), true, 8000);
      render();
      return;
    }
    const anyFail = !out.firestore.ok || !out.bridge.ok || out.state !== true;
    toast(fullSyncReportText(out), anyFail, 8000);
    render();
  },
  /* v2.4.4 — Google আবার লিংক করা (নতুন Drive স্কোপ পেতে)। */
  driveRelink: async () => { await relinkGoogleForDriveScope(); },
  bridgeAutoToggle: async () => {
    db.settings.bridgeAutoRefresh = !bridgeAutoRefreshEnabled();
    await commit(t('set.savedSettings'));
    audit('settings.change', 'Drive bridge auto-refresh ' + (db.settings.bridgeAutoRefresh ? 'ON' : 'OFF'));
    if (view === 'settings') refreshBridgeLines();
  },
  /* v2.4.2 (F4) — OFF থাকলে এক চাপে আবার চালু করা (সংরক্ষিত false
     চুপচাপ বদলানো হয় না — এটা ব্যবহারকারীর নিজের চাপ)। */
  bridgeAutoEnable: async () => {
    db.settings.bridgeAutoRefresh = true;
    await commit(t('set.savedSettings'));
    audit('settings.change', 'Drive bridge auto-refresh ON');
    if (view === 'settings') refreshBridgeLines();
  },
  updCheck: async () => { await checkUpdate(); },
  updOpenReleases: async () => { await openReleasesPage(); },
  updDownload: async () => { await downloadUpdate(); },
  updRun: async () => { await runDownloadedUpdate(); },
  openBackups: () => { if (isElectron()) window.api.openBackupFolder(); },
  invoice: d => showInvoice(d.id),
  receipt: d => showReceipt(d.id),
  receiptShare: d => {
    const tx = db.tx.find(x => x.id === d.id); if (!tx) return;
    const r = Receipt.buildReceipt(db, tx, C); if (!r) return;
    const c = custById(tx.customerId);
    if (!c || !c.phone) return toast(t('cust.noPhone'), true);
    openWaPreview({ c, tx, type: 'update', msg: Receipt.receiptShareText(r), allowTypeChange: false });
    audit('receipt.share', c.name + ' — ' + r.dateLabel + ' · ৳' + N(r.paid));
  },
  resetAll: () => modal({
    title: t('set.deleteAllTitle'), saveLabel: t('set.deleteAllBtn'),
    body: `<p style="margin-top:0;line-height:1.7">${t('set.deleteAllBody')}<br>${esc(t(isElectron() ? 'set.deleteAllPcNote' : 'set.deleteAllPhoneNote'))}</p><div class="form"><label class="full"><input name="w" autocomplete="off"></label></div>`,
    onSave: async d => {
      const expect = I18n.getLanguage() === 'bn' ? 'মুছুন' : 'Delete';
      if (d.w.trim() !== expect) { toast(t('set.typeDelete'), true); return false; }
      /* v2.4.6: মোছার আগে আসল safety backup — PC-তে আগের মতোই;
         ফোনে Google লিংক থাকলে Drive ব্যাকআপ, না থাকলে .itcb ডাউনলোড। */
      if (isElectron()) await window.api.safetyBackup();
      else if (driveToken()) await driveBackupNow({ silent: true });
      else await doBackupWeb();
      const st = db.settings;
      /* সেটিংস থাকবে, তবে খালি ডাটা যাতে নিজে থেকে আবার ক্লাউডে না ওঠে
         বা সংযোগ না তাজা করে: Drive স্বয়ংক্রিয় ব্যাকআপ + সংযোগের
         নিজে থেকে তাজা করা বন্ধ করে দেওয়া হয়। */
      st.driveAutoBackup = false; st.bridgeAutoRefresh = false;
      /* v2.8.6 (research C1): tombstone every legacy record before the
         wipe, so the next sync deletes them from the cloud/other
         device instead of pulling everything back. Append-only
         history (deposits/events) can never be tombstoned by design;
         lastPulledAt=now stops old append-only rows being re-pulled
         into the empty db. */
      const wipeAt = new Date().toISOString();
      const wipeTombstones = [];
      for (const type of ['customers', 'tx', 'fund', 'fundCredit', 'dollarPurchases']) {
        for (const rec of (db[type] || [])) if (rec && rec.id != null) wipeTombstones.push({ type, id: rec.id, deletedAt: wipeAt });
      }
      const keepDeviceId = (db.syncMeta || {}).deviceId || '';
      db = C.defaultDb(); db.settings = st;
      db.syncMeta = { deviceId: keepDeviceId, outbox: [], tombstones: wipeTombstones, lastSyncAt: null, lastPulledAt: wipeAt };
      Store.ensureSyncMeta(db);
      await commit(t('set.deletedAll'));
      /* v2.3.0 Phase 1 (Q3): Delete-all-data-ই একমাত্র মুছে ফেলা —
         অডিট লগটাও এখানে মুছে যায় (এরপর নতুন এন্ট্রি লেখা হয় না)। */
      if (Audit) Audit.clear().catch(() => {});
    }
  }),
};
$('#view').addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a && actions[a.dataset.act]) { if (a.dataset.act !== 'moreMenu') document.querySelectorAll('.more-menu.open').forEach(m => m.classList.remove('open')); actions[a.dataset.act](a.dataset, a); } });
$('#topActions').addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a && actions[a.dataset.act]) actions[a.dataset.act](a.dataset, a); });
/* v2.5.8 (item 43) — ব্যানারের বোতাম: #bridgeBanner #view-এর
   বাইরে, তাই তার নিজের delegated handler লাগে — নইলে "আবার
   সাইন-ইন করুন" চাপলে কিছুই হতো না (smoke-এ ধরা পড়েছে)। */
$('#bridgeBanner').addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a && actions[a.dataset.act]) actions[a.dataset.act](a.dataset, a); });
/* v2.6.0 (alarm) — ব্যানারের বোতাম: #alarmBanner #view-এর বাইরে,
   তাই তার নিজের delegated handler লাগে (bridgeBanner-এর মতো)। */
$('#alarmBanner').addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a && actions[a.dataset.act]) actions[a.dataset.act](a.dataset, a); });
/* v2.3.2 (G-05): সিঙ্ক-ডটে ট্যাপ করলে সিঙ্কের লেখা + শেষ সিঙ্কের সময়
   টোস্টে দেখায় (টাচে title/hover কখনো দেখা যায় না)। সিঙ্ক চালাতে
   Settings → "এখনই সিঙ্ক করুন" বোতাম। */
$('#syncPill').addEventListener('click', () => {
  const st = Sync.getStatus(db, syncAdapter, syncing, lastSyncError ? { message: lastSyncError, at: lastSyncErrorAt } : null);
  const last = st.lastSyncAt ? new Date(st.lastSyncAt).toLocaleString() : t('sync.never');
  toast(syncStatusText() + ' · ' + t('sync.lastSynced') + ': ' + last);
});
/* v2.5.0 — হেডারের কমান্ড-চেক বোতাম: Settings-এর checkBridge-এর
   মতোই একই অ্যাকশন (actions.checkBridge) — হেডারে আলাদা
   delegation নেই বলে সরাসরি listener। */
$('#bridgeCheckBtn').addEventListener('click', () => actions.checkBridge());
/* v2.5.2 — FAB (#fab) #view-এর বাইরে থাকে, তাই আলাদা লিসনার লাগে
   (view-এর delegated handler এটা ধরে না)। */
$('#fab').addEventListener('click', () => actions.fab());
$('#langSwitch').addEventListener('click', async e => {
  const b = e.target.closest('[data-lang]'); if (!b) return;
  if (settingsDirty && !(await confirmBox(esc(t('set.unsaved')) + ' — ' + esc(t('common.unsavedWarn'))))) return;
  settingsDirty = false;
  applyLanguage(b.dataset.lang); Store.save(db).catch(() => {}); render();
});
/* গেটের বাটনগুলো #view-এর বাইরে থাকে বলে আলাদা delegation লাগে
   (Settings-এর ফর্ম #view-এর ভেতরে, সেটা আগের listener-এই চলে)। */
$('#gate').addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a && actions[a.dataset.act]) actions[a.dataset.act](a.dataset, a); });

/* Smoke-test hook (শুধু headless যাচাইয়ের জন্য): Phase C-র smoke স্ক্রিপ্ট
   এখান দিয়ে ভুয়া sync adapter বসিয়ে ডিভাইস তালিকা ও removed-ডিভাইস
   প্রবাহ চালাতে পারে — আসল Firebase অ্যাকাউন্ট ছাড়াই। প্রোডাকশন
   কোড কখনো এটা ডাকে না। */
window.__CMSDB_TEST__ = {
  isGateShown: () => gateShown,
  getAuthUser: () => authUser,
  setTestAdapter(a) { syncAdapter = a; },
  refreshDevices: () => refreshDeviceList(),
  checkOwnDevice: () => checkOwnDeviceRecord(),
  openGateForTest: () => openGate(),
  /* v2.2.0 Phase E — Drive/Updater smoke হুক (শুধু টেস্ট; প্রোডাকশন
     কোড কখনো ডাকে না): মক Drive/GitHub সার্ভারের দিকে fetch ঘুরিয়ে
     দেয় ও Google টোকেন মেমরিতে বসায় — আসল অ্যাকাউন্ট ছাড়াই। */
  setDriveTokenForTest(t) { testDriveToken = t || null; },
  setDriveApiBaseForTest(u) { testDriveApiBase = u || null; },
  setDriveFetchForTest(fn) { testDriveFetch = fn || null; },
  setUpdaterFetchForTest(fn) { testUpdaterFetch = fn || null; },
  setUpdaterApiUrlForTest(u) { testUpdaterApiUrl = u || null; },
  driveBackupNow: () => driveBackupNow({ silent: false }),
  driveRestore: () => driveRestoreFromDrive(),
  refreshDrive: () => refreshDriveSection(),
  /* v2.4.2 (F6) — Drive অনুমতি দেখা (tokeninfo) — smoke হুক। */
  checkDrivePermission: () => checkDrivePermissionNow(),
  /* v2.4.0 — bridge চক্রের smoke হুক (শুধু টেস্ট; প্রোডাকশন কোড
     কখনো ডাকে না): মক Drive সার্ভারের দিকে fetch ঘুরিয়ে (উপরে
     setDriveFetchForTest) + মেমরিতে Google টোকেন বসিয়ে
     (setDriveTokenForTest) আসল অ্যাকাউন্ট ছাড়াই পুরো round-trip
     চালানো যায় — কমান্ড পড়া → চালানো → ফল লেখা → মুছে ফেলা। */
  runBridgeCycle: (opts) => runBridgeCycle(opts),
  refreshBridgeState: (opts) => refreshBridgeStateFile(opts),
  getBridgeState: () => bridgeState,
  /* v2.4.1 — bridge F1/F2/F5/F6 smoke হুক (শুধু টেস্ট; প্রোডাকশন
     কোড কখনো ডাকে না): re-auth stub বসানো, "Mumax-কে দেখাও" ট্যাপ
     চালানো, প্রথম চক্রের টাইমার নিয়ন্ত্রণ ও শেষ re-auth এরর পড়া। */
  setReauthForTest: (fn) => { testReauthImpl = fn || null; },
  /* v2.5.8 (item 43) — নীরব re-auth-এর smoke হুক: trySilentDriveReauth-এর বদলে ডাকা হয়। */
  setSilentReauthForTest: (fn) => { testSilentReauthImpl = fn || null; },
  /* v2.5.8 (item 44) — ফুল সিঙ্ক + state.json রিফ্রেশের smoke হুক:
     ফুল সিঙ্ক চালানো, রিপোর্টের লেখা পড়া, state রিফ্রেশের ডিবাউন্স
     সময় বদলানো (টেস্টে ছোট করা যায়)। */
  runFullSync: (opts) => runFullSync(opts),
  fullSyncReportText: (out) => fullSyncReportText(out),
  scheduleBridgeStateRefresh: () => scheduleBridgeStateRefresh(),
  setBridgeStateDelayForTest: (ms) => { testBridgeStateDelayMs = (ms == null ? null : Number(ms)); },
  doSync: (manual, opts) => doSync(manual, opts),
  /* v2.8.1 — sync auto-retry smoke hook. */
  getSyncRetryState: () => ({ attempt: syncRetryAttempt, armed: !!syncRetryTimer, error: lastSyncError, errorAt: lastSyncErrorAt }),
  setSyncRetryDelayForTest: (ms) => { testSyncRetryDelayMs = (ms == null ? null : Number(ms)); },
  /* v2.7.5 — auto-scroll smoke হুক: render/backgroundRender সরাসরি। */
  renderForTest: () => render(),
  backgroundRenderForTest: () => backgroundRender(),
  handleRemoteRowsForTest: (rows) => handleRemoteRows(rows),
  /* v2.4.4 — re-auth ৯০s টাইমআউটের টেস্ট-ওভাররাইড (ms) + স্কোপ ঘাটতি পড়া। */
  setReauthTimeoutForTest: (ms) => { testReauthTimeoutMs = (ms == null ? null : Number(ms)); },
  getDriveScopeMissing: () => driveState.scopeMissing,
  setForcePhoneForTest: (on) => { testForcePhone = !!on; },
  /* v2.5.9 (item 48) — ফোনে PDF সংরক্ষণ/শেয়ার পথের smoke হুক:
     Electron-এ downloadPdfDoc প্রথমে printPdf নেয়, তাই ফোনের
     savePdfOnPhone পথটি সরাসরি ডাকা হয় (মক Capacitor দিয়ে)।
     v2.7.0 — downloadPdfDoc-ও হুক করা হলো: আসল ডিসপ্যাচ পথ
     (isCapacitorEnv চেক) smoke-এ পরীক্ষা করা যায়। */
  savePdfOnPhone: (doc) => savePdfOnPhone(doc),
  downloadPdfDoc: (doc) => downloadPdfDoc(doc),
  /* v2.6.0 (alarm) — smoke হুক: ডায়ালগ খোলা, সরাসরি অ্যালার্ম
     বসানো (অতীতের due-অ্যালার্ম বানাতে — ডায়ালগ অতীত সময় নেয়
     না), due-চেক, reconcile, ব্যানারের অবস্থা, নোটিফিকেশন
     অ্যাকশন অনুকরণ। */
  alarmOpen: (txId) => openAlarmDialog(txId),
  alarmSetForTest: async (txId, alarm) => { const tx = db.tx.find(x => x.id === txId); if (!tx) return false; tx.alarm = alarm; await commit(undefined, [{ type: 'tx', id: txId }]); return true; },
  alarmGet: (txId) => { const tx = db.tx.find(x => x.id === txId); return tx ? (tx.alarm || null) : null; },
  alarmCheckDue: () => checkDueAlarms(),
  alarmReconcile: () => reconcileAlarms(),
  alarmBannerState: () => { const el = $('#alarmBanner'); return { hidden: !el || el.classList.contains('hidden'), html: el ? el.innerHTML : '' }; },
  alarmHandleAction: (ev) => handleAlarmAction(ev),
  alarmScheduleForTest: (txId) => { const tx = db.tx.find(x => x.id === txId); return tx ? scheduleAlarmForTx(tx) : { ok: false, reason: 'no-tx' }; },
  receiptDocHtml: (id) => receiptDocHtml(id),
  invoiceDocHtml: (id) => invoiceDocHtml(id),
  ensureDefaultLogoDataUrl: () => ensureDefaultLogoDataUrl(),
  ensureDriveToken: (opts) => ensureDriveToken(opts),
  getLastReauthError: () => driveState.lastReauthError || null,
  showMumaxNow: () => showMumaxNow(),
  bridgeStatusText: () => bridgeStatusText(),
  bridgeDescText: () => bridgeDescText(),
  scheduleFirstBridgeCycle: (ms) => scheduleFirstBridgeCycle(ms),
  setFirstBridgeDelayForTest: (ms) => { testFirstBridgeDelayMs = (ms == null ? null : Number(ms)); },
  getFirstBridgeState: () => ({ done: firstBridgeCycleDone, pending: !!firstBridgeCycleTimer }),
  getBridgeLastCommand: () => (db && db.settings ? db.settings.bridgeLastCommand || null : null),
  getBridgeExecutedIds: () => bridgeExecutedIds(),
  checkUpdate: () => checkUpdate(),
  getDriveState: () => driveState,
  getUpdaterState: () => updaterState,
  /* v2.3.4 — নেটিভ Google এরর দেখানোর smoke হুক (শুধু টেস্ট;
     প্রোডাকশন কোড কখনো ডাকে না): stub করা Capacitor bridge-এর
     reject (যেমন { message: 'Something went wrong', code: '10' })
     দিয়ে ঠিক সেই স্ট্রিংটা ফেরায় যা authGoogle/authLinkGoogle-এর
     catch দেখাত — টোস্ট + স্ট্যাটাস লাইনেও লেখে। */
  authErrorDisplayForTest: (e) => authErrorDisplay(e),
  showAuthErrorForTest: (e) => {
    const line = gateShown ? $('#gateStatus') : $('#authStatus');
    return showAuthError(e, line);
  },
  getLastAuthError: () => lastAuthErrorForTest,
  /* v2.4.0 — গেট UX smoke হুক (শুধু টেস্ট; প্রোডাকশন কোড কখনো
     ডাকে না): authRegister-এ আসল Firebase register-এর বদলে এই
     ফাংশন ডাকা হয় — আসল অ্যাকাউন্ট না বানিয়েই email-already-in-use
     পথটি যাচাই করা যায়। null দিলে আবার আসল register ফেরে। */
  setRegisterForTest: (fn) => { testRegisterImpl = fn || null; }
};
window.addEventListener('online', () => { updateSyncPill(); scheduleSync(); });
window.addEventListener('offline', () => updateSyncPill());

/* ---------- শুরু ---------- */
(async function init() {
  try {
    const r = await Store.load(); meta = r;
    db = C.ensure(r.db);
    Store.ensureSyncMeta(db);
    /* v2.8.1: restore the persisted sync error so the pill/Settings
       show the real reason + pending after a restart (never a fake
       Synced); the first completed cycle clears it. */
    if (db.syncMeta && db.syncMeta.lastSyncError && db.syncMeta.lastSyncError.message) {
      lastSyncError = String(db.syncMeta.lastSyncError.message);
      lastSyncErrorAt = db.syncMeta.lastSyncError.at || null;
    }
    /* v2.7.2 — ONE-TIME REPAIR of carry-funded campaigns created by
       v2.7.0 (paid ৳0 + source never finalized). Runs on every launch;
       the pattern match in repairV270Carried makes it idempotent (a
       second launch finds nothing to repair). Repaired records are
       queued for sync so the fix reaches the other device, one audit
       entry is written per repaired pair, and a short toast is shown
       after the first render (stashed in pendingRepairToast272). On
       the very first v2.7.2 launch with nothing broken the toast says
       so once (flag _v272RepairChecked); later launches stay silent
       when there is nothing to repair. A repair NEVER blocks launch:
       any error here is swallowed and the app starts with the data
       as loaded. */
    try {
      const rep272 = C.repairV270Carried(db);
      const firstCheck272 = !db.settings._v272RepairChecked;
      const fixed272 = rep272.repaired.length + (rep272.cleaned || []).length;
      if (rep272.repaired.length) {
        for (const rp of rep272.repaired) {
          for (const s of rp.sources) audit('cf.repair', rp.customerName + ': v2.7.0 carry-forward repaired — new Paid ৳' + N(rp.paid) + ' for $' + rp.dollars.toFixed(2) + '; source Completed (Used $' + s.sourceUsed.toFixed(2) + ', Paid ৳' + N(s.sourcePaid) + ')');
          Sync.markChanged(db, 'tx', rp.txId);
          for (const s of rp.sources) Sync.markChanged(db, 'tx', s.sourceTxId);
          Sync.markChanged(db, 'customers', rp.customerId);
        }
      }
      /* v2.7.2 (Item D, chains) — already-finalized v2.7.0 txs whose
         stale carriedIn was cleaned: same audit + sync treatment. */
      for (const cl of (rep272.cleaned || [])) {
        audit('cf.repair', cl.customerName + ': v2.7.0 carry-forward cleanup — stale carried-in $' + cl.carriedIn.toFixed(2) + ' removed from the finalized campaign');
        Sync.markChanged(db, 'tx', cl.txId);
        Sync.markChanged(db, 'customers', cl.customerId);
      }
      /* v2.7.2 — the toast TEXT is resolved at the show site below, not
         here: this block runs before applyLanguage(), so t() here would
         always use the I18n default (Bangla) even for English users
         (caught by the headless smoke: the EN seed saw a Bangla toast).
         Only the key + count are stashed; translation happens after
         render(), when the user's language is applied. */
      if (fixed272) {
        pendingRepairToast272 = { key: 'cf.repairDone', n: fixed272 };
      } else if (firstCheck272) {
        pendingRepairToast272 = { key: 'cf.repairNone' };
      }
      if (firstCheck272 || fixed272) {
        db.settings._v272RepairChecked = true;
        await Store.save(db);
      }
    } catch (e) { /* repair never blocks launch */ }
    /* v2.7.3 — ONE-TIME REPAIR of the v2.7.2 repair's leftover: the 4
       new carry-funded txs kept a stale carriedIn because the v2.7.2
       repair's `delete` did not survive the merge push. This repair
       sets carriedIn = 0 (a value change — the merge carries it).
       Same idempotent pattern, same toast mechanism (its count is
       added to the pending 272 toast — one toast, not two), one audit
       entry 'cf.repair273' per tx. A repair NEVER blocks launch. */
    try {
      const rep273 = C.repairV273CarriedIn(db);
      const firstCheck273 = !db.settings._v273RepairChecked;
      const fixed273 = rep273.repaired.length;
      if (fixed273) {
        for (const rp of rep273.repaired) {
          audit('cf.repair273', rp.customerName + ': stale carried-in $' + rp.carriedIn.toFixed(2) + ' set to $0 (paid-derived $' + rp.paidDollars.toFixed(2) + ') — dollars now counted once');
          Sync.markChanged(db, 'tx', rp.txId);
          Sync.markChanged(db, 'customers', rp.customerId);
        }
        if (pendingRepairToast272 && pendingRepairToast272.key === 'cf.repairDone') pendingRepairToast272.n += fixed273;
        else pendingRepairToast272 = { key: 'cf.repairDone', n: fixed273 };
      } else if (firstCheck273 && !pendingRepairToast272) {
        pendingRepairToast272 = { key: 'cf.repairNone' };
      }
      if (firstCheck273 || fixed273) {
        db.settings._v273RepairChecked = true;
        await Store.save(db);
      }
    } catch (e) { /* repair never blocks launch */ }
    devicePlatform = (r && r.platform) || (window.Capacitor ? 'capacitor' : 'web');
    if (!db.settings.language) db.settings.language = 'bn';
    applyLanguage(db.settings.language);
    if (!r.db) await Store.save(db);
    // ভাষা সুইচারের প্রাথমিক অবস্থা (render()-এও প্রতিবার আপডেট হয়)
    renderLangSwitch();
  } catch (e) {
    db = C.ensure(null); Store.ensureSyncMeta(db); applyLanguage('bn');
    toast(t('msg.loadFailed') + e.message, true);
  }
  /* লগইন গেট (v2.2.0 Phase C): ইনস্টলের পর লগইন ছাড়া মূল ইন্টারফেস
     নয় — body.gated আগেই দেওয়া আছে (index.html), এখানে সিদ্ধান্ত
     নিয়ে খোলা/বন্ধ করা হয়।
     - Firebase কনফিগ থাকলে: লাইভ ব্যবহারকারী বা লোকাল ফ্ল্যাগ থাকলে
       খোলে; না থাকলে গেট (SDK লোড না হলে অফলাইন নোটিশসহ)।
     - কনফিগ না থাকলে (dev বিল্ড): গেট ছাড়াই লোকাল-অ্যাপ হিসেবে চলে —
       নইলে কনফিগ ছাড়া বিল্ডে লগইন করা অসম্ভব বলে অ্যাপ চিরকাল আটকে
       যেত (এই বিল্ডে কনফিগ শেয়ার করা প্রজেক্টসহ আসে, তাই ইনস্টল করা
       অ্যাপে গেট প্রযোজ্য)। */
  const localFlag = (FirebaseSync && FirebaseSync.readLocalAuthFlag) ? FirebaseSync.readLocalAuthFlag() : null;
  if (FirebaseSync && FirebaseSync.isConfigured()) {
    let fbUser = null, sdkFailed = false;
    try {
      const ru = await FirebaseSync.handleGoogleRedirectResult();
      if (ru && ru.error) { // redirect-এ account-exists — credential ধরে রাখা হলো, ইমেইল+পাসওয়ার্ডে লগইন করলে লিঙ্ক হবে
        pendingGoogleCredential = ru.error.credential || null;
        pendingGoogleEmail = ru.error.email || '';
      } else if (ru) { fbUser = ru; markGoogleLogin(true); markDriveTokenFlag(); /* redirect-এ Google দিয়েই ফেরা হয়েছে */ clearStaleDriveError(); scheduleFirstBridgeCycle(5000, true); /* v2.7.0 — redirect-সাইন-ইনের পর পুরনো expired অবস্থা মোছা + যাচাই-চক্র */ }
    } catch (e) { /* redirect নেই / SDK লোড হয়নি — নিচে waitForAuthUser দেখবে */ }
    if (!fbUser) {
      try {
        const w = await FirebaseSync.waitForAuthUser(null, 8000);
        fbUser = w.user; sdkFailed = !!w.sdkFailed;
      } catch (e) { sdkFailed = true; }
    }
    /* v2.3.3 (B): ফোনে (Capacitor) অ্যাপ আপডেটের পর একবার আবার লগইন
       — শুধু ফোন; PC (Electron) এই পথে আসে না, সেখানকার সেশন আগের
       মতোই থাকে। শুধু Firebase Auth সেশন সাইন-আউট হয় (logout) —
       লোকাল ডাটা কখনো মোছা হয় না; একই অ্যাকাউন্টে লগইন করলে
       Firestore থেকে ডাটা আবার সিঙ্ক হয়। মার্কারটি 2.3.3-এ নতুন,
       তাই v2.3.2 থেকে আপডেট করা ব্যবহারকারীর মার্কার নেই — সেশন
       থাকলেই সেটাকে আপডেট ধরা হয় (shouldForceRelogin)। */
    let forcedRelogin = false;
    if (devicePlatform === 'capacitor' && typeof DriveUpdater !== 'undefined' && DriveUpdater && DriveUpdater.APP_VERSION_CODE) {
      const storedCode = FirebaseSync.readLastVersionCode();
      const hasSession = !!(fbUser || localFlag);
      if (FirebaseSync.shouldForceRelogin({ storedCode, currentCode: DriveUpdater.APP_VERSION_CODE, hasSession, platform: 'capacitor' })) {
        forcedRelogin = true;
        try { await FirebaseSync.logout(); } catch (e) { /* সাইন-আউট না হলেও গেট দেখানো হবে */ }
        FirebaseSync.clearLocalAuthFlag();
        markGoogleLogin(false);
        fbUser = null; authUser = null;
      }
      FirebaseSync.writeLastVersionCode(DriveUpdater.APP_VERSION_CODE);
    }
    const decision = forcedRelogin ? 'gate' : FirebaseSync.decideGate({ firebaseUser: fbUser, localFlag, sdkFailed });
    if (decision === 'open') {
      if (fbUser) { authUser = fbUser; FirebaseSync.writeLocalAuthFlag(fbUser); }
      else if (localFlag) { authUser = localFlag; }
      gateShown = false;
      document.body.classList.remove('gated');
    } else {
      showGate(decision === 'gate-offline' ? 'offline' : (forcedRelogin ? 'relogin' : null));
    }
  } else {
    gateShown = false;
    document.body.classList.remove('gated');
  }
  // সিঙ্ক অ্যাডাপ্টার: Firebase-ই একমাত্র সিঙ্ক পদ্ধতি।
  try {
    setupFirebaseAuth();
    // লগইন হলেই adapter বসবে (onAuthChanged callback)।
  } catch (e) { /* সিঙ্ক ছাড়াই চলবে */ }
  render();
  /* v2.7.2 — repair toast, shown once the UI is up (see init). The text
     is translated HERE (after applyLanguage + render), not where it was
     stashed — otherwise it would always be Bangla. */
  if (pendingRepairToast272) {
    const m272 = pendingRepairToast272;
    toast(m272.key === 'cf.repairDone' ? t('cf.repairDone').replace('{n}', String(m272.n)) : t('cf.repairNone'), false, 6000);
    pendingRepairToast272 = null;
  }
  ensureDefaultLogoDataUrl(); /* v2.5.9 (item 47a): ডিফল্ট লোগো data URL হিসেবে preload — প্রথম রসিদ/PDF-এই লোগো থাকে */
  scheduleDailyReport(); /* v2.3.0 Phase 2 (H1): নির্ধারিত সময়ে দৈনিক ব্যালেন্স রিপোর্ট — শুধু অ্যাপ খোলা থাকলে */
  scheduleIntervalCheck(); /* v2.3.1 (H1): প্রতি ইন্টারভালে লোকাল ব্যালেন্স চেক + $৫ সতর্কতা — শুধু অ্যাপ খোলা থাকলে */
  scheduleFirstBridgeCycle(); /* v2.4.1 (F6): বুটের ~৬০ সেকেন্ড পর প্রথম bridge চক্র (টোকেন থাকলে) — ২ ঘণ্টার প্রথম টিকের অপেক্ষায় নয় */
  scheduleAutoUpdateCheck(); /* v2.5.7 (items 1+24): লঞ্চের ~৩০ সেকেন্ড পর একবার আপডেট চেক — চাপ দিতে হয় না */
  /* v2.6.0 (alarm) — বুটে অ্যালার্ম পুনঃশিডিউল (ফোন রিস্টার্ট /
     অ্যাপ আপডেট / অন্য ডিভাইসে সেট করা অ্যালার্ম), OS
     নোটিফিকেশন অ্যাকশন (ট্যাপ/Snooze/Dismiss) লিসেনার, আর
     ৩০ সেকেন্ডের due-চেক (PC-তে ব্যানার, ফোনে missed-অ্যালার্মের
     safety net)। */
  try { if (Alarm && Alarm.onActionPerformed) Alarm.onActionPerformed(handleAlarmAction); } catch (e) { /* লিসেনার না বসলে ইন-অ্যাপ চেক তবু চলবে */ }
  reconcileAlarms().catch(() => {});
  alarmCheckTimer = setInterval(() => { try { checkDueAlarms(); } catch (e) { /* উপেক্ষা */ } }, 30000);
  checkDueAlarms();
  // "Follow system" থিম: সিস্টেমের থিম বদলালে অ্যাপও বদলাবে (শুধু
  // theme==='system' হলে; v2.2.0 Phase B)।
  try {
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onTheme = () => { if (db && db.settings && db.settings.theme === 'system') render(); };
      if (mq.addEventListener) mq.addEventListener('change', onTheme);
    }
  } catch (e) { /* ignore */ }
  // v2.1.2: boot watchdog (boot-diag.js) — অ্যাপ চালু হয়েছে জানাও, আর দেরিতে
  // চালু হলে দেখানো ডায়াগনস্টিক ওভারলে থাকলে সরিয়ে দাও।
  /* v2.2.0 Phase D: বাইরের বদল (main.js জানালে renderer আবার লোড
     করে — handleExternalDbChange-এ মোডাল খোলা থাকলে reload পিছিয়ে
     যায়)। v2.4.4: MCP তুলে দেওয়া হয়েছে — mcp:navigate লিসেনারও
     নেই। */
  try { if (window.api && window.api.onExternalChange) window.api.onExternalChange(() => handleExternalDbChange()); } catch (e) { /* উপেক্ষা */ }
  window.__CMSDB_READY__ = true;
  var __ov = document.getElementById('cmsdb-bootdiag'); if (__ov) __ov.remove();
})();
