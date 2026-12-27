import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';

const ARCHIVE_FILES = [
  '.colab_secrets.json',
  'setup_config.json',
  'llama_config.json',
  'section_models.json',
  'code_projects.json',
  'search_resources.json',
  'face_profiles.json',
  'story_bible.json',
  'roleplay_sessions.json',
  'colab_presets.json',
];

export function exportSetupArchive(dataDir, targetPath, passphrase = '') {
  const payload = {};
  for (const name of ARCHIVE_FILES) {
    const full = path.join(dataDir, name);
    if (fs.existsSync(full)) {
      try {
        payload[name] = JSON.parse(fs.readFileSync(full, 'utf-8'));
      } catch {
        // skip corrupt files
      }
    }
  }

  let envelope;
  if (passphrase && passphrase.trim()) {
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = crypto.scryptSync(passphrase.trim(), salt, 32);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = Buffer.from(JSON.stringify(payload), 'utf-8');
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    envelope = {
      format: 'aetheragentData',
      version: 1,
      encrypted: true,
      exportedAt: new Date().toISOString(),
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: encrypted.toString('base64'),
    };
  } else {
    envelope = {
      format: 'aetheragentData',
      version: 1,
      encrypted: false,
      exportedAt: new Date().toISOString(),
      data: payload,
    };
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, JSON.stringify(envelope, null, 2), 'utf-8');
  return { ok: true, path: targetPath, encrypted: Boolean(passphrase && passphrase.trim()), keys: Object.keys(payload) };
}

export function importSetupArchive(dataDir, sourcePath, passphrase = '') {
  if (!fs.existsSync(sourcePath)) throw new Error(`Setup archive not found: ${sourcePath}`);
  const raw = JSON.parse(fs.readFileSync(sourcePath, 'utf-8'));
  if (raw.format !== 'aetheragentData') throw new Error('Invalid aetheragentData.dav file format.');

  let payload;
  if (raw.encrypted) {
    if (!passphrase || !passphrase.trim()) {
      const err = new Error('This aetheragentData.dav file is encrypted. Please enter your passphrase.');
      err.needsPassphrase = true;
      throw err;
    }
    const salt = Buffer.from(raw.salt, 'base64');
    const iv = Buffer.from(raw.iv, 'base64');
    const tag = Buffer.from(raw.tag, 'base64');
    const ciphertext = Buffer.from(raw.ciphertext, 'base64');
    const key = crypto.scryptSync(passphrase.trim(), salt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf-8');
    payload = JSON.parse(decrypted);
  } else {
    payload = raw.data || {};
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const restored = [];
  for (const [name, content] of Object.entries(payload)) {
    const safeName = path.basename(name);
    fs.writeFileSync(path.join(dataDir, safeName), JSON.stringify(content, null, 2), 'utf-8');
    restored.push(safeName);
  }
  return { ok: true, restored };
}

export function searchForSetupArchives() {
  const home = os.homedir();
  const dirs = [
    path.join(home, 'Documents'),
    path.join(home, 'Desktop'),
    path.join(home, 'Downloads'),
    home,
  ];
  const found = [];
  const seen = new Set();
  for (const d of dirs) {
    if (!fs.existsSync(d)) continue;
    for (const candidate of ['aetheragentData.dav', 'aetheragentsData.dav']) {
      const full = path.join(d, candidate);
      if (fs.existsSync(full) && !seen.has(full.toLowerCase())) {
        seen.add(full.toLowerCase());
        const st = fs.statSync(full);
        found.push({ path: full, sizeKB: Math.max(1, Math.round(st.size / 1024)), mtime: st.mtimeMs });
      }
    }
  }
  return found;
}
