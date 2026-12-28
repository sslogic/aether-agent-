import React, { useEffect, useState } from "react";
import {
  ExternalLink,
  FolderOpen,
  Globe,
  ScanFace,
  Sparkles,
  Trash2,
  Upload,
  Save,
} from "lucide-react";
import { apiGet, apiPost, openExternalUrl } from "../lib/api";
import { OsintLiveSearchPanel } from "./OsintLiveSearchPanel";
import { SectionModelMap } from "./ModelsAndHardware";

interface OsintCase {
  id: string;
  name: string;
  target: string;
  notes: string;
  report: string;
  updatedAt: string;
}

interface ReconResult {
  domain?: string;
  target?: string;
  dns?: {
    A?: string[];
    AAAA?: string[];
    MX?: Array<string | { exchange?: string; priority?: number }>;
    TXT?: Array<string | string[]>;
  };
  headers?: Record<string, string>;
  securityHeaders?: Record<string, string | boolean | null>;
  waybackUrl?: string;
  wayback?: { url?: string; timestamp?: string; available?: boolean };
  error?: string;
}

async function computeImageFingerprint(dataUrl: string): Promise<number[]> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve([]);
      ctx.drawImage(img, 0, 0, 16, 16);
      const pixels = ctx.getImageData(0, 0, 16, 16).data;
      const vec: number[] = [];
      for (let i = 0; i < pixels.length; i += 4) {
        vec.push(
          (pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114) /
            255
        );
      }
      resolve(vec);
    };
    img.onerror = () => resolve([]);
    img.src = dataUrl;
  });
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

export function OsintAndFaceSection({
  sectionModels,
}: {
  sectionModels: SectionModelMap;
}) {
  const [subTab, setSubTab] = useState<"osint" | "face">("osint");
  const faceModel =
    sectionModels.face?.model || "InsightFace-Buffalo_L + Qwen2.5-VL";
  const [targetInput, setTargetInput] = useState("");
  const [caseNotes, setCaseNotes] = useState("");
  const [aiReport, setAiReport] = useState("");
  const [loading, setLoading] = useState(false);

  // Domain / Target Recon state
  const [reconInput, setReconInput] = useState("");
  const [reconLoading, setReconLoading] = useState(false);
  const [reconResult, setReconResult] = useState<ReconResult | null>(null);
  const [reconError, setReconError] = useState("");

  // Saved OSINT Cases state
  const [cases, setCases] = useState<OsintCase[]>([]);
  const [caseName, setCaseName] = useState("");

  // Facial recognition state
  const [refImg, setRefImg] = useState<string>("");
  const [probeImg, setProbeImg] = useState<string>("");
  const [simScore, setSimScore] = useState<number | null>(null);
  const [arcfaceResult, setArcfaceResult] = useState<string>("");
  const [profiles, setProfiles] = useState<any[]>([]);
  const [profileLabel, setProfileLabel] = useState("");

  useEffect(() => {
    apiGet<any[]>("/store/face_profiles")
      .then(setProfiles)
      .catch(() => {});
    apiGet<OsintCase[]>("/store/osint_cases")
      .then((data) => setCases(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  async function runOsintAnalysis() {
    if (!targetInput.trim() && !caseNotes.trim()) return;
    setLoading(true);
    setAiReport("Running local OSINT analysis...");
    try {
      const res = await apiPost<{ reply: string }>("/llama/chat", {
        section: "osint",
        messages: [
          {
            role: "system",
            content:
              "You are a structured, ethical OSINT analyst. Organize findings into: Entities, Public-Source Leads, Verification Steps, and Red Flags.",
          },
          {
            role: "user",
            content: `Target / Query: ${targetInput}\n\nCase Notes:\n${caseNotes}`,
          },
        ],
      });
      setAiReport(res.reply);
    } catch (e: any) {
      setAiReport(e.message);
    } finally {
      setLoading(false);
    }
  }

  function handleFile(
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (v: string) => void
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setter(String(reader.result || ""));
    reader.readAsDataURL(file);
  }

  async function runFaceCompare() {
    if (!refImg || !probeImg) return;
    const v1 = await computeImageFingerprint(refImg);
    const v2 = await computeImageFingerprint(probeImg);
    const score = cosineSimilarity(v1, v2);
    setSimScore(Number((score * 100).toFixed(1)));
    setArcfaceResult("Checking InsightFace ArcFace...");
    try {
      const res = await apiPost<any>("/face/arcface", {
        img1DataUrl: refImg,
        img2DataUrl: probeImg,
      });
      if (res.available && res.similarityPercent !== undefined) {
        setArcfaceResult(
          `${res.engine}: ${res.similarityPercent}% (${res.match ? "MATCH" : "NO MATCH"})`
        );
      } else {
        setArcfaceResult(res.error || "Using built-in structural comparison.");
      }
    } catch {
      setArcfaceResult("Using built-in structural comparison.");
    }
  }

  async function saveFaceProfile() {
    if (!refImg || !profileLabel.trim()) return;
    const next = [
      {
        id: crypto.randomUUID(),
        label: profileLabel.trim(),
        image: refImg,
        createdAt: new Date().toISOString(),
      },
      ...profiles,
    ];
    setProfiles(next);
    await apiPost("/store/face_profiles", next);
    setProfileLabel("");
  }

  async function runDomainRecon() {
    if (!reconInput.trim() || reconLoading) return;
    setReconLoading(true);
    setReconError("");
    setReconResult(null);
    try {
      const res = await apiPost<ReconResult>("/osint/recon", {
        target: reconInput.trim(),
        domain: reconInput.trim(),
      });
      setReconResult(res);
    } catch (e: any) {
      setReconError(e?.message || "Recon failed.");
    } finally {
      setReconLoading(false);
    }
  }

  function sendReconToCaseNotes() {
    if (!reconResult) return;
    const lines: string[] = [
      `--- Domain Recon: ${reconResult.domain || reconResult.target || reconInput} ---`,
    ];
    if (reconResult.dns) {
      if (reconResult.dns.A?.length)
        lines.push(`A: ${reconResult.dns.A.join(", ")}`);
      if (reconResult.dns.AAAA?.length)
        lines.push(`AAAA: ${reconResult.dns.AAAA.join(", ")}`);
      if (reconResult.dns.MX?.length) {
        lines.push(
          `MX: ${reconResult.dns.MX.map((m) => (typeof m === "string" ? m : `${m.exchange ?? ""} (${m.priority ?? ""})`)).join(", ")}`
        );
      }
      if (reconResult.dns.TXT?.length) {
        lines.push(
          `TXT: ${reconResult.dns.TXT.map((t) => (Array.isArray(t) ? t.join("") : t)).join(" | ")}`
        );
      }
    }
    const hdrs = reconResult.securityHeaders || reconResult.headers;
    if (hdrs && Object.keys(hdrs).length > 0) {
      lines.push("Security Headers:");
      for (const [k, v] of Object.entries(hdrs)) {
        lines.push(
          `  ${k}: ${v === null || v === undefined ? "missing" : String(v)}`
        );
      }
    }
    const wbUrl = reconResult.waybackUrl || reconResult.wayback?.url;
    if (wbUrl) lines.push(`Wayback Snapshot: ${wbUrl}`);

    const block = lines.join("\n");
    setCaseNotes((prev) =>
      prev.trim() ? `${prev.trim()}\n\n${block}` : block
    );
    if (!targetInput.trim()) {
      setTargetInput(
        reconResult.domain || reconResult.target || reconInput.trim()
      );
    }
  }

  async function saveOsintCase() {
    const label = caseName.trim() || targetInput.trim();
    if (!label) return;
    const entry: OsintCase = {
      id: crypto.randomUUID(),
      name: label,
      target: targetInput,
      notes: caseNotes,
      report: aiReport,
      updatedAt: new Date().toISOString(),
    };
    const next = [entry, ...cases];
    setCases(next);
    setCaseName("");
    await apiPost("/store/osint_cases", next).catch(() => {});
  }

  function loadOsintCase(c: OsintCase) {
    setTargetInput(c.target || "");
    setCaseNotes(c.notes || "");
    setAiReport(c.report || "");
    setCaseName(c.name || "");
  }

  async function deleteOsintCase(id: string) {
    const next = cases.filter((c) => c.id !== id);
    setCases(next);
    await apiPost("/store/osint_cases", next).catch(() => {});
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <button
            className={`btn ${subTab === "osint" ? "btn-primary" : ""}`}
            onClick={() => setSubTab("osint")}
          >
            OSINT Workspace
          </button>
          <button
            className={`btn ${subTab === "face" ? "btn-primary" : ""}`}
            onClick={() => setSubTab("face")}
          >
            <ScanFace size={15} /> Facial Recognition Lab
          </button>
        </div>
      </div>

      {subTab === "osint" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="grid-2">
            <div
              className="card"
              style={{ display: "flex", flexDirection: "column", gap: 10 }}
            >
              <div className="card-title">
                OSINT Investigation & Lead Synthesizer
              </div>
              <input
                className="input"
                placeholder="Target domain, username, organization, or geolocation clue..."
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
              />
              <textarea
                className="textarea"
                style={{ minHeight: 240 }}
                placeholder="Paste public records, WHOIS, EXIF metadata, social handles, or timeline notes..."
                value={caseNotes}
                onChange={(e) => setCaseNotes(e.target.value)}
              />
              <button
                className="btn btn-primary"
                onClick={runOsintAnalysis}
                disabled={loading}
              >
                <Sparkles size={14} />{" "}
                {loading ? "Analyzing..." : "Analyze with Selected OSINT Model"}
              </button>
            </div>

            <div className="card">
              <div className="card-title">Structured OSINT Report</div>
              <div
                style={{
                  whiteSpace: "pre-wrap",
                  lineHeight: 1.6,
                  color: "var(--text-1)",
                  minHeight: 300,
                }}
              >
                {aiReport ||
                  "Run an analysis to generate a structured local OSINT brief."}
              </div>
            </div>
          </div>

          {/* Domain / Target Recon + Saved OSINT Cases */}
          <div className="grid-2" style={{ alignItems: "start" }}>
            {/* Domain / Target Recon */}
            <div
              className="card"
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              <div className="card-title" style={{ margin: 0 }}>
                <Globe size={16} /> Domain / Target Recon
              </div>
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <input
                  className="input"
                  placeholder="Enter domain or URL (e.g. example.com)"
                  value={reconInput}
                  onChange={(e) => setReconInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") runDomainRecon();
                  }}
                />
                <button
                  className="btn btn-primary"
                  onClick={runDomainRecon}
                  disabled={!reconInput.trim() || reconLoading}
                >
                  {reconLoading ? "Running..." : "Run Recon"}
                </button>
              </div>
              {reconError && (
                <div style={{ color: "#f87171", fontSize: 12 }}>
                  {reconError}
                </div>
              )}

              {reconResult && (
                <div
                  style={{ display: "flex", flexDirection: "column", gap: 10 }}
                >
                  {/* DNS Records */}
                  <div
                    style={{
                      background: "#0f172a",
                      border: "1px solid var(--border)",
                      borderRadius: 8,
                      padding: 10,
                      fontSize: 12,
                    }}
                  >
                    <div style={{ fontWeight: 600, marginBottom: 6 }}>
                      DNS Records
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                        color: "var(--text-1)",
                      }}
                    >
                      <div>
                        <strong>A:</strong>{" "}
                        {reconResult.dns?.A?.length
                          ? reconResult.dns.A.join(", ")
                          : "—"}
                      </div>
                      <div>
                        <strong>AAAA:</strong>{" "}
                        {reconResult.dns?.AAAA?.length
                          ? reconResult.dns.AAAA.join(", ")
                          : "—"}
                      </div>
                      <div>
                        <strong>MX:</strong>{" "}
                        {reconResult.dns?.MX?.length
                          ? reconResult.dns.MX.map((m) =>
                              typeof m === "string"
                                ? m
                                : `${m.exchange ?? ""} (${m.priority ?? ""})`
                            ).join(", ")
                          : "—"}
                      </div>
                      <div>
                        <strong>TXT:</strong>{" "}
                        {reconResult.dns?.TXT?.length
                          ? reconResult.dns.TXT.map((t) =>
                              Array.isArray(t) ? t.join("") : t
                            ).join(" | ")
                          : "—"}
                      </div>
                    </div>
                  </div>

                  {/* HTTP Security Headers */}
                  <div
                    style={{
                      background: "#0f172a",
                      border: "1px solid var(--border)",
                      borderRadius: 8,
                      padding: 10,
                      fontSize: 12,
                    }}
                  >
                    <div style={{ fontWeight: 600, marginBottom: 6 }}>
                      HTTP Security Headers
                    </div>
                    {Object.keys(
                      reconResult.securityHeaders || reconResult.headers || {}
                    ).length === 0 ? (
                      <div className="muted">No security headers returned.</div>
                    ) : (
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 4,
                        }}
                      >
                        {Object.entries(
                          reconResult.securityHeaders ||
                            reconResult.headers ||
                            {}
                        ).map(([k, v]) => (
                          <div
                            key={k}
                            className="row"
                            style={{ justifyContent: "space-between" }}
                          >
                            <span style={{ color: "var(--text-2)" }}>{k}</span>
                            <span
                              className={
                                v ? "badge badge-green" : "badge badge-amber"
                              }
                            >
                              {v ? String(v).slice(0, 60) : "Missing"}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Wayback Machine + Send to Case Notes */}
                  <div
                    className="row"
                    style={{ justifyContent: "space-between" }}
                  >
                    {reconResult.waybackUrl || reconResult.wayback?.url ? (
                      <button
                        className="btn"
                        onClick={() =>
                          openExternalUrl(
                            String(
                              reconResult.waybackUrl || reconResult.wayback?.url
                            )
                          )
                        }
                      >
                        <ExternalLink size={13} /> Wayback Machine Snapshot
                      </button>
                    ) : (
                      <span className="muted" style={{ fontSize: 12 }}>
                        No Wayback snapshot found
                      </span>
                    )}

                    <button
                      className="btn btn-primary"
                      onClick={sendReconToCaseNotes}
                    >
                      Send to Case Notes
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Saved OSINT Cases */}
            <div
              className="card"
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              <div className="card-title" style={{ margin: 0 }}>
                <FolderOpen size={16} /> Saved OSINT Cases ({cases.length})
              </div>
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <input
                  className="input"
                  placeholder="Case name (defaults to target)..."
                  value={caseName}
                  onChange={(e) => setCaseName(e.target.value)}
                />
                <button
                  className="btn btn-primary"
                  onClick={saveOsintCase}
                  disabled={!caseName.trim() && !targetInput.trim()}
                >
                  <Save size={13} /> Save Case
                </button>
              </div>

              {cases.length === 0 ? (
                <div className="muted" style={{ fontSize: 12 }}>
                  No saved OSINT cases yet. Save your current target, notes, and
                  AI report above.
                </div>
              ) : (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    maxHeight: 280,
                    overflowY: "auto",
                  }}
                >
                  {cases.map((c) => (
                    <div
                      key={c.id}
                      className="row"
                      style={{
                        justifyContent: "space-between",
                        background: "#0f172a",
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                        padding: "8px 10px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 2,
                          flex: 1,
                        }}
                      >
                        <div style={{ fontWeight: 600, fontSize: 13 }}>
                          {c.name}
                        </div>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {c.target || "No target"} •{" "}
                          {c.updatedAt
                            ? new Date(c.updatedAt).toLocaleString()
                            : ""}
                        </div>
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        <button
                          className="btn"
                          onClick={() => loadOsintCase(c)}
                        >
                          Load
                        </button>
                        <button
                          className="btn btn-danger"
                          onClick={() => deleteOsintCase(c.id)}
                          title="Delete case"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === "face" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="card">
            <div className="card-title">
              <ScanFace size={16} /> Local Facial Recognition & Comparison
            </div>
            <p className="muted" style={{ margin: "0 0 12px", fontSize: 12 }}>
              100% local & private. Computes fast structural similarity in-app
              and pairs with your selected local InsightFace / ArcFace model (
              {faceModel}).
            </p>
            <div className="grid-2">
              <div
                style={{
                  background: "var(--bg-0)",
                  padding: 12,
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                }}
              >
                <div
                  className="row"
                  style={{ justifyContent: "space-between", marginBottom: 8 }}
                >
                  <strong>Reference Image</strong>
                  <label className="btn" style={{ cursor: "pointer" }}>
                    <Upload size={13} /> Load Image
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => handleFile(e, setRefImg)}
                    />
                  </label>
                </div>
                {refImg ? (
                  <img
                    src={refImg}
                    alt="Reference"
                    style={{
                      width: "100%",
                      maxHeight: 240,
                      objectFit: "contain",
                      borderRadius: 8,
                    }}
                  />
                ) : (
                  <div
                    className="muted"
                    style={{
                      height: 180,
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    No reference image loaded
                  </div>
                )}
              </div>

              <div
                style={{
                  background: "var(--bg-0)",
                  padding: 12,
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                }}
              >
                <div
                  className="row"
                  style={{ justifyContent: "space-between", marginBottom: 8 }}
                >
                  <strong>Probe / Comparison Image</strong>
                  <label className="btn" style={{ cursor: "pointer" }}>
                    <Upload size={13} /> Load Image
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => handleFile(e, setProbeImg)}
                    />
                  </label>
                </div>
                {probeImg ? (
                  <img
                    src={probeImg}
                    alt="Probe"
                    style={{
                      width: "100%",
                      maxHeight: 240,
                      objectFit: "contain",
                      borderRadius: 8,
                    }}
                  />
                ) : (
                  <div
                    className="muted"
                    style={{
                      height: 180,
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    No probe image loaded
                  </div>
                )}
              </div>
            </div>

            <div
              className="row"
              style={{ marginTop: 14, justifyContent: "space-between" }}
            >
              <div className="row">
                <button
                  className="btn btn-primary"
                  onClick={runFaceCompare}
                  disabled={!refImg || !probeImg}
                >
                  Compare Faces Locally
                </button>
                {simScore !== null && (
                  <span
                    className={`badge ${simScore > 85 ? "badge-green" : "badge-amber"}`}
                  >
                    Structural Similarity: {simScore}%
                  </span>
                )}
                {arcfaceResult && (
                  <span className="badge badge-blue">{arcfaceResult}</span>
                )}
              </div>
              <div className="row">
                <input
                  className="input"
                  style={{ width: 200 }}
                  placeholder="Save reference label..."
                  value={profileLabel}
                  onChange={(e) => setProfileLabel(e.target.value)}
                />
                <button
                  className="btn"
                  onClick={saveFaceProfile}
                  disabled={!refImg || !profileLabel.trim()}
                >
                  Save Local Profile
                </button>
              </div>
            </div>
          </div>

          {profiles.length > 0 && (
            <div className="card">
              <div className="card-title">
                Saved Local Reference Profiles ({profiles.length})
              </div>
              <div className="row">
                {profiles.map((p) => (
                  <div
                    key={p.id}
                    style={{
                      width: 120,
                      textAlign: "center",
                      background: "var(--bg-0)",
                      padding: 8,
                      borderRadius: 8,
                    }}
                  >
                    <img
                      src={p.image}
                      alt={p.label}
                      style={{
                        width: 100,
                        height: 100,
                        objectFit: "cover",
                        borderRadius: 6,
                      }}
                    />
                    <div
                      style={{ fontSize: 12, marginTop: 4, fontWeight: 600 }}
                    >
                      {p.label}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      <OsintLiveSearchPanel
        onSelectImageForFace={(url) => {
          setProbeImg(url);
          setSubTab("face");
        }}
      />
    </div>
  );
}
