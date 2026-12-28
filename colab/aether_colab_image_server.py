# ============================================================
# Aether Studio — Google Colab GPU Image & Video Server (1-Cell Setup)
# Paste this entire cell into a Google Colab GPU notebook and run it!
# Copy the printed https://....ngrok-free.app URL into Aether Studio (Model Hub).
# ============================================================

# !pip install -q diffusers transformers accelerate safetensors fastapi uvicorn pillow imageio imageio-ffmpeg ftfy pyngrok

import io
from typing import Literal
import os
import base64
import tempfile
import threading
import torch
from PIL import Image
from fastapi import FastAPI
from pydantic import BaseModel
import uvicorn
from diffusers import AutoPipelineForText2Image, AutoPipelineForImage2Image

app = FastAPI()
loaded = {"model_id": None, "txt2img": None, "img2img": None, "video_model_id": None, "video_pipe": None}


class GenReq(BaseModel):
    mode: Literal["image", "video", "storyboard"] = "image"
    prompt: str = ""
    panels: list[str] | None = None
    modelId: str = "stabilityai/sdxl-turbo"
    width: int = 768
    height: int = 768
    steps: int = 8
    numFrames: int = 33
    fps: int = 16
    refImageBase64: str | None = None


def get_image_pipes(model_id: str):
    if loaded["model_id"] != model_id:
        # Free video pipeline if loaded to save VRAM
        if loaded["video_pipe"] is not None:
            loaded["video_pipe"] = None
            loaded["video_model_id"] = None
            torch.cuda.empty_cache()
        dtype = torch.float16 if torch.cuda.is_available() else torch.float32
        t2i = AutoPipelineForText2Image.from_pretrained(model_id, torch_dtype=dtype).to("cuda")
        i2i = AutoPipelineForImage2Image.from_pipe(t2i)
        loaded.update({"model_id": model_id, "txt2img": t2i, "img2img": i2i})
    return loaded["txt2img"], loaded["img2img"]


def get_video_pipe(model_id: str):
    if loaded["video_model_id"] != model_id or loaded["video_pipe"] is None:
        # Free image pipelines if loaded to save VRAM
        if loaded["txt2img"] is not None or loaded["img2img"] is not None:
            loaded["txt2img"] = None
            loaded["img2img"] = None
            loaded["model_id"] = None
            torch.cuda.empty_cache()
        from diffusers import DiffusionPipeline
        dtype = torch.bfloat16 if (torch.cuda.is_available() and torch.cuda.is_bf16_supported()) else torch.float16
        pipe = DiffusionPipeline.from_pretrained(model_id, torch_dtype=dtype)
        if torch.cuda.is_available():
            pipe.enable_model_cpu_offload()
            if hasattr(pipe, "enable_vae_tiling"):
                pipe.enable_vae_tiling()
            if hasattr(pipe, "enable_vae_slicing"):
                pipe.enable_vae_slicing()
        loaded["video_model_id"] = model_id
        loaded["video_pipe"] = pipe
    return loaded["video_pipe"]


@app.get("/health")
def health():
    return {"ok": True, "cuda": torch.cuda.is_available()}


@app.post("/shutdown")
def shutdown():
    def _exit():
        os._exit(0)
    threading.Timer(0.5, _exit).start()
    return {"ok": True}


def _decode_ref_image(ref_b64: str | None, width: int, height: int):
    if not ref_b64:
        return None
    raw = base64.b64decode(ref_b64.split(",")[-1])
    return Image.open(io.BytesIO(raw)).convert("RGB").resize((width, height))


@app.post("/generate")
def generate(req: GenReq):
    if req.mode == "video":
        from diffusers.utils import export_to_video

        pipe = get_video_pipe(req.modelId or "Wan-AI/Wan2.1-T2V-1.3B-Diffusers")
        # Wan / video models require dimensions divisible by 16
        w = max(256, (req.width // 16) * 16)
        h = max(256, (req.height // 16) * 16)
        kwargs = {
            "prompt": req.prompt,
            "num_inference_steps": max(8, req.steps),
            "width": w,
            "height": h,
            "num_frames": req.numFrames,
        }
        init_img = _decode_ref_image(req.refImageBase64, w, h)
        if init_img is not None:
            kwargs["image"] = init_img

        result = pipe(**kwargs)
        frames = result.frames[0]
        with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tmp:
            tmp_path = tmp.name
        try:
            export_to_video(frames, tmp_path, fps=req.fps)
            with open(tmp_path, "rb") as f:
                vid_b64 = base64.b64encode(f.read()).decode("utf-8")
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
        return {"videoBase64": vid_b64, "mime": "video/mp4"}

    t2i, i2i = get_image_pipes(req.modelId)
    guidance = 0.0 if ("turbo" in req.modelId.lower() or "lightning" in req.modelId.lower()) else 5.5
    prompts = req.panels if (req.mode == "storyboard" and req.panels) else [req.prompt]
    init_img = _decode_ref_image(req.refImageBase64, req.width, req.height)

    images_b64 = []
    for p in prompts:
        if init_img is not None:
            img = i2i(prompt=p, image=init_img, strength=0.65, num_inference_steps=req.steps, guidance_scale=guidance).images[0]
        else:
            img = t2i(prompt=p, width=req.width, height=req.height, num_inference_steps=req.steps, guidance_scale=guidance).images[0]
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        images_b64.append(base64.b64encode(buf.getvalue()).decode("utf-8"))

    if len(images_b64) > 1:
        return {"imagesBase64": images_b64, "imageBase64": images_b64[-1]}
    return {"imageBase64": images_b64[0]}


def start_server():
    uvicorn.run(app, host="127.0.0.1", port=8899, log_level="warning")


threading.Thread(target=start_server, daemon=True).start()

from pyngrok import ngrok

public_url = ngrok.connect(8899, "http").public_url
print("\n✅ PASTE THIS URL INTO AETHER STUDIO (Model Hub -> Colab Media URL):", public_url, "\n")
