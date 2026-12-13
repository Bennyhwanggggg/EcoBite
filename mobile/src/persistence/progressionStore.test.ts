import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FaultInjectingAsyncStorage } from '../__tests__/helpers/mobileTestHarness';
import { NEUTRAL_ATTRIBUTES } from '../meals/mealModel';
import type { MealRecord } from '../meals/types';
import { createProgression, mealLogged, totalRings, worldObserved } from '../progression/progressionModel';
import type { ProgressionState } from '../progression/types';

const storage = new FaultInjectingAsyncStorage();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) => storage.setItem(key, value),
    removeItem: (key: string) => storage.removeItem(key),
  },
}));

const {
  flushProgressionStore,
  PROGRESSION_KEY,
  readProgression,
  resetProgressionStoreForTests,
  sanitizeProgression,
  saveProgression,
} = await import('./progressionStore');
const { SAVE_KEY } = await import('./autosave');

const NOW = new Date(2026, 11, 9, 10).getTime();
const DAY = 86_400_000;
const WORLD = { seed: 20261128, createdAt: NOW - 5 * DAY };

function meal(at: number): MealRecord {
  return {
    id: `meal-${at}`,
    at,
    source: 'manual',
    name: 'Test meal',
    foods: ['rice'],
    chips: [],
    match: 'picked',
    attrs: { ...NEUTRAL_ATTRIBUTES },
  };
}

/** A journal with a few days in it: meals, a finished goal, a seen world. */
function livedInJournal(): ProgressionState {
  let state = createProgression(WORLD, NOW - 2 * DAY);
  const history: MealRecord[] = [];
  for (const day of [2, 1, 0]) {
    const next = meal(NOW - day * DAY);
    history.push(next);
    state = mealLogged(state, next, { nowMs: next.at, meals: history, legacyBaseline: null }).state;
  }
  return worldObserved(
    state,
    { score: 92, wildlife: 124, forestPct: 21, pondStatus: 'Oxygenated', species: ['rabbit', 'fox'], worldDay: 5 },
    { nowMs: NOW, meals: history, legacyBaseline: null },
  ).state;
}

describe('journal storage', () => {
  beforeEach(() => {
    storage.reset();
    resetProgressionStoreForTests();
  });

  it('keeps the journal under its own key, apart from the game save', async () => {
    expect(PROGRESSION_KEY).toBe('ecobite:progression');
    expect(PROGRESSION_KEY).not.toBe(SAVE_KEY);
    const state = livedInJournal();
    expect(await saveProgression(state)).toBe(true);
    expect([...storage.data.keys()]).toEqual([PROGRESSION_KEY]);

    const read = await readProgression(WORLD, NOW);
    expect(read).toEqual({ status: 'loaded', state });
  });

  it('lets the newest journal win when writes overlap', async () => {
    storage.writeDelayMs = 5;
    const state = livedInJournal();
    const writes = [1, 2, 3, 4].map((n) => saveProgression({ ...state, weeklyRings: n }));
    await Promise.all(writes);
    await flushProgressionStore();
    expect(JSON.parse(storage.data.get(PROGRESSION_KEY)!).weeklyRings).toBe(4);
    expect(storage.setItemCalls).toBeLessThanOrEqual(2);
  });

  it('never throws when the disk is full, and writes the journal with its next change', async () => {
    const state = livedInJournal();
    storage.mode = 'out_of_space_640';
    await expect(saveProgression(state)).resolves.toBe(false);
    expect(storage.data.has(PROGRESSION_KEY)).toBe(false);

    storage.mode = 'healthy';
    await expect(saveProgression({ ...state, weeklyRings: 9 })).resolves.toBe(true);
    expect(JSON.parse(storage.data.get(PROGRESSION_KEY)!).weeklyRings).toBe(9);
    // The same journal that failed before is written when asked again.
    storage.data.clear();
    await expect(saveProgression(state)).resolves.toBe(true);
    expect(storage.data.has(PROGRESSION_KEY)).toBe(true);
  });

  it('says why a journal could not be opened', async () => {
    expect(await readProgression(WORLD, NOW)).toEqual({ status: 'empty' });

    for (const junk of ['not json', '[]', '{}', '{"version":99,"lifetime":{},"week":{},"milestones":{}}', 'null']) {
      storage.data.set(PROGRESSION_KEY, junk);
      expect(await readProgression(WORLD, NOW), junk).toEqual({ status: 'damaged' });
    }

    storage.mode = 'read_error';
    expect(await readProgression(WORLD, NOW)).toEqual({ status: 'storage' });
  });
});

describe('a journal read back from storage', () => {
  const state = livedInJournal();

  it('comes back as it was saved', () => {
    expect(sanitizeProgression(JSON.parse(JSON.stringify(state)), WORLD, NOW)).toEqual(state);
  });

  it('opens a journal saved before placement existed, with nothing placed', () => {
    const raw = JSON.parse(JSON.stringify(state));
    delete raw.lifetime.placed;
    delete raw.lifetime.fullGrown;
    delete raw.lifetime.visitorsSeen;
    const opened = sanitizeProgression(raw, WORLD, NOW)!;
    expect(opened.lifetime).toMatchObject({ placed: 0, fullGrown: false, visitorsSeen: false });
    expect(opened.milestones).toEqual(state.milestones);
    expect(totalRings(opened)).toBe(totalRings(state));
  });

  it('keeps what was placed and seen, and trusts only what it can read', () => {
    const raw = JSON.parse(JSON.stringify(state));
    raw.lifetime.placed = 4;
    raw.lifetime.fullGrown = true;
    raw.lifetime.visitorsSeen = 'yes';
    expect(sanitizeProgression(raw, WORLD, NOW)!.lifetime).toMatchObject({
      placed: 4,
      fullGrown: true,
      visitorsSeen: false,
    });
  });

  it('keeps what was earned and starts the world record again when the world is another one', () => {
    const other = { seed: 77, createdAt: NOW };
    const moved = sanitizeProgression(JSON.parse(JSON.stringify(state)), other, NOW)!;
    expect(moved.world).toEqual(other);
    expect(totalRings(moved)).toBe(totalRings(state));
    expect(moved.milestones).toEqual(state.milestones);
    expect(moved.lifetime).toEqual(state.lifetime);
    expect(moved.worldRecord).toMatchObject({ mealsLogged: false, livelyDays: 0, species: {} });
    expect(moved.week.livelyDays).toEqual([]);
    expect(moved.week.startBalance).toBeNull();
    expect(moved.week.done).toEqual(state.week.done);
  });

  it('clamps numbers, drops what it does not know, and never counts a ring twice', () => {
    const raw = JSON.parse(JSON.stringify(state));
    raw.lifetime.meals = -4;
    raw.lifetime.logDays = 'many';
    raw.lifetime.friendlyMeals = Number.MAX_VALUE;
    raw.lifetime.foods = ['rice', 'rice', 7, '', 'x'.repeat(500), 'tofu'];
    raw.lifetime.lastLogAt = NOW + 30 * DAY;
    raw.weeklyRings = 2.9;
    raw.milestones['no-such-milestone'] = { at: NOW };
    raw.milestones['first-meal'] = { at: 'yesterday', credited: 'yes' };
    raw.milestones['meals-10'] = 'earned';
    raw.week.done = ['steady-week', 'steady-week', 'not-a-goal'];
    raw.week.worldGoal = 'steady-week';
    raw.week.livelyDays = ['2026-12-08', '2026-12-08', '2026-11-01', 'tomorrow', '2026-12-13'];
    raw.worldRecord.species = {
      rabbit: { first: '2026-12-08', days: 3, last: '2026-12-09', spottedAt: NOW - 1000 },
      wolf: { first: '2026-12-09', days: -2, last: '2099-01-01' },
      ghost: { first: 'never', days: 1, last: '2026-12-09' },
      __proto__: { first: '2026-12-08', days: 1, last: '2026-12-08' },
    };
    raw.unseen = ['first-meal', 'first-meal', 3];

    const clean = sanitizeProgression(raw, WORLD, NOW)!;
    expect(clean.lifetime.meals).toBe(0);
    expect(clean.lifetime.logDays).toBe(0);
    expect(clean.lifetime.friendlyMeals).toBe(1_000_000);
    expect(clean.lifetime.foods).toEqual(['rice', 'tofu']);
    expect(clean.lifetime.lastLogAt).toBe(NOW);
    expect(clean.weeklyRings).toBe(2);
    // The unknown id and the one that was not a record are gone; the rest are kept.
    expect(Object.keys(clean.milestones).sort()).toEqual(['first-meal', 'lively']);
    expect(clean.milestones['first-meal']).toEqual({ at: NOW });
    expect(clean.week.done).toEqual(['steady-week']);
    expect(clean.week.worldGoal).not.toBe('steady-week');
    expect(clean.week.livelyDays).toEqual(['2026-12-08', '2026-12-13']);
    expect(clean.worldRecord.species).toEqual({
      rabbit: { first: '2026-12-08', days: 3, last: '2026-12-09', spottedAt: NOW - 1000 },
      wolf: { first: '2026-12-09', days: 1, last: '2026-12-09' },
    });
    expect(clean.unseen).toEqual(['first-meal']);
    expect(totalRings(clean)).toBe(2 + 2 + 1);
  });

  it('holds a week stamped in the future as this week, and keeps an older one to be closed', () => {
    const ahead = JSON.parse(JSON.stringify(state));
    ahead.week.key = '2027-03-01';
    expect(sanitizeProgression(ahead, WORLD, NOW)!.week.key).toBe('2026-12-07');

    const behind = JSON.parse(JSON.stringify(state));
    behind.week.key = '2026-11-16';
    expect(sanitizeProgression(behind, WORLD, NOW)!.week.key).toBe('2026-11-16');

    const notMonday = JSON.parse(JSON.stringify(state));
    notMonday.week.key = '2026-12-09';
    expect(sanitizeProgression(notMonday, WORLD, NOW)!.week.key).toBe('2026-12-07');
  });

  it('rejects what is not a journal', () => {
    for (const junk of [null, undefined, 3, 'journal', [], {}, { version: 1 }, { version: 1, lifetime: {}, week: {} }]) {
      expect(sanitizeProgression(junk, WORLD, NOW)).toBeNull();
    }
  });
});
