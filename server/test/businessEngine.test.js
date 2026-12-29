import test from 'node:test';
import assert from 'node:assert/strict';
import {providerFor} from '../semanticProvider.js';
import {synthesize} from '../businessEngine.js';
import {callView} from '../../src/businessStatus.js';
test('local default and explicit consent, no implicit provider fallback',()=>{
 assert.equal(providerFor({DEEPSEEK_API_KEY:'x'}),null);
 assert.equal(providerFor({STEWARD_PROVIDER:'chat',DSH_SEND_SOURCE:'true',STEWARD_CHAT_MODEL:'m',STEWARD_CHAT_URL:'https://example.org'}),null);
 assert.equal(providerFor({STEWARD_PROVIDER:'local',DSH_ARCHITECTURE:'true',DSH_SEND_SOURCE:'true',DEEPSEEK_API_KEY:'x'}),null);
 assert.equal(providerFor({DSH_ARCHITECTURE:'true',DSH_SEND_SOURCE:'true',DEEPSEEK_API_KEY:'x'}).id,'harness');
});
test('chat transport shares text contract and refuses redirects',async()=>{
 const env={STEWARD_PROVIDER:'chat',STEWARD_CHAT_URL:'http://localhost:8000/v1/chat/completions',STEWARD_SEND_SOURCE:'true',STEWARD_CHAT_MODEL:'local'};
 const p=providerFor(env,async (url,opt)=>{
  assert.equal(opt.redirect,'error');assert.equal(JSON.parse(opt.body).messages[0].content,'example');
  return Response.json({choices:[{message:{content:'{}'}}]});
 });
 assert.equal(await p.ask('example'),'{}');
 await assert.rejects(providerFor(env,async()=>Response.json({})).ask('x'));
});
test('call sites stay in handler span, cycles stop, evidence maps to original code',()=>{
 const e={key:'POST /x',handler:{file:'api',start:5,end:8}};
 const g={files:['api'],blocks:[],relations:[],endpoints:[e]};
 const site=(source,line,caller,id)=>({source,line,caller,target:{file:'lib',line:1,id,name:id}});
 synthesize([g],[site('api',4,null,'outside'),site('api',6,null,'a'),site('lib',1,'a','b'),site('lib',2,'b','a')]);
 assert.deepEqual(e.trace.map(s=>s.target.id),['a','b']);
 g.files=new Map();assert.equal(callView(g,e,0).nodes[1].title,'b');
});
