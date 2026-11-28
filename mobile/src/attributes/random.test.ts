import { describe, expect, it } from 'vitest';

import { createRng, RandomAttributeProvider, randomAttributes, randomFoodChips } from './random';

describe('RandomAttributeProvider', () => {
  it('is deterministic for a seed', () => {
    expect(randomAttributes('food', 42)).toEqual(randomAttributes('food', 42));
    expect(randomAttributes('health', 99)).toEqual(randomAttributes('health', 99));
  });

  it('clamps to 0..1', () => {
    for (const kind of ['food', 'health'] as const) {
      const attrs = new RandomAttributeProvider(kind, 7).getAttributes();
      for (const v of Object.values(attrs)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('health tends toward higher energy', () => {
    const health = new RandomAttributeProvider('health', 11).getAttributes();
    expect(health.energy).toBeGreaterThan(0.35);
  });

  it('returns 2–4 food chips', () => {
    const chips = randomFoodChips(5);
    expect(chips.length).toBeGreaterThanOrEqual(2);
    expect(chips.length).toBeLessThanOrEqual(4);
  });
});

describe('createRng', () => {
  it('stays in unit interval', () => {
    const rnd = createRng(123);
    for (let i = 0; i < 20; i += 1) {
      const v = rnd();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
