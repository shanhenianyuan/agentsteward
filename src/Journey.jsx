import React,{useState,useMemo} from 'react';
import {journeys} from './journeys.js';

export default function Journey({groups,current,pick,projectId}){
 const key='agentsteward.flow.'+projectId;
 const [saved,save]=useState(()=>{try{const v=JSON.parse(localStorage.getItem(key));return Array.isArray(v)?v:[]}catch{return []}});
 const [active,setActive]=useState('');
 const [draft,edit]=useState(null);
 const [error,warn]=useState('');
 const lookup=new Map(groups.map(g=>[g.id,g]));
 const options=useMemo(()=>journeys(groups),[groups]);
 const custom=saved.filter(s=>s?.id&&lookup.has(s.id));
 const flows=custom.length?[{title:'我的流程',steps:custom},...options]:options;
 const route=flows.find(r=>r.title===active)||flows[0];
 const steps=route?.steps||[];
 const change=(i,offset)=>{
   const next=[...draft];
   next.splice(i+offset,0,...next.splice(i,1));
   edit(next);
 };
 function commit(){
   try{localStorage.setItem(key,JSON.stringify(draft));}
   catch{warn('浏览器无法保存流程，请检查站点存储权限');return;}
   save(draft);setActive(draft.length?'我的流程':'');edit(null);
   if(draft.length)pick(lookup.get(draft[0].id));
 }
 return <section className="journey">
   <div className="journey-head">
     <strong>使用流程</strong>
     {route&&<select aria-label="选择使用流程" value={route.title} onChange={e=>{
       const r=flows.find(x=>x.title===e.target.value);setActive(r.title);pick(lookup.get(r.steps[0].id));
     }}>{flows.map(r=><option key={r.title}>{r.title}</option>)}</select>}
     <small>{!route?'暂未匹配使用场景，以下仅展示代码关系':route.title==='我的流程'?'本机维护的业务顺序':'按功能名称推断的建议顺序 · 待确认'}</small>
     <button onClick={()=>{warn('');edit(steps.map(s=>({...s})))}}>编排流程</button>
   </div>
   {!!steps.length&&<div className="route">{steps.map((step,i)=><React.Fragment key={step.id}>
     {i>0&&<span> → </span>}
     <button className="step" aria-pressed={current.id===step.id} onClick={()=>pick(lookup.get(step.id))}>
       <b>{String(i+1).padStart(2,'0')}　{step.action}</b><small>{lookup.get(step.id).name}</small>
     </button>
   </React.Fragment>)}</div>}
   {draft&&<section className="fn-detail editor">
    <h2>编排使用流程</h2><p>选择功能、修改动作名称、调整先后顺序。每个项目在此浏览器中保存一条自定义流程，清空保存可恢复建议。</p>
    {draft.map((s,i)=><div key={s.id}><b>{i+1}　{lookup.get(s.id).name}</b>
      <input aria-label={'动作 '+(i+1)} value={s.action} onChange={e=>edit(draft.map((d,j)=>i===j?{...d,action:e.target.value}:d))}/>
      <button disabled={!i} onClick={()=>change(i,-1)}>上移</button>
      <button disabled={i===draft.length-1} onClick={()=>change(i,1)}>下移</button>
      <button onClick={()=>edit(draft.filter(d=>d!==s))}>移除</button></div>)}
    <select value="" aria-label="添加功能" onChange={e=>edit([...draft,{id:e.target.value,action:lookup.get(e.target.value).name}])}><option disabled value="">添加功能</option>{groups.filter(g=>!draft.some(d=>d.id===g.id)).map(g=><option value={g.id} key={g.id}>{g.name}</option>)}</select>
    <button disabled={draft.some(d=>!d.action.trim())} onClick={commit}>保存流程</button>
    <button onClick={()=>edit(null)}>取消</button>{error}
   </section>}
 </section>
}
