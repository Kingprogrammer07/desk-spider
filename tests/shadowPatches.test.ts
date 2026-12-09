import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SHADOW_MAP_SIZE, fitShadowFrustum, mergePatches, patchFor, shadowDrift } from '../src/overlay/shadowPatches';

describe('shadow patches', () => {
  const drift = shadowDrift(new THREE.Vector3(1060, 820, 680), new THREE.Vector3(855, 480, 0));

  it('drifts away from a light that sits up and to the right', () => {
    expect(drift.x).toBeLessThan(0);
    expect(drift.y).toBeLessThan(0);
  });

  it('covers a resting spider with a small square', () => {
    const p = patchFor({ x: 300, y: 200, z: 0, size: 80 }, drift);
    expect(p.cx).toBe(300);
    expect(p.cy).toBe(200);
    expect(p.side).toBeLessThan(120);
  });

  it('grows and shifts for a flying insect so its shadow on the desk stays inside', () => {
    const z = 120;
    const p = patchFor({ x: 500, y: 500, z, size: 30 }, drift);
    const shadowX = 500 + drift.x * z;
    const shadowY = 500 + drift.y * z;
    expect(Math.abs(shadowX - p.cx)).toBeLessThan(p.side / 2 - 15);
    expect(Math.abs(shadowY - p.cy)).toBeLessThan(p.side / 2 - 15);
    expect(Math.abs(500 - p.cx)).toBeLessThan(p.side / 2);
  });

  it('is far smaller than the whole screen it replaces', () => {
    const p = patchFor({ x: 0, y: 0, z: 20, size: 32 * 2 * 2.2 }, drift);
    expect(p.side * p.side * 5).toBeLessThan(0.1 * 2560 * 1440);
  });

  it('merges overlapping squares so no shadow pixel is drawn twice', () => {
    const rects = mergePatches([
      { cx: 100, cy: 100, side: 80 },
      { cx: 150, cy: 110, side: 80 },
      { cx: 600, cy: 600, side: 80 },
      { cx: 205, cy: 100, side: 40 },
    ]);
    expect(rects).toHaveLength(2);
    const joined = rects.find((r) => r.minX === 60)!;
    expect(joined).toEqual({ minX: 60, minY: 60, maxX: 225, maxY: 150 });
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        expect(a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY).toBe(false);
      }
    }
    expect(mergePatches([])).toEqual([]);
  });

  it('fits the shadow camera around every caster, as sharp as the old full-screen map', () => {
    const casters = [
      { x: 300, y: 200, z: 0, size: 90 },
      { x: 700, y: 520, z: 60, size: 40 },
    ];
    const f = fitShadowFrustum(casters, drift)!;
    for (const c of casters) {
      const p = patchFor(c, drift);
      expect(Math.abs(p.cx - f.cx) + p.side / 2).toBeLessThanOrEqual(f.half);
      expect(Math.abs(p.cy - f.cy) + p.side / 2).toBeLessThanOrEqual(f.half);
    }
    // Old: a 2048 map over 1.3 x 1707 px. New: 1024 over 2*half px. Texels no larger here.
    expect((2 * f.half) / SHADOW_MAP_SIZE).toBeLessThanOrEqual((1.3 * 1707) / 2048);
    expect(fitShadowFrustum([], drift)).toBeNull();
  });

  it('does not move the shadow camera for sub-texel spider motion', () => {
    const a = fitShadowFrustum([{ x: 400, y: 400, z: 0, size: 80 }], drift)!;
    const b = fitShadowFrustum([{ x: 400.2, y: 400.1, z: 0, size: 80 }], drift)!;
    expect(b).toEqual(a);
  });
});

