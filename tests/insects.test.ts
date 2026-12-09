import { describe, expect, it, vi } from 'vitest';
import { InsectSwarm } from '../src/engine/insects';
import { resolvePlayBounds } from '../src/engine/playZone';
import { WebSystem } from '../src/engine/webPhysics';

describe('3D Insect Swarm & Web Trapping', () => {
  it('gets ensnared in intact web and breaks free when web is cleared', () => {
    const webs = new WebSystem();
    const web = webs.spawnCornerOrSpanWeb(
      [
        { x: 200, y: 200 },
        { x: 400, y: 200 },
        { x: 300, y: 400 },
      ],
      4,
    )!;

    const swarm = new InsectSwarm();
    const bug = swarm.spawnBug('firefly', web.centerX, web.centerY, 10);
    const onTrap = vi.fn();

    swarm.update(0.016, 1707, 960, webs, false, 1.0, onTrap);

    expect(bug.trapped).toBe(true);
    expect(onTrap).toHaveBeenCalledTimes(1);

    // Clearing or tearing the web must release trapped insects immediately
    webs.clearAll();
    swarm.update(0.016, 1707, 960, webs, false, 1.0);
    expect(bug.trapped).toBe(false);

    bug.consumed = true;
    swarm.update(0.016, 1707, 960, webs, false, 1.0);
    expect(swarm.bugs).toHaveLength(0);
  });

  it('keeps spawning live insects even while wrapped cocoons wait to be eaten', () => {
    const webs = new WebSystem();
    const swarm = new InsectSwarm();
    for (let i = 0; i < 5; i++) {
      const b = swarm.spawnBug('fruit_fly', 100 + i * 50, 100, 10);
      b.wrapProgress = 0.5; // half-wrapped, abandoned for now
    }
    for (let i = 0; i < 1000; i++) swarm.update(0.03, 1707, 960, webs, true, 3.0);
    expect(swarm.bugs.some((b) => (b.wrapProgress ?? 0) === 0)).toBe(true);
    expect(swarm.bugs.length).toBeLessThanOrEqual(10);
  });

  it('stops spawning autonomous bugs when all spiders are full and retires stray ambient ones', () => {
    const webs = new WebSystem();
    const swarm = new InsectSwarm();
    swarm.spawnBug('fruit_fly', 500, 400, 10, false);
    swarm.spawnBug('moth', 600, 400, 10, true); // explicit user drop stays

    for (let i = 0; i < 1200; i++) {
      swarm.update(0.03, 1707, 960, webs, true, 2.5, undefined, undefined, {
        hungryCount: 0,
        minFullness: 0.9,
      });
    }
    // No new autonomous bugs spawned; stray ambient left, user-dropped remains until hunted
    expect(swarm.bugs).toHaveLength(1);
    expect(swarm.bugs[0].userDropped).toBe(true);
  });

  it('keeps spawned and flying insects strictly inside a custom PlayZone', () => {
    const webs = new WebSystem();
    const swarm = new InsectSwarm();
    const bounds = resolvePlayBounds({ xNorm: 0.55, yNorm: 0.2, wNorm: 0.35, hNorm: 0.6 }, 1600, 900);
    for (let i = 0; i < 600; i++) {
      swarm.update(0.03, 1600, 900, webs, true, 3.0, undefined, undefined, { hungryCount: 2, minFullness: 0.3 }, bounds);
      for (const b of swarm.bugs) {
        expect(b.x).toBeGreaterThanOrEqual(bounds.left);
        expect(b.x).toBeLessThanOrEqual(bounds.right);
        expect(b.y).toBeGreaterThanOrEqual(bounds.bottom);
        expect(b.y).toBeLessThanOrEqual(bounds.top);
      }
    }
    expect(swarm.bugs.length).toBeGreaterThan(0);
  });
});
