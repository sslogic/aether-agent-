import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const MIME_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

const MAX_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB

function normalizeTags(tags) {
  if (!tags) return [];
  const list = Array.isArray(tags) ? tags : String(tags).split(',');
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const t = String(raw || '').trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

function parseDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') {
    throw new Error('dataUrl must be a string');
  }
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new Error('Invalid image dataUrl (expected base64 data:image/* URL)');
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const ext = MIME_TO_EXT[mimeType];
  if (!ext) {
    throw new Error(`Unsupported image MIME type: ${mimeType}`);
  }
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length) {
    throw new Error('Image data is empty');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error(`Image exceeds maximum size of ${MAX_IMAGE_BYTES} bytes`);
  }
  return { mimeType, ext, buffer };
}

function detectDimensions(buffer, mimeType) {
  try {
    if (mimeType === 'image/png' && buffer.length >= 24) {
      if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
        return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
      }
    }
    if (mimeType === 'image/gif' && buffer.length >= 10) {
      const sig = buffer.toString('ascii', 0, 6);
      if (sig === 'GIF87a' || sig === 'GIF89a') {
        return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
      }
    }
    if (mimeType === 'image/jpeg' && buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = buffer[offset + 1];
        if (marker === 0xd9 || marker === 0xda) break;
        const size = buffer.readUInt16BE(offset + 2);
        if (
          marker === 0xc0 ||
          marker === 0xc1 ||
          marker === 0xc2 ||
          marker === 0xc3
        ) {
          return {
            height: buffer.readUInt16BE(offset + 5),
            width: buffer.readUInt16BE(offset + 7),
          };
        }
        if (size < 2) break;
        offset += 2 + size;
      }
    }
  } catch {
    // Best-effort dimension detection
  }
  return { width: null, height: null };
}

export function createGalleryManager({ dataDir, store }) {
  if (!dataDir) throw new Error('createGalleryManager requires dataDir');
  if (!store) throw new Error('createGalleryManager requires store');

  const galleryDir = path.resolve(dataDir, 'gallery');

  function ensureGalleryDir() {
    if (!fs.existsSync(galleryDir)) {
      fs.mkdirSync(galleryDir, { recursive: true });
    }
  }

  function readItems() {
    const raw =
      typeof store.isAllowedCollection === 'function' && store.isAllowedCollection('gallery_items')
        ? store.getCollection('gallery_items')
        : store.readJson('gallery_items', []);
    return Array.isArray(raw) ? raw : [];
  }

  function writeItems(items) {
    if (typeof store.isAllowedCollection === 'function' && store.isAllowedCollection('gallery_items')) {
      store.setCollection('gallery_items', items);
    } else {
      store.writeJson('gallery_items', items);
    }
  }

  function getImageFilePath(filename) {
    if (typeof filename !== 'string' || !filename.trim()) {
      throw new Error('Invalid gallery filename');
    }
    if (
      filename.includes('\0') ||
      filename.includes('/') ||
      filename.includes('\\') ||
      filename.includes('..') ||
      path.basename(filename) !== filename
    ) {
      throw new Error('Path traversal detected in gallery filename');
    }
    const resolved = path.resolve(galleryDir, filename);
    const prefix = galleryDir.endsWith(path.sep) ? galleryDir : `${galleryDir}${path.sep}`;
    if (!resolved.startsWith(prefix)) {
      throw new Error('Gallery file path escapes gallery directory');
    }
    return resolved;
  }

  function listItems({ search, tag } = {}) {
    let items = readItems();
    const tagFilter = typeof tag === 'string' ? tag.trim().toLowerCase() : '';
    const searchFilter = typeof search === 'string' ? search.trim().toLowerCase() : '';

    if (tagFilter) {
      items = items.filter((item) =>
        Array.isArray(item.tags) && item.tags.some((t) => String(t).toLowerCase() === tagFilter)
      );
    }

    if (searchFilter) {
      items = items.filter((item) => {
        const title = String(item.title || '').toLowerCase();
        const prompt = String(item.prompt || '').toLowerCase();
        const source = String(item.source || '').toLowerCase();
        const tags = Array.isArray(item.tags) ? item.tags.join(' ').toLowerCase() : '';
        return (
          title.includes(searchFilter) ||
          prompt.includes(searchFilter) ||
          source.includes(searchFilter) ||
          tags.includes(searchFilter)
        );
      });
    }

    return [...items].sort((a, b) => {
      const ta = Date.parse(a.updatedAt || a.createdAt || '') || 0;
      const tb = Date.parse(b.updatedAt || b.createdAt || '') || 0;
      return tb - ta;
    });
  }

  function getItem(id) {
    if (!id) return null;
    const items = readItems();
    return items.find((item) => item.id === id) || null;
  }

  function saveImage({ dataUrl, title, tags, prompt, source, id, width, height } = {}) {
    ensureGalleryDir();
    const { mimeType, ext, buffer } = parseDataUrl(dataUrl);
    const detected = detectDimensions(buffer, mimeType);
    const finalWidth = typeof width === 'number' && width > 0 ? width : detected.width;
    const finalHeight = typeof height === 'number' && height > 0 ? height : detected.height;

    const items = readItems();
    const now = new Date().toISOString();
    const existingIdx = id ? items.findIndex((item) => item.id === id) : -1;

    if (existingIdx >= 0) {
      const existing = items[existingIdx];
      const nextFilename = `${existing.id}.${ext}`;
      const nextFilePath = getImageFilePath(nextFilename);
      fs.writeFileSync(nextFilePath, buffer);

      if (existing.filename && existing.filename !== nextFilename) {
        try {
          const oldPath = getImageFilePath(existing.filename);
          if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        } catch {
          // Ignore cleanup errors for stale filename
        }
      }

      const updated = {
        ...existing,
        title: title !== undefined && String(title).trim() ? String(title).trim() : existing.title,
        filename: nextFilename,
        mimeType,
        tags: tags !== undefined ? normalizeTags(tags) : existing.tags || [],
        prompt: prompt !== undefined ? String(prompt || '') : existing.prompt || '',
        source: source !== undefined ? String(source || '') : existing.source || 'editor',
        width: finalWidth,
        height: finalHeight,
        updatedAt: now,
      };
      items[existingIdx] = updated;
      writeItems(items);
      return updated;
    }

    const itemId = id && /^[a-zA-Z0-9_-]+$/.test(String(id)) ? String(id) : crypto.randomUUID();
    const filename = `${itemId}.${ext}`;
    const filePath = getImageFilePath(filename);
    fs.writeFileSync(filePath, buffer);

    const record = {
      id: itemId,
      title: String(title || '').trim() || `Image ${now.slice(0, 10)}`,
      filename,
      mimeType,
      tags: normalizeTags(tags),
      prompt: String(prompt || ''),
      source: String(source || 'upload'),
      width: finalWidth,
      height: finalHeight,
      createdAt: now,
      updatedAt: now,
    };

    items.unshift(record);
    writeItems(items);
    return record;
  }

  function deleteItem(id) {
    if (!id) return false;
    const items = readItems();
    const idx = items.findIndex((item) => item.id === id);
    if (idx < 0) return false;

    const [removed] = items.splice(idx, 1);
    if (removed?.filename) {
      try {
        const filePath = getImageFilePath(removed.filename);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {
        // Ignore file removal error if already missing
      }
    }
    writeItems(items);
    return true;
  }

  return {
    listItems,
    getItem,
    saveImage,
    deleteItem,
    getImageFilePath,
  };
}
