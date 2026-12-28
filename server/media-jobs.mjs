import fs from "fs";
import path from "path";
import { spawn } from "child_process";

export function createMediaJobManager({
  outputsDir,
  mediaRunnerPath,
  getPythonExe,
  dataDir = outputsDir,
  cwd = path.dirname(outputsDir),
  onBeforeLocalGenerate,
}) {
  let mediaJob = {
    running: false,
    pct: 0,
    msg: "Idle",
    outputFile: "",
    error: "",
  };
  let mediaProc = null;

  function getStatus() {
    return mediaJob;
  }

  function cancel() {
    if (mediaProc && !mediaProc.killed) {
      try {
        spawn("taskkill", ["/pid", String(mediaProc.pid), "/f", "/t"], {
          windowsHide: true,
        });
      } catch {
        mediaProc.kill("SIGKILL");
      }
      mediaProc = null;
    }
    mediaJob = {
      running: false,
      pct: 0,
      msg: "Cancelled by user.",
      outputFile: "",
      error: "",
    };
    return { ok: true, job: mediaJob };
  }

  function listOutputs() {
    if (!fs.existsSync(outputsDir)) return [];
    return fs
      .readdirSync(outputsDir)
      .filter((f) => /\.(png|jpg|jpeg|webp|mp4|webm)$/i.test(f))
      .map((f) => {
        const st = fs.statSync(path.join(outputsDir, f));
        return {
          name: f,
          isVideo: /\.(mp4|webm)$/i.test(f),
          mtime: st.mtimeMs,
          sizeKB: Math.round(st.size / 1024),
        };
      })
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 40);
  }

  function resolveOutputFile(name) {
    const safe = path.basename(name);
    const full = path.join(outputsDir, safe);
    return fs.existsSync(full) ? full : null;
  }

  function deleteOutput(name) {
    const safe = path.basename(name);
    const full = path.join(outputsDir, safe);
    if (!fs.existsSync(full)) return null;
    fs.unlinkSync(full);
    return { ok: true, deleted: safe };
  }

  async function startGenerate(params = {}) {
    if (mediaJob.running) {
      return { status: 409, error: "A generation job is already running." };
    }
    const {
      mode = "image",
      prompt = "",
      panels,
      refImageDataUrl,
      modelId = "OpenMOSS-Team/MOSS-Image-SFT",
      width = 512,
      height = 512,
      steps = 12,
      passes = 1,
      freeVram = true,
      colabUrl = "",
      requireColab = false,
    } = params;

    if (!prompt.trim() && (!panels || panels.length === 0)) {
      return { status: 400, error: "Prompt is required." };
    }

    if (requireColab && (!colabUrl || !colabUrl.trim())) {
      return {
        status: 400,
        error:
          "Google Colab GPU is selected, but no Colab Media URL is set. Run colab/aether_colab_image_server.py in Colab and paste its ngrok URL in Model Hub.",
      };
    }

    // Optional Google Colab GPU remote backend (supports image, video, and storyboard)
    if (colabUrl && colabUrl.trim()) {
      const endpoint = `${colabUrl.trim().replace(/\/$/, "")}/generate`;
      mediaJob = {
        running: true,
        pct: 25,
        msg: `Sending ${mode} job to Google Colab GPU (${colabUrl})...`,
        outputFile: "",
        error: "",
      };

      (async () => {
        try {
          const r = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode,
              prompt,
              panels: mode === "storyboard" ? panels : undefined,
              modelId,
              width,
              height,
              steps,
              refImageBase64: refImageDataUrl || null,
            }),
          });
          if (!r.ok) {
            const errText = await r.text().catch(() => "");
            throw new Error(
              `Colab server error (${r.status})${errText ? `: ${errText.slice(0, 120)}` : ""}`
            );
          }
          const data = await r.json();
          if (!fs.existsSync(outputsDir))
            fs.mkdirSync(outputsDir, { recursive: true });

          let lastFilename = "";
          if (data.videoBase64) {
            lastFilename = `aether_colab_vid_${Date.now()}.mp4`;
            fs.writeFileSync(
              path.join(outputsDir, lastFilename),
              Buffer.from(data.videoBase64, "base64")
            );
          } else if (
            Array.isArray(data.imagesBase64) &&
            data.imagesBase64.length > 0
          ) {
            const ts = Date.now();
            data.imagesBase64.forEach((b64, idx) => {
              const fn = `aether_colab_${mode}_${ts}_p${idx + 1}.png`;
              fs.writeFileSync(
                path.join(outputsDir, fn),
                Buffer.from(b64, "base64")
              );
              lastFilename = fn;
            });
          } else if (data.imageBase64) {
            lastFilename = `aether_colab_${Date.now()}.png`;
            fs.writeFileSync(
              path.join(outputsDir, lastFilename),
              Buffer.from(data.imageBase64, "base64")
            );
          } else {
            throw new Error("Colab server returned no image or video data.");
          }

          mediaJob = {
            running: false,
            pct: 100,
            msg: `Rendered ${mode} on Google Colab GPU!`,
            outputFile: lastFilename,
            error: "",
          };
        } catch (err) {
          mediaJob = {
            running: false,
            pct: 0,
            msg: `Colab error: ${err.message}`,
            outputFile: "",
            error: err.message,
          };
        }
      })();

      return { ok: true, job: mediaJob };
    }

    if (freeVram) {
      onBeforeLocalGenerate?.();
      // Wait briefly so Windows releases the GPU handle before PyTorch initializes CUDA
      await new Promise((r) => setTimeout(r, 1500));
    }

    let refImagePath = "";
    if (refImageDataUrl) {
      refImagePath = path.join(dataDir, "_media_ref.png");
      fs.writeFileSync(
        refImagePath,
        Buffer.from(refImageDataUrl.split(",")[1] || "", "base64")
      );
    }

    const venvPy = getPythonExe();

    mediaJob = {
      running: true,
      pct: 5,
      msg: `Starting ${mode} generation...`,
      outputFile: "",
      error: "",
    };
    const py = spawn(
      venvPy,
      [
        mediaRunnerPath,
        JSON.stringify({
          mode,
          prompt,
          panels,
          refImagePath,
          modelId,
          width,
          height,
          steps,
          passes,
          outDir: outputsDir,
        }),
      ],
      {
        cwd,
        windowsHide: true,
        stdio: "pipe",
      }
    );
    mediaProc = py;

    py.stdout?.on("data", (chunk) => {
      const lines = chunk.toString().split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);
          mediaJob = {
            ...mediaJob,
            ...parsed,
            running: parsed.pct < 100 && !parsed.error,
          };
        } catch {
          mediaJob.msg = line.slice(0, 120);
        }
      }
    });
    py.stderr?.on("data", (chunk) => {
      const txt = chunk.toString().trim();
      if (txt) {
        mediaJob.msg = txt.slice(-120);
        const m = txt.match(/(\d+)%\|/);
        if (m) {
          const stepPct = Number(m[1]);
          mediaJob.pct = Math.min(
            98,
            Math.max(mediaJob.pct, 45 + Math.round(stepPct * 0.53))
          );
        }
      }
    });
    py.on("close", () => {
      mediaJob.running = false;
    });

    return { ok: true, job: mediaJob };
  }

  return {
    getStatus,
    cancel,
    listOutputs,
    resolveOutputFile,
    deleteOutput,
    startGenerate,
  };
}
