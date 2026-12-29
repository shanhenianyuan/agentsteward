// Extract only project-defined labels and statically traceable code spans.
export function uiFacts(ts,checker){
 const paths=new Map();
 function definition(id){
  if(!checker||!ts.isIdentifier(id))return;
  let symbol=checker.getSymbolAtLocation(id);
  if(symbol?.flags&ts.SymbolFlags.Alias)symbol=checker.getAliasedSymbol(symbol);
  const d=symbol?.valueDeclaration;
  return d&&ts.isVariableDeclaration(d)?d.initializer:d;
 }
 const routes=new Map(),pages=[];
 function scan(sf,file){
  paths.set(sf,file);
  const line=n=>sf.getLineAndCharacterOfPosition(n.getStart(sf)).line+1;
  const span=n=>({file,line:line(n),start:line(n),end:sf.getLineAndCharacterOfPosition(n.end).line+1});
  const literal=n=>n&&ts.isStringLiteralLike(n)?n.text:'';
  const walk=(n,fn)=>{fn(n);ts.forEachChild(n,c=>{walk(c,fn)})};
  const funcs=new Map(),states=new Map(),labels=new Map(),views=[],constants=new Map(),wrappers=new Map();
  const jsx=/\.[jt]sx$/i.test(file);
  walk(sf,n=>{
   if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)){
    const method=n.expression.name.text,path=literal(n.arguments[0]);
    if(['app','router'].includes(n.expression.expression.getText(sf))&&/^(get|post|put|patch|delete)$/.test(method)&&path.startsWith('/')&&n.arguments.length>1){
     const key=method.toUpperCase()+' '+path.replace(/:[\w]+/g,'{}');
     if(routes.size<10000)routes.set(key,routes.has(key)?null:{...span(n),begin:n.getStart(sf),finish:n.end});
    }
   }
   if(!jsx)return;
   if(ts.isFunctionDeclaration(n)&&n.name&&n.body)funcs.set(n.name.text,n);
   if(ts.isVariableDeclaration(n)&&n.initializer){
    if(ts.isIdentifier(n.name)){
     if(literal(n.initializer))constants.set(n.name.text,literal(n.initializer));
     if(ts.isArrowFunction(n.initializer))funcs.set(n.name.text,n.initializer);
    }
    if(ts.isArrayBindingPattern(n.name)&&n.name.elements.length===2&&ts.isCallExpression(n.initializer)&&/^(React\.)?useState$/.test(n.initializer.expression.getText(sf)))states.set(n.name.elements[1].getText(sf),n.name.elements[0].getText(sf));
   }
   if(ts.isBinaryExpression(n)&&n.operatorToken.kind===ts.SyntaxKind.AmpersandAmpersandToken&&ts.isBinaryExpression(n.left)&&n.left.operatorToken.kind===ts.SyntaxKind.EqualsEqualsEqualsToken&&literal(n.left.right))views.push(n);
   if(ts.isJsxElement(n)&&n.openingElement.tagName.getText(sf)==='button'){
    const click=n.openingElement.attributes.properties.find(p=>p.name?.text==='onClick')?.initializer?.expression;
    const call=click&&ts.isArrowFunction(click)?click.body:null;
    if(!call||!ts.isCallExpression(call)||!literal(call.arguments[0]))return;
    let name='';
    walk(n,c=>{if(!name&&ts.isJsxText(c))name=c.text.trim()});
    if(name&&name.length<=48&&!labels.has(call.expression.getText(sf)+'/'+literal(call.arguments[0])))labels.set(call.expression.getText(sf)+'/'+literal(call.arguments[0]),name);
   }
  });
  if(!jsx||!views.length)return;
  for(const [name,fn] of funcs){
   const arg=fn.parameters[0]?.name.getText(sf);
   if(!arg)continue;
   walk(fn.body,n=>{
    if(!ts.isCallExpression(n)||n.expression.getText(sf)!=='fetch')return;
    const x=n.arguments[0];
    if(x&&ts.isTemplateExpression(x)&&x.templateSpans.length===2&&!x.head.text&&x.templateSpans.every(s=>!s.literal.text)&&x.templateSpans[1].expression.getText(sf)===arg){
     const base=constants.get(x.templateSpans[0].expression.getText(sf));
     if(base?.startsWith('/'))wrappers.set(name,base);
    }
    if(x&&ts.isBinaryExpression(x)&&x.operatorToken.kind===ts.SyntaxKind.PlusToken&&x.right.getText(sf)===arg){
     const prefix=constants.get(x.left.getText(sf))||literal(x.left);
     if(prefix?.startsWith('/'))wrappers.set(name,prefix);
    }
   });
  }
  for(const v of views.slice(0,200)){
   const state=v.left.left.getText(sf),key=literal(v.left.right);
   const setter=[...states].find(([,s])=>s===state)?.[0],name=labels.get(setter+'/'+key);
   if(!name||pages.some(p=>p.file===file&&p.key===key&&p.state===state)||pages.length>=200)continue;
   const node=v.right,tag=ts.isJsxSelfClosingElement(node)?node.tagName.getText(sf):null;
   const body=funcs.get(tag)||node;
   if(!ts.isJsxFragment(body)&&!ts.isJsxElement(body)&&!funcs.has(tag))continue;
   const roots=new Set(),handlers=new Map(),actions=new Set(),requests=[],refs=[],links=[];
   if(tag)for(const p of node.attributes.properties){
    const x=p.initializer?.expression;
    if(x&&ts.isIdentifier(x)&&!/^on[A-Z]/.test(p.name?.text||''))refs.push(x.text);
   }
   function visit(n){
    if(ts.isJsxAttribute(n)&&['onClick','onSubmit','onChange'].includes(n.name.text)){
     const id=n.initializer?.expression;
     if(id&&ts.isIdentifier(id)){
      const d=definition(id);
      if(d&&ts.isFunctionLike(d)&&d.body&&d.getSourceFile()===sf&&(d.pos<body.pos||d.end>body.end))roots.add(d);
     }
    }
    if(ts.isJsxElement(n)&&n.openingElement.tagName.getText(sf)==='button'){
     const text=n.children.filter(ts.isJsxText).map(c=>c.text.trim()).join('');
     if(text&&text.length<=48){
      const attr=(el,key)=>el.openingElement.attributes.properties.find(a=>a.name?.text===key)?.initializer;
      let handler=attr(n,'onClick')?.expression;
      if(!handler&&(!attr(n,'type')||attr(n,'type').text==='submit')){
       for(let a=n.parent;a&&a!==body;a=a.parent)if(ts.isJsxElement(a)&&a.openingElement.tagName.getText(sf)==='form'){handler=attr(a,'onSubmit')?.expression;break}
      }
      if(handler&&ts.isIdentifier(handler))handlers.set(handler.text,handlers.has(handler.text)?null:{text,line:line(n)});
      if(actions.size<6)actions.add(text);
     }
    }
    if(!ts.isCallExpression(n))return;
    const fn=n.expression.getText(sf),[x,opt]=n.arguments;
    if(fn===setter&&literal(x))links.push({key:literal(x),line:line(n)});
    if(requests.length>=40)return;
    let owner=n.parent;
    while(owner&&owner!==body&&!ts.isFunctionLike(owner))owner=owner.parent;
    const handlerName=owner?.name?.text||owner?.parent?.name?.text;
    if(!wrappers.has(fn)&&fn!=='fetch'){
     if(!roots.has(owner)||!ts.isIdentifier(n.expression))return;
     const helper=definition(n.expression);
     if(!helper||!ts.isFunctionLike(helper)||!helper.body||helper.getSourceFile().isDeclarationFile)return;
     const source=helper.getSourceFile();
     walk(helper.body,c=>{
      if(!ts.isCallExpression(c)||!ts.isPropertyAccessExpression(c.expression)||c.expression.name.text!=='open')return;
      const ctor=definition(c.expression.expression);
      if(!ctor||!ts.isNewExpression(ctor)||ctor.expression.getText(source)!=='XMLHttpRequest')return;
      const method=literal(c.arguments[0]),url=literal(c.arguments[1]);
      if(method&&/^\/(?!\/)/.test(url)&&requests.length<40)requests.push({handlerName,key:method.toUpperCase()+' '+url.split(/[?#]/)[0],line:source.getLineAndCharacterOfPosition(c.getStart(source)).line+1,origin:source});
     });
     return;
    }
    if(!x)return;
    const verb=opt?.properties?.find(p=>p.name?.text==='method')?.initializer;
    function record(expr,method){
     const path=ts.isTemplateExpression(expr)?expr.head.text+expr.templateSpans.map(s=>'{}'+s.literal.text).join(''):literal(expr);
     if(!method||!path.startsWith('/')||path.startsWith('//')||requests.length>=40)return;
     requests.push({handlerName,key:method.toUpperCase()+' '+(wrappers.get(fn)||'')+path.split(/[?#]/)[0],line:line(n)});
    }
    if(ts.isConditionalExpression(x)&&verb&&ts.isConditionalExpression(verb)){
     if(ts.isIdentifier(x.condition)&&x.condition.getText(sf)===verb.condition.getText(sf)){
      record(x.whenTrue,literal(verb.whenTrue));
      record(x.whenFalse,literal(verb.whenFalse));
     }
    }else record(x,opt?literal(verb):'GET');
   }
   walk(body,visit);
   for(const root of [...roots].slice(0,40))walk(root.body,visit);
   for(const r of requests)r.action=handlers.get(r.handlerName);
   pages.push({name,key,state,file,tag,refs,links,actions:[...actions],requests,entry:line(v),block:span(body)});
  }
 }
 function resolve(){
  return pages.map(p=>{
   const endpoints=p.requests.filter(r=>routes.get(r.key)&&(!r.origin||paths.has(r.origin))).map(({origin,...r})=>({...r,requestFile:paths.get(origin)||p.file,handler:routes.get(r.key)}));
   const id='ui:'+p.file+':'+p.entry;
   const relations=[];
   for(const q of pages){
    if(q===p||q.file!==p.file||q.state!==p.state)continue;
    const jump=p.links.find(l=>l.key===q.key);
    const shared=p.refs.filter(x=>q.refs.includes(x)&&pages.filter(z=>z.file===p.file&&z.refs.includes(x)).length<=3);
    const common=endpoints.find(e=>q.requests.some(r=>r.key===e.key));
    if(jump||p.entry<q.entry&&(common||shared.length))relations.push({target:'ui:'+q.file+':'+q.entry,source:p.file,dest:q.file,line:jump?.line||p.entry,handlerLine:q.entry,kind:jump?'页面跳转':common?'共用接口':'共享输入',why:jump?'打开 '+q.name:common?.key||shared.join('、')});
   }
   return {id,source:'ui',area:p.name,name:p.name,description:[...new Set(endpoints.map(e=>e.action?.text).filter(Boolean))].join(' · ')||p.actions.join(' · ')||p.tag||'页面渲染',files:[...new Set([p.file,...endpoints.flatMap(e=>[e.requestFile,e.handler.file])])],blocks:[p.block,...endpoints.map(e=>e.handler)],entry:p.entry,endpoints,relations};
  });
 }
 return {scan,resolve};
}
