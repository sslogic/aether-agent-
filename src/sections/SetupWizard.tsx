import { useEffect, useRef, useState } from "react";
import { apiGet, apiPost } from "../lib/api";
import {
  CheckCircle2,
  Cpu,
  ExternalLink,
  FolderOpen,
  KeyRound,
  Search,
  ShieldCheck,
  Upload,
  Download,
} from "lucide-react";

interface SetupConfig {
  setupCompleted?: boolean;
  apiBaseUrl: string;
  apiKey: string;
  apiModel: string;
  hfToken: string;
  colabUrl: string;
  ngrokToken: string;
  ngrokDomain: string;
  searchApiKey: string;
  aetherHome?: string;
  pythonExe?: string;
  modelsDir?: string;
}

const COLAB_GPU_NOTEBOOK_URL =
  "https://colab.research.google.com/github/sslogic/aether-agent-/blob/main/colab/Aether_Colab_GPU.ipynb";
const COLAB_TRAINER_NOTEBOOK_URL =
  "https://colab.research.google.com/github/sslogic/aether-agent-/blob/main/colab/Aether_Style_Trainer.ipynb";

function openExternalUrl(url: string) {
  const electron = (window as any).aetherElectron;
  if (electron?.openExternal) {
    electron.openExternal(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export function SetupWizardSection({
  onComplete,
  focusService,
}: {
  onComplete: () => void;
  focusService?: "api" | "colab" | "tunnel" | "huggingface";
}) {
  const [hw, setHw] = useState<any>(null);
  const [cfg, setCfg] = useState<SetupConfig>({
    apiBaseUrl: "",
    apiKey: "",
    apiModel: "",
    hfToken: "",
    colabUrl: "",
    ngrokToken: "",
    ngrokDomain: "",
    searchApiKey: "",
  });
  const [status, setStatus] = useState("");
  const [testResults, setTestResults] = useState<Record<string, string>>({});
  const [davFiles, setDavFiles] = useState<{ path: string; sizeKB: number }[]>(
    []
  );
  const [davPassphrase, setDavPassphrase] = useState("");
  const [davStatus, setDavStatus] = useState("");
  const [showColabWebview, setShowColabWebview] = useState(false);
  const colabWebviewRef = useRef<any>(null);

  useEffect(() => {
    if (!showColabWebview) return;
    const timer = setInterval(async () => {
      const wv = colabWebviewRef.current;
      if (!wv?.executeJavaScript) return;
      try {
        const text: string = await wv.executeJavaScript(
          'document.body ? document.body.innerText : ""'
        );
        const match = text.match(
          /https:\/\/[a-zA-Z0-9-]+\.ngrok-free\.(?:dev|app)/
        );
        if (match && match[0] !== cfg.colabUrl) {
          const captured = match[0];
          setCfg((prev) => ({ ...prev, colabUrl: captured }));
          setTestResults((p) => ({
            ...p,
            colab: `✓ Auto-captured Colab URL: ${captured}`,
          }));
          apiPost("/setup/config", { colabUrl: captured }).catch(() => {});
        }
      } catch {
        // webview not ready yet
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [showColabWebview, cfg.colabUrl]);

  useEffect(() => {
    apiGet("/hardware/scan")
      .then(setHw)
      .catch(() => {});
    apiGet<SetupConfig>("/setup/config")
      .then((c) => setCfg((prev) => ({ ...prev, ...c })))
      .catch(() => {});
  }, []);

  async function saveConfig(markComplete = false) {
    const payload = {
      ...cfg,
      ...(markComplete ? { setupCompleted: true } : {}),
    };
    await apiPost("/setup/config", payload);
    setStatus(
      markComplete
        ? "Setup saved! Launching Aether Studio..."
        : "Configuration saved."
    );
    if (markComplete) onComplete();
  }

  async function testService(service: string, url: string, token: string) {
    setTestResults((p) => ({ ...p, [service]: "Testing connection..." }));
    try {
      const res = await apiPost<{ ok: boolean; message: string }>(
        "/setup/test-service",
        { service, url, token }
      );
      setTestResults((p) => ({ ...p, [service]: `✓ ${res.message}` }));
    } catch (e: any) {
      setTestResults((p) => ({ ...p, [service]: `✗ ${e.message}` }));
    }
  }

  async function searchDav() {
    setDavStatus(
      "Searching Documents, Desktop, and Downloads for aetheragentData.dav..."
    );
    try {
      const res = await apiGet<{ files: { path: string; sizeKB: number }[] }>(
        "/setup/search-dav"
      );
      setDavFiles(res.files || []);
      setDavStatus(
        res.files?.length
          ? `Found ${res.files.length} Setup Archive(s) on this PC.`
          : "No aetheragentData.dav found in Documents, Desktop, or Downloads."
      );
    } catch (e: any) {
      setDavStatus(`Search error: ${e.message}`);
    }
  }

  async function importDav(filePath?: string) {
    let target = filePath || "";
    if (!target) {
      const electron = (window as any).aetherElectron;
      if (electron?.pickDavFile) target = await electron.pickDavFile();
    }
    if (!target) return;
    try {
      const res = await apiPost<{ ok: boolean; restored: string[] }>(
        "/setup/import-dav",
        {
          sourcePath: target,
          passphrase: davPassphrase,
        }
      );
      setDavStatus(
        `✓ Imported ${res.restored.length} config files from ${target}`
      );
      const refreshed = await apiGet<SetupConfig>("/setup/config");
      setCfg((prev) => ({ ...prev, ...refreshed }));
    } catch (e: any) {
      setDavStatus(`✗ ${e.message}`);
    }
  }

  async function exportDav() {
    let target = "";
    const electron = (window as any).aetherElectron;
    if (electron?.saveDavFile) target = await electron.saveDavFile();
    try {
      const res = await apiPost<{
        ok: boolean;
        path: string;
        encrypted: boolean;
      }>("/setup/export-dav", {
        targetPath: target || undefined,
        passphrase: davPassphrase,
      });
      setDavStatus(
        `✓ Saved ${res.encrypted ? "encrypted " : ""}Setup Archive to ${res.path}`
      );
    } catch (e: any) {
      setDavStatus(`✗ ${e.message}`);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Welcome & Skip Banner */}
      <div className="card">
        <div
          className="row"
          style={{ justifyContent: "space-between", alignItems: "center" }}
        >
          <div>
            <div className="card-title" style={{ margin: 0 }}>
              <ShieldCheck size={18} /> First-Run Setup Wizard
            </div>
            <p className="muted" style={{ margin: "6px 0 0", fontSize: 13 }}>
              All external accounts below are <strong>100% optional</strong>.
              You can skip everything and run AI models locally on your PC, or
              connect any service below whenever you need it.
            </p>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" onClick={() => saveConfig(true)}>
              Skip for now (Use Local Only)
            </button>
            <button
              className="btn btn-primary"
              onClick={() => saveConfig(true)}
            >
              <CheckCircle2 size={15} /> Save &amp; Finish Setup
            </button>
          </div>
        </div>
        {hw && (
          <div
            className="row"
            style={{ marginTop: 10, gap: 8, flexWrap: "wrap" }}
          >
            <span className="badge badge-blue">
              <Cpu size={12} /> {hw.gpus?.[0]?.name || "CPU Mode"} (
              {hw.totalVramGB || 0} GB VRAM)
            </span>
            <span className="badge badge-green">
              RAM: {hw.ramTotalGB || "?"} GB
            </span>
            {cfg.aetherHome && (
              <span className="badge">Install Dir: {cfg.aetherHome}</span>
            )}
          </div>
        )}
        {status && (
          <p style={{ margin: "8px 0 0", color: "#4ade80", fontSize: 13 }}>
            {status}
          </p>
        )}
      </div>

      {/* Setup Archive (aetheragentData.dav) */}
      <div className="card">
        <div className="card-title">
          <FolderOpen size={16} /> Import or Export Setup Archive (
          <code>aetheragentData.dav</code>)
        </div>
        <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
          <strong>Why use this?</strong> If you previously installed Aether and
          saved your settings to <code>aetheragentData.dav</code>, import it
          here to restore all your keys, models, and search databases in one
          click—no manual typing required.
        </p>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <input
            className="input"
            type="password"
            placeholder="Optional passphrase (leave blank if unencrypted)"
            value={davPassphrase}
            onChange={(e) => setDavPassphrase(e.target.value)}
            style={{ flex: 1, minWidth: 240 }}
          />
          <button className="btn" onClick={searchDav}>
            <Search size={14} /> Search PC for aetheragentData.dav
          </button>
          <button className="btn" onClick={() => importDav()}>
            <Upload size={14} /> Browse &amp; Import
          </button>
          <button className="btn btn-primary" onClick={exportDav}>
            <Download size={14} /> Export Backup
          </button>
        </div>
        {davFiles.length > 0 && (
          <div
            style={{
              marginTop: 10,
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            {davFiles.map((f) => (
              <div
                key={f.path}
                className="row"
                style={{
                  justifyContent: "space-between",
                  padding: 8,
                  background: "var(--bg-0)",
                  borderRadius: 6,
                }}
              >
                <span style={{ fontSize: 12 }}>
                  {f.path} ({f.sizeKB} KB)
                </span>
                <button
                  className="btn btn-primary"
                  style={{ padding: "4px 10px", fontSize: 12 }}
                  onClick={() => importDav(f.path)}
                >
                  Import This File
                </button>
              </div>
            ))}
          </div>
        )}
        {davStatus && (
          <p style={{ margin: "8px 0 0", fontSize: 12, color: "#93c5fd" }}>
            {davStatus}
          </p>
        )}
      </div>

      {/* Service 1: External AI API */}
      <div
        className="card"
        style={
          focusService === "api" ? { border: "1px solid #3b82f6" } : undefined
        }
      >
        <div className="card-title">
          <KeyRound size={16} /> 1. External AI API (OpenAI / OpenRouter /
          Gemini / Ollama) — Optional
        </div>
        <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
          <strong>Why do I need this?</strong> If your PC doesn't have a large
          GPU, or you want to use cloud models like GPT-4o, Claude, or Gemini,
          you can connect any OpenAI-compatible API using your own API key.
        </p>
        <ol
          style={{
            fontSize: 13,
            paddingLeft: 18,
            margin: "6px 0 12px",
            lineHeight: 1.6,
          }}
        >
          <li>
            Click one of the provider links below and sign in to your account.
          </li>
          <li>
            Click <strong>Create API Key</strong>, copy the key (starts with{" "}
            <code>sk-...</code>), and paste it below.
          </li>
          <li>
            Enter the provider's Base URL (e.g.{" "}
            <code>https://openrouter.ai/api/v1</code> or{" "}
            <code>https://api.openai.com/v1</code>).
          </li>
        </ol>
        <div
          className="row"
          style={{ gap: 8, marginBottom: 10, flexWrap: "wrap" }}
        >
          <button
            className="btn"
            onClick={() => openExternalUrl("https://openrouter.ai/keys")}
          >
            <ExternalLink size={13} /> OpenRouter Keys
          </button>
          <button
            className="btn"
            onClick={() =>
              openExternalUrl("https://platform.openai.com/api-keys")
            }
          >
            <ExternalLink size={13} /> OpenAI API Keys
          </button>
          <button
            className="btn"
            onClick={() =>
              openExternalUrl("https://aistudio.google.com/app/apikey")
            }
          >
            <ExternalLink size={13} /> Google AI Studio Keys
          </button>
        </div>
        <div className="grid-3">
          <input
            className="input"
            placeholder="API Base URL (e.g. https://openrouter.ai/api/v1)"
            value={cfg.apiBaseUrl}
            onChange={(e) => setCfg({ ...cfg, apiBaseUrl: e.target.value })}
          />
          <input
            className="input"
            type="password"
            placeholder="API Key (sk-...)"
            value={cfg.apiKey}
            onChange={(e) => setCfg({ ...cfg, apiKey: e.target.value })}
          />
          <button
            className="btn"
            onClick={() => testService("api", cfg.apiBaseUrl, cfg.apiKey)}
          >
            Test API Connection
          </button>
        </div>
        {testResults.api && (
          <p style={{ margin: "6px 0 0", fontSize: 12 }}>{testResults.api}</p>
        )}
      </div>

      {/* Service 2: Google Colab & Drive */}
      <div
        className="card"
        style={
          focusService === "colab" ? { border: "1px solid #3b82f6" } : undefined
        }
      >
        <div className="card-title">
          2. Google Colab &amp; Google Drive (Free Cloud GPU) — Optional
        </div>
        <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
          <strong>Why do I need this?</strong> Google Colab gives you a free
          cloud GPU (T4) so you can run large LLMs, generate high-res
          images/videos, or train LoRA styles even on a laptop without a
          graphics card.
        </p>
        <ol
          style={{
            fontSize: 13,
            paddingLeft: 18,
            margin: "6px 0 12px",
            lineHeight: 1.6,
          }}
        >
          <li>
            Click <strong>Open Aether Colab GPU Notebook</strong> below and sign
            in with <em>your</em> Google account.
          </li>
          <li>
            In Colab's top menu, click{" "}
            <strong>Runtime → Change runtime type → T4 GPU → Save</strong>.
          </li>
          <li>
            Click the <strong>Play (▶)</strong> button on the cell. If prompted,
            allow access to your Google Drive.
          </li>
          <li>
            Copy the public URL printed at the bottom of the cell and paste it
            below.
          </li>
        </ol>
        <div
          className="row"
          style={{ gap: 8, marginBottom: 10, flexWrap: "wrap" }}
        >
          <button
            className="btn btn-primary"
            onClick={() => setShowColabWebview((v) => !v)}
          >
            {showColabWebview
              ? "Hide Embedded Colab"
              : "Open Colab Inside Aether (Auto-Capture URL)"}
          </button>
          <button
            className="btn"
            onClick={() => openExternalUrl(COLAB_GPU_NOTEBOOK_URL)}
          >
            <ExternalLink size={13} /> Open in External Browser
          </button>
          <button
            className="btn"
            onClick={() => openExternalUrl(COLAB_TRAINER_NOTEBOOK_URL)}
          >
            <ExternalLink size={13} /> Open Style Trainer Notebook
          </button>
        </div>
        {showColabWebview && (
          <div
            style={{
              marginBottom: 10,
              border: "1px solid var(--border)",
              borderRadius: 8,
              overflow: "hidden",
            }}
          >
            <webview
              ref={colabWebviewRef}
              src={COLAB_GPU_NOTEBOOK_URL}
              style={{ width: "100%", height: 460 }}
            />
          </div>
        )}
        <div className="row" style={{ gap: 8 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Paste your Colab ngrok URL (https://....ngrok-free.dev)"
            value={cfg.colabUrl}
            onChange={(e) => setCfg({ ...cfg, colabUrl: e.target.value })}
          />
          <button
            className="btn"
            onClick={() => testService("colab", cfg.colabUrl, "")}
          >
            Test Colab URL
          </button>
        </div>
        {testResults.colab && (
          <p style={{ margin: "6px 0 0", fontSize: 12 }}>{testResults.colab}</p>
        )}
      </div>

      {/* Service 3: Free ngrok Tunnel */}
      <div
        className="card"
        style={
          focusService === "tunnel"
            ? { border: "1px solid #3b82f6" }
            : undefined
        }
      >
        <div className="card-title">
          3. Free ngrok Tunnel (Static Colab Link) — Optional
        </div>
        <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
          <strong>Why do I need this?</strong> Colab runs in Google's cloud and
          doesn't have a permanent address. A free ngrok account gives you a
          reliable static domain that connects your Colab GPU to Aether on your
          Windows PC.
        </p>
        <ol
          style={{
            fontSize: 13,
            paddingLeft: 18,
            margin: "6px 0 12px",
            lineHeight: 1.6,
          }}
        >
          <li>
            Click <strong>Get Free ngrok Authtoken</strong> below, sign up/log
            in, and copy your Authtoken.
          </li>
          <li>
            Click <strong>Claim Free ngrok Domain</strong> to claim your 1 free
            static domain so your URL never changes.
          </li>
          <li>
            Paste both below (and into the single form cell in the Colab
            notebook when you click Play).
          </li>
        </ol>
        <div
          className="row"
          style={{ gap: 8, marginBottom: 10, flexWrap: "wrap" }}
        >
          <button
            className="btn"
            onClick={() =>
              openExternalUrl(
                "https://dashboard.ngrok.com/get-started/your-authtoken"
              )
            }
          >
            <ExternalLink size={13} /> Get Free ngrok Authtoken
          </button>
          <button
            className="btn"
            onClick={() =>
              openExternalUrl("https://dashboard.ngrok.com/domains")
            }
          >
            <ExternalLink size={13} /> Claim Free ngrok Domain
          </button>
        </div>
        <div className="grid-2">
          <input
            className="input"
            type="password"
            placeholder="ngrok Authtoken"
            value={cfg.ngrokToken}
            onChange={(e) => setCfg({ ...cfg, ngrokToken: e.target.value })}
          />
          <input
            className="input"
            placeholder="ngrok Static Domain (e.g. your-name.ngrok-free.dev)"
            value={cfg.ngrokDomain}
            onChange={(e) => setCfg({ ...cfg, ngrokDomain: e.target.value })}
          />
        </div>
      </div>

      {/* Service 4: Hugging Face */}
      <div
        className="card"
        style={
          focusService === "huggingface"
            ? { border: "1px solid #3b82f6" }
            : undefined
        }
      >
        <div className="card-title">
          4. Hugging Face Access Token (Gated Models) — Optional
        </div>
        <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
          <strong>Why do I need this?</strong> Most open-source models download
          without an account, but certain models (like Flux.1-Dev or Llama 3)
          require accepting a license on Hugging Face and providing a free Read
          token.
        </p>
        <ol
          style={{
            fontSize: 13,
            paddingLeft: 18,
            margin: "6px 0 12px",
            lineHeight: 1.6,
          }}
        >
          <li>
            Click <strong>Open Hugging Face Tokens</strong> below and sign in.
          </li>
          <li>
            Click <strong>+ Create new token</strong>, choose{" "}
            <strong>Read</strong>, name it <code>Aether</code>, and click{" "}
            <strong>Create</strong>.
          </li>
          <li>
            Copy the token (starts with <code>hf_...</code>) and paste it below.
          </li>
        </ol>
        <div className="row" style={{ gap: 8 }}>
          <button
            className="btn"
            onClick={() =>
              openExternalUrl("https://huggingface.co/settings/tokens")
            }
          >
            <ExternalLink size={13} /> Open Hugging Face Tokens
          </button>
          <input
            className="input"
            type="password"
            style={{ flex: 1 }}
            placeholder="Hugging Face Read Token (hf_...)"
            value={cfg.hfToken}
            onChange={(e) => setCfg({ ...cfg, hfToken: e.target.value })}
          />
          <button
            className="btn"
            onClick={() => testService("huggingface", "", cfg.hfToken)}
          >
            Test Token
          </button>
        </div>
        {testResults.huggingface && (
          <p style={{ margin: "6px 0 0", fontSize: 12 }}>
            {testResults.huggingface}
          </p>
        )}
      </div>
    </div>
  );
}
