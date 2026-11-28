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

export type FoodGroupMeta = {
  key: keyof DietShares;
  label: string;
  subtitle: string;
  accent: string;
  badgeTone: 'leaf' | 'energy' | 'protein' | 'water';
};

export const FOOD_GROUPS: FoodGroupMeta[] = [
  {
    key: 'plants',
    label: 'Plants & Legumes',
    subtitle: 'Vegetables, beans, fruits & nuts',
    accent: '#2F6B4F',
    badgeTone: 'leaf',
  },
  {
    key: 'processed',
    label: 'Grains & Processed',
    subtitle: 'Starches, cereals & packaged snacks',
    accent: '#C98A3B',
    badgeTone: 'energy',
  },
  {
    key: 'dairy',
    label: 'Dairy & Eggs',
    subtitle: 'Milk, cheese, yogurt & pasture eggs',
    accent: '#B85D43',
    badgeTone: 'protein',
  },
  {
    key: 'seafood',
    label: 'Fish & Seafood',
    subtitle: 'Freshwater & coastal catch',
    accent: '#3A8BB8',
    badgeTone: 'water',
  },
  {
    key: 'meat',
    label: 'Red Meat & Poultry',
    subtitle: 'Grazing livestock & poultry share',
    accent: '#8B543C',
    badgeTone: 'protein',
  },
];

/**
 * Five presets aligned with Visual Design Pack (`livestock-heavy` key preserved
 * for backwards compatibility and displayed as "High-Meat").
 */
export type DietPresetId =
  | 'plant-forward'
  | 'mediterranean'
  | 'balanced'
  | 'livestock-heavy'
  | 'extractive';

export const DIET_PRESET_ORDER: DietPresetId[] = [
  'plant-forward',
  'mediterranean',
  'balanced',
  'livestock-heavy',
  'extractive',
];

export const DIET_PRESETS: Record<
  DietPresetId,
  { label: string; tagline: string; shares: DietShares }
> = {
  'plant-forward': {
    label: 'Plant-Forward',
    tagline: 'Lush canopy & booming wildlife',
    shares: {
      plants: 0.6,
      processed: 0.15,
      dairy: 0.1,
      seafood: 0.08,
      meat: 0.07,
    },
  },
  mediterranean: {
    label: 'Mediterranean',
    tagline: 'Rich greens, olive & light coastal catch',
    shares: {
      plants: 0.48,
      processed: 0.16,
      dairy: 0.12,
      seafood: 0.16,
      meat: 0.08,
    },
  },
  balanced: {
    label: 'Balanced',
    tagline: 'Moderate mixed-diet footprint',
    shares: { ...DEFAULT_DIET },
  },
  'livestock-heavy': {
    label: 'High-Meat',
    tagline: 'Heavy pasture & predator pressure',
    shares: {
      plants: 0.15,
      meat: 0.4,
      dairy: 0.2,
      seafood: 0.1,
      processed: 0.15,
    },
  },
  extractive: {
    label: 'Extractive',
    tagline: 'Ultra-processed & intense resource draw',
    shares: {
      plants: 0.08,
      meat: 0.36,
      dairy: 0.18,
      seafood: 0.12,
      processed: 0.26,
    },
  },
};
