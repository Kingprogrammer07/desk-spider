import { logWarn } from '../shared/log';

/** Terrarium look. A UI-only preference: it lives in this window's storage, not the config. */
export type Theme = 'light' | 'dark';
export const THEMES: readonly Theme[] = ['light', 'dark'];
const STORAGE_KEY = 'deskSpider.theme';
const EXPLICIT_KEY = 'deskSpider.themeExplicit';

export function isTheme(v: unknown): v is Theme {
  return v === 'light' || v === 'dark';
}

/** The saved look: nocturnal dark Terrarium ("dark") by default, or "light" ("silk morning") if chosen. */
export function savedTheme(storage: Pick<Storage, 'getItem'> | null): Theme {
  try {
    const v = storage?.getItem(STORAGE_KEY);
    return isTheme(v) ? v : 'dark';
  } catch (err: unknown) {
    logWarn('theme_read_failed', { error: String(err) });
    return 'dark';
  }
}

/**
 * Resolves startup theme: migrates prior builds (where boot implicitly saved 'light')
 * to Dark Mode once unless the user explicitly picked a theme from the UI selector.
 */
export function bootTheme(storage: Pick<Storage, 'getItem'> | null): Theme {
  try {
    if (storage?.getItem(EXPLICIT_KEY) === '1') {
      return savedTheme(storage);
    }
    return 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(theme: Theme, storage: Pick<Storage, 'setItem'> | null, explicit = false): void {
  document.documentElement.dataset.theme = theme;
  try {
    storage?.setItem(STORAGE_KEY, theme);
    if (explicit) storage?.setItem(EXPLICIT_KEY, '1');
  } catch (err: unknown) {
    logWarn('theme_save_failed', { error: String(err) });
  }
}
