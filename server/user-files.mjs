import fs from 'fs';
import path from 'path';
import os from 'os';

export const USER_AETHER_DOCS = path.join(os.homedir(), 'Documents', 'Aether');

const SUBDIRS = [
  'characters',
  'locations',
  'books',
  'coding',
  'brainstorming',
  'images',
  'video',
  'journals',
  'docs',
  'research',
  'osint',
];

export function ensureUserAetherFolders() {
  for (const sub of SUBDIRS) {
    fs.mkdirSync(path.join(USER_AETHER_DOCS, sub), { recursive: true });
  }
}

function safeName(name, fallback = 'untitled') {
  const clean = String(name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return clean || fallback;
}

function formatTimestampFilename(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const pad = (n) => String(n).padStart(2, '0');
  const mm = pad(valid.getMonth() + 1);
  const dd = pad(valid.getDate());
  const yyyy = valid.getFullYear();
  const hh = pad(valid.getHours());
  const min = pad(valid.getMinutes());
  const ss = pad(valid.getSeconds());
  return `${mm}_${dd}_${yyyy}_${hh}_${min}_${ss}.txt`;
}

export function syncCollectionToUserDocs(collection, payload) {
  try {
    ensureUserAetherFolders();

    if (collection === 'story_bible' && payload && typeof payload === 'object') {
      for (const c of payload.characters || []) {
        const file = path.join(USER_AETHER_DOCS, 'characters', `${safeName(c.name, c.id)}.json`);
        fs.writeFileSync(file, JSON.stringify(c, null, 2), 'utf-8');
      }
      for (const l of payload.locations || []) {
        const file = path.join(USER_AETHER_DOCS, 'locations', `${safeName(l.name, l.id)}.json`);
        fs.writeFileSync(file, JSON.stringify(l, null, 2), 'utf-8');
      }
    }

    if (collection === 'books' && Array.isArray(payload)) {
      for (const b of payload) {
        const bookDir = path.join(USER_AETHER_DOCS, 'books', safeName(b.title, b.id));
        fs.mkdirSync(bookDir, { recursive: true });
        for (let i = 0; i < (b.chapters || []).length; i++) {
          const ch = b.chapters[i];
          const chFile = path.join(bookDir, `${safeName(ch.title, `Chapter_${i + 1}`)}.txt`);
          fs.writeFileSync(chFile, ch.body || ch.content || '', 'utf-8');
        }
      }
    }

    if (collection === 'journal' && Array.isArray(payload)) {
      for (const entry of payload) {
        const fname = entry._fileName || formatTimestampFilename(entry.createdAt || entry.date);
        const file = path.join(USER_AETHER_DOCS, 'journals', fname);
        const text = [
          entry.title ? `Title: ${entry.title}` : '',
          entry.date ? `Date: ${entry.date}` : '',
          entry.mood ? `Mood: ${entry.mood}` : '',
          '',
          entry.body || entry.content || '',
        ].join('\n').trim();
        fs.writeFileSync(file, text, 'utf-8');
      }
    }

    if (collection === 'docs' && Array.isArray(payload)) {
      for (const doc of payload) {
        const file = path.join(USER_AETHER_DOCS, 'docs', `${safeName(doc.title, doc.id)}.txt`);
        fs.writeFileSync(file, doc.content || doc.body || '', 'utf-8');
      }
    }

    if (collection === 'brainstorm_notes' && Array.isArray(payload)) {
      for (const idea of payload) {
        const file = path.join(USER_AETHER_DOCS, 'brainstorming', `${safeName(idea.title, idea.id)}.txt`);
        fs.writeFileSync(file, `[${idea.category || 'Idea'}] ${idea.title}\n\n${idea.notes || ''}`, 'utf-8');
      }
    }

    if (collection === 'research_reports' && Array.isArray(payload)) {
      for (const report of payload) {
        const file = path.join(USER_AETHER_DOCS, 'research', `${safeName(report.query, report.id)}.md`);
        fs.writeFileSync(file, report.report || '', 'utf-8');
      }
    }

    if (collection === 'osint_cases' && Array.isArray(payload)) {
      for (const item of payload) {
        const file = path.join(USER_AETHER_DOCS, 'osint', `${safeName(item.title || item.query, item.id)}.json`);
        fs.writeFileSync(file, JSON.stringify(item, null, 2), 'utf-8');
      }
    }
  } catch {
    // non-fatal mirror error
  }
}
