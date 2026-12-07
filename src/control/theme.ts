import { logWarn } from '../shared/log';

/** Terrarium look. A UI-only preference: it lives in this window's storage, not the config. */
export type Theme = 'light' | 'dark';
export const THEMES: readonly Theme[] = ['light', 'dark'];
const STORAGE_KEY = 'deskSpider.theme';

export function isTheme(v: unknown): v is Theme {
  return v === 'light' || v === 'dark';
}

/** The saved look, light ("silk morning") unless the user chose night. */
export function savedTheme(storage: Pick<Storage, 'getItem'> | null): Theme {
  try {
    const v = storage?.getItem(STORAGE_KEY);
    return isTheme(v) ? v : 'light';
  } catch (err: unknown) {
    logWarn('theme_read_failed', { error: String(err) });
    return 'light';
  }
}

export function applyTheme(theme: Theme, storage: Pick<Storage, 'setItem'> | null): void {
  document.documentElement.dataset.theme = theme;
  try {
    storage?.setItem(STORAGE_KEY, theme);
  } catch (err: unknown) {
    logWarn('theme_save_failed', { error: String(err) });
  }
}
