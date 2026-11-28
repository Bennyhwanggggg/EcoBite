/**
 * EcoBite food-web simulation — public API for render / UI / persistence workers.
 *
 * Pure TypeScript, deterministic fixed-timestep, serializable for single autosave.
 */
export {
  ANIMAL_SPECIES,
  FLORA_SPECIES,
  ALL_SPECIES,
  SPECIES_DEFS,
  foodWebEdges,
  type AnimalSpeciesId,
  type FloraSpeciesId,
  type SpeciesId,
  type SpeciesDef,
  type TrophicRole,
} from './species';

export {
  DEFAULT_LAND_COVER,
  landCoverTargets,
  integrateLandCover,
} from './landCover';

export {
  FIXED_DT,
  createInitialState,
  createSession,
  applyAttributes,
  setAttributes,
  step,
  tick,
  populationCounts,
} from './engine';

export {
  serializeSession,
  serializeSessionToJson,
  deserializeSession,
} from './serialize';

export type {
  PopulationStock,
  LandCover,
  EcosystemState,
  SimSample,
  GameSession,
  SerializedGameSession,
} from './types';
