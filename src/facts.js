import {domain} from './functions.js';

export function external(data,arch){
 const paths=new Set(arch.files.map(f=>f.path)),features=[],edges=[],links=[];
 const clean=p=>typeof p==='string'?p.replaceAll('\\','/').replace(/^\.\//,''):'';
 const owned=new Set(),ids=new Map();
 function add(key,name,area,desc,list){
   const files=[...new Set(list.map(clean))].filter(p=>paths.has(p)&&!owned.has(p));
   if(!files.length||typeof name!=='string'||typeof area!=='string'||!area.trim())return;
   const id='ext:'+features.length;
   if(key!=null)ids.set(key,id);
   files.forEach(p=>owned.add(p));
   features.push({name,id,area,source:'external',description:typeof desc==='string'?desc:'',files,dependencies:[]});
 }
 if(Array.isArray(data.components)){
   function walk(n,area,depth){
     if(depth>12)throw Error('层级过深');
     for(const child of n.components||[])walk(child,area||child.name,depth+1);
     if(n.name)add(n.component_id,n.name,area,n.description,(n.key_entities||[]).map(e=>e.reference_file));
     for(const e of n.components_relations||[])links.push(e);
   }
   walk(data,null,0);
   for(const e of links){
     const a=features.find(f=>f.id===ids.get(e.src_id)),b=ids.get(e.dst_id);
     if(a&&b&&a.id!==b)a.dependencies.push(b);
   }
 }else if(Array.isArray(data.layers)){
   const nodes=new Map(data.nodes.map(n=>[n.id,n.filePath]));
   for(const l of data.layers)add(l.id,l.name,'业务能力',l.description,l.nodeIds.map(i=>nodes.get(i)));
 }else{
   for(const e of Array.isArray(data)?data:data.rows||[]){
     const source=clean(e.source),target=clean(e.target);
     if(paths.has(source)&&paths.has(target)&&source!==target)edges.push({source,target});
   }
 }
 if(!features.length&&!edges.length)throw Error('没有匹配当前项目的相对路径');
 return {features,edges};
}
export function area(g){
 if(g.area)return g.area;
 if(g.unclassified)return '待确认职责';
 if(/交互|上传|文件传输|接口与调度/.test(g.name))return '接入与交互';
 if(/可视化|解析|智能架构/.test(g.name))return '架构理解';
 if(/任务|编排|智能体/.test(g.name))return '任务与执行';
 if(/观测|回归|质量|治理/.test(g.name))return '观测与保障';
 return domain(g);
}
export function overview(groups,scope){
 const nodes=new Map(),pairs=new Map();
 const key=g=>scope?g.id:area(g);
 for(const g of groups){
   if(scope&&area(g)!==scope)continue;
   const k=key(g);
   if(!nodes.has(k))nodes.set(k,{key:k,title:scope?g.name:k,members:[],files:new Set()});
   const n=nodes.get(k);n.members.push(g);
   for(const p of g.files.keys())n.files.add(p);
 }
 for(const g of groups)for(const edge of g.outgoing){
   const a=key(g),b=key(edge.b);
   if(a===b||!nodes.has(a)||!nodes.has(b))continue;
   const id=JSON.stringify([a,b]);
   if(!pairs.has(id))pairs.set(id,{a,b,edges:[]});
   pairs.get(id).edges.push(edge);
 }
 return {nodes:[...nodes.values()],pairs:[...pairs.values()]};
}
export function impact(g,events){
 const changed=events.filter(e=>g.files.has(e.filePath));
 const seen=new Set([g.id]),affected=[],queue=[g];
 for(const node of queue)for(const {a} of node.incoming){
   if(seen.has(a.id))continue;
   seen.add(a.id);queue.push(a);affected.push(a);
 }
 return {changed,affected};
}
