export function percent(done,total){
  if(!done||!total)return undefined;
  return done>=total?100:Math.min(99.9,Math.max(.1,Math.floor(done/total*1000)/10));
}

async function prepare(folder,name,uploadId,report){
  const {files,totalBytes}=folder;
  const header=new TextEncoder().encode(JSON.stringify({name,uploadId,entries:files.map(x=>[x.relativePath,x.file.size])})+'\n');
  if((totalBytes>=262144||files.length>=64)&&header.length<=2097152){
    const compress=typeof CompressionStream==='function'&&totalBytes>=262144;
    let index=0,bytes=0,last=-Infinity;
    const stream=new ReadableStream({
      start(controller){controller.enqueue(header)},
      async pull(controller){
        let end=index,size=0;
        while(end<files.length&&end-index<32&&size<4194304)size+=files[end++].file.size;
        const batch=await Promise.all(files.slice(index,end).map(x=>x.file.arrayBuffer()));
        for(const buffer of batch)controller.enqueue(new Uint8Array(buffer));
        bytes+=size;
        index=end;
        if(performance.now()-last>=50||end===files.length){
          last=performance.now();
          report({phase:'prepare',count:end,loaded:bytes,total:totalBytes,value:percent(end,files.length)});
        }
        if(index===files.length)controller.close();
      }
    });
    const body=await new Response(compress?stream.pipeThrough(new CompressionStream('gzip')):stream).blob();
    return {body,compress};
  }
  const body=new FormData();
  body.append('uploadId',uploadId);
  body.append('name',name);
  for(const {file,relativePath} of files){
    body.append('files',file,file.name);
    body.append('paths',relativePath);
  }
  return {body};
}

export async function uploadFolder(folder,name,id,report){
  const {body,compress}=await prepare(folder,name,id,report);
  return new Promise((resolve,reject)=>{
    const request=new XMLHttpRequest();
    request.open('POST','/api/projects/upload');
    if(body instanceof Blob){
      request.setRequestHeader('Content-Type','application/x-agentsteward');
      if(compress)request.setRequestHeader('Content-Encoding','gzip');
    }
    request.responseType='json';
    request.timeout=600000;
    const start=performance.now();
    let loaded=0,total=body.size;
    report({phase:'send',total});
    request.upload.onprogress=e=>{
      loaded=Math.max(loaded,e.loaded);
      total=e.total||total;
      report({phase:'send',loaded,total,value:percent(loaded,total),speed:loaded*1000/Math.max(1,performance.now()-start)});
    };
    request.upload.onload=()=>report({phase:'ack',loaded:total||loaded,value:100});
    request.onerror=()=>reject(new Error('上传连接中断，请检查网络和项目列表后重试'));
    request.ontimeout=()=>reject(new Error('上传超时，请刷新项目列表确认是否已接收'));
    request.onload=()=>{
      const data=request.response;
      if(request.status>=200&&request.status<300&&data?.project?.id)resolve(data);
      else reject(new Error(data?.error||'上传失败，服务响应码 '+request.status));
    };
    request.send(body);
  });
}
