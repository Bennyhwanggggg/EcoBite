import { mergeAttributes } from '../attributes/merge';
import { createRng } from '../attributes/random';
import { DEFAULT_ATTRIBUTES, type AttributeVector } from '../attributes/types';

export type HealthActivityCategoryId = 'movement' | 'heart' | 'recovery';

export type RawHealthMetricsInput = {
  steps?: unknown;
  sleepHours?: unknown;
  workoutMinutes?: unknown;
  category?: unknown;
};

export type SanitizedHealthMetrics = {
  steps: number;
  sleepHours: number;
  workoutMinutes: number;
  category: HealthActivityCategoryId;
  vitalityScore: number;
  attributes: AttributeVector;
};

export type HealthSyncOutcome =
  | {
      status: 'ok';
      metrics: SanitizedHealthMetrics;
    }
  | {
      status: 'permission_denied';
      message: string;
    }
  | {
      status: 'error';
      message: string;
    };

export type HealthSyncAdapter = {
  syncHealth: (
    seed?: number,
    categoryHint?: HealthActivityCategoryId,
  ) => Promise<HealthSyncOutcome>;
};

function clampFinite(
  raw: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, raw));
}

function sanitizeCategory(raw: unknown): HealthActivityCategoryId {
  if (raw === 'movement' || raw === 'heart' || raw === 'recovery') {
    return raw;
  }
  return 'movement';
}

/**
 * Deterministic, NaN-proof conversion from raw mobile health telemetry
 * (`0` / negative / `1e9` / `NaN` / `Infinity` steps, sleep, workouts)
 * into bounded display metrics and biosphere `AttributeVector`.
 */
export function sanitizeHealthMetrics(
  raw: RawHealthMetricsInput | null | undefined,
): SanitizedHealthMetrics {
  const input = raw && typeof raw === 'object' ? raw : {};
  const steps = Math.round(clampFinite(input.steps, 0, 200_000, 0));
  const sleepHours =
    Math.round(clampFinite(input.sleepHours, 0, 24, 0) * 10) / 10;
  const workoutMinutes = Math.round(
    clampFinite(input.workoutMinutes, 0, 1_440, 0),
  );
  const category = sanitizeCategory(input.category);

  const stepFactor = Math.min(1, steps / 10_500);
  const sleepOptimal = 1 - Math.min(1, Math.abs(sleepHours - 7.8) / 7.8);
  const workoutFactor = Math.min(1, workoutMinutes / 60);

  const catEnergyBoost =
    category === 'heart' ? 0.1 : category === 'movement' ? 0.06 : 0.02;
  const catRecoveryBoost =
    category === 'recovery' ? 0.12 : category === 'movement' ? 0.05 : 0.03;

  const energy = Math.min(
    1,
    Math.max(
      0,
      0.32 + stepFactor * 0.3 + workoutFactor * 0.28 + catEnergyBoost,
    ),
  );
  const recovery = Math.min(
    1,
    Math.max(
      0,
      0.3 + sleepOptimal * 0.34 + workoutFactor * 0.2 + stepFactor * 0.08 + catRecoveryBoost,
    ),
  );
  const waterDemand = Math.min(
    1,
    Math.max(0, 0.18 + workoutFactor * 0.26 + stepFactor * 0.1),
  );
  const landIntensity = Math.min(
    1,
    Math.max(0, 0.14 + (1 - stepFactor) * 0.12),
  );
  const trophicPressure = Math.min(
    1,
    Math.max(0, 0.12 + workoutFactor * 0.1),
  );
  const pollution = Math.min(
    1,
    Math.max(0, 0.06 + (1 - recovery) * 0.12),
  );

  const attributes = mergeAttributes(DEFAULT_ATTRIBUTES, {
    energy,
    recovery,
    waterDemand,
    landIntensity,
    trophicPressure,
    pollution,
  });

  const vitalityScore = Math.max(
    10,
    Math.min(100, Math.round(35 + recovery * 38 + energy * 27)),
  );

  return {
    steps,
    sleepHours,
    workoutMinutes,
    category,
    vitalityScore,
    attributes,
  };
}

export function createDefaultHealthSyncAdapter(options?: {
  delayMs?: number;
}): HealthSyncAdapter {
  const delayMs = Math.max(0, Math.min(2_000, options?.delayMs ?? 80));

  return {
    syncHealth: async (seed = Date.now(), categoryHint = 'movement') => {
      if (delayMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, delayMs);
        });
      }
      const rng = createRng(Number.isFinite(seed) ? seed >>> 0 : 0x11e1_7001);
      const steps = Math.round(4_200 + rng() * 7_800);
      const sleepHours = Math.round((6.4 + rng() * 2.4) * 10) / 10;
      const workoutMinutes = Math.round(18 + rng() * 48);
      return {
        status: 'ok',
        metrics: sanitizeHealthMetrics({
          steps,
          sleepHours,
          workoutMinutes,
          category: categoryHint,
        }),
      };
    },
  };
}

export const defaultHealthSyncAdapter: HealthSyncAdapter =
  createDefaultHealthSyncAdapter();

/**
 * Execute health sync without ever throwing or producing unhandled rejections.
 */
export async function runHealthSyncSafely(
  adapter: HealthSyncAdapter,
  options?: { seed?: number; category?: HealthActivityCategoryId },
): Promise<HealthSyncOutcome> {
  try {
    const seed = Number.isFinite(options?.seed) ? options!.seed! : Date.now();
    const outcome = await adapter.syncHealth(seed, options?.category);
    if (!outcome || typeof outcome !== 'object' || typeof outcome.status !== 'string') {
      return {
        status: 'error',
        message: 'Health sync returned an invalid payload. Simulated workout values remain active.',
      };
    }

    if (outcome.status === 'ok') {
      return {
        status: 'ok',
        metrics: sanitizeHealthMetrics(outcome.metrics),
      };
    }

    if (outcome.status === 'permission_denied') {
      return {
        status: 'permission_denied',
        message:
          typeof outcome.message === 'string' && outcome.message.trim().length > 0
            ? outcome.message
            : 'Health permissions are turned off. Simulated activity presets remain available.',
      };
    }

    return {
      status: 'error',
      message:
        typeof outcome.message === 'string' && outcome.message.trim().length > 0
          ? outcome.message
          : 'Could not read health data right now. Simulated activity presets remain available.',
    };
  } catch {
    return {
      status: 'error',
      message: 'Health sync encountered a device error. Simulated activity presets remain available.',
    };
  }
}
