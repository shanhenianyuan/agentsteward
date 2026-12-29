from playwright.sync_api import sync_playwright
import os, tempfile, subprocess, time
from pathlib import Path
from urllib.request import urlopen

with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
 root=Path(temp)
 demo=root/'AgentSteward'
 import shutil
 for d in ('server','src'):shutil.copytree(d,demo/d)
 server=subprocess.Popen(['node','server/index.js'],env={**os.environ,'HOST':'127.0.0.1','CORS_ORIGINS':'http://127.0.0.1:14331','PORT':'14331','DATA_DIR':str(root/'data')},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  for _ in range(100):
   time.sleep(.1)
   assert server.poll() is None
   try:
    with urlopen('http://127.0.0.1:14331/api/health',timeout=1): break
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
  p.goto('http://127.0.0.1:14331')
  try:
   p.wait_for_selector('.architecture-landing')
   if p.locator('.architecture-landing').count():
    p.locator('input[type=file]').set_input_files(str(demo))
   p.wait_for_selector('.code-architecture-page canvas')
   p.locator('.levelbar button').nth(2).click()
   stages=p.evaluate('Array.from(window.stages)')
   print(stages)
   assert len(uploads)==1 and '上传进度' in stages and len(stages)>1
   p.get_by_role('button',name='搜索架构',exact=True).click()
   p.locator('input[aria-label="搜索架构"]').fill('src/upload.js')
   p.keyboard.press('Escape')
   p.locator('.core h2').get_by_text('src/upload.js').wait_for()
   p.locator('.connector').filter(has_text='HTTP').first.click()
   assert '/api/projects/upload' in p.locator('.fn-detail').inner_text()
   p.locator('.fn-detail button').first.click()
   p.get_by_role('button',name='搜索架构',exact=True).click()
   p.locator('input[aria-label="搜索架构"]').fill('')
   p.keyboard.press('Escape')
   p.locator('.step').nth(1).click()
   p.wait_for_timeout(400)
   p.screenshot(path=str(root/'map.png'))
   p.locator('.connector').first.click()
   assert p.locator('.fn-detail pre').count()
   p.locator('.fn-detail button').first.click()
   p.get_by_role("button",name="全局关系图",exact=True).click()
   p.screenshot(path=str(root/'matrix.png'))
   p.locator('.network-scroll td button').first.click()
   assert p.locator('.fn-detail pre').count()
   assert not errors,errors
   print('PASS')
  finally:b.close()
 finally:server.terminate();server.wait()
