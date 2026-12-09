'use strict';
/* CM Software v2.7.0 — Drive token expiry (item d, item 43 NOT fixed).
   User report (10 Dec 2026, ~03:00, real device — ground truth):
   she signed in a little while ago (or the app asked for automatic
   sign-in), and AFTER signing in it still says something has
   expired — signing in again shows the SAME notification, in RED.
   Re-sign-in does NOT clear the expired state.
   Proven defects (code reading):
   - D1 stale state: bridgeState.lastError was cleared ONLY by
     setBridgeError(null) after a successful Drive call — never by a
     successful sign-in/re-auth. After re-auth, no Drive call was
     forced: ensureDriveToken success called scheduleFirstBridgeCycle
     (5000), but that was a NO-OP if the timer was already set or
     firstBridgeCycleDone was true. Signing in via Settings/gate left
     the expired banner/toast in place.
   - D2 silent recovery never attempted when the token was simply
     missing: the auto cycle's ensureDriveToken({interactive:false})
     returned false immediately without trying silent refresh;
     trySilentDriveReauth/refreshDriveToken were only reachable after
     a 401 via tryRecoverDriveAuth.
   - D3 the scheduleFirstBridgeCycle no-op (same fix as D1).
   Fixes under test here (all in src/app.js; token stays memory-only,
   never written to disk; no Firebase Auth behaviour change):
   - clearStaleDriveError() clears lastError + lastReauthError on
     every fresh token (ensureDriveToken, authGoogle, authLinkGoogle,
     redirect return) and a verifying bridge cycle is FORCED 5s later
     (scheduleFirstBridgeCycle(delayMs, force)) — a genuinely bad new
     token re-surfaces its own error in that cycle.
   - trySilentDriveRefresh() (phone native refresh, PC prompt:'none')
     is attempted in the no-token branches of runBridgeCycle and
     refreshBridgeStateFile before giving up — no popups.
   The exact user regression (401 lastError -> re-auth -> banner
   GONE, no red toast) is verified in the headless smoke probe, not
   here: the app bundle needs a DOM + the mocked Drive server. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');

let passed = 0;
const pending = [];
function check(name, fn) {
  const r = fn();
  if (r && typeof r.then === 'function') return r.then(() => { passed++; console.log('PASS ' + name); });
  passed++;
  console.log('PASS ' + name);
}
function chk(name, fn) { pending.push(check(name, fn)); }

chk('D1: clearStaleDriveError clears the expired state (lastError + lastReauthError) via setBridgeError(null)', () => {
  assert.ok(appSrc.includes('function clearStaleDriveError()'), 'clearStaleDriveError helper exists');
  const fn = appSrc.slice(appSrc.indexOf('function clearStaleDriveError()'), appSrc.indexOf('function setBridgeError'));
  assert.ok(fn.includes('driveState.lastReauthError = null;'), 'lastReauthError cleared');
  assert.ok(fn.includes('setBridgeError(null);'), 'lastError cleared (and the banner hides via renderBridgeBanner)');
});

chk('D1+D3: scheduleFirstBridgeCycle(delayMs, force) actually reschedules when forced', () => {
  const fn = appSrc.slice(appSrc.indexOf('function scheduleFirstBridgeCycle'), appSrc.indexOf('function bridgeDeps'));
  assert.ok(fn.includes('function scheduleFirstBridgeCycle(delayMs, force)'), 'force parameter exists');
  assert.ok(fn.includes('if (!force && (firstBridgeCycleDone || firstBridgeCycleTimer)) return;'), 'non-forced call is still a no-op when done/pending');
  assert.ok(fn.includes('if (firstBridgeCycleTimer) { clearTimeout(firstBridgeCycleTimer); firstBridgeCycleTimer = null; }'), 'forced call clears a pending timer');
  assert.ok(fn.includes('if (force) firstBridgeCycleDone = false;'), 'forced call resets the done flag so the cycle really runs');
});

chk('D1: every fresh-token path clears the stale error AND forces a verifying cycle in 5s', () => {
  const sites = [
    ['ensureDriveToken success', appSrc.slice(appSrc.indexOf('async function ensureDriveToken'), appSrc.indexOf('function driveErrorText'))],
    ['authGoogle success', appSrc.slice(appSrc.indexOf('authGoogle: async'), appSrc.indexOf('authLinkGoogle: async'))],
    ['authLinkGoogle success', appSrc.slice(appSrc.indexOf('authLinkGoogle: async'), appSrc.indexOf('authLogout: async'))],
  ];
  for (const [name, body] of sites) {
    assert.ok(body.includes('clearStaleDriveError();'), name + ' clears the stale expired state');
    assert.ok(body.includes('scheduleFirstBridgeCycle(5000, true);'), name + ' forces a verifying cycle in 5s');
  }
  const boot = appSrc.slice(appSrc.indexOf('handleGoogleRedirectResult();'));
  assert.ok(boot.includes('clearStaleDriveError(); scheduleFirstBridgeCycle(5000, true);'), 'redirect return (boot) also clears + forces a verifying cycle');
});

chk('D2: trySilentDriveRefresh tries native refresh first, then the silent web re-auth — never a popup', () => {
  assert.ok(appSrc.includes('async function trySilentDriveRefresh()'), 'trySilentDriveRefresh exists');
  const fn = appSrc.slice(appSrc.indexOf('async function trySilentDriveRefresh()'), appSrc.indexOf('/* v2.4.2 (F2 partial + F3)'));
  assert.ok(fn.includes('FirebaseSync.refreshDriveToken'), 'phone native refresh tried first');
  assert.ok(fn.indexOf('refreshDriveToken') < fn.indexOf('trySilentDriveReauth'), 'order: native refresh first, silent web re-auth second');
  assert.ok(fn.includes('trySilentDriveReauth()'), 'PC prompt:none silent re-auth as the second path');
  assert.ok(!fn.includes('reauthGoogleForDrive'), 'no interactive re-auth (popup/consent) in the silent path');
  assert.ok(fn.includes('markDriveTokenFlag()'), 'token flag refreshed on success');
});

chk('D2: the no-token branches try silent refresh before giving up (runBridgeCycle + refreshBridgeStateFile)', () => {
  const cyc = appSrc.slice(appSrc.indexOf('async function runBridgeCycle'), appSrc.indexOf('async function driveRestoreFromDrive'));
  const noToken = cyc.slice(cyc.indexOf('if (!driveToken())'), cyc.indexOf("noteCycleSkipped('not-linked'"));
  assert.ok(noToken.includes('trySilentDriveRefresh()'), 'runBridgeCycle tries silent refresh when the token is missing');
  assert.ok(noToken.indexOf('trySilentDriveRefresh()') < noToken.indexOf('ensureDriveToken'), 'silent refresh comes BEFORE the interactive ensureDriveToken');
  const st = appSrc.slice(appSrc.indexOf('async function refreshBridgeStateFile'), appSrc.indexOf('function scheduleFirstBridgeCycle'));
  const stNoToken = st.slice(st.indexOf('if (!driveToken())'), st.indexOf('for (let attempt = 0; attempt < 2; attempt++)'));
  assert.ok(stNoToken.includes('trySilentDriveRefresh()'), 'refreshBridgeStateFile tries silent refresh when the token is missing');
  assert.ok(stNoToken.indexOf('trySilentDriveRefresh()') < stNoToken.indexOf('ensureDriveToken'), 'silent refresh comes BEFORE ensureDriveToken there too');
});

chk('guards: token stays memory-only; existing recovery (401 -> clear dead token -> silent -> interactive, at most once) untouched', () => {
  /* The token VALUE is never written to disk: the only
     'cmsdb_drive_token' write is the presence flag '1' (see
     markDriveTokenFlag), never the token string itself. */
  assert.ok(!/localStorage\.setItem\([^)]*driveToken\(\)/i.test(appSrc), 'driveToken() value is never written to localStorage');
  assert.ok(!/localStorage\.setItem\([^)]*_googleAccessToken/i.test(appSrc), 'the in-memory token is never written to localStorage');
  assert.ok(appSrc.includes("localStorage.setItem('cmsdb_drive_token', '1')"), 'only the presence flag is stored (never the token)');
  const rec = appSrc.slice(appSrc.indexOf('async function tryRecoverDriveAuth'));
  assert.ok(rec.includes('clearGoogleAccessToken'), 'recovery still clears the dead token first');
  assert.ok(rec.includes('refreshDriveToken'), 'recovery still tries native refresh');
  assert.ok(rec.includes('trySilentDriveReauth()'), 'recovery still tries silent web re-auth');
  const cyc = appSrc.slice(appSrc.indexOf('async function runBridgeCycle'), appSrc.indexOf('async function driveRestoreFromDrive'));
  assert.ok(cyc.includes('for (let attempt = 0; attempt < 2; attempt++)'), 'cycle still retries at most once');
  const edt = appSrc.slice(appSrc.indexOf('async function ensureDriveToken'), appSrc.indexOf('function driveErrorText'));
  assert.ok(edt.includes('if (!interactive) return false;'), 'ensureDriveToken still refuses popups for non-interactive callers');
});

Promise.all(pending).then(() => console.log(`drive-token-270 tests passed (${passed} checks)`));
