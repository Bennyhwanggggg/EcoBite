// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FoodScanAdapter, FoodScanOutcome } from '../../adapters/foodScanAdapter';
import type {
  HealthSyncAdapter,
  HealthSyncOutcome,
} from '../../adapters/healthSyncAdapter';
import type { MealCategoryId } from '../../attributes/diet';
import { createRng } from '../../attributes/random';
import { buildInsightsViewModel } from '../../insights/insightsModel';
import { buildHudTopStatusModel } from '../../ui/hudModel';
import type { SheetId } from '../../ui/HudChrome';
import {
  FaultInjectingAsyncStorage,
  MockAppStateController,
  mountMobileElement,
} from '../helpers/mobileTestHarness';
import {
  buildMockWebViewComponent,
  buildReactNativeMockModule,
  buildSvgMockModule,
  createMockWebViewControl,
} from '../helpers/rnComponentMocks';

const storage = new FaultInjectingAsyncStorage();
const appState = new MockAppStateController();
const webViewCtrl = createMockWebViewControl();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) => storage.setItem(key, value),
    removeItem: (key: string) => storage.removeItem(key),
  },
}));

vi.mock('react-native', () => buildReactNativeMockModule(appState));

vi.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', null, children),
  useSafeAreaInsets: () => ({ top: 54, bottom: 34, left: 0, right: 0 }),
}));

vi.mock('react-native-svg', () => buildSvgMockModule());
vi.mock('react-native-webview', () => buildMockWebViewComponent(webViewCtrl));

const { flushAutosaveQueue, resetAutosaveStateForTests } = await import(
  '../../persistence/autosave'
);
const { useGameController } = await import('../../state/useGameController');
const { default: HomeScreen } = await import('../../app/index');

const MEAL_CATEGORIES: readonly MealCategoryId[] = [
  'plant-rich',
  'mediterranean',
  'balanced',
  'meat-heavy',
  'extractive',
  'custom',
];

const WEIRD_MEAL_STRINGS: readonly unknown[] = [
  '',
  '     \t\n\r   ',
  '🥗🌱🥑🍲🔥🐟🌾👨‍👩‍👧‍👦',
  '🌿'.repeat(250),
  'A'.repeat(10_000),
  'Null\u0000Byte\u0007Bell\u001FEscape',
  '{"__proto__":{"bad":1}}',
  null,
  undefined,
  42,
];

const SHEETS: readonly (SheetId | null)[] = [
  'diet',
  'food',
  'health',
  'insights',
  'settings',
  null,
];

describe('Fuzz Suite 2: Stateful Mobile Controller & UI Action Fuzzing (1,300+ actions)', () => {
  let unhandledRejections: unknown[] = [];
  let onUnhandled: ((reason: unknown) => void) | null = null;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    storage.reset();
    appState.reset();
    webViewCtrl.reset();
    resetAutosaveStateForTests();
    unhandledRejections = [];
    onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await flushAutosaveQueue();
    if (onUnhandled) {
      process.off('unhandledRejection', onUnhandled);
    }
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    expect(unhandledRejections).toEqual([]);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('executes 1,320 randomized controller, adapter, lifecycle, bridge & storage-fault actions across 6 seeds with 0 crashes & 0 NaNs', async () => {
    const seeds = [0xa11ce, 0xb0b55, 0xc0ffee, 0xd1e70, 0xe60b17, 0xf00d99];
    let executedActions = 0;

    for (const seed of seeds) {
      storage.reset();
      appState.reset();
      webViewCtrl.reset();
      resetAutosaveStateForTests();
      const rng = createRng(seed);

      const fuzzFoodAdapter: FoodScanAdapter = {
        scanSample: async (s = seed): Promise<FoodScanOutcome> => {
          const r = rng();
          if (r < 0.12) throw new Error('Simulated camera HAL crash');
          if (r < 0.24) return { status: 'canceled', source: 'sample' };
          if (r < 0.36) {
            return {
              status: 'permission_denied',
              source: 'sample',
              message: 'Camera permission denied',
            };
          }
          if (r < 0.48) {
            return { status: 'error', source: 'sample', message: 'Corrupt frame' };
          }
          return {
            status: 'ok',
            source: 'sample',
            chips: r < 0.6 ? [] : ['Leafy greens', 'Legumes'],
            attrs: {
              landIntensity: rng() > 0.85 ? Number.NaN : rng(),
              waterDemand: rng() > 0.85 ? Number.POSITIVE_INFINITY : rng(),
              trophicPressure: rng() > 0.85 ? -5 : rng(),
              pollution: rng(),
              recovery: rng(),
              energy: rng(),
            },
            uri: `ecobite-mock://sample/${s}`,
          };
        },
        captureCamera: (s) => fuzzFoodAdapter.scanSample(s),
        pickFromLibrary: (s) => fuzzFoodAdapter.scanSample(s),
        analyzeUri: async (uri): Promise<FoodScanOutcome> => {
          if (typeof uri !== 'string' || uri.includes('corrupt') || uri.length === 0) {
            return { status: 'error', source: 'library', message: 'Invalid URI' };
          }
          return fuzzFoodAdapter.scanSample(seed);
        },
      };

      const fuzzHealthAdapter: HealthSyncAdapter = {
        syncHealth: async (): Promise<HealthSyncOutcome> => {
          const r = rng();
          if (r < 0.15) throw new Error('HealthKit IPC disconnected');
          if (r < 0.3) {
            return {
              status: 'permission_denied',
              message: 'Health read permission denied',
            };
          }
          if (r < 0.42) {
            return { status: 'error', message: 'Sensor sample unavailable' };
          }
          const extremeValues = [0, -9999, 1e9, Number.NaN, Number.POSITIVE_INFINITY, 8450];
          const pickVal = () => extremeValues[Math.floor(rng() * extremeValues.length)]!;
          return {
            status: 'ok',
            metrics: {
              steps: pickVal(),
              sleepHours: pickVal(),
              workoutMinutes: pickVal(),
              category: 'movement',
              vitalityScore: pickVal(),
              attributes: {
                landIntensity: pickVal(),
                waterDemand: pickVal(),
                trophicPressure: pickVal(),
                pollution: pickVal(),
                recovery: pickVal(),
                energy: pickVal(),
              },
            },
          };
        },
      };

      let latestCtrl: ReturnType<typeof useGameController> | null = null;
      const bridgeMessages: unknown[] = [];
      const bridgeRef = {
        current: {
          post: (msg: unknown) => {
            if (rng() < 0.08) {
              // Simulate occasional bridge no-op before load
              return;
            }
            bridgeMessages.push(msg);
          },
        },
      };

      function ControllerProbe() {
        const ctrl = useGameController({
          bridgeRef: bridgeRef as never,
          foodScanAdapter: fuzzFoodAdapter,
          healthSyncAdapter: fuzzHealthAdapter,
        });
        latestCtrl = ctrl;
        return null;
      }

      const harness = await mountMobileElement(React.createElement(ControllerProbe));

      for (let i = 0; i < 220; i += 1) {
        executedActions += 1;
        const ctrl = latestCtrl!;
        expect(ctrl).toBeTruthy();

        // Randomly toggle disk fault mode (`healthy` vs `Code=640` vs `quota_exceeded` vs `io_error`).
        const faultRoll = rng();
        storage.mode =
          faultRoll < 0.6
            ? 'healthy'
            : faultRoll < 0.82
              ? 'out_of_space_640'
              : faultRoll < 0.92
                ? 'quota_exceeded'
                : 'io_error';

        const actionRoll = Math.floor(rng() * 12);
        await act(async () => {
          switch (actionRoll) {
            case 0: {
              // Cold boot / Continue World / Onboarding steps
              ctrl.startPlay();
              if (rng() > 0.5) ctrl.startPlay(); // Rapid double-tap!
              break;
            }
            case 1: {
              const op = rng();
              if (op < 0.45) ctrl.nextTourStep();
              else if (op < 0.75) ctrl.finishTour();
              else ctrl.replayTour();
              break;
            }
            case 2: {
              // Meal logging across all categories + weird strings + rapid double-tap
              const cat = MEAL_CATEGORIES[Math.floor(rng() * MEAL_CATEGORIES.length)]!;
              const note = WEIRD_MEAL_STRINGS[Math.floor(rng() * WEIRD_MEAL_STRINGS.length)];
              const res = ctrl.logMeal(cat, {
                note,
                customShares: {
                  plants: rng() > 0.8 ? Number.NaN : rng() * 2 - 0.3,
                  meat: rng() > 0.8 ? Number.POSITIVE_INFINITY : rng(),
                  dairy: rng(),
                  seafood: rng(),
                  processed: rng(),
                },
              });
              expect(res.note.length).toBeLessThanOrEqual(240);
              if (rng() > 0.6) {
                ctrl.applyDiet(res.diet, res.note);
              }
              break;
            }
            case 3: {
              // Food scan rapid re-scans + corrupt URIs
              const uris = [undefined, 'corrupt://meal.jpg', '', 'ecobite-mock://camera/ok.jpg'];
              const pickedUri = uris[Math.floor(rng() * uris.length)];
              const p1 = ctrl.scanFood(
                rng() > 0.5 ? 'camera' : 'library',
                { uri: pickedUri, autoApply: true },
              );
              const p2 = ctrl.scanFood('sample', { autoApply: true });
              const [o1, o2] = await Promise.all([p1, p2]);
              expect(['ok', 'permission_denied', 'canceled', 'error']).toContain(o1.status);
              expect(['ok', 'permission_denied', 'canceled', 'error']).toContain(o2.status);
              break;
            }
            case 4: {
              // Health sync with extreme / denied / thrown outcomes
              const h1 = await ctrl.syncHealth({
                category: rng() > 0.66 ? 'heart' : rng() > 0.33 ? 'recovery' : 'movement',
                autoApply: true,
              });
              expect(['ok', 'permission_denied', 'error']).toContain(h1.status);
              break;
            }
            case 5: {
              // Settings toggles & malformed inputs
              ctrl.updateSettings({
                audioEnabled: rng() > 0.5,
                reduceMotion: rng() > 0.5,
              });
              break;
            }
            case 6: {
              // Rapid sheet switching
              const s1 = SHEETS[Math.floor(rng() * SHEETS.length)] ?? null;
              const s2 = SHEETS[Math.floor(rng() * SHEETS.length)] ?? null;
              ctrl.setSheet(s1);
              ctrl.setSheet(s2);
              break;
            }
            case 7: {
              // Camera zoom / reset commands
              const actions = ['zoomIn', 'zoomOut', 'reset', 'focusBiome'] as const;
              ctrl.controlCamera(
                actions[Math.floor(rng() * actions.length)]!,
                'mountains',
              );
              break;
            }
            case 8: {
              // AppState background / inactive / active lifecycle transitions
              appState.emit(rng() > 0.5 ? 'background' : 'inactive');
              appState.emit('active');
              break;
            }
            case 9: {
              // World -> Shell messages (ready, insights, autosave, error, plus hostile values)
              ctrl.onWorldMessage({ type: 'world:ready' });
              ctrl.onWorldMessage({
                type: 'world:insights',
                snapshot: {
                  simTime: i * 15,
                  populations: [
                    { speciesId: 'rabbit', count: Math.floor(rng() * 25) },
                    { speciesId: 'wolf', count: Math.floor(rng() * 6) },
                    { speciesId: 'dolphin', count: Math.floor(rng() * 8) },
                  ],
                  landCover: {
                    forestArea: rng() * 0.45,
                    treeArea: rng() * 0.35,
                    waterArea: 0.2,
                    dirtArea: 0.12,
                    lavaArea: rng() * 0.35,
                    flowerArea: 0.1,
                  },
                  botanical: {
                    totalStands: 310,
                    activeSpeciesCount: 41,
                    catalogSpeciesTotal: 49,
                    meanHealth: 0.88,
                  },
                  pond: {
                    dissolvedOxygen: 0.76,
                    floatingCover: 0.18,
                    underwaterLight: 0.72,
                  },
                  timeSeries: [
                    {
                      t: i * 15,
                      populations: { rabbit: 12, wolf: 3 },
                      land: { treeArea: 0.3, waterArea: 0.2, lavaArea: 0.05 },
                    },
                  ],
                  callouts:
                    rng() > 0.7
                      ? [{ id: `c-${seed}-${i}`, at: i * 15, text: 'Canopy shifting.' }]
                      : [],
                },
              });
              break;
            }
            case 10: {
              // World autosave message (including stale pre-reset worldSeed test)
              ctrl.onWorldMessage({
                type: 'world:autosave',
                session: {
                  worldSeed: 9000 + (i % 3),
                  simTime: i * 12,
                  attributes: {
                    landIntensity: rng(),
                    waterDemand: rng(),
                    trophicPressure: rng(),
                    pollution: rng(),
                    recovery: rng(),
                    energy: rng(),
                  },
                  state: {
                    populations: [{ speciesId: 'deer', count: 7 }],
                    landCover: {
                      forestArea: 0.32,
                      treeArea: 0.28,
                      waterArea: 0.2,
                      dirtArea: 0.14,
                      lavaArea: 0.04,
                      flowerArea: 0.1,
                    },
                  },
                  version: 1,
                },
              });
              break;
            }
            case 11: {
              // Reset world mid-autosave (even while Code=640 out of space is active!)
              await ctrl.resetWorld();
              break;
            }
          }
        });

        // Assert invariants after EVERY single action!
        const snap = latestCtrl!;
        expect(['loading', 'title', 'tour', 'play']).toContain(snap.phase);
        expect(Number.isFinite(snap.tourStep)).toBe(true);
        for (const share of Object.values(snap.diet)) {
          expect(Number.isFinite(share)).toBe(true);
          expect(share).toBeGreaterThanOrEqual(0);
          expect(share).toBeLessThanOrEqual(1);
        }
        const hudVm = buildHudTopStatusModel(snap.insights, new Date(1_796_025_000_000));
        expect(Number.isFinite(hudVm.balanceScore)).toBe(true);
        expect(Number.isFinite(hudVm.creatureCount)).toBe(true);
        expect(Number.isFinite(hudVm.totalDays)).toBe(true);

        const insVm = buildInsightsViewModel(snap.insights);
        expect(Number.isFinite(insVm.totalWildlife)).toBe(true);
        expect(Number.isFinite(insVm.health.score)).toBe(true);
      }

      await harness.unmount();
      expect(appState.listenerCount).toBe(0);
    }

    expect(executedActions).toBe(1320);

    // Also fuzz full HomeScreen UI component tree across rapid sheet mounts/unmounts & interactions!
    storage.mode = 'out_of_space_640';
    const screen = await mountMobileElement(React.createElement(HomeScreen));
    webViewCtrl.triggerLoadEnd();
    await screen.pressByLabel(/Enter Ecosystem|Continue World/);
    await screen.pressByLabel('Skip tour');

    for (const label of ['Diet', 'Food Scan', 'Health Sync', 'Insights', 'Settings']) {
      expect(await screen.pressByLabel(label)).toBe(true);
      expect(await screen.pressByLabel('Close')).toBe(true);
    }
    await screen.unmount();
  });
});
