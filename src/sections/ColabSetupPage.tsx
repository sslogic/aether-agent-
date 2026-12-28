import { useEffect, useMemo, useRef, useState } from "react";
import { apiGet, apiPost } from "../lib/api";
import {
  CheckCircle2,
  Cloud,
  ExternalLink,
  Play,
  Search,
  Sparkles,
} from "lucide-react";
import type { SectionModelMap } from "./ModelsAndHardware";

export type ColabModelType =
  "coding" | "chat" | "text-to-image" | "image-to-image" | "image-to-video";

export interface ColabCatalogModel {
  id: string;
  name: string;
  type: ColabModelType;
  uncensored: boolean;
  supportsTools: boolean;
  vramHint: string;
  targetSections: string[];
  summary: string;
  gated?: boolean;
  repoId?: string;
}

function inferMinColabRuntime(nameOrId: string): string {
  const m = nameOrId.match(/(\d+(?:\.\d+)?)\s*b\b/i);
  if (!m) return "Min Runtime: T4 (16GB)";
  const b = parseFloat(m[1]);
  if (b <= 15) return "Min Runtime: T4 (16GB)";
  if (b <= 36) return "Min Runtime: L4 (24GB)";
  if (b <= 75) return "Min Runtime: A100 (40GB)";
  return "Min Runtime: A100 (80GB)";
}

export const COLAB_MODEL_CATALOG: ColabCatalogModel[] = [
  {
    id: "hf.co/mradermacher/Qwen4-35B-A3B-abliterated-GGUF:IQ4_XS",
    name: "Qwen4 35B-A3B (Abliterated)",
    type: "coding",
    uncensored: true,
    supportsTools: true,
    vramHint: "L4 24GB",
    targetSections: ["coding", "integrator", "chat", "osint"],
    summary:
      "Flagship uncensored Qwen4 MoE coding & agentic model with native tool calling.",
  },
  {
    id: "deepseek-r1:32b",
    name: "DeepSeek-R1 32B (Latest Reasoning & Coding)",
    type: "coding",
    uncensored: false,
    supportsTools: true,
    vramHint: "L4 24GB",
    targetSections: ["coding", "integrator", "chat", "osint"],
    summary:
      "Top-tier DeepSeek reasoning and software engineering model with tool support.",
  },
  {
    id: "huihui_ai/deepseek-r1-abliterated:14b",
    name: "DeepSeek-R1 14B (Abliterated)",
    type: "coding",
    uncensored: true,
    supportsTools: true,
    vramHint: "T4 16GB",
    targetSections: ["coding", "integrator", "chat", "osint"],
    summary:
      "Uncensored DeepSeek-R1 coding & reasoning model that fits comfortably on free T4 GPUs.",
  },
  {
    id: "qwen2.5-coder:14b",
    name: "Qwen 2.5 Coder 14B",
    type: "coding",
    uncensored: false,
    supportsTools: true,
    vramHint: "T4 16GB",
    targetSections: ["coding", "integrator", "chat", "osint"],
    summary:
      "Fast, accurate coding specialist with strong tool-call formatting.",
  },
  {
    id: "huihui_ai/qwen2.5-abliterated:14b",
    name: "Qwen 2.5 14B (Abliterated — Chat, RP & Books)",
    type: "chat",
    uncensored: true,
    supportsTools: true,
    vramHint: "T4 16GB",
    targetSections: ["chat", "books", "journal", "brainstorm"],
    summary:
      "Unrestricted creative writing, roleplay, story-bible co-authoring, and general chat.",
  },
  {
    id: "hf.co/bartowski/TheDrummer_Cydonia-Redux-22B-v1.1-GGUF:Q4_K_M",
    name: "Cydonia Redux 22B v1.1 (Top Uncensored RP & Story)",
    type: "chat",
    uncensored: true,
    supportsTools: false,
    vramHint: "L4 24GB",
    targetSections: ["chat", "books", "journal", "brainstorm"],
    summary:
      "Beloved Mistral-Small-based uncensored roleplay and novel writing model.",
  },
  {
    id: "hf.co/bartowski/magnum-v4-12b-GGUF:Q4_K_M",
    name: "Magnum v4 12B (Uncensored Prose & RP)",
    type: "chat",
    uncensored: true,
    supportsTools: false,
    vramHint: "T4 16GB",
    targetSections: ["chat", "books", "journal", "brainstorm"],
    summary:
      "Rich Claude-style creative prose and uncensored character roleplay on free T4 GPUs.",
  },
  {
    id: "hf.co/LatitudeGames/Wayfarer-12B-GGUF:Q4_K_M",
    name: "Wayfarer 12B (Adventure & Roleplay)",
    type: "chat",
    uncensored: true,
    supportsTools: false,
    vramHint: "T4 16GB",
    targetSections: ["chat", "books", "journal", "brainstorm"],
    summary:
      "Fine-tuned specifically for interactive storytelling, RPGs, and character-driven chapters.",
  },
  {
    id: "hf.co/Orenguteng/Llama-3.1-8B-Lexi-Uncensored-V2-GGUF:Q4_K_M",
    name: "Llama 3.1 8B Lexi Uncensored V2",
    type: "chat",
    uncensored: true,
    supportsTools: true,
    vramHint: "T4 16GB",
    targetSections: ["chat", "books", "journal", "brainstorm"],
    summary:
      "Fast, completely uncensored Llama 3.1 roleplay & chat model with tool support.",
  },
  {
    id: "gemma3:12b",
    name: "Gemma 3 12B (Writing & General)",
    type: "chat",
    uncensored: false,
    supportsTools: false,
    vramHint: "T4 16GB",
    targetSections: ["chat", "books", "journal", "brainstorm"],
    summary:
      "Natural prose style for book chapters, scripts, and daily journaling.",
  },
  {
    id: "black-forest-labs/FLUX.1-dev",
    name: "FLUX.1-Dev (Text-to-Image)",
    type: "text-to-image",
    uncensored: false,
    supportsTools: false,
    vramHint: "L4 24GB",
    targetSections: ["image"],
    summary:
      "High-detail photorealistic and concept art text-to-image generator.",
  },
  {
    id: "stabilityai/sdxl-turbo",
    name: "SDXL-Turbo (Fast Text-to-Image)",
    type: "text-to-image",
    uncensored: true,
    supportsTools: false,
    vramHint: "T4 16GB",
    targetSections: ["image"],
    summary:
      "Ultra-fast image generation and storyboard panel rendering on free T4 GPUs.",
  },
  {
    id: "OpenMOSS-Team/MOSS-Image-SFT",
    name: "MOSS-Image-SFT (Image-to-Image & Game Reskins)",
    type: "image-to-image",
    uncensored: true,
    supportsTools: false,
    vramHint: "T4 16GB",
    targetSections: ["image"],
    summary:
      "Reference-conditioned image editing, character reskinning, and storyboard consistency.",
  },
  {
    id: "Wan-AI/Wan2.1-T2V-1.3B",
    name: "Wan 2.1 1.3B (Image-to-Video / Text-to-Video)",
    type: "image-to-video",
    uncensored: true,
    supportsTools: false,
    vramHint: "T4 16GB",
    targetSections: ["video"],
    summary:
      "Generates short video clips from text prompts or first-frame reference images.",
  },
];

const COLAB_NOTEBOOK_URL =
  "https://colab.research.google.com/github/sslogic/aether-agent-/blob/main/colab/Aether_Colab_GPU.ipynb";

export function ColabSetupPage({
  sectionModels,
  onSaveSectionModels,
  initialTypeFilter,
}: {
  sectionModels: SectionModelMap;
  onSaveSectionModels: (next: SectionModelMap) => Promise<void>;
  initialTypeFilter?: ColabModelType | "all";
}) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<ColabModelType | "all">(
    initialTypeFilter || "all"
  );
  const [onlyUncensored, setOnlyUncensored] = useState(false);
  const [onlyTools, setOnlyTools] = useState(false);
  const [selectedModel, setSelectedModel] = useState<ColabCatalogModel | null>(
    COLAB_MODEL_CATALOG[0]
  );
  const [presets, setPresets] = useState<
    Record<string, { modelId: string; name: string; endpoint: string }>
  >({});
  const [colabUrl, setColabUrl] = useState("");
  const [ngrokToken, setNgrokToken] = useState("");
  const [ngrokDomain, setNgrokDomain] = useState("");
  const [copied, setCopied] = useState("");
  const [online, setOnline] = useState(false);
  const [hfResults, setHfResults] = useState<ColabCatalogModel[]>([]);
  const [hfSearching, setHfSearching] = useState(false);
  const [hfToken, setHfToken] = useState("");
  const [showColab, setShowColab] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const webviewRef = useRef<any>(null);

  useEffect(() => {
    if (initialTypeFilter) setTypeFilter(initialTypeFilter);
  }, [initialTypeFilter]);

  useEffect(() => {
    apiGet<any>("/setup/config")
      .then((c) => {
        if (c?.colabUrl) setColabUrl(c.colabUrl);
        if (c?.ngrokToken) setNgrokToken(c.ngrokToken);
        if (c?.ngrokDomain) setNgrokDomain(c.ngrokDomain);
        if (c?.hfToken) setHfToken(c.hfToken);
      })
      .catch(() => {});
    apiGet<any>("/store/colab_presets")
      .then((p) => {
        if (p && typeof p === "object" && !Array.isArray(p)) setPresets(p);
      })
      .catch(() => {});
  }, []);

  // Poll Colab endpoint for online status & auto-capture ngrok URL from embedded webview
  useEffect(() => {
    if (!showColab && !colabUrl) return;
    const timer = setInterval(async () => {
      if (showColab && webviewRef.current?.executeJavaScript) {
        try {
          const text: string = await webviewRef.current.executeJavaScript(
            'document.body ? document.body.innerText : ""'
          );
          const m = text.match(
            /https:\/\/[a-zA-Z0-9-]+\.ngrok-free\.(?:dev|app)/
          );
          if (m && m[0] !== colabUrl) {
            setColabUrl(m[0]);
            apiPost("/setup/config", { colabUrl: m[0] }).catch(() => {});
          }
        } catch {
          // ignore
        }
      }
      if (colabUrl) {
        try {
          const r = await apiPost<{ ok: boolean }>("/setup/test-service", {
            service: "colab",
            url: colabUrl,
            token: "",
          });
          setOnline(Boolean(r.ok));
        } catch {
          setOnline(false);
        }
      }
    }, 3500);
    return () => clearInterval(timer);
  }, [showColab, colabUrl]);

  async function searchHuggingFaceLive() {
    setHfSearching(true);
    try {
      const res = await apiGet<{ models: any[] }>(
        `/colab/search-hf?q=${encodeURIComponent(search.trim())}&uncensored=${onlyUncensored ? "1" : "0"}`
      );
      const mapped: ColabCatalogModel[] = (res.models || []).map((m) => ({
        id: m.id,
        repoId: m.repoId,
        name: m.name,
        type: typeFilter === "all" ? "chat" : typeFilter,
        uncensored: Boolean(m.uncensored),
        supportsTools: Boolean(m.supportsTools),
        vramHint: `${inferMinColabRuntime(m.id)} • ${(m.downloads || 0).toLocaleString()} DLs`,
        targetSections:
          typeFilter === "coding"
            ? ["coding", "integrator", "chat", "osint"]
            : typeFilter === "text-to-image" || typeFilter === "image-to-image"
              ? ["image"]
              : typeFilter === "image-to-video"
                ? ["video"]
                : ["chat", "books", "journal", "brainstorm"],
        summary: `Live Hugging Face GGUF (${m.repoId})${m.gated ? " — Requires Hugging Face license agreement" : ""}`,
        gated: Boolean(m.gated),
      }));
      setHfResults(mapped);
    } catch (err: any) {
      setStatusMsg(`Hugging Face search failed: ${err.message}`);
    } finally {
      setHfSearching(false);
    }
  }

  const filteredModels = useMemo(() => {
    const base = COLAB_MODEL_CATALOG.filter((m) => {
      if (typeFilter !== "all" && m.type !== typeFilter) return false;
      if (onlyUncensored && !m.uncensored) return false;
      if (onlyTools && !m.supportsTools) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          m.name.toLowerCase().includes(q) ||
          m.summary.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...hfResults, ...base];
  }, [search, typeFilter, onlyUncensored, onlyTools, hfResults]);

  async function runColabServerForModel(model: ColabCatalogModel) {
    setSelectedModel(model);
    setShowColab(true);
    setStatusMsg(
      `Opened Google Colab in Chrome for "${model.name}" (assigned to: ${model.targetSections.join(", ")}).`
    );

    const electron = (window as any).aetherElectron;
    const guideData = {
      ngrokToken,
      ngrokDomain,
      hfToken,
      modelId: model.id,
      gated: Boolean(model.gated),
      repoId: model.repoId || "",
    };
    if (model.gated && model.repoId && electron?.openChromeApp) {
      electron
        .openChromeApp(`https://huggingface.co/${model.repoId}`, guideData)
        .catch(() => {});
    } else if (electron?.openChromeApp) {
      electron.openChromeApp(COLAB_NOTEBOOK_URL, guideData).catch(() => {});
    } else if (electron?.openExternal) {
      electron.openExternal(COLAB_NOTEBOOK_URL).catch(() => {});
    } else {
      window.open(COLAB_NOTEBOOK_URL, "_blank", "noopener,noreferrer");
    }

    const endpoint = colabUrl
      ? colabUrl.replace(/\/$/, "").endsWith("/v1")
        ? colabUrl.replace(/\/$/, "")
        : `${colabUrl.replace(/\/$/, "")}/v1`
      : "https://your-colab-domain.ngrok-free.dev/v1";

    try {
      // Route ONLY to compatible sections for this model's purpose
      const updatedSections: SectionModelMap = { ...sectionModels };
      for (const sec of model.targetSections) {
        updatedSections[sec] = {
          provider: "colab-ollama",
          endpoint,
          model: model.id,
        };
      }
      await onSaveSectionModels(updatedSections);

      // Save as a preconfigured Colab preset for this purpose
      const purposeKey =
        model.type === "text-to-image" || model.type === "image-to-image"
          ? "image"
          : model.type === "image-to-video"
            ? "video"
            : model.type;
      const nextPresets = {
        ...presets,
        [purposeKey]: { modelId: model.id, name: model.name, endpoint },
      };
      setPresets(nextPresets);
      await apiPost("/store/colab_presets", nextPresets);
    } catch (err: any) {
      setStatusMsg(
        `Opened Colab, but could not save preset: ${err?.message || err}`
      );
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Header & Live Online Status */}
      <div className="card">
        <div
          className="row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <div>
            <div className="card-title" style={{ margin: 0 }}>
              <Cloud size={18} /> Google Colab GPU Setup &amp; Model Picker
            </div>
            <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>
              Pick what you want to do, filter available models, and click{" "}
              <strong>Run Colab Server</strong>. Aether automatically assigns
              the model only to the sections it supports and saves it as a
              preset.
            </p>
          </div>
          <span
            className={`badge ${online ? "badge-green" : "badge-amber"}`}
            style={{ fontSize: 13, padding: "6px 12px" }}
          >
            {online ? "● Model Online" : "◌ Colab Offline"}
          </span>
        </div>

        {Object.keys(presets).length > 0 && (
          <div
            className="row"
            style={{ marginTop: 10, gap: 8, flexWrap: "wrap" }}
          >
            <span className="muted" style={{ fontSize: 12 }}>
              Saved Colab Presets:
            </span>
            {Object.entries(presets).map(([purpose, p]) => (
              <span key={purpose} className="badge badge-blue">
                {purpose.toUpperCase()}: {p.name}
              </span>
            ))}
          </div>
        )}

        {/* Colab GPU VRAM & Speed Quick Reference */}
        <div
          style={{
            marginTop: 12,
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: 8,
          }}
        >
          {[
            {
              name: "T4",
              vram: "16 GB VRAM",
              bw: "~320 GB/s",
              speed: "~15–25 tok/s",
              fit: "7B–14B Q4 models",
            },
            {
              name: "L4",
              vram: "24 GB VRAM",
              bw: "~300 GB/s",
              speed: "~20–35 tok/s",
              fit: "14B–32B Q4 / 35B MoE",
            },
            {
              name: "A100",
              vram: "40 / 80 GB VRAM",
              bw: "~1.6–2.0 TB/s",
              speed: "~60–110 tok/s",
              fit: "32B–70B+ Q4 & fast video",
            },
            {
              name: "G4",
              vram: "96 GB VRAM",
              bw: "~1.8 TB/s",
              speed: "~70–120+ tok/s",
              fit: "70B+ Q4/Q8 & heavy video",
            },
          ].map((gpu) => (
            <div
              key={gpu.name}
              style={{
                background: "var(--bg-0)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                padding: "8px 10px",
                fontSize: 12,
              }}
            >
              <div
                className="row"
                style={{ justifyContent: "space-between", marginBottom: 4 }}
              >
                <strong>{gpu.name}</strong>
                <span className="badge badge-blue">{gpu.vram}</span>
              </div>
              <div className="muted" style={{ fontSize: 11 }}>
                Speed:{" "}
                <strong style={{ color: "var(--text-0)" }}>{gpu.speed}</strong>{" "}
                ({gpu.bw})
              </div>
              <div className="muted" style={{ fontSize: 11 }}>
                Best for: {gpu.fit}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Active Colab Launch Banner (shown AT THE TOP when Run Colab Server is clicked) */}
      {showColab && (
        <div
          className="card"
          style={{ border: online ? "1px solid #22c55e" : "1px solid #3b82f6" }}
        >
          <div
            className="row"
            style={{
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8,
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <div className="card-title" style={{ margin: 0 }}>
              <Sparkles size={16} /> Launching on Google Colab —{" "}
              {selectedModel?.name}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <span
                className={`badge ${online ? "badge-green" : "badge-amber"}`}
              >
                {online ? (
                  <>
                    <CheckCircle2 size={12} /> Model Online
                  </>
                ) : (
                  "Waiting for Colab to start..."
                )}
              </span>
              <button
                className="btn"
                onClick={() => {
                  const electron = (window as any).aetherElectron;
                  const guideData = {
                    ngrokToken,
                    ngrokDomain,
                    modelId: selectedModel?.id || "",
                  };
                  if (electron?.openChromeApp)
                    electron.openChromeApp(COLAB_NOTEBOOK_URL, guideData);
                  else if (electron?.openExternal)
                    electron.openExternal(COLAB_NOTEBOOK_URL);
                  else
                    window.open(
                      COLAB_NOTEBOOK_URL,
                      "_blank",
                      "noopener,noreferrer"
                    );
                }}
              >
                <ExternalLink size={13} /> Re-open Colab + Guide
              </button>
            </div>
          </div>
          {statusMsg && (
            <p style={{ margin: "0 0 8px", fontSize: 13, color: "#93c5fd" }}>
              {statusMsg}
            </p>
          )}
          <div
            className="row"
            style={{ gap: 6, flexWrap: "wrap", marginBottom: 10 }}
          >
            <button
              className="btn"
              style={{ fontSize: 12, padding: "4px 9px" }}
              onClick={() => {
                navigator.clipboard.writeText(ngrokToken);
                setCopied("tok");
              }}
              disabled={!ngrokToken}
            >
              {copied === "tok" ? "✓ Copied Token" : "Copy NGROK_AUTHTOKEN"}
            </button>
            <button
              className="btn"
              style={{ fontSize: 12, padding: "4px 9px" }}
              onClick={() => {
                navigator.clipboard.writeText(ngrokDomain);
                setCopied("dom");
              }}
              disabled={!ngrokDomain}
            >
              {copied === "dom"
                ? "✓ Copied Domain"
                : `Copy NGROK_STATIC_DOMAIN`}
            </button>
            <button
              className="btn"
              style={{ fontSize: 12, padding: "4px 9px" }}
              onClick={() => {
                navigator.clipboard.writeText(selectedModel?.id || "");
                setCopied("mod");
              }}
            >
              {copied === "mod"
                ? "✓ Copied Model"
                : `Copy Model (${selectedModel?.id})`}
            </button>
          </div>
          <ol
            style={{
              margin: "0 0 8px",
              paddingLeft: 20,
              fontSize: 13,
              lineHeight: 1.7,
            }}
          >
            <li>
              <strong>First time only:</strong> In Colab's left sidebar, click
              the <strong>🔑 (Secrets)</strong> icon, add{" "}
              <code>NGROK_AUTHTOKEN</code> and <code>NGROK_STATIC_DOMAIN</code>,
              and toggle <strong>Notebook access ON</strong>.
            </li>
            <li>
              <strong>Every time:</strong> Click{" "}
              <strong>Runtime → Change runtime type → T4/L4 GPU → Save</strong>,
              then click <strong>Play ▶</strong>. Aether will flip to{" "}
              <strong>● Model Online</strong> automatically.
            </li>
          </ol>
        </div>
      )}

      {/* Search & Filters */}
      <div className="card">
        <div
          className="row"
          style={{ gap: 8, flexWrap: "wrap", marginBottom: 10 }}
        >
          <div className="row" style={{ flex: 1, minWidth: 220, gap: 6 }}>
            <Search size={15} />
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="Search models (e.g. Qwen4, Cydonia, Magnum, DeepSeek, abliterated)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && searchHuggingFaceLive()}
            />
            <button
              className="btn btn-primary"
              onClick={searchHuggingFaceLive}
              disabled={hfSearching}
            >
              {hfSearching ? "Searching HF..." : "Search Hugging Face Live"}
            </button>
          </div>
          <label
            className="row"
            style={{ gap: 6, fontSize: 12, cursor: "pointer" }}
          >
            <input
              type="checkbox"
              checked={onlyUncensored}
              onChange={(e) => setOnlyUncensored(e.target.checked)}
            />
            Uncensored / Abliterated Only
          </label>
          <label
            className="row"
            style={{ gap: 6, fontSize: 12, cursor: "pointer" }}
          >
            <input
              type="checkbox"
              checked={onlyTools}
              onChange={(e) => setOnlyTools(e.target.checked)}
            />
            Tool-Calling Capable Only
          </label>
        </div>

        <div
          className="row"
          style={{ gap: 6, flexWrap: "wrap", marginBottom: 14 }}
        >
          {(
            [
              ["all", "All Models"],
              ["coding", "Best Coding & Agentic"],
              ["chat", "Chat / Books / Roleplay"],
              ["text-to-image", "Text-to-Image"],
              ["image-to-image", "Image-to-Image / Reskins"],
              ["image-to-video", "Image-to-Video"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              className={`btn ${typeFilter === id ? "btn-primary" : ""}`}
              onClick={() => setTypeFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid-2">
          {filteredModels.map((m) => {
            const isSelected = selectedModel?.id === m.id;
            return (
              <div
                key={m.id}
                onClick={() => setSelectedModel(m)}
                style={{
                  background: "var(--bg-0)",
                  border: isSelected
                    ? "1px solid #3b82f6"
                    : "1px solid var(--border)",
                  borderRadius: 10,
                  padding: 12,
                  cursor: "pointer",
                }}
              >
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <strong>{m.name}</strong>
                  <span className="badge badge-blue">
                    {m.vramHint.startsWith("Min Runtime")
                      ? m.vramHint
                      : `Min Runtime: ${m.vramHint}`}
                  </span>
                </div>
                <div
                  className="row"
                  style={{ gap: 6, margin: "6px 0", flexWrap: "wrap" }}
                >
                  <span className="badge badge-blue">{m.type}</span>
                  {m.uncensored && (
                    <span className="badge badge-amber">
                      Uncensored / Abliterated
                    </span>
                  )}
                  {m.supportsTools && (
                    <span className="badge badge-green">Tool Calls</span>
                  )}
                </div>
                <p
                  className="muted"
                  style={{ fontSize: 12, margin: "4px 0 8px" }}
                >
                  {m.summary}
                </p>
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span className="muted" style={{ fontSize: 11 }}>
                    Loads into: {m.targetSections.join(", ")}
                  </span>
                  <button
                    className="btn btn-primary"
                    style={{ padding: "4px 10px", fontSize: 12 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      runColabServerForModel(m);
                    }}
                  >
                    <Play size={12} /> Run Colab Server
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
