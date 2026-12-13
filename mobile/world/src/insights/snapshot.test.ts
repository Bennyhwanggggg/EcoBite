import { describe, expect, it } from 'vitest';

import { dietToAttributes } from '../attributes/diet';
import {
  createSession,
  populationCounts,
  setAttributes,
  tick,
} from '../sim';
import { ANIMAL_SPECIES } from '../sim/species';
import { buildWorldInsightsSnapshot, populationsForInsights } from './snapshot';

describe('populationCounts → insights bridge', () => {
  it('insights populations match populationCounts exactly', () => {
    let session = createSession(41);
    while (session.simTime < 5) session = tick(session, 1 / 60);

    const counts = populationCounts(session.state);
    const rows = populationsForInsights(session.state);
    expect(rows.length).toBe(Object.keys(counts).length);
    for (const row of rows) {
      expect(row.count).toBe(counts[row.speciesId]);
    }

    const snapshot = buildWorldInsightsSnapshot(session, []);
    expect(snapshot.populations).toEqual(rows);
    expect(snapshot.simTime).toBe(session.simTime);
    expect(snapshot.landCover).toEqual(session.state.landCover);
    expect(snapshot.botanical?.catalogSpeciesTotal).toBe(51);
    expect(snapshot.botanical?.totalStands).toBe(session.state.floraStands.length);
    expect(snapshot.botanical?.activeSpeciesCount).toBeGreaterThan(10);
    const groupStandSum = (snapshot.botanical?.groups ?? []).reduce(
      (sum, g) => sum + g.standCount,
      0,
    );
    expect(groupStandSum).toBe(snapshot.botanical?.totalStands);
    expect(snapshot.pond?.dissolvedOxygen).toBeCloseTo(
      session.state.pondState.dissolvedOxygen,
      5,
    );
    expect(snapshot.pond?.floatingCover).toBeCloseTo(
      session.state.pondState.floatingCover,
      5,
    );
    expect(snapshot.pond?.underwaterLight).toBeCloseTo(
      session.state.pondState.underwaterLight,
      5,
    );
  });

  it('keeps animal stocks chartable after ~90s of default play', () => {
    let session = createSession(7);
    while (session.simTime < 90) session = tick(session, 1 / 60);

    const snapshot = buildWorldInsightsSnapshot(session, []);
    const animals = snapshot.populations.filter((p) =>
      (ANIMAL_SPECIES as readonly string[]).includes(p.speciesId),
    );
    const living = animals.filter((p) => p.count >= 0.5);
    expect(living.length).toBeGreaterThanOrEqual(6);

    for (const id of ['rabbit', 'deer', 'wolf'] as const) {
      const stock = animals.find((p) => p.speciesId === id);
      expect(stock?.count ?? 0).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('plant-forward diets sustain more herbivores than livestock-heavy', () => {
    const plant = dietToAttributes({
      plants: 0.7,
      meat: 0.05,
      dairy: 0.05,
      seafood: 0.05,
      processed: 0.15,
    });
    const meat = dietToAttributes({
      plants: 0.1,
      meat: 0.5,
      dairy: 0.2,
      seafood: 0.1,
      processed: 0.1,
    });

    let plantSession = setAttributes(createSession(11), plant);
    let meatSession = setAttributes(createSession(11), meat);
    while (plantSession.simTime < 90) plantSession = tick(plantSession, 1 / 60);
    while (meatSession.simTime < 90) meatSession = tick(meatSession, 1 / 60);

    const plantHerb =
      populationCounts(plantSession.state).rabbit +
      populationCounts(plantSession.state).deer;
    const meatHerb =
      populationCounts(meatSession.state).rabbit +
      populationCounts(meatSession.state).deer;
    expect(plantHerb).toBeGreaterThan(meatHerb);
  });
});
