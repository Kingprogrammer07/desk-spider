import { describe, expect, it } from 'vitest';
import {
  GlbSpiderRig,
  loadCachedGlb,
  selectSpiderAnimationClip,
} from '../src/engine/glbSpiderRig';
import { getSpeciesSpec } from '../src/shared/species';

describe('GlbSpiderRig & Animation Clip State', () => {
  it('selects expected baked clip priority from locomotion flags', () => {
    expect(selectSpiderAnimationClip({})).toBe('Idle');
    expect(selectSpiderAnimationClip({ speed: 4 })).toBe('Idle');
    expect(selectSpiderAnimationClip({ speed: 80, airborne: false })).toBe('Walk');
    expect(selectSpiderAnimationClip({ speed: 120, airborne: true })).toBe('Idle');
    expect(selectSpiderAnimationClip({ pouncing: true, speed: 140 })).toBe('Pounce');
    expect(selectSpiderAnimationClip({ grooming: true, pouncing: true, speed: 90 })).toBe('Groom');
    expect(selectSpiderAnimationClip({ happyDance: true, grooming: true })).toBe('HappyDance');
    expect(selectSpiderAnimationClip({ sleeping: true, happyDance: true })).toBe('CurlSleep');
  });

  it('safely returns null for loadCachedGlb and runs procedural fallback in headless Node', async () => {
    const asset = await loadCachedGlb('/models/black_widow.glb');
    expect(asset).toBeNull();

    for (const speciesId of ['jumping', 'wolf', 'black_widow'] as const) {
      const spec = getSpeciesSpec(speciesId);
      const rig = new GlbSpiderRig(spec, { x: 200, y: 200, z: 0 }, 0.25);

      expect(rig.hasLoadedGlb()).toBe(false);
      expect(rig.procedural.root.visible).toBe(true);

      rig.setGrowthScale(1.25);
      expect(rig.getGrowthScale()).toBeCloseTo(1.25, 3);

      const joints = rig.syncVisual(
        { x: 200, y: 200, z: 0 },
        0.25,
        0.02,
        0,
        0.5,
        { speed: 95, fullness: 0.4 },
      );
      expect(joints).toHaveLength(8);
      rig.dispose();
    }
  });
});
