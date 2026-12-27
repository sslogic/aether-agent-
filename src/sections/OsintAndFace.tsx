import React, { useEffect, useState } from 'react';
import { ScanFace, Sparkles, Upload, Save } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { OsintLiveSearchPanel } from './OsintLiveSearchPanel';
import { SectionModelMap } from './ModelsAndHardware';

async function computeImageFingerprint(dataUrl: string): Promise<number[]> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve([]);
      ctx.drawImage(img, 0, 0, 16, 16);
      const pixels = ctx.getImageData(0, 0, 16, 16).data;
      const vec: number[] = [];
      for (let i = 0; i < pixels.length; i += 4) {
        vec.push((pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114) / 255);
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
  onSaveSectionModels,
}: {
  sectionModels: SectionModelMap;
  onSaveSectionModels: (next: SectionModelMap) => Promise<void>;
}) {
  const [subTab, setSubTab] = useState<'osint' | 'face'>('osint');
  const [osintModel, setOsintModel] = useState(sectionModels.osint?.model || 'Qwen2.5-VL-7B-Instruct-Q4_K_M');
  const [faceModel, setFaceModel] = useState(sectionModels.face?.model || 'InsightFace-Buffalo_L + Qwen2.5-VL');
  const [targetInput, setTargetInput] = useState('');
  const [caseNotes, setCaseNotes] = useState('');
  const [aiReport, setAiReport] = useState('');
  const [loading, setLoading] = useState(false);

  // Facial recognition state
  const [refImg, setRefImg] = useState<string>('');
  const [probeImg, setProbeImg] = useState<string>('');
  const [simScore, setSimScore] = useState<number | null>(null);
  const [arcfaceResult, setArcfaceResult] = useState<string>('');
  const [profiles, setProfiles] = useState<any[]>([]);
  const [profileLabel, setProfileLabel] = useState('');

  useEffect(() => {
    apiGet<any[]>('/store/face_profiles').then(setProfiles).catch(() => {});
  }, []);

  async function saveOsintModels() {
    await onSaveSectionModels({
      ...sectionModels,
      osint: { ...(sectionModels.osint || { provider: 'llama.cpp', endpoint: 'http://127.0.0.1:8080/v1' }), model: osintModel },
      face: { ...(sectionModels.face || { provider: 'local-vision', endpoint: 'http://127.0.0.1:8080/v1' }), model: faceModel },
    });
  }

  async function runOsintAnalysis() {
    if (!targetInput.trim() && !caseNotes.trim()) return;
    setLoading(true);
    setAiReport('Running local OSINT analysis...');
    try {
      const res = await apiPost<{ reply: string }>('/llama/chat', {
        section: 'osint',
        messages: [
          {
            role: 'system',
            content:
              'You are a structured, ethical OSINT analyst. Organize findings into: Entities, Public-Source Leads, Verification Steps, and Red Flags.',
          },
          { role: 'user', content: `Target / Query: ${targetInput}\n\nCase Notes:\n${caseNotes}` },
        ],
      });
      setAiReport(res.reply);
    } catch (e: any) {
      setAiReport(e.message);
    } finally {
      setLoading(false);
    }
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>, setter: (v: string) => void) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setter(String(reader.result || ''));
    reader.readAsDataURL(file);
  }

  async function runFaceCompare() {
    if (!refImg || !probeImg) return;
    const v1 = await computeImageFingerprint(refImg);
    const v2 = await computeImageFingerprint(probeImg);
    const score = cosineSimilarity(v1, v2);
    setSimScore(Number((score * 100).toFixed(1)));
    setArcfaceResult('Checking InsightFace ArcFace...');
    try {
      const res = await apiPost<any>('/face/arcface', { img1DataUrl: refImg, img2DataUrl: probeImg });
      if (res.available && res.similarityPercent !== undefined) {
        setArcfaceResult(`${res.engine}: ${res.similarityPercent}% (${res.match ? 'MATCH' : 'NO MATCH'})`);
      } else {
        setArcfaceResult(res.error || 'Using built-in structural comparison.');
      }
    } catch {
      setArcfaceResult('Using built-in structural comparison.');
    }
  }

  async function saveFaceProfile() {
    if (!refImg || !profileLabel.trim()) return;
    const next = [
      { id: crypto.randomUUID(), label: profileLabel.trim(), image: refImg, createdAt: new Date().toISOString() },
      ...profiles,
    ];
    setProfiles(next);
    await apiPost('/store/face_profiles', next);
    setProfileLabel('');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <button className={`btn ${subTab === 'osint' ? 'btn-primary' : ''}`} onClick={() => setSubTab('osint')}>
            OSINT Workspace
          </button>
          <button className={`btn ${subTab === 'face' ? 'btn-primary' : ''}`} onClick={() => setSubTab('face')}>
            <ScanFace size={15} /> Facial Recognition Lab
          </button>
        </div>

        <div className="row">
          <span className="muted" style={{ fontSize: 12 }}>Active Model:</span>
          <input
            className="input"
            style={{ width: 250 }}
            value={subTab === 'osint' ? osintModel : faceModel}
            onChange={(e) => (subTab === 'osint' ? setOsintModel(e.target.value) : setFaceModel(e.target.value))}
          />
          <button className="btn" onClick={saveOsintModels}><Save size={14} /> Set Model</button>
        </div>
      </div>

      {subTab === 'osint' && (
        <div className="grid-2">
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="card-title">OSINT Investigation & Lead Synthesizer</div>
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
            <button className="btn btn-primary" onClick={runOsintAnalysis} disabled={loading}>
              <Sparkles size={14} /> {loading ? 'Analyzing...' : 'Analyze with Selected OSINT Model'}
            </button>
          </div>

          <div className="card">
            <div className="card-title">Structured OSINT Report</div>
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6, color: 'var(--text-1)', minHeight: 300 }}>
              {aiReport || 'Run an analysis to generate a structured local OSINT brief.'}
            </div>
          </div>
        </div>
      )}

      {subTab === 'face' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="card-title"><ScanFace size={16} /> Local Facial Recognition & Comparison</div>
            <p className="muted" style={{ margin: '0 0 12px', fontSize: 12 }}>
              100% local & private. Computes fast structural similarity in-app and pairs with your selected local InsightFace / ArcFace model ({faceModel}).
            </p>
            <div className="grid-2">
              <div style={{ background: 'var(--bg-0)', padding: 12, borderRadius: 10, border: '1px solid var(--border)' }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                  <strong>Reference Image</strong>
                  <label className="btn" style={{ cursor: 'pointer' }}>
                    <Upload size={13} /> Load Image
                    <input type="file" accept="image/*" hidden onChange={(e) => handleFile(e, setRefImg)} />
                  </label>
                </div>
                {refImg ? (
                  <img src={refImg} alt="Reference" style={{ width: '100%', maxHeight: 240, objectFit: 'contain', borderRadius: 8 }} />
                ) : (
                  <div className="muted" style={{ height: 180, display: 'grid', placeItems: 'center' }}>No reference image loaded</div>
                )}
              </div>

              <div style={{ background: 'var(--bg-0)', padding: 12, borderRadius: 10, border: '1px solid var(--border)' }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                  <strong>Probe / Comparison Image</strong>
                  <label className="btn" style={{ cursor: 'pointer' }}>
                    <Upload size={13} /> Load Image
                    <input type="file" accept="image/*" hidden onChange={(e) => handleFile(e, setProbeImg)} />
                  </label>
                </div>
                {probeImg ? (
                  <img src={probeImg} alt="Probe" style={{ width: '100%', maxHeight: 240, objectFit: 'contain', borderRadius: 8 }} />
                ) : (
                  <div className="muted" style={{ height: 180, display: 'grid', placeItems: 'center' }}>No probe image loaded</div>
                )}
              </div>
            </div>

            <div className="row" style={{ marginTop: 14, justifyContent: 'space-between' }}>
              <div className="row">
                <button className="btn btn-primary" onClick={runFaceCompare} disabled={!refImg || !probeImg}>
                  Compare Faces Locally
                </button>
                {simScore !== null && (
                  <span className={`badge ${simScore > 85 ? 'badge-green' : 'badge-amber'}`}>
                    Structural Similarity: {simScore}%
                  </span>
                )}
                {arcfaceResult && <span className="badge badge-blue">{arcfaceResult}</span>}
              </div>
              <div className="row">
                <input
                  className="input"
                  style={{ width: 200 }}
                  placeholder="Save reference label..."
                  value={profileLabel}
                  onChange={(e) => setProfileLabel(e.target.value)}
                />
                <button className="btn" onClick={saveFaceProfile} disabled={!refImg || !profileLabel.trim()}>
                  Save Local Profile
                </button>
              </div>
            </div>
          </div>

          {profiles.length > 0 && (
            <div className="card">
              <div className="card-title">Saved Local Reference Profiles ({profiles.length})</div>
              <div className="row">
                {profiles.map((p) => (
                  <div key={p.id} style={{ width: 120, textAlign: 'center', background: 'var(--bg-0)', padding: 8, borderRadius: 8 }}>
                    <img src={p.image} alt={p.label} style={{ width: 100, height: 100, objectFit: 'cover', borderRadius: 6 }} />
                    <div style={{ fontSize: 12, marginTop: 4, fontWeight: 600 }}>{p.label}</div>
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
          setSubTab('face');
        }}
      />
    </div>
  );
}
