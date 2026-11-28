import { clampAttributeVector, type AttributeVector } from './types';

/**
 * Diet food-group shares (≥5 groups). Values need not sum to 1 —
 * {@link normalizeDietShares} handles that before mapping.
 */
export type DietShares = {
  plants: number;
  meat: number;
  dairy: number;
  seafood: number;
  processed: number;
};

export const DEFAULT_DIET_SHARES: DietShares = {
  plants: 0.4,
  meat: 0.2,
  dairy: 0.15,
  seafood: 0.1,
  processed: 0.15,
};

const DIET_KEYS = [
  'plants',
  'meat',
  'dairy',
  'seafood',
  'processed',
] as const satisfies readonly (keyof DietShares)[];

/** Normalize shares to sum 1 (uniform fallback if all zero/invalid). */
export function normalizeDietShares(shares: DietShares): DietShares {
  const cleaned = { ...shares };
  let total = 0;
  for (const key of DIET_KEYS) {
    const value = Number.isFinite(cleaned[key]) ? Math.max(0, cleaned[key]) : 0;
    cleaned[key] = value;
    total += value;
  }
  if (total <= 0) {
    const even = 1 / DIET_KEYS.length;
    for (const key of DIET_KEYS) cleaned[key] = even;
    return cleaned;
  }
  for (const key of DIET_KEYS) cleaned[key] /= total;
  return cleaned;
}

/**
 * Deterministic diet → AttributeVector map (PRD §2.8).
 * Plant-forward diets raise recovery; meat/processed raise land + trophic + pollution.
 */
export function dietToAttributes(shares: DietShares): AttributeVector {
  const d = normalizeDietShares(shares);
  const animalShare = d.meat + d.dairy + d.seafood;

  return clampAttributeVector({
    landIntensity: 0.15 + animalShare * 0.55 + d.processed * 0.25,
    waterDemand: 0.2 + d.dairy * 0.35 + d.meat * 0.25 + d.plants * 0.15,
    trophicPressure: 0.1 + d.meat * 0.55 + d.seafood * 0.25 + d.processed * 0.15,
    pollution: 0.08 + d.processed * 0.55 + d.meat * 0.25 + d.dairy * 0.1,
    recovery: 0.15 + d.plants * 0.65 + d.seafood * 0.1 - d.processed * 0.2,
    energy: 0.35 + d.plants * 0.25 + animalShare * 0.15,
  });
}
