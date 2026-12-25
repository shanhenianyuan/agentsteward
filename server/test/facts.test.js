import test from 'node:test';
import assert from 'node:assert/strict';
import {external,overview,impact} from '../../src/facts.js';
import {functionalMap} from '../../src/functions.js';
const arch={files:['a.js','b.js'].map(path=>({path}))};
test('CodeBoarding nested references preserve directed edges and reject absent paths',()=>{
 const child=(component_id,name,path)=>({component_id,name,key_entities:[{reference_file:path}]});
 const doc={components:[{name:'UI',components:[child('1','Form','a.js')]},child('2','Storage','b.js'),child('3','Missing','fake')],components_relations:[{src_id:'1',dst_id:'2'}]};
 const groups=functionalMap(arch,external(doc,arch));
 assert.equal(groups.length,2);
 assert.equal(overview(groups).pairs[0].a,'UI');
 assert.equal(overview(groups,'UI').nodes[0].title,'Form');
});
test('layer import resolves known node IDs',()=>{
 assert.deepEqual(external({layers:[{id:'l',name:'Layer',nodeIds:['a','missing']}],nodes:[{id:'a',filePath:'a.js'}]},arch).features[0].files,['a.js']);
});
test('query export validates paths and reverse impact handles cycles',()=>{
 const {edges}=external([{source:'a.js',target:'b.js'},{source:'b.js',target:'a.js'},{source:'c.js',target:'a.js'}],arch);
 assert.equal(edges.length,2);
 const groups=functionalMap({...arch,externalEdges:edges},{features:arch.files.map(({path})=>({name:path,id:path,source:'managed',files:[path]}))});
 const result=impact(groups[0],[{filePath:groups[0].name},{filePath:'missing'}]);
 assert.equal(result.changed.length,1);assert.equal(result.affected.length,1);
});
