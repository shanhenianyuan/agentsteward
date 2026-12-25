import test from 'node:test';
import assert from 'node:assert/strict';
import {percent} from '../../src/upload.js';
import {unpack} from '../bundle.js';
test('sub-percent transfer, unknown total and completion',()=>{
 assert.equal(percent(3,1000),.3);
 assert.equal(percent(1,0),undefined);
 assert.equal(percent(99999,100000),99.9);
 assert.equal(percent(42,42),100);
});
const pack=(entries,data)=>Buffer.from(JSON.stringify({name:'x',uploadId:'abc',entries})+'\n'+data);
test('preserves file order and bytes',()=>{
 const x=unpack(pack([['a.js',0],['目录/b.ts',3]],'中'));
 assert.equal(x.files[1].buffer.toString(),'中');
 assert.equal(x.body.paths[1],'目录/b.ts');
});
test('reject malformed, truncated, oversized or trailing data',()=>{
 for(const n of [-1,2.5,1,3,2097153]) assert.throws(()=>unpack(pack([['a.js',n]],'ab')));
 assert.throws(()=>unpack(Buffer.from('x')));
});
