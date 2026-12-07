import * as THREE from 'three';

/**
 * Desk shadows drawn only where something casts one. The overlay used to receive shadows
 * on one plane covering the whole desktop, so every pixel of a 2560x1440 screen ran the
 * soft-shadow lookup every frame (mostly on the integrated GPU) just to darken the few
 * spots under the spiders. Now each caster gets a small shadow-receiving square under it.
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
    // Overlapping squares are coplanar: the strict depth test lets only the first one draw
    // a given pixel, so two nearby spiders do not darken the shadow twice.
    this.mat.depthFunc = THREE.LessDepth;
  }

  setLight(light: THREE.Vector3, target: THREE.Vector3): void {
    this.drift = shadowDrift(light, target);
  }

  update(casters: readonly ShadowCaster[]): void {
    while (this.pool.length < casters.length) {
      const mesh = new THREE.Mesh(this.geo, this.mat);
      mesh.receiveShadow = true;
      mesh.renderOrder = -5;
      this.scene.add(mesh);
      this.pool.push(mesh);
    }
    this.pool.forEach((mesh, i) => {
      const c = casters[i];
      mesh.visible = c !== undefined;
      if (!c) return;
      const p = patchFor(c, this.drift);
      mesh.position.set(p.cx, p.cy, 0);
      mesh.scale.set(p.side, p.side, 1);
    });
  }

  dispose(): void {
    for (const mesh of this.pool) this.scene.remove(mesh);
    this.geo.dispose();
    this.mat.dispose();
  }
}
