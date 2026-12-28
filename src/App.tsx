import React, { useEffect, useState } from 'react';
import {
  Cpu,
  Download,
  FileText,
  Image,
  ScanFace,
  CalendarHeart,
  BookOpen,
  Lightbulb,
  MessageSquare,
  Send,
  Layers,
  Wand2,
  Code2,
  Rocket,
  Plug,
} from 'lucide-react';
import { apiGet, apiPost } from './lib/api';
import { HardwareScannerSection, ModelHubSection, SectionModelMap } from './sections/ModelsAndHardware';
import { ColabSetupPage, ColabModelType } from './sections/ColabSetupPage';
import { SetupWizardSection } from './sections/SetupWizard';
import { DocsAndSheetsSection } from './sections/DocsAndSheets';
import { JournalSection, BookStudioSection } from './sections/JournalAndBooks';
import { CreativeWritingStudioSection } from './sections/CreativeWritingStudio';
import { OsintAndFaceSection } from './sections/OsintAndFace';
import { MediaStudioSection, BrainstormingSection } from './sections/MediaAndBrainstorm';
import { CodingStudioSection, FeatureIntegratorSection } from './sections/CodingStudio';
import { ObsidianAndMcpSection } from './sections/ObsidianAndMcp';

type TabId =
  | 'wizard'
  | 'chat'
  | 'plugins'
  | 'hardware'
  | 'models'
  | 'colab'
  | 'docs'
  | 'coding'
  | 'integrator'
  | 'media'
  | 'osint'
  | 'journal'
  | 'books'
  | 'roleplay'
  | 'creative'
  | 'brainstorm';

export function App() {
  const [tab, setTab] = useState<TabId>(() =>
    localStorage.getItem('aether_wizard_done') === '1' ? 'chat' : 'wizard'
  );
  const [sectionModels, setSectionModels] = useState<SectionModelMap>({});
  const [setupFocus, setSetupFocus] = useState<'api' | 'colab' | 'tunnel' | 'huggingface' | undefined>(undefined);
  const [colabFilter, setColabFilter] = useState<ColabModelType | 'all'>('all');

  async function handleQuickBackendSwitch(choice: string) {
    const secKey = tab === 'creative' ? 'books' : tab;
    const current = sectionModels[secKey] || sectionModels.chat || {
      provider: 'llama.cpp',
      endpoint: 'http://127.0.0.1:8080/v1',
      model: activeModelName,
    };
    if (choice === 'local') {
      await saveSectionModels({
        ...sectionModels,
        [secKey]: { ...current, provider: 'llama.cpp', endpoint: 'http://127.0.0.1:8080/v1' },
      });
      return;
    }
    const cfg = await apiGet<any>('/setup/config').catch(() => ({}));
    if (choice === 'colab') {
      const presets = await apiGet<any>('/store/colab_presets').catch(() => ({}));
      const purposeKey = tab === 'media' ? 'image' : tab === 'coding' || tab === 'integrator' ? 'coding' : 'chat';
      const preset = presets?.[purposeKey];
      const colabBase = (cfg.colabUrl || (cfg.ngrokDomain ? `https://${cfg.ngrokDomain}` : '')).replace(/\/$/, '');
      if (!colabBase || !preset) {
        setColabFilter(tab === 'media' ? 'text-to-image' : tab === 'coding' || tab === 'integrator' ? 'coding' : 'chat');
        setTab('colab');
        return;
      }
      const endpoint = colabBase.endsWith('/v1') ? colabBase : `${colabBase}/v1`;
      await saveSectionModels({
        ...sectionModels,
        [secKey]: { ...current, provider: 'colab-ollama', endpoint, model: preset.modelId || current.model },
      });
      return;
    }
    if (choice === 'openai') {
      if (!cfg.openai?.apiKey) {
        setTab('plugins');
        return;
      }
      await saveSectionModels({
        ...sectionModels,
        [secKey]: {
          ...current,
          provider: 'openai',
          endpoint: cfg.openai.baseUrl || 'https://api.openai.com/v1',
          model: cfg.openai.defaultModel || 'gpt-4o-mini',
        },
      });
      return;
    }
    if (choice === 'anthropic') {
      if (!cfg.anthropic?.apiKey) {
        setTab('plugins');
        return;
      }
      await saveSectionModels({
        ...sectionModels,
        [secKey]: {
          ...current,
          provider: 'anthropic',
          endpoint: cfg.anthropic.baseUrl || 'https://api.anthropic.com',
          model: cfg.anthropic.defaultModel || 'claude-3-7-sonnet-latest',
        },
      });
      return;
    }
    if (choice === 'api') {
      const apiBase = (cfg.apiBaseUrl || '').replace(/\/$/, '');
      if (!apiBase) {
        setSetupFocus('api');
        setTab('wizard');
        return;
      }
      await saveSectionModels({
        ...sectionModels,
        [secKey]: { ...current, provider: 'external-api', endpoint: apiBase, model: cfg.apiModel || current.model },
      });
    }
  }
  const [chatInput, setChatInput] = useState('');
  const [chatHistory, setChatHistory] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatElapsed, setChatElapsed] = useState(0);
  const [useObsidianMemory, setUseObsidianMemory] = useState(true);
  const [useMcpTools, setUseMcpTools] = useState(true);
  const [pendingApprovals, setPendingApprovals] = useState<
    { id: string; name: string; serverName: string; arguments: Record<string, any> }[]
  >([]);

  useEffect(() => {
    if (!chatBusy) {
      setChatElapsed(0);
      return;
    }
    const start = Date.now();
    const id = setInterval(() => setChatElapsed(Math.floor((Date.now() - start) / 1000)), 500);
    return () => clearInterval(id);
  }, [chatBusy]);
  const [llamaBanner, setLlamaBanner] = useState<{ running: boolean; label: string } | null>(null);
  const [activityLogs, setActivityLogs] = useState<string[]>([]);
  const [activeJob, setActiveJob] = useState<{ section: string; model: string; stage: string; startedAt: number } | null>(null);
  const [showActivityLog, setShowActivityLog] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());
  const [activeDl, setActiveDl] = useState<{ filename: string; percent: number } | null>(null);

  useEffect(() => {
    apiGet<SectionModelMap>('/section-models').then(setSectionModels).catch(() => {});
    const poll = () => {
      apiGet<any>('/llama/status')
        .then((st) => {
          const logs: string[] = st.logs || [];
          setActivityLogs(logs);
          setActiveJob(st.activeJob || null);
          setNowTick(Date.now());
          const modelName = st.config?.activeModelPath
            ? st.config.activeModelPath.split(/[\\/]/).pop()
            : 'Local Model';
          const lastStartupLog = [...logs].reverse().find((l) => !/print_timing|slot|eval time/i.test(l));
          setLlamaBanner({
            running: Boolean(st.running),
            label: st.running
              ? `Engine Ready — ${modelName}`
              : lastStartupLog || 'Starting local model engine...',
          });
        })
        .catch(() => {});
      apiGet<any[]>('/models/downloads')
        .then((list) => {
          const current = list.find((d) => d.status === 'downloading');
          setActiveDl(current ? { filename: current.filename, percent: current.percent } : null);
        })
        .catch(() => {});
    };
    poll();
    const id = setInterval(poll, 1000);
    return () => clearInterval(id);
  }, []);

  async function saveSectionModels(next: SectionModelMap) {
    const saved = await apiPost<SectionModelMap>('/section-models', next);
    setSectionModels(saved);
  }

  async function sendChat(approvedIds: string[] = []) {
    const isApprovalResume = approvedIds.length > 0;
    if (!isApprovalResume && (!chatInput.trim() || chatBusy)) return;
    const nextHistory = isApprovalResume
      ? chatHistory
      : [...chatHistory, { role: 'user' as const, content: chatInput.trim() }];
    if (!isApprovalResume) {
      setChatHistory(nextHistory);
      setChatInput('');
    }
    setPendingApprovals([]);
    setChatBusy(true);
    try {
      const res = await apiPost<{
        reply: string;
        pendingApprovals?: { id: string; name: string; serverName: string; arguments: Record<string, any> }[];
      }>('/llama/chat', {
        section: 'chat',
        messages: nextHistory,
        useObsidianMemory,
        useMcpTools,
        approvedToolCallIds: approvedIds,
      });
      if (res.pendingApprovals && res.pendingApprovals.length > 0) {
        setPendingApprovals(res.pendingApprovals);
      } else {
        setChatHistory([...nextHistory, { role: 'assistant', content: res.reply }]);
      }
    } catch (e: any) {
      setChatHistory([...nextHistory, { role: 'assistant', content: `Error: ${e.message}` }]);
    } finally {
      setChatBusy(false);
    }
  }

  const activeModelName = sectionModels[tab]?.model || sectionModels.chat?.model || 'Local Model';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <Layers size={22} color="#38bdf8" />
          <div>
            <div className="brand-title">Aether Studio</div>
            <div className="brand-sub">Local-First Agentic GUI</div>
          </div>
        </div>

        <div className="nav-group-label">Core Engine</div>
        <button className={`nav-btn ${tab === 'wizard' ? 'active' : ''}`} onClick={() => setTab('wizard')}>
          <Wand2 size={16} /> Setup Wizard
        </button>
        <button className={`nav-btn ${tab === 'hardware' ? 'active' : ''}`} onClick={() => setTab('hardware')}>
          <Cpu size={16} /> Hardware Scanner
        </button>
        <button className={`nav-btn ${tab === 'models' ? 'active' : ''}`} onClick={() => setTab('models')}>
          <Download size={16} /> Model Hub & Loader
        </button>
        <button className={`nav-btn ${tab === 'colab' ? 'active' : ''}`} onClick={() => { setColabFilter('all'); setTab('colab'); }}>
          <Layers size={16} /> Google Colab GPU
        </button>
        <button className={`nav-btn ${tab === 'chat' ? 'active' : ''}`} onClick={() => setTab('chat')}>
          <MessageSquare size={16} /> Agent Chat
        </button>
        <button className={`nav-btn ${tab === 'plugins' ? 'active' : ''}`} onClick={() => setTab('plugins')}>
          <Plug size={16} /> Obsidian &amp; MCP
        </button>

        <div className="nav-group-label">Coding & Self-Upgrade</div>
        <button className={`nav-btn ${tab === 'coding' ? 'active' : ''}`} onClick={() => setTab('coding')}>
          <Code2 size={16} /> Coding Studio
        </button>
        <button className={`nav-btn ${tab === 'integrator' ? 'active' : ''}`} onClick={() => setTab('integrator')}>
          <Rocket size={16} /> Feature Integrator
        </button>

        <div className="nav-group-label">Workspace & Creation</div>
        <button className={`nav-btn ${tab === 'docs' ? 'active' : ''}`} onClick={() => setTab('docs')}>
          <FileText size={16} /> Docs & Sheets
        </button>
        <button className={`nav-btn ${tab === 'media' ? 'active' : ''}`} onClick={() => setTab('media')}>
          <Image size={16} /> Image & Video
        </button>
        <button className={`nav-btn ${tab === 'brainstorm' ? 'active' : ''}`} onClick={() => setTab('brainstorm')}>
          <Lightbulb size={16} /> Brainstorming
        </button>

        <div className="nav-group-label">Writing & Research</div>
        <button className={`nav-btn ${tab === 'journal' ? 'active' : ''}`} onClick={() => setTab('journal')}>
          <CalendarHeart size={16} /> Daily Journal
        </button>
        <button className={`nav-btn ${tab === 'books' ? 'active' : ''}`} onClick={() => setTab('books')}>
          <BookOpen size={16} /> Book Publishing
        </button>
        <button className={`nav-btn ${tab === 'roleplay' ? 'active' : ''}`} onClick={() => setTab('roleplay')}>
          <MessageSquare size={16} /> Roleplay
        </button>
        <button className={`nav-btn ${tab === 'creative' ? 'active' : ''}`} onClick={() => setTab('creative')}>
          <Wand2 size={16} /> Worldbuilding &amp; Scripts
        </button>
        <button className={`nav-btn ${tab === 'osint' ? 'active' : ''}`} onClick={() => setTab('osint')}>
          <ScanFace size={16} /> OSINT & Face Rec
        </button>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>
            {tab === 'docs'
              ? 'Docs & Sheets (2-in-1)'
              : tab === 'osint'
                ? 'OSINT & Facial Recognition'
                : tab === 'media'
                  ? 'Image & Video Creator'
                  : tab}
          </div>
          <div className="row">
            {activeDl && (
              <span className="badge badge-blue">
                ↓ {activeDl.filename}: {activeDl.percent}%
              </span>
            )}
            {llamaBanner && (
              <span className={`badge ${llamaBanner.running ? 'badge-green' : 'badge-amber'}`} title={llamaBanner.label}>
                {llamaBanner.running ? '●' : '◌'} {llamaBanner.label.slice(0, 58)}
              </span>
            )}
            <select
              className="input"
              style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
              value={
                (sectionModels[tab === 'creative' ? 'books' : tab]?.provider || 'llama.cpp') === 'colab-ollama'
                  ? 'colab'
                  : (sectionModels[tab === 'creative' ? 'books' : tab]?.provider || 'llama.cpp') === 'openai'
                    ? 'openai'
                    : (sectionModels[tab === 'creative' ? 'books' : tab]?.provider || 'llama.cpp') === 'anthropic'
                      ? 'anthropic'
                      : (sectionModels[tab === 'creative' ? 'books' : tab]?.provider || 'llama.cpp') === 'external-api'
                        ? 'api'
                        : 'local'
              }
              onChange={(e) => handleQuickBackendSwitch(e.target.value)}
              title="Quick-switch active model backend"
            >
              <option value="local">Local (llama.cpp)</option>
              <option value="openai">OpenAI (Native)</option>
              <option value="anthropic">Claude (Anthropic)</option>
              <option value="colab">Google Colab GPU</option>
              <option value="api">External API</option>
            </select>
            <button className="btn" onClick={() => setTab('models')}>Model Hub</button>
          </div>
        </header>

        <div className="content-scroll">
          {tab === 'wizard' && (
            <SetupWizardSection
              focusService={setupFocus}
              onComplete={() => {
                localStorage.setItem('aether_wizard_done', '1');
                setSetupFocus(undefined);
                setTab('chat');
              }}
            />
          )}
          {tab === 'plugins' && <ObsidianAndMcpSection />}
          {tab === 'hardware' && <HardwareScannerSection />}
          {tab === 'models' && (
            <ModelHubSection sectionModels={sectionModels} onSaveSectionModels={saveSectionModels} />
          )}
          {tab === 'colab' && (
            <ColabSetupPage
              sectionModels={sectionModels}
              onSaveSectionModels={saveSectionModels}
              initialTypeFilter={colabFilter}
            />
          )}
          {tab === 'docs' && <DocsAndSheetsSection />}
          {tab === 'coding' && <CodingStudioSection />}
          {tab === 'integrator' && <FeatureIntegratorSection />}
          {tab === 'media' && <MediaStudioSection />}
          {tab === 'osint' && (
            <OsintAndFaceSection sectionModels={sectionModels} onSaveSectionModels={saveSectionModels} />
          )}
          {tab === 'journal' && <JournalSection />}
          {tab === 'books' && <BookStudioSection />}
          {tab === 'roleplay' && <CreativeWritingStudioSection initialTab="roleplay" />}
          {tab === 'creative' && <CreativeWritingStudioSection initialTab="bible" />}
          {tab === 'brainstorm' && <BrainstormingSection />}

          {tab === 'chat' && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 110px)' }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <div className="card-title" style={{ margin: 0 }}><MessageSquare size={16} /> Agent Chat</div>
                <div className="row" style={{ gap: 12 }}>
                  <label className="row" style={{ gap: 4, fontSize: 12, cursor: 'pointer' }}>
                    <input type="checkbox" checked={useObsidianMemory} onChange={(e) => setUseObsidianMemory(e.target.checked)} />
                    Obsidian Memory
                  </label>
                  <label className="row" style={{ gap: 4, fontSize: 12, cursor: 'pointer' }}>
                    <input type="checkbox" checked={useMcpTools} onChange={(e) => setUseMcpTools(e.target.checked)} />
                    MCP Tools
                  </label>
                  {chatHistory.length > 0 && (
                    <button className="btn btn-danger" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setChatHistory([])}>
                      Clear Chat
                    </button>
                  )}
                </div>
              </div>
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, padding: '8px 0' }}>
                {chatHistory.length === 0 && (
                  <p className="muted">Start your local llama-server in Model Hub & Loader (or point to Ollama/LM Studio) and chat here.</p>
                )}
                {chatHistory.map((m, i) => (
                  <div
                    key={i}
                    style={{
                      alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                      background: m.role === 'user' ? 'rgba(56,189,248,0.16)' : 'var(--bg-0)',
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: '10px 14px',
                      maxWidth: '78%',
                      whiteSpace: 'pre-wrap',
                      position: 'relative',
                    }}
                  >
                    <div className="row" style={{ justifyContent: 'space-between', gap: 12, marginBottom: 4 }}>
                      <span className="muted" style={{ fontSize: 10, textTransform: 'uppercase' }}>{m.role}</span>
                      <button
                        className="btn"
                        title="Delete message"
                        style={{ padding: '0 6px', fontSize: 11, lineHeight: '18px' }}
                        onClick={() => setChatHistory(chatHistory.filter((_, idx) => idx !== i))}
                      >
                        ×
                      </button>
                    </div>
                    {m.content}
                  </div>
                ))}
                {chatBusy && (
                  <div
                    style={{
                      alignSelf: 'flex-start',
                      background: 'var(--bg-0)',
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: '10px 14px',
                      maxWidth: '78%',
                      color: '#38bdf8',
                    }}
                  >
                    Thinking on {activeModelName}... ({chatElapsed}s)
                  </div>
                )}
              </div>
              {pendingApprovals.length > 0 && (
                <div style={{ padding: 10, border: '1px solid #f59e0b', borderRadius: 8, marginTop: 8, background: 'rgba(245,158,11,0.08)' }}>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>Tool Approval Required</div>
                  {pendingApprovals.map((p) => (
                    <div key={p.id} style={{ fontSize: 12, marginBottom: 4 }}>
                      <code>{p.serverName}</code> → <strong>{p.name}</strong>: <code>{JSON.stringify(p.arguments)}</code>
                    </div>
                  ))}
                  <div className="row" style={{ gap: 8, marginTop: 8 }}>
                    <button className="btn btn-primary" onClick={() => sendChat(pendingApprovals.map((p) => p.id))}>
                      Approve &amp; Run
                    </button>
                    <button className="btn btn-danger" onClick={() => setPendingApprovals([])}>
                      Deny
                    </button>
                  </div>
                </div>
              )}
              <div className="row" style={{ marginTop: 10 }}>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="Message your model..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && sendChat()}
                />
                <button className="btn btn-primary" onClick={() => sendChat()} disabled={chatBusy}>
                  <Send size={14} /> {chatBusy ? '...' : 'Send'}
                </button>
              </div>
            </div>
          )}
        </div>

        <div
          style={{
            borderTop: '1px solid var(--border)',
            background: 'var(--bg-1, #0b1220)',
            padding: '6px 14px',
            fontSize: 12,
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
              <span style={{ color: activeJob ? '#38bdf8' : '#22c55e', fontWeight: 700 }}>
                {activeJob ? '● LIVE' : '● IDLE'}
              </span>
              {activeJob ? (
                <span style={{ color: '#e2e8f0' }}>
                  [{activeJob.section}] {activeJob.stage} ({activeJob.model}) — {Math.max(0, Math.floor((nowTick - activeJob.startedAt) / 1000))}s
                </span>
              ) : (
                <span className="muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {activityLogs[activityLogs.length - 1] || 'Ready — no activity yet.'}
                </span>
              )}
            </div>
            <button
              className="btn"
              style={{ padding: '2px 8px', fontSize: 11, flexShrink: 0 }}
              onClick={() => setShowActivityLog((v) => !v)}
            >
              {showActivityLog ? 'Hide Steps' : `Live Steps (${activityLogs.length})`}
            </button>
          </div>
          {showActivityLog && (
            <div
              style={{
                marginTop: 6,
                maxHeight: 150,
                overflowY: 'auto',
                fontFamily: 'monospace',
                fontSize: 11,
                background: 'rgba(0,0,0,0.35)',
                borderRadius: 6,
                padding: '6px 8px',
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
              }}
            >
              {activityLogs.length === 0 ? (
                <span className="muted">No steps logged yet.</span>
              ) : (
                [...activityLogs].reverse().map((line, i) => (
                  <div key={i} style={{ color: '#cbd5e1', whiteSpace: 'pre-wrap' }}>{line}</div>
                ))
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
