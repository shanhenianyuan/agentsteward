"""Contract UI test: actual uploaded code, deterministic intercepted model response."""
from playwright.sync_api import sync_playwright
import subprocess, os, tempfile, time
from pathlib import Path
from urllib.request import urlopen
with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
 root=Path(temp)
 demo=root/'demo'
 (demo/'ui').mkdir(parents=True)
 (demo/'core').mkdir()
 (demo/'ui/action.ts').write_text("import { reserve } from '../core/stock';\nexport function submit(n:number){ return reserve(n) }")
 (demo/'core/stock.ts').write_text("export function reserve(n:number){ if(n<=0)throw Error('bad quantity'); return n }")
 server=subprocess.Popen(['node','server/index.js'],env={**os.environ,'HOST':'127.0.0.1','CORS_ORIGINS':'http://127.0.0.1:14382','PORT':'14382','DATA_DIR':str(root/'data')},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  for _ in range(100):
   time.sleep(.1)
   try:
    with urlopen('http://127.0.0.1:14382/api/health',timeout=1): break
   except OSError: pass
  b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
  p=b.new_page(viewport={'width':1440,'height':960})
  p.set_default_timeout(20000)
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  a=dict(id=1,file='ui/action.ts',start=2,end=2,line=2,quote='return reserve(n)',name='请求扣减',purpose='将请求转交库存规则',actor='下单者',input='数量',output='处理结果',rule='转交规则')
  c=dict(id=2,file='core/stock.ts',start=1,end=1,line=1,quote='if(n<=0)',name='校验数量',purpose='拒绝非正数',rule='数量大于零',error='bad quantity')
  features=[dict(id='dsh:a',source='dsh',area='订单处理',name='提交库存请求',description='将数量交给校验',files=[a['file']],blocks=[a],relations=[dict(target='dsh:b',source=a['file'],dest=c['file'],line=2,handlerLine=1,why='转交数量')]),
    dict(id='dsh:b',source='dsh',area='库存规则',name='校验数量',description='拒绝非法数量',files=[c['file']],blocks=[c],relations=[],
    review=dict(reviewed=[2],checks=[dict(title='拒绝非法数量',status='implemented',reason='存在异常分支',evidence=[dict(id=2,file=c['file'],line=1,quote=c['quote'])]),dict(title='实际持久化',status='uncertain',reason='此代码无法证明',evidence=[])],summary='可见校验路径'))]
  response=dict(enabled=True,busy=False,features=features,mapped=2,total=2,skipped=0,reviewFailed=0,journeys=[dict(title='库存请求',steps=[dict(id='dsh:a',action='提交数量'),dict(id='dsh:b',action='校验数量')])])
  p.route('**/architecture-agent',lambda route:route.fulfill(json=response,status=200))
  p.goto('http://127.0.0.1:14382')
  p.wait_for_selector('.architecture-landing')
  p.locator('input[type=file]').set_input_files(str(demo))
  p.get_by_text('库存规则',exact=True).wait_for()
  p.locator('.levelbar button').nth(2).click()
  p.get_by_role('button',name='选择业务流程',exact=True).click()
  p.get_by_label('选择使用流程').wait_for()
  assert '库存请求' in p.get_by_label('选择使用流程').inner_text()
  p.keyboard.press('Escape')
  p.locator('.step').filter(has_text='校验数量').click()
  p.get_by_text('业务语义与具体代码',exact=True).click()
  p.get_by_text('业务语义与代码证据',exact=True).wait_for()
  assert '数量大于零' in p.locator('.semantic-panel').inner_text()
  p.locator('.levelbar button').nth(4).click()
  p.get_by_text('拒绝非法数量',exact=True).wait_for()
  assert '需进一步核验' in p.locator('.assessment').inner_text()
  p.get_by_role("button",name="技术架构",exact=True).click()
  p.locator('.factcard').filter(has_text='core').click()
  p.locator('.factcard').filter(has_text='core/stock.ts').click()
  p.locator('.tech-mapping').get_by_text('校验数量',exact=True).click()
  p.locator('.core h2').get_by_text('校验数量',exact=True).wait_for()
  assert not errors,errors
  print('PASS semantic UI contract and technical mapping')
  b.close()
 finally:
  server.terminate()
  server.wait()
