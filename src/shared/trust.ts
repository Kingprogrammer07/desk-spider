import { t } from './i18n';

/**
 * The taming journey: trust (0-100, persisted by src-tauri/src/settings.rs) mapped to
 * the relationship stages the user sees and the behaviours each stage unlocks.
 */
export type TrustTier = 'wild' | 'wary' | 'curious' | 'friend' | 'bonded';

/** The stage name in the current UI language. */
export function trustTierLabel(tier: TrustTier): string {
  return t(`trust.${tier}`);
}

/** From this trust on, the spider comes when called by name (Ctrl+Alt+C). */
export const CALLABLE_TRUST = 40;
/** From this trust on, the spider climbs onto a resting cursor and rides it. */
export const RIDE_CURSOR_TRUST = 80;

export function trustTier(trust: number): TrustTier {
  const value = Number.isFinite(trust) ? trust : 0;
  if (value >= RIDE_CURSOR_TRUST) return 'bonded';
  if (value >= 60) return 'friend';
  if (value >= CALLABLE_TRUST) return 'curious';
  if (value >= 20) return 'wary';
  return 'wild';
}
