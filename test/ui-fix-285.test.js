'use strict';
const assert=require('assert'),fs=require('fs');
const css=fs.readFileSync('src/styles.css','utf8'),js=fs.readFileSync('src/app.js','utf8'),i18n=fs.readFileSync('src/i18n.js','utf8');
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++;};
/* 1 scrollbar always visible, bounded wrap, sticky cols/header */
ok(css.includes('.tablewrap{overflow-x:scroll;overflow-y:auto;max-height:calc(100dvh - 198px)'),'h-bar always + bounded');
ok(css.includes('thead th.name-col{top:0;left:0'),'name header flush sticky left');
ok(css.includes('td.act{right:0'),'actions sticky right');
ok(css.includes('.rep-card .tablewrap{max-height:'),'reports wrap bounded');
/* 2 alarm on/off + hover/active + customers colors + WhatsApp icon */
ok(css.includes('.btn.act-alarm{background:var(--card);color:#94a3b8'),'alarm OFF grey outline');
ok(css.includes('.btn.act-alarm.on{background:linear-gradient(135deg,#f59e0b,#ea580c)'),'alarm ON orange filled');
for(const c of ['act-view','act-total','act-profile','act-pause','act-archive','wa']) {
  ok(css.includes('.btn.'+c+':hover')||css.includes('.btn.'+c+'{'),'hover '+c);
  ok(css.includes('.btn.'+c+':active'),'active '+c);
}
ok(js.includes('const waIc ='),'whatsapp svg helper');
ok((js.match(/waIc\(\)/g)||[]).length>=8,'whatsapp icon used widely');
ok(!js.includes("${ic('chat')} WhatsApp"),'no generic chat icon for WhatsApp');
ok(js.includes('btn sm act-view" data-act="profile"'),'customers View blue');
ok(!js.slice(js.indexOf('function custTable()'),js.indexOf('function viewCustomers')).includes('pickSpend'),'v2.8.6 customers: no spend buttons');
/* 3 status beside search + Trans compact */
ok(js.indexOf('id="tq"')<js.indexOf('id="ts"')&&js.indexOf('id="ts"')<js.indexOf('id="txFilters"'),'tx status beside search');
ok(js.indexOf('id="fq"')<js.indexOf('id="fs"'),'cust status beside search');
ok(i18n.includes("'tx.transCol': 'Tr..'")&&i18n.includes("'tx.transCol': 'ট্র..'"),'trans short EN/BN');
ok(css.includes('td.trans-col,th.trans-col{min-width:34px;width:38px'),'trans narrow');
/* 4 reports compact */
ok(css.includes('.rep-card{margin-bottom:10px;padding:12px 14px}'),'reports compact card');
ok(js.includes('class="card rep-card"'),'reports rep-card used');
/* 5 modal sticky header/footer, delete icon-only one line */
ok(css.includes('.modal{display:flex;flex-direction:column;overflow:hidden'),'modal flex');
ok(css.includes('.modal>.body{flex:1 1 auto;overflow-y:auto'),'modal body scrolls');
ok(css.includes('.modal>footer{flex:none;position:sticky;bottom:0'),'modal footer sticky bottom');
ok(css.includes('.tx-detail-actions{position:sticky;bottom:-18px'),'detail actions sticky');
ok(css.includes('flex-wrap:nowrap;overflow-x:auto'),'detail actions one line');
ok(js.includes('btn sm danger icon-only" data-act="delTx"'),'delete icon-only');
/* 6 pause pending + checkbox same line + per-action confirm EN/BN */
ok(js.includes("tx.lifecycleStatus==='Paused'&&tx.status!=='Pending'"),'resume only explicit Paused, never Pending');
ok(js.includes("Model.lifecycleOf(tx)==='Running'&&tx.status!=='Pending'"),'pause not on Pending');
ok(css.includes('.form label.check-row{flex-direction:row;align-items:center'),'checkbox text same line');
for(const k of ['p2.confirmPause','p2.confirmResume','p2.confirmArchive','p2.confirmUnarchive','profile.usedScopeAll','profile.scopeNote'])
  ok((i18n.split("'"+k+"':").length-1)===2,'i18n EN+BN '+k);
ok(js.includes("lifecycle === 'Paused' ? 'p2.confirmPause'"),'per-action confirm map');
/* 7 archive filter logic (simulate the predicate shape) */
ok(js.includes("f.status === 'Archived' ? (Model && Model.lifecycleOf(tx) === 'Archived')"),'archived filter only archived');
ok(js.includes("!(Model && Model.lifecycleOf(tx) === 'Archived') && (!f.status"),'all statuses excludes archived');
const Model=require('../src/campaign-model.js');
const db={customers:[{id:'c1',name:'A'}],tx:[
 {id:'t1',customerId:'c1',status:'Completed',lifecycleStatus:'Archived',paid:100,rate:100,marginPct:0,used:1,date:'2026-12-01'},
 {id:'t2',customerId:'c1',status:'Running',lifecycleStatus:'Running',paid:100,rate:100,marginPct:0,used:0,date:'2026-12-02'}],
 settings:{},auditEvents:[],expenseEvents:[],depositLots:[]};
const filt=(status)=>db.tx.filter(tx=>status==='Archived'?Model.lifecycleOf(tx)==='Archived':(Model.lifecycleOf(tx)!=='Archived'&&(!status||tx.status===status||Model.lifecycleOf(tx)===status))).map(t=>t.id);
assert.deepStrictEqual(filt(''),['t2']);n++;
assert.deepStrictEqual(filt('Archived'),['t1']);n++;
assert.deepStrictEqual(filt('Completed'),[]);n++;
/* unarchive returns, money/history intact */
const before=JSON.stringify({paid:db.tx[0].paid,used:db.tx[0].used});
const r=Model.setLifecycle(db,db.tx[0],'Completed',{actor:'test',confirmed:true,reason:'unarchive'});
ok(r.ok,'unarchive ok'); assert.deepStrictEqual(filt(''),['t1','t2']);n++;
assert.strictEqual(JSON.stringify({paid:db.tx[0].paid,used:db.tx[0].used}),before);n++;
/* pending lifecycle maps Paused in model (root cause) but UI guards it */
assert.strictEqual(Model.lifecycleOf({status:'Pending'}),'Paused');n++;
/* 8 profile scope label */
ok(js.includes("t('profile.usedScopeAll')")&&js.includes("t('profile.scopeNote')"),'profile scope label in UI');
/* version clean */
ok(JSON.parse(fs.readFileSync('package.json','utf8')).version==='2.8.10','package 2.8.7');
console.log('ui-fix-285 PASS',n);
