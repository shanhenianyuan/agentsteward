// Model-independent, bounded static traces. Preserve call sites, not only caller/callee pairs.
export function synthesize(features,sites,signals=new Map()){
 const files=new Map(),byCaller=new Map(),owners=new Map();
 function push(map,key,item){if(!map.has(key))map.set(key,[]);map.get(key).push(item)}
 for(const s of sites){
  push(files,s.source,s);
  if(s.caller)push(byCaller,s.caller,s);
 }
 for(const f of features){
  const blocks=new Set(),owned=new Set();
  for(const e of f.endpoints){
   const h=e.handler,seen=new Set();
   const queue=(files.get(h.file)||[]).filter(s=>(h.begin!=null&&s.offset!=null?s.offset>=h.begin&&s.offset<h.finish:s.line>=h.start&&s.line<=h.end)).map(s=>({s,depth:1,parent:-1}));
   e.trace=[];
   for(let i=0;i<queue.length&&e.trace.length<64;i++){
    const {s,depth,parent}=queue[i],t=s.target;
    if(seen.has(t.id))continue;
    seen.add(t.id);
    const index=e.trace.push({...s,depth,parent,signals:signals.get(t.id)||[]})-1;
    if(!blocks.has(t.id)){
     blocks.add(t.id);f.blocks.push(t);
     if(!f.files.includes(t.file))f.files.push(t.file);
    }
    if(depth<=2&&!owned.has(t.id)){
     owned.add(t.id);push(owners,t.id,{f,t,s});
    }
    if(depth<3)for(const next of byCaller.get(t.id)||[]){
     if(queue.length>=256)break;
     queue.push({s:next,depth:depth+1,parent:index});
    }
   }
   e.cautions=e.trace.filter(s=>s.depth===1).flatMap(s=>s.signals
    .filter(m=>['空函数体','仅抛出异常'].includes(m.kind))
    .map(m=>({...m,file:s.target.file,name:s.target.name})));
   e.limited=e.trace.length===64||queue.length>=256;
  }
  f.implementationCount=blocks.size;
  f.transitions=[];
  const writes=new Map(),checks=[];
  f.endpoints.forEach((e,i)=>{
   for(const s of e.trace)if(s.depth===1)for(const m of s.signals){
    if(!m.field)continue;
    const key=JSON.stringify([s.target.file,m.field,m.value]);
    const item={i,file:s.target.file,line:m.line,field:m.field,value:m.value,key};
    if(m.kind==='字段初始化')push(writes,key,item);
    else checks.push(item);
   }
  });
  for(const c of checks){
   const found=writes.get(c.key);
   if(found?.length!==1||found[0].i===c.i||f.transitions.length>=16)continue;
   const w=found[0];
   f.transitions.push({from:w.i,to:c.i,file:c.file,write:w.line,read:c.line,field:c.field,value:c.value});
  }
 }
 // Shared concrete methods are collaboration clues, never execution order.
 for(const entries of owners.values()){
  if(entries.length!==2)continue;
  const [a,b]=entries;
  if(a.f.relations.some(r=>r.target===b.f.id)||b.f.relations.some(r=>r.target===a.f.id))continue;
  a.f.relations.push({target:b.f.id,source:a.s.source,dest:b.s.source,line:a.s.line,handlerLine:b.s.line,kind:'共用实现',why:a.t.name+' · '+a.t.file+' L'+a.t.line});
 }
 return features;
}
