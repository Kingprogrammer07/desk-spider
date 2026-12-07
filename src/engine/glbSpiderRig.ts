import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { SpeciesSpec } from '../shared/types';
import type { LegJoints, StepScheduler, Vec3 } from './ikGait';
import {
  SpiderRig,
  type SpiderRigLike,
  type SpiderRigSyncOptions,
} from './spiderModel';

export type GlbAnimState = 'Idle' | 'Walk' | 'Pounce' | 'Groom' | 'HappyDance' | 'CurlSleep';

const glbCache = new Map<string, Promise<GLTF | null>>();
let sharedLoader: GLTFLoader | null = null;

/** Load and cache a .glb asset safely; resolves null in headless/Node environments or on network error. */
export function loadCachedGlb(url: string): Promise<GLTF | null> {
  const cached = glbCache.get(url);
  if (cached) return cached;

  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    const empty = Promise.resolve(null);
    glbCache.set(url, empty);
    return empty;
  }

  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
  }

  const p = sharedLoader.loadAsync(url).catch((err) => {
    console.warn(`GLB asset unavailable (${url}), keeping procedural fallback:`, err);
    return null;
  });
  glbCache.set(url, p);
  return p;
}

/** Pure selector mapping live motion flags into one of the baked Blender skeletal NLA clips. */
export function selectSpiderAnimationClip(options: SpiderRigSyncOptions = {}): GlbAnimState {
  if (options.sleeping) return 'CurlSleep';
  if (options.happyDance) return 'HappyDance';
  if (options.grooming) return 'Groom';
  if (options.pouncing) return 'Pounce';
  if ((options.speed ?? 0) > 12 && !options.airborne) return 'Walk';
  return 'Idle';
}

export class GlbSpiderRig implements SpiderRigLike {
  readonly root = new THREE.Group();
  readonly spec: SpeciesSpec;
  readonly scheduler: StepScheduler;
  readonly procedural: SpiderRig;

  private readonly glbPivot = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Partial<Record<GlbAnimState, THREE.AnimationAction>> = {};
  private currentClip: GlbAnimState = 'Idle';
  private glbLoaded = false;
  private disposed = false;
  private scaleFactor = 1.0;
  private lastTimeSec: number | null = null;

  constructor(
    spec: SpeciesSpec,
    initialPos: Vec3 = { x: 0, y: 0, z: 0 },
    initialHeading = 0,
    tintHex?: string,
    modelUrl = `/models/${spec.id}.glb`,
  ) {
    this.spec = spec;
    this.procedural = new SpiderRig(spec, initialPos, initialHeading, tintHex);
    this.scheduler = this.procedural.scheduler;
    this.root.add(this.procedural.root);
    this.glbPivot.visible = false;
    this.root.add(this.glbPivot);

    void this.initGlb(modelUrl);
  }

  private async initGlb(url: string): Promise<void> {
    const gltf = await loadCachedGlb(url);
    if (!gltf || this.disposed) return;

    const cloned = SkeletonUtils.clone(gltf.scene) as THREE.Group;
    const alignGroup = new THREE.Group();
    // Blender export (+X left, +Y up, +Z forward) -> Spider frame (+X forward, +Y left, +Z up)
    alignGroup.rotation.set(Math.PI * 0.5, 0, Math.PI * 0.5, 'ZYX');
    alignGroup.add(cloned);

    alignGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = false;
        obj.frustumCulled = false;
        obj.userData.sharedAsset = true;
      }
    });

    alignGroup.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(alignGroup);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxHoriz = Math.max(size.x, size.y, 0.01);

    // Match desktop spider proportions in logical pixels across all three species
    const targetSpanPx = this.spec.bodyLengthPx * (1.7 + this.spec.legLengthFactor * 0.95);
    const fitScale = targetSpanPx / maxHoriz;
    alignGroup.scale.setScalar(fitScale);
    alignGroup.position.set(
      -center.x * fitScale,
      -center.y * fitScale,
      -box.min.z * fitScale,
    );

    this.glbPivot.add(alignGroup);
    this.mixer = new THREE.AnimationMixer(cloned);

    for (const clipName of [
      'Idle',
      'Walk',
      'Pounce',
      'Groom',
      'HappyDance',
      'CurlSleep',
    ] as GlbAnimState[]) {
      const clip = THREE.AnimationClip.findByName(gltf.animations, clipName);
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      if (clipName === 'Pounce') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      this.actions[clipName] = action;
    }

    const startAction = this.actions.Idle ?? Object.values(this.actions)[0];
    if (startAction) {
      startAction.play();
    }

    this.glbLoaded = true;
    this.glbPivot.visible = true;
    this.procedural.root.visible = false;
    this.setGrowthScale(this.scaleFactor);
  }

  hasLoadedGlb(): boolean {
    return this.glbLoaded;
  }

  setGrowthScale(scale: number): void {
    this.scaleFactor = scale;
    this.procedural.setGrowthScale(scale);
    if (this.glbLoaded) {
      this.glbPivot.scale.setScalar(scale);
    }
  }

  getGrowthScale(): number {
    return this.scaleFactor;
  }

  syncVisual(
    bodyPos: Vec3,
    headingRad: number,
    pitchRad: number,
    rollRad: number,
    timeSec: number,
    options: SpiderRigSyncOptions = {},
  ): LegJoints[] {
    if (!this.glbLoaded) {
      return this.procedural.syncVisual(bodyPos, headingRad, pitchRad, rollRad, timeSec, options);
    }

    const dt =
      this.lastTimeSec !== null
        ? Math.max(0, Math.min(0.05, timeSec - this.lastTimeSec))
        : 0.016;
    this.lastTimeSec = timeSec;

    const crouchZ = options.crouching ? 0.86 : 1.0;
    const fullnessXY = 1.0 + (options.fullness ?? 0) * 0.08;
    const headPitch = (options.headTiltRad ?? 0) * 0.35;

    this.glbPivot.position.set(bodyPos.x, bodyPos.y, bodyPos.z);
    this.glbPivot.rotation.set(rollRad, pitchRad + headPitch, headingRad, 'ZYX');
    this.glbPivot.scale.set(
      this.scaleFactor * fullnessXY,
      this.scaleFactor * fullnessXY,
      this.scaleFactor * crouchZ,
    );

    const nextClip = selectSpiderAnimationClip(options);
    if (nextClip !== this.currentClip) {
      const prev = this.actions[this.currentClip];
      const next = this.actions[nextClip] ?? this.actions.Idle;
      if (next && next !== prev) {
        next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
        if (prev) {
          prev.crossFadeTo(next, 0.16, true);
        }
      }
      this.currentClip = nextClip;
    }

    const walkAct = this.actions.Walk;
    if (walkAct && this.currentClip === 'Walk') {
      const speed = options.speed ?? this.spec.walkSpeed;
      walkAct.timeScale = Math.max(0.55, Math.min(2.6, speed / Math.max(60, this.spec.walkSpeed)));
    }

    this.mixer?.update(dt);
    return [];
  }

  dispose(): void {
    this.disposed = true;
    this.mixer?.stopAllAction();
    this.procedural.dispose();
  }
}
