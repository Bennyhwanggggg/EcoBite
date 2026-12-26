import type { AttributeVector } from '../attributes/types';
import type { MealNutrition } from './nutrition';

/** How a meal entered the history. */
export type MealSource = 'photo' | 'manual';

/**
 * How the food behind a meal was identified:
 * - `model`: the on-device photo model recognized it.
 * - `picked`: the player chose it from the food list (manual entry or a correction).
 * - `text`: matched from the words the player typed.
 * - `neutral`: nothing matched, so the meal counts as a neutral estimate.
 */
export type MealMatch = 'model' | 'picked' | 'text' | 'neutral';

export type MealRecord = {
  id: string;
  /** Epoch milliseconds when the meal was logged. */
  at: number;
  source: MealSource;
  /** What it was, e.g. "Grilled Salmon" or "Chicken Curry + Greek Salad". */
  name: string;
  /** Catalog food ids behind the attributes. Empty for a neutral estimate. */
  foods: string[];
  /** Food-group tags shown under the name. */
  chips: string[];
  match: MealMatch;
  /** The player's own words for a manual entry. */
  note?: string;
  /** Photo model confidence in [0, 1] when the meal came from a scan. */
  confidence?: number;
  /** Optional amounts entered by the player for the whole meal. */
  nutrition?: MealNutrition;
  /** Environment attributes of this meal on its own. */
  attrs: AttributeVector;
};

/** What a new meal needs before it is stamped with an id and a time. */
export type MealDraft = Omit<MealRecord, 'id' | 'at'>;

/**
 * Attributes carried over from a save made before meal history existed
 * (diet sliders, presets, and mock scans). Fades out over time.
 */
export type LegacyBaseline = {
  attributes: AttributeVector;
  migratedAt: number;
};
