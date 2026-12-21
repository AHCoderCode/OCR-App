import * as ort from 'onnxruntime-web';
import { parse as parseYaml } from 'yaml';

const URLS = {
  detector: 'https://huggingface.co/wide-video/open-image-models-v0.5.1/resolve/main/yolo-v9-t-512-license-plates-end2end.onnx',
  plateModel: 'https://huggingface.co/bola23/trafficvision-plate-ocr-cct-s/resolve/main/cct_s_v2_global_v4e3_a70.onnx',
  plateConfigs: [
    'https://huggingface.co/bola23/trafficvision-plate-ocr-cct-s/resolve/main/cct_s_v2_global_plate_config.yaml'
  ],
  textDetector: 'https://huggingface.co/DjB314/RapidOCR/resolve/main/v3.9.2/onnx/PP-OCRv6/det/PP-OCRv6_det_tiny.onnx',
  englishModel: 'https://huggingface.co/DjB314/RapidOCR/resolve/main/v3.9.2/onnx/PP-OCRv6/rec/PP-OCRv6_rec_small.onnx',
  englishDict: 'https://huggingface.co/DjB314/RapidOCR/resolve/main/v3.9.2/paddle/PP-OCRv6/rec/PP-OCRv6_rec_small/ppocrv6_dict.txt',
  urduModel: 'https://huggingface.co/DjB314/RapidOCR/resolve/main/v3.9.2/onnx/PP-OCRv5/rec/arabic_PP-OCRv5_rec_mobile.onnx',
  urduDict: 'https://huggingface.co/DjB314/RapidOCR/resolve/main/v3.9.2/paddle/PP-OCRv5/rec/arabic_PP-OCRv5_rec_mobile/ppocrv5_arabic_dict.txt'
};

const CACHE_DB = 'browser-anpr-model-cache';
const DB_VERSION = 1;
const STORE = 'models';
const STATE_DB = 'browser-anpr-session';
const STATE_VERSION = 1;
const STATE_STORE = 'session';
const sessions = new Map();
let plateConfigPromise;
let ortReady = false;

const REGION_LABELS = [
  ['KHYBERPAKHTUNKHWA', 'Khyber Pakhtunkhwa', null],
  ['AZADJAMMUKASHMIR', 'Azad Jammu and Kashmir', null],
  ['GILGITBALTISTAN', 'Gilgit-Baltistan', null],
  ['BALOCHISTAN', 'Balochistan', null],
  ['PESHAWAR', 'Khyber Pakhtunkhwa', 'Peshawar'],
  ['KARACHI', 'Sindh', 'Karachi'],
  ['QUETTA', 'Balochistan', 'Quetta'],
  ['LAHORE', 'Punjab', 'Lahore'],
  ['MULTAN', 'Punjab', 'Multan'],
  ['MUZAFFARABAD', 'Azad Jammu and Kashmir', 'Muzaffarabad'],
  ['ICT', 'Islamabad Capital Territory', 'Islamabad'],
  ['ISLAMABAD', 'Islamabad Capital Territory', 'Islamabad'],
  ['SINDH', 'Sindh', null],
  ['PUNJAB', 'Punjab', null],
  ['GILGIT', 'Gilgit-Baltistan', 'Gilgit']
];
const URDU_PAKISTAN = ['پاکستان', 'الباكستان', 'باكستان'];

function configureRuntime() {
  if (ortReady) return;
  ort.env.logLevel = 'error';
  const cores = Number(navigator.hardwareConcurrency || 1);
  ort.env.wasm.numThreads = window.crossOriginIsolated
    ? Math.max(1, Math.min(4, cores))
    : 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
  ortReady = true;
}

function openDb() {
  return new Promise((resolve) => {
    if (!('indexedDB' in window)) return resolve(null);
    const request = indexedDB.open(CACHE_DB, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

function openStateDb() {
  return new Promise((resolve) => {
    if (!('indexedDB' in window)) return resolve(null);
    const request = indexedDB.open(STATE_DB, STATE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STATE_STORE)) {
        request.result.createObjectStore(STATE_STORE);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

function toArrayBuffer(value) {
  if (value instanceof ArrayBuffer) return value;
  if (ArrayBuffer.isView(value)) {
    return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
  }
  return null;
}

async function cacheRead(key) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(key);
    request.onsuccess = () => resolve(toArrayBuffer(request.result));
    request.onerror = () => resolve(null);
    tx.oncomplete = () => db.close();
    tx.onerror = () => {
      db.close();
      resolve(null);
    };
    tx.onabort = () => {
      db.close();
      resolve(null);
    };
  });
}

async function cacheWrite(key, value) {
  const db = await openDb();
  if (!db) {
    throw new Error('This browser could not open persistent storage for recognition models.');
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve(true);
    };
    tx.onerror = () => {
      const error = tx.error || new Error('The browser could not save a recognition model.');
      db.close();
      reject(error);
    };
    tx.onabort = () => {
      const error = tx.error || new Error('The browser cancelled saving a recognition model.');
      db.close();
      reject(error);
    };
  });
}

export async function saveBrowserState(file, plates = []) {
  const db = await openStateDb();
  if (!db) return false;

  try {
    await navigator.storage?.persist?.();
  } catch {
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STATE_STORE, 'readwrite');
    tx.objectStore(STATE_STORE).put({
      file,
      plates,
      updatedAt: Date.now()
    }, 'last-session');
    tx.oncomplete = () => {
      db.close();
      resolve(true);
    };
    tx.onerror = () => {
      const error = tx.error || new Error('The browser could not save this session.');
      db.close();
      reject(error);
    };
    tx.onabort = () => {
      const error = tx.error || new Error('The browser cancelled saving this session.');
      db.close();
      reject(error);
    };
  });
}

export async function restoreBrowserState() {
  const db = await openStateDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(STATE_STORE, 'readonly');
    const request = tx.objectStore(STATE_STORE).get('last-session');
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => resolve(null);
    tx.oncomplete = () => db.close();
    tx.onerror = () => {
      db.close();
      resolve(null);
    };
    tx.onabort = () => {
      db.close();
      resolve(null);
    };
  });
}

export async function clearBrowserState() {
  const db = await openStateDb();
  if (!db) return;
  await new Promise((resolve) => {
    const tx = db.transaction(STATE_STORE, 'readwrite');
    tx.objectStore(STATE_STORE).delete('last-session');
    tx.oncomplete = resolve;
    tx.onerror = resolve;
    tx.onabort = resolve;
  });
  db.close();
}
async function downloadBytes(url, label, onStatus) {
  const cached = await cacheRead(url);
  if (cached) return cached;
  onStatus?.('Downloading ' + label + ' for this browser…');
  let response;
  try {
    response = await fetch(url, { mode: 'cors', credentials: 'omit' });
  } catch (error) {
    throw new Error(label + ' could not be downloaded. The model host or your network blocked the browser request. Please check the connection and retry.');
  }
  if (!response.ok) throw new Error(label + ' download failed (' + response.status + ').');
  const bytes = await response.arrayBuffer();
  if (!bytes.byteLength) throw new Error(label + ' download was empty.');
  await cacheWrite(url, bytes);
  return bytes;
}

async function getSession(url, label, onStatus) {
  if (sessions.has(url)) return sessions.get(url);
  const pending = (async () => {
    configureRuntime();
    const bytes = await downloadBytes(url, label, onStatus);
    const options = {
      graphOptimizationLevel: 'all',
      enableCpuMemArena: true
    };

    if (navigator.gpu?.requestAdapter) {
      try {
        const adapter = await navigator.gpu.requestAdapter();
        if (adapter) {
          try {
            return await ort.InferenceSession.create(new Uint8Array(bytes), {
              ...options,
              executionProviders: ['webgpu', 'wasm']
            });
          } catch (error) {
            console.warn('WebGPU session unavailable; using WebAssembly.', error);
          }
        }
      } catch (error) {
        console.warn('WebGPU adapter unavailable; using WebAssembly.', error);
      }
    }

    return ort.InferenceSession.create(new Uint8Array(bytes), {
      ...options,
      executionProviders: ['wasm']
    });
  })();
  sessions.set(url, pending);
  try {
    return await pending;
  } catch (error) {
    sessions.delete(url);
    throw error;
  }
}

async function loadPlateConfig(onStatus) {
  if (!plateConfigPromise) {
    plateConfigPromise = (async () => {
      let lastError;
      for (const url of URLS.plateConfigs) {
        try {
          const cacheKey = 'config:' + url;
          const cached = await cacheRead(cacheKey);
          let configText;
          if (cached) {
            configText = new TextDecoder().decode(cached);
          } else {
            let response;
            try {
              response = await fetch(url, { mode: 'cors', credentials: 'omit' });
            } catch (error) {
              throw new Error('Plate OCR configuration could not be downloaded. The model host or your network blocked the browser request.');
            }
            if (!response.ok) throw new Error('Plate OCR configuration download failed (' + response.status + ').');
            configText = await response.text();
            await cacheWrite(cacheKey, new TextEncoder().encode(configText).buffer);
          }
          const config = parseYaml(configText);
          if (!config?.alphabet || !config?.img_height || !config?.img_width || !config?.max_plate_slots) {
            throw new Error('Plate OCR configuration is incomplete.');
          }
          return config;
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError || new Error('Plate OCR configuration is unavailable.');
    })();
  }
  onStatus?.('Preparing the plate recognition model…');
  try {
    return await plateConfigPromise;
  } catch (error) {
    plateConfigPromise = null;
    throw error;
  }
}

function canvasOf(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

async function fileToCanvas(file) {
  const bitmap = await createImageBitmap(file);
  const canvas = canvasOf(bitmap.width, bitmap.height);
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

function pixelsOf(canvas) {
  return canvas.getContext('2d', { willReadFrequently: true })
    .getImageData(0, 0, canvas.width, canvas.height);
}

function resizeCanvas(source, width, height) {
  const canvas = canvasOf(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

function enhancedCanvas(source) {
  const canvas = canvasOf(source.width, source.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.filter = 'contrast(1.22) saturate(1.08)';
  ctx.drawImage(source, 0, 0);
  ctx.filter = 'none';
  return canvas;
}

function makePlateDetectorInput(image) {
  const size = 512;
  const ratio = Math.min(size / image.height, size / image.width);
  const resizedWidth = Math.max(1, Math.round(image.width * ratio));
  const resizedHeight = Math.max(1, Math.round(image.height * ratio));
  const padX = (size - resizedWidth) / 2;
  const padY = (size - resizedHeight) / 2;
  const letterbox = canvasOf(size, size);
  const ctx = letterbox.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = 'rgb(114,114,114)';
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, Math.round(padX), Math.round(padY), resizedWidth, resizedHeight);

  const data = pixelsOf(letterbox).data;
  const plane = size * size;
  const tensorData = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i += 1) {
    const p = i * 4;
    tensorData[i] = data[p] / 255;
    tensorData[plane + i] = data[p + 1] / 255;
    tensorData[plane * 2 + i] = data[p + 2] / 255;
  }
  return {
    tensor: new ort.Tensor('float32', tensorData, [1, 3, size, size]),
    ratio, padX, padY
  };
}

async function detectPlates(image, onStatus) {
  onStatus?.('Loading the vehicle plate detector…');
  const session = await getSession(URLS.detector, 'Plate detector', onStatus);
  const prepared = makePlateDetectorInput(image);
  const outputMap = await session.run({
    [session.inputNames[0]]: prepared.tensor
  });
  const output = outputMap[session.outputNames[0]];
  const values = output.data;
  const plates = [];

  for (let i = 0; i + 6 < values.length; i += 7) {
    if (output.dims.length === 3 && output.dims[0] > 1 && Number(values[i]) !== 0) continue;
    const score = Number(values[i + 6]);
    if (!Number.isFinite(score) || score < 0.35) continue;

    const box = {
      x1: Math.max(0, Math.round((values[i + 1] - prepared.padX) / prepared.ratio)),
      y1: Math.max(0, Math.round((values[i + 2] - prepared.padY) / prepared.ratio)),
      x2: Math.min(image.width, Math.round((values[i + 3] - prepared.padX) / prepared.ratio)),
      y2: Math.min(image.height, Math.round((values[i + 4] - prepared.padY) / prepared.ratio))
    };
    if (box.x2 - box.x1 >= 8 && box.y2 - box.y1 >= 5) {
      plates.push({ box, detection_score: score });
    }
  }
  return plates.sort((a, b) => a.box.y1 - b.box.y1 || a.box.x1 - b.box.x1);
}

function cropCanvas(source, box) {
  const x = Math.max(0, Math.floor(box.x1));
  const y = Math.max(0, Math.floor(box.y1));
  const width = Math.min(source.width - x, Math.ceil(box.x2 - box.x1));
  const height = Math.min(source.height - y, Math.ceil(box.y2 - box.y1));
  if (width < 1 || height < 1) return null;
  const canvas = canvasOf(width, height);
  canvas.getContext('2d', { willReadFrequently: true })
    .drawImage(source, x, y, width, height, 0, 0, width, height);
  return canvas;
}

function makePlateOcrInput(crop, config) {
  const width = Number(config.img_width);
  const height = Number(config.img_height);
  const channels = String(config.image_color_mode || 'grayscale').toLowerCase() === 'rgb' ? 3 : 1;
  const resized = config.keep_aspect_ratio
    ? (() => {
        const ratio = Math.min(width / crop.width, height / crop.height);
        const rw = Math.max(1, Math.round(crop.width * ratio));
        const rh = Math.max(1, Math.round(crop.height * ratio));
        return { canvas: resizeCanvas(crop, rw, rh), width: rw, height: rh };
      })()
    : { canvas: resizeCanvas(crop, width, height), width, height };

  const source = pixelsOf(resized.canvas).data;
  const tensorData = new Uint8Array(width * height * channels);
  const padding = config.padding_color;
  const paddingValues = Array.isArray(padding) ? padding : [padding ?? 114];
  const pad = Number(paddingValues[0]);
  const safePad = Number.isFinite(pad) ? Math.max(0, Math.min(255, pad)) : 114;
  if (channels === 1) {
    tensorData.fill(safePad);
  } else {
    const padG = Number.isFinite(Number(paddingValues[1])) ? Number(paddingValues[1]) : safePad;
    const padB = Number.isFinite(Number(paddingValues[2])) ? Number(paddingValues[2]) : safePad;
    for (let i = 0; i < tensorData.length; i += 3) {
      tensorData[i] = safePad;
      tensorData[i + 1] = padG;
      tensorData[i + 2] = padB;
    }
  }

  const offsetX = config.keep_aspect_ratio ? Math.floor((width - resized.width) / 2) : 0;
  const offsetY = config.keep_aspect_ratio ? Math.floor((height - resized.height) / 2) : 0;
  for (let y = 0; y < resized.height; y += 1) {
    for (let x = 0; x < resized.width; x += 1) {
      const src = (y * resized.width + x) * 4;
      const dst = ((y + offsetY) * width + x + offsetX) * channels;
      if (channels === 1) {
        tensorData[dst] = Math.round(source[src] * 0.299 + source[src + 1] * 0.587 + source[src + 2] * 0.114);
      } else {
        tensorData[dst] = source[src];
        tensorData[dst + 1] = source[src + 1];
        tensorData[dst + 2] = source[src + 2];
      }
    }
  }

  return new ort.Tensor('uint8', tensorData, [1, height, width, channels]);
}

function decodePlate(outputs, config, session) {
  const plateName = session.outputNames.find((name) => name.toLowerCase() === 'plate') || session.outputNames[0];
  const regionName = session.outputNames.find((name) => name.toLowerCase() === 'region');
  const data = outputs[plateName].data;
  const alphabet = Array.isArray(config.alphabet) ? config.alphabet : Array.from(String(config.alphabet));
  const slots = Number(config.max_plate_slots);
  const vocab = alphabet.length;
  if (!slots || !vocab || data.length < slots * vocab) {
    throw new Error('Plate OCR returned an unsupported model output.');
  }

  const chars = [];
  const scores = [];
  for (let slot = 0; slot < slots; slot += 1) {
    let bestIndex = 0;
    let best = -Infinity;
    for (let j = 0; j < vocab; j += 1) {
      const value = Number(data[slot * vocab + j]);
      if (value > best) {
        best = value;
        bestIndex = j;
      }
    }
    chars.push(alphabet[bestIndex]);
    scores.push(Math.max(0, Math.min(1, best)));
  }

  let text = chars.join('');
  const padChar = String(config.pad_char || '');
  if (padChar) {
    while (text.endsWith(padChar)) text = text.slice(0, -padChar.length);
  }

  let modelRegion = null;
  let modelRegionScore = null;
  if (regionName && Array.isArray(config.plate_regions) && config.plate_regions.length) {
    const regionData = outputs[regionName].data;
    let bestIndex = 0;
    let best = -Infinity;
    for (let i = 0; i < regionData.length; i += 1) {
      if (Number(regionData[i]) > best) {
        best = Number(regionData[i]);
        bestIndex = i;
      }
    }
    modelRegion = config.plate_regions[bestIndex] || null;
    modelRegionScore = Math.max(0, Math.min(1, best));
  }

  return {
    text,
    character_score: scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : null,
    model_region_hint: modelRegion,
    model_region_score: modelRegionScore
  };
}

async function readPlate(crop, config, onStatus) {
  const session = await getSession(URLS.plateModel, 'Plate character recognition', onStatus);
  const tensor = makePlateOcrInput(crop, config);
  const outputs = await session.run({ [session.inputNames[0]]: tensor });
  return decodePlate(outputs, config, session);
}

function makeTextDetectorInput(image) {
  const shortSide = Math.min(image.width, image.height);
  let ratio = Math.max(736 / Math.max(shortSide, 1), 1);
  let width = Math.max(32, Math.round(image.width * ratio / 32) * 32);
  let height = Math.max(32, Math.round(image.height * ratio / 32) * 32);
  if (width * height > 8_000_000) {
    const shrink = Math.sqrt(8_000_000 / (width * height));
    width = Math.max(32, Math.round(width * shrink / 32) * 32);
    height = Math.max(32, Math.round(height * shrink / 32) * 32);
  }

  const resized = resizeCanvas(image, width, height);
  const data = pixelsOf(resized).data;
  const plane = width * height;
  const tensorData = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i += 1) {
    const p = i * 4;
    tensorData[i] = data[p + 2] / 127.5 - 1;
    tensorData[plane + i] = data[p + 1] / 127.5 - 1;
    tensorData[plane * 2 + i] = data[p] / 127.5 - 1;
  }

  return {
    tensor: new ort.Tensor('float32', tensorData, [1, 3, height, width]),
    width, height
  };
}

function findTextComponents(data, outWidth, outHeight, inputWidth, inputHeight) {
  const total = outWidth * outHeight;
  const binary = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    if (Number(data[i]) > 0.3) binary[i] = 1;
  }

  const dilated = new Uint8Array(total);
  for (let y = 0; y < outHeight; y += 1) {
    for (let x = 0; x < outWidth; x += 1) {
      const index = y * outWidth + x;
      if (!binary[index]) continue;
      dilated[index] = 1;
      if (x + 1 < outWidth) dilated[index + 1] = 1;
      if (y + 1 < outHeight) dilated[index + outWidth] = 1;
      if (x + 1 < outWidth && y + 1 < outHeight) {
        dilated[index + outWidth + 1] = 1;
      }
    }
  }

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const components = [];

  for (let start = 0; start < total && components.length < 100; start += 1) {
    if (visited[start] || !dilated[start]) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    let minX = outWidth;
    let minY = outHeight;
    let maxX = -1;
    let maxY = -1;
    let sum = 0;
    let area = 0;
    let scorePixels = 0;

    while (head < tail) {
      const position = queue[head++];
      const x = position % outWidth;
      const y = Math.floor(position / outWidth);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      area += 1;
      if (binary[position]) {
        sum += Number(data[position]);
        scorePixels += 1;
      }

      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= outWidth || ny >= outHeight) continue;
          const next = ny * outWidth + nx;
          if (!visited[next] && dilated[next]) {
            visited[next] = 1;
            queue[tail++] = next;
          }
        }
      }
    }

    const width = maxX - minX + 1;
    const height = maxY - minY + 1;
    if (scorePixels < 8 || width < 3 || height < 3) continue;

    const score = sum / Math.max(1, scorePixels);
    if (score < 0.5) continue;

    const marginX = Math.max(2, Math.round(height * 0.35));
    const marginY = Math.max(2, Math.round(height * 0.3));
    const sx = inputWidth / outWidth;
    const sy = inputHeight / outHeight;
    components.push({
      x1: Math.max(0, Math.floor((minX - marginX) * sx)),
      y1: Math.max(0, Math.floor((minY - marginY) * sy)),
      x2: Math.min(inputWidth, Math.ceil((maxX + 1 + marginX) * sx)),
      y2: Math.min(inputHeight, Math.ceil((maxY + 1 + marginY) * sy)),
      score
    });
  }

  return components
    .sort((a, b) => b.score - a.score || a.y1 - b.y1 || a.x1 - b.x1)
    .slice(0, 60)
    .sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
}
function groupTextLineBoxes(boxes) {
  const ordered = [...boxes].sort((a, b) =>
    ((a.y1 + a.y2) / 2) - ((b.y1 + b.y2) / 2) || a.x1 - b.x1
  );
  const lines = [];

  for (const box of ordered) {
    const centerY = (box.y1 + box.y2) / 2;
    const height = box.y2 - box.y1;
    const line = lines.find((candidate) => {
      const candidateCenterY = (candidate.y1 + candidate.y2) / 2;
      const candidateHeight = candidate.y2 - candidate.y1;
      const verticalOverlap = Math.min(candidate.y2, box.y2) - Math.max(candidate.y1, box.y1);
      const minHeight = Math.max(1, Math.min(height, candidateHeight));
      const horizontalGap = box.x1 > candidate.x2
        ? box.x1 - candidate.x2
        : candidate.x1 > box.x2
          ? candidate.x1 - box.x2
          : 0;
      return verticalOverlap / minHeight > 0.35 &&
        Math.abs(centerY - candidateCenterY) < Math.max(height, candidateHeight) * 0.55 &&
        horizontalGap < Math.max(height, candidateHeight) * 3;
    });

    if (!line) {
      lines.push({ ...box });
    } else {
      line.x1 = Math.min(line.x1, box.x1);
      line.y1 = Math.min(line.y1, box.y1);
      line.x2 = Math.max(line.x2, box.x2);
      line.y2 = Math.max(line.y2, box.y2);
      line.score = Math.max(line.score, box.score);
    }
  }

  return lines.sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
}

async function detectLabelBoxes(crop, onStatus) {
  onStatus?.('Finding visible country and region text…');
  const session = await getSession(URLS.textDetector, 'Label text detector', onStatus);
  const prepared = makeTextDetectorInput(crop);
  const outputs = await session.run({ [session.inputNames[0]]: prepared.tensor });
  const output = outputs[session.outputNames[0]];
  const dims = output.dims;
  const outHeight = Number(dims[dims.length - 2]);
  const outWidth = Number(dims[dims.length - 1]);
  if (!outHeight || !outWidth || outHeight * outWidth > output.data.length) {
    throw new Error('Label detector returned an unsupported output shape.');
  }

  const scaleX = crop.width / prepared.width;
  const scaleY = crop.height / prepared.height;
  const originalSizeBoxes = findTextComponents(
    output.data, outWidth, outHeight, prepared.width, prepared.height
  ).map((box) => ({
    x1: Math.round(box.x1 * scaleX),
    y1: Math.round(box.y1 * scaleY),
    x2: Math.round(box.x2 * scaleX),
    y2: Math.round(box.y2 * scaleY),
    score: box.score
  }));
  return groupTextLineBoxes(originalSizeBoxes);
}

function cropTextLine(source, box) {
  const x = Math.max(0, Math.floor(box.x1));
  const y = Math.max(0, Math.floor(box.y1));
  const width = Math.min(source.width - x, Math.ceil(box.x2 - box.x1));
  const height = Math.min(source.height - y, Math.ceil(box.y2 - box.y1));
  if (width < 4 || height < 4) return null;
  const canvas = canvasOf(width, height);
  canvas.getContext('2d', { willReadFrequently: true })
    .drawImage(source, x, y, width, height, 0, 0, width, height);
  return canvas;
}

async function getDictionary(url, key, onStatus) {
  const cached = await cacheRead(key);
  if (cached) return new TextDecoder().decode(cached);
  onStatus?.('Loading the ' + key.split(':').pop() + ' OCR dictionary…');
  const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!response.ok) throw new Error('OCR character dictionary download failed.');
  const text = await response.text();
  await cacheWrite(key, new TextEncoder().encode(text).buffer);
  return text;
}

async function recognizeLabelLine(crop, lang, onStatus) {
  const arabic = lang === 'arabic';
  const modelUrl = arabic ? URLS.urduModel : URLS.englishModel;
  const dictUrl = arabic ? URLS.urduDict : URLS.englishDict;
  const dictionary = await getDictionary(dictUrl, 'dictionary:' + lang, onStatus);
  const chars = dictionary.replace(/\r/g, '').split('\n').filter(Boolean);
  chars.push(' ');
  chars.unshift('');

  const session = await getSession(modelUrl, arabic ? 'Urdu label recognizer' : 'English label recognizer', onStatus);
  const h = 48;
  const maxW = 320;
  const ratio = crop.width / Math.max(1, crop.height);
  const resizedW = Math.max(1, Math.min(maxW, Math.ceil(h * ratio)));
  const data = pixelsOf(resizeCanvas(crop, resizedW, h)).data;
  const tensorData = new Float32Array(3 * h * maxW);

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < resizedW; x += 1) {
      const src = (y * resizedW + x) * 4;
      const dst = y * maxW + x;
      tensorData[dst] = data[src + 2] / 127.5 - 1;
      tensorData[h * maxW + dst] = data[src + 1] / 127.5 - 1;
      tensorData[h * maxW * 2 + dst] = data[src] / 127.5 - 1;
    }
  }

  const tensor = new ort.Tensor('float32', tensorData, [1, 3, h, maxW]);
  const outputMap = await session.run({ [session.inputNames[0]]: tensor });
  const output = outputMap[session.outputNames[0]];
  const dims = output.dims;
  const timeSteps = Number(dims[dims.length - 2]);
  const vocab = Number(dims[dims.length - 1]);
  if (!timeSteps || !vocab || output.data.length < timeSteps * vocab) {
    throw new Error('Label OCR returned an unsupported output shape.');
  }

  let previous = -1;
  let text = '';
  const confidence = [];
  for (let step = 0; step < timeSteps; step += 1) {
    let bestIndex = 0;
    let best = -Infinity;
    for (let j = 0; j < vocab; j += 1) {
      const value = Number(output.data[step * vocab + j]);
      if (value > best) {
        best = value;
        bestIndex = j;
      }
    }
    if (bestIndex !== 0 && bestIndex !== previous && chars[bestIndex]) {
      text += chars[bestIndex];
      confidence.push(Math.max(0, Math.min(1, best)));
    }
    previous = bestIndex;
  }

  return {
    text: text.trim(),
    score: confidence.length ? confidence.reduce((a, b) => a + b, 0) / confidence.length : 0,
    language: lang
  };
}

function reverseString(text) {
  return Array.from(text || '').reverse().join('');
}

function normalizeLatin(text) {
  return String(text || '').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function locateRegion(texts) {
  const matches = [];

  for (const rawText of texts) {
    const rawValue = String(rawText || '');
    const normalized = normalizeLatin(rawValue);
    const tokens = rawValue.toUpperCase().match(/[A-Z0-9]+/g) || [];

    for (const [marker, region, city] of REGION_LABELS) {
      const found = marker === 'ICT'
        ? tokens.includes('ICT')
        : normalized.includes(marker);

      if (found) matches.push({ region, city, rawText: rawValue });
    }
  }

  const regions = [...new Set(matches.map((item) => item.region))];
  if (regions.length !== 1) return null;

  const region = regions[0];
  const matched = matches.find((item) => item.region === region);

  return {
    region_hint: region,
    city_hint: matched?.city || null,
    matched_text: matched?.rawText || ''
  };
}

function isPakistanText(text) {
  const value = String(text || '').replace(/\s/g, '');
  const reversed = reverseString(value);
  return URDU_PAKISTAN.some((word) => value.includes(word) || reversed.includes(word)) ||
    /PAKISTAN/i.test(value);
}

async function addLabelHints(plate, sourceImage, onStatus) {
  const plateWidth = plate.box.x2 - plate.box.x1;
  const plateHeight = plate.box.y2 - plate.box.y1;
  const paddingX = Math.max(10, Math.round(plateWidth * 0.45));
  const paddingTop = Math.max(10, Math.round(plateHeight * 0.45));
  const paddingBottom = Math.max(24, Math.round(plateHeight * 1.35));
  const searchBox = {
    x1: Math.max(0, plate.box.x1 - paddingX),
    y1: Math.max(0, plate.box.y1 - paddingTop),
    x2: Math.min(sourceImage.width, plate.box.x2 + paddingX),
    y2: Math.min(sourceImage.height, plate.box.y2 + paddingBottom)
  };
  const crop = cropCanvas(sourceImage, searchBox);
  if (!crop) return plate;

  try {
    const boxes = await detectLabelBoxes(crop, onStatus);
    const englishResults = [];
    const urduResults = [];

    for (let index = 0; index < boxes.length && index < 8; index += 1) {
      const line = cropTextLine(crop, boxes[index]);
      if (!line) continue;

      const results = await Promise.all([
        recognizeLabelLine(line, 'english', onStatus).catch(() => null),
        recognizeLabelLine(line, 'arabic', onStatus).catch(() => null)
      ]);

      if (results[0]?.text) {
        englishResults.push({ ...results[0], line_index: index });
      }
      if (results[1]?.text) {
        urduResults.push({ ...results[1], line_index: index });
      }
    }

    const plateKey = normalizeLatin(plate.text);
    const uniqueByText = new Map();
    const candidates = [...englishResults, ...urduResults]
      .sort((a, b) => a.line_index - b.line_index || b.score - a.score);

    for (const item of candidates) {
      const value = String(item.text || '').trim();
      const latinKey = normalizeLatin(value);
      const exactKey = value.normalize('NFKC').replace(/\s+/g, ' ').toUpperCase();
      if (!value || (plateKey && latinKey &&
        (latinKey === plateKey || (latinKey.length >= 3 && plateKey.includes(latinKey))))) {
        continue;
      }
      const key = latinKey || exactKey;
      const previous = uniqueByText.get(key);
      if (!previous || item.score > previous.score) {
        uniqueByText.set(key, item);
      }
    }

    const uniqueVisible = [...uniqueByText.values()].sort(
      (a, b) => a.line_index - b.line_index || b.score - a.score
    );
    const pakistan = uniqueVisible.find((item) => isPakistanText(item.text));

    if (pakistan) {
      plate.country_hint = 'Pakistan';
      plate.country_text = pakistan.text;
      plate.country_score = pakistan.score;
    }

    const regionMatch = locateRegion(englishResults.map((item) => item.text));
    if (regionMatch) {
      const matchedResult = englishResults.find(
        (item) => item.text === regionMatch.matched_text
      );
      plate.region_hint = regionMatch.region_hint;
      plate.region_score = matchedResult?.score ?? null;
      plate.city_hint = regionMatch.city_hint;
      plate.region_text = regionMatch.matched_text;
    }

    plate.visible_texts = uniqueVisible.map((item) => ({
      text: item.text,
      language: item.language,
      score: item.score
    }));
    plate.label_ocr_texts = plate.visible_texts;
  } catch (error) {
    console.warn('Visible label OCR unavailable:', error);
    plate.label_ocr_error = error.message || 'Visible label OCR unavailable';
  }

  return plate;
}
function iou(a, b) {
  const x1 = Math.max(a.x1, b.x1);
  const y1 = Math.max(a.y1, b.y1);
  const x2 = Math.min(a.x2, b.x2);
  const y2 = Math.min(a.y2, b.y2);
  const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - intersection;
  return union > 0 ? intersection / union : 0;
}

function mergePasses(first, second) {
  const merged = [...first];
  for (const candidate of second) {
    const match = merged.find((item) => iou(item.box, candidate.box) > 0.45);
    if (!match) {
      merged.push(candidate);
    } else if ((candidate.character_score || 0) > (match.character_score || 0)) {
      const alternatives = [match.text, ...(match.alternative_texts || [])].filter(Boolean);
      Object.assign(match, candidate, { alternative_texts: alternatives });
    } else if (candidate.text && candidate.text !== match.text) {
      match.alternative_texts = [...new Set([...(match.alternative_texts || []), candidate.text])];
    }
  }
  return merged.sort((a, b) => a.box.y1 - b.box.y1 || a.box.x1 - b.box.x1);
}

async function runRecognitionPass(image, config, onStatus) {
  const detections = await detectPlates(image, onStatus);
  const results = [];
  for (const detection of detections) {
    const crop = cropCanvas(image, detection.box);
    if (!crop) continue;
    const text = await readPlate(crop, config, onStatus);
    results.push({
      text: text.text,
      detection_score: detection.detection_score,
      character_score: text.character_score,
      region_hint: text.model_region_hint,
      region_score: text.model_region_score,
      country_hint: null,
      country_text: null,
      country_score: null,
      city_hint: null,
      alternative_texts: [],
      box: detection.box,
      human_verification_required: true
    });
  }
  return results;
}

export async function preloadBrowserAnpr(onStatus = () => {}) {
  onStatus('Preparing the plate detector and plate reader…');
  await Promise.all([
    getSession(URLS.detector, 'Plate detector', onStatus),
    getSession(URLS.plateModel, 'Plate character recognition', onStatus),
    loadPlateConfig(onStatus)
  ]);
  onStatus('Plate models are ready and saved in this browser.');
  return true;
}
export async function runBrowserAnpr(file, onStatus = () => {}) {
  if (!(file instanceof File)) throw new Error('Choose an image first.');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Please choose a JPG, PNG or WebP image.');
  }
  if (file.size > 4 * 1024 * 1024) {
    throw new Error('This image is larger than 4 MB. Choose a smaller image.');
  }

  onStatus('Preparing the image in this browser…');
  const image = await fileToCanvas(file);
  if (image.width * image.height > 30_000_000) {
    throw new Error('This image is larger than the supported 30-megapixel limit.');
  }

  onStatus('Loading the plate recognition configuration…');
  const config = await loadPlateConfig(onStatus);
  let plates = await runRecognitionPass(image, config, onStatus);

  if (!plates.length || plates.some((plate) => !plate.text || !Number.isFinite(plate.character_score) || plate.character_score < 0.6)) {
    onStatus('Checking uncertain readings with image enhancement…');
    plates = mergePasses(plates, await runRecognitionPass(enhancedCanvas(image), config, onStatus));
  }

  return {
    engine: 'browser-fast-alpr-onnx',
    processing_location: 'browser',
    human_verification_required: true,
    plates
  };
}

export async function enrichBrowserAnprLabels(file, plates, onStatus = () => {}) {
  if (!(file instanceof File)) throw new Error('Choose an image first.');
  if (!Array.isArray(plates) || plates.length === 0) return plates || [];
  const image = await fileToCanvas(file);
  for (const plate of plates) {
    await addLabelHints(plate, image, onStatus);
  }
  return plates;
}
