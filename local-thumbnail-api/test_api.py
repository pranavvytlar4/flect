"""Quick smoke test: verifies /health and generates 1 real 1280x720 thumbnail."""

import base64
import os
import sys
import urllib.request
import json

from dotenv import load_dotenv

load_dotenv()

API_URL = os.getenv("TEST_API_URL", "http://127.0.0.1:8000").rstrip("/")
API_KEY = os.getenv("THUMBNAIL_API_KEY", "").strip()

if not API_KEY:
    print("ERROR: THUMBNAIL_API_KEY missing in local-thumbnail-api/.env")
    sys.exit(1)

print("1. Checking GET /health ...")
with urllib.request.urlopen(f"{API_URL}/health", timeout=10) as r:
    health = json.loads(r.read().decode("utf-8"))
    print("   Health:", health)
    if not health.get("ready"):
        print("ERROR: Model is not ready yet.")
        sys.exit(1)

print("2. Calling POST /generate (1280x720 test image) ...")
payload = json.dumps({
    "prompt": (
        "Cinematic viral YouTube gaming thumbnail artwork: dramatic dark armored hero standing "
        "on the right side in a gritty warehouse hangar with cyan and fiery orange rim light, "
        "glowing embers, heavily blurred background, empty dark space on the left for headline, "
        "zero text, zero HUD, zero watermarks."
    ),
    "width": 1280,
    "height": 720,
}).encode("utf-8")

req = urllib.request.Request(
    f"{API_URL}/generate",
    data=payload,
    headers={
        "Content-Type": "application/json",
        "Authorization": f"Bearer {API_KEY}",
    },
    method="POST",
)
with urllib.request.urlopen(req, timeout=300) as r:
    data = json.loads(r.read().decode("utf-8"))

img_bytes = base64.b64decode(data["imageBase64"])
out_path = os.path.join(os.path.dirname(__file__), "test_output.jpg")
with open(out_path, "wb") as f:
    f.write(img_bytes)

print(f"OK! Saved {out_path} ({len(img_bytes)//1024} KB, {data['width']}x{data['height']}, {data['elapsedSec']}s)")
