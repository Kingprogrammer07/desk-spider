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

const CORNER_REACH = 220;
const EDGE_INSET = 12;
const MIN_GAP = 90;
const MAX_GAP = 420;
const MIN_OVERLAP = 140;
const MAX_SPAN = 280;
/** A site whose hub sits this close to an existing web is already taken. */
export const OCCUPIED_RADIUS = 170;
const MIN_WINDOW_W = 200;
const MIN_WINDOW_H = 150;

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

function screenCornerSites(screenW: number, screenH: number): WebSite[] {
  const corners: Array<[number, number, number, number]> = [
    [0, screenH, 1, -1],
    [screenW, screenH, -1, -1],
    [0, 0, 1, 1],
    [screenW, 0, -1, 1],
  ];
  return corners.map(([cx, cy, sx, sy]) => {
    // Every anchor sits on one of the two edges; the closing frame thread bridges the corner diagonally.
    const anchors: WebAnchorInput[] = [
      { x: cx + sx * CORNER_REACH, y: cy + sy * EDGE_INSET },
      { x: cx + sx * CORNER_REACH * 0.5, y: cy + sy * EDGE_INSET },
      { x: cx + sx * EDGE_INSET, y: cy + sy * EDGE_INSET },
      { x: cx + sx * EDGE_INSET, y: cy + sy * CORNER_REACH * 0.5 },
      { x: cx + sx * EDGE_INSET, y: cy + sy * CORNER_REACH },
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

function insideAnyWindow(x: number, y: number, windows: readonly WorldWindow[]): boolean {
  return windows.some((w) => x > w.left && x < w.right && y > w.bottom && y < w.top);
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
      const lo = Math.max(a.from, b.from);
      const hi = Math.min(a.to, b.to);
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
      sites.push({ kind: 'gap_span', anchors, hubX, hubY });
    }
  }
  return sites;
}

/** Every place on the current desktop where a web could physically hang. */
export function listWebSites(screenW: number, screenH: number, windows: readonly WorldWindow[]): WebSite[] {
  return [...screenCornerSites(screenW, screenH), ...gapSpanSites(screenW, screenH, windows)];
}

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
): WebSite | null {
  let best: WebSite | null = null;
  let bestScore = Infinity;
  for (const site of listWebSites(screenW, screenH, windows)) {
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
