import { describe, expect, it, vi } from 'vitest';
import { InsectSwarm } from '../src/engine/insects';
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
});
