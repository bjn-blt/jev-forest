const { app, BrowserWindow, Menu, dialog, net, protocol, session, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { ORIGIN, isInternal, readyMessage, csp, readBody } = require('./policy.cjs');

app.setName('Jev Forest');
const profile = process.env.JEV_FOREST_PROFILE;
if (profile && !path.isAbsolute(profile)) throw new Error('JEV_FOREST_PROFILE must be absolute');
const userData = profile || path.join(app.getPath('appData'), 'Jev Forest');
fs.mkdirSync(path.join(userData, 'browser'), { recursive: true });
app.setPath('userData', userData);
app.setPath('sessionData', path.join(userData, 'browser'));
protocol.registerSchemesAsPrivileged([{ scheme: 'jevforest', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true,
} }]);

let window, backend, backendOrigin, quitting = false;
const library = path.join(userData, 'library');
const resources = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '../artifacts/desktop/win-unpacked/resources');
const backendExe = app.isPackaged
  ? path.join(resources, 'backend', 'jev-backend.exe')
  : path.join(__dirname, 'build', 'backend', 'jev-backend', 'jev-backend.exe');
const assets = path.join(resources, 'assets');

function startBackend() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, PYINSTALLER_RESET_ENVIRONMENT: '1' };
    for (const key of Object.keys(env)) {
      if (/^(JEV_|PYTHON)/i.test(key) || key === 'TYPESAFE_API_KEY') delete env[key];
    }
    backend = spawn(backendExe, ['--data-dir', library, '--assets-dir', assets,
      '--parent-pid', String(process.pid)], {
      cwd: userData, env, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let ready = false;
    const timer = setTimeout(() => reject(new Error('Local service startup timed out')), 60000);
    backend.stdin.on('error', () => {});
    // Drain logs without writing requests, input, or credentials to disk.
    backend.stderr.on('data', () => {});
    backend.once('error', () => { clearTimeout(timer); reject(new Error('Local service could not start')); });
    const lines = readline.createInterface({ input: backend.stdout });
    lines.on('line', (line) => {
      const value = readyMessage(line);
      if (!ready && value) {
        ready = true;
        clearTimeout(timer);
        backendOrigin = value.url;
        resolve();
      }
    });
    backend.once('exit', () => {
      clearTimeout(timer);
      lines.close();
      if (!ready) reject(new Error('Local service exited during startup'));
      else if (!quitting) showFailure();
    });
  });
}

async function stopBackend() {
  if (!backend || backend.exitCode !== null || backend.signalCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => { backend.kill(); }, 18000);
    backend.once('exit', () => { clearTimeout(timer); resolve(); });
    backend.stdin.end('shutdown\n');
  });
}

function restart() {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  app.relaunch(portable ? { execPath: portable, args: [] } : undefined);
  app.quit();
}

async function showFailure() {
  if (!window || window.isDestroyed()) return;
  await window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
    '<html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"></head>' +
    '<body style="font:18px system-ui;background:#101914;color:#e0ebdf;padding:64px"><h1>Local service stopped</h1>' +
    '<p>Your saved forests and history are kept safely in your data folder.</p>' +
    '<p>Choose <b>Application → Restart Jev Forest</b> to reconnect.</p></body></html>'
  ));
}

function openLink(value) {
  if (!backendOrigin || !isInternal(value)) return;
  const url = new URL(value);
  if (url.pathname === '/docs' && !url.search && !url.hash) {
    void shell.openExternal(`${backendOrigin}/docs`);
  }
}

async function proxy(request) {
  if (!isInternal(request.url) || (request.initiatorOrigin && request.initiatorOrigin !== ORIGIN)) {
    return new Response('Forbidden', { status: 403 });
  }
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  for (const name of ['host', 'origin', 'referer', 'connection', 'cookie', 'authorization']) headers.delete(name);
  try {
    const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await readBody(request);
    const response = await net.fetch(`${backendOrigin}${url.pathname}${url.search}`, {
      method: request.method, headers,
      body,
      redirect: 'error',
    });
    const resultHeaders = new Headers(response.headers);
    resultHeaders.delete('content-length');
    resultHeaders.delete('content-encoding');
    resultHeaders.set('X-Content-Type-Options', 'nosniff');
    resultHeaders.set('Referrer-Policy', 'no-referrer');
    resultHeaders.set('X-Frame-Options', 'DENY');
    if ((response.headers.get('content-type') || '').includes('text/html')) {
      const html = await response.text();
      resultHeaders.set('Content-Security-Policy', csp(html));
      return new Response(html, { status: response.status, headers: resultHeaders });
    }
    return new Response(response.body, { status: response.status, headers: resultHeaders });
  } catch (error) {
    if (error.code === 'BODY_TOO_LARGE') return Response.json({error:{message:'Request exceeds the 256 KiB limit'}}, {status:413});
    return new Response('Local service unavailable. Restart Jev Forest from the Application menu.', { status: 503 });
  }
}

function configureProvider() {
  const editor = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'notepad.exe'),
    [path.join(library, '.env')], {shell:false, detached:true, stdio:'ignore'});
  editor.once('error', () => dialog.showErrorBox('Could not open settings', `Open ${path.join(library, '.env')} in a text editor, then restart Jev Forest.`));
  editor.unref();
}

async function launch() {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  protocol.handle('jevforest', proxy);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Application', submenu: [
      { label: 'Open data folder', click: () => void shell.openPath(library) },
      { label: 'Configure Jev API key…', click: configureProvider },
      { label: 'Restart Jev Forest', click: restart }, { type: 'separator' }, { role: 'quit' },
    ] },
    { label: 'Edit', submenu: [{role:'undo'}, {role:'redo'}, {type:'separator'}, {role:'cut'}, {role:'copy'}, {role:'paste'}, {role:'selectAll'}] },
    { label: 'View', submenu: [{role:'reload'}, {role:'resetZoom'}, {role:'zoomIn'}, {role:'zoomOut'}, {role:'togglefullscreen'}] },
    { label: 'Help', submenu: [
      { label: 'API reference', click: () => openLink(`${ORIGIN}/docs`) },
      { label: 'MIT License', click: () => void shell.openPath(path.join(resources, 'Jev-Forest-LICENSE.txt')) },
      { label: 'Third-party notices', click: () => void shell.openPath(path.join(resources, 'THIRD_PARTY_NOTICES.md')) },
      { label: 'About Jev Forest', click: () => void dialog.showMessageBox(window, { type:'info', title:'Jev Forest',
        message:`Jev Forest ${app.getVersion()}`, detail:'Created by Baizhan Baibolat. Released under the MIT License.\n\nA local research studio for AI decision forests. Mock inference works offline. Independent of TypeSafe AI.' }) },
    ] },
  ]));
  await startBackend();
  window = new BrowserWindow({
    title: 'Jev Forest', width: 1500, height: 1000, minWidth: 900, minHeight: 650,
    backgroundColor: '#101914', show: false, icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true,
      webSecurity: true, spellcheck: false, navigateOnDragDrop: false },
  });
  window.webContents.setWindowOpenHandler(({ url }) => { openLink(url); return { action:'deny' }; });
  window.webContents.on('will-navigate', (event, url) => { if (!isInternal(url)) event.preventDefault(); });
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  window.on('page-title-updated', (event) => { event.preventDefault(); window.setTitle('Jev Forest'); });
  window.once('ready-to-show', () => window.show());
  await window.loadURL(`${ORIGIN}/`);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window && !window.isDestroyed()) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); }
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    void stopBackend().finally(() => app.quit());
  });
  app.whenReady().then(launch).catch(async () => {
    await dialog.showMessageBox({ type:'error', title:'Jev Forest could not start', message:'The bundled local service could not start.',
      detail:'Check that the complete application is present and your data folder is writable. Your saved data has been preserved.',
      buttons:['Open data folder', 'Close'], defaultId:1 }).then(({response}) => { if (response === 0) void shell.openPath(userData); });
    app.quit();
  });
}
