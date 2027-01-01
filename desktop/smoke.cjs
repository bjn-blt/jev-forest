// Test the packaged application, with Python and Node removed from its PATH.
const { _electron: electron, expect: baseExpect } = require('../frontend/node_modules/@playwright/test');
const expect = baseExpect.configure({timeout:15000});
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const executablePath = path.join(root, 'artifacts/desktop/win-unpacked/Jev Forest.exe');
const profile = fs.mkdtempSync(path.join(root, 'artifacts', 'desktop smoke 森林 '));
const env = { ...process.env, JEV_FOREST_PROFILE: profile, PATH: path.join(process.env.SystemRoot, 'System32') };
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS;
const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const report = { executablePath, profile, checks: [] };
let application;
function check(name) { report.checks.push(name); console.log(`PASS ${name}`); }
async function launch() {
  application = await electron.launch({ executablePath, env, cwd: os.tmpdir(), timeout:60000 });
  const page = await application.firstWindow();
  page.setDefaultTimeout(15000);
  return page;
}
async function children() {
  const pid = await application.evaluate(() => process.pid);
  const result = execFileSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `Get-CimInstance Win32_Process -Filter "ParentProcessId = ${pid} AND Name = 'jev-backend.exe'" | Select-Object -ExpandProperty ProcessId`],
    { encoding:'utf8', windowsHide:true }).trim();
  return result ? result.split(/\s+/).map(Number) : [];
}
function alive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
async function verifyStopped(pids) {
  for (let attempt=0; attempt<80 && pids.some(alive); attempt++) await pause(250);
  assert.ok(!pids.some(alive), 'Owned backend processes must stop');
}
async function close() {
  const pids = await children();
  await application.close();
  application = undefined;
  await verifyStopped(pids);
}

(async () => {
  let page = await launch();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await expect(page.getByLabel('ACTIVE FOREST')).toHaveValue('customer-support');
  assert.equal(page.url(), 'jevforest://studio/');
  assert.deepEqual(await page.evaluate(() => ({ require:typeof window.require, process:typeof window.process, secure:isSecureContext })),
    { require:'undefined', process:'undefined', secure:true });
  const preferences = await application.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
  assert.ok(preferences.sandbox && preferences.contextIsolation && preferences.webSecurity && !preferences.nodeIntegration);
  const resources = await application.evaluate(() => process.resourcesPath);
  for (const [original, bundled] of [['LICENSE', 'Jev-Forest-LICENSE.txt'], ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md']]) {
    assert.deepEqual(fs.readFileSync(path.join(resources, bundled)), fs.readFileSync(path.join(root, original)));
  }
  const notices = fs.readdirSync(path.join(resources, 'licenses'), {recursive:true});
  assert.ok(notices.includes('frontend') && notices.includes('python'));
  assert.ok(!notices.some(name => /__pycache__|\.py[co]?$|\.env$/i.test(name)), 'Unexpected code or data in notices');
  assert.match(await page.evaluate(() => getComputedStyle(document.body).fontFamily), /Segoe UI/);
  await page.screenshot({path:path.join(root,'artifacts/desktop-home.png')});
  check('packaged app boots from arbitrary cwd without Python or Node on PATH; renderer sandboxed');

  await page.getByTestId('run-forest').click();
  await expect(page.getByTestId('run-status')).toHaveText('completed');
  await expect(page.getByTestId('aggregate-label')).toHaveText('priority');
  await page.getByTestId('node-risk-screen').click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({path:path.join(root,'artifacts/desktop-forest.png'),fullPage:true,scale:'css',animations:'disabled'});
  await page.getByLabel('ACTIVE FOREST').selectOption('startup-evaluation');
  await page.getByTestId('run-forest').click();
  await expect(page.getByTestId('run-status')).toHaveText('completed');
  await expect(page.getByTestId('aggregate-label')).toHaveText('promising');
  check('both bundled demonstration forests execute through frozen backend');

  await page.getByLabel('ACTIVE FOREST').selectOption('customer-support');
  await page.getByRole('button',{name:'Edit configuration'}).click();
  await page.getByLabel('Forest ID',{exact:true}).fill('desktop-saved');
  await page.getByLabel('Forest name',{exact:true}).fill('Desktop saved forest');
  await page.getByRole('button',{name:'Save forest',exact:true}).click();
  await expect(page.getByLabel('ACTIVE FOREST')).toHaveValue('desktop-saved');
  // Electron owns native downloads; direct the test's Save As to its own profile.
  const exported = path.join(profile,'exported-forest.json');
  await application.evaluate(({session}, savePath) => {
    globalThis.smokeDownload = 'waiting';
    session.defaultSession.once('will-download', (_event, item) => {
      item.setSavePath(savePath);
      item.once('done', (_doneEvent, state) => {globalThis.smokeDownload=state;});
    });
  }, exported);
  await page.getByRole('button',{name:'Export JSON',exact:true}).click({noWaitAfter:true});
  await expect.poll(() => application.evaluate(() => globalThis.smokeDownload)).toBe('completed');
  assert.equal(JSON.parse(fs.readFileSync(exported,'utf8')).id,'desktop-saved');
  check('forest JSON export downloads correctly from the desktop window');
  await page.getByLabel('Forest name',{exact:true}).fill('Draft survives app restart');
  await expect(page.getByText('Unsaved changes',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Back to studio'}).click();
  check('forest save and unsaved draft created in isolated non-ASCII user profile');

  await page.getByRole('button',{name:'Experiments',exact:true}).click();
  await page.getByRole('button',{name:'Start experiment',exact:true}).click();
  await expect(page.getByTestId('experiment-status')).toHaveText('completed',{timeout:30000});
  await expect(page.getByTestId('experiment-progress')).toHaveText('15 / 15 executions');
  check('bundled labeled benchmark finishes all 15 executions');

  await page.screenshot({path:path.join(root,'artifacts/desktop-smoke.png')});
  assert.deepEqual(pageErrors, []);
  await close();
  check('normal window close gracefully stops the owned backend');

  page = await launch();
  await expect(page.getByLabel('ACTIVE FOREST')).toHaveValue('customer-support');
  await page.getByLabel('ACTIVE FOREST').selectOption('desktop-saved');
  await page.getByRole('button',{name:'Edit configuration'}).click();
  await expect(page.getByLabel('Forest name',{exact:true})).toHaveValue('Draft survives app restart');
  await expect(page.getByRole('status')).toContainText('Restored your unsaved draft');
  await page.getByRole('button',{name:'Back to studio'}).click();
  await page.getByRole('button',{name:'Experiments',exact:true}).click();
  await expect(page.getByTestId('experiment-status')).toHaveText('completed');
  check('saved forests, draft text, execution history and experiment reports survive a restart');

  const pids = await children();
  assert.equal(pids.length, 1);
  const second = spawn(executablePath, [], {env,cwd:os.tmpdir(),windowsHide:true,stdio:'ignore'});
  await new Promise((resolve,reject) => {
    const timer = setTimeout(() => {second.kill();reject(new Error('Second instance did not exit'));},15000);
    second.once('exit', () => {clearTimeout(timer);resolve();});
    second.once('error',reject);
  });
  assert.deepEqual(await children(), pids);
  check('second launch focuses existing instance without another backend');

  await page.evaluate(() => { window.open('file:///C:/Windows/win.ini'); window.open('https://example.com'); });
  await pause(300);
  assert.equal(application.windows().length, 1);
  assert.equal(page.url(), 'jevforest://studio/');
  check('unapproved popups cannot open privileged or external content');

  process.kill(pids[0]);
  await expect(page.getByRole('heading',{name:'Local service stopped'})).toBeVisible();
  check('backend failure displays actionable restart guidance');
  await application.close(); application = undefined;

  page = await launch();
  await expect(page.getByLabel('ACTIVE FOREST')).toHaveValue('customer-support');
  const orphanCheck = await children();
  // Playwright's process() can be a cmd.exe wrapper on Windows; kill the actual
  // Electron main process to exercise the backend's retained parent handle.
  const mainPid = await application.evaluate(() => process.pid);
  process.kill(mainPid);
  await verifyStopped(orphanCheck);
  await application.close().catch(()=>{});
  application = undefined;
  check('forced app termination still cleans up backend through parent monitoring');
  report.passed = true;
})().catch(error => {report.passed=false; report.error=error.stack;console.error(error);process.exitCode=1;})
  .finally(async () => {
    if(application) await application.close().catch(()=>{});
    fs.writeFileSync(path.join(root,'artifacts/desktop-smoke.json'),JSON.stringify(report,null,2));
  });
