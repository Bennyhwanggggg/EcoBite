import type { AttributeVector } from '../attributes/types';
import {
  SECONDS_PER_SIM_DAY,
  SPECIES_LIFE_HISTORY,
} from './lifeHistory';
import {
  MARINE_LOCOMOTION_SPECIES,
  metersPerSecToSimSpeed,
  SPECIES_LOCOMOTION_PROFILES,
  type MarineLocomotionSpeciesId,
} from './locomotion';
import {
  computeMarineBiogenicMetrics,
  DEFAULT_MARINE_WATER_STATE,
  getTerrainWaterFractions,
} from './marineWater';
import type { SpeciesDef } from './species';
import type { BiomeType, FloraStand, LandCover, MarineWaterState, TerrainGrid } from './types';

export const MARINE_SPECIES_IDS = MARINE_LOCOMOTION_SPECIES;
export type MarineSpeciesId = MarineLocomotionSpeciesId;

export const MARINE_AQUATIC_SPECIES = [
  'clownfish',
  'sardine',
  'moon_jellyfish',
  'common_octopus',
  'manta_ray',
  'dolphin',
  'shark',
  'humpback_whale',
] as const;

export const MARINE_AMPHIBIOUS_SPECIES = [
  'shore_crab',
  'sea_turtle',
  'sea_otter',
] as const;

export const MARINE_AERIAL_SPECIES = ['seagull'] as const;

export type MarineToleranceProfile = {
  preferredBiomes: readonly BiomeType[];
  tempMinC: number;
  tempMaxC: number;
  minOxygenMgL: number;
  calcificationSensitivity: number;
  plasticSensitivity: number;
  harvestVulnerability: number;
  airBreathing: boolean;
};

export const MARINE_SPECIES_PROFILES: Record<MarineSpeciesId, MarineToleranceProfile> = {
  clownfish: { preferredBiomes: ['coral_reef', 'coastal_shelf'], tempMinC: 18, tempMaxC: 27.5, minOxygenMgL: 4.2, calcificationSensitivity: 0.72, plasticSensitivity: 0.65, harvestVulnerability: 0.25, airBreathing: false },
  sardine: { preferredBiomes: ['coastal_shelf', 'kelp_forest', 'open_ocean'], tempMinC: 13.5, tempMaxC: 26.5, minOxygenMgL: 4.1, calcificationSensitivity: 0.22, plasticSensitivity: 0.45, harvestVulnerability: 0.78, airBreathing: false },
  shore_crab: { preferredBiomes: ['shore', 'coastal_shelf', 'coral_reef'], tempMinC: 13, tempMaxC: 28.5, minOxygenMgL: 3.1, calcificationSensitivity: 0.8, plasticSensitivity: 0.5, harvestVulnerability: 0.42, airBreathing: false },
  moon_jellyfish: { preferredBiomes: ['open_ocean', 'coastal_shelf', 'kelp_forest'], tempMinC: 12, tempMaxC: 30, minOxygenMgL: 1.6, calcificationSensitivity: 0.05, plasticSensitivity: 0.15, harvestVulnerability: 0.08, airBreathing: false },
  common_octopus: { preferredBiomes: ['coral_reef', 'kelp_forest', 'coastal_shelf'], tempMinC: 15, tempMaxC: 27.2, minOxygenMgL: 4.3, calcificationSensitivity: 0.28, plasticSensitivity: 0.65, harvestVulnerability: 0.54, airBreathing: false },
  sea_turtle: { preferredBiomes: ['coastal_shelf', 'coral_reef', 'shore', 'open_ocean'], tempMinC: 17, tempMaxC: 28.8, minOxygenMgL: 2.0, calcificationSensitivity: 0.25, plasticSensitivity: 0.9, harvestVulnerability: 0.68, airBreathing: true },
  manta_ray: { preferredBiomes: ['coral_reef', 'open_ocean', 'coastal_shelf'], tempMinC: 18, tempMaxC: 28, minOxygenMgL: 4.5, calcificationSensitivity: 0.18, plasticSensitivity: 0.78, harvestVulnerability: 0.82, airBreathing: false },
  sea_otter: { preferredBiomes: ['kelp_forest', 'coastal_shelf', 'shore'], tempMinC: 12, tempMaxC: 25.2, minOxygenMgL: 2.0, calcificationSensitivity: 0.42, plasticSensitivity: 0.86, harvestVulnerability: 0.38, airBreathing: true },
  dolphin: { preferredBiomes: ['coastal_shelf', 'open_ocean', 'coral_reef'], tempMinC: 14, tempMaxC: 28.5, minOxygenMgL: 2.2, calcificationSensitivity: 0.15, plasticSensitivity: 0.76, harvestVulnerability: 0.58, airBreathing: true },
  shark: { preferredBiomes: ['coral_reef', 'open_ocean', 'kelp_forest', 'coastal_shelf'], tempMinC: 15.5, tempMaxC: 28.2, minOxygenMgL: 4.8, calcificationSensitivity: 0.18, plasticSensitivity: 0.62, harvestVulnerability: 0.88, airBreathing: false },
  humpback_whale: { preferredBiomes: ['open_ocean', 'coastal_shelf'], tempMinC: 12, tempMaxC: 27.8, minOxygenMgL: 1.8, calcificationSensitivity: 0.3, plasticSensitivity: 0.82, harvestVulnerability: 0.74, airBreathing: true },
  seagull: { preferredBiomes: ['shore', 'coastal_shelf', 'kelp_forest'], tempMinC: 11, tempMaxC: 29.5, minOxygenMgL: 1.0, calcificationSensitivity: 0.2, plasticSensitivity: 0.66, harvestVulnerability: 0.22, airBreathing: true },
};

const spd = (id: MarineSpeciesId) =>
  metersPerSecToSimSpeed(SPECIES_LOCOMOTION_PROFILES[id].speedsMps.cruise);

function def(
  id: MarineSpeciesId,
  role: SpeciesDef['role'],
  domain: SpeciesDef['domain'],
  baseCapacity: number,
  initialCount: number,
  birthRate: number,
  eatRate: number,
  sensoryRadius: number,
  hungerRate: number,
  maturityAge: number,
  maxAge: number,
  mateCooldown: number,
  eatFlora: boolean,
  preySpecies: SpeciesDef['preySpecies'],
  diet: SpeciesDef['diet'],
): SpeciesDef {
  return {
    id,
    role,
    domain,
    baseCapacity,
    initialCount,
    birthRate,
    deathRate: 0.035,
    eatRate,
    speed: spd(id),
    sensoryRadius,
    hungerRate: SPECIES_LIFE_HISTORY[id].basalHungerRatePerSec,
    maturityAge,
    maxAge: SPECIES_LIFE_HISTORY[id].typicalLifespanDays * SECONDS_PER_SIM_DAY,
    mateCooldown,
    eatFlora,
    preySpecies,
    diet,
    habitat: { forest: 0, water: domain === 'aerial' ? 0.75 : 0.95, flower: 0, dirt: domain === 'amphibious' || domain === 'aerial' ? 0.2 : 0 },
  };
}

export const MARINE_SPECIES_DEFS: Record<MarineSpeciesId, SpeciesDef> = {
  clownfish: def('clownfish', 'omnivore', 'aquatic', 10, 5, 0.22, 0.4, 6.0, 0.0095, 13, 180, 15, true, [], ['flowers', 'grass']),
  sardine: def('sardine', 'aquatic', 'aquatic', 16, 8, 0.26, 0.42, 7.5, 0.0105, 12, 165, 13, true, [], ['grass']),
  shore_crab: def('shore_crab', 'omnivore', 'amphibious', 9, 4, 0.2, 0.38, 5.5, 0.0088, 14, 190, 16, true, [], ['grass', 'shrubs']),
  moon_jellyfish: def('moon_jellyfish', 'aquatic', 'aquatic', 10, 4, 0.24, 0.36, 5.5, 0.0068, 12, 160, 14, true, [], ['grass']),
  common_octopus: def('common_octopus', 'predator', 'aquatic', 5, 3, 0.14, 0.48, 8.5, 0.009, 18, 200, 22, false, ['shore_crab', 'clownfish', 'sardine'], ['shore_crab', 'clownfish', 'sardine']),
  sea_turtle: def('sea_turtle', 'omnivore', 'amphibious', 5, 3, 0.1, 0.44, 9.5, 0.0066, 24, 340, 28, true, ['moon_jellyfish'], ['moon_jellyfish', 'grass']),
  manta_ray: def('manta_ray', 'aquatic', 'aquatic', 4, 2, 0.08, 0.46, 10.5, 0.0074, 26, 290, 32, true, [], ['grass']),
  sea_otter: def('sea_otter', 'predator', 'amphibious', 5, 3, 0.12, 0.48, 9.0, 0.0096, 20, 230, 24, false, ['shore_crab', 'sardine'], ['shore_crab', 'sardine']),
  dolphin: def('dolphin', 'predator', 'aquatic', 5, 3, 0.1, 0.5, 11.5, 0.008, 24, 265, 28, false, ['sardine', 'common_octopus'], ['sardine', 'common_octopus']),
  shark: def('shark', 'predator', 'aquatic', 4, 2, 0.07, 0.55, 12.5, 0.007, 30, 315, 36, false, ['sardine', 'common_octopus', 'clownfish', 'sea_turtle', 'manta_ray', 'sea_otter', 'dolphin'], ['sardine', 'common_octopus', 'clownfish', 'sea_turtle', 'manta_ray', 'sea_otter', 'dolphin']),
  humpback_whale: def('humpback_whale', 'predator', 'aquatic', 3, 2, 0.065, 0.54, 14.0, 0.0064, 32, 360, 38, true, ['sardine'], ['sardine', 'grass']),
  seagull: def('seagull', 'generalist', 'aerial', 7, 4, 0.16, 0.42, 11.5, 0.0088, 18, 215, 21, true, ['sardine', 'shore_crab'], ['sardine', 'shore_crab', 'grass']),
};

export function computeMarineSpeciesSuitability(
  speciesId: MarineSpeciesId,
  cover: LandCover,
  attrs: AttributeVector,
  marine: MarineWaterState = DEFAULT_MARINE_WATER_STATE,
  floraStands: readonly FloraStand[] = [],
  terrain?: TerrainGrid,
): number {
  const p = MARINE_SPECIES_PROFILES[speciesId];
  const marineFrac =
    terrain && terrain.tiles.length > 0
      ? getTerrainWaterFractions(terrain).marineFrac
      : cover.waterArea * 0.65;
  if (marineFrac <= 0.005) return 0;

  const bio = computeMarineBiogenicMetrics(floraStands, terrain);
  const o2Factor =
    marine.dissolvedOxygenMgL >= p.minOxygenMgL
      ? 1
      : Math.max(0.12, marine.dissolvedOxygenMgL / Math.max(1, p.minOxygenMgL));
  const acidPenalty =
    Math.max(0, 2.75 - marine.carbonateSaturation) * p.calcificationSensitivity * 0.35;
  const plasticPenalty = marine.plasticLoad * p.plasticSensitivity * 0.55;
  const harvestPenalty =
    (marine.acousticDisturbance * 0.65 + attrs.trophicPressure * 0.35) * p.harvestVulnerability * 0.5;
  const tempExcess =
    marine.temperatureC > p.tempMaxC
      ? (marine.temperatureC - p.tempMaxC) * 0.14
      : marine.temperatureC < p.tempMinC
        ? (p.tempMinC - marine.temperatureC) * 0.12
        : 0;

  let biogenicBoost = 1 + attrs.recovery * 0.22;
  if (speciesId === 'clownfish') biogenicBoost *= 0.55 + bio.coralVigor * 0.85;
  else if (speciesId === 'sea_otter') biogenicBoost *= 0.65 + bio.kelpSeagrassVigor * 0.75;
  else if (speciesId === 'moon_jellyfish') {
    biogenicBoost *= 0.85 + marine.nitrateLoad * 0.85 + Math.max(0, 4.5 - marine.dissolvedOxygenMgL) * 0.14;
  }

  const areaScale = Math.min(1.45, marineFrac * 5.2);
  const survival = Math.max(0.1, 1 - acidPenalty - plasticPenalty - harvestPenalty - tempExcess);
  return Math.max(0, areaScale * o2Factor * survival * biogenicBoost * (1 - Math.min(0.9, cover.lavaArea * 2)));
}
