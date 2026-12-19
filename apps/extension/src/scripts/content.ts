import { MediaFile } from '../shared/media-file';

const IMAGE_SUPPORTED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp'];

const VIDEO_SUPPORTED_EXTENSIONS = ['mp4', 'webm', 'ogg'];

const uniqueByProperty = <T, K extends keyof T>(
  array: T[],
  property: K
): T[] => {
  const seen = new Set<T[K]>();

  return array.filter((item) => {
    const value = item[property];

    if (seen.has(value)) {
      return false;
    }

    seen.add(value);

    return true;
  });
};

const getFileNameFromUrl = (url: string): string => {
  // Remove query parameters and hash fragments
  const cleanedUrl = url.split('?')?.[0]?.split('#')[0];

  // Extract the file name from the cleaned URL
  const parts = cleanedUrl?.split('/');

  return parts?.[parts.length - 1] || '';
};

const classifyUrl = (url: string): MediaFile | null => {
  if (!url) {
    return null;
  }

  const fileName = getFileNameFromUrl(url);

  if (!fileName) {
    return null;
  }

  const extension = fileName.split('.').pop()?.toLowerCase();

  if (!extension) {
    return null;
  }

  if (IMAGE_SUPPORTED_EXTENSIONS.includes(extension)) {
    return { type: 'image', src: url };
  }

  if (VIDEO_SUPPORTED_EXTENSIONS.includes(extension)) {
    return { type: 'video', src: url };
  }

  return null;
};

const EXTENSION_PATTERN = [
  ...IMAGE_SUPPORTED_EXTENSIONS,
  ...VIDEO_SUPPORTED_EXTENSIONS,
].join('|');

/**
 * Matches absolute (`https://…`), protocol-relative (`//cdn…`) and relative
 * (`/assets/a.png`, `./a.png`, `img/a.png`) paths that end in a supported
 * extension, with an optional query string. Stops at quotes, whitespace,
 * brackets and other characters that end a URL inside HTML, JS, JSON or CSS.
 */
const SOURCE_URL_REGEX = new RegExp(
  `(?:https?:)?[^\\s"'\`<>()\\[\\]{}=;|^\\\\*]*?\\.(?:${EXTENSION_PATTERN})(?:\\?[^\\s"'\`<>()\\[\\]{}\\\\]*)?(?![\\w.])`,
  'gi'
);

/** Max characters of source text to scan, so huge pages stay fast. */
const MAX_SOURCE_LENGTH = 5_000_000;

/** Undo the escaping URLs commonly get inside JSON, JS strings and HTML. */
const unescapeSource = (text: string): string =>
  text
    .replace(/\\u002f/gi, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/')
    .replace(/&#x2f;|&#47;/gi, '/')
    .replace(/&quot;|&#34;|&#x22;/gi, '"')
    .replace(/&amp;/gi, '&');

const extractUrlsFromSource = (text: string, baseUrl: string): string[] => {
  const urls = new Set<string>();
  const source = unescapeSource(text.slice(0, MAX_SOURCE_LENGTH));

  for (const match of source.matchAll(SOURCE_URL_REGEX)) {
    const candidate = match[0];

    // A bare "logo.png" inside a script is usually relative to some other
    // base (a CDN prefix built at runtime), so require at least one slash.
    if (!candidate.includes('/')) {
      continue;
    }

    try {
      const url = new URL(candidate, baseUrl);

      if (url.protocol === 'http:' || url.protocol === 'https:') {
        urls.add(url.href);
      }
    } catch {
      // Not a valid URL once resolved; skip it.
    }
  }

  return Array.from(urls);
};

/**
 * The HTML as the server sent it. Scripts may have removed or rewritten parts
 * of it since, so it can hold URLs the live DOM no longer has. Prefers the
 * HTTP cache so opening the popup doesn't normally hit the server again.
 */
const fetchOriginalHtml = async (): Promise<string> => {
  if (!/^https?:$/.test(window.location.protocol)) {
    return '';
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);

  try {
    const response = await fetch(window.location.href, {
      cache: 'force-cache',
      credentials: 'include',
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') || '';

    if (!response.ok || !contentType.includes('html')) {
      return '';
    }

    return await response.text();
  } catch {
    return '';
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * Media URLs found anywhere in the page source: inline scripts, JSON blobs,
 * <style> blocks, comments, and attributes we don't otherwise read
 * (data-src, srcset, poster…). Scans both the live DOM and the original HTML.
 */
const findMediaFilesInSource = async (): Promise<MediaFile[]> => {
  const baseUrl = document.baseURI;
  const liveHtml = document.documentElement?.outerHTML ?? '';
  const originalHtml = await fetchOriginalHtml();

  return [
    ...extractUrlsFromSource(liveHtml, baseUrl),
    ...extractUrlsFromSource(originalHtml, baseUrl),
  ]
    .map(classifyUrl)
    .filter((file): file is MediaFile => file !== null);
};

const toAbsoluteUrl = (url: string): string | null => {
  try {
    return new URL(url, document.baseURI).href;
  } catch {
    return null;
  }
};

/**
 * URLs from a srcset ("a.jpg 480w, b.jpg 2x"). Splits on whitespace rather
 * than commas because CDN URLs can contain commas (e.g. "w_100,h_100").
 */
const parseSrcset = (srcset: string): string[] => {
  const urls: string[] = [];
  const tokens = srcset.trim().split(/\s+/).filter(Boolean);

  for (let i = 0; i < tokens.length; i++) {
    let token = tokens[i] as string;

    // "a.jpg," has no descriptor; strip the separator.
    const endsCandidate = token.endsWith(',');
    token = token.replace(/,+$/, '');

    if (token && !/^\d+(\.\d+)?[wxh]$/.test(token)) {
      const url = toAbsoluteUrl(token);

      if (url) {
        urls.push(url);
      }
    }

    // Skip the descriptor that follows a URL, e.g. "480w,".
    if (!endsCandidate && /^\d+(\.\d+)?[wxh],?$/.test(tokens[i + 1] ?? '')) {
      i++;
    }
  }

  return urls;
};

/**
 * Every URL an <img> can show: the file currently displayed, its src
 * attribute, and each srcset candidate.
 *
 * Width/height are attached only when they're the real pixel size of that
 * exact URL. With srcset or <picture>, naturalWidth is "density-corrected"
 * and belongs to currentSrc, not to src, so it can't be trusted; the popup
 * measures those files itself.
 */
const collectImageCandidates = (img: HTMLImageElement): MediaFile[] => {
  const responsive =
    !!img.getAttribute('srcset') || img.parentElement?.tagName === 'PICTURE';
  const current = img.currentSrc || img.src;
  const hasSize = img.complete && img.naturalWidth > 0 && !responsive;

  const files: MediaFile[] = [];

  if (current) {
    files.push(
      hasSize
        ? {
            type: 'image',
            src: current,
            width: img.naturalWidth,
            height: img.naturalHeight,
          }
        : { type: 'image', src: current }
    );
  }

  if (img.src && img.src !== current) {
    files.push({ type: 'image', src: img.src });
  }

  for (const src of parseSrcset(img.getAttribute('srcset') || '')) {
    files.push({ type: 'image', src });
  }

  return files;
};

const findMediaFiles = async (): Promise<MediaFile[]> => {
  const images = Array.from(
    document.querySelectorAll<HTMLImageElement>('img')
  ).flatMap(collectImageCandidates);

  const pictureSources = Array.from(
    document.querySelectorAll<HTMLSourceElement>('picture source[srcset]')
  ).flatMap((source) =>
    parseSrcset(source.srcset).map((src): MediaFile => ({ type: 'image', src }))
  );

  const videos = [
    ...Array.from(document.querySelectorAll<HTMLSourceElement>('video')),
    ...Array.from(document.querySelectorAll<HTMLSourceElement>('video source')),
  ].map(
    (video) =>
      ({
        type: 'video',
        src: video.src,
      } as MediaFile)
  );

  const hrefUrls = Array.from(
    document.querySelectorAll<HTMLAnchorElement>('[href]')
  ).map((a) => a.href);

  const srcUrls = Array.from(
    document.querySelectorAll<HTMLImageElement>('[src]')
  ).map((img) => img.src);

  const mediaFilesFromUrls = [...hrefUrls, ...srcUrls]
    .map(classifyUrl)
    .filter((file): file is MediaFile => file !== null);

  // DOM results go first so their width/height win when deduplicating.
  const mediaFiles = [
    ...images,
    ...pictureSources,
    ...videos,
    ...mediaFilesFromUrls,
    ...(await findMediaFilesInSource()),
  ];

  return uniqueByProperty(
    mediaFiles.filter((file) => file.src),
    'src'
  );
};

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.action === 'getMediaFiles') {
    findMediaFiles()
      .then(sendResponse)
      .catch((error) => {
        console.error(error);
        sendResponse([]);
      });

    // Keep the message channel open for the async response.
    return true;
  }

  return undefined;
});
