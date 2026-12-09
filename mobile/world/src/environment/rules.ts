/**
 * Versioned ecology rules for EcoBite environments.
 *
 * Sources and reasoning: docs/world-ecology-rules.md. A rule set is frozen once
 * it has shipped. A rule change is a new generator version, and saved worlds
 * keep the version they were generated with.
 */
import { BIOME_TYPES, type BiomeType } from '../sim/types';

/** Generator that produces new worlds. */
export const ENVIRONMENT_GENERATOR_VERSION = 2;
/** Worlds saved before generators were versioned. */
export const LEGACY_GENERATOR_VERSION = 1;

export const GROUND_TYPES = [
  'molten_lava',
  'basalt',
  'ash_scree',
  'pioneer_scrub',
  'dry_earth',
  'sand',
  'mud',
  'shingle',
  'turf',
  'meadow_loam',
  'forest_litter',
  'alpine_turf',
  'scree',
  'bare_rock',
  'snow',
  'lake_silt',
  'shelf_sand',
  'reef_limestone',
  'kelp_rock',
  'abyssal_ooze',
] as const;

export type GroundType = (typeof GROUND_TYPES)[number];

export type EnvironmentRules = {
  version: number;
  /** One elevation unit reads as about one kilometre for the lapse-rate arithmetic. */
  seaLevelTempC: number;
  lapseRateCPerUnit: number;
  /** Trees stop where the growing-season mean falls to about 6 °C. */
  treelineIsothermC: number;
  /** Permanent snow starts near the 0 °C growing-season isotherm. */
  snowlineIsothermC: number;
  /** Warming per unit of pollution above the neutral diet, and cooling per unit of recovery. */
  pollutionWarmingC: number;
  recoveryCoolingC: number;
  /** Globe only: cooling from the equator to the pole. */
  polarCoolingC: number;
  shoreMaxElevation: number;
  bankMaxElevation: number;
  freshDeepBelow: number;
  shelfBelow: number;
  oceanBelow: number;
  /** Moisture below this is bare ground; above `forestMoisture` trees close their canopy. */
  aridMoisture: number;
  forestMoisture: number;
  meadowMoisture: number;
  meadowFertility: number;
  /** Trees do not hold on slopes steeper than this. */
  forestMaxSlope: number;
  /** Volcanic activity at or above this is open lava. */
  lavaActivity: number;
  /** Lava cools only once recovery leads pollution by this much. */
  lavaCoolingRecoveryLead: number;
  /** Smallest connected patch of each cover, in cells. Smaller patches merge into their surroundings. */
  minPatchCells: Partial<Record<BiomeType, number>>;
  /** A non-lava island inside a lava field this small is overrun. */
  kipukaMinCells: number;
  /** Closest ring to open lava where each cover may sit. Ring 1 touches lava. */
  minLavaDistance: Record<BiomeType, number>;
};

const WATER: readonly BiomeType[] = [
  'water_deep',
  'water_shallow',
  'coastal_shelf',
  'coral_reef',
  'kelp_forest',
  'open_ocean',
];
const MARINE: readonly BiomeType[] = ['coastal_shelf', 'coral_reef', 'kelp_forest', 'open_ocean'];

const RULES_V2: EnvironmentRules = {
  version: 2,
  seaLevelTempC: 15,
  lapseRateCPerUnit: 6.5,
  treelineIsothermC: 6.03,
  snowlineIsothermC: -0.275,
  pollutionWarmingC: 1.6,
  recoveryCoolingC: 0.8,
  polarCoolingC: 2,
  shoreMaxElevation: 0.2,
  bankMaxElevation: 0.38,
  freshDeepBelow: -0.52,
  shelfBelow: -0.46,
  oceanBelow: -1.25,
  aridMoisture: 0.3,
  forestMoisture: 0.56,
  meadowMoisture: 0.36,
  meadowFertility: 0.62,
  forestMaxSlope: 0.78,
  lavaActivity: 0.79,
  lavaCoolingRecoveryLead: 0.16,
  minPatchCells: {
    lava: 4,
    dirt: 3,
    grass: 3,
    flower_meadow: 3,
    forest: 4,
  },
  kipukaMinCells: 9,
  minLavaDistance: {
    lava: 0,
    dirt: 1,
    mountain: 1,
    shore: 2,
    water_shallow: 2,
    water_deep: 2,
    coastal_shelf: 2,
    coral_reef: 2,
    kelp_forest: 2,
    open_ocean: 2,
    grass: 3,
    snow_peak: 4,
    forest: 4,
    flower_meadow: 4,
  },
};

const RULE_SETS: Record<number, EnvironmentRules> = {
  [RULES_V2.version]: RULES_V2,
};

/**
 * Rules for a generator version. Version 1 worlds were migrated onto version 2
 * (docs/world-ecology-rules.md, "Saved worlds"), so both read the same set.
 */
export function getEnvironmentRules(version: number = ENVIRONMENT_GENERATOR_VERSION): EnvironmentRules {
  return RULE_SETS[version] ?? RULES_V2;
}

export function normalizeGeneratorVersion(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return LEGACY_GENERATOR_VERSION;
  const v = Math.floor(raw);
  if (v <= LEGACY_GENERATOR_VERSION) return LEGACY_GENERATOR_VERSION;
  return RULE_SETS[v] ? v : ENVIRONMENT_GENERATOR_VERSION;
}

export const BIOME_INDEX: Record<BiomeType, number> = Object.fromEntries(
  BIOME_TYPES.map((b, i) => [b, i]),
) as Record<BiomeType, number>;

export const BIOME_COUNT = BIOME_TYPES.length;

export function isWaterIndex(b: number): boolean {
  return b <= BIOME_INDEX.open_ocean;
}

/** Land that can meet water: a bank, a vegetated edge, bare ground or a cliff. */
const LAND_EDGE: readonly BiomeType[] = ['shore', 'grass', 'flower_meadow', 'forest', 'dirt', 'mountain'];
/** Water that can meet land. Deep lake water and open ocean start one cell out. */
const SHALLOWS: readonly BiomeType[] = ['water_shallow', 'coastal_shelf', 'coral_reef', 'kelp_forest'];

/**
 * What may sit next to what. Each row lists the covers that can share an edge
 * or a corner with the row's cover. The table is symmetric.
 */
const NEIGHBOURS: Record<BiomeType, readonly BiomeType[]> = {
  water_deep: ['water_deep', 'water_shallow'],
  water_shallow: ['water_deep', 'water_shallow', 'coastal_shelf', ...LAND_EDGE],
  open_ocean: MARINE,
  coastal_shelf: [...MARINE, 'water_shallow', ...LAND_EDGE],
  coral_reef: [...MARINE, ...LAND_EDGE],
  kelp_forest: [...MARINE, ...LAND_EDGE],
  shore: [...SHALLOWS, 'shore', 'grass', 'flower_meadow', 'forest', 'dirt', 'mountain'],
  grass: [...SHALLOWS, 'shore', 'grass', 'flower_meadow', 'forest', 'dirt', 'mountain'],
  flower_meadow: [...SHALLOWS, 'shore', 'grass', 'flower_meadow', 'forest', 'mountain'],
  forest: [...SHALLOWS, 'shore', 'grass', 'flower_meadow', 'forest', 'mountain'],
  dirt: [...SHALLOWS, 'shore', 'grass', 'dirt', 'mountain', 'lava'],
  mountain: [
    ...SHALLOWS,
    'shore', 'grass', 'flower_meadow', 'forest', 'dirt', 'mountain', 'snow_peak', 'lava',
  ],
  snow_peak: ['snow_peak', 'mountain'],
  lava: ['lava', 'dirt', 'mountain'],
};

/** `ADJACENCY[a * BIOME_COUNT + b]` is 1 when covers `a` and `b` may touch. */
export const ADJACENCY: Uint8Array = (() => {
  const table = new Uint8Array(BIOME_COUNT * BIOME_COUNT);
  for (const a of BIOME_TYPES) {
    for (const b of NEIGHBOURS[a]) {
      table[BIOME_INDEX[a] * BIOME_COUNT + BIOME_INDEX[b]] = 1;
      table[BIOME_INDEX[b] * BIOME_COUNT + BIOME_INDEX[a]] = 1;
    }
  }
  return table;
})();

export function mayTouch(a: BiomeType, b: BiomeType): boolean {
  return ADJACENCY[BIOME_INDEX[a] * BIOME_COUNT + BIOME_INDEX[b]] === 1;
}

/**
 * How one cover turns into another over time. A cell only ever changes along
 * an edge here, so space and time share one order: what follows what is what
 * borders what.
 */
const SUCCESSION: readonly (readonly [BiomeType, BiomeType])[] = [
  ['lava', 'dirt'],
  ['dirt', 'grass'],
  ['dirt', 'shore'],
  ['dirt', 'mountain'],
  ['grass', 'forest'],
  ['grass', 'flower_meadow'],
  ['grass', 'shore'],
  ['grass', 'mountain'],
  ['forest', 'flower_meadow'],
  ['forest', 'mountain'],
  ['flower_meadow', 'mountain'],
  ['shore', 'mountain'],
  ['mountain', 'snow_peak'],
  ['shore', 'water_shallow'],
  ['shore', 'coastal_shelf'],
  ['water_shallow', 'water_deep'],
  ['water_shallow', 'coastal_shelf'],
  ['coastal_shelf', 'coral_reef'],
  ['coastal_shelf', 'kelp_forest'],
  ['coastal_shelf', 'open_ocean'],
  ['coral_reef', 'kelp_forest'],
  ['coral_reef', 'open_ocean'],
  ['kelp_forest', 'open_ocean'],
];

/** `NEXT_STAGE[from * BIOME_COUNT + to]` is the next cover on the shortest succession path. */
const NEXT_STAGE: Int8Array = (() => {
  const links: number[][] = Array.from({ length: BIOME_COUNT }, () => []);
  for (const [a, b] of SUCCESSION) {
    links[BIOME_INDEX[a]]!.push(BIOME_INDEX[b]);
    links[BIOME_INDEX[b]]!.push(BIOME_INDEX[a]);
  }
  const table = new Int8Array(BIOME_COUNT * BIOME_COUNT).fill(-1);
  for (let target = 0; target < BIOME_COUNT; target += 1) {
    // Breadth-first from the target, so each cover learns its first step toward it.
    const queue = [target];
    table[target * BIOME_COUNT + target] = target;
    for (let head = 0; head < queue.length; head += 1) {
      const at = queue[head]!;
      for (const from of links[at]!) {
        if (table[from * BIOME_COUNT + target] !== -1) continue;
        table[from * BIOME_COUNT + target] = at;
        queue.push(from);
      }
    }
  }
  return table;
})();

/** Next cover a cell takes on its way from `from` to `to`. */
export function nextSuccessionStage(from: BiomeType, to: BiomeType): BiomeType {
  const step = NEXT_STAGE[BIOME_INDEX[from] * BIOME_COUNT + BIOME_INDEX[to]]!;
  return step < 0 ? to : BIOME_TYPES[step]!;
}

export function isWaterCover(b: BiomeType): boolean {
  return WATER.includes(b);
}

export function isMarineCover(b: BiomeType): boolean {
  return MARINE.includes(b);
}

const SOILS: readonly GroundType[] = ['turf', 'meadow_loam', 'forest_litter'];
const BANKS: readonly GroundType[] = ['sand', 'mud', 'shingle'];
const UPLAND: readonly GroundType[] = ['alpine_turf', 'scree', 'bare_rock'];
/** Beds under water shallow enough to meet land. */
const SHALLOW_BEDS: readonly GroundType[] = ['lake_silt', 'shelf_sand', 'reef_limestone', 'kelp_rock'];

/**
 * Ground that may border each ground. Symmetric. Lava only ever meets its own
 * cooled basalt; basalt meets ash and rock; ash is where the first plants take
 * hold; developed soils start beyond that.
 */
const GROUND_NEIGHBOURS: Record<GroundType, readonly GroundType[]> = {
  molten_lava: ['molten_lava', 'basalt'],
  basalt: ['basalt', 'ash_scree', 'scree', ...BANKS, ...SHALLOW_BEDS],
  ash_scree: ['ash_scree', 'pioneer_scrub', 'dry_earth', ...BANKS, ...UPLAND, ...SHALLOW_BEDS],
  pioneer_scrub: ['pioneer_scrub', 'dry_earth', ...SOILS, ...BANKS, ...UPLAND, ...SHALLOW_BEDS],
  dry_earth: ['dry_earth', 'turf', ...BANKS, ...UPLAND, ...SHALLOW_BEDS],
  sand: [...BANKS, ...SOILS, ...UPLAND, ...SHALLOW_BEDS],
  mud: [...BANKS, ...SOILS, ...UPLAND, ...SHALLOW_BEDS],
  shingle: [...BANKS, ...SOILS, ...UPLAND, ...SHALLOW_BEDS],
  turf: [...SOILS, ...UPLAND, ...SHALLOW_BEDS],
  meadow_loam: [...SOILS, ...UPLAND, ...SHALLOW_BEDS],
  forest_litter: [...SOILS, ...UPLAND, ...SHALLOW_BEDS],
  alpine_turf: [...UPLAND, 'snow', ...SHALLOW_BEDS],
  scree: [...UPLAND, 'snow', ...SHALLOW_BEDS],
  bare_rock: [...UPLAND, 'snow', ...SHALLOW_BEDS],
  snow: ['snow'],
  lake_silt: ['lake_silt', 'shelf_sand'],
  shelf_sand: ['shelf_sand', 'reef_limestone', 'kelp_rock', 'abyssal_ooze'],
  reef_limestone: ['reef_limestone', 'kelp_rock', 'abyssal_ooze'],
  kelp_rock: ['kelp_rock', 'abyssal_ooze'],
  abyssal_ooze: ['abyssal_ooze'],
};

export const GROUND_INDEX: Record<GroundType, number> = Object.fromEntries(
  GROUND_TYPES.map((g, i) => [g, i]),
) as Record<GroundType, number>;

const GROUND_COUNT = GROUND_TYPES.length;

const GROUND_ADJACENCY: Uint8Array = (() => {
  const table = new Uint8Array(GROUND_COUNT * GROUND_COUNT);
  for (const a of GROUND_TYPES) {
    for (const b of GROUND_NEIGHBOURS[a]) {
      table[GROUND_INDEX[a] * GROUND_COUNT + GROUND_INDEX[b]] = 1;
      table[GROUND_INDEX[b] * GROUND_COUNT + GROUND_INDEX[a]] = 1;
    }
  }
  return table;
})();

export function groundsMayTouch(a: GroundType, b: GroundType): boolean {
  return GROUND_ADJACENCY[GROUND_INDEX[a] * GROUND_COUNT + GROUND_INDEX[b]] === 1;
}
