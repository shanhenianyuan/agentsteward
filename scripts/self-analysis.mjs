import {buildTypeScriptCallGraph} from '../server/codeIntelligence.js';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
const root=process.argv[2]||process.cwd();
const files=['src','server'].flatMap(d=>readdirSync(join(root,d)).filter(f=>/\.[jt]sx?$/.test(f)).map(f=>d+'/'+f));
const graph=await buildTypeScriptCallGraph(root,files);
if(!graph.available)throw Error(graph.reason);
const features=graph.uiFeatures||[],endpoints=features.flatMap(f=>f.endpoints);
console.log(JSON.stringify({files:files.length,entries:features.length,matches:endpoints.length,traced:endpoints.filter(e=>e.trace?.length).length,relations:features.flatMap(f=>f.relations).length,features},null,2));
