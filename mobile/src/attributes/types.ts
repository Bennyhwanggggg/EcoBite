/**
 * Shell-side attribute + diet types — kept in sync with
 * `mobile/world/src/attributes` public API (DietShares ≥5 groups).
 */

export type AttributeVector = {
  landIntensity: number;
  waterDemand: number;
  trophicPressure: number;
  pollution: number;
  recovery: number;
  energy: number;
};

export const DEFAULT_ATTRIBUTES: AttributeVector = {
  landIntensity: 0.35,
  waterDemand: 0.4,
  trophicPressure: 0.3,
  pollution: 0.15,
  recovery: 0.45,
  energy: 0.5,
};

/** Matches world `DietShares` (≥5 food groups). */
export type DietShares = {
  plants: number;
  meat: number;
  dairy: number;
  seafood: number;
  processed: number;
};

export const DEFAULT_DIET: DietShares = {
  plants: 0.4,
  meat: 0.2,
  dairy: 0.15,
  seafood: 0.1,
  processed: 0.15,
};

export const FOOD_GROUPS: { key: keyof DietShares; label: string }[] = [
  { key: 'plants', label: 'Plants & veggies' },
  { key: 'meat', label: 'Meat' },
  { key: 'dairy', label: 'Dairy' },
  { key: 'seafood', label: 'Seafood' },
  { key: 'processed', label: 'Processed' },
];

export type DietPresetId = 'plant-forward' | 'balanced' | 'livestock-heavy';

export const DIET_PRESETS: Record<DietPresetId, { label: string; shares: DietShares }> = {
  'plant-forward': {
    label: 'Plant-forward',
    shares: {
      plants: 0.55,
      meat: 0.1,
      dairy: 0.12,
      seafood: 0.08,
      processed: 0.15,
    },
  },
  balanced: {
    label: 'Balanced',
    shares: { ...DEFAULT_DIET },
  },
  'livestock-heavy': {
    label: 'Livestock-heavy',
    shares: {
      plants: 0.15,
      meat: 0.4,
      dairy: 0.2,
      seafood: 0.1,
      processed: 0.15,
    },
  },
};
