import { describe, expect, it } from 'vitest';
import { ACTIVE_FPS, CALM_FPS, FramePacer } from '../src/shared/framePacing';

/** Frames that run during one second of vsync callbacks at `hz`, asking for `fps`. */
function framesPerSecond(hz: number, fps: number): number {
  const pacer = new FramePacer();
  let frames = 0;
  for (let i = 0; i < hz * 5; i++) if (pacer.tick((i * 1000) / hz, fps) !== null) frames++;
  return frames / 5;
}

describe('frame pacing', () => {
  it('keeps 60 fps on 60, 144 and 240 Hz screens', () => {
    for (const hz of [60, 144, 165, 240]) {
      const fps = framesPerSecond(hz, ACTIVE_FPS);
      expect(fps).toBeGreaterThanOrEqual(58);
      expect(fps).toBeLessThanOrEqual(61);
    }
  });

  it('halves to 30 fps when calm', () => {
    for (const hz of [60, 240]) expect(Math.round(framesPerSecond(hz, CALM_FPS))).toBe(30);
  });

  it('time steps add up to real time on any refresh rate', () => {
    for (const hz of [60, 144, 165, 240]) {
      const pacer = new FramePacer();
      let sum = 0;
      let last = 0;
      for (let i = 0; i <= hz * 3; i++) {
        const now = (i * 1000) / hz;
        const step = pacer.tick(now, ACTIVE_FPS);
        if (step !== null && i > 0) {
          sum += step;
          last = now;
        }
      }
      expect(sum).toBeCloseTo(last / 1000, 6);
    }
  });

  it('reports the real time step and recovers from a stall', () => {
    const pacer = new FramePacer();
    pacer.tick(0, 60);
    expect(pacer.tick(5, 60)).toBeNull();
    expect(pacer.tick(16.7, 60)).toBeCloseTo(0.0167, 3);
    expect(pacer.tick(2000, 60)).toBeCloseTo(1.983, 2);
    expect(pacer.tick(2010, 60)).toBeNull();
    expect(pacer.tick(2017, 60)).not.toBeNull();
  });
});
