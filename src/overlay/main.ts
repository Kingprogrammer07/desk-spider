import { ACTIVE_FPS, CALM_FPS, DORMANT_FPS, FramePacer, PAUSED_FPS } from '../shared/framePacing';
import './style.css';
import * as THREE from 'three';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getSpeciesSpec } from '../shared/species';
import type {
  AppConfig,
  DesktopSnapshot,
  EggSacRecord,
  InsectKind,
  InteractiveMode,
  PetProfile,
  PlayZone,
  StoredAssistantState,
} from '../shared/types';
import { MicroAudioEngine } from '../engine/audioEngine';
import { InsectSwarm } from '../engine/insects';
import { EggSacSystem } from '../engine/eggSac3d';
import { HomeRetreatSystem } from '../engine/homeRetreat3d';
import {
  MIN_ZONE_H_PX,
  MIN_ZONE_W_PX,
  type PlayBounds,
  clampPointToBounds,
  pointInBounds,
  resolvePlayBounds,
} from '../engine/playZone';
import { GlbSpiderRig, configureModelDecoding, releaseCachedGlb } from '../engine/glbSpiderRig';
import { SpiderBrain } from '../engine/spiderAI';
import { createExuviaGhost, type ExuviaGhost } from '../engine/spiderModel';
import {
  CALM_CURSOR_SPEED,
  CursorSwipeTracker,
  HOVER_PET_MIN_SPEED,
  HOVER_PET_RADIUS,
  WEB_CUT_RADIUS,
  pickTooltipTarget,
} from '../engine/cursorInteraction';
import { PetTooltip } from './petTooltip';
import { UserActivityTracker } from '../engine/userActivity';
import { BubbleDirector, type BubbleEvent } from '../engine/bubbleDirector';
import { FOCUS_THRESHOLD } from '../engine/activityPlanner';
import { typingSpot } from '../engine/typingSpot';
import { SHADOW_MAP_SIZE, type ShadowCaster, ShadowPatches, fitShadowFrustum, shadowDrift } from './shadowPatches';
import { SpeechBubbles } from './speechBubbles';
import { bubbleText, type BubbleContext } from './bubbleText';
import { findClashes, findFriendlyGreeting, type TerritorySpider } from '../engine/territory';
import { AssistantTimers, parseAssistantCommand, type AssistantEvent } from '../engine/assistantTimers';
import { emitTo } from '@tauri-apps/api/event';
import { trustTier } from '../shared/trust';
import type { SpiderSpeciesId } from '../shared/types';
import { logWarn } from '../shared/log';
import { setLang, t } from '../shared/i18n';
import { SilkDraglinePool, WebSystem } from '../engine/webPhysics';
import { WindowWorld } from '../engine/windowWorld';
import type { CareActionKind } from '../shared/types';

const rootEl = document.getElementById('overlay-root')!;
const zoneFenceEl = document.createElement('div');
zoneFenceEl.className = 'zone-fence';
document.body.appendChild(zoneFenceEl);
const zoneDragEl = document.createElement('div');
zoneDragEl.className = 'zone-drag';
const zoneDragDimEl = document.createElement('span');
zoneDragDimEl.className = 'zone-drag__dim';
zoneDragEl.appendChild(zoneDragDimEl);
document.body.appendChild(zoneDragEl);
let zoneDragStart: { x: number; y: number } | null = null;
const hudEl = document.createElement('div');
hudEl.className = 'toy-hud';
document.body.appendChild(hudEl);
const assistPillEl = document.createElement('div');
assistPillEl.className = 'assist-pill';
document.body.appendChild(assistPillEl);
const petTooltip = new PetTooltip(document.body);
const swipeTracker = new CursorSwipeTracker();
let tooltipPetId: string | null = null;
const tooltipCandidates: Array<{ id: string; x: number; y: number; brain: SpiderBrain }> = [];
let lastSilkSnapMs = 0;
const userActivity = new UserActivityTracker();
const speechBubbles = new SpeechBubbles(document.body);
const bubbleDirector = new BubbleDirector();
/** Each species has its own chatter pitch. */
const VOICE_HZ: Record<SpiderSpeciesId, number> = { jumping: 780, wolf: 520, black_widow: 640 };
let nextFactAtSec = 300 + Math.random() * 300;
let nextHungerCheckSec = 30;
let lastIdleSec = 0;
const lastClash = new Map<string, number>();
let nextTerritoryCheckSec = 0;

/** Lets spiders that stray onto each other's ground sort it out (display vs. back off). */
function resolveTerritory(nowSec: number): void {
  if (brains.size < 2 || nowSec < nextTerritoryCheckSec) return;
  nextTerritoryCheckSec = nowSec + 0.25;
  const eggs = config.eggs ?? [];
  const spiders: TerritorySpider[] = [];
  for (const [id, entry] of brains) {
    const b = entry.brain;
    const home = b.territoryHome(webs, screenW, screenH);
    spiders.push({
      id,
      x: b.pos.x,
      y: b.pos.y,
      homeX: home.x,
      homeY: home.y,
      scale: b.pet.scale,
      level: b.pet.level,
      boldness: b.pet.personality?.boldness ?? 0.5,
      guardingEgg: eggs.some((e) => e.motherPetId === id),
      webRadius: home.webRadius,
      available: b.canClash(interactiveMode),
      species: b.spec.id,
    });
  }
  const greet = findFriendlyGreeting(spiders, lastClash, nowSec);
  if (greet) {
    const a = brains.get(greet.aId)?.brain;
    const b = brains.get(greet.bId)?.brain;
    if (a && b) {
      a.triggerCelebrate(2.1);
      b.triggerCelebrate(2.1);
      eggSacs.emitAffectionMotes((a.pos.x + b.pos.x) * 0.5, (a.pos.y + b.pos.y) * 0.5, '#fde68a', 6);
      say(greet.aId, 'friend_meet');
    }
  }
  for (const clash of findClashes(spiders, lastClash, nowSec)) {
    const winner = brains.get(clash.winnerId)?.brain;
    const loser = brains.get(clash.loserId)?.brain;
    if (!winner || !loser) continue;
    winner.threatDisplay(loser.pos);
    loser.yieldTo(winner.pos, world);
    say(clash.winnerId, 'territory_win');
    say(clash.loserId, 'territory_yield');
  }
}
const assistant = new AssistantTimers();
let nextAssistantStateMs = 0;

function formatOverlayClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function saveAssistantState(nowMs: number): void {
  void invoke('assistant_save', {
    assistant: assistant.exportState(nowMs, Date.now()),
  }).catch((err: unknown) => logWarn('assistant_save_failed', { error: String(err) }));
}

/** The spider closest to the cursor delivers user-requested alarms. */
function nearestSpiderToCursor(): string | null {
  let nearest: string | null = null;
  let best = Infinity;
  const cx = latestSnap.cursorX;
  const cy = screenH - latestSnap.cursorY;
  for (const [id, entry] of brains) {
    const d = Math.hypot(entry.brain.pos.x - cx, entry.brain.pos.y - cy);
    if (d < best) {
      best = d;
      nearest = id;
    }
  }
  return nearest;
}

/**
 * Pomodoro turns and reminders are alarms the user asked for: always shown (even in
 * focus mode, and even with chatter bubbles turned off), with a chime before the blips.
 */
function announceAssistantEvent(ev: AssistantEvent, nowMs: number): void {
  const petId = nearestSpiderToCursor();
  if (!petId) return;
  const text =
    ev.kind === 'reminder'
      ? t('bubble.reminder', { text: ev.text })
      : ev.kind === 'break_start'
        ? t('bubble.breakStart')
        : t('bubble.focusStart', { round: ev.round });
  if (ev.kind === 'break_start') {
    const entry = brains.get(petId);
    if (entry) {
      entry.brain.triggerCelebrate(2.8);
      eggSacs.emitAffectionMotes(entry.brain.pos.x, entry.brain.pos.y, '#fde047', 10);
    }
  }
  audio.playMorningChime(0.5);
  showBubbleText(petId, text, nowMs);
}

function showBubbleText(petId: string, text: string, nowMs: number): void {
  const entry = brains.get(petId);
  if (!entry) return;
  speechBubbles.show(petId, text, nowMs);
  const words = text.split(/\s+/).filter(Boolean).length;
  audio.playChatterBlips(entry.brain.pos.x / screenW, Math.ceil(words * 1.5), VOICE_HZ[entry.brain.pet.species]);
}

/** Where the key light sits relative to the point it aims at (set by updateViewport). */
const keyLightOffset = new THREE.Vector3();
let lastFrustumKey = '';

/** Aims the shadow camera only at the area where something casts a shadow. */
function fitShadowCamera(casters: readonly ShadowCaster[]): void {
  const f = fitShadowFrustum(casters, shadowDrift(keyLight.position, keyLight.target.position));
  if (!f) return;
  const key = `${f.cx}|${f.cy}|${f.half}`;
  if (key === lastFrustumKey) return;
  lastFrustumKey = key;
  keyLight.target.position.set(f.cx, f.cy, 0);
  keyLight.position.copy(keyLight.target.position).add(keyLightOffset);
  const cam = keyLight.shadow.camera;
  cam.left = -f.half;
  cam.right = f.half;
  cam.top = f.half;
  cam.bottom = -f.half;
  cam.updateProjectionMatrix();
}

/** Shadow square side per px of personal-space radius (legs reach ~0.9 r, plus the body). */
const SPIDER_SHADOW_SPAN = 2.6;
const INSECT_SHADOW_SIZE = 40;
const EGG_SAC_SHADOW_SIZE = 44;

/** Everything that casts a desk shadow this frame (see shadowPatches.ts). */
function shadowCasters(): ShadowCaster[] {
  const casters: ShadowCaster[] = [];
  for (const { brain } of brains.values()) {
    casters.push({ x: brain.pos.x, y: brain.pos.y, z: brain.pos.z, size: brain.personalSpace * SPIDER_SHADOW_SPAN });
  }
  for (const bug of insects.bugs) {
    if (!bug.consumed) casters.push({ x: bug.x, y: bug.y, z: bug.z, size: INSECT_SHADOW_SIZE });
  }
  for (const sac of eggSacs.positions()) casters.push({ ...sac, size: EGG_SAC_SHADOW_SIZE });
  return casters;
}

/** Spiders closer than this to the cursor get full frame rate (they may react to it). */
const CALM_CURSOR_DISTANCE = 260;
/** Faster than this (running, fleeing, pouncing) a spider needs 60 fps to look smooth. */
const SMOOTH_SPEED = 150;

/**
 * Whether 30 fps is enough this frame. Every frame redraws and recomposites a canvas the
 * size of the desktop, which dominates GPU load (often the integrated GPU), so the overlay
 * drops to CALM_FPS unless something fast is happening: a toy mode, a running spider, or
 * the cursor near a spider. Walking, grooming, resting and flying insects look the same.
 */
function isSceneCalm(cursor: { x: number; y: number }): boolean {
  if (interactiveMode !== 'passive') return false;
  for (const { brain } of brains.values()) {
    if (Math.hypot(brain.vel.x, brain.vel.y) > SMOOTH_SPEED) return false;
    if (Math.hypot(brain.pos.x - cursor.x, brain.pos.y - cursor.y) < CALM_CURSOR_DISTANCE) return false;
  }
  return true;
}

/**
 * Nearly nothing moves: every spider is curled up asleep, no insect is out and every web
 * has settled. Sleep breathing looks the same at DORMANT_FPS.
 */
function isSceneDormant(): boolean {
  if (insects.bugs.length > 0 || !webs.allAsleep()) return false;
  for (const { brain } of brains.values()) if (brain.state !== 'CURL_SLEEP') return false;
  return brains.size > 0;
}

/** The user is concentrating: typing steadily (focus mode on) or inside a pomodoro work block. */
function isUserFocused(): boolean {
  return assistant.inFocusBlock || (config.focusMode && userActivity.focus >= FOCUS_THRESHOLD);
}

/** Asks the director whether `petId` may speak now; renders the bubble if so. */
function say(petId: string, event: BubbleEvent, ctx: BubbleContext = {}): void {
  if (!config.speechBubbles) return;
  const pet = brains.get(petId)?.brain.pet;
  if (!pet) return;
  const nowMs = performance.now();
  const ok = bubbleDirector.offer({ petId, event, text: bubbleText(event, pet, ctx) }, nowMs / 1000, isUserFocused());
  if (ok) showBubbleText(ok.petId, ok.text ?? '', nowMs);
}

/** Minimum gap between rewarded/penalised relationship events per spider, so none can be farmed. */
const CARE_EVENT_COOLDOWN_MS: Record<'call' | 'ride' | 'scare', number> = {
  call: 10 * 60_000,
  ride: 2 * 60_000,
  scare: 20_000,
};
const lastCareEventMs = new Map<string, number>();

function careEventAllowed(petId: string, kind: keyof typeof CARE_EVENT_COOLDOWN_MS, nowMs: number): boolean {
  const key = `${petId}:${kind}`;
  const last = lastCareEventMs.get(key);
  if (last !== undefined && nowMs - last < CARE_EVENT_COOLDOWN_MS[kind]) return false;
  lastCareEventMs.set(key, nowMs);
  return true;
}

function recordCare(petId: string, action: CareActionKind, xpGain: number): void {
  void invoke<{ config: AppConfig; molted: boolean }>('record_care_action', { petId, action, xpGain })
    .then((res) => {
      applyConfig(res.config);
      if (res.molted) brains.get(petId)?.brain.triggerManualMolt();
    })
    .catch((err: unknown) => logWarn('record_care_action_failed', { action, error: String(err) }));
}

let screenW = Math.max(640, window.innerWidth || 1707);
let screenH = Math.max(480, window.innerHeight || 960);

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(0, screenW, screenH, 0, 1, 1400);
camera.position.set(0, 0, 700);
camera.lookAt(0, 0, 0);

// The overlay covers the whole desktop, so its cost is fill rate (often on the integrated
// GPU). On a HiDPI screen (>= 150 %) the extra pixels already smooth the edges, and 4x MSAA
// over 3.7 MP would roughly double the GPU work and buffer memory for no visible gain.
const OVERLAY_MSAA = (window.devicePixelRatio || 1) < 1.5;

const renderer = new THREE.WebGLRenderer({
  alpha: true,
  antialias: OVERLAY_MSAA,
  powerPreference: 'high-performance',
  premultipliedAlpha: true,
});
renderer.setClearColor(0x000000, 0);
configureModelDecoding(renderer);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(screenW, screenH);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
rootEl.appendChild(renderer.domElement);

// Three-point natural lighting + crisp desktop drop shadow
const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.45);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xfffbeb, 2.25);
keyLight.position.set(screenW * 0.62, screenH * 0.85, 680);
keyLight.target.position.set(screenW * 0.5, screenH * 0.5, 0);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
keyLight.shadow.camera.near = 100;
keyLight.shadow.camera.far = 1100;
keyLight.shadow.camera.left = -screenW * 0.65;
keyLight.shadow.camera.right = screenW * 0.65;
keyLight.shadow.camera.top = screenH * 0.65;
keyLight.shadow.camera.bottom = -screenH * 0.65;
keyLight.shadow.bias = -0.0005;
scene.add(keyLight);
scene.add(keyLight.target);

const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.6);
rimLight.position.set(-screenW * 0.2, -screenH * 0.1, 240);
scene.add(rimLight);

const shadowPatches = new ShadowPatches(scene, 0.34);
shadowPatches.setLight(keyLight.position, keyLight.target.position);
keyLightOffset.copy(keyLight.position).sub(keyLight.target.position);

// Laser dot mesh for interactive LaserToy mode
const laserGroup = new THREE.Group();
const laserCore = new THREE.Mesh(
  new THREE.CircleGeometry(4.5, 20),
  new THREE.MeshBasicMaterial({ color: 0xff2a4b }),
);
const laserHalo = new THREE.Mesh(
  new THREE.RingGeometry(6, 13, 24),
  new THREE.MeshBasicMaterial({
    color: 0xff4d6d,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
  }),
);
laserGroup.add(laserCore, laserHalo);
laserGroup.position.set(screenW * 0.5, screenH * 0.5, 3);
laserGroup.visible = false;
scene.add(laserGroup);

const world = new WindowWorld();
scene.add(world.occluderGroup);

const webs = new WebSystem(5);
scene.add(webs.group);

const draglines = new SilkDraglinePool();
scene.add(draglines.group);

const insects = new InsectSwarm();
scene.add(insects.root);

const eggSacs = new EggSacSystem();
scene.add(eggSacs.group);

const homeRetreats = new HomeRetreatSystem();
scene.add(homeRetreats.group);

let lastHomeWebState = '';
function currentWebHomeState(): string {
  if (webs.webs.length === 0) return '';
  let mask = 0;
  for (let i = 0; i < webs.webs.length; i++) {
    if (webs.webs[i].strands.length >= 6) mask |= 1 << i;
  }
  return `${webs.webs.length}:${mask}`;
}
function syncHomeRetreats(): void {
  const activeOwners = new Set<string>();
  const pb = activePlayBounds();
  for (const [id, entry] of brains.entries()) {
    if (entry.brain.hasIntactOwnWeb(webs)) {
      activeOwners.add(id);
    }
  }
  homeRetreats.syncFromConfig(config.pets, screenW, screenH, activeOwners, pb);
  lastHomeWebState = currentWebHomeState();
}

function activePlayBounds(): PlayBounds {
  return resolvePlayBounds(config.playZone, screenW, screenH);
}

function syncZoneFence(): void {
  const pb = activePlayBounds();
  if (!pb.custom) {
    zoneFenceEl.classList.remove('visible');
    return;
  }
  zoneFenceEl.style.left = `${pb.left}px`;
  zoneFenceEl.style.top = `${screenH - pb.top}px`;
  zoneFenceEl.style.width = `${pb.w}px`;
  zoneFenceEl.style.height = `${pb.h}px`;
  zoneFenceEl.classList.add('visible');
}

const audio = new MicroAudioEngine();

let lastLightingHour = -1;
function syncDiurnalLighting(hour: number): void {
  if (hour === lastLightingHour) return;
  lastLightingHour = hour;
  if (hour >= 21 || hour < 6) {
    // Calm nocturnal ambiance: cooler moonlit key & gentler glare.
    hemiLight.color.setHex(0xcbd5e1);
    hemiLight.intensity = 1.18;
    keyLight.color.setHex(0xe0f2fe);
    keyLight.intensity = 1.85;
  } else if (hour >= 17) {
    // Warm golden dusk.
    hemiLight.color.setHex(0xfef3c7);
    hemiLight.intensity = 1.35;
    keyLight.color.setHex(0xfde68a);
    keyLight.intensity = 2.05;
  } else {
    hemiLight.color.setHex(0xf8fafc);
    hemiLight.intensity = 1.45;
    keyLight.color.setHex(0xfffbeb);
    keyLight.intensity = 2.25;
  }
}

const brains = new Map<
  string,
  { brain: SpiderBrain; signature: string }
>();
const exuvias: ExuviaGhost[] = [];

let config: AppConfig = {
  pets: [],
  eggs: [],
  paused: false,
  sandboxGrowth: false,
  windowClimbing: true,
  windowPeeking: true,
  webWeaving: true,
  webDensity: 0.65,
  insectsEnabled: true,
  insectSpawnRate: 1.0,
  vibrationReaction: true,
  screenFlashReaction: true,
  hideOnFullscreen: true,
  multiMonitor: true,
  audioMuted: false,
  audioVolume: 0.75,
  autostart: false,
  aggression: 0.65,
  focusMode: true,
  language: 'uz',
  speechBubbles: true,
  aiProvider: 'gemini',
  aiModel: '',
  quietHours: true,
  focusMinutes: 25,
  breakMinutes: 5,
  assistantOverlay: true,
  aiSaveHistory: true,
};

let interactiveMode: InteractiveMode = 'passive';
let latestSnap: DesktopSnapshot = {
  cursorX: screenW * 0.5,
  cursorY: screenH * 0.5,
  cursorVx: 0,
  cursorVy: 0,
  mouseDown: false,
  inputImpulse: 0,
  screenFlash: null,
  fullscreenActive: false,
  screenW,
  screenH,
  windows: [],
  caret: null,
  timestampMs: 0,
};

function updateViewport(w: number, h: number): void {
  if (w < 100 || h < 100) return;
  if (Math.abs(w - screenW) < 1 && Math.abs(h - screenH) < 1) return;
  screenW = w;
  screenH = h;
  camera.right = screenW;
  camera.top = screenH;
  camera.updateProjectionMatrix();
  renderer.setSize(screenW, screenH);
  keyLight.position.set(screenW * 0.62, screenH * 0.85, 680);
  keyLight.target.position.set(screenW * 0.5, screenH * 0.5, 0);
  keyLightOffset.copy(keyLight.position).sub(keyLight.target.position);
  lastFrustumKey = '';
  shadowPatches.setLight(keyLight.position, keyLight.target.position);
  keyLight.shadow.camera.left = -screenW * 0.65;
  keyLight.shadow.camera.right = screenW * 0.65;
  keyLight.shadow.camera.top = screenH * 0.65;
  keyLight.shadow.camera.bottom = -screenH * 0.65;
  keyLight.shadow.camera.updateProjectionMatrix();
  syncZoneFence();
  syncHomeRetreats();
}

function petSignature(p: PetProfile): string {
  return `${p.species}:${p.tintHex}`;
}

function syncPets(pets: PetProfile[]): void {
  const seen = new Set<string>();
  for (let idx = 0; idx < pets.length; idx++) {
    const p = pets[idx];
    seen.add(p.id);
    const sig = petSignature(p);
    const existing = brains.get(p.id);
    if (existing && existing.signature === sig) {
      Object.assign(existing.brain.pet, p);
      existing.brain.rig.setGrowthScale(p.scale);
      continue;
    }

    const pb = activePlayBounds();
    const fallbackPos = {
      x: pb.left + pb.w * (0.28 + ((idx * 0.23) % 0.5)),
      y: pb.bottom + pb.h * (0.35 + ((idx * 0.19) % 0.4)),
      z: 0,
    };
    const prevPos = existing ? { ...existing.brain.pos } : fallbackPos;

    if (existing) {
      scene.remove(existing.brain.rig.root);
      existing.brain.rig.dispose();
    }

    const spec = getSpeciesSpec(p.species);
    const rig = new GlbSpiderRig(spec, prevPos, idx * 1.1, p.tintHex);
    const brain = new SpiderBrain(p, spec, rig, prevPos, 100 + idx * 97);
    brain.setPlayZone(config.playZone);
    scene.add(rig.root);
    brains.set(p.id, { brain, signature: sig });
  }

  for (const [id, entry] of brains.entries()) {
    if (!seen.has(id)) {
      scene.remove(entry.brain.rig.root);
      entry.brain.rig.dispose();
      draglines.updateLine(id, null, null);
      brains.delete(id);
    }
  }

  // A species nobody has any more: free its model's textures and buffers.
  const usedSpecies = new Set(pets.map((p) => p.species));
  for (const species of ['jumping', 'wolf', 'black_widow'] as const) {
    if (!usedSpecies.has(species)) releaseCachedGlb(`/models/${species}.glb`);
  }
}

function applyConfig(next: AppConfig): void {
  const langChanged = next.language !== config.language;
  const zoneChanged = JSON.stringify(next.playZone ?? null) !== JSON.stringify(config.playZone ?? null);
  for (const pet of next.pets) {
    const before = config.pets.find((p) => p.id === pet.id);
    if (!before) continue;
    if (pet.level > before.level) say(pet.id, 'level_up');
    else if (trustTier(pet.trust) !== trustTier(before.trust) && pet.trust > before.trust) say(pet.id, 'trust_up');
  }
  config = next;
  setLang(next.language);
  if (langChanged) updateHud();
  audio.setMuted(next.audioMuted);
  audio.setVolume(next.audioVolume);
  audio.setQuietHours(next.quietHours ?? true);
  assistant.setDurations(next.focusMinutes ?? 25, next.breakMinutes ?? 5);
  syncPets(next.pets);
  const pb = activePlayBounds();
  for (const entry of brains.values()) entry.brain.setPlayZone(next.playZone);
  if (zoneChanged && pb.custom) {
    for (let i = webs.webs.length - 1; i >= 0; i--) {
      const w = webs.webs[i];
      if (!pointInBounds(w.centerX, w.centerY, pb)) webs.removeWeb(w.id);
    }
    webs.syncGeometry();
  }
  syncZoneFence();
  eggSacs.syncFromConfig(next.eggs ?? [], screenW, screenH);
  syncHomeRetreats();
}

function updatePetTooltip(cursorWorld: { x: number; y: number }): void {
  if (interactiveMode === 'laser') {
    petTooltip.update(null, screenW);
    tooltipPetId = null;
    return;
  }
  tooltipCandidates.length = 0;
  for (const [id, entry] of brains.entries()) {
    // A spider hiding behind a window is out of sight: no card for it.
    if (entry.brain.getPeekingWindowId() !== null) continue;
    tooltipCandidates.push({ id, x: entry.brain.pos.x, y: entry.brain.pos.y, brain: entry.brain });
  }
  const candidates = tooltipCandidates;
  const target = pickTooltipTarget(cursorWorld, candidates, tooltipPetId);
  tooltipPetId = target?.id ?? null;
  petTooltip.update(
    target
      ? {
          pet: target.brain.pet,
          screenX: target.x,
          screenY: screenH - target.y,
          radiusPx: target.brain.spec.bodyLengthPx * target.brain.pet.scale * 1.1,
        }
      : null,
    screenW,
  );
}

function updateHud(): void {
  const coreMat = laserCore.material as THREE.MeshBasicMaterial;
  const haloMat = laserHalo.material as THREE.MeshBasicMaterial;
  if (interactiveMode !== 'zone') {
    zoneDragStart = null;
    zoneDragEl.classList.remove('visible');
    rootEl.classList.remove('zone-picking');
  }
  // While drawing, the current boundary stands out so the user sees what they replace.
  zoneFenceEl.classList.toggle('editing', interactiveMode === 'zone');
  if (interactiveMode === 'laser') {
    hudEl.textContent = t('hud.laser');
    hudEl.classList.add('visible');
    coreMat.color.setHex(0xff2a4b);
    haloMat.color.setHex(0xff4d6d);
    laserGroup.visible = true;
  } else if (interactiveMode === 'pet') {
    hudEl.textContent = t('hud.pet');
    hudEl.classList.add('visible');
    coreMat.color.setHex(0xfbbf24);
    haloMat.color.setHex(0xfde68a);
    laserGroup.visible = true;
  } else if (interactiveMode === 'bait') {
    hudEl.textContent = t('hud.bait');
    hudEl.classList.add('visible');
    laserGroup.visible = false;
  } else if (interactiveMode === 'zone') {
    hudEl.textContent = t('hud.zone');
    hudEl.classList.add('visible');
    rootEl.classList.add('zone-picking');
    laserGroup.visible = false;
  } else {
    hudEl.classList.remove('visible');
    laserGroup.visible = false;
  }
}

hudEl.addEventListener('mousedown', (e) => {
  e.stopPropagation();
  if (interactiveMode !== 'passive') {
    void invoke('set_interactive_mode', { mode: 'passive' });
  }
});

window.addEventListener('contextmenu', (e) => {
  if (interactiveMode !== 'passive') {
    e.preventDefault();
    void invoke('set_interactive_mode', { mode: 'passive' });
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && interactiveMode !== 'passive') {
    void invoke('set_interactive_mode', { mode: 'passive' });
  }
});

window.addEventListener('mousedown', (e) => {
  if (interactiveMode === 'zone' && e.button === 0) {
    zoneDragStart = { x: e.clientX, y: e.clientY };
    zoneDragEl.style.left = `${e.clientX}px`;
    zoneDragEl.style.top = `${e.clientY}px`;
    zoneDragEl.style.width = '0px';
    zoneDragEl.style.height = '0px';
    zoneDragDimEl.textContent = '';
    zoneDragEl.classList.add('visible');
  } else if (interactiveMode === 'bait' && e.button === 0) {
    const pt = clampPointToBounds(e.clientX, screenH - e.clientY, activePlayBounds(), 16);
    const wx = pt.x;
    const wy = pt.y;
    const kinds: InsectKind[] = ['fruit_fly', 'mosquito', 'moth', 'firefly'];
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    insects.spawnBug(kind, wx, wy, 12, true);
    audio.playSilkPluck(wx / screenW, 0.55);
  } else if (interactiveMode === 'pet' && e.button === 0) {
    const wx = e.clientX;
    const wy = screenH - e.clientY;
    const eggHit = eggSacs.findEggAt(wx, wy, screenW, screenH, 52);
    if (eggHit) {
      if (eggHit.incubation >= 0.999) {
        void invoke('hatch_egg_sac_cmd', { eggId: eggHit.id, childName: null });
      } else {
        void invoke<{ config: AppConfig; readyToHatch: boolean }>('warm_egg_sac_cmd', {
          eggId: eggHit.id,
        }).then((res) => {
          applyConfig(res.config);
          eggSacs.emitAffectionMotes(wx, wy, '#fde68a', 8);
          audio.playMorningChime(wx / screenW);
        });
      }
      return;
    }
    for (const entry of brains.values()) {
      const d = Math.hypot(entry.brain.pos.x - wx, entry.brain.pos.y - wy);
      if (d < 78) {
        entry.brain.triggerPetStroke({
          onAffectionMotes: (mx, my, col) => {
            eggSacs.emitAffectionMotes(mx, my, col, 9);
            audio.playHappyTrill(mx / screenW);
          },
          onCareAction: (pid, action, ax) => {
            void invoke<{ config: AppConfig; molted: boolean }>('record_care_action', {
              petId: pid,
              action,
              xpGain: 2,
            }).then((res) => {
              applyConfig(res.config);
              if (action === 'greet') audio.playMorningChime(ax / screenW);
              if (res.molted) brains.get(pid)?.brain.triggerManualMolt();
            });
          },
        });
      }
    }
  }
});

window.addEventListener('mousemove', (e) => {
  if (interactiveMode !== 'passive') {
    latestSnap.cursorX = e.clientX;
    latestSnap.cursorY = e.clientY;
  }
  if (interactiveMode === 'zone' && zoneDragStart) {
    const x1 = Math.max(0, Math.min(screenW, Math.min(zoneDragStart.x, e.clientX)));
    const x2 = Math.max(0, Math.min(screenW, Math.max(zoneDragStart.x, e.clientX)));
    const y1 = Math.max(0, Math.min(screenH, Math.min(zoneDragStart.y, e.clientY)));
    const y2 = Math.max(0, Math.min(screenH, Math.max(zoneDragStart.y, e.clientY)));
    const w = Math.round(x2 - x1);
    const h = Math.round(y2 - y1);
    zoneDragEl.style.left = `${x1}px`;
    zoneDragEl.style.top = `${y1}px`;
    zoneDragEl.style.width = `${w}px`;
    zoneDragEl.style.height = `${h}px`;
    zoneDragDimEl.textContent = `${w} × ${h}`;
  }
});

window.addEventListener('mouseup', (e) => {
  if (interactiveMode !== 'zone' || e.button !== 0 || !zoneDragStart) return;
  const start = zoneDragStart;
  zoneDragStart = null;
  zoneDragEl.classList.remove('visible');
  const x1 = Math.max(0, Math.min(screenW, Math.min(start.x, e.clientX)));
  const x2 = Math.max(0, Math.min(screenW, Math.max(start.x, e.clientX)));
  const topCss = Math.max(0, Math.min(screenH, Math.min(start.y, e.clientY)));
  const botCss = Math.max(0, Math.min(screenH, Math.max(start.y, e.clientY)));
  const wPx = x2 - x1;
  const hPx = botCss - topCss;
  if (wPx < MIN_ZONE_W_PX || hPx < MIN_ZONE_H_PX) {
    hudEl.textContent = t('hud.zoneTooSmall');
    return;
  }
  const zone: PlayZone = {
    xNorm: x1 / Math.max(1, screenW),
    yNorm: (screenH - botCss) / Math.max(1, screenH),
    wNorm: wPx / Math.max(1, screenW),
    hNorm: hPx / Math.max(1, screenH),
  };
  void invoke<AppConfig>('set_play_zone', { zone })
    .then((updated) => {
      applyConfig(updated);
      void invoke('set_interactive_mode', { mode: 'passive' });
    })
    .catch((err: unknown) => {
      // Stay in drawing mode so the user sees why nothing changed and can try again.
      logWarn('play_zone_save_failed', { error: String(err) });
      hudEl.textContent = t('hud.zoneSaveFailed');
    });
});

window.addEventListener('resize', () => {
  updateViewport(window.innerWidth, window.innerHeight);
});

renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
});

async function init(): Promise<void> {
  const initialCfg = await invoke<AppConfig>('get_config');
  applyConfig(initialCfg);
  try {
    const storedAssist = await invoke<StoredAssistantState>('assistant_load');
    assistant.restoreState(storedAssist, performance.now(), Date.now());
  } catch (err: unknown) {
    logWarn('assistant_load_failed', { error: String(err) });
  }
  syncDiurnalLighting(new Date().getHours());

  interactiveMode = await invoke<InteractiveMode>('get_interactive_mode');
  updateHud();

  await listen<AppConfig>('config-updated', (ev) => {
    applyConfig(ev.payload);
  });

  await listen<InteractiveMode>('interactive-mode', (ev) => {
    interactiveMode = ev.payload;
    updateHud();
  });

  await listen<DesktopSnapshot>('desktop-snapshot', (ev) => {
    latestSnap = ev.payload;
    if (latestSnap.screenW > 100 && latestSnap.screenH > 100) {
      updateViewport(latestSnap.screenW, latestSnap.screenH);
    }
    world.sync(latestSnap.windows, screenW, screenH);
    if (config.vibrationReaction && latestSnap.inputImpulse > 0.25) {
      webs.applyGlobalImpulse(latestSnap.inputImpulse * 0.4);
    }
  });

  // A chat reply from the Terrarium's AI card: the user asked for it, so it is shown even
  // when chatter bubbles are off. The backend already shortened it to bubble size.
  await listen<{ petId: string; text: string }>('pet-say', (ev) => {
    const { petId, text } = ev.payload ?? {};
    if (typeof petId !== 'string' || typeof text !== 'string' || !text.trim()) return;
    showBubbleText(petId, text.slice(0, 200), performance.now());
  });

  await listen<[string, string]>('overlay-action', (ev) => {
    const [action, payload] = ev.payload;
    if (action === 'spawn_bug') {
      const allowed: InsectKind[] = ['fruit_fly', 'mosquito', 'moth', 'firefly'];
      const chosen = allowed.includes(payload as InsectKind)
        ? (payload as InsectKind)
        : null;
      const boundsNow = activePlayBounds();
      if (chosen) {
        insects.spawnBug(
          chosen,
          boundsNow.left + boundsNow.w * (0.2 + Math.random() * 0.6),
          boundsNow.bottom + boundsNow.h * (0.25 + Math.random() * 0.5),
          14,
          true,
        );
      } else {
        const spawned = insects.spawnRandom(screenW, screenH, false, boundsNow);
        spawned.userDropped = true;
      }
      audio.playSilkPluck(0.5, 0.4);
    } else if (action === 'clear_webs') {
      webs.clearAll();
    } else if (action === 'weave_web') {
      // The first spider without a web of its own goes to the nearest free supported spot.
      // None free (or every spider already has a web) means nothing happens: a soft pluck says so.
      const started = [...brains.values()].some((entry) => entry.brain.triggerWeaveWeb(world, webs));
      if (!started) audio.playSilkPluck(0.5, 0.2);
    } else if (action === 'build_home') {
      const target = payload ? brains.get(payload) : brains.values().next().value;
      if (target) {
        target.brain.triggerBuildHome(world, webs);
      }
    } else if (action === 'assistant') {
      const cmd = parseAssistantCommand(payload);
      if (!cmd) {
        logWarn('assistant_command_rejected', {});
      } else if (!assistant.apply(cmd, performance.now()) && cmd.op === 'reminder_add') {
        void emitTo('control', 'assistant-error', 'assist.full').catch((err: unknown) =>
          logWarn('assistant_error_emit_failed', { error: String(err) }),
        );
      } else {
        saveAssistantState(performance.now());
      }
      nextAssistantStateMs = 0;
    } else if (action === 'call_pets') {
      let anyCame = false;
      for (const entry of brains.values()) {
        anyCame = entry.brain.answerCall() || anyCame;
      }
      audio.playHappyTrill(0.5);
      if (!anyCame) audio.playSilkPluck(0.5, 0.3);
    } else if (action === 'trigger_molt') {
      const target = payload ? brains.get(payload) : brains.values().next().value;
      if (target) {
        target.brain.triggerManualMolt();
      }
    } else if (action === 'lay_egg') {
      const target = payload ? brains.get(payload) : brains.values().next().value;
      if (target) {
        target.brain.triggerSpinEggSac(world, webs);
      }
    }
  });

  await listen<PetProfile>('egg-hatched', (ev) => {
    audio.playHatchChime(0.5);
    eggSacs.emitAffectionMotes(screenW * 0.5, screenH * 0.5, '#fde047', 16);
    if (ev.payload?.id) {
      const entry = brains.get(ev.payload.id);
      if (entry) {
        eggSacs.emitAffectionMotes(entry.brain.pos.x, entry.brain.pos.y, '#34d399', 14);
      }
    }
  });

  const pacer = new FramePacer();
  /** Last frame had nothing moving and no cursor near a spider: run at CALM_FPS. */
  let sceneCalm = false;
  let sceneDormant = false;
  /** The resting (paused / fullscreen) scene has been drawn and needs no redraw. */
  let restingDrawn = false;
  let laserPlayAccumSec = 0;
  let calmHoverAccumSec = 0;

  const tick = (nowMs: number) => {
    requestAnimationFrame(tick);
    const resting = config.paused || (config.hideOnFullscreen && latestSnap.fullscreenActive);
    const fps = resting ? PAUSED_FPS : sceneDormant && sceneCalm ? DORMANT_FPS : sceneCalm ? CALM_FPS : ACTIVE_FPS;
    const step = pacer.tick(nowMs, fps);
    if (step === null) return;
    // Nothing moves while resting: draw the frozen scene once, then just keep polling.
    if (resting && restingDrawn) return;
    restingDrawn = resting;
    const dt = Math.min(0.05, Math.max(0.001, step));

    if (!resting) {
      const cursorWorld = {
        x: latestSnap.cursorX,
        y: screenH - latestSnap.cursorY,
        vx: latestSnap.cursorVx,
        vy: -latestSnap.cursorVy,
      };

      const flashWorld = latestSnap.screenFlash
        ? {
            strength: latestSnap.screenFlash.strength,
            x: latestSnap.screenFlash.x,
            y: screenH - latestSnap.screenFlash.y,
          }
        : null;

      if (interactiveMode === 'laser' || interactiveMode === 'pet') {
        laserGroup.position.set(cursorWorld.x, cursorWorld.y, 3);
        const pulse = 0.85 + Math.sin(nowMs * 0.015) * 0.2;
        laserHalo.scale.setScalar(pulse);
      }

      if (interactiveMode === 'laser') {
        laserPlayAccumSec += dt;
        if (laserPlayAccumSec >= 4.0) {
          laserPlayAccumSec = 0;
          const firstId = brains.keys().next().value;
          if (firstId) {
            void invoke<{ config: AppConfig; molted: boolean }>('record_care_action', {
              petId: firstId,
              action: 'play' as CareActionKind,
              xpGain: 2,
            }).then((res) => {
              applyConfig(res.config);
              if (res.molted) brains.get(firstId)?.brain.triggerManualMolt();
            });
          }
        }
      }

      eggSacs.update(dt);
      const swipe = swipeTracker.update(
        cursorWorld.x,
        cursorWorld.y,
        Math.hypot(cursorWorld.vx, cursorWorld.vy),
        interactiveMode === 'passive',
      );
      if (swipe && webs.cutAlongSegment(swipe.from.x, swipe.from.y, swipe.to.x, swipe.to.y, WEB_CUT_RADIUS) > 0) {
        if (nowMs - lastSilkSnapMs > 120) {
          lastSilkSnapMs = nowMs;
          audio.playSilkPluck(swipe.to.x / screenW, 1.0);
        }
      }
      webs.step(dt, world.windows);
      webs.syncGeometry();
      if (currentWebHomeState() !== lastHomeWebState) {
        syncHomeRetreats();
      }

      let hungryCount = 0;
      let minFullness = 1.0;
      for (const { brain } of brains.values()) {
        if (!brain.isSated) hungryCount++;
        if (brain.fullness < minFullness) minFullness = brain.fullness;
      }
      const nowHour = new Date().getHours();
      syncDiurnalLighting(nowHour);

      insects.update(
        dt,
        screenW,
        screenH,
        webs,
        config.insectsEnabled,
        config.insectSpawnRate,
        (bx, _by) => audio.playSilkPluck(bx / screenW, 0.75),
        (bx, trapped) => audio.playWingBuzz(bx / screenW, trapped),
        {
          hungryCount,
          minFullness,
          nightTime: nowHour >= 20 || nowHour < 6,
        },
        activePlayBounds(),
      );

      const activePeekIds = new Set<number>();
      userActivity.update(dt, latestSnap.inputImpulse, Math.hypot(cursorWorld.vx, cursorWorld.vy));
      const nowSec = nowMs / 1000;
      const focusedNow = isUserFocused();
      const assistantEvents = assistant.tick(nowMs);
      if (assistantEvents.length > 0) {
        for (const ev of assistantEvents) announceAssistantEvent(ev, nowMs);
        saveAssistantState(nowMs);
      }
      resolveTerritory(nowSec);
      if (nowMs >= nextAssistantStateMs) {
        nextAssistantStateMs = nowMs + 1000;
        const snap = assistant.snapshot(nowMs);
        void emitTo('control', 'assistant-state', snap).catch((err: unknown) =>
          logWarn('assistant_state_emit_failed', { error: String(err) }),
        );
        if (config.assistantOverlay && snap.phase !== 'idle') {
          assistPillEl.textContent = `${snap.phase === 'break' ? t('assist.pillBreak') : `${snap.round}·`} ${formatOverlayClock(snap.remainingSec)}`;
          assistPillEl.dataset.phase = snap.phase;
          assistPillEl.classList.add('visible');
        } else {
          assistPillEl.classList.remove('visible');
        }
      }
      if (config.speechBubbles) {
        const deferred = bubbleDirector.flush(nowSec, focusedNow);
        if (deferred?.text) showBubbleText(deferred.petId, deferred.text, nowMs);
        // Welcome back after 5+ minutes away: the trusting spider nearest the cursor speaks.
        if (lastIdleSec >= 300 && userActivity.idleSec < 2) {
          let nearest: string | null = null;
          let best = Infinity;
          for (const [id, entry] of brains) {
            const d = Math.hypot(entry.brain.pos.x - cursorWorld.x, entry.brain.pos.y - cursorWorld.y);
            if ((entry.brain.pet.trust ?? 0) >= 24 && d < best) {
              best = d;
              nearest = id;
            }
          }
          if (nearest) say(nearest, 'welcome_back');
        }
        if (nowSec >= nextHungerCheckSec) {
          nextHungerCheckSec = nowSec + 30;
          for (const [id, entry] of brains) if ((entry.brain.pet.hunger ?? 100) < 30) say(id, 'hungry');
        }
        if (nowSec >= nextFactAtSec && brains.size > 0) {
          nextFactAtSec = nowSec + 600 + Math.random() * 300;
          const ids = [...brains.keys()];
          say(ids[Math.floor(Math.random() * ids.length)], 'fact');
        }
      }
      lastIdleSec = userActivity.idleSec;
      const focus = config.focusMode ? userActivity.focus : 0;
      // Where every spider stands at the start of this frame, so each walks around the others.
      const crowd = [...brains.entries()].map(([id, e]) => ({
        id,
        x: e.brain.pos.x,
        y: e.brain.pos.y,
        radius: e.brain.personalSpace,
      }));
      // Where the user is typing: every spider keeps out of it and walks around it.
      const spot = interactiveMode === 'passive' ? typingSpot(latestSnap.caret, screenH, userActivity.idleSec) : null;
      if (spot) crowd.push({ id: '', x: spot.x, y: spot.y, radius: spot.radius });

      for (const [petId, entry] of brains.entries()) {
        entry.brain.setTypingSpot(spot);
        entry.brain.setNeighbors(crowd.filter((c) => c.id !== petId));
        const motherId = entry.brain.pet.parentId;
        const motherBrain = motherId ? brains.get(motherId)?.brain : undefined;
        entry.brain.setMotherPosition(motherBrain ? { x: motherBrain.pos.x, y: motherBrain.pos.y } : null);
        // Gentle passive cursor stroke detection when moving slowly over a spider
        if (interactiveMode === 'passive') {
          const distCursor = Math.hypot(cursorWorld.x - entry.brain.pos.x, cursorWorld.y - entry.brain.pos.y);
          const cursorSpd = Math.hypot(cursorWorld.vx, cursorWorld.vy);
          if (distCursor < HOVER_PET_RADIUS && cursorSpd > HOVER_PET_MIN_SPEED && cursorSpd < CALM_CURSOR_SPEED) {
            calmHoverAccumSec += dt;
            if (calmHoverAccumSec > 0.55) {
              calmHoverAccumSec = 0;
              entry.brain.triggerPetStroke({
                onAffectionMotes: (mx, my, col) => {
                  eggSacs.emitAffectionMotes(mx, my, col, 7);
                  audio.playHappyTrill(mx / screenW);
                },
                onCareAction: (pid, action) => {
                  void invoke<{ config: AppConfig; molted: boolean }>('record_care_action', {
                    petId: pid,
                    action,
                    xpGain: 1,
                  }).then((res) => applyConfig(res.config));
                },
              });
            }
          }
        }

        entry.brain.setUserActivity(assistant.inFocusBlock ? 1 : focus, userActivity.idleSec);
        entry.brain.update(
          dt,
          world,
          webs,
          cursorWorld,
          latestSnap.inputImpulse,
          flashWorld,
          insects.bugs,
          config,
          interactiveMode,
          {
            onStep: (x, _y, spd) => audio.playStep(x / screenW, spd),
            onSilkPluck: (x, _y, str) => audio.playSilkPluck(x / screenW, str),
            onFeedBug: (pid, bugId, bx) => {
              say(pid, 'yum', { preyKind: insects.bugs.find((b) => b.id === bugId)?.kind });
              audio.playCrunch(bx / screenW);
              const bug = insects.bugs.find((b) => b.id === bugId);
              const xp = bug ? bug.xpValue : 2;
              void invoke<{ config: AppConfig; molted: boolean }>('record_care_action', {
                petId: pid,
                action: 'feed',
                xpGain: xp,
              }).then((res) => {
                applyConfig(res.config);
                if (res.molted) {
                  brains.get(pid)?.brain.triggerManualMolt();
                }
              });
            },
            onMolt: (_pid, pos, heading) => {
              const ghost = createExuviaGhost(entry.brain.rig, pos, heading);
              scene.add(ghost.mesh);
              exuvias.push(ghost);
              audio.playSilkPluck(pos.x / screenW, 0.9);
            },
            onAffectionMotes: (mx, my, col) => {
              eggSacs.emitAffectionMotes(mx, my, col, 7);
              audio.playHappyTrill(mx / screenW);
            },
            onCareAction: (pid, action, ax) => {
              void invoke<{ config: AppConfig; molted: boolean }>('record_care_action', {
                petId: pid,
                action,
                xpGain: 1,
              }).then((res) => {
                applyConfig(res.config);
                if (action === 'greet') audio.playMorningChime(ax / screenW);
                if (res.molted) brains.get(pid)?.brain.triggerManualMolt();
              });
            },
            onAnsweredCall: (pid, ax, ay) => {
              say(pid, 'called');
              eggSacs.emitAffectionMotes(ax, ay, '#f472b6', 9);
              audio.playHappyTrill(ax / screenW);
              if (careEventAllowed(pid, 'call', nowMs)) recordCare(pid, 'play', 1);
            },
            onRideStart: (pid, rx) => {
              say(pid, 'ride');
              audio.playHappyTrill(rx / screenW);
              if (careEventAllowed(pid, 'ride', nowMs)) recordCare(pid, 'pet', 1);
            },
            onCursorScare: (pid) => {
              say(pid, 'scared');
              if (careEventAllowed(pid, 'scare', nowMs)) recordCare(pid, 'scare', 0);
            },
            onSpinEggRequest: (pid, xNorm, yNorm) => {
              void invoke<[AppConfig, EggSacRecord]>('lay_egg_sac_cmd', { petId: pid, xNorm, yNorm })
                .then(([updated]) => applyConfig(updated))
                .catch((err: unknown) => logWarn('egg_sac_lay_failed', { error: String(err) }));
            },
            onHomeBuilt: (pid, xNorm, yNorm) => {
              say(pid, 'home_built');
              eggSacs.emitAffectionMotes(xNorm * screenW, yNorm * screenH, '#cbd5e1', 6);
              void invoke<AppConfig>('set_pet_home', { petId: pid, xNorm, yNorm })
                .then((updated) => applyConfig(updated))
                .catch(() => {});
            },
            onGiftUser: (pid, gx) => {
              say(pid, 'gift');
              audio.playHappyTrill(gx / screenW);
            },
            onBored: (pid) => say(pid, 'bored'),
            onCuriousWave: (_pid, wx, wy) => {
              eggSacs.emitAffectionMotes(wx, wy, '#fef08a', 4);
            },
          },
          config.eggs ?? [],
        );

        const peekId = entry.brain.getPeekingWindowId();
        if (peekId !== null) activePeekIds.add(peekId);

        const drag = entry.brain.getDragline();
        draglines.updateLine(petId, drag?.from ?? null, drag?.to ?? null);
      }

      world.syncOccluders(activePeekIds);
      updatePetTooltip(cursorWorld);
      speechBubbles.update(nowMs, screenW, (petId) => {
        const entry = brains.get(petId);
        if (!entry || entry.brain.getPeekingWindowId() !== null) return null;
        return {
          x: entry.brain.pos.x,
          y: screenH - entry.brain.pos.y,
          r: entry.brain.spec.bodyLengthPx * entry.brain.pet.scale,
        };
      });

      // Fade out shed exoskeletons
      for (let i = exuvias.length - 1; i >= 0; i--) {
        const ex = exuvias[i];
        ex.ageSec += dt;
        const alpha = Math.max(0, 1 - ex.ageSec / ex.maxAgeSec) * 0.48;
        ex.mesh.traverse((o) => {
          if (o instanceof THREE.Mesh && !Array.isArray(o.material)) {
            o.material.opacity = alpha;
          }
        });
        if (ex.ageSec >= ex.maxAgeSec) {
          scene.remove(ex.mesh);
          ex.dispose();
          exuvias.splice(i, 1);
        }
      }
      sceneCalm = isSceneCalm(cursorWorld);
      sceneDormant = isSceneDormant();
    } else {
      petTooltip.update(null, screenW);
      tooltipPetId = null;
      swipeTracker.reset();
      sceneCalm = false;
    }

    const casters = shadowCasters();
    shadowPatches.update(casters);
    fitShadowCamera(casters);
    renderer.render(scene, camera);
  };

  // Render frame 0 synchronously before signaling overlay_ready, because hidden
  // Chromium/WebView2 windows can throttle requestAnimationFrame until shown.
  renderer.render(scene, camera);
  await invoke('overlay_ready');
  // Insect models load when the first insect of that kind appears (insects.ts), so a
  // kind that never shows up never takes memory.
  requestAnimationFrame(tick);
}

void init();
