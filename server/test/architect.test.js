import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {partition,verify,analyze} from '../architect.js';
import {functionalMap} from '../../src/functions.js';
const path='payment.js';
const body='function a(x){return b(x)}\nfunction b(x){return x.trim()}';
const snapshot=new Map([[path,body]]);
const arch={files:[{path,contentHash:createHash('sha256').update(body).digest('hex'),symbols:[1,2].map(line=>({line,type:'function'}))}],callGraph:{edges:[{callerFile:path,calleeFile:path,line:1,calleeId:'b'}],nodes:[{id:'b',line:2}]}};
test('reject stale source and fabricated evidence',()=>{
 assert.equal(partition(arch,new Map()).total,0);
 const {batches,total}=partition(arch,snapshot);
 assert.equal(total,2);
 assert.deepEqual(verify(JSON.stringify({blocks:[{id:1,name:'a',purpose:'b',quote:'x.trim()'}]}),batches[0]),[]);
});
test('source contract separates same-file functions and rejects unsupported reverse relations',async()=>{
 const status={};
 const features=await analyze(arch,snapshot,status,async prompt=>{
   if(prompt.includes('function a(x)'))return JSON.stringify({blocks:['return b(x)','return x.trim()'].map((quote,i)=>({quote,id:i+1,name:'n',purpose:'p'}))});
   return JSON.stringify({modules:[1,2].map(i=>({ids:[i],name:'m'+i})),relations:[{from:1,to:2,why:'forward'},{from:2,to:1,why:'back'}]});
 });
 assert.equal(status.mapped,2);
 assert.equal(features[0].relations.length,1);
 assert.equal(features[1].relations.length,0);
 const groups=functionalMap(arch,{features});
 assert.equal(groups[0].symbols,1);
 assert.ok(groups.some(g=>g.outgoing.length===1));
});
test('misleading file names cannot produce business labels',()=>{
 assert.equal(functionalMap(arch)[0].name,path);
});
