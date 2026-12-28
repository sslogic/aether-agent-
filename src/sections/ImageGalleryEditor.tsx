import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brush,
  Code2,
  Crop,
  FileText,
  FlipHorizontal,
  FlipVertical,
  Image as ImageIcon,
  MessageSquare,
  RotateCcw,
  RotateCw,
  Save,
  Search,
  Sliders,
  Trash2,
  Undo2,
  Upload,
  X,
  CopyPlus,
  RefreshCw,
} from 'lucide-react';
import { apiDelete, apiGet, apiPost, SERVER_ORIGIN } from '../lib/api';

export interface GalleryItem {
  id: string;
  title: string;
  filename: string;
  mimeType: string;
  tags: string[];
  prompt: string;
  source: string;
  width: number | null;
  height: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ImageGalleryEditorProps {
  onImportToChat?: (item: any) => void;
  onImportToDocs?: (item: any) => void;
  onImportToCoding?: (item: any) => void;
}

interface FilterState {
  brightness: number;
  contrast: number;
  saturation: number;
  blur: number;
  grayscale: number;
  rotation: number; // 0, 90, 180, 270
  flipH: boolean;
  flipV: boolean;
}

interface Stroke {
  color: string;
  size: number;
  points: { x: number; y: number }[]; // normalized 0..1 relative to canvas
}

interface CropRect {
  x: number; // normalized 0..1
  y: number;
  w: number;
  h: number;
}

const DEFAULT_FILTERS: FilterState = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  blur: 0,
  grayscale: 0,
  rotation: 0,
  flipH: false,
  flipV: false,
};

function getGalleryFileUrl(filename: string): string {
  return `${SERVER_ORIGIN}/api/gallery/file/${encodeURIComponent(filename)}`;
}

function toImportPayload(item: GalleryItem, dataUrl?: string) {
  const imageUrl = dataUrl || getGalleryFileUrl(item.filename);
  return {
    ...item,
    kind: 'image' as const,
    name: item.title || item.filename,
    mime: dataUrl ? 'image/png' : item.mimeType,
    imageUrl,
    dataUrl: dataUrl || undefined,
    source: 'gallery' as const,
  };
}

export function ImageGalleryEditorSection({
  onImportToChat,
  onImportToDocs,
  onImportToCoding,
}: ImageGalleryEditorProps) {
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Gallery filters
  const [search, setSearch] = useState('');
  const [activeTag, setActiveTag] = useState('');

  // Editor state
  const [editingItem, setEditingItem] = useState<GalleryItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTags, setEditTags] = useState('');
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [drawMode, setDrawMode] = useState(false);
  const [brushColor, setBrushColor] = useState('#ef4444');
  const [brushSize, setBrushSize] = useState(6);
  const [cropMode, setCropMode] = useState(false);
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const [appliedCrop, setAppliedCrop] = useState<CropRect | null>(null);
  const [saving, setSaving] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const isDrawingRef = useRef(false);
  const cropStartRef = useRef<{ x: number; y: number } | null>(null);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (activeTag.trim()) params.set('tag', activeTag.trim());
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await apiGet<GalleryItem[] | { items: GalleryItem[] }>(`/gallery${qs}`);
      const list = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
      setItems(list);
    } catch (err: any) {
      setError(err?.message || 'Failed to load gallery items');
    } finally {
      setLoading(false);
    }
  }, [search, activeTag]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (Array.isArray(item.tags)) {
        item.tags.forEach((t) => set.add(t));
      }
    }
    return Array.from(set).sort();
  }, [items]);

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setStatusMsg(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
      await apiPost('/gallery', {
        dataUrl,
        title: file.name.replace(/\.[^.]+$/, ''),
        tags: ['upload'],
        source: 'upload',
      });
      setStatusMsg(`Uploaded "${file.name}"`);
      await loadItems();
    } catch (err: any) {
      setError(err?.message || 'Upload failed');
    }
  };

  const handleDelete = async (item: GalleryItem) => {
    setError(null);
    try {
      await apiDelete(`/gallery/${encodeURIComponent(item.id)}`);
      if (editingItem?.id === item.id) {
        setEditingItem(null);
      }
      setStatusMsg(`Deleted "${item.title}"`);
      await loadItems();
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    }
  };

  const openEditor = (item: GalleryItem) => {
    setEditingItem(item);
    setEditTitle(item.title || '');
    setEditTags(Array.isArray(item.tags) ? item.tags.join(', ') : '');
    setFilters(DEFAULT_FILTERS);
    setStrokes([]);
    setDrawMode(false);
    setCropMode(false);
    setCropRect(null);
    setAppliedCrop(null);
    setError(null);
    setStatusMsg(null);
  };

  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const img = loadedImageRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rot = ((filters.rotation % 360) + 360) % 360;
    const swapped = rot === 90 || rot === 270;
    const baseW = swapped ? img.naturalHeight : img.naturalWidth;
    const baseH = swapped ? img.naturalWidth : img.naturalHeight;

    // Compute source crop in rotated space
    const crop = appliedCrop || { x: 0, y: 0, w: 1, h: 1 };
    const outW = Math.max(1, Math.round(baseW * crop.w));
    const outH = Math.max(1, Math.round(baseH * crop.h));

    // Step 1: draw filtered & transformed full image onto an offscreen canvas
    const off = document.createElement('canvas');
    off.width = baseW;
    off.height = baseH;
    const octx = off.getContext('2d');
    if (!octx) return;

    octx.save();
    octx.filter = [
      `brightness(${filters.brightness}%)`,
      `contrast(${filters.contrast}%)`,
      `saturate(${filters.saturation}%)`,
      `blur(${filters.blur}px)`,
      `grayscale(${filters.grayscale}%)`,
    ].join(' ');
    octx.translate(baseW / 2, baseH / 2);
    octx.rotate((rot * Math.PI) / 180);
    octx.scale(filters.flipH ? -1 : 1, filters.flipV ? -1 : 1);
    octx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    octx.restore();

    // Step 2: blit cropped region onto visible canvas
    canvas.width = outW;
    canvas.height = outH;
    ctx.clearRect(0, 0, outW, outH);
    ctx.drawImage(
      off,
      Math.round(baseW * crop.x),
      Math.round(baseH * crop.y),
      outW,
      outH,
      0,
      0,
      outW,
      outH
    );

    // Step 3: draw freehand annotation strokes
    for (const stroke of strokes) {
      if (stroke.points.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * outW, stroke.points[0].y * outH);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * outW, stroke.points[i].y * outH);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Step 4: draw active crop selection overlay (preview only)
    if (cropMode && cropRect && cropRect.w > 0.01 && cropRect.h > 0.01) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(0, 0, outW, outH);
      const rx = cropRect.x * outW;
      const ry = cropRect.y * outH;
      const rw = cropRect.w * outW;
      const rh = cropRect.h * outH;
      ctx.clearRect(rx, ry, rw, rh);
      ctx.drawImage(
        off,
        Math.round(baseW * (crop.x + cropRect.x * crop.w)),
        Math.round(baseH * (crop.y + cropRect.y * crop.h)),
        Math.max(1, Math.round(rw)),
        Math.max(1, Math.round(rh)),
        rx,
        ry,
        rw,
        rh
      );
      ctx.strokeStyle = '#6366f1';
      ctx.lineWidth = Math.max(2, Math.round(outW / 300));
      ctx.setLineDash([8, 4]);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }
  }, [filters, strokes, appliedCrop, cropMode, cropRect]);

  useEffect(() => {
    if (!editingItem) {
      loadedImageRef.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedImageRef.current = img;
      renderCanvas();
    };
    img.onerror = () => {
      setError('Failed to load image into editor');
    };
    img.src = getGalleryFileUrl(editingItem.filename);
  }, [editingItem, renderCanvas]);

  useEffect(() => {
    if (editingItem && loadedImageRef.current) {
      renderCanvas();
    }
  }, [editingItem, renderCanvas]);

  const getNormalizedCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawMode && !cropMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedCoords(e);
    if (drawMode) {
      isDrawingRef.current = true;
      setStrokes((prev) => [...prev, { color: brushColor, size: brushSize, points: [pt] }]);
    } else if (cropMode) {
      cropStartRef.current = pt;
      setCropRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedCoords(e);
    if (drawMode && isDrawingRef.current) {
      setStrokes((prev) => {
        if (!prev.length) return prev;
        const next = [...prev];
        const last = next[next.length - 1];
        next[next.length - 1] = { ...last, points: [...last.points, pt] };
        return next;
      });
    } else if (cropMode && cropStartRef.current) {
      const start = cropStartRef.current;
      setCropRect({
        x: Math.min(start.x, pt.x),
        y: Math.min(start.y, pt.y),
        w: Math.abs(pt.x - start.x),
        h: Math.abs(pt.y - start.y),
      });
    }
  };

  const handleCanvasPointerUp = () => {
    isDrawingRef.current = false;
    cropStartRef.current = null;
  };

  const applyCrop = () => {
    if (!cropRect || cropRect.w < 0.02 || cropRect.h < 0.02) {
      setCropMode(false);
      setCropRect(null);
      return;
    }
    const base = appliedCrop || { x: 0, y: 0, w: 1, h: 1 };
    setAppliedCrop({
      x: base.x + cropRect.x * base.w,
      y: base.y + cropRect.y * base.h,
      w: cropRect.w * base.w,
      h: cropRect.h * base.h,
    });
    setCropRect(null);
    setCropMode(false);
    setStrokes([]);
  };

  const resetEditor = () => {
    setFilters(DEFAULT_FILTERS);
    setStrokes([]);
    setCropMode(false);
    setCropRect(null);
    setAppliedCrop(null);
  };

  const exportCanvasDataUrl = (): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    // Temporarily ensure crop overlay isn't baked in
    return canvas.toDataURL('image/png');
  };

  const saveEdited = async (overwrite: boolean) => {
    if (!editingItem) return;
    if (cropMode) setCropMode(false);
    const dataUrl = exportCanvasDataUrl();
    if (!dataUrl) return;
    setSaving(true);
    setError(null);
    setStatusMsg(null);
    try {
      const canvas = canvasRef.current;
      const res = await apiPost<{ item?: GalleryItem } & Partial<GalleryItem>>('/gallery', {
        id: overwrite ? editingItem.id : undefined,
        dataUrl,
        title: editTitle.trim() || (overwrite ? editingItem.title : `${editingItem.title} (edited)`),
        tags: editTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        prompt: editingItem.prompt || '',
        source: 'editor',
        width: canvas?.width || undefined,
        height: canvas?.height || undefined,
      });
      const saved = (res as any)?.item || res;
      setStatusMsg(overwrite ? `Overwrote "${saved.title}"` : `Saved new image "${saved.title}"`);
      await loadItems();
      if (saved?.id) {
        setEditingItem(saved as GalleryItem);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to save image');
    } finally {
      setSaving(false);
    }
  };

  const handleImportEdited = (target: 'chat' | 'docs' | 'coding') => {
    if (!editingItem) return;
    const dataUrl = exportCanvasDataUrl();
    if (!dataUrl) return;
    const payload = toImportPayload(
      { ...editingItem, title: editTitle.trim() || editingItem.title },
      dataUrl
    );
    if (target === 'chat') onImportToChat?.(payload);
    if (target === 'docs') onImportToDocs?.(payload);
    if (target === 'coding') onImportToCoding?.(payload);
    setStatusMsg(`Sent edited image to ${target}`);
  };

  return (
    <div className="flex flex-col h-full bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-zinc-800 bg-zinc-900/70">
        <div className="flex items-center gap-2">
          <ImageIcon className="w-5 h-5 text-indigo-400" />
          <h2 className="text-sm font-semibold tracking-wide">Image Gallery &amp; Editor</h2>
          <span className="text-xs text-zinc-400">({items.length})</span>
        </div>

        <div className="flex items-center gap-2">
          {editingItem && (
            <button
              onClick={() => setEditingItem(null)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700"
            >
              <X className="w-3.5 h-3.5" />
              Back to Gallery
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleUploadFile}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Image
          </button>
          <button
            onClick={loadItems}
            title="Refresh gallery"
            className="p-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Alerts */}
      {(error || statusMsg) && (
        <div className="px-4 py-2 text-xs flex items-center justify-between border-b border-zinc-800 bg-zinc-900/50">
          {error ? (
            <span className="text-red-400">{error}</span>
          ) : (
            <span className="text-emerald-400">{statusMsg}</span>
          )}
          <button
            onClick={() => {
              setError(null);
              setStatusMsg(null);
            }}
            className="text-zinc-400 hover:text-zinc-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content: Either Editor or Gallery */}
      {editingItem ? (
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          {/* Canvas Workspace */}
          <div className="flex-1 flex items-center justify-center p-4 bg-zinc-950 overflow-auto">
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              className={`max-w-full max-h-[70vh] rounded border border-zinc-800 shadow-lg bg-zinc-900 ${
                drawMode || cropMode ? 'cursor-crosshair touch-none' : 'cursor-default'
              }`}
            />
          </div>

          {/* Editor Sidebar */}
          <div className="w-full lg:w-80 border-t lg:border-t-0 lg:border-l border-zinc-800 bg-zinc-900/80 p-4 overflow-y-auto space-y-4">
            <div className="space-y-2">
              <label className="block text-xs text-zinc-400">Title</label>
              <input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded bg-zinc-950 border border-zinc-800 text-zinc-100 focus:outline-none focus:border-indigo-500"
              />
              <label className="block text-xs text-zinc-400">Tags (comma-separated)</label>
              <input
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
                placeholder="portrait, edited"
                className="w-full px-2.5 py-1.5 text-xs rounded bg-zinc-950 border border-zinc-800 text-zinc-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* Sliders */}
            <div className="space-y-2.5 pt-2 border-t border-zinc-800">
              <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
                <span className="flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-indigo-400" />
                  Adjustments
                </span>
                <button
                  onClick={resetEditor}
                  className="text-[11px] text-zinc-400 hover:text-zinc-200 underline"
                >
                  Reset All
                </button>
              </div>

              {(
                [
                  ['Brightness', 'brightness', 0, 200, '%'],
                  ['Contrast', 'contrast', 0, 200, '%'],
                  ['Saturation', 'saturation', 0, 200, '%'],
                  ['Blur', 'blur', 0, 20, 'px'],
                  ['Grayscale', 'grayscale', 0, 100, '%'],
                ] as const
              ).map(([label, key, min, max, unit]) => (
                <div key={key} className="space-y-1">
                  <div className="flex justify-between text-[11px] text-zinc-400">
                    <span>{label}</span>
                    <span>
                      {filters[key]}
                      {unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    value={filters[key]}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, [key]: Number(e.target.value) }))
                    }
                    className="w-full accent-indigo-500"
                  />
                </div>
              ))}
            </div>

            {/* Transforms */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <div className="text-xs font-medium text-zinc-300">Transform</div>
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  onClick={() => setFilters((f) => ({ ...f, rotation: (f.rotation + 270) % 360 }))}
                  title="Rotate 90° Left"
                  className="flex items-center justify-center py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setFilters((f) => ({ ...f, rotation: (f.rotation + 90) % 360 }))}
                  title="Rotate 90° Right"
                  className="flex items-center justify-center py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setFilters((f) => ({ ...f, flipH: !f.flipH }))}
                  title="Flip Horizontal"
                  className={`flex items-center justify-center py-1.5 rounded ${
                    filters.flipH ? 'bg-indigo-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                  }`}
                >
                  <FlipHorizontal className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setFilters((f) => ({ ...f, flipV: !f.flipV }))}
                  title="Flip Vertical"
                  className={`flex items-center justify-center py-1.5 rounded ${
                    filters.flipV ? 'bg-indigo-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                  }`}
                >
                  <FlipVertical className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Draw & Crop Tools */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <div className="text-xs font-medium text-zinc-300">Tools</div>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setDrawMode((d) => !d);
                    setCropMode(false);
                  }}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs rounded ${
                    drawMode ? 'bg-indigo-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                  }`}
                >
                  <Brush className="w-3.5 h-3.5" />
                  Draw
                </button>
                <button
                  onClick={() => {
                    setCropMode((c) => !c);
                    setDrawMode(false);
                    setCropRect(null);
                  }}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs rounded ${
                    cropMode ? 'bg-indigo-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" />
                  Crop
                </button>
              </div>

              {drawMode && (
                <div className="p-2.5 rounded bg-zinc-950 border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] text-zinc-400">Color</label>
                    <input
                      type="color"
                      value={brushColor}
                      onChange={(e) => setBrushColor(e.target.value)}
                      className="w-7 h-6 rounded bg-transparent border-0 cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-zinc-400">
                      <span>Brush Size</span>
                      <span>{brushSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={32}
                      value={brushSize}
                      onChange={(e) => setBrushSize(Number(e.target.value))}
                      className="w-full accent-indigo-500"
                    />
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => setStrokes((s) => s.slice(0, -1))}
                      disabled={!strokes.length}
                      className="flex-1 flex items-center justify-center gap-1 py-1 text-[11px] rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40"
                    >
                      <Undo2 className="w-3 h-3" />
                      Undo
                    </button>
                    <button
                      onClick={() => setStrokes([])}
                      disabled={!strokes.length}
                      className="flex-1 py-1 text-[11px] rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              )}

              {cropMode && (
                <div className="p-2.5 rounded bg-zinc-950 border border-zinc-800 space-y-2">
                  <p className="text-[11px] text-zinc-400">
                    Drag on the image to select a crop area.
                  </p>
                  <div className="flex gap-1.5">
                    <button
                      onClick={applyCrop}
                      disabled={!cropRect || cropRect.w < 0.02}
                      className="flex-1 py-1 text-xs rounded bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                    >
                      Apply Crop
                    </button>
                    <button
                      onClick={() => {
                        setCropMode(false);
                        setCropRect(null);
                      }}
                      className="flex-1 py-1 text-xs rounded bg-zinc-800 hover:bg-zinc-700"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Save Actions */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <div className="flex gap-2">
                <button
                  onClick={() => saveEdited(false)}
                  disabled={saving}
                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
                >
                  <CopyPlus className="w-3.5 h-3.5" />
                  Save as New
                </button>
                <button
                  onClick={() => saveEdited(true)}
                  disabled={saving}
                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  Overwrite
                </button>
              </div>
            </div>

            {/* Direct Import of Edited Image */}
            {(onImportToChat || onImportToDocs || onImportToCoding) && (
              <div className="space-y-1.5 pt-2 border-t border-zinc-800">
                <div className="text-xs font-medium text-zinc-300">Import Edited Image</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {onImportToChat && (
                    <button
                      onClick={() => handleImportEdited('chat')}
                      className="flex items-center justify-center gap-1 py-1.5 text-[11px] rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                    >
                      <MessageSquare className="w-3 h-3 text-indigo-400" />
                      Chat
                    </button>
                  )}
                  {onImportToDocs && (
                    <button
                      onClick={() => handleImportEdited('docs')}
                      className="flex items-center justify-center gap-1 py-1.5 text-[11px] rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                    >
                      <FileText className="w-3 h-3 text-emerald-400" />
                      Docs
                    </button>
                  )}
                  {onImportToCoding && (
                    <button
                      onClick={() => handleImportEdited('coding')}
                      className="flex items-center justify-center gap-1 py-1.5 text-[11px] rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                    >
                      <Code2 className="w-3 h-3 text-amber-400" />
                      Coding
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Search & Tag Filter Bar */}
          <div className="px-4 py-3 border-b border-zinc-800 bg-zinc-900/40 space-y-2">
            <div className="relative max-w-md">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by title, tag, or prompt..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-zinc-950 border border-zinc-800 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {allTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() => setActiveTag('')}
                  className={`px-2 py-0.5 text-[11px] rounded-full border ${
                    !activeTag
                      ? 'bg-indigo-600 border-indigo-500 text-white'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  All
                </button>
                {allTags.map((tag) => (
                  <button
                    key={tag}
                    onClick={() => setActiveTag((cur) => (cur === tag ? '' : tag))}
                    className={`px-2 py-0.5 text-[11px] rounded-full border ${
                      activeTag === tag
                        ? 'bg-indigo-600 border-indigo-500 text-white'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Thumbnail Grid */}
          <div className="flex-1 overflow-y-auto p-4">
            {items.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-zinc-500 gap-2 py-12">
                <ImageIcon className="w-10 h-10 opacity-40" />
                <p className="text-sm">No images in gallery yet.</p>
                <p className="text-xs">Upload a local image to get started.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="group rounded-lg border border-zinc-800 bg-zinc-900/70 overflow-hidden flex flex-col"
                  >
                    <div
                      onClick={() => openEditor(item)}
                      className="relative aspect-square bg-zinc-950 overflow-hidden cursor-pointer"
                    >
                      <img
                        src={getGalleryFileUrl(item.filename)}
                        alt={item.title}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    </div>

                    <div className="p-2.5 flex-1 flex flex-col gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-zinc-100 truncate">
                            {item.title}
                          </div>
                          {item.width && item.height && (
                            <div className="text-[10px] text-zinc-500">
                              {item.width} × {item.height}
                            </div>
                          )}
                        </div>
                        <button
                          onClick={() => handleDelete(item)}
                          title="Delete image"
                          className="p-1 rounded text-zinc-500 hover:text-red-400 hover:bg-zinc-800"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {Array.isArray(item.tags) && item.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {item.tags.slice(0, 4).map((t) => (
                            <span
                              key={t}
                              className="px-1.5 py-0.5 text-[10px] rounded bg-zinc-800 text-zinc-400"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="mt-auto pt-1 flex flex-wrap gap-1">
                        <button
                          onClick={() => openEditor(item)}
                          className="flex-1 flex items-center justify-center gap-1 py-1 px-2 text-[11px] rounded bg-indigo-600/90 hover:bg-indigo-500 text-white"
                        >
                          <Sliders className="w-3 h-3" />
                          Edit
                        </button>
                        {onImportToChat && (
                          <button
                            onClick={() => onImportToChat(toImportPayload(item))}
                            title="Send to Chat"
                            className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                          >
                            <MessageSquare className="w-3 h-3 text-indigo-400" />
                          </button>
                        )}
                        {onImportToDocs && (
                          <button
                            onClick={() => onImportToDocs(toImportPayload(item))}
                            title="Send to Docs"
                            className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                          >
                            <FileText className="w-3 h-3 text-emerald-400" />
                          </button>
                        )}
                        {onImportToCoding && (
                          <button
                            onClick={() => onImportToCoding(toImportPayload(item))}
                            title="Send to Coding"
                            className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                          >
                            <Code2 className="w-3 h-3 text-amber-400" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
