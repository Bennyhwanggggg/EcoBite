import { DEFAULT_ATTRIBUTES, type AttributeVector } from '../attributes/types';
import {
  evaluateMarineFloraPerformance,
  isCoralSpecies,
  isMarineFloraSpecies,
} from '../flora/marineFlora';
import {
  computeCoralBleachingIndex,
  computeMarineWaterEquilibrium,
  DEFAULT_MARINE_WATER_STATE,
  isFreshwaterBiome,
  isMarineBiome,
  stepMarineWaterState,
} from './marineWater';
import type { AnimalSpeciesId } from './species';
import { groundSupportsFlora } from '../environment/ground';
import { GROUND_TYPES, type GroundType } from '../environment/rules';
import {
  describeTerrainEnvironment,
  isWaterBiome,
  patchToSpherical,
  SPHERE_RADIUS,
  wrapGridIndex,
  wrapSimCoord,
} from './terrain';
import {
  ASIAN_TREE_SPECIES,
  AUSTRALIAN_PACK_SPECIES,
  CLIMBER_SPECIES,
  DESERT_PACK_SPECIES,
  FERN_MOSS_SPECIES,
  FLORA_GROUPS,
  FLORA_LAYERS,
  FLORA_SPECIES_IDS,
  FLOWER_SPECIES,
  GRASS_BAMBOO_SPECIES,
  MARINE_FLORA_SPECIES,
  REGIONAL_PACKS,
  SHRUB_SPECIES,
  TEMPERATE_TREE_SPECIES,
  TROPICAL_PACK_SPECIES,
  WETLAND_AQUATIC_SPECIES,
  WETLAND_ZONES,
  type FloraFoodResources,
  type FloraGroupId,
  type FloraLayer,
  type FoodPlantTopUp,
  type FloraSpeciesId,
  type FloraSpeciesSpec,
  type FloraStand,
  type MarineWaterState,
  type PondWaterState,
  type PopulationStock,
  type RegionalPackId,
  type SeasonName,
  type SoilAcidityPreference,
  type SoilFertilityPreference,
  type TerrainGrid,
  type TerrainTile,
  type TileMicroclimate,
  type WetlandZone,
} from './types';
import {
  FLORA_SPECIES_BY_GROUP,
  FLORA_SPECIES_SPECS,
  isFloraSpeciesId,
} from './floraProfiles';

export {
  ASIAN_TREE_SPECIES,
  AUSTRALIAN_PACK_SPECIES,
  CLIMBER_SPECIES,
  DESERT_PACK_SPECIES,
  FERN_MOSS_SPECIES,
  FLORA_GROUPS,
  FLORA_LAYERS,
  FLORA_SPECIES_BY_GROUP,
  FLORA_SPECIES_IDS,
  FLORA_SPECIES_SPECS,
  FLOWER_SPECIES,
  GRASS_BAMBOO_SPECIES,
  isFloraSpeciesId,
  MARINE_FLORA_SPECIES,
  REGIONAL_PACKS,
  SHRUB_SPECIES,
  TEMPERATE_TREE_SPECIES,
  TROPICAL_PACK_SPECIES,
  WETLAND_AQUATIC_SPECIES,
  WETLAND_ZONES,
  type FloraFoodResources,
  type FloraGroupId,
  type FloraLayer,
  type FoodPlantTopUp,
  type FloraSpeciesId,
  type FloraSpeciesSpec,
  type FloraStand,
  type MarineWaterState,
  type PondWaterState,
  type RegionalPackId,
  type SeasonName,
  type SoilAcidityPreference,
  type SoilFertilityPreference,
  type TileMicroclimate,
  type WetlandZone,
};

export const SEASON_CYCLE_SEC = 120;

/** Seconds over which a plant regrows most of a fruit or seed crop that has been eaten. */
export const FRUIT_REGROW_TAU_SEC = 45;

/** Seconds over which a crop falls once its season is over. */
export const FRUIT_DROP_TAU_SEC = 25;

/** The fruiting tree and bush added for the animals that eat fruit. */
export const FOOD_PLANT_SPECIES: readonly FloraSpeciesId[] = ['crab_apple', 'bramble'];

/** A patch with fewer of them than this is topped up to it, one sprout at a time. */
export const FOOD_PLANT_FLOOR = 12;

/**
 * Seconds of play between two sprouts of the top-up. A sprout is close to full size in about
 * a minute, so each is nearly grown before the next appears, and twelve take nine minutes.
 */
export const FOOD_PLANT_PULSE_SEC = 45;

/** A kind of plant this numerous on the patch can give up a place to a fruiting one. */
export const COMMON_PLANT_COUNT = 40;

/** Steps a year is cut into when a sprout's first two years on a tile are projected: ten seconds each. */
const SPROUT_PROJECTION_STEPS_PER_YEAR = 12;

/** Size and health a top-up sprout starts at, and the lowest its health may fall to in that projection. */
export const TOP_UP_SPROUT_GROWTH = 0.16;
export const TOP_UP_SPROUT_HEALTH = 0.9;
const SPROUT_PROJECTION_MIN_HEALTH = 0.2;
export const MAX_FLORA_STANDS = 760;

export const DEFAULT_POND_WATER_STATE: PondWaterState = {
  dissolvedOxygen: 0.82,
  floatingCover: 0.16,
  submergedBiomass: 0.52,
  plantDetritus: 0.08,
  underwaterLight: 0.72,
};

/**
 * Surface share that water lilies and lotus hold. They root in the bed and feed from the
 * sediment, so the water's nutrients do not limit them; their own pads do.
 */
export const ROOTED_FLOATING_COVER = 0.45;

/** Seconds over which a floating mat spreads or thins toward the cover its water feeds. */
export const FLOATING_COVER_TAU_SEC = 40;

/**
 * A floating patch smaller than this is spent: too thin to hold together. It is also the
 * smallest size a new patch sprouts at, so a sprout is never spent on arrival.
 */
export const SPENT_FLOATING_GROWTH = 0.12;

/**
 * Thinning takes a patch down to this size and no further. From here patches break up one
 * at a time, so a surface its water has stopped feeding does not lose them all at once.
 */
const THINNED_FLOATING_GROWTH = SPENT_FLOATING_GROWTH / 2;

/** Seconds over which a spent patch breaks up. */
export const SPENT_BREAKUP_TAU_SEC = 20;

/** Size at which a thinning patch is gone. */
const FLOATING_PATCH_GONE_GROWTH = 0.035;

/**
 * Spent patches break up only while the surface holds about what its water feeds. Once it
 * is fed this much more than it holds, there is room to spread and small patches grow.
 */
const SURFACE_SHARE_WITH_ROOM = 1.25;

/**
 * While a kind has spent patches, room on the surface goes to the patches already there,
 * and a new one sprouts only once the water feeds this many times what the surface holds.
 */
const SURFACE_SHARE_WIDE_OPEN = 1.5;

/** Base rate of the pond's oxygen exchange, per second. Oxygen settles over about a minute. */
const POND_OXYGEN_RATE_PER_SEC = 0.016;

/**
 * Plants whose leaves lie on the pond surface, and how much of it a full-grown stand of
 * each shades: duckweed as a closed mat, water-lily pads, and the lotus's floating leaves
 * below its raised ones.
 */
const SURFACE_COVER_WEIGHT: Partial<Record<FloraSpeciesId, number>> = {
  common_duckweed: 1.45,
  white_water_lily: 0.95,
  sacred_lotus: 0.55,
};

/**
 * Share of the pond surface that floating plants of every kind can hold between them.
 * Duckweed floats free and takes its nutrients from the water, so runoff sets the ceiling:
 * in clean water the rooted lilies and lotus have the surface to themselves, and in
 * enriched water duckweed closes the gaps between them into a mat.
 */
export function sustainableFloatingCover(pollution: number): number {
  return clamp(0.08 + pollution * 1.25, ROOTED_FLOATING_COVER, 0.97);
}

/** How much of the pond surface the rooted and the free-floating plants each shade now. */
export type PondSurfaceCover = { rooted: number; free: number };

function surfaceCoverDenominator(shallowCount: number, waterTileCount: number): number {
  return Math.max(1, shallowCount * 0.65 + waterTileCount * 0.35);
}

/**
 * The cover the water feeds each kind of floating plant. Rooted plants keep to their own
 * share. Duckweed has what is left of the whole after the pads that are there: the
 * nutrients' addition in enriched water, and in clean water only the part of the rooted
 * share the pads do not reach.
 */
export function floatingSurfaceRoom(cover: PondSurfaceCover, pollution: number): PondSurfaceCover {
  return {
    rooted: ROOTED_FLOATING_COVER,
    free: Math.max(0, sustainableFloatingCover(pollution) - cover.rooted),
  };
}

/**
 * How far each kind of floating plant is from the cover its water feeds: above 1 there is
 * room to spread, below 1 the surface holds more than the water feeds.
 */
export function floatingSurfaceShares(
  cover: PondSurfaceCover,
  pollution: number,
): { rooted: number; free: number } {
  const room = floatingSurfaceRoom(cover, pollution);
  return {
    rooted: clamp(room.rooted / Math.max(0.02, cover.rooted), 0, 4),
    free: clamp(room.free / Math.max(0.02, cover.free), 0, 4),
  };
}

/**
 * Which spent patches of one kind break up over this step, as the factor each one's size
 * is multiplied by; 0 clears the patch. Proportional thinning leaves every patch of a kind
 * the same small fraction of itself, so without this a surface that has thinned keeps all
 * of its patches as specks. Instead the smallest breaks up first, one patch at a time, and
 * the patches that remain take up the cover it leaves.
 *
 * `spent` holds the kind's patches under `SPENT_FLOATING_GROWTH`; `cover` and `room` are
 * what the kind shades now and what its water feeds; `coverOf` is one patch's part of it,
 * and `sproutCover` what the smallest new patch would shade. Water that feeds less than
 * one such patch holds none, so there the last spent patch breaks up as well.
 */
function planSpentBreakUp(
  spent: readonly FloraStand[],
  cover: number,
  room: number,
  sproutCover: number,
  coverOf: (stand: FloraStand) => number,
  dt: number,
): Map<string, number> {
  const plan = new Map<string, number>();
  const feedsAPatch = room >= sproutCover;
  if (spent.length === 0 || (feedsAPatch && room > cover * SURFACE_SHARE_WITH_ROOM)) return plan;

  const smallestFirst = [...spent].sort(
    (a, b) => a.growth - b.growth || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  // A long step clears several patches, but never so many that the surface is left short.
  const leastCover = feedsAPatch ? room / SURFACE_SHARE_WITH_ROOM : 0;
  let timeLeft = dt;
  let coverLeft = cover;
  for (let i = 0; i < smallestFirst.length && timeLeft > 0; i += 1) {
    const stand = smallestFirst[i]!;
    const timeToClear =
      SPENT_BREAKUP_TAU_SEC *
      Math.log(Math.max(1, stand.growth / FLOATING_PATCH_GONE_GROWTH));
    if (timeToClear > timeLeft) {
      plan.set(stand.id, Math.exp(-timeLeft / SPENT_BREAKUP_TAU_SEC));
      break;
    }
    const coverAfter = coverLeft - coverOf(stand);
    if (i > 0 && coverAfter < leastCover) break;
    plan.set(stand.id, 0);
    timeLeft -= timeToClear;
    coverLeft = coverAfter;
  }
  return plan;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

function nextFloraRng(state: { value: number }): number {
  let a = (state.value + 0x6d2b79f5) | 0;
  state.value = a >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function seasonPhaseFromSimTime(simTime: number): number {
  const raw = (simTime / SEASON_CYCLE_SEC) % 1;
  return raw < 0 ? raw + 1 : raw;
}

export function seasonNameFromPhase(phase: number): SeasonName {
  const p = ((phase % 1) + 1) % 1;
  if (p < 0.25) return 'spring';
  if (p < 0.5) return 'summer';
  if (p < 0.75) return 'autumn';
  return 'winter';
}

export function classifyWetlandZone(
  elevation: number,
  waterDistance: number,
  tileSize = 1.5,
): WetlandZone {
  if (elevation < -0.52) return 'deep_water';
  if (elevation < 0) return 'shallow_water';
  if (elevation < 0.16 || (waterDistance <= tileSize * 1.15 && elevation < 0.24)) {
    return 'saturated_soil';
  }
  if (elevation < 0.44 && waterDistance <= tileSize * 2.6) {
    return 'damp_bank';
  }
  return 'upland';
}

export function classifyPatchRegionalZone(
  tile: TerrainTile,
  patchSize = 48,
): RegionalPackId {
  if (isMarineBiome(tile.biome)) {
    return 'marine';
  }
  const nx = tile.x / (patchSize * 0.5);
  const nz = tile.z / (patchSize * 0.5);

  if (
    nx > 0.08 &&
    nz > 0.25 &&
    tile.elevation >= -0.05 &&
    tile.elevation < 0.72 &&
    tile.biome !== 'lava'
  ) {
    return 'tropical';
  }
  if (
    nx < -0.18 &&
    nz > 0.2 &&
    tile.elevation >= 0.12 &&
    tile.elevation < 1.35 &&
    tile.biome !== 'lava'
  ) {
    return 'desert';
  }
  if (
    nx > 0.02 &&
    nz > 0.2 &&
    tile.elevation >= 0.28 &&
    tile.elevation < 1.25
  ) {
    return 'australian';
  }
  if (nx > -0.35 && nx < 0.6 && Math.abs(nz) < 0.42 && tile.elevation < 1.3) {
    return 'japanese_temperate';
  }
  return 'temperate';
}

function computeWaterDistances(grid: TerrainGrid): Float32Array {
  const { width, height, tileSize, tiles } = grid;
  const dist = new Float32Array(width * height);
  const inf = 1e6;
  for (let i = 0; i < tiles.length; i += 1) {
    dist[i] = tiles[i]!.elevation < 0 || isWaterBiome(tiles[i]!.biome) ? 0 : inf;
  }

  const diag = tileSize * Math.SQRT2;
  for (let pass = 0; pass < 2; pass += 1) {
    for (let gy = 0; gy < height; gy += 1) {
      for (let gx = 0; gx < width; gx += 1) {
        const idx = gy * width + gx;
        let best = dist[idx]!;
        const gxL = wrapGridIndex(gx - 1, width);
        const gxR = wrapGridIndex(gx + 1, width);
        const gyU = wrapGridIndex(gy - 1, height);
        best = Math.min(best, dist[gy * width + gxL]! + tileSize);
        best = Math.min(best, dist[gyU * width + gx]! + tileSize);
        best = Math.min(best, dist[gyU * width + gxL]! + diag);
        best = Math.min(best, dist[gyU * width + gxR]! + diag);
        dist[idx] = best;
      }
    }
    for (let gy = height - 1; gy >= 0; gy -= 1) {
      for (let gx = width - 1; gx >= 0; gx -= 1) {
        const idx = gy * width + gx;
        let best = dist[idx]!;
        const gxL = wrapGridIndex(gx - 1, width);
        const gxR = wrapGridIndex(gx + 1, width);
        const gyD = wrapGridIndex(gy + 1, height);
        best = Math.min(best, dist[gy * width + gxR]! + tileSize);
        best = Math.min(best, dist[gyD * width + gx]! + tileSize);
        best = Math.min(best, dist[gyD * width + gxR]! + diag);
        best = Math.min(best, dist[gyD * width + gxL]! + diag);
        dist[idx] = best;
      }
    }
  }
  return dist;
}

export function computeTileMicroclimates(
  terrain: TerrainGrid,
  attrs: AttributeVector = DEFAULT_ATTRIBUTES,
  simTime = 0,
  floraStands: readonly FloraStand[] = [],
  seasonPhaseOverride?: number,
): TileMicroclimate[] {
  const { width, height, patchSize, tileSize, tiles } = terrain;
  const phase = seasonPhaseOverride ?? seasonPhaseFromSimTime(simTime);
  const season = seasonNameFromPhase(phase);

  // Smooth seasonal thermal waves: summer peaks around phase=0.375, winter around phase=0.875.
  const thermalWave = Math.sin((phase - 0.125) * Math.PI * 2);
  const warmPulse = clamp01(0.5 + 0.5 * thermalWave);
  const coldPulse = clamp01(0.5 - 0.5 * thermalWave);
  // Deciduous canopy leaves open in late spring, dense in summer, sparse in winter/early spring.
  const leafOutFactor =
    season === 'summer'
      ? 1
      : season === 'autumn'
        ? 0.72
        : season === 'spring'
          ? 0.42
          : 0.25;

  const waterDistances = computeWaterDistances(terrain);
  const standCanopy = new Float32Array(width * height);
  const nurseGrid = new Float32Array(width * height);

  for (const stand of floraStands) {
    if (
      stand.gridX < 0 ||
      stand.gridX >= width ||
      stand.gridY < 0 ||
      stand.gridY >= height
    ) {
      continue;
    }
    const spec = FLORA_SPECIES_SPECS[stand.speciesId];
    const vigor = stand.growth * stand.health;
    const idx = stand.gridY * width + stand.gridX;
    if (spec.canopyContribution > 0) {
      const evergreen =
        spec.id === 'scots_pine' ||
        spec.id === 'japanese_black_pine' ||
        spec.id === 'japanese_camellia' ||
        spec.id === 'sydney_red_gum' ||
        spec.id === 'kapok';
      const seasonalLeaf = evergreen ? 0.95 : leafOutFactor;
      standCanopy[idx] = Math.min(
        1,
        standCanopy[idx]! + vigor * spec.canopyContribution * seasonalLeaf,
      );
    }
    if (spec.nursePlant && vigor >= 0.2) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = wrapGridIndex(stand.gridX + dx, width);
          const ny = wrapGridIndex(stand.gridY + dy, height);
          const weight = dx === 0 && dy === 0 ? 0.85 : 0.5;
          const nIdx = ny * width + nx;
          nurseGrid[nIdx] = Math.max(nurseGrid[nIdx]!, clamp01(vigor * weight));
        }
      }
    }
  }

  const out: TileMicroclimate[] = new Array(tiles.length);
  for (let i = 0; i < tiles.length; i += 1) {
    const tile = tiles[i]!;
    const waterDistance = waterDistances[i]!;
    const wetlandZone = classifyWetlandZone(tile.elevation, waterDistance, tileSize);
    const regionalZone = classifyPatchRegionalZone(tile, patchSize);
    const waterDepth = tile.elevation < 0 ? -tile.elevation : 0;

    const regionalWarmth =
      regionalZone === 'tropical'
        ? 0.28
        : regionalZone === 'desert'
          ? 0.26
          : regionalZone === 'australian'
            ? 0.16
            : regionalZone === 'japanese_temperate'
              ? 0.04
              : 0;
    const regionalFrostShelter =
      regionalZone === 'tropical'
        ? 0.34
        : regionalZone === 'desert'
          ? 0.16
          : regionalZone === 'australian'
            ? 0.14
            : 0;

    const elevCold = Math.max(0, tile.elevation) * 0.24;
    const elevCool = Math.max(0, tile.elevation) * 0.14;
    const lavaHeat = tile.biome === 'lava' ? 0.55 : 0;

    const winterCold = clamp01(
      0.16 +
        coldPulse * 0.48 +
        elevCold -
        regionalFrostShelter -
        (waterDepth > 0.05 ? 0.1 : 0),
    );
    const summerHeat = clamp01(
      0.24 +
        warmPulse * 0.44 +
        regionalWarmth -
        elevCool +
        attrs.pollution * 0.08 +
        lavaHeat,
    );

    const waterProximity = Math.exp(-waterDistance / (tileSize * 3.4));
    const aridBias =
      regionalZone === 'desert'
        ? 0.34
        : regionalZone === 'australian'
          ? 0.16
          : regionalZone === 'tropical'
            ? -0.18
            : 0;

    const soilWetness =
      tile.biome === 'lava'
        ? 0
        : waterDepth > 0
          ? 1
          : clamp01(
              0.36 +
                waterProximity * 0.52 +
                attrs.recovery * 0.12 -
                attrs.waterDemand * 0.24 -
                tile.slope * 0.18 -
                aridBias -
                warmPulse * 0.08,
            );

    const canopyCover = clamp01(
      Math.max(tile.treeDensity * leafOutFactor, standCanopy[i]!),
    );
    const humidity = clamp01(
      0.34 +
        waterProximity * 0.34 +
        canopyCover * 0.16 +
        (regionalZone === 'tropical' ? 0.22 : 0) -
        (regionalZone === 'desert' ? 0.26 : 0) -
        attrs.waterDemand * 0.12,
    );
    const drought =
      waterDepth > 0
        ? 0
        : clamp01(
            (1 - soilWetness) * 0.78 +
              summerHeat * 0.22 +
              attrs.waterDemand * 0.14 -
              canopyCover * 0.08,
          );
    const dryingWind = clamp01(
      (0.22 + tile.slope * 0.35 + summerHeat * 0.35 + (1 - humidity) * 0.32) *
        (1 - canopyCover * 0.55),
    );

    const solarSeason = 0.72 + warmPulse * 0.28;
    const understoryLight = clamp01(solarSeason * (1 - canopyCover * 0.76));

    // Soil acidity: 1 = acidic (peat/conifer/sandstone/humid forest), 0 = alkaline (desert caliche/ash/limestone).
    const baseAcidity =
      wetlandZone === 'saturated_soil' && regionalZone === 'temperate'
        ? 0.74
        : tile.biome === 'forest' || regionalZone === 'australian' || regionalZone === 'tropical'
          ? 0.68
          : regionalZone === 'desert' || tile.biome === 'dirt' || tile.biome === 'lava'
            ? 0.22
            : 0.52;
    const soilAcidity = clamp01(
      baseAcidity - attrs.pollution * 0.14 + attrs.recovery * 0.06,
    );
    const soilReaction =
      soilAcidity >= 0.62 ? 'acidic' : soilAcidity <= 0.36 ? 'alkaline' : 'neutral';

    const baseFertility =
      tile.biome === 'lava' || tile.biome === 'snow_peak'
        ? 0.05
        : regionalZone === 'desert' || regionalZone === 'australian' || tile.biome === 'mountain'
          ? 0.26
          : wetlandZone === 'saturated_soil' || wetlandZone === 'shallow_water'
            ? 0.68
            : tile.biome === 'forest' || tile.biome === 'flower_meadow'
              ? 0.56
              : 0.62;
    const soilFertility = clamp01(
      baseFertility +
        attrs.landIntensity * 0.18 +
        attrs.recovery * 0.08 -
        tile.slope * 0.2,
    );
    const soilFertilityClass =
      soilFertility <= 0.36 ? 'poor' : soilFertility >= 0.64 ? 'fertile' : 'moderate';

    out[i] = {
      gx: tile.gx,
      gy: tile.gy,
      regionalZone,
      winterCold,
      summerHeat,
      drought,
      dryingWind,
      soilWetness,
      waterDepth,
      waterDistance,
      wetlandZone,
      humidity,
      canopyCover,
      understoryLight,
      soilAcidity,
      soilReaction,
      soilFertility,
      soilFertilityClass,
      nurseShade: nurseGrid[i]!,
    };
  }

  return out;
}

export type FloraPerformanceBreakdown = {
  coldStress: number;
  heatStress: number;
  droughtStress: number;
  floodStress: number;
  alkalineStress: number;
  shadeStress: number;
  competitionStress: number;
  zonationFactor: number;
  acidityFactor: number;
  fertilityFactor: number;
  lightFactor: number;
  warmthFactor: number;
  growthDeltaPerSec: number;
  healthDeltaPerSec: number;
  floweringTarget: number;
  fruitingTarget: number;
};

export type FloraEvalContext = {
  pondState?: PondWaterState;
  grassCompetition?: number;
  seasonPhase?: number;
  pollution?: number;
  /** For a floating pond plant, its `floatingSurfaceShares` value. Unset means unlimited room. */
  surfaceShare?: number;
};

function wetlandZoneAffinity(
  preferred: WetlandZone,
  actual: WetlandZone,
  layer: FloraLayer,
): number {
  if (layer === 'submerged_aquatic') {
    if (actual === 'shallow_water') return 1;
    if (actual === 'deep_water') return 0.92;
    return 0;
  }
  if (layer === 'floating_aquatic') {
    if (actual === 'shallow_water') return 1;
    if (actual === 'deep_water') return 0.78;
    return 0;
  }
  if (preferred === actual) return 1;

  const order: Record<WetlandZone, number> = {
    upland: 0,
    damp_bank: 1,
    saturated_soil: 2,
    shallow_water: 3,
    deep_water: 4,
  };
  const diff = Math.abs(order[preferred] - order[actual]);
  if (actual === 'deep_water' && preferred !== 'deep_water') return 0;
  if (actual === 'shallow_water' && preferred === 'upland') return 0;
  if (preferred === 'shallow_water' && actual === 'upland') return 0;
  if (diff === 1) return 0.72;
  if (diff === 2) return 0.25;
  return 0.04;
}

export function evaluateFloraPerformance(
  spec: FloraSpeciesSpec,
  climate: TileMicroclimate,
  standGrowth = 0.5,
  ctx: FloraEvalContext = {},
): FloraPerformanceBreakdown {
  const isSeedling = standGrowth < 0.45;
  const nurseRelief =
    spec.regionalPack === 'desert' && isSeedling ? climate.nurseShade : 0;
  const season = seasonNameFromPhase(ctx.seasonPhase ?? 0.35);
  const pollution = ctx.pollution ?? 0.2;

  // 1) Winter cold / frost axis (water thermally buffers dormant lotus & water-lily rhizomes).
  const submergedDormantBuffer =
    spec.winterDormancySurvivesWater &&
    climate.waterDepth >= 0.06 &&
    climate.winterCold < 0.88;
  const effectiveCold = submergedDormantBuffer
    ? climate.winterCold * 0.46
    : Math.max(0, climate.winterCold - nurseRelief * 0.16);
  const frostExcess = Math.max(0, effectiveCold - spec.coldTolerance);
  const coldStress =
    frostExcess * (spec.regionalPack === 'tropical' ? 2.1 : 1.35);

  // 2) Summer heat, drying-wind leaf scorch, and minimum warmth requirement.
  const effectiveHeat = Math.max(0, climate.summerHeat - nurseRelief * 0.24);
  const rawHeatExcess = Math.max(0, effectiveHeat - spec.heatTolerance);
  const windScorch =
    spec.windDesiccationSensitivity *
    Math.max(0, effectiveHeat - 0.42) *
    Math.max(climate.drought, climate.dryingWind * 0.85);
  const heatStress = rawHeatExcess * 1.3 + windScorch * 0.95;

  const warmthSpan = Math.max(0.12, 0.78 - spec.minWarmthForGrowth);
  const warmthFactor = clamp01(
    (climate.summerHeat - spec.minWarmthForGrowth * 0.75) / warmthSpan,
  );

  // 3) Drought vs flooding / root-rot / wetland zonation axes.
  const effectiveDrought = Math.max(0, climate.drought - nurseRelief * 0.22);
  let droughtStress =
    Math.max(0, effectiveDrought - spec.droughtTolerance) * 1.45;
  if (
    (spec.wetlandZone === 'shallow_water' || spec.wetlandZone === 'deep_water') &&
    climate.waterDepth < 0.04
  ) {
    droughtStress += (1 - spec.droughtTolerance) * 1.65;
  }

  const maxSafeWetness = 0.28 + spec.floodingTolerance * 0.74;
  let floodStress =
    Math.max(0, climate.soilWetness - maxSafeWetness) *
    (spec.floodingTolerance <= 0.15 ? 1.9 : 1.5);
  if (
    spec.wetlandZone === 'upland' &&
    (climate.wetlandZone === 'shallow_water' || climate.wetlandZone === 'deep_water')
  ) {
    floodStress += 1.4;
  }

  const zonationFactor = wetlandZoneAffinity(
    spec.wetlandZone,
    climate.wetlandZone,
    spec.layer,
  );

  // 4) Humidity match.
  const humidityDiff = Math.abs(climate.humidity - spec.humidityPreference);
  const humidityFactor = clamp(1.08 - humidityDiff * 0.95, 0.2, 1);

  // 5) Light, canopy shade, submerged light attenuation & spring-ephemeral window.
  let availableLight = climate.understoryLight;
  if (spec.layer === 'canopy') {
    const canopyEmergence = clamp01((standGrowth - 0.25) / 0.55);
    const openSkyLight = clamp01(
      climate.understoryLight / Math.max(0.24, 1 - climate.canopyCover * 0.76),
    );
    availableLight =
      climate.understoryLight * (1 - canopyEmergence) +
      openSkyLight * canopyEmergence;
  } else if (spec.layer === 'submerged_aquatic') {
    availableLight = ctx.pondState?.underwaterLight ?? 0.72;
  } else if (spec.layer === 'floating_aquatic' || spec.layer === 'emergent_wetland') {
    availableLight = Math.max(climate.understoryLight, 0.82);
  }

  let lightFactor = 1;
  let shadeStress = 0;
  if (spec.springEphemeral && season === 'spring') {
    lightFactor = clamp(0.65 + availableLight * 0.65, 0.45, 1.1);
  } else if (availableLight < spec.lightPreference - 0.18) {
    const deficit = spec.lightPreference - 0.18 - availableLight;
    if (spec.springEphemeral && (season === 'summer' || season === 'autumn')) {
      lightFactor = 0.35;
      shadeStress = 0;
    } else {
      lightFactor = clamp(1 - deficit * 1.9, 0.05, 1);
      shadeStress = deficit * (spec.layer === 'submerged_aquatic' ? 1.45 : 1.1);
    }
  } else if (
    spec.lightPreference <= 0.38 &&
    availableLight > 0.78 &&
    climate.summerHeat > 0.62
  ) {
    const glare = (availableLight - 0.75) * (climate.summerHeat - 0.55);
    lightFactor = clamp(1 - glare * 1.8, 0.35, 1);
    shadeStress = glare * 0.85;
  }

  // 6) Soil acidity & alkaline chlorosis penalty on acidophiles.
  let acidityFactor = 1;
  let alkalineStress = 0;
  if (spec.soilAcidityPreference === 'acidic') {
    if (climate.soilAcidity < 0.55) {
      const deficit = 0.55 - climate.soilAcidity;
      acidityFactor = clamp(1 - deficit * 2.1, 0.1, 1);
      if (climate.soilAcidity < 0.4) {
        alkalineStress = (0.4 - climate.soilAcidity) * 1.55;
      }
    }
  } else if (spec.soilAcidityPreference === 'alkaline') {
    if (climate.soilAcidity > 0.52) {
      acidityFactor = clamp(1 - (climate.soilAcidity - 0.52) * 1.5, 0.25, 1);
    }
  } else if (spec.soilAcidityPreference === 'neutral') {
    const dist = Math.abs(climate.soilAcidity - 0.5);
    acidityFactor = clamp(1.08 - dist * 1.4, 0.35, 1);
  }

  // 7) Soil fertility & fertile-meadow grass competition.
  let fertilityFactor = 1;
  if (spec.soilFertilityPreference === 'fertile') {
    fertilityFactor = clamp(0.35 + climate.soilFertility * 0.95, 0.28, 1.2);
  } else if (spec.soilFertilityPreference === 'moderate') {
    fertilityFactor = clamp(1.08 - Math.abs(climate.soilFertility - 0.55) * 1.1, 0.45, 1.05);
  } else if (spec.soilFertilityPreference === 'poor') {
    fertilityFactor =
      climate.soilFertility <= 0.5
        ? 1
        : clamp(1 - (climate.soilFertility - 0.5) * 0.85, 0.45, 1);
  } else {
    fertilityFactor = clamp(0.55 + climate.soilFertility * 0.65, 0.5, 1.18);
  }

  const grassComp = ctx.grassCompetition ?? 0;
  const competitionStress =
    spec.competitiveVigour < 0.45 && grassComp > 0.45 && climate.soilFertility > 0.55
      ? (grassComp - 0.45) *
        (0.55 - spec.competitiveVigour) *
        (0.6 + climate.soilFertility) *
        2.6
      : 0;

  // Eutrophic nutrient boost for fast-floating duckweed vs oligotrophic thinning in clean water.
  const nutrientRunoffBoost =
    spec.id === 'common_duckweed'
      ? 0.28 + pollution * 1.95
      : spec.id === 'sphagnum_moss'
        ? Math.max(0.15, 1 - pollution * 1.1)
        : Math.max(0.45, 1 - pollution * 0.25);

  const resourceProduct =
    zonationFactor *
    acidityFactor *
    fertilityFactor *
    lightFactor *
    humidityFactor *
    warmthFactor *
    nutrientRunoffBoost;

  const totalStress =
    coldStress +
    heatStress +
    droughtStress +
    floodStress +
    alkalineStress +
    shadeStress +
    competitionStress +
    (zonationFactor < 0.15 ? 0.55 : 0) +
    (spec.id === 'sphagnum_moss' && pollution > 0.6 ? (pollution - 0.6) * 0.8 : 0);

  // Floating plants stop spreading once the surface holds what its water feeds.
  const surfaceRoom =
    ctx.surfaceShare === undefined ? 1 : clamp01(1 - 1 / Math.max(ctx.surfaceShare, 0.01));

  const positiveGrowth =
    spec.growthRate * resourceProduct * (1 - standGrowth * 0.45) * surfaceRoom;
  const growthLoss = Math.max(0, totalStress - 0.16) * 0.085;
  const growthDeltaPerSec = positiveGrowth - growthLoss;

  const recoveryGain =
    totalStress < 0.18 ? 0.055 * Math.min(1, resourceProduct + 0.25) : 0;
  const healthLoss = Math.max(0, totalStress - 0.14) * 0.16;
  const healthDeltaPerSec = recoveryGain - healthLoss;

  // Flowering & fruiting phenology.
  const canBloom =
    standGrowth >= 0.32 &&
    spec.foodResources.flowers > 0 &&
    zonationFactor > 0.3 &&
    totalStress < 0.35;
  let seasonBloomWeight = 0.55;
  if (spec.springEphemeral || spec.id === 'japanese_mountain_cherry' || spec.id === 'japanese_wisteria') {
    seasonBloomWeight = season === 'spring' ? 1 : season === 'summer' ? 0.25 : 0.05;
  } else if (spec.id === 'sacred_lotus') {
    seasonBloomWeight =
      climate.summerHeat >= 0.56 && (season === 'summer' || season === 'spring')
        ? clamp01((climate.summerHeat - 0.48) * 2.4)
        : 0;
  } else if (spec.id === 'common_ivy') {
    seasonBloomWeight = season === 'autumn' ? 1 : 0.2;
  } else if (spec.id === 'japanese_camellia') {
    seasonBloomWeight = season === 'winter' || season === 'spring' ? 0.95 : 0.15;
  } else {
    seasonBloomWeight =
      season === 'summer' ? 1 : season === 'spring' ? 0.75 : season === 'autumn' ? 0.35 : 0.05;
  }
  const floweringTarget = canBloom
    ? clamp01(seasonBloomWeight * lightFactor * warmthFactor)
    : 0;

  const hasFruitOrSeed =
    spec.foodResources.fruit > 0.08 || spec.foodResources.seeds > 0.2;
  const fruitSeasonWeight =
    spec.id === 'common_ivy'
      ? season === 'winter' || season === 'autumn'
        ? 0.95
        : 0.2
      : season === 'autumn'
        ? 1
        : season === 'summer'
          ? 0.65
          : 0.2;
  const fruitingTarget =
    hasFruitOrSeed && standGrowth >= 0.4 && totalStress < 0.4
      ? clamp01(fruitSeasonWeight * Math.min(1, resourceProduct + 0.3))
      : 0;

  return {
    coldStress,
    heatStress,
    droughtStress,
    floodStress,
    alkalineStress,
    shadeStress,
    competitionStress,
    zonationFactor,
    acidityFactor,
    fertilityFactor,
    lightFactor,
    warmthFactor,
    growthDeltaPerSec,
    healthDeltaPerSec,
    floweringTarget,
    fruitingTarget,
  };
}

export function createFloraStand(opts: {
  id: string;
  speciesId: FloraSpeciesId;
  tile: TerrainTile;
  sphereRadius?: number;
  growth?: number;
  health?: number;
  flowering?: number;
  fruiting?: number;
  bleaching?: number;
  age?: number;
  offsetX?: number;
  offsetZ?: number;
}): FloraStand {
  const spec = FLORA_SPECIES_SPECS[opts.speciesId];
  const radius = opts.sphereRadius ?? SPHERE_RADIUS;
  const x = wrapSimCoord(opts.tile.x + (opts.offsetX ?? 0));
  const z = wrapSimCoord(opts.tile.z + (opts.offsetZ ?? 0));
  const y =
    spec.layer === 'submerged_aquatic' || spec.layer === 'marine_foundation'
      ? Math.min(-0.12, opts.tile.elevation * 0.5)
      : spec.layer === 'floating_aquatic'
        ? 0
        : Math.max(0, opts.tile.elevation);
  const { theta, phi } = patchToSpherical(x, z, radius);

  return {
    id: opts.id,
    speciesId: opts.speciesId,
    gridX: opts.tile.gx,
    gridY: opts.tile.gy,
    x,
    y,
    z,
    theta,
    phi,
    growth: clamp01(opts.growth ?? 0.65),
    health: clamp01(opts.health ?? 0.92),
    flowering: clamp01(opts.flowering ?? 0.25),
    fruiting: clamp01(opts.fruiting ?? 0.2),
    ...(opts.bleaching !== undefined || isCoralSpecies(opts.speciesId)
      ? { bleaching: clamp01(opts.bleaching ?? 0) }
      : {}),
    age: Math.max(0, opts.age ?? 18),
  };
}

/** First colonists of volcanic ash: a tussock grass and a fern, as on young lava and tephra. */
const ASH_PIONEERS: readonly FloraSpeciesId[] = ['red_fescue', 'male_fern'];
/** Nitrogen-fixing clover and heath join them once a thin soil has formed. */
const SCRUB_PIONEERS: readonly FloraSpeciesId[] = ['red_fescue', 'red_clover', 'heather', 'male_fern'];

/**
 * Species a tile can carry: the regional and wetland niche list, narrowed to
 * what its ground can root. Nothing grows on lava, fresh basalt or snow.
 */
function pickTileCandidateSpecies(
  tile: TerrainTile,
  climate: TileMicroclimate,
  ground: GroundType,
): FloraSpeciesId[] {
  if (ground === 'ash_scree') return [...ASH_PIONEERS];
  const niche = pickNicheSpecies(tile, climate).filter((id) =>
    groundSupportsFlora(ground, FLORA_SPECIES_SPECS[id].layer),
  );
  if (ground !== 'pioneer_scrub') return niche;
  return [...new Set([...niche, ...SCRUB_PIONEERS])];
}

function pickNicheSpecies(
  tile: TerrainTile,
  climate: TileMicroclimate,
): FloraSpeciesId[] {
  if (tile.biome === 'lava' || tile.biome === 'snow_peak') return [];

  if (tile.biome === 'coral_reef') {
    return ['staghorn_coral', 'brain_coral'];
  }
  if (tile.biome === 'kelp_forest') {
    return ['giant_kelp', 'eelgrass'];
  }
  if (tile.biome === 'coastal_shelf') {
    return ['eelgrass', 'staghorn_coral', 'giant_kelp'];
  }
  if (tile.biome === 'open_ocean') {
    return ['giant_kelp'];
  }

  if (climate.wetlandZone === 'deep_water') {
    return ['rigid_hornwort', 'common_duckweed'];
  }
  if (climate.wetlandZone === 'shallow_water') {
    if (climate.regionalZone === 'japanese_temperate' || climate.regionalZone === 'tropical') {
      return ['sacred_lotus', 'white_water_lily', 'rigid_hornwort', 'broadleaf_cattail', 'common_duckweed'];
    }
    return ['broadleaf_cattail', 'white_water_lily', 'rigid_hornwort', 'common_duckweed', 'common_reed'];
  }
  if (climate.wetlandZone === 'saturated_soil') {
    if (climate.regionalZone === 'japanese_temperate') {
      return ['japanese_iris', 'common_alder', 'white_willow', 'lesser_pond_sedge', 'common_reed'];
    }
    return ['common_alder', 'white_willow', 'common_reed', 'lesser_pond_sedge', 'sphagnum_moss'];
  }
  if (climate.wetlandZone === 'damp_bank') {
    if (climate.regionalZone === 'tropical') {
      return ['kapok', 'hanging_lobster_claw', 'bromeliad'];
    }
    if (climate.regionalZone === 'japanese_temperate') {
      return ['satsuki_azalea', 'bigleaf_hydrangea', 'siebold_hosta', 'japanese_forest_grass', 'japanese_wisteria'];
    }
    return ['common_alder', 'lesser_pond_sedge', 'male_fern', 'hawthorn', 'red_fescue'];
  }

  // Upland terrestrial niches by regionalZone & biome.
  if (climate.regionalZone === 'tropical') {
    return ['kapok', 'hanging_lobster_claw', 'bromeliad'];
  }
  if (climate.regionalZone === 'desert') {
    return ['foothill_palo_verde', 'saguaro', 'brittlebush'];
  }
  if (climate.regionalZone === 'australian') {
    return ['sydney_red_gum', 'old_man_banksia', 'flannel_flower', 'red_fescue'];
  }
  if (tile.biome === 'mountain') {
    return ['scots_pine', 'rowan', 'heather', 'bilberry', 'silver_birch'];
  }
  if (tile.biome === 'forest') {
    if (climate.regionalZone === 'japanese_temperate') {
      return [
        'japanese_maple',
        'japanese_mountain_cherry',
        'japanese_black_pine',
        'ginkgo',
        'japanese_camellia',
        'madake_bamboo',
        'japanese_forest_grass',
        'siebold_hosta',
      ];
    }
    return [
      'english_oak',
      'silver_birch',
      'scots_pine',
      'rowan',
      'english_bluebell',
      'male_fern',
      'common_ivy',
      'foxglove',
      'bilberry',
      'bramble',
      'crab_apple',
    ];
  }
  if (tile.biome === 'flower_meadow') {
    return ['red_clover', 'oxeye_daisy', 'red_fescue', 'hawthorn', 'foxglove', 'bramble'];
  }
  if (tile.biome === 'dirt') {
    if (climate.soilReaction === 'alkaline') {
      return ['brittlebush', 'red_fescue'];
    }
    return ['heather', 'red_fescue', 'silver_birch'];
  }
  return ['red_fescue', 'red_clover', 'oxeye_daisy', 'hawthorn', 'crab_apple', 'bramble'];
}

export function computePondMetricsFromStands(
  terrain: TerrainGrid,
  stands: readonly FloraStand[],
  attrs: AttributeVector,
  prevPond: PondWaterState = DEFAULT_POND_WATER_STATE,
): Pick<PondWaterState, 'floatingCover' | 'submergedBiomass' | 'underwaterLight'> {
  let waterTileCount = 0;
  let shallowCount = 0;
  for (const tile of terrain.tiles) {
    if (isFreshwaterBiome(tile.biome)) {
      waterTileCount += 1;
      if (tile.biome === 'water_shallow') shallowCount += 1;
    }
  }
  if (waterTileCount === 0) {
    return { floatingCover: 0, submergedBiomass: 0, underwaterLight: 0.85 };
  }

  let floatSum = 0;
  let subSum = 0;
  for (const stand of stands) {
    const spec = FLORA_SPECIES_SPECS[stand.speciesId];
    const vigor = stand.growth * stand.health;
    const surfaceWeight = SURFACE_COVER_WEIGHT[spec.id];
    if (surfaceWeight !== undefined) {
      floatSum += vigor * surfaceWeight;
    } else if (spec.layer === 'submerged_aquatic') {
      subSum += vigor * 1.35;
    }
  }

  const floatingCover = clamp01(
    floatSum / surfaceCoverDenominator(shallowCount, waterTileCount),
  );
  const submergedBiomass = clamp01(subSum / Math.max(1, waterTileCount * 0.55));
  const surfaceLight = 0.92;
  const shadingTransmittance = Math.pow(
    Math.max(0, 1 - floatingCover * 0.9),
    1.35,
  );
  const turbidityFactor = clamp(
    1 - attrs.pollution * 0.28 - prevPond.plantDetritus * 0.2,
    0.25,
    1,
  );
  const underwaterLight = clamp01(
    surfaceLight * shadingTransmittance * turbidityFactor,
  );

  return { floatingCover, submergedBiomass, underwaterLight };
}

export function stepPondWaterState(
  prev: PondWaterState,
  terrain: TerrainGrid,
  stands: readonly FloraStand[],
  attrs: AttributeVector,
  dt: number,
  newDetritusInput = 0,
  fishCount = 0,
  summerWarmth = 0.5,
): PondWaterState {
  const targetMetrics = computePondMetricsFromStands(terrain, stands, attrs, prev);

  const coverBlend = 1 - Math.exp(-0.55 * dt);
  const lightBlend = 1 - Math.exp(-0.65 * dt);
  const floatingCover = clamp01(
    prev.floatingCover + (targetMetrics.floatingCover - prev.floatingCover) * coverBlend,
  );
  const submergedBiomass = clamp01(
    prev.submergedBiomass +
      (targetMetrics.submergedBiomass - prev.submergedBiomass) * coverBlend,
  );

  // Every balance below is solved over the step rather than added per second, so a step of a
  // twentieth of a second and a step of hours of away time end on the same pond.
  const detritusDecayRate = 0.14 + attrs.recovery * (1 - attrs.pollution) * 0.12;
  const detritusKept = Math.exp(-detritusDecayRate * dt);
  const boundedDetritusInput = Math.min(
    0.022 * Math.max(1, dt / 0.05),
    newDetritusInput,
  );
  const detritusInputRate = attrs.pollution * 0.015 + boundedDetritusInput / Math.max(dt, 1e-6);
  const plantDetritus = clamp01(
    prev.plantDetritus * detritusKept +
      (detritusInputRate / detritusDecayRate) * (1 - detritusKept),
  );

  const surfaceLight = 0.92;
  const shadingTransmittance = Math.pow(
    Math.max(0, 1 - floatingCover * 0.9),
    1.35,
  );
  const turbidityFactor = clamp(
    1 - attrs.pollution * 0.28 - plantDetritus * 0.2,
    0.25,
    1,
  );
  const instantaneousLight = clamp01(
    surfaceLight * shadingTransmittance * turbidityFactor,
  );
  const underwaterLight = clamp01(
    prev.underwaterLight + (instantaneousLight - prev.underwaterLight) * lightBlend,
  );

  // Oxygen enters across the open surface, toward saturation, faster where clean streams
  // feed the pond, and from the weed beds photosynthesising in the light below. A floating
  // mat seals the surface and vents its own oxygen to the air. Reaeration is first order in
  // the oxygen deficit, as in the Streeter-Phelps balance.
  const saturationDO = clamp(0.88 - summerWarmth * 0.1, 0.72, 0.94);
  const riparianReaerationBoost = 1 + attrs.recovery * (1 - attrs.pollution) * 0.55;
  const reaerationRate = riparianReaerationBoost * (1 - floatingCover * 0.9);
  const photosynthesisRate = submergedBiomass * underwaterLight * 1.2;

  // Oxygen leaves through the respiration of plants and fish and the decay of dead matter.
  // Each draws in proportion to the oxygen that is there, so the pond runs low, not dry.
  const plantRespirationRate = submergedBiomass * 0.08 + floatingCover * 0.12;
  const detritusDecayDemand =
    plantDetritus * 1.5 * (1 + summerWarmth * 0.35 + attrs.pollution * 0.45);
  // Runoff carries its own load of organic matter and of nutrients that feed decay.
  const runoffDemand = attrs.pollution * 0.3;
  const fishRespirationRate = Math.min(0.12, fishCount * 0.004);
  const demandRate =
    plantRespirationRate + detritusDecayDemand + runoffDemand + fishRespirationRate;

  const exchangeRate = reaerationRate + photosynthesisRate + demandRate;
  const settledOxygen =
    exchangeRate > 0
      ? (reaerationRate * saturationDO + photosynthesisRate) / exchangeRate
      : prev.dissolvedOxygen;
  const oxygenKept = Math.exp(-POND_OXYGEN_RATE_PER_SEC * exchangeRate * dt);

  return {
    dissolvedOxygen: clamp01(
      settledOxygen + (prev.dissolvedOxygen - settledOxygen) * oxygenKept,
    ),
    floatingCover,
    submergedBiomass,
    plantDetritus,
    underwaterLight,
  };
}

export function computeFishHypoxiaStress(pond: PondWaterState): {
  healthLossPerSec: number;
  hungerPenaltyPerSec: number;
  capacityMultiplier: number;
} {
  if (pond.dissolvedOxygen >= 0.45) {
    return {
      healthLossPerSec: 0,
      hungerPenaltyPerSec: 0,
      capacityMultiplier: clamp(0.85 + pond.dissolvedOxygen * 0.25, 0.85, 1.1),
    };
  }
  const deficit = 0.45 - pond.dissolvedOxygen;
  return {
    healthLossPerSec: pond.dissolvedOxygen < 0.3 ? (0.3 - pond.dissolvedOxygen) * 0.55 : 0,
    hungerPenaltyPerSec: deficit * 0.045,
    capacityMultiplier: clamp(pond.dissolvedOxygen / 0.45, 0.15, 1),
  };
}

export function createInitialFloraState(
  terrain: TerrainGrid,
  seed: number,
  attrs: AttributeVector = DEFAULT_ATTRIBUTES,
): {
  floraStands: FloraStand[];
  pondState: PondWaterState;
  marineState: MarineWaterState;
  tileMicroclimates: TileMicroclimate[];
  nextFloraSeq: number;
} {
  const rng = { value: (seed ^ 0x4f10_7a91) >>> 0 };
  const initialClimates = computeTileMicroclimates(terrain, attrs, 0, []);
  const initialGround = describeTerrainEnvironment(terrain).ground;
  const stands: FloraStand[] = [];
  let seq = 1;

  for (let i = 0; i < terrain.tiles.length; i += 1) {
    if (stands.length >= MAX_FLORA_STANDS) break;
    const tile = terrain.tiles[i]!;
    const climate = initialClimates[i]!;
    const candidates = pickTileCandidateSpecies(
      tile,
      climate,
      GROUND_TYPES[initialGround[i]!]!,
    );
    if (candidates.length === 0) continue;

    const densityChance =
      tile.biome === 'forest' ||
      tile.biome === 'flower_meadow' ||
      tile.biome === 'water_shallow' ||
      tile.biome === 'coral_reef' ||
      tile.biome === 'kelp_forest' ||
      climate.wetlandZone === 'saturated_soil'
        ? 0.72
        : tile.biome === 'grass' ||
            tile.biome === 'coastal_shelf' ||
            climate.wetlandZone === 'damp_bank'
          ? 0.55
          : tile.biome === 'water_deep'
            ? 0.38
            : tile.biome === 'open_ocean'
              ? 0.14
              : 0.32;

    if (nextFloraRng(rng) > densityChance) continue;

    const primaryId =
      candidates[Math.floor(nextFloraRng(rng) * candidates.length)]!;
    stands.push(
      createFloraStand({
        id: `flora-${seq}`,
        speciesId: primaryId,
        tile,
        sphereRadius: terrain.sphereRadius,
        growth: 0.5 + nextFloraRng(rng) * 0.38,
        health: 0.84 + nextFloraRng(rng) * 0.16,
        flowering: 0.2 + nextFloraRng(rng) * 0.45,
        fruiting: 0.15 + nextFloraRng(rng) * 0.35,
        age: 12 + nextFloraRng(rng) * 45,
        offsetX: (nextFloraRng(rng) - 0.5) * terrain.tileSize * 0.45,
        offsetZ: (nextFloraRng(rng) - 0.5) * terrain.tileSize * 0.45,
      }),
    );
    seq += 1;

    // Add an understory / companion layer on rich forest, meadow, desert-nurse, or shallow pond tiles.
    if (
      stands.length < MAX_FLORA_STANDS &&
      candidates.length >= 2 &&
      (tile.biome === 'forest' ||
        tile.biome === 'flower_meadow' ||
        tile.biome === 'water_shallow' ||
        climate.regionalZone === 'desert') &&
      nextFloraRng(rng) < 0.36
    ) {
      const primaryLayer = FLORA_SPECIES_SPECS[primaryId].layer;
      const companionPool = candidates.filter(
        (cid) => cid !== primaryId && FLORA_SPECIES_SPECS[cid].layer !== primaryLayer,
      );
      if (companionPool.length > 0) {
        const compId =
          companionPool[Math.floor(nextFloraRng(rng) * companionPool.length)]!;
        stands.push(
          createFloraStand({
            id: `flora-${seq}`,
            speciesId: compId,
            tile,
            sphereRadius: terrain.sphereRadius,
            growth: 0.42 + nextFloraRng(rng) * 0.36,
            health: 0.82 + nextFloraRng(rng) * 0.16,
            flowering: 0.2 + nextFloraRng(rng) * 0.4,
            fruiting: 0.15 + nextFloraRng(rng) * 0.3,
            age: 8 + nextFloraRng(rng) * 30,
            offsetX: (nextFloraRng(rng) - 0.5) * terrain.tileSize * 0.55,
            offsetZ: (nextFloraRng(rng) - 0.5) * terrain.tileSize * 0.55,
          }),
        );
        seq += 1;
      }
    }
  }

  const tileMicroclimates = computeTileMicroclimates(terrain, attrs, 0, stands);
  const metrics = computePondMetricsFromStands(terrain, stands, attrs);
  const pondState: PondWaterState = {
    ...DEFAULT_POND_WATER_STATE,
    ...metrics,
  };
  const marineState = computeMarineWaterEquilibrium(attrs, stands, terrain);
  for (const s of stands) {
    if (isCoralSpecies(s.speciesId)) {
      s.bleaching = computeCoralBleachingIndex(marineState, s.speciesId);
    }
  }

  return {
    floraStands: stands,
    pondState,
    marineState,
    tileMicroclimates,
    nextFloraSeq: seq,
  };
}

export function buildFloraTileIndex(
  stands: readonly FloraStand[],
  width: number,
  height: number,
): Map<number, FloraStand[]> {
  const map = new Map<number, FloraStand[]>();
  for (const stand of stands) {
    if (
      stand.gridX < 0 ||
      stand.gridX >= width ||
      stand.gridY < 0 ||
      stand.gridY >= height
    ) {
      continue;
    }
    const idx = stand.gridY * width + stand.gridX;
    const bucket = map.get(idx);
    if (bucket) {
      bucket.push(stand);
    } else {
      map.set(idx, [stand]);
    }
  }
  return map;
}

export function stepFloraState(opts: {
  terrain: TerrainGrid;
  floraStands: readonly FloraStand[];
  pondState: PondWaterState;
  marineState?: MarineWaterState;
  attrs: AttributeVector;
  simTime: number;
  dt: number;
  fishCount: number;
  seaOtterCount?: number;
  nextFloraSeq: number;
  rng: { value: number };
  seasonPhaseOverride?: number;
  /** Absent for a world saved before the top-up kept count: it starts from nothing given way. */
  foodPlantTopUp?: FoodPlantTopUp;
  /**
   * False while time away is being caught up: the top-up plants only in play, so a sprout
   * arrives where it can be seen arriving and the catch-up does not pay for the search.
   */
  topUpFoodPlants?: boolean;
}): {
  floraStands: FloraStand[];
  pondState: PondWaterState;
  marineState: MarineWaterState;
  tileMicroclimates: TileMicroclimate[];
  nextFloraSeq: number;
  foodPlantTopUp: FoodPlantTopUp;
} {
  const { terrain, attrs, simTime, dt, fishCount, rng } = opts;
  const prevMarine = opts.marineState ?? DEFAULT_MARINE_WATER_STATE;
  const seaOtterCount = opts.seaOtterCount ?? 2;
  const { width, height, tiles } = terrain;
  const tileGround = describeTerrainEnvironment(terrain).ground;
  const seasonPhase =
    opts.seasonPhaseOverride ?? seasonPhaseFromSimTime(simTime);

  const tileMicroclimates = computeTileMicroclimates(
    terrain,
    attrs,
    simTime,
    opts.floraStands,
    seasonPhase,
  );

  const grassVigourGrid = new Float32Array(width * height);
  const standCountGrid = new Uint8Array(width * height);
  const tileLayersGrid = new Map<number, Set<FloraLayer>>();
  let rootedSurfaceSum = 0;
  let freeSurfaceSum = 0;
  const spentRooted: FloraStand[] = [];
  const spentFree: FloraStand[] = [];
  for (const stand of opts.floraStands) {
    if (
      stand.gridX < 0 ||
      stand.gridX >= width ||
      stand.gridY < 0 ||
      stand.gridY >= height
    ) {
      continue;
    }
    const idx = stand.gridY * width + stand.gridX;
    standCountGrid[idx] = Math.min(255, standCountGrid[idx]! + 1);
    const spec = FLORA_SPECIES_SPECS[stand.speciesId];
    let layerSet = tileLayersGrid.get(idx);
    if (!layerSet) {
      layerSet = new Set();
      tileLayersGrid.set(idx, layerSet);
    }
    layerSet.add(spec.layer);
    if (spec.group === 'grass_bamboo' || spec.competitiveVigour >= 0.8) {
      grassVigourGrid[idx] = Math.max(
        grassVigourGrid[idx]!,
        stand.growth * stand.health * spec.competitiveVigour,
      );
    }
    const surfaceWeight = SURFACE_COVER_WEIGHT[stand.speciesId];
    if (surfaceWeight !== undefined) {
      const shaded = stand.growth * stand.health * surfaceWeight;
      const freeFloating = stand.speciesId === 'common_duckweed';
      if (freeFloating) freeSurfaceSum += shaded;
      else rootedSurfaceSum += shaded;
      if (stand.growth < SPENT_FLOATING_GROWTH && isFreshwaterBiome(tiles[idx]!.biome)) {
        (freeFloating ? spentFree : spentRooted).push(stand);
      }
    }
  }

  const nextStands: FloraStand[] = [];
  let aquaticDetritusInput = 0;
  let pondWarmthSum = 0;
  let pondTileCount = 0;
  let pondShallowCount = 0;
  for (let i = 0; i < tiles.length; i += 1) {
    if (isFreshwaterBiome(tiles[i]!.biome)) {
      pondWarmthSum += tileMicroclimates[i]!.summerHeat;
      pondTileCount += 1;
      if (tiles[i]!.biome === 'water_shallow') pondShallowCount += 1;
    }
  }
  const avgPondWarmth = pondTileCount > 0 ? pondWarmthSum / pondTileCount : 0.5;

  const surfaceDenominator = surfaceCoverDenominator(pondShallowCount, pondTileCount);
  const surfaceCover: PondSurfaceCover = {
    rooted: clamp01(rootedSurfaceSum / surfaceDenominator),
    free: clamp01(freeSurfaceSum / surfaceDenominator),
  };
  const surfaceRoom = floatingSurfaceRoom(surfaceCover, attrs.pollution);
  const surfaceShares = floatingSurfaceShares(surfaceCover, attrs.pollution);
  const patchCover = (stand: FloraStand): number =>
    (stand.growth * stand.health * (SURFACE_COVER_WEIGHT[stand.speciesId] ?? 0)) /
    surfaceDenominator;
  const sproutCover = (speciesId: FloraSpeciesId): number =>
    ((SURFACE_COVER_WEIGHT[speciesId] ?? 0) * SPENT_FLOATING_GROWTH) / surfaceDenominator;
  const spentBreakUp = new Map([
    ...planSpentBreakUp(
      spentRooted,
      surfaceCover.rooted,
      surfaceRoom.rooted,
      sproutCover('sacred_lotus'),
      patchCover,
      dt,
    ),
    ...planSpentBreakUp(
      spentFree,
      surfaceCover.free,
      surfaceRoom.free,
      sproutCover('common_duckweed'),
      patchCover,
      dt,
    ),
  ]);
  /**
   * Whether a new floating patch can sprout: the water feeds its kind enough more cover to
   * carry one, and the patches already there are not waiting on that room. Otherwise new
   * patches would keep replacing the ones that break up.
   */
  const sproutFits = (speciesId: FloraSpeciesId): boolean => {
    if (SURFACE_COVER_WEIGHT[speciesId] === undefined) return true;
    const freeFloating = speciesId === 'common_duckweed';
    const kind = freeFloating ? 'free' : 'rooted';
    if (
      (freeFloating ? spentFree : spentRooted).length > 0 &&
      surfaceRoom[kind] <= surfaceCover[kind] * SURFACE_SHARE_WIDE_OPEN
    ) {
      return false;
    }
    return surfaceRoom[kind] - surfaceCover[kind] >= sproutCover(speciesId);
  };
  const surfaceShareOf = (speciesId: FloraSpeciesId): number | undefined =>
    SURFACE_COVER_WEIGHT[speciesId] === undefined
      ? undefined
      : speciesId === 'common_duckweed'
        ? surfaceShares.free
        : surfaceShares.rooted;
  const surfaceEased = 1 - Math.exp(-dt / FLOATING_COVER_TAU_SEC);

  const phenologyBlend = 1 - Math.exp(-0.45 * dt);
  const fruitRegrowBlend = 1 - Math.exp(-dt / FRUIT_REGROW_TAU_SEC);
  const fruitDropBlend = 1 - Math.exp(-dt / FRUIT_DROP_TAU_SEC);
  const bleachBlend = 1 - Math.exp(-0.18 * dt);

  for (const prev of opts.floraStands) {
    if (
      prev.gridX < 0 ||
      prev.gridX >= width ||
      prev.gridY < 0 ||
      prev.gridY >= height
    ) {
      continue;
    }
    const idx = prev.gridY * width + prev.gridX;
    const tile = tiles[idx]!;

    // Direct molten lava contact consumes botanical stands immediately.
    if (tile.biome === 'lava') {
      standCountGrid[idx] = Math.max(0, standCountGrid[idx]! - 1);
      continue;
    }

    const spec = FLORA_SPECIES_SPECS[prev.speciesId];
    const climate = tileMicroclimates[idx]!;

    let growthDeltaPerSec: number;
    let healthDeltaPerSec: number;
    let floweringTarget = 0;
    let fruitingTarget = 0;
    let bleachingTarget = prev.bleaching ?? 0;
    let surfaceShare: number | undefined;

    if (
      tile.biome === 'snow_peak' ||
      !groundSupportsFlora(GROUND_TYPES[tileGround[idx]!]!, spec.layer)
    ) {
      // Gradual senescence on snow, or on ground that no longer roots this plant
      // (ash and basalt spreading ahead of a flow), rather than instant removal.
      growthDeltaPerSec = -0.055;
      healthDeltaPerSec = -0.22;
    } else if (isMarineFloraSpecies(prev.speciesId)) {
      if (!isMarineBiome(tile.biome)) {
        growthDeltaPerSec = -0.08;
        healthDeltaPerSec = -0.35;
      } else {
        const mPerf = evaluateMarineFloraPerformance(
          prev.speciesId,
          tile,
          prevMarine,
          prev.growth,
          seaOtterCount,
        );
        growthDeltaPerSec = mPerf.growthDeltaPerSec;
        healthDeltaPerSec = mPerf.healthDeltaPerSec;
        bleachingTarget = mPerf.bleachingTarget;
        floweringTarget = isCoralSpecies(prev.speciesId)
          ? clamp01(1 - bleachingTarget)
          : 0.25;
        fruitingTarget = prev.speciesId === 'giant_kelp' ? 0.65 : 0.3;
      }
    } else if (isMarineBiome(tile.biome)) {
      // Osmotic salinity stress prevents freshwater/upland plants from colonizing seawater.
      growthDeltaPerSec = -0.08;
      healthDeltaPerSec = -0.38;
    } else {
      surfaceShare = isFreshwaterBiome(tile.biome) ? surfaceShareOf(prev.speciesId) : undefined;
      const perf = evaluateFloraPerformance(spec, climate, prev.growth, {
        pondState: opts.pondState,
        grassCompetition: grassVigourGrid[idx]!,
        seasonPhase,
        pollution: attrs.pollution,
        surfaceShare,
      });
      growthDeltaPerSec = perf.growthDeltaPerSec;
      healthDeltaPerSec = perf.healthDeltaPerSec;
      floweringTarget = perf.floweringTarget;
      fruitingTarget = perf.fruitingTarget;
    }

    const nextHealth = clamp01(prev.health + healthDeltaPerSec * dt);
    const senescenceShrink =
      healthDeltaPerSec < 0 && nextHealth < 0.38
        ? (0.38 - nextHealth) * 0.09 * dt
        : 0;
    let nextGrowth = clamp(
      prev.growth + growthDeltaPerSec * dt - senescenceShrink,
      0.03,
      1,
    );

    // Floating plants ease toward the cover their water feeds: they spread no faster than
    // that, and thin back when the surface holds more than the water can feed. Each stand
    // moves in proportion to its size, so the whole surface lands on that cover without
    // overshooting it, however long the step.
    if (surfaceShare !== undefined) {
      const fairGrowth = clamp(prev.growth * (1 + (surfaceShare - 1) * surfaceEased), 0.03, 1);
      nextGrowth = Math.min(
        nextGrowth,
        surfaceShare >= 1
          ? Math.max(prev.growth, fairGrowth)
          : Math.max(fairGrowth, Math.min(prev.growth, THINNED_FLOATING_GROWTH)),
      );
      // A spent patch breaks up, however much the rest of the surface is growing.
      const breakUp = spentBreakUp.get(prev.id);
      if (breakUp !== undefined) nextGrowth = Math.min(nextGrowth, prev.growth * breakUp);
      const gone =
        nextGrowth <= FLOATING_PATCH_GONE_GROWTH && (surfaceShare < 1 || breakUp !== undefined);
      if (nextGrowth < prev.growth) {
        // Fronds that die back sink and rot.
        aquaticDetritusInput +=
          (prev.growth - (gone ? 0 : nextGrowth)) * prev.health * 0.08;
      }
      if (gone) {
        // A patch the water no longer feeds, or one too thin to hold together, is gone.
        standCountGrid[idx] = Math.max(0, standCountGrid[idx]! - 1);
        continue;
      }
    }

    if (
      (spec.layer === 'submerged_aquatic' ||
        spec.layer === 'floating_aquatic' ||
        spec.layer === 'emergent_wetland') &&
      nextHealth < prev.health
    ) {
      aquaticDetritusInput += (prev.health - nextHealth) * prev.growth * 0.08;
    }

    if (nextHealth <= 0.02) {
      if (
        isWaterBiome(tile.biome) ||
        climate.wetlandZone === 'saturated_soil'
      ) {
        aquaticDetritusInput += prev.growth * 0.05;
      }
      standCountGrid[idx] = Math.max(0, standCountGrid[idx]! - 1);
      continue;
    }

    const y =
      spec.layer === 'submerged_aquatic' || spec.layer === 'marine_foundation'
        ? Math.min(-0.12, tile.elevation * 0.5)
        : spec.layer === 'floating_aquatic'
          ? 0
          : Math.max(0, tile.elevation);

    nextStands.push({
      ...prev,
      y,
      growth: nextGrowth,
      health: nextHealth,
      flowering: clamp01(
        prev.flowering + (floweringTarget - prev.flowering) * phenologyBlend,
      ),
      // A crop that has been eaten comes back slowly, and one the season ends drops off
      // over a while, not at a stroke.
      fruiting: clamp01(
        prev.fruiting +
          (fruitingTarget - prev.fruiting) *
            (fruitingTarget > prev.fruiting ? fruitRegrowBlend : fruitDropBlend),
      ),
      ...(isCoralSpecies(prev.speciesId)
        ? {
            bleaching: clamp01(
              (prev.bleaching ?? 0) +
                (bleachingTarget - (prev.bleaching ?? 0)) * bleachBlend,
            ),
          }
        : {}),
      age: prev.age + dt,
    });
  }

  // Gentle ecological succession / colonization on open or multi-story habitable tiles.
  // Newly colonized stands always germinate as small sprouts (growth 0.12–0.20).
  let nextSeq = opts.nextFloraSeq;
  const colonizeChance = clamp01((0.42 + attrs.recovery * 0.25) * Math.min(2, dt / 0.05));
  if (nextStands.length < MAX_FLORA_STANDS - 2 && nextFloraRng(rng) < colonizeChance) {
    const probeIdx = Math.floor(nextFloraRng(rng) * tiles.length);
    const probeTile = tiles[probeIdx]!;
    const climate = tileMicroclimates[probeIdx]!;
    const maxTileStands =
      probeTile.biome === 'forest' ||
      probeTile.biome === 'flower_meadow' ||
      probeTile.biome === 'water_shallow' ||
      climate.regionalZone === 'desert'
        ? 2
        : 1;

    const existingLayers = tileLayersGrid.get(probeIdx);
    // Pond plants live at different depths and do not crowd each other off a tile: reeds
    // at the margin, leaves on the surface and a weed bed below can share it, one of each.
    const hasOpenSlot =
      standCountGrid[probeIdx]! < maxTileStands || isFreshwaterBiome(probeTile.biome);

    if (
      hasOpenSlot &&
      probeTile.biome !== 'lava' &&
      probeTile.biome !== 'snow_peak'
    ) {
      const rawCandidates = pickTileCandidateSpecies(
        probeTile,
        climate,
        GROUND_TYPES[tileGround[probeIdx]!]!,
      );
      const candidates = existingLayers
        ? rawCandidates.filter(
            (cid) => !existingLayers.has(FLORA_SPECIES_SPECS[cid].layer),
          )
        : rawCandidates;

      if (candidates.length > 0) {
        const chosen =
          candidates[Math.floor(nextFloraRng(rng) * candidates.length)]!;
        const sproutGrowth = 0.12 + nextFloraRng(rng) * 0.08;
        const canColonize = isMarineFloraSpecies(chosen)
          ? isMarineBiome(probeTile.biome) &&
            evaluateMarineFloraPerformance(chosen, probeTile, prevMarine, sproutGrowth, seaOtterCount)
              .growthDeltaPerSec > 0
          : !isMarineBiome(probeTile.biome) &&
            (() => {
              const check = evaluateFloraPerformance(
                FLORA_SPECIES_SPECS[chosen],
                climate,
                sproutGrowth,
                {
                  pondState: opts.pondState,
                  seasonPhase,
                  pollution: attrs.pollution,
                  surfaceShare: isFreshwaterBiome(probeTile.biome)
                    ? surfaceShareOf(chosen)
                    : undefined,
                },
              );
              return (
                check.growthDeltaPerSec > 0 &&
                check.healthDeltaPerSec >= -0.01 &&
                (!isFreshwaterBiome(probeTile.biome) || sproutFits(chosen))
              );
            })();
        if (canColonize) {
          nextStands.push(
            createFloraStand({
              id: `flora-${nextSeq}`,
              speciesId: chosen,
              tile: probeTile,
              sphereRadius: terrain.sphereRadius,
              growth: sproutGrowth,
              health: 0.78 + nextFloraRng(rng) * 0.14,
              flowering: 0,
              fruiting: 0,
              age: 0,
              offsetX: (nextFloraRng(rng) - 0.5) * terrain.tileSize * 0.45,
              offsetZ: (nextFloraRng(rng) - 0.5) * terrain.tileSize * 0.45,
            }),
          );
          nextSeq += 1;
        }
      }
    }
  }

  // A patch short of fruiting plants, such as a world saved before they existed and already
  // full, is topped up to `FOOD_PLANT_FLOOR` gradually: one sprout every
  // `FOOD_PLANT_PULSE_SEC`, on open ground where there is any, and otherwise in the place of
  // a plant of a kind the patch has plenty of. No more than `FOOD_PLANT_FLOOR` plants ever
  // give way, and once the patch has held that many fruiting plants the top-up is over.
  const foodPlantTopUp: FoodPlantTopUp = {
    gaveWay: Math.max(0, opts.foodPlantTopUp?.gaveWay ?? 0),
    complete: Boolean(opts.foodPlantTopUp?.complete),
  };
  if (
    opts.topUpFoodPlants !== false &&
    !foodPlantTopUp.complete &&
    Math.floor(simTime / FOOD_PLANT_PULSE_SEC) !== Math.floor((simTime - dt) / FOOD_PLANT_PULSE_SEC)
  ) {
    const speciesCounts = new Map<FloraSpeciesId, number>();
    for (const s of nextStands) speciesCounts.set(s.speciesId, (speciesCounts.get(s.speciesId) ?? 0) + 1);
    let foodPlants = 0;
    for (const id of FOOD_PLANT_SPECIES) foodPlants += speciesCounts.get(id) ?? 0;
    if (foodPlants >= FOOD_PLANT_FLOOR) {
      foodPlantTopUp.complete = true;
    } else {
      // What stands on each tile: how many plants, which layers, and one of a common kind.
      const plantsOnTile = new Uint8Array(tiles.length);
      const layersOnTile = new Map<number, Set<FloraLayer>>();
      const commonOnTile = new Int32Array(tiles.length).fill(-1);
      for (let i = 0; i < nextStands.length; i += 1) {
        const stand = nextStands[i]!;
        const idx = stand.gridY * width + stand.gridX;
        plantsOnTile[idx] = Math.min(255, plantsOnTile[idx]! + 1);
        let layers = layersOnTile.get(idx);
        if (!layers) layersOnTile.set(idx, (layers = new Set()));
        layers.add(FLORA_SPECIES_SPECS[stand.speciesId].layer);
        if (
          !FOOD_PLANT_SPECIES.includes(stand.speciesId) &&
          (speciesCounts.get(stand.speciesId) ?? 0) >= COMMON_PLANT_COUNT
        ) {
          commonOnTile[idx] = i;
        }
      }
      const roomForAnother = nextStands.length < MAX_FLORA_STANDS - 2;
      const mayGiveWay = foodPlantTopUp.gaveWay < FOOD_PLANT_FLOOR;
      // The patch's climate at each step of the year, worked out only if a tile needs it.
      const stepSec = SEASON_CYCLE_SEC / SPROUT_PROJECTION_STEPS_PER_YEAR;
      const yearClimates: (TileMicroclimate[] | undefined)[] = new Array(SPROUT_PROJECTION_STEPS_PER_YEAR);
      const climateAtStep = (k: number): TileMicroclimate[] => {
        const slot = k % SPROUT_PROJECTION_STEPS_PER_YEAR;
        let climates = yearClimates[slot];
        if (!climates) {
          const at = simTime + slot * stepSec;
          climates = computeTileMicroclimates(
            terrain,
            attrs,
            at,
            opts.floraStands,
            opts.seasonPhaseOverride ?? seasonPhaseFromSimTime(at),
          );
          yearClimates[slot] = climates;
        }
        return climates;
      };
      // Whether a sprout of this kind, planted on this tile now, keeps its health through
      // two years of the patch's seasons as they are, beside the grass already on the tile.
      // A plant that only just survives its first summer or winter does not last a second.
      const staysHealthy = (spec: FloraSpeciesSpec, tileIdx: number): boolean => {
        let health = TOP_UP_SPROUT_HEALTH;
        let growth = TOP_UP_SPROUT_GROWTH;
        let afterFirstYear = 0;
        for (let k = 0; k < SPROUT_PROJECTION_STEPS_PER_YEAR * 2; k += 1) {
          const at = simTime + k * stepSec;
          const perf = evaluateFloraPerformance(spec, climateAtStep(k)[tileIdx]!, growth, {
            pondState: opts.pondState,
            grassCompetition: grassVigourGrid[tileIdx]!,
            seasonPhase: opts.seasonPhaseOverride ?? seasonPhaseFromSimTime(at),
            pollution: attrs.pollution,
          });
          if (k === 0 && perf.growthDeltaPerSec <= 0) return false;
          health = clamp01(health + perf.healthDeltaPerSec * stepSec);
          if (health < SPROUT_PROJECTION_MIN_HEALTH) return false;
          const shrink =
            perf.healthDeltaPerSec < 0 && health < 0.38 ? (0.38 - health) * 0.09 * stepSec : 0;
          growth = clamp(growth + perf.growthDeltaPerSec * stepSec - shrink, 0.03, 1);
          if (k === SPROUT_PROJECTION_STEPS_PER_YEAR - 1) afterFirstYear = health;
        }
        // A second year that ends lower than the first is a plant on its way out.
        return health >= afterFirstYear - 0.02;
      };
      const sproutFor = (tileIdx: number, pick: number): FloraSpeciesId | null => {
        const tile = tiles[tileIdx]!;
        const candidates = pickTileCandidateSpecies(
          tile,
          tileMicroclimates[tileIdx]!,
          GROUND_TYPES[tileGround[tileIdx]!]!,
        ).filter((id) => FOOD_PLANT_SPECIES.includes(id));
        const layers = layersOnTile.get(tileIdx);
        for (let k = 0; k < candidates.length; k += 1) {
          const id = candidates[(k + pick) % candidates.length]!;
          const spec = FLORA_SPECIES_SPECS[id];
          if (layers?.has(spec.layer)) continue;
          if (staysHealthy(spec, tileIdx)) return id;
        }
        return null;
      };
      // Every tile is looked at, from a random start, so an open spot is found if there is
      // one. Failing that, the sprout takes the place of a plant of the most numerous kind
      // that has one on a tile where the sprout would do well.
      const startIdx = Math.floor(nextFloraRng(rng) * tiles.length);
      const pick = Math.floor(nextFloraRng(rng) * FOOD_PLANT_SPECIES.length);
      let openTile = -1;
      let openSpecies: FloraSpeciesId | null = null;
      let giveWayTile = -1;
      let giveWaySpecies: FloraSpeciesId | null = null;
      let giveWayKindCount = 0;
      for (let n = 0; n < tiles.length && openTile < 0; n += 1) {
        const tileIdx = (startIdx + n) % tiles.length;
        const open = plantsOnTile[tileIdx] === 0 && roomForAnother;
        const commonIdx = commonOnTile[tileIdx]!;
        const kindCount =
          mayGiveWay && commonIdx >= 0 ? (speciesCounts.get(nextStands[commonIdx]!.speciesId) ?? 0) : 0;
        if (!open && kindCount <= giveWayKindCount) continue;
        const species = sproutFor(tileIdx, pick);
        if (!species) continue;
        if (open) {
          openTile = tileIdx;
          openSpecies = species;
        } else {
          giveWayTile = tileIdx;
          giveWaySpecies = species;
          giveWayKindCount = kindCount;
        }
      }
      const sproutTile = openTile >= 0 ? openTile : giveWayTile;
      const sproutSpecies = openTile >= 0 ? openSpecies : giveWaySpecies;
      if (sproutTile >= 0 && sproutSpecies) {
        if (openTile < 0) {
          nextStands.splice(commonOnTile[sproutTile]!, 1);
          foodPlantTopUp.gaveWay += 1;
        }
        nextStands.push(
          createFloraStand({
            id: `flora-${nextSeq}`,
            speciesId: sproutSpecies,
            tile: tiles[sproutTile]!,
            sphereRadius: terrain.sphereRadius,
            growth: TOP_UP_SPROUT_GROWTH,
            health: TOP_UP_SPROUT_HEALTH,
            flowering: 0,
            fruiting: 0,
            age: 0,
            offsetX: (nextFloraRng(rng) - 0.5) * terrain.tileSize * 0.45,
            offsetZ: (nextFloraRng(rng) - 0.5) * terrain.tileSize * 0.45,
          }),
        );
        nextSeq += 1;
        if (foodPlants + 1 >= FOOD_PLANT_FLOOR) foodPlantTopUp.complete = true;
      }
    }
  }

  // Sync canopy stands into tile.treeDensity and healthy flora into tile.grassBiomass capacity.
  const canopyByTile = new Float32Array(width * height);
  const groundVigorByTile = new Float32Array(width * height);
  const hasGroundByTile = new Uint8Array(width * height);
  for (const stand of nextStands) {
    const idx = stand.gridY * width + stand.gridX;
    const spec = FLORA_SPECIES_SPECS[stand.speciesId];
    const vigor = stand.growth * stand.health;
    if (spec.canopyContribution > 0) {
      canopyByTile[idx] = Math.min(1, canopyByTile[idx]! + vigor * spec.canopyContribution);
    } else {
      hasGroundByTile[idx] = 1;
      groundVigorByTile[idx] = Math.max(groundVigorByTile[idx]!, vigor);
    }
  }
  const syncBlend = 1 - Math.exp(-0.25 * dt);
  for (let i = 0; i < tiles.length; i += 1) {
    const tile = tiles[i]!;
    if (tile.biome === 'lava' || tile.biome === 'snow_peak') continue;
    if (canopyByTile[i]! > 0) {
      tile.treeDensity = clamp01(
        tile.treeDensity + (canopyByTile[i]! - tile.treeDensity) * syncBlend * 0.5,
      );
    }
    if (hasGroundByTile[i]! > 0 && groundVigorByTile[i]! < 0.35) {
      // Stressed understory/meadow flora lowers local biomass ceiling.
      tile.grassBiomass = Math.min(
        tile.grassBiomass,
        0.25 + groundVigorByTile[i]! * 1.4,
      );
    }
  }

  const pondState = stepPondWaterState(
    opts.pondState,
    terrain,
    nextStands,
    attrs,
    dt,
    aquaticDetritusInput,
    fishCount,
    avgPondWarmth,
  );
  const marineState = stepMarineWaterState(
    prevMarine,
    attrs,
    dt,
    nextStands,
    terrain,
  );

  return {
    floraStands: nextStands,
    pondState,
    marineState,
    tileMicroclimates,
    nextFloraSeq: nextSeq,
    foodPlantTopUp,
  };
}

function standUtilityForAnimal(
  animalId: AnimalSpeciesId,
  stand: FloraStand,
): { utility: number; toxic: number } {
  const spec = FLORA_SPECIES_SPECS[stand.speciesId];
  const r = spec.foodResources;
  const vigor = stand.growth * stand.health;

  if (animalId === 'rabbit' || animalId === 'deer' || animalId === 'turtle') {
    if (r.toxicFoliage) {
      return { utility: 0, toxic: vigor * (0.65 + r.foliage * 0.5) };
    }
    let u = r.foliage * vigor;
    if (animalId === 'deer' && !r.toxicSeeds) {
      u += r.seeds * (0.35 + stand.fruiting * 0.65) * 0.65;
    }
    if (animalId === 'turtle') {
      u += r.rhizomes * vigor * 0.55 + r.fruit * (0.3 + stand.fruiting * 0.7) * 0.5;
    }
    return { utility: u, toxic: r.toxicSeeds ? 0.15 * vigor : 0 };
  }

  if (animalId === 'bear') {
    const toxic =
      (r.toxicFoliage ? 0.5 : 0) + (r.toxicSeeds ? 0.5 : 0);
    if (toxic >= 0.8) return { utility: 0, toxic: vigor * 0.7 };
    const fruitLoad = 0.35 + stand.fruiting * 0.65;
    const u =
      r.fruit * fruitLoad * 1.15 +
      (!r.toxicSeeds ? r.seeds * fruitLoad * 0.85 : 0) +
      (!r.toxicFoliage ? r.rhizomes * vigor * 0.65 + r.foliage * vigor * 0.35 : 0);
    return { utility: u, toxic: toxic * 0.2 * vigor };
  }

  if (animalId === 'bird') {
    const bloomLoad = 0.3 + stand.flowering * 0.7;
    const fruitLoad = 0.35 + stand.fruiting * 0.65;
    // Birds safely forage pollinator insects around flowers & ripe berries, while avoiding toxicSeeds.
    const u =
      r.fruit * fruitLoad * 1.15 +
      (!r.toxicSeeds ? r.seeds * fruitLoad * 0.95 : 0) +
      r.flowers * bloomLoad * 0.85;
    return { utility: u, toxic: r.toxicSeeds && r.fruit < 0.2 ? 0.25 * vigor : 0 };
  }

  if (animalId === 'frog') {
    const bloomLoad = 0.35 + stand.flowering * 0.65;
    const coverBonus =
      spec.id === 'sphagnum_moss' ||
      spec.id === 'bromeliad' ||
      spec.id === 'common_duckweed' ||
      spec.id === 'white_water_lily'
        ? 0.55 * vigor
        : 0;
    return { utility: r.flowers * bloomLoad * 0.75 + coverBonus, toxic: 0 };
  }

  if (animalId === 'fish') {
    if (
      spec.id === 'common_duckweed' ||
      spec.id === 'rigid_hornwort' ||
      spec.id === 'common_reed' ||
      spec.id === 'broadleaf_cattail' ||
      spec.id === 'lesser_pond_sedge' ||
      spec.id === 'white_water_lily' ||
      spec.id === 'sacred_lotus'
    ) {
      return {
        utility: (r.foliage * 0.95 + r.seeds * 0.4) * vigor,
        toxic: 0,
      };
    }
    return { utility: 0, toxic: 0 };
  }

  if (
    animalId === 'sea_turtle' ||
    animalId === 'sardine' ||
    animalId === 'clownfish' ||
    animalId === 'shore_crab' ||
    animalId === 'moon_jellyfish' ||
    animalId === 'manta_ray' ||
    animalId === 'humpback_whale' ||
    animalId === 'seagull'
  ) {
    if (isMarineFloraSpecies(spec.id)) {
      const coralPref = animalId === 'clownfish' && isCoralSpecies(spec.id) ? 0.65 : 0;
      const grassPref = animalId === 'sea_turtle' && spec.id === 'eelgrass' ? 0.55 : 0;
      return {
        utility: (r.foliage * 0.9 + coralPref + grassPref) * vigor,
        toxic: 0,
      };
    }
    return { utility: 0, toxic: 0 };
  }

  return { utility: !r.toxicFoliage ? r.foliage * vigor * 0.4 : 0, toxic: 0 };
}

export function evaluateTileForageValue(
  animalId: AnimalSpeciesId,
  tileStands: readonly FloraStand[] | undefined,
  tile: TerrainTile,
): {
  edibleScore: number;
  toxicRisk: number;
  preferredStand: FloraStand | null;
} {
  if (!tileStands || tileStands.length === 0) {
    return {
      edibleScore: tile.grassBiomass,
      toxicRisk: 0,
      preferredStand: null,
    };
  }

  let edibleSum = 0;
  let toxicSum = 0;
  let bestStand: FloraStand | null = null;
  let bestUtility = 0.04;

  for (const stand of tileStands) {
    const { utility, toxic } = standUtilityForAnimal(animalId, stand);
    edibleSum += utility;
    toxicSum += toxic;
    if (utility > bestUtility) {
      bestUtility = utility;
      bestStand = stand;
    }
  }

  // Purely toxic stand tiles repel grazers cleanly.
  if (edibleSum <= 0.04 && toxicSum > 0.08) {
    return {
      edibleScore: 0,
      toxicRisk: clamp01(toxicSum),
      preferredStand: null,
    };
  }

  const blendedScore = clamp(
    edibleSum * 0.78 + tile.grassBiomass * (toxicSum > 0.35 ? 0.05 : 0.32) - toxicSum * 0.25,
    0,
    1.5,
  );
  return {
    edibleScore: blendedScore,
    toxicRisk: clamp01(toxicSum),
    preferredStand: bestStand,
  };
}

export function consumeTileFloraForAnimal(
  animalId: AnimalSpeciesId,
  tileStands: FloraStand[] | undefined,
  tile: TerrainTile,
  demand: number,
): {
  consumedBiomass: number;
  nutritionGain: number;
  toxicityPenalty: number;
} {
  const evalResult = evaluateTileForageValue(animalId, tileStands, tile);
  if (evalResult.edibleScore <= 0.02) {
    return {
      consumedBiomass: 0,
      nutritionGain: 0,
      toxicityPenalty: evalResult.toxicRisk > 0.2 ? 0.02 * evalResult.toxicRisk : 0,
    };
  }

  const targetStand = evalResult.preferredStand;
  if (targetStand) {
    const spec = FLORA_SPECIES_SPECS[targetStand.speciesId];
    const standBite = Math.min(
      Math.max(0, targetStand.growth - 0.08),
      demand * (spec.layer === 'canopy' ? 0.18 : 0.65),
    );
    // A bite stops short of stripping a plant, and never adds to one that is smaller still.
    targetStand.growth = clamp(
      targetStand.growth - standBite,
      Math.min(0.06, targetStand.growth),
      1,
    );
    if (
      (animalId === 'bird' || animalId === 'bear' || animalId === 'deer') &&
      (spec.foodResources.fruit > 0.3 || spec.foodResources.seeds > 0.4)
    ) {
      targetStand.fruiting = Math.max(0, targetStand.fruiting - demand * 0.55);
    }
  }

  const tileConsumed = Math.min(tile.grassBiomass, demand);
  tile.grassBiomass = Math.max(0, tile.grassBiomass - tileConsumed);
  const effectiveConsumed = Math.max(
    tileConsumed,
    Math.min(demand, evalResult.edibleScore * 0.5),
  );
  const qualityMult = clamp(0.75 + evalResult.edibleScore * 0.55, 0.75, 1.45);

  return {
    consumedBiomass: effectiveConsumed,
    nutritionGain: effectiveConsumed * 2.8 * qualityMult,
    toxicityPenalty: 0,
  };
}

export function computeFloraStocksFromStands(
  terrain: TerrainGrid,
  stands: readonly FloraStand[],
): PopulationStock[] {
  let grassSum = 0;
  let shrubSum = 0;
  let treeSum = 0;
  let flowerSum = 0;

  for (const tile of terrain.tiles) {
    grassSum += tile.grassBiomass * 0.55;
    treeSum += tile.treeDensity * 0.5;
    if (tile.biome === 'forest' || tile.biome === 'grass' || tile.biome === 'mountain') {
      shrubSum += (tile.grassBiomass * 0.3 + tile.treeDensity * 0.22) * 0.55;
    }
    if (tile.biome === 'flower_meadow') {
      flowerSum += tile.grassBiomass * 0.65;
    }
  }

  for (const stand of stands) {
    const spec = FLORA_SPECIES_SPECS[stand.speciesId];
    const vigor = stand.growth * stand.health;
    switch (spec.floraChannel) {
      case 'grass':
        grassSum += vigor * 0.85;
        break;
      case 'shrubs':
        shrubSum += vigor * 1.15;
        break;
      case 'trees':
        treeSum += vigor * 0.95;
        break;
      case 'flowers':
        flowerSum += vigor * (0.75 + stand.flowering * 0.65);
        break;
    }
  }

  const scale = 180 / Math.max(1, terrain.tiles.length);
  return [
    { speciesId: 'grass', count: Math.round(grassSum * scale), hunger: 0 },
    { speciesId: 'shrubs', count: Math.round(shrubSum * scale), hunger: 0 },
    { speciesId: 'trees', count: Math.round(treeSum * scale * 1.15), hunger: 0 },
    { speciesId: 'flowers', count: Math.round(flowerSum * scale * 1.3), hunger: 0 },
  ];
}
