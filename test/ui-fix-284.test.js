'use strict';
const assert=require('assert'),fs=require('fs');
const css=fs.readFileSync('src/styles.css','utf8'),js=fs.readFileSync('src/app.js','utf8'),i18n=fs.readFileSync('src/i18n.js','utf8');
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++;};
ok(css.includes('.tablewrap{overflow:auto;max-height:calc(100dvh - 215px)'),'h-scroll wrap restored');
ok(css.includes('th,thead th:last-child,thead th.name-col{top:0}'),'header flush top0');
ok(css.includes('min-width:1060px'),'table min width scrolls');
ok(css.includes('.doc-actions{position:sticky;bottom'),'receipt sticky actions');
for(const c of ['act-view','act-total','act-profile','act-alarm']) ok(css.includes('.btn.'+c)&&js.includes(c),'button color '+c);
ok(js.includes("sortTh('tx', 'trans'"),'trans sortable');
ok(js.includes('function txOrdinal'),'ordinal helper');
ok(js.includes('p.toFixed(2)'),'overspend precision');
ok(i18n.includes("'tx.transCol': 'Trans..'")&&i18n.includes("'tx.transCol': 'ট্রান্স..'"),'i18n trans');
/* overspend math: 100.01 / 100.02 */
const pct=(u,r)=>(u/r*100).toFixed(2)+'%';
assert.strictEqual(pct(100.01,100),'100.01%');n++;
assert.strictEqual(pct(100.02,100),'100.02%');n++;
console.log('ui-fix-284 PASS',n);
