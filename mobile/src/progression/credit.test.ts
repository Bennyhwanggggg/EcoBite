import { describe, expect, it } from 'vitest';

import { dietToAttributes } from '../attributes/diet';
import { DIET_PRESETS } from '../attributes/types';
import { NEUTRAL_ATTRIBUTES } from '../meals/mealModel';
import type { MealRecord } from '../meals/types';
import { RANKS } from './catalog';
import { creditFromHistory } from './credit';
import { describeCredit } from './journalEvents';
import { createProgression, mealLogged, rankIndex, totalRings } from './progressionModel';
import type { WorldObservation } from './types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Sunday 13 Dec 2026, 6pm local. */
const NOW = new Date(2026, 11, 13, 18).getTime();
const WORLD = { seed: 20261128, createdAt: NOW - 12 * DAY };
const FRIENDLY = dietToAttributes(DIET_PRESETS['plant-forward'].shares);

function meal(at: number, over: Partial<MealRecord> = {}): MealRecord {
  return {
    id: `meal-${at}`,
    at,
    source: 'manual',
    name: 'Test meal',
    foods: [],
    chips: [],
    match: 'picked',
    attrs: { ...NEUTRAL_ATTRIBUTES },
    ...over,
  };
}

const LIVELY_WORLD: WorldObservation = {
  score: 93,
  wildlife: 147,
  forestPct: 20,
  pondStatus: 'Oxygenated',
  species: ['rabbit', 'deer', 'fox', 'wolf'],
  worldDay: 0,
};

describe('credit for history from before the Journal', () => {
  it('gives a new player an empty journal and nothing to announce', () => {
    const { state, summary } = creditFromHistory(
      { world: { seed: 1, createdAt: NOW }, meals: [], legacyBaseline: null, observation: null, worldDay: 0 },
      NOW,
    );
    expect(summary).toBeNull();
    expect(totalRings(state)).toBe(0);
    expect(state.milestones).toEqual({});
    expect(state.unseen).toEqual([]);
    expect(state.week.key).toBe('2026-12-07');
  });

  it('gives an existing player exactly what the same meals would have earned as they were logged', () => {
    // Twelve days of history: meals on most days, a photo among them.
    const meals: MealRecord[] = [];
    for (let day = 12; day >= 0; day -= 1) {
      if (day === 9 || day === 4) continue;
      meals.push(meal(NOW - day * DAY - 6 * HOUR, { attrs: FRIENDLY, foods: [`food_${day % 7}`] }));
      if (day % 3 === 0) meals.push(meal(NOW - day * DAY - 2 * HOUR, { source: 'photo', foods: ['rice'] }));
    }

    const { state, summary } = creditFromHistory(
      { world: WORLD, meals: [...meals].reverse(), legacyBaseline: null, observation: LIVELY_WORLD, worldDay: 12 },
      NOW,
    );

    // The same meals through the live rules, each at its own time.
    let live = createProgression(WORLD, meals[0]!.at);
    meals.forEach((next, index) => {
      live = mealLogged(live, next, {
        nowMs: next.at,
        meals: meals.slice(0, index + 1),
        legacyBaseline: null,
      }).state;
    });
    expect(state.lifetime.meals).toBe(meals.length);
    expect(state.lifetime.meals).toBe(live.lifetime.meals);
    expect(state.lifetime.steadyWeeks).toBe(live.lifetime.steadyWeeks);
    expect(state.lifetime.steadyWeeks).toBeGreaterThanOrEqual(1);
    expect(state.lifetime.foods).toEqual(live.lifetime.foods);
    expect(state.lifetime.logDays).toBe(11);
    expect(state.weeklyRings).toBe(live.weeklyRings);
    for (const id of Object.keys(live.milestones)) {
      expect(state.milestones[id], id).toBeTruthy();
    }

    // Each credited milestone carries the time of the meal that reached it, and is marked as credited.
    expect(state.milestones['first-meal']).toEqual({ at: meals[0]!.at, credited: true });
    expect(state.milestones['meals-10']).toEqual({ at: meals[9]!.at, credited: true });
    expect(state.milestones['both-ways']?.credited).toBe(true);
    expect(Object.values(state.milestones).every((m) => m.credited === true)).toBe(true);

    // The world adds its age and what it shows now, and nothing it cannot show.
    expect(state.milestones['world-7']).toBeTruthy();
    expect(state.milestones['world-30']).toBeUndefined();
    expect(state.milestones.lively).toBeTruthy();
    expect(state.worldRecord).toMatchObject({ worldDay: 12, livelyDays: 1, recovered: false });
    // Building the journal is not a visit: the player has not opened their world yet.
    expect(state.lifetime.visitDays).toBe(0);
    expect(state.week.visitDays).toEqual([]);
    expect(Object.keys(state.worldRecord.species)).toEqual(['rabbit', 'deer', 'fox', 'wolf']);

    // Nothing is left flagged as new: credit is told in one line, not celebrated.
    expect(state.unseen).toEqual([]);
    expect(state.week.key).toBe('2026-12-07');
    expect(summary).toEqual({
      meals: meals.length,
      steadyWeeks: state.lifetime.steadyWeeks,
      worldDay: 12,
      milestones: Object.keys(state.milestones).length,
      rings: totalRings(state),
      rankName: RANKS[rankIndex(state)]!.name,
    });
    expect(summary!.rings).toBeGreaterThanOrEqual(10);
    const line = describeCredit(summary!).text;
    expect(line).toContain(`${meals.length} meals`);
    expect(line).toContain('a 12-day-old world');
    expect(line).toContain(`${summary!.rings} rings`);
    expect(line.length).toBeLessThanOrEqual(240);
  });

  it('credits an old world with no meals for its age only', () => {
    const { state, summary } = creditFromHistory(
      { world: WORLD, meals: [], legacyBaseline: null, observation: LIVELY_WORLD, worldDay: 45 },
      NOW,
    );
    expect(Object.keys(state.milestones).sort()).toEqual(['world-30', 'world-7']);
    // Its condition is not the player's doing until they log a meal in it.
    expect(state.worldRecord.livelyDays).toBe(0);
    expect(summary).toMatchObject({ meals: 0, worldDay: 45, milestones: 2, rings: 3 });
    expect(describeCredit(summary!).text).toBe(
      'Your journal starts with what you have already done: a 45-day-old world. ' +
        'That is 2 milestones and 3 rings, so you begin as a Seed Sower.',
    );
  });

  it('is the same journal however often it is built, and ignores meals stamped in the future', () => {
    const meals = [meal(NOW - 3 * DAY), meal(NOW - 2 * DAY), meal(NOW + 5 * DAY)];
    const input = { world: WORLD, meals, legacyBaseline: null, observation: null, worldDay: 3 };
    const once = creditFromHistory(input, NOW);
    const twice = creditFromHistory(input, NOW);
    expect(twice).toEqual(once);
    expect(once.state.lifetime.meals).toBe(2);
  });
});
