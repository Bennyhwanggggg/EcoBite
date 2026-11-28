import { dietToAttributes, type DietShares, DEFAULT_DIET_SHARES } from './diet';
import { mergeAttributes } from './merge';
import {
  clampAttributeVector,
  DEFAULT_ATTRIBUTES,
  type AttributeVector,
} from './types';

/** Provider contract — sim/UI depend only on AttributeVector, never on ML/Health. */
export interface IAttributeProvider {
  readonly id: string;
  getAttributes(): AttributeVector;
}

/** Mulberry32 — tiny deterministic PRNG for mock providers. */
export function createSeededRng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Diet UI → attributes (MVP + forever). */
export class DietAttributeProvider implements IAttributeProvider {
  readonly id = 'diet';

  constructor(private shares: DietShares = { ...DEFAULT_DIET_SHARES }) {}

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

export type RandomAttributeKind = 'food' | 'health';

/**
 * MVP mock for food-photo and Health surfaces.
 * Optional seed makes results reproducible for tests / autosave replay.
 */
export class RandomAttributeProvider implements IAttributeProvider {
  readonly id: string;
  private readonly rng: () => number;
  private cached: AttributeVector | null = null;

  constructor(
    kind: RandomAttributeKind,
    seed?: number,
  ) {
    this.id = kind === 'food' ? 'random-food' : 'random-health';
    this.rng = createSeededRng(
      seed ?? (kind === 'food' ? 0xf00d_a11e : 0x11e1_7001),
    );
  }

  /** Generate (or return cached) random attributes biased by kind. */
  getAttributes(): AttributeVector {
    if (this.cached) return { ...this.cached };
    this.cached = this.roll();
    return { ...this.cached };
  }

  /** Force a new roll (e.g. user taps “analyze” again). */
  reroll(): AttributeVector {
    this.cached = this.roll();
    return { ...this.cached };
  }

  private roll(): AttributeVector {
    const r = () => this.rng();
    if (this.id === 'random-food') {
      return clampAttributeVector({
        landIntensity: 0.2 + r() * 0.6,
        waterDemand: 0.15 + r() * 0.55,
        trophicPressure: 0.1 + r() * 0.7,
        pollution: 0.05 + r() * 0.5,
        recovery: 0.1 + r() * 0.7,
        energy: 0.2 + r() * 0.5,
      });
    }
    // Health / exercise framing: higher energy + recovery, milder land pressure.
    return clampAttributeVector({
      landIntensity: 0.1 + r() * 0.35,
      waterDemand: 0.15 + r() * 0.4,
      trophicPressure: 0.05 + r() * 0.35,
      pollution: 0.05 + r() * 0.3,
      recovery: 0.35 + r() * 0.55,
      energy: 0.4 + r() * 0.55,
    });
  }
}

/**
 * Merge active providers into one AttributeVector.
 * Diet is the base; later providers overlay via merge (last-write on overlapping keys
 * from each provider's full vector — use {@link blendAttributes} for weighted mixes).
 */
export function resolveProviders(
  providers: readonly IAttributeProvider[],
  base: AttributeVector = DEFAULT_ATTRIBUTES,
): AttributeVector {
  return providers.reduce(
    (acc, provider) => mergeAttributes(acc, provider.getAttributes()),
    clampAttributeVector({ ...base }),
  );
}
