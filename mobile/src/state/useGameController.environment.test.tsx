// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GameSessionSnapshot, ShellToWorldMessage } from '../bridge/messages';
import { buildManualMealDraft } from '../meals/foodCatalog';
import { NEUTRAL_ATTRIBUTES } from '../meals/mealModel';
import {
  FaultInjectingAsyncStorage,
  MockAppStateController,
  mountMobileElement,
} from '../__tests__/helpers/mobileTestHarness';
import {
  buildReactNativeMockModule,
  buildSvgMockModule,
} from '../__tests__/helpers/rnComponentMocks';

const storage = new FaultInjectingAsyncStorage();
const appState = new MockAppStateController();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) => storage.setItem(key, value),
    removeItem: (key: string) => storage.removeItem(key),
  },
}));

vi.mock('react-native', () => buildReactNativeMockModule(appState));
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', null, children),
  useSafeAreaInsets: () => ({ top: 54, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('react-native-svg', () => buildSvgMockModule());

const {
  coerceShellSave,
  createEmptyShellSave,
  flushAutosaveQueue,
  loadShellSave,
  pickNewEnvironmentSeed,
  resetAutosaveStateForTests,
  SAVE_KEY,
} = await import('../persistence/autosave');
const { DEFAULT_WORLD_SEED } = await import('../persistence/types');
const { ENVIRONMENT_REFRESH_INTERVAL_MS, useGameController } = await import('./useGameController');

type Controller = ReturnType<typeof useGameController>;
type LoadMessage = Extract<ShellToWorldMessage, { type: 'shell:load' }>;
type ResetMessage = Extract<ShellToWorldMessage, { type: 'shell:reset' }>;

const NOW = new Date('2026-12-06T10:00:00Z').getTime();

function worldSession(seed: number, simTime = 120): GameSessionSnapshot {
  return {
    worldSeed: seed,
    simTime,
    lastSimulatedAtMs: Date.now(),
    attributes: { ...NEUTRAL_ATTRIBUTES },
    state: {
      entities: [{ id: 'rabbit-1', speciesId: 'rabbit' }],
      populations: [{ speciesId: 'rabbit', count: 9 }],
      landCover: {
        forestArea: 0.3, treeArea: 0.26, waterArea: 0.2, dirtArea: 0.14, lavaArea: 0.04, flowerArea: 0.1,
      },
      terrain: { generatorVersion: 2, marker: `terrain-of-${seed}` },
    },
    version: 1,
  } as unknown as GameSessionSnapshot;
}

async function mountController() {
  const posted: ShellToWorldMessage[] = [];
  const bridgeRef = { current: { post: (msg: ShellToWorldMessage) => posted.push(msg) } };
  let latest: Controller | null = null;
  function Probe() {
    latest = useGameController({ bridgeRef: bridgeRef as never });
    return null;
  }
  const harness = await mountMobileElement(React.createElement(Probe));
  await act(async () => {
    await Promise.resolve();
  });
  const ctrl = () => latest!;
  const loads = () => posted.filter((m): m is LoadMessage => m.type === 'shell:load');
  const resets = () => posted.filter((m): m is ResetMessage => m.type === 'shell:reset');
  return { harness, ctrl, posted, loads, resets };
}

async function enterPlay(ctrl: () => Controller) {
  await act(async () => {
    ctrl().onWorldMessage({ type: 'world:ready' });
    ctrl().startPlay();
    ctrl().finishTour();
  });
}

async function autosaveFromWorld(ctrl: () => Controller, session: GameSessionSnapshot) {
  await act(async () => {
    ctrl().onWorldMessage({ type: 'world:autosave', session });
  });
  await flushAutosaveQueue();
}

describe('useGameController: one environment per game instance', () => {
  beforeEach(() => {
    storage.reset();
    appState.reset();
    resetAutosaveStateForTests();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(async () => {
    await flushAutosaveQueue();
    vi.useRealTimers();
  });

  it('starts the first instance on one seed, persists it, and reopens on the same world after a cold restart', async () => {
    const first = await mountController();
    await enterPlay(first.ctrl);

    // Every load names the environment; a new world is built once, already on its target.
    expect(first.resets()).toHaveLength(0);
    for (const load of first.loads()) expect(load.environment).toEqual({ seed: DEFAULT_WORLD_SEED });
    const playLoad = first.loads()[first.loads().length - 1]!;
    expect(playLoad.session).toBeNull();
    expect(playLoad.attributes).toEqual(NEUTRAL_ATTRIBUTES);

    await autosaveFromWorld(first.ctrl, worldSession(DEFAULT_WORLD_SEED, 300));
    const onDisk = await loadShellSave();
    expect(onDisk?.environment.seed).toBe(DEFAULT_WORLD_SEED);
    expect(onDisk?.session?.worldSeed).toBe(DEFAULT_WORLD_SEED);
    const createdAt = onDisk!.environment.createdAt;
    await first.harness.unmount();

    // Cold restart, three days later: same storage, a new process.
    resetAutosaveStateForTests();
    vi.setSystemTime(NOW + 3 * 86_400_000);
    const second = await mountController();
    await enterPlay(second.ctrl);
    expect(second.resets()).toHaveLength(0);
    for (const load of second.loads()) expect(load.environment).toEqual({ seed: DEFAULT_WORLD_SEED });
    const reopened = second.loads()[second.loads().length - 1]!;
    expect(reopened.session?.worldSeed).toBe(DEFAULT_WORLD_SEED);
    // The saved world, terrain included, is handed back untouched.
    expect((reopened.session?.state as { terrain?: unknown }).terrain).toEqual({
      generatorVersion: 2,
      marker: `terrain-of-${DEFAULT_WORLD_SEED}`,
    });
    await flushAutosaveQueue();
    expect((await loadShellSave())?.environment).toEqual({ seed: DEFAULT_WORLD_SEED, createdAt });
    await second.harness.unmount();
  });

  it('never resets or reseeds on background, foreground, the ten-minute refresh, a meal or a health sync', async () => {
    const { harness, ctrl, posted, loads, resets } = await mountController();
    await enterPlay(ctrl);
    await autosaveFromWorld(ctrl, worldSession(DEFAULT_WORLD_SEED));
    const loadsAtStart = loads().length;
    posted.length = 0;

    await act(async () => {
      appState.emit('background');
      appState.emit('active');
      ctrl().logMeal(buildManualMealDraft({ pickedFoodIds: ['steak'] })!);
      vi.advanceTimersByTime(ENVIRONMENT_REFRESH_INTERVAL_MS * 3);
      appState.emit('inactive');
      appState.emit('active');
    });
    await act(async () => {
      // What a synced workout does once the health adapter has answered.
      ctrl().applyHealthBoost({ ...NEUTRAL_ATTRIBUTES, recovery: 0.95, energy: 0.9 });
    });
    await act(async () => {
      vi.advanceTimersByTime(ENVIRONMENT_REFRESH_INTERVAL_MS);
    });

    expect(resets()).toHaveLength(0);
    expect(loads()).toHaveLength(0);
    expect(loadsAtStart).toBeGreaterThan(0);
    // The world is only ever eased toward a target; nothing here may rebuild it.
    const attributeMessages = posted.filter((m) => m.type === 'shell:setAttributes');
    expect(attributeMessages.length).toBeGreaterThan(0);
    for (const m of attributeMessages) {
      expect((m as { immediate?: boolean }).immediate).toBeUndefined();
    }
    await flushAutosaveQueue();
    expect((await loadShellSave())?.environment.seed).toBe(DEFAULT_WORLD_SEED);
    await harness.unmount();
  });

  it('draws a new seed exactly once on reset, saves it at once, and keeps it on later launches', async () => {
    const first = await mountController();
    await enterPlay(first.ctrl);
    await autosaveFromWorld(first.ctrl, worldSession(DEFAULT_WORLD_SEED));
    await act(async () => {
      first.ctrl().logMeal(buildManualMealDraft({ pickedFoodIds: ['steak'] })!);
    });
    // The meal left a row in the event history, which belongs to the instance being left.
    expect(first.ctrl().eventLog.events.length).toBeGreaterThan(0);
    first.posted.length = 0;

    await act(async () => {
      await first.ctrl().resetWorld();
    });
    expect(first.posted.map((m) => m.type)).toEqual(['shell:mode', 'shell:reset', 'shell:setAttributes']);
    const reset = first.resets()[0]!;
    const newSeed = reset.seed!;
    expect(Number.isInteger(newSeed)).toBe(true);
    expect(newSeed).not.toBe(DEFAULT_WORLD_SEED);
    expect(reset.attributes).toEqual(NEUTRAL_ATTRIBUTES);
    expect(first.ctrl().meals).toEqual([]);
    expect(first.ctrl().legacyBaseline).toBeNull();
    expect(first.ctrl().eventLog.events).toEqual([]);

    // The new environment is on disk before the world has sent a single autosave,
    // with the meal history, the legacy baseline and the event history all cleared.
    await flushAutosaveQueue();
    let onDisk = await loadShellSave();
    expect(onDisk?.environment.seed).toBe(newSeed);
    expect(onDisk?.session).toBeNull();
    expect(onDisk?.meals).toEqual([]);
    expect(onDisk?.legacyBaseline).toBeNull();
    expect(onDisk?.eventLog.events).toEqual([]);

    // A late autosave from the world that was just left is not saved over the new instance.
    await autosaveFromWorld(first.ctrl, worldSession(DEFAULT_WORLD_SEED, 999));
    expect((await loadShellSave())?.session).toBeNull();
    // Neither is a world on some seed the shell never asked for.
    await autosaveFromWorld(first.ctrl, worldSession(newSeed + 5, 50));
    expect((await loadShellSave())?.session).toBeNull();
    await autosaveFromWorld(first.ctrl, worldSession(newSeed, 40));
    onDisk = await loadShellSave();
    expect(onDisk?.session?.worldSeed).toBe(newSeed);
    expect(onDisk?.environment.seed).toBe(newSeed);

    // More play, background and refreshes: still exactly one reset.
    await act(async () => {
      appState.emit('background');
      appState.emit('active');
      vi.advanceTimersByTime(ENVIRONMENT_REFRESH_INTERVAL_MS * 2);
    });
    expect(first.resets()).toHaveLength(1);
    await first.harness.unmount();

    resetAutosaveStateForTests();
    const second = await mountController();
    await enterPlay(second.ctrl);
    expect(second.resets()).toHaveLength(0);
    for (const load of second.loads()) expect(load.environment).toEqual({ seed: newSeed });
    expect(second.loads()[second.loads().length - 1]!.session?.worldSeed).toBe(newSeed);
    await second.harness.unmount();
  });

  it('rebuilds a lost world on the instance seed instead of a fresh one', async () => {
    // Reset happened, then the app was killed before the world's first autosave.
    storage.data.set(
      SAVE_KEY,
      JSON.stringify({
        ...createEmptyShellSave(NOW),
        onboardingComplete: true,
        environment: { seed: 4242, createdAt: NOW - 1000 },
        session: null,
      }),
    );
    const { harness, ctrl, loads, resets } = await mountController();
    await enterPlay(ctrl);
    expect(resets()).toHaveLength(0);
    expect(loads().length).toBeGreaterThan(0);
    for (const load of loads()) {
      expect(load.session).toBeNull();
      expect(load.environment).toEqual({ seed: 4242 });
    }
    await harness.unmount();
  });
});

describe('shell save: environment across saved-state versions', () => {
  it('derives the environment from the saved world for every older save shape, and never draws a seed', () => {
    const session = worldSession(77);
    const shapes: Record<string, unknown> = {
      'version 1 with diet sliders': {
        version: 1, onboardingComplete: true, tourStep: 3, savedAt: NOW,
        diet: { plants: 0.4, meat: 0.2, dairy: 0.15, seafood: 0.1, processed: 0.15 },
        session,
      },
      'version 2': { version: 2, onboardingComplete: true, tourStep: 3, savedAt: NOW, session },
      'version 3 before the environment record': {
        version: 3, onboardingComplete: true, tourStep: 3, savedAt: NOW, meals: [], legacyBaseline: null, session,
      },
      'bare world snapshot': session,
      'version 3 with a stale record': {
        version: 3, onboardingComplete: true, tourStep: 3, savedAt: NOW, meals: [], legacyBaseline: null, session,
        environment: { seed: 5, createdAt: NOW - 10 },
      },
    };
    for (const [name, raw] of Object.entries(shapes)) {
      const save = coerceShellSave(JSON.parse(JSON.stringify(raw)), NOW);
      expect(save, name).not.toBeNull();
      expect(save!.environment.seed, name).toBe(77);
      expect(save!.session?.worldSeed, name).toBe(77);
      // Coercing what was just written changes nothing: the record is stable on disk.
      const again = coerceShellSave(JSON.parse(JSON.stringify(save)), NOW + 5000);
      expect(again!.environment, name).toEqual(save!.environment);
    }

    // No world yet: the recorded seed stands, and without one the first-launch seed does.
    expect(
      coerceShellSave({ version: 3, onboardingComplete: false, meals: [], environment: { seed: 91 } }, NOW)!
        .environment.seed,
    ).toBe(91);
    expect(coerceShellSave({ version: 3, onboardingComplete: false, meals: [] }, NOW)!.environment.seed).toBe(
      DEFAULT_WORLD_SEED,
    );
    expect(createEmptyShellSave(NOW).environment).toEqual({ seed: DEFAULT_WORLD_SEED, createdAt: NOW });
  });

  it('dates a world from when it began, not from when an older save was first loaded', () => {
    // Benny's save: last ticked 7 Dec with 719,600 s of world time behind it, first loaded
    // on the new build 2.26 days later.
    const lastSimulatedAtMs = 1_796_631_776_100;
    const simTime = 719_600.661;
    const loadedAt = 1_796_827_258_523;
    const began = Math.round(lastSimulatedAtMs - simTime * 1000);
    const session = { ...worldSession(20261128, simTime), lastSimulatedAtMs };
    const older = {
      version: 3, onboardingComplete: true, tourStep: 3, savedAt: lastSimulatedAtMs,
      meals: [], legacyBaseline: null, session,
    };

    // A save from before the record existed gets the world's own start, about 29 Nov.
    const migrated = coerceShellSave(JSON.parse(JSON.stringify(older)), loadedAt)!;
    expect(migrated.environment).toEqual({ seed: 20261128, createdAt: began });
    expect(new Date(began).toISOString().slice(0, 10)).toBe('2026-11-29');

    // A save that was already migrated the old way carries the load time. It is moved back,
    // once, and then stays put however much longer the world runs.
    const playedUntil = loadedAt + 558_000;
    const played = {
      ...session,
      simTime: simTime + (playedUntil - lastSimulatedAtMs) / 1000,
      lastSimulatedAtMs: playedUntil,
    };
    const affected = { ...older, session: played, environment: { seed: 20261128, createdAt: loadedAt } };
    const repaired = coerceShellSave(JSON.parse(JSON.stringify(affected)), loadedAt + 600_000)!;
    expect(Math.abs(repaired.environment.createdAt - began)).toBeLessThan(1000);
    const later = {
      ...repaired,
      session: { ...played, simTime: played.simTime + 86_400.4, lastSimulatedAtMs: played.lastSimulatedAtMs + 86_400_000 },
    };
    expect(coerceShellSave(JSON.parse(JSON.stringify(later)), loadedAt + 90_000_000)!.environment).toEqual(
      repaired.environment,
    );

    // A world started by a reset keeps the moment of the reset.
    const fresh = {
      ...older,
      session: { ...worldSession(77, 40), lastSimulatedAtMs: loadedAt + 41_000 },
      environment: { seed: 77, createdAt: loadedAt },
    };
    expect(coerceShellSave(JSON.parse(JSON.stringify(fresh)), loadedAt + 50_000)!.environment).toEqual({
      seed: 77,
      createdAt: loadedAt,
    });
  });

  it('always picks a reset seed different from the one being left', () => {
    expect(pickNewEnvironmentSeed(DEFAULT_WORLD_SEED, () => 0.25)).toBe(Math.floor(0.25 * 0xffff_ffff));
    const collide = DEFAULT_WORLD_SEED / 0xffff_ffff;
    expect(pickNewEnvironmentSeed(DEFAULT_WORLD_SEED, () => collide)).not.toBe(DEFAULT_WORLD_SEED);
    expect(pickNewEnvironmentSeed(3, () => Number.NaN)).not.toBe(3);
    for (let i = 0; i < 200; i += 1) {
      const seed = pickNewEnvironmentSeed(12345);
      expect(seed).not.toBe(12345);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThanOrEqual(0xffff_ffff);
    }
  });
});
