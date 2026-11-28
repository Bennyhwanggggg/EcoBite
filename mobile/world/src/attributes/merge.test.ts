import { describe, expect, it } from 'vitest';

import { mergeAttributes } from './merge';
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
