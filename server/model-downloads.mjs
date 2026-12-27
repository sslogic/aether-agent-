import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

function findIdmExecutable() {
  const candidates = [
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Internet Download Manager', 'IDMan.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Internet Download Manager', 'IDMan.exe'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

export function createModelDownloadManager({ modelsDir }) {
  const activeDownloads = new Map();

  function listDownloads() {
    return Array.from(activeDownloads.values());
  }

  function startDownload({ url, filename, destDir } = {}) {
    if (!url) {
      return { status: 400, error: 'url is required' };
    }
    const targetDir = destDir || modelsDir;
    if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
    const safeName = (filename || path.basename(new URL(url).pathname) || 'model.gguf').replace(
      /[^a-zA-Z0-9._-]/g,
      '_'
    );
    const destPath = path.join(targetDir, safeName);
    const id = `${Date.now()}-${safeName}`;

    const idmExe = findIdmExecutable();
    if (idmExe) {
      spawn(idmExe, ['/d', url, '/p', targetDir, '/f', safeName, '/n'], {
        detached: true,
        stdio: 'ignore',
      }).unref();
      const job = {
        id,
        filename: safeName,
        destPath,
        url,
        status: 'done',
        receivedBytes: 0,
        totalBytes: 0,
        percent: 100,
        error: 'Sent to IDM',
      };
      activeDownloads.set(id, job);
      return { ok: true, id, destPath, via: 'IDM' };
    }

    const job = {
      id,
      filename: safeName,
      destPath,
      url,
      status: 'downloading',
      receivedBytes: 0,
      totalBytes: 0,
      percent: 0,
      error: '',
    };
    activeDownloads.set(id, job);

    (async () => {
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
          if (job.totalBytes > 0) {
            job.percent = Math.round((job.receivedBytes / job.totalBytes) * 100);
          }
        }
        out.end();
        job.status = 'done';
        job.percent = 100;
      } catch (err) {
        job.status = 'error';
        job.error = err.message;
      }
    })();

    return { ok: true, id, destPath };
  }

  return { listDownloads, startDownload };
}
