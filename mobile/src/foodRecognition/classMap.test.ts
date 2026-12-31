import { describe, expect, it } from 'vitest';
import encoderLabels from './encoderLabels.json';

import {
  attributesForFoodClass,
  FOOD101_LABELS,
  listMappedFoodLabels,
  MIN_FOOD_CONFIDENCE,
  unrecognizedMealAttributes,
  UNRECOGNIZED_MEAL_CHIPS,
} from './classMap';

describe('Food-101 class to EcoBite attributes', () => {
  it('maps both encoders and keeps every Food-101 fallback label', () => {
    expect(FOOD101_LABELS).toHaveLength(101);
    expect(encoderLabels.slice(0, 101)).toEqual(FOOD101_LABELS);
    expect(new Set(encoderLabels).size).toBe(encoderLabels.length);
    expect(listMappedFoodLabels()).toEqual(encoderLabels.filter((label) => !label.startsWith('_')));
  });

  it('turns plants, meat, seafood, and dairy into different attribute profiles', () => {
    const salad = attributesForFoodClass('greek_salad');
    const steak = attributesForFoodClass('steak');
    const sushi = attributesForFoodClass('sushi');
    const cheese = attributesForFoodClass('cheese_plate');
    const fries = attributesForFoodClass('french_fries');
    expect(salad && steak && sushi && cheese && fries).toBeTruthy();
    if (!salad || !steak || !sushi || !cheese || !fries) return;

    expect(salad.shares.plants).toBeGreaterThan(steak.shares.plants);
    expect(steak.shares.meat).toBeGreaterThan(salad.shares.meat);
    expect(steak.attrs.trophicPressure).toBeGreaterThan(salad.attrs.trophicPressure);
    expect(steak.attrs.landIntensity).toBeGreaterThan(salad.attrs.landIntensity);
    expect(sushi.shares.seafood).toBeGreaterThan(steak.shares.seafood);
    expect(cheese.shares.dairy).toBeGreaterThan(sushi.shares.dairy);
    expect(fries.shares.processed).toBeGreaterThan(salad.shares.processed);
    expect(fries.attrs.pollution).toBeGreaterThan(salad.attrs.pollution);

    expect(salad.chips[0]).toBe('Greek Salad');
    expect(salad.chips).toContain('Leafy greens');
    expect(steak.chips).toContain('Red meat');
    expect(sushi.chips).toContain('Fish');
    expect(cheese.chips).toContain('Dairy');
    expect(attributesForFoodClass('pizza')?.chips).toEqual([
      'Pizza',
      'Dairy',
      'Processed snack',
    ]);
  });

  it('keeps every mapped profile inside the attribute schema', () => {
    for (const label of listMappedFoodLabels()) {
      const mapped = attributesForFoodClass(label);
      expect(mapped, label).not.toBeNull();
      if (!mapped) continue;
      const shareTotal = Object.values(mapped.shares).reduce((sum, value) => sum + value, 0);
      expect(shareTotal).toBeCloseTo(1, 6);
      for (const value of Object.values(mapped.attrs)) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
      expect(mapped.chips.length).toBeGreaterThan(0);
      expect(mapped.chips.length).toBeLessThanOrEqual(3);
    }
  });

  it('does not invent a class for an unknown label', () => {
    expect(attributesForFoodClass('not_a_food')).toBeNull();
    expect(MIN_FOOD_CONFIDENCE).toBeGreaterThan(0);
    expect(MIN_FOOD_CONFIDENCE).toBeLessThan(1);
  });

  it('uses one stable neutral meal when recognition is not trusted', () => {
    const first = unrecognizedMealAttributes();
    const second = unrecognizedMealAttributes();
    expect(second).toEqual(first);
    expect(UNRECOGNIZED_MEAL_CHIPS).toEqual(['Unrecognized meal']);
    expect(first).not.toEqual(attributesForFoodClass('steak')?.attrs);
    expect(first).not.toEqual(attributesForFoodClass('greek_salad')?.attrs);
  });
});
