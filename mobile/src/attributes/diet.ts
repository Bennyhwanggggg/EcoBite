import type { AttributeVector, DietShares } from './types';

/**
 * Shell mirror of world `normalizeDietShares` / `dietToAttributes`
 * (DietAttributeProvider). Keep formulas aligned with
 * `mobile/world/src/attributes/diet.ts`.
 */

const DIET_KEYS = [
  'plants',
  'meat',
  'dairy',
  'seafood',
  'processed',
] as const satisfies readonly (keyof DietShares)[];

export function normalizeDiet(shares: DietShares): DietShares {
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

export function dietToAttributes(shares: DietShares): AttributeVector {
  const d = normalizeDiet(shares);
  const animalShare = d.meat + d.dairy + d.seafood;

  return {
    landIntensity: clamp01(0.15 + animalShare * 0.55 + d.processed * 0.25),
    waterDemand: clamp01(0.2 + d.dairy * 0.35 + d.meat * 0.25 + d.plants * 0.15),
    trophicPressure: clamp01(
      0.1 + d.meat * 0.55 + d.seafood * 0.25 + d.processed * 0.15,
    ),
    pollution: clamp01(0.08 + d.processed * 0.55 + d.meat * 0.25 + d.dairy * 0.1),
    recovery: clamp01(0.15 + d.plants * 0.65 + d.seafood * 0.1 - d.processed * 0.2),
    energy: clamp01(0.35 + d.plants * 0.25 + animalShare * 0.15),
  };
}

/** Thin DietAttributeProvider stand-in for the RN shell. */
export class DietAttributeProvider {
  readonly id = 'diet';

  constructor(private shares: DietShares) {}

  setShares(shares: DietShares): void {
    this.shares = shares;
  }

  getShares(): DietShares {
    return { ...this.shares };
  }

  getAttributes(): AttributeVector {
    return dietToAttributes(this.shares);
  }
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}
