import { describe, expect, it } from 'vitest';

import { dietToAttributes } from '../attributes/diet';
import { DIET_PRESETS } from '../attributes/types';
import { unrecognizedMealAttributes } from '../foodRecognition/classMap';
import { listCatalogFoods, resolveFoods } from '../meals/foodCatalog';
import { NEUTRAL_ATTRIBUTES } from '../meals/mealModel';
import { FRIENDLY_MEAL_MARGIN, isWorldFriendlyMeal, worldFriendliness } from './mealScore';

describe('world-friendly meals', () => {
  it('scores the balanced plate at zero and orders the reference diets', () => {
    expect(worldFriendliness(NEUTRAL_ATTRIBUTES)).toBe(0);
    const score = (id: keyof typeof DIET_PRESETS) =>
      worldFriendliness(dietToAttributes(DIET_PRESETS[id].shares));
    expect(score('plant-forward')).toBeGreaterThan(score('mediterranean'));
    expect(score('mediterranean')).toBeGreaterThan(FRIENDLY_MEAL_MARGIN);
    expect(score('balanced')).toBeCloseTo(0, 10);
    expect(score('livestock-heavy')).toBeLessThan(0);
    expect(score('extractive')).toBeLessThan(score('livestock-heavy'));
  });

  it('never calls a meal the app could not identify friendly or unfriendly', () => {
    const attrs = unrecognizedMealAttributes();
    expect(worldFriendliness(attrs)).toBeCloseTo(0, 10);
    expect(isWorldFriendlyMeal({ attrs, match: 'neutral' })).toBe(false);
    // Even with attributes that would pass, a neutral estimate is not counted.
    expect(
      isWorldFriendlyMeal({
        attrs: dietToAttributes(DIET_PRESETS['plant-forward'].shares),
        match: 'neutral',
      }),
    ).toBe(false);
  });

  it('counts a useful share of the food list, and plants before meat', () => {
    const foods = listCatalogFoods();
    const friendly = foods.filter((food) =>
      isWorldFriendlyMeal({ attrs: resolveFoods([food]).attrs, match: 'picked' }),
    );
    // About a fifth of the list on its own: the salads, legumes and vegetable dishes.
    // Enough for "5 world-friendly meals" to be reachable, and far from every food.
    expect(friendly.length).toBeGreaterThanOrEqual(25);
    expect(friendly.length / foods.length).toBeLessThan(0.5);

    const byId = (id: string) => foods.find((food) => food.id === id)!;
    const friendlyIds = new Set(friendly.map((food) => food.id));
    for (const id of ['greek_salad', 'edamame', 'miso_soup']) {
      expect(byId(id), id).toBeTruthy();
      expect(friendlyIds.has(id), id).toBe(true);
    }
    for (const id of ['steak', 'hamburger', 'baby_back_ribs']) {
      expect(byId(id), id).toBeTruthy();
      expect(friendlyIds.has(id), id).toBe(false);
    }
  });

  it('survives attributes that are not numbers', () => {
    const broken = { ...NEUTRAL_ATTRIBUTES, pollution: Number.NaN };
    expect(worldFriendliness(broken)).toBe(0);
    expect(isWorldFriendlyMeal({ attrs: broken, match: 'picked' })).toBe(false);
  });
});
