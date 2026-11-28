import { describe, expect, it } from 'vitest';

import { dietToAttributes, normalizeDietShares } from './diet';
import { blendAttributes, mergeAttributes } from './merge';
import {
  DietAttributeProvider,
  RandomAttributeProvider,
  resolveProviders,
} from './providers';
import { DEFAULT_ATTRIBUTES } from './types';

describe('mergeAttributes', () => {
  it('clamps into [0, 1]', () => {
    const merged = mergeAttributes(DEFAULT_ATTRIBUTES, {
      pollution: 2,
      recovery: -1,
    });
    expect(merged.pollution).toBe(1);
    expect(merged.recovery).toBe(0);
    expect(merged.landIntensity).toBe(DEFAULT_ATTRIBUTES.landIntensity);
  });
});

describe('dietToAttributes', () => {
  it('maps plant-forward diets to higher recovery and lower land intensity', () => {
    const planty = dietToAttributes({
      plants: 0.8,
      meat: 0.05,
      dairy: 0.05,
      seafood: 0.05,
      processed: 0.05,
    });
    const meaty = dietToAttributes({
      plants: 0.1,
      meat: 0.5,
      dairy: 0.15,
      seafood: 0.05,
      processed: 0.2,
    });

    expect(planty.recovery).toBeGreaterThan(meaty.recovery);
    expect(meaty.landIntensity).toBeGreaterThan(planty.landIntensity);
    expect(meaty.trophicPressure).toBeGreaterThan(planty.trophicPressure);
  });

  it('normalizes zero shares to a uniform diet', () => {
    const n = normalizeDietShares({
      plants: 0,
      meat: 0,
      dairy: 0,
      seafood: 0,
      processed: 0,
    });
    expect(n.plants).toBeCloseTo(0.2);
    expect(n.plants + n.meat + n.dairy + n.seafood + n.processed).toBeCloseTo(1);
  });
});

describe('attribute providers', () => {
  it('DietAttributeProvider is deterministic for the same shares', () => {
    const a = new DietAttributeProvider({
      plants: 0.5,
      meat: 0.2,
      dairy: 0.1,
      seafood: 0.1,
      processed: 0.1,
    });
    const b = new DietAttributeProvider({
      plants: 0.5,
      meat: 0.2,
      dairy: 0.1,
      seafood: 0.1,
      processed: 0.1,
    });
    expect(a.getAttributes()).toEqual(b.getAttributes());
  });

  it('RandomAttributeProvider is seeded-deterministic', () => {
    const a = new RandomAttributeProvider('food', 99);
    const b = new RandomAttributeProvider('food', 99);
    const c = new RandomAttributeProvider('food', 100);
    expect(a.getAttributes()).toEqual(b.getAttributes());
    expect(a.getAttributes()).not.toEqual(c.getAttributes());
  });

  it('resolveProviders overlays diet then random food', () => {
    const diet = new DietAttributeProvider({
      plants: 0.7,
      meat: 0.1,
      dairy: 0.1,
      seafood: 0.05,
      processed: 0.05,
    });
    const food = new RandomAttributeProvider('food', 7);
    const resolved = resolveProviders([diet, food]);
    // Last provider wins channel-wise via merge of full vectors.
    expect(resolved).toEqual(food.getAttributes());
  });

  it('blendAttributes weights sources', () => {
    const low = { ...DEFAULT_ATTRIBUTES, pollution: 0 };
    const high = { ...DEFAULT_ATTRIBUTES, pollution: 1 };
    const blended = blendAttributes(
      [
        { vector: low, weight: 1 },
        { vector: high, weight: 1 },
      ],
      DEFAULT_ATTRIBUTES,
    );
    expect(blended.pollution).toBeCloseTo(0.5);
  });
});
