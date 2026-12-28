import React, { useEffect, useState } from 'react';
import { Image as ImageIcon, X } from 'lucide-react';
import { apiGet } from '../lib/api';
import { ImportedAttachment, resolveGalleryUrl } from '../lib/importBridge';
import type { GalleryImageItem } from './GalleryAndEditor';

export function GalleryPickerModal({
  open,
  onClose,
  onSelect,
  title = 'Import from Image Gallery',
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (att: ImportedAttachment) => void;
  title?: string;
}) {
  const [images, setImages] = useState<GalleryImageItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    apiGet<{ images: GalleryImageItem[] }>('/gallery/library')
      .then((res) => setImages(res.images || []))
      .catch(() => setImages([]))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.7)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
      onClick={onClose}
    >
      <div
        className="card"
        style={{ width: 'min(820px, 95vw)', maxHeight: '80vh', display: 'flex', flexDirection: 'column', gap: 12 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="card-title" style={{ margin: 0 }}>
            <ImageIcon size={16} /> {title}
          </div>
          <button className="btn" onClick={onClose}><X size={14} /></button>
        </div>

        <div style={{ overflowY: 'auto', flex: 1 }}>
          {loading ? (
            <p className="muted">Loading gallery...</p>
          ) : images.length === 0 ? (
            <p className="muted">Your Image Gallery is empty. Upload images in the Image Gallery &amp; Editor tab first.</p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
              {images.map((img) => (
                <button
                  key={img.id}
                  className="card"
                  style={{ padding: 6, textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 6 }}
                  onClick={() => {
                    onSelect({
                      id: crypto.randomUUID(),
                      kind: 'image',
                      name: img.title || img.filename,
                      mime: img.mime,
                      imageUrl: resolveGalleryUrl(img.url),
                      source: 'gallery',
                    });
                    onClose();
                  }}
                >
                  <img
                    src={resolveGalleryUrl(img.url)}
                    alt={img.title}
                    style={{ width: '100%', aspectRatio: '4/3', objectFit: 'cover', borderRadius: 6 }}
                  />
                  <span style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', width: '100%' }}>
                    {img.title}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
