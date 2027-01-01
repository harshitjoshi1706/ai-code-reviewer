import os, subprocess, tempfile, time, urllib.request
port=os.getenv('STUDIO_PORT','8000')
with tempfile.TemporaryDirectory() as d:
 env={**os.environ,'DATABASE_URL':'sqlite:///'+d+'/studio.sqlite','STUDIO_URL':'http://127.0.0.1:'+port,'ORIGINS':'http://127.0.0.1:'+port+',http://localhost:'+port}
 log=open(d+'/server.log','w+')
 server=subprocess.Popen(['.venv/bin/python','-m','scripts.browser_server'],env=env,stdout=log,stderr=log)
 try:
  for _ in range(40):
   if server.poll() is not None: raise RuntimeError('Server exited')
   try:
    urllib.request.urlopen('http://127.0.0.1:'+port,timeout=1).close()
    break
   except OSError: time.sleep(.25)
  subprocess.run(['node',os.getenv('BROWSER_SCRIPT','frontend/scripts/collaboration.mjs')],env=env,check=True,timeout=600)
 except Exception:
  log.flush()
  log.seek(0)
  print(log.read()[-6000:])
  raise
 finally:
  server.terminate()
  try: server.wait(timeout=8)
  except subprocess.TimeoutExpired:
   server.kill()
   server.wait()
