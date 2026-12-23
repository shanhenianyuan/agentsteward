import {Worker} from 'node:worker_threads';
import {buildTypeScriptCallGraph} from './codeIntelligence.js';

let worker, queue=Promise.resolve();
export function warmGraph(){
  if(worker)return worker;
  const w=new Worker(new URL('./graphWorker.js',import.meta.url));
  w.on('error',()=>{if(worker===w)worker=null;});
  w.on('exit',()=>{if(worker===w)worker=null;});
  worker=w;
  w.unref();
  return w;
}
export function scheduleGraph(root,paths,report){
  if(!paths.some(p=>/\.[cm]?[jt]sx?$/i.test(p)))return buildTypeScriptCallGraph(root,paths);
  const work=queue.then(()=>new Promise((resolve,reject)=>{
    const w=warmGraph();
    w.ref();
    function finish(){
      w.off('message',receive);w.off('exit',lost);w.unref();
    }
    function lost(){finish();reject(new Error('调用分析进程已退出'));}
    function receive({graph,done,total}){
      if(graph){finish();resolve(graph);}
      else report(done,total);
    }
    w.once('exit',lost);w.on('message',receive);w.postMessage({root,paths});
  }));
  queue=work.catch(()=>{});
  return work;
}
