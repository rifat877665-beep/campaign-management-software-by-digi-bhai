'use strict';
/* Campaign Management Software by Digi Bhai — অ্যালার্ম সিস্টেম (v2.6.0)
   প্রতি ক্যাম্পেইনে (transaction) একটা অ্যালার্ম: অন/অফ + টাইম সেট।
   দুইভাবে সেট করা যায়: (১) তারিখ + সময়, (২) "এত দিন / ঘণ্টা /
   মিনিট পরে"। প্রতিটি অ্যালার্মে ছোট নোট (প্রি-লোডেড ৮টি চিপ +
   কাস্টম লেখা; কাস্টম লিখলে কাস্টমটাই চলে)।
   ফোনে (Capacitor) অ্যালার্ম OS-লেভেলে শিডিউল হয়
   (@capacitor/local-notifications → AlarmManager) — অ্যাপ বন্ধ
   থাকলেও বাজে; এটাই MANDATORY শর্ত। JS টাইমার/setTimeout কখনো
   ব্যবহার করা হয় না — অ্যাপ মরলেই টাইমার মরে। PC-তে (Electron)
   সফটওয়্যার খোলা থাকলে ইন-অ্যাপ ব্যানার + শব্দ; বন্ধ থাকলে কিছুই নয়।
   অ্যালার্মের সেটিং transaction-এর `alarm` ফিল্ডে থাকে — Firestore
   সিঙ্ক + .itcb ব্যাকআপে এমনিতেই যায় (আলাদা স্টোর নয়)।
   পুরনো transaction-এ alarm ফিল্ড নেই = অ্যালার্ম নেই (backward
   compatible)। Completed ক্যাম্পেইনের অ্যালার্ম অটো-বাতিল হয় —
   শেষ হয়ে যাওয়া ক্যাম্পেইনের অ্যালার্ম কখনো বাজে না।
   v1: একবারের অ্যালার্মই — repeat নেই। সময় ডিভাইসের স্থানীয় সময়ে
   (তার জন্য Asia/Dhaka); সংরক্ষণ absolute timestamp (ms) — PC আর
   ফোন একই মুহূর্তে বাজে।
   Pure লজিক + Capacitor প্লাগইন ব্রিজ; কোনো গণিত/হিসাব ছোঁয়া হয়নি
   (core.js-এর টাকা-ডলারের গণিত এখানে নেই)। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Alarm = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ব্যবহারকারীর অনুমোদিত প্রি-লোডেড নোট (৯ Dec ২০২৬) — ক্রম বদলানো
     যাবে না (UI চিপের ক্রম এটাই)। */
  var PRESET_NOTES = [
    'খরচ চেক করতে হবে',
    'টাকার জন্য ফোন দিতে হবে',
    'অর্ডার কমপ্লিট হওয়ার শেষ সময়',
    'ক্যাম্পেইন শেষ হচ্ছে',
    'ব্যালেন্স কম — ক্লায়েন্টকে জানাতে হবে',
    'ফান্ড লোড করতে হবে',
    'ক্লায়েন্টকে আপডেট দিতে হবে',
    'লিড চেক করতে হবে'
  ];
  var SNOOZE_HOURS = [1, 2, 3]; /* ১০ মিনিট নয় — ব্যবহারকারীর সিদ্ধান্ত */
  var ACTION_TYPE_ID = 'ALARM';
  /* v2.7.2 (Item B) — অ্যালার্মের নিজস্ব নোটিফিকেশন চ্যানেল:
     প্লাগইনের ডিফল্ট চ্যানেল IMPORTANCE_DEFAULT (৩) — শব্দ বাজে
     ঠিকই, কিন্তু heads-up ছাড়া, সহজে চোখ এড়ায়। অ্যালার্মের চ্যানেল
     IMPORTANCE_HIGH (৪): heads-up ব্যানার + শব্দ + ভাইব্রেশন।
     চ্যানেল একবার তৈরি হলে Android তার importance/শব্দ/ভাইব্রেশন
     আর বদলাতে দেয় না (অ্যাপ ডাটা না মুছলে) — তাই id/importance
     এখানে স্থির। sound দেওয়া হয় না: sound না দিলে প্লাগইন
     setSound ডাকে না, চ্যানেল Android-এর ডিফল্ট নোটিফিকেশন শব্দই
     পায় (প্লাগইনের ডিফল্ট চ্যানেলও একইভাবে শব্দ পায়)।
     ফুল-স্ক্রিন ringing অ্যালার্ম নয় — অনুমোদিত নকশা
     (notification-style, শব্দ+ভাইব্রেশনসহ) একই আছে। */
  var ALARM_CHANNEL_ID = 'cm-alarm';
  var ALARM_CHANNEL_IMPORTANCE = 4;
  var MISSED_AFTER_MS = 5 * 60 * 1000; /* ফোনে ইন-অ্যাপ safety net:
    OS নোটিফিকেশন বাজার ৫ মিনিট পরেও অ্যালার্ম enabled থাকলে (সোয়াইপ
    করে সরিয়ে দেওয়া হয়েছে) অ্যাপ খুললে ব্যানার দেখাবে। */
  var MAX_RELATIVE_DAYS = 365;

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function pad2(n) { return String(n).padStart(2, '0'); }

  /* '2026-12-10' + '15:00' (স্থানীয় সময়) → '10 Dec 2026, 15:00' */
  function formatFireTime(ms) {
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ', ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* অ্যালার্মের সংরক্ষিত আকার যাচাই/পরিষ্কার করা। ভুল/অসম্পূর্ণ
     অ্যালার্ম null — পুরনো transaction-এ alarm নেই, সেটাও null। */
  function normalizeAlarm(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var fireAt = +raw.fireAt || 0;
    if (!(fireAt > 0)) return null;
    return {
      enabled: raw.enabled === true,
      fireAt: fireAt,
      note: typeof raw.note === 'string' ? raw.note.slice(0, 200) : '',
      mode: raw.mode === 'relative' ? 'relative' : 'date',
      setAt: +raw.setAt || 0
    };
  }

  /* দুই সেট পদ্ধতির হিসাব — দুটোই absolute timestamp (ms) দেয়।
     nowMs দেওয়া যায় (টেস্টের জন্য); না দিলে Date.now()।
     ভুল ইনপুটে { error: 'past' | 'empty' | 'invalid' } ফেরে। */
  function computeFireTime(mode, input, nowMs) {
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    if (mode === 'relative') {
      var days = Math.max(0, Math.floor(+input.days || 0));
      var hours = Math.min(23, Math.max(0, Math.floor(+input.hours || 0)));
      var minutes = Math.min(59, Math.max(0, Math.floor(+input.minutes || 0)));
      var totalMin = days * 24 * 60 + hours * 60 + minutes;
      if (!(totalMin > 0)) return { error: 'empty' };
      if (days > MAX_RELATIVE_DAYS) return { error: 'invalid' };
      return { fireAt: now + totalMin * 60000 };
    }
    /* date mode: 'YYYY-MM-DD' + 'HH:MM' — স্থানীয় সময়ে বানানো হয়
       (new Date(y, m, d, h, min) ডিভাইসের টাইমজোন ব্যবহার করে)। */
    var date = String(input.date || '');
    var time = String(input.time || '');
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    var tm = /^(\d{2}):(\d{2})$/.exec(time);
    if (!dm || !tm) return { error: 'invalid' };
    var d = new Date(+dm[1], +dm[2] - 1, +dm[3], +tm[1], +tm[2], 0, 0);
    if (isNaN(d.getTime())) return { error: 'invalid' };
    /* অবৈধ তারিখ (যেমন 2026-02-30) Date নিজে থেকে পরের মাসে গড়িয়ে
       দেয় — ইনপুটের সঙ্গে না মিললে invalid। */
    if (d.getFullYear() !== +dm[1] || d.getMonth() !== +dm[2] - 1 || d.getDate() !== +dm[3]) return { error: 'invalid' };
    if (!(d.getTime() > now)) return { error: 'past' };
    return { fireAt: d.getTime() };
  }

  /* একই transaction সব ডিভাইসে একই notification id পায় (cancel/
     snooze PC-ফোন দুদিক থেকেই কাজ করে)। ধনাত্মক ৩১-বিট int। */
  function notificationId(txId) {
    var s = String(txId || '');
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (Math.abs(h) % 2000000000) + 1;
  }

  /* বাজার সময় দেখানোর ক্রম (ব্যবহারকারীর সিদ্ধান্ত): নাম → নোট → অ্যালার্ম।
     title = ক্যাম্পেইনের মালিকের নাম; body = নোট + সময়। */
  function payload(tx, ownerName) {
    var a = normalizeAlarm(tx && tx.alarm);
    var note = a ? a.note : '';
    var when = a ? formatFireTime(a.fireAt) : '';
    var body = note ? note + '\n' + when : when;
    return {
      id: notificationId(tx && tx.id),
      title: String(ownerName || ''),
      body: body,
      extra: { txId: tx && tx.id, fireAt: a ? a.fireAt : 0, note: note }
    };
  }

  /* v2.7.0 (D8) — isDue সরানো হয়েছে: অ্যাপে কোথাও ব্যবহৃত হতো না
     (checkDueAlarms নিজে normalizeAlarm দিয়ে due বের করে); শুধু
     টেস্টই ডাকত। ফোনে ইন-অ্যাপ safety net: OS নোটিফিকেশন বেজে গেছে, কিন্তু
     অ্যালার্ম এখনো enabled (ব্যবহারকারী কিছু করেননি — সোয়াইপ করে
     সরিয়ে দিয়েছেন) — অ্যাপ খুললে ব্যানার দেখানো হবে। */
  function isMissed(alarm, nowMs) {
    var a = normalizeAlarm(alarm);
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    return !!(a && a.enabled && a.fireAt < now - MISSED_AFTER_MS);
  }

  /* Completed হলে অ্যালার্ম বাতিল (pure): শুধু Completed transaction-এই
     চলে — Running/Pending-এর অ্যালার্ম ভুল করে কখনো বন্ধ হবে না।
     tx.alarm.enabled=false করে দেয়; true ফিরলে কলার প্লাগইন cancel
     + commit করবে। (কখনো Completed transaction-এর অ্যালার্ম বাজবে না।) */
  function alarmBlocked(tx) {
    return !tx || tx.status === 'Completed' || tx.status === 'Carry Forward' || tx.lifecycleStatus === 'Archived';
  }
  function applyCompleted(tx) {
    if (!alarmBlocked(tx)) return false;
    if (!tx.alarm || typeof tx.alarm !== 'object') return false;
    if (tx.alarm.enabled !== true) return false;
    tx.alarm.enabled = false;
    return true;
  }

  /* ---------- Capacitor LocalNotifications ব্রিজ ---------- */
  function getPlugin() {
    try {
      if (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins) {
        return window.Capacitor.Plugins.LocalNotifications || null;
      }
    } catch (e) { /* ignore */ }
    return null;
  }
  function isNativeAlarmAvailable() { return !!getPlugin(); }

  var actionTypesRegistered = false;
  var alarmChannelRegistered = false;
  async function ensureAlarmChannel(plugin, labels) {
    if (alarmChannelRegistered) return true;
    if (!plugin || typeof plugin.createChannel !== 'function') { alarmChannelRegistered = true; return false; }
    var L = labels || {};
    try {
      await plugin.createChannel({
        id: ALARM_CHANNEL_ID,
        name: L.channelName || 'Campaign alarm',
        description: L.channelDesc || 'Campaign reminders — rings with sound and vibration.',
        importance: ALARM_CHANNEL_IMPORTANCE,
        vibration: true,
        lights: true
      });
    } catch (e) { /* চ্যানেল না হলে ডিফল্ট চ্যানেলেই শিডিউল হবে */ }
    alarmChannelRegistered = true;
    return true;
  }
  async function ensureActionTypes(plugin, labels) {
    if (actionTypesRegistered) return true;
    var L = labels || {};
    await plugin.registerActionTypes({
      types: [{
        id: ACTION_TYPE_ID,
        actions: [
          { id: 'dismiss', title: L.dismiss || 'বন্ধ করুন' },
          { id: 'snooze-1', title: (L.snooze1 || '১ ঘণ্টা পরে') },
          { id: 'snooze-2', title: (L.snooze2 || '২ ঘণ্টা পরে') },
          { id: 'snooze-3', title: (L.snooze3 || '৩ ঘণ্টা পরে') }
        ]
      }]
    });
    actionTypesRegistered = true;
    return true;
  }

  /* OS-লেভেলে অ্যালার্ম শিডিউল করা (অ্যাপ বন্ধ থাকলেও বাজবে)।
     ফোনে notification permission না থাকলে schedule করা যায় না —
     তখন { ok:false, reason:'permission-denied' } (কলার স্পষ্ট বার্তা
     দেখাবে; অ্যালার্মের সেটিং তবু সংরক্ষিত থাকে, অ্যাপ খুললে
     ইন-অ্যাপ ব্যানারে বাজবে)। */
  async function schedule(tx, ownerName, labels) {
    var plugin = getPlugin();
    if (!plugin) return { ok: false, reason: 'no-plugin' };
    var a = normalizeAlarm(tx && tx.alarm);
    if (!a || !a.enabled) return { ok: false, reason: 'not-enabled' };
    try {
      var perm = await plugin.checkPermissions();
      if (!perm || perm.display !== 'granted') {
        var req = await plugin.requestPermissions();
        if (!req || req.display !== 'granted') return { ok: false, reason: 'permission-denied' };
      }
      await ensureActionTypes(plugin, labels);
      await ensureAlarmChannel(plugin, labels);
      var p = payload(tx, ownerName);
      await plugin.schedule({
        notifications: [{
          id: p.id,
          title: p.title,
          body: p.body,
          channelId: ALARM_CHANNEL_ID,
          schedule: { at: new Date(a.fireAt), allowWhileIdle: true },
          actionTypeId: ACTION_TYPE_ID,
          extra: p.extra
        }]
      });
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: 'schedule-failed', error: String((e && e.message) || e) };
    }
  }

  async function cancel(txId) {
    var plugin = getPlugin();
    if (!plugin) return { ok: false, reason: 'no-plugin' };
    try {
      await plugin.cancel({ notifications: [{ id: notificationId(txId) }] });
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: 'cancel-failed', error: String((e && e.message) || e) };
    }
  }

  /* Android 12+ exact-alarm সেটিং: না দিলে অ্যালার্ম ১০–৩০ মিনিট
     দেরিতে বাজতে পারে। প্লাগইন না থাকলে/সমর্থন না করলে
     { supported:false } — কলার কিছু দেখাবে না। */
  async function checkExactAlarm() {
    var plugin = getPlugin();
    if (!plugin || typeof plugin.checkExactNotificationSetting !== 'function') return { supported: false };
    try {
      var r = await plugin.checkExactNotificationSetting();
      return { supported: true, status: r && r.status ? r.status : 'unknown' };
    } catch (e) {
      return { supported: false, error: String((e && e.message) || e) };
    }
  }
  async function openExactAlarmSettings() {
    var plugin = getPlugin();
    if (!plugin || typeof plugin.changeExactNotificationSetting !== 'function') return { ok: false, reason: 'no-plugin' };
    try { await plugin.changeExactNotificationSetting(); return { ok: true }; }
    catch (e) { return { ok: false, reason: 'open-failed', error: String((e && e.message) || e) }; }
  }

  var actionListenerRegistered = false;
  function onActionPerformed(cb) {
    var plugin = getPlugin();
    if (!plugin || typeof plugin.addListener !== 'function' || actionListenerRegistered) return false;
    plugin.addListener('localNotificationActionPerformed', function (ev) { try { cb(ev || {}); } catch (e) { /* ignore */ } });
    actionListenerRegistered = true;
    return true;
  }

  /* সব অ্যালার্ম আবার OS-এ শিডিউল করা (বুটে + সিঙ্কের পর): ফোন
     রিস্টার্ট / অ্যাপ আপডেট / অন্য ডিভাইসে সেট করা অ্যালার্ম —
     সবই এখানে ধরা পড়ে। plugin নিজেও BOOT_COMPLETED-এ
     পুনঃনিবন্ধন করে (LocalNotificationRestoreReceiver) — এটা
     দ্বিতীয় নিরাপত্তা। অতীতের অ্যালার্ম শিডিউল করা হয় না —
     সেগুলো ইন-অ্যাপ ব্যানারে (missed) দেখানো হবে। */
  async function reconcile(db, ownerNameFor) {
    var out = { scheduled: 0, cancelled: 0, skipped: 0, changedTxIds: [], errors: [] };
    var txs = (db && Array.isArray(db.tx)) ? db.tx : [];
    var now = Date.now();
    for (var i = 0; i < txs.length; i++) {
      var tx = txs[i];
      var a = normalizeAlarm(tx.alarm);
      if (!a) continue;
      if (!a.enabled) { await cancel(tx.id); continue; } /* disabled elsewhere: OS schedule must not ring */
      if (alarmBlocked(tx)) { /* v2.8.6 (S): Carry/Archived alarms never ring either */
        /* Completed — অটো-বাতিল (প্লাগইন cancel + ফ্ল্যাগ নামানো;
           ফ্ল্যাগ নামানোটা কলার commit করে)। */
        await cancel(tx.id);
        tx.alarm.enabled = false;
        out.cancelled++;
        out.changedTxIds.push(tx.id);
        continue;
      }
      if (a.fireAt > now) {
        var r = await schedule(tx, ownerNameFor ? ownerNameFor(tx) : '');
        if (r.ok) out.scheduled++;
        else { out.skipped++; out.errors.push(tx.id + ':' + r.reason); }
      }
      /* অতীতের অ্যালার্ম: শিডিউল নয় — ইন-অ্যাপ ব্যানার দেখাবে। */
    }
    return out;
  }

  return {
    PRESET_NOTES: PRESET_NOTES,
    SNOOZE_HOURS: SNOOZE_HOURS,
    ACTION_TYPE_ID: ACTION_TYPE_ID,
    ALARM_CHANNEL_ID: ALARM_CHANNEL_ID,
    ALARM_CHANNEL_IMPORTANCE: ALARM_CHANNEL_IMPORTANCE,
    ensureAlarmChannel: ensureAlarmChannel,
    MISSED_AFTER_MS: MISSED_AFTER_MS,
    formatFireTime: formatFireTime,
    normalizeAlarm: normalizeAlarm,
    computeFireTime: computeFireTime,
    notificationId: notificationId,
    payload: payload,
    isMissed: isMissed,
    applyCompleted: applyCompleted,
    alarmBlocked: alarmBlocked,
    getPlugin: getPlugin,
    isNativeAlarmAvailable: isNativeAlarmAvailable,
    ensureActionTypes: ensureActionTypes,
    schedule: schedule,
    cancel: cancel,
    checkExactAlarm: checkExactAlarm,
    openExactAlarmSettings: openExactAlarmSettings,
    onActionPerformed: onActionPerformed,
    reconcile: reconcile
  };
});
