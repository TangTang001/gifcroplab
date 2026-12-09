import { GifError, normalizeError } from './errors.js';
import { inspectGIF } from './inspect.js';

const infiniteLoop = new Uint8Array([
  0x21, 0xff, 11, ...new TextEncoder().encode('NETSCAPE2.0'), 3, 1, 0, 0, 0,
]);

self.onmessage = async ({ data: file }) => {
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const signature = String.fromCharCode(...bytes.subarray(0, 6));
    if (!['GIF87a', 'GIF89a'].includes(signature)) throw new GifError('INVALID_GIF');

    const { width, height, frames, loop, trailer } = inspectGIF(buffer, undefined, (low, high) => {
      bytes[low] = bytes[high] = 0;
    });
    if (!trailer) throw new GifError('CORRUPT_GIF');

    let parts = [buffer];
    if (frames.length > 1 && loop === null) {
      // Insert the loop extension after the header and optional global palette.
      const paletteSize = bytes[10] & 0x80 ? 3 * (2 ** ((bytes[10] & 7) + 1)) : 0;
      const firstBlock = 13 + paletteSize;
      bytes[4] = 0x39; // A GIF application extension requires GIF89a.
      parts = [bytes.subarray(0, firstBlock), infiniteLoop, bytes.subarray(firstBlock)];
    }
    const duration = frames.length === 1 ? 0 : frames.reduce((total, frame) => total + frame.delay, 0);
    self.postMessage({ width, height, frameCount: frames.length, duration, preview: new Blob(parts, { type: 'image/gif' }) });
  } catch (error) {
    const failure = normalizeError(error);
    self.postMessage({ error: { code: failure.code, details: failure.details } });
  }
};
