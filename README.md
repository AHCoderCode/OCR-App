# Number Plate Reader

A Vite web interface and a Python Automatic Number Plate Recognition (ANPR) API.

## Project layout

- `src/`: browser interface for image upload, preview, highlighted detections, results, and export.
- `api/anpr.js`: same-origin Vercel proxy. It keeps the private backend API key out of browser code.
- `anpr-service/`: Python FastAPI service, recognition pipeline, model configuration, and tests.

## Recognition pipeline

The first version integrates FastALPR with ONNX Runtime:

- Detector: `yolo-v9-s-608-license-plate-end2end`.
- Plate OCR: `cct-s-v2-global-model`.
- CPU inference.
- Original-image recognition followed, when needed, by a contrast-enhanced and lightly sharpened retry.
- Overlapping detections are merged. Different readings are returned as alternatives for visual comparison.

This is an initial self-hosted pipeline using pretrained model packages. It is not yet a model trained by this repository or validated for every Pakistani plate format or difficult camera angle. See [the ANPR service README](anpr-service/README.md) for setup, tests, API details, and limitations.

## Run the frontend

```powershell
npm.cmd install
npm.cmd run dev
```

The browser calls `/api/anpr`. The Python backend must be running and connected before scans can return recognition results. The current Vercel preview is a frontend build; the Python service has not been deployed.

## Run and test the Python service locally

See [anpr-service/README.md](anpr-service/README.md). In brief, use Python 3.12, install `anpr-service/requirements-dev.txt`, run `pytest -q tests` from `anpr-service`, then start the FastAPI service.

## Connect a hosted backend later

When a backend host has been selected, configure these server-side Vercel environment variables:

- `ANPR_API_URL`: backend base URL, without `/recognize`.
- `ANPR_API_KEY`: the same private key configured on the Python service.

The browser only calls the same-origin `/api/anpr` route. Never put the shared secret in frontend code.

## Accuracy, privacy, and use

OCR reads characters; it does not verify registration, authenticity, ownership, or access permission. Model scores are not probabilities of a correct full-plate reading. Always check readings against the image and independently verify them before consequential decisions.

Use only images you are authorized to process. Before operational use, evaluate on a consented and properly licensed dataset from the actual target cameras and plate formats. Measure exact full-plate accuracy, missed detections, false detections, and performance across lighting, distance, blur, glare, and viewing angles. A zero-error guarantee is not realistic.

Local inference avoids an OCR vendor's per-image API charge, but still uses local hardware and electricity. Public always-on service requires an online host with finite capacity. No literal infinite request volume is promised.

The existing production `main` branch has not been changed. Keep this work on `feature/number-plate-recognition` until it has been tested.
