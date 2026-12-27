import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { scanHardware } from './hardware.mjs';
import { exportSetupArchive, importSetupArchive, searchForSetupArchives } from './setup-archive.mjs';
import { loadSearchResources, saveSearchResources, runOsintCrawl } from './osint-engine.mjs';
import { ensureUserAetherFolders, syncCollectionToUserDocs } from './user-files.mjs';
import {
  getLlamaStatus,
  updateLlamaConfig,
  scanLocalGgufModels,
  startLlamaServer,
  stopLlamaServer,
  chatCompletion,
  autoStartOnBoot,
} from './llama.mjs';

import os from 'os';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AETHER_HOME = process.env.AETHER_HOME || path.join(__dirname, '..');
const DATA_DIR = path.join(AETHER_HOME, 'data');
const OUTPUTS_DIR = path.join(AETHER_HOME, 'outputs');
const MODELS_DIR = path.join(AETHER_HOME, 'models');
const BRAINSTORM_DIR = path.join(AETHER_HOME, 'brainstorm');

function getPythonExe() {
  const candidates = [
    path.join(AETHER_HOME, 'runtime', 'venv', 'Scripts', 'python.exe'),
    path.join(AETHER_HOME, 'runtime', 'python', 'python.exe'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return 'python';
}

for (const d of [DATA_DIR, OUTPUTS_DIR, MODELS_DIR, BRAINSTORM_DIR]) {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
}
ensureUserAetherFolders();

const DEFAULT_SECTION_MODELS = {
  chat: { provider: 'llama.cpp', endpoint: 'http://127.0.0.1:8080/v1', model: 'Qwen3-14B-Q4_K_M' },
  docs: { provider: 'llama.cpp', endpoint: 'http://127.0.0.1:8080/v1', model: 'Qwen3-14B-Q4_K_M' },
  osint: { provider: 'llama.cpp', endpoint: 'http://127.0.0.1:8080/v1', model: 'Qwen2.5-VL-7B-Instruct-Q4_K_M' },
  face: { provider: 'local-vision', endpoint: 'http://127.0.0.1:8080/v1', model: 'InsightFace-Buffalo_L + Qwen2.5-VL' },
  journal: { provider: 'llama.cpp', endpoint: 'http://127.0.0.1:8080/v1', model: 'Gemma-3-12B-Q4_K_M' },
  books: { provider: 'llama.cpp', endpoint: 'http://127.0.0.1:8080/v1', model: 'Qwen3-30B-A3B-MoE-IQ4_XS' },
  brainstorm: { provider: 'llama.cpp', endpoint: 'http://127.0.0.1:8080/v1', model: 'Qwen3-14B-Q4_K_M' },
  coding: { provider: 'llama.cpp', endpoint: 'http://127.0.0.1:8080/v1', model: 'Qwen2.5-3B-Instruct-abliterated.Q4_K_M.gguf' },
  image: { provider: 'c-test', endpoint: 'http://127.0.0.1:7860', model: 'Flux.1-Dev-GGUF-Q4_K_S' },
  video: { provider: 'c-test', endpoint: 'http://127.0.0.1:7861', model: 'Wan-2.1-1.3B-GGUF-Q4' },
};

function readJson(name, fallback) {
  const file = path.join(DATA_DIR, `${name}.json`);
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch {
    return fallback;
  }
}

function writeJson(name, data) {
  const file = path.join(DATA_DIR, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8');
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '25mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// Hardware Scanner
app.get('/api/hardware/scan', async (_req, res) => {
  try {
    const result = await scanHardware();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// llama.cpp Loader
app.get('/api/llama/status', (_req, res) => {
  res.json(getLlamaStatus());
});

app.post('/api/llama/config', (req, res) => {
  res.json(updateLlamaConfig(req.body || {}));
});

app.get('/api/llama/scan-models', (req, res) => {
  const dir = typeof req.query.dir === 'string' ? req.query.dir : undefined;
  res.json({ models: scanLocalGgufModels(dir) });
});

app.post('/api/llama/start', (req, res) => {
  res.json(startLlamaServer(req.body || {}));
});

app.post('/api/llama/stop', (_req, res) => {
  res.json(stopLlamaServer());
});

// SSH Tunnel / Remote GPU Connection Manager
let sshProc = null;
let sshState = { connected: false, host: '', user: '', localPort: 11434, remotePort: 11434, log: '' };

app.get('/api/ssh/status', (_req, res) => {
  res.json(sshState);
});

app.post('/api/ssh/connect', (req, res) => {
  const { host, user = 'root', port = 22, localPort = 11434, remotePort = 11434, keyPath = '' } = req.body || {};
  if (!host) return res.status(400).json({ error: 'SSH host is required' });
  if (sshProc && !sshProc.killed) {
    sshProc.kill();
    sshProc = null;
  }
  const args = [
    '-N',
    '-o',
    'StrictHostKeyChecking=no',
    '-p',
    String(port),
    '-L',
    `${localPort}:127.0.0.1:${remotePort}`,
  ];
  if (keyPath) args.push('-i', keyPath);
  args.push(`${user}@${host}`);

  sshState = { connected: true, host, user, localPort, remotePort, log: `Connecting: ssh ${args.join(' ')}` };
  sshProc = spawn('ssh', args, { windowsHide: true, stdio: 'pipe' });
  sshProc.stderr?.on('data', (d) => (sshState.log = d.toString().trim().slice(-200)));
  sshProc.on('error', (err) => {
    sshState = { ...sshState, connected: false, log: `SSH error: ${err.message}` };
    sshProc = null;
  });
  sshProc.on('close', (code) => {
    sshState = { ...sshState, connected: false, log: `SSH exited (code ${code})` };
    sshProc = null;
  });
  res.json({ ok: true, state: sshState });
});

app.post('/api/ssh/disconnect', (_req, res) => {
  if (sshProc && !sshProc.killed) {
    sshProc.kill();
    sshProc = null;
  }
  sshState = { ...sshState, connected: false, log: 'Disconnected' };
  res.json({ ok: true, state: sshState });
});

// In-app Model Download Manager
const activeDownloads = new Map();

app.get('/api/models/downloads', (_req, res) => {
  res.json(Array.from(activeDownloads.values()));
});

app.post('/api/models/download', async (req, res) => {
  const { url, filename, destDir } = req.body || {};
  if (!url) return res.status(400).json({ error: 'url is required' });
  const targetDir = destDir || path.join(__dirname, '..', 'models');
  if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
  const safeName = (filename || path.basename(new URL(url).pathname) || 'model.gguf').replace(/[^a-zA-Z0-9._-]/g, '_');
  const destPath = path.join(targetDir, safeName);
  const id = `${Date.now()}-${safeName}`;

  // Prefer Internet Download Manager (IDMan.exe) if installed
  const idmPaths = [
    'C:\\Program Files (x86)\\Internet Download Manager\\IDMan.exe',
    'C:\\Program Files\\Internet Download Manager\\IDMan.exe',
  ];
  const idmExe = idmPaths.find((p) => fs.existsSync(p));
  if (idmExe) {
    spawn(idmExe, ['/d', url, '/p', targetDir, '/f', safeName, '/n'], {
      detached: true,
      stdio: 'ignore',
    }).unref();
    const job = { id, filename: safeName, destPath, url, status: 'done', receivedBytes: 0, totalBytes: 0, percent: 100, error: 'Sent to IDM' };
    activeDownloads.set(id, job);
    return res.json({ ok: true, id, destPath, via: 'IDM' });
  }

  const job = { id, filename: safeName, destPath, url, status: 'downloading', receivedBytes: 0, totalBytes: 0, percent: 0, error: '' };
  activeDownloads.set(id, job);
  res.json({ ok: true, id, destPath });

  try {
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    job.totalBytes = Number(response.headers.get('content-length') || 0);
    const out = fs.createWriteStream(destPath);
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      out.write(Buffer.from(value));
      job.receivedBytes += value.length;
      if (job.totalBytes > 0) job.percent = Math.round((job.receivedBytes / job.totalBytes) * 100);
    }
    out.end();
    job.status = 'done';
    job.percent = 100;
  } catch (err) {
    job.status = 'error';
    job.error = err.message;
  }
});

// Neural InsightFace (ArcFace) local facial comparison endpoint
app.post('/api/face/arcface', (req, res) => {
  const { img1DataUrl, img2DataUrl } = req.body || {};
  if (!img1DataUrl || !img2DataUrl) return res.status(400).json({ error: 'Two images required' });
  const tmp1 = path.join(DATA_DIR, '_face1.png');
  const tmp2 = path.join(DATA_DIR, '_face2.png');
  try {
    fs.writeFileSync(tmp1, Buffer.from(img1DataUrl.split(',')[1] || '', 'base64'));
    fs.writeFileSync(tmp2, Buffer.from(img2DataUrl.split(',')[1] || '', 'base64'));
  } catch (err) {
    return res.status(400).json({ error: `Invalid image data: ${err.message}` });
  }
  const py = spawn('python', [path.join(__dirname, 'face_arcface.py'), tmp1, tmp2], { stdio: 'pipe' });
  let out = '';
  py.stdout?.on('data', (d) => (out += d.toString()));
  py.on('error', () => res.json({ available: false, error: 'Python not in PATH; using built-in structural comparison.' }));
  py.on('close', () => {
    try {
      res.json(JSON.parse(out.trim()));
    } catch {
      res.json({ available: false, error: out.trim() || 'InsightFace unavailable; using built-in comparison.' });
    }
  });
});

app.post('/api/llama/chat', async (req, res) => {
  try {
    const { section, messages, temperature } = req.body || {};
    const sectionModels = readJson('section_models', DEFAULT_SECTION_MODELS);
    const cfg = sectionModels[section] || sectionModels.chat;
    const reply = await chatCompletion({
      endpoint: cfg.endpoint,
      model: cfg.model,
      messages,
      temperature,
      section,
    });
    res.json({ reply, model: cfg.model, endpoint: cfg.endpoint });
  } catch (err) {
    res.status(502).json({
      error: err.message,
      hint: 'Make sure llama-server (or Ollama / LM Studio) is running on the configured endpoint.',
    });
  }
});

// Scratchpad Infinite-Memory Agent (Think -> Write Notes -> Clear Context -> Synthesize Final Document)
app.post('/api/scratchpad/run', async (req, res) => {
  const { goal, passes = 3, section = 'docs' } = req.body || {};
  if (!goal || !goal.trim()) return res.status(400).json({ error: 'goal is required' });
  const sectionModels = readJson('section_models', DEFAULT_SECTION_MODELS);
  const cfg = sectionModels[section] || sectionModels.chat;
  const totalPasses = Math.max(1, Math.min(6, Number(passes) || 3));
  const scratchpadFile = path.join(DATA_DIR, 'scratchpad.md');

  let notes = `# Scratchpad Notes\nGoal: ${goal.trim()}\n`;
  fs.writeFileSync(scratchpadFile, notes, 'utf-8');
  const stepLogs = [];

  try {
    for (let i = 1; i <= totalPasses; i++) {
      // Fresh context every pass — only reads compact scratchpad + goal so memory never fills up
      const noteChunk = await chatCompletion({
        endpoint: cfg.endpoint,
        model: cfg.model,
        temperature: 0.6,
        messages: [
          {
            role: 'system',
            content:
              'You are a focused research & writing agent using an external scratchpad. Write 4-6 concise, non-repeating bullet notes for this step. Do NOT repeat previous notes.',
          },
          {
            role: 'user',
            content: `Goal: ${goal.trim()}\nPass ${i} of ${totalPasses}.\n\nCurrent Scratchpad Notes:\n${notes.slice(-2500)}\n\nAdd NEW insights, details, or next-section outlines for Pass ${i}:`,
          },
        ],
      });
      notes += `\n## Pass ${i} Notes\n${noteChunk.trim()}\n`;
      fs.writeFileSync(scratchpadFile, notes, 'utf-8');
      stepLogs.push({ pass: i, notes: noteChunk.trim() });
    }

    // Final synthesis pass: reads all scratchpad notes and compiles the final output document
    const finalDocument = await chatCompletion({
      endpoint: cfg.endpoint,
      model: cfg.model,
      temperature: 0.5,
      messages: [
        {
          role: 'system',
          content:
            'You are a master editor. Read all scratchpad notes and synthesize them into one cohesive, well-structured, polished final document with clear headings and zero repetition.',
        },
        {
          role: 'user',
          content: `Original Goal: ${goal.trim()}\n\nAll Scratchpad Notes:\n${notes.slice(-5000)}\n\nWrite the complete Final Output Document:`,
        },
      ],
    });

    res.json({ ok: true, scratchpad: notes, finalDocument, stepLogs });
  } catch (err) {
    res.status(502).json({ error: err.message, scratchpad: notes, stepLogs });
  }
});

// Per-section model configuration
app.get('/api/section-models', (_req, res) => {
  res.json(readJson('section_models', DEFAULT_SECTION_MODELS));
});

app.post('/api/section-models', (req, res) => {
  const current = readJson('section_models', DEFAULT_SECTION_MODELS);
  const updated = { ...current, ...(req.body || {}) };
  writeJson('section_models', updated);
  res.json(updated);
});

// Generic local JSON collections for Docs, Sheets, Journal, Books, OSINT, Face Rec, Brainstorming
const ALLOWED_COLLECTIONS = new Set([
  'docs',
  'sheets',
  'journal',
  'books',
  'story_bible',
  'roleplay_sessions',
  'colab_presets',
  'osint_cases',
  'face_profiles',
  'brainstorm_notes',
  'code_projects',
  'code_threads',
]);

app.get('/api/store/:collection', (req, res) => {
  const { collection } = req.params;
  if (!ALLOWED_COLLECTIONS.has(collection)) {
    return res.status(400).json({ error: 'Invalid collection' });
  }
  res.json(readJson(collection, []));
});

app.post('/api/store/:collection', (req, res) => {
  const { collection } = req.params;
  if (!ALLOWED_COLLECTIONS.has(collection)) {
    return res.status(400).json({ error: 'Invalid collection' });
  }
  writeJson(collection, req.body);
  syncCollectionToUserDocs(collection, req.body);
  res.json({ ok: true });
});

// Setup Archive (aetheragentData.dav) & External Service Configuration
app.get('/api/setup/config', (_req, res) => {
  const cfg = readJson('setup_config', {});
  const colabSecrets = readJson('.colab_secrets', {});
  const llamaCfg = readJson('llama_config', {});
  const inferredColabUrl =
    cfg.colabUrl ||
    (colabSecrets.ngrokDomain ? `https://${colabSecrets.ngrokDomain}` : '') ||
    (/ngrok|trycloudflare/i.test(llamaCfg.endpoint || '') ? llamaCfg.endpoint.replace(/\/v1\/?$/, '') : '');

  res.json({
    setupCompleted: Boolean(cfg.setupCompleted),
    apiBaseUrl: cfg.apiBaseUrl || '',
    apiKey: cfg.apiKey || '',
    apiModel: cfg.apiModel || '',
    hfToken: cfg.hfToken || colabSecrets.hfToken || '',
    colabUrl: inferredColabUrl,
    ngrokToken: cfg.ngrokToken || colabSecrets.ngrokToken || '',
    ngrokDomain: cfg.ngrokDomain || colabSecrets.ngrokDomain || '',
    cloudflareUrl: cfg.cloudflareUrl || '',
    searchApiKey: cfg.searchApiKey || '',
    aetherHome: AETHER_HOME,
    pythonExe: getPythonExe(),
    modelsDir: MODELS_DIR,
    outputsDir: OUTPUTS_DIR,
  });
});

app.post('/api/setup/config', (req, res) => {
  const prev = readJson('setup_config', {});
  const next = { ...prev, ...(req.body || {}), updatedAt: new Date().toISOString() };
  writeJson('setup_config', next);
  if (next.apiBaseUrl) {
    updateLlamaConfig({ endpoint: next.apiBaseUrl, apiKey: next.apiKey || '' });
  }
  res.json({ ok: true, config: next });
});

app.get('/api/colab/search-hf', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const uncensored = req.query.uncensored === '1';
  const query = [q, uncensored && !/uncensored|abliterated/i.test(q) ? 'abliterated' : ''].filter(Boolean).join(' ') || 'gguf';
  try {
    const url = `https://huggingface.co/api/models?search=${encodeURIComponent(query)}&filter=gguf&sort=downloads&direction=-1&limit=18`;
    const r = await fetch(url, { headers: { 'User-Agent': 'AetherStudio/1.0' } });
    if (!r.ok) throw new Error(`Hugging Face API returned ${r.status}`);
    const list = await r.json();
    const models = (Array.isArray(list) ? list : []).map((m) => ({
      id: `hf.co/${m.id}`,
      repoId: m.id,
      name: m.id.split('/').pop() || m.id,
      downloads: m.downloads || 0,
      likes: m.likes || 0,
      gated: Boolean(m.gated),
      uncensored: /abliterat|uncensor|lexi|cydonia|magnum|stheno|wayfarer|dolphin|lorablated/i.test(m.id),
      supportsTools: /qwen|deepseek|llama-3|mistral|hermes|tool/i.test(m.id),
    }));
    res.json({ models });
  } catch (err) {
    res.status(500).json({ error: err.message, models: [] });
  }
});

app.post('/api/colab/save-notebook', (req, res) => {
  try {
    const { filename = 'Aether_Colab_GPU.ipynb', notebook } = req.body || {};
    if (!notebook) return res.status(400).json({ error: 'notebook payload required' });
    const dir = path.join(AETHER_HOME, 'colab_local');
    fs.mkdirSync(dir, { recursive: true });
    const safe = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
    const fullPath = path.join(dir, safe);
    fs.writeFileSync(fullPath, JSON.stringify(notebook, null, 2), 'utf-8');
    res.json({ ok: true, path: fullPath, dir });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/setup/search-dav', (_req, res) => {
  res.json({ files: searchForSetupArchives() });
});

app.post('/api/setup/export-dav', (req, res) => {
  try {
    const { targetPath, passphrase = '' } = req.body || {};
    const dest = targetPath || path.join(os.homedir(), 'Documents', 'aetheragentData.dav');
    const result = exportSetupArchive(DATA_DIR, dest, passphrase);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/setup/import-dav', (req, res) => {
  try {
    const { sourcePath, passphrase = '' } = req.body || {};
    if (!sourcePath) return res.status(400).json({ error: 'sourcePath is required.' });
    const result = importSetupArchive(DATA_DIR, sourcePath, passphrase);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message, needsPassphrase: Boolean(err.needsPassphrase) });
  }
});

app.post('/api/setup/test-service', async (req, res) => {
  const { service, url = '', token = '' } = req.body || {};
  try {
    if (service === 'huggingface') {
      const r = await fetch('https://huggingface.co/api/whoami-v2', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) throw new Error(`Hugging Face returned ${r.status}`);
      const j = await r.json();
      return res.json({ ok: true, message: `Connected as ${j.name || j.fullname || 'Hugging Face user'}` });
    }
    if (service === 'api' || service === 'colab' || service === 'tunnel') {
      const clean = url.trim().replace(/\/$/, '');
      if (!clean) throw new Error('Enter an endpoint URL first.');
      const target = clean.endsWith('/v1') ? `${clean}/models` : `${clean}/v1/models`;
      const headers = { 'ngrok-skip-browser-warning': 'true' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const r = await fetch(target, { headers });
      if (!r.ok) throw new Error(`Endpoint returned HTTP ${r.status}`);
      return res.json({ ok: true, message: `Connected successfully to ${clean}` });
    }
    res.json({ ok: true, message: 'Configuration saved.' });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// Self-Learning OSINT & Image Search (Web + Facebook Public Index + Gopher + Archie)
app.get('/api/osint/resources', (_req, res) => {
  res.json({ resources: loadSearchResources(DATA_DIR) });
});

app.post('/api/osint/resources', (req, res) => {
  const list = req.body?.resources;
  if (!Array.isArray(list)) return res.status(400).json({ error: 'resources array required' });
  saveSearchResources(DATA_DIR, list);
  res.json({ ok: true, count: list.length });
});

app.post('/api/osint/crawl', async (req, res) => {
  const { query = '', maxHops = 4, maxPages = 15 } = req.body || {};
  if (!query.trim()) return res.status(400).json({ error: 'query is required' });
  try {
    const result = await runOsintCrawl(DATA_DIR, {
      query: query.trim(),
      maxHops: Math.min(8, Math.max(1, Number(maxHops) || 4)),
      maxPages: Math.min(50, Math.max(1, Number(maxPages) || 15)),
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// External local apps bridge (Install Directory outputs & brainstorm)
app.get('/api/external/apps', (_req, res) => {
  const mediaFiles = fs.existsSync(OUTPUTS_DIR) ? fs.readdirSync(OUTPUTS_DIR).slice(0, 30) : [];
  const brainstormFiles = fs.existsSync(BRAINSTORM_DIR) ? fs.readdirSync(BRAINSTORM_DIR).slice(0, 30) : [];

  res.json({
    aetherHome: AETHER_HOME,
    pythonExe: getPythonExe(),
    mediaApp: {
      path: OUTPUTS_DIR,
      exists: fs.existsSync(OUTPUTS_DIR),
      files: mediaFiles,
      hasStartBat: false,
      hasImageApp: fs.existsSync(path.join(__dirname, 'media_runner.py')),
      hasVideoApp: fs.existsSync(path.join(__dirname, 'media_runner.py')),
    },
    brainstormApp: {
      path: BRAINSTORM_DIR,
      exists: fs.existsSync(BRAINSTORM_DIR),
      files: brainstormFiles,
    },
  });
});

const externalProcs = { image: null, video: null };

app.post('/api/external/launch', (req, res) => {
  const { target, freeVram = true } = req.body || {};
  const venvPy = getPythonExe();
  try {
    if (target === 'media-image') {
      if (freeVram) {
        stopLlamaServer();
        if (externalProcs.video && !externalProcs.video.killed) {
          externalProcs.video.kill();
          externalProcs.video = null;
        }
      }
      if (!externalProcs.image || externalProcs.image.killed) {
        externalProcs.image = spawn(venvPy, ['app.py'], {
          cwd: AETHER_HOME,
          windowsHide: true,
          stdio: 'ignore',
        });
      }
      return res.json({
        ok: true,
        message: freeVram
          ? 'Paused llama-server for full VRAM & started Image Studio in-app'
          : 'Started Image Studio in-app',
      });
    }
    if (target === 'media-video') {
      if (freeVram) {
        stopLlamaServer();
        if (externalProcs.image && !externalProcs.image.killed) {
          externalProcs.image.kill();
          externalProcs.image = null;
        }
      }
      if (!externalProcs.video || externalProcs.video.killed) {
        externalProcs.video = spawn(venvPy, ['video_app.py'], {
          cwd: AETHER_HOME,
          windowsHide: true,
          stdio: 'ignore',
        });
      }
      return res.json({
        ok: true,
        message: freeVram
          ? 'Paused llama-server for full VRAM & started Video Studio in-app'
          : 'Started Video Studio in-app',
      });
    }
    if (target === 'media-stop-resume-llm') {
      if (externalProcs.image && !externalProcs.image.killed) {
        externalProcs.image.kill();
        externalProcs.image = null;
      }
      if (externalProcs.video && !externalProcs.video.killed) {
        externalProcs.video.kill();
        externalProcs.video = null;
      }
      const st = startLlamaServer();
      return res.json({
        ok: true,
        message: st.ok
          ? 'Stopped Image/Video Studio & resumed llama-server'
          : 'Stopped Image/Video Studio (select a model to start llama-server)',
      });
    }
    if (target === 'media-folder') {
      spawn('explorer.exe', [OUTPUTS_DIR], { detached: true, stdio: 'ignore' }).unref();
      return res.json({ ok: true, message: `Opened ${OUTPUTS_DIR} in Explorer` });
    }
    if (target === 'brainstorm-folder') {
      spawn('explorer.exe', [BRAINSTORM_DIR], { detached: true, stdio: 'ignore' }).unref();
      return res.json({ ok: true, message: `Opened ${BRAINSTORM_DIR} in Explorer` });
    }
    return res.status(400).json({ error: 'Unknown launch target' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Native Image & Video Studio API (uses Install Directory outputs & isolated Python runtime)
let mediaJob = { running: false, pct: 0, msg: 'Idle', outputFile: '', error: '' };
let mediaProc = null;

app.get('/api/media/status', (_req, res) => {
  res.json(mediaJob);
});

app.post('/api/media/cancel', (_req, res) => {
  if (mediaProc && !mediaProc.killed) {
    try {
      spawn('taskkill', ['/pid', String(mediaProc.pid), '/f', '/t'], { windowsHide: true });
    } catch {
      mediaProc.kill('SIGKILL');
    }
    mediaProc = null;
  }
  mediaJob = { running: false, pct: 0, msg: 'Cancelled by user.', outputFile: '', error: '' };
  res.json({ ok: true, job: mediaJob });
});

// Coding Studio API (File Explorer, Editor, Terminal, Autonomous Agent Tools, and All Skills)
app.get('/api/code/skills', (_req, res) => {
  const home = process.env.USERPROFILE || os.homedir();
  const roots = [
    { dir: path.join(home, '.agents', 'skills'), source: 'AI Hero' },
    { dir: path.join(home, '.gemini', 'antigravity', 'builtin', 'skills'), source: 'Antigravity' },
  ];
  const seen = new Set();
  const list = [];
  for (const { dir: skillsRoot, source } of roots) {
    if (!fs.existsSync(skillsRoot)) continue;
    for (const entry of fs.readdirSync(skillsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || seen.has(entry.name)) continue;
      const skillFile = path.join(skillsRoot, entry.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;
      seen.add(entry.name);
      const content = fs.readFileSync(skillFile, 'utf-8');
      const descMatch = content.match(/description:\s*(.+)/i);
      list.push({
        id: entry.name,
        source,
        name: entry.name.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        description: descMatch ? descMatch[1].trim() : `${source} coding skill`,
        content,
      });
    }
  }
  res.json(list);
});

// Live Streaming Codex-style Coding Agent (SSE)
let activeAgentAbort = null;

app.post('/api/code/agent/cancel', (_req, res) => {
  if (activeAgentAbort) {
    activeAgentAbort.aborted = true;
    activeAgentAbort = null;
  }
  res.json({ ok: true });
});

app.post('/api/code/agent/stream', async (req, res) => {
  const { task, cwd, activeFile, skillContent, agentsMd, history = [], maxSteps = 8 } = req.body || {};
  if (!task || !task.trim()) return res.status(400).json({ error: 'task is required' });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (type, payload) => {
    res.write(`data: ${JSON.stringify({ type, ...payload })}\n\n`);
  };

  const abortFlag = { aborted: false };
  activeAgentAbort = abortFlag;
  res.on('close', () => {
    if (!res.writableEnded) abortFlag.aborted = true;
  });

  const rootDir = cwd && fs.existsSync(cwd) ? cwd : path.join(__dirname, '..');
  const sectionModels = readJson('section_models', DEFAULT_SECTION_MODELS);
  const cfg = sectionModels.coding || sectionModels.chat;

  const toolSpec = `You are an autonomous Codex-style software engineering agent working in "${rootDir}".
You can call tools by replying with a JSON block wrapped in <tool>...</tool>. Available tools:
1. {"tool":"list_dir","path":"relative_or_abs_path"}
2. {"tool":"read_file","path":"relative_or_abs_path"}
3. {"tool":"write_file","path":"relative_or_abs_path","content":"full file content"}
4. {"tool":"edit_file","path":"relative_or_abs_path","target":"exact text","replacement":"new text"}
5. {"tool":"search_code","query":"text_to_find"}
6. {"tool":"run_command","command":"powershell command e.g. npx tsc --noEmit or npm test"}

Rules:
- Call ONE tool per turn inside <tool>{...}</tool>, wait for the observation, then continue.
- Always verify your changes (run type-check, build, or tests) before giving your final answer.
- When done, reply clearly WITHOUT a <tool> block explaining what you changed and how it was verified.`;

  const sysParts = [toolSpec];
  if (skillContent) sysParts.push(`\nActive Skill Instructions:\n${skillContent.slice(0, 2800)}`);
  if (agentsMd) sysParts.push(`\nProject AGENTS.md:\n${agentsMd.slice(0, 1800)}`);

  const messages = [
    { role: 'system', content: sysParts.join('\n') },
    ...history.slice(-6),
    { role: 'user', content: `Active file: ${activeFile || 'None'}\nTask: ${task}` },
  ];

  const resolveSafe = (p) => (path.isAbsolute(p) ? p : path.join(rootDir, p));
  const changedFiles = new Set();

  async function execTool(call) {
    try {
      if (call.tool === 'list_dir') {
        const target = resolveSafe(call.path || '.');
        const items = fs
          .readdirSync(target, { withFileTypes: true })
          .filter((e) => !['node_modules', '.git', 'dist', '.venv'].includes(e.name))
          .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
        return `Directory ${target}:\n${items.join('\n')}`;
      }
      if (call.tool === 'read_file') {
        const target = resolveSafe(call.path);
        return fs.readFileSync(target, 'utf-8').slice(0, 8000);
      }
      if (call.tool === 'write_file') {
        const target = resolveSafe(call.path);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, call.content ?? '', 'utf-8');
        changedFiles.add(target);
        return `Wrote ${target} (${(call.content || '').length} bytes)`;
      }
      if (call.tool === 'edit_file') {
        const target = resolveSafe(call.path);
        const cur = fs.readFileSync(target, 'utf-8');
        if (!cur.includes(call.target)) return `Error: target text not found in ${target}`;
        fs.writeFileSync(target, cur.replace(call.target, call.replacement ?? ''), 'utf-8');
        changedFiles.add(target);
        return `Edited ${target} successfully.`;
      }
      if (call.tool === 'search_code') {
        const q = String(call.query || '').replace(/"/g, '\\"');
        return await new Promise((resolve) => {
          const p = spawn(
            'powershell.exe',
            ['-NoProfile', '-Command', `Get-ChildItem -Recurse -File -Exclude *.gguf,*.safetensors,*.png,*.jpg | Select-String -SimpleMatch "${q}" | Select-Object -First 25 | ForEach-Object { "$($_.Path):$($_.LineNumber): $($_.Line.Trim())" }`],
            { cwd: rootDir, windowsHide: true, stdio: 'pipe' }
          );
          let out = '';
          p.stdout?.on('data', (d) => (out += d.toString()));
          p.on('close', () => resolve(out.trim() || 'No matches found.'));
        });
      }
      if (call.tool === 'run_command') {
        return await new Promise((resolve) => {
          const p = spawn('powershell.exe', ['-NoProfile', '-Command', String(call.command || '')], {
            cwd: rootDir,
            windowsHide: true,
            stdio: 'pipe',
          });
          let out = '';
          p.stdout?.on('data', (d) => (out += d.toString()));
          p.stderr?.on('data', (d) => (out += d.toString()));
          const timer = setTimeout(() => p.kill(), 25000);
          p.on('close', (code) => {
            clearTimeout(timer);
            resolve(`Exit code ${code}:\n${out.slice(-4000)}`);
          });
        });
      }
      return `Unknown tool: ${call.tool}`;
    } catch (e) {
      return `Tool error: ${e.message}`;
    }
  }

  try {
    sendEvent('status', { message: `Thinking with ${cfg.model}...`, step: 1 });
    let finalAnswer = '';
    const stepLimit = Math.min(Number(maxSteps) || 50, 50);
    for (let step = 0; step < stepLimit; step++) {
      if (abortFlag.aborted) {
        sendEvent('cancelled', { message: 'Agent stopped by user.' });
        return res.end();
      }
      sendEvent('status', { message: `Step ${step + 1}: Reasoning with ${cfg.model}...`, step: step + 1 });
      const reply = await chatCompletion({
        endpoint: cfg.endpoint,
        model: cfg.model,
        messages,
        temperature: 0.2,
        section: 'coding',
      });
      if (abortFlag.aborted) {
        sendEvent('cancelled', { message: 'Agent stopped by user.' });
        return res.end();
      }
      const match = reply.match(/<tool>([\s\S]*?)<\/tool>/i);
      const thinkMatch = reply.match(/<think>([\s\S]*?)<\/think>/i);
      const preToolThought = match ? reply.slice(0, match.index).replace(/<\/?think>/gi, '').trim() : (thinkMatch ? thinkMatch[1].trim() : '');
      if (preToolThought) {
        sendEvent('thought', { step: step + 1, text: preToolThought.slice(0, 2000) });
      }
      if (!match) {
        finalAnswer = reply.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() || reply;
        sendEvent('done', { reply: finalAnswer, changedFiles: Array.from(changedFiles) });
        return res.end();
      }
      messages.push({ role: 'assistant', content: reply });
      let parsedCall = null;
      let obs = '';
      try {
        parsedCall = JSON.parse(match[1].trim());
        sendEvent('tool_start', {
          step: step + 1,
          tool: parsedCall.tool,
          args: parsedCall,
          message: `Running ${parsedCall.tool}(${parsedCall.path || parsedCall.command || parsedCall.query || ''})...`,
        });
        obs = await execTool(parsedCall);
      } catch (e) {
        obs = `Invalid tool JSON: ${e.message}`;
      }
      sendEvent('tool_result', {
        step: step + 1,
        tool: parsedCall?.tool || 'parse_error',
        args: parsedCall,
        observation: obs.slice(0, 1200),
      });
      messages.push({ role: 'user', content: `Tool observation:\n${obs}` });
      finalAnswer = reply;
    }
    // Mandatory final summary step if the loop reached maxSteps without a final non-tool reply
    sendEvent('status', { message: 'Final step: Summarizing everything done...', step: stepLimit + 1 });
    messages.push({
      role: 'user',
      content:
        'You have reached the final mandatory summary step. Do NOT call any more tools. Provide a clear, concise summary of: (1) what you investigated, (2) every file you created or edited, (3) verification results, and (4) anything still remaining.',
    });
    const summaryReply = await chatCompletion({
      endpoint: cfg.endpoint,
      model: cfg.model,
      messages,
      temperature: 0.2,
      section: 'coding',
    });
    const cleanSummary = summaryReply.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() || summaryReply;
    sendEvent('done', { reply: cleanSummary, changedFiles: Array.from(changedFiles) });
    res.end();
  } catch (err) {
    sendEvent('error', { error: err.message });
    res.end();
  }
});

// Autonomous ReAct Coding Agent (read_file, write_file, edit_file, list_dir, search_code, run_command)
app.post('/api/code/agent', async (req, res) => {
  const { task, cwd, activeFile, skillContent, agentsMd, maxSteps = 6 } = req.body || {};
  if (!task || !task.trim()) return res.status(400).json({ error: 'task is required' });
  const rootDir = cwd && fs.existsSync(cwd) ? cwd : path.join(__dirname, '..');
  const sectionModels = readJson('section_models', DEFAULT_SECTION_MODELS);
  const cfg = sectionModels.coding || sectionModels.chat;

  const toolSpec = `You are an autonomous coding agent working in "${rootDir}".
You can call tools by replying with a JSON block wrapped in <tool>...</tool>. Available tools:
1. {"tool":"list_dir","path":"relative_or_abs_path"}
2. {"tool":"read_file","path":"relative_or_abs_path"}
3. {"tool":"write_file","path":"relative_or_abs_path","content":"full file content"}
4. {"tool":"edit_file","path":"relative_or_abs_path","target":"exact text","replacement":"new text"}
5. {"tool":"search_code","query":"text_to_find"}
6. {"tool":"run_command","command":"powershell command e.g. npx tsc --noEmit or npm test"}

Rules:
- Call ONE tool per turn inside <tool>{...}</tool>, wait for the observation, then continue.
- Always verify your changes (run type-check, lint, or tests) before giving your final answer.
- When done, reply normally WITHOUT a <tool> block explaining what you changed and how it was verified.`;

  const sysParts = [toolSpec];
  if (skillContent) sysParts.push(`\nActive Skill Instructions:\n${skillContent.slice(0, 2800)}`);
  if (agentsMd) sysParts.push(`\nProject AGENTS.md:\n${agentsMd.slice(0, 1800)}`);

  const messages = [
    { role: 'system', content: sysParts.join('\n') },
    { role: 'user', content: `Active file: ${activeFile || 'None'}\nTask: ${task}` },
  ];

  const trace = [];
  let finalAnswer = '';

  function resolveSafe(p) {
    return path.isAbsolute(p) ? p : path.join(rootDir, p);
  }

  async function execTool(call) {
    try {
      if (call.tool === 'list_dir') {
        const target = resolveSafe(call.path || '.');
        const items = fs
          .readdirSync(target, { withFileTypes: true })
          .filter((e) => !['node_modules', '.git', 'dist', '.venv'].includes(e.name))
          .map((e) => (e.isDir ? `${e.name}/` : e.name));
        return `Directory ${target}:\n${items.join('\n')}`;
      }
      if (call.tool === 'read_file') {
        const target = resolveSafe(call.path);
        return fs.readFileSync(target, 'utf-8').slice(0, 8000);
      }
      if (call.tool === 'write_file') {
        const target = resolveSafe(call.path);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, call.content ?? '', 'utf-8');
        return `Wrote ${target} (${(call.content || '').length} bytes)`;
      }
      if (call.tool === 'edit_file') {
        const target = resolveSafe(call.path);
        const cur = fs.readFileSync(target, 'utf-8');
        if (!cur.includes(call.target)) return `Error: target text not found in ${target}`;
        fs.writeFileSync(target, cur.replace(call.target, call.replacement ?? ''), 'utf-8');
        return `Edited ${target} successfully.`;
      }
      if (call.tool === 'search_code') {
        const q = String(call.query || '').replace(/"/g, '\\"');
        return await new Promise((resolve) => {
          const p = spawn(
            'powershell.exe',
            ['-NoProfile', '-Command', `Get-ChildItem -Recurse -File -Exclude *.gguf,*.safetensors,*.png,*.jpg | Select-String -SimpleMatch "${q}" | Select-Object -First 25 | ForEach-Object { "$($_.Path):$($_.LineNumber): $($_.Line.Trim())" }`],
            { cwd: rootDir, windowsHide: true, stdio: 'pipe' }
          );
          let out = '';
          p.stdout?.on('data', (d) => (out += d.toString()));
          p.on('close', () => resolve(out.trim() || 'No matches found.'));
        });
      }
      if (call.tool === 'run_command') {
        return await new Promise((resolve) => {
          const p = spawn('powershell.exe', ['-NoProfile', '-Command', String(call.command || '')], {
            cwd: rootDir,
            windowsHide: true,
            stdio: 'pipe',
          });
          let out = '';
          p.stdout?.on('data', (d) => (out += d.toString()));
          p.stderr?.on('data', (d) => (out += d.toString()));
          const timer = setTimeout(() => p.kill(), 25000);
          p.on('close', (code) => {
            clearTimeout(timer);
            resolve(`Exit code ${code}:\n${out.slice(-4000)}`);
          });
        });
      }
      return `Unknown tool: ${call.tool}`;
    } catch (e) {
      return `Tool error: ${e.message}`;
    }
  }

  try {
    for (let step = 0; step < Math.min(Number(maxSteps) || 6, 10); step++) {
      const reply = await chatCompletion({
        endpoint: cfg.endpoint,
        model: cfg.model,
        messages,
        temperature: 0.2,
        section: 'coding',
      });
      const match = reply.match(/<tool>([\s\S]*?)<\/tool>/i);
      if (!match) {
        finalAnswer = reply;
        break;
      }
      messages.push({ role: 'assistant', content: reply });
      let obs = '';
      let parsedCall = null;
      try {
        parsedCall = JSON.parse(match[1].trim());
        obs = await execTool(parsedCall);
      } catch (e) {
        obs = `Invalid tool JSON: ${e.message}`;
      }
      trace.push({ step: step + 1, tool: parsedCall?.tool || 'parse_error', args: parsedCall, observation: obs.slice(0, 600) });
      messages.push({ role: 'user', content: `Tool observation:\n${obs}` });
      finalAnswer = reply;
    }
    res.json({ ok: true, reply: finalAnswer, trace });
  } catch (err) {
    res.status(502).json({ error: err.message, trace });
  }
});

app.get('/api/code/tree', (req, res) => {
  const dir = typeof req.query.dir === 'string' && req.query.dir ? req.query.dir : path.join(__dirname, '..');
  if (!fs.existsSync(dir)) return res.status(404).json({ error: 'Directory not found' });
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => !['node_modules', '.git', 'dist', '.venv', '__pycache__'].includes(e.name))
    .map((e) => ({ name: e.name, isDir: e.isDirectory(), path: path.join(dir, e.name) }))
    .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name));
  const agentsMdPath = path.join(dir, 'AGENTS.md');
  const agentsMd = fs.existsSync(agentsMdPath) ? fs.readFileSync(agentsMdPath, 'utf-8') : '';
  res.json({ dir, parent: path.dirname(dir), entries, hasAgentsMd: Boolean(agentsMd), agentsMd });
});

app.get('/api/code/file', (req, res) => {
  const filePath = typeof req.query.path === 'string' ? req.query.path : '';
  if (!filePath || !fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found' });
  res.json({ path: filePath, content: fs.readFileSync(filePath, 'utf-8') });
});

app.post('/api/code/file', (req, res) => {
  const { path: filePath, content } = req.body || {};
  if (!filePath) return res.status(400).json({ error: 'path required' });
  fs.writeFileSync(filePath, content ?? '', 'utf-8');
  res.json({ ok: true });
});

app.post('/api/code/project/create', (req, res) => {
  const { name, path: projPath } = req.body || {};
  if (!projPath || !projPath.trim()) return res.status(400).json({ error: 'Project path is required' });
  const cleanPath = projPath.trim();
  fs.mkdirSync(cleanPath, { recursive: true });
  const agentsFile = path.join(cleanPath, 'AGENTS.md');
  if (!fs.existsSync(agentsFile)) {
    fs.writeFileSync(
      agentsFile,
      `# AGENTS.md — ${name || path.basename(cleanPath)}\n\n## Rules\n- Keep changes minimal, modular, and verified with tests or build checks.\n- Never hardcode secrets.\n`,
      'utf-8'
    );
  }
  res.json({ ok: true, name: (name || path.basename(cleanPath)).trim(), path: cleanPath });
});

app.post('/api/code/run', (req, res) => {
  const { command, cwd } = req.body || {};
  if (!command) return res.status(400).json({ error: 'command required' });
  const proc = spawn('powershell.exe', ['-NoProfile', '-Command', command], {
    cwd: cwd && fs.existsSync(cwd) ? cwd : path.join(__dirname, '..'),
    windowsHide: true,
    stdio: 'pipe',
  });
  let output = '';
  proc.stdout?.on('data', (d) => (output += d.toString()));
  proc.stderr?.on('data', (d) => (output += d.toString()));
  const timer = setTimeout(() => {
    proc.kill();
  }, 30000);
  proc.on('close', (code) => {
    clearTimeout(timer);
    res.json({ code, output: output.slice(-12000) });
  });
});

app.get('/api/media/outputs', (_req, res) => {
  const outDir = OUTPUTS_DIR;
  if (!fs.existsSync(outDir)) return res.json([]);
  const files = fs
    .readdirSync(outDir)
    .filter((f) => /\.(png|jpg|jpeg|webp|mp4|webm)$/i.test(f))
    .map((f) => {
      const st = fs.statSync(path.join(outDir, f));
      return { name: f, isVideo: /\.(mp4|webm)$/i.test(f), mtime: st.mtimeMs, sizeKB: Math.round(st.size / 1024) };
    })
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, 40);
  res.json(files);
});

app.get('/api/media/file/:name', (req, res) => {
  const safe = path.basename(req.params.name);
  const full = path.join(OUTPUTS_DIR, safe);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.sendFile(full);
});

app.delete('/api/media/file/:name', (req, res) => {
  const safe = path.basename(req.params.name);
  const full = path.join(OUTPUTS_DIR, safe);
  if (!fs.existsSync(full)) return res.status(404).json({ error: 'File not found' });
  fs.unlinkSync(full);
  res.json({ ok: true, deleted: safe });
});

app.post('/api/media/generate', async (req, res) => {
  if (mediaJob.running) return res.status(409).json({ error: 'A generation job is already running.' });
  const {
    mode = 'image',
    prompt = '',
    panels,
    refImageDataUrl,
    modelId = 'OpenMOSS-Team/MOSS-Image-SFT',
    width = 512,
    height = 512,
    steps = 12,
    passes = 1,
    freeVram = true,
    colabUrl = '',
  } = req.body || {};
  if (!prompt.trim() && (!panels || panels.length === 0)) return res.status(400).json({ error: 'Prompt is required.' });

  // Optional Google Colab GPU remote backend
  if (colabUrl && colabUrl.trim()) {
    const endpoint = `${colabUrl.trim().replace(/\/$/, '')}/generate`;
    mediaJob = { running: true, pct: 25, msg: `Sending to Google Colab GPU (${colabUrl})...`, outputFile: '', error: '' };
    res.json({ ok: true, job: mediaJob });
    try {
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          modelId,
          width,
          height,
          steps,
          refImageBase64: refImageDataUrl || null,
        }),
      });
      if (!r.ok) throw new Error(`Colab server error (${r.status})`);
      const data = await r.json();
      const outDir = OUTPUTS_DIR;
      if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
      const filename = `aether_colab_${Date.now()}.png`;
      fs.writeFileSync(path.join(outDir, filename), Buffer.from(data.imageBase64, 'base64'));
      mediaJob = { running: false, pct: 100, msg: 'Rendered on Google Colab GPU!', outputFile: filename, error: '' };
    } catch (err) {
      mediaJob = { running: false, pct: 0, msg: `Colab error: ${err.message}`, outputFile: '', error: err.message };
    }
    return;
  }
  if (freeVram) {
    stopLlamaServer();
    // Wait briefly so Windows releases the GPU handle before PyTorch initializes CUDA
    await new Promise((r) => setTimeout(r, 1500));
  }

  let refImagePath = '';
  if (refImageDataUrl) {
    refImagePath = path.join(DATA_DIR, '_media_ref.png');
    fs.writeFileSync(refImagePath, Buffer.from(refImageDataUrl.split(',')[1] || '', 'base64'));
  }

  const venvPy = getPythonExe();

  mediaJob = { running: true, pct: 5, msg: `Starting ${mode} generation...`, outputFile: '', error: '' };
  const py = spawn(
    venvPy,
    [path.join(__dirname, 'media_runner.py'), JSON.stringify({ mode, prompt, panels, refImagePath, modelId, width, height, steps, passes, outDir: OUTPUTS_DIR })],
    {
      cwd: AETHER_HOME,
      windowsHide: true,
      stdio: 'pipe',
    }
  );
  mediaProc = py;

  py.stdout?.on('data', (chunk) => {
    const lines = chunk.toString().split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        mediaJob = { ...mediaJob, ...parsed, running: parsed.pct < 100 && !parsed.error };
      } catch {
        mediaJob.msg = line.slice(0, 120);
      }
    }
  });
  py.stderr?.on('data', (chunk) => {
    const txt = chunk.toString().trim();
    if (txt) {
      mediaJob.msg = txt.slice(-120);
      const m = txt.match(/(\d+)%\|/);
      if (m) {
        const stepPct = Number(m[1]);
        mediaJob.pct = Math.min(98, Math.max(mediaJob.pct, 45 + Math.round(stepPct * 0.53)));
      }
    }
  });
  py.on('close', () => {
    mediaJob.running = false;
  });

  res.json({ ok: true, job: mediaJob });
});

// Coding Studio API (File Explorer, Editor, Terminal, Autonomous Agent Tools, and All Skills)
app.get('/api/code/skills', (_req, res) => {
  const home = process.env.USERPROFILE || os.homedir();
  const roots = [
    { dir: path.join(home, '.agents', 'skills'), source: 'AI Hero' },
    { dir: path.join(home, '.gemini', 'antigravity', 'builtin', 'skills'), source: 'Antigravity' },
  ];
  const seen = new Set();
  const list = [];
  for (const { dir: skillsRoot, source } of roots) {
    if (!fs.existsSync(skillsRoot)) continue;
    for (const entry of fs.readdirSync(skillsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || seen.has(entry.name)) continue;
      const skillFile = path.join(skillsRoot, entry.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;
      seen.add(entry.name);
      const content = fs.readFileSync(skillFile, 'utf-8');
      const descMatch = content.match(/description:\s*(.+)/i);
      list.push({
        id: entry.name,
        source,
        name: entry.name.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        description: descMatch ? descMatch[1].trim() : `${source} coding skill`,
        content,
      });
    }
  }
  res.json(list);
});

// Autonomous ReAct Coding Agent (read_file, write_file, edit_file, list_dir, search_code, run_command)
app.post('/api/code/agent', async (req, res) => {
  const { task, cwd, activeFile, skillContent, agentsMd, maxSteps = 6 } = req.body || {};
  if (!task || !task.trim()) return res.status(400).json({ error: 'task is required' });
  const rootDir = cwd && fs.existsSync(cwd) ? cwd : path.join(__dirname, '..');
  const sectionModels = readJson('section_models', DEFAULT_SECTION_MODELS);
  const cfg = sectionModels.coding || sectionModels.chat;

  const toolSpec = `You are an autonomous coding agent working in "${rootDir}".
You can call tools by replying with a JSON block wrapped in <tool>...</tool>. Available tools:
1. {"tool":"list_dir","path":"relative_or_abs_path"}
2. {"tool":"read_file","path":"relative_or_abs_path"}
3. {"tool":"write_file","path":"relative_or_abs_path","content":"full file content"}
4. {"tool":"edit_file","path":"relative_or_abs_path","target":"exact text","replacement":"new text"}
5. {"tool":"search_code","query":"text_to_find"}
6. {"tool":"run_command","command":"powershell command e.g. npx tsc --noEmit or npm test"}

Rules:
- Call ONE tool per turn inside <tool>{...}</tool>, wait for the observation, then continue.
- Always verify your changes (run type-check, lint, or tests) before giving your final answer.
- When done, reply normally WITHOUT a <tool> block explaining what you changed and how it was verified.`;

  const sysParts = [toolSpec];
  if (skillContent) sysParts.push(`\nActive Skill Instructions:\n${skillContent.slice(0, 2800)}`);
  if (agentsMd) sysParts.push(`\nProject AGENTS.md:\n${agentsMd.slice(0, 1800)}`);

  const messages = [
    { role: 'system', content: sysParts.join('\n') },
    { role: 'user', content: `Active file: ${activeFile || 'None'}\nTask: ${task}` },
  ];

  const trace = [];
  let finalAnswer = '';

  function resolveSafe(p) {
    return path.isAbsolute(p) ? p : path.join(rootDir, p);
  }

  async function execTool(call) {
    try {
      if (call.tool === 'list_dir') {
        const target = resolveSafe(call.path || '.');
        const items = fs
          .readdirSync(target, { withFileTypes: true })
          .filter((e) => !['node_modules', '.git', 'dist', '.venv'].includes(e.name))
          .map((e) => (e.isDir ? `${e.name}/` : e.name));
        return `Directory ${target}:\n${items.join('\n')}`;
      }
      if (call.tool === 'read_file') {
        const target = resolveSafe(call.path);
        return fs.readFileSync(target, 'utf-8').slice(0, 8000);
      }
      if (call.tool === 'write_file') {
        const target = resolveSafe(call.path);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, call.content ?? '', 'utf-8');
        return `Wrote ${target} (${(call.content || '').length} bytes)`;
      }
      if (call.tool === 'edit_file') {
        const target = resolveSafe(call.path);
        const cur = fs.readFileSync(target, 'utf-8');
        if (!cur.includes(call.target)) return `Error: target text not found in ${target}`;
        fs.writeFileSync(target, cur.replace(call.target, call.replacement ?? ''), 'utf-8');
        return `Edited ${target} successfully.`;
      }
      if (call.tool === 'search_code') {
        const q = String(call.query || '').replace(/"/g, '\\"');
        return await new Promise((resolve) => {
          const p = spawn(
            'powershell.exe',
            ['-NoProfile', '-Command', `Get-ChildItem -Recurse -File -Exclude *.gguf,*.safetensors,*.png,*.jpg | Select-String -SimpleMatch "${q}" | Select-Object -First 25 | ForEach-Object { "$($_.Path):$($_.LineNumber): $($_.Line.Trim())" }`],
            { cwd: rootDir, windowsHide: true, stdio: 'pipe' }
          );
          let out = '';
          p.stdout?.on('data', (d) => (out += d.toString()));
          p.on('close', () => resolve(out.trim() || 'No matches found.'));
        });
      }
      if (call.tool === 'run_command') {
        return await new Promise((resolve) => {
          const p = spawn('powershell.exe', ['-NoProfile', '-Command', String(call.command || '')], {
            cwd: rootDir,
            windowsHide: true,
            stdio: 'pipe',
          });
          let out = '';
          p.stdout?.on('data', (d) => (out += d.toString()));
          p.stderr?.on('data', (d) => (out += d.toString()));
          const timer = setTimeout(() => p.kill(), 25000);
          p.on('close', (code) => {
            clearTimeout(timer);
            resolve(`Exit code ${code}:\n${out.slice(-4000)}`);
          });
        });
      }
      return `Unknown tool: ${call.tool}`;
    } catch (e) {
      return `Tool error: ${e.message}`;
    }
  }

  try {
    for (let step = 0; step < Math.min(Number(maxSteps) || 6, 10); step++) {
      const reply = await chatCompletion({
        endpoint: cfg.endpoint,
        model: cfg.model,
        messages,
        temperature: 0.2,
        section: 'coding',
      });
      const match = reply.match(/<tool>([\s\S]*?)<\/tool>/i);
      if (!match) {
        finalAnswer = reply;
        break;
      }
      messages.push({ role: 'assistant', content: reply });
      let obs = '';
      let parsedCall = null;
      try {
        parsedCall = JSON.parse(match[1].trim());
        obs = await execTool(parsedCall);
      } catch (e) {
        obs = `Invalid tool JSON: ${e.message}`;
      }
      trace.push({ step: step + 1, tool: parsedCall?.tool || 'parse_error', args: parsedCall, observation: obs.slice(0, 600) });
      messages.push({ role: 'user', content: `Tool observation:\n${obs}` });
      finalAnswer = reply;
    }
    res.json({ ok: true, reply: finalAnswer, trace });
  } catch (err) {
    res.status(502).json({ error: err.message, trace });
  }
});

app.get('/api/code/tree', (req, res) => {
  const dir = typeof req.query.dir === 'string' && req.query.dir ? req.query.dir : path.join(__dirname, '..');
  if (!fs.existsSync(dir)) return res.status(404).json({ error: 'Directory not found' });
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => !['node_modules', '.git', 'dist', '.venv', '__pycache__'].includes(e.name))
    .map((e) => ({ name: e.name, isDir: e.isDirectory(), path: path.join(dir, e.name) }))
    .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name));
  const agentsMdPath = path.join(dir, 'AGENTS.md');
  const agentsMd = fs.existsSync(agentsMdPath) ? fs.readFileSync(agentsMdPath, 'utf-8') : '';
  res.json({ dir, parent: path.dirname(dir), entries, hasAgentsMd: Boolean(agentsMd), agentsMd });
});

app.get('/api/code/file', (req, res) => {
  const filePath = typeof req.query.path === 'string' ? req.query.path : '';
  if (!filePath || !fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found' });
  res.json({ path: filePath, content: fs.readFileSync(filePath, 'utf-8') });
});

app.post('/api/code/file', (req, res) => {
  const { path: filePath, content } = req.body || {};
  if (!filePath) return res.status(400).json({ error: 'path required' });
  fs.writeFileSync(filePath, content ?? '', 'utf-8');
  res.json({ ok: true });
});

app.post('/api/code/project/create', (req, res) => {
  const { name, path: projPath } = req.body || {};
  if (!projPath || !projPath.trim()) return res.status(400).json({ error: 'Project path is required' });
  const cleanPath = projPath.trim();
  fs.mkdirSync(cleanPath, { recursive: true });
  const agentsFile = path.join(cleanPath, 'AGENTS.md');
  if (!fs.existsSync(agentsFile)) {
    fs.writeFileSync(
      agentsFile,
      `# AGENTS.md — ${name || path.basename(cleanPath)}\n\n## Rules\n- Keep changes minimal, modular, and verified with tests or build checks.\n- Never hardcode secrets.\n`,
      'utf-8'
    );
  }
  res.json({ ok: true, name: (name || path.basename(cleanPath)).trim(), path: cleanPath });
});

app.post('/api/code/run', (req, res) => {
  const { command, cwd } = req.body || {};
  if (!command) return res.status(400).json({ error: 'command required' });
  const proc = spawn('powershell.exe', ['-NoProfile', '-Command', command], {
    cwd: cwd && fs.existsSync(cwd) ? cwd : path.join(__dirname, '..'),
    windowsHide: true,
    stdio: 'pipe',
  });
  let output = '';
  proc.stdout?.on('data', (d) => (output += d.toString()));
  proc.stderr?.on('data', (d) => (output += d.toString()));
  const timer = setTimeout(() => {
    proc.kill();
  }, 30000);
  proc.on('close', (code) => {
    clearTimeout(timer);
    res.json({ code, output: output.slice(-12000) });
  });
});

const PORT = Number(process.env.PORT || 3141);
app.listen(PORT, '127.0.0.1', () => {
  console.log(`Aether Studio backend listening on http://127.0.0.1:${PORT}`);
  autoStartOnBoot();
});
