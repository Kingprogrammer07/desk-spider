import { describe, expect, it } from 'vitest';
import { describeJournalEntry, describePersonality, formatDiaryDate } from '../src/control/lifeStory';

describe('life story texts', () => {
  it('names the strongest traits first and skips near-average ones', () => {
    expect(
      describePersonality({ boldness: 0.9, curiosity: 0.55, appetite: 0.2, playfulness: 0.5, laziness: 0.62 }),
    ).toEqual(['Jasur', 'Kam yeydi', 'Dangasa']);
    expect(describePersonality({ boldness: 0.5, curiosity: 0.5, appetite: 0.5, playfulness: 0.5, laziness: 0.5 })).toEqual([]);
    expect(describePersonality(null)).toEqual([]);
  });

  it('formats diary dates and falls back for malformed ones', () => {
    expect(formatDiaryDate('2026-12-07')).toBe('7-dek');
    expect(formatDiaryDate('2026-01-31')).toBe('31-yan');
    expect(formatDiaryDate('2026-13-01')).toBe('2026-13-01');
    expect(formatDiaryDate('2026-00-07')).toBe('2026-00-07');
    expect(formatDiaryDate('kecha')).toBe('kecha');
  });

  it('renders every diary kind, including out-of-range values', () => {
    expect(describeJournalEntry({ dateYmd: '2026-12-07', kind: 'level_up', value: 4 })).toBe('Po‘st tashlab 4-darajaga chiqdi');
    expect(describeJournalEntry({ dateYmd: '2026-12-07', kind: 'trust_tier', value: 4 })).toBe('Ishonchi oshdi: Eng yaqin do‘st');
    expect(describeJournalEntry({ dateYmd: '2026-12-07', kind: 'stage_reached', value: 9 })).toBe('Yangi bosqichga o‘tdi');
    for (const kind of ['met', 'hatched', 'first_meal', 'egg_laid', 'care_streak'] as const) {
      expect(describeJournalEntry({ dateYmd: '2026-12-07', kind, value: 3 }).length).toBeGreaterThan(3);
    }
  });
});
