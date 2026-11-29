import { DEFAULT_ATTRIBUTES, type AttributeVector } from '../attributes/types';
import { computeMediumSpeedMultiplier } from './locomotion';
import {
  isAnyWaterBiome,
  isCoastalShoreTile,
  isFreshwaterBiome,
  isMarineBiome,
  isSpeciesSalinitySafeOnTile,
} from './marineWater';
import { type AnimalSpeciesId, type LocomotionDomain } from './species';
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
      };
    }
  }

  potentialCache.set(key, potentials);
  return potentials;
}

function evaluateTileBiomeDrive(
  pot: TileStaticPotential,
  effectiveElevation: number,
  neighborsTouchWater: boolean,
  attrs: AttributeVector,
  prevBiome?: BiomeType,
): { targetBiome: BiomeType; pressure: number } {
  // Lava expands under high pollution + landIntensity and cools along its outer margin under recovery.
  const lavaThreshold = clamp(
    0.79 - attrs.pollution * 0.36 - attrs.landIntensity * 0.09 + attrs.recovery * 0.08,
    0.34,
    0.9,
  );
  if (effectiveElevation > -0.15 && pot.volcanic >= lavaThreshold) {
    const excess = pot.volcanic - lavaThreshold;
    return {
      targetBiome: 'lava',
      pressure: prevBiome === 'lava' ? 0 : 0.16 + excess * 2.4,
    };
  }
  if (prevBiome === 'lava') {
    const coolingMargin = lavaThreshold - pot.volcanic;
    const netRecovery = attrs.recovery - attrs.pollution;
    if (netRecovery > 0.16 && coolingMargin > 0.015) {
      return {
        targetBiome: 'dirt',
        pressure: 0.1 + coolingMargin * 1.4 + (netRecovery - 0.16) * 0.55,
      };
    }
    return { targetBiome: 'lava', pressure: 0 };
  }

  if (pot.marineBasin && effectiveElevation < 0.0) {
    if (effectiveElevation < -1.25) {
      return {
        targetBiome: 'open_ocean',
        pressure: prevBiome === 'open_ocean' ? 0 : 0.18 + (-1.25 - effectiveElevation) * 0.9,
      };
    }
    const biogenicVigor = 0.58 + attrs.recovery * 0.28 - attrs.pollution * 0.32;
    if (effectiveElevation < -0.46 && biogenicVigor > 0.26) {
      const marineHabitat: BiomeType = pot.reefAffinity > 0.5 ? 'coral_reef' : 'kelp_forest';
      return {
        targetBiome: marineHabitat,
        pressure: prevBiome === marineHabitat ? 0 : 0.14 + biogenicVigor * 0.35,
      };
    }
    return {
      targetBiome: 'coastal_shelf',
      pressure: prevBiome === 'coastal_shelf' ? 0 : 0.15 + Math.min(0.4, -effectiveElevation),
    };
  }

  if (effectiveElevation < -0.52) {
    return {
      targetBiome: 'water_deep',
      pressure: prevBiome === 'water_deep' ? 0 : 0.18 + (-0.52 - effectiveElevation) * 1.3,
    };
  }
  if (effectiveElevation < 0.0) {
    return {
      targetBiome: 'water_shallow',
      pressure: prevBiome === 'water_shallow' ? 0 : 0.18 + Math.min(0.45, -effectiveElevation * 1.6),
    };
  }

  if (effectiveElevation >= 2.35) {
    return {
      targetBiome: 'snow_peak',
      pressure: prevBiome === 'snow_peak' ? 0 : 0.16 + (effectiveElevation - 2.35) * 0.9,
    };
  }
  if (effectiveElevation >= 1.38) {
    return {
      targetBiome: 'mountain',
      pressure: prevBiome === 'mountain' ? 0 : 0.16 + (effectiveElevation - 1.38) * 0.9,
    };
  }

  if (effectiveElevation < 0.2 || (neighborsTouchWater && effectiveElevation < 0.38)) {
    return {
      targetBiome: 'shore',
      pressure: prevBiome === 'shore' ? 0 : 0.15 + Math.max(0.02, 0.38 - effectiveElevation) * 0.9,
    };
  }

  // Lowland competition between forest, flower_meadow, dirt, and grass (with mild resident inertia).
  const forestScore =
    pot.forestAffinity +
    attrs.recovery * 0.24 -
    attrs.landIntensity * 0.32 -
    attrs.pollution * 0.16 +
    (prevBiome === 'forest' ? 0.02 : 0);
  const flowerScore =
    pot.flowerAffinity +
    attrs.recovery * 0.26 -
    attrs.pollution * 0.34 -
    attrs.landIntensity * 0.14 +
    (prevBiome === 'flower_meadow' ? 0.02 : 0);
  const dirtScore =
    pot.dirtAffinity +
    attrs.landIntensity * 0.34 +
    attrs.pollution * 0.22 -
    attrs.recovery * 0.22 +
    (prevBiome === 'dirt' ? 0.02 : 0);

  if (dirtScore > 0.66 && dirtScore >= forestScore && dirtScore >= flowerScore) {
    return {
      targetBiome: 'dirt',
      pressure: prevBiome === 'dirt' ? 0 : 0.1 + (dirtScore - 0.66) * 1.7,
    };
  }
  if (forestScore > 0.56 && forestScore >= flowerScore - 0.04) {
    return {
      targetBiome: 'forest',
      pressure: prevBiome === 'forest' ? 0 : 0.1 + (forestScore - 0.56) * 1.7,
    };
  }
  if (flowerScore > 0.62) {
    return {
      targetBiome: 'flower_meadow',
      pressure: prevBiome === 'flower_meadow' ? 0 : 0.1 + (flowerScore - 0.62) * 1.7,
    };
  }

  const grassLead = Math.max(
    0.04,
    0.62 - Math.max(forestScore, flowerScore, dirtScore - 0.04),
  );
  return {
    targetBiome: 'grass',
    pressure: prevBiome === 'grass' ? 0 : 0.08 + grassLead * 1.2,
  };
}

function classifyTileBiome(
  pot: TileStaticPotential,
  effectiveElevation: number,
  neighborsTouchWater: boolean,
  attrs: AttributeVector,
  prevBiome?: BiomeType,
): BiomeType {
  return evaluateTileBiomeDrive(
    pot,
    effectiveElevation,
    neighborsTouchWater,
    attrs,
    prevBiome,
  ).targetBiome;
}

/**
 * Step intermediate pioneer stages rather than jumping straight across ecological extremes
 * (e.g. cooled lava -> dirt -> grass -> forest/flower_meadow; deep water <-> shallow <-> shore).
 */
function resolveSuccessionStepBiome(
  prevBiome: BiomeType,
  targetBiome: BiomeType,
): BiomeType {
  if (prevBiome === targetBiome) return prevBiome;
  if (targetBiome === 'lava') return 'lava';
  if (prevBiome === 'lava') return 'dirt';

  if (prevBiome === 'water_deep' && targetBiome !== 'water_shallow') {
    return 'water_shallow';
  }
  if (
    targetBiome === 'water_deep' &&
    prevBiome !== 'water_shallow'
  ) {
    return isFreshwaterBiome(prevBiome) ? 'water_deep' : 'water_shallow';
  }
  if (prevBiome === 'open_ocean' && !isMarineBiome(targetBiome)) {
    return 'coastal_shelf';
  }
  if (
    (targetBiome === 'coral_reef' || targetBiome === 'kelp_forest') &&
    !isMarineBiome(prevBiome)
  ) {
    return 'coastal_shelf';
  }
  if (
    prevBiome === 'dirt' &&
    (targetBiome === 'forest' || targetBiome === 'flower_meadow')
  ) {
    return 'grass';
  }
  return targetBiome;
}

export function targetTileBiomass(biome: BiomeType, attrs: AttributeVector): number {
  const healthBoost = clamp(
    0.7 + attrs.recovery * 0.42 - attrs.pollution * 0.38 - attrs.landIntensity * 0.12,
    0.2,
    1.2,
  );
  switch (biome) {
    case 'flower_meadow':
      return clamp01(0.88 * healthBoost);
    case 'grass':
      return clamp01(0.8 * healthBoost);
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
      return clamp01(0.08 * healthBoost);
    case 'snow_peak':
    case 'lava':
      return 0;
  }
}

export function targetTileTreeDensity(biome: BiomeType, pot: TileStaticPotential, attrs: AttributeVector): number {
  const canopyHealth = clamp(
    0.75 + attrs.recovery * 0.35 - attrs.landIntensity * 0.28 - attrs.pollution * 0.22,
    0.15,
    1.15,
  );
  if (biome === 'forest') {
    return clamp01((0.62 + pot.forestAffinity * 0.34) * canopyHealth);
  }
  if (biome === 'grass' || biome === 'flower_meadow') {
    return clamp01(pot.forestAffinity * 0.16 * canopyHealth);
  }
  if (biome === 'mountain') {
    return clamp01(0.08 * canopyHealth);
  }
  return 0;
}

export function createTerrainGrid(
  seed: number,
  attrs: AttributeVector = DEFAULT_ATTRIBUTES,
): TerrainGrid {
  const width = TERRAIN_GRID_SIZE;
  const height = TERRAIN_GRID_SIZE;
  const patchSize = PATCH_SIZE;
  const tileSize = patchSize / width;
  const potentials = getStaticPotentials(seed, width, height, patchSize);

  const waterShift =
    (attrs.waterDemand - 0.35) * 0.24 +
    (attrs.pollution - 0.25) * 0.1 -
    (attrs.recovery - 0.5) * 0.1;

  const elevations = new Float64Array(width * height);
  for (let i = 0; i < potentials.length; i += 1) {
    elevations[i] = potentials[i]!.baseHeight + waterShift;
  }

  const tiles: TerrainTile[] = new Array(width * height);
  for (let gy = 0; gy < height; gy += 1) {
    for (let gx = 0; gx < width; gx += 1) {
      const idx = gy * width + gx;
      const pot = potentials[idx]!;
      const elev = elevations[idx]!;

      let touchesWater = false;
      for (let dy = -1; dy <= 1 && !touchesWater; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = wrapGridIndex(gx + dx, width);
          const ny = wrapGridIndex(gy + dy, height);
          if (elevations[ny * width + nx]! < 0) {
            touchesWater = true;
            break;
          }
        }
      }

      const biome = classifyTileBiome(pot, elev, touchesWater, attrs);
      const { x, z } = gridToWorld(gx, gy, width, height, patchSize);
      tiles[idx] = {
        gx,
        gy,
        x,
        z,
        biome,
        elevation: biome === 'lava' ? Math.max(0.08, elev) : elev,
        slope: pot.slope,
        grassBiomass: targetTileBiomass(biome, attrs),
        treeDensity: targetTileTreeDensity(biome, pot, attrs),
      };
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
  };
}

/**
 * Evolve tile biomes progressively along neighboring frontiers, plus smooth elevation,
 * grassBiomass regrowth, and treeDensity over `dt`.
 * Never bulk-flips multiple 32x32 biome tiles at once: conversions step 1–2 frontier
 * tiles per succession interval (`BIOME_SUCCESSION_INTERVAL_SEC`).
 */
export function stepTerrainGrid(
  grid: TerrainGrid,
  seed: number,
  attrs: AttributeVector,
  dt: number,
): TerrainGrid {
  const { width, height, patchSize } = grid;
  const potentials = getStaticPotentials(seed, width, height, patchSize);

  const targetWaterShift =
    (attrs.waterDemand - 0.35) * 0.24 +
    (attrs.pollution - 0.25) * 0.1 -
    (attrs.recovery - 0.5) * 0.1;

  const elevBlend = 1 - Math.exp(-0.11 * dt);
  const treeBlend = 1 - Math.exp(-0.14 * dt);
  const regrowthRate =
    (0.032 + attrs.recovery * 0.045 + attrs.energy * 0.01) *
    Math.max(0.15, 1 - attrs.pollution * 0.65);

  const nextElevations = new Float64Array(width * height);
  const prevBiomeCounts = new Map<BiomeType, number>();
  for (let i = 0; i < grid.tiles.length; i += 1) {
    const tile = grid.tiles[i]!;
    prevBiomeCounts.set(tile.biome, (prevBiomeCounts.get(tile.biome) ?? 0) + 1);
    const prevElev = tile.elevation;
    const targetElev = potentials[i]!.baseHeight + targetWaterShift;
    nextElevations[i] = prevElev + (targetElev - prevElev) * elevBlend;
  }

  let successionAccum = (grid.successionAccum ?? 0) + Math.max(0, dt);
  const triggerPulse = successionAccum >= BIOME_SUCCESSION_INTERVAL_SEC;
  if (triggerPulse) {
    successionAccum %= BIOME_SUCCESSION_INTERVAL_SEC;
  }

  type FrontierCandidate = {
    idx: number;
    prevBiome: BiomeType;
    nextBiome: BiomeType;
    priority: number;
  };
  const candidates: FrontierCandidate[] = [];

  if (triggerPulse) {
    for (let gy = 0; gy < height; gy += 1) {
      for (let gx = 0; gx < width; gx += 1) {
        const idx = gy * width + gx;
        const prev = grid.tiles[idx]!;
        const pot = potentials[idx]!;
        const elev = nextElevations[idx]!;

        let touchesWater = false;
        let sameNextNeighbors = 0;
        let nonLavaNeighbors = 0;
        let lavaNeighbors = 0;
        let degradedNeighbors = 0;
        let waterOrShoreNeighbors = 0;

        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const nx = gx + dx;
            const ny = gy + dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
            const nIdx = ny * width + nx;
            if (nextElevations[nIdx]! < 0) {
              touchesWater = true;
            }
            const nb = grid.tiles[nIdx]!.biome;
            if (nb === 'lava') lavaNeighbors += 1;
            else nonLavaNeighbors += 1;
            if (nb === 'dirt' || nb === 'lava' || nb === 'shore') {
              degradedNeighbors += 1;
            }
            if (isWaterBiome(nb) || nb === 'shore') {
              waterOrShoreNeighbors += 1;
            }
          }
        }

        const drive = evaluateTileBiomeDrive(
          pot,
          elev,
          touchesWater,
          attrs,
          prev.biome,
        );
        if (drive.targetBiome === prev.biome || drive.pressure < 0.045) {
          continue;
        }

        const nextBiome = resolveSuccessionStepBiome(prev.biome, drive.targetBiome);
        if (nextBiome === prev.biome) continue;

        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const nx = gx + dx;
            const ny = gy + dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
            if (grid.tiles[ny * width + nx]!.biome === nextBiome) {
              sameNextNeighbors += 1;
            }
          }
        }

        const existingTargetCount = prevBiomeCounts.get(nextBiome) ?? 0;
        let frontierEligible = false;

        if (nextBiome === 'lava') {
          frontierEligible =
            lavaNeighbors > 0 || (existingTargetCount === 0 && pot.volcanic >= 0.76);
        } else if (prev.biome === 'lava') {
          frontierEligible = nonLavaNeighbors > 0;
        } else if (isWaterBiome(nextBiome) || nextBiome === 'shore' || isWaterBiome(prev.biome)) {
          frontierEligible =
            sameNextNeighbors > 0 || waterOrShoreNeighbors > 0 || existingTargetCount === 0;
        } else if (nextBiome === 'dirt') {
          frontierEligible =
            sameNextNeighbors > 0 || degradedNeighbors > 0 || existingTargetCount === 0;
        } else {
          frontierEligible = sameNextNeighbors > 0 || existingTargetCount === 0;
        }

        if (!frontierEligible) continue;

        const cohesionBonus = sameNextNeighbors * 0.032;
        candidates.push({
          idx,
          prevBiome: prev.biome,
          nextBiome,
          priority: drive.pressure + cohesionBonus,
        });
      }
    }
  }

  const chosenBiomes = new Map<number, BiomeType>();
  if (candidates.length > 0) {
    candidates.sort((a, b) => b.priority - a.priority || a.idx - b.idx);
    const first = candidates[0]!;
    chosenBiomes.set(first.idx, first.nextBiome);

    if (
      candidates.length >= 2 &&
      MAX_FRONTIER_CONVERSIONS_PER_PULSE >= 2 &&
      first.priority >= 0.11
    ) {
      const distinct = candidates.find(
        (c, i) =>
          i > 0 &&
          c.priority >= 0.08 &&
          (c.nextBiome !== first.nextBiome || c.prevBiome !== first.prevBiome),
      );
      const second = distinct ?? (candidates[1]!.priority >= 0.14 ? candidates[1] : undefined);
      if (second) {
        chosenBiomes.set(second.idx, second.nextBiome);
      }
    }
  }

  const nextTiles: TerrainTile[] = new Array(grid.tiles.length);
  for (let gy = 0; gy < height; gy += 1) {
    for (let gx = 0; gx < width; gx += 1) {
      const idx = gy * width + gx;
      const prev = grid.tiles[idx]!;
      const pot = potentials[idx]!;
      const elev = nextElevations[idx]!;

      const biome = chosenBiomes.get(idx) ?? prev.biome;
      const maxBio = targetTileBiomass(biome, attrs);
      const targetTree = targetTileTreeDensity(biome, pot, attrs);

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

      nextTiles[idx] = {
        gx,
        gy,
        x: prev.x,
        z: prev.z,
        biome,
        elevation: biome === 'lava' ? Math.max(0.08, elev) : elev,
        slope: pot.slope,
        grassBiomass,
        treeDensity,
      };
    }
  }

  return {
    ...grid,
    tiles: nextTiles,
    successionAccum,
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
