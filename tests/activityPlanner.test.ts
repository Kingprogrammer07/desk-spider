import { describe, expect, it } from 'vitest';
import {
  type Activity,
  type PlannerContext,
  pickActivity,
  scoreActivities,
} from '../src/engine/activityPlanner';
import { UserActivityTracker } from '../src/engine/userActivity';

const neutral = { boldness: 0.5, curiosity: 0.5, appetite: 0.5, playfulness: 0.5, laziness: 0.5 };

function ctx(over: Partial<PlannerContext> = {}): PlannerContext {
  return {
    stage: 'adult',
    hunger: 70,
    affection: 60,
    trust: 50,
    energy: 80,
    traits: neutral,
    webAffinity: 0.6,
    hour: 14,
    userFocus: 0,
    userIdleSec: 0,
    distToCursor: 300,
    hasEggToGuard: false,
    ledgeNearby: true,
    peekSpotNearby: true,
    canWeave: true,
    distToOwnHub: null,
    peckish: 0.5,
    ...over,
  };
}

function score(list: ReturnType<typeof scoreActivities>, a: Activity): number {
  return list.find((s) => s.activity === a)?.score ?? 0;
}

describe('activity planner', () => {
  it('makes a hungry, lonely spider at night mostly want to sleep', () => {
    const tired = scoreActivities(ctx({ hunger: 10, affection: 10, hour: 2, energy: 20 }));
    const best = [...tired].sort((a, b) => b.score - a.score)[0];
    expect(best.activity).toBe('sleep');
    expect(score(scoreActivities(ctx()), 'sleep')).toBe(0);
  });

  it('keeps out of the way while the user is focused', () => {
    const focused = scoreActivities(ctx({ userFocus: 1 }));
    for (const a of ['perch_by_user', 'watch_user', 'zoomies', 'climb_window'] as const) {
      expect(score(focused, a)).toBe(0);
    }
    expect(score(focused, 'retreat_to_edge')).toBeGreaterThan(0.5);
    expect(score(focused, 'wander')).toBeLessThan(score(scoreActivities(ctx()), 'wander'));
  });

  it('a spider sitting on its own web mostly waits there; one away from it heads back', () => {
    const atHub = scoreActivities(ctx({ distToOwnHub: 5, canWeave: false }));
    expect(score(atHub, 'wait_at_hub')).toBeGreaterThan(score(atHub, 'wander'));
    expect(score(atHub, 'weave_web')).toBe(0);
    expect(score(atHub, 'retreat_to_edge')).toBe(0);
    const away = scoreActivities(ctx({ distToOwnHub: 400, canWeave: false }));
    expect(score(away, 'go_to_web')).toBeGreaterThan(0);
  });

  it('weaves more at night and when peckish', () => {
    const day = score(scoreActivities(ctx({ hour: 13, peckish: 0.2 })), 'weave_web');
    const night = score(scoreActivities(ctx({ hour: 21, peckish: 0.9 })), 'weave_web');
    expect(night).toBeGreaterThan(day * 2);
  });

  it('only bonded-enough spiders seek the user out, and character shifts the odds', () => {
    expect(score(scoreActivities(ctx({ trust: 30 })), 'perch_by_user')).toBe(0);
    const lazy = scoreActivities(ctx({ traits: { ...neutral, laziness: 0.95 } }));
    const busy = scoreActivities(ctx({ traits: { ...neutral, laziness: 0.05 } }));
    expect(score(lazy, 'rest')).toBeGreaterThan(score(busy, 'rest'));
    expect(score(lazy, 'wander')).toBeLessThan(score(busy, 'wander'));
    expect(score(scoreActivities(ctx({ traits: { ...neutral, playfulness: 0.9 } })), 'zoomies')).toBeGreaterThan(0);
  });

  it('draws proportionally to score and never returns a zero-score option', () => {
    const list = [
      { activity: 'groom' as const, score: 1 },
      { activity: 'rest' as const, score: 3 },
    ];
    expect(pickActivity(list, () => 0)).toBe('groom');
    expect(pickActivity(list, () => 0.24)).toBe('groom');
    expect(pickActivity(list, () => 0.26)).toBe('rest');
    expect(pickActivity(list, () => 0.999)).toBe('rest');
    expect(pickActivity([], () => 0.5)).toBe('wander');
  });
});

describe('UserActivityTracker', () => {
  it('builds focus over sustained typing, relaxes afterwards and counts idle time', () => {
    const u = new UserActivityTracker();
    for (let i = 0; i < 25 * 10; i++) u.update(0.1, 0.6, 0);
    expect(u.focus).toBe(1);
    expect(u.idleSec).toBe(0);
    for (let i = 0; i < 15 * 10; i++) u.update(0.1, 0, 0);
    expect(u.focus).toBe(0);
    expect(u.idleSec).toBeCloseTo(15, 5);
    u.update(0.1, 0, 300); // the mouse moved
    expect(u.idleSec).toBe(0);
    u.update(Number.NaN, Number.NaN, Number.NaN);
    expect(Number.isFinite(u.focus) && Number.isFinite(u.idleSec)).toBe(true);
  });
});
