"""Prepara el paquete de despliegue sin incluir el token del vendedor."""
import io, json, pathlib, tarfile, subprocess
P=pathlib.Path
env=dict(line.split('=',1) for line in P('.env').read_text().splitlines() if '=' in line)
app=P('payments/app.js').read_text(encoding='utf8').replace('__SUPABASE_URL__',env['PUBLIC_SUPABASE_URL']).replace('__SUPABASE_KEY__',env['PUBLIC_SUPABASE_PUBLISHABLE_KEY'])
programs=subprocess.check_output(['node','--input-type=module','-e',"import {levels} from './src/data.ts';console.log(JSON.stringify(levels.map(x=>x[1])))"])
assert len(json.loads(programs))>0
with tarfile.open('.mp-build.tar.gz','w:gz') as tar:
 for name in ['catalog.mjs','database.mjs','infrastructure.test.mjs','Dockerfile','package.json','package-lock.json','orders.mjs','server.mjs','index.html','compose.yaml']:
  tar.add('payments/'+name,arcname=name if name=='compose.yaml' else 'app/'+name)
 tar.add('node_modules/@supabase/supabase-js/dist/umd/supabase.js',arcname='app/supabase.js')
 for name,data in {'app/app.js':app.encode(),'app/programs.json':programs}.items():
  info=tarfile.TarInfo(name);info.size=len(data);info.mode=0o644;tar.addfile(info,io.BytesIO(data))