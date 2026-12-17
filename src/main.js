
import './style.css';
import { createWorker } from 'tesseract.js';

const app = document.querySelector('#app');

app.innerHTML = `
  <header class="topbar">
    <a class="brand" href="#">
      <span class="brand-icon">T</span>
      <span>textora</span>
    </a>

    <div class="privacy-badge">
      <span class="privacy-dot"></span>
      Private browser processing
    </div>
  </header>

  <main class="workspace">
    <section class="intro">
      <p class="eyebrow">DOCUMENT INTELLIGENCE</p>
      <h1>Turn documents into <span>text.</span></h1>
      <p class="subtitle">
        Extract text from images and PDF documents in seconds.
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
          accept="image/*"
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
          <small>JPG, PNG, WEBP, GIF or BMP · Maximum 20 MB</small>
        </div>

        <div id="filePreview" class="file-preview"></div>

        <div id="uploadStatus" class="upload-status" role="status">
          Waiting for an image.
        </div>

        <div class="recognition-settings">
          <h3>Recognition settings</h3>

          <label for="language">Document language</label>

          <select id="language">
            <option value="eng">English</option>
            <option value="urd">Urdu</option>
            <option value="ara">Arabic</option>
            <option value="spa">Spanish</option>
            <option value="fra">French</option>
            <option value="deu">German</option>
          </select>

          <small>Choose the language used in your document.</small>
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
    <span>Free OCR · Browser-based processing</span>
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
let worker = null;
let workerLanguage = null;
let isProcessing = false;

const allowedTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp'
];

const allowedExtensions = [
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'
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

  const extension = file.name.split('.').pop().toLowerCase();

  const supported =
    allowedTypes.includes(file.type) ||
    (allowedExtensions.includes(extension) &&
      (!file.type || file.type.startsWith('image/')));

  if (!supported) {
    showStatus('Please select a supported image.', 'error');
    return;
  }

  if (file.size > 20 * 1024 * 1024) {
    showStatus('Image must be smaller than 20 MB.', 'error');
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
  size.textContent =
    `${(file.size / 1024 / 1024).toFixed(2)} MB`;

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

  showStatus('Image selected successfully.', 'success');
  $('resultStatus').textContent = 'Ready for extraction';
}

// Explicitly open the file picker when the upload area is clicked.
dropZone.addEventListener('click', () => {
  if (!isProcessing) {
    fileInput.click();
  }
});

// Allow keyboard users to open the picker too.
dropZone.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    fileInput.click();
  }
});

// Detect file selection.
fileInput.addEventListener('change', (event) => {
  const file = event.currentTarget.files?.[0];

  if (file) {
    handleFile(file);
  }

  // Allows selecting the same file again later.
  event.currentTarget.value = '';
});

// Drag and drop support.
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
    const file = event.dataTransfer.files?.[0];
    handleFile(file);
  }
});

async function getWorker(language) {
  if (worker && workerLanguage === language) {
    return worker;
  }

  if (worker) {
    await worker.terminate();
    worker = null;
    workerLanguage = null;
  }

  setProgress(2, 'Loading OCR engine...');

  const newWorker = await createWorker(language, 1, {
    logger: (message) => {
      const progress = message.progress || 0;

      if (message.status === 'recognizing text') {
        setProgress(55 + progress * 45, 'Recognizing text...');
      } else {
        setProgress(5 + progress * 45, 'Preparing recognition engine...');
      }
    }
  });

  worker = newWorker;
  workerLanguage = language;

  return worker;
}

async function extractText() {
  if (!selectedFile || isProcessing) return;

  isProcessing = true;

  scanBtn.disabled = true;
  fileInput.disabled = true;
  dropZone.setAttribute('aria-disabled', 'true');

  scanBtn.textContent = 'Processing...';

  output.value = '';
  updateWordCount();

  $('resultStatus').textContent = 'Recognition in progress';

  try {
    const activeWorker = await getWorker($('language').value);

    setProgress(55, 'Analyzing your image...');

    const result = await activeWorker.recognize(selectedFile);

    output.value = result.data.text;

    updateWordCount();

    setProgress(100, 'Recognition complete');

    if (result.data.text.trim()) {
      $('resultStatus').textContent =
        `Completed · ${Math.round(result.data.confidence)}% confidence`;

      showStatus('Text extracted successfully.', 'success');
      showToast('Text extracted successfully!');
    } else {
      $('resultStatus').textContent = 'No text detected';
      showStatus('No readable text found.', 'error');
    }

  } catch (error) {
    console.error('OCR error:', error);

    $('resultStatus').textContent = 'Recognition failed';

    showStatus(
      'OCR failed. Check your internet connection and try again.',
      'error'
    );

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
  if (worker) worker.terminate();
  if (previewUrl) URL.revokeObjectURL(previewUrl);
});

updateWordCount();
