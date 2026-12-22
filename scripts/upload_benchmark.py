import httpx, subprocess, time, os, tempfile
requests=httpx.Client(trust_env=False, timeout=30)
with tempfile.TemporaryDirectory() as d:
 s=subprocess.Popen(['node','server/index.js'],env={**os.environ,'DATA_DIR':d,'PORT':'14210','HOST':'127.0.0.1'},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  time.sleep(1)
  url='http://127.0.0.1:14210/api/projects/'
  for n in [500,500,500]:
   files=[('name',(None,'sample'))]
   for i in range(n):
    files.extend([('files',('a.ts',f'export const a{i} = {i};')),('paths',(None,f'm{i%10}/a{i}.ts'))])
   t=time.monotonic()
   r=requests.post(url+'upload',files=files).json()
   a=time.monotonic()
   deadline=time.monotonic()+60
   while True:
    if time.monotonic()>deadline: raise TimeoutError("index timeout")
    state=requests.get(url+r['project']['id']+'/index-status').json()
    if state['status']=='ready':break
    assert state['status']!='failed',state
    time.sleep(.015)
   print(round(1000*(a-t)),round(1000*(time.monotonic()-t)))
 finally:s.terminate();s.wait()
