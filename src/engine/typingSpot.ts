import type { CaretRect } from '../shared/types';
import type { Rect } from './focusZone';

/**
 * The spot where the user is typing: around the text cursor (caret) of the focused app.
 * Spiders keep out of it and walk around it, so they never sit on the line being written.
 * Only the caret's rectangle is known (from the backend); never any text.
 */
export interface TypingSpot {
  /** Area a spider inside should leave (+Y-up overlay world). */
  rect: Rect;
  /** The same area as a circle, for walking around it (crowding.ts). */
  x: number;
  y: number;
  radius: number;
}

/** After this long without any input the user is not typing there any more. */
export const TYPING_IDLE_SEC = 45;
/** Text grows to the right of the caret, so the spot reaches further that way. */
const BEHIND = 140;
const AHEAD = 240;
const ABOVE_BELOW = 70;

export function typingSpot(caret: CaretRect | null | undefined, screenH: number, idleSec: number): TypingSpot | null {
  if (!caret || !(idleSec < TYPING_IDLE_SEC)) return null;
  if (![caret.x, caret.y, caret.w, caret.h].every(Number.isFinite)) return null;
  const cy = screenH - (caret.y + caret.h / 2);
  const rect: Rect = {
    left: caret.x - BEHIND,
    right: caret.x + AHEAD,
    bottom: cy - ABOVE_BELOW - caret.h / 2,
    top: cy + ABOVE_BELOW + caret.h / 2,
  };
  return {
    rect,
    x: (rect.left + rect.right) / 2,
    y: cy,
    radius: Math.hypot(rect.right - rect.left, rect.top - rect.bottom) / 2,
  };
}
