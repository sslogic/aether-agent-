import fs from 'fs';
import path from 'path';

const IGNORED_DIRS = new Set(['.obsidian', '.trash', '.git', 'node_modules']);
const MIRRORED_COLLECTIONS = new Set(['story_bible', 'journal', 'docs', 'brainstorm_notes']);

export const OBSIDIAN_TOOLS = [
  {
    name: 'obsidian_search',
    description: 'Search the user Obsidian vault for relevant notes by keyword, title, tag, or wikilink.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query keywords' },
        limit: { type: 'number', description: 'Max notes to return (default 5)' },
      },
      required: ['query'],
    },
    requiresApproval: false,
  },
  {
    name: 'obsidian_read',
    description: 'Read the full Markdown content of a specific note in the Obsidian vault by its relative path.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path to the .md note inside the vault' },
      },
      required: ['path'],
    },
    requiresApproval: false,
  },
  {
    name: 'obsidian_write_memory',
    description: 'Save a distilled long-term memory note into Aether/Memory/ inside the Obsidian vault.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Note title (becomes the filename)' },
        content: { type: 'string', description: 'Markdown body of the memory note' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Optional tags' },
      },
      required: ['title', 'content'],
    },
    requiresApproval: true,
  },
];

export function getObsidianConfig(setupConfig = {}) {
  const vaultPath = typeof setupConfig.obsidianVaultPath === 'string' ? setupConfig.obsidianVaultPath.trim() : '';
  return {
    vaultPath,
    enabled: Boolean(vaultPath && fs.existsSync(vaultPath)),
    autoLog: setupConfig.obsidianAutoLog !== false,
    memoryEnabled: setupConfig.obsidianMemoryEnabled !== false,
    mirrorCollections: Boolean(setupConfig.obsidianMirrorCollections),
  };
}

function safeSlug(name) {
  return String(name || 'note')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 80) || 'note';
}

function resolveInsideVault(vaultPath, relPath) {
  const root = path.resolve(vaultPath);
  const full = path.resolve(root, relPath);
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new Error('Path escapes Obsidian vault root.');
  }
  return full;
}

export function buildObsidianUri(vaultPath, relPath) {
  const vaultName = path.basename(vaultPath);
  const fileParam = relPath.replace(/\\/g, '/').replace(/\.md$/i, '');
  return `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodeURIComponent(fileParam)}`;
}

export function ensureObsidianFolders(vaultPath) {
  if (!vaultPath || !fs.existsSync(vaultPath)) return false;
  for (const sub of ['Aether/Logs', 'Aether/Memory']) {
    const dir = path.join(vaultPath, sub);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
  return true;
}

export function appendSessionLog({
  vaultPath,
  section = 'chat',
  provider = 'local',
  model = 'local-model',
  userPrompt = '',
  assistantReply = '',
  toolTraces = [],
}) {
  if (!ensureObsidianFolders(vaultPath)) return null;
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = now.toISOString().slice(11, 19);
  const relPath = path.join('Aether', 'Logs', `${dateStr}.md`);
  const fullPath = path.join(vaultPath, relPath);

  if (!fs.existsSync(fullPath)) {
    const frontmatter = [
      '---',
      `date: ${dateStr}`,
      'source: aether-agentic-studio',
      'tags: [aether, log]',
      '---',
      '',
      `# Aether Activity Log — ${dateStr}`,
      '',
    ].join('\n');
    fs.writeFileSync(fullPath, frontmatter, 'utf-8');
  }

  const lines = [
    `## ${timeStr} UTC · \`${section}\` (${provider} / ${model})`,
    '',
  ];
  if (userPrompt) {
    lines.push('**Prompt:**', '', userPrompt.trim().slice(0, 2000), '');
  }
  if (Array.isArray(toolTraces) && toolTraces.length > 0) {
    lines.push('**Tool Calls:**');
    for (const t of toolTraces) {
      lines.push(`- \`${t.name}\` (${t.source || 'tool'}): ${t.status || 'ok'}`);
    }
    lines.push('');
  }
  if (assistantReply) {
    lines.push('**Reply:**', '', assistantReply.trim().slice(0, 4000), '');
  }
  lines.push('---', '');

  fs.appendFileSync(fullPath, lines.join('\n'), 'utf-8');
  return { relPath, obsidianUri: buildObsidianUri(vaultPath, relPath) };
}

function collectMarkdownFiles(dir, rootDir, acc = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectMarkdownFiles(full, rootDir, acc);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      acc.push({ full, rel: path.relative(rootDir, full).replace(/\\/g, '/') });
    }
  }
  return acc;
}

function parseFrontmatterTags(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return [];
  const tagLine = m[1].match(/^tags:\s*(.+)$/m);
  if (!tagLine) return [];
  return tagLine[1]
    .replace(/[\[\]]/g, '')
    .split(/[,\s]+/)
    .map((t) => t.replace(/^#/, '').trim().toLowerCase())
    .filter(Boolean);
}

export function searchVaultNotes({ vaultPath, query, limit = 5 }) {
  if (!vaultPath || !fs.existsSync(vaultPath) || !query || !query.trim()) return [];
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9_-]+/)
    .filter((t) => t.length >= 2);
  if (terms.length === 0) return [];

  const files = collectMarkdownFiles(vaultPath, vaultPath);
  const scored = [];

  for (const file of files) {
    let raw;
    try {
      raw = fs.readFileSync(file.full, 'utf-8');
    } catch {
      continue;
    }
    const lower = raw.toLowerCase();
    const title = path.basename(file.rel, '.md');
    const titleLower = title.toLowerCase();
    const tags = parseFrontmatterTags(raw);
    const wikilinks = Array.from(raw.matchAll(/\[\[([^\]]+)\]\]/g)).map((m) => m[1].toLowerCase());

    let score = 0;
    for (const term of terms) {
      if (titleLower.includes(term)) score += 6;
      if (tags.some((t) => t.includes(term))) score += 5;
      if (wikilinks.some((w) => w.includes(term))) score += 4;
      let idx = 0;
      let hits = 0;
      while ((idx = lower.indexOf(term, idx)) !== -1 && hits < 10) {
        hits++;
        idx += term.length;
      }
      score += hits;
    }

    if (score > 0) {
      const firstHit = terms
        .map((t) => lower.indexOf(t))
        .filter((i) => i >= 0)
        .sort((a, b) => a - b)[0] ?? 0;
      const start = Math.max(0, firstHit - 120);
      const snippet = raw.slice(start, start + 420).replace(/\s+/g, ' ').trim();
      scored.push({
        relPath: file.rel,
        title,
        score,
        snippet,
        obsidianUri: buildObsidianUri(vaultPath, file.rel),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, Math.min(20, Number(limit) || 5)));
}

export function readVaultNote({ vaultPath, relPath }) {
  if (!vaultPath || !fs.existsSync(vaultPath)) {
    throw new Error('Obsidian vault path is not configured or does not exist.');
  }
  const full = resolveInsideVault(vaultPath, relPath);
  if (!fs.existsSync(full)) {
    throw new Error(`Note not found: ${relPath}`);
  }
  return {
    relPath: relPath.replace(/\\/g, '/'),
    content: fs.readFileSync(full, 'utf-8'),
    obsidianUri: buildObsidianUri(vaultPath, relPath),
  };
}

export function writeMemoryNote({ vaultPath, title, content, tags = [] }) {
  if (!ensureObsidianFolders(vaultPath)) {
    throw new Error('Obsidian vault path is not configured or does not exist.');
  }
  const slug = safeSlug(title);
  const relPath = path.join('Aether', 'Memory', `${slug}.md`);
  const fullPath = resolveInsideVault(vaultPath, relPath);
  const tagList = Array.from(new Set(['aether', 'memory', ...(Array.isArray(tags) ? tags : [])]));
  const body = [
    '---',
    `title: "${String(title || slug).replace(/"/g, '\\"')}"`,
    `updated: ${new Date().toISOString()}`,
    'source: aether-memory',
    `tags: [${tagList.join(', ')}]`,
    '---',
    '',
    `# ${title || slug}`,
    '',
    String(content || '').trim(),
    '',
  ].join('\n');
  fs.writeFileSync(fullPath, body, 'utf-8');
  return {
    relPath: relPath.replace(/\\/g, '/'),
    obsidianUri: buildObsidianUri(vaultPath, relPath),
  };
}

export function mirrorCollectionToObsidian({ vaultPath, name, data }) {
  if (!vaultPath || !fs.existsSync(vaultPath) || !MIRRORED_COLLECTIONS.has(name)) return;
  const colDir = path.join(vaultPath, 'Aether', 'Collections');
  if (!fs.existsSync(colDir)) fs.mkdirSync(colDir, { recursive: true });
  const filePath = path.join(colDir, `${name}.md`);
  const md = [
    '---',
    `collection: ${name}`,
    `updated: ${new Date().toISOString()}`,
    'tags: [aether, collection]',
    '---',
    '',
    `# Aether Collection: ${name}`,
    '',
    '```json',
    JSON.stringify(data, null, 2),
    '```',
    '',
  ].join('\n');
  fs.writeFileSync(filePath, md, 'utf-8');
}

export function executeObsidianTool(vaultPath, name, args = {}) {
  if (name === 'obsidian_search') {
    const results = searchVaultNotes({ vaultPath, query: args.query, limit: args.limit });
    return { ok: true, results };
  }
  if (name === 'obsidian_read') {
    const note = readVaultNote({ vaultPath, relPath: args.path });
    return { ok: true, ...note };
  }
  if (name === 'obsidian_write_memory') {
    const saved = writeMemoryNote({
      vaultPath,
      title: args.title,
      content: args.content,
      tags: args.tags,
    });
    return { ok: true, ...saved };
  }
  throw new Error(`Unknown Obsidian tool: ${name}`);
}
