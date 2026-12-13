import {
  elevation,
  fontFamily,
  motion,
  radii,
  themes,
  type ColorScheme,
  type ThemeColors,
} from '../../../src/theme';

/**
 * The app's design tokens, as the WebView world uses them. The shell's
 * `src/theme` is the only place a colour or a font is chosen. This module
 * turns the tokens into CSS custom properties, one set per theme, so the
 * world's DOM overlays repaint when the shell switches between light and dark.
 * It never touches the 3D scene's own day and night.
 */

export type { ColorScheme };

/** Anything but `dark` is the light theme, so a missing or odd value is harmless. */
export function normalizeScheme(raw: unknown): ColorScheme {
  return raw === 'dark' ? 'dark' : 'light';
}

const SYSTEM_FALLBACK = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

/** CSS `font-family` values. The named faces are registered by `fontFaces.ts`. */
export const fontStack = {
  heading: `'${fontFamily.heading}', ${SYSTEM_FALLBACK}`,
  bodyBold: `'${fontFamily.bodyBold}', ${SYSTEM_FALLBACK}`,
} as const;

/** The custom properties the overlays read, and where each comes from in a theme. */
const VARIABLES: Record<string, (colors: ThemeColors) => string> = {
  '--eb-surface-card': (c) => c.surface.card,
  '--eb-surface-track': (c) => c.surface.track,
  '--eb-world-backdrop': (c) => c.surface.worldBackdrop,
  '--eb-shadow': (c) => c.surface.scrim,
  '--eb-border-hud': (c) => c.border.hud,
  '--eb-text-primary': (c) => c.text.primary,
  '--eb-text-secondary': (c) => c.text.secondary,
  '--eb-tone-neutral-bg': (c) => c.tone.neutral.bg,
  '--eb-tone-good-fg': (c) => c.tone.good.fg,
  '--eb-tone-good-solid': (c) => c.tone.good.solid,
  '--eb-tone-warn-solid': (c) => c.tone.warn.solid,
  '--eb-tone-bad-solid': (c) => c.tone.bad.solid,
  '--eb-tone-info-solid': (c) => c.tone.info.solid,
};

/** `var(...)` references for use in CSS text and inline styles. */
export const themeVar = {
  surfaceCard: 'var(--eb-surface-card)',
  surfaceTrack: 'var(--eb-surface-track)',
  worldBackdrop: 'var(--eb-world-backdrop)',
  shadow: 'var(--eb-shadow)',
  borderHud: 'var(--eb-border-hud)',
  textPrimary: 'var(--eb-text-primary)',
  textSecondary: 'var(--eb-text-secondary)',
  toneNeutralBg: 'var(--eb-tone-neutral-bg)',
  toneGoodFg: 'var(--eb-tone-good-fg)',
  toneGoodSolid: 'var(--eb-tone-good-solid)',
  toneWarnSolid: 'var(--eb-tone-warn-solid)',
  toneBadSolid: 'var(--eb-tone-bad-solid)',
  toneInfoSolid: 'var(--eb-tone-info-solid)',
} as const;

/** The `:root` rule that gives every custom property its value in one theme. */
export function worldThemeVariablesCss(scheme: ColorScheme): string {
  const colors = themes[scheme];
  const lines = Object.entries(VARIABLES).map(([name, read]) => `  ${name}: ${read(colors)};`);
  return `:root {\n${lines.join('\n')}\n}`;
}

const floating = elevation.floating;

export const worldMetrics = {
  radii,
  motion,
  /** The floating-chrome shadow of the shell, as a CSS `box-shadow`. */
  floatingShadow: `0 ${floating.shadowOffset.height}px ${floating.shadowRadius * 2}px ${themeVar.shadow}`,
} as const;

/** Selection-ring colours under an inspected creature, per theme: bright inner band, outer band. */
export function ringColors(scheme: ColorScheme) {
  const { good, warn, bad } = themes[scheme].tone;
  return {
    good: { inner: good.solid, outer: good.fg },
    warn: { inner: warn.solid, outer: warn.fg },
    bad: { inner: bad.solid, outer: bad.fg },
  };
}

/** Page-level rules: the fonts and colours `index.html` does not fix itself. */
export const WORLD_BASE_CSS = `
html, body {
  font-family: ${fontStack.bodyBold};
  background: ${themeVar.worldBackdrop};
}
#hud {
  color: ${themeVar.textPrimary};
  text-shadow: 0 1px 2px ${themeVar.surfaceCard};
}
`;
