import { describe, expect, it } from 'vitest';
import {
  StepScheduler,
  buildLegConfigs,
  len3,
  solveLegIK,
  sub3,
} from '../src/engine/ikGait';

describe('3D Spider Analytical IK & Tetrapod Gait', () => {
  it('solves finite joint positions respecting bone length limits', () => {
    const hip = { x: 100, y: 100, z: 6 };
    const foot = { x: 128, y: 118, z: 0 };
    const lengths = { coxa: 4, femur: 18, tibia: 20, tarsus: 4 };

    const joints = solveLegIK(hip, foot, { x: 0, y: 0, z: 1 }, lengths);

    for (const pt of [joints.hip, joints.coxaEnd, joints.knee, joints.ankle, joints.foot]) {
      expect(Number.isFinite(pt.x)).toBe(true);
      expect(Number.isFinite(pt.y)).toBe(true);
      expect(Number.isFinite(pt.z)).toBe(true);
    }

    expect(joints.knee.z).toBeGreaterThan(joints.hip.z);
    const femurDist = len3(sub3(joints.knee, joints.coxaEnd));
    const tibiaDist = len3(sub3(joints.ankle, joints.knee));
    expect(femurDist).toBeCloseTo(lengths.femur, 1);
    expect(tibiaDist).toBeCloseTo(lengths.tibia, 1);
  });

  it('clamps over-extended foot targets without returning NaN', () => {
    const hip = { x: 0, y: 0, z: 6 };
    const farFoot = { x: 500, y: 500, z: 0 };
    const lengths = { coxa: 4, femur: 16, tibia: 16, tarsus: 4 };

    const joints = solveLegIK(hip, farFoot, { x: 0, y: 0, z: 1 }, lengths);
    expect(Number.isFinite(joints.knee.x)).toBe(true);
    expect(Number.isFinite(joints.ankle.z)).toBe(true);
    expect(len3(sub3(joints.ankle, joints.coxaEnd))).toBeLessThanOrEqual(
      lengths.femur + lengths.tibia + 0.01,
    );
  });

  it('never lifts adjacent same-side legs or opposite pair legs simultaneously', () => {
    const configs = buildLegConfigs(34, 1.15);
    const scheduler = new StepScheduler(configs, { x: 200, y: 200, z: 0 }, 0, 11);

    let posX = 200;
    for (let step = 0; step < 60; step++) {
      posX += 4;
      scheduler.update(0.016, { x: posX, y: 200, z: 0 }, 0, { x: 240, y: 0, z: 0 }, () => 0);

      const swinging = scheduler.legs
        .map((l, idx) => (l.swingProgress < 1 ? idx : -1))
        .filter((idx) => idx >= 0);

      // No adjacent legs on the same side (e.g. L1=0 and L2=1) swing at the same time
      for (const idx of swinging) {
        const sideBase = idx < 4 ? 0 : 4;
        const localIdx = idx - sideBase;
        if (localIdx < 3) {
          expect(swinging).not.toContain(idx + 1);
        }
        // Opposite leg on same anatomical pair never swings simultaneously
        const oppositeIdx = idx < 4 ? idx + 4 : idx - 4;
        expect(swinging).not.toContain(oppositeIdx);
      }
    }
  });
});
