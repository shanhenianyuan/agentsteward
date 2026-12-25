import React,{useMemo,useState,useRef,useLayoutEffect} from 'react';
import dagre from '@dagrejs/dagre';

export default function Network({groups,visit,explain,active}){
 const box=useRef();
 const [zoom,set]=useState(1);
 const [focus,pin]=useState(active?.id);
 const layout=useMemo(()=>{
   const graph=new dagre.graphlib.Graph().setGraph({rankdir:'LR',ranksep:94,nodesep:32,marginx:32,marginy:32});
   graph.setDefaultEdgeLabel(()=>({}));
   const links=groups.flatMap(g=>g.outgoing);
   const connected=groups.filter(g=>g.incoming.length||g.outgoing.length);
   const islands=groups.filter(g=>!g.incoming.length&&!g.outgoing.length);
   connected.forEach(g=>graph.setNode(g.id,{width:236,height:90,g}));
   links.forEach(e=>graph.setEdge(e.a.id,e.b.id,{e}));
   if(connected.length)dagre.layout(graph);
   const w=graph.graph().width||0,h=graph.graph().height||0;
   const nodes=graph.nodes().map(id=>graph.node(id));
   const columns=Math.max(3,Math.floor(w/268));
   islands.forEach((g,i)=>nodes.push({g,x:150+(i%columns)*268,y:h+80+Math.floor(i/columns)*118}));
   return {nodes,edges:graph.edges().map(k=>graph.edge(k)),w:Math.max(w,Math.min(columns,islands.length)*268+64),h:h+Math.ceil(islands.length/columns)*118+52};
 },[groups]);
 function fit(){set(Math.min(1,box.current.clientWidth/layout.w,box.current.clientHeight/layout.h))}
 useLayoutEffect(fit,[layout]);
 return <section className="network">
  <div>静态依赖　{groups.length} 个功能 · {layout.edges.length} 条关系　悬停聚焦，点击节点定位实现
   <button onClick={()=>set(Math.max(.15,zoom/1.2))}>−</button>
   <button onClick={fit}>适配</button><button onClick={()=>set(1)}>{Math.round(zoom*100)}%</button>
   <button onClick={()=>set(Math.min(2,zoom*1.2))}>＋</button>
   <button onClick={()=>pin(null)}>全部连线</button>
  </div>
  <div ref={box} className="network-scroll" onPointerDown={e=>{
    if(e.target.closest('button,polyline'))return;
    const el=e.currentTarget;el.setPointerCapture(e.pointerId);
    el.onpointermove=m=>{if(el.hasPointerCapture(m.pointerId)){el.scrollLeft-=m.movementX;el.scrollTop-=m.movementY}};
  }}>
   <div style={{width:layout.w*zoom,height:layout.h*zoom,margin:'auto'}}>
    <div style={{width:layout.w,height:layout.h,transform:'scale('+zoom+')',transformOrigin:'top left',position:'relative'}}>
     <svg width={layout.w} height={layout.h}>
      <defs><marker id="atlasArrow" markerWidth="7" markerHeight="7" refX="7" refY="3.5" orient="auto"><path d="M0 0L7 3.5L0 7Z" fill="#56e4e1"/></marker></defs>
      {layout.edges.map(({points,e},i)=><polyline key={i} points={points.map(p=>p.x+','+p.y).join(' ')} stroke="#56e4e1" strokeWidth="2.5" fill="none" markerEnd="url(#atlasArrow)" opacity={!focus||[e.a.id,e.b.id].includes(focus)?1:.12} onClick={()=>explain(e)}><title>{e.a.name} → {e.b.name} · 查看依据</title></polyline>)}
     </svg>
     {layout.nodes.map(({x,y,g})=><button key={g.id} style={{left:x-118,top:y-45}} aria-pressed={g.id===focus} onMouseEnter={()=>pin(g.id)} onFocus={()=>pin(g.id)} onClick={()=>visit(g)}>
      <b>{g.name}</b><small>{g.files.size} 文件 · {g.symbols} 符号 · {g.state}</small>
     </button>)}
    </div>
   </div>
  </div>
 </section>
}
