import { describe, expect, it } from 'vitest';

import * as randomModule from './random';
import { createRng, RandomAttributeProvider, randomAttributes } from './random';

describe('RandomAttributeProvider', () => {
  it('is deterministic for a seed', () => {
    expect(randomAttributes('health', 99)).toEqual(randomAttributes('health', 99));
  });

  it('clamps to 0..1', () => {
    const attrs = new RandomAttributeProvider('health', 7).getAttributes();
    for (const v of Object.values(attrs)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('health tends toward higher energy', () => {
    const health = new RandomAttributeProvider('health', 11).getAttributes();
    expect(health.energy).toBeGreaterThan(0.35);
  });

  it('has no random meal generator', () => {
    expect(Object.keys(randomModule)).not.toContain('randomFoodChips');
    expect(new RandomAttributeProvider('health', 3).id).toBe('random-health');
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
