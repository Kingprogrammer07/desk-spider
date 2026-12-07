import { describe, expect, it } from 'vitest';
import { focusZone, insideRect, nearestExit } from '../src/engine/focusZone';
import type { WorldWindow } from '../src/engine/windowWorld';

function win(left: number, bottom: number, w: number, h: number, fg: boolean): WorldWindow {
  return { id: left, left, right: left + w, bottom, top: bottom + h, w, h, isForeground: fg, zIndex: 0 };
}

describe('focus zone (the window the user types in)', () => {
  it('is the padded foreground window', () => {
    const z = focusZone([win(100, 100, 600, 400, false), win(800, 200, 500, 500, true)], 1707, 960)!;
    expect(z).toEqual({ left: 770, right: 1330, bottom: 170, top: 730 });
  });

  it('is absent without a foreground window or when it fills the screen', () => {
    expect(focusZone([win(100, 100, 600, 400, false)], 1707, 960)).toBeNull();
    expect(focusZone([win(-8, -8, 1723, 976, true)], 1707, 960)).toBeNull();
  });

  it('finds the nearest on-screen way out', () => {
    const z = { left: 770, right: 1330, bottom: 170, top: 730 };
    expect(insideRect({ x: 800, y: 400 }, z)).toBe(true);
    const exit = nearestExit({ x: 800, y: 400 }, z, 1707, 960)!;
    expect(insideRect(exit, z)).toBe(false);
    expect(exit.x).toBeLessThan(770);
  });
});
