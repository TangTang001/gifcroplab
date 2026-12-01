import { LIMITS } from '../config.js';
import { normalizeError } from './errors.js';

const profiles = [
  [100, 0, 1],
  [75, 0, 1],
  [50, 0, 1],
  [40, 0, 1],
  [40, 128, 1],
  [40, 64, 1],
  [40, 32, 2],
  [40, 32, 3],
];
const retryable = new Set(['COMPRESSION_FRAMES', 'COMPRESSION_DELAY', 'UNSUPPORTED_COMPRESSION']);

export function minimumFrameStep(frameCount, maxFrames) {
  return Math.max(1, Math.ceil(frameCount / maxFrames));
}

export async function compressToTarget(client, source, target, onAttempt) {
  const deadline = performance.now() + LIMITS.timeoutMs;
  const frameCount = source.meta.frames.length;
  const minStep = minimumFrameStep(frameCount, target.maxFrames);
  const attempted = new Set();
  let best, timedOut = false, stopped;

  for (const [scale, colors, frameStep] of profiles) {
    // Preserve at least two frames when sampling. Slack may need a higher step.
    const step = Math.max(minStep, Math.min(frameStep, Math.max(1, frameCount - 1)));
    const key = `${scale}/${colors}/${step}`;
    if (attempted.has(key)) continue;
    const remaining = deadline - performance.now();
    if (remaining <= 0) {
      timedOut = true;
      break;
    }
    const settings = { scale, colors, step };
    attempted.add(key);
    const index = attempted.size;
    onAttempt({ index, settings });
    try {
      const result = await client.compress(source.buffer, settings, remaining);
      const size = result.bytes.length;
      const frames = result.meta.frames.length;
      onAttempt({ index, settings, size, frames });
      const candidate = { result, settings, index };
      if (size <= target.bytes && frames <= target.maxFrames) {
        return { best: candidate, matched: true, attempts: index };
      }
      if (frames <= target.maxFrames && (!best || size < best.result.bytes.length)) best = candidate;
    } catch (error) {
      const failure = normalizeError(error);
      onAttempt({ index, settings, error: failure.message });
      timedOut = failure.code === 'TIMEOUT';
      if (!retryable.has(failure.code)) {
        stopped = failure;
        break;
      }
    }
  }
  return { best, attempts: attempted.size, timedOut, stopped };
}
