import { ImageSize } from './media-variants';

const TIMEOUT_MS = 10_000;

/**
 * The real pixel size of the file at `src`, or null if it doesn't load as an
 * image. Uses a bare Image (no srcset), so naturalWidth isn't density-corrected.
 */
export const measureImage = (src: string): Promise<ImageSize | null> =>
  new Promise((resolve) => {
    const img = new Image();
    let done = false;

    const finish = (size: ImageSize | null) => {
      if (done) {
        return;
      }

      done = true;
      clearTimeout(timer);
      img.onload = img.onerror = null;
      img.src = '';
      resolve(size);
    };

    const timer = setTimeout(() => finish(null), TIMEOUT_MS);

    img.onload = () =>
      finish(
        img.naturalWidth > 0
          ? { width: img.naturalWidth, height: img.naturalHeight }
          : null
      );
    img.onerror = () => finish(null);
    img.decoding = 'async';
    img.src = src;
  });

/**
 * Measures `urls` a few at a time, reporting results in batches so the UI
 * doesn't re-render per image. Returns a function that stops the run.
 */
export const measureImages = (
  urls: string[],
  onResults: (results: Record<string, ImageSize | null>) => void,
  concurrency = 6
): (() => void) => {
  let cancelled = false;
  let pending: Record<string, ImageSize | null> = {};
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  const queue = [...urls];

  const flush = () => {
    flushTimer = undefined;

    if (cancelled || !Object.keys(pending).length) {
      return;
    }

    const batch = pending;
    pending = {};
    onResults(batch);
  };

  const worker = async () => {
    while (!cancelled && queue.length) {
      const src = queue.shift() as string;
      const size = await measureImage(src);

      if (cancelled) {
        return;
      }

      pending[src] = size;
      flushTimer ??= setTimeout(flush, 150);
    }
  };

  Promise.all(
    Array.from({ length: Math.min(concurrency, queue.length) }, worker)
  ).then(() => {
    clearTimeout(flushTimer);
    flush();
  });

  return () => {
    cancelled = true;
    clearTimeout(flushTimer);
  };
};
