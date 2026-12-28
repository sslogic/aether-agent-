import { useEffect, useState } from "react";
import { apiGet, apiPost, openExternalUrl } from "../lib/api";
import { Database, ExternalLink, Globe, Search } from "lucide-react";

interface SearchResource {
  id: string;
  name: string;
  protocol: string;
  urlTemplate?: string;
  host?: string;
  enabled: boolean;
  builtin?: boolean;
  discoveredFrom?: string;
}

export function OsintLiveSearchPanel({
  onSelectImageForFace,
}: {
  onSelectImageForFace?: (url: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [maxHops, setMaxHops] = useState(4);
  const [maxPages, setMaxPages] = useState(15);
  const [busy, setBusy] = useState(false);
  const [resources, setResources] = useState<SearchResource[]>([]);
  const [showResources, setShowResources] = useState(false);
  const [crawlResult, setCrawlResult] = useState<any>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiGet<{ resources: SearchResource[] }>("/osint/resources")
      .then((d) => setResources(d.resources || []))
      .catch(() => {});
  }, []);

  async function runCrawl() {
    if (!query.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await apiPost<any>("/osint/crawl", {
        query: query.trim(),
        maxHops,
        maxPages,
      });
      setCrawlResult(res);
      const updated = await apiGet<{ resources: SearchResource[] }>(
        "/osint/resources"
      );
      setResources(updated.resources || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div
        className="row"
        style={{
          justifyContent: "space-between",
          marginBottom: 10,
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <div className="card-title" style={{ margin: 0 }}>
          <Globe size={16} /> Self-Learning Web, Facebook Public, Gopher &amp;
          Archie Search
        </div>
        <button className="btn" onClick={() => setShowResources((v) => !v)}>
          <Database size={14} /> Search Resource DB ({resources.length} sources)
        </button>
      </div>

      <div
        className="row"
        style={{ gap: 8, flexWrap: "wrap", marginBottom: 10 }}
      >
        <input
          className="input"
          style={{ flex: 1, minWidth: 240 }}
          placeholder="Search a name, handle, domain, or topic across Web, Facebook public index, Gopher & Archie..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && runCrawl()}
        />
        <label className="muted" style={{ fontSize: 12 }}>
          Hops:
          <input
            className="input"
            type="number"
            min={1}
            max={8}
            value={maxHops}
            onChange={(e) => setMaxHops(Number(e.target.value) || 4)}
            style={{ width: 58, marginLeft: 4 }}
          />
        </label>
        <label className="muted" style={{ fontSize: 12 }}>
          Max Pages:
          <input
            className="input"
            type="number"
            min={1}
            max={50}
            value={maxPages}
            onChange={(e) => setMaxPages(Number(e.target.value) || 15)}
            style={{ width: 64, marginLeft: 4 }}
          />
        </label>
        <button className="btn btn-primary" onClick={runCrawl} disabled={busy}>
          <Search size={14} /> {busy ? "Crawling Leads..." : "Run Live Search"}
        </button>
      </div>

      {error && <p style={{ color: "#f87171", fontSize: 12 }}>{error}</p>}

      {showResources && (
        <div
          style={{
            background: "var(--bg-0)",
            borderRadius: 8,
            padding: 10,
            marginBottom: 12,
            maxHeight: 200,
            overflowY: "auto",
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
            Active Search Resources (pre-seeded + auto-learned from previous
            searches):
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {resources.map((r) => (
              <span
                key={r.id}
                className={`badge ${r.builtin ? "badge-blue" : "badge-green"}`}
                title={r.urlTemplate || r.host}
              >
                {r.name} ({r.protocol})
              </span>
            ))}
          </div>
        </div>
      )}

      {crawlResult && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <span className="badge badge-blue">
              Pages Fetched: {crawlResult.pagesFetched}
            </span>
            <span className="badge badge-green">
              Findings: {crawlResult.findings?.length || 0}
            </span>
            <span className="badge badge-amber">
              Images Found: {crawlResult.discoveredImages?.length || 0}
            </span>
            {crawlResult.newlyLearnedResources?.length > 0 && (
              <span className="badge badge-green">
                +{crawlResult.newlyLearnedResources.length} New Search Resources
                Learned!
              </span>
            )}
          </div>

          {crawlResult.discoveredImages?.length > 0 && (
            <div>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                Discovered Public Images:
              </div>
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                {crawlResult.discoveredImages
                  .slice(0, 12)
                  .map((img: any, idx: number) => (
                    <div
                      key={idx}
                      style={{
                        width: 110,
                        background: "var(--bg-0)",
                        padding: 6,
                        borderRadius: 6,
                        textAlign: "center",
                      }}
                    >
                      <img
                        src={img.url}
                        alt=""
                        style={{
                          width: 96,
                          height: 76,
                          objectFit: "cover",
                          borderRadius: 4,
                        }}
                      />
                      {onSelectImageForFace && (
                        <button
                          className="btn"
                          style={{
                            padding: "2px 6px",
                            fontSize: 10,
                            marginTop: 4,
                            width: "100%",
                          }}
                          onClick={() => onSelectImageForFace(img.url)}
                        >
                          Use for Face Match
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div
            style={{
              maxHeight: 240,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            {(crawlResult.findings || [])
              .slice(0, 20)
              .map((f: any, i: number) => (
                <div
                  key={i}
                  style={{
                    padding: 8,
                    background: "var(--bg-0)",
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                >
                  <div
                    className="row"
                    style={{ justifyContent: "space-between", gap: 8 }}
                  >
                    {f.url ? (
                      <a
                        href={f.url}
                        onClick={(e) => {
                          e.preventDefault();
                          openExternalUrl(f.url);
                        }}
                        style={{
                          color: "var(--accent)",
                          fontWeight: 600,
                          textDecoration: "none",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          cursor: "pointer",
                        }}
                        title={`Open ${f.url}`}
                      >
                        {f.title || f.url} <ExternalLink size={12} />
                      </a>
                    ) : (
                      <strong>{f.title}</strong>
                    )}
                    <span className="badge">
                      {f.source}
                      {f.hop !== undefined ? ` (hop ${f.hop})` : ""}
                    </span>
                  </div>
                  {f.url && (
                    <a
                      href={f.url}
                      onClick={(e) => {
                        e.preventDefault();
                        openExternalUrl(f.url);
                      }}
                      className="muted"
                      style={{
                        fontSize: 11,
                        wordBreak: "break-all",
                        textDecoration: "underline",
                        display: "inline-block",
                        cursor: "pointer",
                      }}
                    >
                      {f.url}
                    </a>
                  )}
                  {f.snippet && (
                    <div style={{ marginTop: 4, color: "#cbd5e1" }}>
                      {f.snippet}
                    </div>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
