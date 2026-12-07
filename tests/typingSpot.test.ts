import { describe, expect, it } from 'vitest';
import { insideRect } from '../src/engine/focusZone';
import { TYPING_IDLE_SEC, typingSpot } from '../src/engine/typingSpot';

const caret = { x: 400, y: 300, w: 2, h: 20 };

describe('typing spot around the text cursor', () => {
  it('covers the caret and the text to its right, in the +Y-up world', () => {
    const spot = typingSpot(caret, 960, 1)!;
    const caretWorld = { x: 401, y: 960 - 310 };
    expect(insideRect(caretWorld, spot.rect)).toBe(true);
    expect(insideRect({ x: 600, y: caretWorld.y }, spot.rect)).toBe(true);
    expect(insideRect({ x: 400, y: caretWorld.y + 200 }, spot.rect)).toBe(false);
    expect(Math.hypot(spot.x - caretWorld.x, spot.y - caretWorld.y)).toBeLessThan(spot.radius);
  });

  it('only exists while the user is active and an app shows a caret', () => {
    expect(typingSpot(null, 960, 0)).toBeNull();
    expect(typingSpot(caret, 960, TYPING_IDLE_SEC + 1)).toBeNull();
    expect(typingSpot({ ...caret, x: Number.NaN }, 960, 0)).toBeNull();
  });
});
