import * as THREE from 'three';
import type { DesktopWindow } from '../shared/types';

export interface WorldWindow {
  id: number;
  left: number;
  right: number;
  top: number; // +Y-up world coordinate
  bottom: number;
  w: number;
  h: number;
  isForeground: boolean;
  zIndex: number;
}

export interface WindowLedge {
  windowId: number;
  kind: 'top' | 'left' | 'right';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  normalX: number;
  normalY: number;
}

export interface PeekSpot {
  windowId: number;
  hideX: number;
  hideY: number;
  edgeX: number;
  edgeY: number;
  peekHeading: number;
}

export function screenWindowToWorld(w: DesktopWindow, screenH: number): WorldWindow {
  const top = screenH - w.y;
  const bottom = screenH - (w.y + w.h);
  return {
    id: w.id,
    left: w.x,
    right: w.x + w.w,
    top,
    bottom,
    w: w.w,
    h: w.h,
    isForeground: w.isForeground,
    zIndex: w.zIndex,
  };
}

export function pointInsideWindow(x: number, y: number, w: WorldWindow, margin = 0): boolean {
  return (
    x >= w.left + margin &&
    x <= w.right - margin &&
    y >= w.bottom + margin &&
    y <= w.top - margin
  );
}

export class WindowWorld {
  readonly occluderGroup = new THREE.Group();
  windows: WorldWindow[] = [];
  screenW = 1707;
  screenH = 960;
  private readonly occluderPool: THREE.Mesh[] = [];
  private readonly occluderGeo = new THREE.PlaneGeometry(1, 1);
  private readonly occluderMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
  });

  sync(rawWindows: DesktopWindow[], screenW: number, screenH: number): void {
    this.screenW = Math.max(320, screenW);
    this.screenH = Math.max(240, screenH);
    this.windows = rawWindows.map((w) => screenWindowToWorld(w, this.screenH));
  }

  getWindowById(id: number): WorldWindow | undefined {
    return this.windows.find((w) => w.id === id);
  }

  isCoveredByHigherWindow(x: number, y: number, ownZIndex: number): boolean {
    for (const w of this.windows) {
      if (w.zIndex < ownZIndex && pointInsideWindow(x, y, w, -2)) {
        return true;
      }
    }
    return false;
  }

  findNearestLedge(x: number, y: number, maxDist = 260): WindowLedge | null {
    let best: WindowLedge | null = null;
    let bestDist = maxDist;

    for (const w of this.windows) {
      if (w.w < 120 || w.h < 60) continue;
      // Top titlebar ledge
      if (w.top > 24 && w.top < this.screenH - 20) {
        const clampedX = Math.max(w.left + 16, Math.min(w.right - 16, x));
        const d = Math.hypot(clampedX - x, w.top - y);
        if (d < bestDist && !this.isCoveredByHigherWindow(clampedX, w.top, w.zIndex)) {
          bestDist = d;
          best = {
            windowId: w.id,
            kind: 'top',
            x1: w.left + 18,
            y1: w.top,
            x2: w.right - 18,
            y2: w.top,
            normalX: 0,
            normalY: 1,
          };
        }
      }

      // Left vertical border
      if (w.left > 24 && w.left < this.screenW - 24) {
        const clampedY = Math.max(w.bottom + 24, Math.min(w.top - 24, y));
        const d = Math.hypot(w.left - x, clampedY - y);
        if (d < bestDist && !this.isCoveredByHigherWindow(w.left, clampedY, w.zIndex)) {
          bestDist = d;
          best = {
            windowId: w.id,
            kind: 'left',
            x1: w.left,
            y1: w.bottom + 24,
            x2: w.left,
            y2: w.top - 24,
            normalX: -1,
            normalY: 0,
          };
        }
      }

      // Right vertical border
      if (w.right > 24 && w.right < this.screenW - 24) {
        const clampedY = Math.max(w.bottom + 24, Math.min(w.top - 24, y));
        const d = Math.hypot(w.right - x, clampedY - y);
        if (d < bestDist && !this.isCoveredByHigherWindow(w.right, clampedY, w.zIndex)) {
          bestDist = d;
          best = {
            windowId: w.id,
            kind: 'right',
            x1: w.right,
            y1: w.bottom + 24,
            x2: w.right,
            y2: w.top - 24,
            normalX: 1,
            normalY: 0,
          };
        }
      }
    }

    return best;
  }

  findPeekSpot(x: number, y: number, maxDist = 340): PeekSpot | null {
    let best: PeekSpot | null = null;
    let bestDist = maxDist;

    for (const w of this.windows) {
      if (w.w < 140 || w.h < 100) continue;
      // Prefer peeking out from right or left edge of foreground/top windows
      const midY = Math.max(w.bottom + 60, Math.min(w.top - 60, y));
      const candidates: PeekSpot[] = [];

      if (w.right < this.screenW - 40) {
        candidates.push({
          windowId: w.id,
          hideX: w.right - 22,
          hideY: midY,
          edgeX: w.right + 14,
          edgeY: midY,
          peekHeading: 0,
        });
      }
      if (w.left > 40) {
        candidates.push({
          windowId: w.id,
          hideX: w.left + 22,
          hideY: midY,
          edgeX: w.left - 14,
          edgeY: midY,
          peekHeading: Math.PI,
        });
      }
      if (w.top < this.screenH - 40) {
        const midX = Math.max(w.left + 60, Math.min(w.right - 60, x));
        candidates.push({
          windowId: w.id,
          hideX: midX,
          hideY: w.top - 20,
          edgeX: midX,
          edgeY: w.top + 14,
          peekHeading: Math.PI * 0.5,
        });
      }

      for (const c of candidates) {
        const d = Math.hypot(c.edgeX - x, c.edgeY - y);
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
    }

    return best;
  }

  /**
   * Updates GPU invisible depth-mask occluder planes at z = -4 so spiders in PEEK_BEHIND (z = -14)
   * clip cleanly against real desktop window edges while normal z >= 0 spiders remain above.
   */
  syncOccluders(activePeekWindowIds: Set<number>): void {
    const occludingWindows = this.windows.filter((w) =>
      activePeekWindowIds.has(w.id),
    );

    while (this.occluderPool.length < occludingWindows.length) {
      const m = new THREE.Mesh(this.occluderGeo, this.occluderMat);
      m.renderOrder = -10;
      this.occluderGroup.add(m);
      this.occluderPool.push(m);
    }

    for (let i = 0; i < this.occluderPool.length; i++) {
      const m = this.occluderPool[i];
      if (i < occludingWindows.length) {
        const w = occludingWindows[i];
        m.visible = true;
        m.position.set(w.left + w.w * 0.5, w.bottom + w.h * 0.5, -4);
        m.scale.set(w.w, w.h, 1);
      } else {
        m.visible = false;
      }
    }
  }

  dispose(): void {
    this.occluderGeo.dispose();
    this.occluderMat.dispose();
  }
}
