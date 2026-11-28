import { DEFAULT_ATTRIBUTES, type AttributeVector } from '../attributes/types';
import { mergeAttributes } from '../attributes/merge';
import { createSeededRng } from '../attributes/providers';
import { DEFAULT_LAND_COVER, integrateLandCover } from './landCover';
import {
  ALL_SPECIES,
  SPECIES_DEFS,
  type SpeciesId,
} from './species';
import type {
  EcosystemState,
  GameSession,
  LandCover,
  PopulationStock,
  SimSample,
} from './types';

/** Fixed simulation step (seconds). Callers may pass any dt; remainder accumulates. */
export const FIXED_DT = 0.05;

/**
 * Scales biomass removed per eat step. Without this, init-scale consumers strip
 * flora in ~10s and Insights animal counts collapse to 0 while meshes remain.
 */
export const CONSUMPTION_SCALE = 0.1;

const MAX_SAMPLES = 120;
const SAMPLE_INTERVAL = 1; // sim-seconds between chart samples
const MAX_STEPS_PER_TICK = 64;

function stockMap(populations: PopulationStock[]): Map<SpeciesId, PopulationStock> {
  const map = new Map<SpeciesId, PopulationStock>();
  for (const stock of populations) {
    map.set(stock.speciesId, { ...stock });
  }
  return map;
}

function habitatFactor(speciesId: SpeciesId, cover: LandCover): number {
  const h = SPECIES_DEFS[speciesId].habitat;
  const raw =
    h.forest * cover.forestArea +
    h.water * cover.waterArea +
    h.flower * cover.flowerArea +
    h.dirt * cover.dirtArea;
  const lavaPenalty = cover.lavaArea * 1.4;
  return Math.max(0.05, raw * (1 - Math.min(0.85, lavaPenalty)));
}

function carryingCapacity(
  speciesId: SpeciesId,
  cover: LandCover,
  attrs: AttributeVector,
): number {
  const def = SPECIES_DEFS[speciesId];
  let capacity = def.baseCapacity * habitatFactor(speciesId, cover);

  if (def.role === 'flora') {
    capacity *= 0.55 + cover.waterArea * 0.6 + attrs.recovery * 0.35 - attrs.pollution * 0.45;
  } else if (def.role === 'aquatic') {
    capacity *= 0.4 + cover.waterArea * 1.2 - attrs.pollution * 0.5;
  } else if (def.role === 'herbivore') {
    capacity *= 0.7 + attrs.recovery * 0.2 - attrs.trophicPressure * 0.15;
  } else if (def.role === 'predator') {
    capacity *= 0.65 + attrs.trophicPressure * 0.25 - attrs.pollution * 0.2;
  } else {
    capacity *= 0.7 + attrs.energy * 0.15;
  }

  return Math.max(0.5, capacity);
}

function createPopulations(seed: number): PopulationStock[] {
  const rng = createSeededRng(seed ^ 0x51_00_00_01);
  return ALL_SPECIES.map((speciesId) => {
    const def = SPECIES_DEFS[speciesId];
    const jitter = 0.75 + rng() * 0.5;
    return {
      speciesId,
      count: def.baseCapacity * 0.45 * jitter,
      hunger: 0.25 + rng() * 0.2,
    };
  });
}

export function createInitialState(seed: number): EcosystemState {
  return {
    populations: createPopulations(seed),
    landCover: { ...DEFAULT_LAND_COVER },
  };
}

export function createSession(seed = 20261128): GameSession {
  return {
    worldSeed: seed,
    simTime: 0,
    attributes: { ...DEFAULT_ATTRIBUTES },
    state: createInitialState(seed),
    timeAccumulator: 0,
    samples: [],
    version: 1,
  };
}

/** Apply diet / mock food / health attributes without advancing time. */
export function applyAttributes(
  session: GameSession,
  patch: Partial<AttributeVector>,
): GameSession {
  return {
    ...session,
    attributes: mergeAttributes(session.attributes, patch),
  };
}

export function setAttributes(
  session: GameSession,
  attributes: AttributeVector,
): GameSession {
  return {
    ...session,
    attributes: mergeAttributes(DEFAULT_ATTRIBUTES, attributes),
  };
}

function eatFromPrey(
  consumer: PopulationStock,
  prey: PopulationStock,
  eatRate: number,
  dt: number,
): { consumerHungerDelta: number; preyLoss: number } {
  const demand = consumer.count * eatRate * CONSUMPTION_SCALE * dt;
  const available = Math.max(0, prey.count);
  const eaten = Math.min(demand, available);
  const satiation = demand > 0 ? eaten / demand : 0;
  return {
    consumerHungerDelta: (1 - satiation) * 0.35 - satiation * 0.5,
    preyLoss: eaten,
  };
}

/**
 * One fixed-dt trophic step: land cover → flora growth → consumption → birth/death.
 */
export function step(session: GameSession): GameSession {
  const dt = FIXED_DT;
  const attrs = session.attributes;
  const landCover = integrateLandCover(session.state.landCover, attrs, dt);
  const stocks = stockMap(session.state.populations);

  // 1) Flora grow toward habitat capacity.
  for (const id of ALL_SPECIES) {
    const def = SPECIES_DEFS[id];
    if (def.role !== 'flora') continue;
    const stock = stocks.get(id)!;
    const capacity = carryingCapacity(id, landCover, attrs);
    const growth =
      def.birthRate * (1 - stock.count / capacity) * stock.count * dt -
      def.deathRate * attrs.pollution * stock.count * dt;
    stock.count = Math.max(0, stock.count + growth);
  }

  // 2) Consumers eat (herbivores, aquatic, generalists, predators).
  const consumers = ALL_SPECIES.filter((id) => SPECIES_DEFS[id].diet.length > 0);
  for (const id of consumers) {
    const def = SPECIES_DEFS[id];
    const consumer = stocks.get(id)!;
    if (consumer.count <= 0) {
      consumer.hunger = Math.min(1, consumer.hunger + 0.2 * dt);
      continue;
    }

    let hungerDelta = 0.15 * dt; // baseline hunger drift
    let totalEaten = 0;

    for (const preyId of def.diet) {
      const prey = stocks.get(preyId)!;
      const result = eatFromPrey(consumer, prey, def.eatRate / def.diet.length, dt);
      prey.count = Math.max(0, prey.count - result.preyLoss);
      hungerDelta += result.consumerHungerDelta;
      totalEaten += result.preyLoss;
    }

    // Predation pressure from trophicPressure attribute (hunting / livestock proxy).
    if (def.role === 'herbivore' || def.role === 'aquatic') {
      const extraDeath =
        consumer.count * attrs.trophicPressure * 0.04 * dt;
      consumer.count = Math.max(0, consumer.count - extraDeath);
    }

    consumer.hunger = Math.min(1, Math.max(0, consumer.hunger + hungerDelta));
    void totalEaten;
  }

  // 3) Birth / decline + capacity clamp.
  for (const id of ALL_SPECIES) {
    const def = SPECIES_DEFS[id];
    if (def.role === 'flora') continue;
    const stock = stocks.get(id)!;
    const capacity = carryingCapacity(id, landCover, attrs);
    const fed = 1 - stock.hunger;
    const births = def.birthRate * fed * fed * stock.count * dt;
    const deaths =
      (def.deathRate + stock.hunger * 0.25 + attrs.pollution * 0.05) *
      stock.count *
      dt;
    stock.count = Math.max(0, stock.count + births - deaths);
    if (stock.count > capacity) {
      stock.count = capacity + (stock.count - capacity) * 0.85;
    }
  }

  const populations = ALL_SPECIES.map((id) => stocks.get(id)!);
  const simTime = session.simTime + dt;
  const samples = maybeSample(session.samples, simTime, populations, landCover);

  return {
    ...session,
    simTime,
    state: { populations, landCover },
    samples,
  };
}

function maybeSample(
  prev: SimSample[],
  simTime: number,
  populations: PopulationStock[],
  landCover: LandCover,
): SimSample[] {
  const last = prev[prev.length - 1];
  if (last && simTime - last.simTime < SAMPLE_INTERVAL) return prev;

  const record: SimSample = {
    simTime,
    populations: Object.fromEntries(
      populations.map((p) => [p.speciesId, p.count]),
    ),
    landCover: { ...landCover },
  };
  const next = [...prev, record];
  return next.length > MAX_SAMPLES ? next.slice(next.length - MAX_SAMPLES) : next;
}

/**
 * Advance simulation by wall/render `dt`, running zero or more {@link FIXED_DT} steps.
 * Deterministic for a given session seed + attribute history when dt scheduling matches.
 */
export function tick(session: GameSession, dt: number): GameSession {
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 1) : 0;
  let acc = session.timeAccumulator + safeDt;
  let current = session;
  let steps = 0;

  while (acc >= FIXED_DT && steps < MAX_STEPS_PER_TICK) {
    current = step({ ...current, timeAccumulator: 0 });
    acc -= FIXED_DT;
    steps += 1;
  }

  return { ...current, timeAccumulator: acc };
}

/** Snapshot populations as a plain record for insights UI. */
export function populationCounts(state: EcosystemState): Record<SpeciesId, number> {
  const out = {} as Record<SpeciesId, number>;
  for (const stock of state.populations) {
    out[stock.speciesId] = stock.count;
  }
  return out;
}
