import { describe, expect, it, vi } from 'vitest';

import type { AttributeVector } from '../../attributes/types';
import {
  COMMON_PLANT_COUNT,
  FOOD_PLANT_FLOOR,
  FOOD_PLANT_PULSE_SEC,
  FOOD_PLANT_SPECIES,
  TOP_UP_SPROUT_GROWTH,
  TOP_UP_SPROUT_HEALTH,
} from '../../sim/flora';
import {
  advanceSessionToWallClock,
  ANIMAL_SPECIES,
  OPENING_LOOK_MIN_SEC,
  PAUSE_MAX_SEC,
  breedingIntervalSec,
  catchUpHeadCount,
  createSession,
  deserializeSession,
  digestSec,
  FIXED_DT,
  isWaterBiome,
  LAND_FAUNA_SPECIES,
  preyRefugeCount,
  serializeSession,
  setAttributes,
  shelteredCount,
  SPECIES_BEHAVIOUR,
  SPECIES_DEFS,
  stageHunt,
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
/** The most animals a recovering world gains in one minute, as a share of those it feeds. */
const MOST_RETURNING_IN_A_MINUTE = 0.2;
/** The most animals an emptied world gains in one minute, as a share of those it feeds. */
const MOST_ARRIVING_IN_A_MINUTE = 0.28;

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

const NEWER_LAND_ANIMALS = new Set<string>(LAND_FAUNA_SPECIES);

/**
 * What time away leaves of a species that held `held` animals: it loses the animals beyond
 * what its habitat feeds, and gains animals only up to the head-count a birth or a migrant
 * would add to in play, which asks for a little capacity to spare. It never founds a
 * population of the newer land animals: those first reach a world in play.
 */
function settledAfterAway(session: GameSession, held: number, speciesId: AnimalSpeciesId): number {
  if (NEWER_LAND_ANIMALS.has(speciesId) && held === 0) return 0;
  return catchUpHeadCount(held, capacity(session, speciesId));
}

type PlayLog = {
  session: GameSession;
  /** Lowest head-count each species reached. */
  lowest: Map<AnimalSpeciesId, number>;
  /** Animals per minute mark, starting with the count before play. */
  totals: number[];
  /** Animals the world feeds at each of those marks: every species' sustainable head-count. */
  fed: number[];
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
  const fedNow = (s: GameSession) => ANIMAL_SPECIES.reduce((sum, id) => sum + sustainable(s, id), 0);
  const fed = [fedNow(session)];
  const log: PlayLog = {
    session,
    lowest,
    totals,
    fed,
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
    if (i % STEPS_PER_MINUTE === 0) {
      totals.push(session.state.entities.length);
      fed.push(fedNow(session));
    }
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
      const settled = settledAfterAway(reopened, held.get(id) ?? 0, id);
      expect(loaded.get(id) ?? 0, id).toBe(settled);
      if (NEWER_LAND_ANIMALS.has(id)) continue;
      expect(settled, id).toBeLessThanOrEqual(sustainable(reopened, id));
      expect(settled, id).toBeGreaterThanOrEqual(sustainable(reopened, id) - 1);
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
    // Predation still happens, at a pace a watcher can follow: a handful of kills in four
    // minutes (15 here), where it was about forty before hunters digested a kill and a
    // birth waited for its place to stand open.
    expect(log.eaten).toBeGreaterThanOrEqual(5);
    expect(log.eaten).toBeLessThanOrEqual(24);

    // The save predates the newer land animals. None was there on reopening, and in four
    // minutes of play they have begun to arrive, a few at a time, without one starving.
    const arrived = LAND_FAUNA_SPECIES.filter((id) => (countBySpecies(log.session).get(id) ?? 0) > 0);
    expect(LAND_FAUNA_SPECIES.filter((id) => (loaded.get(id) ?? 0) > 0)).toEqual([]);
    expect(arrived.length).toBeGreaterThanOrEqual(6);
    for (const id of arrived) {
      expect(countBySpecies(log.session).get(id), id).toBeLessThanOrEqual(sustainable(log.session, id));
    }
  }, 120_000);

  it('refills a world the old rules had emptied, when it is opened with no time away', async () => {
    // The same save, opened at once: 29 animals, 16 of 23 species gone.
    const saved = deserializeSession(reopenedWorldSave());
    const savedCounts = countBySpecies(saved);
    const missing = ANIMAL_SPECIES.filter((id) => !savedCounts.get(id) && sustainable(saved, id) > 0);
    expect(missing.length).toBeGreaterThanOrEqual(15);

    const log = await play({ ...saved, localHour: 12 }, 3);
    const after = countBySpecies(log.session);
    // Every species the world had held and the habitat feeds is back, arriving one animal at
    // a time. The newer land animals take their turns after that, and are not all in yet.
    for (const id of ANIMAL_SPECIES) {
      if (NEWER_LAND_ANIMALS.has(id)) continue;
      if (sustainable(log.session, id) > 0) expect(after.get(id) ?? 0, id).toBeGreaterThan(0);
    }
    // It fills over minutes: no minute brings in more than 28% of the animals the world
    // feeds by the end of it. A share and not a count, because every missing species is
    // sent its own migrants, so the count grows with the species list. On each of ten runs
    // with the random state nudged the largest minute was the first, 23% (34 animals of 148
    // fed): the migrants. After it a minute brings 5% to 7%, by births.
    for (let m = 1; m < log.totals.length; m += 1) {
      // A minute may end an animal or two down, when a hunter makes a kill and no birth is due.
      const arrived = log.totals[m]! - log.totals[m - 1]!;
      expect(arrived, `minute ${m}`).toBeGreaterThanOrEqual(-3);
      expect(arrived / log.fed[m]!, `minute ${m}: ${arrived} of ${log.fed[m]} fed`).toBeLessThanOrEqual(
        MOST_ARRIVING_IN_A_MINUTE,
      );
    }
    // 29 to about 60 in three minutes here: a pair of every species, by migrants.
    const atThree = log.totals[log.totals.length - 1]!;
    expect(atThree).toBeGreaterThanOrEqual(55);
    expect(log.starved).toBe(0);
    expect(log.unexplainedHealthLoss).toEqual([]);

    // From there it regrows by births, a few animals a minute and not a rush: about 69 at
    // six minutes, where the old pace had 83 at three.
    const more = await play(log.session, 3);
    const atSix = more.totals[more.totals.length - 1]!;
    expect(atSix).toBeGreaterThanOrEqual(atThree + 4);
    expect(atSix).toBeLessThanOrEqual(atThree + 25);
    expect(more.starved).toBe(0);
    for (const id of ANIMAL_SPECIES) {
      if (sustainable(more.session, id) > 0) {
        expect(countBySpecies(more.session).get(id) ?? 0, id).toBeGreaterThan(0);
      }
    }
  }, 180_000);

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
      // Hunts end in kills, a few a minute at most (9 in four minutes and 7 in two here,
      // where the old pace had about 30 and 20).
      expect(log.eaten, `seed ${seed}`).toBeGreaterThanOrEqual(3);
      expect(log.eaten, `seed ${seed}`).toBeLessThanOrEqual(minutes * 6);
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
    // takes more than two fifths of the animals that started it. With the first 23 species
    // it was a third. The newer animals' pairs are the first groups the poorer land stops
    // feeding: over eight runs with the random state nudged the worst minute kept 64% to
    // 71% of its animals (104 to 73 here).
    for (let m = 1; m < heavy.totals.length; m += 1) {
      expect(heavy.totals[m]!, `minute ${m}`).toBeGreaterThanOrEqual(heavy.totals[m - 1]! * 0.6);
    }
    // No species is thinned below what starvation and hunting may leave of it: what the
    // poorer habitat feeds, or its refuge, which hunters leave alone, or what it started
    // with, whichever is fewest. The total
    // is not compared with what the habitat feeds, because the moon jellyfish are fed
    // more under this diet (17 where 6 live) and reach it one birth at a time.
    const started = countBySpecies(start);
    const left = countBySpecies(heavy.session);
    for (const id of ANIMAL_SPECIES) {
      const floor = Math.min(
        started.get(id) ?? 0,
        preyRefugeCount(capacity(heavy.session, id)),
        sustainable(heavy.session, id),
      );
      expect(left.get(id) ?? 0, id).toBeGreaterThanOrEqual(floor);
    }
    // Leaving the jellyfish out, what is left is at least what the poorer habitat feeds;
    // the rest are still starving.
    const thinning = ANIMAL_SPECIES.filter((id) => id !== 'moon_jellyfish');
    const fed = thinning.reduce((sum, id) => sum + sustainable(heavy.session, id), 0);
    const kept = thinning.reduce((sum, id) => sum + (left.get(id) ?? 0), 0);
    expect(kept).toBeGreaterThanOrEqual(fed);
    expect(heavy.unexplainedHealthLoss).toEqual([]);

    const recovery = await play(setAttributes(heavy.session, PLANT_FORWARD), 3);
    expect(recovery.totals[recovery.totals.length - 1]).toBeGreaterThan(after * 1.3);
    expect(recovery.unexplainedHealthLoss).toEqual([]);
    // It comes back over minutes too: no minute brings back more than 20% of the animals
    // the world feeds by the end of it. The bound is a share and not a count because what
    // comes back scales with the species there are to come back: each species that is short
    // is sent its own migrants. Over ten runs with the random state nudged, the largest
    // minute was 12% to 15% (21 to 26 animals of about 175 fed), and later minutes 2% to 6%.
    // Before a birth waited for its place to stand open it was 20% to 25%.
    for (let m = 1; m < recovery.totals.length; m += 1) {
      const gained = recovery.totals[m]! - recovery.totals[m - 1]!;
      expect(gained / recovery.fed[m]!, `minute ${m}: ${gained} of ${recovery.fed[m]} fed`).toBeLessThanOrEqual(
        MOST_RETURNING_IN_A_MINUTE,
      );
    }
  }, 240_000);
});

/**
 * The save caught up after its time away, as a fast device does it. The catch-up folds its
 * remaining steps into one when it runs out of CPU time, so the clock it reads is held
 * still: otherwise a slow runner reopens a slightly different world.
 */
function reopenedAfter(saved: GameSession, awaySec: number): GameSession {
  const anchor = saved.lastSimulatedAtMs!;
  const spy = vi.spyOn(performance, 'now').mockImplementation(() => 0);
  try {
    return advanceSessionToWallClock(saved, { lastSimulatedAtMs: anchor, nowMs: anchor + awaySec * 1000 }).session;
  } finally {
    spy.mockRestore();
  }
}

describe('Fuzz Suite 6B: predation and regrowth are gradual in the simulator save', () => {
  it('takes a few animals a minute, no herd faster than it breeds, and lets no birth follow a kill closely', async () => {
    const saved = deserializeSession(reopenedWorldSave());
    let session: GameSession = {
      ...reopenedAfter(saved, REOPENED_WORLD_AWAY_SECONDS),
      lastSimulatedAtMs: saved.lastSimulatedAtMs! + REOPENED_WORLD_AWAY_SECONDS * 1000,
      localHour: 12,
    };

    // Hunters come back from time away part way through digesting a meal, each by its own
    // share, so they are not all hungry in the first minute.
    const hunters = session.state.entities.filter((e) => SPECIES_BEHAVIOUR[e.speciesId].hunt);
    expect(hunters.length).toBeGreaterThan(25);
    for (const e of hunters) {
      expect(e.digestTimer ?? 0, e.id).toBeGreaterThanOrEqual(0);
      expect(e.digestTimer ?? 0, e.id).toBeLessThan(digestSec(e.speciesId));
    }
    expect(hunters.filter((e) => (e.digestTimer ?? 0) > 60).length).toBeGreaterThan(hunters.length / 3);

    const WINDOW_MIN = 4;
    const WINDOWS = 3;
    const started = countBySpecies(session);
    const lowest = new Map(started);
    const lastKillAt = new Map<AnimalSpeciesId, number>();
    const lastBirthAt = new Map<AnimalSpeciesId, number>();
    const lastMealAt = new Map<string, number>();
    const problems: string[] = [];
    const t0 = session.simTime;
    let births = 0;
    let starved = 0;
    const perWindow: Map<AnimalSpeciesId, number>[] = [];

    for (let w = 0; w < WINDOWS; w += 1) {
      const eaten = new Map<AnimalSpeciesId, number>();
      // What each species could lose in the window: the animals above its refuge when it
      // began, and the births its breeding interval allows in that time. Three births fit
      // in four minutes at a 96-second interval when the first comes early, so it rounds up.
      const allowance = new Map<AnimalSpeciesId, number>();
      const now = countBySpecies(session);
      for (const id of ANIMAL_SPECIES) {
        const cap = capacity(session, id);
        const surplus = Math.max(0, (now.get(id) ?? 0) - preyRefugeCount(cap));
        allowance.set(id, surplus + Math.ceil((WINDOW_MIN * 60) / breedingIntervalSec(id)));
      }
      for (let i = 0; i < WINDOW_MIN * STEPS_PER_MINUTE; i += 1) {
        const before = session;
        session = step(session);
        const t = session.simTime - t0;
        const was = new Map(before.state.entities.map((e) => [e.id, e]));
        const is = new Set(session.state.entities.map((e) => e.id));
        const hadCarcass = new Set((before.state.carcasses ?? []).map((c) => c.id));
        for (const c of session.state.carcasses ?? []) {
          if (hadCarcass.has(c.id)) continue;
          eaten.set(c.speciesId, (eaten.get(c.speciesId) ?? 0) + 1);
          lastKillAt.set(c.speciesId, t);
        }
        for (const e of before.state.entities) {
          if (!is.has(e.id) && e.hunger >= STARVATION_HUNGER_THRESHOLD - 0.01) starved += 1;
        }
        for (const e of session.state.entities) {
          const prior = was.get(e.id);
          if (!prior) {
            if (e.age >= 1) {
              // A migrant. It does not fill a place a hunter opened sooner than a birth would,
              // unless the species was gone.
              const sinceKill = t - (lastKillAt.get(e.speciesId) ?? -Infinity);
              const wasGone = !before.state.entities.some((o) => o.speciesId === e.speciesId);
              if (!wasGone && sinceKill < breedingIntervalSec(e.speciesId) - 0.1) {
                problems.push(`${e.speciesId} migrant ${sinceKill.toFixed(1)}s after one was killed`);
              }
              continue;
            }
            births += 1;
            const wait = breedingIntervalSec(e.speciesId);
            const sinceKill = t - (lastKillAt.get(e.speciesId) ?? -Infinity);
            const sinceBirth = t - (lastBirthAt.get(e.speciesId) ?? -Infinity);
            if (sinceKill < wait - 0.1) problems.push(`${e.speciesId} born ${sinceKill.toFixed(1)}s after one was killed (waits ${wait}s)`);
            if (sinceBirth < wait - 0.1) problems.push(`${e.speciesId} born ${sinceBirth.toFixed(1)}s after its last birth (waits ${wait}s)`);
            lastBirthAt.set(e.speciesId, t);
            continue;
          }
          if ((e.mealRemaining ?? 0) > 0 && !((prior.mealRemaining ?? 0) > 0)) {
            const sinceMeal = t - (lastMealAt.get(e.id) ?? -Infinity);
            if (sinceMeal < digestSec(e.speciesId)) {
              problems.push(`${e.id} made a kill ${sinceMeal.toFixed(0)}s after its last (digests ${digestSec(e.speciesId)}s)`);
            }
            lastMealAt.set(e.id, t);
          }
        }
        if (i % 20 === 0) {
          const c = countBySpecies(session);
          for (const id of ANIMAL_SPECIES) lowest.set(id, Math.min(lowest.get(id) ?? 0, c.get(id) ?? 0));
          if (i % 200 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
      perWindow.push(eaten);
      const total = [...eaten.values()].reduce((a, b) => a + b, 0);
      const label = `minutes ${w * WINDOW_MIN} to ${(w + 1) * WINDOW_MIN}: ${JSON.stringify(Object.fromEntries(eaten))}`;
      // Kills happen, a few a minute across the whole patch (14, 9 and 12 here; about 40
      // in each four minutes before).
      expect(total, label).toBeGreaterThanOrEqual(4);
      expect(total, label).toBeLessThanOrEqual(20);
      for (const [id, n] of eaten) {
        expect(n, `${id}, ${label}`).toBeLessThanOrEqual(allowance.get(id)!);
        // And never more than a kill a minute and a half from one species.
        expect(n / WINDOW_MIN, `${id} a minute, ${label}`).toBeLessThanOrEqual(1.5);
      }
    }

    expect(problems).toEqual([]);
    // The herds are being bred back as well as eaten.
    expect(births).toBeGreaterThanOrEqual(10);
    expect(starved).toBe(0);
    // The schools the watch saw emptied over and over: a third of the sardines in the
    // first four minutes at most, and fewer after.
    const sardines = perWindow.map((m) => m.get('sardine') ?? 0);
    expect(sardines[0]).toBeLessThanOrEqual(6);
    expect(sardines[1]! + sardines[2]!).toBeLessThanOrEqual(8);
    for (const id of ANIMAL_SPECIES) {
      if ((started.get(id) ?? 0) >= 2) expect(lowest.get(id), id).toBeGreaterThanOrEqual(2);
    }
  }, 240_000);

  it('starts hunting gradually whenever the save is opened or resumed, and shelters what time away added', async () => {
    const saved = deserializeSession(reopenedWorldSave());
    const anchor = saved.lastSimulatedAtMs!;
    const cap = (s: GameSession, id: AnimalSpeciesId) => capacity(s, id);
    /** Kills in each half minute of play, and migrants that came too soon after a kill. */
    const watch = async (start: GameSession, halfMinutes: number) => {
      let session = start;
      const per30: number[] = [];
      const tooSoon: string[] = [];
      const lastKillAt = new Map<AnimalSpeciesId, number>();
      const t0 = session.simTime;
      for (let w = 0; w < halfMinutes; w += 1) {
        let kills = 0;
        for (let i = 0; i < STEPS_PER_MINUTE / 2; i += 1) {
          const before = session;
          session = step(session);
          const t = session.simTime - t0;
          const hadCarcass = new Set((before.state.carcasses ?? []).map((c) => c.id));
          for (const c of session.state.carcasses ?? []) {
            if (hadCarcass.has(c.id)) continue;
            kills += 1;
            lastKillAt.set(c.speciesId, t);
          }
          if (session.state.entities.length > before.state.entities.length - kills) {
            const was = new Set(before.state.entities.map((e) => e.id));
            for (const e of session.state.entities) {
              if (was.has(e.id) || e.age < 1) continue;
              const sinceKill = t - (lastKillAt.get(e.speciesId) ?? -Infinity);
              const wasGone = !before.state.entities.some((o) => o.speciesId === e.speciesId);
              if (!wasGone && sinceKill < breedingIntervalSec(e.speciesId) - 0.1) {
                tooSoon.push(`${e.speciesId} migrant ${sinceKill.toFixed(1)}s after one was killed`);
              }
            }
          }
        }
        per30.push(kills);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      return { session, per30, tooSoon };
    };
    const shelteredIn = (s: GameSession) =>
      ANIMAL_SPECIES.reduce((sum, id) => sum + shelteredCount(s.state.sheltered, id), 0);
    const checkShelter = (s: GameSession, label: string) => {
      const counts = countBySpecies(s);
      for (const id of ANIMAL_SPECIES) {
        const aboveRefuge = Math.max(0, (counts.get(id) ?? 0) - preyRefugeCount(cap(s, id)));
        expect(shelteredCount(s.state.sheltered, id), `${id}, ${label}`).toBeLessThanOrEqual(aboveRefuge);
      }
    };

    // Opened after 2.26 days: every herd is back at what its habitat feeds, as it always
    // was, and the animals that brought it back are sheltered.
    const opened: GameSession = {
      ...reopenedAfter(saved, REOPENED_WORLD_AWAY_SECONDS),
      lastSimulatedAtMs: anchor + REOPENED_WORLD_AWAY_SECONDS * 1000,
      localHour: 12,
    };
    const held = countBySpecies(saved);
    for (const id of ANIMAL_SPECIES) {
      expect(countBySpecies(opened).get(id) ?? 0, id).toBe(settledAfterAway(opened, held.get(id) ?? 0, id));
    }
    checkShelter(opened, 'opened after 2.26 days');
    expect(shelteredIn(opened)).toBeGreaterThanOrEqual(10);

    const first = await watch(opened, 8);
    // The first half minute is like any other: 6 of 14 kills used to come in the first 24 s.
    expect(first.per30[0], `after 2.26 days: ${first.per30.join(',')}`).toBeLessThanOrEqual(3);
    expect(first.per30[0]! + first.per30[1]!, `after 2.26 days: ${first.per30.join(',')}`).toBeLessThanOrEqual(5);
    expect(Math.max(...first.per30), `after 2.26 days: ${first.per30.join(',')}`).toBeLessThanOrEqual(5);
    // Hunting does start, and the sheltered animals are let go one by one, not kept.
    expect(first.per30.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(4);
    expect(shelteredIn(first.session)).toBeLessThan(shelteredIn(opened));
    expect(first.tooSoon).toEqual([]);

    // The yardstick: six more minutes of play, with nothing sheltered by the end.
    const steady = await watch(first.session, 12);
    const steadyMost = Math.max(...steady.per30);
    expect(steadyMost).toBeLessThanOrEqual(5);
    expect(shelteredIn(steady.session)).toBe(0);
    expect(steady.tooSoon).toEqual([]);

    // That played world saved, and opened again after gaps from a glance away to a day.
    const blob = JSON.parse(JSON.stringify(serializeSession(steady.session)));
    let killsAfterOpening = 0;
    for (const gapSec of [5, 60, 300, 600, 86_400]) {
      const loaded = deserializeSession(blob);
      const before = countBySpecies(loaded);
      const again: GameSession = { ...reopenedAfter({ ...loaded, lastSimulatedAtMs: anchor }, gapSec), localHour: 12 };
      const label = `opened after ${gapSec}s`;
      checkShelter(again, label);
      // What the gap added to a herd is sheltered, up to what the herd has above its refuge.
      const after = countBySpecies(again);
      for (const id of ANIMAL_SPECIES) {
        const added = Math.max(0, (after.get(id) ?? 0) - (before.get(id) ?? 0));
        const aboveRefuge = Math.max(0, (after.get(id) ?? 0) - preyRefugeCount(cap(again, id)));
        expect(shelteredCount(again.state.sheltered, id), `${id}, ${label}`).toBe(Math.min(added, aboveRefuge));
      }
      if (gapSec < PAUSE_MAX_SEC) {
        // A pause: every animal stands where it stood, doing what it was doing.
        const stood = new Map(loaded.state.entities.map((e) => [e.id, e]));
        for (const e of again.state.entities) {
          const was = stood.get(e.id);
          // One that was eating a kill has had the meal finished for it.
          if (!was || (was.mealRemaining ?? 0) > 0) continue;
          expect([e.position.x, e.position.z, e.state, e.hunger], `${e.id}, ${label}`).toEqual([
            was.position.x,
            was.position.z,
            was.state,
            was.hunger,
          ]);
        }
      } else {
        // Time away: nothing is mid-hunt, mid-flight, mid-meal or courting, no hunter has
        // prey in its sights, and none hunts in its first six seconds.
        for (const e of again.state.entities) {
          expect(['hunt', 'flee', 'eat', 'mate'], `${e.id}, ${label}`).not.toContain(e.state);
          expect(e.targetEntityId ?? null, `${e.id}, ${label}`).toBeNull();
          if (SPECIES_BEHAVIOUR[e.speciesId].hunt) {
            expect(e.huntRestTimer, `${e.id}, ${label}`).toBeGreaterThanOrEqual(OPENING_LOOK_MIN_SEC);
          }
        }
      }
      const w = await watch(again, 4);
      const kills = `${label}: ${w.per30.join(',')}`;
      // The first half minute after opening is like any other half minute of play.
      expect(w.per30[0], kills).toBeLessThanOrEqual(Math.max(4, steadyMost));
      expect(w.per30[0]! + w.per30[1]!, kills).toBeLessThanOrEqual(6);
      expect(Math.max(...w.per30), kills).toBeLessThanOrEqual(5);
      expect(w.tooSoon, label).toEqual([]);
      killsAfterOpening += w.per30.reduce((a, b) => a + b, 0);

      if (gapSec === 600) {
        // Closed and opened again five seconds later: the sheltered animals stay sheltered.
        const twice = reopenedAfter(
          { ...deserializeSession(JSON.parse(JSON.stringify(serializeSession(again)))), lastSimulatedAtMs: anchor },
          5,
        );
        expect(shelteredIn(again)).toBeGreaterThanOrEqual(5);
        expect(twice.state.sheltered).toEqual(again.state.sheltered);
      }
    }
    // Across the five openings hunting went on at its usual pace: neither a burst nor a lull.
    expect(killsAfterOpening).toBeGreaterThanOrEqual(10);
    expect(killsAfterOpening).toBeLessThanOrEqual(50);
  }, 300_000);

  it('leaves a place a hunter opened in a herd of the save open for the breeding interval, and refills a herd that is gone at once', async () => {
    const saved = deserializeSession(reopenedWorldSave());
    const opened: GameSession = {
      ...reopenedAfter(saved, REOPENED_WORLD_AWAY_SECONDS),
      lastSimulatedAtMs: saved.lastSimulatedAtMs! + REOPENED_WORLD_AWAY_SECONDS * 1000,
      localHour: 12,
    };
    // The case seen in the save: a herd of three deer loses one and the two left are one
    // sex, so they cannot breed and a migrant is owed. It used to come 10.8 seconds after
    // the kill. Here the herd is made one sex and released from shelter, and a hunter is
    // put beside it.
    const prey: AnimalSpeciesId = 'deer';
    const hunter = ANIMAL_SPECIES.find(
      (id) =>
        SPECIES_DEFS[id].preySpecies.includes(prey) &&
        opened.state.entities.some((e) => e.speciesId === id && !e.juvenile),
    );
    expect(hunter).toBeDefined();
    const herd = opened.state.entities.filter((e) => e.speciesId === prey);
    expect(herd.length).toBeGreaterThan(preyRefugeCount(capacity(opened, prey)));
    const oneSex: GameSession = {
      ...opened,
      state: {
        ...opened.state,
        sheltered: {},
        entities: opened.state.entities.map((e) =>
          e.speciesId === prey ? { ...e, sex: 'male' as const, juvenile: false } : e,
        ),
      },
    };
    const staged = stageHunt(oneSex, { predator: hunter!, prey });
    expect(staged).not.toBeNull();

    const interval = breedingIntervalSec(prey);
    const STAGE_FOR_SEC = 180;
    // A species that cannot breed is sent a migrant this often (`MIGRATION_COOLDOWN_SEC`).
    const MIGRANT_EVERY_SEC = 18;
    let session = staged!.session;
    let killedAt: number | null = null;
    const arrivals: number[] = [];
    const t0 = session.simTime;
    for (let i = 0; i < (STAGE_FOR_SEC + interval + 60) / FIXED_DT; i += 1) {
      // A deer often gets away, so the hunter is put beside one again until it takes one.
      if (killedAt === null && i > 0 && i % Math.round(12 / FIXED_DT) === 0) {
        session = stageHunt(session, { predator: hunter!, prey, gapSim: 2 })?.session ?? session;
      }
      const before = session;
      session = step(session);
      const t = session.simTime - t0;
      const hadCarcass = new Set((before.state.carcasses ?? []).map((c) => c.id));
      if ((session.state.carcasses ?? []).some((c) => !hadCarcass.has(c.id) && c.speciesId === prey)) killedAt = t;
      const was = new Set(before.state.entities.map((e) => e.id));
      for (const e of session.state.entities) {
        if (e.speciesId === prey && !was.has(e.id) && e.age >= 1) arrivals.push(t);
      }
      if (killedAt !== null && arrivals.length > 0) break;
      if (killedAt === null && t > STAGE_FOR_SEC) break;
      if (i % 200 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(killedAt, 'the hunter took a deer').not.toBeNull();
    // The migrant comes, and not before a birth could have filled the place.
    expect(arrivals).toHaveLength(1);
    expect(arrivals[0]! - killedAt!).toBeGreaterThanOrEqual(interval - 0.1);
    expect(arrivals[0]! - killedAt!).toBeLessThan(interval + MIGRANT_EVERY_SEC + 1);

    // A herd that is gone is another matter: its first animal comes at the usual pace,
    // whatever was killed and when.
    const emptied: GameSession = {
      ...staged!.session,
      state: {
        ...staged!.session.state,
        sinceKill: { [prey]: 0 },
        entities: staged!.session.state.entities.filter((e) => e.speciesId !== prey),
      },
    };
    session = emptied;
    let backAt: number | null = null;
    for (let i = 0; i < 60 / FIXED_DT && backAt === null; i += 1) {
      session = step(session);
      if (session.state.entities.some((e) => e.speciesId === prey)) backAt = session.simTime - emptied.simTime;
    }
    expect(backAt).not.toBeNull();
    expect(backAt!).toBeLessThan(MIGRANT_EVERY_SEC * 2 + 1);
  }, 240_000);

  it.each([
    ['opened at once, with every place for a plant taken', 0, 13],
    ['opened after 2.26 days away, with open ground', REOPENED_WORLD_AWAY_SECONDS, 6],
  ] as const)('tops the home patch up to twelve fruiting plants over minutes, %s', async (_how, awaySec, minutes) => {
    const saved = deserializeSession(reopenedWorldSave());
    let session: GameSession = { ...(awaySec > 0 ? reopenedAfter(saved, awaySec) : saved), localHour: 12 };
    const food = (s: GameSession) => s.state.floraStands.filter((f) => FOOD_PLANT_SPECIES.includes(f.speciesId)).length;
    const kinds = (s: GameSession) => {
      const m = new Map<string, number>();
      for (const f of s.state.floraStands) m.set(f.speciesId, (m.get(f.speciesId) ?? 0) + 1);
      return m;
    };
    expect(session.state.foodPlantTopUp?.complete ?? false).toBe(false);
    // Time away plants no sprout of the top-up and lets no plant give way.
    expect(session.state.foodPlantTopUp?.gaveWay ?? 0).toBe(0);

    const t0 = session.simTime;
    const sproutAt: number[] = [];
    const sproutIds = new Set<string>();
    const sproutsLost: string[] = [];
    const gaveWay: { kind: string; ofThem: number; at: number }[] = [];
    let onOpenGround = 0;
    let completeAt = -1;
    let gaveWayAfterComplete = 0;

    for (let i = 0; i < minutes * STEPS_PER_MINUTE; i += 1) {
      const before = session;
      session = step(session);
      const t = session.simTime - t0;
      const had = new Map(before.state.floraStands.map((f) => [f.id, f]));
      const has = new Set(session.state.floraStands.map((f) => f.id));
      for (const f of session.state.floraStands) {
        // A sprout of the top-up starts at a set size and health. One that seeded itself
        // the ordinary way does not, and never takes a plant's place.
        if (had.has(f.id) || !FOOD_PLANT_SPECIES.includes(f.speciesId)) continue;
        const removedHere = before.state.floraStands.filter(
          (r) => !has.has(r.id) && r.gridX === f.gridX && r.gridY === f.gridY && !FOOD_PLANT_SPECIES.includes(r.speciesId),
        );
        if (f.growth !== TOP_UP_SPROUT_GROWTH || f.health !== TOP_UP_SPROUT_HEALTH) continue;
        sproutAt.push(t);
        sproutIds.add(f.id);
        const standingHere = before.state.floraStands.filter((r) => r.gridX === f.gridX && r.gridY === f.gridY);
        if (standingHere.length === 0) onOpenGround += 1;
        for (const r of removedHere) {
          gaveWay.push({ kind: r.speciesId, ofThem: kinds(before).get(r.speciesId) ?? 0, at: t });
          if (before.state.foodPlantTopUp?.complete) gaveWayAfterComplete += 1;
        }
      }
      for (const id of sproutIds) if (!has.has(id)) sproutsLost.push(`${id} at ${t.toFixed(0)}s`);
      for (const id of sproutsLost) sproutIds.delete(id.split(' ')[0]!);
      if (completeAt < 0 && session.state.foodPlantTopUp?.complete) completeAt = t;
      if (i % 200 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }

    const label = `sprouts at ${sproutAt.map((t) => t.toFixed(0)).join(', ')}s; gave way ${JSON.stringify(gaveWay)}; complete at ${completeAt.toFixed(0)}s`;
    // It reaches twelve, and it takes minutes to: one sprout every 45 seconds of play.
    expect(completeAt, label).toBeGreaterThan(0);
    expect(food(session), label).toBeGreaterThanOrEqual(FOOD_PLANT_FLOOR - 2);
    expect(sproutAt.length, label).toBeGreaterThanOrEqual(3);
    expect(sproutAt.length, label).toBeLessThanOrEqual(FOOD_PLANT_FLOOR + 2);
    for (let k = 1; k < sproutAt.length; k += 1) {
      expect(sproutAt[k]! - sproutAt[k - 1]!, label).toBeGreaterThanOrEqual(FOOD_PLANT_PULSE_SEC - 0.1);
    }
    if (awaySec === 0) expect(completeAt, label).toBeGreaterThan(4 * 60);

    // At most twelve established plants ever give way, each from a kind the patch has forty
    // or more of, and none once the top-up is complete.
    expect(gaveWay.length, label).toBeLessThanOrEqual(FOOD_PLANT_FLOOR);
    expect(session.state.foodPlantTopUp?.gaveWay, label).toBe(gaveWay.length);
    for (const g of gaveWay) expect(g.ofThem, `${g.kind}, ${label}`).toBeGreaterThanOrEqual(COMMON_PLANT_COUNT);
    expect(gaveWayAfterComplete, label).toBe(0);
    expect(gaveWay.filter((g) => g.at > completeAt), label).toEqual([]);
    // Open ground is taken first: with open ground about, almost nothing gives way.
    if (awaySec > 0) {
      expect(onOpenGround, label).toBeGreaterThanOrEqual(gaveWay.length);
      expect(gaveWay.length, label).toBeLessThanOrEqual(2);
    }
    // No plant gave way for a sprout that then died.
    expect(sproutsLost, label).toEqual([]);
  }, 240_000);
});
