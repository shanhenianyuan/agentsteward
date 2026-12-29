import React,{useState} from 'react';

export function label(edge){
 return [...edge.proof].map(([k,v])=>k.replace('静态','').replace('导入依赖','导入')+' '+v.size).join(' · ');
}

function Side({g,left,visit,explain}){
 const [page,show]=useState(0);
 const items=[...(left?g.incoming:g.outgoing)].sort((a,b)=>(b.proof.get('静态调用')?.size||0)-(a.proof.get('静态调用')?.size||0));
 const last=Math.max(0,Math.ceil(items.length/3)-1),i=Math.min(last,page);
 return <div className={'ports '+(left?'before':'after')}>
  <div className="porthead">{g.source==='ui'?'相关功能':left?'依赖它的功能':'它依赖的功能'} · {items.length}
   {!!last&&<span><button disabled={!i} onClick={()=>show(i-1)}>‹</button> {i+1}/{last+1} <button disabled={i===last} onClick={()=>show(i+1)}>›</button></span>}
  </div>
  {items.slice(i*3,i*3+3).map(e=>{
    const n=left?e.a:e.b;
    return <div key={n.id} className="port">
     <button onClick={()=>visit(n)} title={n.desc}><b>{n.name}</b><small>{n.files.size} 文件 · {n.evidence}</small></button>
     <button className="connector" onClick={()=>explain(e)} title="查看依赖依据">{label(e)}</button>
    </div>
  })}
  {!items.length&&<small>未检出该方向的跨功能依赖</small>}
 </div>
}

export default function Relations({g,visit,explain,manage}){
 const facts=[['实现文件',g.files.size],['符号定义',g.symbols],['测试引用文件',g.testFiles.size],['验收条件',g.criteria]];
 return <div className="relations">
  <Side g={g} left visit={visit} explain={explain}/>
  <div className="core">
   <div className="origin">{g.managed?'业务登记':g.source==='external'?'图谱导入':['steward','dsh'].includes(g.source)?'智能体推断':g.unclassified?'源码文件':'结构映射'}<strong className={g.fail?'failed':''}>{g.evidence}</strong></div>
   <h2>{g.name}</h2><p>{g.desc||'职责待补充'}</p>
   <div className="facts">{facts.map(([name,n])=><span key={name}><b>{n}</b>{name}</span>)}</div>
   <div className="verdict">{g.tests?'历史用例　通过 '+g.pass+' · 失败 '+g.fail+' · 未判定 '+(g.tests-g.executed):g.testFiles.size?'测试引用了实现，未登记执行结果':'暂无登记用例，无法判断验收结果'}</div>
   {!!g.review?.checks?.length&&<div className="verdict">静态复核　{g.reviewStats.implemented} 已见路径 · {g.reviewStats.partial} 有缺口 · {g.reviewStats.uncertain} 待核验</div>}
   <div className="actions"><button disabled={!g.files.size} onClick={()=>explain({group:g})}>下钻实现 ↘</button><button onClick={manage}>验收与用例</button></div>
  </div>
  <Side g={g} visit={visit} explain={explain}/>
 </div>
}
