import { describe, expect, it } from 'vitest';

import { dietToAttributes } from '../attributes/diet';
import { DIET_PRESETS } from '../attributes/types';
import { NEUTRAL_ATTRIBUTES } from '../meals/mealModel';
import type { MealRecord } from '../meals/types';
import { addDays, dayKey, weekIndex, weekKey } from './calendar';
import {
  DEEP_FOREST_PCT,
  GREEN_FOREST_PCT,
  LIVELY_ANIMALS,
  MAX_PLACES,
  placesFor,
  plateGoalFor,
  rankIndexFor,
  RANKS,
  SETTLED_DAYS,
  TEEMING_ANIMALS,
  UNLOCKS,
  unlocksAtRank,
  worldGoalFor,
} from './catalog';
import {
  advance,
  createProgression,
  goalProgress,
  goalsForWeek,
  markSeen,
  mealCorrected,
  mealLogged,
  mealRemoved,
  rankIndex,
  THIN_MARGIN,
  totalRings,
  weekMealStats,
  worldObserved,
  worldReset,
} from './progressionModel';
import type {
  Earned,
  GoalId,
  ProgressContext,
  ProgressionState,
  WorldObservation,
} from './types';

const WORLD = { seed: 20261128, createdAt: new Date(2026, 10, 30, 9).getTime() };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Monday 7 Dec 2026, 9am local. */
const MONDAY = new Date(2026, 11, 7, 9).getTime();

const FRIENDLY = dietToAttributes(DIET_PRESETS['plant-forward'].shares);
const HEAVY = dietToAttributes(DIET_PRESETS['livestock-heavy'].shares);

let mealSeq = 0;
function meal(at: number, over: Partial<MealRecord> = {}): MealRecord {
  mealSeq += 1;
  return {
    id: `meal-${mealSeq}`,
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

function ctxAt(nowMs: number, meals: readonly MealRecord[] = []): ProgressContext {
  return { nowMs, meals, legacyBaseline: null };
}

function world(over: Partial<WorldObservation> = {}): WorldObservation {
  return {
    score: 90,
    wildlife: 120,
    forestPct: 20,
    pondStatus: 'Oxygenated',
    species: ['rabbit', 'deer', 'fox'],
    worldDay: 3,
    ...over,
  };
}

/** Log meals one after another the way the controller does, collecting what was earned. */
function logAll(
  start: ProgressionState,
  meals: readonly MealRecord[],
  already: readonly MealRecord[] = [],
): { state: ProgressionState; earned: Earned[]; history: MealRecord[] } {
  let state = start;
  const earned: Earned[] = [];
  const history = [...already];
  for (const next of meals) {
    history.push(next);
    const result = mealLogged(state, next, ctxAt(next.at, history));
    state = result.state;
    earned.push(...result.earned);
  }
  return { state, earned, history };
}

function mondayOfWeekWith(plate: GoalId, from = MONDAY): number {
  for (let i = 0; i < 6; i += 1) {
    const at = from + i * 7 * DAY;
    if (plateGoalFor(weekIndex(weekKey(at))) === plate) return at;
  }
  throw new Error(`no week offers ${plate}`);
}

function mondayOfWeekWithWorldGoal(goal: GoalId, from = MONDAY): number {
  for (let i = 0; i < 6; i += 1) {
    const at = from + i * 7 * DAY;
    if (worldGoalFor(weekIndex(weekKey(at))) === goal) return at;
  }
  throw new Error(`no week offers ${goal}`);
}

function ids(earned: readonly Earned[], kind: Earned['kind']): string[] {
  return earned.flatMap((e) =>
    e.kind !== kind ? [] : e.kind === 'milestone' || e.kind === 'goal' ? [e.id] : [`${e.kind}`],
  );
}

describe('a new journal', () => {
  it('starts as a Visitor with no rings, this week open and three goals on offer', () => {
    const state = createProgression(WORLD, MONDAY + 2 * DAY);
    expect(totalRings(state)).toBe(0);
    expect(RANKS[rankIndex(state)]!.name).toBe('Visitor');
    expect(state.week.key).toBe('2026-12-07');
    expect(goalsForWeek(state)).toHaveLength(3);
    expect(goalsForWeek(state)[0]).toBe('steady-week');
    expect(state.lifetime.goalsOffered).toBe(3);
    expect(state.milestones).toEqual({});
  });

  it('gives a first rank and a first place for the first meal', () => {
    const start = createProgression(WORLD, MONDAY);
    const first = meal(MONDAY + HOUR);
    const { state, earned } = logAll(start, [first]);

    expect(earned).toEqual([
      { kind: 'milestone', id: 'first-meal', rings: 2 },
      { kind: 'rank', rank: 1 },
    ]);
    expect(totalRings(state)).toBe(2);
    expect(RANKS[rankIndex(state)]!.name).toBe('Seed Sower');
    expect(placesFor(totalRings(state))).toBe(1);
    expect(unlocksAtRank(1).map((u) => u.id)).toEqual(['wildflower-patch', 'stone-cairn']);
    expect(state.milestones['first-meal']).toEqual({ at: first.at });
    expect(state.unseen).toEqual(['first-meal', 'rank:1']);
    expect(markSeen(state).unseen).toEqual([]);
    // The input is never changed.
    expect(start.lifetime.meals).toBe(0);
    expect(start.milestones).toEqual({});
  });
});

describe('weekly goals', () => {
  it('finishes a steady week on the fourth day with a meal, once', () => {
    const days = [0, 1, 3].map((d) => meal(MONDAY + d * DAY));
    const three = logAll(createProgression(WORLD, MONDAY), days);
    expect(ids(three.earned, 'goal')).toEqual([]);
    expect(goalProgress(three.state, 'steady-week', weekMealStats(three.history, three.state.week.key))).toMatchObject({
      value: 3,
      target: 4,
      done: false,
    });

    // Two more meals on a day already counted change nothing.
    const sameDay = logAll(three.state, [meal(MONDAY + 3 * DAY + HOUR), meal(MONDAY + 3 * DAY + 2 * HOUR)], three.history);
    expect(ids(sameDay.earned, 'goal')).toEqual([]);

    const fourth = logAll(sameDay.state, [meal(MONDAY + 5 * DAY)], sameDay.history);
    expect(ids(fourth.earned, 'goal')).toEqual(['steady-week']);
    expect(ids(fourth.earned, 'milestone')).toContain('steady-1');
    expect(fourth.state.lifetime.steadyWeeks).toBe(1);
    expect(fourth.state.weeklyRings).toBe(1);

    const fifth = logAll(fourth.state, [meal(MONDAY + 6 * DAY)], fourth.history);
    expect(ids(fifth.earned, 'goal')).not.toContain('steady-week');
    expect(fifth.state.lifetime.steadyWeeks).toBe(1);
  });

  it('counts world-friendly plates, different foods and full days in their weeks', () => {
    const friendlyWeek = mondayOfWeekWith('friendly-plates');
    const plates = Array.from({ length: 5 }, (_, i) =>
      meal(friendlyWeek + i * HOUR, { attrs: FRIENDLY }),
    );
    const heavy = meal(friendlyWeek + 6 * HOUR, { attrs: HEAVY });
    const unknown = meal(friendlyWeek + 7 * HOUR, { attrs: FRIENDLY, match: 'neutral' });
    const four = logAll(createProgression(WORLD, friendlyWeek), [heavy, unknown, ...plates.slice(0, 4)]);
    expect(ids(four.earned, 'goal')).toEqual([]);
    const five = logAll(four.state, [plates[4]!], four.history);
    expect(ids(five.earned, 'goal')).toEqual(['friendly-plates']);
    // A heavier meal is simply not counted: nothing is taken away for it.
    expect(five.state.lifetime.friendlyMeals).toBe(5);
    expect(five.state.lifetime.meals).toBe(7);

    const menuWeek = mondayOfWeekWith('wide-menu');
    const foods = ['rice', 'tofu', 'greek_salad', 'steak', 'pizza', 'ramen'];
    const menu = logAll(
      createProgression(WORLD, menuWeek),
      [
        meal(menuWeek, { foods: foods.slice(0, 3) }),
        meal(menuWeek + HOUR, { foods: foods.slice(2, 5) }),
        meal(menuWeek + 2 * HOUR, { foods: [foods[5]!] }),
      ],
    );
    expect(ids(menu.earned, 'goal')).toEqual(['wide-menu']);
    expect(menu.state.lifetime.foods).toEqual(foods);

    const fullWeek = mondayOfWeekWith('full-days');
    const full = logAll(
      createProgression(WORLD, fullWeek),
      [0, 1, 2].flatMap((d) => [meal(fullWeek + d * DAY), meal(fullWeek + d * DAY + HOUR)]),
    );
    expect(ids(full.earned, 'goal')).toEqual(['full-days']);
  });

  it('opens fresh goals on Monday, keeps every ring, and says how last week went', () => {
    const week = [0, 1, 2, 3].map((d) => meal(MONDAY + d * DAY));
    const done = logAll(createProgression(WORLD, MONDAY), week);
    const ringsBefore = totalRings(done.state);
    expect(done.state.week.done).toEqual(['steady-week']);

    // Sunday night: still the same week.
    const sunday = advance(done.state, ctxAt(MONDAY + 6 * DAY + 14 * HOUR, done.history));
    expect(sunday.state).toBe(done.state);

    const nextMonday = MONDAY + 7 * DAY;
    const rolled = advance(done.state, ctxAt(nextMonday, done.history));
    expect(rolled.earned).toEqual([{ kind: 'week-closed', week: '2026-12-07', done: 1, offered: 3 }]);
    expect(rolled.state.week.key).toBe('2026-12-14');
    expect(rolled.state.week.done).toEqual([]);
    expect(totalRings(rolled.state)).toBe(ringsBefore);
    expect(rolled.state.lifetime.goalsOffered).toBe(6);
    expect(rolled.state.lifetime.goalsDone).toBe(1);

    // A second steady week is a second ring: the goal is new each week.
    const second = logAll(
      rolled.state,
      [0, 1, 2, 3].map((d) => meal(nextMonday + d * DAY)),
      done.history,
    );
    expect(ids(second.earned, 'goal')).toContain('steady-week');
    expect(second.state.lifetime.steadyWeeks).toBe(2);
  });

  it('never reopens a week when the clock is set back', () => {
    const start = createProgression(WORLD, MONDAY + 8 * DAY);
    const done = logAll(start, [0, 1, 2, 3].map((d) => meal(MONDAY + 7 * DAY + d * DAY)));
    const back = advance(done.state, ctxAt(MONDAY, done.history));
    expect(back.state.week.key).toBe('2026-12-14');
    expect(back.earned).toEqual([]);
    expect(totalRings(back.state)).toBe(totalRings(done.state));
  });

  it('closes a week with no goal finished without a word about it', () => {
    const start = createProgression(WORLD, MONDAY);
    const rolled = advance(start, ctxAt(MONDAY + 21 * DAY));
    // The reducer reports the close; the bell row for it is only written when a goal was finished.
    expect(rolled.earned).toEqual([{ kind: 'week-closed', week: '2026-12-07', done: 0, offered: 3 }]);
    expect(rolled.state.week.key).toBe('2026-12-28');
    expect(totalRings(rolled.state)).toBe(0);
  });
});

describe('changing the meal history', () => {
  it('takes a removed meal back out of the counts and keeps everything it earned', () => {
    const meals = Array.from({ length: 10 }, (_, i) =>
      meal(MONDAY + Math.floor(i / 3) * DAY + (i % 3) * HOUR, { attrs: FRIENDLY }),
    );
    const logged = logAll(createProgression(WORLD, MONDAY), meals);
    expect(Object.keys(logged.state.milestones).sort()).toEqual(
      ['first-meal', 'friendly-10', 'meals-10', 'steady-1'].sort(),
    );
    const rings = totalRings(logged.state);

    const removed = meals[9]!;
    const remaining = logged.history.filter((m) => m.id !== removed.id);
    const after = mealRemoved(logged.state, removed, ctxAt(MONDAY + 4 * DAY, remaining));
    expect(after.state.lifetime.meals).toBe(9);
    expect(after.state.lifetime.friendlyMeals).toBe(9);
    // It was the only meal of its day, so the day goes too.
    expect(after.state.lifetime.logDays).toBe(3);
    expect(weekMealStats(remaining, after.state.week.key).logDays).toHaveLength(3);
    expect(after.state.milestones).toEqual(logged.state.milestones);
    expect(totalRings(after.state)).toBe(rings);
    // A finished goal still reads as finished.
    expect(
      goalProgress(after.state, 'steady-week', weekMealStats(remaining, after.state.week.key)),
    ).toMatchObject({ value: 4, done: true });

    // Logging it again is not a second "10 meals".
    const again = mealLogged(after.state, meal(MONDAY + 4 * DAY), ctxAt(MONDAY + 4 * DAY, [...remaining]));
    expect(ids(again.earned, 'milestone')).toEqual([]);
    expect(totalRings(again.state)).toBe(rings);
  });

  it('follows a corrected meal: its plate counts as what it now is', () => {
    const first = meal(MONDAY, { attrs: HEAVY, foods: ['steak'] });
    const logged = logAll(createProgression(WORLD, MONDAY), [first]);
    expect(logged.state.lifetime.friendlyMeals).toBe(0);

    const corrected: MealRecord = { ...first, attrs: FRIENDLY, foods: ['greek_salad'] };
    const after = mealCorrected(logged.state, first, corrected, ctxAt(MONDAY + HOUR, [corrected]));
    expect(after.state.lifetime.friendlyMeals).toBe(1);
    expect(after.state.lifetime.foods).toEqual(['steak', 'greek_salad']);
    expect(after.state.lifetime.meals).toBe(1);

    const back = mealCorrected(after.state, corrected, first, ctxAt(MONDAY + 2 * HOUR, [first]));
    expect(back.state.lifetime.friendlyMeals).toBe(0);

    // A correction that changes nothing the journal counts leaves it untouched.
    const same = mealCorrected(back.state, first, { ...first, name: 'Renamed' }, ctxAt(MONDAY + 2 * HOUR, [first]));
    expect(same.state).toBe(back.state);
  });
});

describe('what the world earns', () => {
  it('counts visits and the field guide from the start, and the world’s condition only after a meal', () => {
    const start = createProgression(WORLD, MONDAY);
    const seen = worldObserved(start, world({ wildlife: 140, forestPct: 30 }), ctxAt(MONDAY));
    expect(seen.earned).toEqual([]);
    expect(seen.state.lifetime.visitDays).toBe(1);
    expect(Object.keys(seen.state.worldRecord.species)).toEqual(['rabbit', 'deer', 'fox']);
    expect(seen.state.worldRecord.livelyDays).toBe(0);
    expect(seen.state.worldRecord.peakWildlife).toBe(0);
    expect(seen.state.week.livelyDays).toEqual([]);

    const fed = logAll(seen.state, [meal(MONDAY + HOUR)]);
    const after = worldObserved(
      fed.state,
      world({ wildlife: 140, forestPct: 30 }),
      ctxAt(MONDAY + 2 * HOUR, fed.history),
    );
    expect(ids(after.earned, 'milestone').sort()).toEqual(['deep-forest', 'lively', 'teeming']);
    expect(after.state.worldRecord).toMatchObject({
      livelyDays: 1,
      deepForestDays: 1,
      peakWildlife: 140,
      peakForestPct: 30,
    });
  });

  it('is left untouched by a reading that changes nothing', () => {
    const fed = logAll(createProgression(WORLD, MONDAY), [meal(MONDAY)]);
    const first = worldObserved(fed.state, world(), ctxAt(MONDAY + HOUR, fed.history));
    expect(first.state).not.toBe(fed.state);

    // The world reports about once a second: the same day, the same world.
    let state = first.state;
    for (let i = 1; i <= 50; i += 1) {
      const next = worldObserved(
        state,
        world({ wildlife: 120 + (i % 3), score: 90 - (i % 2) }),
        ctxAt(MONDAY + HOUR + i * 1000, fed.history),
      );
      expect(next.state).toBe(state);
      expect(next.earned).toEqual([]);
      state = next.state;
    }
  });

  it('counts a lively or green day once, and a week of them as the world goal', () => {
    const livelyWeek = mondayOfWeekWithWorldGoal('lively-days');
    let { state, history } = logAll(createProgression(WORLD, livelyWeek), [meal(livelyWeek)]);
    const earned: Earned[] = [];
    for (const day of [0, 0, 1, 2]) {
      const result = worldObserved(
        state,
        world({ wildlife: LIVELY_ANIMALS }),
        ctxAt(livelyWeek + day * DAY + 2 * HOUR, history),
      );
      state = result.state;
      earned.push(...result.earned);
    }
    expect(state.week.livelyDays).toHaveLength(3);
    expect(state.worldRecord.livelyDays).toBe(3);
    expect(ids(earned, 'goal')).toEqual(['lively-days']);

    const greenWeek = mondayOfWeekWithWorldGoal('green-days');
    ({ state, history } = logAll(createProgression(WORLD, greenWeek), [meal(greenWeek)]));
    const greenEarned: Earned[] = [];
    for (const [day, forestPct] of [
      [0, GREEN_FOREST_PCT],
      [0, GREEN_FOREST_PCT - 1],
      [1, GREEN_FOREST_PCT],
      [2, GREEN_FOREST_PCT + 4],
      [3, GREEN_FOREST_PCT - 5],
      [4, GREEN_FOREST_PCT],
    ] as const) {
      const result = worldObserved(
        state,
        world({ forestPct, wildlife: 80 }),
        ctxAt(greenWeek + day * DAY + 2 * HOUR, history),
      );
      state = result.state;
      greenEarned.push(...result.earned);
    }
    expect(state.week.greenDays).toHaveLength(4);
    expect(ids(greenEarned, 'goal')).toEqual(['green-days']);
    expect(state.worldRecord.peakForestPct).toBeLessThan(DEEP_FOREST_PCT);
  });

  it('counts field visits as a goal without asking anything of the world', () => {
    const visitWeek = mondayOfWeekWithWorldGoal('field-visits');
    let state = createProgression(WORLD, visitWeek);
    const earned: Earned[] = [];
    for (const day of [0, 2, 3, 3, 6]) {
      const result = advance(state, ctxAt(visitWeek + day * DAY + HOUR), { visit: true });
      state = result.state;
      earned.push(...result.earned);
    }
    expect(state.week.visitDays).toHaveLength(4);
    expect(ids(earned, 'goal')).toEqual(['field-visits']);
    // Bringing the journal up to date without the world open is not a visit.
    const idle = advance(createProgression(WORLD, visitWeek), ctxAt(visitWeek + HOUR));
    expect(idle.state.lifetime.visitDays).toBe(0);
  });

  it('calls it a recovery only when a lively world thinned out well below the line and came back', () => {
    const fed = logAll(createProgression(WORLD, MONDAY), [meal(MONDAY)]);
    let state = fed.state;
    const see = (wildlife: number, day: number) => {
      const result = worldObserved(state, world({ wildlife }), ctxAt(MONDAY + day * DAY + HOUR, fed.history));
      state = result.state;
      return ids(result.earned, 'milestone');
    };

    // A new world still filling up was never lively, so it has not thinned out.
    expect(see(LIVELY_ANIMALS - 9, 0)).toEqual([]);
    expect(state.worldRecord.wasThin).toBe(false);
    expect(see(LIVELY_ANIMALS + 12, 1)).toEqual(['lively']);
    // A count wobbling on the line is not a fall and a recovery.
    expect(see(LIVELY_ANIMALS - 2, 2)).toEqual([]);
    expect(see(LIVELY_ANIMALS + 1, 2)).toEqual([]);
    expect(state.worldRecord.recovered).toBe(false);
    // A real fall, then back.
    expect(see(LIVELY_ANIMALS - THIN_MARGIN, 3)).toEqual([]);
    expect(state.worldRecord.wasThin).toBe(true);
    expect(see(LIVELY_ANIMALS - 3, 4)).toEqual([]);
    expect(see(LIVELY_ANIMALS, 5)).toEqual(['recovery']);
    expect(state.worldRecord).toMatchObject({ wasThin: false, recovered: true });
  });

  it('gives a week that opens on a thinned-out world a goal it can reach from there', () => {
    const livelyWeek = mondayOfWeekWithWorldGoal('lively-days');
    const fed = logAll(createProgression(WORLD, livelyWeek - DAY), [meal(livelyWeek - DAY)]);
    const rolled = advance(fed.state, ctxAt(livelyWeek, fed.history)).state;
    expect(rolled.week.worldGoal).toBe('lively-days');

    const thin = worldObserved(rolled, world({ wildlife: 70, score: 80 }), ctxAt(livelyWeek + HOUR, fed.history));
    expect(thin.state.week.worldGoal).toBe('turn-the-tide');
    expect(thin.state.week.startBalance).toBe(80);
    expect(goalsForWeek(thin.state)[2]).toBe('turn-the-tide');

    const better = worldObserved(thin.state, world({ wildlife: 75, score: 82 }), ctxAt(livelyWeek + DAY, fed.history));
    expect(better.state.week.bestGain).toBe(2);
    expect(ids(better.earned, 'goal')).toEqual([]);
    const lifted = worldObserved(better.state, world({ wildlife: 82, score: 83 }), ctxAt(livelyWeek + 2 * DAY, fed.history));
    expect(ids(lifted.earned, 'goal')).toEqual(['turn-the-tide']);
    // However far past the line the world goes, the goal reads as full, not overfull.
    const soaring = worldObserved(lifted.state, world({ wildlife: 90, score: 99 }), ctxAt(livelyWeek + 2 * DAY + HOUR, fed.history));
    expect(soaring.state.week.bestGain).toBe(19);
    expect(goalProgress(soaring.state, 'turn-the-tide', weekMealStats(fed.history, soaring.state.week.key))).toEqual({
      id: 'turn-the-tide',
      value: 3,
      target: 3,
      done: true,
    });
    // A dip afterwards takes nothing back.
    const dipped = worldObserved(lifted.state, world({ wildlife: 70, score: 70 }), ctxAt(livelyWeek + 3 * DAY, fed.history));
    expect(dipped.state.week.done).toContain('turn-the-tide');
    expect(totalRings(dipped.state)).toBe(totalRings(lifted.state));

    // A week that opens on a lively world keeps the goal it was given.
    const lively = worldObserved(rolled, world({ wildlife: 125 }), ctxAt(livelyWeek + HOUR, fed.history));
    expect(lively.state.week.worldGoal).toBe('lively-days');

    // The same for a week about forest that opens with the forest thinned, and
    // never for a week about visits.
    const greenWeek = mondayOfWeekWithWorldGoal('green-days', livelyWeek + 7 * DAY);
    const green = advance(fed.state, ctxAt(greenWeek, fed.history)).state;
    const bare = worldObserved(green, world({ forestPct: GREEN_FOREST_PCT - 4 }), ctxAt(greenWeek + HOUR, fed.history));
    expect(bare.state.week.worldGoal).toBe('turn-the-tide');
    const visitWeek = mondayOfWeekWithWorldGoal('field-visits', livelyWeek + 7 * DAY);
    const visits = advance(fed.state, ctxAt(visitWeek, fed.history)).state;
    const poor = worldObserved(visits, world({ wildlife: 40, forestPct: 5 }), ctxAt(visitWeek + HOUR, fed.history));
    expect(poor.state.week.worldGoal).toBe('field-visits');
  });

  it('notes a pond that ran low and cleared again', () => {
    let { state } = logAll(createProgression(WORLD, MONDAY), [meal(MONDAY)]);
    const see = (pondStatus: WorldObservation['pondStatus'], day: number) => {
      const result = worldObserved(state, world({ pondStatus }), ctxAt(MONDAY + day * DAY + HOUR));
      state = result.state;
      return ids(result.earned, 'milestone');
    };
    expect(see('Oxygenated', 0)).not.toContain('clear-pond');
    expect(see(null, 1)).not.toContain('clear-pond');
    expect(see('Low O₂ Watch', 1)).toEqual([]);
    expect(see('Hypoxia Risk', 2)).toEqual([]);
    expect(see('Oxygenated', 3)).toEqual(['clear-pond']);
  });

  it('marks the world’s age as it is seen', () => {
    let state = createProgression(WORLD, MONDAY);
    const earned: Earned[] = [];
    for (const worldDay of [6, 7, 29, 31, 100]) {
      const result = worldObserved(state, world({ worldDay }), ctxAt(MONDAY + worldDay * DAY));
      state = result.state;
      earned.push(...result.earned);
    }
    expect(ids(earned, 'milestone')).toEqual(['world-7', 'world-30', 'world-100']);
  });
});

describe('the field guide', () => {
  it('records a species on the day it is there and settles it after a week of visits', () => {
    let state = createProgression(WORLD, MONDAY);
    const twelve = Array.from({ length: 12 }, (_, i) => `species_${i}`);
    const earned: Earned[] = [];
    for (let day = 0; day < SETTLED_DAYS; day += 1) {
      // The last two species are missing on the first visit.
      const species = day === 0 ? twelve.slice(0, 10) : twelve;
      // Two readings a day: the second must not count the day twice.
      for (const hour of [1, 5]) {
        const result = worldObserved(state, world({ species }), ctxAt(MONDAY + day * DAY + hour * HOUR));
        state = result.state;
        earned.push(...result.earned);
      }
    }
    expect(state.worldRecord.species.species_0).toEqual({
      first: '2026-12-07',
      days: SETTLED_DAYS,
      last: addDays('2026-12-07', SETTLED_DAYS - 1),
    });
    expect(state.worldRecord.species.species_11!.days).toBe(SETTLED_DAYS - 1);
    expect(ids(earned, 'milestone')).toContain('settled-10');
    expect(ids(earned, 'milestone')).not.toContain('settled-all');

    const next = worldObserved(state, world({ species: twelve }), ctxAt(MONDAY + SETTLED_DAYS * DAY + HOUR));
    expect(ids(next.earned, 'milestone')).toContain('settled-all');
  });

  it('stops counting days for a species the world has lost, and picks up when it returns', () => {
    let state = createProgression(WORLD, MONDAY);
    const see = (species: string[], day: number) => {
      state = worldObserved(state, world({ species }), ctxAt(MONDAY + day * DAY + HOUR)).state;
    };
    see(['rabbit', 'wolf'], 0);
    see(['rabbit'], 1);
    see(['rabbit'], 2);
    see(['rabbit', 'wolf'], 3);
    expect(state.worldRecord.species.rabbit!.days).toBe(4);
    expect(state.worldRecord.species.wolf).toEqual({ first: '2026-12-07', days: 2, last: '2026-12-10' });
  });

  it('ignores ids that are not species and never grows without bound', () => {
    let state = createProgression(WORLD, MONDAY);
    const junk = ['', '   ', '__proto__', 'x'.repeat(200), 'rabbit', 'rabbit', 42 as unknown as string];
    state = worldObserved(state, world({ species: junk }), ctxAt(MONDAY)).state;
    expect(Object.keys(state.worldRecord.species)).toEqual(['rabbit']);

    const flood = Array.from({ length: 500 }, (_, i) => `s${i}`);
    state = worldObserved(state, world({ species: flood }), ctxAt(MONDAY + DAY)).state;
    expect(Object.keys(state.worldRecord.species).length).toBeLessThanOrEqual(96);
  });
});

describe('coming back', () => {
  it('welcomes a visit after a week away, once, and says nothing after a short gap', () => {
    const start = advance(createProgression(WORLD, MONDAY), ctxAt(MONDAY), { visit: true }).state;
    const soon = advance(start, ctxAt(MONDAY + 6 * DAY), { visit: true });
    expect(soon.earned.filter((e) => e.kind === 'welcome-back')).toEqual([]);

    const later = advance(soon.state, ctxAt(MONDAY + 6 * DAY + 9 * DAY), { visit: true });
    expect(later.earned.filter((e) => e.kind === 'welcome-back')).toEqual([
      { kind: 'welcome-back', daysAway: 9 },
    ]);
    const sameDay = advance(later.state, ctxAt(MONDAY + 15 * DAY + HOUR), { visit: true });
    expect(sameDay.earned).toEqual([]);
    // Nothing was lost while away.
    expect(totalRings(later.state)).toBe(totalRings(start));
  });

  it('earns Welcome back for the first meal after a week without one, once', () => {
    const first = logAll(createProgression(WORLD, MONDAY), [meal(MONDAY)]);
    const sixDays = logAll(first.state, [meal(MONDAY + 6 * DAY)], first.history);
    expect(ids(sixDays.earned, 'milestone')).not.toContain('welcome-back');

    const back = logAll(sixDays.state, [meal(MONDAY + 6 * DAY + 8 * DAY)], sixDays.history);
    expect(ids(back.earned, 'milestone')).toContain('welcome-back');

    const again = logAll(back.state, [meal(MONDAY + 40 * DAY)], back.history);
    expect(ids(again.earned, 'milestone')).not.toContain('welcome-back');
    expect(again.state.milestones['welcome-back']!.at).toBe(MONDAY + 14 * DAY);
  });
});

describe('diet over time', () => {
  it('counts a day as lighter when three or more recent meals lean lighter than the balanced plate', () => {
    const two = logAll(createProgression(WORLD, MONDAY), [
      meal(MONDAY, { attrs: FRIENDLY }),
      meal(MONDAY + HOUR, { attrs: FRIENDLY }),
    ]);
    expect(two.state.lifetime.lighterDays).toBe(0);

    const three = logAll(two.state, [meal(MONDAY + 2 * HOUR, { attrs: FRIENDLY })], two.history);
    expect(three.state.lifetime.lighterDays).toBe(1);
    // Once a day, however many meals follow.
    const more = logAll(three.state, [meal(MONDAY + 3 * HOUR, { attrs: FRIENDLY })], three.history);
    expect(more.state.lifetime.lighterDays).toBe(1);

    // The next day still counts while those meals shape the world, with no new meal logged.
    const tomorrow = advance(more.state, ctxAt(MONDAY + DAY, more.history));
    expect(tomorrow.state.lifetime.lighterDays).toBe(2);

    // A history that leans heavy never counts, and never costs anything either.
    const heavy = logAll(
      createProgression(WORLD, MONDAY),
      [0, 1, 2, 3].map((h) => meal(MONDAY + h * HOUR, { attrs: HEAVY })),
    );
    expect(heavy.state.lifetime.lighterDays).toBe(0);
    expect(totalRings(heavy.state)).toBe(2);
  });

  it('earns Lighter week on the seventh such day', () => {
    let { state, history } = logAll(
      createProgression(WORLD, MONDAY),
      [0, 1, 2].map((h) => meal(MONDAY + h * HOUR, { attrs: FRIENDLY })),
    );
    const earned: Earned[] = [];
    for (let day = 1; day <= 6; day += 1) {
      const next = logAll(state, [meal(MONDAY + day * DAY, { attrs: FRIENDLY })], history);
      state = next.state;
      history = next.history;
      earned.push(...next.earned);
    }
    expect(state.lifetime.lighterDays).toBe(7);
    expect(ids(earned, 'milestone')).toContain('lighter-week');
  });
});

describe('a world reset', () => {
  it('keeps everything earned and starts the world’s record again', () => {
    const fed = logAll(
      createProgression(WORLD, MONDAY),
      [0, 1, 2, 3].map((d) => meal(MONDAY + d * DAY)),
    );
    const seen = worldObserved(
      fed.state,
      world({ wildlife: 140, forestPct: 30, worldDay: 9 }),
      ctxAt(MONDAY + 3 * DAY + HOUR, fed.history),
    ).state;
    const rings = totalRings(seen);
    const milestones = { ...seen.milestones };
    expect(rings).toBeGreaterThan(6);

    const newWorld = { seed: 99, createdAt: MONDAY + 4 * DAY };
    const reset = worldReset(seen, newWorld);
    expect(reset.world).toEqual(newWorld);
    expect(totalRings(reset)).toBe(rings);
    expect(reset.milestones).toEqual(milestones);
    expect(rankIndex(reset)).toBe(rankIndex(seen));
    expect(reset.lifetime.meals).toBe(4);
    expect(reset.lifetime.steadyWeeks).toBe(1);
    expect(reset.week.done).toEqual(seen.week.done);
    expect(reset.worldRecord).toMatchObject({
      mealsLogged: false,
      worldDay: 0,
      livelyDays: 0,
      peakWildlife: 0,
      species: {},
    });
    expect(reset.week.livelyDays).toEqual([]);

    // The new world earns nothing for its condition until a meal is logged in it,
    // and a milestone the old world earned is not earned twice.
    const after = worldObserved(reset, world({ wildlife: 140 }), ctxAt(MONDAY + 4 * DAY + HOUR));
    expect(after.earned).toEqual([]);
    const fedAgain = mealLogged(after.state, meal(MONDAY + 4 * DAY + 2 * HOUR), ctxAt(MONDAY + 4 * DAY + 2 * HOUR, []));
    const again = worldObserved(fedAgain.state, world({ wildlife: 140 }), ctxAt(MONDAY + 4 * DAY + 3 * HOUR));
    expect(ids(again.earned, 'milestone')).toEqual([]);
    expect(totalRings(again.state)).toBe(totalRings(fedAgain.state));
  });
});

describe('ranks, places and what they unlock', () => {
  it('climbs through the ranks as rings add up and never past the last', () => {
    expect(rankIndexFor(-5)).toBe(0);
    expect(rankIndexFor(Number.NaN)).toBe(0);
    for (let i = 0; i < RANKS.length; i += 1) {
      expect(rankIndexFor(RANKS[i]!.rings)).toBe(i);
      if (i > 0) {
        expect(rankIndexFor(RANKS[i]!.rings - 1)).toBe(i - 1);
        expect(RANKS[i]!.rings).toBeGreaterThan(RANKS[i - 1]!.rings);
        expect(RANKS[i]!.places).toBeGreaterThan(RANKS[i - 1]!.places);
      }
    }
    expect(rankIndexFor(10_000)).toBe(RANKS.length - 1);
  });

  it('adds places past the last rank up to the cap', () => {
    const top = RANKS[RANKS.length - 1]!;
    expect(placesFor(top.rings)).toBe(10);
    expect(placesFor(top.rings + 19)).toBe(10);
    expect(placesFor(top.rings + 20)).toBe(11);
    expect(placesFor(top.rings + 40)).toBe(MAX_PLACES);
    expect(placesFor(100_000)).toBe(MAX_PLACES);
    expect(placesFor(0)).toBe(0);
  });

  it('unlocks something at every rank after Visitor but the last, and each thing once', () => {
    expect(unlocksAtRank(0)).toEqual([]);
    for (let i = 1; i < RANKS.length - 1; i += 1) {
      expect(unlocksAtRank(i).length, RANKS[i]!.name).toBe(2);
      expect(unlocksAtRank(i).map((u) => u.effect.type)).toEqual(['place', 'place']);
    }
    expect(new Set(UNLOCKS.map((u) => u.id)).size).toBe(UNLOCKS.length);
    expect(UNLOCKS.every((u) => u.rank >= 1 && u.rank < RANKS.length)).toBe(true);
  });

  it('holds the teeming line above the lively one, and the deep forest above the green', () => {
    expect(TEEMING_ANIMALS).toBeGreaterThan(LIVELY_ANIMALS);
    expect(DEEP_FOREST_PCT).toBeGreaterThan(GREEN_FOREST_PCT);
    expect(THIN_MARGIN).toBeGreaterThan(0);
  });

  it('files a meal under the day and week it was logged in', () => {
    const lateSunday = new Date(2026, 11, 13, 23, 30).getTime();
    const earlyMonday = new Date(2026, 11, 14, 0, 30).getTime();
    const history = [meal(lateSunday), meal(earlyMonday)];
    expect(weekMealStats(history, '2026-12-07').logDays).toEqual([dayKey(lateSunday)]);
    expect(weekMealStats(history, '2026-12-14').logDays).toEqual(['2026-12-14']);
  });
});
