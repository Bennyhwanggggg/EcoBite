/**
 * How each animal hunts, flees and forages, and how fast it can move right now.
 *
 * One record per species (`SPECIES_BEHAVIOUR`) holds the thresholds and ranges the engine
 * reads. A new species needs an entry here; `docs/world-ecology-rules.md` ("Hunting and
 * foraging") gives the rules and their sources.
 */

import { LAND_FAUNA_BEHAVIOUR } from './landFauna/behaviour';
import { getSpeciesLifeHistory } from './lifeHistory';
import { DEFAULT_METERS_PER_SIM_UNIT } from './locomotion';
import { ANIMAL_SPECIES, SPECIES_DEFS, type AnimalSpeciesId } from './species';
import type { FloraLayer } from './types';

/** Metres to simulation units (one unit is 8.4 m on the ground). */
export function metersToSimUnits(meters: number): number {
  return meters / DEFAULT_METERS_PER_SIM_UNIT;
}

/** What an animal is doing, for the inspect card and the renderer's poses. */
export const ANIMAL_ACTIVITIES = [
  'resting',
  'roaming',
  'foraging',
  'grazing',
  'browsing',
  'eating',
  'drinking',
  'stalking',
  'chasing',
  'pouncing',
  'feeding',
  'fleeing',
  'courting',
  'dying',
] as const;

export type AnimalActivity = (typeof ANIMAL_ACTIVITIES)[number];

/** Plant food by the part eaten. `invertebrates` are the insects, worms and snails found at flowers and in wet cover. */
export const FORAGE_PARTS = [
  'grass',
  'foliage',
  'flowers',
  'fruit',
  'seeds',
  'roots',
  'invertebrates',
] as const;

export type ForagePart = (typeof FORAGE_PARTS)[number];

/** The final move onto prey. A `pounce` is drawn as a high arcing leap, the others as a low lunge. */
export type StrikeStyle = 'pounce' | 'bite' | 'lunge' | 'stoop' | 'grab' | 'ram';

export type HuntProfile = {
  /** Looks for prey once satiety is at or below this (0 to 1). Above it prey is ignored. */
  satietyThreshold: number;
  /** Distance at which it notices prey, in metres. */
  sensingRangeM: number;
  /** Longest a hunt lasts from first notice to giving up, in seconds. */
  maxChaseSec: number;
  /** Rest after a failed hunt before it hunts again, in seconds. */
  restAfterChaseSec: number;
  strike: StrikeStyle;
};

export type FleeProfile = {
  /** Distance at which it notices a predator that is hunting, in metres. */
  alertRangeM: number;
  /** It keeps running until the predator is this far behind, in metres. */
  safeRangeM: number;
};

export type ForageProfile = {
  /** Looks for plant food once satiety is at or below this (0 to 1). */
  satietyThreshold: number;
  /** Distance at which it finds a plant worth walking to, in metres. */
  sensingRangeM: number;
  /**
   * `plants` walks to a particular plant and eats the listed parts from it. `tile` goes to
   * the richest tile in range and grazes what it carries, as the pond and sea animals do;
   * what they take from each water plant is set in `flora.ts`, and `parts` and `layers`
   * only describe it.
   */
  mode: 'plants' | 'tile';
  /** Preference from 0 to 1 for each plant part it really eats. A part left out is never eaten. */
  parts: Partial<Record<ForagePart, number>>;
  /** Plant layers it can reach. */
  layers: readonly FloraLayer[];
  /** True for the few animals that eat plants with toxic foliage. */
  toleratesToxicFoliage?: boolean;
};

export type AgeSpeedCurve = {
  /** Speed of a newborn as a share of an adult's. Rises to 1 at maturity. */
  juvenileSpeed: number;
  /** Share of its life expectancy after which it slows. */
  elderFrom: number;
  /** Speed at the end of its life expectancy as a share of its prime. */
  elderSpeed: number;
};

export type SpeciesBehaviourProfile = {
  id: AnimalSpeciesId;
  /** Absent for animals that never hunt. Prey are listed in `SPECIES_DEFS[id].preySpecies`. */
  hunt?: HuntProfile;
  flee: FleeProfile;
  /** Absent for animals that eat no plant food. */
  forage?: ForageProfile;
  ageSpeed: AgeSpeedCurve;
};

const LAND_PLANT_LAYERS: readonly FloraLayer[] = [
  'herb_flower',
  'grass_bamboo',
  'ground_fern_moss',
  'shrub',
];

const WOODLAND_LAYERS: readonly FloraLayer[] = [...LAND_PLANT_LAYERS, 'canopy', 'climber'];

const WETLAND_LAYERS: readonly FloraLayer[] = [
  'emergent_wetland',
  'floating_aquatic',
  'submerged_aquatic',
];

const MAMMAL_AGE: AgeSpeedCurve = { juvenileSpeed: 0.62, elderFrom: 0.7, elderSpeed: 0.75 };
const BIRD_AGE: AgeSpeedCurve = { juvenileSpeed: 0.7, elderFrom: 0.8, elderSpeed: 0.88 };
const REPTILE_AGE: AgeSpeedCurve = { juvenileSpeed: 0.7, elderFrom: 0.85, elderSpeed: 0.92 };
const FISH_AGE: AgeSpeedCurve = { juvenileSpeed: 0.68, elderFrom: 0.8, elderSpeed: 0.85 };

const M = DEFAULT_METERS_PER_SIM_UNIT;

/** Flight distances for an animal the table below does not tune by hand. */
function defaultFlee(id: AnimalSpeciesId): FleeProfile {
  const alert =
    SPECIES_DEFS[id].sensoryRadius * getSpeciesLifeHistory(id).fleeDetectionFraction * M;
  return { alertRangeM: Math.round(alert), safeRangeM: Math.round(alert * 1.8) };
}

/** Sea animals keep the ranges they had: they graze the water column and chase within sight. */
function marineProfile(
  id: AnimalSpeciesId,
  ageSpeed: AgeSpeedCurve,
  hunt?: Pick<HuntProfile, 'maxChaseSec' | 'restAfterChaseSec' | 'strike' | 'satietyThreshold'>,
): SpeciesBehaviourProfile {
  const def = SPECIES_DEFS[id];
  const sensing = Math.round(def.sensoryRadius * M);
  return {
    id,
    hunt:
      hunt && def.preySpecies.length > 0 ? { ...hunt, sensingRangeM: sensing } : undefined,
    flee: defaultFlee(id),
    forage: def.eatFlora
      ? {
          satietyThreshold: def.preySpecies.length > 0 ? 0.58 : 0.82,
          sensingRangeM: sensing,
          mode: 'tile',
          parts: { foliage: 1 },
          layers: ['marine_foundation'],
        }
      : undefined,
    ageSpeed,
  };
}

export const SPECIES_BEHAVIOUR: Record<AnimalSpeciesId, SpeciesBehaviourProfile> = {
  // --- Land ---
  rabbit: {
    id: 'rabbit',
    flee: { alertRangeM: 30, safeRangeM: 60 },
    forage: {
      satietyThreshold: 0.7,
      sensingRangeM: 63,
      mode: 'plants',
      parts: { grass: 1, foliage: 0.8, flowers: 0.4, roots: 0.1 },
      layers: LAND_PLANT_LAYERS,
    },
    ageSpeed: MAMMAL_AGE,
  },
  deer: {
    id: 'deer',
    flee: { alertRangeM: 45, safeRangeM: 85 },
    forage: {
      satietyThreshold: 0.7,
      sensingRangeM: 76,
      mode: 'plants',
      parts: { foliage: 1, seeds: 0.65, fruit: 0.6, grass: 0.35, flowers: 0.3 },
      layers: WOODLAND_LAYERS,
    },
    ageSpeed: MAMMAL_AGE,
  },
  fox: {
    id: 'fox',
    hunt: {
      satietyThreshold: 0.65,
      sensingRangeM: 88,
      maxChaseSec: 25,
      restAfterChaseSec: 10,
      strike: 'pounce',
    },
    flee: { alertRangeM: 40, safeRangeM: 75 },
    forage: {
      satietyThreshold: 0.5,
      sensingRangeM: 70,
      mode: 'plants',
      parts: { fruit: 0.8, invertebrates: 0.4 },
      layers: WOODLAND_LAYERS,
    },
    ageSpeed: MAMMAL_AGE,
  },
  wolf: {
    id: 'wolf',
    hunt: {
      satietyThreshold: 0.55,
      sensingRangeM: 101,
      maxChaseSec: 45,
      restAfterChaseSec: 20,
      strike: 'bite',
    },
    flee: defaultFlee('wolf'),
    ageSpeed: MAMMAL_AGE,
  },
  bear: {
    id: 'bear',
    hunt: {
      satietyThreshold: 0.6,
      sensingRangeM: 92,
      maxChaseSec: 20,
      restAfterChaseSec: 20,
      strike: 'ram',
    },
    flee: defaultFlee('bear'),
    forage: {
      satietyThreshold: 0.65,
      sensingRangeM: 92,
      mode: 'plants',
      parts: { fruit: 1, seeds: 0.8, roots: 0.65, foliage: 0.35, grass: 0.3 },
      layers: [...WOODLAND_LAYERS, 'emergent_wetland'],
    },
    ageSpeed: MAMMAL_AGE,
  },

  // --- Fresh water ---
  fish: {
    id: 'fish',
    flee: defaultFlee('fish'),
    forage: {
      satietyThreshold: 0.82,
      sensingRangeM: 59,
      mode: 'tile',
      parts: { foliage: 0.95, seeds: 0.4 },
      layers: WETLAND_LAYERS,
    },
    ageSpeed: FISH_AGE,
  },
  turtle: {
    id: 'turtle',
    flee: { alertRangeM: 23, safeRangeM: 40 },
    forage: {
      satietyThreshold: 0.82,
      sensingRangeM: 55,
      mode: 'tile',
      parts: { foliage: 1, roots: 0.55, fruit: 0.5, grass: 0.45, invertebrates: 0.2 },
      layers: [...WETLAND_LAYERS, 'herb_flower', 'grass_bamboo', 'ground_fern_moss'],
    },
    ageSpeed: REPTILE_AGE,
  },
  crocodile: {
    id: 'crocodile',
    hunt: {
      satietyThreshold: 0.45,
      sensingRangeM: 84,
      maxChaseSec: 14,
      restAfterChaseSec: 30,
      strike: 'lunge',
    },
    flee: defaultFlee('crocodile'),
    ageSpeed: REPTILE_AGE,
  },
  frog: {
    id: 'frog',
    flee: { alertRangeM: 25, safeRangeM: 45 },
    forage: {
      satietyThreshold: 0.82,
      sensingRangeM: 55,
      mode: 'tile',
      parts: { invertebrates: 1 },
      layers: [
        'herb_flower',
        'grass_bamboo',
        'ground_fern_moss',
        'emergent_wetland',
        'floating_aquatic',
      ],
    },
    ageSpeed: REPTILE_AGE,
  },

  // --- Air ---
  bird: {
    id: 'bird',
    flee: { alertRangeM: 38, safeRangeM: 70 },
    forage: {
      satietyThreshold: 0.7,
      sensingRangeM: 80,
      mode: 'plants',
      parts: { fruit: 1, invertebrates: 0.9, seeds: 0.5, grass: 0.1 },
      layers: WOODLAND_LAYERS,
    },
    ageSpeed: BIRD_AGE,
  },
  falcon: {
    id: 'falcon',
    hunt: {
      satietyThreshold: 0.6,
      sensingRangeM: 118,
      maxChaseSec: 25,
      restAfterChaseSec: 12,
      strike: 'stoop',
    },
    flee: defaultFlee('falcon'),
    ageSpeed: BIRD_AGE,
  },

  // --- Sea ---
  clownfish: marineProfile('clownfish', FISH_AGE),
  sardine: marineProfile('sardine', FISH_AGE),
  shore_crab: marineProfile('shore_crab', REPTILE_AGE),
  moon_jellyfish: marineProfile('moon_jellyfish', FISH_AGE),
  common_octopus: marineProfile('common_octopus', FISH_AGE, {
    satietyThreshold: 0.6,
    maxChaseSec: 12,
    restAfterChaseSec: 15,
    strike: 'grab',
  }),
  sea_turtle: marineProfile('sea_turtle', REPTILE_AGE, {
    satietyThreshold: 0.55,
    maxChaseSec: 20,
    restAfterChaseSec: 15,
    strike: 'bite',
  }),
  manta_ray: marineProfile('manta_ray', FISH_AGE),
  sea_otter: marineProfile('sea_otter', MAMMAL_AGE, {
    satietyThreshold: 0.65,
    maxChaseSec: 20,
    restAfterChaseSec: 12,
    strike: 'grab',
  }),
  dolphin: marineProfile('dolphin', MAMMAL_AGE, {
    satietyThreshold: 0.6,
    maxChaseSec: 30,
    restAfterChaseSec: 15,
    strike: 'bite',
  }),
  shark: marineProfile('shark', FISH_AGE, {
    satietyThreshold: 0.5,
    maxChaseSec: 25,
    restAfterChaseSec: 25,
    strike: 'bite',
  }),
  humpback_whale: marineProfile('humpback_whale', MAMMAL_AGE, {
    satietyThreshold: 0.55,
    maxChaseSec: 25,
    restAfterChaseSec: 25,
    strike: 'lunge',
  }),
  seagull: marineProfile('seagull', BIRD_AGE, {
    satietyThreshold: 0.6,
    maxChaseSec: 20,
    restAfterChaseSec: 12,
    strike: 'stoop',
  }),

  // --- Land animals added later ---
  ...LAND_FAUNA_BEHAVIOUR,
};

export function getSpeciesBehaviour(speciesId: AnimalSpeciesId): SpeciesBehaviourProfile {
  return SPECIES_BEHAVIOUR[speciesId] ?? SPECIES_BEHAVIOUR.deer;
}

/** Hunger (1 minus satiety) at which a hunter starts to look for prey. */
export function huntHungerThreshold(speciesId: AnimalSpeciesId): number {
  const hunt = getSpeciesBehaviour(speciesId).hunt;
  return hunt ? 1 - hunt.satietyThreshold : Infinity;
}

/** Hunger at which a plant eater starts to look for food. */
export function forageHungerThreshold(speciesId: AnimalSpeciesId): number {
  const forage = getSpeciesBehaviour(speciesId).forage;
  return forage ? 1 - forage.satietyThreshold : Infinity;
}

/** A plant eater that has started a meal keeps eating until its hunger is down to this. */
export const SATED_HUNGER = 0.1;

/** Decisions are spread over this many steps, a fifth of a second, so a step never asks every animal to look around. */
export const PERCEPTION_STRIDE = 4;

/** A predator that is not hunting is noticed at this share of the alert range. */
export const CALM_PREDATOR_ALERT_FRACTION = 0.55;

/** A hunter still walking in is noticed at this share of the alert range. Once it charges it is noticed at the full range. */
export const STALKING_PREDATOR_ALERT_FRACTION = 0.7;

/** An animal with its head down eating notices a predator at this share of its usual range. */
export const EATING_ALERT_FRACTION = 0.85;

/** A hunter starts its charge this far outside the range at which its prey would notice it, in simulation units. */
export const CHARGE_MARGIN_SIM = 0.3;

/** What is left of a kill stays this long after the predator has finished, in seconds. */
export const CARCASS_LINGER_SEC = 1.5;

/** Most kills drawn at once. */
export const MAX_CARCASSES = 12;

/** How much faster a sprint uses up food than a walk. */
export const SPRINT_HUNGER_EFFORT = 1.9;

/** A chased animal keeps running this long after it loses sight of the predator, in seconds. */
export const MIN_FLEE_SEC = 1.5;

/** A hunter loses prey that gets this many sensing ranges away. */
export const LOSE_PREY_RANGE_FACTOR = 1.25;

/** The leap or lunge starts this far short of contact, in simulation units (about 4 m). */
export const POUNCE_LEAD_SIM = 0.45;

/** Satiety a whole kill is worth, taken over the time the predator spends eating it. */
export const KILL_MEAL_SATIETY = 0.74;

/** Satiety from a bite that wounds but does not kill. */
export const WOUNDING_BITE_SATIETY = 0.18;

/**
 * A hunter digests a kill for this many times its rest after a failed hunt, and its hunger
 * does not rise until it has. The rest is already longest for the hunters that feed least
 * often (crocodile, shark) and shortest for those that feed all day (sea otter, gull).
 */
export const DIGEST_REST_FACTOR = 12;

/** Seconds a hunter digests a kill before its hunger starts to rise again. */
export function digestSec(speciesId: AnimalSpeciesId): number {
  const hunt = getSpeciesBehaviour(speciesId).hunt;
  return hunt ? hunt.restAfterChaseSec * DIGEST_REST_FACTOR : 0;
}

/**
 * A place in a species has to stand open this many times its `mateCooldown` before a birth
 * fills it, and the next birth waits as long again. `mateCooldown` is already shortest for
 * the fast breeders (sardine, rabbit) and longest for the slow ones (bear, crocodile).
 */
export const BREEDING_INTERVAL_FACTOR = 6;

/** Seconds a species waits, with room for one more, before a birth adds it. */
export function breedingIntervalSec(speciesId: AnimalSpeciesId): number {
  return SPECIES_DEFS[speciesId].mateCooldown * BREEDING_INTERVAL_FACTOR;
}

/** How close an animal stands to a plant to eat from it, in simulation units (about 4.6 m). */
export const FORAGE_REACH_SIM = 0.55;

/** A plant it cannot get to is given up after this long, in seconds. */
export const FORAGE_TIMEOUT_SEC = 18;

/** Wait before it picks another plant after giving one up, in seconds. */
export const FORAGE_RETRY_SEC = 5;

/** Slowest any condition can make an animal, as a share of its species' speed. */
export const MIN_CONDITION_SPEED_FACTOR = 0.35;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/**
 * Speed from age: a newborn is slow and reaches adult speed at maturity, and an animal past
 * `elderFrom` of its life expectancy slows toward `elderSpeed`.
 */
export function ageSpeedFactor(
  speciesId: AnimalSpeciesId,
  growth: number,
  lifeFraction: number,
): number {
  const curve = getSpeciesBehaviour(speciesId).ageSpeed;
  const young =
    curve.juvenileSpeed + (1 - curve.juvenileSpeed) * clamp01(Number.isFinite(growth) ? growth : 1);
  const life = clamp01(Number.isFinite(lifeFraction) ? lifeFraction : 0);
  const old =
    life <= curve.elderFrom
      ? 1
      : 1 - (1 - curve.elderSpeed) * clamp01((life - curve.elderFrom) / (1 - curve.elderFrom));
  return young * old;
}

/** Speed from health: a wounded or starved animal is slower, down to half speed. */
export function healthSpeedFactor(health: number): number {
  return 0.5 + 0.5 * clamp01(Number.isFinite(health) ? health : 1);
}

/**
 * Speed from satiety: a lean, hungry animal runs at full speed. One that has just gorged is
 * a little slower, and one that is starving weakens.
 */
export function satietySpeedFactor(hunger: number): number {
  const h = clamp01(Number.isFinite(hunger) ? hunger : 0);
  if (h < 0.1) return 0.94 + 0.06 * (h / 0.1);
  if (h <= 0.6) return 1;
  return 1 - 0.28 * ((h - 0.6) / 0.4);
}

export type ConditionInputs = {
  /** 0 at birth, 1 at maturity and after. */
  growth: number;
  ageDays: number;
  lifeExpectancyDays: number;
  health: number;
  hunger: number;
};

/**
 * What an animal's age, health and satiety make of its species' walk and sprint figures.
 * Never above 1, so condition only slows an animal, and never below
 * `MIN_CONDITION_SPEED_FACTOR`.
 */
export function conditionSpeedFactor(speciesId: AnimalSpeciesId, c: ConditionInputs): number {
  const lifeFraction =
    c.lifeExpectancyDays > 0 && Number.isFinite(c.ageDays) ? c.ageDays / c.lifeExpectancyDays : 0;
  return clamp(
    ageSpeedFactor(speciesId, c.growth, lifeFraction) *
      healthSpeedFactor(c.health) *
      satietySpeedFactor(c.hunger),
    MIN_CONDITION_SPEED_FACTOR,
    1,
  );
}

/**
 * Seconds a predator spends eating a kill: longer for a carcass that is large beside it.
 * A fox is done with a frog in about five seconds and a wolf stays on a deer for twelve.
 */
export function mealDurationSec(predator: AnimalSpeciesId, prey: AnimalSpeciesId): number {
  const predatorSize = getSpeciesLifeHistory(predator).bodyRadiusSim;
  const preySize = getSpeciesLifeHistory(prey).bodyRadiusSim;
  return clamp(4 + 7 * (preySize / Math.max(0.05, predatorSize)), 5, 12);
}

/** Staggers decisions: which of the `PERCEPTION_STRIDE` steps an animal looks around on. */
export function perceptionSlot(phaseSeed: number): number {
  const unit = (((phaseSeed / (Math.PI * 2)) % 1) + 1) % 1;
  return Math.floor(unit * 9973) % PERCEPTION_STRIDE;
}

/** Counters for tests and the long-run report. Play never reads them. */
export type BehaviourTelemetry = {
  steps: number;
  /** Times an animal looked for a predator, prey, a plant or a mate. */
  perceptionScans: number;
  chasesStarted: number;
  kills: number;
  woundingStrikes: number;
  lostPrey: number;
  gaveUpTired: number;
  timedOut: number;
  preyReachedRefuge: number;
  plantMeals: number;
};

function emptyTelemetry(): BehaviourTelemetry {
  return {
    steps: 0,
    perceptionScans: 0,
    chasesStarted: 0,
    kills: 0,
    woundingStrikes: 0,
    lostPrey: 0,
    gaveUpTired: 0,
    timedOut: 0,
    preyReachedRefuge: 0,
    plantMeals: 0,
  };
}

export const behaviourTelemetry: BehaviourTelemetry = emptyTelemetry();

export function resetBehaviourTelemetry(): void {
  Object.assign(behaviourTelemetry, emptyTelemetry());
}

/** Label for the inspect card. */
export function describeActivity(activity: AnimalActivity): string {
  switch (activity) {
    case 'resting':
      return 'Resting';
    case 'roaming':
      return 'Roaming';
    case 'foraging':
      return 'Looking for food';
    case 'grazing':
      return 'Grazing';
    case 'browsing':
      return 'Browsing';
    case 'eating':
    case 'feeding':
      return 'Eating';
    case 'drinking':
      return 'Drinking';
    case 'stalking':
    case 'chasing':
    case 'pouncing':
      return 'Hunting';
    case 'fleeing':
      return 'Fleeing';
    case 'courting':
      return 'Courting';
    case 'dying':
      return 'Fading';
  }
}

const ACTIVITY_SET = new Set<string>(ANIMAL_ACTIVITIES);

export function isAnimalActivity(value: unknown): value is AnimalActivity {
  return typeof value === 'string' && ACTIVITY_SET.has(value);
}

/** Every species has a profile, hunters have prey and plant eaters have parts to eat. */
export function validateBehaviourProfiles(): string[] {
  const problems: string[] = [];
  for (const id of ANIMAL_SPECIES) {
    const profile = SPECIES_BEHAVIOUR[id];
    if (!profile) {
      problems.push(`${id}: no behaviour profile`);
      continue;
    }
    const def = SPECIES_DEFS[id];
    if (def.preySpecies.length > 0 && !profile.hunt) problems.push(`${id}: has prey but no hunt profile`);
    if (def.preySpecies.length === 0 && profile.hunt) problems.push(`${id}: hunt profile but no prey`);
    if (def.eatFlora && !profile.forage) problems.push(`${id}: eats plants but has no forage profile`);
    if (!def.eatFlora && profile.forage) problems.push(`${id}: forage profile but eatFlora is false`);
    if (profile.forage && Object.keys(profile.forage.parts).length === 0) {
      problems.push(`${id}: forage profile lists no plant parts`);
    }
    if (profile.flee.safeRangeM < profile.flee.alertRangeM) {
      problems.push(`${id}: safe range is inside the alert range`);
    }
  }
  return problems;
}
