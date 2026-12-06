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

/** Lush showcase attributes for the Homescreen live preview when no user save exists yet. */
export const PREVIEW_SHOWCASE_ATTRIBUTES: AttributeVector = {
  landIntensity: 0.18,
  waterDemand: 0.28,
  trophicPressure: 0.2,
  pollution: 0.06,
  recovery: 0.82,
  energy: 0.72,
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

/**
 * Reference diets. Not selectable in the app: `balanced` is the neutral
 * baseline for a world with no meal history, and the rest are test fixtures.
 * `livestock-heavy` keeps its key for compatibility with older saves and tests.
 */
export type DietPresetId =
  | 'plant-forward'
  | 'mediterranean'
  | 'balanced'
  | 'livestock-heavy'
  | 'extractive';

export const DIET_PRESETS: Record<DietPresetId, { shares: DietShares }> = {
  'plant-forward': {
    shares: { plants: 0.6, processed: 0.15, dairy: 0.1, seafood: 0.08, meat: 0.07 },
  },
  mediterranean: {
    shares: { plants: 0.48, processed: 0.16, dairy: 0.12, seafood: 0.16, meat: 0.08 },
  },
  balanced: {
    shares: { ...DEFAULT_DIET },
  },
  'livestock-heavy': {
    shares: { plants: 0.15, meat: 0.4, dairy: 0.2, seafood: 0.1, processed: 0.15 },
  },
  extractive: {
    shares: { plants: 0.08, meat: 0.36, dairy: 0.18, seafood: 0.12, processed: 0.26 },
  },
};
