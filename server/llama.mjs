import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { scanHardware } from "./hardware.mjs";

let llamaProc = null;
let llamaLogs = [];
let activeJob = null;
const AETHER_HOME =
  process.env.AETHER_HOME ||
  path.join(
    path.dirname(
      new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")
    ),
    ".."
  );
const CONFIG_FILE = path.join(AETHER_HOME, "data", "llama_config.json");
const SETUP_CONFIG_FILE = path.join(AETHER_HOME, "data", "setup_config.json");

function getSavedApiKey() {
  try {
    if (fs.existsSync(SETUP_CONFIG_FILE)) {
      const cfg = JSON.parse(fs.readFileSync(SETUP_CONFIG_FILE, "utf-8"));
      return cfg.apiKey || "";
    }
  } catch {
    // ignore
  }
  return "";
}

let activeConfig = {
  endpoint: "http://127.0.0.1:8080/v1",
  llamaServerPath: path.join(
    path.dirname(
      new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")
    ),
    "..",
    "bin",
    "llama",
    "llama-server.exe"
  ),
  modelsDir: path.join(
    path.dirname(
      new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")
    ),
    "..",
    "models"
  ),
  activeModelPath: "",
  gpuLayers: 99,
  ctxSize: 8192,
  threads: 8,
  moeCpuShare: true,
  flashAttn: true,
  jinja: true,
  kvCacheType: "q8_0",
  reasoningEffort: "high",
  autoLoadOnStartup: true,
  port: 8080,
};

function loadSavedConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const saved = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
      activeConfig = { ...activeConfig, ...saved };
    }
  } catch {
    // ignore
  }
}

function saveConfig() {
  try {
    const dir = path.dirname(CONFIG_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      CONFIG_FILE,
      JSON.stringify(activeConfig, null, 2),
      "utf-8"
    );
  } catch {
    // ignore
  }
}

loadSavedConfig();

export async function autoStartOnBoot() {
  if (
    /^https?:\/\/(?!127\.0\.0\.1|localhost)/i.test(activeConfig.endpoint || "")
  ) {
    pushLog(`Using remote LLM endpoint: ${activeConfig.endpoint}`);
    return;
  }
  if (!activeConfig.autoLoadOnStartup) return;

  // 1. Check if llama-server or Ollama is already running
  for (const probe of [
    { url: "http://127.0.0.1:8080/v1/models", ep: "http://127.0.0.1:8080/v1" },
    {
      url: "http://127.0.0.1:11434/v1/models",
      ep: "http://127.0.0.1:11434/v1",
    },
    { url: "http://127.0.0.1:1234/v1/models", ep: "http://127.0.0.1:1234/v1" },
  ]) {
    try {
      const res = await fetch(probe.url, { signal: AbortSignal.timeout(1200) });
      if (res.ok) {
        activeConfig.endpoint = probe.ep;
        pushLog(`Auto-detected live LLM server at ${probe.ep}`);
        return;
      }
    } catch {
      // not running
    }
  }

  // 2. Auto-detect GPU for Vulkan acceleration vs CPU fallback
  try {
    const hw = await scanHardware();
    const hasGpu = (hw?.recommendations?.maxVramGB || 0) > 0;
    if (hasGpu) {
      if (!activeConfig.gpuLayers || activeConfig.gpuLayers <= 0)
        activeConfig.gpuLayers = 35;
      pushLog(
        `GPU detected (${hw.recommendations.maxVramGB} GB VRAM) — using Vulkan GPU build with -ngl ${activeConfig.gpuLayers}`
      );
    } else {
      activeConfig.gpuLayers = 0;
      pushLog("No dedicated GPU detected — falling back to CPU mode (-ngl 0)");
    }
    saveConfig();
  } catch {
    // keep existing gpuLayers
  }

  // 3. Otherwise auto-start llama-server with saved model or first GGUF in modelsDir
  let modelPath = activeConfig.activeModelPath;
  if (!modelPath || !fs.existsSync(modelPath)) {
    const found = scanLocalGgufModels(activeConfig.modelsDir);
    if (found.length > 0) {
      modelPath = found[0].path;
      activeConfig.activeModelPath = modelPath;
    }
  }
  if (modelPath && fs.existsSync(modelPath)) {
    pushLog(`Auto-loading model on startup: ${path.basename(modelPath)}`);
    startLlamaServer({ activeModelPath: modelPath });
  } else {
    pushLog(
      "Auto-load enabled, but no .gguf model configured yet. Select one in Model Hub & Loader."
    );
  }
}

function pushLog(line) {
  llamaLogs.push(`[${new Date().toLocaleTimeString()}] ${line}`);
  if (llamaLogs.length > 200) llamaLogs.shift();
}

export function getLlamaStatus() {
  return {
    running: Boolean(llamaProc && !llamaProc.killed),
    pid: llamaProc?.pid || null,
    config: activeConfig,
    activeJob,
    logs: llamaLogs.slice(-50),
  };
}

export function updateLlamaConfig(partial) {
  activeConfig = { ...activeConfig, ...partial };
  saveConfig();
  return activeConfig;
}

export function scanLocalGgufModels(dirPath) {
  const target = dirPath || activeConfig.modelsDir;
  if (!target || !fs.existsSync(target)) return [];
  const results = [];
  function walk(dir, depth = 0) {
    if (depth > 3) return;
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          walk(full, depth + 1);
        } else if (e.name.toLowerCase().endsWith(".gguf")) {
          const stat = fs.statSync(full);
          results.push({
            name: e.name,
            path: full,
            sizeGB: Number((stat.size / 1024 ** 3).toFixed(2)),
          });
        }
      }
    } catch {
      // ignore unreadable dirs
    }
  }
  walk(target);
  return results;
}

export function startLlamaServer(opts = {}) {
  if (llamaProc && !llamaProc.killed) {
    return { ok: false, error: "llama-server is already running" };
  }
  activeConfig = { ...activeConfig, ...opts };
  saveConfig();
  if (!activeConfig.activeModelPath) {
    return { ok: false, error: "Please select a .gguf model file first" };
  }

  const args = [
    "-m",
    activeConfig.activeModelPath,
    "--port",
    String(activeConfig.port || 8080),
    "--host",
    "127.0.0.1",
    "-ngl",
    String(activeConfig.gpuLayers ?? 35),
    "--ctx-size",
    String(activeConfig.ctxSize || 8192),
    "--threads",
    String(activeConfig.threads || 8),
  ];
  if (activeConfig.flashAttn) args.push("--flash-attn", "on");
  if (activeConfig.jinja !== false) args.push("--jinja");
  if (activeConfig.kvCacheType)
    args.push(
      "-ctk",
      activeConfig.kvCacheType,
      "-ctv",
      activeConfig.kvCacheType
    );
  if (activeConfig.moeCpuShare) args.push("--cpu-moe");

  pushLog(`Starting: ${activeConfig.llamaServerPath} ${args.join(" ")}`);
  try {
    llamaProc = spawn(activeConfig.llamaServerPath, args, { stdio: "pipe" });
    llamaProc.stdout?.on("data", (d) => pushLog(d.toString().trim()));
    llamaProc.stderr?.on("data", (d) => pushLog(d.toString().trim()));
    llamaProc.on("error", (err) => {
      pushLog(`Error: ${err.message}`);
      llamaProc = null;
    });
    llamaProc.on("close", (code) => {
      pushLog(`llama-server exited with code ${code}`);
      llamaProc = null;
    });
    activeConfig.endpoint = `http://127.0.0.1:${activeConfig.port || 8080}/v1`;
    return { ok: true, pid: llamaProc.pid, endpoint: activeConfig.endpoint };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export function stopLlamaServer() {
  if (llamaProc && !llamaProc.killed) {
    llamaProc.kill();
    llamaProc = null;
    pushLog("Stopped llama-server");
    return { ok: true };
  }
  return { ok: false, error: "llama-server is not running" };
}

export async function chatCompletion({
  endpoint,
  model,
  messages,
  temperature = 0.7,
  section = "chat",
}) {
  const baseUrl = (
    endpoint ||
    activeConfig.endpoint ||
    "http://127.0.0.1:8080/v1"
  ).replace(/\/$/, "");
  const modelName = model || "local-model";
  const startedAt = Date.now();
  activeJob = {
    section,
    model: modelName,
    endpoint: baseUrl,
    stage: "Sending prompt...",
    startedAt,
  };
  pushLog(
    `[${section}] Sending ${messages?.length || 0} msg(s) to ${modelName} (${baseUrl})...`
  );

  const isRemote = /^https?:\/\/(?!127\.0\.0\.1|localhost)/i.test(baseUrl);
  const payload = {
    model: modelName,
    messages,
    temperature,
    top_p: 0.95,
    max_tokens: 4096,
    stream: isRemote,
  };
  if (!isRemote) {
    payload.top_k = 20;
    payload.repeat_penalty = 1.0;
    payload.frequency_penalty = 0;
    payload.presence_penalty = 0;
    payload.reasoning_effort = activeConfig.reasoningEffort || "high";
  }
  try {
    activeJob = {
      section,
      model: modelName,
      endpoint: baseUrl,
      stage: "Waiting for model response...",
      startedAt,
    };
    const headers = {
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "true",
    };
    const resolvedKey = activeConfig.apiKey || getSavedApiKey();
    if (resolvedKey && isRemote) {
      headers.Authorization = `Bearer ${resolvedKey}`;
    }
    let res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    // If remote Ollama/Colab returns 404 "model not found", pull the exact requested model onto Colab automatically
    if (res.status === 404 && isRemote) {
      try {
        const ollamaOrigin = baseUrl.replace(/\/v1\/?$/, "");
        pushLog(`[${section}] Pulling "${payload.model}" onto Colab Ollama...`);
        activeJob = {
          section,
          model: payload.model,
          endpoint: baseUrl,
          stage: `Pulling ${payload.model} onto Colab...`,
          startedAt,
        };
        const pullRes = await fetch(`${ollamaOrigin}/api/pull`, {
          method: "POST",
          headers,
          body: JSON.stringify({ name: payload.model, stream: true }),
        });
        if (pullRes.ok) {
          if (pullRes.body) {
            const pullReader = pullRes.body.getReader();
            const pullDecoder = new TextDecoder();
            let pullBuf = "";
            while (true) {
              const { done, value } = await pullReader.read();
              if (done) break;
              pullBuf += pullDecoder.decode(value, { stream: true });
              const lines = pullBuf.split("\n");
              pullBuf = lines.pop() || "";
              for (const line of lines) {
                if (!line.trim()) continue;
                try {
                  const ev = JSON.parse(line);
                  if (ev.status) {
                    const pct =
                      ev.total && ev.completed
                        ? ` (${Math.round((ev.completed / ev.total) * 100)}%)`
                        : "";
                    activeJob = {
                      section,
                      model: payload.model,
                      endpoint: baseUrl,
                      stage: `Colab pulling ${payload.model}: ${ev.status}${pct}`,
                      startedAt,
                    };
                  }
                } catch {
                  // ignore partial JSON
                }
              }
            }
          }
          pushLog(
            `[${section}] Pulled "${payload.model}"! Retrying request...`
          );
          activeJob = {
            section,
            model: payload.model,
            endpoint: baseUrl,
            stage: "Waiting for model response...",
            startedAt,
          };
          res = await fetch(`${baseUrl}/chat/completions`, {
            method: "POST",
            headers,
            body: JSON.stringify(payload),
          });
        }
      } catch {
        // ignore pull error and return original 404
      }
    }
    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
    if (!res.ok) {
      const text = await res.text();
      pushLog(`[${section}] Error (${res.status}) after ${elapsed}s`);
      throw new Error(`LLM endpoint error (${res.status}): ${text}`);
    }
    let reply = "";
    if (payload.stream && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const chunkStr = trimmed.slice(5).trim();
          if (chunkStr === "[DONE]") continue;
          try {
            const parsed = JSON.parse(chunkStr);
            const delta = parsed.choices?.[0]?.delta?.content || "";
            if (delta) reply += delta;
          } catch {
            // ignore partial SSE chunk
          }
        }
      }
    } else {
      const data = await res.json();
      reply = data.choices?.[0]?.message?.content || "";
    }
    pushLog(
      `[${section}] Reply received from ${modelName} (${reply.length} chars in ${elapsed}s)`
    );
    return reply;
  } catch (err) {
    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
    pushLog(
      `[${section}] Failed after ${elapsed}s: ${err.message.slice(0, 120)}`
    );
    throw err;
  } finally {
    activeJob = null;
  }
}
