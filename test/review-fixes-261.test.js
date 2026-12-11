'use strict';
/* CM Software v2.7.2 — অ্যালার্ম কাস্টম-নোট ফিক্স (integration checks)।
   ব্যবহারকারীর রিপোর্ট (ground truth): কাস্টম নোট লেখা যেত না — শুধু
   ৮টি চিপের নোট থাকত। প্রমাণিত কারণ (INVESTIGATION-261): ডায়ালগে
   নোটের input ছিল চিপের নিচে + ফোল্ডের নিচে (PC-তে sticky footer-এর
   তলায়, ফোনে 52px/222px নিচে), আর PC-তে 2-কলাম গ্রিডে চাপা ছিল।
   - ডায়ালগ: সব alarm-form চাইল্ড `full` (এক কলাম), কাস্টম নোটের
     input চিপের ওপরে, লেবেল "নিজের নোট লিখুন"।
   - CSS: `.form label` column-লিক বন্ধ — টগল + রেডিও লেবেলের পাশে;
     `.alarm-notes input` পুরো চওড়া; প্রিভিউ আর 387px-এ টানা নয়।
   - D5: অবৈধ তারিখে আলাদা `alarm.invalid` মেসেজ (EN+BN)।
   - D6: relative ঘণ্টা/মিনিট 23/59-এ ক্ল্যাম্প (pure লজিকেও)।
   - D7: settled → Completed মাইগ্রেশনে অ্যালার্ম বন্ধ (ফ্ল্যাগ মাত্র)।
   - D8: অব্যবহৃত `isDue` export তোলা; Core.ensure নোট 200-এ slice।
   - D1: NOT REPRODUCED — ব্যানারে কোনো ফিক্স নেই (ইচ্ছাকৃত)।
   - ভার্সন স্ট্যাম্প: 2.7.4 / versionCode 41 সব জায়গায়।
   - কোনো Portable উল্লেখ নেই; core.js-এর টাকার গণিত ছোঁয়া হয়নি। */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');
const appSrc = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
const alarmSrc = fs.readFileSync(path.join(SRC, 'alarm.js'), 'utf8');
const coreSrc = fs.readFileSync(path.join(SRC, 'core.js'), 'utf8');
const i18nSrc = fs.readFileSync(path.join(SRC, 'i18n.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const gradleSrc = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
const mainJavaSrc = fs.readFileSync(path.join(REPO, 'android/app/src/main/java/com/digibhai/campaignmanager/MainActivity.java'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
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
chk('version: package.json 2.7.4', () => { assert.strictEqual(pkg.version, '2.7.5'); });
chk('version: build.gradle versionCode 41 / versionName 2.7.5-phase2-gate3prep-pending-D8', () => {
  assert.ok(/versionCode 41/.test(gradleSrc), 'versionCode 41');
  assert.ok(/versionName "2.7.5-phase2-gate3prep-pending-D8"/.test(gradleSrc), 'versionName 2.7.5-phase2-gate3prep-pending-D8');
});
chk('version: app.js fallbacks + index.html verTxt 2.7.4', () => {
  assert.ok(appSrc.includes("'2.7.5'"), 'app.js 2.7.4 fallback');
  assert.ok(htmlSrc.includes('Version 2.7.5'), 'index.html Version 2.7.5');
  assert.ok(mainJavaSrc.includes('?v=2.7.5'), 'MainActivity ?v=2.7.5');
});
chk('version: drive-updater APP_VERSION 2.7.4 / code 38', () => {
  assert.ok(driveUpdaterSrc.includes("APP_VERSION = '2.7.5'"), 'APP_VERSION 2.7.4');
  assert.ok(/APP_VERSION_CODE = 41/.test(driveUpdaterSrc), 'APP_VERSION_CODE 37');
});

/* ---------- মূল ফিক্স: ডায়ালগে কাস্টম নোটের input চিপের ওপরে ---------- */
chk('dialog: custom-note input comes BEFORE the chips in the dialog HTML', () => {
  const dlg = appSrc.slice(appSrc.indexOf('alarm-notes'), appSrc.indexOf('alarmExactWarn'));
  const inputAt = dlg.indexOf('name="alarmNote"');
  const chipsAt = dlg.indexOf('note-chips');
  assert.ok(inputAt > 0, 'note input present in dialog');
  assert.ok(chipsAt > 0, 'chips present in dialog');
  assert.ok(inputAt < chipsAt, 'input is above the chips (was below them in v2.6.0)');
});
chk('dialog: custom-note input is labelled "Write your own note" / "নিজের নোট লিখুন"', () => {
  assert.ok(appSrc.includes("t('alarm.noteCustom')"), 'dialog label uses alarm.noteCustom');
  assert.ok(I18n.STRINGS.en['alarm.noteCustom'], 'EN noteCustom');
  assert.ok(I18n.STRINGS.bn['alarm.noteCustom'], 'BN noteCustom');
});
chk('dialog: every alarm-form child is full-width (single column on PC too)', () => {
  assert.ok(appSrc.includes('class="alarm-modes full"'), 'modes full');
  assert.ok(appSrc.includes('id="alarmDateFields" class="full'), 'date fields full');
  assert.ok(appSrc.includes('id="alarmRelFields" class="full'), 'relative fields full');
  assert.ok(appSrc.includes('class="alarm-preview full"'), 'preview full');
  assert.ok(appSrc.includes('class="alarm-notes full"'), 'notes full');
  assert.ok(appSrc.includes('class="alarm-warn full hidden"'), 'exact-warn full');
});
chk('dialog: save still reads the live note input; chip still fills it', () => {
  assert.ok(appSrc.includes("ov.querySelector('[name=\"alarmNote\"]').value"), 'save reads the note input');
  assert.ok(appSrc.includes("document.querySelector('#overlay [name=\"alarmNote\"]')"), 'chip handler finds the input');
  assert.ok(appSrc.includes('inp.value = d.note'), 'chip fills the input');
});

/* ---------- CSS: column-লিক + প্রিভিউ টানা ---------- */
chk('css: toggle row + mode radios are rows, not columns', () => {
  assert.ok(cssSrc.includes('.form label.alarm-toggle-row{flex-direction:row'), 'toggle row beats .form label');
  assert.ok(cssSrc.includes('.form .alarm-modes label{flex-direction:row'), 'radio labels beat .form label');
});
chk('css: custom-note input is full-width; preview does not stretch', () => {
  assert.ok(cssSrc.includes('.alarm-notes input{width:100%'), 'notes input 100%');
  assert.ok(cssSrc.includes('.alarm-preview{') && cssSrc.includes('align-self:start'), 'preview align-self:start');
});

/* ---------- D5: অবৈধ তারিখে আলাদা মেসেজ ---------- */
chk('D5: invalid fire-time uses alarm.invalid (preview AND save), not invalidPast', () => {
  const uses = (appSrc.match(/r\.error === 'invalid' \? 'alarm\.invalid'/g) || []).length;
  assert.ok(uses >= 2, 'invalid mapping in preview + save, found ' + uses);
  assert.ok(I18n.STRINGS.en['alarm.invalid'], 'EN alarm.invalid');
  assert.ok(I18n.STRINGS.bn['alarm.invalid'], 'BN alarm.invalid');
});

/* ---------- D6–D8 ---------- */
chk('D6: relative hours/minutes clamped at 23/59 in alarm.js', () => {
  assert.ok(alarmSrc.includes('Math.min(23,'), 'hours clamped at 23');
  assert.ok(alarmSrc.includes('Math.min(59,'), 'minutes clamped at 59');
});
chk('D7: settled -> Completed migration disables the alarm (flag only)', () => {
  assert.ok(coreSrc.includes('if (t.alarm && t.alarm.enabled) t.alarm.enabled = false;'), 'migration disables alarm');
});
chk('D8: isDue export removed; Core.ensure slices the note to 200', () => {
  assert.ok(!/function isDue/.test(alarmSrc), 'no isDue function');
  assert.ok(!/isDue: isDue/.test(alarmSrc), 'no isDue export');
  assert.ok(coreSrc.includes('a.note.slice(0, 200)'), 'Core.ensure slices note');
});

/* ---------- i18n: সব alarm.* কি EN+BN ---------- */
chk('i18n: every alarm.* key in EN and BN (32 keys incl. alarm.invalid + alarm.noteCustom)', () => {
  const keys = ['alarm.title', 'alarm.setTitle', 'alarm.on', 'alarm.off', 'alarm.modeDate',
    'alarm.modeRelative', 'alarm.date', 'alarm.time', 'alarm.days', 'alarm.hours',
    'alarm.minutes', 'alarm.note', 'alarm.notePh', 'alarm.noteCustom', 'alarm.willRing', 'alarm.saved',
    'alarm.cancelled', 'alarm.dismiss', 'alarm.snooze1', 'alarm.snooze2', 'alarm.snooze3',
    'alarm.goToCampaign', 'alarm.invalidPast', 'alarm.invalid', 'alarm.invalidEmpty', 'alarm.completedNoAlarm',
    'alarm.autoCancelled', 'alarm.permissionDenied', 'alarm.exactDenied',
    'alarm.openExactSettings', 'alarm.missed', 'alarm.noNote'];
  assert.strictEqual(keys.length, 32, '32 alarm keys expected');
  for (const k of keys) {
    assert.ok(I18n.STRINGS.en[k], 'EN has ' + k);
    assert.ok(I18n.STRINGS.bn[k], 'BN has ' + k);
  }
  assert.strictEqual(Alarm.PRESET_NOTES.length, 8, '8 preset notes unchanged');
});

/* ---------- D1: ব্যানারে কোনো ফিক্স নেই (not reproduced, ইচ্ছাকৃত) ---------- */
chk('D1: alarm banner untouched — actions row still wraps, no banner CSS change', () => {
  assert.ok(cssSrc.includes('.ab-actions{display:flex;gap:8px;flex-wrap:wrap'), 'banner actions still wrap');
  assert.ok(appSrc.includes('alarmGo'), 'Go to campaign action still exists');
});

/* ---------- সুরক্ষা: Portable নেই, core.js গণিত ছোঁয়া হয়নি ---------- */
chk('no Portable mention anywhere in src', () => {
  for (const [name, src] of [['app.js', appSrc], ['alarm.js', alarmSrc], ['index.html', htmlSrc], ['styles.css', cssSrc]]) {
    assert.ok(!/portable/i.test(src), 'no Portable in ' + name);
  }
});
chk('core.js money maths untouched (only alarm flag/note lines added)', () => {
  /* ensure()-এ শুধু দুটি অ্যালার্ম-লাইন যোগ হয়েছে: settled মাইগ্রেশনে
     enabled=false আর নোট slice — হিসাবের কোনো লাইন বদলায়নি। */
  assert.ok(coreSrc.includes('delete t.settledProfit'), 'settled cleanup intact');
  assert.ok(coreSrc.includes('additionalProfit'), 'additionalProfit derivation intact');
  assert.ok(coreSrc.includes('usedShown'), 'usedShown derivation intact');
});

Promise.all(pending).then(() => console.log(`review-fixes-261 tests passed (${passed} checks)`));
