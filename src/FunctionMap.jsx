import React,{useMemo,useState,useEffect} from 'react';
import Network from './Network.jsx';
import Journey from './Journey.jsx';
import Relations from './Relations.jsx';
import {operations} from './journeys.js';
import {implementation,functionalMap} from './functions.js';

import {external,area,impact} from './facts.js';
const Atlas=React.lazy(()=>import('./Atlas.jsx'));
export default function FunctionMap({changes=[],projectId,architecture,registry,open,manage,api}){
 const [level,go]=useState(1),[scope,scopeTo]=useState(''),[imports,load]=useState([]),[message,note]=useState('');
 const [agent,setAgent]=useState({}), [retry,reload]=useState(0);
 const [local,toggle]=useState(false);
 const [id,select]=useState(''),[proof,explain]=useState(null);
 const [network,mode]=useState(false);
 const [query,search]=useState('');
 useEffect(()=>{
   if(!architecture.fingerprint||imports.length)return;
   const controller=new AbortController();
   setAgent({busy:true});
   let timer;
   const poll=()=>api('/projects/'+encodeURIComponent(projectId)+'/architecture-agent',{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({fingerprint:architecture.fingerprint})})
    .then(data=>{if(!controller.signal.aborted){if(data.features){explain(null)}setAgent(data);if(data.busy)timer=setTimeout(poll,1500)}})
    .catch(e=>{if(!controller.signal.aborted)setAgent({error:e.message})});
   poll();return ()=>{clearTimeout(timer);controller.abort()};
 },[projectId,architecture.fingerprint,retry,imports]);
 const groups=useMemo(()=>{
   const base=[...(registry?.features||[])];
   const used=new Set(base.flatMap(f=>f.source==='architecture-discovery'?[]:f.files||[]));
   for(const source of imports)for(const f of source.features){
     const paths=f.files.filter(p=>!used.has(p));
     if(paths.length){base.push({...f,files:paths});paths.forEach(p=>used.add(p));}
   }
   const owned=new Set(base.filter(f=>f.source!=='architecture-discovery'&&f.status!=='deprecated').flatMap(f=>[...(f.files||[]),...(f.symbols||[]).map(s=>s.filePath)]));
   const inferred=local||imports.length?[]:(agent.features||[]).map(f=>({...f,blocks:f.blocks.filter(b=>!owned.has(b.file)),files:f.files.filter(p=>!owned.has(p))})).filter(f=>f.files.length);
   return functionalMap({...architecture,externalEdges:imports.flatMap(x=>x.edges)},{...registry,features:[...base,...inferred]});
 },[architecture,registry,agent,local,imports]);
 const byId=new Map(groups.map(g=>[g.id,g]));
 const tools=<>
  <button aria-pressed={network} onClick={()=>mode(!network)}>{network?'返回业务流程':'全局关系图'}</button>
  {!network&&<input value={query} placeholder="搜索功能、文件或函数" aria-label="搜索架构" onChange={e=>search(e.target.value)}/>}
  {imports.length?<small>外部图谱</small>:agent.error?<button title={agent.error} onClick={()=>reload(retry+1)}>分析失败 · 重试</button>:agent.enabled?<button onClick={()=>{toggle(!local);select('')}}>{local?'切到智能分析':'切到本地分析'}</button>:<small>{agent.busy?'DeepSeek Harness 分析中…':'本地分析 · DSH 未启用'}</small>}
 </>;
 if(!groups.length)return <div className="fn-empty">暂无可映射的功能 <button onClick={manage}>维护功能清单</button></div>;
 return <section className="fnmap studio">
  <div className="levelbar">{['系统架构','子系统','业务流程','代码实现','变更治理'].map((t,i)=><button key={t} aria-pressed={level===i+1} onClick={()=>{go(i+1);mode(false);explain(null);search('')}}>L{i+1}　{t}</button>)}
   <span>{message||scope}</span>
   {!imports.length&&(agent.error?<button title={agent.error} onClick={()=>reload(retry+1)}>分析失败 · 重试</button>:<small>{agent.busy?(agent.phase||'连接智能体')+' '+(agent.done||0)+' / '+(agent.batches||'…'):agent.enabled&&!local?'DSH · 已映射 '+agent.mapped+'/'+agent.total+' 块 · 跳过 '+agent.skipped+' 项':'结构模式 · 未使用智能命名'}</small>)}
   <label>导入图谱<input hidden type="file" accept=".json" onChange={async e=>{
     const file=e.target.files[0];e.target.value='';if(!file)return;
     try{
       if(file.size>32*1024*1024)throw Error('图谱超过 32MB');
       const result=external(JSON.parse(await file.text()),architecture);
       load(old=>[...old.filter(x=>!!x.features.length!==!!result.features.length),result]);
       note('会话导入 · '+result.features.length+' 功能 / '+result.edges.length+' 关系');go(1);explain(null);select('');
     }catch(err){note('导入失败 · '+err.message.slice(0,60))}
   }}/></label>
   {!!imports.length&&<button onClick={()=>{load([]);note('');go(1)}}>清除</button>}</div>
  {level<=2?<React.Suspense fallback="加载架构画布…"><Atlas key={level} groups={groups} scope={level===1?'':groups.some(g=>area(g)===scope)?scope:area(groups[0])} pick={n=>{
    scopeTo(area(n.members[0]));select(n.members[0].id);mode(false);search('');go(level+1);
   }} inspect={edges=>explain({edges})}/></React.Suspense>:level>=4?<Deep g={byId.get(id)||groups[0]} changes={changes} architecture={architecture} open={open} level={level} manage={manage} visit={g=>{select(g.id);scopeTo(area(g));go(3)}}/>:<Journey groups={groups} projectId={projectId} pick={g=>{select(g.id);scopeTo(area(g));search('')}} tools={tools}>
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
       return <React.Fragment key={g.id}>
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
      <Mapping group={active} architecture={architecture} open={open}/>
     </React.Fragment>:<p>没有匹配的实现，请更换关键词。</p>}
    </section>
   }}
  </Journey>}
  {proof&&<section className="fn-detail">
   <button onClick={()=>explain(null)}>← 返回功能架构</button>
   {proof.edges?<div>{proof.edges.map((e,i)=><button key={i} onClick={()=>explain(e)}>{e.a.name} → {e.b.name}<small>{[...e.proof.keys()].join(' · ')}</small></button>)}</div>:<Evidence proof={proof} go={(file,line)=>{explain(null);open(file,line)}}/>}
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
  <h2>{group?group.name+'　/　实现与测试':proof.a.name+' → '+proof.b.name}</h2>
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
 return <div className="deepfacts">
 {level===4&&g.blocks?.map(b=><button key={b.id} onClick={()=>open(b.file,b.line)}><b>{b.name}</b> · {b.file} L{b.line}<small>{b.purpose}</small><code>{b.quote}</code></button>)}
 <h2>{g.name}　/　{level===4?'实现路径':'治理证据'}</h2>
 {level===4?<><Mapping key={g.id} group={g} architecture={architecture} open={open}/>
 {!!g.files.size&&<Evidence proof={{group:g}} go={open}/>}</>:<>
 <section className="governFlow">
 <article><small>事件窗口</small><b>{changed.length} 条变更</b><span>{new Set(changed.map(e=>e.filePath)).size} 个涉及文件</span></article>→
 <article><small>变更时的潜在影响</small><b>{affected.length} 项功能</b><span>{g.incoming.length} 项直接依赖 · {affected.length-g.incoming.length} 项间接依赖</span></article>→
 <article><small>当前功能的回归证据</small><b>{g.tests} 项登记测试</b><span>{g.criteria} 条验收条件</span></article>
 </section>
 <p>{g.evidence}　·　历史通过 {g.pass}　失败 {g.fail}　验收条件 {g.criteria}</p>
 <button onClick={manage}>查看验收与回归用例</button>
 <h3>反向依赖范围</h3>{affected.map(n=><button key={n.id} onClick={()=>visit(n)}>{n.name} ↗</button>)}
 <h3>当前事件窗口</h3>{!changed.length&&'未匹配变更记录'}
 {changed.map((e,i)=><p key={i}><button onClick={()=>open(e.filePath)}>{e.filePath}</button>　{e.type}　{e.riskLevel||e.risk?.level||e.severity||'风险未评估'}　{e.createdAt}</p>)}
 </>}
 </div>
}
