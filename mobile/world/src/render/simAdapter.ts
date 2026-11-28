/**
 * Bridge contract: render layer consumes sim *snapshots*, never owns tick math.
 * Wires PR #10's Ecosystem-2 spatial simulation (`session.state.entities` +
 * `session.state.terrain`) directly into the 3D sphere terrain & 14-species renderer.
 */

import { populationCounts } from '../sim/engine';
import { DEFAULT_LAND_COVER } from '../sim/landCover';
import { ALL_SPECIES, ANIMAL_SPECIES } from '../sim/species';
import { createTerrainGrid } from '../sim/terrain';
import type {
  AnimalEntity,
  GameSession,
  LandCover,
  TerrainGrid,
} from '../sim/types';

export type LandCoverFractions = {
  forest: number;
  meadow: number;
  dirt: number;
  water: number;
  lava: number;
  mountain?: number;
  grass?: number;
};

export type PopulationVisual = {
  speciesId: string;
  count: number;
};

/** Visual-facing snapshot — subset of GameSession the renderer needs. */
export type WorldVisualSnapshot = {
  simTime: number;
  worldSeed: number;
  populations: PopulationVisual[];
  landCover: LandCoverFractions;
  entities?: AnimalEntity[];
  terrain?: TerrainGrid;
};

export type SimSnapshotSource = {
  getSnapshot(): WorldVisualSnapshot;
};

export type SimSnapshotConsumer = {
  applySnapshot(snapshot: WorldVisualSnapshot): void;
};

const DEFAULT_LAND: LandCoverFractions = {
  forest: DEFAULT_LAND_COVER.forestArea,
  meadow: DEFAULT_LAND_COVER.flowerArea,
  dirt: DEFAULT_LAND_COVER.dirtArea,
  water: DEFAULT_LAND_COVER.waterArea,
  lava: DEFAULT_LAND_COVER.lavaArea,
  mountain: DEFAULT_LAND_COVER.mountainArea,
  grass: DEFAULT_LAND_COVER.grassArea,
};

/** Normalize positive weights so primary 5 channels sum to 1 (preserving optional metadata). */
export function normalizeLandCover(raw: Partial<LandCoverFractions>): LandCoverFractions {
  const merged = { ...DEFAULT_LAND, ...raw };
  const sum =
    merged.forest + merged.meadow + merged.dirt + merged.water + merged.lava;
  if (sum <= 0) return { ...DEFAULT_LAND };
  return {
    forest: merged.forest / sum,
    meadow: merged.meadow / sum,
    dirt: merged.dirt / sum,
    water: merged.water / sum,
    lava: merged.lava / sum,
    mountain: merged.mountain,
    grass: merged.grass,
  };
}

/** Map sim LandCover channels → render biome fractions. */
export function landCoverToFractions(cover: LandCover): LandCoverFractions {
  const base = normalizeLandCover({
    forest: cover.forestArea,
    meadow: cover.flowerArea,
    dirt: cover.dirtArea,
    water: cover.waterArea,
    lava: cover.lavaArea,
  });
  return {
    ...base,
    mountain: cover.mountainArea,
    grass: cover.grassArea,
  };
}

/**
 * Map a real GameSession (or compatible partial) into a visual snapshot.
 * Preserves live `state.entities` and `state.terrain` when present.
 */
export function sessionToVisualSnapshot(session: {
  simTime: number;
  worldSeed: number;
  state?: {
    populations?: { speciesId: string; count: number }[];
    landCover?: Partial<LandCover>;
    entities?: AnimalEntity[];
    terrain?: TerrainGrid;
  };
  attributes?: {
    landIntensity?: number;
    waterDemand?: number;
    pollution?: number;
    recovery?: number;
  };
}): WorldVisualSnapshot {
  const populations =
    session.state?.populations?.map((p) => ({
      speciesId: p.speciesId,
      count: p.count,
    })) ?? [];

  let landCover: LandCoverFractions;
  if (session.state?.landCover) {
    const c = session.state.landCover;
    landCover = landCoverToFractions({
      mountainArea: c.mountainArea ?? DEFAULT_LAND_COVER.mountainArea,
      forestArea: c.forestArea ?? DEFAULT_LAND_COVER.forestArea,
      grassArea: c.grassArea ?? DEFAULT_LAND_COVER.grassArea,
      treeArea: c.treeArea ?? DEFAULT_LAND_COVER.treeArea,
      waterArea: c.waterArea ?? DEFAULT_LAND_COVER.waterArea,
      dirtArea: c.dirtArea ?? DEFAULT_LAND_COVER.dirtArea,
      lavaArea: c.lavaArea ?? DEFAULT_LAND_COVER.lavaArea,
      flowerArea: c.flowerArea ?? DEFAULT_LAND_COVER.flowerArea,
    });
  } else {
    const attrs = session.attributes ?? {};
    const landIntensity = attrs.landIntensity ?? 0.4;
    const waterDemand = attrs.waterDemand ?? 0.35;
    const pollution = attrs.pollution ?? 0.2;
    const recovery = attrs.recovery ?? 0.5;
    landCover = normalizeLandCover({
      forest: 0.45 * recovery,
      meadow: 0.3 * (1 - landIntensity * 0.5),
      dirt: 0.15 + landIntensity * 0.35,
      water: 0.12 + waterDemand * 0.25,
      lava: 0.05 + pollution * 0.35,
    });
  }

  return {
    simTime: session.simTime,
    worldSeed: session.worldSeed,
    populations,
    landCover,
    entities: session.state?.entities,
    terrain: session.state?.terrain,
  };
}

/** Convenience: typed GameSession → visual snapshot via populationCounts + live entities & terrain. */
export function gameSessionToVisualSnapshot(session: GameSession): WorldVisualSnapshot {
  const counts = populationCounts(session);
  return {
    simTime: session.simTime,
    worldSeed: session.worldSeed,
    populations: ALL_SPECIES.map((speciesId) => ({
      speciesId,
      count: counts[speciesId] ?? 0,
    })),
    landCover: landCoverToFractions(session.state.landCover),
    entities: session.state.entities,
    terrain: session.state.terrain,
  };
}

/** Deterministic mock for isolated render QA across all 14 species + spatial terrain. */
export function createMockVisualSnapshot(seed = 20261128, simTime = 0): WorldVisualSnapshot {
  const terrain = createTerrainGrid(seed);
  return {
    simTime,
    worldSeed: seed,
    populations: ANIMAL_SPECIES.map((speciesId, i) => ({
      speciesId,
      count: 2 + ((seed + i * 7) % 6),
    })),
    landCover: landCoverToFractions(DEFAULT_LAND_COVER),
    terrain,
  };
}
