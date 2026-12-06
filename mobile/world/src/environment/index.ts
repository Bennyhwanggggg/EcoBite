/**
 * EcoBite environment manager.
 *
 * Owns how land and ecology are laid out: the continuous fields behind each
 * cover, the table of what may border what, the succession order, and the
 * pass that removes impossible neighbours and orphan patches. The sim's home
 * patch, the renderer's globe, flora, ground props and creature placement all
 * read from here. Rules and sources: docs/world-ecology-rules.md.
 */
export {
  ENVIRONMENT_GENERATOR_VERSION,
  LEGACY_GENERATOR_VERSION,
  GROUND_TYPES,
  getEnvironmentRules,
  normalizeGeneratorVersion,
  mayTouch,
  groundsMayTouch,
  nextSuccessionStage,
  isWaterCover,
  isMarineCover,
  type EnvironmentRules,
  type GroundType,
} from './rules';
export {
  classifyCell,
  climateShiftFromAttributes,
  effectiveMoisture,
  temperatureC,
  waterShiftFromAttributes,
  type CellFields,
  type ClimateShift,
} from './climate';
export { torusLattice, ringDistance, connectedComponents, type Lattice } from './lattice';
export {
  enforceEcologyRules,
  findEcologyViolations,
  lavaRings,
  type EcologyViolation,
} from './resolve';
export {
  groundFor,
  groundSupportsFlora,
  groundTurfFactor,
  groundRockFactor,
  groundIsWalkable,
} from './ground';
export {
  createGlobeEnvironment,
  globeClimateShift,
  globeElevation,
  sampleGlobeLandform,
  type GlobeDrivers,
  type GlobeEnvironment,
} from './globe';
export { environmentFingerprint, type EnvironmentIdentity } from './identity';
