import type { WorldWindow } from './windowWorld';

/** Axis-aligned rectangle in the +Y-up overlay world frame. */
export interface Rect {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/** Keep this far from the window the user is typing in. */
const ZONE_MARGIN = 30;
/** A window covering more of the screen than this leaves nowhere to go: no zone then. */
const MAX_ZONE_SHARE = 0.85;

/**
 * The area spiders keep out of while the user types: the foreground window (where the
 * keyboard input goes), padded. Only the window's position is used, never its content.
 */
export function focusZone(windows: readonly WorldWindow[], screenW: number, screenH: number): Rect | null {
  const fg = windows.find((w) => w.isForeground);
  if (!fg) return null;
  const left = Math.max(0, fg.left - ZONE_MARGIN);
  const right = Math.min(screenW, fg.right + ZONE_MARGIN);
  const bottom = Math.max(0, fg.bottom - ZONE_MARGIN);
  const top = Math.min(screenH, fg.top + ZONE_MARGIN);
  if (right <= left || top <= bottom) return null;
  if ((right - left) * (top - bottom) > screenW * screenH * MAX_ZONE_SHARE) return null;
  return { left, right, bottom, top };
}

export function insideRect(p: { x: number; y: number }, r: Rect): boolean {
  return p.x > r.left && p.x < r.right && p.y > r.bottom && p.y < r.top;
}

/** Closest on-screen point just outside `r`, `inset` px from the screen border. */
export function nearestExit(
  p: { x: number; y: number },
  r: Rect,
  screenW: number,
  screenH: number,
  inset = 40,
): { x: number; y: number } | null {
  const clampX = (x: number) => Math.max(inset, Math.min(screenW - inset, x));
  const clampY = (y: number) => Math.max(inset, Math.min(screenH - inset, y));
  const step = 24;
  const candidates = [
    { x: r.left - step, y: clampY(p.y) },
    { x: r.right + step, y: clampY(p.y) },
    { x: clampX(p.x), y: r.bottom - step },
    { x: clampX(p.x), y: r.top + step },
  ].filter((c) => c.x >= inset && c.x <= screenW - inset && c.y >= inset && c.y <= screenH - inset);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
  return candidates[0];
}
