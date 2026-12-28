import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { searchWorkspaceFiles, previewFileDiff } from '../server/coding-agent.mjs';
import { createSearchLearner } from '../server/search-learning.mjs';
import { createGalleryManager } from '../server/gallery.mjs';
import { createStore } from '../server/store.mjs';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('searchWorkspaceFiles finds filename and content matches', () => {
  const dir = makeTempDir('aether-code-search-');
  try {
    fs.writeFileSync(path.join(dir, 'hello-world.js'), 'const greeting = "odysseus";\nconsole.log(greeting);\n', 'utf-8');
    fs.writeFileSync(path.join(dir, 'other.txt'), 'nothing special here\n', 'utf-8');

    const byName = searchWorkspaceFiles(dir, 'hello-world');
    assert.ok(byName.matches.some((m) => m.matchType === 'filename' && m.relativePath.includes('hello-world.js')));

    const byContent = searchWorkspaceFiles(dir, 'odysseus');
    assert.ok(byContent.matches.some((m) => m.matchType === 'content' && m.line === 1 && m.text.includes('odysseus')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('previewFileDiff previews content replacement and target/replacement edits', () => {
  const dir = makeTempDir('aether-code-diff-');
  try {
    const filePath = path.join(dir, 'sample.js');
    fs.writeFileSync(filePath, 'const a = 1;\nconst b = 2;\n', 'utf-8');

    const diff1 = previewFileDiff(filePath, { content: 'const a = 1;\nconst b = 42;\n' });
    assert.equal(diff1.ok, true);
    assert.equal(diff1.hasChanges, true);
    assert.ok(diff1.added >= 1);
    assert.ok(diff1.removed >= 1);

    const diff2 = previewFileDiff(filePath, { target: 'const a = 1;', replacement: 'const a = 99;' });
    assert.equal(diff2.ok, true);
    assert.equal(diff2.hasChanges, true);
    assert.ok(diff2.lines.some((l) => l.type === 'add' && l.text.includes('const a = 99;')));
    assert.ok(diff2.diffText.includes('const a = 99;'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createSearchLearner ranks results, records outcomes, and caches searches', () => {
  const dir = makeTempDir('aether-search-learn-');
  try {
    const store = createStore(dir);
    const learner = createSearchLearner(store);

    // Record positive outcome for good.org and negative for spam.example
    learner.recordOutcome({ domain: 'good.org', query: 'local llm', cited: true, helpful: true, success: true });
    learner.recordOutcome({ domain: 'good.org', query: 'local llm', cited: true, helpful: true, success: true });
    learner.recordOutcome({ domain: 'spam.example', query: 'local llm', cited: false, helpful: false, success: false });

    const ranked = learner.rankResults('local llm', [
      { title: 'Spam', url: 'https://spam.example/a', snippet: 'Enable JavaScript to continue' },
      { title: 'Good Guide', url: 'https://good.org/guide', snippet: 'Comprehensive local llm guide with benchmarks.' },
    ]);
    assert.equal(ranked.length, 2);
    assert.ok(ranked[0].url.includes('good.org'));

    // Cache test
    assert.equal(learner.getCachedSearch('local llm', 'ddg'), null);
    learner.setCachedSearch('local llm', 'ddg', ranked, { ttlMs: 60_000 });
    const cached = learner.getCachedSearch('local llm', 'ddg');
    assert.ok(Array.isArray(cached));
    assert.equal(cached.length, 2);

    const stats = learner.getStats();
    assert.ok(stats);

    learner.resetLearning();
    assert.equal(learner.getCachedSearch('local llm', 'ddg'), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createGalleryManager saves, lists, rejects path traversal, and deletes images', () => {
  const dir = makeTempDir('aether-gallery-');
  try {
    const store = createStore(dir);
    const gallery = createGalleryManager({ dataDir: dir, store });

    // 1x1 transparent PNG
    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

    const saved = gallery.saveImage({
      dataUrl: tinyPngDataUrl,
      title: 'Test Pixel',
      tags: ['unit', 'pixel'],
      prompt: 'a single pixel',
      source: 'test',
    });

    assert.ok(saved.id);
    assert.equal(saved.title, 'Test Pixel');
    assert.ok(fs.existsSync(gallery.getImageFilePath(saved.filename)));

    const listed = gallery.listItems({ search: 'Pixel', tag: 'unit' });
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, saved.id);

    // Path traversal rejection
    assert.throws(() => gallery.getImageFilePath('../secret.txt'));
    assert.throws(() => gallery.getImageFilePath('..\\secret.txt'));
    assert.throws(() => gallery.getImageFilePath('sub/file.png'));

    const deleted = gallery.deleteItem(saved.id);
    assert.equal(deleted, true);
    assert.equal(gallery.listItems({}).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
