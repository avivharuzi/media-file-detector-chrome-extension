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

/** A supported extension that ends a path, plus its query string if any. */
const SOURCE_EXTENSION_REGEX = new RegExp(
  `\\.(?:${EXTENSION_PATTERN})(?![\\w.])(?:\\?[^\\s"'\`<>()\\[\\]{}\\\\]*)?`,
  'gi'
);

/** Characters that can't be part of a path inside HTML, JS, JSON or CSS. */
const PATH_DELIMITER_REGEX = /[\s"'`<>()[\]{}=;|^\\*]/;

/** Longest path to accept, so unbroken text (base64) stays cheap to scan. */
const MAX_PATH_LENGTH = 2048;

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

/**
 * Absolute (`https://…`), protocol-relative (`//cdn…`) and relative
 * (`/assets/a.png`, `./a.png`, `img/a.png`) media URLs in any text. Finds
 * extensions first and walks back to the start of the path, which stays linear
 * on long unbroken text where a single "path then extension" regex doesn't.
 */
const extractUrlsFromSource = (text: string, baseUrl: string): string[] => {
  const urls = new Set<string>();
  const source = unescapeSource(text.slice(0, MAX_SOURCE_LENGTH));
  let previousEnd = 0;

  for (const match of source.matchAll(SOURCE_EXTENSION_REGEX)) {
    const min = Math.max(previousEnd, match.index - MAX_PATH_LENGTH);
    let start = match.index;

    while (start > min && !PATH_DELIMITER_REGEX.test(source[start - 1] ?? '')) {
      start--;
    }

    previousEnd = match.index + match[0].length;

    const candidate = source.slice(start, previousEnd).replace(/^,+/, '');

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

const isMediaFile = (file: MediaFile | null): file is MediaFile =>
  file !== null;

/** Media referenced by elements in `root`, including `root` itself. */
const collectFromElements = (root: Document | Element): MediaFile[] => {
  const select = <T extends Element>(selector: string): T[] => [
    ...(root instanceof Element && root.matches(selector) ? [root as T] : []),
    ...Array.from(root.querySelectorAll<T>(selector)),
  ];

  const images = select<HTMLImageElement>('img').flatMap(
    collectImageCandidates
  );

  const pictureSources = select<HTMLSourceElement>(
    'picture source[srcset]'
  ).flatMap((source) =>
    parseSrcset(source.srcset).map((src): MediaFile => ({ type: 'image', src }))
  );

  const videos = [
    ...select<HTMLVideoElement>('video'),
    ...select<HTMLSourceElement>('video source'),
  ].map((video): MediaFile => ({ type: 'video', src: video.src }));

  // Read attributes, not properties: on SVG elements .href is an object.
  const urls = ['href', 'src'].flatMap((name) =>
    select(`[${name}]`).map((element) =>
      toAbsoluteUrl(element.getAttribute(name) ?? '')
    )
  );

  return [
    ...images,
    ...pictureSources,
    ...videos,
    ...urls.map((url) => classifyUrl(url ?? '')).filter(isMediaFile),
  ].filter((file) => file.src);
};

/**
 * Remembers media the page has shown since it loaded, so files that were
 * removed or swapped out (lightboxes, carousels) can still be listed. Kept in
 * memory only, so a page reload starts over.
 */
const createHistory = () => {
  const MAX_FILES = 5000;

  /** Attributes that commonly hold media URLs and get swapped in place. */
  const WATCHED_ATTRIBUTES = [
    'src',
    'srcset',
    'href',
    'poster',
    'style',
    'data-src',
    'data-srcset',
    'data-original',
    'data-image',
    'data-img',
    'data-full',
    'data-large',
    'data-zoom',
    'data-zoom-image',
    'data-bg',
    'data-background',
  ];

  const files = new Map<string, MediaFile>();
  const queue = new Set<Element>();
  let running = false;
  let idleHandle: number | undefined;

  // blob: URLs die with their element and data: URLs are mostly lazy-load
  // placeholders, so only files that can still be fetched are remembered.
  // Sizes are left out: an element may be mid-swap, and the popup measures.
  const remember = (found: MediaFile[]) => {
    for (const { type, src } of found) {
      if (files.size < MAX_FILES && /^https?:/i.test(src) && !files.has(src)) {
        files.set(src, { type, src, captured: true });
      }
    }
  };

  const rememberText = (text: string) =>
    remember(
      extractUrlsFromSource(text, document.baseURI)
        .map(classifyUrl)
        .filter(isMediaFile)
    );

  const hasQueuedAncestor = (element: Element) => {
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (queue.has(node)) {
        return true;
      }
    }

    return false;
  };

  /** Reads queued elements; ones already removed still hold their content. */
  const processQueue = () => {
    const roots = Array.from(queue).filter((el) => !hasQueuedAncestor(el));
    queue.clear();

    for (const root of roots) {
      remember(collectFromElements(root));
      rememberText(root.outerHTML);
    }
  };

  const enqueue = (element: Element) => {
    queue.add(element);

    idleHandle ??= window.requestIdleCallback(
      () => {
        idleHandle = undefined;
        processQueue();
      },
      { timeout: 1000 }
    );
  };

  const rememberAttribute = (element: Element, name: string, value: string) => {
    if (name === 'srcset' || name === 'data-srcset') {
      remember(parseSrcset(value).map((src) => ({ type: 'image', src })));
    } else if (name === 'style') {
      if (value.includes('url(')) {
        rememberText(value);
      }
    } else {
      const src = toAbsoluteUrl(value);

      if (!src) {
        return;
      }

      // An <img>/<video> src is media even without a known file extension.
      const isImage = name === 'src' && element.tagName === 'IMG';
      const isVideo =
        name === 'src' &&
        (element.tagName === 'VIDEO' ||
          element.parentElement?.tagName === 'VIDEO');
      const file = isImage
        ? ({ type: 'image', src } as const)
        : isVideo
        ? ({ type: 'video', src } as const)
        : classifyUrl(src);

      if (file) {
        remember([file]);
      }
    }
  };

  const onMutations = (records: MutationRecord[]) => {
    for (const {
      type,
      target,
      addedNodes,
      attributeName,
      oldValue,
    } of records) {
      if (type === 'attributes') {
        const element = target as Element;
        const name = attributeName ?? '';

        // Values can be swapped again before we run, so read the old one too.
        for (const value of [oldValue, element.getAttribute(name)]) {
          if (value) {
            rememberAttribute(element, name, value);
          }
        }

        continue;
      }

      addedNodes.forEach((node) => {
        if (node instanceof Element) {
          enqueue(node);
        } else if (
          target instanceof Element &&
          target.matches('script,style')
        ) {
          enqueue(target);
        }
      });
    }
  };

  // Files the browser actually loaded, including ones no element points to
  // (preloaded with `new Image()`, backgrounds from external stylesheets).
  const onResources = (entries: PerformanceEntryList) =>
    remember(
      entries.map((entry) => classifyUrl(entry.name)).filter(isMediaFile)
    );

  const mutations = new MutationObserver(onMutations);
  const resources = new PerformanceObserver((list) =>
    onResources(list.getEntries())
  );

  return {
    start() {
      if (running) {
        return;
      }

      running = true;
      mutations.observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeOldValue: true,
        attributeFilter: WATCHED_ATTRIBUTES,
      });
      resources.observe({ type: 'resource', buffered: true });

      if (document.documentElement) {
        enqueue(document.documentElement);
      }
    },

    stop() {
      running = false;
      mutations.disconnect();
      resources.disconnect();
      queue.clear();
      files.clear();
    },

    /** Everything remembered so far, including changes not processed yet. */
    getFiles(): MediaFile[] {
      if (!running) {
        return [];
      }

      onMutations(mutations.takeRecords());
      onResources(resources.takeRecords());
      processQueue();

      return Array.from(files.values());
    },
  };
};

const mediaHistory = createHistory();

const setHistoryEnabled = (enabled: boolean) =>
  enabled ? mediaHistory.start() : mediaHistory.stop();

// Start before the setting is read so nothing early in the page is missed.
mediaHistory.start();

// Same key and default as `captureHistory` in shared/settings.ts, which can't
// be imported here at runtime (see CLAUDE.md).
const historySettingReady = chrome.storage.sync
  .get({ captureHistory: true })
  .then(({ captureHistory }) => setHistoryEnabled(captureHistory !== false))
  .catch(console.error);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes['captureHistory']) {
    setHistoryEnabled(changes['captureHistory'].newValue !== false);
  }
});

const findMediaFiles = async (): Promise<MediaFile[]> => {
  await historySettingReady;

  // What's on the page now goes first: its width/height win when
  // deduplicating, and only files found nowhere else count as captured.
  return uniqueByProperty(
    [
      ...collectFromElements(document),
      ...(await findMediaFilesInSource()),
      ...mediaHistory.getFiles(),
    ],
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
