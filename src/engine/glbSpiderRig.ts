import { CUTE_TINT_STRENGTH, isCuteTint } from '../shared/tints';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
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
let ktx2Loader: KTX2Loader | null = null;

/**
 * The models' textures are KTX2 (Basis Universal: ETC1S colour maps, UASTC normal maps),
 * which stay compressed on the GPU, ~4-8x smaller than PNG decoded to RGBA. The loader
 * picks the best GPU format this renderer supports. Call once per renderer before loading.
 */
export function configureModelDecoding(renderer: THREE.WebGLRenderer): void {
  if (ktx2Loader) return;
  ktx2Loader = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer);
  sharedLoader ??= new GLTFLoader();
  sharedLoader.setKTX2Loader(ktx2Loader);
}

/**
 * Drops a cached model and frees its GPU buffers and textures. Only call it when nothing
 * in the scene uses that model any more (e.g. the last spider of a species left).
 */
export function releaseCachedGlb(url: string): void {
  const cached = glbCache.get(url);
  if (!cached) return;
  glbCache.delete(url);
  void cached.then((gltf) => {
    gltf?.scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose();
        m.dispose();
      }
    });
  });
}

/** Load and cache a .glb asset safely; resolves null in headless/Node environments or on network error. */
export function loadCachedGlb(url: string): Promise<GLTF | null> {
  const cached = glbCache.get(url);
  if (cached) return cached;

  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    const empty = Promise.resolve(null);
    glbCache.set(url, empty);
    return empty;
  }

  sharedLoader ??= new GLTFLoader();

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

/** A root-level bone turned further than this from the Idle pose tips the whole body over. */
const UPRIGHT_TOLERANCE_RAD = THREE.MathUtils.degToRad(45);

/**
 * Keeps every clip upright like `Idle`. Some imported rigs (the wolf spider) carry a body
 * orientation in their action clips that is 90 degrees off, so the spider walks standing
 * on its side. For the skeleton's top-level bones and their direct children, a rotation
 * track whose first key strays more than 45 degrees from Idle is replaced by Idle's
 * constant orientation; leg and body animation below them is untouched.
 * Returns the clips to use (corrected copies where needed) and the names of fixed tracks.
 */
export function keepClipsUpright(
  clips: readonly THREE.AnimationClip[],
  carrierBones: ReadonlySet<string>,
  idleName = 'Idle',
): { clips: THREE.AnimationClip[]; fixed: string[] } {
  const idle = clips.find((c) => c.name === idleName);
  if (!idle) return { clips: [...clips], fixed: [] };
  const firstQuat = (track: THREE.KeyframeTrack) =>
    new THREE.Quaternion(track.values[0], track.values[1], track.values[2], track.values[3]);
  const fixed: string[] = [];
  const out = clips.map((clip) => {
    if (clip === idle) return clip;
    let changed = false;
    const tracks = clip.tracks.map((track) => {
      const [bone, property] = track.name.split('.');
      if (property !== 'quaternion' || !carrierBones.has(bone)) return track;
      const idleTrack = idle.tracks.find((t) => t.name === track.name);
      if (!idleTrack || firstQuat(track).angleTo(firstQuat(idleTrack)) <= UPRIGHT_TOLERANCE_RAD) return track;
      changed = true;
      fixed.push(`${clip.name}:${track.name}`);
      return new THREE.QuaternionKeyframeTrack(track.name, [0], Array.from(idleTrack.values.slice(0, 4)));
    });
    return changed ? new THREE.AnimationClip(clip.name, clip.duration, tracks) : clip;
  });
  return { clips: out, fixed };
}

/** Top-level bones of a skeleton and their direct children: the bones that carry body orientation. */
function orientationCarrierBones(root: THREE.Object3D): Set<string> {
  const names = new Set<string>();
  root.traverse((obj) => {
    if (obj instanceof THREE.Bone && !(obj.parent instanceof THREE.Bone)) {
      names.add(obj.name);
      for (const child of obj.children) if (child instanceof THREE.Bone) names.add(child.name);
    }
  });
  return names;
}

export class GlbSpiderRig implements SpiderRigLike {
  readonly root = new THREE.Group();
  readonly spec: SpeciesSpec;
  private readonly tintHex: string | undefined;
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
    this.tintHex = tintHex;
    this.procedural = new SpiderRig(spec, initialPos, initialHeading, tintHex);
    this.scheduler = this.procedural.scheduler;
    this.root.add(this.procedural.root);
    this.glbPivot.visible = false;
    this.root.add(this.glbPivot);

    void this.initGlb(modelUrl);
  }

  /** Per-spider materials made for a pastel coat (the loaded model's own are shared). */
  private readonly ownMaterials: THREE.Material[] = [];

  /**
   * Gives the model a pastel coat: its texture colour is blended toward `tintHex`, keeping
   * the light/dark pattern of the texture so legs, joints and markings still read.
   */
  private applyCuteTint(root: THREE.Object3D, tintHex: string): void {
    const tint = new THREE.Color(tintHex);
    const recolor = (mat: THREE.Material): THREE.Material => {
      if (!(mat instanceof THREE.MeshStandardMaterial)) return mat;
      const own = mat.clone();
      own.onBeforeCompile = (shader) => {
        shader.uniforms.uCuteTint = { value: tint };
        shader.uniforms.uCuteTintStrength = { value: CUTE_TINT_STRENGTH };
        shader.fragmentShader = shader.fragmentShader
          .replace('void main() {', 'uniform vec3 uCuteTint;\nuniform float uCuteTintStrength;\nvoid main() {')
          .replace(
            '#include <map_fragment>',
            [
              '#include <map_fragment>',
              'float cuteLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));',
              'diffuseColor.rgb = mix(diffuseColor.rgb, uCuteTint * (0.78 + 0.55 * cuteLum), uCuteTintStrength);',
            ].join('\n'),
          );
      };
      own.customProgramCacheKey = () => 'cute-tint';
      this.ownMaterials.push(own);
      return own;
    };
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.material = Array.isArray(obj.material) ? obj.material.map(recolor) : recolor(obj.material);
    });
  }

  private async initGlb(url: string): Promise<void> {
    const gltf = await loadCachedGlb(url);
    if (!gltf || this.disposed) return;

    const cloned = SkeletonUtils.clone(gltf.scene) as THREE.Group;
    if (isCuteTint(this.tintHex)) this.applyCuteTint(cloned, this.tintHex!);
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
    const { clips } = keepClipsUpright(gltf.animations, orientationCarrierBones(cloned));

    for (const clipName of [
      'Idle',
      'Walk',
      'Pounce',
      'Groom',
      'HappyDance',
      'CurlSleep',
    ] as GlbAnimState[]) {
      const clip = THREE.AnimationClip.findByName(clips, clipName);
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
    for (const mat of this.ownMaterials) mat.dispose();
    this.ownMaterials.length = 0;
  }
}
