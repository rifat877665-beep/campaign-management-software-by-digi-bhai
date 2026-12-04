'use strict';
/* Campaign Management Software by Digi Bhai — ইউজার ইন্টারফেস (v2.1.0)
   v1-এর সব ফিচার আছে; নতুন: ভাষা (EN/বাংলা), লোকাল-ফার্স্ট সিঙ্ক,
   আধুনিক রেসপন্সিভ UI। সব হিসাব src/core.js-এ (অপরিবর্তিত)।
   সব স্ট্রিং I18n.t() দিয়ে আসে; সব সংরক্ষণ Store + Sync দিয়ে যায়।
   v2.1.0: Firebase Email/Password Auth + Firestore সিঙ্ক প্রথম পছন্দ (একটাই অ্যাকাউন্ট
   PC ও ফোনে লগইন করলেই দুই দিকে সিঙ্ক হয়), GitHub সিঙ্ক ঐচ্ছিক বিকল্প হিসেবে থাকে;
   Settings-এ সংরক্ষণ diagnostics + Test save। */
const C = window.Core;
const I18n = window.I18n;
const Store = window.Store;
const Sync = window.Sync;
const GithubSync = window.GithubSync;
const FirebaseSync = window.FirebaseSync;
const t = (...a) => I18n.t(...a);
const $ = (s, r = document) => r.querySelector(s);
let db = null, meta = {}, view = 'dashboard';
/* Margin privacy: profit figure is hidden by default on every load.
   marginVisible is never persisted; it resets whenever the view changes. */
let marginVisible = false, lastView = 'dashboard';
let syncAdapter = null, syncing = false, lastSyncError = null;
let githubConfig = null, syncKind = null, lastSave = null;
let authUser = null;
const ui = { cust: { q: '', status: '' }, tx: { q: '', status: '', cust: '', from: '', to: '' }, rep: { preset: 'month', from: '', to: '' }, fund: { q: '' } };

/* ---------- ছোট সহায়ক ফাংশন ---------- */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const N = (n, d = 2) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: d });
const bdt = n => '৳' + N(n, 2);
const usd = n => (n < 0 ? '-$' : '$') + Math.abs(Number(n || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fdate = d => (d ? d.split('-').reverse().join('/') : '');
const badge = s => `<span class="badge b-${esc(s)}">${esc(t('status.' + s))}</span>`;
const negCls = n => (n < -C.EPS ? 'neg' : '');
const custById = id => db.customers.find(c => c.id === id);
const custName = id => (custById(id) || { name: t('cust.deletedName') }).name;
const isElectron = () => !!(window.api && window.api.load);

function toast(msg, err) {
  const el = $('#toast'); el.textContent = msg; el.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hidden'), err ? 5000 : 2600);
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
async function commit(msg, changed) {
  const saveEl = $('#saveState');
  try {
    if (changed) for (const ch of changed) Sync.markChanged(db, ch.type, ch.id);
    if (db.settings) db.settings._updatedAt = new Date().toISOString();
    if (saveEl) saveEl.textContent = t('app.saving');
    await Store.save(db);
    lastSave = { ok: true, at: new Date().toISOString(), error: '' };
    if (saveEl) saveEl.textContent = t('app.saved');
    if (msg) toast(msg);
    scheduleSync();
  } catch (e) {
    lastSave = { ok: false, at: new Date().toISOString(), error: e.message };
    toast(t('msg.saveFailed') + e.message, true);
  }
  updateDiagLine();
  render();
}
let syncTimer = null;
function scheduleSync() {
  if (!syncAdapter) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { trySync().catch(() => {}); }, 1500);
}
async function trySync(manual) {
  if (!syncAdapter || syncing) {
    if (manual && !syncAdapter) toast(syncKind === 'firebase' ? t('auth.loginNeeded') : t('sync.noCloud'), true);
    return;
  }
  if (!Sync.isOnline()) { updateSyncPill(); return; }
  syncing = true; lastSyncError = null; updateSyncPill();
  try {
    const r = await Sync.syncNow(db, syncAdapter);
    if (r.ok) {
      if (db.settings) { try { await syncAdapter.pushSettings(db.settings); } catch (e) { /* settings sync best-effort */ } }
      await Store.save(db);
      if (manual) toast(t('sync.done'));
      render();
    } else if (manual) {
      toast(r.reason === 'cloud-off' ? t('sync.noCloud') : t('sync.failed'), true);
    }
  } catch (e) {
    lastSyncError = e.message;
    if (manual) toast(t('sync.failed'), true);
  } finally { syncing = false; updateSyncPill(); }
}
function syncStatusText() {
  const st = Sync.getStatus(db, syncAdapter, syncing, lastSyncError);
  switch (st.state) {
    case 'cloud-off':
      if (syncKind === 'firebase') return '🔑 ' + t('auth.loginNeeded');
      return '☁️ ' + t('sync.githubOff');
    case 'offline': return '📴 ' + t('sync.offline') + (st.pending ? ' · ' + st.pending + ' ' + t('sync.pending') : '');
    case 'syncing': return '🔄 ' + t('sync.syncing');
    case 'error': return '⚠️ ' + t('sync.error');
    case 'synced': return '✅ ' + t('sync.synced');
    default: return '🔄 ' + st.pending + ' ' + t('sync.pending');
  }
}

/* ---------- GitHub সিঙ্ক কনফিগ (প্রতি ডিভাইসে আলাদা) ----------
   Electron: main.js-এর IPC → userData/github-config.json (mode 0600)।
   ফোন/ওয়েব: আলাদা localStorage key — কখনো db-তে, সিঙ্কে বা ব্যাকআপে নয়। */
const GH_LS_KEY = 'cmsdb_github_config';
async function loadGithubConfig() {
  try {
    if (window.api && window.api.getGithubConfig) { githubConfig = await window.api.getGithubConfig(); return githubConfig; }
  } catch (e) { /* localStorage-এ পড়ে যাও */ }
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(GH_LS_KEY) : null;
    githubConfig = raw ? JSON.parse(raw) : { owner: '', repo: '', token: '' };
  } catch (e) { githubConfig = { owner: '', repo: '', token: '' }; }
  return githubConfig;
}
async function saveGithubConfig(cfg) {
  githubConfig = { owner: (cfg.owner || '').trim(), repo: (cfg.repo || '').trim(), token: (cfg.token || '').trim() };
  if (window.api && window.api.setGithubConfig) { await window.api.setGithubConfig(githubConfig); return; }
  try { localStorage.setItem(GH_LS_KEY, JSON.stringify(githubConfig)); }
  catch (e) { throw new Error('Could not save GitHub settings on this device: ' + e.message); }
}
function setupGithubAdapter() {
  if (GithubSync && GithubSync.isConfigured(githubConfig)) {
    syncAdapter = GithubSync.createAdapter(() => db, githubConfig, {});
    syncKind = 'github';
    subscribeToAdapter();
    return true;
  }
  return false;
}
/* ---------- Firebase Auth (প্রাথমিক সিঙ্ক): ইমেইল + পাসওয়ার্ড ----------
   Firebase কনফিগ থাকলে এটাই প্রথম পছন্দ; GitHub তখনই ব্যবহৃত হয় যখন
   Firebase কনফিগ নেই। লগইন করা থাকলেই adapter তৈরি হয় — লগইন ছাড়া
   সিঙ্ক বন্ধ থাকে, কিন্তু ডেটা এই ডিভাইসে ঠিকই চলতে থাকে। */
function setupFirebaseAuth() {
  if (!FirebaseSync || !FirebaseSync.isConfigured()) return false;
  syncKind = 'firebase';
  FirebaseSync.onAuthChanged(user => {
    authUser = user;
    if (user) {
      syncAdapter = FirebaseSync.createAdapter();
      subscribeToAdapter();
      updateSyncPill();
      scheduleSync();
    } else {
      syncAdapter = null;
      updateSyncPill();
    }
    if (view === 'settings') render();
  }).catch(() => { /* SDK লোড হয়নি (অফলাইন): সিঙ্ক ছাড়াই চলবে */ });
  return true;
}
function subscribeToAdapter() {
  if (!syncAdapter || !syncAdapter.subscribe) return;
  try {
    const r = syncAdapter.subscribe(handleRemoteRows);
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch (e) { /* লাইভ আপডেট ছাড়াই চলবে; হাতে/সময়মতো সিঙ্ক কাজ করবে */ }
}
async function handleRemoteRows(rows) {
  const remote = { customers: [], tx: [], fund: [], syncMeta: { tombstones: [] } };
  for (const row of rows) {
    if (row.deleted) remote.syncMeta.tombstones.push({ type: row.type, id: row.id, deletedAt: new Date().toISOString() });
    else remote[row.type].push(row.record);
  }
  Sync.mergeDb(db, remote);
  await Store.save(db);
  render();
}
function updateSyncPill() {
  const pill = $('#syncPill'); if (!pill || !db) return;
  const st = Sync.getStatus(db, syncAdapter, syncing, lastSyncError);
  pill.textContent = syncStatusText();
  pill.className = 'sync-pill st-' + (st.state.startsWith('pending') ? 'pending' : st.state);
  pill.title = st.lastSyncAt ? t('sync.lastSynced') + ': ' + new Date(st.lastSyncAt).toLocaleString() : t('sync.lastSynced') + ': ' + t('sync.never');
}
function applyLanguage(lang) {
  I18n.setLanguage(lang);
  document.documentElement.lang = lang === 'bn' ? 'bn' : 'en';
  if (db && db.settings) db.settings.language = lang;
}
function csvText(rows) {
  return rows.map(r => r.map(v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
}
async function exportCsv(name, rows) {
  const text = csvText(rows);
  if (isElectron()) {
    const r = await window.api.exportCsv(name, text);
    if (r.ok) toast(t('msg.csvSaved'));
  } else {
    Store.downloadCsv(name, text);
    toast(t('msg.csvSaved'));
  }
}

/* ---------- মডাল ---------- */
function closeModal() { $('#overlay').classList.add('hidden'); $('#overlay').innerHTML = ''; document.body.classList.remove('has-modal'); }
function modal({ title, body, saveLabel, onSave, wide, noFooter, onOpen, extraFooter = '' }) {
  const ov = $('#overlay'); ov.oninput = null;
  ov.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog"><header><h2>${esc(title)}</h2><button class="x no-print" data-m="close" aria-label="${esc(t('common.close'))}">×</button></header><div class="body">${body}</div>${noFooter ? '' : `<footer class="no-print">${extraFooter}<button class="btn" data-m="close">${esc(t('common.cancel'))}</button><button class="btn pri" data-m="save">${esc(saveLabel || t('common.save'))}</button></footer>`}</div>`;
  ov.classList.remove('hidden'); document.body.classList.add('has-modal');
  const first = ov.querySelector('input:not([type=hidden]),select'); if (first) first.focus();
  const save = async () => {
    const data = {}; ov.querySelectorAll('[name]').forEach(el => { data[el.name] = el.value; });
    if (onSave && (await onSave(data)) === false) return;
    closeModal();
  };
  ov.onclick = async e => {
    if (e.target === ov || e.target.dataset.m === 'close') return closeModal();
    if (e.target.dataset.m === 'save') return save();
    const a = e.target.closest('[data-act]'); if (a && actions[a.dataset.act]) actions[a.dataset.act](a.dataset);
  };
  if (onOpen) onOpen(ov);
}
function confirmBox(msg, okLabel) {
  return new Promise(res => {
    let done = false;
    modal({ title: t('common.confirm'), body: `<p style="margin:4px 0;line-height:1.7">${msg}</p>`, saveLabel: okLabel || t('common.yesConfirm'), onSave: () => { done = true; res(true); } });
    const ov = $('#overlay'); const prev = ov.onclick;
    ov.onclick = e => { prev(e); if (!done && (e.target === ov || e.target.dataset.m === 'close')) { done = true; res(false); } };
  });
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#overlay').classList.contains('hidden')) closeModal(); });

/* ---------- নেভিগেশন (feature icons: src/assets/icons/svg/) ---------- */
const NAV = [
  ['dashboard', 'analytics', 'nav.dashboard'], ['customers', 'audience', 'nav.customers'], ['tx', 'campaigns', 'nav.tx'],
  ['fund', 'billing', 'nav.fund'], ['reports', 'reports', 'nav.reports'], ['settings', 'settings', 'nav.settings']
];
function renderNav() {
  const html = NAV.map(([k, i, tk]) => `<button class="${view === k ? 'on' : ''}" data-go="${k}"><span class="ic"><img class="nav-ic" src="assets/icons/svg/${i}.svg" alt=""></span><span class="lbl">${esc(t(tk))}</span></button>`).join('');
  $('#nav').innerHTML = html;
  const bn = $('#bottomNav'); if (bn) bn.innerHTML = html;
  $('#title').textContent = t(NAV.find(n => n[0] === view)[2]);
}
function renderLangSwitch() {
  const ls = $('#langSwitch'); if (!ls) return;
  const lang = I18n.getLanguage();
  ls.innerHTML = `<button class="lang-btn ${lang === 'en' ? 'on' : ''}" data-lang="en">EN</button><button class="lang-btn ${lang === 'bn' ? 'on' : ''}" data-lang="bn">বাংলা</button>`;
}
function go(k) { view = k; render(); }
document.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); });

function render() {
  if (!db) return;
  /* Leaving a page hides the margin again (privacy: clients must never see profit). */
  if (view !== lastView) { marginVisible = false; lastView = view; }
  document.documentElement.dataset.theme = db.settings.theme || 'light';
  renderNav();
  renderLangSwitch();
  const v = $('#view'), top = $('#topActions');
  const scroll = v.scrollTop;
  ({ dashboard: viewDashboard, customers: viewCustomers, tx: viewTx, fund: viewFund, reports: viewReports, settings: viewSettings })[view](v, top);
  v.scrollTop = scroll;
  updateSyncPill();
}

/* ---------- ড্যাশবোর্ড ---------- */
function donut(parts) {
  const total = parts.reduce((s, p) => s + p.v, 0);
  if (!total) return '<div class="muted">' + esc(t('common.noData')) + '</div>';
  let acc = 0; const stops = parts.map(p => { const a = acc / total * 100; acc += p.v; return `${p.c} ${a}% ${acc / total * 100}%`; });
  return `<div class="donut"><div style="width:130px;height:130px;border-radius:50%;background:conic-gradient(${stops.join(',')});display:grid;place-items:center"><div style="width:78px;height:78px;border-radius:50%;background:var(--card);display:grid;place-items:center;font-weight:800;font-size:20px">${total}</div></div>
  <div class="list" style="flex:1">${parts.map(p => `<div class="it"><span><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${p.c};margin-right:7px"></i>${p.l}</span><b>${p.v}</b></div>`).join('')}</div></div>`;
}
function viewDashboard(v, top) {
  top.innerHTML = `<button class="btn" data-act="goTx">+ ${esc(t('tx.new'))}</button><button class="btn pri" data-act="newCust">+ ${esc(t('cust.new'))}</button>`;
  const s = db.settings, f = C.fundSummary(db), all = C.profitOf(db, db.tx);
  const sums = db.customers.map(c => ({ c, s: C.customerSummary(db, c) }));
  const dueUsd = sums.reduce((a, x) => a + (x.s.remaining < -C.EPS ? -x.s.remaining : 0), 0);
  const need = Math.max(0, all.dollars - f.loaded);
  const m = C.monthly(db, 6), mx = Math.max(1, ...m.map(x => Math.max(x.paid, x.profit)));
  const st = { Running: 0, Completed: 0, Pending: 0, Due: 0 };
  db.tx.forEach(tx => { const k = C.calcTx(tx); if (k.status === 'Due') st.Due++; else if (tx.status in st) st[tx.status]++; else st.Running++; });
  const dues = sums.filter(x => x.s.remaining < -C.EPS).sort((a, b) => a.s.remaining - b.s.remaining);
  const low = sums.filter(x => x.s.remaining >= -C.EPS && x.s.remaining < s.lowBalanceUsd && x.s.count && x.s.status !== 'Settled');
  const recent = [...db.tx].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 6);
  const empty = !db.customers.length && !db.tx.length;
  v.innerHTML = `
  ${empty ? `<div class="card" style="margin-bottom:14px"><h3>${esc(t('dash.welcome'))}</h3><p class="muted" style="margin-top:0">${esc(t('dash.welcomeDesc'))}</p><div class="row"><button class="btn pri" data-act="importXlsx">${esc(t('dash.importExcel'))}</button><button class="btn" data-act="newCust">+ ${esc(t('cust.new'))}</button><button class="btn" data-act="restoreFile">${esc(t('dash.restoreBackup'))}</button></div></div>` : ''}
  <div class="grid kpis">
    <div class="card kpi indigo"><small>${esc(t('dash.totalCollected'))}</small><b>${bdt(all.paid)}</b><div class="sub">${db.tx.length} ${esc(t('dash.totalCollectedSub'))}</div></div>
    <div class="card kpi"><small>${esc(t('dash.totalReceived'))}</small><b>${usd(all.dollars)}</b><div class="sub">${esc(t('dash.totalReceivedSub'))}</div></div>
    <div class="card kpi"><small>${esc(t('dash.totalUsed'))}</small><b>${usd(all.used)}</b><div class="sub">${esc(t('dash.totalUsedSub'))} ${usd(all.dollars - all.used)}</div></div>
    <div class="card kpi ${dueUsd > C.EPS ? 'bad' : 'ok'}"><small>${esc(t('dash.totalDue'))}</small><b>${usd(dueUsd)}</b><div class="sub">${dues.length} ${esc(t('dash.totalDueSub'))}</div></div>
    <div class="card kpi ok"><div class="kpi-head"><small>${esc(t('dash.margin'))}</small><button class="eye-btn" data-act="toggleMargin" title="${esc(t(marginVisible ? 'dash.hideMargin' : 'dash.showMargin'))}">${marginVisible ? '🙈 ' + esc(t('dash.hideMargin')) : '👁️ ' + esc(t('dash.showMargin'))}</button></div><b class="${marginVisible ? '' : 'masked-val'}">${marginVisible ? bdt(all.margin) : '•••'}</b><div class="sub">${esc(t('dash.marginSub'))} ${marginVisible ? bdt(all.estProfit) : '•••'}</div></div>
  </div>
  <div class="grid two" style="margin-bottom:14px">
    <div class="card"><h3>${esc(t('dash.monthlyTitle'))}</h3>
      <div class="bars">${m.map(x => `<div class="g"><div class="pair"><div class="bar a" title="${esc(t('dash.paid'))} ${bdt(x.paid)}" style="height:${Math.max(2, x.paid / mx * 150)}px"></div>${marginVisible ? `<div class="bar b" title="${esc(t('dash.profit'))} ${bdt(x.profit)}" style="height:${Math.max(2, Math.max(0, x.profit) / mx * 150)}px"></div>` : ''}</div><small>${x.key.slice(5)}/${x.key.slice(2, 4)}</small></div>`).join('')}</div>
      <div class="legend"><span><i style="background:var(--brand)"></i>${esc(t('dash.paid'))}</span>${marginVisible ? `<span><i style="background:#34d399"></i>${esc(t('dash.profit'))}</span>` : ''}</div></div>
    <div class="card"><h3>${esc(t('dash.statusTitle'))}</h3>${donut([{ l: t('dash.statusRunning'), v: st.Running, c: '#12a150' }, { l: t('dash.statusCompleted'), v: st.Completed, c: '#6d63ff' }, { l: t('dash.statusPending'), v: st.Pending, c: '#d98a00' }, { l: t('dash.statusDue'), v: st.Due, c: '#d92d20' }])}</div>
  </div>
  <div class="grid three" style="margin-bottom:14px">
    <div class="card"><h3>${esc(t('dash.rateTitle'))}</h3>
      <div class="form" style="grid-template-columns:1fr 1fr">
        <label>${esc(t('dash.baseRate'))}<input type="number" step="any" id="dBase" value="${s.baseRate}"></label>
        <label>${esc(t('dash.baseMargin'))}<input type="number" step="any" id="dMargin" value="${s.marginPct}"></label>
      </div>
      <div class="row" style="margin-top:12px"><div>${esc(t('dash.custRate'))} <b id="dCust">${bdt(C.customerRate(s))}</b></div><span class="sp"></span><button class="btn pri sm" data-act="saveRate">${esc(t('dash.update'))}</button></div>
      <div class="hint">${t('dash.rateHint')}</div></div>
    <div class="card"><h3>${esc(t('dash.fundTitle'))}</h3>
      <div class="list"><div class="it"><span>${esc(t('dash.fundLoaded'))}</span><b>${usd(f.loaded)}</b></div><div class="it"><span>${esc(t('dash.fundUsed'))}</span><b>${usd(f.used)}</b></div><div class="it"><span>${esc(t('dash.fundRemaining'))}</span><b>${usd(f.remaining)}</b></div>
      <div class="it"><span>${esc(t('dash.fundNeed'))}</span><b class="${need > 0 ? 'neg' : ''}">${usd(need)}</b></div></div>
      <div class="alert ${f.low ? 'bad' : 'ok'}" style="margin-top:10px">${f.low ? esc(t('dash.fundLow')) : esc(t('dash.fundOk'))}</div></div>
    <div class="card"><h3>${esc(t('dash.alertsTitle'))}</h3>
      ${dues.length || low.length ? '' : '<div class="muted">' + esc(t('dash.noAlerts')) + '</div>'}
      <div class="list">${dues.slice(0, 4).map(x => `<div class="it"><span>${esc(x.c.name)}</span><span><b class="neg">${usd(x.s.remaining)}</b> ${x.c.phone ? `<button class="btn wa sm" data-act="wa" data-id="${x.c.id}" data-kind="due">WhatsApp</button>` : ''}</span></div>`).join('')}
      ${low.slice(0, 4).map(x => `<div class="it"><span>${esc(x.c.name)} <small class="muted">${esc(t('dash.lowBalance'))}</small></span><b>${usd(x.s.remaining)}</b></div>`).join('')}</div></div>
  </div>
  <div class="card"><h3>${esc(t('dash.recentTx'))}</h3>${recent.length ? `<div class="tablewrap" style="box-shadow:none"><table><thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('common.name'))}</th><th>${esc(t('common.page'))}</th><th class="r">${esc(t('cust.paid'))}</th><th class="r">${esc(t('tx.dollarsCol'))}</th><th>${esc(t('common.status'))}</th></tr></thead><tbody>${recent.map(tx => { const k = C.calcTx(tx); return `<tr><td>${fdate(tx.date)}</td><td>${esc(custName(tx.customerId))}</td><td>${esc(tx.page)}</td><td class="r">${bdt(k.paid)}</td><td class="r">${usd(k.dollars)}</td><td>${badge(k.status)}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="muted">' + esc(t('dash.noTx')) + '</div>'}</div>`;
  const rec = () => { const b = +$('#dBase').value, m2 = +$('#dMargin').value; $('#dCust').textContent = bdt(m2 < 100 ? b / (1 - m2 / 100) : b); };
  $('#dBase').oninput = rec; $('#dMargin').oninput = rec;
}

/* ---------- কাস্টমার ---------- */
function custRows() {
  const q = ui.cust.q.trim().toLowerCase();
  return db.customers.map(c => ({ c, s: C.customerSummary(db, c) })).filter(x =>
    (!q || [x.c.name, x.c.page, x.c.phone, x.c.code].some(val => String(val || '').toLowerCase().includes(q))) &&
    (!ui.cust.status || x.s.status === ui.cust.status));
}
function custTable() {
  const rows = custRows();
  if (!rows.length) return `<div class="empty">${db.customers.length ? esc(t('cust.emptySearch')) : esc(t('cust.emptyNone'))}</div>`;
  return `<table><thead><tr><th>${esc(t('cust.id'))}</th><th>${esc(t('common.name'))}</th><th>${esc(t('common.page'))}</th><th>${esc(t('common.phone'))}</th><th class="r">${esc(t('cust.txCount'))}</th><th class="r">${esc(t('cust.paid'))}</th><th class="r">${esc(t('cust.received'))}</th><th class="r">${esc(t('cust.used'))}</th><th class="r">${esc(t('cust.remaining'))}</th><th>${esc(t('common.status'))}</th><th></th></tr></thead><tbody>
  ${rows.map(({ c, s }) => `<tr><td>${esc(c.code)}</td><td><b>${esc(c.name)}</b></td><td>${esc(c.page)}</td><td>${esc(c.phone)}</td><td class="r">${s.count}</td><td class="r">${bdt(s.paid)}</td><td class="r">${usd(s.received)}</td><td class="r">${usd(s.used)}</td><td class="r ${negCls(s.remaining)}">${usd(s.remaining)}</td><td>${badge(s.status)}</td>
  <td class="act">${c.phone ? `<button class="btn wa sm" data-act="wa" data-id="${c.id}" title="${esc(t('msg.waTitle'))}">💬</button>` : ''}<button class="btn sm" data-act="profile" data-id="${c.id}">${esc(t('common.view'))}</button><button class="btn sm" data-act="editCust" data-id="${c.id}">✏️</button><button class="btn sm danger" data-act="delCust" data-id="${c.id}">🗑</button></td></tr>`).join('')}</tbody></table>`;
}
function viewCustomers(v, top) {
  top.innerHTML = `<button class="btn" data-act="exportCust">⬇ CSV</button><button class="btn pri" data-act="newCust">+ ${esc(t('cust.new'))}</button>`;
  v.innerHTML = `<div class="toolbar"><input class="search" id="fq" placeholder="${esc(t('cust.searchPh'))}" value="${esc(ui.cust.q)}">
  <select id="fs"><option value="">${esc(t('cust.allStatus'))}</option>${['Active', 'Running with Due', 'Due', 'Pending', 'Settled', 'New'].map(s => `<option value="${s}" ${ui.cust.status === s ? 'selected' : ''}>${esc(t('status.' + s))}</option>`).join('')}</select>
  <span class="muted" id="fc"></span></div><div class="tablewrap" id="tbl">${custTable()}</div>`;
  const upd = () => { $('#tbl').innerHTML = custTable(); $('#fc').textContent = custRows().length + ' ' + t('cust.countSuffix'); };
  $('#fq').oninput = e => { ui.cust.q = e.target.value; upd(); };
  $('#fs').onchange = e => { ui.cust.status = e.target.value; upd(); };
  $('#fc').textContent = custRows().length + ' ' + t('cust.countSuffix');
}
function custForm(c) {
  modal({
    title: c ? t('cust.edit') : t('cust.new'),
    body: `<div class="form"><label class="full">${esc(t('cust.nameLabel'))}<input name="name" value="${esc(c && c.name)}"></label>
      <label class="full">${esc(t('cust.pageLabel'))}<input name="page" value="${esc(c && c.page)}"></label>
      <label>${esc(t('cust.phoneLabel'))}<input name="phone" value="${esc(c && c.phone)}" placeholder="01XXXXXXXXX"></label>
      <label>${esc(t('cust.codeLabel'))}<input name="code" value="${esc(c ? c.code : C.nextCustId(db))}"></label></div>
      <div class="hint">${esc(t('cust.phoneHint'))}</div>`,
    onSave: async d => {
      d.name = d.name.trim(); if (!d.name) { toast(t('cust.needName'), true); return false; }
      const dup = db.customers.find(x => x.name.toLowerCase() === d.name.toLowerCase() && (!c || x.id !== c.id));
      if (dup && !(await confirmBox(`"${esc(d.name)}" ${esc(t('cust.dupConfirm'))}`))) return false;
      if (c) { Object.assign(c, { name: d.name, page: d.page.trim(), phone: d.phone.trim(), code: d.code.trim() || c.code }); await commit(t('cust.updated'), [{ type: 'customers', id: c.id }]); }
      else { const nc = { id: C.uid(), code: d.code.trim() || C.nextCustId(db), name: d.name, page: d.page.trim(), phone: d.phone.trim() }; db.customers.push(nc); await commit(t('cust.added'), [{ type: 'customers', id: nc.id }]); }
    }
  });
}
function profile(id) {
  const c = custById(id); if (!c) return; const s = C.customerSummary(db, c);
  const txs = db.tx.filter(tx => tx.customerId === id).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  modal({
    title: c.name + ' ' + t('profile.titleSuffix'), wide: true, noFooter: true,
    body: `<div class="row" style="justify-content:space-between;margin-bottom:12px"><div><div class="muted">${esc(c.code)} · ${esc(c.page || t('profile.noPage'))} · ${esc(c.phone || t('profile.noPhone'))}</div></div><div class="row no-print">
      ${c.phone ? `<button class="btn wa sm" data-act="wa" data-id="${id}" data-kind="update">${esc(t('profile.updateMsg'))}</button><button class="btn wa sm" data-act="wa" data-id="${id}" data-kind="due">${esc(t('profile.dueMsg'))}</button><button class="btn wa sm" data-act="wa" data-id="${id}" data-kind="paused">${esc(t('profile.pausedMsg'))}</button>` : ''}
      <button class="btn sm" data-act="print">${esc(t('profile.print'))}</button></div></div>
    <div class="grid" style="grid-template-columns:repeat(4,1fr);margin-bottom:14px">
      <div class="card kpi"><small>${esc(t('profile.totalPaid'))}</small><b style="font-size:19px">${bdt(s.paid)}</b></div><div class="card kpi"><small>${esc(t('profile.received'))}</small><b style="font-size:19px">${usd(s.received)}</b></div>
      <div class="card kpi"><small>${esc(t('profile.used'))}</small><b style="font-size:19px">${usd(s.used)}</b></div><div class="card kpi ${s.remaining < -C.EPS ? 'bad' : 'ok'}"><small>${esc(t('profile.remaining'))} (${esc(t('status.' + s.status))})</small><b style="font-size:19px">${usd(s.remaining)}</b>${s.dueBdt ? `<div class="sub">${esc(t('profile.dueBdt'))} ${bdt(s.dueBdt)}</div>` : ''}</div></div>
    ${txs.length ? `<div class="tablewrap" style="box-shadow:none"><table><thead><tr><th>${esc(t('common.date'))}</th><th class="r">${esc(t('cust.paid'))}</th><th class="r">${esc(t('tx.rateCol'))}</th><th class="r">${esc(t('tx.dollarsCol'))}</th><th class="r">${esc(t('tx.usedCol'))}</th><th class="r">${esc(t('tx.leftCol'))}</th><th>${esc(t('common.status'))}</th><th>${esc(t('common.note'))}</th></tr></thead><tbody>${txs.map(tx => { const k = C.calcTx(tx); return `<tr><td>${fdate(tx.date)}</td><td class="r">${bdt(k.paid)}</td><td class="r">${N(k.rate)}</td><td class="r">${usd(k.dollars)}</td><td class="r">${usd(k.used)}</td><td class="r ${negCls(k.remaining)}">${usd(k.remaining)}</td><td>${badge(k.status)}</td><td>${esc(tx.note)}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">' + esc(t('profile.noTx')) + '</div>'}`
  });
}

/* ---------- লেনদেন / ক্যাম্পেইন ---------- */
function txRows() {
  const f = ui.tx, q = f.q.trim().toLowerCase();
  return [...db.tx].filter(tx => {
    const k = C.calcTx(tx);
    return (!q || [custName(tx.customerId), tx.page, tx.note].some(x => String(x || '').toLowerCase().includes(q))) &&
      (!f.cust || tx.customerId === f.cust) && (!f.status || k.status === f.status) &&
      (!f.from || tx.date >= f.from) && (!f.to || tx.date <= f.to);
  }).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}
function txTable() {
  const rows = txRows();
  if (!rows.length) return `<div class="empty">${db.tx.length ? esc(t('tx.emptySearch')) : esc(t('tx.emptyNone'))}</div>`;
  const tot = rows.reduce((a, tx) => { const k = C.calcTx(tx); a.p += k.paid; a.m += k.marginCost; a.d += k.dollars; a.u += k.used; return a; }, { p: 0, m: 0, d: 0, u: 0 });
  return `<table><thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('common.name'))}</th><th>${esc(t('common.page'))}</th><th class="r">${esc(t('cust.paid'))}</th><th class="r">${esc(t('tx.marginCol'))}</th><th class="r">${esc(t('tx.rateCol'))}</th><th class="r">${esc(t('tx.dollarsCol'))}</th><th class="r">${esc(t('tx.usedCol'))}</th><th class="r">${esc(t('tx.leftCol'))}</th><th>${esc(t('common.status'))}</th><th>${esc(t('common.note'))}</th><th></th></tr></thead><tbody>
  ${rows.map(tx => { const k = C.calcTx(tx); return `<tr><td>${fdate(tx.date)}</td><td><b>${esc(custName(tx.customerId))}</b></td><td>${esc(tx.page)}</td><td class="r">${bdt(k.paid)}</td><td class="r">${bdt(k.marginCost)} <small class="muted">(${N(tx.marginPct)}%)</small></td><td class="r">${N(k.rate)}</td><td class="r">${usd(k.dollars)}</td><td class="r">${usd(k.used)}</td><td class="r ${negCls(k.remaining)}">${usd(k.remaining)}</td><td>${badge(k.status)}</td><td>${esc(tx.note)}</td>
  <td class="act"><button class="btn sm" data-act="addUse" data-id="${tx.id}" title="${esc(t('tx.addSpendTitle'))}">${esc(t('tx.addSpend'))}</button><button class="btn sm" data-act="editTx" data-id="${tx.id}">✏️</button><button class="btn sm danger" data-act="delTx" data-id="${tx.id}">🗑</button></td></tr>`; }).join('')}
  <tr style="font-weight:800;background:rgba(79,70,229,.06)"><td colspan="3">${esc(t('tx.totalRow'))} (${rows.length})</td><td class="r">${bdt(tot.p)}</td><td class="r">${bdt(tot.m)}</td><td></td><td class="r">${usd(tot.d)}</td><td class="r">${usd(tot.u)}</td><td class="r">${usd(tot.d - tot.u)}</td><td colspan="3"></td></tr></tbody></table>`;
}
function viewTx(v, top) {
  top.innerHTML = `<button class="btn" data-act="exportTx">⬇ CSV</button><button class="btn pri" data-act="newTx">+ ${esc(t('tx.new'))}</button>`;
  const f = ui.tx;
  v.innerHTML = `<div class="toolbar"><input class="search" id="tq" placeholder="${esc(t('tx.searchPh'))}" value="${esc(f.q)}">
  <select id="tc"><option value="">${esc(t('tx.allCust'))}</option>${db.customers.map(c => `<option value="${c.id}" ${f.cust === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
  <select id="ts"><option value="">${esc(t('tx.allStatus'))}</option>${['Active', 'Completed', 'Pending', 'Due'].map(s => `<option value="${s}" ${f.status === s ? 'selected' : ''}>${esc(t('status.' + s))}</option>`).join('')}</select>
  <label class="muted">${esc(t('common.from'))} <input type="date" id="tf" value="${f.from}"></label><label class="muted">${esc(t('common.to'))} <input type="date" id="tt" value="${f.to}"></label></div>
  <div class="tablewrap" id="tbl">${txTable()}</div>`;
  const upd = () => { $('#tbl').innerHTML = txTable(); };
  $('#tq').oninput = e => { f.q = e.target.value; upd(); };
  $('#tc').onchange = e => { f.cust = e.target.value; upd(); };
  $('#ts').onchange = e => { f.status = e.target.value; upd(); };
  $('#tf').onchange = e => { f.from = e.target.value; upd(); };
  $('#tt').onchange = e => { f.to = e.target.value; upd(); };
}
function txForm(tx) {
  if (!db.customers.length) { toast(t('tx.needCustomer'), true); return; }
  const s = db.settings;
  const v = tx || { date: C.todayISO(), customerId: db.customers[0].id, page: db.customers[0].page, paid: '', rate: s.baseRate, marginPct: s.marginPct, used: 0, status: 'Running', note: '' };
  modal({
    title: tx ? t('tx.edit') : t('tx.new'), wide: true,
    body: `<div class="form"><label>${esc(t('tx.dateLabel'))}<input type="date" name="date" value="${v.date}"></label>
      <label>${esc(t('tx.custLabel'))}<select name="customerId">${db.customers.map(c => `<option value="${c.id}" ${c.id === v.customerId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label>${esc(t('tx.pageLabel'))}<input name="page" value="${esc(v.page)}"></label>
      <label>${esc(t('tx.paidLabel'))}<input type="number" step="any" name="paid" value="${v.paid}"></label>
      <label>${esc(t('tx.rateLabel'))}<input type="number" step="any" name="rate" value="${v.rate}"></label>
      <label>${esc(t('tx.marginLabel'))}<input type="number" step="any" name="marginPct" value="${v.marginPct}"></label>
      <label>${esc(t('tx.usedLabel'))}<input type="number" step="any" name="used" value="${v.used}"></label>
      <label>${esc(t('tx.statusLabel'))}<select name="status">${['Running', 'Completed', 'Pending', 'Due'].map(x => `<option value="${x}" ${x === v.status ? 'selected' : ''}>${esc(t('status.' + x))}</option>`).join('')}</select></label>
      <label class="full">${esc(t('tx.noteLabel'))}<input name="note" value="${esc(v.note)}"></label>
      <div class="full preview" id="pv"></div></div>`,
    onOpen: ov => {
      const g = n => ov.querySelector(`[name=${n}]`);
      const pv = () => {
        const k = C.calcTx({ paid: g('paid').value, rate: g('rate').value, marginPct: g('marginPct').value, used: g('used').value });
        ov.querySelector('#pv').innerHTML = `<div><small>${esc(t('tx.previewMargin'))}</small><b>${bdt(k.marginCost)}</b></div><div><small>${esc(t('tx.previewNet'))}</small><b>${bdt(k.net)}</b></div><div><small>${esc(t('tx.previewDollars'))}</small><b>${usd(k.dollars)}</b></div><div><small>${esc(t('tx.previewPerDollar'))}</small><b>${bdt(k.perDollarCommission)}</b></div>`;
      };
      ov.oninput = pv; pv();
      g('customerId').onchange = e => { const c = custById(e.target.value); if (c) g('page').value = c.page || ''; };
    },
    onSave: async d => {
      if (!(+d.paid > 0)) { toast(t('tx.invalidPaid'), true); return false; }
      if (!(+d.rate > 0)) { toast(t('tx.invalidRate'), true); return false; }
      if (!d.date) { toast(t('tx.invalidDate'), true); return false; }
      const rec = { date: d.date, customerId: d.customerId, page: d.page.trim(), paid: +d.paid, rate: +d.rate, marginPct: +d.marginPct || 0, used: +d.used || 0, status: d.status, note: d.note.trim() };
      if (tx) { Object.assign(tx, rec); await commit(t('tx.updated'), [{ type: 'tx', id: tx.id }]); }
      else { const nt = { id: C.uid(), ...rec }; db.tx.push(nt); await commit(t('tx.added'), [{ type: 'tx', id: nt.id }]); }
    }
  });
}
function addUse(id) {
  const tx = db.tx.find(x => x.id === id); if (!tx) return; const k = C.calcTx(tx);
  modal({
    title: t('tx.addSpendTitle'), saveLabel: t('tx.addSpendBtn'),
    body: `<p class="muted" style="margin-top:0">${esc(custName(tx.customerId))} — ${esc(t('tx.spentSoFar'))} ${usd(k.used)}, ${esc(t('tx.left'))} ${usd(k.remaining)}</p><div class="form"><label class="full">${esc(t('tx.addSpendLabel'))}<input type="number" step="any" name="amt" placeholder="3.50"></label></div>`,
    onSave: async d => { const a = +d.amt; if (!(a > 0)) { toast(t('tx.invalidSpend'), true); return false; } tx.used = (+tx.used || 0) + a; await commit(t('tx.addedSpend'), [{ type: 'tx', id: tx.id }]); }
  });
}

/* ---------- অ্যাড ফান্ড ---------- */
function viewFund(v, top) {
  top.innerHTML = `<button class="btn" data-act="exportFund">⬇ CSV</button><button class="btn pri" data-act="newFund">+ ${esc(t('fund.new'))}</button>`;
  const f = C.fundSummary(db);
  const rows = [...db.fund].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  v.innerHTML = `<div class="grid kpis">
    <div class="card kpi"><small>${esc(t('fund.totalLoaded'))}</small><b>${usd(f.loaded)}</b><div class="sub">${esc(t('fund.totalCost'))} ${bdt(f.cost)}</div></div>
    <div class="card kpi"><small>${esc(t('fund.totalUsed'))}</small><b>${usd(f.used)}</b></div>
    <div class="card kpi ${f.low ? 'bad' : 'ok'}"><small>${esc(t('fund.remaining'))}</small><b>${usd(f.remaining)}</b></div>
    <div class="card kpi"><small>${esc(t('fund.avgRate'))}</small><b>${bdt(f.avgRate)}</b><div class="sub">${esc(t('fund.avgRateSub'))}</div></div>
    <div class="card kpi"><small>${esc(t('fund.status'))}</small><div class="alert ${f.low ? 'bad' : 'ok'}" style="margin-top:6px">${f.low ? esc(t('fund.low')) : esc(t('fund.ok'))}</div><div class="sub">${esc(t('fund.limitLabel'))} ${usd(db.settings.lowFundUsd)}</div></div></div>
  <div class="tablewrap">${rows.length ? `<table><thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('fund.source'))}</th><th class="r">${esc(t('tx.rateCol'))} ৳</th><th class="r">${esc(t('fund.totalLoaded'))} $</th><th class="r">${esc(t('fund.totalCost'))}</th><th>${esc(t('common.note'))}</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td>${fdate(r.date)}</td><td>${esc(r.source)}</td><td class="r">${N(r.rate)}</td><td class="r">${usd(r.usd)}</td><td class="r">${bdt(r.rate * r.usd)}</td><td>${esc(r.note)}</td><td class="act"><button class="btn sm" data-act="editFund" data-id="${r.id}">✏️</button><button class="btn sm danger" data-act="delFund" data-id="${r.id}">🗑</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">' + esc(t('fund.empty')) + '</div>'}</div>`;
}
function fundForm(r) {
  const v = r || { date: C.todayISO(), source: 'Bkash', rate: '', usd: '', note: '' };
  modal({
    title: r ? t('fund.edit') : t('fund.new'),
    body: `<div class="form"><label>${esc(t('common.date'))}<input type="date" name="date" value="${v.date}"></label>
    <label>${esc(t('fund.source'))}<input name="source" list="srcs" value="${esc(v.source)}"><datalist id="srcs"><option>Bkash<option>Nagad<option>Bank<option>Cash<option>Card<option>Binance</datalist></label>
    <label>${esc(t('tx.rateLabel'))}<input type="number" step="any" name="rate" value="${v.rate}"></label>
    <label>${esc(t('fund.totalLoaded'))} ($)<input type="number" step="any" name="usd" value="${v.usd}"></label>
    <label class="full">${esc(t('common.note'))}<input name="note" value="${esc(v.note)}"></label>
    <div class="full preview" style="grid-template-columns:1fr"><div><small>${esc(t('fund.costLabel'))}</small><b id="ft">৳0</b></div></div></div>`,
    onOpen: ov => { const u = () => { ov.querySelector('#ft').textContent = bdt((+ov.querySelector('[name=rate]').value || 0) * (+ov.querySelector('[name=usd]').value || 0)); }; ov.oninput = u; u(); },
    onSave: async d => {
      if (!(+d.rate > 0) || !(+d.usd > 0)) { toast(t('fund.invalid'), true); return false; }
      const rec = { date: d.date || C.todayISO(), source: d.source.trim(), rate: +d.rate, usd: +d.usd, note: d.note.trim() };
      if (r) { Object.assign(r, rec); await commit(t('fund.saved'), [{ type: 'fund', id: r.id }]); }
      else { const nf = { id: C.uid(), ...rec }; db.fund.push(nf); await commit(t('fund.saved'), [{ type: 'fund', id: nf.id }]); }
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
  top.innerHTML = `<button class="btn" data-act="exportRep">⬇ ${esc(t('rep.title'))} CSV</button>`;
  const [from, to] = repRange();
  const txs = db.tx.filter(tx => tx.date >= from && tx.date <= to);
  const funds = db.fund.filter(f => f.date >= from && f.date <= to);
  const P = C.profitOf(db, txs);
  const byC = db.customers.map(c => { const l = txs.filter(tx => tx.customerId === c.id); return { c, n: l.length, ...C.profitOf(db, l) }; }).filter(x => x.n).sort((a, b) => b.paid - a.paid);
  const months = {}; db.tx.forEach(tx => { const k = (tx.date || '').slice(0, 7); (months[k] = months[k] || []).push(tx); });
  const mrows = Object.keys(months).sort().reverse().map(k => ({ k, n: months[k].length, ...C.profitOf(db, months[k]) }));
  v.innerHTML = `<div class="toolbar"><select id="rp"><option value="month">${esc(t('rep.presetMonth'))}</option><option value="last">${esc(t('rep.presetLast'))}</option><option value="30">${esc(t('rep.preset30'))}</option><option value="all">${esc(t('rep.presetAll'))}</option><option value="custom">${esc(t('rep.presetCustom'))}</option></select>
  <span id="rc" class="row ${ui.rep.preset === 'custom' ? '' : 'hidden'}"><input type="date" id="rf" value="${ui.rep.from}"> — <input type="date" id="rt" value="${ui.rep.to}"></span></div>
  <div class="grid kpis"><div class="card kpi indigo"><small>${esc(t('rep.totalCollected'))}</small><b>${bdt(P.paid)}</b><div class="sub">${txs.length} ${esc(t('dash.totalCollectedSub'))}</div></div>
  <div class="card kpi ok"><small>${esc(t('rep.margin'))}</small><b>${bdt(P.margin)}</b></div>
  <div class="card kpi"><small>${esc(t('rep.dollarsGiven'))}</small><b>${usd(P.dollars)}</b><div class="sub">${esc(t('rep.estCost'))} ${bdt(P.estCost)}</div></div>
  <div class="card kpi ${P.estProfit >= 0 ? 'ok' : 'bad'}"><small>${esc(t('rep.estProfit'))}</small><b>${bdt(P.estProfit)}</b><div class="sub">${esc(t('rep.avgRate'))} ${N(P.avgRate)}</div></div>
  <div class="card kpi"><small>${esc(t('rep.fundLoadedPeriod'))}</small><b>${usd(funds.reduce((s, f) => s + f.usd, 0))}</b></div></div>
  <div class="note" style="margin-bottom:14px">${t('rep.profitNote')}</div>
  <div class="grid two"><div><div class="sect">${esc(t('rep.byCustomer'))}</div><div class="tablewrap">${byC.length ? `<table><thead><tr><th>${esc(t('common.name'))}</th><th class="r">${esc(t('rep.txCol'))}</th><th class="r">${esc(t('rep.collectedCol'))}</th><th class="r">${esc(t('rep.marginCol'))}</th><th class="r">${esc(t('rep.profitCol'))}</th></tr></thead><tbody>${byC.map(x => `<tr><td>${esc(x.c.name)}</td><td class="r">${x.n}</td><td class="r">${bdt(x.paid)}</td><td class="r">${bdt(x.margin)}</td><td class="r">${bdt(x.estProfit)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">' + esc(t('rep.empty')) + '</div>'}</div></div>
  <div><div class="sect">${esc(t('rep.byMonth'))}</div><div class="tablewrap">${mrows.length ? `<table><thead><tr><th>${esc(t('rep.monthCol'))}</th><th class="r">${esc(t('rep.txCol'))}</th><th class="r">${esc(t('rep.collectedCol'))}</th><th class="r">${esc(t('rep.profitCol'))}</th></tr></thead><tbody>${mrows.map(x => `<tr><td>${x.k.slice(5)}/${x.k.slice(0, 4)}</td><td class="r">${x.n}</td><td class="r">${bdt(x.paid)}</td><td class="r">${bdt(x.estProfit)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">' + esc(t('rep.noData')) + '</div>'}</div></div></div>`;
  $('#rp').value = ui.rep.preset;
  $('#rp').onchange = e => { ui.rep.preset = e.target.value; render(); };
  const rf = $('#rf'), rt = $('#rt'); if (rf) { rf.onchange = e => { ui.rep.from = e.target.value; render(); }; rt.onchange = e => { ui.rep.to = e.target.value; render(); }; }
  viewReports.rows = { byC, mrows };
}

/* ---------- সেটিংস ও ব্যাকআপ ---------- */
async function viewSettings(v, top) {
  top.innerHTML = '';
  const s = db.settings;
  const st = Sync.getStatus(db, syncAdapter, syncing, lastSyncError);
  const lang = I18n.getLanguage();
  v.innerHTML = `<div class="grid two eq">
  <div class="card"><h3>${esc(t('set.langTitle'))}</h3>
    <p class="muted" style="margin-top:0;line-height:1.7">${esc(t('set.langDesc'))}</p>
    <div class="row"><button class="btn ${lang === 'en' ? 'pri' : ''}" data-act="setLang" data-lang="en">English</button><button class="btn ${lang === 'bn' ? 'pri' : ''}" data-act="setLang" data-lang="bn">বাংলা</button></div>
    <div class="sect">${esc(t('set.syncTitle'))}</div>
    <p class="muted" style="margin-top:0;line-height:1.7">${esc(t('sync.desc'))}</p>
    <div class="list">
      <div class="it"><span>${esc(t('sync.title'))}</span><b>${esc(syncStatusText())}</b></div>
      <div class="it"><span>${esc(t('sync.device'))}</span><b>${esc(s.deviceName || ((db.syncMeta || {}).deviceId || ''))}</b></div>
      <div class="it"><span>${esc(t('sync.lastSynced'))}</span><b>${st.lastSyncAt ? new Date(st.lastSyncAt).toLocaleString() : esc(t('sync.never'))}</b></div>
    </div>
    <div class="row" style="margin-top:12px"><button class="btn pri sm" data-act="syncNow">🔄 ${esc(t('sync.syncNow'))}</button></div>
    <p class="hint">${syncKind === 'github' ? esc(t('sync.cloudOnGithub')) : syncAdapter ? esc(t('sync.cloudOn')) : esc(t('sync.cloudHint'))}</p>
    <div class="sect">${esc(t('auth.title'))}</div>
    <p class="muted" style="margin-top:0;line-height:1.7">${esc(t('auth.desc'))}</p>
    ${authUser ? `<div class="list"><div class="it"><span>${esc(t('auth.loggedInAs'))}</span><b>${esc(authUser.email)}</b></div></div>
    <div class="row" style="margin-top:10px"><button class="btn danger sm" data-act="authLogout">${esc(t('auth.logout'))}</button></div>`
    : `<div class="form">
      <label>${esc(t('auth.email'))}<input type="email" id="authEmail" value="" autocomplete="off"></label>
      <label>${esc(t('auth.password'))}<input type="password" id="authPass" value="" autocomplete="off"></label>
    </div>
    <div class="row" style="margin-top:10px"><button class="btn pri sm" data-act="authRegister">${esc(t('auth.register'))}</button><button class="btn sm" data-act="authLogin">${esc(t('auth.login'))}</button><button class="btn sm" data-act="authForgot">${esc(t('auth.forgot'))}</button></div>`}
    <div class="hint" id="authStatus" style="margin-top:8px">${authUser ? esc(t('auth.loggedIn')) : esc(t('auth.notLoggedIn'))}</div>
    <div class="sect">${esc(t('gh.title'))}</div>
    <p class="muted" style="margin-top:0;line-height:1.7">${esc(t('gh.desc'))}</p>
    <div class="form">
      <label>${esc(t('gh.owner'))}<input id="ghOwner" value="${esc((githubConfig || {}).owner || '')}" autocomplete="off"></label>
      <label>${esc(t('gh.repo'))}<input id="ghRepo" value="${esc((githubConfig || {}).repo || '')}" autocomplete="off"></label>
      <label class="full">${esc(t('gh.token'))}<input type="password" id="ghToken" value="${esc((githubConfig || {}).token || '')}" autocomplete="off"></label>
    </div>
    <p class="hint">${esc(t('gh.tokenHint'))}</p>
    <div class="row" style="margin-top:10px"><button class="btn sm" data-act="testGithub">${esc(t('gh.test'))}</button><button class="btn pri sm" data-act="saveGithub">${esc(t('gh.save'))}</button></div>
    <div class="hint" id="ghStatus" style="margin-top:8px">${esc(t('gh.howto'))}</div>
    <div class="form" style="margin-top:10px"><label class="full">${esc(t('set.deviceLabel'))}<input id="sDevice" value="${esc(s.deviceName || '')}" placeholder="e.g. My PC / আমার ফোন"></label></div>
    <div class="row" style="margin-top:10px"><span class="sp"></span><button class="btn sm" data-act="saveDeviceName">${esc(t('common.save'))}</button></div>
  </div>
  <div class="card"><h3>${esc(t('set.backupTitle'))}</h3>
    <p class="muted" style="margin-top:0;line-height:1.7">${t('set.backupDesc')}</p>
    <div class="row"><button class="btn pri" data-act="backup">${esc(t('set.backupBtn'))}</button><button class="btn" data-act="restoreFile">${esc(t('set.restoreBtn'))}</button></div>
    <div class="sect">${esc(t('set.autoTitle'))}</div>
    <p class="hint" style="margin-top:0">${t('set.autoDesc')}</p>
    <div class="row"><button class="btn sm" data-act="openBackups">${esc(t('set.autoFolder'))}</button></div>
    <div id="bl" class="list" style="margin-top:10px"><span class="muted">${esc(t('common.loading'))}</span></div></div></div>
  <div class="grid two eq" style="margin-top:14px">
  <div class="card"><h3>${esc(t('set.generalTitle'))}</h3>
    <div class="form"><label>${esc(t('dash.baseRate'))}<input type="number" step="any" id="sBase" value="${s.baseRate}"></label>
    <label>${esc(t('dash.baseMargin'))}<input type="number" step="any" id="sMargin" value="${s.marginPct}"></label>
    <label>${esc(t('set.lowFundLabel'))}<input type="number" step="any" id="sLow" value="${s.lowFundUsd}"></label>
    <label>${esc(t('set.lowBalLabel'))}<input type="number" step="any" id="sLowB" value="${s.lowBalanceUsd}"></label>
    <label>${esc(t('set.ownerLabel'))}<input id="sOwner" value="${esc(s.ownerName)}"></label>
    <label>${esc(t('set.themeLabel'))}<select id="sTheme"><option value="light" ${s.theme !== 'dark' ? 'selected' : ''}>${esc(t('set.themeLight'))}</option><option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>${esc(t('set.themeDark'))}</option></select></label></div>
    <div class="row" style="margin-top:12px"><span class="sp"></span><button class="btn pri" data-act="saveSettings">${esc(t('set.saveSettings'))}</button></div></div>
  <div class="card"><h3>${esc(t('set.importTitle'))}</h3><p class="muted" style="margin-top:0;line-height:1.7">${t('set.importDesc')}</p><button class="btn" data-act="importXlsx">${esc(t('set.importBtn'))}</button>${isElectron() ? '' : `<p class="hint">${esc(t('set.importMobileNote'))}</p>`}</div></div>
  <div class="card" style="margin-top:14px"><h3>${esc(t('set.tplTitle'))}</h3>
    <div class="hint" style="margin:-6px 0 10px">${esc(t('set.tplHint'))}</div>
    <div class="form"><label class="full">${esc(t('set.tplUpdate'))}<textarea id="tUp">${esc(s.templates.update)}</textarea></label>
    <label class="full">${esc(t('set.tplDue'))}<textarea id="tDue">${esc(s.templates.due)}</textarea></label>
    <label class="full">${esc(t('set.tplPaused'))}<textarea id="tPa">${esc(s.templates.paused)}</textarea></label></div>
    <div class="row" style="margin-top:10px"><button class="btn sm" data-act="resetTpl">${esc(t('set.resetTpl'))}</button><span class="sp"></span><button class="btn pri" data-act="saveSettings">${esc(t('common.save'))}</button></div></div>
  <div class="grid two eq" style="margin-top:14px">
    <div class="card"><h3>${esc(t('set.dataTitle'))}</h3><p class="muted" style="margin-top:0;line-height:1.8">${t('set.dataDesc')}<br><span style="font-size:12.5px;word-break:break-all">${esc(t('set.dataPath'))} ${esc(meta.dataPath || '')}</span></p>
    <div class="row"><button class="btn danger sm" data-act="resetAll">${esc(t('set.deleteAll'))}</button></div></div>
    <div class="card"><h3>ℹ️ ${esc(t('app.name'))}</h3><div class="about-logo"><img src="assets/cas/CAS-Primary-Horizontal-1200x617.png" alt="CAS — Campaign Management Software by Digi Bhai"></div><p class="muted" style="margin-top:0;line-height:1.8">${esc(t('app.full'))}<br>${esc(t('app.version'))} 2.1.2<br>${esc(t('sync.device'))}: ${esc((db.syncMeta || {}).deviceId || '')}</p></div>
    <div class="card"><h3>${esc(t('diag.title'))}</h3><p class="muted" style="margin-top:0;line-height:1.8" id="diagLine">${esc(diagLineText())}</p>
    <div class="row"><button class="btn sm" data-act="testSave">${esc(t('diag.testSave'))}</button></div></div></div>`;
  if (isElectron()) {
    try {
      const list = await window.api.listBackups();
      const el = $('#bl'); if (!el) return;
      el.innerHTML = list.length ? list.slice(0, 6).map(b => `<div class="it"><span>${esc(b.name)}<br><small class="muted">${new Date(b.mtime).toLocaleString()} · ${N(b.size / 1024, 0)} KB</small></span><button class="btn sm" data-act="restoreAuto" data-f="${esc(b.path)}">${esc(t('msg.restoreBtn'))}</button></div>`).join('') : '<span class="muted">' + esc(t('set.noBackups')) + '</span>';
    } catch (e) { /* ignore */ }
  } else {
    const el = $('#bl'); if (el) el.innerHTML = '<span class="muted">' + esc(t('sync.cloudOff')) + ' — ' + esc(t('set.backupDesc')) + '</span>';
  }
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
  if (sum !== o.checksum && !String(o.checksum || '').startsWith('fallback-')) throw new Error(t('msg.checksumFail'));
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
  const when = res.createdAt ? new Date(res.createdAt).toLocaleString() : '';
  if (!(await confirmBox(`${esc(label)} ${esc(t('msg.restoreConfirm'))}<br><b>${nc}</b> ${esc(t('msg.customersN'))}, <b>${nt}</b> ${esc(t('msg.txN'))}, <b>${nf}</b> ${esc(t('msg.fundN'))}${when ? `<br><small>${esc(t('msg.backupAt'))} ${esc(when)}</small>` : ''}<br><br>${esc(t('msg.restoreReplace'))}`, t('msg.restoreBtn')))) return;
  if (isElectron()) await window.api.safetyBackup();
  db = C.ensure(d);
  Store.ensureSyncMeta(db);
  await commit(t('msg.restoreDone'));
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
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `Campaign-Management-Software-Backup_${stamp}.itcb`;
  Store.downloadBackup(await makeEnvelopeWeb(db), filename);
  toast(t('msg.backupSaved') + filename);
}
function webReadLegacy(XLSX, file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const wb = XLSX.read(new Uint8Array(reader.result), { type: 'array', cellDates: false });
        const rowsOf = (key, idx) => {
          const name = wb.SheetNames.find(n => n.includes(key)) || wb.SheetNames[idx];
          if (!name) return [];
          const ws = wb.Sheets[name];
          if (!ws['!ref']) return [];
          return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
        };
        resolve({ dashboard: rowsOf('ড্যাশ', 0), customers: rowsOf('কাস্টমার', 1), tracker: rowsOf('ট্র্যাকার', 2), fund: rowsOf('ফান্ড', 3) });
      } catch (e) { reject(e); }
    };
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsArrayBuffer(file);
  });
}
async function loadXlsxLib() {
  if (window.XLSX) return window.XLSX;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    s.onload = resolve; s.onerror = () => reject(new Error('SheetJS CDN load failed'));
    document.head.appendChild(s);
  });
  return window.XLSX;
}
async function doImport() {
  let sheets;
  if (isElectron()) {
    const r = await window.api.importXlsx();
    if (r.canceled) return; if (r.error) return toast(r.error, true);
    sheets = r.sheets;
  } else {
    const file = await pickFile('.xlsx,.xlsm');
    if (!file) return;
    try {
      const XLSX = await loadXlsxLib();
      sheets = await webReadLegacy(XLSX, file);
    } catch (e) { return toast(t('msg.xlsxFail') + e.message, true); }
  }
  const parsed = C.parseLegacy(sheets);
  if (!parsed.customers.length && !parsed.tx.length && !parsed.fund.length) return toast(t('msg.importNoData'), true);
  const hasData = db.customers.length || db.tx.length || db.fund.length;
  modal({
    title: t('msg.importPreview'), saveLabel: t('msg.importDone'),
    body: `<p style="margin-top:0">${esc(t('msg.importFound'))} <b>${parsed.customers.length}</b> ${esc(t('msg.customersN'))}, <b>${parsed.tx.length}</b> ${esc(t('msg.txN'))}, <b>${parsed.fund.length}</b> ${esc(t('msg.fundN'))}।${parsed.settings.baseRate ? `<br>${esc(t('dash.baseRate'))} ${parsed.settings.baseRate}, ${esc(t('dash.baseMargin'))} ${parsed.settings.marginPct}%` : ''}</p>
    ${parsed.warnings.length ? `<div class="note" style="margin-bottom:10px">${parsed.warnings.map(esc).join('<br>')}</div>` : ''}
    ${hasData ? `<div class="form"><label class="full">${esc(t('msg.importHow'))}<select name="mode"><option value="merge">${esc(t('msg.merge'))}</option><option value="replace">${esc(t('msg.replace'))}</option></select></label></div>` : '<input type="hidden" name="mode" value="replace">'}`,
    onSave: async d => {
      if (isElectron()) await window.api.safetyBackup();
      db = C.mergeImport(db, parsed, d.mode);
      Store.ensureSyncMeta(db);
      if (d.mode === 'merge') { delete parsed.settings.baseRate; }
      else Object.assign(db.settings, parsed.settings);
      const changed = [...db.customers.map(c => ({ type: 'customers', id: c.id })), ...db.tx.map(x => ({ type: 'tx', id: x.id })), ...db.fund.map(f => ({ type: 'fund', id: f.id }))];
      await commit(t('msg.importDone'), changed);
    }
  });
}

/* ---------- অ্যাকশন হ্যান্ডলার ---------- */
const actions = {
  goTx: () => { view = 'tx'; render(); },
  toggleMargin: () => { marginVisible = !marginVisible; render(); },
  newCust: () => custForm(null),
  editCust: d => custForm(custById(d.id)),
  profile: d => profile(d.id),
  delCust: async d => {
    const c = custById(d.id); const n = db.tx.filter(tx => tx.customerId === d.id).length;
    if (n) return toast(`${c.name} (${n}) — ${t('cust.delBlocked')}`, true);
    if (await confirmBox(`"${esc(c.name)}" ${esc(t('cust.delConfirm'))}`)) {
      db.customers = db.customers.filter(x => x.id !== d.id);
      Sync.markDeleted(db, 'customers', d.id);
      commit(t('cust.deleted'));
    }
  },
  wa: d => {
    const c = custById(d.id); const url = C.waLink(db, c, d.kind || '');
    if (!url) return toast(t('cust.noPhone'), true);
    if (isElectron()) window.api.openWhatsApp(url);
    else window.open(url, '_blank');
  },
  newTx: () => txForm(null), editTx: d => txForm(db.tx.find(tx => tx.id === d.id)), addUse: d => addUse(d.id),
  delTx: async d => { if (await confirmBox(esc(t('tx.delConfirm')))) { db.tx = db.tx.filter(tx => tx.id !== d.id); Sync.markDeleted(db, 'tx', d.id); commit(t('tx.deleted')); } },
  newFund: () => fundForm(null), editFund: d => fundForm(db.fund.find(f => f.id === d.id)),
  delFund: async d => { if (await confirmBox(esc(t('fund.delConfirm')))) { db.fund = db.fund.filter(f => f.id !== d.id); Sync.markDeleted(db, 'fund', d.id); commit(t('fund.deleted')); } },
  saveRate: () => {
    const b = +$('#dBase').value, m = +$('#dMargin').value;
    if (!(b > 0) || m < 0 || m >= 100) return toast(t('set.invalidRate'), true);
    db.settings.baseRate = b; db.settings.marginPct = m; commit(t('msg.rateUpdated'));
  },
  saveSettings: () => {
    const s = db.settings, b = +$('#sBase').value, m = +$('#sMargin').value;
    if (!(b > 0) || m < 0 || m >= 100) return toast(t('set.invalidRate'), true);
    Object.assign(s, { baseRate: b, marginPct: m, lowFundUsd: +$('#sLow').value || 0, lowBalanceUsd: +$('#sLowB').value || 0, ownerName: $('#sOwner').value.trim(), theme: $('#sTheme').value });
    s.templates = { update: $('#tUp').value, due: $('#tDue').value, paused: $('#tPa').value };
    commit(t('set.savedSettings'));
  },
  saveDeviceName: () => { db.settings.deviceName = $('#sDevice').value.trim(); commit(t('set.savedSettings')); },
  setLang: async d => { applyLanguage(d.lang); await Store.save(db); render(); },
  syncNow: () => trySync(true),
  testGithub: async () => {
    const cfg = { owner: $('#ghOwner').value.trim(), repo: $('#ghRepo').value.trim(), token: $('#ghToken').value.trim() };
    const line = $('#ghStatus');
    if (!GithubSync) { if (line) line.textContent = t('gh.testFail') + 'GitHub adapter missing.'; return; }
    if (line) line.textContent = t('sync.trying');
    const r = await GithubSync.testConnection(cfg);
    if (line) line.textContent = (r.ok ? t('gh.testOk') : t('gh.testFail')) + r.message;
    toast((r.ok ? t('gh.testOk') : t('gh.testFail')) + r.message, !r.ok);
  },
  saveGithub: async () => {
    const cfg = { owner: $('#ghOwner').value.trim(), repo: $('#ghRepo').value.trim(), token: $('#ghToken').value.trim() };
    if (!cfg.owner || !cfg.repo || !cfg.token) return toast(t('gh.needAll'), true);
    try {
      await saveGithubConfig(cfg);
      setupGithubAdapter();
      updateSyncPill();
      toast(t('gh.saved'));
      scheduleSync();
      render();
    } catch (e) { toast(t('gh.testFail') + e.message, true); }
  },
  authRegister: async () => {
    if (!FirebaseSync || !FirebaseSync.isConfigured()) return toast(t('auth.notConfigured'), true);
    const email = $('#authEmail').value.trim(), pass = $('#authPass').value;
    const line = $('#authStatus');
    try {
      const u = await FirebaseSync.register(email, pass);
      authUser = u;
      if (line) line.textContent = t('auth.registered');
      toast(t('auth.registered'));
      render();
    } catch (e) {
      const key = e.code === 'auth/validation' ? e.message : FirebaseSync.authErrorKey(e.code || '');
      const msg = t(key);
      if (line) line.textContent = msg;
      toast(msg, true);
    }
  },
  authLogin: async () => {
    if (!FirebaseSync || !FirebaseSync.isConfigured()) return toast(t('auth.notConfigured'), true);
    const email = $('#authEmail').value.trim(), pass = $('#authPass').value;
    const line = $('#authStatus');
    try {
      const u = await FirebaseSync.login(email, pass);
      authUser = u;
      if (line) line.textContent = t('auth.loggedIn');
      toast(t('auth.loggedIn'));
      render();
    } catch (e) {
      const key = e.code === 'auth/validation' ? e.message : FirebaseSync.authErrorKey(e.code || '');
      const msg = t(key);
      if (line) line.textContent = msg;
      toast(msg, true);
    }
  },
  authLogout: async () => {
    try { if (FirebaseSync) await FirebaseSync.logout(); } catch (e) { /* ignore */ }
    authUser = null; syncAdapter = null;
    toast(t('auth.loggedOut'));
    updateSyncPill();
    render();
  },
  authForgot: async () => {
    if (!FirebaseSync || !FirebaseSync.isConfigured()) return toast(t('auth.notConfigured'), true);
    const email = $('#authEmail').value.trim();
    const line = $('#authStatus');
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
  testSave: async () => {
    const report = (msg, ok) => { updateDiagLine(); toast(msg, !ok); };
    try {
      const rec = { id: '__cmsdb-selftest__', code: 'SELF-TEST', name: 'Self-test', page: '', phone: '' };
      db.customers = db.customers.filter(c => c.id !== rec.id);
      db.customers.push(rec);
      await Store.save(db);
      const r = await Store.load();
      const found = !!(r.db && r.db.customers && r.db.customers.some(c => c.id === rec.id));
      db.customers = db.customers.filter(c => c.id !== rec.id);
      await Store.save(db);
      lastSave = { ok: found, at: new Date().toISOString(), error: found ? '' : 'reload did not contain the test record' };
      report(found ? t('diag.testPass') : t('diag.testFailLoad'), found);
      render();
    } catch (e) {
      lastSave = { ok: false, at: new Date().toISOString(), error: e.message };
      report(t('diag.testFail') + e.message, false);
    }
  },
  resetTpl: () => { db.settings.templates = { ...C.DEFAULT_TEMPLATES }; commit(t('set.tplReset')); },
  backup: async () => {
    if (isElectron()) { const r = await window.api.exportBackup(db); if (r.ok) toast(t('msg.backupSaved') + r.path); }
    else await doBackupWeb();
  },
  restoreFile: async () => {
    if (isElectron()) doRestore(await window.api.pickBackup(), t('msg.selectBackup'));
    else doRestoreWeb();
  },
  restoreAuto: async d => doRestore(await window.api.readBackup(d.f), t('msg.restoreBtn')),
  print: () => window.print(),
  openBackups: () => { if (isElectron()) window.api.openBackupFolder(); },
  importXlsx: doImport,
  resetAll: () => modal({
    title: t('set.deleteAllTitle'), saveLabel: t('set.deleteAllBtn'),
    body: `<p style="margin-top:0;line-height:1.7">${t('set.deleteAllBody')}</p><div class="form"><label class="full"><input name="w" autocomplete="off"></label></div>`,
    onSave: async d => {
      const expect = I18n.getLanguage() === 'bn' ? 'মুছুন' : 'Delete';
      if (d.w.trim() !== expect) { toast(t('set.typeDelete'), true); return false; }
      if (isElectron()) await window.api.safetyBackup();
      const st = db.settings; db = C.defaultDb(); db.settings = st; Store.ensureSyncMeta(db);
      await commit(t('set.deletedAll'));
    }
  }),
  exportCust: () => {
    const bn = I18n.getLanguage() === 'bn';
    exportCsv('customers.csv', [bn ? ['আইডি', 'নাম', 'পেইজ', 'মোবাইল', 'লেনদেন', 'প্রদত্ত টাকা', 'প্রাপ্ত ডলার', 'ব্যবহৃত ডলার', 'অবশিষ্ট ডলার', 'স্ট্যাটাস'] : ['ID', 'Name', 'Page', 'Mobile', 'Transactions', 'Paid', 'Received $', 'Used $', 'Remaining $', 'Status'], ...db.customers.map(c => { const s = C.customerSummary(db, c); return [c.code, c.name, c.page, c.phone, s.count, s.paid.toFixed(2), s.received.toFixed(2), s.used.toFixed(2), s.remaining.toFixed(2), s.status]; })]);
  },
  exportTx: () => {
    const bn = I18n.getLanguage() === 'bn';
    exportCsv('transactions.csv', [bn ? ['তারিখ', 'কাস্টমার', 'পেইজ', 'প্রদত্ত টাকা', 'মার্জিন %', 'মার্জিন টাকা', 'ডলার রেট', 'প্রাপ্ত ডলার', 'ব্যবহৃত ডলার', 'বাকি ডলার', 'স্ট্যাটাস', 'নোট'] : ['Date', 'Customer', 'Page', 'Paid', 'Margin %', 'Margin', 'Rate', 'Received $', 'Used $', 'Left $', 'Status', 'Note'], ...txRows().map(tx => { const k = C.calcTx(tx); return [tx.date, custName(tx.customerId), tx.page, k.paid, tx.marginPct, k.marginCost.toFixed(2), k.rate, k.dollars.toFixed(2), k.used, k.remaining.toFixed(2), k.status, tx.note]; })]);
  },
  exportFund: () => {
    const bn = I18n.getLanguage() === 'bn';
    exportCsv('ad-fund.csv', [bn ? ['তারিখ', 'সোর্স', 'ডলার রেট', 'লোডকৃত ডলার', 'মোট টাকা', 'নোট'] : ['Date', 'Source', 'Rate', 'Loaded $', 'Total', 'Note'], ...db.fund.map(f => [f.date, f.source, f.rate, f.usd, (f.rate * f.usd).toFixed(2), f.note])]);
  },
  exportRep: () => {
    const bn = I18n.getLanguage() === 'bn';
    const r = viewReports.rows || { byC: [] };
    exportCsv('report.csv', [bn ? ['কাস্টমার', 'লেনদেন', 'আদায় ৳', 'মার্জিন ৳', 'আনুমানিক লাভ ৳'] : ['Customer', 'Transactions', 'Collected', 'Margin', 'Est. profit'], ...r.byC.map(x => [x.c.name, x.n, x.paid.toFixed(2), x.margin.toFixed(2), x.estProfit.toFixed(2)])]);
  }
};
$('#view').addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a && actions[a.dataset.act]) actions[a.dataset.act](a.dataset); });
$('#topActions').addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a && actions[a.dataset.act]) actions[a.dataset.act](a.dataset); });
$('#syncPill').addEventListener('click', () => trySync(true));
$('#langSwitch').addEventListener('click', e => {
  const b = e.target.closest('[data-lang]'); if (!b) return;
  applyLanguage(b.dataset.lang); Store.save(db).catch(() => {}); render();
});
window.addEventListener('online', () => { updateSyncPill(); scheduleSync(); });
window.addEventListener('offline', () => updateSyncPill());

/* ---------- শুরু ---------- */
(async function init() {
  try {
    const r = await Store.load(); meta = r;
    db = C.ensure(r.db);
    Store.ensureSyncMeta(db);
    if (!db.settings.language) db.settings.language = 'bn';
    applyLanguage(db.settings.language);
    if (!r.db) await Store.save(db);
    // ভাষা সুইচারের প্রাথমিক অবস্থা (render()-এও প্রতিবার আপডেট হয়)
    renderLangSwitch();
  } catch (e) {
    db = C.ensure(null); Store.ensureSyncMeta(db); applyLanguage('bn');
    toast(t('msg.loadFailed') + e.message, true);
  }
  // সিঙ্ক অ্যাডাপ্টার: Firebase Auth প্রথম (ব্যবহারকারীর পছন্দ), GitHub বিকল্প হিসেবে।
  try {
    await loadGithubConfig();
    if (setupFirebaseAuth()) {
      // লগইন হলেই adapter বসবে (onAuthChanged callback)।
    } else if (setupGithubAdapter()) {
      scheduleSync();
    }
  } catch (e) { /* সিঙ্ক ছাড়াই চলবে */ }
  render();
  // v2.1.2: boot watchdog (boot-diag.js) — অ্যাপ চালু হয়েছে জানাও, আর দেরিতে
  // চালু হলে দেখানো ডায়াগনস্টিক ওভারলে থাকলে সরিয়ে দাও।
  window.__CMSDB_READY__ = true;
  var __ov = document.getElementById('cmsdb-bootdiag'); if (__ov) __ov.remove();
})();
