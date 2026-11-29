import * as THREE from 'three';

import {
  isCoastalShoreTile,
  isFreshwaterAnimal,
  isFreshwaterBiome,
  isFreshwaterShoreTile,
  isMarineAnimal,
  isMarineBiome,
} from '../sim/marineWater';
import { createTerrainGrid, wrapGridIndex, wrapSimCoord } from '../sim/terrain';
import type { BiomeType, TerrainGrid, TerrainTile } from '../sim/types';
import { sculptSphericalRelief } from './mountains';
import {
  RENDER_ELEVATION_SCALE,
  RENDER_HORIZONTAL_SCALE,
  WORLD,
} from './palette';
import {
  coordsToSphereDirection,
  directionToSpherePoint,
  fbm3D,
  noise3D,
  ridgedFbm3D,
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
};

export type TerrainField = {
  readonly seed: number;
  readonly sphereRadius: number;
  readonly worldRadius: number;
  readonly horizontalScale: number;
  readonly elevationScale: number;
  waterLevel: number;
  getSimGrid: () => TerrainGrid;
  /** Bind a live `session.state.terrain` grid; returns true when geometry/props need refresh. */
  setSimGrid: (grid: TerrainGrid) => boolean;
  simToRender: (sx: number, sz: number) => { x: number; z: number };
  renderToSim: (rx: number, rz: number) => { x: number; z: number };
  sample: (rx: number, rz: number) => TerrainSample;
  heightAt: (rx: number, rz: number) => number;
  /** Singularity-free 3D unit-direction query on the closed 360° sphere. */
  sampleAtDirection: (ux: number, uy: number, uz: number) => TerrainSample;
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
  constrainToHabitat: (
    rx: number,
    rz: number,
    habitat: HabitatCategory,
    speciesId?: string,
  ) => { x: number; z: number; sample: TerrainSample };
  findHabitatPoint: (
    habitat: HabitatCategory,
    index: number,
    speciesOffset?: number,
    speciesId?: string,
  ) => { x: number; z: number; sample: TerrainSample };
  findBiomeFocusPose: (biome: BiomeFocusTarget) => {
    panX: number;
    panZ: number;
    height: number;
    yaw: number;
    pitch: number;
  };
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

export function createTerrainField(
  seed = 20261128,
  initialGrid?: TerrainGrid,
  sphereRadius = WORLD.sphereRadius,
  worldRadius = WORLD.worldRadius,
): TerrainField {
  let simGrid: TerrainGrid = initialGrid ?? createTerrainGrid(seed);
  let meanBiomass = 0.65;
  let meanTreeVigor = 0.45;
  let lavaFrac = 0.01;
  let waterShiftEst = 0;
  const baselineGrid = createTerrainGrid(seed);
  let lastGridDigest = computeGridDigest(simGrid);

  function syncGlobalEcoDrivers(g: TerrainGrid): void {
    let bioSum = 0;
    let treeSum = 0;
    let lavaCount = 0;
    let elevDiffSum = 0;
    const len = Math.max(1, g.tiles.length);
    for (let i = 0; i < g.tiles.length; i += 1) {
      const t = g.tiles[i]!;
      bioSum += t.grassBiomass;
      treeSum += t.treeDensity;
      if (t.biome === 'lava') lavaCount += 1;
      if (baselineGrid.tiles[i]) {
        elevDiffSum += t.elevation - baselineGrid.tiles[i]!.elevation;
      }
    }
    meanBiomass = THREE.MathUtils.clamp(bioSum / len / 0.42, 0.15, 1.25);
    meanTreeVigor = THREE.MathUtils.clamp(treeSum / len / 0.22, 0.1, 1.3);
    lavaFrac = lavaCount / len;
    waterShiftEst = THREE.MathUtils.clamp(elevDiffSum / len, -0.35, 0.35);
  }
  syncGlobalEcoDrivers(simGrid);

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

  function tileWrapped(gx: number, gy: number): TerrainTile {
    const cx = wrapGridIndex(gx, simGrid.width);
    const cy = wrapGridIndex(gy, simGrid.height);
    return simGrid.tiles[cy * simGrid.width + cx]!;
  }

  function interpolateHomeGrid(rx: number, rz: number): {
    simElev: number;
    grassBiomass: number;
    treeDensity: number;
    slope: number;
    lavaWeight: number;
    nearestBiome: BiomeType;
  } {
    const sx = wrapSimCoord(rx / RENDER_HORIZONTAL_SCALE, simGrid.patchSize);
    const sz = wrapSimCoord(rz / RENDER_HORIZONTAL_SCALE, simGrid.patchSize);
    const half = simGrid.patchSize * 0.5;

    const fx = ((sx + half) / simGrid.patchSize) * simGrid.width - 0.5;
    const fy = ((sz + half) / simGrid.patchSize) * simGrid.height - 0.5;

    const gx0 = Math.floor(fx);
    const gy0 = Math.floor(fy);
    const tx = smoothstep(0, 1, fx - gx0);
    const ty = smoothstep(0, 1, fy - gy0);

    const t00 = tileWrapped(gx0, gy0);
    const t10 = tileWrapped(gx0 + 1, gy0);
    const t01 = tileWrapped(gx0, gy0 + 1);
    const t11 = tileWrapped(gx0 + 1, gy0 + 1);

    const bilerp = (a: number, b: number, c: number, d: number) => {
      const top = a + (b - a) * tx;
      const bot = c + (d - c) * tx;
      return top + (bot - top) * ty;
    };

    const simElev = bilerp(t00.elevation, t10.elevation, t01.elevation, t11.elevation);
    const grassBiomass = bilerp(t00.grassBiomass, t10.grassBiomass, t01.grassBiomass, t11.grassBiomass);
    const treeDensity = bilerp(t00.treeDensity, t10.treeDensity, t01.treeDensity, t11.treeDensity);
    const slope = bilerp(t00.slope, t10.slope, t01.slope, t11.slope);
    const lavaWeight = bilerp(
      t00.biome === 'lava' ? 1 : 0,
      t10.biome === 'lava' ? 1 : 0,
      t01.biome === 'lava' ? 1 : 0,
      t11.biome === 'lava' ? 1 : 0,
    );
    const nearest = tileWrapped(Math.round(fx), Math.round(fy));
    return {
      simElev,
      grassBiomass,
      treeDensity,
      slope,
      lavaWeight,
      nearestBiome: nearest.biome,
    };
  }

  /**
   * Seamless 3D unit-sphere continent, alpine cordillera, inland highland lake & pelagic ocean
   * generator evaluated purely from `(ux, uy, uz)` (`0` UV seam, `0` polar pinch).
   */
  function evaluateGlobalSpherePoint(ux: number, uy: number, uz: number): {
    simElev: number;
    grassBiomass: number;
    treeDensity: number;
    slope: number;
    lavaWeight: number;
    biome: BiomeType;
  } {
    const cont = fbm3D(ux * 2.35, uy * 2.35, uz * 2.35, seed + 101, 4);
    const det = fbm3D(ux * 6.8, uy * 6.8, uz * 6.8, seed + 313, 3);
    const ridge = ridgedFbm3D(ux * 5.2, uy * 5.2, uz * 5.2, seed + 577, 3);

    // Antipodal highland continent around (0, -1, 0) + northern fjord cordillera + western landmass,
    // while keeping eastern/equatorial pelagic ocean basins open and continuous.
    const antiLobe = Math.max(0, -uy - 0.15) * 0.72;
    const westContinent = Math.max(0, -ux - 0.12) * 0.42;
    const eastOceanTrench = Math.max(0, ux - 0.18) * 1.35;
    const landSignal =
      (cont - 0.47) * 2.15 +
      antiLobe +
      westContinent -
      eastOceanTrench +
      (det - 0.5) * 0.32 +
      waterShiftEst;

    // Sculpted global mountain belts: antipodal alpine arc near (-0.18, -0.94, -0.28) & polar ridge.
    const antiPeakDot = ux * -0.18 + uy * -0.94 + uz * -0.28;
    const polarPeakDot = ux * -0.25 + uy * 0.15 + uz * -0.95;
    const antiMtn = smoothstep(0.74, 0.985, antiPeakDot) * (1.85 + ridge * 1.45);
    const polarMtn = smoothstep(0.78, 0.98, polarPeakDot) * (1.55 + ridge * 1.2);
    const contRidge = landSignal > 0.22 ? Math.max(0, ridge - 0.58) * 3.1 : 0;

    // Strictly isolated inland freshwater lake inside the high antipodal continent interior.
    const antiLakeDot = ux * 0.16 + uy * -0.95 + uz * 0.24;
    const inlandLakeCarve = smoothstep(0.955, 0.992, antiLakeDot) * 1.45;
    const isInlandLakeBasin = antiLakeDot > 0.945;

    let simElev: number;
    let marineBasin = false;
    if (!isInlandLakeBasin && landSignal < 0) {
      marineBasin = true;
      simElev = landSignal * 1.35 - Math.max(0, -landSignal - 0.45) * 0.85;
    } else {
      simElev = Math.max(isInlandLakeBasin ? -1.1 : 0.08, landSignal * 0.85 + antiMtn + polarMtn + contRidge - inlandLakeCarve);
    }

    // Distant volcanic vent on southern basalt island arc (never inside water).
    const southVentDot = ux * -0.52 + uy * -0.32 + uz * 0.79;
    const lavaWeight =
      simElev > 0.08
        ? smoothstep(0.968 - lavaFrac * 0.12, 0.992, southVentDot)
        : 0;

    const slope = THREE.MathUtils.clamp(
      (Math.abs(ridge - 0.5) * 1.4 + (antiMtn + polarMtn) * 0.26),
      0.04,
      0.95,
    );
    const canopyNoise = fbm3D(ux * 4.6, uy * 4.6, uz * 4.6, seed + 1201, 3);
    const meadowNoise = fbm3D(ux * 5.8, uy * 5.8, uz * 5.8, seed + 1553, 2);
    const reefLat = 0.5 + uz * 0.55 + (det - 0.5) * 0.25;

    let biome: BiomeType;
    if (lavaWeight > 0.42) {
      biome = 'lava';
    } else if (simElev < 0) {
      if (marineBasin) {
        if (simElev < -1.25) biome = 'open_ocean';
        else if (simElev < -0.42) biome = reefLat > 0.5 ? 'coral_reef' : 'kelp_forest';
        else biome = 'coastal_shelf';
      } else {
        biome = simElev < -0.5 ? 'water_deep' : 'water_shallow';
      }
    } else if (simElev >= 2.32) {
      biome = 'snow_peak';
    } else if (simElev >= 1.36) {
      biome = 'mountain';
    } else if (simElev < 0.2) {
      biome = 'shore';
    } else if (lavaWeight > 0.12 || (canopyNoise < 0.34 && meadowNoise < 0.36)) {
      biome = 'dirt';
    } else if (canopyNoise * meanTreeVigor > 0.48) {
      biome = 'forest';
    } else if (meadowNoise * meanBiomass > 0.52) {
      biome = 'flower_meadow';
    } else {
      biome = 'grass';
    }

    const grassBiomass =
      biome === 'lava' || biome === 'snow_peak'
        ? 0
        : THREE.MathUtils.clamp((0.52 + meadowNoise * 0.38) * meanBiomass, 0.06, 0.96);
    const treeDensity =
      biome === 'forest'
        ? THREE.MathUtils.clamp((0.55 + canopyNoise * 0.38) * meanTreeVigor, 0.12, 0.96)
        : biome === 'grass' || biome === 'flower_meadow'
          ? THREE.MathUtils.clamp(canopyNoise * 0.14 * meanTreeVigor, 0, 0.25)
          : 0;

    return { simElev, grassBiomass, treeDensity, slope, lavaWeight, biome };
  }

  function evaluateDirection(ux: number, uy: number, uz: number): {
    height: number;
    lavaIntensity: number;
    biome: BiomeType;
    grassBiomass: number;
    treeDensity: number;
    slope: number;
  } {
    const inv = 1 / (Math.hypot(ux, uy, uz) || 1);
    const nx = ux * inv, ny = uy * inv, nz = uz * inv;
    const { x: rx, z: rz } = sphereDirectionToCoords(nx, ny, nz, sphereRadius);
    const boxDist = Math.max(Math.abs(rx), Math.abs(rz));
    const patchHalf = simGrid.patchSize * 0.5 * RENDER_HORIZONTAL_SCALE; // 57.6
    const globalBlend = smoothstep(patchHalf - 11.5, patchHalf - 1.2, boxDist);

    let simElev: number;
    let grassBiomass: number;
    let treeDensity: number;
    let slope: number;
    let lavaWeight: number;
    let nearestBiome: BiomeType;

    if (globalBlend >= 0.999) {
      const gl = evaluateGlobalSpherePoint(nx, ny, nz);
      simElev = gl.simElev;
      grassBiomass = gl.grassBiomass;
      treeDensity = gl.treeDensity;
      slope = gl.slope;
      lavaWeight = gl.lavaWeight;
      nearestBiome = gl.biome;
    } else if (globalBlend <= 0.001) {
      const hm = interpolateHomeGrid(rx, rz);
      simElev = hm.simElev;
      grassBiomass = hm.grassBiomass;
      treeDensity = hm.treeDensity;
      slope = hm.slope;
      lavaWeight = hm.lavaWeight;
      nearestBiome = hm.nearestBiome;
    } else {
      const hm = interpolateHomeGrid(rx, rz);
      const gl = evaluateGlobalSpherePoint(nx, ny, nz);
      simElev = THREE.MathUtils.lerp(hm.simElev, gl.simElev, globalBlend);
      grassBiomass = THREE.MathUtils.lerp(hm.grassBiomass, gl.grassBiomass, globalBlend);
      treeDensity = THREE.MathUtils.lerp(hm.treeDensity, gl.treeDensity, globalBlend);
      slope = THREE.MathUtils.lerp(hm.slope, gl.slope, globalBlend);
      lavaWeight = THREE.MathUtils.lerp(hm.lavaWeight, gl.lavaWeight, globalBlend);
      nearestBiome = globalBlend < 0.5 ? hm.nearestBiome : gl.biome;
    }

    let h = sculptSphericalRelief(nx, ny, nz, simElev, nearestBiome, seed);

    // Volcanic caldera & glowing molten fissure veins in SW home zone + active lava tiles.
    const calderaX = -13.2 * RENDER_HORIZONTAL_SCALE;
    const calderaZ = 12.2 * RENDER_HORIZONTAL_SCALE;
    const distCaldera = globalBlend < 0.95 ? Math.hypot(rx - calderaX, rz - calderaZ) : 999;
    const calderaGlow =
      distCaldera < 40 ? Math.exp(-(distCaldera * distCaldera) / (2 * 9.5 * 9.5)) * (1 - globalBlend) : 0;

    let lavaIntensity = 0;
    const volcanicPresence = Math.max(lavaWeight, calderaGlow * 0.52);
    if (volcanicPresence > 0.08 && h > -0.02) {
      const crackWeb = Math.pow(
        Math.max(0, 1 - Math.abs(noise3D(nx * 58, ny * 58, nz * 58, seed + 909)) * 2.5),
        1.5,
      );
      const craterCore = smoothstep(4.2, 1.2, distCaldera);
      lavaIntensity = THREE.MathUtils.clamp(
        lavaWeight * (0.44 + crackWeb * 0.56) +
          calderaGlow * crackWeb * 0.65 +
          craterCore * 0.72,
        0,
        1,
      );
      h = Math.max(0.1, h + calderaGlow * 1.4 - craterCore * 0.9 - lavaIntensity * 0.24);
    }

    let biome: BiomeType = nearestBiome;
    if (lavaIntensity > 0.3 || nearestBiome === 'lava') {
      biome = 'lava';
    } else if (h < 0) {
      if (isMarineBiome(nearestBiome)) {
        biome = h < -4.6 ? 'open_ocean' : nearestBiome;
      } else {
        biome = h < -1.8 ? 'water_deep' : 'water_shallow';
      }
    } else if (h >= 8.5) {
      biome = 'snow_peak';
    } else if (h >= 4.9) {
      biome = 'mountain';
    } else if (isMarineBiome(nearestBiome) || isFreshwaterBiome(nearestBiome)) {
      biome = 'shore';
    }

    return { height: h, lavaIntensity, biome, grassBiomass, treeDensity, slope };
  }

  const _dirScratch = new THREE.Vector3();

  const field: TerrainField = {
    seed,
    sphereRadius,
    worldRadius,
    horizontalScale: RENDER_HORIZONTAL_SCALE,
    elevationScale: RENDER_ELEVATION_SCALE,
    waterLevel: WORLD.waterLevel,
    getSimGrid: () => simGrid,
    setSimGrid: (nextGrid: TerrainGrid): boolean => {
      simGrid = nextGrid;
      const digest = computeGridDigest(nextGrid);
      const changed = Math.abs(digest - lastGridDigest) > 1e-4;
      if (changed) {
        lastGridDigest = digest;
        syncGlobalEcoDrivers(nextGrid);
        rebuildHabitatPools();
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
    sampleAtDirection: (ux, uy, uz): TerrainSample => {
      const res = evaluateDirection(ux, uy, uz);
      const relH = res.height - field.waterLevel;
      return {
        height: res.height,
        waterDepth: Math.max(0, -relH),
        lavaIntensity: res.lavaIntensity,
        grassBiomass: res.grassBiomass,
        treeDensity: res.treeDensity,
        slope: res.slope,
        biome: res.biome,
      };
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
      const eps = 0.75;
      const pL = field.spherePoint(rx - eps, rz, field.heightAt(rx - eps, rz));
      const pR = field.spherePoint(rx + eps, rz, field.heightAt(rx + eps, rz));
      const pD = field.spherePoint(rx, rz - eps, field.heightAt(rx, rz - eps));
      const pU = field.spherePoint(rx, rz + eps, field.heightAt(rx, rz + eps));
      const dx = pR.sub(pL);
      const dz = pU.sub(pD);
      out.crossVectors(dz, dx).normalize();
      const radial = field.sphereNormal(rx, rz);
      if (out.dot(radial) < 0) out.negate();
      return out;
    },
    constrainToHabitat: (rx, rz, habitat, speciesId) =>
      constrainImpl(rx, rz, habitat, speciesId),
    findHabitatPoint: (habitat, index, speciesOffset = 0, speciesId) =>
      findHabitatImpl(habitat, index, speciesOffset, speciesId),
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
        if (s.biome === 'lava' || s.lavaIntensity >= 0.25 || s.biome === 'snow_peak') return false;
        if (speciesId && isMarineAnimal(speciesId)) {
          return isMarineBiome(s.biome) || s.biome === 'shore';
        }
        return true;
      case 'terrestrial':
        return relH >= 0.0 && s.biome !== 'lava' && s.lavaIntensity < 0.25;
      case 'aerial':
        return s.biome !== 'lava' && s.lavaIntensity < 0.35;
    }
  }

  function rebuildHabitatPools(): void {
    for (const k of Object.keys(pools) as PoolKey[]) pools[k].length = 0;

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
        tile.biome !== 'lava' &&
        tile.biome !== 'snow_peak'
      ) {
        pools.terrestrial.push({ x: rx, z: rz });
      }
    }
  }

  rebuildHabitatPools();

  function constrainImpl(
    rawX: number,
    rawZ: number,
    habitat: HabitatCategory,
    speciesId?: string,
  ): { x: number; z: number; sample: TerrainSample } {
    const current = field.sample(rawX, rawZ);
    if (isValidHabitat(current, habitat, speciesId)) {
      return { x: rawX, z: rawZ, sample: current };
    }

    // Search a local radial ring first so creaturesanywhere on the 360° globe stay near their spot.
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

  return field;
}
