// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AttributeVector } from '../attributes/types';
import type { InsightCallout, InsightsSnapshot } from '../bridge/messages';
import { countUnreadEvents } from '../events/eventLog';
import { describeMealEvent } from '../events/mealEvents';
import { computeMealImpacts, NEUTRAL_ATTRIBUTES } from '../meals/mealModel';
import type { MealDraft } from '../meals/types';
import {
  FaultInjectingAsyncStorage,
  MockAppStateController,
  mountMobileElement,
  type MountedMobileHarness,
} from '../__tests__/helpers/mobileTestHarness';
import {
  buildMockWebViewComponent,
  buildReactNativeMockModule,
  buildSvgMockModule,
  createMockWebViewControl,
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
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('react-native-svg', () => buildSvgMockModule());
vi.mock('react-native-webview', () => buildMockWebViewComponent(createMockWebViewControl()));

const { flushAutosaveQueue, loadShellSave, resetAutosaveStateForTests } = await import(
  '../persistence/autosave'
);
const { useGameController } = await import('./useGameController');

type Controller = ReturnType<typeof useGameController>;

const LAVA = 'Lava scars are spreading — pollution and extractive pressure are stressing habitat.';
const POLLUTION_UP = 'Pollution rose — flowers fade and lava scars can expand.';
const RECOVERY_UP = 'Recovery bias rose — plants and canopy are primed to rebound.';

function mealWith(attrs: Partial<AttributeVector>): MealDraft {
  return {
    source: 'manual',
    name: 'Test meal',
    foods: [],
    chips: [],
    match: 'picked',
    attrs: { ...NEUTRAL_ATTRIBUTES, ...attrs },
  };
}

function snapshot(simTime: number, callouts: InsightCallout[]): InsightsSnapshot {
  return {
    simTime,
    populations: [
      { speciesId: 'rabbit', count: 12 },
      { speciesId: 'wolf', count: 3 },
    ],
    landCover: {
      forestArea: 0.34,
      treeArea: 0.29,
      waterArea: 0.24,
      dirtArea: 0.08,
      lavaArea: 0.02,
      flowerArea: 0.14,
    },
    timeSeries: [],
    callouts,
  };
}

describe('game controller event log', () => {
  let harness: MountedMobileHarness | null = null;
  let ctrl: Controller;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  async function mountController(): Promise<void> {
    const bridgeRef = { current: { post: () => undefined } };
    function Probe() {
      ctrl = useGameController({ bridgeRef: bridgeRef as never });
      return null;
    }
    harness = await mountMobileElement(React.createElement(Probe));
    await act(async () => {
      await Promise.resolve();
    });
  }

  async function enterPlay(): Promise<void> {
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:ready' });
      ctrl.startPlay();
      ctrl.finishTour();
    });
    expect(ctrl.phase).toBe('play');
  }

  async function emitInsights(simTime: number, callouts: InsightCallout[]): Promise<void> {
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:insights', snapshot: snapshot(simTime, callouts) });
    });
  }

  beforeEach(() => {
    storage.reset();
    appState.reset();
    resetAutosaveStateForTests();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 6, 9, 0, 0));
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await harness?.unmount();
    harness = null;
    await flushAutosaveQueue();
    vi.useRealTimers();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('logs each world callout once, however often snapshots repeat it', async () => {
    await mountController();
    await enterPlay();

    const lava = { id: 'lava-352', at: 352, text: LAVA };
    const hypoxia = { id: 'hypoxia-364', at: 364, text: 'Pond dissolved oxygen dropped.' };
    await emitInsights(352, [lava]);
    await emitInsights(353, [lava]);
    await emitInsights(364, [lava, hypoxia]);
    await emitInsights(365, [lava, hypoxia]);

    expect(ctrl.eventLog.events.map((e) => [e.category, e.text, e.count])).toEqual([
      ['land', LAVA, 1],
      ['water', 'Pond dissolved oxygen dropped.', 1],
    ]);
    expect(ctrl.eventLog.events[0]!.at).toBe(new Date(2026, 11, 6, 9, 0, 0).getTime());
    expect(countUnreadEvents(ctrl.eventLog)).toBe(2);
  });

  it('folds a condition the world keeps reporting into one entry', async () => {
    await mountController();
    await enterPlay();

    const callouts: InsightCallout[] = [];
    for (let i = 0; i < 8; i += 1) {
      const simTime = 352 + i * 12;
      callouts.push({ id: `lava-${simTime}`, at: simTime, text: LAVA });
      vi.setSystemTime(new Date(2026, 11, 6, 9, 0, i * 12));
      await emitInsights(simTime, [...callouts]);
    }

    expect(ctrl.eventLog.events).toHaveLength(1);
    expect(ctrl.eventLog.events[0]).toMatchObject({
      category: 'land',
      count: 8,
      firstAt: new Date(2026, 11, 6, 9, 0, 0).getTime(),
      at: new Date(2026, 11, 6, 9, 0, 84).getTime(),
    });
  });

  it('never logs callouts from the title-screen preview, before or after play starts', async () => {
    await mountController();
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:ready' });
    });
    expect(ctrl.phase).toBe('title');

    const previewCallout = { id: 'prey-40', at: 40, text: 'Herbivores are booming.' };
    await emitInsights(40, [previewCallout]);
    expect(ctrl.eventLog.events).toEqual([]);

    await enterPlay();
    await emitInsights(41, [previewCallout]);
    expect(ctrl.eventLog.events).toEqual([]);

    await emitInsights(60, [previewCallout, { id: 'lava-60', at: 60, text: LAVA }]);
    expect(ctrl.eventLog.events.map((e) => e.text)).toEqual([LAVA]);
  });

  it('logs what a health sync caused, without doubling the world’s copy', async () => {
    await mountController();
    await enterPlay();
    await emitInsights(100, []);

    await act(async () => {
      ctrl.applyHealthBoost({ ...NEUTRAL_ATTRIBUTES, recovery: 1 });
    });
    expect(ctrl.eventLog.events.map((e) => [e.category, e.text])).toEqual([
      ['health', RECOVERY_UP],
    ]);

    // The world describes the same swing a moment later.
    vi.setSystemTime(new Date(2026, 11, 6, 9, 0, 1));
    await emitInsights(101, [{ id: 'recovery-1010', at: 101, text: RECOVERY_UP }]);
    expect(ctrl.eventLog.events).toHaveLength(1);
    expect(ctrl.eventLog.events[0]!.count).toBe(1);

    // A standing condition the world reported a second ago holds the callout rate
    // limit shut. The next health sync's effect must still reach the history.
    vi.setSystemTime(new Date(2026, 11, 6, 9, 30, 0));
    await emitInsights(1900, [
      { id: 'recovery-1010', at: 101, text: RECOVERY_UP },
      { id: 'hypoxia-1899', at: 1899, text: 'Pond dissolved oxygen dropped.' },
    ]);
    await act(async () => {
      ctrl.applyHealthBoost({ ...NEUTRAL_ATTRIBUTES, recovery: 1 });
    });
    expect(ctrl.eventLog.events.map((e) => [e.category, e.text])).toEqual([
      ['health', RECOVERY_UP],
      ['water', 'Pond dissolved oxygen dropped.'],
      ['health', RECOVERY_UP],
    ]);
    expect(countUnreadEvents(ctrl.eventLog)).toBe(3);
  });

  it('adds one Meal effect row for every logged meal, however small its effect', async () => {
    await mountController();
    await enterPlay();
    await emitInsights(100, []);

    await act(async () => {
      ctrl.logMeal(mealWith({ pollution: 1 }));
    });
    vi.setSystemTime(new Date(2026, 11, 6, 9, 0, 30));
    await act(async () => {
      // Identical meals a moment apart are still two meals, so two rows.
      ctrl.logMeal(mealWith({ pollution: 1 }));
      ctrl.logMeal({ ...mealWith({}), name: 'Plain rice', source: 'photo' });
    });

    const rows = ctrl.eventLog.events;
    expect(rows.map((e) => e.category)).toEqual(['meal', 'meal', 'meal']);
    expect(rows.map((e) => e.count)).toEqual([1, 1, 1]);
    expect(rows.map((e) => e.ref)).toEqual(ctrl.meals.map((m) => `meal:${m.id}`));
    expect(rows[0]!.text).toMatch(/^Test meal \(manual entry\): Carbon \/ Lava \+\d+\.$/);
    expect(rows[1]!.text).toMatch(/^Test meal \(manual entry\): Carbon \/ Lava \+\d+\.$/);
    expect(rows[2]!.text).toMatch(/^Plain rice \(photo scan\): Carbon \/ Lava −\d+\.$/);
    expect(rows[0]!.at).toBe(ctrl.meals[0]!.at);
    expect(countUnreadEvents(ctrl.eventLog)).toBe(3);

    // The row says what the Meals sheet says for that meal.
    const impacts = computeMealImpacts(ctrl.meals, ctrl.legacyBaseline);
    for (const meal of ctrl.meals) {
      const row = rows.find((e) => e.ref === `meal:${meal.id}`)!;
      expect(row.text).toBe(describeMealEvent(meal, impacts.get(meal.id)!.badges));
    }

    await flushAutosaveQueue();
    expect((await loadShellSave())?.eventLog.events.map((e) => e.ref)).toEqual(
      rows.map((e) => e.ref),
    );
  });

  it('logs a meal with no measurable effect as such', async () => {
    await mountController();
    await enterPlay();
    await act(async () => {
      ctrl.logMeal({ ...mealWith({}), name: 'Mystery stew', match: 'neutral' });
    });
    expect(ctrl.eventLog.events.map((e) => e.text)).toEqual([
      'Mystery stew (manual entry): no noticeable change to your world.',
    ]);
  });

  it('drops the row of a removed meal and rewords the rows it leaves behind', async () => {
    await mountController();
    await enterPlay();
    await act(async () => {
      ctrl.logMeal({ ...mealWith({ pollution: 1 }), name: 'Smoky grill' });
    });
    vi.setSystemTime(new Date(2026, 11, 6, 9, 1, 0));
    await act(async () => {
      ctrl.logMeal({ ...mealWith({ pollution: 0 }), name: 'Garden salad' });
    });
    const [grill, salad] = ctrl.meals;
    const saladBefore = ctrl.eventLog.events[1]!.text;
    await act(async () => {
      ctrl.setSheet('events');
      ctrl.setSheet(null);
    });

    await act(async () => {
      expect(ctrl.removeMeal(grill!.id)).toBe(true);
    });

    expect(ctrl.eventLog.events.map((e) => e.ref)).toEqual([`meal:${salad!.id}`]);
    // The salad is now measured against a world without the grill.
    const saladAfter = ctrl.eventLog.events[0]!.text;
    expect(saladAfter).not.toBe(saladBefore);
    expect(saladAfter).toBe(
      describeMealEvent(salad!, computeMealImpacts(ctrl.meals, null).get(salad!.id)!.badges),
    );
    // Rewording a row the player has read does not light the bell again.
    expect(countUnreadEvents(ctrl.eventLog)).toBe(0);
    expect(ctrl.eventLog.events.some((e) => e.text.includes('Smoky grill'))).toBe(false);
  });

  it('rewrites the row of a corrected meal in place', async () => {
    await mountController();
    await enterPlay();
    await act(async () => {
      ctrl.logMeal({ ...mealWith({}), name: 'Mystery stew', match: 'neutral' });
    });
    vi.setSystemTime(new Date(2026, 11, 6, 9, 2, 0));
    await emitInsights(120, [{ id: 'lava-120', at: 120, text: LAVA }]);
    const before = ctrl.eventLog.events[0]!;
    await act(async () => {
      ctrl.setSheet('events');
      ctrl.setSheet(null);
    });

    await act(async () => {
      expect(ctrl.correctMeal(ctrl.meals[0]!.id, ['beef'])).toBe(true);
    });

    const after = ctrl.eventLog.events[0]!;
    expect(ctrl.eventLog.events.map((e) => e.category)).toEqual(['meal', 'land']);
    expect(after).toMatchObject({ id: before.id, at: before.at, seq: before.seq, ref: before.ref });
    expect(after.text).not.toContain('no noticeable change');
    expect(after.text).toBe(
      describeMealEvent(
        ctrl.meals[0]!,
        computeMealImpacts(ctrl.meals, null).get(ctrl.meals[0]!.id)!.badges,
      ),
    );
    expect(countUnreadEvents(ctrl.eventLog)).toBe(0);
  });

  it('leaves standing conditions to the world instead of filing them under a meal', async () => {
    await mountController();
    await enterPlay();
    const lavaWorld = snapshot(100, []);
    lavaWorld.landCover.lavaArea = 0.4;
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:insights', snapshot: lavaWorld });
    });

    // The shell's own callout for a small meal falls back to a lava note. That is
    // the world's to report, once, under its own category.
    await act(async () => {
      ctrl.logMeal(mealWith({ pollution: NEUTRAL_ATTRIBUTES.pollution + 0.05 }));
    });
    expect(ctrl.eventLog.events.map((e) => e.category)).toEqual(['meal']);

    lavaWorld.callouts = [{ id: 'lava-101', at: 101, text: LAVA }];
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:insights', snapshot: { ...lavaWorld, simTime: 101 } });
    });
    expect(ctrl.eventLog.events.map((e) => [e.category, e.count])).toEqual([
      ['meal', 1],
      ['land', 1],
    ]);
  });

  it('keeps an error logged before the save finished loading', async () => {
    const stored = (await import('../persistence/autosave')).createEmptyShellSave();
    stored.onboardingComplete = true;
    stored.eventLog = {
      version: 1,
      seq: 1,
      readSeq: 1,
      events: [
        {
          id: 'evt-1',
          category: 'meal',
          text: POLLUTION_UP,
          at: new Date(2026, 11, 5, 20, 0, 0).getTime(),
          firstAt: new Date(2026, 11, 5, 20, 0, 0).getTime(),
          count: 1,
          seq: 1,
        },
      ],
    };
    storage.data.set('ecobite:single-autosave', JSON.stringify(stored));
    storage.readDelayMs = 20;

    const bridgeRef = { current: { post: () => undefined } };
    function Probe() {
      ctrl = useGameController({ bridgeRef: bridgeRef as never });
      return null;
    }
    harness = await mountMobileElement(React.createElement(Probe));
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:error', message: 'Missing #app root' });
    });
    expect(ctrl.phase).toBe('loading');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });

    expect(ctrl.phase).toBe('title');
    expect(ctrl.eventLog.events.map((e) => [e.category, e.text])).toEqual([
      ['meal', POLLUTION_UP],
      ['system', 'World view error: Missing #app root'],
    ]);
    expect(new Set(ctrl.eventLog.events.map((e) => e.id)).size).toBe(2);
    expect(countUnreadEvents(ctrl.eventLog)).toBe(1);
  });

  it('logs a world error as an app event; the toast and banner state are gone', async () => {
    await mountController();
    await enterPlay();
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:error', message: 'Missing #app root' });
    });

    expect(ctrl.eventLog.events.map((e) => [e.category, e.text])).toEqual([
      ['system', 'World view error: Missing #app root'],
    ]);
    expect(ctrl).not.toHaveProperty('bootError');
    expect(ctrl).not.toHaveProperty('activeCalloutToast');
    expect(ctrl).not.toHaveProperty('dismissCalloutToast');
  });

  it('marks events read when the history opens and keeps them read while it stays open', async () => {
    await mountController();
    await enterPlay();
    await emitInsights(352, [{ id: 'lava-352', at: 352, text: LAVA }]);
    expect(countUnreadEvents(ctrl.eventLog)).toBe(1);

    await act(async () => {
      ctrl.setSheet('events');
    });
    expect(ctrl.sheet).toBe('events');
    expect(countUnreadEvents(ctrl.eventLog)).toBe(0);
    // The row that was unread at open time can still be flagged in the sheet.
    expect(ctrl.eventLog.events[0]!.seq).toBeGreaterThan(ctrl.eventsNewSinceSeq);

    await emitInsights(400, [
      { id: 'lava-352', at: 352, text: LAVA },
      { id: 'recovery-4000', at: 400, text: RECOVERY_UP },
    ]);
    // An event that arrives while the history is on screen is read, and still flagged new.
    expect(countUnreadEvents(ctrl.eventLog)).toBe(0);
    expect(ctrl.eventLog.events.every((e) => e.seq > ctrl.eventsNewSinceSeq)).toBe(true);

    await act(async () => {
      ctrl.setSheet(null);
    });
    expect(countUnreadEvents(ctrl.eventLog)).toBe(0);

    await flushAutosaveQueue();
    const saved = await loadShellSave();
    expect(saved?.eventLog.events.map((e) => e.text)).toEqual([LAVA, RECOVERY_UP]);
    expect(saved?.eventLog.readSeq).toBe(saved?.eventLog.seq);
  });

  it('keeps the log across an app restart', async () => {
    await mountController();
    await enterPlay();
    await emitInsights(352, [{ id: 'lava-352', at: 352, text: LAVA }]);
    await act(async () => {
      ctrl.setSheet('events');
      ctrl.setSheet(null);
    });
    await emitInsights(400, [
      { id: 'lava-352', at: 352, text: LAVA },
      { id: 'recovery-4000', at: 400, text: RECOVERY_UP },
    ]);
    await act(async () => {
      appState.emit('background');
    });
    await flushAutosaveQueue();
    const before = ctrl.eventLog;
    await harness!.unmount();
    harness = null;

    resetAutosaveStateForTests();
    vi.setSystemTime(new Date(2026, 11, 7, 8, 0, 0));
    await mountController();
    expect(ctrl.eventLog).toEqual(before);
    expect(countUnreadEvents(ctrl.eventLog)).toBe(1);

    // A fresh world process repeats nothing, and new events carry on the same log.
    await enterPlay();
    await emitInsights(86_800, [{ id: 'catchup-86800', at: 86_800, text: 'Ecosystem evolved while you were away.' }]);
    expect(ctrl.eventLog.events.map((e) => e.category)).toEqual(['land', 'ecology', 'time']);
    expect(new Set(ctrl.eventLog.events.map((e) => e.id)).size).toBe(3);
  });

  it('clears the log on a game reset, in memory and on disk', async () => {
    await mountController();
    await enterPlay();
    const lava = { id: 'lava-352', at: 352, text: LAVA };
    await emitInsights(352, [lava]);
    await act(async () => {
      ctrl.setSheet('events');
    });
    await flushAutosaveQueue();
    expect((await loadShellSave())?.eventLog.events).toHaveLength(1);

    await act(async () => {
      await ctrl.resetWorld();
    });
    expect(ctrl.eventLog.events).toEqual([]);
    expect(ctrl.eventLog.seq).toBe(0);
    expect(ctrl.eventsNewSinceSeq).toBe(0);
    expect(ctrl.sheet).toBeNull();
    await flushAutosaveQueue();
    expect((await loadShellSave())?.eventLog).toEqual({
      version: 1,
      events: [],
      seq: 0,
      readSeq: 0,
    });

    // A snapshot the old world sent just before the reset must not refill the log.
    await emitInsights(353, [lava]);
    expect(ctrl.eventLog.events).toEqual([]);
  });

  it('keeps what the fresh world reports while a reset is still clearing the save', async () => {
    await mountController();
    await enterPlay();
    await emitInsights(352, [{ id: 'lava-352', at: 352, text: LAVA }]);

    const fresh = { id: 'hypoxia-0', at: 0, text: 'Pond dissolved oxygen dropped.' };
    await act(async () => {
      const resetting = ctrl.resetWorld();
      ctrl.onWorldMessage({ type: 'world:insights', snapshot: snapshot(0, [fresh]) });
      await resetting;
    });
    expect(ctrl.eventLog.events.map((e) => e.text)).toEqual([fresh.text]);

    await flushAutosaveQueue();
    expect((await loadShellSave())?.eventLog.events.map((e) => e.text)).toEqual([fresh.text]);

    await emitInsights(30, [fresh, { id: 'recovery-300', at: 30, text: RECOVERY_UP }]);
    expect(ctrl.eventLog.events.map((e) => e.text)).toEqual([fresh.text, RECOVERY_UP]);
  });

  it('exposes clearEventLog for a shared reset path', async () => {
    await mountController();
    await enterPlay();
    await emitInsights(352, [{ id: 'lava-352', at: 352, text: LAVA }]);
    expect(ctrl.eventLog.events).toHaveLength(1);

    await act(async () => {
      ctrl.clearEventLog();
    });
    expect(ctrl.eventLog.events).toEqual([]);
    expect(countUnreadEvents(ctrl.eventLog)).toBe(0);
  });
});
