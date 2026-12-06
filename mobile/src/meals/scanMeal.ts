import type { FoodScanOutcome } from '../adapters/foodScanAdapter';
import { UNRECOGNIZED_MEAL_CHIPS } from '../foodRecognition/classMap';
import { findCatalogFood } from './foodCatalog';
import type { MealDraft } from './types';

type ScanOk = Extract<FoodScanOutcome, { status: 'ok' }>;

/**
 * Turn a finished photo scan into a meal draft. A recognized dish keeps its
 * class as the food id so it can be corrected later; an unrecognized photo is
 * logged as the neutral estimate the scan already returned.
 */
export function mealDraftFromScan(outcome: ScanOk): MealDraft {
  const recognition = outcome.recognition;
  const chips = outcome.chips.filter((chip) => chip.trim().length > 0);
  const confidence = recognition?.confidence;

  if (recognition?.mode === 'fallback' || chips[0] === UNRECOGNIZED_MEAL_CHIPS[0]) {
    return {
      source: 'photo',
      match: 'neutral',
      name: UNRECOGNIZED_MEAL_CHIPS[0],
      foods: [],
      chips: ['Neutral estimate'],
      attrs: outcome.attrs,
      ...(confidence !== undefined ? { confidence } : {}),
    };
  }

  const food = recognition?.label ? findCatalogFood(recognition.label) : null;
  const name = food?.name ?? chips[0] ?? 'Scanned meal';
  return {
    source: 'photo',
    match: 'model',
    name,
    foods: food ? [food.id] : [],
    chips: chips.filter((chip) => chip !== name).slice(0, 4),
    attrs: outcome.attrs,
    ...(confidence !== undefined ? { confidence } : {}),
  };
}
