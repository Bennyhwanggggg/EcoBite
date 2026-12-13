/**
 * EcoBite design tokens. See `docs/design-system.md`.
 *
 * Everything exported here is plain data with no React Native import, so the
 * WebView world bundle reads the same tokens as the app shell.
 */
export { colors } from './colors';
export type { ActionColors, GemShades, Tone, ToneName } from './colors';
export { chart, foodGroupColor, habitatColor, plateArt, speciesColor, terrainColor } from './dataViz';
export { borderWidth, elevation, motion, radii, spacing, touch } from './layout';
export type { Elevation } from './layout';
export { fontFamily, fontScaleLimit, typeScale } from './typography';
export type { TypeStyle, TypeVariant } from './typography';
