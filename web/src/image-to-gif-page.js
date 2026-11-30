import { LIMITS } from './config.js';
import { MAX_IMAGES, canvasError, fileSizeError } from './gif/image-source.js';

const byId = id => document.getElementById(id);
const fileInput = byId('file'), list = byId('frames'), form = byId('gif-form');
const choose = byId('choose'), stage = byId('stage'), cancel = byId('cancel');
const status = byId('status'), alert = byId('file-error'), progress = byId('progress');
const widthInput = byId('width'), loop = byId('loop'), plays = byId('plays');
const fit = byId('fit'), background = byId('background');
const result = byId('result'), download = byId('download');
const items = [];
const names = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
let manuallyOrdered = false, dragged, stopTask, resultURL;

function setMessage(message, error = false) {
  alert.textContent = error ? message : '';
  status.textContent = error ? '' : message;
}

function updateSettings() {
  byId('custom-plays').hidden = loop.value !== 'custom';
  byId('background-setting').hidden = fit.value !== 'contain';
  const width = widthInput.valueAsNumber, first = items[0];
  byId('output-size').textContent = first && Number.isInteger(width) && width > 0 && width <= 65535
    ? `${width} × ${Math.max(1, Math.round(width * first.height / first.width))} px` : '';
}

function clearResult() {
  if (resultURL) URL.revokeObjectURL(resultURL);
  resultURL = null;
  result.removeAttribute('src');
  download.removeAttribute('href');
  byId('result-filled').hidden = true;
  byId('result-empty').hidden = false;
}

function move(from, to) {
  if (from === to || from < 0 || to < 0 || to >= items.length) return;
  items.splice(to, 0, items.splice(from, 1)[0]);
  manuallyOrdered = true;
  clearResult();
  render();
}

function render() {
  byId('image-count').textContent = `${items.length} / ${MAX_IMAGES} images`;
  list.hidden = items.length === 0;
  list.replaceChildren();
  for (const [index, item] of items.entries()) {
    const row = byId('frame-template').content.firstElementChild.cloneNode(true);
    row.draggable = true;
    row.dataset.index = index;
    row.querySelector('img').src = item.url;
    const label = row.querySelector('.frame-name');
    label.textContent = item.file.name;
    label.title = item.file.name;
    for (const [action, caption, disabled] of [
      ['up', 'Move up', index === 0],
      ['down', 'Move down', index === items.length - 1],
      ['remove', 'Remove', false],
    ]) {
      const button = row.querySelector(`[data-action="${action}"]`);
      button.disabled = disabled;
      button.setAttribute('aria-label', `${caption} ${item.file.name}`);
    }
    list.append(row);
  }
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
      choose.disabled = byId('settings').disabled = byId('create').disabled = false;
      list.inert = false;
      cancel.hidden = progress.hidden = true;
      if (error) reject(error); else resolve(data);
    }
    stopTask = () => finish(new Error('Cancelled.'));
    choose.disabled = byId('settings').disabled = byId('create').disabled = true;
    list.inert = true;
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
    clearResult();
    render();
    setMessage(items.length === 1 ? 'Add one more image to make a GIF.' : `${items.length} images ready.`);
  } catch (error) {
    showError(error);
  }
}

choose.addEventListener('click', () => fileInput.click());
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
  if (action === 'remove') {
    URL.revokeObjectURL(items.splice(index, 1)[0].url);
    if (!items.length) manuallyOrdered = false;
    clearResult();
    render();
    const next = list.children[Math.min(index, items.length - 1)];
    (next?.querySelector('[data-action="remove"]') || choose).focus();
  } else {
    const to = index + (action === 'up' ? -1 : 1);
    move(index, to);
    const row = list.children[to], same = row?.querySelector(`[data-action="${action}"]`);
    if (same) (same.disabled ? row.querySelector('[data-action="remove"]') : same).focus();
  }
  setMessage('');
});
list.addEventListener('dragstart', event => {
  const row = event.target.closest('li');
  if (!row || stopTask) return;
  dragged = Number(row.dataset.index);
  event.dataTransfer.setData('text/plain', row.querySelector('.frame-name').textContent);
  event.dataTransfer.effectAllowed = 'move';
});
list.addEventListener('dragover', event => {
  if (dragged === undefined || !event.target.closest('li') || stopTask) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
});
list.addEventListener('drop', event => {
  const row = event.target.closest('li');
  if (!row || dragged === undefined || stopTask) return;
  event.preventDefault();
  move(dragged, Number(row.dataset.index));
  dragged = undefined;
  setMessage('');
});
list.addEventListener('dragend', () => { dragged = undefined; });
form.addEventListener('input', () => {
  updateSettings();
  clearResult();
  setMessage('');
});
cancel.addEventListener('click', () => stopTask?.());

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (stopTask) return;
  if (items.length < 2) return setMessage('Add at least 2 images to make a GIF.', true);
  const count = items.length;
  if (count > LIMITS.maxFrames) return setMessage('The GIF would exceed 500 frames. Remove some images.', true);
  const width = widthInput.valueAsNumber, seconds = byId('duration').valueAsNumber;
  if (!Number.isInteger(width) || width < 1 || width > 65_535) return setMessage('Enter a whole-number width from 1 to 65,535 px.', true);
  if (seconds < 0.05 || seconds > 10 || !Number.isFinite(seconds)) return setMessage('Enter a frame duration from 0.05 to 10 seconds.', true);
  const custom = plays.valueAsNumber;
  if (loop.value === 'custom' && (!Number.isInteger(custom) || custom < 2 || custom > 65_536)) {
    return setMessage('Enter 2 to 65,536 total plays, or choose Play once.', true);
  }
  const height = Math.max(1, Math.round(width * items[0].height / items[0].width));
  const advice = 'Choose a smaller output width.';
  if (height > 65_535) return setMessage(`The output height is ${height} px. GIF supports up to 65,535 px per side. ${advice}`, true);
  const limit = canvasError(width, height, advice);
  if (limit) return setMessage(limit, true);
  const pixels = width * height * count;
  if (pixels > LIMITS.maxTotalFramePixels) {
    return setMessage(`The output would use ${pixels.toLocaleString('en-US')} total frame pixels. The limit is 60,000,000. Choose a smaller width or remove images.`, true);
  }
  const settings = {
    width, height, fit: fit.value, background: fit.value === 'contain' ? background.value : 'transparent',
    delay: Math.round(seconds * 100) * 10, repeat: loop.value === 'custom' ? custom - 1 : Number(loop.value),
  };
  try {
    const { gif } = await runTask({
      items: items.map(({ file, type }) => ({ file, type })), settings,
    }, count, 'Encoding');
    clearResult();
    resultURL = URL.createObjectURL(gif);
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
