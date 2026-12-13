import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
let failReads = false;

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => {
      if (failReads) throw new Error('EACCES: Sandbox read permission denied');
      return store.get(key) ?? null;
    },
    setItem: async (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: async (key: string) => {
      store.delete(key);
    },
  },
}));

const {
  clearSession,
  clearShellSave,
  createEmptyShellSave,
  flushAutosaveQueue,
  loadSession,
  loadShellSave,
  readShellSave,
  resetAutosaveStateForTests,
  saveSession,
  saveShellSave,
} = await import('./autosave');

const sampleSession = {
  worldSeed: 42,
  simTime: 12.5,
  attributes: {
    landIntensity: 0.2,
    waterDemand: 0.3,
    trophicPressure: 0.4,
    pollution: 0.1,
    recovery: 0.5,
    energy: 0.6,
  },
  state: {
    populations: [{ speciesId: 'rabbit', count: 10, hunger: 0.2 }],
    landCover: {
      forestArea: 0.3,
      treeArea: 0.25,
      waterArea: 0.2,
      dirtArea: 0.15,
      lavaArea: 0.05,
      flowerArea: 0.05,
    },
  },
  samples: [],
  version: 1 as const,
};

const { buildManualMealDraft } = await import('../meals/foodCatalog');
const { createMealRecord, deriveEnvironmentAttributes, NEUTRAL_ATTRIBUTES } = await import(
  '../meals/mealModel'
);

describe('single-slot autosave', () => {
  beforeEach(() => {
    store.clear();
    resetAutosaveStateForTests();
  });

  it('round-trips one serializeSession-shaped blob', async () => {
    await saveSession(sampleSession);
    await expect(loadSession()).resolves.toEqual(sampleSession);
  });

  it('clears the only slot', async () => {
    await saveSession(sampleSession);
    await clearSession();
    await expect(loadSession()).resolves.toBeNull();
  });

  it('persists full shell save envelope', async () => {
    const save = createEmptyShellSave();
    save.onboardingComplete = true;
    save.settings.reduceMotion = true;
    save.meals = [
      createMealRecord(buildManualMealDraft({ text: 'lentil soup' })!, Date.now() - 60_000),
      createMealRecord(buildManualMealDraft({ pickedFoodIds: ['sushi'] })!, Date.now() - 1_000),
    ];
    await saveShellSave(save);
    const loaded = await loadShellSave();
    expect(loaded?.version).toBe(3);
    expect(loaded?.onboardingComplete).toBe(true);
    expect(loaded?.settings.reduceMotion).toBe(true);
    // Disk rounds floats to 5 decimals; everything else round-trips exactly.
    expect(loaded?.meals.map(({ attrs: _attrs, ...rest }) => rest)).toEqual(
      save.meals.map(({ attrs: _attrs, ...rest }) => rest),
    );
    loaded?.meals.forEach((meal, index) => {
      for (const [key, value] of Object.entries(save.meals[index]!.attrs)) {
        expect(meal.attrs[key as keyof typeof meal.attrs]).toBeCloseTo(value, 5);
      }
    });
    expect(loaded?.legacyBaseline).toBeNull();
    expect(JSON.parse(store.get('ecobite:single-autosave')!)).not.toHaveProperty('diet');
  });

  it('migrates a slider-era save: keeps the world, starts an empty history, never crashes', async () => {
    const sliderDiet = { plants: 0.08, meat: 0.5, dairy: 0.2, seafood: 0.05, processed: 0.17 };
    const worldTarget = {
      landIntensity: 0.66,
      waterDemand: 0.52,
      trophicPressure: 0.47,
      pollution: 0.33,
      recovery: 0.19,
      energy: 0.58,
    };
    const now = Date.now();
    store.set(
      'ecobite:single-autosave',
      JSON.stringify({
        version: 1,
        onboardingComplete: true,
        tourStep: 3,
        savedAt: now - 3_600_000,
        settings: { audioEnabled: false, reduceMotion: true },
        diet: sliderDiet,
        session: { ...sampleSession, attributes: worldTarget },
      }),
    );

    const loaded = await loadShellSave(now);
    expect(loaded?.version).toBe(3);
    expect(loaded?.meals).toEqual([]);
    expect(loaded?.session?.worldSeed).toBe(42);
    expect(loaded?.session?.state.populations).toEqual(sampleSession.state.populations);
    expect(loaded?.settings).toEqual({ audioEnabled: false, reduceMotion: true });
    // The world the player had is the starting point: nothing moves on upgrade day.
    expect(loaded?.legacyBaseline).toEqual({ attributes: worldTarget, migratedAt: now });
    expect(deriveEnvironmentAttributes(loaded!.meals, now, loaded!.legacyBaseline)).toEqual(
      worldTarget,
    );

    // The migrated envelope is written on the next save even if nothing else changed.
    const result = await saveShellSave(loaded!);
    expect(result).toEqual({ ok: true });
    const onDisk = JSON.parse(store.get('ecobite:single-autosave')!);
    expect(onDisk.version).toBe(3);
    expect(onDisk.meals).toEqual([]);
    expect(onDisk).not.toHaveProperty('diet');

    // Loading the migrated save keeps the original migration time, so the fade does not restart.
    const again = await loadShellSave(now + 86_400_000);
    expect(again?.legacyBaseline?.migratedAt).toBe(now);
  });

  it('migrates slider shares when no world was saved, and carries nothing for the default diet', async () => {
    const now = Date.now();
    store.set(
      'ecobite:single-autosave',
      JSON.stringify({
        version: 1,
        onboardingComplete: true,
        diet: { plants: 0.6, meat: 0.07, dairy: 0.1, seafood: 0.08, processed: 0.15 },
        session: null,
      }),
    );
    const plantForward = await loadShellSave(now);
    expect(plantForward?.legacyBaseline?.attributes.recovery).toBeGreaterThan(
      NEUTRAL_ATTRIBUTES.recovery,
    );

    resetAutosaveStateForTests();
    store.set(
      'ecobite:single-autosave',
      JSON.stringify({
        version: 1,
        onboardingComplete: true,
        diet: { plants: 0.4, meat: 0.2, dairy: 0.15, seafood: 0.1, processed: 0.15 },
        session: null,
      }),
    );
    const untouched = await loadShellSave(now);
    expect(untouched?.legacyBaseline).toBeNull();
    expect(untouched?.meals).toEqual([]);
  });

  it('migrates legacy world snapshot into shell save', async () => {
    store.set(
      'ecobite:single-autosave',
      JSON.stringify({
        worldSeed: 9,
        simTime: 3,
        attributes: sampleSession.attributes,
        version: 1,
      }),
    );
    const loaded = await loadShellSave();
    expect(loaded?.session?.worldSeed).toBe(9);
    expect(loaded?.onboardingComplete).toBe(true);
    expect(loaded?.meals).toEqual([]);
    expect(loaded?.legacyBaseline?.attributes).toEqual(sampleSession.attributes);
  });

  it('writes a reset save that is queued while an older write is still finishing', async () => {
    const before = createEmptyShellSave();
    before.settings.reduceMotion = true;
    const inFlight = saveShellSave(before);

    await clearShellSave();
    const fresh = createEmptyShellSave();
    fresh.onboardingComplete = true;
    await saveShellSave(fresh, { force: true });
    await inFlight;
    await flushAutosaveQueue();

    const loaded = await loadShellSave();
    expect(loaded?.onboardingComplete).toBe(true);
    expect(loaded?.settings.reduceMotion).toBe(false);
  });

  it('persists the event log inside the single save and drops it with the slot', async () => {
    const now = Date.now();
    const save = createEmptyShellSave();
    save.eventLog = {
      version: 2,
      seq: 2,
      readSeq: 1,
      events: [
        { id: 'evt-1', category: 'meal', text: 'Pollution rose.', at: now - 9_000, firstAt: now - 9_000, count: 1, seq: 1 },
        { id: 'evt-2', category: 'land', text: 'Lava spreading.', at: now - 1_000, firstAt: now - 5_000, count: 4, seq: 2 },
      ],
    };
    await saveShellSave(save);
    expect(store.size).toBe(1);
    expect((await loadShellSave())?.eventLog).toEqual(save.eventLog);

    await clearShellSave();
    expect(store.size).toBe(0);
    expect(createEmptyShellSave().eventLog.events).toEqual([]);
  });

  it('gives saves from before the event log an empty one', async () => {
    store.set(
      'ecobite:single-autosave',
      JSON.stringify({
        version: 1,
        onboardingComplete: true,
        tourStep: 3,
        settings: { audioEnabled: true, reduceMotion: false },
        diet: { plants: 0.4, meat: 0.2, dairy: 0.15, seafood: 0.1, processed: 0.15 },
        session: null,
        insightsHistory: [],
        callouts: [{ id: 'lava-12', at: 12, text: 'Lava scars are spreading.' }],
        lastInsights: null,
        savedAt: Date.now() - 1000,
      }),
    );
    const loaded = await loadShellSave();
    expect(loaded?.callouts).toHaveLength(1);
    expect(loaded?.eventLog).toEqual({ version: 2, events: [], seq: 0, readSeq: 0 });
  });

  it('tells an empty slot, a damaged save and a storage failure apart', async () => {
    await expect(readShellSave()).resolves.toEqual({ status: 'empty' });
    await expect(loadShellSave()).resolves.toBeNull();

    for (const damaged of ['{"version":3,"meals":[{"id":', 'null', '[]', '"text"', '{"hello":1}']) {
      store.set('ecobite:single-autosave', damaged);
      await expect(readShellSave()).resolves.toEqual({ status: 'unreadable', reason: 'damaged' });
      await expect(loadShellSave()).resolves.toBeNull();
    }

    const save = createEmptyShellSave();
    save.onboardingComplete = true;
    store.set('ecobite:single-autosave', JSON.stringify(save));
    const loaded = await readShellSave();
    expect(loaded.status).toBe('loaded');
    expect(loaded.status === 'loaded' && loaded.save.onboardingComplete).toBe(true);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    failReads = true;
    try {
      await expect(readShellSave()).resolves.toEqual({ status: 'unreadable', reason: 'storage' });
      await expect(loadShellSave()).resolves.toBeNull();
    } finally {
      failReads = false;
      warn.mockRestore();
    }
  });

  it('clearShellSave removes the slot', async () => {
    await saveShellSave(createEmptyShellSave());
    await clearShellSave();
    await expect(loadShellSave()).resolves.toBeNull();
  });
});
