import type { BubbleEvent } from '../engine/bubbleDirector';
import { getLang, t } from '../shared/i18n';
import { INSECT_SCIENCE, SPIDER_SCIENCE } from '../shared/science';
import { trustTier } from '../shared/trust';
import type { InsectKind, PetProfile } from '../shared/types';

/** Extra facts about the moment, so each line says something real. */
export interface BubbleContext {
  preyKind?: InsectKind;
}

/** The line a spider says for `event`, in the current UI language. */
export function bubbleText(event: BubbleEvent, pet: PetProfile, ctx: BubbleContext = {}): string {
  const lang = getLang();
  switch (event) {
    case 'level_up':
      return t('bubble.levelUp', { lvl: pet.level });
    case 'trust_up': {
      const tier = trustTier(pet.trust);
      return tier === 'wild' ? t('bubble.trust.wary') : t(`bubble.trust.${tier}`);
    }
    case 'hungry':
      return t('bubble.hungry');
    case 'bored':
      return t('bubble.bored');
    case 'welcome_back':
      return t('bubble.welcome');
    case 'yum': {
      const prey = ctx.preyKind ? INSECT_SCIENCE[ctx.preyKind].commonName[lang] : '';
      return t('bubble.yum', { prey: lang === 'ru' ? prey : prey.toLowerCase() });
    }
    case 'called':
      return t('bubble.called');
    case 'ride':
      return t('bubble.ride');
    case 'scared':
      return t('bubble.scared');
    case 'territory_win':
      return t('bubble.territoryWin');
    case 'territory_yield':
      return t('bubble.territoryYield');
    case 'gift':
      return t('bubble.gift');
    case 'home_built':
      return t('bubble.homeBuilt');
    case 'friend_meet':
      return t('bubble.friendMeet');
    case 'fact': {
      // A fact about the speaker's own species, so it reads as the spider talking about itself.
      const science = SPIDER_SCIENCE[pet.species];
      const facts = science.facts[lang];
      const fact = facts[Math.floor(Math.random() * facts.length)] ?? '';
      const species = science.commonName[lang];
      return t('bubble.fact', { species: lang === 'en' ? species.toLowerCase() : species, fact });
    }
  }
}
