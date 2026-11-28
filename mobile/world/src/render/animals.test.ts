import { describe, expect, it } from 'vitest';

import { ANIMAL_SPECIES } from '../sim/species';
import { ANIMAL_TYPES } from './animals';

describe('animal placeholders', () => {
  it('ships at least six distinct animal types aligned with sim', () => {
    expect(ANIMAL_TYPES.length).toBeGreaterThanOrEqual(6);
    expect([...ANIMAL_TYPES]).toEqual([...ANIMAL_SPECIES]);
  });
});
