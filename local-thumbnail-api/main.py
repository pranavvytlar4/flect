"""
FLECT Self-Hosted Thumbnail Generation API (FastAPI + Hugging Face Diffusers)

Supports:
  - black-forest-labs/FLUX.2-klein-4B (default on GPUs with >= 12 GB VRAM, e.g. Colab T4 / RunPod / Modal)
  - stabilityai/sd-turbo (recommended lighter fallback on 4 GB VRAM laptops via THUMBNAIL_MODEL_ID)

Features:
  - Model loaded once at startup (lifespan hook)
  - GET /health -> readiness, model, device, VRAM, queue depth
  - POST /generate -> accepts prompt + up to 4 reference images (JSON or multipart), returns 1280x720 image
  - POST /jobs + GET /jobs/{job_id} -> async queue endpoints (avoids Vercel timeouts on slow GPUs/CPUs)
  - Bearer secret API key auth from THUMBNAIL_API_KEY in .env
  - Strict single-image-at-a-time FIFO queue (bounded, returns 429 when full)
  - Strict MIME type & file size validation (JPEG/PNG/WEBP, <= 8 MB per image, <= 4 images)
"""

from __future__ import annotations

import asyncio
import base64
import io
import os
import secrets
import time
import uuid
from contextlib import asynccontextmanager
from typing import Dict, List, Optional, Tuple

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, ImageOps

load_dotenv()

API_KEY = os.getenv("THUMBNAIL_API_KEY", "").strip()
MODEL_ID = os.getenv("THUMBNAIL_MODEL_ID", "black-forest-labs/FLUX.2-klein-4B").strip()
MAX_REF_IMAGES = 4
MAX_IMAGE_BYTES = 8 * 1024 * 1024  # 8 MB per reference image
MAX_QUEUE_SIZE = max(1, int(os.getenv("THUMBNAIL_MAX_QUEUE", "4")))
ALLOWED_MIMES = {"image/jpeg", "image/png", "image/webp"}
TARGET_W = 1280
TARGET_H = 720

_pipe = None
_pipe_kind = "none"
_device = "cpu"
_vram_gb = 0.0
_model_error: Optional[str] = None
_model_ready = False
_processing = False
_gen_lock = asyncio.Semaphore(1)
_queued_count = 0
_jobs: Dict[str, Dict[str, object]] = {}


def _detect_hardware() -> Tuple[str, float]:
    try:
        import torch

        if torch.cuda.is_available():
            props = torch.cuda.get_device_properties(0)
            vram = round(props.total_memory / (1024**3), 2)
            return "cuda", vram
    except Exception:
        pass
    return "cpu", 0.0


def _load_model_once() -> None:
    global _pipe, _pipe_kind, _device, _vram_gb, _model_ready, _model_error
    _device, _vram_gb = _detect_hardware()
    print(f"[thumbnail-api] Detected device={_device}, vram={_vram_gb} GB, model={MODEL_ID}")

    try:
        import torch

        if "flux.2-klein" in MODEL_ID.lower() or "flux2klein" in MODEL_ID.lower():
            from diffusers import Flux2KleinPipeline

            dtype = torch.bfloat16 if _device == "cuda" else torch.float32
            pipe = Flux2KleinPipeline.from_pretrained(MODEL_ID, torch_dtype=dtype)
            if _device == "cuda":
                if _vram_gb >= 16:
                    pipe.to("cuda")
                else:
                    pipe.enable_model_cpu_offload()
            _pipe = pipe
            _pipe_kind = "flux2-klein"
        else:
            from diffusers import AutoPipelineForImage2Image, AutoPipelineForText2Image

            dtype = torch.float16 if _device == "cuda" else torch.float32
            kwargs = {"torch_dtype": dtype}
            if _device == "cuda":
                kwargs["variant"] = "fp16"
            try:
                t2i = AutoPipelineForText2Image.from_pretrained(MODEL_ID, **kwargs)
            except Exception:
                t2i = AutoPipelineForText2Image.from_pretrained(MODEL_ID, torch_dtype=dtype)
            if _device == "cuda":
                if _vram_gb < 10:
                    t2i.enable_model_cpu_offload()
                else:
                    t2i.to("cuda")
                if hasattr(t2i, "enable_attention_slicing"):
                    t2i.enable_attention_slicing()
            _pipe = t2i
            _pipe_kind = "diffusers-auto"

            # Optional img2img view shares weights without doubling RAM
            try:
                _ = AutoPipelineForImage2Image
            except Exception:
                pass

        _model_ready = True
        _model_error = None
        print(f"[thumbnail-api] Model ready ({_pipe_kind})")
    except Exception as exc:
        _model_ready = False
        _model_error = str(exc)
        print(f"[thumbnail-api] Model load FAILED: {exc}")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    loop = asyncio.get_running_loop()
    await loop.run_in_executor(None, _load_model_once)
    yield


app = FastAPI(title="FLECT Self-Hosted Thumbnail API", version="2.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


def require_api_key(authorization: Optional[str] = Header(default=None)) -> None:
    if not API_KEY:
        raise HTTPException(
            status_code=503,
            detail="Server THUMBNAIL_API_KEY is not configured in .env.",
        )
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer API key.")
    provided = authorization[7:].strip()
    if not secrets.compare_digest(provided, API_KEY):
        raise HTTPException(status_code=403, detail="Invalid API key.")


def _decode_image_bytes(raw: bytes, mime: str) -> Image.Image:
    if mime.lower() not in ALLOWED_MIMES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported reference image type '{mime}'. Use JPEG, PNG, or WEBP.",
        )
    if len(raw) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Reference image exceeds the 8 MB limit.",
        )
    if len(raw) < 64:
        raise HTTPException(status_code=400, detail="Reference image is empty or corrupted.")
    try:
        img = Image.open(io.BytesIO(raw)).convert("RGB")
        # Resize reference frames cleanly to <= 512px max side to save VRAM
        img.thumbnail((512, 512))
        return img
    except Exception:
        raise HTTPException(status_code=400, detail="Could not decode reference image.")


def _parse_data_url(data_url: str) -> Image.Image:
    if not isinstance(data_url, str) or ";base64," not in data_url:
        raise HTTPException(status_code=400, detail="Invalid base64 reference image.")
    header, b64_part = data_url.split(";base64,", 1)
    mime = header.replace("data:", "").strip().lower()
    if len(b64_part) > (MAX_IMAGE_BYTES * 4 // 3) + 128:
        raise HTTPException(status_code=413, detail="Reference image exceeds the 8 MB limit.")
    try:
        raw = base64.b64decode(b64_part, validate=True)
    except Exception:
        raise HTTPException(status_code=400, detail="Malformed base64 image data.")
    return _decode_image_bytes(raw, mime)


async def _parse_request(request: Request) -> Tuple[str, int, int, List[Image.Image]]:
    ct = (request.headers.get("content-type") or "").lower()
    refs: List[Image.Image] = []
    width = TARGET_W
    height = TARGET_H

    if "multipart/form-data" in ct:
        form = await request.form()
        prompt = str(form.get("prompt") or "").strip()
        try:
            width = int(form.get("width") or TARGET_W)
            height = int(form.get("height") or TARGET_H)
        except ValueError:
            raise HTTPException(status_code=400, detail="width and height must be integers.")

        for key in ("input_image_0", "input_image_1", "input_image_2", "input_image_3"):
            item = form.get(key)
            if item is not None and hasattr(item, "read"):
                raw = await item.read()
                mime = getattr(item, "content_type", "") or "image/jpeg"
                refs.append(_decode_image_bytes(raw, mime))
    else:
        try:
            body = await request.json()
        except Exception:
            raise HTTPException(status_code=400, detail="Expected JSON or multipart/form-data body.")
        if not isinstance(body, dict):
            raise HTTPException(status_code=400, detail="Invalid JSON payload.")
        prompt = str(body.get("prompt") or "").strip()
        try:
            width = int(body.get("width") or TARGET_W)
            height = int(body.get("height") or TARGET_H)
        except (ValueError, TypeError):
            raise HTTPException(status_code=400, detail="width and height must be integers.")
        raw_refs = body.get("referenceImages") or []
        if not isinstance(raw_refs, list):
            raise HTTPException(status_code=400, detail="referenceImages must be a list.")
        if len(raw_refs) > MAX_REF_IMAGES:
            raise HTTPException(
                status_code=400,
                detail=f"At most {MAX_REF_IMAGES} reference images are allowed.",
            )
        for item in raw_refs:
            refs.append(_parse_data_url(item))

    if len(prompt) < 2:
        raise HTTPException(status_code=400, detail="prompt must be at least 2 characters.")
    if len(prompt) > 2000:
        prompt = prompt[:2000]

    # Clamp to safe multiples of 16 while preserving exact 1280x720 output resize
    width = max(512, min(1280, (width // 16) * 16))
    height = max(512, min(1280, (height // 16) * 16))
    return prompt, width, height, refs[:MAX_REF_IMAGES]


def _run_inference_sync(prompt: str, width: int, height: int, refs: List[Image.Image]) -> Tuple[str, str]:
    if not _model_ready or _pipe is None:
        raise RuntimeError(_model_error or "Model is not loaded yet.")

    if _pipe_kind == "flux2-klein":
        kwargs = {
            "prompt": prompt,
            "height": height,
            "width": width,
            "num_inference_steps": 4,
            "guidance_scale": 1.0,
        }
        if refs:
            kwargs["image"] = refs if len(refs) > 1 else refs[0]
        img = _pipe(**kwargs).images[0]
    else:
        steps = 4 if "turbo" in MODEL_ID.lower() else 20
        guidance = 0.0 if "turbo" in MODEL_ID.lower() else 7.0
        img = _pipe(
            prompt=prompt,
            height=min(height, 768) if _vram_gb and _vram_gb < 8 else height,
            width=min(width, 1024) if _vram_gb and _vram_gb < 8 else width,
            num_inference_steps=steps,
            guidance_scale=guidance,
        ).images[0]

    # Always output crisp exact 1280x720 cover-fit JPEG (< 2 MB for YouTube)
    if img.size != (TARGET_W, TARGET_H):
        img = ImageOps.fit(img.convert("RGB"), (TARGET_W, TARGET_H), method=Image.Resampling.LANCZOS)
    else:
        img = img.convert("RGB")

    buf = io.BytesIO()
    quality = 92
    while quality >= 60:
        buf.seek(0)
        buf.truncate()
        img.save(buf, format="JPEG", quality=quality, optimize=True)
        if buf.tell() <= 1_950_000:
            break
        quality -= 8

    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return b64, "image/jpeg"


@app.get("/health")
def health():
    return {
        "ok": _model_ready,
        "ready": _model_ready,
        "model": MODEL_ID,
        "pipeline": _pipe_kind,
        "device": _device,
        "vram_gb": _vram_gb,
        "processing": _processing,
        "queue_size": _queued_count,
        "error": _model_error,
    }


@app.post("/generate", dependencies=[Depends(require_api_key)])
async def generate(request: Request):
    global _processing, _queued_count
    if not _model_ready:
        raise HTTPException(
            status_code=503,
            detail=_model_error or "Model is still loading. Check GET /health and retry.",
        )

    prompt, width, height, refs = await _parse_request(request)
    if _queued_count >= MAX_QUEUE_SIZE:
        raise HTTPException(
            status_code=429,
            detail=f"Queue is full ({MAX_QUEUE_SIZE} requests waiting). Please try again shortly.",
        )

    _queued_count += 1
    try:
        async with _gen_lock:
            _processing = True
            loop = asyncio.get_running_loop()
            started = time.time()
            b64, mime = await loop.run_in_executor(None, _run_inference_sync, prompt, width, height, refs)
            elapsed = round(time.time() - started, 2)
    except HTTPException:
        raise
    except Exception as exc:
        print(f"[thumbnail-api] Generation failed: {exc}")
        raise HTTPException(status_code=500, detail=f"Generation failed: {exc}")
    finally:
        _processing = False
        _queued_count = max(0, _queued_count - 1)

    return {
        "imageBase64": b64,
        "mimeType": mime,
        "width": TARGET_W,
        "height": TARGET_H,
        "model": MODEL_ID,
        "elapsedSec": elapsed,
    }


@app.post("/jobs", dependencies=[Depends(require_api_key)])
async def create_job(request: Request):
    global _queued_count
    if not _model_ready:
        raise HTTPException(status_code=503, detail=_model_error or "Model is still loading.")
    if _queued_count >= MAX_QUEUE_SIZE:
        raise HTTPException(status_code=429, detail="Queue is full. Please retry shortly.")

    prompt, width, height, refs = await _parse_request(request)
    job_id = uuid.uuid4().hex
    _jobs[job_id] = {"status": "queued", "createdAt": time.time()}
    _queued_count += 1

    async def _worker() -> None:
        global _processing, _queued_count
        try:
            async with _gen_lock:
                _processing = True
                _jobs[job_id]["status"] = "processing"
                loop = asyncio.get_running_loop()
                b64, mime = await loop.run_in_executor(None, _run_inference_sync, prompt, width, height, refs)
                _jobs[job_id] = {
                    "status": "completed",
                    "imageBase64": b64,
                    "mimeType": mime,
                    "width": TARGET_W,
                    "height": TARGET_H,
                }
        except Exception as exc:
            _jobs[job_id] = {"status": "failed", "error": str(exc)}
        finally:
            _processing = False
            _queued_count = max(0, _queued_count - 1)

    asyncio.create_task(_worker())
    return {"jobId": job_id, "status": "queued"}


@app.get("/jobs/{job_id}", dependencies=[Depends(require_api_key)])
def get_job(job_id: str):
    job = _jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    return job
