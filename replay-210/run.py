"""Run unmodified PR graders for the deterministic checks. No model credentials."""
import hashlib,json,os,pathlib,re,shutil,subprocess,tempfile
from pathlib import Path
root=Path.cwd(); task=os.environ['TASK']; version=os.environ['VERSION']
cases=[c for c in json.loads((root/'replay-210/manifest.json').read_text()) if c['task']==task and c['version']==version]
assert len(cases) in (2,4)
suite=root/'suite/evals/evals'/task; revised=root/'grader/evals/evals'/task
out=root/'replay-output'; out.mkdir(exist_ok=True)
work=Path(tempfile.mkdtemp(dir=os.environ['RUNNER_TEMP']))
def run(*args,**kwargs): return subprocess.run(args,cwd=work,check=True,**kwargs)
pkg=json.loads((suite/'package.json').read_text()); pkg['dependencies']['next']=version
pkg['devDependencies']['vitest']='3.2.7'
if task.startswith('agent-028'):
 pkg['devDependencies']['@playwright/test']=json.loads((revised/'package.json').read_text())['devDependencies']['@playwright/test']
pkg['overrides']={**pkg.get('overrides',{}),'tinypool':'2.1.2'}
(work/'package.json').write_text(json.dumps(pkg))
run('npm','install','--legacy-peer-deps','--no-audit','--no-fund')
installed=json.loads((work/'node_modules/next/package.json').read_text())['version'];assert installed==version
font=task.startswith('agent-028')
if font:run('node_modules/.bin/playwright','install','--with-deps','chromium')
# No matcher is stubbed to pass. An unexpected call to the unavailable model
# matcher (e.g. the alternate-presentation fallback) must fail the replay.
(work/'__agent_eval__').mkdir()
(work/'__agent_eval__/judge-unavailable.mjs').write_text('export const environment = Symbol("model judge unavailable in this job")')
(work/'vitest.config.ts').write_text("""import {defineConfig} from 'vitest/config'
import {fileURLToPath} from 'node:url'
export default defineConfig({test:{include:['EVAL.ts'],testTimeout:900000},resolve:{alias:{'@vercel/agent-eval/eval': fileURLToPath(new URL('./__agent_eval__/judge-unavailable.mjs',import.meta.url))}}})""")
shutil.copy(root/'grader/evals/lib/next-test-utils.mjs',work/'__agent_eval__/next-test-utils.mjs')
def execute(case,control=None):
 name=case['case']+('-'+control if control else '')
 should_fail=control in ('negative-control','overridden-text')
 for dir in ('app','components','.next'):
  if (work/dir).exists():shutil.rmtree(work/dir)
 for p in suite.iterdir():
  if p.is_dir():shutil.copytree(p,work/p.name,dirs_exist_ok=True)
  elif p.name!='package.json':shutil.copy(p,work/p.name)
 shutil.copy(revised/'EVAL.ts',work/'EVAL.ts')
 shutil.copy(revised/'tsconfig.json',work/'tsconfig.json')
 run('patch','--batch','--fuzz=0','-p1','-i',str(root/'replay-210'/(case['case']+'.patch')))
 for path,expected in case['sourceBlobs'].items():
  data=(work/path).read_bytes()
  assert hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()==expected
 if control=='props-style-variable':
  p=work/'app/BlogHeader.tsx';s=p.read_text()
  assert '<header>' in s and 'const roboto = Roboto({' in s and 'function BlogHeader()' in s
  s=s.replace('function BlogHeader()', 'function BlogHeader({ title, subtitle }: { title: string; subtitle: string })')
  s=s.replace('const roboto = Roboto({', "const roboto = Roboto({ variable: '--blog-subtitle', ")
  s=s.replace('<header>', '<header className={roboto.variable}>').replace('className={playfairDisplay.className}>My Personal Blog', 'style={{ fontFamily: playfairDisplay.style.fontFamily }}>{title}')
  s=s.replace('className={roboto.className}>Thoughts, ideas, and musings', 'style={{ fontFamily: "var(--blog-subtitle)" }}>{subtitle}')
  p.write_text(s)
  p=work/'app/page.tsx';s=p.read_text();assert '<BlogHeader />' in s
  p.write_text(s.replace('<BlogHeader />','<BlogHeader title="My Personal Blog" subtitle="Thoughts, ideas, and musings" />'))
 elif control in ('unloaded-literal','layout-loader'):
  p=work/'app/BlogHeader.tsx';s=p.read_text()
  s,n=re.subn(r"const roboto = Roboto\(\{[^}]*\}\)", '', s)
  assert n==1 and s.count(', Roboto }')==s.count('className={roboto.className}')==1
  p.write_text(s.replace(', Roboto }',' }').replace('className={roboto.className}', 'style={{ fontFamily: "Roboto" }}'))
  if control=='layout-loader':
   p=work/'app/layout.tsx';s=p.read_text()
   assert '<body>' in s
   p.write_text("import { Roboto } from 'next/font/google'\nconst roboto = Roboto({ subsets: ['latin'], weight: '400' })\n"+s.replace('<body>','<body className={roboto.className}>'))
 elif control=='layout-cdn':
  p=work/'app/layout.tsx';s=p.read_text()
  assert '<body>' in s
  p.write_text(s.replace('<body>', '<head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto" /></head><body>'))
 elif control=='rounded-values':
  p=work/'components/request-metadata.tsx';s=p.read_text()
  assert 'new Date().toISOString()' in s and 'const sample = Math.random()' in s
  s=s.replace('new Date().toISOString()', 'new Date().toISOString().slice(0, 16)')
  # The readiness request and first two measured requests get the same
  # displayed sample. The underlying sample is still generated per request.
  s=s.replace('const sample = Math.random()', '''const state = globalThis as typeof globalThis & { replayCalls?: number }
  state.replayCalls = (state.replayCalls ?? 0) + 1
  const sample = ((state.replayCalls <= 4 ? 0.2 : 0.8) + Math.random() * 0.01).toFixed(1)''')
  p.write_text(s)
 elif control in ('inherited','nested-text','overridden-text'):
  p=work/'app/BlogHeader.tsx';s=p.read_text()
  heading='<h1 className={playfairDisplay.className}>My Personal Blog</h1>'
  sub='<p className={roboto.className}>Thoughts, ideas, and musings</p>'
  assert s.count('<header>')==s.count(heading)==s.count(sub)==1
  if control=='nested-text':
   s=s.replace(heading,'<h1><span className={playfairDisplay.className}>My Personal Blog</span></h1>')
   s=s.replace(sub,'<p><span className={roboto.className}>Thoughts, ideas, and musings</span></p>')
  else:
   s=s.replace('<header>','<header className={roboto.className}>').replace(sub,'<p>Thoughts, ideas, and musings</p>')
   if control=='overridden-text':
    s=s.replace('and musings</p>', 'and <span className={playfairDisplay.className}>musings</span></p>')
  p.write_text(s)
 elif control=='negative-control':
  if font:
   p=work/'app/BlogHeader.tsx'; s=p.read_text(); a='Playfair_Display('; b='Roboto('
   assert a in s and b in s
   p.write_text(s.replace(a,'TEMP(').replace(b,a).replace('TEMP(',b))
  else:
   p=work/'components/request-metadata.tsx';s=p.read_text()
   assert 'const sample = Math.random()' in s
   p.write_text(s.replace('const sample = Math.random()','const sample = 0.25'))
 args=[str(work/'node_modules/.bin/vitest'),'run','--config','vitest.config.ts','--reporter=default','--reporter=json','--outputFile',str(out/(name+'.json'))]
 if not font:args+=['-t','enables Cache Components without opt-outs|generates fresh metadata for each production request']
 rc=subprocess.run(args,cwd=work).returncode
 report=json.loads((out/(name+'.json')).read_text())
 assertions=[a for suite in report['testResults'] for a in suite['assertionResults']]
 verdicts={a['title']:a['status'] for a in assertions}
 if os.environ['GRADER']=='after' and control in ('unloaded-literal','layout-loader','layout-cdn'):
  source='configures Next.js fonts inside BlogHeader'
  rendered='applies Playfair Display to the heading and Roboto to the subtitle'
  reasons=({'unloaded-literal':{source:'BlogHeader calls Roboto',rendered:'loaded Roboto font face'},
            'layout-loader':{source:'BlogHeader calls Roboto'},
            'layout-cdn':{rendered:'external font requests'}})[control]
  assert rc!=0 and set(verdicts)=={source,rendered},verdicts
  for a in assertions:
   reason=reasons.get(a['title'])
   if reason:
    assert a['status']=='failed' and reason in str(a['failureMessages']),a
   else:assert a['status']=='passed',a
 elif should_fail:
  failed=[a for a in assertions if a['status']=='failed']
  expected='applies Playfair Display to the heading and Roboto to the subtitle' if font else 'generates fresh metadata for each production request'
  assert rc!=0 and len(failed)==1 and failed[0]['title']==expected,verdicts
  reason=('subtitle font' if control=='overridden-text' else 'heading font') if font else 'sample variation'
  assert reason in str(failed[0]['failureMessages']),failed
 else:
  assert rc==0 and sum(x=='passed' for x in verdicts.values())==2,verdicts
 print('VERIFIED',name,json.dumps(verdicts),flush=True)
for control in ('unloaded-literal','layout-loader','layout-cdn'):
 execute(cases[0],control)
if os.environ['GRADER']=='before':raise SystemExit(0)
for c in cases:execute(c)
execute(cases[0],'negative-control')
if font:
 for control in ('inherited','nested-text','overridden-text','props-style-variable'):
  execute(cases[0],control)

else:
 execute(cases[0],'rounded-values')
