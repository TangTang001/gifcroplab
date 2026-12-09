import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import { LIMITS } from '../config.js';
import { canvasError, inspectImage } from './image-source.js';

const MAX_OUTPUT_MIB = 20;

async function decode(file, type) {
  try {
    return await createImageBitmap(file.slice(0, file.size, type));
  } catch {
    throw new Error(`“${file.name}” could not be decoded. Export it again or choose another image.`);
  }
}

async function inspect(files, sourcePixels) {
  const items = [];
  for (const [index, file] of files.entries()) {
    self.postMessage({ progress: index + 1 });
    const type = await inspectImage(file);
    const image = await decode(file, type);
    try {
      const { width, height } = image;
      const limit = canvasError(width, height, 'Resize the source image before adding it.');
      if (limit) throw new Error(`“${file.name}” — ${limit}`);
      sourcePixels += width * height;
      if (sourcePixels > LIMITS.maxTotalFramePixels) {
        throw new Error(`The source images total ${sourcePixels.toLocaleString('en-US')} pixels. The limit is ${LIMITS.maxTotalFramePixels.toLocaleString('en-US')}. Choose fewer images or resize them before adding them.`);
      }
      const scale = Math.min(1, 80 / Math.max(width, height));
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      items.push({ type, width, height, thumbnail: await canvas.convertToBlob() });
    } finally {
      image.close();
    }
  }
  self.postMessage({ items });
}

async function encode(items, { width, height, fit, background, delay, repeat }) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const encoder = GIFEncoder();
  const transparent = background === 'transparent';
  const format = 'rgb444';
  for (const [index, { file, type }] of items.entries()) {
    self.postMessage({ progress: index + 1 });
    const image = await decode(file, type);
    try {
      const scale = Math[fit === 'cover' ? 'max' : 'min'](width / image.width, height / image.height);
      const w = image.width * scale, h = image.height * scale;
      context.clearRect(0, 0, width, height);
      if (!transparent) {
        context.fillStyle = background;
        context.fillRect(0, 0, width, height);
      }
      context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
    } finally {
      image.close();
    }
    const { data } = context.getImageData(0, 0, width, height);
    if (transparent) {
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) data.fill(0, i, i + 4);
      }
    }
    const palette = quantize(data, transparent ? 255 : 256, { format });
    const pixels = applyPalette(data, palette, format);
    if (transparent) {
      // Reserve the same transparent index on every frame so disposal clears the previous image.
      palette.unshift([0, 0, 0]);
      for (let i = 0; i < pixels.length; i++) pixels[i] = data[4 * i + 3] ? pixels[i] + 1 : 0;
    }
    encoder.writeFrame(pixels, width, height, { palette, delay, repeat, transparent, transparentIndex: 0, dispose: transparent ? 2 : 1 });
    if (encoder.bytesView().length + 1 > MAX_OUTPUT_MIB * 1024 ** 2) {
      throw new Error(`The output GIF exceeds ${MAX_OUTPUT_MIB} MiB. Use a smaller output width or fewer images.`);
    }
  }
  encoder.finish();
  self.postMessage({ gif: new Blob([encoder.bytesView()], { type: 'image/gif' }) });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.files) await inspect(data.files, data.sourcePixels);
    else await encode(data.items, data.settings);
  } catch (error) {
    const memory = /out of memory|memory allocation|array buffer allocation/i.test(error.message);
    self.postMessage({ error: memory ? 'The browser ran out of memory. Try fewer images or a smaller width.' : error.message });
  }
};
