import { describe, expect, it } from 'vitest';
import { EggSacSystem } from '../src/engine/eggSac3d';
import type { EggSacRecord } from '../src/shared/types';

function makeEgg(incubation = 0.5): EggSacRecord {
  return {
    id: 'egg-1',
    motherPetId: 'pet-1',
    motherName: 'Vesper',
    species: 'black_widow',
    tintHex: '#151314',
    generation: 2,
    xNorm: 0.25,
    yNorm: 0.25,
    incubation,
    warmChecksToday: 1,
    lastWarmDate: '2026-12-07',
    laidDate: '2026-12-07',
  };
}

describe('EggSacSystem 3D & Affection Motes', () => {
  it('syncs 3D egg sacs, locates them near cursor, animates incubation pulse, and cleans up', () => {
    const sys = new EggSacSystem();
    const egg = makeEgg(0.75);
    sys.syncFromConfig([egg], 1600, 900);

    expect(sys.getSacCount()).toBe(1);
    const hit = sys.findEggAt(405, 222, 1600, 900);
    expect(hit?.id).toBe('egg-1');
    expect(sys.findEggAt(100, 100, 1600, 900)).toBeNull();

    sys.emitAffectionMotes(400, 225, '#fbbf24', 5);
    for (let i = 0; i < 40; i++) {
      sys.update(0.03);
    }

    sys.syncFromConfig([], 1600, 900);
    expect(sys.getSacCount()).toBe(0);
    sys.dispose();
  });
});
