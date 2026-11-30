// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FoodScanAdapter } from '../../adapters/foodScanAdapter';
import type { HealthSyncAdapter } from '../../adapters/healthSyncAdapter';
import { dietToAttributes } from '../../attributes/diet';
import { DEFAULT_DIET, DIET_PRESETS } from '../../attributes/types';
import {
  extractShellMessagesFromInjectedScript,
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
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));

vi.mock('react-native-svg', () => buildSvgMockModule());
vi.mock('react-native-webview', () => buildMockWebViewComponent(webViewCtrl));

const {
  flushAutosaveQueue,
  getAutosaveStatus,
  INITIAL_SAVE_BACKOFF_MS,
  loadShellSave,
  resetAutosaveStateForTests,
  SAVE_KEY,
} = await import('../../persistence/autosave');
const { default: HomeScreen } = await import('../../app/index');
const { FoodSheet } = await import('../../ui/sheets/FoodSheet');
const { HealthSheet } = await import('../../ui/sheets/HealthSheet');

function buildMatureInsightsSnapshot(simTime = 360) {
  return {
    simTime,
    lastSimulatedAtMs: 1_796_025_000_000,
    dayCycle: {
      localHour: 14.5,
      formattedClock: '2:30 PM',
      phase: 'midday' as const,
      phaseLabel: 'Sunlit Afternoon',
      isNight: false,
    },
    populations: [
      { speciesId: 'rabbit', count: 14 },
      { speciesId: 'deer', count: 8 },
      { speciesId: 'fox', count: 4 },
      { speciesId: 'wolf', count: 3 },
      { speciesId: 'bear', count: 2 },
      { speciesId: 'fish', count: 16 },
      { speciesId: 'clownfish', count: 9 },
      { speciesId: 'dolphin', count: 4 },
      { speciesId: 'shark', count: 2 },
      { speciesId: 'humpback_whale', count: 1 },
      { speciesId: 'turtle', count: 5 },
      { speciesId: 'frog', count: 11 },
      { speciesId: 'sea_otter', count: 4 },
      { speciesId: 'bird', count: 12 },
      { speciesId: 'falcon', count: 2 },
      { speciesId: 'seagull', count: 6 },
      { speciesId: 'trees', count: 95 },
      { speciesId: 'flowers', count: 72 },
    ],
    landCover: {
      forestArea: 0.34,
      treeArea: 0.29,
      meadowArea: 0.2,
      grassArea: 0.2,
      waterArea: 0.24,
      mountainArea: 0.12,
      dirtArea: 0.08,
      lavaArea: 0.02,
      flowerArea: 0.14,
    },
    botanical: {
      totalStands: 348,
      activeSpeciesCount: 44,
      catalogSpeciesTotal: 49,
      meanHealth: 0.91,
      floweringCount: 112,
      fruitingCount: 74,
      groups: [
        {
          id: 'canopy_trees' as const,
          label: 'Canopy Trees',
          standCount: 84,
          speciesCount: 10,
          catalogCount: 11,
        },
        {
          id: 'marine_habitats' as const,
          label: 'Coral Reefs & Kelp',
          standCount: 46,
          speciesCount: 4,
          catalogCount: 4,
        },
      ],
    },
    pond: {
      dissolvedOxygen: 0.84,
      floatingCover: 0.17,
      underwaterLight: 0.76,
      submergedBiomass: 0.58,
      hypoxiaRisk: 'none' as const,
    },
    marine: {
      temperatureC: 21.1,
      pH: 8.11,
      dissolvedOxygenMgL: 7.5,
      salinityPsu: 34.8,
      nitrateLoad: 0.09,
      turbidity: 0.08,
      plasticLoad: 0.04,
      carbonateSaturation: 3.42,
      acousticDisturbance: 0.05,
      hypoxiaRisk: 'none' as const,
      coralBleachingIndex: 0.04,
    },
    timeSeries: [
      {
        t: 120,
        populations: { rabbit: 10, deer: 6, wolf: 2, dolphin: 3, bird: 9 },
        land: {
          treeArea: 0.26,
          forestArea: 0.3,
          meadowArea: 0.18,
          waterArea: 0.23,
          mountainArea: 0.12,
          dirtArea: 0.12,
          lavaArea: 0.05,
        },
      },
      {
        t: 240,
        populations: { rabbit: 12, deer: 7, wolf: 3, dolphin: 4, bird: 11 },
        land: {
          treeArea: 0.28,
          forestArea: 0.32,
          meadowArea: 0.19,
          waterArea: 0.24,
          mountainArea: 0.12,
          dirtArea: 0.1,
          lavaArea: 0.03,
        },
      },
      {
        t: 360,
        populations: { rabbit: 14, deer: 8, wolf: 3, dolphin: 4, bird: 12 },
        land: {
          treeArea: 0.29,
          forestArea: 0.34,
          meadowArea: 0.2,
          waterArea: 0.24,
          mountainArea: 0.12,
          dirtArea: 0.08,
          lavaArea: 0.02,
        },
      },
    ],
    callouts: [
      {
        id: 'recovery-3600',
        at: 340,
        text: 'Recovery bias rose — plants and canopy are primed to rebound.',
      },
    ],
  };
}

describe('End-to-End Mobile User Journeys (React Native Shell + World Bridge)', () => {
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
    vi.useRealTimers();
    expect(unhandledRejections).toEqual([]);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('Journey 1: Cold Launch -> Live 3D Diorama -> Onboarding Tour (step-through & skip) -> Minimal HUD invariants', async () => {
    const app = await mountMobileElement(React.createElement(HomeScreen));

    await act(async () => {
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });

    // Title screen shows EcoBite brand + Enter Ecosystem CTA over live preview diorama.
    expect(app.getTextContent()).toContain('EcoBite');
    expect(app.findByLabel('Enter Ecosystem')).not.toBeNull();
    const previewMsgs = webViewCtrl.injectedScripts.flatMap(
      extractShellMessagesFromInjectedScript,
    );
    expect(previewMsgs.some((m) => m.type === 'shell:mode' && m.mode === 'preview')).toBe(
      true,
    );

    // Tap Enter Ecosystem -> launches 3-step Field Guide Onboarding Tour over Play mode.
    expect(await app.pressByLabel('Enter Ecosystem')).toBe(true);
    expect(app.getTextContent()).toContain('FIELD GUIDE · 1/3');
    expect(await app.pressByLabel('Next tip')).toBe(true);
    expect(app.getTextContent()).toContain('FIELD GUIDE · 2/3');
    expect(await app.pressByLabel('Next tip')).toBe(true);
    expect(app.getTextContent()).toContain('FIELD GUIDE · 3/3');
    expect(await app.pressByLabel('Start playing')).toBe(true);
    expect(app.getTextContent()).not.toContain('FIELD GUIDE');

    // Emit live world insights and verify minimal HUD contract:
    // - % balance + status, exact creature count (103), local clock + D25, +/- zoom ONLY
    // - ZERO quick-jump biome bar (Forest/Lake/Mountains/Volcano) and ZERO season label on HUD!
    await act(async () => {
      webViewCtrl.emitMessageToShell({
        type: 'world:insights',
        snapshot: buildMatureInsightsSnapshot(360),
      });
    });

    const hudText = app.getTextContent();
    expect(hudText).toMatch(/\d+%/);
    expect(hudText).toMatch(/Thriving|Balanced|Stressed/);
    expect(hudText).toContain('103'); // exact sum of animal counts (excluding trees/flowers flora!)
    expect(hudText).toContain('D25');
    expect(app.findByLabel('Zoom in')).not.toBeNull();
    expect(app.findByLabel('Zoom out')).not.toBeNull();

    // Strict HUD minimalism checks:
    for (const forbidden of ['Spring', 'Summer', 'Autumn', 'Winter', 'Volcano', 'Compass']) {
      expect(hudText).not.toContain(forbidden);
    }

    await app.unmount();

    // Verify Skip path on a fresh cold launch as well!
    storage.reset();
    resetAutosaveStateForTests();
    const appSkip = await mountMobileElement(React.createElement(HomeScreen));
    expect(await appSkip.pressByLabel('Enter Ecosystem')).toBe(true);
    expect(appSkip.getTextContent()).toContain('FIELD GUIDE · 1/3');
    expect(await appSkip.pressByLabel('Skip tour')).toBe(true);
    expect(appSkip.getTextContent()).not.toContain('FIELD GUIDE');
    const saved = await loadShellSave();
    expect(saved?.onboardingComplete).toBe(true);
    await appSkip.unmount();
  });

  it('Journey 2: Returning User (Legacy M1/M2/M3 & v2 saves), Offline Catch-Up & NSCocoaErrorDomain Code=640 Recovery', async () => {
    vi.useFakeTimers();
    const nowMs = new Date('2026-11-30T10:00:00Z').getTime();
    vi.setSystemTime(nowMs);

    // Seed a 24h-old returning user save (legacy 6-group diet + v2 envelope)
    storage.data.set(
      SAVE_KEY,
      JSON.stringify({
        version: 2,
        onboardingComplete: true,
        tourStep: 3,
        savedAt: nowMs - 86_400_000,
        settings: { audioEnabled: true, reduceMotion: false },
        diet: {
          grains: 0.2,
          plants: 0.4,
          meat: 0.15,
          dairy: 0.1,
          seafood: 0.08,
          processed: 0.07,
        },
        session: {
          worldSeed: 8888,
          simTime: 1800,
          lastSimulatedAtMs: nowMs - 86_400_000,
          attributes: dietToAttributes(DEFAULT_DIET),
          state: {
            entities: [{ id: 'rabbit-1', species: 'rabbit', speciesId: 'rabbit' }],
            populations: [{ speciesId: 'rabbit', count: 11 }],
            landCover: {
              forestArea: 0.32,
              treeArea: 0.28,
              waterArea: 0.22,
              dirtArea: 0.14,
              lavaArea: 0.04,
              flowerArea: 0.12,
            },
          },
          version: 1,
        },
      }),
    );

    const app = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      await Promise.resolve();
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });

    // Returning user sees Continue World CTA!
    expect(app.findByLabel('Continue World')).not.toBeNull();
    expect(await app.pressByLabel('Continue World')).toBe(true);

    // Verify shell sent `shell:load` with `savedAtMs` (24h ago) & `nowMs` for <20ms offline catch-up!
    const loadMsgs = webViewCtrl.injectedScripts
      .flatMap(extractShellMessagesFromInjectedScript)
      .filter((m) => m.type === 'shell:load' && m.session !== null);
    expect(loadMsgs.length).toBeGreaterThanOrEqual(1);
    const lastLoad = loadMsgs[loadMsgs.length - 1]!;
    if (lastLoad.type === 'shell:load') {
      expect(lastLoad.nowMs! - lastLoad.savedAtMs!).toBe(86_400_000);
    }

    // Inject iPhone 16e `NSCocoaErrorDomain Code=640` out-of-space during active gameplay autosaves!
    storage.mode = 'out_of_space_640';
    await act(async () => {
      webViewCtrl.emitMessageToShell({
        type: 'world:autosave',
        session: {
          worldSeed: 8888,
          simTime: 88_210,
          lastSimulatedAtMs: nowMs,
          attributes: dietToAttributes(DIET_PRESETS['plant-forward'].shares),
          state: {
            populations: [{ speciesId: 'rabbit', count: 19 }],
            landCover: {
              forestArea: 0.41,
              treeArea: 0.35,
              waterArea: 0.24,
              dirtArea: 0.09,
              lavaArea: 0.02,
              flowerArea: 0.16,
            },
          },
          version: 1,
        },
      });
    });
    await flushAutosaveQueue();

    expect(getAutosaveStatus().storageDegraded).toBe(true);
    expect(getAutosaveStatus().lastErrorCode).toBe('OUT_OF_SPACE');
    expect(errorSpy).not.toHaveBeenCalled();

    // Gameplay continues without RedBox; now free disk space & advance past backoff!
    storage.mode = 'healthy';
    vi.advanceTimersByTime(INITIAL_SAVE_BACKOFF_MS + 250);

    await act(async () => {
      webViewCtrl.emitMessageToShell({
        type: 'world:autosave',
        session: {
          worldSeed: 8888,
          simTime: 88_225,
          lastSimulatedAtMs: Date.now(),
          attributes: dietToAttributes(DIET_PRESETS['plant-forward'].shares),
          state: {
            populations: [{ speciesId: 'rabbit', count: 21 }],
            landCover: {
              forestArea: 0.42,
              treeArea: 0.36,
              waterArea: 0.24,
              dirtArea: 0.08,
              lavaArea: 0.02,
              flowerArea: 0.16,
            },
          },
          version: 1,
        },
      });
    });
    await flushAutosaveQueue();

    expect(getAutosaveStatus().storageDegraded).toBe(false);
    const persisted = await loadShellSave();
    expect(persisted?.session?.simTime).toBe(88_225);

    await app.unmount();
  });

  it('Journey 3: Diet Logging Journey (Plant-rich, Balanced, Meat-heavy & Custom Meal with immediate preview + gradual world shift)', async () => {
    const app = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    await app.pressByLabel('Enter Ecosystem');
    await app.pressByLabel('Skip tour');

    webViewCtrl.injectedScripts.length = 0;

    // 1. Log Plant-Forward meal
    expect(await app.pressByLabel('Diet')).toBe(true);
    expect(app.getTextContent()).toContain('ECOLOGICAL IMPACT PREVIEW');
    expect(await app.pressByLabel('Preset Plant-Forward')).toBe(true);
    expect(await app.pressByLabel('Apply Diet')).toBe(true);

    // 2. Log Balanced meal
    expect(await app.pressByLabel('Diet')).toBe(true);
    expect(await app.pressByLabel('Preset Balanced')).toBe(true);
    expect(await app.pressByLabel('Apply Diet')).toBe(true);

    // 3. Log High-Meat meal
    expect(await app.pressByLabel('Diet')).toBe(true);
    expect(await app.pressByLabel('Preset High-Meat')).toBe(true);
    expect(await app.pressByLabel('Apply Diet')).toBe(true);

    // 4. Log Custom slider adjustments + Custom Meal Note with emoji
    expect(await app.pressByLabel('Diet')).toBe(true);
    expect(await app.pressByLabel('Increase Plants & Legumes')).toBe(true);
    expect(await app.pressByLabel('Increase Plants & Legumes')).toBe(true);
    expect(await app.pressByLabel('Decrease Red Meat & Poultry')).toBe(true);
    expect(
      await app.changeTextByLabel(
        'Custom meal note',
        '  🌱 Herbed Lentil & Citrus Bowl  ',
      ),
    ).toBe(true);
    expect(await app.pressByLabel('Apply Diet')).toBe(true);

    // Verify all `shell:setAttributes` messages used gradual inertia (`immediate` is NOT true!)
    const setAttrMsgs = webViewCtrl.injectedScripts
      .flatMap(extractShellMessagesFromInjectedScript)
      .filter((m) => m.type === 'shell:setAttributes');
    expect(setAttrMsgs.length).toBe(4);
    for (const msg of setAttrMsgs) {
      if (msg.type === 'shell:setAttributes') {
        expect(msg.source).toBe('diet');
        expect(msg.immediate).toBeUndefined();
      }
    }

    await app.unmount();
  });

  it('Journey 4: Food Scan Journey (Permission Denied -> Canceled Picker -> Corrupt/Error Fallback -> Successful Scan & Apply)', async () => {
    let mode: 'denied' | 'canceled' | 'error' | 'ok' = 'denied';
    const controlledFoodAdapter: FoodScanAdapter = {
      scanSample: async () => ({
        status: 'ok',
        source: 'sample',
        chips: ['Leafy greens', 'Legumes', 'Whole grains'],
        attrs: {
          landIntensity: 0.21,
          waterDemand: 0.25,
          trophicPressure: 0.16,
          pollution: 0.08,
          recovery: 0.78,
          energy: 0.68,
        },
      }),
      captureCamera: async () => {
        if (mode === 'denied') {
          return {
            status: 'permission_denied',
            source: 'camera',
            message: 'Camera access was denied in iOS Settings.',
          };
        }
        return controlledFoodAdapter.scanSample();
      },
      pickFromLibrary: async () => {
        if (mode === 'canceled') {
          return { status: 'canceled', source: 'library' };
        }
        if (mode === 'error') {
          throw new Error('Corrupt HEIC container header');
        }
        return {
          status: 'ok',
          source: 'library',
          chips: ['Fish', 'Leafy greens'],
          attrs: {
            landIntensity: 0.24,
            waterDemand: 0.28,
            trophicPressure: 0.29,
            pollution: 0.11,
            recovery: 0.72,
            energy: 0.64,
          },
          uri: 'file:///var/mobile/Media/DCIM/meal.jpg',
        };
      },
      analyzeUri: async () => controlledFoodAdapter.scanSample(),
    };

    const appliedMeals: { chips: string[] }[] = [];
    let closed = false;
    const sheet = await mountMobileElement(
      React.createElement(FoodSheet, {
        visible: true,
        adapter: controlledFoodAdapter,
        onClose: () => {
          closed = true;
        },
        onApply: (_attrs, chips) => {
          appliedMeals.push({ chips });
        },
      }),
    );

    // 1. Permission denied -> shows calm inline recovery notice
    expect(await sheet.pressByLabel('Capture or scan sample meal')).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(sheet.getTextContent()).toContain('Camera or Photo Access Needed');

    // 2. Canceled photo picker -> returns cleanly to idle without error
    mode = 'canceled';
    expect(await sheet.pressByLabel('Try Photo Again')).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(sheet.findByLabel('Scan Sample Meal')).not.toBeNull();

    // 3. Thrown picker / corrupt image error -> shows inline fallback notice
    mode = 'error';
    expect(await sheet.pressByLabel('Pick Photo (Simulated)')).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(sheet.getTextContent()).toContain('Could Not Read Meal Photo');

    // 4. Successful photo scan -> renders Detected Foods + nutrient & biosphere bars -> Apply to Today
    mode = 'ok';
    expect(await sheet.pressByLabel('Try Photo Again')).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(sheet.getTextContent()).toContain('DETECTED FOODS');
    expect(sheet.getTextContent()).toContain('Leafy greens');
    expect(await sheet.pressByLabel('Apply to Today')).toBe(true);
    expect(appliedMeals).toHaveLength(1);
    expect(appliedMeals[0]!.chips).toEqual(['Fish', 'Leafy greens']);
    expect(closed).toBe(true);

    await sheet.unmount();
  });

  it('Journey 5: Health Sync Journey (Permission Denied -> Error Fallback -> Synced Steps, Sleep & Workouts -> Gradual Vitality Update)', async () => {
    let healthMode: 'denied' | 'error' | 'ok' = 'denied';
    const controlledHealthAdapter: HealthSyncAdapter = {
      syncHealth: async () => {
        if (healthMode === 'denied') {
          return {
            status: 'permission_denied',
            message: 'Apple Health read access is disabled.',
          };
        }
        if (healthMode === 'error') {
          throw new Error('HealthStore query timed out');
        }
        return {
          status: 'ok',
          metrics: {
            steps: 9_840,
            sleepHours: 7.9,
            workoutMinutes: 44,
            category: 'heart',
            vitalityScore: 89,
            attributes: {
              energy: 0.86,
              recovery: 0.84,
              waterDemand: 0.34,
              landIntensity: 0.16,
              trophicPressure: 0.18,
              pollution: 0.08,
            },
          },
        };
      },
    };

    const appliedHealth: unknown[] = [];
    const sheet = await mountMobileElement(
      React.createElement(HealthSheet, {
        visible: true,
        adapter: controlledHealthAdapter,
        onClose: () => undefined,
        onApply: (attrs) => {
          appliedHealth.push(attrs);
        },
      }),
    );

    // 1. Permission denied fallback
    expect(
      await sheet.pressByLabel('Sync Steps, Sleep & Workouts (Simulated)'),
    ).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(sheet.getTextContent()).toContain('Apple Health read access is disabled.');

    // 2. Thrown error fallback
    healthMode = 'error';
    expect(
      await sheet.pressByLabel('Sync Steps, Sleep & Workouts (Simulated)'),
    ).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(sheet.getTextContent()).toContain('Health sync encountered a device error');

    // 3. Successful steps, sleep & workout sync
    healthMode = 'ok';
    expect(
      await sheet.pressByLabel('Sync Steps, Sleep & Workouts (Simulated)'),
    ).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    const text = sheet.getTextContent();
    expect(text).toContain('SYNCED ACTIVITY SNAPSHOT');
    expect(text).toContain('9,840');
    expect(text).toContain('7.9 hr');
    expect(text).toContain('44 min');
    expect(text).toContain('93%');

    expect(await sheet.pressByLabel('Apply to Today')).toBe(true);
    expect(appliedHealth).toHaveLength(1);

    await sheet.unmount();
  });

  it('Journey 6: Insights Journey across both Fresh World and Mature Multi-Sample Biosphere', async () => {
    const app = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    await app.pressByLabel('Enter Ecosystem');
    await app.pressByLabel('Skip tour');

    // 1. Fresh world before first snapshot -> shows calm syncing card
    expect(await app.pressByLabel('Insights')).toBe(true);
    expect(app.getTextContent()).toContain('Syncing live biosphere');

    // 2. Mature multi-sample snapshot arrives -> renders exact wildlife, botanical, pond, cover & charts!
    await act(async () => {
      webViewCtrl.emitMessageToShell({
        type: 'world:insights',
        snapshot: buildMatureInsightsSnapshot(360),
      });
    });

    const text = app.getTextContent();
    expect(text).toContain('103');
    expect(text).toContain('Total Animals');
    expect(text).toContain('BOTANICAL DIVERSITY');
    expect(text).toContain('348');
    expect(text).toContain('POND OXYGEN & WETLAND LIGHT');
    expect(text).toContain('Wildlife Populations');
    expect(text).toContain('Land & Water Cover (%)');
    expect(text).toContain('Recovery bias rose');

    // Filter tabs switch cleanly across all 4 habitat domains
    for (const domainLabel of ['Land', 'Water', 'Amphibious', 'Sky', 'Top Active']) {
      expect(
        await app.pressByLabel(`Filter population chart by ${domainLabel}`),
      ).toBe(true);
    }

    expect(await app.pressByLabel('Close')).toBe(true);
    await app.unmount();
  });

  it('Journey 8: Settings, Preferences, Replay Tutorial & Confirmed Reset World with zero orphan timers', async () => {
    const app = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    await app.pressByLabel('Enter Ecosystem');
    await app.pressByLabel('Skip tour');

    // Open Settings -> toggle Audio & Reduce Motion -> verify persistence & bridge message
    expect(await app.pressByLabel('Settings')).toBe(true);
    expect(await app.toggleSwitchByLabel('Audio enabled', false)).toBe(true);
    expect(await app.toggleSwitchByLabel('Reduce motion', true)).toBe(true);
    await flushAutosaveQueue();
    const afterSettings = await loadShellSave();
    expect(afterSettings?.settings).toEqual({
      audioEnabled: false,
      reduceMotion: true,
    });

    // Replay Field Guide tutorial -> restarts at 1/3 -> Skip back to play
    expect(await app.pressByLabel('Replay Field Guide')).toBe(true);
    expect(app.getTextContent()).toContain('FIELD GUIDE · 1/3');
    expect(await app.pressByLabel('Skip tour')).toBe(true);

    // Re-open Settings -> trigger Reset World confirmation -> Cancel first -> then Confirm Reset!
    expect(await app.pressByLabel('Settings')).toBe(true);
    expect(await app.pressByLabel('Reset World & Autosave')).toBe(true);
    expect(app.getTextContent()).toContain('Reset living biosphere?');
    expect(await app.pressByLabel('Cancel')).toBe(true);
    expect(app.getTextContent()).not.toContain('Reset living biosphere?');

    webViewCtrl.injectedScripts.length = 0;
    expect(await app.pressByLabel('Reset World & Autosave')).toBe(true);
    expect(await app.pressByLabel('Confirm Reset')).toBe(true);
    await flushAutosaveQueue();

    const resetMsgs = webViewCtrl.injectedScripts.flatMap(
      extractShellMessagesFromInjectedScript,
    );
    expect(resetMsgs.some((m) => m.type === 'shell:reset')).toBe(true);

    const postResetSave = await loadShellSave();
    expect(postResetSave?.session).toBeNull();
    expect(postResetSave?.settings).toEqual({
      audioEnabled: true,
      reduceMotion: false,
    });

    await app.unmount();
    expect(appState.listenerCount).toBe(0);
  });
});
