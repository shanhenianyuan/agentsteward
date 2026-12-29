export function journeys(groups,scenarios=[]){
 const lookup=new Map(groups.map(g=>[g.id,g]));
 const validated=scenarios.map(j=>({...j,steps:j.steps.filter(s=>lookup.has(s.id))})).filter(j=>j.steps.length>1);
 if(validated.length)return validated;
 const steps=groups.filter(g=>['steward','dsh'].includes(g.source)&&Number.isInteger(g.order)&&g.action).sort((a,b)=>a.order-b.order).map(({id,action})=>({id,action}));
 return steps.length?[{title:'智能体推断',steps}]:[];
}
export function operations(group,chains){
 const byEntry=new Map();
 for(const path of chains){
   const start=path[0];
   const key=JSON.stringify([start.file,start.name]);
   if(!byEntry.has(key))byEntry.set(key,{key,...start,paths:[]});
   byEntry.get(key).paths.push(path);
 }
 for(const file of group.files.values())for(const symbol of file.symbols||[]){
   const name=symbol.qualifiedName||symbol.name;
   const key=JSON.stringify([file.path,name]);
   if(!byEntry.has(key))byEntry.set(key,{key,file:file.path,name,paths:[[{file:file.path,name,definition:symbol.line}]]});
 }
 return [...byEntry.values()].sort((a,b)=>b.paths.length-a.paths.length);
}
