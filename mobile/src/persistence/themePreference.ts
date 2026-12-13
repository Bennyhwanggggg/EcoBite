import AsyncStorage from '@react-native-async-storage/async-storage';

import type { ThemePreference } from '../theme/ThemeContext';

/**
 * The light, dark or system choice. It has its own key, apart from the game
 * save: changing it never rewrites the world or the meal history, and a world
 * reset leaves it alone, because it describes the phone and not the game.
 */
export const THEME_PREFERENCE_KEY = 'ecobite:theme-preference';

export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'system';

export function sanitizeThemePreference(raw: unknown): ThemePreference {
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : DEFAULT_THEME_PREFERENCE;
}

/** The stored choice, or the system setting when there is none or storage cannot be read. */
export async function loadThemePreference(): Promise<ThemePreference> {
  try {
    return sanitizeThemePreference(await AsyncStorage.getItem(THEME_PREFERENCE_KEY));
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
}

/** Best effort: a failed write keeps the choice for this session only. */
export async function saveThemePreference(preference: ThemePreference): Promise<void> {
  try {
    await AsyncStorage.setItem(THEME_PREFERENCE_KEY, sanitizeThemePreference(preference));
  } catch {
    // The theme still applies now; it falls back to the system setting on the next launch.
  }
}
