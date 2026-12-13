import AsyncStorage from '@react-native-async-storage/async-storage';

import { safeJsonParse } from '../bridge/messages';
import {
  dayKey,
  daysBetween,
  isDayKey,
  weekIndex,
  weekKey,
  weekOfDay,
  type DayKey,
} from '../progression/calendar';
import { findMilestone, GOAL_IDS, GOALS, GOALS_PER_WEEK, worldGoalFor } from '../progression/catalog';
import {
  createProgression,
  MAX_TRACKED_FOODS,
  MAX_TRACKED_SPECIES,
} from '../progression/progressionModel';
import {
  PROGRESSION_VERSION,
  type GoalId,
  type ProgressionState,
  type SpeciesRecord,
  type WorldIdentity,
} from '../progression/types';

/**
 * The Journal has its own key, apart from the game save. The world's autosave is
 * rewritten every few seconds and can be reset; the journal changes a few times a
 * day and outlives a world. Keeping them apart also means a damaged journal can
 * never block the game: it is rebuilt from the save's history.
 */
export const PROGRESSION_KEY = 'ecobite:progression';

const MAX_COUNT = 1_000_000;
const MAX_ID_LENGTH = 64;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function count(raw: unknown, max = MAX_COUNT): number {
  return typeof raw === 'number' && Number.isFinite(raw)
    ? Math.min(max, Math.max(0, Math.floor(raw)))
    : 0;
}

function timestamp(raw: unknown, nowMs: number): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return null;
  // A clock that was wound back must not leave the journal ahead of the phone.
  return Math.min(raw, nowMs);
}

function dayOrNull(raw: unknown, today: DayKey): DayKey | null {
  return isDayKey(raw) ? (raw > today ? today : raw) : null;
}

function dayList(raw: unknown, week: DayKey): DayKey[] {
  if (!Array.isArray(raw)) return [];
  const out: DayKey[] = [];
  for (const item of raw) {
    if (!isDayKey(item) || out.includes(item)) continue;
    // Only days inside the week they are filed under.
    const offset = daysBetween(week, item);
    if (offset < 0 || offset > 6) continue;
    out.push(item);
    if (out.length >= 7) break;
  }
  return out.sort();
}

function idList(raw: unknown, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || id.length > MAX_ID_LENGTH || id === '__proto__' || out.includes(id)) continue;
    out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

function isGoalId(value: unknown): value is GoalId {
  return typeof value === 'string' && (GOAL_IDS as readonly string[]).includes(value);
}

function sanitizeSpecies(raw: unknown, today: DayKey, nowMs: number): Record<string, SpeciesRecord> {
  const out: Record<string, SpeciesRecord> = {};
  if (!isPlainRecord(raw)) return out;
  let kept = 0;
  for (const id of Object.keys(raw)) {
    if (kept >= MAX_TRACKED_SPECIES) break;
    if (!id || id.length > MAX_ID_LENGTH || id === '__proto__' || id === 'constructor') continue;
    const item = raw[id];
    if (!isPlainRecord(item)) continue;
    const last = dayOrNull(item.last, today);
    const first = dayOrNull(item.first, today);
    if (!last || !first) continue;
    const spottedAt = timestamp(item.spottedAt, nowMs);
    out[id] = {
      first: first > last ? last : first,
      days: Math.max(1, count(item.days, 100_000)),
      last,
      ...(spottedAt !== null ? { spottedAt } : {}),
    };
    kept += 1;
  }
  return out;
}

/**
 * Rebuild a journal from untrusted storage. Returns null when what was stored is
 * not a journal at all, so the caller can rebuild one from the save's history.
 * A journal for another world keeps what the player earned and starts that
 * world's record again.
 */
export function sanitizeProgression(
  raw: unknown,
  world: WorldIdentity,
  nowMs: number = Date.now(),
): ProgressionState | null {
  if (!isPlainRecord(raw) || raw.version !== PROGRESSION_VERSION) return null;
  if (!isPlainRecord(raw.lifetime) || !isPlainRecord(raw.week) || !isPlainRecord(raw.milestones)) {
    return null;
  }
  const now = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
  const fresh = createProgression(world, now);
  const todayKey = dayKey(now);

  const savedWorld = isPlainRecord(raw.world) ? raw.world : {};
  const savedSeed =
    typeof savedWorld.seed === 'number' && Number.isFinite(savedWorld.seed)
      ? Math.floor(savedWorld.seed) >>> 0
      : null;
  const sameWorld = savedSeed === world.seed >>> 0;

  const life = raw.lifetime;
  const lifetime: ProgressionState['lifetime'] = {
    meals: count(life.meals),
    photoMeals: count(life.photoMeals),
    manualMeals: count(life.manualMeals),
    friendlyMeals: count(life.friendlyMeals),
    foods: idList(life.foods, MAX_TRACKED_FOODS),
    logDays: count(life.logDays),
    lastLogAt: timestamp(life.lastLogAt, now),
    steadyWeeks: count(life.steadyWeeks),
    lighterDays: count(life.lighterDays),
    lastLighterDay: dayOrNull(life.lastLighterDay, todayKey),
    goalsDone: count(life.goalsDone),
    goalsOffered: Math.max(GOALS_PER_WEEK, count(life.goalsOffered)),
    visitDays: count(life.visitDays),
    lastVisitDay: dayOrNull(life.lastVisitDay, todayKey),
    // Absent in a journal saved before placement existed.
    placed: count(life.placed),
    fullGrown: life.fullGrown === true,
    visitorsSeen: life.visitorsSeen === true,
  };

  const savedWeek = raw.week;
  // A week stamped after today means the clock went back: it is held as this week.
  const thisWeek = weekKey(now);
  const weekStart =
    isDayKey(savedWeek.key) && weekOfDay(savedWeek.key) === savedWeek.key && savedWeek.key <= thisWeek
      ? savedWeek.key
      : thisWeek;
  const done = idList(savedWeek.done, GOAL_IDS.length).filter(isGoalId);
  const defaultWorldGoal = worldGoalFor(weekIndex(weekStart));
  const worldGoal =
    isGoalId(savedWeek.worldGoal) && GOALS[savedWeek.worldGoal].slot === 'world'
      ? savedWeek.worldGoal
      : defaultWorldGoal;
  const week: ProgressionState['week'] = {
    key: weekStart,
    worldGoal,
    startBalance:
      sameWorld && typeof savedWeek.startBalance === 'number' && Number.isFinite(savedWeek.startBalance)
        ? Math.max(0, Math.min(100, Math.round(savedWeek.startBalance)))
        : null,
    bestGain: sameWorld ? count(savedWeek.bestGain, 100) : 0,
    visitDays: dayList(savedWeek.visitDays, weekStart),
    livelyDays: sameWorld ? dayList(savedWeek.livelyDays, weekStart) : [],
    greenDays: sameWorld ? dayList(savedWeek.greenDays, weekStart) : [],
    done,
  };

  const record = sameWorld && isPlainRecord(raw.worldRecord) ? raw.worldRecord : null;
  const worldRecord: ProgressionState['worldRecord'] = record
    ? {
        mealsLogged: record.mealsLogged === true,
        worldDay: count(record.worldDay, 100_000),
        livelyDays: count(record.livelyDays),
        lastLivelyDay: dayOrNull(record.lastLivelyDay, todayKey),
        teemingDays: count(record.teemingDays),
        lastTeemingDay: dayOrNull(record.lastTeemingDay, todayKey),
        wasThin: record.wasThin === true,
        recovered: record.recovered === true,
        pondWasLow: record.pondWasLow === true,
        pondCleared: record.pondCleared === true,
        peakWildlife: count(record.peakWildlife, 100_000),
        species: sanitizeSpecies(record.species, todayKey, now),
      }
    : fresh.worldRecord;

  const milestones: ProgressionState['milestones'] = {};
  for (const id of Object.keys(raw.milestones)) {
    // An id this build does not know is dropped, so rings never count a reward that no longer exists.
    if (!findMilestone(id)) continue;
    const item = raw.milestones[id];
    if (!isPlainRecord(item)) continue;
    const at = timestamp(item.at, now) ?? now;
    milestones[id] = item.credited === true ? { at, credited: true } : { at };
  }

  return {
    version: PROGRESSION_VERSION,
    world: { seed: world.seed >>> 0, createdAt: world.createdAt },
    startedAt: timestamp(raw.startedAt, now) ?? now,
    lifetime,
    week,
    worldRecord,
    milestones,
    weeklyRings: count(raw.weeklyRings),
    unseen: idList(raw.unseen, 60),
  };
}

export type ProgressionReadResult =
  | { status: 'loaded'; state: ProgressionState }
  /** No journal has been written on this device. */
  | { status: 'empty' }
  /** Something is stored that is not a usable journal. */
  | { status: 'damaged' }
  /** The device read failed. */
  | { status: 'storage' };

let pending: string | null = null;
let draining: Promise<boolean> | null = null;

export function resetProgressionStoreForTests(): void {
  pending = null;
}

/** Read the stored journal for `world`. Never throws. */
export async function readProgression(
  world: WorldIdentity,
  nowMs: number = Date.now(),
): Promise<ProgressionReadResult> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(PROGRESSION_KEY);
  } catch {
    return { status: 'storage' };
  }
  if (raw === null || raw === undefined || raw === '') return { status: 'empty' };
  const parsed = typeof raw === 'string' ? safeJsonParse(raw) : null;
  const state = sanitizeProgression(parsed, world, nowMs);
  if (!state) return { status: 'damaged' };
  return { status: 'loaded', state };
}

async function drain(): Promise<boolean> {
  let ok = true;
  try {
    while (pending !== null) {
      const body = pending;
      pending = null;
      try {
        await AsyncStorage.setItem(PROGRESSION_KEY, body);
        ok = true;
      } catch {
        // The journal stays whole in memory and is written with its next change.
        ok = false;
      }
    }
  } finally {
    draining = null;
  }
  return ok;
}

/**
 * Write the journal. Writes are single-flight and the newest state wins. Never
 * throws: a journal that could not be written is written with its next change.
 * The caller only asks when the journal has changed, which is a few times a day.
 */
export function saveProgression(state: ProgressionState): Promise<boolean> {
  pending = JSON.stringify(state);
  if (!draining) draining = drain();
  return draining;
}

/** Wait for a write that is under way. */
export async function flushProgressionStore(): Promise<void> {
  if (draining) await draining.catch(() => undefined);
}
