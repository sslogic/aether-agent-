import React, { useEffect, useRef, useState } from 'react';
import {
  Code2,
  Folder,
  FileCode,
  Play,
  Save,
  Sparkles,
  Terminal,
  ArrowUp,
  Plus,
  Square,
  MessageSquare,
  CheckCircle2,
  Wrench,
  ChevronDown,
  ChevronRight,
  PanelRight,
  Rocket,
  Upload,
  Image as ImageIcon,
  X,
  Server,
  Search,
  GitCompare,
  RotateCcw,
} from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { ImportedAttachment, formatAttachmentsForPrompt, readFileAsAttachment, resolveGalleryUrl } from '../lib/importBridge';
import { GalleryPickerModal } from './GalleryPickerModal';

interface SkillItem {
  id: string;
  source?: string;
  name: string;
  description: string;
  content: string;
}

interface ToolStep {
  step: number;
  tool: string;
  args?: any;
  observation?: string;
  status: 'running' | 'done';
  durationSec?: number;
}

interface ThreadTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thoughts?: { step: number; text: string }[];
  tools?: ToolStep[];
  changedFiles?: string[];
  elapsedSec?: number;
}

interface CodeThread {
  id: string;
  title: string;
  projectPath: string;
  turns: ThreadTurn[];
  updatedAt: string;
}

function ToolCard({ item }: { item: ToolStep }) {
  const [open, setOpen] = useState(false);
  const argPreview = item.args?.path || item.args?.command || item.args?.query || '';
  return (
    <div
      style={{
        background: 'var(--bg-0)',
        border: '1px solid var(--border)',
        borderRadius: 8,
        padding: '7px 10px',
        fontSize: 12,
      }}
    >
      <div
        className="row"
        style={{ justifyContent: 'space-between', cursor: 'pointer' }}
        onClick={() => setOpen((v) => !v)}
      >
        <div className="row" style={{ gap: 6 }}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <Wrench size={12} color={item.status === 'running' ? '#fbbf24' : '#34d399'} />
          <strong style={{ color: item.status === 'running' ? 'var(--amber)' : 'var(--green)' }}>
            {item.tool}
          </strong>
          {argPreview && (
            <code style={{ color: 'var(--text-2)', fontSize: 11 }}>{String(argPreview).slice(0, 64)}</code>
          )}
        </div>
        <span className="muted" style={{ fontSize: 11 }}>
          {item.status === 'running' ? 'running…' : item.durationSec ? `${item.durationSec.toFixed(1)}s` : 'done'}
        </span>
      </div>
      {open && item.observation && (
        <pre
          style={{
            margin: '8px 0 0',
            padding: 8,
            background: '#050810',
            borderRadius: 6,
            fontSize: 11,
            color: '#cbd5e1',
            overflowX: 'auto',
            maxHeight: 200,
            whiteSpace: 'pre-wrap',
          }}
        >
          {item.observation}
        </pre>
      )}
    </div>
  );
}

export interface PendingGalleryImage {
  id?: string;
  name?: string;
  url?: string;
  dataUrl?: string;
  prompt?: string;
}

interface SearchMatch {
  path: string;
  relativePath: string;
  line: number;
  text: string;
  matchType: 'filename' | 'content';
}

interface DiffLine {
  type: 'context' | 'add' | 'remove';
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

interface DiffPreviewData {
  hasChanges: boolean;
  added: number;
  removed: number;
  lines: DiffLine[];
}

function computeClientDiff(before: string, after: string): DiffPreviewData {
  const oldLines = before === '' ? [] : before.split(/\r?\n/);
  const newLines = after === '' ? [] : after.split(/\r?\n/);
  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let i = 0;
  let j = 0;
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      lines.push({ type: 'context', oldLine: i + 1, newLine: j + 1, text: oldLines[i] });
      i++;
      j++;
    } else if (j < newLines.length) {
      const nextNewMatch = i < oldLines.length ? newLines.slice(j + 1, j + 6).indexOf(oldLines[i]) : -1;
      const nextOldMatch = oldLines.slice(i + 1, i + 6).indexOf(newLines[j]);
      if (nextNewMatch >= 0 && (nextOldMatch < 0 || nextNewMatch <= nextOldMatch)) {
        lines.push({ type: 'add', oldLine: null, newLine: j + 1, text: newLines[j] });
        added++;
        j++;
      } else if (i < oldLines.length) {
        lines.push({ type: 'remove', oldLine: i + 1, newLine: null, text: oldLines[i] });
        removed++;
        i++;
      } else {
        lines.push({ type: 'add', oldLine: null, newLine: j + 1, text: newLines[j] });
        added++;
        j++;
      }
    } else if (i < oldLines.length) {
      lines.push({ type: 'remove', oldLine: i + 1, newLine: null, text: oldLines[i] });
      removed++;
      i++;
    }
  }
  return { hasChanges: added > 0 || removed > 0, added, removed, lines };
}

export function CodingStudioSection({
  lockedProjectPath,
  integratorMode = false,
  pendingImport,
  onConsumeImport,
  pendingGalleryImage,
  onConsumeGalleryImage,
}: {
  lockedProjectPath?: string;
  integratorMode?: boolean;
  pendingImport?: ImportedAttachment | null;
  onConsumeImport?: () => void;
  pendingGalleryImage?: PendingGalleryImage | null;
  onConsumeGalleryImage?: () => void;
}) {
  const defaultRoot = lockedProjectPath || '.';
  const [dir, setDir] = useState(defaultRoot);
  const [parentDir, setParentDir] = useState('');
  const [entries, setEntries] = useState<{ name: string; isDir: boolean; path: string }[]>([]);
  const [projects, setProjects] = useState<{ id: string; name: string; path: string }[]>([]);
  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjPath, setNewProjPath] = useState('C:\\Projects\\my-app');
  const [agentsMd, setAgentsMd] = useState('');

  const [threads, setThreads] = useState<CodeThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState('');

  const [skills, setSkills] = useState<SkillItem[]>([]);
  const [selectedSkillId, setSelectedSkillId] = useState<string>('tdd');
  const [prompt, setPrompt] = useState('');

  // Live streaming status + timer
  const [running, setRunning] = useState(false);
  const [liveStatus, setLiveStatus] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [liveThoughts, setLiveThoughts] = useState<{ step: number; text: string }[]>([]);
  const [liveTools, setLiveTools] = useState<ToolStep[]>([]);
  const startTimeRef = useRef<number>(0);
  const timelineEndRef = useRef<HTMLDivElement>(null);

  // Right drawer (Files + Editor + Terminal + Runner/Cookbook)
  const [showDrawer, setShowDrawer] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'files' | 'terminal' | 'runner'>('files');
  const [activeFile, setActiveFile] = useState('');
  const [code, setCode] = useState('');
  const [originalCode, setOriginalCode] = useState('');
  const [showDiffPreview, setShowDiffPreview] = useState(false);
  const [diffData, setDiffData] = useState<DiffPreviewData | null>(null);
  const [saveMsg, setSaveMsg] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchMatch[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchTruncated, setSearchTruncated] = useState(false);
  const [cmd, setCmd] = useState('npx tsc --noEmit; npm run build');
  const [termOut, setTermOut] = useState('');
  const [termBusy, setTermBusy] = useState(false);

  // Session imports (device files + gallery images)
  const [sessionAttachments, setSessionAttachments] = useState<ImportedAttachment[]>([]);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const sessionFileRef = useRef<HTMLInputElement>(null);

  // Odysseus Quick Code Runner & Dev Server (Cookbook)
  const [runnerLang, setRunnerLang] = useState<'javascript' | 'python' | 'powershell'>('javascript');
  const [runnerCode, setRunnerCode] = useState('console.log("Hello from Aether Code Runner!");');
  const [runnerOut, setRunnerOut] = useState('');
  const [runnerBusy, setRunnerBusy] = useState(false);
  const [devServers, setDevServers] = useState<{ id: string; name: string; command: string; status: string; logCount: number }[]>([]);
  const [newServerCmd, setNewServerCmd] = useState('npm run check');
  const [selectedServerLogs, setSelectedServerLogs] = useState<string[]>([]);

  useEffect(() => {
    if (pendingImport) {
      setSessionAttachments((prev) => [...prev, pendingImport]);
      onConsumeImport?.();
    }
  }, [pendingImport]);

  useEffect(() => {
    if (pendingGalleryImage) {
      const imageUrl = pendingGalleryImage.dataUrl || pendingGalleryImage.url || '';
      const att: ImportedAttachment = {
        id: pendingGalleryImage.id || crypto.randomUUID(),
        kind: 'image',
        name: pendingGalleryImage.name || pendingGalleryImage.prompt?.slice(0, 32) || 'Gallery Image',
        imageUrl,
        source: 'gallery',
      };
      setSessionAttachments((prev) => [...prev, att]);
      onConsumeGalleryImage?.();
    }
  }, [pendingGalleryImage]);

  async function refreshDevServers() {
    const res = await apiGet<{ servers: any[] }>('/coding/servers').catch(() => ({ servers: [] }));
    setDevServers(res.servers || []);
  }

  async function runQuickSnippet() {
    setRunnerBusy(true);
    try {
      const res = await apiPost<any>('/coding/run-snippet', { language: runnerLang, code: runnerCode, cwd: dir });
      setRunnerOut(
        `[exit ${res.exitCode} · ${res.durationMs}ms]\n${res.stdout || ''}${res.stderr ? `\n--- stderr ---\n${res.stderr}` : ''}`.trim()
      );
    } catch (e: any) {
      setRunnerOut(`Error: ${e.message}`);
    } finally {
      setRunnerBusy(false);
    }
  }

  async function startDevServer() {
    if (!newServerCmd.trim()) return;
    await apiPost('/coding/servers/start', { name: newServerCmd.trim().slice(0, 40), command: newServerCmd.trim(), cwd: dir });
    await refreshDevServers();
  }

  async function stopDevServer(id: string) {
    await apiPost(`/coding/servers/${id}/stop`, {});
    await refreshDevServers();
  }

  async function viewServerOutput(id: string) {
    const res = await apiGet<{ logs: string[] }>(`/coding/servers/${id}/output`);
    setSelectedServerLogs(res.logs || []);
  }

  async function loadTree(targetDir: string) {
    try {
      const res = await apiGet<any>(`/code/tree?dir=${encodeURIComponent(targetDir)}`);
      setDir(res.dir);
      setParentDir(res.parent);
      setEntries(res.entries || []);
      setAgentsMd(res.agentsMd || '');
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadTree(defaultRoot);
    apiGet<SkillItem[]>('/code/skills')
      .then((list) => {
        setSkills(list);
        if (list.length > 0 && !list.some((s) => s.id === 'tdd')) setSelectedSkillId(list[0].id);
      })
      .catch(() => {});

    apiGet<any[]>('/store/code_projects')
      .then((list) => {
        if (list.length > 0) setProjects(list);
        else {
          const defaults = [
            { id: 'aether', name: 'Aether Studio', path: '.' },
          ];
          setProjects(defaults);
          apiPost('/store/code_projects', defaults).catch(() => {});
        }
      })
      .catch(() => {});

    apiGet<CodeThread[]>('/store/code_threads')
      .then((list) => {
        if (list.length > 0) {
          setThreads(list);
          setActiveThreadId(list[0].id);
        } else {
          const init: CodeThread = {
            id: crypto.randomUUID(),
            title: integratorMode ? 'Integrate New Feature' : 'New Coding Thread',
            projectPath: defaultRoot,
            turns: [],
            updatedAt: new Date().toISOString(),
          };
          setThreads([init]);
          setActiveThreadId(init.id);
        }
      })
      .catch(() => {});
  }, [defaultRoot]);

  // Live 0.1s Thinking timer
  useEffect(() => {
    if (!running) return;
    startTimeRef.current = Date.now();
    setElapsedSec(0);
    const id = setInterval(() => {
      setElapsedSec((Date.now() - startTimeRef.current) / 1000);
    }, 100);
    return () => clearInterval(id);
  }, [running]);

  useEffect(() => {
    timelineEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [threads, liveTools, liveStatus]);

  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];

  function persistThreads(next: CodeThread[]) {
    setThreads(next);
    apiPost('/store/code_threads', next).catch(() => {});
  }

  function createNewThread(projectPath = dir) {
    const t: CodeThread = {
      id: crypto.randomUUID(),
      title: integratorMode ? 'Feature Integration' : 'New Thread',
      projectPath,
      turns: [],
      updatedAt: new Date().toISOString(),
    };
    persistThreads([t, ...threads]);
    setActiveThreadId(t.id);
  }

  async function openFile(filePath: string) {
    try {
      const res = await apiGet<{ path: string; content: string }>(`/code/file?path=${encodeURIComponent(filePath)}`);
      setActiveFile(res.path);
      setCode(res.content);
      setOriginalCode(res.content);
      setShowDiffPreview(false);
      setDiffData(null);
      setSaveMsg('');
      setShowDrawer(true);
      setDrawerTab('files');
    } catch (e: any) {
      setSaveMsg(e.message);
    }
  }

  async function saveFile() {
    if (!activeFile) return;
    await apiPost('/code/file', { path: activeFile, content: code });
    setOriginalCode(code);
    setShowDiffPreview(false);
    setDiffData(null);
    setSaveMsg(`Saved ${activeFile.split(/[\\/]/).pop()}`);
  }

  async function toggleDiffPreview() {
    if (!activeFile) return;
    if (showDiffPreview) {
      setShowDiffPreview(false);
      return;
    }
    try {
      const res = await apiPost<DiffPreviewData & { ok?: boolean }>('/code/diff', { path: activeFile, content: code });
      if (res && Array.isArray(res.lines)) {
        setDiffData(res);
      } else {
        setDiffData(computeClientDiff(originalCode, code));
      }
    } catch {
      setDiffData(computeClientDiff(originalCode, code));
    }
    setShowDiffPreview(true);
  }

  async function runWorkspaceSearch() {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearchTruncated(false);
      return;
    }
    setSearchBusy(true);
    try {
      const res = await apiGet<{ matches: SearchMatch[]; truncated?: boolean }>(
        `/code/search?dir=${encodeURIComponent(dir)}&q=${encodeURIComponent(q)}`
      );
      setSearchResults(res.matches || []);
      setSearchTruncated(Boolean(res.truncated));
    } catch {
      setSearchResults([]);
      setSearchTruncated(false);
    } finally {
      setSearchBusy(false);
    }
  }

  async function runTerminal(customCmd?: string) {
    const toRun = customCmd || cmd;
    if (!toRun.trim() || termBusy) return;
    setShowDrawer(true);
    setDrawerTab('terminal');
    setTermBusy(true);
    setTermOut(`> ${toRun}\nRunning...`);
    try {
      const res = await apiPost<{ code: number; output: string }>('/code/run', { command: toRun, cwd: dir });
      setTermOut(`> ${toRun} (exit ${res.code})\n${res.output}`);
    } catch (e: any) {
      setTermOut(`Error: ${e.message}`);
    } finally {
      setTermBusy(false);
    }
  }

  async function stopAgent() {
    await apiPost('/code/agent/cancel').catch(() => {});
    setRunning(false);
    setLiveStatus('Stopped by user.');
  }

  async function sendTask(overridePrompt?: string) {
    const baseText = (overridePrompt ?? prompt).trim();
    const attachBlock = formatAttachmentsForPrompt(sessionAttachments);
    const taskText = [baseText, attachBlock].filter(Boolean).join('\n\n').trim();
    if (!taskText || running || !activeThread) return;
    setPrompt('');
    setSessionAttachments([]);
    setRunning(true);
    setLiveThoughts([]);
    setLiveTools([]);
    setLiveStatus('Thinking…');

    const userTurn: ThreadTurn = { id: crypto.randomUUID(), role: 'user', content: taskText };
    const updatedTitle = activeThread.turns.length === 0 ? taskText.slice(0, 42) : activeThread.title;
    const withUser = threads.map((t) =>
      t.id === activeThread.id ? { ...t, title: updatedTitle, turns: [...t.turns, userTurn], updatedAt: new Date().toISOString() } : t
    );
    persistThreads(withUser);

    const activeSkill = skills.find((s) => s.id === selectedSkillId);
    const history = activeThread.turns.slice(-6).map((t) => ({ role: t.role, content: t.content }));
    const collectedTools: ToolStep[] = [];
    const collectedThoughts: { step: number; text: string }[] = [];
    let toolStartMs = Date.now();

    try {
      const response = await fetch('http://127.0.0.1:3141/api/code/agent/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: integratorMode
            ? `Integrate this new feature directly into Aether Studio (${dir}), then run "npx tsc --noEmit" and "npm run build" to verify:\n\n${taskText}`
            : taskText,
          cwd: dir,
          activeFile,
          skillContent: activeSkill?.content || '',
          agentsMd,
          history,
          maxSteps: 50,
        }),
      });

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalReply = '';
      let finalChanged: string[] = [];

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';
          for (const chunk of parts) {
            const line = chunk.trim();
            if (!line.startsWith('data:')) continue;
            try {
              const ev = JSON.parse(line.slice(5).trim());
              if (ev.type === 'status') {
                setLiveStatus(ev.message || 'Thinking…');
              } else if (ev.type === 'thought') {
                collectedThoughts.push({ step: ev.step, text: ev.text });
                setLiveThoughts([...collectedThoughts]);
              } else if (ev.type === 'tool_start') {
                toolStartMs = Date.now();
                setLiveStatus(ev.message || `Running ${ev.tool}…`);
                const stepObj: ToolStep = { step: ev.step, tool: ev.tool, args: ev.args, status: 'running' };
                collectedTools.push(stepObj);
                setLiveTools([...collectedTools]);
              } else if (ev.type === 'tool_result') {
                const idx = collectedTools.findIndex((x) => x.step === ev.step && x.status === 'running');
                const dur = (Date.now() - toolStartMs) / 1000;
                if (idx >= 0) {
                  collectedTools[idx] = { ...collectedTools[idx], observation: ev.observation, status: 'done', durationSec: dur };
                } else {
                  collectedTools.push({ step: ev.step, tool: ev.tool, args: ev.args, observation: ev.observation, status: 'done', durationSec: dur });
                }
                setLiveTools([...collectedTools]);
              } else if (ev.type === 'done') {
                finalReply = ev.reply || 'Done.';
                finalChanged = ev.changedFiles || [];
              } else if (ev.type === 'cancelled') {
                finalReply = '⏹ Agent stopped by user.';
              } else if (ev.type === 'error') {
                finalReply = `Error: ${ev.error}`;
              }
            } catch {
              // ignore partial JSON
            }
          }
        }
      }

      const totalSec = (Date.now() - startTimeRef.current) / 1000;
      const assistantTurn: ThreadTurn = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: finalReply || 'Finished.',
        thoughts: collectedThoughts,
        tools: collectedTools,
        changedFiles: finalChanged,
        elapsedSec: totalSec,
      };
      persistThreads(
        withUser.map((t) =>
          t.id === activeThread.id ? { ...t, turns: [...t.turns, assistantTurn], updatedAt: new Date().toISOString() } : t
        )
      );
      loadTree(dir);
      if (activeFile) openFile(activeFile);
    } catch (e: any) {
      const errTurn: ThreadTurn = { id: crypto.randomUUID(), role: 'assistant', content: `Error: ${e.message}` };
      persistThreads(withUser.map((t) => (t.id === activeThread.id ? { ...t, turns: [...t.turns, errTurn] } : t)));
    } finally {
      setRunning(false);
      setLiveStatus('');
      setLiveThoughts([]);
      setLiveTools([]);
    }
  }

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: showDrawer ? '230px 1fr 380px' : '230px 1fr',
        gap: 12,
        height: 'calc(100vh - 94px)',
        overflow: 'hidden',
      }}
    >
      {/* Left Sidebar: Projects + Threads (Codex-style) */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 10, overflowY: 'auto' }}>
        <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }} onClick={() => createNewThread()}>
          <Plus size={14} /> {integratorMode ? 'New Feature Task' : 'New Thread'}
        </button>

        {!integratorMode && (
          <div>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
              <span className="muted" style={{ fontSize: 10, letterSpacing: 0.7 }}>PROJECTS</span>
              <button
                className="btn"
                style={{ padding: '1px 6px', fontSize: 10 }}
                onClick={() => setShowNewProject((v) => !v)}
              >
                + New
              </button>
            </div>
            {showNewProject && (
              <div style={{ background: 'var(--bg-0)', padding: 8, borderRadius: 8, border: '1px solid var(--border)', marginBottom: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <input
                  className="input"
                  style={{ fontSize: 11, padding: '5px 7px' }}
                  placeholder="Project Name (e.g. My App)"
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                />
                <input
                  className="input"
                  style={{ fontSize: 11, padding: '5px 7px' }}
                  placeholder="Folder Path (e.g. C:\Projects\my-app)"
                  value={newProjPath}
                  onChange={(e) => setNewProjPath(e.target.value)}
                />
                <button
                  className="btn btn-primary"
                  style={{ padding: '4px 8px', fontSize: 11, justifyContent: 'center' }}
                  onClick={async () => {
                    if (!newProjPath.trim()) return;
                    const created = await apiPost<{ name: string; path: string }>('/code/project/create', {
                      name: newProjName.trim(),
                      path: newProjPath.trim(),
                    });
                    const next = [{ id: crypto.randomUUID(), name: created.name, path: created.path }, ...projects];
                    setProjects(next);
                    apiPost('/store/code_projects', next).catch(() => {});
                    setShowNewProject(false);
                    setNewProjName('');
                    loadTree(created.path);
                    createNewThread(created.path);
                  }}
                >
                  Create & Open
                </button>
              </div>
            )}
            {projects.map((p) => (
              <button
                key={p.id}
                className={`nav-btn ${dir.toLowerCase() === p.path.toLowerCase() ? 'active' : ''}`}
                style={{ padding: '6px 8px', fontSize: 12 }}
                onClick={() => loadTree(p.path)}
              >
                <Folder size={13} color="#fbbf24" />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
              </button>
            ))}
          </div>
        )}

        <div style={{ flex: 1, overflowY: 'auto' }}>
          <div className="muted" style={{ fontSize: 10, letterSpacing: 0.7, marginBottom: 4 }}>THREADS</div>
          {threads.map((t) => (
            <button
              key={t.id}
              className={`nav-btn ${t.id === activeThread?.id ? 'active' : ''}`}
              style={{ padding: '6px 8px', fontSize: 12 }}
              onClick={() => setActiveThreadId(t.id)}
            >
              <MessageSquare size={12} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Center: Live Codex Agent Timeline + Bottom Composer */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden' }}>
        {/* Header Bar */}
        <div
          className="row"
          style={{
            justifyContent: 'space-between',
            padding: '10px 14px',
            borderBottom: '1px solid var(--border)',
            background: 'var(--bg-2)',
          }}
        >
          <div className="row" style={{ gap: 8 }}>
            {integratorMode ? <Rocket size={16} color="#38bdf8" /> : <Code2 size={16} color="#38bdf8" />}
            <strong>{integratorMode ? 'Feature Integrator (Aether Studio Self-Upgrade)' : dir.split(/[\\/]/).pop()}</strong>
            <span className={`badge ${agentsMd ? 'badge-green' : 'badge-amber'}`}>
              {agentsMd ? 'AGENTS.md Active' : 'No AGENTS.md'}
            </span>
          </div>
          <div className="row" style={{ gap: 6 }}>
            {integratorMode && (
              <button className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => runTerminal('npx tsc --noEmit; npm run build')}>
                <CheckCircle2 size={13} /> Verify Build
              </button>
            )}
            <button className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => setShowDrawer((v) => !v)}>
              <PanelRight size={13} /> {showDrawer ? 'Hide Files/Term' : 'Files & Terminal'}
            </button>
          </div>
        </div>

        {/* Scrollable Conversation Timeline */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {(!activeThread || activeThread.turns.length === 0) && !running && (
            <div style={{ margin: 'auto', maxWidth: 540, textAlign: 'center' }}>
              <h3 style={{ margin: '0 0 8px' }}>
                {integratorMode ? 'Integrate New Features into Aether Studio' : 'Codex-Style Local Coding Harness'}
              </h3>
              <p className="muted" style={{ fontSize: 13, marginBottom: 14 }}>
                {integratorMode
                  ? 'Describe any new section, tool, button, or workflow you want added to Aether Studio. The agent will edit the codebase and run tsc + vite build automatically.'
                  : 'Ask the agent to build features, fix bugs, write tests (TDD), or refactor. Every tool call and thinking timer streams live.'}
              </p>
              {integratorMode && (
                <div className="row" style={{ justifyContent: 'center' }}>
                  {[
                    'Add a Voice Notes section with local audio recording',
                    'Add a Prompt Library section to save reusable prompts',
                    'Add a dark/light theme toggle in the top bar',
                  ].map((idea) => (
                    <button key={idea} className="btn" style={{ fontSize: 12 }} onClick={() => setPrompt(idea)}>
                      + {idea}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeThread?.turns.map((turn) => (
            <div
              key={turn.id}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                alignSelf: turn.role === 'user' ? 'flex-end' : 'stretch',
                maxWidth: turn.role === 'user' ? '80%' : '100%',
              }}
            >
              {turn.role === 'user' ? (
                <div
                  style={{
                    background: 'rgba(56, 189, 248, 0.16)',
                    border: '1px solid rgba(56, 189, 248, 0.35)',
                    borderRadius: 12,
                    padding: '10px 14px',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {turn.content}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {turn.elapsedSec !== undefined && (
                    <span className="muted" style={{ fontSize: 11 }}>
                      Thought & worked for {turn.elapsedSec.toFixed(1)}s
                    </span>
                  )}
                  {turn.thoughts && turn.thoughts.length > 0 && (
                    <details style={{ background: '#070b14', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', fontSize: 12 }}>
                      <summary style={{ cursor: 'pointer', color: 'var(--text-2)', fontWeight: 600 }}>
                        Train of Thought ({turn.thoughts.length} step{turn.thoughts.length > 1 ? 's' : ''})
                      </summary>
                      <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6, whiteSpace: 'pre-wrap', color: 'var(--text-2)', fontSize: 11 }}>
                        {turn.thoughts.map((th, i) => (
                          <div key={i}><strong>Step {th.step}:</strong> {th.text}</div>
                        ))}
                      </div>
                    </details>
                  )}
                  {turn.tools && turn.tools.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {turn.tools.map((toolItem, i) => (
                        <ToolCard key={i} item={toolItem} />
                      ))}
                    </div>
                  )}
                  <div
                    style={{
                      background: 'var(--bg-0)',
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: '12px 14px',
                      whiteSpace: 'pre-wrap',
                      lineHeight: 1.6,
                    }}
                  >
                    {turn.content}
                  </div>
                  {turn.changedFiles && turn.changedFiles.length > 0 && (
                    <div className="row" style={{ gap: 6 }}>
                      <span className="muted" style={{ fontSize: 11 }}>Modified:</span>
                      {turn.changedFiles.map((f) => (
                        <button key={f} className="btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => openFile(f)}>
                          <FileCode size={11} /> {f.split(/[\\/]/).pop()}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}

          {/* Live Thinking… + Timer + Streaming Tool Cards */}
          {running && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div
                className="row"
                style={{
                  background: 'rgba(56, 189, 248, 0.1)',
                  border: '1px solid rgba(56, 189, 248, 0.35)',
                  borderRadius: 10,
                  padding: '8px 12px',
                  justifyContent: 'space-between',
                }}
              >
                <div className="row" style={{ gap: 8 }}>
                  <Sparkles size={14} color="#38bdf8" />
                  <strong style={{ color: 'var(--accent)', fontSize: 13 }}>
                    Thinking… {liveStatus}
                  </strong>
                </div>
                <span className="badge badge-blue" style={{ fontFamily: 'Consolas, monospace' }}>
                  {elapsedSec.toFixed(1)}s
                </span>
              </div>
              {liveThoughts.length > 0 && (
                <div style={{ background: '#070b14', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', fontSize: 11, color: 'var(--text-2)', whiteSpace: 'pre-wrap' }}>
                  <div style={{ fontWeight: 600, marginBottom: 4, color: 'var(--accent)' }}>Live Train of Thought</div>
                  {liveThoughts.map((th, i) => (
                    <div key={i} style={{ marginBottom: 4 }}><strong>Step {th.step}:</strong> {th.text}</div>
                  ))}
                </div>
              )}
              {liveTools.map((toolItem, i) => (
                <ToolCard key={i} item={toolItem} />
              ))}
            </div>
          )}
          <div ref={timelineEndRef} />
        </div>

        {/* Codex-style Bottom Composer */}
        <div style={{ padding: 12, borderTop: '1px solid var(--border)', background: 'var(--bg-2)' }}>
          <div className="row" style={{ marginBottom: 8, justifyContent: 'space-between' }}>
            <select
              className="select"
              style={{ width: 260, padding: '4px 8px', fontSize: 12 }}
              value={selectedSkillId}
              onChange={(e) => setSelectedSkillId(e.target.value)}
            >
              <option value="">No Skill (General Coding)</option>
              {skills.map((s) => (
                <option key={s.id} value={s.id}>[{s.source || 'AI Hero'}] {s.name}</option>
              ))}
            </select>
            <span className="muted" style={{ fontSize: 11 }}>
              Tools: read_file • write_file • edit_file • search_code • run_command
            </span>
          </div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
            <input
              ref={sessionFileRef}
              type="file"
              multiple
              style={{ display: 'none' }}
              onChange={async (e) => {
                const files = Array.from(e.target.files || []);
                for (const f of files) {
                  const att = await readFileAsAttachment(f);
                  setSessionAttachments((prev) => [...prev, att]);
                }
                e.currentTarget.value = '';
              }}
            />
            <button className="btn" style={{ padding: '3px 8px', fontSize: 11 }} onClick={() => sessionFileRef.current?.click()}>
              <Upload size={12} /> Import File
            </button>
            <button className="btn" style={{ padding: '3px 8px', fontSize: 11 }} onClick={() => setGalleryOpen(true)}>
              <ImageIcon size={12} /> Import from Gallery
            </button>
            {sessionAttachments.map((att) => (
              <span key={att.id} className="badge badge-blue" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
                {att.kind === 'image' && att.imageUrl ? (
                  <img
                    src={resolveGalleryUrl(att.imageUrl)}
                    alt={att.name}
                    style={{ width: 16, height: 16, objectFit: 'cover', borderRadius: 3 }}
                  />
                ) : (
                  <span>{att.kind === 'image' ? '🖼' : '📄'}</span>
                )}
                {att.name}
                <X size={11} style={{ cursor: 'pointer' }} onClick={() => setSessionAttachments((p) => p.filter((x) => x.id !== att.id))} />
              </span>
            ))}
          </div>
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <textarea
              className="textarea"
              style={{ flex: 1, minHeight: 58, maxHeight: 140 }}
              placeholder={
                integratorMode
                  ? 'Describe the new feature to integrate into Aether Studio...'
                  : 'Ask Codex to edit files, run tests, or fix bugs... (Enter to send, Shift+Enter for newline)'
              }
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendTask();
                }
              }}
            />
            {running ? (
              <button className="btn btn-danger" style={{ height: 42 }} onClick={stopAgent}>
                <Square size={14} /> Stop
              </button>
            ) : (
              <button className="btn btn-primary" style={{ height: 42 }} onClick={() => sendTask()} disabled={!prompt.trim() && sessionAttachments.length === 0}>
                <Play size={14} /> Run
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Right Drawer: Files / Editor / Terminal */}
      {showDrawer && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 10, overflow: 'hidden' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row" style={{ gap: 6 }}>
              <button className={`btn ${drawerTab === 'files' ? 'btn-primary' : ''}`} style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => setDrawerTab('files')}>
                Files & Editor
              </button>
              <button className={`btn ${drawerTab === 'terminal' ? 'btn-primary' : ''}`} style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => setDrawerTab('terminal')}>
                <Terminal size={12} /> Terminal
              </button>
              <button className={`btn ${drawerTab === 'runner' ? 'btn-primary' : ''}`} style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => { setDrawerTab('runner'); refreshDevServers(); }}>
                <Server size={12} /> Runner
              </button>
            </div>
            {drawerTab === 'files' && parentDir && (
              <button className="btn" style={{ padding: '2px 6px', fontSize: 11 }} onClick={() => loadTree(parentDir)}>
                <ArrowUp size={12} /> Up
              </button>
            )}
          </div>

          {drawerTab === 'files' ? (
            <>
              <div className="row" style={{ gap: 4 }}>
                <input
                  className="input"
                  style={{ flex: 1, fontSize: 11, padding: '4px 7px' }}
                  placeholder="Search workspace files & code..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && runWorkspaceSearch()}
                />
                <button className="btn" style={{ padding: '4px 7px', fontSize: 11 }} onClick={runWorkspaceSearch} disabled={searchBusy}>
                  <Search size={12} />
                </button>
                {searchResults.length > 0 && (
                  <button
                    className="btn"
                    style={{ padding: '4px 6px', fontSize: 11 }}
                    onClick={() => { setSearchQuery(''); setSearchResults([]); setSearchTruncated(false); }}
                    title="Clear search"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              {searchResults.length > 0 ? (
                <div style={{ maxHeight: 170, overflowY: 'auto', borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                  <div className="muted" style={{ fontSize: 10, marginBottom: 4 }}>
                    {searchResults.length} match{searchResults.length === 1 ? '' : 'es'}{searchTruncated ? ' (truncated)' : ''}
                  </div>
                  {searchResults.map((m, idx) => (
                    <button
                      key={`${m.path}:${m.line}:${idx}`}
                      className={`nav-btn ${activeFile === m.path ? 'active' : ''}`}
                      style={{ padding: '4px 6px', fontSize: 11, flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}
                      onClick={() => openFile(m.path)}
                    >
                      <div className="row" style={{ gap: 4, width: '100%' }}>
                        <FileCode size={11} color="#38bdf8" />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>
                          {m.relativePath}{m.line > 0 ? `:${m.line}` : ''}
                        </span>
                      </div>
                      {m.matchType === 'content' && (
                        <span className="muted" style={{ fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                          {m.text}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ maxHeight: 170, overflowY: 'auto', borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                  {entries.map((e) => (
                    <button
                      key={e.path}
                      className={`nav-btn ${activeFile === e.path ? 'active' : ''}`}
                      style={{ padding: '4px 6px', fontSize: 12 }}
                      onClick={() => (e.isDir ? loadTree(e.path) : openFile(e.path))}
                    >
                      {e.isDir ? <Folder size={12} color="#fbbf24" /> : <FileCode size={12} color="#38bdf8" />}
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.name}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
                <div className="row" style={{ gap: 4, minWidth: 0 }}>
                  <span className="muted" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 140 }}>
                    {activeFile ? activeFile.split(/[\\/]/).pop() : 'Select a file'}
                  </span>
                  {activeFile && code !== originalCode && (
                    <span className="badge badge-amber" style={{ fontSize: 10 }}>Draft</span>
                  )}
                </div>
                <div className="row" style={{ gap: 4 }}>
                  {saveMsg && <span className="badge badge-green" style={{ fontSize: 10 }}>{saveMsg}</span>}
                  {activeFile && code !== originalCode && (
                    <>
                      <button
                        className={`btn ${showDiffPreview ? 'btn-primary' : ''}`}
                        style={{ padding: '3px 7px', fontSize: 11 }}
                        onClick={toggleDiffPreview}
                        title="Preview diff before saving"
                      >
                        <GitCompare size={11} /> {showDiffPreview ? 'Edit' : 'Diff'}
                      </button>
                      <button
                        className="btn"
                        style={{ padding: '3px 6px', fontSize: 11 }}
                        onClick={() => { setCode(originalCode); setShowDiffPreview(false); setDiffData(null); }}
                        title="Discard unsaved draft"
                      >
                        <RotateCcw size={11} />
                      </button>
                    </>
                  )}
                  <button className="btn btn-primary" style={{ padding: '3px 8px', fontSize: 11 }} onClick={saveFile} disabled={!activeFile}>
                    <Save size={12} /> {showDiffPreview ? 'Apply & Save' : 'Save'}
                  </button>
                </div>
              </div>

              {showDiffPreview && diffData ? (
                <div
                  style={{
                    flex: 1,
                    overflowY: 'auto',
                    background: '#050810',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: 8,
                    fontFamily: 'Consolas, monospace',
                    fontSize: 11,
                  }}
                >
                  <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6, paddingBottom: 4, borderBottom: '1px solid var(--border)' }}>
                    <span style={{ color: '#34d399' }}>+{diffData.added} added</span>
                    <span style={{ color: '#f87171' }}>-{diffData.removed} removed</span>
                  </div>
                  {!diffData.hasChanges ? (
                    <div className="muted">No changes from saved file.</div>
                  ) : (
                    diffData.lines.map((line, i) => (
                      <div
                        key={i}
                        style={{
                          whiteSpace: 'pre',
                          padding: '1px 4px',
                          background:
                            line.type === 'add'
                              ? 'rgba(52, 211, 153, 0.14)'
                              : line.type === 'remove'
                                ? 'rgba(248, 113, 113, 0.14)'
                                : 'transparent',
                          color:
                            line.type === 'add'
                              ? '#6ee7b7'
                              : line.type === 'remove'
                                ? '#fca5a5'
                                : '#94a3b8',
                        }}
                      >
                        {line.type === 'add' ? '+ ' : line.type === 'remove' ? '- ' : '  '}
                        {line.text}
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <textarea
                  className="textarea"
                  style={{ flex: 1, fontFamily: 'Consolas, monospace', fontSize: 12, whiteSpace: 'pre', overflowX: 'auto' }}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              )}
            </>
          ) : drawerTab === 'terminal' ? (
            <>
              <div className="row">
                <input
                  className="input"
                  style={{ flex: 1, fontFamily: 'Consolas, monospace', fontSize: 12 }}
                  value={cmd}
                  onChange={(e) => setCmd(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && runTerminal()}
                />
                <button className="btn btn-primary" style={{ padding: '5px 9px' }} onClick={() => runTerminal()} disabled={termBusy}>
                  Run
                </button>
              </div>
              <div className="log-box" style={{ flex: 1, maxHeight: 'none' }}>
                {termOut || 'Integrated terminal ready.'}
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto', flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 12 }}>Quick Code Runner</div>
              <div className="row" style={{ gap: 6 }}>
                <select className="input" style={{ width: 'auto', padding: '4px 6px', fontSize: 11 }} value={runnerLang} onChange={(e) => setRunnerLang(e.target.value as any)}>
                  <option value="javascript">JavaScript (Node)</option>
                  <option value="python">Python</option>
                  <option value="powershell">PowerShell</option>
                </select>
                {activeFile && (
                  <button className="btn" style={{ padding: '3px 7px', fontSize: 11 }} onClick={() => setRunnerCode(code)}>
                    Load Active File
                  </button>
                )}
                <button className="btn btn-primary" style={{ padding: '3px 8px', fontSize: 11, marginLeft: 'auto' }} onClick={runQuickSnippet} disabled={runnerBusy}>
                  <Play size={11} /> {runnerBusy ? 'Running...' : 'Run'}
                </button>
              </div>
              <textarea
                className="textarea"
                style={{ minHeight: 110, fontFamily: 'Consolas, monospace', fontSize: 11 }}
                value={runnerCode}
                onChange={(e) => setRunnerCode(e.target.value)}
              />
              {runnerOut && <pre className="log-box" style={{ maxHeight: 130, margin: 0 }}>{runnerOut}</pre>}

              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8, fontWeight: 600, fontSize: 12 }}>
                Dev Servers &amp; Cookbook Tasks
              </div>
              <div className="row" style={{ gap: 4 }}>
                <input
                  className="input"
                  style={{ flex: 1, fontFamily: 'Consolas, monospace', fontSize: 11 }}
                  value={newServerCmd}
                  onChange={(e) => setNewServerCmd(e.target.value)}
                  placeholder="npm run dev / npm test..."
                />
                <button className="btn btn-primary" style={{ padding: '4px 8px', fontSize: 11 }} onClick={startDevServer}>
                  Start
                </button>
              </div>
              {devServers.map((srv) => (
                <div key={srv.id} className="row" style={{ justifyContent: 'space-between', fontSize: 11, background: 'var(--bg-0)', padding: '5px 8px', borderRadius: 6 }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <strong>{srv.status === 'running' ? '●' : '○'}</strong> {srv.name}
                  </span>
                  <div className="row" style={{ gap: 4 }}>
                    <button className="btn" style={{ padding: '2px 6px', fontSize: 10 }} onClick={() => viewServerOutput(srv.id)}>Logs</button>
                    {srv.status === 'running' && (
                      <button className="btn btn-danger" style={{ padding: '2px 6px', fontSize: 10 }} onClick={() => stopDevServer(srv.id)}>Stop</button>
                    )}
                  </div>
                </div>
              ))}
              {selectedServerLogs.length > 0 && (
                <pre className="log-box" style={{ maxHeight: 130, margin: 0 }}>{selectedServerLogs.join('\n')}</pre>
              )}
            </div>
          )}
        </div>
      )}

      <GalleryPickerModal
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        onSelect={(att) => setSessionAttachments((prev) => [...prev, att])}
        title="Import Image into Coding Session"
      />
    </div>
  );
}

export function FeatureIntegratorSection() {
  return <CodingStudioSection lockedProjectPath="." integratorMode />;
}
