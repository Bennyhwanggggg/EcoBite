import { describe, expect, it } from 'vitest';

import { buildCorrectedFood, buildManualMealDraft } from '../meals/foodCatalog';
import {
  appendMeal,
  computeMealImpacts,
  createMealRecord,
  removeMeal,
  replaceMealFood,
} from '../meals/mealModel';
import { buildMealHistoryRows } from '../meals/mealHistoryModel';
import type { MealRecord } from '../meals/types';
import { appendEvent, countUnreadEvents, createEmptyEventLog, markEventLogRead } from './eventLog';
import {
  describeMealEvent,
  mealEventRef,
  recordMealLogged,
  removeMealEvent,
  syncMealEvents,
} from './mealEvents';

const T0 = new Date(2026, 11, 6, 9, 0, 0).getTime();

function meal(foodId: string, at: number, source: 'manual' | 'photo' = 'manual'): MealRecord {
  const draft = buildManualMealDraft({ pickedFoodIds: [foodId] })!;
  return createMealRecord({ ...draft, source }, at);
}

describe('meal rows in the event history', () => {
  it('describes a meal by name, source and the effect the Meals sheet shows', () => {
    const beef = meal('beef', T0);
    const meals = appendMeal([], beef);
    const badges = computeMealImpacts(meals, null).get(beef.id)!.badges;
    expect(badges.length).toBeGreaterThan(0);

    const text = describeMealEvent(beef, badges);
    expect(text.startsWith('Beef (manual entry): ')).toBe(true);
    expect(text.endsWith('.')).toBe(true);
    // Every badge the Meals sheet shows for this meal is in the row, with its signed size.
    const sheetRow = buildMealHistoryRows(meals, null, T0)[0]!;
    for (const badge of sheetRow.impactBadges) {
      expect(text).toContain(
        `${badge.label} ${badge.deltaPct > 0 ? '+' : '−'}${Math.abs(badge.deltaPct)}`,
      );
    }

    expect(describeMealEvent({ name: 'Ramen', source: 'photo' }, [])).toBe(
      'Ramen (photo scan): no noticeable change to your world.',
    );
  });

  it('adds one unread row per logged meal at the time it was logged', () => {
    let log = createEmptyEventLog();
    let meals: MealRecord[] = [];
    const logged = [meal('beef', T0), meal('beef', T0 + 20_000), meal('salad', T0 + 40_000, 'photo')];
    for (const record of logged) {
      meals = appendMeal(meals, record);
      log = recordMealLogged(log, meals, null, record.id, record.at);
    }

    expect(log.events.map((e) => [e.category, e.ref, e.at, e.count])).toEqual(
      logged.map((m) => ['meal', mealEventRef(m.id), m.at, 1]),
    );
    expect(log.events[2]!.text.startsWith('Salad (photo scan): ')).toBe(true);
    expect(countUnreadEvents(log)).toBe(3);

    // Logging the same meal twice, or a meal that is not in the history, adds nothing.
    expect(recordMealLogged(log, meals, null, logged[0]!.id, T0 + 60_000)).toBe(log);
    expect(recordMealLogged(log, meals, null, 'meal-missing', T0 + 60_000)).toBe(log);
  });

  it('drops the row of a removed meal and rewords later meals to match the Meals sheet', () => {
    let log = createEmptyEventLog();
    let meals: MealRecord[] = [];
    const beef = meal('beef', T0);
    const salad = meal('salad', T0 + 60_000);
    for (const record of [beef, salad]) {
      meals = appendMeal(meals, record);
      log = recordMealLogged(log, meals, null, record.id, record.at);
    }
    log = appendEvent(log, { category: 'land', text: 'Lava spreading.' }, T0 + 90_000);
    log = markEventLogRead(log);
    const saladBefore = log.events[1]!;

    meals = removeMeal(meals, beef.id);
    log = syncMealEvents(removeMealEvent(log, beef.id), meals, null);

    expect(log.events.map((e) => e.ref)).toEqual([mealEventRef(salad.id), undefined]);
    const saladAfter = log.events[0]!;
    expect(saladAfter.text).not.toBe(saladBefore.text);
    expect(saladAfter.text).toBe(
      describeMealEvent(salad, computeMealImpacts(meals, null).get(salad.id)!.badges),
    );
    expect(saladAfter).toMatchObject({ id: saladBefore.id, at: saladBefore.at, seq: saladBefore.seq });
    expect(countUnreadEvents(log)).toBe(0);
  });

  it('rewrites a corrected meal with its new name and effect, in place', () => {
    const stew = createMealRecord(buildManualMealDraft({ text: 'qwxz blorp' })!, T0);
    expect(stew.match).toBe('neutral');
    let meals = appendMeal([], stew);
    const log = recordMealLogged(createEmptyEventLog(), meals, null, stew.id, stew.at);
    expect(log.events[0]!.text).toBe(
      `${stew.name} (manual entry): no noticeable change to your world.`,
    );

    meals = replaceMealFood(meals, stew.id, buildCorrectedFood(['beef'])!);
    const synced = syncMealEvents(log, meals, null);
    const corrected = meals[0]!;

    expect(synced.events).toHaveLength(1);
    expect(synced.events[0]!.ref).toBe(mealEventRef(stew.id));
    expect(synced.events[0]!.text).toBe(
      describeMealEvent(corrected, computeMealImpacts(meals, null).get(stew.id)!.badges),
    );
    expect(synced.events[0]!.text).not.toContain('no noticeable change');
    // Nothing else changed, so a second pass is a no-op.
    expect(syncMealEvents(synced, meals, null)).toBe(synced);
  });

  it('leaves the row of a meal that has aged out of the history, and other rows, alone', () => {
    const old = meal('beef', T0);
    let log = recordMealLogged(createEmptyEventLog(), [old], null, old.id, old.at);
    log = appendEvent(log, { category: 'water', text: 'Pond oxygen dropped.' }, T0 + 1000);

    // The history no longer holds the old meal (the cap dropped it); it still happened.
    const fresh = meal('salad', T0 + 5000);
    expect(syncMealEvents(log, [fresh], null)).toBe(log);

    const noMealRows = appendEvent(createEmptyEventLog(), { category: 'water', text: 'x' }, T0);
    expect(syncMealEvents(noMealRows, [fresh], null)).toBe(noMealRows);
  });
});
