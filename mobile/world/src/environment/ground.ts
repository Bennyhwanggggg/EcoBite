/**
 * Ground under each cover, and what that ground can carry. The volcanic
 * sequence reads outward from a vent: molten lava, cooled basalt, ash and
 * scree, pioneer scrub on thin soil, then ordinary turf and forest floor.
 */
import type { BiomeType, FloraLayer } from '../sim/types';
import { BIOME_INDEX, GROUND_INDEX, GROUND_TYPES, type GroundType } from './rules';

const B = BIOME_INDEX;
const G = GROUND_INDEX;

export type GroundContext = {
  /** Rings from open lava: 0 on lava, 1 touching it, 5 or more means far. */
  lavaRing: number;
  slope: number;
  elevation: number;
  /** The cell borders sea water. */
  marineEdge: boolean;
  /** The cell and all its neighbours are alpine or snow. */
  alpineCore: boolean;
  /** The cell borders permanent snow. */
  snowEdge: boolean;
};

/** Ground index for a cover index in its surroundings. */
export function groundIndexFor(cover: number, ctx: GroundContext): number {
  switch (cover) {
    case B.lava:
      return G.molten_lava;
    case B.dirt:
      if (ctx.lavaRing <= 1) return G.basalt;
      return ctx.lavaRing === 2 ? G.ash_scree : G.dry_earth;
    case B.mountain:
      if (ctx.lavaRing <= 1) return G.basalt;
      if (ctx.lavaRing === 2) return G.scree;
      // Frost-shattered rock rings the snow; alpine turf and scree lie below it.
      if (ctx.snowEdge || (ctx.alpineCore && ctx.elevation > 1.95)) return G.bare_rock;
      return ctx.slope > 0.58 ? G.scree : G.alpine_turf;
    case B.grass:
      return ctx.lavaRing === 3 ? G.pioneer_scrub : G.turf;
    case B.shore:
      if (ctx.marineEdge) return G.sand;
      return ctx.slope > 0.4 ? G.shingle : G.mud;
    case B.flower_meadow:
      return G.meadow_loam;
    case B.forest:
      return G.forest_litter;
    case B.snow_peak:
      return G.snow;
    case B.coastal_shelf:
      return G.shelf_sand;
    case B.coral_reef:
      return G.reef_limestone;
    case B.kelp_forest:
      return G.kelp_rock;
    case B.open_ocean:
      return G.abyssal_ooze;
    default:
      return G.lake_silt;
  }
}

export function groundFor(cover: BiomeType, ctx: GroundContext): GroundType {
  return GROUND_TYPES[groundIndexFor(B[cover], ctx)]!;
}

const WOODY: ReadonlySet<FloraLayer> = new Set(['canopy', 'shrub', 'climber']);
const PIONEER: ReadonlySet<FloraLayer> = new Set(['ground_fern_moss', 'grass_bamboo']);

/**
 * Whether a plant layer can root in this ground. Nothing roots in lava, fresh
 * basalt, bare summit rock or permanent snow. Ash carries mosses and grass tufts. Young soil
 * carries herbs and shrubs. Trees need developed soil.
 */
export function groundSupportsFlora(ground: GroundType, layer: FloraLayer): boolean {
  switch (ground) {
    case 'molten_lava':
    case 'basalt':
    case 'bare_rock':
    case 'snow':
    case 'abyssal_ooze':
      return false;
    case 'ash_scree':
      return PIONEER.has(layer);
    case 'pioneer_scrub':
      return layer !== 'canopy' && layer !== 'climber';
    case 'scree':
      return !WOODY.has(layer) || layer === 'shrub';
    default:
      return true;
  }
}

/** Share of ordinary grass cover this ground carries, 0 to 1. */
export function groundTurfFactor(ground: GroundType): number {
  switch (ground) {
    case 'turf':
    case 'meadow_loam':
    case 'forest_litter':
      return 1;
    case 'alpine_turf':
      return 0.7;
    case 'pioneer_scrub':
      return 0.45;
    case 'mud':
    case 'dry_earth':
      return 0.25;
    case 'ash_scree':
    case 'scree':
    case 'sand':
    case 'shingle':
      return 0.1;
    default:
      return 0;
  }
}

/** Loose rock on this ground: 1 is boulder-strewn, 0 has none. */
export function groundRockFactor(ground: GroundType): number {
  switch (ground) {
    case 'basalt':
    case 'scree':
      return 1;
    case 'ash_scree':
    case 'bare_rock':
    case 'shingle':
      return 0.8;
    case 'alpine_turf':
    case 'dry_earth':
      return 0.5;
    case 'pioneer_scrub':
    case 'sand':
      return 0.3;
    case 'turf':
    case 'meadow_loam':
    case 'forest_litter':
    case 'mud':
      return 0.12;
    default:
      return 0;
  }
}

/** Ground a land animal can stand on. Open lava and permanent snow are out. */
export function groundIsWalkable(ground: GroundType): boolean {
  return ground !== 'molten_lava' && ground !== 'snow';
}
