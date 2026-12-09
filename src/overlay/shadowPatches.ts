import * as THREE from 'three';

/**
 * Desk shadows drawn only where something casts one. The overlay used to receive shadows
 * on one plane covering the whole desktop, so every pixel of a 2560x1440 screen ran the
 * soft-shadow lookup every frame (mostly on the integrated GPU) just to darken the few
 * spots under the spiders. Now each caster gets a small shadow-receiving square under it
 * (overlapping squares are merged, so no pixel is shaded twice).
 */
export interface ShadowCaster {
  x: number;
  y: number;
  /** Height above the desk (world units = px); the shadow falls away from the light by z. */
  z: number;
  /** Rough diameter of the caster in px. */
  size: number;
}

export interface ShadowPatch {
  cx: number;
  cy: number;
  side: number;
}

/** Room around the shadow for the soft (PCF) edge. */
const EDGE_PAD = 24;

/**
 * Where a caster's shadow lands and how big a square covers it. `drift` is how far the
 * shadow moves per unit of height (light direction xy / z, pointing away from the light).
 */
export function patchFor(c: ShadowCaster, drift: { x: number; y: number }): ShadowPatch {
  const z = Math.max(0, c.z);
  const sx = drift.x * z;
  const sy = drift.y * z;
  return {
    cx: c.x + sx / 2,
    cy: c.y + sy / 2,
    side: c.size + 2 * Math.max(Math.abs(sx), Math.abs(sy)) + EDGE_PAD,
  };
}

/** Axis-aligned area a shadow square (or several merged ones) covers. */
export interface PatchRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Joins overlapping patches into their bounding rectangles until none overlap. Two
 * overlapping receivers would each draw the same shadow pixels and darken them twice.
 */
export function mergePatches(patches: readonly ShadowPatch[]): PatchRect[] {
  const rects: PatchRect[] = patches.map((p) => ({
    minX: p.cx - p.side / 2,
    minY: p.cy - p.side / 2,
    maxX: p.cx + p.side / 2,
    maxY: p.cy + p.side / 2,
  }));
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < rects.length && !merged; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        if (a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY) {
          rects[i] = {
            minX: Math.min(a.minX, b.minX),
            minY: Math.min(a.minY, b.minY),
            maxX: Math.max(a.maxX, b.maxX),
            maxY: Math.max(a.maxY, b.maxY),
          };
          rects.splice(j, 1);
          merged = true;
          break;
        }
      }
    }
  }
  return rects;
}

/** Shadow drift per unit height for a directional light at `light` aimed at `target`. */
export function shadowDrift(light: THREE.Vector3, target: THREE.Vector3): { x: number; y: number } {
  const dz = Math.max(1e-3, light.z - target.z);
  return { x: -(light.x - target.x) / dz, y: -(light.y - target.y) / dz };
}

export class ShadowPatches {
  private readonly geo = new THREE.PlaneGeometry(1, 1);
  private readonly mat: THREE.ShadowMaterial;
  private readonly pool: THREE.Mesh[] = [];
  private drift = { x: 0, y: 0 };

  constructor(
    private readonly scene: THREE.Scene,
    opacity: number,
  ) {
    this.mat = new THREE.ShadowMaterial({ opacity });
  }

  setLight(light: THREE.Vector3, target: THREE.Vector3): void {
    this.drift = shadowDrift(light, target);
  }

  update(casters: readonly ShadowCaster[]): void {
    const rects = mergePatches(casters.map((c) => patchFor(c, this.drift)));
    while (this.pool.length < rects.length) {
      const mesh = new THREE.Mesh(this.geo, this.mat);
      mesh.receiveShadow = true;
      mesh.renderOrder = -5;
      this.scene.add(mesh);
      this.pool.push(mesh);
    }
    this.pool.forEach((mesh, i) => {
      const r = rects[i];
      mesh.visible = r !== undefined;
      if (!r) return;
      mesh.position.set((r.minX + r.maxX) / 2, (r.minY + r.maxY) / 2, 0);
      mesh.scale.set(r.maxX - r.minX, r.maxY - r.minY, 1);
    });
  }

  dispose(): void {
    for (const mesh of this.pool) this.scene.remove(mesh);
    this.geo.dispose();
    this.mat.dispose();
  }
}

/** Shadow map resolution: enough for the fitted frustum below to match the old 2048 map. */
export const SHADOW_MAP_SIZE = 1024;
const FRUSTUM_PAD = 60;
const MIN_HALF = 180;
/** Frustum size steps (px), so it does not resize (and shimmer) every frame. */
const HALF_STEP = 64;

export interface ShadowFrustum {
  cx: number;
  cy: number;
  /** Half-width of the square shadow camera, in world px. */
  half: number;
}

/**
 * The smallest square shadow camera around every caster (a circle bound, so it holds for
 * any light direction). The full-screen camera spread a 2048 map over the whole desktop;
 * fitted to where the spiders are, a 1024 map gives the same or sharper shadows. The
 * centre snaps to whole shadow texels so edges do not crawl as spiders move.
 */
export function fitShadowFrustum(casters: readonly ShadowCaster[], drift: { x: number; y: number }): ShadowFrustum | null {
  if (casters.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of casters) {
    const p = patchFor(c, drift);
    minX = Math.min(minX, p.cx - p.side / 2);
    maxX = Math.max(maxX, p.cx + p.side / 2);
    minY = Math.min(minY, p.cy - p.side / 2);
    maxY = Math.max(maxY, p.cy + p.side / 2);
  }
  const radius = Math.hypot(maxX - minX, maxY - minY) / 2 + FRUSTUM_PAD;
  const half = Math.max(MIN_HALF, Math.ceil(radius / HALF_STEP) * HALF_STEP);
  const texel = (2 * half) / SHADOW_MAP_SIZE;
  return {
    cx: Math.round((minX + maxX) / 2 / texel) * texel,
    cy: Math.round((minY + maxY) / 2 / texel) * texel,
    half,
  };
}
