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

export function sanitizeMealLabel(raw: unknown, maxCodePoints = 120): string {
  if (typeof raw !== 'string') return '';
  // Strip ASCII control characters while preserving valid Unicode & emoji code points.
  const withoutControls = raw.replace(/[\u0000-\u001F\u007F]/g, ' ');
  const collapsed = withoutControls.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  const points = Array.from(collapsed);
  return points.length > maxCodePoints
    ? points.slice(0, maxCodePoints).join('')
    : collapsed;
}

export function normalizeDiet(shares: Partial<DietShares> | null | undefined): DietShares {
  const src = shares && typeof shares === 'object' ? shares : {};
  const cleaned: DietShares = {
    plants: 0,
    meat: 0,
    dairy: 0,
    seafood: 0,
    processed: 0,
  };
  let total = 0;
  for (const key of DIET_KEYS) {
    const rawVal = src[key];
    const value = typeof rawVal === 'number' && Number.isFinite(rawVal) ? Math.max(0, rawVal) : 0;
    cleaned[key] = value;
    total += value;
  }
  if (total <= 0 || !Number.isFinite(total)) {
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

export type ImpactBadgeSummary = {
  id: 'land' | 'water' | 'biodiversity' | 'lava';
  label: string;
  level: 'Low' | 'Moderate' | 'High';
  scorePct: number;
  favorable: boolean;
};

/** Read-only environment badges for a set of attributes (meal history summary and per-meal effect). */
export function buildImpactBadges(attrs: AttributeVector): ImpactBadgeSummary[] {
  const biodiversity = clamp01(
    attrs.recovery * 0.72 + (1 - attrs.trophicPressure) * 0.28,
  );
  const level3 = (v: number): 'Low' | 'Moderate' | 'High' =>
    v < 0.34 ? 'Low' : v < 0.58 ? 'Moderate' : 'High';

  return [
    {
      id: 'land',
      label: 'Land Use',
      level: level3(attrs.landIntensity),
      scorePct: Math.round(attrs.landIntensity * 100),
      favorable: attrs.landIntensity < 0.42,
    },
    {
      id: 'water',
      label: 'Water Draw',
      level: level3(attrs.waterDemand),
      scorePct: Math.round(attrs.waterDemand * 100),
      favorable: attrs.waterDemand < 0.42,
    },
    {
      id: 'biodiversity',
      label: 'Biodiversity',
      level: biodiversity >= 0.58 ? 'High' : biodiversity >= 0.38 ? 'Moderate' : 'Low',
      scorePct: Math.round(biodiversity * 100),
      favorable: biodiversity >= 0.48,
    },
    {
      id: 'lava',
      label: 'Carbon / Lava',
      level: level3(attrs.pollution),
      scorePct: Math.round(attrs.pollution * 100),
      favorable: attrs.pollution < 0.32,
    },
  ];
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
