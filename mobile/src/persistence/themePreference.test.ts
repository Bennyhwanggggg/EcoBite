import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FaultInjectingAsyncStorage } from '../__tests__/helpers/mobileTestHarness';

const storage = new FaultInjectingAsyncStorage();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) => storage.setItem(key, value),
    removeItem: (key: string) => storage.removeItem(key),
  },
}));

const { SAVE_KEY } = await import('./autosave');
const {
  loadThemePreference,
  sanitizeThemePreference,
  saveThemePreference,
  THEME_PREFERENCE_KEY,
} = await import('./themePreference');

describe('theme preference storage', () => {
  beforeEach(() => {
    storage.reset();
  });

  it('defaults to the system setting when nothing is stored', async () => {
    expect(await loadThemePreference()).toBe('system');
  });

  it('round-trips each choice under its own key, apart from the game save', async () => {
    expect(THEME_PREFERENCE_KEY).not.toBe(SAVE_KEY);
    for (const choice of ['light', 'dark', 'system'] as const) {
      await saveThemePreference(choice);
      expect(storage.data.get(THEME_PREFERENCE_KEY)).toBe(choice);
      expect(await loadThemePreference()).toBe(choice);
    }
    expect(storage.data.has(SAVE_KEY)).toBe(false);
  });

  it('treats anything unexpected as the system setting', async () => {
    for (const raw of ['', 'sepia', 'DARK', '{"theme":"dark"}', 'null']) {
      storage.data.set(THEME_PREFERENCE_KEY, raw);
      expect(await loadThemePreference()).toBe('system');
    }
    for (const raw of [null, undefined, 1, true, {}, ['dark']]) {
      expect(sanitizeThemePreference(raw)).toBe('system');
    }
  });

  it('falls back to the system setting when storage cannot be read', async () => {
    storage.data.set(THEME_PREFERENCE_KEY, 'dark');
    storage.mode = 'read_error';
    expect(await loadThemePreference()).toBe('system');
  });

  it('never throws when the choice cannot be written', async () => {
    for (const mode of ['out_of_space_640', 'quota_exceeded', 'io_error'] as const) {
      storage.mode = mode;
      await expect(saveThemePreference('dark')).resolves.toBeUndefined();
    }
    expect(storage.data.has(THEME_PREFERENCE_KEY)).toBe(false);
  });
});
