import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BookOpen,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Layers,
  ListPlus,
  MessageSquare,
  Play,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { apiGet, apiPost, openExternalUrl } from "../lib/api";
import { SectionModelMap } from "./ModelsAndHardware";
import { SearchLearningPanel } from "./SearchLearningPanel";

const API_BASE = "http://127.0.0.1:3141/api";

type ResearchFormat =
  "auto" | "general" | "product" | "comparison" | "howto" | "factcheck";
type SearchProvider = "duckduckgo" | "searxng" | "brave" | "tavily";

interface QueueItem {
  id: string;
  question: string;
  rounds: number;
  format: ResearchFormat;
  provider: SearchProvider;
}

interface TraceStep {
  timestamp?: string;
  phase?: string;
  message?: string;
  detail?: string;
  round?: number;
}

interface ActiveResearchJob {
  id: string;
  question: string;
  status?: string;
  phase?: string;
  round?: number;
  currentRound?: number;
  totalRounds?: number;
  maxRounds?: number;
  startedAt?: string | number;
  elapsedSeconds?: number;
  sourcesCount?: number;
  sources?: Array<{ title?: string; url: string; snippet?: string }>;
  trace?: Array<string | TraceStep>;
  steps?: Array<string | TraceStep>;
  format?: string;
  provider?: string;
  error?: string;
}

interface ResearchSource {
  title?: string;
  url: string;
  domain?: string;
  snippet?: string;
}

export interface ResearchReport {
  id: string;
  question: string;
  title?: string;
  category?: string;
  format?: string;
  provider?: string;
  markdown?: string;
  content?: string;
  summary?: string;
  sources?: ResearchSource[];
  createdAt?: string;
  completedAt?: string;
  rounds?: number;
  elapsedSeconds?: number;
}

function normalizeActiveJobs(data: any): ActiveResearchJob[] {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.jobs)) return data.jobs;
  if (Array.isArray(data?.active)) return data.active;
  return [];
}

function normalizeReports(data: any): ResearchReport[] {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.reports)) return data.reports;
  return [];
}

function getJobElapsed(job: ActiveResearchJob, nowMs: number): number {
  if (typeof job.elapsedSeconds === "number")
    return Math.max(0, Math.round(job.elapsedSeconds));
  if (job.startedAt) {
    const startMs =
      typeof job.startedAt === "number"
        ? job.startedAt
        : Date.parse(job.startedAt);
    if (!Number.isNaN(startMs))
      return Math.max(0, Math.round((nowMs - startMs) / 1000));
  }
  return 0;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function DeepResearchSection({
  sectionModels,
  onSpinoffToChat,
}: {
  sectionModels: SectionModelMap;
  onSpinoffToChat?: (report: any) => void;
}) {
  const [subTab, setSubTab] = useState<
    "compose" | "active" | "history" | "learning"
  >("compose");
  const researchModel =
    sectionModels.research?.model ||
    sectionModels.chat?.model ||
    "Qwen2.5-14B-Instruct-Q4_K_M";

  // Compose state
  const [question, setQuestion] = useState("");
  const [rounds, setRounds] = useState<number>(3);
  const [format, setFormat] = useState<ResearchFormat>("auto");
  const [provider, setProvider] = useState<SearchProvider>("duckduckgo");
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  // Active jobs state
  const [activeJobs, setActiveJobs] = useState<ActiveResearchJob[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const eventSourcesRef = useRef<Map<string, EventSource>>(new Map());

  // History state
  const [reports, setReports] = useState<ResearchReport[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [searchFilter, setSearchFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [selectedReport, setSelectedReport] = useState<ResearchReport | null>(
    null
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadActive = useCallback(async () => {
    try {
      const data = await apiGet<any>("/research/active");
      setActiveJobs(normalizeActiveJobs(data));
    } catch {
      // ignore transient polling errors
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const data = await apiGet<any>("/research/reports");
      setReports(normalizeReports(data));
    } catch {
      try {
        const fallback = await apiGet<any>("/store/research_reports");
        setReports(normalizeReports(fallback));
      } catch {
        setReports([]);
      }
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    loadActive();
    loadHistory();
  }, [loadActive, loadHistory]);

  // Poll active jobs every 2s when on Active tab or when jobs are running
  useEffect(() => {
    if (subTab !== "active" && activeJobs.length === 0) return;
    const pollTimer = window.setInterval(() => {
      loadActive();
    }, 2000);
    const tickTimer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(pollTimer);
      window.clearInterval(tickTimer);
    };
  }, [subTab, activeJobs.length, loadActive]);

  // Subscribe to SSE stream for each active job with automatic polling fallback
  useEffect(() => {
    const activeIds = new Set(activeJobs.map((j) => j.id));
    const map = eventSourcesRef.current;

    // Close streams for jobs no longer active
    for (const [id, es] of map.entries()) {
      if (!activeIds.has(id)) {
        es.close();
        map.delete(id);
      }
    }

    // Open streams for new active jobs
    for (const job of activeJobs) {
      if (!job.id || map.has(job.id)) continue;
      try {
        const es = new EventSource(
          `${API_BASE}/research/stream/${encodeURIComponent(job.id)}`
        );
        es.onmessage = (evt) => {
          try {
            const payload = JSON.parse(evt.data);
            setActiveJobs((prev) =>
              prev.map((item) => {
                if (item.id !== job.id) return item;
                const nextTrace =
                  payload.trace ||
                  payload.steps ||
                  item.trace ||
                  item.steps ||
                  [];
                const mergedTrace =
                  payload.step || payload.message
                    ? [
                        ...nextTrace,
                        payload.step || {
                          phase: payload.phase,
                          message: payload.message,
                        },
                      ]
                    : nextTrace;
                return {
                  ...item,
                  ...payload,
                  trace: mergedTrace,
                };
              })
            );
            if (
              payload.status === "completed" ||
              payload.status === "done" ||
              payload.status === "cancelled" ||
              payload.status === "failed"
            ) {
              es.close();
              map.delete(job.id);
              loadActive();
              loadHistory();
            }
          } catch {
            // ignore non-JSON keepalive frames
          }
        };
        es.onerror = () => {
          // Automatic fallback to 2s polling
          es.close();
          map.delete(job.id);
        };
        map.set(job.id, es);
      } catch {
        // EventSource unavailable; polling handles updates
      }
    }
  }, [activeJobs, loadActive, loadHistory]);

  useEffect(() => {
    return () => {
      for (const es of eventSourcesRef.current.values()) {
        es.close();
      }
      eventSourcesRef.current.clear();
    };
  }, []);

  async function startResearchJob(item: {
    question: string;
    rounds: number;
    format: ResearchFormat;
    provider: SearchProvider;
  }) {
    const res = await apiPost<any>("/research/start", {
      question: item.question,
      rounds: item.rounds,
      maxRounds: item.rounds,
      format: item.format,
      provider: item.provider,
      model: researchModel,
    });
    return res;
  }

  async function handleStartResearch() {
    if (!question.trim() || submitting) return;
    setSubmitting(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      await startResearchJob({
        question: question.trim(),
        rounds,
        format,
        provider,
      });
      setQuestion("");
      setStatusMessage("Deep research started.");
      await loadActive();
      setSubTab("active");
    } catch (e: any) {
      setErrorMessage(e?.message || "Failed to start research.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleAddToQueue() {
    if (!question.trim()) return;
    setQueue((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        question: question.trim(),
        rounds,
        format,
        provider,
      },
    ]);
    setQuestion("");
    setStatusMessage("Added to research queue.");
  }

  function removeFromQueue(id: string) {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  }

  async function runQueue(mode: "sequential" | "parallel") {
    if (!queue.length || submitting) return;
    setSubmitting(true);
    setErrorMessage("");
    const items = [...queue];
    setQueue([]);
    setSubTab("active");
    try {
      if (mode === "parallel") {
        await Promise.all(items.map((item) => startResearchJob(item)));
      } else {
        for (const item of items) {
          await startResearchJob(item);
        }
      }
      setStatusMessage(
        `Started ${items.length} queued research job(s) (${mode}).`
      );
      await loadActive();
    } catch (e: any) {
      setErrorMessage(e?.message || "Failed to run queue.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelJob(id: string) {
    try {
      await apiPost(`/research/cancel/${encodeURIComponent(id)}`, {});
      const es = eventSourcesRef.current.get(id);
      if (es) {
        es.close();
        eventSourcesRef.current.delete(id);
      }
      await loadActive();
    } catch (e: any) {
      setErrorMessage(e?.message || "Failed to cancel research job.");
    }
  }

  async function handleDeleteReport(id: string) {
    try {
      await apiPost(`/research/delete/${encodeURIComponent(id)}`, {});
      setReports((prev) => prev.filter((r) => r.id !== id));
      if (selectedReport?.id === id) setSelectedReport(null);
    } catch (e: any) {
      setErrorMessage(e?.message || "Failed to delete report.");
    }
  }

  async function handleCopyMarkdown(report: ResearchReport) {
    const md = report.markdown || report.content || "";
    try {
      await navigator.clipboard.writeText(md);
      setCopiedId(report.id);
      window.setTimeout(
        () => setCopiedId((cur) => (cur === report.id ? null : cur)),
        1800
      );
    } catch {
      // ignore clipboard errors
    }
  }

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const r of reports) {
      const cat = (r.category || r.format || "general").toLowerCase();
      set.add(cat);
    }
    return ["all", ...Array.from(set).sort()];
  }, [reports]);

  const filteredReports = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return reports.filter((r) => {
      const cat = (r.category || r.format || "general").toLowerCase();
      if (categoryFilter !== "all" && cat !== categoryFilter) return false;
      if (!q) return true;
      return (
        (r.title || "").toLowerCase().includes(q) ||
        (r.question || "").toLowerCase().includes(q) ||
        (r.summary || "").toLowerCase().includes(q) ||
        (r.markdown || r.content || "").toLowerCase().includes(q)
      );
    });
  }, [reports, searchFilter, categoryFilter]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Header & Sub-tabs */}
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <button
            className={`btn ${subTab === "compose" ? "btn-primary" : ""}`}
            onClick={() => setSubTab("compose")}
          >
            <Sparkles size={14} /> Compose
          </button>
          <button
            className={`btn ${subTab === "active" ? "btn-primary" : ""}`}
            onClick={() => {
              setSubTab("active");
              loadActive();
            }}
          >
            <Clock size={14} /> Active ({activeJobs.length})
          </button>
          <button
            className={`btn ${subTab === "history" ? "btn-primary" : ""}`}
            onClick={() => {
              setSubTab("history");
              loadHistory();
            }}
          >
            <BookOpen size={14} /> History ({reports.length})
          </button>
          <button
            className={`btn ${subTab === "learning" ? "btn-primary" : ""}`}
            onClick={() => setSubTab("learning")}
          >
            <Sparkles size={14} /> Search Learning
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          className="badge badge-green"
          style={{ alignSelf: "flex-start", padding: "4px 10px" }}
        >
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div
          className="badge"
          style={{
            alignSelf: "flex-start",
            padding: "4px 10px",
            background: "rgba(248, 113, 113, 0.15)",
            borderColor: "rgba(248, 113, 113, 0.4)",
            color: "#f87171",
          }}
        >
          {errorMessage}
        </div>
      )}

      {/* COMPOSE TAB */}
      {subTab === "compose" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div
            className="card"
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className="card-title">
              <Search size={16} /> Deep Research Composer
            </div>
            <textarea
              className="textarea"
              style={{ minHeight: 140 }}
              placeholder="Enter a deep research question, topic, or claim to investigate... (Ctrl+Enter to start)"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  handleStartResearch();
                }
              }}
            />

            <div
              className="row"
              style={{
                justifyContent: "space-between",
                alignItems: "flex-end",
              }}
            >
              <div className="row" style={{ gap: 12 }}>
                <div
                  style={{ display: "flex", flexDirection: "column", gap: 4 }}
                >
                  <label className="muted" style={{ fontSize: 11 }}>
                    Rounds (1–6)
                  </label>
                  <select
                    className="select"
                    style={{ width: 95 }}
                    value={rounds}
                    onChange={(e) => setRounds(Number(e.target.value))}
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n} {n === 1 ? "Round" : "Rounds"}
                      </option>
                    ))}
                  </select>
                </div>

                <div
                  style={{ display: "flex", flexDirection: "column", gap: 4 }}
                >
                  <label className="muted" style={{ fontSize: 11 }}>
                    Format
                  </label>
                  <select
                    className="select"
                    style={{ width: 145 }}
                    value={format}
                    onChange={(e) =>
                      setFormat(e.target.value as ResearchFormat)
                    }
                  >
                    <option value="auto">Auto</option>
                    <option value="general">General</option>
                    <option value="product">Product</option>
                    <option value="comparison">Comparison</option>
                    <option value="howto">How-To</option>
                    <option value="factcheck">Fact-Check</option>
                  </select>
                </div>

                <div
                  style={{ display: "flex", flexDirection: "column", gap: 4 }}
                >
                  <label className="muted" style={{ fontSize: 11 }}>
                    Search Provider
                  </label>
                  <select
                    className="select"
                    style={{ width: 150 }}
                    value={provider}
                    onChange={(e) =>
                      setProvider(e.target.value as SearchProvider)
                    }
                  >
                    <option value="duckduckgo">DuckDuckGo</option>
                    <option value="searxng">SearXNG</option>
                    <option value="brave">Brave</option>
                    <option value="tavily">Tavily</option>
                  </select>
                </div>
              </div>

              <div className="row">
                <button
                  className="btn"
                  onClick={handleAddToQueue}
                  disabled={!question.trim()}
                >
                  <ListPlus size={14} /> + Add to Queue
                </button>
                <button
                  className="btn btn-primary"
                  onClick={handleStartResearch}
                  disabled={!question.trim() || submitting}
                >
                  <Play size={14} />{" "}
                  {submitting ? "Starting..." : "Start Research"}
                </button>
              </div>
            </div>
          </div>

          {/* Queue Card */}
          <div
            className="card"
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className="row" style={{ justifyContent: "space-between" }}>
              <div className="card-title" style={{ margin: 0 }}>
                <Layers size={16} /> Research Queue ({queue.length})
              </div>
              <div className="row">
                <button
                  className="btn"
                  onClick={() => runQueue("sequential")}
                  disabled={queue.length === 0 || submitting}
                >
                  <Play size={13} /> Run Queue (Sequential)
                </button>
                <button
                  className="btn btn-primary"
                  onClick={() => runQueue("parallel")}
                  disabled={queue.length === 0 || submitting}
                >
                  <Layers size={13} /> Run Queue (Parallel)
                </button>
              </div>
            </div>

            {queue.length === 0 ? (
              <div className="muted" style={{ fontSize: 12 }}>
                No queued questions. Add multiple research prompts above to run
                them sequentially or in parallel.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {queue.map((item, idx) => (
                  <div
                    key={item.id}
                    className="row"
                    style={{
                      justifyContent: "space-between",
                      background: "#0f172a",
                      border: "1px solid var(--border)",
                      borderRadius: 8,
                      padding: "10px 12px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                        flex: 1,
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: 13 }}>
                        {idx + 1}. {item.question}
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        <span className="badge badge-blue">
                          {item.rounds} rounds
                        </span>
                        <span className="badge">{item.format}</span>
                        <span className="badge">{item.provider}</span>
                      </div>
                    </div>
                    <button
                      className="btn btn-danger"
                      onClick={() => removeFromQueue(item.id)}
                      title="Remove from queue"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ACTIVE TAB */}
      {subTab === "active" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="muted" style={{ fontSize: 12 }}>
              Live SSE stream with automatic 2s polling fallback.
            </span>
            <button className="btn" onClick={loadActive}>
              <RefreshCw size={13} /> Refresh
            </button>
          </div>

          {activeJobs.length === 0 ? (
            <div
              className="card muted"
              style={{ textAlign: "center", padding: 32 }}
            >
              No active deep research jobs right now. Start one from the Compose
              tab.
            </div>
          ) : (
            activeJobs.map((job) => {
              const curRound = job.currentRound ?? job.round ?? 0;
              const maxRounds = job.totalRounds ?? job.maxRounds ?? 3;
              const pct =
                maxRounds > 0
                  ? Math.min(100, Math.round((curRound / maxRounds) * 100))
                  : 0;
              const elapsed = getJobElapsed(job, nowMs);
              const sourcesCount = job.sourcesCount ?? job.sources?.length ?? 0;
              const traceList = job.trace || job.steps || [];

              return (
                <div
                  key={job.id}
                  className="card"
                  style={{ display: "flex", flexDirection: "column", gap: 12 }}
                >
                  <div
                    className="row"
                    style={{ justifyContent: "space-between" }}
                  >
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: 15 }}>
                        {job.question}
                      </div>
                      <div className="row" style={{ gap: 8 }}>
                        <span className="badge badge-blue">
                          {job.phase || job.status || "Running"}
                        </span>
                        <span className="badge">
                          Round {curRound} / {maxRounds}
                        </span>
                        <span className="badge badge-amber">
                          <Clock size={11} /> {formatDuration(elapsed)}
                        </span>
                        <span className="badge badge-green">
                          Sources: {sourcesCount}
                        </span>
                      </div>
                    </div>

                    <button
                      className="btn btn-danger"
                      onClick={() => handleCancelJob(job.id)}
                    >
                      <Square size={13} /> Cancel
                    </button>
                  </div>

                  {/* Progress bar */}
                  <div
                    style={{
                      width: "100%",
                      height: 8,
                      borderRadius: 999,
                      background: "#0f172a",
                      border: "1px solid var(--border)",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        width: `${Math.max(pct, 6)}%`,
                        height: "100%",
                        background: "linear-gradient(90deg, #38bdf8, #818cf8)",
                        transition: "width 0.3s ease",
                      }}
                    />
                  </div>

                  {/* Live trace steps */}
                  <div className="log-box" style={{ maxHeight: 200 }}>
                    {traceList.length === 0
                      ? "Waiting for research trace events..."
                      : traceList.map((step, i) => {
                          if (typeof step === "string") {
                            return <div key={i}>• {step}</div>;
                          }
                          return (
                            <div key={i}>
                              {step.phase ? `[${step.phase}] ` : ""}
                              {step.message ||
                                step.detail ||
                                JSON.stringify(step)}
                            </div>
                          );
                        })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* HISTORY TAB */}
      {subTab === "history" && (
        <div className="grid-2" style={{ alignItems: "start" }}>
          {/* Left: Report list */}
          <div
            className="card"
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className="row" style={{ justifyContent: "space-between" }}>
              <div className="card-title" style={{ margin: 0 }}>
                <BookOpen size={16} /> Saved Reports ({filteredReports.length})
              </div>
              <button
                className="btn"
                onClick={loadHistory}
                disabled={historyLoading}
              >
                <RefreshCw size={13} />{" "}
                {historyLoading ? "Loading..." : "Refresh"}
              </button>
            </div>

            <input
              className="input"
              placeholder="Search reports by title, question, or content..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
            />

            <div className="row" style={{ gap: 6 }}>
              {categories.map((cat) => (
                <button
                  key={cat}
                  className={`btn ${categoryFilter === cat ? "btn-primary" : ""}`}
                  style={{
                    padding: "4px 10px",
                    fontSize: 12,
                    textTransform: "capitalize",
                  }}
                  onClick={() => setCategoryFilter(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 8,
                maxHeight: 540,
                overflowY: "auto",
              }}
            >
              {filteredReports.length === 0 ? (
                <div className="muted" style={{ fontSize: 12, padding: 12 }}>
                  No matching research reports found.
                </div>
              ) : (
                filteredReports.map((report) => {
                  const isSelected = selectedReport?.id === report.id;
                  return (
                    <div
                      key={report.id}
                      onClick={() => setSelectedReport(report)}
                      style={{
                        cursor: "pointer",
                        padding: 12,
                        borderRadius: 8,
                        background: isSelected
                          ? "rgba(56, 189, 248, 0.12)"
                          : "#0f172a",
                        border: `1px solid ${isSelected ? "#38bdf8" : "var(--border)"}`,
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: 13 }}>
                        {report.title || report.question}
                      </div>
                      <div
                        className="row"
                        style={{ justifyContent: "space-between" }}
                      >
                        <div className="row" style={{ gap: 6 }}>
                          <span className="badge badge-blue">
                            {report.category || report.format || "general"}
                          </span>
                          {report.sources && (
                            <span className="badge">
                              {report.sources.length} sources
                            </span>
                          )}
                        </div>
                        <span className="muted" style={{ fontSize: 11 }}>
                          {report.createdAt
                            ? new Date(report.createdAt).toLocaleString()
                            : ""}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Full Markdown Report Viewer */}
          <div
            className="card"
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            {!selectedReport ? (
              <div
                className="muted"
                style={{
                  minHeight: 360,
                  display: "grid",
                  placeItems: "center",
                }}
              >
                Select a research report to view its full Markdown brief and
                citations.
              </div>
            ) : (
              <>
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div className="card-title" style={{ marginBottom: 4 }}>
                      {selectedReport.title || selectedReport.question}
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <span className="badge badge-blue">
                        {selectedReport.category ||
                          selectedReport.format ||
                          "general"}
                      </span>
                      {selectedReport.provider && (
                        <span className="badge">{selectedReport.provider}</span>
                      )}
                      {selectedReport.createdAt && (
                        <span className="muted" style={{ fontSize: 11 }}>
                          {new Date(selectedReport.createdAt).toLocaleString()}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="row" style={{ gap: 6 }}>
                    <button
                      className="btn"
                      onClick={() => handleCopyMarkdown(selectedReport)}
                    >
                      {copiedId === selectedReport.id ? (
                        <Check size={13} />
                      ) : (
                        <Copy size={13} />
                      )}
                      {copiedId === selectedReport.id
                        ? "Copied"
                        : "Copy Markdown"}
                    </button>
                    {onSpinoffToChat && (
                      <button
                        className="btn btn-primary"
                        onClick={() => onSpinoffToChat(selectedReport)}
                      >
                        <MessageSquare size={13} /> Discuss in Chat
                      </button>
                    )}
                    <button
                      className="btn btn-danger"
                      onClick={() => handleDeleteReport(selectedReport.id)}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    background: "#0f172a",
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    padding: 16,
                    whiteSpace: "pre-wrap",
                    lineHeight: 1.65,
                    maxHeight: 420,
                    overflowY: "auto",
                    color: "var(--text-1)",
                  }}
                >
                  {selectedReport.markdown ||
                    selectedReport.content ||
                    selectedReport.summary ||
                    "No report body available."}
                </div>

                {selectedReport.sources &&
                  selectedReport.sources.length > 0 && (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: 13 }}>
                        Source Citations ({selectedReport.sources.length})
                      </div>
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 6,
                          maxHeight: 180,
                          overflowY: "auto",
                        }}
                      >
                        {selectedReport.sources.map((src, idx) => (
                          <div
                            key={`${src.url}-${idx}`}
                            className="row"
                            style={{
                              justifyContent: "space-between",
                              background: "#0f172a",
                              border: "1px solid var(--border)",
                              borderRadius: 6,
                              padding: "6px 10px",
                            }}
                          >
                            <button
                              onClick={() => openExternalUrl(src.url)}
                              style={{
                                background: "none",
                                border: "none",
                                color: "#38bdf8",
                                cursor: "pointer",
                                textAlign: "left",
                                padding: 0,
                                fontSize: 12,
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                              }}
                            >
                              <ExternalLink size={12} />
                              <span>
                                [{idx + 1}] {src.title || src.url}
                              </span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
              </>
            )}
          </div>
        </div>
      )}

      {subTab === "learning" && (
        <SearchLearningPanel
          onSelectQuery={(q) => {
            setQuestion(q);
            setSubTab("compose");
          }}
        />
      )}
    </div>
  );
}
