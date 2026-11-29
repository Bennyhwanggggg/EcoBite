import {
  metersPerSecToSimSpeed,
  SPECIES_LOCOMOTION_PROFILES,
} from './locomotion';

/**
 * EcoBite v2 species & trophic graph — 14 animal species across 4 locomotion
 * domains + 4 flora stock channels. Exact IDs shared with render + UI workers.
 */

export const LOCOMOTION_DOMAINS = [
  'terrestrial',
  'aquatic',
  'amphibious',
  'aerial',
] as const;

export type LocomotionDomain = (typeof LOCOMOTION_DOMAINS)[number];

export const TERRESTRIAL_SPECIES = [
  'rabbit',
  'deer',
  'fox',
  'wolf',
  'bear',
] as const;

export const AQUATIC_SPECIES = ['fish', 'dolphin', 'shark'] as const;

export const AMPHIBIOUS_SPECIES = ['turtle', 'crocodile', 'frog'] as const;

export const AERIAL_SPECIES = ['bird', 'falcon', 'seagull'] as const;

export const ANIMAL_SPECIES = [
  ...TERRESTRIAL_SPECIES,
  ...AQUATIC_SPECIES,
  ...AMPHIBIOUS_SPECIES,
  ...AERIAL_SPECIES,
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
    hungerRate: 0.014,
    maturityAge: 14,
    maxAge: 175,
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
    hungerRate: 0.012,
    maturityAge: 20,
    maxAge: 230,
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
    hungerRate: 0.01,
    maturityAge: 22,
    maxAge: 220,
    mateCooldown: 26,
    eatFlora: false,
    preySpecies: ['rabbit', 'frog', 'bird'],
    diet: ['rabbit', 'frog', 'bird'],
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
    hungerRate: 0.009,
    maturityAge: 25,
    maxAge: 250,
    mateCooldown: 30,
    eatFlora: false,
    preySpecies: ['rabbit', 'deer', 'fox'],
    diet: ['rabbit', 'deer', 'fox'],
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
    hungerRate: 0.0085,
    maturityAge: 28,
    maxAge: 290,
    mateCooldown: 34,
    eatFlora: true,
    preySpecies: ['fish', 'deer', 'rabbit'],
    diet: ['fish', 'deer', 'rabbit', 'shrubs', 'grass'],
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
    hungerRate: 0.012,
    maturityAge: 13,
    maxAge: 170,
    mateCooldown: 14,
    eatFlora: true,
    preySpecies: [],
    diet: ['grass'],
    habitat: { forest: 0.0, water: 0.95, flower: 0.0, dirt: 0.0 },
  },
  dolphin: {
    id: 'dolphin',
    role: 'predator',
    domain: 'aquatic',
    baseCapacity: 5,
    initialCount: 3,
    birthRate: 0.1,
    deathRate: 0.035,
    eatRate: 0.48,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.dolphin.speedsMps.cruise),
    sensoryRadius: 11.0,
    hungerRate: 0.009,
    maturityAge: 24,
    maxAge: 260,
    mateCooldown: 28,
    eatFlora: false,
    preySpecies: ['fish'],
    diet: ['fish'],
    habitat: { forest: 0.0, water: 0.95, flower: 0.0, dirt: 0.0 },
  },
  shark: {
    id: 'shark',
    role: 'predator',
    domain: 'aquatic',
    baseCapacity: 3,
    initialCount: 2,
    birthRate: 0.07,
    deathRate: 0.03,
    eatRate: 0.55,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.shark.speedsMps.cruise),
    sensoryRadius: 12.5,
    hungerRate: 0.008,
    maturityAge: 30,
    maxAge: 310,
    mateCooldown: 36,
    eatFlora: false,
    preySpecies: ['fish', 'dolphin', 'turtle'],
    diet: ['fish', 'dolphin', 'turtle'],
    habitat: { forest: 0.0, water: 1.0, flower: 0.0, dirt: 0.0 },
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
    hungerRate: 0.008,
    maturityAge: 22,
    maxAge: 320,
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
    hungerRate: 0.008,
    maturityAge: 28,
    maxAge: 300,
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
    hungerRate: 0.012,
    maturityAge: 14,
    maxAge: 165,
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
    hungerRate: 0.012,
    maturityAge: 15,
    maxAge: 185,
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
    hungerRate: 0.0095,
    maturityAge: 24,
    maxAge: 250,
    mateCooldown: 28,
    eatFlora: false,
    preySpecies: ['rabbit', 'bird', 'frog'],
    diet: ['rabbit', 'bird', 'frog'],
    habitat: { forest: 0.3, water: 0.05, flower: 0.25, dirt: 0.2, mountain: 0.45 },
  },
  seagull: {
    id: 'seagull',
    role: 'generalist',
    domain: 'aerial',
    baseCapacity: 8,
    initialCount: 5,
    birthRate: 0.15,
    deathRate: 0.04,
    eatRate: 0.42,
    speed: metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES.seagull.speedsMps.cruise),
    sensoryRadius: 11.5,
    hungerRate: 0.0105,
    maturityAge: 18,
    maxAge: 215,
    mateCooldown: 21,
    eatFlora: true,
    preySpecies: ['fish', 'frog'],
    diet: ['fish', 'frog', 'grass'],
    habitat: { forest: 0.05, water: 0.7, flower: 0.05, dirt: 0.2, mountain: 0.1 },
  },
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
