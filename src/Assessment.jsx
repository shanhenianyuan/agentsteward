import React,{useState} from 'react';
const labels={implemented:'已见实现路径',partial:'存在局部缺口',uncertain:'需进一步核验'};
export default function Assessment({g,open,manage}){
 const [filter,select]=useState('');
 const checks=g.review?.checks||[];
 const sizes=g.reviewStats||{};
 const blocks=g.blocks?.filter(b=>b.quote)||[];
 const reviewed=g.reviewCount||0;
 return <section className="assessment">
  <div className="assessment-head"><h3>实现程度评估</h3><span>源码证据与历史验收分别计量</span></div>
  <div className="assessment-metrics">
   {[['implemented',sizes.implemented||0],['partial',sizes.partial||0],['uncertain',sizes.uncertain||0]].map(([key,n])=><button key={key} aria-pressed={filter===key} onClick={()=>select(filter===key?'':key)}><b>{n}</b>{labels[key]}</button>)}
   <div><b>{reviewed} / {blocks.length}</b>复核输入代码块</div>
   <div><b>{g.pass} / {g.tests}</b>登记用例历史通过</div>
   <div><b>{g.criteria}</b>登记验收条件</div>
  </div>
  {g.review?.summary&&<p>{g.review.summary}</p>}
  {!checks.length?<p>尚无独立源码复核结果。仅凭文件、定义或测试引用无法评估需求完成程度。</p>:<>
   <small>以下为智能体的抽样静态判断，证据定位已校验。未执行测试，也未确认整个需求已完成。</small>
   {checks.filter(c=>!filter||filter===c.status).map((c,i)=><article key={i} className={'review-item '+c.status}>
     <header><b>{c.title}</b><em>{labels[c.status]}</em></header><p>{c.reason}</p>
     {c.evidence.map((e,j)=><button key={j} onClick={()=>open(e.file,e.line)}><small>{e.file} · L{e.line}</small><code>{e.quote}</code></button>)}
   </article>)}
  </>}
  {!!g.review?.testEvidence?.length&&<section><h3>测试源码中的验证意图</h3><small>抽样断言证据 · 尚未执行</small>
   {g.review.testEvidence.map((t,i)=><article className="review-item" key={i}><p>{t.purpose}</p><button onClick={()=>open(t.file,t.line)}>{t.file} · L{t.line}<small><code>{t.quote}</code></small></button></article>)}
  </section>}
  {g.review?.limitations&&<p>复核限制　{g.review.limitations}</p>}
  <button onClick={manage}>查看登记验收条件与执行证据</button>
 </section>
}
export function Semantics({g,open}){
 const [chosen,pick]=useState('');
 const blocks=(g.blocks||[]).filter(b=>b.quote);
 const active=blocks.find(b=>String(b.id)===chosen)||blocks[0];
 if(!active)return <p className="semantic-empty">暂无智能体业务语义证据。以下代码结构来自本地静态索引。</p>;
 const fields=[['使用者',active.actor],['触发条件',active.trigger],['输入',active.input],['业务规则',active.rule],['状态变化',active.state],['输出',active.output],['异常处理',active.error],['技术职责',active.technical]];
 return <section className="semantic-panel">
   <h3>业务语义与代码证据</h3>
   <select value={String(active.id)} aria-label="选择业务代码块" onChange={e=>pick(e.target.value)}>{blocks.map(b=><option value={String(b.id)} key={b.id}>{b.name} · {b.file}:{b.line}</option>)}</select>
   <div className="semantic-grid">{fields.map(([label,value])=><div key={label}><small>{label}</small><b>{value||'依据不足'}</b></div>)}</div>
   <p>{active.purpose}</p>
   <button onClick={()=>open(active.file,active.line)}>{active.file} · L{active.line}<small><code>{active.quote}</code></small></button>
 </section>
}
