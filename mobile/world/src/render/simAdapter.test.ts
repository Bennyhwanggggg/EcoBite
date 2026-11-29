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
import { createTerrainField } from './terrain';

describe('simAdapter & Ecosystem-2 spherical terrain integration', () => {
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

  it('maps sim LandCover channels into visual fractions including mountain & grass metadata', () => {
    const fractions = landCoverToFractions(DEFAULT_LAND_COVER);
    expect(fractions.water).toBeGreaterThan(0);
    expect(fractions.lava).toBeGreaterThan(0);
    expect(fractions.mountain).toBeGreaterThan(0);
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

  it('builds a mock snapshot spanning all 23 animal species and a 32x32 TerrainGrid', () => {
    const snap = createMockVisualSnapshot(7);
    expect(snap.populations).toHaveLength(23);
    expect(snap.terrain?.width).toBe(32);
    expect(snap.terrain?.height).toBe(32);
  });

  it('wires GameSession live entities and 32x32 TerrainGrid 1:1 into WorldVisualSnapshot', () => {
    let session = createSession(99);
    while (session.simTime < 2) session = tick(session, 1 / 60);

    const counts = populationCounts(session);
    const snap = gameSessionToVisualSnapshot(session);

    expect(snap.entities).toBe(session.state.entities);
    expect(snap.terrain).toBe(session.state.terrain);
    expect(snap.floraStands).toBe(session.state.floraStands);
    expect(snap.pondState).toBe(session.state.pondState);
    expect((snap.floraStands?.length ?? 0)).toBeGreaterThan(50);
    for (const row of snap.populations) {
      expect(row.count).toBe(counts[row.speciesId as keyof typeof counts]);
    }

    const viaGeneric = sessionToVisualSnapshot(session);
    expect(viaGeneric.entities?.length).toBe(session.state.entities.length);
    expect(viaGeneric.floraStands?.length).toBe(session.state.floraStands.length);
    expect(viaGeneric.pondState).toEqual(session.state.pondState);
    expect(viaGeneric.terrain?.tiles.length).toBe(1024);
  });

  it('interpolates snow peaks, mountains, lakes, forests, and volcanic caldera onto exact sphere radii', () => {
    const session = createSession(20261128);
    const terrain = createTerrainField(session.worldSeed, session.state.terrain);

    const mtnFocus = terrain.findBiomeFocusPose('mountains');
    const lakeFocus = terrain.findBiomeFocusPose('lake');
    const volcanoFocus = terrain.findBiomeFocusPose('volcano');

    const peakSample = terrain.sample(mtnFocus.panX, mtnFocus.panZ - 4);
    const lakeSample = terrain.sample(lakeFocus.panX, lakeFocus.panZ);
    const volcanoSample = terrain.sample(volcanoFocus.panX, volcanoFocus.panZ);

    expect(peakSample.height).toBeGreaterThan(4.5);
    expect(lakeSample.height).toBeLessThan(0);
    expect(lakeSample.waterDepth).toBeGreaterThan(0.5);
    expect(volcanoSample.lavaIntensity).toBeGreaterThan(0.15);

    const pt = terrain.spherePoint(mtnFocus.panX, mtnFocus.panZ, peakSample.height);
    const dist = Math.hypot(pt.x, pt.y + terrain.sphereRadius, pt.z);
    expect(dist).toBeCloseTo(terrain.sphereRadius + peakSample.height, 5);
  });
});
