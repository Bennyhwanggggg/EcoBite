import type { AttributeVector } from '../attributes/types';
import type { AnimalActivity } from './behaviour';
import type { PlayerLayer } from './playerLayer';
import type {
  AnimalSpeciesId,
  FloraChannelId,
  LocomotionDomain,
  SpeciesId,
} from './species';

export const FLORA_GROUPS = [
  'temperate_tree',
  'asian_tree',
  'shrub',
  'flower',
  'grass_bamboo',
  'fern_moss',
  'climber',
  'wetland_aquatic',
  'australian_pack',
  'tropical_pack',
  'desert_pack',
  'marine_flora',
] as const;

export type FloraGroupId = (typeof FLORA_GROUPS)[number];

export const TEMPERATE_TREE_SPECIES = [
  'english_oak',
  'silver_birch',
  'scots_pine',
  'common_alder',
  'white_willow',
  'rowan',
  'crab_apple',
] as const;

export const ASIAN_TREE_SPECIES = [
  'japanese_maple',
  'japanese_mountain_cherry',
  'japanese_black_pine',
  'ginkgo',
] as const;

export const SHRUB_SPECIES = [
  'hawthorn',
  'heather',
  'bilberry',
  'japanese_camellia',
  'satsuki_azalea',
  'bigleaf_hydrangea',
  'bramble',
] as const;

export const FLOWER_SPECIES = [
  'english_bluebell',
  'foxglove',
  'oxeye_daisy',
  'red_clover',
  'japanese_iris',
  'sacred_lotus',
] as const;

export const GRASS_BAMBOO_SPECIES = [
  'red_fescue',
  'lesser_pond_sedge',
  'madake_bamboo',
  'japanese_forest_grass',
] as const;

export const FERN_MOSS_SPECIES = [
  'male_fern',
  'sphagnum_moss',
  'siebold_hosta',
] as const;

export const CLIMBER_SPECIES = ['common_ivy', 'japanese_wisteria'] as const;

export const WETLAND_AQUATIC_SPECIES = [
  'common_reed',
  'broadleaf_cattail',
  'white_water_lily',
  'rigid_hornwort',
  'common_duckweed',
] as const;

export const AUSTRALIAN_PACK_SPECIES = [
  'sydney_red_gum',
  'old_man_banksia',
  'flannel_flower',
] as const;

export const TROPICAL_PACK_SPECIES = [
  'kapok',
  'hanging_lobster_claw',
  'bromeliad',
] as const;

export const DESERT_PACK_SPECIES = [
  'saguaro',
  'foothill_palo_verde',
  'brittlebush',
] as const;

export const MARINE_FLORA_SPECIES = [
  'staghorn_coral',
  'brain_coral',
  'giant_kelp',
  'eelgrass',
] as const;

export type MarineFloraSpeciesId = (typeof MARINE_FLORA_SPECIES)[number];

export const FLORA_SPECIES_IDS = [
  ...TEMPERATE_TREE_SPECIES,
  ...ASIAN_TREE_SPECIES,
  ...SHRUB_SPECIES,
  ...FLOWER_SPECIES,
  ...GRASS_BAMBOO_SPECIES,
  ...FERN_MOSS_SPECIES,
  ...CLIMBER_SPECIES,
  ...WETLAND_AQUATIC_SPECIES,
  ...AUSTRALIAN_PACK_SPECIES,
  ...TROPICAL_PACK_SPECIES,
  ...DESERT_PACK_SPECIES,
  ...MARINE_FLORA_SPECIES,
] as const;

export type FloraSpeciesId = (typeof FLORA_SPECIES_IDS)[number];

export const WETLAND_ZONES = [
  'upland',
  'damp_bank',
  'saturated_soil',
  'shallow_water',
  'deep_water',
] as const;

export type WetlandZone = (typeof WETLAND_ZONES)[number];

export const REGIONAL_PACKS = [
  'temperate',
  'japanese_temperate',
  'australian',
  'tropical',
  'desert',
  'marine',
] as const;

export type RegionalPackId = (typeof REGIONAL_PACKS)[number];

export const FLORA_LAYERS = [
  'canopy',
  'shrub',
  'herb_flower',
  'grass_bamboo',
  'ground_fern_moss',
  'climber',
  'emergent_wetland',
  'floating_aquatic',
  'submerged_aquatic',
  'marine_foundation',
] as const;

export type FloraLayer = (typeof FLORA_LAYERS)[number];

export type SoilAcidityPreference = 'acidic' | 'neutral' | 'alkaline' | 'broad';
export type SoilFertilityPreference = 'poor' | 'moderate' | 'fertile' | 'broad';
export type SeasonName = 'spring' | 'summer' | 'autumn' | 'winter';

export type FloraFoodResources = {
  foliage: number;
  flowers: number;
  fruit: number;
  seeds: number;
  rhizomes: number;
  toxicFoliage: boolean;
  toxicSeeds: boolean;
};

export type FloraSpeciesSpec = {
  id: FloraSpeciesId;
  group: FloraGroupId;
  commonName: string;
  coldTolerance: number;
  heatTolerance: number;
  droughtTolerance: number;
  floodingTolerance: number;
  humidityPreference: number;
  lightPreference: number;
  soilAcidityPreference: SoilAcidityPreference;
  soilFertilityPreference: SoilFertilityPreference;
  wetlandZone: WetlandZone;
  regionalPack: RegionalPackId;
  layer: FloraLayer;
  foodResources: FloraFoodResources;
  /** Aggregate Insights/terrain channel fed by this botanical species. */
  floraChannel: FloraChannelId;
  /** Intrinsic vegetative growth rate per sim-second under ideal conditions. */
  growthRate: number;
  /** Overstory canopy shade & treeDensity contribution in [0, 1] at full maturity. */
  canopyContribution: number;
  /** Sward/root crowding vigour in [0, 1] on fertile open ground. */
  competitiveVigour: number;
  /** Leaf scorch sensitivity in [0, 1] to hot drying wind (summerHeat + dry air/drought). */
  windDesiccationSensitivity: number;
  /** Minimum summerHeat/warmth in [0, 1] required for vigorous active growth & bloom. */
  minWarmthForGrowth: number;
  /** True when submerged rhizomes survive temperate winter in unfrozen shallow water. */
  winterDormancySurvivesWater: boolean;
  /** True when woodland herb peaks in spring light before full deciduous leaf-out. */
  springEphemeral: boolean;
  /** True when desert shrub/tree casts protective nurse micro-shade for seedlings. */
  nursePlant: boolean;
};

export type TileMicroclimate = {
  gx: number;
  gy: number;
  regionalZone: RegionalPackId;
  /** Winter freeze intensity in [0, 1]. */
  winterCold: number;
  /** Warm/hot growing-season solar intensity in [0, 1]. */
  summerHeat: number;
  /** Root-zone moisture deficit in [0, 1]. */
  drought: number;
  /** Hot drying wind evaporative stress in [0, 1]. */
  dryingWind: number;
  /** Available soil moisture / saturation in [0, 1]. */
  soilWetness: number;
  /** Standing water depth in meters (0 on land). */
  waterDepth: number;
  /** Distance in meters to nearest water tile (0 on water). */
  waterDistance: number;
  wetlandZone: WetlandZone;
  /** Relative atmospheric humidity in [0, 1]. */
  humidity: number;
  /** Overstory canopy cover in [0, 1]. */
  canopyCover: number;
  /** Solar light reaching understory/ground in [0, 1] after canopy attenuation. */
  understoryLight: number;
  /** Soil acidity in [0, 1] (1 = strongly acidic peat/granite, 0.5 = neutral, 0 = strongly alkaline). */
  soilAcidity: number;
  soilReaction: 'acidic' | 'neutral' | 'alkaline';
  /** Soil nutrient fertility in [0, 1] (0 = poor/oligotrophic, 0.5 = moderate, 1 = fertile/eutrophic). */
  soilFertility: number;
  soilFertilityClass: 'poor' | 'moderate' | 'fertile';
  /** Ameliorating nurse-plant micro-shade in [0, 1] from nearby desert nurse trees. */
  nurseShade: number;
};

export type PondWaterState = {
  /** Pond dissolved oxygen in [0, 1] (<0.38 stresses fish). */
  dissolvedOxygen: number;
  /** Fraction of pond surface covered by floating mats/pads in [0, 1]. */
  floatingCover: number;
  /** Submerged oxygenating macrophyte biomass in [0, 1]. */
  submergedBiomass: number;
  /** Decomposing aquatic plant detritus consuming dissolved oxygen in [0, 1]. */
  plantDetritus: number;
  /** Light reaching submerged macrophytes in [0, 1] after floatingCover & turbidity attenuation. */
  underwaterLight: number;
};

export type MarineWaterState = {
  /** Sea-surface temperature in °C (healthy ~20.6 °C; >26 °C initiates coral bleaching & kelp stress). */
  temperatureC: number;
  /** Seawater pH (~7.55–8.26; healthy ~8.12; <7.95 indicates ocean acidification). */
  pH: number;
  /** Marine dissolved oxygen in mg/L (healthy ~7.6 mg/L; <4.2 moderate hypoxia, <2.6 dead zone). */
  dissolvedOxygenMgL: number;
  /** Practical salinity in PSU (healthy ~34.8 PSU vs ~0–0.5 PSU in inland freshwater ponds). */
  salinityPsu: number;
  /** Agricultural nitrogen/phosphorus runoff load in [0, 1]. */
  nitrateLoad: number;
  /** Suspended sediment & algal cloudiness in [0, 1] attenuating underwater PAR. */
  turbidity: number;
  /** Marine plastic, ghost-gear & chemical debris load in [0, 1]. */
  plasticLoad: number;
  /** Aragonite carbonate saturation state Ω_arag (~0.8–4.2; healthy ~3.45; <2.5 slows calcification). */
  carbonateSaturation: number;
  /** Shipping, sonar & harvest acoustic/fishing disturbance in [0, 1]. */
  acousticDisturbance: number;
};

export type FloraStand = {
  id: string;
  speciesId: FloraSpeciesId;
  gridX: number;
  gridY: number;
  x: number;
  y: number;
  z: number;
  theta: number;
  phi: number;
  /** Normalized vegetative size / maturity in [0, 1]. */
  growth: number;
  /** Physiological vigor in [0, 1]; 0 triggers dieback. */
  health: number;
  /** Current flowering bloom intensity in [0, 1]. */
  flowering: number;
  /** Current fruit / berry / seed / acorn load in [0, 1]. */
  fruiting: number;
  /** Progressive coral bleaching index in [0, 1] for reef corals (`0` = vibrant, `1` = chalk-white). */
  bleaching?: number;
  /** Stand age in sim-seconds. */
  age: number;
};

export type SerializedFloraStand = {
  id: string;
  speciesId: FloraSpeciesId;
  gridX: number;
  gridY: number;
  x?: number;
  y?: number;
  z?: number;
  theta?: number;
  phi?: number;
  growth: number;
  health: number;
  flowering: number;
  fruiting: number;
  bleaching?: number;
  age?: number;
};

/**
 * Where a patch stands with its top-up of fruiting plants. `gaveWay` counts the established
 * plants that have given a place to a sprout, never more than `FOOD_PLANT_FLOOR` in
 * `flora.ts`. `complete` is set once the patch has held that many fruiting plants, and the
 * top-up plants nothing after that.
 */
export type FoodPlantTopUp = { gaveWay: number; complete: boolean };

export const BIOME_TYPES = [
  'water_deep',
  'water_shallow',
  'coastal_shelf',
  'coral_reef',
  'kelp_forest',
  'open_ocean',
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

/** Signed transient ecological impulse per attribute channel in [-1, 1]. */
export type EcologicalImpulse = Record<keyof AttributeVector, number>;

export type AttributeApplyOptions = {
  /** When true (e.g. Homescreen preview showcase init), snap effectiveAttributes immediately. */
  immediate?: boolean;
  /** Optional input source tag for telemetry / impulse weighting. */
  source?: 'diet' | 'food' | 'health';
  /** Weight in [0, 1] when blending meal or health impulses into the ecological reservoir. */
  impulseWeight?: number;
};

export type TerrainGrid = {
  width: number;
  height: number;
  patchSize: number;
  tileSize: number;
  sphereRadius: number;
  /** Row-major flat grid (`tiles[gy * width + gx]`). */
  tiles: TerrainTile[];
  /** Accumulated sim-seconds toward the next bounded frontier biome succession pulse. */
  successionAccum?: number;
  /** Environment generator this grid was made with. Absent on grids saved before versioning. */
  generatorVersion?: number;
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
  successionAccum?: number;
  generatorVersion?: number;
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
  /** 1 = well-fed (100% satiety), 0 = empty stomach (`1 - hunger`). */
  satiety: number;
  /** 0 = hydrated, 1 = very thirsty. */
  thirst: number;
  /** 0 = exhausted, 1 = full stamina. */
  energy: number;
  /** 0 = none, 1 = ready to seek a mate. */
  reproductiveUrge: number;
  /** In-session maturity age counter in sim-seconds. */
  age: number;
  /** Continuous biological age in simulation days (`simTime / 86400` + initial cohort age). */
  ageDays: number;
  /** Researched wild life expectancy in days for this individual (`±15%` around species typical). */
  lifeExpectancyDays: number;
  /** 1 = healthy, 0 = dead (decreases strictly on predator collision, lava contact, or starvation). */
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
  /** Cooldown (seconds) between consecutive physical bite strikes. */
  attackCooldownTimer?: number;
  /** Recent physical attack alert timer (seconds) pausing passive heal and sustaining flight. */
  lastAttackedTimer?: number;
  /** Angular yaw velocity (rad/s) governed by species rotational inertia. */
  turnRate?: number;
  /** Aerodynamic / hydrodynamic roll bank angle (radians). */
  bankRad?: number;
  /** True while recovering from an anaerobic burst sprint below readyThreshold. */
  sprintExhausted?: boolean;
  /** Deterministic per-individual phase offset in [0, 2π) for intermittent bouts. */
  phaseSeed?: number;
  /** What it is doing, for the inspect card and the renderer's poses. */
  activity?: AnimalActivity;
  /** The predator it is running from. */
  threatId?: string | null;
  /** Seconds it keeps running after it last saw that predator. */
  fleeTimer?: number;
  /** Seconds since it noticed the prey it is after. */
  chaseTimer?: number;
  /** Distance to that prey when it last looked, in simulation units. */
  chaseLastDist?: number;
  /** Seconds until it will hunt again after a hunt that failed. */
  huntRestTimer?: number;
  /** Seconds left of digesting a kill. Its hunger does not rise until this runs out. */
  digestTimer?: number;
  /** Satiety still to be eaten from the kill it is feeding on. */
  mealRemaining?: number;
  /** The plant it is walking to or eating. Null with `forageTileIdx` set means the turf of that tile. */
  forageStandId?: string | null;
  /** Tile of the plant or turf it is foraging on, or -1. */
  forageTileIdx?: number;
  /** Seconds spent getting to that food. Negative while it waits to pick another. */
  forageTimer?: number;
};

/** What is left of a kill while the predator eats it. Drawn in place and gone when eaten. */
export type Carcass = {
  id: string;
  speciesId: AnimalSpeciesId;
  hunterId?: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  scale: number;
  /** Seconds until it is gone. */
  ttl: number;
  /** Seconds it started with. */
  duration: number;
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
  floraStands: FloraStand[];
  /** Kills being eaten. Absent on worlds saved before hunting left remains. */
  carcasses?: Carcass[];
  pondState: PondWaterState;
  marineState: MarineWaterState;
  tileMicroclimates: TileMicroclimate[];
  populations: PopulationStock[];
  landCover: LandCover;
  /** Smoothed active biosphere drivers (eases gradually toward `session.attributes + pendingImpulse`). */
  effectiveAttributes?: AttributeVector;
  /** Transient ecological impulse reservoir from logged meals & health events. */
  pendingImpulse?: EcologicalImpulse;
  nextEntitySeq: number;
  nextFloraSeq: number;
  rngState: number;
  migrationTimers: Partial<Record<AnimalSpeciesId, number>>;
  /** Where the patch stands with its top-up of fruiting plants. Absent on older saves. */
  foodPlantTopUp?: FoodPlantTopUp;
  /**
   * Seconds each species has had room for one more animal since it last gained one by a
   * birth. A birth waits for `breedingIntervalSec`. Absent on older saves, which start at 0.
   */
  recruitTimers?: Partial<Record<AnimalSpeciesId, number>>;
  /**
   * Species the player has earned, for those that have to be earned
   * (`RANK_REWARD_LAND_FAUNA`). Absent on a world that has been told of none.
   */
  allowedSpecies?: AnimalSpeciesId[];
  /**
   * Animals of each species that time away added, still sheltered above the species' refuge.
   * A herd refilled while the player was away is released to hunters as it would have been
   * bred: the figure falls by one per `breedingIntervalSec`, and the whole part of it,
   * rounded up, cannot be hunted. Absent means none.
   */
  sheltered?: Partial<Record<AnimalSpeciesId, number>>;
  /**
   * Seconds since a hunter last took one of each species, kept only while shorter than
   * the species' `breedingIntervalSec`. No migrant joins the species in that time.
   */
  sinceKill?: Partial<Record<AnimalSpeciesId, number>>;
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
  /** Unix wall-clock timestamp (`Date.now()`) when `simTime` was last integrated. */
  lastSimulatedAtMs?: number;
  /** Local fractional device hour in `[0, 24)` driving diel wildlife & solar/lunar rhythms. */
  localHour?: number;
  /** Target player-selected attribute vector (diet / meal / health goal). */
  attributes: AttributeVector;
  /** Active smoothed biosphere drivers governing terrain, flora, pond, and wildlife. */
  effectiveAttributes: AttributeVector;
  state: EcosystemState;
  /** Accumulator for fixed-timestep (not required in autosave; restored as 0). */
  timeAccumulator: number;
  /** Recent samples for growth charts (capped). */
  samples: SimSample[];
  /** What the player has placed. The step never reads it. See `playerLayer.ts`. */
  playerLayer?: PlayerLayer;
  version: 1;
};

export type SerializedEcosystemState = {
  entities?: AnimalEntity[];
  terrain?: SerializedTerrainGrid;
  floraStands?: SerializedFloraStand[];
  carcasses?: Carcass[];
  pondState?: PondWaterState;
  marineState?: Partial<MarineWaterState>;
  populations: PopulationStock[];
  landCover: LandCover;
  effectiveAttributes?: AttributeVector;
  pendingImpulse?: Partial<EcologicalImpulse>;
  nextEntitySeq?: number;
  nextFloraSeq?: number;
  rngState?: number;
  migrationTimers?: Partial<Record<AnimalSpeciesId, number>>;
  /** The player's placements. Saved under `state` so older shells pass it through untouched. */
  playerLayer?: unknown;
  recruitTimers?: Partial<Record<AnimalSpeciesId, number>>;
  foodPlantTopUp?: FoodPlantTopUp;
  allowedSpecies?: string[];
  sheltered?: Partial<Record<AnimalSpeciesId, number>>;
  sinceKill?: Partial<Record<AnimalSpeciesId, number>>;
};

/** Wire / autosave blob — full serializable session without runtime-only fields. */
export type SerializedGameSession = {
  worldSeed: number;
  simTime: number;
  /** Unix wall-clock timestamp (`Date.now()`) persisted for offline elapsed catch-up. */
  lastSimulatedAtMs?: number;
  localHour?: number;
  attributes: AttributeVector;
  effectiveAttributes?: AttributeVector;
  state: SerializedEcosystemState;
  samples?: SimSample[];
  version: 1;
};
