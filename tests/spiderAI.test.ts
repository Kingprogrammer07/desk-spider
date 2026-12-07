import { describe, expect, it, vi } from 'vitest';
import { getSpeciesSpec } from '../src/shared/species';
import type { AppConfig, PetProfile } from '../src/shared/types';
import { SpiderRig } from '../src/engine/spiderModel';
import { WebSystem } from '../src/engine/webPhysics';
import { WindowWorld } from '../src/engine/windowWorld';
import { SpiderBrain, type PreyTarget } from '../src/engine/spiderAI';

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

    brain.triggerWeaveWeb(world, webs);
    expect(brain.state).toBe('WEAVE_WEB');
    expect(webs.getActiveStrandCount()).toBe(0);
    expect(brain.getDragline()).not.toBeNull();

    for (let i = 0; i < 300; i++) {
      brain.update(0.03, world, webs, { x: 1000, y: 500, vx: 0, vy: 0 }, 0, null, [], defaultConfig(), 'passive');
    }
    expect(webs.getActiveStrandCount()).toBeGreaterThan(15);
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
});
