import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { spawn } from "child_process";
import { scanHardware } from "./hardware.mjs";
import {
  exportSetupArchive,
  importSetupArchive,
  searchForSetupArchives,
} from "./setup-archive.mjs";
import { createStore } from "./store.mjs";
import { createSshTunnelManager } from "./ssh-tunnel.mjs";
import { createModelDownloadManager } from "./model-downloads.mjs";
import { createMediaJobManager } from "./media-jobs.mjs";
import {
  loadSearchResources,
  saveSearchResources,
  runOsintCrawl,
  runMultiProviderSearch,
  runDomainRecon,
} from "./osint-engine.mjs";
import {
  createSecurityManager,
  validatePublicHttpUrl,
  scanPromptText,
  untrustedContextMessage,
  UNTRUSTED_CONTEXT_POLICY,
} from "./security.mjs";
import { createDeepResearchEngine } from "./deep-research.mjs";
import { createSearchLearner } from "./search-learning.mjs";
import { createAgentMemoryManager } from "./agent-memory.mjs";
import { createGalleryManager } from "./gallery.mjs";
import { runCodeSnippet, createDevServerManager } from "./code-runner.mjs";
import {
  ensureUserAetherFolders,
  syncCollectionToUserDocs,
} from "./user-files.mjs";
import { providerChatCompletion, readSetupConfig } from "./providers.mjs";
import {
  OBSIDIAN_TOOLS,
  getObsidianConfig,
  appendSessionLog,
  searchVaultNotes,
  readVaultNote,
  writeMemoryNote,
  mirrorCollectionToObsidian,
  executeObsidianTool,
} from "./obsidian-memory.mjs";
import {
  createMcpManager,
  normalizeMcpServersList,
  exportMcpServersJson,
} from "./mcp-client.mjs";
import {
  getLlamaStatus,
  updateLlamaConfig,
  scanLocalGgufModels,
  startLlamaServer,
  stopLlamaServer,
  chatCompletion,
  autoStartOnBoot,
} from "./llama.mjs";
import {
  listSkills,
  runCodingAgent,
  readTree,
  readWorkspaceFile,
  writeWorkspaceFile,
  createProject,
  runWorkspaceCommand,
  searchWorkspaceFiles,
  previewFileDiff,
} from "./coding-agent.mjs";

import os from "os";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AETHER_HOME = process.env.AETHER_HOME || path.join(__dirname, "..");
const DATA_DIR = path.join(AETHER_HOME, "data");
const OUTPUTS_DIR = path.join(AETHER_HOME, "outputs");
const MODELS_DIR = path.join(AETHER_HOME, "models");
const BRAINSTORM_DIR = path.join(AETHER_HOME, "brainstorm");

function getPythonExe() {
  const candidates = [
    path.join(AETHER_HOME, "runtime", "venv", "Scripts", "python.exe"),
    path.join(AETHER_HOME, "runtime", "python", "python.exe"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return "python";
}

for (const d of [DATA_DIR, OUTPUTS_DIR, MODELS_DIR, BRAINSTORM_DIR]) {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
}
ensureUserAetherFolders();

const DEFAULT_SECTION_MODELS = {
  chat: {
    provider: "llama.cpp",
    endpoint: "http://127.0.0.1:8080/v1",
    model: "Qwen3-14B-Q4_K_M",
  },
  docs: {
    provider: "llama.cpp",
    endpoint: "http://127.0.0.1:8080/v1",
    model: "Qwen3-14B-Q4_K_M",
  },
  osint: {
    provider: "llama.cpp",
    endpoint: "http://127.0.0.1:8080/v1",
    model: "Qwen2.5-VL-7B-Instruct-Q4_K_M",
  },
  face: {
    provider: "local-vision",
    endpoint: "http://127.0.0.1:8080/v1",
    model: "InsightFace-Buffalo_L + Qwen2.5-VL",
  },
  journal: {
    provider: "llama.cpp",
    endpoint: "http://127.0.0.1:8080/v1",
    model: "Gemma-3-12B-Q4_K_M",
  },
  books: {
    provider: "llama.cpp",
    endpoint: "http://127.0.0.1:8080/v1",
    model: "Qwen3-30B-A3B-MoE-IQ4_XS",
  },
  brainstorm: {
    provider: "llama.cpp",
    endpoint: "http://127.0.0.1:8080/v1",
    model: "Qwen3-14B-Q4_K_M",
  },
  coding: {
    provider: "llama.cpp",
    endpoint: "http://127.0.0.1:8080/v1",
    model: "Qwen2.5-3B-Instruct-abliterated.Q4_K_M.gguf",
  },
  research: {
    provider: "llama.cpp",
    endpoint: "http://127.0.0.1:8080/v1",
    model: "Qwen2.5-7B-Instruct-Q4_K_M",
  },
  image: {
    provider: "c-test",
    endpoint: "http://127.0.0.1:7860",
    model: "Flux.1-Dev-GGUF-Q4_K_S",
  },
  video: {
    provider: "c-test",
    endpoint: "http://127.0.0.1:7861",
    model: "Wan-2.1-1.3B-GGUF-Q4",
  },
};

const store = createStore(DATA_DIR, {
  onCollectionWrite: (name, data) => {
    syncCollectionToUserDocs(name, data);
    const obs = getObsidianConfig(readSetupConfig());
    if (obs.enabled && obs.mirrorCollections) {
      try {
        mirrorCollectionToObsidian({ vaultPath: obs.vaultPath, name, data });
      } catch {
        // ignore obsidian mirror error
      }
    }
  },
});
const { readJson, writeJson } = store;
const mcpManager = createMcpManager({
  getServers: () => store.getCollection("mcp_servers"),
});
const securityManager = createSecurityManager(store);
const agentMemory = createAgentMemoryManager(store, { securityManager });
const searchLearner = createSearchLearner(store);
const galleryManager = createGalleryManager({ dataDir: DATA_DIR, store });
const devServerManager = createDevServerManager();
const deepResearch = createDeepResearchEngine({
  store,
  runCompletion: async ({
    section = "research",
    messages = [],
    temperature = 0.3,
  }) => {
    const sectionModels = readJson("section_models", DEFAULT_SECTION_MODELS);
    const cfg =
      sectionModels[section] || sectionModels.research || sectionModels.chat;
    const setupCfg = readSetupConfig();
    const result = await providerChatCompletion({
      provider: cfg.provider,
      endpoint: cfg.endpoint,
      model: cfg.model,
      messages,
      temperature,
      section,
      setupConfig: setupCfg,
    });
    return result?.content || "";
  },
  securityManager,
  searchLearner,
  searchFn: async (query, opts) => {
    return runMultiProviderSearch(query, { ...(opts || {}), searchLearner });
  },
});

const sshTunnel = createSshTunnelManager();
const modelDownloads = createModelDownloadManager({ modelsDir: MODELS_DIR });
const mediaJobs = createMediaJobManager({
  outputsDir: OUTPUTS_DIR,
  mediaRunnerPath: path.join(__dirname, "media_runner.py"),
  getPythonExe,
  dataDir: DATA_DIR,
  cwd: AETHER_HOME,
  onBeforeLocalGenerate: stopLlamaServer,
});

const app = express();
app.use(cors());
app.use(express.json({ limit: "40mb" }));
app.use("/outputs", express.static(OUTPUTS_DIR));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// Hardware Scanner
app.get("/api/hardware/scan", async (_req, res) => {
  try {
    const result = await scanHardware();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// llama.cpp Loader
app.get("/api/llama/status", (_req, res) => {
  res.json(getLlamaStatus());
});

app.post("/api/llama/config", (req, res) => {
  res.json(updateLlamaConfig(req.body || {}));
});

app.get("/api/llama/scan-models", (req, res) => {
  const dir = typeof req.query.dir === "string" ? req.query.dir : undefined;
  res.json({ models: scanLocalGgufModels(dir) });
});

app.post("/api/llama/start", (req, res) => {
  res.json(startLlamaServer(req.body || {}));
});

app.post("/api/llama/stop", (_req, res) => {
  res.json(stopLlamaServer());
});

// SSH Tunnel / Remote GPU Connection Manager
app.get("/api/ssh/status", (_req, res) => {
  res.json(sshTunnel.getStatus());
});

app.post("/api/ssh/connect", (req, res) => {
  const result = sshTunnel.connect(req.body || {});
  if (result.error)
    return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

app.post("/api/ssh/disconnect", (_req, res) => {
  res.json(sshTunnel.disconnect());
});

// In-app Model Download Manager
app.get("/api/models/downloads", (_req, res) => {
  res.json(modelDownloads.listDownloads());
});

app.post("/api/models/download", (req, res) => {
  const result = modelDownloads.startDownload(req.body || {});
  if (result.error)
    return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

// Neural InsightFace (ArcFace) local facial comparison endpoint
app.post("/api/face/arcface", (req, res) => {
  const { img1DataUrl, img2DataUrl } = req.body || {};
  if (!img1DataUrl || !img2DataUrl)
    return res.status(400).json({ error: "Two images required" });
  const tmp1 = path.join(DATA_DIR, "_face1.png");
  const tmp2 = path.join(DATA_DIR, "_face2.png");
  try {
    fs.writeFileSync(
      tmp1,
      Buffer.from(img1DataUrl.split(",")[1] || "", "base64")
    );
    fs.writeFileSync(
      tmp2,
      Buffer.from(img2DataUrl.split(",")[1] || "", "base64")
    );
  } catch (err) {
    return res
      .status(400)
      .json({ error: `Invalid image data: ${err.message}` });
  }
  const py = spawn(
    "python",
    [path.join(__dirname, "face_arcface.py"), tmp1, tmp2],
    { stdio: "pipe" }
  );
  let out = "";
  py.stdout?.on("data", (d) => (out += d.toString()));
  py.on("error", () =>
    res.json({
      available: false,
      error: "Python not in PATH; using built-in structural comparison.",
    })
  );
  py.on("close", () => {
    try {
      res.json(JSON.parse(out.trim()));
    } catch {
      res.json({
        available: false,
        error:
          out.trim() || "InsightFace unavailable; using built-in comparison.",
      });
    }
  });
});

app.post("/api/llama/chat", async (req, res) => {
  try {
    const {
      section = "chat",
      messages = [],
      temperature,
      provider: reqProvider,
      model: reqModel,
      endpoint: reqEndpoint,
      useObsidianMemory = true,
      useAgentMemory = true,
      useMcpTools = true,
      approvedToolCallIds = [],
      approveAllTools = false,
    } = req.body || {};
    const sectionModels = readJson("section_models", DEFAULT_SECTION_MODELS);
    const cfg = sectionModels[section] || sectionModels.chat;
    const setupCfg = readSetupConfig();
    const obsCfg = getObsidianConfig(setupCfg);

    const provider = reqProvider || cfg.provider;
    const model = reqModel || cfg.model;
    const endpoint = reqEndpoint || cfg.endpoint;

    // 1. Passive Obsidian memory injection & Prompt Guard scan
    const workingMessages = Array.isArray(messages) ? [...messages] : [];
    const lastUserMsg =
      [...workingMessages].reverse().find((m) => m.role === "user")?.content ||
      "";
    if (
      securityManager.getPolicy().promptGuardEnabled &&
      typeof lastUserMsg === "string" &&
      lastUserMsg.trim()
    ) {
      const scan = scanPromptText(lastUserMsg);
      if (
        scan.riskLevel &&
        scan.riskLevel !== "none" &&
        scan.riskLevel !== "low"
      ) {
        securityManager.recordAudit({
          category: "prompt_guard",
          action: "suspicious_prompt_detected",
          detail: `Risk=${scan.riskLevel}; findings=${scan.findings.map((f) => f.type).join(", ")}`,
          severity: scan.riskLevel === "high" ? "warn" : "info",
        });
      }
    }
    let injectedMemories = [];
    if (
      useObsidianMemory &&
      obsCfg.enabled &&
      obsCfg.memoryEnabled &&
      typeof lastUserMsg === "string" &&
      lastUserMsg.trim()
    ) {
      injectedMemories = searchVaultNotes({
        vaultPath: obsCfg.vaultPath,
        query: lastUserMsg,
        limit: 4,
      });
      if (injectedMemories.length > 0) {
        const memBlock = injectedMemories
          .map((m) => `### [[${m.title}]] (${m.relPath})\n${m.snippet}`)
          .join("\n\n");
        workingMessages.unshift({
          role: "system",
          content: `Relevant notes from the user's Obsidian Vault (use as enhanced memory when helpful):\n\n${memBlock}`,
        });
      }
    }

    if (useAgentMemory !== false) {
      const agentMemBlock = agentMemory.buildSystemPromptBlock(
        typeof lastUserMsg === "string" ? lastUserMsg : ""
      );
      if (agentMemBlock) {
        workingMessages.unshift({
          role: "system",
          content: agentMemBlock,
        });
      }
    }

    // 2. Gather active tools (Obsidian built-ins + enabled MCP servers)
    const activeTools = [];
    if (useMcpTools) {
      if (obsCfg.enabled) activeTools.push(...OBSIDIAN_TOOLS);
      const mcpTools = await mcpManager.listAllTools();
      activeTools.push(...mcpTools);
    }
    const toolMap = new Map(activeTools.map((t) => [t.name, t]));
    const approvedSet = new Set(
      Array.isArray(approvedToolCallIds) ? approvedToolCallIds : []
    );

    // 3. Tool-calling loop (max 5 turns)
    const toolTraces = [];
    let finalResult = { content: "", toolCalls: [], provider, model };
    for (let step = 0; step < 5; step++) {
      finalResult = await providerChatCompletion({
        provider,
        endpoint,
        model,
        messages: workingMessages,
        tools: activeTools,
        temperature,
        section,
        setupConfig: setupCfg,
      });

      if (!finalResult.toolCalls || finalResult.toolCalls.length === 0) break;

      // Check approval policy via SecurityManager
      const hasUntrustedContext = workingMessages.some((m) =>
        Boolean(m?.metadata?.toolGateUntrusted)
      );
      const denied = [];
      const unapproved = [];
      for (const tc of finalResult.toolCalls) {
        const def = toolMap.get(tc.name);
        if (!def) continue;
        const evalResult = securityManager.evaluateToolCall({
          toolName: tc.name,
          serverName: def.serverName || "obsidian",
          isMutating: Boolean(def.requiresApproval),
          isSensitive: Boolean(def.isSensitive),
          hasUntrustedContext,
        });
        if (evalResult.decision === "deny") {
          denied.push({ tc, reason: evalResult.reason });
        } else if (
          evalResult.decision === "ask" &&
          !approveAllTools &&
          !approvedSet.has(tc.id)
        ) {
          unapproved.push(tc);
        }
      }

      if (denied.length > 0) {
        securityManager.recordAudit({
          category: "tool_policy",
          action: "tool_denied",
          detail: denied.map((d) => `${d.tc.name}: ${d.reason}`).join("; "),
          severity: "warn",
        });
        workingMessages.push({
          role: "assistant",
          content: finalResult.content || "",
          tool_calls: finalResult.toolCalls,
        });
        for (const { tc, reason } of denied) {
          toolTraces.push({
            id: tc.id,
            name: tc.name,
            source: toolMap.get(tc.name)?.serverName || "obsidian",
            arguments: tc.arguments,
            status: `denied: ${reason}`,
          });
          workingMessages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify({ ok: false, error: reason }),
          });
        }
        continue;
      }

      if (unapproved.length > 0) {
        return res.json({
          reply: finalResult.content || "",
          model: finalResult.model,
          provider: finalResult.provider,
          endpoint,
          pendingApprovals: unapproved.map((tc) => ({
            id: tc.id,
            name: tc.name,
            serverName: toolMap.get(tc.name)?.serverName || "obsidian",
            arguments: tc.arguments,
          })),
          toolTraces,
          memoriesUsed: injectedMemories,
        });
      }

      workingMessages.push({
        role: "assistant",
        content: finalResult.content || "",
        tool_calls: finalResult.toolCalls,
      });

      for (const tc of finalResult.toolCalls) {
        const def = toolMap.get(tc.name);
        let toolOutput;
        let status = "ok";
        try {
          if (tc.name.startsWith("obsidian_")) {
            toolOutput = executeObsidianTool(
              obsCfg.vaultPath,
              tc.name,
              tc.arguments
            );
          } else if (tc.name.startsWith("mcp__")) {
            toolOutput = await mcpManager.callTool(tc.name, tc.arguments);
          } else {
            throw new Error(`Unknown tool: ${tc.name}`);
          }
        } catch (err) {
          status = `error: ${err.message}`;
          toolOutput = { ok: false, error: err.message };
        }
        toolTraces.push({
          id: tc.id,
          name: tc.name,
          source: def?.serverName || "obsidian",
          arguments: tc.arguments,
          status,
        });
        workingMessages.push({
          role: "tool",
          tool_call_id: tc.id,
          content:
            typeof toolOutput === "string"
              ? toolOutput
              : JSON.stringify(toolOutput),
        });
      }
    }

    // 4. Automatic Obsidian session logging
    let logInfo = null;
    if (obsCfg.enabled && obsCfg.autoLog) {
      try {
        logInfo = appendSessionLog({
          vaultPath: obsCfg.vaultPath,
          section,
          provider: finalResult.provider,
          model: finalResult.model,
          userPrompt: typeof lastUserMsg === "string" ? lastUserMsg : "",
          assistantReply: finalResult.content,
          toolTraces,
        });
      } catch {
        // ignore log write failure
      }
    }

    res.json({
      reply: finalResult.content,
      model: finalResult.model,
      provider: finalResult.provider,
      endpoint,
      toolTraces,
      memoriesUsed: injectedMemories,
      obsidianLog: logInfo,
    });
  } catch (err) {
    res.status(502).json({
      error: err.message,
      hint: "Check your provider API key (OpenAI / Anthropic) or ensure llama-server is running on the configured endpoint.",
    });
  }
});

// Scratchpad Infinite-Memory Agent (Think -> Write Notes -> Clear Context -> Synthesize Final Document)
app.post("/api/scratchpad/run", async (req, res) => {
  const { goal, passes = 3, section = "docs" } = req.body || {};
  if (!goal || !goal.trim())
    return res.status(400).json({ error: "goal is required" });
  const sectionModels = readJson("section_models", DEFAULT_SECTION_MODELS);
  const cfg = sectionModels[section] || sectionModels.chat;
  const totalPasses = Math.max(1, Math.min(6, Number(passes) || 3));
  const scratchpadFile = path.join(DATA_DIR, "scratchpad.md");

  let notes = `# Scratchpad Notes\nGoal: ${goal.trim()}\n`;
  fs.writeFileSync(scratchpadFile, notes, "utf-8");
  const stepLogs = [];

  try {
    for (let i = 1; i <= totalPasses; i++) {
      // Fresh context every pass — only reads compact scratchpad + goal so memory never fills up
      const noteChunk = await chatCompletion({
        endpoint: cfg.endpoint,
        model: cfg.model,
        temperature: 0.6,
        messages: [
          {
            role: "system",
            content:
              "You are a focused research & writing agent using an external scratchpad. Write 4-6 concise, non-repeating bullet notes for this step. Do NOT repeat previous notes.",
          },
          {
            role: "user",
            content: `Goal: ${goal.trim()}\nPass ${i} of ${totalPasses}.\n\nCurrent Scratchpad Notes:\n${notes.slice(-2500)}\n\nAdd NEW insights, details, or next-section outlines for Pass ${i}:`,
          },
        ],
      });
      notes += `\n## Pass ${i} Notes\n${noteChunk.trim()}\n`;
      fs.writeFileSync(scratchpadFile, notes, "utf-8");
      stepLogs.push({ pass: i, notes: noteChunk.trim() });
    }

    // Final synthesis pass: reads all scratchpad notes and compiles the final output document
    const finalDocument = await chatCompletion({
      endpoint: cfg.endpoint,
      model: cfg.model,
      temperature: 0.5,
      messages: [
        {
          role: "system",
          content:
            "You are a master editor. Read all scratchpad notes and synthesize them into one cohesive, well-structured, polished final document with clear headings and zero repetition.",
        },
        {
          role: "user",
          content: `Original Goal: ${goal.trim()}\n\nAll Scratchpad Notes:\n${notes.slice(-5000)}\n\nWrite the complete Final Output Document:`,
        },
      ],
    });

    res.json({ ok: true, scratchpad: notes, finalDocument, stepLogs });
  } catch (err) {
    res.status(502).json({ error: err.message, scratchpad: notes, stepLogs });
  }
});

// Per-section model configuration
app.get("/api/section-models", (_req, res) => {
  res.json(readJson("section_models", DEFAULT_SECTION_MODELS));
});

app.post("/api/section-models", (req, res) => {
  const current = readJson("section_models", DEFAULT_SECTION_MODELS);
  const updated = { ...current, ...(req.body || {}) };
  writeJson("section_models", updated);
  res.json(updated);
});

// Generic local JSON collections for Docs, Sheets, Journal, Books, OSINT, Face Rec, Brainstorming
app.get("/api/store/:collection", (req, res) => {
  const { collection } = req.params;
  if (!store.isAllowedCollection(collection)) {
    return res.status(400).json({ error: "Invalid collection" });
  }
  res.json(store.getCollection(collection));
});

app.post("/api/store/:collection", (req, res) => {
  const { collection } = req.params;
  if (!store.isAllowedCollection(collection)) {
    return res.status(400).json({ error: "Invalid collection" });
  }
  store.setCollection(collection, req.body);
  res.json({ ok: true });
});

// Setup Archive (aetheragentData.dav) & External Service Configuration
app.get("/api/setup/config", (_req, res) => {
  const cfg = readJson("setup_config", {});
  const colabSecrets = readJson(".colab_secrets", {});
  const llamaCfg = readJson("llama_config", {});
  const inferredColabUrl =
    cfg.colabUrl ||
    (colabSecrets.ngrokDomain ? `https://${colabSecrets.ngrokDomain}` : "") ||
    (/ngrok/i.test(llamaCfg.endpoint || "")
      ? llamaCfg.endpoint.replace(/\/v1\/?$/, "")
      : "");

  res.json({
    setupCompleted: Boolean(cfg.setupCompleted),
    apiBaseUrl: cfg.apiBaseUrl || "",
    apiKey: cfg.apiKey || "",
    apiModel: cfg.apiModel || "",
    hfToken: cfg.hfToken || colabSecrets.hfToken || "",
    colabUrl: inferredColabUrl,
    ngrokToken: cfg.ngrokToken || colabSecrets.ngrokToken || "",
    ngrokDomain: cfg.ngrokDomain || colabSecrets.ngrokDomain || "",
    searchApiKey: cfg.searchApiKey || "",
    aetherHome: AETHER_HOME,
    pythonExe: getPythonExe(),
    modelsDir: MODELS_DIR,
    outputsDir: OUTPUTS_DIR,
  });
});

app.post("/api/setup/config", (req, res) => {
  const prev = readJson("setup_config", {});
  const next = {
    ...prev,
    ...(req.body || {}),
    updatedAt: new Date().toISOString(),
  };
  writeJson("setup_config", next);
  if (next.apiBaseUrl) {
    updateLlamaConfig({ endpoint: next.apiBaseUrl, apiKey: next.apiKey || "" });
  }
  res.json({ ok: true, config: next });
});

const PREFERRED_GGUF_QUANTS = [
  "Q4_K_M",
  "IQ4_XS",
  "Q4_K_S",
  "IQ4_NL",
  "Q5_K_M",
  "Q3_K_M",
  "IQ3_M",
  "IQ3_S",
  "Q6_K",
  "Q8_0",
];

function pickBestGgufQuant(siblings) {
  if (!Array.isArray(siblings)) return null;
  const found = [];
  for (const s of siblings) {
    const name = String(s?.rfilename || "");
    if (!name.toLowerCase().endsWith(".gguf") || /mmproj/i.test(name)) continue;
    const match = name.match(
      /(?:^|[-_.])((?:I?Q\d(?:_[A-Z0-9]+)*)|(?:B?F16))(?=[-_.]|\.gguf)/i
    );
    if (match) {
      const q = match[1].toUpperCase();
      if (!found.includes(q)) found.push(q);
    }
  }
  return (
    PREFERRED_GGUF_QUANTS.find((p) => found.includes(p)) || found[0] || null
  );
}

app.get("/api/colab/search-hf", async (req, res) => {
  const q = String(req.query.q || "").trim();
  const uncensored = req.query.uncensored === "1";
  const query =
    [q, uncensored && !/uncensored|abliterated/i.test(q) ? "abliterated" : ""]
      .filter(Boolean)
      .join(" ") || "gguf";
  try {
    const url = `https://huggingface.co/api/models?search=${encodeURIComponent(query)}&filter=gguf&sort=downloads&direction=-1&limit=18&full=true`;
    const r = await fetch(url, {
      headers: { "User-Agent": "AetherStudio/1.0" },
    });
    if (!r.ok) throw new Error(`Hugging Face API returned ${r.status}`);
    const list = await r.json();
    const models = (Array.isArray(list) ? list : []).map((m) => {
      const quant = pickBestGgufQuant(m.siblings);
      return {
        id: quant ? `hf.co/${m.id}:${quant}` : `hf.co/${m.id}`,
        repoId: m.id,
        name: m.id.split("/").pop() || m.id,
        downloads: m.downloads || 0,
        likes: m.likes || 0,
        gated: Boolean(m.gated),
        uncensored:
          /abliterat|uncensor|lexi|cydonia|magnum|stheno|wayfarer|dolphin|lorablated/i.test(
            m.id
          ),
        supportsTools: /qwen|deepseek|llama-3|mistral|hermes|tool/i.test(m.id),
      };
    });
    res.json({ models });
  } catch (err) {
    res.status(500).json({ error: err.message, models: [] });
  }
});

app.post("/api/colab/save-notebook", (req, res) => {
  try {
    const { filename = "Aether_Colab_GPU.ipynb", notebook } = req.body || {};
    if (!notebook)
      return res.status(400).json({ error: "notebook payload required" });
    const dir = path.join(AETHER_HOME, "colab_local");
    fs.mkdirSync(dir, { recursive: true });
    const safe = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "_");
    const fullPath = path.join(dir, safe);
    fs.writeFileSync(fullPath, JSON.stringify(notebook, null, 2), "utf-8");
    res.json({ ok: true, path: fullPath, dir });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/setup/search-dav", (_req, res) => {
  res.json({ files: searchForSetupArchives() });
});

app.post("/api/setup/export-dav", (req, res) => {
  try {
    const { targetPath, passphrase = "" } = req.body || {};
    const dest =
      targetPath || path.join(os.homedir(), "Documents", "aetheragentData.dav");
    const result = exportSetupArchive(DATA_DIR, dest, passphrase);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/setup/import-dav", (req, res) => {
  try {
    const { sourcePath, passphrase = "" } = req.body || {};
    if (!sourcePath)
      return res.status(400).json({ error: "sourcePath is required." });
    const result = importSetupArchive(DATA_DIR, sourcePath, passphrase);
    res.json(result);
  } catch (err) {
    res
      .status(400)
      .json({
        error: err.message,
        needsPassphrase: Boolean(err.needsPassphrase),
      });
  }
});

app.post("/api/setup/test-service", async (req, res) => {
  const { service, url = "", token = "" } = req.body || {};
  try {
    if (service === "huggingface") {
      const r = await fetch("https://huggingface.co/api/whoami-v2", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) throw new Error(`Hugging Face returned ${r.status}`);
      const j = await r.json();
      return res.json({
        ok: true,
        message: `Connected as ${j.name || j.fullname || "Hugging Face user"}`,
      });
    }
    if (service === "api" || service === "colab" || service === "tunnel") {
      const clean = url.trim().replace(/\/$/, "");
      if (!clean) throw new Error("Enter an endpoint URL first.");
      const target = clean.endsWith("/v1")
        ? `${clean}/models`
        : `${clean}/v1/models`;
      const headers = { "ngrok-skip-browser-warning": "true" };
      if (token) headers.Authorization = `Bearer ${token}`;
      const r = await fetch(target, { headers });
      if (!r.ok) throw new Error(`Endpoint returned HTTP ${r.status}`);
      return res.json({
        ok: true,
        message: `Connected successfully to ${clean}`,
      });
    }
    res.json({ ok: true, message: "Configuration saved." });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// Self-Learning OSINT & Image Search (Web + Facebook Public Index + Gopher + Archie)
app.get("/api/osint/resources", (_req, res) => {
  res.json({ resources: loadSearchResources(DATA_DIR) });
});

app.post("/api/osint/resources", (req, res) => {
  const list = req.body?.resources;
  if (!Array.isArray(list))
    return res.status(400).json({ error: "resources array required" });
  saveSearchResources(DATA_DIR, list);
  res.json({ ok: true, count: list.length });
});

app.post("/api/osint/crawl", async (req, res) => {
  const { query = "", maxHops = 4, maxPages = 15 } = req.body || {};
  if (!query.trim())
    return res.status(400).json({ error: "query is required" });
  try {
    const result = await runOsintCrawl(DATA_DIR, {
      query: query.trim(),
      maxHops: Math.min(8, Math.max(1, Number(maxHops) || 4)),
      maxPages: Math.min(50, Math.max(1, Number(maxPages) || 15)),
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/osint/recon", async (req, res) => {
  try {
    const target = String(req.body?.target || "").trim();
    if (!target) return res.status(400).json({ error: "target is required" });
    const result = await runDomainRecon(target);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/osint/search", async (req, res) => {
  try {
    const query = String(req.body?.query || "").trim();
    if (!query) return res.status(400).json({ error: "query is required" });
    const result = await runMultiProviderSearch(query, {
      ...(req.body || {}),
      searchLearner,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Security Center API
app.get("/api/security/policy", (_req, res) => {
  res.json(securityManager.getPolicy());
});

app.post("/api/security/policy", (req, res) => {
  try {
    const updated = securityManager.setPolicy(req.body || {});
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/security/check-url", async (req, res) => {
  try {
    const url = String(req.body?.url || "").trim();
    if (!url) return res.status(400).json({ error: "url is required" });
    const policy = securityManager.getPolicy();
    const result = await validatePublicHttpUrl(url, {
      allowPrivate: !policy.blockPrivateUrls,
    });
    res.json({
      ...result,
      allowed: Boolean(result.ok),
      resolvedIps: result.addresses || [],
    });
  } catch (err) {
    res.status(500).json({ allowed: false, reason: err.message });
  }
});

app.post("/api/security/scan-prompt", (req, res) => {
  const result = scanPromptText(req.body?.text || "");
  res.json(result);
});

app.get("/api/security/audit", (req, res) => {
  const limit = Number(req.query.limit) || 100;
  res.json({
    entries: securityManager.getAuditLog(limit),
    policyHeader: UNTRUSTED_CONTEXT_POLICY,
  });
});

app.post("/api/security/wipe", (req, res) => {
  const collections = Array.isArray(req.body?.collections)
    ? req.body.collections
    : [];
  const wiped = [];
  for (const c of collections) {
    if (typeof c === "string" && store.isAllowedCollection(c)) {
      store.setCollection(c, []);
      wiped.push(c);
    }
  }
  securityManager.recordAudit({
    category: "data_wipe",
    action: "collections_wiped",
    detail:
      wiped.length > 0
        ? `Wiped collections: ${wiped.join(", ")}`
        : "No valid collections specified",
    severity: wiped.length > 0 ? "warn" : "info",
  });
  res.json({ ok: true, wiped });
});

// Deep Research Engine API
app.post("/api/research/start", (req, res) => {
  try {
    const job = deepResearch.startJob(req.body || {});
    res.json(job);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/research/active", (_req, res) => {
  res.json({ jobs: deepResearch.listActiveJobs() });
});

app.get("/api/research/status/:id", (req, res) => {
  const status = deepResearch.getJobStatus(req.params.id);
  if (!status) return res.status(404).json({ error: "Research job not found" });
  res.json(status);
});

app.get("/api/research/stream/:id", (req, res) => {
  const { id } = req.params;
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  let closed = false;
  const emitStatus = () => {
    if (closed) return;
    const status = deepResearch.getJobStatus(id);
    if (!status) {
      res.write(
        `data: ${JSON.stringify({ id, status: "error", error: "Job not found" })}\n\n`
      );
      clearInterval(timer);
      res.end();
      return;
    }
    res.write(`data: ${JSON.stringify(status)}\n\n`);
    if (["completed", "cancelled", "error"].includes(status.status)) {
      clearInterval(timer);
      res.end();
    }
  };

  const timer = setInterval(emitStatus, 1000);
  req.on("close", () => {
    closed = true;
    clearInterval(timer);
  });
  emitStatus();
});

app.post("/api/research/cancel/:id", (req, res) => {
  res.json(deepResearch.cancelJob(req.params.id));
});

app.get("/api/research/reports", (req, res) => {
  const search = typeof req.query.search === "string" ? req.query.search : "";
  const category =
    typeof req.query.category === "string" ? req.query.category : "";
  res.json({ reports: deepResearch.listReports({ search, category }) });
});

app.post("/api/research/delete/:id", (req, res) => {
  res.json(deepResearch.deleteReport(req.params.id));
});

// External local apps bridge (Install Directory outputs & brainstorm)
app.get("/api/external/apps", (_req, res) => {
  const mediaFiles = fs.existsSync(OUTPUTS_DIR)
    ? fs.readdirSync(OUTPUTS_DIR).slice(0, 30)
    : [];
  const brainstormFiles = fs.existsSync(BRAINSTORM_DIR)
    ? fs.readdirSync(BRAINSTORM_DIR).slice(0, 30)
    : [];

  res.json({
    aetherHome: AETHER_HOME,
    pythonExe: getPythonExe(),
    mediaApp: {
      path: OUTPUTS_DIR,
      exists: fs.existsSync(OUTPUTS_DIR),
      files: mediaFiles,
      hasStartBat: false,
      hasImageApp: fs.existsSync(path.join(__dirname, "media_runner.py")),
      hasVideoApp: fs.existsSync(path.join(__dirname, "media_runner.py")),
    },
    brainstormApp: {
      path: BRAINSTORM_DIR,
      exists: fs.existsSync(BRAINSTORM_DIR),
      files: brainstormFiles,
    },
  });
});

const externalProcs = { image: null, video: null };

app.post("/api/external/launch", (req, res) => {
  const { target, freeVram = true } = req.body || {};
  const venvPy = getPythonExe();
  try {
    if (target === "media-image") {
      if (freeVram) {
        stopLlamaServer();
        if (externalProcs.video && !externalProcs.video.killed) {
          externalProcs.video.kill();
          externalProcs.video = null;
        }
      }
      if (!externalProcs.image || externalProcs.image.killed) {
        externalProcs.image = spawn(venvPy, ["app.py"], {
          cwd: AETHER_HOME,
          windowsHide: true,
          stdio: "ignore",
        });
      }
      return res.json({
        ok: true,
        message: freeVram
          ? "Paused llama-server for full VRAM & started Image Studio in-app"
          : "Started Image Studio in-app",
      });
    }
    if (target === "media-video") {
      if (freeVram) {
        stopLlamaServer();
        if (externalProcs.image && !externalProcs.image.killed) {
          externalProcs.image.kill();
          externalProcs.image = null;
        }
      }
      if (!externalProcs.video || externalProcs.video.killed) {
        externalProcs.video = spawn(venvPy, ["video_app.py"], {
          cwd: AETHER_HOME,
          windowsHide: true,
          stdio: "ignore",
        });
      }
      return res.json({
        ok: true,
        message: freeVram
          ? "Paused llama-server for full VRAM & started Video Studio in-app"
          : "Started Video Studio in-app",
      });
    }
    if (target === "media-stop-resume-llm") {
      if (externalProcs.image && !externalProcs.image.killed) {
        externalProcs.image.kill();
        externalProcs.image = null;
      }
      if (externalProcs.video && !externalProcs.video.killed) {
        externalProcs.video.kill();
        externalProcs.video = null;
      }
      const st = startLlamaServer();
      return res.json({
        ok: true,
        message: st.ok
          ? "Stopped Image/Video Studio & resumed llama-server"
          : "Stopped Image/Video Studio (select a model to start llama-server)",
      });
    }
    if (target === "media-folder") {
      spawn("explorer.exe", [OUTPUTS_DIR], {
        detached: true,
        stdio: "ignore",
      }).unref();
      return res.json({
        ok: true,
        message: `Opened ${OUTPUTS_DIR} in Explorer`,
      });
    }
    if (target === "brainstorm-folder") {
      spawn("explorer.exe", [BRAINSTORM_DIR], {
        detached: true,
        stdio: "ignore",
      }).unref();
      return res.json({
        ok: true,
        message: `Opened ${BRAINSTORM_DIR} in Explorer`,
      });
    }
    return res.status(400).json({ error: "Unknown launch target" });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Native Image & Video Studio API (uses Install Directory outputs & isolated Python runtime)
app.get("/api/media/status", (_req, res) => {
  res.json(mediaJobs.getStatus());
});

app.post("/api/media/cancel", (_req, res) => {
  res.json(mediaJobs.cancel());
});

// Coding Studio API (File Explorer, Editor, Terminal, Autonomous Agent Tools, and All Skills)
app.get("/api/code/skills", (_req, res) => {
  res.json(listSkills());
});

// Live Streaming Codex-style Coding Agent (SSE)
let activeAgentAbort = null;

app.post("/api/code/agent/cancel", (_req, res) => {
  if (activeAgentAbort) {
    activeAgentAbort.abort();
    activeAgentAbort = null;
  }
  res.json({ ok: true });
});

app.post("/api/code/agent/stream", async (req, res) => {
  const {
    task,
    cwd,
    activeFile,
    skillContent,
    agentsMd,
    history = [],
    maxSteps = 8,
  } = req.body || {};
  if (!task || !task.trim())
    return res.status(400).json({ error: "task is required" });

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const sendEvent = (type, payload) => {
    res.write(`data: ${JSON.stringify({ type, ...payload })}\n\n`);
  };

  const abortController = new AbortController();
  activeAgentAbort = abortController;
  res.on("close", () => {
    if (!res.writableEnded) abortController.abort();
  });

  const sectionModels = readJson("section_models", DEFAULT_SECTION_MODELS);
  const cfg = sectionModels.coding || sectionModels.chat;

  try {
    await runCodingAgent(
      {
        task,
        cwd,
        activeFile,
        skillContent,
        agentsMd,
        history,
        maxSteps,
        maxStepCap: 50,
        summarizeOnLimit: true,
        stripThink: true,
        modelConfig: cfg,
      },
      { onEvent: sendEvent, signal: abortController.signal }
    );
    res.end();
  } catch (err) {
    sendEvent("error", { error: err.message });
    res.end();
  } finally {
    if (activeAgentAbort === abortController) activeAgentAbort = null;
  }
});

// Autonomous ReAct Coding Agent (read_file, write_file, edit_file, list_dir, search_code, run_command)
app.post("/api/code/agent", async (req, res) => {
  const {
    task,
    cwd,
    activeFile,
    skillContent,
    agentsMd,
    maxSteps = 6,
  } = req.body || {};
  if (!task || !task.trim())
    return res.status(400).json({ error: "task is required" });
  const sectionModels = readJson("section_models", DEFAULT_SECTION_MODELS);
  const cfg = sectionModels.coding || sectionModels.chat;

  try {
    const result = await runCodingAgent({
      task,
      cwd,
      activeFile,
      skillContent,
      agentsMd,
      maxSteps,
      maxStepCap: 10,
      summarizeOnLimit: false,
      stripThink: false,
      modelConfig: cfg,
    });
    res.json({ ok: true, reply: result.reply, trace: result.trace });
  } catch (err) {
    res.status(502).json({ error: err.message, trace: err.trace || [] });
  }
});

app.get("/api/code/tree", (req, res) => {
  const dir =
    typeof req.query.dir === "string" && req.query.dir
      ? req.query.dir
      : undefined;
  const tree = readTree(dir);
  if (!tree) return res.status(404).json({ error: "Directory not found" });
  res.json(tree);
});

app.get("/api/code/file", (req, res) => {
  const filePath = typeof req.query.path === "string" ? req.query.path : "";
  const file = readWorkspaceFile(filePath);
  if (!file) return res.status(404).json({ error: "File not found" });
  res.json(file);
});

app.post("/api/code/file", (req, res) => {
  const { path: filePath, content } = req.body || {};
  if (!filePath) return res.status(400).json({ error: "path required" });
  res.json(writeWorkspaceFile(filePath, content));
});

app.post("/api/code/project/create", (req, res) => {
  const { name, path: projPath } = req.body || {};
  if (!projPath || !projPath.trim())
    return res.status(400).json({ error: "Project path is required" });
  res.json(createProject({ name, path: projPath }));
});

app.post("/api/code/run", async (req, res) => {
  const { command, cwd } = req.body || {};
  if (!command) return res.status(400).json({ error: "command required" });
  const result = await runWorkspaceCommand(command, cwd);
  res.json(result);
});

app.get("/api/code/search", (req, res) => {
  try {
    const dir = String(req.query.dir || "");
    const q = String(req.query.q || "");
    res.json(searchWorkspaceFiles(dir, q));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/code/diff", (req, res) => {
  try {
    const { path: filePath, content, target, replacement } = req.body || {};
    if (!filePath) return res.status(400).json({ error: "path required" });
    res.json(previewFileDiff(filePath, { content, target, replacement }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/media/outputs", (_req, res) => {
  res.json(mediaJobs.listOutputs());
});

app.get("/api/media/file/:name", (req, res) => {
  const full = mediaJobs.resolveOutputFile(req.params.name);
  if (!full) return res.status(404).end();
  res.sendFile(full);
});

app.delete("/api/media/file/:name", (req, res) => {
  const result = mediaJobs.deleteOutput(req.params.name);
  if (!result) return res.status(404).json({ error: "File not found" });
  res.json(result);
});

app.post("/api/media/generate", async (req, res) => {
  const result = await mediaJobs.startGenerate(req.body || {});
  if (result.error)
    return res.status(result.status || 400).json({ error: result.error });
  res.json(result);
});

// Obsidian Vault Logging & Memory API
app.get("/api/obsidian/status", (_req, res) => {
  const cfg = getObsidianConfig(readSetupConfig());
  res.json(cfg);
});

app.post("/api/obsidian/search", (req, res) => {
  const cfg = getObsidianConfig(readSetupConfig());
  if (!cfg.enabled)
    return res
      .status(400)
      .json({
        error: "Obsidian vault path is not configured or does not exist.",
      });
  const { query = "", limit = 5 } = req.body || {};
  res.json({
    results: searchVaultNotes({ vaultPath: cfg.vaultPath, query, limit }),
  });
});

app.post("/api/obsidian/read", (req, res) => {
  try {
    const cfg = getObsidianConfig(readSetupConfig());
    const note = readVaultNote({
      vaultPath: cfg.vaultPath,
      relPath: req.body?.path || "",
    });
    res.json(note);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/obsidian/memory", (req, res) => {
  try {
    const cfg = getObsidianConfig(readSetupConfig());
    const saved = writeMemoryNote({
      vaultPath: cfg.vaultPath,
      title: req.body?.title || "Memory",
      content: req.body?.content || "",
      tags: req.body?.tags || [],
    });
    res.json({ ok: true, ...saved });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Unified MCP Client & Plugins API
app.get("/api/mcp/servers", (_req, res) => {
  const servers = normalizeMcpServersList(store.getCollection("mcp_servers"));
  res.json({ servers, exportJson: exportMcpServersJson(servers) });
});

app.post("/api/mcp/servers", (req, res) => {
  const servers = normalizeMcpServersList(req.body?.servers ?? req.body);
  store.setCollection("mcp_servers", servers);
  mcpManager.closeAll();
  res.json({ ok: true, servers, exportJson: exportMcpServersJson(servers) });
});

app.post("/api/mcp/import", (req, res) => {
  const imported = normalizeMcpServersList(req.body);
  if (imported.length === 0)
    return res
      .status(400)
      .json({ error: "No valid mcpServers found in JSON." });
  const existing = normalizeMcpServersList(store.getCollection("mcp_servers"));
  const byName = new Map(existing.map((s) => [s.name, s]));
  for (const s of imported) byName.set(s.name, s);
  const merged = Array.from(byName.values());
  store.setCollection("mcp_servers", merged);
  mcpManager.closeAll();
  res.json({
    ok: true,
    servers: merged,
    exportJson: exportMcpServersJson(merged),
  });
});

app.post("/api/mcp/test", async (req, res) => {
  const result = await mcpManager.testServer(req.body || {});
  res.json(result);
});

app.get("/api/mcp/tools", async (_req, res) => {
  const mcpTools = await mcpManager.listAllTools();
  const obsCfg = getObsidianConfig(readSetupConfig());
  const tools = [...(obsCfg.enabled ? OBSIDIAN_TOOLS : []), ...mcpTools];
  res.json({ tools });
});

app.post("/api/mcp/call", async (req, res) => {
  try {
    const { name, arguments: args = {} } = req.body || {};
    if (!name) return res.status(400).json({ error: "Tool name is required." });
    if (name.startsWith("obsidian_")) {
      const obsCfg = getObsidianConfig(readSetupConfig());
      return res.json({
        ok: true,
        result: executeObsidianTool(obsCfg.vaultPath, name, args),
      });
    }
    const result = await mcpManager.callTool(name, args);
    res.json({ ok: true, result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// =========================================================================
// Search Learning API (Odysseus-inspired adaptive ranking & query analytics)
// =========================================================================
app.get("/api/search/learning", (_req, res) => {
  res.json(searchLearner.getStats());
});

app.get("/api/search/learning/stats", (_req, res) => {
  res.json(searchLearner.getStats());
});

app.post("/api/search/feedback", (req, res) => {
  try {
    const result = searchLearner.recordOutcome(req.body || {});
    res.json({ ok: true, result, stats: searchLearner.getStats() });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/search/learning/reset", (_req, res) => {
  searchLearner.resetLearning();
  res.json({ ok: true, stats: searchLearner.getStats() });
});

// =========================================================================
// Image Gallery & Photo Editor API (Odysseus-inspired)
// =========================================================================
app.get("/api/gallery", (req, res) => {
  const items = galleryManager.listItems({
    search: typeof req.query.search === "string" ? req.query.search : undefined,
    tag: typeof req.query.tag === "string" ? req.query.tag : undefined,
  });
  res.json({ items });
});

app.post("/api/gallery", (req, res) => {
  try {
    const item = galleryManager.saveImage(req.body || {});
    res.json({ item });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/gallery/file/:filename", (req, res) => {
  try {
    const filePath = galleryManager.getImageFilePath(req.params.filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "Image file not found" });
    }
    res.sendFile(filePath);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete("/api/gallery/:id", (req, res) => {
  try {
    const deleted = galleryManager.deleteItem(req.params.id);
    res.json({ deleted });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// =========================================================================
// Coding Studio Quick Code Runner & Dev Server (Cookbook) API
// =========================================================================
app.post("/api/coding/run-snippet", async (req, res) => {
  try {
    const {
      language = "javascript",
      code = "",
      cwd = AETHER_HOME,
      timeoutMs = 15000,
    } = req.body || {};
    const result = await runCodeSnippet({ language, code, cwd, timeoutMs });
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/coding/servers", (_req, res) => {
  res.json({ servers: devServerManager.listServers() });
});

app.post("/api/coding/servers/start", (req, res) => {
  try {
    const server = devServerManager.startServer({
      name: req.body?.name,
      command: req.body?.command,
      cwd: req.body?.cwd || AETHER_HOME,
    });
    res.json({ ok: true, server });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/coding/servers/:id/stop", (req, res) => {
  try {
    const server = devServerManager.stopServer(req.params.id);
    res.json({ ok: true, server });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/coding/servers/:id/output", (req, res) => {
  try {
    res.json(devServerManager.getServerOutput(req.params.id));
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// =========================================================================
// Bounded Agent Memory & Skills API
// =========================================================================
app.get("/api/agent-memory", (_req, res) => {
  res.json(agentMemory.getState());
});

app.post("/api/agent-memory/entry", (req, res) => {
  const result = agentMemory.addEntry(req.body || {});
  res.status(result.ok ? 200 : 400).json(result);
});

app.delete("/api/agent-memory/entry/:target/:id", (req, res) => {
  const result = agentMemory.removeEntry({
    target: req.params.target,
    id: req.params.id,
  });
  res.status(result.ok ? 200 : 404).json(result);
});

app.post("/api/agent-memory/pending", (req, res) => {
  const result = agentMemory.stagePending(req.body || {});
  res.status(result.ok ? 200 : 400).json(result);
});

app.post("/api/agent-memory/pending/:id/approve", (req, res) => {
  const result = agentMemory.approvePending(req.params.id);
  res.status(result.ok ? 200 : 400).json(result);
});

app.post("/api/agent-memory/pending/:id/reject", (req, res) => {
  const result = agentMemory.rejectPending(req.params.id);
  res.status(result.ok ? 200 : 404).json(result);
});

app.post("/api/agent-memory/skills", (req, res) => {
  const result = agentMemory.upsertSkill(req.body || {});
  res.status(result.ok ? 200 : 400).json(result);
});

app.delete("/api/agent-memory/skills/:id", (req, res) => {
  const result = agentMemory.deleteSkill(req.params.id);
  res.status(result.ok ? 200 : 404).json(result);
});

app.post("/api/agent-memory/curator", (_req, res) => {
  res.json(agentMemory.runCurator());
});

const PORT = Number(process.env.PORT || 3141);
app.listen(PORT, "127.0.0.1", () => {
  console.log(`Aether Studio backend listening on http://127.0.0.1:${PORT}`);
  autoStartOnBoot();
});
