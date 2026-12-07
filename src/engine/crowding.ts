/**
 * Spiders walk around each other instead of over each other. While steering toward a
 * target, a spider looks along its path: another spider in the way makes it side-step
 * (both keep to their right when meeting head-on, so they pass instead of mirroring each
 * other), and one already too close pushes it gently apart. Pure: positions in, a unit
 * walking direction out.
 */
export interface Neighbor {
  x: number;
  y: number;
  /** Personal space of that spider in px (about its leg reach). */
  radius: number;
}

/** Personal space in px for a spider of growth scale `scale` (legs reach ~29 px × scale). */
export function personalRadius(scale: number): number {
  return 32 * (Number.isFinite(scale) && scale > 0 ? scale : 1);
}

/**
 * True when (tx, ty) lies inside another spider's personal space: the walker should stop
 * at the edge instead of pushing into it (and jittering there).
 */
export function targetTaken(tx: number, ty: number, radius: number, neighbors: readonly Neighbor[]): boolean {
  return neighbors.some((n) => Math.hypot(n.x - tx, n.y - ty) < radius + n.radius);
}

/** Extra gap kept between two spiders' personal spaces. */
const MARGIN = 10;
/** How far ahead (beyond touching distance) a spider starts to swerve. */
const LOOKAHEAD = 90;
const SIDESTEP_WEIGHT = 1.6;
const SEPARATION_WEIGHT = 2.2;

/**
 * Walking direction from (x, y) toward (tx, ty) that keeps clear of `neighbors`.
 * Returns the straight direction when nobody is in the way.
 */
export function avoidanceDirection(
  x: number,
  y: number,
  radius: number,
  tx: number,
  ty: number,
  neighbors: readonly Neighbor[],
): { x: number; y: number } {
  const toTarget = Math.hypot(tx - x, ty - y);
  if (toTarget < 1e-6) return { x: 0, y: 0 };
  const dx = (tx - x) / toTarget;
  const dy = (ty - y) / toTarget;
  // Right-hand side of the walking direction in the +Y-up overlay world.
  const rx = dy;
  const ry = -dx;
  let sx = dx;
  let sy = dy;

  for (const n of neighbors) {
    const ox = n.x - x;
    const oy = n.y - y;
    const d = Math.hypot(ox, oy);
    const touch = radius + n.radius + MARGIN;
    if (d > touch + LOOKAHEAD) continue;

    if (d < touch) {
      // Too close already: step apart (straight sideways if exactly on top of each other).
      const away = d > 1e-6 ? { x: -ox / d, y: -oy / d } : { x: rx, y: ry };
      const w = SEPARATION_WEIGHT * (1 - d / touch);
      sx += away.x * w;
      sy += away.y * w;
    }

    const ahead = ox * dx + oy * dy;
    const lateral = ox * rx + oy * ry; // > 0: the other spider is on our right
    // In the way: in front of us, before the target, and closer to our line than touching.
    if (ahead > 0 && ahead < toTarget + touch && Math.abs(lateral) < touch) {
      const side = lateral > 0 ? -1 : 1; // pass on the side it is not on; head-on: keep right
      const nearness = 1 - Math.min(1, Math.max(0, (ahead - touch) / LOOKAHEAD));
      const w = SIDESTEP_WEIGHT * (1 - Math.abs(lateral) / touch) * nearness;
      sx += rx * side * w;
      sy += ry * side * w;
    }
  }

  const len = Math.hypot(sx, sy);
  // Pushes that cancel the goal exactly would stall the spider: fall back to sidestepping.
  if (len < 1e-6) return { x: rx, y: ry };
  return { x: sx / len, y: sy / len };
}
