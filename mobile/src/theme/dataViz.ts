import { palette } from './palette';

/**
 * Colours for charts, swatches and illustrations. They identify a thing
 * (a terrain, a habitat, a species) rather than a state, and are never used
 * as text colour: a label in ink always sits beside the swatch, and chart
 * series also differ by dash pattern.
 */

export const terrainColor = {
  forest: palette.leaf700,
  meadow: palette.leaf400,
  water: palette.river500,
  mountain: palette.stone500,
  dirt: palette.bark500,
  lava: palette.ember600,
} as const;

/** Dark enough to draw icons on a card. */
export const habitatColor = {
  land: palette.leaf700,
  water: palette.river700,
  amphibious: palette.leaf600,
  sky: palette.bark700,
} as const;

/** One line colour per species in the population chart. */
export const speciesColor = {
  rabbit: palette.bark500,
  deer: palette.leaf500,
  fox: '#D4763B',
  wolf: palette.stone500,
  bear: palette.bark800,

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

  /** A species the roster does not know yet. */
  unknown: palette.leaf700,
} as const;

/** One accent per food group on a scanned meal. */
export const foodGroupColor = {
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
} as const;

/** The low-poly plate drawn in the meal viewfinder. */
export const plateArt = {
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
} as const;

export const chart = {
  grid: palette.bark600,
  axisLabel: palette.bark600,
  /** In chart units, which draw at about one point each on a phone. */
  axisLabelSize: 11,
  pointStroke: palette.paper50,
} as const;
