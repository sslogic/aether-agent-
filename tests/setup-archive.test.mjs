import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportSetupArchive, importSetupArchive } from '../server/setup-archive.mjs';

describe('server/setup-archive.mjs', () => {
  const tempDirs = [];

  function makeTempDir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-archive-test-'));
    tempDirs.push(dir);
    return dir;
  }

  after(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function seedDataDir(dir) {
    fs.writeFileSync(
      path.join(dir, 'setup_config.json'),
      JSON.stringify({ theme: 'dark', port: 3141 }, null, 2),
      'utf-8'
    );
    fs.writeFileSync(
      path.join(dir, 'story_bible.json'),
      JSON.stringify([{ id: 'sb-1', name: 'Aether' }], null, 2),
      'utf-8'
    );
  }

  it('round-trips a plaintext setup archive', () => {
    const srcDir = makeTempDir();
    const dstDir = makeTempDir();
    const archivePath = path.join(makeTempDir(), 'aetheragentData.dav');
    seedDataDir(srcDir);

    const exported = exportSetupArchive(srcDir, archivePath);
    assert.equal(exported.ok, true);
    assert.equal(exported.encrypted, false);
    assert.ok(exported.keys.includes('setup_config.json'));
    assert.ok(exported.keys.includes('story_bible.json'));

    const envelope = JSON.parse(fs.readFileSync(archivePath, 'utf-8'));
    assert.equal(envelope.format, 'aetheragentData');
    assert.equal(envelope.encrypted, false);

    const imported = importSetupArchive(dstDir, archivePath);
    assert.equal(imported.ok, true);
    assert.ok(imported.restored.includes('setup_config.json'));
    assert.ok(imported.restored.includes('story_bible.json'));

    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(dstDir, 'setup_config.json'), 'utf-8')),
      { theme: 'dark', port: 3141 }
    );
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(dstDir, 'story_bible.json'), 'utf-8')),
      [{ id: 'sb-1', name: 'Aether' }]
    );
  });

  it('round-trips an AES-256-GCM encrypted setup archive', () => {
    const srcDir = makeTempDir();
    const dstDir = makeTempDir();
    const archivePath = path.join(makeTempDir(), 'encrypted.dav');
    const passphrase = 'test-passphrase-123';
    seedDataDir(srcDir);

    const exported = exportSetupArchive(srcDir, archivePath, passphrase);
    assert.equal(exported.ok, true);
    assert.equal(exported.encrypted, true);

    const envelope = JSON.parse(fs.readFileSync(archivePath, 'utf-8'));
    assert.equal(envelope.format, 'aetheragentData');
    assert.equal(envelope.encrypted, true);
    assert.equal(envelope.data, undefined);
    assert.ok(envelope.salt && envelope.iv && envelope.tag && envelope.ciphertext);

    const imported = importSetupArchive(dstDir, archivePath, passphrase);
    assert.equal(imported.ok, true);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(dstDir, 'setup_config.json'), 'utf-8')),
      { theme: 'dark', port: 3141 }
    );
  });

  it('rejects missing passphrase with err.needsPassphrase = true', () => {
    const srcDir = makeTempDir();
    const dstDir = makeTempDir();
    const archivePath = path.join(makeTempDir(), 'encrypted.dav');
    seedDataDir(srcDir);

    exportSetupArchive(srcDir, archivePath, 'secret-pass');

    assert.throws(
      () => importSetupArchive(dstDir, archivePath, ''),
      (err) => err instanceof Error && err.needsPassphrase === true
    );
  });

  it('rejects wrong passphrase when decrypting', () => {
    const srcDir = makeTempDir();
    const dstDir = makeTempDir();
    const archivePath = path.join(makeTempDir(), 'encrypted.dav');
    seedDataDir(srcDir);

    exportSetupArchive(srcDir, archivePath, 'correct-pass');

    assert.throws(() => importSetupArchive(dstDir, archivePath, 'wrong-pass'));
  });

  it('rejects invalid archive format and missing files', () => {
    const dstDir = makeTempDir();
    const badPath = path.join(makeTempDir(), 'bad.dav');
    fs.writeFileSync(badPath, JSON.stringify({ format: 'unknownFormat', data: {} }), 'utf-8');

    assert.throws(
      () => importSetupArchive(dstDir, badPath),
      /Invalid aetheragentData\.dav file format/
    );

    assert.throws(
      () => importSetupArchive(dstDir, path.join(dstDir, 'does-not-exist.dav')),
      /Setup archive not found/
    );
  });
});
