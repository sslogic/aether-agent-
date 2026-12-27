# ============================================================
# Aether Studio — Google Colab GPU Image Server (1-Cell Setup)
# Paste this entire cell into a Google Colab GPU notebook and run it!
# Copy the printed https://....trycloudflare.com URL into Aether Studio.
# ============================================================

# !pip install -q diffusers transformers accelerate safetensors fastapi uvicorn pillow
# !wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O /usr/local/bin/cloudflared && chmod +x /usr/local/bin/cloudflared

import io
import base64
import threading
import subprocess
import re
import torch
from PIL import Image
from fastapi import FastAPI
from pydantic import BaseModel
import uvicorn
from diffusers import AutoPipelineForText2Image, AutoPipelineForImage2Image

app = FastAPI()
loaded = {"model_id": None, "txt2img": None, "img2img": None}

class GenReq(BaseModel):
    prompt: str
    modelId: str = "stabilityai/sdxl-turbo"
    width: int = 768
    height: int = 768
    steps: int = 8
    refImageBase64: str | None = None

def get_pipes(model_id: str):
    if loaded["model_id"] != model_id:
        dtype = torch.float16 if torch.cuda.is_available() else torch.float32
        t2i = AutoPipelineForText2Image.from_pretrained(model_id, torch_dtype=dtype).to("cuda")
        i2i = AutoPipelineForImage2Image.from_pipe(t2i)
        loaded.update({"model_id": model_id, "txt2img": t2i, "img2img": i2i})
    return loaded["txt2img"], loaded["img2img"]

@app.post("/generate")
def generate(req: GenReq):
    t2i, i2i = get_pipes(req.modelId)
    guidance = 0.0 if ("turbo" in req.modelId.lower() or "lightning" in req.modelId.lower()) else 5.5
    if req.refImageBase64:
        raw = base64.b64decode(req.refImageBase64.split(",")[-1])
        init_img = Image.open(io.BytesIO(raw)).convert("RGB").resize((req.width, req.height))
        img = i2i(prompt=req.prompt, image=init_img, strength=0.65, num_inference_steps=req.steps, guidance_scale=guidance).images[0]
    else:
        img = t2i(prompt=req.prompt, width=req.width, height=req.height, num_inference_steps=req.steps, guidance_scale=guidance).images[0]
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return {"imageBase64": base64.b64encode(buf.getvalue()).decode("utf-8")}

def start_server():
    uvicorn.run(app, host="127.0.0.1", port=8899, log_level="warning")

threading.Thread(target=start_server, daemon=True).start()

proc = subprocess.Popen(
    ["cloudflared", "tunnel", "--url", "http://127.0.0.1:8899"],
    stdout=subprocess.PIPE,
    stderr=subprocess.STDOUT,
    text=True,
)
for line in proc.stdout:
    m = re.search(r"https://[a-zA-Z0-9-]+\.trycloudflare\.com", line)
    if m:
        print("\n✅ PASTE THIS URL INTO AETHER STUDIO (Google Colab GPU):", m.group(0), "\n")
        break
