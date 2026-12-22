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

import { fileFocus } from '../../src/architectureGraph.js';
test('focus graph preserves reciprocal directions, excludes missing files and self-links', () => {
  const files = ['a','b','c'].map(path => ({path}));
  const fileEdges = [['a','b'],['b','a'],['c','b'],['a','a'],['missing','a']]
    .map(([source,target]) => ({source,target}));
  const result = fileFocus({ files, fileEdges }, 'a');
  assert.equal(result.total, 1);
  assert.deepEqual(result.edges, fileEdges.slice(0,2));
  assert.equal(projectGraph(result.nodes, result.edges).length, 2);
});
test('hub pagination includes the focal file and every neighbor once', () => {
  const files = Array.from({length:45}, (_,i) => ({path:String(i)}));
  const fileEdges = files.slice(1).map(f => ({source:'0',target:f.path}));
  const views = [0,1,2].map(page => fileFocus({files,fileEdges}, '0', page));
  assert.deepEqual(views.map(v=>v.nodes.length), [21,21,5]);
  assert.equal(new Set(views.flatMap(v=>v.edges.map(e=>e.target))).size,44);
  assert.equal(fileFocus({files,fileEdges:[]},'0',2).index,0);
});

import { folderGraph } from '../../src/architectureGraph.js';
test('overview groups source folders, rolls up cross-folder evidence and hides internal edges', () => {
 const files = ['src/a/x.ts','src/b/y.ts','lib/l.ts','config.ts'].map(path=>({path,lines:2}));
 const fileEdges = [[0,2],[1,2],[0,1],[2,0],[3,0]].map(([i,j])=>({source:files[i].path,target:files[j].path}));
 const graph=folderGraph({files,fileEdges});
 assert.equal(graph.nodes.length,3);
 assert.equal(graph.nodes[0].caption,'src');
 assert.equal(graph.nodes[0].fileCount,2);
 assert.deepEqual(projectGraph(graph.nodes,graph.edges).map(x=>x.count),[2,1,1]);
 assert.equal(folderGraph({files,fileEdges},'src/').edges.length,1);
 assert.equal(folderGraph({files,fileEdges},'src/a/').nodes[0].path,'src/a/x.ts');
 assert.equal(folderGraph({files,fileEdges},null).nodes[0].caption,'config.ts');
});
import {evidencePaths, linkGroups} from '../../src/architectureGraph.js';
test('linked views resolve indexed paths only, ignoring descriptions and ambiguous names',()=>{
 const index=new Map([['a/main.ts',1],['b/main.ts',2]]);
 assert.deepEqual(evidencePaths({description:'b/main.ts',files:['main.ts','./a/main.ts'],plan:{existingChanges:[{filePath:'a\\main.ts'}]}},index),['a/main.ts']);
});
test('linked evidence decorates groups without changing underlying topology',()=>{
 const files=['src/a/a.ts','src/b/b.ts','config.ts'].map(path=>({path}));
 const g=folderGraph({files});
 const links=linkGroups(g,files.map(f=>f.path),'');
 assert.deepEqual(links.nodes.map(n=>n.hits),[2,1]);
 assert.equal(links.selected('config.ts'),g.nodes[1].id);
 assert.equal(g.nodes[0].hits,undefined);
 const sub=folderGraph({files},'src/');
 assert.equal(linkGroups(sub,['src/b/b.ts'],'src/').selected('src/b/b.ts'),sub.nodes[1].id);
});
