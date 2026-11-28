import { clampAttributeVector, DEFAULT_ATTRIBUTES } from '../attributes/types';
import { createInitialState, createSession } from './engine';
import { DEFAULT_LAND_COVER } from './landCover';
import { ALL_SPECIES, type SpeciesId } from './species';
import type {
  EcosystemState,
  GameSession,
  LandCover,
  PopulationStock,
  SerializedGameSession,
  SimSample,
} from './types';

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sanitizeLandCover(raw: unknown): LandCover {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_LAND_COVER };
  const c = raw as Partial<LandCover>;
  return {
    forestArea: isFiniteNumber(c.forestArea) ? c.forestArea : DEFAULT_LAND_COVER.forestArea,
    treeArea: isFiniteNumber(c.treeArea) ? c.treeArea : DEFAULT_LAND_COVER.treeArea,
    waterArea: isFiniteNumber(c.waterArea) ? c.waterArea : DEFAULT_LAND_COVER.waterArea,
    dirtArea: isFiniteNumber(c.dirtArea) ? c.dirtArea : DEFAULT_LAND_COVER.dirtArea,
    lavaArea: isFiniteNumber(c.lavaArea) ? c.lavaArea : DEFAULT_LAND_COVER.lavaArea,
    flowerArea: isFiniteNumber(c.flowerArea) ? c.flowerArea : DEFAULT_LAND_COVER.flowerArea,
  };
}

function sanitizePopulations(raw: unknown, seed: number): PopulationStock[] {
  const fallback = createInitialState(seed).populations;
  if (!Array.isArray(raw)) return fallback;

  const byId = new Map<string, PopulationStock>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Partial<PopulationStock>;
    if (typeof e.speciesId !== 'string') continue;
    if (!ALL_SPECIES.includes(e.speciesId as SpeciesId)) continue;
    byId.set(e.speciesId, {
      speciesId: e.speciesId as SpeciesId,
      count: isFiniteNumber(e.count) ? Math.max(0, e.count) : 0,
      hunger: isFiniteNumber(e.hunger) ? Math.min(1, Math.max(0, e.hunger)) : 0.3,
    });
  }

  return ALL_SPECIES.map((id) => {
    const existing = byId.get(id);
    if (existing) return existing;
    return fallback.find((p) => p.speciesId === id)!;
  });
}

function sanitizeSamples(raw: unknown): SimSample[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is SimSample => !!s && typeof s === 'object' && isFiniteNumber((s as SimSample).simTime))
    .map((s) => ({
      simTime: s.simTime,
      populations: { ...(s.populations ?? {}) },
      landCover: sanitizeLandCover(s.landCover),
    }));
}

/** Serialize full session for single-slot autosave. */
export function serializeSession(session: GameSession): SerializedGameSession {
  return {
    worldSeed: session.worldSeed,
    simTime: session.simTime,
    attributes: clampAttributeVector({ ...session.attributes }),
    state: {
      populations: session.state.populations.map((p) => ({ ...p })),
      landCover: { ...session.state.landCover },
    },
    samples: session.samples.map((s) => ({
      simTime: s.simTime,
      populations: { ...s.populations },
      landCover: { ...s.landCover },
    })),
    version: 1,
  };
}

export function serializeSessionToJson(session: GameSession): string {
  return JSON.stringify(serializeSession(session));
}

/** Restore a session from autosave JSON / object; invalid blobs fall back to a fresh world. */
export function deserializeSession(raw: unknown): GameSession {
  if (raw == null) return createSession();

  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return createSession();
    }
  }

  if (!data || typeof data !== 'object') return createSession();
  const blob = data as Partial<SerializedGameSession>;
  const seed = isFiniteNumber(blob.worldSeed) ? blob.worldSeed >>> 0 : 20261128;

  const attributes = clampAttributeVector({
    ...DEFAULT_ATTRIBUTES,
    ...(blob.attributes && typeof blob.attributes === 'object' ? blob.attributes : {}),
  });

  const state: EcosystemState = {
    populations: sanitizePopulations(blob.state?.populations, seed),
    landCover: sanitizeLandCover(blob.state?.landCover),
  };

  return {
    worldSeed: seed,
    simTime: isFiniteNumber(blob.simTime) ? Math.max(0, blob.simTime) : 0,
    attributes,
    state,
    timeAccumulator: 0,
    samples: sanitizeSamples(blob.samples),
    version: 1,
  };
}
