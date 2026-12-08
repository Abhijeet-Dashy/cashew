import { create } from 'zustand';

import { loadSettings, updateSettings } from '@/db/services';
import { DEFAULT_SETTINGS, SURFACE_PALETTES, themeVars, type AppSettings, type SurfacePalette } from '@/lib/settings';

/**
 * Zustand mirror of the `app_settings` row. Starts on the defaults so the first frame is never
 * unstyled; `load()` reads the saved values once the database is ready. `update()` validates and
 * writes through to SQLite first, so the store can never show a value that wasn't saved.
 */
type SettingsState = {
  settings: AppSettings;
  loaded: boolean;
  load: () => void;
  /** Throws a FinanceError (and changes nothing) if the patch is invalid. */
  update: (patch: Partial<AppSettings>) => AppSettings;
  /** Re-reads from the database, e.g. after a restore or reset. */
  reload: () => void;
};

export const useSettingsStore = create<SettingsState>((set) => ({
  settings: { ...DEFAULT_SETTINGS },
  loaded: false,
  load: () => set({ settings: loadSettings(), loaded: true }),
  reload: () => set({ settings: loadSettings(), loaded: true }),
  update: (patch) => {
    const next = updateSettings(patch);
    set({ settings: next });
    return next;
  },
}));

/** The live surface palette, accent and the CSS variables that restyle every themed class. */
export function useTheme(): { palette: SurfacePalette; accent: string; vars: Record<string, string> } {
  const surfaceTheme = useSettingsStore((s) => s.settings.surfaceTheme);
  const accent = useSettingsStore((s) => s.settings.accentColor);
  return { palette: SURFACE_PALETTES[surfaceTheme], accent, vars: themeVars({ surfaceTheme, accentColor: accent }) };
}
