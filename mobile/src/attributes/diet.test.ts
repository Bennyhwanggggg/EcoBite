import { describe, expect, it } from 'vitest';

import {
  buildDietImpactPreview,
  DietAttributeProvider,
  dietToAttributes,
  findMatchingPreset,
  normalizeDiet,
  setFoodGroupShare,
} from './diet';
import { DIET_PRESETS, DIET_PRESET_ORDER } from './types';

describe('normalizeDiet & setFoodGroupShare', () => {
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

  it('rebalances remaining groups when sliding a single food group', () => {
    const updated = setFoodGroupShare(DIET_PRESETS.balanced.shares, 'plants', 0.65);
    const sum = Object.values(updated).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 5);
    expect(updated.plants).toBeCloseTo(0.65, 2);
  });
});

describe('diet presets & ecological impact preview', () => {
  it('exposes all 5 presets (Plant-Forward, Mediterranean, Balanced, High-Meat, Extractive)', () => {
    expect(DIET_PRESET_ORDER).toEqual([
      'plant-forward',
      'mediterranean',
      'balanced',
      'livestock-heavy',
      'extractive',
    ]);
    for (const id of DIET_PRESET_ORDER) {
      expect(findMatchingPreset(DIET_PRESETS[id].shares)).toBe(id);
    }
  });

  it('maps plant-forward to higher recovery than livestock-heavy and extractive', () => {
    const plant = dietToAttributes(DIET_PRESETS['plant-forward'].shares);
    const livestock = dietToAttributes(DIET_PRESETS['livestock-heavy'].shares);
    const extractive = dietToAttributes(DIET_PRESETS.extractive.shares);
    expect(plant.recovery).toBeGreaterThan(livestock.recovery);
    expect(livestock.landIntensity).toBeGreaterThan(plant.landIntensity);
    expect(livestock.trophicPressure).toBeGreaterThan(plant.trophicPressure);
    expect(extractive.pollution).toBeGreaterThan(plant.pollution);
  });

  it('builds immediate ecological impact badges for Land, Water, Biodiversity, and Carbon/Lava', () => {
    const plantBadges = buildDietImpactPreview(DIET_PRESETS['plant-forward'].shares);
    const extractiveBadges = buildDietImpactPreview(DIET_PRESETS.extractive.shares);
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
