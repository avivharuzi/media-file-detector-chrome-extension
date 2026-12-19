import { DetectedFile } from './media-variants';

export const SORT_OPTIONS = [
  { value: 'default', label: 'Page order' },
  { value: 'resolution-desc', label: 'Resolution: highest first' },
  { value: 'resolution-asc', label: 'Resolution: lowest first' },
  { value: 'size-desc', label: 'File size: largest first' },
  { value: 'size-asc', label: 'File size: smallest first' },
  { value: 'name-asc', label: 'Name: A to Z' },
  { value: 'name-desc', label: 'Name: Z to A' },
] as const;

export type SortOption = (typeof SORT_OPTIONS)[number]['value'];

export const isSortOption = (value: unknown): value is SortOption =>
  SORT_OPTIONS.some((option) => option.value === value);

/** The file name shown on a card, used for name sorting. */
export const getDisplayName = (src: string): string => {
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

const nameCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/**
 * Sorted copy of `files`. Files whose value isn't known yet (size still being
 * checked) go last in either direction; ties keep page order.
 */
export const sortMedia = (
  files: DetectedFile[],
  option: SortOption
): DetectedFile[] => {
  if (option === 'default') {
    return files;
  }

  const [field, direction] = option.split('-') as [string, 'asc' | 'desc'];
  const sign = direction === 'asc' ? 1 : -1;

  if (field === 'name') {
    return [...files].sort(
      (a, b) =>
        sign *
        nameCollator.compare(getDisplayName(a.src), getDisplayName(b.src))
    );
  }

  const valueOf = (file: DetectedFile): number | undefined =>
    field === 'resolution'
      ? file.width && file.height
        ? file.width * file.height
        : undefined
      : file.bytes;

  return [...files].sort((a, b) => {
    const va = valueOf(a);
    const vb = valueOf(b);

    if (va === undefined || vb === undefined) {
      return va === vb ? 0 : va === undefined ? 1 : -1;
    }

    return sign * (va - vb);
  });
};

export const formatBytes = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }

  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
};
