import { describe, expect, it } from 'vitest';

import * as dietModule from './diet';
import {
  buildImpactBadges,
  DietAttributeProvider,
  dietToAttributes,
  normalizeDiet,
  sanitizeMealLabel,
} from './diet';
import { DEFAULT_DIET, DIET_PRESETS } from './types';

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

  it('falls back to even shares for empty or hostile input', () => {
    for (const bad of [null, undefined, {}, { plants: Number.NaN, meat: -3 }]) {
      const n = normalizeDiet(bad);
      expect(Object.values(n)).toEqual([0.2, 0.2, 0.2, 0.2, 0.2]);
    }
  });
});

describe('diet shares → environment attributes', () => {
  it('maps plant-forward to higher recovery than livestock-heavy and extractive', () => {
    const plant = dietToAttributes(DIET_PRESETS['plant-forward'].shares);
    const livestock = dietToAttributes(DIET_PRESETS['livestock-heavy'].shares);
    const extractive = dietToAttributes(DIET_PRESETS.extractive.shares);
    expect(plant.recovery).toBeGreaterThan(livestock.recovery);
    expect(livestock.landIntensity).toBeGreaterThan(plant.landIntensity);
    expect(livestock.trophicPressure).toBeGreaterThan(plant.trophicPressure);
    expect(extractive.pollution).toBeGreaterThan(plant.pollution);
  });

  it('keeps the balanced reference diet as the neutral default', () => {
    expect(DIET_PRESETS.balanced.shares).toEqual(DEFAULT_DIET);
  });

  it('builds read-only badges for Land, Water, Biodiversity, and Carbon/Lava', () => {
    const plantBadges = buildImpactBadges(dietToAttributes(DIET_PRESETS['plant-forward'].shares));
    const extractiveBadges = buildImpactBadges(dietToAttributes(DIET_PRESETS.extractive.shares));
    expect(plantBadges.map((b) => b.id)).toEqual([
      'land',
      'water',
      'biodiversity',
      'lava',
    ]);
    const plantBio = plantBadges.find((b) => b.id === 'biodiversity')!;
    const extBio = extractiveBadges.find((b) => b.id === 'biodiversity')!;
    expect(plantBio.scorePct).toBeGreaterThan(extBio.scorePct);
  });

  it('provider getAttributes matches dietToAttributes', () => {
    const shares = DIET_PRESETS.balanced.shares;
    const provider = new DietAttributeProvider(shares);
    expect(provider.getAttributes()).toEqual(dietToAttributes(shares));
  });
});

describe('no direct diet controls', () => {
  it('exports no helper for setting a food-group share or picking a preset', () => {
    const exported = Object.keys(dietModule);
    for (const removed of ['setFoodGroupShare', 'findMatchingPreset', 'mealCategoryToDiet']) {
      expect(exported).not.toContain(removed);
    }
  });
});

describe('sanitizeMealLabel', () => {
  it('strips control characters, collapses whitespace, and caps by code point', () => {
    expect(sanitizeMealLabel('  Herbed\u0000 lentil \n bowl  ')).toBe('Herbed lentil bowl');
    expect(Array.from(sanitizeMealLabel('🌿'.repeat(300))).length).toBe(120);
    expect(sanitizeMealLabel(42)).toBe('');
    expect(sanitizeMealLabel('   ')).toBe('');
  });
});
