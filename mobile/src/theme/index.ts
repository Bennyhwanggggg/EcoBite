/**
 * EcoBite design tokens. See `docs/design-system.md`.
 *
 * Everything exported here is plain data with no React Native import, so the
 * WebView world bundle reads the same tokens as the app shell. The React side
 * (the provider and `useTheme`) is in `ThemeContext.tsx` and `ThemeProvider.tsx`.
 */
export { speciesColor, themes } from './colors';
export type {
  ActionColors,
  ActionName,
  ColorScheme,
  GemShades,
  ThemeColors,
  Tone,
  ToneName,
} from './colors';
export { borderWidth, elevation, motion, radii, spacing, touch } from './layout';
export type { Elevation } from './layout';
export { fontFamily, fontScaleLimit, typeScale } from './typography';
export type { TypeStyle, TypeVariant } from './typography';
