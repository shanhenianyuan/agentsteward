import {parentPort} from 'node:worker_threads';
import {buildTypeScriptCallGraph} from './codeIntelligence.js';
parentPort.on('message',async ({root,paths})=>{
  const graph=await buildTypeScriptCallGraph(root,paths,(done,total)=>parentPort.postMessage({done,total}));
  parentPort.postMessage({graph});
});
