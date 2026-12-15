import test from 'node:test';
import assert from 'node:assert/strict';
import { projectGraph, fileNeighborhood } from '../../src/architectureGraph.js';
test('aggregates directed evidence without inventing edges', () => {
 const modules=[{name:'a',id:'a'},{name:'b',id:'b'}];
 const edges=[{source:'a',target:'b'},{source:'a',target:'b'},{source:'b',target:'a'},{source:'a',target:'a'},{source:'a',target:'missing'}];
 assert.deepEqual(projectGraph(modules,edges).map(e=>[e.source,e.target,e.count]),[['a','b',2],['b','a',1]]);
});
test('stable edge IDs across reordered evidence',()=>{
 const m=[{name:'a',id:'a'},{name:'b',id:'b'}], e=[{source:'a',target:'b'},{source:'b',target:'a'}];
 assert.deepEqual(projectGraph(m,e).map(x=>x.id).sort(),projectGraph(m,[...e].reverse()).map(x=>x.id).sort());
});
test('file drilldown keeps incoming and outgoing evidence',()=>{
 const a={files:[{module:'a',path:'a/x.ts'},{module:'a',path:'a/y.ts'}],fileEdges:[{source:'b/z.ts',target:'a/x.ts'},{source:'a/x.ts',target:'c/z.ts'},{source:'b/z.ts',target:'a/y.ts'}]};
 assert.equal(fileNeighborhood(a,'a','X.TS').files.length,1);assert.equal(fileNeighborhood(a,'a','X.TS').edges.length,2);
});
