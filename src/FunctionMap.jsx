import Journey from './Journey.jsx';
import {journeys,operations} from './journeys.js';
import React,{useMemo,useState} from 'react';
import {domain,implementation,functionalMap} from './functions.js';

export default function FunctionMap({projectId,architecture,registry,open,manage}){
 const groups=useMemo(()=>functionalMap(architecture,registry),[architecture,registry]);

 const [id,select]=useState('');

 const [files,show]=useState(false);
 const [proof,explain]=useState('');
 const start=useMemo(()=>{
   try{
     const saved=JSON.parse(localStorage.getItem('agentsteward.flow.'+projectId));
     const first=saved?.find(s=>groups.some(n=>n.id===s.id));
     if(first)return first.id;
   }catch{}
   return journeys(groups)[0]?.steps[0].id;
 },[groups,projectId]);
 const g=groups.find(n=>n.id===(id||start))||groups[0];
 function pick(n){select(n.id);show(false);explain('');}
 function column(list,left){
   return <div className={'fn-side '+(left?'incoming':'outgoing')}>
     <h3>{left?'依赖此功能':'此功能依赖'} · {list.length}</h3>
     <div>{list.map(e=>{
       const n=left?e.a:e.b;
       const [kind,ev]=e.proof.entries().next().value;
       return <article key={n.id}>
         <button onClick={()=>pick(n)}><b>{n.name}</b><small>{n.state} · {n.symbols} 个符号</small></button>
         <button className="wire" onClick={()=>explain([...e.proof].map(([k,v])=>k+' · '+v.size+'\n'+[...v].slice(0,20).join('\n')).join('\n'))}>{kind} {ev.size} →</button>
       </article>
     })}{!list.length&&<small>暂无明确关系</small>}</div>
   </div>
 }
 if(!g)return <div className="fn-empty">尚未识别到功能 <button onClick={manage}>维护功能清单</button></div>;
 return <section className="fnmap">
   <Journey groups={groups} current={g} pick={pick} projectId={projectId}/>
   <div className="fn-picker"><select value={g.id} aria-label="定位任意功能" onChange={e=>pick(groups.find(n=>n.id===e.target.value))}>
    {groups.map(n=><option key={n.id} value={n.id}>{domain(n)} / {n.name}</option>)}</select>
    <span>当前功能的直接关系 · 点选相邻功能继续追踪</span>
   </div>
   <div className="fn-flow">
    {column(g.incoming,true)}
    <main>
     <small>{domain(g)} / {g.managed?'已登记功能':g.source?'计划功能':'候选功能 · 源码推断'}</small>
     <h2>{g.name}</h2><p>{g.desc||'尚未填写功能说明'}</p>
     <strong>{g.state}</strong>
     <small>{g.symbols?'已发现定义':'无符号证据'} · {g.acceptanceCriteria?.length?'已有验收标准':'未定义验收标准'} · {g.tests?'已登记测试':'验证待补充'}</small>
     <div>实现符号 <b>{g.symbols}</b>　验收条件 <b>{g.acceptanceCriteria?.length||0}</b></div>
     {g.tests>0&&<div>最近逐例通过 <b>{g.pass} / {g.tests}</b>　失败 <b>{g.fail}</b></div>}
     {g.tests>0&&<progress value={g.pass} max={g.tests}/>}
     <button disabled={!g.files.size} onClick={()=>show(true)}>下钻实现 · {g.files.size} 个文件 ↓</button>
     <button onClick={manage}>维护业务定义与用例</button>
    </main>
    {column(g.outgoing,false)}
   </div>
   <Mapping key={g.id} group={g} architecture={architecture} open={open}/>
   <footer>箭头从使用方指向提供方 · 点击连线查看依据 · 历史用例不代表当前版本验收</footer>
   {(files||proof)&&<section className="fn-detail">
    <button onClick={()=>{show(false);explain('')}}>← 返回功能关系</button>
    <h2>{g.name} / {files?'实现入口':'关系依据'}</h2>
    {proof?<pre>{proof}</pre>:<div>{[...g.files.values()].map(f=><button key={f.path} onClick={()=>open(f.path)}>{f.path}<small>{(f.symbols||[]).slice(0,4).map(s=>s.name).join(' · ')||'查看文件依赖'}</small></button>)}</div>}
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
