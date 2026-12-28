# Design Spec: Obsidian Logging & Enhanced Memory + Native OpenAI/Claude & MCP Plugin Support

## 1. Overview
This specification defines the architecture for adding three tightly integrated capabilities to **Aether Agentic Studio**:
1. **Obsidian Vault Integration** for automatic structured logging and local enhanced memory (passive retrieval + active memory tools).
2. **Native OpenAI & Anthropic (Claude) Provider Profiles** with first-class native tool-calling adapters (plus XML fallback for local models).
3. **Unified MCP Client & Plugin System** supporting local `stdio` and remote Streamable HTTP / SSE MCP servers across all Aether sections.

---

## 2. Obsidian Logging & Enhanced Memory

### 2.1 Direct Vault Integration
- **Configuration**: Stored in `data/setup_config.json` (and included in `aetheragentData.dav`):
  - `obsidianVaultPath`: absolute path to a user-selected local Obsidian vault folder.
  - `obsidianAutoLog`: boolean (default `true` when vault path is set).
  - `obsidianMemoryEnabled`: boolean (default `true` when vault path is set).
  - `obsidianMirrorCollections`: boolean (default `false` — opt-in).
- **Access Mode**: Direct filesystem read/write of standard `.md` files with YAML frontmatter and `[[wikilinks]]`. No Obsidian desktop app, CLI, or community REST plugin is required. Optional `obsidian://open?vault=...&file=...` deep-links are provided in the UI.

### 2.2 Vault Folder Layout
Inside `<obsidianVaultPath>`:
- `Aether/Logs/YYYY-MM-DD.md` (or per-session notes): Automatic structured logs of AI chat turns, MCP tool-call traces, and coding/scratchpad summaries with YAML frontmatter (`date`, `section`, `provider`, `model`, `tags`).
- `Aether/Memory/`: Long-term distilled facts, preferences, and project decisions created via active memory tools.
- `Aether/Collections/` *(opt-in)*: Markdown mirror of existing Aether collections (`story_bible`, `journal`, `docs`, `brainstorm_notes`) when `obsidianMirrorCollections` is enabled, leaving `~/Documents/Aether/` untouched.

### 2.3 Enhanced Memory (Passive + Active)
- **Passive Retrieval**:
  - A local lexical index (`server/obsidian-memory.mjs`) scores vault `.md` files using BM25/keyword matching weighted by title, YAML frontmatter tags, and `[[wikilinks]]`.
  - Zero extra embedding models or vector databases; works 100% offline and stays within Aether's **Isolated Runtime** philosophy.
  - Injects top-K relevant excerpts into the system prompt when memory is toggled on for a session.
- **Active Memory Tools**:
  - Built-in tools exposed to models alongside MCP tools:
    - `obsidian_search(query, limit?)` — search vault notes by keyword/tag.
    - `obsidian_read(path)` — read a specific note from the vault.
    - `obsidian_write_memory(title, content, tags?)` — create/update a note inside `Aether/Memory/` (governed by the tool approval policy).

---

## 3. Native OpenAI & Anthropic (Claude) Provider Profiles

### 3.1 Configuration & Persistence
- Extend `data/setup_config.json` with first-class **Provider Profiles** alongside the existing Local/Custom OpenAI-compatible endpoint:
  - `openai`: `{ apiKey, baseUrl (default https://api.openai.com/v1), defaultModel }`
  - `anthropic`: `{ apiKey, baseUrl (default https://api.anthropic.com), defaultModel }`
  - `local`: existing `llama-server` / custom OpenAI-compatible endpoint config.
- Extend `data/section_models.json` so each section (`chat`, `coding`, `docs`, `creative`, `scratchpad`, etc.) can select `{ provider, endpoint, model }`.
- All provider credentials remain in `setup_config.json` so they are automatically backed up/restored by `aetheragentData.dav` (`server/setup-archive.mjs`).

### 3.2 Unified Provider Adapter (`server/providers.mjs`)
- **OpenAI Adapter**: Calls `POST /chat/completions` with `Authorization: Bearer <key>` and native `tools` / `tool_calls` support.
- **Anthropic (Claude) Adapter**: Calls `POST /v1/messages` with `x-api-key` and `anthropic-version` headers, translating Aether's internal message/tool schema to/from Claude's `tools`, `tool_use`, and `tool_result` blocks.
- **Local Model Fallback**: Uses native OpenAI `tools` when the local endpoint supports it, and automatically falls back to Aether's existing prompt-engineered XML `<tool>{...}</tool>` loop (from `server/coding-agent.mjs`) for local models without native function calling.

---

## 4. Unified MCP Client & Plugin System

### 4.1 Persistence & Schema
- Add `mcp_servers` to `COLLECTION_REGISTRY` in `server/store.mjs` (marked for inclusion in `ARCHIVE_FILES` / `aetheragentData.dav`).
- Compatible with standard Claude Desktop / Cursor `mcpServers` JSON format so users can paste or import/export existing configs, plus a UI form for adding/editing servers:
  - **Local `stdio` transport**: `{ transport: "stdio", command, args, env, enabled, autoApprove }`
  - **Remote Streamable HTTP / SSE transport**: `{ transport: "http" | "sse", url, headers, enabled, autoApprove }`

### 4.2 MCP Client Manager (`server/mcp-client.mjs`)
- Uses the official `@modelcontextprotocol/sdk` client to manage server lifecycles, discover tools (`tools/list`), and execute tool calls (`tools/call`).
- Exposes REST endpoints in `server/index.mjs` for listing servers, testing connections, importing/exporting `mcpServers` JSON, and listing discovered tools.

### 4.3 Approval Policy & Shared Pipeline
- **Approval Policy**: By default, Aether prompts the user for approval before executing any MCP tool call (or `obsidian_write_memory`), displaying the server name, tool name, and JSON arguments. Each MCP server has an **Auto-approve** toggle in the Plugins/MCP panel for trusted servers.
- **Shared Backend Pipeline**: Both Obsidian memory injection and the MCP/built-in tool-calling loop are integrated into the shared chat/agent execution pipeline (`server/llama.mjs` / `server/providers.mjs` + `server/coding-agent.mjs`), making them available across all Aether sections with per-session UI toggles.

---

## 5. Implementation Phases
1. **Phase 1 — Provider Layer**: Add `server/providers.mjs` (OpenAI + native Anthropic `/v1/messages` + local XML fallback) and update `setup_config.json` / `section_models.json` + Settings UI.
2. **Phase 2 — Obsidian Vault & Memory**: Add `server/obsidian-memory.mjs` (direct `.md` logger, lexical/tag/wikilink search, built-in memory tools, optional collection mirror) + Obsidian Settings UI.
3. **Phase 3 — MCP Client & Plugins UI**: Add `mcp_servers` to `COLLECTION_REGISTRY`, implement `server/mcp-client.mjs` (`stdio` + Streamable HTTP/SSE), wire the approval flow and shared tool-calling loop, and add the MCP/Plugins UI panel + per-session toggles.
4. **Phase 4 — Verification**: Run `npm run check` (`tsc --noEmit` + collection & leak checks) and end-to-end local verification via `npm start`.
