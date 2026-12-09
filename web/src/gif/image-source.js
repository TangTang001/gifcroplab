import { LIMITS, MAX_INPUT_MIB } from '../config.js';
import { inspectGIF } from './inspect.js';

export const MAX_IMAGES = 20;

export function fileSizeError(file) {
  return `“${file.name}” exceeds the file size limit of ${MAX_INPUT_MIB} MiB per file. Choose a smaller image.`;
}

export function canvasError(width, height, advice) {
  if (width && height && width * height <= LIMITS.maxCanvasPixels) return '';
  return `The ${width} × ${height} canvas exceeds the ${LIMITS.maxCanvasPixels.toLocaleString('en-US')}-pixel limit. ${advice}`;
}

function imageHeader(buffer) {
  const view = new DataView(buffer);
  const length = view.byteLength;
  const tag = offset => view.getUint32(offset);
  const u24 = offset => view.getUint16(offset, true) + view.getUint8(offset + 2) * 65536;
  if (length >= 13 && tag(0) === 0x47494638) {
    return { type: 'image/gif', ...inspectGIF(buffer) };
  }
  if (length >= 33 && tag(0) === 0x89504e47 && tag(4) === 0x0d0a1a0a && tag(12) === 0x49484452) {
    for (let pos = 8; pos + 12 <= length;) {
      const chunk = tag(pos + 4);
      if (chunk === 0x6163544c || chunk === 0x6663544c) throw new Error('Choose a static PNG. Animated PNGs are unsupported.');
      if (chunk === 0x49454e44) return { type: 'image/png', width: tag(16), height: tag(20) };
      pos += 12 + tag(pos);
    }
  }
  if (length >= 20 && tag(0) === 0x52494646 && tag(8) === 0x57454250) {
    const end = view.getUint32(4, true) + 8;
    if (end > length) throw new Error('The WebP is incomplete. Export it again.');
    let dimensions;
    for (let pos = 12; pos + 8 <= end;) {
      const chunk = tag(pos), size = view.getUint32(pos + 4, true), data = pos + 8;
      if (data + size > end) break;
      if (chunk === 0x414e494d || chunk === 0x414e4d46) throw new Error('Choose a static WebP. Animated WebP files are unsupported.');
      if (chunk === 0x56503858 && size >= 10) {
        if (view.getUint8(data) & 2) throw new Error('Choose a static WebP. Animated WebP files are unsupported.');
        dimensions = [u24(data + 4) + 1, u24(data + 7) + 1];
      }
      if (!dimensions && chunk === 0x56503820 && size >= 10) {
        dimensions = [view.getUint16(data + 6, true) & 0x3fff, view.getUint16(data + 8, true) & 0x3fff];
      }
      if (!dimensions && chunk === 0x5650384c && size >= 5) {
        const packed = view.getUint32(data + 1, true);
        dimensions = [(packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1];
      }
      pos = data + size + (size % 2);
    }
    if (dimensions) return { type: 'image/webp', width: dimensions[0], height: dimensions[1] };
  }
  if (length >= 4 && view.getUint16(0) === 0xffd8) {
    for (let pos = 2; pos + 3 < length;) {
      if (view.getUint8(pos++) !== 0xff) break;
      while (pos < length && view.getUint8(pos) === 0xff) pos++;
      if (pos + 2 >= length) break;
      const marker = view.getUint8(pos++), size = view.getUint16(pos);
      if (size < 2 || pos + size > length || marker === 0xda || marker === 0xd9) break;
      // Start-of-frame markers exclude the table and extension markers.
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && size >= 8) {
        return { type: 'image/jpeg', width: view.getUint16(pos + 5), height: view.getUint16(pos + 3) };
      }
      pos += size;
    }
  }
  throw new Error('Choose a valid JPG, PNG, WebP, or single-frame GIF.');
}

export async function inspectImage(file) {
  if (file.size > LIMITS.maxFileBytes) throw new Error(fileSizeError(file));
  try {
    const { type, width, height, frames } = imageHeader(await file.arrayBuffer());
    if (frames && frames.length !== 1) throw new Error(`This GIF has ${frames.length} frames. Choose a single-frame GIF or a static image.`);
    if (!width || !height) throw new Error('The image has invalid dimensions. Export it again.');
    const limit = canvasError(width, height, 'Resize the source image before adding it.');
    if (limit) throw new Error(limit);
    return type;
  } catch (error) {
    const gifLimit = {
      maxCanvasPixels: `The GIF canvas exceeds ${LIMITS.maxCanvasPixels.toLocaleString('en-US')} pixels. Resize the source image before adding it.`,
      maxFrames: `The GIF exceeds the ${LIMITS.maxFrames}-frame limit. Choose a single-frame GIF or a static image.`,
      maxTotalFramePixels: `The GIF exceeds ${LIMITS.maxTotalFramePixels.toLocaleString('en-US')} total frame pixels. Choose a single-frame GIF or a static image.`,
    }[error.details?.limit];
    throw new Error(`“${file.name}” — ${gifLimit || error.message}`);
  }
}
