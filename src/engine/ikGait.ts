export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface LegJoints {
  hip: Vec3;
  coxaEnd: Vec3;
  knee: Vec3;
  ankle: Vec3;
  foot: Vec3;
}

export interface LegLengths {
  coxa: number;
  femur: number;
  tibia: number;
  tarsus: number;
}

export interface LegConfig {
  index: number; // 0..3 = Left L1..L4, 4..7 = Right R1..R4
  side: -1 | 1; // -1 = Left, +1 = Right
  hipLocal: Vec3;
  restLocal: Vec3;
  lengths: LegLengths;
}

export interface LegGaitState {
  footWorld: Vec3;
  stepStart: Vec3;
  stepTarget: Vec3;
  swingProgress: number; // 1.0 = planted on surface, < 1.0 = swinging
  group: 0 | 1;
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function len3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function norm3(v: Vec3, fallback: Vec3 = { x: 1, y: 0, z: 0 }): Vec3 {
  const l = len3(v);
  if (!Number.isFinite(l) || l < 1e-6) {
    return { ...fallback };
  }
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function localToWorld2D(
  local: Vec3,
  bodyPos: Vec3,
  headingRad: number,
  bodyPitch = 0,
): Vec3 {
  const c = Math.cos(headingRad);
  const s = Math.sin(headingRad);
  // Local convention: +X = forward nose, +Y = spider left, +Z = dorsal up.
  // Matches Three.js 'ZYX' rotation where positive Y rotation pitches +X nose downward.
  const px = local.x * Math.cos(bodyPitch) + local.z * Math.sin(bodyPitch);
  const pz = -local.x * Math.sin(bodyPitch) + local.z * Math.cos(bodyPitch);
  const wx = px * c - local.y * s;
  const wy = px * s + local.y * c;
  return {
    x: bodyPos.x + wx,
    y: bodyPos.y + wy,
    z: bodyPos.z + pz,
  };
}

/**
 * Analytical 4-segment arachnid IK:
 * hip -> coxaEnd -> high-arched knee -> ankle -> tarsus foot tip.
 */
export function solveLegIK(
  hip: Vec3,
  foot: Vec3,
  upPole: Vec3,
  lengths: LegLengths,
): LegJoints {
  const toFootHoriz = { x: foot.x - hip.x, y: foot.y - hip.y, z: 0 };
  const horizDir = norm3(toFootHoriz, { x: 1, y: 0, z: 0 });
  const coxaEnd: Vec3 = {
    x: hip.x + horizDir.x * lengths.coxa,
    y: hip.y + horizDir.y * lengths.coxa,
    z: hip.z + 1.8,
  };

  // Delicate tarsus lands at a shallow natural angle onto the surface
  const tarsusOffset = add3(scale3(horizDir, -lengths.tarsus * 0.72), {
    x: 0,
    y: 0,
    z: lengths.tarsus * 0.65,
  });
  const ankle: Vec3 = add3(foot, tarsusOffset);

  const span = sub3(ankle, coxaEnd);
  const rawDist = len3(span);
  const fLen = Math.max(2, lengths.femur);
  const tLen = Math.max(2, lengths.tibia);
  const minReach = Math.abs(fLen - tLen) + 1.0;
  const maxReach = fLen + tLen - 0.35;
  const d = Math.max(minReach, Math.min(maxReach, rawDist));

  const spanDir = norm3(span, horizDir);
  const poleUnit = norm3(upPole, { x: 0, y: 0, z: 1 });
  let sideAxis = cross3(poleUnit, spanDir);
  if (len3(sideAxis) < 1e-4) {
    sideAxis = cross3({ x: 0, y: 1, z: 0 }, spanDir);
  }
  sideAxis = norm3(sideAxis, { x: 0, y: 1, z: 0 });
  const bendUp = norm3(cross3(spanDir, sideAxis), { x: 0, y: 0, z: 1 });

  const cosAngle = Math.max(
    -1,
    Math.min(1, (fLen * fLen + d * d - tLen * tLen) / (2 * fLen * d)),
  );
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  const knee: Vec3 = add3(
    coxaEnd,
    add3(scale3(spanDir, fLen * cosAngle), scale3(bendUp, fLen * sinAngle)),
  );

  const finalAnkle =
    rawDist > maxReach ? add3(coxaEnd, scale3(spanDir, maxReach)) : ankle;
  const finalFoot =
    rawDist > maxReach
      ? add3(finalAnkle, sub3(foot, ankle))
      : { ...foot };

  return {
    hip: { ...hip },
    coxaEnd,
    knee,
    ankle: finalAnkle,
    foot: finalFoot,
  };
}

export function buildLegConfigs(bodyLengthPx: number, legLengthFactor: number): LegConfig[] {
  const configs: LegConfig[] = [];
  const scale = bodyLengthPx / 34;

  // Anatomically spaced sockets along prosoma margin (around x = +4.5 center)
  const hipX = [8.2, 5.2, 2.0, -1.2];
  const hipY = [4.4, 5.8, 5.7, 4.5];
  const restAngles = [0.92, 0.38, -0.36, -0.96];
  const legMultipliers = [1.08, 0.96, 0.94, 1.15];

  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const side: -1 | 1 = sideIdx === 0 ? -1 : 1; // -1 = Left (+Y), +1 = Right (-Y)
    const ySign = side === -1 ? 1 : -1;

    for (let pair = 0; pair < 4; pair++) {
      const index = sideIdx * 4 + pair;
      const ra = restAngles[pair];
      const mult = legMultipliers[pair] * legLengthFactor;

      const hipLocal: Vec3 = {
        x: hipX[pair] * scale,
        y: ySign * hipY[pair] * scale,
        z: 4.5 * scale,
      };

      const reach = 28.5 * scale * mult;
      const restLocal: Vec3 = {
        x: Math.cos(ra) * reach * 0.92 + 4.2 * scale,
        y: ySign * (Math.sin(Math.abs(ra) + 0.52) * reach * 0.95 + 5.0 * scale),
        z: 0,
      };

      configs.push({
        index,
        side,
        hipLocal,
        restLocal,
        lengths: {
          coxa: 4.2 * scale,
          femur: 19.2 * scale * mult,
          tibia: 21.0 * scale * mult,
          tarsus: 5.4 * scale * Math.min(1.3, mult),
        },
      });
    }
  }

  return configs;
}

/**
 * Alternating Tetrapod Gait Scheduler:
 * Group 0: L1(0), L3(2), R2(5), R4(7)
 * Group 1: L2(1), L4(3), R1(4), R3(6)
 */
export class StepScheduler {
  readonly legs: LegGaitState[];
  readonly configs: LegConfig[];
  private activeGroup: 0 | 1 = 0;
  private stepDuration = 0.12;
  private stepHeight = 11;
  private strideThreshold = 10.5;
  private scale = 1.0;

  constructor(configs: LegConfig[], initialPos: Vec3, initialHeading: number, stepHeight: number) {
    this.configs = configs;
    this.stepHeight = stepHeight;
    this.legs = configs.map((cfg) => {
      const group: 0 | 1 =
        (cfg.index < 4 ? cfg.index % 2 : (cfg.index - 4 + 1) % 2) === 0 ? 0 : 1;
      const foot = localToWorld2D(cfg.restLocal, initialPos, initialHeading);
      foot.z = initialPos.z;
      return {
        footWorld: { ...foot },
        stepStart: { ...foot },
        stepTarget: { ...foot },
        swingProgress: 1,
        group,
      };
    });
  }

  setScale(scale: number): void {
    this.scale = Math.max(0.5, scale);
    this.strideThreshold = 10.0 * this.scale;
  }

  resetAllFeet(bodyPos: Vec3, heading: number): void {
    for (let i = 0; i < this.configs.length; i++) {
      const restLocal = scale3(this.configs[i].restLocal, this.scale);
      const foot = localToWorld2D(restLocal, bodyPos, heading);
      foot.z = bodyPos.z;
      this.legs[i].footWorld = { ...foot };
      this.legs[i].stepStart = { ...foot };
      this.legs[i].stepTarget = { ...foot };
      this.legs[i].swingProgress = 1;
    }
  }

  update(
    dt: number,
    bodyPos: Vec3,
    heading: number,
    velocity: Vec3,
    surfaceZAt: (x: number, y: number) => number,
    airborne = false,
  ): number {
    const safeDt = Math.min(0.033, Math.max(0.0001, dt));
    const speed = Math.hypot(velocity.x, velocity.y);
    this.stepDuration = Math.max(0.055, Math.min(0.16, 11.5 / Math.max(45, speed + 50)));

    if (airborne) {
      for (let i = 0; i < this.configs.length; i++) {
        const tucked = scale3(this.configs[i].restLocal, this.scale * 0.78);
        const w = localToWorld2D(tucked, bodyPos, heading);
        w.z = Math.max(0, bodyPos.z - 4 * this.scale);
        this.legs[i].footWorld = w;
        this.legs[i].swingProgress = 1;
      }
      return 0;
    }

    let stepsStarted = 0;
    let activeSwinging = 0;

    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i];
      if (leg.swingProgress < 1) {
        leg.swingProgress = Math.min(1, leg.swingProgress + safeDt / this.stepDuration);
        const t = leg.swingProgress;
        const ease = t * t * (3 - 2 * t);
        leg.footWorld.x = leg.stepStart.x + (leg.stepTarget.x - leg.stepStart.x) * ease;
        leg.footWorld.y = leg.stepStart.y + (leg.stepTarget.y - leg.stepStart.y) * ease;
        const baseZ = leg.stepStart.z + (leg.stepTarget.z - leg.stepStart.z) * ease;
        leg.footWorld.z = baseZ + Math.sin(t * Math.PI) * this.stepHeight * this.scale;
        if (leg.swingProgress < 1) {
          activeSwinging++;
        }
      }
    }

    const lookahead = 0.085;
    const targets: Vec3[] = new Array(this.configs.length);
    const errors: number[] = new Array(this.configs.length);

    for (let i = 0; i < this.configs.length; i++) {
      const restLocal = scale3(this.configs[i].restLocal, this.scale);
      const ideal = localToWorld2D(restLocal, bodyPos, heading);
      ideal.x += velocity.x * lookahead;
      ideal.y += velocity.y * lookahead;
      ideal.z = surfaceZAt(ideal.x, ideal.y);
      targets[i] = ideal;
      errors[i] = Math.hypot(ideal.x - this.legs[i].footWorld.x, ideal.y - this.legs[i].footWorld.y);

      // Emergency snap if a planted foot gets left far behind (e.g. abrupt velocity jump)
      if (this.legs[i].swingProgress >= 1 && errors[i] > 42 * this.scale) {
        this.legs[i].footWorld = { ...ideal };
        this.legs[i].stepStart = { ...ideal };
        this.legs[i].stepTarget = { ...ideal };
        errors[i] = 0;
      }
    }

    if (activeSwinging === 0) {
      let groupAExceed = false;
      let groupBExceed = false;
      for (let i = 0; i < this.legs.length; i++) {
        if (errors[i] > this.strideThreshold) {
          if (this.legs[i].group === 0) groupAExceed = true;
          else groupBExceed = true;
        }
      }

      if (this.activeGroup === 0 && !groupAExceed && groupBExceed) {
        this.activeGroup = 1;
      } else if (this.activeGroup === 1 && !groupBExceed && groupAExceed) {
        this.activeGroup = 0;
      }

      const groupNeedsStep = this.activeGroup === 0 ? groupAExceed : groupBExceed;
      if (groupNeedsStep) {
        for (let i = 0; i < this.legs.length; i++) {
          const leg = this.legs[i];
          if (leg.group === this.activeGroup && errors[i] > this.strideThreshold * 0.4) {
            leg.stepStart = { ...leg.footWorld };
            leg.stepTarget = targets[i];
            leg.swingProgress = 0;
            stepsStarted++;
          }
        }
        this.activeGroup = this.activeGroup === 0 ? 1 : 0;
      }
    }

    return stepsStarted;
  }
}
