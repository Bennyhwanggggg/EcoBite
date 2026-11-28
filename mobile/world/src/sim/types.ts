import type { AttributeVector } from '../attributes/types';
import type {
  AnimalSpeciesId,
  LocomotionDomain,
  SpeciesId,
} from './species';

export const BIOME_TYPES = [
  'water_deep',
  'water_shallow',
  'shore',
  'grass',
  'flower_meadow',
  'forest',
  'dirt',
  'mountain',
  'snow_peak',
  'lava',
] as const;

export type BiomeType = (typeof BIOME_TYPES)[number];

export type TerrainTile = {
  /** Column index in [0, width - 1]. */
  gx: number;
  /** Row index in [0, height - 1]. */
  gy: number;
  /** Center X in local tangent patch meters. */
  x: number;
  /** Center Z in local tangent patch meters. */
  z: number;
  biome: BiomeType;
  /** Surface height in meters relative to shoreline datum. */
  elevation: number;
  /** Normalized slope steepness in [0, 1] (slows ground animals on mountains). */
  slope: number;
  /** Edible grass / meadow flora / aquatic kelp biomass in [0, 1]. */
  grassBiomass: number;
  /** Tree canopy density in [0, 1]. */
  treeDensity: number;
};

export type TerrainGrid = {
  width: number;
  height: number;
  patchSize: number;
  tileSize: number;
  sphereRadius: number;
  /** Row-major flat grid (`tiles[gy * width + gx]`). */
  tiles: TerrainTile[];
};

/** Compact wire format for TerrainGrid inside single-slot autosave. */
export type SerializedTerrainGrid = {
  width: number;
  height: number;
  patchSize: number;
  sphereRadius: number;
  biomes: BiomeType[];
  elevations: number[];
  grassBiomass: number[];
  treeDensity: number[];
};

export const ANIMAL_STATES = [
  'idle',
  'wander',
  'forage',
  'hunt',
  'flee',
  'mate',
  'eat',
  'swim',
  'fly',
  'dying',
] as const;

export type AnimalBehaviorState = (typeof ANIMAL_STATES)[number];

export type AnimalAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'eat'
  | 'swim'
  | 'fly'
  | 'dying';

export type CauseOfDeath = 'hunger' | 'thirst' | 'age' | 'predation' | 'lava';

export type SphericalPatchPosition = {
  /** Local tangent X offset (meters from patch center). */
  x: number;
  /** Vertical height (surface elevation on land, swim depth in water, flight altitude in air). */
  y: number;
  /** Local tangent Z offset (meters from patch center). */
  z: number;
  /** Spherical angle along tangent X on the planet sphere (radians). */
  theta: number;
  /** Spherical angle along tangent Z on the planet sphere (radians). */
  phi: number;
};

export type AnimalEntity = {
  id: string;
  /** Exact species ID (mirrored on `speciesId` for legacy callers). */
  species: AnimalSpeciesId;
  speciesId: AnimalSpeciesId;
  domain: LocomotionDomain;
  position: SphericalPatchPosition;
  velocity: { vx: number; vz: number };
  /** Yaw heading in radians (`Math.atan2(vx, vz)`). */
  heading: number;
  state: AnimalBehaviorState;
  animState: AnimalAnimState;
  /** 0 = satiated, 1 = lethal starvation. */
  hunger: number;
  /** 0 = hydrated, 1 = lethal dehydration. */
  thirst: number;
  /** 0 = exhausted, 1 = full stamina. */
  energy: number;
  /** 0 = none, 1 = ready to seek a mate. */
  reproductiveUrge: number;
  /** Age in sim-seconds. */
  age: number;
  /** 1 = healthy, 0 = dead (drops rapidly on lava). */
  health: number;
  /** Visual scale factor (juveniles grow from ~0.55 → adult ~1.0). */
  scale: number;
  juvenile: boolean;
  sensoryRadius: number;
  speed: number;
  sex: 'male' | 'female';
  targetEntityId: string | null;
  mateCooldownTimer: number;
  actionTimer: number;
};

export type PopulationStock = {
  speciesId: SpeciesId;
  /** Exact integer live AnimalEntity count for animals; tile-derived biomass index for flora. */
  count: number;
  /** 0 = satiated, 1 = starving. */
  hunger: number;
};

export type LandCover = {
  /** Exact fraction of mountain + snow_peak tiles on the patch. */
  mountainArea: number;
  /** Exact fraction of forest tiles on the patch. */
  forestArea: number;
  /** Exact fraction of grass + flower_meadow tiles on the patch. */
  grassArea: number;
  /** Exact fraction of water_deep + water_shallow tiles on the patch. */
  waterArea: number;
  /** Exact fraction of lava tiles on the patch. */
  lavaArea: number;
  /** Exact fraction of dirt + shore tiles on the patch. */
  dirtArea: number;
  /** Mean tree canopy cover mirrored for Insights charts. */
  treeArea: number;
  /** Exact fraction of flower_meadow tiles mirrored for Insights/render compatibility. */
  flowerArea: number;
};

export type EcosystemState = {
  entities: AnimalEntity[];
  terrain: TerrainGrid;
  populations: PopulationStock[];
  landCover: LandCover;
  nextEntitySeq: number;
  rngState: number;
  migrationTimers: Partial<Record<AnimalSpeciesId, number>>;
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

export type SerializedEcosystemState = {
  entities?: AnimalEntity[];
  terrain?: SerializedTerrainGrid;
  populations: PopulationStock[];
  landCover: LandCover;
  nextEntitySeq?: number;
  rngState?: number;
  migrationTimers?: Partial<Record<AnimalSpeciesId, number>>;
};

/** Wire / autosave blob — full serializable session without runtime-only fields. */
export type SerializedGameSession = {
  worldSeed: number;
  simTime: number;
  attributes: AttributeVector;
  state: SerializedEcosystemState;
  samples?: SimSample[];
  version: 1;
};
