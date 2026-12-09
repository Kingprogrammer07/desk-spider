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

  it('snaps only the strands a cursor swipe passes through', () => {
    const sys = new WebSystem(3);
    const web = sys.spawnCornerOrSpanWeb(
      [
        { x: 100, y: 500 },
        { x: 500, y: 500 },
        { x: 300, y: 150 },
      ],
      4,
    )!;
    const before = sys.getActiveStrandCount();
    const cx = web.centerX;
    const cy = web.centerY;

    const broken = sys.cutAlongSegment(cx - 400, cy + 2, cx + 400, cy + 2, 9);
    expect(broken).toBeGreaterThan(0);
    expect(sys.getActiveStrandCount()).toBe(before - broken);
    expect(sys.getActiveStrandCount()).toBeGreaterThan(0);
    // Every snapped strand spans the cut line; strands wholly above or below it survive.
    for (const s of web.strands) {
      const ya = web.nodes[s.a].y;
      const yb = web.nodes[s.b].y;
      const wholeSide = (ya > cy + 12 && yb > cy + 12) || (ya < cy - 8 && yb < cy - 8);
      if (wholeSide) expect(s.broken).toBe(false);
    }
    expect(Math.max(...web.nodes.map((n) => n.vibration))).toBeGreaterThan(0.2);
  });

  it('leaves silk untouched when the swipe misses the web', () => {
    const sys = new WebSystem(3);
    sys.spawnCornerOrSpanWeb(
      [
        { x: 100, y: 500 },
        { x: 500, y: 500 },
        { x: 300, y: 150 },
      ],
      4,
    );
    const before = sys.getActiveStrandCount();
    expect(sys.cutAlongSegment(900, 900, 1200, 950, 9)).toBe(0);
    expect(sys.getActiveStrandCount()).toBe(before);
  });

  it('builds a black-widow cobweb as a 3D tangle hung from its supports, strand by strand', () => {
    const sys = new WebSystem(3);
    let seed = 7;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 0xffffffff);
    const anchors = [
      { x: 220, y: 948 },
      { x: 110, y: 948 },
      { x: 12, y: 948 },
      { x: 12, y: 838 },
      { x: 12, y: 728 },
    ];
    const web = sys.beginTangleWeb(anchors, rand)!;
    const plan = web.plannedStrands!;
    expect(plan.length).toBeGreaterThan(9);
    expect(sys.getActiveStrandCount()).toBe(0);

    // Free nodes lie inside the corner and at different depths (a tangle, not a flat orb)
    const free = web.nodes.filter((n) => n.held);
    expect(free).toHaveLength(9);
    for (const n of free) {
      expect(n.x).toBeGreaterThanOrEqual(12);
      expect(n.y).toBeLessThanOrEqual(948);
    }
    expect(new Set(free.map((n) => Math.round(n.z))).size).toBeGreaterThan(2);

    // Unlaid nodes hold still; once silk attaches they hang from it
    for (let i = 0; i < 60; i++) sys.step(0.016);
    for (const n of web.nodes.filter((x) => x.held)) expect(n.pinned).toBe(true);
    plan.forEach((_, i) => sys.layPlannedStrand(web, i));
    expect(sys.getActiveStrandCount()).toBe(plan.length);
    expect(web.nodes.some((n) => n.held)).toBe(false);
    expect(sys.layPlannedStrand(web, plan.length)).toBe(false);
    for (let i = 0; i < 120; i++) sys.step(0.016);
    for (const n of web.nodes) expect(Number.isFinite(n.x) && Number.isFinite(n.y)).toBe(true);
    expect(sys.findCatchingWeb(web.centerX, web.centerY)).toBe(web);
  });

  it('weaves a full 320px 16-node corner cobweb with corner border cables and outer mouth spread', () => {
    const sys = new WebSystem(3);
    let seed = 19;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 0xffffffff);
    const anchors = [
      { x: 320, y: 952 },
      { x: 180, y: 952 },
      { x: 8, y: 952 },
      { x: 8, y: 812 },
      { x: 8, y: 640 },
    ];
    const web = sys.beginTangleWeb(anchors, rand, 16)!;
    const plan = web.plannedStrands!;
    expect(plan.length).toBeGreaterThanOrEqual(35);
    expect(web.nodes.filter((n) => n.held)).toHaveLength(16);

    plan.forEach((_, i) => sys.layPlannedStrand(web, i));
    expect(web.nodes.some((n) => n.held)).toBe(false);
    expect(Math.max(...web.nodes.filter((n) => !n.pinned).map((n) => n.x))).toBeGreaterThan(150);
    expect(sys.findCatchingWeb(web.centerX, web.centerY)).toBe(web);
  });

  it('lets a settled web sleep and wakes it when touched or when its window moves', () => {
    const sys = new WebSystem(4);
    const web = sys.spawnCornerOrSpanWeb(
      [
        { x: 0, y: 900, windowId: 7, winOffsetX: 0, winOffsetY: 500 },
        { x: 200, y: 900, windowId: 7, winOffsetX: 200, winOffsetY: 500 },
        { x: 0, y: 700, windowId: 7, winOffsetX: 0, winOffsetY: 300 },
      ],
      4,
    )!;
    const win = { id: 7, left: 0, right: 600, top: 900, bottom: 400, w: 600, h: 500, isForeground: true, zIndex: 0 };
    let sleptAt = -1;
    for (let i = 0; i < 1200 && sleptAt < 0; i++) {
      sys.step(0.016, [win]);
      if (sys.isAsleep(web)) sleptAt = i;
    }
    expect(sleptAt).toBeGreaterThan(0);
    const before = web.nodes.map((n) => [n.x, n.y]);
    sys.step(0.016, [win]);
    expect(web.nodes.map((n) => [n.x, n.y])).toEqual(before);

    sys.pluckAt(web.centerX, web.centerY, 1.0, 120);
    expect(sys.isAsleep(web)).toBe(false);
    for (let i = 0; i < 1200 && !sys.isAsleep(web); i++) sys.step(0.016, [win]);
    expect(sys.isAsleep(web)).toBe(true);

    sys.step(0.016, [{ ...win, left: 40, right: 640 }]);
    expect(sys.isAsleep(web)).toBe(false);
    expect(web.nodes.some((n) => n.pinned && n.x >= 40)).toBe(true);
  });
});
