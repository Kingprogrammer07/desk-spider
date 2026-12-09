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

/** Silk ribbon width in px (its edges fade out, so it reads thinner and smooth). */
const SILK_WIDTH = 2.0;
const AXIS_Z = new THREE.Vector3(0, 0, 1);

/** 1D alpha profile across a ribbon: opaque core, soft edges (alphaMap reads green). */
function silkEdgeTexture(): THREE.DataTexture {
  const w = 32;
  const data = new Uint8Array(w * 4);
  for (let i = 0; i < w; i++) {
    const x = (i + 0.5) / w; // 0..1 across the ribbon
    const a = Math.pow(Math.max(0, 1 - Math.pow(2 * x - 1, 2)), 1.4);
    const v = Math.round(a * 255);
    data.set([v, v, v, 255], i * 4);
  }
  const tex = new THREE.DataTexture(data, w, 1, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Mooring points along a wall are at most this far apart (px). */
const MOORING_SPACING = 55;
/** Radials per web (moorings beyond this are dropped). */
const MAX_SPOKES = 12;
/** Neighbouring radials further apart than this face the open mouth: no ring across it. */
const MAX_RING_GAP_RAD = (100 * Math.PI) / 180;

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
    // Each strand is a flat ribbon facing the (orthographic, top-down) camera whose alpha
    // fades out across its width: a smooth, anti-aliased thread at any screen scale. The
    // old 4-sided cylinders aliased into jagged, uneven lines without MSAA.
    const geo = new THREE.PlaneGeometry(1, 1);
    const edgeFade = silkEdgeTexture();

    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.16,
      alphaMap: edgeFade,
      depthWrite: false,
    });
    const silkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      alphaMap: edgeFade,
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
   * Begins a corner sheet web: a hub out in the corner, radial lines to points along the
   * supporting walls (never across the open mouth) and rings of silk between neighbouring
   * radials, slightly irregular like real silk but clean and readable. No strands exist
   * yet; `layPlannedStrand` adds them in building order (each radial walked in or out,
   * then the rings) as the spider walks the scaffold. Unlaid nodes hold still.
   */
  beginSheetWeb(anchors: WebAnchorInput[], rand: () => number): SilkWeb | null {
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
    const cx0 = anchors.reduce((s, a) => s + a.x, 0) / anchors.length;
    const cy0 = anchors.reduce((s, a) => s + a.y, 0) / anchors.length;
    const angleOf = (a: WebAnchorInput) => Math.atan2(a.y - cy0, a.x - cx0);
    const byAngle = [...anchors].sort((a, b) => angleOf(a) - angleOf(b));
    // Start right after the widest angular gap (the corner's open mouth), so the radials run
    // wall to wall in order and the mouth falls between the last and the first.
    let mouth = 0;
    let widest = -1;
    let secondWidest = -1;
    for (let i = 0; i < byAngle.length; i++) {
      const next = byAngle[(i + 1) % byAngle.length];
      let gap = angleOf(next) - angleOf(byAngle[i]);
      if (gap <= 0) gap += 2 * Math.PI;
      if (gap > widest) {
        secondWidest = widest;
        widest = gap;
        mouth = i;
      } else if (gap > secondWidest) {
        secondWidest = gap;
      }
    }
    // One clear opening (a corner): pull the hub toward it. Two similar openings (a gap
    // between two walls): keep it centred.
    const hubPull = widest > secondWidest * 1.4 ? 0.4 : 0;
    const sorted = [...byAngle.slice(mouth + 1), ...byAngle.slice(0, mouth + 1)];

    // Extra mooring points along each wall (between two anchors on the same wall line and
    // the same window), so the radials fan out evenly instead of 3-4 long cables.
    const moorings: WebAnchorInput[] = [];
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      moorings.push(a);
      if (i === sorted.length - 1) break; // last to first is the open mouth
      const b = sorted[i + 1];
      const sameWall = (Math.abs(a.x - b.x) < 2 || Math.abs(a.y - b.y) < 2) && a.windowId === b.windowId;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (!sameWall || len < 2 * MOORING_SPACING) continue;
      const extra = Math.min(4, Math.floor(len / MOORING_SPACING) - 1);
      for (let k = 1; k <= extra; k++) {
        const t = k / (extra + 1);
        const p: WebAnchorInput = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: 2 };
        if (a.windowId !== undefined && a.winOffsetX !== undefined && a.winOffsetY !== undefined && b.winOffsetX !== undefined && b.winOffsetY !== undefined) {
          p.windowId = a.windowId;
          p.winOffsetX = a.winOffsetX + (b.winOffsetX - a.winOffsetX) * t;
          p.winOffsetY = a.winOffsetY + (b.winOffsetY - a.winOffsetY) * t;
        }
        moorings.push(p);
      }
    }
    const spokes = moorings.slice(0, MAX_SPOKES);
    // Hub a little out from the corner, toward the open mouth, so the web fills the corner.
    const meanX = spokes.reduce((s, a) => s + a.x, 0) / spokes.length;
    const meanY = spokes.reduce((s, a) => s + a.y, 0) / spokes.length;
    const mouthX = (spokes[0].x + spokes[spokes.length - 1].x) / 2;
    const mouthY = (spokes[0].y + spokes[spokes.length - 1].y) / 2;
    const hubX = meanX * (1 - hubPull) + mouthX * hubPull;
    const hubY = meanY * (1 - hubPull) + mouthY * hubPull;
    const hub = this.addNode(web, hubX, hubY, 4, true);
    web.nodes[hub].held = true;
    web.hubIndex = hub;

    const ringTs = [0.2, 0.36, 0.52, 0.68, 0.84];
    const spokeRings: number[][] = [];
    for (const m of spokes) {
      const ring: number[] = [];
      for (const t of ringTs) {
        const tj = t + (rand() - 0.5) * 0.06; // a hand-made look, not a drawn grid
        const idx = this.addNode(web, hubX + (m.x - hubX) * tj, hubY + (m.y - hubY) * tj, 3 + rand() * 3, true);
        web.nodes[idx].held = true;
        ring.push(idx);
      }
      ring.push(this.addNode(web, m.x, m.y, m.z ?? 2, true, m));
      spokeRings.push(ring);
    }
    web.ringNodesBySpoke = spokeRings;
    web.centerX = hubX;
    web.centerY = hubY;
    web.radius = Math.max(30, ...spokes.map((m) => Math.hypot(m.x - hubX, m.y - hubY)));

    const plan = (a: number, b: number) => web.plannedStrands!.push([a, b]);
    const n = spokeRings.length;
    // 1) Radials, walked alternately outward and inward (the last one outward), so each
    //    starts where the last ended or a short walk along the wall from it.
    spokeRings.forEach((ring, s) => {
      const path = [hub, ...ring];
      if ((n - 1 - s) % 2 === 1) path.reverse();
      for (let k = 0; k < path.length - 1; k++) plan(path[k], path[k + 1]);
    });
    // 2) Rings from the outside in, back and forth, skipping the wide open mouth.
    const angle = (i: number) => Math.atan2(spokes[i].y - hubY, spokes[i].x - hubX);
    const bridged = (a: number, b: number) => {
      let gap = Math.abs(angle(b) - angle(a));
      if (gap > Math.PI) gap = 2 * Math.PI - gap;
      return gap <= MAX_RING_GAP_RAD;
    };
    for (let r = ringTs.length - 1, pass = 0; r >= 0; r--, pass++) {
      const backward = pass % 2 === 0; // the outer ring starts at the last radial
      for (let k = 0; k < n - 1; k++) {
        const s = backward ? n - 1 - k : k;
        const t = backward ? s - 1 : s + 1;
        if (bridged(s, t)) plan(spokeRings[s][r], spokeRings[t][r]);
      }
    }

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
        const len2d = Math.hypot(TMP_DIR.x, TMP_DIR.y);
        if (len2d < 0.25) continue;
        // Ribbon lies in the screen plane, its long axis along the strand.
        TMP_QUAT.setFromAxisAngle(AXIS_Z, Math.atan2(TMP_DIR.y, TMP_DIR.x) - Math.PI / 2);

        const vib = Math.min(1, (a.vibration + b.vibration) * 0.5);
        const width = SILK_WIDTH + vib * 0.8;
        TMP_SCALE.set(width, len2d, 1);
        TMP_MAT.compose(TMP_MID, TMP_QUAT, TMP_SCALE);
        this.silkInst.setMatrixAt(idx, TMP_MAT);

        // Pearly silk; strands nearer the viewer catch a little more light, trembling ones glint.
        const depth = Math.min(1, Math.max(0, ((a.z + b.z) * 0.5) / 14));
        const glow = 0.86 + depth * 0.08 + vib * 0.06;
        col.setRGB(glow, glow + 0.02, Math.min(1, glow + 0.08));
        this.silkInst.setColorAt(idx, col);

        // Soft drop shadow on the desk, offset away from the light.
        TMP_MID.x += 2.2;
        TMP_MID.y -= 2.6;
        TMP_MID.z = Math.max(0.2, TMP_MID.z - 0.6);
        TMP_SCALE.set(width * 2.2, len2d, 1);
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
