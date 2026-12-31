import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  FileArchive,
  Film,
  FolderArchive,
  Image as ImageIcon,
  ImageOff,
  Loader2,
  Play,
  RefreshCw,
  Settings as SettingsIcon,
  SearchX,
} from 'lucide-react';

import { MediaFile } from '../shared/media-file';
import {
  DetectedFile,
  MeasuredInfo,
  buildCandidates,
  getUrlsToMeasure,
  resolveFiles,
} from '../shared/media-variants';
import {
  clearFailedProbes,
  loadProbeCache,
  probeAll,
  saveProbeResults,
} from '../shared/probe-media';
import {
  SORT_OPTIONS,
  SortOption,
  formatBytes,
  getDisplayName,
  sortMedia,
} from '../shared/sort-media';
import { downloadFilesAsZip } from '../shared/download-files-as-zip';
import { DEFAULT_SETTINGS, loadSettings } from '../shared/settings';
import { Select } from '../shared/ui/select';
import { Switch } from '../shared/ui/switch';

enum TabValue {
  Images = 'images',
  Videos = 'videos',
}

type Status = 'loading' | 'ready' | 'unavailable';

type ZipKind = 'tab' | 'everything' | 'selected';

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? '' : 's'}`;

export const App = () => {
  const [tabValue, setTabValue] = useState(TabValue.Images);
  const [status, setStatus] = useState<Status>('loading');
  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>([]);
  const [minWidthAndHeight, setMinWidthAndHeight] = useState<number>(
    DEFAULT_SETTINGS.minWidthAndHeight
  );
  const [requireResolution, setRequireResolution] = useState<boolean>(
    DEFAULT_SETTINGS.requireResolution
  );
  const [useTitleNaming, setUseTitleNaming] = useState<boolean>(
    DEFAULT_SETTINGS.useTitleNaming
  );
  const [zipInFolder, setZipInFolder] = useState<boolean>(
    DEFAULT_SETTINGS.zipInFolder
  );
  const [title, setTitle] = useState<string>('');
  const [host, setHost] = useState<string>('');
  const [selectedMediaFiles, setSelectedMediaFiles] = useState<string[]>([]);
  const [measured, setMeasured] = useState<MeasuredInfo>({});
  const [cacheReady, setCacheReady] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>(DEFAULT_SETTINGS.sortBy);
  const [zipping, setZipping] = useState<ZipKind | null>(null);
  const [rescanning, setRescanning] = useState(false);

  const isMediaFileValid = (mediaFile: MediaFile) => {
    if (mediaFile.type === 'image') {
      if (
        mediaFile.width &&
        mediaFile.height &&
        mediaFile.width > minWidthAndHeight &&
        mediaFile.height > minWidthAndHeight
      ) {
        return true;
      } else if (
        !requireResolution &&
        (!mediaFile.width || !mediaFile.height)
      ) {
        return true;
      }

      return false;
    }

    return true;
  };

  // Every distinct URL, plus guessed full-size URLs (shown once they load).
  const candidates = useMemo(() => buildCandidates(mediaFiles), [mediaFiles]);

  const detectedFiles = useMemo(
    () => resolveFiles(candidates, measured),
    [candidates, measured]
  );

  const urlsToMeasure = useMemo(
    () => getUrlsToMeasure(candidates, measured),
    [candidates, measured]
  );

  // Results from earlier popups this browser session, so reopening is instant.
  useEffect(() => {
    loadProbeCache()
      .then((cache) => setMeasured((prev) => ({ ...cache, ...prev })))
      .finally(() => setCacheReady(true));
  }, []);

  // Probe every URL for its real pixel and file size (header bytes only); the
  // page's own numbers are missing or unreliable for srcset images and URLs
  // found in the source.
  useEffect(() => {
    if (!cacheReady || !urlsToMeasure.length) {
      return;
    }

    const types = new Map(candidates.map((c) => [c.src, c.type]));

    return probeAll(
      urlsToMeasure.map((src) => ({ src, type: types.get(src) ?? 'image' })),
      (results) => {
        setMeasured((prev) => ({ ...prev, ...results }));
        saveProbeResults(results);
      }
    );
    // Only restart when the set of files changes, not on every batch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidates, cacheReady]);

  const measuring = urlsToMeasure.length > 0;

  const validMediaFiles = useMemo(
    () => detectedFiles.filter(isMediaFileValid),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [detectedFiles, minWidthAndHeight, requireResolution]
  );

  const counts = useMemo(
    () => ({
      [TabValue.Images]: validMediaFiles.filter((f) => f.type === 'image')
        .length,
      [TabValue.Videos]: validMediaFiles.filter((f) => f.type === 'video')
        .length,
    }),
    [validMediaFiles]
  );

  const filteredMediaFiles = useMemo(
    () =>
      sortMedia(
        validMediaFiles.filter(
          (file) =>
            (file.type === 'image' && tabValue === TabValue.Images) ||
            (file.type === 'video' && tabValue === TabValue.Videos)
        ),
        sortBy
      ),
    [validMediaFiles, tabValue, sortBy]
  );

  const selectedValidUrls = useMemo(
    () =>
      validMediaFiles
        .filter((file) => selectedMediaFiles.includes(file.key))
        .map((file) => file.src),
    [validMediaFiles, selectedMediaFiles]
  );

  const selectedCounts = useMemo(() => {
    const selected = validMediaFiles.filter((file) =>
      selectedMediaFiles.includes(file.key)
    );

    return {
      images: selected.filter((file) => file.type === 'image').length,
      videos: selected.filter((file) => file.type === 'video').length,
    };
  }, [validMediaFiles, selectedMediaFiles]);

  const selectedSummary = [
    selectedCounts.images > 0 && plural(selectedCounts.images, 'image'),
    selectedCounts.videos > 0 && plural(selectedCounts.videos, 'video'),
  ]
    .filter(Boolean)
    .join(', ');

  const tabNoun = tabValue === TabValue.Images ? 'image' : 'video';

  const allVisibleSelected =
    filteredMediaFiles.length > 0 &&
    filteredMediaFiles.every((file) => selectedMediaFiles.includes(file.key));

  useEffect(() => {
    (async () => {
      try {
        const settings = await loadSettings();

        setMinWidthAndHeight(settings.minWidthAndHeight);
        setRequireResolution(settings.requireResolution);
        setUseTitleNaming(settings.useTitleNaming);
        setZipInFolder(settings.zipInFolder);
        setSortBy(settings.sortBy);
      } catch (error) {
        console.error(error);
      }
    })();

    scanPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Asks the content script for the page's media. Safe to call again to rescan. */
  async function scanPage() {
    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });

      setTitle((prev) => prev || tab?.title || '');

      try {
        setHost(tab?.url ? new URL(tab.url).hostname : '');
      } catch {
        setHost('');
      }

      if (!tab?.id) {
        setStatus('unavailable');
        return;
      }

      const response: MediaFile[] =
        (await chrome.tabs.sendMessage(tab.id, { action: 'getMediaFiles' })) ||
        [];
      const found = new Set(buildCandidates(response).map((c) => c.src));

      setMediaFiles(response);
      // Keep selections that are still on the page.
      setSelectedMediaFiles((prev) => prev.filter((key) => found.has(key)));
      setStatus('ready');
    } catch (error) {
      console.error(error);
      setStatus('unavailable');
    }
  }

  const handleRescan = async () => {
    if (rescanning) {
      return;
    }

    setRescanning(true);
    // Retry URLs that failed before; keep the sizes we already know.
    const failed = Object.keys(measured).filter(
      (src) => measured[src] === null
    );

    if (failed.length) {
      await clearFailedProbes(failed);
      setMeasured((prev) =>
        Object.fromEntries(
          Object.entries(prev).filter(([, info]) => info !== null)
        )
      );
    }

    // Keep the spinner visible briefly so a fast rescan still reads as one.
    await Promise.all([
      scanPage(),
      new Promise((resolve) => setTimeout(resolve, 400)),
    ]);

    setRescanning(false);
  };

  const downloadOptions = () => ({
    title: useTitleNaming ? title : undefined,
    inFolder: zipInFolder,
  });

  const zipDownload = async (urls: string[], kind: ZipKind) => {
    if (!urls.length || zipping) {
      return;
    }

    setZipping(kind);

    try {
      await downloadFilesAsZip(urls, downloadOptions());
    } catch (error) {
      console.error(error);
    } finally {
      setZipping(null);
    }
  };

  const handleDownloadTab = () =>
    zipDownload(
      filteredMediaFiles.map((file) => file.src),
      'tab'
    );

  const handleDownloadEverything = () =>
    zipDownload(
      validMediaFiles.map((file) => file.src),
      'everything'
    );

  const handleDownloadSelected = () =>
    zipDownload(selectedValidUrls, 'selected');

  const handleDownload = (url: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    a.click();
  };

  const openInNewTab = (url: string) => {
    window.open(url, '_blank');
  };

  const handleSelectFile = (file: DetectedFile) => {
    setSelectedMediaFiles((prev) =>
      prev.includes(file.key)
        ? prev.filter((key) => key !== file.key)
        : [...prev, file.key]
    );
  };

  const toggleSelectAllVisible = () => {
    const visible = filteredMediaFiles.map((file) => file.key);

    setSelectedMediaFiles((prev) =>
      allVisibleSelected
        ? prev.filter((key) => !visible.includes(key))
        : Array.from(new Set([...prev, ...visible]))
    );
  };

  const hasFiles = mediaFiles.length > 0;

  return (
    <div className="flex h-[600px] w-[800px] flex-col overflow-hidden bg-zinc-50 dark:bg-zinc-950">
      {/* Header */}
      <header className="flex items-center gap-3 border-b border-zinc-200 bg-white px-5 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/30">
          <ImageIcon className="size-5" strokeWidth={2.25} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-sm leading-tight font-semibold">
            Media File Detector
          </h1>
          <p
            className="truncate text-xs text-zinc-500 dark:text-zinc-400"
            title={title}
          >
            {host || 'Current page'}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Media type"
          className="flex rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800"
        >
          <TabButton
            active={tabValue === TabValue.Images}
            onClick={() => setTabValue(TabValue.Images)}
            icon={<ImageIcon className="size-4" />}
            label="Images"
            count={counts[TabValue.Images]}
          />
          <TabButton
            active={tabValue === TabValue.Videos}
            onClick={() => setTabValue(TabValue.Videos)}
            icon={<Film className="size-4" />}
            label="Videos"
            count={counts[TabValue.Videos]}
          />
        </div>

        <button
          type="button"
          aria-label="Rescan page"
          title="Rescan page"
          onClick={handleRescan}
          disabled={rescanning || status === 'loading'}
          className="-mr-2 flex size-9 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:outline-none disabled:cursor-default disabled:hover:bg-transparent dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          <RefreshCw
            className={`size-[18px] ${rescanning ? 'animate-spin' : ''}`}
          />
        </button>

        <button
          type="button"
          aria-label="Settings"
          title="Settings"
          onClick={() => chrome.runtime.openOptionsPage()}
          className="flex size-9 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:outline-none dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          <SettingsIcon className="size-[18px]" />
        </button>
      </header>

      {/* Controls */}
      {hasFiles && (
        <section className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-zinc-200 bg-white/60 px-5 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
          <div className="flex items-center gap-2">
            <label
              htmlFor="min-size"
              className="text-xs font-medium text-zinc-500 dark:text-zinc-400"
            >
              Min Width and Height
            </label>
            <div className="relative">
              <input
                id="min-size"
                type="number"
                min={0}
                inputMode="numeric"
                value={minWidthAndHeight}
                onChange={(event) =>
                  setMinWidthAndHeight(Number(event.target.value) || 0)
                }
                className="h-8 w-24 rounded-md border border-zinc-200 bg-white pr-7 pl-2.5 text-sm tabular-nums shadow-xs transition outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900"
              />
              <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-zinc-400">
                px
              </span>
            </div>
          </div>

          <Switch
            label="Require Resolution"
            checked={requireResolution}
            onChange={setRequireResolution}
          />

          <div className="ml-auto">
            <Select
              label="Sort"
              value={sortBy}
              options={SORT_OPTIONS}
              onChange={setSortBy}
            />
          </div>

          <div className="flex w-full items-center gap-4">
            <Switch
              label="Name by title"
              checked={useTitleNaming}
              onChange={setUseTitleNaming}
            />
            <Switch
              label="Folder in zip"
              checked={zipInFolder}
              onChange={setZipInFolder}
            />
            {useTitleNaming && (
              <input
                id="file-title"
                aria-label="File name (title)"
                title="File name (title)"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="File name (title)"
                className="h-8 min-w-0 flex-1 rounded-md border border-zinc-200 bg-white px-2.5 text-sm shadow-xs transition outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900"
              />
            )}
          </div>
        </section>
      )}

      {/* Content */}
      <main className="flex-1 overflow-y-auto px-5 py-4">
        {status === 'loading' && (
          <EmptyState
            icon={<Loader2 className="size-6 animate-spin" />}
            title="Scanning page…"
          />
        )}

        {status === 'unavailable' && (
          <EmptyState
            icon={<ImageOff className="size-6" />}
            title="Can't scan this page"
            description="Browser pages and the Web Store can't be scanned. Try reloading the tab if it was open before the extension was installed."
          />
        )}

        {status === 'ready' && !hasFiles && (
          <EmptyState
            icon={<ImageOff className="size-6" />}
            title="No media found"
            description="This page doesn't have any images or videos we can detect."
          />
        )}

        {status === 'ready' && hasFiles && filteredMediaFiles.length === 0 && (
          <EmptyState
            icon={<SearchX className="size-6" />}
            title="No files match the current filters"
            description={
              tabValue === TabValue.Images
                ? 'Try lowering the minimum size or turning off "Require Resolution".'
                : 'No videos were found on this page.'
            }
          />
        )}

        {filteredMediaFiles.length > 0 && (
          <div className="grid grid-cols-3 gap-3">
            {filteredMediaFiles.map((file) => (
              <MediaCard
                key={file.key}
                file={file}
                selected={selectedMediaFiles.includes(file.key)}
                onToggle={() => handleSelectFile(file)}
                onOpen={() => openInNewTab(file.src)}
                onDownload={() => handleDownload(file.src)}
              />
            ))}
          </div>
        )}
      </main>

      {/* Footer actions */}
      {hasFiles && (
        <footer className="flex items-center gap-3 border-t border-zinc-200 bg-white px-5 py-3 dark:border-zinc-800 dark:bg-zinc-900">
          <button
            type="button"
            onClick={toggleSelectAllVisible}
            disabled={filteredMediaFiles.length === 0}
            className="shrink-0 text-sm font-medium whitespace-nowrap text-indigo-600 transition hover:text-indigo-700 disabled:opacity-40 dark:text-indigo-400 dark:hover:text-indigo-300"
          >
            {allVisibleSelected ? 'Deselect all' : 'Select all'}
          </button>
          <span
            className="min-w-0 truncate text-sm whitespace-nowrap text-zinc-500 tabular-nums dark:text-zinc-400"
            title={
              selectedValidUrls.length > 0
                ? `${selectedSummary} selected`
                : undefined
            }
          >
            {selectedValidUrls.length > 0
              ? `${selectedSummary} selected`
              : plural(filteredMediaFiles.length, tabNoun)}
          </span>
          {measuring && (
            <span
              role="status"
              className="flex shrink-0 text-zinc-400"
              title="Checking sizes…"
            >
              <Loader2 className="size-4 animate-spin" />
              <span className="sr-only">Checking sizes…</span>
            </span>
          )}

          <div className="ml-auto flex shrink-0 items-center gap-2">
            {selectedValidUrls.length > 0 && (
              <button
                type="button"
                onClick={handleDownloadSelected}
                disabled={!!zipping}
                className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3.5 text-sm font-medium whitespace-nowrap text-zinc-800 shadow-xs transition hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
              >
                {zipping === 'selected' ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <FileArchive className="size-4" />
                )}
                Download selected ({selectedValidUrls.length})
              </button>
            )}
            <DownloadAllButton
              label={`Download ${plural(filteredMediaFiles.length, tabNoun)}`}
              everythingCount={validMediaFiles.length}
              showEverything={
                validMediaFiles.length > filteredMediaFiles.length
              }
              disabled={!!zipping}
              tabDisabled={filteredMediaFiles.length === 0}
              busy={zipping === 'tab' || zipping === 'everything'}
              onDownloadTab={handleDownloadTab}
              onDownloadEverything={handleDownloadEverything}
            />
          </div>
        </footer>
      )}
    </div>
  );
};

interface DownloadAllButtonProps {
  label: string;
  everythingCount: number;
  showEverything: boolean;
  disabled: boolean;
  tabDisabled: boolean;
  busy: boolean;
  onDownloadTab: () => void;
  onDownloadEverything: () => void;
}

/** Primary button for the current tab, with a menu to download every tab. */
const DownloadAllButton = ({
  label,
  everythingCount,
  showEverything,
  disabled,
  tabDisabled,
  busy,
  onDownloadTab,
  onDownloadEverything,
}: DownloadAllButtonProps) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const base =
    'inline-flex h-9 shrink-0 items-center whitespace-nowrap bg-indigo-600 text-sm font-semibold text-white transition hover:bg-indigo-500 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:ring-offset-zinc-900';

  return (
    <div
      ref={ref}
      className="relative flex rounded-lg shadow-sm shadow-indigo-600/30"
    >
      <button
        type="button"
        onClick={onDownloadTab}
        disabled={disabled || tabDisabled}
        className={`${base} gap-2 px-4 ${
          showEverything ? 'rounded-l-lg' : 'rounded-lg'
        }`}
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <FolderArchive className="size-4" />
        )}
        {label}
      </button>

      {showEverything && (
        <>
          <button
            type="button"
            aria-label="More download options"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen((prev) => !prev)}
            disabled={disabled}
            className={`${base} rounded-r-lg border-l border-indigo-500/60 px-2`}
          >
            <ChevronDown
              className={`size-4 transition-transform ${
                open ? 'rotate-180' : ''
              }`}
            />
          </button>

          {open && (
            <div
              role="menu"
              className="absolute right-0 bottom-full mb-2 w-60 overflow-hidden rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-800"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onDownloadEverything();
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-zinc-700 transition hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                <FolderArchive className="size-4 text-zinc-400" />
                <span className="flex-1">Download everything</span>
                <span className="text-xs text-zinc-400 tabular-nums">
                  {everythingCount}
                </span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

interface TabButtonProps {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
  count: number;
}

const TabButton = ({ active, onClick, icon, label, count }: TabButtonProps) => (
  <button
    type="button"
    role="tab"
    aria-selected={active}
    onClick={onClick}
    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:outline-none ${
      active
        ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-white'
        : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
    }`}
  >
    {icon}
    {label}
    <span
      className={`rounded-full px-1.5 text-[11px] leading-[18px] font-semibold tabular-nums ${
        active
          ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
          : 'bg-zinc-200 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300'
      }`}
    >
      {count}
    </span>
  </button>
);

interface MediaCardProps {
  file: DetectedFile;
  selected: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onDownload: () => void;
}

const MediaCard = ({
  file,
  selected,
  onToggle,
  onOpen,
  onDownload,
}: MediaCardProps) => {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className={`group relative overflow-hidden rounded-xl bg-white shadow-sm ring-1 transition dark:bg-zinc-900 ${
        selected
          ? 'ring-2 ring-indigo-500 dark:ring-indigo-400'
          : 'ring-zinc-200 hover:shadow-md hover:ring-zinc-300 dark:ring-zinc-800 dark:hover:ring-zinc-700'
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={selected}
        aria-label={selected ? 'Deselect file' : 'Select file'}
        title={file.src}
        className="checkerboard relative block aspect-[4/3] w-full overflow-hidden focus-visible:outline-none"
      >
        {failed ? (
          <span className="flex h-full w-full items-center justify-center text-zinc-400">
            <ImageOff className="size-6" />
          </span>
        ) : file.type === 'image' ? (
          <img
            src={file.src}
            alt=""
            loading="lazy"
            onError={() => setFailed(true)}
            className="h-full w-full object-contain transition duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <>
            <video
              src={file.src}
              preload="metadata"
              muted
              onError={() => setFailed(true)}
              className="h-full w-full object-contain"
            />
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex size-10 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm">
                <Play className="ml-0.5 size-5 fill-current" />
              </span>
            </span>
          </>
        )}

        {/* Selection indicator */}
        <span
          className={`absolute top-2 left-2 flex size-5 items-center justify-center rounded-md border transition ${
            selected
              ? 'border-indigo-600 bg-indigo-600 text-white'
              : 'border-white/80 bg-black/20 text-transparent opacity-0 backdrop-blur-sm group-hover:opacity-100'
          }`}
        >
          <Check className="size-3.5" strokeWidth={3} />
        </span>

        {file.generated && (
          <span
            className="absolute bottom-2 left-2 rounded-md bg-indigo-600/90 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm"
            title="Not linked on the page: found by removing the size from the URL"
          >
            Original
          </span>
        )}

        {file.captured && (
          <span
            className="absolute bottom-2 left-2 rounded-md bg-emerald-600/90 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm"
            title="Seen since the page loaded, but not found in the current scan"
          >
            Captured
          </span>
        )}

        {file.width && file.height ? (
          <span className="absolute right-2 bottom-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums backdrop-blur-sm">
            {file.width}×{file.height}
          </span>
        ) : null}
      </button>

      <div className="flex items-center gap-1 border-t border-zinc-100 px-2 py-1.5 dark:border-zinc-800">
        <span
          className="min-w-0 flex-1 truncate px-1 text-xs text-zinc-500 dark:text-zinc-400"
          title={file.src}
        >
          {getDisplayName(file.src)}
        </span>
        {file.bytes ? (
          <span className="shrink-0 text-[11px] text-zinc-400 tabular-nums">
            {formatBytes(file.bytes)}
          </span>
        ) : null}
        <IconButton label="Open in new tab" onClick={onOpen}>
          <ExternalLink className="size-4" />
        </IconButton>
        <IconButton label="Download" onClick={onDownload}>
          <Download className="size-4" />
        </IconButton>
      </div>
    </div>
  );
};

const IconButton = ({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    onClick={onClick}
    className="flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-zinc-100 hover:text-indigo-600 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:outline-none dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-indigo-400"
  >
    {children}
  </button>
);

const EmptyState = ({
  icon,
  title,
  description,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
}) => (
  <div className="flex h-full flex-col items-center justify-center gap-3 py-16 text-center">
    <div className="flex size-12 items-center justify-center rounded-full bg-zinc-100 text-zinc-400 dark:bg-zinc-800 dark:text-zinc-500">
      {icon}
    </div>
    <div>
      <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
        {title}
      </p>
      {description && (
        <p className="mx-auto mt-1 max-w-xs text-xs text-zinc-500 dark:text-zinc-400">
          {description}
        </p>
      )}
    </div>
  </div>
);
