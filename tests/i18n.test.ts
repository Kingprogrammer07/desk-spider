import { afterEach, describe, expect, it } from 'vitest';
import { getLang, setLang, t, translateError } from '../src/shared/i18n';
import { uz } from '../src/shared/locales/uz';
import { en } from '../src/shared/locales/en';
import { ru } from '../src/shared/locales/ru';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('i18n', () => {
  afterEach(() => setLang('uz'));

  it('defaults to Uzbek and falls back to it for unknown languages', () => {
    expect(getLang()).toBe('uz');
    setLang('de');
    expect(getLang()).toBe('uz');
    setLang('ru');
    expect(getLang()).toBe('ru');
  });

  it('translates every key in all three languages with the same placeholders', () => {
    for (const key of Object.keys(uz) as Array<keyof typeof uz>) {
      for (const dict of [en, ru]) {
        expect(dict[key].trim().length, key).toBeGreaterThan(0);
        expect(placeholders(dict[key]), key).toEqual(placeholders(uz[key]));
      }
    }
  });

  it('fills placeholders and leaves unknown ones visible', () => {
    setLang('en');
    expect(t('badge.streak', { n: 7 })).toBe('7-day streak');
    expect(t('badge.streak')).toBe('{n}-day streak');
  });

  it('renders backend error codes in the current language and passes other errors through', () => {
    setLang('ru');
    expect(translateError('err.egg_not_ready')).toBe(ru['err.egg_not_ready']);
    expect(translateError(new Error('boom'))).toBe('Error: boom');
  });
});
