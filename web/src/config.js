// Initial protective limits, not a claim of validated device capacity.
export const MAX_INPUT_MIB = 50;

export const LIMITS = Object.freeze({
  maxFileBytes: MAX_INPUT_MIB * 1024 ** 2,
  maxCanvasPixels: 4_194_304,
  maxFrames: 500,
  maxTotalFramePixels: 60_000_000,
  timeoutMs: 60_000,
});
