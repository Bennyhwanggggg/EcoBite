// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FoodScanAdapter, FoodScanOutcome } from '../../adapters/foodScanAdapter';
import type { Workout } from '../../activity/workouts';
import type { WorkoutSyncResult } from '../../adapters/workoutSync';
import { dietToAttributes } from '../../attributes/diet';
import { DEFAULT_DIET, DIET_PRESETS } from '../../attributes/types';
import type { ShellToWorldMessage, WorldToShellMessage } from '../../bridge/messages';
import type { MealPickResult } from '../../foodRecognition/deviceFoodCapture';
import { attributesForFoodClass, unrecognizedMealAttributes } from '../../foodRecognition/classMap';
import {
  deriveEnvironmentAttributes,
  LEGACY_HALF_LIFE_DAYS,
  NEUTRAL_ATTRIBUTES,
} from '../../meals/mealModel';
import type { MealDraft } from '../../meals/types';
import { formatLocalDeviceClock } from '../../ui/hudModel';
import duplicatedSave from '../fixtures/event-log-duplicated-13dec.json';
import {
  extractShellMessagesFromInjectedScript,
  FaultInjectingAsyncStorage,
  MockAppearanceController,
  MockAppStateController,
  mountMobileElement,
  withRerunnableEffects,
} from '../helpers/mobileTestHarness';
import {
  buildMockWebViewComponent,
  buildReactNativeMockModule,
  buildSvgMockModule,
  createMockWebViewControl,
} from '../helpers/rnComponentMocks';

const storage = new FaultInjectingAsyncStorage();
const appState = new MockAppStateController();
const appearance = new MockAppearanceController();
const webViewCtrl = createMockWebViewControl();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) => storage.setItem(key, value),
    removeItem: (key: string) => storage.removeItem(key),
  },
}));

vi.mock('react-native', () => buildReactNativeMockModule(appState, appearance));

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
const { flushProgressionStore, PROGRESSION_KEY, resetProgressionStoreForTests } = await import(
  '../../persistence/progressionStore'
);
const { default: HomeScreen } = await import('../../app/index');
const { ThemeProvider } = await import('../../theme/ThemeProvider');
const { THEME_PREFERENCE_KEY } = await import('../../persistence/themePreference');
const { themes } = await import('../../theme');
const { FoodSheet } = await import('../../ui/sheets/FoodSheet');
const { ActivitySheet } = await import('../../ui/sheets/ActivitySheet');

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
    appearance.reset();
    webViewCtrl.reset();
    resetAutosaveStateForTests();
    resetProgressionStoreForTests();
    unhandledRejections = [];
    onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await flushProgressionStore();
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

    // Tap Enter Ecosystem -> launches the four-step tour over Play mode.
    expect(await app.pressByLabel('Enter Ecosystem')).toBe(true);
    expect(app.getTextContent()).toContain('QUICK TOUR · 1/4');
    expect(await app.pressByLabel('Next tip')).toBe(true);
    expect(app.getTextContent()).toContain('QUICK TOUR · 2/4');
    expect(await app.pressByLabel('Next tip')).toBe(true);
    expect(app.getTextContent()).toContain('QUICK TOUR · 3/4');
    expect(await app.pressByLabel('Next tip')).toBe(true);
    // The last step points at the Journal, the fifth place in the dock.
    expect(app.getTextContent()).toContain('QUICK TOUR · 4/4');
    expect(app.getTextContent()).toContain('Keep a journal');
    expect(await app.pressByLabel('Start playing')).toBe(true);
    expect(app.getTextContent()).not.toContain('QUICK TOUR');

    // Emit live world insights and verify minimal HUD contract:
    // - % balance + status, exact creature count (103), local clock + real days elapsed, +/- zoom ONLY
    // - ZERO quick-jump biome bar (Forest/Lake/Mountains/Volcano) and ZERO season label on HUD!
    await act(async () => {
      webViewCtrl.emitMessageToShell({
        type: 'world:insights',
        // A world three days and a few minutes old.
        snapshot: buildMatureInsightsSnapshot(3 * 86_400 + 360),
      });
    });

    const hudText = app.getTextContent();
    expect(hudText).toMatch(/\d+%/);
    expect(hudText).toMatch(/Thriving|Balanced|Stressed/);
    expect(hudText).toContain('103'); // exact sum of animal counts (excluding trees/flowers flora!)
    expect(hudText).toContain('· D3');
    expect(app.findByLabel('Zoom in')).not.toBeNull();
    expect(app.findByLabel('Zoom out')).not.toBeNull();

    // World events sit behind the top-right bell, never in a popup over the world:
    // the snapshot's callout raises the unread count and nothing else.
    expect(app.findByLabel('Notifications, 1 unread event')).not.toBeNull();
    expect(hudText).not.toContain('Recovery bias rose');
    expect(app.findByLabel('Dismiss notification')).toBeNull();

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
    expect(appSkip.getTextContent()).toContain('QUICK TOUR · 1/4');
    expect(await appSkip.pressByLabel('Skip tour')).toBe(true);
    expect(appSkip.getTextContent()).not.toContain('QUICK TOUR');
    const saved = await loadShellSave();
    expect(saved?.onboardingComplete).toBe(true);
    await appSkip.unmount();
  });

  it('Journey 12: The day counter counts real days (fresh world -> a day later -> saved worlds old and new keep loading)', async () => {
    const HOUR = 3_600;
    const DAY = 24 * HOUR;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 6, 9, 0, 0));
    const hudPill = (app: Awaited<ReturnType<typeof mountMobileElement>>) =>
      app.findByLabel(/^Ecosystem balance/);
    const emitWorldTime = async (simTime: number) => {
      await act(async () => {
        webViewCtrl.emitMessageToShell({
          type: 'world:insights',
          snapshot: buildMatureInsightsSnapshot(simTime),
        });
      });
    };

    // 1. A new world is on day 0, and stays there through its first day of play.
    const app = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    await app.pressByLabel('Enter Ecosystem');
    await app.pressByLabel('Skip tour');
    for (const simTime of [0, 20 * 60, HOUR, 23 * HOUR + 59 * 60]) {
      await emitWorldTime(simTime);
      expect(hudPill(app)!.textContent).toMatch(/· D0$/);
      expect(hudPill(app)!.getAttribute('aria-label')).toContain(', day 0. Tap for Insights.');
    }

    // 2. A day later it reads day 1, on the HUD and in Insights alike.
    await emitWorldTime(DAY + 2 * HOUR);
    expect(hudPill(app)!.textContent).toMatch(/· D1$/);
    expect(await app.pressByLabel('Insights')).toBe(true);
    expect(app.getTextContent()).toContain('· Day 1');
    expect(await app.pressByLabel('Close')).toBe(true);
    await app.unmount();

    // 3. A world saved two days in, then left closed for 26 hours.
    const nowMs = Date.now();
    const savedInsights = buildMatureInsightsSnapshot(2 * DAY + HOUR);
    storage.reset();
    resetAutosaveStateForTests();
    storage.data.set(
      SAVE_KEY,
      JSON.stringify({
        version: 3,
        onboardingComplete: true,
        tourStep: 3,
        savedAt: nowMs - 26 * HOUR * 1000,
        settings: { audioEnabled: true, reduceMotion: false },
        meals: [],
        legacyBaseline: null,
        session: {
          worldSeed: 4242,
          simTime: 2 * DAY + HOUR,
          lastSimulatedAtMs: nowMs - 26 * HOUR * 1000,
          attributes: NEUTRAL_ATTRIBUTES,
          state: {
            entities: [{ id: 'deer-1', species: 'deer', speciesId: 'deer' }],
            populations: [{ speciesId: 'deer', count: 6 }],
            landCover: savedInsights.landCover,
          },
          version: 1,
        },
        insightsHistory: [],
        callouts: [],
        lastInsights: savedInsights,
      }),
    );
    const returning = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      await Promise.resolve();
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    webViewCtrl.injectedScripts.length = 0;
    expect(await returning.pressByLabel('Continue World')).toBe(true);
    // Straight from the save, before the world has reported: two days in.
    expect(hudPill(returning)!.textContent).toMatch(/· D2$/);
    // The world is handed the 26 hours it was closed for...
    const load = webViewCtrl.injectedScripts
      .flatMap(extractShellMessagesFromInjectedScript)
      .find((m) => m.type === 'shell:load' && m.session !== null);
    expect(load?.type === 'shell:load' && load.nowMs! - load.savedAtMs!).toBe(26 * HOUR * 1000);
    expect(load?.type === 'shell:load' && load.session?.simTime).toBe(2 * DAY + HOUR);
    // ...and once it has caught up, the counter has moved on by that much real time.
    await emitWorldTime(2 * DAY + HOUR + 26 * HOUR);
    expect(hudPill(returning)!.textContent).toMatch(/· D3$/);
    await returning.unmount();

    // 4. A slider-era save still loads. Its 90 minutes of world time is day 0
    //    (the old counter called it D361).
    storage.reset();
    resetAutosaveStateForTests();
    storage.data.set(
      SAVE_KEY,
      JSON.stringify({
        version: 1,
        onboardingComplete: true,
        tourStep: 3,
        savedAt: nowMs - 60_000,
        settings: { audioEnabled: true, reduceMotion: false },
        diet: DIET_PRESETS.balanced.shares,
        session: {
          worldSeed: 99,
          simTime: 90 * 60,
          lastSimulatedAtMs: nowMs - 60_000,
          attributes: NEUTRAL_ATTRIBUTES,
          state: {
            entities: [{ id: 'deer-1', species: 'deer', speciesId: 'deer' }],
            populations: [{ speciesId: 'deer', count: 6 }],
            landCover: savedInsights.landCover,
          },
          version: 1,
        },
      }),
    );
    const legacy = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      await Promise.resolve();
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    expect(await legacy.pressByLabel('Continue World')).toBe(true);
    await emitWorldTime(90 * 60 + 60);
    expect(hudPill(legacy)!.textContent).toMatch(/· D0$/);
    expect((await loadShellSave())?.session?.simTime).toBe(90 * 60);
    await legacy.unmount();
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

  it('Journey 3: Meal History Journey (empty state -> manual entry by text & by pick -> neutral fallback -> correction -> removal, world eases every time)', async () => {
    const app = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    await app.pressByLabel('Enter Ecosystem');
    await app.pressByLabel('Skip tour');

    webViewCtrl.injectedScripts.length = 0;
    const attributeMessages = () =>
      webViewCtrl.injectedScripts
        .flatMap(extractShellMessagesFromInjectedScript)
        .filter((m) => m.type === 'shell:setAttributes');

    // 1. The dock opens a meal history, not diet controls. Nothing here sets attributes directly.
    expect(app.findByLabel('Diet')).toBeNull();
    expect(await app.pressByLabel('Meal history')).toBe(true);
    expect(await app.pressByLabel('World summary')).toBe(true);
    const emptyText = app.getTextContent();
    expect(emptyText).toContain('Meal history');
    expect(emptyText).toContain('No meals yet');
    expect(emptyText).toContain('YOUR WORLD FROM RECENT MEALS');
    expect(emptyText).toContain('neutral, balanced starting point');
    for (const removed of ['PRESETS', 'Apply Diet', 'slider', 'Plant-Forward', 'High-Meat']) {
      expect(emptyText).not.toContain(removed);
    }
    expect(app.findAllByLabel(/Increase|Decrease|slider|Preset/i)).toEqual([]);
    expect(app.container.querySelectorAll('[role="adjustable"]').length).toBe(0);
    expect(attributeMessages()).toHaveLength(0);

    // 2. Manual entry from free text: several foods are read out of one sentence.
    expect(await app.pressByLabel('Enter Meal')).toBe(true);
    expect(app.getTextContent()).toContain('Enter a meal');
    expect((app.findByLabel('Add Meal') as HTMLButtonElement).disabled).toBe(true);
    expect(
      await app.changeTextByLabel(
        'What did you eat',
        '  grilled chicken with rice and a side salad  ',
      ),
    ).toBe(true);
    expect(app.getTextContent()).toContain('Chicken & Poultry + Rice + Greek Salad');
    expect(app.getTextContent()).toContain('ESTIMATED EFFECT ON YOUR WORLD');
    expect(app.container.querySelectorAll('[role="adjustable"]').length).toBe(0);
    expect(await app.pressByLabel('Add Meal')).toBe(true);

    let text = app.getTextContent();
    expect(text).toContain('Meal history');
    expect(text).toContain('grilled chicken with rice and a side salad');
    expect(text).toContain('Manual entry');
    expect(text).toContain('Counted as Chicken & Poultry + Rice + Greek Salad');
    expect(text).toContain('Today, ');
    expect(text).toContain('WORLD IMPACT');
    expect(await app.pressByLabel('World summary')).toBe(true);
    text = app.getTextContent();
    expect(text).toContain('From 1 meal in the last 14 days');
    expect(text).not.toContain('No meals yet');

    // 3. Manual entry by picking a food from the list.
    expect(await app.pressByLabel('Enter Meal')).toBe(true);
    expect(await app.changeTextByLabel('What did you eat', 'steak')).toBe(true);
    expect(await app.pressByLabel('Choose Steak')).toBe(true);
    expect(app.findByLabel('Remove chosen food Steak')).not.toBeNull();
    expect(await app.pressByLabel('Add Meal')).toBe(true);
    // The steak's effect is spelled out per meal, with direction in words (not color alone).
    expect(
      app.findAllByLabel(/^Land Use up \d+ points, worse for your world$/).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      app.findAllByLabel(/^Biodiversity down \d+ points, worse for your world$/).length,
    ).toBeGreaterThanOrEqual(1);

    // 4. Unknown words fall back to a neutral estimate that barely moves the world...
    expect(await app.pressByLabel('Enter Meal')).toBe(true);
    expect(await app.changeTextByLabel('What did you eat', 'zzz qqq 🛸')).toBe(true);
    expect(app.getTextContent()).toContain('No match. Choose a food or save a neutral estimate.');
    expect(await app.pressByLabel('Add Meal')).toBe(true);
    expect(app.getTextContent()).toContain('Counted as a neutral estimate');

    expect(await app.pressByLabel('Edit nutrition for zzz qqq 🛸')).toBe(true);
    expect(await app.changeTextByLabel('Protein (g)', '12.5')).toBe(true);
    expect(await app.pressByLabel('Save nutrition')).toBe(true);

    // 5. ...and is corrected by choosing the food, never by editing attributes.
    expect(await app.pressByLabel('Change food for zzz qqq 🛸')).toBe(true);
    expect(app.getTextContent()).toContain('MEAL TO CORRECT');
    expect((app.findByLabel('Save Food') as HTMLButtonElement).disabled).toBe(true);
    expect(await app.changeTextByLabel('Search foods', 'lentil')).toBe(true);
    expect(await app.pressByLabel('Choose Lentils')).toBe(true);
    expect(app.container.querySelectorAll('[role="adjustable"]').length).toBe(0);
    expect(await app.pressByLabel('Save Food')).toBe(true);
    text = app.getTextContent();
    expect(text).toContain('Counted as Lentils');
    expect(text).not.toContain('Counted as a neutral estimate');

    // 6. Removing a meal takes two taps.
    expect(await app.pressByLabel('Remove steak')).toBe(true);
    expect(app.getTextContent()).toContain('Tap again to remove');
    expect(await app.pressByLabel('Confirm remove steak')).toBe(true);
    expect(app.findByLabel('Remove steak')).toBeNull();
    expect(await app.pressByLabel('World summary')).toBe(true);
    expect(app.getTextContent()).toContain('From 2 meals in the last 14 days');

    // Every change eased the world toward the re-derived target: 3 logs + 1 correction + 1 removal.
    const msgs = attributeMessages();
    expect(msgs).toHaveLength(5);
    for (const msg of msgs) {
      if (msg.type === 'shell:setAttributes') {
        expect(msg.source).toBe('diet');
        expect(msg.immediate).toBeUndefined();
      }
    }

    // The history is the single source of the world's target, and it persists.
    await flushAutosaveQueue();
    const saved = await loadShellSave();
    expect(saved?.meals.map((meal) => meal.name)).toEqual([
      'grilled chicken with rice and a side salad',
      'zzz qqq 🛸',
    ]);
    expect(saved?.meals.map((meal) => meal.match)).toEqual(['text', 'picked']);
    expect(saved?.meals[1]?.nutrition).toEqual({ proteinG: 12.5 });
    expect(saved?.meals.every((meal) => meal.source === 'manual')).toBe(true);
    const lastMsg = msgs[msgs.length - 1]!;
    const expected = deriveEnvironmentAttributes(saved!.meals, Date.now(), saved!.legacyBaseline);
    if (lastMsg.type === 'shell:setAttributes') {
      for (const [key, value] of Object.entries(expected)) {
        expect(lastMsg.attributes[key as keyof typeof expected]).toBeCloseTo(value, 3);
      }
      expect(lastMsg.attributes.recovery).toBeGreaterThan(NEUTRAL_ATTRIBUTES.recovery);
    }

    // 7. A health event is a short lift: the world gets the impulse, then the meal-derived target again.
    expect(await app.pressByLabel('Close')).toBe(true);
    webViewCtrl.injectedScripts.length = 0;
    expect(await app.pressByLabel('Activity')).toBe(true);
    expect(await app.pressByLabel('Log workout')).toBe(true);
    expect(await app.pressByLabel('Choose activity')).toBe(true);
    expect(await app.pressByLabel('Brisk walk')).toBe(true);
    expect(await app.changeTextByLabel('Duration (minutes)', '30')).toBe(true);
    expect(await app.pressByLabel('Estimate calories')).toBe(true);
    expect(await app.changeTextByLabel('Body weight (kg)', '70')).toBe(true);
    expect(app.getTextContent()).toContain('133 active kcal');
    expect(await app.pressByLabel('Save workout')).toBe(true);
    expect(app.getTextContent()).toContain('30 min');
    const healthMsgs = attributeMessages();
    expect(healthMsgs.map((m) => (m.type === 'shell:setAttributes' ? m.source : null))).toEqual([
      'health',
      'diet',
    ]);
    const lift = healthMsgs[0]!;
    if (lift.type === 'shell:setAttributes' && lastMsg.type === 'shell:setAttributes') {
      expect(lift.attributes.energy).toBeGreaterThan(lastMsg.attributes.energy);
      expect(lift.attributes.recovery).toBeCloseTo(lastMsg.attributes.recovery, 3);
    }
    await flushAutosaveQueue();
    expect((await loadShellSave())?.workouts).toMatchObject([{
      activity: 'walk', activeCalories: 133, minutes: 30, source: 'manual',
    }]);
    const settle = healthMsgs[1]!;
    if (settle.type === 'shell:setAttributes' && lastMsg.type === 'shell:setAttributes') {
      for (const [key, value] of Object.entries(lastMsg.attributes)) {
        expect(settle.attributes[key as keyof typeof settle.attributes]).toBeCloseTo(value, 3);
      }
      expect(settle.immediate).toBeUndefined();
    }

    await app.unmount();
  });

  it('Journey 4: waits for a chosen photo, previews the scan, and saves the reviewed meal once', async () => {
    let mode: 'denied' | 'canceled' | 'error' | 'unsure' | 'ok' = 'denied';
    const steak = attributesForFoodClass('steak')!;
    const uri = 'file:///cache/ImagePicker/meal.jpg';
    const release = vi.fn();
    const pick = Promise.withResolvers<MealPickResult>();
    const inference = Promise.withResolvers<FoodScanOutcome>();
    const analyzeUri = vi.fn<FoodScanAdapter['analyzeUri']>(async () => {
      if (mode === 'unsure') {
        return {
          status: 'ok',
          source: 'library',
          chips: ['Unrecognized meal'],
          attrs: unrecognizedMealAttributes(),
          recognition: {
            mode: 'fallback', fallbackReason: 'low_confidence', suggestions: ['udon', 'soba'],
          },
        };
      }
      return inference.promise;
    });

    const logged: MealDraft[] = [];
    const sheet = await mountMobileElement(
      React.createElement(FoodSheet, {
        visible: true,
        meals: [],
        legacyBaseline: null,
        adapter: {
          analyzeUri,
          captureCamera: async () => { throw new Error('Use the picker first'); },
          pickFromLibrary: async () => { throw new Error('Use the picker first'); },
        },
        pickPhoto: async (): Promise<MealPickResult> => {
          if (mode === 'denied') return { status: 'permission_denied', message: 'Enable camera access.' };
          if (mode === 'canceled') return { status: 'canceled' };
          if (mode === 'error') throw new Error('Corrupt HEIC container header');
          if (mode === 'unsure') return { status: 'ok', uri, release };
          return pick.promise;
        },
        onClose: () => undefined,
        onLogMeal: (draft) => { logged.push(draft); },
        onEnterManually: () => undefined,
      }),
    );

    expect(await sheet.pressByLabel('Take photo')).toBe(true);
    expect(sheet.getTextContent()).toContain('Camera access needed');
    expect(sheet.findByLabel('Enter manually')).not.toBeNull();
    mode = 'canceled';
    expect(await sheet.pressByLabel('Choose photo')).toBe(true);
    expect(sheet.getTextContent()).not.toContain('Analyzing');
    expect(analyzeUri).not.toHaveBeenCalled();

    mode = 'error';
    expect(await sheet.pressByLabel('Choose photo')).toBe(true);
    expect(sheet.getTextContent()).toContain('Couldn’t open photo');
    mode = 'unsure';
    expect(await sheet.pressByLabel('Choose photo')).toBe(true);
    expect(sheet.getTextContent()).toContain('Which dish?');
    expect(await sheet.pressByLabel('Use suggestion Udon')).toBe(true);
    expect(sheet.getTextContent()).toContain('Udon');
    expect(sheet.getTextContent()).not.toContain('Unrecognized meal');
    expect(logged).toHaveLength(0);

    mode = 'ok';
    expect(await sheet.pressByLabel('Change photo')).toBe(true);
    expect(await sheet.pressByLabel('Choose photo')).toBe(true);
    expect(sheet.getTextContent()).not.toContain('Analyzing');
    expect(analyzeUri).toHaveBeenCalledTimes(1);
    await act(async () => pick.resolve({ status: 'ok', uri, release }));
    expect(release).toHaveBeenCalledTimes(1);
    expect(sheet.findByLabel('Selected meal photo')?.getAttribute('src')).toBe(uri);
    expect(sheet.getTextContent()).toContain('Analyzing your meal…');
    expect(sheet.findByLabel('Save to Meal History')).toBeNull();
    await act(async () => inference.resolve({
      status: 'ok',
      source: 'library',
      chips: steak.chips,
      attrs: steak.attrs,
      recognition: { mode: 'model', label: 'steak', confidence: 0.83 },
    }));
    expect(sheet.getTextContent()).toContain('Steak');
    expect(sheet.findByLabel('Selected meal photo')).not.toBeNull();
    expect(sheet.getTextContent()).not.toContain('Analyzing');
    expect(sheet.findAllByLabel(/^Land Use up \d+ points, worse for your world$/)).toHaveLength(1);

    expect(await sheet.pressByLabel('Change food')).toBe(true);
    expect(await sheet.changeTextByLabel('Search foods to correct this scan', 'salmon')).toBe(true);
    expect(await sheet.pressByLabel('Choose Grilled Salmon')).toBe(true);
    expect(await sheet.pressByLabel('Edit nutrition')).toBe(true);
    expect(await sheet.changeTextByLabel('Protein (g)', '24.5')).toBe(true);
    expect(await sheet.pressByLabel('Save nutrition')).toBe(true);
    expect(await sheet.pressByLabel('Save to Meal History')).toBe(true);
    expect(await sheet.pressByLabel('Save to Meal History')).toBe(true);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      source: 'photo',
      match: 'picked',
      name: 'Grilled Salmon',
      foods: ['grilled_salmon'],
      nutrition: { proteinG: 24.5 },
      attrs: attributesForFoodClass('grilled_salmon')!.attrs,
    });
    expect(JSON.stringify(logged)).not.toContain(uri);

    await sheet.unmount();
    expect(release).toHaveBeenCalledTimes(2);
  });

  it('Journey 5: Activity imports provider workouts and keeps manual logging available on denial', async () => {
    const now = Date.now();
    const imported: Workout = {
      id: 'healthkit-run', source: 'apple-health', activity: 'run',
      startAt: now - 26 * 60_000, endAt: now - 60_000, minutes: 25, activeCalories: 210,
    };
    let result: WorkoutSyncResult = { status: 'permission_denied', workouts: [] };
    const sync = vi.fn(async () => result);
    function ActivityProbe() {
      const [workouts, setWorkouts] = React.useState<readonly Workout[]>([]);
      return React.createElement(ActivitySheet, {
        workouts,
        sync,
        onClose: () => undefined,
        onLog: setWorkouts,
        onRemove: () => undefined,
        onClearImported: () => undefined,
      });
    }
    const screen = await mountMobileElement(React.createElement(ActivityProbe));
    expect(screen.getTextContent()).toContain('No workouts yet');
    expect(await screen.pressByLabel('Sync Apple Health')).toBe(true);
    expect(screen.getTextContent()).toContain('Allow workout access in Apple Health');
    expect(screen.findByLabel('Log workout')).not.toBeNull();
    result = { status: 'ok', workouts: [imported] };
    expect(await screen.pressByLabel('Sync Apple Health')).toBe(true);
    expect(sync).toHaveBeenCalledWith('apple-health');
    expect(screen.getTextContent()).toContain('Imported 1 workout.');
    expect(screen.getTextContent()).toContain('Run or jog');
    expect(screen.getTextContent()).toContain('210 active kcal');
    expect(await screen.pressByLabel('Sync Apple Health')).toBe(true);
    expect(screen.getTextContent()).toContain('No new workouts');
    await screen.unmount();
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

  it('Journey 7: Upgrade from a slider-era save (world kept, empty history, carried-over world fades, meals take over)', async () => {
    vi.useFakeTimers();
    const nowMs = new Date('2026-12-06T10:00:00Z').getTime();
    vi.setSystemTime(nowMs);

    // The player had pushed the old sliders to a meat-heavy diet and applied mock scans on top.
    const sliderDiet = DIET_PRESETS.extractive.shares;
    const worldTarget = {
      landIntensity: 0.71,
      waterDemand: 0.47,
      trophicPressure: 0.52,
      pollution: 0.38,
      recovery: 0.16,
      energy: 0.55,
    };
    storage.data.set(
      SAVE_KEY,
      JSON.stringify({
        version: 1,
        onboardingComplete: true,
        tourStep: 3,
        savedAt: nowMs - 3_600_000,
        settings: { audioEnabled: true, reduceMotion: false },
        diet: sliderDiet,
        session: {
          worldSeed: 4242,
          simTime: 5400,
          lastSimulatedAtMs: nowMs - 3_600_000,
          attributes: worldTarget,
          state: {
            entities: [{ id: 'deer-1', species: 'deer', speciesId: 'deer' }],
            populations: [
              { speciesId: 'deer', count: 6 },
              { speciesId: 'wolf', count: 3 },
            ],
            landCover: {
              forestArea: 0.2,
              treeArea: 0.18,
              waterArea: 0.2,
              dirtArea: 0.26,
              lavaArea: 0.11,
              flowerArea: 0.05,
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
    const attributeMessages = () =>
      webViewCtrl.injectedScripts
        .flatMap(extractShellMessagesFromInjectedScript)
        .filter((m) => m.type === 'shell:setAttributes');

    // No crash, and the saved world is still there to continue.
    expect(app.findByLabel('Continue World')).not.toBeNull();
    webViewCtrl.injectedScripts.length = 0;
    expect(await app.pressByLabel('Continue World')).toBe(true);

    // The same world is loaded with the same target: nothing snaps, nothing is lost.
    const loadMsg = webViewCtrl.injectedScripts
      .flatMap(extractShellMessagesFromInjectedScript)
      .find((m) => m.type === 'shell:load');
    expect(loadMsg?.type === 'shell:load' && loadMsg.session?.worldSeed).toBe(4242);
    const upgradeMsgs = attributeMessages();
    expect(upgradeMsgs).toHaveLength(1);
    const upgradeMsg = upgradeMsgs[0]!;
    if (upgradeMsg.type === 'shell:setAttributes') {
      expect(upgradeMsg.attributes).toEqual(worldTarget);
      expect(upgradeMsg.immediate).toBeUndefined();
    }

    // The history starts empty and says where the current world came from.
    expect(await app.pressByLabel('Meal history')).toBe(true);
    expect(await app.pressByLabel('World summary')).toBe(true);
    let text = app.getTextContent();
    expect(text).toContain('No meals yet');
    expect(text).toContain('Your earlier diet settings still shape about 100% of your world');
    expect(app.container.querySelectorAll('[role="adjustable"]').length).toBe(0);

    // Logging a meal moves the target from the carried-over world toward the meal, gradually.
    webViewCtrl.injectedScripts.length = 0;
    expect(await app.pressByLabel('Enter Meal')).toBe(true);
    expect(await app.changeTextByLabel('What did you eat', 'lentil soup')).toBe(true);
    expect(await app.pressByLabel('Add Meal')).toBe(true);
    const afterMeal = attributeMessages();
    expect(afterMeal).toHaveLength(1);
    const mealMsg = afterMeal[0]!;
    if (mealMsg.type === 'shell:setAttributes') {
      expect(mealMsg.source).toBe('diet');
      expect(mealMsg.immediate).toBeUndefined();
      expect(mealMsg.attributes.recovery).toBeGreaterThan(worldTarget.recovery);
      expect(mealMsg.attributes.landIntensity).toBeLessThan(worldTarget.landIntensity);
      // One meal against a baseline worth two: a third of the way, not a jump to the meal.
      expect(mealMsg.attributes.landIntensity).toBeGreaterThan(worldTarget.landIntensity - 0.2);
    }
    expect(await app.pressByLabel('World summary')).toBe(true);
    text = app.getTextContent();
    expect(text).toContain('Your earlier diet settings still shape about 67% of your world');

    // The migrated save is on disk in the new shape; the old diet shares are gone.
    await flushAutosaveQueue();
    const onDisk = JSON.parse(storage.data.get(SAVE_KEY)!);
    expect(onDisk.version).toBe(3);
    expect(onDisk).not.toHaveProperty('diet');
    expect(onDisk.meals).toHaveLength(1);
    expect(onDisk.legacyBaseline.attributes).toEqual(worldTarget);
    expect(onDisk.legacyBaseline.migratedAt).toBe(nowMs);
    expect(onDisk.session.worldSeed).toBe(4242);

    // A month later the carried-over world and the old meal have faded: coming back to the
    // app eases the world to the neutral baseline, again without `immediate`.
    expect(await app.pressByLabel('Close')).toBe(true);
    webViewCtrl.injectedScripts.length = 0;
    vi.setSystemTime(nowMs + (LEGACY_HALF_LIFE_DAYS * 6 + 1) * 86_400_000);
    await act(async () => {
      appState.emit('background');
      appState.emit('active');
    });
    const later = attributeMessages();
    expect(later).toHaveLength(1);
    const laterMsg = later[0]!;
    if (laterMsg.type === 'shell:setAttributes') {
      expect(laterMsg.source).toBe('diet');
      expect(laterMsg.immediate).toBeUndefined();
      for (const [key, value] of Object.entries(NEUTRAL_ATTRIBUTES)) {
        expect(laterMsg.attributes[key as keyof typeof laterMsg.attributes]).toBeCloseTo(value, 6);
      }
    }
    expect(await app.pressByLabel('Meal history')).toBe(true);
    expect(await app.pressByLabel('World summary')).toBe(true);
    text = app.getTextContent();
    expect(text).not.toContain('Your earlier diet settings');
    expect(text).toContain('eased back to its neutral starting point');

    await app.unmount();
  });

  it('Journey 9: World events collect behind the top-right bell -> Event History by day -> read -> survives restart -> cleared by Reset World', async () => {
    const LAVA =
      'Lava scars are spreading — pollution and extractive pressure are stressing habitat.';
    const clock = (d: Date) => formatLocalDeviceClock(d).formattedTime;
    const withCallouts = (
      simTime: number,
      callouts: { id: string; at: number; text: string }[],
    ) => ({ ...buildMatureInsightsSnapshot(simTime), callouts });

    vi.useFakeTimers({ toFake: ['Date'] });
    const eveningBefore = new Date(2026, 11, 5, 21, 40, 0);
    vi.setSystemTime(eveningBefore);

    const app = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    await app.pressByLabel('Enter Ecosystem');
    await app.pressByLabel('Skip tour');

    // 1. A fresh world: bell with nothing unread, and an empty state behind it.
    expect(app.findByLabel('Notifications, no unread events')).not.toBeNull();
    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    expect(app.getTextContent()).toContain('Event History');
    expect(app.getTextContent()).toContain('No events yet');
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(app.getTextContent()).not.toContain('Event History');

    // 2. An ecology shift in the evening: the bell counts it, the world stays clear.
    const recovery = {
      id: 'recovery-3600',
      at: 340,
      text: 'Recovery bias rose — plants and canopy are primed to rebound.',
    };
    await act(async () => {
      webViewCtrl.emitMessageToShell({
        type: 'world:insights',
        snapshot: withCallouts(360, [recovery]),
      });
    });
    expect(app.findByLabel('Notifications, 1 unread event')).not.toBeNull();
    expect(app.getTextContent()).not.toContain('Recovery bias rose');

    // 3. Next morning the world reports the same lava stress six times in a minute,
    //    then a runtime error. The notices never appear over the world.
    const morning = new Date(2026, 11, 6, 9, 5, 0);
    const lavaCallouts: { id: string; at: number; text: string }[] = [];
    for (let i = 0; i < 6; i += 1) {
      vi.setSystemTime(new Date(morning.getTime() + i * 12_000));
      const simTime = 400 + i * 12;
      lavaCallouts.push({ id: `lava-${simTime}`, at: simTime, text: LAVA });
      await act(async () => {
        webViewCtrl.emitMessageToShell({
          type: 'world:insights',
          snapshot: withCallouts(simTime, [recovery, ...lavaCallouts]),
        });
      });
    }
    const lastLavaAt = new Date(morning.getTime() + 5 * 12_000);
    vi.setSystemTime(new Date(2026, 11, 6, 9, 30, 0));
    await act(async () => {
      webViewCtrl.emitMessageToShell({ type: 'world:error', message: 'WebGL context lost' });
    });
    // A world error is the one thing that does stay on screen. Reload and carry on.
    expect(app.getTextContent()).toContain('Your world stopped');
    expect(await app.pressByLabel('Reload World')).toBe(true);
    await act(async () => {
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    expect(app.getTextContent()).not.toContain('Your world stopped');

    const bell = app.findByLabel('Notifications, 3 unread events');
    expect(bell).not.toBeNull();
    expect(bell!.textContent).toBe('3');
    const worldText = app.getTextContent();
    for (const hidden of ['Lava scars', 'Recovery bias rose', 'WebGL context lost']) {
      expect(worldText).not.toContain(hidden);
    }

    // 4. Open the history: newest first, grouped by day, each with a time and a category.
    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    const history = app.getTextContent();
    const order = [
      'Today',
      'World view error: WebGL context lost',
      LAVA,
      'Yesterday',
      recovery.text,
    ].map((needle) => history.indexOf(needle));
    expect(order.every((idx) => idx >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(history.split(LAVA).length - 1).toBe(1);
    expect(history).toContain(`×6 since ${clock(morning)}`);

    const rowLabels = app
      .findAllByLabel(/^New, /)
      .map((el) => el.getAttribute('aria-label'));
    expect(rowLabels).toEqual([
      `New, App, ${clock(new Date(2026, 11, 6, 9, 30, 0))}, World view error: WebGL context lost`,
      `New, Land stress, ${clock(lastLavaAt)}, 6 times since ${clock(morning)}, ${LAVA}`,
      `New, Ecology shift, ${clock(eveningBefore)}, ${recovery.text}`,
    ]);

    // 5. Opening it marked everything read.
    expect(app.findByLabel('Notifications, no unread events')).not.toBeNull();
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(app.findByLabel('Notifications, no unread events')).not.toBeNull();
    await flushAutosaveQueue();
    await app.unmount();

    // 6. Restart the app: the history is still there, and still read.
    resetAutosaveStateForTests();
    vi.setSystemTime(new Date(2026, 11, 6, 18, 0, 0));
    const relaunched = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      await Promise.resolve();
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    expect(await relaunched.pressByLabel('Continue World')).toBe(true);
    expect(relaunched.findByLabel('Notifications, no unread events')).not.toBeNull();
    expect(await relaunched.pressByLabel(/^Notifications/)).toBe(true);
    const restored = relaunched.getTextContent();
    for (const kept of ['World view error: WebGL context lost', LAVA, recovery.text]) {
      expect(restored).toContain(kept);
    }
    expect(relaunched.findAllByLabel(/^New, /)).toHaveLength(0);
    expect(await relaunched.pressByLabel('Close')).toBe(true);

    // 7. Reset World clears the history along with the save.
    expect(await relaunched.pressByLabel('Settings')).toBe(true);
    expect(await relaunched.pressByLabel('Reset World & Autosave')).toBe(true);
    expect(await relaunched.pressByLabel('Confirm Reset')).toBe(true);
    await flushAutosaveQueue();
    expect(relaunched.findByLabel('Notifications, no unread events')).not.toBeNull();
    expect(await relaunched.pressByLabel(/^Notifications/)).toBe(true);
    expect(relaunched.getTextContent()).toContain('No events yet');
    expect(relaunched.getTextContent()).not.toContain(LAVA);
    expect((await loadShellSave())?.eventLog.events).toEqual([]);

    await relaunched.unmount();
  });

  it('Journey 10: Every logged meal gets a Meal effect row -> corrected in place -> removed with its meal', async () => {
    const app = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    await app.pressByLabel('Enter Ecosystem');
    await app.pressByLabel('Skip tour');

    const mealRows = () =>
      app
        .findAllByLabel(/Meal effect, /)
        .map((el) => el.getAttribute('aria-label') ?? '');

    // 1. A meal picked from the list: one unread Meal effect row, and nothing over the
    // world. It is this player's first meal, so the Journal files one row beside it.
    expect(await app.pressByLabel('Meal history')).toBe(true);
    expect(await app.pressByLabel('Enter Meal')).toBe(true);
    expect(await app.changeTextByLabel('What did you eat', 'steak')).toBe(true);
    expect(await app.pressByLabel('Choose Steak')).toBe(true);
    expect(await app.pressByLabel('Add Meal')).toBe(true);
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(app.findByLabel('Notifications, 2 unread events')).not.toBeNull();
    expect(app.getTextContent()).not.toContain('steak (manual entry)');

    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    expect(mealRows()).toHaveLength(1);
    expect(mealRows()[0]).toMatch(/^New, Meal effect, .+, steak \(manual entry\): .+\.$/);
    expect(mealRows()[0]).toMatch(/Land Use \+\d+/);
    expect(mealRows()[0]).toMatch(/Biodiversity −\d+/);
    expect(await app.pressByLabel('Close')).toBe(true);

    // 2. Words the food list does not know still get a row.
    expect(await app.pressByLabel('Meal history')).toBe(true);
    expect(await app.pressByLabel('Enter Meal')).toBe(true);
    expect(await app.changeTextByLabel('What did you eat', 'zzz qqq')).toBe(true);
    expect(await app.pressByLabel('Add Meal')).toBe(true);
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(app.findByLabel('Notifications, 1 unread event')).not.toBeNull();

    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    expect(mealRows()).toHaveLength(2);
    const unknownBefore = mealRows()[0]!;
    expect(unknownBefore).toMatch(/^New, Meal effect, .+, zzz qqq \(manual entry\): /);
    expect(mealRows()[1]).toMatch(/^Meal effect, .+, steak \(manual entry\): /);
    expect(await app.pressByLabel('Close')).toBe(true);

    // 3. Correcting that meal rewrites its row where it is, without a new notification.
    expect(await app.pressByLabel('Meal history')).toBe(true);
    expect(await app.pressByLabel('Change food for zzz qqq')).toBe(true);
    expect(await app.changeTextByLabel('Search foods', 'lentil')).toBe(true);
    expect(await app.pressByLabel('Choose Lentils')).toBe(true);
    expect(await app.pressByLabel('Save Food')).toBe(true);
    // What the Meals sheet now shows for the corrected meal...
    const lentilChips = app
      .findAllByLabel(/ points, (better|worse) for your world$/)
      .map((el) => el.getAttribute('aria-label') ?? '');
    expect(lentilChips.length).toBeGreaterThan(0);
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(app.findByLabel('Notifications, no unread events')).not.toBeNull();

    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    expect(mealRows()).toHaveLength(2);
    const unknownAfter = mealRows()[0]!;
    expect(unknownAfter).toMatch(/^Meal effect, .+, zzz qqq \(manual entry\): /);
    expect(unknownAfter.replace(/^New, /, '')).not.toBe(unknownBefore.replace(/^New, /, ''));
    // ...is what the row says: a recovery-friendly meal raises Biodiversity.
    expect(unknownAfter).toMatch(/Biodiversity \+\d+/);
    expect(await app.pressByLabel('Close')).toBe(true);

    // 4. Removing a meal removes its row, so the history never shows a meal that is gone.
    expect(await app.pressByLabel('Meal history')).toBe(true);
    expect(await app.pressByLabel('Remove steak')).toBe(true);
    expect(await app.pressByLabel('Confirm remove steak')).toBe(true);
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    expect(mealRows()).toHaveLength(1);
    expect(mealRows()[0]).toMatch(/zzz qqq \(manual entry\): /);
    expect(app.getTextContent()).not.toContain('steak (manual entry)');
    expect(await app.pressByLabel('Close')).toBe(true);

    await flushAutosaveQueue();
    const saved = await loadShellSave();
    expect(saved?.meals).toHaveLength(1);
    // The one meal left has its row. The Journal's row for the first meal stays: removing
    // the steak took the meal back, not the milestone.
    expect(saved?.eventLog.events.map((e) => e.ref)).toEqual([
      'journal:milestone:first-meal',
      `meal:${saved!.meals[0]!.id}`,
    ]);

    await app.unmount();
  });

  it('Journey 11: A problem you cannot play through stays on screen (world error -> reload; unreadable save -> retry; damaged save -> new world)', async () => {
    // 1. A world error during play blocks the screen until the world is reloaded.
    const app = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    await app.pressByLabel('Enter Ecosystem');
    await app.pressByLabel('Skip tour');
    expect(await app.pressByLabel('Insights')).toBe(true);

    await act(async () => {
      webViewCtrl.emitMessageToShell({ type: 'world:error', message: 'Missing #app root' });
    });
    const alert = app.container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Your world stopped');
    expect(alert?.textContent).toContain('Details: Missing #app root');
    // The open sheet was closed so it cannot cover the error.
    expect(app.findByLabel('Close')).toBeNull();

    expect(webViewCtrl.reloadCalls).toBe(0);
    const documents = webViewCtrl.documentLoads;
    expect(await app.pressByLabel('Reload World')).toBe(true);
    expect(webViewCtrl.reloadCalls).toBe(0);
    expect(webViewCtrl.documentLoads).toBe(documents + 1);
    expect(webViewCtrl.htmlLoads.at(-1)).toContain('id="app"');
    expect(app.container.querySelector('[role="alert"]')).toBeNull();
    const injectedBeforeRecovery = webViewCtrl.injectedScripts.length;
    await act(async () => {
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    const recovered = webViewCtrl.injectedScripts
      .slice(injectedBeforeRecovery)
      .flatMap(extractShellMessagesFromInjectedScript);
    expect(recovered.some((message) => message.type === 'shell:load')).toBe(true);

    // It is also in the history, like every other event.
    expect(app.findByLabel('Notifications, 1 unread event')).not.toBeNull();
    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    expect(app.getTextContent()).toContain('World view error: Missing #app root');
    expect(await app.pressByLabel('Close')).toBe(true);
    await flushAutosaveQueue();
    await app.unmount();
    const goodSave = storage.data.get(SAVE_KEY)!;
    expect(goodSave.length).toBeGreaterThan(0);

    // 2. The device cannot read the save: retry until it can. The save is never overwritten.
    resetAutosaveStateForTests();
    storage.mode = 'read_error';
    storage.setItemCalls = 0;
    const unreadable = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      await Promise.resolve();
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    expect(unreadable.getTextContent()).toContain('Your saved world could not be read');
    expect(await unreadable.pressByLabel('Try Again')).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(unreadable.getTextContent()).toContain('Your saved world could not be read');
    expect(unreadable.findByLabel('Continue World')).toBeNull();
    expect(storage.setItemCalls).toBe(0);
    expect(storage.data.get(SAVE_KEY)).toBe(goodSave);

    storage.mode = 'healthy';
    expect(await unreadable.pressByLabel('Try Again')).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(unreadable.container.querySelector('[role="alert"]')).toBeNull();
    expect(unreadable.findByLabel('Continue World')).not.toBeNull();
    await unreadable.unmount();

    // 3. The save is damaged: the only way on is a new world, and the screen says what that costs.
    resetAutosaveStateForTests();
    storage.data.set(SAVE_KEY, goodSave.slice(0, Math.floor(goodSave.length / 2)));
    storage.setItemCalls = 0;
    const damaged = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      await Promise.resolve();
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    const damagedText = damaged.getTextContent();
    expect(damagedText).toContain('Your saved world is damaged');
    expect(damagedText).toContain('Starting a new world replaces it');
    expect(damaged.findByLabel('Try Again')).toBeNull();
    expect(storage.setItemCalls).toBe(0);

    expect(await damaged.pressByLabel('Start a New World')).toBe(true);
    expect(damaged.container.querySelector('[role="alert"]')).toBeNull();
    expect(damaged.findByLabel('Continue World')).toBeNull();
    expect(damaged.findByLabel('Enter Ecosystem')).not.toBeNull();
    await damaged.unmount();
  });

  it('Journey 8: Settings, Preferences, Replay Tutorial & Confirmed Reset World with zero orphan timers', async () => {
    const app = await mountMobileElement(React.createElement(HomeScreen));
    await act(async () => {
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });
    await app.pressByLabel('Enter Ecosystem');
    await app.pressByLabel('Skip tour');

    // Log a meal first so the reset has a meal history to clear.
    expect(await app.pressByLabel('Meal history')).toBe(true);
    expect(await app.pressByLabel('Enter Meal')).toBe(true);
    expect(await app.changeTextByLabel('What did you eat', 'cheeseburger')).toBe(true);
    expect(await app.pressByLabel('Add Meal')).toBe(true);
    expect(app.getTextContent()).toContain('cheeseburger');
    expect(await app.pressByLabel('Close')).toBe(true);
    await flushAutosaveQueue();
    expect((await loadShellSave())?.meals).toHaveLength(1);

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

    // Replay the tour -> restarts at 1/4 -> Skip back to play
    expect(await app.pressByLabel('Replay the Tour')).toBe(true);
    expect(app.getTextContent()).toContain('QUICK TOUR · 1/4');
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

    // The new world starts from the neutral baseline, like a first launch.
    const resetAttrMsgs = resetMsgs.filter((m) => m.type === 'shell:setAttributes');
    expect(resetAttrMsgs).toHaveLength(1);
    const resetAttrs = resetAttrMsgs[0]!;
    if (resetAttrs.type === 'shell:setAttributes') {
      expect(resetAttrs.immediate).toBe(true);
      expect(resetAttrs.attributes).toEqual(NEUTRAL_ATTRIBUTES);
    }

    const postResetSave = await loadShellSave();
    expect(postResetSave?.session).toBeNull();
    // A reset is a new game instance: the meal history goes with the old world.
    expect(postResetSave?.meals).toEqual([]);
    expect(postResetSave?.legacyBaseline).toBeNull();
    expect(await app.pressByLabel('Meal history')).toBe(true);
    expect(app.getTextContent()).toContain('No meals yet');
    expect(app.getTextContent()).not.toContain('cheeseburger');
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(postResetSave?.settings).toEqual({
      audioEnabled: true,
      reduceMotion: false,
    });

    await app.unmount();
    expect(appState.listenerCount).toBe(0);
  });

  it('Journey 12: Light, Dark or system theme -> applies at once on both sides of the bridge -> follows the phone on system -> survives a reopen and a world reset -> never touches the save', async () => {
    // The app as the root layout mounts it: the theme provider around the one screen.
    const launch = () =>
      mountMobileElement(React.createElement(ThemeProvider, null, React.createElement(HomeScreen)));
    const startWorld = async () => {
      await act(async () => {
        webViewCtrl.triggerLoadEnd();
        webViewCtrl.emitMessageToShell({ type: 'world:ready' });
      });
    };
    const themeSentToWorld = () =>
      webViewCtrl.injectedScripts
        .flatMap(extractShellMessagesFromInjectedScript)
        .flatMap((m) => (m.type === 'shell:theme' ? [m.scheme] : []));
    const chosen = (app: Awaited<ReturnType<typeof launch>>) =>
      (['Light theme', 'Dark theme', 'Use system setting for theme'] as const).filter(
        (label) => app.findByLabel(label)?.getAttribute('aria-checked') === 'true',
      );
    const hudFill = (app: Awaited<ReturnType<typeof launch>>) =>
      app.findByLabel(/^Ecosystem (balance|status)/)?.getAttribute('data-bg');
    const sheetFill = (app: Awaited<ReturnType<typeof launch>>) =>
      (app.container.querySelector('[data-modal="true"]')?.querySelector(
        `[data-bg="${themes.light.surface.sheet}"], [data-bg="${themes.dark.surface.sheet}"]`,
      ) as HTMLElement | null)?.getAttribute('data-bg');

    const app = await launch();
    await startWorld();
    await app.pressByLabel('Enter Ecosystem');
    await app.pressByLabel('Skip tour');

    // A meal on disk, to prove the theme never rewrites the save.
    expect(await app.pressByLabel('Meal history')).toBe(true);
    expect(await app.pressByLabel('Enter Meal')).toBe(true);
    expect(await app.changeTextByLabel('What did you eat', 'lentil soup')).toBe(true);
    expect(await app.pressByLabel('Add Meal')).toBe(true);
    expect(await app.pressByLabel('Close')).toBe(true);
    await flushAutosaveQueue();
    const saveBefore = storage.data.get(SAVE_KEY);
    expect(saveBefore).toBeTruthy();

    // 1. Default is the system setting. The phone is light, so the app and the world are.
    expect(hudFill(app)).toBe(themes.light.surface.hud);
    expect(themeSentToWorld().at(-1)).toBe('light');
    expect(storage.data.has(THEME_PREFERENCE_KEY)).toBe(false);

    // 2. On the system option the app follows the phone while it is open.
    await act(async () => {
      appearance.set('dark');
    });
    expect(hudFill(app)).toBe(themes.dark.surface.hud);
    expect(themeSentToWorld().at(-1)).toBe('dark');

    // 3. Settings offers exactly three options, with the system one chosen.
    expect(await app.pressByLabel('Settings')).toBe(true);
    expect(app.container.querySelectorAll('[role="radio"]').length).toBe(3);
    expect(chosen(app)).toEqual(['Use system setting for theme']);
    expect(sheetFill(app)).toBe(themes.dark.surface.sheet);

    // 4. Light applies at once, to the open sheet, the HUD and the world, whatever the phone says.
    expect(await app.pressByLabel('Light theme')).toBe(true);
    expect(chosen(app)).toEqual(['Light theme']);
    expect(sheetFill(app)).toBe(themes.light.surface.sheet);
    expect(hudFill(app)).toBe(themes.light.surface.hud);
    expect(themeSentToWorld().at(-1)).toBe('light');
    expect(storage.data.get(THEME_PREFERENCE_KEY)).toBe('light');

    // 5. A manual choice ignores later changes to the phone's setting.
    await act(async () => {
      appearance.set('light');
      appearance.set('dark');
    });
    expect(hudFill(app)).toBe(themes.light.surface.hud);

    // 6. Dark, chosen by hand.
    expect(await app.pressByLabel('Dark theme')).toBe(true);
    expect(chosen(app)).toEqual(['Dark theme']);
    expect(sheetFill(app)).toBe(themes.dark.surface.sheet);
    expect(themeSentToWorld().at(-1)).toBe('dark');
    expect(storage.data.get(THEME_PREFERENCE_KEY)).toBe('dark');
    expect(await app.pressByLabel('Close')).toBe(true);

    // 7. None of that wrote to the game save: same bytes, and no theme inside it.
    await flushAutosaveQueue();
    expect(storage.data.get(SAVE_KEY)).toBe(saveBefore);
    expect(saveBefore).not.toContain('theme');
    expect((await loadShellSave())?.meals).toHaveLength(1);

    // 8. Reopen with the phone back on light: the saved Dark choice wins, on both sides.
    await app.unmount();
    appearance.set('light');
    webViewCtrl.reset();
    const reopened = await launch();
    await startWorld();
    expect(themeSentToWorld().at(-1)).toBe('dark');
    await reopened.pressByLabel('Continue World');
    expect(hudFill(reopened)).toBe(themes.dark.surface.hud);
    expect(await reopened.pressByLabel('Settings')).toBe(true);
    expect(chosen(reopened)).toEqual(['Dark theme']);

    // 9. A world reset clears the game, not how the phone shows it.
    expect(await reopened.pressByLabel('Reset World & Autosave')).toBe(true);
    expect(await reopened.pressByLabel('Confirm Reset')).toBe(true);
    await flushAutosaveQueue();
    expect((await loadShellSave())?.meals).toEqual([]);
    expect(storage.data.get(THEME_PREFERENCE_KEY)).toBe('dark');
    expect(hudFill(reopened)).toBe(themes.dark.surface.hud);

    // 10. Back to the system option: the app follows the phone again, live.
    expect(await reopened.pressByLabel('Settings')).toBe(true);
    expect(await reopened.pressByLabel('Use system setting for theme')).toBe(true);
    expect(storage.data.get(THEME_PREFERENCE_KEY)).toBe('system');
    expect(sheetFill(reopened)).toBe(themes.light.surface.sheet);
    await act(async () => {
      appearance.set('dark');
    });
    expect(sheetFill(reopened)).toBe(themes.dark.surface.sheet);
    expect(themeSentToWorld().at(-1)).toBe('dark');

    await reopened.unmount();
    expect(appState.listenerCount).toBe(0);
  });

  it('Journey 13: Entering Play twice in one session leaves the Event History as it was (save with a doubled history -> repaired on load -> Play -> save read again -> Play again -> read -> saved)', async () => {
    const AWAY =
      'Ecosystem evolved while you were away — plants, water, and wildlife progressed in real time.';
    const HYPOXIA =
      'Pond dissolved oxygen dropped under dense surface shading — fish habitat faces hypoxia stress.';
    const LAVA =
      'Lava scars are spreading — pollution and extractive pressure are stressing habitat.';
    const rowsEndingWith = (text: string) =>
      app.findAllByLabel(new RegExp(`${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));

    // The save found on the simulator on 13 Dec 2026: 13 events, each stored twice.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(duplicatedSave.savedAt + 5 * 60_000));
    expect(duplicatedSave.eventLog.events).toHaveLength(26);
    storage.data.set(
      SAVE_KEY,
      JSON.stringify({
        version: 3,
        onboardingComplete: true,
        tourStep: 3,
        settings: { audioEnabled: true, reduceMotion: false },
        meals: [],
        callouts: duplicatedSave.callouts,
        eventLog: duplicatedSave.eventLog,
        savedAt: duplicatedSave.savedAt,
      }),
    );

    // The save can be read again without restarting the app: React runs the screen's
    // effects again with its state and refs kept, as a Metro hot update does, and
    // the title screen comes back.
    const screen = withRerunnableEffects(React.createElement(HomeScreen));
    const readSaveAgain = screen.rerunEffects;

    const app = await mountMobileElement(screen.element);
    await act(async () => {
      await Promise.resolve();
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });

    // 1. First time into Play: the bell counts the 11 unread events, not 24.
    expect(await app.pressByLabel('Continue World')).toBe(true);
    expect(app.findByLabel('Notifications, 11 unread events')).not.toBeNull();

    // 2. Something new happens in play.
    await act(async () => {
      webViewCtrl.emitMessageToShell({
        type: 'world:insights',
        snapshot: {
          ...buildMatureInsightsSnapshot(400),
          callouts: [{ id: 'lava-400', at: 400, text: LAVA }],
        },
      });
    });
    expect(app.findByLabel('Notifications, 12 unread events')).not.toBeNull();

    // 3. The save is read again without restarting the app. Back on the title
    //    screen, into Play a second time: the history did not grow.
    const readsBefore = storage.getItemCalls;
    await readSaveAgain();
    expect(storage.getItemCalls).toBe(readsBefore + 1);
    expect(app.findByLabel(/^Notifications/)).toBeNull();
    expect(await app.pressByLabel('Continue World')).toBe(true);
    expect(app.findByLabel('Notifications, 12 unread events')).not.toBeNull();

    // 4. The history shows each event once: 12 returns, the pond row and the new one.
    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    expect(rowsEndingWith(AWAY)).toHaveLength(12);
    expect(rowsEndingWith(HYPOXIA)).toHaveLength(1);
    expect(rowsEndingWith(LAVA)).toHaveLength(1);
    expect(app.findAllByLabel(/^New, /)).toHaveLength(12);
    expect(app.getTextContent()).toContain('×433');
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(app.findByLabel('Notifications, no unread events')).not.toBeNull();

    // 5. A third read and a third time into Play change nothing either.
    await readSaveAgain();
    expect(await app.pressByLabel('Continue World')).toBe(true);
    expect(app.findByLabel('Notifications, no unread events')).not.toBeNull();
    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    expect(rowsEndingWith(AWAY)).toHaveLength(12);
    expect(rowsEndingWith(HYPOXIA)).toHaveLength(1);
    expect(rowsEndingWith(LAVA)).toHaveLength(1);
    expect(app.findAllByLabel(/^New, /)).toHaveLength(0);
    expect(await app.pressByLabel('Close')).toBe(true);

    // 6. The save now holds the repaired history: the 13 original rows and the new one.
    await flushAutosaveQueue();
    const saved = await loadShellSave();
    expect(saved?.eventLog.events.slice(0, 13)).toEqual(duplicatedSave.eventLog.events.slice(0, 13));
    expect(saved?.eventLog.events.map((e) => e.id)).toEqual([
      'evt-1', 'evt-2', 'evt-6', 'evt-7', 'evt-8', 'evt-9', 'evt-10',
      'evt-11', 'evt-12', 'evt-13', 'evt-14', 'evt-15', 'evt-16', 'evt-30',
    ]);
    expect(saved?.eventLog.readSeq).toBe(saved?.eventLog.seq);

    await app.unmount();
    expect(appState.listenerCount).toBe(0);
  });
  it('Journey 14: The Journal (empty for a new player -> first meal earns a rank, told in Meals and behind the bell -> the week, milestones, field guide and unlocks -> light and dark -> kept across a relaunch and a world reset)', async () => {
    // Wednesday 9 Dec 2026, mid-morning.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 9, 10, 0, 0));
    const launch = () =>
      mountMobileElement(React.createElement(ThemeProvider, null, React.createElement(HomeScreen)));
    const startWorld = async () => {
      await act(async () => {
        webViewCtrl.triggerLoadEnd();
        webViewCtrl.emitMessageToShell({ type: 'world:ready' });
      });
    };
    const sheetFill = (target: Awaited<ReturnType<typeof launch>>) =>
      (target.container.querySelector('[data-modal="true"]')?.querySelector(
        `[data-bg="${themes.light.surface.sheet}"], [data-bg="${themes.dark.surface.sheet}"]`,
      ) as HTMLElement | null)?.getAttribute('data-bg');
    const storedJournal = () => JSON.parse(storage.data.get(PROGRESSION_KEY) ?? 'null');

    const app = await launch();
    await startWorld();
    expect(await app.pressByLabel('Enter Ecosystem')).toBe(true);
    expect(await app.pressByLabel('Skip tour')).toBe(true);

    // 1. The Journal is the fifth place in the dock, and opens empty for a new player.
    expect(await app.pressByLabel('Journal')).toBe(true);
    let text = app.getTextContent();
    expect(text).toContain('Your journal starts with your first meal');
    expect(text).toContain('Visitor');
    expect(text).toContain('2 more rings to Seed Sower');
    expect(app.findByLabel('Wednesday, today: no meal logged')).not.toBeNull();
    expect(sheetFill(app)).toBe(themes.light.surface.sheet);
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(app.findByLabel('Notifications, no unread events')).not.toBeNull();

    // 2. The first meal. What it earned is said in the Meals sheet the player lands on.
    expect(await app.pressByLabel('Meal history')).toBe(true);
    expect(await app.pressByLabel('Enter Meal')).toBe(true);
    expect(await app.changeTextByLabel('What did you eat', 'greek salad')).toBe(true);
    expect(await app.pressByLabel('Add Meal')).toBe(true);
    text = app.getTextContent();
    expect(text).toContain('You are now a Seed Sower');
    expect(text).toContain('Milestone: First meal. +2 rings. New in your Journal: Wildflower patch and Stone cairn.');
    expect(text.indexOf('You are now a Seed Sower')).toBeLessThan(text.indexOf('World summary'));
    expect(await app.pressByLabel('Close')).toBe(true);
    // Nothing is left over the world: the note went with the sheet.
    expect(app.getTextContent()).not.toContain('Seed Sower');

    // 3. Behind the bell: the meal's row and one Journal row.
    expect(app.findByLabel('Notifications, 2 unread events')).not.toBeNull();
    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    const journalRow = app.findByLabel(/^New, Journal, /);
    expect(journalRow).not.toBeNull();
    expect(journalRow!.getAttribute('aria-label')).toMatch(
      /Milestone: First meal\. \+2 rings\. You are now a Seed Sower\. New in your Journal: Wildflower patch and Stone cairn\.$/,
    );
    expect(app.findAllByLabel(/^New, Meal effect, /)).toHaveLength(1);
    expect(await app.pressByLabel('Close')).toBe(true);

    // 4. The world reports in. Its 103 animals are recorded in the field guide and are
    // short of the 140 a lively world has, so the Journal adds nothing behind the bell.
    await act(async () => {
      webViewCtrl.emitMessageToShell({
        type: 'world:insights',
        snapshot: buildMatureInsightsSnapshot(2 * 86_400 + 600),
      });
    });
    // One row: the world's own callout.
    expect(app.findByLabel('Notifications, 1 unread event')).not.toBeNull();
    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    expect(app.findAllByLabel(/^New, /)).toHaveLength(1);
    expect(app.findAllByLabel(/^New, Journal, /)).toHaveLength(0);
    expect(await app.pressByLabel('Close')).toBe(true);

    // 5. The Journal now: rank, rings, today ticked, the week's goals moving.
    expect(await app.pressByLabel('Journal')).toBe(true);
    text = app.getTextContent();
    expect(text).not.toContain('Your journal starts with your first meal');
    expect(app.findByLabel(/^Steward rank Seed Sower, 2 rings\. 4 more rings to Path Finder/)).not.toBeNull();
    expect(app.findByLabel('Wednesday, today: meal logged')).not.toBeNull();
    expect(app.findByLabel('Monday: no meal logged')).not.toBeNull();
    expect(app.findByLabel('Sunday: still to come')).not.toBeNull();
    expect(app.findByLabel(/^Steady week: 1 of 4 days\./)).not.toBeNull();
    expect(app.findByLabel('Field guide, 16 species recorded, 0 settled')).not.toBeNull();

    // 6. Milestones: the first meal is earned, dated and flagged as new.
    expect(await app.pressByLabel(/^Milestones, 1 of \d+ earned$/)).toBe(true);
    expect(app.findByLabel('First meal, Earned 9 Dec, 2 rings')).not.toBeNull();
    expect(app.findByLabel(/^10 meals, not yet earned, 1 of 10\./)).not.toBeNull();
    expect(app.findByLabel(/^Lively world, not yet earned, 103 of 140\./)).not.toBeNull();
    expect(app.getTextContent().match(/New/g)).toHaveLength(1);
    // Done goes back to the Journal, not to the world.
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(app.getTextContent()).toContain('THIS WEEK');

    // 7. The field guide and what the rank unlocked.
    expect(await app.pressByLabel(/^Field guide, /)).toBe(true);
    expect(app.findByLabel('Rabbit, Herbivore: Recorded. 1 of 7 days to settle')).not.toBeNull();
    expect(app.findAllByLabel(/: Recorded\. 1 of 7 days to settle$/)).toHaveLength(16);
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(await app.pressByLabel('Places, 0 of 1 in use, 2 of 14 unlocked')).toBe(true);
    // What the new rank brought is flagged, this once.
    expect(app.findByLabel(/^New\. Wildflower patch, Planting, unlocked\./)).not.toBeNull();
    expect(app.findByLabel(/^New\. Stone cairn, Structure, unlocked\./)).not.toBeNull();
    expect(app.findByLabel(/^Birch sapling, Planting, locked until Path Finder, 6 rings\./)).not.toBeNull();
    expect(await app.pressByLabel('Close')).toBe(true);
    // Back in the Journal, the card that says what is new leads to Places while a place is free.
    expect(app.findByLabel(/^Since you last looked: You are now a Seed Sower\./)).not.toBeNull();
    expect(app.findByLabel('Open Places to put something in your world')).not.toBeNull();
    expect(await app.pressByLabel('Close')).toBe(true);

    // 8. Dark theme: the Journal follows it like every other sheet.
    expect(await app.pressByLabel('Settings')).toBe(true);
    expect(await app.pressByLabel('Dark theme')).toBe(true);
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(await app.pressByLabel('Journal')).toBe(true);
    expect(sheetFill(app)).toBe(themes.dark.surface.sheet);
    expect(app.findByLabel(/^Steward rank Seed Sower, 2 rings\./)).not.toBeNull();
    expect(app.findByLabel(/^Since you last looked/)).toBeNull();
    // Opened a second time, nothing is new any more.
    expect(await app.pressByLabel(/^Milestones, /)).toBe(true);
    expect(sheetFill(app)).toBe(themes.dark.surface.sheet);
    expect(app.getTextContent().match(/New/g)).toBeNull();
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(await app.pressByLabel('Close')).toBe(true);

    // 9. The journal is on disk under its own key, and the save does not hold it.
    await act(async () => {
      await flushProgressionStore();
      await flushAutosaveQueue();
    });
    expect(storedJournal().milestones['first-meal']).toBeTruthy();
    expect(storedJournal().unseen).toEqual([]);
    expect(JSON.parse(storage.data.get(SAVE_KEY)!).progression).toBeUndefined();
    expect(Object.keys(JSON.parse(storage.data.get(SAVE_KEY)!)).sort()).not.toContain('milestones');

    // 10. A relaunch the next day: everything kept, no second credit, no new rows.
    await app.unmount();
    resetAutosaveStateForTests();
    resetProgressionStoreForTests();
    webViewCtrl.reset();
    vi.setSystemTime(new Date(2026, 11, 10, 8, 0, 0));
    const reopened = await launch();
    await startWorld();
    expect(await reopened.pressByLabel('Continue World')).toBe(true);
    expect(reopened.findByLabel('Notifications, no unread events')).not.toBeNull();
    expect(await reopened.pressByLabel('Journal')).toBe(true);
    expect(reopened.findByLabel(/^Steward rank Seed Sower, 2 rings\./)).not.toBeNull();
    expect(reopened.findByLabel('Wednesday: meal logged')).not.toBeNull();
    expect(reopened.findByLabel('Thursday, today: no meal logged')).not.toBeNull();
    expect(await reopened.pressByLabel('Close')).toBe(true);

    // 11. A world reset is a new world, not a new player: the rank stays.
    expect(await reopened.pressByLabel('Settings')).toBe(true);
    expect(await reopened.pressByLabel('Reset World & Autosave')).toBe(true);
    expect(await reopened.pressByLabel('Confirm Reset')).toBe(true);
    await act(async () => {
      await flushProgressionStore();
      await flushAutosaveQueue();
    });
    expect(await reopened.pressByLabel('Journal')).toBe(true);
    expect(reopened.findByLabel(/^Steward rank Seed Sower, 2 rings\./)).not.toBeNull();
    expect(reopened.findByLabel('Field guide, 0 species recorded, 0 settled')).not.toBeNull();
    // The meal went with the old world, so this week's dot is open again. Its milestone is kept.
    expect(reopened.findByLabel('Wednesday: no meal logged')).not.toBeNull();
    expect(await reopened.pressByLabel(/^Milestones, 1 of \d+ earned$/)).toBe(true);
    expect(reopened.findByLabel('First meal, Earned 9 Dec, 2 rings')).not.toBeNull();
    // What the old world showed is not carried into the new one: its count starts again.
    expect(reopened.findByLabel(/^Lively world, not yet earned, 0 of 140\./)).not.toBeNull();

    await reopened.unmount();
    expect(appState.listenerCount).toBe(0);
  });

  it('Journey 16: Placing what was earned (Places sheet -> the placing bar in the dock’s place -> a refused spot says why -> placed, told behind the bell -> listed, removed -> cancel -> an animal tapped is Spotted -> relaunch)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 9, 10, 0, 0));
    const launch = () =>
      mountMobileElement(React.createElement(ThemeProvider, null, React.createElement(HomeScreen)));
    const startWorld = async () => {
      await act(async () => {
        webViewCtrl.triggerLoadEnd();
        webViewCtrl.emitMessageToShell({ type: 'world:ready' });
      });
    };
    const fromWorld = async (message: WorldToShellMessage) => {
      await act(async () => {
        webViewCtrl.emitMessageToShell(message);
      });
    };
    /** What the shell has sent the world about placing, oldest first. */
    const sentPlacing = (): ShellToWorldMessage[] =>
      webViewCtrl.injectedScripts.flatMap((script) => {
        const match = /\{ data: ("(?:[^"\\]|\\.)*") \}\)\); \}/.exec(script);
        if (!match) return [];
        const message = JSON.parse(JSON.parse(match[1]!) as string) as ShellToWorldMessage;
        return message.type.startsWith('shell:plac') || message.type === 'shell:removePlaced' ? [message] : [];
      });
    const SEED_SOWER = { places: 1, kinds: ['wildflower-patch', 'stone-cairn'] };
    const cairn = { id: 'pl-1', kind: 'stone-cairn', gridX: 12, gridY: 9, growth: 1, vitality: 1, flowering: 0, fruiting: 0, visitors: 0 };
    const dock = ['Meal history', 'Scan meal', 'Activity', 'Insights', 'Journal'];

    const app = await launch();
    await startWorld();
    expect(await app.pressByLabel('Enter Ecosystem')).toBe(true);
    expect(await app.pressByLabel('Skip tour')).toBe(true);

    // 1. Before a rank there is nothing to place, and the sheet says how the first place is earned.
    expect(await app.pressByLabel('Journal')).toBe(true);
    expect(await app.pressByLabel('Places, 0 of 0 in use, 0 of 14 unlocked')).toBe(true);
    let text = app.getTextContent();
    expect(text).toContain('Your first rank gives you a place in your world to fill.');
    expect(text).toContain('Log a meal to earn your first rank.');
    expect(app.findAllByLabel(/^Place .+ in your world$/)).toHaveLength(0);
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(await app.pressByLabel('Close')).toBe(true);

    // 2. The first meal earns a rank, one place, and two things to put in it.
    expect(await app.pressByLabel('Meal history')).toBe(true);
    expect(await app.pressByLabel('Enter Meal')).toBe(true);
    expect(await app.changeTextByLabel('What did you eat', 'greek salad')).toBe(true);
    expect(await app.pressByLabel('Add Meal')).toBe(true);
    expect(await app.pressByLabel('Close')).toBe(true);
    await fromWorld({ type: 'world:insights', snapshot: buildMatureInsightsSnapshot(2 * 86_400 + 600) });
    await fromWorld({ type: 'world:playerLayer', items: [] });

    expect(await app.pressByLabel('Journal')).toBe(true);
    expect(await app.pressByLabel('Places, 0 of 1 in use, 2 of 14 unlocked')).toBe(true);
    text = app.getTextContent();
    expect(text).toContain('0 of 1 place in use.');
    expect(text).toContain('Nothing placed yet');
    expect(app.findAllByLabel(/^Place .+ in your world$/)).toHaveLength(2);

    // 3. Choosing an item closes the sheets. The placing bar stands where the dock was.
    expect(await app.pressByLabel('Place Stone cairn in your world')).toBe(true);
    expect(app.container.querySelector('[data-modal="true"]')).toBeNull();
    let bar = app.findByLabel('Placing Stone cairn')!;
    expect(bar.textContent).toContain('Placing: Stone cairn');
    expect(bar.textContent).toContain('Finding the spot under the marker.');
    for (const label of dock) expect(app.findByLabel(label)).toBeNull();
    expect(sentPlacing()).toEqual([{ type: 'shell:placing', kind: 'stone-cairn', allowance: SEED_SOWER }]);

    // 4. The world refuses the sea and says why. The spot cannot be confirmed.
    await fromWorld({ type: 'world:placing', spot: { kind: 'stone-cairn', ok: false, reason: 'sea', region: 'marine' } });
    expect(app.findByLabel('Placing Stone cairn')!.textContent).toContain('This is the sea.');
    await app.pressByLabel('Place Stone cairn here');
    expect(sentPlacing()).toHaveLength(1);

    // 5. A good spot is named, confirmed once, and the world is asked to place.
    await fromWorld({ type: 'world:placing', spot: { kind: 'stone-cairn', ok: true, ground: 'turf', region: 'temperate' } });
    expect(app.findByLabel('Placing Stone cairn')!.textContent).toContain('Good spot: turf.');
    expect(await app.pressByLabel('Place Stone cairn here')).toBe(true);
    await app.pressByLabel('Place Stone cairn here');
    expect(sentPlacing().slice(1)).toEqual([{ type: 'shell:place', kind: 'stone-cairn', allowance: SEED_SOWER }]);

    // 6. Placed: the dock is back, nothing covers the world, and the bell holds one Journal row.
    await fromWorld({ type: 'world:placed', spot: { kind: 'stone-cairn', ok: true, ground: 'turf' }, item: cairn });
    await fromWorld({ type: 'world:playerLayer', items: [cairn] });
    expect(app.findByLabel('Placing Stone cairn')).toBeNull();
    for (const label of dock) expect(app.findByLabel(label)).not.toBeNull();
    expect(app.container.querySelector('[data-modal="true"]')).toBeNull();
    expect(sentPlacing()[sentPlacing().length - 1]).toEqual({ type: 'shell:placing', kind: null });
    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    const row = app.findAllByLabel(/^New, Journal, /).map((el) => el.getAttribute('aria-label'));
    expect(row.some((label) => /Milestone: First place\. \+1 ring\.$/.test(label ?? ''))).toBe(true);
    expect(await app.pressByLabel('Close')).toBe(true);

    // 7. The Places sheet lists it. With the one place in use, nothing else can be placed.
    expect(await app.pressByLabel('Journal')).toBe(true);
    expect(app.findByLabel(/^Steward rank Seed Sower, 3 rings\./)).not.toBeNull();
    expect(await app.pressByLabel('Places, 1 of 1 in use, 2 of 14 unlocked')).toBe(true);
    text = app.getTextContent();
    expect(text).toContain('1 of 1 place in use. Remove something to place something else.');
    expect(app.findByLabel('Stone cairn: Standing')).not.toBeNull();
    const sentBefore = sentPlacing().length;
    await app.pressByLabel('Place Wildflower patch in your world');
    expect(sentPlacing()).toHaveLength(sentBefore);
    expect(app.findByLabel('Placing Wildflower patch')).toBeNull();

    // 8. Removing takes two taps, and the list changes when the world says it is gone.
    expect(await app.pressByLabel('Remove Stone cairn')).toBe(true);
    expect(sentPlacing()).toHaveLength(sentBefore);
    expect(await app.pressByLabel('Confirm remove Stone cairn')).toBe(true);
    expect(sentPlacing()[sentPlacing().length - 1]).toEqual({ type: 'shell:removePlaced', id: 'pl-1' });
    expect(app.findByLabel('Stone cairn: Standing')).not.toBeNull();
    await fromWorld({ type: 'world:playerLayer', items: [] });
    expect(app.findByLabel('Stone cairn: Standing')).toBeNull();
    expect(app.getTextContent()).toContain('0 of 1 place in use.');

    // 9. Cancel puts the item down. So does opening any sheet.
    expect(await app.pressByLabel('Place Wildflower patch in your world')).toBe(true);
    bar = app.findByLabel('Placing Wildflower patch')!;
    expect(await app.pressByLabel('Cancel')).toBe(true);
    expect(app.findByLabel('Placing Wildflower patch')).toBeNull();
    expect(sentPlacing()[sentPlacing().length - 1]).toEqual({ type: 'shell:placing', kind: null });
    for (const label of dock) expect(app.findByLabel(label)).not.toBeNull();

    expect(await app.pressByLabel('Journal')).toBe(true);
    expect(await app.pressByLabel(/^Places, /)).toBe(true);
    expect(await app.pressByLabel('Place Wildflower patch in your world')).toBe(true);
    expect(app.findByLabel('Placing Wildflower patch')).not.toBeNull();
    expect(await app.pressByLabel('Settings')).toBe(true);
    expect(app.findByLabel('Placing Wildflower patch')).toBeNull();
    expect(await app.pressByLabel('Close')).toBe(true);

    // 10. Tapping an animal in the world stamps its page Spotted.
    await fromWorld({ type: 'world:spotted', speciesId: 'rabbit' });
    expect(await app.pressByLabel('Journal')).toBe(true);
    expect(await app.pressByLabel(/^Field guide, /)).toBe(true);
    expect(app.findByLabel('Rabbit, Herbivore: Recorded and Spotted. 1 of 7 days to settle')).not.toBeNull();
    expect(app.findAllByLabel(/Spotted\./)).toHaveLength(1);
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(await app.pressByLabel(/^Milestones, 2 of \d+ earned$/)).toBe(true);
    expect(app.findByLabel(/^5 spotted, not yet earned, 1 of 5\./)).not.toBeNull();
    expect(app.findByLabel('First place, Earned 9 Dec, 1 ring')).not.toBeNull();
    expect(await app.pressByLabel('Close')).toBe(true);
    expect(await app.pressByLabel('Close')).toBe(true);

    // 11. A relaunch: what is placed comes from the world's save, and the journal keeps the rest.
    await act(async () => {
      await flushProgressionStore();
      await flushAutosaveQueue();
    });
    await app.unmount();
    resetAutosaveStateForTests();
    resetProgressionStoreForTests();
    webViewCtrl.reset();
    vi.setSystemTime(new Date(2026, 11, 10, 8, 0, 0));
    const reopened = await launch();
    await startWorld();
    expect(await reopened.pressByLabel('Continue World')).toBe(true);
    await fromWorld({ type: 'world:playerLayer', items: [{ ...cairn, id: 'pl-2' }] });
    expect(await reopened.pressByLabel('Journal')).toBe(true);
    expect(reopened.findByLabel(/^Steward rank Seed Sower, 3 rings\./)).not.toBeNull();
    expect(await reopened.pressByLabel('Places, 1 of 1 in use, 2 of 14 unlocked')).toBe(true);
    expect(reopened.findByLabel('Stone cairn: Standing')).not.toBeNull();

    await reopened.unmount();
    expect(appState.listenerCount).toBe(0);
  });
});
