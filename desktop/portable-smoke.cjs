// The NSIS portable wrapper does not forward stderr for Electron's inspector.
// Attach to its Chromium endpoint instead, testing the actual single-file app.
const { chromium, expect: baseExpect } = require('../frontend/node_modules/@playwright/test');
const expect = baseExpect.configure({timeout:15000});
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const root = path.resolve(__dirname,'..');
const work = fs.mkdtempSync(path.join(root,'artifacts','portable 森林 '));
const { version } = require('./package.json');
const source = path.join(root, `artifacts/desktop/Jev-Forest-${version}-Windows-x64.exe`);
const executable = path.join(work,'Jev Forest.exe');
fs.copyFileSync(source,executable);
const profile = path.join(work,'profile');
const env = {...process.env,JEV_FOREST_PROFILE:profile,PATH:path.join(process.env.SystemRoot,'System32')};
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS;
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
const report = {source,executable,profile,checks:[]};
let wrapper, browser;
let wrapperExit;
function check(name) {report.checks.push(name);console.log(`PASS ${name}`);}
async function launch() {
  wrapper=spawn(executable,['--remote-debugging-port=0'],{env,cwd:os.tmpdir(),windowsHide:true,stdio:'ignore'});
  wrapperExit=new Promise((resolve,reject)=>{wrapper.once('exit',resolve);wrapper.once('error',reject);});
  for(let i=0;i<200;i++) {
    if(wrapper.exitCode!==null) throw new Error(`Portable wrapper exited: ${wrapper.exitCode}`);
    try {
      const [port] = fs.readFileSync(path.join(profile,'browser/DevToolsActivePort'),'utf8').split(/\r?\n/);
      if(!/^\d+$/.test(port)) throw new Error('Not ready');
      browser=await chromium.connectOverCDP(`http://127.0.0.1:${port}`,{timeout:750,noDefaults:true});
      const pages = browser.contexts()[0].pages();
      if(pages.length) return pages[0];
      await browser.close();browser=undefined;
    } catch { /* The old endpoint may briefly remain during a restart. */ }
    await pause(250);
  }
  throw new Error('Portable application did not expose its test window');
}
function backendPids() {
  return execFileSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command',
      `Get-CimInstance Win32_Process -Filter "Name = 'jev-backend.exe'" | Where-Object {$_.CommandLine.Contains('${profile.replaceAll("'","''")}')} | Select-Object -ExpandProperty ProcessId`],
    {encoding:'utf8',windowsHide:true}).trim().split(/\s+/).filter(Boolean).map(Number);
}
function alive(pid) {try{process.kill(pid,0);return true;}catch{return false;}}
async function close(page) {
  const pids=backendPids();
  assert.equal(pids.length,1,'Portable app must own exactly one isolated backend');
  await page.close();
  await Promise.race([wrapperExit,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Portable wrapper failed to close')),20000).unref())]);
  await browser.close().catch(()=>{});browser=undefined;
  for(let i=0;i<80 && pids.some(alive);i++)await pause(250);
  assert.ok(!pids.some(alive),'Portable backend must exit after closing its window');
  wrapper=undefined;
}

(async()=>{
  let page=await launch();
  await expect(page.getByLabel('ACTIVE FOREST')).toHaveValue('customer-support');
  assert.equal(page.url(),'jevforest://studio/');
  check('single-file executable launches after relocation to a path with spaces and Unicode, without Python or Node on PATH');
  await page.getByTestId('run-forest').click();
  await expect(page.getByTestId('run-status')).toHaveText('completed');
  await expect(page.getByTestId('aggregate-label')).toHaveText('priority');
  await page.getByLabel('ACTIVE FOREST').selectOption('startup-evaluation');
  await page.getByTestId('run-forest').click();
  await expect(page.getByTestId('run-status')).toHaveText('completed');
  await expect(page.getByTestId('aggregate-label')).toHaveText('promising');
  check('both demonstrations execute in the actual portable application');
  await page.getByRole('button',{name:'Edit configuration'}).click();
  await page.getByLabel('Forest ID',{exact:true}).fill('portable-saved');
  await page.getByLabel('Forest name',{exact:true}).fill('Portable saved forest');
  await page.getByRole('button',{name:'Save forest',exact:true}).click();
  await expect(page.getByLabel('ACTIVE FOREST')).toHaveValue('portable-saved');
  await page.getByLabel('Forest name',{exact:true}).fill('Portable draft survives');
  await expect(page.getByText('Unsaved changes',{exact:true})).toBeVisible();
  await close(page);
  check('portable window close stops its backend and wrapper');
  page=await launch();
  await expect(page.getByLabel('ACTIVE FOREST')).toHaveValue('customer-support');
  await page.getByLabel('ACTIVE FOREST').selectOption('portable-saved');
  await page.getByRole('button',{name:'Edit configuration'}).click();
  await expect(page.getByLabel('Forest name',{exact:true})).toHaveValue('Portable draft survives');
  await expect(page.getByRole('status')).toContainText('Restored your unsaved draft');
  await close(page);
  check('saved forests and unsaved drafts survive portable extraction and relaunch');
  report.passed=true;
})().catch(error=>{console.error(error);report.passed=false;report.error=error.stack;process.exitCode=1;})
  .finally(async()=>{
    if(browser){for(const page of browser.contexts()[0].pages())await page.close().catch(()=>{});await browser.close().catch(()=>{});}
    if(wrapper && wrapper.exitCode===null) {
      // Terminate only this test's known wrapper process tree after an error.
      execFileSync(path.join(process.env.SystemRoot,'System32/taskkill.exe'),['/PID',String(wrapper.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
    }
    fs.writeFileSync(path.join(root,'artifacts/desktop-portable-smoke.json'),JSON.stringify(report,null,2));
  });
