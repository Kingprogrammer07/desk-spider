import type { PlayZone } from '../shared/types';

/** Active play boundary in +Y-up overlay world pixels. */
export interface PlayBounds {
  left: number;
  right: number;
  bottom: number;
  top: number;
  w: number;
  h: number;
  custom: boolean;
}

/** Mirrors MIN_PLAY_ZONE_NORM in settings.rs. */
const MIN_ZONE_NORM = 0.05;
/** Smallest box the overlay accepts while drawing, in px. */
export const MIN_ZONE_W_PX = 140;
export const MIN_ZONE_H_PX = 120;

export function resolvePlayBounds(
  zone: PlayZone | null | undefined,
  screenW: number,
  screenH: number,
): PlayBounds {
  const sw = Math.max(320, screenW);
  const sh = Math.max(240, screenH);
  if (
    !zone ||
    !Number.isFinite(zone.xNorm) ||
    !Number.isFinite(zone.yNorm) ||
    !Number.isFinite(zone.wNorm) ||
    !Number.isFinite(zone.hNorm)
  ) {
    return { left: 0, right: sw, bottom: 0, top: sh, w: sw, h: sh, custom: false };
  }
  // Same rule as sanitize_play_zone (settings.rs): keep a drawn box as drawn.
  const xNorm = Math.max(0, Math.min(1 - MIN_ZONE_NORM, zone.xNorm));
  const yNorm = Math.max(0, Math.min(1 - MIN_ZONE_NORM, zone.yNorm));
  const wNorm = Math.max(MIN_ZONE_NORM, Math.min(1 - xNorm, zone.wNorm));
  const hNorm = Math.max(MIN_ZONE_NORM, Math.min(1 - yNorm, zone.hNorm));
  const left = xNorm * sw;
  const bottom = yNorm * sh;
  const right = Math.min(sw, left + Math.max(MIN_ZONE_W_PX, wNorm * sw));
  const top = Math.min(sh, bottom + Math.max(MIN_ZONE_H_PX, hNorm * sh));
  return {
    left,
    right,
    bottom,
    top,
    w: right - left,
    h: top - bottom,
    custom: true,
  };
}

export function pointInBounds(x: number, y: number, b: PlayBounds, pad = 0): boolean {
  return x >= b.left + pad && x <= b.right - pad && y >= b.bottom + pad && y <= b.top - pad;
}

export function clampPointToBounds(x: number, y: number, b: PlayBounds, margin = 0): { x: number; y: number } {
  const mx = Math.min(margin, b.w * 0.45);
  const my = Math.min(margin, b.h * 0.45);
  return {
    x: Math.max(b.left + mx, Math.min(b.right - mx, x)),
    y: Math.max(b.bottom + my, Math.min(b.top - my, y)),
  };
}
