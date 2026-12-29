const testFile=p=>/(^|\/)(__tests__|tests?|specs?)\/|\.(test|spec)\.|(^|\/)test_[^/]+\.py$|_test\.(go|py)$|Test\.java$/i.test(p);
export function functionalMap(arch,registry){
 const files=new Map(arch.files.map(f=>[f.path,f])), groups=[], owners=new Map();
 function attach(g,path){
   if(!files.has(path)||g.files.has(path))return;
   const file=files.get(path);
   g.files.set(path,g.blocks?{...file,symbols:(file.symbols||[]).filter(s=>g.blocks.some(b=>b.file===path&&s.line>=b.start&&s.line<=b.end))}:file);
   if(!owners.has(path))owners.set(path,[]);
   owners.get(path).push(g);
 }
 for(const f of registry?.features||[]){
   if(f.source==='architecture-discovery'||f.status==='deprecated')continue;
   const g={...f,files:new Map(),desc:f.description,managed:f.source==='managed'};
   groups.push(g);
   for(const path of [...(f.files||[]),...(f.symbols||[]).map(s=>s.filePath)])attach(g,path);
 }
 for(const f of files.values()){
   if(testFile(f.path)||/(^|\/)(__tests__|tests?|examples?|docs)(\/|$)|\.(test|spec)\.|\.(md|json|css|ya?ml|toml|txt)$/i.test(f.path))continue;
   const assigned=owners.get(f.path)||[];
   if(assigned.some(g=>!g.blocks))continue;
   const missing=(f.symbols||[]).filter(s=>!assigned.some(g=>g.blocks.some(b=>b.file===f.path&&s.line>=b.start&&s.line<=b.end)));
   if(assigned.length&&!missing.length)continue;
   const folder=f.path.split('/').slice(0,-1).join('/')||'根目录';
   const name=f.path;
   const g={id:'file:'+name,name:assigned.length?name+' · 未归类符号':name,area:folder,unclassified:true,desc:'源码结构 · 业务职责待确认',files:new Map()};
   if(assigned.length)g.blocks=missing.map(s=>({file:f.path,start:s.line,end:s.endLine||s.line}));
   groups.push(g);
   attach(g,f.path);
 }
 const relations=new Map();
 function link(a,b,kind,proof,location){
   if(!a||!b||a===b)return;
   const key=JSON.stringify([a.id,b.id]);
   if(!relations.has(key))relations.set(key,{a,b,proof:new Map(),locations:new Map()});
   const evidence=relations.get(key).proof;
   if(!evidence.has(kind))evidence.set(kind,new Set());
   evidence.get(kind).add(proof);
   if(location)relations.get(key).locations.set(proof,location);
 }
 const latest=new Map();
 for(const run of registry?.testRuns||[])for(const t of run.testResults||[])if(!latest.has(t.testCaseId))latest.set(t.testCaseId,t.status);
 for(const g of groups){
   for(const d of g.dependencies||[]){
     const target=groups.filter(h=>(h.managed||h.source==='external')&&[h.id,h.key,h.name,h.modulePath].includes(d));
     if(target.length===1)link(g,target[0],g.source==='external'?'外部架构':'登记依赖',d);
   }
   const tests=(registry?.testCases||[]).filter(t=>t.enabled!==false&&t.featureIds?.includes(g.id));
   g.tests=tests.length;
   g.testFiles=new Set();
   g.criteria=(g.acceptanceCriteria||[]).length;
   g.reviewStats={implemented:0,partial:0,uncertain:0};
   for(const c of g.review?.checks||[])g.reviewStats[c.status]=(g.reviewStats[c.status]||0)+1;
   g.reviewCount=g.review?.reviewed?.length||0;
   g.executed=tests.filter(t=>['passed','failed','error'].includes(latest.get(t.id))).length;
   g.pass=tests.filter(t=>latest.get(t.id)==='passed').length;
   g.fail=tests.filter(t=>['failed','error'].includes(latest.get(t.id))).length;
   g.symbols=[...g.files.values()].reduce((v,f)=>v+(f.symbols?.length||0),0);
   g.state=!g.files.size?'未关联代码':g.fail?'存在失败用例':!tests.length?'缺少登记用例':g.pass===tests.length?'历史用例通过':'验证不完整';
 }
 function connect(source,target,kind,proof,line,handlerLine){
   const at=(path,n)=>owners.get(path)?.filter(g=>!n||!g.blocks||g.blocks.some(b=>b.file===path&&n>=b.start&&n<=b.end));
   const from=at(source,line),to=at(target,handlerLine);
   if(from?.length===1&&to?.length===1)link(from[0],to[0],kind,proof,{source,target,line,handlerLine});
 }
 function register(source,target,kind,label,line,handlerLine){
   if(testFile(source)){
     for(const g of owners.get(target)||[])g.testFiles.add(source);
     return;
   }
   connect(source,target,kind,label,line,handlerLine);
 }
 const byId=new Map(groups.map(g=>[g.id,g]));
 for(const g of groups)if(['steward','dsh'].includes(g.source)||g.source==='ui')for(const r of g.relations||[]){
   const target=byId.get(r.target);
   if(g.files.has(r.source)&&target?.files.has(r.dest))link(g,target,g.source==='ui'?r.kind:'智能体解释',r.why+' · '+r.source+' L'+r.line+' → '+r.dest+' L'+r.handlerLine,{...r,target:r.dest});
 }
 for(const [a,b,x,y,line,targetLine] of arch.logicEdges||arch.callEvidence||[])register(a,b,'静态调用',a+(line?' L'+line:'')+' · '+x+' → '+b+' · '+y,line,targetLine);
 for(const e of arch.fileEdges||[])register(e.source,e.target,'导入依赖',e.source+' → '+e.target);
 for(const e of arch.externalEdges||[])register(e.source,e.target,'外部依赖',e.source+' → '+e.target);
 for(const e of arch.httpEdges||[])register(e.source,e.target,'HTTP 匹配',e.request+' · '+e.source+' L'+e.line+' → '+e.target+' L'+e.handlerLine,e.line,e.handlerLine);
 for(const g of groups){g.incoming=[];g.outgoing=[];}
 for(const edge of relations.values()){edge.a.outgoing.push(edge);edge.b.incoming.push(edge);}
 for(const g of groups){
   g.evidence=!g.files.size?'未关联代码':g.fail?'用例失败':g.tests&&g.pass===g.tests?'历史用例通过':g.executed?'部分已测':g.tests?'待执行':g.testFiles.size?'有测试引用':g.symbols?'有代码定义':'仅关联文件';

 }
 const rank=g=>(g.unclassified?-100000:g.managed?100000:0)+10*(g.incoming.length+g.outgoing.length)+Math.min(9,g.files.size);
 return groups.sort((a,b)=>rank(b)-rank(a));
}

export function domain(g){return g.area||'已登记功能'}

// Follow matching qualified symbols only. Never join different functions by filename.
export function implementation(arch,group){
 const key=(file,name)=>JSON.stringify([file,name]);
 const links=arch.logicEdges||arch.callEvidence||[];
 const starts=new Map();
 const exits=new Map();
 for(const [a,b,x,y,line,targetLine] of links){
   if(!a||!b||!x||!y||(a===b&&x===y))continue;
   const id=key(a,x);
   if(!exits.has(id))exits.set(id,[]);
   exits.get(id).push({file:b,name:y,line,definition:targetLine});
   if(group.files.has(a)&&(!group.blocks||group.blocks.some(b=>b.file===a&&line>=b.start&&line<=b.end)))starts.set(id,{file:a,name:x});
 }
 const paths=[];
 for(const [id,first] of starts){
   for(const second of exits.get(id)){
     const last=exits.get(key(second.file,second.name))?.find(n=>key(n.file,n.name)!==id);
     paths.push(last?[first,second,last]:[first,second]);
   }
 }
 if(paths.length){
   const priority=p=>p.length*5+Number(p[0].file!==p[1].file)*2+Number(p[0].name.includes('.')===false);
   return paths.sort((a,b)=>priority(b)-priority(a));
 }
 for(const f of group.files.values()){
   for(const s of f.symbols||[])paths.push([{file:f.path,name:s.qualifiedName||s.name,definition:s.line}]);
 }
 return paths;
}
