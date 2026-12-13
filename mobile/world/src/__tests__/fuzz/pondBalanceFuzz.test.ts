import { describe, expect, it, vi } from 'vitest';

import type { AttributeVector } from '../../attributes/types';
import { readStandingConditions } from '../../insights/standingNotices';
import {
  advanceSessionToWallClock,
  createSession,
  deserializeSession,
  FIXED_DT,
  FLORA_SPECIES_SPECS,
  growthHeadCount,
  setAttributes,
  SPENT_FLOATING_GROWTH,
  speciesCarryingCapacity,
  STARVATION_HUNGER_THRESHOLD,
  step,
  sustainableHeadCount,
  type GameSession,
} from '../../sim';
import { explainHealthLoss } from '../helpers/healthLossAudit';
import { reopenedWorldSave } from '../helpers/reopenedWorldSave';

const STEPS_PER_SECOND = Math.round(1 / FIXED_DT);
const HOUR_MS = 3_600_000;

const HEAVY_DIET: AttributeVector = {
  landIntensity: 0.92,
  waterDemand: 0.85,
  trophicPressure: 0.88,
  pollution: 0.78,
  recovery: 0.1,
  energy: 0.55,
};

const PLANT_FORWARD_DIET: AttributeVector = {
  landIntensity: 0.12,
  waterDemand: 0.22,
  trophicPressure: 0.08,
  pollution: 0.06,
  recovery: 0.94,
  energy: 0.92,
};

function newWorld(seed: number): GameSession {
  return { ...createSession(seed), lastSimulatedAtMs: 1_796_000_000_000, localHour: 12 };
}

/** The pond after `minutes` of play, on a run whose random draws differ from the others. */
async function pondAfter(
  start: GameSession,
  minutes: number,
  draws: number,
): Promise<{ cover: number; oxygen: number }> {
  let session: GameSession = {
    ...start,
    state: { ...start.state, rngState: (start.state.rngState ^ Math.imul(draws, 0x9e3779b9)) >>> 0 },
  };
  for (let i = 0; i < (minutes * 60) / FIXED_DT; i += 1) {
    session = step(session);
    // Let the test runner breathe during a long run.
    if (i % 200 === 199) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const pond = session.state.pondState;
  return { cover: pond.floatingCover, oxygen: pond.dissolvedOxygen };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

function fishCount(session: GameSession): number {
  return session.state.entities.filter((e) => e.speciesId === 'fish').length;
}

function fishCapacity(session: GameSession): number {
  const { state } = session;
  return speciesCarryingCapacity(
    'fish',
    state.landCover,
    session.effectiveAttributes,
    state.pondState,
    state.marineState,
    state.floraStands,
    state.terrain,
  );
}

function fishFed(session: GameSession): number {
  return sustainableHeadCount(fishCapacity(session));
}

function duckweedPatches(session: GameSession): number[] {
  return session.state.floraStands
    .filter((s) => s.speciesId === 'common_duckweed')
    .map((s) => s.growth);
}

function submergedStands(session: GameSession): number {
  return session.state.floraStands.filter(
    (s) => FLORA_SPECIES_SPECS[s.speciesId].layer === 'submerged_aquatic',
  ).length;
}

type PondLog = {
  session: GameSession;
  /** Pond oxygen at each minute mark, starting with the value before play. */
  oxygen: number[];
  cover: number[];
  fish: number[];
  lowestOxygen: number;
  highestCover: number;
  /** Largest change in oxygen and in floating cover across any ten seconds of play. */
  steepestOxygen: number;
  steepestCover: number;
  /** Seconds during which the low-oxygen notice condition held. */
  hypoxicSeconds: number;
  /** Duckweed patches on the pond at each second, starting with the count before play. */
  duckweed: number[];
  fishStarved: number;
  /** Health lost by any animal that no predator was touching, off lava and not starving. */
  unexplainedHealthLoss: string[];
};

/** Live play at the fixed step, reading the pond every second. */
async function watchPond(start: GameSession, minutes: number): Promise<PondLog> {
  let session = start;
  const log: PondLog = {
    session,
    oxygen: [session.state.pondState.dissolvedOxygen],
    cover: [session.state.pondState.floatingCover],
    fish: [fishCount(session)],
    lowestOxygen: session.state.pondState.dissolvedOxygen,
    highestCover: session.state.pondState.floatingCover,
    steepestOxygen: 0,
    steepestCover: 0,
    hypoxicSeconds: 0,
    duckweed: [duckweedPatches(session).length],
    fishStarved: 0,
    unexplainedHealthLoss: [],
  };
  let conditions = readStandingConditions(session);
  const recent: { oxygen: number; cover: number }[] = [];
  for (let second = 1; second <= minutes * 60; second += 1) {
    for (let i = 0; i < STEPS_PER_SECOND; i += 1) {
      const before = session;
      session = step(session);
      const after = new Map(session.state.entities.map((e) => [e.id, e]));
      for (const was of before.state.entities) {
        const is = after.get(was.id);
        if (!is) {
          if (was.speciesId === 'fish' && was.hunger >= STARVATION_HUNGER_THRESHOLD) {
            log.fishStarved += 1;
          }
        } else if (is.health < was.health - 1e-9 && explainHealthLoss(before, was, is) === null) {
          log.unexplainedHealthLoss.push(
            `${was.id} lost ${(was.health - is.health).toFixed(4)} at ${second}s`,
          );
        }
      }
    }
    const pond = session.state.pondState;
    log.lowestOxygen = Math.min(log.lowestOxygen, pond.dissolvedOxygen);
    log.highestCover = Math.max(log.highestCover, pond.floatingCover);
    recent.push({ oxygen: pond.dissolvedOxygen, cover: pond.floatingCover });
    if (recent.length > 10) {
      const then = recent.shift()!;
      log.steepestOxygen = Math.max(
        log.steepestOxygen,
        Math.abs(pond.dissolvedOxygen - then.oxygen),
      );
      log.steepestCover = Math.max(log.steepestCover, Math.abs(pond.floatingCover - then.cover));
    }
    conditions = readStandingConditions(session, conditions);
    if (conditions.hypoxia) log.hypoxicSeconds += 1;
    log.duckweed.push(duckweedPatches(session).length);
    if (second % 60 === 0) {
      log.oxygen.push(pond.dissolvedOxygen);
      log.cover.push(pond.floatingCover);
      log.fish.push(fishCount(session));
      // Let the test runner report progress during a long synchronous run.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  log.session = session;
  return log;
}

function summary(name: string, log: PondLog): string {
  const row = (values: number[]) => values.map((v) => v.toFixed(2)).join(',');
  return `${name}: oxygen ${row(log.oxygen)}; cover ${row(log.cover)}; fish ${log.fish.join(',')}; steepest ten seconds: oxygen ${log.steepestOxygen.toFixed(3)}, cover ${log.steepestCover.toFixed(3)}`;
}

describe('Fuzz Suite 7: the pond holds its oxygen and its fish unless the diet takes them', () => {
  it('keeps a balanced world’s pond oxygenated and stocked through a long session', async () => {
    for (const [seed, minutes] of [
      [20261128, 10],
      [4242, 4],
    ] as const) {
      const start = newWorld(seed);
      const fed = fishFed(start);
      expect(fed, `seed ${seed}`).toBeGreaterThanOrEqual(6);

      const log = await watchPond(start, minutes);
      const label = summary(`seed ${seed}`, log);

      expect(log.lowestOxygen, label).toBeGreaterThan(0.6);
      expect(log.hypoxicSeconds, label).toBe(0);
      // Floating leaves share the surface with open water, and the weed beds below keep their light.
      expect(log.highestCover, label).toBeLessThan(0.6);
      expect(submergedStands(log.session), label).toBeGreaterThanOrEqual(submergedStands(start));
      // The pond still feeds its fish, and they are there. A new pond starts a little above
      // the oxygen it settles at, which can round what it feeds down by one.
      expect(fishFed(log.session), label).toBeGreaterThanOrEqual(fed - 1);
      expect(Math.min(...log.fish.slice(1)), label).toBeGreaterThanOrEqual(fed - 1);
      expect(log.fishStarved, label).toBe(0);
      expect(log.unexplainedHealthLoss, label).toEqual([]);
    }
  }, 240_000);

  it('degrades the pond over minutes under a heavy diet and restores it under a plant-forward one', async () => {
    const balanced = newWorld(20261128);
    const fedBefore = fishFed(balanced);

    const heavy = await watchPond(setAttributes(balanced, HEAVY_DIET), 7);
    const heavyLabel = summary('heavy', heavy);

    // The mat closes over the pond, the weed beds below lose their light, oxygen runs down.
    // How far it has gone by the seventh minute follows which fish starve when, so it is
    // judged over five runs that differ only in their random draws, this one and four more:
    // every one well closed and short of oxygen, and the middle one past 0.85 and under 0.3.
    // Over nine such runs cover ended at 0.89 to 0.98 (median 0.97) and oxygen at 0.17 to
    // 0.25 (median 0.17). Before hunters digested a kill the lowest run ended at 0.82.
    const ends = [{ cover: heavy.cover.at(-1)!, oxygen: heavy.oxygen.at(-1)! }];
    for (const draws of [1, 2, 3, 4]) {
      ends.push(await pondAfter(setAttributes(balanced, HEAVY_DIET), 7, draws));
    }
    const endsLabel = `${heavyLabel}; five runs end at ${ends.map((e) => `${e.cover.toFixed(2)}/${e.oxygen.toFixed(2)}`).join(', ')}`;
    for (const end of ends) {
      expect(end.cover, endsLabel).toBeGreaterThan(0.75);
      expect(end.oxygen, endsLabel).toBeLessThan(0.35);
    }
    expect(median(ends.map((e) => e.cover)), endsLabel).toBeGreaterThan(0.85);
    expect(median(ends.map((e) => e.oxygen)), endsLabel).toBeLessThan(0.3);
    expect(readStandingConditions(heavy.session).hypoxia, heavyLabel).toBe(true);
    expect(submergedStands(heavy.session), heavyLabel).toBeLessThan(submergedStands(balanced));
    // It takes minutes: still breathable after the first one, and never a cliff.
    expect(heavy.oxygen[1], heavyLabel).toBeGreaterThan(0.45);
    expect(heavy.steepestOxygen, heavyLabel).toBeLessThan(0.1);
    // How fast the mat closes depends on which fish starve when, which follows the random
    // draws of the run. Over sixteen runs with the random state nudged it took 0.13 to 0.20
    // of the surface in its fastest ten seconds, the same before and after animals began to
    // chase and forage (mean 0.164 before, 0.175 after). A quarter of the surface in ten
    // seconds would be a cliff.
    expect(heavy.steepestCover, heavyLabel).toBeLessThan(0.25);
    // Fewer fish than the pond fed before, lost to starvation.
    expect(fishFed(heavy.session), heavyLabel).toBeLessThan(fedBefore);
    expect(heavy.fish.at(-1), heavyLabel).toBeLessThan(fedBefore);
    expect(heavy.fishStarved, heavyLabel).toBeGreaterThan(0);
    expect(heavy.unexplainedHealthLoss, heavyLabel).toEqual([]);

    const restored = await watchPond(setAttributes(heavy.session, PLANT_FORWARD_DIET), 6);
    const restoredLabel = summary('restored', restored);

    expect(restored.cover.at(-1), restoredLabel).toBeLessThan(0.6);
    expect(restored.oxygen.at(-1), restoredLabel).toBeGreaterThan(0.6);
    expect(readStandingConditions(restored.session).hypoxia, restoredLabel).toBe(false);
    expect(restored.steepestOxygen, restoredLabel).toBeLessThan(0.1);
    expect(restored.steepestCover, restoredLabel).toBeLessThan(0.15);
    expect(submergedStands(restored.session), restoredLabel).toBeGreaterThan(
      submergedStands(heavy.session),
    );
    expect(restored.fish.at(-1), restoredLabel).toBeGreaterThan(heavy.fish.at(-1)!);
    expect(restored.fishStarved, restoredLabel).toBe(0);
    expect(restored.unexplainedHealthLoss, restoredLabel).toEqual([]);
  }, 420_000);

  it('brings back a pond that an earlier build left choked, in play and after time away', async () => {
    const saved = deserializeSession(reopenedWorldSave());
    // The save holds the pond as the earlier build left it: sealed over and without oxygen.
    expect(saved.state.pondState.floatingCover).toBeGreaterThan(0.9);
    expect(saved.state.pondState.dissolvedOxygen).toBeLessThan(0.05);

    const played = await watchPond(saved, 6);
    const label = summary('played', played);
    expect(played.cover.at(-1), label).toBeLessThan(0.6);
    expect(played.oxygen.at(-1), label).toBeGreaterThan(0.55);
    expect(played.steepestOxygen, label).toBeLessThan(0.1);
    // The weed beds the mat had shaded out root again once light reaches the bed.
    expect(submergedStands(saved), label).toBe(0);
    expect(submergedStands(played.session), label).toBeGreaterThan(5);
    expect(played.fish.at(-1), label).toBeGreaterThanOrEqual(5);
    expect(played.fishStarved, label).toBe(0);
    expect(played.unexplainedHealthLoss, label).toEqual([]);
    // The mat does not linger as a speck on every tile it covered. Its patches break up a
    // few at a time, and the cover the water still feeds is left with the ones that remain.
    const patches = played.duckweed;
    const patchLabel = `${label}; duckweed patches each half minute ${patches.filter((_, i) => i % 30 === 0).join(',')}`;
    expect(patches[0], patchLabel).toBe(19);
    expect(patches[120]!, patchLabel).toBeLessThan(19);
    // Three to seven are left, depending on the random draws of the run.
    expect(patches.at(-1)!, patchLabel).toBeLessThanOrEqual(8);
    expect(Math.max(...patches), patchLabel).toBe(19);
    for (let second = 10; second < patches.length; second += 1) {
      expect(patches[second - 10]! - patches[second]!, `${patchLabel}; at ${second}s`).toBeLessThanOrEqual(2);
    }
    // Those that remain are near the size of a new patch or larger, not the specks of a
    // twentieth that every patch used to be left as.
    const remaining = duckweedPatches(played.session);
    const meanSize = remaining.reduce((sum, growth) => sum + growth, 0) / Math.max(1, remaining.length);
    if (remaining.length > 0) {
      expect(meanSize, patchLabel).toBeGreaterThan(SPENT_FLOATING_GROWTH * 0.8);
    }
    // Oxygen climbs minute on minute, with no dip back.
    for (let minute = 1; minute < played.oxygen.length; minute += 1) {
      expect(played.oxygen[minute]!, label).toBeGreaterThan(played.oxygen[minute - 1]! - 0.02);
    }

    // The same save after a day away: the catch-up lands on the pond that play settles to.
    let clock = 0;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      // A fast device, then a slow one that folds the catch-up into fewer steps.
      for (const perRead of [0, 40]) {
        clock = 0;
        now.mockImplementation(() => (clock += perRead));
        const anchor = saved.lastSimulatedAtMs ?? 0;
        const away = advanceSessionToWallClock(saved, {
          lastSimulatedAtMs: anchor,
          nowMs: anchor + 24 * HOUR_MS,
        }).session;
        const pond = away.state.pondState;
        const awayLabel = `away, ${perRead} ms per clock read: oxygen ${pond.dissolvedOxygen.toFixed(2)}, cover ${pond.floatingCover.toFixed(2)}, fish ${fishCount(away)}`;
        expect(pond.floatingCover, awayLabel).toBeLessThan(0.6);
        expect(pond.dissolvedOxygen, awayLabel).toBeGreaterThan(0.55);
        expect(Math.abs(pond.dissolvedOxygen - played.oxygen.at(-1)!), awayLabel).toBeLessThan(
          0.15,
        );
        // Time away loses only the fish beyond what the pond feeds, and adds fish only with
        // a little capacity to spare, as a birth or a migrant does in play.
        expect(fishCount(away), awayLabel).toBeLessThanOrEqual(fishFed(away));
        expect(fishCount(away), awayLabel).toBeGreaterThanOrEqual(growthHeadCount(fishCapacity(away)));
        expect(fishCount(away), awayLabel).toBeGreaterThanOrEqual(5);
      }
    } finally {
      now.mockRestore();
    }
  }, 240_000);
});
