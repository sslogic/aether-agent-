import React, { useEffect, useState } from 'react';
import { Image, FolderOpen, Play, Lightbulb, Plus, Sparkles } from 'lucide-react';
import { apiGet, apiPost, openExternalUrl } from '../lib/api';

export function MediaStudioSection() {
  const [mode, setMode] = useState<'image' | 'video' | 'storyboard'>('image');
  const [modelId, setModelId] = useState('stabilityai/sdxl-turbo');
  const [prompt, setPrompt] = useState('');
  const [resolution, setResolution] = useState('512');
  const [steps, setSteps] = useState(8);
  const [passes, setPasses] = useState(1);
  const [computeTarget, setComputeTarget] = useState<'local' | 'colab' | 'ssh'>('local');
  const [colabUrl, setColabUrl] = useState(() => localStorage.getItem('aether_colab_url') || '');
  const [showColabEmbed, setShowColabEmbed] = useState(true);
  const [sshMediaUrl, setSshMediaUrl] = useState(() => localStorage.getItem('aether_ssh_media_url') || 'http://127.0.0.1:8899');
  const [refImageDataUrl, setRefImageDataUrl] = useState('');
  const [showModelModal, setShowModelModal] = useState(() => localStorage.getItem('aether_img_model_picked') !== '1');
  const [vramGB, setVramGB] = useState<number>(8);
  const [ramGB, setRamGB] = useState<number>(32);
  const [panels, setPanels] = useState<{ id: string; prompt: string }[]>([
    { id: '1', prompt: 'Panel 1: Establishing shot...' },
    { id: '2', prompt: 'Panel 2: Close-up action...' },
  ]);
  const [freeVram, setFreeVram] = useState(true);
  const [job, setJob] = useState<{ running: boolean; pct: number; msg: string; outputFile?: string; error?: string }>({
    running: false,
    pct: 0,
    msg: 'Ready',
  });
  const [outputs, setOutputs] = useState<{ name: string; isVideo: boolean; sizeKB: number }[]>([]);
  const [fullscreenItem, setFullscreenItem] = useState<{ name: string; isVideo: boolean } | null>(null);

  async function deleteOutput(name: string) {
    try {
      await fetch(`http://127.0.0.1:3141/api/media/file/${encodeURIComponent(name)}`, { method: 'DELETE' });
      if (fullscreenItem?.name === name) setFullscreenItem(null);
      refreshOutputs();
    } catch {
      // ignore
    }
  }

  const IMAGE_MODEL_OPTIONS = [
    {
      id: 'sdxl-lightning',
      name: 'SDXL Lightning / Juggernaut XL (FP16)',
      repo: 'RunDiffusion/Juggernaut-XL-v9',
      size: '~6.5 GB',
      fit: vramGB >= 8 ? 'Fits 100% in 8 GB VRAM' : 'Partial RAM offload',
      estTime: vramGB >= 8 ? '~4–8 sec / image (8 steps)' : '~30–60 sec / image',
      recommended: vramGB <= 10,
      defaultSteps: 8,
      defaultRes: '768',
      pros: 'Fastest generation, huge LoRA & ControlNet support, zero PCIe streaming bottleneck.',
    },
    {
      id: 'flux-gguf-q4',
      name: 'Flux.1-Schnell / Dev (GGUF Q4_K_S)',
      repo: 'city96/FLUX.1-dev-gguf',
      size: '~6.8 GB (backbone)',
      fit: vramGB >= 8 ? 'Backbone fits in 8 GB VRAM (T5 in RAM)' : 'Hybrid RAM/VRAM',
      estTime: vramGB >= 8 ? '~15–35 sec / image (12 steps)' : '~1–2 min / image',
      recommended: vramGB >= 10 && vramGB < 16,
      defaultSteps: 12,
      defaultRes: '768',
      pros: 'Best photorealism, typography, and prompt accuracy while still staying fast on 8 GB VRAM.',
    },
    {
      id: 'moss-5b-bf16',
      name: 'MOSS-Image-SFT 5B (BF16 Sequential Offload)',
      repo: 'OpenMOSS-Team/MOSS-Image-SFT',
      size: '~10–12 GB',
      fit: vramGB >= 16 ? 'Fits in VRAM' : 'Exceeds 8 GB VRAM (streams from 32 GB RAM)',
      estTime: vramGB >= 16 ? '~20–40 sec / image' : '~2–5 min (12 steps) | ~12–18 min (30 steps)',
      recommended: vramGB >= 16,
      defaultSteps: 12,
      defaultRes: '512',
      pros: 'Heavyweight 5B model with strong multi-pass editing, but slow on 8 GB VRAM due to RAM↔GPU offloading.',
    },
  ];

  function refreshOutputs() {
    apiGet<any[]>('/media/outputs').then(setOutputs).catch(() => {});
  }

  useEffect(() => {
    refreshOutputs();
    apiGet<any>('/hardware/scan')
      .then((hw) => {
        if (hw?.recommendations?.maxVramGB) setVramGB(hw.recommendations.maxVramGB);
        if (hw?.recommendations?.ramGB) setRamGB(hw.recommendations.ramGB);
      })
      .catch(() => {});
    const t = setInterval(() => {
      apiGet<any>('/media/status')
        .then((st) => {
          setJob(st);
          if (st.pct === 100 && st.outputFile) refreshOutputs();
        })
        .catch(() => {});
    }, 1200);
    return () => clearInterval(t);
  }, []);

  function handleRefFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setRefImageDataUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  }

  async function handleGenerate() {
    if (job.running) return;
    if (mode !== 'storyboard' && !prompt.trim()) return;
    try {
      const dim = Number(resolution) || 512;
      await apiPost('/media/generate', {
        mode,
        prompt: mode === 'storyboard' ? panels.map((p) => p.prompt).join('\n') : prompt,
        panels: mode === 'storyboard' ? panels.map((p) => p.prompt) : undefined,
        refImageDataUrl: refImageDataUrl || undefined,
        modelId,
        width: dim,
        height: dim,
        steps,
        passes,
        freeVram,
        colabUrl: computeTarget === 'colab' ? colabUrl : computeTarget === 'ssh' ? sshMediaUrl : '',
      });
    } catch (e: any) {
      setJob({ running: false, pct: 0, msg: e.message, error: e.message });
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {showModelModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(5, 8, 16, 0.82)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 999,
            padding: 20,
          }}
        >
          <div className="card" style={{ maxWidth: 920, width: '100%', borderColor: 'var(--accent)' }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <div className="card-title" style={{ margin: 0 }}>
                Choose Your Optimal Image Model ({vramGB} GB VRAM + {ramGB} GB RAM Detected)
              </div>
              <button className="btn" onClick={() => setShowModelModal(false)}>Close</button>
            </div>
            <p className="muted" style={{ margin: '0 0 14px', fontSize: 13 }}>
              A 10–12 GB model exceeds your {vramGB} GB GPU VRAM and must stream layers from RAM, making renders much slower. Compare all 3 options below and pick the speed/quality tradeoff you want:
            </p>
            <div className="grid-3">
              {IMAGE_MODEL_OPTIONS.map((opt) => (
                <div
                  key={opt.id}
                  style={{
                    background: 'var(--bg-0)',
                    border: opt.recommended ? '1px solid var(--green)' : '1px solid var(--border)',
                    borderRadius: 10,
                    padding: 14,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div>
                    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                      <strong>{opt.name}</strong>
                      {opt.recommended && <span className="badge badge-green">Best for {vramGB} GB</span>}
                    </div>
                    <div className="row" style={{ marginBottom: 8 }}>
                      <span className="badge badge-blue">{opt.size}</span>
                      <span className="badge badge-amber">{opt.estTime}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-1)', marginBottom: 6 }}>
                      <strong>Memory Fit:</strong> {opt.fit}
                    </div>
                    <p className="muted" style={{ fontSize: 12, margin: 0 }}>{opt.pros}</p>
                  </div>
                  <button
                    className={`btn ${opt.recommended ? 'btn-primary' : ''}`}
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={() => {
                      setModelId(opt.repo);
                      setSteps(opt.defaultSteps);
                      setResolution(opt.defaultRes);
                      localStorage.setItem('aether_img_model_picked', '1');
                      setShowModelModal(false);
                    }}
                  >
                    Use This Model
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div className="card-title" style={{ margin: 0 }}>
            <Image size={16} /> Native Image, Video & Storyboard Studio
          </div>
          <div className="row">
            <button className="btn" onClick={() => setShowModelModal(true)}>
              Compare Models ({vramGB} GB)
            </button>
            <button
              className={`btn ${mode === 'image' ? 'btn-primary' : ''}`}
              onClick={() => {
                setMode('image');
                setModelId('OpenMOSS-Team/MOSS-Image-SFT');
              }}
            >
              Image Creator
            </button>
            <button
              className={`btn ${mode === 'video' ? 'btn-primary' : ''}`}
              onClick={() => {
                setMode('video');
                setModelId('Wan-AI/Wan2.1-T2V-1.3B');
              }}
            >
              Video Creator
            </button>
            <button
              className={`btn ${mode === 'storyboard' ? 'btn-primary' : ''}`}
              onClick={() => {
                setMode('storyboard');
                setModelId('OpenMOSS-Team/MOSS-Image-SFT');
              }}
            >
              Storyboard ({panels.length})
            </button>
            <button className="btn" onClick={() => apiPost('/external/launch', { target: 'media-stop-resume-llm' })}>
              Resume LLM
            </button>
            <button className="btn" onClick={() => apiPost('/external/launch', { target: 'media-folder' })}>
              <FolderOpen size={14} /> Outputs Folder
            </button>
          </div>
        </div>

        <div className="grid-3" style={{ marginBottom: 10 }}>
          <div>
            <label className="muted" style={{ fontSize: 12 }}>Model / Checkpoint Repo or Local File</label>
            <div className="row" style={{ gap: 6 }}>
              <input className="input" style={{ flex: 1 }} value={modelId} onChange={(e) => setModelId(e.target.value)} />
              <button
                className="btn"
                onClick={async () => {
                  const w = window as unknown as { aetherElectron?: { pickModelFile?: () => Promise<string> } };
                  const picked = await w.aetherElectron?.pickModelFile?.();
                  if (picked) setModelId(picked);
                }}
              >
                Browse…
              </button>
            </div>
          </div>
          <div className="row">
            <div style={{ flex: 1 }}>
              <label className="muted" style={{ fontSize: 12 }}>Resolution</label>
              <select className="select" value={resolution} onChange={(e) => setResolution(e.target.value)}>
                <option value="512">512×512 (Fast — 8GB GPU)</option>
                <option value="768">768×768 (Balanced)</option>
                <option value="1024">1024×1024 (HD — Slow)</option>
              </select>
            </div>
            <div style={{ width: 78 }}>
              <label className="muted" style={{ fontSize: 12 }}>Steps</label>
              <input className="input" type="number" min={4} max={40} value={steps} onChange={(e) => setSteps(Number(e.target.value))} />
            </div>
            <div style={{ width: 92 }}>
              <label className="muted" style={{ fontSize: 12 }}>Passes</label>
              <select className="select" value={passes} onChange={(e) => setPasses(Number(e.target.value))}>
                <option value={1}>1 (Fast)</option>
                <option value={2}>2 (Refine)</option>
                <option value={3}>3 (Ultra)</option>
              </select>
            </div>
          </div>
          <div className="row" style={{ alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <label className="row" style={{ fontSize: 12, cursor: 'pointer', paddingBottom: 8 }}>
              <input type="checkbox" checked={freeVram} onChange={(e) => setFreeVram(e.target.checked)} />
              Auto-VRAM Swap (full 8 GB VRAM)
            </label>
            <div className="row">
              <button
                className="btn btn-primary"
                onClick={handleGenerate}
                disabled={job.running || (mode !== 'storyboard' && !prompt.trim())}
              >
                <Play size={14} />{' '}
                {job.running
                  ? `Generating (${job.pct}%)`
                  : mode === 'storyboard'
                    ? `Render ${panels.length}-Panel Storyboard`
                    : `Generate ${mode === 'image' ? 'Image' : 'Video'}`}
              </button>
              {job.running && (
                <button
                  className="btn btn-danger"
                  onClick={() => apiPost('/media/cancel').then((r: any) => setJob(r.job)).catch(() => {})}
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Compute Target: Local GPU vs Google Colab GPU */}
        <div className="row" style={{ marginBottom: 10, background: 'var(--bg-0)', padding: 10, borderRadius: 8, border: '1px solid var(--border)' }}>
          <span className="muted" style={{ fontSize: 12 }}>GPU Backend:</span>
          <button
            className={`btn ${computeTarget === 'local' ? 'btn-primary' : ''}`}
            style={{ padding: '4px 10px', fontSize: 12 }}
            onClick={() => setComputeTarget('local')}
          >
            Local GPU (Offline)
          </button>
          <button
            className={`btn ${computeTarget === 'colab' ? 'btn-primary' : ''}`}
            style={{ padding: '4px 10px', fontSize: 12 }}
            onClick={() => setComputeTarget('colab')}
          >
            Google Colab GPU
          </button>
          <button
            className={`btn ${computeTarget === 'ssh' ? 'btn-primary' : ''}`}
            style={{ padding: '4px 10px', fontSize: 12 }}
            onClick={() => setComputeTarget('ssh')}
          >
            SSH Remote GPU
          </button>
          {computeTarget === 'colab' && (
            <>
              <input
                className="input"
                style={{ flex: 1, minWidth: 200 }}
                placeholder="Paste https://....trycloudflare.com URL from Colab..."
                value={colabUrl}
                onChange={(e) => {
                  setColabUrl(e.target.value);
                  localStorage.setItem('aether_colab_url', e.target.value);
                }}
              />
              <button className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => setShowColabEmbed((v) => !v)}>
                {showColabEmbed ? 'Hide Colab Panel' : 'Show Colab Panel'}
              </button>
              <button
                className="btn btn-danger"
                style={{ padding: '4px 9px', fontSize: 12 }}
                disabled={!colabUrl.trim()}
                onClick={() => {
                  fetch(`${colabUrl.trim().replace(/\/$/, '')}/shutdown`, { method: 'POST' }).catch(() => {});
                  setJob({ running: false, pct: 0, msg: 'Sent stop signal to Google Colab GPU.' });
                }}
              >
                Stop Colab
              </button>
            </>
          )}
          {computeTarget === 'ssh' && (
            <input
              className="input"
              style={{ flex: 1, minWidth: 240 }}
              placeholder="SSH-forwarded GPU endpoint (e.g. http://127.0.0.1:8899)"
              value={sshMediaUrl}
              onChange={(e) => {
                setSshMediaUrl(e.target.value);
                localStorage.setItem('aether_ssh_media_url', e.target.value);
              }}
            />
          )}
        </div>

        {/* Embedded Google Colab inside Electron (no external browser needed) */}
        {computeTarget === 'colab' && showColabEmbed && (
          <div style={{ marginBottom: 10, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)', height: 420 }}>
            {React.createElement('webview', {
              src: 'https://colab.research.google.com',
              partition: 'persist:colab',
              style: { width: '100%', height: '100%' },
            })}
          </div>
        )}

        {/* Reference Image Uploader (Image-to-Image / Game Reskin / Video Keyframe) */}
        <div className="row" style={{ marginBottom: 10, background: 'var(--bg-0)', padding: 10, borderRadius: 8, border: '1px solid var(--border)' }}>
          <label className="btn" style={{ cursor: 'pointer' }}>
            Upload Reference Image (Optional)
            <input type="file" accept="image/*" hidden onChange={handleRefFile} />
          </label>
          {refImageDataUrl ? (
            <>
              <img src={refImageDataUrl} alt="Reference" style={{ height: 48, borderRadius: 6, border: '1px solid var(--border)' }} />
              <span className="badge badge-green">Reference Attached</span>
              <button className="btn btn-danger" onClick={() => setRefImageDataUrl('')}>Clear</button>
            </>
          ) : (
            <span className="muted" style={{ fontSize: 12 }}>
              Attach a reference image for image-to-image editing, game reskins, or video first-frame conditioning.
            </span>
          )}
        </div>

        {mode === 'storyboard' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {panels.map((p, idx) => (
              <div key={p.id} className="row">
                <span className="badge badge-blue">Panel {idx + 1}</span>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  value={p.prompt}
                  onChange={(e) =>
                    setPanels(panels.map((x) => (x.id === p.id ? { ...x, prompt: e.target.value } : x)))
                  }
                />
                {panels.length > 1 && (
                  <button className="btn btn-danger" onClick={() => setPanels(panels.filter((x) => x.id !== p.id))}>
                    Remove
                  </button>
                )}
              </div>
            ))}
            <div>
              <button
                className="btn"
                onClick={() => setPanels([...panels, { id: crypto.randomUUID(), prompt: `Panel ${panels.length + 1}: ` }])}
              >
                <Plus size={14} /> Add Storyboard Panel
              </button>
            </div>
          </div>
        ) : (
          <textarea
            className="textarea"
            style={{ minHeight: 80 }}
            placeholder={`Describe the ${mode} you want to generate (no restrictions)...`}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        )}

        {/* Live Progress Bar */}
        <div style={{ marginTop: 12 }}>
          <div className="row" style={{ justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
            <span style={{ color: job.error ? 'var(--red)' : 'var(--accent)' }}>{job.msg}</span>
            <strong>{job.pct}%</strong>
          </div>
          <div style={{ height: 8, background: 'var(--bg-0)', borderRadius: 99, overflow: 'hidden', border: '1px solid var(--border)' }}>
            <div
              style={{
                width: `${job.pct}%`,
                height: '100%',
                background: job.error ? 'var(--red)' : 'linear-gradient(90deg, #0284c7, #34d399)',
                transition: 'width 0.25s ease',
              }}
            />
          </div>
        </div>
      </div>

      {/* Fullscreen Lightbox Modal */}
      {fullscreenItem && (
        <div
          onClick={() => setFullscreenItem(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.92)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: 24,
            gap: 12,
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between', width: '100%', maxWidth: 1100 }} onClick={(e) => e.stopPropagation()}>
            <strong>{fullscreenItem.name}</strong>
            <div className="row">
              <button className="btn btn-danger" onClick={() => deleteOutput(fullscreenItem.name)}>Delete</button>
              <button className="btn" onClick={() => setFullscreenItem(null)}>Close</button>
            </div>
          </div>
          {fullscreenItem.isVideo ? (
            <video
              src={`http://127.0.0.1:3141/api/media/file/${encodeURIComponent(fullscreenItem.name)}`}
              controls
              autoPlay
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: '94vw', maxHeight: '84vh', borderRadius: 10 }}
            />
          ) : (
            <img
              src={`http://127.0.0.1:3141/api/media/file/${encodeURIComponent(fullscreenItem.name)}`}
              alt={fullscreenItem.name}
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: '94vw', maxHeight: '84vh', objectFit: 'contain', borderRadius: 10 }}
            />
          )}
        </div>
      )}

      {/* Native Output Gallery */}
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <div className="card-title" style={{ margin: 0 }}>Output Gallery ({outputs.length} files)</div>
          <button className="btn" onClick={refreshOutputs}>Refresh Gallery</button>
        </div>
        {outputs.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Generated images and videos will appear here automatically.</p>
        ) : (
          <div className="grid-3">
            {outputs.map((item) => (
              <div key={item.name} style={{ background: 'var(--bg-0)', borderRadius: 10, padding: 8, border: '1px solid var(--border)' }}>
                {item.isVideo ? (
                  <video
                    src={`http://127.0.0.1:3141/api/media/file/${encodeURIComponent(item.name)}`}
                    controls
                    style={{ width: '100%', borderRadius: 6, maxHeight: 200 }}
                  />
                ) : (
                  <img
                    src={`http://127.0.0.1:3141/api/media/file/${encodeURIComponent(item.name)}`}
                    alt={item.name}
                    onClick={() => setFullscreenItem(item)}
                    title="Click to view full screen"
                    style={{ width: '100%', borderRadius: 6, maxHeight: 200, objectFit: 'cover', cursor: 'zoom-in' }}
                  />
                )}
                <div className="row" style={{ justifyContent: 'space-between', marginTop: 6, fontSize: 11 }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '55%' }}>{item.name}</span>
                  <div className="row" style={{ gap: 4 }}>
                    <button className="btn" style={{ padding: '2px 7px', fontSize: 11 }} onClick={() => setFullscreenItem(item)}>Full</button>
                    <button className="btn btn-danger" style={{ padding: '2px 7px', fontSize: 11 }} onClick={() => deleteOutput(item.name)}>Del</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface IdeaCard {
  id: string;
  title: string;
  notes: string;
  category: string;
}

export function BrainstormingSection() {
  const [appInfo, setAppInfo] = useState<any>(null);
  const [ideas, setIdeas] = useState<IdeaCard[]>([]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Product');
  const [aiStatus, setAiStatus] = useState('');

  useEffect(() => {
    apiGet('/external/apps').then((d) => setAppInfo(d.brainstormApp)).catch(() => {});
    apiGet<IdeaCard[]>('/store/brainstorm_notes').then(setIdeas).catch(() => {});
  }, []);

  async function saveIdeas(next: IdeaCard[]) {
    setIdeas(next);
    await apiPost('/store/brainstorm_notes', next);
  }

  function addIdea() {
    if (!title.trim()) return;
    saveIdeas([{ id: crypto.randomUUID(), title: title.trim(), notes: '', category }, ...ideas]);
    setTitle('');
  }

  async function expandWithAi(idea: IdeaCard) {
    setAiStatus(`Expanding "${idea.title}"...`);
    try {
      const res = await apiPost<{ reply: string }>('/llama/chat', {
        section: 'brainstorm',
        messages: [
          { role: 'system', content: 'You are a creative brainstorming partner. Generate 4 punchy angles and next steps.' },
          { role: 'user', content: `Idea (${idea.category}): ${idea.title}\nNotes: ${idea.notes}` },
        ],
      });
      saveIdeas(ideas.map((x) => (x.id === idea.id ? { ...x, notes: `${x.notes}\n\n${res.reply}`.trim() } : x)));
      setAiStatus('Added AI brainstorm angles!');
    } catch (e: any) {
      setAiStatus(e.message);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <div className="card-title" style={{ margin: 0 }}><Lightbulb size={16} /> Brainstorming Studio</div>
          <div className="row">
            <span className={`badge ${appInfo?.exists ? 'badge-green' : 'badge-amber'}`}>
              {appInfo?.exists ? `Linked: ${appInfo.path}` : 'Local Board'}
            </span>
            {appInfo?.exists && (
              <button className="btn" onClick={() => apiPost('/external/launch', { target: 'brainstorm-folder' })}>
                <FolderOpen size={14} /> Open Brainstorm Folder
              </button>
            )}
          </div>
        </div>

        <div className="row">
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Drop a raw idea to brainstorm..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addIdea()}
          />
          <select className="select" style={{ width: 140 }} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option>Product</option>
            <option>Story / Book</option>
            <option>Video / Art</option>
            <option>Research</option>
          </select>
          <button className="btn btn-primary" onClick={addIdea}><Plus size={14} /> Add Idea</button>
        </div>
        {aiStatus && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>{aiStatus}</div>}
      </div>

      <div className="grid-2">
        {ideas.map((idea) => (
          <div key={idea.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong>{idea.title}</strong>
              <span className="badge badge-blue">{idea.category}</span>
            </div>
            <textarea
              className="textarea"
              placeholder="Notes, mind-map branches, and AI expansions..."
              value={idea.notes}
              onChange={(e) => saveIdeas(ideas.map((x) => (x.id === idea.id ? { ...x, notes: e.target.value } : x)))}
            />
            <button className="btn" onClick={() => expandWithAi(idea)}>
              <Sparkles size={14} /> AI Expand Angles
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
