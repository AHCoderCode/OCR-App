import os
import sys
from pathlib import Path

SERVICE_DIRECTORY = Path(__file__).resolve().parents[1] / "anpr-service"
sys.path.insert(0, str(SERVICE_DIRECTORY))

import main as anpr_service

app = anpr_service.app


@app.middleware("http")
async def inject_server_api_key(request, call_next):
    if request.url.path.rstrip("/").endswith("/recognize"):
        key = os.getenv("ANPR_API_KEY", "")
        if key and not request.headers.get("x-api-key"):
            headers = list(request.scope.get("headers", []))
            headers.append((b"x-api-key", key.encode("utf-8")))
            request.scope["headers"] = headers
    return await call_next(request)
