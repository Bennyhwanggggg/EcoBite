import { describe, expect, it } from 'vitest';

import { createRng } from '../../attributes/random';
import { MAX_EVENT_TEXT_LENGTH } from '../../events/eventLog';
import { appendMeal, createMealRecord, NEUTRAL_ATTRIBUTES } from '../../meals/mealModel';
import type { MealDraft, MealRecord } from '../../meals/types';
import { sanitizeProgression } from '../../persistence/progressionStore';
import { dayKey, isDayKey, weekOfDay } from '../../progression/calendar';
import type { PlacedItemSnapshot } from '../../bridge/messages';
import { findMilestone, GOAL_IDS, MAX_PLACES, placesFor, RANKS, UNLOCKS } from '../../progression/catalog';
import { creditFromHistory } from '../../progression/credit';
import { describeEarned, describeEarnedNotice } from '../../progression/journalEvents';
import {
  buildFieldGuideModel,
  buildJournalModel,
  buildMilestoneSections,
} from '../../progression/journalViewModel';
import { buildPlacesModel, describeSpot, placeAllowance } from '../../progression/places';
import {
  advance,
  createProgression,
  itemPlaced,
  markSeen,
  MAX_TRACKED_FOODS,
  MAX_TRACKED_SPECIES,
  mealCorrected,
  mealLogged,
  mealRemoved,
  placesObserved,
  rankIndex,
  speciesSpotted,
  totalRings,
  worldObserved,
  worldReset,
} from '../../progression/progressionModel';
import type {
  Earned,
  ProgressionState,
  ProgressResult,
  WorldObservation,
} from '../../progression/types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = new Date(2026, 5, 1, 8).getTime();

const FOODS = ['rice', 'tofu', 'greek_salad', 'steak', 'pizza', 'ramen', 'edamame', 'omelette', 'sushi', 'tacos'];
const SPECIES = ['rabbit', 'deer', 'fox', 'wolf', 'bear', 'fish', 'frog', 'bird', 'falcon', 'dolphin', 'shark', 'sea_otter'];

/** Every way a journal could be wrong after a step. Empty when all is well. */
function findProblems(before: ProgressionState, result: ProgressResult): string[] {
  const { state, earned } = result;
  const problems: string[] = [];
  const check = (ok: boolean, what: string) => {
    if (!ok) problems.push(what);
  };

  // Nothing earned is ever taken away.
  check(totalRings(state) >= totalRings(before), 'rings fell');
  check(rankIndex(state) >= rankIndex(before), 'rank fell');
  check(placesFor(totalRings(state)) >= placesFor(totalRings(before)), 'places fell');
  check(state.weeklyRings >= before.weeklyRings, 'weekly rings fell');
  for (const id of Object.keys(before.milestones)) {
    check(Boolean(state.milestones[id]), `milestone ${id} was lost`);
    check(state.milestones[id]?.at === before.milestones[id]!.at, `milestone ${id} was re-dated`);
  }
  check(state.lifetime.steadyWeeks >= before.lifetime.steadyWeeks, 'steady weeks fell');
  check(state.lifetime.goalsDone >= before.lifetime.goalsDone, 'goals done fell');
  check(state.lifetime.visitDays >= before.lifetime.visitDays, 'visit days fell');
  check(state.lifetime.lighterDays >= before.lifetime.lighterDays, 'lighter days fell');

  // What is reported as earned is exactly what was gained, once.
  const newMilestones = Object.keys(state.milestones).filter((id) => !before.milestones[id]);
  const reported = earned.flatMap((e) => (e.kind === 'milestone' ? [e.id] : []));
  check(
    [...newMilestones].sort().join() === [...reported].sort().join(),
    `milestones gained ${newMilestones.join()} but reported ${reported.join()}`,
  );
  check(new Set(reported).size === reported.length, 'a milestone was reported twice');
  const goalRings = earned.reduce((sum, e) => sum + (e.kind === 'goal' ? e.rings : 0), 0);
  check(state.weeklyRings - before.weeklyRings === goalRings, 'goal rings do not match what was reported');
  const ranks = earned.filter((e) => e.kind === 'rank');
  check(ranks.length <= 1, 'more than one rank reported');
  check(
    (rankIndex(state) > rankIndex(before)) === (ranks.length === 1),
    'a rank change was not reported exactly once',
  );
  if (ranks[0]?.kind === 'rank') check(ranks[0].rank === rankIndex(state), 'reported the wrong rank');

  // The journal stays well-formed and bounded.
  const counts = [
    state.lifetime.meals,
    state.lifetime.photoMeals,
    state.lifetime.manualMeals,
    state.lifetime.friendlyMeals,
    state.lifetime.logDays,
    state.lifetime.goalsOffered,
    state.worldRecord.livelyDays,
    state.worldRecord.teemingDays,
    state.worldRecord.peakWildlife,
    state.worldRecord.worldDay,
    state.week.bestGain,
    state.weeklyRings,
  ];
  check(counts.every((n) => Number.isInteger(n) && n >= 0), 'a count is not a whole number');
  check(state.lifetime.friendlyMeals <= state.lifetime.meals + 1, 'more friendly meals than meals');
  check(isDayKey(state.week.key) && weekOfDay(state.week.key) === state.week.key, 'week is not a Monday');
  check(state.week.key >= before.week.key, 'the week went backwards');
  check(new Set(state.week.done).size === state.week.done.length, 'a goal was finished twice in a week');
  check(state.week.done.every((id) => GOAL_IDS.includes(id)), 'unknown goal marked done');
  check(state.week.done.length <= 3, 'more than three goals in a week');
  for (const days of [state.week.visitDays, state.week.livelyDays, state.week.greenDays]) {
    check(days.length <= 7 && new Set(days).size === days.length, 'a week holds a day twice');
    check(days.every((day) => weekOfDay(day) === state.week.key), 'a day is filed under the wrong week');
  }
  check(state.lifetime.foods.length <= MAX_TRACKED_FOODS, 'food list outgrew its cap');
  check(Object.keys(state.worldRecord.species).length <= MAX_TRACKED_SPECIES, 'species outgrew its cap');
  check(state.unseen.length <= 60, 'unseen list outgrew its cap');
  check(Object.keys(state.milestones).every((id) => findMilestone(id) !== null), 'unknown milestone id');
  check(placesFor(totalRings(state)) <= MAX_PLACES, 'more places than the cap');
  check(rankIndex(state) < RANKS.length, 'rank past the last');
  check(state.lifetime.goalsDone <= state.lifetime.goalsOffered, 'more goals done than offered');
  return problems;
}

function randomDraft(rng: () => number): MealDraft {
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(rng() * items.length)]!;
  const foods = Array.from({ length: Math.floor(rng() * 4) }, () => pick(FOODS));
  return {
    source: rng() < 0.4 ? 'photo' : 'manual',
    name: 'Fuzz meal',
    foods,
    chips: [],
    match: foods.length === 0 && rng() < 0.5 ? 'neutral' : 'picked',
    attrs: {
      landIntensity: rng(),
      waterDemand: rng(),
      trophicPressure: rng(),
      pollution: rng(),
      recovery: rng(),
      energy: rng(),
    },
  };
}

function randomWorld(rng: () => number, worldDay: number): WorldObservation {
  const roll = rng();
  return {
    score: roll < 0.05 ? Number.NaN : rng() * 110 - 5,
    wildlife: roll < 0.1 ? Number.POSITIVE_INFINITY : Math.floor(rng() * 180),
    forestPct: rng() * 45,
    pondStatus: ([null, 'Oxygenated', 'Oxygenated', 'Low O₂ Watch', 'Hypoxia Risk'] as const)[
      Math.floor(rng() * 5)
    ]!,
    species: SPECIES.filter(() => rng() < 0.85),
    worldDay,
  };
}

// Each test here takes well under a second. The fuzz step shares two workers with the
// world's long simulations, so every test is given room a busy runner cannot use up.
const FUZZ_TIMEOUT_MS = 120_000;

describe('journal fuzz: whatever a player does, nothing earned is lost', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('holds every invariant through 1,500 random steps (seed %i)', (seed) => {
    const rng = createRng(seed * 7919);
    let now = START + seed * DAY;
    let worldCreatedAt = now;
    let state = createProgression({ seed, createdAt: now }, now);
    let meals: MealRecord[] = [];
    const everEarned = new Set<string>();
    const goalsThisWeek = new Map<string, Set<string>>();
    let placed: PlacedItemSnapshot[] = [];

    const step = (result: ProgressResult): void => {
      const problems = findProblems(state, result);
      expect(problems, `seed ${seed} at ${new Date(now).toISOString()}`).toEqual([]);
      for (const e of result.earned as Earned[]) {
        if (e.kind === 'milestone') {
          expect(everEarned.has(e.id), `milestone ${e.id} earned twice`).toBe(false);
          everEarned.add(e.id);
        }
        if (e.kind === 'goal') {
          const done = goalsThisWeek.get(result.state.week.key) ?? new Set<string>();
          expect(done.has(e.id), `goal ${e.id} finished twice in ${result.state.week.key}`).toBe(false);
          done.add(e.id);
          goalsThisWeek.set(result.state.week.key, done);
        }
      }
      // Whatever was earned can be put into words that fit a history row.
      const event = describeEarned(result.earned, result.state, now);
      if (event) {
        expect(event.ref.length).toBeLessThanOrEqual(80);
        expect(Array.from(event.text).length).toBeLessThanOrEqual(MAX_EVENT_TEXT_LENGTH);
        expect(event.text).not.toMatch(/undefined|NaN|null/);
      }
      describeEarnedNotice(result.earned);
      state = result.state;
    };

    for (let i = 0; i < 1500; i += 1) {
      const roll = rng();
      // Time moves on, mostly by hours, sometimes by days, weeks, or backwards.
      const jump = rng();
      if (jump < 0.55) now += Math.floor(rng() * 6 * HOUR);
      else if (jump < 0.85) now += Math.floor(rng() * 3 * DAY);
      else if (jump < 0.93) now += Math.floor(rng() * 20 * DAY);
      else if (jump < 0.96) now -= Math.floor(rng() * 3 * DAY);
      const ctx = { nowMs: now, meals, legacyBaseline: null };

      if (roll < 0.4) {
        const record = createMealRecord(randomDraft(rng), now);
        meals = appendMeal(meals, record);
        step(mealLogged(state, record, { ...ctx, meals }, { visit: rng() < 0.8 }));
      } else if (roll < 0.48 && meals.length > 0) {
        const removed = meals[Math.floor(rng() * meals.length)]!;
        meals = meals.filter((m) => m.id !== removed.id);
        step(mealRemoved(state, removed, { ...ctx, meals }));
      } else if (roll < 0.55 && meals.length > 0) {
        const index = Math.floor(rng() * meals.length);
        const before = meals[index]!;
        const after: MealRecord = { ...before, ...randomDraft(rng), id: before.id, at: before.at, source: before.source };
        meals = meals.map((m, j) => (j === index ? after : m));
        step(mealCorrected(state, before, after, { ...ctx, meals }));
      } else if (roll < 0.78) {
        const worldDay = Math.floor(Math.max(0, now - worldCreatedAt) / DAY);
        step(worldObserved(state, randomWorld(rng, worldDay), ctx));
      } else if (roll < 0.81) {
        // The player taps an animal: sometimes one the guide has, sometimes junk.
        const tapped = rng() < 0.9 ? SPECIES[Math.floor(rng() * SPECIES.length)]! : ['', '__proto__', 'x'.repeat(70)][Math.floor(rng() * 3)]!;
        step(speciesSpotted(state, tapped, ctx));
      } else if (roll < 0.85) {
        // The player places what the Journal allows, or the world reports how the places are doing.
        const allowance = placeAllowance(state);
        expect(allowance.places).toBe(placesFor(totalRings(state)));
        if (placed.length < allowance.places && allowance.kinds.length > 0 && rng() < 0.6) {
          const kind = allowance.kinds[Math.floor(rng() * allowance.kinds.length)]!;
          placed = [
            ...placed,
            { id: `pl-${i}`, kind, gridX: 1, gridY: 1, growth: rng(), vitality: rng(), flowering: 0, fruiting: 0, visitors: 0 },
          ];
          step(itemPlaced(state, ctx));
        } else {
          placed = placed
            .filter(() => rng() < 0.9)
            .map((item) => ({ ...item, growth: Math.min(1, item.growth + rng() * 0.4), vitality: rng(), visitors: Math.floor(rng() * 4) }));
          step(placesObserved(state, placed, ctx));
        }
      } else if (roll < 0.95) {
        step(advance(state, ctx, { visit: rng() < 0.5 }));
      } else if (roll < 0.97) {
        // A world reset keeps what was earned. It is not a reducer with an earned list.
        const before = state;
        worldCreatedAt = now;
        meals = [];
        placed = [];
        state = worldReset(state, { seed: seed + i, createdAt: now });
        expect(totalRings(state)).toBe(totalRings(before));
        expect(state.milestones).toEqual(before.milestones);
        expect(state.worldRecord.species).toEqual({});
      } else {
        state = markSeen(state);
        expect(state.unseen).toEqual([]);
      }

      if (i % 50 === 0) {
        // What is stored comes back as it was, so nothing drifts across launches.
        const latest = Math.max(now, state.lifetime.lastLogAt ?? 0, ...Object.values(state.milestones).map((m) => m.at));
        const stored = JSON.parse(JSON.stringify(state)) as unknown;
        // A clock set back can leave days stamped after "now"; read it back at the latest moment it has seen.
        const readAt = Math.max(latest, Date.parse(`${state.week.key}T12:00:00`) + 7 * DAY);
        const restored = sanitizeProgression(stored, state.world, readAt);
        expect(restored, `seed ${seed} step ${i}`).not.toBeNull();
        expect(totalRings(restored!)).toBe(totalRings(state));
        expect(restored!.milestones).toEqual(state.milestones);
        expect(restored!.lifetime).toEqual(state.lifetime);
        expect(restored!.week.done).toEqual(state.week.done);

        // And every sheet can be drawn from it.
        const model = buildJournalModel(state, meals, now);
        expect(model.goals).toHaveLength(3);
        expect(model.weekDays).toHaveLength(7);
        expect(model.goals.filter((g) => !(g.percent >= 0 && g.percent <= 100))).toEqual([]);
        expect(model.rank.next === null || model.rank.next.ringsToGo > 0).toBe(true);
        const rows = buildMilestoneSections(state, now, state.unseen).flatMap((s) => s.rows);
        expect(rows.every((r) => r.percent >= 0 && r.percent <= 100)).toBe(true);
        expect(rows.filter((r) => r.earned)).toHaveLength(Object.keys(state.milestones).length);
        const guide = buildFieldGuideModel(state);
        expect(guide.recorded).toBe(Object.keys(state.worldRecord.species).length);
        const places = buildPlacesModel(state, placed);
        expect(places.ready.length + places.locked.length).toBe(UNLOCKS.length);
        expect(places.used).toBeLessThanOrEqual(places.places);
        expect(places.inWorld.every((row) => row.status.length > 0 && !/undefined|NaN/.test(row.status))).toBe(true);
        expect(describeSpot({ kind: places.ready[0]?.kind ?? 'oak-sapling', ok: true, ground: 'turf' }).ok).toBe(true);
      }
    }
    // A long, busy run earns something: the rules are reachable, not just safe.
    expect(totalRings(state)).toBeGreaterThan(10);
    expect(everEarned.has('first-meal')).toBe(true);
  }, FUZZ_TIMEOUT_MS);

  it('never takes a ring for any meal, however heavy, and never grades one', () => {
    const rng = createRng(99);
    let now = START;
    let state = createProgression({ seed: 1, createdAt: now }, now);
    let meals: MealRecord[] = [];
    for (let i = 0; i < 400; i += 1) {
      now += Math.floor(rng() * 5 * HOUR);
      // The heaviest plate the model can describe.
      const record = createMealRecord(
        {
          source: 'manual',
          name: 'Heavy plate',
          foods: ['steak'],
          chips: [],
          match: 'picked',
          attrs: { landIntensity: 1, waterDemand: 1, trophicPressure: 1, pollution: 1, recovery: 0, energy: 0 },
        },
        now,
      );
      meals = appendMeal(meals, record);
      const before = totalRings(state);
      const result = mealLogged(state, record, { nowMs: now, meals, legacyBaseline: null });
      expect(totalRings(result.state)).toBeGreaterThanOrEqual(before);
      const event = describeEarned(result.earned, result.state, now);
      expect(event?.text ?? '').not.toMatch(/bad|unhealthy|heavy|guilt|too much|should/i);
      state = result.state;
    }
    // Logging itself is still rewarded: the rhythm and logging milestones do not look at the plate.
    expect(state.lifetime.friendlyMeals).toBe(0);
    expect(state.milestones['meals-100']).toBeTruthy();
    expect(state.lifetime.steadyWeeks).toBeGreaterThan(0);
    expect(state.lifetime.lighterDays).toBe(0);
  }, FUZZ_TIMEOUT_MS);
});

describe('journal fuzz: stored journals', () => {
  const WORLD = { seed: 20261128, createdAt: START };

  it('never throws on what storage might hold, and returns a journal or nothing', () => {
    const rng = createRng(4242);
    const atoms: unknown[] = [
      null, undefined, 0, -1, 1e308, Number.NaN, '', 'x', '2026-12-07', '__proto__', [], {}, true,
      { at: 5 }, ['steady-week'], { rabbit: { first: '2026-12-07', days: 3, last: '2026-12-08' } },
    ];
    const pick = () => atoms[Math.floor(rng() * atoms.length)];
    const KEYS = ['version', 'world', 'startedAt', 'lifetime', 'week', 'worldRecord', 'milestones', 'weeklyRings', 'unseen'];
    const base = JSON.parse(JSON.stringify(createProgression(WORLD, START))) as Record<string, unknown>;

    for (let i = 0; i < 3000; i += 1) {
      const raw: Record<string, unknown> = JSON.parse(JSON.stringify(base));
      const edits = 1 + Math.floor(rng() * 4);
      for (let e = 0; e < edits; e += 1) {
        const key = KEYS[Math.floor(rng() * KEYS.length)]!;
        const target = raw[key];
        if (target && typeof target === 'object' && !Array.isArray(target) && rng() < 0.7) {
          const inner = Object.keys(target as object);
          const field = inner.length > 0 && rng() < 0.8 ? inner[Math.floor(rng() * inner.length)]! : `extra_${i}`;
          (target as Record<string, unknown>)[field] = pick();
        } else {
          raw[key] = pick();
        }
      }
      let out: ProgressionState | null = null;
      expect(() => {
        out = sanitizeProgression(raw, WORLD, START + DAY);
      }).not.toThrow();
      if (out === null) continue;
      const state = out as ProgressionState;
      expect(Number.isInteger(totalRings(state)) && totalRings(state) >= 0).toBe(true);
      expect(isDayKey(state.week.key)).toBe(true);
      expect(state.week.key <= dayKey(START + DAY)).toBe(true);
      // A cleaned journal is stable: cleaning it again changes nothing.
      expect(sanitizeProgression(JSON.parse(JSON.stringify(state)), WORLD, START + DAY)).toEqual(state);
      // And it can be played on from.
      const next = advance(state, { nowMs: START + 2 * DAY, meals: [], legacyBaseline: null }, { visit: true });
      expect(totalRings(next.state)).toBeGreaterThanOrEqual(totalRings(state));
      buildJournalModel(next.state, [], START + 2 * DAY);
    }
  }, FUZZ_TIMEOUT_MS);

  it('credits any saved meal history without throwing, the same way every time', () => {
    const rng = createRng(31337);
    for (let round = 0; round < 60; round += 1) {
      const now = START + Math.floor(rng() * 200 * DAY);
      const count = Math.floor(rng() * 61);
      let meals: MealRecord[] = [];
      for (let i = 0; i < count; i += 1) {
        meals = appendMeal(
          meals,
          createMealRecord(
            { ...randomDraft(rng), attrs: rng() < 0.5 ? { ...NEUTRAL_ATTRIBUTES } : randomDraft(rng).attrs },
            now - Math.floor(rng() * 40 * DAY),
          ),
        );
      }
      const input = {
        world: { seed: round, createdAt: now - Math.floor(rng() * 150 * DAY) },
        meals,
        legacyBaseline: null,
        observation: rng() < 0.7 ? randomWorld(rng, 0) : null,
        worldDay: Math.floor(rng() * 150),
      };
      const once = creditFromHistory(input, now);
      expect(creditFromHistory(input, now)).toEqual(once);
      expect(once.state.lifetime.meals).toBe(meals.length);
      expect(once.state.unseen).toEqual([]);
      expect(Object.values(once.state.milestones).every((m) => m.credited === true)).toBe(true);
      expect(once.summary === null).toBe(meals.length === 0 && Object.keys(once.state.milestones).length === 0);
      if (once.summary) expect(once.summary.rings).toBe(totalRings(once.state));
      // Play carries straight on from a credited journal.
      const result = advance(once.state, { nowMs: now + HOUR, meals, legacyBaseline: null }, { visit: true });
      expect(findProblems(once.state, result)).toEqual([]);
    }
  }, FUZZ_TIMEOUT_MS);
});
