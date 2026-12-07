/**
 * Pure cursor-interaction rules shared by the overlay loop and the spider brain.
 * All coordinates are in the +Y-up overlay world frame (see AGENTS.md §4).
 */

/** Cursor speeds at or below this (px/s) count as a calm, gentle approach. */
export const CALM_CURSOR_SPEED = 160;

/** A swipe must be at least this fast (px/s) to tear silk, so ordinary pointing never breaks webs. */
export const WEB_CUT_MIN_SPEED = 1100;

/** Hover-petting: a cursor drifting this close, between these speeds, strokes the spider. */
export const HOVER_PET_RADIUS = 42;
export const HOVER_PET_MIN_SPEED = 8;

/** Longer per-frame jumps are teleports (monitor hops, resumed telemetry), never swipes. */
export const WEB_CUT_MAX_SEGMENT = 420;

/** Silk within this many px of the swipe path snaps. */
export const WEB_CUT_RADIUS = 9;

export const TOOLTIP_SHOW_RADIUS = 170;
/** Larger than the show radius so the card does not flicker at the boundary. */
export const TOOLTIP_HIDE_RADIUS = 200;

const MIN_FLEE_RADIUS = 50;
const MAX_FLEE_RADIUS = 150;
const SCREEN_MARGIN = 48;

export interface Point2 {
  x: number;
  y: number;
}

export interface Segment2 {
  from: Point2;
  to: Point2;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * How close a hurried cursor may come before the spider runs.
 * Wild spiders (trust 0) keep 150 px; fully bonded ones (trust >= 84) tolerate 50 px.
 */
export function cursorFleeRadius(trust: number, boldness = 0.5): number {
  const safeTrust = Number.isFinite(trust) ? clamp(trust, 0, 100) : 0;
  const safeBold = Number.isFinite(boldness) ? clamp(boldness, 0, 1) : 0.5;
  // Personality scales the trust radius: a timid spider (0) keeps 1.25x, a bold one (1) 0.75x.
  return clamp(MAX_FLEE_RADIUS - safeTrust * 1.2, MIN_FLEE_RADIUS, MAX_FLEE_RADIUS) * (1.25 - 0.5 * safeBold);
}

/** A cursor is a threat when it is inside the flee radius and not moving calmly. */
export function isCursorThreatening(
  distToCursor: number,
  cursorSpeed: number,
  trust: number,
  boldness = 0.5,
): boolean {
  return distToCursor < cursorFleeRadius(trust, boldness) && cursorSpeed > CALM_CURSOR_SPEED;
}

/**
 * Picks an escape point `distance` px away from the cursor that stays on screen.
 * When the straight "away" line is blocked by a screen edge (spider cornered),
 * it tries side angles and keeps the candidate that ends furthest from the cursor.
 */
export function computeFleeTarget(
  pos: Point2,
  cursor: Point2,
  screenW: number,
  screenH: number,
  distance = 260,
): Point2 {
  const dx = pos.x - cursor.x;
  const dy = pos.y - cursor.y;
  // Cursor exactly on the spider: any direction is "away"; pick a stable one.
  const away = Math.hypot(dx, dy) > 1e-3 ? Math.atan2(dy, dx) : 0;
  const maxX = Math.max(SCREEN_MARGIN, screenW - SCREEN_MARGIN);
  const maxY = Math.max(SCREEN_MARGIN, screenH - SCREEN_MARGIN);

  let best: Point2 = { x: clamp(pos.x, SCREEN_MARGIN, maxX), y: clamp(pos.y, SCREEN_MARGIN, maxY) };
  let bestDist = -1;
  for (const offset of [0, Math.PI / 3, -Math.PI / 3, Math.PI * 0.55, -Math.PI * 0.55]) {
    const a = away + offset;
    const candidate = {
      x: clamp(pos.x + Math.cos(a) * distance, SCREEN_MARGIN, maxX),
      y: clamp(pos.y + Math.sin(a) * distance, SCREEN_MARGIN, maxY),
    };
    const d = Math.hypot(candidate.x - cursor.x, candidate.y - cursor.y);
    // Straight-away wins unless an edge clamps it well short of the intended distance.
    if (offset === 0 && d >= distance * 0.8) return candidate;
    // A point the spider is already standing on is no escape (cornered against an edge).
    if (Math.hypot(candidate.x - pos.x, candidate.y - pos.y) < 40) continue;
    if (d > bestDist) {
      bestDist = d;
      best = candidate;
    }
  }
  return best;
}

/**
 * Turns successive cursor samples into swipe segments fast enough to cut silk.
 * Returns null for calm movement, the first sample, and teleport-sized jumps.
 */
export class CursorSwipeTracker {
  private last: Point2 | null = null;

  update(x: number, y: number, speed: number, enabled: boolean): Segment2 | null {
    const prev = this.last;
    this.last = { x, y };
    if (!enabled || !prev || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    const len = Math.hypot(x - prev.x, y - prev.y);
    if (len < 1 || len > WEB_CUT_MAX_SEGMENT || speed < WEB_CUT_MIN_SPEED) return null;
    return { from: prev, to: { x, y } };
  }

  reset(): void {
    this.last = null;
  }
}

export interface TooltipCandidate extends Point2 {
  id: string;
}

/**
 * Chooses which spider's card to show: the nearest one inside the show radius.
 * The currently shown spider keeps its card until it leaves the (larger) hide radius,
 * unless another spider is clearly nearer.
 */
export function pickTooltipTarget<T extends TooltipCandidate>(
  cursor: Point2,
  candidates: readonly T[],
  currentId: string | null,
): T | null {
  let nearest: T | null = null;
  let nearestDist = Infinity;
  let current: T | null = null;
  let currentDist = Infinity;
  for (const c of candidates) {
    const d = Math.hypot(c.x - cursor.x, c.y - cursor.y);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = c;
    }
    if (c.id === currentId) {
      current = c;
      currentDist = d;
    }
  }
  if (current && currentDist < TOOLTIP_HIDE_RADIUS && !(nearest !== current && nearestDist < TOOLTIP_SHOW_RADIUS * 0.6)) {
    return current;
  }
  return nearest && nearestDist < TOOLTIP_SHOW_RADIUS ? nearest : null;
}
