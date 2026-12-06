import { buildImpactBadges, type ImpactBadgeSummary } from '../attributes/diet';
import { catalogFoodNames } from './foodCatalog';
import {
  computeMealImpacts,
  deriveEnvironment,
  MEAL_WINDOW_DAYS,
  mealWeight,
  type MealImpactBadge,
} from './mealModel';
import type { LegacyBaseline, MealRecord } from './types';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function formatClock(date: Date): string {
  const h24 = date.getHours();
  const mins = date.getMinutes();
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mins < 10 ? `0${mins}` : mins} ${period}`;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** "Today, 7:42 PM", "Yesterday, 12:10 PM", or "Sat 5 Dec, 12:10 PM" in the device's local time. */
export function formatMealTime(atMs: number, nowMs: number = Date.now()): string {
  const at = new Date(Number.isFinite(atMs) ? atMs : nowMs);
  const now = new Date(Number.isFinite(nowMs) ? nowMs : Date.now());
  if (!Number.isFinite(at.getTime())) return '';
  const dayDiff = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  const clock = formatClock(at);
  if (dayDiff === 0) return `Today, ${clock}`;
  if (dayDiff === 1) return `Yesterday, ${clock}`;
  const day = `${WEEKDAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}`;
  return at.getFullYear() === now.getFullYear()
    ? `${day}, ${clock}`
    : `${day} ${at.getFullYear()}, ${clock}`;
}

export type MealHistoryRow = {
  id: string;
  name: string;
  timeLabel: string;
  sourceLabel: 'Photo scan' | 'Manual entry';
  /** What the meal was counted as when that differs from its name. */
  countedAs: string | null;
  chips: string[];
  /** True when nothing matched and the meal counts as a neutral estimate. */
  isNeutralEstimate: boolean;
  impactBadges: MealImpactBadge[];
  /** How much the meal still counts, 0–100. Zero once it leaves the window. */
  weightPct: number;
  accessibilityLabel: string;
};

function describeImpact(badges: readonly MealImpactBadge[]): string {
  if (badges.length === 0) return 'No noticeable change to your world';
  return badges
    .map(
      (badge) =>
        `${badge.label} ${badge.deltaPct > 0 ? 'up' : 'down'} ${Math.abs(badge.deltaPct)} points, ${
          badge.favorable ? 'better' : 'worse'
        } for your world`,
    )
    .join('; ');
}

/** Rows for the meal history list, newest first. */
export function buildMealHistoryRows(
  meals: readonly MealRecord[],
  legacy: LegacyBaseline | null | undefined,
  nowMs: number = Date.now(),
): MealHistoryRow[] {
  const impacts = computeMealImpacts(meals, legacy);
  return meals
    .map((meal, index) => ({ meal, index }))
    // Newest first; meals logged in the same millisecond keep the later one on top.
    .sort((a, b) => b.meal.at - a.meal.at || b.index - a.index)
    .map(({ meal }) => {
      const sourceLabel = meal.source === 'photo' ? 'Photo scan' : 'Manual entry';
      const timeLabel = formatMealTime(meal.at, nowMs);
      const isNeutralEstimate = meal.match === 'neutral';
      const foodNames = catalogFoodNames(meal.foods).join(' + ');
      const countedAs = isNeutralEstimate
        ? 'a neutral estimate'
        : foodNames && foodNames.toLowerCase() !== meal.name.toLowerCase()
          ? foodNames
          : null;
      const impactBadges = impacts.get(meal.id)?.badges ?? [];
      const weightPct = Math.round(mealWeight(meal, nowMs) * 100);
      return {
        id: meal.id,
        name: meal.name,
        timeLabel,
        sourceLabel,
        countedAs,
        chips: meal.chips,
        isNeutralEstimate,
        impactBadges,
        weightPct,
        accessibilityLabel: `${meal.name}, ${timeLabel}, ${sourceLabel}${
          countedAs ? `, counted as ${countedAs}` : ''
        }. ${describeImpact(impactBadges)}.`,
      };
    });
}

export type EnvironmentSummary = {
  badges: ImpactBadgeSummary[];
  /** Meals inside the window that shape the world right now. */
  countedMeals: number;
  caption: string;
  /** Shown while a world carried over from the old diet settings still counts. */
  legacyNote: string | null;
};

/** Read-only summary of the environment the meal history produces right now. */
export function buildEnvironmentSummary(
  meals: readonly MealRecord[],
  legacy: LegacyBaseline | null | undefined,
  nowMs: number = Date.now(),
): EnvironmentSummary {
  const env = deriveEnvironment(meals, nowMs, legacy);
  const legacyPct = Math.round(env.legacyShare * 100);
  const caption =
    env.mealCount === 0
      ? meals.length === 0
        ? 'No meals yet, so your world sits at a neutral, balanced starting point.'
        : `No meals in the last ${MEAL_WINDOW_DAYS} days, so your world has eased back to its neutral starting point.`
      : `From ${env.mealCount} ${env.mealCount === 1 ? 'meal' : 'meals'} in the last ${MEAL_WINDOW_DAYS} days. Newer meals count more.`;
  return {
    badges: buildImpactBadges(env.attributes),
    countedMeals: env.mealCount,
    caption,
    legacyNote:
      legacyPct >= 5
        ? `Your earlier diet settings still shape about ${legacyPct}% of your world. They fade as you log meals.`
        : null,
  };
}
