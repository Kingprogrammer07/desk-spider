import { describe, expect, it } from 'vitest';
import { isTheme, savedTheme } from '../src/control/theme';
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

  it('starts light and remembers night', () => {
    expect(savedTheme(store(null))).toBe('light');
    expect(savedTheme(store('dark'))).toBe('dark');
    expect(savedTheme(store('neon'))).toBe('light');
    expect(savedTheme(null)).toBe('light');
  });

  it('falls back to light when storage is unavailable', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
    };
    expect(savedTheme(broken)).toBe('light');
    expect(isTheme('dark') && !isTheme('blue')).toBe(true);
  });
});
