import { createContext, useContext } from 'react';

import { themes, type ColorScheme, type ThemeColors } from './colors';

/** What the player chose in Settings. `system` follows the phone. */
export type ThemePreference = 'system' | 'light' | 'dark';

export type ThemeContextValue = {
  /** The theme in use now, after resolving `system`. */
  scheme: ColorScheme;
  colors: ThemeColors;
  preference: ThemePreference;
  setPreference: (next: ThemePreference) => void;
};

/** Without a provider the app draws in the light theme and ignores a change. */
export const ThemeContext = createContext<ThemeContextValue>({
  scheme: 'light',
  colors: themes.light,
  preference: 'system',
  setPreference: () => undefined,
});

/** The active theme. Components read colours here, so they repaint when the theme changes. */
export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

/**
 * Declares a style sheet that depends on the theme's colours and returns the
 * hook that reads it. Each theme's sheet is built once and reused.
 *
 *   const useStyles = themedStyles((colors) => StyleSheet.create({ ... }));
 *   const styles = useStyles();
 */
export function themedStyles<T>(build: (colors: ThemeColors) => T): () => T {
  const built = new Map<ThemeColors, T>();
  return function useThemedStyles(): T {
    const { colors } = useTheme();
    let sheet = built.get(colors);
    if (!sheet) {
      sheet = build(colors);
      built.set(colors, sheet);
    }
    return sheet;
  };
}
