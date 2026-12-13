import { beforeAll, describe, expect, it, vi } from 'vitest';

import { buildWorldInsightsSnapshot } from '../../../world/src/insights/snapshot';
import {
  advanceSessionToWallClock,
  createSession,
  FIXED_DT,
  setAttributes,
  step,
  type GameSession,
} from '../../../world/src/sim';
import { dietToAttributes } from '../../attributes/diet';
import { DIET_PRESETS, type AttributeVector } from '../../attributes/types';
import type { InsightsSnapshot } from '../../bridge/messages';
import { foodProfile } from '../../foodRecognition/classMap';
import { DEFAULT_WORLD_SEED } from '../../persistence/types';
import { GREEN_FOREST_PCT, LIVELY_ANIMALS, TEEMING_ANIMALS } from '../../progression/catalog';
import { observeWorld } from '../../progression/observe';
import { THIN_MARGIN } from '../../progression/progressionModel';
import type { WorldObservation } from '../../progression/types';

/**
 * The Journal's world goals and milestones turn on how many animals are alive
 * and how much of the home patch is forest. Those lines only mean something if
 * the real simulation puts a balanced plate on one side of them and a heavy one
 * on the other, on a fast phone and a slow one. This plays two weeks of three
 * diets, a day at a time, and checks that it does for animals, and says how far
 * it does for forest, which moves slowly.
 *
 * If this fails after a change to the world (more species, a different
 * head-count, different succession), the lines in `progression/catalog.ts` need
 * moving, not this test loosening.
 */
const STEPS_PER_SECOND = Math.round(1 / FIXED_DT);
const DAY_MS = 86_400_000;
const START_MS = 1_796_000_000_000;

const DIETS: Record<'plantForward' | 'balanced' | 'redMeat', AttributeVector> = {
  plantForward: dietToAttributes(DIET_PRESETS['plant-forward'].shares),
  balanced: dietToAttributes(DIET_PRESETS.balanced.shares),
  // Every meal a red-meat dish: the heaviest diet a player can actually log.
  redMeat: dietToAttributes(foodProfile('redMeat').shares),
};

/**
 * The time away is worked through against a CPU budget, and a slow phone folds
 * what is left into one step. Driving the clock by hand makes each kind of phone
 * the same on every run: 0 ms a read never runs out of budget, 100 ms folds at once.
 */
const DEVICES = { fast: 0, slow: 100 } as const;

function live(session: GameSession, seconds: number): GameSession {
  let next = session;
  for (let i = 0; i < seconds * STEPS_PER_SECOND; i += 1) next = step(next);
  return next;
}

function read(session: GameSession): WorldObservation {
  // The way the app reads it: from the snapshot the world posts to the shell.
  return observeWorld(buildWorldInsightsSnapshot(session, []) as unknown as InsightsSnapshot);
}

/** One diet for a fortnight, opened once a day. Returns the world a week in and two weeks in. */
function fortnightOn(seed: number, diet: AttributeVector, msPerClockRead: number) {
  let session: GameSession = { ...createSession(seed), lastSimulatedAtMs: START_MS, localHour: 12 };
  session = setAttributes(session, diet);
  session = live(session, 3);
  let weekOne: WorldObservation | null = null;
  for (let day = 1; day <= 14; day += 1) {
    const from = START_MS + (day - 1) * DAY_MS;
    let clock = 0;
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => (clock += msPerClockRead));
    try {
      session = advanceSessionToWallClock(
        { ...session, lastSimulatedAtMs: from },
        { lastSimulatedAtMs: from, nowMs: START_MS + day * DAY_MS },
      ).session;
    } finally {
      spy.mockRestore();
    }
    // A short look each day. Most of what happens to a world happens while the app is closed.
    session = live(session, 1);
    if (day === 7) weekOne = read(session);
  }
  return { weekOne: weekOne!, weekTwo: read(session) };
}

const CASES = [DEFAULT_WORLD_SEED, 7].flatMap((seed) =>
  (Object.keys(DEVICES) as (keyof typeof DEVICES)[]).map((device) => ({ seed, device })),
);

describe.each(CASES)(
  'Journal world lines against a fortnight of real play (seed $seed, $device phone)',
  ({ seed, device }) => {
    const ms = DEVICES[device];
    let worlds: Record<keyof typeof DIETS, ReturnType<typeof fortnightOn>>;

    // About 4s here and about 12s on a CI runner. The default for a hook is 10s.
    beforeAll(() => {
      worlds = {
        plantForward: fortnightOn(seed, DIETS.plantForward, ms),
        balanced: fortnightOn(seed, DIETS.balanced, ms),
        redMeat: fortnightOn(seed, DIETS.redMeat, ms),
      };
    }, 120_000);

    it('counts a world on a balanced plate as lively and not teeming, in both weeks', () => {
      for (const reading of [worlds.balanced.weekOne, worlds.balanced.weekTwo]) {
        expect(reading.wildlife).toBeGreaterThanOrEqual(LIVELY_ANIMALS + 5);
        expect(reading.wildlife).toBeLessThanOrEqual(TEEMING_ANIMALS - 3);
      }
    });

    it('counts a world on a plant-forward diet as teeming, in both weeks', () => {
      for (const reading of [worlds.plantForward.weekOne, worlds.plantForward.weekTwo]) {
        expect(reading.wildlife).toBeGreaterThanOrEqual(TEEMING_ANIMALS + 3);
      }
    });

    it('counts a world on red meat every meal as thinned out, without it being barren', () => {
      for (const reading of [worlds.redMeat.weekOne, worlds.redMeat.weekTwo]) {
        // Under the lively line by the margin the Recovery milestone looks for.
        expect(reading.wildlife).toBeLessThanOrEqual(LIVELY_ANIMALS - THIN_MARGIN);
        // Strained, not dead: there is something to recover.
        expect(reading.wildlife).toBeGreaterThan(40);
        expect(reading.species.length).toBeGreaterThanOrEqual(20);
      }
    });

    it('keeps the forest green on a balanced plate, and thins it on red meat', () => {
      expect(worlds.balanced.weekOne.forestPct).toBeGreaterThanOrEqual(GREEN_FOREST_PCT + 1);
      expect(worlds.balanced.weekTwo.forestPct).toBeGreaterThanOrEqual(GREEN_FOREST_PCT + 1);
      expect(worlds.plantForward.weekTwo.forestPct).toBeGreaterThan(worlds.balanced.weekTwo.forestPct);
      // Forest goes slowly, and a slow phone works through less of the time the app was
      // closed. So red meat is under the green line within a fortnight on a fast phone,
      // and on a slow one it is only on its way down: still falling, and below a balanced plate.
      expect(worlds.redMeat.weekTwo.forestPct).toBeLessThan(worlds.redMeat.weekOne.forestPct);
      if (device === 'fast') {
        expect(worlds.redMeat.weekTwo.forestPct).toBeLessThanOrEqual(GREEN_FOREST_PCT - 1);
        expect(worlds.redMeat.weekTwo.forestPct).toBeLessThan(worlds.balanced.weekTwo.forestPct);
      }
    });

    it('shows why the balance word cannot carry a goal: every one of these worlds reads Thriving', () => {
      // 68 and up is "Thriving" on the HUD. A fortnight of any diet a player can log stays there.
      for (const world of Object.values(worlds)) {
        expect(world.weekOne.score).toBeGreaterThanOrEqual(68);
        expect(world.weekTwo.score).toBeGreaterThanOrEqual(68);
      }
      expect(worlds.plantForward.weekTwo.score).toBeGreaterThanOrEqual(worlds.redMeat.weekTwo.score);
    });
  },
);
