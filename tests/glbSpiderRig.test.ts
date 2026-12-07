import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  GlbSpiderRig,
  keepClipsUpright,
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

  it('puts a clip that tips the whole body over back upright like Idle, leaving legs alone', () => {
    const upright = [0, 0, 0, 1];
    const onSide = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2).toArray();
    const legBend = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI * 0.9).toArray();
    const idle = new THREE.AnimationClip('Idle', 1, [
      new THREE.QuaternionKeyframeTrack('Ground_01.quaternion', [0], upright),
      new THREE.QuaternionKeyframeTrack('Leg_end.quaternion', [0], upright),
    ]);
    const walk = new THREE.AnimationClip('Walk', 1, [
      new THREE.QuaternionKeyframeTrack('Ground_01.quaternion', [0, 1], [...onSide, ...onSide]),
      new THREE.QuaternionKeyframeTrack('Leg_end.quaternion', [0], legBend),
    ]);
    const slightPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.3).toArray();
    const pounce = new THREE.AnimationClip('Pounce', 1, [
      new THREE.QuaternionKeyframeTrack('Ground_01.quaternion', [0], slightPitch),
    ]);

    const { clips, fixed } = keepClipsUpright([idle, walk, pounce], new Set(['_rootJoint', 'Ground_01']));
    expect(fixed).toEqual(['Walk:Ground_01.quaternion']);
    const fixedWalk = clips.find((c) => c.name === 'Walk')!;
    expect(Array.from(fixedWalk.tracks[0].values)).toEqual(upright);
    expect(fixedWalk.tracks[1]).toBe(walk.tracks[1]); // a deep leg bone keeps its pose
    expect(clips.find((c) => c.name === 'Pounce')).toBe(pounce); // small pitch is a real move
    expect(keepClipsUpright([walk], new Set(['Ground_01'])).fixed).toEqual([]); // no Idle: unchanged
  });
});
