/**
 * Spiders are solitary and keep a territory: a web owner defends its web, others the
 * spot where they usually rest. When one spider strays into another's ground they size
 * each other up: the stronger one displays (raised front legs) and, if needed, charges a
 * step; the weaker one backs off. Nobody gets hurt: this is a pet app, so no cannibalism.
 * Peaceful jumping spiders that meet briefly can share a friendly dance instead of fighting.
 * Pure and clock-injected; the overlay feeds it every spider and applies the outcome.
 */
export interface TerritorySpider {
  id: string;
  x: number;
  y: number;
  /** Centre of its ground: its web's hub, or where it usually rests. */
  homeX: number;
  homeY: number;
  /** Growth scale (bigger spiders win more). */
  scale: number;
  level: number;
  boldness: number;
  /** Mothers defend an egg sac fiercely. */
  guardingEgg: boolean;
  /** Radius of its own intact web, or 0. */
  webRadius: number;
  /** False while busy (eating, molting, weaving, riding...): it neither starts nor joins a clash. */
  available: boolean;
  /** Optional species id so peaceful jumping spiders can share a friendly greeting. */
  species?: 'jumping' | 'wolf' | 'black_widow';
}

export interface FriendlyMeeting {
  aId: string;
  bId: string;
}

/**
 * Peaceful jumping spiders passing each other away from webs/eggs do a short greeting
 * dance instead of squaring up. Uses the same cooldown map so meets never spam.
 */
export function findFriendlyGreeting(
  spiders: readonly TerritorySpider[],
  lastMeet: Map<string, number>,
  nowSec: number,
): FriendlyMeeting | null {
  for (let i = 0; i < spiders.length; i++) {
    const a = spiders[i];
    if (!a.available || a.species !== 'jumping' || a.guardingEgg || a.webRadius > 0) continue;
    for (let j = i + 1; j < spiders.length; j++) {
      const b = spiders[j];
      if (!b.available || b.species !== 'jumping' || b.guardingEgg || b.webRadius > 0) continue;
      if (Math.abs(a.scale - b.scale) > 0.35) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) > 95) continue;
      const key = `greet|${a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`}`;
      if (nowSec - (lastMeet.get(key) ?? -Infinity) < CLASH_COOLDOWN_SEC * 2) continue;
      lastMeet.set(key, nowSec);
      return { aId: a.id, bId: b.id };
    }
  }
  return null;
}

export interface Clash {
  winnerId: string;
  loserId: string;
}

/** How long the same two spiders leave each other alone after a clash. */
export const CLASH_COOLDOWN_SEC = 25;
/** Spiders only square up when this close to each other. */
const ENGAGE_DISTANCE = 170;

/** Size of a spider's ground in px: larger for big, bold spiders and for web owners. */
export function territoryRadius(s: TerritorySpider): number {
  const personal = 110 * s.scale * (0.8 + 0.4 * clamp01(s.boldness));
  return Math.max(personal, s.webRadius > 0 ? s.webRadius + 60 : 0);
}

/** Fighting spirit: size, age and boldness, with a home advantage and a mother's fury. */
export function clashStrength(s: TerritorySpider, onOwnGround: boolean): number {
  let v = s.scale * (1 + Math.min(20, Math.max(1, s.level)) * 0.04) * (0.7 + 0.6 * clamp01(s.boldness));
  if (onOwnGround) v *= 1.35;
  if (s.guardingEgg) v *= 1.5;
  return v;
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5;
}

function inside(s: TerritorySpider, owner: TerritorySpider): boolean {
  return Math.hypot(s.x - owner.homeX, s.y - owner.homeY) < territoryRadius(owner);
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Pairs that clash right now. A pair clashes when both are available, close, one stands
 * on the other's ground, and they have not clashed within the cooldown. Each spider takes
 * part in at most one clash per call. Records the clash time in `lastClash`.
 */
export function findClashes(
  spiders: readonly TerritorySpider[],
  lastClash: Map<string, number>,
  nowSec: number,
): Clash[] {
  const clashes: Clash[] = [];
  const busy = new Set<string>();
  for (let i = 0; i < spiders.length; i++) {
    const a = spiders[i];
    if (!a.available || busy.has(a.id)) continue;
    for (let j = i + 1; j < spiders.length; j++) {
      const b = spiders[j];
      if (!b.available || busy.has(b.id) || busy.has(a.id)) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) > ENGAGE_DISTANCE) continue;
      const aIntrudes = inside(a, b);
      const bIntrudes = inside(b, a);
      if (!aIntrudes && !bIntrudes) continue;
      const key = pairKey(a.id, b.id);
      if (nowSec - (lastClash.get(key) ?? -Infinity) < CLASH_COOLDOWN_SEC) continue;

      // Home advantage goes to whoever is standing on its own ground.
      const aStrength = clashStrength(a, inside(a, a) && bIntrudes);
      const bStrength = clashStrength(b, inside(b, b) && aIntrudes);
      // Ties go to the resident (the one being intruded on).
      const aWins = aStrength > bStrength || (aStrength === bStrength && bIntrudes);
      clashes.push(aWins ? { winnerId: a.id, loserId: b.id } : { winnerId: b.id, loserId: a.id });
      lastClash.set(key, nowSec);
      busy.add(a.id);
      busy.add(b.id);
    }
  }
  return clashes;
}
