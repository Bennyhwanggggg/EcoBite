import { colors, elevation, fontFamily, motion, radii } from '../../../src/theme';

/**
 * The app's design tokens, as the WebView world uses them. The shell's
 * `src/theme` is the only place a colour or a font is chosen; this module
 * turns the tokens into the CSS the world's DOM overlays need.
 */

const SYSTEM_FALLBACK = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

/** CSS `font-family` values. The named faces are registered by `fontFaces.ts`. */
export const fontStack = {
  heading: `'${fontFamily.heading}', ${SYSTEM_FALLBACK}`,
  bodyBold: `'${fontFamily.bodyBold}', ${SYSTEM_FALLBACK}`,
} as const;

const floating = elevation.floating;

export const worldTheme = {
  colors,
  radii,
  motion,
  /** The floating-chrome shadow of the shell, as a CSS `box-shadow`. */
  floatingShadow: `0 ${floating.shadowOffset.height}px ${floating.shadowRadius * 2}px ${colors.surface.scrim}`,
} as const;

/** Page-level rules that replace the fixed fonts and colours `index.html` used to carry. */
export const WORLD_BASE_CSS = `
html, body {
  font-family: ${fontStack.bodyBold};
}
#hud {
  color: ${colors.text.primary};
  text-shadow: 0 1px 2px ${colors.surface.card};
}
`;
