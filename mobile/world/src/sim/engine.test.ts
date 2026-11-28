import { describe, expect, it } from 'vitest';

import { dietToAttributes } from '../attributes/diet';
import {
  applyAttributes,
  createSession,
  FIXED_DT,
  populationCounts,
  step,
  tick,
} from './engine';
import { foodWebEdges, ANIMAL_SPECIES, FLORA_SPECIES } from './species';
import { deserializeSession, serializeSession, serializeSessionToJson } from './serialize';
import type { GameSession } from './types';

function runSteps(session: GameSession, n: number): GameSession {
  let current = session;
  for (let i = 0; i < n; i += 1) current = step(current);
  return current;
}

function countOf(session: GameSession, speciesId: string): number {
  return session.state.populations.find((p) => p.speciesId === speciesId)?.count ?? 0;
}

describe('species content bar', () => {
  it('includes ≥6 animals plus flora metrics', () => {
    expect(ANIMAL_SPECIES.length).toBeGreaterThanOrEqual(6);
    expect(FLORA_SPECIES).toEqual(
      expect.arrayContaining(['grass', 'shrubs', 'trees', 'flowers']),
    );
    const session = createSession(1);
    expect(session.state.populations.length).toBe(
      ANIMAL_SPECIES.length + FLORA_SPECIES.length,
    );
    expect(session.state.landCover.waterArea).toBeGreaterThan(0);
    expect(session.state.landCover.dirtArea).toBeGreaterThan(0);
    expect(session.state.landCover.lavaArea).toBeGreaterThan(0);
  });

  it('exposes a non-empty who-eats-whom graph', () => {
    const edges = foodWebEdges();
    expect(edges.some((e) => e.predator === 'wolf' && e.prey === 'rabbit')).toBe(
      true,
    );
    expect(edges.some((e) => e.predator === 'rabbit' && e.prey === 'grass')).toBe(
      true,
    );
  });
});

describe('fixed-timestep determinism', () => {
  it('advances simTime by FIXED_DT per step', () => {
    const next = step(createSession(7));
    expect(next.simTime).toBeCloseTo(FIXED_DT);
  });

  it('is deterministic for the same seed', () => {
    const a = runSteps(createSession(42), 40);
    const b = runSteps(createSession(42), 40);
    expect(a.state.populations).toEqual(b.state.populations);
    expect(a.state.landCover).toEqual(b.state.landCover);
  });

  it('tick accumulates fractional dt into fixed steps', () => {
    let session = createSession(3);
    session = tick(session, FIXED_DT / 2);
    expect(session.simTime).toBe(0);
    expect(session.timeAccumulator).toBeCloseTo(FIXED_DT / 2);
    session = tick(session, FIXED_DT / 2);
    expect(session.simTime).toBeCloseTo(FIXED_DT);
    expect(session.timeAccumulator).toBeCloseTo(0);
  });
});

describe('trophic rules', () => {
  it('herbivores reduce plant stocks when abundant', () => {
    let session = createSession(11);
    // Boost rabbits and give plentiful grass.
    session = {
      ...session,
      state: {
        ...session.state,
        populations: session.state.populations.map((p) => {
          if (p.speciesId === 'rabbit') return { ...p, count: 50, hunger: 0.6 };
          if (p.speciesId === 'grass') return { ...p, count: 80 };
          if (p.speciesId === 'wolf') return { ...p, count: 0 };
          if (p.speciesId === 'falcon') return { ...p, count: 0 };
          return p;
        }),
      },
    };
    const grassBefore = countOf(session, 'grass');
    session = step(session);
    expect(countOf(session, 'grass')).toBeLessThan(grassBefore);
  });

  it('predators reduce prey when predators are abundant', () => {
    let session = createSession(13);
    session = {
      ...session,
      state: {
        ...session.state,
        populations: session.state.populations.map((p) => {
          if (p.speciesId === 'wolf') return { ...p, count: 20, hunger: 0.7 };
          if (p.speciesId === 'rabbit') return { ...p, count: 40, hunger: 0.2 };
          if (p.speciesId === 'deer') return { ...p, count: 20, hunger: 0.2 };
          return p;
        }),
      },
    };
    const rabbitsBefore = countOf(session, 'rabbit');
    session = step(session);
    expect(countOf(session, 'rabbit')).toBeLessThan(rabbitsBefore);
  });

  it('well-fed herbivores reproduce over time', () => {
    let session = createSession(17);
    session = {
      ...session,
      attributes: applyAttributes(session, {
        recovery: 0.9,
        pollution: 0.05,
        trophicPressure: 0.05,
      }).attributes,
      state: {
        ...session.state,
        landCover: {
          forestArea: 0.35,
          treeArea: 0.3,
          waterArea: 0.2,
          dirtArea: 0.15,
          lavaArea: 0.02,
          flowerArea: 0.28,
        },
        populations: session.state.populations.map((p) => {
          // Start below habitat capacity so births can accumulate.
          if (p.speciesId === 'rabbit') return { ...p, count: 4, hunger: 0.05 };
          if (p.speciesId === 'grass') return { ...p, count: 100 };
          if (p.speciesId === 'flowers') return { ...p, count: 40 };
          if (p.speciesId === 'wolf') return { ...p, count: 0 };
          if (p.speciesId === 'bear') return { ...p, count: 0 };
          if (p.speciesId === 'falcon') return { ...p, count: 0 };
          if (p.speciesId === 'bird') return { ...p, count: 0 };
          return p;
        }),
      },
    };
    const before = countOf(session, 'rabbit');
    session = runSteps(session, 80);
    expect(countOf(session, 'rabbit')).toBeGreaterThan(before);
  });

  it('starving populations decline', () => {
    let session = createSession(19);
    session = {
      ...session,
      state: {
        ...session.state,
        populations: session.state.populations.map((p) => {
          if (p.speciesId === 'deer') return { ...p, count: 15, hunger: 0.95 };
          if (p.speciesId === 'grass') return { ...p, count: 0.1 };
          if (p.speciesId === 'shrubs') return { ...p, count: 0.1 };
          if (p.speciesId === 'trees') return { ...p, count: 0.1 };
          return p;
        }),
      },
    };
    const before = countOf(session, 'deer');
    session = runSteps(session, 60);
    expect(countOf(session, 'deer')).toBeLessThan(before);
  });
});

describe('attribute → land cover cascades', () => {
  it('high pollution expands lava and shrinks flowers vs recovery diet', () => {
    const polluted = applyAttributes(createSession(21), {
      pollution: 0.95,
      landIntensity: 0.85,
      recovery: 0.05,
    });
    const restorative = applyAttributes(createSession(21), {
      pollution: 0.05,
      landIntensity: 0.15,
      recovery: 0.95,
    });

    const afterPolluted = runSteps(polluted, 100);
    const afterRest = runSteps(restorative, 100);

    expect(afterPolluted.state.landCover.lavaArea).toBeGreaterThan(
      afterRest.state.landCover.lavaArea,
    );
    expect(afterRest.state.landCover.flowerArea).toBeGreaterThan(
      afterPolluted.state.landCover.flowerArea,
    );
    expect(afterRest.state.landCover.forestArea).toBeGreaterThan(
      afterPolluted.state.landCover.forestArea,
    );
  });

  it('diet map apply shifts trophic pressure into the session', () => {
    const meaty = dietToAttributes({
      plants: 0.1,
      meat: 0.55,
      dairy: 0.15,
      seafood: 0.1,
      processed: 0.1,
    });
    const session = applyAttributes(createSession(23), meaty);
    expect(session.attributes.trophicPressure).toBeGreaterThan(0.4);
  });
});

describe('serialization', () => {
  it('round-trips session state for single autosave', () => {
    let session = runSteps(createSession(29), 25);
    session = applyAttributes(session, { recovery: 0.7 });
    const json = serializeSessionToJson(session);
    const restored = deserializeSession(json);
    expect(restored.worldSeed).toBe(session.worldSeed);
    expect(restored.simTime).toBeCloseTo(session.simTime);
    expect(restored.attributes).toEqual(session.attributes);
    expect(restored.state.landCover).toEqual(session.state.landCover);
    expect(populationCounts(restored.state)).toEqual(populationCounts(session.state));
  });

  it('serializeSession omits timeAccumulator (runtime-only)', () => {
    const blob = serializeSession(createSession(2));
    expect(blob).not.toHaveProperty('timeAccumulator');
    expect(blob.version).toBe(1);
  });
});
