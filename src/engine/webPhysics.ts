import * as THREE from 'three';
import type { Vec3 } from './ikGait';
import type { WorldWindow } from './windowWorld';

export interface WebNode {
  x: number;
  y: number;
  z: number;
  oldX: number;
  oldY: number;
  oldZ: number;
  pinned: boolean;
  windowId?: number;
  winOffsetX?: number;
  winOffsetY?: number;
  vibration: number;
  /** A planned cobweb node with no silk yet: held in place until its first strand is laid. */
  held?: boolean;
}

export interface WebStrand {
  a: number;
  b: number;
  restLen: number;
  stiffness: number;
  tearRatio: number;
  broken: boolean;
}

export interface WebAnchorInput {
  x: number;
  y: number;
  z?: number;
  windowId?: number;
  winOffsetX?: number;
  winOffsetY?: number;
}

export interface SilkWeb {
  id: number;
  nodes: WebNode[];
  strands: WebStrand[];
  centerX: number;
  centerY: number;
  radius: number;
  ringNodesBySpoke: number[][];
  hubIndex: number;
  /** Cobweb only: strands (node index pairs) still to be laid, in building order. */
  plannedStrands?: Array<[number, number]>;
}

const UP_Y = new THREE.Vector3(0, 1, 0);
const TMP_A = new THREE.Vector3();
const TMP_B = new THREE.Vector3();
const TMP_DIR = new THREE.Vector3();
const TMP_MID = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_SCALE = new THREE.Vector3();
const TMP_MAT = new THREE.Matrix4();

function pointSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq)) : 0;
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

/** Shortest 2D distance between segments AB and CD (0 when they cross). */
function segmentDistance(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number,
): number {
  const cross = (ox: number, oy: number, px: number, py: number, qx: number, qy: number) =>
    (px - ox) * (qy - oy) - (py - oy) * (qx - ox);
  const d1 = cross(ax, ay, bx, by, cx, cy);
  const d2 = cross(ax, ay, bx, by, dx, dy);
  const d3 = cross(cx, cy, dx, dy, ax, ay);
  const d4 = cross(cx, cy, dx, dy, bx, by);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return 0;
  }
  return Math.min(
    pointSegmentDistance(ax, ay, cx, cy, dx, dy),
    pointSegmentDistance(bx, by, cx, cy, dx, dy),
    pointSegmentDistance(cx, cy, ax, ay, bx, by),
    pointSegmentDistance(dx, dy, ax, ay, bx, by),
  );
}

/** Below this per-frame node motion (px) a web counts as still. */
const REST_MOTION_PX = 0.004;
/** A web still for this many frames goes to sleep. */
const SLEEP_AFTER_FRAMES = 45;

export class WebSystem {
  readonly group = new THREE.Group();
  readonly webs: SilkWeb[] = [];
  private nextWebId = 1;
  private readonly maxInstances = 500;
  private silkInst: THREE.InstancedMesh | null = null;
  private shadowInst: THREE.InstancedMesh | null = null;
  /**
   * Webs at rest sleep: no Verlet solve (8 sub-steps over every strand) and no instance
   * re-upload until something touches them. Frames each web has been still, by web id.
   */
  private readonly stillFrames = new Map<number, number>();
  /** Strand instances must be rebuilt on the next syncGeometry. */
  private geometryDirty = true;

  constructor(private readonly maxWebs = 5) {}

  /** True while `web` is asleep (settled and untouched). */
  isAsleep(web: SilkWeb): boolean {
    return (this.stillFrames.get(web.id) ?? 0) >= SLEEP_AFTER_FRAMES;
  }

  /** True when no web needs simulating (all settled, or none at all). */
  allAsleep(): boolean {
    return this.webs.every((w) => this.isAsleep(w));
  }

  private wake(web: SilkWeb): void {
    this.stillFrames.set(web.id, 0);
    this.geometryDirty = true;
  }

  private ensureMeshes(): void {
    if (this.silkInst) return;
    const geo = new THREE.CylinderGeometry(0.65, 0.65, 1, 4, 1, true);

    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });
    const silkMat = new THREE.MeshBasicMaterial({
      color: 0xf1f5f9,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });

    this.shadowInst = new THREE.InstancedMesh(geo, shadowMat, this.maxInstances);
    this.silkInst = new THREE.InstancedMesh(geo, silkMat, this.maxInstances);
    this.shadowInst.frustumCulled = false;
    this.silkInst.frustumCulled = false;
    this.shadowInst.count = 0;
    this.silkInst.count = 0;
    this.group.add(this.shadowInst, this.silkInst);
  }

  private addNode(
    web: SilkWeb,
    x: number,
    y: number,
    z: number,
    pinned: boolean,
    anchorMeta?: WebAnchorInput,
  ): number {
    web.nodes.push({
      x,
      y,
      z,
      oldX: x,
      oldY: y,
      oldZ: z,
      pinned,
      windowId: anchorMeta?.windowId,
      winOffsetX: anchorMeta?.winOffsetX,
      winOffsetY: anchorMeta?.winOffsetY,
      vibration: 0,
    });
    return web.nodes.length - 1;
  }

  private addStrand(
    web: SilkWeb,
    a: number,
    b: number,
    stiffness = 0.62,
    tearRatio = 5.5,
  ): void {
    this.wake(web);
    const dx = web.nodes[b].x - web.nodes[a].x;
    const dy = web.nodes[b].y - web.nodes[a].y;
    const dz = web.nodes[b].z - web.nodes[a].z;
    const dist = Math.max(2, Math.hypot(dx, dy, dz));
    web.strands.push({
      a,
      b,
      restLen: dist * 0.99,
      stiffness,
      tearRatio,
      broken: false,
    });
  }

  /**
   * Begins an empty web scaffold so a spider can visibly weave it strand by strand.
   */
  beginProgressiveWeb(anchors: WebAnchorInput[], rings = 4): SilkWeb | null {
    if (anchors.length < 3) return null;
    if (this.webs.length >= this.maxWebs) {
      this.webs.shift();
    }

    let cx = 0;
    let cy = 0;
    let maxRadius = 30;
    for (const a of anchors) {
      cx += a.x;
      cy += a.y;
    }
    cx /= anchors.length;
    cy /= anchors.length;
    for (const a of anchors) {
      maxRadius = Math.max(maxRadius, Math.hypot(a.x - cx, a.y - cy));
    }

    const web: SilkWeb = {
      id: this.nextWebId++,
      nodes: [],
      strands: [],
      centerX: cx,
      centerY: cy,
      radius: maxRadius,
      ringNodesBySpoke: [],
      hubIndex: 0,
    };

    web.hubIndex = this.addNode(web, cx, cy, 2, false);
    for (let s = 0; s < anchors.length; s++) {
      const anc = anchors[s];
      const ringIndices: number[] = [];
      for (let r = 1; r <= rings; r++) {
        const t = r / (rings + 1);
        ringIndices.push(
          this.addNode(
            web,
            cx + (anc.x - cx) * t,
            cy + (anc.y - cy) * t,
            2,
            false,
          ),
        );
      }
      ringIndices.push(this.addNode(web, anc.x, anc.y, anc.z ?? 2, true, anc));
      web.ringNodesBySpoke.push(ringIndices);
    }

    this.webs.push(web);
    return web;
  }

  /**
   * Begins an irregular 3D tangle web (Theridiidae "cobweb", e.g. black widows): free
   * nodes scattered inside the hull of the anchors at varying depth, each tied to its
   * nearest neighbours. No strands exist yet; `layPlannedStrand` adds them one by one,
   * support-attached strands first, as the spider walks the scaffold.
   */
  beginTangleWeb(anchors: WebAnchorInput[], rand: () => number, freeNodes = 9): SilkWeb | null {
    if (anchors.length < 3) return null;
    if (this.webs.length >= this.maxWebs) this.webs.shift();

    const web: SilkWeb = {
      id: this.nextWebId++,
      nodes: [],
      strands: [],
      centerX: 0,
      centerY: 0,
      radius: 30,
      ringNodesBySpoke: [],
      hubIndex: 0,
      plannedStrands: [],
    };
    const anchorIdx = anchors.map((a) => this.addNode(web, a.x, a.y, a.z ?? 2, true, a));
    const freeIdx: number[] = [];
    for (let i = 0; i < freeNodes; i++) {
      // Spread nodes across the full convex hull: bias roughly half toward pairs of supports
      // so the tangle reaches out to the corner mouth instead of clumping only at the centroid.
      const weights = anchors.map(() => rand() * 0.35 + 0.04);
      if (i % 2 === 0 && anchors.length >= 2) {
        const p = Math.floor(rand() * anchors.length);
        const q = (p + 1 + Math.floor(rand() * (anchors.length - 1))) % anchors.length;
        weights[p] += 1.6 + rand() * 1.4;
        weights[q] += 0.9 + rand() * 1.1;
      } else {
        for (let k = 0; k < weights.length; k++) weights[k] += rand() * 0.85;
      }
      const sum = weights.reduce((a, b) => a + b, 0);
      let x = 0;
      let y = 0;
      anchors.forEach((a, k) => {
        x += (a.x * weights[k]) / sum;
        y += (a.y * weights[k]) / sum;
      });
      const idx = this.addNode(web, x, y, 2 + rand() * 12, true);
      web.nodes[idx].held = true;
      freeIdx.push(idx);
    }

    const centerX = web.nodes.reduce((s, n) => s + n.x, 0) / web.nodes.length;
    const centerY = web.nodes.reduce((s, n) => s + n.y, 0) / web.nodes.length;
    web.centerX = centerX;
    web.centerY = centerY;
    web.radius = Math.max(30, ...anchors.map((a) => Math.hypot(a.x - centerX, a.y - centerY)));
    // The spider waits on the free node nearest the middle.
    web.hubIndex = freeIdx.reduce((best, i) =>
      Math.hypot(web.nodes[i].x - centerX, web.nodes[i].y - centerY) <
      Math.hypot(web.nodes[best].x - centerX, web.nodes[best].y - centerY)
        ? i
        : best,
    );

    const seen = new Set<string>();
    const plan = (a: number, b: number) => {
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (a === b || seen.has(key)) return;
      seen.add(key);
      web.plannedStrands!.push([a, b]);
    };
    const nearest = (from: number, pool: number[], count: number) =>
      pool
        .filter((i) => i !== from)
        .sort(
          (i, j) =>
            Math.hypot(web.nodes[i].x - web.nodes[from].x, web.nodes[i].y - web.nodes[from].y) -
            Math.hypot(web.nodes[j].x - web.nodes[from].x, web.nodes[j].y - web.nodes[from].y),
        )
        .slice(0, count);
    // 1) Mooring lines: every free node hangs from its nearest support(s), plus wall anchor cables.
    for (let i = 0; i < anchorIdx.length - 1; i++) {
      plan(anchorIdx[i], anchorIdx[i + 1]);
    }
    if (anchorIdx.length >= 3) {
      // Diagonal mouth bridge framing the corner opening so the web fills its corner visibly.
      const mouthNodes = nearest(anchorIdx[0], freeIdx, 1).concat(nearest(anchorIdx[anchorIdx.length - 1], freeIdx, 1));
      if (mouthNodes.length >= 2) {
        plan(anchorIdx[0], mouthNodes[0]);
        plan(mouthNodes[0], mouthNodes[1]);
        plan(mouthNodes[1], anchorIdx[anchorIdx.length - 1]);
      }
    }
    for (const f of freeIdx) {
      for (const anc of nearest(f, anchorIdx, 1)) plan(anc, f);
    }
    // 2) The tangle: each free node tied to its three nearest free neighbours for rich 3D meshwork.
    const neighborCount = freeIdx.length >= 12 ? 3 : 2;
    for (const f of freeIdx) for (const n of nearest(f, freeIdx, neighborCount)) plan(f, n);

    this.webs.push(web);
    return web;
  }

  /** Lays the next planned cobweb strand; returns false once the plan is finished. */
  layPlannedStrand(web: SilkWeb, idx: number): boolean {
    const pair = web.plannedStrands?.[idx];
    if (!pair) return false;
    this.addStrand(web, pair[0], pair[1], 0.66, 5.5);
    for (const end of pair) {
      const node = web.nodes[end];
      if (node.held) {
        // Silk now carries it: from here on it sags and sways with the web.
        node.held = false;
        node.pinned = false;
      }
    }
    this.pluckAt(web.nodes[pair[1]].x, web.nodes[pair[1]].y, 0.3, 60);
    return true;
  }

  /**
   * Connects one radial spoke (from hub to anchor s) as the spider physically reaches it.
   */
  layRadialSpoke(web: SilkWeb, spokeIdx: number): void {
    const ring = web.ringNodesBySpoke[spokeIdx];
    if (!ring) return;
    let prev = web.hubIndex;
    for (let r = 0; r < ring.length; r++) {
      this.addStrand(web, prev, ring[r], 0.68, 5.5);
      prev = ring[r];
    }
    // Also connect outer perimeter frame to previous spoke anchor
    if (spokeIdx > 0) {
      const prevRing = web.ringNodesBySpoke[spokeIdx - 1];
      this.addStrand(web, prevRing[prevRing.length - 1], ring[ring.length - 1], 0.72, 5.5);
    }
    if (spokeIdx === web.ringNodesBySpoke.length - 1 && web.ringNodesBySpoke.length > 2) {
      const firstRing = web.ringNodesBySpoke[0];
      this.addStrand(web, ring[ring.length - 1], firstRing[firstRing.length - 1], 0.72, 5.5);
    }
    this.pluckAt(web.nodes[ring[ring.length - 1]].x, web.nodes[ring[ring.length - 1]].y, 0.35, 70);
  }

  /**
   * Connects one spiral capture ring segment between spokeIdx and next spoke on ringIdx.
   */
  laySpiralSegment(web: SilkWeb, ringIdx: number, spokeIdx: number): void {
    const spokeCount = web.ringNodesBySpoke.length;
    if (spokeCount < 3) return;
    const curRing = web.ringNodesBySpoke[spokeIdx];
    const nextRing = web.ringNodesBySpoke[(spokeIdx + 1) % spokeCount];
    if (!curRing || !nextRing || ringIdx >= curRing.length - 1) return;
    this.addStrand(web, curRing[ringIdx], nextRing[ringIdx], 0.52, 5.2);
    const n = web.nodes[curRing[ringIdx]];
    this.pluckAt(n.x, n.y, 0.28, 55);
  }

  /**
   * Complete web helper (kept for direct tests & instant scaffolding).
   */
  spawnCornerOrSpanWeb(anchors: WebAnchorInput[], rings = 4): SilkWeb | null {
    const web = this.beginProgressiveWeb(anchors, rings);
    if (!web) return null;
    for (let s = 0; s < anchors.length; s++) {
      this.layRadialSpoke(web, s);
    }
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < anchors.length; s++) {
        this.laySpiralSegment(web, r, s);
      }
    }
    return web;
  }

  /** Drops one web (e.g. an unfinished scaffold its builder abandoned). */
  removeWeb(id: number): void {
    const idx = this.webs.findIndex((w) => w.id === id);
    if (idx >= 0) this.webs.splice(idx, 1);
    this.stillFrames.delete(id);
    this.geometryDirty = true;
  }

  /** True when starting another web would evict the oldest one. */
  isFull(): boolean {
    return this.webs.length >= this.maxWebs;
  }

  clearAll(): void {
    this.webs.length = 0;
    this.stillFrames.clear();
    this.geometryDirty = true;
    this.syncGeometry();
  }

  pluckAt(x: number, y: number, strength = 1.0, radius = 95): void {
    const clampedStrength = Math.min(1.6, Math.max(0, strength));
    if (clampedStrength <= 0) return;
    for (const web of this.webs) {
      for (const n of web.nodes) {
        if (n.pinned) continue;
        const d = Math.hypot(n.x - x, n.y - y);
        if (d < radius) {
          this.wake(web);
          const falloff = 1 - d / radius;
          n.vibration = Math.min(1.4, n.vibration + clampedStrength * falloff);
          n.oldZ -= clampedStrength * falloff * 2.2;
        }
      }
    }
  }

  /**
   * Snaps every intact strand passing within `radius` px of the segment (x0,y0)-(x1,y1),
   * e.g. a fast cursor swipe, and sets the surrounding silk trembling.
   * Returns how many strands broke. Webs left with no intact strand are removed on the next `step`.
   */
  cutAlongSegment(x0: number, y0: number, x1: number, y1: number, radius = 9): number {
    let broken = 0;
    for (const web of this.webs) {
      for (const s of web.strands) {
        if (s.broken) continue;
        const a = web.nodes[s.a];
        const b = web.nodes[s.b];
        if (segmentDistance(x0, y0, x1, y1, a.x, a.y, b.x, b.y) < radius) {
          this.wake(web);
          s.broken = true;
          broken++;
        }
      }
    }
    if (broken > 0) {
      this.pluckAt((x0 + x1) * 0.5, (y0 + y1) * 0.5, 0.9, 110);
    }
    return broken;
  }

  applyGlobalImpulse(strength: number): void {
    if (strength <= 0.02) return;
    for (const web of this.webs) {
      this.wake(web);
      for (const n of web.nodes) {
        if (n.pinned) continue;
        n.vibration = Math.min(1.0, n.vibration + strength * 0.4);
        n.oldZ -= strength * 0.9;
      }
    }
  }

  findCatchingWeb(x: number, y: number): SilkWeb | null {
    for (const web of this.webs) {
      if (web.strands.length < 6) continue; // Don't trap before basic frame is spun
      if (Math.hypot(x - web.centerX, y - web.centerY) < web.radius * 0.8) {
        const intactCount = web.strands.reduce((acc, s) => acc + (s.broken ? 0 : 1), 0);
        if (intactCount >= 6) return web;
      }
    }
    return null;
  }

  hasIntactSilkAt(x: number, y: number, webId?: number): boolean {
    for (const web of this.webs) {
      if (webId !== undefined && web.id !== webId) continue;
      for (const s of web.strands) {
        if (s.broken) continue;
        const a = web.nodes[s.a];
        const b = web.nodes[s.b];
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        if (Math.hypot(x - mx, y - my) < 56) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Expects WorldWindow coordinates in the SAME +Y-up world coordinate system as WebNode!
   */
  step(dt: number, windows: WorldWindow[] = []): void {
    const safeDt = Math.min(0.033, Math.max(0.0005, dt));
    const winMap = new Map<number, WorldWindow>();
    for (const w of windows) {
      winMap.set(w.id, w);
    }

    const subSteps = 8;
    const gravityY = -1.6; // ultra-lightweight silk gentle sag
    const damping = 0.91;

    for (const web of this.webs) {
      let anchorsMoved = false;
      for (const n of web.nodes) {
        if (n.pinned && n.windowId !== undefined) {
          const w = winMap.get(n.windowId);
          if (w && n.winOffsetX !== undefined && n.winOffsetY !== undefined) {
            const nx = w.left + n.winOffsetX;
            const ny = w.bottom + n.winOffsetY;
            if (Math.abs(nx - n.x) > 1e-3 || Math.abs(ny - n.y) > 1e-3) anchorsMoved = true;
            n.x = nx;
            n.y = ny;
            n.oldX = n.x;
            n.oldY = n.y;
          } else if (!w) {
            n.pinned = false;
            n.windowId = undefined;
            anchorsMoved = true;
          }
        }
      }
      if (anchorsMoved) this.wake(web);
      if (this.isAsleep(web)) continue;
      this.geometryDirty = true;
      for (const n of web.nodes) n.vibration = Math.max(0, n.vibration - safeDt * 1.8);

      for (const n of web.nodes) {
        if (n.pinned) continue;
        const vx = Math.max(-18, Math.min(18, (n.x - n.oldX) * damping));
        const vy = Math.max(-18, Math.min(18, (n.y - n.oldY) * damping));
        const vz = Math.max(-8, Math.min(8, (n.z - n.oldZ) * 0.88));
        n.oldX = n.x;
        n.oldY = n.y;
        n.oldZ = n.z;
        n.x += vx;
        n.y += vy + gravityY * safeDt;
        n.z = Math.max(0.5, Math.min(28, n.z + vz + (2.0 - n.z) * 0.12));
      }

      for (let iter = 0; iter < subSteps; iter++) {
        for (const st of web.strands) {
          if (st.broken) continue;
          const na = web.nodes[st.a];
          const nb = web.nodes[st.b];
          const dx = nb.x - na.x;
          const dy = nb.y - na.y;
          const dz = nb.z - na.z;
          const dist = Math.hypot(dx, dy, dz);

          if (!Number.isFinite(dist)) {
            st.broken = true;
            continue;
          }
          if (dist < 1e-4) {
            continue;
          }
          // Only tear on major window drag (> tearRatio * restLen)
          if (dist > st.restLen * st.tearRatio) {
            st.broken = true;
            continue;
          }

          const diff = ((dist - st.restLen) / dist) * st.stiffness;
          const ox = dx * diff;
          const oy = dy * diff;
          const oz = dz * diff;

          if (na.pinned && nb.pinned) continue;
          if (na.pinned) {
            nb.x -= ox;
            nb.y -= oy;
            nb.z -= oz;
          } else if (nb.pinned) {
            na.x += ox;
            na.y += oy;
            na.z += oz;
          } else {
            na.x += ox * 0.5;
            na.y += oy * 0.5;
            na.z += oz * 0.5;
            nb.x -= ox * 0.5;
            nb.y -= oy * 0.5;
            nb.z -= oz * 0.5;
          }
        }
      }

      let sx = 0;
      let sy = 0;
      let count = 0;
      for (const n of web.nodes) {
        if (Number.isFinite(n.x) && Number.isFinite(n.y)) {
          sx += n.x;
          sy += n.y;
          count++;
        }
      }
      if (count > 0) {
        web.centerX = sx / count;
        web.centerY = sy / count;
      }

      // Settled when no free node moved noticeably and the silk stopped trembling.
      let motion = 0;
      for (const n of web.nodes) {
        if (n.pinned) continue;
        motion = Math.max(motion, Math.abs(n.x - n.oldX) + Math.abs(n.y - n.oldY) + Math.abs(n.z - n.oldZ), n.vibration);
      }
      const still = motion < REST_MOTION_PX ? (this.stillFrames.get(web.id) ?? 0) + 1 : 0;
      this.stillFrames.set(web.id, still);
    }

    // Remove webs whose strands have completely broken
    for (let i = this.webs.length - 1; i >= 0; i--) {
      if (this.webs[i].strands.length > 0 && !this.webs[i].strands.some((s) => !s.broken)) {
        this.stillFrames.delete(this.webs[i].id);
        this.webs.splice(i, 1);
        this.geometryDirty = true;
      }
    }
  }

  syncGeometry(): void {
    this.ensureMeshes();
    if (!this.silkInst || !this.shadowInst) return;
    // Every web asleep and nothing added or removed: the instances on the GPU are current.
    if (!this.geometryDirty) return;
    this.geometryDirty = false;

    let idx = 0;
    const col = new THREE.Color();

    for (const web of this.webs) {
      for (const st of web.strands) {
        if (st.broken || idx >= this.maxInstances) continue;
        const a = web.nodes[st.a];
        const b = web.nodes[st.b];
        if (!Number.isFinite(a.x) || !Number.isFinite(b.x)) continue;

        TMP_A.set(a.x, a.y, a.z);
        TMP_B.set(b.x, b.y, b.z);
        TMP_DIR.subVectors(TMP_B, TMP_A);
        const len = TMP_DIR.length();
        if (len < 0.25) continue;

        TMP_MID.addVectors(TMP_A, TMP_B).multiplyScalar(0.5);
        TMP_DIR.divideScalar(len);
        TMP_QUAT.setFromUnitVectors(UP_Y, TMP_DIR);

        const vib = Math.min(1, (a.vibration + b.vibration) * 0.5);
        const thick = 0.96 + vib * 0.45;
        TMP_SCALE.set(thick, len, thick);
        TMP_MAT.compose(TMP_MID, TMP_QUAT, TMP_SCALE);
        this.silkInst.setMatrixAt(idx, TMP_MAT);

        col.setRGB(0.88 + vib * 0.12, 0.92 + vib * 0.08, 0.97 + vib * 0.03);
        this.silkInst.setColorAt(idx, col);

        TMP_MID.x += 1.0;
        TMP_MID.y -= 1.0;
        TMP_MID.z = Math.max(0.2, TMP_MID.z - 0.6);
        TMP_SCALE.set(thick * 1.12, len, thick * 1.12);
        TMP_MAT.compose(TMP_MID, TMP_QUAT, TMP_SCALE);
        this.shadowInst.setMatrixAt(idx, TMP_MAT);

        idx++;
      }
    }

    this.silkInst.count = idx;
    this.shadowInst.count = idx;
    this.silkInst.instanceMatrix.needsUpdate = true;
    this.shadowInst.instanceMatrix.needsUpdate = true;
    if (this.silkInst.instanceColor) {
      this.silkInst.instanceColor.needsUpdate = true;
    }
  }

  getActiveStrandCount(): number {
    let count = 0;
    for (const w of this.webs) {
      for (const s of w.strands) {
        if (!s.broken) count++;
      }
    }
    return count;
  }
}

export class SilkDraglinePool {
  readonly group = new THREE.Group();
  private readonly lines = new Map<string, THREE.Line>();

  updateLine(id: string, from: Vec3 | null, to: Vec3 | null): void {
    let line = this.lines.get(id);
    if (!from || !to) {
      if (line) line.visible = false;
      return;
    }
    if (!line) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(from.x, from.y, from.z),
        new THREE.Vector3(to.x, to.y, to.z),
      ]);
      const mat = new THREE.LineBasicMaterial({
        color: 0xf1f5f9,
        transparent: true,
        opacity: 0.78,
      });
      line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      this.group.add(line);
      this.lines.set(id, line);
    } else {
      line.visible = true;
      const pos = line.geometry.getAttribute('position') as THREE.BufferAttribute;
      pos.setXYZ(0, from.x, from.y, from.z);
      pos.setXYZ(1, to.x, to.y, to.z);
      pos.needsUpdate = true;
    }
  }
}
