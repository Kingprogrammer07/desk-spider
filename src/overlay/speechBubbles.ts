/**
 * Comic-style speech bubbles that float above spiders on the desktop overlay.
 * Pointer-transparent (the overlay must stay click-through, AGENTS.md §3) and moved
 * with transforms only. Text is set with textContent (pet names are user-provided).
 */
interface ActiveBubble {
  el: HTMLDivElement;
  hideAtMs: number;
  /** Measured once per text so following the spider never forces layout. */
  width: number;
  height: number;
}

/** Reading time: a base plus ~60 ms per character, capped. */
export function bubbleDurationMs(text: string): number {
  return Math.min(9000, 2200 + text.length * 60);
}

export class SpeechBubbles {
  private readonly active = new Map<string, ActiveBubble>();

  constructor(private readonly parent: HTMLElement) {}

  show(petId: string, text: string, nowMs: number): void {
    let bubble = this.active.get(petId);
    if (!bubble) {
      const el = document.createElement('div');
      el.className = 'speech-bubble';
      el.setAttribute('aria-hidden', 'true');
      this.parent.appendChild(el);
      bubble = { el, hideAtMs: 0, width: 0, height: 0 };
      this.active.set(petId, bubble);
    }
    bubble.el.textContent = text;
    bubble.hideAtMs = nowMs + bubbleDurationMs(text);
    bubble.width = bubble.el.offsetWidth;
    bubble.height = bubble.el.offsetHeight;
    // Restart the pop-in animation.
    bubble.el.classList.remove('visible');
    void bubble.el.offsetWidth;
    bubble.el.classList.add('visible');
  }

  /**
   * Keeps each bubble over its spider. `anchorOf` returns the spider's head in CSS
   * pixels (top-left origin) or null when the spider is gone or hidden.
   */
  update(nowMs: number, viewportW: number, anchorOf: (petId: string) => { x: number; y: number; r: number } | null): void {
    for (const [petId, bubble] of this.active) {
      const anchor = anchorOf(petId);
      if (!anchor || nowMs >= bubble.hideAtMs) {
        bubble.el.remove();
        this.active.delete(petId);
        continue;
      }
      // Tail sits 12 px from the bubble's left edge; keep the whole bubble on screen.
      const x = Math.max(20, Math.min(viewportW - bubble.width + 4, anchor.x + anchor.r * 0.6));
      const above = anchor.y - anchor.r - 8;
      const below = above - bubble.height < 8;
      const y = below ? anchor.y + anchor.r + 8 : above;
      bubble.el.classList.toggle('below', below);
      bubble.el.style.setProperty('--bx', `${Math.round(x)}px`);
      bubble.el.style.setProperty('--by', `${Math.round(y)}px`);
    }
  }

  isShowing(petId: string): boolean {
    return this.active.has(petId);
  }
}
