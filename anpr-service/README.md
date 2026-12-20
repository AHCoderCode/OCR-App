# Self-hosted number-plate recognition service

This service runs plate detection and plate-character recognition on its own Python backend. It does not call OCR.space and does not consume an OCR vendor's per-image quota.

## Recognition models

- Detector: \`yolo-v9-s-608-license-plate-end2end\`
- Plate recognizer: \`cct-s-v2-global-model\`
- Runtime: FastALPR with ONNX Runtime on CPU

The detector is the higher-resolution 608 model rather than the smaller 384 model. The OCR model is the global v2 model. These are starting models, not a guarantee of accurate recognition for every country's plate layouts or every camera angle. The service returns model scores and always marks results as requiring human verification.

## Run locally on Windows

Use Python 3.12.

1. Open PowerShell in the \`anpr-service\` folder.
2. Create and activate a virtual environment:

   \`\`\`powershell
   py -3.12 -m venv .venv
   .\.venv\Scripts\Activate.ps1
   \`\`\`

3. Install the dependencies:

   \`\`\`powershell
   python -m pip install --upgrade pip
   pip install -r requirements.txt
   \`\`\`

4. Set a local API key and start the service:

   \`\`\`powershell
   $env:ANPR_API_KEY = "local-development-secret"
   python -m uvicorn main:app --host 127.0.0.1 --port 8000
   \`\`\`

5. The health endpoint is \`http://127.0.0.1:8000/health\`. The first startup downloads the model files, so it needs internet access.

## Deploy the backend

Deploy this folder as a Docker web service on an always-on machine or container host. Use one worker initially so the ONNX models are loaded once and inference is serialized to avoid CPU and memory spikes.

Set these environment variables on the service:

- \`ANPR_API_KEY\`: a long random secret. Do not commit it or expose it in browser code.
- \`ANPR_DETECTOR_MODEL\`: \`yolo-v9-s-608-license-plate-end2end\`
- \`ANPR_OCR_MODEL\`: \`cct-s-v2-global-model\`
- \`ANPR_DETECTOR_CONFIDENCE\`: \`0.35\` as an initial development threshold. Tune it on a representative validation set.

Allow outbound HTTPS from the service so the model packages can fetch their weights on first startup. Check that \`/health\` reports \`ok: true\` after deployment.

## Connect the Vercel frontend

In the Vercel project settings, set:

- \`ANPR_API_URL\`: the backend's base URL, without \`/recognize\`.
- \`ANPR_API_KEY\`: the exact same secret configured on the backend.

Redeploy the Vercel project after adding these server-side environment variables. The browser only calls the same-origin \`/api/anpr\` route; the shared secret stays on the server.

## Capacity and reliability

There is no OCR.space monthly request counter in this design. Requests are limited by the CPU/GPU, memory, concurrency, uptime, network, and plan of the machine hosting this service. An always-on production deployment has an infrastructure cost; no service has literally infinite capacity.

Before using this for a real gate or security workflow, test it on a consented, representative dataset from the intended cameras and plate formats. Measure exact full-plate accuracy, missed-plate rate, false detections, and performance by lighting, distance, motion blur, and viewing angle. The confidence values are model scores, not calibrated probabilities that a reading is correct. Never use an OCR result alone to approve or deny access.

## Licensing review

FastALPR and open-image-models publish MIT-licensed source code. Review the separate terms for each downloaded model weight and training dataset before any commercial deployment; a source-code license does not automatically establish the license for every model artifact or dataset.
