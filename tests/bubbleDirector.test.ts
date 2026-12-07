import { describe, expect, it } from 'vitest';
import { BubbleDirector } from '../src/engine/bubbleDirector';
import { bubbleDurationMs } from '../src/overlay/speechBubbles';

describe('BubbleDirector', () => {
  it('lets a spider speak, then keeps chatter from repeating too soon', () => {
    const d = new BubbleDirector();
    expect(d.offer({ petId: 'a', event: 'yum' }, 100, false)).not.toBeNull();
    expect(d.offer({ petId: 'a', event: 'yum' }, 150, false)).toBeNull(); // 90 s cooldown
    expect(d.offer({ petId: 'a', event: 'yum' }, 200, false)).not.toBeNull();
  });

  it('spaces bubbles per spider and across spiders', () => {
    const d = new BubbleDirector();
    expect(d.offer({ petId: 'a', event: 'called' }, 0, false)).not.toBeNull();
    expect(d.offer({ petId: 'b', event: 'called' }, 1, false)).toBeNull(); // global 4 s gap
    expect(d.offer({ petId: 'b', event: 'called' }, 5, false)).not.toBeNull();
    expect(d.offer({ petId: 'a', event: 'ride' }, 9, false)).toBeNull(); // same spider, 12 s gap
  });

  it('stays silent while the user is focused, saving milestones for later', () => {
    const d = new BubbleDirector();
    expect(d.offer({ petId: 'a', event: 'yum' }, 0, true)).toBeNull();
    expect(d.offer({ petId: 'a', event: 'level_up' }, 1, true)).toBeNull();
    expect(d.flush(30, true)).toBeNull();
    expect(d.flush(31, false)).toEqual({ petId: 'a', event: 'level_up' });
    expect(d.flush(40, false)).toBeNull(); // chatter was dropped, not queued
  });

  it('does not lose a milestone that collides with another bubble, but expires stale ones', () => {
    const d = new BubbleDirector();
    d.offer({ petId: 'a', event: 'called' }, 0, false);
    expect(d.offer({ petId: 'b', event: 'level_up' }, 1, false)).toBeNull();
    expect(d.flush(6, false)).toEqual({ petId: 'b', event: 'level_up' });
    d.offer({ petId: 'c', event: 'trust_up' }, 10, true);
    expect(d.flush(200, false)).toBeNull(); // waited longer than 120 s
  });

  it('gives longer lines more reading time, within limits', () => {
    expect(bubbleDurationMs('Yum!')).toBeLessThan(bubbleDurationMs('x'.repeat(80)));
    expect(bubbleDurationMs('x'.repeat(1000))).toBe(9000);
  });
});
