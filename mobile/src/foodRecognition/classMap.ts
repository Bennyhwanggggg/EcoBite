import plan from '../../assets/models/food101/plan.json';
import regionalDishes from './regionalDishes.json';

import { dietToAttributes, normalizeDiet } from '../attributes/diet';
import type { AttributeVector, DietShares } from '../attributes/types';
import { DIET_PRESETS } from '../attributes/types';

export const FOOD101_LABELS = plan.labels;

/** Minimum support for prefilling a dish in the review sheet. */
export const MIN_FOOD_CONFIDENCE = 0.3;

const PROFILES = {
  plant: {
    shares: { plants: 0.74, meat: 0.04, dairy: 0.05, seafood: 0.04, processed: 0.13 },
    chips: ['Leafy greens'],
  },
  plantDairy: {
    shares: { plants: 0.52, meat: 0.05, dairy: 0.28, seafood: 0.03, processed: 0.12 },
    chips: ['Leafy greens', 'Dairy'],
  },
  plantGrain: {
    shares: { plants: 0.42, meat: 0.06, dairy: 0.06, seafood: 0.04, processed: 0.42 },
    chips: ['Leafy greens', 'Whole grains'],
  },
  legume: {
    shares: { plants: 0.7, meat: 0.04, dairy: 0.04, seafood: 0.03, processed: 0.19 },
    chips: ['Legumes'],
  },
  grain: {
    shares: { plants: 0.18, meat: 0.08, dairy: 0.1, seafood: 0.04, processed: 0.6 },
    chips: ['Whole grains'],
  },
  creamyGrain: {
    shares: { plants: 0.16, meat: 0.06, dairy: 0.24, seafood: 0.04, processed: 0.5 },
    chips: ['Whole grains', 'Dairy'],
  },
  redMeat: {
    shares: { plants: 0.12, meat: 0.64, dairy: 0.06, seafood: 0.03, processed: 0.15 },
    chips: ['Red meat'],
  },
  poultry: {
    shares: { plants: 0.18, meat: 0.55, dairy: 0.06, seafood: 0.03, processed: 0.18 },
    chips: ['Poultry'],
  },
  poultryRich: {
    shares: { plants: 0.16, meat: 0.42, dairy: 0.12, seafood: 0.03, processed: 0.27 },
    chips: ['Poultry', 'Processed snack'],
  },
  fish: {
    shares: { plants: 0.16, meat: 0.04, dairy: 0.05, seafood: 0.6, processed: 0.15 },
    chips: ['Fish'],
  },
  fishDairy: {
    shares: { plants: 0.12, meat: 0.04, dairy: 0.22, seafood: 0.42, processed: 0.2 },
    chips: ['Fish', 'Dairy'],
  },
  fishGrain: {
    shares: { plants: 0.14, meat: 0.04, dairy: 0.04, seafood: 0.46, processed: 0.32 },
    chips: ['Fish', 'Whole grains'],
  },
  dairy: {
    shares: { plants: 0.12, meat: 0.05, dairy: 0.58, seafood: 0.03, processed: 0.22 },
    chips: ['Dairy'],
  },
  egg: {
    shares: { plants: 0.16, meat: 0.08, dairy: 0.48, seafood: 0.03, processed: 0.25 },
    chips: ['Dairy'],
  },
  dessert: {
    shares: { plants: 0.08, meat: 0.04, dairy: 0.14, seafood: 0.02, processed: 0.72 },
    chips: ['Processed snack'],
  },
  dessertFruit: {
    shares: { plants: 0.28, meat: 0.03, dairy: 0.1, seafood: 0.02, processed: 0.57 },
    chips: ['Fruit', 'Processed snack'],
  },
  dessertDairy: {
    shares: { plants: 0.08, meat: 0.03, dairy: 0.4, seafood: 0.02, processed: 0.47 },
    chips: ['Dairy', 'Processed snack'],
  },
  dessertNut: {
    shares: { plants: 0.22, meat: 0.03, dairy: 0.08, seafood: 0.02, processed: 0.65 },
    chips: ['Nuts', 'Processed snack'],
  },
  processed: {
    shares: { plants: 0.1, meat: 0.1, dairy: 0.1, seafood: 0.04, processed: 0.66 },
    chips: ['Processed snack'],
  },
  cheeseSnack: {
    shares: { plants: 0.1, meat: 0.12, dairy: 0.28, seafood: 0.02, processed: 0.48 },
    chips: ['Dairy', 'Processed snack'],
  },
  gravySnack: {
    shares: { plants: 0.08, meat: 0.22, dairy: 0.24, seafood: 0.02, processed: 0.44 },
    chips: ['Processed snack', 'Dairy'],
  },
  mixedMeat: {
    shares: { plants: 0.2, meat: 0.34, dairy: 0.1, seafood: 0.06, processed: 0.3 },
    chips: ['Red meat', 'Whole grains'],
  },
  meatDairy: {
    shares: { plants: 0.12, meat: 0.32, dairy: 0.22, seafood: 0.03, processed: 0.31 },
    chips: ['Red meat', 'Dairy'],
  },
  carbonara: {
    shares: { plants: 0.1, meat: 0.28, dairy: 0.26, seafood: 0.02, processed: 0.34 },
    chips: ['Dairy', 'Processed snack'],
  },
} as const satisfies Record<string, { shares: DietShares; chips: readonly string[] }>;

export type FoodProfileId = keyof typeof PROFILES;
type ProfileId = FoodProfileId;

export function isFoodProfileId(value: unknown): value is FoodProfileId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PROFILES, value);
}

/** Food-group shares and group chips for one profile. Shared by photo scan and manual entry. */
export function foodProfile(profileId: FoodProfileId): { shares: DietShares; chips: string[] } {
  const profile = PROFILES[profileId];
  return { shares: normalizeDiet(profile.shares), chips: [...profile.chips] };
}

export function foodClassProfileId(label: string): FoodProfileId | null {
  if (Object.prototype.hasOwnProperty.call(CLASS_PROFILES, label)) return CLASS_PROFILES[label]!;
  const profile = regionalDish(label)?.[0];
  return isFoodProfileId(profile) ? profile : null;
}

export function regionalDish(label: string): string[] | undefined {
  if (Object.prototype.hasOwnProperty.call(regionalDishes, label)) {
    return regionalDishes[label as keyof typeof regionalDishes];
  }
}

const CLASS_PROFILES: Record<string, ProfileId> = {
  apple_pie: 'dessertFruit',
  baby_back_ribs: 'redMeat',
  baklava: 'dessertNut',
  beef_carpaccio: 'redMeat',
  beef_tartare: 'redMeat',
  beet_salad: 'plant',
  beignets: 'dessert',
  bibimbap: 'mixedMeat',
  bread_pudding: 'dessert',
  breakfast_burrito: 'poultryRich',
  bruschetta: 'plantGrain',
  caesar_salad: 'plantDairy',
  cannoli: 'dessertDairy',
  caprese_salad: 'plantDairy',
  carrot_cake: 'dessert',
  ceviche: 'fish',
  cheesecake: 'dessertDairy',
  cheese_plate: 'dairy',
  chicken_curry: 'poultry',
  chicken_quesadilla: 'poultryRich',
  chicken_wings: 'poultry',
  chocolate_cake: 'dessert',
  chocolate_mousse: 'dessertDairy',
  churros: 'dessert',
  clam_chowder: 'fishDairy',
  club_sandwich: 'poultryRich',
  crab_cakes: 'fish',
  creme_brulee: 'dessertDairy',
  croque_madame: 'poultryRich',
  cup_cakes: 'dessert',
  deviled_eggs: 'egg',
  donuts: 'dessert',
  dumplings: 'mixedMeat',
  edamame: 'legume',
  eggs_benedict: 'egg',
  escargots: 'redMeat',
  falafel: 'legume',
  filet_mignon: 'redMeat',
  fish_and_chips: 'fishGrain',
  foie_gras: 'poultry',
  french_fries: 'processed',
  french_onion_soup: 'plantDairy',
  french_toast: 'dessert',
  fried_calamari: 'fish',
  fried_rice: 'mixedMeat',
  frozen_yogurt: 'dessertDairy',
  garlic_bread: 'grain',
  gnocchi: 'grain',
  greek_salad: 'plant',
  grilled_cheese_sandwich: 'dairy',
  grilled_salmon: 'fish',
  guacamole: 'plant',
  gyoza: 'mixedMeat',
  hamburger: 'redMeat',
  hot_and_sour_soup: 'mixedMeat',
  hot_dog: 'redMeat',
  huevos_rancheros: 'egg',
  hummus: 'legume',
  ice_cream: 'dessertDairy',
  lasagna: 'meatDairy',
  lobster_bisque: 'fishDairy',
  lobster_roll_sandwich: 'fishGrain',
  macaroni_and_cheese: 'dairy',
  macarons: 'dessert',
  miso_soup: 'plant',
  mussels: 'fish',
  nachos: 'cheeseSnack',
  omelette: 'egg',
  onion_rings: 'processed',
  oysters: 'fish',
  pad_thai: 'fishGrain',
  paella: 'fishGrain',
  pancakes: 'dessert',
  panna_cotta: 'dessertDairy',
  peking_duck: 'poultry',
  pho: 'mixedMeat',
  pizza: 'cheeseSnack',
  pork_chop: 'redMeat',
  poutine: 'gravySnack',
  prime_rib: 'redMeat',
  pulled_pork_sandwich: 'redMeat',
  ramen: 'mixedMeat',
  ravioli: 'meatDairy',
  red_velvet_cake: 'dessert',
  risotto: 'creamyGrain',
  samosa: 'plantGrain',
  sashimi: 'fish',
  scallops: 'fish',
  seaweed_salad: 'plant',
  shrimp_and_grits: 'fishGrain',
  spaghetti_bolognese: 'meatDairy',
  spaghetti_carbonara: 'carbonara',
  spring_rolls: 'plantGrain',
  steak: 'redMeat',
  strawberry_shortcake: 'dessertFruit',
  sushi: 'fishGrain',
  tacos: 'mixedMeat',
  takoyaki: 'fish',
  tiramisu: 'dessertDairy',
  tuna_tartare: 'fish',
  waffles: 'dessert',
};

export type MappedFoodClass = {
  label: string;
  displayName: string;
  shares: DietShares;
  attrs: AttributeVector;
  chips: string[];
};

export function foodClassDisplayName(label: string): string {
  return label
    .split('_')
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function attributesForFoodClass(label: string): MappedFoodClass | null {
  const profileId = foodClassProfileId(label);
  if (!profileId) return null;
  const profile = PROFILES[profileId];
  const shares = normalizeDiet(profile.shares);
  const displayName = foodClassDisplayName(label);
  const chips = [displayName, ...profile.chips].filter(
    (chip, index, all) => chip.length > 0 && all.indexOf(chip) === index,
  );
  return {
    label,
    displayName,
    shares,
    attrs: dietToAttributes(shares),
    chips: chips.slice(0, 3),
  };
}

/** Stable neutral meal used when recognition cannot be trusted. Independent of any URI. */
export function unrecognizedMealAttributes(): AttributeVector {
  return dietToAttributes(DIET_PRESETS.balanced.shares);
}

export const UNRECOGNIZED_MEAL_CHIPS = ['Unrecognized meal'] as const;

export function listMappedFoodLabels(): string[] {
  return [...Object.keys(CLASS_PROFILES), ...Object.keys(regionalDishes)];
}
