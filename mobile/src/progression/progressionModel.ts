import { deriveEnvironment } from '../meals/mealModel';
import type { MealRecord } from '../meals/types';
import { dayKey, daysBetween, weekIndex, weekKey, type DayKey } from './calendar';
import {
  findMilestone,
  GOAL_RINGS,
  GOALS,
  GOALS_PER_WEEK,
  GREEN_FOREST_PCT,
  LIVELY_ANIMALS,
  MILESTONES,
  plateGoalFor,
  rankIndexFor,
  TEEMING_ANIMALS,
  UNLOCKS,
  worldGoalFor,
} from './catalog';
import {
  isWorldFriendlyMeal,
  LIGHTER_HISTORY_MARGIN,
  LIGHTER_HISTORY_MIN_MEALS,
  worldFriendliness,
} from './mealScore';
import { isNewcomerSpecies } from './roster';
import {
  PROGRESSION_VERSION,
  type Earned,
  type GoalId,
  type PlacedReading,
  type ProgressContext,
  type ProgressionState,
  type ProgressResult,
  type WorldIdentity,
  type WorldObservation,
} from './types';

/**
 * The rules that move a journal forward. Pure: each reducer takes the journal
 * and what just happened and returns the next journal with what was earned.
 * Nothing here is ever taken away again: rings, ranks and milestones only grow.
 */

/** A break this long is welcomed back, and a meal logged after it earns the milestone. */
export const WELCOME_BACK_DAYS = 7;

/** Distinct foods kept. The food list has about 140 entries. */
export const MAX_TRACKED_FOODS = 240;
/** Species a field guide can hold. The world has a few dozen. */
export const MAX_TRACKED_SPECIES = 96;
const MAX_SPECIES_ID_LENGTH = 48;
const MAX_UNSEEN = 60;

/** A lively world has thinned out once it has this many fewer animals than `LIVELY_ANIMALS`. */
export const THIN_MARGIN = 5;

/** A new most-animals-seen is only written down every this many, or on reaching a line a milestone sits on. */
const WILDLIFE_STEP = 5;

function safeNow(nowMs: number): number {
  return Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
}

function newWeek(nowMs: number): ProgressionState['week'] {
  const key = weekKey(nowMs);
  return {
    key,
    worldGoal: worldGoalFor(weekIndex(key)),
    startBalance: null,
    bestGain: 0,
    visitDays: [],
    livelyDays: [],
    greenDays: [],
    done: [],
  };
}

function newWorldRecord(): ProgressionState['worldRecord'] {
  return {
    mealsLogged: false,
    worldDay: 0,
    livelyDays: 0,
    lastLivelyDay: null,
    teemingDays: 0,
    lastTeemingDay: null,
    wasThin: false,
    recovered: false,
    pondWasLow: false,
    pondCleared: false,
    peakWildlife: 0,
    species: {},
  };
}

/** A journal with nothing in it yet, for a new player or a new device. */
export function createProgression(world: WorldIdentity, nowMs: number = Date.now()): ProgressionState {
  const now = safeNow(nowMs);
  return {
    version: PROGRESSION_VERSION,
    world: { seed: world.seed >>> 0, createdAt: world.createdAt },
    startedAt: now,
    lifetime: {
      meals: 0,
      photoMeals: 0,
      manualMeals: 0,
      friendlyMeals: 0,
      foods: [],
      logDays: 0,
      lastLogAt: null,
      steadyWeeks: 0,
      lighterDays: 0,
      lastLighterDay: null,
      goalsDone: 0,
      goalsOffered: GOALS_PER_WEEK,
      visitDays: 0,
      lastVisitDay: null,
      placed: 0,
      fullGrown: false,
      visitorsSeen: false,
    },
    week: newWeek(now),
    worldRecord: newWorldRecord(),
    milestones: {},
    weeklyRings: 0,
    unseen: [],
  };
}

/** A copy that is safe to change: every nested part a reducer writes to is its own object. */
function cloneState(state: ProgressionState): ProgressionState {
  return {
    ...state,
    world: { ...state.world },
    lifetime: { ...state.lifetime, foods: state.lifetime.foods.slice() },
    week: {
      ...state.week,
      visitDays: state.week.visitDays.slice(),
      livelyDays: state.week.livelyDays.slice(),
      greenDays: state.week.greenDays.slice(),
      done: state.week.done.slice(),
    },
    worldRecord: { ...state.worldRecord, species: { ...state.worldRecord.species } },
    milestones: { ...state.milestones },
    unseen: state.unseen.slice(),
  };
}

export function milestoneRings(state: ProgressionState): number {
  let rings = 0;
  for (const id of Object.keys(state.milestones)) {
    rings += findMilestone(id)?.rings ?? 0;
  }
  return rings;
}

/** Every ring the journal holds: weekly goals plus milestones. */
export function totalRings(state: ProgressionState): number {
  return state.weeklyRings + milestoneRings(state);
}

export function rankIndex(state: ProgressionState): number {
  return rankIndexFor(totalRings(state));
}

export type WeekMealStats = {
  /** Days of the week with at least one meal, in date order. */
  logDays: DayKey[];
  friendlyMeals: number;
  /** Distinct foods logged this week. */
  foods: string[];
  /** Days with two or more meals. */
  fullDays: number;
};

/** What the meal history says about one week. Derived each time, so a corrected or removed meal shows at once. */
export function weekMealStats(meals: readonly MealRecord[], week: DayKey): WeekMealStats {
  const perDay = new Map<DayKey, number>();
  const foods: string[] = [];
  let friendlyMeals = 0;
  for (const meal of meals) {
    if (weekKey(meal.at) !== week) continue;
    const day = dayKey(meal.at);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    if (isWorldFriendlyMeal(meal)) friendlyMeals += 1;
    for (const food of meal.foods) {
      if (!foods.includes(food)) foods.push(food);
    }
  }
  let fullDays = 0;
  for (const n of perDay.values()) {
    if (n >= 2) fullDays += 1;
  }
  return { logDays: [...perDay.keys()].sort(), friendlyMeals, foods, fullDays };
}

/** The three goals on offer this week: rhythm, plate, world. */
export function goalsForWeek(state: ProgressionState): GoalId[] {
  return ['steady-week', plateGoalFor(weekIndex(state.week.key)), state.week.worldGoal];
}

export type GoalProgress = {
  id: GoalId;
  value: number;
  target: number;
  done: boolean;
};

export function goalProgress(
  state: ProgressionState,
  id: GoalId,
  stats: WeekMealStats,
): GoalProgress {
  const target = GOALS[id].target;
  const { week } = state;
  let value: number;
  switch (id) {
    case 'steady-week':
      value = stats.logDays.length;
      break;
    case 'friendly-plates':
      value = stats.friendlyMeals;
      break;
    case 'wide-menu':
      value = stats.foods.length;
      break;
    case 'full-days':
      value = stats.fullDays;
      break;
    case 'lively-days':
      value = week.livelyDays.length;
      break;
    case 'green-days':
      value = week.greenDays.length;
      break;
    case 'field-visits':
      value = week.visitDays.length;
      break;
    default:
      value = week.bestGain;
  }
  const done = week.done.includes(id);
  // A finished goal stays finished and full, even if a meal it counted is removed afterwards.
  return { id, value: done ? target : Math.max(0, Math.min(value, target)), target, done };
}

type Draft = {
  state: ProgressionState;
  changed: boolean;
};

function noteUnseen(state: ProgressionState, id: string): void {
  if (state.unseen.includes(id)) return;
  state.unseen.push(id);
  if (state.unseen.length > MAX_UNSEEN) state.unseen.splice(0, state.unseen.length - MAX_UNSEEN);
}

/** Close a week that has ended and open the current one. A clock set back never reopens a week. */
function rollWeek(draft: Draft, nowMs: number, earned: Earned[]): void {
  const current = weekKey(nowMs);
  const { week } = draft.state;
  if (current <= week.key) return;
  earned.push({
    kind: 'week-closed',
    week: week.key,
    done: week.done.length,
    offered: GOALS_PER_WEEK,
  });
  draft.state.week = newWeek(nowMs);
  draft.state.lifetime.goalsOffered += GOALS_PER_WEEK;
  draft.changed = true;
}

/** Count today as a day the world was opened, and say so when it follows a long break. */
function markVisit(draft: Draft, nowMs: number, earned: Earned[]): void {
  const today = dayKey(nowMs);
  const { lifetime, week } = draft.state;
  if (lifetime.lastVisitDay !== today) {
    if (lifetime.lastVisitDay !== null) {
      const away = daysBetween(lifetime.lastVisitDay, today);
      if (away >= WELCOME_BACK_DAYS) earned.push({ kind: 'welcome-back', daysAway: away });
    }
    lifetime.lastVisitDay = today;
    lifetime.visitDays += 1;
    draft.changed = true;
  }
  if (weekKey(nowMs) === week.key && !week.visitDays.includes(today)) {
    week.visitDays.push(today);
    draft.changed = true;
  }
}

/** A day counts as lighter when the meals that shape the world now, taken together, beat the balanced plate. */
function markLighterDay(draft: Draft, ctx: ProgressContext): void {
  const today = dayKey(ctx.nowMs);
  const { lifetime } = draft.state;
  if (lifetime.lastLighterDay === today) return;
  const derived = deriveEnvironment(ctx.meals, ctx.nowMs, ctx.legacyBaseline);
  if (derived.mealCount < LIGHTER_HISTORY_MIN_MEALS) return;
  if (worldFriendliness(derived.attributes) < LIGHTER_HISTORY_MARGIN) return;
  lifetime.lastLighterDay = today;
  lifetime.lighterDays += 1;
  draft.changed = true;
}

/**
 * Award whatever the journal now qualifies for: weekly goals first (a steady week
 * feeds a milestone), then milestones, then a rank if the rings crossed one.
 */
function settle(
  draft: Draft,
  ctx: ProgressContext,
  earned: Earned[],
  ringsBefore: number,
  credited: boolean,
): void {
  const state = draft.state;
  const stats = weekMealStats(ctx.meals, state.week.key);
  for (const id of goalsForWeek(state)) {
    if (state.week.done.includes(id)) continue;
    const progress = goalProgress(state, id, stats);
    if (progress.value < progress.target) continue;
    state.week.done.push(id);
    state.weeklyRings += GOAL_RINGS;
    state.lifetime.goalsDone += 1;
    if (id === 'steady-week') state.lifetime.steadyWeeks += 1;
    earned.push({ kind: 'goal', id, rings: GOAL_RINGS });
    noteUnseen(state, `goal:${state.week.key}:${id}`);
    draft.changed = true;
  }

  for (const def of MILESTONES) {
    if (state.milestones[def.id]) continue;
    const progress = def.progress(state);
    if (progress.value < progress.target) continue;
    state.milestones[def.id] = credited ? { at: ctx.nowMs, credited: true } : { at: ctx.nowMs };
    earned.push({ kind: 'milestone', id: def.id, rings: def.rings });
    noteUnseen(state, def.id);
    draft.changed = true;
  }

  const rankAfter = rankIndexFor(totalRings(state));
  if (rankAfter > rankIndexFor(ringsBefore)) {
    earned.push({ kind: 'rank', rank: rankAfter });
    noteUnseen(state, `rank:${rankAfter}`);
  }
}

function finish(original: ProgressionState, draft: Draft, earned: Earned[]): ProgressResult {
  return { state: draft.changed ? draft.state : original, earned };
}

type ReduceOptions = {
  /**
   * Count this as the player opening their world today. A reading of the world
   * is a visit unless this is `false`; everything else is one only when `true`.
   */
  visit?: boolean;
  /** Mark what is earned as credited from history. */
  credited?: boolean;
};

/**
 * Bring the journal up to the clock: close a finished week, note a visit, count a
 * lighter day, and award anything now due. Safe to call as often as wanted.
 */
export function advance(
  state: ProgressionState,
  ctx: ProgressContext,
  options: ReduceOptions = {},
): ProgressResult {
  const now = safeNow(ctx.nowMs);
  const context = { ...ctx, nowMs: now };
  const draft: Draft = { state: cloneState(state), changed: false };
  const earned: Earned[] = [];
  const ringsBefore = totalRings(state);
  rollWeek(draft, now, earned);
  if (options.visit) markVisit(draft, now, earned);
  markLighterDay(draft, context);
  settle(draft, context, earned, ringsBefore, options.credited === true);
  return finish(state, draft, earned);
}

/** A meal was added to the history. `ctx.meals` already holds it. */
export function mealLogged(
  state: ProgressionState,
  meal: MealRecord,
  ctx: ProgressContext,
  options: ReduceOptions = {},
): ProgressResult {
  const now = safeNow(ctx.nowMs);
  const context = { ...ctx, nowMs: now };
  const draft: Draft = { state: cloneState(state), changed: true };
  const earned: Earned[] = [];
  const ringsBefore = totalRings(state);
  rollWeek(draft, now, earned);
  if (options.visit) markVisit(draft, now, earned);

  const { lifetime, worldRecord, milestones } = draft.state;
  const mealDay = dayKey(meal.at);
  const lastDay = lifetime.lastLogAt === null ? null : dayKey(lifetime.lastLogAt);

  lifetime.meals += 1;
  if (meal.source === 'photo') lifetime.photoMeals += 1;
  else lifetime.manualMeals += 1;
  if (isWorldFriendlyMeal(meal)) lifetime.friendlyMeals += 1;
  for (const food of meal.foods) {
    if (lifetime.foods.length >= MAX_TRACKED_FOODS) break;
    if (!lifetime.foods.includes(food)) lifetime.foods.push(food);
  }
  if (lastDay !== mealDay) lifetime.logDays += 1;

  if (
    lastDay !== null &&
    daysBetween(lastDay, mealDay) >= WELCOME_BACK_DAYS &&
    !milestones['welcome-back']
  ) {
    const def = findMilestone('welcome-back')!;
    milestones['welcome-back'] = options.credited ? { at: now, credited: true } : { at: now };
    earned.push({ kind: 'milestone', id: def.id, rings: def.rings });
    noteUnseen(draft.state, def.id);
  }
  if (lifetime.lastLogAt === null || meal.at > lifetime.lastLogAt) lifetime.lastLogAt = meal.at;
  worldRecord.mealsLogged = true;

  markLighterDay(draft, context);
  settle(draft, context, earned, ringsBefore, options.credited === true);
  return finish(state, draft, earned);
}

/**
 * A meal was removed from the history. `ctx.meals` no longer holds it. The
 * counts it fed go back down. Anything already earned stays.
 */
export function mealRemoved(
  state: ProgressionState,
  meal: MealRecord,
  ctx: ProgressContext,
): ProgressResult {
  const now = safeNow(ctx.nowMs);
  const context = { ...ctx, nowMs: now };
  const draft: Draft = { state: cloneState(state), changed: true };
  const earned: Earned[] = [];
  const ringsBefore = totalRings(state);
  rollWeek(draft, now, earned);

  const { lifetime } = draft.state;
  lifetime.meals = Math.max(0, lifetime.meals - 1);
  if (meal.source === 'photo') lifetime.photoMeals = Math.max(0, lifetime.photoMeals - 1);
  else lifetime.manualMeals = Math.max(0, lifetime.manualMeals - 1);
  if (isWorldFriendlyMeal(meal)) lifetime.friendlyMeals = Math.max(0, lifetime.friendlyMeals - 1);

  const mealDay = dayKey(meal.at);
  if (!ctx.meals.some((other) => dayKey(other.at) === mealDay)) {
    lifetime.logDays = Math.max(0, lifetime.logDays - 1);
  }
  let latest: number | null = null;
  for (const other of ctx.meals) {
    if (latest === null || other.at > latest) latest = other.at;
  }
  // Meals older than the history holds were still logged: never move the mark forward here.
  if (lifetime.lastLogAt !== null && meal.at >= lifetime.lastLogAt) {
    lifetime.lastLogAt = latest;
  }

  settle(draft, context, earned, ringsBefore, false);
  return finish(state, draft, earned);
}

/** What a logged meal was has been corrected. `ctx.meals` holds the corrected record. */
export function mealCorrected(
  state: ProgressionState,
  before: MealRecord,
  after: MealRecord,
  ctx: ProgressContext,
): ProgressResult {
  const now = safeNow(ctx.nowMs);
  const context = { ...ctx, nowMs: now };
  const draft: Draft = { state: cloneState(state), changed: false };
  const earned: Earned[] = [];
  const ringsBefore = totalRings(state);
  rollWeek(draft, now, earned);

  const { lifetime } = draft.state;
  const wasFriendly = isWorldFriendlyMeal(before);
  const isFriendly = isWorldFriendlyMeal(after);
  if (wasFriendly !== isFriendly) {
    lifetime.friendlyMeals = Math.max(0, lifetime.friendlyMeals + (isFriendly ? 1 : -1));
    draft.changed = true;
  }
  for (const food of after.foods) {
    if (lifetime.foods.length >= MAX_TRACKED_FOODS) break;
    if (!lifetime.foods.includes(food)) {
      lifetime.foods.push(food);
      draft.changed = true;
    }
  }

  markLighterDay(draft, context);
  settle(draft, context, earned, ringsBefore, false);
  return finish(state, draft, earned);
}

function cleanSpeciesIds(ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of ids) {
    if (typeof raw !== 'string') continue;
    const id = raw.trim();
    if (!id || id.length > MAX_SPECIES_ID_LENGTH || id === '__proto__' || out.includes(id)) continue;
    out.push(id);
    if (out.length >= MAX_TRACKED_SPECIES) break;
  }
  return out;
}

/**
 * The player has the world open and it reported how it is. Arrives about once a
 * second, so the journal is returned untouched unless something a day, a week or
 * a milestone turns on has changed.
 *
 * Until a meal has been logged in this world, its condition is not the player's
 * doing and earns nothing. Visits and the field guide count from the start.
 */
export function worldObserved(
  state: ProgressionState,
  observation: WorldObservation,
  ctx: ProgressContext,
  options: ReduceOptions = {},
): ProgressResult {
  const now = safeNow(ctx.nowMs);
  const context = { ...ctx, nowMs: now };
  const today = dayKey(now);
  const draft: Draft = { state: cloneState(state), changed: false };
  const earned: Earned[] = [];
  const ringsBefore = totalRings(state);

  rollWeek(draft, now, earned);
  if (options.visit !== false) markVisit(draft, now, earned);

  const { week, worldRecord } = draft.state;
  const inThisWeek = weekKey(now) === week.key;
  const score = Number.isFinite(observation.score)
    ? Math.max(0, Math.min(100, Math.round(observation.score)))
    : 0;
  // Until a meal is logged here, the world's condition is not the player's doing.
  const counts = worldRecord.mealsLogged;

  const worldDay = Number.isFinite(observation.worldDay)
    ? Math.max(0, Math.floor(observation.worldDay))
    : worldRecord.worldDay;
  if (worldDay !== worldRecord.worldDay) {
    worldRecord.worldDay = worldDay;
    draft.changed = true;
  }

  // A world that already has a guide and gains a species it never had is a bigger world
  // now. Its animal count rises for that, not for what the player ate.
  const hadGuide = Object.keys(worldRecord.species).length > 0;
  for (const id of cleanSpeciesIds(observation.species)) {
    const record = worldRecord.species[id];
    if (!record) {
      if (Object.keys(worldRecord.species).length >= MAX_TRACKED_SPECIES) continue;
      worldRecord.species[id] = { first: today, days: 1, last: today };
      draft.changed = true;
      if (hadGuide && isNewcomerSpecies(id) && worldRecord.wasThin) {
        // So a thinned-out world is not counted as recovered because newcomers arrived.
        // It has to reach lively, thin and come back again with the animals it has now.
        worldRecord.wasThin = false;
        worldRecord.peakWildlife = 0;
      }
    } else if (record.last !== today) {
      worldRecord.species[id] = { ...record, days: record.days + 1, last: today };
      draft.changed = true;
    }
  }

  const wildlife = Number.isFinite(observation.wildlife)
    ? Math.max(0, Math.round(observation.wildlife))
    : 0;
  const forestPct = Number.isFinite(observation.forestPct)
    ? Math.max(0, Math.min(100, Math.floor(observation.forestPct)))
    : 0;

  if (inThisWeek && week.startBalance === null) {
    week.startBalance = score;
    // A week whose world goal is out of reach where the world stands now gets one
    // that can be reached from there.
    const outOfReach =
      (week.worldGoal === 'lively-days' && wildlife < LIVELY_ANIMALS) ||
      (week.worldGoal === 'green-days' && forestPct < GREEN_FOREST_PCT);
    if (counts && outOfReach && !week.done.includes(week.worldGoal)) {
      week.worldGoal = 'turn-the-tide';
    }
    draft.changed = true;
  }

  if (counts) {
    if (wildlife >= LIVELY_ANIMALS) {
      if (worldRecord.lastLivelyDay !== today) {
        worldRecord.lastLivelyDay = today;
        worldRecord.livelyDays += 1;
        draft.changed = true;
      }
      if (inThisWeek && !week.livelyDays.includes(today)) {
        week.livelyDays.push(today);
        draft.changed = true;
      }
      if (worldRecord.wasThin) {
        worldRecord.wasThin = false;
        worldRecord.recovered = true;
        draft.changed = true;
      }
    } else if (
      !worldRecord.wasThin &&
      worldRecord.peakWildlife >= LIVELY_ANIMALS &&
      wildlife <= LIVELY_ANIMALS - THIN_MARGIN
    ) {
      // Thinned out means it fell well below lively, not that a new world is still
      // filling up or that a count is wobbling on the line.
      worldRecord.wasThin = true;
      draft.changed = true;
    }
    if (wildlife >= TEEMING_ANIMALS && worldRecord.lastTeemingDay !== today) {
      worldRecord.lastTeemingDay = today;
      worldRecord.teemingDays += 1;
      draft.changed = true;
    }
    if (
      wildlife > worldRecord.peakWildlife &&
      (Math.floor(wildlife / WILDLIFE_STEP) > Math.floor(worldRecord.peakWildlife / WILDLIFE_STEP) ||
        (wildlife >= LIVELY_ANIMALS && worldRecord.peakWildlife < LIVELY_ANIMALS) ||
        (wildlife >= TEEMING_ANIMALS && worldRecord.peakWildlife < TEEMING_ANIMALS))
    ) {
      worldRecord.peakWildlife = wildlife;
      draft.changed = true;
    }

    if (forestPct >= GREEN_FOREST_PCT && inThisWeek && !week.greenDays.includes(today)) {
      week.greenDays.push(today);
      draft.changed = true;
    }

    if (observation.pondStatus === 'Oxygenated') {
      if (worldRecord.pondWasLow) {
        worldRecord.pondWasLow = false;
        worldRecord.pondCleared = true;
        draft.changed = true;
      }
    } else if (observation.pondStatus !== null && !worldRecord.pondWasLow) {
      worldRecord.pondWasLow = true;
      draft.changed = true;
    }

    if (inThisWeek && week.startBalance !== null) {
      const gain = score - week.startBalance;
      if (gain > week.bestGain) {
        week.bestGain = gain;
        draft.changed = true;
      }
    }
  }

  if (!draft.changed && earned.length === 0) return { state, earned };
  settle(draft, context, earned, ringsBefore, options.credited === true);
  return finish(state, draft, earned);
}

/**
 * The player tapped an animal in the world. The first tap of a species stamps it
 * Spotted in the field guide. A species the guide has not recorded yet is recorded now.
 */
export function speciesSpotted(
  state: ProgressionState,
  speciesId: string,
  ctx: ProgressContext,
): ProgressResult {
  const [id] = cleanSpeciesIds([speciesId]);
  if (!id) return { state, earned: [] };
  const existing = state.worldRecord.species[id];
  if (existing?.spottedAt !== undefined) return { state, earned: [] };
  if (!existing && Object.keys(state.worldRecord.species).length >= MAX_TRACKED_SPECIES) {
    return { state, earned: [] };
  }
  const now = safeNow(ctx.nowMs);
  const today = dayKey(now);
  const draft: Draft = { state: cloneState(state), changed: true };
  const earned: Earned[] = [];
  const ringsBefore = totalRings(state);
  draft.state.worldRecord.species[id] = {
    ...(existing ?? { first: today, days: 1, last: today }),
    spottedAt: now,
  };
  settle(draft, { ...ctx, nowMs: now }, earned, ringsBefore, false);
  return finish(state, draft, earned);
}

/** The world accepted an item the player placed. */
export function itemPlaced(state: ProgressionState, ctx: ProgressContext): ProgressResult {
  const now = safeNow(ctx.nowMs);
  const draft: Draft = { state: cloneState(state), changed: true };
  const earned: Earned[] = [];
  const ringsBefore = totalRings(state);
  draft.state.lifetime.placed += 1;
  settle(draft, { ...ctx, nowMs: now }, earned, ringsBefore, false);
  return finish(state, draft, earned);
}

/**
 * The world reported what is placed. The journal notes the first planting seen at
 * full size and the first visitors, and is returned untouched otherwise.
 */
export function placesObserved(
  state: ProgressionState,
  items: readonly PlacedReading[],
  ctx: ProgressContext,
): ProgressResult {
  const plantings = new Set(
    UNLOCKS.filter((unlock) => unlock.effect.type === 'place' && unlock.effect.kind === 'planting').map(
      (unlock) => unlock.id,
    ),
  );
  const grown =
    !state.lifetime.fullGrown && items.some((item) => plantings.has(item.kind) && item.growth >= 1);
  const visited = !state.lifetime.visitorsSeen && items.some((item) => item.visitors > 0);
  if (!grown && !visited) return { state, earned: [] };
  const now = safeNow(ctx.nowMs);
  const draft: Draft = { state: cloneState(state), changed: true };
  const earned: Earned[] = [];
  const ringsBefore = totalRings(state);
  if (grown) draft.state.lifetime.fullGrown = true;
  if (visited) draft.state.lifetime.visitorsSeen = true;
  settle(draft, { ...ctx, nowMs: now }, earned, ringsBefore, false);
  return finish(state, draft, earned);
}

/**
 * The player started a new world. Everything earned stays earned: rings, rank,
 * unlocks and every milestone. What was a record of the old world starts again:
 * its field guide, its counts toward world milestones not yet earned, and this
 * week's world days.
 */
export function worldReset(state: ProgressionState, world: WorldIdentity): ProgressionState {
  const next = cloneState(state);
  next.world = { seed: world.seed >>> 0, createdAt: world.createdAt };
  next.worldRecord = newWorldRecord();
  next.week = {
    ...next.week,
    // A world goal already finished this week stays finished.
    worldGoal: next.week.done.includes(next.week.worldGoal)
      ? next.week.worldGoal
      : worldGoalFor(weekIndex(next.week.key)),
    startBalance: null,
    bestGain: 0,
    livelyDays: [],
    greenDays: [],
  };
  return next;
}

/** The player has looked at the Journal: nothing is new any more. */
export function markSeen(state: ProgressionState): ProgressionState {
  return state.unseen.length === 0 ? state : { ...state, unseen: [] };
}
