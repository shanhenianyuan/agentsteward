// Collect literal same-origin routes while visiting the existing TS AST.
// No guessed base URL, computed option, dynamic path, or runtime success claims.
export function httpMap(ts){
 const handlers=new Map(),requests=[];
 function collect(node,file,line){
   const literal=x=>x&&ts.isStringLiteralLike(x)?x.text:null;
   const expr=node.expression;
   const [first,second]=node.arguments;
   const fn=ts.isIdentifier(expr)?expr.text:ts.isPropertyAccessExpression(expr)&&ts.isIdentifier(expr.expression)?expr.expression.text+'.'+expr.name.text:'';
   let method,path,server=false;
   if(fn==='fetch'||fn==='window.fetch'){
     path=literal(first);method='GET';
     if(second){
       if(!ts.isObjectLiteralExpression(second))return;
       for(const p of second.properties){
         if(!p.name||ts.isComputedPropertyName(p.name))return;
         if(p.name.text==='method')method=literal(p.initializer);
       }
     }
   }else if(/^[\w$]+\.open$/.test(fn)){
     method=literal(first);path=literal(second);
   }else if(/^(app|router|axios)\.(get|post|put|patch|delete|head|options)$/.test(fn)){
     method=fn.split('.')[1];path=literal(first);
     server=!fn.startsWith('axios.');
     if(server&&!second)return;
   }else return;
   if(!method||!path||!/^\/(?!\/)/.test(path))return;
   path=path.split(/[?#]/)[0];
   if(!/^\/[\w./%-]*$/.test(path))return;
   const key=method.toUpperCase()+' '+path;
   if(server) handlers.set(key,handlers.has(key)?null:{file,line});
   else if(requests.length<8000)requests.push({key,file,line});
 }
 function resolve(){
   return requests.flatMap(({key,file,line})=>{
     const h=handlers.get(key);
     return h&&h.file!==file?[{source:file,target:h.file,request:key,line,handlerLine:h.line}]:[];
   });
 }
 return {collect,resolve};
}
