# Number Plate Reader

A Vite frontend with a self-hosted Python number-plate detection and recognition service.

## Current architecture

- The browser uploads a JPG, PNG, or WebP vehicle image to \`/api/anpr\`.
- The Vercel Edge route forwards it to the private Python service.
- The Python service runs FastALPR with ONNX Runtime and returns detected plate text, model scores, and image coordinates.
- The browser highlights detected regions and displays the readings for manual checking.

The OCR.space document endpoint has been retired on this branch. The new service does not use an OCR-space API key.

## Models

- Plate detector: \`yolo-v9-s-608-license-plate-end2end\`
- Plate OCR: \`cct-s-v2-global-model\`

The 608 detector is a higher-resolution option for detecting smaller plates. Published model evaluation numbers are dataset-specific and are not a guarantee for a particular camera, country, vehicle, angle, or lighting condition.

## Run the frontend

\`\`\`powershell
npm.cmd install
npm.cmd run dev
\`\`\`

The frontend expects the backend to be connected through the Vercel API route. Without the Vercel environment variables, the UI will return a clear setup error.

## Backend setup

See [anpr-service/README.md](anpr-service/README.md) for Python 3.12 local setup, Docker deployment, required environment variables, and connecting the service to Vercel.

Set the following server-side Vercel environment variables after deploying the Python service:

- \`ANPR_API_URL\`: backend base URL, without the \`/recognize\` path.
- \`ANPR_API_KEY\`: the same private shared secret configured on the backend.

## Important limitations

This repository is an engineering prototype, not a certified security product. OCR reads characters; it does not verify registration, authenticity, ownership, or whether a physical plate is forged. Every reading must be checked against the image and independently verified before any access decision.

Before real-world use, validate on a consented dataset from the target location. Measure exact full-plate accuracy, missed detections, false detections, and results across day/night, rain, glare, blur, distance, and viewing angles. Do not describe the system as error-free or unlimited: throughput depends on the server capacity and availability.

Review the license and terms for each model weight and dataset before commercial deployment.
