/** Representative activities from the 2024 Adult Compendium, not personal measurements. */
export const WORKOUT_ACTIVITIES = {
  walk: { label: 'Brisk walk', met: 4.8 },
  run: { label: 'Run or jog', met: 7.5 },
  cycle: { label: 'Cycling', met: 6.8 },
  hike: { label: 'Hiking', met: 5.3 },
  swim: { label: 'Swimming', met: 5.8 },
  strength: { label: 'Strength training', met: 3.5 },
  yoga: { label: 'Yoga', met: 2.3 },
  pilates: { label: 'Pilates', met: 2.8 },
  rowing: { label: 'Rowing', met: 5 },
  hiit: { label: 'Interval training', met: 7 },
  elliptical: { label: 'Elliptical', met: 5 },
  dance: { label: 'Dance', met: 4.8 },
  basketball: { label: 'Basketball', met: 6 },
  soccer: { label: 'Soccer', met: 7 },
  tennis: { label: 'Tennis', met: 6.8 },
  wheelchair: { label: 'Wheelchair workout', met: null },
  other: { label: 'Other workout', met: null },
} as const;

export type WorkoutActivity = keyof typeof WORKOUT_ACTIVITIES;
export type WorkoutSource = 'manual' | 'apple-health' | 'health-connect';
export type Workout = {
  id: string;
  source: WorkoutSource;
  activity: WorkoutActivity;
  name?: string;
  startAt: number;
  endAt: number;
  minutes: number;
  activeCalories?: number;
};

const MINUTE = 60_000;
export const WORKOUT_LIMIT = 120;

export function workoutName(workout: Workout): string {
  return workout.name ?? WORKOUT_ACTIVITIES[workout.activity].label;
}

export function estimateActiveCalories(
  activity: WorkoutActivity,
  minutes: number,
  weightKg: number,
): number | undefined {
  const met = WORKOUT_ACTIVITIES[activity].met;
  if (met === null || !(minutes > 0 && minutes <= 1440 && weightKg >= 20 && weightKg <= 500)) {
    return undefined;
  }
  // 1 standard MET is approximately 1 kcal/kg/hour. Subtract resting expenditure.
  return Math.round((met - 1) * weightKg * (minutes / 60));
}

export function sanitizeWorkouts(raw: unknown, now = Date.now()): Workout[] {
  if (!Array.isArray(raw)) return [];
  const list = new Map<string, Workout>();
  for (const entry of raw.slice(-WORKOUT_LIMIT * 2)) {
    if (typeof entry !== 'object' || !entry) continue;
    const { id, source, startAt, endAt, minutes, activeCalories, name } = entry;
    if (typeof id !== 'string' || id.length === 0 || id.length > 180 ||
        (source !== 'manual' && source !== 'apple-health' && source !== 'health-connect') ||
        typeof startAt !== 'number' || typeof endAt !== 'number' ||
        !(startAt >= 0 && endAt > startAt && endAt <= now + MINUTE) ||
        typeof minutes !== 'number' || !(minutes > 0 && minutes <= 1440)) {
      continue;
    }
    const activity: WorkoutActivity =
      typeof entry.activity === 'string' && Object.hasOwn(WORKOUT_ACTIVITIES, entry.activity)
        ? entry.activity as WorkoutActivity
        : 'other';
    const label = typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 64) : '';
    list.set(`${source}:${id}`, {
      id, source, activity, startAt, endAt, minutes: Math.min(minutes, (endAt - startAt) / MINUTE),
      ...(label ? { name: label } : {}),
      ...(typeof activeCalories === 'number' && activeCalories >= 0 && activeCalories <= 20_000
        ? { activeCalories: Math.round(activeCalories) }
        : {}),
    });
  }
  return [...list.values()].sort((a, b) => b.endAt - a.endAt).slice(0, WORKOUT_LIMIT);
}

/** Union of workout time today. Overlapping sources share minutes instead of double counting. */
export function activeMinutesToday(workouts: readonly Workout[], now = Date.now()): number {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const intervals = workouts
    .map(({ startAt, endAt, minutes }) => ({
      from: Math.max(startAt, midnight.getTime()),
      to: Math.min(endAt, now),
      activeShare: Math.min(1, (minutes * MINUTE) / (endAt - startAt)),
    }))
    .filter(({ from, to }) => from < to);
  const times = [...new Set(intervals.flatMap(({ from, to }) => [from, to]))].sort((a, b) => a - b);
  let active = 0;
  for (let i = 1; i < times.length; i += 1) {
    const start = times[i - 1];
    const end = times[i];
    let share = 0;
    for (const interval of intervals) {
      if (interval.from <= start && end <= interval.to) share = Math.max(share, interval.activeShare);
    }
    active += (end - start) * share;
  }
  return active / MINUTE;
}
