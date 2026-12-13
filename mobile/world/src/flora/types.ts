import type * as THREE from 'three';

export const FLORA_CATEGORIES = [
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

export type FloraCategory = (typeof FLORA_CATEGORIES)[number];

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

export const FLORA_SPECIES_BY_CATEGORY: Record<
  FloraCategory,
  readonly FloraSpeciesId[]
> = {
  temperate_tree: TEMPERATE_TREE_SPECIES,
  asian_tree: ASIAN_TREE_SPECIES,
  shrub: SHRUB_SPECIES,
  flower: FLOWER_SPECIES,
  grass_bamboo: GRASS_BAMBOO_SPECIES,
  fern_moss: FERN_MOSS_SPECIES,
  climber: CLIMBER_SPECIES,
  wetland_aquatic: WETLAND_AQUATIC_SPECIES,
  australian_pack: AUSTRALIAN_PACK_SPECIES,
  tropical_pack: TROPICAL_PACK_SPECIES,
  desert_pack: DESERT_PACK_SPECIES,
  marine_flora: MARINE_FLORA_SPECIES,
};

export type FloraRegionalPack =
  | 'temperate'
  | 'asian'
  | 'wetland'
  | 'australian'
  | 'tropical'
  | 'desert'
  | 'marine';

export type WetlandZone =
  | 'xeric_upland'
  | 'mesic_upland'
  | 'moist_riparian'
  | 'emergent_littoral'
  | 'floating_surface'
  | 'submerged_benthic'
  | 'marine_subtidal';

export type FloraSeason = 'spring' | 'summer' | 'autumn' | 'winter';

export type LeafPersistence =
  | 'deciduous'
  | 'evergreen'
  | 'semi_evergreen'
  | 'herbaceous_perennial'
  | 'succulent_stem'
  | 'aquatic_perennial'
  | 'bryophyte';

export type FloraAquaticRole =
  | 'none'
  | 'riparian_bank_stabilizer'
  | 'emergent_oxygenator'
  | 'floating_shade_provider'
  | 'submerged_oxygenator'
  | 'marine_reef_builder'
  | 'marine_kelp_canopy'
  | 'marine_seagrass_meadow';

export type FloraGeometryArchetype =
  | 'broadleaf_dome_tree'
  | 'weeping_canopy_tree'
  | 'tiered_conifer_tree'
  | 'layered_palmate_tree'
  | 'buttressed_emergent_tree'
  | 'gnarled_proteoid_woodland'
  | 'woody_flowering_shrub'
  | 'heath_cushion_shrub'
  | 'nodding_raceme_spire'
  | 'radiate_meadow_forb'
  | 'aquatic_pad_bloom'
  | 'tussock_graminoid'
  | 'jointed_culm_bamboo'
  | 'arching_frond_rosette'
  | 'bryophyte_hummock'
  | 'woody_liana_climber'
  | 'emergent_marsh_reed'
  | 'submerged_whorl_macrophyte'
  | 'floating_thallus_carpet'
  | 'pendant_bract_herb'
  | 'ribbed_columnar_cactus'
  | 'branching_coral_colony'
  | 'massive_boulder_coral'
  | 'canopy_kelp_frond'
  | 'seagrass_ribbon_meadow';

export type FloraPalette = {
  /** Primary trunk, stem, culm, or rhizome hue (24-bit RGB hex). */
  bark: number;
  /** Optional accent bark hue (birch dark lenticels, Scots pine orange crown, bamboo node ring). */
  barkSecondary?: number;
  /** Primary active summer foliage / cladode hue. */
  foliagePrimary: number;
  /** Secondary leaf underside, new shoot, glaucous margin, or variegation hue. */
  foliageSecondary: number;
  /** Autumn senescence or dry-season foliage tint. */
  autumnTint: number;
  /** Chlorotic / drought / pollution stress hue blended as health drops toward 0. */
  stressTint: number;
  /** Primary flower, catkin, or showy bract hue (`null` for non-flowering ferns/mosses). */
  blossom: number | null;
  /** Optional disc floret, stamen boss, throat spot, or bract lip hue. */
  blossomSecondary?: number;
  /** Acorn, berry, haw, woody cone, pod, seed head, or spore sori/capsule hue. */
  fruitSeed: number | null;
};

export type AxisTolerance = {
  min: number;
  opt: number;
  max: number;
};

export type FloraTolerances = {
  /** Soil/basin moisture axis in [0, 1] (0 = hyper-arid, 1 = open pond water). */
  moisture: AxisTolerance;
  /** Thermal regime in [0, 1] (0 = boreal/subalpine frost, 1 = equatorial/hot desert). */
  temperature: AxisTolerance;
  /** Solar irradiance / PAR in [0, 1] (0 = deep understory shade, 1 = full canopy/desert sun). */
  light: AxisTolerance;
  /** Substrate / water pH range (typical natural range ~3.2 to 8.5). */
  soilPh: AxisTolerance;
  /** Resilience to EcoBite `pollution` attribute in [0, 1]. */
  pollutionTolerance: number;
  /** Resilience to fire, extreme heat, or volcanic scar proximity in [0, 1]. */
  fireOrHeatResilience: number;
};

export type FloraToxicityLevel =
  | 'non_toxic'
  | 'mild_tannin_or_irritant'
  | 'toxic'
  | 'severely_toxic';

export type FloraForageProfile = {
  edibleParts: readonly string[];
  /** Nutritional value to adapted herbivores/omnivores in [0, 1]. */
  forageValue: number;
  primaryConsumers: readonly string[];
  toxicity: FloraToxicityLevel;
  toxicityNotes: string;
};

export type FloraVisualSpec = {
  id: FloraSpeciesId;
  commonName: string;
  scientificName: string;
  category: FloraCategory;
  regionalPack: FloraRegionalPack;
  wetlandZone: WetlandZone;
  /** Typical mature botanical height in meters (wild growth). */
  heightMeters: number;
  heightRangeMeters: readonly [min: number, max: number];
  /** Typical mature crown/clump spread in meters (wild growth). */
  spreadMeters: number;
  spreadRangeMeters: readonly [min: number, max: number];
  /** Target world-unit height at `growth = 1` on EcoBite's `48x48m`, `R=320` sphere patch. */
  worldRenderScale: number;
  archetype: FloraGeometryArchetype;
  leafPersistence: LeafPersistence;
  aquaticRole: FloraAquaticRole;
  bloomSeasons: readonly FloraSeason[];
  fruitSeasons: readonly FloraSeason[];
  palette: FloraPalette;
  tolerances: FloraTolerances;
  forage: FloraForageProfile;
  growthFormNotes: string;
};

export type FloraBuildOptions = {
  /** Normalized maturity in [0, 1] (default `1`). Scales silhouette and gates juvenile reproduction. */
  growth?: number;
  /** Plant vitality in [0, 1] (default `1`). Low health tints toward `stressTint` and droops foliage. */
  health?: number;
  /** Active season (default `'summer'`). Drives autumn tints, winter leaf drop, and default phenology. */
  season?: FloraSeason;
  /** Explicit override for blossom/catkin/bract visibility (defaults from `season` + `growth`). */
  flowering?: boolean;
  /** Explicit override for fruit/seed/cone/sori visibility (defaults from `season` + `growth`). */
  fruiting?: boolean;
  /** Optional coral bleaching level in [0, 1] (`0` vibrant, `1` chalk-white). */
  bleaching?: number;
  /** Optional deterministic variation seed. */
  seed?: number;
};

export type FloraMeshUserData = {
  speciesId: FloraSpeciesId;
  category: FloraCategory;
  archetype: FloraGeometryArchetype;
  growth: number;
  health: number;
  season: FloraSeason;
  flowering: boolean;
  fruiting: boolean;
  worldRenderScale: number;
  vertexCount: number;
  triangleCount: number;
};

export type FloraMeshGroup = THREE.Group & {
  userData: FloraMeshUserData;
};
