"""Real upload and provider transport. Local deterministic replies only."""
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from pathlib import Path
import os,json,subprocess,tempfile,time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright
class Provider(BaseHTTPRequestHandler):
 def do_POST(self):
  prompt=json.loads(self.rfile.read(int(self.headers['Content-Length'])))['messages'][0]['content']
  data=json.loads(prompt.split('\n')[-1])
  if '逐条核对入口' in prompt:
   out={'paths':[{'id':0,'purpose':'请求转交扣款函数','evidence':[{'source':0,'line':1,'quote':'()=>pay()'},{'source':1,'line':2,'quote':'return debit()'}]}]}
  elif '逐块阅读' in prompt:
   out={'blocks':[dict(id=b['id'],name='扣款',purpose='转入扣款',quote='return debit()') for b in data['code'] if b['file']=='server.js' and 'return debit()' in ''.join(b['lines'])]}
  elif '归并系统域' in prompt:
   out={'modules':[dict(name='扣款',area='结算服务',ids=[data['blocks'][0]['id']])]}
  else: out={'reviews':[]}
  body=json.dumps({'choices':[{'message':{'content':json.dumps(out)}}]}).encode()
  self.send_response(200);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
with tempfile.TemporaryDirectory() as d,sync_playwright() as pw:
 root=Path(d);demo=root/'demo';demo.mkdir()
 (demo/'server.js').write_text("app.post('/buy',()=>pay());\nfunction pay(){return debit()}\nfunction debit(){return 1}")
 (demo/'screen.jsx').write_text("""function UI(){const [p,setP]=useState('');return <><button onClick={()=>setP('a')}>购买入口</button>{p==='a'&&<div><button onClick={()=>fetch('/buy',{method:'POST'})}>支付</button></div>}</>}""")
 mock=ThreadingHTTPServer(('127.0.0.1',0),Provider);Thread(target=mock.serve_forever,daemon=True).start()
 url='http://127.0.0.1:14644'
 env=dict(os.environ,HOST='127.0.0.1',PORT='14644',CORS_ORIGINS=url,DATA_DIR=str(root/'data'),STEWARD_PROVIDER='chat',STEWARD_CHAT_URL='http://127.0.0.1:'+str(mock.server_port),STEWARD_CHAT_MODEL='fixture',STEWARD_SEND_SOURCE='true',STEWARD_CHAT_TOKEN='')
 proc=subprocess.Popen(['node','server/index.js'],env=env,stdout=subprocess.DEVNULL)
 try:
  for i in range(100):
   try:
    with urlopen(url+'/api/health',timeout=1):break
   except OSError:time.sleep(.15)
  b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
  p=b.new_page(viewport=dict(width=1440,height=960));p.goto(url)
  p.locator('.architecture-landing input[type=file]').set_input_files(str(demo))
  p.get_by_text('结算服务',exact=True).wait_for()
  p.locator('.factcard').filter(has_text='协同解读').filter(has_text='购买入口').click()
  p.locator('.factcard').filter(has_text='POST /buy').filter(has_text='请求转交扣款函数').click()
  p.locator('.factcard').filter(has_text='pay').first.wait_for()
  print('PASS local HTTP fixture, native + semantic views and drill')
  b.close()
 finally:proc.terminate();proc.wait();mock.shutdown()
