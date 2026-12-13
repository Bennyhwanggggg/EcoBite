// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dietToAttributes } from '../attributes/diet';
import { DIET_PRESETS } from '../attributes/types';
import type { InsightsSnapshot } from '../bridge/messages';
import { countUnreadEvents, type EventLog } from '../events/eventLog';
import { createMealRecord, NEUTRAL_ATTRIBUTES } from '../meals/mealModel';
import type { MealDraft, MealRecord } from '../meals/types';
import { RANKS } from '../progression/catalog';
import { rankIndex, totalRings } from '../progression/progressionModel';
import type { ProgressionState } from '../progression/types';
import {
  FaultInjectingAsyncStorage,
  MockAppStateController,
  mountMobileElement,
  withRerunnableEffects,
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

const { createEmptyShellSave, flushAutosaveQueue, loadShellSave, resetAutosaveStateForTests, SAVE_KEY } =
  await import('../persistence/autosave');
const { flushProgressionStore, PROGRESSION_KEY, resetProgressionStoreForTests } = await import(
  '../persistence/progressionStore'
);
const { useGameController } = await import('./useGameController');

type Controller = ReturnType<typeof useGameController>;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Wednesday 9 Dec 2026, 9am local. */
const NOW = new Date(2026, 11, 9, 9, 0, 0).getTime();
const FRIENDLY = dietToAttributes(DIET_PRESETS['plant-forward'].shares);

function draft(over: Partial<MealDraft> = {}): MealDraft {
  return {
    source: 'manual',
    name: 'Test meal',
    foods: [],
    chips: [],
    match: 'picked',
    attrs: { ...NEUTRAL_ATTRIBUTES },
    ...over,
  };
}

function snapshot(over: { wildlife?: number; forest?: number; simTime?: number } = {}): InsightsSnapshot {
  const wildlife = over.wildlife ?? 120;
  return {
    simTime: over.simTime ?? 3 * 86_400 + 60,
    populations: [
      { speciesId: 'rabbit', count: wildlife - 20 },
      { speciesId: 'wolf', count: 8 },
      { speciesId: 'bird', count: 12 },
      { speciesId: 'trees', count: 95 },
    ],
    landCover: {
      forestArea: over.forest ?? 0.21,
      treeArea: 0.2,
      waterArea: 0.24,
      dirtArea: 0.08,
      lavaArea: 0.02,
      flowerArea: 0.14,
    },
    timeSeries: [],
    callouts: [],
  };
}

function journalRows(log: EventLog) {
  return log.events.filter((e) => e.category === 'journal');
}

function storedJournal(): ProgressionState | null {
  const raw = storage.data.get(PROGRESSION_KEY);
  return raw ? (JSON.parse(raw) as ProgressionState) : null;
}

describe('game controller journal', () => {
  let harness: MountedMobileHarness | null = null;
  let ctrl: Controller;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let rerunEffects: () => Promise<void> = async () => undefined;

  async function mountController(): Promise<void> {
    const bridgeRef = { current: { post: () => undefined } };
    function Probe() {
      ctrl = useGameController({ bridgeRef: bridgeRef as never });
      return null;
    }
    const screen = withRerunnableEffects(React.createElement(Probe));
    rerunEffects = screen.rerunEffects;
    harness = await mountMobileElement(screen.element);
    await act(async () => {
      await Promise.resolve();
    });
    expect(ctrl.phase).toBe('title');
  }

  async function relaunch(): Promise<void> {
    await settle();
    await harness?.unmount();
    harness = null;
    resetAutosaveStateForTests();
    resetProgressionStoreForTests();
    await mountController();
  }

  async function enterPlay(): Promise<void> {
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:ready' });
      ctrl.startPlay();
      ctrl.finishTour();
    });
    expect(ctrl.phase).toBe('play');
  }

  async function see(world: InsightsSnapshot): Promise<void> {
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:insights', snapshot: world });
    });
  }

  async function log(over: Partial<MealDraft> = {}): Promise<MealRecord> {
    let record: MealRecord | null = null;
    await act(async () => {
      record = ctrl.logMeal(draft(over));
    });
    return record!;
  }

  async function settle(): Promise<void> {
    await act(async () => {
      await flushProgressionStore();
      await flushAutosaveQueue();
    });
  }

  /** A save from before the Journal: meals over the last days and a world a fortnight old. */
  function storeSaveWithHistory(mealDaysAgo: readonly number[]): MealRecord[] {
    const stored = createEmptyShellSave(NOW);
    stored.onboardingComplete = true;
    stored.environment = { seed: stored.environment.seed, createdAt: NOW - 14 * DAY };
    stored.meals = mealDaysAgo.map((days, index) =>
      createMealRecord(
        draft({ name: `Meal ${index}`, foods: [`food_${index % 5}`], attrs: FRIENDLY }),
        NOW - days * DAY - HOUR,
      ),
    );
    storage.data.set(SAVE_KEY, JSON.stringify(stored));
    return stored.meals;
  }

  beforeEach(() => {
    storage.reset();
    appState.reset();
    resetAutosaveStateForTests();
    resetProgressionStoreForTests();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await harness?.unmount();
    harness = null;
    await flushProgressionStore();
    await flushAutosaveQueue();
    vi.useRealTimers();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('starts a new player as a Visitor with nothing behind the bell', async () => {
    await mountController();
    expect(totalRings(ctrl.progression)).toBe(0);
    expect(RANKS[rankIndex(ctrl.progression)]!.name).toBe('Visitor');
    expect(ctrl.eventLog.events).toEqual([]);
    expect(ctrl.journalNotice).toBeNull();
    await settle();
    // The journal is written under its own key from the first launch.
    expect(storedJournal()?.version).toBe(1);
    expect(storedJournal()?.milestones).toEqual({});
  });

  it('rewards the first meal at once: two rings, a rank, one row behind the bell and a note in Meals', async () => {
    await mountController();
    await enterPlay();
    const meal = await log({ name: 'Garden salad', attrs: FRIENDLY });

    expect(totalRings(ctrl.progression)).toBe(2);
    expect(RANKS[rankIndex(ctrl.progression)]!.name).toBe('Seed Sower');
    expect(ctrl.progression.milestones['first-meal']).toEqual({ at: meal.at });

    // The meal's own row first, then one Journal row for everything it earned.
    expect(ctrl.eventLog.events.map((e) => e.category)).toEqual(['meal', 'journal']);
    expect(journalRows(ctrl.eventLog)[0]).toMatchObject({
      ref: 'journal:milestone:first-meal',
      text:
        'Milestone: First meal. +2 rings. You are now a Seed Sower. ' +
        'New in your Journal: Wildflower patch and Stone cairn.',
    });
    expect(countUnreadEvents(ctrl.eventLog)).toBe(2);
    expect(ctrl.journalNotice).toEqual({
      title: 'You are now a Seed Sower',
      body: 'Milestone: First meal. +2 rings. New in your Journal: Wildflower patch and Stone cairn.',
    });

    // Both rows are in the save the meal wrote, and the journal is on disk under its own key.
    await settle();
    expect((await loadShellSave())?.eventLog.events.map((e) => e.category)).toEqual(['meal', 'journal']);
    expect(storedJournal()?.milestones['first-meal']).toEqual({ at: meal.at });
    expect(JSON.parse(storage.data.get(SAVE_KEY)!).progression).toBeUndefined();

    // A second meal earns nothing new: no Journal row, and the note about the first is gone.
    vi.setSystemTime(new Date(NOW + 60_000));
    await log({ name: 'Rice bowl' });
    expect(journalRows(ctrl.eventLog)).toHaveLength(1);
    expect(ctrl.journalNotice).toBeNull();
  });

  it('shows the note in the Meals sheet only, and clears it when the player leaves', async () => {
    await mountController();
    await enterPlay();
    await act(async () => {
      ctrl.setSheet('meal-entry');
    });
    await log();
    await act(async () => {
      ctrl.setSheet('meals');
    });
    expect(ctrl.journalNotice?.title).toBe('You are now a Seed Sower');
    await act(async () => {
      ctrl.setSheet(null);
    });
    expect(ctrl.journalNotice).toBeNull();
  });

  it('credits an existing player for their history once, in one row, with nothing flagged as new', async () => {
    const meals = storeSaveWithHistory([9, 8, 7, 6, 4, 3, 2, 2, 1, 1, 0]);
    await mountController();

    expect(ctrl.progression.lifetime.meals).toBe(meals.length);
    expect(ctrl.progression.lifetime.steadyWeeks).toBeGreaterThanOrEqual(1);
    expect(Object.keys(ctrl.progression.milestones)).toEqual(
      expect.arrayContaining(['first-meal', 'meals-10', 'steady-1', 'world-7', 'friendly-10']),
    );
    expect(Object.values(ctrl.progression.milestones).every((m) => m.credited === true)).toBe(true);
    expect(ctrl.progression.unseen).toEqual([]);
    const rings = totalRings(ctrl.progression);
    expect(rings).toBeGreaterThanOrEqual(8);

    const rows = journalRows(ctrl.eventLog);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.ref).toBe('journal:credit');
    expect(rows[0]!.text).toMatch(
      new RegExp(
        `^Your journal starts with what you have already done: ${meals.length} meals, \\d+ steady weeks? and a 14-day-old world\\. ` +
          `That is \\d+ milestones and ${rings} rings, so you begin as an? [A-Z][a-z]+ [A-Z][a-z]+\\.$`,
      ),
    );
    expect(countUnreadEvents(ctrl.eventLog)).toBe(1);
    expect(ctrl.journalNotice).toBeNull();

    // The next launch reads the journal it wrote: no second credit, no second row.
    await enterPlay();
    const before = ctrl.progression;
    await relaunch();
    expect(journalRows(ctrl.eventLog)).toHaveLength(1);
    expect(totalRings(ctrl.progression)).toBe(rings);
    expect(ctrl.progression.milestones).toEqual(before.milestones);
  });

  it('keeps the journal in memory when the save is read again in one session', async () => {
    storeSaveWithHistory([2, 1, 0]);
    await mountController();
    await enterPlay();
    await log();
    const before = ctrl.progression;
    const rows = journalRows(ctrl.eventLog).length;
    const reads = storage.getItemCallsFor(PROGRESSION_KEY);

    await rerunEffects();
    expect(ctrl.progression).toBe(before);
    expect(journalRows(ctrl.eventLog)).toHaveLength(rows);
    expect(storage.getItemCallsFor(PROGRESSION_KEY)).toBe(reads);
  });

  it('rebuilds a journal that cannot be used from the save, says so, and never blocks the game', async () => {
    const meals = storeSaveWithHistory([3, 2, 1, 0]);
    storage.data.set(PROGRESSION_KEY, '{"version":1,"lifetime":"gone"');
    await mountController();

    expect(ctrl.fatalError).toBeNull();
    expect(ctrl.progression.lifetime.meals).toBe(meals.length);
    expect(journalRows(ctrl.eventLog).map((e) => e.ref)).toEqual(['journal:rebuilt', 'journal:credit']);
    await settle();
    expect(storedJournal()?.lifetime.meals).toBe(meals.length);
  });

  it('leaves a journal the device could not read alone for the session', async () => {
    storeSaveWithHistory([1, 0]);
    const kept = '{"kept":"as it was"}';
    storage.data.set(PROGRESSION_KEY, kept);
    const realGet = storage.getItem;
    storage.getItem = async (key: string) => {
      if (key === PROGRESSION_KEY) throw new Error('EIO: journal read failed');
      return realGet(key);
    };
    try {
      await mountController();
      expect(ctrl.fatalError).toBeNull();
      // The player still has a journal to play with, built from their history.
      expect(ctrl.progression.lifetime.meals).toBe(2);
      await enterPlay();
      await log();
      expect(ctrl.progression.lifetime.meals).toBe(3);
      await settle();
      // What is on disk was not written over by a journal built without it.
      expect(storage.data.get(PROGRESSION_KEY)).toBe(kept);
    } finally {
      storage.getItem = realGet;
    }
  });

  it('counts the world only in play, and its condition only once a meal has been logged', async () => {
    await mountController();
    // The title screen shows a preview of the world. It is not a visit.
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:ready' });
    });
    await see(snapshot({ wildlife: 140 }));
    expect(ctrl.progression.lifetime.visitDays).toBe(0);
    expect(ctrl.progression.worldRecord.species).toEqual({});

    await enterPlay();
    await see(snapshot({ wildlife: 140, forest: 0.3 }));
    expect(ctrl.progression.lifetime.visitDays).toBe(1);
    expect(Object.keys(ctrl.progression.worldRecord.species).sort()).toEqual(['bird', 'rabbit', 'wolf']);
    expect(ctrl.progression.worldRecord.worldDay).toBe(3);
    // A world nobody has fed yet earns nothing for being lively.
    expect(ctrl.progression.milestones).toEqual({});
    expect(ctrl.eventLog.events).toEqual([]);

    await log();
    vi.setSystemTime(new Date(NOW + 2000));
    await see(snapshot({ wildlife: 140, forest: 0.3, simTime: 3 * 86_400 + 62 }));
    expect(Object.keys(ctrl.progression.milestones).sort()).toEqual([
      'first-meal',
      'lively',
      'teeming',
    ]);
    const rows = journalRows(ctrl.eventLog);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.text).toBe('2 milestones: Lively world and Teeming world. +3 rings.');

    // The world keeps reporting. Nothing more is earned, written or logged.
    const state = ctrl.progression;
    await settle();
    const writes = storage.setItemCalls;
    for (let i = 0; i < 20; i += 1) {
      await see(snapshot({ wildlife: 139 + (i % 3), forest: 0.3, simTime: 3 * 86_400 + 63 + i }));
    }
    await flushProgressionStore();
    expect(ctrl.progression).toBe(state);
    expect(journalRows(ctrl.eventLog)).toHaveLength(2);
    expect(storage.getItemCallsFor(PROGRESSION_KEY)).toBe(1);
    expect(storage.data.get(PROGRESSION_KEY)).toBe(JSON.stringify(state));
    // The world's own autosave may write the save; the journal key is not rewritten.
    expect(storage.setItemCalls - writes).toBeLessThanOrEqual(1);
  });

  it('marks what was earned as seen when the Journal opens, and still flags it there', async () => {
    await mountController();
    await enterPlay();
    await log();
    expect(ctrl.progression.unseen).toEqual(['first-meal', 'rank:1']);

    await act(async () => {
      ctrl.setSheet('journal');
    });
    expect(ctrl.progression.unseen).toEqual([]);
    expect(ctrl.journalNewIds).toEqual(['first-meal', 'rank:1']);
    // Moving between the Journal's own sheets keeps the flags.
    await act(async () => {
      ctrl.setSheet('milestones');
    });
    expect(ctrl.journalNewIds).toEqual(['first-meal', 'rank:1']);
    await settle();
    expect(storedJournal()?.unseen).toEqual([]);

    // Next time there is nothing new.
    await act(async () => {
      ctrl.setSheet(null);
      ctrl.setSheet('journal');
    });
    expect(ctrl.journalNewIds).toEqual([]);
  });

  it('keeps what a removed meal earned and takes the meal back out of the counts', async () => {
    await mountController();
    await enterPlay();
    const meal = await log();
    expect(ctrl.progression.lifetime.meals).toBe(1);
    await act(async () => {
      expect(ctrl.removeMeal(meal.id)).toBe(true);
    });
    expect(ctrl.progression.lifetime.meals).toBe(0);
    expect(ctrl.progression.milestones['first-meal']).toBeTruthy();
    expect(totalRings(ctrl.progression)).toBe(2);
    // The Journal's row stays: the milestone was earned.
    expect(journalRows(ctrl.eventLog)).toHaveLength(1);
  });

  it('counts a corrected meal as what it now is', async () => {
    await mountController();
    await enterPlay();
    const meal = await log({ name: 'Mystery stew', match: 'neutral' });
    expect(ctrl.progression.lifetime.friendlyMeals).toBe(0);
    await act(async () => {
      expect(ctrl.correctMeal(meal.id, ['greek_salad'])).toBe(true);
    });
    expect(ctrl.progression.lifetime.friendlyMeals).toBe(1);
    expect(ctrl.progression.lifetime.foods).toEqual(['greek_salad']);
    expect(ctrl.progression.lifetime.meals).toBe(1);
  });

  it('opens a new week when the player comes back on Monday, and welcomes them after a long break', async () => {
    await mountController();
    await enterPlay();
    for (const day of [0, 1, 2, 3]) {
      vi.setSystemTime(new Date(NOW + day * DAY));
      await log();
    }
    expect(ctrl.progression.week.done).toEqual(['steady-week']);
    const rings = totalRings(ctrl.progression);
    const rowsBefore = journalRows(ctrl.eventLog).length;

    // Monday of the next week, back from the background.
    vi.setSystemTime(new Date(2026, 11, 14, 8, 0, 0));
    await act(async () => {
      appState.emit('background');
      appState.emit('active');
    });
    expect(ctrl.progression.week.key).toBe('2026-12-14');
    expect(ctrl.progression.week.done).toEqual([]);
    expect(totalRings(ctrl.progression)).toBe(rings);
    const weekRow = journalRows(ctrl.eventLog)[rowsBefore]!;
    expect(weekRow.text).toBe('Last week you finished 1 of 3 goals. This week’s goals are in your Journal.');

    // Three weeks later. Nothing has been taken away, and the row says so.
    vi.setSystemTime(new Date(2027, 0, 6, 8, 0, 0));
    await act(async () => {
      appState.emit('background');
      appState.emit('active');
    });
    expect(totalRings(ctrl.progression)).toBe(rings);
    const rows = journalRows(ctrl.eventLog);
    expect(rows[rows.length - 1]!.text).toBe(
      'Welcome back. Your journal kept everything while you were away. This week’s goals are in your Journal.',
    );
    // A week with no goal finished closed without a row of its own.
    expect(rows).toHaveLength(rowsBefore + 2);

    // The first meal after the break earns the milestone.
    await log();
    expect(ctrl.progression.milestones['welcome-back']).toBeTruthy();
  });

  it('keeps everything earned through a world reset and starts the new world’s record', async () => {
    await mountController();
    await enterPlay();
    await log();
    await see(snapshot({ wildlife: 140 }));
    const rings = totalRings(ctrl.progression);
    const milestones = ctrl.progression.milestones;
    expect(rings).toBeGreaterThanOrEqual(5);
    const oldSeed = ctrl.progression.world.seed;

    await act(async () => {
      await ctrl.resetWorld();
    });
    expect(totalRings(ctrl.progression)).toBe(rings);
    expect(ctrl.progression.milestones).toEqual(milestones);
    expect(ctrl.progression.world.seed).not.toBe(oldSeed);
    expect(ctrl.progression.worldRecord).toMatchObject({ mealsLogged: false, livelyDays: 0, species: {} });
    expect(ctrl.progression.lifetime.meals).toBe(1);
    // The reset emptied the event history; the journal itself is untouched by that.
    expect(ctrl.eventLog.events).toEqual([]);
    expect(ctrl.journalNotice).toBeNull();
    await settle();
    expect(storedJournal()?.world.seed).toBe(ctrl.progression.world.seed);

    // After a relaunch the journal still belongs to the new world.
    await relaunch();
    expect(totalRings(ctrl.progression)).toBe(rings);
    expect(ctrl.progression.milestones).toEqual(milestones);
  });

  it('carries on when the journal cannot be written, and writes it once the disk allows', async () => {
    await mountController();
    await enterPlay();
    storage.mode = 'out_of_space_640';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await log();
    await settle();
    expect(totalRings(ctrl.progression)).toBe(2);
    expect(journalRows(ctrl.eventLog)).toHaveLength(1);
    expect(storedJournal()?.milestones ?? {}).toEqual({});

    storage.mode = 'healthy';
    vi.setSystemTime(new Date(NOW + 5 * 60_000));
    await log({ source: 'photo' });
    await settle();
    expect(Object.keys(storedJournal()!.milestones).sort()).toEqual(['both-ways', 'first-meal']);
    warn.mockRestore();
  });
});
