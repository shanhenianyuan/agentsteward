// These are suggested reading orders. Technical edges never establish business order.
const templates=[
 ['工程变更审查',[
  [/文件传输|项目接入|导入项目/,'接入项目'],[/代码解析|代码索引/,'理解代码'],[/架构可视化/,'浏览架构'],
  [/任务编排|任务规划/,'规划变更'],[/运行观测|变更监控/,'跟踪执行'],[/风险治理|质量检查/,'审查风险'],[/回归|测试验收/,'验证变更']]],
 ['交易履约',[[/商品|购物车/,'选择商品'],[/订单|下单/,'提交订单'],[/库存/,'确认库存'],[/支付|结算/,'完成支付'],[/物流|配送/,'交付订单'],[/通知/,'通知结果']]],
 ['用户访问',[[/用户管理|注册/,'建立账户'],[/认证|登录/,'验证身份'],[/权限管理/,'授权访问']]],
 ['服务请求',[[/界面|交互入口/,'发起请求'],[/服务接口/,'接收请求'],[/持久化/,'读写数据'],[/消息通知/,'发送通知']]]
];
export function journeys(groups){
 const agent=groups.filter(g=>g.source==="dsh").sort((a,b)=>a.order-b.order);
 const flows=templates.map(([title,rules])=>{
   const steps=[];
   for(const [pattern,action] of rules){
     const match=groups.find(g=>pattern.test(g.name)&&!steps.some(s=>s.id===g.id));
     if(match)steps.push({id:match.id,action});
   }
   return {title,steps};
 }).filter(j=>j.steps.length>1).sort((a,b)=>b.steps.length-a.steps.length);
 if(agent.length)flows.unshift({title:"智能体推断",steps:agent.map(({id,action})=>({id,action}))});
 return flows;
}
export function operations(group,chains){
 const byEntry=new Map();
 for(const path of chains){
   const start=path[0];
   const key=JSON.stringify([start.file,start.name]);
   if(!byEntry.has(key))byEntry.set(key,{key,...start,paths:[]});
   byEntry.get(key).paths.push(path);
 }
 for(const file of group.files.values())for(const symbol of file.symbols||[]){
   const name=symbol.qualifiedName||symbol.name;
   const key=JSON.stringify([file.path,name]);
   if(!byEntry.has(key))byEntry.set(key,{key,file:file.path,name,paths:[[{file:file.path,name,definition:symbol.line}]]});
 }
 return [...byEntry.values()].sort((a,b)=>b.paths.length-a.paths.length);
}
