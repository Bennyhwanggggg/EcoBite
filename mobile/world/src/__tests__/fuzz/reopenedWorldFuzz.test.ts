import { describe, expect, it, vi } from 'vitest';

import type { AttributeVector } from '../../attributes/types';
import {
  advanceSessionToWallClock,
  ANIMAL_SPECIES,
  catchUpHeadCount,
  createSession,
  deserializeSession,
  FIXED_DT,
  isWaterBiome,
  setAttributes,
  speciesCarryingCapacity,
  STARVATION_HUNGER_THRESHOLD,
  step,
  sustainableHeadCount,
  type AnimalSpeciesId,
  type GameSession,
} from '../../sim';
import { explainHealthLoss } from '../helpers/healthLossAudit';
import {
  REOPENED_WORLD_AWAY_SECONDS,
  REOPENED_WORLD_SAVED_ANIMALS,
  reopenedWorldSave,
  reopenedWorldSavedCover,
} from '../helpers/reopenedWorldSave';

const STEPS_PER_MINUTE = Math.round(60 / FIXED_DT);

function countBySpecies(session: GameSession): Map<AnimalSpeciesId, number> {
  const counts = new Map<AnimalSpeciesId, number>();
  for (const e of session.state.entities) counts.set(e.speciesId, (counts.get(e.speciesId) ?? 0) + 1);
  return counts;
}

function capacity(session: GameSession, speciesId: AnimalSpeciesId): number {
  const { state } = session;
  return speciesCarryingCapacity(
    speciesId,
    state.landCover,
    session.effectiveAttributes,
    state.pondState,
    state.marineState,
    state.floraStands,
    state.terrain,
  );
}

function sustainable(session: GameSession, speciesId: AnimalSpeciesId): number {
  return sustainableHeadCount(capacity(session, speciesId));
}

/**
 * What time away leaves of a species that held `held` animals: it loses the animals beyond
 * what its habitat feeds, and gains animals only up to the head-count a birth or a migrant
 * would add to in play, which asks for a little capacity to spare.
 */
function settledAfterAway(session: GameSession, held: number, speciesId: AnimalSpeciesId): number {
  return catchUpHeadCount(held, capacity(session, speciesId));
}

type PlayLog = {
  session: GameSession;
  /** Lowest head-count each species reached. */
  lowest: Map<AnimalSpeciesId, number>;
  /** Animals per minute mark, starting with the count before play. */
  totals: number[];
  starved: number;
  eaten: number;
  /** Starvation deaths in a species that was within what its habitat feeds. */
  starvedWithinCapacity: string[];
  /** Health lost by an animal no predator was touching, off lava and not starving. */
  unexplainedHealthLoss: string[];
};

/** Live play at the fixed step, watching every animal on every step. */
async function play(start: GameSession, minutes: number): Promise<PlayLog> {
  let session = start;
  const lowest = countBySpecies(session);
  const totals = [session.state.entities.length];
  const log: PlayLog = {
    session,
    lowest,
    totals,
    starved: 0,
    eaten: 0,
    starvedWithinCapacity: [],
    unexplainedHealthLoss: [],
  };
  // Seconds since each species was last above its sustainable head-count.
  const sinceOverCapacity = new Map<AnimalSpeciesId, number>();
  let previous = new Map(session.state.entities.map((e) => [e.id, e]));

  for (let i = 1; i <= minutes * STEPS_PER_MINUTE; i += 1) {
    if (i % 20 === 1) {
      // Once a simulated second: which species are above what their habitat feeds.
      const before = countBySpecies(session);
      for (const id of ANIMAL_SPECIES) {
        const over = (before.get(id) ?? 0) > sustainable(session, id);
        sinceOverCapacity.set(id, over ? 0 : (sinceOverCapacity.get(id) ?? 1e9) + 1);
      }
      // Let the test runner breathe during a long run.
      if (i % 200 === 1) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const beforeStep = session;
    session = step(session);
    const now = new Map(session.state.entities.map((e) => [e.id, e]));

    for (const [id, was] of previous) {
      const is = now.get(id);
      const starving = was.hunger >= STARVATION_HUNGER_THRESHOLD - 0.01;
      if (!is) {
        if (starving && was.health < 0.2) {
          log.starved += 1;
          // An animal that was pushed out of its food keeps starving for a while after
          // the species is back within capacity, so allow for the time that takes.
          if ((sinceOverCapacity.get(was.speciesId) ?? 1e9) > 90) {
            log.starvedWithinCapacity.push(`${id} at ${(i * FIXED_DT).toFixed(0)}s`);
          }
        } else {
          log.eaten += 1;
        }
        continue;
      }
      if (is.health < was.health - 1e-9 && explainHealthLoss(beforeStep, was, is) === null) {
        log.unexplainedHealthLoss.push(
          `${id} lost ${(was.health - is.health).toFixed(4)} at ${(i * FIXED_DT).toFixed(2)}s`,
        );
      }
    }
    previous = now;

    if (i % 20 === 0) {
      const counts = countBySpecies(session);
      for (const id of ANIMAL_SPECIES) {
        lowest.set(id, Math.min(lowest.get(id) ?? 0, counts.get(id) ?? 0));
      }
    }
    if (i % STEPS_PER_MINUTE === 0) totals.push(session.state.entities.length);
  }
  log.session = session;
  return log;
}

const HEAVY: AttributeVector = {
  landIntensity: 0.92, waterDemand: 0.85, trophicPressure: 0.88,
  pollution: 0.78, recovery: 0.1, energy: 0.55,
};
const PLANT_FORWARD: AttributeVector = {
  landIntensity: 0.12, waterDemand: 0.22, trophicPressure: 0.08,
  pollution: 0.06, recovery: 0.94, energy: 0.92,
};

describe('Fuzz Suite 6: a reopened world keeps its species', () => {
  it('reopens the simulator save after 2.26 days at what its habitat feeds, and holds it through four minutes of play', async () => {
    const saved = deserializeSession(reopenedWorldSave());
    expect(saved.state.entities).toHaveLength(29);
    for (const [speciesId, count] of Object.entries(REOPENED_WORLD_SAVED_ANIMALS)) {
      expect(countBySpecies(saved).get(speciesId as AnimalSpeciesId) ?? 0, speciesId).toBe(count);
    }

    // Loading moved the terrain onto the current rules. That is not what cost the species:
    // it touched 34 tiles, kept every elevation, and turned no water into land or back.
    const savedCover = reopenedWorldSavedCover();
    const changes = new Map<string, number>();
    saved.state.terrain.tiles.forEach((tile, i) => {
      if (tile.biome === savedCover[i]) return;
      const key = `${savedCover[i]}>${tile.biome}`;
      changes.set(key, (changes.get(key) ?? 0) + 1);
      expect(isWaterBiome(tile.biome), key).toBe(isWaterBiome(savedCover[i]!));
    });
    expect([...changes.values()].reduce((a, b) => a + b, 0)).toBe(34);
    expect(changes.get('forest>grass')).toBe(21);

    const anchor = saved.lastSimulatedAtMs!;
    const nowMs = anchor + REOPENED_WORLD_AWAY_SECONDS * 1000;
    // The catch-up folds its remaining substeps into one when it runs out of CPU time.
    // Drive its clock by hand: a fast device finishes every substep, a slow one folds at once.
    const reopen = (msPerClockRead: number) => {
      let clock = 0;
      const spy = vi.spyOn(performance, 'now').mockImplementation(() => (clock += msPerClockRead));
      try {
        return advanceSessionToWallClock(saved, { lastSimulatedAtMs: anchor, nowMs });
      } finally {
        spy.mockRestore();
      }
    };
    const fast = reopen(0);
    const slow = reopen(40);
    expect(slow.integratedSubsteps).toBeLessThan(fast.integratedSubsteps);
    const reopened = fast.session;

    // A slow device reopens the same world: each species at what its habitat feeds, and
    // the totals within a couple of animals (it integrates plants and water more coarsely).
    const held = countBySpecies(saved);
    for (const id of ANIMAL_SPECIES) {
      expect(countBySpecies(slow.session).get(id) ?? 0, `slow device, ${id}`).toBe(
        settledAfterAway(slow.session, held.get(id) ?? 0, id),
      );
    }
    expect(
      Math.abs(slow.session.state.entities.length - reopened.state.entities.length),
    ).toBeLessThanOrEqual(2);

    // That number is what the habitat feeds, species by species, or one under it for a
    // species whose capacity is less than the margin past a rounding edge: one wolf at 1.55,
    // which feeds two from 1.6.
    const loaded = countBySpecies(reopened);
    for (const id of ANIMAL_SPECIES) {
      expect(loaded.get(id) ?? 0, id).toBe(settledAfterAway(reopened, held.get(id) ?? 0, id));
      expect(loaded.get(id) ?? 0, id).toBeLessThanOrEqual(sustainable(reopened, id));
      expect(loaded.get(id) ?? 0, id).toBeGreaterThanOrEqual(sustainable(reopened, id) - 1);
    }
    expect(loaded.get('wolf')).toBe(1);
    const loadedTotal = reopened.state.entities.length;
    expect(loadedTotal).toBeGreaterThan(100);

    // Before the fix this world fell to about half its loaded count within four minutes
    // (116 to 62 on the simulator) and nine species went to zero.
    const log = await play({ ...reopened, lastSimulatedAtMs: nowMs, localHour: 12 }, 4);
    const lost = ANIMAL_SPECIES.filter((id) => (loaded.get(id) ?? 0) > 0 && log.lowest.get(id) === 0);
    expect(lost).toEqual([]);
    // Predators take the prey above each species' refuge in the first minute or so
    // (120 to about 110 here), and the world holds from there.
    expect(Math.min(...log.totals)).toBeGreaterThanOrEqual(loadedTotal * 0.85);
    expect(log.totals[log.totals.length - 1]).toBeGreaterThanOrEqual(loadedTotal * 0.87);
    expect(log.starved).toBe(0);
    expect(log.starvedWithinCapacity).toEqual([]);
    expect(log.unexplainedHealthLoss).toEqual([]);
    // Predation still happens; it just no longer empties the world.
    expect(log.eaten).toBeGreaterThan(20);
  }, 120_000);

  it('refills a world the old rules had emptied, when it is opened with no time away', async () => {
    // The same save, opened at once: 29 animals, 16 of 23 species gone.
    const saved = deserializeSession(reopenedWorldSave());
    const savedCounts = countBySpecies(saved);
    const missing = ANIMAL_SPECIES.filter((id) => !savedCounts.get(id) && sustainable(saved, id) > 0);
    expect(missing.length).toBeGreaterThanOrEqual(15);

    const log = await play({ ...saved, localHour: 12 }, 3);
    const after = countBySpecies(log.session);
    // Every species the habitat feeds is back, arriving one animal at a time.
    for (const id of ANIMAL_SPECIES) {
      if (sustainable(log.session, id) > 0) expect(after.get(id) ?? 0, id).toBeGreaterThan(0);
    }
    for (let m = 1; m < log.totals.length; m += 1) {
      expect(log.totals[m]!, `minute ${m}`).toBeGreaterThanOrEqual(log.totals[m - 1]!);
      expect(log.totals[m]! - log.totals[m - 1]!, `minute ${m}`).toBeLessThanOrEqual(40);
    }
    // 29 to about 83 in three minutes here.
    expect(log.totals[log.totals.length - 1]).toBeGreaterThanOrEqual(70);
    expect(log.starved).toBe(0);
    expect(log.unexplainedHealthLoss).toEqual([]);
  }, 120_000);

  it('holds every species of a new world through minutes of play, on two seeds', async () => {
    for (const [seed, minutes] of [[20261128, 4], [4242, 2]] as const) {
      const start = createSession(seed);
      expect(countBySpecies(start).size, `seed ${seed}`).toBe(ANIMAL_SPECIES.length);

      const log = await play({ ...start, lastSimulatedAtMs: 1_796_000_000_000, localHour: 12 }, minutes);
      const lost = ANIMAL_SPECIES.filter((id) => log.lowest.get(id) === 0);
      expect(lost, `seed ${seed}`).toEqual([]);
      expect(Math.min(...log.totals), `seed ${seed}`).toBeGreaterThanOrEqual(log.totals[0]! * 0.8);
      expect(log.starvedWithinCapacity, `seed ${seed}`).toEqual([]);
      expect(log.unexplainedHealthLoss, `seed ${seed}`).toEqual([]);
      expect(log.eaten, `seed ${seed}`).toBeGreaterThan(10);
    }
  }, 180_000);

  it('still thins wildlife gradually under a heavy diet, by starvation, and lets it return under a plant-forward one', async () => {
    const start: GameSession = { ...createSession(20261128), lastSimulatedAtMs: 1_796_000_000_000, localHour: 12 };

    const heavy = await play(setAttributes(start, HEAVY), 4);
    const before = heavy.totals[0]!;
    const after = heavy.totals[heavy.totals.length - 1]!;
    expect(after).toBeLessThan(before * 0.75);
    expect(heavy.starved).toBeGreaterThan(5);
    // Spread over minutes, even for the harshest swing the app can make: no single minute
    // takes more than a third of the animals that started it.
    for (let m = 1; m < heavy.totals.length; m += 1) {
      expect(heavy.totals[m]!, `minute ${m}`).toBeGreaterThanOrEqual(heavy.totals[m - 1]! * (2 / 3));
    }
    // What is left is at least what the poorer habitat feeds; the rest are still starving.
    const fed = ANIMAL_SPECIES.reduce((sum, id) => sum + sustainable(heavy.session, id), 0);
    expect(after).toBeGreaterThanOrEqual(fed);
    expect(heavy.unexplainedHealthLoss).toEqual([]);

    const recovery = await play(setAttributes(heavy.session, PLANT_FORWARD), 3);
    expect(recovery.totals[recovery.totals.length - 1]).toBeGreaterThan(after * 1.3);
    expect(recovery.unexplainedHealthLoss).toEqual([]);
    // It comes back over minutes too. Over ten runs with the random state nudged, the most
    // gained in any one minute was 17 to 31. Plant eaters beyond what the habitat feeds now
    // starve as hunters do, so the heavy diet leaves about 57 animals where it left about 62,
    // and recovery has a few more to bring back.
    for (let m = 1; m < recovery.totals.length; m += 1) {
      expect(recovery.totals[m]! - recovery.totals[m - 1]!, `minute ${m}`).toBeLessThanOrEqual(36);
    }
  }, 240_000);
});
