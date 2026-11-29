import { DEFAULT_ATTRIBUTES, type AttributeVector } from '../attributes/types';
import type { LocomotionDomain } from './species';
import type { BiomeType, FloraStand, MarineWaterState, TerrainGrid, TerrainTile } from './types';

export type { MarineWaterState };

export const FRESHWATER_BIOMES = ['water_shallow', 'water_deep'] as const;
export const MARINE_BIOMES = ['coastal_shelf', 'coral_reef', 'kelp_forest', 'open_ocean'] as const;
export const FRESHWATER_OBLIGATE_SPECIES = ['fish', 'frog', 'turtle', 'crocodile'] as const;
export const MARINE_OBLIGATE_SPECIES = [
  'clownfish', 'sardine', 'shore_crab', 'moon_jellyfish', 'common_octopus', 'sea_turtle',
  'manta_ray', 'sea_otter', 'dolphin', 'shark', 'humpback_whale', 'seagull',
] as const;

const FRESHWATER_SET = new Set<string>(FRESHWATER_OBLIGATE_SPECIES);
const MARINE_SET = new Set<string>(MARINE_OBLIGATE_SPECIES);

export const DEFAULT_MARINE_WATER_STATE: MarineWaterState = {
  temperatureC: 20.6,
  pH: 8.12,
  dissolvedOxygenMgL: 7.6,
  salinityPsu: 34.8,
  nitrateLoad: 0.16,
  turbidity: 0.18,
  plasticLoad: 0.12,
  carbonateSaturation: 3.45,
  acousticDisturbance: 0.18,
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number): number => clamp(v, 0, 1);

export function isFreshwaterBiome(biome: BiomeType | string): boolean {
  return biome === 'water_shallow' || biome === 'water_deep';
}

export function isMarineBiome(biome: BiomeType | string): boolean {
  return biome === 'coastal_shelf' || biome === 'coral_reef' || biome === 'kelp_forest' || biome === 'open_ocean';
}

export function isAnyWaterBiome(biome: BiomeType | string): boolean {
  return isFreshwaterBiome(biome) || isMarineBiome(biome);
}

export function isFreshwaterAnimal(speciesId: string): boolean {
  return FRESHWATER_SET.has(speciesId);
}

export function isMarineAnimal(speciesId: string): boolean {
  return MARINE_SET.has(speciesId);
}

const terrainWaterFracCache = new WeakMap<TerrainGrid, { marineFrac: number; freshwaterFrac: number }>();
const standsBiogenicCache = new WeakMap<readonly FloraStand[], { kelpSeagrassVigor: number; coralVigor: number }>();

export function getTerrainWaterFractions(terrain: TerrainGrid): { marineFrac: number; freshwaterFrac: number } {
  const hit = terrainWaterFracCache.get(terrain);
  if (hit) return hit;
  const total = Math.max(1, terrain.tiles.length);
  let m = 0, f = 0;
  for (const t of terrain.tiles) {
    if (isMarineBiome(t.biome)) m += 1;
    else if (isFreshwaterBiome(t.biome)) f += 1;
  }
  const res = { marineFrac: m / total, freshwaterFrac: f / total };
  terrainWaterFracCache.set(terrain, res);
  return res;
}

function hasNeighborMatching(terrain: TerrainGrid, tile: TerrainTile, pred: (b: BiomeType) => boolean): boolean {
  const { width, height } = terrain;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const nx = ((tile.gx + dx) % width + width) % width;
      const ny = ((tile.gy + dy) % height + height) % height;
      if (pred(terrain.tiles[ny * width + nx]!.biome)) return true;
    }
  }
  return false;
}

export function isCoastalShoreTile(terrain: TerrainGrid, tile: TerrainTile): boolean {
  return hasNeighborMatching(terrain, tile, isMarineBiome);
}

export function isFreshwaterShoreTile(terrain: TerrainGrid, tile: TerrainTile): boolean {
  return hasNeighborMatching(terrain, tile, isFreshwaterBiome);
}

/** Strict freshwater (~0.2 PSU) vs marine (~35 PSU) salinity boundary check per species. */
export function isSpeciesSalinitySafeOnTile(
  speciesId: string,
  domain: LocomotionDomain,
  tile: TerrainTile,
  terrain?: TerrainGrid,
): boolean {
  const { biome } = tile;
  if (biome === 'lava') return false;
  if (isMarineAnimal(speciesId)) {
    if (isFreshwaterBiome(biome)) return false;
    if (domain === 'aquatic') return isMarineBiome(biome);
    if (domain === 'amphibious') {
      return isMarineBiome(biome) || (biome === 'shore' && (!terrain || isCoastalShoreTile(terrain, tile)));
    }
    return true;
  }
  if (isFreshwaterAnimal(speciesId)) {
    if (isMarineBiome(biome)) return false;
    if (domain === 'aquatic') return isFreshwaterBiome(biome);
    if (biome === 'snow_peak') return false;
    if (biome === 'shore' && terrain && isCoastalShoreTile(terrain, tile) && !isFreshwaterShoreTile(terrain, tile)) {
      return false;
    }
    return true;
  }
  if (domain === 'terrestrial') return !isAnyWaterBiome(biome);
  if (domain === 'aerial') return true;
  return biome !== 'snow_peak';
}

export function computeMarineBiogenicMetrics(
  floraStands: readonly FloraStand[] = [],
  terrain?: TerrainGrid,
): { kelpSeagrassVigor: number; coralVigor: number } {
  const cached = standsBiogenicCache.get(floraStands);
  if (cached) return cached;
  const marineTiles = terrain ? getTerrainWaterFractions(terrain).marineFrac * terrain.tiles.length : 120;
  const denom = Math.max(4, marineTiles * 0.35);
  let kelpGrass = 0, coral = 0;
  for (const s of floraStands) {
    const v = clamp01(s.growth * s.health);
    if (s.speciesId === 'giant_kelp' || s.speciesId === 'eelgrass') kelpGrass += v;
    else if (s.speciesId === 'staghorn_coral' || s.speciesId === 'brain_coral') {
      coral += v * (1 - clamp01(s.bleaching ?? 0) * 0.65);
    }
  }
  const res = { kelpSeagrassVigor: clamp01(kelpGrass / denom), coralVigor: clamp01(coral / denom) };
  if (floraStands.length > 0) standsBiogenicCache.set(floraStands, res);
  return res;
}

export function computeMarineWaterEquilibrium(
  attrs: AttributeVector = DEFAULT_ATTRIBUTES,
  floraStands: readonly FloraStand[] = [],
  terrain?: TerrainGrid,
): MarineWaterState {
  const bio = computeMarineBiogenicMetrics(floraStands, terrain);
  const temperatureC = clamp(18.8 + attrs.pollution * 8.8 + attrs.landIntensity * 3.1 - attrs.recovery * 2.4, 13.5, 31.5);
  const nitrateLoad = clamp01(0.08 + attrs.landIntensity * 0.48 + attrs.pollution * 0.34 + attrs.waterDemand * 0.12 - attrs.recovery * 0.24 - bio.kelpSeagrassVigor * 0.14);
  const plasticLoad = clamp01(0.04 + attrs.pollution * 0.68 + attrs.trophicPressure * 0.16 - attrs.recovery * 0.26);
  const turbidity = clamp01(0.08 + nitrateLoad * 0.56 + plasticLoad * 0.24 - bio.kelpSeagrassVigor * 0.2 - attrs.recovery * 0.1);
  const pH = clamp(8.2 - attrs.pollution * 0.42 - attrs.landIntensity * 0.14 + attrs.recovery * 0.1 + bio.kelpSeagrassVigor * 0.06, 7.55, 8.26);
  const carbonateSaturation = clamp(3.92 - (8.22 - pH) * 4.4 - Math.max(0, temperatureC - 21) * 0.04, 0.85, 4.2);
  const salinityPsu = clamp(34.7 + (attrs.waterDemand - 0.35) * 1.6 + (temperatureC - 20.6) * 0.1 - attrs.recovery * 0.2, 30.0, 38.0);
  const acousticDisturbance = clamp01(0.06 + attrs.trophicPressure * 0.58 + attrs.pollution * 0.28 - attrs.recovery * 0.22);
  const thermalO2Cap = 9.1 - (temperatureC - 16) * 0.18;
  const dissolvedOxygenMgL = clamp(
    thermalO2Cap + bio.kelpSeagrassVigor * 1.1 + attrs.recovery * 0.45 - nitrateLoad * 3.4 - turbidity * 1.15 - attrs.pollution * 1.0,
    1.4,
    9.4,
  );
  return { temperatureC, pH, dissolvedOxygenMgL, salinityPsu, nitrateLoad, turbidity, plasticLoad, carbonateSaturation, acousticDisturbance };
}

/** Gradual exponential drift toward equilibrium (`0` frame-0 snap when `dt <= 0`). */
export function stepMarineWaterState(
  prev: MarineWaterState,
  attrs: AttributeVector,
  dt: number,
  floraStands: readonly FloraStand[] = [],
  terrain?: TerrainGrid,
): MarineWaterState {
  if (!Number.isFinite(dt) || dt <= 0) return { ...prev };
  const eq = computeMarineWaterEquilibrium(attrs, floraStands, terrain);
  const slow = 1 - Math.exp(-dt / 24);
  const med = 1 - Math.exp(-dt / 18);
  const fast = 1 - Math.exp(-dt / 14);
  return {
    temperatureC: prev.temperatureC + (eq.temperatureC - prev.temperatureC) * slow,
    pH: prev.pH + (eq.pH - prev.pH) * med,
    dissolvedOxygenMgL: prev.dissolvedOxygenMgL + (eq.dissolvedOxygenMgL - prev.dissolvedOxygenMgL) * fast,
    salinityPsu: prev.salinityPsu + (eq.salinityPsu - prev.salinityPsu) * slow,
    nitrateLoad: clamp01(prev.nitrateLoad + (eq.nitrateLoad - prev.nitrateLoad) * fast),
    turbidity: clamp01(prev.turbidity + (eq.turbidity - prev.turbidity) * fast),
    plasticLoad: clamp01(prev.plasticLoad + (eq.plasticLoad - prev.plasticLoad) * slow),
    carbonateSaturation: prev.carbonateSaturation + (eq.carbonateSaturation - prev.carbonateSaturation) * med,
    acousticDisturbance: clamp01(prev.acousticDisturbance + (eq.acousticDisturbance - prev.acousticDisturbance) * fast),
  };
}

export function computeCoralBleachingIndex(
  marine: MarineWaterState,
  speciesId: 'staghorn_coral' | 'brain_coral' = 'staghorn_coral',
): number {
  const heatOnset = speciesId === 'staghorn_coral' ? 25.4 : 26.5;
  const heatStress = clamp01((marine.temperatureC - heatOnset) / 4.2);
  const acidStress = clamp01((7.96 - marine.pH) / 0.34) * 0.75 + clamp01((2.6 - marine.carbonateSaturation) / 1.4) * 0.45;
  return clamp01(heatStress * 0.85 + acidStress * 0.55 + Math.max(0, marine.turbidity - 0.55) * 0.35);
}

export function sanitizeMarineWaterState(
  raw: unknown,
  fallback: MarineWaterState = DEFAULT_MARINE_WATER_STATE,
): MarineWaterState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...fallback };
  const m = raw as Partial<MarineWaterState>;
  const fin = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
  return {
    temperatureC: clamp(fin(m.temperatureC, fallback.temperatureC), 10, 35),
    pH: clamp(fin(m.pH, fallback.pH), 7.2, 8.5),
    dissolvedOxygenMgL: clamp(fin(m.dissolvedOxygenMgL, fallback.dissolvedOxygenMgL), 0.5, 11),
    salinityPsu: clamp(fin(m.salinityPsu, fallback.salinityPsu), 25, 42),
    nitrateLoad: clamp01(fin(m.nitrateLoad, fallback.nitrateLoad)),
    turbidity: clamp01(fin(m.turbidity, fallback.turbidity)),
    plasticLoad: clamp01(fin(m.plasticLoad, fallback.plasticLoad)),
    carbonateSaturation: clamp(fin(m.carbonateSaturation, fallback.carbonateSaturation), 0.4, 5),
    acousticDisturbance: clamp01(fin(m.acousticDisturbance, fallback.acousticDisturbance)),
  };
}
