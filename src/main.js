
import './style.css';

const app = document.querySelector('#app');

app.innerHTML = `
  <main class="workspace">
    <header class="page-header">
      <div class="heading-copy">
        <h1>Extract text from an image</h1>
        <p>Upload an image to recognize and extract its text.</p>
      </div>
    </header>

    <section class="tool-grid">
      <section class="panel upload-panel">
        <div class="panel-heading">
          <div>
            <span class="section-label">UPLOAD</span>
            <h2>Your document</h2>
            <p>Select an image or drag it into the area below.</p>
          </div>
          <span class="heading-icon" aria-hidden="true">↥</span>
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
          <div class="upload-illustration" aria-hidden="true">
            <svg viewBox="0 0 48 48" fill="none">
              <path
                d="M24 31V8m0 0L15 17m9-9 9 9"
                stroke="currentColor"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M10 30v8a3 3 0 0 0 3 3h22a3 3 0 0 0 3-3v-8"
                stroke="currentColor"
                stroke-width="2.5"
                stroke-linecap="round"
              />
            </svg>
          </div>

          <strong>Drop your image here</strong>
          <span class="browse-text">
            or <span class="browse-link">browse files</span>
          </span>
          <small>JPG, PNG, GIF or BMP</small>
        </div>

        <div id="filePreview" class="file-preview"></div>

        <div id="uploadStatus" class="upload-status" role="status">
          No image selected.
        </div>

        <div class="recognition-settings">
          <div class="settings-icon" aria-hidden="true">文</div>
          <div class="settings-copy">
            <strong>Automatic language detection</strong>
            <span>Recognize text in different languages and scripts.</span>
          </div>
          <span class="active-indicator" aria-label="Enabled"></span>
        </div>

        <button id="scanBtn" class="primary-btn" disabled>
          <span>Extract text</span>
          <span class="button-arrow" aria-hidden="true">→</span>
        </button>

        <div id="progressWrap" class="progress-wrap hidden">
          <div class="progress-label">
            <span id="progressText">Preparing image...</span>
            <span id="progressValue">0%</span>
          </div>
          <div
            class="progress-track"
            role="progressbar"
            aria-label="Extraction progress"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow="0"
            id="progressTrack"
          >
            <div id="progressBar" class="progress-bar"></div>
          </div>
        </div>
      </section>

      <section class="panel result-panel">
        <div class="panel-heading result-heading">
          <div>
            <span class="section-label">RESULT</span>
            <h2>Extracted text</h2>
            <p>Your recognized text will appear here.</p>
          </div>

          <span class="result-indicator" id="resultIndicator">
            <span class="indicator-dot"></span>
            Waiting
          </span>
        </div>

        <div class="result-toolbar">
          <span id="wordCount">0 words · 0 characters</span>

          <div class="result-actions">
            <button id="copyBtn" class="secondary-btn" disabled>
              <span aria-hidden="true">▣</span>
              Copy
            </button>

            <button id="downloadBtn" class="secondary-btn" disabled>
              <span aria-hidden="true">↓</span>
              Download
            </button>
          </div>
        </div>

        <textarea
          id="output"
          placeholder="Extracted text will appear here..."
          spellcheck="false"
          dir="auto"
          readonly
          aria-label="Extracted text, read only"
        ></textarea>

        <div class="result-footer">
          <span>Read-only text</span>
          <span>Select text to copy</span>
        </div>
      </section>
    </section>
  </main>

  <div id="toast" class="toast" role="status" aria-live="polite"></div>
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
let toastTimer = null;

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

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 2500);
}

function updateWordCount() {
  const text = output.value;

  const words = text.trim()
    ? text.trim().split(/\s+/u).length
    : 0;

  $('wordCount').textContent =
    `${words.toLocaleString()} words · ${text.length.toLocaleString()} characters`;

  $('copyBtn').disabled = !text.trim();
  $('downloadBtn').disabled = !text.trim();
}

function setResultState(message, active = false) {
  const indicator = $('resultIndicator');

  indicator.textContent = '';

  const dot = document.createElement('span');
  dot.className = 'indicator-dot';

  const label = document.createElement('span');
  label.textContent = message;

  if (active) {
    indicator.classList.add('processing');
  } else {
    indicator.classList.remove('processing');
  }

  indicator.append(dot, label);
}

function resetProgress() {
  $('progressWrap').classList.add('hidden');
  $('progressBar').style.width = '0%';
  $('progressValue').textContent = '0%';
  $('progressText').textContent = 'Preparing image...';
  $('progressTrack').setAttribute('aria-valuenow', '0');
}

function setProgress(value, message) {
  const percentage = Math.max(0, Math.min(100, Math.round(value)));

  $('progressWrap').classList.remove('hidden');
  $('progressBar').style.width = `${percentage}%`;
  $('progressValue').textContent = `${percentage}%`;
  $('progressText').textContent = message;
  $('progressTrack').setAttribute('aria-valuenow', String(percentage));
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

  $('resultStatus')?.replaceChildren();

  resetProgress();
  setResultState('Waiting');
  showStatus('No image selected.');
}

function handleFile(file) {
  if (!file || isProcessing) return;

  if (!allowedTypes.includes(file.type)) {
    showStatus(
      'Please select a JPG, PNG, GIF or BMP image.',
      'error'
    );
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
      showStatus('Image removed.');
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
      : 'Image selected.',
    'success'
  );

  setResultState('Ready');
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
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Image optimization failed.'));
        }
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
      'This GIF is larger than 1 MB. Please use a smaller GIF or a still image.'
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
      throw new Error('Could not prepare image optimization.');
    }

    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);

    context.drawImage(image, 0, 0, width, height);

    const quality = Math.max(0.45, 0.92 - attempt * 0.07);

    const blob = await canvasToBlob(canvas, quality);

    if (blob.size <= MAX_FILE_SIZE) {
      canvas.width = 0;
      canvas.height = 0;

      return new File(
        [blob],
        file.name.replace(/\.[^.]+$/, '') + '.jpg',
        {
          type: 'image/jpeg',
          lastModified: Date.now()
        }
      );
    }

    canvas.width = 0;
    canvas.height = 0;

    width = Math.round(width * 0.85);
    height = Math.round(height * 0.85);
  }

  throw new Error(
    'This image could not be optimized below 1 MB while preserving sufficient quality. Please try a smaller or clearer image.'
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

  scanBtn.innerHTML = `
    <span class="button-spinner"></span>
    Extracting...
  `;

  output.value = '';
  updateWordCount();

  setResultState('Processing', true);

  try {
    setProgress(5, 'Preparing image...');

    const optimizedFile = await optimizeImage(originalFile);

    if (optimizedFile.size > MAX_FILE_SIZE) {
      throw new Error('Image must be 1 MB or smaller after optimization.');
    }

    const formData = new FormData();
    formData.append('file', optimizedFile);

    setProgress(
      25,
      optimizedFile === originalFile
        ? 'Uploading image...'
        : 'Image optimized. Uploading...'
    );

    const response = await fetch('/api/ocr', {
      method: 'POST',
      body: formData
    });

    setProgress(75, 'Recognizing text...');

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'Text extraction failed.');
    }

    const extractedText = result.text || '';

    output.value = extractedText;
    updateWordCount();

    setProgress(100, 'Complete');

    if (extractedText.trim()) {
      setResultState('Complete');
      showStatus('Text extracted successfully.', 'success');
      showToast('Text extracted successfully.');
    } else {
      setResultState('No text found');
      showStatus('No readable text was found in this image.', 'error');
    }

  } catch (error) {
    console.error('OCR error:', error);

    setResultState('Failed');

    showStatus(
      error.message || 'Text extraction failed. Please try again.',
      'error'
    );

    showToast('Could not extract text.');

  } finally {
    isProcessing = false;

    scanBtn.disabled = !selectedFile;
    fileInput.disabled = false;

    dropZone.removeAttribute('aria-disabled');

    scanBtn.innerHTML = `
      <span>Extract text</span>
      <span class="button-arrow" aria-hidden="true">→</span>
    `;
  }
}

scanBtn.addEventListener('click', extractText);

async function copyExtractedText() {
  const text = output.value;

  if (!text.trim()) return;

  try {
    await navigator.clipboard.writeText(text);
    showToast('Copied to clipboard.');
  } catch (error) {
    // Fallback for browsers where Clipboard API is unavailable.
    try {
      output.focus();
      output.select();

      const copied = document.execCommand('copy');

      window.getSelection()?.removeAllRanges();

      if (!copied) {
        throw new Error('Copy command was unsuccessful.');
      }

      showToast('Copied to clipboard.');
    } catch (fallbackError) {
      console.error('Clipboard error:', fallbackError);
      showToast('Could not copy the text.');
    }
  }
}

$('copyBtn').addEventListener('click', copyExtractedText);

$('downloadBtn').addEventListener('click', () => {
  if (!output.value.trim()) return;

  const blob = new Blob([output.value], {
    type: 'text/plain;charset=utf-8'
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = 'extracted-text.txt';

  document.body.appendChild(link);
  link.click();
  link.remove();

  URL.revokeObjectURL(url);

  showToast('File downloaded.');
});

window.addEventListener('beforeunload', () => {
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
  }

  clearTimeout(toastTimer);
});

updateWordCount();
setResultState('Waiting');
