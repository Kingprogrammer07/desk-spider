/**
 * Decides when a spider may "say" something in a speech bubble, so bubbles feel alive
 * but never spammy. Pure and clock-injected for tests; the overlay renders the text.
 */
export type BubbleEvent =
  | 'level_up'
  | 'trust_up'
  | 'hungry'
  | 'welcome_back'
  | 'yum'
  | 'called'
  | 'ride'
  | 'scared'
  | 'territory_win'
  | 'territory_yield'
  | 'gift'
  | 'home_built'
  | 'friend_meet'
  | 'bored'
  | 'fact';

/** Milestones are worth interrupting for; chatter is not. */
const IMPORTANT: ReadonlySet<BubbleEvent> = new Set(['level_up', 'trust_up', 'welcome_back']);

/** Minimum seconds before the same spider repeats the same kind of line. */
const REPEAT_COOLDOWN: Record<BubbleEvent, number> = {
  level_up: 0,
  trust_up: 0,
  hungry: 600,
  welcome_back: 300,
  yum: 90,
  called: 20,
  ride: 120,
  scared: 60,
  territory_win: 120,
  territory_yield: 120,
  gift: 600,
  home_built: 600,
  friend_meet: 240,
  bored: 900,
  fact: 600,
};

/** Seconds between any two bubbles of one spider, and across all spiders. */
const PER_SPIDER_GAP = 12;
const GLOBAL_GAP = 4;
/** Important lines that arrive while the user is focused wait at most this long. */
const DEFER_LIMIT = 120;

export interface BubbleRequest {
  petId: string;
  event: BubbleEvent;
  /** The line itself, composed when the event happened (kept for deferred milestones). */
  text?: string;
}

interface Pending extends BubbleRequest {
  sinceSec: number;
}

export class BubbleDirector {
  private lastByKind = new Map<string, number>();
  private lastBySpider = new Map<string, number>();
  private lastAny = -Infinity;
  private deferred: Pending[] = [];

  /**
   * Returns the request if it may be shown now. While the user is focused nothing is
   * shown; important lines are kept for later (`flush`), chatter is dropped.
   */
  offer(req: BubbleRequest, nowSec: number, userFocused: boolean): BubbleRequest | null {
    const shown = userFocused ? null : this.tryShow(req, nowSec);
    // An important line that cannot be shown right now (focus, or another bubble just
    // appeared) waits for `flush` instead of being lost.
    if (!shown && IMPORTANT.has(req.event) && !this.deferred.some((d) => d.petId === req.petId && d.event === req.event)) {
      this.deferred.push({ ...req, sinceSec: nowSec });
    }
    return shown;
  }

  /** Shows one deferred important line once the user is no longer focused. */
  flush(nowSec: number, userFocused: boolean): BubbleRequest | null {
    this.deferred = this.deferred.filter((d) => nowSec - d.sinceSec <= DEFER_LIMIT);
    if (userFocused) return null;
    for (let i = 0; i < this.deferred.length; i++) {
      const shown = this.tryShow(this.deferred[i], nowSec);
      if (shown) {
        this.deferred.splice(i, 1);
        return shown;
      }
    }
    return null;
  }

  private tryShow(req: BubbleRequest, nowSec: number): BubbleRequest | null {
    const kindKey = `${req.petId}:${req.event}`;
    const important = IMPORTANT.has(req.event);
    if (nowSec - (this.lastByKind.get(kindKey) ?? -Infinity) < REPEAT_COOLDOWN[req.event]) return null;
    if (!important && nowSec - (this.lastBySpider.get(req.petId) ?? -Infinity) < PER_SPIDER_GAP) return null;
    if (nowSec - this.lastAny < GLOBAL_GAP) return null;
    this.lastByKind.set(kindKey, nowSec);
    this.lastBySpider.set(req.petId, nowSec);
    this.lastAny = nowSec;
    return req.text === undefined ? { petId: req.petId, event: req.event } : { ...req };
  }
}
