import { MediaFile } from './media-file';

/**
 * Turns what the content script found into the popup's list: every distinct
 * URL is its own entry (only identical URLs are merged), sizes come from real
 * measurement, and guessed full-size "original" URLs are added when they load.
 */

export interface ImageSize {
  width: number;
  height: number;
}

/** What probing a URL found: pixel size (images) and file size in bytes. */
export interface MediaInfo {
  width?: number | undefined;
  height?: number | undefined;
  bytes?: number | undefined;
}

/** Probe results by URL; null when the URL failed to load (or isn't an image). */
export type MeasuredInfo = Record<string, MediaInfo | null>;

export interface MediaCandidate {
  type: MediaFile['type'];
  src: string;
  width?: number | undefined;
  height?: number | undefined;
  /** Not on the page: guessed by removing a size suffix or query string. */
  generated: boolean;
  /** For guesses: the page URLs this one was derived from. */
  parents: string[];
  /** Seen earlier on the page, but not in the current scan. */
  captured?: boolean | undefined;
}

export interface DetectedFile extends MediaFile {
  /** Unique id for the entry (its URL). */
  key: string;
  generated: boolean;
  /** File size in bytes, when known. */
  bytes?: number;
}

/** Query params that only pick a size, quality or format. */
const SIZE_PARAMS = new Set([
  'w',
  'width',
  'h',
  'height',
  'size',
  'resize',
  'fit',
  'crop',
  'quality',
  'q',
  'dpr',
  'scale',
  'format',
  'fm',
  'auto',
  'imwidth',
  'maxwidth',
  'maxheight',
]);

/** Shopify size suffix: "name_480x.jpg", "name_grande.jpg", "name_100x100@2x.jpg". */
const SHOPIFY_SIZE_SUFFIX =
  /_(?:\d+x\d*|\d*x\d+|pico|icon|thumb|small|compact|medium|large|grande|original|master)(?:_crop_(?:top|center|bottom|left|right))?(?:@\dx)?(?=\.[a-z0-9]+$)/i;

/** WordPress generated size: "name-300x200.jpg". */
const WORDPRESS_SIZE_SUFFIX = /-\d+x\d+(?=\.[a-z0-9]+$)/i;

const isShopifyUrl = (url: URL) =>
  url.hostname.endsWith('cdn.shopify.com') ||
  url.pathname.includes('/cdn/shop/');

const parseHttpUrl = (src: string): URL | null => {
  try {
    const url = new URL(src);

    return /^https?:$/.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
};

/** The path with any known size suffix removed from the file name. */
const stripSizeFromPath = (url: URL): string => {
  let path = url.pathname;

  if (isShopifyUrl(url)) {
    path = path.replace(SHOPIFY_SIZE_SUFFIX, '');
  }

  return path.replace(WORDPRESS_SIZE_SUFFIX, '');
};

/**
 * Guesses for the full-size version of an image URL: the size suffix removed,
 * size query params removed, and the query removed entirely. Many of these
 * 404; the popup only shows the ones that load.
 */
export const getOriginalCandidates = (src: string): string[] => {
  const url = parseHttpUrl(src);

  if (!url) {
    return [];
  }

  const results = new Set<string>();
  const strippedPath = stripSizeFromPath(url);

  const withoutSizeParams = new URLSearchParams(
    Array.from(url.searchParams.entries()).filter(
      ([name]) => !SIZE_PARAMS.has(name.toLowerCase())
    )
  ).toString();

  for (const path of new Set([url.pathname, strippedPath])) {
    for (const search of new Set([url.search, withoutSizeParams, ''])) {
      const candidate = new URL(url.href);
      candidate.pathname = path;
      candidate.search = search;
      results.add(candidate.href);
    }
  }

  results.delete(url.href);

  return Array.from(results);
};

/**
 * Every distinct URL in page order, each followed by its guessed originals.
 * Identical URLs are merged, keeping the page's size if one was reported.
 */
export const buildCandidates = (files: MediaFile[]): MediaCandidate[] => {
  const bySrc = new Map<string, MediaCandidate>();

  const add = (candidate: MediaCandidate) => {
    const existing = bySrc.get(candidate.src);

    if (!existing) {
      bySrc.set(candidate.src, candidate);
      return;
    }

    if (existing.generated && !candidate.generated) {
      existing.captured = candidate.captured;
    }

    // Seen on the page beats guessed; a known size beats an unknown one.
    existing.generated = existing.generated && candidate.generated;
    existing.parents = existing.generated
      ? Array.from(new Set([...existing.parents, ...candidate.parents]))
      : [];

    if (!existing.width && candidate.width && candidate.height) {
      existing.width = candidate.width;
      existing.height = candidate.height;
    }
  };

  for (const file of files) {
    if (!file.src) {
      continue;
    }

    add({
      type: file.type,
      src: file.src,
      width: file.width || undefined,
      height: file.height || undefined,
      generated: false,
      parents: [],
      captured: file.captured,
    });

    if (file.type === 'image') {
      for (const src of getOriginalCandidates(file.src)) {
        add({ type: 'image', src, generated: true, parents: [file.src] });
      }
    }
  }

  return Array.from(bySrc.values());
};

/** URLs not probed yet: page URLs first so their cards fill in first. */
export const getUrlsToMeasure = (
  candidates: MediaCandidate[],
  measured: MeasuredInfo
): string[] => {
  const pending = candidates.filter((c) => !(c.src in measured));

  return [
    ...pending.filter((c) => !c.generated),
    ...pending.filter((c) => c.generated),
  ].map((c) => c.src);
};

const sizeOf = (
  candidate: MediaCandidate,
  measured: MeasuredInfo
): ImageSize | null | undefined => {
  if (candidate.width && candidate.height) {
    return { width: candidate.width, height: candidate.height };
  }

  const info = measured[candidate.src];

  if (info === undefined || info === null) {
    return info;
  }

  return info.width && info.height
    ? { width: info.width, height: info.height }
    : null;
};

const area = (size: ImageSize) => size.width * size.height;

/**
 * The list to show. Every page URL appears (with a size once measured; one
 * that fails to load shows a placeholder). A guessed URL appears only when it
 * loads at a larger size than every page URL it came from, since otherwise
 * it's the same file again (e.g. only a cache-busting "?v=" was dropped); and
 * among guesses for the same file at the same size, only the first.
 */
export const resolveFiles = (
  candidates: MediaCandidate[],
  measured: MeasuredInfo
): DetectedFile[] => {
  const bySrc = new Map(candidates.map((c) => [c.src, c]));
  const shownGuesses = new Set<string>();

  return candidates.flatMap((c) => {
    const size = sizeOf(c, measured);

    if (c.generated) {
      if (!size) {
        return [];
      }

      const parentSizes = c.parents.map((src) => {
        const parent = bySrc.get(src);

        return parent ? sizeOf(parent, measured) : null;
      });

      // Wait until the parents are measured, then require a real upgrade.
      if (
        parentSizes.some((s) => s === undefined) ||
        parentSizes.some((s) => s && area(s) >= area(size))
      ) {
        return [];
      }

      const url = new URL(c.src);
      const sameFile = `${url.host}${url.pathname}@${size.width}x${size.height}`;

      if (shownGuesses.has(sameFile)) {
        return [];
      }

      shownGuesses.add(sameFile);
    }

    const file: DetectedFile = {
      type: c.type,
      src: c.src,
      key: c.src,
      generated: c.generated,
    };

    if (size) {
      file.width = size.width;
      file.height = size.height;
    }

    if (c.captured) {
      file.captured = true;
    }

    const bytes = measured[c.src]?.bytes;

    if (bytes) {
      file.bytes = bytes;
    }

    return [file];
  });
};
