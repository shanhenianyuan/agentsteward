// Keep the native graph intact even when semantic coverage is partial.
export function enrich(entries,paths){
 const index=new Map((paths||[]).map(p=>[JSON.stringify([p.entry,p.index,p.request]),p]));
 return entries.map(f=>{
  const endpoints=f.endpoints.map((e,i)=>({...e,reading:index.get(JSON.stringify([f.id,i,e.key]))}));
  const readings=endpoints.map(e=>e.reading).filter(Boolean);
  const relations=[...(f.relations||[])];
  for(const e of endpoints){
   const mapping=e.reading?.mapping;
   if(!mapping||!e.handler)continue;
   relations.push({target:mapping.target,source:e.handler.file,line:e.handler.line,
    dest:mapping.ref.file,handlerLine:mapping.ref.line,kind:'实现映射',why:e.key+' · '+mapping.ref.quote});
  }
  return {...f,relations,endpoints,description:readings.filter(r=>r.linked).map(r=>r.purpose).join(' · ')||f.description};
 });
}
