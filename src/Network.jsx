import React,{useState} from 'react';
import {label} from './Relations.jsx';

export default function Network({groups,visit,explain,active}){
 const [focus,set]=useState(active?.id);
 const [kind,filter]=useState('');
 const current=groups.find(g=>g.id===focus)||groups[0];
 const matches=e=>!kind||e.proof.has(kind);
 const links=groups.flatMap(g=>g.outgoing).filter(matches);
 const visible=new Set(links.flatMap(e=>[e.a.id,e.b.id]));
 const list=groups.filter(g=>!kind||visible.has(g.id));
 // Above 40 groups show only the active row and its immediate neighbourhood.
 const large=list.length>40;
 const neighbors=new Set([current.id,...[...current.incoming,...current.outgoing].filter(matches).flatMap(e=>[e.a.id,e.b.id])]);
 const cols=large?list.filter(g=>neighbors.has(g.id)):list;
 const rows=large?[current]:list;
 return <section className="gridview">
  <div>读取方向　行使用方 → 列提供方　·　{links.length} 对关系　·　数字为证据条数
   <select aria-label="关系类型" value={kind} onChange={e=>filter(e.target.value)}><option value="">全部关系</option>{['静态调用','导入依赖','登记依赖','HTTP 匹配','外部依赖','外部架构','智能体解释'].map(k=><option key={k}>{k}</option>)}</select>
   {large&&<select aria-label="选择使用方" value={current.id} onChange={e=>set(e.target.value)}>{groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select>}
  </div>
  <div className="network-scroll"><table><thead><tr><th>选择功能查看实现</th>{cols.map((g,i)=><th key={g.id} title={g.name}>{String(i+1).padStart(2,'0')}</th>)}</tr></thead>
   <tbody>{rows.map(g=>{
    const edges=new Map(g.outgoing.filter(matches).map(e=>[e.b.id,e]));
    return <tr key={g.id}><th><button onClick={()=>visit(g)}>{String(cols.indexOf(g)+1).padStart(2,'0')}　{g.name}</button></th>
     {cols.map(n=>{
       const e=edges.get(n.id);
       return <td key={n.id}>{e?<button title={g.name+' → '+n.name+' · '+label(e)} onClick={()=>explain(e)}>{[...e.proof.values()].reduce((v,s)=>v+s.size,0)}</button>:g===n?'／':'·'}</td>
     })}</tr>
   })}</tbody></table>{!links.length&&<p>暂无匹配关系</p>}</div>
 </section>
}
