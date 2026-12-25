from playwright.sync_api import sync_playwright
import os, tempfile, subprocess, time
from pathlib import Path
from urllib.request import urlopen

with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
 root=Path(temp)
 demo=root/'demo'
 (demo/'api/v1').mkdir(parents=True)
 (demo/'core').mkdir()
 (demo/'api/v1/main.ts').write_text("import {sum} from '../../core/math';export function run(){return sum(1,2)}\n// TODO review")
 (demo/'core/math.ts').write_text("export function sum(a:number,b:number){return a+b}")
 server=subprocess.Popen(['node','server/index.js'],env={**os.environ,'HOST':'127.0.0.1','CORS_ORIGINS':'http://127.0.0.1:14174','PORT':'14174','DATA_DIR':str(root/'data')},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  for _ in range(100):
   time.sleep(.1)
   assert server.poll() is None
   try:
    with urlopen('http://127.0.0.1:14174/api/health',timeout=1): break
   except OSError: pass

  b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
  p=b.new_page(viewport={'width':1440,'height':960})
  p.set_default_timeout(15000)
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  p.on('response',lambda r:print(r.status,r.url) if r.status>=400 else None)
  uploads=[]
  import base64
  for i in range(8):
   (demo/f'data{i}.md').write_bytes(base64.b64encode(os.urandom(128*1024)))
  c=p.context.new_cdp_session(p)
  c.send('Network.enable')
  p.goto('http://127.0.0.1:14174')
  p.wait_for_selector('.architecture-landing')
  c.send('Network.emulateNetworkConditions',dict(offline=False,latency=25,downloadThroughput=-1,uploadThroughput=200000))
  p.evaluate("""window.samples=[];new MutationObserver(()=>{
   let e=document.querySelector('[aria-label="上传进度"]');
   if(e && e.getAttribute('aria-valuetext')?.includes('已发送')) samples.push(+e.getAttribute('aria-valuenow'))
  }).observe(document.body,{subtree:true,attributes:true})""")
  with p.expect_response('**/api/projects/upload') as result:
   p.locator('input[type=file]').set_input_files(str(demo))
  print(result.value.status,result.value.request.headers.get('content-encoding'))
  assert result.value.status==201
  values=p.evaluate('samples')
  print(values)
  assert len(set(x for x in values if 0<x<100))>=3 and values==sorted(values)
  p.wait_for_selector('.code-architecture-page canvas')
  assert not errors,errors
  b.close()
 finally:
  server.terminate()
  server.wait(timeout=10)
