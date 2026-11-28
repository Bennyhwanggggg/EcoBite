import { describe, expect, it } from 'vitest';

import { DEFAULT_ATTRIBUTES } from '../attributes/types';
import { deriveLandCover, maybeBuildCallout, mergeCallouts } from './callouts';

describe('mergeCallouts', () => {
  it('unions by id and keeps chronological order', () => {
    const merged = mergeCallouts(
      [
        { id: 'a', at: 5, text: 'shell' },
        { id: 'b', at: 12, text: 'older-world' },
      ],
      [
        { id: 'b', at: 12, text: 'world' },
        { id: 'c', at: 20, text: 'newer' },
      ],
    );
    expect(merged.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(merged.find((c) => c.id === 'b')?.text).toBe('world');
  });
});

describe('maybeBuildCallout', () => {
  it('emits when a major attribute swing occurs', () => {
    const callout = maybeBuildCallout({
      prevAttrs: { ...DEFAULT_ATTRIBUTES, pollution: 0.1 },
      nextAttrs: { ...DEFAULT_ATTRIBUTES, pollution: 0.5 },
      populations: [],
      landCover: deriveLandCover(DEFAULT_ATTRIBUTES),
      simTime: 30,
      recent: [],
    });
    expect(callout?.text.toLowerCase()).toContain('pollution');
  });

  it('rate-limits callouts', () => {
    const first = maybeBuildCallout({
      prevAttrs: { ...DEFAULT_ATTRIBUTES, landIntensity: 0.2 },
      nextAttrs: { ...DEFAULT_ATTRIBUTES, landIntensity: 0.6 },
      populations: [],
      landCover: deriveLandCover(DEFAULT_ATTRIBUTES),
      simTime: 10,
      recent: [],
    });
    expect(first).not.toBeNull();
    const second = maybeBuildCallout({
      prevAttrs: { ...DEFAULT_ATTRIBUTES, recovery: 0.2 },
      nextAttrs: { ...DEFAULT_ATTRIBUTES, recovery: 0.7 },
      populations: [],
      landCover: deriveLandCover(DEFAULT_ATTRIBUTES),
      simTime: 12,
      recent: first ? [first] : [],
    });
    expect(second).toBeNull();
  });
});

describe('deriveLandCover', () => {
  it('returns areas that sum near 1', () => {
    const land = deriveLandCover(DEFAULT_ATTRIBUTES);
    const sum =
      land.forestArea +
      land.treeArea +
      land.waterArea +
      land.dirtArea +
      land.lavaArea +
      land.flowerArea;
    expect(sum).toBeGreaterThan(0.9);
    expect(sum).toBeLessThan(1.2);
  });
});
