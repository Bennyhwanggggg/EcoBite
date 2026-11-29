import { describe, expect, it } from 'vitest';

import {
  buildInsightsViewModel,
  isLegacyExtinctSave,
  reconcileWorldInsightsSnapshot,
  shouldHydrateSavedInsights,
} from '../insights/insightsModel';

const sampleLand = {
  forestArea: 0.28,
  treeArea: 0.24,
  waterArea: 0.18,
  dirtArea: 0.16,
  lavaArea: 0.04,
  flowerArea: 0.12,
};

describe('useGameController legacy save & insights guards (M3)', () => {
  it('flags pre-PR-#9 extincted v1 saves without spatial entities while preserving v2 or living saves', () => {
    expect(isLegacyExtinctSave(null)).toBe(false);
    expect(
      isLegacyExtinctSave({
        worldSeed: 1,
        simTime: 20,
        attributes: {
          landIntensity: 0.3,
          waterDemand: 0.3,
          trophicPressure: 0.3,
          pollution: 0.15,
          recovery: 0.5,
          energy: 0.5,
        },
        version: 1,
        state: {
          populations: [
            { speciesId: 'grass', count: 40 },
            { speciesId: 'rabbit', count: 0 },
            { speciesId: 'deer', count: 0 },
          ],
          landCover: sampleLand,
        },
      }),
    ).toBe(true);

    expect(
      isLegacyExtinctSave({
        worldSeed: 1,
        simTime: 20,
        attributes: {
          landIntensity: 0.3,
          waterDemand: 0.3,
          trophicPressure: 0.3,
          pollution: 0.15,
          recovery: 0.5,
          energy: 0.5,
        },
        version: 1,
        state: {
          entities: [],
          populations: [{ speciesId: 'rabbit', count: 0 }],
          landCover: sampleLand,
        },
      }),
    ).toBe(false);

    expect(
      isLegacyExtinctSave({
        worldSeed: 1,
        simTime: 20,
        attributes: {
          landIntensity: 0.3,
          waterDemand: 0.3,
          trophicPressure: 0.3,
          pollution: 0.15,
          recovery: 0.5,
          energy: 0.5,
        },
        version: 1,
        state: {
          populations: [{ speciesId: 'rabbit', count: 6 }],
          landCover: sampleLand,
        },
      }),
    ).toBe(false);
  });

  it('skips hydrating stale pre-PR-#15 lastInsights lacking botanical & pond telemetry', () => {
    expect(shouldHydrateSavedInsights(null)).toBe(false);
    expect(
      shouldHydrateSavedInsights({
        simTime: 12,
        populations: [],
        landCover: sampleLand,
        timeSeries: [],
        callouts: [],
      }),
    ).toBe(false);

    expect(
      shouldHydrateSavedInsights({
        simTime: 12,
        populations: [],
        landCover: sampleLand,
        botanical: {
          totalStands: 340,
          activeSpeciesCount: 39,
          catalogSpeciesTotal: 45,
          meanHealth: 0.9,
          floweringCount: 95,
          fruitingCount: 64,
          groups: [],
        },
        pond: {
          dissolvedOxygen: 0.82,
          floatingCover: 0.16,
          underwaterLight: 0.72,
          hypoxiaRisk: 'none',
        },
        timeSeries: [],
        callouts: [],
      }),
    ).toBe(true);
  });

  it('preserves real-world dayCycle and lastSimulatedAtMs across Insights reconciliation & HUD view-model', () => {
    const reconciled = reconcileWorldInsightsSnapshot([], {
      simTime: 180,
      lastSimulatedAtMs: 1_764_381_000_000,
      dayCycle: {
        localHour: 22.5,
        formattedClock: '10:30 PM',
        phase: 'night',
        phaseLabel: 'Moonlit Night',
        isNight: true,
      },
      populations: [{ speciesId: 'wolf', count: 3 }],
      landCover: sampleLand,
      timeSeries: [],
      callouts: [],
    });

    expect(reconciled.lastSimulatedAtMs).toBe(1_764_381_000_000);
    expect(reconciled.dayCycle?.phase).toBe('night');

    const vm = buildInsightsViewModel(reconciled);
    expect(vm.dayCycle?.formattedClock).toBe('10:30 PM');
    expect(vm.dayCycle?.phaseLabel).toBe('Moonlit Night');
    expect(vm.dayCycle?.isNight).toBe(true);
  });
});
