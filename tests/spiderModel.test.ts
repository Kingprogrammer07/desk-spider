import { describe, expect, it } from 'vitest';
import { getSpeciesSpec } from '../src/shared/species';
import { SpiderRig, createExuviaGhost } from '../src/engine/spiderModel';

describe('3D SpiderRig & Species Anatomy', () => {
  it('constructs 8 legs, 8 eyes, setae, and updates scale cleanly for all 3 species', () => {
    for (const id of ['jumping', 'wolf', 'black_widow'] as const) {
      const spec = getSpeciesSpec(id);
      const rig = new SpiderRig(spec, { x: 400, y: 300, z: 0 }, 0.4);

      expect(rig.eyes).toHaveLength(8);
      expect(rig.legMeshes).toHaveLength(8);
      expect(rig.getSetaeCount()).toBeGreaterThan(0);

      rig.setGrowthScale(1.35);
      expect(rig.getGrowthScale()).toBeCloseTo(1.35, 3);

      const solved = rig.syncVisual(
        { x: 400, y: 300, z: 0 },
        0.4,
        0.05,
        -0.02,
        1.2,
        { grooming: id === 'jumping', fullness: 0.5 },
      );
      expect(solved).toHaveLength(8);
      for (const j of solved) {
        expect(Number.isFinite(j.knee.z)).toBe(true);
        expect(Number.isFinite(j.foot.x)).toBe(true);
      }

      const exuvia = createExuviaGhost(rig, { x: 400, y: 300, z: 0 }, 0.4);
      expect(exuvia.mesh.children.length).toBe(10); // prosoma + abdomen + 8 curled legs
      exuvia.dispose();
      rig.dispose();
    }
  });
});
