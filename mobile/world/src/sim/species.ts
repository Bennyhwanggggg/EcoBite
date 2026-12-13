import {
  SECONDS_PER_SIM_DAY,
  SPECIES_LIFE_HISTORY,
} from './lifeHistory';
import {
  metersPerSecToSimSpeed,
  SPECIES_LOCOMOTION_PROFILES,
} from './locomotion';
import { LAND_FAUNA_DEFS } from './landFauna/defs';
import { LAND_FAUNA_SPECIES } from './landFauna/ids';
import {
  MARINE_AERIAL_SPECIES,
  MARINE_AMPHIBIOUS_SPECIES,
  MARINE_AQUATIC_SPECIES,
  MARINE_SPECIES_DEFS,
} from './marineSpecies';
import type { BiomeType } from './types';

/**
 * EcoBite species & trophic graph: 36 animal species (the 23 the world began with and 13
 * more land animals) across 4 locomotion domains, and 4 flora stock channels.
 */

export {
  LAND_FAUNA_HEAD_COUNT,
  LAND_FAUNA_SPECIES,
  RANK_REWARD_LAND_FAUNA,
  speciesMayArrive,
  type LandFaunaId,
} from './landFauna/ids';

export const LOCOMOTION_DOMAINS = [
  'terrestrial',
  'aquatic',
  'amphibious',
  'aerial',
] as const;

export type LocomotionDomain = (typeof LOCOMOTION_DOMAINS)[number];

export const FOUNDING_TERRESTRIAL_SPECIES = [
  'rabbit',
  'deer',
  'fox',
  'wolf',
  'bear',
] as const;

export const TERRESTRIAL_SPECIES = [
  ...FOUNDING_TERRESTRIAL_SPECIES,
  ...LAND_FAUNA_SPECIES,
] as const;

export const AQUATIC_SPECIES = [
  'fish',
  ...MARINE_AQUATIC_SPECIES,
] as const;

export const AMPHIBIOUS_SPECIES = [
  'turtle',
  'crocodile',
  'frog',
  ...MARINE_AMPHIBIOUS_SPECIES,
] as const;

export const AERIAL_SPECIES = [
  'bird',
  'falcon',
  ...MARINE_AERIAL_SPECIES,
] as const;

/**
 * Every animal species. The newer land animals come last, so a new world places the first
 * 23 exactly where it always has and then the newcomers, and a missing founder is the
 * first to be offered a migrant.
 */
export const ANIMAL_SPECIES = [
  ...FOUNDING_TERRESTRIAL_SPECIES,
  ...AQUATIC_SPECIES,
  ...AMPHIBIOUS_SPECIES,
  ...AERIAL_SPECIES,
  ...LAND_FAUNA_SPECIES,
] as const;

export const FLORA_SPECIES = ['grass', 'shrubs', 'trees', 'flowers'] as const;

export const ALL_SPECIES = [...FLORA_SPECIES, ...ANIMAL_SPECIES] as const;

export type AnimalSpeciesId = (typeof ANIMAL_SPECIES)[number];
export type FloraChannelId = (typeof FLORA_SPECIES)[number];
export type SpeciesId = (typeof ALL_SPECIES)[number];

export const SPECIES_BY_DOMAIN: Record<
  LocomotionDomain,
  readonly AnimalSpeciesId[]
> = {
  terrestrial: TERRESTRIAL_SPECIES,
  aquatic: AQUATIC_SPECIES,
  amphibious: AMPHIBIOUS_SPECIES,
  aerial: AERIAL_SPECIES,
};

export type TrophicRole =
  | 'flora'
  | 'herbivore'
  | 'omnivore'
  | 'predator'
  | 'generalist'
  | 'aquatic';

export type SpeciesDef = {
  id: SpeciesId;
  role: TrophicRole;
  domain: LocomotionDomain;
  /** Base carrying-capacity count on the spherical patch before habitat modifiers. */
  baseCapacity: number;
  /** Initial population count spawned on a healthy default patch. */
  initialCount: number;
  /** Intrinsic growth / reproductive rate scale (per second). */
  birthRate: number;
  /** Baseline mortality / senescence rate (per second). */
  deathRate: number;
  /** Biomass / satiation rate when eating (per second). */
  eatRate: number;
  /** Base movement speed in tangent meters / second. */
  speed: number;
  /** Sensory detection radius in tangent meters. */
  sensoryRadius: number;
  /** Hunger accumulation per second when not eating. */
  hungerRate: number;
  /** Age in sim-seconds when juvenile reaches reproductive maturity. */
  maturityAge: number;
  /** Maximum lifespan in sim-seconds. */
  maxAge: number;
  /** Cooldown in sim-seconds between matings. */
  mateCooldown: number;
  /** True if this animal grazes/forages tile flora, berries, insects, or kelp. */
  eatFlora: boolean;
  /** Live animal prey hunted by this species. */
  preySpecies: readonly AnimalSpeciesId[];
  /** Combined trophic diet edges (flora + animal prey) for insights/food-web. */
  diet: readonly SpeciesId[];
  /**
   * Land cover an animal of this species is placed on, in a new world, as a migrant and by
   * the catch-up. Absent for the species the engine places by domain.
   */
  homeBiomes?: readonly BiomeType[];
  /** Relative habitat affinities (0–1). */
  habitat: {
    forest: number;
    water: number;
    flower: number;
    dirt: number;
    mountain?: number;
  };
};

export const SPECIES_DEFS: Record<SpeciesId, SpeciesDef> = {
  // --- Flora channels (derived from spatial tile grid) ---
  grass: {
    id: 'grass',
    role: 'flora',
    domain: 'terrestrial',
    baseCapacity: 140,
    initialCount: 95,
    birthRate: 0.35,
    deathRate: 0.04,
    eatRate: 0,
    speed: 0,
    sensoryRadius: 0,
    hungerRate: 0,
    maturityAge: 0,
    maxAge: 0,
    mateCooldown: 0,
    eatFlora: false,
    preySpecies: [],
    diet: [],
    habitat: { forest: 0.25, water: 0.15, flower: 0.35, dirt: 0.25 },
  },
  shrubs: {
    id: 'shrubs',
    role: 'flora',
    domain: 'terrestrial',
    baseCapacity: 75,
    initialCount: 48,
    birthRate: 0.2,
    deathRate: 0.03,
    eatRate: 0,
    speed: 0,
    sensoryRadius: 0,
    hungerRate: 0,
    maturityAge: 0,
    maxAge: 0,
    mateCooldown: 0,
    eatFlora: false,
    preySpecies: [],
    diet: [],
    habitat: { forest: 0.45, water: 0.1, flower: 0.2, dirt: 0.25 },
  },
  trees: {
    id: 'trees',
    role: 'flora',
    domain: 'terrestrial',
    baseCapacity: 60,
    initialCount: 38,
    birthRate: 0.08,
    deathRate: 0.02,
    eatRate: 0,
    speed: 0,
    sensoryRadius: 0,
    hungerRate: 0,
    maturityAge: 0,
    maxAge: 0,
    mateCooldown: 0,
    eatFlora: false,
    preySpecies: [],
    diet: [],
    habitat: { forest: 0.85, water: 0.1, flower: 0.05, dirt: 0.05 },
  },
  flowers: {
    id: 'flowers',
    role: 'flora',
    domain: 'terrestrial',
    baseCapacity: 65,
    initialCount: 42,
    birthRate: 0.28,
    deathRate: 0.05,
    eatRate: 0,
    speed: 0,
    sensoryRadius: 0,
    hungerRate: 0,
    maturityAge: 0,
    maxAge: 0,
    mateCooldown: 0,
    eatFlora: false,
    preySpecies: [],
    diet: [],
    habitat: { forest: 0.2, water: 0.15, flower: 0.7, dirt: 0.1 },
  },

  // --- Terrestrial (land-only; steers away from water & lava) ---
  rabbit: {
    id: 'rabbit',
    role: 'herbivore',
    domain: 'terrestrial',
    baseCapacity: 18,
    initialCount: 10,
    birthRate: 0.24,
    deathRate: 0.05,
    eatRate: 0.42,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.rabbit.speedsMps.cruise),
    sensoryRadius: 7.5,
    hungerRate: SPECIES_LIFE_HISTORY.rabbit.basalHungerRatePerSec,
    maturityAge: 14,
    maxAge: SPECIES_LIFE_HISTORY.rabbit.typicalLifespanDays * SECONDS_PER_SIM_DAY,
    mateCooldown: 15,
    eatFlora: true,
    preySpecies: [],
    diet: ['grass', 'flowers'],
    habitat: { forest: 0.25, water: 0.05, flower: 0.45, dirt: 0.2, mountain: 0.1 },
  },
  deer: {
    id: 'deer',
    role: 'herbivore',
    domain: 'terrestrial',
    baseCapacity: 11,
    initialCount: 6,
    birthRate: 0.16,
    deathRate: 0.04,
    eatRate: 0.48,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.deer.speedsMps.cruise),
    sensoryRadius: 9.0,
    hungerRate: SPECIES_LIFE_HISTORY.deer.basalHungerRatePerSec,
    maturityAge: 20,
    maxAge: SPECIES_LIFE_HISTORY.deer.typicalLifespanDays * SECONDS_PER_SIM_DAY,
    mateCooldown: 22,
    eatFlora: true,
    preySpecies: [],
    diet: ['grass', 'shrubs', 'trees'],
    habitat: { forest: 0.5, water: 0.05, flower: 0.25, dirt: 0.15, mountain: 0.15 },
  },
  fox: {
    id: 'fox',
    role: 'predator',
    domain: 'terrestrial',
    baseCapacity: 6,
    initialCount: 3,
    birthRate: 0.12,
    deathRate: 0.04,
    eatRate: 0.45,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.fox.speedsMps.cruise),
    sensoryRadius: 10.5,
    hungerRate: SPECIES_LIFE_HISTORY.fox.basalHungerRatePerSec,
    maturityAge: 22,
    maxAge: SPECIES_LIFE_HISTORY.fox.typicalLifespanDays * SECONDS_PER_SIM_DAY,
    mateCooldown: 26,
    eatFlora: true,
    preySpecies: ['rabbit', 'frog', 'bird', 'mouse', 'squirrel', 'marmot', 'stoat', 'adder'],
    diet: ['rabbit', 'frog', 'bird', 'mouse', 'squirrel', 'marmot', 'stoat', 'adder', 'shrubs'],
    habitat: { forest: 0.45, water: 0.05, flower: 0.25, dirt: 0.25, mountain: 0.15 },
  },
  wolf: {
    id: 'wolf',
    role: 'predator',
    domain: 'terrestrial',
    baseCapacity: 5,
    initialCount: 3,
    birthRate: 0.1,
    deathRate: 0.035,
    eatRate: 0.5,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.wolf.speedsMps.cruise),
    sensoryRadius: 12.0,
    hungerRate: SPECIES_LIFE_HISTORY.wolf.basalHungerRatePerSec,
    maturityAge: 25,
    maxAge: SPECIES_LIFE_HISTORY.wolf.typicalLifespanDays * SECONDS_PER_SIM_DAY,
    mateCooldown: 30,
    eatFlora: false,
    preySpecies: ['rabbit', 'deer', 'fox', 'marmot', 'boar', 'ibex', 'badger', 'lynx', 'wolverine'],
    diet: ['rabbit', 'deer', 'fox', 'marmot', 'boar', 'ibex', 'badger', 'lynx', 'wolverine'],
    habitat: { forest: 0.55, water: 0.05, flower: 0.15, dirt: 0.2, mountain: 0.25 },
  },
  bear: {
    id: 'bear',
    role: 'omnivore',
    domain: 'terrestrial',
    baseCapacity: 4,
    initialCount: 2,
    birthRate: 0.08,
    deathRate: 0.03,
    eatRate: 0.52,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.bear.speedsMps.cruise),
    sensoryRadius: 11.0,
    hungerRate: SPECIES_LIFE_HISTORY.bear.basalHungerRatePerSec,
    maturityAge: 28,
    maxAge: SPECIES_LIFE_HISTORY.bear.typicalLifespanDays * SECONDS_PER_SIM_DAY,
    mateCooldown: 34,
    eatFlora: true,
    preySpecies: ['fish', 'deer', 'rabbit', 'boar', 'ibex'],
    diet: ['fish', 'deer', 'rabbit', 'boar', 'ibex', 'shrubs', 'grass'],
    habitat: { forest: 0.55, water: 0.15, flower: 0.1, dirt: 0.15, mountain: 0.25 },
  },

  // --- Aquatic (water-only; steers away from land & lava) ---
  fish: {
    id: 'fish',
    role: 'aquatic',
    domain: 'aquatic',
    baseCapacity: 20,
    initialCount: 12,
    birthRate: 0.24,
    deathRate: 0.05,
    eatRate: 0.4,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.fish.speedsMps.cruise),
    sensoryRadius: 7.0,
    hungerRate: SPECIES_LIFE_HISTORY.fish.basalHungerRatePerSec,
    maturityAge: 13,
    maxAge: SPECIES_LIFE_HISTORY.fish.typicalLifespanDays * SECONDS_PER_SIM_DAY,
    mateCooldown: 14,
    eatFlora: true,
    preySpecies: [],
    diet: ['grass'],
    habitat: { forest: 0.0, water: 0.95, flower: 0.0, dirt: 0.0 },
  },

  // --- Amphibious (traverses both land and water; steers away from lava) ---
  turtle: {
    id: 'turtle',
    role: 'herbivore',
    domain: 'amphibious',
    baseCapacity: 8,
    initialCount: 4,
    birthRate: 0.11,
    deathRate: 0.025,
    eatRate: 0.36,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.turtle.speedsMps.cruise),
    sensoryRadius: 6.5,
    hungerRate: SPECIES_LIFE_HISTORY.turtle.basalHungerRatePerSec,
    maturityAge: 22,
    maxAge: SPECIES_LIFE_HISTORY.turtle.typicalLifespanDays * SECONDS_PER_SIM_DAY,
    mateCooldown: 26,
    eatFlora: true,
    preySpecies: [],
    diet: ['grass', 'flowers'],
    habitat: { forest: 0.1, water: 0.65, flower: 0.1, dirt: 0.15 },
  },
  crocodile: {
    id: 'crocodile',
    role: 'predator',
    domain: 'amphibious',
    baseCapacity: 4,
    initialCount: 2,
    birthRate: 0.08,
    deathRate: 0.03,
    eatRate: 0.52,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.crocodile.speedsMps.cruise),
    sensoryRadius: 10.0,
    hungerRate: SPECIES_LIFE_HISTORY.crocodile.basalHungerRatePerSec,
    maturityAge: 28,
    maxAge: SPECIES_LIFE_HISTORY.crocodile.typicalLifespanDays * SECONDS_PER_SIM_DAY,
    mateCooldown: 34,
    eatFlora: false,
    preySpecies: ['fish', 'frog', 'rabbit', 'turtle', 'deer'],
    diet: ['fish', 'frog', 'rabbit', 'turtle', 'deer'],
    habitat: { forest: 0.1, water: 0.65, flower: 0.05, dirt: 0.2 },
  },
  frog: {
    id: 'frog',
    role: 'herbivore',
    domain: 'amphibious',
    baseCapacity: 13,
    initialCount: 7,
    birthRate: 0.22,
    deathRate: 0.05,
    eatRate: 0.35,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.frog.speedsMps.cruise),
    sensoryRadius: 6.5,
    hungerRate: SPECIES_LIFE_HISTORY.frog.basalHungerRatePerSec,
    maturityAge: 14,
    maxAge: SPECIES_LIFE_HISTORY.frog.typicalLifespanDays * SECONDS_PER_SIM_DAY,
    mateCooldown: 15,
    eatFlora: true,
    preySpecies: [],
    diet: ['grass', 'flowers'],
    habitat: { forest: 0.2, water: 0.55, flower: 0.2, dirt: 0.05 },
  },

  // --- Aerial (flies over land, mountains, and water; perches safely; avoids lava) ---
  bird: {
    id: 'bird',
    role: 'generalist',
    domain: 'aerial',
    baseCapacity: 13,
    initialCount: 7,
    birthRate: 0.2,
    deathRate: 0.045,
    eatRate: 0.36,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.bird.speedsMps.cruise),
    sensoryRadius: 9.5,
    hungerRate: SPECIES_LIFE_HISTORY.bird.basalHungerRatePerSec,
    maturityAge: 15,
    maxAge: SPECIES_LIFE_HISTORY.bird.typicalLifespanDays * SECONDS_PER_SIM_DAY,
    mateCooldown: 17,
    eatFlora: true,
    preySpecies: [],
    diet: ['grass', 'flowers', 'shrubs'],
    habitat: { forest: 0.45, water: 0.1, flower: 0.35, dirt: 0.1, mountain: 0.2 },
  },
  falcon: {
    id: 'falcon',
    role: 'predator',
    domain: 'aerial',
    baseCapacity: 4,
    initialCount: 2,
    birthRate: 0.09,
    deathRate: 0.035,
    eatRate: 0.48,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.falcon.speedsMps.cruise),
    sensoryRadius: 14.0,
    hungerRate: SPECIES_LIFE_HISTORY.falcon.basalHungerRatePerSec,
    maturityAge: 24,
    maxAge: SPECIES_LIFE_HISTORY.falcon.typicalLifespanDays * SECONDS_PER_SIM_DAY,
    mateCooldown: 28,
    eatFlora: false,
    preySpecies: ['rabbit', 'bird', 'frog', 'squirrel', 'stoat'],
    diet: ['rabbit', 'bird', 'frog', 'squirrel', 'stoat'],
    habitat: { forest: 0.3, water: 0.05, flower: 0.25, dirt: 0.2, mountain: 0.45 },
  },
  ...MARINE_SPECIES_DEFS,
  ...LAND_FAUNA_DEFS,
};

const ANIMAL_SET = new Set<string>(ANIMAL_SPECIES);

export function isAnimalSpecies(id: string): id is AnimalSpeciesId {
  return ANIMAL_SET.has(id);
}

/** Reverse lookup: which predators hunt a given animal species. */
export const PREDATORS_BY_PREY: Record<
  AnimalSpeciesId,
  readonly AnimalSpeciesId[]
> = (() => {
  const map = {} as Record<AnimalSpeciesId, AnimalSpeciesId[]>;
  for (const id of ANIMAL_SPECIES) map[id] = [];
  for (const predatorId of ANIMAL_SPECIES) {
    for (const preyId of SPECIES_DEFS[predatorId].preySpecies) {
      map[preyId].push(predatorId);
    }
  }
  return map;
})();

/** Who-eats-whom edges for insights / debug. */
export function foodWebEdges(): { predator: SpeciesId; prey: SpeciesId }[] {
  const edges: { predator: SpeciesId; prey: SpeciesId }[] = [];
  for (const def of Object.values(SPECIES_DEFS)) {
    for (const prey of def.diet) {
      edges.push({ predator: def.id, prey });
    }
  }
  return edges;
}
