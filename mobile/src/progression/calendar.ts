/**
 * Local-calendar keys for the Journal. A day is the phone's local day and a week
 * runs Monday to Sunday, so "this week" and "today" mean what the player's
 * calendar says. Keys are plain strings and sort in date order.
 */

/** A local day, `YYYY-MM-DD`. */
export type DayKey = string;

const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function safeDate(ms: number): Date {
  const date = new Date(Number.isFinite(ms) ? ms : Date.now());
  return Number.isFinite(date.getTime()) ? date : new Date();
}

function keyOf(date: Date): DayKey {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function isDayKey(value: unknown): value is DayKey {
  if (typeof value !== 'string' || !DAY_KEY_PATTERN.test(value)) return false;
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

/** The local day `ms` falls on. */
export function dayKey(ms: number): DayKey {
  return keyOf(safeDate(ms));
}

/** Local noon of a day key: far from midnight, so a daylight-saving shift never moves the date. */
function dateOfKey(key: DayKey): Date {
  return new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)), 12);
}

/** The day `days` after `key` (before, when negative). */
export function addDays(key: DayKey, days: number): DayKey {
  const date = dateOfKey(key);
  date.setDate(date.getDate() + Math.trunc(days));
  return keyOf(date);
}

/** The Monday that starts the week `ms` falls in. It names the week. */
export function weekKey(ms: number): DayKey {
  const date = safeDate(ms);
  const sinceMonday = (date.getDay() + 6) % 7;
  return addDays(keyOf(date), -sinceMonday);
}

/** The Monday that starts the week a day falls in. */
export function weekOfDay(day: DayKey): DayKey {
  return weekKey(dateOfKey(day).getTime());
}

/** The seven days of the week that starts on `week`, Monday first. */
export function weekDays(week: DayKey): DayKey[] {
  return Array.from({ length: 7 }, (_, index) => addDays(week, index));
}

/** Whole days from `from` to `to`. Negative when `to` is earlier. */
export function daysBetween(from: DayKey, to: DayKey): number {
  return Math.round((dateOfKey(to).getTime() - dateOfKey(from).getTime()) / 86_400_000);
}

/** A running number for the week, so each week's goals can be chosen without storing a draw. */
export function weekIndex(week: DayKey): number {
  // 5 Jan 1970 was a Monday.
  return Math.round(daysBetween('1970-01-05', week) / 7);
}
