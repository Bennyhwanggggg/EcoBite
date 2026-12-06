import type { AttributeVector } from './types';
import { DEFAULT_ATTRIBUTES } from './types';

/** Only health is still simulated. Meals come from photos or manual entry, never a random roll. */
export type RandomAttributeKind = 'health';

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

/** Seeded mock exercise attributes for the simulated health sheet. */
export class RandomAttributeProvider {
  readonly id = 'random-health';
  private readonly rng: () => number;
  private cached: AttributeVector | null = null;

  constructor(_kind: RandomAttributeKind = 'health', seed?: number) {
    this.rng = createRng(seed ?? 0x11e1_7001);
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
  kind: RandomAttributeKind = 'health',
  seed = Date.now(),
): AttributeVector {
  return new RandomAttributeProvider(kind, seed).reroll();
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
