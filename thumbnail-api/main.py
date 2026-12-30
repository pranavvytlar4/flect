"""
FLECT Custom Thumbnail AI API
Self-hosted FastAPI service powered by Diffusers (SDXL-Turbo / SD-Turbo).

Endpoints:
  GET  /health    -> {"ok": true, "model": "...", "device": "..."}
  POST /generate  -> {"imageBase64": "...", "mimeType": "image/png", "promptUsed": "..."}
"""

from __future__ import annotations

import base64
import io
import os
import secrets
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

API_KEY = os.getenv("THUMBNAIL_API_KEY", "").strip()
MODEL_ID = os.getenv("THUMBNAIL_MODEL_ID", "stabilityai/sdxl-turbo").strip()
DEFAULT_STEPS = int(os.getenv("THUMBNAIL_STEPS", "4"))

app = FastAPI(title="FLECT Thumbnail AI API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

_pipe = None
_device = "cpu"


def require_api_key(authorization: Optional[str] = Header(default=None)) -> None:
    if not API_KEY:
        return  # Dev mode when THUMBNAIL_API_KEY is unset
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer API key.")
    provided = authorization[7:].strip()
    if not secrets.compare_digest(provided, API_KEY):
        raise HTTPException(status_code=403, detail="Invalid API key.")


def get_pipeline():
    global _pipe, _device
    if _pipe is not None:
        return _pipe, _device

    import torch
    from diffusers import AutoPipelineForText2Image

    _device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if _device == "cuda" else torch.float32
    kwargs = {"torch_dtype": dtype}
    if _device == "cuda":
        kwargs["variant"] = "fp16"

    _pipe = AutoPipelineForText2Image.from_pretrained(MODEL_ID, **kwargs)
    _pipe = _pipe.to(_device)
    if _device == "cuda":
        _pipe.enable_attention_slicing()
    return _pipe, _device


def enhance_prompt(raw_prompt: str, style: str, is_vertical: bool) -> str:
    style_hints = {
        "bold-creator": (
            "dramatic cinematic orange rim lighting, dynamic hero subject positioned on one side, "
            "clean open negative space on opposite side for title text, ultra high contrast, "
            "glowing ember sparks, Hollywood color grading, hyper-detailed"
        ),
        "clean-minimal": (
            "clean modern studio photography, soft diffused directional lighting, uncluttered "
            "minimalist backdrop with generous negative space, crisp editorial framing, sharp focus"
        ),
        "tutorial": (
            "sharp tech studio scene, electric cyan and deep navy rim lighting, crisp depth of field, "
            "modern clean dark backdrop with room for title card, ultra clear subject separation"
        ),
        "before-after": (
            "dramatic high-contrast transformation scene, vivid split lighting cool blue vs warm gold, "
            "sharp focal subject in center, energetic glowing atmosphere, cinematic clarity"
        ),
        "podcast": (
            "warm moody studio podcast lighting, subtle amber ring light glow behind subject, "
            "shallow depth of field bokeh background, rich cinematic shadows, crisp portrait quality"
        ),
        "reaction": (
            "explosive high-energy YouTube gaming reaction art, intense crimson and gold rim light, "
            "dramatic dynamic angle, motion speed energy, sharp crisp foreground focus, vibrant colors"
        ),
        # Legacy preset aliases
        "bold-fire": "dramatic orange rim lighting, dark moody studio backdrop, ultra high contrast",
        "creator-pro": "clean cinematic lighting, vibrant color grading, shallow depth of field",
        "impact-center": "explosive dynamic energy, sharp centered subject, high impact lighting",
        "clean-split": "minimal modern dark gradient studio background, crisp subject separation",
    }
    framing = "vertical 9:16 portrait composition" if is_vertical else "widescreen 16:9 composition"
    hint = style_hints.get(style, style_hints["bold-creator"])
    return (
        f"{raw_prompt.strip()}, {hint}, {framing}, "
        "professional viral youtube thumbnail artwork, studio lighting, 8k detail, crisp sharp focus, "
        "vivid saturated colors, no text, no letters, no words, no watermark, no logo"
    )


class GenerateRequest(BaseModel):
    prompt: str = Field(..., min_length=2, max_length=600)
    style: str = Field(default="bold-creator")
    width: int = Field(default=1024, ge=512, le=1280)
    height: int = Field(default=576, ge=512, le=1280)
    steps: Optional[int] = Field(default=None, ge=1, le=30)
    seed: Optional[int] = Field(default=None)


@app.get("/health")
def health():
    return {
        "ok": True,
        "model": MODEL_ID,
        "loaded": _pipe is not None,
        "device": _device,
        "authEnabled": bool(API_KEY),
    }


@app.post("/generate", dependencies=[Depends(require_api_key)])
def generate(req: GenerateRequest):
    pipe, device = get_pipeline()
    import torch

    # Round dimensions to multiples of 8 (required by diffusion UNets)
    w = max(512, (req.width // 8) * 8)
    h = max(512, (req.height // 8) * 8)
    is_vertical = h > w
    prompt_used = enhance_prompt(req.prompt, req.style, is_vertical)

    generator = None
    if req.seed is not None:
        generator = torch.Generator(device=device).manual_seed(int(req.seed))

    steps = req.steps or DEFAULT_STEPS
    is_turbo = "turbo" in MODEL_ID.lower()
    pipe_kwargs = {
        "prompt": prompt_used,
        "num_inference_steps": steps,
        "guidance_scale": 0.0 if is_turbo else 7.0,
        "width": w,
        "height": h,
        "generator": generator,
    }
    if not is_turbo:
        pipe_kwargs["negative_prompt"] = (
            "text, letters, words, watermark, signature, blurry, low quality, deformed, distorted face, extra limbs, ui, hud"
        )
    result = pipe(**pipe_kwargs)
    image = result.images[0]

    # Resize to exact FLECT export target (1280x720 or 1080x1920)
    target = (1080, 1920) if is_vertical else (1280, 720)
    if image.size != target:
        image = image.resize(target)

    buf = io.BytesIO()
    image.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    return {
        "imageBase64": b64,
        "mimeType": "image/png",
        "width": target[0],
        "height": target[1],
        "promptUsed": prompt_used,
    }
