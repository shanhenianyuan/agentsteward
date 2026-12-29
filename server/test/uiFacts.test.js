import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {uiFacts} from '../uiFacts.js';
import {statusOf,relation,entryGraph} from '../../src/businessStatus.js';
function read(label,duplicate=false){
 const facts=uiFacts(ts);
 const code=`function Screen(){fetch('/api/ship');return <button>发货</button>}
 function UI(){const [view,setView]=useState('');return <><button onClick={()=>setView('x')}>${label}</button>{view==='x'&&<Screen/>}</>}`;
 const route="app.get('/api/ship', function handle(req,res){res.end()});";
 for(const [file,src] of [['a.jsx',code],['b.js',route.repeat(duplicate?2:1)]])facts.scan(ts.createSourceFile(file,src,99,true),file);
 return facts.resolve()[0];
}
test('navigation follows source labels and handler spans',()=>{
 const g=read('仓库出库');
 assert.equal(g.name,'仓库出库');assert.equal(g.endpoints[0].handler.file,'b.js');
 assert.equal(read('确认交付').name,'确认交付');
 g.files=new Map();assert.equal(entryGraph(g).pairs.length,2);assert.equal(entryGraph(g).pairs[1].a,'1');
 assert.match(statusOf([g])[1],/未验收/);
});
test('ambiguous endpoints are not mapped',()=>assert.equal(read('配送',true).endpoints.length,0));
test('failed tests override static evidence and shared inputs have no direction',()=>{
 assert.equal(statusOf([{fail:1,reviewStats:{implemented:2}}])[0],'bad');
 assert.ok(relation([{proof:new Map([['共享输入',new Set()]])}]).shared);
});
