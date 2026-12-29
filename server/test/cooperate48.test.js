import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {routePackets,reviewPaths,validatePaths} from '../pathReview.js';
import {enrich} from '../../src/cooperate.js';
import {statusOf} from '../../src/businessStatus.js';
import {buildTypeScriptCallGraph} from '../codeIntelligence.js';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const file='a.js',source="app.post('/buy',()=>pay());app.get('/admin',()=>audit());\nfunction pay(){return debit()}";
const snapshot=new Map([[file,source]]);
const endpoint={key:'POST /buy',handler:{file,start:1,end:1,begin:0,finish:source.indexOf('app.get')},trace:[{source:file,line:1,depth:1,target:{id:'pay',file,start:2,end:2}}]};
const arch={files:[{path:file,contentHash:createHash('sha256').update(source).digest('hex')}],uiFeatures:[{source:'ui',blocks:[{file}],id:'one',endpoints:[endpoint]},{id:'two',endpoints:[]}]};
const answer=(quote='()=>pay()')=>JSON.stringify({paths:[{id:0,purpose:'购买扣款',evidence:[{source:0,line:1,quote},{source:1,line:2,quote:'return debit()'}]}]});
test('reject stale snapshots, sibling routes and fabricated quotes',()=>{
 assert.equal(routePackets(arch,new Map([[file,source+' ']])).length,0);
 for(const q of ['()=>audit()','dropTable()'])assert.deepEqual(validatePaths(answer(q),routePackets(arch,snapshot)),[]);
});
test('route review keeps unresolved entries and cannot change native edges',async()=>{
 const status={};await reviewPaths(arch,snapshot,status,async()=>answer());
 const rows=enrich(arch.uiFeatures,status.paths);
 assert.equal(rows.length,2);assert.ok(rows[0].endpoints[0].reading.linked);
 assert.equal(rows[0].endpoints[0].trace,endpoint.trace);
 assert.equal(enrich(arch.uiFeatures,[{...status.paths[0],request:'GET /other'}])[0].endpoints[0].reading,undefined);
});
test('empty and throw-only calls take precedence over route explanations',async()=>{
 const root=mkdtempSync(join(tmpdir(),'signals48-'));
 try{
 writeFileSync(join(root,'screen.jsx'),"function UI(){const [p,setP]=useState('');return <><button onClick={()=>setP('a')}>发货</button>{p==='a'&&<div><button onClick={()=>fetch('/send')}>执行</button></div>}</>}");
 writeFileSync(join(root,'api.js'),"function empty(){} function refuse(){throw Error('disabled')} app.get('/send',()=>{empty();refuse()})");
 const [g]=(await buildTypeScriptCallGraph(root,['screen.jsx','api.js'])).uiFeatures;
 assert.deepEqual(g.endpoints[0].cautions.map(m=>m.kind),['空函数体','仅抛出异常']);
 assert.equal(statusOf([g])[0],'warn');
 }finally{rmSync(root,{recursive:true,force:true})}
});
test('two independent citations link the interface to a semantic module',async()=>{
 const {analyze}=await import('../architect.js');
 const status={};
 const features=await analyze({...arch,files:[{...arch.files[0],symbols:[{type:'function',line:2}]}]},snapshot,status,async prompt=>{
  if(prompt.includes('逐条核对入口'))return answer();
  if(prompt.includes('逐块阅读'))return JSON.stringify({blocks:[{id:2,name:'扣款',purpose:'扣减余额',quote:'return debit()'}]});
  if(prompt.includes('归并系统域'))return JSON.stringify({modules:[{ids:[2],name:'扣款'}]});
  return '{"reviews":[]}';
 });
 const [entry]=enrich(arch.uiFeatures,status.paths);
 assert.equal(entry.relations[0].target,features[0].id);
 assert.equal(entry.relations[0].handlerLine,2);
});
