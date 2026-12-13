import { describe, expect, it } from 'vitest';

import type { MealRecord } from '../meals/types';
import { NEUTRAL_ATTRIBUTES } from '../meals/mealModel';
import { LIVELY_ANIMALS } from './catalog';
import { createProgression, mealLogged, THIN_MARGIN, worldObserved } from './progressionModel';
import { FOUNDING_SPECIES, isNewcomerSpecies } from './roster';
import type { ProgressionState, WorldObservation } from './types';

const DAY = 86_400_000;
const START = new Date(2026, 11, 7, 9).getTime();
const WORLD = { seed: 11, createdAt: START - 20 * DAY };

/** Counts are given relative to the lively line, so the line can move without this test. */
const LIVELY = LIVELY_ANIMALS + 4;
const THIN = LIVELY_ANIMALS - THIN_MARGIN - 3;

const MEAL: MealRecord = {
  id: 'meal-1',
  at: START,
  source: 'manual',
  name: 'Test meal',
  foods: [],
  chips: [],
  match: 'picked',
  attrs: { ...NEUTRAL_ATTRIBUTES },
};

function reading(wildlife: number, species: readonly string[]): WorldObservation {
  return { score: 80, wildlife, forestPct: 20, pondStatus: 'Oxygenated', species, worldDay: 20 };
}

/** A journal with a meal logged, taken through one reading a day. */
function play(
  state: ProgressionState,
  days: readonly { wildlife: number; species: readonly string[] }[],
  fromDay = 0,
): { state: ProgressionState; earned: string[] } {
  const earned: string[] = [];
  let next = state;
  days.forEach((day, index) => {
    const result = worldObserved(next, reading(day.wildlife, day.species), {
      nowMs: START + (fromDay + index) * DAY + 3_600_000,
      meals: [MEAL],
      legacyBaseline: null,
    });
    next = result.state;
    for (const e of result.earned) if (e.kind === 'milestone') earned.push(e.id);
  });
  return { state: next, earned };
}

function started(): ProgressionState {
  return mealLogged(createProgression(WORLD, START), MEAL, {
    nowMs: START,
    meals: [MEAL],
    legacyBaseline: null,
  }).state;
}

const FOUNDERS = FOUNDING_SPECIES.slice(0, 20);
const NEWCOMERS = ['beaver', 'lynx', 'heron'];

describe('a world that gains species it never had', () => {
  it('knows the species every world began with from the ones that came later', () => {
    expect(FOUNDING_SPECIES).toHaveLength(23);
    for (const id of FOUNDING_SPECIES) expect(isNewcomerSpecies(id)).toBe(false);
    for (const id of NEWCOMERS) expect(isNewcomerSpecies(id)).toBe(true);
  });

  it('earns Recovery when the same animals come back, as before', () => {
    const thinned = play(started(), [
      { wildlife: LIVELY, species: FOUNDERS },
      { wildlife: THIN, species: FOUNDERS.slice(0, 16) },
    ]);
    expect(thinned.state.worldRecord.wasThin).toBe(true);
    // The four species the world lost return. They are old friends, not newcomers.
    const back = play(thinned.state, [{ wildlife: LIVELY, species: FOUNDERS }], 2);
    expect(back.earned).toContain('recovery');
  });

  it('does not count newcomers lifting a thinned world past the line as a recovery', () => {
    const thinned = play(started(), [
      { wildlife: LIVELY, species: FOUNDERS },
      { wildlife: THIN, species: FOUNDERS },
    ]);
    expect(thinned.state.worldRecord.wasThin).toBe(true);

    // The newcomers arrive over several readings, and the count climbs past the line.
    const arriving = play(
      thinned.state,
      [
        { wildlife: THIN + 2, species: [...FOUNDERS, NEWCOMERS[0]!] },
        { wildlife: THIN + 6, species: [...FOUNDERS, NEWCOMERS[0]!, NEWCOMERS[1]!] },
        { wildlife: LIVELY + 3, species: [...FOUNDERS, ...NEWCOMERS] },
        { wildlife: LIVELY + 9, species: [...FOUNDERS, ...NEWCOMERS] },
      ],
      2,
    );
    expect(arriving.earned).not.toContain('recovery');
    expect(arriving.state.worldRecord).toMatchObject({ wasThin: false, recovered: false });
    // The newcomers are in the field guide like any other species.
    for (const id of NEWCOMERS) expect(arriving.state.worldRecord.species[id]).toBeDefined();
    // The most animals seen is counted from the bigger world on.
    expect(arriving.state.worldRecord.peakWildlife).toBe(LIVELY + 9);
  });

  it('still earns Recovery afterwards, for thinning and coming back with the animals it has now', () => {
    const grown = play(started(), [
      { wildlife: LIVELY, species: FOUNDERS },
      { wildlife: THIN, species: FOUNDERS },
      { wildlife: LIVELY + 9, species: [...FOUNDERS, ...NEWCOMERS] },
    ]);
    expect(grown.earned).not.toContain('recovery');
    const again = play(
      grown.state,
      [
        { wildlife: THIN, species: [...FOUNDERS, ...NEWCOMERS] },
        { wildlife: LIVELY, species: [...FOUNDERS, ...NEWCOMERS] },
      ],
      3,
    );
    expect(again.earned).toContain('recovery');
  });

  it('leaves a world that was never thin alone when newcomers arrive', () => {
    const lively = play(started(), [{ wildlife: LIVELY + 2, species: FOUNDERS }]);
    const peak = lively.state.worldRecord.peakWildlife;
    const grown = play(lively.state, [{ wildlife: LIVELY, species: [...FOUNDERS, ...NEWCOMERS] }], 1);
    expect(grown.state.worldRecord.peakWildlife).toBe(peak);
    expect(grown.state.worldRecord.wasThin).toBe(false);
  });

  it('does not treat a new world’s first reading as newcomers arriving', () => {
    // A world made after the roster grew holds everything from its first reading.
    const first = play(started(), [{ wildlife: LIVELY, species: [...FOUNDERS, ...NEWCOMERS] }]);
    expect(first.state.worldRecord.peakWildlife).toBeGreaterThanOrEqual(LIVELY_ANIMALS);
    const thinned = play(first.state, [{ wildlife: THIN, species: [...FOUNDERS, ...NEWCOMERS] }], 1);
    const back = play(thinned.state, [{ wildlife: LIVELY, species: [...FOUNDERS, ...NEWCOMERS] }], 2);
    expect(back.earned).toContain('recovery');
  });
});
