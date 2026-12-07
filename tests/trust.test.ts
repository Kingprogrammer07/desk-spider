import { describe, expect, it } from 'vitest';
import { CALLABLE_TRUST, RIDE_CURSOR_TRUST, trustTier, trustTierLabel } from '../src/shared/trust';
import { setLang } from '../src/shared/i18n';

describe('trust tiers', () => {
  it('walks the taming journey from wild to bonded', () => {
    expect(trustTier(0)).toBe('wild');
    expect(trustTier(19.9)).toBe('wild');
    expect(trustTier(20)).toBe('wary');
    expect(trustTier(CALLABLE_TRUST)).toBe('curious');
    expect(trustTier(60)).toBe('friend');
    expect(trustTier(RIDE_CURSOR_TRUST)).toBe('bonded');
    expect(trustTier(100)).toBe('bonded');
  });

  it('treats corrupt values as wild and labels every tier', () => {
    expect(trustTier(Number.NaN)).toBe('wild');
    for (const tier of ['wild', 'wary', 'curious', 'friend', 'bonded'] as const) {
      for (const lang of ['uz', 'en', 'ru'] as const) {
        setLang(lang);
        expect(trustTierLabel(tier).length).toBeGreaterThan(0);
      }
      setLang('uz');
    }
  });
});
