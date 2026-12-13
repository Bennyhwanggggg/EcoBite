/**
 * Researched wild life expectancies, trophic tiers, metabolic hunger/starvation windows,
 * physical 3D collision radii, and human-readable inspector formatting for every EcoBite
 * animal species. The 13 newer land animals are in `landFauna/lifeHistory.ts`.
 *
 * Companion specification: `docs/ecobite-species-lifespan-and-food-chain.md`.
 */

import { LAND_FAUNA_LIFE_HISTORY } from './landFauna/lifeHistory';
import type { AnimalSpeciesId } from './species';

export const SECONDS_PER_SIM_DAY = 86_400;

/** Individual life expectancy variance around species typical wild lifespan (`±15%`). */
export const INDIVIDUAL_LIFESPAN_VARIANCE = 0.15;

/** Hunger threshold (`0..1`) at or above which satiety is depleted (`<= 15%`) and starvation drains health. */
export const STARVATION_HUNGER_THRESHOLD = 0.85;

/** Hunger threshold (`0..1`) separating `Well-fed` (`< 0.45`) from `Hungry` (`0.45..0.85`). */
export const HUNGRY_THRESHOLD = 0.45;

/** Gentle natural health recovery per second when well-fed (`hunger < 0.65`) and unattacked. */
export const HEALTH_RECOVERY_PER_SEC = 0.018;

export type TrophicCategory =
  | 'herbivore'
  | 'filter_feeder'
  | 'omnivore'
  | 'mesopredator'
  | 'apex_predator';

export type SatietyBand = 'Well-fed' | 'Hungry' | 'Starving';

export type SpeciesLifeHistoryProfile = {
  id: AnimalSpeciesId;
  displayName: string;
  scientificName: string;
  trophicCategory: TrophicCategory;
  trophicLabel: string;
  trophicLevel: number;
  /** Researched typical adult life expectancy in the wild (days). */
  typicalLifespanDays: number;
  /** Minimum & maximum typical wild range (days) documented in field ecology. */
  wildLifespanRangeDays: readonly [number, number];
  /** Biological age of maturity in the wild (days). */
  maturityAgeDays: number;
  /** Basal hunger accumulation per second at normal cruise/forage effort. */
  basalHungerRatePerSec: number;
  /** Seconds of severe starvation (`hunger >= 0.85`) to drain full health from `1 -> 0`. */
  starvationWindowSec: number;
  /** Physical 3D body contact radius in simulation units (`1 sim unit = 2.4 render units`). */
  bodyRadiusSim: number;
  /** Physical bite/talon/tentacle/lunge reach from predator center in simulation units (`0` for non-predators). */
  attackRadiusSim: number;
  /** Flight-initiation fraction of `sensoryRadius` when detecting an approaching predator. */
  fleeDetectionFraction: number;
  /** Generous minimum CSS-pixel touch target radius when tapping in the 3D viewport. */
  tapTouchRadiusPx: number;
  /** Generous 3D raycast hit sphere radius in render units. */
  tapHitRadiusRu: number;
};

export const SPECIES_LIFE_HISTORY: Record<AnimalSpeciesId, SpeciesLifeHistoryProfile> = {
  // =========================================================================
  // 11 INLAND TERRESTRIAL, FRESHWATER & AERIAL SPECIES
  // =========================================================================
  rabbit: {
    id: 'rabbit',
    displayName: 'Wild Rabbit',
    scientificName: 'Oryctolagus cuniculus',
    trophicCategory: 'herbivore',
    trophicLabel: 'Herbivore',
    trophicLevel: 2.0,
    typicalLifespanDays: 730, // ~2.0 yr in the wild
    wildLifespanRangeDays: [365, 1095],
    maturityAgeDays: 150,
    basalHungerRatePerSec: 0.0115,
    starvationWindowSec: 28,
    bodyRadiusSim: 0.2,
    attackRadiusSim: 0,
    fleeDetectionFraction: 0.48,
    tapTouchRadiusPx: 34,
    tapHitRadiusRu: 1.05,
  },
  deer: {
    id: 'deer',
    displayName: 'Woodland Deer',
    scientificName: 'Odocoileus virginianus',
    trophicCategory: 'herbivore',
    trophicLabel: 'Herbivore',
    trophicLevel: 2.0,
    typicalLifespanDays: 2373, // ~6.5 yr in the wild
    wildLifespanRangeDays: [1643, 3650],
    maturityAgeDays: 480,
    basalHungerRatePerSec: 0.0095,
    starvationWindowSec: 38,
    bodyRadiusSim: 0.36,
    attackRadiusSim: 0,
    fleeDetectionFraction: 0.45,
    tapTouchRadiusPx: 32,
    tapHitRadiusRu: 1.45,
  },
  fox: {
    id: 'fox',
    displayName: 'Red Fox',
    scientificName: 'Vulpes vulpes',
    trophicCategory: 'mesopredator',
    trophicLabel: 'Carnivore',
    trophicLevel: 3.1,
    typicalLifespanDays: 1460, // ~4.0 yr in the wild
    wildLifespanRangeDays: [1095, 2190],
    maturityAgeDays: 300,
    basalHungerRatePerSec: 0.0085,
    starvationWindowSec: 40,
    bodyRadiusSim: 0.25,
    attackRadiusSim: 0.34,
    fleeDetectionFraction: 0.46,
    tapTouchRadiusPx: 32,
    tapHitRadiusRu: 1.15,
  },
  wolf: {
    id: 'wolf',
    displayName: 'Grey Wolf',
    scientificName: 'Canis lupus',
    trophicCategory: 'apex_predator',
    trophicLabel: 'Apex Predator',
    trophicLevel: 4.0,
    typicalLifespanDays: 2555, // ~7.0 yr in the wild
    wildLifespanRangeDays: [1825, 3285],
    maturityAgeDays: 730,
    basalHungerRatePerSec: 0.0076,
    starvationWindowSec: 48,
    bodyRadiusSim: 0.31,
    attackRadiusSim: 0.42,
    fleeDetectionFraction: 0.5,
    tapTouchRadiusPx: 32,
    tapHitRadiusRu: 1.32,
  },
  bear: {
    id: 'bear',
    displayName: 'Brown Bear',
    scientificName: 'Ursus arctos',
    trophicCategory: 'omnivore',
    trophicLabel: 'Apex Omnivore',
    trophicLevel: 3.2,
    typicalLifespanDays: 8030, // ~22.0 yr in the wild
    wildLifespanRangeDays: [6570, 9490],
    maturityAgeDays: 1640,
    basalHungerRatePerSec: 0.0072,
    starvationWindowSec: 56,
    bodyRadiusSim: 0.42,
    attackRadiusSim: 0.54,
    fleeDetectionFraction: 0.5,
    tapTouchRadiusPx: 34,
    tapHitRadiusRu: 1.65,
  },
  fish: {
    id: 'fish',
    displayName: 'Pond Fish',
    scientificName: 'Lepomis gibbosus',
    trophicCategory: 'herbivore',
    trophicLabel: 'Freshwater Grazer',
    trophicLevel: 2.1,
    typicalLifespanDays: 1643, // ~4.5 yr in the wild
    wildLifespanRangeDays: [1095, 2190],
    maturityAgeDays: 365,
    basalHungerRatePerSec: 0.01,
    starvationWindowSec: 30,
    bodyRadiusSim: 0.18,
    attackRadiusSim: 0,
    fleeDetectionFraction: 0.45,
    tapTouchRadiusPx: 34,
    tapHitRadiusRu: 1.05,
  },
  frog: {
    id: 'frog',
    displayName: 'Pond Frog',
    scientificName: 'Rana temporaria',
    trophicCategory: 'omnivore',
    trophicLabel: 'Wetland Forager',
    trophicLevel: 2.3,
    typicalLifespanDays: 1460, // ~4.0 yr in the wild
    wildLifespanRangeDays: [1095, 2190],
    maturityAgeDays: 365,
    basalHungerRatePerSec: 0.0098,
    starvationWindowSec: 30,
    bodyRadiusSim: 0.16,
    attackRadiusSim: 0,
    fleeDetectionFraction: 0.46,
    tapTouchRadiusPx: 36,
    tapHitRadiusRu: 1.05,
  },
  turtle: {
    id: 'turtle',
    displayName: 'Pond Slider Turtle',
    scientificName: 'Trachemys scripta',
    trophicCategory: 'herbivore',
    trophicLabel: 'Herbivore',
    trophicLevel: 2.1,
    typicalLifespanDays: 9125, // ~25.0 yr in the wild
    wildLifespanRangeDays: [7300, 10950],
    maturityAgeDays: 1825,
    basalHungerRatePerSec: 0.0065,
    starvationWindowSec: 60,
    bodyRadiusSim: 0.23,
    attackRadiusSim: 0,
    fleeDetectionFraction: 0.42,
    tapTouchRadiusPx: 33,
    tapHitRadiusRu: 1.12,
  },
  crocodile: {
    id: 'crocodile',
    displayName: 'Freshwater Crocodile',
    scientificName: 'Crocodylus niloticus',
    trophicCategory: 'apex_predator',
    trophicLabel: 'Apex Predator',
    trophicLevel: 4.1,
    typicalLifespanDays: 16425, // ~45.0 yr in the wild
    wildLifespanRangeDays: [12775, 21900],
    maturityAgeDays: 3650,
    basalHungerRatePerSec: 0.0062,
    starvationWindowSec: 68,
    bodyRadiusSim: 0.38,
    attackRadiusSim: 0.5,
    fleeDetectionFraction: 0.4,
    tapTouchRadiusPx: 34,
    tapHitRadiusRu: 1.55,
  },
  bird: {
    id: 'bird',
    displayName: 'Woodland Songbird',
    scientificName: 'Turdus philomelos',
    trophicCategory: 'omnivore',
    trophicLabel: 'Omnivore',
    trophicLevel: 2.2,
    typicalLifespanDays: 913, // ~2.5 yr in the wild
    wildLifespanRangeDays: [730, 1460],
    maturityAgeDays: 300,
    basalHungerRatePerSec: 0.011,
    starvationWindowSec: 26,
    bodyRadiusSim: 0.19,
    attackRadiusSim: 0,
    fleeDetectionFraction: 0.48,
    tapTouchRadiusPx: 36,
    tapHitRadiusRu: 1.12,
  },
  falcon: {
    id: 'falcon',
    displayName: 'Peregrine Falcon',
    scientificName: 'Falco peregrinus',
    trophicCategory: 'apex_predator',
    trophicLabel: 'Apex Predator',
    trophicLevel: 4.0,
    typicalLifespanDays: 3650, // ~10.0 yr in the wild
    wildLifespanRangeDays: [2920, 4745],
    maturityAgeDays: 730,
    basalHungerRatePerSec: 0.0082,
    starvationWindowSec: 38,
    bodyRadiusSim: 0.27,
    attackRadiusSim: 0.38,
    fleeDetectionFraction: 0.5,
    tapTouchRadiusPx: 34,
    tapHitRadiusRu: 1.28,
  },

  // =========================================================================
  // 12 STRICTLY MARINE & COASTAL SPECIES
  // =========================================================================
  clownfish: {
    id: 'clownfish',
    displayName: 'Ocellaris Clownfish',
    scientificName: 'Amphiprion ocellaris',
    trophicCategory: 'omnivore',
    trophicLabel: 'Reef Omnivore',
    trophicLevel: 2.2,
    typicalLifespanDays: 2920, // ~8.0 yr in wild reef anemones/corals
    wildLifespanRangeDays: [2190, 3650],
    maturityAgeDays: 548,
    basalHungerRatePerSec: 0.0095,
    starvationWindowSec: 30,
    bodyRadiusSim: 0.15,
    attackRadiusSim: 0,
    fleeDetectionFraction: 0.45,
    tapTouchRadiusPx: 36,
    tapHitRadiusRu: 1.0,
  },
  sardine: {
    id: 'sardine',
    displayName: 'Pacific Sardine',
    scientificName: 'Sardinops sagax',
    trophicCategory: 'filter_feeder',
    trophicLabel: 'Filter-Feeder',
    trophicLevel: 2.1,
    typicalLifespanDays: 1825, // ~5.0 yr in the wild
    wildLifespanRangeDays: [1095, 2555],
    maturityAgeDays: 365,
    basalHungerRatePerSec: 0.0105,
    starvationWindowSec: 28,
    bodyRadiusSim: 0.18,
    attackRadiusSim: 0,
    fleeDetectionFraction: 0.46,
    tapTouchRadiusPx: 36,
    tapHitRadiusRu: 1.08,
  },
  shore_crab: {
    id: 'shore_crab',
    displayName: 'Shore Crab',
    scientificName: 'Carcinus maenas',
    trophicCategory: 'omnivore',
    trophicLabel: 'Benthic Omnivore',
    trophicLevel: 2.2,
    typicalLifespanDays: 1460, // ~4.0 yr in the wild
    wildLifespanRangeDays: [1095, 1825],
    maturityAgeDays: 365,
    basalHungerRatePerSec: 0.0088,
    starvationWindowSec: 36,
    bodyRadiusSim: 0.14,
    attackRadiusSim: 0,
    fleeDetectionFraction: 0.44,
    tapTouchRadiusPx: 36,
    tapHitRadiusRu: 1.0,
  },
  moon_jellyfish: {
    id: 'moon_jellyfish',
    displayName: 'Moon Jellyfish',
    scientificName: 'Aurelia aurita',
    trophicCategory: 'filter_feeder',
    trophicLabel: 'Filter-Feeder',
    trophicLevel: 2.2,
    typicalLifespanDays: 365, // ~12 mo medusa stage in the wild
    wildLifespanRangeDays: [240, 430],
    maturityAgeDays: 90,
    basalHungerRatePerSec: 0.0068,
    starvationWindowSec: 44,
    bodyRadiusSim: 0.19,
    attackRadiusSim: 0,
    fleeDetectionFraction: 0.35,
    tapTouchRadiusPx: 34,
    tapHitRadiusRu: 1.08,
  },
  common_octopus: {
    id: 'common_octopus',
    displayName: 'Common Octopus',
    scientificName: 'Octopus vulgaris',
    trophicCategory: 'mesopredator',
    trophicLabel: 'Carnivore',
    trophicLevel: 3.3,
    typicalLifespanDays: 548, // ~1.5 yr semelparous coleoid lifespan
    wildLifespanRangeDays: [365, 730],
    maturityAgeDays: 270,
    basalHungerRatePerSec: 0.009,
    starvationWindowSec: 36,
    bodyRadiusSim: 0.22,
    attackRadiusSim: 0.34,
    fleeDetectionFraction: 0.45,
    tapTouchRadiusPx: 33,
    tapHitRadiusRu: 1.15,
  },
  sea_turtle: {
    id: 'sea_turtle',
    displayName: 'Green Sea Turtle',
    scientificName: 'Chelonia mydas',
    trophicCategory: 'omnivore',
    trophicLabel: 'Marine Omnivore',
    trophicLevel: 2.3,
    typicalLifespanDays: 21900, // ~60.0 yr in the wild
    wildLifespanRangeDays: [18250, 27375],
    maturityAgeDays: 7300,
    basalHungerRatePerSec: 0.0066,
    starvationWindowSec: 62,
    bodyRadiusSim: 0.29,
    attackRadiusSim: 0.36,
    fleeDetectionFraction: 0.44,
    tapTouchRadiusPx: 33,
    tapHitRadiusRu: 1.32,
  },
  manta_ray: {
    id: 'manta_ray',
    displayName: 'Reef Manta Ray',
    scientificName: 'Mobula alfredi',
    trophicCategory: 'filter_feeder',
    trophicLabel: 'Filter-Feeder',
    trophicLevel: 2.3,
    typicalLifespanDays: 14600, // ~40.0 yr in the wild
    wildLifespanRangeDays: [12775, 16425],
    maturityAgeDays: 3285,
    basalHungerRatePerSec: 0.0074,
    starvationWindowSec: 50,
    bodyRadiusSim: 0.4,
    attackRadiusSim: 0,
    fleeDetectionFraction: 0.45,
    tapTouchRadiusPx: 34,
    tapHitRadiusRu: 1.62,
  },
  sea_otter: {
    id: 'sea_otter',
    displayName: 'Sea Otter',
    scientificName: 'Enhydra lutris',
    trophicCategory: 'mesopredator',
    trophicLabel: 'Carnivore',
    trophicLevel: 3.2,
    typicalLifespanDays: 5110, // ~14.0 yr in the wild
    wildLifespanRangeDays: [3650, 6570],
    maturityAgeDays: 1278,
    basalHungerRatePerSec: 0.0096,
    starvationWindowSec: 34,
    bodyRadiusSim: 0.24,
    attackRadiusSim: 0.33,
    fleeDetectionFraction: 0.46,
    tapTouchRadiusPx: 33,
    tapHitRadiusRu: 1.18,
  },
  dolphin: {
    id: 'dolphin',
    displayName: 'Bottlenose Dolphin',
    scientificName: 'Tursiops truncatus',
    trophicCategory: 'mesopredator',
    trophicLabel: 'Carnivore',
    trophicLevel: 3.8,
    typicalLifespanDays: 13870, // ~38.0 yr in the wild
    wildLifespanRangeDays: [10950, 18250],
    maturityAgeDays: 2920,
    basalHungerRatePerSec: 0.008,
    starvationWindowSec: 46,
    bodyRadiusSim: 0.35,
    attackRadiusSim: 0.46,
    fleeDetectionFraction: 0.46,
    tapTouchRadiusPx: 34,
    tapHitRadiusRu: 1.48,
  },
  shark: {
    id: 'shark',
    displayName: 'Reef Requiem Shark',
    scientificName: 'Carcharhinus amblyrhynchos',
    trophicCategory: 'apex_predator',
    trophicLabel: 'Apex Predator',
    trophicLevel: 4.3,
    typicalLifespanDays: 9125, // ~25.0 yr in the wild
    wildLifespanRangeDays: [7300, 11680],
    maturityAgeDays: 2555,
    basalHungerRatePerSec: 0.007,
    starvationWindowSec: 54,
    bodyRadiusSim: 0.42,
    attackRadiusSim: 0.54,
    fleeDetectionFraction: 0.5,
    tapTouchRadiusPx: 34,
    tapHitRadiusRu: 1.65,
  },
  humpback_whale: {
    id: 'humpback_whale',
    displayName: 'Humpback Whale',
    scientificName: 'Megaptera novaeangliae',
    trophicCategory: 'filter_feeder',
    trophicLabel: 'Baleen Filter-Feeder',
    trophicLevel: 3.2,
    typicalLifespanDays: 23725, // ~65.0 yr in the wild
    wildLifespanRangeDays: [18250, 29200],
    maturityAgeDays: 2555,
    basalHungerRatePerSec: 0.0064,
    starvationWindowSec: 66,
    bodyRadiusSim: 0.62,
    attackRadiusSim: 0.78,
    fleeDetectionFraction: 0.5,
    tapTouchRadiusPx: 38,
    tapHitRadiusRu: 2.35,
  },
  seagull: {
    id: 'seagull',
    displayName: 'Coastal Gull',
    scientificName: 'Larus occidentalis',
    trophicCategory: 'omnivore',
    trophicLabel: 'Coastal Omnivore',
    trophicLevel: 3.1,
    typicalLifespanDays: 4380, // ~12.0 yr in the wild
    wildLifespanRangeDays: [3650, 5475],
    maturityAgeDays: 1095,
    basalHungerRatePerSec: 0.0088,
    starvationWindowSec: 36,
    bodyRadiusSim: 0.23,
    attackRadiusSim: 0.32,
    fleeDetectionFraction: 0.48,
    tapTouchRadiusPx: 35,
    tapHitRadiusRu: 1.18,
  },
  ...LAND_FAUNA_LIFE_HISTORY,
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

export function hashEntityUnitFloat(id: string, salt = 0): number {
  let h = (2166136261 ^ Math.imul(salt, 374761393)) >>> 0;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) / 4294967296;
}

export function getSpeciesLifeHistory(speciesId: AnimalSpeciesId): SpeciesLifeHistoryProfile {
  return SPECIES_LIFE_HISTORY[speciesId] ?? SPECIES_LIFE_HISTORY.deer;
}

/**
 * Compute deterministic per-individual wild life expectancy in days (`±15%` around species typical).
 */
export function computeIndividualLifeExpectancyDays(
  speciesId: AnimalSpeciesId,
  idOrUnitRoll: string | number,
): number {
  const profile = getSpeciesLifeHistory(speciesId);
  const u =
    typeof idOrUnitRoll === 'number' && Number.isFinite(idOrUnitRoll)
      ? clamp01(idOrUnitRoll)
      : hashEntityUnitFloat(String(idOrUnitRoll), 17);
  const factor = 1 + (u * 2 - 1) * INDIVIDUAL_LIFESPAN_VARIANCE;
  return Math.max(30, Math.round(profile.typicalLifespanDays * factor * 10) / 10);
}

/**
 * Seed a realistic natural wild age (`ageDays`) across a population pyramid for initial/migrated cohorts.
 */
export function computeSeededInitialAgeDays(
  speciesId: AnimalSpeciesId,
  lifeExpectancyDays: number,
  juvenile: boolean,
  idOrUnitRoll: string | number,
): number {
  const profile = getSpeciesLifeHistory(speciesId);
  const u =
    typeof idOrUnitRoll === 'number' && Number.isFinite(idOrUnitRoll)
      ? clamp01(idOrUnitRoll)
      : hashEntityUnitFloat(String(idOrUnitRoll), 53);
  const matCap = Math.min(lifeExpectancyDays * 0.32, profile.maturityAgeDays);
  if (juvenile) {
    return Math.round(matCap * (0.18 + u * 0.72) * 10) / 10;
  }
  const adultMin = Math.min(lifeExpectancyDays * 0.22, matCap * 1.05);
  const adultSpan = Math.max(10, lifeExpectancyDays * 0.74 - adultMin);
  return Math.round((adultMin + u * adultSpan) * 10) / 10;
}

export function getEntityBodyRadiusSim(
  speciesId: AnimalSpeciesId,
  entityScale = 1,
): number {
  const profile = getSpeciesLifeHistory(speciesId);
  const s = clamp(Number.isFinite(entityScale) ? entityScale : 1, 0.5, 1.35);
  return profile.bodyRadiusSim * (0.35 + 0.65 * s);
}

export function getPredatorAttackRadiusSim(
  speciesId: AnimalSpeciesId,
  entityScale = 1,
): number {
  const profile = getSpeciesLifeHistory(speciesId);
  if (profile.attackRadiusSim <= 0) return 0;
  const s = clamp(Number.isFinite(entityScale) ? entityScale : 1, 0.55, 1.35);
  return profile.attackRadiusSim * (0.4 + 0.6 * s);
}

/**
 * Exact physical collision threshold (`predatorAttackRadius + preyBodyRadius`) in simulation units.
 */
export function getPredationContactRadiusSim(
  predatorSpecies: AnimalSpeciesId,
  preySpecies: AnimalSpeciesId,
  predatorScale = 1,
  preyScale = 1,
): number {
  const attackR = getPredatorAttackRadiusSim(predatorSpecies, predatorScale);
  if (attackR <= 0) return 0;
  return attackR + getEntityBodyRadiusSim(preySpecies, preyScale);
}

/**
 * Biologically grounded bite damage (`0..1`) dealt upon a single physical collision strike.
 * Small prey succumb to a lethal strike (`1.0`); large megafauna/ungulates sustain multi-bite injury (`0.55–0.68`).
 */
export function computePredationBiteDamage(
  predatorSpecies: AnimalSpeciesId,
  preySpecies: AnimalSpeciesId,
): number {
  if (predatorSpecies === 'wolf') {
    if (preySpecies === 'deer' || preySpecies === 'ibex') return 0.55;
    if (preySpecies === 'boar') return 0.5;
    if (preySpecies === 'fox' || preySpecies === 'lynx') return 0.68;
    if (preySpecies === 'badger' || preySpecies === 'wolverine') return 0.6;
    return 1.0;
  }
  if (predatorSpecies === 'bear') {
    if (preySpecies === 'deer') return 0.62;
    if (preySpecies === 'boar' || preySpecies === 'ibex') return 0.6;
    return 1.0;
  }
  if (predatorSpecies === 'lynx') {
    if (preySpecies === 'deer') return 0.6;
    if (preySpecies === 'fox') return 0.7;
    return 1.0;
  }
  if (predatorSpecies === 'wolverine') {
    if (preySpecies === 'deer') return 0.4;
    return 1.0;
  }
  if (predatorSpecies === 'stoat' || predatorSpecies === 'badger') {
    if (preySpecies === 'rabbit') return 0.6;
    return 1.0;
  }
  if (predatorSpecies === 'shark') {
    if (
      preySpecies === 'sea_turtle' ||
      preySpecies === 'manta_ray' ||
      preySpecies === 'dolphin'
    ) {
      return 0.56;
    }
    return 1.0;
  }
  return 1.0;
}

export function classifySatietyBand(hunger: number): SatietyBand {
  const h = clamp01(Number.isFinite(hunger) ? hunger : 0);
  if (h >= STARVATION_HUNGER_THRESHOLD) return 'Starving';
  if (h >= HUNGRY_THRESHOLD) return 'Hungry';
  return 'Well-fed';
}

export function computeStarvationHealthLossPerSec(
  speciesId: AnimalSpeciesId,
  hunger: number,
): number {
  const h = clamp01(Number.isFinite(hunger) ? hunger : 0);
  if (h < STARVATION_HUNGER_THRESHOLD) return 0;
  const profile = getSpeciesLifeHistory(speciesId);
  const severity = clamp01(
    (h - STARVATION_HUNGER_THRESHOLD) / Math.max(0.01, 1 - STARVATION_HUNGER_THRESHOLD),
  );
  const baseRate = 1 / Math.max(10, profile.starvationWindowSec);
  return baseRate * (0.55 + 0.9 * severity);
}

/**
 * Format an age in days naturally (`d`, `mo`, or `yr`) for mobile inspector legibility.
 */
export function formatBiologicalDurationDays(
  days: number,
  options?: { approximatePrefix?: boolean },
): string {
  const safeDays = Math.max(0, Number.isFinite(days) ? days : 0);
  const prefix = options?.approximatePrefix ? '~' : '';

  if (safeDays < 60 && !options?.approximatePrefix) {
    return `${prefix}${Math.max(0, Math.round(safeDays))} d`;
  }
  if (safeDays < 500) {
    const months = safeDays / 30.4375;
    const formatted =
      options?.approximatePrefix || months >= 9.95
        ? `${Math.round(months)}`
        : months.toFixed(1).replace(/\.0$/, '');
    return `${prefix}${formatted} mo`;
  }
  const years = safeDays / 365;
  const formatted =
    options?.approximatePrefix
      ? years >= 10 || Math.abs(years - Math.round(years)) < 0.15
        ? `${Math.round(years)}`
        : years.toFixed(1)
      : years >= 20
        ? years.toFixed(1).replace(/\.0$/, '')
        : years.toFixed(1);
  return `${prefix}${formatted} yr`;
}

/**
 * Format combined age + researched wild life expectancy string (e.g. `"Age 3.1 yr · Typical ~10 yr"`).
 */
export function formatCreatureLifespanSummary(
  speciesId: AnimalSpeciesId,
  ageDays: number,
): string {
  const profile = getSpeciesLifeHistory(speciesId);
  const ageLabel = formatBiologicalDurationDays(ageDays, { approximatePrefix: false });
  const typicalLabel = formatBiologicalDurationDays(profile.typicalLifespanDays, {
    approximatePrefix: true,
  });
  return `Age ${ageLabel} · Typical ${typicalLabel}`;
}

/**
 * What the inspect card says an animal is doing: grazing, browsing, eating, hunting,
 * fleeing, resting and so on. `activity` is what the simulation reports for animals on the
 * home patch. Wildlife beyond it has only a movement state, read the same way.
 */
export function describeCreatureBehaviorLabel(
  speciesId: AnimalSpeciesId,
  rawState: string | undefined,
  hunger: number,
  speedMag = 0,
  activity?: string,
): string {
  const profile = getSpeciesLifeHistory(speciesId);
  if (rawState === 'dying' || activity === 'dying') return 'Fading';
  if (rawState === 'flee' || activity === 'fleeing') return 'Fleeing';
  if (
    rawState === 'hunt' ||
    activity === 'stalking' ||
    activity === 'chasing' ||
    activity === 'pouncing'
  ) {
    return 'Hunting';
  }
  if (activity === 'grazing') return 'Grazing';
  if (activity === 'browsing') return 'Browsing';
  if (activity === 'drinking') return 'Drinking';
  if (activity === 'feeding' || activity === 'eating') return 'Eating';
  if (rawState === 'eat') {
    return profile.attackRadiusSim > 0 && profile.trophicCategory !== 'omnivore'
      ? 'Eating'
      : 'Grazing';
  }
  if (hunger >= STARVATION_HUNGER_THRESHOLD) return 'Starving';
  if (activity ? activity === 'foraging' : rawState === 'forage') return 'Looking for food';
  if (rawState === 'mate' || activity === 'courting') return 'Courting';
  if (rawState === 'idle' || activity === 'resting' || speedMag < 0.003) return 'Resting';
  if (rawState === 'fly') return 'Gliding';
  if (rawState === 'swim') return 'Swimming';
  return 'Roaming';
}
