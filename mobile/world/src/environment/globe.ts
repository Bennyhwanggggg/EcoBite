/**
 * The whole planet as ecology cells. Landforms come from the same seamless
 * noise the renderer uses for height; cover comes from the shared rules, so
 * the far side of the globe obeys the same borders as the home patch.
 */
import { BIOME_TYPES, type BiomeType } from '../sim/types';
import {
  classifyCell,
  type CellFields,
  type ClimateShift,
} from './climate';
import { groundIndexFor } from './ground';
import type { Lattice } from './lattice';
import { fbm3D, ridgedFbm3D } from './noise';
import { enforceEcologyRules, isMarineIndex, lavaRings } from './resolve';
import {
  ADJACENCY,
  BIOME_COUNT,
  BIOME_INDEX,
  getEnvironmentRules,
  isWaterIndex,
  type EnvironmentRules,
} from './rules';

const B = BIOME_INDEX;

/** `[x, y, z, startDot, heightScale]` for each alpine massif. */
const MASSIFS: readonly [number, number, number, number, number][] = [
  [-0.18, -0.94, -0.28, 0.948, 2.15],
  [0.86, 0.24, -0.45, 0.88, 1.85],
  [-0.86, -0.22, -0.46, 0.88, 1.82],
  [0.24, -0.18, -0.954, 0.88, 1.88],
  [-0.24, 0.18, 0.954, 0.88, 1.84],
  [0.58, -0.68, 0.45, 0.88, 1.72],
  [-0.62, -0.64, -0.45, 0.88, 1.72],
];

const INLAND_LAKES: readonly [number, number, number][] = [
  [0.16, -0.95, 0.26],
  [0.89, -0.18, 0.42],
  [-0.87, 0.22, 0.44],
  [-0.22, -0.26, -0.94],
  [0.24, -0.24, 0.94],
];

const VOLCANO_VENTS: readonly [number, number, number][] = [
  [-0.52, -0.32, 0.79],
  [0.46, -0.76, -0.46],
  [-0.78, -0.48, 0.4],
];

/**
 * Canopy and meadow noise mapped onto the rules' moisture and fertility
 * scales, so one set of thresholds serves the home patch and the globe.
 */
export const GLOBE_CANOPY_MID = 0.463;
export const GLOBE_MOISTURE_MID = 0.59;
export const GLOBE_MOISTURE_GAIN = 1.6;
export const GLOBE_FERTILITY_OFFSET = 0.14;

/** The planet's rotation axis runs through the two polar massifs. */
const POLE: readonly [number, number, number] = (() => {
  const l = Math.hypot(0.24, -0.18, -0.954);
  return [0.24 / l, -0.18 / l, -0.954 / l] as const;
})();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Seed-fixed landform inputs at one direction. Costly: about fifteen noise octaves. */
export type GlobeLandform = {
  /** Land-versus-sea signal before the diet's water shift. */
  landBase: number;
  massif: number;
  lakeCarve: number;
  inlandLake: boolean;
  kettle: number;
  ridge: number;
  /** Volcanic activity in [0, 1]: 1 at a vent, 0 beyond its reach. */
  volcanic: number;
};

export function sampleGlobeLandform(
  seed: number,
  ux: number,
  uy: number,
  uz: number,
  out: GlobeLandform = {
    landBase: 0, massif: 0, lakeCarve: 0, inlandLake: false, kettle: 0, ridge: 0, volcanic: 0,
  },
): GlobeLandform {
  const macro = fbm3D(ux * 2.5, uy * 2.5, uz * 2.5, seed + 101, 3);
  const arch = fbm3D(ux * 6.2, uy * 6.2, uz * 6.2, seed + 229, 4);
  const det = fbm3D(ux * 13.5, uy * 13.5, uz * 13.5, seed + 313, 3);
  const ridge = ridgedFbm3D(ux * 7.4, uy * 7.4, uz * 7.4, seed + 577, 3);

  let massif = 0;
  for (let i = 0; i < MASSIFS.length; i += 1) {
    const row = MASSIFS[i]!;
    const mx = row[0], my = row[1], mz = row[2], startDot = row[3], heightScale = row[4];
    const d = ux * mx + uy * my + uz * mz;
    if (d > startDot) {
      massif = Math.max(massif, smoothstep(startDot, 0.988, d) * (heightScale + ridge * 1.35));
    }
  }

  let lakeCarve = 0;
  let lakeRim = 0;
  let inlandLake = false;
  for (let i = 0; i < INLAND_LAKES.length; i += 1) {
    const row = INLAND_LAKES[i]!;
    const ld = ux * row[0] + uy * row[1] + uz * row[2];
    if (ld > 0.945) {
      inlandLake = true;
      lakeRim = Math.max(lakeRim, smoothstep(0.945, 0.968, ld) * 0.45);
      lakeCarve = Math.max(lakeCarve, smoothstep(0.968, 0.994, ld) * 1.48);
    }
  }

  let vent = -1;
  for (let i = 0; i < VOLCANO_VENTS.length; i += 1) {
    const row = VOLCANO_VENTS[i]!;
    vent = Math.max(vent, ux * row[0] + uy * row[1] + uz * row[2]);
  }
  const kettle = fbm3D(ux * 11.2, uy * 11.2, uz * 11.2, seed + 733, 2);

  out.landBase =
    (arch - 0.445) * 1.92 + (macro - 0.47) * 0.78 + (det - 0.5) * 0.36 + massif * 0.32 + lakeRim;
  out.massif = massif;
  out.lakeCarve = lakeCarve;
  out.inlandLake = inlandLake;
  out.kettle = kettle;
  out.ridge = ridge;
  // Activity falls off with angle from the vent; the detail noise gives flows a ragged edge.
  out.volcanic = Math.min(1, Math.max(0, 1 - (1 - vent) * 12.28 + (det - 0.5) * 0.1));
  return out;
}

export type GlobeElevation = { simElev: number; marine: boolean; slope: number };

/** Elevation in sim units at a landform sample under the current water shift. */
export function globeElevation(
  land: GlobeLandform,
  waterShift: number,
  out: GlobeElevation = { simElev: 0, marine: false, slope: 0 },
): GlobeElevation {
  const landSignal = land.landBase + waterShift;
  let inland = land.inlandLake;
  let lakeCarve = land.lakeCarve;
  // Kettle ponds inside broad continents, buffered from the sea.
  if (!inland && landSignal > 0.42 && land.massif < 0.35 && land.kettle > 0.72) {
    inland = true;
    lakeCarve = Math.max(lakeCarve, smoothstep(0.72, 0.86, land.kettle) * 1.25);
  }
  const contRidge =
    landSignal > 0.2
      ? Math.max(0, land.ridge - 0.54) * (2.6 + smoothstep(0.2, 0.65, landSignal) * 1.1)
      : 0;

  if (!inland && landSignal < 0 && land.massif < 0.25) {
    out.marine = true;
    out.simElev = landSignal * 1.48 - Math.max(0, -landSignal - 0.38) * 0.92;
  } else {
    const rawLand = 0.16 + Math.max(0, landSignal) * 0.82 + land.massif + contRidge - lakeCarve;
    out.marine = false;
    out.simElev = inland ? Math.max(-1.12, rawLand) : Math.max(0.06, rawLand);
  }
  out.slope = Math.min(
    0.95,
    Math.max(0.04, Math.abs(land.ridge - 0.48) * 1.35 + (land.massif + contRidge) * 0.24),
  );
  return out;
}

/** What the home patch currently looks like, which is what drives the rest of the planet. */
export type GlobeDrivers = {
  waterShift: number;
  lavaFraction: number;
  dirtFraction: number;
  /** Mean tree density over the home patch, relative to a settled default world. */
  treeVigor: number;
  /** Mean grass biomass over the home patch, relative to a settled default world. */
  biomass: number;
  /** The same four measures for a world resting at the default diet. */
  restDirtFraction: number;
  restTreeVigor: number;
  restBiomass: number;
};

export function globeClimateShift(drivers: GlobeDrivers): ClimateShift {
  return {
    elevationShift: drivers.waterShift,
    warmingC: 0,
    moistureShift:
      -0.714 * Math.max(0, drivers.dirtFraction - drivers.restDirtFraction) +
      0.3 * Math.max(0, drivers.treeVigor - drivers.restTreeVigor),
    fertilityShift: 0.3 * (drivers.biomass - drivers.restBiomass),
    volcanicShift: 1.965 * drivers.lavaFraction,
    marineVigor: 1,
  };
}

/** Cover of the home patch at a direction, or null outside it. Home tiles are authoritative there. */
export type HomeCoverLookup = (ux: number, uy: number, uz: number) => BiomeType | null;

/** Directions with `uy` above this may fall inside the home patch. */
const HOME_REACH_Y = 0.8;
/** Centre first, then a 3 x 3 spread over a cell, in cell units. Finer than a home tile. */
const FOOTPRINT: readonly (readonly [number, number])[] = [
  [0, 0], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5],
  [0, -0.5], [0, 0.5], [-0.5, 0], [0.5, 0],
];
/** How far toward a home neighbour a rim cell looks for the covers it must suit. */
const SEAM_STEPS: readonly number[] = [0.35, 0.6, 0.85, 1.1];

/** Deep water at the rim counts as its shallow margin. */
function shallowIndex(b: number): number {
  if (b === B.water_deep) return B.water_shallow;
  if (b === B.open_ocean) return B.coastal_shelf;
  return b;
}

const FACE_AXES: readonly (readonly [number, number, number])[] = [
  [0, 1, 2],
  [0, 1, 2],
  [1, 2, 0],
  [1, 2, 0],
  [2, 0, 1],
  [2, 0, 1],
];

export type GlobeEnvironment = {
  readonly seed: number;
  readonly resolution: number;
  readonly lattice: Lattice;
  /** Unit direction of each cell centre, `[x, y, z, ...]`. */
  readonly dirs: Float32Array;
  /** `BIOME_TYPES` index per cell. */
  readonly cover: Uint8Array;
  /** `GROUND_TYPES` index per cell. */
  readonly ground: Uint8Array;
  /** Rings from open lava per cell, capped at 5. */
  readonly lavaRing: Uint8Array;
  /** 1 where the cell and all its neighbours are alpine or snow, so snow may show on high facets. */
  readonly alpineCore: Uint8Array;
  /** Water cover a submerged spot inside a land cell takes. */
  readonly wetCover: Uint8Array;
  /** 1 on cells inside the home patch, whose cover mirrors the home tiles. */
  readonly pinned: Uint8Array;
  readonly moisture: Float32Array;
  readonly fertility: Float32Array;
  cellIndexOf: (ux: number, uy: number, uz: number) => number;
  /**
   * Recompute cover for the current drivers. Returns true when any cell changed.
   * Pass `force` when home cover along the rim changed, which the cells cannot see for themselves.
   */
  resolve: (drivers: GlobeDrivers, home?: HomeCoverLookup, force?: boolean) => boolean;
};

/**
 * Equi-angular cube-sphere cells: six faces of `resolution`² cells, each a
 * little larger than a terrain facet.
 */
export function createGlobeEnvironment(
  seed: number,
  generatorVersion?: number,
  resolution = 64,
): GlobeEnvironment {
  const rules: EnvironmentRules = getEnvironmentRules(generatorVersion);
  const n = resolution;
  const count = 6 * n * n;
  const dirs = new Float32Array(count * 3);

  const cellIndexOf = (ux: number, uy: number, uz: number): number => {
    const ax = Math.abs(ux), ay = Math.abs(uy), az = Math.abs(uz);
    let face: number;
    let major: number;
    let a: number;
    let b: number;
    if (ax >= ay && ax >= az) {
      face = ux >= 0 ? 0 : 1;
      major = ax;
      a = uy;
      b = uz;
    } else if (ay >= az) {
      face = uy >= 0 ? 2 : 3;
      major = ay;
      a = uz;
      b = ux;
    } else {
      face = uz >= 0 ? 4 : 5;
      major = az;
      a = ux;
      b = uy;
    }
    const inv = 1 / (major || 1);
    const u = Math.atan(a * inv) * (4 / Math.PI);
    const v = Math.atan(b * inv) * (4 / Math.PI);
    const i = Math.min(n - 1, Math.max(0, Math.floor((u + 1) * 0.5 * n)));
    const j = Math.min(n - 1, Math.max(0, Math.floor((v + 1) * 0.5 * n)));
    return face * n * n + j * n + i;
  };

  const faceDirection = (face: number, u: number, v: number, out: number[]): void => {
    const a = Math.tan(u * (Math.PI / 4));
    const b = Math.tan(v * (Math.PI / 4));
    const sign = face % 2 === 0 ? 1 : -1;
    const axes = FACE_AXES[face]!;
    const comp = [0, 0, 0];
    comp[axes[0]] = sign;
    comp[axes[1]] = a;
    comp[axes[2]] = b;
    const l = Math.hypot(comp[0]!, comp[1]!, comp[2]!);
    out[0] = comp[0]! / l;
    out[1] = comp[1]! / l;
    out[2] = comp[2]! / l;
  };

  const scratch = [0, 0, 0];
  const neighbours = new Int32Array(count * 8).fill(-1);
  for (let face = 0; face < 6; face += 1) {
    for (let j = 0; j < n; j += 1) {
      for (let i = 0; i < n; i += 1) {
        const cell = face * n * n + j * n + i;
        faceDirection(face, ((i + 0.5) / n) * 2 - 1, ((j + 0.5) / n) * 2 - 1, scratch);
        dirs[cell * 3] = scratch[0]!;
        dirs[cell * 3 + 1] = scratch[1]!;
        dirs[cell * 3 + 2] = scratch[2]!;
        let w = cell * 8;
        for (let dj = -1; dj <= 1; dj += 1) {
          for (let di = -1; di <= 1; di += 1) {
            if (di === 0 && dj === 0) continue;
            // Stepping past a face edge lands on the adjoining face; the direction lookup finds it.
            faceDirection(
              face,
              ((i + di + 0.5) / n) * 2 - 1,
              ((j + dj + 0.5) / n) * 2 - 1,
              scratch,
            );
            const other = cellIndexOf(scratch[0]!, scratch[1]!, scratch[2]!);
            let duplicate = other === cell;
            for (let k = cell * 8; k < w && !duplicate; k += 1) duplicate = neighbours[k] === other;
            neighbours[w] = duplicate ? -1 : other;
            w += 1;
          }
        }
      }
    }
  }
  const lattice: Lattice = { count, degree: 8, neighbours };

  // Seed-fixed fields, sampled once.
  const landBase = new Float32Array(count);
  const massif = new Float32Array(count);
  const lakeCarve = new Float32Array(count);
  const inlandLake = new Uint8Array(count);
  const kettle = new Float32Array(count);
  const ridge = new Float32Array(count);
  const volcanic = new Float32Array(count);
  const moisture = new Float32Array(count);
  const fertility = new Float32Array(count);
  const reefAffinity = new Float32Array(count);
  const polar = new Float32Array(count);
  const land: GlobeLandform = {
    landBase: 0, massif: 0, lakeCarve: 0, inlandLake: false, kettle: 0, ridge: 0, volcanic: 0,
  };
  for (let c = 0; c < count; c += 1) {
    const ux = dirs[c * 3]!, uy = dirs[c * 3 + 1]!, uz = dirs[c * 3 + 2]!;
    sampleGlobeLandform(seed, ux, uy, uz, land);
    landBase[c] = land.landBase;
    massif[c] = land.massif;
    lakeCarve[c] = land.lakeCarve;
    inlandLake[c] = land.inlandLake ? 1 : 0;
    kettle[c] = land.kettle;
    ridge[c] = land.ridge;
    volcanic[c] = land.volcanic;
    const canopy = fbm3D(ux * 9.2, uy * 9.2, uz * 9.2, seed + 1201, 3);
    const meadow = fbm3D(ux * 11.8, uy * 11.8, uz * 11.8, seed + 1553, 2);
    // Scaled so the rules' arid and forest thresholds fall where this noise is dry and lush.
    moisture[c] = GLOBE_MOISTURE_MID + (canopy - GLOBE_CANOPY_MID) * GLOBE_MOISTURE_GAIN;
    fertility[c] = meadow + GLOBE_FERTILITY_OFFSET;
    reefAffinity[c] = fbm3D(ux * 8.6, uy * 8.6, uz * 8.6, seed + 2311, 2) + uz * 0.14;
    polar[c] = Math.abs(ux * POLE[0] + uy * POLE[1] + uz * POLE[2]);
  }

  const cover = new Uint8Array(count);
  const ground = new Uint8Array(count);
  const lavaRing = new Uint8Array(count);
  const alpineCore = new Uint8Array(count);
  const wetCover = new Uint8Array(count);
  const pinned = new Uint8Array(count);
  const elevation = new Float32Array(count);
  const slope = new Float32Array(count);
  const marine = new Uint8Array(count);
  const previous = new Uint8Array(count);
  const raw = new Uint8Array(count);
  const lastPinned = new Uint8Array(count);
  let lastWaterShift = 0;
  let resolvedOnce = false;
  const seamMask = new Uint16Array(count);
  const locked = new Uint8Array(count);
  const elev: GlobeElevation = { simElev: 0, marine: false, slope: 0 };

  /**
   * Cells along the rim of the home patch must suit every home cover they
   * touch, not just the one tile a coarse cell happens to sample. Returns true
   * when a cell changed.
   */
  const repairSeam = (home: HomeCoverLookup): boolean => {
    locked.set(pinned);
    lavaRings(lattice, cover, lavaRing);
    // Home covers each rim cell overlaps or faces across its border with a home cell.
    for (let c = 0; c < count; c += 1) {
      if (pinned[c] === 1 || dirs[c * 3 + 1]! <= HOME_REACH_Y) continue;
      const cx = dirs[c * 3]!, cy = dirs[c * 3 + 1]!, cz = dirs[c * 3 + 2]!;
      for (let k = c * 8; k < c * 8 + 8; k += 1) {
        const p = neighbours[k]!;
        if (p < 0 || pinned[p] !== 1) continue;
        for (const t of SEAM_STEPS) {
          const got = home(
            cx + (dirs[p * 3]! - cx) * t,
            cy + (dirs[p * 3 + 1]! - cy) * t,
            cz + (dirs[p * 3 + 2]! - cz) * t,
          );
          if (got) seamMask[c]! |= 1 << shallowIndex(B[got]);
        }
      }
    }
    let changed = false;
    for (let c = 0; c < count; c += 1) {
      if (pinned[c] === 1 || dirs[c * 3 + 1]! <= HOME_REACH_Y) continue;
      // A neighbour that straddles the rim carries home ground this cell's facets can meet too.
      let mask = seamMask[c]!;
      for (let k = c * 8; k < c * 8 + 8; k += 1) {
        const nb = neighbours[k]!;
        if (nb >= 0 && pinned[nb] !== 1) mask |= seamMask[nb]!;
      }
      if (mask === 0) continue;
      const suits = (candidate: number): boolean => {
        for (let b = 0; b < BIOME_COUNT; b += 1) {
          if ((mask & (1 << b)) !== 0 && ADJACENCY[candidate * BIOME_COUNT + b] !== 1) return false;
        }
        return lavaRing[c]! >= rules.minLavaDistance[BIOME_TYPES[candidate]!];
      };
      locked[c] = 1;
      const current = cover[c]!;
      if (suits(shallowIndex(current))) continue;
      const options = isWaterIndex(current)
        ? [marine[c] === 1 ? B.coastal_shelf : B.water_shallow, B.coastal_shelf, B.water_shallow]
        : [B.grass, B.mountain, B.shore, B.dirt];
      const pick = options.find(suits);
      if (pick === undefined) continue;
      cover[c] = pick;
      changed = true;
    }
    return changed;
  };

  const resolve = (drivers: GlobeDrivers, home?: HomeCoverLookup, force = false): boolean => {
    previous.set(cover);
    const shift = globeClimateShift(drivers);

    for (let c = 0; c < count; c += 1) {
      land.landBase = landBase[c]!;
      land.massif = massif[c]!;
      land.lakeCarve = lakeCarve[c]!;
      land.inlandLake = inlandLake[c] === 1;
      land.kettle = kettle[c]!;
      land.ridge = ridge[c]!;
      globeElevation(land, drivers.waterShift, elev);
      elevation[c] = elev.simElev;
      slope[c] = elev.slope;
      marine[c] = elev.marine ? 1 : 0;
    }

    const fields: CellFields = {
      elevation: 0, marine: false, reefAffinity: 0, slope: 0, volcanic: 0,
      moisture: 0, fertility: 0, touchesWater: false, polar: 0,
    };
    seamMask.fill(0);
    for (let c = 0; c < count; c += 1) {
      pinned[c] = 0;
      if (home && dirs[c * 3 + 1]! > HOME_REACH_Y) {
        // A cell mirrors the home patch only when it lies wholly inside it. A cell that
        // straddles the rim stays a globe cell and remembers which home covers it overlaps.
        const face = Math.floor(c / (n * n));
        const j = Math.floor((c % (n * n)) / n);
        const i = c % n;
        let inside = 0;
        let centre: BiomeType | null = null;
        let mask = 0;
        for (let k = 0; k < FOOTPRINT.length; k += 1) {
          const [du, dv] = FOOTPRINT[k]!;
          faceDirection(face, ((i + 0.5 + du) / n) * 2 - 1, ((j + 0.5 + dv) / n) * 2 - 1, scratch);
          const got = home(scratch[0]!, scratch[1]!, scratch[2]!);
          if (!got) continue;
          inside += 1;
          mask |= 1 << shallowIndex(B[got]);
          if (k === 0) centre = got;
        }
        if (inside === FOOTPRINT.length && centre) {
          pinned[c] = 1;
          cover[c] = B[centre];
          continue;
        }
        seamMask[c] = mask;
      }
      fields.elevation = elevation[c]!;
      fields.marine = marine[c] === 1;
      fields.reefAffinity = reefAffinity[c]!;
      fields.slope = slope[c]!;
      fields.volcanic = volcanic[c]!;
      fields.moisture = moisture[c]!;
      fields.fertility = fertility[c]!;
      // A globe cell is wider than a bank, so only ground at the waterline itself reads as shore.
      fields.touchesWater = false;
      fields.polar = polar[c]!;
      cover[c] = classifyCell(fields, shift, rules);
    }

    // Same raw classification, same pins and same waterline as last time: the rule pass would
    // reproduce the map it already made.
    let same = !force && resolvedOnce && drivers.waterShift === lastWaterShift;
    for (let c = 0; c < count && same; c += 1) {
      same = cover[c] === raw[c] && pinned[c] === lastPinned[c];
    }
    if (same) {
      cover.set(previous);
      return false;
    }
    raw.set(cover);
    lastPinned.set(pinned);
    lastWaterShift = drivers.waterShift;
    resolvedOnce = true;

    enforceEcologyRules(lattice, cover, rules, pinned);
    if (home && repairSeam(home)) enforceEcologyRules(lattice, cover, rules, locked);

    lavaRings(lattice, cover, lavaRing);
    let changed = false;
    for (let c = 0; c < count; c += 1) {
      const b = cover[c]!;
      if (b !== previous[c]) changed = true;
      let marineEdge = false;
      let snowEdge = false;
      let alpine = b === B.mountain || b === B.snow_peak;
      let wet = marine[c] === 1 ? B.coastal_shelf : B.water_shallow;
      for (let k = c * 8; k < c * 8 + 8; k += 1) {
        const nb = neighbours[k]!;
        if (nb < 0) continue;
        const nbCover = cover[nb]!;
        if (isMarineIndex(nbCover)) {
          marineEdge = true;
          wet = B.coastal_shelf;
        }
        if (nbCover === B.snow_peak) snowEdge = true;
        if (nbCover !== B.mountain && nbCover !== B.snow_peak) alpine = false;
      }
      alpineCore[c] = alpine ? 1 : 0;
      // A puddle inside a land cell must be a cover the cell itself may border.
      wetCover[c] =
        isWaterIndex(b) || ADJACENCY[b * BIOME_COUNT + wet] !== 1 || lavaRing[c]! <= 1 ? b : wet;
      ground[c] = groundIndexFor(b, {
        lavaRing: lavaRing[c]!,
        slope: slope[c]!,
        elevation: elevation[c]!,
        marineEdge,
        alpineCore: alpine,
        snowEdge,
      });
    }
    return changed;
  };

  return {
    seed,
    resolution: n,
    lattice,
    dirs,
    cover,
    ground,
    lavaRing,
    alpineCore,
    wetCover,
    pinned,
    moisture,
    fertility,
    cellIndexOf,
    resolve,
  };
}

/** Cover name at a cell. */
export function globeCoverAt(globe: GlobeEnvironment, cell: number): BiomeType {
  return BIOME_TYPES[globe.cover[cell]!]!;
}
