import { describe, expect, it } from 'vitest';

import {
  addDays,
  dayKey,
  daysBetween,
  isDayKey,
  weekDays,
  weekIndex,
  weekKey,
  weekOfDay,
} from './calendar';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe('journal calendar', () => {
  it('names a day by the phone’s local date, whatever the hour', () => {
    expect(dayKey(at(2026, 12, 13, 0, 0))).toBe('2026-12-13');
    expect(dayKey(at(2026, 12, 13, 23, 59))).toBe('2026-12-13');
    expect(dayKey(at(2027, 1, 1, 0, 1))).toBe('2027-01-01');
  });

  it('starts every week on its Monday', () => {
    // 13 Dec 2026 is a Sunday, the last day of the week that began on the 7th.
    expect(weekKey(at(2026, 12, 13))).toBe('2026-12-07');
    expect(weekKey(at(2026, 12, 7, 0, 0))).toBe('2026-12-07');
    expect(weekKey(at(2026, 12, 14, 0, 0))).toBe('2026-12-14');
    // A week that spans the new year belongs to the Monday before it.
    expect(weekKey(at(2027, 1, 2))).toBe('2026-12-28');
    expect(weekOfDay('2027-01-02')).toBe('2026-12-28');
    expect(weekDays('2026-12-28')).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
  });

  it('counts days across months, leap days and a year of daylight-saving changes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-06', '2026-12-13')).toBe(7);
    expect(daysBetween('2026-12-13', '2026-12-06')).toBe(-7);
    let day = '2026-01-01';
    for (let i = 0; i < 365; i += 1) {
      const next = addDays(day, 1);
      expect(daysBetween(day, next)).toBe(1);
      expect(next > day).toBe(true);
      day = next;
    }
    expect(day).toBe('2027-01-01');
  });

  it('numbers weeks one after another', () => {
    const first = weekIndex('2026-12-07');
    expect(weekIndex('2026-12-14')).toBe(first + 1);
    expect(weekIndex('2026-11-30')).toBe(first - 1);
    expect(weekIndex(weekKey(at(2027, 12, 13)))).toBe(first + 53);
  });

  it('tells a day key from anything else', () => {
    expect(isDayKey('2026-12-13')).toBe(true);
    for (const bad of ['2026-13-01', '2026-00-10', '2026-12-32', '26-12-13', '2026-12-13T00:00', '', null, 20261213]) {
      expect(isDayKey(bad)).toBe(false);
    }
  });

  it('never throws on a clock value that is not a time', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1e20]) {
      expect(isDayKey(dayKey(bad))).toBe(true);
      expect(isDayKey(weekKey(bad))).toBe(true);
    }
  });
});
