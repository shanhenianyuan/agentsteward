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
test('test imports do not imply passing verification or new features',()=>{
 const groups=functionalMap({files:['orders.ts','tests/order.ts','order_test.py'].map(path=>({path})),fileEdges:[{source:'tests/order.ts',target:'orders.ts'}]});
 assert.equal(groups.length,1);
 assert.equal(groups[0].testFiles.size,1);
 assert.equal(groups[0].pass,0);
 assert.equal(groups[0].evidence,'有测试引用');
});
test('unknown capabilities retain independent folder boundaries',()=>{
 const groups=functionalMap({files:[{path:'lib/foam/x.ts'},{path:'lib/pool/y.ts'}],logicEdges:[['lib/foam/x.ts','lib/pool/y.ts','x','y',33]]});
 assert.equal(groups.length,2);
 assert.match([...groups.find(g=>g.outgoing.length).outgoing[0].proof.get('静态调用')][0],/L33/);
});
test('failed execution takes precedence over a matching source file',()=>{
 const [g]=functionalMap(arch,{features:[{id:'a',name:'下单',source:'managed',files:['orders.ts'],acceptanceCriteria:['ok']}],testCases:[{id:'a1',featureIds:['a']}],testRuns:[{testResults:[{testCaseId:'a1',status:'failed'}]}]});
 assert.equal(g.evidence,'用例失败');
 assert.equal(g.criteria,1);
});
import ts from 'typescript';
import {httpMap} from '../httpMap.js';
test('static HTTP relationships use method, path, and unambiguous endpoints',()=>{
 const map=httpMap(ts);
 function read(file,body){
  const ast=ts.createSourceFile(file,body,ts.ScriptTarget.Latest,true);
  function walk(n){
    if(ts.isCallExpression(n))map.collect(n,file,1);
    ts.forEachChild(n,walk);
  }
  walk(ast);
 }
 read('upload.js',`request.open('POST','/api/projects/upload');fetch('/api/projects/upload');fetch('/list?q=1');fetch('/list',{...options});fetch(url);`);
 read('server/index.js',`app.post('/api/projects/upload', handler);app.get('/list', handler)`);
 assert.equal(map.resolve().length,2);
 read('server/two.js',`app.get('/list',other)`);
 assert.deepEqual(map.resolve().map(x=>x.request),['POST /api/projects/upload']);
 const groups=functionalMap({files:['upload.js','server/index.js'].map(path=>({path})),httpEdges:map.resolve()});
 assert.ok(groups.find(g=>g.name==='文件传输').outgoing[0].proof.has('HTTP 匹配'));
});
