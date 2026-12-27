import os from 'os';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

async function runPs(cmd) {
  try {
    const { stdout } = await execAsync(
      `powershell -NoProfile -Command "${cmd.replace(/"/g, '\\"')}"`,
      { timeout: 10000 }
    );
    return stdout.trim();
  } catch {
    return '';
  }
}

async function detectGpus() {
  // Try nvidia-smi first for accurate VRAM in MB
  try {
    const { stdout } = await execAsync(
      'nvidia-smi --query-gpu=name,memory.total,memory.free,driver_version --format=csv,noheader,nounits',
      { timeout: 5000 }
    );
    const lines = stdout
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);
    if (lines.length > 0) {
      return lines.map((line) => {
        const [name, totalMb, freeMb, driver] = line.split(',').map((s) => s.trim());
        return {
          name,
          vendor: 'NVIDIA',
          vramGB: Number((Number(totalMb) / 1024).toFixed(1)),
          freeVramGB: Number((Number(freeMb) / 1024).toFixed(1)),
          driver,
          cuda: true,
        };
      });
    }
  } catch {
    // Fallback to WMI
  }

  const wmiOut = await runPs(
    'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion | ConvertTo-Json -Compress'
  );
  if (wmiOut) {
    try {
      const parsed = JSON.parse(wmiOut);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      return arr
        .filter((g) => g && g.Name)
        .map((g) => {
          const vramGB = g.AdapterRAM ? Number((g.AdapterRAM / 1024 ** 3).toFixed(1)) : 0;
          const isNvidia = /nvidia/i.test(g.Name);
          const isAmd = /amd|radeon/i.test(g.Name);
          return {
            name: g.Name,
            vendor: isNvidia ? 'NVIDIA' : isAmd ? 'AMD' : 'Integrated/Other',
            vramGB,
            freeVramGB: vramGB,
            driver: g.DriverVersion || 'Unknown',
            cuda: isNvidia,
          };
        });
    } catch {
      // ignore
    }
  }

  return [
    {
      name: 'No dedicated GPU detected (CPU mode)',
      vendor: 'CPU',
      vramGB: 0,
      freeVramGB: 0,
      driver: 'N/A',
      cuda: false,
    },
  ];
}

export function buildRecommendations(specs) {
  const maxVram = Math.max(0, ...specs.gpus.map((g) => g.vramGB || 0));
  const ramGB = specs.memory.totalGB;
  const combinedPoolGB = maxVram + ramGB * 0.75;

  let tier = 'Entry (CPU / Low VRAM)';
  let textRec = {
    primary: 'Qwen3-4B / Llama-3.2-3B (Q4_K_M)',
    oversizedMoE: 'Qwen3-30B-A3B MoE (IQ4_XS) with CPU expert offload',
    flags: '--ngl 20 --ctx-size 8192',
    expectedSpeed: '12–25 tok/s (CPU/hybrid)',
  };
  let imageRec = {
    primary: 'SDXL Lightning / Flux.1-Schnell (GGUF Q4_K_S)',
    strategy: 'Enable --lowvram + sequential CPU offload + Tiled VAE',
  };
  let videoRec = {
    primary: 'LTX-Video 2B (GGUF Q4) or Wan 2.1 1.3B (FP8)',
    strategy: '480p clips, sequential CPU offload + Tiled VAE',
  };
  let osintRec = {
    primary: 'Qwen2.5-VL-3B (Vision) + InsightFace Buffalo_S',
    strategy: 'Runs cleanly on CPU or low VRAM',
  };

  if (maxVram >= 24) {
    tier = 'Workstation (24GB+ VRAM)';
    textRec = {
      primary: 'Qwen3-32B / DeepSeek-R1-Distill-32B (Q4_K_M or Q5_K_M)',
      oversizedMoE:
        ramGB >= 64
          ? 'Qwen3-235B-A22B or DeepSeek-V3/R1 MoE (IQ4_XS) via llama.cpp --moe-cache-cpu-share / Ktransformers'
          : 'Llama-4-Scout / Qwen3-30B-A3B MoE (Q6_K) full VRAM + RAM cache',
      flags: '--ngl 99 --ctx-size 32768 --flash-attn',
      expectedSpeed: '45–90+ tok/s (dense) | 15–30 tok/s (oversized MoE)',
    };
    imageRec = {
      primary: 'Flux.1-Dev / Qwen-Image (FP8 or GGUF Q8_0)',
      strategy: 'Full GPU or light text-encoder offload, 1024x1024 in 6–12s',
    };
    videoRec = {
      primary: 'Wan 2.1 14B (GGUF Q4_K_M / FP8) or HunyuanVideo',
      strategy: '720p with SageAttention + Tiled VAE + partial CPU offload',
    };
    osintRec = {
      primary: 'Qwen2.5-VL-7B / 32B (Q4) + InsightFace Buffalo_L (ArcFace)',
      strategy: 'Full GPU acceleration for multi-image OSINT & face matching',
    };
  } else if (maxVram >= 12) {
    tier = 'Mid-High (12–16GB VRAM)';
    textRec = {
      primary: 'Qwen3-14B / Gemma-3-12B (Q4_K_M)',
      oversizedMoE:
        ramGB >= 32
          ? 'Qwen3-30B-A3B MoE (Q4_K_M) with --moe-cache-cpu-share (keeps hot experts in VRAM)'
          : 'Mistral-Small-24B (IQ4_XS) with partial -ngl offload',
      flags: '--ngl 45 --ctx-size 16384 --flash-attn',
      expectedSpeed: '30–55 tok/s (dense) | 18–35 tok/s (MoE hybrid)',
    };
    imageRec = {
      primary: 'Flux.1-Dev (GGUF Q4_K_M / Q5_K_S) or SDXL',
      strategy: 'Offload T5 text encoder to RAM, keep UNet/DiT in VRAM',
    };
    videoRec = {
      primary: 'Wan 2.1 1.3B (FP16) or Wan 2.1 14B (GGUF Q4_0 + block swap)',
      strategy: '480p–720p with block-swapping + Tiled VAE + SageAttention',
    };
    osintRec = {
      primary: 'Qwen2.5-VL-7B (Q4_K_M) + InsightFace Buffalo_L',
      strategy: 'Fast local vision OCR, geolocation clues & face embeddings',
    };
  } else if (maxVram >= 8) {
    tier = 'Mainstream (8GB VRAM)';
    textRec = {
      primary: 'Qwen3-8B / Llama-3.1-8B (Q4_K_M)',
      oversizedMoE:
        ramGB >= 32
          ? 'Qwen3-30B-A3B MoE (IQ4_XS) via llama.cpp --moe-cache-cpu-share (12–20 tok/s, faster than reading!)'
          : 'Gemma-3-12B (IQ4_XS) with partial -ngl 28',
      flags: '--ngl 35 --ctx-size 8192 --flash-attn',
      expectedSpeed: '25–45 tok/s (8B) | 12–20 tok/s (30B MoE hybrid)',
    };
    imageRec = {
      primary: 'Flux.1-Schnell / Dev (GGUF Q4_K_S) or SDXL Turbo',
      strategy: 'Sequential CPU offload + Tiled VAE (8GB safe)',
    };
    videoRec = {
      primary: 'LTX-Video 2B (GGUF Q4_K_M) or Wan 2.1 1.3B (GGUF Q4)',
      strategy: '480p with --lowvram + CPU offload + Tiled VAE',
    };
    osintRec = {
      primary: 'Qwen2.5-VL-3B / 7B (Q4_K_S) + InsightFace Buffalo_L',
      strategy: 'Runs vision + face embeddings cleanly in 8GB',
    };
  }

  return {
    tier,
    maxVramGB: maxVram,
    ramGB,
    combinedPoolGB: Number(combinedPoolGB.toFixed(1)),
    text: textRec,
    image: imageRec,
    video: videoRec,
    osint: osintRec,
    oversizedTips: [
      'Use MoE models (e.g., Qwen3-30B-A3B, DeepSeek-V3/R1) with llama.cpp --moe-cache-cpu-share so only active experts hit VRAM while cold experts stay in RAM.',
      'Keep Attention & KV-Cache in VRAM (--flash-attn + Q8_0 KV cache) and offload FFN/expert layers to CPU.',
      'For Image/Video larger than VRAM, use GGUF Q4/Q8 weights + sequential CPU offload + Tiled VAE.',
      'Store oversized GGUF files on an NVMe SSD so initial model load and streaming never bottleneck on disk I/O.',
    ],
  };
}

export async function scanHardware() {
  const cpus = os.cpus();
  const totalRamGB = Number((os.totalmem() / 1024 ** 3).toFixed(1));
  const freeRamGB = Number((os.freemem() / 1024 ** 3).toFixed(1));
  const gpus = await detectGpus();

  const specs = {
    platform: os.platform(),
    arch: os.arch(),
    hostname: os.hostname(),
    cpu: {
      model: cpus[0]?.model?.trim() || 'Unknown CPU',
      cores: cpus.length,
      speedMHz: cpus[0]?.speed || 0,
    },
    memory: {
      totalGB: totalRamGB,
      freeGB: freeRamGB,
    },
    gpus,
    scannedAt: new Date().toISOString(),
  };

  return {
    specs,
    recommendations: buildRecommendations(specs),
  };
}
