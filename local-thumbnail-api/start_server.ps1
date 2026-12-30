$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Test-Path ".venv\Scripts\python.exe")) {
  Write-Host "Creating Python virtual environment (.venv)..."
  python -m venv .venv
  .\.venv\Scripts\python.exe -m pip install --upgrade pip
  .\.venv\Scripts\python.exe -m pip install -r requirements.txt
}

if (-not (Test-Path ".env")) {
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secret = ($bytes | ForEach-Object { $_.ToString("x2") }) -join ""
  @(
    "THUMBNAIL_API_KEY=$secret"
    "THUMBNAIL_MODEL_ID=stabilityai/sd-turbo"
    "THUMBNAIL_MAX_QUEUE=4"
  ) | Set-Content ".env" -Encoding UTF8
  Write-Host "Generated .env with a fresh random THUMBNAIL_API_KEY (keep it private!)."
}

Write-Host "Starting FLECT local-thumbnail-api on http://127.0.0.1:8000 ..."
.\.venv\Scripts\uvicorn.exe main:app --host 127.0.0.1 --port 8000
