import test from 'node:test';
import assert from 'node:assert/strict';
import {capacity,fan} from '../../src/callLayout.js';
import {synthesize} from '../businessEngine.js';
import {buildTypeScriptCallGraph} from '../codeIntelligence.js';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('fan keeps two banks readable and non-overlapping',()=>{
 for(const [w,h] of [[1440,960],[1280,720],[390,844]]){
  const a=Array.from({length:capacity(w,h)},(_,i)=>({id:'n'+i}));
  const {children}=fan(a,[],w>=940);
  for(const [i,b] of children.entries())for(const c of children.slice(i+1))assert.ok(Math.abs(b.x-c.x)>=262||Math.abs(b.y-c.y)>=156);
 }
});
test('same field and value can connect two handlers with source locations',()=>{
 const feature={endpoints:[1,2].map(line=>({handler:{file:'r',start:line,end:line}})),relations:[],files:[],blocks:[]};
 const signals=new Map([['a',[{kind:'字段初始化',field:'stage',value:'ready',line:10}]],['b',[{kind:'字段判断',field:'stage',value:'ready',line:22}]]]);
 synthesize([feature],['a','b'].map((id,i)=>({source:'r',line:i+1,target:{id,file:'logic'}})),signals);
 assert.equal(feature.transitions[0].read,22);
});
test('injected callback cannot resolve to constructor',async()=>{
 const root=mkdtempSync(join(tmpdir(),'ui46-'));
 try{
 writeFileSync(join(root,'a.js'),'class A{constructor(cb){this.cb=cb} run(){this.cb();this.ok()} ok(){return true}}');
 const graph=await buildTypeScriptCallGraph(root,['a.js']);
 assert.ok(graph.edges.some(e=>e.callee==='A.ok'));
 assert.ok(!graph.edges.some(e=>e.callee==='A.constructor'));
 }finally{rmSync(root,{recursive:true,force:true})}
});
