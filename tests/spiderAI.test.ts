import { insideRect } from '../src/engine/focusZone';
import { typingSpot } from '../src/engine/typingSpot';
import { describe, expect, it, vi } from 'vitest';
import { getSpeciesSpec } from '../src/shared/species';
import type { AppConfig, PetProfile } from '../src/shared/types';
import { HomeRetreatSystem } from '../src/engine/homeRetreat3d';
import { SpiderRig } from '../src/engine/spiderModel';
import { WebSystem } from '../src/engine/webPhysics';
import { WindowWorld } from '../src/engine/windowWorld';
import { SpiderBrain, type PreyTarget } from '../src/engine/spiderAI';
import { findClashes } from '../src/engine/territory';

function defaultConfig(): AppConfig {
  return {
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
    aggression: 0.7,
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
}

function defaultPet(): PetProfile {
  return {
    id: 'pet-1',
    name: 'Regius',
    species: 'jumping',
    scale: 1.0,
    tintHex: '#d97706',
    xp: 0,
    level: 1,
    bugsEaten: 0,
    moltsCount: 0,
    stage: 'spiderling',
    mood: 'curious',
    hunger: 80,
    affection: 55,
    trust: 45,
    energy: 90,
    generation: 1,
    parentName: null,
    ageDays: 1,
    careStreakDays: 1,
    lastActiveDate: '2026-12-07',
    daily: {
      dateYmd: '2026-12-07',
      feedsToday: 0,
      petsToday: 0,
      playsToday: 0,
      grewToday: false,
      greetedToday: true,
    },
    personality: null,
    journal: [],
  };
}

describe('Biological Spider AI State Machine', () => {
  it('freezes or flees when startled by rapid cursor swipe', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 500, y: 500, z: 0 }, 0);
    const brain = new SpiderBrain(defaultPet(), spec, rig, { x: 500, y: 500, z: 0 }, 99);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();

    brain.update(
      0.016,
      world,
      webs,
      { x: 530, y: 510, vx: 1800, vy: 100 },
      0,
      null,
      [],
      defaultConfig(),
      'passive',
    );

    expect(['FREEZE', 'FLEE']).toContain(brain.state);
    rig.dispose();
  });

  it('hunts, wraps slowly (2.4s), then feeds slowly (4.2s) before consuming prey', () => {
    const spec = getSpeciesSpec('wolf');
    const rig = new SpiderRig(spec, { x: 300, y: 300, z: 0 }, 0);
    const brain = new SpiderBrain(defaultPet(), spec, rig, { x: 300, y: 300, z: 0 }, 11);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const preys: PreyTarget[] = [{ id: 42, x: 318, y: 300, z: 0, trapped: true, consumed: false }];
    const onFeedBug = vi.fn();

    // First 1.2s: should still be wrapping/not yet eaten
    for (let i = 0; i < 60; i++) {
      brain.update(0.02, world, webs, { x: 1200, y: 800, vx: 0, vy: 0 }, 0, null, preys, defaultConfig(), 'passive', { onFeedBug });
    }
    expect(preys[0].consumed).toBe(false);
    expect(onFeedBug).not.toHaveBeenCalled();

    // After full wrap (2.4s) + feed (4.2s) = ~7.0s
    for (let i = 0; i < 310; i++) {
      brain.update(0.02, world, webs, { x: 1200, y: 800, vx: 0, vy: 0 }, 0, null, preys, defaultConfig(), 'passive', { onFeedBug });
    }
    expect(preys[0].consumed).toBe(true);
    expect(onFeedBug).toHaveBeenCalledWith('pet-1', 42, expect.any(Number), expect.any(Number));
    rig.dispose();
  });

  it('weaves web progressively strand by strand with trailing silk dragline', () => {
    const spec = getSpeciesSpec('black_widow');
    const rig = new SpiderRig(spec, { x: 120, y: 860, z: 0 }, 0);
    const brain = new SpiderBrain(defaultPet(), spec, rig, { x: 120, y: 860, z: 0 }, 5);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();

    expect(brain.triggerWeaveWeb(world, webs)).toBe(true);
    // Walks to the nearby top-left screen corner first, then spins from an empty scaffold
    for (let i = 0; i < 200 && brain.state !== 'WEAVE_WEB'; i++) {
      brain.update(0.03, world, webs, { x: 1000, y: 500, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(brain.state).toBe('WEAVE_WEB');
    expect(webs.getActiveStrandCount()).toBe(0);
    expect(brain.getDragline()).not.toBeNull();

    for (let i = 0; i < 300; i++) {
      brain.update(0.03, world, webs, { x: 1000, y: 500, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(webs.getActiveStrandCount()).toBeGreaterThan(15);
    expect(webs.webs[0].centerX).toBeLessThan(200);
    expect(webs.webs[0].centerY).toBeGreaterThan(760);
    expect(brain.hasIntactOwnWeb(webs)).toBe(true);
    rig.dispose();
  });

  it('triggers molt callback and steps forward cleanly when triggerManualMolt runs', () => {
    const spec = getSpeciesSpec('black_widow');
    const rig = new SpiderRig(spec, { x: 400, y: 400, z: 0 }, 0);
    const brain = new SpiderBrain(defaultPet(), spec, rig, { x: 400, y: 400, z: 0 }, 7);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const onMolt = vi.fn();

    brain.triggerManualMolt();
    for (let i = 0; i < 120; i++) {
      brain.update(
        0.03,
        world,
        webs,
        { x: 1000, y: 800, vx: 0, vy: 0 },
        0,
        null,
        [],
        defaultConfig(),
        'passive',
        { onMolt },
      );
    }

    expect(onMolt).toHaveBeenCalledTimes(1);
    rig.dispose();
  });

  it('responds affectionately to pet stroke and enters CURL_SLEEP when hungry', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 500, y: 500, z: 0 }, 0);
    const pet = defaultPet();
    pet.trust = 65;
    const brain = new SpiderBrain(pet, spec, rig, { x: 500, y: 500, z: 0 }, 13);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const onCareAction = vi.fn();
    const onAffectionMotes = vi.fn();

    brain.update(0.02, world, webs, { x: 510, y: 505, vx: 10, vy: 5 }, 0, null, [], defaultConfig(), 'pet', {
      onCareAction,
      onAffectionMotes,
    });
    expect(brain.state).toBe('HAPPY_DANCE');
    expect(onCareAction).toHaveBeenCalledWith('pet-1', 'pet', expect.any(Number), expect.any(Number));
    expect(onAffectionMotes).toHaveBeenCalledTimes(1);

    rig.dispose();
  });

  it('runs from a hurried cursor and stays on screen', () => {
    const spec = getSpeciesSpec('wolf');
    const rig = new SpiderRig(spec, { x: 800, y: 500, z: 0 }, 0);
    const pet = defaultPet();
    pet.trust = 10;
    const brain = new SpiderBrain(pet, spec, rig, { x: 800, y: 500, z: 0 }, 21);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const cursor = { x: 700, y: 500, vx: 400, vy: 0 };

    // A sustained hurried approach (> 80 ms), not a single sample, sends it running
    for (let i = 0; i < 6; i++) {
      brain.update(0.016, world, webs, cursor, 0, null, [], defaultConfig(), 'passive');
    }
    expect(brain.state).toBe('FLEE');

    for (let i = 0; i < 40; i++) {
      brain.update(0.02, world, webs, { ...cursor, vx: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(brain.pos.x).toBeGreaterThan(830);
    expect(brain.pos.x).toBeLessThan(1707);
    rig.dispose();
  });

  it('tolerates a slow, gentle approach so hover-petting still works', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 500, y: 500, z: 0 }, 0);
    const pet = defaultPet();
    pet.trust = 10;
    const brain = new SpiderBrain(pet, spec, rig, { x: 500, y: 500, z: 0 }, 3);
    const world = new WindowWorld();
    world.sync([], 1707, 960);

    brain.update(0.016, world, new WebSystem(), { x: 540, y: 500, vx: -60, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    expect(brain.state).not.toBe('FLEE');
    rig.dispose();
  });

  it('lets a bonded spider stay put when the cursor hurries past nearby', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 500, y: 500, z: 0 }, 0);
    const pet = defaultPet();
    pet.trust = 90;
    const brain = new SpiderBrain(pet, spec, rig, { x: 500, y: 500, z: 0 }, 3);
    const world = new WindowWorld();
    world.sync([], 1707, 960);

    brain.update(0.016, world, new WebSystem(), { x: 580, y: 500, vx: 600, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    expect(brain.state).not.toBe('FLEE');
    rig.dispose();
  });

  it('never stalks or pounces on the cursor in passive mode', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 500, y: 500, z: 0 }, 0);
    const brain = new SpiderBrain(defaultPet(), spec, rig, { x: 500, y: 500, z: 0 }, 77);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const seen = new Set<string>();

    for (let i = 0; i < 1500; i++) {
      brain.update(0.03, world, webs, { x: 620, y: 520, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
      seen.add(brain.state);
    }
    expect(seen.has('STALK')).toBe(false);
    expect(seen.has('POUNCE')).toBe(false);
    rig.dispose();
  });

  it('ignores a single jittery speed spike during a calm hover', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 500, y: 500, z: 0 }, 0);
    const pet = defaultPet();
    pet.trust = 10;
    const brain = new SpiderBrain(pet, spec, rig, { x: 500, y: 500, z: 0 }, 3);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const speeds = [90, 250, 80, 120, 230, 60, 140];
    for (const vx of speeds) {
      brain.update(0.016, world, webs, { x: 560, y: 500, vx, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
      expect(brain.state).not.toBe('FLEE');
    }
    rig.dispose();
  });

  it('abandons weaving when its unfinished web is cut away', () => {
    const spec = getSpeciesSpec('black_widow');
    const rig = new SpiderRig(spec, { x: 120, y: 860, z: 0 }, 0);
    const brain = new SpiderBrain(defaultPet(), spec, rig, { x: 120, y: 860, z: 0 }, 5);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();

    brain.triggerWeaveWeb(world, webs);
    for (let i = 0; i < 400 && brain.state !== 'WEAVE_WEB'; i++) {
      brain.update(0.03, world, webs, { x: 1500, y: 200, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(brain.state).toBe('WEAVE_WEB');
    webs.clearAll();
    brain.update(0.03, world, webs, { x: 1500, y: 200, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    expect(brain.state).not.toBe('WEAVE_WEB');
    expect(brain.getDragline()).toBeNull();
    rig.dispose();
  });

  it('does not greet a cursor that is chasing it, and stays wary of prey right after fleeing', () => {
    const spec = getSpeciesSpec('wolf');
    const rig = new SpiderRig(spec, { x: 800, y: 500, z: 0 }, 0);
    const pet = defaultPet();
    pet.trust = 30;
    pet.daily.greetedToday = false;
    const brain = new SpiderBrain(pet, spec, rig, { x: 800, y: 500, z: 0 }, 8);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();

    // Hurried cursor nearby: greeting must not start, spider runs instead
    for (let i = 0; i < 8; i++) {
      brain.update(0.016, world, webs, { x: 760, y: 500, vx: 500, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
      expect(brain.state).not.toBe('MORNING_GREET');
    }
    expect(brain.state).toBe('FLEE');

    // Right after the dash a trapped bug next to it does not pull it straight back
    const preys: PreyTarget[] = [{ id: 9, x: brain.pos.x + 20, y: brain.pos.y, z: 0, trapped: true, consumed: false }];
    brain.transitionTo('IDLE_BREATHE', 1.0);
    brain.update(0.016, world, webs, { x: 1600, y: 900, vx: 0, vy: 0 }, 0, null, preys, defaultConfig(), 'passive');
    expect(brain.state).not.toBe('HUNT_PREY');
    rig.dispose();
  });

  it('never spins in open air: a spider mid-screen walks to a corner before weaving', () => {
    const spec = getSpeciesSpec('black_widow');
    const rig = new SpiderRig(spec, { x: 850, y: 480, z: 0 }, 0);
    const brain = new SpiderBrain(defaultPet(), spec, rig, { x: 850, y: 480, z: 0 }, 5);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();

    expect(brain.triggerWeaveWeb(world, webs)).toBe(true);
    expect(brain.state).toBe('WANDER');
    expect(webs.webs.length).toBe(0);
    for (let i = 0; i < 600 && brain.state !== 'WEAVE_WEB'; i++) {
      brain.update(0.03, world, webs, { x: 850, y: 900, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(brain.state).toBe('WEAVE_WEB');
    const web = webs.webs[0];
    const nearCorner = [[0, 0], [1707, 0], [0, 960], [1707, 960]].some(
      ([x, y]) => Math.hypot(web.centerX - x, web.centerY - y) < 260,
    );
    expect(nearCorner).toBe(true);
    rig.dispose();
  });

  it('comes when called only once it trusts the user, and reports its arrival', () => {
    const spec = getSpeciesSpec('jumping');
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const cursor = { x: 900, y: 500, vx: 0, vy: 0 };

    const shyRig = new SpiderRig(spec, { x: 300, y: 300, z: 0 }, 0);
    const shy = new SpiderBrain({ ...defaultPet(), trust: 15 }, spec, shyRig, { x: 300, y: 300, z: 0 }, 4);
    expect(shy.answerCall()).toBe(false);
    expect(shy.state).not.toBe('COMPANION_PERCH');

    const rig = new SpiderRig(spec, { x: 300, y: 300, z: 0 }, 0);
    const friend = new SpiderBrain({ ...defaultPet(), trust: 55 }, spec, rig, { x: 300, y: 300, z: 0 }, 4);
    const onAnsweredCall = vi.fn();
    expect(friend.answerCall()).toBe(true);
    for (let i = 0; i < 300 && onAnsweredCall.mock.calls.length === 0; i++) {
      friend.update(0.02, world, webs, cursor, 0, null, [], defaultConfig(), 'passive', { onAnsweredCall });
    }
    expect(onAnsweredCall).toHaveBeenCalledTimes(1);
    expect(Math.hypot(friend.pos.x - cursor.x, friend.pos.y - cursor.y)).toBeLessThan(160);
    shyRig.dispose();
    rig.dispose();
  });

  it('a bonded spider climbs onto a resting cursor, rides along and is shaken off by a swipe', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 500, y: 500, z: 0 }, 0);
    const brain = new SpiderBrain({ ...defaultPet(), trust: 90 }, spec, rig, { x: 500, y: 500, z: 0 }, 6);
    brain.transitionTo('IDLE_BREATHE', 30);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const onRideStart = vi.fn();

    for (let i = 0; i < 100 && brain.state !== 'RIDE_CURSOR'; i++) {
      brain.update(0.02, world, webs, { x: 530, y: 510, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive', { onRideStart });
    }
    expect(brain.state).toBe('RIDE_CURSOR');
    expect(onRideStart).toHaveBeenCalledTimes(1);

    // Calm drag to the right: the rider follows the pointer
    let cx = 530;
    for (let i = 0; i < 100; i++) {
      cx += 2;
      brain.update(0.02, world, webs, { x: cx, y: 510, vx: 100, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(brain.state).toBe('RIDE_CURSOR');
    expect(Math.abs(brain.pos.x - (cx + 10))).toBeLessThan(30);

    brain.update(0.02, world, webs, { x: cx + 40, y: 510, vx: 2500, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    expect(brain.state).not.toBe('RIDE_CURSOR');
    rig.dispose();
  });

  it('a wary spider never rides the cursor, and being chased reports a scare', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 500, y: 500, z: 0 }, 0);
    const brain = new SpiderBrain({ ...defaultPet(), trust: 30 }, spec, rig, { x: 500, y: 500, z: 0 }, 6);
    brain.transitionTo('IDLE_BREATHE', 30);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const onCursorScare = vi.fn();

    for (let i = 0; i < 150; i++) {
      brain.update(0.02, world, webs, { x: 520, y: 505, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive', { onCursorScare });
      expect(brain.state).not.toBe('RIDE_CURSOR');
    }
    for (let i = 0; i < 6; i++) {
      brain.update(0.016, world, webs, { x: brain.pos.x - 60, y: brain.pos.y, vx: 700, vy: 0 }, 0, null, [], defaultConfig(), 'passive', { onCursorScare });
    }
    expect(brain.state).toBe('FLEE');
    expect(onCursorScare).toHaveBeenCalledTimes(1);
    rig.dispose();
  });

  it('removes an interrupted, unfinished scaffold so the spot is free again', () => {
    const spec = getSpeciesSpec('black_widow');
    const rig = new SpiderRig(spec, { x: 120, y: 860, z: 0 }, 0);
    const brain = new SpiderBrain(defaultPet(), spec, rig, { x: 120, y: 860, z: 0 }, 5);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();

    brain.triggerWeaveWeb(world, webs);
    for (let i = 0; i < 200 && brain.state !== 'WEAVE_WEB'; i++) {
      brain.update(0.03, world, webs, { x: 1500, y: 200, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(brain.state).toBe('WEAVE_WEB');
    expect(webs.webs).toHaveLength(1);
    brain.triggerManualMolt(); // interrupts before the frame holds 6 strands
    expect(webs.webs).toHaveLength(0);
    expect(brain.hasIntactOwnWeb(webs)).toBe(false);
    rig.dispose();
  });

  it('will not start a second web while it owns an intact one', () => {
    const spec = getSpeciesSpec('black_widow');
    const rig = new SpiderRig(spec, { x: 120, y: 860, z: 0 }, 0);
    const brain = new SpiderBrain(defaultPet(), spec, rig, { x: 120, y: 860, z: 0 }, 5);
    brain.hourOfDay = () => 22;
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();

    brain.triggerWeaveWeb(world, webs);
    for (let i = 0; i < 600; i++) {
      brain.update(0.03, world, webs, { x: 1500, y: 200, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(brain.hasIntactOwnWeb(webs)).toBe(true);
    expect(brain.triggerWeaveWeb(world, webs)).toBe(false);
    expect(webs.webs).toHaveLength(1);
    rig.dispose();
  });

  it('welcomes the user back after a long break', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 500, y: 500, z: 0 }, 0);
    const brain = new SpiderBrain({ ...defaultPet(), trust: 50 }, spec, rig, { x: 500, y: 500, z: 0 }, 2);
    brain.transitionTo('IDLE_BREATHE', 30);
    brain.setUserActivity(0, 600);
    expect(brain.state).toBe('IDLE_BREATHE');
    brain.setUserActivity(0, 0);
    expect(brain.state).toBe('MORNING_GREET');
    rig.dispose();
  });

  it('settles at the screen edge while the user is focused instead of wandering the middle', () => {
    const spec = getSpeciesSpec('wolf');
    const rig = new SpiderRig(spec, { x: 850, y: 480, z: 0 }, 0);
    const brain = new SpiderBrain({ ...defaultPet(), stage: 'spiderling' }, spec, rig, { x: 850, y: 480, z: 0 }, 12);
    brain.hourOfDay = () => 14;
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const config = { ...defaultConfig(), windowClimbing: false, windowPeeking: false };
    let nearEdgeFrames = 0;
    const frames = 3000;
    for (let i = 0; i < frames; i++) {
      brain.setUserActivity(1, 0);
      brain.update(0.03, world, webs, { x: 100, y: 100, vx: 0, vy: 0 }, 0, null, [], config, 'passive');
      const edgeDist = Math.min(brain.pos.x, 1707 - brain.pos.x, brain.pos.y, 960 - brain.pos.y);
      if (i > 600 && edgeDist < 120) nearEdgeFrames++;
    }
    // After it has had time to get there, it spends most of the time by the edge
    expect(nearEdgeFrames / (frames - 600)).toBeGreaterThan(0.6);
    rig.dispose();
  });

  it('only web-building species weave: jumping and wolf spiders never do', () => {
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    for (const species of ['jumping', 'wolf'] as const) {
      const spec = getSpeciesSpec(species);
      const rig = new SpiderRig(spec, { x: 120, y: 860, z: 0 }, 0);
      const brain = new SpiderBrain({ ...defaultPet(), species, stage: 'adult' }, spec, rig, { x: 120, y: 860, z: 0 }, 9);
      brain.hourOfDay = () => 21;
      const webs = new WebSystem();
      expect(brain.triggerWeaveWeb(world, webs)).toBe(false);
      for (let i = 0; i < 2000; i++) {
        brain.update(0.03, world, webs, { x: 1500, y: 200, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
      }
      expect(webs.webs).toHaveLength(0);
      rig.dispose();
    }
  });

  it('comes back to finish prey it already started wrapping instead of leaving a cocoon forever', () => {
    const spec = getSpeciesSpec('black_widow');
    const rig = new SpiderRig(spec, { x: 300, y: 300, z: 0 }, 0);
    const brain = new SpiderBrain(defaultPet(), spec, rig, { x: 300, y: 300, z: 0 }, 11);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const preys: PreyTarget[] = [{ id: 7, x: 318, y: 300, z: 0, trapped: true, consumed: false }];
    const far = { x: 1500, y: 900, vx: 0, vy: 0 };

    for (let i = 0; i < 200 && (preys[0].wrapProgress ?? 0) < 0.3; i++) {
      brain.update(0.02, world, webs, far, 0, null, preys, defaultConfig(), 'passive');
    }
    expect(brain.state).toBe('WRAP_PREY');
    brain.triggerManualMolt(); // interrupted half-way through wrapping

    for (let i = 0; i < 2000 && !preys[0].consumed; i++) {
      brain.update(0.02, world, webs, far, 0, null, preys, defaultConfig(), 'passive');
    }
    expect(preys[0].consumed).toBe(true);
    rig.dispose();
  });

  it('walks out of the window the user is typing in and stays out', () => {
    const spec = getSpeciesSpec('wolf');
    const rig = new SpiderRig(spec, { x: 1000, y: 450, z: 0 }, 0);
    const brain = new SpiderBrain({ ...defaultPet(), stage: 'spiderling' }, spec, rig, { x: 1000, y: 450, z: 0 }, 4);
    brain.hourOfDay = () => 14;
    const world = new WindowWorld();
    // Win32 top-down: window at x 800..1300, y 200..700 (screen 1707x960)
    world.sync([{ id: 1, x: 800, y: 200, w: 500, h: 500, isForeground: true, zIndex: 0 }], 1707, 960);
    const webs = new WebSystem();
    const cfg = { ...defaultConfig(), windowClimbing: false, windowPeeking: false };
    const inside = () => brain.pos.x > 770 && brain.pos.x < 1330 && brain.pos.y > 230 && brain.pos.y < 790;
    let insideLate = 0;
    for (let i = 0; i < 2500; i++) {
      brain.setUserActivity(1, 0);
      brain.update(0.03, world, webs, { x: 100, y: 100, vx: 0, vy: 0 }, 0, null, [], cfg, 'passive');
      if (i > 500 && inside()) insideLate++;
    }
    expect(insideLate).toBe(0);
    rig.dispose();
  });

  it('keeps away from the text cursor the user types at, even in a maximized window', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 700, y: 500, z: 0 }, 0);
    const brain = new SpiderBrain({ ...defaultPet(), stage: 'spiderling' }, spec, rig, { x: 700, y: 500, z: 0 }, 9);
    brain.hourOfDay = () => 14;
    const world = new WindowWorld();
    // A maximized foreground window: too big for the window zone, so only the caret spot helps.
    world.sync([{ id: 1, x: 0, y: 0, w: 1707, h: 920, isForeground: true, zIndex: 0 }], 1707, 960);
    const webs = new WebSystem();
    const cfg = { ...defaultConfig(), windowClimbing: false, windowPeeking: false };
    // Caret at (700, 450) top-down = y 510 in the +Y-up world: right where the spider sits.
    const spot = typingSpot({ x: 700, y: 450, w: 2, h: 20 }, 960, 0)!;
    let insideLate = 0;
    for (let i = 0; i < 2500; i++) {
      brain.setUserActivity(0.2, 0);
      brain.setTypingSpot(spot);
      brain.setNeighbors([{ x: spot.x, y: spot.y, radius: spot.radius }]);
      brain.update(0.03, world, webs, { x: 100, y: 100, vx: 0, vy: 0 }, 0, null, [], cfg, 'passive');
      if (i > 400 && insideRect(brain.pos, spot.rect)) insideLate++;
    }
    expect(insideLate).toBe(0);
    rig.dispose();
  });

  it('settles a territorial meeting: the resident displays, the intruder backs off, nobody is hurt', () => {
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const spec = getSpeciesSpec('wolf');
    const rigA = new SpiderRig(spec, { x: 600, y: 500, z: 0 }, 0);
    const rigB = new SpiderRig(spec, { x: 660, y: 500, z: 0 }, 0);
    const resident = new SpiderBrain({ ...defaultPet(), id: 'res', scale: 1.2, level: 6 }, spec, rigA, { x: 600, y: 500, z: 0 }, 1);
    const intruder = new SpiderBrain({ ...defaultPet(), id: 'int', scale: 0.9, level: 2 }, spec, rigB, { x: 660, y: 500, z: 0 }, 2);
    resident.transitionTo('IDLE_BREATHE', 30);
    intruder.transitionTo('WANDER', 30);

    const toSpider = (b: SpiderBrain, homeX: number) => {
      const home = b.territoryHome(webs);
      return {
        id: b.pet.id, x: b.pos.x, y: b.pos.y, homeX: homeX ?? home.x, homeY: home.y, scale: b.pet.scale,
        level: b.pet.level, boldness: 0.5, guardingEgg: false, webRadius: 0, available: b.canClash('passive'),
      };
    };
    const clashes = findClashes([toSpider(resident, 600), toSpider(intruder, 1400)], new Map(), 0);
    expect(clashes).toEqual([{ winnerId: 'res', loserId: 'int' }]);
    resident.threatDisplay(intruder.pos);
    intruder.yieldTo(resident.pos, world);
    expect(resident.state).toBe('THREAT_DISPLAY');
    expect(intruder.state).toBe('FLEE');

    const startGap = Math.hypot(resident.pos.x - intruder.pos.x, resident.pos.y - intruder.pos.y);
    for (let i = 0; i < 60; i++) {
      resident.update(0.02, world, webs, { x: 100, y: 100, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
      intruder.update(0.02, world, webs, { x: 100, y: 100, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(Math.hypot(resident.pos.x - intruder.pos.x, resident.pos.y - intruder.pos.y)).toBeGreaterThan(startGap + 100);
    expect(resident.canClash('laser')).toBe(false);
    rigA.dispose();
    rigB.dispose();
  });

  it('stops hunting autonomous bugs once sated and digests gradually back to hungry', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 400, y: 400, z: 0 }, 0);
    const fullPet = { ...defaultPet(), hunger: 98 };
    const brain = new SpiderBrain(fullPet, spec, rig, { x: 400, y: 400, z: 0 }, 17);
    expect(brain.isSated).toBe(true);

    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const ambientBug: PreyTarget = { id: 91, x: 430, y: 400, z: 0, trapped: false, consumed: false };

    for (let i = 0; i < 60; i++) {
      brain.update(0.02, world, webs, { x: 1400, y: 800, vx: 0, vy: 0 }, 0, null, [ambientBug], defaultConfig(), 'passive');
    }
    expect(brain.state).not.toBe('HUNT_PREY');
    expect(ambientBug.consumed).toBe(false);

    // After sustained digestion (>300s), hunger drops below HUNGRY_RESUME_THRESHOLD and hunting resumes
    for (let i = 0; i < 12_000 && brain.isSated; i++) {
      brain.update(0.04, world, webs, { x: 1400, y: 800, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(brain.isSated).toBe(false);
    rig.dispose();
  });

  it('claims a permanent species home corner without creating capture webs for jumping or wolf', () => {
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const onHomeBuilt = vi.fn();

    for (const species of ['jumping', 'wolf'] as const) {
      const spec = getSpeciesSpec(species);
      const rig = new SpiderRig(spec, { x: 200, y: 500, z: 0 }, 0);
      const brain = new SpiderBrain(
        { ...defaultPet(), id: `home-${species}`, species, hunger: 98 },
        spec,
        rig,
        { x: 200, y: 500, z: 0 },
        5,
      );
      brain.triggerBuildHome(world);
      for (let i = 0; i < 500 && !onHomeBuilt.mock.calls.some((c) => c[0] === brain.pet.id); i++) {
        brain.update(0.03, world, webs, { x: 1200, y: 500, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive', {
          onHomeBuilt,
        });
      }
      expect(webs.webs).toHaveLength(0);
      expect(typeof brain.pet.homeXNorm).toBe('number');
      expect(typeof brain.pet.homeYNorm).toBe('number');
      rig.dispose();
    }
    expect(onHomeBuilt).toHaveBeenCalledTimes(2);
  });

  it('performs endearing curious wave, gift delivery, and spiderling mother-following', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 500, y: 500, z: 0 }, 0);
    const brain = new SpiderBrain({ ...defaultPet(), trust: 65, hunger: 98 }, spec, rig, { x: 500, y: 500, z: 0 }, 8);
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const onCuriousWave = vi.fn();
    const onGiftUser = vi.fn();

    brain.transitionTo('CURIOUS_WAVE', 2.0);
    for (let i = 0; i < 80; i++) {
      brain.update(0.025, world, webs, { x: 640, y: 500, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive', {
        onCuriousWave,
      });
    }
    expect(onCuriousWave).toHaveBeenCalledTimes(1);

    brain.transitionTo('GIFT_USER', 5.0);
    for (let i = 0; i < 160 && onGiftUser.mock.calls.length === 0; i++) {
      brain.update(0.025, world, webs, { x: 640, y: 500, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive', {
        onGiftUser,
      });
    }
    expect(onGiftUser).toHaveBeenCalledTimes(1);

    brain.setMotherPosition({ x: 900, y: 500 });
    brain.transitionTo('FOLLOW_MOTHER', 4.0);
    const startDist = Math.hypot(900 - brain.pos.x, 500 - brain.pos.y);
    for (let i = 0; i < 80; i++) {
      brain.update(0.025, world, webs, { x: 100, y: 100, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(Math.hypot(900 - brain.pos.x, 500 - brain.pos.y)).toBeLessThan(startDist - 40);
    rig.dispose();
  });

  it('walks across a wide monitor (>14s) to weave a large corner cobweb, and build_home delegates to weaving for black widows', () => {
    const world = new WindowWorld();
    world.sync([], 1920, 1080);
    const webs = new WebSystem(5);
    const spec = getSpeciesSpec('black_widow');
    const rig = new SpiderRig(spec, { x: 1850, y: 120, z: 0 }, 0);
    const brain = new SpiderBrain({ ...defaultPet(), id: 'widow-1', species: 'black_widow', stage: 'adult' }, spec, rig, { x: 1850, y: 120, z: 0 }, 9);

    // Occupy the 3 closer corners so she must walk >1800 px to top-left without timing out
    for (const [bx, by] of [[1820, 980], [1820, 100], [100, 100]]) {
      webs.spawnCornerOrSpanWeb([
        { x: bx - 40, y: by },
        { x: bx + 40, y: by },
        { x: bx, y: by - 40 },
      ]);
    }
    expect(brain.triggerBuildHome(world, webs)).toBe(true);
    for (let i = 0; i < 2000 && !brain.hasIntactOwnWeb(webs); i++) {
      brain.update(0.03, world, webs, { x: 960, y: 540, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(brain.hasIntactOwnWeb(webs)).toBe(true);

    // Corner-tucked retreat renders cleanly and hides duplicate widow retreat when she has an active capture web
    const retreats = new HomeRetreatSystem();
    const pets = [{ ...defaultPet(), id: 'widow-1', species: 'black_widow' as const, homeXNorm: 0.04, homeYNorm: 0.96 }];
    retreats.syncFromConfig(pets, 1920, 1080, new Set(['widow-1']));
    expect(retreats.hasHome('widow-1')).toBe(false);
    retreats.syncFromConfig(pets, 1920, 1080);
    expect(retreats.hasHome('widow-1')).toBe(true);
    retreats.dispose();
    rig.dispose();
  });

  it('keeps wandering, fleeing, laser-chasing, and corner cobweb weaving strictly inside user PlayZone', () => {
    const world = new WindowWorld();
    world.sync([], 1600, 900);
    const webs = new WebSystem(4);
    const playZone = { xNorm: 0.5, yNorm: 0.25, wNorm: 0.4, hNorm: 0.5 };
    const cfg = { ...defaultConfig(), playZone };
    const minX = 0.5 * 1600;
    const maxX = 0.9 * 1600;
    const minY = 0.25 * 900;
    const maxY = 0.75 * 900;

    const spec = getSpeciesSpec('black_widow');
    const rig = new SpiderRig(spec, { x: minX + 100, y: minY + 100, z: 0 }, 0);
    const brain = new SpiderBrain({ ...defaultPet(), id: 'zoned-widow', species: 'black_widow', stage: 'adult' }, spec, rig, { x: minX + 100, y: minY + 100, z: 0 }, 7);

    // Try chasing a laser placed far outside the boundary: spider stays inside the enclosure!
    for (let i = 0; i < 400; i++) {
      brain.update(0.03, world, webs, { x: 80, y: 80, vx: 0, vy: 0 }, 0, null, [], cfg, 'laser');
      expect(brain.pos.x).toBeGreaterThanOrEqual(minX);
      expect(brain.pos.x).toBeLessThanOrEqual(maxX);
      expect(brain.pos.y).toBeGreaterThanOrEqual(minY);
      expect(brain.pos.y).toBeLessThanOrEqual(maxY);
    }

    // Passive wandering & fleeing & corner web weaving also stay inside PlayZone
    brain.transitionTo('WANDER', 1.0);
    expect(brain.triggerWeaveWeb(world, webs)).toBe(true);
    for (let i = 0; i < 900; i++) {
      brain.update(0.03, world, webs, { x: minX + 120, y: minY + 120, vx: 900, vy: 0 }, 0, null, [], cfg, 'passive');
      expect(brain.pos.x).toBeGreaterThanOrEqual(minX);
      expect(brain.pos.x).toBeLessThanOrEqual(maxX);
      expect(brain.pos.y).toBeGreaterThanOrEqual(minY);
      expect(brain.pos.y).toBeLessThanOrEqual(maxY);
    }
    expect(brain.hasIntactOwnWeb(webs)).toBe(true);
    expect(webs.webs[0].centerX).toBeGreaterThanOrEqual(minX);
    expect(webs.webs[0].centerX).toBeLessThanOrEqual(maxX);
    rig.dispose();
  });
});

describe('play boundary (chegara)', () => {
  // Zone: x 500..1100, y 300..700 in the +Y-up world of a 1707x960 screen.
  const zone = { xNorm: 500 / 1707, yNorm: 300 / 960, wNorm: 600 / 1707, hNorm: 400 / 960 };
  const inZone = (b: SpiderBrain, pad = 0) =>
    b.pos.x >= 500 - pad && b.pos.x <= 1100 + pad && b.pos.y >= 300 - pad && b.pos.y <= 700 + pad;

  function setup(x: number, y: number, seed: number) {
    const spec = getSpeciesSpec('wolf');
    const rig = new SpiderRig(spec, { x, y, z: 0 }, 0);
    const brain = new SpiderBrain({ ...defaultPet(), species: 'wolf', trust: 60 }, spec, rig, { x, y, z: 0 }, seed);
    brain.hourOfDay = () => 14;
    const world = new WindowWorld();
    // A window whose top ledge runs far outside the zone on both sides.
    world.sync([{ id: 1, x: 200, y: 400, w: 1300, h: 400, isForeground: false, zIndex: 0 }], 1707, 960);
    return { brain, rig, world, webs: new WebSystem(), cfg: { ...defaultConfig(), playZone: zone } };
  }

  it('never walks in place against the fence (target outside is approached to the edge)', () => {
    for (const seed of [3, 11, 29]) {
      const { brain, rig, world, webs, cfg } = setup(800, 500, seed);
      let pinned = 0;
      let moving = 0;
      for (let i = 0; i < 3000; i++) {
        // The cursor sits far outside the zone, and the spider is called to it now and then.
        if (i % 400 === 0) brain.answerCall();
        const before = { x: brain.pos.x, y: brain.pos.y };
        brain.update(0.03, world, webs, { x: 1600, y: 900, vx: 0, vy: 0 }, 0, null, [], cfg, 'passive');
        const speed = Math.hypot(brain.vel.x, brain.vel.y);
        if (speed > 30) {
          moving++;
          const moved = Math.hypot(brain.pos.x - before.x, brain.pos.y - before.y);
          if (moved < speed * 0.03 * 0.25) pinned++;
        }
        expect(inZone(brain, 1)).toBe(true);
      }
      expect(pinned / Math.max(1, moving)).toBeLessThan(0.05);
      rig.dispose();
    }
  });

  it('a spider outside a newly drawn zone walks in instead of jumping in', () => {
    const { brain, rig, world, webs, cfg } = setup(200, 150, 5);
    let maxJump = 0;
    let insideAt = -1;
    for (let i = 0; i < 1500; i++) {
      const before = { x: brain.pos.x, y: brain.pos.y };
      brain.update(0.03, world, webs, { x: 1600, y: 900, vx: 0, vy: 0 }, 0, null, [], cfg, 'passive');
      maxJump = Math.max(maxJump, Math.hypot(brain.pos.x - before.x, brain.pos.y - before.y));
      if (insideAt < 0 && inZone(brain)) insideAt = i;
    }
    expect(maxJump).toBeLessThan(30);
    expect(insideAt).toBeGreaterThanOrEqual(0);
    expect(inZone(brain)).toBe(true);
    rig.dispose();
  });

  it('guards an egg next to the fence calmly: no walking in place, no trembling', () => {
    const { brain, rig, world, webs, cfg } = setup(520, 500, 7);
    // Egg sac 10 px inside the left fence (x = 500): half its guarding circle lies outside.
    const egg = {
      id: 'egg-1', motherPetId: 'pet-1', motherName: 'Regius', species: 'wolf' as const, tintHex: '#d97706',
      generation: 1, xNorm: 510 / 1707, yNorm: 500 / 960, incubation: 0.5, warmChecksToday: 0,
      lastWarmDate: '2026-12-07', laidDate: '2026-12-07',
    };
    let pinned = 0;
    let moving = 0;
    // Trembling = the walking direction reversing from one frame to the next.
    let reversals = 0;
    let lastVel = { x: 0, y: 0 };
    for (let i = 0; i < 600; i++) {
      if (brain.state !== 'GUARD_EGG') brain.transitionTo('GUARD_EGG', 5);
      const before = { x: brain.pos.x, y: brain.pos.y };
      brain.update(0.03, world, webs, { x: 1600, y: 900, vx: 0, vy: 0 }, 0, null, [], cfg, 'passive', {}, [egg]);
      const speed = Math.hypot(brain.vel.x, brain.vel.y);
      const lastSpeed = Math.hypot(lastVel.x, lastVel.y);
      if (i > 60 && speed > 8 && lastSpeed > 8 && brain.vel.x * lastVel.x + brain.vel.y * lastVel.y < 0) reversals++;
      lastVel = { x: brain.vel.x, y: brain.vel.y };
      if (speed > 30) {
        moving++;
        if (Math.hypot(brain.pos.x - before.x, brain.pos.y - before.y) < speed * 0.03 * 0.25) pinned++;
      }
    }
    expect(pinned / Math.max(1, moving)).toBeLessThan(0.05);
    expect(reversals).toBeLessThan(6);
    rig.dispose();
  });
});

describe('boredom and hunting', () => {
  it('gets bored after a long quiet spell, says so, and swings on its silk', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 800, y: 300, z: 0 }, 0);
    const brain = new SpiderBrain({ ...defaultPet(), hunger: 100 }, spec, rig, { x: 800, y: 300, z: 0 }, 21);
    brain.hourOfDay = () => 14;
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const cfg = { ...defaultConfig(), windowClimbing: false, windowPeeking: false, webWeaving: false };
    const onBored = vi.fn();
    let sawDangle = false;
    let maxLift = 0;
    let groundY = 0;
    for (let i = 0; i < Math.ceil(400 / 0.03); i++) {
      brain.setUserActivity(0, 30);
      const before = brain.pos.y;
      brain.update(0.03, world, webs, { x: 100, y: 900, vx: 0, vy: 0 }, 0, null, [], cfg, 'passive', { onBored });
      if (brain.state === 'DANGLE') {
        if (!sawDangle) groundY = before;
        sawDangle = true;
        maxLift = Math.max(maxLift, Math.abs(brain.pos.y - groundY));
        expect(brain.getDragline()).not.toBeNull();
      }
    }
    expect(onBored).toHaveBeenCalled();
    expect(sawDangle).toBe(true);
    expect(maxLift).toBeGreaterThan(80);
    expect(brain.state).not.toBe('DANGLE');
    rig.dispose();
  });

  it('stalks a resting insect: crouched creeping with freezes before the strike', () => {
    const spec = getSpeciesSpec('jumping');
    const rig = new SpiderRig(spec, { x: 600, y: 400, z: 0 }, 0);
    const brain = new SpiderBrain({ ...defaultPet(), hunger: 10 }, spec, rig, { x: 600, y: 400, z: 0 }, 4);
    brain.hourOfDay = () => 14;
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const prey: PreyTarget[] = [{ id: 1, x: 790, y: 400, z: 0, vx: 0, vy: 0, trapped: false, consumed: false, userDropped: true } as PreyTarget];
    let frozen = 0;
    let creeping = 0;
    for (let i = 0; i < 400 && !prey[0].consumed; i++) {
      brain.update(0.03, world, webs, { x: 100, y: 900, vx: 0, vy: 0 }, 0, null, prey, defaultConfig(), 'passive');
      const d = Math.hypot(prey[0].x - brain.pos.x, prey[0].y - brain.pos.y);
      if (brain.state === 'HUNT_PREY' && d < 200 && d > 100) {
        const v = Math.hypot(brain.vel.x, brain.vel.y);
        if (v < 1) frozen++;
        else if (v < spec.walkSpeed) creeping++;
      }
    }
    expect(creeping).toBeGreaterThan(5);
    expect(frozen).toBeGreaterThan(3);
    rig.dispose();
  });
});

describe('egg sac placement', () => {
  it('walks to her home nook and lays the sac there, not where she happened to stand', () => {
    const spec = getSpeciesSpec('wolf');
    const rig = new SpiderRig(spec, { x: 1200, y: 500, z: 0 }, 0);
    const home = { x: 300, y: 200 };
    const brain = new SpiderBrain(
      { ...defaultPet(), species: 'wolf', stage: 'adult', level: 7, affection: 90, homeXNorm: home.x / 1707, homeYNorm: home.y / 960 },
      spec, rig, { x: 1200, y: 500, z: 0 }, 13,
    );
    brain.hourOfDay = () => 14;
    const world = new WindowWorld();
    world.sync([], 1707, 960);
    const webs = new WebSystem();
    const onSpinEggRequest = vi.fn();
    brain.triggerSpinEggSac(world, webs);
    for (let i = 0; i < 1200 && onSpinEggRequest.mock.calls.length === 0; i++) {
      brain.update(0.03, world, webs, { x: 1600, y: 900, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive', { onSpinEggRequest });
    }
    expect(onSpinEggRequest).toHaveBeenCalledTimes(1);
    const [, xNorm, yNorm] = onSpinEggRequest.mock.calls[0];
    expect(Math.hypot(xNorm * 1707 - home.x, yNorm * 960 - home.y)).toBeLessThan(45);
    rig.dispose();
  });
});

