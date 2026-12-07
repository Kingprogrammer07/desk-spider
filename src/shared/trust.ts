/**
 * The taming journey: trust (0-100, persisted by src-tauri/src/settings.rs) mapped to
 * the relationship stages the user sees and the behaviours each stage unlocks.
 */
export type TrustTier = 'wild' | 'wary' | 'curious' | 'friend' | 'bonded';

export const TRUST_TIER_LABELS: Record<TrustTier, string> = {
  wild: 'Yovvoyi',
  wary: 'Hushyor',
  curious: 'Qiziquvchan',
  friend: 'Do‘st',
  bonded: 'Sodiq',
};

/** From this trust on, the spider comes when called by name (Ctrl+Alt+C). */
export const CALLABLE_TRUST = 40;
/** From this trust on, the spider climbs onto a resting cursor and rides it. */
export const RIDE_CURSOR_TRUST = 80;

export function trustTier(trust: number): TrustTier {
  const t = Number.isFinite(trust) ? trust : 0;
  if (t >= RIDE_CURSOR_TRUST) return 'bonded';
  if (t >= 60) return 'friend';
  if (t >= CALLABLE_TRUST) return 'curious';
  if (t >= 20) return 'wary';
  return 'wild';
}
