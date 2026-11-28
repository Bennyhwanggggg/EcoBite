/**
 * Species + trophic graph aligned with PRD content table (§2.6 / §2.9).
 * ≥6 animals + flora stocks; land metrics live on LandCover.
 */

export const ANIMAL_SPECIES = [
  'rabbit',
  'deer',
  'fish',
  'wolf',
  'bear',
  'bird',
  'falcon',
  'seagull',
] as const;

export const FLORA_SPECIES = ['grass', 'shrubs', 'trees', 'flowers'] as const;

export const ALL_SPECIES = [...FLORA_SPECIES, ...ANIMAL_SPECIES] as const;

export type AnimalSpeciesId = (typeof ANIMAL_SPECIES)[number];
export type FloraSpeciesId = (typeof FLORA_SPECIES)[number];
export type SpeciesId = (typeof ALL_SPECIES)[number];

export type TrophicRole =
  | 'flora'
  | 'herbivore'
  | 'predator'
  | 'generalist'
  | 'aquatic';

export type SpeciesDef = {
  id: SpeciesId;
  role: TrophicRole;
  /** Base carrying-capacity scale before habitat modifiers. */
  baseCapacity: number;
  /** Intrinsic growth / birth when well-fed (per second). */
  birthRate: number;
  /** Baseline mortality (per second). */
  deathRate: number;
  /** Max biomass eaten per individual per second. */
  eatRate: number;
  /** Prey / plant species this consumer eats (empty for flora). */
  diet: readonly SpeciesId[];
  /** How strongly water / forest / flower cover matter (0–1). */
  habitat: {
    forest: number;
    water: number;
    flower: number;
    dirt: number;
  };
};

export const SPECIES_DEFS: Record<SpeciesId, SpeciesDef> = {
  grass: {
    id: 'grass',
    role: 'flora',
    baseCapacity: 120,
    birthRate: 0.35,
    deathRate: 0.05,
    eatRate: 0,
    diet: [],
    habitat: { forest: 0.2, water: 0.15, flower: 0.1, dirt: 0.4 },
  },
  shrubs: {
    id: 'shrubs',
    role: 'flora',
    baseCapacity: 70,
    birthRate: 0.2,
    deathRate: 0.04,
    eatRate: 0,
    diet: [],
    habitat: { forest: 0.45, water: 0.1, flower: 0.15, dirt: 0.25 },
  },
  trees: {
    id: 'trees',
    role: 'flora',
    baseCapacity: 50,
    birthRate: 0.08,
    deathRate: 0.02,
    eatRate: 0,
    diet: [],
    habitat: { forest: 0.85, water: 0.15, flower: 0.05, dirt: 0.05 },
  },
  flowers: {
    id: 'flowers',
    role: 'flora',
    baseCapacity: 60,
    birthRate: 0.28,
    deathRate: 0.06,
    eatRate: 0,
    diet: [],
    habitat: { forest: 0.2, water: 0.15, flower: 0.7, dirt: 0.15 },
  },
  rabbit: {
    id: 'rabbit',
    role: 'herbivore',
    baseCapacity: 40,
    birthRate: 0.22,
    deathRate: 0.08,
    eatRate: 0.55,
    diet: ['grass', 'flowers'],
    habitat: { forest: 0.25, water: 0.1, flower: 0.35, dirt: 0.25 },
  },
  deer: {
    id: 'deer',
    role: 'herbivore',
    baseCapacity: 22,
    birthRate: 0.12,
    deathRate: 0.06,
    eatRate: 0.7,
    diet: ['grass', 'shrubs', 'trees'],
    habitat: { forest: 0.55, water: 0.15, flower: 0.15, dirt: 0.15 },
  },
  fish: {
    id: 'fish',
    role: 'aquatic',
    baseCapacity: 35,
    birthRate: 0.18,
    deathRate: 0.07,
    eatRate: 0.4,
    diet: ['grass'],
    habitat: { forest: 0.05, water: 0.9, flower: 0.05, dirt: 0 },
  },
  wolf: {
    id: 'wolf',
    role: 'predator',
    baseCapacity: 10,
    birthRate: 0.08,
    deathRate: 0.05,
    eatRate: 0.35,
    diet: ['rabbit', 'deer'],
    habitat: { forest: 0.55, water: 0.1, flower: 0.1, dirt: 0.25 },
  },
  bear: {
    id: 'bear',
    role: 'predator',
    baseCapacity: 6,
    birthRate: 0.05,
    deathRate: 0.04,
    eatRate: 0.4,
    diet: ['fish', 'deer', 'rabbit'],
    habitat: { forest: 0.5, water: 0.3, flower: 0.05, dirt: 0.15 },
  },
  bird: {
    id: 'bird',
    role: 'generalist',
    baseCapacity: 28,
    birthRate: 0.16,
    deathRate: 0.07,
    eatRate: 0.3,
    diet: ['grass', 'flowers', 'rabbit'],
    habitat: { forest: 0.35, water: 0.15, flower: 0.35, dirt: 0.15 },
  },
  falcon: {
    id: 'falcon',
    role: 'predator',
    baseCapacity: 8,
    birthRate: 0.07,
    deathRate: 0.05,
    eatRate: 0.28,
    diet: ['bird', 'rabbit'],
    habitat: { forest: 0.25, water: 0.1, flower: 0.2, dirt: 0.3 },
  },
  seagull: {
    id: 'seagull',
    role: 'generalist',
    baseCapacity: 18,
    birthRate: 0.14,
    deathRate: 0.06,
    eatRate: 0.32,
    diet: ['fish', 'grass'],
    habitat: { forest: 0.05, water: 0.75, flower: 0.05, dirt: 0.15 },
  },
};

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
