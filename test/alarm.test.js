'use strict';
/* CM Software v2.7.0 — অ্যালার্ম সিস্টেম (pure লজিক, src/alarm.js)।
   - দুই সেট পদ্ধতি (তারিখ+সময় / এত দিন-ঘণ্টা-মিনিট পরে) সঠিক
     absolute timestamp দেয়; অতীত/খালি/ভুল ইনপুটে এরর।
   - প্রি-লোডেড ৮ নোট (ক্রমসহ) + কাস্টম নোটের নিয়ম।
   - বাজার সময়ের ক্রম: নাম → নোট → অ্যালার্ম (payload)।
   - notification id স্থির (একই tx → PC ও ফোনে একই id)।
   - Snooze ১/২/৩ ঘণ্টা (১০ মিনিট নয়)।
   - Completed হলে অ্যালার্ম অটো-বাতিল (applyCompleted)।
   - পুরনো transaction (alarm ছাড়া) = অ্যালার্ম নেই।
   - schedule/cancel/reconcile — মক Capacitor প্লাগইন দিয়ে
     (আসল ফোন ছাড়া প্লাগইন পথের প্রমাণ)। */
const assert = require('assert');
const Alarm = require('../src/alarm.js');
const Core = require('../src/core.js');

let passed = 0;
function ok(name, fn) { fn(); passed++; console.log('  PASS ' + name); }
function eq(a, b, msg) { assert.strictEqual(a, b, msg || (JSON.stringify(a) + ' !== ' + JSON.stringify(b))); }

/* স্থানীয় সময়ে 2026-12-10 15:00 — Date.UTC নয় (ডিভাইসের টাইমজোন)। */
const NOW = new Date(2026, 11, 9, 9, 0, 0).getTime(); /* 9 Dec 2026, 09:00 local */

ok('date mode: 10 Dec 15:00 -> exact local timestamp', () => {
  const r = Alarm.computeFireTime('date', { date: '2026-12-10', time: '15:00' }, NOW);
  eq(r.error, undefined);
  eq(r.fireAt, new Date(2026, 11, 10, 15, 0, 0).getTime());
  eq(Alarm.formatFireTime(r.fireAt), '10 Dec 2026, 15:00');
});
ok('date mode: past time -> error past', () => {
  eq(Alarm.computeFireTime('date', { date: '2026-12-09', time: '08:00' }, NOW).error, 'past');
  eq(Alarm.computeFireTime('date', { date: '2026-12-09', time: '09:00' }, NOW).error, 'past');
});
ok('date mode: invalid date (2026-02-30) / bad format -> error invalid', () => {
  eq(Alarm.computeFireTime('date', { date: '2026-02-30', time: '10:00' }, NOW).error, 'invalid');
  eq(Alarm.computeFireTime('date', { date: '10/12/2026', time: '10:00' }, NOW).error, 'invalid');
  eq(Alarm.computeFireTime('date', { date: '2026-12-10', time: '' }, NOW).error, 'invalid');
});
ok('relative mode: 2 days 3 hours -> now + 51h', () => {
  const r = Alarm.computeFireTime('relative', { days: 2, hours: 3, minutes: 0 }, NOW);
  eq(r.error, undefined);
  eq(r.fireAt, NOW + 51 * 3600 * 1000);
});
ok('relative mode: 90 minutes -> now + 90m', () => {
  const r = Alarm.computeFireTime('relative', { days: 0, hours: 1, minutes: 30 }, NOW);
  eq(r.fireAt, NOW + 90 * 60 * 1000);
});
ok('relative mode: all zero -> error empty; >365 days -> invalid', () => {
  eq(Alarm.computeFireTime('relative', { days: 0, hours: 0, minutes: 0 }, NOW).error, 'empty');
  eq(Alarm.computeFireTime('relative', { days: 366, hours: 0, minutes: 0 }, NOW).error, 'invalid');
});
ok('preset notes: exactly the 8 approved notes, in order', () => {
  eq(Alarm.PRESET_NOTES.length, 8);
  eq(Alarm.PRESET_NOTES[0], 'খরচ চেক করতে হবে');
  eq(Alarm.PRESET_NOTES[1], 'টাকার জন্য ফোন দিতে হবে');
  eq(Alarm.PRESET_NOTES[2], 'অর্ডার কমপ্লিট হওয়ার শেষ সময়');
  eq(Alarm.PRESET_NOTES[3], 'ক্যাম্পেইন শেষ হচ্ছে');
  eq(Alarm.PRESET_NOTES[4], 'ব্যালেন্স কম — ক্লায়েন্টকে জানাতে হবে');
  eq(Alarm.PRESET_NOTES[5], 'ফান্ড লোড করতে হবে');
  eq(Alarm.PRESET_NOTES[6], 'ক্লায়েন্টকে আপডেট দিতে হবে');
  eq(Alarm.PRESET_NOTES[7], 'লিড চেক করতে হবে');
});
ok('snooze hours are 1/2/3 only — never 10 minutes', () => {
  assert.deepStrictEqual(Alarm.SNOOZE_HOURS, [1, 2, 3]);
});
ok('payload order: title = owner name, body = note then time', () => {
  const tx = { id: 'tx-1', alarm: { enabled: true, fireAt: new Date(2026, 11, 10, 15, 0, 0).getTime(), note: 'টাকার জন্য ফোন দিতে হবে', mode: 'date' } };
  const p = Alarm.payload(tx, 'Abul Bashar');
  eq(p.title, 'Abul Bashar');
  eq(p.body, 'টাকার জন্য ফোন দিতে হবে\n10 Dec 2026, 15:00');
  eq(p.extra.txId, 'tx-1');
  eq(p.extra.note, 'টাকার জন্য ফোন দিতে হবে');
});
ok('payload without a note: body is just the time', () => {
  const tx = { id: 'tx-1', alarm: { enabled: true, fireAt: new Date(2026, 11, 10, 15, 0, 0).getTime(), note: '', mode: 'date' } };
  eq(Alarm.payload(tx, 'Abul Bashar').body, '10 Dec 2026, 15:00');
});
ok('notificationId is stable and positive (same tx -> same id)', () => {
  const a = Alarm.notificationId('tx-abc-123');
  eq(a, Alarm.notificationId('tx-abc-123'));
  assert.ok(Number.isInteger(a) && a > 0 && a < 2147483648, 'id=' + a);
  assert.notStrictEqual(a, Alarm.notificationId('tx-abc-124'));
});
ok('normalizeAlarm: old tx without alarm -> null; bad alarm -> null', () => {
  eq(Alarm.normalizeAlarm(undefined), null);
  eq(Alarm.normalizeAlarm(null), null);
  eq(Alarm.normalizeAlarm({}), null);
  eq(Alarm.normalizeAlarm({ enabled: true }), null);
  eq(Alarm.normalizeAlarm({ enabled: true, fireAt: 0 }), null);
  const a = Alarm.normalizeAlarm({ enabled: true, fireAt: 123, note: 'x', mode: 'relative', setAt: 1 });
  eq(a.enabled, true); eq(a.fireAt, 123); eq(a.note, 'x'); eq(a.mode, 'relative');
});
ok('isMissed: enabled + past fireAt (v2.7.0: isDue export removed — app never used it)', () => {
  const al = { enabled: true, fireAt: NOW - 1000, note: '', mode: 'date' };
  eq(Alarm.isDue, undefined);
  eq(Alarm.isMissed(al, NOW), false); /* 1s ago — not missed yet */
  eq(Alarm.isMissed(al, NOW + 6 * 60 * 1000), true); /* 6 min past */
  eq(Alarm.isMissed({ enabled: false, fireAt: NOW - 1000 }, NOW), false);
  eq(Alarm.isMissed({ enabled: true, fireAt: NOW + 60000 }, NOW), false);
});
ok('applyCompleted: enabled alarm -> disabled (true); no alarm -> false', () => {
  const tx = { id: 't1', status: 'Completed', alarm: { enabled: true, fireAt: 1, note: '', mode: 'date' } };
  eq(Alarm.applyCompleted(tx), true);
  eq(tx.alarm.enabled, false);
  eq(Alarm.applyCompleted(tx), false);
  eq(Alarm.applyCompleted({ id: 't2', status: 'Completed' }), false);
  eq(Alarm.applyCompleted({ id: 't3', status: 'Running', alarm: { enabled: true, fireAt: 1 } }), false);
});
ok('core.ensure: old tx without alarm stays alarm-free; bad alarm is dropped', () => {
  const db = Core.ensure({ version: 1, settings: {}, customers: [], tx: [
    { id: 'old', status: 'Running' },
    { id: 'bad', status: 'Running', alarm: { enabled: true } },
    { id: 'good', status: 'Running', alarm: { enabled: true, fireAt: 999, note: 'x', mode: 'date' } }
  ], fund: [], dollarPurchases: [] });
  eq(db.tx[0].alarm, undefined);
  eq(db.tx[1].alarm, undefined);
  eq(db.tx[2].alarm.enabled, true);
});

/* ---------- v2.7.0 (D5–D8 + custom-note flows) ---------- */
ok('v2.7.0 D6: relative hours/minutes clamp at 23/59 (90h/90m -> 23h59m)', () => {
  const r = Alarm.computeFireTime('relative', { days: 0, hours: 90, minutes: 90 }, NOW);
  eq(r.error, undefined);
  eq(r.fireAt, NOW + (23 * 60 + 59) * 60000);
  eq(Alarm.computeFireTime('relative', { days: 0, hours: 24, minutes: 0 }, NOW).fireAt, NOW + 23 * 3600 * 1000);
  eq(Alarm.computeFireTime('relative', { days: 0, hours: 0, minutes: 60 }, NOW).fireAt, NOW + 59 * 60000);
  /* clamp-এর পরেও 0/0/0 empty, আর দিনের ক্যাপ 365 আগের মতোই */
  eq(Alarm.computeFireTime('relative', { days: 0, hours: 0, minutes: 0 }, NOW).error, 'empty');
  eq(Alarm.computeFireTime('relative', { days: 366, hours: 0, minutes: 0 }, NOW).error, 'invalid');
});
ok('v2.7.0 custom note: payload carries the custom note (not a chip)', () => {
  const note = 'আমার নিজের নোট — কাল সকালে ফোন দিতে হবে';
  const tx = { id: 'tx-1', alarm: { enabled: true, fireAt: new Date(2026, 11, 10, 15, 0, 0).getTime(), note: note, mode: 'date' } };
  const p = Alarm.payload(tx, 'Abul Bashar');
  eq(p.body, note + '\n10 Dec 2026, 15:00');
  eq(p.extra.note, note);
});
ok('v2.7.0 custom note: normalizeAlarm + Core.ensure slice the note to 200 chars', () => {
  const long = 'ক'.repeat(250);
  eq(Alarm.normalizeAlarm({ enabled: true, fireAt: 123, note: long, mode: 'date' }).note.length, 200);
  const db = Core.ensure({ version: 1, settings: {}, customers: [], tx: [
    { id: 't', status: 'Running', alarm: { enabled: true, fireAt: 999, note: long, mode: 'date' } }
  ], fund: [], dollarPurchases: [] });
  eq(db.tx[0].alarm.note.length, 200);
  /* 200-এর মধ্যে নোট অপরিবর্তিত থাকে */
  eq(Alarm.normalizeAlarm({ enabled: true, fireAt: 123, note: 'ছোট নোট', mode: 'date' }).note, 'ছোট নোট');
});
ok('v2.7.0 D7: settled -> Completed migration disables the alarm (flag only)', () => {
  const db = Core.ensure({ version: 1, settings: {}, customers: [], tx: [
    { id: 's1', status: 'Running', settled: true, settledProfit: 5, settledAt: 1, alarm: { enabled: true, fireAt: 999, note: 'x', mode: 'date' } },
    { id: 's2', status: 'Running', settled: true, alarm: { enabled: false, fireAt: 999, note: '', mode: 'date' } }
  ], fund: [], dollarPurchases: [] });
  eq(db.tx[0].status, 'Completed');
  eq(db.tx[0].settled, undefined);
  eq(db.tx[0].alarm.enabled, false);
  eq(db.tx[0].alarm.fireAt, 999); /* fireAt/নোট অপরিবর্তিত — শুধু enabled নামে */
  eq(db.tx[1].alarm.enabled, false);
});

/* ---- মক Capacitor LocalNotifications দিয়ে প্লাগইন পথ ---- */
function mockPlugin() {
  const calls = { schedule: [], cancel: [], actionTypes: null, listeners: {} };
  global.window = { Capacitor: { Plugins: { LocalNotifications: {
    checkPermissions: async () => { calls.permCheck = (calls.permCheck || 0) + 1; return { display: 'granted' }; },
    requestPermissions: async () => ({ display: 'granted' }),
    registerActionTypes: async (opts) => { calls.actionTypes = opts; return {}; },
    createChannel: async (opts) => { (calls.channels = calls.channels || []).push(opts); return {}; },
    schedule: async (opts) => { calls.schedule.push(opts); return { notifications: opts.notifications }; },
    cancel: async (opts) => { calls.cancel.push(opts); return {}; },
    checkExactNotificationSetting: async () => ({ status: 'granted' }),
    changeExactNotificationSetting: async () => ({ status: 'granted' }),
    addListener: async (ev, fn) => { calls.listeners[ev] = fn; return { remove: async () => {} }; }
  } } } };
  return calls;
}
async function withMock(fn) {
  const prev = global.window;
  const calls = mockPlugin();
  try { return await fn(calls); }
  finally { if (prev === undefined) delete global.window; else global.window = prev; }
}

(async () => {
  let n = 0;
  async function aok(name, fn) { await fn(); n++; console.log('  PASS ' + name); }

  /* v2.7.2 (Item B) — alarm channel: fresh modules (the one-time
     channel/action-type flags are module state; the shared module
     below must stay pristine for the existing schedule checks). */
  await aok('v2.7.2 alarm channel: schedule creates a HIGH-importance channel (id cm-alarm, importance 4, vibration on) and posts to it', async () => {
    delete require.cache[require.resolve('../src/alarm.js')];
    const AlarmFresh = require('../src/alarm.js');
    await withMock(async (calls) => {
      const tx = { id: 'tx-9', alarm: { enabled: true, fireAt: new Date(2026, 11, 10, 15, 0, 0).getTime(), note: 'খরচ চেক করতে হবে', mode: 'date' } };
      const r = await AlarmFresh.schedule(tx, 'Aslam', { channelName: 'Campaign alarm', channelDesc: 'Campaign reminders' });
      eq(r.ok, true);
      eq(AlarmFresh.ALARM_CHANNEL_ID, 'cm-alarm');
      eq(AlarmFresh.ALARM_CHANNEL_IMPORTANCE, 4);
      eq((calls.channels || []).length, 1);
      eq(calls.channels[0].id, 'cm-alarm');
      eq(calls.channels[0].importance, 4);
      eq(calls.channels[0].vibration, true);
      eq(calls.channels[0].name, 'Campaign alarm');
      const notif = calls.schedule[0].notifications[0];
      eq(notif.channelId, 'cm-alarm');
      /* Second schedule reuses the channel — createChannel runs once. */
      const tx2 = { id: 'tx-10', alarm: { enabled: true, fireAt: new Date(2026, 11, 10, 16, 0, 0).getTime(), note: '', mode: 'date' } };
      await AlarmFresh.schedule(tx2, 'Aslam');
      eq((calls.channels || []).length, 1);
      eq(calls.schedule[1].notifications[0].channelId, 'cm-alarm');
    });
  });
  await aok('v2.7.2 alarm channel: plugin without createChannel (or a failing one) still schedules — the default channel is the fallback', async () => {
    /* Fresh module: the one-time channel flag is module state, so a
       fresh require is needed to exercise the no-createChannel path. */
    delete require.cache[require.resolve('../src/alarm.js')];
    const AlarmFresh = require('../src/alarm.js');
    await withMock(async (calls) => {
      delete global.window.Capacitor.Plugins.LocalNotifications.createChannel;
      const tx = { id: 'tx-11', alarm: { enabled: true, fireAt: new Date(2026, 11, 10, 15, 0, 0).getTime(), note: '', mode: 'date' } };
      const r = await AlarmFresh.schedule(tx, 'Aslam');
      eq(r.ok, true);
      eq(calls.schedule.length, 1);
      eq(calls.schedule[0].notifications[0].channelId, 'cm-alarm');
    });
    delete require.cache[require.resolve('../src/alarm.js')];
    const AlarmFresh2 = require('../src/alarm.js');
    await withMock(async (calls) => {
      global.window.Capacitor.Plugins.LocalNotifications.createChannel = async () => { throw new Error('no channel'); };
      const tx = { id: 'tx-12', alarm: { enabled: true, fireAt: new Date(2026, 11, 10, 15, 0, 0).getTime(), note: '', mode: 'date' } };
      const r = await AlarmFresh2.schedule(tx, 'Aslam');
      eq(r.ok, true, 'a throwing createChannel never blocks the schedule');
      eq(calls.schedule.length, 1);
    });
  });

  await aok('schedule: OS call carries id/title/body (name->note->time), at + allowWhileIdle, actionTypeId', async () => {
    await withMock(async (calls) => {
      const tx = { id: 'tx-9', alarm: { enabled: true, fireAt: new Date(2026, 11, 10, 15, 0, 0).getTime(), note: 'খরচ চেক করতে হবে', mode: 'date' } };
      const r = await Alarm.schedule(tx, 'Aslam');
      eq(r.ok, true);
      eq(calls.schedule.length, 1);
      const notif = calls.schedule[0].notifications[0];
      eq(notif.title, 'Aslam');
      eq(notif.body, 'খরচ চেক করতে হবে\n10 Dec 2026, 15:00');
      eq(notif.id, Alarm.notificationId('tx-9'));
      eq(notif.actionTypeId, 'ALARM');
      eq(notif.schedule.allowWhileIdle, true);
      eq(new Date(notif.schedule.at).getTime(), tx.alarm.fireAt);
      /* action types: Dismiss + Snooze 1h/2h/3h (never 10 min) */
      const acts = calls.actionTypes.types[0].actions.map(a => a.id);
      assert.deepStrictEqual(acts, ['dismiss', 'snooze-1', 'snooze-2', 'snooze-3']);
    });
  });
  await aok('schedule: permission denied -> no schedule call, reason reported', async () => {
    await withMock(async (calls) => {
      global.window.Capacitor.Plugins.LocalNotifications.checkPermissions = async () => ({ display: 'denied' });
      global.window.Capacitor.Plugins.LocalNotifications.requestPermissions = async () => ({ display: 'denied' });
      const tx = { id: 'tx-9', alarm: { enabled: true, fireAt: NOW + 3600000, note: '', mode: 'date' } };
      const r = await Alarm.schedule(tx, 'Aslam');
      eq(r.ok, false); eq(r.reason, 'permission-denied');
      eq(calls.schedule.length, 0);
    });
  });
  await aok('schedule: no plugin (PC/web) -> no-plugin, never throws', async () => {
    delete global.window;
    const tx = { id: 'tx-9', alarm: { enabled: true, fireAt: NOW + 3600000, note: '', mode: 'date' } };
    const r = await Alarm.schedule(tx, 'Aslam');
    eq(r.ok, false); eq(r.reason, 'no-plugin');
  });
  await aok('cancel: uses the same stable notification id', async () => {
    await withMock(async (calls) => {
      const r = await Alarm.cancel('tx-9');
      eq(r.ok, true);
      eq(calls.cancel[0].notifications[0].id, Alarm.notificationId('tx-9'));
    });
  });
  await aok('checkExactAlarm: granted passes through; no plugin -> unsupported', async () => {
    await withMock(async () => {
      const r = await Alarm.checkExactAlarm();
      eq(r.supported, true); eq(r.status, 'granted');
    });
    delete global.window;
    eq((await Alarm.checkExactAlarm()).supported, false);
  });
  await aok('reconcile: future alarm scheduled, Completed alarm cancelled, past alarm left alone', async () => {
    await withMock(async (calls) => {
      const db = { tx: [
        { id: 'tx-future', status: 'Running', alarm: { enabled: true, fireAt: Date.now() + 3600000, note: '', mode: 'date' } },
        { id: 'tx-done', status: 'Completed', alarm: { enabled: true, fireAt: Date.now() + 3600000, note: '', mode: 'date' } },
        { id: 'tx-past', status: 'Running', alarm: { enabled: true, fireAt: Date.now() - 60000, note: '', mode: 'date' } },
        { id: 'tx-off', status: 'Running', alarm: { enabled: false, fireAt: Date.now() + 3600000, note: '', mode: 'date' } },
        { id: 'tx-none', status: 'Running' }
      ] };
      const out = await Alarm.reconcile(db, tx => 'Owner-' + tx.id);
      eq(out.scheduled, 1);
      eq(out.cancelled, 1);
      eq(out.skipped, 0);
      assert.deepStrictEqual(out.changedTxIds, ['tx-done']);
      eq(db.tx[1].alarm.enabled, false);
      eq(calls.schedule.length, 1);
      eq(calls.schedule[0].notifications[0].id, Alarm.notificationId('tx-future'));
      eq(calls.cancel.length, 2); /* Completed + disabled-elsewhere both cancelled */
      eq(calls.cancel[0].notifications[0].id, Alarm.notificationId('tx-done'));
    });
  });

  console.log('alarm.test.js: ' + (passed + n) + ' PASS');
})();
