import { describe, expect, it } from 'vitest';

import { createSession, populationCounts, tick } from '../sim';
import { DEFAULT_LAND_COVER } from '../sim/landCover';
import {
  createMockVisualSnapshot,
  gameSessionToVisualSnapshot,
  landCoverToFractions,
  normalizeLandCover,
  sessionToVisualSnapshot,
} from './simAdapter';

describe('simAdapter', () => {
  it('normalizes land cover fractions to sum ≈ 1', () => {
    const cover = normalizeLandCover({
      forest: 2,
      meadow: 2,
      dirt: 1,
      water: 1,
      lava: 1,
    });
    const sum =
      cover.forest + cover.meadow + cover.dirt + cover.water + cover.lava;
    expect(sum).toBeCloseTo(1, 5);
    expect(cover.forest).toBeGreaterThan(cover.lava);
  });

  it('maps sim LandCover channels into visual fractions', () => {
    const fractions = landCoverToFractions(DEFAULT_LAND_COVER);
    expect(fractions.water).toBeGreaterThan(0);
    expect(fractions.lava).toBeGreaterThan(0);
    expect(fractions.meadow).toBeCloseTo(
      DEFAULT_LAND_COVER.flowerArea /
        (DEFAULT_LAND_COVER.forestArea +
          DEFAULT_LAND_COVER.flowerArea +
          DEFAULT_LAND_COVER.dirtArea +
          DEFAULT_LAND_COVER.waterArea +
          DEFAULT_LAND_COVER.lavaArea),
      5,
    );
  });

  it('builds a mock snapshot with ≥6 animal types', () => {
    const snap = createMockVisualSnapshot(7);
    expect(snap.populations.length).toBeGreaterThanOrEqual(6);
  });

  it('consumes a real food-web GameSession landCover + populations', () => {
    const session = createSession(99);
    const snap = sessionToVisualSnapshot(session);
    expect(snap.simTime).toBe(0);
    expect(snap.worldSeed).toBe(99);
    expect(snap.populations.length).toBeGreaterThanOrEqual(8);
    expect(snap.landCover.forest).toBeGreaterThan(0);
    expect(snap.landCover.water).toBeGreaterThan(0);
    // Real land cover should match session state, not attribute heuristics alone.
    const fromState = landCoverToFractions(session.state.landCover);
    expect(snap.landCover.forest).toBeCloseTo(fromState.forest, 5);
    expect(snap.landCover.lava).toBeCloseTo(fromState.lava, 5);
  });

  it('gameSessionToVisualSnapshot mirrors populationCounts stocks', () => {
    let session = createSession(55);
    while (session.simTime < 3) session = tick(session, 1 / 60);
    const counts = populationCounts(session.state);
    const snap = gameSessionToVisualSnapshot(session);
    for (const row of snap.populations) {
      expect(row.count).toBe(counts[row.speciesId as keyof typeof counts]);
    }
  });
});
