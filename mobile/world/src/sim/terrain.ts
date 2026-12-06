import { DEFAULT_ATTRIBUTES, type AttributeVector } from '../attributes/types';
import { computeMediumSpeedMultiplier } from './locomotion';
import {
  isAnyWaterBiome,
  isCoastalShoreTile,
  isFreshwaterBiome,
  isMarineBiome,
  isSpeciesSalinitySafeOnTile,
} from './marineWater';
import {
  classifyCell,
  climateShiftFromAttributes,
  effectiveMoisture,
  temperatureC,
  waterShiftFromAttributes,
  type CellFields,
  type ClimateShift,
} from '../environment/climate';
import { groundIndexFor, groundIsWalkable } from '../environment/ground';
import { environmentFingerprint, type EnvironmentIdentity } from '../environment/identity';
import { torusLattice } from '../environment/lattice';
import { enforceEcologyRules, isMarineIndex, lavaRings } from '../environment/resolve';
import {
  ADJACENCY,
  BIOME_COUNT,
  BIOME_INDEX,
  ENVIRONMENT_GENERATOR_VERSION,
  GROUND_TYPES,
  LEGACY_GENERATOR_VERSION,
  getEnvironmentRules,
  isWaterIndex,
  nextSuccessionStage,
  normalizeGeneratorVersion,
  type EnvironmentRules,
  type GroundType,
} from '../environment/rules';
import { type AnimalSpeciesId, type LocomotionDomain } from './species';
import { BIOME_TYPES } from './types';
import type {
  BiomeType,
  LandCover,
  PopulationStock,
  SphericalPatchPosition,
  TerrainGrid,
  TerrainTile,
} from './types';

export { isFreshwaterBiome, isMarineBiome };

export const TERRAIN_GRID_SIZE = 32;
export const PATCH_SIZE = 48;
export const PATCH_HALF_SIZE = PATCH_SIZE / 2;
export const TILE_SIZE = PATCH_SIZE / TERRAIN_GRID_SIZE;
export const SPHERE_RADIUS = 264;

/** Interval in sim-seconds between bounded spatial frontier biome succession pulses. */
export const BIOME_SUCCESSION_INTERVAL_SEC = 0.65;
/** Maximum number of frontier tiles that may transition on a single succession pulse. */
export const MAX_FRONTIER_CONVERSIONS_PER_PULSE = 2;

type TileStaticPotential = {
  /** Base continent/basin height before dynamic water-level offset. */
  baseHeight: number;
  /** True when tile belongs to the eastern marine shelf & pelagic ocean basin (never inland pond). */
  marineBasin: boolean;
  /** Reef vs kelp latitudinal affinity in [0, 1] (`> 0.5` favors coral_reef, `<= 0.5` favors kelp_forest). */
  reefAffinity: number;
  /** Slope magnitude in [0, 1]. */
  slope: number;
  /** Volcanic fissure heat potential in [0, 1] (highest near SW caldera). */
  volcanic: number;
  /** Moisture / canopy affinity in [0, 1]. */
  forestAffinity: number;
  /** Wildflower meadow affinity in [0, 1]. */
  flowerAffinity: number;
  /** Arid / bare earth affinity in [0, 1]. */
  dirtAffinity: number;
  /** Long-run soil moisture in [0, 1]: canopy affinity less aridity. */
  moisture: number;
};

const potentialCache = new Map<string, TileStaticPotential[]>();

function hash2D(seed: number, ix: number, iy: number): number {
  let h = (seed ^ Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

export function wrapGridIndex(idx: number, size = TERRAIN_GRID_SIZE): number {
  if (size <= 0) return 0;
  return ((Math.floor(idx) % size) + size) % size;
}

/** Wrap simulation coordinate seamlessly into `[-patchSize/2, +patchSize/2)`. */
export function wrapSimCoord(coord: number, patchSize = PATCH_SIZE): number {
  if (!Number.isFinite(coord) || patchSize <= 0) return 0;
  const half = patchSize * 0.5;
  return ((((coord + half) % patchSize) + patchSize) % patchSize) - half;
}

/** Shortest periodic displacement `target - origin` in `[-patchSize/2, +patchSize/2)`. */
export function wrapSimDelta(delta: number, patchSize = PATCH_SIZE): number {
  return wrapSimCoord(delta, patchSize);
}

function periodicValueNoise2D(
  seed: number,
  u: number,
  v: number,
  period: number,
): number {
  const p = Math.max(2, Math.round(period));
  const ix = Math.floor(u);
  const iy = Math.floor(v);
  const fx = smoothstep(u - ix);
  const fy = smoothstep(v - iy);

  const x0 = wrapGridIndex(ix, p);
  const x1 = (x0 + 1) % p;
  const y0 = wrapGridIndex(iy, p);
  const y1 = (y0 + 1) % p;

  const v00 = hash2D(seed, x0, y0);
  const v10 = hash2D(seed, x1, y0);
  const v01 = hash2D(seed, x0, y1);
  const v11 = hash2D(seed, x1, y1);

  const nx0 = v00 + (v10 - v00) * fx;
  const nx1 = v01 + (v11 - v01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

function periodicFbm2D(
  seed: number,
  x: number,
  z: number,
  patchSize: number,
  basePeriod = 4,
  octaves = 3,
): number {
  const u0 = (wrapSimCoord(x, patchSize) + patchSize * 0.5) / patchSize;
  const v0 = (wrapSimCoord(z, patchSize) + patchSize * 0.5) / patchSize;
  let sum = 0;
  let amp = 0.5;
  let freq = Math.max(2, Math.round(basePeriod));
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * periodicValueNoise2D(seed + i * 1013, u0 * freq, v0 * freq, freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/** Exponential map from simulation tangent `(x, z)` onto unit sphere (`(0,1,0)` = home pole). */
export function simToSphereDir(
  x: number,
  z: number,
  sphereRadius = SPHERE_RADIUS,
): { ux: number; uy: number; uz: number } {
  const d = Math.hypot(x, z);
  if (d < 1e-9) return { ux: 0, uy: 1, uz: 0 };
  const alpha = d / sphereRadius;
  const k = Math.sin(alpha) / d;
  return { ux: x * k, uy: Math.cos(alpha), uz: z * k };
}

/** Inverse geodesic map from unit sphere direction `(ux, uy, uz)` to principal sim `(x, z)`. */
export function sphereDirToSim(
  ux: number,
  uy: number,
  uz: number,
  sphereRadius = SPHERE_RADIUS,
): { x: number; z: number } {
  const alpha = Math.acos(clamp(uy, -1, 1));
  const h = Math.hypot(ux, uz);
  if (h < 1e-8) {
    return alpha > Math.PI * 0.5 ? { x: Math.PI * sphereRadius, z: 0 } : { x: 0, z: 0 };
  }
  const s = (alpha * sphereRadius) / h;
  return { x: ux * s, z: uz * s };
}

export function patchToSpherical(
  x: number,
  z: number,
  sphereRadius = SPHERE_RADIUS,
): { theta: number; phi: number } {
  return {
    theta: x / sphereRadius,
    phi: z / sphereRadius,
  };
}

export function sphericalToPatch(
  theta: number,
  phi: number,
  sphereRadius = SPHERE_RADIUS,
): { x: number; z: number } {
  return {
    x: theta * sphereRadius,
    z: phi * sphereRadius,
  };
}

export function makePatchPosition(
  x: number,
  y: number,
  z: number,
  sphereRadius = SPHERE_RADIUS,
): SphericalPatchPosition {
  const wx = wrapSimCoord(x);
  const wz = wrapSimCoord(z);
  const { theta, phi } = patchToSpherical(wx, wz, sphereRadius);
  return { x: wx, y, z: wz, theta, phi };
}

export function gridToWorld(
  gx: number,
  gy: number,
  width = TERRAIN_GRID_SIZE,
  height = TERRAIN_GRID_SIZE,
  patchSize = PATCH_SIZE,
): { x: number; z: number } {
  const tileW = patchSize / width;
  const tileH = patchSize / height;
  const wx = wrapGridIndex(gx, width);
  const wy = wrapGridIndex(gy, height);
  return {
    x: -patchSize / 2 + (wx + 0.5) * tileW,
    z: -patchSize / 2 + (wy + 0.5) * tileH,
  };
}

export function worldToGrid(
  x: number,
  z: number,
  grid: Pick<TerrainGrid, 'width' | 'height' | 'patchSize'> = {
    width: TERRAIN_GRID_SIZE,
    height: TERRAIN_GRID_SIZE,
    patchSize: PATCH_SIZE,
  },
): { gx: number; gy: number } {
  const wx = wrapSimCoord(x, grid.patchSize);
  const wz = wrapSimCoord(z, grid.patchSize);
  const half = grid.patchSize * 0.5;
  const gx = wrapGridIndex(
    Math.floor(((wx + half) / grid.patchSize) * grid.width),
    grid.width,
  );
  const gy = wrapGridIndex(
    Math.floor(((wz + half) / grid.patchSize) * grid.height),
    grid.height,
  );
  return { gx, gy };
}

export function getTileByGrid(
  grid: TerrainGrid,
  gx: number,
  gy: number,
): TerrainTile | undefined {
  if (grid.width <= 0 || grid.height <= 0 || grid.tiles.length === 0) return undefined;
  const wx = wrapGridIndex(gx, grid.width);
  const wy = wrapGridIndex(gy, grid.height);
  return grid.tiles[wy * grid.width + wx];
}

export function getTileAt(grid: TerrainGrid, x: number, z: number): TerrainTile {
  const { gx, gy } = worldToGrid(x, z, grid);
  return grid.tiles[gy * grid.width + gx]!;
}

export function isWaterBiome(biome: BiomeType): boolean {
  return isAnyWaterBiome(biome);
}

export function tileWaterDepth(tile: Pick<TerrainTile, 'elevation'>): number {
  return tile.elevation < 0 ? -tile.elevation : 0;
}

export function isMountainBiome(biome: BiomeType): boolean {
  return biome === 'mountain' || biome === 'snow_peak';
}

export function isSafeForDomain(
  domain: LocomotionDomain,
  biome: BiomeType,
): boolean {
  if (biome === 'lava') return false;
  switch (domain) {
    case 'terrestrial':
      return !isWaterBiome(biome);
    case 'aquatic':
      return isWaterBiome(biome);
    case 'amphibious':
      return biome !== 'snow_peak';
    case 'aerial':
      return true;
  }
}

export function isSafeForSpecies(
  speciesId: AnimalSpeciesId,
  domain: LocomotionDomain,
  tile: TerrainTile,
  terrain?: TerrainGrid,
): boolean {
  return isSpeciesSalinitySafeOnTile(speciesId, domain, tile, terrain);
}

/**
 * Whether a species can be placed on a tile to live there: safe for its
 * domain, and on land not open lava, the bare basalt beside it, permanent
 * snow, or the bare rock beside that. Animals may still cross basalt and
 * rock; they are not homed on them.
 */
export function isHabitableForSpecies(
  speciesId: AnimalSpeciesId,
  domain: LocomotionDomain,
  tile: TerrainTile,
  terrain: TerrainGrid,
): boolean {
  if (!isSafeForSpecies(speciesId, domain, tile, terrain)) return false;
  if (isWaterBiome(tile.biome)) return true;
  const ground = tileGround(terrain, tile);
  return groundIsWalkable(ground) && ground !== 'basalt' && ground !== 'bare_rock';
}

export function canAerialPerchOn(
  biome: BiomeType,
  speciesId: AnimalSpeciesId,
  tile?: TerrainTile,
  terrain?: TerrainGrid,
): boolean {
  if (biome === 'lava' || biome === 'water_deep' || biome === 'open_ocean') return false;
  if (speciesId === 'seagull') {
    if (biome === 'coastal_shelf' || biome === 'coral_reef' || biome === 'kelp_forest') {
      return true;
    }
    if (biome === 'shore') {
      return !tile || !terrain || isCoastalShoreTile(terrain, tile);
    }
    return false;
  }
  return !isWaterBiome(biome);
}

/**
 * Speed multiplier from local terrain & medium.
 * - Steep mountain slopes slow terrestrial & land-walking amphibious animals.
 * - Aerial animals fly freely over peaks at full speed.
 * - Amphibious animals move faster/slower depending on water vs land.
 */
export function terrainSpeedMultiplier(
  speciesId: AnimalSpeciesId,
  tile: TerrainTile,
  isFlying = false,
): number {
  return computeMediumSpeedMultiplier(speciesId, {
    biome: tile.biome,
    slope: tile.slope,
    airborne: isFlying,
  });
}

function getStaticPotentials(
  seed: number,
  width = TERRAIN_GRID_SIZE,
  height = TERRAIN_GRID_SIZE,
  patchSize = PATCH_SIZE,
): TileStaticPotential[] {
  const key = `${seed >>> 0}:${width}x${height}:${patchSize}`;
  const cached = potentialCache.get(key);
  if (cached) return cached;

  const rawHeights = new Float64Array(width * height);
  const marineFlags = new Uint8Array(width * height);
  const potentials: TileStaticPotential[] = new Array(width * height);

  // Randomize landmark offsets subtly from seed while keeping distinct multi-biome zones.
  const phaseA = (hash2D(seed, 11, 29) - 0.5) * 2.4;
  const phaseB = (hash2D(seed, 47, 83) - 0.5) * 2.4;

  for (let gy = 0; gy < height; gy += 1) {
    for (let gx = 0; gx < width; gx += 1) {
      const idx = gy * width + gx;
      const { x, z } = gridToWorld(gx, gy, width, height, patchSize);
      const thetaZ = (z / patchSize) * Math.PI * 2;

      const continentNoise = periodicFbm2D(seed + 101, x, z, patchSize, 4, 3);
      const detailNoise = periodicFbm2D(seed + 313, x, z, patchSize, 8, 2);

      // East-central inland freshwater lake & wetland pond (physically separated from sea).
      const lakeDist = Math.hypot(
        wrapSimDelta(x - (3.2 + phaseA * 0.3), patchSize) / 4.6,
        wrapSimDelta(z - (-3.6 + phaseB * 0.4), patchSize) / 5.2,
      );
      const pondDist = Math.hypot(
        wrapSimDelta(x - (2.0 + phaseA * 0.25), patchSize) / 3.3,
        wrapSimDelta(z - (0.6 - phaseB * 0.3), patchSize) / 3.3,
      );
      const freshwaterDepth =
        Math.max(0, 1.16 - lakeDist) * 1.62 +
        Math.max(0, 0.92 - pondDist) * 0.58;

      // Seamless periodic marine basin centered at x ~ +16.8 (x in [+11.7, +21.9]), flanked by
      // a western coastal divide ridge (separating freshwater lake) and an eastern peninsula
      // at x ~ +22.5..+24 that wraps smoothly with zero seam into western land at x ~ -24..-21.
      const coastWobble =
        Math.sin(thetaZ + phaseA * 0.35) * 0.75 + (detailNoise - 0.5) * 0.65;
      const oceanDistX = Math.abs(
        wrapSimDelta(x - (16.8 + coastWobble * 0.35), patchSize),
      );
      const oceanHalfWidth = 5.15 + coastWobble * 0.35;
      const seaOffset = oceanHalfWidth - oceanDistX;
      const divideLift =
        Math.exp(-Math.pow((seaOffset + 2.0) / 1.4, 2)) * 0.6;
      const isSeaSide = seaOffset > -0.45;
      const seaBathymetry =
        seaOffset > 0
          ? 0.24 +
            seaOffset * 0.28 +
            Math.max(0, seaOffset - 2.6) * 0.32 +
            (continentNoise - 0.5) * 0.22
          : 0;

      // Northern / NW mountain range with sculpted snow peaks.
      const ridgeAxis = Math.hypot(
        wrapSimDelta(x - (-5.2 + phaseB * 0.5), patchSize) / 10.6,
        wrapSimDelta(z - -15.2, patchSize) / 5.4,
      );
      const ridgeNoise =
        0.68 + 0.72 * periodicFbm2D(seed + 577, x, z, patchSize, 8, 3);
      const mountainLift = isSeaSide
        ? 0
        : Math.max(0, 1.2 - ridgeAxis) * 3.05 * ridgeNoise;

      let baseHeight: number;
      if (seaOffset > 0) {
        baseHeight = -seaBathymetry;
        marineFlags[idx] = 1;
      } else {
        baseHeight =
          0.44 +
          (continentNoise - 0.45) * 0.9 +
          (detailNoise - 0.5) * 0.26 +
          mountainLift +
          divideLift -
          freshwaterDepth;
        if (seaOffset > -1.6 && baseHeight < 0.1) {
          baseHeight = 0.1 + (0 - seaOffset) * 0.08;
        }
      }

      rawHeights[idx] = baseHeight;
    }
  }

  for (let gy = 0; gy < height; gy += 1) {
    for (let gx = 0; gx < width; gx += 1) {
      const idx = gy * width + gx;
      const { x, z } = gridToWorld(gx, gy, width, height, patchSize);
      const thetaX = (x / patchSize) * Math.PI * 2;
      const thetaZ = (z / patchSize) * Math.PI * 2;

      const hL = rawHeights[gy * width + wrapGridIndex(gx - 1, width)]!;
      const hR = rawHeights[gy * width + wrapGridIndex(gx + 1, width)]!;
      const hD = rawHeights[wrapGridIndex(gy - 1, height) * width + gx]!;
      const hU = rawHeights[wrapGridIndex(gy + 1, height) * width + gx]!;
      const grad = Math.hypot(hR - hL, hU - hD) / (2 * (patchSize / width));
      const slope = clamp01(grad * 1.45);

      // SW volcanic caldera vent (inland on western continent, separated from sea & lake).
      const lavaDist = Math.hypot(
        wrapSimDelta(x - -13.2, patchSize) / 9.6,
        wrapSimDelta(z - 12.2, patchSize) / 8.6,
      );
      const fissureNoise = periodicFbm2D(seed + 907, x, z, patchSize, 6, 3);
      const volcanic =
        marineFlags[idx] === 1 || Math.abs(x) > 21.8 || Math.abs(z) > 21.8
          ? 0
          : clamp01((1.23 - lavaDist) * 0.8 + (fissureNoise - 0.5) * 0.34);

      // Periodic western / central forest belt + meadow clearings + dry dirt transitions.
      const forestNoise = periodicFbm2D(seed + 1201, x, z, patchSize, 6, 3);
      const westBias = clamp01(
        0.58 - Math.sin(thetaX) * 0.34 + (Math.cos(thetaZ) - 1) * 0.14,
      );
      const forestAffinity = clamp01(
        forestNoise * 0.72 + westBias * 0.42 - volcanic * 0.45,
      );

      const flowerNoise = periodicFbm2D(seed + 1553, x, z, patchSize, 8, 2);
      const meadowDist = Math.hypot(
        wrapSimDelta(x - -1.2, patchSize) / 11.5,
        wrapSimDelta(z - 3.8, patchSize) / 11.5,
      );
      const centralMeadowBias = clamp01(0.72 - meadowDist * 0.52);
      const flowerAffinity = clamp01(
        flowerNoise * 0.68 + centralMeadowBias * 0.48 - volcanic * 0.5,
      );

      const dirtNoise = periodicFbm2D(seed + 1907, x, z, patchSize, 6, 2);
      const dirtAffinity = clamp01(
        dirtNoise * 0.58 + volcanic * 0.52 + (1 - westBias) * 0.18,
      );

      const reefNoise = periodicFbm2D(seed + 2311, x, z, patchSize, 6, 2);
      const reefAffinity = clamp01(
        0.5 + Math.sin(thetaZ) * 0.56 + (reefNoise - 0.5) * 0.32,
      );

      potentials[idx] = {
        baseHeight: rawHeights[idx]!,
        marineBasin: marineFlags[idx] === 1,
        reefAffinity,
        slope,
        volcanic,
        forestAffinity,
        flowerAffinity,
        dirtAffinity,
        moisture: clamp01(forestAffinity - (dirtAffinity - 0.5) * 0.5),
      };
    }
  }

  potentialCache.set(key, potentials);
  return potentials;
}

/** Tiles this close to the rim of the home patch carry no vent activity, so a flow and its apron stay inside it. */
const VOLCANIC_RIM_TILES = 4;

function homeCellFields(
  pot: TileStaticPotential,
  elevation: number,
  touchesWater: boolean,
  rimDistance: number,
): CellFields {
  return {
    elevation,
    marine: pot.marineBasin,
    reefAffinity: pot.reefAffinity,
    slope: pot.slope,
    volcanic: rimDistance < VOLCANIC_RIM_TILES ? 0 : pot.volcanic,
    moisture: pot.moisture,
    fertility: pot.flowerAffinity,
    touchesWater,
    polar: 0,
  };
}

const ATTRIBUTE_QUANTUM = 64;

/**
 * Diet attributes snapped to a fine step. Target cover is a pure function of
 * these, so a settled diet reuses one cached map.
 */
function quantizeAttributes(attrs: AttributeVector): AttributeVector {
  const q = (v: number) => Math.round(clamp01(v) * ATTRIBUTE_QUANTUM) / ATTRIBUTE_QUANTUM;
  return {
    landIntensity: q(attrs.landIntensity),
    waterDemand: q(attrs.waterDemand),
    trophicPressure: q(attrs.trophicPressure),
    pollution: q(attrs.pollution),
    recovery: q(attrs.recovery),
    energy: q(attrs.energy),
  };
}

const homeTargetCache = new Map<string, Uint8Array>();
const HOME_TARGET_CACHE_LIMIT = 12;

function touchesWaterAt(
  elevations: ArrayLike<number>,
  gx: number,
  gy: number,
  width: number,
  height: number,
): boolean {
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const nx = wrapGridIndex(gx + dx, width);
      const ny = wrapGridIndex(gy + dy, height);
      if (elevations[ny * width + nx]! < 0) return true;
    }
  }
  return false;
}

/**
 * Cover the home patch settles to under a diet: each tile is classified from
 * its fields, then the neighbour rules remove impossible borders and orphan
 * patches. The result is a legal map and depends only on seed, rules and diet.
 */
function homeTargetCover(
  seed: number,
  attrs: AttributeVector,
  generatorVersion: number,
  width: number,
  height: number,
  patchSize: number,
): Uint8Array {
  const q = quantizeAttributes(attrs);
  const key = `${seed >>> 0}:${width}x${height}:${patchSize}:${generatorVersion}:${q.landIntensity}:${q.waterDemand}:${q.pollution}:${q.recovery}`;
  const hit = homeTargetCache.get(key);
  if (hit) {
    homeTargetCache.delete(key);
    homeTargetCache.set(key, hit);
    return hit;
  }

  const rules = getEnvironmentRules(generatorVersion);
  const shift = climateShiftFromAttributes(q, rules);
  const potentials = getStaticPotentials(seed, width, height, patchSize);
  const elevations = new Float64Array(width * height);
  for (let i = 0; i < potentials.length; i += 1) {
    elevations[i] = potentials[i]!.baseHeight + shift.elevationShift;
  }
  const cover = new Uint8Array(width * height);
  for (let gy = 0; gy < height; gy += 1) {
    for (let gx = 0; gx < width; gx += 1) {
      const idx = gy * width + gx;
      cover[idx] = classifyCell(
        homeCellFields(
          potentials[idx]!,
          elevations[idx]!,
          touchesWaterAt(elevations, gx, gy, width, height),
          Math.min(gx, gy, width - 1 - gx, height - 1 - gy),
        ),
        shift,
        rules,
      );
    }
  }
  enforceEcologyRules(torusLattice(width, height), cover, rules);

  homeTargetCache.set(key, cover);
  if (homeTargetCache.size > HOME_TARGET_CACHE_LIMIT) {
    homeTargetCache.delete(homeTargetCache.keys().next().value as string);
  }
  return cover;
}

const terrainEnvironmentCache = new WeakMap<TerrainTile[], TerrainEnvironment>();

export type TerrainEnvironment = {
  /** Rings from open lava per tile: 0 on lava, 1 touching it, 5 for far. */
  lavaRing: Uint8Array;
  /** `GROUND_TYPES` index per tile. */
  ground: Uint8Array;
  /** 1 where the tile and all its neighbours are alpine or snow. */
  alpineCore: Uint8Array;
  /** 1 where the tile borders sea water. */
  marineEdge: Uint8Array;
};

/** Ground type and volcanic ring for every tile of a grid. Cached per tile array. */
export function describeTerrainEnvironment(grid: TerrainGrid): TerrainEnvironment {
  const hit = terrainEnvironmentCache.get(grid.tiles);
  if (hit) return hit;
  const { width, height, tiles } = grid;
  const lattice = torusLattice(width, height);
  const cover = new Uint8Array(tiles.length);
  for (let i = 0; i < tiles.length; i += 1) cover[i] = BIOME_INDEX[tiles[i]!.biome];
  const lavaRing = lavaRings(lattice, cover);
  const ground = new Uint8Array(tiles.length);
  const alpineCore = new Uint8Array(tiles.length);
  const marineEdges = new Uint8Array(tiles.length);
  for (let i = 0; i < tiles.length; i += 1) {
    let marineEdge = false;
    let snowEdge = false;
    let alpine = cover[i] === BIOME_INDEX.mountain || cover[i] === BIOME_INDEX.snow_peak;
    const base = i * lattice.degree;
    for (let k = 0; k < lattice.degree; k += 1) {
      const nb = cover[lattice.neighbours[base + k]!]!;
      if (isMarineIndex(nb)) marineEdge = true;
      if (nb === BIOME_INDEX.snow_peak) snowEdge = true;
      if (nb !== BIOME_INDEX.mountain && nb !== BIOME_INDEX.snow_peak) alpine = false;
    }
    alpineCore[i] = alpine ? 1 : 0;
    marineEdges[i] = marineEdge ? 1 : 0;
    const tile = tiles[i]!;
    ground[i] = groundIndexFor(cover[i]!, {
      lavaRing: lavaRing[i]!,
      slope: tile.slope,
      elevation: tile.elevation,
      marineEdge,
      alpineCore: alpine,
      snowEdge,
    });
  }
  const described = { lavaRing, ground, alpineCore, marineEdge: marineEdges };
  terrainEnvironmentCache.set(grid.tiles, described);
  return described;
}

/** Ground type under one tile. */
export function tileGround(grid: TerrainGrid, tile: Pick<TerrainTile, 'gx' | 'gy'>): GroundType {
  const idx = wrapGridIndex(tile.gy, grid.height) * grid.width + wrapGridIndex(tile.gx, grid.width);
  return GROUND_TYPES[describeTerrainEnvironment(grid).ground[idx]!]!;
}

export function targetTileBiomass(
  biome: BiomeType,
  attrs: AttributeVector,
  lavaRing = 5,
): number {
  const healthBoost = clamp(
    0.7 + attrs.recovery * 0.42 - attrs.pollution * 0.38 - attrs.landIntensity * 0.12,
    0.2,
    1.2,
  );
  switch (biome) {
    case 'flower_meadow':
      return clamp01(0.88 * healthBoost);
    case 'grass':
      // Pioneer turf on young volcanic soil is thin.
      return clamp01((lavaRing === 3 ? 0.44 : 0.8) * healthBoost);
    case 'forest':
      return clamp01(0.62 * healthBoost);
    case 'water_shallow':
      return clamp01(0.76 * (0.8 + attrs.recovery * 0.25 - attrs.pollution * 0.35));
    case 'water_deep':
      return clamp01(0.54 * (0.8 + attrs.recovery * 0.2 - attrs.pollution * 0.3));
    case 'kelp_forest':
      return clamp01(0.86 * (0.82 + attrs.recovery * 0.28 - attrs.pollution * 0.36));
    case 'coral_reef':
      return clamp01(0.78 * (0.82 + attrs.recovery * 0.28 - attrs.pollution * 0.4));
    case 'coastal_shelf':
      return clamp01(0.72 * (0.8 + attrs.recovery * 0.24 - attrs.pollution * 0.32));
    case 'open_ocean':
      return clamp01(0.48 * (0.8 + attrs.recovery * 0.18 - attrs.pollution * 0.26));
    case 'shore':
      return clamp01(0.32 * healthBoost);
    case 'mountain':
      return clamp01(0.18 * healthBoost);
    case 'dirt':
      // Fresh basalt is bare; ash carries a little moss and grass.
      return lavaRing <= 1 ? 0 : clamp01((lavaRing === 2 ? 0.03 : 0.08) * healthBoost);
    case 'snow_peak':
    case 'lava':
      return 0;
  }
}

export function targetTileTreeDensity(
  biome: BiomeType,
  pot: TileStaticPotential,
  attrs: AttributeVector,
  lavaRing = 5,
): number {
  const canopyHealth = clamp(
    0.75 + attrs.recovery * 0.35 - attrs.landIntensity * 0.28 - attrs.pollution * 0.22,
    0.15,
    1.15,
  );
  if (biome === 'forest') {
    return clamp01((0.62 + pot.forestAffinity * 0.34) * canopyHealth);
  }
  if (biome === 'grass' || biome === 'flower_meadow') {
    if (lavaRing <= 3) return 0;
    return clamp01(pot.forestAffinity * 0.16 * canopyHealth);
  }
  if (biome === 'mountain') {
    return clamp01(0.08 * canopyHealth);
  }
  return 0;
}

function buildTile(
  gx: number,
  gy: number,
  x: number,
  z: number,
  biome: BiomeType,
  elevation: number,
  slope: number,
  grassBiomass: number,
  treeDensity: number,
): TerrainTile {
  return {
    gx,
    gy,
    x,
    z,
    biome,
    elevation: biome === 'lava' ? Math.max(0.08, elevation) : elevation,
    slope,
    grassBiomass,
    treeDensity,
  };
}

/**
 * Generate the home patch for a seed. Called once when a game instance starts;
 * afterwards the saved grid is the environment and only `stepTerrainGrid`
 * changes it.
 */
export function createTerrainGrid(
  seed: number,
  attrs: AttributeVector = DEFAULT_ATTRIBUTES,
  generatorVersion: number = ENVIRONMENT_GENERATOR_VERSION,
): TerrainGrid {
  const width = TERRAIN_GRID_SIZE;
  const height = TERRAIN_GRID_SIZE;
  const patchSize = PATCH_SIZE;
  const tileSize = patchSize / width;
  const version = normalizeGeneratorVersion(generatorVersion) <= LEGACY_GENERATOR_VERSION
    ? ENVIRONMENT_GENERATOR_VERSION
    : normalizeGeneratorVersion(generatorVersion);
  const potentials = getStaticPotentials(seed, width, height, patchSize);
  const cover = homeTargetCover(seed, attrs, version, width, height, patchSize);
  const lavaRing = lavaRings(torusLattice(width, height), cover);
  const waterShift = waterShiftFromAttributes(attrs);

  const tiles: TerrainTile[] = new Array(width * height);
  for (let gy = 0; gy < height; gy += 1) {
    for (let gx = 0; gx < width; gx += 1) {
      const idx = gy * width + gx;
      const pot = potentials[idx]!;
      const biome = BIOME_TYPES[cover[idx]!]!;
      const { x, z } = gridToWorld(gx, gy, width, height, patchSize);
      tiles[idx] = buildTile(
        gx,
        gy,
        x,
        z,
        biome,
        pot.baseHeight + waterShift,
        pot.slope,
        targetTileBiomass(biome, attrs, lavaRing[idx]!),
        targetTileTreeDensity(biome, pot, attrs, lavaRing[idx]!),
      );
    }
  }

  return {
    width,
    height,
    patchSize,
    tileSize,
    sphereRadius: SPHERE_RADIUS,
    tiles,
    successionAccum: 0,
    generatorVersion: version,
  };
}

/**
 * Bring a grid saved by an older generator onto the current rules without
 * moving its landforms: elevations stay, and cover changes only where a
 * border or patch is impossible.
 */
export function migrateTerrainGrid(grid: TerrainGrid): TerrainGrid {
  const saved = normalizeGeneratorVersion(grid.generatorVersion);
  if (saved > LEGACY_GENERATOR_VERSION) return grid;
  const rules = getEnvironmentRules(ENVIRONMENT_GENERATOR_VERSION);
  const cover = new Uint8Array(grid.tiles.length);
  for (let i = 0; i < cover.length; i += 1) cover[i] = BIOME_INDEX[grid.tiles[i]!.biome];
  enforceEcologyRules(torusLattice(grid.width, grid.height), cover, rules);
  return {
    ...grid,
    tiles: grid.tiles.map((tile, i) => {
      const biome = BIOME_TYPES[cover[i]!]!;
      return biome === tile.biome ? tile : { ...tile, biome };
    }),
    generatorVersion: ENVIRONMENT_GENERATOR_VERSION,
  };
}

const identityCache = new Map<string, EnvironmentIdentity>();

/**
 * Identity of the environment a grid belongs to: its seed, its generator, and
 * a fingerprint of the landforms they produce. It does not change while a
 * game instance lives, whatever the diet does to the cover.
 */
export function terrainEnvironmentIdentity(seed: number, grid: TerrainGrid): EnvironmentIdentity {
  const version = normalizeGeneratorVersion(grid.generatorVersion);
  const key = `${seed >>> 0}:${version}:${grid.width}x${grid.height}`;
  const hit = identityCache.get(key);
  if (hit) return hit;
  const potentials = getStaticPotentials(seed, grid.width, grid.height, grid.patchSize);
  const identity = environmentFingerprint(
    seed,
    version,
    potentials.map((p) => p.baseHeight),
  );
  identityCache.set(key, identity);
  return identity;
}

type SuccessionCandidate = {
  idx: number;
  prev: number;
  next: number;
  priority: number;
  /** Part of a lava flow advancing or cooling, rather than ordinary cover change. */
  volcanic: boolean;
};

/** How strongly a tile's fields favour its target cover; orders which tile changes first. */
function successionMargin(
  target: number,
  fields: CellFields,
  shift: ClimateShift,
  rules: EnvironmentRules,
): number {
  const B = BIOME_INDEX;
  if (target === B.lava) return fields.volcanic + shift.volcanicShift - rules.lavaActivity;
  if (isWaterIndex(target) || target === B.shore) return Math.min(0.45, Math.abs(fields.elevation) * 1.2);
  if (target === B.snow_peak || target === B.mountain) {
    return Math.min(0.4, Math.max(0, rules.treelineIsothermC - temperatureC(fields, shift, rules)) * 0.08);
  }
  const m = effectiveMoisture(fields, shift);
  if (target === B.dirt) {
    // Ground drying out, or ground inside a vent's reach turning to ash ahead of the flow.
    return Math.max(
      rules.aridMoisture - m,
      fields.volcanic + shift.volcanicShift - rules.lavaActivity + 0.3,
    );
  }
  if (target === B.forest) return m - rules.forestMoisture;
  if (target === B.flower_meadow) return fields.fertility + shift.fertilityShift - rules.meadowFertility;
  return Math.min(m - rules.aridMoisture, rules.forestMoisture - m);
}

/**
 * Evolve tile biomes progressively toward the rule-legal target for the
 * current diet, plus smooth elevation, grassBiomass regrowth, and treeDensity
 * over `dt`. At most `MAX_FRONTIER_CONVERSIONS_PER_PULSE` tiles change per
 * succession interval, each one step along the succession table, and only
 * when the result is legal against its neighbours. The grid is therefore
 * legal on every tick, not just when it settles.
 */
export function stepTerrainGrid(
  grid: TerrainGrid,
  seed: number,
  attrs: AttributeVector,
  dt: number,
): TerrainGrid {
  const { width, height, patchSize } = grid;
  const potentials = getStaticPotentials(seed, width, height, patchSize);
  const version = normalizeGeneratorVersion(grid.generatorVersion) <= LEGACY_GENERATOR_VERSION
    ? ENVIRONMENT_GENERATOR_VERSION
    : normalizeGeneratorVersion(grid.generatorVersion);
  const rules = getEnvironmentRules(version);

  const targetWaterShift = waterShiftFromAttributes(attrs);

  const elevBlend = 1 - Math.exp(-0.11 * dt);
  const treeBlend = 1 - Math.exp(-0.14 * dt);
  const regrowthRate =
    (0.032 + attrs.recovery * 0.045 + attrs.energy * 0.01) *
    Math.max(0.15, 1 - attrs.pollution * 0.65);

  let successionAccum = (grid.successionAccum ?? 0) + Math.max(0, dt);
  const triggerPulse = successionAccum >= BIOME_SUCCESSION_INTERVAL_SEC;
  if (triggerPulse) {
    successionAccum %= BIOME_SUCCESSION_INTERVAL_SEC;
  }

  const chosen = new Map<number, number>();
  const lattice = torusLattice(width, height);
  const cover = new Uint8Array(grid.tiles.length);
  for (let i = 0; i < cover.length; i += 1) cover[i] = BIOME_INDEX[grid.tiles[i]!.biome];
  const carried = describeTerrainEnvironment(grid);
  let lavaRing = carried.lavaRing;

  if (triggerPulse) {
    const B = BIOME_INDEX;
    const target = homeTargetCover(seed, attrs, version, width, height, patchSize);
    const q = quantizeAttributes(attrs);
    const shift = climateShiftFromAttributes(q, rules);
    const recoveryLead = attrs.recovery - attrs.pollution - rules.lavaCoolingRecoveryLead;
    const lavaMayCool = recoveryLead > 0;
    const minRing = (b: number) => rules.minLavaDistance[BIOME_TYPES[b]!];

    const isLegal = (idx: number, next: number): boolean => {
      const base = idx * lattice.degree;
      for (let k = 0; k < lattice.degree; k += 1) {
        if (ADJACENCY[next * BIOME_COUNT + cover[lattice.neighbours[base + k]!]!] !== 1) return false;
      }
      // A tile that stops being lava sits at ring 1 or farther, where its next cover (basalt) belongs.
      if (cover[idx] === B.lava) return true;
      if (next !== B.lava) return lavaRing[idx]! >= minRing(next);
      // New lava needs its ash apron and pioneer belt in place first.
      const gx = idx % width;
      const gy = (idx - gx) / width;
      for (let dy = -3; dy <= 3; dy += 1) {
        for (let dx = -3; dx <= 3; dx += 1) {
          const ring = Math.max(Math.abs(dx), Math.abs(dy));
          if (ring === 0) continue;
          const b = cover[wrapGridIndex(gy + dy, height) * width + wrapGridIndex(gx + dx, width)]!;
          if (b !== B.lava && minRing(b) > ring) return false;
        }
      }
      return true;
    };

    const pending: { idx: number; prev: number; goal: number; next: number }[] = [];
    // The most active tile the flow wants next but cannot take until its apron is laid.
    let stalledFlow = -1;
    let stalledActivity = -Infinity;
    for (let idx = 0; idx < cover.length; idx += 1) {
      const prev = cover[idx]!;
      const goal = target[idx]!;
      if (prev === goal) continue;
      if (prev === B.lava && !lavaMayCool) continue;
      const next = BIOME_INDEX[nextSuccessionStage(BIOME_TYPES[prev]!, BIOME_TYPES[goal]!)];
      if (next === prev) continue;
      if (!isLegal(idx, next)) {
        const activity = potentials[idx]!.volcanic + shift.volcanicShift;
        if (next === B.lava && lavaRing[idx] === 1 && activity > stalledActivity) {
          stalledActivity = activity;
          stalledFlow = idx;
        }
        continue;
      }
      pending.push({ idx, prev, goal, next });
    }
    const apronUrgency = (idx: number): number => {
      if (stalledFlow < 0) return 0;
      const dx = Math.abs(wrapSimDelta((idx % width) - (stalledFlow % width), width));
      const dy = Math.abs(
        wrapSimDelta(Math.floor(idx / width) - Math.floor(stalledFlow / width), height),
      );
      const ring = Math.max(dx, dy);
      if (ring === 0 || ring > 3 || minRing(cover[idx]!) <= ring) return 0;
      return 0.2 + Math.max(0, stalledActivity - rules.lavaActivity) * 2.4;
    };

    const candidates: SuccessionCandidate[] = [];
    // Tiles whose new cover has no front to arrive on: an inland hollow due to turn to
    // shore, a clearing ringed by forest. They start a patch only once every front has stalled.
    const stranded: SuccessionCandidate[] = [];
    if (pending.length > 0) {
      const settled = new Float64Array(cover.length);
      for (let i = 0; i < settled.length; i += 1) {
        settled[i] = potentials[i]!.baseHeight + shift.elevationShift;
      }
      const coverCounts = new Uint16Array(BIOME_COUNT);
      for (let i = 0; i < cover.length; i += 1) coverCounts[cover[i]!]! += 1;

      for (const { idx, prev, goal, next } of pending) {
        // Change spreads from ground that already carries it. Edges of the patch do not wrap here.
        const gx = idx % width;
        const gy = (idx - gx) / width;
        let sameNext = 0;
        let lavaNear = 0;
        let openNear = 0;
        let bareNear = 0;
        let wetNear = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const nx = gx + dx;
            const ny = gy + dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
            const nb = cover[ny * width + nx]!;
            if (nb === next) sameNext += 1;
            if (nb === B.lava) lavaNear += 1;
            else openNear += 1;
            if (nb === B.dirt || nb === B.lava || nb === B.shore) bareNear += 1;
            if (isWaterIndex(nb) || nb === B.shore) wetNear += 1;
          }
        }
        const absent = coverCounts[next] === 0;
        let onFront: boolean;
        if (next === B.lava) onFront = lavaNear > 0 || absent;
        else if (prev === B.lava) onFront = openNear > 0;
        else if (isWaterIndex(next) || next === B.shore || isWaterIndex(prev)) {
          onFront = sameNext > 0 || wetNear > 0 || absent;
        } else if (next === B.dirt) onFront = sameNext > 0 || bareNear > 0 || absent;
        else onFront = sameNext > 0 || absent;

        const fields = homeCellFields(
          potentials[idx]!,
          settled[idx]!,
          touchesWaterAt(settled, gx, gy, width, height),
          Math.min(gx, gy, width - 1 - gx, height - 1 - gy),
        );
        // Either the fields favour the new cover, or they no longer support the old one.
        const margin = Math.max(
          0,
          Math.min(
            0.5,
            Math.max(
              successionMargin(goal, fields, shift, rules),
              -successionMargin(prev, fields, shift, rules),
            ),
          ),
        );
        const activity = fields.volcanic + shift.volcanicShift - rules.lavaActivity;
        let pressure: number;
        if (next === B.lava) pressure = 0.16 + Math.max(0, activity) * 2.4;
        else if (prev === B.lava) pressure = 0.14 + Math.max(0, -activity) * 1.4 + recoveryLead * 0.55;
        else pressure = 0.1 + margin * 1.4;
        const urgency = prev === B.lava || next === B.lava ? 0 : apronUrgency(idx);
        (onFront ? candidates : stranded).push({
          idx,
          prev,
          next,
          priority: Math.max(pressure, urgency) + sameNext * 0.032,
          volcanic: prev === B.lava || next === B.lava || urgency > 0,
        });
      }
    }

    if (candidates.length === 0 && stranded.length > 0) {
      stranded.sort((a, b) => b.priority - a.priority || a.idx - b.idx);
      const seedTile = stranded[0]!;
      chosen.set(seedTile.idx, seedTile.next);
      cover[seedTile.idx] = seedTile.next;
      if (seedTile.next === B.lava || seedTile.prev === B.lava) lavaRing = lavaRings(lattice, cover);
    } else if (candidates.length > 0) {
      candidates.sort((a, b) => b.priority - a.priority || a.idx - b.idx);
      const first = candidates[0]!;
      chosen.set(first.idx, first.next);
      cover[first.idx] = first.next;
      if (first.next === B.lava || first.prev === B.lava) lavaRing = lavaRings(lattice, cover);

      if (MAX_FRONTIER_CONVERSIONS_PER_PULSE >= 2) {
        const stillLegal = (c: SuccessionCandidate) =>
          c.idx !== first.idx && cover[c.idx] === c.prev && isLegal(c.idx, c.next);
        // The volcanic front and the rest of the land cover each keep moving every pulse.
        const second =
          candidates.find((c) => c.volcanic !== first.volcanic && stillLegal(c)) ??
          candidates.find(
            (c) => (c.next !== first.next || c.prev !== first.prev) && stillLegal(c),
          ) ??
          candidates.find((c) => c.priority >= 0.14 && stillLegal(c));
        if (second) {
          chosen.set(second.idx, second.next);
          cover[second.idx] = second.next;
          if (second.next === B.lava || second.prev === B.lava) lavaRing = lavaRings(lattice, cover);
        }
      }
    }
  }

  const nextTiles: TerrainTile[] = new Array(grid.tiles.length);
  for (let idx = 0; idx < grid.tiles.length; idx += 1) {
    const prev = grid.tiles[idx]!;
    const pot = potentials[idx]!;
    const targetElev = pot.baseHeight + targetWaterShift;
    const elev = prev.elevation + (targetElev - prev.elevation) * elevBlend;

    const picked = chosen.get(idx);
    const biome = picked === undefined ? prev.biome : BIOME_TYPES[picked]!;
    const ring = lavaRing[idx]!;
    const maxBio = targetTileBiomass(biome, attrs, ring);
    const targetTree = targetTileTreeDensity(biome, pot, attrs, ring);

    let grassBiomass = prev.grassBiomass;
    let treeDensity = prev.treeDensity;

    if (biome === 'lava') {
      grassBiomass = 0;
      treeDensity = 0;
    } else if (biome === 'snow_peak') {
      grassBiomass = Math.max(0, grassBiomass - 0.12 * dt);
      treeDensity = Math.max(0, treeDensity - 0.12 * dt);
    } else {
      if (grassBiomass < maxBio) {
        grassBiomass = Math.min(
          maxBio,
          grassBiomass + regrowthRate * (0.4 + maxBio) * dt,
        );
      } else {
        // Gentle decay when pollution/landIntensity lowers tile carrying capacity.
        grassBiomass = Math.max(maxBio, grassBiomass - 0.055 * dt);
      }
      treeDensity = clamp01(treeDensity + (targetTree - treeDensity) * treeBlend);
    }

    nextTiles[idx] = buildTile(
      prev.gx,
      prev.gy,
      prev.x,
      prev.z,
      biome,
      elev,
      pot.slope,
      grassBiomass,
      treeDensity,
    );
  }

  // Between pulses no cover changes, so the ring and ground description still holds.
  if (!triggerPulse) terrainEnvironmentCache.set(nextTiles, carried);

  return {
    ...grid,
    tiles: nextTiles,
    successionAccum,
    generatorVersion: version,
  };
}

/** Exact land-cover fractions computed directly from live TerrainGrid tiles. */
export function computeLandCoverFromTerrain(grid: TerrainGrid): LandCover {
  const total = Math.max(1, grid.tiles.length);
  let mountainCount = 0;
  let forestCount = 0;
  let grassCount = 0;
  let flowerCount = 0;
  let waterCount = 0;
  let lavaCount = 0;
  let dirtCount = 0;
  let treeSum = 0;

  for (const tile of grid.tiles) {
    treeSum += tile.treeDensity;
    switch (tile.biome) {
      case 'mountain':
      case 'snow_peak':
        mountainCount += 1;
        break;
      case 'forest':
        forestCount += 1;
        break;
      case 'flower_meadow':
        grassCount += 1;
        flowerCount += 1;
        break;
      case 'grass':
        grassCount += 1;
        break;
      case 'water_deep':
      case 'water_shallow':
      case 'coastal_shelf':
      case 'coral_reef':
      case 'kelp_forest':
      case 'open_ocean':
        waterCount += 1;
        break;
      case 'lava':
        lavaCount += 1;
        break;
      case 'dirt':
      case 'shore':
        dirtCount += 1;
        break;
    }
  }

  return {
    mountainArea: mountainCount / total,
    forestArea: forestCount / total,
    grassArea: grassCount / total,
    waterArea: waterCount / total,
    lavaArea: lavaCount / total,
    dirtArea: dirtCount / total,
    treeArea: clamp01(treeSum / total),
    flowerArea: flowerCount / total,
  };
}

/** Derive flora stocks directly from the spatial terrain grid so flora numbers reflect real tiles. */
export function computeFloraStocksFromTerrain(grid: TerrainGrid): PopulationStock[] {
  let grassBio = 0;
  let shrubBio = 0;
  let treeBio = 0;
  let flowerBio = 0;

  for (const tile of grid.tiles) {
    grassBio += tile.grassBiomass;
    treeBio += tile.treeDensity;
    if (tile.biome === 'forest' || tile.biome === 'grass' || tile.biome === 'mountain') {
      shrubBio += tile.grassBiomass * 0.45 + tile.treeDensity * 0.35;
    }
    if (tile.biome === 'flower_meadow') {
      flowerBio += tile.grassBiomass * 1.25;
    } else if (tile.biome === 'grass') {
      flowerBio += tile.grassBiomass * 0.15;
    }
  }

  const scale = 180 / Math.max(1, grid.tiles.length);
  return [
    { speciesId: 'grass', count: Math.round(grassBio * scale), hunger: 0 },
    { speciesId: 'shrubs', count: Math.round(shrubBio * scale), hunger: 0 },
    { speciesId: 'trees', count: Math.round(treeBio * scale * 1.15), hunger: 0 },
    { speciesId: 'flowers', count: Math.round(flowerBio * scale * 1.3), hunger: 0 },
  ];
}
