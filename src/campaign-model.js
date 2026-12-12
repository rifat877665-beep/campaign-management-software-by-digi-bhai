'use strict';
/* Phase 2 campaign model: identity, deposit lots/FIFO, expense events,
   unmatched review, audit, Meta-ID matching, migration dry-run tools.
   Pure logic only (no DOM/Firebase). Legacy campaigns without lots keep
   v2.7.5 behaviour; ensure() never auto-migrates live data. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.CampaignModel = factory(root.Core);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';
  const EPS = Core.EPS;
  const APPEND_ONLY = ['deposits', 'expenseEvents', 'expenseAllocations', 'unmatchedExpenses', 'auditEvents'];
  const r2 = n => Math.round((+n || 0) * 100) / 100;
  const num = n => +n || 0;
  const str = v => (v == null ? '' : String(v));
  const nowISO = opts => (opts && opts.now) || new Date().toISOString();
  const today = opts => (opts && opts.date) || Core.todayISO();
  function uid(prefix) { return (prefix || 'id') + '-' + Core.uid(); }
  function stableStringify(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
  }
  function hash(s) {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    const t = String(s);
    for (let i = 0; i < t.length; i++) { h1 ^= t.charCodeAt(i); h1 = Math.imul(h1, 0x01000193); h2 = Math.imul(h2 ^ t.charCodeAt(i), 0x85ebca6b); }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
  }
  function deterministicId(prefix, key) { return prefix + '-' + hash(key); }
  function payloadHash(payload) { return hash(stableStringify(payload || {})); }
  function actorOf(opts) {
    const o = opts || {};
    if (o.actor && typeof o.actor === 'object') return { type: o.actor.type || 'user', deviceId: str(o.actor.deviceId), deviceName: str(o.actor.deviceName) };
    return { type: o.actorType || 'user', deviceId: str(o.deviceId), deviceName: str(o.deviceName) };
  }
  function ensureCollections(db) {
    for (const k of APPEND_ONLY) if (!Array.isArray(db[k])) db[k] = [];
    return db;
  }
  function changedPush(list, type, id) { if (id && !list.some(x => x.type === type && x.id === id)) list.push({ type, id }); }
  function mergeChanged(a, b) { const out = [...(a || [])]; for (const x of (b || [])) changedPush(out, x.type, x.id); return out; }
  function findTx(db, id) { return (db.tx || []).find(t => t.id === id) || null; }
  function findCustomer(db, id) { return (db.customers || []).find(c => c.id === id) || null; }

  /* ---------- identity ---------- */
  function formatCampNumber(n) { const v = Math.floor(num(n)); return v > 0 ? 'CAMP-' + String(v).padStart(4, '0') : 'CAMP-pending'; }
  function formatCustCode(n) { const v = Math.floor(num(n)); return v > 0 ? 'CUST-' + String(v).padStart(3, '0') : 'CUST-pending'; }
  function parseCampNumber(s) { const m = /^CAMP-(\d+)$/i.exec(str(s).trim()); return m ? parseInt(m[1], 10) : 0; }
  function isPendingCustomer(c) { return !!c && (c.codeStatus === 'pending-sync' || !str(c.code).trim()); }
  function isPendingCampaign(tx) { return !!tx && (tx.campaignNumberStatus === 'pending-sync' || !(num(tx.campaignNumber) > 0)); }
  function displayCustomerCode(c) { return isPendingCustomer(c) ? 'CUST-pending' : str(c.code); }
  function displayCampaignNumber(tx) { return isPendingCampaign(tx) ? 'CAMP-pending' : formatCampNumber(tx.campaignNumber); }
  function campaignLabel(tx) { return [str(tx && tx.campaignName).trim(), displayCampaignNumber(tx)].filter(Boolean).join(' · '); }
  function newReservationRequestId(kind, internalId) { return 'res-' + kind + '-' + hash(internalId + '|' + Core.uid()); }
  function preparePendingCustomer(c) {
    c.code = ''; c.codeStatus = 'pending-sync';
    if (!c.numberReservationRequestId) c.numberReservationRequestId = newReservationRequestId('customer', c.id);
    return c;
  }
  function preparePendingCampaign(tx) {
    tx.campaignNumber = 0; tx.campaignNumberStatus = 'pending-sync';
    if (!tx.numberReservationRequestId) tx.numberReservationRequestId = newReservationRequestId('campaign', tx.id);
    if (!tx.metaBindingStatus) tx.metaBindingStatus = 'unbound';
    if (tx.metaCampaignId == null) tx.metaCampaignId = '';
    return tx;
  }
  function lifecycleOf(tx) {
    if (!tx) return 'Running';
    if (['Running', 'Paused', 'Completed', 'Archived'].includes(tx.lifecycleStatus)) return tx.lifecycleStatus;
    if (tx.status === 'Completed' || tx.status === 'Carry Forward') return 'Completed';
    if (tx.status === 'Pending') return 'Paused';
    return 'Running';
  }
  /* v2.8.2 Meta-ID cutover eligibility: only RUNNING campaigns must
     be bound. Completed/Carry Forward/Paused/Archived campaigns are
     excluded from the requirement (a Completed unbound campaign can
     never receive new spend, so it must not block the cutover
     forever). Sync must be healthy: adapter present, online,
     nothing pending, no sync error. Pure read — no money maths. */
  function cutoverEligibility(db, opts) {
    const o = opts || {};
    const txs = (db && db.tx) || [];
    const running = txs.filter(tx => lifecycleOf(tx) === 'Running');
    const isBound = tx => tx.metaBindingStatus === 'active' && !!str(tx.metaCampaignId).trim();
    const runningBound = running.filter(isBound).length;
    const completedUnbound = txs.filter(tx => lifecycleOf(tx) === 'Completed' && !isBound(tx)).length;
    const mode = (db && db.settings && db.settings.spendMatchMode) || 'legacy-page';
    const syncHealthy = !!o.hasAdapter && !!o.online && !(+o.pending > 0) && !o.error;
    return {
      mode, runningTotal: running.length, runningBound,
      runningUnbound: running.length - runningBound,
      completedUnbound, syncHealthy,
      ready: mode !== 'meta-id-only' && running.length > 0 && runningBound === running.length && syncHealthy
    };
  }
  function identityConflicts(db) {
    const out = [];
    const byCode = {}, byCamp = {}, byMeta = {};
    for (const c of db.customers || []) {
      const code = str(c.code).trim().toUpperCase(); if (!code) continue;
      (byCode[code] = byCode[code] || []).push(c.id);
    }
    for (const tx of db.tx || []) {
      if (num(tx.campaignNumber) > 0) (byCamp[tx.campaignNumber] = byCamp[tx.campaignNumber] || []).push(tx.id);
      if (tx.metaBindingStatus === 'active' && str(tx.metaCampaignId).trim()) (byMeta[str(tx.metaCampaignId).trim()] = byMeta[str(tx.metaCampaignId).trim()] || []).push(tx.id);
    }
    for (const [code, ids] of Object.entries(byCode)) if (ids.length > 1) out.push({ type: 'duplicate-customer-code', code, ids });
    for (const [n, ids] of Object.entries(byCamp)) if (ids.length > 1) out.push({ type: 'duplicate-campaign-number', campaignNumber: +n, ids });
    for (const [id, ids] of Object.entries(byMeta)) if (ids.length > 1) out.push({ type: 'duplicate-meta-binding', metaCampaignId: id, ids });
    return out;
  }
  function assignReservedNumber(db, kind, internalId, assignedNumber, opts) {
    ensureCollections(db);
    const o = opts || {}; const changed = [];
    const n = Math.floor(num(assignedNumber));
    if (!(n > 0)) return { ok: false, error: 'invalid-number' };
    if (kind === 'customer') {
      const c = findCustomer(db, internalId); if (!c) return { ok: false, error: 'no-customer' };
      const code = formatCustCode(n);
      if (c.code && c.code !== code) return { ok: false, error: 'already-assigned', code: c.code };
      if ((db.customers || []).some(x => x.id !== c.id && str(x.code).toUpperCase() === code)) return { ok: false, error: 'duplicate-code', code };
      c.code = code; c.codeStatus = 'assigned'; changedPush(changed, 'customers', c.id);
      db.settings.nextCustomerNumber = Math.max(num(db.settings.nextCustomerNumber), n + 1);
    } else if (kind === 'campaign') {
      const tx = findTx(db, internalId); if (!tx) return { ok: false, error: 'no-campaign' };
      if (num(tx.campaignNumber) > 0 && num(tx.campaignNumber) !== n) return { ok: false, error: 'already-assigned', campaignNumber: tx.campaignNumber };
      if ((db.tx || []).some(x => x.id !== tx.id && num(x.campaignNumber) === n)) return { ok: false, error: 'duplicate-campaign-number', campaignNumber: n };
      tx.campaignNumber = n; tx.campaignNumberStatus = 'assigned'; changedPush(changed, 'tx', tx.id);
      db.settings.nextCampaignNumber = Math.max(num(db.settings.nextCampaignNumber), n + 1);
    } else return { ok: false, error: 'invalid-kind' };
    const audit = appendAudit(db, { action: 'identity.number-assigned', entityType: kind, entityId: internalId, customerId: kind === 'customer' ? internalId : '', campaignId: kind === 'campaign' ? internalId : '', newValue: { assignedNumber: n }, actor: actorOf(o), idempotencyKey: o.idempotencyKey || ('assign-' + kind + '-' + internalId + '-' + n), now: o.now });
    return { ok: true, assignedNumber: n, changed: mergeChanged(changed, audit.changed) };
  }

  /* ---------- audit / idempotency ---------- */
  function findIdempotent(db, collection, key, payload) {
    if (!key) return null;
    const existing = (db[collection] || []).find(r => r.idempotencyKey === key);
    if (!existing) return null;
    if (payload && existing.payloadHash && existing.payloadHash !== payloadHash(payload)) {
      const e = new Error('idempotency-key-payload-mismatch'); e.code = 'idempotency-key-payload-mismatch'; throw e;
    }
    return existing;
  }
  function appendAudit(db, fields) {
    ensureCollections(db);
    const f = fields || {};
    const payload = { action: f.action, entityType: f.entityType, entityId: f.entityId, oldValue: f.oldValue || null, newValue: f.newValue || null, reason: f.reason || '' };
    const existing = findIdempotent(db, 'auditEvents', f.idempotencyKey, f.idempotencyKey ? payload : null);
    if (existing) return { ok: true, record: existing, duplicate: true, changed: [] };
    const at = f.at || nowISO(f);
    const rec = {
      id: f.id || (f.idempotencyKey ? deterministicId('audit', f.idempotencyKey) : uid('audit')),
      at, updatedAt: at, actor: f.actor && typeof f.actor === 'object' ? actorOf({ actor: f.actor }) : actorOf(f),
      action: str(f.action), entityType: str(f.entityType), entityId: str(f.entityId),
      customerId: str(f.customerId), campaignId: str(f.campaignId),
      oldValue: f.oldValue == null ? null : f.oldValue, newValue: f.newValue == null ? null : f.newValue,
      reason: str(f.reason), sourceCommandId: str(f.sourceCommandId), migrationId: str(f.migrationId),
      idempotencyKey: str(f.idempotencyKey), payloadHash: f.idempotencyKey ? payloadHash(payload) : '',
      relatedIds: Array.isArray(f.relatedIds) ? f.relatedIds.map(str) : []
    };
    db.auditEvents.push(rec);
    return { ok: true, record: rec, changed: [{ type: 'auditEvents', id: rec.id }] };
  }

  /* ---------- lots / FIFO ---------- */
  function lotDerived(paidBdt, marginPct, rate) {
    const paid = num(paidBdt), m = num(marginPct), r = num(rate);
    const marginBdt = paid * m / 100, netBdt = paid - marginBdt;
    return { paidBdt: paid, marginPct: m, marginBdt, netBdt, rate: r, dollars: r > 0 ? netBdt / r : 0 };
  }
  function campaignLots(db, campaignId) {
    return (db.deposits || []).filter(d => d.campaignId === campaignId)
      .sort((a, b) => (num(a.lotSequence) - num(b.lotSequence)) || str(a.createdAt).localeCompare(str(b.createdAt)) || str(a.id).localeCompare(str(b.id)));
  }
  function activeLots(db, campaignId) { return campaignLots(db, campaignId).filter(d => d.status === 'active'); }
  function hasLots(db, campaignId) { return activeLots(db, campaignId).length > 0; }
  function campaignEvents(db, campaignId) {
    return (db.expenseEvents || []).filter(e => e.campaignId === campaignId)
      .sort((a, b) => str(a.createdAt).localeCompare(str(b.createdAt)) || str(a.id).localeCompare(str(b.id)));
  }
  function campaignAllocations(db, campaignId) {
    return (db.expenseAllocations || []).filter(a => a.campaignId === campaignId)
      .sort((a, b) => str(a.createdAt).localeCompare(str(b.createdAt)) || str(a.id).localeCompare(str(b.id)));
  }
  function lotBalances(db, campaignId) {
    const lots = activeLots(db, campaignId);
    const byId = {};
    for (const lot of lots) byId[lot.id] = { lot, consumed: 0, released: 0, transferOut: 0, transferIn: 0, remaining: num(lot.dollars), basisPaidOut: 0, basisMarginOut: 0, basisNetOut: 0 };
    let due = 0, dueReleased = 0, dueSettled = 0;
    for (const a of campaignAllocations(db, campaignId)) {
      const amt = num(a.amountUsd); const row = a.depositLotId ? byId[a.depositLotId] : null;
      if (a.kind === 'consume' && row) row.consumed += amt;
      else if (a.kind === 'due-settlement') { dueSettled += amt; if (row) row.consumed += amt; }
      else if (a.kind === 'release') { if (row) row.released += amt; else dueReleased += amt; }
      else if (a.kind === 'due') due += amt;
      else if (a.kind === 'transfer-out' && row) { row.transferOut += amt; row.basisPaidOut += num(a.basisPaidBdt); row.basisMarginOut += num(a.basisMarginBdt); row.basisNetOut += num(a.basisNetBdt); }
      else if (a.kind === 'transfer-in' && row) row.transferIn += amt;
    }
    let remainingTotal = 0;
    for (const row of Object.values(byId)) {
      row.remaining = num(row.lot.dollars) - row.consumed + row.released - row.transferOut;
      remainingTotal += row.remaining;
    }
    const dueBalance = Math.max(0, due - dueReleased - dueSettled);
    return { lots: lots.map(l => byId[l.id]), byId, due, dueReleased, dueSettled, dueBalance, remainingTotal, netRemaining: remainingTotal - dueBalance };
  }
  function campaignLotTotals(db, campaignId) {
    const lots = activeLots(db, campaignId); const bal = lotBalances(db, campaignId);
    let paid = 0, marginBdt = 0, netBdt = 0, dollars = 0;
    for (const lot of lots) { paid += num(lot.paidBdt); marginBdt += num(lot.marginBdt); netBdt += num(lot.netBdt); dollars += num(lot.dollars); }
    for (const row of bal.lots) { paid -= row.basisPaidOut; marginBdt -= row.basisMarginOut; netBdt -= row.basisNetOut; dollars -= row.transferOut; }
    return { paid, marginBdt, netBdt, dollars, dueBalance: bal.dueBalance, remaining: dollars - campaignEvents(db, campaignId).reduce((s, e) => s + num(e.amountUsd), 0) };
  }
  function syncTxProjection(db, tx) {
    if (!tx || !hasLots(db, tx.id)) return tx;
    const t = campaignLotTotals(db, tx.id);
    const lots = activeLots(db, tx.id);
    tx.paid = r2(t.paid);
    tx.marginPct = t.paid > 0 ? (t.marginBdt / t.paid * 100) : 0;
    tx.marginExplicit = lots.some(l => l.marginExplicit === true) || t.marginBdt === 0;
    tx.rate = t.dollars > EPS ? (t.netBdt / t.dollars) : (lots.length ? num(lots[0].rate) : num(tx.rate));
    const events = campaignEvents(db, tx.id);
    if (events.length) tx.used = r2(events.reduce((s, e) => s + num(e.amountUsd), 0));
    return tx;
  }
  function validateCampaignInvariants(db, tx) {
    const errors = [], warnings = [];
    if (!tx) return { ok: false, errors: ['no-campaign'], warnings };
    const k = Core.calcTx(tx, db.settings);
    if (hasLots(db, tx.id)) {
      const t = campaignLotTotals(db, tx.id); const bal = lotBalances(db, tx.id);
      const events = campaignEvents(db, tx.id);
      const eventUsed = events.reduce((s, e) => s + num(e.amountUsd), 0);
      if (Math.abs(t.paid - num(tx.paid)) > 0.01) errors.push('paid-projection-mismatch');
      if (events.length && Math.abs(eventUsed - num(tx.used)) > 0.005) errors.push('used-projection-mismatch');
      if (Math.abs(t.dollars - k.dollars) > 0.005 && !(num(tx.paid) === 0 && num(tx.carriedIn) > 0)) errors.push('dollars-projection-mismatch');
      if (Math.abs(bal.netRemaining - (t.dollars - eventUsed)) > 0.005 && events.length) errors.push('allocation-remaining-mismatch');
      for (const lot of activeLots(db, tx.id)) {
        if (lot.kind !== 'carry-forward-legacy' && num(lot.rate) > 0) {
          const expected = num(lot.netBdt) / num(lot.rate);
          if (Math.abs(expected - num(lot.dollars)) > 0.005) errors.push('lot-dollars-mismatch:' + lot.id);
        }
        if (lot.marginPct === 0 && lot.marginExplicit !== true && lot.kind !== 'carry-forward-legacy') warnings.push('zero-margin-not-explicit:' + lot.id);
      }
    }
    if (tx.metaBindingStatus === 'active' && !str(tx.metaCampaignId).trim()) errors.push('active-binding-without-meta-id');
    if (isPendingCampaign(tx) && tx.metaBindingStatus === 'active') errors.push('pending-campaign-bound');
    return { ok: errors.length === 0, errors, warnings, calc: k };
  }
  function nextLotSequence(db, campaignId) {
    return campaignLots(db, campaignId).reduce((m, d) => Math.max(m, num(d.lotSequence)), 0) + 1;
  }
  function createAllocation(db, fields, opts) {
    const o = opts || {};
    const payload = { expenseEventId: fields.expenseEventId || '', campaignId: fields.campaignId, depositLotId: fields.depositLotId || null, kind: fields.kind, amountUsd: r2(fields.amountUsd), basisPaidBdt: r2(fields.basisPaidBdt), basisMarginBdt: r2(fields.basisMarginBdt), basisNetBdt: r2(fields.basisNetBdt) };
    const key = fields.idempotencyKey || o.idempotencyKey || '';
    const existing = findIdempotent(db, 'expenseAllocations', key, key ? payload : null);
    if (existing) return { record: existing, duplicate: true, changed: [] };
    const at = nowISO(o);
    const rec = {
      id: fields.id || (key ? deterministicId('alloc', key) : uid('alloc')),
      expenseEventId: str(fields.expenseEventId), campaignId: fields.campaignId,
      depositLotId: fields.depositLotId || null, kind: fields.kind, amountUsd: Math.abs(num(fields.amountUsd)),
      basisPaidBdt: num(fields.basisPaidBdt), basisMarginBdt: num(fields.basisMarginBdt), basisNetBdt: num(fields.basisNetBdt),
      createdAt: at, updatedAt: at, actor: actorOf(o), note: str(fields.note),
      idempotencyKey: key, payloadHash: key ? payloadHash(payload) : ''
    };
    db.expenseAllocations.push(rec);
    return { record: rec, changed: [{ type: 'expenseAllocations', id: rec.id }] };
  }
  function allocationPlan(db, campaignId, amountUsd) {
    let left = Math.abs(num(amountUsd)); const plan = [];
    const bal = lotBalances(db, campaignId);
    for (const row of bal.lots) {
      if (left <= EPS) break;
      const take = Math.min(Math.max(0, row.remaining), left);
      if (take > EPS) { plan.push({ depositLotId: row.lot.id, kind: 'consume', amountUsd: take }); left -= take; }
    }
    if (left > EPS) plan.push({ depositLotId: null, kind: 'due', amountUsd: left });
    return plan;
  }
  function releasePlan(db, campaignId, amountUsd) {
    let left = Math.abs(num(amountUsd)); const plan = [];
    const bal = lotBalances(db, campaignId);
    if (bal.dueBalance > EPS && left > EPS) {
      const take = Math.min(bal.dueBalance, left);
      plan.push({ depositLotId: null, kind: 'release', amountUsd: take }); left -= take;
    }
    const rows = [...bal.lots].reverse();
    for (const row of rows) {
      if (left <= EPS) break;
      const netConsumed = Math.max(0, row.consumed - row.released);
      const take = Math.min(netConsumed, left);
      if (take > EPS) { plan.push({ depositLotId: row.lot.id, kind: 'release', amountUsd: take }); left -= take; }
    }
    return plan;
  }

  function openingLotInput(db, tx) {
    const k = Core.calcTx(tx, db.settings);
    const carriedInEff = (num(tx.paid) > 0 && num(tx.rate) > 0) ? 0 : num(tx.carriedIn);
    if (carriedInEff > 0 && !(num(tx.paid) > 0)) {
      return { kind: 'carry-forward-legacy', paidBdt: 0, marginPct: null, marginExplicit: false, marginBdt: 0, netBdt: 0, rate: 0, dollars: carriedInEff, date: tx.date || today(), note: 'Legacy carried-in opening lot' };
    }
    const storedMargin = tx.marginPct;
    const marginExplicit = tx.marginExplicit === true || num(storedMargin) > 0;
    const marginPct = marginExplicit ? num(storedMargin) : num(db.settings && db.settings.marginPct);
    const rate = num(tx.rate) > 0 ? num(tx.rate) : num(db.settings && db.settings.baseRate);
    const d = lotDerived(num(tx.paid), marginPct, rate);
    return { kind: Array.isArray(tx.carriedFrom) && tx.carriedFrom.length ? 'carry-forward' : 'initial', paidBdt: d.paidBdt, marginPct, marginExplicit, marginBdt: d.marginBdt, netBdt: d.netBdt, rate, dollars: k.dollars, date: tx.date || today(), note: 'Opening lot from legacy aggregate' };
  }
  function recordDepositLot(db, opts) {
    ensureCollections(db);
    const o = opts || {}; const tx = o.tx || findTx(db, o.campaignId);
    if (!tx) return { ok: false, error: 'no-campaign' };
    const kind = o.kind || (hasLots(db, tx.id) ? 'topup' : 'initial');
    const marginExplicit = o.marginExplicit !== false && o.marginPct !== null && o.marginPct !== undefined;
    const marginPct = o.marginPct === null ? null : num(o.marginPct);
    const rate = num(o.rate);
    if (kind !== 'carry-forward-legacy' && !(rate > 0) && !(num(o.dollars) > 0)) return { ok: false, error: 'invalid-rate' };
    if (marginPct !== null && (marginPct < 0 || marginPct >= 100)) return { ok: false, error: 'invalid-margin' };
    const derived = lotDerived(num(o.paidBdt), marginPct || 0, rate);
    const dollars = o.dollars != null ? num(o.dollars) : derived.dollars;
    const payload = { campaignId: tx.id, kind, paidBdt: r2(o.paidBdt), marginPct, rate, dollars: r2(dollars), date: o.date || today(o), sourceLotId: o.sourceLotId || '', supersedesDepositId: o.supersedesDepositId || '' };
    const existing = findIdempotent(db, 'deposits', o.idempotencyKey, o.idempotencyKey ? payload : null);
    if (existing) return { ok: true, record: existing, duplicate: true, changed: [] };
    let changed = [];
    if (o.createOpeningIfNeeded && !hasLots(db, tx.id) && (num(tx.paid) > 0 || num(tx.carriedIn) > 0) && kind === 'topup') {
      const opening = ensureOpeningRecords(db, tx, o);
      if (!opening.ok) return opening;
      changed = mergeChanged(changed, opening.changed);
    }
    const at = nowISO(o);
    const rec = {
      id: o.id || (o.idempotencyKey ? deterministicId('lot', o.idempotencyKey) : uid('lot')),
      campaignId: tx.id, customerId: tx.customerId, lotSequence: o.lotSequence || nextLotSequence(db, tx.id),
      kind, status: o.status || 'active', date: o.date || today(o), createdAt: at, updatedAt: at, actor: actorOf(o),
      paidBdt: num(o.paidBdt), marginPct, marginExplicit,
      marginBdt: o.marginBdt != null ? num(o.marginBdt) : derived.marginBdt,
      netBdt: o.netBdt != null ? num(o.netBdt) : derived.netBdt,
      rate, dollars,
      sourceCampaignId: str(o.sourceCampaignId), sourceLotId: str(o.sourceLotId), sourceDepositId: str(o.sourceDepositId),
      supersedesDepositId: str(o.supersedesDepositId), supersededByDepositId: '', reversesDepositId: str(o.reversesDepositId), adjustsDepositId: str(o.adjustsDepositId),
      idempotencyKey: str(o.idempotencyKey), payloadHash: o.idempotencyKey ? payloadHash(payload) : '',
      note: str(o.note), migrationId: str(o.migrationId)
    };
    db.deposits.push(rec); changedPush(changed, 'deposits', rec.id);
    if (rec.status === 'active' && dollars > EPS && o.settleDue !== false) {
      const balBefore = lotBalances(db, tx.id);
      const dueBefore = Math.max(0, balBefore.dueBalance);
      const settle = Math.min(dollars, dueBefore);
      if (settle > EPS) {
        const alloc = createAllocation(db, { expenseEventId: '', campaignId: tx.id, depositLotId: rec.id, kind: 'due-settlement', amountUsd: settle, idempotencyKey: (o.idempotencyKey || rec.id) + ':due-settlement', note: 'Top-up settles Due first' }, o);
        changed = mergeChanged(changed, alloc.changed);
      }
    }
    syncTxProjection(db, tx); changedPush(changed, 'tx', tx.id);
    if (o.backdatedApproved) {
      const re = reallocateByBusinessDate(db, tx, o);
      changed = mergeChanged(changed, re.changed);
      syncTxProjection(db, tx);
    }
    const audit = appendAudit(db, { action: 'deposit.' + kind, entityType: 'deposit', entityId: rec.id, customerId: tx.customerId, campaignId: tx.id, newValue: { paidBdt: r2(rec.paidBdt), marginPct: rec.marginPct, rate: rec.rate, dollars: r2(rec.dollars), lotSequence: rec.lotSequence }, reason: o.reason || '', actor: actorOf(o), sourceCommandId: o.sourceCommandId, migrationId: o.migrationId, idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':audit' : '', now: o.now, relatedIds: [tx.id] });
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, record: rec, changed, tx };
  }
  function ensureOpeningRecords(db, tx, opts) {
    ensureCollections(db);
    const o = opts || {}; let changed = [];
    if (!tx) return { ok: false, error: 'no-campaign' };
    if (!hasLots(db, tx.id)) {
      const input = openingLotInput(db, tx);
      const lot = recordDepositLot(db, { ...input, tx, actor: actorOf(o), idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':opening-lot:' + tx.id : 'opening-lot:' + tx.id, migrationId: o.migrationId, settleDue: false, now: o.now, reason: o.reason || 'Opening lot construction' });
      if (!lot.ok) return lot;
      changed = mergeChanged(changed, lot.changed);
    }
    const legacyUsed = num(tx.used);
    if (!campaignEvents(db, tx.id).length && Math.abs(legacyUsed) > EPS) {
      tx.used = 0; /* opening event proves the aggregate: 0 -> legacy used, never double-count */
      const ev = recordExpense(db, { tx, amountUsd: legacyUsed, kind: 'opening-legacy', date: tx.date || today(o), actor: actorOf(o), source: 'migration-opening', idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':opening-expense:' + tx.id : 'opening-expense:' + tx.id, migrationId: o.migrationId, skipEligibility: true, skipOpening: true, now: o.now, reason: 'Opening expense equals legacy used aggregate' });
      if (!ev.ok) return ev;
      changed = mergeChanged(changed, ev.changed);
    }
    const projectionBefore = stableStringify({ paid: tx.paid, used: tx.used, rate: tx.rate, marginPct: tx.marginPct, marginExplicit: tx.marginExplicit });
    syncTxProjection(db, tx);
    const projectionAfter = stableStringify({ paid: tx.paid, used: tx.used, rate: tx.rate, marginPct: tx.marginPct, marginExplicit: tx.marginExplicit });
    if (changed.length || projectionBefore !== projectionAfter) changedPush(changed, 'tx', tx.id);
    return { ok: true, changed, tx };
  }
  function expenseEligibility(tx, mode) {
    if (!tx) return { ok: false, reason: 'no-campaign' };
    const life = lifecycleOf(tx); const settle = tx.status || 'Running';
    if (life === 'Archived') return { ok: false, reason: 'completed-or-archived' };
    if (settle === 'Completed' || life === 'Completed') return { ok: false, reason: 'completed-or-archived' };
    if (settle === 'Carry Forward') return { ok: false, reason: 'not-running' };
    if (mode === 'automated' && (life === 'Paused' || settle === 'Pending')) return { ok: false, reason: 'not-running' };
    if (mode === 'manual' && (life === 'Paused' || settle === 'Pending')) return { ok: true, requiresReason: true };
    return { ok: true };
  }
  function recordExpense(db, opts) {
    ensureCollections(db);
    const o = opts || {}; const tx = o.tx || findTx(db, o.campaignId);
    if (!tx) return { ok: false, error: 'no-campaign' };
    let changed = [];
    if (!o.skipOpening && o.createOpeningIfNeeded && !hasLots(db, tx.id) && (num(tx.paid) > 0 || num(tx.carriedIn) > 0)) {
      const opening = ensureOpeningRecords(db, tx, o);
      if (!opening.ok) return opening;
      changed = mergeChanged(changed, opening.changed);
    }
    const before = num(tx.used);
    let delta;
    if (o.totalUsd != null) delta = r2(num(o.totalUsd) - before);
    else delta = r2(num(o.amountUsd));
    if (Math.abs(delta) <= EPS && !o.allowZero) return { ok: true, duplicate: true, delta: 0, totalBeforeUsd: before, totalAfterUsd: before, changed };
    if (!o.skipEligibility) {
      const elig = expenseEligibility(tx, o.mode || (o.kind === 'automated-daily-delta' ? 'automated' : 'manual'));
      if (!elig.ok) return { ok: false, error: elig.reason, reason: elig.reason };
      if (elig.requiresReason && !str(o.reason).trim()) return { ok: false, error: 'reason-required', reason: 'reason-required' };
    }
    const payload = { campaignId: tx.id, kind: o.kind || 'manual-add', amountUsd: delta, date: o.date || today(o), metaCampaignId: str(o.metaCampaignId), metaAdAccountId: str(o.metaAdAccountId), dedupKey: str(o.dedupKey) };
    const existing = findIdempotent(db, 'expenseEvents', o.idempotencyKey, o.idempotencyKey ? payload : null);
    if (existing) return { ok: true, record: existing, duplicate: true, delta: num(existing.amountUsd), changed: [] };
    const at = nowISO(o);
    const rec = {
      id: o.id || (o.idempotencyKey ? deterministicId('expense', o.idempotencyKey) : uid('expense')),
      campaignId: tx.id, customerId: tx.customerId, date: o.date || today(o), createdAt: at, updatedAt: at, actor: actorOf(o),
      kind: o.kind || 'manual-add', amountUsd: delta, totalBeforeUsd: r2(before), totalAfterUsd: r2(before + delta),
      metaCampaignId: str(o.metaCampaignId), metaAdAccountId: str(o.metaAdAccountId),
      metaDailyTotalUsd: o.metaDailyTotalUsd == null ? null : num(o.metaDailyTotalUsd),
      source: str(o.source || 'manual'), sourceCommandId: str(o.sourceCommandId), dedupKey: str(o.dedupKey),
      idempotencyKey: str(o.idempotencyKey), payloadHash: o.idempotencyKey ? payloadHash(payload) : '',
      reversesEventId: str(o.reversesEventId), adjustsEventId: str(o.adjustsEventId), note: str(o.note), migrationId: str(o.migrationId)
    };
    db.expenseEvents.push(rec); changedPush(changed, 'expenseEvents', rec.id);
    if (hasLots(db, tx.id)) {
      const plan = delta > 0 ? allocationPlan(db, tx.id, delta) : releasePlan(db, tx.id, -delta);
      plan.forEach((p, i) => {
        const alloc = createAllocation(db, { expenseEventId: rec.id, campaignId: tx.id, depositLotId: p.depositLotId, kind: p.kind, amountUsd: p.amountUsd, idempotencyKey: (o.idempotencyKey || rec.id) + ':alloc:' + i, note: o.note || '' }, o);
        changed = mergeChanged(changed, alloc.changed);
      });
    }
    tx.used = r2(before + delta);
    if (o.spendLogEntry) {
      if (!Array.isArray(tx.spendLog)) tx.spendLog = [];
      const entry = o.spendLogEntry;
      const idx = tx.spendLog.findIndex(e => e.date === entry.date && str(e.source) === str(entry.source) && str(e.metaCampaignId || '') === str(entry.metaCampaignId || '') && str(e.metaAdAccountId || '') === str(entry.metaAdAccountId || ''));
      if (idx >= 0) tx.spendLog[idx] = { ...tx.spendLog[idx], ...entry };
      else tx.spendLog.push(entry);
    }
    syncTxProjection(db, tx); changedPush(changed, 'tx', tx.id);
    const audit = appendAudit(db, { action: 'expense.' + rec.kind, entityType: 'expenseEvent', entityId: rec.id, customerId: tx.customerId, campaignId: tx.id, oldValue: { used: r2(before) }, newValue: { used: r2(before + delta), delta }, reason: o.reason || '', actor: actorOf(o), sourceCommandId: o.sourceCommandId, migrationId: o.migrationId, idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':audit' : '', now: o.now, relatedIds: [tx.id] });
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, record: rec, delta, totalBeforeUsd: before, totalAfterUsd: before + delta, changed, tx };
  }
  function correctExpense(db, eventId, newAmountUsd, opts) {
    const o = opts || {};
    const original = (db.expenseEvents || []).find(e => e.id === eventId);
    if (!original) return { ok: false, error: 'no-expense-event' };
    const tx = findTx(db, original.campaignId); if (!tx) return { ok: false, error: 'no-campaign' };
    const delta = r2(num(newAmountUsd) - num(original.amountUsd));
    if (Math.abs(delta) <= EPS) return { ok: true, duplicate: true, changed: [] };
    return recordExpense(db, { tx, amountUsd: delta, kind: 'correction', date: o.date || original.date, actor: actorOf(o), source: o.source || 'correction', reason: o.reason || 'Expense correction', adjustsEventId: original.id, idempotencyKey: o.idempotencyKey, skipEligibility: !!o.skipEligibility, now: o.now });
  }
  function refundDeposit(db, opts) {
    ensureCollections(db);
    const o = opts || {}; const tx = o.tx || findTx(db, o.campaignId);
    if (!tx) return { ok: false, error: 'no-campaign' };
    const amount = r2(Math.abs(num(o.amountUsd)));
    if (!(amount > EPS)) return { ok: false, error: 'invalid-amount' };
    const bal = lotBalances(db, tx.id);
    let row = o.depositLotId ? bal.byId[o.depositLotId] : [...bal.lots].reverse().find(r => r.remaining > EPS);
    if (!row) return { ok: false, error: 'no-unspent-lot' };
    if (!o.depositLotId && !o.confirmed) return { ok: false, error: 'confirmation-required', depositLotId: row.lot.id };
    if (amount > row.remaining + EPS) return { ok: false, error: 'refund-exceeds-unspent', remaining: r2(row.remaining) };
    const frac = num(row.lot.dollars) > 0 ? amount / num(row.lot.dollars) : 0;
    const basisPaid = num(row.lot.paidBdt) * frac, basisMargin = num(row.lot.marginBdt) * frac, basisNet = num(row.lot.netBdt) * frac;
    let changed = [];
    const ev = recordExpense(db, { tx, amountUsd: 0, kind: 'refund', date: o.date || today(o), actor: actorOf(o), source: 'refund', reason: o.reason || 'Deposit refund', idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':event' : '', skipEligibility: true, allowZero: true, now: o.now });
    if (!ev.ok) return ev; changed = mergeChanged(changed, ev.changed);
    const alloc = createAllocation(db, { expenseEventId: ev.record.id, campaignId: tx.id, depositLotId: row.lot.id, kind: 'transfer-out', amountUsd: amount, basisPaidBdt: basisPaid, basisMarginBdt: basisMargin, basisNetBdt: basisNet, idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':alloc' : '', note: 'Refund of unspent deposit' }, o);
    changed = mergeChanged(changed, alloc.changed);
    const refundLot = recordDepositLot(db, { tx, kind: 'refund', status: 'refunded', paidBdt: -basisPaid, marginPct: row.lot.marginPct, marginExplicit: row.lot.marginExplicit, marginBdt: -basisMargin, netBdt: -basisNet, rate: row.lot.rate, dollars: -amount, date: o.date || today(o), actor: actorOf(o), reversesDepositId: row.lot.id, idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':lot' : '', settleDue: false, now: o.now, reason: o.reason || 'Deposit refund' });
    if (!refundLot.ok) return refundLot; changed = mergeChanged(changed, refundLot.changed);
    syncTxProjection(db, tx); changedPush(changed, 'tx', tx.id);
    return { ok: true, amountUsd: amount, depositLotId: row.lot.id, changed, tx };
  }
  function depositCorrectionPreview(db, lotId, newInput) {
    const lot = (db.deposits || []).find(d => d.id === lotId);
    if (!lot) return { ok: false, error: 'no-lot' };
    const bal = lotBalances(db, lot.campaignId); const row = bal.byId[lotId];
    const allocated = row ? Math.max(0, row.consumed - row.released + row.transferOut) : 0;
    const derived = lotDerived(num(newInput.paidBdt), num(newInput.marginPct), num(newInput.rate));
    return { ok: true, lot, allocatedUsd: r2(allocated), old: { paidBdt: lot.paidBdt, marginPct: lot.marginPct, rate: lot.rate, dollars: r2(lot.dollars) }, proposed: { paidBdt: derived.paidBdt, marginPct: derived.marginPct, rate: derived.rate, dollars: r2(derived.dollars) }, requiresApproval: allocated > EPS };
  }
  function correctDeposit(db, lotId, newInput, opts) {
    const o = opts || {};
    const preview = depositCorrectionPreview(db, lotId, newInput);
    if (!preview.ok) return preview;
    if (preview.requiresApproval && !o.approved) return { ok: false, error: 'approval-required', preview };
    const lot = preview.lot; const tx = findTx(db, lot.campaignId);
    let changed = [];
    const replacement = recordDepositLot(db, { tx, kind: 'correction', paidBdt: newInput.paidBdt, marginPct: newInput.marginPct, marginExplicit: newInput.marginExplicit !== false, rate: newInput.rate, date: newInput.date || lot.date, lotSequence: lot.lotSequence, actor: actorOf(o), supersedesDepositId: lot.id, adjustsDepositId: lot.id, idempotencyKey: o.idempotencyKey, settleDue: false, now: o.now, reason: o.reason || 'Deposit correction' });
    if (!replacement.ok) return replacement; changed = mergeChanged(changed, replacement.changed);
    const oldAllocs = campaignAllocations(db, tx.id).filter(a => a.depositLotId === lot.id && (a.kind === 'consume' || a.kind === 'due-settlement'));
    const netByKind = {};
    for (const a of oldAllocs) netByKind[a.kind] = (netByKind[a.kind] || 0) + num(a.amountUsd);
    const releases = campaignAllocations(db, tx.id).filter(a => a.depositLotId === lot.id && a.kind === 'release').reduce((s, a) => s + num(a.amountUsd), 0);
    let toMove = Math.max(0, (netByKind.consume || 0) + (netByKind['due-settlement'] || 0) - releases);
    if (toMove > EPS) {
      const rel = createAllocation(db, { expenseEventId: '', campaignId: tx.id, depositLotId: lot.id, kind: 'release', amountUsd: toMove, idempotencyKey: (o.idempotencyKey || replacement.record.id) + ':release-old', note: 'Deposit correction reallocation' }, o);
      changed = mergeChanged(changed, rel.changed);
      const con = createAllocation(db, { expenseEventId: '', campaignId: tx.id, depositLotId: replacement.record.id, kind: 'consume', amountUsd: toMove, idempotencyKey: (o.idempotencyKey || replacement.record.id) + ':consume-new', note: 'Deposit correction reallocation' }, o);
      changed = mergeChanged(changed, con.changed);
    }
    lot.status = 'superseded'; lot.supersededByDepositId = replacement.record.id; lot.updatedAt = nowISO(o);
    changedPush(changed, 'deposits', lot.id);
    syncTxProjection(db, tx); changedPush(changed, 'tx', tx.id);
    const audit = appendAudit(db, { action: 'deposit.correction', entityType: 'deposit', entityId: replacement.record.id, customerId: tx.customerId, campaignId: tx.id, oldValue: preview.old, newValue: preview.proposed, reason: o.reason || '', actor: actorOf(o), idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':correction-audit' : '', now: o.now, relatedIds: [lot.id, tx.id] });
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, record: replacement.record, preview, changed, tx };
  }
  function backdatedPreview(db, tx, input) {
    const lots = activeLots(db, tx.id);
    const bal = lotBalances(db, tx.id);
    const used = campaignEvents(db, tx.id).reduce((s, e) => s + num(e.amountUsd), 0);
    const proposedLot = { id: '__proposed__', date: input.date, lotSequence: nextLotSequence(db, tx.id), dollars: lotDerived(num(input.paidBdt), num(input.marginPct), num(input.rate)).dollars };
    const currentOrder = lots.map(l => l.id);
    const dateOrder = [...lots, proposedLot].sort((a, b) => str(a.date).localeCompare(str(b.date)) || num(a.lotSequence) - num(b.lotSequence)).map(l => l.id);
    return {
      ok: true, usedUsd: r2(used), dueBalance: r2(bal.dueBalance),
      current: bal.lots.map(r => ({ depositLotId: r.lot.id, date: r.lot.date, remaining: r2(r.remaining) })),
      proposedLot: { date: proposedLot.date, dollars: r2(proposedLot.dollars) },
      wouldReallocate: dateOrder.indexOf('__proposed__') < dateOrder.length - 1 && used > EPS,
      currentOrder, dateOrder
    };
  }
  function reallocateByBusinessDate(db, tx, opts) {
    const o = opts || {}; let changed = [];
    const lots = [...activeLots(db, tx.id)].sort((a, b) => str(a.date).localeCompare(str(b.date)) || num(a.lotSequence) - num(b.lotSequence));
    const bal = lotBalances(db, tx.id);
    const totalConsumed = bal.lots.reduce((s, r) => s + Math.max(0, r.consumed - r.released), 0);
    const desired = {}; let left = totalConsumed;
    for (const lot of lots) { const take = Math.min(Math.max(0, num(lot.dollars) - (bal.byId[lot.id] ? bal.byId[lot.id].transferOut : 0)), left); desired[lot.id] = take; left -= take; }
    for (const row of bal.lots) {
      const current = Math.max(0, row.consumed - row.released);
      const want = desired[row.lot.id] || 0;
      if (current - want > EPS) {
        const a = createAllocation(db, { expenseEventId: '', campaignId: tx.id, depositLotId: row.lot.id, kind: 'release', amountUsd: current - want, idempotencyKey: (o.idempotencyKey || uid('realloc')) + ':release:' + row.lot.id, note: 'Approved backdated reallocation' }, o);
        changed = mergeChanged(changed, a.changed);
      } else if (want - current > EPS) {
        const a = createAllocation(db, { expenseEventId: '', campaignId: tx.id, depositLotId: row.lot.id, kind: 'consume', amountUsd: want - current, idempotencyKey: (o.idempotencyKey || uid('realloc')) + ':consume:' + row.lot.id, note: 'Approved backdated reallocation' }, o);
        changed = mergeChanged(changed, a.changed);
      }
    }
    const audit = appendAudit(db, { action: 'deposit.backdated-reallocation', entityType: 'campaign', entityId: tx.id, customerId: tx.customerId, campaignId: tx.id, newValue: { desired }, reason: o.reason || 'Approved backdated deposit reallocation', actor: actorOf(o), idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':realloc-audit' : '', now: o.now });
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, changed };
  }

  /* ---------- carry forward slices ---------- */
  function remainingSlices(db, tx) {
    const bal = lotBalances(db, tx.id); const slices = [];
    for (const row of bal.lots) {
      if (row.remaining <= EPS) continue;
      const frac = num(row.lot.dollars) > 0 ? row.remaining / num(row.lot.dollars) : 0;
      slices.push({
        sourceLotId: row.lot.id, sourceCampaignId: tx.id, dollars: row.remaining,
        paidBdt: num(row.lot.paidBdt) * frac, marginBdt: num(row.lot.marginBdt) * frac, netBdt: num(row.lot.netBdt) * frac,
        marginPct: row.lot.marginPct, marginExplicit: row.lot.marginExplicit === true, rate: num(row.lot.rate), date: row.lot.date
      });
    }
    return slices;
  }
  function applyCarryForward(db, tx, opts) {
    ensureCollections(db);
    const o = opts || {};
    if (!hasLots(db, tx.id)) {
      const legacy = Core.applyCarryForward(db, tx);
      if (legacy.ok) tx.lifecycleStatus = 'Completed';
      return { ...legacy, changed: legacy.ok ? [{ type: 'tx', id: tx.id }, { type: 'customers', id: tx.customerId }] : [] };
    }
    if (tx.status === 'Completed') return { ok: false, error: 'bad-status' };
    const c = findCustomer(db, tx.customerId); if (!c) return { ok: false, error: 'no-customer' };
    if (Core.heldEntries(c).some(e => e.sourceTxId === tx.id)) return { ok: false, error: 'already-held' };
    const slices = remainingSlices(db, tx);
    const dollars = slices.reduce((s, x) => s + x.dollars, 0);
    if (!(dollars > EPS)) return { ok: false, error: 'no-leftover' };
    if (!Array.isArray(c.carriedForward)) c.carriedForward = [];
    const entry = {
      amount: r2(dollars), sourceTxId: tx.id, sourceName: c.name || '', sourcePage: tx.page || c.page || '',
      sourceCampaignName: tx.campaignName || '', sourceCampaignNumber: num(tx.campaignNumber), date: today(o), slices,
      crossBusiness: !!o.crossBusiness
    };
    c.carriedForward.push(entry);
    tx.status = 'Carry Forward'; tx.lifecycleStatus = 'Completed'; tx.carriedOut = 0;
    let changed = [{ type: 'tx', id: tx.id }, { type: 'customers', id: c.id }];
    const audit = appendAudit(db, { action: 'carry-forward.hold', entityType: 'campaign', entityId: tx.id, customerId: c.id, campaignId: tx.id, newValue: { heldUsd: r2(dollars), slices: slices.map(s => ({ sourceLotId: s.sourceLotId, dollars: r2(s.dollars), paidBdt: r2(s.paidBdt), marginPct: s.marginPct, rate: s.rate })) }, reason: o.reason || '', actor: actorOf(o), idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':hold-audit' : '', now: o.now });
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, carried: r2(dollars), remainderProfit: 0, entry, slices, changed };
  }
  function carryForwardSplit(db, customer, sourceTxId) {
    const entries = Core.heldEntries(customer).filter(e => !sourceTxId || e.sourceTxId === sourceTxId);
    if (!entries.length) return { ok: false, error: 'no-held' };
    const slices = entries.flatMap(e => Array.isArray(e.slices) ? e.slices : []);
    if (!slices.length) return Core.carryForwardSplit(db, customer, sourceTxId);
    const dollars = slices.reduce((s, x) => s + num(x.dollars), 0);
    const paid = slices.reduce((s, x) => s + num(x.paidBdt), 0);
    const marginBdt = slices.reduce((s, x) => s + num(x.marginBdt), 0);
    const netBdt = slices.reduce((s, x) => s + num(x.netBdt), 0);
    return {
      ok: true, dollars: r2(dollars), exactDollars: dollars, paid: r2(paid),
      rate: dollars > 0 ? netBdt / dollars : 0,
      marginPct: paid > 0 ? marginBdt / paid * 100 : 0,
      marginExplicit: slices.some(s => s.marginExplicit),
      slices,
      sources: entries.map(e => ({ amount: r2(e.amount), sourceTxId: e.sourceTxId, sourceName: e.sourceName || '', sourcePage: e.sourcePage || '', date: e.date || '' }))
    };
  }
  function consumeCarryForward(db, customer, sourceTxId, targetTx, opts) {
    ensureCollections(db);
    const o = opts || {};
    const entry = Core.heldEntries(customer).find(e => e.sourceTxId === sourceTxId);
    if (!entry) return { ok: false, error: 'no-held' };
    const sourceTx = findTx(db, sourceTxId);
    const crossBusiness = !!o.crossBusiness || (sourceTx && targetTx && str(sourceTx.page).trim() && str(targetTx.page).trim() && str(sourceTx.page).trim() !== str(targetTx.page).trim());
    if (crossBusiness && (!o.crossBusinessConfirmed || !str(o.reason).trim())) {
      return { ok: false, error: 'cross-business-confirmation-required', sourceCampaignId: sourceTxId, targetCampaignId: targetTx && targetTx.id, amountUsd: r2(entry.amount) };
    }
    if (!Array.isArray(entry.slices) || !entry.slices.length) {
      const split = Core.carryForwardSplit(db, customer, sourceTxId);
      const consumed = Core.consumeHeldEntry(db, customer, sourceTxId);
      if (!consumed.ok) return consumed;
      const finalized = Core.finalizeCarriedSources(db, consumed.sources);
      for (const f of finalized) f.lifecycleStatus = 'Completed';
      let changed = [{ type: 'customers', id: customer.id }, ...finalized.map(f => ({ type: 'tx', id: f.id }))];
      const audit = appendAudit(db, { action: 'carry-forward.consume-legacy', entityType: 'campaign', entityId: targetTx ? targetTx.id : '', customerId: customer.id, campaignId: targetTx ? targetTx.id : '', newValue: { amountUsd: consumed.applied, sourceTxId, crossBusiness }, reason: o.reason || '', actor: actorOf(o), idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':consume-audit' : '', now: o.now, relatedIds: [sourceTxId] });
      changed = mergeChanged(changed, audit.changed);
      return { ok: true, applied: consumed.applied, split, sources: consumed.sources, finalized, changed };
    }
    if (!targetTx) return { ok: false, error: 'no-target-campaign' };
    let changed = [];
    const targetLots = [];
    entry.slices.forEach((slice, i) => {
      const lot = recordDepositLot(db, {
        tx: targetTx, kind: 'carry-forward', paidBdt: slice.paidBdt, marginPct: slice.marginPct,
        marginExplicit: slice.marginExplicit, marginBdt: slice.marginBdt, netBdt: slice.netBdt,
        rate: slice.rate, dollars: slice.dollars, date: o.date || today(o), actor: actorOf(o),
        sourceCampaignId: sourceTxId, sourceLotId: slice.sourceLotId,
        idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':target-lot:' + i : '',
        settleDue: false, now: o.now, reason: o.reason || 'Carry-forward slice transfer'
      });
      if (lot.ok) { targetLots.push(lot.record); changed = mergeChanged(changed, lot.changed); }
    });
    if (sourceTx && hasLots(db, sourceTx.id)) {
      entry.slices.forEach((slice, i) => {
        const alloc = createAllocation(db, {
          expenseEventId: '', campaignId: sourceTx.id, depositLotId: slice.sourceLotId, kind: 'transfer-out',
          amountUsd: slice.dollars, basisPaidBdt: slice.paidBdt, basisMarginBdt: slice.marginBdt, basisNetBdt: slice.netBdt,
          idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':transfer-out:' + i : '', note: 'Carry-forward slice transferred to ' + targetTx.id
        }, o);
        changed = mergeChanged(changed, alloc.changed);
      });
      sourceTx.status = 'Completed'; sourceTx.lifecycleStatus = 'Completed';
      if ('carriedIn' in sourceTx) sourceTx.carriedIn = 0;
      syncTxProjection(db, sourceTx); changedPush(changed, 'tx', sourceTx.id);
    } else if (sourceTx) {
      const finalized = Core.finalizeCarriedSources(db, [{ amount: entry.amount, sourceTxId }]);
      for (const f of finalized) { f.lifecycleStatus = 'Completed'; changedPush(changed, 'tx', f.id); }
    }
    customer.carriedForward = (customer.carriedForward || []).filter(e => e !== entry && e.sourceTxId !== sourceTxId);
    changedPush(changed, 'customers', customer.id);
    syncTxProjection(db, targetTx); changedPush(changed, 'tx', targetTx.id);
    const audit = appendAudit(db, { action: 'carry-forward.consume', entityType: 'campaign', entityId: targetTx.id, customerId: customer.id, campaignId: targetTx.id, newValue: { amountUsd: r2(entry.amount), sourceTxId, crossBusiness, slices: entry.slices.map(s => ({ sourceLotId: s.sourceLotId, dollars: r2(s.dollars), paidBdt: r2(s.paidBdt), marginPct: s.marginPct, rate: s.rate })) }, reason: o.reason || '', actor: actorOf(o), idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':consume-audit' : '', now: o.now, relatedIds: [sourceTxId, targetTx.id] });
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, applied: r2(entry.amount), targetLots, sources: [{ amount: r2(entry.amount), sourceTxId }], finalized: sourceTx ? [sourceTx] : [], changed };
  }
  function voidCarryForward(db, tx, opts) {
    const removed = Core.voidCarryForward(db, tx);
    let changed = [{ type: 'tx', id: tx.id }, { type: 'customers', id: tx.customerId }];
    if (removed > 0) {
      const audit = appendAudit(db, { action: 'carry-forward.void', entityType: 'campaign', entityId: tx.id, customerId: tx.customerId, campaignId: tx.id, oldValue: { heldUsd: removed }, reason: (opts && opts.reason) || '', actor: actorOf(opts), idempotencyKey: opts && opts.idempotencyKey ? opts.idempotencyKey + ':void-audit' : '', now: opts && opts.now });
      changed = mergeChanged(changed, audit.changed);
    }
    return { ok: true, removed, changed };
  }

  /* ---------- D6 figures / alerts / picker ---------- */
  function customerThreeFigures(db, customer) {
    let remaining = 0, overallDue = 0;
    for (const tx of (db.tx || []).filter(t => t.customerId === customer.id)) {
      const k = Core.calcTx(tx, db.settings);
      /* v2.8.6 (research H1): Completed/Archived/Carry overspend Due stays visible. */
      if (tx.status === 'Completed' || tx.status === 'Carry Forward' || lifecycleOf(tx) === 'Archived') {
        if (k.remaining < -EPS) overallDue += -k.remaining;
        continue;
      }
      if (k.remaining > EPS) remaining += k.remaining;
      else if (k.remaining < -EPS) overallDue += -k.remaining;
    }
    return { remaining: r2(remaining), overallDue: r2(overallDue), heldCarryForward: Core.heldCredit(customer) };
  }
  function campaignAlertRows(db) {
    const limit = num(db.settings && db.settings.lowBalanceUsd);
    const rows = [];
    for (const tx of db.tx || []) {
      const life = lifecycleOf(tx);
      const closed = life === 'Completed' || life === 'Archived' || tx.status === 'Completed' || tx.status === 'Carry Forward';
      const k = Core.calcTx(tx, db.settings);
      const customer = findCustomer(db, tx.customerId);
      /* v2.8.6: gross Due includes Completed/Archived/Carry overspend
         (dashboard/morning/invoice/WA all read the same Due); low
         alerts stay running-only. */
      if (k.remaining < -EPS) rows.push({ kind: 'due', tx, customer, remaining: k.remaining, campaignNumber: displayCampaignNumber(tx), campaignName: tx.campaignName || '' });
      else if (!closed && k.remaining >= -EPS && k.remaining < limit) rows.push({ kind: 'low', tx, customer, remaining: k.remaining, campaignNumber: displayCampaignNumber(tx), campaignName: tx.campaignName || '' });
    }
    return rows.sort((a, b) => (a.kind === b.kind ? a.remaining - b.remaining : a.kind === 'due' ? -1 : 1));
  }
  function pickerCampaigns(db, customerId) {
    return (db.tx || []).filter(t => t.customerId === customerId).map(tx => {
      const k = Core.calcTx(tx, db.settings);
      const elig = expenseEligibility(tx, 'manual');
      return { tx, customer: findCustomer(db, customerId), campaignName: tx.campaignName || '', campaignNumber: displayCampaignNumber(tx), page: tx.page || '', lifecycleStatus: lifecycleOf(tx), settlementStatus: tx.status || 'Running', remaining: k.remaining, eligible: elig.ok, requiresReason: !!elig.requiresReason, disabledReason: elig.ok ? '' : elig.reason };
    }).sort((a, b) => (a.eligible === b.eligible ? str(b.tx.date).localeCompare(str(a.tx.date)) : a.eligible ? -1 : 1));
  }

  /* ---------- Meta binding / matching / unmatched ---------- */
  function bindingConfirmationData(db, tx, binding) {
    const c = findCustomer(db, tx.customerId); const k = Core.calcTx(tx, db.settings);
    return {
      customerName: c ? c.name : '', customerCode: c ? displayCustomerCode(c) : '', customerId: tx.customerId,
      campaignName: tx.campaignName || '', campaignNumber: displayCampaignNumber(tx), campaignId: tx.id,
      country: binding.country || tx.country || '', pageName: binding.pageName || tx.page || '', pageId: binding.pageId || tx.pageId || '',
      metaCampaignId: str(binding.metaCampaignId).trim(), metaCampaignName: binding.metaCampaignName || '',
      metaAdAccountId: str(binding.metaAdAccountId).trim(), metaAdAccountName: binding.metaAdAccountName || '',
      metaStatus: binding.metaStatus || '', metaCountries: binding.metaCountries || [],
      remainingUsd: r2(k.remaining), effectiveFrom: binding.effectiveFrom || today()
    };
  }
  function bindMetaCampaign(db, tx, binding, confirmation, opts) {
    ensureCollections(db);
    const o = opts || {}; const b = binding || {};
    if (!tx) return { ok: false, error: 'no-campaign' };
    if (isPendingCampaign(tx)) return { ok: false, error: 'pending-campaign-number' };
    const metaId = str(b.metaCampaignId).trim(), accountId = str(b.metaAdAccountId).trim();
    if (!metaId || !accountId) return { ok: false, error: 'meta-id-and-account-required' };
    const data = bindingConfirmationData(db, tx, b);
    if (!confirmation || confirmation.confirmed !== true || str(confirmation.metaCampaignId).trim() !== metaId || str(confirmation.campaignId) !== tx.id) {
      return { ok: false, error: 'binding-confirmation-required', confirmationData: data };
    }
    const duplicate = (db.tx || []).find(x => x.id !== tx.id && x.metaBindingStatus === 'active' && str(x.metaCampaignId).trim() === metaId);
    if (duplicate) return { ok: false, error: 'duplicate-binding', duplicateCampaignId: duplicate.id, confirmationData: data };
    const old = { metaCampaignId: tx.metaCampaignId || '', metaAdAccountId: tx.metaAdAccountId || '', metaBindingStatus: tx.metaBindingStatus || 'unbound' };
    tx.metaCampaignId = metaId; tx.metaCampaignName = str(b.metaCampaignName); tx.metaAdAccountId = accountId;
    tx.metaAdAccountName = str(b.metaAdAccountName); tx.metaCountries = Array.isArray(b.metaCountries) ? b.metaCountries.map(str) : [];
    tx.country = str(b.country || tx.country); tx.pageId = str(b.pageId || tx.pageId); tx.pageUrl = str(b.pageUrl || tx.pageUrl);
    if (b.pageName) tx.page = str(b.pageName);
    tx.metaBindingStatus = 'active'; tx.metaBoundAt = nowISO(o); tx.metaBoundBy = actorOf(o).type;
    tx.metaBindingEffectiveFrom = str(b.effectiveFrom || today(o)); tx.metaBindingEffectiveTo = ''; tx.metaBindingNote = str(b.note || o.reason);
    let changed = [{ type: 'tx', id: tx.id }];
    const audit = appendAudit(db, { action: 'meta-binding.create', entityType: 'campaign', entityId: tx.id, customerId: tx.customerId, campaignId: tx.id, oldValue: old, newValue: data, reason: o.reason || 'Binding confirmed', actor: actorOf(o), sourceCommandId: o.sourceCommandId, idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':binding-audit' : '', now: o.now });
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, confirmationData: data, changed, tx };
  }
  function unbindMetaCampaign(db, tx, opts) {
    const o = opts || {};
    if (!tx || tx.metaBindingStatus !== 'active') return { ok: false, error: 'not-bound' };
    if (!str(o.reason).trim()) return { ok: false, error: 'reason-required' };
    const old = { metaCampaignId: tx.metaCampaignId, metaAdAccountId: tx.metaAdAccountId, metaBindingStatus: tx.metaBindingStatus };
    tx.metaBindingStatus = 'superseded'; tx.metaBindingEffectiveTo = today(o); tx.metaBindingNote = str(o.reason);
    tx.metaCampaignId = ''; tx.metaCampaignName = ''; tx.metaAdAccountId = ''; tx.metaAdAccountName = ''; tx.metaCountries = [];
    let changed = [{ type: 'tx', id: tx.id }];
    const audit = appendAudit(db, { action: 'meta-binding.supersede', entityType: 'campaign', entityId: tx.id, customerId: tx.customerId, campaignId: tx.id, oldValue: old, newValue: { metaBindingStatus: 'superseded', effectiveTo: tx.metaBindingEffectiveTo }, reason: o.reason, actor: actorOf(o), idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':unbind-audit' : '', now: o.now });
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, changed, tx };
  }
  function resolveMetaExpense(db, args) {
    const a = args || {};
    const metaId = str(a.metaCampaignId).trim(), accountId = str(a.metaAdAccountId).trim();
    if (!metaId) return { ok: false, reason: 'no-match' };
    const matches = (db.tx || []).filter(tx => tx.metaBindingStatus === 'active' && str(tx.metaCampaignId).trim() === metaId);
    if (!matches.length) return { ok: false, reason: 'no-match' };
    if (matches.length > 1) return { ok: false, reason: 'duplicate-binding', matches: matches.map(t => t.id) };
    const tx = matches[0];
    if (!accountId || str(tx.metaAdAccountId).trim() !== accountId) return { ok: false, reason: 'account-mismatch', tx };
    if (a.expectedCampaignId && str(a.expectedCampaignId) !== tx.id) return { ok: false, reason: 'guard-mismatch', tx };
    const customer = findCustomer(db, tx.customerId);
    if (tx.identityReviewStatus === 'needs-review' || (customer && customer.identityReviewStatus === 'needs-review')) return { ok: false, reason: 'identity-needs-review', tx };
    if (a.expenseDate && tx.metaBindingEffectiveFrom && str(a.expenseDate).slice(0, 10) < str(tx.metaBindingEffectiveFrom).slice(0, 10) && !a.historicalApproved) return { ok: false, reason: 'before-binding', tx };
    const elig = expenseEligibility(tx, 'automated');
    if (!elig.ok) return { ok: false, reason: elig.reason, tx };
    return { ok: true, tx, customer };
  }
  function createUnmatched(db, args, opts) {
    ensureCollections(db);
    const o = opts || {}; const a = args || {};
    const payload = { metaCampaignId: str(a.metaCampaignId).trim(), metaAdAccountId: str(a.metaAdAccountId).trim(), expenseDate: a.expenseDate || a.date || today(o), amountUsd: r2(a.amountUsd), dailyTotalUsd: a.dailyTotalUsd == null ? null : r2(a.dailyTotalUsd), reason: a.reason || 'no-match', dedupKey: str(a.dedupKey) };
    const existing = findIdempotent(db, 'unmatchedExpenses', o.idempotencyKey || a.idempotencyKey, (o.idempotencyKey || a.idempotencyKey) ? payload : null);
    if (existing) return { ok: true, record: existing, duplicate: true, changed: [] };
    const at = nowISO(o);
    const rec = {
      id: a.id || ((o.idempotencyKey || a.idempotencyKey) ? deterministicId('unmatched', o.idempotencyKey || a.idempotencyKey) : uid('unmatched')),
      receivedAt: at, updatedAt: at, expenseDate: payload.expenseDate, amountUsd: num(a.amountUsd),
      dailyTotalUsd: a.dailyTotalUsd == null ? null : num(a.dailyTotalUsd),
      metaCampaignId: payload.metaCampaignId, metaAdAccountId: payload.metaAdAccountId, metaCampaignName: str(a.metaCampaignName),
      reason: payload.reason, status: 'pending', assignedCampaignId: '', assignedExpenseEventId: '',
      resolvedAt: '', resolvedBy: '', resolutionNote: '', source: str(a.source || 'bridge'),
      sourceCommandId: str(a.sourceCommandId), dedupKey: str(a.dedupKey),
      idempotencyKey: str(o.idempotencyKey || a.idempotencyKey), payloadHash: (o.idempotencyKey || a.idempotencyKey) ? payloadHash(payload) : '',
      auditEventIds: []
    };
    db.unmatchedExpenses.push(rec);
    let changed = [{ type: 'unmatchedExpenses', id: rec.id }];
    const audit = appendAudit(db, { action: 'unmatched.received', entityType: 'unmatchedExpense', entityId: rec.id, newValue: { reason: rec.reason, amountUsd: r2(rec.amountUsd), metaCampaignId: rec.metaCampaignId, metaAdAccountId: rec.metaAdAccountId, expenseDate: rec.expenseDate }, reason: rec.reason, actor: actorOf(o), sourceCommandId: a.sourceCommandId, idempotencyKey: rec.idempotencyKey ? rec.idempotencyKey + ':audit' : '', now: o.now });
    if (audit.record) rec.auditEventIds.push(audit.record.id);
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, record: rec, changed };
  }
  function recordAutomatedMetaSpend(db, args, opts) {
    ensureCollections(db);
    const o = opts || {}; const a = args || {};
    const date = str(a.date || a.expenseDate || today(o)).slice(0, 10);
    const dailyTotal = r2(a.dailyTotalUsd != null ? a.dailyTotalUsd : a.amountUsd);
    const resolved = resolveMetaExpense(db, { metaCampaignId: a.metaCampaignId, metaAdAccountId: a.metaAdAccountId, expectedCampaignId: a.expectedCampaignId, expenseDate: date, historicalApproved: a.historicalApproved });
    if (!resolved.ok) {
      const un = createUnmatched(db, { ...a, expenseDate: date, amountUsd: dailyTotal, dailyTotalUsd: dailyTotal, reason: resolved.reason }, o);
      return { ok: false, unmatched: true, reason: resolved.reason, record: un.record, changed: un.changed };
    }
    const tx = resolved.tx;
    const source = str(a.source || 'meta-id');
    const prevEntry = (tx.spendLog || []).find(e => e.date === date && str(e.source) === source && str(e.metaCampaignId || '') === str(a.metaCampaignId).trim() && str(e.metaAdAccountId || '') === str(a.metaAdAccountId).trim());
    const prevTotal = prevEntry ? num(prevEntry.amount) : 0;
    const delta = r2(dailyTotal - prevTotal);
    if (Math.abs(delta) <= EPS) return { ok: true, duplicate: true, delta: 0, tx, changed: [] };
    const k = Core.calcTx(tx, db.settings);
    if (delta > 0 && k.remaining - delta < -EPS && !a.allowOverspend) {
      const un = createUnmatched(db, { ...a, expenseDate: date, amountUsd: delta, dailyTotalUsd: dailyTotal, reason: 'guard-mismatch' }, o);
      return { ok: false, unmatched: true, reason: 'overspend-not-authorized', record: un.record, changed: un.changed, tx };
    }
    const ev = recordExpense(db, {
      tx, amountUsd: delta, kind: 'automated-daily-delta', date, actor: actorOf(o), source,
      metaCampaignId: str(a.metaCampaignId).trim(), metaAdAccountId: str(a.metaAdAccountId).trim(), metaDailyTotalUsd: dailyTotal,
      dedupKey: [str(a.metaCampaignId).trim(), str(a.metaAdAccountId).trim(), date, source].join('|'),
      idempotencyKey: o.idempotencyKey, sourceCommandId: a.sourceCommandId, createOpeningIfNeeded: true,
      spendLogEntry: { date, amount: dailyTotal, source, metaCampaignId: str(a.metaCampaignId).trim(), metaAdAccountId: str(a.metaAdAccountId).trim(), campaignId: tx.id, bindingVersion: 2 },
      now: o.now, reason: a.reason || ''
    });
    return { ...ev, tx, delta, dailyTotalUsd: dailyTotal, previousDailyTotalUsd: prevTotal };
  }
  function resolveUnmatched(db, unmatchedId, resolution, opts) {
    ensureCollections(db);
    const o = opts || {}; const r = resolution || {};
    const rec = (db.unmatchedExpenses || []).find(x => x.id === unmatchedId);
    if (!rec) return { ok: false, error: 'no-unmatched' };
    if (rec.status !== 'pending') return { ok: false, error: 'already-resolved', status: rec.status };
    if (!r.confirmed || !str(r.reason || o.reason).trim()) return { ok: false, error: 'confirmation-and-reason-required' };
    let changed = [];
    if (r.action === 'assign') {
      const tx = findTx(db, r.campaignId); if (!tx) return { ok: false, error: 'no-campaign' };
      if (tx.metaBindingStatus !== 'active' || str(tx.metaCampaignId).trim() !== rec.metaCampaignId) return { ok: false, error: 'binding-not-confirmed' };
      const amount = r.amountUsd != null ? num(r.amountUsd) : num(rec.amountUsd);
      const ev = recordExpense(db, { tx, amountUsd: amount, kind: 'automated-daily-delta', date: rec.expenseDate, actor: actorOf(o), source: rec.source || 'unmatched-review', metaCampaignId: rec.metaCampaignId, metaAdAccountId: rec.metaAdAccountId, metaDailyTotalUsd: rec.dailyTotalUsd, dedupKey: rec.dedupKey, idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':assign-expense' : 'unmatched-assign:' + rec.id, createOpeningIfNeeded: true, skipEligibility: !!r.skipEligibility, now: o.now, reason: r.reason || o.reason });
      if (!ev.ok) return ev;
      changed = mergeChanged(changed, ev.changed);
      rec.status = 'assigned'; rec.assignedCampaignId = tx.id; rec.assignedExpenseEventId = ev.record ? ev.record.id : '';
    } else if (r.action === 'resolved-duplicate') {
      if (!r.existingExpenseEventId || !(db.expenseEvents || []).some(e => e.id === r.existingExpenseEventId)) return { ok: false, error: 'existing-expense-required' };
      rec.status = 'resolved-duplicate'; rec.assignedExpenseEventId = r.existingExpenseEventId;
    } else if (r.action === 'resolved-invalid-source') {
      rec.status = 'resolved-invalid-source';
    } else return { ok: false, error: 'invalid-resolution-action' };
    rec.resolvedAt = nowISO(o); rec.resolvedBy = actorOf(o).type; rec.resolutionNote = str(r.reason || o.reason); rec.updatedAt = rec.resolvedAt;
    changedPush(changed, 'unmatchedExpenses', rec.id);
    const audit = appendAudit(db, { action: 'unmatched.' + rec.status, entityType: 'unmatchedExpense', entityId: rec.id, campaignId: rec.assignedCampaignId, oldValue: { status: 'pending' }, newValue: { status: rec.status, assignedCampaignId: rec.assignedCampaignId, assignedExpenseEventId: rec.assignedExpenseEventId }, reason: rec.resolutionNote, actor: actorOf(o), idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':resolve-audit' : '', now: o.now, relatedIds: [rec.assignedExpenseEventId].filter(Boolean) });
    if (audit.record) rec.auditEventIds = [...(rec.auditEventIds || []), audit.record.id];
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, record: rec, changed };
  }

  /* ---------- status transitions ---------- */
  function setLifecycle(db, tx, lifecycle, opts) {
    const o = opts || {};
    if (!['Running', 'Paused', 'Completed', 'Archived'].includes(lifecycle)) return { ok: false, error: 'invalid-lifecycle' };
    const old = { lifecycleStatus: lifecycleOf(tx), status: tx.status };
    if (lifecycle === 'Archived' && !(tx.status === 'Completed' || tx.status === 'Carry Forward')) return { ok: false, error: 'archive-requires-completed' };
    if (!o.confirmed && lifecycle === 'Archived') return { ok: false, error: 'confirmation-required' };
    tx.lifecycleStatus = lifecycle;
    /* v2.8.6 (S): archiving/completing closes the alarm RECORD too,
       not only the OS schedule — a Carry archive must never ring. */
    if ((lifecycle === 'Archived' || lifecycle === 'Completed') && tx.alarm && tx.alarm.enabled) tx.alarm.enabled = false;
    if (lifecycle === 'Completed' && tx.status !== 'Carry Forward') tx.status = 'Completed';
    if (lifecycle === 'Running' && tx.status === 'Completed') tx.status = 'Running';
    let changed = [{ type: 'tx', id: tx.id }];
    const audit = appendAudit(db, { action: 'campaign.lifecycle', entityType: 'campaign', entityId: tx.id, customerId: tx.customerId, campaignId: tx.id, oldValue: old, newValue: { lifecycleStatus: lifecycle, status: tx.status }, reason: o.reason || '', actor: actorOf(o), idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':lifecycle-audit' : '', now: o.now });
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, changed, tx };
  }

  /* ---------- migration dry-run tools (cloned data only by caller gate) ---------- */
  function numberingPlan(db, startNumber) {
    let n = Math.max(1, Math.floor(num(startNumber) || 1));
    return [...(db.tx || [])]
      .sort((a, b) => str(a.date).localeCompare(str(b.date)) || str(a.createdAt).localeCompare(str(b.createdAt)) || str(a.id).localeCompare(str(b.id)))
      .map(tx => {
        const customer = findCustomer(db, tx.customerId);
        return {
          campaignId: tx.id, campaignNumber: n, campaignCode: formatCampNumber(n++),
          customerId: tx.customerId, customerCode: customer ? displayCustomerCode(customer) : '',
          legacyPage: tx.page || '', date: tx.date || '', status: tx.status || 'Running',
          proposedName: tx.campaignName || ('Campaign ' + formatCampNumber(n - 1))
        };
      });
  }
  function snapshotFigures(db) {
    const perCampaign = {};
    for (const tx of db.tx || []) {
      const k = Core.calcTx(tx, db.settings);
      perCampaign[tx.id] = { paid: r2(k.paid), margin: r2(k.marginCost), net: r2(k.net), dollars: r2(k.dollars), used: r2(k.used), usedShown: r2(k.usedShown), remaining: r2(k.remaining), additionalProfit: r2(k.additionalProfit), status: k.status };
    }
    const perCustomer = {};
    for (const c of db.customers || []) {
      const s = Core.customerSummary(db, c); const f = customerThreeFigures(db, c);
      perCustomer[c.id] = { code: displayCustomerCode(c), paid: r2(s.paid), received: r2(s.received), used: r2(s.used), usedShown: r2(s.usedShown), remaining: r2(s.remaining), margin: r2(s.margin), status: s.status, ...f };
    }
    const fund = Core.fundSummary(db), need = Core.fundNeedExtra(db), profit = Core.profitSummary(db);
    return {
      perCampaign, perCustomer,
      global: {
        customers: (db.customers || []).length, campaigns: (db.tx || []).length,
        deposits: (db.deposits || []).length, expenseEvents: (db.expenseEvents || []).length,
        unmatchedPending: (db.unmatchedExpenses || []).filter(x => x.status === 'pending').length,
        fundLoaded: r2(fund.loaded), fundUsed: r2(fund.used), fundCredit: r2(fund.credit), fundRemaining: r2(fund.remaining),
        need: need.need, extra: need.extra, additionalProfit: profit.total
      }
    };
  }
  function reconciliationReport(beforeDb, afterDb) {
    const before = snapshotFigures(beforeDb), after = snapshotFigures(afterDb);
    const differences = [];
    function compare(scope, id, a, b) {
      const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
      for (const key of keys) {
        if (scope === 'global' && ['deposits', 'expenseEvents'].includes(key)) continue;
        const av = a ? a[key] : undefined, bv = b ? b[key] : undefined;
        if (typeof av === 'number' || typeof bv === 'number') {
          if (Math.abs(num(av) - num(bv)) > 0.005) differences.push({ scope, id, field: key, before: av, after: bv, difference: r2(num(bv) - num(av)) });
        } else if (av !== bv && ['status', 'code'].includes(key)) differences.push({ scope, id, field: key, before: av, after: bv });
      }
    }
    for (const id of new Set([...Object.keys(before.perCampaign), ...Object.keys(after.perCampaign)])) compare('campaign', id, before.perCampaign[id], after.perCampaign[id]);
    for (const id of new Set([...Object.keys(before.perCustomer), ...Object.keys(after.perCustomer)])) compare('customer', id, before.perCustomer[id], after.perCustomer[id]);
    compare('global', 'global', before.global, after.global);
    return { ok: differences.length === 0, toleranceUsd: 0.005, before, after, differences };
  }
  function dryRunOpening(db, opts) {
    const clone = JSON.parse(JSON.stringify(db));
    Core.ensure(clone); ensureCollections(clone);
    let changed = [];
    for (const tx of clone.tx || []) {
      const r = ensureOpeningRecords(clone, tx, { ...(opts || {}), migrationId: (opts && opts.migrationId) || 'dry-run-opening' });
      if (!r.ok) return { ok: false, error: r.error, campaignId: tx.id };
      changed = mergeChanged(changed, r.changed);
    }
    const report = reconciliationReport(db, clone);
    return { ok: report.ok, clone, changed, report, numbering: numberingPlan(clone, (opts && opts.startCampaignNumber) || 1) };
  }
  function phoneDigits(v) { return str(v).replace(/\D/g, ''); }
  function mergePlan(db, survivingId, duplicateId, opts) {
    const o = opts || {};
    const surviving = findCustomer(db, survivingId), duplicate = findCustomer(db, duplicateId);
    if (!surviving || !duplicate) return { ok: false, error: 'customer-not-found' };
    if (survivingId === duplicateId) return { ok: false, error: 'same-customer' };
    const rawPhoneConflict = !!(str(surviving.phone).trim() && str(duplicate.phone).trim() && str(surviving.phone).trim() !== str(duplicate.phone).trim());
    const samePhoneDigits = !!(phoneDigits(surviving.phone) && phoneDigits(surviving.phone) === phoneDigits(duplicate.phone));
    const phonePolicy = o.phonePolicy || '';
    const phoneConflict = rawPhoneConflict && !(phonePolicy === 'same-digits' && samePhoneDigits) && phonePolicy !== 'primary-plus-note';
    return {
      ok: !phoneConflict, error: phoneConflict ? 'phone-conflict' : '',
      surviving: { id: surviving.id, code: displayCustomerCode(surviving), name: surviving.name, page: surviving.page || '', phone: surviving.phone || '' },
      duplicate: { id: duplicate.id, code: displayCustomerCode(duplicate), name: duplicate.name, page: duplicate.page || '', phone: duplicate.phone || '' },
      campaigns: (db.tx || []).filter(t => t.customerId === duplicateId).map(t => ({ id: t.id, campaignNumber: displayCampaignNumber(t), campaignName: t.campaignName || '', page: t.page || '', status: t.status })),
      heldEntries: Core.heldEntries(duplicate).map(e => ({ amount: e.amount, sourceTxId: e.sourceTxId })),
      retiredCode: displayCustomerCode(duplicate), phoneConflict, rawPhoneConflict, samePhoneDigits, phonePolicy
    };
  }
  function applyMerge(db, survivingId, duplicateId, opts) {
    ensureCollections(db);
    const o = opts || {};
    if (!o.approved || !o.migrationId) return { ok: false, error: 'approval-and-migration-id-required' };
    const plan = mergePlan(db, survivingId, duplicateId, o);
    if (!plan.ok) return plan;
    const surviving = findCustomer(db, survivingId), duplicate = findCustomer(db, duplicateId);
    let changed = [];
    const movedCampaignIds = [], movedHeldSourceTxIds = [];
    for (const tx of db.tx || []) {
      if (tx.customerId !== duplicateId) continue;
      tx.legacyCustomerId = duplicateId; tx.legacyCustomerCode = duplicate.code || ''; tx.legacyPage = tx.page || duplicate.page || '';
      tx.customerId = survivingId; tx.migrationId = o.migrationId;
      movedCampaignIds.push(tx.id); changedPush(changed, 'tx', tx.id);
      /* D3 append-only history is never rewritten. Deposit/expense
         customerId stays as the original (legacy) customer provenance;
         campaignId + tx.legacyCustomerId + merge audit prove ownership. */
    }
    if (!Array.isArray(surviving.carriedForward)) surviving.carriedForward = [];
    for (const e of Core.heldEntries(duplicate)) { surviving.carriedForward.push(e); movedHeldSourceTxIds.push(e.sourceTxId); }
    if (!Array.isArray(surviving.mergedFrom)) surviving.mergedFrom = [];
    surviving.mergedFrom.push({
      id: duplicate.id, code: duplicate.code || '', name: duplicate.name || '', page: duplicate.page || '', pageUrl: duplicate.pageUrl || '',
      phone: duplicate.phone || '', mergedAt: nowISO(o), migrationId: o.migrationId, approvedBy: o.approvedBy || 'user',
      movedCampaignIds, movedHeldSourceTxIds
    });
    surviving.identityVersion = 2;
    if (!surviving.phone && duplicate.phone) surviving.phone = duplicate.phone;
    if (o.phonePolicy === 'primary-plus-note' && duplicate.phone && phoneDigits(duplicate.phone) !== phoneDigits(surviving.phone)) {
      const label = o.secondaryPhoneLabel || 'Secondary phone';
      const noteLine = label + ' (' + (duplicate.code || duplicate.id) + ', merged ' + nowISO(o).slice(0, 10) + '): ' + duplicate.phone;
      const existingNote = str(surviving.note).trim();
      if (!existingNote.split('\n').includes(noteLine)) surviving.note = existingNote ? existingNote + '\n' + noteLine : noteLine;
      if (!Array.isArray(surviving.phoneNotes)) surviving.phoneNotes = [];
      if (!surviving.phoneNotes.some(x => x && x.phone === duplicate.phone && x.sourceCustomerCode === (duplicate.code || ''))) {
        surviving.phoneNotes.push({ label, phone: duplicate.phone, sourceCustomerId: duplicate.id, sourceCustomerCode: duplicate.code || '', sourcePage: duplicate.page || '', migrationId: o.migrationId, notedAt: nowISO(o) });
      }
    }
    db.customers = db.customers.filter(c => c.id !== duplicateId);
    if (duplicate.code && !db.settings.retiredCustomerCodes.includes(duplicate.code)) db.settings.retiredCustomerCodes.push(duplicate.code);
    changedPush(changed, 'customers', surviving.id);
    const audit = appendAudit(db, { action: 'customer.merge', entityType: 'customer', entityId: surviving.id, customerId: surviving.id, oldValue: plan.duplicate, newValue: { survivingCode: surviving.code, retiredCode: duplicate.code, movedCampaignIds }, reason: o.reason || 'Approved duplicate merge', actor: actorOf(o), migrationId: o.migrationId, idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':merge-audit' : '', now: o.now, relatedIds: movedCampaignIds });
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, plan, movedCampaignIds, deletedCustomerId: duplicateId, retiredCode: duplicate.code || '', changed };
  }
  function rollbackMerge(db, survivingId, duplicateCode, opts) {
    ensureCollections(db);
    const o = opts || {};
    const surviving = findCustomer(db, survivingId);
    if (!surviving || !Array.isArray(surviving.mergedFrom)) return { ok: false, error: 'no-merge-provenance' };
    const prov = surviving.mergedFrom.find(m => m.code === duplicateCode);
    if (!prov) return { ok: false, error: 'provenance-not-found' };
    const restored = { id: prov.id, code: prov.code, codeStatus: 'assigned', name: prov.name, page: prov.page, pageUrl: prov.pageUrl, phone: prov.phone, carriedForward: [] };
    let changed = [];
    for (const tx of db.tx || []) {
      if (!(prov.movedCampaignIds || []).includes(tx.id)) continue;
      tx.customerId = prov.id; changedPush(changed, 'tx', tx.id);
      /* Append-only customerId was never rewritten, so rollback does
         not rewrite it either. */
    }
    const heldIds = prov.movedHeldSourceTxIds || [];
    restored.carriedForward = (surviving.carriedForward || []).filter(e => heldIds.includes(e.sourceTxId));
    surviving.carriedForward = (surviving.carriedForward || []).filter(e => !heldIds.includes(e.sourceTxId));
    db.customers.push(restored);
    db.settings.retiredCustomerCodes = (db.settings.retiredCustomerCodes || []).filter(c => c !== duplicateCode);
    changedPush(changed, 'customers', surviving.id); changedPush(changed, 'customers', restored.id);
    const audit = appendAudit(db, { action: 'customer.merge-rollback', entityType: 'customer', entityId: restored.id, customerId: restored.id, newValue: { restoredCode: duplicateCode, movedCampaignIds: prov.movedCampaignIds || [] }, reason: o.reason || 'Merge rollback', actor: actorOf(o), migrationId: o.migrationId, idempotencyKey: o.idempotencyKey ? o.idempotencyKey + ':rollback-audit' : '', now: o.now });
    changed = mergeChanged(changed, audit.changed);
    return { ok: true, restored, changed };
  }

  /* ---------- approved final migration (v2.8.0) ----------
     One reviewed mechanism for the two known duplicate identities.
     It is deliberately NOT a generic merge-anyone tool: codes, order
     and phone treatment are fixed by the approved spec/user decision.
       Stage faisal: seed numbering + opening lots/events for every
         historical campaign, then CUST-012 -> CUST-003.
       Stage shahin: CUST-010 -> CUST-005; Hotel number stays primary,
         Agro number is preserved as a labelled customer note.
     Local apply is clone-first/all-or-nothing. Firestore reservation
     and retirement seeding is done by the app adapter BEFORE this
     local apply (seedMigrationNumbering), using the exact plan this
     module returns; rerunning either side is idempotent. */
  const MIGRATION_STAGES = {
    faisal: { stage: 'faisal', survivingCode: 'CUST-003', duplicateCode: 'CUST-012', phonePolicy: 'same-digits' },
    shahin: { stage: 'shahin', survivingCode: 'CUST-005', duplicateCode: 'CUST-010', phonePolicy: 'primary-plus-note', secondaryPhoneLabel: 'Agro Resort phone' }
  };
  function customerByCode(db, code) {
    return (db.customers || []).find(c => str(c.code).trim().toUpperCase() === code) || null;
  }
  function migrationStageDone(db, stage) {
    const def = MIGRATION_STAGES[stage]; if (!def) return false;
    const surviving = customerByCode(db, def.survivingCode);
    return !!(surviving && Array.isArray(surviving.mergedFrom) &&
      surviving.mergedFrom.some(m => m && m.code === def.duplicateCode) &&
      !customerByCode(db, def.duplicateCode));
  }
  function migrationStatus(db) {
    const assigned = (db.tx || []).filter(tx => num(tx.campaignNumber) > 0).length;
    return {
      faisalDone: migrationStageDone(db, 'faisal'),
      shahinDone: migrationStageDone(db, 'shahin'),
      customers: (db.customers || []).length,
      campaigns: (db.tx || []).length,
      assignedCampaigns: assigned,
      openingLots: (db.deposits || []).filter(d => str(d.idempotencyKey).includes(':opening-lot:') || str(d.idempotencyKey).startsWith('opening-lot:')).length,
      openingExpenses: (db.expenseEvents || []).filter(e => e.kind === 'opening-legacy').length,
      retiredCustomerCodes: [...((db.settings && db.settings.retiredCustomerCodes) || [])],
      spendMatchMode: (db.settings && db.settings.spendMatchMode) || 'legacy-page'
    };
  }
  function migrationReservations(db, numbering) {
    const reservations = [];
    for (const c of [...(db.customers || [])].sort((a, b) => str(a.code).localeCompare(str(b.code)))) {
      const m = /^CUST-(\d+)$/.exec(str(c.code).trim().toUpperCase());
      if (!m) continue;
      reservations.push({
        requestId: 'migration-v280-customer-' + c.id, kind: 'customer', internalId: c.id,
        assignedNumber: parseInt(m[1], 10), code: str(c.code).trim().toUpperCase()
      });
    }
    /* After a merge the duplicate customer row is gone, but its code
       reservation must still be part of the idempotent seed plan. */
    for (const def of Object.values(MIGRATION_STAGES)) {
      const surviving = customerByCode(db, def.survivingCode);
      const prov = surviving && Array.isArray(surviving.mergedFrom)
        ? surviving.mergedFrom.find(m => m && m.code === def.duplicateCode) : null;
      if (prov && !reservations.some(r => r.code === def.duplicateCode)) {
        reservations.push({
          requestId: 'migration-v280-customer-' + prov.id, kind: 'customer', internalId: prov.id,
          assignedNumber: parseInt(def.duplicateCode.slice(5), 10), code: def.duplicateCode
        });
      }
    }
    for (const row of numbering || []) {
      reservations.push({
        requestId: 'migration-v280-campaign-' + row.campaignId, kind: 'campaign', internalId: row.campaignId,
        assignedNumber: row.campaignNumber, code: row.campaignCode
      });
    }
    return reservations;
  }
  function migrationReconciliation(beforeDb, afterDb, mergedPairs) {
    const before = snapshotFigures(beforeDb), after = snapshotFigures(afterDb);
    const differences = [];
    const numericKeys = ['paid', 'margin', 'net', 'dollars', 'used', 'usedShown', 'remaining', 'additionalProfit'];
    for (const id of new Set([...Object.keys(before.perCampaign), ...Object.keys(after.perCampaign)])) {
      const a = before.perCampaign[id], b = after.perCampaign[id];
      if (!a || !b) { differences.push({ scope: 'campaign', id, field: 'exists', before: !!a, after: !!b }); continue; }
      for (const key of numericKeys) {
        if (Math.abs(num(a[key]) - num(b[key])) > 0.005) {
          differences.push({ scope: 'campaign', id, field: key, before: a[key], after: b[key], difference: r2(num(b[key]) - num(a[key])) });
        }
      }
      if (a.status !== b.status) differences.push({ scope: 'campaign', id, field: 'status', before: a.status, after: b.status });
    }
    const mergedDuplicateIds = new Set((mergedPairs || []).map(x => x.duplicateId));
    const customerNumeric = ['paid', 'received', 'used', 'usedShown', 'remaining', 'margin', 'overallRemaining', 'overallDue', 'heldCarryForward'];
    for (const pair of mergedPairs || []) {
      const a = before.perCustomer[pair.survivingId], d = before.perCustomer[pair.duplicateId], b = after.perCustomer[pair.survivingId];
      if (!a || !d || !b) { differences.push({ scope: 'customer', id: pair.survivingId, field: 'exists', before: !!(a && d), after: !!b }); continue; }
      for (const key of customerNumeric) {
        const expected = r2(num(a[key]) + num(d[key]));
        if (Math.abs(expected - num(b[key])) > 0.005) {
          differences.push({ scope: 'customer', id: pair.survivingId, field: key, before: expected, after: b[key], difference: r2(num(b[key]) - expected) });
        }
      }
    }
    for (const id of Object.keys(before.perCustomer)) {
      if (mergedDuplicateIds.has(id) || (mergedPairs || []).some(x => x.survivingId === id)) continue;
      const a = before.perCustomer[id], b = after.perCustomer[id];
      if (!b) { differences.push({ scope: 'customer', id, field: 'exists', before: true, after: false }); continue; }
      for (const key of customerNumeric) {
        if (Math.abs(num(a[key]) - num(b[key])) > 0.005) {
          differences.push({ scope: 'customer', id, field: key, before: a[key], after: b[key], difference: r2(num(b[key]) - num(a[key])) });
        }
      }
    }
    const globalKeys = ['campaigns', 'unmatchedPending', 'fundLoaded', 'fundUsed', 'fundCredit', 'fundRemaining', 'need', 'extra', 'additionalProfit'];
    for (const key of globalKeys) {
      if (Math.abs(num(before.global[key]) - num(after.global[key])) > 0.005) {
        differences.push({ scope: 'global', id: 'global', field: key, before: before.global[key], after: after.global[key], difference: r2(num(after.global[key]) - num(before.global[key])) });
      }
    }
    const expectedCustomers = before.global.customers - (mergedPairs || []).length;
    if (after.global.customers !== expectedCustomers) {
      differences.push({ scope: 'global', id: 'global', field: 'customers', before: expectedCustomers, after: after.global.customers });
    }
    return { ok: differences.length === 0, toleranceUsd: 0.005, before, after, differences };
  }
  function applyMigrationInternal(db, opts) {
    const o = opts || {};
    const stage = str(o.stage || 'all').toLowerCase();
    if (!['faisal', 'shahin', 'all'].includes(stage)) return { ok: false, error: 'invalid-migration-stage' };
    if (!o.approved || !o.migrationId) return { ok: false, error: 'approval-and-migration-id-required' };
    if (o.expectedCustomerCount != null && Number(o.expectedCustomerCount) !== (db.customers || []).length) {
      return { ok: false, error: 'migration-count-mismatch', field: 'customers', expected: Number(o.expectedCustomerCount), actual: (db.customers || []).length };
    }
    if (o.expectedCampaignCount != null && Number(o.expectedCampaignCount) !== (db.tx || []).length) {
      return { ok: false, error: 'migration-count-mismatch', field: 'campaigns', expected: Number(o.expectedCampaignCount), actual: (db.tx || []).length };
    }
    const conflicts = identityConflicts(db);
    if (conflicts.length) return { ok: false, error: 'identity-conflict', conflicts };
    const stages = stage === 'all' ? ['faisal', 'shahin'] : [stage];
    if (stage === 'shahin' && !migrationStageDone(db, 'faisal')) return { ok: false, error: 'faisal-stage-required' };
    let changed = [], tombstones = [], merges = [], mergedPairs = [];
    const numbering = numberingPlan(db, 1);
    const reservations = migrationReservations(db, numbering);
    const maxCustomerNumber = reservations.filter(r => r.kind === 'customer').reduce((m, r) => Math.max(m, r.assignedNumber), 0);
    const nextCustomerNumber = Math.max(num(db.settings.nextCustomerNumber), maxCustomerNumber + 1);
    const nextCampaignNumber = Math.max(num(db.settings.nextCampaignNumber), numbering.length + 1);
    const retirements = stages.map(name => {
      const def = MIGRATION_STAGES[name];
      const surviving = customerByCode(db, def.survivingCode);
      return { code: def.duplicateCode, kind: 'customer', mergedIntoInternalId: surviving ? surviving.id : '', reason: 'Approved duplicate customer merge ' + def.duplicateCode + ' into ' + def.survivingCode };
    });
    /* Numbering + opening records are part of the Faisal stage (and
       therefore of 'all'). A Shahin-only rerun never renumbers. */
    if (stages.includes('faisal')) {
      for (const row of numbering) {
        const tx = findTx(db, row.campaignId);
        if (num(tx.campaignNumber) > 0 && num(tx.campaignNumber) !== row.campaignNumber) {
          return { ok: false, error: 'campaign-number-mismatch', campaignId: tx.id, existing: tx.campaignNumber, planned: row.campaignNumber };
        }
      }
      for (const row of numbering) {
        const tx = findTx(db, row.campaignId);
        if (num(tx.campaignNumber) !== row.campaignNumber || tx.campaignNumberStatus !== 'assigned') {
          tx.campaignNumber = row.campaignNumber;
          tx.campaignNumberStatus = 'assigned';
          tx.migrationId = o.migrationId;
          changedPush(changed, 'tx', tx.id);
        }
        if (!tx.lifecycleStatus) tx.lifecycleStatus = lifecycleOf(tx);
        if (!tx.metaBindingStatus) tx.metaBindingStatus = 'unbound';
        if (tx.metaCampaignId == null) tx.metaCampaignId = '';
      }
      db.settings.nextCustomerNumber = nextCustomerNumber;
      db.settings.nextCampaignNumber = nextCampaignNumber;
      for (const tx of db.tx || []) {
        const r = ensureOpeningRecords(db, tx, {
          actor: actorOf(o), migrationId: o.migrationId, now: o.now,
          idempotencyKey: o.migrationId, reason: 'Approved final migration opening records'
        });
        if (!r.ok) return { ok: false, error: r.error || 'opening-records-failed', campaignId: tx.id };
        changed = mergeChanged(changed, r.changed);
        const inv = validateCampaignInvariants(db, tx);
        if (!inv.ok) return { ok: false, error: 'campaign-invariant-failed', campaignId: tx.id, errors: inv.errors };
      }
      const audit = appendAudit(db, {
        action: 'migration.numbering-opening', entityType: 'migration', entityId: o.migrationId,
        newValue: { campaigns: numbering.length, firstCampaign: numbering.length ? numbering[0].campaignCode : '', lastCampaign: numbering.length ? numbering[numbering.length - 1].campaignCode : '', nextCustomerNumber, nextCampaignNumber },
        reason: o.reason || 'Approved final migration numbering and opening records',
        actor: actorOf(o), migrationId: o.migrationId,
        idempotencyKey: o.migrationId + ':numbering-opening-audit', now: o.now,
        relatedIds: numbering.map(x => x.campaignId)
      });
      changed = mergeChanged(changed, audit.changed);
    }
    for (const name of stages) {
      const def = MIGRATION_STAGES[name];
      if (migrationStageDone(db, name)) {
        merges.push({ stage: name, duplicate: true, survivingCode: def.survivingCode, retiredCode: def.duplicateCode, movedCampaignIds: [] });
        continue;
      }
      const surviving = customerByCode(db, def.survivingCode);
      const duplicate = customerByCode(db, def.duplicateCode);
      if (!surviving || !duplicate) return { ok: false, error: 'migration-customer-not-found', stage: name, survivingCode: def.survivingCode, duplicateCode: def.duplicateCode };
      const r = applyMerge(db, surviving.id, duplicate.id, {
        approved: true, migrationId: o.migrationId, approvedBy: o.approvedBy || 'user',
        reason: o.reason || ('Approved final migration: ' + def.duplicateCode + ' into ' + def.survivingCode),
        actor: actorOf(o), now: o.now, phonePolicy: def.phonePolicy,
        secondaryPhoneLabel: def.secondaryPhoneLabel,
        idempotencyKey: o.migrationId + ':' + name
      });
      if (!r.ok) return { ok: false, error: r.error || 'merge-failed', stage: name, plan: r };
      changed = mergeChanged(changed, r.changed);
      tombstones.push({ type: 'customers', id: duplicate.id });
      mergedPairs.push({ survivingId: surviving.id, duplicateId: duplicate.id });
      merges.push({
        stage: name, duplicate: false, survivingId: surviving.id, survivingCode: def.survivingCode,
        deletedCustomerId: duplicate.id, retiredCode: def.duplicateCode, movedCampaignIds: r.movedCampaignIds
      });
    }
    db.settings.nextCustomerNumber = Math.max(num(db.settings.nextCustomerNumber), nextCustomerNumber);
    db.settings.nextCampaignNumber = Math.max(num(db.settings.nextCampaignNumber), nextCampaignNumber);
    return {
      ok: true, stage, migrationId: o.migrationId, changed, tombstones, merges, mergedPairs,
      numbering, reservations, retirements, nextCustomerNumber, nextCampaignNumber,
      duplicate: merges.length > 0 && merges.every(m => m.duplicate) && changed.length === 0,
      status: migrationStatus(db)
    };
  }
  function migrationPreview(db, opts) {
    const clone = JSON.parse(JSON.stringify(db || {}));
    Core.ensure(clone); ensureCollections(clone);
    const before = JSON.parse(JSON.stringify(clone));
    const r = applyMigrationInternal(clone, { ...(opts || {}), approved: true, migrationId: (opts && opts.migrationId) || 'v280-final-migration' });
    if (!r.ok) return { ...r, preview: true, statusBefore: migrationStatus(before) };
    const report = migrationReconciliation(before, clone, r.mergedPairs);
    return {
      ok: report.ok, preview: true, stage: r.stage, migrationId: r.migrationId,
      error: report.ok ? '' : 'migration-reconciliation-failed',
      numbering: r.numbering, reservations: r.reservations, retirements: r.retirements,
      nextCustomerNumber: r.nextCustomerNumber, nextCampaignNumber: r.nextCampaignNumber,
      merges: r.merges, tombstones: r.tombstones, duplicate: r.duplicate,
      statusBefore: migrationStatus(before), statusAfter: migrationStatus(clone),
      report: { ok: report.ok, toleranceUsd: report.toleranceUsd, differences: report.differences, before: report.before.global, after: report.after.global },
      survivingFigures: Object.fromEntries((r.mergedPairs || []).map(pair => [pair.survivingId, report.after.perCustomer[pair.survivingId]]))
    };
  }
  function applyMigration(db, opts) {
    const before = JSON.parse(JSON.stringify(db || {}));
    Core.ensure(before); ensureCollections(before);
    const clone = JSON.parse(JSON.stringify(before));
    const r = applyMigrationInternal(clone, opts || {});
    if (!r.ok) return r;
    const report = migrationReconciliation(before, clone, r.mergedPairs);
    if (!report.ok) {
      return { ok: false, error: 'migration-reconciliation-failed', differences: report.differences, stage: r.stage, migrationId: r.migrationId };
    }
    /* All-or-nothing local commit: only a fully reconciled clone
       replaces the live db object (same object identity for app.js). */
    for (const key of Object.keys(db)) delete db[key];
    Object.assign(db, clone);
    return {
      ...r,
      report: { ok: true, toleranceUsd: report.toleranceUsd, differences: [], before: report.before.global, after: report.after.global },
      survivingFigures: Object.fromEntries((r.mergedPairs || []).map(pair => [pair.survivingId, report.after.perCustomer[pair.survivingId]]))
    };
  }

  return {
    APPEND_ONLY, formatCampNumber, formatCustCode, parseCampNumber,
    isPendingCustomer, isPendingCampaign, displayCustomerCode, displayCampaignNumber, campaignLabel,
    preparePendingCustomer, preparePendingCampaign, lifecycleOf, cutoverEligibility, identityConflicts, assignReservedNumber,
    appendAudit, lotDerived, campaignLots, activeLots, hasLots, campaignEvents, campaignAllocations,
    lotBalances, campaignLotTotals, syncTxProjection, validateCampaignInvariants,
    allocationPlan, releasePlan, openingLotInput, recordDepositLot, ensureOpeningRecords,
    expenseEligibility, recordExpense, correctExpense, refundDeposit,
    depositCorrectionPreview, correctDeposit, backdatedPreview, reallocateByBusinessDate, newReservationRequestId,
    remainingSlices, applyCarryForward, carryForwardSplit, consumeCarryForward, voidCarryForward,
    customerThreeFigures, campaignAlertRows, pickerCampaigns,
    bindingConfirmationData, bindMetaCampaign, unbindMetaCampaign, resolveMetaExpense,
    createUnmatched, recordAutomatedMetaSpend, resolveUnmatched, setLifecycle,
    numberingPlan, snapshotFigures, reconciliationReport, dryRunOpening,
    mergePlan, applyMerge, rollbackMerge, migrationStatus, migrationPreview, applyMigration, ensureCollections, mergeChanged
  };
});
