import * as THREE from 'three';
import { type PlayBounds, pointInBounds, resolvePlayBounds } from './playZone';
import type { PetProfile, SpiderSpeciesId } from '../shared/types';

interface HomeVisual {
  species: SpiderSpeciesId;
  xNorm: number;
  yNorm: number;
  boundsSig: string;
  group: THREE.Group;
  canopyMesh: THREE.Mesh;
  threads: THREE.LineSegments;
}

/**
 * Lightweight species-authentic retreats ("uya / chodir / in") tucked into screen corners.
 * Anchors all silk directly to the nearest desktop corner edge with zero shadows and no UI-like circular discs.
 */
export class HomeRetreatSystem {
  readonly group = new THREE.Group();
  private readonly homes = new Map<string, HomeVisual>();

  hasHome(petId: string): boolean {
    return this.homes.has(petId);
  }

  syncFromConfig(
    pets: readonly PetProfile[],
    screenW: number,
    screenH: number,
    activeWebOwners?: ReadonlySet<string>,
    bounds?: PlayBounds,
  ): void {
    const b = bounds ?? resolvePlayBounds(null, screenW, screenH);
    const boundsSig = `${Math.round(b.left)}:${Math.round(b.bottom)}:${Math.round(b.right)}:${Math.round(b.top)}`;
    const active = new Set<string>();
    for (const pet of pets) {
      const xn = pet.homeXNorm;
      const yn = pet.homeYNorm;
      if (typeof xn !== 'number' || typeof yn !== 'number' || !Number.isFinite(xn) || !Number.isFinite(yn)) {
        continue;
      }
      // A web-building black widow with a live capture web rests in her real WebSystem cobweb instead.
      if (pet.species === 'black_widow' && activeWebOwners?.has(pet.id)) {
        continue;
      }
      const px = xn * screenW;
      const py = yn * screenH;
      if (b.custom && !pointInBounds(px, py, b, 6)) {
        continue;
      }
      active.add(pet.id);
      const existing = this.homes.get(pet.id);
      if (
        existing &&
        existing.species === pet.species &&
        existing.boundsSig === boundsSig &&
        Math.abs(existing.xNorm - xn) < 1e-4 &&
        Math.abs(existing.yNorm - yn) < 1e-4
      ) {
        existing.group.position.set(px, py, 0.5);
        continue;
      }
      if (existing) {
        this.group.remove(existing.group);
        this.disposeHome(existing);
      }
      const created = this.createHomeVisual(pet.species, xn, yn, px, py, b, boundsSig);
      this.homes.set(pet.id, created);
      this.group.add(created.group);
    }

    for (const [id, entry] of this.homes.entries()) {
      if (!active.has(id)) {
        this.group.remove(entry.group);
        this.disposeHome(entry);
        this.homes.delete(id);
      }
    }
  }

  private createHomeVisual(
    species: SpiderSpeciesId,
    xNorm: number,
    yNorm: number,
    px: number,
    py: number,
    b: PlayBounds,
    boundsSig: string,
  ): HomeVisual {
    const grp = new THREE.Group();
    grp.position.set(px, py, 0.5);

    const isTent = species === 'jumping';
    const isDen = species === 'wolf';

    // Anchor geometry to the physical enclosure corner apex in local coordinates.
    const leftSide = px < (b.left + b.right) * 0.5;
    const bottomSide = py < (b.bottom + b.top) * 0.5;
    const cx = (leftSide ? b.left + 6 : b.right - 6) - px;
    const cy = (bottomSide ? b.bottom + 6 : b.top - 6) - py;
    const dirX = leftSide ? 1 : -1;
    const dirY = bottomSide ? 1 : -1;
    const reachX = Math.min(isTent ? 115 : isDen ? 88 : 108, b.w * 0.38);
    const reachY = Math.min(isTent ? 98 : isDen ? 74 : 96, b.h * 0.38);

    // Concave organic corner triangle fan anchored at (cx, cy) along both border walls
    const wallX = cx + dirX * reachX;
    const wallY = cy + dirY * reachY;
    const dip = isDen ? 0.34 : isTent ? 0.36 : 0.28;
    const midX = cx + dirX * reachX * dip;
    const midY = cy + dirY * reachY * dip;
    const fanPositions = new Float32Array([
      cx, cy, 0.2,
      wallX, cy, 0.2,
      midX, midY, isTent ? 4.5 : 0.3,
      cx, cy, 0.2,
      midX, midY, isTent ? 4.5 : 0.3,
      cx, wallY, 0.2,
    ]);
    const canopyGeo = new THREE.BufferGeometry();
    canopyGeo.setAttribute('position', new THREE.BufferAttribute(fanPositions, 3));

    const canopyMat = new THREE.MeshBasicMaterial({
      color: isDen ? 0x1e261f : 0xf1f5f9,
      transparent: true,
      opacity: isDen ? 0.28 : isTent ? 0.16 : 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
    canopyMesh.castShadow = false;
    canopyMesh.receiveShadow = false;
    canopyMesh.frustumCulled = false;
    grp.add(canopyMesh);

    // Asymmetric natural corner silk strands spanning wall-to-wall and to the resting pocket (0, 0)
    const pts: number[] = [];
    const spanT = isDen ? [0.42, 0.7, 0.95] : [0.22, 0.42, 0.62, 0.8, 0.98];
    for (const t of spanT) {
      pts.push(cx + dirX * reachX * t, cy, 0.25);
      pts.push(cx, cy + dirY * reachY * (1.08 - t * 0.85), 0.25);
    }
    const anchorCount = isDen ? 4 : 6;
    for (let i = 0; i < anchorCount; i++) {
      const u = (i + 0.5) / anchorCount;
      const wx = i % 2 === 0 ? cx + dirX * reachX * u : cx;
      const wy = i % 2 === 0 ? cy : cy + dirY * reachY * u;
      pts.push(wx, wy, 0.25);
      pts.push(0, 0, isTent ? 3.5 : 0.4);
    }

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: isDen ? 0x64748b : 0xe2e8f0,
      transparent: true,
      opacity: isDen ? 0.3 : 0.52,
      depthWrite: false,
    });
    const threads = new THREE.LineSegments(lineGeo, lineMat);
    threads.frustumCulled = false;
    grp.add(threads);

    return { species, xNorm, yNorm, boundsSig, group: grp, canopyMesh, threads };
  }

  private disposeHome(h: HomeVisual): void {
    h.canopyMesh.geometry.dispose();
    (h.canopyMesh.material as THREE.Material).dispose();
    h.threads.geometry.dispose();
    (h.threads.material as THREE.Material).dispose();
  }

  dispose(): void {
    for (const h of this.homes.values()) {
      this.group.remove(h.group);
      this.disposeHome(h);
    }
    this.homes.clear();
  }
}
