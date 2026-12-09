export const MESSAGES = Object.freeze({
  INVALID_GIF: 'Please choose a valid GIF file.',
  CORRUPT_GIF: 'This GIF contains damaged or incomplete data. Please export it again.',
  INVALID_COMPRESSION: 'Choose supported compression settings.',
  COMPRESSION_FRAMES: 'Choose a lower frame reduction to keep your GIF animated.',
  COMPRESSION_DELAY: 'Some frames would be held for too long. Try a lower frame reduction.',
  UNSUPPORTED_COMPRESSION: 'This GIF could not be compressed with its timing intact. Try different settings.',
  INVALID_RESIZE: 'Enter a valid width and height for the resized GIF.',
  RESIZE_LIMIT: 'The resized GIF would exceed processing limits. Choose smaller dimensions.',
  UNSUPPORTED_RESIZE: 'This GIF could not be resized with its animation intact. Try another size or file.',
  UNSUPPORTED_CROP: 'This crop cannot preserve the colors and animation information. Try another selection or file.',
  RESOURCE_LIMIT: 'This GIF exceeds the current processing limits. Please use a smaller file.',
  TIMEOUT: 'Processing took too long and was stopped. Try a smaller file or retry.',
  UNSUPPORTED_ENV: 'This browser environment cannot run the tool. Please try desktop Chrome or Edge.',
  PROCESSING_FAILED: 'This GIF could not be processed. Please try another file.',
});

function resourceLimitMessage({ limit, allowed } = {}) {
  const maximum = allowed?.toLocaleString('en-US');
  switch (limit) {
    case 'maxFileBytes':
      return `This GIF exceeds the file size limit of ${allowed / 1024 ** 2} MiB. Choose a smaller file.`;
    case 'maxCanvasPixels':
      return `The GIF canvas exceeds ${maximum} pixels per frame. Choose a GIF with smaller dimensions.`;
    case 'maxFrames':
      return `This GIF exceeds the ${maximum}-frame limit. Choose a shorter GIF or reduce its frame count.`;
    case 'maxTotalFramePixels':
      return `This GIF exceeds ${maximum} total frame pixels (width × height × frame count). Choose a GIF with smaller dimensions or fewer frames.`;
    default:
      return MESSAGES.RESOURCE_LIMIT;
  }
}

export class GifError extends Error {
  constructor(code, details) {
    super(code === 'RESOURCE_LIMIT' ? resourceLimitMessage(details) : MESSAGES[code] || MESSAGES.PROCESSING_FAILED);
    this.name = 'GifError';
    this.code = code;
    this.details = details;
  }
}

export function normalizeError(error) {
  if (error instanceof GifError) return error;
  const text = String(error?.message || error);
  const code = typeof WebAssembly !== 'undefined' && (error instanceof WebAssembly.CompileError || error instanceof WebAssembly.LinkError)
    ? 'UNSUPPORTED_ENV'
    : /out of memory|memory allocation|array buffer allocation|invalid (?:array|typed array) length/i.test(text)
      ? 'RESOURCE_LIMIT' : 'PROCESSING_FAILED';
  return new GifError(code, { reason: text });
}
