import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { chatCompletion } from './llama.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.join(__dirname, '..');

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', '.venv', '__pycache__']);
const AGENT_IGNORED_DIRS = new Set([...IGNORED_DIRS].filter((d) => d !== '__pycache__'));
const BINARY_EXTENSIONS = new Set([
  '.gguf', '.safetensors', '.bin', '.pt', '.pth', '.onnx',
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico', '.svg',
  '.mp3', '.wav', '.mp4', '.webm', '.ogg', '.flac',
  '.zip', '.tar', '.gz', '.7z', '.rar', '.pdf',
  '.exe', '.dll', '.so', '.dylib', '.node', '.woff', '.woff2', '.ttf', '.eot',
]);

export function listSkills(homeDir = process.env.USERPROFILE || os.homedir()) {
  const roots = [
    { dir: path.join(homeDir, '.agents', 'skills'), source: 'AI Hero' },
    { dir: path.join(homeDir, '.gemini', 'antigravity', 'builtin', 'skills'), source: 'Antigravity' },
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
  return list;
}

export function readTree(dir) {
  const targetDir = typeof dir === 'string' && dir ? dir : DEFAULT_ROOT_DIR;
  if (!fs.existsSync(targetDir)) return null;
  const entries = fs
    .readdirSync(targetDir, { withFileTypes: true })
    .filter((e) => !IGNORED_DIRS.has(e.name))
    .map((e) => ({ name: e.name, isDir: e.isDirectory(), path: path.join(targetDir, e.name) }))
    .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name));
  const agentsMdPath = path.join(targetDir, 'AGENTS.md');
  const agentsMd = fs.existsSync(agentsMdPath) ? fs.readFileSync(agentsMdPath, 'utf-8') : '';
  return { dir: targetDir, parent: path.dirname(targetDir), entries, hasAgentsMd: Boolean(agentsMd), agentsMd };
}

export function readWorkspaceFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  return { path: filePath, content: fs.readFileSync(filePath, 'utf-8') };
}

export function writeWorkspaceFile(filePath, content) {
  fs.writeFileSync(filePath, content ?? '', 'utf-8');
  return { ok: true };
}

export function searchWorkspaceFiles(dir, query, { maxResults = 60, includeContent = true } = {}) {
  const rootDir = typeof dir === 'string' && dir && fs.existsSync(dir) ? dir : DEFAULT_ROOT_DIR;
  const q = String(query || '').trim();
  if (!q) return { dir: rootDir, query: '', matches: [], truncated: false };
  const qLower = q.toLowerCase();
  const matches = [];
  let truncated = false;
  const maxFileBytes = 512 * 1024;

  function walk(currentDir) {
    if (truncated) return;
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (truncated) return;
      if (IGNORED_DIRS.has(entry.name)) continue;
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(rootDir, fullPath);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;

      if (relPath.toLowerCase().includes(qLower)) {
        matches.push({ path: fullPath, relativePath: relPath, line: 0, text: entry.name, matchType: 'filename' });
        if (matches.length >= maxResults) {
          truncated = true;
          return;
        }
      }

      if (!includeContent) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_EXTENSIONS.has(ext)) continue;

      try {
        const stat = fs.statSync(fullPath);
        if (stat.size > maxFileBytes) continue;
        const text = fs.readFileSync(fullPath, 'utf-8');
        if (text.includes('\u0000')) continue;
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(qLower)) {
            matches.push({
              path: fullPath,
              relativePath: relPath,
              line: i + 1,
              text: lines[i].trim().slice(0, 180),
              matchType: 'content',
            });
            if (matches.length >= maxResults) {
              truncated = true;
              return;
            }
          }
        }
      } catch {
        // skip unreadable files
      }
    }
  }

  walk(rootDir);
  return { dir: rootDir, query: q, matches, truncated };
}

export function previewFileDiff(filePath, { content, target, replacement } = {}) {
  if (!filePath) return { ok: false, error: 'filePath is required' };
  const exists = fs.existsSync(filePath);
  const before = exists ? fs.readFileSync(filePath, 'utf-8') : '';
  let after = before;

  if (typeof content === 'string') {
    after = content;
  } else if (typeof target === 'string') {
    if (!before.includes(target)) {
      return { ok: false, error: `Target text not found in ${filePath}` };
    }
    after = before.replace(target, replacement ?? '');
  }

  const oldLines = before === '' ? [] : before.split(/\r?\n/);
  const newLines = after === '' ? [] : after.split(/\r?\n/);
  const maxLen = Math.max(oldLines.length, newLines.length);
  const diffLines = [];
  let added = 0;
  let removed = 0;

  let i = 0;
  let j = 0;
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      diffLines.push({ type: 'context', oldLine: i + 1, newLine: j + 1, text: oldLines[i] });
      i++;
      j++;
    } else if (j < newLines.length && (i >= oldLines.length || oldLines[i] !== newLines[j])) {
      // Look ahead slightly to see if oldLines[i] matches a nearby new line (insertion)
      const nextNewMatch = i < oldLines.length ? newLines.slice(j + 1, j + 6).indexOf(oldLines[i]) : -1;
      const nextOldMatch = j < newLines.length ? oldLines.slice(i + 1, i + 6).indexOf(newLines[j]) : -1;
      if (nextNewMatch >= 0 && (nextOldMatch < 0 || nextNewMatch <= nextOldMatch)) {
        diffLines.push({ type: 'add', oldLine: null, newLine: j + 1, text: newLines[j] });
        added++;
        j++;
      } else if (i < oldLines.length) {
        diffLines.push({ type: 'remove', oldLine: i + 1, newLine: null, text: oldLines[i] });
        removed++;
        i++;
      } else {
        diffLines.push({ type: 'add', oldLine: null, newLine: j + 1, text: newLines[j] });
        added++;
        j++;
      }
    } else if (i < oldLines.length) {
      diffLines.push({ type: 'remove', oldLine: i + 1, newLine: null, text: oldLines[i] });
      removed++;
      i++;
    }
    if (diffLines.length > maxLen * 2 + 200) break;
  }

  const diffText = diffLines
    .map((l) => (l.type === 'add' ? `+ ${l.text}` : l.type === 'remove' ? `- ${l.text}` : `  ${l.text}`))
    .join('\n');

  return {
    ok: true,
    path: filePath,
    exists,
    hasChanges: added > 0 || removed > 0,
    added,
    removed,
    lines: diffLines,
    diffText,
  };
}

export function createProject({ name, path: projPath }) {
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
  return { ok: true, name: (name || path.basename(cleanPath)).trim(), path: cleanPath };
}

export function runWorkspaceCommand(command, cwd, { timeoutMs = 30000, maxOutputChars = 12000 } = {}) {
  return new Promise((resolve) => {
    const proc = spawn('powershell.exe', ['-NoProfile', '-Command', String(command || '')], {
      cwd: cwd && fs.existsSync(cwd) ? cwd : DEFAULT_ROOT_DIR,
      windowsHide: true,
      stdio: 'pipe',
    });
    let output = '';
    proc.stdout?.on('data', (d) => (output += d.toString()));
    proc.stderr?.on('data', (d) => (output += d.toString()));
    const timer = setTimeout(() => {
      proc.kill();
    }, timeoutMs);
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, output: output.slice(-maxOutputChars) });
    });
  });
}

function buildSystemPrompt({ rootDir, skillContent, agentsMd }) {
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
  return sysParts.join('\n');
}

async function execAgentTool(call, rootDir, changedFiles) {
  const resolveSafe = (p) => (path.isAbsolute(p) ? p : path.join(rootDir, p));
  try {
    if (call.tool === 'list_dir') {
      const target = resolveSafe(call.path || '.');
      const items = fs
        .readdirSync(target, { withFileTypes: true })
        .filter((e) => !AGENT_IGNORED_DIRS.has(e.name))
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
          [
            '-NoProfile',
            '-Command',
            `Get-ChildItem -Recurse -File -Exclude *.gguf,*.safetensors,*.png,*.jpg | Select-String -SimpleMatch "${q}" | Select-Object -First 25 | ForEach-Object { "$($_.Path):$($_.LineNumber): $($_.Line.Trim())" }`,
          ],
          { cwd: rootDir, windowsHide: true, stdio: 'pipe' }
        );
        let out = '';
        p.stdout?.on('data', (d) => (out += d.toString()));
        p.on('close', () => resolve(out.trim() || 'No matches found.'));
      });
    }
    if (call.tool === 'run_command') {
      const { code, output } = await runWorkspaceCommand(call.command, rootDir, {
        timeoutMs: 25000,
        maxOutputChars: 4000,
      });
      return `Exit code ${code}:\n${output}`;
    }
    return `Unknown tool: ${call.tool}`;
  } catch (e) {
    return `Tool error: ${e.message}`;
  }
}

export async function runCodingAgent(options, { onEvent, signal, complete = chatCompletion } = {}) {
  const {
    task,
    cwd,
    activeFile,
    skillContent,
    agentsMd,
    history = [],
    maxSteps = 8,
    maxStepCap = 50,
    summarizeOnLimit = false,
    stripThink = true,
    modelConfig,
  } = options || {};

  const rootDir = cwd && fs.existsSync(cwd) ? cwd : DEFAULT_ROOT_DIR;
  const cfg = modelConfig || { endpoint: 'http://127.0.0.1:8080/v1', model: '' };

  const messages = [
    { role: 'system', content: buildSystemPrompt({ rootDir, skillContent, agentsMd }) },
    ...history.slice(-6),
    { role: 'user', content: `Active file: ${activeFile || 'None'}\nTask: ${task}` },
  ];

  const changedFiles = new Set();
  const trace = [];
  let finalAnswer = '';
  const stepLimit = Math.min(Number(maxSteps) || maxStepCap, maxStepCap);

  try {
    onEvent?.('status', { message: `Thinking with ${cfg.model}...`, step: 1 });
    for (let step = 0; step < stepLimit; step++) {
      if (signal?.aborted) {
        onEvent?.('cancelled', { message: 'Agent stopped by user.' });
        return { ok: false, cancelled: true, reply: '', trace, changedFiles: Array.from(changedFiles) };
      }
      onEvent?.('status', { message: `Step ${step + 1}: Reasoning with ${cfg.model}...`, step: step + 1 });
      const reply = await complete({
        endpoint: cfg.endpoint,
        model: cfg.model,
        messages,
        temperature: 0.2,
        section: 'coding',
      });
      if (signal?.aborted) {
        onEvent?.('cancelled', { message: 'Agent stopped by user.' });
        return { ok: false, cancelled: true, reply: '', trace, changedFiles: Array.from(changedFiles) };
      }
      const match = reply.match(/<tool>([\s\S]*?)<\/tool>/i);
      const thinkMatch = reply.match(/<think>([\s\S]*?)<\/think>/i);
      const preToolThought = match
        ? reply.slice(0, match.index).replace(/<\/?think>/gi, '').trim()
        : thinkMatch
          ? thinkMatch[1].trim()
          : '';
      if (preToolThought) {
        onEvent?.('thought', { step: step + 1, text: preToolThought.slice(0, 2000) });
      }
      if (!match) {
        finalAnswer = stripThink ? reply.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() || reply : reply;
        onEvent?.('done', { reply: finalAnswer, changedFiles: Array.from(changedFiles) });
        return { ok: true, reply: finalAnswer, trace, changedFiles: Array.from(changedFiles) };
      }
      messages.push({ role: 'assistant', content: reply });
      let parsedCall = null;
      let obs = '';
      try {
        parsedCall = JSON.parse(match[1].trim());
        onEvent?.('tool_start', {
          step: step + 1,
          tool: parsedCall.tool,
          args: parsedCall,
          message: `Running ${parsedCall.tool}(${parsedCall.path || parsedCall.command || parsedCall.query || ''})...`,
        });
        obs = await execAgentTool(parsedCall, rootDir, changedFiles);
      } catch (e) {
        obs = `Invalid tool JSON: ${e.message}`;
      }
      onEvent?.('tool_result', {
        step: step + 1,
        tool: parsedCall?.tool || 'parse_error',
        args: parsedCall,
        observation: obs.slice(0, 1200),
      });
      trace.push({
        step: step + 1,
        tool: parsedCall?.tool || 'parse_error',
        args: parsedCall,
        observation: obs.slice(0, 600),
      });
      messages.push({ role: 'user', content: `Tool observation:\n${obs}` });
      finalAnswer = reply;
    }

    if (summarizeOnLimit) {
      onEvent?.('status', { message: 'Final step: Summarizing everything done...', step: stepLimit + 1 });
      messages.push({
        role: 'user',
        content:
          'You have reached the final mandatory summary step. Do NOT call any more tools. Provide a clear, concise summary of: (1) what you investigated, (2) every file you created or edited, (3) verification results, and (4) anything still remaining.',
      });
      const summaryReply = await complete({
        endpoint: cfg.endpoint,
        model: cfg.model,
        messages,
        temperature: 0.2,
        section: 'coding',
      });
      finalAnswer = summaryReply.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() || summaryReply;
      onEvent?.('done', { reply: finalAnswer, changedFiles: Array.from(changedFiles) });
    }

    return { ok: true, reply: finalAnswer, trace, changedFiles: Array.from(changedFiles) };
  } catch (err) {
    err.trace = trace;
    throw err;
  }
}
