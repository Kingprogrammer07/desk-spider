/**
 * Caps how often a render loop does work. requestAnimationFrame follows the monitor, so a
 * 144/240 Hz laptop screen would otherwise simulate and draw the spiders 4x as often as
 * needed. The pacer keeps the average at the requested fps on any refresh rate.
 */
export const ACTIVE_FPS = 60;
/** Nothing moving and nobody near: half rate is indistinguishable and halves the cost. */
export const CALM_FPS = 30;
/** Every spider asleep, no insects, webs at rest: only slow breathing moves. */
export const DORMANT_FPS = 10;
/** Paused or hidden behind a fullscreen app: only keep the loop alive. */
export const PAUSED_FPS = 4;

/** Slack for vsync jitter, so a 60 Hz screen at 60 fps never drops a frame. */
const JITTER_MS = 2;

export class FramePacer {
  /** Slot on the fps grid of the last frame that ran (decides when the next may run). */
  private gridMs: number | null = null;
  /** When the last frame actually ran (for the real time step). */
  private ranMs = 0;

  /** Seconds since the previous frame that ran, or null when this callback should be skipped. */
  tick(nowMs: number, fps: number): number | null {
    const interval = 1000 / Math.max(1, fps);
    if (this.gridMs === null) {
      this.gridMs = nowMs;
      this.ranMs = nowMs;
      return interval / 1000;
    }
    const sinceSlot = nowMs - this.gridMs;
    if (sinceSlot < interval - JITTER_MS) return null;
    // Advance on the fps grid (not to `nowMs`) so the average rate stays on target even
    // when the refresh rate is not a multiple of it; resync after a long stall.
    this.gridMs = sinceSlot > interval * 3 ? nowMs : this.gridMs + interval;
    const step = (nowMs - this.ranMs) / 1000;
    this.ranMs = nowMs;
    return step;
  }
}
