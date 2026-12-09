import { computeMealImpacts, type MealImpactBadge } from '../meals/mealModel';
import type { LegacyBaseline, MealRecord } from '../meals/types';
import {
  appendRefEvent,
  removeRefEvent,
  rewriteRefEvent,
  type EventLog,
} from './eventLog';

const MEAL_REF_PREFIX = 'meal:';

export function mealEventRef(mealId: string): string {
  return `${MEAL_REF_PREFIX}${mealId}`;
}

/**
 * One line for a logged meal: what it was, how it was logged, and what it did,
 * e.g. `Beef (manual entry): Land Use +4, Biodiversity −3.` The effect is the same
 * one the Meals sheet shows for that meal.
 */
export function describeMealEvent(
  meal: Pick<MealRecord, 'name' | 'source'>,
  badges: readonly MealImpactBadge[],
): string {
  const source = meal.source === 'photo' ? 'photo scan' : 'manual entry';
  const effect =
    badges.length === 0
      ? 'no noticeable change to your world'
      : badges
          .map((b) => `${b.label} ${b.deltaPct > 0 ? '+' : '−'}${Math.abs(b.deltaPct)}`)
          .join(', ');
  return `${meal.name} (${source}): ${effect}.`;
}

/**
 * Add the event-history row for a meal that was just logged. Every logged meal
 * gets its own row, however small its effect.
 */
export function recordMealLogged(
  log: EventLog,
  meals: readonly MealRecord[],
  legacy: LegacyBaseline | null | undefined,
  mealId: string,
  nowMs: number = Date.now(),
): EventLog {
  const meal = meals.find((m) => m.id === mealId);
  if (!meal) return log;
  const badges = computeMealImpacts(meals, legacy).get(mealId)?.badges ?? [];
  return appendRefEvent(
    log,
    { category: 'meal', text: describeMealEvent(meal, badges), ref: mealEventRef(mealId) },
    nowMs,
  );
}

/**
 * Reword the rows of meals that are still in the history so they say what the
 * Meals sheet says now. A corrected meal changes its own name and effect, and
 * correcting or removing a meal shifts the effect of the meals logged after it.
 * Rows of meals that have aged out of the history are left as they were.
 */
export function syncMealEvents(
  log: EventLog,
  meals: readonly MealRecord[],
  legacy: LegacyBaseline | null | undefined,
): EventLog {
  if (!log.events.some((e) => e.ref?.startsWith(MEAL_REF_PREFIX))) return log;
  const impacts = computeMealImpacts(meals, legacy);
  let next = log;
  for (const meal of meals) {
    next = rewriteRefEvent(
      next,
      mealEventRef(meal.id),
      describeMealEvent(meal, impacts.get(meal.id)?.badges ?? []),
    );
  }
  return next;
}

/** A removed meal never happened as far as the history goes: drop its row. */
export function removeMealEvent(log: EventLog, mealId: string): EventLog {
  return removeRefEvent(log, mealEventRef(mealId));
}
