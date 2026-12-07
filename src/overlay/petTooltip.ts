import type { LifeStage, PetProfile } from '../shared/types';
import { TRUST_TIER_LABELS, trustTier } from '../shared/trust';

const STAGE_SHORT: Record<LifeStage, string> = {
  spiderling: 'Chaqaloq',
  juvenile: 'O‘smir',
  adult: 'Voyaga yetgan',
  matriarch: 'Ustoz',
};

/** Mirrors `record_care_action` in src-tauri/src/settings.rs: next level after `level * 5` XP. */
export function xpForNextLevel(level: number): number {
  return Math.max(1, Math.floor(level) * 5);
}

export interface TooltipAnchor {
  pet: PetProfile;
  /** Spider centre in CSS pixels (top-left origin, i.e. already flipped from world Y). */
  screenX: number;
  screenY: number;
  /** Approximate on-screen spider radius; the card floats just above it. */
  radiusPx: number;
}

/**
 * Small floating card with the spider's name, level, life stage and XP progress.
 * Pointer-transparent: the overlay must stay click-through (AGENTS.md §3).
 */
export class PetTooltip {
  private readonly el: HTMLDivElement;
  private readonly nameEl: HTMLSpanElement;
  private readonly levelEl: HTMLSpanElement;
  private readonly stageEl: HTMLSpanElement;
  private readonly barFillEl: HTMLDivElement;
  private readonly xpEl: HTMLSpanElement;
  private contentKey = '';
  private visible = false;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'pet-tooltip';
    this.el.setAttribute('aria-hidden', 'true');

    const head = document.createElement('div');
    head.className = 'pet-tooltip__head';
    this.nameEl = document.createElement('span');
    this.nameEl.className = 'pet-tooltip__name';
    this.levelEl = document.createElement('span');
    this.levelEl.className = 'pet-tooltip__level';
    head.append(this.nameEl, this.levelEl);

    this.stageEl = document.createElement('span');
    this.stageEl.className = 'pet-tooltip__stage';

    const bar = document.createElement('div');
    bar.className = 'pet-tooltip__bar';
    this.barFillEl = document.createElement('div');
    this.barFillEl.className = 'pet-tooltip__bar-fill';
    bar.appendChild(this.barFillEl);

    this.xpEl = document.createElement('span');
    this.xpEl.className = 'pet-tooltip__xp';

    this.el.append(head, this.stageEl, bar, this.xpEl);
    parent.appendChild(this.el);
  }

  update(anchor: TooltipAnchor | null, viewportW: number): void {
    if (!anchor) {
      if (this.visible) {
        this.visible = false;
        this.el.classList.remove('visible');
      }
      return;
    }

    const { pet } = anchor;
    const need = xpForNextLevel(pet.level);
    const xp = Number.isFinite(pet.xp) ? Math.max(0, Math.min(need, pet.xp)) : 0;
    const tier = TRUST_TIER_LABELS[trustTier(pet.trust)];
    const key = `${pet.id}|${pet.name}|${pet.level}|${pet.stage}|${xp}|${need}|${tier}`;
    if (key !== this.contentKey) {
      this.contentKey = key;
      // textContent only: pet names are user-provided.
      this.nameEl.textContent = pet.name;
      this.levelEl.textContent = `Lv ${pet.level}`;
      this.stageEl.textContent = `${STAGE_SHORT[pet.stage] ?? pet.stage} · ${tier}`;
      this.barFillEl.style.transform = `scaleX(${xp / need})`;
      this.xpEl.textContent = `${xp} / ${need} XP`;
    }

    // Keep the card inside the viewport horizontally; flip below the spider near the top edge.
    const halfW = 84;
    const x = Math.max(halfW + 8, Math.min(viewportW - halfW - 8, anchor.screenX));
    const above = anchor.screenY - anchor.radiusPx - 12;
    const placeBelow = above < 96;
    const y = placeBelow ? anchor.screenY + anchor.radiusPx + 12 : above;
    this.el.classList.toggle('below', placeBelow);
    // Moved with transform (via custom properties) so following a running spider never triggers layout.
    this.el.style.setProperty('--tt-x', `${Math.round(x)}px`);
    this.el.style.setProperty('--tt-y', `${Math.round(y)}px`);

    if (!this.visible) {
      this.visible = true;
      this.el.classList.add('visible');
    }
  }
}
