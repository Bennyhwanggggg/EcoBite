import type { AttributeVector } from '../attributes/types';
import { NEUTRAL_ATTRIBUTES } from '../meals/mealModel';
import type { MealRecord } from '../meals/types';

/**
 * How much lighter a set of attributes is on the world than the balanced
 * reference plate: the sum of how far land use, water draw, wildlife pressure and
 * pollution sit below it, and recovery above it. Zero for the balanced plate
 * itself, positive when lighter.
 */
export function worldFriendliness(attrs: AttributeVector): number {
  const n = NEUTRAL_ATTRIBUTES;
  const score =
    n.landIntensity -
    attrs.landIntensity +
    (n.waterDemand - attrs.waterDemand) +
    (n.trophicPressure - attrs.trophicPressure) +
    (n.pollution - attrs.pollution) +
    (attrs.recovery - n.recovery);
  return Number.isFinite(score) ? score : 0;
}

/** A single meal has to clear the balanced plate by this much to count as world-friendly. */
export const FRIENDLY_MEAL_MARGIN = 0.05;

/** A whole meal history has to clear it by this much for a day to count as lighter. */
export const LIGHTER_HISTORY_MARGIN = 0.03;

/** Fewer meals than this say too little about a diet for a day to count as lighter. */
export const LIGHTER_HISTORY_MIN_MEALS = 3;

/**
 * A world-friendly meal eases land, water, wildlife and air pressure compared
 * with a balanced plate. A meal the app could not identify counts as a balanced
 * plate, so it is neither friendly nor unfriendly. There is no opposite label.
 */
export function isWorldFriendlyMeal(meal: Pick<MealRecord, 'attrs' | 'match'>): boolean {
  if (meal.match === 'neutral') return false;
  return worldFriendliness(meal.attrs) >= FRIENDLY_MEAL_MARGIN;
}
