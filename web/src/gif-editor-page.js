import { LIMITS } from './config.js';
import { GifError, normalizeError } from './gif/errors.js';

const byId = id => document.getElementById(id);
const fileInput = byId('file');
const stage = byId('stage');
const image = byId('preview-image');
const preview = byId('preview');
const status = byId('file-status');
const alert = byId('file-error');
let worker, timer, previewUrl;
let selection = 0;

function stopInspection() {
  clearTimeout(timer);
  worker?.terminate();
  worker = undefined;
}

function clearPreview() {
  preview.hidden = true;
  image.removeAttribute('src');
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
}

function showError(error) {
  selection++;
  stopInspection();
  clearPreview();
  status.textContent = '';
  alert.textContent = normalizeError(error).message;
}

function openGIF(file) {
  if (!file) return;
  const current = ++selection;
  stopInspection();
  clearPreview();
  alert.textContent = '';
  status.textContent = 'Reading GIF…';

  try {
    if (file.size > LIMITS.maxFileBytes) throw new GifError('RESOURCE_LIMIT');
    if (typeof Worker === 'undefined') throw new GifError('UNSUPPORTED_ENV');
    worker = new Worker(new URL('./gif/editor-preview-worker.js', import.meta.url), { type: 'module' });
    timer = setTimeout(() => showError(new GifError('TIMEOUT')), LIMITS.timeoutMs);
    worker.onerror = event => {
      event.preventDefault();
      showError(new GifError('UNSUPPORTED_ENV'));
    };
    worker.onmessageerror = () => showError(new GifError('PROCESSING_FAILED'));
    worker.onmessage = async ({ data }) => {
      if (current !== selection) return;
      if (data.error) return showError(new GifError(data.error));

      worker.terminate();
      worker = undefined;
      previewUrl = URL.createObjectURL(data.preview);
      image.src = previewUrl;
      try {
        await image.decode();
      } catch {
        if (current === selection) showError(new GifError('CORRUPT_GIF'));
        return;
      }
      if (current !== selection) return;
      stopInspection();
      byId('original-size').textContent = `${data.width} × ${data.height} px`;
      byId('frame-count').textContent = data.frameCount;
      byId('duration').textContent = `${data.duration / 1000} s`;
      byId('file-size').textContent = file.size < 1024 ? `${file.size} B`
        : file.size < 1024 ** 2 ? `${(file.size / 1024).toFixed(2)} KiB`
          : `${(file.size / 1024 ** 2).toFixed(2)} MiB`;
      preview.hidden = false;
      status.textContent = 'GIF preview ready.';
    };
    worker.postMessage(file);
  } catch (error) {
    showError(error);
  }
}

byId('choose').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  openGIF(fileInput.files[0]);
  fileInput.value = '';
});
stage.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  stage.classList.add('drag-over');
});
stage.addEventListener('dragleave', event => {
  if (!stage.contains(event.relatedTarget)) stage.classList.remove('drag-over');
});
stage.addEventListener('drop', event => {
  event.preventDefault();
  stage.classList.remove('drag-over');
  openGIF(event.dataTransfer.files[0]);
});
