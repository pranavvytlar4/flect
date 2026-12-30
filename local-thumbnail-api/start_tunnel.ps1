$ErrorActionPreference = "Stop"
if (-not (Get-Command cloudflared -ErrorAction SilentlyContinue)) {
  Write-Error "cloudflared is not installed. Install it via: winget install Cloudflare.cloudflared"
  exit 1
}

Write-Host "Opening HTTPS Cloudflare Tunnel to http://127.0.0.1:8000 ..."
Write-Host "Copy the https://*.trycloudflare.com URL printed below into Vercel -> THUMBNAIL_API_URL."
cloudflared tunnel --url http://127.0.0.1:8000
