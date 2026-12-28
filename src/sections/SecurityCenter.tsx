import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Globe,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';

type PolicyMode = 'plan' | 'ask' | 'auto' | 'yolo';

interface SecurityPolicy {
  mode: PolicyMode;
  expiresAt?: string | number | null;
  blockPrivateUrls?: boolean;
  ssrfGuard?: boolean;
  promptInjectionGuard?: boolean;
}

interface UrlCheckResult {
  allowed: boolean;
  reason?: string;
  resolvedIps?: string[];
  ips?: string[];
  hostname?: string;
}

interface PromptScanFinding {
  rule?: string;
  pattern?: string;
  severity?: string;
  match?: string;
  description?: string;
}

interface PromptScanResult {
  riskLevel?: string;
  risk?: string;
  safe?: boolean;
  score?: number;
  findings?: Array<string | PromptScanFinding>;
}

interface AuditEntry {
  id?: string;
  timestamp?: string;
  time?: string;
  severity?: string;
  level?: string;
  category?: string;
  action?: string;
  detail?: string;
  message?: string;
}

const WIPEABLE_COLLECTIONS = [
  { key: 'osint_cases', label: 'OSINT Cases' },
  { key: 'research_reports', label: 'Research Reports' },
  { key: 'security_audit', label: 'Security Audit Log' },
  { key: 'brainstorm_notes', label: 'Brainstorm Notes' },
  { key: 'journal', label: 'Journal Entries' },
];

const DURATION_OPTIONS = [
  { label: '30m', minutes: 30 },
  { label: '1h', minutes: 60 },
  { label: '2h', minutes: 120 },
  { label: '4h', minutes: 240 },
];

function formatCountdown(expiresAt?: string | number | null, nowMs?: number): string {
  if (!expiresAt) return '';
  const target = typeof expiresAt === 'number' ? expiresAt : Date.parse(expiresAt);
  if (Number.isNaN(target)) return '';
  const diffSec = Math.max(0, Math.floor((target - (nowMs ?? Date.now())) / 1000));
  if (diffSec === 0) return 'Expired';
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

function severityBadgeClass(sev?: string): string {
  const s = (sev || '').toLowerCase();
  if (s === 'high' || s === 'critical' || s === 'error' || s === 'block' || s === 'blocked') {
    return 'badge';
  }
  if (s === 'medium' || s === 'warn' || s === 'warning') return 'badge badge-amber';
  if (s === 'low' || s === 'safe' || s === 'ok' || s === 'allow' || s === 'allowed') return 'badge badge-green';
  return 'badge badge-blue';
}

export function SecurityCenterSection() {
  // 1. Execution Policy
  const [policy, setPolicy] = useState<SecurityPolicy>({
    mode: 'ask',
    expiresAt: null,
    blockPrivateUrls: true,
    promptInjectionGuard: true,
  });
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [policySaving, setPolicySaving] = useState(false);
  const [policyStatus, setPolicyStatus] = useState('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // 2. URL & Prompt Tester
  const [testUrl, setTestUrl] = useState('');
  const [urlChecking, setUrlChecking] = useState(false);
  const [urlResult, setUrlResult] = useState<UrlCheckResult | null>(null);
  const [urlError, setUrlError] = useState('');

  const [testPrompt, setTestPrompt] = useState('');
  const [promptScanning, setPromptScanning] = useState(false);
  const [promptResult, setPromptResult] = useState<PromptScanResult | null>(null);
  const [promptError, setPromptError] = useState('');

  // 3. Audit Log
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  // 4. Danger Zone — Selective Wipe
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [confirmWipeText, setConfirmWipeText] = useState('');
  const [wiping, setWiping] = useState(false);
  const [wipeStatus, setWipeStatus] = useState('');

  const loadPolicy = useCallback(async () => {
    try {
      const data = await apiGet<any>('/security/policy');
      setPolicy({
        mode: (data.mode || 'ask') as PolicyMode,
        expiresAt: data.expiresAt ?? null,
        blockPrivateUrls: data.blockPrivateUrls ?? data.ssrfGuard ?? true,
        promptInjectionGuard: data.promptInjectionGuard ?? true,
      });
    } catch {
      // keep default state
    }
  }, []);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      const data = await apiGet<any>('/security/audit');
      const list = Array.isArray(data) ? data : Array.isArray(data?.entries) ? data.entries : Array.isArray(data?.logs) ? data.logs : [];
      setAuditEntries(list);
    } catch {
      setAuditEntries([]);
    } finally {
      setAuditLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPolicy();
    loadAudit();
  }, [loadPolicy, loadAudit]);

  useEffect(() => {
    if (!policy.expiresAt) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [policy.expiresAt]);

  async function updatePolicy(patch: Partial<SecurityPolicy> & { durationMinutes?: number }) {
    setPolicySaving(true);
    setPolicyStatus('');
    try {
      const nextMode = patch.mode ?? policy.mode;
      const nextBlockPrivate = patch.blockPrivateUrls ?? policy.blockPrivateUrls ?? true;
      const nextPromptGuard = patch.promptInjectionGuard ?? policy.promptInjectionGuard ?? true;
      const payload: Record<string, unknown> = {
        mode: nextMode,
        blockPrivateUrls: nextBlockPrivate,
        ssrfGuard: nextBlockPrivate,
        promptInjectionGuard: nextPromptGuard,
      };
      if (nextMode === 'auto' || nextMode === 'yolo') {
        payload.durationMinutes = patch.durationMinutes ?? durationMinutes;
      }
      const res = await apiPost<any>('/security/policy', payload);
      setPolicy({
        mode: (res.mode || nextMode) as PolicyMode,
        expiresAt: res.expiresAt ?? null,
        blockPrivateUrls: res.blockPrivateUrls ?? res.ssrfGuard ?? nextBlockPrivate,
        promptInjectionGuard: res.promptInjectionGuard ?? nextPromptGuard,
      });
      setPolicyStatus(`Policy updated to ${String(res.mode || nextMode).toUpperCase()}.`);
      loadAudit();
    } catch (e: any) {
      setPolicyStatus(e?.message || 'Failed to update policy.');
    } finally {
      setPolicySaving(false);
    }
  }

  async function handleCheckUrl() {
    if (!testUrl.trim() || urlChecking) return;
    setUrlChecking(true);
    setUrlError('');
    setUrlResult(null);
    try {
      const res = await apiPost<UrlCheckResult>('/security/check-url', { url: testUrl.trim() });
      setUrlResult(res);
      loadAudit();
    } catch (e: any) {
      setUrlError(e?.message || 'URL check failed.');
    } finally {
      setUrlChecking(false);
    }
  }

  async function handleScanPrompt() {
    if (!testPrompt.trim() || promptScanning) return;
    setPromptScanning(true);
    setPromptError('');
    setPromptResult(null);
    try {
      const res = await apiPost<PromptScanResult>('/security/scan-prompt', { text: testPrompt, prompt: testPrompt });
      setPromptResult(res);
      loadAudit();
    } catch (e: any) {
      setPromptError(e?.message || 'Prompt scan failed.');
    } finally {
      setPromptScanning(false);
    }
  }

  function toggleCollection(key: string) {
    setSelectedCollections((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }

  async function handleSelectiveWipe() {
    if (selectedCollections.length === 0 || confirmWipeText.trim().toUpperCase() !== 'WIPE' || wiping) return;
    setWiping(true);
    setWipeStatus('');
    try {
      await apiPost('/security/wipe', { collections: selectedCollections, confirm: true });
      setWipeStatus(`Wiped ${selectedCollections.length} collection(s): ${selectedCollections.join(', ')}.`);
      setSelectedCollections([]);
      setConfirmWipeText('');
      loadAudit();
    } catch (e: any) {
      setWipeStatus(e?.message || 'Wipe failed.');
    } finally {
      setWiping(false);
    }
  }

  const countdown = formatCountdown(policy.expiresAt, nowMs);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Top 2x2 / stacked grid */}
      <div className="grid-2" style={{ alignItems: 'start' }}>
        {/* 1. Execution Policy */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="card-title" style={{ margin: 0 }}>
              <Shield size={16} /> Execution Policy
            </div>
            <div className="row" style={{ gap: 6 }}>
              <span className="badge badge-blue" style={{ textTransform: 'uppercase' }}>
                Active: {policy.mode}
              </span>
              {(policy.mode === 'auto' || policy.mode === 'yolo') && countdown && (
                <span className="badge badge-amber">
                  <Clock size={11} /> {countdown}
                </span>
              )}
            </div>
          </div>

          <div className="row" style={{ gap: 8 }}>
            {(['plan', 'ask', 'auto', 'yolo'] as PolicyMode[]).map((m) => (
              <button
                key={m}
                className={`btn ${policy.mode === m ? 'btn-primary' : ''}`}
                style={{ textTransform: 'uppercase', flex: 1, justifyContent: 'center' }}
                disabled={policySaving}
                onClick={() => updatePolicy({ mode: m, durationMinutes })}
              >
                {m}
              </button>
            ))}
          </div>

          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row" style={{ gap: 6 }}>
              <span className="muted" style={{ fontSize: 12 }}>Auto / YOLO Duration:</span>
              {DURATION_OPTIONS.map((opt) => (
                <button
                  key={opt.minutes}
                  className={`btn ${durationMinutes === opt.minutes ? 'btn-primary' : ''}`}
                  style={{ padding: '4px 9px', fontSize: 12 }}
                  onClick={() => setDurationMinutes(opt.minutes)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              className="btn"
              disabled={policySaving}
              onClick={() => updatePolicy({ mode: 'ask' })}
            >
              <RotateCcw size={13} /> Reset to Ask
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              background: '#0f172a',
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: 12,
            }}
          >
            <label className="row" style={{ justifyContent: 'space-between', cursor: 'pointer' }}>
              <span style={{ fontSize: 13 }}>Block Private/Local URLs (SSRF Guard)</span>
              <input
                type="checkbox"
                checked={Boolean(policy.blockPrivateUrls)}
                onChange={(e) => updatePolicy({ blockPrivateUrls: e.target.checked })}
              />
            </label>
            <label className="row" style={{ justifyContent: 'space-between', cursor: 'pointer' }}>
              <span style={{ fontSize: 13 }}>Prompt Injection Guard</span>
              <input
                type="checkbox"
                checked={Boolean(policy.promptInjectionGuard)}
                onChange={(e) => updatePolicy({ promptInjectionGuard: e.target.checked })}
              />
            </label>
          </div>

          {policyStatus && <div className="muted" style={{ fontSize: 12 }}>{policyStatus}</div>}
        </div>

        {/* 2. URL / SSRF Guard & Prompt Security Tester */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card-title" style={{ margin: 0 }}>
            <Globe size={16} /> URL / SSRF Guard &amp; Prompt Security Tester
          </div>

          {/* URL Tester */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label className="muted" style={{ fontSize: 12 }}>Test URL against SSRF Guard</label>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input
                className="input"
                placeholder="https://example.com or http://169.254.169.254/latest/meta-data"
                value={testUrl}
                onChange={(e) => setTestUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCheckUrl();
                }}
              />
              <button className="btn btn-primary" onClick={handleCheckUrl} disabled={!testUrl.trim() || urlChecking}>
                {urlChecking ? 'Checking...' : 'Check URL'}
              </button>
            </div>
            {urlError && <div style={{ color: '#f87171', fontSize: 12 }}>{urlError}</div>}
            {urlResult && (
              <div
                style={{
                  background: '#0f172a',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: 10,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  fontSize: 12,
                }}
              >
                <div className="row" style={{ gap: 8 }}>
                  {urlResult.allowed ? (
                    <span className="badge badge-green">
                      <ShieldCheck size={12} /> Allowed
                    </span>
                  ) : (
                    <span
                      className="badge"
                      style={{
                        background: 'rgba(248, 113, 113, 0.15)',
                        borderColor: 'rgba(248, 113, 113, 0.4)',
                        color: '#f87171',
                      }}
                    >
                      <ShieldAlert size={12} /> Blocked
                    </span>
                  )}
                  {urlResult.reason && <span>{urlResult.reason}</span>}
                </div>
                {((urlResult.resolvedIps && urlResult.resolvedIps.length > 0) ||
                  (urlResult.ips && urlResult.ips.length > 0)) && (
                  <div className="muted">
                    Resolved IPs: {(urlResult.resolvedIps || urlResult.ips || []).join(', ')}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Prompt Security Tester */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label className="muted" style={{ fontSize: 12 }}>Scan Prompt / External Text for Injection</label>
            <textarea
              className="textarea"
              style={{ minHeight: 84 }}
              placeholder="Paste untrusted web text or prompt instructions to scan..."
              value={testPrompt}
              onChange={(e) => setTestPrompt(e.target.value)}
            />
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button
                className="btn btn-primary"
                onClick={handleScanPrompt}
                disabled={!testPrompt.trim() || promptScanning}
              >
                {promptScanning ? 'Scanning...' : 'Scan Prompt'}
              </button>
            </div>
            {promptError && <div style={{ color: '#f87171', fontSize: 12 }}>{promptError}</div>}
            {promptResult && (
              <div
                style={{
                  background: '#0f172a',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: 10,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  fontSize: 12,
                }}
              >
                <div className="row" style={{ gap: 8 }}>
                  <span className={severityBadgeClass(promptResult.riskLevel || promptResult.risk || (promptResult.safe ? 'low' : 'high'))}>
                    Risk: {(promptResult.riskLevel || promptResult.risk || (promptResult.safe ? 'LOW' : 'DETECTED')).toUpperCase()}
                  </span>
                  {typeof promptResult.score === 'number' && (
                    <span className="muted">Score: {promptResult.score}</span>
                  )}
                </div>
                {promptResult.findings && promptResult.findings.length > 0 ? (
                  <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-1)' }}>
                    {promptResult.findings.map((f, i) => (
                      <li key={i}>
                        {typeof f === 'string'
                          ? f
                          : `${f.rule || f.pattern || 'Finding'}${f.description ? `: ${f.description}` : ''}${f.match ? ` ("${f.match}")` : ''}`}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="muted">No injection findings detected.</div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Security Audit Log */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="card-title" style={{ margin: 0 }}>
            <ShieldCheck size={16} /> Security Audit Log ({auditEntries.length})
          </div>
          <button className="btn" onClick={loadAudit} disabled={auditLoading}>
            <RefreshCw size={13} /> {auditLoading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        <div style={{ maxHeight: 280, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
          <table className="sheet-table">
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '8px 10px' }}>Timestamp</th>
                <th style={{ textAlign: 'left', padding: '8px 10px' }}>Severity</th>
                <th style={{ textAlign: 'left', padding: '8px 10px' }}>Category</th>
                <th style={{ textAlign: 'left', padding: '8px 10px' }}>Action</th>
                <th style={{ textAlign: 'left', padding: '8px 10px' }}>Detail</th>
              </tr>
            </thead>
            <tbody>
              {auditEntries.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ padding: 14, textAlign: 'center', color: 'var(--text-2)' }}>
                    No security audit events recorded yet.
                  </td>
                </tr>
              ) : (
                auditEntries.map((entry, idx) => {
                  const sev = entry.severity || entry.level || 'info';
                  const isHigh = ['high', 'critical', 'error', 'block', 'blocked'].includes(sev.toLowerCase());
                  return (
                    <tr key={entry.id || idx}>
                      <td style={{ padding: '7px 10px', whiteSpace: 'nowrap', color: 'var(--text-2)', fontSize: 12 }}>
                        {entry.timestamp || entry.time
                          ? new Date(entry.timestamp || entry.time || '').toLocaleString()
                          : '—'}
                      </td>
                      <td style={{ padding: '7px 10px' }}>
                        <span
                          className={severityBadgeClass(sev)}
                          style={
                            isHigh
                              ? {
                                  background: 'rgba(248, 113, 113, 0.15)',
                                  borderColor: 'rgba(248, 113, 113, 0.4)',
                                  color: '#f87171',
                                }
                              : undefined
                          }
                        >
                          {sev}
                        </span>
                      </td>
                      <td style={{ padding: '7px 10px', fontSize: 12 }}>{entry.category || 'general'}</td>
                      <td style={{ padding: '7px 10px', fontSize: 12, fontWeight: 600 }}>{entry.action || '—'}</td>
                      <td style={{ padding: '7px 10px', fontSize: 12, color: 'var(--text-1)' }}>
                        {entry.detail || entry.message || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Danger Zone — Selective Collection Wipe */}
      <div
        className="card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          borderColor: 'rgba(248, 113, 113, 0.4)',
        }}
      >
        <div className="card-title" style={{ margin: 0, color: '#f87171' }}>
          <AlertTriangle size={16} /> Danger Zone — Selective Collection Wipe
        </div>
        <div className="muted" style={{ fontSize: 12 }}>
          Permanently clear selected local store collections. Type <code>WIPE</code> to confirm.
        </div>

        <div className="row" style={{ gap: 10 }}>
          {WIPEABLE_COLLECTIONS.map((col) => {
            const checked = selectedCollections.includes(col.key);
            return (
              <label
                key={col.key}
                className="btn"
                style={{
                  cursor: 'pointer',
                  borderColor: checked ? 'rgba(248, 113, 113, 0.6)' : 'var(--border)',
                  background: checked ? 'rgba(248, 113, 113, 0.12)' : 'var(--bg-2)',
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleCollection(col.key)}
                />
                <span>{col.label}</span>
              </label>
            );
          })}
        </div>

        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 8 }}>
            <input
              className="input"
              style={{ width: 220 }}
              placeholder="Type WIPE to confirm..."
              value={confirmWipeText}
              onChange={(e) => setConfirmWipeText(e.target.value)}
            />
            <button
              className="btn btn-danger"
              disabled={
                selectedCollections.length === 0 ||
                confirmWipeText.trim().toUpperCase() !== 'WIPE' ||
                wiping
              }
              onClick={handleSelectiveWipe}
            >
              <Trash2 size={14} /> {wiping ? 'Wiping...' : `Wipe Selected (${selectedCollections.length})`}
            </button>
          </div>
          {wipeStatus && <span className="muted" style={{ fontSize: 12 }}>{wipeStatus}</span>}
        </div>
      </div>
    </div>
  );
}
