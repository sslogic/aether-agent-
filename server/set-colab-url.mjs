import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '..', 'data');

const rawUrl = (process.argv[2] || '').trim();
const modelName = (process.argv[3] || 'qwen4-abliterated').trim();

if (!rawUrl) {
  console.log('No URL provided — keeping existing endpoint configuration.');
  process.exit(0);
}

let normalized = rawUrl.replace(/\/+$/, '');
if (!normalized.startsWith('http://') && !normalized.startsWith('https://')) {
  normalized = `https://${normalized}`;
}
if (!normalized.endsWith('/v1')) {
  normalized = `${normalized}/v1`;
}

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// 1. Update llama_config.json
const llamaConfigPath = path.join(DATA_DIR, 'llama_config.json');
let llamaConfig = {};
if (fs.existsSync(llamaConfigPath)) {
  try {
    llamaConfig = JSON.parse(fs.readFileSync(llamaConfigPath, 'utf-8'));
  } catch {
    llamaConfig = {};
  }
}
llamaConfig.endpoint = normalized;
llamaConfig.autoLoadOnStartup = false;
fs.writeFileSync(llamaConfigPath, JSON.stringify(llamaConfig, null, 2), 'utf-8');

// 2. Update section_models.json for all LLM sections
const sectionModelsPath = path.join(DATA_DIR, 'section_models.json');
let sectionModels = {};
if (fs.existsSync(sectionModelsPath)) {
  try {
    sectionModels = JSON.parse(fs.readFileSync(sectionModelsPath, 'utf-8'));
  } catch {
    sectionModels = {};
  }
}

const LLM_SECTIONS = ['chat', 'docs', 'osint', 'face', 'journal', 'books', 'brainstorm', 'coding'];
for (const key of LLM_SECTIONS) {
  sectionModels[key] = {
    provider: 'colab-ollama',
    endpoint: normalized,
    model: modelName,
  };
}
fs.writeFileSync(sectionModelsPath, JSON.stringify(sectionModels, null, 2), 'utf-8');

console.log(`Updated Aether Studio LLM endpoint -> ${normalized} (model: ${modelName})`);
