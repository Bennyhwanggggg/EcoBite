import { describe, expect, it } from 'vitest';

import { gateRepeats, loadBudgets, median } from '../../scripts/frameBudget.mjs';

function phase(jsP50: number, snapP50: number, calls = 344, triangles = 856000, snapP95 = 105) {
  return {
    jsMs: { p50: jsP50, p95: jsP50 + 15 },
    snapMs: { p50: snapP50, p95: snapP95 },
    calls: { p95: calls },
    triangles: { p95: triangles },
  };
}

function sample(overrides: {
  js?: number;
  snap?: number;
  snapP95?: number;
  calls?: number;
  triangles?: number;
  animals?: number;
  capFlora?: number;
  capAnimals?: number;
} = {}) {
  return {
    idle: phase(overrides.js ?? 22, overrides.snap ?? 21, overrides.calls ?? 344, overrides.triangles ?? 856000, overrides.snapP95 ?? 105),
    pan: phase(overrides.js ?? 18, overrides.snap ?? 20, overrides.calls ?? 425, overrides.triangles ?? 870000, overrides.snapP95 ?? 40),
    counts: {
      animals: overrides.animals ?? 237,
      capFlora: overrides.capFlora ?? 2054,
      capAnimals: overrides.capAnimals ?? 145,
    },
  };
}

describe('frame budget gate', () => {
  const budgets = loadBudgets();

  it('keeps p50 timing and strict counts, and does not budget timing p95', () => {
    expect(budgets.idle).toEqual({
      jsMsP50Max: 30,
      snapMsP50Max: 40,
      callsP95Max: 430,
      trianglesP95Max: 1050000,
    });
    expect(budgets.pan.callsP95Max).toBe(520);
    expect(budgets.liveliness).toEqual({ animalsMin: 200, capFloraMin: 1600, capAnimalsMin: 120 });
    expect(budgets.idle).not.toHaveProperty('snapMsP95Max');
    expect(budgets.idle).not.toHaveProperty('jsMsP95Max');
  });

  it('passes when snapshot p95 is the flaky CI tail and p50 stays in the observed band', () => {
    const repeats = [
      sample({ snap: 21.3, snapP95: 105 }),
      sample({ snap: 13.0, snapP95: 22 }),
      sample({ snap: 23.7, snapP95: 107 }),
    ];
    const result = gateRepeats(repeats, budgets) as {
      violations: string[];
      gated: { idle: { snapMsP50: number } };
    };
    expect(result.violations).toEqual([]);
    expect(result.gated.idle.snapMsP50).toBe(21.3);
    expect(median([21.3, 13.0, 23.7])).toBe(21.3);
  });

  it('fails a full-globe resample on snapshot p50 even when only the median is checked', () => {
    const repeats = [sample({ snap: 477 }), sample({ snap: 470 }), sample({ snap: 480 })];
    const result = gateRepeats(repeats, budgets);
    expect(result.violations.some((line) => line.includes('snapshot ms p50 median'))).toBe(true);
  });

  it('fails a single repeat that thins the world or adds draw calls', () => {
    const healthy = sample();
    const thin = gateRepeats([healthy, sample({ animals: 100, capAnimals: 40 }), healthy], budgets);
    expect(thin.violations.some((line) => line.startsWith('repeat 2: animal count'))).toBe(true);
    const heavy = gateRepeats([healthy, sample({ calls: 600, triangles: 1_400_000 }), healthy], budgets);
    expect(heavy.violations.some((line) => line.includes('draw calls p95'))).toBe(true);
    expect(heavy.violations.some((line) => line.includes('triangles p95'))).toBe(true);
  });

  it('fails when the median render-tick p50 leaves the CI band', () => {
    const result = gateRepeats([sample({ js: 36 }), sample({ js: 22 }), sample({ js: 33 })], budgets);
    expect(result.violations.some((line) => line.includes('jsMs p50 median'))).toBe(true);
  });
});
