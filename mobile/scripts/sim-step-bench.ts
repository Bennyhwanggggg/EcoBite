/**
 * Cost of one simulation step, and how it grows with land animals.
 *
 * From mobile/:
 *   npx vite-node scripts/sim-step-bench.ts
 *
 * Times the 20 Hz sim step on a new world as generated, and on the same world with extra
 * land animals added, then reports the fixed part and the part each land animal adds.
 * Milliseconds on a phone are about double a desktop or CI machine.
 */
import { performance } from 'node:perf_hooks';

import {
  createAnimalEntity,
  createSession,
  isHabitableForSpecies,
  SPECIES_DEFS,
  step,
  type AnimalSpeciesId,
  type GameSession,
} from '../world/src/sim';

const SEED = 20261128;
const WARM_STEPS = 200;
const TIMED_STEPS = 400;
const REPEATS = 7;
const EXTRA_LAND: readonly AnimalSpeciesId[] = ['rabbit', 'deer', 'fox', 'wolf', 'bear'];

function landCount(session: GameSession): number {
  return session.state.entities.filter((e) => e.domain === 'terrestrial').length;
}

function withExtraLandAnimals(session: GameSession, extra: number): GameSession {
  const { terrain } = session.state;
  const added = [];
  for (let i = 0; i < extra; i += 1) {
    const speciesId = EXTRA_LAND[i % EXTRA_LAND.length]!;
    const homes = terrain.tiles.filter((t) =>
      isHabitableForSpecies(speciesId, SPECIES_DEFS[speciesId].domain, t, terrain),
    );
    const tile = homes[(i * 37 + 11) % homes.length]!;
    added.push(
      createAnimalEntity({
        id: `bench-${speciesId}-${i}`,
        speciesId,
        x: tile.x,
        z: tile.z,
        terrain,
        hunger: 0.2 + (i % 5) * 0.08,
        sex: i % 2 === 0 ? 'female' : 'male',
      }),
    );
  }
  return { ...session, state: { ...session.state, entities: [...session.state.entities, ...added] } };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

function timeSteps(extra: number): { ms: number; land: number; animals: number } {
  const perRepeat: number[] = [];
  let land = 0;
  let animals = 0;
  for (let r = 0; r < REPEATS; r += 1) {
    let session = createSession(SEED);
    for (let i = 0; i < WARM_STEPS; i += 1) session = step(session);
    session = withExtraLandAnimals(session, extra);
    let landSum = 0;
    let animalSum = 0;
    const start = performance.now();
    for (let i = 0; i < TIMED_STEPS; i += 1) {
      session = step(session);
      landSum += landCount(session);
      animalSum += session.state.entities.length;
    }
    perRepeat.push((performance.now() - start) / TIMED_STEPS);
    land = landSum / TIMED_STEPS;
    animals = animalSum / TIMED_STEPS;
  }
  return { ms: median(perRepeat), land, animals };
}

// Warm the JIT on the whole path before anything is timed.
timeSteps(30);

const base = timeSteps(0);
const more = timeSteps(30);
const most = timeSteps(60);
const perLandAnimalMs = (most.ms - base.ms) / Math.max(1, most.land - base.land);
const fixedMs = base.ms - perLandAnimalMs * base.land;

const row = (label: string, r: { ms: number; land: number; animals: number }) =>
  `${label}: ${r.ms.toFixed(3)} ms a step with ${r.land.toFixed(1)} land animals (${r.animals.toFixed(0)} animals in all)`;

console.log(row('As generated', base));
console.log(row('Plus 30 land animals', more));
console.log(row('Plus 60 land animals', most));
console.log(`Each land animal adds ${(perLandAnimalMs * 1000).toFixed(1)} µs a step`);
console.log(`Step with no land animals: ${fixedMs.toFixed(3)} ms`);
console.log(
  `Step for 50 land animals: ${(fixedMs + perLandAnimalMs * 50).toFixed(3)} ms; for 21: ${(fixedMs + perLandAnimalMs * 21).toFixed(3)} ms`,
);
