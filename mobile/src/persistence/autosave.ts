import AsyncStorage from '@react-native-async-storage/async-storage';

import { dietToAttributes, normalizeDiet } from '../attributes/diet';
import { DEFAULT_DIET, type DietShares } from '../attributes/types';
import {
  safeJsonParse,
  sanitizeCallouts,
  sanitizeGameSessionSnapshot,
  sanitizeInsightsSnapshot,
  sanitizeTimeSeriesSamples,
  type GameSessionSnapshot,
  type InsightsSnapshot,
} from '../bridge/messages';
import { createEmptyEventLog, sanitizeEventLog } from '../events/eventLog';
import { sanitizeWorkouts } from '../activity/workouts';
import {
  legacyBaselineFromAttributes,
  sanitizeLegacyBaseline,
  sanitizeMealRecords,
} from '../meals/mealModel';
import type { LegacyBaseline } from '../meals/types';
import {
  DEFAULT_SETTINGS,
  DEFAULT_WORLD_SEED,
  SHELL_SAVE_VERSION,
  type AppSettings,
  type EnvironmentRecord,
  type ShellSave,
} from './types';

/** Exactly one save slot per device. */
export const SAVE_KEY = 'ecobite:single-autosave';

export const AUTOSAVE_INTERVAL_MS = 5000;

/** Initial backoff after a disk-full / storage write failure (`Code=640`). */
export const INITIAL_SAVE_BACKOFF_MS = 2_000;

/** Maximum exponential backoff cap on repeated disk-full errors. */
export const MAX_SAVE_BACKOFF_MS = 60_000;

export type StorageErrorCode = 'OUT_OF_SPACE' | 'STORAGE_IO_ERROR';

export type PersistenceWriteResult = {
  ok: boolean;
  skipped?: 'unchanged' | 'backoff' | 'superseded';
  errorCode?: StorageErrorCode;
  nextRetryAtMs?: number;
};

export type AutosaveStatus = {
  storageDegraded: boolean;
  consecutiveFailures: number;
  lastErrorCode: StorageErrorCode | null;
  nextRetryAtMs: number;
  inFlight: boolean;
};

type DietLegacy = {
  plants?: unknown;
  grains?: unknown;
  meat?: unknown;
  dairy?: unknown;
  seafood?: unknown;
  processed?: unknown;
};

let storageEpoch = 0;
let lastWrittenFingerprint: string | null = null;
let consecutiveFailures = 0;
let lastErrorCode: StorageErrorCode | null = null;
let nextRetryAtMs = 0;
let lastWarnedBackoffAtMs = -1;
let lastReadWarnAtMs = -1;

let activeDrainPromise: Promise<PersistenceWriteResult> | null = null;
let pendingEntry: {
  save: ShellSave;
  epoch: number;
  force: boolean;
} | null = null;

export function isOutOfSpaceError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : JSON.stringify(error ?? '');
  return /Code\s*=\s*640|NSCocoaErrorDomain.*640|NSFileWriteOutOfSpaceError|out of space|No space left on device|ENOSPC|QuotaExceededError|SQLITE_FULL/i.test(
    message,
  );
}

export function classifyStorageError(error: unknown): StorageErrorCode {
  return isOutOfSpaceError(error) ? 'OUT_OF_SPACE' : 'STORAGE_IO_ERROR';
}

export function getAutosaveStatus(): AutosaveStatus {
  return {
    storageDegraded: consecutiveFailures > 0,
    consecutiveFailures,
    lastErrorCode,
    nextRetryAtMs,
    inFlight: activeDrainPromise !== null,
  };
}

export function resetAutosaveStateForTests(): void {
  storageEpoch += 1;
  lastWrittenFingerprint = null;
  consecutiveFailures = 0;
  lastErrorCode = null;
  nextRetryAtMs = 0;
  lastWarnedBackoffAtMs = -1;
  lastReadWarnAtMs = -1;
  pendingEntry = null;
}

export async function flushAutosaveQueue(): Promise<void> {
  if (activeDrainPromise) {
    try {
      await activeDrainPromise;
    } catch {
      // Never reject callers.
    }
  }
}

export function createEmptyShellSave(nowMs = Date.now()): ShellSave {
  const safeNow = Number.isFinite(nowMs) && nowMs >= 0 ? nowMs : Date.now();
  return {
    version: SHELL_SAVE_VERSION,
    environment: { seed: DEFAULT_WORLD_SEED, createdAt: safeNow },
    onboardingComplete: false,
    tourStep: 0,
    settings: { ...DEFAULT_SETTINGS },
    meals: [],
    legacyBaseline: null,
    session: null,
    insightsHistory: [],
    callouts: [],
    lastInsights: null,
    eventLog: createEmptyEventLog(),
    savedAt: safeNow,
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

/**
 * A seed for a new game instance, never equal to the one being left.
 * `random` is injectable so tests can pin the draw.
 */
export function pickNewEnvironmentSeed(
  previousSeed: number,
  random: () => number = Math.random,
): number {
  const draw = random();
  const seed = Math.floor((Number.isFinite(draw) ? Math.abs(draw) % 1 : 0.5) * 0xffff_ffff) >>> 0;
  return seed === previousSeed >>> 0 ? (seed + 1) >>> 0 : seed;
}

/** Clock drift between simulated and wall time smaller than this is not a wrong record. */
const CREATED_AT_REPAIR_MARGIN_MS = 10 * 60_000;

/**
 * When a saved world began. Simulated time runs at wall-clock pace, offline time included,
 * so the start is the world's simulated age before its last tick.
 */
function worldStartFromSession(
  session: GameSessionSnapshot | null,
  nowMs: number,
): number | null {
  if (!session) return null;
  const anchor = session.lastSimulatedAtMs;
  if (typeof anchor !== 'number' || !Number.isFinite(anchor) || anchor <= 0) return null;
  const began = Math.min(anchor, nowMs) - session.simTime * 1000;
  return Number.isFinite(began) ? Math.min(nowMs, Math.max(0, Math.round(began))) : null;
}

/**
 * The environment a save belongs to. A saved world names it by its seed; saves
 * from before the record existed, and saves with no world yet, fall back to
 * the world's seed and then to the first-launch seed. Nothing here draws a new seed.
 */
function sanitizeEnvironment(
  raw: unknown,
  session: GameSessionSnapshot | null,
  nowMs: number,
): EnvironmentRecord {
  const saved = isPlainRecord(raw) ? raw : {};
  const savedSeed =
    typeof saved.seed === 'number' && Number.isFinite(saved.seed)
      ? Math.floor(saved.seed) >>> 0
      : null;
  const began = worldStartFromSession(session, nowMs);
  let createdAt =
    typeof saved.createdAt === 'number' && Number.isFinite(saved.createdAt) && saved.createdAt >= 0
      ? Math.min(saved.createdAt, nowMs)
      : (began ?? nowMs);
  // A world cannot have been simulated for longer than it has existed. A record stamped when
  // an older save was first loaded is moved back to when that world began.
  if (began !== null && createdAt - began > CREATED_AT_REPAIR_MARGIN_MS) {
    createdAt = began;
  }
  return {
    seed: session ? session.worldSeed >>> 0 : (savedSeed ?? DEFAULT_WORLD_SEED),
    createdAt,
  };
}

function sanitizeSettings(raw: unknown): AppSettings {
  const src = isPlainRecord(raw) ? raw : {};
  return {
    audioEnabled:
      typeof src.audioEnabled === 'boolean'
        ? src.audioEnabled
        : DEFAULT_SETTINGS.audioEnabled,
    reduceMotion:
      typeof src.reduceMotion === 'boolean'
        ? src.reduceMotion
        : DEFAULT_SETTINGS.reduceMotion,
  };
}

/** Diet shares from a save made before meal history. Read only to migrate. */
function sanitizeLegacyDietShares(raw: unknown): DietShares {
  if (!isPlainRecord(raw)) {
    return { ...DEFAULT_DIET };
  }
  const clampShare = (v: unknown, fb: number) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.min(1, Math.max(0, v))
      : fb;

  if ('grains' in raw) {
    const old = raw as DietLegacy;
    return {
      plants: Math.min(1, clampShare(old.plants, 0) + clampShare(old.grains, 0) * 0.5),
      meat: clampShare(old.meat, 0.2),
      dairy: clampShare(old.dairy, 0.15),
      seafood: clampShare(old.seafood, 0.1),
      processed: clampShare(old.processed, 0.15),
    };
  }

  const sanitized: DietShares = {
    plants: clampShare(raw.plants, DEFAULT_DIET.plants),
    meat: clampShare(raw.meat, DEFAULT_DIET.meat),
    dairy: clampShare(raw.dairy, DEFAULT_DIET.dairy),
    seafood: clampShare(raw.seafood, DEFAULT_DIET.seafood),
    processed: clampShare(raw.processed, DEFAULT_DIET.processed),
  };
  const sum =
    sanitized.plants +
    sanitized.meat +
    sanitized.dairy +
    sanitized.seafood +
    sanitized.processed;
  return sum > 0 ? sanitized : normalizeDiet(sanitized);
}

function clampTimestamp(raw: unknown, nowMs: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    return nowMs;
  }
  // Guard against manual clock rollbacks / future-stamped saves so elapsed time never goes negative.
  return Math.min(raw, nowMs);
}

function clampSessionClockToNow(
  session: GameSessionSnapshot | null,
  nowMs: number,
): GameSessionSnapshot | null {
  if (!session) return null;
  if (
    typeof session.lastSimulatedAtMs === 'number' &&
    session.lastSimulatedAtMs > nowMs
  ) {
    return {
      ...session,
      lastSimulatedAtMs: nowMs,
    };
  }
  return session;
}

function isShellSaveEnvelope(value: unknown): value is Record<string, unknown> {
  if (!isPlainRecord(value)) return false;
  const ver = value.version;
  if (ver !== 1 && ver !== 2 && ver !== SHELL_SAVE_VERSION) return false;
  return (
    'onboardingComplete' in value ||
    'settings' in value ||
    'diet' in value ||
    'meals' in value ||
    'tourStep' in value
  );
}

/** True for an envelope written after meal history replaced the diet sliders. */
export function hasMealHistorySchema(value: unknown): boolean {
  return (
    isPlainRecord(value) &&
    (value.version === SHELL_SAVE_VERSION || Array.isArray(value.meals))
  );
}

/**
 * Migrate a save made before meal history.
 *
 * Those saves hold a diet the player set with sliders or presets, and a world
 * whose attribute target may also include mock scans. There are no meals to
 * recover, so the history starts empty and the world the player had is carried
 * over as a baseline: the saved world's attribute target when a world exists,
 * otherwise the attributes of the saved diet. On the day of the upgrade the
 * derived attributes equal that baseline, so nothing moves. The baseline then
 * fades toward the neutral world (see `LEGACY_HALF_LIFE_DAYS`) while logged
 * meals take over.
 */
function migrateLegacyBaseline(
  rawDiet: unknown,
  session: GameSessionSnapshot | null,
  nowMs: number,
): LegacyBaseline | null {
  if (session) return legacyBaselineFromAttributes(session.attributes, nowMs);
  if (!isPlainRecord(rawDiet)) return null;
  return legacyBaselineFromAttributes(
    dietToAttributes(normalizeDiet(sanitizeLegacyDietShares(rawDiet))),
    nowMs,
  );
}

function isLegacySessionEnvelope(value: unknown): boolean {
  if (!isPlainRecord(value)) return false;
  return (
    (value.version === 1 || value.version === 2 || value.version === undefined) &&
    typeof value.worldSeed === 'number' &&
    Number.isFinite(value.worldSeed) &&
    typeof value.simTime === 'number' &&
    Number.isFinite(value.simTime) &&
    isPlainRecord(value.attributes)
  );
}

/** Migrate & deeply sanitize shell saves and legacy world-only snapshots (M1/M2/M3/v2). */
export function coerceShellSave(raw: unknown, nowMs = Date.now()): ShellSave | null {
  const safeNow = Number.isFinite(nowMs) && nowMs >= 0 ? nowMs : Date.now();
  if (!isPlainRecord(raw)) return null;

  if (isShellSaveEnvelope(raw)) {
    const rawTourStep =
      typeof raw.tourStep === 'number' && Number.isFinite(raw.tourStep)
        ? Math.max(0, Math.min(10, Math.floor(raw.tourStep)))
        : 0;
    const session = clampSessionClockToNow(
      sanitizeGameSessionSnapshot(raw.session),
      safeNow,
    );
    let insightsHistory = sanitizeTimeSeriesSamples(raw.insightsHistory);
    if (insightsHistory.length === 0 && session?.samples && session.samples.length > 0) {
      insightsHistory = sanitizeTimeSeriesSamples(
        session.samples.map((s) => ({
          t: s.simTime,
          populations: s.populations,
          land: s.landCover,
        })),
      );
    }
    const callouts = sanitizeCallouts(raw.callouts);
    let lastInsights: InsightsSnapshot | null = sanitizeInsightsSnapshot(raw.lastInsights);
    if (lastInsights) {
      if (lastInsights.timeSeries.length === 0 && insightsHistory.length > 0) {
        lastInsights = {
          ...lastInsights,
          timeSeries: insightsHistory,
        };
      }
      if (
        typeof lastInsights.lastSimulatedAtMs === 'number' &&
        lastInsights.lastSimulatedAtMs > safeNow
      ) {
        lastInsights = {
          ...lastInsights,
          lastSimulatedAtMs: safeNow,
        };
      }
    }

    const mealEra = hasMealHistorySchema(raw);

    return {
      version: SHELL_SAVE_VERSION,
      environment: sanitizeEnvironment(raw.environment, session, safeNow),
      onboardingComplete:
        typeof raw.onboardingComplete === 'boolean' ? raw.onboardingComplete : false,
      tourStep: rawTourStep,
      settings: sanitizeSettings(raw.settings),
      meals: mealEra ? sanitizeMealRecords(raw.meals, safeNow) : [],
      ...(Array.isArray(raw.workouts) ? { workouts: sanitizeWorkouts(raw.workouts, safeNow) } : {}),
      legacyBaseline: mealEra
        ? sanitizeLegacyBaseline(raw.legacyBaseline, safeNow)
        : migrateLegacyBaseline(raw.diet, session, safeNow),
      session,
      insightsHistory,
      callouts,
      lastInsights,
      eventLog: sanitizeEventLog(raw.eventLog, safeNow),
      savedAt: clampTimestamp(raw.savedAt, safeNow),
    };
  }

  if (isLegacySessionEnvelope(raw)) {
    const session = clampSessionClockToNow(
      sanitizeGameSessionSnapshot(raw),
      safeNow,
    );
    if (!session) return null;
    const empty = createEmptyShellSave(safeNow);
    return {
      ...empty,
      environment: sanitizeEnvironment(null, session, safeNow),
      onboardingComplete: true,
      legacyBaseline: migrateLegacyBaseline(null, session, safeNow),
      session,
    };
  }

  return null;
}

/** Round noisy IEEE-754 floats to 5 decimals while leaving integers & short decimals untouched. */
function compactJsonStringify(value: unknown): string {
  return JSON.stringify(value, (_key, val) => {
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) return 0;
      const rounded = Math.round(val * 100_000) / 100_000;
      return Object.is(rounded, -0) ? 0 : rounded;
    }
    return val;
  });
}

/**
 * Prepare a lean, deduplicated disk envelope:
 * - Caps `insightsHistory` (120), `callouts` (20), and `meals` (`MEAL_HISTORY_LIMIT`);
 *   `coerceShellSave` caps and prunes `eventLog`.
 * - Avoids storing a 3rd redundant copy of `timeSeries` inside `lastInsights` when
 *   `insightsHistory` or `session.samples` already carries it (`coerceShellSave` rehydrates it).
 */
function prepareDiskEnvelope(save: ShellSave, savedAt: number): ShellSave {
  const sanitized = coerceShellSave({ ...save, savedAt }, Math.max(savedAt, Date.now())) ??
    createEmptyShellSave(savedAt);

  const hasExternalSeries =
    sanitized.insightsHistory.length > 0 ||
    Boolean(sanitized.session?.samples && sanitized.session.samples.length > 0);

  const leanLastInsights: InsightsSnapshot | null = sanitized.lastInsights
    ? {
        ...sanitized.lastInsights,
        timeSeries: hasExternalSeries
          ? []
          : sanitized.lastInsights.timeSeries.slice(-120),
        callouts: sanitized.lastInsights.callouts.slice(-20),
      }
    : null;

  return {
    ...sanitized,
    insightsHistory: sanitized.insightsHistory.slice(-120),
    callouts: sanitized.callouts.slice(-20),
    lastInsights: leanLastInsights,
    savedAt,
  };
}

export function computeSaveFingerprint(save: ShellSave): string {
  const canonical = prepareDiskEnvelope(save, 0);
  return compactJsonStringify(canonical);
}

function warnStorageFailureOncePerWindow(
  code: StorageErrorCode,
  retryWindowMs: number,
  nextAllowedAtMs: number,
): void {
  if (lastWarnedBackoffAtMs === nextAllowedAtMs) return;
  lastWarnedBackoffAtMs = nextAllowedAtMs;
  const reason =
    code === 'OUT_OF_SPACE'
      ? 'device storage is full (NSCocoaErrorDomain Code=640 / QuotaExceeded)'
      : 'local storage write failed';
  // IMPORTANT: Always `console.warn` (never `console.error`, which triggers RN RedBox).
  console.warn(
    `[EcoBite] Autosave paused (${reason}); keeping biosphere live in memory and retrying in ${Math.round(
      retryWindowMs / 1000,
    )}s.`,
  );
}

async function performSingleWrite(entry: {
  save: ShellSave;
  epoch: number;
  force: boolean;
}): Promise<PersistenceWriteResult> {
  if (entry.epoch !== storageEpoch) {
    return { ok: false, skipped: 'superseded' };
  }

  const now = Date.now();
  if (!entry.force && consecutiveFailures > 0 && now < nextRetryAtMs) {
    return {
      ok: false,
      skipped: 'backoff',
      errorCode: lastErrorCode ?? 'STORAGE_IO_ERROR',
      nextRetryAtMs,
    };
  }

  const fingerprint = computeSaveFingerprint(entry.save);
  if (!entry.force && fingerprint === lastWrittenFingerprint) {
    return { ok: true, skipped: 'unchanged' };
  }

  const stampedAt =
    typeof entry.save.savedAt === 'number' && Number.isFinite(entry.save.savedAt) && entry.save.savedAt > 0
      ? entry.save.savedAt
      : now;
  const envelope = prepareDiskEnvelope(entry.save, stampedAt);
  const serialized = compactJsonStringify(envelope);

  try {
    await AsyncStorage.setItem(SAVE_KEY, serialized);
    if (entry.epoch !== storageEpoch) {
      return { ok: false, skipped: 'superseded' };
    }
    lastWrittenFingerprint = fingerprint;
    consecutiveFailures = 0;
    lastErrorCode = null;
    nextRetryAtMs = 0;
    lastWarnedBackoffAtMs = -1;
    return { ok: true };
  } catch (error) {
    const code = classifyStorageError(error);
    consecutiveFailures += 1;
    lastErrorCode = code;
    const backoffMs = Math.min(
      MAX_SAVE_BACKOFF_MS,
      INITIAL_SAVE_BACKOFF_MS * Math.pow(2, Math.min(consecutiveFailures - 1, 6)),
    );
    nextRetryAtMs = Date.now() + backoffMs;
    warnStorageFailureOncePerWindow(code, backoffMs, nextRetryAtMs);
    return {
      ok: false,
      errorCode: code,
      nextRetryAtMs,
    };
  }
}

async function drainSaveQueue(): Promise<PersistenceWriteResult> {
  let lastResult: PersistenceWriteResult = { ok: true, skipped: 'unchanged' };
  try {
    while (pendingEntry !== null) {
      const current = pendingEntry;
      pendingEntry = null;
      lastResult = await performSingleWrite(current);
    }
  } finally {
    // Release the slot in the same step that finds the queue empty. Releasing it
    // later (in a promise callback) left a gap where a newly queued save was
    // handed this finished drain and never written.
    activeDrainPromise = null;
  }
  return lastResult;
}

export type ShellSaveReadResult =
  | { status: 'loaded'; save: ShellSave }
  /** Nothing has been saved on this device yet. */
  | { status: 'empty' }
  /**
   * A save exists but could not be opened: `storage` when the device read failed
   * (worth retrying), `damaged` when what came back is not a usable save.
   */
  | { status: 'unreadable'; reason: 'storage' | 'damaged' };

/** Read the single save and say why when it cannot be opened. Never throws. */
export async function readShellSave(nowMs = Date.now()): Promise<ShellSaveReadResult> {
  let raw: string | null = null;
  try {
    raw = await AsyncStorage.getItem(SAVE_KEY);
  } catch {
    if (nowMs - lastReadWarnAtMs > 30_000) {
      lastReadWarnAtMs = nowMs;
      console.warn('[EcoBite] Could not read saved biosphere from local storage.');
    }
    return { status: 'unreadable', reason: 'storage' };
  }

  if (raw === null || raw === undefined || raw === '') return { status: 'empty' };
  const parsed = typeof raw === 'string' ? safeJsonParse(raw) : null;
  if (!parsed) return { status: 'unreadable', reason: 'damaged' };
  const coerced = coerceShellSave(parsed, nowMs);
  // A migrated save differs from what is on disk, so the next autosave must write it.
  lastWrittenFingerprint =
    coerced && hasMealHistorySchema(parsed) ? computeSaveFingerprint(coerced) : null;
  return coerced
    ? { status: 'loaded', save: coerced }
    : { status: 'unreadable', reason: 'damaged' };
}

/** The saved game, or null when there is none or it cannot be opened. */
export async function loadShellSave(nowMs = Date.now()): Promise<ShellSave | null> {
  const result = await readShellSave(nowMs);
  return result.status === 'loaded' ? result.save : null;
}

/**
 * Coalesced, single-flight, crash-proof autosave write.
 * Never throws or rejects on `NSCocoaErrorDomain Code=640` out-of-space or I/O errors.
 */
export async function saveShellSave(
  save: ShellSave,
  options?: { force?: boolean },
): Promise<PersistenceWriteResult> {
  const stamped: ShellSave = {
    ...save,
    savedAt: Date.now(),
  };

  pendingEntry = {
    save: stamped,
    epoch: storageEpoch,
    force: Boolean(options?.force),
  };

  if (!activeDrainPromise) {
    activeDrainPromise = drainSaveQueue();
  }

  return activeDrainPromise;
}

export async function clearShellSave(): Promise<boolean> {
  storageEpoch += 1;
  pendingEntry = null;
  lastWrittenFingerprint = null;
  consecutiveFailures = 0;
  lastErrorCode = null;
  nextRetryAtMs = 0;
  lastWarnedBackoffAtMs = -1;

  try {
    await AsyncStorage.removeItem(SAVE_KEY);
    return true;
  } catch (error) {
    const code = classifyStorageError(error);
    console.warn(
      `[EcoBite] Could not clear autosave file (${code}); continuing with fresh in-memory world.`,
    );
    return false;
  }
}

/** @deprecated Prefer loadShellSave — kept for tests/compat. */
export async function loadSession(): Promise<GameSessionSnapshot | null> {
  const save = await loadShellSave();
  return save?.session ?? null;
}

/** @deprecated Prefer saveShellSave */
export async function saveSession(
  session: GameSessionSnapshot,
): Promise<PersistenceWriteResult> {
  const existing = (await loadShellSave()) ?? createEmptyShellSave();
  const normalized = sanitizeGameSessionSnapshot(session);
  return saveShellSave({
    ...existing,
    session: normalized,
  });
}

export async function clearSession(): Promise<boolean> {
  return clearShellSave();
}
