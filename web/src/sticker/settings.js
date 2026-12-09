import { LIMITS, MAX_INPUT_MIB } from '../config.js';

export const STICKER_SIZE = 512;
export const MAX_FILE_BYTES = LIMITS.maxFileBytes;
export const FILE_SIZE_ERROR = `This file exceeds the file size limit of ${MAX_INPUT_MIB} MiB. Choose a smaller file.`;
export const MAX_VIDEO_MS = 30_000;
export const MIN_CLIP_MS = 16;
export const MAX_CLIP_MS = 10_000;
export const MAX_STICKER_BYTES = 500_000;

export function squareCrop(width, height, position) {
  const side = Math.min(width, height);
  return { x: Math.round((width - side) * position), y: Math.round((height - side) * position), side };
}
