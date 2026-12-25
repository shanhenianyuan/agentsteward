from playwright.sync_api import sync_playwright
import os, tempfile, subprocess, time
from pathlib import Path
from urllib.request import urlopen

with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
 root=Path(temp)
 demo=root/'AgentSteward'
 import shutil
 for d in ('server','src'):shutil.copytree(d,demo/d)
 server=subprocess.Popen(['node','server/index.js'],env={**os.environ,'HOST':'127.0.0.1','CORS_ORIGINS':'http://127.0.0.1:14608','PORT':'14608','DATA_DIR':str(root/'data')},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  for _ in range(100):
   time.sleep(.1)
   assert server.poll() is None
   try:
    with urlopen('http://127.0.0.1:14608/api/health',timeout=1): break
   except OSError: pass

  b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
  p=b.new_page(viewport={'width':1440,'height':960})
  p.set_default_timeout(15000)
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  p.on('response',lambda r:print(r.status,r.url) if r.status>=400 else None)
  uploads=[]
  p.on('request',lambda req: uploads.append(req.url) if req.url.endswith('/api/projects/upload') else None)
  p.add_init_script('''window.stages = new Set();
    new MutationObserver(() => {
      const label = document.querySelector('[role=progressbar]')?.getAttribute('aria-label');
      if (label) window.stages.add(label);
    }).observe(document, {subtree:true, childList:true, attributes:true});''')
  p.goto('http://127.0.0.1:14608')
  try:
   p.wait_for_selector('.architecture-landing')
   if p.locator('.architecture-landing').count():
    p.locator('input[type=file]').set_input_files(str(demo))
   p.wait_for_selector('.code-architecture-page canvas')
   for i in range(5):
    if i in [1,2]:p.locator('.factcard').first.click()
    elif i:p.locator('.levelbar button').nth(i).click()
    p.wait_for_selector(['.factcard','.factcard','.core','.deepfacts','.deepfacts'][i])
    p.wait_for_timeout(500)
    p.screenshot(path=str(root/f'L{i+1}.png'))
    print(i,errors,flush=True)
   assert not errors
  finally:b.close()
 finally:server.terminate();server.wait()
