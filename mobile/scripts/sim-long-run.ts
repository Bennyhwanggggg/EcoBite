/**
 * Long-run population report: how many of each species a new world holds as it is played.
 *
 * From mobile/:
 *   npx vite-node scripts/sim-long-run.ts [minutes] [seed ...]
 *
 * Plays each seed for the given minutes (default 20) on the default diet and prints the
 * head-count of every species at set times beside what its habitat feeds, then deaths by
 * cause and, where the build reports them, how the hunts went.
 */
import * as sim from '../world/src/sim';

const {
  ANIMAL_SPECIES,
  createSession,
  FIXED_DT,
  SPECIES_DEFS,
  speciesCarryingCapacity,
  STARVATION_HUNGER_THRESHOLD,
  step,
  sustainableHeadCount,
} = sim;
type GameSession = sim.GameSession;
type AnimalSpeciesId = sim.AnimalSpeciesId;

const telemetry = (sim as Record<string, unknown>).behaviourTelemetry as
  | Record<string, number>
  | undefined;
const resetTelemetry = (sim as Record<string, unknown>).resetBehaviourTelemetry as
  | (() => void)
  | undefined;

const minutes = Number(process.argv[2] ?? 20);
const seeds = process.argv.slice(3).map(Number).filter(Number.isFinite);
if (seeds.length === 0) seeds.push(20261128, 4242);
const marks = [0, 1, 2, 5, 10, 15, 20, 30, 45, 60].filter((m) => m <= minutes);

function counts(session: GameSession): Map<AnimalSpeciesId, number> {
  const out = new Map<AnimalSpeciesId, number>();
  for (const e of session.state.entities) out.set(e.speciesId, (out.get(e.speciesId) ?? 0) + 1);
  return out;
}

function fed(session: GameSession, id: AnimalSpeciesId): number {
  const { state } = session;
  return sustainableHeadCount(
    speciesCarryingCapacity(
      id,
      state.landCover,
      session.effectiveAttributes,
      state.pondState,
      state.marineState,
      state.floraStands,
      state.terrain,
    ),
  );
}

for (const seed of seeds) {
  resetTelemetry?.();
  let session = createSession(seed);
  const rows = new Map<AnimalSpeciesId, number[]>();
  for (const id of ANIMAL_SPECIES) rows.set(id, []);
  const totals: number[] = [];
  const lowest = new Map<AnimalSpeciesId, number>();
  let starved = 0;
  let eaten = 0;
  let other = 0;
  let born = 0;
  let arrived = 0;

  const record = () => {
    const c = counts(session);
    for (const id of ANIMAL_SPECIES) rows.get(id)!.push(c.get(id) ?? 0);
    totals.push(session.state.entities.length);
  };
  record();

  const stepsPerMinute = Math.round(60 / FIXED_DT);
  for (let minute = 1; minute <= minutes; minute += 1) {
    for (let i = 0; i < stepsPerMinute; i += 1) {
      const before = session;
      session = step(session);
      const now = new Set(session.state.entities.map((e) => e.id));
      const was = new Set(before.state.entities.map((e) => e.id));
      for (const e of before.state.entities) {
        if (now.has(e.id)) continue;
        if (e.hunger >= STARVATION_HUNGER_THRESHOLD - 0.01) starved += 1;
        else if (e.health > 0.2 || (e.lastAttackedTimer ?? 0) > 0) eaten += 1;
        else other += 1;
      }
      for (const e of session.state.entities) {
        if (was.has(e.id)) continue;
        if (e.age < 1) born += 1;
        else arrived += 1;
      }
      if (i % 20 === 0) {
        const c = counts(session);
        for (const id of ANIMAL_SPECIES) {
          lowest.set(id, Math.min(lowest.get(id) ?? Infinity, c.get(id) ?? 0));
        }
      }
    }
    if (marks.includes(minute)) record();
  }

  console.log(`\nSeed ${seed}, ${minutes} minutes of play on the default diet`);
  console.log(`| Species | Fed | ${marks.map((m) => `${m} min`).join(' | ')} | Lowest |`);
  console.log(`| --- | --- | ${marks.map(() => '---').join(' | ')} | --- |`);
  for (const id of ANIMAL_SPECIES) {
    const role = SPECIES_DEFS[id].preySpecies.length > 0 ? ' (hunter)' : '';
    console.log(
      `| ${id}${role} | ${fed(session, id)} | ${rows.get(id)!.join(' | ')} | ${lowest.get(id) ?? 0} |`,
    );
  }
  console.log(`| **All animals** | | ${totals.join(' | ')} | |`);
  const lost = ANIMAL_SPECIES.filter((id) => (lowest.get(id) ?? 0) === 0 && rows.get(id)![0]! > 0);
  console.log(`Species that reached zero at any time: ${lost.length === 0 ? 'none' : lost.join(', ')}`);
  console.log(
    `Deaths: ${eaten} eaten, ${starved} starved, ${other} other. Births: ${born}. Arrivals from beyond the patch: ${arrived}.`,
  );
  if (telemetry) {
    const t = telemetry;
    const ended = t.kills + t.lostPrey + t.gaveUpTired + t.timedOut + t.preyReachedRefuge;
    console.log(
      `Hunts: ${t.chasesStarted} started. ${t.kills} ended in a kill (${((100 * t.kills) / Math.max(1, ended)).toFixed(0)}%), ${t.lostPrey} lost the prey, ${t.gaveUpTired} gave up tired, ${t.timedOut} ran out of time, ${t.preyReachedRefuge} stopped because the prey species fell to its refuge count. ${t.woundingStrikes} bites wounded without killing. ${t.plantMeals} plant meals were eaten to the full.`,
    );
    console.log(
      `Kills per minute: ${(t.kills / minutes).toFixed(2)}. Looks around per animal per step: ${(t.perceptionScans / Math.max(1, totals.reduce((a, b) => a + b, 0) / totals.length) / t.steps).toFixed(2)}.`,
    );
  } else {
    console.log(`Kills per minute: ${(eaten / minutes).toFixed(2)}.`);
  }
}
