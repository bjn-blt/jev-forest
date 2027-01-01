// A packaging gate: exercise the frozen Python runtime before building Electron.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { readyMessage } = require('./policy.cjs');

const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'artifacts'), {recursive:true});
const work = fs.mkdtempSync(path.join(root, 'artifacts', 'frozen-check-'));
const assets = path.join(work, 'assets');
fs.cpSync(path.join(root,'frontend/out'), path.join(assets,'frontend'), {recursive:true});
fs.cpSync(path.join(root,'examples'), path.join(assets,'examples'), {recursive:true});
const env = {...process.env, PATH:path.join(process.env.SystemRoot || 'C:\\Windows','System32'), PYINSTALLER_RESET_ENVIRONMENT:'1'};
for (const key of Object.keys(env)) if (/^(JEV_|PYTHON)/i.test(key) || key === 'TYPESAFE_API_KEY') delete env[key];
const child = spawn(path.join(__dirname,'build/backend/jev-backend/jev-backend.exe'), [
  '--data-dir',path.join(work,'data'), '--assets-dir',assets, '--parent-pid',String(process.pid),
], {cwd:work,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
const exited = new Promise(resolve => child.once('exit', code => resolve(code)));
child.stderr.resume();
child.stdin.on('error',()=>{});
const lines = readline.createInterface({input:child.stdout});
const timer = setTimeout(()=>{child.kill();},30000);
let origin;
(async()=>{
  const ready = await new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('exit',()=>reject(new Error('Frozen backend exited before readiness')));
    lines.on('line',line=>{const value=readyMessage(line);if(value)resolve(value);});
  });
  origin=ready.url;
  const home = await fetch(`${origin}/`);
  assert.equal(home.status,200,'Frozen application must serve the home screen');
  const html = await home.text();
  assert.ok(html.includes('Jev Forest'));
  const script = html.match(/<script[^>]+src="([^"]+)"/);
  assert.ok(script,'Exported page has its JavaScript assets');
  assert.equal((await fetch(origin+script[1])).status,200);
  const health = await (await fetch(`${origin}/api/health`)).json();
  assert.equal(health.service,'jev-forest');
  assert.equal(health.jev_available,false,'No developer credential may leak into the package test');
  assert.equal((await fetch(`${origin}/api/missing`)).status,404);
  const run = await (await fetch(`${origin}/api/executions`,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({forest_id:'customer-support',input:{message:'invoice'},options:{mock_latency_ms:0}})})).json();
  let result;
  for(let i=0;i<100;i++) {
    result = await (await fetch(`${origin}/api/executions/${run.id}`)).json();
    if(result.status==='completed') break;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.equal(result.status,'completed');
  assert.equal(result.aggregate.label,'billing');
  child.stdin.end('shutdown\n');
  assert.equal(await exited,0);
  await assert.rejects(fetch(`${origin}/api/health`));
  console.log('PASS frozen backend serves home/assets/API, executes mock inference, and shuts down without Python/Node on PATH');
})().catch(error=>{console.error(error);process.exitCode=1;child.kill();})
  .finally(()=>{clearTimeout(timer);lines.close();});
