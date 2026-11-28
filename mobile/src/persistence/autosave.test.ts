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

const { clearSession, loadSession, saveSession } = await import('./autosave');

describe('single-slot autosave', () => {
  beforeEach(() => {
    store.clear();
  });

  it('round-trips one session', async () => {
    const session = {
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
      version: 1 as const,
    };

    await saveSession(session);
    await expect(loadSession()).resolves.toEqual(session);
  });

  it('clears the only slot', async () => {
    await saveSession({
      worldSeed: 1,
      simTime: 0,
      attributes: {
        landIntensity: 0,
        waterDemand: 0,
        trophicPressure: 0,
        pollution: 0,
        recovery: 0,
        energy: 0,
      },
      version: 1,
    });
    await clearSession();
    await expect(loadSession()).resolves.toBeNull();
  });
});
