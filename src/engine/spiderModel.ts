import * as THREE from 'three';
import type { SpeciesSpec } from '../shared/types';
import { createChitinTextures, type ChitinTextureSet } from './proceduralTextures';
import {
  buildLegConfigs,
  localToWorld2D,
  solveLegIK,
  StepScheduler,
  type LegConfig,
  type LegJoints,
  type Vec3,
} from './ikGait';

interface SegmentContainer {
  group: THREE.Group;
  bodyMesh: THREE.Mesh;
  spines: Array<{ mesh: THREE.Mesh; yFrac: number }>;
  radiusScale: number;
  baseThick: number;
}

interface LegMeshParts {
  coxa: SegmentContainer;
  femur: SegmentContainer;
  tibia: SegmentContainer;
  tarsus: SegmentContainer;
  kneeJoint: THREE.Mesh;
  ankleJoint: THREE.Mesh;
}

const UP_Y = new THREE.Vector3(0, 1, 0);
const TMP_START = new THREE.Vector3();
const TMP_END = new THREE.Vector3();
const TMP_DIR = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();

function orientSegment(
  seg: SegmentContainer,
  a: Vec3,
  b: Vec3,
  baseThick: number,
): void {
  TMP_START.set(a.x, a.y, a.z);
  TMP_END.set(b.x, b.y, b.z);
  TMP_DIR.subVectors(TMP_END, TMP_START);
  const len = TMP_DIR.length();
  if (!Number.isFinite(len) || len < 0.05) {
    seg.group.visible = false;
    return;
  }
  seg.group.visible = true;
  seg.group.position.addVectors(TMP_START, TMP_END).multiplyScalar(0.5);
  TMP_DIR.divideScalar(len);
  TMP_QUAT.setFromUnitVectors(UP_Y, TMP_DIR);
  seg.group.quaternion.copy(TMP_QUAT);

  const r = baseThick * seg.radiusScale;
  seg.bodyMesh.scale.set(r, len, r);

  // Position & scale spines uniformly in container space so they never stretch along bone length
  for (const sp of seg.spines) {
    sp.mesh.position.y = sp.yFrac * len;
    sp.mesh.scale.setScalar(baseThick * 0.45);
  }
}

function createTaperedSegmentGeo(
  bottomR: number,
  midR: number,
  topR: number,
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = t - 0.5;
    const r =
      t < 0.45
        ? bottomR + (midR - bottomR) * Math.sin((t / 0.45) * Math.PI * 0.5)
        : topR + (midR - topR) * Math.cos(((t - 0.45) / 0.55) * Math.PI * 0.5);
    pts.push(new THREE.Vector2(Math.max(0.06, r), y));
  }
  return new THREE.LatheGeometry(pts, 10);
}

function createCarapaceGeometry(radius: number, isJumping: boolean): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 30, 22);
  geo.scale(1.12, 0.92, 0.72);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / (radius * 1.12);
    const ny = y / (radius * 0.92);
    const nz = z / (radius * 0.72);

    if (nz < -0.15) {
      z *= 0.55;
    }

    if (isJumping && nx > 0.25 && nz > -0.1) {
      z += 0.14 * radius * Math.min(1, (nx - 0.25) * 1.4);
      if (nx > 0.78) {
        x = radius * (0.78 * 1.12 + (nx - 0.78) * 0.35);
      }
    }

    const distFovea = Math.hypot(nx + 0.18, ny);
    if (nz > 0.2 && distFovea < 0.32) {
      z -= (1 - distFovea / 0.32) * 0.14 * radius;
    }

    if (nz > 0.1 && nx < 0.35) {
      const ang = Math.atan2(Math.abs(ny), Math.max(0.05, 0.35 - nx));
      const groove = Math.sin(ang * 7.0) * 0.03 * radius * nz;
      z -= Math.max(0, groove);
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

function createAbdomenGeometry(
  baseR: number,
  ratio: [number, number, number],
): THREE.BufferGeometry {
  const [arx, ary, arz] = ratio;
  const geo = new THREE.SphereGeometry(baseR, 30, 22);
  geo.scale(arz, arx, ary);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / (baseR * arz);
    const taper = nx < 0 ? 1 - Math.abs(nx) * 0.24 : 1 - nx * 0.08;
    y *= taper;
    if (z < 0) z *= 0.78;
    if (nx < -0.2) {
      z += Math.abs(nx + 0.2) * 0.12 * baseR;
    }
    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

function makeFallbackTextures(spec: SpeciesSpec): ChitinTextureSet {
  const c = new THREE.Color(spec.baseColorHex);
  const data = new Uint8Array([
    Math.round(c.r * 255),
    Math.round(c.g * 255),
    Math.round(c.b * 255),
    255,
  ]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  const roughVal = Math.round(spec.chitinRoughness * 255);
  const rTex = new THREE.DataTexture(
    new Uint8Array([roughVal, roughVal, roughVal, 255]),
    1,
    1,
    THREE.RGBAFormat,
  );
  rTex.needsUpdate = true;
  return {
    abdomenMap: tex,
    carapaceMap: tex,
    legMap: tex,
    roughnessMap: rTex,
    bumpMap: rTex,
  };
}

export interface SpiderRigSyncOptions {
  grooming?: boolean;
  crouching?: boolean;
  pouncing?: boolean;
  happyDance?: boolean;
  sleeping?: boolean;
  speed?: number;
  airborne?: boolean;
  headTiltRad?: number;
  fullness?: number;
  webSpinning?: boolean;
}

export interface SpiderRigLike {
  readonly root: THREE.Group;
  readonly scheduler: StepScheduler;
  readonly spec: SpeciesSpec;
  setGrowthScale(scale: number): void;
  getGrowthScale(): number;
  syncVisual(
    bodyPos: Vec3,
    headingRad: number,
    pitchRad: number,
    rollRad: number,
    timeSec: number,
    options?: SpiderRigSyncOptions,
  ): LegJoints[];
  dispose(): void;
}

export class SpiderRig implements SpiderRigLike {
  readonly root = new THREE.Group();
  readonly bodyPivot = new THREE.Group();
  readonly prosomaGroup = new THREE.Group();
  readonly abdomenGroup = new THREE.Group();
  readonly pedipalpLeft = new THREE.Group();
  readonly pedipalpRight = new THREE.Group();
  readonly legsGroup = new THREE.Group();
  readonly eyes: THREE.Mesh[] = [];
  readonly legMeshes: LegMeshParts[] = [];
  readonly legConfigs: LegConfig[];
  readonly scheduler: StepScheduler;
  readonly spec: SpeciesSpec;
  readonly textures: ChitinTextureSet;
  private setaeMesh: THREE.InstancedMesh | null = null;
  private carapaceSetaeMesh: THREE.InstancedMesh | null = null;
  private scaleFactor = 1.0;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(
    spec: SpeciesSpec,
    initialPos: Vec3 = { x: 0, y: 0, z: 0 },
    initialHeading = 0,
    tintHex?: string,
  ) {
    this.spec = spec;
    this.textures =
      typeof document !== 'undefined'
        ? createChitinTextures(spec, tintHex)
        : makeFallbackTextures(spec);

    this.legConfigs = buildLegConfigs(spec.bodyLengthPx, spec.legLengthFactor);
    this.scheduler = new StepScheduler(
      this.legConfigs,
      initialPos,
      initialHeading,
      spec.stepHeight,
    );

    this.root.add(this.bodyPivot);
    this.root.add(this.legsGroup);
    this.bodyPivot.add(this.prosomaGroup);
    this.bodyPivot.add(this.abdomenGroup);

    this.buildBody(tintHex);
    this.buildLegs();
    this.buildSetae();
    this.setGrowthScale(1.0);
  }

  private buildBody(tintHex?: string): void {
    const s = this.spec.bodyLengthPx / 34;
    const isVelvet = this.spec.id !== 'black_widow';

    const carapaceMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.carapaceMap,
      roughnessMap: this.textures.roughnessMap,
      bumpMap: this.textures.bumpMap,
      bumpScale: 0.65,
      roughness: this.spec.chitinRoughness,
      metalness: 0.03,
      clearcoat: this.spec.chitinClearcoat,
      clearcoatRoughness: 0.35,
      sheen: isVelvet ? 0.85 : 0.0,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(this.spec.secondaryColorHex),
    });

    const abdomenMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.abdomenMap,
      roughnessMap: this.textures.roughnessMap,
      bumpMap: this.textures.bumpMap,
      bumpScale: 0.8,
      roughness: Math.min(0.9, this.spec.chitinRoughness + 0.1),
      metalness: 0.02,
      clearcoat: this.spec.chitinClearcoat,
      clearcoatRoughness: 0.3,
      sheen: isVelvet ? 0.95 : 0.0,
      sheenRoughness: 0.75,
      sheenColor: new THREE.Color(this.spec.secondaryColorHex),
    });

    const eyeMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(this.spec.eyeColorHex),
      roughness: 0.02,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.01,
      ior: 1.52,
      iridescence: this.spec.id === 'jumping' ? 0.45 : 0.18,
      iridescenceIOR: 1.38,
    });

    const cheliceraMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(
        this.spec.id === 'jumping'
          ? tintHex && tintHex !== '#d97706'
            ? tintHex
            : '#0f766e'
          : this.spec.baseColorHex,
      ),
      roughness: 0.22,
      metalness: this.spec.id === 'jumping' ? 0.58 : 0.1,
      clearcoat: 0.85,
      iridescence: this.spec.id === 'jumping' ? 0.85 : 0.0,
    });

    this.disposables.push(carapaceMat, abdomenMat, eyeMat, cheliceraMat);

    const pRadius = 11.2 * this.spec.prosomaRatio * 2.1 * s;
    const prosomaGeo = createCarapaceGeometry(pRadius, this.spec.id === 'jumping');
    const prosomaMesh = new THREE.Mesh(prosomaGeo, carapaceMat);
    prosomaMesh.castShadow = true;
    prosomaMesh.position.set(4.5 * s, 0, 7.0 * s);
    this.prosomaGroup.add(prosomaMesh);
    this.disposables.push(prosomaGeo);

    const pedicelGeo = new THREE.CylinderGeometry(1.8 * s, 2.3 * s, 4.8 * s, 10);
    pedicelGeo.rotateZ(Math.PI * 0.5);
    const pedicel = new THREE.Mesh(pedicelGeo, carapaceMat);
    pedicel.castShadow = true;
    pedicel.position.set(-4.0 * s, 0, 6.2 * s);
    this.bodyPivot.add(pedicel);
    this.disposables.push(pedicelGeo);

    const abdGeo = createAbdomenGeometry(18.5 * s, this.spec.abdomenRatio);
    const abdMesh = new THREE.Mesh(abdGeo, abdomenMat);
    abdMesh.castShadow = true;
    abdMesh.position.set(-10.5 * s, 0, 1.5 * s);
    this.abdomenGroup.position.set(-4.5 * s, 0, 7.0 * s);
    this.abdomenGroup.add(abdMesh);
    this.disposables.push(abdGeo);

    const spinGeo = new THREE.ConeGeometry(0.9 * s, 2.6 * s, 6);
    spinGeo.rotateZ(Math.PI * 0.5);
    this.disposables.push(spinGeo);
    for (const ySign of [1, -1]) {
      const spin = new THREE.Mesh(spinGeo, carapaceMat);
      spin.position.set(
        -10.5 * s - 18.5 * s * this.spec.abdomenRatio[2] * 0.94,
        ySign * 1.1 * s,
        0.9 * s,
      );
      this.abdomenGroup.add(spin);
    }

    const eyeSpecs: Array<[number, number, number, number]> =
      this.spec.id === 'jumping'
        ? [
            [pRadius * 0.98, 2.2 * s, 8.2 * s, 2.35 * s],
            [pRadius * 0.98, -2.2 * s, 8.2 * s, 2.35 * s],
            [pRadius * 0.85, 5.1 * s, 8.4 * s, 1.25 * s],
            [pRadius * 0.85, -5.1 * s, 8.4 * s, 1.25 * s],
            [pRadius * 0.44, 5.7 * s, 9.7 * s, 0.7 * s],
            [pRadius * 0.44, -5.7 * s, 9.7 * s, 0.7 * s],
            [pRadius * -0.02, 5.3 * s, 9.9 * s, 0.98 * s],
            [pRadius * -0.02, -5.3 * s, 9.9 * s, 0.98 * s],
          ]
        : this.spec.id === 'wolf'
          ? [
              [pRadius * 0.96, 1.3 * s, 7.2 * s, 0.88 * s],
              [pRadius * 0.96, -1.3 * s, 7.2 * s, 0.88 * s],
              [pRadius * 0.93, 2.9 * s, 7.1 * s, 0.78 * s],
              [pRadius * 0.93, -2.9 * s, 7.1 * s, 0.78 * s],
              [pRadius * 0.76, 2.0 * s, 8.8 * s, 1.48 * s],
              [pRadius * 0.76, -2.0 * s, 8.8 * s, 1.48 * s],
              [pRadius * 0.34, 3.6 * s, 9.2 * s, 1.12 * s],
              [pRadius * 0.34, -3.6 * s, 9.2 * s, 1.12 * s],
            ]
          : [
              [pRadius * 0.95, 1.0 * s, 6.9 * s, 0.72 * s],
              [pRadius * 0.95, -1.0 * s, 6.9 * s, 0.72 * s],
              [pRadius * 0.85, 2.4 * s, 7.2 * s, 0.68 * s],
              [pRadius * 0.85, -2.4 * s, 7.2 * s, 0.68 * s],
              [pRadius * 0.74, 1.2 * s, 8.0 * s, 0.68 * s],
              [pRadius * 0.74, -1.2 * s, 8.0 * s, 0.68 * s],
              [pRadius * 0.64, 2.6 * s, 8.1 * s, 0.64 * s],
              [pRadius * 0.64, -2.6 * s, 8.1 * s, 0.64 * s],
            ];

    const unitSphere = new THREE.SphereGeometry(1, 14, 12);
    this.disposables.push(unitSphere);
    for (const [ex, ey, ez, er] of eyeSpecs) {
      const eye = new THREE.Mesh(unitSphere, eyeMat);
      eye.scale.setScalar(er);
      eye.position.set(4.5 * s + ex, ey, ez);
      this.prosomaGroup.add(eye);
      this.eyes.push(eye);
    }

    const chelGeo = new THREE.CapsuleGeometry(1.55 * s, 2.5 * s, 6, 8);
    this.disposables.push(chelGeo);
    for (const ySign of [1, -1]) {
      const chel = new THREE.Mesh(chelGeo, cheliceraMat);
      chel.castShadow = true;
      chel.position.set(4.5 * s + pRadius * 0.88, ySign * 2.0 * s, 4.7 * s);
      chel.rotation.z = ySign * 0.14;
      chel.rotation.x = 0.25;
      this.prosomaGroup.add(chel);
    }

    const palpSegGeo = createTaperedSegmentGeo(0.75 * s, 1.35 * s, 0.85 * s);
    palpSegGeo.rotateZ(Math.PI * 0.5);
    palpSegGeo.scale(6.8 * s, 1, 1);
    this.disposables.push(palpSegGeo);

    for (const [grp, ySign] of [
      [this.pedipalpLeft, 1],
      [this.pedipalpRight, -1],
    ] as const) {
      const p1 = new THREE.Mesh(palpSegGeo, carapaceMat);
      p1.castShadow = true;
      p1.position.set(3.4 * s, 0, 0);
      p1.rotation.y = 0.28;
      grp.add(p1);
      grp.position.set(4.5 * s + pRadius * 0.72, ySign * 4.2 * s, 5.1 * s);
      grp.rotation.z = ySign * 0.22;
      this.prosomaGroup.add(grp);
    }
  }

  private buildLegs(): void {
    const legMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.legMap,
      roughnessMap: this.textures.roughnessMap,
      bumpMap: this.textures.bumpMap,
      bumpScale: 0.45,
      roughness: Math.min(0.84, this.spec.chitinRoughness + 0.04),
      metalness: 0.04,
      clearcoat: this.spec.chitinClearcoat * 0.85,
      sheen: this.spec.id === 'black_widow' ? 0.0 : 0.65,
      sheenRoughness: 0.78,
      sheenColor: new THREE.Color(this.spec.secondaryColorHex),
    });

    const spineMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#141110'),
      roughness: 0.75,
    });

    const coxaGeo = createTaperedSegmentGeo(1.05, 1.12, 0.92);
    const femurGeo = createTaperedSegmentGeo(0.85, 1.18, 0.72);
    const tibiaGeo = createTaperedSegmentGeo(0.76, 0.68, 0.44);
    const tarsusGeo = createTaperedSegmentGeo(0.44, 0.3, 0.1);
    const jointGeo = new THREE.SphereGeometry(0.74, 8, 6);
    const spineGeo = new THREE.ConeGeometry(0.24, 3.6, 4);
    spineGeo.translate(0, 1.8, 0);

    this.disposables.push(
      legMat,
      spineMat,
      coxaGeo,
      femurGeo,
      tibiaGeo,
      tarsusGeo,
      jointGeo,
      spineGeo,
    );

    const t = this.spec.legThickness;
    const makeSeg = (
      geo: THREE.BufferGeometry,
      radiusScale: number,
      spineOffsets: number[],
    ): SegmentContainer => {
      const group = new THREE.Group();
      const bodyMesh = new THREE.Mesh(geo, legMat);
      bodyMesh.castShadow = true;
      group.add(bodyMesh);

      const spines: Array<{ mesh: THREE.Mesh; yFrac: number }> = [];
      if (this.spec.id !== 'black_widow') {
        for (const yFrac of spineOffsets) {
          for (const side of [-1, 1]) {
            const sp = new THREE.Mesh(spineGeo, spineMat);
            sp.position.set(side * 0.8 * radiusScale, 0, 0.65 * radiusScale);
            sp.rotation.z = side * -0.58;
            sp.rotation.x = 0.55;
            group.add(sp);
            spines.push({ mesh: sp, yFrac });
          }
        }
      }
      this.legsGroup.add(group);
      return { group, bodyMesh, spines, radiusScale, baseThick: t };
    };

    for (let i = 0; i < 8; i++) {
      const coxa = makeSeg(coxaGeo, 1.0, []);
      const femur = makeSeg(femurGeo, 1.02, [-0.12, 0.2]);
      const tibia = makeSeg(tibiaGeo, 0.85, [-0.22, 0.08, 0.32]);
      const tarsus = makeSeg(tarsusGeo, 0.65, []);

      const kneeJoint = new THREE.Mesh(jointGeo, legMat);
      const ankleJoint = new THREE.Mesh(jointGeo, legMat);
      kneeJoint.castShadow = true;
      ankleJoint.castShadow = true;
      kneeJoint.scale.setScalar(t * 0.72);
      ankleJoint.scale.setScalar(t * 0.45);
      this.legsGroup.add(kneeJoint, ankleJoint);

      this.legMeshes.push({
        coxa,
        femur,
        tibia,
        tarsus,
        kneeJoint,
        ankleJoint,
      });
    }
  }

  private buildSetae(): void {
    const abdCount = Math.round(320 * this.spec.hairDensity);
    const carCount = Math.round(140 * this.spec.hairDensity);
    if (abdCount <= 0) return;

    const s = this.spec.bodyLengthPx / 34;
    const len = this.spec.hairLength * 0.62 * s;
    const hairGeo = new THREE.ConeGeometry(0.11 * s, len, 4);
    hairGeo.translate(0, len * 0.5, 0);
    const hairColor =
      this.spec.id === 'jumping'
        ? '#2d231c'
        : this.spec.id === 'wolf'
          ? '#65513b'
          : '#161618';
    const hairMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(hairColor),
      roughness: 0.94,
      metalness: 0.0,
    });
    this.disposables.push(hairGeo, hairMat);

    const instAbd = new THREE.InstancedMesh(hairGeo, hairMat, abdCount);
    const dummy = new THREE.Object3D();
    const [arx, ary, arz] = this.spec.abdomenRatio;

    for (let i = 0; i < abdCount; i++) {
      const frac = (i + 0.5) / abdCount;
      const phi = Math.acos(1 - frac * 1.28);
      const theta = i * 2.3999632;
      const rx = 18.1 * s * arz;
      const ry = 18.1 * s * arx;
      const rz = 18.1 * s * ary;

      const lx = Math.cos(theta) * Math.sin(phi) * rx - 10.5 * s;
      const ly = Math.sin(theta) * Math.sin(phi) * ry;
      const lz = Math.cos(phi) * rz + 1.4 * s;

      dummy.position.set(lx, ly, lz);
      const dir = new THREE.Vector3(
        -0.92 + Math.cos(theta) * Math.sin(phi) * 0.18,
        Math.sin(theta) * Math.sin(phi) * 0.45,
        Math.cos(phi) * 0.35 + 0.08,
      ).normalize();
      dummy.quaternion.setFromUnitVectors(UP_Y, dir);
      const lenScale = 0.6 + ((i * 37) % 10) / 18;
      dummy.scale.set(1, lenScale, 1);
      dummy.updateMatrix();
      instAbd.setMatrixAt(i, dummy.matrix);
    }
    instAbd.instanceMatrix.needsUpdate = true;
    this.abdomenGroup.add(instAbd);
    this.setaeMesh = instAbd;

    const pRadius = 11.2 * this.spec.prosomaRatio * 2.1 * s;
    const instCar = new THREE.InstancedMesh(hairGeo, hairMat, carCount);
    for (let i = 0; i < carCount; i++) {
      const frac = (i + 0.5) / carCount;
      const phi = Math.acos(1 - frac * 1.15);
      const theta = i * 2.3999632;
      const lx = Math.cos(theta) * Math.sin(phi) * pRadius * 1.08 + 4.5 * s;
      const ly = Math.sin(theta) * Math.sin(phi) * pRadius * 0.9;
      const lz = Math.cos(phi) * pRadius * 0.72 + 7.0 * s;

      if (lx > 4.5 * s + pRadius * 0.68 && lz > 6.5 * s) {
        dummy.scale.set(0, 0, 0);
      } else {
        dummy.position.set(lx, ly, lz);
        const dir = new THREE.Vector3(
          -0.85,
          Math.sin(theta) * Math.sin(phi) * 0.45,
          Math.cos(phi) * 0.35 + 0.08,
        ).normalize();
        dummy.quaternion.setFromUnitVectors(UP_Y, dir);
        dummy.scale.set(0.85, 0.55 + ((i * 19) % 10) / 22, 0.85);
      }
      dummy.updateMatrix();
      instCar.setMatrixAt(i, dummy.matrix);
    }
    instCar.instanceMatrix.needsUpdate = true;
    this.prosomaGroup.add(instCar);
    this.carapaceSetaeMesh = instCar;
  }

  getSetaeCount(): number {
    return (this.setaeMesh?.count ?? 0) + (this.carapaceSetaeMesh?.count ?? 0);
  }

  setGrowthScale(scale: number): void {
    this.scaleFactor = Math.max(0.5, Math.min(2.6, scale));
    this.bodyPivot.scale.setScalar(this.scaleFactor);
    this.scheduler.setScale(this.scaleFactor);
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
    const breathe = 1.0 + Math.sin(timeSec * 3.1) * 0.025;
    const bellyBonus = 1.0 + (options.fullness ?? 0) * 0.14;
    this.abdomenGroup.scale.set(
      breathe * bellyBonus,
      breathe * bellyBonus,
      breathe,
    );
    this.abdomenGroup.rotation.y = options.webSpinning
      ? Math.sin(timeSec * 12.0) * 0.22
      : Math.sin(timeSec * 1.4) * 0.05;

    this.prosomaGroup.rotation.x = options.headTiltRad ?? 0;
    const palpWave = Math.sin(timeSec * 8.5) * 0.14;
    if (options.grooming) {
      this.pedipalpLeft.rotation.z = 0.06 + Math.sin(timeSec * 16) * 0.28;
      this.pedipalpRight.rotation.z = -0.06 - Math.sin(timeSec * 16) * 0.28;
      this.pedipalpLeft.rotation.y = 0.45;
      this.pedipalpRight.rotation.y = 0.45;
    } else {
      this.pedipalpLeft.rotation.z = 0.22 + palpWave;
      this.pedipalpRight.rotation.z = -0.22 - palpWave;
      this.pedipalpLeft.rotation.y = options.crouching ? -0.18 : 0.1;
      this.pedipalpRight.rotation.y = options.crouching ? -0.18 : 0.1;
    }

    const crouchDrop = options.crouching ? -2.2 * this.scaleFactor : 0;
    const adjBodyPos = { x: bodyPos.x, y: bodyPos.y, z: bodyPos.z + crouchDrop };
    this.bodyPivot.position.set(adjBodyPos.x, adjBodyPos.y, adjBodyPos.z);
    this.bodyPivot.rotation.set(rollRad, pitchRad, headingRad, 'ZYX');

    const solvedJoints: LegJoints[] = [];
    const baseThick = this.spec.legThickness * this.scaleFactor;

    for (let i = 0; i < 8; i++) {
      const cfg = this.legConfigs[i];
      const scaledHip = {
        x: cfg.hipLocal.x * this.scaleFactor,
        y: cfg.hipLocal.y * this.scaleFactor,
        z: cfg.hipLocal.z * this.scaleFactor,
      };
      const hipWorld = localToWorld2D(scaledHip, adjBodyPos, headingRad, pitchRad);
      const footWorld = this.scheduler.legs[i].footWorld;
      const lengths = {
        coxa: cfg.lengths.coxa * this.scaleFactor,
        femur: cfg.lengths.femur * this.scaleFactor,
        tibia: cfg.lengths.tibia * this.scaleFactor,
        tarsus: cfg.lengths.tarsus * this.scaleFactor,
      };

      const joints = solveLegIK(hipWorld, footWorld, { x: 0, y: 0, z: 1 }, lengths);
      solvedJoints.push(joints);

      const parts = this.legMeshes[i];
      orientSegment(parts.coxa, joints.hip, joints.coxaEnd, baseThick);
      orientSegment(parts.femur, joints.coxaEnd, joints.knee, baseThick);
      orientSegment(parts.tibia, joints.knee, joints.ankle, baseThick);
      orientSegment(parts.tarsus, joints.ankle, joints.foot, baseThick);
      parts.kneeJoint.position.set(joints.knee.x, joints.knee.y, joints.knee.z);
      parts.kneeJoint.scale.setScalar(baseThick * 0.72);
      parts.ankleJoint.position.set(joints.ankle.x, joints.ankle.y, joints.ankle.z);
      parts.ankleJoint.scale.setScalar(baseThick * 0.45);
    }

    return solvedJoints;
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
    this.textures.abdomenMap.dispose();
    this.textures.carapaceMap.dispose();
    this.textures.legMap.dispose();
    this.textures.roughnessMap.dispose();
    this.textures.bumpMap.dispose();
  }
}

export interface ExuviaGhost {
  mesh: THREE.Group;
  ageSec: number;
  maxAgeSec: number;
  dispose: () => void;
}

export function createExuviaGhost(rig: SpiderRigLike, pos: Vec3, heading: number): ExuviaGhost {
  const grp = new THREE.Group();
  const s = (rig.spec.bodyLengthPx / 34) * rig.getGrowthScale();
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c8baa6'),
    transparent: true,
    opacity: 0.46,
    roughness: 0.75,
    depthWrite: false,
  });

  const prosGeo = new THREE.SphereGeometry(8.2 * s, 12, 10);
  prosGeo.scale(1.1, 0.9, 0.48);
  const pros = new THREE.Mesh(prosGeo, mat);
  pros.position.set(4 * s, 0, 3.8 * s);
  grp.add(pros);

  const abdGeo = new THREE.SphereGeometry(11.5 * s, 12, 10);
  abdGeo.scale(1.2, 0.85, 0.42);
  const abd = new THREE.Mesh(abdGeo, mat);
  abd.position.set(-10 * s, 0, 3.2 * s);
  grp.add(abd);

  const legGeo = createTaperedSegmentGeo(0.45 * s, 0.75 * s, 0.25 * s);
  legGeo.scale(1, 21 * s, 1);
  for (let i = 0; i < 8; i++) {
    const side = i < 4 ? 1 : -1;
    const idx = i % 4;
    const leg = new THREE.Mesh(legGeo, mat);
    const angle = (1.1 - idx * 0.65) * side;
    leg.position.set(Math.cos(angle) * 13 * s, Math.sin(angle) * 14 * s, 2.5 * s);
    leg.rotation.z = angle - Math.PI * 0.5;
    leg.rotation.x = 0.25;
    grp.add(leg);
  }

  grp.position.set(pos.x, pos.y, pos.z);
  grp.rotation.z = heading;

  return {
    mesh: grp,
    ageSec: 0,
    maxAgeSec: 15,
    dispose: () => {
      mat.dispose();
      prosGeo.dispose();
      abdGeo.dispose();
      legGeo.dispose();
    },
  };
}
