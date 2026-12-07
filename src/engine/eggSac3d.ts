import * as THREE from 'three';
import type { EggSacRecord } from '../shared/types';
import { getSpeciesSpec } from '../shared/species';

interface RenderedEggSac {
  record: EggSacRecord;
  group: THREE.Group;
  sacMesh: THREE.Mesh;
  embryoCore: THREE.Mesh;
  ringHalo: THREE.Mesh;
  guys: THREE.LineSegments;
  phase: number;
}

interface ShimmerMote {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
}

/**
 * Renders 3D spun-silk Egg Sacs anchored on the desktop overlay plus subtle warm
 * silk/pollen shimmer motes on affectionate petting and hatching moments.
 */
export class EggSacSystem {
  readonly group = new THREE.Group();
  private readonly sacs = new Map<string, RenderedEggSac>();
  private readonly motes: ShimmerMote[] = [];

  private readonly sacGeo = new THREE.SphereGeometry(13, 18, 14);
  private readonly coreGeo = new THREE.SphereGeometry(6.5, 12, 10);
  private readonly haloGeo = new THREE.RingGeometry(15, 19, 28);
  private readonly moteGeo = new THREE.SphereGeometry(2.1, 6, 5);

  /** Where each egg sac sits (for its desk shadow). */
  positions(): Array<{ x: number; y: number; z: number }> {
    return [...this.sacs.values()].map((s) => ({ x: s.group.position.x, y: s.group.position.y, z: s.group.position.z }));
  }

  syncFromConfig(eggs: EggSacRecord[], screenW: number, screenH: number): void {
    const activeIds = new Set<string>();
    for (const e of eggs) {
      activeIds.add(e.id);
      const px = e.xNorm * screenW;
      const py = e.yNorm * screenH;
      const existing = this.sacs.get(e.id);
      if (existing) {
        existing.record = e;
        existing.group.position.set(px, py, 2);
      } else {
        this.sacs.set(e.id, this.createEggVisual(e, px, py));
      }
    }

    for (const [id, entry] of this.sacs.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(entry.group);
        this.disposeEggEntry(entry);
        this.sacs.delete(id);
      }
    }
  }

  private createEggVisual(record: EggSacRecord, px: number, py: number): RenderedEggSac {
    const grp = new THREE.Group();
    grp.position.set(px, py, 2);

    const spec = getSpeciesSpec(record.species);
    const sacMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#f7f2e7'),
      roughness: 0.78,
      metalness: 0.0,
      sheen: 0.9,
      sheenColor: new THREE.Color('#fde68a'),
      transparent: true,
      opacity: 0.92,
      transmission: 0.15,
    });
    const sacMesh = new THREE.Mesh(this.sacGeo, sacMat);
    sacMesh.castShadow = true;
    sacMesh.scale.set(1.08, 0.96, 0.85);
    grp.add(sacMesh);

    const embryoMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(spec.accentColorHex || '#f59e0b'),
      transparent: true,
      opacity: 0.45,
    });
    const embryoCore = new THREE.Mesh(this.coreGeo, embryoMat);
    grp.add(embryoCore);

    const haloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#fcd34d'),
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
    });
    const ringHalo = new THREE.Mesh(this.haloGeo, haloMat);
    ringHalo.position.z = -1.2;
    grp.add(ringHalo);

    // 6 fine radial silk anchor threads mooring the sac cleanly to surface
    const pts: number[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const len = 32 + (i % 2) * 14;
      pts.push(Math.cos(a) * 10, Math.sin(a) * 10, 4);
      pts.push(Math.cos(a) * len, Math.sin(a) * len, -1.8);
    }
    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const gMat = new THREE.LineBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.55,
    });
    const guys = new THREE.LineSegments(gGeo, gMat);
    grp.add(guys);

    this.group.add(grp);
    return {
      record,
      group: grp,
      sacMesh,
      embryoCore,
      ringHalo,
      guys,
      phase: Math.random() * Math.PI * 2,
    };
  }

  emitAffectionMotes(x: number, y: number, colorHex = '#fbbf24', count = 7): void {
    const baseColor = new THREE.Color(colorHex);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: 0.85,
      });
      const m = new THREE.Mesh(this.moteGeo, mat);
      m.position.set(x + (Math.random() - 0.5) * 24, y + (Math.random() - 0.5) * 24, 14 + Math.random() * 12);
      this.group.add(m);
      this.motes.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 28,
        vy: -14 - Math.random() * 24,
        vz: 18 + Math.random() * 24,
        age: 0,
        maxAge: 0.85 + Math.random() * 0.45,
      });
    }
  }

  findEggAt(x: number, y: number, screenW: number, screenH: number, maxDist = 42): EggSacRecord | null {
    let best: EggSacRecord | null = null;
    let bestD = maxDist;
    for (const e of this.sacs.values()) {
      const ex = e.record.xNorm * screenW;
      const ey = e.record.yNorm * screenH;
      const d = Math.hypot(ex - x, ey - y);
      if (d < bestD) {
        bestD = d;
        best = e.record;
      }
    }
    return best;
  }

  getSacCount(): number {
    return this.sacs.size;
  }

  update(dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    for (const entry of this.sacs.values()) {
      const inc = entry.record.incubation;
      entry.phase += safeDt * (1.8 + inc * 4.5);
      const pulse = 1.0 + Math.sin(entry.phase) * (0.02 + inc * 0.055);
      entry.sacMesh.scale.set(1.08 * pulse, 0.96 * pulse, 0.85 * pulse);
      const emMat = entry.embryoCore.material as THREE.MeshBasicMaterial;
      emMat.opacity = 0.18 + inc * 0.62 * (0.65 + 0.35 * Math.sin(entry.phase * 1.3));
      const haloMat = entry.ringHalo.material as THREE.MeshBasicMaterial;
      haloMat.opacity = inc >= 0.999 ? 0.45 + 0.35 * Math.sin(entry.phase * 2.0) : 0.12 + inc * 0.18;
      entry.ringHalo.scale.setScalar(inc >= 0.999 ? 1.15 + Math.sin(entry.phase * 2) * 0.12 : 1.0);
    }

    for (let i = this.motes.length - 1; i >= 0; i--) {
      const m = this.motes[i];
      m.age += safeDt;
      if (m.age >= m.maxAge) {
        this.group.remove(m.mesh);
        (m.mesh.material as THREE.Material).dispose();
        this.motes.splice(i, 1);
        continue;
      }
      m.mesh.position.x += m.vx * safeDt;
      m.mesh.position.y += m.vy * safeDt;
      m.mesh.position.z += m.vz * safeDt;
      const alpha = Math.max(0, 1 - m.age / m.maxAge);
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = alpha * 0.85;
      m.mesh.scale.setScalar(0.6 + alpha * 0.6);
    }
  }

  private disposeEggEntry(entry: RenderedEggSac): void {
    (entry.sacMesh.material as THREE.Material).dispose();
    (entry.embryoCore.material as THREE.Material).dispose();
    (entry.ringHalo.material as THREE.Material).dispose();
    entry.guys.geometry.dispose();
    (entry.guys.material as THREE.Material).dispose();
  }

  dispose(): void {
    for (const entry of this.sacs.values()) {
      this.group.remove(entry.group);
      this.disposeEggEntry(entry);
    }
    this.sacs.clear();
    for (const m of this.motes) {
      this.group.remove(m.mesh);
      (m.mesh.material as THREE.Material).dispose();
    }
    this.motes.length = 0;
    this.sacGeo.dispose();
    this.coreGeo.dispose();
    this.haloGeo.dispose();
    this.moteGeo.dispose();
  }
}
