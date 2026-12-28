import React, { useEffect, useState } from "react";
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
  Globe,
  Shield,
  Images,
  Upload,
  X,
} from "lucide-react";
import { apiGet, apiPost } from "./lib/api";
import {
  ImportedAttachment,
  formatAttachmentsForPrompt,
  readFileAsAttachment,
} from "./lib/importBridge";
import {
  HardwareScannerSection,
  ModelHubSection,
  SectionModelMap,
} from "./sections/ModelsAndHardware";
import { ColabSetupPage, ColabModelType } from "./sections/ColabSetupPage";
import { SetupWizardSection } from "./sections/SetupWizard";
import { DocsAndSheetsSection } from "./sections/DocsAndSheets";
import { JournalSection, BookStudioSection } from "./sections/JournalAndBooks";
import { CreativeWritingStudioSection } from "./sections/CreativeWritingStudio";
import { OsintAndFaceSection } from "./sections/OsintAndFace";
import {
  MediaStudioSection,
  BrainstormingSection,
} from "./sections/MediaAndBrainstorm";
import {
  CodingStudioSection,
  FeatureIntegratorSection,
} from "./sections/CodingStudio";
import { ObsidianAndMcpSection } from "./sections/ObsidianAndMcp";
import { DeepResearchSection } from "./sections/DeepResearch";
import { SecurityCenterSection } from "./sections/SecurityCenter";
import { ImageGalleryEditorSection } from "./sections/ImageGalleryEditor";
import { GalleryPickerModal } from "./sections/GalleryPickerModal";

type TabId =
  | "wizard"
  | "chat"
  | "plugins"
  | "hardware"
  | "models"
  | "colab"
  | "docs"
  | "coding"
  | "integrator"
  | "media"
  | "gallery"
  | "osint"
  | "research"
  | "security"
  | "journal"
  | "books"
  | "roleplay"
  | "creative"
  | "brainstorm";

export type BackendChoice = "local" | "colab" | "openai" | "anthropic" | "api";

export function App() {
  const [tab, setTab] = useState<TabId>(() =>
    localStorage.getItem("aether_wizard_done") === "1" ? "chat" : "wizard"
  );
  const [sectionModels, setSectionModels] = useState<SectionModelMap>({});
  const [setupFocus, setSetupFocus] = useState<
    "api" | "colab" | "tunnel" | "huggingface" | undefined
  >(undefined);
  const [colabFilter, setColabFilter] = useState<ColabModelType | "all">("all");

  const ALL_SECTIONS = [
    "chat",
    "docs",
    "osint",
    "face",
    "journal",
    "books",
    "brainstorm",
    "coding",
    "research",
    "integrator",
    "roleplay",
    "media",
  ];

  const activeProvider =
    tab === "media" && sectionModels.image?.provider === "colab-ollama"
      ? "colab-ollama"
      : sectionModels.chat?.provider || "llama.cpp";
  const globalBackend: BackendChoice =
    activeProvider === "colab-ollama"
      ? "colab"
      : activeProvider === "openai"
        ? "openai"
        : activeProvider === "anthropic"
          ? "anthropic"
          : activeProvider === "external-api"
            ? "api"
            : "local";

  async function handleQuickBackendSwitch(choice: BackendChoice) {
    const baseCurrent = sectionModels.chat || {
      provider: "llama.cpp",
      endpoint: "http://127.0.0.1:8080/v1",
      model: activeModelName,
    };
    const applyAll = async (
      buildEntry: (secKey: string, existing: any) => any
    ) => {
      const next: SectionModelMap = { ...sectionModels };
      for (const key of ALL_SECTIONS) {
        const existing = next[key] || baseCurrent;
        next[key] = buildEntry(key, existing);
      }
      next.image = buildEntry(
        "image",
        next.image || {
          provider: "c-test",
          endpoint: "http://127.0.0.1:7860",
          model: "stabilityai/sdxl-turbo",
        }
      );
      next.video = buildEntry(
        "video",
        next.video || {
          provider: "c-test",
          endpoint: "http://127.0.0.1:7861",
          model: "Wan-AI/Wan2.1-T2V-1.3B-Diffusers",
        }
      );
      await saveSectionModels(next);
    };
    const applyLlmOnly = (patch: {
      provider: string;
      endpoint: string;
      model?: string;
    }) =>
      applyAll((key, existing) =>
        key === "image" || key === "video"
          ? existing
          : { ...existing, ...patch, model: patch.model || existing.model }
      );

    if (choice === "local") {
      const st = await apiGet<any>("/llama/status").catch(() => null);
      const configuredPath: string = st?.config?.activeModelPath || "";
      const configuredModelName = configuredPath
        ? configuredPath.split(/[\\/]/).pop() || ""
        : "";
      const localEndpoint =
        st?.config?.endpoint ||
        `http://127.0.0.1:${st?.config?.port || 8080}/v1`;
      await applyAll((key, existing) =>
        key === "image" || key === "video"
          ? { ...existing, provider: "c-test" }
          : {
              ...existing,
              provider: "llama.cpp",
              endpoint: localEndpoint,
              model: configuredModelName || existing.model,
            }
      );
      if (!st?.running) {
        if (configuredPath) {
          const res = await apiPost<any>("/llama/start", {}).catch((err) => ({
            ok: false,
            error: err?.message,
          }));
          if (!res?.ok) {
            setLlamaBanner({
              running: false,
              label: `Local model start failed: ${res?.error || "check Model Hub"}`,
            });
            setTab("models");
          }
        } else {
          setLlamaBanner({
            running: false,
            label: "No local .gguf configured — select one in Model Hub",
          });
          setTab("models");
        }
      }
      return;
    }
    const cfg = await apiGet<any>("/setup/config").catch(() => ({}));
    if (choice === "colab") {
      const presets = await apiGet<any>("/store/colab_presets").catch(
        () => ({})
      );
      const colabBase = (
        cfg.colabUrl || (cfg.ngrokDomain ? `https://${cfg.ngrokDomain}` : "")
      ).replace(/\/$/, "");
      const mediaColabUrl = localStorage.getItem("aether_colab_url") || "";
      if (!colabBase && !mediaColabUrl) {
        setColabFilter(
          tab === "coding" || tab === "integrator" ? "coding" : "chat"
        );
        setTab("colab");
        return;
      }
      const endpoint = colabBase
        ? colabBase.endsWith("/v1")
          ? colabBase
          : `${colabBase}/v1`
        : "";
      await applyAll((key, existing) => {
        if (key === "image" || key === "video") {
          return {
            ...existing,
            provider: "colab-ollama",
            endpoint: mediaColabUrl || existing.endpoint,
          };
        }
        if (!endpoint) return existing;
        const purposeKey =
          key === "coding" || key === "integrator" ? "coding" : "chat";
        const preset = presets?.[purposeKey] || presets?.chat;
        return {
          ...existing,
          provider: "colab-ollama",
          endpoint,
          model: preset?.modelId || existing.model,
        };
      });
      return;
    }
    if (choice === "openai") {
      if (!cfg.openai?.apiKey) {
        setTab("models");
        return;
      }
      await applyLlmOnly({
        provider: "openai",
        endpoint: cfg.openai.baseUrl || "https://api.openai.com/v1",
        model: cfg.openai.defaultModel || "gpt-4o-mini",
      });
      return;
    }
    if (choice === "anthropic") {
      if (!cfg.anthropic?.apiKey) {
        setTab("models");
        return;
      }
      await applyLlmOnly({
        provider: "anthropic",
        endpoint: cfg.anthropic.baseUrl || "https://api.anthropic.com",
        model: cfg.anthropic.defaultModel || "claude-3-7-sonnet-latest",
      });
      return;
    }
    if (choice === "api") {
      const apiBase = (cfg.apiBaseUrl || "").replace(/\/$/, "");
      if (!apiBase) {
        setTab("models");
        return;
      }
      await applyLlmOnly({
        provider: "external-api",
        endpoint: apiBase,
        model: cfg.apiModel || undefined,
      });
    }
  }
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<
    { role: "user" | "assistant"; content: string }[]
  >([]);
  const [chatAttachments, setChatAttachments] = useState<ImportedAttachment[]>(
    []
  );
  const [chatGalleryOpen, setChatGalleryOpen] = useState(false);
  const [pendingDocsImport, setPendingDocsImport] =
    useState<ImportedAttachment | null>(null);
  const [pendingCodingImport, setPendingCodingImport] =
    useState<ImportedAttachment | null>(null);
  const [pendingDocsImage, setPendingDocsImage] = useState<any>(null);
  const [pendingCodingImage, setPendingCodingImage] = useState<any>(null);
  const chatFileInputRef = React.useRef<HTMLInputElement>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatElapsed, setChatElapsed] = useState(0);
  const [useObsidianMemory, setUseObsidianMemory] = useState(true);
  const [useMcpTools, setUseMcpTools] = useState(true);
  const [pendingApprovals, setPendingApprovals] = useState<
    {
      id: string;
      name: string;
      serverName: string;
      arguments: Record<string, any>;
    }[]
  >([]);

  useEffect(() => {
    if (!chatBusy) {
      setChatElapsed(0);
      return;
    }
    const start = Date.now();
    const id = setInterval(
      () => setChatElapsed(Math.floor((Date.now() - start) / 1000)),
      500
    );
    return () => clearInterval(id);
  }, [chatBusy]);
  const [llamaBanner, setLlamaBanner] = useState<{
    running: boolean;
    label: string;
  } | null>(null);
  const [activityLogs, setActivityLogs] = useState<string[]>([]);
  const [activeJob, setActiveJob] = useState<{
    section: string;
    model: string;
    stage: string;
    startedAt: number;
  } | null>(null);
  const [showActivityLog, setShowActivityLog] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());
  const [activeDl, setActiveDl] = useState<{
    filename: string;
    percent: number;
  } | null>(null);

  useEffect(() => {
    apiGet<SectionModelMap>("/section-models")
      .then(setSectionModels)
      .catch(() => {});
    const poll = () => {
      apiGet<any>("/llama/status")
        .then((st) => {
          const logs: string[] = st.logs || [];
          setActivityLogs(logs);
          setActiveJob(st.activeJob || null);
          setNowTick(Date.now());
          const modelName = st.config?.activeModelPath
            ? st.config.activeModelPath.split(/[\\/]/).pop()
            : "Local Model";
          const lastStartupLog = [...logs]
            .reverse()
            .find((l) => !/print_timing|slot|eval time/i.test(l));
          setLlamaBanner({
            running: Boolean(st.running),
            label: st.running
              ? `Engine Ready — ${modelName}`
              : lastStartupLog || "Starting local model engine...",
          });
        })
        .catch(() => {});
      apiGet<any[]>("/models/downloads")
        .then((list) => {
          const current = list.find((d) => d.status === "downloading");
          setActiveDl(
            current
              ? { filename: current.filename, percent: current.percent }
              : null
          );
        })
        .catch(() => {});
    };
    poll();
    const id = setInterval(poll, 1000);
    return () => clearInterval(id);
  }, []);

  async function saveSectionModels(next: SectionModelMap) {
    const saved = await apiPost<SectionModelMap>("/section-models", next);
    setSectionModels(saved);
  }

  async function sendChat(approvedIds: string[] = []) {
    const isApprovalResume = approvedIds.length > 0;
    const attachBlock = formatAttachmentsForPrompt(chatAttachments);
    const composedMessage = [chatInput.trim(), attachBlock]
      .filter(Boolean)
      .join("\n\n")
      .trim();
    if (!isApprovalResume && (!composedMessage || chatBusy)) return;
    const nextHistory = isApprovalResume
      ? chatHistory
      : [...chatHistory, { role: "user" as const, content: composedMessage }];
    if (!isApprovalResume) {
      setChatHistory(nextHistory);
      setChatInput("");
      setChatAttachments([]);
    }
    setPendingApprovals([]);
    setChatBusy(true);
    try {
      const res = await apiPost<{
        reply: string;
        pendingApprovals?: {
          id: string;
          name: string;
          serverName: string;
          arguments: Record<string, any>;
        }[];
      }>("/llama/chat", {
        section: "chat",
        messages: nextHistory,
        useObsidianMemory,
        useMcpTools,
        approvedToolCallIds: approvedIds,
      });
      if (res.pendingApprovals && res.pendingApprovals.length > 0) {
        setPendingApprovals(res.pendingApprovals);
      } else {
        setChatHistory([
          ...nextHistory,
          { role: "assistant", content: res.reply },
        ]);
      }
    } catch (e: any) {
      setChatHistory([
        ...nextHistory,
        { role: "assistant", content: `Error: ${e.message}` },
      ]);
    } finally {
      setChatBusy(false);
    }
  }

  const activeModelName =
    sectionModels[tab]?.model || sectionModels.chat?.model || "Local Model";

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
        <button
          className={`nav-btn ${tab === "wizard" ? "active" : ""}`}
          onClick={() => setTab("wizard")}
        >
          <Wand2 size={16} /> Setup Wizard
        </button>
        <button
          className={`nav-btn ${tab === "hardware" ? "active" : ""}`}
          onClick={() => setTab("hardware")}
        >
          <Cpu size={16} /> Hardware Scanner
        </button>
        <button
          className={`nav-btn ${tab === "models" ? "active" : ""}`}
          onClick={() => setTab("models")}
        >
          <Download size={16} /> Model Hub & Loader
        </button>
        <button
          className={`nav-btn ${tab === "colab" ? "active" : ""}`}
          onClick={() => {
            setColabFilter("all");
            setTab("colab");
          }}
        >
          <Layers size={16} /> Google Colab GPU
        </button>
        <button
          className={`nav-btn ${tab === "chat" ? "active" : ""}`}
          onClick={() => setTab("chat")}
        >
          <MessageSquare size={16} /> Agent Chat
        </button>
        <button
          className={`nav-btn ${tab === "plugins" ? "active" : ""}`}
          onClick={() => setTab("plugins")}
        >
          <Plug size={16} /> Obsidian &amp; MCP
        </button>
        <button
          className={`nav-btn ${tab === "security" ? "active" : ""}`}
          onClick={() => setTab("security")}
        >
          <Shield size={16} /> Security Center
        </button>

        <div className="nav-group-label">Coding & Self-Upgrade</div>
        <button
          className={`nav-btn ${tab === "coding" ? "active" : ""}`}
          onClick={() => setTab("coding")}
        >
          <Code2 size={16} /> Coding Studio
        </button>
        <button
          className={`nav-btn ${tab === "integrator" ? "active" : ""}`}
          onClick={() => setTab("integrator")}
        >
          <Rocket size={16} /> Feature Integrator
        </button>

        <div className="nav-group-label">Workspace & Creation</div>
        <button
          className={`nav-btn ${tab === "docs" ? "active" : ""}`}
          onClick={() => setTab("docs")}
        >
          <FileText size={16} /> Docs & Sheets
        </button>
        <button
          className={`nav-btn ${tab === "media" ? "active" : ""}`}
          onClick={() => setTab("media")}
        >
          <Image size={16} /> Image & Video
        </button>
        <button
          className={`nav-btn ${tab === "gallery" ? "active" : ""}`}
          onClick={() => setTab("gallery")}
        >
          <Images size={16} /> Gallery &amp; Photo Editor
        </button>
        <button
          className={`nav-btn ${tab === "brainstorm" ? "active" : ""}`}
          onClick={() => setTab("brainstorm")}
        >
          <Lightbulb size={16} /> Brainstorming
        </button>

        <div className="nav-group-label">Writing & Research</div>
        <button
          className={`nav-btn ${tab === "journal" ? "active" : ""}`}
          onClick={() => setTab("journal")}
        >
          <CalendarHeart size={16} /> Daily Journal
        </button>
        <button
          className={`nav-btn ${tab === "books" ? "active" : ""}`}
          onClick={() => setTab("books")}
        >
          <BookOpen size={16} /> Book Publishing
        </button>
        <button
          className={`nav-btn ${tab === "roleplay" ? "active" : ""}`}
          onClick={() => setTab("roleplay")}
        >
          <MessageSquare size={16} /> Roleplay
        </button>
        <button
          className={`nav-btn ${tab === "creative" ? "active" : ""}`}
          onClick={() => setTab("creative")}
        >
          <Wand2 size={16} /> Worldbuilding &amp; Scripts
        </button>
        <button
          className={`nav-btn ${tab === "osint" ? "active" : ""}`}
          onClick={() => setTab("osint")}
        >
          <ScanFace size={16} /> OSINT & Face Rec
        </button>
        <button
          className={`nav-btn ${tab === "research" ? "active" : ""}`}
          onClick={() => setTab("research")}
        >
          <Globe size={16} /> Deep Research
        </button>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div style={{ fontWeight: 600, textTransform: "capitalize" }}>
            {tab === "docs"
              ? "Docs & Sheets (2-in-1)"
              : tab === "osint"
                ? "OSINT & Facial Recognition"
                : tab === "research"
                  ? "Deep Research"
                  : tab === "security"
                    ? "Security Center"
                    : tab === "media"
                      ? "Image & Video Creator"
                      : tab === "gallery"
                        ? "Image Gallery & Photo Editor"
                        : tab}
          </div>
          <div className="row">
            {activeDl && (
              <span className="badge badge-blue">
                ↓ {activeDl.filename}: {activeDl.percent}%
              </span>
            )}
            {llamaBanner && (
              <span
                className={`badge ${llamaBanner.running ? "badge-green" : "badge-amber"}`}
                title={llamaBanner.label}
              >
                {llamaBanner.running ? "●" : "◌"}{" "}
                {llamaBanner.label.slice(0, 58)}
              </span>
            )}
            <select
              className="input"
              style={{ width: "auto", padding: "4px 8px", fontSize: 12 }}
              value={globalBackend}
              onChange={(e) =>
                handleQuickBackendSwitch(e.target.value as BackendChoice)
              }
              title="Main active model backend across all sections"
            >
              <option value="local">Local (llama.cpp)</option>
              <option value="openai">OpenAI (Native)</option>
              <option value="anthropic">Claude (Anthropic)</option>
              <option value="colab">Google Colab GPU</option>
              <option value="api">External API</option>
            </select>
            <button className="btn" onClick={() => setTab("models")}>
              Model Hub
            </button>
          </div>
        </header>

        <div className="content-scroll">
          {tab === "wizard" && (
            <SetupWizardSection
              focusService={setupFocus}
              onComplete={() => {
                localStorage.setItem("aether_wizard_done", "1");
                setSetupFocus(undefined);
                setTab("chat");
              }}
            />
          )}
          {tab === "plugins" && <ObsidianAndMcpSection />}
          {tab === "hardware" && <HardwareScannerSection />}
          {tab === "models" && (
            <ModelHubSection
              sectionModels={sectionModels}
              onSaveSectionModels={saveSectionModels}
            />
          )}
          {tab === "colab" && (
            <ColabSetupPage
              sectionModels={sectionModels}
              onSaveSectionModels={saveSectionModels}
              initialTypeFilter={colabFilter}
            />
          )}
          {tab === "docs" && (
            <DocsAndSheetsSection
              pendingImport={pendingDocsImport}
              onConsumeImport={() => setPendingDocsImport(null)}
              pendingGalleryImage={pendingDocsImage}
              onConsumeGalleryImage={() => setPendingDocsImage(null)}
            />
          )}
          {tab === "coding" && (
            <CodingStudioSection
              pendingImport={pendingCodingImport}
              onConsumeImport={() => setPendingCodingImport(null)}
              pendingGalleryImage={pendingCodingImage}
              onConsumeGalleryImage={() => setPendingCodingImage(null)}
            />
          )}
          {tab === "integrator" && <FeatureIntegratorSection />}
          {tab === "media" && (
            <MediaStudioSection
              activeBackend={globalBackend}
              sectionModels={sectionModels}
            />
          )}
          {tab === "gallery" && (
            <ImageGalleryEditorSection
              onImportToChat={(item) => {
                const title = item?.title || item?.name || "Gallery Image";
                const url = item?.imageUrl || item?.url || item?.dataUrl || "";
                if (item?.kind === "image") {
                  setChatAttachments((prev) => [...prev, item]);
                } else if (url) {
                  setChatInput(
                    (prev) => `${prev ? `${prev}\n` : ""}![${title}](${url})`
                  );
                }
                setTab("chat");
              }}
              onImportToDocs={(item) => {
                setPendingDocsImage(item);
                setTab("docs");
              }}
              onImportToCoding={(item) => {
                setPendingCodingImage(item);
                setTab("coding");
              }}
            />
          )}
          {tab === "osint" && (
            <OsintAndFaceSection sectionModels={sectionModels} />
          )}
          {tab === "research" && (
            <DeepResearchSection
              sectionModels={sectionModels}
              onSpinoffToChat={(report) => {
                setChatHistory([
                  {
                    role: "assistant",
                    content: `Loaded Deep Research report: **${report.query || report.question || report.title || "Report"}**\n\n${report.report || report.markdown || report.content || ""}`,
                  },
                ]);
                setTab("chat");
              }}
            />
          )}
          {tab === "security" && <SecurityCenterSection />}
          {tab === "journal" && <JournalSection />}
          {tab === "books" && <BookStudioSection />}
          {tab === "roleplay" && (
            <CreativeWritingStudioSection initialTab="roleplay" />
          )}
          {tab === "creative" && (
            <CreativeWritingStudioSection initialTab="bible" />
          )}
          {tab === "brainstorm" && <BrainstormingSection />}

          {tab === "chat" && (
            <div
              className="card"
              style={{
                display: "flex",
                flexDirection: "column",
                height: "calc(100vh - 110px)",
              }}
            >
              <div
                className="row"
                style={{ justifyContent: "space-between", marginBottom: 6 }}
              >
                <div className="card-title" style={{ margin: 0 }}>
                  <MessageSquare size={16} /> Agent Chat
                </div>
                <div className="row" style={{ gap: 12 }}>
                  <label
                    className="row"
                    style={{ gap: 4, fontSize: 12, cursor: "pointer" }}
                  >
                    <input
                      type="checkbox"
                      checked={useObsidianMemory}
                      onChange={(e) => setUseObsidianMemory(e.target.checked)}
                    />
                    Obsidian Memory
                  </label>
                  <label
                    className="row"
                    style={{ gap: 4, fontSize: 12, cursor: "pointer" }}
                  >
                    <input
                      type="checkbox"
                      checked={useMcpTools}
                      onChange={(e) => setUseMcpTools(e.target.checked)}
                    />
                    MCP Tools
                  </label>
                  {chatHistory.length > 0 && (
                    <button
                      className="btn btn-danger"
                      style={{ padding: "4px 10px", fontSize: 12 }}
                      onClick={() => setChatHistory([])}
                    >
                      Clear Chat
                    </button>
                  )}
                </div>
              </div>
              <div
                style={{
                  flex: 1,
                  overflowY: "auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                  padding: "8px 0",
                }}
              >
                {chatHistory.length === 0 && (
                  <p className="muted">
                    Start your local llama-server in Model Hub & Loader (or
                    point to Ollama/LM Studio) and chat here.
                  </p>
                )}
                {chatHistory.map((m, i) => (
                  <div
                    key={i}
                    style={{
                      alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                      background:
                        m.role === "user"
                          ? "rgba(56,189,248,0.16)"
                          : "var(--bg-0)",
                      border: "1px solid var(--border)",
                      borderRadius: 10,
                      padding: "10px 14px",
                      maxWidth: "78%",
                      whiteSpace: "pre-wrap",
                      position: "relative",
                    }}
                  >
                    <div
                      className="row"
                      style={{
                        justifyContent: "space-between",
                        gap: 12,
                        marginBottom: 4,
                      }}
                    >
                      <span
                        className="muted"
                        style={{ fontSize: 10, textTransform: "uppercase" }}
                      >
                        {m.role}
                      </span>
                      <button
                        className="btn"
                        title="Delete message"
                        style={{
                          padding: "0 6px",
                          fontSize: 11,
                          lineHeight: "18px",
                        }}
                        onClick={() =>
                          setChatHistory(
                            chatHistory.filter((_, idx) => idx !== i)
                          )
                        }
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
                      alignSelf: "flex-start",
                      background: "var(--bg-0)",
                      border: "1px solid var(--border)",
                      borderRadius: 10,
                      padding: "10px 14px",
                      maxWidth: "78%",
                      color: "#38bdf8",
                    }}
                  >
                    Thinking on {activeModelName}... ({chatElapsed}s)
                  </div>
                )}
              </div>
              {pendingApprovals.length > 0 && (
                <div
                  style={{
                    padding: 10,
                    border: "1px solid #f59e0b",
                    borderRadius: 8,
                    marginTop: 8,
                    background: "rgba(245,158,11,0.08)",
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>
                    Tool Approval Required
                  </div>
                  {pendingApprovals.map((p) => (
                    <div key={p.id} style={{ fontSize: 12, marginBottom: 4 }}>
                      <code>{p.serverName}</code> → <strong>{p.name}</strong>:{" "}
                      <code>{JSON.stringify(p.arguments)}</code>
                    </div>
                  ))}
                  <div className="row" style={{ gap: 8, marginTop: 8 }}>
                    <button
                      className="btn btn-primary"
                      onClick={() =>
                        sendChat(pendingApprovals.map((p) => p.id))
                      }
                    >
                      Approve &amp; Run
                    </button>
                    <button
                      className="btn btn-danger"
                      onClick={() => setPendingApprovals([])}
                    >
                      Deny
                    </button>
                  </div>
                </div>
              )}
              <div
                className="row"
                style={{ gap: 6, flexWrap: "wrap", marginTop: 8 }}
              >
                <input
                  ref={chatFileInputRef}
                  type="file"
                  multiple
                  style={{ display: "none" }}
                  onChange={async (e) => {
                    const files = Array.from(e.target.files || []);
                    for (const f of files) {
                      const att = await readFileAsAttachment(f);
                      setChatAttachments((prev) => [...prev, att]);
                    }
                    e.currentTarget.value = "";
                  }}
                />
                <button
                  className="btn"
                  style={{ padding: "4px 9px", fontSize: 12 }}
                  onClick={() => chatFileInputRef.current?.click()}
                >
                  <Upload size={13} /> Import File
                </button>
                <button
                  className="btn"
                  style={{ padding: "4px 9px", fontSize: 12 }}
                  onClick={() => setChatGalleryOpen(true)}
                >
                  <Images size={13} /> Import from Gallery
                </button>
                {chatAttachments.map((att) => (
                  <span
                    key={att.id}
                    className="badge badge-blue"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      fontSize: 11,
                    }}
                  >
                    {att.kind === "image" ? "🖼" : "📄"} {att.name}
                    <X
                      size={11}
                      style={{ cursor: "pointer" }}
                      onClick={() =>
                        setChatAttachments((p) =>
                          p.filter((x) => x.id !== att.id)
                        )
                      }
                    />
                  </span>
                ))}
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="Message your model..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && sendChat()}
                />
                <button
                  className="btn btn-primary"
                  onClick={() => sendChat()}
                  disabled={chatBusy}
                >
                  <Send size={14} /> {chatBusy ? "..." : "Send"}
                </button>
              </div>
              <GalleryPickerModal
                open={chatGalleryOpen}
                onClose={() => setChatGalleryOpen(false)}
                onSelect={(att) => setChatAttachments((prev) => [...prev, att])}
                title="Import Image into Agent Chat"
              />
            </div>
          )}
        </div>

        <div
          style={{
            borderTop: "1px solid var(--border)",
            background: "var(--bg-1, #0b1220)",
            padding: "6px 14px",
            fontSize: 12,
          }}
        >
          <div
            className="row"
            style={{
              justifyContent: "space-between",
              alignItems: "center",
              gap: 10,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                overflow: "hidden",
                whiteSpace: "nowrap",
                textOverflow: "ellipsis",
              }}
            >
              <span
                style={{
                  color: activeJob ? "#38bdf8" : "#22c55e",
                  fontWeight: 700,
                }}
              >
                {activeJob ? "● LIVE" : "● IDLE"}
              </span>
              {activeJob ? (
                <span style={{ color: "#e2e8f0" }}>
                  [{activeJob.section}] {activeJob.stage} ({activeJob.model}) —{" "}
                  {Math.max(
                    0,
                    Math.floor((nowTick - activeJob.startedAt) / 1000)
                  )}
                  s
                </span>
              ) : (
                <span
                  className="muted"
                  style={{ overflow: "hidden", textOverflow: "ellipsis" }}
                >
                  {activityLogs[activityLogs.length - 1] ||
                    "Ready — no activity yet."}
                </span>
              )}
            </div>
            <button
              className="btn"
              style={{ padding: "2px 8px", fontSize: 11, flexShrink: 0 }}
              onClick={() => setShowActivityLog((v) => !v)}
            >
              {showActivityLog
                ? "Hide Steps"
                : `Live Steps (${activityLogs.length})`}
            </button>
          </div>
          {showActivityLog && (
            <div
              style={{
                marginTop: 6,
                maxHeight: 150,
                overflowY: "auto",
                fontFamily: "monospace",
                fontSize: 11,
                background: "rgba(0,0,0,0.35)",
                borderRadius: 6,
                padding: "6px 8px",
                display: "flex",
                flexDirection: "column",
                gap: 2,
              }}
            >
              {activityLogs.length === 0 ? (
                <span className="muted">No steps logged yet.</span>
              ) : (
                [...activityLogs].reverse().map((line, i) => (
                  <div
                    key={i}
                    style={{ color: "#cbd5e1", whiteSpace: "pre-wrap" }}
                  >
                    {line}
                  </div>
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
