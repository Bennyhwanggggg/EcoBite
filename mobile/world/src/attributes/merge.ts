import { ATTRIBUTE_KEYS, clampAttributeVector, type AttributeVector } from './types';

/** Clamp-merge attribute updates (diet / mock food / mock health). */
export function mergeAttributes(
  base: AttributeVector,
  patch: Partial<AttributeVector>,
): AttributeVector {
  return clampAttributeVector({ ...base, ...patch });
}

/**
 * Weighted blend of full attribute vectors (e.g. diet primary + mock overlays).
 * Weights are normalized; empty input returns `fallback`.
 */
export function blendAttributes(
  sources: readonly { vector: AttributeVector; weight: number }[],
  fallback: AttributeVector,
): AttributeVector {
  const usable = sources.filter((s) => s.weight > 0);
  if (usable.length === 0) return clampAttributeVector({ ...fallback });

  const total = usable.reduce((sum, s) => sum + s.weight, 0);
  const blended = { ...fallback };

  for (const key of ATTRIBUTE_KEYS) {
    blended[key] = usable.reduce(
      (sum, s) => sum + (s.vector[key] * s.weight) / total,
      0,
    );
  }

  return clampAttributeVector(blended);
}
