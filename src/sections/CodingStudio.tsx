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
} from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';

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

export function CodingStudioSection({
  lockedProjectPath,
  integratorMode = false,
}: {
  lockedProjectPath?: string;
  integratorMode?: boolean;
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

  // Right drawer (Files + Editor + Terminal)
  const [showDrawer, setShowDrawer] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'files' | 'terminal'>('files');
  const [activeFile, setActiveFile] = useState('');
  const [code, setCode] = useState('');
  const [saveMsg, setSaveMsg] = useState('');
  const [cmd, setCmd] = useState('npx tsc --noEmit; npm run build');
  const [termOut, setTermOut] = useState('');
  const [termBusy, setTermBusy] = useState(false);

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
    setSaveMsg(`Saved ${activeFile.split(/[\\/]/).pop()}`);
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
    const taskText = (overridePrompt ?? prompt).trim();
    if (!taskText || running || !activeThread) return;
    setPrompt('');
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
              <button className="btn btn-primary" style={{ height: 42 }} onClick={() => sendTask()} disabled={!prompt.trim()}>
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
            </div>
            {drawerTab === 'files' && parentDir && (
              <button className="btn" style={{ padding: '2px 6px', fontSize: 11 }} onClick={() => loadTree(parentDir)}>
                <ArrowUp size={12} /> Up
              </button>
            )}
          </div>

          {drawerTab === 'files' ? (
            <>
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
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="muted" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 220 }}>
                  {activeFile ? activeFile.split(/[\\/]/).pop() : 'Select a file'}
                </span>
                <div className="row" style={{ gap: 4 }}>
                  {saveMsg && <span className="badge badge-green">{saveMsg}</span>}
                  <button className="btn btn-primary" style={{ padding: '3px 8px', fontSize: 11 }} onClick={saveFile} disabled={!activeFile}>
                    <Save size={12} /> Save
                  </button>
                </div>
              </div>
              <textarea
                className="textarea"
                style={{ flex: 1, fontFamily: 'Consolas, monospace', fontSize: 12, whiteSpace: 'pre', overflowX: 'auto' }}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </>
          ) : (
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
          )}
        </div>
      )}
    </div>
  );
}

export function FeatureIntegratorSection() {
  return <CodingStudioSection lockedProjectPath="." integratorMode />;
}
