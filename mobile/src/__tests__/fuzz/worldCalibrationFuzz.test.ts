import { describe, expect, it } from 'vitest';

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
import {
  DEEP_FOREST_PCT,
  GREEN_FOREST_PCT,
  LIVELY_ANIMALS,
  TEEMING_ANIMALS,
} from '../../progression/catalog';
import { observeWorld } from '../../progression/observe';
import { THIN_MARGIN } from '../../progression/progressionModel';
import type { WorldObservation } from '../../progression/types';

/**
 * The Journal's world goals and milestones turn on how many animals are alive
 * and how much of the home patch is forest. Those lines only mean something if
 * the real simulation puts a balanced plate on one side of them and a heavy one
 * on the other. This plays a week of three diets and checks that it does.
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

function live(session: GameSession, seconds: number): GameSession {
  let next = session;
  for (let i = 0; i < seconds * STEPS_PER_SECOND; i += 1) next = step(next);
  return next;
}

/** A week on one diet, a day at a time, the way a player who opens the app daily sees it. */
function weekOn(seed: number, diet: AttributeVector): WorldObservation {
  let session: GameSession = { ...createSession(seed), lastSimulatedAtMs: START_MS, localHour: 12 };
  session = setAttributes(session, diet);
  session = live(session, 10);
  for (let day = 1; day <= 7; day += 1) {
    const from = START_MS + (day - 1) * DAY_MS;
    session = advanceSessionToWallClock(
      { ...session, lastSimulatedAtMs: from },
      { lastSimulatedAtMs: from, nowMs: START_MS + day * DAY_MS, maxBudgetMs: 5_000 },
    ).session;
    session = live(session, 5);
  }
  // Read it the way the app does: from the snapshot the world posts to the shell.
  return observeWorld(buildWorldInsightsSnapshot(session, []) as unknown as InsightsSnapshot);
}

describe.each([DEFAULT_WORLD_SEED, 7])('Journal world lines against a week of real play (seed %i)', (seed) => {
  const week = {
    plantForward: weekOn(seed, DIETS.plantForward),
    balanced: weekOn(seed, DIETS.balanced),
    redMeat: weekOn(seed, DIETS.redMeat),
  };

  it('counts a world on a balanced plate as lively and green, and not as teeming or deep forest', () => {
    expect(week.balanced.wildlife).toBeGreaterThanOrEqual(LIVELY_ANIMALS + 5);
    // The catch-up runs against a time budget, so a count can differ by a few between runs.
    expect(week.balanced.wildlife).toBeLessThanOrEqual(TEEMING_ANIMALS - 3);
    expect(week.balanced.forestPct).toBeGreaterThanOrEqual(GREEN_FOREST_PCT);
    expect(week.balanced.forestPct).toBeLessThan(DEEP_FOREST_PCT);
  });

  it('counts a world on a plant-forward diet as teeming, with deep forest', () => {
    expect(week.plantForward.wildlife).toBeGreaterThanOrEqual(TEEMING_ANIMALS + 3);
    expect(week.plantForward.forestPct).toBeGreaterThanOrEqual(DEEP_FOREST_PCT);
  });

  it('counts a world on red meat every meal as neither lively nor green, without it being barren', () => {
    expect(week.redMeat.wildlife).toBeLessThan(LIVELY_ANIMALS);
    expect(week.redMeat.forestPct).toBeLessThan(GREEN_FOREST_PCT);
    // Thinned out, by the margin the Recovery milestone looks for.
    expect(week.redMeat.wildlife).toBeLessThanOrEqual(LIVELY_ANIMALS - THIN_MARGIN);
    // The world is strained, not dead: there is something to recover.
    expect(week.redMeat.wildlife).toBeGreaterThan(40);
    expect(week.redMeat.species.length).toBeGreaterThanOrEqual(20);
  });

  it('shows why the balance word cannot carry a goal: every one of these worlds reads the same', () => {
    // 68 and up is "Thriving" on the HUD. A week of any diet a player can log stays there.
    for (const reading of Object.values(week)) {
      expect(reading.score).toBeGreaterThanOrEqual(68);
    }
    expect(week.plantForward.score).toBeGreaterThanOrEqual(week.redMeat.score);
  });
});
