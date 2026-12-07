import { describe, expect, it } from 'vitest';
import { avoidanceDirection, personalRadius, type Neighbor } from '../src/engine/crowding';

interface Walker {
  x: number;
  y: number;
  tx: number;
  ty: number;
  r: number;
}

/** Walks every spider toward its target for `seconds`; returns the closest approach seen. */
function simulate(walkers: Walker[], stillOnes: Neighbor[] = [], seconds = 12): number {
  const dt = 1 / 60;
  const speed = 90;
  let closest = Infinity;
  for (let t = 0; t < seconds; t += dt) {
    const moves = walkers.map((w, i) => {
      if (Math.hypot(w.tx - w.x, w.ty - w.y) < 2) return { x: 0, y: 0 };
      const others: Neighbor[] = [
        ...walkers.filter((_, j) => j !== i).map((o) => ({ x: o.x, y: o.y, radius: o.r })),
        ...stillOnes,
      ];
      return avoidanceDirection(w.x, w.y, w.r, w.tx, w.ty, others);
    });
    walkers.forEach((w, i) => {
      w.x += moves[i].x * speed * dt;
      w.y += moves[i].y * speed * dt;
    });
    for (let i = 0; i < walkers.length; i++) {
      for (let j = i + 1; j < walkers.length; j++) {
        closest = Math.min(closest, Math.hypot(walkers[i].x - walkers[j].x, walkers[i].y - walkers[j].y));
      }
      for (const s of stillOnes) closest = Math.min(closest, Math.hypot(walkers[i].x - s.x, walkers[i].y - s.y));
    }
  }
  return closest;
}

describe('spiders walk around each other', () => {
  const r = personalRadius(1);

  it('walks straight when nobody is in the way', () => {
    expect(avoidanceDirection(0, 0, r, 100, 0, [])).toEqual({ x: 1, y: 0 });
    expect(avoidanceDirection(0, 0, r, 100, 0, [{ x: 0, y: 400, radius: r }])).toEqual({ x: 1, y: 0 });
  });

  it('two spiders meeting head-on pass beside each other and both arrive', () => {
    const a = { x: 0, y: 300, tx: 600, ty: 300, r };
    const b = { x: 600, y: 300, tx: 0, ty: 300, r };
    const closest = simulate([a, b]);
    expect(closest).toBeGreaterThan(r * 2 * 0.85);
    expect(Math.hypot(a.tx - a.x, a.ty - a.y)).toBeLessThan(3);
    expect(Math.hypot(b.tx - b.x, b.ty - b.y)).toBeLessThan(3);
  });

  it('goes around a resting spider that sits on its path', () => {
    const walker = { x: 0, y: 0, tx: 600, ty: 0, r };
    const closest = simulate([walker], [{ x: 300, y: 0, radius: r }]);
    expect(closest).toBeGreaterThan(r * 2 * 0.85);
    expect(Math.hypot(walker.tx - walker.x, walker.ty - walker.y)).toBeLessThan(3);
  });

  it('gives a big spider more room', () => {
    expect(personalRadius(2)).toBe(2 * personalRadius(1));
    expect(personalRadius(Number.NaN)).toBe(personalRadius(1));
  });

  it('steps apart when placed on top of another spider', () => {
    const dir = avoidanceDirection(0, 0, r, 0, 0.0001, [{ x: 0, y: 0, radius: r }]);
    expect(Number.isFinite(dir.x) && Number.isFinite(dir.y)).toBe(true);
    expect(Math.hypot(dir.x, dir.y)).toBeCloseTo(1, 5);
  });
});
