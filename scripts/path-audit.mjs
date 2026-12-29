import {buildTypeScriptCallGraph} from '../server/codeIntelligence.js';
import {routePackets} from '../server/pathReview.js';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
const root=resolve(process.argv[2]||'.');
const files=['src','server'].flatMap(d=>readdirSync(join(root,d)).filter(f=>/\.[jt]sx?$/.test(f)).map(f=>d+'/'+f));
const snapshot=new Map(files.map(p=>[p,readFileSync(join(root,p),'utf8')]));
const graph=await buildTypeScriptCallGraph(root,files);
if(!graph.available)throw Error(graph.reason);
const uiFeatures=graph.uiFeatures;
const packets=routePackets({uiFeatures,files:files.map(path=>({path,contentHash:createHash('sha256').update(snapshot.get(path)).digest('hex')}))},snapshot);
const rows=packets.map(p=>({entry:p.screen,action:p.action,request:p.request,partialSample:p.limited,cautions:p.cautions,
 sources:p.sources.map(s=>({file:s.file,name:s.name,start:s.lines[0]?.line,end:s.lines.at(-1)?.line,uses:s.uses}))}));
console.log(JSON.stringify({mode:'local / no model',files:files.length,entries:uiFeatures.length,requests:uiFeatures.flatMap(f=>f.endpoints).length,
 packets:rows.length,partial:rows.filter(r=>r.partialSample).length,unmatched:uiFeatures.filter(f=>!f.endpoints.length).map(f=>f.name),rows},null,2));
