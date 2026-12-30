# FLECT Custom Thumbnail AI API

Your own self-hosted image-generation API wired straight into **FLECT → Thumbnail Studio** — zero third-party API fees or vendor lock-in.

## 1. Run Locally (PC / GPU)

```powershell
cd thumbnail-api
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

$env:THUMBNAIL_API_KEY = "change-me-to-a-long-random-secret"
uvicorn main:app --host 0.0.0.0 --port 8000
```

> Tip: On a CPU-only PC, switch to the lighter model:
> `$env:THUMBNAIL_MODEL_ID = "stabilityai/sd-turbo"`

Test health:
```powershell
curl http://localhost:8000/health
```

## 2. Deploy to a GPU Host (so Vercel can reach it)

Deploy this `thumbnail-api/` folder using the included `Dockerfile` on any GPU host (Hugging Face Spaces, RunPod, Modal, Railway, or Render):

1. Set environment variable **`THUMBNAIL_API_KEY`** to a strong secret string.
2. Optionally set **`THUMBNAIL_MODEL_ID`** (`stabilityai/sdxl-turbo` by default).
3. Copy your deployed HTTPS URL (e.g., `https://my-thumb-api.example.com`).

## 3. Connect it to FLECT (Vercel)

In **Vercel → flect → Settings → Environment Variables**, add:

- `CUSTOM_IMAGE_API_URL` = `https://my-thumb-api.example.com` (no trailing slash)
- `CUSTOM_IMAGE_API_KEY` = *(same secret as `THUMBNAIL_API_KEY`)*

Redeploy FLECT, open **Thumbnails** in the sidebar, type any prompt (or click a video/reel to auto-fill), and click **Generate with My AI**.
