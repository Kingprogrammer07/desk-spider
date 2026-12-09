import { describe, expect, it } from 'vitest';
import { resolvePlayBounds } from '../src/engine/playZone';
import { findWebSite, listWebSites } from '../src/engine/webSites';
import type { WorldWindow } from '../src/engine/windowWorld';

const SW = 1707;
const SH = 960;

function win(id: number, left: number, bottom: number, w: number, h: number): WorldWindow {
  return { id, left, right: left + w, bottom, top: bottom + h, w, h, isForeground: true, zIndex: 0 };
}

/** True when the point rests on a screen edge or on a window side (within a few px). */
function onSupport(x: number, y: number, windows: WorldWindow[]): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) <= 13;
  if (near(x, 0) || near(x, SW) || near(y, 0) || near(y, SH)) return true;
  return windows.some(
    (w) =>
      ((near(x, w.left) || near(x, w.right)) && y >= w.bottom - 2 && y <= w.top + 2) ||
      ((near(y, w.bottom) || near(y, w.top)) && x >= w.left - 2 && x <= w.right + 2),
  );
}

describe('web sites', () => {
  it('offers only the four screen corners on an empty desktop', () => {
    const sites = listWebSites(SW, SH, []);
    expect(sites).toHaveLength(4);
    expect(sites.every((s) => s.kind === 'screen_corner')).toBe(true);
  });

  it('anchors every web on a solid support, never in open air', () => {
    const windows = [win(1, 220, 200, 700, 500), win(2, 1100, 150, 400, 600)];
    for (const site of listWebSites(SW, SH, windows)) {
      for (const a of site.anchors) {
        expect(onSupport(a.x, a.y, windows)).toBe(true);
      }
    }
  });

  it('spans the gap between a window side and the screen edge, pinned to the window', () => {
    const w = win(7, 200, 200, 700, 500);
    const span = listWebSites(SW, SH, [w]).find((s) => s.kind === 'gap_span' && s.hubX < 200);
    expect(span).toBeDefined();
    expect(span!.anchors.some((a) => a.windowId === 7)).toBe(true);
    expect(span!.anchors.some((a) => a.windowId === undefined && a.x < 5)).toBe(true);
    // Window anchors carry offsets that reproduce their position (see WebSystem.step)
    for (const a of span!.anchors.filter((x) => x.windowId === 7)) {
      expect(w.left + a.winOffsetX!).toBeCloseTo(a.x);
      expect(w.bottom + a.winOffsetY!).toBeCloseTo(a.y);
    }
  });

  it('skips gaps that are too narrow or too wide to bridge', () => {
    const narrow = listWebSites(SW, SH, [win(1, 40, 200, 700, 500)]).filter((s) => s.kind === 'gap_span' && s.hubX < 40);
    const wide = listWebSites(SW, SH, [win(1, 600, 200, 500, 500)]).filter((s) => s.kind === 'gap_span' && s.hubX < 600);
    expect(narrow).toHaveLength(0);
    expect(wide).toHaveLength(0);
  });

  it('bridges two windows standing side by side but not a gap another window fills', () => {
    const a = win(1, 100, 200, 500, 500);
    const b = win(2, 800, 200, 500, 500);
    expect(listWebSites(SW, SH, [a, b]).some((s) => s.kind === 'gap_span' && s.hubX > 600 && s.hubX < 800)).toBe(true);
    const filler = win(3, 620, 300, 160, 300);
    expect(listWebSites(SW, SH, [a, b, filler]).some((s) => s.kind === 'gap_span' && s.hubX > 600 && s.hubX < 800)).toBe(false);
  });

  it('picks the nearest free site and skips ones that already hold a web', () => {
    const first = findWebSite(100, 100, SW, SH, [], []);
    expect(first!.hubX).toBeLessThan(300);
    expect(first!.hubY).toBeLessThan(300);
    const second = findWebSite(100, 100, SW, SH, [], [{ centerX: first!.hubX, centerY: first!.hubY }]);
    expect(Math.hypot(second!.hubX - first!.hubX, second!.hubY - first!.hubY)).toBeGreaterThan(300);
  });

  it('returns null when every supported spot is taken', () => {
    const taken = listWebSites(SW, SH, []).map((s) => ({ centerX: s.hubX, centerY: s.hubY }));
    expect(findWebSite(800, 480, SW, SH, [], taken)).toBeNull();
  });

  it('drops corners hidden under a maximised window', () => {
    const maximised = win(1, -8, -8, SW + 16, SH + 16);
    expect(listWebSites(SW, SH, [maximised]).filter((s) => s.kind === 'screen_corner')).toHaveLength(0);
  });

  it('rejects a span whose end is covered by a third window, not only its hub', () => {
    const a = win(1, 100, 100, 200, 600); // right side at x=300
    const b = win(2, 500, 100, 300, 600); // left side at x=500
    const spanBetween = (ws: WorldWindow[]) =>
      listWebSites(SW, SH, ws).some((s) => s.kind === 'gap_span' && s.hubX > 300 && s.hubX < 500 && s.hubY > 150);
    expect(spanBetween([a, b])).toBe(true);
    const coversLowerEnd = win(3, 280, 100, 240, 220); // overlaps the gap's lower anchors only
    expect(spanBetween([a, b, coversLowerEnd])).toBe(false);
  });

  it('keeps every anchor on screen when windows hang past the screen edge', () => {
    const tallA = win(1, 100, 500, 300, 900); // top at 1400, far above the 960 px screen
    const tallB = win(2, 600, 500, 300, 900);
    for (const site of listWebSites(SW, SH, [tallA, tallB])) {
      for (const a of site.anchors) {
        expect(a.y).toBeGreaterThanOrEqual(0);
        expect(a.y).toBeLessThanOrEqual(SH);
      }
    }
  });

  it('spans large ~320 px desktop corners for black widows on standard monitors', () => {
    const topLeft = listWebSites(SW, SH, []).find((s) => s.kind === 'screen_corner' && s.hubX < 250 && s.hubY > SH - 250);
    expect(topLeft).toBeDefined();
    expect(Math.max(...topLeft!.anchors.map((a) => a.x))).toBe(320);
  });

  it('uses custom playZone corners as enclosure walls even if background windows sit behind it', () => {
    const maximised = win(1, -8, -8, SW + 16, SH + 16);
    const bounds = resolvePlayBounds({ xNorm: 0.6, yNorm: 0.2, wNorm: 0.35, hNorm: 0.6 }, SW, SH);
    const sites = listWebSites(SW, SH, [maximised], bounds).filter((s) => s.kind === 'screen_corner');
    expect(sites).toHaveLength(4);
    for (const s of sites) {
      expect(s.hubX).toBeGreaterThanOrEqual(bounds.left);
      expect(s.hubX).toBeLessThanOrEqual(bounds.right);
      expect(s.hubY).toBeGreaterThanOrEqual(bounds.bottom);
      expect(s.hubY).toBeLessThanOrEqual(bounds.top);
    }
  });
});
