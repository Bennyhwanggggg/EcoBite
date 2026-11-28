import { describe, expect, it } from 'vitest';

import { ANIMAL_SPECIES } from '../sim/species';
import { ANIMAL_TYPES, representativeAgentCount } from './animals';

describe('animal placeholders', () => {
  it('ships at least six distinct animal types aligned with sim', () => {
    expect(ANIMAL_TYPES.length).toBeGreaterThanOrEqual(6);
    expect([...ANIMAL_TYPES]).toEqual([...ANIMAL_SPECIES]);
  });

  it('hides agents when populationCounts stock is near zero', () => {
    expect(representativeAgentCount(0)).toBe(0);
    expect(representativeAgentCount(0.2)).toBe(0);
    expect(representativeAgentCount(0.49)).toBe(0);
  });

  it('shows capped agents for living stocks (no forced min when extinct)', () => {
    expect(representativeAgentCount(0.5)).toBe(1);
    expect(representativeAgentCount(3.2)).toBe(3);
    expect(representativeAgentCount(40)).toBe(6);
  });
});
