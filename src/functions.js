const rules=[
 ['身份认证与权限','登录、会话与权限校验',/auth(?!or(?!iz))|login|permission|oauth|accesscontrol/i],
 ['订单管理','订单创建、查询与状态处理',/(?<!b)order|checkout/i],
 ['支付结算','付款、退款与账单处理',/payment|refund|billing|invoice/i],
 ['库存管理','库存查询与数量变更',/inventory|stock/i],
 ['商品管理','商品信息与目录维护',/product|catalog/i],
 ['用户管理','用户资料与账户操作',/user|account|profile/i],
 ['消息通知','事件通知与消息投递',/notif|message|email|sms/i],
 ['任务编排','任务规划、提交与执行',/task|workflow|schedule/i],
 ['功能与回归保障','功能登记、验证与回归检查',/feature|assurance|regression/i],
 ['运行观测','运行证据、链路与事件记录',/runtime|trace|telemetry|eventstore|monitor/i],
 ['质量与风险治理','质量规则、安全检查与审计',/quality|safety|audit|health|policy/i],
 ['代码解析与影响分析','代码索引、关系识别与影响追踪',/impact|codeintelligence|parser|analy[sz]|projectmanager/i],
 ['架构可视化','结构展示、导航与图谱下钻',/graph(?!ql)|drill|visualiz|topology|functionmap|journey|networkmap/i],
 ['数据持久化','数据读写与存储访问',/repository|storage|database|persist/i],
 ['服务接口','请求路由与接口处理',/route|controller|endpoint|middleware|httpserver/i],
 ['智能体协作','智能体接入与协作处理',/agent|orchestrat/i],
 ['文件传输','文件上传与下载',/upload|download|^bundle\.js/i],
 ['界面交互','页面与组件交互',/component|render|page|view/i]
];
const testFile=p=>/(^|\/)(__tests__|tests?|specs?)\/|\.(test|spec)\.|(^|\/)test_[^/]+\.py$|_test\.(go|py)$|Test\.java$/i.test(p);
function infer(f){
 if(/(^|\/)architect\.js$/i.test(f.path)&&f.symbols?.some(s=>s.name==='mountArchitect'))return {name:'智能架构分析',desc:'提取项目摘要并校验智能体返回的功能映射',score:10};
 if(/(^|\/)(app|main|index)\.[jt]sx$/i.test(f.path))return {name:'界面与交互入口',desc:'页面组合、交互与视图切换',score:10};
 if(/^(server|backend|api)\/(index|main|app)\.[jt]s$/i.test(f.path))return {name:'服务接口与调度',desc:'请求接入与业务服务调用',score:10};
 const names=(f.symbols||[]).map(s=>s.name);
 const path=f.path.split('/');
 const ranked=rules.map(([name,desc,re])=>({name,desc,score:
   (re.test(path.at(-1))?6:0)+(re.test(path.at(-2)||'')?3:0)+Math.min(5,names.filter(n=>re.test(n)).length)}));
 return ranked.sort((a,b)=>b.score-a.score)[0];
}
export function functionalMap(arch,registry){
 const files=new Map(arch.files.map(f=>[f.path,f])), groups=[], owners=new Map(), candidates=new Map();
 function attach(g,path){
   if(!files.has(path)||g.files.has(path))return;
   g.files.set(path,files.get(path));
   if(!owners.has(path))owners.set(path,[]);
   owners.get(path).push(g);
 }
 for(const f of registry?.features||[]){
   if(f.source==='architecture-discovery'||f.status==='deprecated')continue;
   const g={...f,files:new Map(),desc:f.description,managed:f.source==='managed'};
   groups.push(g);
   for(const path of [...(f.files||[]),...(f.symbols||[]).map(s=>s.filePath)])attach(g,path);
 }
 for(const f of files.values()){
   if(owners.has(f.path)||testFile(f.path)||/(^|\/)(__tests__|tests?|examples?|docs)(\/|$)|\.(test|spec)\.|\.(md|json|css|ya?ml|toml|txt)$/i.test(f.path))continue;
   const guess=infer(f);
   const folder=f.path.split('/').slice(0,-1).join('/')||'根目录';
   const name=guess.score?guess.name:'目录 · '+folder;
   if(!candidates.has(name)){
     const g={id:'auto:'+name,name,unclassified:!guess.score,desc:guess.score?guess.desc:'按目录归组，功能职责待确认',files:new Map()};
     groups.push(g); candidates.set(name,g);
   }
   attach(candidates.get(name),f.path);
 }
 const relations=new Map();
 function link(a,b,kind,proof,location){
   if(!a||!b||a===b)return;
   const key=JSON.stringify([a.id,b.id]);
   if(!relations.has(key))relations.set(key,{a,b,proof:new Map(),locations:new Map()});
   const evidence=relations.get(key).proof;
   if(!evidence.has(kind))evidence.set(kind,new Set());
   evidence.get(kind).add(proof);
   if(location)relations.get(key).locations.set(proof,location);
 }
 const latest=new Map();
 for(const run of registry?.testRuns||[])for(const t of run.testResults||[])if(!latest.has(t.testCaseId))latest.set(t.testCaseId,t.status);
 for(const g of groups){
   for(const d of g.dependencies||[]){
     const target=groups.filter(h=>(h.managed||h.source==='external')&&[h.id,h.key,h.name,h.modulePath].includes(d));
     if(target.length===1)link(g,target[0],g.source==='external'?'外部架构':'登记依赖',d);
   }
   const tests=(registry?.testCases||[]).filter(t=>t.enabled!==false&&t.featureIds?.includes(g.id));
   g.tests=tests.length;
   g.testFiles=new Set();
   g.criteria=(g.acceptanceCriteria||[]).length;
   g.executed=tests.filter(t=>['passed','failed','error'].includes(latest.get(t.id))).length;
   g.pass=tests.filter(t=>latest.get(t.id)==='passed').length;
   g.fail=tests.filter(t=>['failed','error'].includes(latest.get(t.id))).length;
   g.symbols=[...g.files.values()].reduce((v,f)=>v+(f.symbols?.length||0),0);
   g.state=!g.files.size?'未关联代码':g.fail?'存在失败用例':!tests.length?'缺少登记用例':g.pass===tests.length?'历史用例通过':'验证不完整';
 }
 function connect(source,target,kind,proof,line,handlerLine){
   const from=owners.get(source),to=owners.get(target);
   if(from?.length===1&&to?.length===1)link(from[0],to[0],kind,proof,{source,target,line,handlerLine});
 }
 function register(source,target,kind,label,line,handlerLine){
   if(testFile(source)){
     for(const g of owners.get(target)||[])g.testFiles.add(source);
     return;
   }
   connect(source,target,kind,label,line,handlerLine);
 }
 for(const [a,b,x,y,line] of arch.logicEdges||arch.callEvidence||[])register(a,b,'静态调用',a+(line?' L'+line:'')+' · '+x+' → '+b+' · '+y,line);
 for(const e of arch.fileEdges||[])register(e.source,e.target,'导入依赖',e.source+' → '+e.target);
 for(const e of arch.externalEdges||[])register(e.source,e.target,'外部依赖',e.source+' → '+e.target);
 for(const e of arch.httpEdges||[])register(e.source,e.target,'HTTP 匹配',e.request+' · '+e.source+' L'+e.line+' → '+e.target+' L'+e.handlerLine,e.line,e.handlerLine);
 for(const g of groups){g.incoming=[];g.outgoing=[];}
 for(const edge of relations.values()){edge.a.outgoing.push(edge);edge.b.incoming.push(edge);}
 for(const g of groups){
   g.evidence=!g.files.size?'未关联代码':g.fail?'用例失败':g.tests&&g.pass===g.tests?'历史用例通过':g.executed?'部分已测':g.tests?'待执行':g.testFiles.size?'有测试引用':g.symbols?'有代码定义':'仅关联文件';

 }
 const rank=g=>(g.unclassified?-100000:g.managed?100000:0)+10*(g.incoming.length+g.outgoing.length)+Math.min(9,g.files.size);
 return groups.sort((a,b)=>rank(b)-rank(a));
}

export function domain(g){
 if(g.managed && g.name.includes('/'))return g.name.split('/')[0];
 if(/订单|支付|商品|库存/.test(g.name))return '交易业务';
 if(/任务|功能|风险|观测|代码|智能体/.test(g.name))return '工程治理';
 if(/认证|用户|消息/.test(g.name))return '用户服务';
 if(/接口|界面|可视化|文件|持久化/.test(g.name))return '应用支撑';
 return g.managed?'已登记业务':'待确认';
}

// Follow matching qualified symbols only. Never join different functions by filename.
export function implementation(arch,group){
 const key=(file,name)=>JSON.stringify([file,name]);
 const links=arch.logicEdges||arch.callEvidence||[];
 const starts=new Map();
 const exits=new Map();
 for(const [a,b,x,y,line] of links){
   if(!a||!b||!x||!y||(a===b&&x===y))continue;
   const id=key(a,x);
   if(!exits.has(id))exits.set(id,[]);
   exits.get(id).push({file:b,name:y,line});
   if(group.files.has(a))starts.set(id,{file:a,name:x});
 }
 const paths=[];
 for(const [id,first] of starts){
   for(const second of exits.get(id)){
     const last=exits.get(key(second.file,second.name))?.find(n=>key(n.file,n.name)!==id);
     paths.push(last?[first,second,last]:[first,second]);
   }
 }
 if(paths.length){
   const priority=p=>p.length*5+Number(p[0].file!==p[1].file)*2+Number(p[0].name.includes('.')===false);
   return paths.sort((a,b)=>priority(b)-priority(a));
 }
 for(const f of group.files.values()){
   for(const s of f.symbols||[])paths.push([{file:f.path,name:s.qualifiedName||s.name,definition:s.line}]);
 }
 return paths;
}
