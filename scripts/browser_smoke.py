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
  p.on('request',lambda req: uploads.append(req.url) if req.url.endswith('/api/projects/upload') else None)
  p.add_init_script('''window.stages = new Set();
    new MutationObserver(() => {
      const label = document.querySelector('[role=progressbar]')?.getAttribute('aria-label');
      if (label) window.stages.add(label);
    }).observe(document, {subtree:true, childList:true, attributes:true});''')
  p.goto('http://127.0.0.1:14174')
  try:
   p.wait_for_selector('.architecture-landing')
   if p.locator('.architecture-landing').count():
    p.locator('input[type=file]').set_input_files(str(demo))
   p.wait_for_selector('.code-architecture-page canvas')
   p.locator('.levelbar button').nth(2).click()
   stages=p.evaluate('Array.from(window.stages)')
   print(stages)
   assert len(uploads)==1 and '上传进度' in stages and len(stages)>1
   print(p.locator('.code-architecture-layout').inner_text()[:550])
   p.wait_for_timeout(300)
   assert 'run' in p.locator('.logic-map').inner_text()
   assert 'sum' in p.locator('.logic-map').inner_text()
   p.get_by_role("button",name="全局关系图",exact=True).click()
   p.locator(".network-scroll button").first.click()
   p.locator('.open-entry').click()
   p.locator('.entry-rail button').nth(1).click()
   p.locator('.open-entry').click()
   p.get_by_role("button",name="编排流程",exact=True).click()
   p.locator('.editor select').select_option(index=1)
   p.get_by_text('保存流程',exact=True).click()
   assert p.locator('.route .step').count()==1
   p.locator('button:has-text("下钻实现")').first.click()
   p.locator('.fn-detail button').first.click()
   p.get_by_role("button",name="目录图",exact=True).click()
   canvas = p.locator('.master .project-cytoscape-viewport')
   print('master',canvas.bounding_box())
   assert canvas.bounding_box()['width']==1440 and canvas.bounding_box()['height']==960
   assert not p.locator('.sidebar').is_visible()
   p.get_by_label('工程菜单').click()
   assert p.locator('.sidebar').is_visible()
   p.keyboard.press('Escape')
   canvas.evaluate('el=>{window.master=el._cyreg.cy; master.panBy({x:12,y:8})}')
   before=canvas.evaluate('el=>[master.zoom(),master.pan()]')
   for i in range(1,11):
    p.locator('.view-picker').select_option(index=i)
    p.wait_for_timeout(250)
    assert not errors,errors
    assert canvas.evaluate('el=>el._cyreg.cy===master')
    assert before==canvas.evaluate('el=>[master.zoom(),master.pan()]')
    print('dock',p.locator('.dock-scroll').evaluate('el=>[el.clientWidth,el.scrollWidth]'))
    if i==4:
     assert canvas.evaluate('el=>master.nodes().some(n=>n.data("hits")>0)')
   p.locator('.drawer-issue').first.click(timeout=3000)
   p.wait_for_selector('.source-lines mark[data-line="2"]',timeout=3000)
   assert 'TODO' in p.locator('.source-lines mark').inner_text()
   assert canvas.evaluate('el=>master.nodes().filter(n=>n.data("hits")>0).length===1')
   p.locator('.view-picker').select_option('architecture')
   p.locator('.mini-title').click()
   p.wait_for_timeout(300)
   assert before==canvas.evaluate('el=>[master.zoom(),master.pan()]')
   point = canvas.evaluate("el => el._cyreg.cy.nodes().find(n=>n.data('label').startsWith('api')).renderedPosition()")
   canvas.click(position=point)
   p.get_by_role('button',name='目录 v1',exact=True).click(timeout=4000)
   p.get_by_role('button',name='文件 main.ts',exact=True).click(timeout=4000)
   p.get_by_role('button',name='跨文件 sum',exact=True).wait_for(timeout=4000)
   p.get_by_role('button',name='符号 run',exact=True).click()
   p.wait_for_selector('.deep-canvas polyline[marker-end="url(#deep-call)"]',state="attached",timeout=3000)
   p.get_by_role('button',name='跨文件 sum',exact=True).click()
   p.get_by_role('button',name='符号 sum',exact=True).wait_for()
   p.get_by_role("button",name="上一层",exact=True).click()
   p.get_by_role('button',name='符号 run',exact=True).wait_for()
   p.get_by_role("button",name="查看源码",exact=True).click(timeout=2000)
   p.wait_for_function("document.querySelector('.architecture-source-preview pre')?.textContent.includes('sum')")
   assert canvas.evaluate('el=>el._cyreg.cy===master')
   assert not errors,errors
   p.set_viewport_size({'width':960,'height':900})
   p.wait_for_timeout(200)
   p.keyboard.press('Escape')
   assert not p.locator('.studio-dock').is_visible()
   area=p.locator('.deep-canvas').bounding_box()
   assert area['width']==960 and area['height']==900,area
   p.get_by_role("button",name="隐藏总览",exact=True).click()
   assert not canvas.is_visible()
   p.get_by_role("button",name="显示总览",exact=True).click()
   assert canvas.is_visible()
   p.reload()
   p.wait_for_selector('.code-architecture-page canvas')
   p.locator('.levelbar button').nth(2).click()
   print('PASS')
  finally: b.close()
 finally:
  server.terminate()
  server.wait(timeout=10)
