import type { JournalEntry, LifeStage, Personality } from '../shared/types';
import { TRUST_TIER_LABELS, type TrustTier } from '../shared/trust';

type TraitKey = keyof Personality;

/** Word shown when a trait is clearly high / clearly low. */
const TRAIT_WORDS: Record<TraitKey, { high: string; low: string }> = {
  boldness: { high: 'Jasur', low: 'Uyatchan' },
  curiosity: { high: 'Qiziquvchan', low: 'Befarq' },
  appetite: { high: 'Ochko‘z', low: 'Kam yeydi' },
  playfulness: { high: 'O‘yinqaroq', low: 'Jiddiy' },
  laziness: { high: 'Dangasa', low: 'G‘ayratli' },
};

/** Below this distance from neutral (0.5) a trait does not define the spider. */
const DISTINCT_TRAIT = 0.12;

/** Up to `max` character words, strongest first. Empty for a perfectly average spider. */
export function describePersonality(p: Personality | null, max = 3): string[] {
  if (!p) return [];
  return (Object.keys(TRAIT_WORDS) as TraitKey[])
    .map((key) => ({ key, delta: p[key] - 0.5 }))
    .filter(({ delta }) => Number.isFinite(delta) && Math.abs(delta) >= DISTINCT_TRAIT)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, max)
    .map(({ key, delta }) => (delta > 0 ? TRAIT_WORDS[key].high : TRAIT_WORDS[key].low));
}

const STAGE_BY_INDEX: LifeStage[] = ['spiderling', 'juvenile', 'adult', 'matriarch'];
const STAGE_WORDS: Record<LifeStage, string> = {
  spiderling: 'Chaqaloq',
  juvenile: 'O‘smir',
  adult: 'Voyaga yetgan',
  matriarch: 'Ustoz',
};
const TIER_BY_INDEX: TrustTier[] = ['wild', 'wary', 'curious', 'friend', 'bonded'];
const MONTHS = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];

/** "2026-12-07" -> "7-dek". Unparseable dates are shown as given. */
export function formatDiaryDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const monthNo = Number(m[2]);
  const month = monthNo >= 1 && monthNo <= 12 ? MONTHS.at(monthNo - 1) : undefined;
  return month ? `${Number(m[3])}-${month}` : ymd;
}

export function describeJournalEntry(entry: JournalEntry): string {
  switch (entry.kind) {
    case 'met':
      return 'Biz tanishdik';
    case 'hatched':
      return `Tuxumdan chiqdi (${entry.value}-nasl)`;
    case 'first_meal':
      return 'Birinchi o‘ljasini yedi';
    case 'level_up':
      return `Po‘st tashlab ${entry.value}-darajaga chiqdi`;
    case 'stage_reached': {
      const stage = STAGE_BY_INDEX.at(entry.value);
      return stage ? `Yangi bosqich: ${STAGE_WORDS[stage]}` : 'Yangi bosqichga o‘tdi';
    }
    case 'trust_tier': {
      const tier = TIER_BY_INDEX.at(entry.value);
      return tier ? `Ishonchi oshdi: ${TRUST_TIER_LABELS[tier]}` : 'Ishonchi oshdi';
    }
    case 'egg_laid':
      return 'Tuxum xaltasi qo‘ydi';
    case 'care_streak':
      return `${entry.value} kun ketma-ket parvarish`;
  }
}

/**
 * Fills the "Xarakter va kundalik" card: character chips and the newest diary lines.
 * Uses textContent only (no HTML from data).
 */
export function renderLifeStory(
  traitsEl: HTMLElement,
  diaryEl: HTMLElement,
  personality: Personality | null,
  journal: readonly JournalEntry[],
  maxLines = 8,
): void {
  const words = describePersonality(personality);
  traitsEl.replaceChildren(
    ...(words.length > 0 ? words : ['Muvozanatli']).map((w) => {
      const chip = document.createElement('span');
      chip.className = 'badge-chip trait';
      chip.textContent = w;
      return chip;
    }),
  );

  const recent = journal.slice(-maxLines).reverse();
  if (recent.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'diary-empty';
    empty.textContent = 'Hali yozuv yo‘q. Birinchi ov, po‘st tashlash va ishonch bosqichlari shu yerda paydo bo‘ladi.';
    diaryEl.replaceChildren(empty);
    return;
  }
  diaryEl.replaceChildren(
    ...recent.map((entry) => {
      const li = document.createElement('li');
      const date = document.createElement('span');
      date.className = 'diary-date';
      date.textContent = formatDiaryDate(entry.dateYmd);
      const text = document.createElement('span');
      text.textContent = describeJournalEntry(entry);
      li.append(date, text);
      return li;
    }),
  );
}
