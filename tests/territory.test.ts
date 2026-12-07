import { describe, expect, it } from 'vitest';
import {
  CLASH_COOLDOWN_SEC,
  type TerritorySpider,
  clashStrength,
  findClashes,
  findFriendlyGreeting,
  territoryRadius,
} from '../src/engine/territory';

function spider(id: string, x: number, y: number, over: Partial<TerritorySpider> = {}): TerritorySpider {
  return {
    id,
    x,
    y,
    homeX: x,
    homeY: y,
    scale: 1,
    level: 3,
    boldness: 0.5,
    guardingEgg: false,
    webRadius: 0,
    available: true,
    ...over,
  };
}

describe('territory', () => {
  it('gives web owners and big bold spiders more ground', () => {
    const plain = spider('a', 0, 0);
    expect(territoryRadius(spider('b', 0, 0, { webRadius: 200 }))).toBe(260);
    expect(territoryRadius(spider('c', 0, 0, { scale: 1.5, boldness: 0.9 }))).toBeGreaterThan(territoryRadius(plain));
  });

  it('lets the resident drive off an equal intruder (home advantage)', () => {
    const resident = spider('res', 500, 500);
    const intruder = spider('int', 560, 500, { homeX: 1200, homeY: 500 });
    expect(findClashes([resident, intruder], new Map(), 0)).toEqual([{ winnerId: 'res', loserId: 'int' }]);
  });

  it('lets a much bigger intruder win anyway, and a guarding mother beat it', () => {
    const resident = spider('res', 500, 500);
    const giant = spider('big', 560, 500, { homeX: 1200, homeY: 500, scale: 1.8, level: 12, boldness: 0.9 });
    expect(findClashes([resident, giant], new Map(), 0)).toEqual([{ winnerId: 'big', loserId: 'res' }]);
    const mother = spider('mum', 500, 500, { guardingEgg: true, boldness: 0.9, level: 8 });
    expect(findClashes([mother, giant], new Map(), 0)[0].winnerId).toBe('mum');
    expect(clashStrength(mother, true)).toBeGreaterThan(clashStrength(mother, false));
  });

  it('ignores spiders far apart, busy ones, and pairs still in cooldown', () => {
    const a = spider('a', 100, 100);
    const far = spider('far', 900, 100);
    expect(findClashes([a, far], new Map(), 0)).toEqual([]);
    const eating = spider('eat', 150, 100, { homeX: 900, available: false });
    expect(findClashes([a, eating], new Map(), 0)).toEqual([]);

    const b = spider('b', 150, 100, { homeX: 900 });
    const memory = new Map<string, number>();
    expect(findClashes([a, b], memory, 0)).toHaveLength(1);
    expect(findClashes([a, b], memory, CLASH_COOLDOWN_SEC - 1)).toEqual([]);
    expect(findClashes([a, b], memory, CLASH_COOLDOWN_SEC + 1)).toHaveLength(1);
  });

  it('puts each spider in at most one clash at a time', () => {
    const res = spider('res', 500, 500);
    const x = spider('x', 540, 500, { homeX: 1500 });
    const y = spider('y', 460, 500, { homeX: 100 });
    const clashes = findClashes([res, x, y], new Map(), 0);
    const ids = clashes.flatMap((c) => [c.winnerId, c.loserId]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('lets peaceful jumping spiders share a friendly greeting with cooldown', () => {
    const a = spider('a', 300, 300, { species: 'jumping' });
    const b = spider('b', 350, 300, { species: 'jumping' });
    const mem = new Map<string, number>();
    expect(findFriendlyGreeting([a, b], mem, 10)).toEqual({ aId: 'a', bId: 'b' });
    expect(findFriendlyGreeting([a, b], mem, 20)).toBeNull();
    expect(findFriendlyGreeting([a, { ...b, species: 'wolf' }], mem, 200)).toBeNull();
  });
});
