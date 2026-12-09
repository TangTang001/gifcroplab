import { LIMITS } from './config.js';
import { GifError, normalizeError } from './gif/errors.js';
import { prepareEditorGIF } from './gif/editor-transfer.js';

const byId = id => document.getElementById(id);
const fileInput = byId('file');
const stage = byId('stage');
const image = byId('preview-image');
const preview = byId('preview');
const choose = byId('choose');
const status = byId('file-status');
const alert = byId('file-error');
const toolNote = byId('tool-note');
let worker, timer, previewUrl;
let selectedFile, handingOff = false;
let selection = 0;

function showSelection(hasFile) {
  choose.hidden = hasFile;
  for (const element of [preview, byId('file-actions'), byId('gif-details')]) {
    element.hidden = !hasFile;
  }
}

function stopInspection() {
  clearTimeout(timer);
  timer = undefined;
  worker?.terminate();
  worker = undefined;
}

function clearPreview() {
  selectedFile = undefined;
  toolNote.textContent = 'Select a GIF first to run an editing tool with its default settings.';
  byId('filename').textContent = 'No GIF selected';
  showSelection(false);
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
    if (file.size > LIMITS.maxFileBytes) {
      throw new GifError('RESOURCE_LIMIT', { limit: 'maxFileBytes', actual: file.size, allowed: LIMITS.maxFileBytes });
    }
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
      if (data.error) return showError(new GifError(data.error.code, data.error.details));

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
      byId('frame-count').textContent = `${data.frameCount} ${data.frameCount === 1 ? 'frame' : 'frames'}`;
      byId('duration').textContent = `${data.duration / 1000} s`;
      byId('file-size').textContent = file.size < 1024 ? `${file.size} B`
        : file.size < 1024 ** 2 ? `${(file.size / 1024).toFixed(2)} KiB`
          : `${(file.size / 1024 ** 2).toFixed(2)} MiB`;
      byId('filename').textContent = file.name;
      showSelection(true);
      selectedFile = file;
      toolNote.textContent = 'Choose an editing tool to open this GIF with its default settings.';
      status.textContent = 'GIF preview ready.';
    };
    worker.postMessage(file);
  } catch (error) {
    showError(error);
  }
}

choose.addEventListener('click', () => fileInput.click());
byId('replace-file').addEventListener('click', () => fileInput.click());
byId('clear-file').addEventListener('click', () => {
  selection++;
  clearPreview();
  alert.textContent = '';
  status.textContent = 'GIF cleared.';
  choose.focus({ preventScroll: true });
});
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

for (const link of byId('editor-tools').querySelectorAll('[data-gif-transfer]')) {
  link.addEventListener('click', async event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (timer !== undefined) {
      event.preventDefault();
      status.textContent = 'Wait for the GIF preview before opening a tool.';
      return;
    }
    if (!selectedFile) return;
    event.preventDefault();
    if (handingOff) return;
    const current = selection;
    handingOff = true;
    alert.textContent = '';
    status.textContent = 'Opening your GIF in the selected tool…';
    try {
      const destination = await prepareEditorGIF(selectedFile, link.pathname);
      if (current === selection) location.assign(destination);
    } catch {
      if (current === selection) {
        status.textContent = '';
        alert.textContent = 'Could not open your GIF in that tool. Try again, or open the tool from the menu and choose your file there.';
      }
    } finally {
      handingOff = false;
    }
  });
}

addEventListener('pageshow', event => {
  if (event.persisted && selectedFile) status.textContent = 'GIF preview ready.';
});
