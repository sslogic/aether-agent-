import { spawn } from 'child_process';

const MCP_PROTOCOL_VERSION = '2024-11-05';

class StdioMcpConnection {
  constructor(serverCfg) {
    this.cfg = serverCfg;
    this.proc = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.initialized = false;
  }

  async connect() {
    if (this.proc && !this.proc.killed && this.initialized) return;
    this.close();

    const env = { ...process.env, ...(this.cfg.env || {}) };
    this.proc = spawn(this.cfg.command, Array.isArray(this.cfg.args) ? this.cfg.args : [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
      shell: process.platform === 'win32',
    });

    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk.toString('utf-8');
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const msg = JSON.parse(trimmed);
          if (msg.id !== undefined && this.pending.has(msg.id)) {
            const { resolve, reject, timer } = this.pending.get(msg.id);
            clearTimeout(timer);
            this.pending.delete(msg.id);
            if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
            else resolve(msg.result);
          }
        } catch {
          // ignore non-JSON stdout lines
        }
      }
    });

    this.proc.on('close', () => {
      this.initialized = false;
      for (const [, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error(`MCP server "${this.cfg.name}" exited unexpectedly.`));
      }
      this.pending.clear();
    });

    await this.request('initialize', {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'aether-agentic-studio', version: '1.0.0' },
    });
    this.notify('notifications/initialized', {});
    this.initialized = true;
  }

  notify(method, params) {
    if (!this.proc?.stdin?.writable) return;
    this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  request(method, params = {}, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      if (!this.proc?.stdin?.writable) {
        return reject(new Error(`MCP stdio server "${this.cfg.name}" is not running.`));
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" to "${this.cfg.name}" timed out.`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  close() {
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
    }
    this.proc = null;
    this.initialized = false;
  }
}

class HttpMcpConnection {
  constructor(serverCfg) {
    this.cfg = serverCfg;
    this.nextId = 1;
    this.sessionId = null;
    this.initialized = false;
  }

  async connect() {
    if (this.initialized) return;
    await this.request('initialize', {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'aether-agentic-studio', version: '1.0.0' },
    });
    this.initialized = true;
  }

  async request(method, params = {}) {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(this.cfg.headers || {}),
    };
    if (this.sessionId) headers['mcp-session-id'] = this.sessionId;

    const res = await fetch(this.cfg.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: this.nextId++, method, params }),
    });

    const sid = res.headers.get('mcp-session-id');
    if (sid) this.sessionId = sid;

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`MCP HTTP error (${res.status}): ${text}`);
    }

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/event-stream')) {
      const text = await res.text();
      for (const line of text.split(/\r?\n/)) {
        if (!line.startsWith('data:')) continue;
        try {
          const parsed = JSON.parse(line.slice(5).trim());
          if (parsed.error) throw new Error(parsed.error.message || JSON.stringify(parsed.error));
          if (parsed.result !== undefined) return parsed.result;
        } catch (err) {
          if (err instanceof Error && !err.message.includes('JSON')) throw err;
        }
      }
      throw new Error('MCP SSE response contained no JSON-RPC result.');
    }

    const data = await res.json();
    if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
    return data.result;
  }

  close() {
    this.initialized = false;
    this.sessionId = null;
  }
}

export function normalizeMcpServersList(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object' && raw.mcpServers && typeof raw.mcpServers === 'object') {
    return Object.entries(raw.mcpServers).map(([name, cfg]) => ({
      id: name,
      name,
      transport: cfg.url ? (cfg.transport || 'http') : 'stdio',
      command: cfg.command || '',
      args: Array.isArray(cfg.args) ? cfg.args : [],
      env: cfg.env && typeof cfg.env === 'object' ? cfg.env : {},
      url: cfg.url || '',
      headers: cfg.headers && typeof cfg.headers === 'object' ? cfg.headers : {},
      enabled: cfg.enabled !== false,
      autoApprove: Boolean(cfg.autoApprove),
    }));
  }
  return [];
}

export function exportMcpServersJson(servers = []) {
  const mcpServers = {};
  for (const s of servers) {
    if (!s?.name) continue;
    if (s.transport === 'http' || s.transport === 'sse') {
      mcpServers[s.name] = {
        url: s.url,
        ...(s.headers && Object.keys(s.headers).length ? { headers: s.headers } : {}),
      };
    } else {
      mcpServers[s.name] = {
        command: s.command,
        args: Array.isArray(s.args) ? s.args : [],
        ...(s.env && Object.keys(s.env).length ? { env: s.env } : {}),
      };
    }
  }
  return { mcpServers };
}

export function createMcpManager({ getServers }) {
  const connections = new Map();

  function getOrCreateConnection(serverCfg) {
    const key = serverCfg.id || serverCfg.name;
    let conn = connections.get(key);
    if (!conn) {
      conn =
        serverCfg.transport === 'http' || serverCfg.transport === 'sse'
          ? new HttpMcpConnection(serverCfg)
          : new StdioMcpConnection(serverCfg);
      connections.set(key, conn);
    }
    return conn;
  }

  async function testServer(serverCfg) {
    const conn =
      serverCfg.transport === 'http' || serverCfg.transport === 'sse'
        ? new HttpMcpConnection(serverCfg)
        : new StdioMcpConnection(serverCfg);
    try {
      await conn.connect();
      const res = await conn.request('tools/list', {});
      const tools = Array.isArray(res?.tools) ? res.tools : [];
      return { ok: true, toolCount: tools.length, tools };
    } catch (err) {
      return { ok: false, error: err.message };
    } finally {
      conn.close();
    }
  }

  async function listAllTools() {
    const servers = normalizeMcpServersList(getServers()).filter((s) => s.enabled !== false);
    const allTools = [];
    for (const server of servers) {
      try {
        const conn = getOrCreateConnection(server);
        await conn.connect();
        const res = await conn.request('tools/list', {});
        for (const t of res?.tools || []) {
          allTools.push({
            name: `mcp__${server.name}__${t.name}`,
            rawName: t.name,
            serverName: server.name,
            serverId: server.id || server.name,
            description: t.description || '',
            inputSchema: t.inputSchema || { type: 'object', properties: {} },
            requiresApproval: !server.autoApprove,
          });
        }
      } catch {
        // Skip unreachable servers during tool discovery
      }
    }
    return allTools;
  }

  async function callTool(qualifiedName, args = {}) {
    const servers = normalizeMcpServersList(getServers());
    const match = String(qualifiedName).match(/^mcp__([^_]+(?:_[^_]+)*)__(.+)$/);
    if (!match) throw new Error(`Invalid MCP tool name: ${qualifiedName}`);
    const [, serverName, rawName] = match;
    const server = servers.find((s) => s.name === serverName);
    if (!server) throw new Error(`MCP server "${serverName}" not found.`);
    const conn = getOrCreateConnection(server);
    await conn.connect();
    return conn.request('tools/call', { name: rawName, arguments: args });
  }

  function closeAll() {
    for (const conn of connections.values()) conn.close();
    connections.clear();
  }

  return {
    testServer,
    listAllTools,
    callTool,
    closeAll,
  };
}
