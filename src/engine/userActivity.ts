/**
 * Turns the backend's input-impulse signal (discrete key/click events, no content) and
 * cursor speed into two numbers the spiders understand: how focused the user is and
 * how long they have been away. RAM-only, nothing is stored (AGENTS.md §3).
 */

/** Impulse above this counts as the user actively typing/clicking this frame. */
const ACTIVE_IMPULSE = 0.2;
/** Cursor faster than this (px/s) counts as activity for the idle timer. */
const ACTIVE_CURSOR_SPEED = 5;
/** Seconds of sustained input to become fully "focused", and to calm down again. */
const FOCUS_RISE_SEC = 20;
const FOCUS_FALL_SEC = 12;

export class UserActivityTracker {
  /** 0 = relaxed, 1 = deep in sustained typing/clicking. */
  focus = 0;
  /** Seconds since the last key, click or cursor movement. */
  idleSec = 0;

  update(dt: number, inputImpulse: number, cursorSpeed: number): void {
    const safeDt = Number.isFinite(dt) ? Math.min(0.25, Math.max(0, dt)) : 0;
    const typing = Number.isFinite(inputImpulse) && inputImpulse > ACTIVE_IMPULSE;
    const moving = Number.isFinite(cursorSpeed) && cursorSpeed > ACTIVE_CURSOR_SPEED;

    this.focus = typing
      ? Math.min(1, this.focus + safeDt / FOCUS_RISE_SEC)
      : Math.max(0, this.focus - safeDt / FOCUS_FALL_SEC);
    this.idleSec = typing || moving ? 0 : this.idleSec + safeDt;
  }
}
