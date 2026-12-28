import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMediaJobManager } from "../server/media-jobs.mjs";

describe("media-jobs Colab routing", () => {
  it("returns 400 when requireColab is true and colabUrl is blank", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aether-media-test-"));
    try {
      const mgr = createMediaJobManager({
        outputsDir: tmpDir,
        mediaRunnerPath: path.join(tmpDir, "missing.py"),
        getPythonExe: () => "python",
      });
      const res = await mgr.startGenerate({
        mode: "video",
        prompt: "a golden retriever running on a beach",
        requireColab: true,
        colabUrl: "",
      });
      assert.equal(res.status, 400);
      assert.match(res.error, /Google Colab GPU is selected/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("saves .mp4 video returned from Colab video generation", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aether-media-vid-"));
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({
        videoBase64: Buffer.from("fake-mp4-bytes").toString("base64"),
        mime: "video/mp4",
      }),
    });
    try {
      const mgr = createMediaJobManager({
        outputsDir: tmpDir,
        mediaRunnerPath: path.join(tmpDir, "missing.py"),
        getPythonExe: () => "python",
      });
      const res = await mgr.startGenerate({
        mode: "video",
        prompt: "a cinematic drone shot",
        requireColab: true,
        colabUrl: "https://demo.trycloudflare.com",
      });
      assert.equal(res.ok, true);
      await new Promise((r) => setTimeout(r, 50));
      const st = mgr.getStatus();
      assert.equal(st.pct, 100);
      assert.match(st.outputFile, /\.mp4$/);
      assert.equal(fs.existsSync(path.join(tmpDir, st.outputFile)), true);
    } finally {
      globalThis.fetch = origFetch;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
