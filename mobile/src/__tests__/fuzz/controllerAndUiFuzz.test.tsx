// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FoodScanAdapter, FoodScanOutcome } from '../../adapters/foodScanAdapter';
import type {
  HealthSyncAdapter,
  HealthSyncOutcome,
} from '../../adapters/healthSyncAdapter';
import { createRng } from '../../attributes/random';
import {
  buildEventHistorySections,
  buildNotificationBellModel,
} from '../../events/eventHistoryModel';
import {
  countUnreadEvents,
  MAX_EVENT_LOG_ENTRIES,
  MAX_EVENT_TEXT_LENGTH,
} from '../../events/eventLog';
import { mealEventRef, syncMealEvents } from '../../events/mealEvents';
import { buildInsightsViewModel } from '../../insights/insightsModel';
import { buildHudTopStatusModel } from '../../ui/hudModel';
import { buildManualMealDraft } from '../../meals/foodCatalog';
import { deriveEnvironmentAttributes, MEAL_HISTORY_LIMIT } from '../../meals/mealModel';
import type { MealDraft } from '../../meals/types';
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
const { ThemeProvider } = await import('../../theme/ThemeProvider');

const MEAL_FOOD_IDS: readonly unknown[] = [
  'greek_salad',
  'steak',
  'sushi',
  'lentils',
  'packaged-snack',
  'not-a-food',
  '__proto__',
  42,
  null,
];

const MEAL_TEXTS: readonly unknown[] = [
  'chicken curry with rice',
  'beef burger and fries',
  'lentil soup',
  'mystery special',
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
  'meals',
  'meal-entry',
  'food',
  'health',
  'insights',
  'settings',
  'events',
  null,
];

const NOISY_CALLOUT_TEXTS: readonly string[] = [
  'Canopy shifting.',
  'Lava scars are spreading — pollution and extractive pressure are stressing habitat.',
  'Pond dissolved oxygen dropped under dense surface shading — fish habitat faces hypoxia stress.',
  '   ',
  'B'.repeat(5_000),
  '🌋'.repeat(300),
];

const CALLOUT_KINDS: readonly string[] = ['c', 'lava', 'hypoxia', 'prey', 'catchup', '__proto__'];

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
        captureCamera: async (s = seed): Promise<FoodScanOutcome> => {
          const r = rng();
          if (r < 0.12) throw new Error('Simulated camera HAL crash');
          if (r < 0.24) return { status: 'canceled', source: 'camera' };
          if (r < 0.36) {
            return {
              status: 'permission_denied',
              source: 'camera',
              message: 'Camera permission denied',
            };
          }
          if (r < 0.48) {
            return { status: 'error', source: 'camera', message: 'Corrupt frame' };
          }
          return {
            status: 'ok',
            source: 'camera',
            chips: r < 0.6 ? [] : ['Leafy greens', 'Legumes'],
            ...(r > 0.8
              ? { recognition: { mode: 'model' as const, label: 'pizza', confidence: rng() * 3 - 1 } }
              : r > 0.7
                ? { recognition: { mode: 'fallback' as const, fallbackReason: 'low_confidence' as const } }
                : {}),
            attrs: {
              landIntensity: rng() > 0.85 ? Number.NaN : rng(),
              waterDemand: rng() > 0.85 ? Number.POSITIVE_INFINITY : rng(),
              trophicPressure: rng() > 0.85 ? -5 : rng(),
              pollution: rng(),
              recovery: rng(),
              energy: rng(),
            },
            uri: `ecobite-mock://camera/${s}`,
          };
        },
        pickFromLibrary: (s) => fuzzFoodAdapter.captureCamera(s),
        analyzeUri: async (uri): Promise<FoodScanOutcome> => {
          if (typeof uri !== 'string' || uri.includes('corrupt') || uri.length === 0) {
            return { status: 'error', source: 'library', message: 'Invalid URI' };
          }
          return fuzzFoodAdapter.captureCamera(seed);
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

        const actionRoll = Math.floor(rng() * 13);
        let resetThisAction = false;
        const loggedMealIds: string[] = [];
        const removedMealIds: string[] = [];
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
              // Meal logging: manual text, picked foods, hostile drafts, corrections, removals.
              const note = WEIRD_MEAL_STRINGS[Math.floor(rng() * WEIRD_MEAL_STRINGS.length)];
              const text = MEAL_TEXTS[Math.floor(rng() * MEAL_TEXTS.length)];
              const pick = () => MEAL_FOOD_IDS[Math.floor(rng() * MEAL_FOOD_IDS.length)];
              const op = rng();
              if (op < 0.3) {
                const logged = ctrl.logMeal(buildManualMealDraft({ text: rng() > 0.5 ? text : note }));
                if (logged) {
                  expect(Array.from(logged.name).length).toBeLessThanOrEqual(80);
                  loggedMealIds.push(logged.id);
                }
              } else if (op < 0.5) {
                const logged = ctrl.logMeal(
                  buildManualMealDraft({ text: note, pickedFoodIds: [pick(), pick()] }),
                );
                if (logged) loggedMealIds.push(logged.id);
              } else if (op < 0.7) {
                // A hostile draft straight into the controller, twice (rapid double-tap).
                const hostile = {
                  source: rng() > 0.5 ? 'photo' : 'telepathy',
                  match: rng() > 0.5 ? 'model' : '__proto__',
                  name: note,
                  note,
                  foods: [pick(), pick(), pick(), pick(), pick(), pick()],
                  chips: [note, note, 'ok'],
                  confidence: rng() > 0.5 ? Number.NaN : 40,
                  attrs: {
                    landIntensity: rng() > 0.8 ? Number.NaN : rng() * 2 - 0.3,
                    waterDemand: rng() > 0.8 ? Number.POSITIVE_INFINITY : rng(),
                    trophicPressure: rng(),
                    pollution: rng(),
                    recovery: rng(),
                    energy: rng(),
                  },
                } as unknown as MealDraft;
                for (const logged of [ctrl.logMeal(hostile), ctrl.logMeal(hostile)]) {
                  if (logged) loggedMealIds.push(logged.id);
                }
                ctrl.logMeal(null);
                ctrl.logMeal(undefined);
              } else if (op < 0.85) {
                const target = ctrl.meals[Math.floor(rng() * (ctrl.meals.length + 1))];
                const ok = ctrl.correctMeal(target?.id ?? 'missing-meal', [pick(), pick()]);
                expect(typeof ok).toBe('boolean');
                ctrl.correctMeal('missing-meal', 'steak' as unknown as unknown[]);
              } else {
                const target = ctrl.meals[Math.floor(rng() * (ctrl.meals.length + 1))];
                const removed = ctrl.removeMeal(target?.id ?? 'missing-meal');
                expect(typeof removed).toBe('boolean');
                if (removed && target) removedMealIds.push(target.id);
              }
              break;
            }
            case 3: {
              // Food scan rapid re-scans + corrupt URIs
              const uris = [undefined, 'corrupt://meal.jpg', '', 'ecobite-mock://camera/ok.jpg'];
              const pickedUri = uris[Math.floor(rng() * uris.length)];
              const p1 = ctrl.scanFood(
                rng() > 0.5 ? 'camera' : 'library',
                { uri: pickedUri, autoLog: true },
              );
              const p2 = ctrl.scanFood('library', { autoLog: rng() > 0.3 });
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
                  // From minutes to years of world time, so day boundaries are crossed.
                  simTime: rng() < 0.5 ? i * 15 : Math.floor(rng() * 800 * 86_400),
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
                    rng() > 0.4
                      ? Array.from({ length: 1 + Math.floor(rng() * 4) }, (_unused, n) => ({
                          id: `${CALLOUT_KINDS[Math.floor(rng() * CALLOUT_KINDS.length)]}-${i * 15 + n}`,
                          at: i * 15 + n,
                          text: NOISY_CALLOUT_TEXTS[
                            Math.floor(rng() * NOISY_CALLOUT_TEXTS.length)
                          ]!,
                        }))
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
              resetThisAction = true;
              break;
            }
            case 12: {
              // World runtime errors block the screen and land in the event history
              ctrl.onWorldMessage({
                type: 'world:error',
                message: rng() > 0.5 ? `WebGL context lost #${i % 3}` : ('' as string),
              });
              const way = rng();
              if (way < 0.4) ctrl.retryAfterFatalError();
              else if (way < 0.6) ctrl.startNewAfterFailedLoad();
              if (rng() > 0.6) ctrl.setSheet('events');
              if (rng() > 0.8) ctrl.clearEventLog();
              break;
            }
          }
        });

        // Assert invariants after EVERY single action!
        const snap = latestCtrl!;
        expect(['loading', 'title', 'tour', 'play']).toContain(snap.phase);
        expect(Number.isFinite(snap.tourStep)).toBe(true);
        expect(snap).not.toHaveProperty('diet');
        expect(snap).not.toHaveProperty('applyDiet');
        expect(snap.meals.length).toBeLessThanOrEqual(MEAL_HISTORY_LIMIT);
        const seenMealIds = new Set<string>();
        for (const meal of snap.meals) {
          expect(seenMealIds.has(meal.id)).toBe(false);
          seenMealIds.add(meal.id);
          expect(['photo', 'manual']).toContain(meal.source);
          expect(['model', 'picked', 'text', 'neutral']).toContain(meal.match);
          expect(meal.name.length).toBeGreaterThan(0);
          expect(meal.foods.length).toBeLessThanOrEqual(4);
          for (const v of Object.values(meal.attrs)) {
            expect(Number.isFinite(v)).toBe(true);
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1);
          }
        }
        for (const v of Object.values(
          deriveEnvironmentAttributes(snap.meals, Date.now(), snap.legacyBaseline),
        )) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        const hudVm = buildHudTopStatusModel(snap.insights, new Date(1_796_025_000_000));
        expect(Number.isFinite(hudVm.balanceScore)).toBe(true);
        expect(Number.isFinite(hudVm.creatureCount)).toBe(true);
        expect(Number.isFinite(hudVm.totalDays)).toBe(true);
        // The day count is whole real days of world time, never more.
        expect(hudVm.totalDays).toBe(
          Math.floor(Math.max(0, snap.insights?.simTime ?? 0) / 86_400),
        );

        // Event log stays bounded, well-formed and renderable after every action.
        const log = snap.eventLog;
        expect(log.events.length).toBeLessThanOrEqual(MAX_EVENT_LOG_ENTRIES);
        expect(log.readSeq).toBeLessThanOrEqual(log.seq);
        expect(new Set(log.events.map((e) => e.id)).size).toBe(log.events.length);
        for (const event of log.events) {
          expect(event.text.trim().length).toBeGreaterThan(0);
          expect(Array.from(event.text).length).toBeLessThanOrEqual(MAX_EVENT_TEXT_LENGTH);
          expect(Number.isFinite(event.at)).toBe(true);
          expect(event.firstAt).toBeLessThanOrEqual(event.at);
          expect(event.count).toBeGreaterThanOrEqual(1);
          expect(event.seq).toBeLessThanOrEqual(log.seq);
        }
        const unread = countUnreadEvents(log);
        expect(unread).toBeLessThanOrEqual(log.events.length);
        expect(buildNotificationBellModel(log).unreadCount).toBe(unread);
        expect(
          buildEventHistorySections(log, new Date(), snap.eventsNewSinceSeq).reduce(
            (rows, section) => rows + section.rows.length,
            0,
          ),
        ).toBe(log.events.length);
        if (snap.sheet === 'events') {
          expect(unread).toBe(0);
        }
        if (resetThisAction) {
          expect(log.events).toEqual([]);
          expect(log.seq).toBe(0);
          expect(snap.fatalError).toBeNull();
        }

        // Meal rows: one per logged meal, none for a removed meal, and all worded
        // the way the meal history is now.
        const refs = log.events.flatMap((e) => (e.ref ? [e.ref] : []));
        expect(new Set(refs).size).toBe(refs.length);
        for (const id of loggedMealIds) {
          if (!removedMealIds.includes(id)) expect(refs).toContain(mealEventRef(id));
        }
        for (const id of removedMealIds) {
          expect(refs).not.toContain(mealEventRef(id));
        }
        expect(syncMealEvents(log, snap.meals, snap.legacyBaseline)).toBe(log);

        // A fatal error is one of the known kinds, and only a world error can arise here.
        if (snap.fatalError) {
          expect(snap.fatalError.kind).toBe('world');
        }

        const insVm = buildInsightsViewModel(snap.insights);
        expect(Number.isFinite(insVm.totalWildlife)).toBe(true);
        expect(Number.isFinite(insVm.health.score)).toBe(true);
      }

      await harness.unmount();
      expect(appState.listenerCount).toBe(0);

      // Every attribute message the world received is finite, in range, and gradual
      // unless it starts a brand-new world.
      for (const msg of bridgeMessages as {
        type: string;
        source?: string;
        immediate?: boolean;
        attributes?: Record<string, number>;
      }[]) {
        if (msg.type !== 'shell:setAttributes') continue;
        for (const v of Object.values(msg.attributes ?? {})) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        if (msg.source) expect(msg.immediate).toBeUndefined();
        expect(msg.source).not.toBe('food');
      }
    }

    expect(executedActions).toBe(1320);

    // Also fuzz full HomeScreen UI component tree across rapid sheet mounts/unmounts & interactions!
    storage.mode = 'out_of_space_640';
    const screen = await mountMobileElement(
      React.createElement(ThemeProvider, null, React.createElement(HomeScreen)),
    );
    webViewCtrl.triggerLoadEnd();
    await screen.pressByLabel(/Enter Ecosystem|Continue World/);
    await screen.pressByLabel('Skip tour');

    for (const label of [
      'Meals',
      'Food Scan',
      'Health Sync',
      'Insights',
      'Settings',
      /^Notifications/,
    ]) {
      expect(await screen.pressByLabel(label)).toBe(true);
      expect(await screen.pressByLabel('Close')).toBe(true);
    }

    // The theme still switches when the device cannot store the choice.
    expect(await screen.pressByLabel('Settings')).toBe(true);
    for (const label of [
      'Dark theme',
      'Light theme',
      'Use system setting for theme',
      'Dark theme',
    ]) {
      expect(await screen.pressByLabel(label)).toBe(true);
      expect(screen.findByLabel(label)?.getAttribute('aria-checked')).toBe('true');
    }
    expect(await screen.pressByLabel('Close')).toBe(true);
    await screen.unmount();
  });
});
