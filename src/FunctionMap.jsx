import React,{useMemo,useState,useEffect} from 'react';
import Network from './Network.jsx';
import Journey from './Journey.jsx';
import {journeys,operations} from './journeys.js';
import {domain,implementation,functionalMap} from './functions.js';

export default function FunctionMap({projectId,architecture,registry,open,manage,api}){
 const [agent,setAgent]=useState({}), [retry,reload]=useState(0);
 const [local,toggle]=useState(false);
 const [id,select]=useState(''),[proof,explain]=useState(null);
 const [network,mode]=useState(false);
 const [query,search]=useState('');
 useEffect(()=>{
   if(!architecture.fingerprint)return;
   const controller=new AbortController();
   setAgent({busy:true});
   api('/projects/'+encodeURIComponent(projectId)+'/architecture-agent',{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({fingerprint:architecture.fingerprint})})
    .then(data=>{if(!controller.signal.aborted)setAgent(data)})
    .catch(e=>{if(!controller.signal.aborted)setAgent({error:e.message})});
   return ()=>controller.abort();
 },[projectId,architecture.fingerprint,retry]);
 const groups=useMemo(()=>{
   const base=registry?.features||[];
   const owned=new Set(base.filter(f=>f.source!=='architecture-discovery'&&f.status!=='deprecated').flatMap(f=>[...(f.files||[]),...(f.symbols||[]).map(s=>s.filePath)]));
   const inferred=local?[]:(agent.features||[]).map((f,order)=>({...f,order,files:f.files.filter(p=>!owned.has(p))})).filter(f=>f.files.length);
   return functionalMap(architecture,{...registry,features:[...base,...inferred]});
 },[architecture,registry,agent,local]);
 const byId=new Map(groups.map(g=>[g.id,g]));
 const tools=<>
  <button aria-pressed={network} onClick={()=>mode(!network)}>{network?'返回业务流程':'全局关系图'}</button>
  {!network&&<input value={query} placeholder="搜索功能、文件或函数" aria-label="搜索架构" onChange={e=>search(e.target.value)}/>}
  {agent.error?<button title={agent.error} onClick={()=>reload(retry+1)}>分析失败 · 重试</button>:agent.enabled?<button onClick={()=>{toggle(!local);select('')}}>{local?'切到智能分析':'切到本地分析'}</button>:<small>{agent.busy?'DeepSeek Harness 分析中…':'本地分析 · DSH 未启用'}</small>}
 </>;
 if(!groups.length)return <div className="fn-empty">暂无可映射的功能 <button onClick={manage}>维护功能清单</button></div>;
 return <section className="fnmap studio">
  <Journey groups={groups} projectId={projectId} pick={g=>{select(g.id);search('')}} tools={tools}>
   {steps=>{
    const order=new Map(steps.map((s,i)=>[s.id,{...s,index:i}]));
    const all=[...steps.map(s=>byId.get(s.id)),...groups.filter(g=>!order.has(g.id))].filter(Boolean);
    const q=query.trim().toLowerCase();
    const rows=q?all.filter(g=>[g.name,g.desc,order.get(g.id)?.action].some(v=>v?.toLowerCase().includes(q))||[...g.files.values()].some(f=>f.path.toLowerCase().includes(q)||f.symbols?.some(s=>s.name?.toLowerCase().includes(q)))):all;
    const active=rows.find(g=>g.id===id)||rows[0];
    function visit(target){
      mode(false);search('');select(target.id);
      requestAnimationFrame(()=>document.getElementById('feature-'+target.id)?.scrollIntoView({block:'nearest'}));
    }
    if(network)return <Network groups={groups} active={active} visit={visit} explain={explain}/>;
    return <>
     <div className="lane titles"><b>01　使用路径 ↓</b><b>02　功能职责与实现</b><b>03　代码依赖 → 点击查看依据</b></div>
     <div className="route lanes">
      {!rows.length&&<p>没有匹配的功能或符号</p>}
      {rows.map(g=>{
        const s=order.get(g.id),chosen=active===g;
        const links=[...g.outgoing,...g.incoming];
        return <React.Fragment key={g.id}>
         {!s&&g===all[steps.length]&&!q&&<div className="aux">关联能力　·　未确定操作顺序</div>}
         <article id={'feature-'+g.id} className={'lane '+(chosen?'chosen ':'')+(s&&!q&&s.index<steps.length-1?'linked':'')}>
          <button className={s?'step':'support'} aria-pressed={chosen} onClick={()=>select(g.id)}>
           <i>{s?String(s.index+1).padStart(2,'0'):'◇'}</i>{s?.action||g.name}
          </button>
          <button className="responsibility" onClick={()=>select(g.id)}>
           <b>{g.name}</b><span>{g.files.size} 文件　{g.symbols} 符号</span>
           <small>{g.desc||domain(g)}</small>
           <em>{g.state}{g.tests?' · 最近通过 '+g.pass+'/'+g.tests:''}</em>
          </button>
          <div className="connections">
           {links.slice(0,chosen?links.length:2).map(e=>{
             const out=e.a===g,n=out?e.b:e.a;
             const [kind,ev]=e.proof.entries().next().value;
             return <div key={out+n.id}>
              <button className="trace" onClick={()=>explain(e)}>{out?'→':'←'} {kind} ×{ev.size}</button>
              <button onClick={()=>visit(n)}>{n.name} ↗</button>
             </div>
           })}
           {!links.length&&<small>暂无跨功能静态关系</small>}
           {!chosen&&links.length>2&&<button onClick={()=>select(g.id)}>展开其余 {links.length-2} 条</button>}
          </div>
         </article>
         {chosen&&<section className={'branch '+(s&&!q&&s.index<steps.length-1?'continues':'')}>
          <div className="branch-head"><b>↳　{g.name}</b>　{g.managed?'业务登记':g.source==='dsh'?'智能体推断':'本地映射'}
           <button onClick={manage}>验收与用例 · {g.tests}</button>
           <button disabled={!g.files.size} onClick={()=>explain({group:g})}>下钻实现 · {g.files.size} 个文件</button>
          </div>
          <Mapping key={g.id} group={g} architecture={architecture} open={open}/>
         </section>}
        </React.Fragment>
      })}
     </div>
    </>
   }}
  </Journey>
  {proof&&<section className="fn-detail">
   <button onClick={()=>explain(null)}>← 返回功能架构</button>
   {proof.group?<><h2>{proof.group.name}　→　选择实现分支</h2>
    <div>{[...proof.group.files.values()].map(f=><button key={f.path} onClick={()=>{explain(null);open(f.path)}}>{f.path}<small>{(f.symbols||[]).slice(0,4).map(s=>s.name).join(' · ')||'查看文件依赖'}</small></button>)}</div></>:
    <><h2>{proof.a.name} → {proof.b.name}</h2>{[...proof.proof].map(([k,v])=><pre key={k}>{k} · {v.size}{'\n'}{[...v].join('\n')}</pre>)}</>}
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
