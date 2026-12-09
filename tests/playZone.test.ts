import { describe, expect, it } from 'vitest';
import { clampPointToBounds, pointInBounds, resolvePlayBounds } from '../src/engine/playZone';

describe('play zone bounds', () => {
  it('keeps a small drawn box exactly as drawn', () => {
    // 200x150 px drawn at (500, 400) on a 1707x960 screen.
    const b = resolvePlayBounds({ xNorm: 500 / 1707, yNorm: 400 / 960, wNorm: 200 / 1707, hNorm: 150 / 960 }, 1707, 960);
    expect(b.left).toBeCloseTo(500, 6);
    expect(b.w).toBeCloseTo(200, 6);
    expect(b.h).toBeCloseTo(150, 6);
    expect(b.custom).toBe(true);
  });

  it('keeps a box at the right edge where it was drawn', () => {
    const b = resolvePlayBounds({ xNorm: 0.9, yNorm: 0.1, wNorm: 0.1, hNorm: 0.3 }, 1707, 960);
    expect(b.right).toBeCloseTo(1707, 6);
    expect(b.left).toBeCloseTo(0.9 * 1707, 6);
  });

  it('means the whole screen without a zone', () => {
    const b = resolvePlayBounds(null, 1707, 960);
    expect([b.left, b.bottom, b.right, b.top, b.custom]).toEqual([0, 0, 1707, 960, false]);
    expect(pointInBounds(10, 10, b)).toBe(true);
    expect(clampPointToBounds(-50, 2000, b, 0)).toEqual({ x: 0, y: 960 });
  });
});
