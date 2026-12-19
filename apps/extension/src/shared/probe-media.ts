import { ImageSize, MediaInfo } from './media-variants';

/**
 * Finds a media URL's pixel size and file size without downloading the whole
 * file: requests only the start of it and parses the image header.
 */

type ParseResult = ImageSize | 'need-more' | 'unknown';

const u16be = (b: Uint8Array, i: number) =>
  ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u16le = (b: Uint8Array, i: number) =>
  (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
const u24le = (b: Uint8Array, i: number) =>
  (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8) | ((b[i + 2] ?? 0) << 16);
const u32be = (b: Uint8Array, i: number) =>
  ((b[i] ?? 0) * 0x1000000 +
    (((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0))) >>>
  0;
const i32le = (b: Uint8Array, i: number) =>
  (b[i] ?? 0) |
  ((b[i + 1] ?? 0) << 8) |
  ((b[i + 2] ?? 0) << 16) |
  ((b[i + 3] ?? 0) << 24);
const ascii = (b: Uint8Array, i: number, length: number) =>
  String.fromCharCode(...b.subarray(i, i + length));

const size = (width: number, height: number): ParseResult =>
  width > 0 && height > 0 ? { width, height } : 'unknown';

const parseJpeg = (b: Uint8Array): ParseResult => {
  let i = 2;

  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      return 'unknown';
    }

    const marker = b[i + 1] ?? 0;

    if (marker === 0xff) {
      i++;
      continue;
    }

    // Start-of-frame markers hold the image size (C4, C8, CC are not SOF).
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      return size(u16be(b, i + 7), u16be(b, i + 5));
    }

    // Markers without a length field.
    if (
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      i += 2;
      continue;
    }

    i += 2 + u16be(b, i + 2);
  }

  return 'need-more';
};

/** AVIF/HEIC: the "ispe" box holds the size; take the largest (grids, thumbs). */
const parseIsoBmff = (b: Uint8Array): ParseResult => {
  let best: ImageSize | undefined;

  for (let i = 0; i + 16 <= b.length; i++) {
    if (b[i] === 0x69 && ascii(b, i, 4) === 'ispe') {
      const width = u32be(b, i + 8);
      const height = u32be(b, i + 12);

      if (!best || width * height > best.width * best.height) {
        best = { width, height };
      }
    }
  }

  // The "meta" box with ispe sits near the start; past 64 KB, give up.
  return best
    ? size(best.width, best.height)
    : b.length < 65536
    ? 'need-more'
    : 'unknown';
};

/** Pixel size from the first bytes of an image file. */
export const parseImageSize = (b: Uint8Array): ParseResult => {
  if (b.length < 16) {
    return 'need-more';
  }

  // PNG
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') {
    return b.length < 24 ? 'need-more' : size(u32be(b, 16), u32be(b, 20));
  }

  // GIF
  if (ascii(b, 0, 4) === 'GIF8') {
    return size(u16le(b, 6), u16le(b, 8));
  }

  // JPEG
  if (b[0] === 0xff && b[1] === 0xd8) {
    return parseJpeg(b);
  }

  // WebP
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    if (b.length < 30) {
      return 'need-more';
    }

    const chunk = ascii(b, 12, 4);

    if (chunk === 'VP8 ') {
      return size(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff);
    }

    if (chunk === 'VP8L') {
      const b1 = b[22] ?? 0;
      const b2 = b[23] ?? 0;
      const b3 = b[24] ?? 0;

      return size(
        1 + (((b1 & 0x3f) << 8) | (b[21] ?? 0)),
        1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6))
      );
    }

    if (chunk === 'VP8X') {
      return size(1 + u24le(b, 24), 1 + u24le(b, 27));
    }

    return 'unknown';
  }

  // BMP
  if (ascii(b, 0, 2) === 'BM') {
    return b.length < 26
      ? 'need-more'
      : size(i32le(b, 18), Math.abs(i32le(b, 22)));
  }

  // AVIF / HEIC
  if (ascii(b, 4, 4) === 'ftyp') {
    return parseIsoBmff(b);
  }

  return 'unknown';
};

/** Total file size from Content-Range ("bytes 0-65535/123456") or Content-Length. */
const getFileSize = (response: Response): number | undefined => {
  const total = response.headers
    .get('content-range')
    ?.match(/\/(\d+)\s*$/)?.[1];
  const length = response.headers.get('content-length');
  const bytes = Number(total ?? (response.status === 200 ? length : undefined));

  return Number.isFinite(bytes) && bytes > 0 ? bytes : undefined;
};

/** Reads only as much of the body as `enough` needs, then cancels the download. */
const readUntil = async (
  response: Response,
  enough: (bytes: Uint8Array) => boolean,
  maxBytes: number
): Promise<Uint8Array> => {
  const reader = response.body?.getReader();
  let data = new Uint8Array(0);

  if (!reader) {
    return data;
  }

  try {
    while (data.length < maxBytes) {
      const { done, value } = await reader.read();

      if (done || !value) {
        break;
      }

      const next = new Uint8Array(data.length + value.length);
      next.set(data);
      next.set(value, data.length);
      data = next;

      if (enough(data)) {
        break;
      }
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }

  return data;
};

/** Fallback for formats we can't parse (SVG, unusual files): let Chrome decode it. */
const measureWithImage = (
  src: string,
  timeoutMs: number
): Promise<ImageSize | null> =>
  new Promise((resolve) => {
    const img = new Image();
    const finish = (result: ImageSize | null) => {
      clearTimeout(timer);
      img.onload = img.onerror = null;
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);

    img.onload = () =>
      finish(
        img.naturalWidth > 0
          ? { width: img.naturalWidth, height: img.naturalHeight }
          : null
      );
    img.onerror = () => finish(null);
    img.src = src;
  });

const TIMEOUT_MS = 8000;
const MAX_HEADER_BYTES = 512 * 1024;

/**
 * Probes one URL. Images: pixel size plus file size, or null if it isn't a
 * loadable image. Videos: file size only (an empty result if unknown).
 */
export const probeMedia = async (
  src: string,
  type: 'image' | 'video'
): Promise<MediaInfo | null> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(src, {
      headers: { Range: type === 'video' ? 'bytes=0-0' : 'bytes=0-65535' },
      credentials: 'include',
      signal: controller.signal,
    });

    if (!response.ok) {
      response.body?.cancel().catch(() => undefined);
      return type === 'video' ? {} : null;
    }

    const bytes = getFileSize(response);

    if (type === 'video') {
      response.body?.cancel().catch(() => undefined);
      return { bytes };
    }

    if ((response.headers.get('content-type') || '').includes('text/html')) {
      response.body?.cancel().catch(() => undefined);
      return null;
    }

    const head = await readUntil(
      response,
      (data) => parseImageSize(data) !== 'need-more',
      MAX_HEADER_BYTES
    );
    const parsed = parseImageSize(head);

    if (typeof parsed === 'object') {
      return { ...parsed, bytes };
    }

    const decoded = await measureWithImage(src, TIMEOUT_MS);

    return decoded ? { ...decoded, bytes } : null;
  } catch {
    if (type === 'video') {
      return {};
    }

    // Network/CORS trouble with fetch: fall back to a plain image load.
    const decoded = await measureWithImage(src, TIMEOUT_MS);

    return decoded ?? null;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Probes `items` a few at a time, in order, reporting results in batches so
 * the UI doesn't re-render per file. Returns a function that stops the run.
 */
export const probeAll = (
  items: { src: string; type: 'image' | 'video' }[],
  onResults: (results: Record<string, MediaInfo | null>) => void,
  concurrency = 10
): (() => void) => {
  let cancelled = false;
  let pending: Record<string, MediaInfo | null> = {};
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  const queue = [...items];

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
      const item = queue.shift() as (typeof items)[number];
      const info = await probeMedia(item.src, item.type);

      if (cancelled) {
        return;
      }

      pending[item.src] = info;
      flushTimer ??= setTimeout(flush, 100);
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

const CACHE_PREFIX = 'probe:';

/**
 * Probe results survive closing and reopening the popup for the browser
 * session (chrome.storage.session, cleared when Chrome quits). One key per
 * URL so each batch is a small write that lands even if the popup closes.
 */
export const loadProbeCache = async (): Promise<
  Record<string, MediaInfo | null>
> => {
  try {
    const stored = await chrome.storage.session.get(null);

    return Object.fromEntries(
      Object.entries(stored)
        .filter(([key]) => key.startsWith(CACHE_PREFIX))
        .map(([key, value]) => [
          key.slice(CACHE_PREFIX.length),
          value as MediaInfo | null,
        ])
    );
  } catch {
    return {};
  }
};

export const saveProbeResults = async (
  results: Record<string, MediaInfo | null>
) => {
  try {
    await chrome.storage.session.set(
      Object.fromEntries(
        Object.entries(results).map(([src, info]) => [CACHE_PREFIX + src, info])
      )
    );
  } catch {
    // Quota or unavailable storage: the cache is only an optimisation.
  }
};

/** Forget failed probes so a rescan retries them. */
export const clearFailedProbes = async (srcs: string[]) => {
  try {
    await chrome.storage.session.remove(srcs.map((src) => CACHE_PREFIX + src));
  } catch {
    // Ignore.
  }
};
