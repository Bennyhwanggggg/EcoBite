import { alpha, palette } from './palette';

/**
 * Semantic colour tokens, in a light and a dark theme with the same shape.
 * Screens and components read them through `useTheme()`, never as a raw hex.
 * Every text colour meets WCAG AA (4.5:1) on the surfaces it is meant for, in
 * both themes; `theme.test.ts` checks the pairs.
 *
 * - Light is Paper Planet by day: cream paper and bark ink.
 * - Dark is Paper Planet by night: warm soil and cream ink under the same
 *   leaf, river, sun and ember accents. It is not a grey inversion.
 */

export type ColorScheme = 'light' | 'dark';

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

export type ActionName = 'primary' | 'water' | 'secondary' | 'danger' | 'ghost';

export type ThemeColors = {
  surface: {
    /** Behind the world while it loads. The same in both themes, and the splash colour. */
    app: string;
    sheet: string;
    card: string;
    /** Tiles and wells inside a card. */
    inset: string;
    /** Floating chrome over the 3D world. Opaque, so its text contrast never depends on the scene. */
    hud: string;
    track: string;
    scrim: string;
    /** Covers the world completely when nothing behind it is usable. */
    blocking: string;
    /** The world page before its first frame is drawn. */
    worldBackdrop: string;
  };
  text: {
    primary: string;
    secondary: string;
    /** On action faces, gems and count badges. */
    inverse: string;
    placeholder: string;
  };
  border: {
    subtle: string;
    strong: string;
    hud: string;
    input: string;
  };
  action: Record<ActionName, ActionColors>;
  tone: Record<ToneName, Tone>;
  gem: Record<ToneName, GemShades>;
  /** The two halves of the EcoBite wordmark. */
  brand: { eco: string; bite: string; outline: string };
  toggle: { trackOn: string; trackOff: string; thumb: string };
  /** Selected rows and chips. */
  selected: { face: string; border: string; label: string };
  /** The unread count on the bell. */
  countBadge: { face: string; border: string; label: string };
  chart: { grid: string; axisLabel: string; pointStroke: string };
  /**
   * Colours that identify a thing (a terrain, a habitat, a species, a food
   * group) rather than a state. They fill swatches, bars, chart lines and
   * icons and are never text colour: a label in ink always sits beside them,
   * and chart series also differ by dash pattern.
   */
  data: {
    terrain: Record<'forest' | 'meadow' | 'water' | 'mountain' | 'dirt' | 'lava', string>;
    habitat: Record<'land' | 'water' | 'amphibious' | 'sky', string>;
    /** One line colour per species in the population chart; `unknown` for any other. */
    species: Record<string, string>;
    foodGroup: Record<
      | 'greens'
      | 'grains'
      | 'legumes'
      | 'dairy'
      | 'poultry'
      | 'redMeat'
      | 'fish'
      | 'fruit'
      | 'processed'
      | 'nuts'
      | 'neutral',
      string
    >;
  };
  /** The low-poly plate drawn in the meal viewfinder. */
  plateArt: {
    shadow: string;
    plate: string;
    leafLight: string;
    leafDark: string;
    grainLight: string;
    grainDark: string;
    protein: string;
    fruit: string;
    garnish: string;
    frame: string;
  };
};

/** Gems are solid objects and keep their colours in both themes, apart from the neutral one. */
const GEM_SHARED: Omit<ThemeColors['gem'], 'neutral'> = {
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
};

const ACTION_SHARED: Pick<ThemeColors['action'], 'primary' | 'water'> = {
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
};

const light: ThemeColors = {
  surface: {
    app: palette.night900,
    sheet: palette.paper200,
    card: palette.paper50,
    inset: palette.paper200,
    hud: palette.paper100,
    track: alpha(palette.bark900, 0.12),
    scrim: alpha(palette.bark900, 0.5),
    blocking: alpha(palette.bark900, 0.9),
    worldBackdrop: palette.haze200,
  },
  text: {
    primary: palette.bark900,
    secondary: palette.bark600,
    inverse: palette.paper50,
    placeholder: palette.bark600,
  },
  border: {
    subtle: alpha(palette.bark700, 0.16),
    strong: alpha(palette.bark700, 0.34),
    hud: alpha(palette.bark800, 0.26),
    input: alpha(palette.bark700, 0.45),
  },
  action: {
    ...ACTION_SHARED,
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
  },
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
  },
  gem: {
    ...GEM_SHARED,
    neutral: {
      light: palette.bark500,
      mid: palette.bark600,
      dark: palette.bark800,
      icon: palette.paper50,
    },
  },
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
  selected: {
    face: palette.leaf600,
    border: palette.leaf800,
    label: palette.paper50,
  },
  countBadge: {
    face: palette.ember700,
    border: palette.paper50,
    label: palette.paper50,
  },
  chart: {
    grid: palette.bark600,
    axisLabel: palette.bark600,
    pointStroke: palette.paper50,
  },
  data: {
    terrain: {
      forest: palette.leaf700,
      meadow: palette.leaf400,
      water: palette.river500,
      mountain: palette.stone500,
      dirt: palette.bark500,
      lava: palette.ember600,
    },
    habitat: {
      land: palette.leaf700,
      water: palette.river700,
      amphibious: palette.leaf600,
      sky: palette.bark700,
    },
    species: {
      rabbit: palette.bark500,
      deer: palette.leaf500,
      fox: '#D4763B',
      wolf: palette.stone500,
      bear: palette.bark800,

      mouse: '#A9793F',
      squirrel: '#B5532A',
      marmot: '#8A7355',
      hedgehog: '#6E5A48',
      stoat: '#9A5B2E',
      badger: '#6F7270',
      wolverine: '#4D3727',
      lynx: '#B98D5A',
      boar: '#3D3229',
      ibex: '#8F7C5E',
      bison: '#5A3D28',
      tortoise: '#8F7A3A',
      adder: '#6F6B5A',

      fish: palette.river500,
      clownfish: '#F06A2B',
      sardine: '#4D8BB3',
      moon_jellyfish: '#9C82C4',
      common_octopus: '#C25F3F',
      manta_ray: '#324B5E',
      dolphin: palette.river700,
      shark: palette.river800,
      humpback_whale: '#243C4F',

      turtle: '#4F8A63',
      crocodile: '#3D6347',
      frog: palette.leaf400,
      shore_crab: palette.ember600,
      sea_turtle: '#3F7C62',
      sea_otter: palette.bark600,

      bird: palette.leaf300,
      falcon: palette.ember500,
      seagull: '#6E8CA0',

      unknown: palette.leaf700,
    },
    foodGroup: {
      greens: palette.leaf700,
      grains: palette.sun500,
      legumes: palette.leaf500,
      dairy: palette.ember300,
      poultry: palette.bark500,
      redMeat: palette.ember700,
      fish: palette.river500,
      fruit: palette.ember500,
      processed: palette.ember600,
      nuts: palette.bark600,
      neutral: palette.stone500,
    },
  },
  plateArt: {
    shadow: palette.paper400,
    plate: palette.paper50,
    leafLight: palette.leaf500,
    leafDark: palette.leaf700,
    grainLight: palette.sun300,
    grainDark: palette.sun500,
    protein: palette.bark700,
    fruit: palette.ember500,
    garnish: palette.leaf300,
    frame: palette.leaf700,
  },
};

const dark: ThemeColors = {
  surface: {
    app: palette.night900,
    sheet: palette.soil800,
    card: palette.soil700,
    inset: palette.soil600,
    hud: palette.soil700,
    track: alpha(palette.paper100, 0.16),
    scrim: alpha(palette.soil900, 0.64),
    blocking: alpha(palette.soil900, 0.92),
    worldBackdrop: palette.night900,
  },
  text: {
    primary: palette.paper100,
    secondary: palette.sand300,
    inverse: palette.paper50,
    placeholder: palette.sand300,
  },
  border: {
    subtle: alpha(palette.paper400, 0.14),
    strong: alpha(palette.paper400, 0.32),
    hud: alpha(palette.paper400, 0.3),
    input: alpha(palette.paper400, 0.45),
  },
  action: {
    ...ACTION_SHARED,
    secondary: {
      face: palette.soil500,
      lip: palette.soil900,
      border: palette.soil400,
      label: palette.leaf300,
    },
    danger: {
      face: palette.ember900,
      lip: palette.soil900,
      border: palette.ember700,
      label: palette.ember300,
    },
    ghost: {
      face: 'transparent',
      lip: 'transparent',
      border: 'transparent',
      label: palette.sand300,
    },
  },
  tone: {
    neutral: {
      fg: palette.paper400,
      bg: alpha(palette.paper400, 0.12),
      border: alpha(palette.paper400, 0.28),
      solid: palette.bark500,
    },
    good: {
      fg: palette.leaf300,
      bg: alpha(palette.leaf500, 0.2),
      border: alpha(palette.leaf400, 0.4),
      solid: palette.leaf400,
    },
    warn: {
      fg: palette.sun300,
      bg: alpha(palette.sun500, 0.18),
      border: alpha(palette.sun400, 0.42),
      solid: palette.sun400,
    },
    bad: {
      fg: palette.ember300,
      bg: alpha(palette.ember500, 0.22),
      border: alpha(palette.ember500, 0.5),
      solid: palette.ember500,
    },
    info: {
      fg: palette.river300,
      bg: alpha(palette.river500, 0.22),
      border: alpha(palette.river500, 0.5),
      solid: palette.river500,
    },
  },
  gem: {
    ...GEM_SHARED,
    neutral: {
      light: palette.paper400,
      mid: palette.bark500,
      dark: palette.bark700,
      icon: palette.paper50,
    },
  },
  brand: {
    eco: palette.leaf300,
    bite: palette.paper400,
    outline: palette.soil900,
  },
  toggle: {
    trackOn: palette.leaf500,
    trackOff: alpha(palette.paper400, 0.3),
    thumb: palette.paper50,
  },
  selected: {
    face: palette.leaf600,
    border: palette.leaf400,
    label: palette.paper50,
  },
  countBadge: {
    face: palette.ember600,
    border: palette.soil700,
    label: palette.paper50,
  },
  chart: {
    grid: palette.sand300,
    axisLabel: palette.sand300,
    pointStroke: palette.soil700,
  },
  data: {
    terrain: {
      forest: palette.leaf500,
      meadow: palette.leaf300,
      water: palette.river500,
      mountain: palette.stone300,
      dirt: palette.bark500,
      lava: palette.ember500,
    },
    habitat: {
      land: palette.leaf300,
      water: palette.river300,
      amphibious: palette.leaf400,
      sky: palette.paper400,
    },
    species: {
      rabbit: palette.bark500,
      deer: palette.leaf500,
      fox: '#D4763B',
      wolf: palette.stone300,
      bear: palette.sand300,

      mouse: '#C99A62',
      squirrel: '#D9764A',
      marmot: '#B09A7C',
      hedgehog: '#A8927A',
      stoat: '#C4814F',
      badger: '#B9BAB6',
      wolverine: '#9A7B62',
      lynx: '#D9B07C',
      boar: '#8A7A6E',
      ibex: '#C2AE8C',
      bison: '#A07A5E',
      tortoise: '#C9B25E',
      adder: '#B0AA94',

      fish: palette.river500,
      clownfish: '#F06A2B',
      sardine: '#4D8BB3',
      moon_jellyfish: '#9C82C4',
      common_octopus: '#C25F3F',
      manta_ray: '#7F9DB5',
      dolphin: palette.river300,
      shark: '#5E8FBF',
      humpback_whale: '#8FA9C2',

      turtle: '#4F8A63',
      crocodile: '#7FAE8B',
      frog: palette.leaf400,
      shore_crab: palette.ember600,
      sea_turtle: '#62B592',
      sea_otter: '#C49A6C',

      bird: palette.leaf300,
      falcon: palette.ember500,
      seagull: '#6E8CA0',

      unknown: palette.leaf400,
    },
    foodGroup: {
      greens: palette.leaf400,
      grains: palette.sun400,
      legumes: palette.leaf300,
      dairy: palette.ember300,
      poultry: '#C49A6C',
      redMeat: palette.ember500,
      fish: palette.river300,
      fruit: palette.ember300,
      processed: palette.ember500,
      nuts: palette.paper400,
      neutral: palette.stone300,
    },
  },
  plateArt: {
    shadow: palette.soil500,
    plate: palette.paper100,
    leafLight: palette.leaf500,
    leafDark: palette.leaf700,
    grainLight: palette.sun300,
    grainDark: palette.sun500,
    protein: palette.bark700,
    fruit: palette.ember500,
    garnish: palette.leaf300,
    frame: palette.leaf400,
  },
};

export const themes: Record<ColorScheme, ThemeColors> = { light, dark };

/** A line or swatch colour for a species, with a fallback for one the roster does not know. */
export function speciesColor(colors: ThemeColors, speciesId: string): string {
  return colors.data.species[speciesId] ?? colors.data.species.unknown!;
}
