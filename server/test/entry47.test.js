import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTypeScriptCallGraph} from '../codeIntelligence.js';
import {entryGraph} from '../../src/businessStatus.js';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('scope, paired branches, XHR provenance and same-line route boundaries',async()=>{
 const root=mkdtempSync(join(tmpdir(),'entry47-'));
 try{
  writeFileSync(join(root,'upload.js'),"export function upload(){const r=new XMLHttpRequest();r.open('POST','/send');r.send()}");
  writeFileSync(join(root,'app.jsx'),`import {upload} from './upload.js';
   function UI(){
    const [page,setPage]=useState('');
    function save(){fetch(edit?'/item/1':'/item',{method:edit?'PUT':'POST'})}
    function send(){upload()}
    function other(){fetch('/other')}
    return <><button onClick={()=>setPage('a')}>订单</button>
    {page==='a'&&<div><button onClick={save}>保存</button><button onClick={send}>发送</button></div>}</>
   }`);
  writeFileSync(join(root,'api.js'),`function one(){} function two(){} function three(){}
   app.put('/item/1',()=>one());app.post('/item',()=>two());app.post('/send',()=>three());app.get('/other',()=>one());`);
  const [g]=(await buildTypeScriptCallGraph(root,['app.jsx','api.js','upload.js'])).uiFeatures;
  assert.deepEqual(g.endpoints.map(e=>e.trace.map(s=>s.target.name)),[['one'],['two'],['three']]);
  assert.equal(g.endpoints[2].requestFile,'upload.js');
  g.files=new Map();
  const {nodes,pairs}=entryGraph(g);
  const save=nodes.find(n=>n.title==='保存');
  assert.equal(pairs.filter(p=>p.a===save.key).length,2);
  assert.equal([...pairs.at(-1).edges[0].locations.values()][0].source,'upload.js');
 }finally{rmSync(root,{recursive:true,force:true})}
});
