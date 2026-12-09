import { describe, expect, it } from 'vitest';
import { CREATOR_URL } from '../src/control/credits';
import { bootTheme, isTheme, savedTheme } from '../src/control/theme';
import { CUTE_TINTS, isCuteTint } from '../src/shared/tints';
import { en } from '../src/shared/locales/en';
import { ru } from '../src/shared/locales/ru';
import { uz } from '../src/shared/locales/uz';

describe('pastel coats', () => {
  it('recognises the pastel coats in any letter case, and nothing else', () => {
    expect(isCuteTint('#F9A8D4')).toBe(true);
    expect(isCuteTint('#151314')).toBe(false); // the old default: natural look
    expect(isCuteTint('#d97706')).toBe(false); // an older swatch: natural look
    expect(isCuteTint(undefined)).toBe(false);
  });

  it('has a name for every coat in every language', () => {
    for (const { key } of CUTE_TINTS) {
      for (const dict of [uz, en, ru]) expect(dict[`tint.${key}`].length).toBeGreaterThan(2);
    }
  });
});

describe('Terrarium theme', () => {
  const store = (v: string | null) => ({ getItem: () => v });

  it('starts dark and remembers light when chosen', () => {
    expect(savedTheme(store(null))).toBe('dark');
    expect(savedTheme(store('light'))).toBe('light');
    expect(savedTheme(store('dark'))).toBe('dark');
    expect(savedTheme(store('neon'))).toBe('dark');
    expect(savedTheme(null)).toBe('dark');
  });

  it('falls back to dark when storage is unavailable', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
    };
    expect(savedTheme(broken)).toBe('dark');
    expect(isTheme('dark') && isTheme('light') && !isTheme('blue')).toBe(true);
  });

  it('migrates implicit light storage to dark unless explicitly selected by the user', () => {
    const mapStore = (rec: Record<string, string>) => ({ getItem: (k: string) => rec[k] ?? null });
    expect(bootTheme(mapStore({ 'deskSpider.theme': 'light' }))).toBe('dark');
    expect(bootTheme(mapStore({ 'deskSpider.theme': 'light', 'deskSpider.themeExplicit': '1' }))).toBe('light');
  });

  it('exposes the https creator credit URL cleanly for Terrarium links', () => {
    expect(CREATOR_URL).toBe('https://t.me/java_strong');
    expect(CREATOR_URL.startsWith('https://')).toBe(true);
  });
});
