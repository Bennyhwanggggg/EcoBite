/**
 * Plant food for the animals that walk to a particular plant and eat it: what on a plant
 * each diet can use, which plant in range is worth the walk, and what a mouthful takes.
 *
 * Pond and sea animals graze the tile they are on through `flora.ts` instead.
 */

import { FLORA_SPECIES_SPECS } from './floraProfiles';
import { getSpeciesLifeHistory } from './lifeHistory';
import type { ForagePart, ForageProfile } from './behaviour';
import type { AnimalSpeciesId, LocomotionDomain } from './species';
import {
  canAerialPerchOn,
  getTileByGrid,
  isSafeForSpecies,
  worldToGrid,
  wrapSimDelta,
} from './terrain';
import type { FloraStand, TerrainGrid, TerrainTile } from './types';

/** Below this a plant or a patch of grass is not worth a visit. */
export const MIN_FORAGE_VALUE = 0.05;

/** Satiety gained per second of eating food of ordinary quality. */
export const FORAGE_INTAKE_PER_SEC = 0.04;

/** Share of a plant's full fruit crop that one unit of satiety takes, for an animal of ordinary size. */
export const FRUIT_PER_SATIETY = 1.2;

/** Plant size eaten per unit of satiety from leaves, roots or a grass tussock. */
export const FOLIAGE_PER_SATIETY = 0.23;

/** Ground cover eaten per unit of satiety when grazing the turf. */
export const SWARD_PER_SATIETY = 0.36;

/** Bloom eaten per unit of satiety by an animal that eats flowers. */
export const FLOWERS_PER_SATIETY = 0.8;

/** A plant is never eaten down below this size. */
export const MIN_BROWSED_GROWTH = 0.08;

/** Turf is never grazed below this cover. */
export const MIN_GRAZED_SWARD = 0.05;

export type ForageBite = {
  part: ForagePart;
  /** Preference times how much of the part is there, 0 to about 1. */
  value: number;
};

export type ForageTarget = ForageBite & {
  tileIdx: number;
  /** Null when the animal grazes the turf of the tile. */
  standId: string | null;
  x: number;
  z: number;
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** How much of each part a plant carries right now, 0 to 1. Fruit and seeds count only while they are on the plant. */
export function standPartAvailability(stand: FloraStand, part: ForagePart, toleratesToxicFoliage = false): number {
  const spec = FLORA_SPECIES_SPECS[stand.speciesId];
  const r = spec.foodResources;
  const vigor = stand.growth * stand.health;
  const crop = stand.fruiting * (0.4 + 0.6 * stand.growth);
  const leafy = stand.growth > MIN_BROWSED_GROWTH + 0.01 && (!r.toxicFoliage || toleratesToxicFoliage);
  switch (part) {
    case 'grass':
      return spec.layer === 'grass_bamboo' && leafy ? r.foliage * vigor : 0;
    case 'foliage':
      return spec.layer !== 'grass_bamboo' && leafy ? r.foliage * vigor : 0;
    case 'flowers':
      return r.flowers * stand.flowering * stand.health;
    case 'fruit':
      return r.fruit * crop;
    case 'seeds':
      return r.toxicSeeds ? 0 : r.seeds * crop;
    case 'roots':
      return leafy ? r.rhizomes * vigor : 0;
    case 'invertebrates': {
      const atFlowers = r.flowers * (0.3 + 0.7 * stand.flowering) * 0.85 * stand.health;
      const inWetCover =
        spec.layer === 'ground_fern_moss' ||
        spec.layer === 'floating_aquatic' ||
        spec.layer === 'emergent_wetland'
          ? 0.55 * vigor
          : 0;
      return Math.max(atFlowers, inWetCover);
    }
  }
}

/** The part of this plant the diet values most, or null when it offers nothing it eats. */
export function bestStandForage(profile: ForageProfile, stand: FloraStand): ForageBite | null {
  const spec = FLORA_SPECIES_SPECS[stand.speciesId];
  if (!profile.layers.includes(spec.layer)) return null;
  let best: ForageBite | null = null;
  for (const key in profile.parts) {
    const part = key as ForagePart;
    const preference = profile.parts[part] ?? 0;
    if (preference <= 0) continue;
    const value = preference * standPartAvailability(stand, part, profile.toleratesToxicFoliage);
    if (value >= MIN_FORAGE_VALUE && (!best || value > best.value)) best = { part, value };
  }
  return best;
}

/** What the turf of a tile is worth to a grazer. */
export function swardForage(profile: ForageProfile, tile: TerrainTile): ForageBite | null {
  const preference = profile.parts.grass ?? 0;
  if (preference <= 0 || tile.biome === 'lava' || tile.grassBiomass <= MIN_GRAZED_SWARD + 0.03) return null;
  const value = preference * tile.grassBiomass * 0.7;
  return value >= MIN_FORAGE_VALUE ? { part: 'grass', value } : null;
}

/**
 * Whether an animal can get to a tile and stand on it to eat. A land animal keeps clear of
 * water and lava by more than two tiles, so food closer to them than that is out of reach.
 */
export function canFeedOnTile(
  speciesId: AnimalSpeciesId,
  domain: LocomotionDomain,
  tile: TerrainTile,
  terrain: TerrainGrid,
): boolean {
  if (tile.biome === 'lava') return false;
  if (domain === 'aerial') return canAerialPerchOn(tile.biome, speciesId, tile, terrain);
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const other = getTileByGrid(terrain, tile.gx + dx, tile.gy + dy);
      if (other && !isSafeForSpecies(speciesId, domain, other, terrain)) return false;
    }
  }
  return true;
}

/**
 * The plant, or patch of turf, most worth walking to within `rangeSim`: the most valued
 * food discounted by the walk. Only ground the animal can stand on is considered.
 */
export function findForageTarget(opts: {
  x: number;
  z: number;
  speciesId: AnimalSpeciesId;
  domain: LocomotionDomain;
  profile: ForageProfile;
  rangeSim: number;
  terrain: TerrainGrid;
  floraTileIndex: Map<number, FloraStand[]>;
  /** Answers `canFeedOnTile` from a lookup, when the caller keeps one. */
  canFeedOn?: (tile: TerrainTile) => boolean;
}): ForageTarget | null {
  const { x, z, profile, rangeSim, terrain, floraTileIndex } = opts;
  const { gx, gy } = worldToGrid(x, z, terrain);
  const tileRadius = Math.max(1, Math.ceil(rangeSim / terrain.tileSize));
  let best: ForageTarget | null = null;
  let bestScore = 0;

  for (let dy = -tileRadius; dy <= tileRadius; dy += 1) {
    for (let dx = -tileRadius; dx <= tileRadius; dx += 1) {
      const tile = getTileByGrid(terrain, gx + dx, gy + dy);
      if (!tile) continue;
      const tileDist = Math.hypot(
        wrapSimDelta(tile.x - x, terrain.patchSize),
        wrapSimDelta(tile.z - z, terrain.patchSize),
      );
      if (tileDist > rangeSim + terrain.tileSize) continue;
      if (
        opts.canFeedOn
          ? !opts.canFeedOn(tile)
          : !canFeedOnTile(opts.speciesId, opts.domain, tile, terrain)
      ) {
        continue;
      }
      const tileIdx = tile.gy * terrain.width + tile.gx;

      const sward = swardForage(profile, tile);
      if (sward && tileDist <= rangeSim) {
        const score = sward.value / (1 + tileDist * 0.28);
        if (score > bestScore) {
          bestScore = score;
          best = { ...sward, tileIdx, standId: null, x: tile.x, z: tile.z };
        }
      }

      const stands = floraTileIndex.get(tileIdx);
      if (!stands) continue;
      for (const stand of stands) {
        const bite = bestStandForage(profile, stand);
        if (!bite) continue;
        const dist = Math.hypot(
          wrapSimDelta(stand.x - x, terrain.patchSize),
          wrapSimDelta(stand.z - z, terrain.patchSize),
        );
        if (dist > rangeSim) continue;
        const score = bite.value / (1 + dist * 0.28);
        if (score > bestScore) {
          bestScore = score;
          best = { ...bite, tileIdx, standId: stand.id, x: stand.x, z: stand.z };
        }
      }
    }
  }
  return best;
}

/** True for a shrub, tree or climber: eating its leaves is browsing, not grazing. */
export function isBrowseLayer(stand: FloraStand): boolean {
  const layer = FLORA_SPECIES_SPECS[stand.speciesId].layer;
  return layer === 'shrub' || layer === 'canopy' || layer === 'climber';
}

/** Larger animals strip more fruit for the same fill. */
function fruitAppetite(speciesId: AnimalSpeciesId): number {
  return clamp(getSpeciesLifeHistory(speciesId).bodyRadiusSim / 0.25, 0.5, 2);
}

/**
 * One step of eating from a plant. Takes the part from the plant and returns the satiety
 * gained: fruit and seeds come off the crop, leaves and roots off the plant's size, and
 * flowers off its bloom. A plant that hosts invertebrates is left as it is.
 */
export function eatFromStand(
  speciesId: AnimalSpeciesId,
  stand: FloraStand,
  bite: ForageBite,
  dt: number,
): number {
  const quality = clamp(0.6 + bite.value, 0.6, 1.3);
  const wanted = FORAGE_INTAKE_PER_SEC * quality * dt;
  const spec = FLORA_SPECIES_SPECS[stand.speciesId];

  if (bite.part === 'fruit' || bite.part === 'seeds') {
    const perSatiety = FRUIT_PER_SATIETY * fruitAppetite(speciesId);
    const taken = Math.min(stand.fruiting, wanted * perSatiety);
    stand.fruiting = Math.max(0, stand.fruiting - taken);
    return taken / perSatiety;
  }
  if (bite.part === 'flowers') {
    const taken = Math.min(stand.flowering, wanted * FLOWERS_PER_SATIETY);
    stand.flowering = Math.max(0, stand.flowering - taken);
    return taken / FLOWERS_PER_SATIETY;
  }
  if (bite.part === 'invertebrates') return wanted;

  const perSatiety = FOLIAGE_PER_SATIETY * (spec.layer === 'canopy' ? 0.28 : 1);
  const taken = Math.min(Math.max(0, stand.growth - MIN_BROWSED_GROWTH), wanted * perSatiety);
  stand.growth = Math.max(Math.min(MIN_BROWSED_GROWTH, stand.growth), stand.growth - taken);
  return taken / perSatiety;
}

/** One step of grazing the turf of a tile. Returns the satiety gained. */
export function grazeSward(tile: TerrainTile, bite: ForageBite, dt: number): number {
  const quality = clamp(0.6 + bite.value, 0.6, 1.3);
  const wanted = FORAGE_INTAKE_PER_SEC * quality * dt;
  const taken = Math.min(Math.max(0, tile.grassBiomass - MIN_GRAZED_SWARD), wanted * SWARD_PER_SATIETY);
  tile.grassBiomass = Math.max(0, tile.grassBiomass - taken);
  return taken / SWARD_PER_SATIETY;
}
