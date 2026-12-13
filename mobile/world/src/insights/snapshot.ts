/**
 * World → shell insights payload helpers.
 * Keeps populationCounts as the single 1:1 source of truth for Insights UI
 * across all 14 animal species while exposing 45-species botanical & pond telemetry.
 */

import {
  ALL_SPECIES,
  computeCoralBleachingIndex,
  computeRealWorldDayCycle,
  DEFAULT_MARINE_WATER_STATE,
  DEFAULT_POND_WATER_STATE,
  FLORA_SPECIES_IDS,
  FLORA_SPECIES_SPECS,
  populationCounts,
  type DayCyclePhaseId,
  type EcosystemState,
  type FloraGroupId,
  type FloraSpeciesId,
  type GameSession,
  type MarineWaterState,
  type PondWaterState,
  type SpeciesId,
} from '../sim';

export type InsightCallout = {
  id: string;
  at: number;
  text: string;
};

export type HypoxiaRiskLevel = 'none' | 'moderate' | 'severe';

export type BotanicalBucketId =
  | 'canopy_trees'
  | 'shrubs_climbers'
  | 'meadow_flowers'
  | 'grass_fern_moss'
  | 'wetland_aquatic'
  | 'regional_biomes'
  | 'marine_habitats';

export type BotanicalGroupSummary = {
  id: BotanicalBucketId;
  label: string;
  standCount: number;
  speciesCount: number;
  catalogCount: number;
};

export type BotanicalTelemetry = {
  totalStands: number;
  activeSpeciesCount: number;
  catalogSpeciesTotal: number;
  meanHealth: number;
  floweringCount: number;
  fruitingCount: number;
  groups: BotanicalGroupSummary[];
};

export type PondTelemetry = PondWaterState & {
  hypoxiaRisk: HypoxiaRiskLevel;
};

export type MarineTelemetry = MarineWaterState & {
  hypoxiaRisk: HypoxiaRiskLevel;
  coralBleachingIndex: number;
};

export type DayCycleTelemetry = {
  localHour: number;
  formattedClock: string;
  phase: DayCyclePhaseId;
  phaseLabel: string;
  isNight: boolean;
};

export type WorldInsightsSnapshot = {
  simTime: number;
  lastSimulatedAtMs?: number;
  dayCycle?: DayCycleTelemetry;
  populations: { speciesId: SpeciesId; count: number }[];
  landCover: GameSession['state']['landCover'];
  botanical?: BotanicalTelemetry;
  pond?: PondTelemetry;
  marine?: MarineTelemetry;
  timeSeries: {
    t: number;
    populations: Record<string, number>;
    land: {
      treeArea: number;
      waterArea: number;
      lavaArea: number;
      mountainArea: number;
      forestArea: number;
      grassArea: number;
      dirtArea: number;
    };
  }[];
  callouts: InsightCallout[];
};

export type WorldSnapshot = WorldInsightsSnapshot;

const BOTANICAL_BUCKET_DEFS: readonly {
  id: BotanicalBucketId;
  label: string;
  sourceGroups: readonly FloraGroupId[];
}[] = [
  {
    id: 'canopy_trees',
    label: 'Canopy Trees',
    sourceGroups: ['temperate_tree', 'asian_tree'],
  },
  {
    id: 'shrubs_climbers',
    label: 'Shrubs & Lianas',
    sourceGroups: ['shrub', 'climber'],
  },
  {
    id: 'meadow_flowers',
    label: 'Wildflowers & Blooms',
    sourceGroups: ['flower'],
  },
  {
    id: 'grass_fern_moss',
    label: 'Grasses, Bamboo & Moss',
    sourceGroups: ['grass_bamboo', 'fern_moss'],
  },
  {
    id: 'wetland_aquatic',
    label: 'Wetland & Aquatics',
    sourceGroups: ['wetland_aquatic'],
  },
  {
    id: 'regional_biomes',
    label: 'Regional Biomes',
    sourceGroups: ['australian_pack', 'tropical_pack', 'desert_pack'],
  },
  {
    id: 'marine_habitats',
    label: 'Coral Reefs & Kelp',
    sourceGroups: ['marine_flora'],
  },
] as const;

export function classifyHypoxiaRisk(dissolvedOxygen: number): HypoxiaRiskLevel {
  if (!Number.isFinite(dissolvedOxygen)) return 'none';
  if (dissolvedOxygen < 0.3) return 'severe';
  if (dissolvedOxygen < 0.45) return 'moderate';
  return 'none';
}

export function classifyMarineHypoxiaRisk(dissolvedOxygenMgL: number): HypoxiaRiskLevel {
  if (!Number.isFinite(dissolvedOxygenMgL)) return 'none';
  if (dissolvedOxygenMgL < 2.8) return 'severe';
  if (dissolvedOxygenMgL < 4.5) return 'moderate';
  return 'none';
}

/** Compute exact per-species botanical/marine stand breakdown and pond + ocean telemetry. */
export function buildBotanicalAndPondTelemetry(state: EcosystemState): {
  botanical: BotanicalTelemetry;
  pond: PondTelemetry;
  marine: MarineTelemetry;
} {
  const stands = state.floraStands ?? [];
  const activeSpecies = new Set<FloraSpeciesId>();
  const bucketStands = new Map<BotanicalBucketId, number>();
  const bucketSpecies = new Map<BotanicalBucketId, Set<FloraSpeciesId>>();
  const bucketCatalogCounts = new Map<BotanicalBucketId, number>();

  for (const def of BOTANICAL_BUCKET_DEFS) {
    bucketStands.set(def.id, 0);
    bucketSpecies.set(def.id, new Set());
    let catTotal = 0;
    for (const sid of FLORA_SPECIES_IDS) {
      if (def.sourceGroups.includes(FLORA_SPECIES_SPECS[sid].group)) {
        catTotal += 1;
      }
    }
    bucketCatalogCounts.set(def.id, catTotal);
  }

  let healthSum = 0;
  let floweringCount = 0;
  let fruitingCount = 0;
  let validStandCount = 0;

  for (const stand of stands) {
    const spec = FLORA_SPECIES_SPECS[stand.speciesId];
    if (!spec || stand.health <= 0.01) continue;
    validStandCount += 1;
    activeSpecies.add(stand.speciesId);
    healthSum += stand.health;
    if (stand.flowering >= 0.12) floweringCount += 1;
    if (stand.fruiting >= 0.12) fruitingCount += 1;

    const bucketDef = BOTANICAL_BUCKET_DEFS.find((b) =>
      b.sourceGroups.includes(spec.group),
    );
    if (bucketDef) {
      bucketStands.set(bucketDef.id, (bucketStands.get(bucketDef.id) ?? 0) + 1);
      bucketSpecies.get(bucketDef.id)!.add(stand.speciesId);
    }
  }

  const groups: BotanicalGroupSummary[] = BOTANICAL_BUCKET_DEFS.map((def) => ({
    id: def.id,
    label: def.label,
    standCount: bucketStands.get(def.id) ?? 0,
    speciesCount: bucketSpecies.get(def.id)?.size ?? 0,
    catalogCount: bucketCatalogCounts.get(def.id) ?? 0,
  }));

  const rawPond = state.pondState ?? DEFAULT_POND_WATER_STATE;
  const pond: PondTelemetry = {
    dissolvedOxygen: rawPond.dissolvedOxygen,
    floatingCover: rawPond.floatingCover,
    underwaterLight: rawPond.underwaterLight,
    submergedBiomass: rawPond.submergedBiomass,
    plantDetritus: rawPond.plantDetritus,
    hypoxiaRisk: classifyHypoxiaRisk(rawPond.dissolvedOxygen),
  };

  const rawMarine = state.marineState ?? DEFAULT_MARINE_WATER_STATE;
  const marine: MarineTelemetry = {
    ...rawMarine,
    hypoxiaRisk: classifyMarineHypoxiaRisk(rawMarine.dissolvedOxygenMgL),
    coralBleachingIndex: computeCoralBleachingIndex(rawMarine, 'staghorn_coral'),
  };

  return {
    botanical: {
      totalStands: validStandCount,
      activeSpeciesCount: activeSpecies.size,
      catalogSpeciesTotal: FLORA_SPECIES_IDS.length,
      meanHealth: validStandCount > 0 ? healthSum / validStandCount : 0,
      floweringCount,
      fruitingCount,
      groups,
    },
    pond,
    marine,
  };
}

/** Map ecosystem stocks via populationCounts (exact integer entity counts for animals). */
export function populationsForInsights(
  sessionOrState: GameSession | EcosystemState,
): { speciesId: SpeciesId; count: number }[] {
  const counts = populationCounts(sessionOrState);
  return ALL_SPECIES.map((speciesId) => ({
    speciesId,
    count: counts[speciesId] ?? 0,
  }));
}

/** Build the world:insights snapshot the RN shell persists into InsightsSheet. */
export function buildWorldInsightsSnapshot(
  session: GameSession,
  callouts: InsightCallout[],
  options?: { nowMs?: number; overrideHour?: number | null },
): WorldInsightsSnapshot {
  const { botanical, pond, marine } = buildBotanicalAndPondTelemetry(session.state);
  const resolvedCycle = computeRealWorldDayCycle({
    nowMs: options?.nowMs ?? session.lastSimulatedAtMs,
    overrideHour:
      options?.overrideHour !== undefined
        ? options.overrideHour
        : session.localHour,
  });
  return {
    simTime: session.simTime,
    ...(typeof session.lastSimulatedAtMs === 'number'
      ? { lastSimulatedAtMs: session.lastSimulatedAtMs }
      : {}),
    dayCycle: {
      localHour: resolvedCycle.localHour,
      formattedClock: resolvedCycle.formattedClock,
      phase: resolvedCycle.phase,
      phaseLabel: resolvedCycle.phaseLabel,
      isNight: resolvedCycle.isNight,
    },
    populations: populationsForInsights(session),
    landCover: { ...session.state.landCover },
    botanical,
    pond,
    marine,
    timeSeries: session.samples.map((s) => ({
      t: s.simTime,
      populations: s.populations,
      land: {
        treeArea: s.landCover.treeArea,
        waterArea: s.landCover.waterArea,
        lavaArea: s.landCover.lavaArea,
        mountainArea: s.landCover.mountainArea,
        forestArea: s.landCover.forestArea,
        grassArea: s.landCover.grassArea,
        dirtArea: s.landCover.dirtArea,
      },
    })),
    callouts: [...callouts],
  };
}
