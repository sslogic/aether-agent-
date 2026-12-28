import fs from 'fs';
import path from 'path';

const COLLECTION_REGISTRY = [
  { name: 'docs', archive: false },
  { name: 'sheets', archive: false },
  { name: 'journal', archive: false },
  { name: 'books', archive: false },
  { name: 'story_bible', archive: true },
  { name: 'roleplay_sessions', archive: true },
  { name: 'colab_presets', archive: true },
  { name: 'osint_cases', archive: false },
  { name: 'face_profiles', archive: true },
  { name: 'brainstorm_notes', archive: false },
  { name: 'code_projects', archive: true },
  { name: 'code_threads', archive: false },
  { name: 'mcp_servers', archive: true },
  { name: 'research_reports', archive: true },
  { name: 'security_audit', archive: false },
  { name: 'gallery_images', archive: true },
  { name: 'gallery_albums', archive: true },
  { name: 'gallery_items', archive: false },
  { name: 'search_learning', archive: true },
  { name: 'agent_memory', archive: true },
  { name: 'agent_skills', archive: true },
];

const CONFIG_ARCHIVE_FILES = [
  '.colab_secrets.json',
  'setup_config.json',
  'llama_config.json',
  'section_models.json',
  'search_resources.json',
  'security_policy.json',
];

export const ALLOWED_COLLECTIONS = new Set(COLLECTION_REGISTRY.map((c) => c.name));

export const ARCHIVE_FILES = [
  ...CONFIG_ARCHIVE_FILES,
  ...COLLECTION_REGISTRY.filter((c) => c.archive).map((c) => `${c.name}.json`),
];

export function createStore(dataDir, { onCollectionWrite = () => {} } = {}) {
  function readJson(name, fallback) {
    const file = path.join(dataDir, `${name}.json`);
    if (!fs.existsSync(file)) return fallback;
    try {
      return JSON.parse(fs.readFileSync(file, 'utf-8'));
    } catch {
      return fallback;
    }
  }

  function writeJson(name, data) {
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    const file = path.join(dataDir, `${name}.json`);
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8');
  }

  function isAllowedCollection(name) {
    return ALLOWED_COLLECTIONS.has(name);
  }

  function getCollection(name) {
    if (!isAllowedCollection(name)) {
      throw new Error(`Invalid collection: ${name}`);
    }
    return readJson(name, []);
  }

  function setCollection(name, data) {
    if (!isAllowedCollection(name)) {
      throw new Error(`Invalid collection: ${name}`);
    }
    writeJson(name, data);
    onCollectionWrite(name, data);
  }

  return {
    readJson,
    writeJson,
    isAllowedCollection,
    getCollection,
    setCollection,
  };
}
