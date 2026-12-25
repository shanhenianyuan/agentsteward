export function unpack(body) {
  const end=body.indexOf(10);
  const invalid=()=>{throw new Error('上传清单或文件长度无效')};
  if(end<1 || end>2*1024*1024) invalid();
  let meta;
  try { meta=JSON.parse(body.toString('utf8',0,end)); } catch { invalid(); }
  if(typeof meta?.name!=='string'||typeof meta.uploadId!=='string'||!Array.isArray(meta.entries)||!meta.entries.length||meta.entries.length>2500) invalid();
  let offset=end+1;
  const paths=[];
  const files=meta.entries.map(entry=>{
    if(!Array.isArray(entry)) invalid();
    const [path,size]=entry;
    if(typeof path!=='string'||!path||path.includes('\0')||!Number.isSafeInteger(size)||size<0||size>2097152) invalid();
    paths.push(path);
    const buffer=body.subarray(offset,offset+=size);
    if(buffer.length!==size) invalid();
    return {buffer,size,originalname:path};
  });
  if(offset!==body.length) invalid();
  return {files,body:{paths,name:meta.name,uploadId:meta.uploadId}};
}
