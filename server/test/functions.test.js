import test from 'node:test';
import assert from 'node:assert/strict';
import {functionalMap} from '../../src/functions.js';
const arch={files:['orders.ts','payment.ts','tests/order.ts'].map(path=>({path})),fileEdges:[{source:'orders.ts',target:'payment.ts'}]};
test('only indexed dependencies give directed links',()=>{
 const groups=functionalMap(arch);
 assert.equal(groups.length,2);
 assert.equal(groups.find(g=>g.name==='订单管理').outgoing[0].b.name,'支付结算');
});
test('managed semantics override guesses and latest per-case failure wins',()=>{
 const result=status=>({testResults:[{testCaseId:'t',status}]});
 const groups=functionalMap(arch,{features:[{id:'a',name:'交易',source:'managed',files:['orders.ts']}],testCases:[{id:'t',featureIds:['a']}],testRuns:[result('failed'),result('passed')]});
 assert.equal(groups[0].name,'交易');
 assert.equal(groups[0].fail,1);
 assert.equal(groups[0].pass,0);
});
import {implementation} from '../../src/functions.js';
test('call paths require the precise intermediate file and symbol',()=>{
 const arch={logicEdges:[['a','b','run','step',3],['b','d','other','wrong',4],['b','c','step','end',9]]};
 const chains=implementation(arch,{files:new Map([['a',{}]])});
 assert.deepEqual(chains[0].map(n=>n.name),['run','step','end']);
 assert.equal(chains[0][2].line,9);
});
import {journeys,operations} from '../../src/journeys.js';
test('workflow follows suggested usage order and never invents absent steps',()=>{
 const groups=['支付结算','无关服务','订单管理','商品管理'].map((name,id)=>({name,id}));
 assert.deepEqual(journeys(groups)[0].steps.map(s=>s.id),[3,2,0]);
 assert.equal(journeys(groups.slice(0,2)).length,0);
});
test('operation drill distinguishes same-named functions in separate files',()=>{
 const files=new Map(['a','b'].map(path=>[path,{path,symbols:[{name:'run'}]}]));
 assert.equal(operations({files},[[{file:'a',name:'run'}]]).length,2);
});
