'use strict';
const {app, BrowserWindow, Menu, dialog, shell} = require('electron');
const {spawn} = require('node:child_process');
const {createWriteStream, mkdirSync} = require('node:fs');
const {createInterface} = require('node:readline');
const path = require('node:path');

const workerIndex = process.argv.indexOf('--stagecut-render');
const rendering = workerIndex > 0;
if (process.env.STAGECUT_SOFTWARE_GPU === '1') {
  app.commandLine.appendSwitch('use-gl', 'angle');
  app.commandLine.appendSwitch('use-angle', 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
}

let window;
let service;
let serviceUrl;
let lastPage;
let closing = false;
let asking = false;
let logPath;
const serviceReadyPrefix = 'STAGECUT_READY ';

function parsedUrl(value) {
  try { return new URL(value); } catch { return null; }
}

function preferences() {
  return {nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false};
}

function allowNavigation(view, base) {
  view.on('will-navigate', (event, url) => {
    if (parsedUrl(url)?.origin !== base.origin) event.preventDefault();
  });
  view.setWindowOpenHandler(({url}) => {
    if (parsedUrl(url)?.origin === base.origin || url === 'about:blank') {
      return {action: 'allow', overrideBrowserWindowOptions: {webPreferences: preferences()}};
    }
    if (['https:', 'http:'].includes(parsedUrl(url)?.protocol)) void shell.openExternal(url);
    return {action: 'deny'};
  });
  // 设置和试音弹窗也只保留同一台本机服务的权限。
  view.on('did-create-window', child => allowNavigation(child.webContents, base));
  view.session.setPermissionRequestHandler((contents, permission, reply, details) => {
    reply(permission === 'media' && parsedUrl(contents.getURL())?.origin === base.origin &&
      Array.isArray(details.mediaTypes) && details.mediaTypes.every(type => type === 'audio'));
  });
}

function runtimeEnvironment() {
  const storage = process.env.STAGECUT_DATA_DIR || path.join(app.getPath('userData'), '工作区');
  const output = process.env.STAGECUT_OUTPUT_DIR || path.join(storage, '交付');
  const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, '.payload');
  const bundled = app.isPackaged || process.env.STAGECUT_TEST_BUNDLED === '1';
  const program = path.join(bundled ? resources : path.join(__dirname, '..'), '程序');
  const paths = [path.join(resources, 'media')];
  if (process.platform === 'darwin') paths.push('/opt/homebrew/bin', '/usr/local/bin');
  if (process.platform === 'win32' && process.env.APPDATA) paths.push(path.join(process.env.APPDATA, 'npm'));
  paths.push(process.env.PATH || '');
  const windows = process.platform === 'win32';
  const python = bundled ? path.join(resources, 'python', windows ? 'python.exe' : 'bin/python3.12')
    : (process.env.STAGECUT_PYTHON || (windows ? 'python' : 'python3'));
  return {storage, output, program, python, bundled,
    env: {...process.env, PATH: paths.join(path.delimiter), PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1',
      STAGECUT_DATA_DIR: storage, STAGECUT_OUTPUT_DIR: output, STAGECUT_DESKTOP: '1',
      STAGECUT_PORT: process.env.STAGECUT_PORT || '18748',
      ...(app.isPackaged ? {STAGECUT_RENDER_DESKTOP: process.execPath} : {})}};
}

async function bootService(runtime) {
  mkdirSync(runtime.storage, {recursive: true});
  logPath = path.join(runtime.storage, '运行.log');
  const log = createWriteStream(logPath, {flags: 'a'});
  service = spawn(runtime.python, ['-u', path.join(runtime.program, 'server.py')], {
    cwd: runtime.storage, env: runtime.env, windowsHide: true, detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  service.stdout.pipe(log, {end: false});
  service.stderr.pipe(log, {end: false});
  service.once('close', () => log.end());
  service.once('error', error => log.write(error.message + '\n'));
  const stdout = createInterface({input: service.stdout});
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('后台服务启动超时。')), 20000);
    function stopWaiting() { clearTimeout(timer); stdout.close(); }
    service.once('error', error => { stopWaiting(); reject(error); });
    service.once('exit', code => {
      stopWaiting();
      if (!serviceUrl) reject(new Error('后台服务已退出（' + code + '）。'));
      else if (!closing) {
        dialog.showErrorBox('后台服务已停止', '请重新打开 StageCut。运行日志在\n' + logPath);
        closing = true;
        app.quit();
      }
    });
    stdout.on('line', line => {
      if (!line.startsWith(serviceReadyPrefix)) return;
      const url = parsedUrl(line.slice(serviceReadyPrefix.length));
      if (url?.hostname !== '127.0.0.1' || url.protocol !== 'http:') return;
      stopWaiting();
      resolve(url);
    });
  });
}

function stopService() {
  if (!service?.pid || service.exitCode !== null || service.signalCode !== null) return;
  // 只清理本次客户端拉起的后台树，结束后可按已有机制从作品断点恢复。
  if (process.platform === 'win32') {
    const system = process.env.SystemRoot || 'C:\\Windows';
    const cleaner = spawn(path.join(system, 'System32', 'taskkill.exe'), ['/PID', String(service.pid), '/T', '/F'],
      {windowsHide: true, stdio: 'ignore'});
    cleaner.once('error', () => service.kill());
    cleaner.unref();
  } else {
    try { process.kill(-service.pid, 'SIGTERM'); } catch { /* 服务已结束。 */ }
  }
}

function createWindow() {
  if (window) return;
  window = new BrowserWindow({width: 1440, height: 900, minWidth: 790, minHeight: 570,
    title: 'StageCut Previs · 分镜工作台', show: false, backgroundColor: '#121614', webPreferences: preferences()});
  allowNavigation(window.webContents, serviceUrl);
  window.once('ready-to-show', () => window?.show());
  window.on('closed', () => { window = undefined; });
  const rememberPage = (_event, url) => { if (parsedUrl(url)?.origin === serviceUrl.origin) lastPage = url; };
  window.webContents.on('did-navigate', rememberPage);
  window.webContents.on('did-navigate-in-page', (event, url, isMainFrame) => {
    if (isMainFrame) rememberPage(event, url);
  });
  window.webContents.on('will-prevent-unload', event => {
    const button = dialog.showMessageBoxSync(window, {type: 'warning', message: '还有未保存的修改',
      buttons: ['继续编辑', '离开'], defaultId: 0, cancelId: 0});
    if (button === 1) event.preventDefault();
    else closing = false;
  });
  void window.loadURL(lastPage || serviceUrl.href);
}

function menuFor(runtime) {
  async function openFolder(directory) {
    const error = await shell.openPath(directory);
    if (error) dialog.showErrorBox('打开文件夹失败', error);
  }
  const menu = [{label: '工作区', submenu: [
    {label: '打开工程数据文件夹', click: () => void openFolder(runtime.storage)},
    {label: '打开导出文件夹', click: () => void openFolder(runtime.output)},
    {label: '打开运行日志', click: () => void openFolder(logPath)},
    {type: 'separator'},
    {label: '用系统浏览器打开工作台', click: () => void shell.openExternal(serviceUrl.href)},
  ]}, {label: '编辑', submenu: [
    {role: 'cut', label: '剪切'}, {role: 'copy', label: '复制'}, {role: 'paste', label: '粘贴'}, {role: 'selectAll', label: '全选'},
  ]}, {label: '窗口', submenu: [{role: 'minimize', label: '最小化'}, {role: 'togglefullscreen', label: '切换全屏'}]}];
  if (process.platform === 'darwin') menu.unshift({label: app.name, submenu: [{role: 'about'}, {role: 'quit', label: '退出 StageCut'}]});
  else menu[0].submenu.push({type: 'separator'}, {role: 'quit', label: '退出 StageCut'});
  Menu.setApplicationMenu(Menu.buildFromTemplate(menu));
}

function startWorker() {
  const url = parsedUrl(process.argv[workerIndex + 1]);
  if (url?.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port ||
      url.pathname !== '/' || !/^[\da-f]{12}$/.test(url.searchParams.get('exportWorker') || '')) {
    app.exit(2);
    return;
  }
  window = new BrowserWindow({show: false, width: 1280, height: 720, webPreferences: preferences()});
  // 后台窗口固定服务地址，且没有文件系统或 Node 权限。
  allowNavigation(window.webContents, url);
  window.webContents.on('render-process-gone', () => app.exit(3));
  window.loadURL(url.href).catch(() => app.exit(3));
}

if (rendering) {
  app.whenReady().then(startWorker);
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (window) { window.restore(); window.focus(); } });
  app.on('activate', () => { if (serviceUrl && !closing) createWindow(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', async event => {
    if (closing || !serviceUrl) return;
    event.preventDefault();
    if (asking) return;
    asking = true;
    try {
      const response = await fetch(new URL('/api/desktop-status', serviceUrl), {signal: AbortSignal.timeout(1500)});
      if (response.ok && (await response.json()).working) {
        const choice = await dialog.showMessageBox({type: 'warning', message: '后台任务正在进行',
          detail: '退出会中断正在生成或导出的任务。', buttons: ['继续运行', '退出'], defaultId: 0, cancelId: 0});
        if (choice.response === 0) { createWindow(); return; }
      }
    } catch { /* 后台已不可达时可以退出。 */ }
    finally { asking = false; }
    closing = true;
    app.quit();
  });
  app.on('will-quit', stopService);
  app.whenReady().then(async () => {
    const runtime = runtimeEnvironment();
    try {
      serviceUrl = await bootService(runtime);
      menuFor(runtime);
      createWindow();
    } catch (error) {
      dialog.showErrorBox('StageCut 无法启动', error.message + (logPath ? '\n运行日志\n' + logPath : ''));
      closing = true;
      app.quit();
    }
  });
}
