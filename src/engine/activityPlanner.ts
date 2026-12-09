import type { LifeStage, Personality } from '../shared/types';

/**
 * Utility-AI for a spider's free time. Every option gets a score from its needs
 * (hunger, energy, loneliness), its character, the time of day and what the user
 * is doing; one option is then drawn with probability proportional to its score.
 * Pure and deterministic given `rand`, so it is fully unit-testable.
 */
export type Activity =
  | 'sleep'
  | 'guard_egg'
  | 'perch_by_user'
  | 'climb_window'
  | 'peek_behind'
  | 'weave_web'
  | 'go_to_web'
  | 'wait_at_hub'
  | 'build_home'
  | 'go_home'
  | 'rest_at_home'
  | 'watch_user'
  | 'curious_wave'
  | 'gift_user'
  | 'follow_mother'
  | 'zoomies'
  | 'groom'
  | 'rest'
  | 'retreat_to_edge'
  | 'wander';

export interface PlannerContext {
  stage: LifeStage;
  /** 0-100 "fullness" stat from the backend (100 = well fed). */
  hunger: number;
  affection: number;
  trust: number;
  energy: number;
  traits: Personality;
  /** Species' love of silk, 0-1. */
  webAffinity: number;
  /** Local hour 0-23. */
  hour: number;
  /** 0 = user idle, 1 = user deep in focused typing/clicking. */
  userFocus: number;
  /** Seconds since any keyboard/mouse activity. */
  userIdleSec: number;
  distToCursor: number;
  hasEggToGuard: boolean;
  ledgeNearby: boolean;
  peekSpotNearby: boolean;
  /** Could start a new web now (stage, settings, cap, no own web). */
  canWeave: boolean;
  /** Distance to its own web's hub, or null when it has no intact web. */
  distToOwnHub: number | null;
  /** 0-1, how soon the spider's belly wants food (1 - in-memory fullness). */
  peckish: number;
  /** True when the spider is comfortably full and has no urge to forage. */
  sated?: boolean;
  /** Distance to claimed permanent home retreat, or null if none built yet. */
  distToHome?: number | null;
  /** True when this spider should build/claim a home retreat. */
  needsHome?: boolean;
  /** True when a trusting spider can offer a small silk-dew gift right now. */
  canGift?: boolean;
  /** Distance to mother spider (spiderlings with living mother only). */
  distToMother?: number | null;
}

export interface ScoredActivity {
  activity: Activity;
  score: number;
}

/** Above this the user is treated as concentrating: the spider keeps out of the way. */
export const FOCUS_THRESHOLD = 0.5;

/** Maps a trait in [0, 1] to a multiplier around 1 (0.5 -> 1, 0 -> 1 - spread, 1 -> 1 + spread). */
export function traitScale(trait: number, spread: number): number {
  return 1 + (trait - 0.5) * 2 * spread;
}

/** Orb weavers build mostly at dusk and through the night. */
export function isWeavingHour(hour: number): boolean {
  return hour >= 18 || hour < 7;
}

/** Spiders keep the user's hours: drowsy late at night. */
export function isNightHour(hour: number): boolean {
  return hour >= 23 || hour < 6;
}

export function scoreActivities(c: PlannerContext): ScoredActivity[] {
  const t = c.traits;
  const focused = c.userFocus >= FOCUS_THRESHOLD;
  const userAway = c.userIdleSec > 30;
  const sated = c.sated ?? false;
  const homeDist = c.distToHome ?? null;
  const nearHome = homeDist !== null && homeDist <= 38;
  const awayFromHome = homeDist !== null && homeDist > 38;
  const motherDist = c.distToMother ?? null;

  const scores: Record<Activity, number> = {
    sleep:
      (Math.max(0, (28 - c.hunger) / 28) * 1.2 +
        Math.max(0, (25 - c.affection) / 25) * 1.2 +
        (isNightHour(c.hour) ? 0.7 : 0) +
        (c.energy < 30 ? 0.4 : 0) +
        (sated && (nearHome || c.distToOwnHub !== null) ? 0.16 : 0)) *
      traitScale(t.laziness, 0.5),
    guard_egg: c.hasEggToGuard ? 0.55 : 0,
    perch_by_user:
      c.trust >= 45 && c.distToCursor < 560 && !focused
        ? 0.22 * (1 + (100 - c.affection) / 100) * (userAway ? 0.5 : 1)
        : 0,
    climb_window: c.ledgeNearby && !focused ? 0.28 * traitScale(t.curiosity, 0.5) : 0,
    peek_behind: c.peekSpotNearby ? 0.22 * traitScale(t.curiosity, 0.3) * traitScale(t.boldness, -0.4) : 0,
    weave_web: c.canWeave
      ? Math.min(0.95, 0.72 * c.webAffinity * (0.35 + c.peckish) * (isWeavingHour(c.hour) ? 1.45 : 0.75))
      : 0,
    // A web builder lives in her web: she goes back to it and waits at the hub for prey,
    // instead of building it and then wandering off.
    go_to_web: c.distToOwnHub !== null && c.distToOwnHub > 30 ? 1.3 * c.webAffinity + 0.1 + (focused ? 0.4 : 0) : 0,
    wait_at_hub: c.distToOwnHub !== null && c.distToOwnHub <= 30 ? 1.8 * c.webAffinity + 0.3 : 0,
    build_home: c.needsHome && !focused ? 0.65 * (sated ? 1.4 : 0.8) : 0,
    go_home: awayFromHome ? (sated ? 0.46 : 0.18) + (focused ? 0.55 : 0) : 0,
    rest_at_home: nearHome ? (sated ? 0.72 : 0.32) + (focused ? 0.65 : 0) : 0,
    watch_user: c.distToCursor < 380 && !focused ? 0.3 * traitScale(t.curiosity, 0.6) : 0,
    curious_wave:
      !focused && c.trust >= 30 && c.distToCursor > 90 && c.distToCursor < 290 && !userAway
        ? 0.28 * traitScale(t.curiosity, 0.5) * traitScale(t.playfulness, 0.3)
        : 0,
    gift_user:
      c.canGift && !focused && c.trust >= 50 && sated && !userAway && c.distToCursor < 720
        ? 0.34 * traitScale(t.playfulness, 0.4)
        : 0,
    follow_mother:
      motherDist !== null && motherDist > 110 && !focused ? 0.42 * traitScale(t.curiosity, 0.2) : 0,
    zoomies: !focused ? Math.max(0, t.playfulness - 0.5) * 0.3 : 0,
    groom: 0.15 + (sated ? 0.18 : 0),
    rest: 0.25 * traitScale(t.laziness, 0.6) + c.userFocus * 0.4 + (sated ? 0.2 : 0),
    // While the user concentrates, a spider without a web or home settles at the nearest screen edge.
    retreat_to_edge: focused && c.distToOwnHub === null && homeDist === null ? 0.9 * c.userFocus : 0,
    wander:
      0.42 *
      traitScale(t.laziness, -0.5) *
      (sated ? 0.55 : 1) *
      (1 - 0.95 * c.userFocus) *
      // A weaver with a web of her own seldom leaves it.
      (c.distToOwnHub !== null ? 1 - 0.75 * c.webAffinity : 1),
  };
  return (Object.keys(scores) as Activity[])
    .map((activity) => ({ activity, score: Number.isFinite(scores[activity]) ? Math.max(0, scores[activity]) : 0 }))
    .filter((s) => s.score > 0);
}

/** Draws one activity with probability proportional to its score; `rand` returns [0, 1). */
export function pickActivity(scored: readonly ScoredActivity[], rand: () => number): Activity {
  const total = scored.reduce((sum, s) => sum + s.score, 0);
  if (total <= 0) return 'wander';
  let roll = rand() * total;
  for (const s of scored) {
    roll -= s.score;
    if (roll < 0) return s.activity;
  }
  return scored[scored.length - 1].activity;
}
