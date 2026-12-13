import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import {
  DEFAULT_THEME_PREFERENCE,
  loadThemePreference,
  saveThemePreference,
} from '../persistence/themePreference';
import { themes, type ColorScheme } from './colors';
import { ThemeContext, type ThemeContextValue, type ThemePreference } from './ThemeContext';

type Props = {
  /**
   * The stored choice, when the caller has already read it. The root layout
   * reads it before the first frame so a saved theme never flashes in late.
   * Without it the provider reads storage itself after mounting.
   */
  initialPreference?: ThemePreference;
  children: ReactNode;
};

/**
 * Resolves the player's light, dark or system choice to a theme and provides
 * it to the app. On `system` it follows the phone's setting as it changes.
 */
export function ThemeProvider({ initialPreference, children }: Props) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(
    initialPreference ?? DEFAULT_THEME_PREFERENCE,
  );
  // A choice made while storage is still being read wins over what storage held.
  const choseRef = useRef(false);

  useEffect(() => {
    if (initialPreference !== undefined) return undefined;
    let active = true;
    loadThemePreference()
      .then((stored) => {
        if (active && !choseRef.current) setPreferenceState(stored);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [initialPreference]);

  const setPreference = useCallback((next: ThemePreference) => {
    choseRef.current = true;
    setPreferenceState(next);
    saveThemePreference(next).catch(() => undefined);
  }, []);

  const scheme: ColorScheme =
    preference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;

  const value = useMemo<ThemeContextValue>(
    () => ({ scheme, colors: themes[scheme], preference, setPreference }),
    [scheme, preference, setPreference],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
