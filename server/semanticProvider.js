// Only server configuration can select a transport. No repository-controlled endpoints.
export function providerFor(env=process.env,request=globalThis.fetch){
 const type=env.STEWARD_PROVIDER||(env.DSH_ARCHITECTURE==='true'?'harness':'local');
 if(type==='harness'&&(env.STEWARD_SEND_SOURCE??env.DSH_SEND_SOURCE)==='true'&&env.DEEPSEEK_API_KEY)
  return {id:type,ask:async prompt=>(await import('./harnessProvider.js')).ask(prompt)};
 if(type!=='chat'||env.STEWARD_SEND_SOURCE!=='true'||!env.STEWARD_CHAT_MODEL)return null;
 let url;
 try{url=new URL(env.STEWARD_CHAT_URL)}catch{return null}
 if(url.username||url.password||!(url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))return null;
 return {id:type,ask:async prompt=>{
  const headers={'content-type':'application/json'};
  if(env.STEWARD_CHAT_TOKEN)headers.authorization='Bearer '+env.STEWARD_CHAT_TOKEN;
  const response=await request(url,{method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(120000),
   body:JSON.stringify({model:env.STEWARD_CHAT_MODEL,messages:[{role:'user',content:prompt}],stream:false})});
  if(!response.ok)throw Error('semantic provider unavailable');
  let bytes=0;const parts=[];
  for await(const chunk of response.body){
   if((bytes+=chunk.length)>1048576)throw Error('response too large');
   parts.push(chunk);
  }
  const content=JSON.parse(Buffer.concat(parts).toString()).choices?.[0]?.message?.content;
  if(typeof content!=='string')throw Error('invalid response');
  return content;
 }};
}
