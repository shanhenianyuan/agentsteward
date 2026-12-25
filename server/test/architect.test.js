import test from 'node:test';
import assert from 'node:assert/strict';
import {summarize,validate} from '../architect.js';
const files=[{path:'x.ts',source:'secret',symbols:[{name:'run'}]},{path:'y.ts'}];
test('metadata only, evidence indexed',()=>{
 const {input}=summarize({files,fileEdges:[{source:'x.ts',target:'y.ts'}]});
 assert.deepEqual(input.dependencies,['0>1']);
 assert.ok(!JSON.stringify(input).includes('secret'));
});
test('reject unknown references, duplicates and invalid model responses',()=>{
 const step={name:'运行',action:'执行',files:[1,1,-1,99,'x.ts']};
 const result=validate(JSON.stringify({steps:[step,step]}),files);
 assert.deepEqual(result.map(n=>n.files),[['y.ts']]);
 assert.throws(()=>validate('{"steps":[]}',files));
 assert.throws(()=>validate('not JSON',files));
});
