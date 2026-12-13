/**
 * Pure Insights & HUD view-model derived strictly from the world simulation's
 * `InsightsSnapshot`.
 *
 * Invariants:
 * - World simulation is the SINGLE source of truth for species counts, total
 *   wildlife count, and land-cover percentages.
 * - Counts use `Math.round` ONLY as float-to-integer safety (`toExactCount`).
 * - Never invents fake fallback numbers when `snapshot` is null or when the
 *   world sends a subset of the 14-species roster before full sim integration.
 * - Flora biomass stocks (`grass`, `shrubs`, `trees`, `flowers`) are kept
 *   separate from animal wildlife counts so plant stocks never inflate totals.
 */

import type {
  BotanicalGroupSummary,
  BotanicalTelemetry,
  DayCycleTelemetry,
  GameSessionSnapshot,
  HypoxiaRiskLevel,
  InsightCallout,
  InsightsSnapshot,
  LandCover,
  MarineTelemetry,
  PondTelemetry,
  PopulationStock,
  TimeSeriesLandSample,
  TimeSeriesSample,
} from '../bridge/messages';
import { habitatColor, speciesColor, terrainColor } from '../theme';
import { mergeCallouts } from './callouts';

export type HabitatDomainId = 'land' | 'water' | 'amphibious' | 'sky';

export type WildlifeSpeciesId =
  | 'rabbit'
  | 'deer'
  | 'fox'
  | 'wolf'
  | 'bear'
  | 'fish'
  | 'clownfish'
  | 'sardine'
  | 'moon_jellyfish'
  | 'common_octopus'
  | 'manta_ray'
  | 'dolphin'
  | 'shark'
  | 'humpback_whale'
  | 'turtle'
  | 'crocodile'
  | 'frog'
  | 'shore_crab'
  | 'sea_turtle'
  | 'sea_otter'
  | 'bird'
  | 'falcon'
  | 'seagull';

export type SpeciesMeta = {
  id: WildlifeSpeciesId;
  label: string;
  domain: HabitatDomainId;
  role: string;
  color: string;
  dash?: string;
};

export const HABITAT_DOMAINS: {
  id: HabitatDomainId;
  label: string;
  subtitle: string;
  accent: string;
}[] = [
  {
    id: 'land',
    label: 'Land',
    subtitle: 'Forest, meadow & mountain fauna',
    accent: habitatColor.land,
  },
  {
    id: 'water',
    label: 'Water',
    subtitle: 'Freshwater lake & pelagic life',
    accent: habitatColor.water,
  },
  {
    id: 'amphibious',
    label: 'Amphibious',
    subtitle: 'Shoreline & wetland bridge species',
    accent: habitatColor.amphibious,
  },
  {
    id: 'sky',
    label: 'Sky',
    subtitle: 'Canopy & coastal avian species',
    accent: habitatColor.sky,
  },
];

/** Canonical 23-species roster (11 inland/freshwater + 12 coastal/marine) across Land, Water, Amphibious, and Sky. */
export const WILDLIFE_ROSTER: readonly SpeciesMeta[] = [
  // Land (5)
  { id: 'rabbit', label: 'Rabbit', domain: 'land', role: 'Herbivore', color: speciesColor.rabbit },
  { id: 'deer', label: 'Deer', domain: 'land', role: 'Herbivore', color: speciesColor.deer, dash: '6 3' },
  { id: 'fox', label: 'Fox', domain: 'land', role: 'Mesopredator', color: speciesColor.fox },
  { id: 'wolf', label: 'Wolf', domain: 'land', role: 'Apex predator', color: speciesColor.wolf, dash: '4 3' },
  { id: 'bear', label: 'Bear', domain: 'land', role: 'Omnivore', color: speciesColor.bear },

  // Water (9: 1 freshwater + 8 marine)
  { id: 'fish', label: 'Pond Fish', domain: 'water', role: 'Freshwater forage', color: speciesColor.fish },
  { id: 'clownfish', label: 'Clownfish', domain: 'water', role: 'Reef damselfish', color: speciesColor.clownfish },
  { id: 'sardine', label: 'Sardine', domain: 'water', role: 'Marine forage school', color: speciesColor.sardine, dash: '5 2' },
  { id: 'moon_jellyfish', label: 'Moon Jellyfish', domain: 'water', role: 'Planktivore', color: speciesColor.moon_jellyfish, dash: '2 3' },
  { id: 'common_octopus', label: 'Reef Octopus', domain: 'water', role: 'Benthic predator', color: speciesColor.common_octopus },
  { id: 'manta_ray', label: 'Manta Ray', domain: 'water', role: 'Reef filter feeder', color: speciesColor.manta_ray, dash: '6 2' },
  { id: 'dolphin', label: 'Dolphin', domain: 'water', role: 'Marine predator', color: speciesColor.dolphin, dash: '6 3' },
  { id: 'shark', label: 'Shark', domain: 'water', role: 'Apex marine', color: speciesColor.shark, dash: '3 3' },
  { id: 'humpback_whale', label: 'Humpback Whale', domain: 'water', role: 'Pelagic baleen', color: speciesColor.humpback_whale },

  // Amphibious (6: 3 freshwater + 3 coastal/marine)
  { id: 'turtle', label: 'Pond Turtle', domain: 'amphibious', role: 'Wetland grazer', color: speciesColor.turtle },
  { id: 'crocodile', label: 'Crocodile', domain: 'amphibious', role: 'Riparian predator', color: speciesColor.crocodile, dash: '6 3' },
  { id: 'frog', label: 'Frog', domain: 'amphibious', role: 'Wetland indicator', color: speciesColor.frog, dash: '3 3' },
  { id: 'shore_crab', label: 'Shore Crab', domain: 'amphibious', role: 'Intertidal scavenger', color: speciesColor.shore_crab },
  { id: 'sea_turtle', label: 'Sea Turtle', domain: 'amphibious', role: 'Seagrass / reef', color: speciesColor.sea_turtle, dash: '5 3' },
  { id: 'sea_otter', label: 'Sea Otter', domain: 'amphibious', role: 'Kelp keystone', color: speciesColor.sea_otter, dash: '4 2' },

  // Sky (3)
  { id: 'bird', label: 'Songbird', domain: 'sky', role: 'Pollinator / seed', color: speciesColor.bird },
  { id: 'falcon', label: 'Falcon', domain: 'sky', role: 'Aerial raptor', color: speciesColor.falcon, dash: '6 3' },
  { id: 'seagull', label: 'Seagull', domain: 'sky', role: 'Coastal seabird', color: speciesColor.seagull, dash: '3 3' },
] as const;

export const FLORA_SPECIES_IDS = new Set(['grass', 'shrubs', 'trees', 'flowers']);

const ROSTER_BY_ID = new Map<string, SpeciesMeta>(
  WILDLIFE_ROSTER.map((item) => [item.id, item]),
);

/**
 * Convert a raw world population count to an exact non-negative integer.
 * Uses `Math.round` strictly as floating-point safety; never fabricates values.
 */
export function toExactCount(raw: number | undefined | null): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.round(raw));
}

export type SpeciesCountEntry = {
  id: string;
  label: string;
  domain: HabitatDomainId;
  role: string;
  color: string;
  dash?: string;
  /** Exact integer count from world snapshot (0 if unreported). */
  count: number;
  /** True when the world simulation explicitly included this species in `populations`. */
  reportedByWorld: boolean;
};

export type DomainPopulationGroup = {
  id: HabitatDomainId;
  label: string;
  subtitle: string;
  accent: string;
  totalCount: number;
  reportedSpeciesCount: number;
  species: SpeciesCountEntry[];
};

export type FloraStockEntry = {
  id: string;
  label: string;
  count: number;
};

export type TerrainChannelId =
  | 'forest'
  | 'meadow'
  | 'water'
  | 'mountain'
  | 'dirt'
  | 'lava';

export type TerrainMetric = {
  id: TerrainChannelId;
  label: string;
  /** Raw 0..1 fraction from world snapshot. */
  fraction: number;
  /** Rounded 0..100 integer percentage for display. */
  percent: number;
  color: string;
  dash?: string;
  reportedByWorld: boolean;
};

export type EcosystemHealthBadge = {
  score: number;
  status: 'Thriving' | 'Balanced' | 'Stressed';
  season: 'Spring' | 'Summer' | 'Autumn' | 'Winter';
  day: number;
};

export type BotanicalViewModel = {
  reported: boolean;
  totalStands: number;
  activeSpeciesCount: number;
  catalogSpeciesTotal: number;
  meanHealthPercent: number;
  floweringCount: number;
  fruitingCount: number;
  groups: BotanicalGroupSummary[];
};

export type PondViewModel = {
  reported: boolean;
  dissolvedOxygen: number;
  dissolvedOxygenPercent: number;
  floatingCover: number;
  floatingCoverPercent: number;
  underwaterLight: number;
  underwaterLightPercent: number;
  submergedBiomassPercent: number;
  hypoxiaRisk: HypoxiaRiskLevel;
  statusLabel: 'Oxygenated' | 'Low O₂ Watch' | 'Hypoxia Risk';
};

export type MarineViewModel = {
  reported: boolean;
  temperatureC: number;
  pH: number;
  dissolvedOxygenMgL: number;
  salinityPsu: number;
  carbonateSaturation: number;
  nitratePercent: number;
  turbidityPercent: number;
  plasticPercent: number;
  acousticPercent: number;
  bleachingPercent: number;
  hypoxiaRisk: HypoxiaRiskLevel;
  statusLabel: 'Vibrant Reef' | 'Bleaching Watch' | 'Ocean Stress';
};

export type InsightsViewModel = {
  hasWorldData: boolean;
  simTime: number;
  dayCycle: DayCycleTelemetry | null;
  totalWildlife: number;
  activeSpeciesCount: number;
  reportedWildlifeSpeciesCount: number;
  domains: DomainPopulationGroup[];
  flora: FloraStockEntry[];
  botanical: BotanicalViewModel;
  pond: PondViewModel;
  marine: MarineViewModel;
  terrain: TerrainMetric[];
  health: EcosystemHealthBadge;
  timeSeries: TimeSeriesSample[];
  callouts: InsightCallout[];
};

function capitalizeSpecies(id: string): string {
  return id.charAt(0).toUpperCase() + id.slice(1).replace(/[-_]/g, ' ');
}

export function extractTerrainMetrics(land: LandCover | null | undefined): TerrainMetric[] {
  if (!land) {
    return [
      { id: 'forest', label: 'Forest', fraction: 0, percent: 0, color: terrainColor.forest, reportedByWorld: false },
      { id: 'meadow', label: 'Meadow / Grass', fraction: 0, percent: 0, color: terrainColor.meadow, dash: '6 3', reportedByWorld: false },
      { id: 'water', label: 'Water', fraction: 0, percent: 0, color: terrainColor.water, dash: '4 3', reportedByWorld: false },
      { id: 'mountain', label: 'Mountain', fraction: 0, percent: 0, color: terrainColor.mountain, dash: '8 3', reportedByWorld: false },
      { id: 'dirt', label: 'Dirt', fraction: 0, percent: 0, color: terrainColor.dirt, dash: '3 3', reportedByWorld: false },
      { id: 'lava', label: 'Lava', fraction: 0, percent: 0, color: terrainColor.lava, dash: '2 3', reportedByWorld: false },
    ];
  }

  const forestRaw = Number.isFinite(land.forestArea) ? land.forestArea : (land.treeArea ?? 0);
  const meadowSource = land.meadowArea ?? land.grassArea ?? land.flowerArea;
  const meadowRaw = typeof meadowSource === 'number' && Number.isFinite(meadowSource) ? meadowSource : 0;
  const waterRaw = Number.isFinite(land.waterArea) ? land.waterArea : 0;
  const mountainSource = land.mountainArea ?? land.rockArea;
  const hasMountain = typeof mountainSource === 'number' && Number.isFinite(mountainSource);
  const mountainRaw = hasMountain ? mountainSource : 0;
  const dirtRaw = Number.isFinite(land.dirtArea) ? land.dirtArea : 0;
  const lavaRaw = Number.isFinite(land.lavaArea) ? land.lavaArea : 0;

  const clamp = (n: number) => Math.max(0, Math.min(1, n));
  const pct = (n: number) => Math.round(clamp(n) * 100);

  return [
    {
      id: 'forest',
      label: 'Forest',
      fraction: clamp(forestRaw),
      percent: pct(forestRaw),
      color: terrainColor.forest,
      reportedByWorld: true,
    },
    {
      id: 'meadow',
      label: 'Meadow / Grass',
      fraction: clamp(meadowRaw),
      percent: pct(meadowRaw),
      color: terrainColor.meadow,
      dash: '6 3',
      reportedByWorld: typeof meadowSource === 'number',
    },
    {
      id: 'water',
      label: 'Water',
      fraction: clamp(waterRaw),
      percent: pct(waterRaw),
      color: terrainColor.water,
      dash: '4 3',
      reportedByWorld: true,
    },
    {
      id: 'mountain',
      label: 'Mountain',
      fraction: clamp(mountainRaw),
      percent: pct(mountainRaw),
      color: terrainColor.mountain,
      dash: '8 3',
      reportedByWorld: hasMountain,
    },
    {
      id: 'dirt',
      label: 'Dirt',
      fraction: clamp(dirtRaw),
      percent: pct(dirtRaw),
      color: terrainColor.dirt,
      dash: '3 3',
      reportedByWorld: true,
    },
    {
      id: 'lava',
      label: 'Lava',
      fraction: clamp(lavaRaw),
      percent: pct(lavaRaw),
      color: terrainColor.lava,
      dash: '2 3',
      reportedByWorld: true,
    },
  ];
}

export function extractTimeSeriesLandPercent(
  sample: TimeSeriesLandSample,
  channel: TerrainChannelId,
): number {
  const pick = (): number => {
    switch (channel) {
      case 'forest':
        return sample.forestArea ?? sample.treeArea ?? 0;
      case 'meadow':
        return sample.meadowArea ?? sample.grassArea ?? sample.flowerArea ?? 0;
      case 'water':
        return sample.waterArea ?? 0;
      case 'mountain':
        return sample.mountainArea ?? sample.rockArea ?? 0;
      case 'dirt':
        return sample.dirtArea ?? 0;
      case 'lava':
        return sample.lavaArea ?? 0;
    }
  };
  const v = pick();
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v * 100)) : 0;
}

/**
 * Seconds of world time in one day. World time advances at real-time speed,
 * including the time the app was closed, so this is one real day. The world's
 * own creature ages use the same length (`SECONDS_PER_SIM_DAY`).
 */
export const SECONDS_PER_WORLD_DAY = 86_400;

/** How many days the Insights season label stays on one season. */
const DAYS_PER_SEASON = 15;

/**
 * `day` is the number of whole real days since this game instance started: a
 * fresh world is on day 0 and a day-old world on day 1.
 */
export function computeSeasonAndDay(simTime: number): {
  season: 'Spring' | 'Summer' | 'Autumn' | 'Winter';
  day: number;
} {
  const safeTime = Number.isFinite(simTime) && simTime >= 0 ? simTime : 0;
  const day = Math.floor(safeTime / SECONDS_PER_WORLD_DAY);
  const seasons: ('Spring' | 'Summer' | 'Autumn' | 'Winter')[] = [
    'Spring',
    'Summer',
    'Autumn',
    'Winter',
  ];
  const seasonIdx = Math.floor(day / DAYS_PER_SEASON) % seasons.length;
  return { season: seasons[seasonIdx]!, day };
}

export function computeEcosystemHealth(
  land: LandCover | null | undefined,
  totalWildlife: number,
  activeSpeciesCount: number,
): { score: number; status: 'Thriving' | 'Balanced' | 'Stressed' } {
  if (!land) {
    return { score: 0, status: 'Balanced' };
  }
  const greenCover =
    (land.forestArea ?? 0) +
    (land.meadowArea ?? land.grassArea ?? land.flowerArea ?? 0) +
    (land.waterArea ?? 0) * 0.8;
  const stressPenalty = (land.lavaArea ?? 0) * 1.45 + (land.dirtArea ?? 0) * 0.35;
  const wildlifeFactor = Math.min(1, totalWildlife / 45) * 0.3 + Math.min(1, activeSpeciesCount / 8) * 0.15;
  const raw = (greenCover * 0.65 + wildlifeFactor - stressPenalty * 0.45) * 100;
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  const status: 'Thriving' | 'Balanced' | 'Stressed' =
    score >= 68 ? 'Thriving' : score >= 40 ? 'Balanced' : 'Stressed';
  return { score, status };
}

const CATALOG_FLORA_TOTAL = 49;

function clampUnit(n: number | undefined | null): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

export function extractBotanicalViewModel(
  raw: BotanicalTelemetry | null | undefined,
): BotanicalViewModel {
  if (!raw) {
    return {
      reported: false,
      totalStands: 0,
      activeSpeciesCount: 0,
      catalogSpeciesTotal: CATALOG_FLORA_TOTAL,
      meanHealthPercent: 0,
      floweringCount: 0,
      fruitingCount: 0,
      groups: [],
    };
  }

  return {
    reported: true,
    totalStands: toExactCount(raw.totalStands),
    activeSpeciesCount: toExactCount(raw.activeSpeciesCount),
    catalogSpeciesTotal:
      typeof raw.catalogSpeciesTotal === 'number' && raw.catalogSpeciesTotal > 0
        ? toExactCount(raw.catalogSpeciesTotal)
        : CATALOG_FLORA_TOTAL,
    meanHealthPercent: Math.round(clampUnit(raw.meanHealth ?? 1) * 100),
    floweringCount: toExactCount(raw.floweringCount),
    fruitingCount: toExactCount(raw.fruitingCount),
    groups: (raw.groups ?? []).map((g) => ({
      id: g.id,
      label: g.label,
      standCount: toExactCount(g.standCount),
      speciesCount: toExactCount(g.speciesCount),
      catalogCount: typeof g.catalogCount === 'number' ? toExactCount(g.catalogCount) : undefined,
    })),
  };
}

export function extractPondViewModel(raw: PondTelemetry | null | undefined): PondViewModel {
  if (!raw) {
    return {
      reported: false,
      dissolvedOxygen: 0,
      dissolvedOxygenPercent: 0,
      floatingCover: 0,
      floatingCoverPercent: 0,
      underwaterLight: 0,
      underwaterLightPercent: 0,
      submergedBiomassPercent: 0,
      hypoxiaRisk: 'none',
      statusLabel: 'Oxygenated',
    };
  }

  const dissolvedOxygen = clampUnit(raw.dissolvedOxygen);
  const floatingCover = clampUnit(raw.floatingCover);
  const underwaterLight = clampUnit(raw.underwaterLight);
  const submergedBiomass = clampUnit(raw.submergedBiomass);

  const hypoxiaRisk: HypoxiaRiskLevel =
    raw.hypoxiaRisk ??
    (dissolvedOxygen < 0.3
      ? 'severe'
      : dissolvedOxygen < 0.45
        ? 'moderate'
        : 'none');

  const statusLabel: PondViewModel['statusLabel'] =
    hypoxiaRisk === 'severe'
      ? 'Hypoxia Risk'
      : hypoxiaRisk === 'moderate'
        ? 'Low O₂ Watch'
        : 'Oxygenated';

  return {
    reported: true,
    dissolvedOxygen,
    dissolvedOxygenPercent: Math.round(dissolvedOxygen * 100),
    floatingCover,
    floatingCoverPercent: Math.round(floatingCover * 100),
    underwaterLight,
    underwaterLightPercent: Math.round(underwaterLight * 100),
    submergedBiomassPercent: Math.round(submergedBiomass * 100),
    hypoxiaRisk,
    statusLabel,
  };
}

export function extractMarineViewModel(raw: MarineTelemetry | null | undefined): MarineViewModel {
  if (!raw) {
    return {
      reported: false,
      temperatureC: 20.6,
      pH: 8.12,
      dissolvedOxygenMgL: 7.6,
      salinityPsu: 34.8,
      carbonateSaturation: 3.45,
      nitratePercent: 0,
      turbidityPercent: 0,
      plasticPercent: 0,
      acousticPercent: 0,
      bleachingPercent: 0,
      hypoxiaRisk: 'none',
      statusLabel: 'Vibrant Reef',
    };
  }
  const bleaching = clampUnit(raw.coralBleachingIndex ?? 0);
  const hypoxiaRisk: HypoxiaRiskLevel =
    raw.hypoxiaRisk ??
    (raw.dissolvedOxygenMgL < 2.8
      ? 'severe'
      : raw.dissolvedOxygenMgL < 4.5
        ? 'moderate'
        : 'none');
  const statusLabel: MarineViewModel['statusLabel'] =
    bleaching >= 0.55 || hypoxiaRisk === 'severe'
      ? 'Ocean Stress'
      : bleaching >= 0.2 || hypoxiaRisk === 'moderate' || raw.pH < 7.95
        ? 'Bleaching Watch'
        : 'Vibrant Reef';

  return {
    reported: true,
    temperatureC: Number.isFinite(raw.temperatureC) ? Number(raw.temperatureC.toFixed(1)) : 20.6,
    pH: Number.isFinite(raw.pH) ? Number(raw.pH.toFixed(2)) : 8.12,
    dissolvedOxygenMgL: Number.isFinite(raw.dissolvedOxygenMgL)
      ? Number(raw.dissolvedOxygenMgL.toFixed(1))
      : 7.6,
    salinityPsu: Number.isFinite(raw.salinityPsu) ? Number(raw.salinityPsu.toFixed(1)) : 34.8,
    carbonateSaturation: Number.isFinite(raw.carbonateSaturation)
      ? Number(raw.carbonateSaturation.toFixed(2))
      : 3.45,
    nitratePercent: Math.round(clampUnit(raw.nitrateLoad) * 100),
    turbidityPercent: Math.round(clampUnit(raw.turbidity) * 100),
    plasticPercent: Math.round(clampUnit(raw.plasticLoad) * 100),
    acousticPercent: Math.round(clampUnit(raw.acousticDisturbance) * 100),
    bleachingPercent: Math.round(bleaching * 100),
    hypoxiaRisk,
    statusLabel,
  };
}

/**
 * Build the complete Insights & HUD model from the live `InsightsSnapshot`
 * without altering or inventing world counts.
 */
export function buildInsightsViewModel(snapshot: InsightsSnapshot | null): InsightsViewModel {
  const simTime = snapshot?.simTime ?? 0;
  const { season, day } = computeSeasonAndDay(simTime);

  if (!snapshot) {
    const emptyDomains: DomainPopulationGroup[] = HABITAT_DOMAINS.map((d) => ({
      ...d,
      totalCount: 0,
      reportedSpeciesCount: 0,
      species: WILDLIFE_ROSTER.filter((s) => s.domain === d.id).map((s) => ({
        ...s,
        count: 0,
        reportedByWorld: false,
      })),
    }));
    return {
      hasWorldData: false,
      simTime: 0,
      dayCycle: null,
      totalWildlife: 0,
      activeSpeciesCount: 0,
      reportedWildlifeSpeciesCount: 0,
      domains: emptyDomains,
      flora: [],
      botanical: extractBotanicalViewModel(null),
      pond: extractPondViewModel(null),
      marine: extractMarineViewModel(null),
      terrain: extractTerrainMetrics(null),
      health: { score: 0, status: 'Balanced', season, day },
      timeSeries: [],
      callouts: [],
    };
  }

  // Sum duplicate entries for the same speciesId if world ever emits per-cohort stocks,
  // otherwise read the exact single stock entry.
  const rawBySpecies = new Map<string, number>();
  for (const stock of snapshot.populations ?? []) {
    if (!stock || typeof stock.speciesId !== 'string') continue;
    const prev = rawBySpecies.get(stock.speciesId) ?? 0;
    const val = typeof stock.count === 'number' && Number.isFinite(stock.count) ? stock.count : 0;
    rawBySpecies.set(stock.speciesId, prev + val);
  }

  const floraLabels: Record<string, string> = {
    grass: 'Meadow Grass',
    shrubs: 'Understory Shrubs',
    trees: 'Canopy Trees',
    flowers: 'Wildflowers',
  };

  const flora: FloraStockEntry[] = [];
  for (const floraId of FLORA_SPECIES_IDS) {
    if (rawBySpecies.has(floraId)) {
      flora.push({
        id: floraId,
        label: floraLabels[floraId] ?? capitalizeSpecies(floraId),
        count: toExactCount(rawBySpecies.get(floraId)),
      });
    }
  }

  const entriesByDomain = new Map<HabitatDomainId, SpeciesCountEntry[]>(
    HABITAT_DOMAINS.map((d) => [d.id, []]),
  );

  for (const meta of WILDLIFE_ROSTER) {
    const reported = rawBySpecies.has(meta.id);
    const count = reported ? toExactCount(rawBySpecies.get(meta.id)) : 0;
    entriesByDomain.get(meta.domain)!.push({
      ...meta,
      count,
      reportedByWorld: reported,
    });
  }

  // Preserve any extra non-flora wildlife species if the world sim adds new IDs later.
  for (const [speciesId, rawCount] of rawBySpecies.entries()) {
    if (FLORA_SPECIES_IDS.has(speciesId) || ROSTER_BY_ID.has(speciesId)) continue;
    entriesByDomain.get('land')!.push({
      id: speciesId,
      label: capitalizeSpecies(speciesId),
      domain: 'land',
      role: 'Wildlife',
      color: speciesColor.unknown,
      count: toExactCount(rawCount),
      reportedByWorld: true,
    });
  }

  let totalWildlife = 0;
  let activeSpeciesCount = 0;
  let reportedWildlifeSpeciesCount = 0;

  const domains: DomainPopulationGroup[] = HABITAT_DOMAINS.map((domain) => {
    const species = entriesByDomain.get(domain.id) ?? [];
    let domainTotal = 0;
    let domainReported = 0;
    for (const item of species) {
      domainTotal += item.count;
      if (item.count > 0) activeSpeciesCount += 1;
      if (item.reportedByWorld) domainReported += 1;
    }
    totalWildlife += domainTotal;
    reportedWildlifeSpeciesCount += domainReported;
    return {
      ...domain,
      totalCount: domainTotal,
      reportedSpeciesCount: domainReported,
      species,
    };
  });

  const terrain = extractTerrainMetrics(snapshot.landCover);
  const { score, status } = computeEcosystemHealth(
    snapshot.landCover,
    totalWildlife,
    activeSpeciesCount,
  );

  return {
    hasWorldData: true,
    simTime,
    dayCycle: snapshot.dayCycle ?? null,
    totalWildlife,
    activeSpeciesCount,
    reportedWildlifeSpeciesCount,
    domains,
    flora,
    botanical: extractBotanicalViewModel(snapshot.botanical),
    pond: extractPondViewModel(snapshot.pond),
    marine: extractMarineViewModel(snapshot.marine),
    terrain,
    health: { score, status, season, day },
    timeSeries: snapshot.timeSeries ?? [],
    callouts: snapshot.callouts ?? [],
  };
}

/**
 * Reconcile an incoming `world:insights` payload with shell-side callouts.
 * Guarantees `populations`, `landCover`, `botanical`, `pond`, `simTime`, and
 * `timeSeries` come 100% verbatim from the world simulation without shell mutation.
 */
export function reconcileWorldInsightsSnapshot(
  shellCallouts: InsightCallout[],
  worldSnapshot: InsightsSnapshot,
): InsightsSnapshot {
  const callouts = mergeCallouts(shellCallouts, worldSnapshot.callouts ?? []);
  return {
    simTime: worldSnapshot.simTime,
    ...(typeof worldSnapshot.lastSimulatedAtMs === 'number'
      ? { lastSimulatedAtMs: worldSnapshot.lastSimulatedAtMs }
      : {}),
    ...(worldSnapshot.dayCycle ? { dayCycle: worldSnapshot.dayCycle } : {}),
    populations: worldSnapshot.populations,
    landCover: worldSnapshot.landCover,
    botanical: worldSnapshot.botanical,
    pond: worldSnapshot.pond,
    ...(worldSnapshot.marine ? { marine: worldSnapshot.marine } : {}),
    timeSeries: worldSnapshot.timeSeries,
    callouts,
  };
}

/** Count total living wildlife in a raw `PopulationStock[]` array (excluding flora). */
export function countLivingWildlife(populations: PopulationStock[] | undefined | null): number {
  if (!populations) return 0;
  let sum = 0;
  for (const p of populations) {
    if (!p || FLORA_SPECIES_IDS.has(p.speciesId)) continue;
    sum += toExactCount(p.count);
  }
  return sum;
}

/**
 * Detect pre-PR-#9 legacy v1 saves that lacked spatial `entities` and had
 * all wildlife stocks driven to 0, so Continue World reseeds a living biosphere.
 */
export function isLegacyExtinctSave(
  session: GameSessionSnapshot | null | undefined,
): boolean {
  if (!session) return false;
  if (Array.isArray(session.state?.entities)) return false;
  return countLivingWildlife(session.state?.populations) <= 0;
}

/**
 * Only pre-hydrate cached `lastInsights` on boot when it already carries
 * 45-species botanical & pond telemetry; older pre-PR-#15 snapshots wait for
 * the immediate `world:insights` emitted on `shell:load`.
 */
export function shouldHydrateSavedInsights(
  snapshot: InsightsSnapshot | null | undefined,
): snapshot is InsightsSnapshot {
  return Boolean(snapshot && snapshot.botanical != null && snapshot.pond != null);
}
