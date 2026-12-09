import { type PlayBounds, pointInBounds, resolvePlayBounds } from './playZone';
import type { SilkWeb, WebAnchorInput } from './webPhysics';
import type { WorldWindow } from './windowWorld';

/**
 * Where a real orb web can hang: only between solid supports.
 *  - `screen_corner`: the two screen edges meeting at a corner.
 *  - `gap_span`: a gap between two facing parallel surfaces (window side <-> screen edge,
 *    or window <-> window), like a web strung across a doorway.
 * Open desktop space has nothing to hold silk, so it never hosts a web.
 * All coordinates are in the +Y-up overlay world frame.
 */
export type WebSiteKind = 'screen_corner' | 'gap_span';

export interface WebSite {
  kind: WebSiteKind;
  /** Ordered around the hub; consecutive anchors become the web's outer frame. */
  anchors: WebAnchorInput[];
  hubX: number;
  hubY: number;
}

const MAX_CORNER_REACH = 320;
const EDGE_INSET = 8;
const MIN_GAP = 90;
const MAX_GAP = 480;
const MIN_OVERLAP = 140;
const MAX_SPAN = 360;
/** A site whose hub sits this close to an existing web is already taken. */
export const OCCUPIED_RADIUS = 170;
const MIN_WINDOW_W = 200;
const MIN_WINDOW_H = 150;
const SCREEN_PAD = 30;

function cornerReachFor(w: number, h: number): number {
  return Math.max(96, Math.min(MAX_CORNER_REACH, Math.round(Math.min(w, h) * 0.36)));
}

interface Surface {
  /** 'v' = vertical surface at x = coord spanning y in [from, to]; 'h' = horizontal at y = coord. */
  axis: 'v' | 'h';
  coord: number;
  from: number;
  to: number;
  /** +1 when open space lies on the increasing side of `coord`. */
  facing: 1 | -1;
  win?: WorldWindow;
}

function centroid(anchors: WebAnchorInput[]): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (const a of anchors) {
    x += a.x;
    y += a.y;
  }
  return { x: x / anchors.length, y: y / anchors.length };
}

function anchorOn(surface: Surface, x: number, y: number): WebAnchorInput {
  const w = surface.win;
  if (!w) return { x, y };
  return { x, y, windowId: w.id, winOffsetX: x - w.left, winOffsetY: y - w.bottom };
}

function insideAnyWindow(
  x: number,
  y: number,
  windows: readonly WorldWindow[],
  except?: WorldWindow,
): boolean {
  return windows.some((w) => w !== except && x > w.left && x < w.right && y > w.bottom && y < w.top);
}

/**
 * Silk needs open air and a visible support: every anchor must be on screen and not
 * covered by a window (other than the window it is glued to).
 */
function anchorsClear(
  anchors: readonly WebAnchorInput[],
  screenW: number,
  screenH: number,
  windows: readonly WorldWindow[],
): boolean {
  return anchors.every((a) => {
    if (a.x < 0 || a.x > screenW || a.y < 0 || a.y > screenH) return false;
    const owner = a.windowId === undefined ? undefined : windows.find((w) => w.id === a.windowId);
    return !insideAnyWindow(a.x, a.y, windows, owner);
  });
}

function screenCornerSites(b: PlayBounds): WebSite[] {
  const reach = cornerReachFor(b.w, b.h);
  const corners: Array<[number, number, number, number]> = [
    [b.left, b.top, 1, -1],
    [b.right, b.top, -1, -1],
    [b.left, b.bottom, 1, 1],
    [b.right, b.bottom, -1, 1],
  ];
  return corners.map(([cx, cy, sx, sy]) => {
    // Every anchor sits on one of the two enclosing edges; the closing frame thread bridges the corner diagonally.
    const anchors: WebAnchorInput[] = [
      { x: cx + sx * reach, y: cy + sy * EDGE_INSET },
      { x: cx + sx * reach * 0.54, y: cy + sy * EDGE_INSET },
      { x: cx + sx * EDGE_INSET, y: cy + sy * EDGE_INSET },
      { x: cx + sx * EDGE_INSET, y: cy + sy * reach * 0.54 },
      { x: cx + sx * EDGE_INSET, y: cy + sy * reach },
    ];
    const hub = centroid(anchors);
    return { kind: 'screen_corner' as const, anchors, hubX: hub.x, hubY: hub.y };
  });
}

function collectSurfaces(screenW: number, screenH: number, windows: readonly WorldWindow[]): Surface[] {
  const surfaces: Surface[] = [
    { axis: 'v', coord: 0, from: 0, to: screenH, facing: 1 },
    { axis: 'v', coord: screenW, from: 0, to: screenH, facing: -1 },
    { axis: 'h', coord: 0, from: 0, to: screenW, facing: 1 },
    { axis: 'h', coord: screenH, from: 0, to: screenW, facing: -1 },
  ];
  for (const w of windows) {
    if (w.w < MIN_WINDOW_W || w.h < MIN_WINDOW_H) continue;
    surfaces.push(
      { axis: 'v', coord: w.left, from: w.bottom, to: w.top, facing: -1, win: w },
      { axis: 'v', coord: w.right, from: w.bottom, to: w.top, facing: 1, win: w },
      { axis: 'h', coord: w.top, from: w.left, to: w.right, facing: 1, win: w },
      { axis: 'h', coord: w.bottom, from: w.left, to: w.right, facing: -1, win: w },
    );
  }
  return surfaces;
}

function gapSpanSites(screenW: number, screenH: number, windows: readonly WorldWindow[]): WebSite[] {
  const surfaces = collectSurfaces(screenW, screenH, windows);
  const sites: WebSite[] = [];
  for (const a of surfaces) {
    if (a.facing !== 1) continue;
    for (const b of surfaces) {
      if (b.facing !== -1 || b.axis !== a.axis || (!a.win && !b.win)) continue;
      if (a.win && a.win === b.win) continue;
      const gap = b.coord - a.coord;
      if (gap < MIN_GAP || gap > MAX_GAP) continue;
      // Only the on-screen part of each surface can hold silk.
      const limit = a.axis === 'v' ? screenH : screenW;
      const lo = Math.max(a.from, b.from, SCREEN_PAD);
      const hi = Math.min(a.to, b.to, limit - SCREEN_PAD);
      if (hi - lo < MIN_OVERLAP) continue;

      const span = Math.min(hi - lo, gap * 1.2, MAX_SPAN);
      const mid = (lo + hi) / 2;
      const s1 = mid - span / 2;
      const s2 = mid + span / 2;
      const ac = a.coord + 2;
      const bc = b.coord - 2;
      const midCoord = (a.coord + b.coord) / 2;
      // Something else (another window) filling the gap means there is no open air to span.
      const hubX = a.axis === 'v' ? midCoord : mid;
      const hubY = a.axis === 'v' ? mid : midCoord;
      if (insideAnyWindow(hubX, hubY, windows)) continue;

      const pt = (surface: Surface, c: number, along: number) =>
        surface.axis === 'v' ? anchorOn(surface, c, along) : anchorOn(surface, along, c);
      const anchors = [
        pt(a, ac, s1),
        pt(a, ac, mid),
        pt(a, ac, s2),
        pt(b, bc, s2),
        pt(b, bc, mid),
        pt(b, bc, s1),
      ];
      if (!anchorsClear(anchors, screenW, screenH, windows)) continue;
      sites.push({ kind: 'gap_span', anchors, hubX, hubY });
    }
  }
  return sites;
}

/** Every place inside `bounds` (default full desktop) where a web could physically hang. */
export function listWebSites(
  screenW: number,
  screenH: number,
  windows: readonly WorldWindow[],
  bounds?: PlayBounds,
): WebSite[] {
  const b = bounds ?? resolvePlayBounds(null, screenW, screenH);
  // On full desktop, drop corners hidden under windows; inside a user-drawn playpen, its 4 corners act as walls.
  const corners = b.custom
    ? screenCornerSites(b)
    : screenCornerSites(b).filter((s) => anchorsClear(s.anchors, screenW, screenH, windows));
  const spans = gapSpanSites(screenW, screenH, windows).filter(
    (s) => !b.custom || s.anchors.every((a) => pointInBounds(a.x, a.y, b)),
  );
  return [...corners, ...spans];
}

/** Hub distance under which a re-surveyed site is considered the same spot as the planned one. */
export const SAME_SITE_RADIUS = 60;

/**
 * The nearest free web site to (fromX, fromY), or null when every supported spot is
 * already taken. Screen corners are slightly preferred: they survive windows moving.
 */
export function findWebSite(
  fromX: number,
  fromY: number,
  screenW: number,
  screenH: number,
  windows: readonly WorldWindow[],
  existingWebs: readonly Pick<SilkWeb, 'centerX' | 'centerY'>[],
  bounds?: PlayBounds,
): WebSite | null {
  let best: WebSite | null = null;
  let bestScore = Infinity;
  for (const site of listWebSites(screenW, screenH, windows, bounds)) {
    const taken = existingWebs.some(
      (w) => Math.hypot(w.centerX - site.hubX, w.centerY - site.hubY) < OCCUPIED_RADIUS,
    );
    if (taken) continue;
    const score = Math.hypot(site.hubX - fromX, site.hubY - fromY) + (site.kind === 'gap_span' ? 80 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = site;
    }
  }
  return best;
}
