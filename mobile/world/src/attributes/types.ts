export type AttributeVector = {
  landIntensity: number;
  waterDemand: number;
  trophicPressure: number;
  pollution: number;
  recovery: number;
  energy: number;
};

export const DEFAULT_ATTRIBUTES: AttributeVector = {
  landIntensity: 0.35,
  waterDemand: 0.4,
  trophicPressure: 0.3,
  pollution: 0.15,
  recovery: 0.45,
  energy: 0.5,
};
