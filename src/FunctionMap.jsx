import React,{useMemo,useState} from 'react';
import {functionalMap} from './functions.js';

export default function FunctionMap({architecture,registry,open,manage}){
 const groups=useMemo(()=>functionalMap(architecture,registry),[architecture,registry]);
 const [id,select]=useState('');
 const [query,search]=useState('');
 const [files,show]=useState(false);
 const [proof,explain]=useState('');
 const g=groups.find(n=>n.id===id)||groups[0];
 function pick(n){select(n.id);show(false);explain('');search('');}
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
   <header><strong>功能拓扑</strong><input placeholder="查找功能" value={query} onChange={e=>search(e.target.value)}/>
    {groups.filter(n=>n.name.toLowerCase().includes(query.toLowerCase())).map(n=><button key={n.id} aria-pressed={n===g} onClick={()=>pick(n)}>{n.name}</button>)}</header>
   <div className="fn-flow">
    {column(g.incoming,true)}
    <main>
     <small>{g.managed?'已登记功能':g.source?'计划功能':'候选功能 · 源码推断'}</small>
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
   <footer>箭头从使用方指向提供方 · 点击连线查看依据 · 历史用例不代表当前版本验收</footer>
   {(files||proof)&&<section className="fn-detail">
    <button onClick={()=>{show(false);explain('')}}>← 返回功能关系</button>
    <h2>{g.name} / {files?'实现入口':'关系依据'}</h2>
    {proof?<pre>{proof}</pre>:<div>{[...g.files.values()].map(f=><button key={f.path} onClick={()=>open(f.path)}>{f.path}<small>{(f.symbols||[]).slice(0,4).map(s=>s.name).join(' · ')||'查看文件依赖'}</small></button>)}</div>}
   </section>}
 </section>
}
