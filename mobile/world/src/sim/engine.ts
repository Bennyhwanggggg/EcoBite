import { dietToAttributes, type DietShares } from '../attributes/diet';
import { blendAttributes, mergeAttributes } from '../attributes/merge';
import {
  ATTRIBUTE_KEYS,
  clampAttributeVector,
  DEFAULT_ATTRIBUTES,
  type AttributeVector,
} from '../attributes/types';
import {
  behaviourTelemetry,
  breedingIntervalSec,
  CALM_PREDATOR_ALERT_FRACTION,
  CARCASS_LINGER_SEC,
  CHARGE_MARGIN_SIM,
  conditionSpeedFactor,
  digestSec,
  EATING_ALERT_FRACTION,
  FORAGE_REACH_SIM,
  FORAGE_RETRY_SEC,
  FORAGE_TIMEOUT_SEC,
  KILL_MEAL_SATIETY,
  LOSE_PREY_RANGE_FACTOR,
  MAX_CARCASSES,
  mealDurationSec,
  metersToSimUnits,
  MIN_FLEE_SEC,
  PERCEPTION_STRIDE,
  perceptionSlot,
  POUNCE_LEAD_SIM,
  SATED_HUNGER,
  SPECIES_BEHAVIOUR,
  SPRINT_HUNGER_EFFORT,
  STALKING_PREDATOR_ALERT_FRACTION,
  WOUNDING_BITE_SATIETY,
  type AnimalActivity,
} from './behaviour';
import {
  bestStandForage,
  canFeedOnTile,
  eatFromStand,
  findForageTarget,
  grazeSward,
  isBrowseLayer,
  swardForage,
  type ForageBite,
} from './forage';
import {
  buildFloraTileIndex,
  computeFishHypoxiaStress,
  computeFloraStocksFromStands,
  consumeTileFloraForAnimal,
  createInitialFloraState,
  DEFAULT_POND_WATER_STATE,
  evaluateTileForageValue,
  stepFloraState,
} from './flora';
import {
  computeIndividualLifeExpectancyDays,
  computePredationBiteDamage,
  computeSeededInitialAgeDays,
  computeStarvationHealthLossPerSec,
  getPredationContactRadiusSim,
  getSpeciesLifeHistory,
  HEALTH_RECOVERY_PER_SEC,
  SECONDS_PER_SIM_DAY,
  STARVATION_HUNGER_THRESHOLD,
} from './lifeHistory';
import {
  computeTargetSpeedMps,
  stepHeadingAndBank,
  stepSprintStamina,
  wrapAngleSigned,
  wrapPhaseTwoPi,
} from './locomotion';
import {
  computeMarineSpeciesSuitability,
  MARINE_SPECIES_PROFILES,
  type MarineSpeciesId,
} from './marineSpecies';
import {
  DEFAULT_MARINE_WATER_STATE,
  getTerrainWaterFractions,
  isCoastalShoreTile,
  isFreshwaterBiome,
  isFreshwaterShoreTile,
  isMarineAnimal,
  isMarineBiome,
} from './marineWater';
import {
  computeRealWorldDayCycle,
  computeSpeciesDielActivityMultiplier,
  REALTIME_ECOLOGICAL_INERTIA_TAU_SEC,
  REALTIME_IMPULSE_DECAY_TAU_SEC,
} from './realTimeClock';
import {
  ALL_SPECIES,
  ANIMAL_SPECIES,
  PREDATORS_BY_PREY,
  SPECIES_DEFS,
  speciesMayArrive,
  type AnimalSpeciesId,
  type LocomotionDomain,
  type SpeciesId,
} from './species';
import { SpatialEntityIndex } from './spatialIndex';
import {
  canAerialPerchOn,
  computeFloraStocksFromTerrain,
  computeLandCoverFromTerrain,
  createTerrainGrid,
  getTileAt,
  getTileByGrid,
  isHabitableForSpecies,
  isSafeForSpecies,
  isWaterBiome,
  makePatchPosition,
  stepTerrainGrid,
  worldToGrid,
  wrapSimCoord,
  wrapSimDelta,
} from './terrain';
import type {
  AnimalAnimState,
  AnimalBehaviorState,
  AnimalEntity,
  AttributeApplyOptions,
  BiomeType,
  Carcass,
  EcologicalImpulse,
  EcosystemState,
  FloraStand,
  GameSession,
  LandCover,
  MarineWaterState,
  PondWaterState,
  PopulationStock,
  SimSample,
  TerrainGrid,
  TerrainTile,
} from './types';

/** Fixed simulation step (seconds). Callers may pass any dt; remainder accumulates. */
export const FIXED_DT = 0.05;

/** Rapid lethal damage per second when an animal is on a lava tile. */
export const LAVA_DAMAGE_PER_SEC = 1.05;

/** Time constant (seconds) over which target diet/meal/health shifts ease into active biosphere drivers. */
export const ECOLOGICAL_INERTIA_TAU_SEC = REALTIME_ECOLOGICAL_INERTIA_TAU_SEC;

/** Time constant (seconds) over which transient meal/health impulses relax toward sustained diet baseline. */
export const IMPULSE_DECAY_TAU_SEC = REALTIME_IMPULSE_DECAY_TAU_SEC;

/**
 * Hunger an animal settles at when it finds none of the food the simulation tracks but its
 * species is within what the habitat can feed: lean and still hunting or grazing, not starving.
 */
export const SUBSISTENCE_HUNGER = 0.6;

/** Share of its sustainable head-count at or below which a prey species keeps to cover. */
export const PREY_REFUGE_FRACTION = 0.8;

/**
 * Head-count of a species its habitat can feed. Live play starves only the animals beyond
 * it, and the offline catch-up loses only those, so the two agree. Adding an animal asks
 * for a little more capacity: see `growthHeadCount`.
 */
export function sustainableHeadCount(capacity: number): number {
  if (!Number.isFinite(capacity) || capacity < 0.45) return 0;
  return Math.min(40, Math.round(capacity));
}

/**
 * Prey at or below this count cannot be hunted. Scarce prey are hard to find, which is
 * what stops a few predators from eating a small population down to nothing.
 */
export function preyRefugeCount(capacity: number): number {
  return Math.max(2, Math.round(sustainableHeadCount(capacity) * PREY_REFUGE_FRACTION));
}

/**
 * Animals of a species that cannot be hunted beyond its refuge, because time away added
 * them and they have not yet been released: the sheltered figure, rounded up.
 */
export function shelteredCount(
  sheltered: Partial<Record<AnimalSpeciesId, number>> | undefined,
  speciesId: AnimalSpeciesId,
): number {
  const held = sheltered?.[speciesId] ?? 0;
  return held > 1e-9 ? Math.ceil(held - 1e-9) : 0;
}

/**
 * Spare capacity a species needs before an animal is added to it, in animals. A capacity
 * that sits on a rounding edge moves across it and back as plants and water change. Without
 * the margin an animal is added when it ticks up and starved when it ticks back down.
 */
export const GROWTH_CAPACITY_MARGIN = 0.1;

/**
 * Head-count a species can be added to, by a birth, by a migrant or by the offline catch-up:
 * what the habitat feeds once the capacity is `GROWTH_CAPACITY_MARGIN` past the rounding
 * edge. It is `sustainableHeadCount` or one fewer. Losing an animal does not read it: the
 * starving of excess animals and the prey refuge read `sustainableHeadCount`.
 */
export function growthHeadCount(capacity: number): number {
  return sustainableHeadCount(capacity - GROWTH_CAPACITY_MARGIN);
}

/**
 * Head-count the offline catch-up settles a species on. Animals beyond what the habitat
 * feeds are lost, as they starve in play. Animals are added, as births and migrants add them
 * in play, up to `growthHeadCount`. Between the two a species keeps the animals it has.
 */
export function catchUpHeadCount(count: number, capacity: number): number {
  const fed = sustainableHeadCount(capacity);
  return count > fed ? fed : Math.max(count, growthHeadCount(capacity));
}

const MAX_SAMPLES = 120;
const SAMPLE_INTERVAL = 1;
const MAX_STEPS_PER_TICK = 64;
const MAX_TOTAL_ENTITIES = 240;
const MIGRATION_COOLDOWN_SEC = 18;

function nextRng(state: { value: number }): number {
  let a = (state.value + 0x6d2b79f5) | 0;
  state.value = a >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/** Id lookup for the animals of the step being run. Reused so a step allocates no map. */
const ENTITY_LOOKUP = new Map<string, AnimalEntity>();

function simDistance(x: number, z: number, other: AnimalEntity, patchSize: number): number {
  return Math.hypot(
    wrapSimDelta(other.position.x - x, patchSize),
    wrapSimDelta(other.position.z - z, patchSize),
  );
}

export function createZeroImpulse(): EcologicalImpulse {
  return {
    landIntensity: 0,
    waterDemand: 0,
    trophicPressure: 0,
    pollution: 0,
    recovery: 0,
    energy: 0,
  };
}

export function sanitizeEcologicalImpulse(
  raw?: Partial<EcologicalImpulse> | null,
): EcologicalImpulse {
  const zero = createZeroImpulse();
  if (!raw || typeof raw !== 'object') return zero;
  for (const key of ATTRIBUTE_KEYS) {
    const val = raw[key];
    zero[key] = typeof val === 'number' && Number.isFinite(val) ? clamp(val, -1, 1) : 0;
  }
  return zero;
}

/**
 * Advance the ecological inertia reservoir by `dt`:
 * `effectiveAttributes` eases smoothly toward `clamp01(targetAttributes + pendingImpulse)`
 * while `pendingImpulse` decays organically toward 0.
 */
export function stepEcologicalReservoir(
  targetAttributes: AttributeVector,
  prevEffective: AttributeVector,
  prevImpulse: EcologicalImpulse,
  dt: number,
): {
  effectiveAttributes: AttributeVector;
  pendingImpulse: EcologicalImpulse;
} {
  const safeDt = Math.max(0, dt);
  const blend = 1 - Math.exp(-safeDt / ECOLOGICAL_INERTIA_TAU_SEC);
  const impulseDecay = Math.exp(-safeDt / IMPULSE_DECAY_TAU_SEC);

  const nextEffective = { ...prevEffective };
  const nextImpulse = { ...prevImpulse };

  for (const key of ATTRIBUTE_KEYS) {
    const combinedTarget = clamp01(targetAttributes[key] + prevImpulse[key]);
    nextEffective[key] = clamp01(
      prevEffective[key] + (combinedTarget - prevEffective[key]) * blend,
    );
    const decayed = prevImpulse[key] * impulseDecay;
    nextImpulse[key] = Math.abs(decayed) < 1e-5 ? 0 : clamp(decayed, -1, 1);
  }

  return {
    effectiveAttributes: nextEffective,
    pendingImpulse: nextImpulse,
  };
}

export function computeEntityScale(age: number, maturityAge: number): number {
  if (maturityAge <= 0 || age >= maturityAge) return 1;
  const t = clamp01(age / maturityAge);
  return 0.55 + 0.45 * t;
}

export function deriveAnimState(
  domain: LocomotionDomain,
  state: AnimalBehaviorState,
  speedMag: number,
  inWater: boolean,
  /** For a hunter: false while it walks in on its prey, true once it charges. */
  sprinting?: boolean,
): AnimalAnimState {
  if (state === 'dying') return 'dying';
  if (state === 'eat') return 'eat';
  if (domain === 'aerial' && state === 'fly') return 'fly';
  if (domain === 'aquatic' || (domain === 'amphibious' && inWater)) {
    return speedMag > 0.003 || state === 'swim' ? 'swim' : 'idle';
  }
  if (state === 'hunt' && sprinting === false) return speedMag > 0.004 ? 'walk' : 'idle';
  if ((state === 'flee' || state === 'hunt') && speedMag > 0.01) return 'run';
  if (speedMag > 0.004) return 'walk';
  return 'idle';
}

function hashEntityPhaseSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) / 4294967296) * Math.PI * 2;
}

function computeVerticalY(
  domain: LocomotionDomain,
  speciesId: AnimalSpeciesId,
  tile: TerrainTile,
  state: AnimalBehaviorState,
  simTime: number,
  idHash: number,
  prevY?: number,
  dt = FIXED_DT,
  huntTarget?: { y: number; horizDist: number } | null,
): number {
  const groundY = Math.max(0, tile.elevation);
  if (domain === 'aerial') {
    if (state === 'hunt' && huntTarget) {
      const baseAlt = speciesId === 'falcon' ? 2.6 : speciesId === 'seagull' ? 1.9 : 1.5;
      const cruiseY = groundY + baseAlt;
      const swoopBlend = clamp01(1 - (huntTarget.horizDist - 0.5) / 3.8);
      const desiredY =
        cruiseY * (1 - swoopBlend) + Math.max(groundY, huntTarget.y + 0.08) * swoopBlend;
      if (typeof prevY === 'number' && Number.isFinite(prevY)) {
        const maxStep = 6.2 * Math.max(0.01, dt);
        return prevY + clamp(desiredY - prevY, -maxStep, maxStep);
      }
      return desiredY;
    }
    if (state === 'fly' || state === 'hunt' || state === 'flee' || state === 'wander' || state === 'mate') {
      const baseAlt = speciesId === 'falcon' ? 2.6 : speciesId === 'seagull' ? 1.9 : 1.5;
      const targetCruiseY = groundY + baseAlt + Math.sin(simTime * 2.2 + idHash) * 0.2;
      if (typeof prevY === 'number' && Number.isFinite(prevY)) {
        const maxClimb = 4.2 * Math.max(0.01, dt);
        return prevY + clamp(targetCruiseY - prevY, -maxClimb, maxClimb);
      }
      return targetCruiseY;
    }
    return groundY;
  }
  if (domain === 'aquatic') {
    return Math.min(-0.08, tile.elevation * 0.45);
  }
  if (domain === 'amphibious' && isWaterBiome(tile.biome)) {
    return -0.04;
  }
  return groundY;
}

export type CreateAnimalOptions = {
  id: string;
  speciesId: AnimalSpeciesId;
  x: number;
  z: number;
  terrain: TerrainGrid;
  heading?: number;
  age?: number;
  ageDays?: number;
  lifeExpectancyDays?: number;
  hunger?: number;
  satiety?: number;
  thirst?: number;
  energy?: number;
  reproductiveUrge?: number;
  health?: number;
  sex?: 'male' | 'female';
  speedScale?: number;
  sensoryScale?: number;
  state?: AnimalBehaviorState;
  mateCooldownTimer?: number;
};

export function createAnimalEntity(opts: CreateAnimalOptions): AnimalEntity {
  const def = SPECIES_DEFS[opts.speciesId];
  const tile = getTileAt(opts.terrain, opts.x, opts.z);
  const heading = opts.heading ?? 0;
  const age = opts.age ?? def.maturityAge * 1.1;
  const juvenile = age < def.maturityAge;
  const lifeExpectancyDays =
    typeof opts.lifeExpectancyDays === 'number' &&
    Number.isFinite(opts.lifeExpectancyDays) &&
    opts.lifeExpectancyDays > 0
      ? opts.lifeExpectancyDays
      : computeIndividualLifeExpectancyDays(opts.speciesId, opts.id);
  const ageDays =
    typeof opts.ageDays === 'number' && Number.isFinite(opts.ageDays) && opts.ageDays >= 0
      ? opts.ageDays
      : opts.age === 0
        ? 0
        : computeSeededInitialAgeDays(opts.speciesId, lifeExpectancyDays, juvenile, opts.id);
  const resolvedHunger =
    typeof opts.hunger === 'number' && Number.isFinite(opts.hunger)
      ? clamp01(opts.hunger)
      : typeof opts.satiety === 'number' && Number.isFinite(opts.satiety)
        ? clamp01(1 - opts.satiety)
        : 0.22;
  const defaultState: AnimalBehaviorState =
    opts.state ??
    (def.domain === 'aquatic'
      ? 'swim'
      : def.domain === 'aerial'
        ? 'fly'
        : 'wander');
  const speed = def.speed * clamp(opts.speedScale ?? 1, 0.82, 1.2);
  const sensoryRadius =
    def.sensoryRadius * clamp(opts.sensoryScale ?? 1, 0.85, 1.2);
  const inWater = isWaterBiome(tile.biome);
  const airborne = def.domain === 'aerial' && defaultState === 'fly';
  const phaseSeed = hashEntityPhaseSeed(opts.id);
  const initialTarget = computeTargetSpeedMps(opts.speciesId, {
    behaviorState: defaultState,
    biome: tile.biome,
    slope: tile.slope,
    airborne,
    stamina: opts.energy ?? 0.85,
    simTime: 0,
    entityPhaseSeed: phaseSeed,
  });
  const vx = Math.sin(heading) * initialTarget.simSpeed;
  const vz = Math.cos(heading) * initialTarget.simSpeed;
  const y = computeVerticalY(def.domain, opts.speciesId, tile, defaultState, 0, age);

  return {
    id: opts.id,
    species: opts.speciesId,
    speciesId: opts.speciesId,
    domain: def.domain,
    position: makePatchPosition(opts.x, y, opts.z, opts.terrain.sphereRadius),
    velocity: { vx, vz },
    heading,
    state: defaultState,
    animState: deriveAnimState(def.domain, defaultState, Math.hypot(vx, vz), inWater),
    hunger: resolvedHunger,
    satiety: clamp01(1 - resolvedHunger),
    thirst: clamp01(opts.thirst ?? 0.15),
    energy: clamp01(opts.energy ?? 0.85),
    reproductiveUrge: clamp01(opts.reproductiveUrge ?? 0.3),
    age,
    ageDays,
    lifeExpectancyDays,
    health: clamp01(opts.health ?? 1),
    scale: computeEntityScale(age, def.maturityAge),
    juvenile,
    sensoryRadius,
    speed,
    sex: opts.sex ?? 'female',
    targetEntityId: null,
    mateCooldownTimer: opts.mateCooldownTimer ?? 2,
    actionTimer: 0,
    attackCooldownTimer: 0,
    lastAttackedTimer: 0,
    turnRate: 0,
    bankRad: 0,
    sprintExhausted: false,
    phaseSeed,
  };
}

/** Dynamic carrying capacity for an animal species from live LandCover + AttributeVector + Pond/Marine state. */
export function speciesCarryingCapacity(
  speciesId: AnimalSpeciesId,
  cover: LandCover,
  attrs: AttributeVector,
  pondState?: PondWaterState,
  marineState?: MarineWaterState,
  floraStands?: readonly FloraStand[],
  terrain?: TerrainGrid,
): number {
  const def = SPECIES_DEFS[speciesId];
  if (isMarineAnimal(speciesId)) {
    const suit = computeMarineSpeciesSuitability(
      speciesId as MarineSpeciesId,
      cover,
      attrs,
      marineState ?? DEFAULT_MARINE_WATER_STATE,
      floraStands ?? [],
      terrain,
    );
    return Math.max(0, def.baseCapacity * suit);
  }

  const h = def.habitat;
  const lavaStress = Math.min(0.92, cover.lavaArea * 2.1);

  const freshwaterFrac =
    terrain && terrain.tiles.length > 0
      ? getTerrainWaterFractions(terrain).freshwaterFrac
      : cover.waterArea;

  let habitatSuitability = 0.5;
  if (def.domain === 'aquatic') {
    habitatSuitability = clamp(freshwaterFrac * 18.0 * (1 - attrs.pollution * 0.45), 0, 1.6);
    if (speciesId === 'fish' && pondState) {
      habitatSuitability *= computeFishHypoxiaStress(pondState).capacityMultiplier;
    }
  } else if (def.domain === 'amphibious') {
    const waterEdge = Math.min(freshwaterFrac * 14.0, 0.85) + cover.grassArea * 0.7 + cover.dirtArea * 0.4;
    habitatSuitability = clamp(waterEdge * (1 - attrs.pollution * 0.35), 0, 1.5);
  } else if (def.domain === 'aerial') {
    const raw =
      h.forest * cover.forestArea * 2.4 +
      h.water * cover.waterArea * 3.0 +
      h.flower * cover.grassArea * 2.0 +
      (h.mountain ?? 0.15) * cover.mountainArea * 2.5 +
      0.25;
    habitatSuitability = clamp(raw * (1 - attrs.pollution * 0.3), 0.1, 1.5);
  } else {
    // terrestrial
    const raw =
      h.forest * cover.forestArea * 2.8 +
      h.flower * cover.grassArea * 2.4 +
      h.dirt * cover.dirtArea * 1.1 +
      (h.mountain ?? 0.1) * cover.mountainArea * 1.8;
    habitatSuitability = clamp(raw, 0.05, 1.65);
  }

  let attrModifier = 1 - lavaStress;
  if (def.role === 'herbivore') {
    attrModifier *= clamp(
      0.78 + attrs.recovery * 0.52 - attrs.landIntensity * 0.38 - attrs.trophicPressure * 0.34 - attrs.pollution * 0.25,
      0.18,
      1.55,
    );
  } else if (def.role === 'predator' || def.role === 'omnivore') {
    attrModifier *= clamp(
      0.85 + attrs.recovery * 0.25 - attrs.trophicPressure * 0.18 - attrs.pollution * 0.28,
      0.25,
      1.35,
    );
  } else {
    attrModifier *= clamp(
      0.85 + attrs.recovery * 0.3 + attrs.energy * 0.12 - attrs.pollution * 0.25,
      0.25,
      1.4,
    );
  }

  return Math.max(0, def.baseCapacity * habitatSuitability * attrModifier);
}

function preferredSpawnBiomes(speciesId: AnimalSpeciesId): readonly BiomeType[] {
  if (isMarineAnimal(speciesId)) {
    return MARINE_SPECIES_PROFILES[speciesId as MarineSpeciesId].preferredBiomes;
  }
  const def = SPECIES_DEFS[speciesId];
  if (def.homeBiomes) return def.homeBiomes;
  if (speciesId === 'fish') {
    return ['water_shallow', 'water_deep'];
  }
  if (def.domain === 'amphibious') {
    return ['shore', 'water_shallow', 'grass'];
  }
  if (speciesId === 'falcon') {
    return ['mountain', 'forest', 'grass'];
  }
  if (speciesId === 'deer' || speciesId === 'wolf' || speciesId === 'bear') {
    return ['forest', 'grass', 'flower_meadow'];
  }
  return ['flower_meadow', 'grass', 'forest'];
}

function collectCandidateTiles(
  terrain: TerrainGrid,
  speciesId: AnimalSpeciesId,
  edgeOnly = false,
): TerrainTile[] {
  const def = SPECIES_DEFS[speciesId];
  const preferred = new Set<BiomeType>(preferredSpawnBiomes(speciesId));
  const primary: TerrainTile[] = [];
  const fallback: TerrainTile[] = [];

  for (const tile of terrain.tiles) {
    if (!isHabitableForSpecies(speciesId, def.domain, tile, terrain)) continue;
    if (
      speciesId === 'seagull' &&
      !isMarineBiome(tile.biome) &&
      !(tile.biome === 'shore' && isCoastalShoreTile(terrain, tile))
    ) {
      continue;
    }
    if (edgeOnly) {
      const isEdge =
        tile.gx <= 2 ||
        tile.gx >= terrain.width - 3 ||
        tile.gy <= 2 ||
        tile.gy >= terrain.height - 3;
      if (!isEdge) continue;
    }
    if (preferred.has(tile.biome)) {
      primary.push(tile);
    } else if (def.domain !== 'aerial' || tile.biome !== 'snow_peak') {
      fallback.push(tile);
    }
  }

  return primary.length > 0 ? primary : fallback;
}

export function spawnSpeciesCohortOnTerrain(
  terrain: TerrainGrid,
  speciesId: AnimalSpeciesId,
  count: number,
  startSeq: number,
  rng: { value: number },
): { entities: AnimalEntity[]; nextEntitySeq: number } {
  const def = SPECIES_DEFS[speciesId];
  const candidates = collectCandidateTiles(terrain, speciesId, false);
  if (candidates.length === 0 || count <= 0) {
    return { entities: [], nextEntitySeq: startSeq };
  }

  const entities: AnimalEntity[] = [];
  let seq = startSeq;
  for (let i = 0; i < count; i += 1) {
    const tile = candidates[Math.floor(nextRng(rng) * candidates.length)]!;
    const jitterX = (nextRng(rng) - 0.5) * terrain.tileSize * 0.7;
    const jitterZ = (nextRng(rng) - 0.5) * terrain.tileSize * 0.7;
    const x = wrapSimCoord(tile.x + jitterX, terrain.patchSize);
    const z = wrapSimCoord(tile.z + jitterZ, terrain.patchSize);
    const age =
      i < 2
        ? def.maturityAge * (1.1 + nextRng(rng) * 0.6)
        : def.maturityAge * (0.55 + nextRng(rng) * 1.4);
    const juvenile = age < def.maturityAge;
    const lifeExpectancyDays = computeIndividualLifeExpectancyDays(
      speciesId,
      nextRng(rng),
    );
    const ageDays = computeSeededInitialAgeDays(
      speciesId,
      lifeExpectancyDays,
      juvenile,
      nextRng(rng),
    );

    entities.push(
      createAnimalEntity({
        id: `${speciesId}-${seq}`,
        speciesId,
        x,
        z,
        terrain,
        heading: nextRng(rng) * Math.PI * 2,
        age,
        ageDays,
        lifeExpectancyDays,
        hunger: 0.15 + nextRng(rng) * 0.22,
        thirst: 0.1 + nextRng(rng) * 0.2,
        energy: 0.75 + nextRng(rng) * 0.25,
        reproductiveUrge: 0.25 + nextRng(rng) * 0.35,
        sex: i % 2 === 0 ? 'female' : 'male',
        speedScale: 0.92 + nextRng(rng) * 0.16,
        sensoryScale: 0.92 + nextRng(rng) * 0.16,
        mateCooldownTimer: 3 + nextRng(rng) * 6,
      }),
    );
    seq += 1;
  }

  return { entities, nextEntitySeq: seq };
}

export function spawnInitialEntities(
  terrain: TerrainGrid,
  rng: { value: number },
): { entities: AnimalEntity[]; nextEntitySeq: number } {
  const entities: AnimalEntity[] = [];
  let seq = 1;

  for (const speciesId of ANIMAL_SPECIES) {
    // A species that has to be earned starts in no world. It arrives as a migrant once allowed.
    if (!speciesMayArrive(speciesId, undefined)) continue;
    const def = SPECIES_DEFS[speciesId];
    const spawned = spawnSpeciesCohortOnTerrain(
      terrain,
      speciesId,
      def.initialCount,
      seq,
      rng,
    );
    entities.push(...spawned.entities);
    seq = spawned.nextEntitySeq;
  }

  return { entities, nextEntitySeq: seq };
}

/** Build exact PopulationStock[] from live entities (1:1 integer counts) + terrain/stand flora. */
export function buildPopulationStocks(
  entities: readonly AnimalEntity[],
  terrain: TerrainGrid,
  floraStands?: readonly FloraStand[],
): PopulationStock[] {
  const floraStocks =
    floraStands && floraStands.length > 0
      ? computeFloraStocksFromStands(terrain, floraStands)
      : computeFloraStocksFromTerrain(terrain);
  const floraById = new Map<SpeciesId, PopulationStock>(
    floraStocks.map((f) => [f.speciesId, f]),
  );

  const countByAnimal = new Map<AnimalSpeciesId, number>();
  const hungerSumByAnimal = new Map<AnimalSpeciesId, number>();
  for (const id of ANIMAL_SPECIES) {
    countByAnimal.set(id, 0);
    hungerSumByAnimal.set(id, 0);
  }
  for (const entity of entities) {
    countByAnimal.set(entity.speciesId, (countByAnimal.get(entity.speciesId) ?? 0) + 1);
    hungerSumByAnimal.set(
      entity.speciesId,
      (hungerSumByAnimal.get(entity.speciesId) ?? 0) + entity.hunger,
    );
  }

  return ALL_SPECIES.map((speciesId) => {
    const flora = floraById.get(speciesId);
    if (flora) return flora;
    const aid = speciesId as AnimalSpeciesId;
    const count = countByAnimal.get(aid) ?? 0;
    const hunger = count > 0 ? (hungerSumByAnimal.get(aid) ?? 0) / count : 1;
    return {
      speciesId,
      count,
      hunger: clamp01(hunger),
    };
  });
}

export function createInitialState(
  seed: number,
  attrs: AttributeVector = DEFAULT_ATTRIBUTES,
): EcosystemState {
  const clamped = clampAttributeVector(attrs);
  const rng = { value: (seed ^ 0x51a7_ec02) >>> 0 };
  const terrain = createTerrainGrid(seed, clamped);
  const { entities, nextEntitySeq } = spawnInitialEntities(terrain, rng);
  const floraInit = createInitialFloraState(terrain, seed, clamped);
  const landCover = computeLandCoverFromTerrain(terrain);
  const populations = buildPopulationStocks(
    entities,
    terrain,
    floraInit.floraStands,
  );

  return {
    entities,
    terrain,
    floraStands: floraInit.floraStands,
    pondState: floraInit.pondState,
    marineState: floraInit.marineState,
    tileMicroclimates: floraInit.tileMicroclimates,
    populations,
    landCover,
    effectiveAttributes: { ...clamped },
    pendingImpulse: createZeroImpulse(),
    nextEntitySeq,
    nextFloraSeq: floraInit.nextFloraSeq,
    rngState: rng.value,
    migrationTimers: {},
  };
}

export function createSession(
  seed = 20261128,
  initialAttributes: AttributeVector = DEFAULT_ATTRIBUTES,
): GameSession {
  const clamped = clampAttributeVector(initialAttributes);
  return {
    worldSeed: seed,
    simTime: 0,
    attributes: { ...clamped },
    effectiveAttributes: { ...clamped },
    state: createInitialState(seed, clamped),
    timeAccumulator: 0,
    samples: [],
    version: 1,
  };
}

function getEffectiveAttributes(session: GameSession): AttributeVector {
  return clampAttributeVector(
    session.effectiveAttributes ??
      session.state.effectiveAttributes ??
      session.attributes,
  );
}

function isDietSharesInput(
  input: DietShares | AttributeVector,
): input is DietShares {
  return 'plants' in input && 'meat' in input && 'processed' in input;
}

/**
 * Buffer diet / mock food / health attribute updates into the ecological reservoir
 * without advancing time or snapping active biosphere drivers on frame 0
 * (unless `options.immediate` is explicitly true, e.g. Homescreen preview showcase).
 */
export function applyAttributes(
  session: GameSession,
  patch: Partial<AttributeVector>,
  options?: AttributeApplyOptions,
): GameSession {
  const nextTarget = mergeAttributes(session.attributes, patch);
  const currentEffective = getEffectiveAttributes(session);
  const nextEffective = options?.immediate ? { ...nextTarget } : currentEffective;
  const nextImpulse = options?.immediate
    ? createZeroImpulse()
    : sanitizeEcologicalImpulse(session.state.pendingImpulse);

  return {
    ...session,
    attributes: nextTarget,
    effectiveAttributes: nextEffective,
    state: {
      ...session.state,
      effectiveAttributes: nextEffective,
      pendingImpulse: nextImpulse,
    },
  };
}

export function setAttributes(
  session: GameSession,
  attributes: AttributeVector,
  options?: AttributeApplyOptions,
): GameSession {
  if (options?.source === 'food') {
    return applyFood(session, attributes, options);
  }
  if (options?.source === 'health') {
    return applyHealth(session, attributes, options);
  }
  const nextTarget = mergeAttributes(DEFAULT_ATTRIBUTES, attributes);
  const currentEffective = getEffectiveAttributes(session);
  const nextEffective = options?.immediate ? { ...nextTarget } : currentEffective;
  const nextImpulse = options?.immediate
    ? createZeroImpulse()
    : sanitizeEcologicalImpulse(session.state.pendingImpulse);

  return {
    ...session,
    attributes: nextTarget,
    effectiveAttributes: nextEffective,
    state: {
      ...session.state,
      effectiveAttributes: nextEffective,
      pendingImpulse: nextImpulse,
    },
  };
}

/**
 * Apply a player diet selection (`DietShares` or pre-mapped `AttributeVector`).
 * Updates the sustained dietary baseline while keeping frame-0 active biosphere
 * drivers, biome tiles, flora stands, pond state, and wildlife completely jump-free.
 */
export function applyDiet(
  session: GameSession,
  sharesOrAttrs: DietShares | AttributeVector,
  options?: AttributeApplyOptions,
): GameSession {
  const target = isDietSharesInput(sharesOrAttrs)
    ? dietToAttributes(sharesOrAttrs)
    : mergeAttributes(DEFAULT_ATTRIBUTES, sharesOrAttrs);

  if (options?.immediate) {
    return setAttributes(session, target, { ...options, source: 'diet' });
  }

  const currentEffective = getEffectiveAttributes(session);
  const prevImpulse = sanitizeEcologicalImpulse(session.state.pendingImpulse);
  const dampedImpulse = createZeroImpulse();
  for (const key of ATTRIBUTE_KEYS) {
    dampedImpulse[key] = prevImpulse[key] * 0.5;
  }

  return {
    ...session,
    attributes: target,
    effectiveAttributes: currentEffective,
    state: {
      ...session.state,
      effectiveAttributes: currentEffective,
      pendingImpulse: dampedImpulse,
    },
  };
}

/**
 * Log a meal / food scan into the ecological reservoir.
 * Buffers a meal impulse and blends the dietary trajectory without any frame-0 jump.
 */
export function applyFood(
  session: GameSession,
  mealAttrs: Partial<AttributeVector>,
  options?: AttributeApplyOptions,
): GameSession {
  const mealVec = mergeAttributes(session.attributes, mealAttrs);
  if (options?.immediate) {
    return setAttributes(session, mealVec, { immediate: true });
  }

  const weight = clamp(options?.impulseWeight ?? 0.42, 0.05, 1);
  const nextTarget = blendAttributes(
    [
      { vector: session.attributes, weight: 1 - weight * 0.65 },
      { vector: mealVec, weight: weight * 0.65 },
    ],
    session.attributes,
  );
  const currentEffective = getEffectiveAttributes(session);
  const prevImpulse = sanitizeEcologicalImpulse(session.state.pendingImpulse);
  const nextImpulse = createZeroImpulse();
  for (const key of ATTRIBUTE_KEYS) {
    nextImpulse[key] = clamp(
      prevImpulse[key] + (mealVec[key] - currentEffective[key]) * (weight * 0.55),
      -0.45,
      0.45,
    );
  }

  return {
    ...session,
    attributes: nextTarget,
    effectiveAttributes: currentEffective,
    state: {
      ...session.state,
      effectiveAttributes: currentEffective,
      pendingImpulse: nextImpulse,
    },
  };
}

export const applyMeal = applyFood;

/**
 * Log an exercise / health event into the ecological reservoir.
 * Buffers a restorative vitality impulse that unfolds gradually over ticks.
 */
export function applyHealth(
  session: GameSession,
  healthAttrs: Partial<AttributeVector>,
  options?: AttributeApplyOptions,
): GameSession {
  const healthVec = mergeAttributes(session.attributes, healthAttrs);
  if (options?.immediate) {
    return setAttributes(session, healthVec, { immediate: true });
  }

  const weight = clamp(options?.impulseWeight ?? 0.45, 0.05, 1);
  const nextTarget = blendAttributes(
    [
      { vector: session.attributes, weight: 1 - weight * 0.6 },
      { vector: healthVec, weight: weight * 0.6 },
    ],
    session.attributes,
  );
  const currentEffective = getEffectiveAttributes(session);
  const prevImpulse = sanitizeEcologicalImpulse(session.state.pendingImpulse);
  const nextImpulse = createZeroImpulse();
  for (const key of ATTRIBUTE_KEYS) {
    nextImpulse[key] = clamp(
      prevImpulse[key] + (healthVec[key] - currentEffective[key]) * (weight * 0.6),
      -0.45,
      0.45,
    );
  }

  return {
    ...session,
    attributes: nextTarget,
    effectiveAttributes: currentEffective,
    state: {
      ...session.state,
      effectiveAttributes: currentEffective,
      pendingImpulse: nextImpulse,
    },
  };
}

/** A bird is out of reach from the ground whenever it is on the wing, not only when cruising. */
function isAirborne(entity: AnimalEntity): boolean {
  return (
    entity.domain === 'aerial' &&
    (entity.state === 'fly' ||
      entity.state === 'flee' ||
      entity.state === 'hunt' ||
      entity.state === 'mate')
  );
}

function isPreyReachable(
  predator: AnimalEntity,
  prey: AnimalEntity,
  terrain: TerrainGrid,
): boolean {
  const predTile = getTileAt(terrain, predator.position.x, predator.position.z);
  const preyTile = getTileAt(terrain, prey.position.x, prey.position.z);
  if (preyTile.biome === 'lava') return false;

  switch (predator.domain) {
    case 'terrestrial': {
      if (predator.speciesId === 'bear' && prey.speciesId === 'fish') {
        return preyTile.biome === 'water_shallow';
      }
      if (isWaterBiome(preyTile.biome)) return false;
      if (isAirborne(prey)) return false;
      return true;
    }
    case 'aquatic':
      return isSafeForSpecies(predator.speciesId, predator.domain, preyTile, terrain);
    case 'amphibious':
      if (isAirborne(prey)) return false;
      if (isMarineAnimal(predator.speciesId)) {
        return isSafeForSpecies(predator.speciesId, predator.domain, preyTile, terrain);
      }
      // Freshwater crocodiles hunt in pond water and ambush prey at freshwater shore edge.
      return (
        !isMarineBiome(preyTile.biome) &&
        (isFreshwaterBiome(preyTile.biome) ||
          preyTile.biome === 'shore' ||
          isFreshwaterBiome(predTile.biome) ||
          predTile.biome === 'shore')
      );
    case 'aerial':
      if (predator.speciesId === 'seagull') {
        return (
          isMarineBiome(preyTile.biome) ||
          (preyTile.biome === 'shore' && isCoastalShoreTile(terrain, preyTile))
        );
      }
      return !isWaterBiome(preyTile.biome) || preyTile.biome === 'water_shallow';
  }
}

export type PredationCollisionCheck = {
  validPreySpecies: boolean;
  domainReachable: boolean;
  horizontalDistance: number;
  verticalDistance: number;
  distance3D: number;
  contactRadius: number;
  colliding: boolean;
};

/**
 * Evaluate strict physical 3D collision between `predator` and `prey` on the periodic sphere patch.
 * Predation/attack damage is forbidden unless `colliding === true`.
 */
export function evaluatePredationCollision(
  predator: AnimalEntity,
  prey: AnimalEntity,
  terrain: TerrainGrid,
): PredationCollisionCheck {
  const predDef = SPECIES_DEFS[predator.speciesId];
  const validPreySpecies =
    predator.id !== prey.id && predDef.preySpecies.includes(prey.speciesId);
  const domainReachable = validPreySpecies && isPreyReachable(predator, prey, terrain);

  const dx = wrapSimDelta(prey.position.x - predator.position.x, terrain.patchSize);
  const dz = wrapSimDelta(prey.position.z - predator.position.z, terrain.patchSize);
  const horizontalDistance = Math.hypot(dx, dz);

  const predTile = getTileAt(terrain, predator.position.x, predator.position.z);
  const preyTile = getTileAt(terrain, prey.position.x, prey.position.z);
  const predAboveSurface = Math.max(0, predator.position.y - Math.max(0, predTile.elevation));
  const preyAboveSurface = Math.max(0, prey.position.y - Math.max(0, preyTile.elevation));
  const verticalDistance = Math.abs(predAboveSurface - preyAboveSurface);
  const distance3D = Math.hypot(horizontalDistance, verticalDistance);

  const contactRadius = getPredationContactRadiusSim(
    predator.speciesId,
    prey.speciesId,
    predator.scale,
    prey.scale,
  );

  return {
    validPreySpecies,
    domainReachable,
    horizontalDistance,
    verticalDistance,
    distance3D,
    contactRadius,
    colliding:
      validPreySpecies &&
      domainReachable &&
      contactRadius > 0 &&
      distance3D <= contactRadius,
  };
}

function canGrazeTile(
  speciesId: AnimalSpeciesId,
  tile: TerrainTile,
  tileStands?: readonly FloraStand[],
  terrain?: TerrainGrid,
): boolean {
  const def = SPECIES_DEFS[speciesId];
  if (!def.eatFlora || tile.biome === 'lava') {
    return false;
  }
  const forageEval = evaluateTileForageValue(speciesId, tileStands, tile);
  if (forageEval.edibleScore <= 0.04) {
    return false;
  }
  if (tile.grassBiomass <= 0.05 && (!tileStands || tileStands.length === 0)) {
    return false;
  }
  if (def.domain === 'aerial') {
    return canAerialPerchOn(tile.biome, speciesId, tile, terrain);
  }
  return isSafeForSpecies(speciesId, def.domain, tile, terrain);
}

function findBestForageTile(
  entity: AnimalEntity,
  terrain: TerrainGrid,
  floraTileIndex?: Map<number, FloraStand[]>,
): TerrainTile | null {
  const { gx, gy } = worldToGrid(entity.position.x, entity.position.z, terrain);
  const tileRadius = Math.max(2, Math.ceil(entity.sensoryRadius / terrain.tileSize));
  let best: TerrainTile | null = null;
  let bestScore = 0.06;

  for (let dy = -tileRadius; dy <= tileRadius; dy += 1) {
    for (let dx = -tileRadius; dx <= tileRadius; dx += 1) {
      const tile = getTileByGrid(terrain, gx + dx, gy + dy);
      if (!tile) continue;
      const tileStands = floraTileIndex?.get(tile.gy * terrain.width + tile.gx);
      if (!canGrazeTile(entity.speciesId, tile, tileStands, terrain)) continue;
      const dist = Math.hypot(
        wrapSimDelta(tile.x - entity.position.x, terrain.patchSize),
        wrapSimDelta(tile.z - entity.position.z, terrain.patchSize),
      );
      if (dist > entity.sensoryRadius) continue;
      const forageEval = evaluateTileForageValue(entity.speciesId, tileStands, tile);
      const score = forageEval.edibleScore / (1 + dist * 0.28);
      if (score > bestScore) {
        bestScore = score;
        best = tile;
      }
    }
  }
  return best;
}

/**
 * What the layout of the land says about each tile, worked out once and kept until a tile
 * changes cover: which tiles near it an animal of a species has to steer away from, and
 * which shore tiles are fresh water to drink at. Animals read these instead of scanning
 * the tiles around them on every step.
 */
type TerrainLookups = {
  biomes: BiomeType[];
  width: number;
  /** Per species, per tile: the tiles within three of it that are lava or not its ground. */
  hazardsBySpecies: Map<AnimalSpeciesId, (Int16Array | undefined)[]>;
  /** Per species, per tile: 1 if it can get there to eat, 2 if not, 0 if not yet worked out. */
  feedableBySpecies: Map<AnimalSpeciesId, Uint8Array>;
  drinkingShores: TerrainTile[] | null;
};

let terrainLookups: TerrainLookups | null = null;
const NO_HAZARDS = new Int16Array(0);

function lookupsFor(terrain: TerrainGrid): TerrainLookups {
  const tiles = terrain.tiles;
  const held = terrainLookups;
  if (held && held.width === terrain.width && held.biomes.length === tiles.length) {
    let same = true;
    for (let i = 0; i < tiles.length; i += 1) {
      if (held.biomes[i] !== tiles[i]!.biome) {
        same = false;
        break;
      }
    }
    if (same) {
      // Tile objects are rebuilt each step, so the shore list is re-read from the grid.
      held.drinkingShores = null;
      return held;
    }
  }
  terrainLookups = {
    biomes: tiles.map((t) => t.biome),
    width: terrain.width,
    hazardsBySpecies: new Map(),
    feedableBySpecies: new Map(),
    drinkingShores: null,
  };
  return terrainLookups;
}

function canFeedOnTileCached(
  lookups: TerrainLookups,
  terrain: TerrainGrid,
  speciesId: AnimalSpeciesId,
  domain: LocomotionDomain,
  tile: TerrainTile,
): boolean {
  let perTile = lookups.feedableBySpecies.get(speciesId);
  if (!perTile) {
    perTile = new Uint8Array(terrain.tiles.length);
    lookups.feedableBySpecies.set(speciesId, perTile);
  }
  const idx = tile.gy * terrain.width + tile.gx;
  if (perTile[idx] === 0) perTile[idx] = canFeedOnTile(speciesId, domain, tile, terrain) ? 1 : 2;
  return perTile[idx] === 1;
}

function hazardTilesNear(
  lookups: TerrainLookups,
  terrain: TerrainGrid,
  speciesId: AnimalSpeciesId,
  domain: LocomotionDomain,
  tile: TerrainTile,
): Int16Array {
  let perTile = lookups.hazardsBySpecies.get(speciesId);
  if (!perTile) {
    perTile = new Array<Int16Array | undefined>(terrain.tiles.length);
    lookups.hazardsBySpecies.set(speciesId, perTile);
  }
  const idx = tile.gy * terrain.width + tile.gx;
  const known = perTile[idx];
  if (known) return known;

  const found: number[] = [];
  for (let dy = -3; dy <= 3; dy += 1) {
    for (let dx = -3; dx <= 3; dx += 1) {
      const other = getTileByGrid(terrain, tile.gx + dx, tile.gy + dy);
      if (!other) continue;
      if (other.biome === 'lava' || !isSafeForSpecies(speciesId, domain, other, terrain)) {
        found.push(other.gy * terrain.width + other.gx);
      }
    }
  }
  const list = found.length > 0 ? Int16Array.from(found) : NO_HAZARDS;
  perTile[idx] = list;
  return list;
}

function drinkingShoreTiles(lookups: TerrainLookups, terrain: TerrainGrid): TerrainTile[] {
  if (lookups.drinkingShores) return lookups.drinkingShores;
  const shores: TerrainTile[] = [];
  for (const tile of terrain.tiles) {
    if (tile.biome !== 'shore') continue;
    if (isCoastalShoreTile(terrain, tile) && !isFreshwaterShoreTile(terrain, tile)) continue;
    shores.push(tile);
  }
  lookups.drinkingShores = shores;
  return shores;
}

function findNearestShoreTile(
  entity: AnimalEntity,
  terrain: TerrainGrid,
  lookups: TerrainLookups,
): TerrainTile | null {
  const tileRadius = Math.max(3, Math.ceil((entity.sensoryRadius * 1.3) / terrain.tileSize));
  const reach = (tileRadius + 0.5) * terrain.tileSize;
  let best: TerrainTile | null = null;
  let bestDist = Infinity;

  for (const tile of drinkingShoreTiles(lookups, terrain)) {
    const dx = wrapSimDelta(tile.x - entity.position.x, terrain.patchSize);
    const dz = wrapSimDelta(tile.z - entity.position.z, terrain.patchSize);
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
    const dist = Math.hypot(dx, dz);
    if (dist < bestDist) {
      bestDist = dist;
      best = tile;
    }
  }
  return best;
}

function findNearestSafeTileForSpecies(
  x: number,
  z: number,
  speciesId: AnimalSpeciesId,
  domain: LocomotionDomain,
  terrain: TerrainGrid,
): TerrainTile | null {
  const { gx, gy } = worldToGrid(x, z, terrain);
  let best: TerrainTile | null = null;
  let bestDist = Infinity;

  for (let r = 1; r <= 12; r += 1) {
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tile = getTileByGrid(terrain, gx + dx, gy + dy);
        if (!tile || !isSafeForSpecies(speciesId, domain, tile, terrain)) continue;
        const d = Math.hypot(
          wrapSimDelta(tile.x - x, terrain.patchSize),
          wrapSimDelta(tile.z - z, terrain.patchSize),
        );
        if (d < bestDist) {
          bestDist = d;
          best = tile;
        }
      }
    }
    if (best) return best;
  }
  return null;
}

const hazardScratch = { ax: 0, az: 0, nearLava: false };

/**
 * Push away from lava and from ground the animal cannot be on. Reads the tiles to avoid
 * from the lookup for its tile, so an animal in open country does no work here. The
 * result object is reused: read it before the next call.
 */
function computeHazardAvoidance(
  entity: AnimalEntity,
  terrain: TerrainGrid,
  seekingShore: boolean,
  hazards: Int16Array,
): { ax: number; az: number; nearLava: boolean } {
  let ax = 0;
  let az = 0;
  let nearLava = false;

  for (let k = 0; k < hazards.length; k += 1) {
    const tile = terrain.tiles[hazards[k]!]!;
    const ox = wrapSimDelta(entity.position.x - tile.x, terrain.patchSize);
    const oz = wrapSimDelta(entity.position.z - tile.z, terrain.patchSize);
    const dist = Math.max(0.35, Math.hypot(ox, oz));
    const ux = ox / dist;
    const uz = oz / dist;

    // High-priority lava avoidance for ALL 4 domains!
    if (tile.biome === 'lava') {
      if (dist <= terrain.tileSize * 3.2) {
        nearLava = true;
        const weight = 9.5 / (dist * dist + 0.25);
        ax += ux * weight;
        az += uz * weight;
      }
      continue;
    }

    const reach = entity.domain === 'terrestrial' ? 2.3 : 2.4;
    if (dist <= terrain.tileSize * reach) {
      const scale = entity.domain === 'terrestrial' && seekingShore ? 1.4 : 4.8;
      const weight = scale / (dist + 0.2);
      ax += ux * weight;
      az += uz * weight;
    }
  }

  // Keep coastal seagulls steered toward the periodic ocean basin rather than deep inland peaks.
  if (entity.speciesId === 'seagull') {
    const seaDx = wrapSimDelta(19.2 - entity.position.x, terrain.patchSize);
    if (Math.abs(seaDx) > 10.5) {
      ax += Math.sign(seaDx) * (Math.abs(seaDx) - 10.5) * 0.35;
    }
  }

  hazardScratch.ax = ax;
  hazardScratch.az = az;
  hazardScratch.nearLava = nearLava;
  return hazardScratch;
}

/**
 * One fixed-dt spatial ecosystem step:
 * 1) Evolve terrain biomes, elevation, lava, and grassBiomass regrowth.
 * 2) Sense predators, hazards, prey, forage tiles, shore water, and mates via spatial index.
 * 3) Move agents with domain constraints, mountain slope drag, and lava avoidance/lethality.
 * 4) Execute grazing, predation, reproduction, death, and habitat-gated patch migration.
 * 5) Recompute 1:1 integer population stocks and exact tile land-cover fractions.
 */
export function step(session: GameSession): GameSession {
  const dt = FIXED_DT;
  const prevEffective = getEffectiveAttributes(session);
  const prevImpulse = sanitizeEcologicalImpulse(session.state.pendingImpulse);
  const reservoir = stepEcologicalReservoir(
    session.attributes,
    prevEffective,
    prevImpulse,
    dt,
  );
  const attrs = reservoir.effectiveAttributes;
  const simTime = session.simTime + dt;
  const rng = { value: session.state.rngState >>> 0 };
  const dayCycle = computeRealWorldDayCycle(
    typeof session.localHour === 'number' && Number.isFinite(session.localHour)
      ? { overrideHour: session.localHour }
      : typeof session.lastSimulatedAtMs === 'number' &&
          Number.isFinite(session.lastSimulatedAtMs)
        ? { nowMs: session.lastSimulatedAtMs }
        : { overrideHour: 12.5 },
  );

  const terrain = stepTerrainGrid(session.state.terrain, session.worldSeed, attrs, dt);
  const landCover = computeLandCoverFromTerrain(terrain);
  const prevPond = session.state.pondState ?? DEFAULT_POND_WATER_STATE;
  const prevMarine = session.state.marineState ?? DEFAULT_MARINE_WATER_STATE;
  const workingFloraStands = (session.state.floraStands ?? []).map((s) => ({ ...s }));
  const floraTileIndex = buildFloraTileIndex(
    workingFloraStands,
    terrain.width,
    terrain.height,
  );
  const fishHypoxia = computeFishHypoxiaStress(prevPond);

  const liveCounts = new Map<AnimalSpeciesId, number>();
  for (const id of ANIMAL_SPECIES) liveCounts.set(id, 0);
  for (const e of session.state.entities) {
    liveCounts.set(e.speciesId, (liveCounts.get(e.speciesId) ?? 0) + 1);
  }

  const capBySpecies = new Map<AnimalSpeciesId, number>();
  for (const id of ANIMAL_SPECIES) {
    capBySpecies.set(
      id,
      speciesCarryingCapacity(id, landCover, attrs, prevPond, prevMarine, workingFloraStands, terrain),
    );
  }

  // A habitat feeds a set number of each species. Animals beyond it are outcompeted for
  // food and go hungry, the hungriest first and half of the excess at a time, so a habitat
  // that has shrunk sheds exactly its excess, and sheds it in waves.
  const outcompeted = new Set<string>();
  for (const id of ANIMAL_SPECIES) {
    const excess = (liveCounts.get(id) ?? 0) - sustainableHeadCount(capBySpecies.get(id) ?? 0);
    if (excess <= 0) continue;
    const cohort = session.state.entities
      .filter((e) => e.speciesId === id)
      .sort((a, b) => b.hunger - a.hunger || (a.id < b.id ? -1 : 1));
    const losing = Math.ceil(excess / 2);
    for (let i = 0; i < losing && i < cohort.length; i += 1) outcompeted.add(cohort[i]!.id);
  }

  const spatialIndex = new SpatialEntityIndex(session.state.entities);
  const lookups = lookupsFor(terrain);
  const newbornsBySpecies = new Map<AnimalSpeciesId, number>();
  // A birth fills a place only once the place has stood open for the species' breeding
  // interval, so a kill is not made good seconds later and a thinned herd regrows gradually.
  const prevRecruitTimers = session.state.recruitTimers ?? {};
  const prevSheltered = session.state.sheltered;
  const prevSinceKill = session.state.sinceKill ?? {};
  const entityById = ENTITY_LOOKUP;
  entityById.clear();
  for (const e of session.state.entities) entityById.set(e.id, e);
  const stepIndex = Math.round(simTime / dt);
  const newCarcasses: Carcass[] = [];
  behaviourTelemetry.steps += 1;
  const killedIds = new Set<string>();
  const pendingDamageById = new Map<string, number>();
  const matedThisStep = new Set<string>();
  const newborns: AnimalEntity[] = [];
  const survivors: AnimalEntity[] = [];
  let nextSeq = session.state.nextEntitySeq;

  for (const prev of session.state.entities) {
    if (killedIds.has(prev.id)) continue;

    const def = SPECIES_DEFS[prev.speciesId];
    const lifeHistory = getSpeciesLifeHistory(prev.speciesId);
    const currentTile = getTileAt(terrain, prev.position.x, prev.position.z);

    const priorCollisionDamage = pendingDamageById.get(prev.id) ?? 0;
    if (priorCollisionDamage > 0) {
      pendingDamageById.delete(prev.id);
    }

    let health = Math.max(0, prev.health - priorCollisionDamage);
    const age = prev.age + dt;
    const ageDays =
      (typeof prev.ageDays === 'number' && Number.isFinite(prev.ageDays)
        ? prev.ageDays
        : 0) +
      dt / SECONDS_PER_SIM_DAY;
    const lifeExpectancyDays =
      typeof prev.lifeExpectancyDays === 'number' &&
      Number.isFinite(prev.lifeExpectancyDays) &&
      prev.lifeExpectancyDays > 0
        ? prev.lifeExpectancyDays
        : computeIndividualLifeExpectancyDays(prev.speciesId, prev.id);
    const juvenile = age < def.maturityAge;
    const mateCooldownTimer = Math.max(0, prev.mateCooldownTimer - dt);
    let actionTimer = Math.max(0, prev.actionTimer - dt);
    let attackCooldownTimer = Math.max(0, (prev.attackCooldownTimer ?? 0) - dt);
    let lastAttackedTimer =
      priorCollisionDamage > 0
        ? 2.8
        : Math.max(0, (prev.lastAttackedTimer ?? 0) - dt);

    // Local resource scarcity when population exceeds habitat carrying capacity increases foraging effort.
    const speciesCount = liveCounts.get(prev.speciesId) ?? 0;
    const speciesCap = capBySpecies.get(prev.speciesId) ?? def.baseCapacity;
    const crowding = Math.min(
      2.5,
      speciesCap > 0.25 ? Math.max(0, speciesCount / speciesCap - 1) : 2.5,
    );
    // Sprinting burns food fastest, a walking stalk a little, and resting or eating least.
    const effortMult =
      prev.state === 'flee' || prev.activity === 'chasing' || prev.activity === 'pouncing'
        ? SPRINT_HUNGER_EFFORT
        : prev.state === 'hunt'
          ? 1.2
          : prev.state === 'idle' || prev.state === 'eat'
            ? 0.72
            : 1.0;

    const hungerRise =
      (lifeHistory.basalHungerRatePerSec * effortMult +
        crowding * 0.015 +
        (prev.speciesId === 'fish' ? fishHypoxia.hungerPenaltyPerSec : 0)) *
      dt;
    let digestTimer = Math.max(0, (prev.digestTimer ?? 0) - dt);
    let hunger: number;
    if (outcompeted.has(prev.id)) {
      hunger = clamp01(prev.hunger + hungerRise);
    } else if (digestTimer > 0) {
      // Digesting a kill: it is fed, and stays fed until the meal is used up.
      hunger = prev.hunger;
    } else if (prev.hunger > SUBSISTENCE_HUNGER) {
      // Back within what the habitat feeds: forage outside the tracked food web returns.
      hunger = Math.max(
        SUBSISTENCE_HUNGER,
        prev.hunger - lifeHistory.basalHungerRatePerSec * dt,
      );
    } else {
      hunger = Math.min(SUBSISTENCE_HUNGER, prev.hunger + hungerRise);
    }
    let thirst = prev.thirst;
    if (def.domain === 'terrestrial') {
      if (currentTile.biome === 'shore') {
        thirst = Math.max(0, thirst - 0.38 * dt);
      } else {
        thirst = clamp(thirst + 0.0028 * (1 + attrs.waterDemand * 0.4) * dt, 0, 0.95);
      }
    } else {
      thirst = 0;
    }

    let energy = prev.energy;
    let reproductiveUrge = prev.reproductiveUrge;
    if (!juvenile && hunger < 0.5 && health > 0.6 && mateCooldownTimer <= 0) {
      const birthBoost = 0.75 + attrs.recovery * 0.5 - attrs.pollution * 0.25;
      reproductiveUrge = clamp01(
        reproductiveUrge + def.birthRate * 0.32 * Math.max(0.2, birthBoost) * dt,
      );
    } else {
      reproductiveUrge = Math.max(0, reproductiveUrge - 0.02 * dt);
    }

    // STRICT HEALTH INVARIANT:
    // Individual health decreases ONLY on:
    //   1) Physical contact with molten lava,
    //   2) Physical collision attack from a predator (`priorCollisionDamage` / post-pass), OR
    //   3) Starvation once satiety is depleted (`hunger >= STARVATION_HUNGER_THRESHOLD`).
    // Well-fed, unattacked creatures remain at full health or slowly heal prior wounds.
    if (currentTile.biome === 'lava') {
      health = Math.max(0, health - LAVA_DAMAGE_PER_SEC * dt);
    } else if (hunger >= STARVATION_HUNGER_THRESHOLD) {
      health = Math.max(
        0,
        health - computeStarvationHealthLossPerSec(prev.speciesId, hunger) * dt,
      );
    } else if (
      health < 1 &&
      hunger < 0.65 &&
      lastAttackedTimer <= 0 &&
      priorCollisionDamage <= 0
    ) {
      health = Math.min(1, health + HEALTH_RECOVERY_PER_SEC * dt);
    }

    // Mortality check: death from injury/lava/starvation when health <= 0,
    // or natural end-of-lifespan turnover when ageDays >= lifeExpectancyDays.
    if (health <= 0 || ageDays >= lifeExpectancyDays) {
      liveCounts.set(prev.speciesId, Math.max(0, (liveCounts.get(prev.speciesId) ?? 1) - 1));
      continue;
    }

    const behaviour = SPECIES_BEHAVIOUR[prev.speciesId];
    const phaseSeed =
      typeof prev.phaseSeed === 'number' && Number.isFinite(prev.phaseSeed)
        ? prev.phaseSeed
        : hashEntityPhaseSeed(prev.id);
    // Looking around is spread over the stride, so no step asks every animal to scan. An
    // animal that has just arrived, or just been loaded, looks at once.
    const perceive =
      prev.activity === undefined ||
      (stepIndex + perceptionSlot(phaseSeed)) % PERCEPTION_STRIDE === 0;
    const senseScale = clamp(prev.sensoryRadius / Math.max(0.01, def.sensoryRadius), 0.85, 1.2);
    const px = prev.position.x;
    const pz = prev.position.z;

    let state: AnimalBehaviorState = prev.state;
    let eatActivity: AnimalActivity = 'eating';
    let goalX = Math.sin(prev.heading);
    let goalZ = Math.cos(prev.heading);
    let desiredSpeedScale = 0.65;
    let targetEntityId: string | null = null;
    let seekingShore = false;
    let huntTargetVertical: { y: number; horizDist: number } | null = null;
    let huntingCloseBurst = false;
    let pouncing = false;
    let threatId = prev.threatId ?? null;
    let fleeTimer = Math.max(0, (prev.fleeTimer ?? 0) - dt);
    let chaseTimer = 0;
    let chaseLastDist: number | undefined;
    let huntRestTimer = Math.max(0, (prev.huntRestTimer ?? 0) - dt);
    let mealRemaining = Math.max(0, prev.mealRemaining ?? 0);
    let forageStandId: string | null = null;
    let forageTileIdx = -1;
    let forageTimer = prev.forageTimer ?? 0;
    if (forageTimer < 0) forageTimer = Math.min(0, forageTimer + dt);

    // A predator that is hunting is noticed at the alert range, sooner once it charges and
    // later while the animal has its head down eating. One that is not hunting has to come
    // much closer. An animal that was just bitten watches for a wider circle.
    const predators = PREDATORS_BY_PREY[prev.speciesId];
    let threat: AnimalEntity | null = null;
    if (predators.length > 0) {
      const alertRange =
        metersToSimUnits(behaviour.flee.alertRangeM) *
        senseScale *
        (lastAttackedTimer > 0 ? 1.6 : 1) *
        (prev.state === 'eat' ? EATING_ALERT_FRACTION : 1);
      const safeRange = metersToSimUnits(behaviour.flee.safeRangeM) * senseScale;
      if (perceive || priorCollisionDamage > 0) {
        behaviourTelemetry.perceptionScans += 1;
        const seen = spatialIndex.closestInRadius(px, pz, alertRange, (other) => {
          if (
            other.id === prev.id ||
            killedIds.has(other.id) ||
            !predators.includes(other.speciesId) ||
            !isPreyReachable(other, prev, terrain)
          ) {
            return false;
          }
          const charging = other.activity === 'chasing' || other.activity === 'pouncing';
          const noticedAt =
            other.state !== 'hunt'
              ? CALM_PREDATOR_ALERT_FRACTION
              : charging
                ? 1
                : STALKING_PREDATOR_ALERT_FRACTION;
          return simDistance(px, pz, other, terrain.patchSize) <= alertRange * noticedAt;
        });
        if (seen) {
          threatId = seen.id;
          fleeTimer = Math.max(fleeTimer, MIN_FLEE_SEC);
        }
      }
      if (threatId) {
        const known = entityById.get(threatId);
        if (known && !killedIds.has(known.id) && isPreyReachable(known, prev, terrain)) {
          const d = simDistance(px, pz, known, terrain.patchSize);
          if (d <= safeRange && (known.state === 'hunt' || d <= alertRange)) threat = known;
        }
        if (!threat && fleeTimer <= 0) threatId = null;
      }
    }

    // 1) If already on lava or invalid domain/salinity tile, emergency escape toward nearest safe tile!
    if (!isSafeForSpecies(prev.speciesId, def.domain, currentTile, terrain)) {
      const escapeTile = findNearestSafeTileForSpecies(
        prev.position.x,
        prev.position.z,
        prev.speciesId,
        def.domain,
        terrain,
      );
      if (escapeTile) {
        goalX = wrapSimDelta(escapeTile.x - prev.position.x, terrain.patchSize);
        goalZ = wrapSimDelta(escapeTile.z - prev.position.z, terrain.patchSize);
      }
      state = currentTile.biome === 'lava' && health <= 0.4 ? 'dying' : 'flee';
      desiredSpeedScale = 1.25;
      mealRemaining = 0;
    } else if (health <= 0.24 && (hunger >= STARVATION_HUNGER_THRESHOLD || currentTile.biome === 'lava')) {
      state = 'dying';
      desiredSpeedScale = 0.25;
      mealRemaining = 0;
    } else if (threat || (threatId !== null && fleeTimer > 0)) {
      // 2) Run from the predator it has noticed, and a little longer once it is out of sight.
      state = 'flee';
      if (threat) {
        goalX = wrapSimDelta(px - threat.position.x, terrain.patchSize);
        goalZ = wrapSimDelta(pz - threat.position.z, terrain.patchSize);
      }
      desiredSpeedScale = energy > 0.15 ? 1.28 : 0.95;
      mealRemaining = 0;
    } else if (prev.state === 'eat' && mealRemaining > 0) {
      // Feeding on a kill: the meal is taken over the time it takes to eat it.
      const gain =
        actionTimer > 0 ? Math.min(mealRemaining, (mealRemaining * dt) / (actionTimer + dt)) : mealRemaining;
      hunger = Math.max(0, hunger - gain);
      mealRemaining = Math.max(0, mealRemaining - gain);
      state = 'eat';
      eatActivity = 'feeding';
      desiredSpeedScale = 0.05;
    } else if (actionTimer > 0 && state === 'eat') {
      eatActivity = prev.activity === 'feeding' ? 'feeding' : 'eating';
      desiredSpeedScale = 0.05;
    } else {
      mealRemaining = 0;
      if (def.domain === 'terrestrial' && thirst > 0.65 && thirst > hunger) {
        // 3) Thirsty terrestrial animal seeks shore edge to drink without entering water.
        seekingShore = true;
        const shoreTile = findNearestShoreTile(prev, terrain, lookups);
        if (shoreTile) {
          const sx = wrapSimDelta(shoreTile.x - prev.position.x, terrain.patchSize);
          const sz = wrapSimDelta(shoreTile.z - prev.position.z, terrain.patchSize);
          const d = Math.hypot(sx, sz);
          if (d <= terrain.tileSize * 0.9) {
            state = 'eat';
            eatActivity = 'drinking';
            thirst = Math.max(0, thirst - 0.45 * dt);
            desiredSpeedScale = 0.05;
          } else {
            state = 'forage';
            goalX = sx;
            goalZ = sz;
            desiredSpeedScale = 0.95;
          }
        }
      } else {
        // 4) Hungry enough: hunt prey, and strike only on physical contact.
        let actedOnFood = false;
        const hunt = behaviour.hunt;
        if (hunt && def.preySpecies.length > 0) {
          const senseRange = metersToSimUnits(hunt.sensingRangeM) * senseScale;
          // The refuge, and above it any animals time away added that are not yet released.
          const aboveRefuge = (other: AnimalEntity): boolean =>
            (liveCounts.get(other.speciesId) ?? 0) >
            preyRefugeCount(capBySpecies.get(other.speciesId) ?? 0) +
              shelteredCount(prevSheltered, other.speciesId);
          const alive = (other: AnimalEntity): boolean =>
            !killedIds.has(other.id) &&
            other.health - (pendingDamageById.get(other.id) ?? 0) > 0;

          let prey: AnimalEntity | null = null;
          let chaseEnded = false;
          if (prev.state === 'hunt' && prev.targetEntityId) {
            // Keep after the prey it chose, until it is caught, lost, or not worth the effort.
            chaseTimer = (prev.chaseTimer ?? 0) + dt;
            const locked = entityById.get(prev.targetEntityId);
            if (locked && alive(locked)) {
              const d = simDistance(px, pz, locked, terrain.patchSize);
              if (!aboveRefuge(locked)) {
                behaviourTelemetry.preyReachedRefuge += 1;
                chaseEnded = true;
              } else if (
                !isPreyReachable(prev, locked, terrain) ||
                d > senseRange * LOSE_PREY_RANGE_FACTOR
              ) {
                behaviourTelemetry.lostPrey += 1;
                chaseEnded = true;
              } else if (chaseTimer >= hunt.maxChaseSec) {
                behaviourTelemetry.timedOut += 1;
                chaseEnded = true;
              } else if (
                prev.sprintExhausted &&
                perceive &&
                d >= (prev.chaseLastDist ?? Infinity) - 0.02
              ) {
                // Out of breath and no longer gaining.
                behaviourTelemetry.gaveUpTired += 1;
                chaseEnded = true;
              } else {
                prey = locked;
                chaseLastDist = perceive ? d : (prev.chaseLastDist ?? d);
              }
            }
            if (chaseEnded) {
              huntRestTimer = hunt.restAfterChaseSec;
              chaseTimer = 0;
            }
          }

          if (
            !prey &&
            !chaseEnded &&
            perceive &&
            huntRestTimer <= 0 &&
            hunger >= 1 - hunt.satietyThreshold
          ) {
            behaviourTelemetry.perceptionScans += 1;
            prey = spatialIndex.closestInRadius(
              px,
              pz,
              senseRange,
              (other) =>
                other.id !== prev.id &&
                alive(other) &&
                def.preySpecies.includes(other.speciesId) &&
                aboveRefuge(other) &&
                isPreyReachable(prev, other, terrain),
            );
            if (prey) {
              chaseTimer = 0;
              chaseLastDist = undefined;
              behaviourTelemetry.chasesStarted += 1;
            }
          }

          if (prey) {
            actedOnFood = true;
            targetEntityId = prey.id;
            const dx = wrapSimDelta(prey.position.x - prev.position.x, terrain.patchSize);
            const dz = wrapSimDelta(prey.position.z - prev.position.z, terrain.patchSize);
            const collision = evaluatePredationCollision(prev, prey, terrain);
            huntTargetVertical = {
              y: prey.position.y,
              horizDist: collision.horizontalDistance,
            };

            if (collision.colliding && attackCooldownTimer <= 0) {
              const biteDamage = computePredationBiteDamage(
                prev.speciesId,
                prey.speciesId,
              );
              const prevPending = pendingDamageById.get(prey.id) ?? 0;
              const remainingPreyHealth = Math.max(
                0,
                prey.health - prevPending - biteDamage,
              );
              pendingDamageById.set(prey.id, prevPending + biteDamage);

              if (remainingPreyHealth <= 0) {
                killedIds.add(prey.id);
                liveCounts.set(
                  prey.speciesId,
                  Math.max(0, (liveCounts.get(prey.speciesId) ?? 1) - 1),
                );
                // The kill is eaten where it fell, over a time that fits its size.
                const mealSec = mealDurationSec(prev.speciesId, prey.speciesId);
                mealRemaining = KILL_MEAL_SATIETY;
                state = 'eat';
                eatActivity = 'feeding';
                actionTimer = mealSec;
                digestTimer = mealSec + digestSec(prev.speciesId);
                attackCooldownTimer = 1.0;
                desiredSpeedScale = 0.05;
                targetEntityId = null;
                chaseTimer = 0;
                newCarcasses.push({
                  id: `carcass-${prey.id}`,
                  speciesId: prey.speciesId,
                  hunterId: prev.id,
                  x: prey.position.x,
                  y: prey.position.y,
                  z: prey.position.z,
                  heading: prey.heading,
                  scale: prey.scale,
                  ttl: mealSec + CARCASS_LINGER_SEC,
                  duration: mealSec + CARCASS_LINGER_SEC,
                });
                behaviourTelemetry.kills += 1;
              } else {
                // Non-lethal collision strike on large prey: deal bite damage and keep pursuing!
                hunger = Math.max(0, hunger - WOUNDING_BITE_SATIETY);
                attackCooldownTimer = 0.55;
                state = 'hunt';
                goalX = dx;
                goalZ = dz;
                huntingCloseBurst = true;
                desiredSpeedScale = energy > 0.15 ? 1.24 : 0.95;
                behaviourTelemetry.woundingStrikes += 1;
              }
            } else {
              state = 'hunt';
              goalX = dx;
              goalZ = dz;
              // It walks in until it is about to be noticed, then charges. Once the prey
              // runs from it the chase is on at any distance.
              const preyBehaviour = SPECIES_BEHAVIOUR[prey.speciesId];
              const chargeRange =
                metersToSimUnits(preyBehaviour.flee.alertRangeM) *
                  STALKING_PREDATOR_ALERT_FRACTION +
                CHARGE_MARGIN_SIM;
              huntingCloseBurst =
                collision.horizontalDistance <= chargeRange ||
                (prey.state === 'flee' && prey.threatId === prev.id);
              pouncing =
                attackCooldownTimer <= 0 &&
                collision.distance3D <= collision.contactRadius + POUNCE_LEAD_SIM;
              desiredSpeedScale = energy > 0.15 ? 1.24 : 0.95;
            }
          }
        }

        // Plant food, for the animals that eat it.
        const forage = behaviour.forage;
        if (!actedOnFood && forage && def.eatFlora && forage.mode === 'tile') {
          // Pond and sea animals go to the richest tile in range and graze what it carries.
          if (hunger >= 1 - forage.satietyThreshold) {
            const currentStands = floraTileIndex.get(
              currentTile.gy * terrain.width + currentTile.gx,
            );
            const currentEval = evaluateTileForageValue(
              prev.speciesId,
              currentStands,
              currentTile,
            );
            if (
              canGrazeTile(prev.speciesId, currentTile, currentStands, terrain) &&
              (currentTile.grassBiomass >= 0.08 || currentEval.edibleScore >= 0.12)
            ) {
              actedOnFood = true;
              state = 'eat';
              eatActivity = 'grazing';
              const demand = def.eatRate * 0.45 * dt;
              const bite = consumeTileFloraForAnimal(
                prev.speciesId,
                currentStands,
                currentTile,
                demand,
              );
              hunger = Math.max(0, hunger - bite.nutritionGain);
              energy = Math.min(1, energy + 0.15 * dt);
              desiredSpeedScale = 0.08;
            } else {
              let forageTile: TerrainTile | null = null;
              const lockedIdx = prev.forageTileIdx ?? -1;
              const lockedTile = lockedIdx >= 0 ? terrain.tiles[lockedIdx] : undefined;
              if (
                lockedTile &&
                canGrazeTile(prev.speciesId, lockedTile, floraTileIndex.get(lockedIdx), terrain)
              ) {
                forageTile = lockedTile;
              } else if (perceive) {
                behaviourTelemetry.perceptionScans += 1;
                forageTile = findBestForageTile(prev, terrain, floraTileIndex);
              }
              if (forageTile) {
                actedOnFood = true;
                forageTileIdx = forageTile.gy * terrain.width + forageTile.gx;
                state = def.domain === 'aerial' ? 'fly' : 'forage';
                goalX = wrapSimDelta(forageTile.x - prev.position.x, terrain.patchSize);
                goalZ = wrapSimDelta(forageTile.z - prev.position.z, terrain.patchSize);
                desiredSpeedScale = 0.95;
              }
            }
          }
        } else if (
          !actedOnFood &&
          forage &&
          def.eatFlora &&
          forageTimer >= 0 &&
          // An animal its habitat cannot feed is the one crowded off the food.
          !outcompeted.has(prev.id)
        ) {
          // Walk to a particular plant, or patch of turf, and eat the parts this diet uses.
          const lockedIdx = prev.forageTileIdx ?? -1;
          const hadTarget = lockedIdx >= 0;
          const wantsFood = hadTarget
            ? hunger > SATED_HUNGER
            : hunger >= 1 - forage.satietyThreshold;
          if (wantsFood) {
            let foodTile: TerrainTile | null = null;
            let foodStand: FloraStand | null = null;
            let bite: ForageBite | null = null;

            const lockedTile = hadTarget ? terrain.tiles[lockedIdx] : undefined;
            if (lockedTile) {
              if (prev.forageStandId) {
                const stand = floraTileIndex
                  .get(lockedIdx)
                  ?.find((s) => s.id === prev.forageStandId);
                bite = stand ? bestStandForage(forage, stand) : null;
                if (stand && bite) {
                  foodStand = stand;
                  foodTile = lockedTile;
                }
              } else {
                bite = swardForage(forage, lockedTile);
                if (bite) foodTile = lockedTile;
              }
            }
            if (!foodTile && perceive) {
              behaviourTelemetry.perceptionScans += 1;
              const found = findForageTarget({
                x: px,
                z: pz,
                speciesId: prev.speciesId,
                domain: def.domain,
                profile: forage,
                rangeSim: metersToSimUnits(forage.sensingRangeM) * senseScale,
                terrain,
                floraTileIndex,
                canFeedOn: (tile) =>
                  canFeedOnTileCached(lookups, terrain, prev.speciesId, def.domain, tile),
              });
              if (found) {
                foodTile = terrain.tiles[found.tileIdx] ?? null;
                foodStand = found.standId
                  ? (floraTileIndex.get(found.tileIdx)?.find((s) => s.id === found.standId) ?? null)
                  : null;
                bite = found;
                forageTimer = 0;
              }
            }

            if (foodTile && bite) {
              actedOnFood = true;
              forageTileIdx = foodTile.gy * terrain.width + foodTile.gx;
              forageStandId = foodStand ? foodStand.id : null;
              const fx = wrapSimDelta((foodStand ? foodStand.x : foodTile.x) - px, terrain.patchSize);
              const fz = wrapSimDelta((foodStand ? foodStand.z : foodTile.z) - pz, terrain.patchSize);
              const canStandHere =
                def.domain !== 'aerial' ||
                canAerialPerchOn(currentTile.biome, prev.speciesId, currentTile, terrain);
              const atFood =
                canStandHere &&
                (foodStand
                  ? Math.hypot(fx, fz) <=
                    FORAGE_REACH_SIM + getSpeciesLifeHistory(prev.speciesId).bodyRadiusSim
                  : currentTile === foodTile);

              if (atFood) {
                const gain = foodStand
                  ? eatFromStand(prev.speciesId, foodStand, bite, dt)
                  : grazeSward(foodTile, bite, dt);
                state = 'eat';
                eatActivity =
                  bite.part === 'grass'
                    ? 'grazing'
                    : bite.part === 'foliage'
                      ? foodStand && isBrowseLayer(foodStand)
                        ? 'browsing'
                        : 'grazing'
                      : 'eating';
                hunger = Math.max(0, hunger - gain);
                if (def.domain === 'terrestrial') {
                  // Succulent foliage & dew partially hydrate browsers.
                  thirst = Math.max(0, thirst - gain * 0.35);
                }
                energy = Math.min(1, energy + 0.15 * dt);
                desiredSpeedScale = 0.08;
                forageTimer = 0;
                if (foodStand) {
                  goalX = fx;
                  goalZ = fz;
                }
                if (hunger <= SATED_HUNGER) {
                  behaviourTelemetry.plantMeals += 1;
                  forageTileIdx = -1;
                  forageStandId = null;
                } else if (gain <= 0) {
                  // Nothing left here for it: look for another.
                  forageTileIdx = -1;
                  forageStandId = null;
                }
              } else {
                state = def.domain === 'aerial' ? 'fly' : 'forage';
                goalX = fx;
                goalZ = fz;
                desiredSpeedScale = 0.95;
                forageTimer += dt;
                if (forageTimer > FORAGE_TIMEOUT_SEC) {
                  // It cannot get there. Give this one up and wait before choosing again.
                  forageTileIdx = -1;
                  forageStandId = null;
                  forageTimer = -FORAGE_RETRY_SEC;
                }
              }
            }
          }
        }

        // 5) Reproduction: mature, well-fed partner search & juvenile spawning.
        const totalPotential =
          session.state.entities.length - killedIds.size + newborns.length;
        const currentSpeciesTotal =
          (liveCounts.get(prev.speciesId) ?? 0) +
          (newbornsBySpecies.get(prev.speciesId) ?? 0);
        const canSeekMate =
          !actedOnFood &&
          !juvenile &&
          !matedThisStep.has(prev.id) &&
          mateCooldownTimer <= 0 &&
          hunger < 0.48 &&
          reproductiveUrge >= 0.62 &&
          currentSpeciesTotal < Math.max(2, growthHeadCount(speciesCap)) &&
          !newbornsBySpecies.has(prev.speciesId) &&
          (prevRecruitTimers[prev.speciesId] ?? 0) >= breedingIntervalSec(prev.speciesId) &&
          totalPotential < MAX_TOTAL_ENTITIES;

        if (canSeekMate) {
          const willing = (other: AnimalEntity): boolean =>
            other.id !== prev.id &&
            !killedIds.has(other.id) &&
            !matedThisStep.has(other.id) &&
            other.speciesId === prev.speciesId &&
            !other.juvenile &&
            other.mateCooldownTimer <= 0 &&
            other.hunger < 0.58 &&
            other.reproductiveUrge >= 0.45 &&
            (other.sex !== prev.sex || currentSpeciesTotal <= 2);
          const mateRange = prev.sensoryRadius * 1.8;

          let mate: AnimalEntity | null = null;
          if (prev.state === 'mate' && prev.targetEntityId) {
            const chosen = entityById.get(prev.targetEntityId);
            if (chosen && willing(chosen) && simDistance(px, pz, chosen, terrain.patchSize) <= mateRange * 1.2) mate = chosen;
          }
          if (!mate && perceive) {
            behaviourTelemetry.perceptionScans += 1;
            mate = spatialIndex.closestInRadius(px, pz, mateRange, willing);
          }

          if (mate) {
            targetEntityId = mate.id;
            const dx = wrapSimDelta(mate.position.x - prev.position.x, terrain.patchSize);
            const dz = wrapSimDelta(mate.position.z - prev.position.z, terrain.patchSize);
            const dist = Math.hypot(dx, dz);

            if (dist <= 2.2) {
              matedThisStep.add(prev.id);
              matedThisStep.add(mate.id);
              reproductiveUrge = 0;
              hunger = Math.min(0.82, hunger + 0.14);

              const spawnAngle = nextRng(rng) * Math.PI * 2;
              const candX = wrapSimCoord(
                prev.position.x + Math.cos(spawnAngle) * 0.8,
                terrain.patchSize,
              );
              const candZ = wrapSimCoord(
                prev.position.z + Math.sin(spawnAngle) * 0.8,
                terrain.patchSize,
              );
              const candTile = getTileAt(terrain, candX, candZ);
              const spawnPos = isSafeForSpecies(prev.speciesId, def.domain, candTile, terrain)
                ? { x: candX, z: candZ }
                : { x: prev.position.x, z: prev.position.z };

              const avgSpeedScale =
                ((prev.speed / def.speed + mate.speed / def.speed) * 0.5) *
                (0.94 + nextRng(rng) * 0.12);
              const avgSensoryScale =
                ((prev.sensoryRadius / def.sensoryRadius +
                  mate.sensoryRadius / def.sensoryRadius) *
                  0.5) *
                (0.94 + nextRng(rng) * 0.12);
              const kitLifespanDays = computeIndividualLifeExpectancyDays(
                prev.speciesId,
                nextRng(rng),
              );

              newborns.push(
                createAnimalEntity({
                  id: `${prev.speciesId}-${nextSeq}`,
                  speciesId: prev.speciesId,
                  x: spawnPos.x,
                  z: spawnPos.z,
                  terrain,
                  heading: spawnAngle,
                  age: 0,
                  ageDays: 0,
                  lifeExpectancyDays: kitLifespanDays,
                  hunger: 0.25,
                  thirst: 0.1,
                  energy: 0.9,
                  reproductiveUrge: 0,
                  sex: nextRng(rng) < 0.5 ? 'female' : 'male',
                  speedScale: avgSpeedScale,
                  sensoryScale: avgSensoryScale,
                  mateCooldownTimer: def.mateCooldown,
                }),
              );
              nextSeq += 1;
              newbornsBySpecies.set(
                prev.speciesId,
                (newbornsBySpecies.get(prev.speciesId) ?? 0) + 1,
              );
              state = 'idle';
              desiredSpeedScale = 0.2;
            } else {
              state = 'mate';
              goalX = dx;
              goalZ = dz;
              desiredSpeedScale = 1.0;
            }
          }
        }

        // 6) Forward-biased Ecosystem-2 wander / swim / fly / occasional rest.
        if (
          !actedOnFood &&
          state !== 'mate' &&
          !(matedThisStep.has(prev.id) && state === 'idle')
        ) {
          energy = Math.min(1, energy + 0.08 * dt);
          if (
            energy < 0.2 &&
            (def.domain !== 'aerial' ||
              canAerialPerchOn(currentTile.biome, prev.speciesId, currentTile, terrain))
          ) {
            state = 'idle';
            desiredSpeedScale = 0;
          } else {
            state =
              def.domain === 'aquatic'
                ? 'swim'
                : def.domain === 'aerial'
                  ? 'fly'
                  : 'wander';
            const turnJitter = (nextRng(rng) - 0.5) * 2.2 * dt;
            const wanderHeading = prev.heading + turnJitter;
            goalX = Math.sin(wanderHeading);
            goalZ = Math.cos(wanderHeading);
            desiredSpeedScale = 0.72;
          }
        }
      }
    }

    // Apply mate cooldown if partner triggered mating earlier in this same step.
    const finalCooldown = matedThisStep.has(prev.id)
      ? def.mateCooldown
      : mateCooldownTimer;
    if (matedThisStep.has(prev.id)) {
      reproductiveUrge = 0;
    }

    // Combine goal vector with high-priority lava & domain hazard repulsion.
    const goalMag = Math.hypot(goalX, goalZ);
    const normGoalX = goalMag > 1e-5 ? goalX / goalMag : Math.sin(prev.heading);
    const normGoalZ = goalMag > 1e-5 ? goalZ / goalMag : Math.cos(prev.heading);

    const hazard = computeHazardAvoidance(
      prev,
      terrain,
      seekingShore,
      hazardTilesNear(lookups, terrain, prev.speciesId, def.domain, currentTile),
    );
    let steerX = normGoalX * desiredSpeedScale + hazard.ax;
    let steerZ = normGoalZ * desiredSpeedScale + hazard.az;
    if (hazard.nearLava && desiredSpeedScale < 0.9) {
      desiredSpeedScale = 1.05;
      if (state === 'idle' || state === 'wander' || state === 'forage') {
        state = def.domain === 'aerial' ? 'fly' : def.domain === 'aquatic' ? 'swim' : 'flee';
      }
    }

    const steerMag = Math.hypot(steerX, steerZ);
    const dirX = steerMag > 1e-5 ? steerX / steerMag : normGoalX;
    const dirZ = steerMag > 1e-5 ? steerZ / steerMag : normGoalZ;

    const currentlySafe = isSafeForSpecies(prev.speciesId, def.domain, currentTile, terrain);
    const inWaterNow = isWaterBiome(currentTile.biome);
    const isFlying =
      def.domain === 'aerial' &&
      (state === 'fly' || state === 'hunt' || state === 'flee' || state === 'mate');
    const dielMult = computeSpeciesDielActivityMultiplier(prev.speciesId, dayCycle);

    // Stamina-bounded anaerobic bursts (`flee` / close-in `hunt` strike / emergency hazard escape).
    // Stalking predators approach at brisk aerobic `cruise` at long range (`!huntingCloseBurst`)
    // so they arrive at strike distance with full burst stamina!
    const wantsBurst =
      state === 'flee' ||
      (state === 'hunt' && huntingCloseBurst) ||
      hazard.nearLava ||
      !currentlySafe;
    const staminaStep = stepSprintStamina(
      prev.speciesId,
      energy,
      Boolean(prev.sprintExhausted),
      wantsBurst,
      health,
      dt,
    );
    energy = staminaStep.stamina;

    // Purposeful food/water transit or long-range predator stalk uses steady aerobic `cruise`
    // without dawdling pauses, whereas close-range `hunt` unleashes `burst`.
    const speedBehaviorState =
      state === 'hunt' && !huntingCloseBurst
        ? 'mate'
        : state === 'forage' && (hunger >= 0.42 || seekingShore)
          ? 'mate'
          : state;
    const entityScale = computeEntityScale(age, def.maturityAge);
    const indivSpeedScale = clamp(
      prev.speed / Math.max(0.01, def.speed),
      0.82,
      1.2,
    );
    // The species' walk and sprint figures, as this animal's age, health and satiety allow.
    const conditionFactor = conditionSpeedFactor(prev.speciesId, {
      growth: def.maturityAge > 0 ? age / def.maturityAge : 1,
      ageDays,
      lifeExpectancyDays,
      health,
      hunger,
    });
    const targetSpeed = computeTargetSpeedMps(prev.speciesId, {
      behaviorState: speedBehaviorState,
      biome: currentTile.biome,
      slope: currentTile.slope,
      airborne: isFlying,
      stamina: energy,
      exhausted: staminaStep.exhausted,
      simTime,
      entityPhaseSeed: phaseSeed,
      locoPhase: wrapPhaseTwoPi(simTime * 4.2 + phaseSeed),
      nearHazard: hazard.nearLava || !currentlySafe,
      individualSpeedScale: indivSpeedScale,
      conditionFactor,
      dielActivityMultiplier: dielMult,
    });

    // Modulate forward speed smoothly by heading alignment so sharp turns slow naturally,
    // and let diving aerial raptors/gulls flare horizontal speed right over close-in prey
    // so they strike downward onto the target rather than overshooting in a wide thermal arc.
    const aerialStrikeFlare =
      def.domain === 'aerial' && state === 'hunt' && huntTargetVertical
        ? clamp(0.24 + huntTargetVertical.horizDist * 0.34, 0.24, 1.0)
        : 1.0;

    const desiredHeading = Math.atan2(dirX, dirZ);
    const turnKinematics =
      hazard.nearLava || !currentlySafe
        ? {
            // Immediate thermal-reflex pivot away from molten lava!
            heading: desiredHeading,
            turnRate: wrapAngleSigned(desiredHeading - prev.heading) / Math.max(dt, 0.02),
            bankRad: 0,
          }
        : stepHeadingAndBank(prev.speciesId, {
            currentHeading: prev.heading,
            desiredHeading,
            prevTurnRate: prev.turnRate ?? 0,
            prevBankRad: prev.bankRad ?? 0,
            speedMps: targetSpeed.speedMps * aerialStrikeFlare,
            inWater: inWaterNow,
            airborne: isFlying,
            dt,
          });

    const yawErr = Math.abs(wrapAngleSigned(desiredHeading - turnKinematics.heading));
    const turnAlignment =
      state === 'hunt' || state === 'flee'
        ? Math.max(0.65, 0.65 + 0.35 * Math.cos(yawErr))
        : Math.max(0.2, 0.55 + 0.45 * Math.cos(yawErr));

    const effectiveSpeed =
      desiredSpeedScale <= 0.09 && !hazard.nearLava && currentlySafe
        ? 0
        : targetSpeed.simSpeed * turnAlignment * aerialStrikeFlare;

    let vx = Math.sin(turnKinematics.heading) * effectiveSpeed;
    let vz = Math.cos(turnKinematics.heading) * effectiveSpeed;
    let nextX = wrapSimCoord(prev.position.x + vx * dt, terrain.patchSize);
    let nextZ = wrapSimCoord(prev.position.z + vz * dt, terrain.patchSize);

    // Enforce strict domain, salinity & lava boundary when stepping from a safe tile.
    let destTile = getTileAt(terrain, nextX, nextZ);
    if (currentlySafe && !isSafeForSpecies(prev.speciesId, def.domain, destTile, terrain)) {
      // Try sliding along X only or Z only before reflecting away from the forbidden boundary.
      const tileSlideX = getTileAt(terrain, nextX, prev.position.z);
      const tileSlideZ = getTileAt(terrain, prev.position.x, nextZ);
      if (isSafeForSpecies(prev.speciesId, def.domain, tileSlideX, terrain)) {
        nextZ = prev.position.z;
        vz = 0;
        destTile = tileSlideX;
      } else if (isSafeForSpecies(prev.speciesId, def.domain, tileSlideZ, terrain)) {
        nextX = prev.position.x;
        vx = 0;
        destTile = tileSlideZ;
      } else {
        vx = -vx * 0.7;
        vz = -vz * 0.7;
        nextX = wrapSimCoord(prev.position.x + vx * dt, terrain.patchSize);
        nextZ = wrapSimCoord(prev.position.z + vz * dt, terrain.patchSize);
        destTile = getTileAt(terrain, nextX, nextZ);
        if (!isSafeForSpecies(prev.speciesId, def.domain, destTile, terrain)) {
          nextX = prev.position.x;
          nextZ = prev.position.z;
          destTile = currentTile;
        }
      }
    }

    const actualSpeed = Math.hypot(vx, vz);
    const heading =
      actualSpeed > 0.002
        ? Math.atan2(vx, vz)
        : turnKinematics.heading;
    const idHash = prev.id.charCodeAt(prev.id.length - 1) || 0;
    const nextY = computeVerticalY(
      def.domain,
      prev.speciesId,
      destTile,
      state,
      simTime,
      idHash,
      prev.position.y,
      dt,
      huntTargetVertical,
    );

    const sprinting = staminaStep.burstActive;
    const activity: AnimalActivity =
      state === 'dying'
        ? 'dying'
        : state === 'flee'
          ? 'fleeing'
          : state === 'hunt'
            ? pouncing
              ? 'pouncing'
              : sprinting
                ? 'chasing'
                : 'stalking'
            : state === 'eat'
              ? eatActivity
              : state === 'mate'
                ? 'courting'
                : state === 'idle'
                  ? 'resting'
                  : state === 'forage' && !seekingShore
                    ? 'foraging'
                    : forageTileIdx >= 0
                      ? 'foraging'
                      : 'roaming';

    survivors.push({
      id: prev.id,
      species: prev.speciesId,
      speciesId: prev.speciesId,
      domain: def.domain,
      position: makePatchPosition(nextX, nextY, nextZ, terrain.sphereRadius),
      velocity: { vx, vz },
      heading,
      state,
      animState: deriveAnimState(
        def.domain,
        state,
        actualSpeed,
        isWaterBiome(destTile.biome),
        state === 'hunt' ? sprinting || pouncing : undefined,
      ),
      hunger,
      satiety: clamp01(1 - hunger),
      thirst,
      energy,
      reproductiveUrge,
      age,
      ageDays,
      lifeExpectancyDays,
      health,
      scale: entityScale,
      juvenile,
      sensoryRadius: prev.sensoryRadius,
      speed: prev.speed,
      sex: prev.sex,
      targetEntityId,
      mateCooldownTimer: finalCooldown,
      actionTimer,
      attackCooldownTimer,
      lastAttackedTimer,
      turnRate: turnKinematics.turnRate,
      bankRad: turnKinematics.bankRad,
      sprintExhausted: staminaStep.exhausted,
      phaseSeed,
      activity,
      threatId: state === 'flee' ? threatId : null,
      fleeTimer,
      chaseTimer: state === 'hunt' ? chaseTimer : 0,
      chaseLastDist: state === 'hunt' ? chaseLastDist : undefined,
      huntRestTimer,
      digestTimer,
      mealRemaining: state === 'eat' ? mealRemaining : 0,
      forageStandId: forageTileIdx >= 0 ? forageStandId : null,
      forageTileIdx,
      forageTimer,
    });
  }

  // Reconcile any collision damage dealt to entities processed earlier in this same step
  // so predator/prey array order never creates ghost survivors or missed bite damage!
  const reconciledSurvivors: AnimalEntity[] = [];
  for (const s of survivors) {
    if (killedIds.has(s.id)) continue;
    const postDamage = pendingDamageById.get(s.id) ?? 0;
    if (postDamage > 0) {
      const nextH = Math.max(0, s.health - postDamage);
      if (nextH <= 0) continue;
      reconciledSurvivors.push({
        ...s,
        health: nextH,
        lastAttackedTimer: 2.8,
      });
    } else {
      reconciledSurvivors.push(s);
    }
  }

  const entities = [...reconciledSurvivors, ...newborns];

  const huntedThisStep = new Set<AnimalSpeciesId>();
  for (const c of newCarcasses) huntedThisStep.add(c.speciesId);

  // Recolonisation from beyond the patch, only where the habitat feeds more of a species
  // than it holds and the animals present cannot breed back on their own: fewer than two,
  // or all one sex. One migrant per step across all species, then a cooldown for that species.
  // A migrant, like a birth, is added only up to `growthHeadCount`, and the offline catch-up
  // adds animals up to the same number (`catchUpHeadCount`), so the two never disagree about
  // whether a species belongs here or whether a lone animal gets a mate.
  const migrationTimers: Partial<Record<AnimalSpeciesId, number>> = {
    ...session.state.migrationTimers,
  };
  let migratedThisStep = false;
  if (
    landCover.lavaArea < 0.32 &&
    attrs.pollution < 0.78 &&
    entities.length < MAX_TOTAL_ENTITIES - 2
  ) {
    const present = new Map<AnimalSpeciesId, { count: number; females: number }>();
    for (const e of entities) {
      const tally = present.get(e.speciesId) ?? { count: 0, females: 0 };
      tally.count += 1;
      if (e.sex === 'female') tally.females += 1;
      present.set(e.speciesId, tally);
    }
    for (const speciesId of ANIMAL_SPECIES) {
      const prevTimer = (migrationTimers[speciesId] ?? 6) - dt;
      const { count, females } = present.get(speciesId) ?? { count: 0, females: 0 };
      const cap = capBySpecies.get(speciesId) ?? 0;
      const cannotBreed = count <= 1 || females === 0 || females === count;

      // A species that has to be earned gets its first animal only once it is allowed.
      // One that is already here is sent a mate like any other.
      const mayCome = count > 0 || speciesMayArrive(speciesId, session.state.allowedSpecies);

      // A place a hunter opened stands open as long as a birth would wait for it, unless
      // the species is gone. The countdown runs on meanwhile, so the migrant comes as soon
      // as the wait is over.
      const killedAgo = huntedThisStep.has(speciesId) ? 0 : prevSinceKill[speciesId];
      const heldByKill =
        count > 0 && killedAgo !== undefined && killedAgo < breedingIntervalSec(speciesId);
      if (cannotBreed && mayCome && count < growthHeadCount(cap)) {
        if (prevTimer <= 0 && !migratedThisStep && !heldByKill) {
          const edgeTiles = collectCandidateTiles(terrain, speciesId, true);
          const pool =
            edgeTiles.length > 0
              ? edgeTiles
              : collectCandidateTiles(terrain, speciesId, false);
          if (pool.length > 0) {
            const tile = pool[Math.floor(nextRng(rng) * pool.length)]!;
            entities.push(
              createAnimalEntity({
                id: `${speciesId}-${nextSeq}`,
                speciesId,
                x: tile.x,
                z: tile.z,
                terrain,
                heading: Math.atan2(-tile.x, -tile.z),
                age: SPECIES_DEFS[speciesId].maturityAge * 1.15,
                hunger: 0.22,
                // The sex the patch is missing, so the newcomer completes a pair.
                sex: females === 0 ? 'female' : 'male',
                mateCooldownTimer: 6 + nextRng(rng) * 6,
              }),
            );
            nextSeq += 1;
            migratedThisStep = true;
            migrationTimers[speciesId] = MIGRATION_COOLDOWN_SEC;
          }
        } else {
          // The countdown has to be able to reach zero, or no migrant ever arrives.
          migrationTimers[speciesId] = Math.max(0, prevTimer);
        }
      } else {
        migrationTimers[speciesId] = MIGRATION_COOLDOWN_SEC * 0.6;
      }
    }
  }

  // How long each species has had room for one more since a birth last added to it.
  const recruitTimers: Partial<Record<AnimalSpeciesId, number>> = {};
  const sheltered: Partial<Record<AnimalSpeciesId, number>> = {};
  const sinceKill: Partial<Record<AnimalSpeciesId, number>> = {};
  {
    const after = new Map<AnimalSpeciesId, number>();
    for (const e of entities) after.set(e.speciesId, (after.get(e.speciesId) ?? 0) + 1);
    for (const speciesId of ANIMAL_SPECIES) {
      const interval = breedingIntervalSec(speciesId);
      // One sheltered animal is released per breeding interval, and none is counted that
      // the herd no longer has above its refuge.
      const held = prevSheltered?.[speciesId] ?? 0;
      if (held > 0) {
        const aboveRefuge =
          (after.get(speciesId) ?? 0) - preyRefugeCount(capBySpecies.get(speciesId) ?? 0);
        const left = Math.min(held - (interval > 0 ? dt / interval : held), aboveRefuge);
        if (left > 1e-9) sheltered[speciesId] = left;
      }
      const since = huntedThisStep.has(speciesId)
        ? 0
        : prevSinceKill[speciesId] !== undefined
          ? prevSinceKill[speciesId]! + dt
          : undefined;
      if (since !== undefined && since < interval) sinceKill[speciesId] = since;

      const room =
        (after.get(speciesId) ?? 0) < growthHeadCount(capBySpecies.get(speciesId) ?? 0);
      // The wait starts again at a birth, and at a kill, so no birth follows a kill closely.
      recruitTimers[speciesId] =
        room && !newbornsBySpecies.has(speciesId) && !huntedThisStep.has(speciesId)
          ? Math.min(breedingIntervalSec(speciesId), (prevRecruitTimers[speciesId] ?? 0) + dt)
          : 0;
    }
  }

  const fishCountAfter = entities.filter((e) => e.speciesId === 'fish').length;
  const seaOtterCountAfter = entities.filter((e) => e.speciesId === 'sea_otter').length;
  const steppedFlora = stepFloraState({
    terrain,
    floraStands: workingFloraStands,
    pondState: prevPond,
    marineState: prevMarine,
    attrs,
    simTime,
    dt,
    fishCount: fishCountAfter,
    seaOtterCount: seaOtterCountAfter,
    nextFloraSeq: session.state.nextFloraSeq ?? workingFloraStands.length + 1,
    rng,
    foodPlantTopUp: session.state.foodPlantTopUp,
  });

  // What is left of a kill stays where it fell until it has been eaten.
  const carcasses: Carcass[] = [];
  for (const c of session.state.carcasses ?? []) {
    const ttl = c.ttl - dt;
    if (ttl > 0) carcasses.push({ ...c, ttl });
  }
  for (const c of newCarcasses) carcasses.push(c);
  if (carcasses.length > MAX_CARCASSES) carcasses.splice(0, carcasses.length - MAX_CARCASSES);

  const finalLandCover = computeLandCoverFromTerrain(terrain);
  const populations = buildPopulationStocks(
    entities,
    terrain,
    steppedFlora.floraStands,
  );
  const samples = maybeSample(session.samples, simTime, entities, populations, finalLandCover);

  return {
    ...session,
    simTime,
    effectiveAttributes: attrs,
    state: {
      entities,
      terrain,
      floraStands: steppedFlora.floraStands,
      carcasses,
      pondState: steppedFlora.pondState,
      marineState: steppedFlora.marineState,
      tileMicroclimates: steppedFlora.tileMicroclimates,
      populations,
      landCover: finalLandCover,
      effectiveAttributes: attrs,
      pendingImpulse: reservoir.pendingImpulse,
      nextEntitySeq: nextSeq,
      nextFloraSeq: steppedFlora.nextFloraSeq,
      foodPlantTopUp: steppedFlora.foodPlantTopUp,
      rngState: rng.value,
      migrationTimers,
      recruitTimers,
      ...(session.state.allowedSpecies ? { allowedSpecies: session.state.allowedSpecies } : {}),
      sheltered,
      sinceKill,
    },
    samples,
  };
}

/**
 * Tell a world which of the species that have to be earned the player has. Unknown ids are
 * dropped. An animal already living in the world is never removed by this.
 */
export function allowSpecies(session: GameSession, species: readonly unknown[]): GameSession {
  const wanted = new Set(species.filter((id): id is string => typeof id === 'string'));
  const allowedSpecies = ANIMAL_SPECIES.filter((id) => wanted.has(id));
  return { ...session, state: { ...session.state, allowedSpecies } };
}

function maybeSample(
  prev: SimSample[],
  simTime: number,
  entities: readonly AnimalEntity[],
  populations: PopulationStock[],
  landCover: LandCover,
): SimSample[] {
  const last = prev[prev.length - 1];
  if (last && simTime - last.simTime < SAMPLE_INTERVAL) return prev;

  const counts = computeCountsFromEntitiesAndStocks(entities, populations);
  const record: SimSample = {
    simTime,
    populations: counts,
    landCover: { ...landCover },
  };
  const next = [...prev, record];
  return next.length > MAX_SAMPLES ? next.slice(next.length - MAX_SAMPLES) : next;
}

/**
 * Advance simulation by wall/render `dt`, running zero or more {@link FIXED_DT} steps.
 * Deterministic for a given session seed + attribute history when dt scheduling matches.
 */
export function tick(session: GameSession, dt: number): GameSession {
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 1) : 0;
  let acc = session.timeAccumulator + safeDt;
  let current = session;
  let steps = 0;

  while (acc >= FIXED_DT && steps < MAX_STEPS_PER_TICK) {
    current = step({ ...current, timeAccumulator: 0 });
    acc -= FIXED_DT;
    steps += 1;
  }

  return { ...current, timeAccumulator: acc };
}

function computeCountsFromEntitiesAndStocks(
  entities: readonly AnimalEntity[],
  populations: readonly PopulationStock[],
): Record<SpeciesId, number> {
  const out = {} as Record<SpeciesId, number>;
  for (const id of ALL_SPECIES) out[id] = 0;

  // Flora channels come from tile-derived population stocks.
  for (const stock of populations) {
    if (!ANIMAL_SPECIES.includes(stock.speciesId as AnimalSpeciesId)) {
      out[stock.speciesId] = Math.round(stock.count);
    }
  }

  // Animal counts are ALWAYS the exact integer count of live AnimalEntity instances!
  for (const entity of entities) {
    out[entity.speciesId] = (out[entity.speciesId] ?? 0) + 1;
  }

  return out;
}

/**
 * Snapshot populations as a plain record for Insights UI and renderers.
 * Accepts either a full `GameSession` or `EcosystemState`.
 * Animal counts are guaranteed to equal the exact integer count of live `AnimalEntity` instances.
 */
export function populationCounts(
  sessionOrState: GameSession | EcosystemState,
): Record<SpeciesId, number> {
  const state = 'state' in sessionOrState ? sessionOrState.state : sessionOrState;
  return computeCountsFromEntitiesAndStocks(state.entities ?? [], state.populations ?? []);
}
