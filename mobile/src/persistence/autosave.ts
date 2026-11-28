import AsyncStorage from '@react-native-async-storage/async-storage';

import type { GameSessionSnapshot } from '../bridge/messages';

const SAVE_KEY = 'ecobite:single-autosave';

/** Single-slot autosave — one session per device. */
export async function loadSession(): Promise<GameSessionSnapshot | null> {
  const raw = await AsyncStorage.getItem(SAVE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as GameSessionSnapshot;
  } catch {
    return null;
  }
}

export async function saveSession(session: GameSessionSnapshot): Promise<void> {
  await AsyncStorage.setItem(SAVE_KEY, JSON.stringify(session));
}

export async function clearSession(): Promise<void> {
  await AsyncStorage.removeItem(SAVE_KEY);
}
