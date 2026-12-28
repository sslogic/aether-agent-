import React, { useEffect, useState } from 'react';
import { BookMarked, Plug, KeyRound, Plus, Trash2, CheckCircle2, Search, Upload } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';

interface McpServerConfig {
  id: string;
  name: string;
  transport: 'stdio' | 'http' | 'sse';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  enabled: boolean;
  autoApprove: boolean;
}

export function ObsidianAndMcpSection() {
  const [setupCfg, setSetupCfg] = useState<any>({});
  const [servers, setServers] = useState<McpServerConfig[]>([]);
  const [importJson, setImportJson] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [testResults, setTestResults] = useState<Record<string, string>>({});

  // New MCP server form
  const [newName, setNewName] = useState('');
  const [newTransport, setNewTransport] = useState<'stdio' | 'http' | 'sse'>('stdio');
  const [newCommand, setNewCommand] = useState('npx');
  const [newArgs, setNewArgs] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newAutoApprove, setNewAutoApprove] = useState(false);

  useEffect(() => {
    apiGet<any>('/setup/config').then((c) => setSetupCfg(c || {})).catch(() => {});
    apiGet<{ servers: McpServerConfig[] }>('/mcp/servers')
      .then((res) => setServers(res.servers || []))
      .catch(() => {});
  }, []);

  async function saveSetup(patch: Record<string, any>) {
    const merged = { ...setupCfg, ...patch };
    setSetupCfg(merged);
    try {
      await apiPost('/setup/config', merged);
      setStatusMsg('Saved configuration.');
    } catch (err: any) {
      setStatusMsg(`Save failed: ${err.message}`);
    }
  }

  async function saveServers(next: McpServerConfig[]) {
    setServers(next);
    try {
      await apiPost('/mcp/servers', { servers: next });
      setStatusMsg('Saved MCP servers.');
    } catch (err: any) {
      setStatusMsg(`Failed to save MCP servers: ${err.message}`);
    }
  }

  async function addServer() {
    const name = newName.trim();
    if (!name) return;
    const entry: McpServerConfig = {
      id: name,
      name,
      transport: newTransport,
      command: newTransport === 'stdio' ? newCommand.trim() : '',
      args: newTransport === 'stdio' ? newArgs.trim().split(/\s+/).filter(Boolean) : [],
      url: newTransport !== 'stdio' ? newUrl.trim() : '',
      enabled: true,
      autoApprove: newAutoApprove,
    };
    await saveServers([...servers.filter((s) => s.name !== name), entry]);
    setNewName('');
    setNewArgs('');
    setNewUrl('');
  }

  async function handleImportJson() {
    try {
      const parsed = JSON.parse(importJson);
      const res = await apiPost<{ servers: McpServerConfig[] }>('/mcp/import', parsed);
      setServers(res.servers || []);
      setImportJson('');
      setStatusMsg(`Imported ${res.servers?.length || 0} MCP server(s).`);
    } catch (err: any) {
      setStatusMsg(`Import failed: ${err.message}`);
    }
  }

  async function handleTestServer(s: McpServerConfig) {
    setTestResults((prev) => ({ ...prev, [s.name]: 'Testing...' }));
    try {
      const res = await apiPost<{ ok: boolean; toolCount?: number; error?: string }>('/mcp/test', s);
      setTestResults((prev) => ({
        ...prev,
        [s.name]: res.ok ? `Connected (${res.toolCount} tools)` : `Error: ${res.error}`,
      }));
    } catch (err: any) {
      setTestResults((prev) => ({ ...prev, [s.name]: `Error: ${err.message}` }));
    }
  }

  async function runVaultSearch() {
    if (!searchQuery.trim()) return;
    try {
      const res = await apiPost<{ results: any[] }>('/obsidian/search', { query: searchQuery, limit: 6 });
      setSearchResults(res.results || []);
    } catch (err: any) {
      setStatusMsg(`Vault search error: ${err.message}`);
    }
  }

  const openai = setupCfg.openai || {};
  const anthropic = setupCfg.anthropic || {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {statusMsg && (
        <div className="badge badge-blue" style={{ alignSelf: 'flex-start', padding: '6px 12px' }}>
          {statusMsg}
        </div>
      )}

      {/* 1. Native OpenAI & Claude Provider Profiles */}
      <div className="card">
        <div className="card-title"><KeyRound size={16} /> Provider Profiles (OpenAI &amp; Anthropic Claude)</div>
        <p className="muted" style={{ marginBottom: 12 }}>
          Configure native OpenAI and Claude API credentials (backed up in <code>aetheragentData.dav</code>) with native tool calling.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong>OpenAI</strong>
            <input
              className="input"
              type="password"
              placeholder="Enter OpenAI API Key"
              value={openai.apiKey || ''}
              onChange={(e) => setSetupCfg({ ...setupCfg, openai: { ...openai, apiKey: e.target.value } })}
            />
            <input
              className="input"
              placeholder="Default Model (e.g. gpt-4o-mini)"
              value={openai.defaultModel || 'gpt-4o-mini'}
              onChange={(e) => setSetupCfg({ ...setupCfg, openai: { ...openai, defaultModel: e.target.value } })}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong>Anthropic (Claude)</strong>
            <input
              className="input"
              type="password"
              placeholder="Enter Anthropic API Key"
              value={anthropic.apiKey || ''}
              onChange={(e) => setSetupCfg({ ...setupCfg, anthropic: { ...anthropic, apiKey: e.target.value } })}
            />
            <input
              className="input"
              placeholder="Default Model (e.g. claude-3-7-sonnet-latest)"
              value={anthropic.defaultModel || 'claude-3-7-sonnet-latest'}
              onChange={(e) => setSetupCfg({ ...setupCfg, anthropic: { ...anthropic, defaultModel: e.target.value } })}
            />
          </div>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn btn-primary" onClick={() => saveSetup({ openai, anthropic })}>
            <CheckCircle2 size={14} /> Save Provider Profiles
          </button>
        </div>
      </div>

      {/* 2. Obsidian Vault Logging & Enhanced Memory */}
      <div className="card">
        <div className="card-title"><BookMarked size={16} /> Obsidian Vault (Logging &amp; Enhanced Memory)</div>
        <p className="muted" style={{ marginBottom: 10 }}>
          Point directly to a local Obsidian vault folder. Aether writes structured logs to <code>Aether/Logs/</code>, long-term memory notes to <code>Aether/Memory/</code>, and searches notes offline.
        </p>
        <div className="row" style={{ gap: 8, marginBottom: 10 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Path to local Obsidian Vault folder"
            value={setupCfg.obsidianVaultPath || ''}
            onChange={(e) => setSetupCfg({ ...setupCfg, obsidianVaultPath: e.target.value })}
          />
          <button
            className="btn btn-primary"
            onClick={() =>
              saveSetup({
                obsidianVaultPath: setupCfg.obsidianVaultPath || '',
                obsidianAutoLog: setupCfg.obsidianAutoLog !== false,
                obsidianMemoryEnabled: setupCfg.obsidianMemoryEnabled !== false,
                obsidianMirrorCollections: Boolean(setupCfg.obsidianMirrorCollections),
              })
            }
          >
            Save Vault
          </button>
        </div>
        <div className="row" style={{ gap: 18, flexWrap: 'wrap', marginBottom: 12 }}>
          <label className="row" style={{ gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={setupCfg.obsidianAutoLog !== false}
              onChange={(e) => saveSetup({ obsidianAutoLog: e.target.checked })}
            />
            Auto-log sessions to <code>Aether/Logs/</code>
          </label>
          <label className="row" style={{ gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={setupCfg.obsidianMemoryEnabled !== false}
              onChange={(e) => saveSetup({ obsidianMemoryEnabled: e.target.checked })}
            />
            Inject relevant vault notes as enhanced memory
          </label>
          <label className="row" style={{ gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(setupCfg.obsidianMirrorCollections)}
              onChange={(e) => saveSetup({ obsidianMirrorCollections: e.target.checked })}
            />
            Mirror Story Bible / Journal / Docs to <code>Aether/Collections/</code>
          </label>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Test vault memory search..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && runVaultSearch()}
          />
          <button className="btn" onClick={runVaultSearch}><Search size={14} /> Search Vault</button>
        </div>
        {searchResults.length > 0 && (
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {searchResults.map((r, i) => (
              <div key={i} style={{ padding: 8, border: '1px solid var(--border)', borderRadius: 8 }}>
                <div style={{ fontWeight: 600 }}>{r.title} <span className="muted">({r.relPath})</span></div>
                <div className="muted" style={{ fontSize: 12 }}>{r.snippet}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Unified MCP Servers & Plugins */}
      <div className="card">
        <div className="card-title"><Plug size={16} /> MCP Servers &amp; Plugins (OpenAI, Claude &amp; Local)</div>
        <p className="muted" style={{ marginBottom: 10 }}>
          Connect local <code>stdio</code> or remote Streamable HTTP/SSE MCP servers. Tool calls prompt for approval by default unless Auto-approve is enabled per server.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 1fr 1fr auto', gap: 8, marginBottom: 10 }}>
          <input className="input" placeholder="Server name" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <select className="input" value={newTransport} onChange={(e) => setNewTransport(e.target.value as any)}>
            <option value="stdio">stdio</option>
            <option value="http">HTTP</option>
            <option value="sse">SSE</option>
          </select>
          {newTransport === 'stdio' ? (
            <>
              <input className="input" placeholder="Command (e.g. npx)" value={newCommand} onChange={(e) => setNewCommand(e.target.value)} />
              <input className="input" placeholder="Args (space-separated)" value={newArgs} onChange={(e) => setNewArgs(e.target.value)} />
            </>
          ) : (
            <input className="input" style={{ gridColumn: 'span 2' }} placeholder="Server URL (https://...)" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} />
          )}
          <button className="btn btn-primary" onClick={addServer}><Plus size={14} /> Add</button>
        </div>

        <label className="row" style={{ gap: 6, marginBottom: 12, cursor: 'pointer', fontSize: 12 }}>
          <input type="checkbox" checked={newAutoApprove} onChange={(e) => setNewAutoApprove(e.target.checked)} />
          Auto-approve tools for this new server
        </label>

        {servers.length === 0 ? (
          <p className="muted">No MCP servers configured yet.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
            {servers.map((s) => (
              <div
                key={s.name}
                className="row"
                style={{ justifyContent: 'space-between', padding: 10, border: '1px solid var(--border)', borderRadius: 8 }}
              >
                <div>
                  <strong>{s.name}</strong> <span className="badge badge-blue">{s.transport}</span>{' '}
                  <span className="muted" style={{ fontSize: 12 }}>
                    {s.transport === 'stdio' ? `${s.command} ${(s.args || []).join(' ')}` : s.url}
                  </span>
                  {testResults[s.name] && <div className="muted" style={{ fontSize: 12 }}>{testResults[s.name]}</div>}
                </div>
                <div className="row" style={{ gap: 10 }}>
                  <label className="row" style={{ gap: 4, fontSize: 12, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={s.enabled !== false}
                      onChange={(e) =>
                        saveServers(servers.map((item) => (item.name === s.name ? { ...item, enabled: e.target.checked } : item)))
                      }
                    />
                    Enabled
                  </label>
                  <label className="row" style={{ gap: 4, fontSize: 12, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(s.autoApprove)}
                      onChange={(e) =>
                        saveServers(servers.map((item) => (item.name === s.name ? { ...item, autoApprove: e.target.checked } : item)))
                      }
                    />
                    Auto-approve
                  </label>
                  <button className="btn" onClick={() => handleTestServer(s)}>Test</button>
                  <button className="btn btn-danger" onClick={() => saveServers(servers.filter((item) => item.name !== s.name))}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="muted" style={{ fontSize: 12 }}>Import Claude Desktop / Cursor <code>mcpServers</code> JSON:</span>
          <textarea
            className="input"
            rows={3}
            placeholder='{"mcpServers": {"filesystem": {"command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "."]}}}'
            value={importJson}
            onChange={(e) => setImportJson(e.target.value)}
          />
          <div className="row">
            <button className="btn" onClick={handleImportJson}><Upload size={14} /> Import JSON</button>
          </div>
        </div>
      </div>
    </div>
  );
}
