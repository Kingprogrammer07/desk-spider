import { describe, expect, it } from 'vitest';
import { WebSystem } from '../src/engine/webPhysics';

describe('Verlet Silk Web Physics', () => {
  it('stays rock-solid without self-tearing at rest or after plucking', () => {
    const sys = new WebSystem(4);
    const web = sys.spawnCornerOrSpanWeb(
      [
        { x: 0, y: 900, windowId: 7, winOffsetX: 0, winOffsetY: 500 },
        { x: 200, y: 900, windowId: 7, winOffsetX: 200, winOffsetY: 500 },
        { x: 0, y: 700, windowId: 7, winOffsetX: 0, winOffsetY: 300 },
      ],
      4,
    )!;
    const initialCount = sys.getActiveStrandCount();
    expect(initialCount).toBeGreaterThan(10);

    const win = { id: 7, left: 0, right: 600, top: 900, bottom: 400, w: 600, h: 500, isForeground: true, zIndex: 0 };
    sys.pluckAt(web.centerX, web.centerY, 1.0, 120);
    for (let i = 0; i < 120; i++) {
      sys.step(0.016, [win]);
    }
    expect(sys.getActiveStrandCount()).toBe(initialCount);
  });

  it('stays finite under huge dt spikes and rapid window teleports', () => {
    const sys = new WebSystem(4);
    const web = sys.spawnCornerOrSpanWeb(
      [
        { x: 0, y: 900, windowId: 7, winOffsetX: 0, winOffsetY: 500 },
        { x: 200, y: 900, windowId: 7, winOffsetX: 200, winOffsetY: 500 },
        { x: 0, y: 700, windowId: 7, winOffsetX: 0, winOffsetY: 300 },
      ],
      4,
    )!;

    const movedWin = { id: 7, left: 900, right: 1500, top: 600, bottom: 100, w: 600, h: 500, isForeground: true, zIndex: 0 };
    sys.step(1.2, [movedWin]);
    sys.step(0.016, [movedWin]);

    for (const n of web.nodes) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
      expect(Number.isFinite(n.z)).toBe(true);
    }
  });

  it('snaps over-stretched strands when pinned window drags across screen', () => {
    const sys = new WebSystem(3);
    const web = sys.spawnCornerOrSpanWeb(
      [
        { x: 0, y: 300 },
        { x: 180, y: 300, windowId: 99, winOffsetX: 180, winOffsetY: 300 },
        { x: 0, y: 120 },
      ],
      3,
    )!;
    const before = sys.getActiveStrandCount();
    const yankedWin = { id: 99, left: 2500, right: 2900, top: 300, bottom: 0, w: 400, h: 300, isForeground: true, zIndex: 0 };
    for (let i = 0; i < 6; i++) {
      sys.step(0.016, [yankedWin]);
    }
    expect(sys.getActiveStrandCount()).toBeLessThan(before);
    expect(web.strands.some((s) => s.broken)).toBe(true);
  });

  it('builds progressively strand by strand and decays pluck vibrations', () => {
    const sys = new WebSystem(3);
    const web = sys.beginProgressiveWeb(
      [
        { x: 0, y: 200 },
        { x: 200, y: 200 },
        { x: 100, y: 0 },
      ],
      3,
    )!;
    expect(sys.getActiveStrandCount()).toBe(0);
    sys.layRadialSpoke(web, 0);
    expect(sys.getActiveStrandCount()).toBeGreaterThan(0);
    sys.layRadialSpoke(web, 1);
    sys.layRadialSpoke(web, 2);
    sys.laySpiralSegment(web, 0, 0);

    sys.pluckAt(web.centerX, web.centerY, 1.0, 140);
    const maxVibAfterPluck = Math.max(...web.nodes.map((n) => n.vibration));
    expect(maxVibAfterPluck).toBeGreaterThan(0.2);

    for (let i = 0; i < 90; i++) {
      sys.step(0.016);
    }
    const maxVibAfterDecay = Math.max(...web.nodes.map((n) => n.vibration));
    expect(maxVibAfterDecay).toBeLessThan(0.05);
  });
});
