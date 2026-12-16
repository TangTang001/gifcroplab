import { bindResultGIF } from './gif/editor-transfer.js';
import { LIMITS } from './config.js';
import { MAX_IMAGES, canvasError, fileSizeError } from './gif/image-source.js';

const byId = id => document.getElementById(id);
const fileInput = byId('file'), list = byId('frames'), form = byId('gif-form');
const choose = byId('choose'), stage = byId('stage'), cancel = byId('cancel');
const add = byId('add-images'), left = byId('move-left'), right = byId('move-right');
const preview = byId('selected-image'), previewCanvas = byId('preview-canvas');
const status = byId('status'), alert = byId('file-error'), progress = byId('progress');
const sizeMode = byId('size-mode'), widthInput = byId('width'), loop = byId('loop'), plays = byId('plays');
const fit = byId('fit'), background = byId('background');
const result = byId('result'), download = byId('download');
const items = [];
const GIF_SIDE_LIMIT = 65_535;
const AUTO_MAX_WIDTH = 480;
const names = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
let manuallyOrdered = false, selected, previewed, previewURL, dragged, dragTarget, touchPointer, stopTask, resultURL;

function setMessage(message, error = false) {
  alert.textContent = error ? message : '';
  status.textContent = error ? '' : message;
}

function outputSize() {
  const first = items[0];
  if (!first) return null;
  const heightAt = width => Math.max(1, Math.round(width * first.height / first.width));
  const width = sizeMode.value === 'custom' ? widthInput.valueAsNumber : first.width;
  if (sizeMode.value === 'auto') {
    const pixelLimit = Math.min(LIMITS.maxCanvasPixels, Math.floor(LIMITS.maxTotalFramePixels / items.length));
    let low = 1, high = Math.min(width, AUTO_MAX_WIDTH);
    // Find the widest size that fits after the output height is rounded.
    while (low < high) {
      const candidate = Math.ceil((low + high) / 2);
      const height = heightAt(candidate);
      if (height <= GIF_SIDE_LIMIT && candidate * height <= pixelLimit) low = candidate;
      else high = candidate - 1;
    }
    return { width: low, height: Math.min(GIF_SIDE_LIMIT, heightAt(low)) };
  }
  if (sizeMode.value === 'custom' && (!Number.isInteger(width) || width < 1 || width > GIF_SIDE_LIMIT)) return null;
  return { width, height: heightAt(width) };
}

function outputBackground() {
  return fit.value === 'contain' ? background.value : 'transparent';
}

function updateSettings() {
  byId('custom-plays').hidden = loop.value !== 'custom';
  byId('background-setting').hidden = fit.value !== 'contain';
  byId('custom-width').hidden = sizeMode.value !== 'custom';
  byId('size-help').textContent = sizeMode.value === 'auto'
    ? 'Shrinks the first image’s canvas to fit the limits. Keeps its size when possible.'
    : sizeMode.value === 'original' ? 'Uses the first image’s width and height.' : 'Height follows the first image’s ratio.';
  const size = outputSize();
  byId('output-size').textContent = size ? `${size.width} × ${size.height} px` : '';
  previewCanvas.hidden = !size;
  if (size) previewCanvas.style.setProperty('--preview-ratio', size.width / size.height);
  previewCanvas.dataset.fit = fit.value;
  previewCanvas.dataset.background = outputBackground();
}

let resultBlob;
bindResultGIF(download, () => resultBlob);

function clearResult() {
  resultBlob = null;
  download.closest('.result-filled').querySelector('.transfer-error')?.remove();
  if (resultURL) URL.revokeObjectURL(resultURL);
  resultURL = null;
  result.removeAttribute('src');
  download.removeAttribute('href');
  byId('result-filled').hidden = true;
  byId('result-empty').hidden = false;
}

function swap(from, to) {
  if (from === to || from < 0 || to < 0 || to >= items.length) return;
  [items[from], items[to]] = [items[to], items[from]];
  manuallyOrdered = true;
  clearResult();
  render();
}

function updateSelection(scroll = false) {
  const index = items.indexOf(selected);
  left.disabled = !!stopTask || index <= 0;
  right.disabled = !!stopTask || index < 0 || index === items.length - 1;
  for (const [position, row] of Array.from(list.children).entries()) {
    row.querySelector('.frame-select').setAttribute('aria-pressed', String(position === index));
  }
  if (scroll && index >= 0) list.children[index].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (previewed === selected) return;
  if (previewURL) URL.revokeObjectURL(previewURL);
  previewed = selected;
  previewURL = selected ? URL.createObjectURL(selected.file.slice(0, selected.file.size, selected.type)) : null;
  if (previewURL) preview.src = previewURL;
  else preview.removeAttribute('src');
  byId('selected-name').textContent = selected?.file.name ?? '';
}

function render() {
  byId('image-count').textContent = `${items.length} / ${MAX_IMAGES} images`;
  const empty = items.length === 0;
  list.hidden = byId('selected-preview').hidden = byId('image-actions').hidden = empty;
  choose.hidden = !empty;
  list.replaceChildren();
  for (const [index, item] of items.entries()) {
    const row = byId('frame-template').content.firstElementChild.cloneNode(true);
    row.draggable = true;
    row.dataset.index = index;
    row.querySelector('img').src = item.url;
    const select = row.querySelector('.frame-select');
    select.title = item.file.name;
    select.setAttribute('aria-label', `Preview frame ${index + 1}: ${item.file.name}`);
    row.querySelector('.frame-remove').setAttribute('aria-label', `Remove ${item.file.name}`);
    list.append(row);
  }
  updateSelection();
  updateSettings();
}

function runTask(payload, total, verb) {
  return new Promise((resolve, reject) => {
    let worker, finished = false;
    const suggestion = payload.files ? 'Try fewer images or resize the source images.' : 'Try fewer images or a smaller output width.';
    const timer = setTimeout(() => finish(new Error(`Processing stopped after 60 seconds. ${suggestion}`)), LIMITS.timeoutMs);
    function finish(error, data) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      worker?.terminate();
      stopTask = null;
      choose.disabled = add.disabled = byId('settings').disabled = byId('create').disabled = false;
      list.inert = false;
      updateSelection();
      cancel.hidden = progress.hidden = true;
      if (error) reject(error); else resolve(data);
    }
    stopTask = () => finish(new Error('Cancelled.'));
    choose.disabled = add.disabled = byId('settings').disabled = byId('create').disabled = true;
    list.inert = true;
    updateSelection();
    cancel.hidden = progress.hidden = false;
    progress.max = total;
    progress.value = 0;
    setMessage(`${verb} image 1 of ${total}…`);
    try {
      worker = new Worker(new URL('./gif/image-to-gif-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        if (data.progress) {
          progress.value = data.progress - 1;
          setMessage(`${verb} image ${data.progress} of ${total}…`);
        } else if (data.error) finish(new Error(data.error));
        else finish(null, data);
      };
      worker.onerror = event => {
        event.preventDefault();
        finish(new Error('The image worker could not run. Try an up-to-date browser.'));
      };
      worker.onmessageerror = () => finish(new Error('The browser could not read the result. Try smaller images.'));
      worker.postMessage(payload);
    } catch {
      finish(new Error('This browser could not start the image worker. Try an up-to-date browser.'));
    }
  });
}

function showError(error) {
  setMessage(error.message, error.message !== 'Cancelled.');
}

async function addFiles(files) {
  if (stopTask || !files.length) return;
  const chooseHadFocus = document.activeElement === choose;
  const count = items.length + files.length;
  if (count > MAX_IMAGES) {
    setMessage(`You selected ${count} images in total. Add up to 20 images. Select fewer files or remove some first.`, true);
    return;
  }
  const tooLarge = files.find(file => file.size > LIMITS.maxFileBytes);
  if (tooLarge) {
    setMessage(fileSizeError(tooLarge), true);
    return;
  }
  try {
    const sourcePixels = items.reduce((total, item) => total + item.width * item.height, 0);
    const loaded = await runTask({ files, sourcePixels }, files.length, 'Checking');
    const added = loaded.items.map(({ thumbnail, ...metadata }, index) => ({
      ...metadata, file: files[index], url: URL.createObjectURL(thumbnail),
    }));
    const compare = (a, b) => names.compare(a.file.name, b.file.name);
    items.push(...(manuallyOrdered ? added.sort(compare) : added));
    if (!manuallyOrdered) items.sort(compare);
    selected ??= items[0];
    clearResult();
    render();
    if (chooseHadFocus) list.querySelector('[aria-pressed="true"]').focus();
    setMessage(items.length === 1 ? 'Add one more image to make a GIF.' : `${items.length} images ready.`);
  } catch (error) {
    showError(error);
  }
}

for (const button of [choose, add]) button.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const files = Array.from(fileInput.files);
  fileInput.value = '';
  addFiles(files);
});
stage.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = stopTask ? 'none' : 'copy';
  stage.classList.toggle('drag-over', !stopTask);
});
stage.addEventListener('dragleave', event => {
  if (!stage.contains(event.relatedTarget)) stage.classList.remove('drag-over');
});
stage.addEventListener('drop', event => {
  event.preventDefault();
  stage.classList.remove('drag-over');
  addFiles(Array.from(event.dataTransfer.files));
});
list.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (stopTask || !button) return;
  const index = Number(button.closest('li').dataset.index), { action } = button.dataset;
  if (action === 'select') {
    selected = items[index];
    updateSelection();
    return;
  }
  const [removed] = items.splice(index, 1);
  URL.revokeObjectURL(removed.url);
  const neighbor = Math.min(index, items.length - 1);
  if (removed === selected) selected = items[neighbor];
  if (!items.length) manuallyOrdered = false;
  clearResult();
  render();
  (list.children[neighbor]?.querySelector('.frame-select') || choose).focus();
  setMessage('');
});

for (const [button, delta] of [[left, -1], [right, 1]]) {
  button.addEventListener('click', () => {
    const index = items.indexOf(selected);
    swap(index, index + delta);
    updateSelection(true);
    if (button.disabled) list.children[index + delta]?.querySelector('.frame-select').focus();
    setMessage('');
  });
}

function markDropTarget(row) {
  dragTarget?.classList.remove('drag-target');
  dragTarget = row && row.parentElement === list && Number(row.dataset.index) !== dragged ? row : null;
  dragTarget?.classList.add('drag-target');
}

function endDrag(swapFrames = false) {
  const target = dragTarget;
  const from = dragged;
  markDropTarget(null);
  dragged = touchPointer = undefined;
  if (swapFrames && target && !stopTask) {
    swap(from, Number(target.dataset.index));
    setMessage('');
  }
}

list.addEventListener('dragstart', event => {
  const row = event.target.closest('li');
  if (!row || stopTask) return;
  dragged = Number(row.dataset.index);
  event.dataTransfer.setData('text/plain', items[dragged].file.name);
  event.dataTransfer.effectAllowed = 'move';
});
list.addEventListener('dragover', event => {
  if (dragged === undefined || stopTask) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  markDropTarget(event.target.closest('li'));
});
list.addEventListener('dragleave', event => {
  if (!list.contains(event.relatedTarget)) markDropTarget(null);
});
list.addEventListener('drop', event => {
  if (dragged === undefined || stopTask) return;
  event.preventDefault();
  markDropTarget(event.target.closest('li'));
  endDrag(true);
});
list.addEventListener('dragend', () => endDrag());
list.addEventListener('pointerdown', event => {
  const grip = event.target.closest('.frame-grip');
  if (!grip || event.pointerType === 'mouse' || stopTask || dragged !== undefined) return;
  touchPointer = event.pointerId;
  dragged = Number(grip.closest('li').dataset.index);
  list.setPointerCapture(touchPointer);
});
list.addEventListener('pointermove', event => {
  if (event.pointerId !== touchPointer) return;
  markDropTarget(document.elementFromPoint(event.clientX, event.clientY)?.closest('li'));
});
list.addEventListener('pointerup', event => { if (event.pointerId === touchPointer) endDrag(true); });
list.addEventListener('lostpointercapture', event => { if (event.pointerId === touchPointer) endDrag(); });
form.addEventListener('input', () => {
  updateSettings();
  clearResult();
  setMessage('');
});
byId('reset-settings').addEventListener('click', () => {
  form.reset();
  updateSettings();
  clearResult();
  setMessage('Settings reset.');
});
cancel.addEventListener('click', () => stopTask?.());

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (stopTask) return;
  if (items.length < 2) return setMessage('Add at least 2 images to make a GIF.', true);
  const count = items.length;
  if (count > LIMITS.maxFrames) return setMessage('The GIF would exceed 500 frames. Remove some images.', true);
  const size = outputSize(), seconds = byId('duration').valueAsNumber;
  if (!size) return setMessage('Enter a whole-number width from 1 to 65,535 px.', true);
  const { width, height } = size;
  if (seconds < 0.05 || seconds > 10 || !Number.isFinite(seconds)) return setMessage('Enter a frame duration from 0.05 to 10 seconds.', true);
  const custom = plays.valueAsNumber;
  if (loop.value === 'custom' && (!Number.isInteger(custom) || custom < 2 || custom > 65_536)) {
    return setMessage('Enter 2 to 65,536 total plays, or choose Play once.', true);
  }
  const advice = 'Use Auto or choose a smaller custom width.';
  if (width > GIF_SIDE_LIMIT || height > GIF_SIDE_LIMIT) {
    return setMessage(`The output is ${width} × ${height} px. GIF supports up to 65,535 px per side. ${advice}`, true);
  }
  const limit = canvasError(width, height, advice);
  if (limit) return setMessage(limit, true);
  const pixels = width * height * count;
  if (pixels > LIMITS.maxTotalFramePixels) {
    return setMessage(`The output would use ${pixels.toLocaleString('en-US')} total frame pixels. The limit is ${LIMITS.maxTotalFramePixels.toLocaleString('en-US')}. ${advice} You can also remove images.`, true);
  }
  const settings = {
    width, height, fit: fit.value, background: outputBackground(),
    delay: Math.round(seconds * 100) * 10, repeat: loop.value === 'custom' ? custom - 1 : Number(loop.value),
  };
  try {
    const { gif } = await runTask({
      items: items.map(({ file, type }) => ({ file, type })), settings,
    }, count, 'Encoding');
    clearResult();
    resultBlob = gif;
    resultURL = URL.createObjectURL(resultBlob);
    result.src = download.href = resultURL;
    const size = gif.size >= 1024 ** 2 ? `${(gif.size / 1024 ** 2).toFixed(2)} MiB`
      : gif.size >= 1024 ? `${(gif.size / 1024).toFixed(1)} KiB` : `${gif.size} bytes`;
    byId('result-info').textContent = `${count} frames · ${width} × ${height} px · ${size}`;
    byId('result-filled').hidden = false;
    byId('result-empty').hidden = true;
    setMessage('GIF ready to download.');
  } catch (error) {
    showError(error);
  }
});
