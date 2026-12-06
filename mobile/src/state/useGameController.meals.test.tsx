// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FoodScanAdapter, FoodScanOutcome } from '../adapters/foodScanAdapter';
import type { ShellToWorldMessage } from '../bridge/messages';
import { attributesForFoodClass, unrecognizedMealAttributes } from '../foodRecognition/classMap';
import { buildManualMealDraft } from '../meals/foodCatalog';
import {
  createMealRecord,
  deriveEnvironmentAttributes,
  MEAL_HALF_LIFE_DAYS,
  NEUTRAL_ATTRIBUTES,
} from '../meals/mealModel';
import {
  FaultInjectingAsyncStorage,
  MockAppStateController,
  mountMobileElement,
} from '../__tests__/helpers/mobileTestHarness';
import {
  buildReactNativeMockModule,
  buildSvgMockModule,
} from '../__tests__/helpers/rnComponentMocks';

const storage = new FaultInjectingAsyncStorage();
const appState = new MockAppStateController();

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

const { flushAutosaveQueue, loadShellSave, resetAutosaveStateForTests, SAVE_KEY, AUTOSAVE_INTERVAL_MS } =
  await import('../persistence/autosave');
const { ENVIRONMENT_REFRESH_INTERVAL_MS, useGameController } = await import('./useGameController');

type Controller = ReturnType<typeof useGameController>;

const DAY = 86_400_000;
const NOW = new Date('2026-12-06T10:00:00Z').getTime();

async function mountController(adapter?: FoodScanAdapter) {
  const posted: ShellToWorldMessage[] = [];
  const bridgeRef = { current: { post: (msg: ShellToWorldMessage) => posted.push(msg) } };
  let latest: Controller | null = null;
  function Probe() {
    latest = useGameController({
      bridgeRef: bridgeRef as never,
      ...(adapter ? { foodScanAdapter: adapter } : {}),
    });
    return null;
  }
  const harness = await mountMobileElement(React.createElement(Probe));
  await act(async () => {
    await Promise.resolve();
  });
  const ctrl = () => latest!;
  const attributeMessages = () =>
    posted.filter(
      (m): m is Extract<ShellToWorldMessage, { type: 'shell:setAttributes' }> =>
        m.type === 'shell:setAttributes',
    );
  return { harness, ctrl, posted, attributeMessages };
}

async function enterPlay(ctrl: () => Controller) {
  await act(async () => {
    ctrl().onWorldMessage({ type: 'world:ready' });
    ctrl().startPlay();
    ctrl().finishTour();
  });
}

describe('useGameController: environment follows the meal history', () => {
  beforeEach(() => {
    storage.reset();
    appState.reset();
    resetAutosaveStateForTests();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(async () => {
    await flushAutosaveQueue();
    vi.useRealTimers();
  });

  it('starts a world with no history at the neutral baseline and exposes no direct attribute setters', async () => {
    const { harness, ctrl, attributeMessages } = await mountController();
    await enterPlay(ctrl);

    const playMsgs = attributeMessages().filter((m) => m.immediate);
    expect(playMsgs[playMsgs.length - 1]!.attributes).toEqual(NEUTRAL_ATTRIBUTES);
    expect(ctrl().meals).toEqual([]);
    for (const removed of ['applyDiet', 'applyMockAttributes', 'diet', 'lastMealLabel']) {
      expect(ctrl()).not.toHaveProperty(removed);
    }
    await harness.unmount();
  });

  it('logs scanned meals from the photo adapter and ignores scans that produced no meal', async () => {
    const pizza = attributesForFoodClass('pizza')!;
    let next: FoodScanOutcome = { status: 'canceled', source: 'library' };
    const adapter: FoodScanAdapter = {
      captureCamera: async () => next,
      pickFromLibrary: async () => next,
      analyzeUri: async () => next,
    };
    const { harness, ctrl, attributeMessages } = await mountController(adapter);
    await enterPlay(ctrl);
    const before = attributeMessages().length;

    await act(async () => {
      await ctrl().scanFood('library', { autoLog: true });
    });
    next = { status: 'permission_denied', source: 'camera', message: 'denied' };
    await act(async () => {
      await ctrl().scanFood('camera', { autoLog: true });
    });
    expect(ctrl().meals).toEqual([]);
    expect(attributeMessages()).toHaveLength(before);

    next = {
      status: 'ok',
      source: 'camera',
      attrs: pizza.attrs,
      chips: pizza.chips,
      recognition: { mode: 'model', label: 'pizza', confidence: 0.9 },
    };
    await act(async () => {
      // Without autoLog a scan is only a preview.
      await ctrl().scanFood('camera');
      await ctrl().scanFood('camera', { autoLog: true });
    });
    next = {
      status: 'ok',
      source: 'library',
      attrs: unrecognizedMealAttributes(),
      chips: ['Unrecognized meal'],
      recognition: { mode: 'fallback', fallbackReason: 'model_unavailable' },
    };
    await act(async () => {
      await ctrl().scanFood('library', { autoLog: true });
    });

    expect(ctrl().meals.map((m) => [m.name, m.source, m.match, m.foods])).toEqual([
      ['Pizza', 'photo', 'model', ['pizza']],
      ['Unrecognized meal', 'photo', 'neutral', []],
    ]);
    const msgs = attributeMessages().slice(before);
    expect(msgs).toHaveLength(2);
    expect(msgs.every((m) => m.source === 'diet' && m.immediate === undefined)).toBe(true);
    expect(msgs[0]!.attributes).toEqual(
      deriveEnvironmentAttributes(ctrl().meals.slice(0, 1), NOW, null),
    );
    // The neutral estimate counts as an average meal: it pulls the pizza's target toward neutral.
    expect(msgs[1]!.attributes).toEqual(deriveEnvironmentAttributes(ctrl().meals, NOW, null));
    expect(msgs[1]!.attributes.pollution).toBeLessThan(msgs[0]!.attributes.pollution);
    expect(msgs[1]!.attributes.pollution).toBeGreaterThan(NEUTRAL_ATTRIBUTES.pollution);

    // A wrong scan is corrected by choosing the food.
    await act(async () => {
      expect(ctrl().correctMeal(ctrl().meals[0]!.id, ['greek_salad'])).toBe(true);
      expect(ctrl().correctMeal(ctrl().meals[0]!.id, ['not-a-food'])).toBe(false);
      expect(ctrl().correctMeal('missing', ['greek_salad'])).toBe(false);
    });
    expect(ctrl().meals[0]).toMatchObject({
      name: 'Greek Salad',
      source: 'photo',
      match: 'picked',
      foods: ['greek_salad'],
      attrs: attributesForFoodClass('greek_salad')!.attrs,
    });
    await harness.unmount();
  });

  it('re-derives as meals age: on return to the app and on a slow timer while it stays open', async () => {
    const { harness, ctrl, attributeMessages } = await mountController();
    await enterPlay(ctrl);
    await act(async () => {
      ctrl().logMeal(buildManualMealDraft({ pickedFoodIds: ['steak'] }));
    });
    const fresh = attributeMessages().at(-1)!.attributes;
    expect(fresh.landIntensity).toBeGreaterThan(NEUTRAL_ATTRIBUTES.landIntensity);

    // Nothing changes while the derived target has not moved.
    const count = attributeMessages().length;
    await act(async () => {
      appState.emit('active');
    });
    expect(attributeMessages()).toHaveLength(count);

    // One half-life later, coming back to the app eases the world toward neutral.
    vi.setSystemTime(NOW + MEAL_HALF_LIFE_DAYS * DAY);
    await act(async () => {
      appState.emit('active');
    });
    const afterReturn = attributeMessages().at(-1)!;
    expect(attributeMessages()).toHaveLength(count + 1);
    expect(afterReturn.source).toBe('diet');
    expect(afterReturn.immediate).toBeUndefined();
    expect(afterReturn.attributes.landIntensity).toBeLessThan(fresh.landIntensity);
    expect(afterReturn.attributes.landIntensity).toBeGreaterThan(NEUTRAL_ATTRIBUTES.landIntensity);
    expect(afterReturn.attributes).toEqual(
      deriveEnvironmentAttributes(ctrl().meals, NOW + MEAL_HALF_LIFE_DAYS * DAY, null),
    );

    // Left open, the autosave tick re-derives once the refresh interval has passed.
    vi.setSystemTime(NOW + 2 * MEAL_HALF_LIFE_DAYS * DAY);
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_INTERVAL_MS);
    });
    expect(attributeMessages()).toHaveLength(count + 2);
    expect(attributeMessages().at(-1)!.attributes.landIntensity).toBeLessThan(
      afterReturn.attributes.landIntensity,
    );
    // The next ticks inside the refresh interval send nothing more.
    await act(async () => {
      vi.advanceTimersByTime(ENVIRONMENT_REFRESH_INTERVAL_MS - AUTOSAVE_INTERVAL_MS * 2);
    });
    expect(attributeMessages()).toHaveLength(count + 2);
    await harness.unmount();
  });

  it('loads a saved history, eases toward its target, and clears it on reset', async () => {
    const meals = [
      createMealRecord(buildManualMealDraft({ pickedFoodIds: ['steak'] })!, NOW - 4 * DAY),
      createMealRecord(buildManualMealDraft({ text: 'lentil soup' })!, NOW - DAY),
    ];
    const session = {
      worldSeed: 77,
      simTime: 900,
      lastSimulatedAtMs: NOW - DAY,
      attributes: deriveEnvironmentAttributes(meals, NOW - DAY, null),
      state: {
        entities: [{ id: 'rabbit-1', speciesId: 'rabbit' }],
        populations: [{ speciesId: 'rabbit', count: 9 }],
        landCover: {
          forestArea: 0.3,
          treeArea: 0.26,
          waterArea: 0.2,
          dirtArea: 0.14,
          lavaArea: 0.04,
          flowerArea: 0.1,
        },
      },
      version: 1,
    };
    storage.data.set(
      SAVE_KEY,
      JSON.stringify({
        version: 3,
        onboardingComplete: true,
        tourStep: 3,
        savedAt: NOW - DAY,
        settings: { audioEnabled: true, reduceMotion: false },
        meals,
        legacyBaseline: null,
        session,
      }),
    );

    const { harness, ctrl, posted, attributeMessages } = await mountController();
    expect(ctrl().meals.map((m) => m.id)).toEqual(meals.map((m) => m.id));
    await act(async () => {
      ctrl().onWorldMessage({ type: 'world:ready' });
    });
    posted.length = 0;
    await act(async () => {
      ctrl().startPlay();
    });

    // The saved world loads, then eases to today's meal-derived target (a day of decay later).
    expect(posted.find((m) => m.type === 'shell:load')).toMatchObject({
      session: { worldSeed: 77 },
    });
    const onLoad = attributeMessages();
    expect(onLoad).toHaveLength(1);
    expect(onLoad[0]!.immediate).toBeUndefined();
    const today = deriveEnvironmentAttributes(meals, NOW, null);
    for (const [key, value] of Object.entries(today)) {
      expect(onLoad[0]!.attributes[key as keyof typeof today]).toBeCloseTo(value, 4);
    }

    // Reset starts a new game instance: the meal history is cleared with the world.
    posted.length = 0;
    await act(async () => {
      await ctrl().resetWorld();
    });
    expect(ctrl().meals).toEqual([]);
    expect(ctrl().legacyBaseline).toBeNull();
    expect(posted.map((m) => m.type)).toEqual(['shell:mode', 'shell:reset', 'shell:setAttributes']);
    expect(attributeMessages()[0]).toMatchObject({
      immediate: true,
      attributes: NEUTRAL_ATTRIBUTES,
    });
    await flushAutosaveQueue();
    const saved = await loadShellSave();
    expect(saved?.meals).toEqual([]);
    expect(saved?.legacyBaseline).toBeNull();
    expect(saved?.session).toBeNull();
    await harness.unmount();
  });
});
