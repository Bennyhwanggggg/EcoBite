import { alpha, palette } from './palette';

/**
 * Semantic colour tokens. Screens and components use these names, never a raw
 * hex. Every text colour here meets WCAG AA (4.5:1) on the surfaces it is
 * meant for; `theme.test.ts` checks the pairs.
 */

export type ToneName = 'neutral' | 'good' | 'warn' | 'bad' | 'info';

export type Tone = {
  /** Text and icons on `bg`, on a card or on the sheet. */
  fg: string;
  /** Soft tinted fill for chips, badges and notices. */
  bg: string;
  border: string;
  /** Saturated fill for bars, dots and swatches. */
  solid: string;
};

/** Three facets, light to dark, and the icon colour that sits on them. */
export type GemShades = {
  light: string;
  mid: string;
  dark: string;
  icon: string;
};

export type ActionColors = {
  face: string;
  /** The darker bottom edge that makes a control look pressable. */
  lip: string;
  border: string;
  label: string;
};

export const colors = {
  surface: {
    /** Behind the world while it loads. */
    app: palette.night900,
    sheet: palette.paper200,
    card: palette.paper50,
    /** Tiles and wells inside a card. */
    inset: palette.paper200,
    /** Floating chrome over the 3D world. Opaque, so its text contrast never depends on the scene. */
    hud: palette.paper100,
    track: alpha(palette.bark900, 0.12),
    scrim: alpha(palette.bark900, 0.5),
    /** Covers the world completely when nothing behind it is usable. */
    blocking: alpha(palette.bark900, 0.9),
  },

  text: {
    primary: palette.bark900,
    secondary: palette.bark600,
    /** On action faces, gems and dark veils. */
    inverse: palette.paper50,
    placeholder: palette.bark600,
  },

  border: {
    subtle: alpha(palette.bark700, 0.16),
    strong: alpha(palette.bark700, 0.34),
    hud: alpha(palette.bark800, 0.26),
    input: alpha(palette.bark700, 0.45),
  },

  shadow: palette.bark900,

  action: {
    primary: {
      face: palette.leaf600,
      lip: palette.leaf800,
      border: palette.leaf800,
      label: palette.paper50,
    },
    water: {
      face: palette.river600,
      lip: palette.river800,
      border: palette.river800,
      label: palette.paper50,
    },
    secondary: {
      face: palette.paper50,
      lip: palette.paper400,
      border: palette.paper400,
      label: palette.leaf700,
    },
    danger: {
      face: palette.ember100,
      lip: palette.ember300,
      border: palette.ember300,
      label: palette.ember700,
    },
    ghost: {
      face: 'transparent',
      lip: 'transparent',
      border: 'transparent',
      label: palette.bark600,
    },
  } satisfies Record<string, ActionColors>,

  tone: {
    neutral: {
      fg: palette.bark700,
      bg: alpha(palette.bark700, 0.1),
      border: alpha(palette.bark700, 0.24),
      solid: palette.bark500,
    },
    good: {
      fg: palette.leaf700,
      bg: palette.leaf100,
      border: alpha(palette.leaf600, 0.34),
      solid: palette.leaf500,
    },
    warn: {
      fg: palette.sun700,
      bg: palette.sun100,
      border: alpha(palette.sun500, 0.5),
      solid: palette.sun500,
    },
    bad: {
      fg: palette.ember700,
      bg: palette.ember100,
      border: alpha(palette.ember500, 0.42),
      solid: palette.ember500,
    },
    info: {
      fg: palette.river700,
      bg: palette.river100,
      border: alpha(palette.river500, 0.38),
      solid: palette.river500,
    },
  } satisfies Record<ToneName, Tone>,

  gem: {
    neutral: {
      light: palette.bark500,
      mid: palette.bark600,
      dark: palette.bark800,
      icon: palette.paper50,
    },
    good: {
      light: palette.leaf400,
      mid: palette.leaf600,
      dark: palette.leaf800,
      icon: palette.paper50,
    },
    warn: {
      light: palette.sun300,
      mid: palette.sun400,
      dark: palette.sun500,
      icon: palette.bark900,
    },
    bad: {
      light: palette.ember300,
      mid: palette.ember600,
      dark: palette.ember700,
      icon: palette.paper50,
    },
    info: {
      light: palette.river300,
      mid: palette.river600,
      dark: palette.river800,
      icon: palette.paper50,
    },
  } satisfies Record<ToneName, GemShades>,

  /** The two halves of the EcoBite wordmark. */
  brand: {
    eco: palette.leaf700,
    bite: palette.bark700,
    outline: palette.paper50,
  },

  toggle: {
    trackOn: palette.leaf500,
    trackOff: alpha(palette.bark700, 0.34),
    thumb: palette.paper50,
  },

  /** Selected rows and chips. */
  selected: {
    face: palette.leaf600,
    border: palette.leaf800,
    label: palette.paper50,
  },
} as const;
