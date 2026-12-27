import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCodingAgent } from '../server/coding-agent.mjs';

describe('server/coding-agent.mjs', () => {
  const tempDirs = [];

  function makeTempDir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-agent-test-'));
    tempDirs.push(dir);
    return dir;
  }

  after(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('executes multi-step tools (write_file, read_file, edit_file, list_dir, search_code) and emits events', async () => {
    const workspace = makeTempDir();
    const scriptedReplies = [
      '<think>Creating greeting file</think><tool>{"tool":"write_file","path":"hello.txt","content":"Hello world\\nSEARCH_TOKEN_XYZ"}</tool>',
      '<tool>{"tool":"read_file","path":"hello.txt"}</tool>',
      '<tool>{"tool":"edit_file","path":"hello.txt","target":"Hello world","replacement":"Hello Aether"}</tool>',
      '<tool>{"tool":"list_dir","path":"."}</tool>',
      '<tool>{"tool":"search_code","query":"SEARCH_TOKEN_XYZ"}</tool>',
      '<think>All done</think>Updated hello.txt and verified.',
    ];

    let callIndex = 0;
    const seenObservations = [];
    const fakeComplete = async ({ messages }) => {
      const last = messages[messages.length - 1];
      if (last?.role === 'user' && last.content.startsWith('Tool observation:')) {
        seenObservations.push(last.content);
      }
      return scriptedReplies[callIndex++];
    };

    const events = [];
    const result = await runCodingAgent(
      {
        task: 'Create, edit, list, and search hello.txt',
        cwd: workspace,
        maxSteps: 10,
        modelConfig: { endpoint: 'http://fake.local/v1', model: 'fake-model' },
      },
      {
        complete: fakeComplete,
        onEvent: (type, payload) => events.push({ type, payload }),
      }
    );

    assert.equal(result.ok, true);
    assert.equal(result.reply, 'Updated hello.txt and verified.');
    assert.equal(result.trace.length, 5);
    assert.deepEqual(
      result.trace.map((t) => t.tool),
      ['write_file', 'read_file', 'edit_file', 'list_dir', 'search_code']
    );

    const filePath = path.join(workspace, 'hello.txt');
    assert.equal(fs.readFileSync(filePath, 'utf-8'), 'Hello Aether\nSEARCH_TOKEN_XYZ');
    assert.deepEqual(result.changedFiles, [filePath]);

    assert.ok(seenObservations[1].includes('Hello world'));
    assert.ok(seenObservations[3].includes('hello.txt'));
    assert.ok(seenObservations[4].includes('SEARCH_TOKEN_XYZ'));

    const eventTypes = events.map((e) => e.type);
    assert.ok(eventTypes.includes('status'));
    assert.ok(eventTypes.includes('thought'));
    assert.ok(eventTypes.includes('tool_start'));
    assert.ok(eventTypes.includes('tool_result'));
    assert.equal(eventTypes[eventTypes.length - 1], 'done');
  });

  it('supports AbortController cancellation before and during completion', async () => {
    const workspace = makeTempDir();

    // Pre-aborted signal
    const preAborted = new AbortController();
    preAborted.abort();
    const preEvents = [];
    let preCalls = 0;
    const preResult = await runCodingAgent(
      { task: 'Should cancel immediately', cwd: workspace },
      {
        signal: preAborted.signal,
        complete: async () => {
          preCalls++;
          return 'should not run';
        },
        onEvent: (type, payload) => preEvents.push({ type, payload }),
      }
    );

    assert.equal(preCalls, 0);
    assert.equal(preResult.ok, false);
    assert.equal(preResult.cancelled, true);
    assert.ok(preEvents.some((e) => e.type === 'cancelled'));

    // Aborted mid-completion
    const midAbort = new AbortController();
    const midEvents = [];
    const midResult = await runCodingAgent(
      { task: 'Cancel mid-step', cwd: workspace },
      {
        signal: midAbort.signal,
        complete: async () => {
          midAbort.abort();
          return '<tool>{"tool":"list_dir","path":"."}</tool>';
        },
        onEvent: (type, payload) => midEvents.push({ type, payload }),
      }
    );

    assert.equal(midResult.ok, false);
    assert.equal(midResult.cancelled, true);
    assert.equal(midResult.trace.length, 0);
    assert.ok(midEvents.some((e) => e.type === 'cancelled'));
  });
});
