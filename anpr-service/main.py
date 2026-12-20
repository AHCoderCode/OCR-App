import asyncio
import os
import re
import secrets
import threading
from contextlib import asynccontextmanager
from io import BytesIO
from statistics import fmean
from typing import Any

import cv2
import numpy as np
from fast_alpr import ALPR
from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_UPLOAD_BYTES = 4 * 1024 * 1024
MAX_IMAGE_PIXELS = 30_000_000

Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS

_engine: ALPR | None = None
_engine_lock = threading.Lock()
_inference_lock = threading.Lock()


def get_engine() -> ALPR:
    global _engine

    with _engine_lock:
        if _engine is None:
            detector_model = os.getenv(
                "ANPR_DETECTOR_MODEL",
                "yolo-v9-s-608-license-plate-end2end",
            )
            ocr_model = os.getenv(
                "ANPR_OCR_MODEL",
                "cct-s-v2-global-model",
            )
            detector_confidence = float(
                os.getenv("ANPR_DETECTOR_CONFIDENCE", "0.35")
            )

            _engine = ALPR(
                detector_model=detector_model,
                detector_conf_thresh=detector_confidence,
                ocr_model=ocr_model,
                ocr_device="cpu",
            )

        return _engine


@asynccontextmanager
async def lifespan(_: FastAPI):
    await asyncio.to_thread(get_engine)
    yield


app = FastAPI(
    title="Number Plate Recognition API",
    version="0.1.0",
    lifespan=lifespan,
)


def decode_image(image_bytes: bytes) -> tuple[np.ndarray, int, int]:
    try:
        with Image.open(BytesIO(image_bytes)) as opened:
            source_width, source_height = opened.size

            if source_width < 80 or source_height < 40:
                raise HTTPException(
                    status_code=422,
                    detail="The image is too small to inspect reliably.",
                )

            if source_width * source_height > MAX_IMAGE_PIXELS:
                raise HTTPException(
                    status_code=413,
                    detail="The image dimensions are too large. Please use a smaller image.",
                )

            image = ImageOps.exif_transpose(opened)
            width, height = image.size
            rgb = np.asarray(image.convert("RGB"))
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise HTTPException(
            status_code=400,
            detail="The uploaded file is not a readable image.",
        ) from exc

    frame = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    return frame, width, height


def confidence_value(value: Any) -> float | None:
    if value is None:
        return None

    if isinstance(value, (list, tuple, np.ndarray)):
        values = [float(item) for item in value if item is not None]
        return round(fmean(values), 4) if values else None

    try:
        return round(float(value), 4)
    except (TypeError, ValueError):
        return None


def run_recognition(frame: np.ndarray) -> list[dict[str, Any]]:
    with _inference_lock:
        results = get_engine().predict(frame)

    plates: list[dict[str, Any]] = []

    for result in results:
        detection = result.detection
        box = detection.bounding_box
        ocr = result.ocr

        raw_text = str(ocr.text or "").strip() if ocr else ""
        normalized_text = re.sub(r"[^A-Z0-9]", "", raw_text.upper())
        ocr_score = confidence_value(ocr.confidence) if ocr else None

        plates.append(
            {
                "text": normalized_text,
                "raw_text": raw_text,
                "detection_score": round(float(detection.confidence), 4),
                "character_score": ocr_score,
                "region_hint": ocr.region if ocr else None,
                "box": {
                    "x1": int(box.x1),
                    "y1": int(box.y1),
                    "x2": int(box.x2),
                    "y2": int(box.y2),
                },
                "human_verification_required": True,
            }
        )

    return plates


@app.get("/")
async def root() -> dict[str, str]:
    return {
        "service": "Number Plate Recognition API",
        "status": "online",
        "health": "/health",
    }


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "ok": True,
        "model_loaded": _engine is not None,
        "detector_model": os.getenv(
            "ANPR_DETECTOR_MODEL",
            "yolo-v9-s-608-license-plate-end2end",
        ),
        "ocr_model": os.getenv(
            "ANPR_OCR_MODEL",
            "cct-s-v2-global-model",
        ),
    }


@app.post("/recognize")
async def recognize(
    file: UploadFile = File(...),
    x_api_key: str | None = Header(default=None),
) -> dict[str, Any]:
    expected_key = os.getenv("ANPR_API_KEY", "")

    if not expected_key:
        raise HTTPException(
            status_code=503,
            detail="The recognition service is not configured.",
        )

    if not x_api_key or not secrets.compare_digest(x_api_key, expected_key):
        raise HTTPException(status_code=401, detail="Unauthorized.")

    allowed_types = {"image/jpeg", "image/png", "image/webp"}

    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=415,
            detail="Please upload a JPG, PNG, or WebP image.",
        )

    image_bytes = await file.read(MAX_UPLOAD_BYTES + 1)

    if not image_bytes:
        raise HTTPException(status_code=400, detail="The uploaded image is empty.")

    if len(image_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail="The image must be 4 MB or smaller.",
        )

    frame, width, height = decode_image(image_bytes)

    try:
        plates = await asyncio.to_thread(run_recognition, frame)
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="The recognition model could not process this image. Please try again.",
        ) from exc

    return {
        "engine": "self-hosted-fast-alpr",
        "image": {"width": width, "height": height},
        "plate_count": len(plates),
        "plates": plates,
        "decision": "human_review_required",
    }
