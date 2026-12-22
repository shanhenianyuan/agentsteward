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
