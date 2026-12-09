import type {
  AppConfig,
  CareActionKind,
  EggSacRecord,
  InteractiveMode,
  Personality,
  PetProfile,
  PlayZone,
  ScreenFlash,
  SpeciesSpec,
} from '../shared/types';
import {
  CALM_CURSOR_SPEED,
  computeFleeTarget,
  cursorFleeRadius,
  isCursorThreatening,
} from './cursorInteraction';
import {
  type Activity,
  FOCUS_THRESHOLD,
  isNightHour,
  isWeavingHour,
  pickActivity,
  scoreActivities,
  traitScale,
} from './activityPlanner';
import { type Neighbor, avoidanceDirection, personalRadius, targetTaken } from './crowding';
import { type Rect, focusZone, insideRect, nearestExit } from './focusZone';
import type { TypingSpot } from './typingSpot';
import type { Vec3 } from './ikGait';
import { CALLABLE_TRUST, RIDE_CURSOR_TRUST } from '../shared/trust';
import { SPIDER_SCIENCE } from '../shared/science';
import type { SpiderRigLike } from './spiderModel';
import { type PlayBounds, clampPointToBounds, pointInBounds, resolvePlayBounds } from './playZone';
import type { SilkWeb, WebSystem } from './webPhysics';
import { SAME_SITE_RADIUS, findWebSite, listWebSites, type WebSite } from './webSites';
import type { PeekSpot, WindowLedge, WindowWorld } from './windowWorld';

export type SpiderState =
  | 'IDLE_BREATHE'
  | 'GROOM'
  | 'WANDER'
  | 'CLIMB_WINDOW'
  | 'PEEK_BEHIND'
  | 'STALK'
  | 'POUNCE'
  | 'FREEZE'
  | 'FLEE'
  | 'WEAVE_WEB'
  | 'BUILD_HOME'
  | 'HUNT_PREY'
  | 'WRAP_PREY'
  | 'FEED'
  | 'MOLT'
  | 'RAPPEL'
  | 'COMPANION_PERCH'
  | 'HAPPY_DANCE'
  | 'CURIOUS_WAVE'
  | 'GIFT_USER'
  | 'FOLLOW_MOTHER'
  | 'CURL_SLEEP'
  | 'SPIN_EGG_SAC'
  | 'GUARD_EGG'
  | 'MORNING_GREET'
  | 'RIDE_CURSOR'
  | 'THREAT_DISPLAY'
  | 'DANGLE';

export interface PreyTarget {
  id: number;
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  trapped: boolean;
  consumed: boolean;
  wrapProgress?: number;
  feedProgress?: number;
  /** Pet currently wrapping or eating it; others leave it alone until released. */
  handlerId?: string | null;
  /** True when explicitly dropped by the user (Bait / Ctrl+Alt+F). */
  userDropped?: boolean;
}

export interface SpiderCallbacks {
  onStep?: (x: number, y: number, speed: number) => void;
  onSilkPluck?: (x: number, y: number, strength: number) => void;
  onFeedBug?: (petId: string, bugId: number, x: number, y: number) => void;
  onMolt?: (petId: string, pos: Vec3, heading: number) => void;
  onCareAction?: (petId: string, action: CareActionKind, x: number, y: number) => void;
  onAffectionMotes?: (x: number, y: number, colorHex: string) => void;
  onSpinEggRequest?: (petId: string, xNorm: number, yNorm: number) => void;
  /** A called spider reached the cursor. */
  onAnsweredCall?: (petId: string, x: number, y: number) => void;
  /** A bonded spider climbed onto the resting cursor. */
  onRideStart?: (petId: string, x: number, y: number) => void;
  /** The cursor chased the spider away (costs a little trust). */
  onCursorScare?: (petId: string) => void;
  /** Spider claimed/built its species-authentic home retreat in a screen nook. */
  onHomeBuilt?: (petId: string, xNorm: number, yNorm: number) => void;
  /** Trusting spider offered a silk dewdrop gift beside the cursor. */
  onGiftUser?: (petId: string, x: number, y: number) => void;
  /** Playful curious wave toward the resting cursor. */
  onCuriousWave?: (petId: string, x: number, y: number) => void;
  /** Nothing happened for a long while: the spider says it is bored and plays on its own. */
  onBored?: (petId: string, x: number, y: number) => void;
}

/** Awake and idle this long with nothing happening, a spider gets bored. */
export const BORED_AFTER_SEC = 240;
/** Climbing speed on its own silk thread, px/s. */
const DANGLE_CLIMB_SPEED = 70;
/** How high a bored spider climbs its thread, px. */
const DANGLE_HEIGHT = 150;
/** Prey closer than this is stalked (crouch, creep, freeze) before the final strike. */
const STALK_DISTANCE = 210;
/** A prey moving slower than this (px/s) can be stalked; a fast flier is simply chased. */
const STALKABLE_PREY_SPEED = 60;

/** At or above this fullness the spider stops hunting autonomous bugs until hunger drops below HUNGRY_RESUME_THRESHOLD. */
export const FULL_SATIETY_THRESHOLD = 0.78;
export const HUNGRY_RESUME_THRESHOLD = 0.68;
/** Biological digestion (~15-25 min fullness after a meal) instead of constant frantic eating. */
export const DIGESTION_RATE_PER_SEC = 0.00085;

/** Close enough to a weave site's first anchor to start spinning (spiders keep a 24 px screen margin). */
const WEAVE_ARRIVE_RADIUS = 36;
/** A site the spider failed to reach is avoided for this long. */
const FAILED_SITE_MEMORY_SEC = 120;

interface WeaveTask {
  web: SilkWeb;
  system: WebSystem;
  steps: Array<{
    x: number;
    y: number;
    onReach: () => void;
  }>;
  stepIdx: number;
  lastAnchor: Vec3;
}

const NEUTRAL_PERSONALITY: Personality = {
  boldness: 0.5,
  curiosity: 0.5,
  appetite: 0.5,
  playfulness: 0.5,
  laziness: 0.5,
};

/** Closest point on the active boundary border, `inset` px inside it. */
function nearestBoundsEdgePoint(pos: Vec3, b: PlayBounds, inset: number): { x: number; y: number } {
  const safeInsetX = Math.min(inset, b.w * 0.35);
  const safeInsetY = Math.min(inset, b.h * 0.35);
  const x = Math.max(b.left + safeInsetX, Math.min(b.right - safeInsetX, pos.x));
  const y = Math.max(b.bottom + safeInsetY, Math.min(b.top - safeInsetY, pos.y));
  const options = [
    { d: x - b.left, p: { x: b.left + safeInsetX, y } },
    { d: b.right - x, p: { x: b.right - safeInsetX, y } },
    { d: y - b.bottom, p: { x, y: b.bottom + safeInsetY } },
    { d: b.top - y, p: { x, y: b.top - safeInsetY } },
  ];
  options.sort((a, bOpt) => a.d - bOpt.d);
  return options[0].p;
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** A goal near the play fence is kept this far inside it. */
const FENCE_GOAL_MARGIN = 20;
/**
 * Fraction to close per step for an easing written as "close `rate` of the gap each
 * 60 fps frame", so it settles at the same speed at 30, 60 or 240 fps.
 */
function perFrame(rate: number, dt: number): number {
  return 1 - Math.pow(1 - rate, dt * 60);
}

function lerpAngle(current: number, target: number, factor: number): number {
  const diff = normalizeAngle(target - current);
  return normalizeAngle(current + diff * factor);
}

export class SpiderBrain {
  readonly pet: PetProfile;
  readonly spec: SpeciesSpec;
  readonly rig: SpiderRigLike;

  state: SpiderState = 'WANDER';
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  heading = 0;
  pitch = 0;
  roll = 0;
  headTilt = 0;
  fullness = 0.6;
  private sated = false;

  private stateTimer = 0;
  private targetPos: Vec3 = { x: 400, y: 400, z: 0 };
  private activeLedge: WindowLedge | null = null;
  private lastWindowSnapshot: { id: number; x: number; y: number } | null = null;
  private activePeek: PeekSpot | null = null;
  private targetPreyId: number | null = null;
  private pounceStart: Vec3 = { x: 0, y: 0, z: 0 };
  private pounceEnd: Vec3 = { x: 0, y: 0, z: 0 };
  private pounceProgress = 0;
  private rappelAnchor: Vec3 | null = null;
  /** Seconds awake and idle with nothing happening (see BORED_AFTER_SEC). */
  private boredSec = 0;
  /** Silk swing of a bored spider: where it started on the ground, and the phase. */
  private dangle: { groundY: number; hangY: number; phase: 'go' | 'swing' | 'back'; swingSec: number } | null = null;
  private rappelSwingPhase = 0;
  private moltTriggered = false;
  private weaveTask: WeaveTask | null = null;
  private bodyVerticalOffset = 0;
  private bodyVerticalVel = 0;
  private timeSec = 0;
  private rngState: number;
  private petCooldownSec = 0;
  private activeEggId: string | null = null;
  private eggSpinRequested = false;
  /** Where the egg sac being spun goes (chosen by triggerSpinEggSac). */
  private eggSpot: { x: number; y: number } | null = null;
  /** Walking to `eggSpot` before spinning. */
  private pendingEggGoal: { x: number; y: number } | null = null;
  /** How long a hurried cursor has stayed inside the flee radius (debounces jittery samples). */
  private cursorThreatSec = 0;
  /** After a dash the spider stays wary: no greeting or hunting near the cursor for a moment. */
  private fleeCooldownSec = 0;
  private fleePlannedFrom: { x: number; y: number } | null = null;
  /** Web site the spider is walking to before it starts spinning. */
  private pendingWeaveSite: WebSite | null = null;
  /** Home nook the spider is walking to before building its retreat/den. */
  private pendingHomeGoal: { x: number; y: number } | null = null;
  private homeCommitEmitted = false;
  /** Cooldowns and state for lovable interactions. */
  private waveCooldownSec = 10;
  private waveSparkEmitted = false;
  private giftCooldownSec = 90;
  private giftDelivered = false;
  /** Mother's live world coordinates when this pet is a spiderling. */
  private motherPos: { x: number; y: number } | null = null;
  /** The web this spider built most recently; it rests on it and rebuilds when it is gone. */
  private ownWebId: number | null = null;
  /** Walking over because the user called it; rewarded once on arrival. */
  private answeringCall = false;
  /** Prey this spider is wrapping or eating right now (released if interrupted). */
  private handledPrey: PreyTarget | null = null;
  /** How long a bonded spider has sat next to a resting cursor (it climbs on after a moment). */
  private cursorRestSec = 0;
  private rideCooldownSec = 0;
  /** Weave sites the spider could not reach recently (hub + when to forget it). */
  private failedWeaveSites: Array<{ x: number; y: number; untilSec: number }> = [];
  /** Local hour of day; injectable so tests do not depend on the wall clock. */
  hourOfDay: () => number = () => new Date().getHours();
  /** What the user is doing (fed by the overlay): 0-1 focus and seconds since last input. */
  private userFocus = 0;
  private userIdleSec = 0;
  /** The other spiders this frame, so this one walks around them (see crowding.ts). */
  private neighbors: Neighbor[] = [];
  /** While the user types: the window they type in, which the spider keeps out of. */
  private avoidZone: Rect | null = null;
  /** Where it usually rests (drifts slowly while it rests): the centre of its ground when it has no web. */
  private home: { x: number; y: number };
  /** Rival it is displaying at (THREAT_DISPLAY). */
  private rival: { x: number; y: number } | null = null;
  /** Latest configured play boundary; screen dimensions come live from WindowWorld. */
  private playZone: PlayZone | null | undefined = null;
  private lastScreenW = 1707;
  private lastScreenH = 960;

  private readonly wrapDuration = 2.4;
  private readonly feedDuration = 4.2;

  constructor(
    pet: PetProfile,
    spec: SpeciesSpec,
    rig: SpiderRigLike,
    initialPos: Vec3,
    seed = 1337,
  ) {
    this.pet = pet;
    this.spec = spec;
    this.rig = rig;
    this.pos = { ...initialPos };
    this.targetPos = { ...initialPos };
    this.home = { x: initialPos.x, y: initialPos.y };
    const h = typeof pet.hunger === 'number' && Number.isFinite(pet.hunger) ? pet.hunger : 75;
    // Pets saved right after a full meal (>95%) wake up sated; others start peckish enough for 1-2 meals.
    this.fullness = h >= 95 ? 0.88 : Math.max(0.25, Math.min(0.62, h * 0.0075));
    this.sated = this.fullness >= FULL_SATIETY_THRESHOLD;
    this.rngState = seed >>> 0 || 42;
    this.rig.setGrowthScale(pet.scale);
    this.rig.scheduler.resetAllFeet(this.pos, this.heading);
    this.transitionTo('WANDER', 2.2);
    this.pickRandomWanderTarget(1600, 900);
  }

  /** Stores the normalized user boundary; bounds follow WindowWorld dimensions automatically. */
  /**
   * The play boundary is a wall for a spider inside it. A spider that is outside (the
   * user just drew a zone elsewhere) is never teleported: it walks in, which looks
   * natural and keeps webs, prey and the gait consistent.
   */
  private keepInsidePlayZone(bounds: PlayBounds, startX: number, startY: number): void {
    if (pointInBounds(this.pos.x, this.pos.y, bounds)) return;
    const wasInside = pointInBounds(startX, startY, bounds);
    if (wasInside) {
      // Stepped over the fence this frame: stop at it.
      const c = clampPointToBounds(this.pos.x, this.pos.y, bounds, 0);
      this.pos.x = c.x;
      this.pos.y = c.y;
      return;
    }
    if (SpiderBrain.WALK_HOME_STATES.has(this.state) && !pointInBounds(this.targetPos.x, this.targetPos.y, bounds, 1)) {
      const entry = clampPointToBounds(this.pos.x, this.pos.y, bounds, 48);
      this.targetPos = { x: entry.x, y: entry.y, z: 0 };
      if (this.state !== 'WANDER') this.transitionTo('WANDER', 10);
    }
  }

  /** States a spider outside the play zone may be pulled out of to walk back in. */
  private static readonly WALK_HOME_STATES: ReadonlySet<SpiderState> = new Set<SpiderState>([
    'IDLE_BREATHE',
    'GROOM',
    'WANDER',
    'COMPANION_PERCH',
    'CURL_SLEEP',
    'MORNING_GREET',
    'CLIMB_WINDOW',
    'PEEK_BEHIND',
  ]);

  /** States in which nothing is happening for the spider (boredom builds up). */
  private static readonly IDLE_STATES: ReadonlySet<SpiderState> = new Set<SpiderState>(['IDLE_BREATHE', 'GROOM', 'WANDER']);

  /**
   * Boredom: awake, idle, nobody playing with it and the user not concentrating, for
   * BORED_AFTER_SEC. Then it says so (onBored) and plays on its own: climbs its silk
   * thread and swings. Food, petting, toys, calls and rides reset it.
   */
  private updateBoredom(dt: number, mode: InteractiveMode, bounds: PlayBounds, callbacks: SpiderCallbacks): void {
    if (mode !== 'passive' || this.userFocus >= FOCUS_THRESHOLD) {
      this.boredSec = 0;
      return;
    }
    if (!SpiderBrain.IDLE_STATES.has(this.state)) return;
    this.boredSec += dt;
    if (this.boredSec < BORED_AFTER_SEC) return;
    this.boredSec = 0;
    callbacks.onBored?.(this.pet.id, this.pos.x, this.pos.y);
    // Climbs up its thread when there is room above; near the top it lowers itself instead.
    const up = Math.min(this.pos.y + DANGLE_HEIGHT, bounds.top - 24);
    const down = Math.max(this.pos.y - DANGLE_HEIGHT, bounds.bottom + 24);
    const climbs = up - this.pos.y >= this.pos.y - down;
    const hangY = climbs ? up : down;
    if (Math.abs(hangY - this.pos.y) < 50) return; // no room either way: it only says it
    this.rappelAnchor = climbs
      ? { x: this.pos.x, y: Math.min(hangY + 90, bounds.top - 4), z: 2 }
      : { x: this.pos.x, y: this.pos.y, z: 2 };
    this.rappelSwingPhase = 0;
    this.dangle = { groundY: this.pos.y, hangY, phase: 'go', swingSec: 0 };
    this.vel.x = 0;
    this.vel.y = 0;
    this.transitionTo('DANGLE', 30);
  }

  setPlayZone(zone: PlayZone | null | undefined): void {
    this.playZone = zone ?? null;
  }

  private currentBounds(screenW = this.lastScreenW, screenH = this.lastScreenH): PlayBounds {
    return resolvePlayBounds(this.playZone, screenW, screenH);
  }

  /** True when the spider is comfortably full and has paused hunting. */
  get isSated(): boolean {
    return this.sated;
  }

  /** Updates mother's coordinates for spiderlings so they can tag along fondly. */
  setMotherPosition(pos: { x: number; y: number } | null): void {
    this.motherPos = pos;
  }

  /** Triggers a brief happy celebration dance (e.g. Pomodoro break or friendly jumping greeting). */
  triggerCelebrate(duration = 2.6): void {
    if (SpiderBrain.CALL_INTERRUPTIBLE_STATES.has(this.state)) {
      this.transitionTo('HAPPY_DANCE', duration);
    }
  }

  /** Sends this spider to claim and build a fresh species-authentic home nook (or corner cobweb for weavers). */
  triggerBuildHome(world: WindowWorld, webs?: WebSystem): boolean {
    if (this.buildsCaptureWebs && webs && this.triggerWeaveWeb(world, webs)) {
      return true;
    }
    const spot = this.pickHomeSpot(world);
    const estSec =
      Math.hypot(spot.x - this.pos.x, spot.y - this.pos.y) /
      Math.max(40, this.spec.walkSpeed * this.pet.scale);
    this.transitionTo('WANDER', Math.max(14.0, estSec + 5.0));
    this.pendingHomeGoal = spot;
    this.homeCommitEmitted = false;
    this.targetPos = { x: spot.x, y: spot.y, z: 0 };
    return true;
  }

  /** Where the user is typing right now (around the text cursor), or null. */
  private typingSpot: TypingSpot | null = null;

  setTypingSpot(spot: TypingSpot | null): void {
    this.typingSpot = spot;
  }

  /** Called by the overlay every frame with every other spider's position. */
  setNeighbors(neighbors: Neighbor[]): void {
    this.neighbors = neighbors;
  }

  /** This spider's personal space in px, for the other spiders' `setNeighbors`. */
  get personalSpace(): number {
    return personalRadius(this.pet.scale);
  }

  /**
   * Called by the overlay every frame. After a long break (>= 5 min idle) a trusting
   * spider welcomes the user back when activity resumes.
   */
  setUserActivity(focus: number, idleSec: number): void {
    const wasAway = this.userIdleSec >= 300;
    this.userFocus = Number.isFinite(focus) ? Math.max(0, Math.min(1, focus)) : 0;
    this.userIdleSec = Number.isFinite(idleSec) ? Math.max(0, idleSec) : 0;
    if (
      wasAway &&
      this.userIdleSec < 2 &&
      (this.pet.trust ?? 0) >= 24 &&
      SpiderBrain.WELCOME_STATES.has(this.state)
    ) {
      this.transitionTo('MORNING_GREET', 2.8);
    }
  }

  private static readonly WELCOME_STATES: ReadonlySet<SpiderState> = new Set<SpiderState>([
    'IDLE_BREATHE',
    'WANDER',
    'GROOM',
    'CURL_SLEEP',
    'COMPANION_PERCH',
  ]);

  /** Character traits from the backend; neutral until the first sanitize fills them. */
  private get traits(): Personality {
    return this.pet.personality ?? NEUTRAL_PERSONALITY;
  }

  /** Centre of its territory: its web's hub, claimed permanent home, else where it usually rests. */
  territoryHome(webs: WebSystem, screenW = 1707, screenH = 960): { x: number; y: number; webRadius: number } {
    const web = this.hasIntactOwnWeb(webs) ? webs.webs.find((w) => w.id === this.ownWebId) : undefined;
    if (web) {
      const hub = web.nodes[web.hubIndex];
      return { x: hub.x, y: hub.y, webRadius: web.radius };
    }
    if (typeof this.pet.homeXNorm === 'number' && typeof this.pet.homeYNorm === 'number') {
      return {
        x: this.pet.homeXNorm * screenW,
        y: this.pet.homeYNorm * screenH,
        webRadius: 0,
      };
    }
    return { x: this.home.x, y: this.home.y, webRadius: 0 };
  }

  private pickHomeSpot(world: WindowWorld): { x: number; y: number } {
    const b = this.currentBounds(world.screenW, world.screenH);
    const sw = Math.max(400, world.screenW);
    const sh = Math.max(300, world.screenH);
    const midX = (b.left + b.right) * 0.5;
    const hasHomeInBounds =
      typeof this.pet.homeXNorm === 'number' &&
      pointInBounds(this.pet.homeXNorm * sw, (this.pet.homeYNorm ?? 0.5) * sh, b, 6);
    const hadHomeLeft = hasHomeInBounds && (this.pet.homeXNorm as number) * sw < midX;
    const leftSide = hasHomeInBounds ? !hadHomeLeft : this.pos.x < midX;
    const edgeX = b.custom ? 32 : Math.max(sw * 0.042, 40);
    const marginX = Math.min(b.w * 0.35, edgeX + this.rand() * 18);
    const x = leftSide ? b.left + marginX : b.right - marginX;
    // Jumping spiders pick high corner silk-tent spots; wolf spiders claim ground-level corner dens; widows prefer upper corners.
    const topBand = this.spec.id === 'jumping' || (this.spec.id === 'black_widow' && this.rand() < 0.7);
    const edgeY = b.custom ? 28 : Math.max(sh * 0.042, 36);
    const marginY = Math.min(b.h * 0.35, edgeY + this.rand() * 16);
    const y = topBand ? b.top - marginY : b.bottom + marginY;
    return clampPointToBounds(x, y, b, 24);
  }

  /** May take part in a territorial clash now (not while eating, molting, weaving, riding...). */
  canClash(mode: InteractiveMode): boolean {
    return mode === 'passive' && SpiderBrain.CLASH_STATES.has(this.state);
  }

  /** Won a clash: face the rival with raised front legs, then chase it off a step if it lingers. */
  threatDisplay(rival: { x: number; y: number }): void {
    this.transitionTo('THREAT_DISPLAY', 1.6);
    this.rival = { x: rival.x, y: rival.y };
  }

  /** Lost a clash: back away from the winner inside active bounds. */
  yieldTo(winner: { x: number; y: number }, world: WindowWorld): void {
    const raw = computeFleeTarget(this.pos, winner, world.screenW, world.screenH, 200 + this.rand() * 80);
    const goal = clampPointToBounds(raw.x, raw.y, this.currentBounds(world.screenW, world.screenH), 28);
    this.transitionTo('FLEE', 1.6);
    this.targetPos = { x: goal.x, y: goal.y, z: 0 };
    // Settle somewhere new rather than walking straight back into the winner's ground.
    this.home = { x: goal.x, y: goal.y };
  }

  private static readonly CLASH_STATES: ReadonlySet<SpiderState> = new Set<SpiderState>([
    'IDLE_BREATHE',
    'GROOM',
    'WANDER',
    'CLIMB_WINDOW',
    'COMPANION_PERCH',
    'CURL_SLEEP',
    'STALK',
    'HUNT_PREY',
    'GUARD_EGG',
  ]);

  private rand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 0xffffffff;
  }

  transitionTo(next: SpiderState, duration: number): void {
    if (this.state === 'DANGLE' && next !== 'DANGLE') {
      // Interrupted on the thread (scared, called...): drop the thread and land.
      this.dangle = null;
      this.rappelAnchor = null;
      this.pitch = 0;
      this.roll = 0;
    }
    this.state = next;
    this.stateTimer = duration;
    this.pendingWeaveSite = null;
    if (next !== 'WANDER') {
      this.pendingHomeGoal = null;
      this.pendingEggGoal = null;
    }
    if (next === 'BUILD_HOME') {
      this.homeCommitEmitted = false;
    }
    if (next === 'CURIOUS_WAVE') {
      this.waveSparkEmitted = false;
    }
    if (next === 'GIFT_USER') {
      this.giftDelivered = false;
    }
    this.answeringCall = false;
    if (this.handledPrey && next !== 'WRAP_PREY' && next !== 'FEED') {
      // Interrupted mid-meal: the half-wrapped cocoon stays put and is picked up again later.
      if (this.handledPrey.handlerId === this.pet.id) this.handledPrey.handlerId = null;
      this.handledPrey = null;
    }
    if (next !== 'PEEK_BEHIND') {
      this.activePeek = null;
    }
    if (next !== 'CLIMB_WINDOW') {
      this.activeLedge = null;
      this.lastWindowSnapshot = null;
    }
    if (next !== 'RAPPEL' && next !== 'POUNCE' && next !== 'DANGLE') {
      this.rappelAnchor = null;
    }
    if (next !== 'WEAVE_WEB' && this.weaveTask) {
      // Interrupted before the frame held: the scaffold is useless and would block the site forever.
      const task = this.weaveTask;
      if (task.web.strands.reduce((n, st) => n + (st.broken ? 0 : 1), 0) < 6) {
        task.system.removeWeb(task.web.id);
        if (this.ownWebId === task.web.id) this.ownWebId = null;
      }
      this.weaveTask = null;
    }
    if (next === 'MOLT') {
      this.moltTriggered = false;
    }
  }

  getPeekingWindowId(): number | null {
    return this.state === 'PEEK_BEHIND' && this.activePeek
      ? this.activePeek.windowId
      : null;
  }

  getDragline(): { from: Vec3; to: Vec3 } | null {
    if (this.state === 'WEAVE_WEB' && this.weaveTask) {
      return {
        from: this.weaveTask.lastAnchor,
        to: { x: this.pos.x, y: this.pos.y, z: this.pos.z + 5 },
      };
    }
    if (this.rappelAnchor && (this.state === 'RAPPEL' || this.state === 'POUNCE' || this.state === 'DANGLE')) {
      return { from: this.rappelAnchor, to: { ...this.pos, z: this.pos.z + 5 } };
    }
    return null;
  }

  triggerManualMolt(): void {
    this.transitionTo('MOLT', 3.4);
  }

  /** Triggered when the user strokes the spider gently in Pet mode or calm hover. */
  triggerPetStroke(callbacks: SpiderCallbacks = {}): void {
    // Riding the cursor already is the closest contact; a hover stroke must not knock it off.
    if (this.petCooldownSec > 0 || this.state === 'RIDE_CURSOR') return;
    this.petCooldownSec = 1.6;
    this.boredSec = 0;
    this.transitionTo('HAPPY_DANCE', 2.4 * traitScale(this.traits.playfulness, 0.4));
    callbacks.onAffectionMotes?.(this.pos.x, this.pos.y, '#fbbf24');
    callbacks.onCareAction?.(this.pet.id, 'pet', this.pos.x, this.pos.y);
  }

  /**
   * An adult mother lays an egg sac where her species would: a cobweb weaver hangs it in
   * her own web near the hub, others tuck it into their home nook (or a sheltered nook
   * they pick now). She walks there first and spins it on the spot.
   */
  triggerSpinEggSac(world: WindowWorld, webs: WebSystem): void {
    const spot = this.eggSite(world, webs);
    this.eggSpot = spot;
    this.eggSpinRequested = false;
    const dist = Math.hypot(spot.x - this.pos.x, spot.y - this.pos.y);
    if (dist < 28) {
      this.transitionTo('SPIN_EGG_SAC', 3.2);
      return;
    }
    const estSec = dist / Math.max(40, this.spec.walkSpeed * this.pet.scale);
    this.transitionTo('WANDER', Math.max(10, estSec + 5));
    this.pendingEggGoal = spot;
    this.targetPos = { x: spot.x, y: spot.y, z: 0 };
  }

  /** Where this mother puts her egg sac (see triggerSpinEggSac), inside the play zone. */
  eggSite(world: WindowWorld, webs: WebSystem): { x: number; y: number } {
    const b = this.currentBounds(world.screenW, world.screenH);
    const web = this.hasIntactOwnWeb(webs) ? webs.webs.find((w) => w.id === this.ownWebId) : undefined;
    let raw: { x: number; y: number };
    if (web) {
      const hub = web.nodes[web.hubIndex];
      // Hung in the tangle just above the hub, where she sits guarding it.
      raw = { x: hub.x, y: hub.y + Math.min(40, web.radius * 0.35) };
    } else if (typeof this.pet.homeXNorm === 'number' && typeof this.pet.homeYNorm === 'number') {
      raw = { x: this.pet.homeXNorm * world.screenW, y: this.pet.homeYNorm * world.screenH };
    } else {
      raw = this.pickHomeSpot(world);
    }
    return clampPointToBounds(raw.x, raw.y, b, 40);
  }

  /**
   * Finds the nearest supported spot (screen corner or a gap between surfaces) and walks
   * there to spin. Returns false when no free spot exists: silk is never strung in open air.
   */
  triggerWeaveWeb(world: WindowWorld, webs: WebSystem): boolean {
    // Only web-building species weave; one web per spider; never evict someone else's web.
    if (!this.buildsCaptureWebs || this.hasIntactOwnWeb(webs) || webs.isFull()) return false;
    const site = findWebSite(
      this.pos.x,
      this.pos.y,
      world.screenW,
      world.screenH,
      world.windows,
      this.blockedWebSpots(webs),
      this.currentBounds(world.screenW, world.screenH),
    );
    if (!site) return false;
    const start = site.anchors[0];
    const dist = Math.hypot(start.x - this.pos.x, start.y - this.pos.y);
    if (dist < WEAVE_ARRIVE_RADIUS) {
      return this.startWeaving(site, webs);
    }
    const walkSpeed = Math.max(40, this.spec.walkSpeed * this.pet.scale);
    const estSec = dist / walkSpeed;
    this.transitionTo('WANDER', Math.max(14.0, estSec + 6.0));
    this.targetPos = { x: start.x, y: start.y, z: 0 };
    this.pendingWeaveSite = site;
    return true;
  }

  /** Starts (or resumes) wrapping, or eating if the prey is already fully wrapped. */
  private beginHandling(prey: PreyTarget): void {
    this.boredSec = 0;
    prey.trapped = true;
    const wrapped = prey.wrapProgress ?? 0;
    if (wrapped >= 1) {
      this.transitionTo('FEED', this.feedDuration * (1 - Math.min(0.95, prey.feedProgress ?? 0)));
    } else {
      prey.wrapProgress = Math.max(0.05, wrapped);
      this.transitionTo('WRAP_PREY', this.wrapDuration * (1 - Math.min(0.95, prey.wrapProgress)));
    }
    prey.handlerId = this.pet.id;
    this.handledPrey = prey;
    this.targetPreyId = prey.id;
  }

  /** True for species that build capture webs (only cobweb weavers in this app). */
  private get buildsCaptureWebs(): boolean {
    return SPIDER_SCIENCE[this.spec.id]?.webStyle === 'cobweb';
  }

  /** Day hunters (jumping spiders) hunt more by day, night hunters (wolf spiders, widows) at night. */
  private huntingHourFactor(): number {
    const activeAt = SPIDER_SCIENCE[this.spec.id]?.activeAt;
    if (!activeAt) return 1;
    const dark = isWeavingHour(this.hourOfDay());
    return (activeAt === 'night') === dark ? 1.4 : 0.7;
  }

  /** Existing webs plus sites this spider recently failed to reach. */
  private blockedWebSpots(webs: WebSystem): Array<{ centerX: number; centerY: number }> {
    this.failedWeaveSites = this.failedWeaveSites.filter((f) => f.untilSec > this.timeSec);
    return [...webs.webs, ...this.failedWeaveSites.map((f) => ({ centerX: f.x, centerY: f.y }))];
  }

  hasIntactOwnWeb(webs: WebSystem): boolean {
    if (this.ownWebId === null) return false;
    const web = webs.webs.find((w) => w.id === this.ownWebId);
    return !!web && web.strands.reduce((n, st) => n + (st.broken ? 0 : 1), 0) >= 6;
  }

  /**
   * Builds the species' real web. Only cobweb weavers (black widows) build capture webs:
   * a 3D tangle laid strand by strand, mooring lines to the supports first.
   */
  private startWeaving(site: WebSite, webs: WebSystem): boolean {
    const web = webs.beginSheetWeb(site.anchors, () => this.rand());
    if (!web || !web.plannedStrands) return false;
    this.ownWebId = web.id;
    this.failedWeaveSites = this.failedWeaveSites.filter(
      (f) => Math.hypot(f.x - site.hubX, f.y - site.hubY) > SAME_SITE_RADIUS,
    );

    const steps: WeaveTask['steps'] = web.plannedStrands.map(([, to], idx) => ({
      x: web.nodes[to].x,
      y: web.nodes[to].y,
      onReach: () => {
        webs.layPlannedStrand(web, idx);
      },
    }));
    const hub = web.nodes[web.hubIndex];
    // Finish by settling on the tangle's heart to wait for prey.
    steps.push({ x: hub.x, y: hub.y, onReach: () => {} });

    this.transitionTo('WEAVE_WEB', Math.max(32.0, steps.length * 1.4));
    this.weaveTask = {
      web,
      system: webs,
      steps,
      stepIdx: 0,
      lastAnchor: { x: this.pos.x, y: this.pos.y, z: 2 },
    };
    return true;
  }

  private pickRandomWanderTarget(screenW: number, screenH: number): void {
    const b = this.currentBounds(screenW, screenH);
    const padX = Math.min(64, Math.max(24, b.w * 0.16));
    const padY = Math.min(64, Math.max(24, b.h * 0.16));
    const spanX = Math.max(24, b.w - padX * 2);
    const spanY = Math.max(24, b.h - padY * 2);
    for (let attempt = 0; attempt < 8; attempt++) {
      this.targetPos = {
        x: b.left + padX + this.rand() * spanX,
        y: b.bottom + padY + this.rand() * spanY,
        z: 0,
      };
      if (!this.avoidZone || !insideRect(this.targetPos, this.avoidZone)) return;
    }
  }

  /**
   * Keeps the spider off the spot the user is typing at (always, while they are active)
   * and, during steady typing, out of the whole window they type in. A spider inside
   * walks to the nearest point outside.
   */
  private keepOutOfTypingWindow(world: WindowWorld, mode: InteractiveMode): void {
    const passive = mode === 'passive';
    const windowZone =
      passive && this.userFocus >= FOCUS_THRESHOLD ? focusZone(world.windows, world.screenW, world.screenH) : null;
    const spot = passive ? (this.typingSpot?.rect ?? null) : null;
    // The caret spot wins when the spider stands in it; otherwise the window zone applies.
    this.avoidZone = spot && insideRect(this.pos, spot) ? spot : (windowZone ?? spot);
    const zone = this.avoidZone;
    if (!zone || !SpiderBrain.LEAVE_ZONE_STATES.has(this.state) || !insideRect(this.pos, zone)) return;
    if (this.state === 'WANDER' && !insideRect(this.targetPos, zone)) return; // already leaving
    const exit = nearestExit(this.pos, zone, world.screenW, world.screenH);
    if (!exit) return;
    const clamped = clampPointToBounds(exit.x, exit.y, this.currentBounds(world.screenW, world.screenH), 24);
    this.transitionTo('WANDER', 8.0);
    this.targetPos = { x: clamped.x, y: clamped.y, z: 0 };
  }

  private static readonly LEAVE_ZONE_STATES: ReadonlySet<SpiderState> = new Set<SpiderState>([
    'IDLE_BREATHE',
    'GROOM',
    'WANDER',
    'COMPANION_PERCH',
    'CLIMB_WINDOW',
    'CURL_SLEEP',
  ]);

  update(
    dt: number,
    world: WindowWorld,
    webs: WebSystem,
    cursor: { x: number; y: number; vx: number; vy: number },
    inputImpulse: number,
    screenFlash: ScreenFlash | null,
    preys: PreyTarget[],
    config: AppConfig,
    mode: InteractiveMode,
    callbacks: SpiderCallbacks = {},
    eggs: EggSacRecord[] = [],
  ): void {
    // Up to 25 fps worth of step: the overlay runs at 30 fps when calm (see framePacing).
    const safeDt = Math.min(0.04, Math.max(0.001, dt));
    this.lastScreenW = world.screenW;
    this.lastScreenH = world.screenH;
    this.playZone = config.playZone ?? null;
    const boundsNow = this.currentBounds(world.screenW, world.screenH);
    const startX = this.pos.x;
    const startY = this.pos.y;
    this.timeSec += safeDt;
    this.fullness = Math.max(0.05, this.fullness - safeDt * DIGESTION_RATE_PER_SEC * traitScale(this.traits.appetite, 0.35));
    if (this.fullness >= FULL_SATIETY_THRESHOLD) {
      this.sated = true;
    } else if (this.fullness <= HUNGRY_RESUME_THRESHOLD) {
      this.sated = false;
    }
    this.stateTimer -= safeDt;
    if (this.petCooldownSec > 0) this.petCooldownSec = Math.max(0, this.petCooldownSec - safeDt);
    if (this.fleeCooldownSec > 0) this.fleeCooldownSec = Math.max(0, this.fleeCooldownSec - safeDt);
    if (this.rideCooldownSec > 0) this.rideCooldownSec = Math.max(0, this.rideCooldownSec - safeDt);
    if (this.waveCooldownSec > 0) this.waveCooldownSec = Math.max(0, this.waveCooldownSec - safeDt);
    if (this.giftCooldownSec > 0) this.giftCooldownSec = Math.max(0, this.giftCooldownSec - safeDt);

    // Spring-damper vertical body suspension for natural landing/step bounce
    const springForce = -110 * this.bodyVerticalOffset - 14 * this.bodyVerticalVel;
    this.bodyVerticalVel += springForce * safeDt;
    this.bodyVerticalOffset = Math.max(-5, Math.min(5, this.bodyVerticalOffset + this.bodyVerticalVel * safeDt));

    const cursorSpeed = Math.hypot(cursor.vx, cursor.vy);
    const distToCursor = Math.hypot(cursor.x - this.pos.x, cursor.y - this.pos.y);

    if (this.state === 'CLIMB_WINDOW' && this.activeLedge) {
      const w = world.getWindowById(this.activeLedge.windowId);
      if (!w) {
        this.rappelAnchor = { x: this.pos.x, y: Math.min(world.screenH - 20, this.pos.y + 80), z: 2 };
        this.rappelSwingPhase = 0;
        this.transitionTo('RAPPEL', 2.2);
      } else if (this.lastWindowSnapshot) {
        const dx = w.left - this.lastWindowSnapshot.x;
        const dy = w.top - this.lastWindowSnapshot.y;
        if (Math.hypot(dx, dy) > 45) {
          this.rappelAnchor = { x: this.pos.x, y: this.pos.y + 60, z: 2 };
          this.rappelSwingPhase = 0;
          this.transitionTo('RAPPEL', 2.0);
        } else {
          this.pos.x += dx;
          this.pos.y += dy;
          this.targetPos.x += dx;
          this.targetPos.y += dy;
          this.lastWindowSnapshot = { id: w.id, x: w.left, y: w.top };
        }
      }
    }

    this.keepOutOfTypingWindow(world, mode);

    const fledFromCursor =
      mode === 'passive' && this.maybeFleeFromCursor(cursor, distToCursor, cursorSpeed, world, safeDt, callbacks);
    if (mode === 'passive' && !fledFromCursor) {
      this.maybeClimbOntoCursor(distToCursor, cursorSpeed, safeDt, callbacks);
    }

    if (
      !fledFromCursor &&
      this.state !== 'RIDE_CURSOR' &&
      this.state !== 'FREEZE' &&
      this.state !== 'POUNCE' &&
      this.state !== 'MOLT' &&
      this.state !== 'RAPPEL' &&
      this.state !== 'BUILD_HOME' &&
      this.state !== 'WRAP_PREY' &&
      this.state !== 'FEED' &&
      this.state !== 'HAPPY_DANCE' &&
      this.state !== 'CURIOUS_WAVE' &&
      this.state !== 'GIFT_USER' &&
      this.state !== 'MORNING_GREET' &&
      this.state !== 'SPIN_EGG_SAC'
    ) {
      const trust = this.pet.trust ?? 28;
      // Bonded spiders grow braver around the user's cursor; young/low-trust spiderlings startle easier
      const startleSpeedThresh = trust < 25 ? 950 : trust >= 55 ? 1950 : 1350;
      const startleDistThresh = trust < 25 ? 125 : 95;
      const startledByCursor =
        mode === 'passive' && distToCursor < startleDistThresh && cursorSpeed > startleSpeedThresh;
      const startledByImpulse =
        this.state !== 'WEAVE_WEB' &&
        config.vibrationReaction &&
        inputImpulse > 0.68 &&
        trust < 70 &&
        this.rand() < 0.25;
      const startledByFlash =
        this.state !== 'WEAVE_WEB' &&
        config.screenFlashReaction &&
        screenFlash !== null &&
        screenFlash.strength > 0.35 &&
        trust < 75;

      if (startledByCursor || startledByImpulse || startledByFlash) {
        if (startledByCursor && this.rand() < 0.55) {
          const awayAngle = Math.atan2(this.pos.y - cursor.y, this.pos.x - cursor.x);
          const fled = clampPointToBounds(
            this.pos.x + Math.cos(awayAngle) * 260,
            this.pos.y + Math.sin(awayAngle) * 260,
            boundsNow,
            28,
          );
          this.targetPos = { x: fled.x, y: fled.y, z: 0 };
          this.transitionTo('FLEE', 1.3);
        } else {
          if (screenFlash) {
            this.heading = lerpAngle(
              this.heading,
              Math.atan2(screenFlash.y - this.pos.y, screenFlash.x - this.pos.x),
              0.5,
            );
          }
          this.transitionTo('FREEZE', 0.85 + this.rand() * 0.7);
        }
      }
    }

    // Daily Morning Greet when cursor first moves near a trusting spider today
    if (
      mode === 'passive' &&
      !this.pet.daily?.greetedToday &&
      (this.pet.trust ?? 0) >= 24 &&
      distToCursor < 480 &&
      cursorSpeed > 25 &&
      cursorSpeed <= CALM_CURSOR_SPEED &&
      this.fleeCooldownSec <= 0 &&
      (this.state === 'WANDER' || this.state === 'IDLE_BREATHE')
    ) {
      this.transitionTo('MORNING_GREET', 2.8);
    }

    if (
      (mode === 'laser' || mode === 'bait' || mode === 'pet') &&
      this.state !== 'POUNCE' &&
      this.state !== 'MOLT' &&
      this.state !== 'RAPPEL' &&
      this.state !== 'WRAP_PREY' &&
      this.state !== 'FEED' &&
      this.state !== 'HAPPY_DANCE'
    ) {
      const clampedToy = clampPointToBounds(cursor.x, cursor.y, boundsNow, 24);
      this.targetPos = { x: clampedToy.x, y: clampedToy.y, z: 0 };
      if (mode === 'pet') {
        if (distToCursor < 42) {
          this.triggerPetStroke(callbacks);
        } else {
          this.state = 'COMPANION_PERCH';
          this.stateTimer = 0.6;
        }
      } else if (distToCursor < this.spec.pounceRange * 0.75 && distToCursor > 36 && mode === 'laser') {
        this.startPounce(clampedToy.x, clampedToy.y, callbacks);
      } else {
        this.state = 'STALK';
        this.stateTimer = 0.5;
      }
    }

    if (
      mode === 'passive' &&
      this.fleeCooldownSec <= 0 &&
      (this.state === 'WANDER' || this.state === 'IDLE_BREATHE' || this.state === 'CLIMB_WINDOW')
    ) {
      let bestPrey: PreyTarget | null = null;
      let bestScore = Infinity;
      for (const p of preys) {
        if (p.consumed || (p.handlerId && p.handlerId !== this.pet.id)) continue;
        const alreadyStarted = (p.wrapProgress ?? 0) > 0 || (p.feedProgress ?? 0) > 0;
        // Sated spiders ignore wandering/trapped autonomous bugs (user-dropped treats still appeal unless >92% full).
        if (this.sated && !alreadyStarted && !(p.userDropped && this.fullness < 0.92)) continue;
        const d = Math.hypot(p.x - this.pos.x, p.y - this.pos.y);
        // A cocoon it already started is its stored meal: it goes back for it first.
        const cocoon = (p.wrapProgress ?? 0) > 0;
        const score = cocoon ? d * 0.2 : p.trapped ? d * 0.35 : d;
        if (d < 520 && score < bestScore) {
          bestScore = score;
          bestPrey = p;
        }
      }
      const huntChance =
        0.25 * (0.4 + config.aggression) * traitScale(this.traits.appetite, 0.5) * this.huntingHourFactor();
      const sure =
        bestPrey &&
        (bestPrey.trapped ||
          (bestPrey.wrapProgress ?? 0) > 0 ||
          (bestPrey.userDropped && this.fullness < 0.92));
      if (bestPrey && (sure || (!this.sated && this.rand() < huntChance))) {
        this.targetPreyId = bestPrey.id;
        this.transitionTo('HUNT_PREY', 6.5);
      }
    }

    let airborne = false;
    let crouching = false;
    let grooming = false;
    let webSpinning = false;
    let happyDance = false;
    let sleeping = false;

    this.updateBoredom(safeDt, mode, boundsNow, callbacks);

    if (
      (this.state === 'IDLE_BREATHE' || this.state === 'CURL_SLEEP') &&
      typeof this.pet.homeXNorm !== 'number'
    ) {
      // Until a spider claims its permanent home, its resting spot drifts slowly around it.
      this.home.x += (this.pos.x - this.home.x) * safeDt * 0.02;
      this.home.y += (this.pos.y - this.home.y) * safeDt * 0.02;
    }

    switch (this.state) {
      case 'DANGLE': {
        // Bored: climbs its own silk thread, swings and kicks for a while, slides back down.
        const d = this.dangle;
        if (!d || !this.rappelAnchor) {
          this.transitionTo('IDLE_BREATHE', 1.5);
          break;
        }
        airborne = true;
        this.vel.x = 0;
        const sign = Math.sign(d.hangY - d.groundY);
        if (d.phase === 'go') {
          this.vel.y = sign * DANGLE_CLIMB_SPEED;
          this.pos.y += this.vel.y * safeDt;
          this.pitch = 0.5 * sign;
          if ((this.pos.y - d.hangY) * sign >= 0) {
            this.pos.y = d.hangY;
            d.phase = 'swing';
          }
        } else if (d.phase === 'swing') {
          this.vel.y = 0;
          d.swingSec += safeDt;
          this.rappelSwingPhase += safeDt * 2.4;
          this.pos.x = this.rappelAnchor.x + Math.sin(this.rappelSwingPhase) * 14;
          this.roll = Math.sin(this.rappelSwingPhase) * 0.22;
          happyDance = d.swingSec > 1.2 && d.swingSec < 2.6;
          if (d.swingSec > 4.2) d.phase = 'back';
        } else {
          this.vel.y = -sign * DANGLE_CLIMB_SPEED * 1.3;
          this.pos.x += (this.rappelAnchor.x - this.pos.x) * perFrame(0.15, safeDt);
          this.pos.y += this.vel.y * safeDt;
          this.roll *= 1 - perFrame(0.15, safeDt);
          if ((this.pos.y - d.groundY) * sign <= 0) {
            this.pos.y = d.groundY;
            this.pitch = 0;
            this.roll = 0;
            this.dangle = null;
            this.rappelAnchor = null;
            this.bodyVerticalVel = -30;
            this.rig.scheduler.resetAllFeet(this.pos, this.heading);
            this.transitionTo('IDLE_BREATHE', 1.8);
          }
        }
        this.pos.z = 6;
        break;
      }

      case 'THREAT_DISPLAY': {
        // Raised front legs (groom clip) while facing the rival; then a short charge if it stays close.
        grooming = true;
        this.vel.x = 0;
        this.vel.y = 0;
        const rival = this.rival;
        if (rival) {
          this.heading = lerpAngle(this.heading, Math.atan2(rival.y - this.pos.y, rival.x - this.pos.x), safeDt * 8);
        }
        this.headTilt = 0.22;
        if (this.stateTimer <= 0) {
          this.headTilt = 0;
          if (rival && Math.hypot(rival.x - this.pos.x, rival.y - this.pos.y) < 140) {
            this.targetPos = { x: rival.x, y: rival.y, z: 0 };
            this.transitionTo('STALK', 0.8);
          } else {
            this.transitionTo('IDLE_BREATHE', 1.2);
          }
          this.rival = null;
        }
        break;
      }

      case 'IDLE_BREATHE': {
        this.vel.x = 0;
        this.vel.y = 0;
        this.pos.z += (0 - this.pos.z) * perFrame(0.15, safeDt);
        this.pitch *= 1 - perFrame(0.15, safeDt);
        this.roll *= 1 - perFrame(0.15, safeDt);
        if (distToCursor < 320) {
          const lookAngle = Math.atan2(cursor.y - this.pos.y, cursor.x - this.pos.x);
          this.heading = lerpAngle(this.heading, lookAngle, safeDt * 2.5);
          this.headTilt = Math.sin(this.timeSec * 2.2) * (this.spec.id === 'jumping' ? 0.16 : 0.05);
        } else {
          this.headTilt *= 1 - perFrame(0.10, safeDt);
        }
        if (this.stateTimer <= 0) {
          this.chooseNextActivity(world, webs, cursor, config, eggs);
        }
        break;
      }

      case 'GROOM': {
        grooming = true;
        this.vel.x = 0;
        this.vel.y = 0;
        if (this.stateTimer <= 0) {
          this.chooseNextActivity(world, webs, cursor, config, eggs);
        }
        break;
      }

      case 'FREEZE': {
        crouching = true;
        this.vel.x = 0;
        this.vel.y = 0;
        if (this.stateTimer <= 0) {
          this.chooseNextActivity(world, webs, cursor, config, eggs);
        }
        break;
      }

      case 'WANDER':
      case 'FLEE': {
        const desiredSpeed =
          this.state === 'FLEE'
            ? this.spec.runSpeed * 1.15
            : this.spec.walkSpeed * this.pet.scale * traitScale(this.traits.laziness, -0.15);
        this.pos.z += (0 - this.pos.z) * perFrame(0.2, safeDt);
        this.steerToward(this.targetPos.x, this.targetPos.y, desiredSpeed, safeDt);
        const rem = Math.hypot(this.targetPos.x - this.pos.x, this.targetPos.y - this.pos.y);
        if (this.pendingEggGoal && (rem < 28 || this.stateTimer <= 0)) {
          // At the chosen spot (or held up on the way: spin where she is).
          if (rem >= 28) this.eggSpot = { x: this.pos.x, y: this.pos.y };
          this.pendingEggGoal = null;
          this.eggSpinRequested = false;
          this.transitionTo('SPIN_EGG_SAC', 3.2);
        } else if (this.pendingHomeGoal && rem < 28) {
          this.pendingHomeGoal = null;
          this.transitionTo('BUILD_HOME', 3.0);
        } else if (this.pendingHomeGoal && this.stateTimer <= 0) {
          this.pendingHomeGoal = null;
          this.chooseNextActivity(world, webs, cursor, config, eggs);
        } else if (this.pendingWeaveSite && rem < WEAVE_ARRIVE_RADIUS) {
          // Windows may have moved on the way: re-survey and spin only if the planned spot still holds silk.
          const planned = this.pendingWeaveSite;
          const blocked = this.blockedWebSpots(webs);
          const site = listWebSites(world.screenW, world.screenH, world.windows, boundsNow).find(
            (s) =>
              s.kind === planned.kind &&
              Math.hypot(s.hubX - planned.hubX, s.hubY - planned.hubY) < SAME_SITE_RADIUS &&
              !blocked.some((b) => Math.hypot(b.centerX - s.hubX, b.centerY - s.hubY) < SAME_SITE_RADIUS),
          );
          if (site) {
            this.startWeaving(site, webs);
          } else {
            this.transitionTo('IDLE_BREATHE', 1.2);
          }
        } else if (this.pendingWeaveSite && this.stateTimer <= 0) {
          // Could not get there (off-screen, blocked): remember it so the next attempt picks elsewhere.
          const failed = this.pendingWeaveSite;
          this.failedWeaveSites.push({ x: failed.hubX, y: failed.hubY, untilSec: this.timeSec + FAILED_SITE_MEMORY_SEC });
          this.chooseNextActivity(world, webs, cursor, config, eggs);
        } else if (rem < 20 || this.stateTimer <= 0) {
          this.chooseNextActivity(world, webs, cursor, config, eggs);
        }
        break;
      }

      case 'CLIMB_WINDOW': {
        if (!this.activeLedge) {
          this.transitionTo('WANDER', 2.5);
          break;
        }
        this.pos.z += (2.5 - this.pos.z) * perFrame(0.15, safeDt);
        this.steerToward(this.targetPos.x, this.targetPos.y, this.spec.walkSpeed * 0.9, safeDt);
        const rem = Math.hypot(this.targetPos.x - this.pos.x, this.targetPos.y - this.pos.y);
        if (rem < 16) {
          const useEnd1 =
            Math.hypot(this.activeLedge.x1 - this.pos.x, this.activeLedge.y1 - this.pos.y) > 40;
          this.targetPos = useEnd1
            ? { x: this.activeLedge.x1, y: this.activeLedge.y1, z: 2.5 }
            : { x: this.activeLedge.x2, y: this.activeLedge.y2, z: 2.5 };
        }
        if (this.stateTimer <= 0) {
          this.transitionTo('WANDER', 2.8);
          this.pickRandomWanderTarget(world.screenW, world.screenH);
        }
        break;
      }

      case 'PEEK_BEHIND': {
        if (!this.activePeek) {
          this.transitionTo('WANDER', 2.5);
          break;
        }
        const phase = this.stateTimer;
        if (phase > 2.2) {
          this.pos.z += (-14 - this.pos.z) * perFrame(0.18, safeDt);
          this.steerToward(this.activePeek.hideX, this.activePeek.hideY, this.spec.walkSpeed, safeDt);
        } else if (phase > 0.6) {
          this.pos.z += (-12 - this.pos.z) * perFrame(0.12, safeDt);
          const peekX = (this.activePeek.hideX + this.activePeek.edgeX) * 0.5;
          const peekY = (this.activePeek.hideY + this.activePeek.edgeY) * 0.5;
          this.steerToward(peekX, peekY, this.spec.walkSpeed * 0.5, safeDt);
          this.heading = lerpAngle(this.heading, this.activePeek.peekHeading, safeDt * 4);
        } else {
          this.pos.z += (0 - this.pos.z) * perFrame(0.2, safeDt);
          this.steerToward(this.activePeek.edgeX, this.activePeek.edgeY, this.spec.walkSpeed, safeDt);
        }
        if (this.stateTimer <= 0) {
          this.pos.z = 0;
          this.transitionTo('IDLE_BREATHE', 1.4);
        }
        break;
      }

      case 'STALK': {
        crouching = true;
        const creepDist = Math.hypot(this.targetPos.x - this.pos.x, this.targetPos.y - this.pos.y);
        const desiredSpeed = mode === 'laser' ? this.spec.runSpeed : this.spec.walkSpeed * 0.68;
        this.pos.z += (-1.5 - this.pos.z) * perFrame(0.2, safeDt);
        this.steerToward(this.targetPos.x, this.targetPos.y, desiredSpeed, safeDt);

        if (creepDist < 28 || this.stateTimer <= 0) {
          this.transitionTo('IDLE_BREATHE', 1.6);
        }
        break;
      }

      case 'POUNCE': {
        airborne = true;
        this.pounceProgress = Math.min(1, this.pounceProgress + safeDt * 3.2);
        const t = this.pounceProgress;
        this.pos.x = this.pounceStart.x + (this.pounceEnd.x - this.pounceStart.x) * t;
        this.pos.y = this.pounceStart.y + (this.pounceEnd.y - this.pounceStart.y) * t;
        this.pos.z = Math.sin(t * Math.PI) * 34 * this.spec.pouncePower * this.pet.scale;
        this.pitch = -Math.cos(t * Math.PI) * 0.34;
        this.vel.x = (this.pounceEnd.x - this.pounceStart.x) * 3.2;
        this.vel.y = (this.pounceEnd.y - this.pounceStart.y) * 3.2;

        if (this.pounceProgress >= 1) {
          this.pos.z = 0;
          this.pitch = 0;
          this.vel.x = 0;
          this.vel.y = 0;
          this.bodyVerticalVel = -42; // cushioned landing compression
          this.rig.scheduler.resetAllFeet(this.pos, this.heading);

          const prey =
            this.targetPreyId !== null
              ? preys.find((p) => p.id === this.targetPreyId && !p.consumed)
              : null;
          if (prey && Math.hypot(prey.x - this.pos.x, prey.y - this.pos.y) < 44) {
            this.beginHandling(prey);
          } else {
            this.transitionTo('IDLE_BREATHE', 1.1);
          }
        }
        break;
      }

      case 'WEAVE_WEB': {
        webSpinning = true;
        if (
          !this.weaveTask ||
          this.weaveTask.stepIdx >= this.weaveTask.steps.length ||
          this.stateTimer <= 0 ||
          !webs.webs.includes(this.weaveTask.web)
        ) {
          this.transitionTo('IDLE_BREATHE', 1.4);
          break;
        }

        const step = this.weaveTask.steps[this.weaveTask.stepIdx];
        const weaveSpeed = Math.max(185, this.spec.runSpeed * 1.15) * this.pet.scale;
        this.steerToward(step.x, step.y, weaveSpeed, safeDt);
        const rem = Math.hypot(step.x - this.pos.x, step.y - this.pos.y);
        if (rem < 26) {
          step.onReach();
          callbacks.onSilkPluck?.(step.x, step.y, 0.45);
          this.weaveTask.lastAnchor = { x: step.x, y: step.y, z: 2 };
          this.weaveTask.stepIdx++;
        }
        break;
      }

      case 'HUNT_PREY': {
        const prey = preys.find(
          (p) => p.id === this.targetPreyId && !p.consumed && (!p.handlerId || p.handlerId === this.pet.id),
        );
        if (!prey) {
          this.transitionTo('WANDER', 2.0);
          break;
        }

        const leadX = prey.x + (prey.vx ?? 0) * 0.14;
        const leadY = prey.y + (prey.vy ?? 0) * 0.14;
        const huntSpeed = Math.max(245, this.spec.runSpeed * 1.28) * this.pet.scale;
        const preyDist = Math.hypot(prey.x - this.pos.x, prey.y - this.pos.y);
        const preySpeed = Math.hypot(prey.vx ?? 0, prey.vy ?? 0);
        if (preyDist < STALK_DISTANCE && preyDist > 96 && preySpeed < STALKABLE_PREY_SPEED && (prey.wrapProgress ?? 0) <= 0) {
          // The hunter's approach: crouched, it creeps a few steps and freezes, creeps and freezes.
          crouching = true;
          const creeping = (this.timeSec * 1.5) % 1 < 0.6;
          if (creeping) {
            this.steerToward(leadX, leadY, this.spec.walkSpeed * 0.5 * this.pet.scale, safeDt);
          } else {
            this.vel.x = 0;
            this.vel.y = 0;
            this.heading = lerpAngle(this.heading, Math.atan2(prey.y - this.pos.y, prey.x - this.pos.x), safeDt * 6);
          }
          // Stalking is slow: give the hunt the time it needs.
          this.stateTimer = Math.max(this.stateTimer, 1.5);
        } else {
          this.steerToward(leadX, leadY, huntSpeed, safeDt);
        }

        const d = Math.hypot(prey.x - this.pos.x, prey.y - this.pos.y);
        if (d < 34) {
          this.beginHandling(prey);
        } else if (d < 96 && this.spec.pouncePower > 0.5) {
          this.startPounce(leadX, leadY, callbacks);
        } else if (this.stateTimer <= 0) {
          this.transitionTo('WANDER', 2.0);
        }
        break;
      }

      case 'WRAP_PREY': {
        webSpinning = true;
        const prey = preys.find((p) => p.id === this.targetPreyId && !p.consumed);
        if (!prey) {
          this.transitionTo('IDLE_BREATHE', 1.0);
          break;
        }
        const orbitAng = this.timeSec * 8.5;
        this.pos.x = prey.x + Math.cos(orbitAng) * 11;
        this.pos.y = prey.y + Math.sin(orbitAng) * 11;
        this.heading = orbitAng + Math.PI * 0.5;
        this.vel.x = -Math.sin(orbitAng) * 90;
        this.vel.y = Math.cos(orbitAng) * 90;

        prey.wrapProgress = Math.max(prey.wrapProgress ?? 0, Math.min(1, 1 - this.stateTimer / this.wrapDuration));
        if (this.stateTimer <= 0) {
          prey.wrapProgress = 1;
          prey.feedProgress = 0.02;
          this.transitionTo('FEED', this.feedDuration);
        }
        break;
      }

      case 'FEED': {
        crouching = true;
        grooming = true;
        this.vel.x = 0;
        this.vel.y = 0;
        const prey = preys.find((p) => p.id === this.targetPreyId && !p.consumed);
        if (prey) {
          this.heading = lerpAngle(
            this.heading,
            Math.atan2(prey.y - this.pos.y, prey.x - this.pos.x),
            safeDt * 8,
          );
          prey.feedProgress = Math.max(prey.feedProgress ?? 0, Math.min(1, 1 - this.stateTimer / this.feedDuration));
          if (this.stateTimer <= 0) {
            prey.consumed = true;
            this.fullness = Math.min(1, this.fullness + 0.48);
            this.sated = this.fullness >= FULL_SATIETY_THRESHOLD;
            callbacks.onFeedBug?.(this.pet.id, prey.id, this.pos.x, this.pos.y);
            prey.handlerId = null;
            this.handledPrey = null;
            this.targetPreyId = null;
          }
        }
        if (this.stateTimer <= 0) {
          this.transitionTo('GROOM', 1.8);
        }
        break;
      }

      case 'MOLT': {
        this.vel.x = 0;
        this.vel.y = 0;
        if (this.stateTimer > 1.3) {
          this.roll = Math.sin(this.timeSec * 36) * 0.14;
        } else {
          this.roll = 0;
          if (!this.moltTriggered) {
            this.moltTriggered = true;
            callbacks.onMolt?.(this.pet.id, { ...this.pos }, this.heading);
            this.rig.setGrowthScale(this.pet.scale);
          }
          this.steerToward(
            this.pos.x + Math.cos(this.heading) * 40,
            this.pos.y + Math.sin(this.heading) * 40,
            this.spec.walkSpeed * 0.65,
            safeDt,
          );
        }
        if (this.stateTimer <= 0) {
          this.transitionTo('IDLE_BREATHE', 1.6);
        }
        break;
      }

      case 'RAPPEL': {
        airborne = true;
        this.rappelSwingPhase += safeDt * 4.5;
        const swayX = Math.sin(this.rappelSwingPhase) * 18;
        this.vel.x = Math.cos(this.rappelSwingPhase) * 36;
        this.vel.y = -58;
        if (this.rappelAnchor) {
          this.pos.x = this.rappelAnchor.x + swayX;
        }
        this.pos.y = Math.max(40, this.pos.y + this.vel.y * safeDt);
        this.pos.z = Math.max(0, 12 * Math.sin(this.stateTimer * 2));
        this.pitch = 0.25;
        this.roll = Math.sin(this.rappelSwingPhase) * 0.16;
        if (this.stateTimer <= 0 || this.pos.y <= 50) {
          this.pos.z = 0;
          this.pitch = 0;
          this.roll = 0;
          this.bodyVerticalVel = -36;
          this.rig.scheduler.resetAllFeet(this.pos, this.heading);
          this.transitionTo('WANDER', 2.5);
          this.pickRandomWanderTarget(world.screenW, world.screenH);
        }
        break;
      }

      case 'HAPPY_DANCE': {
        happyDance = true;
        this.vel.x = 0;
        this.vel.y = 0;
        this.pos.z += (0 - this.pos.z) * perFrame(0.2, safeDt);
        const lookA = Math.atan2(cursor.y - this.pos.y, cursor.x - this.pos.x);
        this.heading = lerpAngle(this.heading, lookA, safeDt * 6);
        this.headTilt = 0.18;
        if (this.stateTimer <= 0) {
          this.headTilt = 0;
          this.transitionTo('IDLE_BREATHE', 1.6);
        }
        break;
      }

      case 'MORNING_GREET': {
        if (distToCursor > 95) {
          this.steerToward(cursor.x, cursor.y, this.spec.walkSpeed * 1.15, safeDt);
        } else {
          happyDance = true;
          this.vel.x = 0;
          this.vel.y = 0;
          const lookA = Math.atan2(cursor.y - this.pos.y, cursor.x - this.pos.x);
          this.heading = lerpAngle(this.heading, lookA, safeDt * 8);
          if (!this.pet.daily?.greetedToday) {
            if (this.pet.daily) this.pet.daily.greetedToday = true;
            callbacks.onAffectionMotes?.(this.pos.x, this.pos.y, '#fcd34d');
            callbacks.onCareAction?.(this.pet.id, 'greet', this.pos.x, this.pos.y);
          }
        }
        if (this.stateTimer <= 0) {
          this.transitionTo('IDLE_BREATHE', 1.8);
        }
        break;
      }

      case 'RIDE_CURSOR': {
        // Sits on the pointer's shaft (just below-right of the tip in the +Y-up frame).
        const seatX = cursor.x + 10;
        const seatY = cursor.y - 16;
        const gap = Math.hypot(seatX - this.pos.x, seatY - this.pos.y);
        if (cursorSpeed > 1100 || gap > 140 || this.stateTimer <= 0) {
          // Shaken off, left behind, or simply done: hop down and wander.
          this.rideCooldownSec = cursorSpeed > 1100 ? 20 : 30;
          this.pickRandomWanderTarget(world.screenW, world.screenH);
          this.transitionTo('WANDER', 3.0);
          break;
        }
        this.pos.z += (3 - this.pos.z) * perFrame(0.2, safeDt);
        if (gap > 4) {
          this.steerToward(seatX, seatY, Math.max(this.spec.runSpeed * 1.4, cursorSpeed * 1.2), safeDt);
        } else {
          this.vel.x = 0;
          this.vel.y = 0;
          this.headTilt = Math.sin(this.timeSec * 1.6) * 0.1;
        }
        break;
      }

      case 'COMPANION_PERCH': {
        // Perch just outside this spider's flee radius so sitting nearby never reads as a threat
        const perchDist = cursorFleeRadius(this.pet.trust ?? 28, this.traits.boldness) + 32;
        const offsetX = (this.pos.x < cursor.x ? -1 : 1) * perchDist * 0.86;
        const offsetY = (this.pos.y < cursor.y ? -1 : 1) * perchDist * 0.51;
        const goal = clampPointToBounds(
          mode === 'pet' ? cursor.x : cursor.x + offsetX,
          mode === 'pet' ? cursor.y : cursor.y + offsetY,
          boundsNow,
          28,
        );
        const goalX = goal.x;
        const goalY = goal.y;
        const rem = Math.hypot(goalX - this.pos.x, goalY - this.pos.y);
        if (rem > 24) {
          const pace = this.answeringCall ? this.spec.runSpeed * 0.8 : this.spec.walkSpeed * 0.95;
          this.steerToward(goalX, goalY, pace * this.pet.scale, safeDt);
        } else {
          if (this.answeringCall) {
            this.answeringCall = false;
            callbacks.onAnsweredCall?.(this.pet.id, this.pos.x, this.pos.y);
          }
          this.vel.x = 0;
          this.vel.y = 0;
          const lookA = Math.atan2(cursor.y - this.pos.y, cursor.x - this.pos.x);
          this.heading = lerpAngle(this.heading, lookA, safeDt * 5);
          this.headTilt = Math.sin(this.timeSec * 1.8) * 0.14;
        }
        if (this.stateTimer <= 0 && mode !== 'pet') {
          this.headTilt = 0;
          this.chooseNextActivity(world, webs, cursor, config, eggs);
        }
        break;
      }

      case 'CURL_SLEEP': {
        sleeping = true;
        this.vel.x = 0;
        this.vel.y = 0;
        this.pos.z += (0 - this.pos.z) * perFrame(0.2, safeDt);
        if (this.stateTimer <= 0 || (this.pet.hunger ?? 70) >= 60) {
          this.chooseNextActivity(world, webs, cursor, config, eggs);
        }
        break;
      }

      case 'SPIN_EGG_SAC': {
        webSpinning = true;
        this.vel.x = Math.cos(this.timeSec * 6.0) * 35;
        this.vel.y = Math.sin(this.timeSec * 6.0) * 35;
        this.pos.x += this.vel.x * safeDt;
        this.pos.y += this.vel.y * safeDt;
        this.heading = this.timeSec * 6.0;
        if (this.stateTimer <= 0.4 && !this.eggSpinRequested) {
          this.eggSpinRequested = true;
          // The sac goes on the chosen spot, not wherever the spinning dance ended.
          const at = this.eggSpot ?? { x: this.pos.x, y: this.pos.y };
          this.eggSpot = null;
          const xNorm = Math.max(0.02, Math.min(0.98, at.x / Math.max(100, world.screenW)));
          const yNorm = Math.max(0.02, Math.min(0.98, at.y / Math.max(100, world.screenH)));
          callbacks.onSpinEggRequest?.(this.pet.id, xNorm, yNorm);
          callbacks.onSilkPluck?.(this.pos.x, this.pos.y, 0.85);
        }
        if (this.stateTimer <= 0) {
          this.transitionTo('GUARD_EGG', 5.0);
        }
        break;
      }

      case 'GUARD_EGG': {
        const myEgg =
          eggs.find((e) =>
            this.activeEggId ? e.id === this.activeEggId : e.motherPetId === this.pet.id,
          ) ?? eggs[0];
        if (!myEgg) {
          this.transitionTo('IDLE_BREATHE', 1.4);
          break;
        }
        const ex = myEgg.xNorm * world.screenW;
        const ey = myEgg.yNorm * world.screenH;
        const orbitA = this.timeSec * 0.6;
        const gx = ex + Math.cos(orbitA) * 42;
        const gy = ey + Math.sin(orbitA) * 42;
        const d = Math.hypot(gx - this.pos.x, gy - this.pos.y);
        if (d > 14) {
          this.steerToward(gx, gy, this.spec.walkSpeed * 0.72, safeDt);
        } else {
          // On the circle: glide along it with the slowly moving guard point instead of
          // stopping and restarting every few frames (that stop-go read as trembling).
          // The point is kept inside the play fence, so near it the mother simply waits.
          const b = this.currentBounds(world.screenW, world.screenH);
          const g = b.custom ? clampPointToBounds(gx, gy, b, FENCE_GOAL_MARGIN) : { x: gx, y: gy };
          const k = perFrame(0.2, safeDt);
          const nx = this.pos.x + (g.x - this.pos.x) * k;
          const ny = this.pos.y + (g.y - this.pos.y) * k;
          this.vel.x = (nx - this.pos.x) / safeDt;
          this.vel.y = (ny - this.pos.y) / safeDt;
          this.pos.x = nx;
          this.pos.y = ny;
          this.heading = lerpAngle(this.heading, Math.atan2(ey - this.pos.y, ex - this.pos.x), safeDt * 4);
        }
        if (this.stateTimer <= 0) {
          this.chooseNextActivity(world, webs, cursor, config, eggs);
        }
        break;
      }

      case 'BUILD_HOME': {
        if (this.buildsCaptureWebs || this.spec.id === 'jumping') {
          webSpinning = true;
        } else {
          crouching = true;
        }
        const orbitA = this.timeSec * 2.6;
        this.vel.x = Math.cos(orbitA) * 26;
        this.vel.y = Math.sin(orbitA) * 26;
        this.pos.x += this.vel.x * safeDt;
        this.pos.y += this.vel.y * safeDt;
        this.heading = orbitA + Math.PI * 0.5;
        if (this.stateTimer <= 0.6 && !this.homeCommitEmitted) {
          this.homeCommitEmitted = true;
          const xNorm = Math.max(0.04, Math.min(0.96, this.pos.x / Math.max(100, world.screenW)));
          const yNorm = Math.max(0.04, Math.min(0.96, this.pos.y / Math.max(100, world.screenH)));
          this.pet.homeXNorm = xNorm;
          this.pet.homeYNorm = yNorm;
          this.home = { x: this.pos.x, y: this.pos.y };
          callbacks.onHomeBuilt?.(this.pet.id, xNorm, yNorm);
          callbacks.onSilkPluck?.(this.pos.x, this.pos.y, 0.7);
        }
        if (this.stateTimer <= 0) {
          this.transitionTo('IDLE_BREATHE', 2.4);
        }
        break;
      }

      case 'CURIOUS_WAVE': {
        grooming = true;
        this.vel.x = 0;
        this.vel.y = 0;
        const lookA = Math.atan2(cursor.y - this.pos.y, cursor.x - this.pos.x);
        this.heading = lerpAngle(this.heading, lookA, safeDt * 6);
        this.headTilt = Math.sin(this.timeSec * 5.0) * (this.spec.id === 'jumping' ? 0.24 : 0.14);
        if (!this.waveSparkEmitted && this.stateTimer < 1.4) {
          this.waveSparkEmitted = true;
          this.waveCooldownSec = 35;
          callbacks.onCuriousWave?.(this.pet.id, this.pos.x, this.pos.y);
        }
        if (this.stateTimer <= 0) {
          this.headTilt = 0;
          this.transitionTo('IDLE_BREATHE', 1.8);
        }
        break;
      }

      case 'GIFT_USER': {
        const giftGoal = clampPointToBounds(
          cursor.x + (this.pos.x < cursor.x ? -82 : 82),
          cursor.y - 24,
          boundsNow,
          28,
        );
        const goalX = giftGoal.x;
        const goalY = giftGoal.y;
        const gap = Math.hypot(goalX - this.pos.x, goalY - this.pos.y);
        if (!this.giftDelivered && gap > 24) {
          this.steerToward(goalX, goalY, this.spec.walkSpeed * 1.05 * this.pet.scale, safeDt);
        } else {
          happyDance = true;
          this.vel.x = 0;
          this.vel.y = 0;
          const lookA = Math.atan2(cursor.y - this.pos.y, cursor.x - this.pos.x);
          this.heading = lerpAngle(this.heading, lookA, safeDt * 6);
          if (!this.giftDelivered) {
            this.giftDelivered = true;
            this.giftCooldownSec = 780 + this.rand() * 300;
            callbacks.onAffectionMotes?.(this.pos.x, this.pos.y, '#67e8f9');
            callbacks.onGiftUser?.(this.pet.id, this.pos.x, this.pos.y);
          }
        }
        if (this.stateTimer <= 0) {
          this.transitionTo('IDLE_BREATHE', 2.0);
        }
        break;
      }

      case 'FOLLOW_MOTHER': {
        if (!this.motherPos) {
          this.transitionTo('IDLE_BREATHE', 1.4);
          break;
        }
        const rem = Math.hypot(this.motherPos.x - this.pos.x, this.motherPos.y - this.pos.y);
        if (rem > 52) {
          this.steerToward(this.motherPos.x, this.motherPos.y, this.spec.walkSpeed * 0.92 * this.pet.scale, safeDt);
        } else {
          this.vel.x = 0;
          this.vel.y = 0;
          this.heading = lerpAngle(this.heading, Math.atan2(this.motherPos.y - this.pos.y, this.motherPos.x - this.pos.x), safeDt * 5);
        }
        if (this.stateTimer <= 0) {
          this.transitionTo('IDLE_BREATHE', 2.2);
        }
        break;
      }
    }

    this.keepInsidePlayZone(boundsNow, startX, startY);

    const surfaceZ = this.pos.z;
    const steps = this.rig.scheduler.update(
      safeDt,
      this.pos,
      this.heading,
      this.vel,
      () => surfaceZ,
      airborne,
    );
    if (steps > 0) {
      this.bodyVerticalVel += 9;
      callbacks.onStep?.(this.pos.x, this.pos.y, Math.hypot(this.vel.x, this.vel.y));
      webs.pluckAt(this.pos.x, this.pos.y, 0.25, 45);
    }

    const visualPos = {
      x: this.pos.x,
      y: this.pos.y,
      z: this.pos.z + this.bodyVerticalOffset,
    };
    const speed = Math.hypot(this.vel.x, this.vel.y);
    this.rig.syncVisual(visualPos, this.heading, this.pitch, this.roll, this.timeSec, {
      grooming,
      crouching,
      pouncing: this.state === 'POUNCE',
      happyDance,
      sleeping,
      speed,
      airborne,
      headTiltRad: this.headTilt,
      fullness: this.fullness,
      webSpinning,
    });
  }

  private startPounce(targetX: number, targetY: number, callbacks: SpiderCallbacks): void {
    this.pounceStart = { ...this.pos };
    this.pounceEnd = { x: targetX, y: targetY, z: 0 };
    this.pounceProgress = 0;
    this.rappelAnchor = { ...this.pos, z: 2 };
    this.heading = Math.atan2(targetY - this.pos.y, targetX - this.pos.x);
    callbacks.onSilkPluck?.(this.pos.x, this.pos.y, 0.6);
    this.transitionTo('POUNCE', 0.5);
  }

  /**
   * Passive-mode shyness: a hurried cursor inside the trust-scaled flee radius sends the
   * spider running to an on-screen escape point. Slow approaches are tolerated so
   * gentle hover-petting keeps working.
   */
  private maybeFleeFromCursor(
    cursor: { x: number; y: number },
    distToCursor: number,
    cursorSpeed: number,
    world: WindowWorld,
    dt: number,
    callbacks: SpiderCallbacks,
  ): boolean {
    if (!isCursorThreatening(distToCursor, cursorSpeed, this.pet.trust ?? 28, this.traits.boldness)) {
      this.cursorThreatSec = 0;
      return false;
    }
    this.cursorThreatSec += dt;
    // One jittery sample must not scare the spider off; a genuine swipe (4x calm speed) may.
    const sustained = this.cursorThreatSec >= 0.08 || cursorSpeed > CALM_CURSOR_SPEED * 4;
    if (!sustained || !SpiderBrain.CURSOR_FLEE_STATES.has(this.state)) return false;
    if (this.state === 'FLEE' && this.fleePlannedFrom) {
      // Mid-dash: re-plan only when the cursor has moved enough to make the old escape point stale.
      const drift = Math.hypot(cursor.x - this.fleePlannedFrom.x, cursor.y - this.fleePlannedFrom.y);
      if (drift < 60 && this.stateTimer > 0.5) return false;
    }
    const rawGoal = computeFleeTarget(this.pos, cursor, world.screenW, world.screenH, 220 + this.rand() * 80);
    const goal = clampPointToBounds(rawGoal.x, rawGoal.y, this.currentBounds(world.screenW, world.screenH), 28);
    this.targetPos = { x: goal.x, y: goal.y, z: 0 };
    this.transitionTo('FLEE', 1.3);
    this.fleePlannedFrom = { x: cursor.x, y: cursor.y };
    this.fleeCooldownSec = 2.5;
    this.cursorRestSec = 0;
    callbacks.onCursorScare?.(this.pet.id);
    return true;
  }

  /**
   * Answers the "call by name" hotkey. Spiders that trust the user (>= CALLABLE_TRUST)
   * hurry over and sit beside the cursor; shyer ones only turn to look.
   */
  answerCall(): boolean {
    if (!SpiderBrain.CALL_INTERRUPTIBLE_STATES.has(this.state)) return false;
    if ((this.pet.trust ?? 28) < CALLABLE_TRUST) {
      this.transitionTo('IDLE_BREATHE', 1.5);
      return false;
    }
    this.transitionTo('COMPANION_PERCH', 7.0);
    this.answeringCall = true;
    this.boredSec = 0;
    return true;
  }

  /**
   * A bonded spider (>= RIDE_CURSOR_TRUST) that has sat by a resting cursor for a moment
   * climbs onto it and rides along while the user moves calmly.
   */
  private maybeClimbOntoCursor(
    distToCursor: number,
    cursorSpeed: number,
    dt: number,
    callbacks: SpiderCallbacks,
  ): void {
    const eligible =
      (this.pet.trust ?? 28) >= RIDE_CURSOR_TRUST &&
      this.rideCooldownSec <= 0 &&
      (this.state === 'IDLE_BREATHE' || this.state === 'WANDER' || this.state === 'COMPANION_PERCH');
    if (!eligible || distToCursor > 70 || cursorSpeed > 8) {
      this.cursorRestSec = 0;
      return;
    }
    this.cursorRestSec += dt;
    if (this.cursorRestSec < 1.5) return;
    this.cursorRestSec = 0;
    this.transitionTo('RIDE_CURSOR', 12 + this.rand() * 8);
    callbacks.onAffectionMotes?.(this.pos.x, this.pos.y, '#fbbf24');
    callbacks.onRideStart?.(this.pet.id, this.pos.x, this.pos.y);
  }

  /** States a call may pull the spider out of (busy or vulnerable states finish first). */
  private static readonly CALL_INTERRUPTIBLE_STATES: ReadonlySet<SpiderState> = new Set<SpiderState>([
    'IDLE_BREATHE',
    'GROOM',
    'WANDER',
    'CLIMB_WINDOW',
    'PEEK_BEHIND',
    'COMPANION_PERCH',
    'CURL_SLEEP',
    'CURIOUS_WAVE',
    'FOLLOW_MOTHER',
    'FREEZE',
  ]);

  /** States a cursor may chase the spider out of (weaving, feeding, molting, guarding etc. hold their ground). */
  private static readonly CURSOR_FLEE_STATES: ReadonlySet<SpiderState> = new Set<SpiderState>([
    'IDLE_BREATHE',
    'GROOM',
    'WANDER',
    'CLIMB_WINDOW',
    'STALK',
    'FLEE',
    'HUNT_PREY',
    'COMPANION_PERCH',
    'CURIOUS_WAVE',
    'FOLLOW_MOTHER',
    'CURL_SLEEP',
  ]);

  /**
   * States where a spider deliberately ignores the others: squaring up to one, riding the
   * cursor, laying silk lines, or hanging on a thread.
   */
  private static readonly IGNORE_CROWD_STATES: ReadonlySet<SpiderState> = new Set<SpiderState>([
    'THREAT_DISPLAY',
    'RIDE_CURSOR',
    'WEAVE_WEB',
    'BUILD_HOME',
    'RAPPEL',
    'POUNCE',
    // Running from the cursor, closing in on prey, or following a window edge: stopping or
    // swerving for a neighbour there would look broken (frozen, prey lost, off the ledge).
    'FLEE',
    'STALK',
    'HUNT_PREY',
    'CLIMB_WINDOW',
    'PEEK_BEHIND',
  ]);

  private steerToward(rawTx: number, rawTy: number, speed: number, dt: number): void {
    // Never aim past the play fence: a goal outside it (an egg's guarding circle, a ledge
    // end, the cursor) is approached up to the fence instead of walking in place against it.
    const bounds = this.currentBounds();
    const goal = bounds.custom ? clampPointToBounds(rawTx, rawTy, bounds, FENCE_GOAL_MARGIN) : { x: rawTx, y: rawTy };
    const tx = goal.x;
    const ty = goal.y;
    const dx = tx - this.pos.x;
    const dy = ty - this.pos.y;
    const dist = Math.hypot(dx, dy);
    const avoid = this.neighbors.length > 0 && !SpiderBrain.IGNORE_CROWD_STATES.has(this.state);
    const radius = this.personalSpace;
    // Arrived, or the spot is taken by another spider and we are at its edge: stand still.
    if (dist < 1.5 || (avoid && dist < radius * 2.5 && targetTaken(tx, ty, radius, this.neighbors))) {
      this.vel.x = 0;
      this.vel.y = 0;
      this.roll *= 1 - perFrame(0.15, dt);
      return;
    }
    const dir = avoid ? avoidanceDirection(this.pos.x, this.pos.y, radius, tx, ty, this.neighbors) : null;
    const desiredHeading = dir ? Math.atan2(dir.y, dir.x) : Math.atan2(dy, dx);
    const turnDiff = normalizeAngle(desiredHeading - this.heading);
    this.heading = lerpAngle(this.heading, desiredHeading, Math.min(1, dt * 9.5));
    // Subtle natural lean into turns
    this.roll = Math.max(-0.18, Math.min(0.18, turnDiff * 0.25));
    const moveSpeed = Math.min(speed, dist / Math.max(0.016, dt));
    this.vel.x = Math.cos(this.heading) * moveSpeed;
    this.vel.y = Math.sin(this.heading) * moveSpeed;
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
  }

  private chooseNextActivity(
    world: WindowWorld,
    webs: WebSystem,
    cursor: { x: number; y: number },
    config: AppConfig,
    eggs: EggSacRecord[] = [],
  ): void {
    const bounds = this.currentBounds(world.screenW, world.screenH);
    const ownWeb = this.hasIntactOwnWeb(webs) ? webs.webs.find((w) => w.id === this.ownWebId) : undefined;
    const hub = ownWeb ? ownWeb.nodes[ownWeb.hubIndex] : undefined;
    const rawHomePos =
      typeof this.pet.homeXNorm === 'number' && typeof this.pet.homeYNorm === 'number'
        ? { x: this.pet.homeXNorm * world.screenW, y: this.pet.homeYNorm * world.screenH }
        : null;
    const homePos = rawHomePos && (!bounds.custom || pointInBounds(rawHomePos.x, rawHomePos.y, bounds, 6)) ? rawHomePos : null;
    const rawLedge = config.windowClimbing ? world.findNearestLedge(this.pos.x, this.pos.y, 380) : null;
    const ledge =
      rawLedge && (!bounds.custom || pointInBounds((rawLedge.x1 + rawLedge.x2) * 0.5, (rawLedge.y1 + rawLedge.y2) * 0.5, bounds, 16))
        ? rawLedge
        : null;
    const rawPeek = config.windowPeeking ? world.findPeekSpot(this.pos.x, this.pos.y, 400) : null;
    const peek = rawPeek && (!bounds.custom || pointInBounds(rawPeek.edgeX, rawPeek.edgeY, bounds, 16)) ? rawPeek : null;
    const egg = eggs.find((e) => e.motherPetId === this.pet.id);
    const webCap = Math.max(1, Math.round(config.webDensity * 4));
    const canWeave =
      this.buildsCaptureWebs &&
      (this.pet.stage ?? 'adult') !== 'spiderling' &&
      config.webWeaving &&
      !ownWeb &&
      webs.webs.length < webCap;
    const needsHome =
      homePos === null && (this.buildsCaptureWebs ? !ownWeb && !config.webWeaving : true);
    // Keep cobweb spiders weaving their capture corner before resting at any old home coordinate.
    const effectiveHomePos = this.buildsCaptureWebs && config.webWeaving && !ownWeb ? null : homePos;

    const scored = scoreActivities({
      stage: this.pet.stage ?? 'adult',
      hunger: this.pet.hunger ?? 75,
      affection: this.pet.affection ?? 50,
      trust: this.pet.trust ?? 40,
      energy: this.pet.energy ?? 80,
      traits: this.traits,
      webAffinity: this.spec.webAffinity,
      hour: this.hourOfDay(),
      userFocus: this.userFocus,
      userIdleSec: this.userIdleSec,
      distToCursor: Math.hypot(cursor.x - this.pos.x, cursor.y - this.pos.y),
      hasEggToGuard: !!egg,
      ledgeNearby: !!ledge,
      peekSpotNearby: !!peek,
      canWeave,
      distToOwnHub: hub ? Math.hypot(hub.x - this.pos.x, hub.y - this.pos.y) : null,
      peckish: 1 - this.fullness,
      sated: this.sated,
      distToHome: effectiveHomePos
        ? Math.hypot(effectiveHomePos.x - this.pos.x, effectiveHomePos.y - this.pos.y)
        : null,
      needsHome,
      canGift: this.giftCooldownSec <= 0,
      distToMother:
        this.pet.stage === 'spiderling' && this.motherPos
          ? Math.hypot(this.motherPos.x - this.pos.x, this.motherPos.y - this.pos.y)
          : null,
    });
    const activity: Activity = pickActivity(scored, () => this.rand());
    const laziness = this.traits.laziness;

    switch (activity) {
      case 'sleep':
        this.transitionTo('CURL_SLEEP', 4.5 * traitScale(laziness, 0.4));
        return;
      case 'guard_egg':
        this.activeEggId = egg?.id ?? null;
        this.transitionTo('GUARD_EGG', 5.0);
        return;
      case 'perch_by_user':
        this.transitionTo('COMPANION_PERCH', 4.5 + this.rand() * 2.5);
        return;
      case 'climb_window':
        if (ledge) {
          this.activeLedge = ledge;
          const w = world.getWindowById(ledge.windowId);
          if (w) this.lastWindowSnapshot = { id: w.id, x: w.left, y: w.top };
          this.targetPos = { x: ledge.x1, y: ledge.y1, z: 2.5 };
          this.transitionTo('CLIMB_WINDOW', 5.0 + this.rand() * 4.0);
          return;
        }
        break;
      case 'peek_behind':
        if (peek) {
          this.activePeek = peek;
          this.transitionTo('PEEK_BEHIND', 3.6);
          return;
        }
        break;
      case 'weave_web':
        if (this.triggerWeaveWeb(world, webs)) return;
        break;
      case 'build_home':
        if (this.triggerBuildHome(world, webs)) return;
        break;
      case 'go_home':
        if (homePos) {
          this.targetPos = { x: homePos.x, y: homePos.y, z: 0 };
          this.transitionTo('WANDER', 8.0);
          return;
        }
        break;
      case 'rest_at_home':
        this.transitionTo(
          this.sated && (this.rand() < 0.35 || isNightHour(this.hourOfDay())) ? 'CURL_SLEEP' : 'IDLE_BREATHE',
          4.0 + this.rand() * 3.5,
        );
        return;
      case 'curious_wave':
        if (this.waveCooldownSec <= 0) {
          this.transitionTo('CURIOUS_WAVE', 2.0);
          return;
        }
        break;
      case 'gift_user':
        this.transitionTo('GIFT_USER', 8.5);
        return;
      case 'follow_mother':
        if (this.motherPos) {
          this.transitionTo('FOLLOW_MOTHER', 4.5);
          return;
        }
        break;
      case 'go_to_web':
        if (hub) {
          this.targetPos = { x: hub.x, y: hub.y, z: 0 };
          this.transitionTo('WANDER', 8.0);
          return;
        }
        break;
      case 'wait_at_hub':
        // Sitting at the hub, legs on the threads, feeling for vibrations.
        this.transitionTo('IDLE_BREATHE', 8.0 + this.rand() * 7.0);
        return;
      case 'watch_user':
        // Curious spiders watch the cursor from where they are instead of approaching it
        this.transitionTo('IDLE_BREATHE', (1.5 + this.rand() * 1.5) * traitScale(laziness, 0.4));
        return;
      case 'zoomies':
        // Playful spiders sometimes burst into a short sprint for no reason at all
        this.pickRandomWanderTarget(world.screenW, world.screenH);
        this.transitionTo('FLEE', 1.0);
        return;
      case 'groom':
        this.transitionTo('GROOM', 1.8 + this.rand() * 1.4);
        return;
      case 'rest':
        this.transitionTo('IDLE_BREATHE', (1.5 + this.rand() * 2.0) * traitScale(laziness, 0.5) * (1 + this.userFocus));
        return;
      case 'retreat_to_edge': {
        let edge = nearestBoundsEdgePoint(this.pos, bounds, 32);
        if (this.avoidZone && insideRect(edge, this.avoidZone)) {
          const ex = nearestExit(this.pos, this.avoidZone, world.screenW, world.screenH);
          if (ex) edge = clampPointToBounds(ex.x, ex.y, bounds, 24);
        }
        if (Math.hypot(edge.x - this.pos.x, edge.y - this.pos.y) > 30) {
          this.targetPos = { x: edge.x, y: edge.y, z: 0 };
          this.transitionTo('WANDER', 8.0);
        } else {
          this.transitionTo('IDLE_BREATHE', 4.0 + this.rand() * 4.0);
        }
        return;
      }
      case 'wander':
        break;
    }

    this.pickRandomWanderTarget(world.screenW, world.screenH);
    this.transitionTo('WANDER', 3.5 + this.rand() * 3.5);
  }

}
