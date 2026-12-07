import { describe, expect, it } from 'vitest';
import {
  CALM_CURSOR_SPEED,
  CursorSwipeTracker,
  TOOLTIP_HIDE_RADIUS,
  TOOLTIP_SHOW_RADIUS,
  WEB_CUT_MAX_SEGMENT,
  WEB_CUT_MIN_SPEED,
  computeFleeTarget,
  cursorFleeRadius,
  isCursorThreatening,
  pickTooltipTarget,
} from '../src/engine/cursorInteraction';
import { xpForNextLevel } from '../src/overlay/petTooltip';

describe('cursor flee rules', () => {
  it('shrinks the flee radius as trust grows, within fixed bounds', () => {
    expect(cursorFleeRadius(0)).toBe(150);
    expect(cursorFleeRadius(45)).toBeCloseTo(96);
    expect(cursorFleeRadius(100)).toBe(50);
    expect(cursorFleeRadius(-20)).toBe(150);
    expect(cursorFleeRadius(Number.NaN)).toBe(150);
    expect(cursorFleeRadius(30)).toBeGreaterThan(cursorFleeRadius(60));
  });

  it('lets personality stretch the radius: timid spiders keep more distance, bold ones less', () => {
    expect(cursorFleeRadius(45, 0.5)).toBeCloseTo(cursorFleeRadius(45));
    expect(cursorFleeRadius(45, 0.1)).toBeGreaterThan(cursorFleeRadius(45, 0.5));
    expect(cursorFleeRadius(45, 0.9)).toBeLessThan(cursorFleeRadius(45, 0.5));
    expect(cursorFleeRadius(0, Number.NaN)).toBe(150);
    expect(isCursorThreatening(110, 500, 45, 0.1)).toBe(true);
    expect(isCursorThreatening(110, 500, 45, 0.9)).toBe(false);
  });

  it('treats only hurried cursors inside the radius as a threat', () => {
    expect(isCursorThreatening(60, CALM_CURSOR_SPEED + 1, 20)).toBe(true);
    expect(isCursorThreatening(60, CALM_CURSOR_SPEED, 20)).toBe(false);
    expect(isCursorThreatening(400, 2000, 20)).toBe(false);
    expect(isCursorThreatening(70, 800, 95)).toBe(false);
  });

  it('runs straight away from the cursor in open space', () => {
    const target = computeFleeTarget({ x: 800, y: 500 }, { x: 700, y: 500 }, 1700, 1000, 260);
    expect(target.x).toBeCloseTo(1060);
    expect(target.y).toBeCloseTo(500);
  });

  it('escapes sideways when cornered and never leaves the screen', () => {
    const pos = { x: 60, y: 60 };
    const cursor = { x: 160, y: 160 };
    const target = computeFleeTarget(pos, cursor, 1700, 1000, 260);
    expect(target.x).toBeGreaterThanOrEqual(48);
    expect(target.y).toBeGreaterThanOrEqual(48);
    expect(target.x).toBeLessThanOrEqual(1652);
    expect(target.y).toBeLessThanOrEqual(952);
    expect(Math.hypot(target.x - cursor.x, target.y - cursor.y)).toBeGreaterThan(Math.hypot(pos.x - cursor.x, pos.y - cursor.y));
  });

  it('picks a stable direction when the cursor sits exactly on the spider', () => {
    const target = computeFleeTarget({ x: 500, y: 500 }, { x: 500, y: 500 }, 1700, 1000, 200);
    expect(Number.isFinite(target.x) && Number.isFinite(target.y)).toBe(true);
    expect(Math.hypot(target.x - 500, target.y - 500)).toBeGreaterThan(150);
  });
});

describe('CursorSwipeTracker', () => {
  it('emits a segment only for fast, plausible swipes while enabled', () => {
    const t = new CursorSwipeTracker();
    expect(t.update(100, 100, 2000, true)).toBeNull(); // first sample
    expect(t.update(160, 100, 2000, true)).toEqual({ from: { x: 100, y: 100 }, to: { x: 160, y: 100 } });
    expect(t.update(170, 100, WEB_CUT_MIN_SPEED - 1, true)).toBeNull(); // calm pointing
    expect(t.update(170 + WEB_CUT_MAX_SEGMENT + 10, 100, 5000, true)).toBeNull(); // teleport
    expect(t.update(700, 140, 2000, false)).toBeNull(); // not in passive mode
  });

  it('starts fresh after reset so a resumed overlay cannot slice across the screen', () => {
    const t = new CursorSwipeTracker();
    t.update(0, 0, 2000, true);
    t.reset();
    expect(t.update(50, 0, 2000, true)).toBeNull();
  });
});

describe('pickTooltipTarget', () => {
  const spiders = [
    { id: 'a', x: 100, y: 100 },
    { id: 'b', x: 600, y: 100 },
  ];

  it('shows the nearest spider inside the show radius and nothing outside it', () => {
    expect(pickTooltipTarget({ x: 150, y: 120 }, spiders, null)?.id).toBe('a');
    expect(pickTooltipTarget({ x: 350, y: 400 }, spiders, null)).toBeNull();
    expect(pickTooltipTarget({ x: 0, y: 0 }, [], null)).toBeNull();
  });

  it('keeps the current card between the show and hide radii (no flicker)', () => {
    const between = (TOOLTIP_SHOW_RADIUS + TOOLTIP_HIDE_RADIUS) / 2;
    const cursor = { x: 100 + between, y: 100 };
    expect(pickTooltipTarget(cursor, spiders, null)).toBeNull();
    expect(pickTooltipTarget(cursor, spiders, 'a')?.id).toBe('a');
  });

  it('hands the card to another spider once it is clearly nearer', () => {
    expect(pickTooltipTarget({ x: 560, y: 100 }, spiders, 'a')?.id).toBe('b');
  });
});

describe('xpForNextLevel', () => {
  it('matches the Rust level-up threshold (level * 5)', () => {
    expect(xpForNextLevel(1)).toBe(5);
    expect(xpForNextLevel(7)).toBe(35);
    expect(xpForNextLevel(0)).toBe(1);
  });
});
