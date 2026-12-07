import type { JournalEntry, LifeStage, Personality } from '../shared/types';
import { t, type MessageKey } from '../shared/i18n';
import { trustTierLabel, type TrustTier } from '../shared/trust';

type TraitKey = keyof Personality;
const TRAIT_KEYS: readonly TraitKey[] = ['boldness', 'curiosity', 'appetite', 'playfulness', 'laziness'];

/** Below this distance from neutral (0.5) a trait does not define the spider. */
const DISTINCT_TRAIT = 0.12;

/** Up to `max` character words, strongest first. Empty for a perfectly average spider. */
export function describePersonality(p: Personality | null, max = 3): string[] {
  if (!p) return [];
  return TRAIT_KEYS.map((key) => ({ key, delta: p[key] - 0.5 }))
    .filter(({ delta }) => Number.isFinite(delta) && Math.abs(delta) >= DISTINCT_TRAIT)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, max)
    .map(({ key, delta }) => t(`trait.${key}.${delta > 0 ? 'high' : 'low'}` as MessageKey));
}

const STAGE_BY_INDEX: readonly LifeStage[] = ['spiderling', 'juvenile', 'adult', 'matriarch'];
const TIER_BY_INDEX: readonly TrustTier[] = ['wild', 'wary', 'curious', 'friend', 'bonded'];

/** "2026-12-07" -> "7-dek" / "Dec 7" / "7 дек". Unparseable dates are shown as given. */
export function formatDiaryDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const monthNo = Number(m[2]);
  if (monthNo < 1 || monthNo > 12) return ymd;
  return t('diary.date', { d: Number(m[3]), m: t(`month.${monthNo}` as MessageKey) });
}

export function describeJournalEntry(entry: JournalEntry): string {
  switch (entry.kind) {
    case 'met':
      return t('diary.met');
    case 'hatched':
      return t('diary.hatched', { n: entry.value });
    case 'first_meal':
      return t('diary.firstMeal');
    case 'level_up':
      return t('diary.levelUp', { n: entry.value });
    case 'stage_reached': {
      const stage = STAGE_BY_INDEX.at(entry.value);
      return stage ? t('diary.stage', { stage: t(`stage.${stage}`) }) : t('diary.stageUnknown');
    }
    case 'trust_tier': {
      const tier = TIER_BY_INDEX.at(entry.value);
      return tier ? t('diary.trust', { tier: trustTierLabel(tier) }) : t('diary.trustUnknown');
    }
    case 'egg_laid':
      return t('diary.eggLaid');
    case 'care_streak':
      return t('diary.streak', { n: entry.value });
  }
}

/**
 * Fills the character & diary card: character chips and the newest diary lines.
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
    ...(words.length > 0 ? words : [t('trait.balanced')]).map((w) => {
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
    empty.textContent = t('diary.empty');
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
