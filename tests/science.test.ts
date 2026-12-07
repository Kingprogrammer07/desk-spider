import { describe, expect, it } from 'vitest';
import { INSECT_SCIENCE, SPIDER_SCIENCE, allFacts } from '../src/shared/science';
import { SPIDER_SPECIES } from '../src/shared/species';

describe('scientific reference data', () => {
  it('names every spider after the 3D model actually shipped', () => {
    for (const id of Object.keys(SPIDER_SPECIES) as Array<keyof typeof SPIDER_SPECIES>) {
      expect(SPIDER_SCIENCE[id].scientificName).toBe(SPIDER_SPECIES[id].scientificName);
    }
    expect(SPIDER_SCIENCE.jumping.scientificName).toBe('Habronattus coecatus');
    expect(SPIDER_SCIENCE.wolf.scientificName).toBe('Rabidosa rabida');
  });

  it('records the real silk use of each species', () => {
    expect(SPIDER_SCIENCE.black_widow.webStyle).toBe('cobweb');
    expect(SPIDER_SCIENCE.jumping.webStyle).toBe('retreat');
    expect(SPIDER_SCIENCE.wolf.webStyle).toBe('none');
  });

  it('backs every animal with at least one fact and https sources', () => {
    const entries = [...Object.values(SPIDER_SCIENCE), ...Object.values(INSECT_SCIENCE)];
    for (const e of entries) {
      expect(e.facts.uz.length).toBeGreaterThan(0);
      // Every language tells the same facts (one translation per Uzbek line)
      expect(e.facts.en).toHaveLength(e.facts.uz.length);
      expect(e.facts.ru).toHaveLength(e.facts.uz.length);
      expect(e.sources.length).toBeGreaterThan(0);
      for (const s of e.sources) expect(s.url).toMatch(/^https:\/\/[^\s"]+$/);
    }
    expect(allFacts('en').length).toBe(entries.reduce((n, e) => n + e.facts.en.length, 0));
  });
});
