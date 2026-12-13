import type { AgeSpeedCurve, SpeciesBehaviourProfile } from '../behaviour';
import type { FloraLayer } from '../types';
import type { LandFaunaId } from './ids';

const MAMMAL_AGE: AgeSpeedCurve = { juvenileSpeed: 0.62, elderFrom: 0.7, elderSpeed: 0.75 };
const REPTILE_AGE: AgeSpeedCurve = { juvenileSpeed: 0.7, elderFrom: 0.85, elderSpeed: 0.92 };

const GROUND: readonly FloraLayer[] = ['herb_flower', 'grass_bamboo', 'ground_fern_moss'];
const GROUND_AND_SHRUB: readonly FloraLayer[] = [...GROUND, 'shrub'];
/** Shrubs and the mast and windfall under a tree. */
const GROUND_SHRUB_AND_MAST: readonly FloraLayer[] = [...GROUND_AND_SHRUB, 'canopy'];

/**
 * How the newer land animals hunt, flee and forage. Diets are what each species eats in the
 * wild, kept to the plants the world has: acorns are the only nut, and insects, worms and
 * snails are found at flowering plants and damp ground cover.
 */
export const LAND_FAUNA_BEHAVIOUR: Record<LandFaunaId, SpeciesBehaviourProfile> = {
  mouse: {
    id: 'mouse',
    flee: { alertRangeM: 30, safeRangeM: 45 },
    forage: {
      satietyThreshold: 0.6,
      sensingRangeM: 25,
      mode: 'plants',
      parts: { seeds: 1, fruit: 0.7, invertebrates: 0.5, roots: 0.3, grass: 0.2 },
      layers: GROUND_SHRUB_AND_MAST,
    },
    ageSpeed: MAMMAL_AGE,
  },
  squirrel: {
    id: 'squirrel',
    flee: { alertRangeM: 50, safeRangeM: 70 },
    forage: {
      satietyThreshold: 0.6,
      sensingRangeM: 60,
      mode: 'plants',
      parts: { seeds: 1, fruit: 0.6, flowers: 0.2, foliage: 0.2 },
      layers: ['canopy', 'climber', 'shrub'],
    },
    ageSpeed: MAMMAL_AGE,
  },
  marmot: {
    id: 'marmot',
    flee: { alertRangeM: 90, safeRangeM: 110 },
    forage: {
      satietyThreshold: 0.55,
      sensingRangeM: 50,
      mode: 'plants',
      parts: { foliage: 1, flowers: 0.9, grass: 0.8, roots: 0.3, seeds: 0.2 },
      layers: GROUND,
      toleratesToxicFoliage: true,
    },
    ageSpeed: MAMMAL_AGE,
  },
  hedgehog: {
    id: 'hedgehog',
    // It does not run from danger. It curls up where it stands.
    flee: { alertRangeM: 8, safeRangeM: 12 },
    forage: {
      satietyThreshold: 0.6,
      sensingRangeM: 20,
      mode: 'plants',
      parts: { invertebrates: 1, fruit: 0.3 },
      layers: GROUND_AND_SHRUB,
    },
    ageSpeed: MAMMAL_AGE,
  },
  stoat: {
    id: 'stoat',
    hunt: {
      satietyThreshold: 0.7,
      sensingRangeM: 60,
      maxChaseSec: 20,
      restAfterChaseSec: 10,
      strike: 'bite',
    },
    flee: { alertRangeM: 45, safeRangeM: 70 },
    ageSpeed: MAMMAL_AGE,
  },
  badger: {
    id: 'badger',
    hunt: {
      satietyThreshold: 0.5,
      sensingRangeM: 30,
      maxChaseSec: 8,
      restAfterChaseSec: 20,
      strike: 'grab',
    },
    flee: { alertRangeM: 35, safeRangeM: 50 },
    forage: {
      satietyThreshold: 0.65,
      sensingRangeM: 40,
      mode: 'plants',
      parts: { invertebrates: 1, fruit: 0.6, roots: 0.5, seeds: 0.4, grass: 0.1 },
      layers: GROUND_SHRUB_AND_MAST,
    },
    ageSpeed: MAMMAL_AGE,
  },
  wolverine: {
    id: 'wolverine',
    hunt: {
      satietyThreshold: 0.6,
      sensingRangeM: 110,
      maxChaseSec: 30,
      restAfterChaseSec: 30,
      strike: 'bite',
    },
    flee: { alertRangeM: 40, safeRangeM: 60 },
    forage: {
      satietyThreshold: 0.45,
      sensingRangeM: 60,
      mode: 'plants',
      parts: { fruit: 0.5, invertebrates: 0.3 },
      layers: ['shrub', 'herb_flower'],
    },
    ageSpeed: MAMMAL_AGE,
  },
  lynx: {
    id: 'lynx',
    hunt: {
      satietyThreshold: 0.65,
      sensingRangeM: 100,
      maxChaseSec: 8,
      restAfterChaseSec: 30,
      strike: 'pounce',
    },
    flee: { alertRangeM: 60, safeRangeM: 90 },
    ageSpeed: MAMMAL_AGE,
  },
  boar: {
    id: 'boar',
    hunt: {
      satietyThreshold: 0.45,
      sensingRangeM: 25,
      maxChaseSec: 6,
      restAfterChaseSec: 20,
      strike: 'grab',
    },
    flee: { alertRangeM: 60, safeRangeM: 90 },
    forage: {
      satietyThreshold: 0.65,
      sensingRangeM: 60,
      mode: 'plants',
      parts: { roots: 1, seeds: 1, fruit: 0.8, invertebrates: 0.7, grass: 0.5, foliage: 0.4 },
      layers: [...GROUND_SHRUB_AND_MAST, 'emergent_wetland'],
    },
    ageSpeed: MAMMAL_AGE,
  },
  ibex: {
    id: 'ibex',
    flee: { alertRangeM: 100, safeRangeM: 120 },
    forage: {
      satietyThreshold: 0.55,
      sensingRangeM: 80,
      mode: 'plants',
      parts: { grass: 1, foliage: 0.8, flowers: 0.4, seeds: 0.1 },
      layers: GROUND_AND_SHRUB,
    },
    ageSpeed: MAMMAL_AGE,
  },
  bison: {
    id: 'bison',
    flee: { alertRangeM: 50, safeRangeM: 70 },
    forage: {
      satietyThreshold: 0.5,
      sensingRangeM: 75,
      mode: 'plants',
      parts: { grass: 1, foliage: 0.35, seeds: 0.1 },
      layers: GROUND_AND_SHRUB,
    },
    ageSpeed: MAMMAL_AGE,
  },
  tortoise: {
    id: 'tortoise',
    // It draws into its shell.
    flee: { alertRangeM: 6, safeRangeM: 8 },
    forage: {
      satietyThreshold: 0.5,
      sensingRangeM: 15,
      mode: 'plants',
      parts: { foliage: 1, flowers: 0.8, grass: 0.6, fruit: 0.3 },
      layers: GROUND,
    },
    ageSpeed: REPTILE_AGE,
  },
  adder: {
    id: 'adder',
    hunt: {
      satietyThreshold: 0.55,
      sensingRangeM: 12,
      maxChaseSec: 4,
      restAfterChaseSec: 35,
      strike: 'lunge',
    },
    flee: { alertRangeM: 10, safeRangeM: 15 },
    ageSpeed: REPTILE_AGE,
  },
};
