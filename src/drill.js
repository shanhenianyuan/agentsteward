import dagre from '@dagrejs/dagre';
import {folderGraph,projectGraph} from './architectureGraph.js';

const basename = path => path.split('/').filter(Boolean).at(-1);
const fileId = path => 'file:'+path;
const symbolId = (s,path) => 'symbol:'+(s.id || path+'#'+s.name+':'+s.line);

export function drillModel(architecture,scope,file,calls,symbol,mode) {
  const nodes=new Map(), edges=[];
  const anchor={id:'anchor',kind:'anchor',title:file?basename(file):scope===null?'根目录文件':basename(scope)||'项目根目录',path:file||scope,meta:file?'文件':'目录'};
  function add(node) { nodes.set(node.id,node); }
  if (!file) {
    const group=folderGraph(architecture,scope);
    for(const n of group.nodes) add({...n,kind:n.folder?'folder':'file',title:n.caption,meta:n.folder?n.fileCount+' 个文件':n.lines+' 行'});
    for(const edge of projectGraph(group.nodes,group.edges)) edges.push({...edge,kind:'import'});
  } else {
    const current=architecture.files.find(f=>f.path===file);
    if(mode!=='symbols') {
      for(const edge of architecture.fileEdges || []) {
        if(edge.source===edge.target || (edge.source!==file && edge.target!==file)) continue;
        const out=edge.source===file;
        const path=out?edge.target:edge.source;
        const id=fileId(path);
        add({id,path,title:basename(path),kind:'peer',meta:nodes.has(id)?'双向依赖':out?'依赖项':'引用方'});
        edges.push({source:out?'anchor':id,target:out?id:'anchor',kind:'import'});
      }
    }
    if(mode!=='files') {
      const resolved = new Set((calls?.nodes||[]).filter(n=>n.filePath===file).map(n=>n.name+':'+n.line));
      for(const s of current?.symbols||[]) {
        if (resolved.has(s.name+':'+s.line)) continue;
        const id=symbolId(s,file);
        add({id,path:file,title:s.qualifiedName||s.name,line:s.line,kind:'symbol',meta:(s.type||'符号')+' · L'+(s.line||'—')});
      }
      for(const s of calls?.nodes||[]) {
        const id=symbolId(s,s.filePath);
        add({id,path:s.filePath,title:s.qualifiedName||s.name,line:s.line,kind:s.filePath===file?'symbol':'external',meta:(s.filePath===file?s.type:basename(s.filePath))+' · L'+s.line});
      }
      for(const e of calls?.edges||[]) {
        const source='symbol:'+e.callerId,target='symbol:'+e.calleeId;
        if(nodes.has(source)&&nodes.has(target)) edges.push({source,target,kind:'call',line:e.line});
      }
    }
  }
  if(symbol && nodes.has(symbol)) {
    const center=nodes.get(symbol);
    const neighbors=new Set();
    const incident=edges.filter(e=>e.source===symbol||e.target===symbol);
    for(const e of incident){neighbors.add(e.source);neighbors.add(e.target);}
    neighbors.delete(symbol);
    return {anchor:center,nodes:[...neighbors].map(id=>nodes.get(id)),edges:incident};
  }
  const weight = new Map();
  for (const e of edges) for(const id of [e.source,e.target]) weight.set(id,(weight.get(id)||0)+1);
  const ordered=[...nodes.values()].sort((a,b)=>(weight.get(b.id)||0)-(weight.get(a.id)||0));
  return {anchor,nodes:ordered,edges};
}

export function layoutDrill(model,query,page,width) {
  const filtered=model.nodes.filter(n=>[n.title,n.path].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const size=6, pages=Math.max(1,Math.ceil(filtered.length/size)), index=Math.min(page,pages-1);
  const shown=filtered.slice(index*size,(index+1)*size);
  const ids=new Set([model.anchor.id,...shown.map(n=>n.id)]);
  const edges=model.edges.filter(e=>ids.has(e.source)&&ids.has(e.target));
  const graph=new dagre.graphlib.Graph({multigraph:true});
  graph.setGraph({rankdir:width<590?'TB':'LR',ranksep:width>1050?160:60,nodesep:25,marginx:20,marginy:22,ranker:'tight-tree'});
  const nodes=[model.anchor,...shown];
  for(const n of nodes) graph.setNode(n.id,{width:170,height:66});
  function connect(e){graph.setEdge(e.source,e.target,{...e},String(graph.edgeCount()));}
  for(const n of shown) {
    if(model.anchor.kind==='anchor' && !['external','peer'].includes(n.kind))
      connect({source:model.anchor.id,target:n.id,kind:'contains'});
  }
  for(const e of edges) connect(e);
  dagre.layout(graph);
  return {...graph.graph(),pages,index,total:filtered.length,
    nodes:nodes.map(n=>({...n,...graph.node(n.id)})),
    edges:graph.edges().map(e=>graph.edge(e))};
}
