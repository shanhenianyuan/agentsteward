export function statusOf(members){
 const sum=fn=>members.reduce((n,g)=>n+(fn(g)||0),0);
 const fail=sum(g=>g.fail),partial=sum(g=>g.reviewStats?.partial),seen=sum(g=>g.reviewStats?.implemented);
 if(fail)return ['bad',fail+' 项历史测试失败'];
 if(partial)return ['warn',partial+' 项实现缺口 · 已见 '+seen+' 条路径'];
 const unknown=sum(g=>g.reviewStats?.uncertain);
 if(unknown)return ['warn','待核验 '+unknown+' 项 · 已见 '+seen+' 条路径'];
 if(members.every(g=>g.tests&&g.pass===g.tests))return ['ok','登记测试历史通过'];
 if(seen)return ['info','已见 '+seen+' 条实现路径 · 待验收'];
 if(members.every(g=>g.source==='ui')){
  const warnings=sum(g=>g.endpoints.filter(e=>e.cautions?.length).length);
  if(warnings)return ['warn',warnings+' 条路径含空函数或仅抛错'];
  const count=sum(g=>g.endpoints.length);
  const traced=sum(g=>g.endpoints.filter(e=>e.trace?.length).length);
  const reviewed=sum(g=>g.endpoints.filter(e=>e.reading).length);
  const pending=sum(g=>g.endpoints.filter(e=>e.reading&&(!e.reading.linked||e.reading.issues.length||e.reading.limited)).length);
  if(reviewed)return [pending?'warn':'info',traced+' 条追踪 · '+reviewed+'/'+count+' 解读 · 待验收'];
  if(traced)return ['info',traced+'/'+count+' 请求已追踪 · 待验收'];
  return count?['info','已定位 '+count+' 处接口实现 · 未验收']:['warn','仅见界面 · 未匹配请求'];
 }
 if(members.every(g=>g.unclassified))return ['info','结构视图 · 业务未识别'];
 return ['info',sum(g=>g.symbols)?'已定位定义 · 待复核':'仅有文件映射'];
}
export function relation(edges){
 const kinds=[...new Set(edges.flatMap(e=>[...e.proof.keys()]))];
 const shared=kinds.every(k=>['共用接口','共享输入','共用实现','同值线索'].includes(k));
 return {shared,label:kinds[0]+(kinds.length>1?' +'+(kinds.length-1):'')};
}

export function entryGraph(g){
 const nodes=[],pairs=[];
 function add(title,desc,kind,location){
  const key=String(nodes.length);
  nodes.push({key,title,members:[g],files:new Set(g.files.keys()),detail:{desc,kind,location}});
  return key;
 }
 const file=g.blocks[0].file;
 function link(a,b,kind,source,line,target,handlerLine){
  const text=nodes[b].title+' · '+source+' L'+line+' → '+target+' L'+handlerLine;
  pairs.push({a,b,edges:[{a:{name:nodes[a].title},b:{name:nodes[b].title},proof:new Map([[kind,new Set([text])]]),locations:new Map([[text,{source,target,line,handlerLine}]])}]});
 }
 const root=add(g.name,g.desc,'界面入口 · L'+g.entry);
 const actions=new Map(),ids=[];
 function action(e){
  const label=e?.action?.text||'组件内请求',line=e?.action?.line||g.blocks[0].line;
  const id=label+'@'+line;
  if(!actions.has(id)){
   const k=add(g.endpoints.length?label:'界面操作',g.endpoints.length?file+' · L'+line:g.desc,e?.action?'用户操作':g.endpoints.length?'未绑定具体按钮':'未匹配请求');
   if(e?.action)nodes[k].detail.anchor={file,line};
   actions.set(id,k);
   link(root,k,'渲染',file,g.entry,file,line);
  }
  return actions.get(id);
 }
 if(!g.endpoints.length)action();
 const uses=new Map();
 for(const e of g.endpoints)for(const step of e.trace||[]){
  if(step.depth===1)uses.set(step.target.id,(uses.get(step.target.id)||0)+1);
 }
 for(const e of g.endpoints){
  const parent=action(e);
  const direct=(e.trace||[]).filter(s=>s.depth===1);
  const first=direct.sort((a,b)=>uses.get(a.target.id)-uses.get(b.target.id))[0]?.target;
  const id=add(e.key,e.reading?.purpose||first?.name||e.handler.file+' · L'+e.handler.line,e.reading?'服务端处理 · Agent 推断':'服务端处理',e);
  if(e.cautions?.length){
   nodes[id].detail.kind='需核查 · '+e.cautions[0].kind;
   nodes[id].detail.desc=e.cautions[0].name+' L'+e.cautions[0].line;
  }
  ids.push(id);
  link(parent,id,'接口匹配',e.requestFile||file,e.line,e.handler.file,e.handler.line);
 }
 for(const t of g.transitions||[]){
  if(!ids[t.from]||!ids[t.to])continue;
  if(!g.endpoints[t.from].cautions?.length)nodes[ids[t.from]].detail.kind='服务端处理 · 写入 '+t.value;
  if(!g.endpoints[t.to].cautions?.length)nodes[ids[t.to]].detail.kind='服务端处理 · 判断 '+t.value;
  const text=t.field+' = '+t.value+' · '+t.file+' L'+t.write+' 初始化 / L'+t.read+' 判断 · 同值线索，需核对对象与执行顺序';
  pairs.push({a:ids[t.from],b:ids[t.to],edges:[{a:{name:g.endpoints[t.from].key},b:{name:g.endpoints[t.to].key},proof:new Map([['同值线索',new Set([text])]]),locations:new Map([[text,{source:t.file,line:t.write,target:t.file,handlerLine:t.read}]])}]});
 }
 return {nodes,pairs};
}

// One call neighborhood per view keeps labels readable and retains exact source anchors.
export function callView(g,e,index=-1){
 const nodes=[],pairs=[];
 const root=index<0?e.handler:e.trace[index].target;
 const name=index<0?e.key:root.name;
 function card(t,title,key,next){
  const marks=e.trace[next??index]?.signals||[];
  const child=next!==undefined&&e.trace.some(s=>s.parent===next);
  nodes.push({key,title,members:[g],files:new Set([t.file]),detail:{
   location:{handler:t},kind:(key==='root'?'当前实现':'静态调用')+(marks.length?' · '+marks[0].kind+' L'+marks[0].line:''),desc:t.file+' · L'+t.line,
   next:child?next:undefined
  }});
 }
 card(root,name,'root');
 if(index<0&&e.reading){
  nodes[0].detail.kind='Agent 解读 · 待核验';
  nodes[0].detail.desc=e.reading.purpose;
 }
 e.trace.forEach((s,i)=>{
  if(s.parent!==index)return;
  const t=s.target,key=String(i);
  card(t,t.name,key,i);
  const text=s.source+' L'+s.line+' → '+t.file+' L'+t.line;
  pairs.push({a:'root',b:key,edges:[{a:{name},b:{name:t.name},proof:new Map([['静态调用',new Set([text])]]),
    locations:new Map([[text,{source:s.source,target:t.file,line:s.line,handlerLine:t.line}]])}]});
 });
 return {nodes,pairs};
}
