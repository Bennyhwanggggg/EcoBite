import { describe, expect, it } from 'vitest';

import { DietAttributeProvider, dietToAttributes, normalizeDiet } from './diet';
import { DIET_PRESETS } from './types';

describe('normalizeDiet', () => {
  it('sums to 1', () => {
    const n = normalizeDiet({
      plants: 2,
      meat: 1,
      dairy: 1,
      seafood: 1,
      processed: 1,
    });
    const sum = Object.values(n).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 5);
  });
});

describe('dietToAttributes / DietAttributeProvider', () => {
  it('maps plant-forward to higher recovery than livestock-heavy', () => {
    const plant = dietToAttributes(DIET_PRESETS['plant-forward'].shares);
    const livestock = dietToAttributes(DIET_PRESETS['livestock-heavy'].shares);
    expect(plant.recovery).toBeGreaterThan(livestock.recovery);
    expect(livestock.landIntensity).toBeGreaterThan(plant.landIntensity);
    expect(livestock.trophicPressure).toBeGreaterThan(plant.trophicPressure);
  });

  it('provider getAttributes matches dietToAttributes', () => {
    const shares = DIET_PRESETS.balanced.shares;
    const provider = new DietAttributeProvider(shares);
    expect(provider.getAttributes()).toEqual(dietToAttributes(shares));
  });
});
