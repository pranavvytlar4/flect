# FLECT Self-Hosted Thumbnail API (`local-thumbnail-api/`)

Your own private FastAPI + Hugging Face Diffusers image generator with zero paid image APIs.

> **Important Hardware Note (checked on your laptop):**
> - Your laptop: **RTX 3050 Laptop GPU (4 GB VRAM)**, **16 GB RAM**, **130 GB free disk**, `cloudflared 2026.12.0` already installed.
> - **`black-forest-labs/FLUX.2-klein-4B`** needs **~13–16 GB VRAM** (ideal for **Google Colab T4**, **Kaggle 2×T4**, **RunPod**, or **Modal**).
> - On your **4 GB VRAM laptop**, use **`THUMBNAIL_MODEL_ID=stabilityai/sd-turbo`** inside `.env` (already pre-set by `start_server.ps1`!).

## Files
- `main.py` — FastAPI server (`GET /health`, `POST /generate`, `POST /jobs`, `GET /jobs/{id}`), single-image queue, Bearer API key auth, MIME/size checks, `1280×720` JPEG `< 2 MB` output.
- `start_server.ps1` — One-command setup & startup on Windows (creates `.venv`, installs dependencies, generates `.env` with a secret key, starts server on `http://127.0.0.1:8000`).
- `start_tunnel.ps1` — Starts a free HTTPS **Cloudflare Tunnel** (`https://*.trycloudflare.com`).
- `test_api.py` — Tests `GET /health` and generates 1 real `1280×720` image (`test_output.jpg`).
- `Dockerfile` — Deploy directly to any 16–24 GB VRAM GPU host to run **`black-forest-labs/FLUX.2-klein-4B`**.

## Quick Start (After Any Laptop Restart)
1. **Terminal 1 — Start the API server:**
   ```powershell
   cd local-thumbnail-api
   .\start_server.ps1
   ```
   Wait until it prints `[thumbnail-api] Model ready`.

2. **Terminal 2 — Start your HTTPS Cloudflare Tunnel:**
   ```powershell
   cd local-thumbnail-api
   .\start_tunnel.ps1
   ```
   Copy the `https://....trycloudflare.com` URL printed in Terminal 2.

3. **Test 1 image first:**
   ```powershell
   cd local-thumbnail-api
   .\.venv\Scripts\python.exe test_api.py
   ```
   Open `local-thumbnail-api\test_output.jpg` to inspect the image!

4. **Connect to FLECT (Vercel → `flect` → Settings → Environment Variables):**
   - `THUMBNAIL_API_URL` = `https://....trycloudflare.com` *(no trailing slash)*
   - `THUMBNAIL_API_KEY` = *(copy from your private `local-thumbnail-api\.env` — never commit `.env`!)*
   - Click **Redeploy**.

*(If the server or tunnel is turned off, FLECT automatically shows **`Generator offline`**.)*

## Running `FLUX.2-klein-4B` on a 16 GB+ Cloud GPU (Colab / RunPod / Modal)
Set `THUMBNAIL_MODEL_ID=black-forest-labs/FLUX.2-klein-4B` in the GPU container environment and deploy with `Dockerfile` (or run `uvicorn main:app --host 0.0.0.0 --port 8000` + `cloudflared tunnel --url http://127.0.0.1:8000`).
