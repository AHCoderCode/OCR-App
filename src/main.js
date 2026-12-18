
import './style.css';

const app = document.querySelector('#app');

app.innerHTML = `
  <header class="topbar">
    <a class="brand" href="#">
      <span class="brand-icon">T</span>
      <span>textora</span>
    </a>

    <div class="privacy-badge">
      <span class="privacy-dot"></span>
      Secure server processing
    </div>
  </header>

  <main class="workspace">
    <section class="intro">
      <p class="eyebrow">DOCUMENT INTELLIGENCE</p>
      <h1>Turn documents into <span>text.</span></h1>
      <p class="subtitle">
        Extract text from images and documents in seconds.
      </p>
    </section>

    <section class="tool-grid">
      <section class="panel upload-panel">
        <div class="panel-heading">
          <div>
            <h2>Upload document</h2>
            <p>Choose an image to get started.</p>
          </div>
          <span class="step-number">01</span>
        </div>

        <input
          id="fileInput"
          type="file"
          accept="image/jpeg,image/png,image/gif,image/bmp"
          hidden
        >

        <div
          class="drop-zone"
          id="dropZone"
          role="button"
          tabindex="0"
          aria-label="Choose an image or drop an image here"
        >
          <span class="upload-icon">↑</span>
          <strong>Drop your image here</strong>
          <span class="browse-text">or browse files</span>
          <small>JPG, PNG, GIF or BMP · Automatic optimization</small>
        </div>

        <div id="filePreview" class="file-preview"></div>

        <div id="uploadStatus" class="upload-status" role="status">
          Waiting for an image.
        </div>

        <div class="recognition-settings">
          <h3>Recognition settings</h3>
          <label>Document language</label>
          <div class="auto-detection">
            <strong>Automatic detection</strong>
            <small>
              Engine 3 detects languages and mixed scripts automatically.
            </small>
          </div>
        </div>

        <button id="scanBtn" class="primary-btn" disabled>
          <span>✦</span>
          Extract text
          <span class="button-arrow">→</span>
        </button>

        <div id="progressWrap" class="progress-wrap hidden">
          <div class="progress-label">
            <span id="progressText">Preparing OCR...</span>
            <span id="progressValue">0%</span>
          </div>

          <div class="progress-track">
            <div id="progressBar" class="progress-bar"></div>
          </div>
        </div>
      </section>

      <section class="panel result-panel">
        <div class="panel-heading">
          <div>
            <h2>Extracted text</h2>
            <p>Your recognized text will appear here.</p>
          </div>
          <span class="step-number">02</span>
        </div>

        <div class="result-toolbar">
          <span id="wordCount">0 words · 0 characters</span>

          <div class="result-actions">
            <button id="copyBtn" class="secondary-btn" disabled>
              Copy
            </button>

            <button id="downloadBtn" class="secondary-btn" disabled>
              ↓ TXT
            </button>
          </div>
        </div>

        <textarea
          id="output"
          placeholder="Your extracted text will appear here..."
          spellcheck="false"
          dir="auto"
        ></textarea>

        <div class="result-footer">
          <span id="resultStatus">Waiting for recognition</span>
          <span>Editable output</span>
        </div>
      </section>
    </section>
  </main>

  <footer class="footer">
    <span class="footer-brand">TEXTORA</span>
    <span>Multilingual OCR · Automatic language detection</span>
  </footer>

  <div id="toast" class="toast" role="status"></div>
`;

const $ = (id) => document.getElementById(id);

const fileInput = $('fileInput');
const dropZone = $('dropZone');
const filePreview = $('filePreview');
const uploadStatus = $('uploadStatus');
const scanBtn = $('scanBtn');
const output = $('output');

let selectedFile = null;
let previewUrl = null;
let isProcessing = false;

const MAX_FILE_SIZE = 1024 * 1024;

const allowedTypes = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/bmp'
];

function showStatus(message, type = '') {
  uploadStatus.textContent = message;
  uploadStatus.className = `upload-status ${type}`;
}

function showToast(message) {
  const toast = $('toast');

  toast.textContent = message;
  toast.classList.add('show');

  setTimeout(() => toast.classList.remove('show'), 2500);
}

function updateWordCount() {
  const text = output.value;

  const words = text.trim()
    ? text.trim().split(/\s+/u).length
    : 0;

  $('wordCount').textContent =
    `${words} words · ${text.length} characters`;

  $('copyBtn').disabled = !text.trim();
  $('downloadBtn').disabled = !text.trim();
}

function resetProgress() {
  $('progressWrap').classList.add('hidden');
  $('progressBar').style.width = '0%';
  $('progressValue').textContent = '0%';
  $('progressText').textContent = 'Preparing OCR...';
}

function setProgress(value, message) {
  const percentage = Math.max(0, Math.min(100, Math.round(value)));

  $('progressWrap').classList.remove('hidden');
  $('progressBar').style.width = `${percentage}%`;
  $('progressValue').textContent = `${percentage}%`;
  $('progressText').textContent = message;
}

function removePreview() {
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  }

  filePreview.replaceChildren();
}

function clearFile() {
  removePreview();

  selectedFile = null;
  fileInput.value = '';

  scanBtn.disabled = true;

  output.value = '';
  updateWordCount();

  $('resultStatus').textContent = 'Waiting for recognition';

  resetProgress();
  showStatus('Waiting for an image.');
}

function handleFile(file) {
  if (!file || isProcessing) return;

  if (!allowedTypes.includes(file.type)) {
    showStatus('Please select a JPG, PNG, GIF or BMP image.', 'error');
    return;
  }

  clearFile();

  selectedFile = file;
  previewUrl = URL.createObjectURL(file);

  const image = document.createElement('img');
  image.src = previewUrl;
  image.alt = 'Uploaded image preview';

  const details = document.createElement('div');
  details.className = 'file-details';

  const name = document.createElement('strong');
  name.textContent = file.name;

  const size = document.createElement('small');
  size.textContent = `${(file.size / 1024).toFixed(1)} KB`;

  details.append(name, size);

  const removeButton = document.createElement('button');
  removeButton.type = 'button';
  removeButton.className = 'remove-button';
  removeButton.textContent = '×';
  removeButton.setAttribute('aria-label', 'Remove image');

  removeButton.addEventListener('click', () => {
    if (!isProcessing) {
      clearFile();
      showStatus('Image removed.', 'success');
    }
  });

  const card = document.createElement('div');
  card.className = 'preview-card';

  card.append(image, details, removeButton);
  filePreview.appendChild(card);

  scanBtn.disabled = false;

  showStatus(
    file.size > MAX_FILE_SIZE
      ? 'Large image selected. It will be optimized automatically.'
      : 'Image selected successfully.',
    'success'
  );

  $('resultStatus').textContent = 'Ready for extraction';
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };

    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read this image.'));
    };

    image.src = url;
  });
}

function canvasToBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => {
        if (blob) resolve(blob);
        else reject(new Error('Image compression failed.'));
      },
      'image/jpeg',
      quality
    );
  });
}

async function optimizeImage(file) {
  if (file.size <= MAX_FILE_SIZE) {
    return file;
  }

  if (file.type === 'image/gif') {
    throw new Error(
      'This GIF is larger than 1 MB. Please use a smaller GIF or convert it to a still image.'
    );
  }

  const image = await loadImage(file);

  let width = image.naturalWidth;
  let height = image.naturalHeight;

  const MAX_DIMENSION = 4000;

  if (Math.max(width, height) > MAX_DIMENSION) {
    const scale = MAX_DIMENSION / Math.max(width, height);

    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    const canvas = document.createElement('canvas');

    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext('2d');

    if (!context) {
      throw new Error('Could not prepare image compression.');
    }

    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);

    context.drawImage(image, 0, 0, width, height);

    const quality = Math.max(0.45, 0.92 - attempt * 0.07);

    const blob = await canvasToBlob(canvas, quality);

    if (blob.size <= MAX_FILE_SIZE) {
      return new File(
        [blob],
        file.name.replace(/\.[^.]+$/, '') + '.jpg',
        { type: 'image/jpeg', lastModified: Date.now() }
      );
    }

    canvas.width = 0;
    canvas.height = 0;

    width = Math.round(width * 0.85);
    height = Math.round(height * 0.85);
  }

  throw new Error(
    'This image could not be compressed below 1 MB while preserving sufficient quality. Please try a smaller or clearer image.'
  );
}

dropZone.addEventListener('click', () => {
  if (!isProcessing) fileInput.click();
});

dropZone.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();

    if (!isProcessing) fileInput.click();
  }
});

fileInput.addEventListener('change', (event) => {
  const file = event.currentTarget.files?.[0];

  if (file) handleFile(file);

  event.currentTarget.value = '';
});

dropZone.addEventListener('dragover', (event) => {
  event.preventDefault();

  if (!isProcessing) {
    dropZone.classList.add('dragging');
  }
});

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('dragging');
});

dropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropZone.classList.remove('dragging');

  if (!isProcessing) {
    handleFile(event.dataTransfer.files?.[0]);
  }
});

async function extractText() {
  if (!selectedFile || isProcessing) return;

  isProcessing = true;

  const originalFile = selectedFile;

  scanBtn.disabled = true;
  fileInput.disabled = true;
  dropZone.setAttribute('aria-disabled', 'true');

  scanBtn.textContent = 'Processing...';

  output.value = '';
  updateWordCount();

  $('resultStatus').textContent = 'Recognition in progress';

  try {
    setProgress(5, 'Preparing your image...');

    const optimizedFile = await optimizeImage(originalFile);

    if (optimizedFile.size > MAX_FILE_SIZE) {
      throw new Error('Image must be 1 MB or smaller after optimization.');
    }

    const formData = new FormData();
    formData.append('file', optimizedFile);

    setProgress(
      25,
      optimizedFile === originalFile
        ? 'Uploading original image...'
        : 'Image optimized. Uploading...'
    );

    const response = await fetch('/api/ocr', {
      method: 'POST',
      body: formData
    });

    setProgress(75, 'Recognizing text...');

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'OCR processing failed.');
    }

    const extractedText = result.text || '';

    output.value = extractedText;
    updateWordCount();

    setProgress(100, 'Recognition complete');

    if (extractedText.trim()) {
      $('resultStatus').textContent = 'Extraction completed';

      showStatus('Text extracted successfully.', 'success');
      showToast('Text extracted successfully!');
    } else {
      $('resultStatus').textContent = 'No text detected';
      showStatus('No readable text found in this image.', 'error');
    }

  } catch (error) {
    console.error('OCR error:', error);

    $('resultStatus').textContent = 'Recognition failed';

    showStatus(
      error.message || 'OCR failed. Please try again.',
      'error'
    );

    showToast('Could not extract text.');

  } finally {
    isProcessing = false;

    scanBtn.disabled = !selectedFile;
    fileInput.disabled = false;

    dropZone.removeAttribute('aria-disabled');

    scanBtn.innerHTML =
      '<span>✦</span> Extract text <span class="button-arrow">→</span>';
  }
}

scanBtn.addEventListener('click', extractText);

output.addEventListener('input', updateWordCount);

$('copyBtn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(output.value);
    showToast('Text copied!');
  } catch (error) {
    console.error(error);
    showToast('Could not access clipboard.');
  }
});

$('downloadBtn').addEventListener('click', () => {
  const blob = new Blob([output.value], {
    type: 'text/plain;charset=utf-8'
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = 'textora-extracted.txt';
  link.click();

  URL.revokeObjectURL(url);

  showToast('Text downloaded!');
});

window.addEventListener('beforeunload', () => {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
});

updateWordCount();
