import test from 'node:test';
import assert from 'node:assert/strict';
import {drillModel, layoutDrill} from '../../src/drill.js';

const files=['src/api/main.ts','src/core/math.ts','src/readme.md','config.ts'].map(path=>({path,lines:2}));
const [main,math]=files;
const architecture={files,fileEdges:[{source:main.path,target:math.path}]};
test('directory level separates containment and actual dependencies',()=>{
 const graph=layoutDrill(drillModel(architecture,'src/'),'',0,800);
 assert.equal(graph.edges.filter(e=>e.kind==='contains').length,3);
 assert.equal(graph.edges.filter(e=>e.kind==='import').length,1);
 assert.ok(graph.edges.every(e=>e.points.every(p=>Number.isFinite(p.x+p.y))));
 const leaf=layoutDrill(drillModel(architecture,'src/api/'),'',0,440);
 assert.equal(leaf.edges[0].kind,'contains');
 assert.equal(leaf.nodes[1].title,'main.ts');
 assert.equal(drillModel(architecture,null).nodes[0].title,'config.ts');
});
test('file drill shows incoming and outgoing directed evidence',()=>{
 assert.equal(drillModel(architecture,'',main.path).edges[0].source,'anchor');
 assert.equal(drillModel(architecture,'',math.path).edges[0].target,'anchor');
});
test('function focus isolates actual calls, external targets and recursive calls',()=>{
 const nodes=[main,math].map((f,i)=>({id:f.path+'#f',qualifiedName:'f',filePath:f.path,line:i+1,type:'function'}));
 const edges=nodes.map(n=>({callerId:nodes[0].id,calleeId:n.id,line:3}));
 const g=drillModel(architecture,'',main.path,{nodes,edges},'symbol:'+nodes[0].id);
 assert.equal(g.nodes.length,1);
 assert.equal(g.nodes[0].kind,'external');
 assert.equal(g.nodes[0].path,math.path);
 assert.equal(layoutDrill(g,'',0,820).edges.length,2);
});
test('large directory search reaches nodes beyond first page and clamps stale pages',()=>{
 const g=drillModel({files:Array.from({length:101},(_,i)=>({path:'x/f'+i+'.js'}))},'x/');
 assert.equal(layoutDrill(g,'',0,720).nodes.length,7);
 const result=layoutDrill(g,'f100',15,720);
 assert.equal(result.index,0);
 assert.equal(result.nodes[1].path,'x/f100.js');
});
