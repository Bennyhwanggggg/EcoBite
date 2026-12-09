import * as THREE from 'three';

import {
  isCoastalShoreTile,
  isFreshwaterAnimal,
  isFreshwaterBiome,
  isFreshwaterShoreTile,
  isMarineAnimal,
  isMarineBiome,
} from '../sim/marineWater';
import {
  GLOBE_CANOPY_MID,
  GLOBE_FERTILITY_OFFSET,
  GLOBE_MOISTURE_GAIN,
  GLOBE_MOISTURE_MID,
  createGlobeEnvironment,
  globeElevation,
  sampleGlobeLandform,
  type GlobeDrivers,
  type GlobeElevation,
  type GlobeEnvironment,
  type GlobeLandform,
} from '../environment/globe';
import { groundIsWalkable, groundTurfFactor } from '../environment/ground';
import { GROUND_TYPES, getEnvironmentRules, type GroundType } from '../environment/rules';
import {
  createTerrainGrid,
  describeTerrainEnvironment,
  isWaterBiome,
  wrapSimCoord,
} from '../sim/terrain';
import { BIOME_TYPES, type BiomeType, type TerrainGrid, type TerrainTile } from '../sim/types';
import { sculptSphericalRelief } from './mountains';
import {
  RENDER_ELEVATION_SCALE,
  RENDER_HORIZONTAL_SCALE,
  WORLD,
} from './palette';
import {
  computeSphereTangentBasis,
  coordsToSphereDirection,
  directionToSpherePoint,
  fibonacciSphereDirection,
  noise3D,
  sphereDirectionToCoords,
} from './sphereMath';

export type HabitatCategory =
  | 'terrestrial'
  | 'aquatic'
  | 'amphibious'
  | 'aerial';

export type BiomeFocusTarget =
  | 'forest'
  | 'lake'
  | 'pond'
  | 'ocean'
  | 'mountains'
  | 'volcano';

export type TerrainSample = {
  /** Elevation in render world units relative to waterLevel (`0`). */
  height: number;
  /** Positive water depth below water surface (`0` on land). */
  waterDepth: number;
  /** 0..1 intensity of molten lava fissures / active lava tile. */
  lavaIntensity: number;
  /** 0..1 interpolated edible grass/kelp biomass from `TerrainGrid`. */
  grassBiomass: number;
  /** 0..1 interpolated tree canopy density from `TerrainGrid`. */
  treeDensity: number;
  /** 0..1 terrain steepness. */
  slope: number;
  /** Exact biome type from `sim/types.ts`. */
  biome: BiomeType;
  /** Ground under the cover, from the environment rules. */
  ground: GroundType;
  /** Rings from open lava: 0 on lava, 1 touching it, 5 or more is far. */
  lavaRing: number;
};

export type TerrainField = {
  readonly seed: number;
  readonly sphereRadius: number;
  readonly worldRadius: number;
  readonly horizontalScale: number;
  readonly elevationScale: number;
  waterLevel: number;
  getSimGrid: () => TerrainGrid;
  /** Cheap signature of the sim grid, for throttling full-globe resamples. */
  getGridDigest: () => number;
  /** Bind a live `session.state.terrain` grid; returns true when geometry/props need refresh. */
  setSimGrid: (grid: TerrainGrid) => boolean;
  simToRender: (sx: number, sz: number) => { x: number; z: number };
  renderToSim: (rx: number, rz: number) => { x: number; z: number };
  sample: (rx: number, rz: number) => TerrainSample;
  heightAt: (rx: number, rz: number) => number;
  /** Singularity-free 3D unit-direction query on the closed 360° sphere. */
  sampleAtDirection: (ux: number, uy: number, uz: number) => TerrainSample;
  /** Write a direction sample into `out` so a per-frame caller can reuse one object. */
  fillSampleAtDirection: (ux: number, uy: number, uz: number, out: TerrainSample) => TerrainSample;
  /** Write a chart sample into `out` so a per-frame caller can reuse one object. */
  fillSample: (rx: number, rz: number, out: TerrainSample) => TerrainSample;
  heightAtDirection: (ux: number, uy: number, uz: number) => number;
  directionFromCoords: (rx: number, rz: number, out?: THREE.Vector3) => THREE.Vector3;
  coordsFromDirection: (ux: number, uy: number, uz: number) => { x: number; z: number };
  pointFromDirection: (
    ux: number,
    uy: number,
    uz: number,
    elevation: number,
    out?: THREE.Vector3,
  ) => THREE.Vector3;
  /** Exact 3D position in `patchRoot` space on sphere of radius `sphereRadius + elevation`. */
  spherePoint: (rx: number, rz: number, elevation: number, out?: THREE.Vector3) => THREE.Vector3;
  /** Unit radial normal of the sphere at `(rx, rz)` in `patchRoot` space. */
  sphereNormal: (rx: number, rz: number, out?: THREE.Vector3) => THREE.Vector3;
  /** Surface normal including terrain slope on the sphere in `patchRoot` space. */
  surfaceNormal: (rx: number, rz: number, out?: THREE.Vector3) => THREE.Vector3;
  /** Singularity-free surface normal at unit direction `(ux, uy, uz)` (exact at poles & antipode). */
  surfaceNormalAtDirection: (
    ux: number,
    uy: number,
    uz: number,
    out?: THREE.Vector3,
  ) => THREE.Vector3;
  constrainToHabitat: (
    rx: number,
    rz: number,
    habitat: HabitatCategory,
    speciesId?: string,
  ) => { x: number; z: number; sample: TerrainSample };
  /** Singularity-free 3D geodesic habitat constraint on the closed 360° sphere. */
  constrainDirectionToHabitat: (
    ux: number,
    uy: number,
    uz: number,
    habitat: HabitatCategory,
    speciesId?: string,
  ) => { ux: number; uy: number; uz: number; sample: TerrainSample };
  /** True when a sample already in hand is legal, without sampling the globe again. */
  sampleIsHabitat: (
    sample: TerrainSample,
    habitat: HabitatCategory,
    speciesId?: string,
  ) => boolean;
  /** True when the direction is already legal, without searching for a replacement. */
  directionIsHabitat: (
    ux: number,
    uy: number,
    uz: number,
    habitat: HabitatCategory,
    speciesId?: string,
  ) => boolean;
  findHabitatPoint: (
    habitat: HabitatCategory,
    index: number,
    speciesOffset?: number,
    speciesId?: string,
  ) => { x: number; z: number; sample: TerrainSample };
  /** Uniform global 360° habitat sampler across all continents, lakes, reefs, and oceans. */
  findGlobalHabitatDirection: (
    habitat: HabitatCategory,
    index: number,
    speciesOffset?: number,
    speciesId?: string,
  ) => { ux: number; uy: number; uz: number; sample: TerrainSample };
  findBiomeFocusPose: (biome: BiomeFocusTarget) => {
    panX: number;
    panZ: number;
    height: number;
    yaw: number;
    pitch: number;
  };
  /**
   * Bumps when the sim grid changes height queries. Render caches must refresh.
   * Steady frames do not resample the globe.
   */
  readonly sampleRevision: number;
  /** Ecology cells for the whole planet. Cover outside the home patch comes from here. */
  readonly globe: GlobeEnvironment;
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

const BIOME_DIGEST_WEIGHT: Record<BiomeType, number> = {
  open_ocean: -6.1,
  kelp_forest: -4.9,
  coral_reef: -4.2,
  water_deep: -3.7,
  coastal_shelf: -2.6,
  water_shallow: -1.9,
  shore: 0.7,
  grass: 1.3,
  flower_meadow: 2.9,
  forest: 4.7,
  dirt: 6.1,
  mountain: 8.3,
  snow_peak: 10.9,
  lava: 17.3,
};

/** Facets at or above these render heights read as alpine rock and as snow. */
const ALPINE_HEIGHT = 4.9;
const SNOW_HEIGHT = 8.5;
const SNOW_LAVA_RING = getEnvironmentRules().minLavaDistance.snow_peak;

export function createTerrainField(
  seed = 20261128,
  initialGrid?: TerrainGrid,
  sphereRadius = WORLD.sphereRadius,
  worldRadius = WORLD.worldRadius,
): TerrainField {
  let simGrid: TerrainGrid = initialGrid ?? createTerrainGrid(seed);
  let homeEnvironment = describeTerrainEnvironment(simGrid);
  const baselineGrid = createTerrainGrid(seed);
  const globe = createGlobeEnvironment(seed, simGrid.generatorVersion);
  let lastGridDigest = computeGridDigest(simGrid);
  let lastHeavyShape = computeShapeDigest(simGrid);
  let lastSeamDigest = computeSeamDigest(simGrid);
  let sampleRevision = 1;
  /** Waterline offset as it is right now. Heights follow it closely; cover follows it in coarser steps. */
  let liveWaterShift = 0;

  function gridMeans(g: TerrainGrid): { tree: number; biomass: number; dirt: number; lava: number } {
    let bioSum = 0;
    let treeSum = 0;
    let lavaCount = 0;
    let dirtCount = 0;
    const len = Math.max(1, g.tiles.length);
    for (let i = 0; i < g.tiles.length; i += 1) {
      const t = g.tiles[i]!;
      bioSum += t.grassBiomass;
      treeSum += t.treeDensity;
      if (t.biome === 'lava') lavaCount += 1;
      if (t.biome === 'dirt') dirtCount += 1;
    }
    return {
      tree: THREE.MathUtils.clamp(treeSum / len / 0.22, 0.14, 1.32),
      biomass: THREE.MathUtils.clamp(bioSum / len / 0.42, 0.18, 1.28),
      dirt: dirtCount / len,
      lava: lavaCount / len,
    };
  }
  const rest = gridMeans(baselineGrid);
  const drivers: GlobeDrivers = {
    waterShift: 0,
    lavaFraction: rest.lava,
    dirtFraction: rest.dirt,
    treeVigor: rest.tree,
    biomass: rest.biomass,
    restDirtFraction: rest.dirt,
    restTreeVigor: rest.tree,
    restBiomass: rest.biomass,
  };

  /** Home tiles are the authority inside the home patch; everywhere else the globe cells are. */
  function homeCoverAtDirection(ux: number, uy: number, uz: number): BiomeType | null {
    if (uy <= 0.82) return null;
    const coords = sphereDirectionToCoords(ux, uy, uz, sphereRadius);
    const patchHalf = simGrid.patchSize * 0.5 * RENDER_HORIZONTAL_SCALE;
    const boxDist = Math.max(Math.abs(coords.x), Math.abs(coords.z));
    if (smoothstep(patchHalf - 1.2, patchHalf + 11.4, boxDist) >= 0.5) return null;
    return nearestHomeTile(coords.x, coords.z).biome;
  }

  /**
   * The rest of the planet follows what the home patch has actually become.
   * Returns true when heights or cover outside the home patch changed.
   */
  function syncGlobalEcoDrivers(g: TerrainGrid, force = false): boolean {
    const now = gridMeans(g);
    let elevDiffSum = 0;
    const len = Math.max(1, g.tiles.length);
    for (let i = 0; i < g.tiles.length; i += 1) {
      if (baselineGrid.tiles[i]) {
        elevDiffSum += g.tiles[i]!.elevation - baselineGrid.tiles[i]!.elevation;
      }
    }
    const waterShift =
      Math.round(THREE.MathUtils.clamp(elevDiffSum / len, -0.35, 0.35) * 1000) / 1000;
    const heightsMoved = waterShift !== liveWaterShift;
    liveWaterShift = waterShift;
    // Cover outside the home patch is a pure function of these stepped values, so a world
    // rebuilt from its save shows the same planet, and grazing or regrowth too small to
    // cross a step does not walk the cells again.
    const lava = (Math.round((now.lava * len) / 3) * 3) / len;
    const dirt = (Math.round((now.dirt * len) / 6) * 6) / len;
    const tree = Math.round(now.tree * 25) / 25;
    const biomass = Math.round(now.biomass * 25) / 25;
    const water = Math.round(waterShift * 150) / 150;
    if (
      !force &&
      lava === drivers.lavaFraction &&
      dirt === drivers.dirtFraction &&
      tree === drivers.treeVigor &&
      biomass === drivers.biomass &&
      water === drivers.waterShift
    ) {
      return heightsMoved;
    }
    drivers.lavaFraction = lava;
    drivers.dirtFraction = dirt;
    drivers.treeVigor = tree;
    drivers.biomass = biomass;
    drivers.waterShift = water;
    return globe.resolve(drivers, homeCoverAtDirection, force) || heightsMoved;
  }
  syncGlobalEcoDrivers(simGrid, true);

  function computeGridDigest(g: TerrainGrid): number {
    let acc = g.tiles.length;
    for (let i = 0; i < g.tiles.length; i += 1) {
      const t = g.tiles[i]!;
      acc +=
        t.elevation * 13.7 +
        t.grassBiomass * 7.3 +
        t.treeDensity * 5.1 +
        BIOME_DIGEST_WEIGHT[t.biome] * (1 + (i % 7) * 0.13);
    }
    return acc;
  }

  /** Elevation and cover only: what moves heights and habitat, as opposed to biomass drift. */
  function computeShapeDigest(g: TerrainGrid): number {
    let acc = 0;
    for (let i = 0; i < g.tiles.length; i += 1) {
      const t = g.tiles[i]!;
      acc += t.elevation * 13.7 + BIOME_DIGEST_WEIGHT[t.biome] * (1 + (i % 7) * 0.13);
    }
    return acc;
  }

  /** Cover along the rim of the home patch, where it meets the globe cells. */
  function computeSeamDigest(g: TerrainGrid): number {
    let acc = 0;
    const { width, height, tiles } = g;
    for (let i = 0; i < tiles.length; i += 1) {
      const gx = i % width;
      const gy = (i - gx) / width;
      if (gx > 1 && gx < width - 2 && gy > 1 && gy < height - 2) continue;
      acc += BIOME_DIGEST_WEIGHT[tiles[i]!.biome] * (1 + (i % 11) * 0.37);
    }
    return acc;
  }

  /**
   * Past the rim of the home patch the nearest rim tile carries on, so the
   * strip that blends into the globe continues the land beside it.
   */
  function tileIndexClamped(gx: number, gy: number): number {
    const cx = Math.min(simGrid.width - 1, Math.max(0, gx));
    const cy = Math.min(simGrid.height - 1, Math.max(0, gy));
    return cy * simGrid.width + cx;
  }

  function tileClamped(gx: number, gy: number): TerrainTile {
    return simGrid.tiles[tileIndexClamped(gx, gy)]!;
  }

  function nearestHomeTileIndex(rx: number, rz: number): number {
    const half = simGrid.patchSize * 0.5;
    const fx = ((rx / RENDER_HORIZONTAL_SCALE + half) / simGrid.patchSize) * simGrid.width - 0.5;
    const fy = ((rz / RENDER_HORIZONTAL_SCALE + half) / simGrid.patchSize) * simGrid.height - 0.5;
    return tileIndexClamped(Math.round(fx), Math.round(fy));
  }

  function nearestHomeTile(rx: number, rz: number): TerrainTile {
    return simGrid.tiles[nearestHomeTileIndex(rx, rz)]!;
  }

  type PointCover = {
    simElev: number;
    grassBiomass: number;
    treeDensity: number;
    slope: number;
    biome: BiomeType;
    ground: GroundType;
    lavaRing: number;
    /** High facets here may carry snow. */
    alpineCore: boolean;
    /** Water cover a submerged spot here takes. */
    wet: BiomeType;
  };

  const homePoint: PointCover = {
    simElev: 0,
    grassBiomass: 0,
    treeDensity: 0,
    slope: 0,
    biome: 'grass',
    ground: 'turf',
    lavaRing: 0,
    alpineCore: false,
    wet: 'water_shallow',
  };
  const globalPoint: PointCover = {
    simElev: 0,
    grassBiomass: 0,
    treeDensity: 0,
    slope: 0,
    biome: 'grass',
    ground: 'turf',
    lavaRing: 0,
    alpineCore: false,
    wet: 'water_shallow',
  };

  function interpolateHomeGrid(rx: number, rz: number): PointCover {
    const half = simGrid.patchSize * 0.5;
    const fx = ((rx / RENDER_HORIZONTAL_SCALE + half) / simGrid.patchSize) * simGrid.width - 0.5;
    const fy = ((rz / RENDER_HORIZONTAL_SCALE + half) / simGrid.patchSize) * simGrid.height - 0.5;

    const gx0 = Math.floor(fx);
    const gy0 = Math.floor(fy);
    const tx = smoothstep(0, 1, fx - gx0);
    const ty = smoothstep(0, 1, fy - gy0);

    const t00 = tileClamped(gx0, gy0);
    const t10 = tileClamped(gx0 + 1, gy0);
    const t01 = tileClamped(gx0, gy0 + 1);
    const t11 = tileClamped(gx0 + 1, gy0 + 1);
    const elevTop = t00.elevation + (t10.elevation - t00.elevation) * tx;
    const elevBot = t01.elevation + (t11.elevation - t01.elevation) * tx;
    const slopeTop = t00.slope + (t10.slope - t00.slope) * tx;
    const slopeBot = t01.slope + (t11.slope - t01.slope) * tx;

    const nearestIdx = tileIndexClamped(Math.round(fx), Math.round(fy));
    const nearest = simGrid.tiles[nearestIdx]!;
    const ground = GROUND_TYPES[homeEnvironment.ground[nearestIdx]!]!;
    homePoint.simElev = elevTop + (elevBot - elevTop) * ty;
    // Cover follows the nearest tile; blending biomass across a border would grow grass on ash.
    homePoint.grassBiomass = nearest.grassBiomass;
    homePoint.treeDensity = nearest.treeDensity;
    homePoint.slope = slopeTop + (slopeBot - slopeTop) * ty;
    homePoint.biome = nearest.biome;
    homePoint.ground = ground;
    homePoint.lavaRing = homeEnvironment.lavaRing[nearestIdx]!;
    homePoint.alpineCore = homeEnvironment.alpineCore[nearestIdx] === 1;
    homePoint.wet =
      isMarineBiome(nearest.biome) || homeEnvironment.marineEdge[nearestIdx] === 1
        ? 'coastal_shelf'
        : 'water_shallow';
    return homePoint;
  }

  const landScratch: GlobeLandform = {
    landBase: 0, massif: 0, lakeCarve: 0, inlandLake: false, kettle: 0, ridge: 0, volcanic: 0,
  };
  const elevScratch: GlobeElevation = { simElev: 0, marine: false, slope: 0 };

  /**
   * Seamless 360° landform evaluated from `(ux, uy, uz)`, with cover read from
   * the globe's ecology cells so borders obey the shared rules.
   */
  function evaluateGlobalSpherePoint(ux: number, uy: number, uz: number): PointCover {
    sampleGlobeLandform(seed, ux, uy, uz, landScratch);
    globeElevation(landScratch, liveWaterShift, elevScratch);

    const cell = globe.cellIndexOf(ux, uy, uz);
    const biome = BIOME_TYPES[globe.cover[cell]!]!;
    const ground = GROUND_TYPES[globe.ground[cell]!]!;
    const turf = groundTurfFactor(ground);
    const canopy =
      (globe.moisture[cell]! - GLOBE_MOISTURE_MID) / GLOBE_MOISTURE_GAIN + GLOBE_CANOPY_MID;
    const meadow = globe.fertility[cell]! - GLOBE_FERTILITY_OFFSET;

    const grassBiomass =
      biome === 'lava' || biome === 'snow_peak'
        ? 0
        : THREE.MathUtils.clamp((0.54 + meadow * 0.38) * drivers.biomass, 0.08, 0.96) *
          (isWaterBiome(biome) ? 1 : turf);
    const treeDensity =
      biome === 'forest'
        ? THREE.MathUtils.clamp((0.56 + canopy * 0.38) * drivers.treeVigor, 0.14, 0.96)
        : (biome === 'grass' && ground === 'turf') || biome === 'flower_meadow'
          ? THREE.MathUtils.clamp(canopy * 0.15 * drivers.treeVigor, 0, 0.28)
          : biome === 'mountain' && ground === 'alpine_turf'
            ? THREE.MathUtils.clamp(0.08 * drivers.treeVigor, 0, 0.16)
            : 0;

    globalPoint.simElev = elevScratch.simElev;
    globalPoint.grassBiomass = grassBiomass;
    globalPoint.treeDensity = treeDensity;
    globalPoint.slope = elevScratch.slope;
    globalPoint.biome = biome;
    globalPoint.ground = ground;
    globalPoint.lavaRing = globe.lavaRing[cell]!;
    globalPoint.alpineCore = globe.alpineCore[cell] === 1;
    globalPoint.wet = BIOME_TYPES[globe.wetCover[cell]!]!;
    return globalPoint;
  }

  const coordScratch = { x: 0, z: 0 };
  const habitatProbe: TerrainSample = {
    height: 0,
    waterDepth: 0,
    lavaIntensity: 0,
    grassBiomass: 0,
    treeDensity: 0,
    slope: 0,
    biome: 'grass',
    ground: 'turf',
    lavaRing: 0,
  };
  const evalScratch = {
    height: 0,
    lavaIntensity: 0,
    biome: 'grass' as BiomeType,
    ground: 'turf' as GroundType,
    lavaRing: 0,
    grassBiomass: 0,
    treeDensity: 0,
    slope: 0,
  };

  function evaluateDirection(ux: number, uy: number, uz: number): typeof evalScratch {
    const inv = 1 / (Math.hypot(ux, uy, uz) || 1);
    const nx = ux * inv, ny = THREE.MathUtils.clamp(uy * inv, -1, 1), nz = uz * inv;

    const patchHalf = simGrid.patchSize * 0.5 * RENDER_HORIZONTAL_SCALE; // 57.6
    let rx = 0;
    let rz = 0;
    let globalBlend = 1;
    if (ny > 0.82) {
      const coords = sphereDirectionToCoords(nx, ny, nz, sphereRadius, coordScratch);
      rx = coords.x;
      rz = coords.z;
      const boxDist = Math.max(Math.abs(rx), Math.abs(rz));
      // Keep the entire 32x32 `simGrid` (`[-57.6, +57.6]^2`, including corner tiles at `+-55.8`)
      // faithful to live simulation tiles, then blend smoothly across `[56.4, 69.0]` onto the 360° globe.
      globalBlend = smoothstep(patchHalf - 1.2, patchHalf + 11.4, boxDist);
    }

    let point: PointCover;
    let simElev: number;
    let slope: number;
    if (globalBlend >= 0.999) {
      point = evaluateGlobalSpherePoint(nx, ny, nz);
      simElev = point.simElev;
      slope = point.slope;
    } else if (globalBlend <= 0.001) {
      point = interpolateHomeGrid(rx, rz);
      simElev = point.simElev;
      slope = point.slope;
    } else {
      const hm = interpolateHomeGrid(rx, rz);
      const gl = evaluateGlobalSpherePoint(nx, ny, nz);
      simElev = THREE.MathUtils.lerp(hm.simElev, gl.simElev, globalBlend);
      slope = THREE.MathUtils.lerp(hm.slope, gl.slope, globalBlend);
      // Height blends across the seam; cover never does, so each side keeps a legal map.
      point = globalBlend < 0.5 ? hm : gl;
      // Rim land that the blend pulls under a neighbouring sea floods as sea shelf, not as a pond.
      if (point === hm && (isMarineBiome(gl.biome) || gl.wet === 'coastal_shelf')) {
        hm.wet = 'coastal_shelf';
      }
    }
    const nearestBiome = point.biome;

    let h = sculptSphericalRelief(nx, ny, nz, simElev, nearestBiome, seed);

    // The home volcano's cone is a landform and stands whether or not lava is flowing.
    const calderaX = -13.2 * RENDER_HORIZONTAL_SCALE;
    const calderaZ = 12.2 * RENDER_HORIZONTAL_SCALE;
    const distCaldera = globalBlend < 0.95 ? Math.hypot(rx - calderaX, rz - calderaZ) : 999;
    const calderaGlow =
      distCaldera < 40 ? Math.exp(-(distCaldera * distCaldera) / (2 * 9.5 * 9.5)) * (1 - globalBlend) : 0;
    const craterCore = smoothstep(4.2, 1.2, distCaldera);
    if (calderaGlow > 0.15 && h > -0.02) {
      h = Math.max(0.1, h + calderaGlow * 1.4 - craterCore * 0.9);
    }

    // Molten glow exists only on ground the rules call open lava.
    let lavaIntensity = 0;
    if (nearestBiome === 'lava') {
      const crackWeb = Math.pow(
        Math.max(0, 1 - Math.abs(noise3D(nx * 58, ny * 58, nz * 58, seed + 909)) * 2.5),
        1.5,
      );
      lavaIntensity = THREE.MathUtils.clamp(0.5 + Math.max(crackWeb, craterCore) * 0.5, 0, 1);
      h = Math.max(0.1, h - lavaIntensity * 0.24);
    }

    // Height refines cover inside a cell, and only toward covers the cell may border.
    let biome: BiomeType = nearestBiome;
    let ground: GroundType = point.ground;
    if (nearestBiome === 'lava' || nearestBiome === 'snow_peak') {
      // Open lava and permanent snow are decided by the cells alone.
    } else if (h < 0) {
      if (!isWaterBiome(nearestBiome) && isWaterBiome(point.wet)) {
        biome = point.wet;
        ground = biome === 'coastal_shelf' ? 'shelf_sand' : 'lake_silt';
      }
    } else if (isWaterBiome(nearestBiome)) {
      biome = 'shore';
      ground = isMarineBiome(nearestBiome) ? 'sand' : 'mud';
    } else if (h >= SNOW_HEIGHT && point.alpineCore && point.lavaRing >= SNOW_LAVA_RING) {
      biome = 'snow_peak';
      ground = 'snow';
    } else if (h >= ALPINE_HEIGHT && nearestBiome !== 'mountain') {
      biome = 'mountain';
      ground = point.lavaRing <= 1 ? 'basalt' : 'scree';
    }
    const refined = biome !== nearestBiome;

    evalScratch.height = h;
    evalScratch.lavaIntensity = lavaIntensity;
    evalScratch.biome = biome;
    evalScratch.ground = ground;
    evalScratch.lavaRing = point.lavaRing;
    evalScratch.grassBiomass = refined ? 0 : point.grassBiomass;
    evalScratch.treeDensity = refined ? 0 : point.treeDensity;
    evalScratch.slope = slope;
    return evalScratch;
  }

  const _dirScratch = new THREE.Vector3();
  const _tEast = new THREE.Vector3();
  const _tUp = new THREE.Vector3();
  const _tSouth = new THREE.Vector3();
  const _pL = new THREE.Vector3();
  const _pR = new THREE.Vector3();
  const _pD = new THREE.Vector3();
  const _pU = new THREE.Vector3();

  function computeSurfaceNormalAtDir(
    ux: number,
    uy: number,
    uz: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    computeSphereTangentBasis(ux, uy, uz, _tEast, _tUp, _tSouth);
    const epsRad = 0.75 / sphereRadius;

    const samplePt = (ox: number, oy: number, oz: number, target: THREE.Vector3) => {
      const inv = 1 / (Math.hypot(ox, oy, oz) || 1);
      const dx = ox * inv, dy = oy * inv, dz = oz * inv;
      const elev = evaluateDirection(dx, dy, dz).height;
      return directionToSpherePoint(dx, dy, dz, sphereRadius, elev, target);
    };

    samplePt(_tUp.x - _tEast.x * epsRad, _tUp.y - _tEast.y * epsRad, _tUp.z - _tEast.z * epsRad, _pL);
    samplePt(_tUp.x + _tEast.x * epsRad, _tUp.y + _tEast.y * epsRad, _tUp.z + _tEast.z * epsRad, _pR);
    samplePt(_tUp.x - _tSouth.x * epsRad, _tUp.y - _tSouth.y * epsRad, _tUp.z - _tSouth.z * epsRad, _pD);
    samplePt(_tUp.x + _tSouth.x * epsRad, _tUp.y + _tSouth.y * epsRad, _tUp.z + _tSouth.z * epsRad, _pU);

    _pR.sub(_pL);
    _pU.sub(_pD);
    out.crossVectors(_pU, _pR);
    if (out.lengthSq() < 1e-10) {
      return out.copy(_tUp);
    }
    out.normalize();
    if (out.dot(_tUp) < 0) out.negate();
    return out;
  }

  const field: TerrainField = {
    seed,
    sphereRadius,
    worldRadius,
    horizontalScale: RENDER_HORIZONTAL_SCALE,
    elevationScale: RENDER_ELEVATION_SCALE,
    waterLevel: WORLD.waterLevel,
    get sampleRevision() {
      return sampleRevision;
    },
    globe,
    getSimGrid: () => simGrid,
    getGridDigest: () => computeGridDigest(simGrid),
    setSimGrid: (nextGrid: TerrainGrid): boolean => {
      simGrid = nextGrid;
      homeEnvironment = describeTerrainEnvironment(nextGrid);
      const digest = computeGridDigest(nextGrid);
      const changed = Math.abs(digest - lastGridDigest) > 1e-4;
      if (changed) {
        lastGridDigest = digest;
        const seamDigest = computeSeamDigest(nextGrid);
        const seamMoved = seamDigest !== lastSeamDigest;
        lastSeamDigest = seamDigest;
        const shape = computeShapeDigest(nextGrid);
        const shapeMoved = Math.abs(shape - lastHeavyShape) > 25;
        if (shapeMoved) lastHeavyShape = shape;
        // The planet's drivers are read on every change; they walk the cells only when one
        // crosses a step, so the map shown is always the one a fresh load of this grid gives.
        const globeMoved = syncGlobalEcoDrivers(nextGrid, seamMoved);
        // Cached heights and spawn pools go stale only when ground moved or changed cover.
        // Grass being grazed and regrowing changes neither.
        if (shapeMoved || globeMoved) {
          rebuildHabitatPools();
          sampleRevision += 1;
        }
      }
      return changed;
    },
    simToRender: (sx, sz) => ({
      x: sx * RENDER_HORIZONTAL_SCALE,
      z: sz * RENDER_HORIZONTAL_SCALE,
    }),
    renderToSim: (rx, rz) => ({
      x: wrapSimCoord(rx / RENDER_HORIZONTAL_SCALE, simGrid.patchSize),
      z: wrapSimCoord(rz / RENDER_HORIZONTAL_SCALE, simGrid.patchSize),
    }),
    directionFromCoords: (rx, rz, out = new THREE.Vector3()) =>
      coordsToSphereDirection(rx, rz, sphereRadius, out),
    coordsFromDirection: (ux, uy, uz) =>
      sphereDirectionToCoords(ux, uy, uz, sphereRadius),
    pointFromDirection: (ux, uy, uz, elevation, out = new THREE.Vector3()) =>
      directionToSpherePoint(ux, uy, uz, sphereRadius, elevation, out),
    heightAtDirection: (ux, uy, uz) => evaluateDirection(ux, uy, uz).height,
    sampleAtDirection: (ux, uy, uz): TerrainSample =>
      field.fillSampleAtDirection(ux, uy, uz, {
        height: 0,
        waterDepth: 0,
        lavaIntensity: 0,
        grassBiomass: 0,
        treeDensity: 0,
        slope: 0,
        biome: 'grass',
        ground: 'turf',
        lavaRing: 0,
      }),
    fillSampleAtDirection: (ux, uy, uz, out): TerrainSample => {
      const res = evaluateDirection(ux, uy, uz);
      const relH = res.height - field.waterLevel;
      out.height = res.height;
      out.waterDepth = Math.max(0, -relH);
      out.lavaIntensity = res.lavaIntensity;
      out.grassBiomass = res.grassBiomass;
      out.treeDensity = res.treeDensity;
      out.slope = res.slope;
      out.biome = res.biome;
      out.ground = res.ground;
      out.lavaRing = res.lavaRing;
      return out;
    },
    fillSample: (rx, rz, out): TerrainSample => {
      coordsToSphereDirection(rx, rz, sphereRadius, _dirScratch);
      return field.fillSampleAtDirection(_dirScratch.x, _dirScratch.y, _dirScratch.z, out);
    },
    heightAt: (rx, rz) => {
      coordsToSphereDirection(rx, rz, sphereRadius, _dirScratch);
      return evaluateDirection(_dirScratch.x, _dirScratch.y, _dirScratch.z).height;
    },
    sample: (rx, rz): TerrainSample => {
      coordsToSphereDirection(rx, rz, sphereRadius, _dirScratch);
      return field.sampleAtDirection(_dirScratch.x, _dirScratch.y, _dirScratch.z);
    },
    spherePoint: (rx, rz, elevation, out = new THREE.Vector3()) => {
      coordsToSphereDirection(rx, rz, sphereRadius, _dirScratch);
      return directionToSpherePoint(_dirScratch.x, _dirScratch.y, _dirScratch.z, sphereRadius, elevation, out);
    },
    sphereNormal: (rx, rz, out = new THREE.Vector3()) =>
      coordsToSphereDirection(rx, rz, sphereRadius, out),
    surfaceNormal: (rx, rz, out = new THREE.Vector3()) => {
      coordsToSphereDirection(rx, rz, sphereRadius, _dirScratch);
      return computeSurfaceNormalAtDir(_dirScratch.x, _dirScratch.y, _dirScratch.z, out);
    },
    surfaceNormalAtDirection: (ux, uy, uz, out = new THREE.Vector3()) =>
      computeSurfaceNormalAtDir(ux, uy, uz, out),
    constrainToHabitat: (rx, rz, habitat, speciesId) =>
      constrainImpl(rx, rz, habitat, speciesId),
    constrainDirectionToHabitat: (ux, uy, uz, habitat, speciesId) =>
      constrainDirImpl(ux, uy, uz, habitat, speciesId),
    sampleIsHabitat: (sample, habitat, speciesId) => isValidHabitat(sample, habitat, speciesId),
    directionIsHabitat: (ux, uy, uz, habitat, speciesId) => {
      const res = evaluateDirection(ux, uy, uz);
      habitatProbe.height = res.height;
      habitatProbe.biome = res.biome;
      habitatProbe.ground = res.ground;
      return isValidHabitat(habitatProbe, habitat, speciesId);
    },
    findHabitatPoint: (habitat, index, speciesOffset = 0, speciesId) =>
      findHabitatImpl(habitat, index, speciesOffset, speciesId),
    findGlobalHabitatDirection: (habitat, index, speciesOffset = 0, speciesId) =>
      findGlobalHabitatDirImpl(habitat, index, speciesOffset, speciesId),
    findBiomeFocusPose: (rawBiome: BiomeFocusTarget) => {
      const biome = rawBiome === 'pond' ? 'lake' : rawBiome;
      let sumX = 0;
      let sumZ = 0;
      let weightSum = 0;

      for (const tile of simGrid.tiles) {
        let w = 0;
        if (biome === 'forest' && tile.biome === 'forest') {
          w = 0.5 + tile.treeDensity;
        } else if (
          biome === 'lake' &&
          (tile.biome === 'water_deep' || tile.biome === 'water_shallow')
        ) {
          w = tile.biome === 'water_deep' ? 2.2 : 0.7;
        } else if (biome === 'ocean' && isMarineBiome(tile.biome)) {
          w = tile.biome === 'coral_reef' || tile.biome === 'kelp_forest' ? 1.8 : 1.0;
        } else if (
          biome === 'mountains' &&
          (tile.biome === 'snow_peak' || tile.biome === 'mountain')
        ) {
          w = tile.biome === 'snow_peak' ? 2.0 : 1.0;
        } else if (biome === 'volcano' && tile.biome === 'lava') {
          w = 1.5;
        }
        if (w > 0) {
          sumX += tile.x * RENDER_HORIZONTAL_SCALE * w;
          sumZ += tile.z * RENDER_HORIZONTAL_SCALE * w;
          weightSum += w;
        }
      }

      if (biome === 'volcano' && weightSum === 0) {
        return {
          panX: -13.2 * RENDER_HORIZONTAL_SCALE,
          panZ: 12.2 * RENDER_HORIZONTAL_SCALE,
          height: 16.5,
          yaw: 0.42,
          pitch: 0.52,
        };
      }

      const panX = weightSum > 0 ? sumX / weightSum : 0;
      const panZ = weightSum > 0 ? sumZ / weightSum : 0;

      if (biome === 'mountains') {
        return { panX, panZ: panZ + 4, height: 22, yaw: 0.06, pitch: 0.42 };
      }
      if (biome === 'lake' || biome === 'ocean') {
        return { panX, panZ, height: 15, yaw: -0.28, pitch: 0.48 };
      }
      if (biome === 'volcano') {
        return { panX, panZ, height: 16.5, yaw: 0.42, pitch: 0.52 };
      }
      return { panX, panZ, height: 15.5, yaw: 0.18, pitch: 0.5 };
    },
  };

  type PoolKey =
    | HabitatCategory
    | 'aquatic_fresh'
    | 'aquatic_marine'
    | 'amphibious_fresh'
    | 'amphibious_marine'
    | 'aerial_marine';

  const pools: Record<PoolKey, { x: number; z: number }[]> = {
    terrestrial: [],
    aquatic: [],
    amphibious: [],
    aerial: [],
    aquatic_fresh: [],
    aquatic_marine: [],
    amphibious_fresh: [],
    amphibious_marine: [],
    aerial_marine: [],
  };

  const globalDirPools: Record<PoolKey, { ux: number; uy: number; uz: number }[]> = {
    terrestrial: [],
    aquatic: [],
    amphibious: [],
    aerial: [],
    aquatic_fresh: [],
    aquatic_marine: [],
    amphibious_fresh: [],
    amphibious_marine: [],
    aerial_marine: [],
  };

  function selectPool(habitat: HabitatCategory, speciesId?: string): { x: number; z: number }[] {
    if (speciesId) {
      if (habitat === 'aquatic') {
        const sub = isMarineAnimal(speciesId) ? pools.aquatic_marine : pools.aquatic_fresh;
        if (sub.length > 0) return sub;
      } else if (habitat === 'amphibious') {
        const sub = isMarineAnimal(speciesId) ? pools.amphibious_marine : pools.amphibious_fresh;
        if (sub.length > 0) return sub;
      } else if (habitat === 'aerial' && isMarineAnimal(speciesId) && pools.aerial_marine.length > 0) {
        return pools.aerial_marine;
      }
    }
    return pools[habitat];
  }

  function selectGlobalDirPool(
    habitat: HabitatCategory,
    speciesId?: string,
  ): { ux: number; uy: number; uz: number }[] {
    if (speciesId) {
      if (habitat === 'aquatic') {
        const sub = isMarineAnimal(speciesId) ? globalDirPools.aquatic_marine : globalDirPools.aquatic_fresh;
        if (sub.length > 0) return sub;
      } else if (habitat === 'amphibious') {
        const sub = isMarineAnimal(speciesId) ? globalDirPools.amphibious_marine : globalDirPools.amphibious_fresh;
        if (sub.length > 0) return sub;
      } else if (habitat === 'aerial' && isMarineAnimal(speciesId) && globalDirPools.aerial_marine.length > 0) {
        return globalDirPools.aerial_marine;
      }
    }
    return globalDirPools[habitat];
  }

  /**
   * Ground an animal can be homed on: not open lava or snow, not the bare basalt beside a
   * flow or the bare rock beside a snowfield, and below the height where facets turn to snow.
   */
  function groundIsHabitable(s: TerrainSample): boolean {
    return (
      groundIsWalkable(s.ground) &&
      s.ground !== 'basalt' &&
      s.ground !== 'bare_rock' &&
      s.height < SNOW_HEIGHT - 0.9
    );
  }

  function isValidHabitat(s: TerrainSample, habitat: HabitatCategory, speciesId?: string): boolean {
    const relH = s.height - field.waterLevel;
    if (speciesId) {
      if (isMarineAnimal(speciesId) && isFreshwaterBiome(s.biome)) return false;
      if (isFreshwaterAnimal(speciesId) && isMarineBiome(s.biome)) return false;
    }
    switch (habitat) {
      case 'aquatic':
        if (speciesId && isMarineAnimal(speciesId)) return relH <= -0.04 && isMarineBiome(s.biome);
        if (speciesId && isFreshwaterAnimal(speciesId)) return relH <= -0.04 && isFreshwaterBiome(s.biome);
        return relH <= -0.04;
      case 'amphibious':
        if (!groundIsHabitable(s)) return false;
        if (speciesId && isMarineAnimal(speciesId)) {
          return isMarineBiome(s.biome) || s.biome === 'shore';
        }
        return true;
      case 'terrestrial':
        return relH >= 0.0 && groundIsHabitable(s);
      case 'aerial':
        return s.ground !== 'molten_lava';
    }
  }

  function rebuildHabitatPools(): void {
    for (const k of Object.keys(pools) as PoolKey[]) {
      pools[k].length = 0;
      globalDirPools[k].length = 0;
    }

    for (const tile of simGrid.tiles) {
      const rx = tile.x * RENDER_HORIZONTAL_SCALE;
      const rz = tile.z * RENDER_HORIZONTAL_SCALE;
      const s = field.sample(rx, rz);
      if (tile.biome !== 'lava') {
        pools.aerial.push({ x: rx, z: rz });
        if (isMarineBiome(tile.biome) || (tile.biome === 'shore' && isCoastalShoreTile(simGrid, tile))) {
          pools.aerial_marine.push({ x: rx, z: rz });
        }
      }
      if (isFreshwaterBiome(tile.biome)) {
        pools.aquatic.push({ x: rx, z: rz });
        pools.aquatic_fresh.push({ x: rx, z: rz });
      } else if (isMarineBiome(tile.biome)) {
        pools.aquatic.push({ x: rx, z: rz });
        pools.aquatic_marine.push({ x: rx, z: rz });
      }
      if (
        tile.biome === 'shore' ||
        tile.biome === 'water_shallow' ||
        isMarineBiome(tile.biome) ||
        (s.height >= -1.2 && s.height <= 1.2 && tile.biome !== 'lava')
      ) {
        pools.amphibious.push({ x: rx, z: rz });
        if (isMarineBiome(tile.biome) || (tile.biome === 'shore' && isCoastalShoreTile(simGrid, tile))) {
          pools.amphibious_marine.push({ x: rx, z: rz });
        }
        if (
          !isMarineBiome(tile.biome) &&
          (tile.biome !== 'shore' || isFreshwaterShoreTile(simGrid, tile) || !isCoastalShoreTile(simGrid, tile))
        ) {
          pools.amphibious_fresh.push({ x: rx, z: rz });
        }
      }
      if (
        !isFreshwaterBiome(tile.biome) &&
        !isMarineBiome(tile.biome) &&
        isValidHabitat(s, 'terrestrial')
      ) {
        pools.terrestrial.push({ x: rx, z: rz });
      }
    }

    // Build uniform 360° global Fibonacci habitat pools outside the home watershed (`uy < 0.978`).
    const probeVec = new THREE.Vector3();
    const totalProbes = 2600;
    const phase = (seed % 97) * 0.17;
    for (let i = 0; i < totalProbes; i += 1) {
      fibonacciSphereDirection(i, totalProbes, phase, probeVec);
      if (probeVec.y > 0.978) continue;
      const ux = probeVec.x, uy = probeVec.y, uz = probeVec.z;
      const s = field.sampleAtDirection(ux, uy, uz);
      const entry = { ux, uy, uz };

      if (s.biome !== 'lava') {
        globalDirPools.aerial.push(entry);
        if (isMarineBiome(s.biome) || s.biome === 'shore') {
          globalDirPools.aerial_marine.push(entry);
        }
      }
      if (isFreshwaterBiome(s.biome) && s.height <= field.waterLevel - 0.05) {
        globalDirPools.aquatic.push(entry);
        globalDirPools.aquatic_fresh.push(entry);
      } else if (isMarineBiome(s.biome) && s.height <= field.waterLevel - 0.05) {
        globalDirPools.aquatic.push(entry);
        globalDirPools.aquatic_marine.push(entry);
      }
      if (s.biome === 'shore' || s.biome === 'water_shallow' || isMarineBiome(s.biome)) {
        globalDirPools.amphibious.push(entry);
        if (isMarineBiome(s.biome) || s.biome === 'shore') {
          globalDirPools.amphibious_marine.push(entry);
        }
        if (isFreshwaterBiome(s.biome) || s.biome === 'shore') {
          globalDirPools.amphibious_fresh.push(entry);
        }
      }
      if (
        s.height >= 0.02 &&
        !isFreshwaterBiome(s.biome) &&
        !isMarineBiome(s.biome) &&
        isValidHabitat(s, 'terrestrial')
      ) {
        globalDirPools.terrestrial.push(entry);
      }
    }
  }

  rebuildHabitatPools();

  function constrainDirImpl(
    rawUx: number,
    rawUy: number,
    rawUz: number,
    habitat: HabitatCategory,
    speciesId?: string,
  ): { ux: number; uy: number; uz: number; sample: TerrainSample } {
    const inv = 1 / (Math.hypot(rawUx, rawUy, rawUz) || 1);
    const ux = rawUx * inv, uy = rawUy * inv, uz = rawUz * inv;
    const current = field.sampleAtDirection(ux, uy, uz);
    if (isValidHabitat(current, habitat, speciesId)) {
      return { ux, uy, uz, sample: current };
    }

    computeSphereTangentBasis(ux, uy, uz, _tEast, _tUp, _tSouth);
    for (let ring = 1; ring <= 8; ring += 1) {
      const angRad = (ring * 3.6) / sphereRadius;
      const ca = Math.cos(angRad), sa = Math.sin(angRad);
      for (let a = 0; a < 8; a += 1) {
        const phi = (a / 8) * Math.PI * 2;
        const cp = Math.cos(phi), sp = Math.sin(phi);
        const tx = _tEast.x * cp + _tSouth.x * sp;
        const ty = _tEast.y * cp + _tSouth.y * sp;
        const tz = _tEast.z * cp + _tSouth.z * sp;
        const cx = ux * ca + tx * sa;
        const cy = uy * ca + ty * sa;
        const cz = uz * ca + tz * sa;
        const cs = field.sampleAtDirection(cx, cy, cz);
        if (isValidHabitat(cs, habitat, speciesId)) {
          return { ux: cx, uy: cy, uz: cz, sample: cs };
        }
      }
    }

    // Nearest point on the sphere in the matching global or home pool (`max dot`).
    const gPool = selectGlobalDirPool(habitat, speciesId);
    let bestUx = ux, bestUy = uy, bestUz = uz;
    let bestDot = -2;
    for (let i = 0; i < gPool.length; i += 1) {
      const c = gPool[i]!;
      const d = c.ux * ux + c.uy * uy + c.uz * uz;
      if (d > bestDot) {
        bestDot = d;
        bestUx = c.ux;
        bestUy = c.uy;
        bestUz = c.uz;
      }
    }
    if (bestDot > -1.5) {
      return {
        ux: bestUx,
        uy: bestUy,
        uz: bestUz,
        sample: field.sampleAtDirection(bestUx, bestUy, bestUz),
      };
    }

    const hPool = selectPool(habitat, speciesId);
    if (hPool.length > 0) {
      coordsToSphereDirection(hPool[0]!.x, hPool[0]!.z, sphereRadius, _dirScratch);
      return {
        ux: _dirScratch.x,
        uy: _dirScratch.y,
        uz: _dirScratch.z,
        sample: field.sampleAtDirection(_dirScratch.x, _dirScratch.y, _dirScratch.z),
      };
    }
    return { ux, uy, uz, sample: current };
  }

  function constrainImpl(
    rawX: number,
    rawZ: number,
    habitat: HabitatCategory,
    speciesId?: string,
  ): { x: number; z: number; sample: TerrainSample } {
    const d = Math.hypot(rawX, rawZ);
    if (d > WORLD.simPatchHalfExtent + 8) {
      coordsToSphereDirection(rawX, rawZ, sphereRadius, _dirScratch);
      const res = constrainDirImpl(_dirScratch.x, _dirScratch.y, _dirScratch.z, habitat, speciesId);
      const coords = sphereDirectionToCoords(res.ux, res.uy, res.uz, sphereRadius);
      return { x: coords.x, z: coords.z, sample: res.sample };
    }

    const current = field.sample(rawX, rawZ);
    if (isValidHabitat(current, habitat, speciesId)) {
      return { x: rawX, z: rawZ, sample: current };
    }

    for (let ring = 1; ring <= 6; ring += 1) {
      const rad = ring * 3.2;
      for (let a = 0; a < 8; a += 1) {
        const ang = (a / 8) * Math.PI * 2;
        const cx = rawX + Math.cos(ang) * rad;
        const cz = rawZ + Math.sin(ang) * rad;
        const cs = field.sample(cx, cz);
        if (isValidHabitat(cs, habitat, speciesId)) {
          return { x: cx, z: cz, sample: cs };
        }
      }
    }

    const pool = selectPool(habitat, speciesId);
    let bestX = rawX;
    let bestZ = rawZ;
    let bestDistSq = Infinity;
    for (let i = 0; i < pool.length; i += 1) {
      const c = pool[i]!;
      const dSq = (c.x - rawX) * (c.x - rawX) + (c.z - rawZ) * (c.z - rawZ);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestX = c.x;
        bestZ = c.z;
      }
    }
    return { x: bestX, z: bestZ, sample: field.sample(bestX, bestZ) };
  }

  function findHabitatImpl(
    habitat: HabitatCategory,
    index: number,
    speciesOffset: number,
    speciesId?: string,
  ): { x: number; z: number; sample: TerrainSample } {
    const pool = selectPool(habitat, speciesId);
    if (pool.length === 0) {
      return { x: 0, z: 0, sample: field.sample(0, 0) };
    }
    const idx = Math.abs((index * 19 + speciesOffset * 11) % pool.length);
    const chosen = pool[idx]!;
    return { x: chosen.x, z: chosen.z, sample: field.sample(chosen.x, chosen.z) };
  }

  function findGlobalHabitatDirImpl(
    habitat: HabitatCategory,
    index: number,
    speciesOffset: number,
    speciesId?: string,
  ): { ux: number; uy: number; uz: number; sample: TerrainSample } {
    const pool = selectGlobalDirPool(habitat, speciesId);
    if (pool.length === 0) {
      const fallback = findHabitatImpl(habitat, index, speciesOffset, speciesId);
      coordsToSphereDirection(fallback.x, fallback.z, sphereRadius, _dirScratch);
      return {
        ux: _dirScratch.x,
        uy: _dirScratch.y,
        uz: _dirScratch.z,
        sample: fallback.sample,
      };
    }
    const idx = Math.abs((index * 37 + speciesOffset * 17) % pool.length);
    const chosen = pool[idx]!;
    return {
      ux: chosen.ux,
      uy: chosen.uy,
      uz: chosen.uz,
      sample: field.sampleAtDirection(chosen.ux, chosen.uy, chosen.uz),
    };
  }

  return field;
}
