import type { AttributeVector } from '../attributes/types';

export type PopulationStock = {
  speciesId: string;
  count: number;
};

export type EcosystemState = {
  populations: PopulationStock[];
};

export type GameSession = {
  worldSeed: number;
  simTime: number;
  attributes: AttributeVector;
  state: EcosystemState;
  version: 1;
};
