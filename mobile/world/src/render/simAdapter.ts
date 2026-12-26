/**
 * Bridge contract: render layer consumes sim *snapshots*, never owns tick math.
 * Wires PR #10's Ecosystem-2 spatial simulation (`session.state.entities` +
 * `session.state.terrain`) directly into the 3D sphere terrain & 14-species renderer.
 */

import type { AttributeVector } from '../attributes/types';
import { populationCounts } from '../sim/engine';
import {
  createInitialFloraState,
  seasonNameFromPhase,
  seasonPhaseFromSimTime,
} from '../sim/flora';
import { DEFAULT_LAND_COVER } from '../sim/landCover';
import { ALL_SPECIES, ANIMAL_SPECIES } from '../sim/species';
import type { PlayerLayer } from '../sim/playerLayer';
import { createTerrainGrid } from '../sim/terrain';
import type {
  AnimalEntity,
  FloraStand,
  GameSession,
  LandCover,
  MarineWaterState,
  PondWaterState,
  SeasonName,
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

/**
 * A kill drawn where it fell. These are the fields the animal sync reads to lay the body down.
 * `visualPicture` in `simThread.ts` is the only place that copies them onto the snapshot.
 */
export type VisualCarcass = {
  id: string;
  speciesId: string;
  hunterId?: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  scale: number;
  /** Seconds until the body is gone. */
  ttl: number;
  /** Seconds it started with. The body shrinks as `ttl / duration` falls. */
  duration: number;
};

export type WorldVisualSnapshot = {
  simTime: number;
  worldSeed: number;
  /** Optional local fractional hour in `[0, 24)` driving real-world day-night sky & lighting. */
  localHour?: number;
  populations: PopulationVisual[];
  landCover: LandCoverFractions;
  entities?: AnimalEntity[];
  /** Kills being eaten, drawn where they fell. Empty or absent when nothing has died. */
  carcasses?: VisualCarcass[];
  terrain?: TerrainGrid;
  floraStands?: FloraStand[];
  pondState?: PondWaterState;
  marineState?: MarineWaterState;
  effectiveAttributes?: AttributeVector;
  season?: SeasonName;
  /** What the player has placed. Present in every picture of a session that has a layer. */
  playerLayer?: PlayerLayer;
  /** When true (initial boot / load / reset), snap visual buffers instead of lerping from prior state. */
  immediate?: boolean;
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
export function sessionToVisualSnapshot(
  session: {
    simTime: number;
    worldSeed: number;
    localHour?: number;
    effectiveAttributes?: AttributeVector;
    state?: {
      populations?: { speciesId: string; count: number }[];
      landCover?: Partial<LandCover>;
      entities?: AnimalEntity[];
      terrain?: TerrainGrid;
      floraStands?: FloraStand[];
      pondState?: PondWaterState;
      marineState?: MarineWaterState;
      effectiveAttributes?: AttributeVector;
    };
    attributes?: {
      landIntensity?: number;
      waterDemand?: number;
      trophicPressure?: number;
      pollution?: number;
      recovery?: number;
      energy?: number;
    };
  },
  options?: { immediate?: boolean },
): WorldVisualSnapshot {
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
    localHour: session.localHour,
    populations,
    landCover,
    entities: session.state?.entities,
    terrain: session.state?.terrain,
    floraStands: session.state?.floraStands,
    pondState: session.state?.pondState,
    marineState: session.state?.marineState,
    effectiveAttributes:
      session.effectiveAttributes ?? session.state?.effectiveAttributes,
    season: seasonNameFromPhase(seasonPhaseFromSimTime(session.simTime)),
    immediate: options?.immediate,
  };
}

/** Convenience: typed GameSession → visual snapshot via populationCounts + live entities, flora & terrain. */
export function gameSessionToVisualSnapshot(
  session: GameSession,
  options?: { immediate?: boolean },
): WorldVisualSnapshot {
  const counts = populationCounts(session);
  return {
    simTime: session.simTime,
    worldSeed: session.worldSeed,
    localHour: session.localHour,
    populations: ALL_SPECIES.map((speciesId) => ({
      speciesId,
      count: counts[speciesId] ?? 0,
    })),
    landCover: landCoverToFractions(session.state.landCover),
    entities: session.state.entities,
    carcasses: session.state.carcasses,
    terrain: session.state.terrain,
    floraStands: session.state.floraStands,
    pondState: session.state.pondState,
    marineState: session.state.marineState,
    effectiveAttributes:
      session.effectiveAttributes ??
      session.state.effectiveAttributes ??
      session.attributes,
    season: seasonNameFromPhase(seasonPhaseFromSimTime(session.simTime)),
    immediate: options?.immediate,
  };
}

/** Deterministic mock for isolated render QA across all 14 animal species + 45-species flora + spatial terrain. */
export function createMockVisualSnapshot(seed = 20261128, simTime = 0): WorldVisualSnapshot {
  const terrain = createTerrainGrid(seed);
  const { floraStands, pondState, marineState } = createInitialFloraState(terrain, seed, {
    landIntensity: 0.18,
    waterDemand: 0.28,
    trophicPressure: 0.2,
    pollution: 0.06,
    recovery: 0.82,
    energy: 0.72,
  });
  return {
    simTime,
    worldSeed: seed,
    populations: ANIMAL_SPECIES.map((speciesId, i) => ({
      speciesId,
      count: 2 + ((seed + i * 7) % 6),
    })),
    landCover: landCoverToFractions(DEFAULT_LAND_COVER),
    terrain,
    floraStands,
    pondState,
    marineState,
    season: seasonNameFromPhase(seasonPhaseFromSimTime(simTime)),
  };
}
