import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore, ALLOWED_COLLECTIONS, ARCHIVE_FILES } from '../server/store.mjs';

describe('server/store.mjs', () => {
  const tempDirs = [];

  function makeTempDir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-store-test-'));
    tempDirs.push(dir);
    return dir;
  }

  after(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('round-trips JSON via writeJson and readJson, with fallback on missing or corrupt files', () => {
    const dir = makeTempDir();
    const store = createStore(dir);

    assert.deepEqual(store.readJson('missing_file', { ok: false }), { ok: false });

    const sample = { title: 'Hello', items: [1, 2, 3] };
    store.writeJson('sample', sample);
    assert.deepEqual(store.readJson('sample', null), sample);

    fs.writeFileSync(path.join(dir, 'corrupt.json'), '{not valid json', 'utf-8');
    assert.deepEqual(store.readJson('corrupt', ['fallback']), ['fallback']);
  });

  it('validates collection names with isAllowedCollection and rejects invalid collections', () => {
    const dir = makeTempDir();
    const store = createStore(dir);

    assert.equal(store.isAllowedCollection('docs'), true);
    assert.equal(store.isAllowedCollection('story_bible'), true);
    assert.equal(store.isAllowedCollection('not_a_real_collection'), false);
    assert.equal(store.isAllowedCollection('../escape'), false);

    assert.throws(() => store.getCollection('invalid_col'), /Invalid collection/);
    assert.throws(() => store.setCollection('invalid_col', []), /Invalid collection/);
  });

  it('gets and sets allowed collections and invokes onCollectionWrite', () => {
    const dir = makeTempDir();
    const writes = [];
    const store = createStore(dir, {
      onCollectionWrite: (name, data) => writes.push({ name, data }),
    });

    assert.deepEqual(store.getCollection('docs'), []);

    const docs = [{ id: '1', title: 'Spec' }];
    store.setCollection('docs', docs);

    assert.deepEqual(store.getCollection('docs'), docs);
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0], { name: 'docs', data: docs });
  });

  it('keeps ALLOWED_COLLECTIONS and ARCHIVE_FILES consistent', () => {
    assert.ok(ALLOWED_COLLECTIONS instanceof Set);
    assert.ok(ALLOWED_COLLECTIONS.size > 0);
    assert.ok(Array.isArray(ARCHIVE_FILES));
    assert.ok(ARCHIVE_FILES.length > 0);

    const configFiles = new Set([
      '.colab_secrets.json',
      'setup_config.json',
      'llama_config.json',
      'section_models.json',
      'search_resources.json',
      'security_policy.json',
    ]);

    for (const file of ARCHIVE_FILES) {
      assert.ok(file.endsWith('.json'), `Expected .json archive entry: ${file}`);
      if (!configFiles.has(file)) {
        const colName = file.slice(0, -'.json'.length);
        assert.ok(
          ALLOWED_COLLECTIONS.has(colName),
          `Archive collection ${colName} must be in ALLOWED_COLLECTIONS`
        );
      }
    }
  });
});
