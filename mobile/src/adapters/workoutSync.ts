import { sanitizeWorkouts, type Workout, type WorkoutSource } from '../activity/workouts';

type SyncStatus = 'ok' | 'unavailable' | 'permission_denied' | 'error';
type NativeWorkouts = {
  readWorkouts(startAt: number, endAt: number): Promise<{ status: SyncStatus; workouts?: unknown[] }>;
};

export type WorkoutSyncResult = { status: SyncStatus; workouts: Workout[] };

export async function syncWorkouts(
  source: Exclude<WorkoutSource, 'manual'>,
  now = Date.now(),
): Promise<WorkoutSyncResult> {
  try {
    const { requireOptionalNativeModule } = await import('expo');
    const native = requireOptionalNativeModule<NativeWorkouts>('EcoBiteWorkoutSync');
    if (!native) return { status: 'unavailable', workouts: [] };
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    const result = await native.readWorkouts(start.getTime(), now);
    if (result.status !== 'ok') return { status: result.status, workouts: [] };
    const rows = Array.isArray(result.workouts) ? result.workouts : [];
    return { status: 'ok', workouts: sanitizeWorkouts(rows.map((row) => ({ ...row as object, source })), now) };
  } catch {
    return { status: 'error', workouts: [] };
  }
}
