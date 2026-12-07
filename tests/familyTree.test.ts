import { describe, expect, it } from 'vitest';
import { buildFamilyForest } from '../src/control/familyTree';
import type { PetProfile } from '../src/shared/types';

function pet(id: string, generation: number, parentId: string | null = null, parentName: string | null = null): PetProfile {
  return {
    id, name: id, species: 'jumping', scale: 1, tintHex: '#000', xp: 0, level: 1, bugsEaten: 0, moltsCount: 0,
    stage: 'spiderling', mood: 'curious', hunger: 70, affection: 50, trust: 40, energy: 80, generation,
    parentName, parentId, ageDays: 1, careStreakDays: 1, lastActiveDate: '2026-12-07',
    daily: { dateYmd: '2026-12-07', feedsToday: 0, petsToday: 0, playsToday: 0, grewToday: false, greetedToday: false },
    personality: null, journal: [],
  };
}

describe('family forest', () => {
  it('nests hatchlings under their mother across generations', () => {
    const forest = buildFamilyForest([pet('Kid', 2, 'Mum'), pet('Mum', 1), pet('Grandkid', 3, 'Kid'), pet('Solo', 1)]);
    expect(forest.map((n) => n.pet.id)).toEqual(['Mum', 'Solo']);
    expect(forest[0].children[0].pet.id).toBe('Kid');
    expect(forest[0].children[0].children[0].pet.id).toBe('Grandkid');
  });

  it('makes a spider whose mother left the terrarium a root, and survives corrupt cycles', () => {
    expect(buildFamilyForest([pet('Kid', 2, 'gone', 'Old Mum')]).map((n) => n.pet.id)).toEqual(['Kid']);
    const loop = buildFamilyForest([pet('A', 1, 'B'), pet('B', 1, 'A'), pet('Self', 1, 'Self')]);
    const ids = (nodes: ReturnType<typeof buildFamilyForest>): string[] =>
      nodes.flatMap((n) => [n.pet.id, ...ids(n.children)]);
    expect(ids(loop).sort()).toEqual(['A', 'B', 'Self']);
  });

  it('handles an empty terrarium', () => {
    expect(buildFamilyForest([])).toEqual([]);
  });
});
