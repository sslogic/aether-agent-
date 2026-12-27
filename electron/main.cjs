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

let colabGuideWindow = null;

ipcMain.handle('open-chrome-app', async (_event, url, guideData = {}) => {
  const fs = require('fs');
  const { screen } = require('electron');
  const { workArea } = screen.getPrimaryDisplay();
  const leftW = Math.floor(workArea.width * 0.62);
  const rightW = workArea.width - leftW;

  // 1. Open Chrome Colab on the LEFT side (65% width)
  const candidates = [
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
  const exe = candidates.find((p) => p && fs.existsSync(p));
  if (exe) {
    spawn(
      exe,
      [
        `--app=${url}`,
        `--window-position=${workArea.x},${workArea.y}`,
        `--window-size=${leftW},${workArea.height}`,
      ],
      { detached: true, stdio: 'ignore' }
    ).unref();
  } else {
    await shell.openExternal(url);
  }

  // 2. Open Step-by-Step Guide popup on the RIGHT side (35% width)
  if (colabGuideWindow && !colabGuideWindow.isDestroyed()) {
    colabGuideWindow.close();
  }
  const { ngrokToken = '', ngrokDomain = '', hfToken = '', modelId = '', gated = false } = guideData || {};
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/</g, '&lt;');
  const gatedBanner = gated
    ? `<div class="step" style="border-color:#f59e0b;background:#1f1a0d;"><strong style="color:#fbbf24;">⚠ Hugging Face Verification Required</strong><br>
       1. On the left, sign in to Hugging Face and click <strong>Agree and access repository</strong>.<br>
       2. In Colab <strong>🔑 Secrets</strong>, also add <code>HF_TOKEN</code> (Notebook access ON):<br>
       <button onclick="cp(this, 'HF_TOKEN')">Copy HF_TOKEN Name</button>
       <button onclick="cp(this, '${esc(hfToken)}')">Copy Your HF Token</button></div>`
    : '';

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Aether Colab Setup Guide</title>
  <style>
    body { margin:0; padding:18px; background:#0b1220; color:#e2e8f0; font-family:Segoe UI,sans-serif; font-size:13px; line-height:1.55; }
    h2 { margin:0 0 10px; font-size:16px; color:#38bdf8; }
    .step { background:#111b2e; border:1px solid #1e293b; border-radius:8px; padding:10px 12px; margin-bottom:8px; }
    .num { display:inline-block; background:#2563eb; color:#fff; border-radius:999px; width:20px; height:20px; text-align:center; font-weight:700; font-size:12px; margin-right:6px; line-height:20px; }
    button { margin-top:6px; margin-right:6px; background:#2563eb; color:#fff; border:none; border-radius:6px; padding:5px 10px; font-size:12px; cursor:pointer; font-weight:600; }
    button:hover { background:#1d4ed8; }
    button.copied { background:#16a34a; }
    code { background:#0f172a; padding:2px 5px; border-radius:4px; color:#93c5fd; }
  </style></head><body>
    <h2>Colab Step-by-Step Guide</h2>
    ${gatedBanner}
    <div class="step"><span class="num">1</span>Click the <strong>Secrets</strong> button (<strong>🔑 key icon</strong> on the left sidebar of Colab).</div>
    <div class="step"><span class="num">2</span>Click <strong>+ Add new secret</strong>.</div>
    <div class="step"><span class="num">3</span>Copy the secret name below, then paste (<code>Ctrl + V</code>) into the <strong>Name</strong> box:<br>
      <button onclick="cp(this, 'NGROK_AUTHTOKEN')">Copy NGROK_AUTHTOKEN</button></div>
    <div class="step"><span class="num">4</span>Copy your ngrok token below, paste (<code>Ctrl + V</code>) into the <strong>Value</strong> box, and flip <strong>Notebook access ON</strong>:<br>
      <button onclick="cp(this, '${esc(ngrokToken)}')">Copy Your ngrok Token</button></div>
    <div class="step"><span class="num">5</span>Click <strong>+ Add new secret</strong> again.</div>
    <div class="step"><span class="num">6</span>Copy the secret name below, then paste (<code>Ctrl + V</code>) into the <strong>Name</strong> box:<br>
      <button onclick="cp(this, 'NGROK_STATIC_DOMAIN')">Copy NGROK_STATIC_DOMAIN</button></div>
    <div class="step"><span class="num">7</span>Copy your ngrok domain below, paste (<code>Ctrl + V</code>) into the <strong>Value</strong> box, and flip <strong>Notebook access ON</strong>:<br>
      <button onclick="cp(this, '${esc(ngrokDomain)}')">Copy Your ngrok Domain</button></div>
    <div class="step"><span class="num">8</span>Copy the model name below, then paste (<code>Ctrl + V</code>) into the <strong>MODEL_NAME</strong> box on the Colab card:<br>
      <button onclick="cp(this, '${esc(modelId)}')">Copy Model (${esc(modelId || 'none')})</button></div>
    <div class="step"><span class="num">9</span>Click <strong>Runtime → Change runtime type → T4/L4 GPU → Save</strong>, then click <strong>Play ▶</strong>!</div>
    <script>
      function cp(btn, val) {
        const ta = document.createElement('textarea');
        ta.value = val;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        const orig = btn.textContent;
        btn.textContent = '✓ Copied!';
        btn.classList.add('copied');
        setTimeout(() => { btn.textContent = orig; btn.classList.remove('copied'); }, 1500);
      }
    </script>
  </body></html>`;

  colabGuideWindow = new BrowserWindow({
    x: workArea.x + leftW,
    y: workArea.y,
    width: rightW,
    height: workArea.height,
    title: 'Aether Colab Setup Guide',
    backgroundColor: '#0b1220',
    alwaysOnTop: true,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  colabGuideWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  colabGuideWindow.on('closed', () => {
    colabGuideWindow = null;
  });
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
