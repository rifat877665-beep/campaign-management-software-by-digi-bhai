'use strict';
/* v2.8.6 — WhatsApp campaign-first one-to-one, invoice labels/line-sum,
   phone fallback, Settings/sticky/margin UI anchors. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/core.js');
const Receipt = require('../src/receipt.js');

function db() { const d = C.defaultDb(); d.settings.lowBalanceUsd = 5; return d; }
function cust(d, name, phone, note) {
  const c = { id: 'c' + d.customers.length, name, page: name + ' Page', phone: phone || '01712345678', note: note || '', heldCarry: [] };
  d.customers.push(c); return c;
}
/* paid chosen so dollars = paid*(1-.23)/136.5 ; use marginExplicit 0, rate 100 => dollars=paid/100 */
function tx(d, c, o) {
  const t = Object.assign({ id: 't' + d.tx.length, customerId: c.id, date: '2026-12-01', page: c.page,
    paid: 1000, rate: 100, marginPct: 0, marginExplicit: true, used: 0, status: 'Running',
    campaignNumber: d.tx.length + 1, campaignName: '', createdAt: '2026-12-01T10:00:00' }, o || {});
  d.tx.push(t); return t;
}
let n = 0; const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

/* Sahin: Hotel Due $2, Agro surplus $4.90 — due msg must say $2.00 due,
   never $0.00; totals labelled separately. */
{
  const d = db(); const s = cust(d, 'Sahin', '8801958179619', 'Agro Page number: +880 1712-345678');
  const hotel = tx(d, s, { page: 'Hotel and Resort Project - BD', paid: 1000, used: 12 }); // $10 recv, -$2
  const agro = tx(d, s, { page: 'Bangladesh Agro Resort - Pirojpur', paid: 704, used: 2.14 }); // $7.04, left 4.90
  assert.strictEqual(C.waTypeFor(d, s, '', hotel), 'due'); n++;
  const msg = C.messageFor(d, s, '', hotel);
  ok(msg.includes('$2.00 বকেয়া'), 'hotel due main sentence $2.00: ' + msg);
  ok(!msg.includes('$0.00 বকেয়া'), 'never $0 due');
  ok(msg.includes('সর্বমোট অবশিষ্ট ব্যালেন্স: $4.90'), 'labelled total remaining');
  ok(msg.includes('সর্বমোট বকেয়া (Due): $2.00'), 'labelled total due');
  /* generic on Agro (left 4.90 <= 5) => lowbalance with Agro numbers */
  assert.strictEqual(C.waTypeFor(d, s, '', agro), 'lowbalance'); n++;
  const low = C.messageFor(d, s, 'update', agro);
  ok(low.includes('অবশিষ্ট $4.90'), 'agro low main $4.90: ' + low);
  /* numbers: primary + second from note, deduped, validated */
  const nums = C.waNumbersFor(s);
  assert.strictEqual(nums.length, 2); n++;
  assert.strictEqual(nums[1].number, '8801712345678'); n++;
  ok(C.waLink(d, s, '', hotel, nums[1].raw).startsWith('https://wa.me/8801712345678?'), 'second number link');
  assert.strictEqual(C.waLink(d, s, '', hotel, '123'), ''); n++;
  assert.strictEqual(C.waNumberValid('01712345678'), true); n++;
  assert.strictEqual(C.waNumberValid('8801234567890'), false); n++;
}
/* Faisal: Europe left $30, Bahrain left $3.90 — low msg main = $3.90 not total */
{
  const d = db(); const f = cust(d, 'Faysal Habib');
  tx(d, f, { paid: 5538, used: 25.38, date: '2026-12-10' });
  const bah = tx(d, f, { paid: 1106, used: 7.16, date: '2026-12-11' });
  const msg = C.messageFor(d, f, '', bah);
  ok(msg.includes('অবশিষ্ট $3.90'), 'bahrain low main 3.90: ' + msg);
  ok(msg.includes('সর্বমোট অবশিষ্ট ব্যালেন্স: $33.90'), 'labelled total 33.90');
}
/* Every type one-to-one */
{
  const d = db(); const c = cust(d, 'Types');
  const run = tx(d, c, { paid: 2000, used: 5 });              // left 15 update
  const pend = tx(d, c, { paid: 2000, used: 0, status: 'Pending' });
  const comp = tx(d, c, { paid: 2000, used: 18, status: 'Completed' }); // left shown 0, usedShown 20
  const carry = tx(d, c, { paid: 2000, used: 12, status: 'Carry Forward' }); // left 8
  assert.strictEqual(C.waTypeFor(d, c, '', run), 'update'); n++;
  ok(C.messageFor(d, c, '', run).includes('মোট প্রাপ্ত $20.00, ব্যবহৃত $5.00 এবং অবশিষ্ট ব্যালেন্স $15.00'), 'update numbers');
  assert.strictEqual(C.waTypeFor(d, c, '', pend), 'pending'); /* v2.8.6 R: Pending is not paused/closed */ n++;
  assert.strictEqual(C.waTypeFor(d, c, '', comp), 'completed'); n++;
  ok(C.messageFor(d, c, '', comp).includes('সম্পন্ন হয়েছে'), 'completed template');
  ok(C.messageFor(d, c, '', comp).includes('প্রাপ্ত $20.00, ব্যবহৃত $20.00'), 'completed usedShown');
  assert.strictEqual(C.waTypeFor(d, c, '', carry), 'carryforward'); n++;
  ok(C.messageFor(d, c, '', carry).includes('অবশিষ্ট $8.00 Carry Forward'), 'carry template');
  /* started picks newest */
  const old = tx(d, c, { date: '2026-11-01', page: 'Old Page' });
  const newest = tx(d, c, { date: '2026-12-12', page: 'New Page', createdAt: '2026-12-12T09:00:00' });
  const started = C.messageFor(d, c, 'started');
  ok(started.includes("'New Page'"), 'started newest page: ' + started);
  ok(started.includes('12/12/2026'), 'started newest date');
  /* v2.8.6 R: explicit due on a non-Due campaign is blocked (no $0.00 due message) */
  assert.strictEqual(C.waTypeFor(d, c, 'due', run), 'update'); n++;
}
/* Invoice: line labels data + line-sum cent consistency */
{
  const d = db(); const c = cust(d, 'Inv');
  tx(d, c, { paid: 333, used: 1.005, page: 'Page A' });   // dollars 3.33
  tx(d, c, { paid: 333, used: 5, page: 'Page B' });       // due 1.67
  tx(d, c, { paid: 334, used: 0, page: 'Page C', status: 'Completed' });
  const inv = Receipt.buildInvoice(d, c, C);
  const sum = k => Math.round(inv.items.reduce((a, it) => a + Math.round(it[k] * 100), 0)) / 100;
  assert.strictEqual(inv.totals.paid, sum('paid')); n++;
  assert.strictEqual(inv.totals.dollars, sum('dollars')); n++;
  assert.strictEqual(inv.totals.used, sum('usedShown')); n++;
  ok(inv.items[1].due > 0 && inv.items[1].page === 'Page B' && inv.items[1].status === 'Due', 'line due/page/status');
  ok(inv.overallDue > 0 && inv.customerRemaining >= 0, 'three figures separate');
}
/* Phone fallback PDF: capture text rows */
{
  const lines = [];
  global.window = { jspdf: { jsPDF: function () {
    return { setFont() {}, setFontSize() {}, addPage() {},
      text(t) { lines.push(t); }, output() { return new ArrayBuffer(8); } };
  } } };
  delete require.cache[require.resolve('../src/mobile-pdf.js')];
  const MobilePdf = require('../src/mobile-pdf.js');
  const d = db(); const c = cust(d, 'Phone');
  tx(d, c, { paid: 1000, used: 12, page: 'Hotel Page' });
  tx(d, c, { paid: 704, used: 2.14, page: 'Agro Page' });
  const inv = Receipt.buildInvoice(d, c, C);
  MobilePdf.textPdfBytes({ kind: 'invoice', data: inv });
  const all = lines.join('\n');
  ok(all.includes('Due $2.00'), 'fallback line due: ' + all);
  ok(all.includes('Page: Hotel Page'), 'fallback page label');
  ok(all.includes('Remaining balance: $4.90'), 'fallback remaining not net');
  ok(all.includes('Overall Due: $2.00'), 'fallback overall due');
  delete global.window;
}
/* UI anchors */
{
  const app = fs.readFileSync(path.join(__dirname, '../src/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../src/styles.css'), 'utf8');
  ok(app.includes('wa.previewTitle') && app.includes('waPhone'), 'preview modal');
  ok(!app.includes('data-act="print"'), 'Print Invoice removed');
  ok(app.includes('data-act="invoicePdf"'), 'Download PDF kept');
  ok(app.includes('ui.showMarginColumn = false'), 'margin re-hides');
  ok(css.includes('columns:2') && css.includes('column-span:all'), 'settings column stacks');
  ok(css.includes('--toolbar-h') && css.includes('overflow:clip'), 'sticky header below toolbar + clip');
  ok(css.includes('rgba(124,58,237,.10)'), 'margin violet tint');
  ok(app.includes("setProperty('--toolbar-h'"), 'toolbar measured');
}
console.log('whatsapp-invoice-ui-283: ' + n + ' PASS');
