import { ReactNode, useEffect, useState } from 'react';
import { CheckCircle2, Image as ImageIcon } from 'lucide-react';

import {
  DEFAULT_SETTINGS,
  Settings,
  loadSettings,
  saveSettings,
} from '../shared/settings';
import { Switch } from '../shared/ui/switch';
import { SORT_OPTIONS } from '../shared/sort-media';
import { Select } from '../shared/ui/select';

export const OptionsApp = () => {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    loadSettings()
      .then(setSettings)
      .catch(console.error)
      .finally(() => setLoaded(true));
  }, []);

  const update = (patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    setSaved(false);
  };

  const handleSave = async () => {
    try {
      await saveSettings(settings);
      setSaved(true);
    } catch (error) {
      console.error(error);
    }
  };

  return (
    <div className="min-h-screen px-4 py-12">
      <div className="mx-auto max-w-xl">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/30">
            <ImageIcon className="size-6" strokeWidth={2.25} />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">
              Media File Detector Settings
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Defaults applied every time the popup opens. You can still change
              them in the popup for a single download.
            </p>
          </div>
        </div>

        <div className="space-y-4">
          <Card title="Detection">
            <Switch
              label="Remember files the page removes"
              description="Also list images and videos seen since the page loaded, even if they're gone now (lightboxes, carousels). Cleared when the page reloads."
              checked={settings.captureHistory}
              onChange={(captureHistory) => update({ captureHistory })}
            />
          </Card>

          <Card title="Filtering">
            <Switch
              label="Require resolution"
              description="Hide images whose size is unknown."
              checked={settings.requireResolution}
              onChange={(requireResolution) => update({ requireResolution })}
            />
            <div className="flex items-center justify-between gap-4">
              <label htmlFor="min-size" className="flex flex-col">
                <span className="text-sm font-medium text-zinc-700 dark:text-zinc-200">
                  Min width and height
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  Images at or below this size are hidden.
                </span>
              </label>
              <div className="relative">
                <input
                  id="min-size"
                  type="number"
                  min={0}
                  value={settings.minWidthAndHeight}
                  onChange={(event) =>
                    update({
                      minWidthAndHeight: Math.max(
                        0,
                        Number(event.target.value) || 0
                      ),
                    })
                  }
                  className="h-9 w-28 rounded-lg border border-zinc-200 bg-white pr-8 pl-3 text-sm tabular-nums shadow-xs outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-zinc-400">
                  px
                </span>
              </div>
            </div>
          </Card>

          <Card title="Display">
            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col">
                <span className="text-sm font-medium text-zinc-700 dark:text-zinc-200">
                  Sort files by
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  Order of images and videos in the popup.
                </span>
              </div>
              <Select
                label="Sort files by"
                hideLabel
                size="md"
                value={settings.sortBy}
                options={SORT_OPTIONS}
                onChange={(sortBy) => update({ sortBy })}
              />
            </div>
          </Card>

          <Card title="Downloads">
            <Switch
              label="Name files by page title"
              description={
                'Files are named "<title> 01.jpg" instead of generated ids.'
              }
              checked={settings.useTitleNaming}
              onChange={(useTitleNaming) => update({ useTitleNaming })}
            />
            <Switch
              label="Put files in a folder inside the zip"
              description="When off, files sit at the zip's root."
              checked={settings.zipInFolder}
              onChange={(zipInFolder) => update({ zipInFolder })}
            />
          </Card>
        </div>

        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={handleSave}
            disabled={!loaded}
            className="inline-flex h-10 items-center rounded-lg bg-indigo-600 px-5 text-sm font-semibold text-white shadow-sm shadow-indigo-600/30 transition hover:bg-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-50"
          >
            Save
          </button>
          {saved && (
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="size-4" />
              Settings saved
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
    <h2 className="mb-4 text-xs font-semibold tracking-wider text-zinc-500 uppercase dark:text-zinc-400">
      {title}
    </h2>
    <div className="space-y-4">{children}</div>
  </section>
);
