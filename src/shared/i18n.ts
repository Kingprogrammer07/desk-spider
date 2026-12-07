import { uz, type MessageKey } from './locales/uz';
import { en } from './locales/en';
import { ru } from './locales/ru';

/** UI languages. Mirrors `Language` in src-tauri/src/settings.rs; Uzbek is the default. */
export type Lang = 'uz' | 'en' | 'ru';
export const LANGS: readonly Lang[] = ['uz', 'en', 'ru'];
export const LANG_NAMES: Record<Lang, string> = { uz: 'O‘zbekcha', en: 'English', ru: 'Русский' };

const DICTS: Record<Lang, Record<MessageKey, string>> = { uz, en, ru };

let current: Lang = 'uz';

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value);
}

/** Switches the UI language; unknown values fall back to Uzbek. */
export function setLang(lang: unknown): void {
  current = isLang(lang) ? lang : 'uz';
  if (typeof document !== 'undefined') document.documentElement.lang = current;
}

export function getLang(): Lang {
  return current;
}

/** Translated text for `key`, with `{name}` placeholders filled from `vars`. */
export function t(key: MessageKey, vars: Record<string, string | number> = {}): string {
  const template = DICTS[current][key] ?? uz[key];
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

/**
 * Backend errors arrive as codes like `err.terrarium_full`; anything else (unexpected
 * failures) is shown as is.
 */
export function translateError(error: unknown): string {
  const text = String(error);
  return text in uz ? t(text as MessageKey) : text;
}

export type { MessageKey };
