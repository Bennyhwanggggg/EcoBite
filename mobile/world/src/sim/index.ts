/**
 * EcoBite spatial ecosystem simulation (Ecosystem-2 inspired) — public API
 * for render, Insights, and persistence workers.
 *
 * Pure TypeScript, deterministic fixed-timestep, 14 animal species across
 * 4 locomotion domains, dynamic 10-biome spherical patch terrain, and
 * strict 1:1 integer accuracy between live AnimalEntity instances and Insights.
 */
export {
  LOCOMOTION_DOMAINS,
  TERRESTRIAL_SPECIES,
  AQUATIC_SPECIES,
  AMPHIBIOUS_SPECIES,
  AERIAL_SPECIES,
  ANIMAL_SPECIES,
  FLORA_SPECIES,
  ALL_SPECIES,
  SPECIES_BY_DOMAIN,
  SPECIES_DEFS,
  PREDATORS_BY_PREY,
  isAnimalSpecies,
  foodWebEdges,
  type LocomotionDomain,
  type AnimalSpeciesId,
  type FloraSpeciesId,
  type SpeciesId,
  type SpeciesDef,
  type TrophicRole,
} from './species';

export {
  TERRAIN_GRID_SIZE,
  PATCH_SIZE,
  PATCH_HALF_SIZE,
  TILE_SIZE,
  SPHERE_RADIUS,
  patchToSpherical,
  sphericalToPatch,
  makePatchPosition,
  gridToWorld,
  worldToGrid,
  getTileByGrid,
  getTileAt,
  isWaterBiome,
  isMountainBiome,
  isSafeForDomain,
  canAerialPerchOn,
  terrainSpeedMultiplier,
  targetTileBiomass,
  createTerrainGrid,
  stepTerrainGrid,
  computeLandCoverFromTerrain,
  computeFloraStocksFromTerrain,
} from './terrain';

export { SpatialEntityIndex } from './spatialIndex';

export {
  DEFAULT_LAND_COVER,
  landCoverTargets,
  integrateLandCover,
} from './landCover';

export {
  FIXED_DT,
  LAVA_DAMAGE_PER_SEC,
  computeEntityScale,
  deriveAnimState,
  createAnimalEntity,
  speciesCarryingCapacity,
  buildPopulationStocks,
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

export {
  BIOME_TYPES,
  ANIMAL_STATES,
  type BiomeType,
  type TerrainTile,
  type TerrainGrid,
  type SerializedTerrainGrid,
  type AnimalBehaviorState,
  type AnimalAnimState,
  type CauseOfDeath,
  type SphericalPatchPosition,
  type AnimalEntity,
  type PopulationStock,
  type LandCover,
  type EcosystemState,
  type SimSample,
  type GameSession,
  type SerializedEcosystemState,
  type SerializedGameSession,
} from './types';
