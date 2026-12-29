import {capacity,fan} from './callLayout.js';
import {statusOf,relation,entryGraph,callView} from './businessStatus.js';
import {IconTool,CanvasPopover} from './CanvasControls.jsx';
import {GitFork,Search,Info,ChevronLeft,ChevronRight} from 'lucide-react';
import React,{useEffect,useState,useMemo} from 'react';
import {ReactFlow,Controls,Handle,Position,MarkerType,BaseEdge} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import ELK from 'elkjs/lib/elk-api.js';
import workerUrl from 'elkjs/lib/elk-worker.min.js?url';
import {overview} from './facts.js';

function Card({data}){
 const {members,files,title,scope,technical}=data;
 const [tone,status]=technical?['info',scope?members[0].evidence:'文件依赖']:statusOf(members);
 const ui=members.every(g=>g.source==='ui');
 const summary=scope||members.length===1?members[0].desc:members.map(g=>g.name).join(' / ');
 return <div className="factcard" data-tone={tone}>
 <Handle type="target" position={data.left?Position.Right:Position.Left}/>
 <small>{data.detail?data.detail.kind:technical?(scope?'源码文件 · '+members[0].symbols+' 符号':files.size+' 个文件'):ui?(members.some(g=>g.endpoints.some(e=>e.reading))?'界面入口 · 协同解读':'界面入口 · 静态识别'):members.every(g=>g.unclassified)?'未归类源码':scope?'功能模块':members.length+' 个功能'}{data.detail?'':(' · '+members.reduce((n,g)=>n+g.outgoing.length+g.incoming.length,0)+' 项关联')}</small>
 <b className={data.detail?.location?'endpoint-title':data.detail?.anchor?'action-title':undefined} title={title}>{title}</b>
 <p title={data.detail?.desc||summary}>{data.detail?.desc||summary}</p>
 <span>{data.detail?(data.detail.next!==undefined||data.detail.location?.trace?.length?'展开调用链':data.detail.location||data.detail.anchor?'定位源码':'查看业务与实现'):status}　↘</span>
 <Handle type="source" position={data.left?Position.Left:Position.Right}/>
 </div>
}
function Wire({data,markerEnd,style}){
 const s=data.section;
 if(!s)return null;
 const {shared,label}=relation(data.pair.edges);
 const pts=[s.startPoint,...s.bendPoints||[],s.endPoint];
 const [a,b]=pts.slice(1).map((p,i)=>[pts[i],p]).sort(([a,b],[c,d])=>Math.abs(d.x-c.x)-Math.abs(b.x-a.x))[0];
 return <BaseEdge label={!data.fan&&Math.abs(a.x-b.x)>82?label:null} labelX={(a.x+b.x)/2} labelY={(a.y+b.y)/2} labelStyle={{fill:'#dcefff',fontSize:12}} labelBgStyle={{fill:'#102d42'}} labelBgPadding={[5,4]} markerEnd={shared?undefined:markerEnd} style={{...style,...(shared?{stroke:'#a9afff',strokeDasharray:'5 4'}:{})}} path={'M'+[s.startPoint,...s.bendPoints||[],s.endPoint].map(p=>p.x+' '+p.y).join(' L')}/>;
}
const nodeTypes={fact:Card},edgeTypes={wire:Wire};
export default function Atlas({groups,scope,pick,inspect,technical=false,title="系统架构"}){
 const [shared,showShared]=useState(false);
 const [trail,move]=useState([]);
 const model=useMemo(()=>{const local=scope&&groups.find(g=>g.source==='ui'&&g.area===scope&&groups.filter(x=>x.area===scope).length===1);const last=trail.at(-1);
  if(local&&last&&local.endpoints.includes(last.e))return callView(local,last.e,last.index);
  return local?entryGraph(local):overview(groups,scope)},[groups,scope,trail]);
 const [page,setPage]=useState(0),[layout,set]=useState(null),[focus,highlight]=useState('');
 const [filter,search]=useState('');
 const [viewport,resize]=useState([innerWidth,innerHeight]);
 useEffect(()=>{const update=()=>{resize([innerWidth,innerHeight]);setPage(0)};window.addEventListener('resize',update);return()=>window.removeEventListener('resize',update)},[]);
 const size=trail.length?capacity(...viewport):!technical&&!scope&&groups.every(g=>g.source==='ui')?16:12;
 function navigate(next){setPage(0);search('');highlight('');move(next)}
 function choose(data){
  const d=data.detail;
  if(d?.location?.trace?.length)return navigate([{e:d.location,index:-1}]);
  if(d?.next!==undefined)return navigate([...trail,{e:trail.at(-1).e,index:d.next}]);
  pick(data);
 }
 const filtered=model.nodes.filter(n=>[n.title,n.detail?.desc||"",...(n.detail?[]:n.members.flatMap(g=>[g.name,g.desc||"",...(g.endpoints||[]).map(e=>e.key)]))].some(t=>t.toLowerCase().includes(filter.toLowerCase())));
 const matches=trail.length&&filtered.length?[model.nodes[0],...filtered.filter(n=>n!==model.nodes[0])]:filtered;
 const pages=Math.ceil(trail.length?(matches.length-1)/(size-1):matches.length/size);
 useEffect(()=>{
   const elk=trail.length?null:new ELK({workerUrl});
   let live=true;
   set(null);
   const batch=trail.length?[matches[0],...matches.slice(1+page*(size-1),1+(page+1)*(size-1))].filter(Boolean):matches.slice(page*size,page*size+size);
   const ids=new Map(batch.map((n,i)=>[n.key,'n'+i]));
   const pairs=model.pairs.filter(e=>ids.has(e.a)&&ids.has(e.b)&&(shared||technical||scope||e.edges.some(edge=>[...edge.proof.keys()].some(k=>k!=='共用实现'))));
   const edges=pairs.map((e,i)=>({id:'e'+i,sources:[ids.get(e.a)],targets:[ids.get(e.b)]}));
   const children=batch.map(n=>({id:ids.get(n.key),width:262,height:156}));
   const result=elk?elk.layout({id:'root',children,edges,layoutOptions:{'elk.algorithm':'layered','elk.direction':'RIGHT','elk.edgeRouting':'ORTHOGONAL','elk.spacing.nodeNode':'36','elk.layered.spacing.nodeNodeBetweenLayers':'128'}}):Promise.resolve(fan(children,edges,viewport[0]>=940));
   result.then(r=>{
     if(!live)return;
     set({nodes:r.children.map(({id,x,y})=>({id,type:'fact',position:{x,y},data:{...batch[Number(id.slice(1))],scope,technical,left:x<0,fan:!!trail.length}})),
      edges:(r.edges||[]).map(e=>({id:e.id,source:e.sources[0],target:e.targets[0],type:'wire',markerEnd:{type:MarkerType.ArrowClosed,color:'#56e5d6'},data:{fan:!!trail.length,section:e.sections?.[0],pair:pairs[Number(e.id.slice(1))]}}))});
   }).catch(()=>{if(live)set({error:true})});
   return ()=>{live=false;elk?.terminateWorker()};
 },[model,page,filter,viewport,shared]);
 return <div className="factstage">
 <div className="factbar">{!scope&&!technical&&<IconTool icon={GitFork} label={shared?'收起共用实现':'显示共用实现'} onClick={()=>showShared(!shared)}/>}{trail.length>0&&<IconTool icon={ChevronLeft} label="返回上层实现" onClick={()=>navigate(trail.slice(0,-1))}/>}<CanvasPopover icon={Info} label="图谱范围与关系说明"><b>{scope||title}</b><p>{model.nodes.length} 个节点 · 箭头表示有向关联，紫色虚线表示共享或同值线索。默认隐藏仅共用实现的连线。静态调用不代表已执行 · 点击连线核对证据</p></CanvasPopover>
 <CanvasPopover icon={Search} label="定位模块" active={!!filter}><input placeholder="定位模块" value={filter} onChange={e=>{search(e.target.value);setPage(0)}}/></CanvasPopover>
 {matches.length>size&&<><IconTool icon={ChevronLeft} label="上一页" disabled={!page} onClick={()=>setPage(page-1)}/><span className="page-count" title="仅展示页内关系">{page+1}/{pages}</span><IconTool icon={ChevronRight} label="下一页" disabled={page+1>=pages} onClick={()=>setPage(page+1)}/></>}</div>
 {!matches.length?'暂无匹配节点':!layout?'正在布局…':layout.error?'布局加载失败，请切换流程视图':<ReactFlow key={JSON.stringify([page,filter,trail.map(t=>t.index),viewport])} fitView fitViewOptions={{padding:{top:"76px",right:"70px",bottom:"66px",left:"70px"},maxZoom:1.45}} minZoom={.1} nodes={layout.nodes} edges={layout.edges.map(e=>({...e,style:{stroke:'#56e5d6',strokeWidth:2,opacity:!focus||[e.source,e.target].includes(focus)?1:.1}}))} nodeTypes={nodeTypes} edgeTypes={edgeTypes} nodesDraggable={false} nodesConnectable={false} onNodeClick={(_,n)=>choose(n.data)} onNodeMouseEnter={(_,n)=>highlight(n.id)} onNodeMouseLeave={()=>highlight('')} onEdgeClick={(_,e)=>inspect(e.data.pair.edges)}><Controls showInteractive={false} fitViewOptions={{padding:{top:"76px",right:"70px",bottom:"66px",left:"70px"},maxZoom:1.45}}/></ReactFlow>}
 </div>
}
