import type { AttributeVector } from './types';
import { DEFAULT_ATTRIBUTES } from './types';

export type RandomAttributeKind = 'food' | 'health';

/** Mulberry32 — matches world `createSeededRng`. */
export function createRng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Shell mirror of world `RandomAttributeProvider` for food / health mocks.
 */
export class RandomAttributeProvider {
  readonly id: string;
  private readonly rng: () => number;
  private cached: AttributeVector | null = null;

  constructor(kind: RandomAttributeKind, seed?: number) {
    this.id = kind === 'food' ? 'random-food' : 'random-health';
    this.rng = createRng(seed ?? (kind === 'food' ? 0xf00d_a11e : 0x11e1_7001));
  }

  getAttributes(): AttributeVector {
    if (this.cached) return { ...this.cached };
    this.cached = this.roll();
    return { ...this.cached };
  }

  reroll(): AttributeVector {
    this.cached = this.roll();
    return { ...this.cached };
  }

  private roll(): AttributeVector {
    const r = this.rng;
    if (this.id === 'random-food') {
      return {
        landIntensity: clamp01(0.2 + r() * 0.6),
        waterDemand: clamp01(0.15 + r() * 0.55),
        trophicPressure: clamp01(0.1 + r() * 0.7),
        pollution: clamp01(0.05 + r() * 0.5),
        recovery: clamp01(0.1 + r() * 0.7),
        energy: clamp01(0.2 + r() * 0.5),
      };
    }
    return {
      landIntensity: clamp01(0.1 + r() * 0.35),
      waterDemand: clamp01(0.15 + r() * 0.4),
      trophicPressure: clamp01(0.05 + r() * 0.35),
      pollution: clamp01(0.05 + r() * 0.3),
      recovery: clamp01(0.35 + r() * 0.55),
      energy: clamp01(0.4 + r() * 0.55),
    };
  }
}

/** Convenience for one-shot rolls (UI buttons). */
export function randomAttributes(
  kind: RandomAttributeKind,
  seed = Date.now(),
): AttributeVector {
  return new RandomAttributeProvider(kind, seed).reroll();
}

export function randomFoodChips(seed = Date.now()): string[] {
  const pool = [
    'Leafy greens',
    'Whole grains',
    'Legumes',
    'Dairy',
    'Poultry',
    'Red meat',
    'Fish',
    'Fruit',
    'Processed snack',
    'Nuts',
  ];
  const rnd = createRng(seed);
  const count = 2 + Math.floor(rnd() * 3);
  const picked: string[] = [];
  const remaining = [...pool];
  for (let i = 0; i < count && remaining.length; i += 1) {
    const idx = Math.floor(rnd() * remaining.length);
    picked.push(remaining.splice(idx, 1)[0]!);
  }
  return picked;
}

export function formatAttributeLabel(key: keyof AttributeVector): string {
  const labels: Record<keyof AttributeVector, string> = {
    landIntensity: 'Land intensity',
    waterDemand: 'Water demand',
    trophicPressure: 'Trophic pressure',
    pollution: 'Pollution',
    recovery: 'Recovery',
    energy: 'Energy',
  };
  return labels[key];
}

export function mergeWithDefaults(patch: Partial<AttributeVector>): AttributeVector {
  return {
    ...DEFAULT_ATTRIBUTES,
    ...patch,
  };
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}
