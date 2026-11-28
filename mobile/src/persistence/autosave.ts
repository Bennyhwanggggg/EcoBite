import AsyncStorage from '@react-native-async-storage/async-storage';

import { DEFAULT_DIET } from '../attributes/types';
import type { GameSessionSnapshot } from '../bridge/messages';
import { DEFAULT_SETTINGS, type ShellSave } from './types';

/** Exactly one save slot per device. */
export const SAVE_KEY = 'ecobite:single-autosave';

export const AUTOSAVE_INTERVAL_MS = 5000;

export function createEmptyShellSave(): ShellSave {
  return {
    version: 1,
    onboardingComplete: false,
    tourStep: 0,
    settings: { ...DEFAULT_SETTINGS },
    diet: { ...DEFAULT_DIET },
    session: null,
    insightsHistory: [],
    callouts: [],
    lastInsights: null,
    savedAt: Date.now(),
  };
}

function isShellSave(value: unknown): value is ShellSave {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<ShellSave>;
  return v.version === 1 && typeof v.onboardingComplete === 'boolean' && !!v.settings;
}

function isSerializedSession(value: unknown): value is GameSessionSnapshot {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<GameSessionSnapshot>;
  return (
    typeof v.worldSeed === 'number' &&
    typeof v.simTime === 'number' &&
    !!v.attributes &&
    v.version === 1
  );
}

/** Migrate legacy world-only snapshots into the shell envelope. */
function coerce(raw: unknown): ShellSave | null {
  if (!raw || typeof raw !== 'object') return null;
  if (isShellSave(raw)) {
    const save = raw as ShellSave;
    // Migrate old 6-group diet if present.
    if (save.diet && 'grains' in (save.diet as object)) {
      const old = save.diet as DietLegacy;
      save.diet = {
        plants: (old.plants ?? 0) + (old.grains ?? 0) * 0.5,
        meat: old.meat ?? 0.2,
        dairy: old.dairy ?? 0.15,
        seafood: old.seafood ?? 0.1,
        processed: old.processed ?? 0.15,
      };
    }
    return save;
  }

  if (isSerializedSession(raw)) {
    const empty = createEmptyShellSave();
    return {
      ...empty,
      onboardingComplete: true,
      session: normalizeSession(raw),
    };
  }
  return null;
}

type DietLegacy = {
  plants?: number;
  grains?: number;
  meat?: number;
  dairy?: number;
  seafood?: number;
  processed?: number;
};

function normalizeSession(raw: GameSessionSnapshot): GameSessionSnapshot {
  return {
    worldSeed: raw.worldSeed,
    simTime: raw.simTime,
    attributes: raw.attributes,
    version: 1,
    state: raw.state ?? {
      populations: [],
      landCover: {
        mountainArea: 0.12,
        forestArea: 0.28,
        grassArea: 0.2,
        treeArea: 0.25,
        waterArea: 0.2,
        dirtArea: 0.15,
        lavaArea: 0.05,
        flowerArea: 0.08,
      },
    },
    samples: raw.samples,
  };
}

export async function loadShellSave(): Promise<ShellSave | null> {
  const raw = await AsyncStorage.getItem(SAVE_KEY);
  if (!raw) return null;
  try {
    return coerce(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function saveShellSave(save: ShellSave): Promise<void> {
  const payload: ShellSave = { ...save, savedAt: Date.now() };
  await AsyncStorage.setItem(SAVE_KEY, JSON.stringify(payload));
}

export async function clearShellSave(): Promise<void> {
  await AsyncStorage.removeItem(SAVE_KEY);
}

/** @deprecated Prefer loadShellSave — kept for tests/compat. */
export async function loadSession(): Promise<GameSessionSnapshot | null> {
  const save = await loadShellSave();
  return save?.session ?? null;
}

/** @deprecated Prefer saveShellSave */
export async function saveSession(session: GameSessionSnapshot): Promise<void> {
  const existing = (await loadShellSave()) ?? createEmptyShellSave();
  await saveShellSave({ ...existing, session: normalizeSession(session) });
}

export async function clearSession(): Promise<void> {
  await clearShellSave();
}
