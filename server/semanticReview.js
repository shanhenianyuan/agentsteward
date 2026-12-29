// A contract review is a second reading of the implementation, not a test runner.
// Only references to actually supplied lines may support a finding.
import {createHash} from 'node:crypto';
const text=(s,n)=>typeof s==='string'?s.trim().slice(0,n):'';
export const redact=line=>line.replace(/((?:password|secret|token|api[_-]?key)\s*[:=]\s*["'])[^"']+/ig,'$1[REDACTED]').replace(/(?:sk-|ghp_)[\w-]{16,}/g,'[REDACTED]');
export function projectIntent(snapshot){
 const docs=[];
 let budget=6000;
 for(const [file,raw] of snapshot||[]){
   if(!/(^|\/)(readme|requirements|specification|architecture)(\.[\w-]+)?\.(md|rst|txt)$/i.test(file)&&!/^(readme|requirements|specification|architecture)\.(md|rst|txt)$/i.test(file))continue;
   if(typeof raw!=='string'||budget<=0)continue;
   const body=raw.slice(0,Math.min(2000,budget)).split(/\r?\n/).map(redact).join('\n');
   docs.push({file,body});budget-=body.length;
 }
 return docs;
}
export function contextFor(batch,arch){
 const files=new Set(batch.map(b=>b.file));
 const edges=[];
 for(const e of arch.callGraph?.edges||[]){
   if(!files.has(e.callerFile)&&!files.has(e.calleeFile))continue;
   if(edges.length>=100)break;
   edges.push([e.callerFile,e.caller,e.line,e.calleeFile,e.callee]);
 }
 const interfaces=(arch.httpEdges||[]).filter(e=>files.has(e.source)||files.has(e.target)).slice(0,40);
 const imports=(arch.fileEdges||[]).filter(e=>files.has(e.source)||files.has(e.target)).slice(0,60).map(e=>[e.source,e.target]);
 return {calls:edges,interfaces,imports};
}
export function parseJson(s){
 const x=JSON.parse(s.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));
 if(!x||typeof x!=='object'||Array.isArray(x))throw Error('invalid response');
 return x;
}
export function reviewInput(features,chunks,arch,snapshot,limit=24){
 // Interleave feature evidence so the budget cannot be consumed by the first file.
 const chosen=features.slice(0,limit);
 const batches=[];let batch=[],size=0;
 const filesByPath=new Map(arch.files.map(f=>[f.path,f]));
 for(const f of chosen){
   const items=[];
   // Prefer distinct files and boundary behaviour.
   const sorted=[...f.blocks].sort((a,b)=>Number(!!b.error)-Number(!!a.error));
   let budget=14000;
   for(const block of sorted){
     const raw=chunks.get(block.id);
     if(!raw||budget<=0)continue;
     const bytes=raw.lines.join('\n').length;
     if(bytes>budget)continue;
     items.push(raw);budget-=bytes;
     if(items.length>=6)break;
   }
   if(!items.length)continue;
   const files=new Set(f.files);
   const tests=(arch.fileEdges||[]).filter(e=>files.has(e.target)&&/(^|\/)(__tests__|tests?|specs?)\/|\.(test|spec)\.|_test\./i.test(e.source)).slice(0,20).map(e=>({path:e.source,uses:e.target}));
   const testSource=[];
   let testBudget=3500;
   for(const path of new Set(tests.map(t=>t.path))){
     const raw=snapshot?.get(path);
     if(typeof raw!=='string'||createHash('sha256').update(raw).digest('hex')!==filesByPath.get(path)?.contentHash)continue;
     const lines=[];
     for(const line of raw.split(/\r?\n/)){
       if(line.length+1>testBudget)break;
       lines.push(redact(line));testBudget-=line.length+1;
       if(lines.length>=100)break;
     }
     if(lines.length)testSource.push({file:path,lines});
     if(testBudget<300||testSource.length>=3)break;
   }
   const entry={module:f.id,name:f.name,purpose:f.description,source:items,testReferences:tests,testSource};
   const length=JSON.stringify(entry).length;
   if(batch.length&&size+length>26000){batches.push(batch);batch=[];size=0}
   batch.push(entry);size+=length;
 }
 if(batch.length)batches.push(batch);
 return batches;
}
export function validateReview(raw,batch){
 const byId=new Map(batch.map(x=>[x.module,x]));
 const result=new Map();
 for(const r of parseJson(raw).reviews||[]){
   const item=byId.get(r?.module);
   if(!item||result.has(item.module))continue;
   const reviewed=new Set(item.source.map(b=>b.id));
   const findings=[];
   for(const c of (Array.isArray(r.checks)?r.checks:[]).slice(0,12)){
     if(!['implemented','partial','missing','uncertain'].includes(c?.status))continue;
     const title=text(c.title,90),reason=text(c.reason,260);
     if(!title||!reason)continue;
     const refs=[];
     for(const ref of (Array.isArray(c.evidence)?c.evidence:[]).slice(0,4)){
       const block=item.source.find(b=>b.id===ref?.id);
       const quote=text(ref?.quote,160);
       if(!block||quote.length<6||quote.includes('[REDACTED]'))continue;
       const i=block.lines.findIndex(line=>line.includes(quote));
       if(i>=0)refs.push({id:block.id,file:block.file,line:block.start+i,quote});
     }
     // Even "missing" cannot be proven globally. Treat absence of a local path as
     // an open question. Explicit stub/placeholder evidence may support partial.
     let status=c.status;
     if(!refs.length||status==='missing')status='uncertain';
     findings.push({title,reason,status,evidence:refs});
   }
   const testEvidence=[];
   for(const t of (Array.isArray(r.tests)?r.tests:[]).slice(0,8)){
     const chunk=(item.testSource||[]).find(b=>b.file===t?.file);
     const quote=text(t?.quote,160),purpose=text(t?.purpose,180);
     if(!chunk||quote.length<6||!purpose||quote.includes('[REDACTED]'))continue;
     const i=chunk.lines.findIndex(l=>l.includes(quote));
     if(i>=0)testEvidence.push({file:chunk.file,line:i+1,quote,purpose});
   }
   if(findings.length||testEvidence.length)result.set(item.module,{reviewed:[...reviewed],checks:findings,testEvidence,summary:text(r.summary,220),limitations:text(r.limitations,220)});
 }
 return result;
}

// Bound the global synthesis prompt and distribute the available context across files.
export function semanticDigest(facts,limit=150000){
 const byFile=new Map();
 for(const f of facts){
   if(!byFile.has(f.file))byFile.set(f.file,[]);
   byFile.get(f.file).push(f);
 }
 const queues=[...byFile.values()];
 const summary=[];
 let size=0;
 for(let round=0;queues.some(q=>q.length>round);round++){
   for(const q of queues){
     const f=q[round];
     if(!f)continue;
     const obj={id:f.id,file:f.file,name:f.name,purpose:f.purpose.slice(0,120),actor:f.actor,trigger:f.trigger,input:f.input,output:f.output,state:f.state,rule:f.rule,error:f.error,technical:f.technical};
     const length=JSON.stringify(obj).length+1;
     if(length+size>limit)continue;
     summary.push(obj);size+=length;
   }
 }
 return summary;
}
