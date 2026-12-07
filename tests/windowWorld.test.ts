import { describe, expect, it } from 'vitest';
import { WindowWorld } from '../src/engine/windowWorld';

describe('WindowWorld coordinate mapping, ledges & peeking', () => {
  it('converts Win32 top-down windows to +Y-up world coordinates and finds ledges', () => {
    const world = new WindowWorld();
    world.sync(
      [
        {
          id: 101,
          x: 200,
          y: 100,
          w: 600,
          h: 400,
          isForeground: true,
          zIndex: 0,
        },
      ],
      1707,
      960,
    );

    expect(world.windows[0].top).toBe(860);
    expect(world.windows[0].bottom).toBe(460);

    const ledge = world.findNearestLedge(450, 840, 120);
    expect(ledge).not.toBeNull();
    expect(ledge?.kind).toBe('top');
    expect(ledge?.windowId).toBe(101);
  });

  it('skips ledges occluded by higher z-order foreground windows', () => {
    const world = new WindowWorld();
    world.sync(
      [
        {
          id: 1,
          x: 100,
          y: 100,
          w: 900,
          h: 700,
          isForeground: true,
          zIndex: 0,
        },
        {
          id: 2,
          x: 200,
          y: 200,
          w: 300,
          h: 250,
          isForeground: false,
          zIndex: 1,
        },
      ],
      1707,
      960,
    );

    // Window 2 is completely covered by Window 1 (zIndex 0)
    expect(world.isCoveredByHigherWindow(350, 760, 1)).toBe(true);
    const peek = world.findPeekSpot(990, 500, 200);
    expect(peek?.windowId).toBe(1);
  });
});
