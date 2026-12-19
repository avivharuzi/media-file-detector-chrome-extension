import { ReactNode, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  FileArchive,
  Film,
  FolderArchive,
  Image as ImageIcon,
  ImageOff,
  Loader2,
  Play,
  Settings as SettingsIcon,
  SearchX,
} from 'lucide-react';

import { MediaFile } from '../shared/media-file';
import { downloadFilesAsZip } from '../shared/download-files-as-zip';
import { DEFAULT_SETTINGS, loadSettings } from '../shared/settings';
import { Switch } from '../shared/ui/switch';

enum TabValue {
  Images = 'images',
  Videos = 'videos',
}

type Status = 'loading' | 'ready' | 'unavailable';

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
  const [zipping, setZipping] = useState<'all' | 'selected' | null>(null);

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

  const validMediaFiles = useMemo(
    () => mediaFiles.filter(isMediaFileValid),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mediaFiles, minWidthAndHeight, requireResolution]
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
      validMediaFiles.filter(
        (file) =>
          (file.type === 'image' && tabValue === TabValue.Images) ||
          (file.type === 'video' && tabValue === TabValue.Videos)
      ),
    [validMediaFiles, tabValue]
  );

  const selectedValidUrls = useMemo(
    () =>
      validMediaFiles
        .map((file) => file.src)
        .filter((src) => selectedMediaFiles.includes(src)),
    [validMediaFiles, selectedMediaFiles]
  );

  const allVisibleSelected =
    filteredMediaFiles.length > 0 &&
    filteredMediaFiles.every((file) => selectedMediaFiles.includes(file.src));

  useEffect(() => {
    (async () => {
      try {
        const settings = await loadSettings();

        setMinWidthAndHeight(settings.minWidthAndHeight);
        setRequireResolution(settings.requireResolution);
        setUseTitleNaming(settings.useTitleNaming);
        setZipInFolder(settings.zipInFolder);
      } catch (error) {
        console.error(error);
      }
    })();

    (async () => {
      try {
        const [tab] = await chrome.tabs.query({
          active: true,
          lastFocusedWindow: true,
        });

        setTitle(tab?.title ?? '');

        try {
          setHost(tab?.url ? new URL(tab.url).hostname : '');
        } catch {
          setHost('');
        }

        if (tab?.id) {
          const response = await chrome.tabs.sendMessage(tab.id, {
            action: 'getMediaFiles',
          });

          setMediaFiles(response || []);
          setSelectedMediaFiles([]);
          setStatus('ready');
        } else {
          setStatus('unavailable');
        }
      } catch (error) {
        console.error(error);
        setStatus('unavailable');
      }
    })();
  }, []);

  const downloadOptions = () => ({
    title: useTitleNaming ? title : undefined,
    inFolder: zipInFolder,
  });

  const zipDownload = async (urls: string[], kind: 'all' | 'selected') => {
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

  const handleDownloadAll = () =>
    zipDownload(
      validMediaFiles.map((file) => file.src),
      'all'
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

  const handleSelectFile = (file: MediaFile) => {
    setSelectedMediaFiles((prev) =>
      prev.includes(file.src)
        ? prev.filter((src) => src !== file.src)
        : [...prev, file.src]
    );
  };

  const toggleSelectAllVisible = () => {
    const visible = filteredMediaFiles.map((file) => file.src);

    setSelectedMediaFiles((prev) =>
      allVisibleSelected
        ? prev.filter((src) => !visible.includes(src))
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

          <div className="ml-auto flex items-center gap-4">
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
          </div>

          {useTitleNaming && (
            <div className="flex w-full items-center gap-2">
              <label
                htmlFor="file-title"
                className="shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400"
              >
                File name (title)
              </label>
              <input
                id="file-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="files"
                className="h-8 min-w-0 flex-1 rounded-md border border-zinc-200 bg-white px-2.5 text-sm shadow-xs transition outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
          )}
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
                key={file.src}
                file={file}
                selected={selectedMediaFiles.includes(file.src)}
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
            className="text-sm font-medium text-indigo-600 transition hover:text-indigo-700 disabled:opacity-40 dark:text-indigo-400 dark:hover:text-indigo-300"
          >
            {allVisibleSelected ? 'Deselect all' : 'Select all'}
          </button>
          <span className="text-sm text-zinc-500 tabular-nums dark:text-zinc-400">
            {selectedValidUrls.length > 0
              ? `${selectedValidUrls.length} selected`
              : `${validMediaFiles.length} files`}
          </span>

          <div className="ml-auto flex items-center gap-2">
            {selectedValidUrls.length > 0 && (
              <button
                type="button"
                onClick={handleDownloadSelected}
                disabled={!!zipping}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3.5 text-sm font-medium text-zinc-800 shadow-xs transition hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
              >
                {zipping === 'selected' ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <FileArchive className="size-4" />
                )}
                Download Selected ({selectedValidUrls.length})
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadAll}
              disabled={validMediaFiles.length === 0 || !!zipping}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm shadow-indigo-600/30 transition hover:bg-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:ring-offset-zinc-900"
            >
              {zipping === 'all' ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <FolderArchive className="size-4" />
              )}
              Download All ({validMediaFiles.length})
            </button>
          </div>
        </footer>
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
  file: MediaFile;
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
          {fileLabel(file.src)}
        </span>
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

const fileLabel = (src: string): string => {
  if (src.startsWith('data:')) {
    return 'Embedded data';
  }

  try {
    const url = new URL(src);
    const name = decodeURIComponent(url.pathname.split('/').pop() || '');

    return name || url.hostname;
  } catch {
    return src;
  }
};
