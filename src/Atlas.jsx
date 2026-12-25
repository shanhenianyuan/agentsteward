import React,{useEffect,useState,useMemo} from 'react';
import {ReactFlow,Controls,Handle,Position,MarkerType,BaseEdge} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import ELK from 'elkjs/lib/elk-api.js';
import workerUrl from 'elkjs/lib/elk-worker.min.js?url';
import {overview} from './facts.js';

function Card({data}){
 const {members,files,title,scope}=data;
 const failed=members.reduce((n,g)=>n+g.fail,0);
 return <div className="factcard">
 <Handle type="target" position={Position.Left}/>
 <small>{scope?'功能模块':members.length+' 项功能'}　·　{files.size} 文件</small>
 <b>{title}</b>
 <p>{scope?members[0].desc:members.map(g=>g.name).join(' / ')}</p>
 <span>{failed?failed+' 个失败用例':scope?members[0].evidence:members.filter(g=>g.tests).length+' 项有登记用例'}　↘</span>
 <Handle type="source" position={Position.Right}/>
 </div>
}
function Wire({data,markerEnd,style}){
 const s=data.section;
 if(!s)return null;
 return <BaseEdge markerEnd={markerEnd} style={style} path={'M'+[s.startPoint,...s.bendPoints||[],s.endPoint].map(p=>p.x+' '+p.y).join(' L')}/>;
}
const nodeTypes={fact:Card},edgeTypes={wire:Wire};
export default function Atlas({groups,scope,pick,inspect}){
 const model=useMemo(()=>overview(groups,scope),[groups,scope]);
 const [page,setPage]=useState(0),[layout,set]=useState(null),[focus,highlight]=useState('');
 const [filter,search]=useState('');
 const matches=model.nodes.filter(n=>[n.title,...n.members.map(g=>g.name)].some(t=>t.toLowerCase().includes(filter.toLowerCase())));
 useEffect(()=>{
   const elk=new ELK({workerUrl});
   let live=true;
   set(null);
   const batch=matches.slice(page*12,page*12+12);
   const ids=new Map(batch.map((n,i)=>[n.key,'n'+i]));
   const pairs=model.pairs.filter(e=>ids.has(e.a)&&ids.has(e.b));
   const edges=pairs.map((e,i)=>({id:'e'+i,sources:[ids.get(e.a)],targets:[ids.get(e.b)]}));
   const children=batch.map(n=>({id:ids.get(n.key),width:262,height:156}));
   elk.layout({id:'root',children,edges,layoutOptions:{'elk.algorithm':'layered','elk.direction':'RIGHT','elk.edgeRouting':'ORTHOGONAL','elk.spacing.nodeNode':'36','elk.layered.spacing.nodeNodeBetweenLayers':'78'}}).then(r=>{
     if(!live)return;
     set({nodes:r.children.map(({id,x,y})=>({id,type:'fact',position:{x,y},data:{...batch[Number(id.slice(1))],scope}})),
      edges:(r.edges||[]).map(e=>({id:e.id,source:e.sources[0],target:e.targets[0],type:'wire',markerEnd:{type:MarkerType.ArrowClosed,color:'#56e5d6'},data:{section:e.sections?.[0],pair:pairs[Number(e.id.slice(1))]}}))});
   }).catch(()=>{if(live)set({error:true})});
   return ()=>{live=false;elk.terminateWorker()};
 },[model,page,filter]);
 return <div className="factstage">
 <div className="factbar"><b>{scope||'系统架构'}</b>　{model.nodes.length} 个节点 · 使用方 → 提供方 · 点击连线核对证据
 <input placeholder="定位模块" value={filter} onChange={e=>{search(e.target.value);setPage(0)}}/>
 {matches.length>12&&<><button disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>仅页内关系 {page+1}/{Math.ceil(matches.length/12)}<button disabled={(page+1)*12>=matches.length} onClick={()=>setPage(page+1)}>下一页</button></>}</div>
 {!matches.length?'暂无匹配节点':!layout?'正在布局…':layout.error?'布局加载失败，请切换流程视图':<ReactFlow fitView fitViewOptions={{padding:.12,maxZoom:1.25}} minZoom={.1} nodes={layout.nodes} edges={layout.edges.map(e=>({...e,style:{stroke:'#56e5d6',strokeWidth:2,opacity:!focus||[e.source,e.target].includes(focus)?1:.1}}))} nodeTypes={nodeTypes} edgeTypes={edgeTypes} nodesDraggable={false} nodesConnectable={false} onNodeClick={(_,n)=>pick(n.data)} onNodeMouseEnter={(_,n)=>highlight(n.id)} onNodeMouseLeave={()=>highlight('')} onEdgeClick={(_,e)=>inspect(e.data.pair.edges)}><Controls showInteractive={false}/></ReactFlow>}
 </div>
}
