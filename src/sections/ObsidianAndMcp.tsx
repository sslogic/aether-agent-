import React, { useEffect, useState } from "react";
import {
  BookMarked,
  Plug,
  Plus,
  Trash2,
  CheckCircle2,
  Search,
  Upload,
  Brain,
  Sparkles,
  Check,
  X,
  Edit3,
  RefreshCw,
} from "lucide-react";
import { apiDelete, apiGet, apiPost } from "../lib/api";

interface MemoryEntry {
  id: string;
  text: string;
  createdAt?: string | number;
}

interface PendingMemoryEntry {
  id: string;
  target: "user" | "memory";
  text: string;
  source?: string;
  createdAt?: string | number;
}

interface AgentSkill {
  id: string;
  name: string;
  description: string;
  body: string;
  tags?: string[];
  status: "active" | "stale" | "archived";
  useCount?: number;
  lastUsedAt?: string | number;
  createdAt?: string | number;
  updatedAt?: string | number;
}

interface AgentMemoryState {
  user: MemoryEntry[];
  memory: MemoryEntry[];
  pending: PendingMemoryEntry[];
  skills: AgentSkill[];
  limits: { user: number; memory: number };
  usage: { userChars: number; memoryChars: number };
}

const DEFAULT_AGENT_MEMORY: AgentMemoryState = {
  user: [],
  memory: [],
  pending: [],
  skills: [],
  limits: { user: 2000, memory: 4000 },
  usage: { userChars: 0, memoryChars: 0 },
};

interface McpServerConfig {
  id: string;
  name: string;
  transport: "stdio" | "http" | "sse";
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
  const [importJson, setImportJson] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [testResults, setTestResults] = useState<Record<string, string>>({});

  // New MCP server form
  const [newName, setNewName] = useState("");
  const [newTransport, setNewTransport] = useState<"stdio" | "http" | "sse">(
    "stdio"
  );
  const [newCommand, setNewCommand] = useState("npx");
  const [newArgs, setNewArgs] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newAutoApprove, setNewAutoApprove] = useState(false);

  // Hermes-style Bounded Memory & Skills state
  const [agentMem, setAgentMem] =
    useState<AgentMemoryState>(DEFAULT_AGENT_MEMORY);
  const [newUserEntry, setNewUserEntry] = useState("");
  const [newMemoryEntry, setNewMemoryEntry] = useState("");
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [skillName, setSkillName] = useState("");
  const [skillDesc, setSkillDesc] = useState("");
  const [skillTags, setSkillTags] = useState("");
  const [skillBody, setSkillBody] = useState("");
  const [curatorRunning, setCuratorRunning] = useState(false);

  async function refreshAgentMemory() {
    try {
      const data = await apiGet<AgentMemoryState>("/agent-memory");
      if (data) {
        setAgentMem({
          user: data.user || [],
          memory: data.memory || [],
          pending: data.pending || [],
          skills: data.skills || [],
          limits: data.limits || { user: 2000, memory: 4000 },
          usage: data.usage || { userChars: 0, memoryChars: 0 },
        });
      }
    } catch {
      // Backend may not be ready yet; keep default empty state
    }
  }

  useEffect(() => {
    apiGet<any>("/setup/config")
      .then((c) => setSetupCfg(c || {}))
      .catch(() => {});
    apiGet<{ servers: McpServerConfig[] }>("/mcp/servers")
      .then((res) => setServers(res.servers || []))
      .catch(() => {});
    refreshAgentMemory();
  }, []);

  async function addMemoryEntry(target: "user" | "memory") {
    const text = (target === "user" ? newUserEntry : newMemoryEntry).trim();
    if (!text) return;
    try {
      const res = await apiPost<any>("/agent-memory/entry", { target, text });
      if (res && res.ok === false) {
        setStatusMsg(
          `Memory blocked: ${res.error || "Rejected by security/budget check."}`
        );
        return;
      }
      if (target === "user") setNewUserEntry("");
      else setNewMemoryEntry("");
      setStatusMsg(
        `Added entry to ${target === "user" ? "USER.md" : "MEMORY.md"}.`
      );
      await refreshAgentMemory();
    } catch (err: any) {
      setStatusMsg(`Failed to add memory entry: ${err.message}`);
    }
  }

  async function deleteMemoryEntry(target: "user" | "memory", id: string) {
    try {
      await apiDelete(
        `/agent-memory/entry/${target}/${encodeURIComponent(id)}`
      );
      setStatusMsg(
        `Removed entry from ${target === "user" ? "USER.md" : "MEMORY.md"}.`
      );
      await refreshAgentMemory();
    } catch (err: any) {
      setStatusMsg(`Failed to delete entry: ${err.message}`);
    }
  }

  async function handlePendingAction(id: string, action: "approve" | "reject") {
    try {
      const res = await apiPost<any>(
        `/agent-memory/pending/${encodeURIComponent(id)}/${action}`
      );
      if (res && res.ok === false) {
        setStatusMsg(`Pending ${action} failed: ${res.error || "Blocked."}`);
        return;
      }
      setStatusMsg(
        action === "approve"
          ? "Approved learning suggestion."
          : "Rejected learning suggestion."
      );
      await refreshAgentMemory();
    } catch (err: any) {
      setStatusMsg(`Pending ${action} failed: ${err.message}`);
    }
  }

  function startEditSkill(skill: AgentSkill) {
    setEditingSkillId(skill.id);
    setSkillName(skill.name || "");
    setSkillDesc(skill.description || "");
    setSkillTags((skill.tags || []).join(", "));
    setSkillBody(skill.body || "");
  }

  function resetSkillForm() {
    setEditingSkillId(null);
    setSkillName("");
    setSkillDesc("");
    setSkillTags("");
    setSkillBody("");
  }

  async function saveSkill() {
    const name = skillName.trim();
    const body = skillBody.trim();
    if (!name || !body) {
      setStatusMsg("Skill name and instructions body are required.");
      return;
    }
    const tags = skillTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      const payload: Record<string, any> = {
        name,
        description: skillDesc.trim(),
        body,
        tags,
      };
      if (editingSkillId) payload.id = editingSkillId;
      const res = await apiPost<any>("/agent-memory/skills", payload);
      if (res && res.ok === false) {
        setStatusMsg(
          `Skill blocked: ${res.error || "Rejected by security check."}`
        );
        return;
      }
      setStatusMsg(
        editingSkillId ? `Updated skill "${name}".` : `Created skill "${name}".`
      );
      resetSkillForm();
      await refreshAgentMemory();
    } catch (err: any) {
      setStatusMsg(`Failed to save skill: ${err.message}`);
    }
  }

  async function deleteSkill(id: string) {
    try {
      await apiDelete(`/agent-memory/skills/${encodeURIComponent(id)}`);
      if (editingSkillId === id) resetSkillForm();
      setStatusMsg("Deleted skill.");
      await refreshAgentMemory();
    } catch (err: any) {
      setStatusMsg(`Failed to delete skill: ${err.message}`);
    }
  }

  async function runCurator() {
    setCuratorRunning(true);
    try {
      const res = await apiPost<any>("/agent-memory/curator");
      const changed = res?.transitioned ?? res?.updated ?? 0;
      setStatusMsg(
        `Curator finished (${changed} skill status transition${changed === 1 ? "" : "s"}).`
      );
      await refreshAgentMemory();
    } catch (err: any) {
      setStatusMsg(`Curator failed: ${err.message}`);
    } finally {
      setCuratorRunning(false);
    }
  }

  async function saveSetup(patch: Record<string, any>) {
    const merged = { ...setupCfg, ...patch };
    setSetupCfg(merged);
    try {
      await apiPost("/setup/config", merged);
      setStatusMsg("Saved configuration.");
    } catch (err: any) {
      setStatusMsg(`Save failed: ${err.message}`);
    }
  }

  async function saveServers(next: McpServerConfig[]) {
    setServers(next);
    try {
      await apiPost("/mcp/servers", { servers: next });
      setStatusMsg("Saved MCP servers.");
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
      command: newTransport === "stdio" ? newCommand.trim() : "",
      args:
        newTransport === "stdio"
          ? newArgs.trim().split(/\s+/).filter(Boolean)
          : [],
      url: newTransport !== "stdio" ? newUrl.trim() : "",
      enabled: true,
      autoApprove: newAutoApprove,
    };
    await saveServers([...servers.filter((s) => s.name !== name), entry]);
    setNewName("");
    setNewArgs("");
    setNewUrl("");
  }

  async function handleImportJson() {
    try {
      const parsed = JSON.parse(importJson);
      const res = await apiPost<{ servers: McpServerConfig[] }>(
        "/mcp/import",
        parsed
      );
      setServers(res.servers || []);
      setImportJson("");
      setStatusMsg(`Imported ${res.servers?.length || 0} MCP server(s).`);
    } catch (err: any) {
      setStatusMsg(`Import failed: ${err.message}`);
    }
  }

  async function handleTestServer(s: McpServerConfig) {
    setTestResults((prev) => ({ ...prev, [s.name]: "Testing..." }));
    try {
      const res = await apiPost<{
        ok: boolean;
        toolCount?: number;
        error?: string;
      }>("/mcp/test", s);
      setTestResults((prev) => ({
        ...prev,
        [s.name]: res.ok
          ? `Connected (${res.toolCount} tools)`
          : `Error: ${res.error}`,
      }));
    } catch (err: any) {
      setTestResults((prev) => ({
        ...prev,
        [s.name]: `Error: ${err.message}`,
      }));
    }
  }

  async function runVaultSearch() {
    if (!searchQuery.trim()) return;
    try {
      const res = await apiPost<{ results: any[] }>("/obsidian/search", {
        query: searchQuery,
        limit: 6,
      });
      setSearchResults(res.results || []);
    } catch (err: any) {
      setStatusMsg(`Vault search error: ${err.message}`);
    }
  }

  const userLimit = agentMem.limits?.user || 2000;
  const memoryLimit = agentMem.limits?.memory || 4000;
  const userChars = agentMem.usage?.userChars || 0;
  const memoryChars = agentMem.usage?.memoryChars || 0;
  const userPct = Math.min(
    100,
    Math.round((userChars / Math.max(1, userLimit)) * 100)
  );
  const memoryPct = Math.min(
    100,
    Math.round((memoryChars / Math.max(1, memoryLimit)) * 100)
  );

  function barColor(pct: number) {
    if (pct >= 90) return "#ef4444";
    if (pct >= 75) return "#f59e0b";
    return "#3b82f6";
  }

  function skillStatusStyle(status: AgentSkill["status"]): React.CSSProperties {
    if (status === "active") {
      return {
        background: "rgba(34,197,94,0.16)",
        color: "#4ade80",
        border: "1px solid rgba(34,197,94,0.35)",
      };
    }
    if (status === "stale") {
      return {
        background: "rgba(245,158,11,0.16)",
        color: "#fbbf24",
        border: "1px solid rgba(245,158,11,0.35)",
      };
    }
    return {
      background: "rgba(148,163,184,0.14)",
      color: "#94a3b8",
      border: "1px solid rgba(148,163,184,0.3)",
    };
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {statusMsg && (
        <div
          className="badge badge-blue"
          style={{ alignSelf: "flex-start", padding: "6px 12px" }}
        >
          {statusMsg}
        </div>
      )}

      {/* 1. Agent Memory & Skills (Hermes-Style) */}
      <div className="card">
        <div className="card-title">
          <Brain size={16} /> Agent Memory &amp; Skills (Hermes-Style)
        </div>
        <p className="muted" style={{ marginBottom: 12 }}>
          Zero-config bounded memory (<code>USER.md</code> &amp;{" "}
          <code>MEMORY.md</code>) and reusable procedural skills injected
          automatically into chat—works out-of-the-box without an Obsidian
          vault.
        </p>

        {/* Bounded USER.md & MEMORY.md Cards */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 14,
            marginBottom: 16,
          }}
        >
          {/* USER.md */}
          <div
            style={{
              padding: 12,
              border: "1px solid var(--border)",
              borderRadius: 8,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div className="row" style={{ justifyContent: "space-between" }}>
              <strong>USER.md</strong>
              <span className="muted" style={{ fontSize: 12 }}>
                {userChars} / {userLimit} chars ({userPct}%)
              </span>
            </div>
            <div
              style={{
                height: 6,
                borderRadius: 4,
                background: "var(--border)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${userPct}%`,
                  height: "100%",
                  background: barColor(userPct),
                  transition: "width 0.2s ease",
                }}
              />
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                maxHeight: 190,
                overflowY: "auto",
              }}
            >
              {agentMem.user.length === 0 ? (
                <span className="muted" style={{ fontSize: 12 }}>
                  No user profile facts saved yet.
                </span>
              ) : (
                agentMem.user.map((entry) => (
                  <div
                    key={entry.id}
                    className="row"
                    style={{
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: 8,
                      padding: "6px 8px",
                      border: "1px solid var(--border)",
                      borderRadius: 6,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 13,
                        lineHeight: 1.4,
                        wordBreak: "break-word",
                      }}
                    >
                      {entry.text}
                    </span>
                    <button
                      className="btn btn-danger"
                      style={{ padding: "4px 6px", flexShrink: 0 }}
                      title="Delete entry"
                      onClick={() => deleteMemoryEntry("user", entry.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="row" style={{ gap: 6, marginTop: "auto" }}>
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Add user preference or profile fact..."
                value={newUserEntry}
                onChange={(e) => setNewUserEntry(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addMemoryEntry("user")}
              />
              <button
                className="btn btn-primary"
                onClick={() => addMemoryEntry("user")}
              >
                <Plus size={14} /> Add
              </button>
            </div>
          </div>

          {/* MEMORY.md */}
          <div
            style={{
              padding: 12,
              border: "1px solid var(--border)",
              borderRadius: 8,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div className="row" style={{ justifyContent: "space-between" }}>
              <strong>MEMORY.md</strong>
              <span className="muted" style={{ fontSize: 12 }}>
                {memoryChars} / {memoryLimit} chars ({memoryPct}%)
              </span>
            </div>
            <div
              style={{
                height: 6,
                borderRadius: 4,
                background: "var(--border)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${memoryPct}%`,
                  height: "100%",
                  background: barColor(memoryPct),
                  transition: "width 0.2s ease",
                }}
              />
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                maxHeight: 190,
                overflowY: "auto",
              }}
            >
              {agentMem.memory.length === 0 ? (
                <span className="muted" style={{ fontSize: 12 }}>
                  No agent memory notes saved yet.
                </span>
              ) : (
                agentMem.memory.map((entry) => (
                  <div
                    key={entry.id}
                    className="row"
                    style={{
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: 8,
                      padding: "6px 8px",
                      border: "1px solid var(--border)",
                      borderRadius: 6,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 13,
                        lineHeight: 1.4,
                        wordBreak: "break-word",
                      }}
                    >
                      {entry.text}
                    </span>
                    <button
                      className="btn btn-danger"
                      style={{ padding: "4px 6px", flexShrink: 0 }}
                      title="Delete entry"
                      onClick={() => deleteMemoryEntry("memory", entry.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="row" style={{ gap: 6, marginTop: "auto" }}>
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Add durable project or environment fact..."
                value={newMemoryEntry}
                onChange={(e) => setNewMemoryEntry(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addMemoryEntry("memory")}
              />
              <button
                className="btn btn-primary"
                onClick={() => addMemoryEntry("memory")}
              >
                <Plus size={14} /> Add
              </button>
            </div>
          </div>
        </div>

        {/* Pending Learning Suggestions */}
        {agentMem.pending.length > 0 && (
          <div
            style={{
              padding: 12,
              border: "1px solid rgba(59,130,246,0.4)",
              borderRadius: 8,
              marginBottom: 16,
              background: "rgba(59,130,246,0.06)",
            }}
          >
            <div
              className="row"
              style={{ justifyContent: "space-between", marginBottom: 8 }}
            >
              <strong style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Sparkles size={14} /> Pending Learning Suggestions (
                {agentMem.pending.length})
              </strong>
              <span className="muted" style={{ fontSize: 12 }}>
                Review before committing to system memory
              </span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {agentMem.pending.map((item) => (
                <div
                  key={item.id}
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "8px 10px",
                    border: "1px solid var(--border)",
                    borderRadius: 6,
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div className="row" style={{ gap: 6, marginBottom: 4 }}>
                      <span className="badge badge-blue">
                        {item.target === "user" ? "USER.md" : "MEMORY.md"}
                      </span>
                      {item.source && (
                        <span className="muted" style={{ fontSize: 11 }}>
                          from {item.source}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 13 }}>{item.text}</div>
                  </div>
                  <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                    <button
                      className="btn btn-primary"
                      onClick={() => handlePendingAction(item.id, "approve")}
                    >
                      <Check size={14} /> Approve
                    </button>
                    <button
                      className="btn btn-danger"
                      onClick={() => handlePendingAction(item.id, "reject")}
                    >
                      <X size={14} /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Reusable Skills Library */}
        <div
          style={{
            padding: 12,
            border: "1px solid var(--border)",
            borderRadius: 8,
          }}
        >
          <div
            className="row"
            style={{ justifyContent: "space-between", marginBottom: 10 }}
          >
            <strong>Reusable Skills Library ({agentMem.skills.length})</strong>
            <button
              className="btn"
              onClick={runCurator}
              disabled={curatorRunning}
            >
              <RefreshCw size={14} />{" "}
              {curatorRunning ? "Running Curator..." : "Run Curator"}
            </button>
          </div>

          {agentMem.skills.length === 0 ? (
            <p className="muted" style={{ fontSize: 12, marginBottom: 12 }}>
              No skills yet. Create a reusable workflow below so Aether can
              automatically load it when relevant.
            </p>
          ) : (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 8,
                marginBottom: 14,
              }}
            >
              {agentMem.skills.map((skill) => (
                <div
                  key={skill.id}
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 10,
                    padding: 10,
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div
                      className="row"
                      style={{ gap: 8, flexWrap: "wrap", marginBottom: 4 }}
                    >
                      <strong>{skill.name}</strong>
                      <span
                        className="badge"
                        style={{
                          ...skillStatusStyle(skill.status),
                          fontSize: 11,
                          padding: "2px 7px",
                          borderRadius: 999,
                        }}
                      >
                        {skill.status}
                      </span>
                      <span className="muted" style={{ fontSize: 12 }}>
                        uses: {skill.useCount ?? 0}
                      </span>
                      {(skill.tags || []).map((tag) => (
                        <span
                          key={tag}
                          className="badge badge-blue"
                          style={{ fontSize: 11 }}
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                    {skill.description && (
                      <div
                        className="muted"
                        style={{ fontSize: 12, marginBottom: 4 }}
                      >
                        {skill.description}
                      </div>
                    )}
                    <div
                      className="muted"
                      style={{
                        fontSize: 12,
                        whiteSpace: "pre-wrap",
                        maxHeight: 72,
                        overflow: "hidden",
                      }}
                    >
                      {skill.body}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                    <button
                      className="btn"
                      title="Edit skill"
                      onClick={() => startEditSkill(skill)}
                    >
                      <Edit3 size={14} /> Edit
                    </button>
                    <button
                      className="btn btn-danger"
                      title="Delete skill"
                      onClick={() => deleteSkill(skill.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Create / Edit Skill Form */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              paddingTop: 10,
              borderTop: "1px solid var(--border)",
            }}
          >
            <strong style={{ fontSize: 13 }}>
              {editingSkillId ? "Edit Skill" : "Create New Skill"}
            </strong>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr 1fr",
                gap: 8,
              }}
            >
              <input
                className="input"
                placeholder="Skill name (e.g. git-release)"
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
              />
              <input
                className="input"
                placeholder="Short description"
                value={skillDesc}
                onChange={(e) => setSkillDesc(e.target.value)}
              />
              <input
                className="input"
                placeholder="Tags (comma-separated)"
                value={skillTags}
                onChange={(e) => setSkillTags(e.target.value)}
              />
            </div>
            <textarea
              className="input"
              rows={3}
              placeholder="Skill instructions / procedure body..."
              value={skillBody}
              onChange={(e) => setSkillBody(e.target.value)}
            />
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-primary" onClick={saveSkill}>
                <Plus size={14} />{" "}
                {editingSkillId ? "Update Skill" : "Save Skill"}
              </button>
              {editingSkillId && (
                <button className="btn" onClick={resetSkillForm}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Obsidian Vault Logging & Enhanced Memory */}
      <div className="card">
        <div className="card-title">
          <BookMarked size={16} /> Obsidian Vault (Logging &amp; Enhanced
          Memory)
        </div>
        <p className="muted" style={{ marginBottom: 10 }}>
          Point directly to a local Obsidian vault folder. Aether writes
          structured logs to <code>Aether/Logs/</code>, long-term memory notes
          to <code>Aether/Memory/</code>, and searches notes offline.
        </p>
        <div className="row" style={{ gap: 8, marginBottom: 10 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Path to local Obsidian Vault folder"
            value={setupCfg.obsidianVaultPath || ""}
            onChange={(e) =>
              setSetupCfg({ ...setupCfg, obsidianVaultPath: e.target.value })
            }
          />
          <button
            className="btn btn-primary"
            onClick={() =>
              saveSetup({
                obsidianVaultPath: setupCfg.obsidianVaultPath || "",
                obsidianAutoLog: setupCfg.obsidianAutoLog !== false,
                obsidianMemoryEnabled: setupCfg.obsidianMemoryEnabled !== false,
                obsidianMirrorCollections: Boolean(
                  setupCfg.obsidianMirrorCollections
                ),
              })
            }
          >
            Save Vault
          </button>
        </div>
        <div
          className="row"
          style={{ gap: 18, flexWrap: "wrap", marginBottom: 12 }}
        >
          <label className="row" style={{ gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={setupCfg.obsidianAutoLog !== false}
              onChange={(e) => saveSetup({ obsidianAutoLog: e.target.checked })}
            />
            Auto-log sessions to <code>Aether/Logs/</code>
          </label>
          <label className="row" style={{ gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={setupCfg.obsidianMemoryEnabled !== false}
              onChange={(e) =>
                saveSetup({ obsidianMemoryEnabled: e.target.checked })
              }
            />
            Inject relevant vault notes as enhanced memory
          </label>
          <label className="row" style={{ gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={Boolean(setupCfg.obsidianMirrorCollections)}
              onChange={(e) =>
                saveSetup({ obsidianMirrorCollections: e.target.checked })
              }
            />
            Mirror Story Bible / Journal / Docs to{" "}
            <code>Aether/Collections/</code>
          </label>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Test vault memory search..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && runVaultSearch()}
          />
          <button className="btn" onClick={runVaultSearch}>
            <Search size={14} /> Search Vault
          </button>
        </div>
        {searchResults.length > 0 && (
          <div
            style={{
              marginTop: 10,
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            {searchResults.map((r, i) => (
              <div
                key={i}
                style={{
                  padding: 8,
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                }}
              >
                <div style={{ fontWeight: 600 }}>
                  {r.title} <span className="muted">({r.relPath})</span>
                </div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {r.snippet}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Unified MCP Servers & Plugins */}
      <div className="card">
        <div className="card-title">
          <Plug size={16} /> MCP Servers &amp; Plugins (OpenAI, Claude &amp;
          Local)
        </div>
        <p className="muted" style={{ marginBottom: 10 }}>
          Connect local <code>stdio</code> or remote Streamable HTTP/SSE MCP
          servers. Tool calls prompt for approval by default unless Auto-approve
          is enabled per server.
        </p>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 120px 1fr 1fr auto",
            gap: 8,
            marginBottom: 10,
          }}
        >
          <input
            className="input"
            placeholder="Server name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <select
            className="input"
            value={newTransport}
            onChange={(e) => setNewTransport(e.target.value as any)}
          >
            <option value="stdio">stdio</option>
            <option value="http">HTTP</option>
            <option value="sse">SSE</option>
          </select>
          {newTransport === "stdio" ? (
            <>
              <input
                className="input"
                placeholder="Command (e.g. npx)"
                value={newCommand}
                onChange={(e) => setNewCommand(e.target.value)}
              />
              <input
                className="input"
                placeholder="Args (space-separated)"
                value={newArgs}
                onChange={(e) => setNewArgs(e.target.value)}
              />
            </>
          ) : (
            <input
              className="input"
              style={{ gridColumn: "span 2" }}
              placeholder="Server URL (https://...)"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
            />
          )}
          <button className="btn btn-primary" onClick={addServer}>
            <Plus size={14} /> Add
          </button>
        </div>

        <label
          className="row"
          style={{ gap: 6, marginBottom: 12, cursor: "pointer", fontSize: 12 }}
        >
          <input
            type="checkbox"
            checked={newAutoApprove}
            onChange={(e) => setNewAutoApprove(e.target.checked)}
          />
          Auto-approve tools for this new server
        </label>

        {servers.length === 0 ? (
          <p className="muted">No MCP servers configured yet.</p>
        ) : (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              marginBottom: 14,
            }}
          >
            {servers.map((s) => (
              <div
                key={s.name}
                className="row"
                style={{
                  justifyContent: "space-between",
                  padding: 10,
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                }}
              >
                <div>
                  <strong>{s.name}</strong>{" "}
                  <span className="badge badge-blue">{s.transport}</span>{" "}
                  <span className="muted" style={{ fontSize: 12 }}>
                    {s.transport === "stdio"
                      ? `${s.command} ${(s.args || []).join(" ")}`
                      : s.url}
                  </span>
                  {testResults[s.name] && (
                    <div className="muted" style={{ fontSize: 12 }}>
                      {testResults[s.name]}
                    </div>
                  )}
                </div>
                <div className="row" style={{ gap: 10 }}>
                  <label
                    className="row"
                    style={{ gap: 4, fontSize: 12, cursor: "pointer" }}
                  >
                    <input
                      type="checkbox"
                      checked={s.enabled !== false}
                      onChange={(e) =>
                        saveServers(
                          servers.map((item) =>
                            item.name === s.name
                              ? { ...item, enabled: e.target.checked }
                              : item
                          )
                        )
                      }
                    />
                    Enabled
                  </label>
                  <label
                    className="row"
                    style={{ gap: 4, fontSize: 12, cursor: "pointer" }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(s.autoApprove)}
                      onChange={(e) =>
                        saveServers(
                          servers.map((item) =>
                            item.name === s.name
                              ? { ...item, autoApprove: e.target.checked }
                              : item
                          )
                        )
                      }
                    />
                    Auto-approve
                  </label>
                  <button className="btn" onClick={() => handleTestServer(s)}>
                    Test
                  </button>
                  <button
                    className="btn btn-danger"
                    onClick={() =>
                      saveServers(
                        servers.filter((item) => item.name !== s.name)
                      )
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="muted" style={{ fontSize: 12 }}>
            Import Claude Desktop / Cursor <code>mcpServers</code> JSON:
          </span>
          <textarea
            className="input"
            rows={3}
            placeholder='{"mcpServers": {"filesystem": {"command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "."]}}}'
            value={importJson}
            onChange={(e) => setImportJson(e.target.value)}
          />
          <div className="row">
            <button className="btn" onClick={handleImportJson}>
              <Upload size={14} /> Import JSON
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
