import {IconTool,CanvasPopover} from './CanvasControls.jsx';
import {ArrowUpLeft,Code2,Search,Info,SlidersHorizontal,Minus,Plus,Maximize,ChevronLeft,ChevronRight} from 'lucide-react';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {drillModel,layoutDrill} from './drill.js';

const types={anchor:'当前',folder:'目录',file:'文件',peer:'文件',symbol:'符号',external:'跨文件'};
const symbolType = type => ({function:'函数',class:'类',method:'方法',interface:'接口',variable:'变量',type:'类型',constant:'常量'})[type] || type;
const colors={contains:'#648ba8',import:'#3de0df',call:'#ffc26e'};
const labels={contains:'包含',import:'依赖',call:'调用'};
function short(value,max=17){
 const chars=[...String(value)];
 const limit=/[^ -~]/.test(value)?max-6:max;
 return chars.length>limit?chars.slice(0,limit-5).join('')+'…'+chars.slice(-4).join(''):value;
}

export default function DrillGraph({architecture,projectId,scope,file,drill,open,back,source,highlight}) {
 const [calls,setCalls]=useState(null);
 const [retry,setRetry]=useState(0);
 const [symbol,setSymbol]=useState('');
 const [query,setQuery]=useState('');
 const [mode,setMode]=useState('all');
 const [page,setPage]=useState(0);
 const [width,setWidth]=useState(600);
 const [scale,setZoom]=useState(null);
 const [hover,setHover]=useState('');
 const box=useRef(null);
 const drag=useRef(null);
 useEffect(()=>{
   const observer=new ResizeObserver(([entry])=>setWidth(entry.contentRect.width));
   observer.observe(box.current);
   return ()=>observer.disconnect();
 },[]);
 useEffect(()=>{
   if(!file) return;
   const controller=new AbortController();
   setCalls(null);
   const params=new URLSearchParams({path:file, fingerprint:architecture.fingerprint||''});
   fetch('/api/projects/'+encodeURIComponent(projectId)+'/symbol-graph?'+params,{signal:controller.signal})
     .then(async r=>{if(!r.ok)throw Error('调用索引暂不可用');return r.json();})
     .then(data=>{if(!controller.signal.aborted)setCalls(data);})
     .catch(()=>{if(!controller.signal.aborted)setCalls({error:true});});
   return ()=>controller.abort();
 },[file,projectId,architecture.fingerprint,retry]);
 const model=useMemo(()=>drillModel(architecture,scope,file,calls,symbol,mode),[architecture,scope,file,calls,symbol,mode]);
 const graph=useMemo(()=>layoutDrill(model,query,page,width),[model,query,page,width]);
 const zoom=scale??Math.max(.84,Math.min(1.24,(width-80)/graph.width,((box.current?.clientHeight||800)-80)/graph.height));
 const central=model.anchor;
 const focused=central.kind!=='anchor';
 useEffect(()=>{
   const el=box.current;
   const mid=graph.nodes[0];
   el.scrollLeft=Math.max(0,mid.x*zoom-el.clientWidth/2);
   el.scrollTop=Math.max(0,mid.y*zoom-el.clientHeight/2);
   setHover('');
 },[graph,zoom]);
 function reset(){setQuery('');setPage(0);setZoom(null);}
 function activate(node){
   if(node.kind==='folder') return drill(node);
   if(node.kind==='peer'||node.kind==='file') return open(node.path);
   if(node.kind==='external') return open(node.path,node.line);
   if(node.kind==='symbol'&&node.id!==central.id){reset();setSymbol(node.id);return;}
   if(file) source(file,node.line);
   else back();
 }
 const peerCount=model.nodes.filter(n=>n.kind==='peer').length;
 const pointed=graph.nodes.find(n=>n.id===hover);
 return <div className="deep">
   <div className="deep-bar deep-primary">
     <IconTool icon={ArrowUpLeft} label="上一层" disabled={!file && scope===""} onClick={()=>{if(focused){reset();setSymbol('');}else back();}}/>
     <CanvasPopover icon={Info} label="当前图谱及关系说明"><strong>{focused?central.title+" · ":""}{focused?'函数调用图':file?'文件与符号图':'目录依赖图'}</strong><p>┄ 包含　<span style={{color:colors.import}}>→ 依赖</span>　<span style={{color:colors.call}}>→ 调用</span></p><p>{pointed ? [pointed.path,pointed.title,pointed.meta].filter(Boolean).join(' · '):'点目录或符号继续下钻，拖动空白处平移'}</p>{file&&(!calls||calls.error||!calls.available||calls.truncated)&&<p>{!calls?'正在读取调用索引…':calls.error?<button onClick={()=>setRetry(r=>r+1)}>调用索引读取失败，重试</button>:!calls.available?'当前文件无可用调用索引':'调用图已截断'}</p>}</CanvasPopover>
     {file && <IconTool icon={Code2} label="查看源码" onClick={()=>source(file,central.line)}/>}
     <CanvasPopover icon={Search} label="搜索本层节点" active={!!query}><input placeholder="搜索本层节点" aria-label="搜索本层节点" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/></CanvasPopover>
     {file && !focused && <CanvasPopover icon={SlidersHorizontal} label="关系筛选" active={mode!=='all'}>{Object.entries({all:'全部',files:'文件依赖',symbols:'符号与调用'}).map(([key,name])=><button key={key} aria-pressed={mode===key} onClick={()=>{reset();setMode(key)}}>{name}</button>)}<small>{peerCount} 个关联文件</small></CanvasPopover>}
   </div>
   <div className="deep-bar deep-zoom">
     <IconTool icon={Minus} label="缩小" onClick={()=>setZoom(Math.max(.35,zoom-.15))}/>
     <IconTool label="重置缩放" onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</IconTool>
     <IconTool icon={Plus} label="放大" onClick={()=>setZoom(Math.min(2,zoom+.15))}/>
     <IconTool icon={Maximize} label="全图" onClick={()=>setZoom(Math.min(1.35,width/graph.width,(box.current.clientHeight-8)/graph.height))}/>
   </div>
   <div className="deep-canvas" ref={box}
    onPointerDown={e=>{if(e.target.closest('[data-kind]')||e.pointerType==='touch')return;const el=e.currentTarget;drag.current=[e.clientX+el.scrollLeft,e.clientY+el.scrollTop];el.setPointerCapture(e.pointerId);}}
    onPointerMove={e=>{if(drag.current){e.currentTarget.scrollLeft=drag.current[0]-e.clientX;e.currentTarget.scrollTop=drag.current[1]-e.clientY;}}}
    onLostPointerCapture={()=>{drag.current=null}}>
    <svg width={graph.width*zoom} height={graph.height*zoom} viewBox={'0 0 '+graph.width+' '+graph.height} aria-label="分层代码图谱">
     <defs>{Object.entries(colors).map(([k,c])=><marker key={k} id={'deep-'+k} markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8Z" fill={c}/></marker>)}</defs>
     {graph.edges.map((e,i)=><polyline key={i} fill="none" stroke={colors[e.kind]} strokeWidth={hover&&[e.source,e.target].includes(hover)?3:1.7} opacity={!hover||[e.source,e.target].includes(hover)?1:.17} strokeDasharray={e.kind==='contains'?'5 5':undefined} points={e.points.map(p=>p.x+','+p.y).join(' ')} markerEnd={'url(#deep-'+e.kind+')'}><title>{labels[e.kind]}{e.line?' · L'+e.line:''}{e.count?' · '+e.count+' 条':''}</title></polyline>)}
     {graph.nodes.map(n=>{
       const hot=highlight.some(p=>n.folder?n.path===null?!p.includes('/'):p.startsWith(n.path):p===n.path);
       const tint=hot?'#ffba62':n.kind==='folder'?'#78adff':['symbol','external'].includes(n.kind)?'#cfacff':'#56d9de';
       return <g key={n.id} data-kind={n.kind} role="button" tabIndex={0} aria-label={types[n.kind]+' '+n.title} transform={'translate('+n.x+' '+n.y+')'}
         onMouseEnter={()=>setHover(n.id)} onMouseLeave={()=>setHover('')} onClick={()=>activate(n)}
         onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate(n)}}}>
         <title>{n.path} · {n.title} · {n.meta}</title>
         <rect x="-85" y="-33" width="170" height="66" rx="10" fill={n.id===central.id?'#18456a':'#10293c'} stroke={tint} strokeWidth={hover===n.id||n.id===central.id?2.6:1.3}/>
         <text y="-4" textAnchor="middle" fill="white" fontSize="16" fontWeight="600">{short(n.title)}</text>
         <text y="18" textAnchor="middle" fill={tint} fontSize="12">{n.kind==='anchor'?'当前':types[n.kind]} · {short(symbolType(n.meta.split(' · ')[0]) + (n.line?' L'+n.line:''),16)}</text>
       </g>;
     })}
    </svg>
   </div>
   {graph.pages>1&&<div className="deep-bar deep-pages"><IconTool icon={ChevronLeft} label="上一页" disabled={!graph.index} onClick={()=>setPage(graph.index-1)}/><span>{graph.index+1}/{graph.pages}</span><IconTool icon={ChevronRight} label="下一页" disabled={graph.index+1>=graph.pages} onClick={()=>setPage(graph.index+1)}/></div>}

 </div>;
}
