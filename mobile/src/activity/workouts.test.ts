import { describe, expect, it } from 'vitest';

import { activeMinutesToday, estimateActiveCalories, sanitizeWorkouts, type Workout } from './workouts';

const MINUTE = 60_000;
const midnight = new Date(2026, 11, 25).getTime();
const now = midnight + 2 * 60 * MINUTE;

function session(id: string, start: number, end: number, minutes: number): Workout {
  return {
    id, source: 'health-connect', activity: 'run', minutes,
    startAt: midnight + start * MINUTE,
    endAt: midnight + end * MINUTE,
  };
}

describe('Activity', () => {
  it('only counts today, discounts recorded pauses and avoids overlapping minutes', () => {
    expect(activeMinutesToday([
      session('crosses-midnight', -15, 15, 30),
      session('paused', 30, 90, 30),
      { ...session('same workout from a second provider', 45, 75, 30), source: 'manual' },
    ], now)).toBe(60);
  });

  it('updates repeated imports without losing actual zero active calories', () => {
    const initial = session('same record', 0, 30, 30);
    const rows = sanitizeWorkouts([
      initial,
      { ...initial, activeCalories: 0 },
      { ...initial, id: 'negative', minutes: -2 },
      { ...initial, id: 'invalid', endAt: Number.NaN },
    ], now);
    expect(rows).toEqual([{ ...initial, activeCalories: 0 }]);
  });

  it('estimates active energy using time and weight, and leaves unknown values blank', () => {
    expect(estimateActiveCalories('walk', 30, 70)).toBe(133);
    expect(estimateActiveCalories('run', 60, 70)).toBe(455);
    expect(estimateActiveCalories('other', 30, 70)).toBeUndefined();
    expect(estimateActiveCalories('walk', 30, 0)).toBeUndefined();
  });
});
