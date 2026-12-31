import { SortOption, isSortOption } from './sort-media';

export interface Settings {
  requireResolution: boolean;
  minWidthAndHeight: number;
  /** Name downloaded files "<title> <nn>.<ext>" instead of generated ids. */
  useTitleNaming: boolean;
  /** Put files under a folder inside the zip instead of at its root. */
  zipInFolder: boolean;
  /** Order of files in the popup grid. */
  sortBy: SortOption;
  /** Also list files the page showed earlier but has since removed. */
  captureHistory: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  requireResolution: false,
  minWidthAndHeight: 512,
  useTitleNaming: true,
  // The zip has always been flat (files at its root), so keep that as the default.
  zipInFolder: false,
  sortBy: 'default',
  // The content script repeats this key and default; keep them in sync.
  captureHistory: true,
};

export const loadSettings = async (): Promise<Settings> => {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);

  const settings = { ...DEFAULT_SETTINGS, ...stored } as Settings;

  if (!isSortOption(settings.sortBy)) {
    settings.sortBy = DEFAULT_SETTINGS.sortBy;
  }

  return settings;
};

export const saveSettings = async (settings: Settings): Promise<void> => {
  await chrome.storage.sync.set(settings);
};
