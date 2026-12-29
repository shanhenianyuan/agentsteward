import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {analyze} from '../architect.js';
import {validateReview,semanticDigest} from '../semanticReview.js';
import {technicalGraph} from '../../src/facts.js';
import {functionalMap} from '../../src/functions.js';
import {journeys} from '../../src/journeys.js';

const file='orders.js',raw='function a(q){return b(q)}\nfunction b(q){if(q>0)return q;throw Error("bad")}\nfunction c(){return 0}';
const arch={files:[{path:file,contentHash:createHash('sha256').update(raw).digest('hex'),symbols:[1,2,3].map((line)=>({line,endLine:line,type:'function'}))}],callGraph:{nodes:[{id:'b',line:2}],edges:[{callerFile:file,calleeFile:file,line:1,calleeId:'b'}]}};
test('three-stage agent contract, grounded review and independent scenarios',async()=>{
 const status={};let calls=0;
 const snapshot=new Map([[file,raw],['README.md','Orders must reject invalid quantities']]);
 const features=await analyze(arch,snapshot,status,async p=>{
   calls++;
   if(p.includes('逐块阅读')){assert.match(p,/Orders must reject/);assert.match(p,/return b\(q\)/);return JSON.stringify({blocks:[{id:1,name:'接收数量',purpose:'转入校验',input:'数量',quote:'return b(q)'},{id:2,name:'校验正值',purpose:'拒绝不合法数量',rule:'q>0',error:'throw',quote:'if(q>0)'}]})}
   if(p.includes('归并系统域'))return JSON.stringify({modules:[{ids:[1],name:'提交订单',area:'交易'},{ids:[2],name:'校验数量',area:'规则'}],journeys:[{title:'下单',steps:[{id:1,action:'提交'},{id:2,action:'校验'},{id:999,action:'不存在'}]}],relations:[{from:1,to:2,why:'检查数量'}]});
   assert.match(p,/throw Error/);
   const payload=JSON.parse(p.slice(p.lastIndexOf('\n')+1));
   const entry=payload.modules.find(m=>m.source.some(b=>b.id===2));
   return JSON.stringify({reviews:[{module:entry.module,checks:[{title:'拒绝非法数量',status:'implemented',reason:'源码包含异常分支',evidence:[{id:2,quote:'throw Error("bad")'}]},{title:'持久化',status:'implemented',reason:'无证据',evidence:[{id:2,quote:'save(q)'}]}]}]});
 });
 assert.equal(calls,3);
 assert.equal(status.mapped,2);
 assert.equal(status.journeys[0].steps.length,2);
 assert.equal(features[0].relations[0].line,1);
 assert.equal(features[1].review.checks[0].evidence[0].line,2);
 assert.equal(features[1].review.checks[1].status,'uncertain');
 const groups=functionalMap(arch,{features});
 assert.equal(groups.length,3,'unmapped symbols remain visible');
 assert.equal(journeys(groups,status.journeys)[0].title,'下单');
});
test('missing behaviour cannot be certified and cross-module reference rejected',()=>{
 const batch=[{module:'a',source:[{id:1,file:'x',start:8,lines:['return 2;']}]}];
 const review=validateReview(JSON.stringify({reviews:[{module:'a',checks:[{title:'行为',reason:'未发现',status:'missing',evidence:[{id:1,quote:'return 2;'}]},{title:'验证',reason:'不存在',status:'implemented',evidence:[{id:9,quote:'return 2;'}]}]}]}),batch);
 assert.ok(review.get('a').checks.every(c=>c.status==='uncertain'));
});
test('technical graph maps shared files and actual directed references',()=>{
 const architecture={files:[{path:'src/x.js'},{path:'db/y.js'}],logicEdges:[['src/x.js','db/y.js','run','save',3,7]]};
 const groups=functionalMap(architecture,{features:[{id:'a',name:'业务',files:['src/x.js'],source:'managed'}]});
 const tech=technicalGraph(architecture,groups);
 assert.equal(tech[0].business[0].id,'a');
 assert.equal(tech[0].outgoing[0].b.name,'db/y.js');
 assert.equal([...tech[0].outgoing[0].locations.values()][0].handlerLine,7);
});
test('semantic digest budget distributes distinct files',()=>{
 const list=Array.from({length:10},(_,i)=>({id:i,file:i===9?'b':'a',name:'n',purpose:'p'.repeat(120)}));
 const digest=semanticDigest(list,600);
 assert.ok(digest.some(f=>f.file==='b'));
 assert.ok(digest.length<10);
});
test('test-source assertion evidence is independently located',()=>{
 const batch=[{module:'a',source:[{id:1,file:'x',start:1,lines:['return 2;']}],testSource:[{file:'x.test.js',lines:['import x from "./x"','assert.equal(x(),2)']}]}];
 const result=validateReview(JSON.stringify({reviews:[{module:'a',tests:[{file:'x.test.js',purpose:'验证返回值',quote:'assert.equal(x(),2)'},{file:'x.test.js',purpose:'伪造',quote:'assert.equal(x(),3)'}]}]}),batch);
 assert.equal(result.get('a').testEvidence.length,1);
 assert.equal(result.get('a').testEvidence[0].line,2);
 assert.equal(result.get('a').checks.length,0);
});
