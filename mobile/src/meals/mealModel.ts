import { buildImpactBadges, dietToAttributes, sanitizeMealLabel } from '../attributes/diet';
import { DEFAULT_DIET, type AttributeVector } from '../attributes/types';
import { sanitizeAttributeVector } from '../bridge/messages';
import { sanitizeMealNutrition } from './nutrition';
import type { LegacyBaseline, MealDraft, MealMatch, MealRecord, MealSource } from './types';

/**
 * Meal history → environment attributes.
 *
 * The environment is a weighted average of a neutral baseline and the meals
 * the player logged:
 *
 *   attributes = (BASELINE_WEIGHT × baseline + Σ wᵢ × mealᵢ) / (BASELINE_WEIGHT + Σ wᵢ)
 *   wᵢ = 0.5 ^ (ageDaysᵢ / MEAL_HALF_LIFE_DAYS)
 *
 * Only the newest MAX_WEIGHTED_MEALS meals logged within MEAL_WINDOW_DAYS count.
 * With no meals the result is the baseline, which is the balanced reference diet.
 * The world eases toward the result (see `applyDiet` in the world engine), so a
 * logged meal never snaps the scene.
 */
export const MEAL_HALF_LIFE_DAYS = 3;
export const MEAL_WINDOW_DAYS = 14;
export const MAX_WEIGHTED_MEALS = 30;
/** The baseline counts as much as this many meals eaten right now. */
export const BASELINE_WEIGHT = 2;
/** A carried-over pre-history world fades toward neutral with this half-life. */
export const LEGACY_HALF_LIFE_DAYS = 7;
/** Below this share the carried-over world no longer counts. */
export const LEGACY_MIN_FACTOR = 0.02;
/** Records kept on disk and shown in the history list. */
export const MEAL_HISTORY_LIMIT = 60;

const DAY_MS = 86_400_000;
const ATTRIBUTE_KEYS = [
  'landIntensity',
  'waterDemand',
  'trophicPressure',
  'pollution',
  'recovery',
  'energy',
] as const satisfies readonly (keyof AttributeVector)[];

/** The world with no meal history: the balanced reference diet. */
export const NEUTRAL_ATTRIBUTES: AttributeVector = Object.freeze(
  dietToAttributes(DEFAULT_DIET),
) as AttributeVector;

/** Clamp to [0, 1]; anything missing or non-finite falls back to the neutral value. */
function cleanAttributes(raw: unknown): AttributeVector {
  return sanitizeAttributeVector(raw, NEUTRAL_ATTRIBUTES);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function safeNow(nowMs: number): number {
  return Number.isFinite(nowMs) && nowMs >= 0 ? nowMs : Date.now();
}

/** Recency weight of one meal at `nowMs`. Zero once it leaves the window. */
export function mealWeight(meal: Pick<MealRecord, 'at'>, nowMs: number): number {
  const ageDays = Math.max(0, safeNow(nowMs) - meal.at) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > MEAL_WINDOW_DAYS) return 0;
  return Math.pow(0.5, ageDays / MEAL_HALF_LIFE_DAYS);
}

/** Share of the carried-over world that still counts at `nowMs`, in [0, 1]. */
export function legacyFactor(legacy: LegacyBaseline | null | undefined, nowMs: number): number {
  if (!legacy) return 0;
  const ageDays = Math.max(0, safeNow(nowMs) - legacy.migratedAt) / DAY_MS;
  const factor = Math.pow(0.5, ageDays / LEGACY_HALF_LIFE_DAYS);
  return Number.isFinite(factor) && factor >= LEGACY_MIN_FACTOR ? Math.min(1, factor) : 0;
}

/** Baseline the meals are averaged with: neutral, or neutral blended with a fading carried-over world. */
export function baselineAttributes(
  legacy: LegacyBaseline | null | undefined,
  nowMs: number,
): AttributeVector {
  const factor = legacyFactor(legacy, nowMs);
  if (!legacy || factor <= 0) return { ...NEUTRAL_ATTRIBUTES };
  const out = { ...NEUTRAL_ATTRIBUTES };
  for (const key of ATTRIBUTE_KEYS) {
    out[key] =
      NEUTRAL_ATTRIBUTES[key] + (legacy.attributes[key] - NEUTRAL_ATTRIBUTES[key]) * factor;
  }
  return cleanAttributes(out);
}

/** Meals that count at `nowMs`, newest first, at most MAX_WEIGHTED_MEALS. */
export function weightedMeals(
  meals: readonly MealRecord[],
  nowMs: number,
): { meal: MealRecord; weight: number }[] {
  const now = safeNow(nowMs);
  return [...meals]
    .filter((meal) => meal.at <= now)
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_WEIGHTED_MEALS)
    .map((meal) => ({ meal, weight: mealWeight(meal, now) }))
    .filter((entry) => entry.weight > 0);
}

export type DerivedEnvironment = {
  attributes: AttributeVector;
  /** Meals inside the window that contributed. */
  mealCount: number;
  /** Share of the result that comes from meals rather than the baseline, in [0, 1]. */
  mealShare: number;
  /** Share of the result that still comes from a carried-over pre-history world, in [0, 1]. */
  legacyShare: number;
};

/** The only source of environment attributes: meal history plus the baseline. */
export function deriveEnvironment(
  meals: readonly MealRecord[],
  nowMs: number,
  legacy?: LegacyBaseline | null,
): DerivedEnvironment {
  const now = safeNow(nowMs);
  const counted = weightedMeals(meals, now);
  const baseline = baselineAttributes(legacy, now);
  const mealWeightSum = counted.reduce((sum, entry) => sum + entry.weight, 0);
  const total = BASELINE_WEIGHT + mealWeightSum;

  const attributes = { ...baseline };
  for (const key of ATTRIBUTE_KEYS) {
    // Offsets from the baseline keep a neutral meal on a neutral world exactly neutral.
    let pull = 0;
    for (const { meal, weight } of counted) {
      const value = meal.attrs[key];
      if (Number.isFinite(value)) pull += weight * (value - baseline[key]);
    }
    attributes[key] = baseline[key] + pull / total;
  }

  return {
    attributes: cleanAttributes(attributes),
    mealCount: counted.length,
    mealShare: mealWeightSum / total,
    legacyShare: (BASELINE_WEIGHT / total) * legacyFactor(legacy, now),
  };
}

export function deriveEnvironmentAttributes(
  meals: readonly MealRecord[],
  nowMs: number,
  legacy?: LegacyBaseline | null,
): AttributeVector {
  return deriveEnvironment(meals, nowMs, legacy).attributes;
}

export type MealImpactBadge = {
  id: 'land' | 'water' | 'biodiversity' | 'lava';
  label: string;
  /** Change in the badge score, in percentage points. */
  deltaPct: number;
  /** True when the change is good for the world. */
  favorable: boolean;
};

export type MealImpact = {
  mealId: string;
  /** Change in each environment attribute when the meal was logged. */
  attributeDelta: AttributeVector;
  /** Badge changes worth showing (at least one percentage point), largest first. */
  badges: MealImpactBadge[];
};

const LOWER_IS_BETTER: Record<MealImpactBadge['id'], boolean> = {
  land: true,
  water: true,
  biodiversity: false,
  lava: true,
};

/** Effect of adding `meal` on top of `earlier` meals at the moment it is logged. */
export function previewMealImpact(
  earlier: readonly MealRecord[],
  meal: MealRecord,
  legacy?: LegacyBaseline | null,
): MealImpact {
  const before = deriveEnvironmentAttributes(earlier, meal.at, legacy);
  const after = deriveEnvironmentAttributes([...earlier, meal], meal.at, legacy);

  const attributeDelta = { ...NEUTRAL_ATTRIBUTES };
  for (const key of ATTRIBUTE_KEYS) attributeDelta[key] = after[key] - before[key];

  const beforeBadges = buildImpactBadges(before);
  const badges: MealImpactBadge[] = buildImpactBadges(after)
    .map((badge, index) => {
      const deltaPct = badge.scorePct - (beforeBadges[index]?.scorePct ?? badge.scorePct);
      return {
        id: badge.id,
        label: badge.label,
        deltaPct,
        favorable: LOWER_IS_BETTER[badge.id] ? deltaPct < 0 : deltaPct > 0,
      };
    })
    .filter((badge) => Math.abs(badge.deltaPct) >= 1)
    .sort((a, b) => Math.abs(b.deltaPct) - Math.abs(a.deltaPct));

  return { mealId: meal.id, attributeDelta, badges };
}

/** How each meal changed the environment when it was logged, keyed by meal id. */
export function computeMealImpacts(
  meals: readonly MealRecord[],
  legacy?: LegacyBaseline | null,
): Map<string, MealImpact> {
  const ordered = [...meals].sort((a, b) => a.at - b.at);
  const impacts = new Map<string, MealImpact>();
  ordered.forEach((meal, index) => {
    impacts.set(meal.id, previewMealImpact(ordered.slice(0, index), meal, legacy));
  });
  return impacts;
}

let mealSeq = 0;

function nextMealId(at: number): string {
  mealSeq = (mealSeq + 1) % 1_679_616;
  const noise = Math.floor(Math.random() * 1_679_616);
  return `meal-${at.toString(36)}-${mealSeq.toString(36)}${noise.toString(36)}`;
}

function sanitizeSource(raw: unknown): MealSource {
  return raw === 'photo' ? 'photo' : 'manual';
}

function sanitizeMatch(raw: unknown): MealMatch {
  return raw === 'model' || raw === 'picked' || raw === 'text' ? raw : 'neutral';
}

function sanitizeStringList(raw: unknown, maxItems: number, maxCodePoints: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const clean = sanitizeMealLabel(item, maxCodePoints);
    if (clean && !out.includes(clean)) out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

/** Stamp a draft into a record. Attributes are clamped; text is cleaned and capped. */
export function createMealRecord(draft: MealDraft, nowMs = Date.now()): MealRecord {
  const at = Math.floor(safeNow(nowMs));
  const chips = sanitizeStringList(draft.chips, 4, 40);
  const note = sanitizeMealLabel(draft.note, 120);
  const nutrition = sanitizeMealNutrition(draft.nutrition);
  const confidence =
    typeof draft.confidence === 'number' && Number.isFinite(draft.confidence)
      ? Math.min(1, Math.max(0, draft.confidence))
      : undefined;
  return {
    id: nextMealId(at),
    at,
    source: sanitizeSource(draft.source),
    name: sanitizeMealLabel(draft.name, 80) || chips[0] || 'Meal',
    foods: sanitizeStringList(draft.foods, 4, 64),
    chips,
    match: sanitizeMatch(draft.match),
    ...(note ? { note } : {}),
    ...(confidence !== undefined ? { confidence } : {}),
    ...(nutrition ? { nutrition } : {}),
    attrs: cleanAttributes(draft.attrs),
  };
}

/** Oldest first, capped to MEAL_HISTORY_LIMIT newest records. */
export function sortAndCapMeals(meals: readonly MealRecord[]): MealRecord[] {
  return [...meals].sort((a, b) => a.at - b.at).slice(-MEAL_HISTORY_LIMIT);
}

export function appendMeal(meals: readonly MealRecord[], meal: MealRecord): MealRecord[] {
  return sortAndCapMeals([...meals.filter((m) => m.id !== meal.id), meal]);
}

/** Replace what a logged meal was. Time, id, and how it was added stay the same. */
export function replaceMealFood(
  meals: readonly MealRecord[],
  mealId: string,
  draft: Pick<MealDraft, 'name' | 'foods' | 'chips' | 'attrs' | 'match'>,
): MealRecord[] {
  return meals.map((meal) => {
    if (meal.id !== mealId) return meal;
    // A meal the player described in their own words keeps those words as its name.
    const next = createMealRecord(
      {
        ...draft,
        name: meal.note || draft.name,
        source: meal.source,
        note: meal.note,
        nutrition: meal.nutrition,
      },
      meal.at,
    );
    return { ...next, id: meal.id, at: meal.at };
  });
}

export function removeMeal(meals: readonly MealRecord[], mealId: string): MealRecord[] {
  return meals.filter((meal) => meal.id !== mealId);
}

/**
 * Empty meal history for a new game instance. The reset path calls this so a
 * fresh world never inherits meals from the previous one.
 */
export function clearMealHistory(): MealRecord[] {
  return [];
}

/** Deep-sanitize persisted meal records. Never throws; drops anything unusable. */
export function sanitizeMealRecords(raw: unknown, nowMs = Date.now()): MealRecord[] {
  if (!Array.isArray(raw)) return [];
  const now = safeNow(nowMs);
  const seen = new Set<string>();
  const out: MealRecord[] = [];
  for (const item of raw.slice(-MEAL_HISTORY_LIMIT * 4)) {
    if (!isPlainRecord(item)) continue;
    const rawAt = item.at;
    if (typeof rawAt !== 'number' || !Number.isFinite(rawAt) || rawAt < 0) continue;
    // A clock rollback must not leave meals in the future.
    const at = Math.min(Math.floor(rawAt), now);
    const base = createMealRecord(
      {
        source: sanitizeSource(item.source),
        name: typeof item.name === 'string' ? item.name : '',
        foods: Array.isArray(item.foods) ? (item.foods as string[]) : [],
        chips: Array.isArray(item.chips) ? (item.chips as string[]) : [],
        match: sanitizeMatch(item.match),
        note: typeof item.note === 'string' ? item.note : undefined,
        confidence: typeof item.confidence === 'number' ? item.confidence : undefined,
        nutrition: sanitizeMealNutrition(item.nutrition),
        attrs: cleanAttributes(item.attrs),
      },
      at,
    );
    const id =
      typeof item.id === 'string' && item.id.length > 0 && item.id.length <= 64 && !seen.has(item.id)
        ? item.id
        : base.id;
    seen.add(id);
    out.push({ ...base, id, at });
  }
  return sortAndCapMeals(out);
}

export function sanitizeLegacyBaseline(raw: unknown, nowMs = Date.now()): LegacyBaseline | null {
  if (!isPlainRecord(raw) || !isPlainRecord(raw.attributes)) return null;
  const now = safeNow(nowMs);
  const migratedAt =
    typeof raw.migratedAt === 'number' && Number.isFinite(raw.migratedAt) && raw.migratedAt >= 0
      ? Math.min(raw.migratedAt, now)
      : now;
  const legacy: LegacyBaseline = {
    attributes: cleanAttributes(raw.attributes),
    migratedAt,
  };
  return legacyFactor(legacy, now) > 0 ? legacy : null;
}

/**
 * Carry a pre-history world over. Returns null when it already matches the
 * neutral world, so nothing needs to fade.
 */
export function legacyBaselineFromAttributes(
  attributes: AttributeVector,
  nowMs: number,
): LegacyBaseline | null {
  const clean = cleanAttributes(attributes);
  const differs = ATTRIBUTE_KEYS.some(
    (key) => Math.abs(clean[key] - NEUTRAL_ATTRIBUTES[key]) > 0.005,
  );
  return differs ? { attributes: clean, migratedAt: safeNow(nowMs) } : null;
}

export function maxAttributeDistance(a: AttributeVector, b: AttributeVector): number {
  let max = 0;
  for (const key of ATTRIBUTE_KEYS) max = Math.max(max, Math.abs(a[key] - b[key]));
  return max;
}
