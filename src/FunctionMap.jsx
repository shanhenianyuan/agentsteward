import {enrich} from './cooperate.js';
import {IconTool,CanvasPopover} from './CanvasControls.jsx';
import {Boxes,Layers,Workflow,Code2,ShieldCheck,Network as NetworkIcon,Info,Upload,Trash2,Search,ArrowUpLeft,Focus,RefreshCw,AlertTriangle} from 'lucide-react';
import React,{useMemo,useState,useEffect} from 'react';
import Network from './Network.jsx';
import Journey from './Journey.jsx';
import Relations from './Relations.jsx';
import {operations} from './journeys.js';
import {implementation,functionalMap} from './functions.js';

import {external,area,impact,technicalGraph} from './facts.js';
import Assessment,{Semantics} from './Assessment.jsx';
const EMPTY_AGENT={};
const Atlas=React.lazy(()=>import('./Atlas.jsx'));
export default function FunctionMap({changes=[],projectId,architecture,registry,open,manage,api}){
 const [tech,setTech]=useState(false),[techScope,setTechScope]=useState(''),[techFilter,filterTech]=useState(false);
 const [level,go]=useState(1),[scope,scopeTo]=useState(''),[imports,load]=useState([]),[message,note]=useState('');
 const [reply,setAgent]=useState({}), [retry,reload]=useState(0);
 const agent=reply.snapshot===architecture.fingerprint&&reply.project===projectId?reply:EMPTY_AGENT;
 const [local,toggle]=useState(false);
 const [id,select]=useState(''),[proof,explain]=useState(null);
 const [network,mode]=useState(false);
 const [query,search]=useState('');
 useEffect(()=>{
   if(!architecture.fingerprint||imports.length)return;
   const controller=new AbortController();
   setAgent({busy:true,snapshot:architecture.fingerprint,project:projectId});
   let timer;
   const poll=()=>api('/projects/'+encodeURIComponent(projectId)+'/architecture-agent',{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({fingerprint:architecture.fingerprint})})
    .then(data=>{if(!controller.signal.aborted){if(data.features){explain(null)}setAgent({...data,snapshot:architecture.fingerprint,project:projectId});if(data.busy)timer=setTimeout(poll,1500)}})
    .catch(e=>{if(!controller.signal.aborted)setAgent({error:e.message,snapshot:architecture.fingerprint,project:projectId})});
   poll();return ()=>{clearTimeout(timer);controller.abort()};
 },[projectId,architecture.fingerprint,retry,imports]);
 const groups=useMemo(()=>{
   const base=[...(registry?.features||[])];
   const used=new Set(base.flatMap(f=>f.source==='architecture-discovery'?[]:f.files||[]));
   for(const source of imports)for(const f of source.features){
     const paths=f.files.filter(p=>!used.has(p));
     if(paths.length){base.push({...f,files:paths});paths.forEach(p=>used.add(p));}
   }
   const inferred=local||imports.length?[]:agent.features||[];
   const native=imports.length?[]:enrich(architecture.uiFeatures||[],local?[]:agent.paths);
   return functionalMap({...architecture,externalEdges:imports.flatMap(x=>x.edges)},{...registry,features:[...base,...inferred,...native]});
 },[architecture,registry,agent,local,imports]);
 const mapped=groups.filter(g=>!g.unclassified&&g.files.size);
 const business=useMemo(()=>mapped.length?mapped:groups,[groups]);
 const byId=new Map(groups.map(g=>[g.id,g]));
 const current=byId.get(id)||groups[0];
 const technical=useMemo(()=>technicalGraph(architecture,groups),[architecture,groups]);
 const technicalVisible=useMemo(()=>{
   if(!techFilter||!current)return technical;
   return technical.filter(g=>current.files.has(g.name)||g.incoming.some(e=>current.files.has(e.a.name))||g.outgoing.some(e=>current.files.has(e.b.name)));
 },[technical,techFilter,current]);
 const techLookup=new Set(technicalVisible.map(g=>g.area));
 const tools=<>
  <IconTool icon={NetworkIcon} aria-pressed={network} onClick={()=>mode(!network)} label={network?'返回业务流程':'全局关系图'}/>
  {!network&&<CanvasPopover icon={Search} label="搜索架构" active={!!query}><input value={query} placeholder="搜索功能、文件或函数" aria-label="搜索架构" onChange={e=>search(e.target.value)}/></CanvasPopover>}
 </>;
 if(!groups.length)return <div className="fn-empty">暂无可映射的功能 <button onClick={manage}>维护功能清单</button></div>;
 return <section className="fnmap studio">
  <div className="levelbar">{['系统架构','子系统','业务流程','代码实现','变更治理'].map((t,i)=><IconTool key={t} icon={[Boxes,Layers,Workflow,Code2,ShieldCheck][i]} label={'L'+(i+1)+' · '+t} aria-pressed={!tech&&level===i+1} onClick={()=>{setTech(false);go(i+1);mode(false);explain(null);search('')}}/>)}
   <IconTool icon={NetworkIcon} label={tech?'返回功能架构':'技术架构'} aria-pressed={tech} onClick={()=>{setTech(!tech);setTechScope('');explain(null)}}/>
   <CanvasPopover icon={agent.error?AlertTriangle:agent.busy?RefreshCw:Info} label={agent.busy?'智能体分析中 · 查看进度':'架构分析状态'} active={!!(agent.busy||agent.error||message)} busy={!!agent.busy}><p>{message||scope||'当前项目'}</p>
   {!imports.length&&(agent.error?<button title={agent.error} onClick={()=>reload(retry+1)}>分析失败 · 重试</button>:<small>{agent.busy?(agent.phase||'连接智能体')+' '+(agent.phase==='核对业务调用路径'?(agent.pathDone||0)+' / '+agent.pathTotal:agent.phase==='独立复核实现程度'?(agent.reviewDone||0)+' / '+(agent.reviewTotal||'…'):(agent.done||0)+' / '+(agent.batches||'…')):agent.enabled&&!local?'' +agent.provider+' · 已映射 '+agent.mapped+'/'+agent.total+' 块 · 独立复核 '+(agent.features||[]).filter(f=>f.review).length+'/'+(agent.features||[]).length+' 功能 · 跳过 '+agent.skipped+' 项 · 复核异常 '+(agent.reviewFailed||0):'本地分析 · 按源码追踪入口与实现'}</small>)}
   {agent.enabled&&!local&&agent.pathTotal>0&&<small>入口引文已核对 {agent.paths?.length||0}/{agent.pathTotal} · 失败批次 {agent.pathFailed||0} · 语义待验证</small>}
   {agent.enabled&&!imports.length&&<button onClick={()=>{toggle(!local);select('')}}>{local?'切到协同分析':'切到本地分析'}</button>}</CanvasPopover>
   <label className="canvas-icon" title="导入图谱"><Upload size={18}/><input aria-label="导入图谱" className="canvas-file-input" type="file" accept=".json" onChange={async e=>{
     const file=e.target.files[0];e.target.value='';if(!file)return;
     try{
       if(file.size>32*1024*1024)throw Error('图谱超过 32MB');
       const result=external(JSON.parse(await file.text()),architecture);
       load(old=>[...old.filter(x=>!!x.features.length!==!!result.features.length),result]);
       note('会话导入 · '+result.features.length+' 功能 / '+result.edges.length+' 关系');go(1);explain(null);select('');
     }catch(err){note('导入失败 · '+err.message.slice(0,60))}
   }}/></label>
   {!!imports.length&&<IconTool icon={Trash2} label="清除外部图谱" onClick={()=>{load([]);note('');go(1)}}/>}</div>
  {tech?<div className="technical-view">
    <div className="technical-toolbar"><CanvasPopover icon={Info} label="技术架构说明"><b>技术架构 · {techScope||'代码目录与依赖'}</b><p>{techFilter?current?.name:'按真实目录组织 · 选择文件定位实现与业务映射'}</p></CanvasPopover>
      <IconTool icon={ArrowUpLeft} label="返回目录总览" onClick={()=>setTechScope('')} disabled={!techScope}/>
      <IconTool icon={Focus} label={techFilter?'查看全部文件':'聚焦当前功能及直接关联'} aria-pressed={techFilter} onClick={()=>{filterTech(!techFilter);setTechScope('')}}/>
      
    </div>
    <React.Suspense fallback="加载技术架构…">
     <Atlas key={'technical:'+techScope+techFilter} groups={technicalVisible} scope={techLookup.has(techScope)?techScope:''} title="技术架构" technical pick={n=>{
       if(!techScope){setTechScope(n.key);return}
       explain({technical:n.members[0]})
     }} inspect={edges=>explain({edges})}/>
    </React.Suspense>
   </div>:level<=2?<React.Suspense fallback="加载架构画布…"><Atlas key={level+'-'+(level===2?scope:'')+'-'+(agent.features?.length||0)} groups={business} scope={level===1?'':business.some(g=>area(g)===scope)?scope:area(business[0])} pick={n=>{
    if(n.detail?.anchor){open(n.detail.anchor.file,n.detail.anchor.line);return}
    if(n.detail?.location){const h=n.detail.location.handler;open(h.file,h.line);return}
    scopeTo(area(n.members[0]));select(n.members[0].id);mode(false);search('');go(level+1);
   }} inspect={edges=>explain({edges})}/></React.Suspense>:level>=4?<Deep g={byId.get(id)||groups[0]} changes={changes} architecture={architecture} open={open} level={level} manage={manage} visit={g=>{select(g.id);scopeTo(area(g));go(3)}}/>:<Journey groups={groups} projectId={projectId} pick={g=>{select(g.id);scopeTo(area(g));search('')}} tools={tools} scenarios={local||imports.length?[]:agent.journeys}>
   {steps=>{
    const order=new Map(steps.map((s,i)=>[s.id,{...s,index:i}]));
    const all=[...steps.map(s=>byId.get(s.id)),...groups.filter(g=>!order.has(g.id))].filter(Boolean);
    const q=query.trim().toLowerCase();
    const rows=q?all.filter(g=>[g.name,g.desc,order.get(g.id)?.action].some(v=>v?.toLowerCase().includes(q))||[...g.files.values()].some(f=>f.path.toLowerCase().includes(q)||f.symbols?.some(s=>s.name?.toLowerCase().includes(q)))):all;
    const active=rows.find(g=>g.id===id)||rows[0];
    function visit(target){
      mode(false);search('');select(target.id);scopeTo(area(target));
    }
    if(network)return <Network groups={all} active={active} visit={visit} explain={explain}/>;
    const primary=steps.length&&!q?rows.filter(g=>order.has(g.id)):rows;
    const secondary=steps.length&&!q?rows.filter(g=>!order.has(g.id)):[];
    return <section className="reading">
     <div className="route ribbon">
      {primary.map((g,i)=>{
       const step=order.get(g.id);
       return <React.Fragment key={g.id+":"+i}>
        {i>0&&step&&!q&&<span>→</span>}
        <button className="step" title={g.desc} aria-pressed={g===active} onClick={()=>visit(g)}>
         <b>{step&&!q?String(i+1).padStart(2,'0')+'  '+step.action:g.name}</b>
         <small>{step&&!q?g.name:g.files.size+' 文件'}</small>
         <em className={g.fail?'failed':''}>{g.evidence}</em>
        </button>
       </React.Fragment>
      })}
     </div>
     {!!secondary.length&&<div className="others">其他功能 {secondary.length}{secondary.map(g=><button key={g.id} aria-pressed={g===active} onClick={()=>visit(g)}>{g.name}</button>)}</div>}
     {active?<React.Fragment key={active.id}>
      <Relations g={active} visit={visit} explain={explain} manage={manage}/>
      <div className="business-actions"><button onClick={()=>{select(active.id);setTech(true);setTechScope('');filterTech(true)}}>查看该功能的技术架构</button><button onClick={()=>{select(active.id);go(4)}}>业务语义与具体代码</button><button onClick={()=>{select(active.id);go(5)}}>实现评估与治理</button></div>
      <Entry g={active} open={open}/><Mapping group={active} architecture={architecture} open={open}/>
     </React.Fragment>:<p>没有匹配的实现，请更换关键词。</p>}
    </section>
   }}
  </Journey>}
  {proof&&<section className="fn-detail">
   <button onClick={()=>explain(null)}>← 返回功能架构</button>
   {proof.technical?<section className="tech-mapping"><h2>{proof.technical.name}</h2><button onClick={()=>{open(proof.technical.name);explain(null)}}>打开文件级代码图</button><h3>映射业务功能</h3>
    {proof.technical.business.filter(g=>!g.unclassified).map(g=><button key={g.id} onClick={()=>{select(g.id);scopeTo(area(g));go(3);setTech(false);explain(null)}}>{g.name}</button>)}
    {!proof.technical.business.some(g=>!g.unclassified)&&<p>尚无核实的业务归属</p>}
   </section>:proof.edges?<div>{proof.edges.map((e,i)=><button key={i} onClick={()=>explain(e)}>{e.a.name} → {e.b.name}<small>{[...e.proof.keys()].join(' · ')}</small></button>)}</div>:<Evidence proof={proof} go={(file,line)=>{explain(null);open(file,line)}}/>}
  </section>}
 </section>
}
function Mapping({group,architecture,open}){
 const entries=useMemo(()=>operations(group,implementation(architecture,group)),[group,architecture]);
 const [entry,choose]=useState('');
 const [expanded,expand]=useState(false);
 const selected=entries.find(e=>e.key===entry);
 const paths=useMemo(()=>selected?selected.paths:entries.flatMap(e=>e.paths),[entries,selected]);
 const [index,set]=useState(0);
 const [filter,search]=useState('');
 const results=useMemo(()=>paths.filter(path=>path.some(n=>(n.name+' '+n.file).toLowerCase().includes(filter.toLowerCase()))),[paths,filter]);
 const pos=Math.min(index,Math.max(0,results.length-1));
 const chain=results[pos]||[];
 return <section className="logic-map">
   <div><button className="open-entry" onClick={()=>expand(!expanded)}>{expanded?'收起':'展开'}内部实现 · {entries.length}</button><b>{group.name}　/　{paths[0]?.length>1?'静态调用路径':'实现定义'}</b>
     <input placeholder="筛选函数或文件" value={filter} onChange={e=>{search(e.target.value);set(0)}}/>
     <button disabled={!pos} onClick={()=>set(pos-1)}>上一条</button>
     {results.length?pos+1:0} / {results.length}
     <button disabled={pos+1>=results.length} onClick={()=>set(pos+1)}>下一条</button>
   </div>
   {expanded&&<div className="entry-rail"><button onClick={()=>{choose('');search('');set(0)}}>全部入口</button>
    {entries.filter(e=>(e.file+' '+e.name).toLowerCase().includes(filter.toLowerCase())).map(e=><button key={e.key} aria-pressed={entry===e.key} onClick={()=>{choose(e.key);set(0);search('')}}>{e.name}<small>{e.file} · {e.paths.length} 个映射</small></button>)}</div>}
   <div>{chain.map((n,i)=><React.Fragment key={i}>
     {i>0&&<span>调用 {n.line?'L'+n.line:''} →</span>}
     <button className="logic-node" title={n.file} onClick={()=>open(n.file,n.definition||chain[i+1]?.line)}>
       <b>{n.name}</b><small>{n.file}{n.definition?' · L'+n.definition:''}</small>
     </button>
   </React.Fragment>)}
   {!chain.length&&<small>{filter?'未找到匹配的实现':'暂无可追溯的调用或符号定义，请核对功能与实现文件的对应关系。'}</small>}</div>
 </section>
}

function Evidence({proof,go}){
 const [page,change]=useState(0);
 const group=proof.group;
 const rows=group?[...group.files.values(),...[...group.testFiles].map(path=>({path,test:true}))]:
   [...proof.proof].flatMap(([kind,set])=>[...set].map(text=>({kind,text,...proof.locations.get(text)})));
 return <>
  <h2>{group?group.name+'　/　实现与测试':proof.a.name+([...proof.proof.keys()].every(k=>['共享输入','共用接口','共用实现'].includes(k))?' ↔ ':' → ')+proof.b.name}</h2>
  <nav>共 {rows.length} 条　<button disabled={!page} onClick={()=>change(page-1)}>上一页</button> {page+1} / {Math.ceil(rows.length/20)} <button disabled={(page+1)*20>=rows.length} onClick={()=>change(page+1)}>下一页</button></nav>
  <section className="branches">
   {rows.slice(page*20,page*20+20).map((r,i)=>group?
    <article key={i}><button onClick={()=>go(r.path)}>{r.path}<small>{r.test?'测试引用 · 查看文件图':(r.symbols?.length||0)+' 个符号 · 展开文件图'}</small></button>
     <span>→</span><section>{r.test?'测试引用不代表执行通过':r.symbols?.length?r.symbols.slice(0,5).map((s,j)=><button key={j} onClick={()=>go(r.path,s.line)}>{s.qualifiedName||s.name} · L{s.line}</button>):'未发现符号定义'}</section></article>:
    <article key={i}><b>{r.kind}</b><span>→</span><section><pre>{r.text}</pre>{r.source&&<><button onClick={()=>go(r.source,r.line)}>查看使用方</button> <button onClick={()=>go(r.target,r.handlerLine)}>查看提供方</button></>}</section></article>)}
  </section>
 </>
}

function Deep({g,changes,architecture,open,level,manage,visit}){
 const {changed,affected}=impact(g,changes);
 const direct=g.incoming.filter(e=>affected.includes(e.a)).length;
 return <div className="deepfacts">

 <h2>{g.name}　/　{level===4?'实现路径':'治理证据'}</h2>
 {level===4?<><Entry g={g} open={open}/>{g.source!=='ui'&&<Semantics key={g.id} g={g} open={open}/>}<Mapping key={g.id} group={g} architecture={architecture} open={open}/>
 {!!g.files.size&&<Evidence proof={{group:g}} go={open}/>}</>:<>
 <section className="governFlow">
 <article><small>事件窗口</small><b>{changed.length} 条变更</b><span>{new Set(changed.map(e=>e.filePath)).size} 个涉及文件</span></article>→
 <article><small>变更时的潜在影响</small><b>{affected.length} 项功能</b><span>{direct} 项直接依赖 · {affected.length-direct} 项间接依赖</span></article>→
 <article><small>当前功能的回归证据</small><b>{g.tests} 项登记测试</b><span>{g.criteria} 条验收条件</span></article>
 </section>
 <Assessment key={g.id} g={g} open={open} manage={manage}/>
 <p>{g.evidence}　·　历史通过 {g.pass}　失败 {g.fail}　验收条件 {g.criteria}</p>
 <button onClick={manage}>查看验收与回归用例</button>
 <h3>反向依赖范围</h3>{affected.map(n=><button key={n.id} onClick={()=>visit(n)}>{n.name} ↗</button>)}
 <h3>当前事件窗口</h3>{!changed.length&&'未匹配变更记录'}
 {changed.map((e,i)=><p key={i}><button onClick={()=>open(e.filePath)}>{e.filePath}</button>　{e.type}　{e.riskLevel||e.risk?.level||e.severity||'风险未评估'}　{e.createdAt}</p>)}
 </>}
 </div>
}

function Entry({g,open}){
 if(g.source!=='ui')return g.entryPaths?.length?<section className="semantic-panel"><h3>关联入口与静态实现</h3>{g.entryPaths.map((p,i)=><details key={i}><summary>{p.entry} · {p.request}</summary>{p.targets.map(t=><button key={t.id} onClick={()=>open(t.file,t.line)}>{t.name} · {t.file} L{t.line}</button>)}</details>)}</section>:null;
 const b=g.blocks[0];
 return <section className="semantic-panel"><h3>{g.name} · 静态实现路径</h3>
 <p>{g.desc}</p><button onClick={()=>open(b.file,g.entry)}>界面入口 · {b.file} L{g.entry}</button>
 <button onClick={()=>open(b.file,b.line)}>组件定义 · {b.file} L{b.line}</button>
 {g.endpoints.map((e,i)=><details key={'path'+i}><summary>{e.action?.text||e.key} · {e.trace?.length||0} 个调用目标{e.limited?'（截断）':''}</summary>
 {e.reading&&<section><p>Agent 解读 · {e.reading.purpose}</p>
 {(!e.reading.linked||e.reading.limited)&&<p>实现证据有限，需核验</p>}
 {e.reading.issues.map((x,j)=><p key={j}>待核验 · {x}</p>)}
 {e.reading.evidence.map((x,j)=><button key={j} onClick={()=>open(x.file,x.line)}>{x.file} L{x.line} · {x.quote}</button>)}</section>}
 {e.action&&<button onClick={()=>open(b.file,e.action.line)}>界面动作 · L{e.action.line}</button>}
 <button onClick={()=>open(e.requestFile||b.file,e.line)}>请求 · {e.requestFile||b.file} L{e.line}</button>
 {e.trace?.filter(s=>s.depth===1).map(s=><div key={s.target.id}><button onClick={()=>open(s.target.file,s.target.line)}>{s.target.name}</button>{s.signals?.map((m,j)=><button key={j} onClick={()=>open(s.target.file,m.line)}>{m.kind} L{m.line}</button>)}</div>)}
 </details>)}
 {g.endpoints.map((e,i)=><button key={i} onClick={()=>open(e.handler.file,e.handler.line)}>{e.key} · {e.trace?.length||0} 个调用目标{e.limited?'（截断）':''} · 请求 L{e.line} → {e.handler.file} L{e.handler.line}</button>)}
 <small>仅核对静态代码位置。接口匹配不代表运行成功，未匹配也不代表缺失。</small></section>
}
