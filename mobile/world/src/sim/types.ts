import type { AttributeVector } from '../attributes/types';
import type { SpeciesId } from './species';

export type PopulationStock = {
  speciesId: SpeciesId;
  count: number;
  /** 0 = satiated, 1 = starving. */
  hunger: number;
};

export type LandCover = {
  /** Forest canopy / woodland fraction of the visible patch (sums with others ≈ 1). */
  forestArea: number;
  /** Tree metric mirrored for insights (aligned with forest + tree stocks). */
  treeArea: number;
  waterArea: number;
  dirtArea: number;
  lavaArea: number;
  flowerArea: number;
};

export type EcosystemState = {
  populations: PopulationStock[];
  landCover: LandCover;
};

/** Chart / insights sample emitted on a cadence (pure data for UI workers). */
export type SimSample = {
  simTime: number;
  populations: Record<string, number>;
  landCover: LandCover;
};

export type GameSession = {
  worldSeed: number;
  simTime: number;
  attributes: AttributeVector;
  state: EcosystemState;
  /** Accumulator for fixed-timestep (not required in autosave; restored as 0). */
  timeAccumulator: number;
  /** Recent samples for growth charts (capped). */
  samples: SimSample[];
  version: 1;
};

/** Wire / autosave blob — full serializable session without runtime-only fields. */
export type SerializedGameSession = {
  worldSeed: number;
  simTime: number;
  attributes: AttributeVector;
  state: EcosystemState;
  samples?: SimSample[];
  version: 1;
};
