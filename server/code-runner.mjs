import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

const MAX_OUTPUT_CHARS = 32000;

export function runCodeSnippet({ language = 'javascript', code = '', cwd = process.cwd(), timeoutMs = 15000 }) {
  return new Promise((resolve) => {
    const lang = String(language || 'javascript').toLowerCase();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-runner-'));
    let cmd = '';
    let args = [];
    let tmpFile = '';

    if (lang === 'javascript' || lang === 'js' || lang === 'node') {
      tmpFile = path.join(tmpDir, 'snippet.mjs');
      fs.writeFileSync(tmpFile, String(code || ''), 'utf-8');
      cmd = process.execPath;
      args = [tmpFile];
    } else if (lang === 'python' || lang === 'py') {
      tmpFile = path.join(tmpDir, 'snippet.py');
      fs.writeFileSync(tmpFile, String(code || ''), 'utf-8');
      cmd = process.platform === 'win32' ? 'python' : 'python3';
      args = [tmpFile];
    } else if (lang === 'powershell' || lang === 'ps1') {
      tmpFile = path.join(tmpDir, 'snippet.ps1');
      fs.writeFileSync(tmpFile, String(code || ''), 'utf-8');
      cmd = 'powershell';
      args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tmpFile];
    } else {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      return resolve({ ok: false, exitCode: 1, stdout: '', stderr: `Unsupported language: ${lang}`, durationMs: 0 });
    }

    const startedAt = Date.now();
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const child = spawn(cmd, args, { cwd, windowsHide: true });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGKILL');
      } catch {}
    }, Math.min(Math.max(Number(timeoutMs) || 15000, 1000), 60000));

    child.stdout.on('data', (chunk) => {
      if (stdout.length < MAX_OUTPUT_CHARS) stdout += chunk.toString('utf-8');
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < MAX_OUTPUT_CHARS) stderr += chunk.toString('utf-8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      fs.rmSync(tmpDir, { recursive: true, force: true });
      resolve({
        ok: false,
        exitCode: 1,
        stdout,
        stderr: `${stderr}\n${err.message}`.trim(),
        durationMs: Date.now() - startedAt,
      });
    });

    child.on('close', (exitCode) => {
      clearTimeout(timer);
      fs.rmSync(tmpDir, { recursive: true, force: true });
      resolve({
        ok: exitCode === 0 && !timedOut,
        exitCode: exitCode ?? 1,
        timedOut,
        stdout,
        stderr: timedOut ? `${stderr}\nExecution timed out after ${timeoutMs}ms`.trim() : stderr,
        durationMs: Date.now() - startedAt,
      });
    });
  });
}

export function createDevServerManager() {
  const servers = new Map(); // id -> { id, name, command, cwd, proc, logs, status, startedAt, exitCode }

  function startServer({ name = 'Dev Server', command, cwd = process.cwd() }) {
    const cmdText = String(command || '').trim();
    if (!cmdText) throw new Error('Command is required');
    const id = crypto.randomUUID().slice(0, 8);
    const isWin = process.platform === 'win32';
    const proc = spawn(isWin ? 'cmd.exe' : 'sh', isWin ? ['/c', cmdText] : ['-c', cmdText], {
      cwd,
      windowsHide: true,
    });

    const entry = {
      id,
      name: String(name || cmdText).slice(0, 80),
      command: cmdText,
      cwd,
      status: 'running',
      startedAt: new Date().toISOString(),
      exitCode: null,
      logs: [],
      proc,
    };

    const pushLog = (line) => {
      entry.logs.push(line);
      if (entry.logs.length > 200) entry.logs.shift();
    };

    proc.stdout.on('data', (chunk) => {
      for (const line of chunk.toString('utf-8').split(/\r?\n/)) {
        if (line) pushLog(line);
      }
    });
    proc.stderr.on('data', (chunk) => {
      for (const line of chunk.toString('utf-8').split(/\r?\n/)) {
        if (line) pushLog(`[stderr] ${line}`);
      }
    });
    proc.on('close', (code) => {
      entry.status = 'stopped';
      entry.exitCode = code;
      pushLog(`[process exited with code ${code}]`);
    });
    proc.on('error', (err) => {
      entry.status = 'error';
      pushLog(`[error] ${err.message}`);
    });

    servers.set(id, entry);
    return summarize(entry);
  }

  function stopServer(id) {
    const entry = servers.get(id);
    if (!entry) throw new Error('Server session not found');
    try {
      if (process.platform === 'win32' && entry.proc?.pid) {
        spawn('taskkill', ['/pid', String(entry.proc.pid), '/T', '/F'], { windowsHide: true });
      } else {
        entry.proc.kill('SIGTERM');
      }
    } catch {}
    entry.status = 'stopped';
    return summarize(entry);
  }

  function listServers() {
    return Array.from(servers.values()).map(summarize);
  }

  function getServerOutput(id) {
    const entry = servers.get(id);
    if (!entry) throw new Error('Server session not found');
    return { ...summarize(entry), logs: entry.logs };
  }

  function summarize(entry) {
    return {
      id: entry.id,
      name: entry.name,
      command: entry.command,
      cwd: entry.cwd,
      status: entry.status,
      startedAt: entry.startedAt,
      exitCode: entry.exitCode,
      logCount: entry.logs.length,
    };
  }

  return { startServer, stopServer, listServers, getServerOutput };
}
