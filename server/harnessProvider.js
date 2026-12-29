import {execFile} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const cli=fileURLToPath(new URL('../node_modules/@deepseek-ai/dsh/lib/bin.js',import.meta.url));
export async function ask(prompt){
 const dir=await mkdtemp(join(tmpdir(),'steward-'));
 try{
   const raw=await new Promise((resolve,reject)=>{
     const child=execFile(process.execPath,[cli,'--profile','headless','--permission-mode','read-only','--approval-policy','never','-'],
       {cwd:dir,timeout:120000,killSignal:'SIGKILL',maxBuffer:524288,env:{HOME:dir,USERPROFILE:dir,PATH:process.env.PATH,DEEPSEEK_API_KEY:process.env.DEEPSEEK_API_KEY}},
       (err,out)=>err?reject(err):resolve(out));
     child.stdin.on('error',reject);
     child.stdin.end(prompt);
   });
   return raw;
 }finally{await rm(dir,{recursive:true,force:true});}
}
