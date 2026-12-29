"""Real upload, full-bleed architecture, keyboard-accessible controls, desktop and narrow viewport."""
from playwright.sync_api import sync_playwright
import os, tempfile, subprocess, time, shutil
from pathlib import Path
from urllib.request import urlopen
with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
 root=Path(temp)
 demo=root/'AgentSteward'
 for d in ('server','src'):shutil.copytree(Path(os.environ.get('REPLAY_ROOT','.'))/d,demo/d)
 server=subprocess.Popen(['node','server/index.js'],env={**os.environ,'HOST':'127.0.0.1','PORT':'14639','DATA_DIR':str(root/'data')},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  for _ in range(100):
   try:
    with urlopen('http://127.0.0.1:14639/api/health',timeout=1): break
   except OSError: time.sleep(.1)
  b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
  p=b.new_page(viewport={'width':1440,'height':960})
  p.set_default_timeout(60000)
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  p.goto('http://127.0.0.1:14639')
  p.wait_for_selector('.architecture-landing')
  p.locator('.architecture-landing input[type=file]').set_input_files(str(demo))
  p.wait_for_selector('.factcard')
  p.wait_for_timeout(700)
  def full(w,h):
   bounds=p.locator('.factstage .react-flow').bounding_box()
   assert bounds==dict(x=0,y=0,width=w,height=h),bounds
   assert not p.locator('.sidebar').is_visible()
  full(1440,960)
  p.get_by_role('button',name='定位模块',exact=True).click()
  p.locator('input[placeholder="定位模块"]:visible').fill('server')
  p.wait_for_timeout(500)
  p.locator('input[placeholder="定位模块"]:visible').fill('')
  p.keyboard.press('Escape')
  assert not p.locator('.factbar details[open]').count()
  p.wait_for_selector('.factcard')
  p.wait_for_timeout(500)
  p.mouse.move(500,55)
  assert p.locator('.factcard').filter(has_text='任务计划').count()==1
  print(p.locator('.factcard').all_inner_texts(),flush=True)
  if os.getenv('CANVAS_SHOT'):p.screenshot(path=os.environ['CANVAS_SHOT'])
  p.locator(".factcard").filter(has_text="任务计划").first.click()
  p.wait_for_selector(".factcard:has-text('服务端处理')")
  p.wait_for_timeout(400)
  if os.getenv("ENTRY_SHOT"):p.screenshot(path=os.environ["ENTRY_SHOT"])
  p.locator('.factcard').filter(has_text='/api/tasks/intake').first.click()
  p.locator('.factcard').filter(has_text='TaskPlanner.intake').first.wait_for()
  p.locator('.factcard').filter(has_text='TaskPlanner.intake').first.click()
  p.wait_for_selector(".factcard:has-text('静态调用')")
  p.mouse.move(520,50)
  p.wait_for_timeout(750)
  bounds=p.locator('.factcard').evaluate_all('els=>els.map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})')
  print('bounds',bounds,flush=True)
  if os.getenv('LOGIC_SHOT'):p.screenshot(path=os.environ['LOGIC_SHOT'])
  assert min(r[2] for r in bounds)>220
  assert len(set(round(r[0]) for r in bounds))==3
  p.get_by_role('button',name='返回上层实现').click()
  p.locator('.factcard').filter(has_text='/api/tasks/intake').first.wait_for()
  p.get_by_role('button',name='返回上层实现').click()
  p.locator('.factcard').filter(has_text='服务端处理').first.wait_for()
  p.get_by_role('button',name='技术架构',exact=True).click()
  p.wait_for_selector('.factcard')
  p.wait_for_timeout(500)
  full(1440,960)
  if os.getenv('TECH_SHOT'):p.screenshot(path=os.environ['TECH_SHOT'])
  p.locator('.factcard').filter(has=p.get_by_text('server',exact=True)).click()
  p.wait_for_timeout(900)
  p.wait_for_selector('.factcard')
  rects=p.locator('.factcard').evaluate_all('els=>els.map(el=>{const r=el.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]})')
  assert all(x>=50 and y>=50 and r<=1390 and b<=910 for x,y,r,b in rects),rects
  if os.getenv('DETAIL_SHOT'):p.screenshot(path=os.environ['DETAIL_SHOT'])
  p.set_viewport_size({'width':390,'height':844})
  p.wait_for_timeout(500)
  full(390,844)
  p.get_by_role('button',name='架构分析状态',exact=True).click()
  assert p.locator('.levelbar details[open] .canvas-popover-body').is_visible()
  p.keyboard.press('Escape')
  assert not p.locator('.levelbar details[open]').count()
  assert not errors,errors
  print('PASS: 1440×960 and 390×844 full-bleed canvas; search, keyboard dismissal, technical view, analysis status')
  b.close()
 finally:server.terminate();server.wait()
