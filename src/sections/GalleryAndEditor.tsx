import React, { useEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Upload,
  Star,
  Trash2,
  Sliders,
  RotateCw,
  RotateCcw,
  FlipHorizontal,
  FlipVertical,
  FolderPlus,
  Download,
  Save,
  Copy,
  MessageSquare,
  FileText,
  Code2,
  Search,
  RefreshCw,
  X,
  Type,
  Brush,
} from 'lucide-react';
import { apiDelete, apiGet, apiPatch, apiPost } from '../lib/api';
import { ImportedAttachment, resolveGalleryUrl } from '../lib/importBridge';

export interface GalleryImageItem {
  id: string;
  title: string;
  filename: string;
  url: string;
  mime: string;
  sizeBytes: number;
  tags: string[];
  prompt?: string;
  notes?: string;
  source?: string;
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
}

interface GalleryAlbum {
  id: string;
  name: string;
  description?: string;
  imageIds: string[];
}

interface GalleryStats {
  totalImages: number;
  favorites: number;
  totalAlbums: number;
  totalBytes: number;
  topTags: { tag: string; count: number }[];
}

interface EditorState {
  brightness: number;
  contrast: number;
  saturate: number;
  hueRotate: number;
  blur: number;
  sepia: number;
  grayscale: number;
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  overlayText: string;
  overlayColor: string;
  overlaySize: number;
  overlayY: number;
  cropRatio: 'free' | '1:1' | '16:9' | '4:3';
}

const DEFAULT_EDITOR: EditorState = {
  brightness: 100,
  contrast: 100,
  saturate: 100,
  hueRotate: 0,
  blur: 0,
  sepia: 0,
  grayscale: 0,
  rotation: 0,
  flipH: false,
  flipV: false,
  overlayText: '',
  overlayColor: '#ffffff',
  overlaySize: 36,
  overlayY: 85,
  cropRatio: 'free',
};

const PRESETS: Record<string, Partial<EditorState>> = {
  Original: { brightness: 100, contrast: 100, saturate: 100, sepia: 0, grayscale: 0, hueRotate: 0 },
  Vivid: { brightness: 106, contrast: 118, saturate: 140, sepia: 0, grayscale: 0 },
  Noir: { brightness: 96, contrast: 135, saturate: 0, grayscale: 100, sepia: 0 },
  Vintage: { brightness: 102, contrast: 95, saturate: 85, sepia: 45, grayscale: 0 },
  Cinema: { brightness: 95, contrast: 122, saturate: 110, hueRotate: -8, sepia: 10 },
};

function formatBytes(bytes: number) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function GalleryAndEditorSection({
  onImportToChat,
  onImportToDocs,
  onImportToCoding,
}: {
  onImportToChat?: (att: ImportedAttachment) => void;
  onImportToDocs?: (att: ImportedAttachment) => void;
  onImportToCoding?: (att: ImportedAttachment) => void;
}) {
  const [images, setImages] = useState<GalleryImageItem[]>([]);
  const [albums, setAlbums] = useState<GalleryAlbum[]>([]);
  const [stats, setStats] = useState<GalleryStats | null>(null);
  const [activeAlbumId, setActiveAlbumId] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [activeTag, setActiveTag] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [newAlbumName, setNewAlbumName] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [editingImage, setEditingImage] = useState<GalleryImageItem | null>(null);
  const [editor, setEditor] = useState<EditorState>(DEFAULT_EDITOR);
  const [drawMode, setDrawMode] = useState(false);
  const [brushColor, setBrushColor] = useState('#38bdf8');
  const [brushSize, setBrushSize] = useState(5);
  const [strokes, setStrokes] = useState<{ color: string; size: number; points: { x: number; y: number }[] }[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgElementRef = useRef<HTMLImageElement | null>(null);
  const drawingRef = useRef(false);

  async function refresh() {
    const params = new URLSearchParams();
    if (activeAlbumId) params.set('albumId', activeAlbumId);
    if (onlyFavorites) params.set('favorite', '1');
    if (activeTag) params.set('tag', activeTag);
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    const [libRes, albRes, statRes] = await Promise.all([
      apiGet<{ images: GalleryImageItem[] }>(`/gallery/library?${params.toString()}`),
      apiGet<{ albums: GalleryAlbum[] }>('/gallery/albums'),
      apiGet<GalleryStats>('/gallery/stats'),
    ]);
    setImages(libRes.images || []);
    setAlbums(albRes.albums || []);
    setStats(statRes);
  }

  useEffect(() => {
    refresh().catch(() => {});
  }, [activeAlbumId, onlyFavorites, activeTag, searchQuery]);

  async function handleFileUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setStatusMsg(`Uploading ${files.length} image(s)...`);
    let count = 0;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Read failed'));
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
      await apiPost('/gallery/upload', {
        dataUrl,
        filename: file.name,
        albumId: activeAlbumId || undefined,
      });
      count += 1;
    }
    setStatusMsg(`Uploaded ${count} image(s).`);
    await refresh();
  }

  async function handleImportOutputs() {
    const res = await apiPost<{ imported: number }>('/gallery/import-outputs', {});
    setStatusMsg(res.imported > 0 ? `Imported ${res.imported} image(s) from outputs/.` : 'No new images found in outputs/.');
    await refresh();
  }

  async function toggleFavorite(img: GalleryImageItem) {
    await apiPatch(`/gallery/${img.id}`, { favorite: !img.favorite });
    await refresh();
  }

  async function renameImage(img: GalleryImageItem) {
    const next = window.prompt('Rename image:', img.title);
    if (!next || next.trim() === img.title) return;
    await apiPatch(`/gallery/${img.id}`, { title: next.trim() });
    await refresh();
  }

  async function editTags(img: GalleryImageItem) {
    const next = window.prompt('Comma-separated tags:', (img.tags || []).join(', '));
    if (next === null) return;
    const tags = next.split(',').map((t) => t.trim()).filter(Boolean);
    await apiPatch(`/gallery/${img.id}`, { tags });
    await refresh();
  }

  async function removeImage(img: GalleryImageItem) {
    if (!window.confirm(`Delete "${img.title}"?`)) return;
    await apiDelete(`/gallery/${img.id}`);
    if (editingImage?.id === img.id) setEditingImage(null);
    await refresh();
  }

  async function createAlbum() {
    if (!newAlbumName.trim()) return;
    await apiPost('/gallery/albums', { name: newAlbumName.trim() });
    setNewAlbumName('');
    await refresh();
  }

  function makeAttachment(img: GalleryImageItem): ImportedAttachment {
    return {
      id: crypto.randomUUID(),
      kind: 'image',
      name: img.title || img.filename,
      mime: img.mime,
      imageUrl: resolveGalleryUrl(img.url),
      source: 'gallery',
    };
  }

  // Load image into Photo Editor canvas
  useEffect(() => {
    if (!editingImage) return;
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => {
      imgElementRef.current = el;
      renderCanvas();
    };
    el.src = resolveGalleryUrl(editingImage.url);
  }, [editingImage]);

  useEffect(() => {
    if (editingImage) renderCanvas();
  }, [editor, strokes]);

  function renderCanvas() {
    const canvas = canvasRef.current;
    const img = imgElementRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rot = ((editor.rotation % 360) + 360) % 360;
    const swapped = rot === 90 || rot === 270;
    let baseW = swapped ? img.naturalHeight : img.naturalWidth;
    let baseH = swapped ? img.naturalWidth : img.naturalHeight;

    // Aspect ratio crop
    let targetW = baseW;
    let targetH = baseH;
    if (editor.cropRatio === '1:1') {
      const s = Math.min(baseW, baseH);
      targetW = s;
      targetH = s;
    } else if (editor.cropRatio === '16:9') {
      if (baseW / baseH > 16 / 9) targetW = Math.round(baseH * (16 / 9));
      else targetH = Math.round(baseW * (9 / 16));
    } else if (editor.cropRatio === '4:3') {
      if (baseW / baseH > 4 / 3) targetW = Math.round(baseH * (4 / 3));
      else targetH = Math.round(baseW * (3 / 4));
    }

    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(targetW, targetH));
    canvas.width = Math.max(1, Math.round(targetW * scale));
    canvas.height = Math.max(1, Math.round(targetH * scale));

    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.filter = [
      `brightness(${editor.brightness}%)`,
      `contrast(${editor.contrast}%)`,
      `saturate(${editor.saturate}%)`,
      `hue-rotate(${editor.hueRotate}deg)`,
      `blur(${editor.blur}px)`,
      `sepia(${editor.sepia}%)`,
      `grayscale(${editor.grayscale}%)`,
    ].join(' ');

    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.scale(editor.flipH ? -1 : 1, editor.flipV ? -1 : 1);

    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    // Draw freehand strokes
    for (const s of strokes) {
      if (s.points.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(s.points[0].x * canvas.width, s.points[0].y * canvas.height);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x * canvas.width, s.points[i].y * canvas.height);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Draw text overlay
    if (editor.overlayText.trim()) {
      ctx.save();
      ctx.font = `bold ${editor.overlaySize}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = editor.overlayColor;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.lineWidth = Math.max(2, editor.overlaySize / 10);
      const yPos = (editor.overlayY / 100) * canvas.height;
      ctx.strokeText(editor.overlayText, canvas.width / 2, yPos);
      ctx.fillText(editor.overlayText, canvas.width / 2, yPos);
      ctx.restore();
    }
  }

  function canvasCoords(e: React.MouseEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    };
  }

  async function saveEdited(saveAsCopy: boolean) {
    if (!editingImage || !canvasRef.current) return;
    setSavingEdit(true);
    try {
      const dataUrl = canvasRef.current.toDataURL('image/png');
      const res = await apiPost<{ image: GalleryImageItem }>(`/gallery/${editingImage.id}/replace`, {
        dataUrl,
        saveAsCopy,
      });
      setStatusMsg(saveAsCopy ? `Saved copy "${res.image.title}".` : `Updated "${res.image.title}".`);
      setEditingImage(null);
      setEditor(DEFAULT_EDITOR);
      setStrokes([]);
      await refresh();
    } catch (e: any) {
      setStatusMsg(`Save failed: ${e.message}`);
    } finally {
      setSavingEdit(false);
    }
  }

  function downloadEdited() {
    if (!canvasRef.current || !editingImage) return;
    const a = document.createElement('a');
    a.href = canvasRef.current.toDataURL('image/png');
    a.download = `${editingImage.title.replace(/\s+/g, '_')}_edited.png`;
    a.click();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div className="card-title" style={{ margin: 0 }}>
            <ImageIcon size={18} /> Image Gallery &amp; Photo Editor
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => handleFileUpload(e.target.files)}
            />
            <button className="btn btn-primary" onClick={() => fileInputRef.current?.click()}>
              <Upload size={14} /> Upload Images
            </button>
            <button className="btn" onClick={handleImportOutputs}>
              <RefreshCw size={14} /> Import from Outputs
            </button>
          </div>
        </div>

        {stats && (
          <div className="row" style={{ gap: 12, marginTop: 10, flexWrap: 'wrap', fontSize: 12 }}>
            <span className="badge badge-blue">{stats.totalImages} Images</span>
            <span className="badge badge-amber">{stats.favorites} Favorites</span>
            <span className="badge badge-green">{stats.totalAlbums} Albums</span>
            <span className="muted">Storage: {formatBytes(stats.totalBytes)}</span>
            {statusMsg && <span style={{ color: '#38bdf8' }}>{statusMsg}</span>}
          </div>
        )}
      </div>

      {editingImage ? (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="card-title" style={{ margin: 0 }}>
              <Sliders size={16} /> Editing: {editingImage.title}
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => { setEditor(DEFAULT_EDITOR); setStrokes([]); }}>Reset</button>
              <button className="btn" onClick={downloadEdited}><Download size={14} /> Download</button>
              <button className="btn" disabled={savingEdit} onClick={() => saveEdited(true)}>
                <Copy size={14} /> Save as Copy
              </button>
              <button className="btn btn-primary" disabled={savingEdit} onClick={() => saveEdited(false)}>
                <Save size={14} /> Replace Original
              </button>
              <button className="btn btn-danger" onClick={() => { setEditingImage(null); setStrokes([]); }}>
                <X size={14} /> Close
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 310px', gap: 14, alignItems: 'start' }}>
            <div style={{ background: '#050810', borderRadius: 10, padding: 12, display: 'flex', justifyContent: 'center', border: '1px solid var(--border)' }}>
              <canvas
                ref={canvasRef}
                style={{ maxWidth: '100%', maxHeight: 540, cursor: drawMode ? 'crosshair' : 'default', borderRadius: 6 }}
                onMouseDown={(e) => {
                  if (!drawMode) return;
                  drawingRef.current = true;
                  const pt = canvasCoords(e);
                  setStrokes((prev) => [...prev, { color: brushColor, size: brushSize, points: [pt] }]);
                }}
                onMouseMove={(e) => {
                  if (!drawMode || !drawingRef.current) return;
                  const pt = canvasCoords(e);
                  setStrokes((prev) => {
                    if (!prev.length) return prev;
                    const copy = [...prev];
                    const last = { ...copy[copy.length - 1], points: [...copy[copy.length - 1].points, pt] };
                    copy[copy.length - 1] = last;
                    return copy;
                  });
                }}
                onMouseUp={() => { drawingRef.current = false; }}
                onMouseLeave={() => { drawingRef.current = false; }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12 }}>
              <div>
                <div className="muted" style={{ marginBottom: 4 }}>Presets</div>
                <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                  {Object.entries(PRESETS).map(([name, vals]) => (
                    <button key={name} className="btn" style={{ padding: '3px 8px', fontSize: 11 }} onClick={() => setEditor((e) => ({ ...e, ...vals }))}>
                      {name}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="muted" style={{ marginBottom: 4 }}>Transform &amp; Crop</div>
                <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                  <button className="btn" onClick={() => setEditor((e) => ({ ...e, rotation: e.rotation - 90 }))}><RotateCcw size={13} /></button>
                  <button className="btn" onClick={() => setEditor((e) => ({ ...e, rotation: e.rotation + 90 }))}><RotateCw size={13} /></button>
                  <button className="btn" onClick={() => setEditor((e) => ({ ...e, flipH: !e.flipH }))}><FlipHorizontal size={13} /></button>
                  <button className="btn" onClick={() => setEditor((e) => ({ ...e, flipV: !e.flipV }))}><FlipVertical size={13} /></button>
                  <select className="input" style={{ width: 'auto', padding: '4px 6px', fontSize: 11 }} value={editor.cropRatio} onChange={(e) => setEditor((st) => ({ ...st, cropRatio: e.target.value as any }))}>
                    <option value="free">Crop: Free</option>
                    <option value="1:1">Crop: 1:1</option>
                    <option value="16:9">Crop: 16:9</option>
                    <option value="4:3">Crop: 4:3</option>
                  </select>
                </div>
              </div>

              {(
                [
                  ['Brightness', 'brightness', 20, 200],
                  ['Contrast', 'contrast', 20, 200],
                  ['Saturation', 'saturate', 0, 200],
                  ['Hue Rotate', 'hueRotate', -180, 180],
                  ['Blur', 'blur', 0, 12],
                  ['Sepia', 'sepia', 0, 100],
                  ['Grayscale', 'grayscale', 0, 100],
                ] as const
              ).map(([label, key, min, max]) => (
                <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span>{label}</span>
                    <span className="muted">{editor[key]}</span>
                  </div>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    value={editor[key]}
                    onChange={(e) => setEditor((st) => ({ ...st, [key]: Number(e.target.value) }))}
                  />
                </label>
              ))}

              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <span className="row" style={{ gap: 4 }}><Brush size={13} /> Freehand Draw</span>
                  <button className={`btn ${drawMode ? 'btn-primary' : ''}`} style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setDrawMode((v) => !v)}>
                    {drawMode ? 'Drawing ON' : 'Enable Brush'}
                  </button>
                </div>
                {drawMode && (
                  <div className="row" style={{ gap: 8 }}>
                    <input type="color" value={brushColor} onChange={(e) => setBrushColor(e.target.value)} />
                    <input type="range" min={2} max={24} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} style={{ flex: 1 }} />
                    <button className="btn" style={{ padding: '2px 6px', fontSize: 11 }} onClick={() => setStrokes((s) => s.slice(0, -1))}>Undo</button>
                  </div>
                )}
              </div>

              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                <div className="row" style={{ gap: 4, marginBottom: 4 }}><Type size={13} /> Text Overlay</div>
                <input
                  className="input"
                  placeholder="Optional caption / watermark..."
                  value={editor.overlayText}
                  onChange={(e) => setEditor((st) => ({ ...st, overlayText: e.target.value }))}
                />
                {editor.overlayText && (
                  <div className="row" style={{ gap: 8, marginTop: 6 }}>
                    <input type="color" value={editor.overlayColor} onChange={(e) => setEditor((st) => ({ ...st, overlayColor: e.target.value }))} />
                    <input type="range" min={16} max={96} value={editor.overlaySize} onChange={(e) => setEditor((st) => ({ ...st, overlaySize: Number(e.target.value) }))} style={{ flex: 1 }} title="Font size" />
                    <input type="range" min={10} max={95} value={editor.overlayY} onChange={(e) => setEditor((st) => ({ ...st, overlayY: Number(e.target.value) }))} style={{ flex: 1 }} title="Vertical position" />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button className={`btn ${!activeAlbumId && !onlyFavorites ? 'btn-primary' : ''}`} onClick={() => { setActiveAlbumId(''); setOnlyFavorites(false); }}>
                  All Photos
                </button>
                <button className={`btn ${onlyFavorites ? 'btn-primary' : ''}`} onClick={() => setOnlyFavorites((v) => !v)}>
                  <Star size={13} /> Favorites
                </button>
                {albums.map((alb) => (
                  <button
                    key={alb.id}
                    className={`btn ${activeAlbumId === alb.id ? 'btn-primary' : ''}`}
                    onClick={() => setActiveAlbumId(activeAlbumId === alb.id ? '' : alb.id)}
                  >
                    {alb.name} ({alb.imageIds.length})
                  </button>
                ))}
              </div>
              <div className="row" style={{ gap: 6 }}>
                <input
                  className="input"
                  style={{ width: 150, padding: '4px 8px', fontSize: 12 }}
                  placeholder="New album..."
                  value={newAlbumName}
                  onChange={(e) => setNewAlbumName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && createAlbum()}
                />
                <button className="btn" onClick={createAlbum}><FolderPlus size={13} /> Add Album</button>
              </div>
            </div>

            <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <div className="row" style={{ flex: 1, minWidth: 220, gap: 6 }}>
                <Search size={14} className="muted" />
                <input
                  className="input"
                  placeholder="Search by title, tags, or prompt..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              {stats?.topTags && stats.topTags.length > 0 && (
                <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                  {stats.topTags.slice(0, 8).map((t) => (
                    <button
                      key={t.tag}
                      className={`btn ${activeTag === t.tag ? 'btn-primary' : ''}`}
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      onClick={() => setActiveTag(activeTag === t.tag ? '' : t.tag)}
                    >
                      #{t.tag} ({t.count})
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {images.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', padding: 36 }}>
              <p className="muted">No images in your gallery yet. Upload images from your device or click "Import from Outputs".</p>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
              {images.map((img) => (
                <div key={img.id} className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ position: 'relative', aspectRatio: '4/3', background: '#050810', borderRadius: 8, overflow: 'hidden' }}>
                    <img
                      src={resolveGalleryUrl(img.url)}
                      alt={img.title}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                      onClick={() => { setEditingImage(img); setEditor(DEFAULT_EDITOR); setStrokes([]); }}
                    />
                    <button
                      className="btn"
                      style={{ position: 'absolute', top: 6, right: 6, padding: '3px 6px', background: 'rgba(0,0,0,0.6)' }}
                      onClick={() => toggleFavorite(img)}
                      title="Toggle favorite"
                    >
                      <Star size={13} color={img.favorite ? '#fbbf24' : '#cbd5e1'} fill={img.favorite ? '#fbbf24' : 'none'} />
                    </button>
                  </div>
                  <div className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
                    <strong style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'pointer' }} onClick={() => renameImage(img)} title="Click to rename">
                      {img.title}
                    </strong>
                    <span className="muted" style={{ fontSize: 11 }}>{formatBytes(img.sizeBytes)}</span>
                  </div>
                  <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                    {(img.tags || []).map((t) => (
                      <span key={t} className="badge badge-blue" style={{ fontSize: 10 }}>#{t}</span>
                    ))}
                    <button className="btn" style={{ padding: '1px 6px', fontSize: 10 }} onClick={() => editTags(img)}>+ Tag</button>
                  </div>
                  <div className="row" style={{ gap: 4, flexWrap: 'wrap', marginTop: 'auto' }}>
                    <button className="btn btn-primary" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => { setEditingImage(img); setEditor(DEFAULT_EDITOR); setStrokes([]); }}>
                      <Sliders size={12} /> Edit
                    </button>
                    {onImportToChat && (
                      <button className="btn" style={{ padding: '4px 7px', fontSize: 11 }} onClick={() => onImportToChat(makeAttachment(img))} title="Import into Agent Chat">
                        <MessageSquare size={12} /> Chat
                      </button>
                    )}
                    {onImportToDocs && (
                      <button className="btn" style={{ padding: '4px 7px', fontSize: 11 }} onClick={() => onImportToDocs(makeAttachment(img))} title="Insert into Docs">
                        <FileText size={12} /> Docs
                      </button>
                    )}
                    {onImportToCoding && (
                      <button className="btn" style={{ padding: '4px 7px', fontSize: 11 }} onClick={() => onImportToCoding(makeAttachment(img))} title="Import into Coding Session">
                        <Code2 size={12} /> Code
                      </button>
                    )}
                    <button className="btn btn-danger" style={{ padding: '4px 7px', fontSize: 11, marginLeft: 'auto' }} onClick={() => removeImage(img)} title="Delete">
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
