const { app, BrowserWindow, shell, ipcMain, dialog } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

let mainWindow = null;
let serverProcess = null;

const AETHER_HOME = app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..');

function startBackendIfNeeded() {
  if (process.env.VITE_DEV_SERVER_URL || !app.isPackaged) {
    // In dev mode, npm run dev starts the server; if started via `npm start`, spawn it.
    if (process.env.AETHER_SKIP_SPAWN === '1') return;
  }
  const serverPath = path.join(__dirname, '..', 'server', 'index.mjs');
  serverProcess = spawn(process.execPath, [serverPath], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PORT: '3141', AETHER_HOME },
    stdio: 'pipe',
  });
  serverProcess.stdout?.on('data', (d) => process.stdout.write(`[server] ${d}`));
  serverProcess.stderr?.on('data', (d) => process.stderr.write(`[server] ${d}`));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#090d16',
    title: 'Aether Studio — Local Agentic Workspace',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });

  const devUrl = 'http://localhost:5173';
  const distIndex = path.join(__dirname, '..', 'dist', 'index.html');

  // Check if Vite dev server is running; otherwise load built dist/index.html
  fetch(devUrl)
    .then(() => mainWindow.loadURL(devUrl))
    .catch(() => {
      startBackendIfNeeded();
      setTimeout(() => mainWindow.loadFile(distIndex), 600);
    });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('open-external', async (_event, url) => {
  await shell.openExternal(url);
  return true;
});

ipcMain.handle('open-chrome-app', async (_event, url) => {
  const fs = require('fs');
  const candidates = [
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
  const exe = candidates.find((p) => p && fs.existsSync(p));
  if (exe) {
    spawn(exe, [`--app=${url}`], { detached: true, stdio: 'ignore' }).unref();
    return true;
  }
  await shell.openExternal(url);
  return true;
});

ipcMain.handle('pick-model-file', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Local Model Checkpoint (.safetensors / .ckpt / .gguf)',
    defaultPath: path.join(AETHER_HOME, 'models'),
    properties: ['openFile'],
    filters: [
      { name: 'Model Checkpoints', extensions: ['safetensors', 'ckpt', 'gguf', 'bin'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  return res.canceled || !res.filePaths.length ? '' : res.filePaths[0];
});

ipcMain.handle('pick-dav-file', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Aether Setup Archive (aetheragentData.dav)',
    defaultPath: app.getPath('documents'),
    properties: ['openFile'],
    filters: [
      { name: 'Aether Setup Archive', extensions: ['dav'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  return res.canceled || !res.filePaths.length ? '' : res.filePaths[0];
});

ipcMain.handle('save-dav-file', async () => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Save Aether Setup Archive (aetheragentData.dav)',
    defaultPath: path.join(app.getPath('documents'), 'aetheragentData.dav'),
    filters: [{ name: 'Aether Setup Archive', extensions: ['dav'] }],
  });
  return res.canceled || !res.filePath ? '' : res.filePath;
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (serverProcess) {
    serverProcess.kill();
    serverProcess = null;
  }
  if (process.platform !== 'darwin') app.quit();
});
