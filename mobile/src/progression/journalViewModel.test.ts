import { describe, expect, it } from 'vitest';

import { dietToAttributes } from '../attributes/diet';
import { DIET_PRESETS } from '../attributes/types';
import { WILDLIFE_ROSTER } from '../insights/insightsModel';
import { NEUTRAL_ATTRIBUTES } from '../meals/mealModel';
import type { MealRecord } from '../meals/types';
import {
  availableMilestones,
  ESTABLISHED_DAYS,
  MILESTONES,
  RANKS,
  SETTLED_DAYS,
  UNLOCKS,
  WORLD_LAYER_AVAILABLE,
} from './catalog';
import {
  buildFieldGuideModel,
  buildJournalModel,
  buildMilestoneSections,
  buildRankModel,
  buildUnlocksModel,
  formatEarnedDate,
} from './journalViewModel';
import { createProgression, mealLogged, worldObserved } from './progressionModel';
import type { ProgressionState } from './types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Monday 7 Dec 2026, 9am local. */
const MONDAY = new Date(2026, 11, 7, 9).getTime();
const WORLD = { seed: 20261128, createdAt: MONDAY - 3 * DAY };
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

function logged(meals: MealRecord[], start = createProgression(WORLD, MONDAY)): ProgressionState {
  let state = start;
  meals.forEach((next, index) => {
    state = mealLogged(state, next, {
      nowMs: next.at,
      meals: meals.slice(0, index + 1),
      legacyBaseline: null,
    }).state;
  });
  return state;
}

describe('the Journal sheet', () => {
  it('shows a new player how to start and an empty week', () => {
    const model = buildJournalModel(createProgression(WORLD, MONDAY), [], MONDAY + 2 * DAY);
    expect(model.isEmpty).toBe(true);
    expect(model.rank).toMatchObject({ name: 'Visitor', rings: 0, ringsLabel: '0 rings', places: 0 });
    expect(model.rank.next).toMatchObject({
      name: 'Seed Sower',
      ringsToGo: 2,
      percent: 0,
      label: '2 more rings to Seed Sower: Wildflower patch, Stone cairn and 1 more place',
    });
    expect(model.weekDays.map((d) => d.initial).join('')).toBe('MTWTFSS');
    expect(model.weekDays.map((d) => d.state)).toEqual([
      'open',
      'open',
      'open',
      'ahead',
      'ahead',
      'ahead',
      'ahead',
    ]);
    expect(model.weekDays.filter((d) => d.isToday).map((d) => d.key)).toEqual(['2026-12-09']);
    expect(model.weekDays[2]!.accessibilityLabel).toBe('Wednesday, today: no meal logged');
    expect(model.goals).toHaveLength(3);
    expect(model.goals.every((g) => !g.done && g.value === 0 && g.percent === 0)).toBe(true);
    expect(model.milestonesEarned).toBe(0);
    expect(model.milestonesTotal).toBe(availableMilestones().length);
    expect(model.unlocksTotal).toBe(UNLOCKS.length);
  });

  it('ticks the days with a meal, counts toward each goal and says what the next rank brings', () => {
    const meals = [
      meal(MONDAY, { attrs: FRIENDLY }),
      meal(MONDAY + HOUR, { attrs: FRIENDLY }),
      meal(MONDAY + 2 * DAY),
    ];
    const state = logged(meals);
    const model = buildJournalModel(state, meals, MONDAY + 2 * DAY + HOUR);

    expect(model.isEmpty).toBe(false);
    expect(model.weekDays.map((d) => d.state)).toEqual([
      'logged',
      'open',
      'logged',
      'ahead',
      'ahead',
      'ahead',
      'ahead',
    ]);
    expect(model.weekDays[0]!.accessibilityLabel).toBe('Monday: meal logged');
    const steady = model.goals[0]!;
    expect(steady).toMatchObject({
      id: 'steady-week',
      value: 2,
      target: 4,
      percent: 50,
      done: false,
      progressLabel: '2 of 4 days',
    });
    expect(steady.accessibilityLabel).toBe(
      'Steady week: 2 of 4 days. Log a meal on 4 different days this week.',
    );
    expect(model.rank).toMatchObject({ name: 'Seed Sower', rings: 2, ringsLabel: '2 rings', places: 1 });
    expect(model.rank.next!.label).toBe(
      '4 more rings to Path Finder: Birch sapling, Log pile and 1 more place',
    );
    expect(model.rank.accessibilityLabel).toContain('Steward rank Seed Sower, 2 rings.');
    expect(model.unlocksEarned).toBe(2);
    expect(model.record.find((r) => r.label === 'meals logged')!.value).toBe(3);
    expect(model.record.find((r) => r.label === 'days with a meal')!.value).toBe(2);
  });

  it('marks a finished goal as done and keeps it done', () => {
    const meals = [0, 1, 2, 3].map((d) => meal(MONDAY + d * DAY));
    const state = logged(meals);
    const model = buildJournalModel(state, meals.slice(0, 2), MONDAY + 4 * DAY);
    expect(model.goals[0]).toMatchObject({ done: true, percent: 100, progressLabel: 'Done' });
    expect(model.goals[0]!.accessibilityLabel).toBe('Steady week: done, 1 ring earned');
    expect(model.goalsDone).toBe(1);
  });

  it('has nothing above the last rank to point at', () => {
    const top = RANKS[RANKS.length - 1]!;
    const state = { ...createProgression(WORLD, MONDAY), weeklyRings: top.rings + 25 };
    const rank = buildRankModel(state);
    expect(rank).toMatchObject({ name: 'Planet Elder', next: null, places: 11 });
    expect(rank.accessibilityLabel).toContain('highest rank');
  });
});

describe('the Milestones sheet', () => {
  it('lists every milestone a player can earn in this build, grouped, with what each takes', () => {
    const sections = buildMilestoneSections(createProgression(WORLD, MONDAY), MONDAY);
    const rows = sections.flatMap((s) => s.rows);
    expect(rows.map((r) => r.id).sort()).toEqual(availableMilestones().map((m) => m.id).sort());
    expect(sections.map((s) => s.title)).toEqual([
      'Logging',
      'Variety',
      'Diet over time',
      'Rhythm',
      'Your world',
      'Field guide',
    ]);
    expect(rows.every((r) => !r.earned && r.earnedLabel === null && !r.isNew)).toBe(true);
    const fifty = rows.find((r) => r.id === 'meals-50')!;
    expect(fifty).toMatchObject({ progressLabel: '0 of 50', percent: 0, ringsLabel: '2 rings' });
    expect(fifty.accessibilityLabel).toBe(
      '50 meals, not yet earned, 0 of 50. Log 50 meals. Worth 2 rings.',
    );
    // A milestone that is a single event has no count to show.
    expect(rows.find((r) => r.id === 'recovery')!.progressLabel).toBeNull();
    // Milestones that need the world's player layer stay out until it exists.
    expect(rows.some((r) => r.id === 'spotted-5')).toBe(WORLD_LAYER_AVAILABLE);
    expect(MILESTONES.some((m) => m.id === 'spotted-5')).toBe(true);
  });

  it('puts earned milestones first with their date, and flags the ones that are new', () => {
    const meals = Array.from({ length: 10 }, (_, i) => meal(MONDAY + i * HOUR));
    const state = logged(meals);
    const sections = buildMilestoneSections(state, MONDAY + DAY, ['meals-10']);
    const logging = sections[0]!;
    expect(logging.earned).toBe(2);
    expect(logging.rows.slice(0, 3).map((r) => [r.id, r.earned, r.earnedLabel, r.isNew])).toEqual([
      ['first-meal', true, 'Earned 7 Dec', false],
      ['meals-10', true, 'Earned 7 Dec', true],
      ['meals-25', false, null, false],
    ]);
    expect(logging.rows[2]).toMatchObject({ progressLabel: '10 of 25', percent: 40 });
    expect(logging.rows[0]!.accessibilityLabel).toBe('First meal, Earned 7 Dec, 2 rings');
  });

  it('says a credited milestone came from history, and dates another year in full', () => {
    const state = createProgression(WORLD, MONDAY);
    state.milestones['first-meal'] = { at: MONDAY, credited: true };
    const row = buildMilestoneSections(state, MONDAY)[0]!.rows[0]!;
    expect(row.earnedLabel).toBe('From your history');
    expect(formatEarnedDate(new Date(2025, 2, 3).getTime(), MONDAY)).toBe('3 Mar 2025');
    expect(formatEarnedDate(Number.NaN, MONDAY)).toBe('');
  });
});

describe('the field guide', () => {
  const species = WILDLIFE_ROSTER.map((s) => s.id as string);

  function seenFor(days: number, ids: readonly string[] = species): ProgressionState {
    let state = createProgression(WORLD, MONDAY);
    for (let day = 0; day < days; day += 1) {
      state = worldObserved(
        state,
        { score: 90, wildlife: 100, forestPct: 20, pondStatus: null, species: ids, worldDay: day },
        { nowMs: MONDAY + day * DAY, meals: [], legacyBaseline: null },
      ).state;
    }
    return state;
  }

  it('is empty until the world has been entered', () => {
    expect(buildFieldGuideModel(createProgression(WORLD, MONDAY))).toEqual({
      recorded: 0,
      settled: 0,
      established: 0,
      spotted: 0,
      sections: [],
    });
  });

  it('opens with every species in the world recorded, grouped by where it lives', () => {
    const guide = buildFieldGuideModel(seenFor(1));
    expect(guide.recorded).toBe(WILDLIFE_ROSTER.length);
    expect(guide.settled).toBe(0);
    expect(guide.sections.map((s) => s.title)).toEqual(['Land', 'Water', 'Amphibious', 'Sky']);
    const rabbit = guide.sections[0]!.entries[0]!;
    expect(rabbit).toMatchObject({
      id: 'rabbit',
      label: 'Rabbit',
      role: 'Herbivore',
      stamps: ['Recorded'],
      note: `1 of ${SETTLED_DAYS} days to settle`,
    });
    expect(rabbit.accessibilityLabel).toBe(
      `Rabbit, Herbivore: Recorded. 1 of ${SETTLED_DAYS} days to settle`,
    );
  });

  it('stamps a species settled after a week of visits and established after a month', () => {
    const week = buildFieldGuideModel(seenFor(SETTLED_DAYS));
    expect(week.settled).toBe(WILDLIFE_ROSTER.length);
    expect(week.sections[0]!.entries[0]).toMatchObject({
      stamps: ['Recorded', 'Settled'],
      note: `${SETTLED_DAYS} of ${ESTABLISHED_DAYS} days to establish`,
    });
    const month = buildFieldGuideModel(seenFor(ESTABLISHED_DAYS, ['rabbit']));
    expect(month).toMatchObject({ recorded: 1, settled: 1, established: 1 });
    expect(month.sections[0]!.entries[0]).toMatchObject({
      stamps: ['Recorded', 'Settled', 'Established'],
      note: null,
    });
  });

  it('gives a species the app has no roster entry for a page of its own', () => {
    const guide = buildFieldGuideModel(seenFor(1, ['rabbit', 'alpine_ibex', 'marmot']));
    expect(guide.recorded).toBe(3);
    expect(guide.sections[0]!.entries.map((e) => [e.id, e.label, e.role])).toEqual([
      ['rabbit', 'Rabbit', 'Herbivore'],
      ['alpine_ibex', 'Alpine ibex', 'Wildlife'],
      ['marmot', 'Marmot', 'Wildlife'],
    ]);
  });
});

describe('what the ranks unlock', () => {
  it('lists everything as still to earn for a Visitor', () => {
    const model = buildUnlocksModel(createProgression(WORLD, MONDAY));
    expect(model.earned).toEqual([]);
    expect(model.locked).toHaveLength(UNLOCKS.length);
    expect(model.places).toBe(0);
    expect(model.placementAvailable).toBe(WORLD_LAYER_AVAILABLE);
    expect(model.locked[0]).toMatchObject({
      name: 'Wildflower patch',
      kindLabel: 'Planting',
      rankLabel: 'Seed Sower, 2 rings',
      earned: false,
    });
    expect(model.locked[0]!.accessibilityLabel).toMatch(
      /^Wildflower patch, Planting, locked until Seed Sower, 2 rings\./,
    );
  });

  it('moves an item to earned at its rank and keeps it there', () => {
    const state = { ...createProgression(WORLD, MONDAY), weeklyRings: 13 };
    const model = buildUnlocksModel(state);
    expect(model.earned.map((r) => r.id)).toEqual([
      'wildflower-patch',
      'stone-cairn',
      'birch-sapling',
      'log-pile',
      'oak-sapling',
      'nest-box',
    ]);
    expect(model.places).toBe(3);
    expect(model.earned.every((r) => r.earned)).toBe(true);
    expect(model.earned[1]).toMatchObject({ kindLabel: 'Structure' });
  });
});
