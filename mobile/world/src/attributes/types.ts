/** Single attribute schema shared by diet, mock food/health, and (later) real providers. */
export type AttributeVector = {
  landIntensity: number;
  waterDemand: number;
  trophicPressure: number;
  pollution: number;
  recovery: number;
  energy: number;
};

export const ATTRIBUTE_KEYS = [
  'landIntensity',
  'waterDemand',
  'trophicPressure',
  'pollution',
  'recovery',
  'energy',
] as const satisfies readonly (keyof AttributeVector)[];

export const DEFAULT_ATTRIBUTES: AttributeVector = {
  landIntensity: 0.35,
  waterDemand: 0.4,
  trophicPressure: 0.3,
  pollution: 0.15,
  recovery: 0.45,
  energy: 0.5,
};

/** Clamp every channel into [0, 1]. */
export function clampAttributeVector(vector: AttributeVector): AttributeVector {
  const next = { ...vector };
  for (const key of ATTRIBUTE_KEYS) {
    const value = next[key];
    next[key] = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  }
  return next;
}
