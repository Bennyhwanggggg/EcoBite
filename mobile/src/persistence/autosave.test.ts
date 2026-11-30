import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => store.get(key) ?? null,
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
  loadSession,
  loadShellSave,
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
    save.diet.plants = 0.5;
    await saveShellSave(save);
    const loaded = await loadShellSave();
    expect(loaded?.onboardingComplete).toBe(true);
    expect(loaded?.settings.reduceMotion).toBe(true);
    expect(loaded?.diet.plants).toBe(0.5);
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
  });

  it('clearShellSave removes the slot', async () => {
    await saveShellSave(createEmptyShellSave());
    await clearShellSave();
    await expect(loadShellSave()).resolves.toBeNull();
  });
});
