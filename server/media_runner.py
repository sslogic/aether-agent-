import sys
import os
import json
import time

AETHER_HOME = os.environ.get("AETHER_HOME", os.getcwd())
sys.path.insert(0, AETHER_HOME)

def emit(pct, msg, output_file=None, error=None):
    payload = {"pct": pct, "msg": msg}
    if output_file:
        payload["outputFile"] = output_file
    if error:
        payload["error"] = error
    print(json.dumps(payload), flush=True)

def run_standard_diffusers(model_id, panel_list, init_img, width, height, steps, mode, out_dir):
    import torch
    from diffusers import (
        AutoPipelineForText2Image,
        AutoPipelineForImage2Image,
        StableDiffusionXLPipeline,
        StableDiffusionXLImg2ImgPipeline,
        StableDiffusionPipeline,
        StableDiffusionImg2ImgPipeline,
    )

    cache_dir = os.path.join(AETHER_HOME, "models_cache")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32
    PipeCls = AutoPipelineForImage2Image if init_img is not None else AutoPipelineForText2Image

    is_single_file = os.path.isfile(model_id) and model_id.lower().endswith((".safetensors", ".ckpt"))
    if is_single_file:
        emit(20, f"Loading single-file checkpoint locally: {os.path.basename(model_id)}...")
        xl_cls = StableDiffusionXLImg2ImgPipeline if init_img is not None else StableDiffusionXLPipeline
        sd_cls = StableDiffusionImg2ImgPipeline if init_img is not None else StableDiffusionPipeline
        try:
            pipe = xl_cls.from_single_file(model_id, torch_dtype=dtype, local_files_only=True)
        except Exception:
            try:
                pipe = xl_cls.from_single_file(model_id, torch_dtype=dtype)
            except Exception:
                pipe = sd_cls.from_single_file(model_id, torch_dtype=dtype)
    else:
        emit(20, f"Loading {model_id} from local cache (offline-first)...")
        try:
            pipe = PipeCls.from_pretrained(
                model_id,
                torch_dtype=dtype,
                cache_dir=cache_dir,
                local_files_only=True,
            )
        except Exception:
            emit(25, f"Not in local cache yet — downloading {model_id} to {cache_dir} once...")
            pipe = PipeCls.from_pretrained(
                model_id,
                torch_dtype=dtype,
                cache_dir=cache_dir,
                local_files_only=False,
            )

    if device == "cuda":
        pipe.enable_model_cpu_offload()
        if hasattr(pipe, "enable_vae_tiling"):
            pipe.enable_vae_tiling()

    last_out = ""
    total = len(panel_list)
    for idx, p_text in enumerate(panel_list):
        base_pct = 45 + int((idx / max(total, 1)) * 50)
        emit(base_pct, f"Rendering locally ({idx + 1}/{total}): {p_text[:50]}...")
        kwargs = {
            "prompt": p_text,
            "num_inference_steps": steps,
            "guidance_scale": 0.0 if "turbo" in model_id.lower() or "lightning" in model_id.lower() else 5.0,
        }
        if init_img is not None:
            kwargs["image"] = init_img.resize((width, height))
            kwargs["strength"] = 0.65
        else:
            kwargs["width"] = width
            kwargs["height"] = height
        img = pipe(**kwargs).images[0]
        out_path = os.path.join(out_dir, f"aether_{mode}_{int(time.time())}_p{idx + 1}.png")
        img.save(out_path)
        last_out = os.path.basename(out_path)

    emit(100, f"Done! Saved locally ({total} output{'s' if total > 1 else ''}).", output_file=last_out)

def main():
    if len(sys.argv) < 2:
        emit(0, "Missing job JSON", error="Missing job JSON")
        return
    job = json.loads(sys.argv[1])
    mode = job.get("mode", "image")
    prompt = job.get("prompt", "")
    model_id = job.get("modelId", "stabilityai/sdxl-turbo")
    ref_path = job.get("refImagePath", "")
    width = int(job.get("width", 512))
    height = int(job.get("height", 512))
    steps = int(job.get("steps", 8))
    num_passes = max(1, min(3, int(job.get("passes", 1))))
    out_dir = cfg.get("outDir") or os.path.join(AETHER_HOME, "outputs")
    os.makedirs(out_dir, exist_ok=True)

    try:
        if mode in ("image", "storyboard"):
            from PIL import Image
            init_img = Image.open(ref_path).convert("RGB") if ref_path and os.path.exists(ref_path) else None
            panel_list = job.get("panels") if mode == "storyboard" and job.get("panels") else [prompt]

            is_moss_single_file = os.path.isfile(model_id) and "moss" in os.path.basename(model_id).lower() and model_id.lower().endswith(".safetensors")
            if (os.path.isfile(model_id) and not is_moss_single_file) or ("moss" not in model_id.lower()):
                run_standard_diffusers(model_id, panel_list, init_img, width, height, steps, mode, out_dir)
                return

            base_moss_id = "OpenMOSS-Team/MOSS-Image-SFT" if is_moss_single_file else model_id
            emit(10, f"Initializing MOSS Image Engine ({base_moss_id})...")
            from moss_engine import MossImageEngine, PassConfig
            from presets import VRAM_PROFILES

            engine = MossImageEngine(cache_dir=os.path.join(AETHER_HOME, "models_cache"))
            profile = list(VRAM_PROFILES.values())[0] if VRAM_PROFILES else "sequential_offload"

            emit(25, f"Loading MOSS base pipeline ({base_moss_id})...")
            engine.load_model(base_moss_id, vram_profile=profile, progress_cb=lambda m: emit(32, m))

            if is_moss_single_file:
                emit(38, f"Dequantizing & loading {os.path.basename(model_id)} weights...")
                import torch
                from safetensors.torch import load_file
                raw_sd = load_file(model_id, device="cpu")
                clean_sd = {}
                for k, v in raw_sd.items():
                    if k.endswith((".scale_weight", ".weight_scale", ".scale_input", ".input_scale")):
                        continue
                    norm_k = k
                    for prefix in ("model.diffusion_model.", "diffusion_model.", "transformer."):
                        if norm_k.startswith(prefix):
                            norm_k = norm_k[len(prefix):]
                            break
                    # Dequantize FP8 scaled weights back to bfloat16
                    if v.dtype in (getattr(torch, "float8_e4m3fn", None), getattr(torch, "float8_e5m2", None)):
                        base = k[:-7] if k.endswith(".weight") else k
                        scale = raw_sd.get(f"{base}.scale_weight")
                        if scale is None:
                            scale = raw_sd.get(f"{base}.weight_scale")
                        t = v.to(torch.float32)
                        if scale is not None:
                            t = t * scale.to(torch.float32)
                        v = t.to(torch.bfloat16)
                    else:
                        v = v.to(torch.bfloat16) if v.is_floating_point() else v
                    clean_sd[norm_k] = v
                target_mod = getattr(engine.pipe, "transformer", None) or getattr(engine.pipe, "unet", None)
                if target_mod is not None:
                    missing, unexpected = target_mod.load_state_dict(clean_sd, strict=False)
                    emit(39, f"Loaded {len(clean_sd) - len(unexpected)} tensors from {os.path.basename(model_id)}")
                else:
                    raise RuntimeError("Could not find transformer/unet module on MOSS pipeline to load safetensors weights.")

            last_out = ""
            total = len(panel_list)
            for idx, p_text in enumerate(panel_list):
                base_pct = 40 + int((idx / max(total, 1)) * 55)
                emit(base_pct, f"Generating panel {idx + 1}/{total}: {p_text[:50]}...")
                res = engine.generate_multipass(
                    prompt=p_text,
                    model_id=base_moss_id,
                    vram_profile=profile,
                    width=width,
                    height=height,
                    passes=[PassConfig(steps=steps) for _ in range(num_passes)],
                    init_image=init_img,
                    init_strength=0.65,
                    progress_cb=lambda m, bp=base_pct: emit(min(98, bp + 5), m),
                )
                out_path = os.path.join(out_dir, f"aether_{mode}_{int(time.time())}_p{idx + 1}.png")
                if hasattr(res, "final_image") and res.final_image is not None:
                    res.final_image.save(out_path)
                elif hasattr(res, "images") and res.images:
                    res.images[-1].save(out_path)
                elif isinstance(res, dict) and res.get("image") is not None:
                    res["image"].save(out_path)
                last_out = os.path.basename(out_path)
            emit(100, f"{mode.title()} generation complete ({total} output{'s' if total > 1 else ''})!", output_file=last_out)
        else:
            emit(10, f"Initializing Video Engine ({model_id})...")
            import video_engine
            emit(40, f"Generating video for: {prompt[:60]}...")
            out_path = os.path.join(out_dir, f"aether_vid_{int(time.time())}.mp4")
            if hasattr(video_engine, "generate_video"):
                video_engine.generate_video(prompt=prompt, output_path=out_path)
                emit(100, "Video generation complete!", output_file=os.path.basename(out_path))
            else:
                emit(100, "Video engine loaded", error="Custom video_engine entrypoint not configured")
    except Exception as e:
        emit(0, f"Generation error: {e}", error=str(e))

if __name__ == "__main__":
    main()
