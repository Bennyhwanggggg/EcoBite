import { describe, expect, it } from 'vitest';

import { gateRepeats, loadBudgets, median } from '../../scripts/frameBudget.mjs';

function phase(
  jsP50: number,
  snapP50: number,
  calls = 344,
  triangles = 856000,
  snapP95 = 105,
  jsP95 = jsP50 + 15,
) {
  return {
    jsMs: { p50: jsP50, p95: jsP95 },
    snapMs: { p50: snapP50, p95: snapP95 },
    calls: { p95: calls },
    triangles: { p95: triangles },
  };
}

function sample(overrides: {
  js?: number;
  snap?: number;
  snapP95?: number;
  jsP95?: number;
  calls?: number;
  triangles?: number;
  animals?: number;
  capFlora?: number;
  capAnimals?: number;
} = {}) {
  return {
    idle: phase(
      overrides.js ?? 22,
      overrides.snap ?? 21,
      overrides.calls ?? 344,
      overrides.triangles ?? 856000,
      overrides.snapP95 ?? 40,
      overrides.jsP95,
    ),
    pan: phase(
      overrides.js ?? 18,
      overrides.snap ?? 20,
      overrides.calls ?? 425,
      overrides.triangles ?? 870000,
      overrides.snapP95 ?? 40,
      overrides.jsP95,
    ),
    counts: {
      animals: overrides.animals ?? 237,
      capFlora: overrides.capFlora ?? 2054,
      capAnimals: overrides.capAnimals ?? 145,
    },
  };
}

describe('frame budget gate', () => {
  const budgets = loadBudgets();

  it('keeps p50 ceilings, restored p95 ceilings, and strict counts', () => {
    expect(budgets.idle).toEqual({
      jsMsP50Max: 30,
      jsMsP95Max: 55,
      snapMsP50Max: 40,
      snapMsP95Max: 100,
      callsP95Max: 430,
      trianglesP95Max: 1050000,
    });
    expect(budgets.pan).toEqual({
      jsMsP50Max: 30,
      jsMsP95Max: 55,
      snapMsP50Max: 40,
      snapMsP95Max: 100,
      callsP95Max: 520,
      trianglesP95Max: 1050000,
    });
    expect(budgets.liveliness).toEqual({ animalsMin: 200, capFloraMin: 1600, capAnimalsMin: 120 });
  });

  it('passes when one repeat has the flaky CI snapshot tail and another repeat does not', () => {
    const repeats = [
      sample({ snap: 21.3, snapP95: 105 }),
      sample({ snap: 13.0, snapP95: 22 }),
      sample({ snap: 23.7, snapP95: 107 }),
    ];
    const result = gateRepeats(repeats, budgets) as {
      violations: string[];
      gated: { idle: { snapMsP50: number; snapMsP95: number } };
    };
    expect(result.violations).toEqual([]);
    expect(result.gated.idle.snapMsP50).toBe(21.3);
    expect(result.gated.idle.snapMsP95).toBe(22);
    expect(median([21.3, 13.0, 23.7])).toBe(21.3);
  });

  it('fails a hitch on every repeat when p50 stays inside the budget', () => {
    const repeats = [
      sample({ snap: 18, snapP95: 160, js: 12, jsP95: 70 }),
      sample({ snap: 19, snapP95: 170, js: 14, jsP95: 80 }),
      sample({ snap: 17, snapP95: 155, js: 13, jsP95: 64 }),
    ];
    const result = gateRepeats(repeats, budgets);
    expect(result.violations.some((line) => line.includes('snapshot ms p50'))).toBe(false);
    expect(result.violations.some((line) => line.includes('jsMs p50'))).toBe(false);
    expect(result.violations.some((line) => line.includes('snapshot ms p95 best'))).toBe(true);
    expect(result.violations.some((line) => line.includes('jsMs p95 best'))).toBe(true);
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

  it('prints the worst idle js p50 without treating it as a gate', () => {
    const result = gateRepeats(
      [sample({ js: 18 }), sample({ js: 42 }), sample({ js: 20 })],
      budgets,
    ) as { violations: string[]; gated: { idle: { jsMsP50: number; jsMsP50Worst: number } } };
    expect(result.violations.some((line) => line.includes('jsMs p50'))).toBe(false);
    expect(result.gated.idle.jsMsP50).toBe(20);
    expect(result.gated.idle.jsMsP50Worst).toBe(42);
  });

  it('fails when the median render-tick p50 leaves the CI band', () => {
    const result = gateRepeats([sample({ js: 36 }), sample({ js: 22 }), sample({ js: 33 })], budgets);
    expect(result.violations.some((line) => line.includes('jsMs p50 median'))).toBe(true);
  });
});
