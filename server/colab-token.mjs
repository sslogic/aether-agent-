import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '..', 'data');
const SECRETS_FILE = path.join(DATA_DIR, '.colab_secrets.json');

function buildColabSnippet({ hfToken, ngrokToken, ngrokDomain }) {
  return `import os, shutil, subprocess, time, requests
from huggingface_hub import list_repo_files, hf_hub_download

HF_TOKEN = "${hfToken}"
NGROK_TOKEN = "${ngrokToken}"
NGROK_DOMAIN = "${ngrokDomain}"

# 1. Install Ollama & ngrok if missing
if not shutil.which("ollama"):
    !apt-get -qq update && apt-get -qq install -y zstd pciutils
    !curl -fsSL https://ollama.com/install.sh | sh
!pip install -q pyngrok

# 2. Start Ollama if not running
try:
    requests.get("http://localhost:11434", timeout=2)
except Exception:
    with open("/tmp/ollama.log", "w") as log:
        subprocess.Popen(["ollama", "serve"], stdout=log, stderr=log)
    for _ in range(15):
        try:
            if requests.get("http://localhost:11434", timeout=2).status_code == 200:
                break
        except Exception:
            time.sleep(1)

# 3. Clean up any old model files FIRST to save space
!ollama rm qwen4-abliterated 2>/dev/null || true
!rm -rf /content/models

# 4. Download an ~18-20GB quant that fits 100% in L4 24GB VRAM
REPO = "mradermacher/Qwen4-35B-A3B-abliterated-GGUF"
files = [f for f in list_repo_files(REPO, token=HF_TOKEN) if f.endswith(".gguf") and "mmproj" not in f.lower()]
FILENAME = next((f for f in files if "IQ4_XS" in f or "Q3_K_M" in f or "Q3_K_L" in f), files[0])
print("Selected:", FILENAME)

gguf_path = hf_hub_download(repo_id=REPO, filename=FILENAME, local_dir="/content/models", token=HF_TOKEN)
with open("/content/Modelfile", "w") as f:
    f.write(f"FROM {gguf_path}\\n")

!ollama create qwen4-abliterated -f /content/Modelfile
!rm -rf /content/models
!ollama list

# 5. Start static ngrok tunnel (permanent URL, never changes!)
from pyngrok import ngrok, conf
try:
    ngrok.set_auth_token(NGROK_TOKEN)
except Exception:
    pass
ngrok_bin = conf.get_default().ngrok_path
print("LIVE STATIC ENDPOINT: https://" + NGROK_DOMAIN + "/v1")
!{ngrok_bin} http --url={NGROK_DOMAIN} --host-header=localhost:11434 11434
`;
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (ans) => {
      rl.close();
      resolve(ans.trim());
    });
  });
}

function cleanDomain(input) {
  return input
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
}

async function main() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  let saved = {};
  if (fs.existsSync(SECRETS_FILE)) {
    try {
      saved = JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf-8'));
    } catch {
      saved = {};
    }
  }

  let changed = false;
  if (!saved.hfToken) {
    saved.hfToken = await ask('First-time setup (1/3) — Paste your Hugging Face token (hf_...): ');
    changed = true;
  }
  if (!saved.ngrokToken) {
    saved.ngrokToken = await ask('First-time setup (2/3) — Paste your ngrok Authtoken: ');
    changed = true;
  }
  if (!saved.ngrokDomain) {
    const rawDomain = await ask('First-time setup (3/3) — Paste your static ngrok domain (e.g. your-name.ngrok-free.app): ');
    saved.ngrokDomain = cleanDomain(rawDomain);
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(SECRETS_FILE, JSON.stringify(saved, null, 2), 'utf-8');
    console.log('Saved credentials locally (you will not be asked again).');
  } else {
    console.log(`Loaded saved Colab + ngrok config (${saved.ngrokDomain}).`);
  }

  if (saved.ngrokDomain) {
    execFileSync(process.execPath, [path.join(__dirname, 'set-colab-url.mjs'), `https://${saved.ngrokDomain}`, 'qwen4-abliterated'], {
      stdio: 'inherit',
    });
  }

  const snippet = buildColabSnippet({
    hfToken: saved.hfToken || 'hf_PASTE_YOUR_TOKEN_HERE',
    ngrokToken: saved.ngrokToken || 'NGROK_TOKEN_HERE',
    ngrokDomain: saved.ngrokDomain || 'YOUR_STATIC_DOMAIN.ngrok-free.app',
  });

  try {
    execFileSync('clip', [], { input: snippet });
    console.log('Colab Qwen4 + static ngrok cell copied to your clipboard — press Ctrl+V and Run in Colab!');
  } catch {
    console.log('Could not copy to clipboard automatically.');
  }
}

main();
