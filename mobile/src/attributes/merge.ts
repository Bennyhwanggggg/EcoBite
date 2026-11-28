import type { AttributeVector } from './types';

/** Clamp-merge — mirrors world `mergeAttributes`. */
export function mergeAttributes(
  base: AttributeVector,
  patch: Partial<AttributeVector>,
): AttributeVector {
  const next = { ...base, ...patch };
  (Object.keys(next) as (keyof AttributeVector)[]).forEach((key) => {
    next[key] = Math.min(1, Math.max(0, Number.isFinite(next[key]) ? next[key] : 0));
  });
  return next;
}
