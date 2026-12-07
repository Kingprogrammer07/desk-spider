import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { patchFor, shadowDrift } from '../src/overlay/shadowPatches';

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
});
