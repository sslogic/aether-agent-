import React, { useEffect, useState } from "react";
import {
  Cpu,
  Download,
  Play,
  Square,
  RefreshCw,
  ExternalLink,
  Sliders,
  CheckCircle2,
  KeyRound,
} from "lucide-react";
import { apiGet, apiPost, openExternalUrl } from "../lib/api";
import { MODEL_CATALOG, ModelCategory } from "../data/modelCatalog";

export interface SectionModelMap {
  [key: string]: { provider: string; endpoint: string; model: string };
}

export function HardwareScannerSection() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function runScan() {
    setLoading(true);
    setError("");
    try {
      const res = await apiGet("/hardware/scan");
      setData(res);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    runScan();
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <h2 style={{ margin: 0 }}>
            Computer Spec Scanner & Model Recommender
          </h2>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            Scans your GPU VRAM, CPU, and System RAM to recommend the best
            models and oversized-VRAM offloading settings.
          </p>
        </div>
        <button
          className="btn btn-primary"
          onClick={runScan}
          disabled={loading}
        >
          <RefreshCw size={15} />{" "}
          {loading ? "Scanning..." : "Run Hardware Scan"}
        </button>
      </div>

      {error && (
        <div
          className="card"
          style={{ borderColor: "var(--red)", color: "var(--red)" }}
        >
          {error}
        </div>
      )}

      {data && (
        <>
          <div className="grid-3">
            <div className="card">
              <div className="card-title">
                <Cpu size={16} /> GPU & VRAM
              </div>
              {data.specs.gpus.map((g: any, idx: number) => (
                <div key={idx} style={{ marginBottom: 8 }}>
                  <div style={{ fontWeight: 600 }}>{g.name}</div>
                  <div className="row" style={{ marginTop: 4 }}>
                    <span className="badge badge-blue">{g.vramGB} GB VRAM</span>
                    <span className="badge">{g.vendor}</span>
                    {g.cuda && (
                      <span className="badge badge-green">CUDA Ready</span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="card">
              <div className="card-title">CPU & System Memory</div>
              <div style={{ fontWeight: 600 }}>{data.specs.cpu.model}</div>
              <div className="row" style={{ marginTop: 8 }}>
                <span className="badge">
                  {data.specs.cpu.cores} Logical Cores
                </span>
                <span className="badge badge-blue">
                  {data.specs.memory.totalGB} GB Total RAM
                </span>
                <span className="badge badge-green">
                  {data.specs.memory.freeGB} GB Free
                </span>
              </div>
            </div>

            <div className="card">
              <div className="card-title">Detected Hardware Tier</div>
              <div
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  color: "var(--accent)",
                }}
              >
                {data.recommendations.tier}
              </div>
              <p className="muted" style={{ margin: "6px 0 0", fontSize: 12 }}>
                Usable Hybrid Pool (VRAM + 75% RAM):{" "}
                <strong>{data.recommendations.combinedPoolGB} GB</strong>
              </p>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-title">Recommended Text / LLM Setup</div>
              <p>
                <strong>Daily Driver:</strong>{" "}
                {data.recommendations.text.primary}
              </p>
              <p>
                <strong>Oversized MoE (Larger than VRAM):</strong>{" "}
                {data.recommendations.text.oversizedMoE}
              </p>
              <p className="muted">
                <strong>Suggested llama.cpp flags:</strong>{" "}
                <code>{data.recommendations.text.flags}</code>
              </p>
              <span className="badge badge-green">
                Expected: {data.recommendations.text.expectedSpeed}
              </span>
            </div>

            <div className="card">
              <div className="card-title">
                Recommended Image, Video & OSINT Models
              </div>
              <p>
                <strong>Image:</strong> {data.recommendations.image.primary}
              </p>
              <p className="muted" style={{ fontSize: 12 }}>
                {data.recommendations.image.strategy}
              </p>
              <p style={{ marginTop: 10 }}>
                <strong>Video:</strong> {data.recommendations.video.primary}
              </p>
              <p className="muted" style={{ fontSize: 12 }}>
                {data.recommendations.video.strategy}
              </p>
              <p style={{ marginTop: 10 }}>
                <strong>OSINT & Face:</strong>{" "}
                {data.recommendations.osint.primary}
              </p>
            </div>
          </div>

          <div className="card">
            <div className="card-title">
              Running Models Larger Than Your GPU VRAM (Fast-Enough-To-Read
              Tips)
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
              {data.recommendations.oversizedTips.map(
                (tip: string, i: number) => (
                  <li key={i}>{tip}</li>
                )
              )}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

export function ModelHubSection({
  sectionModels,
  onSaveSectionModels,
}: {
  sectionModels: SectionModelMap;
  onSaveSectionModels: (next: SectionModelMap) => Promise<void>;
}) {
  const [category, setCategory] = useState<ModelCategory>("image");
  const [llamaStatus, setLlamaStatus] = useState<any>(null);
  const [localModels, setLocalModels] = useState<any[]>([]);
  const [modelsDir, setModelsDir] = useState("C:\\models");
  const [llamaPath, setLlamaPath] = useState("llama-server");
  const [selectedGguf, setSelectedGguf] = useState("");
  const [gpuLayers, setGpuLayers] = useState(35);
  const [ctxSize, setCtxSize] = useState(8192);
  const [moeCpuShare, setMoeCpuShare] = useState(true);
  const [autoLoadOnStartup, setAutoLoadOnStartup] = useState(true);
  const [msg, setMsg] = useState("");
  const [draftMap, setDraftMap] = useState<SectionModelMap>(sectionModels);
  const [dlUrl, setDlUrl] = useState("");
  const [downloads, setDownloads] = useState<any[]>([]);
  const [sshHost, setSshHost] = useState("");
  const [sshUser, setSshUser] = useState("root");
  const [sshLocalPort, setSshLocalPort] = useState(11434);
  const [sshRemotePort, setSshRemotePort] = useState(11434);
  const [sshStatus, setSshStatus] = useState<any>(null);
  const [setupCfg, setSetupCfg] = useState<any>({});
  const [colabMediaUrl, setColabMediaUrl] = useState(
    () => localStorage.getItem("aether_colab_url") || ""
  );

  useEffect(() => {
    apiGet<any>("/setup/config")
      .then((c) => setSetupCfg(c || {}))
      .catch(() => {});
  }, []);

  async function saveProviderProfiles() {
    const merged = {
      ...setupCfg,
      openai: setupCfg.openai || {},
      anthropic: setupCfg.anthropic || {},
    };
    setSetupCfg(merged);
    await apiPost("/setup/config", merged);
    localStorage.setItem("aether_colab_url", colabMediaUrl.trim());
    setMsg("Saved cloud, API, and Colab provider profiles!");
  }

  useEffect(() => {
    const t = setInterval(() => {
      apiGet<any[]>("/models/downloads")
        .then(setDownloads)
        .catch(() => {});
      apiGet<any>("/ssh/status")
        .then(setSshStatus)
        .catch(() => {});
    }, 1500);
    return () => clearInterval(t);
  }, []);

  async function startInAppDownload() {
    if (!dlUrl.trim()) return;
    await apiPost("/models/download", {
      url: dlUrl.trim(),
      destDir: modelsDir,
    });
    setDlUrl("");
    setMsg("Started in-app download!");
  }

  useEffect(() => {
    setDraftMap(sectionModels);
  }, [sectionModels]);

  async function refreshStatus() {
    try {
      const st = await apiGet("/llama/status");
      setLlamaStatus(st);
      if (st.config) {
        setModelsDir(st.config.modelsDir || "C:\\models");
        setLlamaPath(st.config.llamaServerPath || "llama-server");
        setSelectedGguf(st.config.activeModelPath || "");
        setGpuLayers(st.config.gpuLayers ?? 35);
        setCtxSize(st.config.ctxSize ?? 8192);
        setMoeCpuShare(Boolean(st.config.moeCpuShare));
        setAutoLoadOnStartup(st.config.autoLoadOnStartup !== false);
      }
    } catch {
      // ignore
    }
  }

  async function scanFolder() {
    try {
      const res = await apiGet(
        `/llama/scan-models?dir=${encodeURIComponent(modelsDir)}`
      );
      setLocalModels(res.models || []);
      setMsg(
        `Found ${(res.models || []).length} local .gguf files in ${modelsDir}`
      );
    } catch (e: any) {
      setMsg(e.message);
    }
  }

  async function handleStart() {
    setMsg("");
    const res = await apiPost("/llama/start", {
      llamaServerPath: llamaPath,
      modelsDir,
      activeModelPath: selectedGguf,
      gpuLayers,
      ctxSize,
      moeCpuShare,
      autoLoadOnStartup,
    });
    setMsg(
      res.ok
        ? `Started llama-server (PID ${res.pid})`
        : res.error || "Failed to start"
    );
    refreshStatus();
  }

  async function handleStop() {
    await apiPost("/llama/stop");
    setMsg("Stopped llama-server");
    refreshStatus();
  }

  useEffect(() => {
    refreshStatus();
  }, []);

  const filteredCatalog = MODEL_CATALOG.filter((m) => m.category === category);

  const categoryLabels: { id: ModelCategory; label: string }[] = [
    { id: "text", label: "Text & MoE LLMs" },
    { id: "image", label: "Image Models Only" },
    { id: "video", label: "Video Models Only" },
    { id: "osint", label: "OSINT / Vision Models" },
    { id: "face", label: "Facial Recognition Models" },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* 1. Small Model Loader (llama.cpp) */}
      <div className="card">
        <div
          className="row"
          style={{ justifyContent: "space-between", marginBottom: 10 }}
        >
          <div className="card-title" style={{ margin: 0 }}>
            <Sliders size={16} /> Small Local Model Loader (llama.cpp / GGUF)
          </div>
          <span
            className={`badge ${llamaStatus?.running ? "badge-green" : "badge-amber"}`}
          >
            {llamaStatus?.running
              ? `Running (PID ${llamaStatus.pid})`
              : "Stopped"}
          </span>
        </div>

        <div className="grid-3" style={{ marginBottom: 10 }}>
          <div>
            <label className="muted" style={{ fontSize: 12 }}>
              llama-server binary path
            </label>
            <input
              className="input"
              value={llamaPath}
              onChange={(e) => setLlamaPath(e.target.value)}
              onBlur={(e) => {
                apiPost("/llama/config", {
                  llamaServerPath: e.target.value,
                }).catch(() => {});
              }}
            />
          </div>
          <div>
            <label className="muted" style={{ fontSize: 12 }}>
              Local GGUF Models Folder
            </label>
            <div className="row">
              <input
                className="input"
                style={{ flex: 1 }}
                value={modelsDir}
                onChange={(e) => setModelsDir(e.target.value)}
                onBlur={(e) => {
                  apiPost("/llama/config", { modelsDir: e.target.value }).catch(
                    () => {}
                  );
                }}
              />
              <button className="btn" onClick={scanFolder}>
                Scan
              </button>
            </div>
          </div>
          <div>
            <label className="muted" style={{ fontSize: 12 }}>
              Selected .gguf Model
            </label>
            <select
              className="select"
              value={selectedGguf}
              onChange={(e) => {
                const nextPath = e.target.value;
                setSelectedGguf(nextPath);
                apiPost("/llama/config", {
                  llamaServerPath: llamaPath,
                  modelsDir,
                  activeModelPath: nextPath,
                  gpuLayers,
                  ctxSize,
                  moeCpuShare,
                  autoLoadOnStartup,
                })
                  .then(() => {
                    setMsg(
                      nextPath
                        ? `Configured local model: ${nextPath.split(/[\\/]/).pop()}. Choose "Local (llama.cpp)" in the top dropdown to spin it up.`
                        : "Cleared local model selection."
                    );
                  })
                  .catch(() => {});
              }}
            >
              <option value="">-- Choose local .gguf --</option>
              {selectedGguf &&
                !localModels.some((m) => m.path === selectedGguf) && (
                  <option value={selectedGguf}>
                    {selectedGguf.split(/[\\/]/).pop()} (configured)
                  </option>
                )}
              {localModels.map((m) => (
                <option key={m.path} value={m.path}>
                  {m.name} ({m.sizeGB} GB)
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="row">
            <label className="muted" style={{ fontSize: 12 }}>
              GPU Layers (-ngl):
            </label>
            <input
              className="input"
              type="number"
              style={{ width: 80 }}
              value={gpuLayers}
              onChange={(e) => setGpuLayers(Number(e.target.value))}
              onBlur={(e) => {
                apiPost("/llama/config", {
                  gpuLayers: Number(e.target.value),
                }).catch(() => {});
              }}
            />
            <label className="muted" style={{ fontSize: 12 }}>
              Context:
            </label>
            <input
              className="input"
              type="number"
              style={{ width: 95 }}
              value={ctxSize}
              onChange={(e) => setCtxSize(Number(e.target.value))}
              onBlur={(e) => {
                apiPost("/llama/config", {
                  ctxSize: Number(e.target.value),
                }).catch(() => {});
              }}
            />
            <label className="row" style={{ fontSize: 12, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={moeCpuShare}
                onChange={(e) => {
                  setMoeCpuShare(e.target.checked);
                  apiPost("/llama/config", {
                    moeCpuShare: e.target.checked,
                  }).catch(() => {});
                }}
              />
              MoE CPU Expert Cache (--moe-cache-cpu-share)
            </label>
            <label className="row" style={{ fontSize: 12, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={autoLoadOnStartup}
                onChange={(e) => {
                  setAutoLoadOnStartup(e.target.checked);
                  apiPost("/llama/config", {
                    autoLoadOnStartup: e.target.checked,
                  }).catch(() => {});
                }}
              />
              Auto-load model on startup
            </label>
          </div>
          <div className="row">
            <button className="btn btn-primary" onClick={handleStart}>
              <Play size={14} /> Start llama-server
            </button>
            <button className="btn btn-danger" onClick={handleStop}>
              <Square size={14} /> Stop
            </button>
          </div>
        </div>
        {msg && (
          <p
            style={{ margin: "8px 0 0", color: "var(--accent)", fontSize: 12 }}
          >
            {msg}
          </p>
        )}
        {llamaStatus?.logs?.length > 0 && (
          <div className="log-box" style={{ marginTop: 10 }}>
            {llamaStatus.logs.join("\n")}
          </div>
        )}
      </div>

      {/* 1a. Cloud, API & Google Colab Provider Profiles */}
      <div className="card">
        <div
          className="row"
          style={{ justifyContent: "space-between", marginBottom: 10 }}
        >
          <div className="card-title" style={{ margin: 0 }}>
            <KeyRound size={16} /> Cloud, API &amp; Google Colab Provider
            Profiles
          </div>
          <button className="btn btn-primary" onClick={saveProviderProfiles}>
            <CheckCircle2 size={14} /> Save Provider Profiles
          </button>
        </div>
        <p className="muted" style={{ margin: "0 0 12px", fontSize: 12 }}>
          Configure all AI backends here. Then pick the active backend from the
          top-right dropdown to switch every section at once.
        </p>
        <div className="grid-2" style={{ gap: 14, marginBottom: 12 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <strong style={{ fontSize: 13 }}>OpenAI (Native)</strong>
            <input
              className="input"
              type="password"
              placeholder="OpenAI API Key"
              value={setupCfg.openai?.apiKey || ""}
              onChange={(e) =>
                setSetupCfg({
                  ...setupCfg,
                  openai: {
                    ...(setupCfg.openai || {}),
                    apiKey: e.target.value,
                  },
                })
              }
            />
            <input
              className="input"
              placeholder="Default Model (e.g. gpt-4o-mini)"
              value={setupCfg.openai?.defaultModel || "gpt-4o-mini"}
              onChange={(e) =>
                setSetupCfg({
                  ...setupCfg,
                  openai: {
                    ...(setupCfg.openai || {}),
                    defaultModel: e.target.value,
                  },
                })
              }
            />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <strong style={{ fontSize: 13 }}>Anthropic (Claude)</strong>
            <input
              className="input"
              type="password"
              placeholder="Anthropic API Key"
              value={setupCfg.anthropic?.apiKey || ""}
              onChange={(e) =>
                setSetupCfg({
                  ...setupCfg,
                  anthropic: {
                    ...(setupCfg.anthropic || {}),
                    apiKey: e.target.value,
                  },
                })
              }
            />
            <input
              className="input"
              placeholder="Default Model (e.g. claude-3-7-sonnet-latest)"
              value={
                setupCfg.anthropic?.defaultModel || "claude-3-7-sonnet-latest"
              }
              onChange={(e) =>
                setSetupCfg({
                  ...setupCfg,
                  anthropic: {
                    ...(setupCfg.anthropic || {}),
                    defaultModel: e.target.value,
                  },
                })
              }
            />
          </div>
        </div>
        <div className="grid-2" style={{ gap: 14 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <strong style={{ fontSize: 13 }}>
              External OpenAI-Compatible API
            </strong>
            <input
              className="input"
              placeholder="Base URL (e.g. https://openrouter.ai/api/v1)"
              value={setupCfg.apiBaseUrl || ""}
              onChange={(e) =>
                setSetupCfg({ ...setupCfg, apiBaseUrl: e.target.value })
              }
            />
            <input
              className="input"
              type="password"
              placeholder="API Key"
              value={setupCfg.apiKey || ""}
              onChange={(e) =>
                setSetupCfg({ ...setupCfg, apiKey: e.target.value })
              }
            />
            <input
              className="input"
              placeholder="Model ID (e.g. deepseek/deepseek-r1)"
              value={setupCfg.apiModel || ""}
              onChange={(e) =>
                setSetupCfg({ ...setupCfg, apiModel: e.target.value })
              }
            />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <strong style={{ fontSize: 13 }}>
              Google Colab GPU &amp; Remote Media Endpoints
            </strong>
            <input
              className="input"
              placeholder="Colab LLM URL (https://....ngrok-free.app)"
              value={setupCfg.colabUrl || ""}
              onChange={(e) =>
                setSetupCfg({ ...setupCfg, colabUrl: e.target.value })
              }
            />
            <div className="row" style={{ gap: 6 }}>
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Colab Image/Video URL (https://....ngrok-free.app)"
                value={colabMediaUrl}
                onChange={(e) => {
                  setColabMediaUrl(e.target.value);
                  localStorage.setItem("aether_colab_url", e.target.value);
                }}
              />
              <button
                className="btn btn-danger"
                style={{ padding: "4px 9px", fontSize: 12 }}
                disabled={!colabMediaUrl.trim()}
                onClick={() => {
                  fetch(`${colabMediaUrl.trim().replace(/\/$/, "")}/shutdown`, {
                    method: "POST",
                  }).catch(() => {});
                  setMsg("Sent stop signal to Google Colab Media GPU.");
                }}
              >
                Stop Colab
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 1b. SSH Tunnel / Remote GPU Connection */}
      <div className="card">
        <div
          className="row"
          style={{ justifyContent: "space-between", marginBottom: 8 }}
        >
          <div className="card-title" style={{ margin: 0 }}>
            SSH Remote GPU / Ollama Tunnel
          </div>
          <span
            className={`badge ${sshStatus?.connected ? "badge-green" : "badge-amber"}`}
          >
            {sshStatus?.connected
              ? `Connected (${sshStatus.host})`
              : "Disconnected"}
          </span>
        </div>
        <div className="row">
          <input
            className="input"
            style={{ width: 120 }}
            placeholder="User (root)"
            value={sshUser}
            onChange={(e) => setSshUser(e.target.value)}
          />
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="SSH Host / IP (e.g. 192.168.1.50 or gpu.example.com)"
            value={sshHost}
            onChange={(e) => setSshHost(e.target.value)}
          />
          <input
            className="input"
            type="number"
            style={{ width: 90 }}
            title="Local Port"
            value={sshLocalPort}
            onChange={(e) => setSshLocalPort(Number(e.target.value))}
          />
          <span className="muted">→</span>
          <input
            className="input"
            type="number"
            style={{ width: 90 }}
            title="Remote Port"
            value={sshRemotePort}
            onChange={(e) => setSshRemotePort(Number(e.target.value))}
          />
          <button
            className="btn btn-primary"
            onClick={() =>
              apiPost("/ssh/connect", {
                host: sshHost,
                user: sshUser,
                localPort: sshLocalPort,
                remotePort: sshRemotePort,
              })
            }
            disabled={!sshHost.trim()}
          >
            Connect SSH
          </button>
          <button
            className="btn btn-danger"
            onClick={() => apiPost("/ssh/disconnect")}
          >
            Disconnect
          </button>
        </div>
        {sshStatus?.log && (
          <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
            {sshStatus.log}
          </div>
        )}
      </div>

      {/* 2. Per-Section Model Router */}
      <div className="card">
        <div
          className="row"
          style={{ justifyContent: "space-between", marginBottom: 10 }}
        >
          <div className="card-title" style={{ margin: 0 }}>
            Per-Section Model Assignment
          </div>
          <button
            className="btn btn-primary"
            onClick={async () => {
              await onSaveSectionModels(draftMap);
              setMsg("Saved per-section model assignments!");
            }}
          >
            <CheckCircle2 size={14} /> Save Assignments
          </button>
        </div>
        <div className="grid-3">
          {Object.entries(draftMap).map(([sectionKey, cfg]) => (
            <div
              key={sectionKey}
              style={{
                background: "var(--bg-0)",
                padding: 10,
                borderRadius: 8,
                border: "1px solid var(--border)",
              }}
            >
              <div
                style={{
                  fontWeight: 600,
                  textTransform: "uppercase",
                  fontSize: 11,
                  color: "var(--accent)",
                  marginBottom: 6,
                }}
              >
                {sectionKey}
              </div>
              <input
                className="input"
                style={{ marginBottom: 6 }}
                placeholder="Model name"
                value={cfg.model}
                onChange={(e) =>
                  setDraftMap({
                    ...draftMap,
                    [sectionKey]: { ...cfg, model: e.target.value },
                  })
                }
              />
              <input
                className="input"
                placeholder="Endpoint URL"
                value={cfg.endpoint}
                onChange={(e) =>
                  setDraftMap({
                    ...draftMap,
                    [sectionKey]: { ...cfg, endpoint: e.target.value },
                  })
                }
              />
            </div>
          ))}
        </div>
      </div>

      {/* 3. Multi-Source Filtered Model Downloader */}
      <div className="card">
        <div className="card-title">
          <Download size={16} /> Multi-Source Model Downloader (Filtered by Task
          Type)
        </div>
        <div className="row" style={{ marginBottom: 12 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Paste any direct .gguf / .safetensors / .onnx download URL to download directly into your models folder..."
            value={dlUrl}
            onChange={(e) => setDlUrl(e.target.value)}
          />
          <button className="btn btn-primary" onClick={startInAppDownload}>
            <Download size={14} /> Download In-App
          </button>
        </div>
        {downloads.length > 0 && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              marginBottom: 12,
            }}
          >
            {downloads.map((d) => (
              <div
                key={d.id}
                style={{
                  background: "var(--bg-0)",
                  padding: 8,
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                }}
              >
                <div
                  className="row"
                  style={{ justifyContent: "space-between", fontSize: 12 }}
                >
                  <strong>{d.filename}</strong>
                  <span
                    className={`badge ${d.status === "done" ? "badge-green" : d.status === "error" ? "badge-amber" : "badge-blue"}`}
                  >
                    {d.status === "error"
                      ? d.error
                      : `${d.percent}% (${(d.receivedBytes / 1024 ** 2).toFixed(1)} MB)`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="muted" style={{ margin: "0 0 12px", fontSize: 12 }}>
          Select a category below—only models appropriate for that exact task
          are shown, with direct links across Civitai, Ollama, ModelScope,
          GitHub, Unsloth, and HuggingFace.
        </p>

        <div className="row" style={{ marginBottom: 14 }}>
          {categoryLabels.map((c) => (
            <button
              key={c.id}
              className={`btn ${category === c.id ? "btn-primary" : ""}`}
              onClick={() => setCategory(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="grid-2">
          {filteredCatalog.map((m) => (
            <div
              key={m.id}
              style={{
                background: "var(--bg-0)",
                border: "1px solid var(--border)",
                borderRadius: 10,
                padding: 14,
              }}
            >
              <div className="row" style={{ justifyContent: "space-between" }}>
                <strong>{m.name}</strong>
                {m.oversizedFriendly && (
                  <span className="badge badge-green">
                    Oversized-VRAM Friendly
                  </span>
                )}
              </div>
              <div className="row" style={{ margin: "6px 0" }}>
                <span className="badge badge-blue">
                  Min {m.minVramGB} GB VRAM
                </span>
                <span className="badge">{m.recommendedRamGB} GB RAM</span>
                <span className="badge">{m.format}</span>
              </div>
              <p
                className="muted"
                style={{ fontSize: 12, margin: "6px 0 10px" }}
              >
                {m.summary}
              </p>
              <div className="row">
                {m.sources.map((s) => (
                  <button
                    key={s.url}
                    className="btn"
                    style={{ fontSize: 12, padding: "5px 9px" }}
                    onClick={() => openExternalUrl(s.url)}
                  >
                    <ExternalLink size={12} /> {s.provider}: {s.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
