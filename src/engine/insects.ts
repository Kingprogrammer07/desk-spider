import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { InsectKind } from '../shared/types';
import { loadCachedGlb } from './glbSpiderRig';
import { type PlayBounds, resolvePlayBounds } from './playZone';
import type { PreyTarget } from './spiderAI';
import type { WebSystem } from './webPhysics';

export interface SwarmDemand {
  hungryCount: number;
  minFullness: number;
  nightTime?: boolean;
}

export interface InsectEntity extends PreyTarget {
  kind: InsectKind;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  phase: number;
  xpValue: number;
  perchTimer: number;
  ambientAgeSec: number;
  exiting: boolean;
  group: THREE.Group;
  bodyGroup: THREE.Group;
  proceduralParts?: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  cocoonMesh: THREE.Mesh;
  glowMesh?: THREE.Mesh;
  mixer?: THREE.AnimationMixer;
  glbLoaded?: boolean;
  trappedTimer: number;
  trappedWebId?: number;
}

const INSECT_PARAMS: Record<
  InsectKind,
  {
    thoraxColor: string;
    abdomenColor: string;
    eyeColor: string;
    wingTint: string;
    size: number;
    speed: number;
    flapHz: number;
    xp: number;
  }
> = {
  fruit_fly: {
    thoraxColor: '#7c4a1d',
    abdomenColor: '#b4742a',
    eyeColor: '#b91c1c',
    wingTint: '#eef2f6',
    size: 1.05,
    speed: 78,
    flapHz: 46,
    xp: 2,
  },
  mosquito: {
    thoraxColor: '#27272a',
    abdomenColor: '#3f3f46',
    eyeColor: '#09090b',
    wingTint: '#cbd5e1',
    size: 1.15,
    speed: 88,
    flapHz: 54,
    xp: 3,
  },
  moth: {
    thoraxColor: '#9c8a72',
    abdomenColor: '#c8b8a2',
    eyeColor: '#1c1917',
    wingTint: '#e5dac6',
    size: 1.5,
    speed: 68,
    flapHz: 22,
    xp: 4,
  },
  firefly: {
    thoraxColor: '#1f2937',
    abdomenColor: '#18181b',
    eyeColor: '#050507',
    wingTint: '#94a3b8',
    size: 1.28,
    speed: 64,
    flapHz: 30,
    xp: 5,
  },
};

const wingTexCache = new Map<InsectKind, THREE.Texture>();

function getWingTexture(kind: InsectKind): THREE.Texture {
  const existing = wingTexCache.get(kind);
  if (existing) return existing;

  if (typeof document === 'undefined') {
    const dt = new THREE.DataTexture(
      new Uint8Array([220, 230, 240, 180]),
      1,
      1,
      THREE.RGBAFormat,
    );
    dt.needsUpdate = true;
    wingTexCache.set(kind, dt);
    return dt;
  }

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Wing root at bottom-left (20, 128), wing tip extending toward +X right
  ctx.save();
  ctx.beginPath();
  if (kind === 'moth') {
    // Broad scalloped moth forewing + hindwing silhouette
    ctx.moveTo(14, 128);
    ctx.bezierCurveTo(60, 28, 195, 18, 242, 74);
    ctx.bezierCurveTo(250, 118, 224, 175, 178, 208);
    ctx.bezierCurveTo(116, 238, 42, 194, 14, 128);
  } else if (kind === 'mosquito') {
    // Narrow elongated mosquito wing
    ctx.moveTo(12, 128);
    ctx.bezierCurveTo(85, 76, 205, 86, 246, 124);
    ctx.bezierCurveTo(212, 168, 88, 172, 12, 128);
  } else {
    // Teardrop fly / firefly membranous wing
    ctx.moveTo(12, 128);
    ctx.bezierCurveTo(65, 52, 200, 48, 244, 112);
    ctx.bezierCurveTo(234, 174, 102, 200, 12, 128);
  }
  ctx.closePath();

  const fillGrad = ctx.createLinearGradient(12, 128, 244, 128);
  if (kind === 'moth') {
    fillGrad.addColorStop(0, 'rgba(194, 175, 145, 0.92)');
    fillGrad.addColorStop(0.65, 'rgba(224, 212, 192, 0.88)');
    fillGrad.addColorStop(1, 'rgba(166, 145, 118, 0.85)');
  } else {
    fillGrad.addColorStop(0, 'rgba(220, 232, 245, 0.56)');
    fillGrad.addColorStop(0.55, 'rgba(200, 235, 255, 0.36)');
    fillGrad.addColorStop(1, 'rgba(240, 210, 255, 0.28)');
  }
  ctx.fillStyle = fillGrad;
  ctx.fill();

  // Clip veins inside wing contour
  ctx.clip();

  // Branching chitin wing veins
  ctx.strokeStyle =
    kind === 'moth' ? 'rgba(92, 74, 54, 0.58)' : 'rgba(30, 41, 59, 0.55)';
  ctx.lineWidth = kind === 'moth' ? 3.2 : 2.6;
  const veins: Array<[number, number, number, number, number, number]> = [
    [12, 128, 110, 74, 236, 98],
    [12, 128, 115, 114, 240, 124],
    [12, 128, 118, 148, 218, 160],
    [90, 108, 154, 128, 200, 142],
    [76, 134, 134, 166, 172, 184],
  ];
  for (const [x0, y0, cx, cy, x1, y1] of veins) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();
  }

  if (kind === 'moth') {
    // Subtle dark eyespot on moth wing
    ctx.fillStyle = 'rgba(68, 52, 36, 0.65)';
    ctx.beginPath();
    ctx.arc(174, 104, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(226, 204, 170, 0.8)';
    ctx.beginPath();
    ctx.arc(174, 104, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  wingTexCache.set(kind, tex);
  return tex;
}

const MAX_LIVE_BUGS = 5;
const MAX_TOTAL_BUGS = 10;

export class InsectSwarm {
  readonly root = new THREE.Group();
  readonly bugs: InsectEntity[] = [];
  private nextId = 1;
  private spawnCooldown = 1.8;
  private rngState = 777;

  private rand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 0xffffffff;
  }

  spawnBug(
    kind: InsectKind,
    x: number,
    y: number,
    z = 12,
    userDropped = false,
  ): InsectEntity {
    const spec = INSECT_PARAMS[kind];
    const grp = new THREE.Group();
    const bodyGroup = new THREE.Group();
    const proceduralParts = new THREE.Group();
    bodyGroup.add(proceduralParts);
    grp.add(bodyGroup);
    const s = spec.size;

    const thoraxMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(spec.thoraxColor),
      roughness: kind === 'moth' ? 0.85 : 0.35,
      clearcoat: kind === 'firefly' ? 0.7 : 0.2,
    });
    const abdMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(spec.abdomenColor),
      roughness: kind === 'moth' ? 0.88 : 0.42,
      clearcoat: kind === 'firefly' ? 0.55 : 0.15,
    });
    const eyeMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(spec.eyeColor),
      roughness: 0.08,
      clearcoat: 1.0,
    });

    // 1. Thorax
    const thoraxGeo = new THREE.SphereGeometry(2.1 * s, 12, 10);
    thoraxGeo.scale(1.15, 0.9, 0.9);
    const thorax = new THREE.Mesh(thoraxGeo, thoraxMat);
    thorax.castShadow = true;
    thorax.position.set(1.2 * s, 0, 0);
    proceduralParts.add(thorax);

    // 2. Head + Compound Eyes + Antennae / Proboscis
    const headGeo = new THREE.SphereGeometry(1.35 * s, 10, 8);
    const head = new THREE.Mesh(headGeo, thoraxMat);
    head.castShadow = true;
    head.position.set(3.5 * s, 0, 0.2 * s);
    proceduralParts.add(head);

    const eyeGeo = new THREE.SphereGeometry(0.68 * s, 8, 6);
    for (const ys of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(4.1 * s, ys * 0.95 * s, 0.45 * s);
      proceduralParts.add(eye);
    }

    const antGeo = new THREE.CylinderGeometry(0.08 * s, 0.14 * s, kind === 'mosquito' ? 4.5 * s : 2.6 * s, 4);
    antGeo.rotateZ(Math.PI * 0.5);
    if (kind === 'mosquito') {
      const prob = new THREE.Mesh(antGeo, eyeMat);
      prob.position.set(6.1 * s, 0, -0.3 * s);
      prob.rotation.y = 0.25;
      proceduralParts.add(prob);
    } else {
      for (const ys of [-1, 1]) {
        const ant = new THREE.Mesh(antGeo, eyeMat);
        ant.position.set(5.1 * s, ys * 0.85 * s, 0.6 * s);
        ant.rotation.z = ys * 0.45;
        ant.rotation.y = -0.35;
        proceduralParts.add(ant);
      }
    }

    // 3. Segmented / Tapered Abdomen
    const abdLen = kind === 'mosquito' ? 6.8 * s : 4.6 * s;
    const abdRad = kind === 'mosquito' ? 0.95 * s : kind === 'moth' ? 2.2 * s : 1.85 * s;
    const abdGeo = new THREE.CapsuleGeometry(abdRad, abdLen, 6, 10);
    abdGeo.rotateZ(Math.PI * 0.5);
    const abdomen = new THREE.Mesh(abdGeo, abdMat);
    abdomen.castShadow = true;
    abdomen.position.set(-2.9 * s - (kind === 'mosquito' ? 1.5 * s : 0), 0, -0.2 * s);
    abdomen.rotation.y = 0.12;
    proceduralParts.add(abdomen);

    // 4. 6 delicate tucked legs
    const legGeo = new THREE.CylinderGeometry(0.11 * s, 0.06 * s, kind === 'mosquito' ? 6.2 * s : 3.2 * s, 4);
    for (let li = 0; li < 3; li++) {
      for (const ys of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, eyeMat);
        leg.position.set((2.0 - li * 1.4) * s, ys * 1.5 * s, -1.5 * s);
        leg.rotation.x = ys * 0.55;
        leg.rotation.z = (1 - li) * 0.35;
        proceduralParts.add(leg);
      }
    }

    // 5. Anatomical Veined Wings
    const wingW = kind === 'moth' ? 10.5 * s : kind === 'mosquito' ? 7.6 * s : 7.0 * s;
    const wingH = kind === 'moth' ? 8.2 * s : kind === 'mosquito' ? 2.6 * s : 3.8 * s;
    const wingGeo = new THREE.PlaneGeometry(wingW, wingH);
    wingGeo.translate(wingW * 0.46, 0, 0);
    const wingMat = new THREE.MeshPhysicalMaterial({
      map: getWingTexture(kind),
      transparent: true,
      alphaTest: 0.05,
      side: THREE.DoubleSide,
      roughness: kind === 'moth' ? 0.78 : 0.18,
      iridescence: kind === 'moth' ? 0.0 : 0.75,
      depthWrite: false,
    });

    const leftWing = new THREE.Mesh(wingGeo, wingMat);
    leftWing.position.set(1.2 * s, 0.9 * s, 1.3 * s);
    leftWing.rotation.z = 2.25;
    proceduralParts.add(leftWing);

    const rightWing = new THREE.Mesh(wingGeo, wingMat);
    rightWing.position.set(1.2 * s, -0.9 * s, 1.3 * s);
    rightWing.rotation.z = -2.25;
    rightWing.scale.y = -1;
    proceduralParts.add(rightWing);

    // 6. Firefly bioluminescent lantern
    let glowMesh: THREE.Mesh | undefined;
    if (kind === 'firefly') {
      const glowGeo = new THREE.SphereGeometry(2.0 * s, 10, 8);
      const glowMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#bef264'),
        transparent: true,
        opacity: 0.95,
      });
      glowMesh = new THREE.Mesh(glowGeo, glowMat);
      glowMesh.position.set(-5.3 * s, 0, -0.2 * s);
      proceduralParts.add(glowMesh);
    }

    // 7. Silk Cocoon Wrap (grows visibly during WRAP_PREY and shrinks during FEED)
    const cocoonGeo = new THREE.SphereGeometry(3.8 * s, 12, 10);
    cocoonGeo.scale(1.6, 0.95, 0.9);
    const cocoonMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f1f5f9'),
      transparent: true,
      opacity: 0.85,
      roughness: 0.92,
    });
    const cocoonMesh = new THREE.Mesh(cocoonGeo, cocoonMat);
    cocoonMesh.visible = false;
    grp.add(cocoonMesh);

    const angle = this.rand() * Math.PI * 2;
    grp.position.set(x, y, z);
    this.root.add(grp);

    const entity: InsectEntity = {
      id: this.nextId++,
      kind,
      x,
      y,
      z,
      vx: Math.cos(angle) * spec.speed,
      vy: Math.sin(angle) * spec.speed,
      vz: 0,
      heading: angle,
      phase: this.rand() * Math.PI * 2,
      xpValue: spec.xp,
      perchTimer: 0,
      ambientAgeSec: 0,
      exiting: false,
      userDropped,
      trapped: false,
      consumed: false,
      wrapProgress: 0,
      feedProgress: 0,
      group: grp,
      bodyGroup,
      proceduralParts,
      leftWing,
      rightWing,
      cocoonMesh,
      glowMesh,
      glbLoaded: false,
      trappedTimer: 0,
    };
    this.bugs.push(entity);

    // Upgrade seamlessly to animated Blender GLTF insect when running in browser/WebView
    void loadCachedGlb(`/models/insect_${kind}.glb`).then((gltf) => {
      if (!gltf || entity.consumed) return;
      const cloned = SkeletonUtils.clone(gltf.scene) as THREE.Group;
      const align = new THREE.Group();
      // Blender +X=forward, +Y=left, +Z=up -> glTF +X=forward, +Y=up, -Z=left -> Rx(+PI/2) aligns axes
      align.rotation.x = Math.PI * 0.5;
      align.add(cloned);
      align.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.frustumCulled = false;
          obj.userData.sharedAsset = true;
        }
      });
      align.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(align);
      const sz = box.getSize(new THREE.Vector3());
      const ctr = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(sz.x, sz.y, 0.01);
      const fit = (spec.size * 13.5) / maxDim;
      align.scale.setScalar(fit);
      align.position.set(-ctr.x * fit, -ctr.y * fit, -ctr.z * fit);

      bodyGroup.add(align);
      proceduralParts.visible = false;
      entity.glbLoaded = true;

      if (gltf.animations.length > 0) {
        const mixer = new THREE.AnimationMixer(cloned);
        const action = mixer.clipAction(gltf.animations[0]);
        action.setEffectiveTimeScale(Math.max(1.2, spec.flapHz * 0.08));
        action.play();
        entity.mixer = mixer;
      }
    });

    return entity;
  }

  spawnRandom(screenW: number, screenH: number, nightTime = false, bounds?: PlayBounds): InsectEntity {
    const boundsRect = bounds ?? resolvePlayBounds(null, screenW, screenH);
    const r = this.rand();
    const kind: InsectKind = nightTime
      ? r < 0.25
        ? 'fruit_fly'
        : r < 0.45
          ? 'mosquito'
          : r < 0.72
            ? 'moth'
            : 'firefly'
      : r < 0.36
        ? 'fruit_fly'
        : r < 0.64
          ? 'mosquito'
          : r < 0.84
            ? 'moth'
            : 'firefly';
    const pad = Math.min(80, Math.min(boundsRect.w, boundsRect.h) * 0.22);
    const x = boundsRect.left + pad + this.rand() * Math.max(40, boundsRect.w - pad * 2);
    const y = boundsRect.bottom + pad + this.rand() * Math.max(40, boundsRect.h - pad * 2);
    return this.spawnBug(kind, x, y, 8 + this.rand() * 10);
  }

  update(
    dt: number,
    screenW: number,
    screenH: number,
    webs: WebSystem,
    enabled: boolean,
    spawnRate: number,
    onWebTrap?: (x: number, y: number) => void,
    onBuzz?: (x: number, trapped: boolean) => void,
    demand: SwarmDemand = { hungryCount: 1, minFullness: 0.5, nightTime: false },
    bounds?: PlayBounds,
  ): void {
    const boundsRect = bounds ?? resolvePlayBounds(null, screenW, screenH);
    const safeDt = Math.min(0.033, Math.max(0.001, dt));

    // When all spiders are full (>= 0.78), autonomous bug spawning stops completely to save CPU/GPU.
    const liveCap =
      demand.minFullness >= 0.78
        ? 0
        : demand.minFullness >= 0.68
          ? 1
          : Math.min(MAX_LIVE_BUGS, 1 + Math.max(0, demand.hungryCount));
    const cooldownScale = demand.minFullness >= 0.68 ? 2.8 : 1.35;

    // Cocoons waiting to be eaten do not count against the live population (else they block
    // new prey); the hard cap bounds memory if spiders never come back for them.
    const liveBugs = this.bugs.filter((b) => (b.wrapProgress ?? 0) <= 0 && (b.feedProgress ?? 0) <= 0).length;
    if (enabled && liveBugs < liveCap && this.bugs.length < MAX_TOTAL_BUGS) {
      this.spawnCooldown -= safeDt * Math.max(0.2, spawnRate);
      if (this.spawnCooldown <= 0) {
        this.spawnRandom(screenW, screenH, !!demand.nightTime, boundsRect);
        this.spawnCooldown = (4.2 + this.rand() * 4.2) * cooldownScale;
      }
    }

    for (let i = this.bugs.length - 1; i >= 0; i--) {
      const b = this.bugs[i];
      if (b.consumed) {
        this.removeBugAt(i);
        continue;
      }

      const spec = INSECT_PARAMS[b.kind];
      const beingWrapped = (b.wrapProgress ?? 0) > 0 || (b.feedProgress ?? 0) > 0;
      b.phase += safeDt * (beingWrapped ? spec.flapHz * 0.15 : spec.flapHz);

      if (beingWrapped) {
        b.vx = 0;
        b.vy = 0;
        b.z = 2;
        const wrap = Math.min(1, b.wrapProgress ?? 0);
        const feed = Math.min(1, b.feedProgress ?? 0);
        b.cocoonMesh.visible = true;
        const scaleShrink = Math.max(0.15, 1.0 - feed * 0.82);
        b.cocoonMesh.scale.set(
          (0.35 + wrap * 0.65) * scaleShrink,
          (0.35 + wrap * 0.65) * scaleShrink,
          (0.35 + wrap * 0.65) * scaleShrink,
        );
        b.bodyGroup.scale.setScalar(scaleShrink);
      } else if (!b.trapped) {
        const web = webs.findCatchingWeb(b.x, b.y);
        if (web && b.z < 20) {
          b.trapped = true;
          b.trappedWebId = web.id;
          b.vx = 0;
          b.vy = 0;
          b.z = 2;
          webs.pluckAt(b.x, b.y, 0.95, 115);
          onWebTrap?.(b.x, b.y);
        } else if (b.perchTimer > 0) {
          b.perchTimer -= safeDt;
          b.vx = 0;
          b.vy = 0;
          b.z += (1.5 - b.z) * 0.18;
        } else {
          if (!b.userDropped && !b.handlerId) {
            b.ambientAgeSec += safeDt;
            // When spiders are full, stray autonomous bugs politely leave the screen instead of lingering.
            if (b.ambientAgeSec > (demand.minFullness >= 0.78 ? 22 : 55)) {
              b.exiting = true;
            }
          }
          if (b.exiting) {
            const dxLeft = b.x - boundsRect.left;
            const dxRight = boundsRect.right - b.x;
            const dyBottom = b.y - boundsRect.bottom;
            const dyTop = boundsRect.top - b.y;
            const minEdge = Math.min(dxLeft, dxRight, dyBottom, dyTop);
            b.heading =
              minEdge === dxLeft
                ? Math.PI
                : minEdge === dxRight
                  ? 0
                  : minEdge === dyBottom
                    ? -Math.PI * 0.5
                    : Math.PI * 0.5;
            b.vx = Math.cos(b.heading) * spec.speed * 1.25;
            b.vy = Math.sin(b.heading) * spec.speed * 1.25;
            b.x += b.vx * safeDt;
            b.y += b.vy * safeDt;
            b.z = 14;
            if (
              b.x < boundsRect.left + 12 ||
              b.x > boundsRect.right - 12 ||
              b.y < boundsRect.bottom + 12 ||
              b.y > boundsRect.top - 12
            ) {
              b.consumed = true;
            }
          } else {
            if (this.rand() < 0.004) {
              b.perchTimer = 1.2 + this.rand() * 1.8;
            }
            const turn = (Math.sin(b.phase * 0.12) + (this.rand() - 0.5) * 1.8) * 3.1;
            b.heading += turn * safeDt;

            const margin = Math.min(70, Math.min(boundsRect.w, boundsRect.h) * 0.22);
            if (b.x < boundsRect.left + margin) b.heading = Math.atan2(b.vy, Math.abs(b.vx) + 40);
            if (b.x > boundsRect.right - margin) b.heading = Math.atan2(b.vy, -Math.abs(b.vx) - 40);
            if (b.y < boundsRect.bottom + margin) b.heading = Math.atan2(Math.abs(b.vy) + 40, b.vx);
            if (b.y > boundsRect.top - margin) b.heading = Math.atan2(-Math.abs(b.vy) - 40, b.vx);

            b.vx = Math.cos(b.heading) * spec.speed;
            b.vy = Math.sin(b.heading) * spec.speed;
            b.x = Math.max(boundsRect.left + 16, Math.min(boundsRect.right - 16, b.x + b.vx * safeDt));
            b.y = Math.max(boundsRect.bottom + 16, Math.min(boundsRect.top - 16, b.y + b.vy * safeDt));
            b.z = 9 + Math.sin(b.phase * 0.16) * 5;

            if (this.rand() < 0.015) {
              onBuzz?.(b.x, false);
            }
          }
        }
      } else {
        // Free insect immediately if its catching web broke or was cleared!
        if (!webs.hasIntactSilkAt(b.x, b.y, b.trappedWebId)) {
          b.trapped = false;
          b.trappedWebId = undefined;
          b.trappedTimer = 0;
          b.z = 8;
        } else {
          b.trappedTimer += safeDt;
          b.x += Math.sin(b.phase * 1.4) * 0.45;
          b.y += Math.cos(b.phase * 1.7) * 0.45;
          if (Math.floor((b.trappedTimer - safeDt) * 1.2) !== Math.floor(b.trappedTimer * 1.2)) {
            webs.pluckAt(b.x, b.y, 0.5, 80);
            onBuzz?.(b.x, true);
          }
        }
      }

      const flap =
        b.perchTimer > 0 && !b.trapped
          ? 0.08
          : Math.sin(b.phase * Math.PI * 2) * (beingWrapped ? 0.1 : 0.72);
      b.leftWing.rotation.y = flap;
      b.rightWing.rotation.y = -flap;
      if (b.mixer) {
        const wingScale = beingWrapped ? 0.15 : b.perchTimer > 0 && !b.trapped ? 0.05 : 1.0;
        b.mixer.update(safeDt * wingScale);
      }
      if (b.glowMesh) {
        const mat = b.glowMesh.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(b.phase * 0.15));
      }

      b.group.position.set(b.x, b.y, b.z);
      b.group.rotation.z = b.heading;
      // Subtle aerodynamic banking tilt when turning in flight
      b.bodyGroup.rotation.x =
        b.trapped || b.perchTimer > 0 ? 0 : Math.sin(b.phase * 0.12) * 0.28;
    }
  }

  private removeBugAt(idx: number): void {
    const b = this.bugs[idx];
    b.mixer?.stopAllAction();
    this.root.remove(b.group);
    b.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh && !obj.userData.sharedAsset) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
    this.bugs.splice(idx, 1);
  }

  clearAll(): void {
    while (this.bugs.length > 0) {
      this.removeBugAt(this.bugs.length - 1);
    }
  }
}
