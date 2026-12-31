# Start FLECT Live Chat Bot worker locally ($0/mo while streaming)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
if (-not (Test-Path ".env")) {
  Write-Error "Create .env in the project root with DATABASE_URL, TOKEN_ENCRYPTION_KEY, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET."
  exit 1
}
Write-Host "Starting FLECT YouTube Live Chat Bot worker (Ctrl+C to stop)..." -ForegroundColor DarkYellow
npx.cmd tsx worker/liveChatWorker.ts
