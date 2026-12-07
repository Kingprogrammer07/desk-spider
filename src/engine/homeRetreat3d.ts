import * as THREE from 'three';
import type { PetProfile, SpiderSpeciesId } from '../shared/types';

interface HomeVisual {
  species: SpiderSpeciesId;
  xNorm: number;
  yNorm: number;
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  canopyMesh: THREE.Mesh;
  threads: THREE.LineSegments;
}

/**
 * Lightweight species-authentic retreats ("uya / chodir / in") on the desktop overlay.
 * Uses shared small unit geometries and disables shadows so up to 5 homes add negligible GPU cost.
 */
export class HomeRetreatSystem {
  readonly group = new THREE.Group();
  private readonly homes = new Map<string, HomeVisual>();

  private readonly ringGeo = new THREE.RingGeometry(15, 22, 20);
  private readonly canopyGeo = new THREE.CircleGeometry(18, 16);

  hasHome(petId: string): boolean {
    return this.homes.has(petId);
  }

  syncFromConfig(pets: readonly PetProfile[], screenW: number, screenH: number): void {
    const active = new Set<string>();
    for (const pet of pets) {
      const xn = pet.homeXNorm;
      const yn = pet.homeYNorm;
      if (typeof xn !== 'number' || typeof yn !== 'number' || !Number.isFinite(xn) || !Number.isFinite(yn)) {
        continue;
      }
      active.add(pet.id);
      const px = xn * screenW;
      const py = yn * screenH;
      const existing = this.homes.get(pet.id);
      if (existing && existing.species === pet.species) {
        existing.xNorm = xn;
        existing.yNorm = yn;
        existing.group.position.set(px, py, 0.5);
        continue;
      }
      if (existing) {
        this.group.remove(existing.group);
        this.disposeHome(existing);
      }
      const created = this.createHomeVisual(pet.species, xn, yn, px, py);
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
  ): HomeVisual {
    const grp = new THREE.Group();
    grp.position.set(px, py, 0.5);

    const isTent = species === 'jumping';
    const isDen = species === 'wolf';

    const ringMat = new THREE.MeshBasicMaterial({
      color: isDen ? 0x3f4a3c : 0xe2e8f0,
      transparent: true,
      opacity: isDen ? 0.42 : 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(this.ringGeo, ringMat);
    ringMesh.castShadow = false;
    ringMesh.receiveShadow = false;
    ringMesh.scale.setScalar(isDen ? 1.12 : isTent ? 0.92 : 0.72);
    grp.add(ringMesh);

    const canopyMat = new THREE.MeshBasicMaterial({
      color: isDen ? 0x18201a : 0xf1f5f9,
      transparent: true,
      opacity: isDen ? 0.32 : isTent ? 0.22 : 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const canopyMesh = new THREE.Mesh(this.canopyGeo, canopyMat);
    canopyMesh.castShadow = false;
    canopyMesh.receiveShadow = false;
    canopyMesh.position.z = isDen ? 0.1 : 3.2;
    canopyMesh.scale.set(isTent ? 1.18 : 0.96, isTent ? 0.78 : 0.96, 1);
    grp.add(canopyMesh);

    // Fine radial silk guy-lines (silk tent canopy for jumping, corner anchor threads for wolf/widow)
    const count = isTent ? 10 : isDen ? 6 : 8;
    const pts: number[] = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.2;
      const rInner = isTent ? 8 : 11;
      const rOuter = isTent ? 28 + (i % 2) * 8 : isDen ? 24 + (i % 3) * 5 : 22;
      const zInner = isTent ? 6 : 0.4;
      pts.push(Math.cos(a) * rInner, Math.sin(a) * rInner, zInner);
      pts.push(Math.cos(a) * rOuter, Math.sin(a) * rOuter, 0.2);
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: isDen ? 0x94a3b8 : 0xf8fafc,
      transparent: true,
      opacity: isDen ? 0.28 : 0.48,
      depthWrite: false,
    });
    const threads = new THREE.LineSegments(lineGeo, lineMat);
    grp.add(threads);

    return { species, xNorm, yNorm, group: grp, ringMesh, canopyMesh, threads };
  }

  private disposeHome(h: HomeVisual): void {
    (h.ringMesh.material as THREE.Material).dispose();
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
    this.ringGeo.dispose();
    this.canopyGeo.dispose();
  }
}
