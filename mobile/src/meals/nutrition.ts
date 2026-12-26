export const NUTRIENT_FIELDS = [
  { key: 'caloriesKcal', label: 'Energy (kcal)' },
  { key: 'proteinG', label: 'Protein (g)' },
  { key: 'carbohydratesG', label: 'Carbohydrates (g)' },
  { key: 'fatG', label: 'Fat (g)' },
  { key: 'fiberG', label: 'Fiber (g)' },
] as const;

export type MealNutrition = Partial<Record<(typeof NUTRIENT_FIELDS)[number]['key'], number>>;

export const MAX_NUTRIENT_VALUE = 99_999;

export function sanitizeMealNutrition(raw: unknown): MealNutrition | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const values = raw as Record<string, unknown>;
  const nutrition: MealNutrition = {};
  for (const { key } of NUTRIENT_FIELDS) {
    const value = values[key];
    if (typeof value === 'number' && value >= 0 && value <= MAX_NUTRIENT_VALUE) {
      nutrition[key] = value;
    }
  }
  return Object.keys(nutrition).length ? nutrition : undefined;
}
