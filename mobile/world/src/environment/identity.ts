/**
 * A stable fingerprint of an environment's seed-fixed landforms. Two worlds
 * with the same fingerprint have the same continents, mountains, lakes and
 * vents, whatever their current diet-driven cover.
 */
import { globeElevation, sampleGlobeLandform } from './globe';
import { normalizeGeneratorVersion } from './rules';

export type EnvironmentIdentity = {
  seed: number;
  generatorVersion: number;
  /** Hash of the landforms this seed and generator produce. */
  fingerprint: string;
};

function mix(hash: number, value: number): number {
  return Math.imul(hash ^ (Math.round(value * 4096) | 0), 16777619) >>> 0;
}

/**
 * Fingerprint for a seed and generator version, optionally folding in the home
 * patch's own static heights so the hash covers both the globe and the patch.
 */
export function environmentFingerprint(
  seed: number,
  generatorVersion: number,
  homeBaseHeights?: ArrayLike<number>,
): EnvironmentIdentity {
  const version = normalizeGeneratorVersion(generatorVersion);
  let hash = mix(2166136261, version);
  hash = mix(hash, seed >>> 0);
  // A coarse lattice of directions is enough to tell two planets apart.
  const steps = 14;
  for (let a = 0; a < steps; a += 1) {
    const y = 1 - (2 * (a + 0.5)) / steps;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    for (let b = 0; b < steps * 2; b += 1) {
      const phi = (b / (steps * 2)) * Math.PI * 2;
      const land = sampleGlobeLandform(seed, Math.cos(phi) * r, y, Math.sin(phi) * r);
      hash = mix(hash, globeElevation(land, 0).simElev);
      hash = mix(hash, land.volcanic);
    }
  }
  if (homeBaseHeights) {
    for (let i = 0; i < homeBaseHeights.length; i += 1) hash = mix(hash, homeBaseHeights[i]!);
  }
  return {
    seed: seed >>> 0,
    generatorVersion: version,
    fingerprint: hash.toString(16).padStart(8, '0'),
  };
}
