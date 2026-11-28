import type { AttributeVector } from './types';

/** Clamp-merge attribute updates (diet / mock food / mock health later). */
export function mergeAttributes(
  base: AttributeVector,
  patch: Partial<AttributeVector>,
): AttributeVector {
  const next = { ...base, ...patch };
  (Object.keys(next) as (keyof AttributeVector)[]).forEach((key) => {
    next[key] = Math.min(1, Math.max(0, next[key]));
  });
  return next;
}
