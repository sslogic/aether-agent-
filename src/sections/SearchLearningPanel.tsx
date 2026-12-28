import React, { useEffect, useState } from 'react';
import { Brain, ThumbsUp, ThumbsDown, RefreshCw, RotateCcw, Sparkles } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';

interface SearchLearningStats {
  totalQueries: number;
  successfulQueries: number;
  failedQueries: number;
  cacheHits: number;
  cacheMisses: number;
  cacheHitRate: number;
  topDomains: { domain: string; clicks: number; upvotes: number; downvotes: number; score: number }[];
  topQueries: { query: string; count: number; successes: number; avgResults: number }[];
  recentFeedback: { id: string; query: string; domain: string; signal: string; timestamp: string }[];
}

export function SearchLearningPanel({ onSelectQuery }: { onSelectQuery?: (q: string) => void }) {
  const [stats, setStats] = useState<SearchLearningStats | null>(null);
  const [domainInput, setDomainInput] = useState('');
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setBusy(true);
    try {
      const data = await apiGet<SearchLearningStats>('/search/learning/stats');
      setStats(data);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    refresh().catch(() => {});
  }, []);

  async function sendFeedback(domain: string, signal: 'upvote' | 'downvote') {
    const clean = domain.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0];
    if (!clean) return;
    const res = await apiPost<{ stats: SearchLearningStats }>('/search/learning/feedback', { domain: clean, signal });
    setStats(res.stats);
    setDomainInput('');
  }

  async function resetLearning() {
    if (!window.confirm('Reset all learned search weights and query analytics?')) return;
    const res = await apiPost<{ stats: SearchLearningStats }>('/search/learning/reset', {});
    setStats(res.stats);
  }

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div className="card-title" style={{ margin: 0 }}>
          <Brain size={16} color="#38bdf8" /> Adaptive Search Learning (Odysseus Engine)
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn" onClick={refresh} disabled={busy}>
            <RefreshCw size={13} /> Refresh
          </button>
          <button className="btn btn-danger" onClick={resetLearning}>
            <RotateCcw size={13} /> Reset Learning
          </button>
        </div>
      </div>

      {stats && (
        <>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
            <span className="badge badge-blue">Queries: {stats.totalQueries}</span>
            <span className="badge badge-green">Success: {stats.successfulQueries}</span>
            <span className="badge badge-amber">Cache Hit Rate: {stats.cacheHitRate}% ({stats.cacheHits}/{stats.cacheHits + stats.cacheMisses})</span>
            <span className="muted">Learned Domains: {stats.topDomains.length}</span>
          </div>

          <div className="row" style={{ gap: 6 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="Train domain preference (e.g. arxiv.org, docs.python.org)..."
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
            />
            <button className="btn btn-primary" onClick={() => sendFeedback(domainInput, 'upvote')}>
              <ThumbsUp size={13} /> Boost Domain
            </button>
            <button className="btn btn-danger" onClick={() => sendFeedback(domainInput, 'downvote')}>
              <ThumbsDown size={13} /> Demote Domain
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
            <div style={{ background: 'var(--bg-0)', border: '1px solid var(--border)', borderRadius: 8, padding: 10 }}>
              <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 6 }}>Learned Domain Weights</div>
              {stats.topDomains.length === 0 ? (
                <div className="muted" style={{ fontSize: 12 }}>No domain weights yet. Run searches or boost/demote domains above.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {stats.topDomains.slice(0, 8).map((d) => (
                    <div key={d.domain} className="row" style={{ justifyContent: 'space-between', fontSize: 12 }}>
                      <span>{d.domain}</span>
                      <div className="row" style={{ gap: 4 }}>
                        <span className={`badge ${d.score >= 0 ? 'badge-green' : 'badge-amber'}`}>
                          {d.score >= 0 ? `+${d.score}` : d.score}
                        </span>
                        <button className="btn" style={{ padding: '1px 5px' }} onClick={() => sendFeedback(d.domain, 'upvote')} title="Boost">
                          <ThumbsUp size={11} />
                        </button>
                        <button className="btn" style={{ padding: '1px 5px' }} onClick={() => sendFeedback(d.domain, 'downvote')} title="Demote">
                          <ThumbsDown size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ background: 'var(--bg-0)', border: '1px solid var(--border)', borderRadius: 8, padding: 10 }}>
              <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 6 }}>
                <Sparkles size={12} /> Learned Query Patterns
              </div>
              {stats.topQueries.length === 0 ? (
                <div className="muted" style={{ fontSize: 12 }}>No search queries recorded yet.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {stats.topQueries.slice(0, 8).map((q) => (
                    <div key={q.query} className="row" style={{ justifyContent: 'space-between', fontSize: 12 }}>
                      <span
                        style={{ cursor: onSelectQuery ? 'pointer' : 'default', color: onSelectQuery ? '#38bdf8' : 'inherit' }}
                        onClick={() => onSelectQuery?.(q.query)}
                      >
                        {q.query}
                      </span>
                      <span className="muted">{q.count}x · ~{q.avgResults} res</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
