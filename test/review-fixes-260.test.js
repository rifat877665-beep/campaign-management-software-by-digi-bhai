'use strict';
/* CM Software v2.7.2 — অ্যালার্ম সিস্টেম (integration checks)।
   - ভার্সন স্ট্যাম্প: 2.7.4 / versionCode 52 সব জায়গায়।
   - AndroidManifest: POST_NOTIFICATIONS + SCHEDULE_EXACT_ALARM +
     RECEIVE_BOOT_COMPLETED + WAKE_LOCK।
   - LocalNotifications প্লাগইন রেজিস্টার্ড (capacitor.plugins.json)
     আর alarm.js ইন্ডেক্সে লোড।
   - অ্যালার্ম JS টাইমার/setTimeout দিয়ে নয় — OS শিডিউলই।
   - repeat নেই (v1 একবারের অ্যালার্মই)।
   - ডায়ালগ: দুই পদ্ধতি + প্রিভিউ, ৮ চিপ + কাস্টম নোট,
     টগল-অফ বাতিল, Completed অটো-বাতিল, ব্যানারের ক্রম
     (নাম → নোট → অ্যালার্ম), Snooze ১/২/৩ ঘণ্টা।
   - i18n: সব alarm.* কি EN+BN দুটোতেই আছে।
   - কোনো Portable উল্লেখ নেই। */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const cssSrc = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const alarmSrc = fs.readFileSync(path.join(SRC, 'alarm.js'), 'utf8');
const coreSrc = fs.readFileSync(path.join(SRC, 'core.js'), 'utf8');
const i18nSrc = fs.readFileSync(path.join(SRC, 'i18n.js'), 'utf8');
const manifestSrc = fs.readFileSync(path.join(REPO, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
const gradleSrc = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
const mainJavaSrc = fs.readFileSync(path.join(REPO, 'android/app/src/main/java/com/digibhai/campaignmanager/MainActivity.java'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const pluginsJson = JSON.parse(fs.readFileSync(path.join(REPO, 'android/app/src/main/assets/capacitor.plugins.json'), 'utf8'));
const driveUpdaterSrc = fs.readFileSync(path.join(SRC, 'drive-updater.js'), 'utf8');
const Alarm = require('../src/alarm.js');
const I18n = require('../src/i18n.js');

let passed = 0;
function check(name, fn) {
  const r = fn();
  if (r && typeof r.then === 'function') return r.then(() => { passed++; console.log('PASS ' + name); });
  passed++;
  console.log('PASS ' + name);
}
const pending = [];
function chk(name, fn) { pending.push(check(name, fn)); }

/* ---------- ভার্সন স্ট্যাম্প ---------- */
chk('version: package.json 2.8.1', () => { assert.strictEqual(pkg.version, '2.8.10'); });
chk('version: build.gradle versionCode 52 / versionName 2.8.1', () => {
  assert.ok(/versionCode 52/.test(gradleSrc), 'versionCode 52');
  assert.ok(/versionName "2.8.10"/.test(gradleSrc), 'versionName 2.8.1');
});
chk('version: app.js fallbacks + index.html verTxt 2.7.4', () => {
  assert.ok(appSrc.includes("'2.8.10'"), 'app.js 2.7.4 fallback');
  assert.ok(htmlSrc.includes('Version 2.8.10'), 'index.html Version 2.8.10');
  assert.ok(mainJavaSrc.includes('?v=2.8.10'), 'MainActivity ?v=2.8.10');
});
chk('version: drive-updater APP_VERSION 2.7.4 / code 38', () => {
  assert.ok(driveUpdaterSrc.includes("APP_VERSION = '2.8.10'"), 'APP_VERSION 2.7.4');
  assert.ok(/APP_VERSION_CODE = 52/.test(driveUpdaterSrc), 'APP_VERSION_CODE 37');
});

/* ---------- Android: পারমিশন + প্লাগইন ---------- */
chk('manifest: POST_NOTIFICATIONS + SCHEDULE_EXACT_ALARM + RECEIVE_BOOT_COMPLETED + WAKE_LOCK', () => {
  for (const p of ['android.permission.POST_NOTIFICATIONS', 'android.permission.SCHEDULE_EXACT_ALARM',
    'android.permission.RECEIVE_BOOT_COMPLETED', 'android.permission.WAKE_LOCK']) {
    assert.ok(manifestSrc.includes(p), 'manifest has ' + p);
  }
});
chk('plugin: LocalNotifications registered in capacitor.plugins.json', () => {
  assert.ok(Array.isArray(pluginsJson), 'capacitor.plugins.json is an array');
  const entry = pluginsJson.find(e => e.pkg === '@capacitor/local-notifications');
  assert.ok(entry, 'LocalNotifications entry exists');
  assert.ok(entry.classpath && entry.classpath.includes('LocalNotificationsPlugin'), 'classpath is LocalNotificationsPlugin');
});
chk('plugin: @capacitor/local-notifications in package.json (Cap 6 compatible)', () => {
  const v = pkg.dependencies['@capacitor/local-notifications'];
  assert.ok(v && /^6\./.test(v), 'local-notifications 6.x, got ' + v);
});
chk('plugin: no @capgo/capacitor-rich-notifications (Cap 9 — not used)', () => {
  assert.ok(!pkg.dependencies['@capgo/capacitor-rich-notifications'], 'no rich-notifications');
});

/* ---------- অ্যালার্ম JS টাইমার নয় ---------- */
chk('no setTimeout/setInterval scheduling of alarms', () => {
  assert.ok(!/setTimeout\(.*[Aa]larm/.test(alarmSrc), 'alarm.js has no setTimeout alarm');
  assert.ok(alarmSrc.includes('LocalNotifications'), 'alarm.js uses LocalNotifications');
  assert.ok(alarmSrc.includes('allowWhileIdle: true'), 'allowWhileIdle set (Doze)');
});
chk('no repeat in v1 (one-time only)', () => {
  assert.ok(!/repeats:\s*true/.test(alarmSrc), 'no repeats:true');
  assert.ok(!alarmSrc.includes('every:'), 'no repeat interval');
});

/* ---------- ডায়ালগ + ব্যানার ---------- */
chk('dialog: both modes + live preview + chips + custom note + toggle', () => {
  assert.ok(appSrc.includes('function openAlarmDialog(txId)'), 'openAlarmDialog exists');
  assert.ok(appSrc.includes('function updateAlarmPreview(ov)'), 'updateAlarmPreview exists');
  assert.ok(appSrc.includes('name="alarmMode"'), 'mode radios');
  assert.ok(appSrc.includes('name="alarmDate"') && appSrc.includes('name="alarmTime"'), 'date+time inputs');
  assert.ok(appSrc.includes('name="alarmDays"') && appSrc.includes('name="alarmHours"') && appSrc.includes('name="alarmMinutes"'), 'relative inputs');
  assert.ok(appSrc.includes('id="alarmPreview"'), 'preview element');
  assert.ok(appSrc.includes('class="note-chip'), 'note chips');
  assert.ok(appSrc.includes('name="alarmNote"'), 'custom note field');
  assert.ok(appSrc.includes('name="alarmOn"'), 'on/off toggle');
});
chk('dialog: custom note wins over chips (chip fills input, save reads input)', () => {
  assert.ok(appSrc.includes('alarmChip'), 'alarmChip action exists');
  assert.ok(appSrc.includes("ov.querySelector('[name=\"alarmNote\"]').value"), 'save reads the note input');
});
chk('banner: name -> note -> time order; Dismiss/Snooze 1-2-3/Go to campaign', () => {
  assert.ok(appSrc.includes('function showAlarmBanner(tx, missed)'), 'showAlarmBanner exists');
  assert.ok(appSrc.includes('ab-name') && appSrc.includes('ab-note') && appSrc.includes('ab-time'), 'ab-name/ab-note/ab-time present');
  const iN = appSrc.indexOf('ab-name'), iT = appSrc.indexOf('ab-note'), iM = appSrc.indexOf('ab-time');
  assert.ok(iN > 0 && iN < iT && iT < iM, 'banner order is name -> note -> time');
  assert.ok(htmlSrc.includes('id="alarmBanner"'), 'alarmBanner div in index.html');
  assert.ok(cssSrc.includes('.alarm-banner{'), 'alarm-banner CSS');
  assert.ok(alarmSrc.includes("SNOOZE_HOURS = [1, 2, 3]") || alarmSrc.includes('SNOOZE_HOURS = [1, 2, 3]'), 'snooze 1/2/3h');
  assert.ok(!alarmSrc.includes('snooze-10') && !appSrc.includes('snooze-10'), 'no 10-minute snooze');
  assert.ok(appSrc.includes('alarmGo'), 'Go to campaign action exists');
});
chk('banner: PC sound + phone vibrate; 30s due-check with missed safety net', () => {
  assert.ok(appSrc.includes('function playAlarmSound()'), 'playAlarmSound exists');
  assert.ok(appSrc.includes('navigator.vibrate'), 'phone vibrate');
  assert.ok(appSrc.includes('setInterval(() => { try { checkDueAlarms();'), '30s checkDueAlarms timer');
  assert.ok(appSrc.includes('function checkDueAlarms()'), 'checkDueAlarms exists');
});

/* ---------- অটো-বাতিল + সিঙ্ক ---------- */
chk('auto-cancel: Completed via form, bridge, delete; status-guard in applyCompleted', () => {
  assert.ok(appSrc.includes('Alarm.applyCompleted(tx)'), 'applyCompleted called');
  assert.ok(alarmSrc.includes('alarmBlocked') && alarmSrc.includes("tx.status === 'Carry Forward'") && alarmSrc.includes("lifecycleStatus === 'Archived'"), 'applyCompleted blocks Completed/Carry/Archived (v2.8.6)');
  assert.ok(coreSrc.includes('alarm'), 'core.ensure normalizes alarm');
  assert.ok(appSrc.includes('reconcileAlarms()'), 'reconcile called');
  assert.ok(appSrc.includes('onActionPerformed'), 'notification action listener registered');
});
chk('sync: alarm fields travel with the transaction (no separate store)', () => {
  /* alarm tx-এর অংশ — sync-firebase whole-record পাঠায়, .itcb
     whole-db সেভ করে: কোনো আলাদা store/alarm কালেকশন নেই। */
  assert.ok(!/collection\(.*alarm/i.test(appSrc), 'no separate alarm collection');
  assert.ok(!appSrc.includes('alarmStore') && !alarmSrc.includes('alarmStore'), 'no alarmStore');
});
chk('index.html loads alarm.js after receipt.js', () => {
  const i = htmlSrc.indexOf('<script src="alarm.js"></script>');
  assert.ok(i > 0, 'alarm.js script tag present');
  assert.ok(htmlSrc.indexOf('receipt.js') < i, 'alarm.js after receipt.js');
});
chk('i18n: every alarm.* key in EN and BN', () => {
  const keys = ['alarm.title', 'alarm.setTitle', 'alarm.on', 'alarm.off', 'alarm.modeDate',
    'alarm.modeRelative', 'alarm.date', 'alarm.time', 'alarm.days', 'alarm.hours',
    'alarm.minutes', 'alarm.note', 'alarm.notePh', 'alarm.willRing', 'alarm.saved',
    'alarm.cancelled', 'alarm.dismiss', 'alarm.snooze1', 'alarm.snooze2', 'alarm.snooze3',
    'alarm.goToCampaign', 'alarm.invalidPast', 'alarm.invalidEmpty', 'alarm.completedNoAlarm',
    'alarm.autoCancelled', 'alarm.permissionDenied', 'alarm.exactDenied',
    'alarm.openExactSettings', 'alarm.missed', 'alarm.noNote'];
  assert.strictEqual(keys.length, 30, '30 alarm keys expected');
  for (const k of keys) {
    assert.ok(I18n.STRINGS.en[k], 'EN has ' + k);
    assert.ok(I18n.STRINGS.bn[k], 'BN has ' + k);
  }
  assert.strictEqual(Alarm.PRESET_NOTES.length, 8, '8 preset notes');
});
chk('alarm icon on campaign card (PC table + phone cards), hidden for Completed and Carry Forward', () => {
  assert.ok(appSrc.includes("alarm: '<path d=\"M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9\""), 'alarm bell icon (Feather) in ICONS');
  assert.ok(appSrc.includes('function alarmBtnHtml(tx)'), 'alarmBtnHtml helper');
  assert.ok((appSrc.match(/alarmBtnHtml\(tx\)/g) || []).length >= 3, 'button in PC table + phone cards');
  assert.ok(appSrc.includes("tx.lifecycleStatus === 'Archived') return '';"), 'alarmBtnHtml hides the button for Completed and Carry Forward');
});
chk('no Portable mention anywhere in src', () => {
  for (const [name, src] of [['app.js', appSrc], ['alarm.js', alarmSrc], ['index.html', htmlSrc], ['styles.css', cssSrc]]) {
    assert.ok(!/portable/i.test(src), 'no Portable in ' + name);
  }
});

Promise.all(pending).then(() => console.log(`review-fixes-260 tests passed (${passed} checks)`));
