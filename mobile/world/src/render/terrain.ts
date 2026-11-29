import * as THREE from 'three';

import {
  isCoastalShoreTile,
  isFreshwaterAnimal,
  isFreshwaterBiome,
  isFreshwaterShoreTile,
  isMarineAnimal,
  isMarineBiome,
} from '../sim/marineWater';
import { createTerrainGrid } from '../sim/terrain';
import type { BiomeType, TerrainGrid, TerrainTile } from '../sim/types';
import {
  RENDER_ELEVATION_SCALE,
  RENDER_HORIZONTAL_SCALE,
  WORLD,
} from './palette';

export type HabitatCategory =
  | 'terrestrial'
  | 'aquatic'
  | 'amphibious'
  | 'aerial';

export type BiomeFocusTarget = 'forest' | 'lake' | 'ocean' | 'mountains' | 'volcano';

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
  /** Exact 10-biome type from `sim/types.ts`. */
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
  /** Convert sim tangent meters `(sx, sz)` to render world units `(rx, rz)`. */
  simToRender: (sx: number, sz: number) => { x: number; z: number };
  /** Convert render world units `(rx, rz)` to sim tangent meters `(sx, sz)`. */
  renderToSim: (rx: number, rz: number) => { x: number; z: number };
  sample: (rx: number, rz: number) => TerrainSample;
  heightAt: (rx: number, rz: number) => number;
  /** Exact 3D position in `patchRoot` space on sphere of radius `sphereRadius + elevation`. */
  spherePoint: (rx: number, rz: number, elevation: number, out?: THREE.Vector3) => THREE.Vector3;
  /** Unit radial normal of the sphere at `(rx, rz)` in `patchRoot` space. */
  sphereNormal: (rx: number, rz: number, out?: THREE.Vector3) => THREE.Vector3;
  /** Surface normal including terrain slope on the sphere in `patchRoot` space. */
  surfaceNormal: (rx: number, rz: number, out?: THREE.Vector3) => THREE.Vector3;
  /** Keep an animal inside a physically valid habitat if placed out of bounds. */
  constrainToHabitat: (
    rx: number,
    rz: number,
    habitat: HabitatCategory,
    speciesId?: string,
  ) => { x: number; z: number; sample: TerrainSample };
  /** Pick a deterministic, well-distributed coordinate for a habitat category. */
  findHabitatPoint: (
    habitat: HabitatCategory,
    index: number,
    speciesOffset?: number,
    speciesId?: string,
  ) => { x: number; z: number; sample: TerrainSample };
  /** Locate ideal `(panX, panZ, height, yaw, pitch)` camera focus for HUD biome chips. */
  findBiomeFocusPose: (biome: BiomeFocusTarget) => {
    panX: number;
    panZ: number;
    height: number;
    yaw: number;
    pitch: number;
  };
};

function hash2(ix: number, iz: number, seed: number): number {
  let h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(0, 1, x - ix);
  const fz = smoothstep(0, 1, z - iz);

  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);

  const ab = a + (b - a) * fx;
  const cd = c + (d - c) * fx;
  return (ab + (cd - ab) * fz) * 2 - 1;
}

function ridgedDetail(x: number, z: number, seed: number): number {
  const n1 = 1 - Math.abs(valueNoise2D(x * 0.14, z * 0.14, seed + 409));
  const n2 = 1 - Math.abs(valueNoise2D(x * 0.31, z * 0.31, seed + 811));
  return n1 * n1 * 0.68 + n2 * n2 * 0.32;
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
  let lastGridDigest = computeGridDigest(simGrid);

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

  function tileClamped(gx: number, gy: number): TerrainTile {
    const cx = Math.max(0, Math.min(simGrid.width - 1, gx));
    const cy = Math.max(0, Math.min(simGrid.height - 1, gy));
    return simGrid.tiles[cy * simGrid.width + cx]!;
  }

  function interpolateGrid(rx: number, rz: number): {
    simElev: number;
    grassBiomass: number;
    treeDensity: number;
    slope: number;
    lavaWeight: number;
    nearestBiome: BiomeType;
    outsideBlend: number;
  } {
    const sx = rx / RENDER_HORIZONTAL_SCALE;
    const sz = rz / RENDER_HORIZONTAL_SCALE;
    const half = simGrid.patchSize * 0.5;

    const fx = ((sx + half) / simGrid.patchSize) * simGrid.width - 0.5;
    const fy = ((sz + half) / simGrid.patchSize) * simGrid.height - 0.5;

    const gx0 = Math.floor(fx);
    const gy0 = Math.floor(fy);
    const tx = smoothstep(0, 1, fx - gx0);
    const ty = smoothstep(0, 1, fy - gy0);

    const t00 = tileClamped(gx0, gy0);
    const t10 = tileClamped(gx0 + 1, gy0);
    const t01 = tileClamped(gx0, gy0 + 1);
    const t11 = tileClamped(gx0 + 1, gy0 + 1);

    const bilerp = (a: number, b: number, c: number, d: number) => {
      const top = a + (b - a) * tx;
      const bot = c + (d - c) * tx;
      return top + (bot - top) * ty;
    };

    const simElev = bilerp(t00.elevation, t10.elevation, t01.elevation, t11.elevation);
    const grassBiomass = bilerp(
      t00.grassBiomass,
      t10.grassBiomass,
      t01.grassBiomass,
      t11.grassBiomass,
    );
    const treeDensity = bilerp(
      t00.treeDensity,
      t10.treeDensity,
      t01.treeDensity,
      t11.treeDensity,
    );
    const slope = bilerp(t00.slope, t10.slope, t01.slope, t11.slope);
    const lavaWeight = bilerp(
      t00.biome === 'lava' ? 1 : 0,
      t10.biome === 'lava' ? 1 : 0,
      t01.biome === 'lava' ? 1 : 0,
      t11.biome === 'lava' ? 1 : 0,
    );

    const nearest = tileClamped(Math.round(fx), Math.round(fy));
    const maxCoord = Math.max(Math.abs(rx), Math.abs(rz));
    const patchEdge = half * RENDER_HORIZONTAL_SCALE;
    const outsideBlend = smoothstep(patchEdge - 2.5, worldRadius - 2, maxCoord);

    return {
      simElev,
      grassBiomass,
      treeDensity,
      slope,
      lavaWeight,
      nearestBiome: nearest.biome,
      outsideBlend,
    };
  }

  function computeHeightAndLava(rx: number, rz: number): {
    height: number;
    lavaIntensity: number;
    biome: BiomeType;
    grassBiomass: number;
    treeDensity: number;
    slope: number;
  } {
    const g = interpolateGrid(rx, rz);
    let h = g.simElev * RENDER_ELEVATION_SCALE;

    // Sculpt jagged rocky ridges & snow peaks while strictly preserving shoreline sign around 0.
    const shoreGuard = smoothstep(0.08, 0.4, Math.abs(g.simElev));
    const ridge = ridgedDetail(rx, rz, seed);
    if (g.simElev > 1.05) {
      const peakBoost = smoothstep(1.05, 2.5, g.simElev);
      h += (ridge - 0.3) * (1.25 + peakBoost * 2.5) * shoreGuard;
    } else if (g.simElev > 0) {
      h += valueNoise2D(rx * 0.12, rz * 0.12, seed + 173) * 0.34 * shoreGuard;
      if (g.simElev >= 0.02 && h < 0.05) h = 0.05;
    } else {
      h -= ridge * 0.42 * shoreGuard;
      if (g.simElev <= -0.02 && h > -0.05) h = -0.05;
    }

    // Volcanic caldera & glowing molten fissure veins in SW volcanic zone + active `lava` tiles.
    const calderaX = -13.5 * RENDER_HORIZONTAL_SCALE;
    const calderaZ = 12.5 * RENDER_HORIZONTAL_SCALE;
    const distCaldera = Math.hypot(rx - calderaX, rz - calderaZ);
    const calderaGlow = Math.exp(-(distCaldera * distCaldera) / (2 * 9.5 * 9.5));

    let lavaIntensity = 0;
    const volcanicPresence = Math.max(g.lavaWeight, calderaGlow * 0.52);
    if (volcanicPresence > 0.08 && h > -0.02) {
      const crackWeb = Math.pow(
        Math.max(0, 1 - Math.abs(valueNoise2D(rx * 0.23, rz * 0.23, seed + 909)) * 2.7),
        1.5,
      );
      const craterCore = smoothstep(4.2, 1.2, distCaldera);
      lavaIntensity = THREE.MathUtils.clamp(
        g.lavaWeight * (0.42 + crackWeb * 0.58) +
          calderaGlow * crackWeb * 0.65 +
          craterCore * 0.72,
        0,
        1,
      );
      h = Math.max(0.1, h + calderaGlow * 1.4 - craterCore * 0.9 - lavaIntensity * 0.24);
    }

    if (g.outsideBlend > 0) {
      const rimHills =
        0.24 + valueNoise2D(rx * 0.07, rz * 0.07, seed + 613) * 0.55 * (1 - g.outsideBlend);
      h = THREE.MathUtils.lerp(h, rimHills, g.outsideBlend);
      lavaIntensity *= 1 - g.outsideBlend;
    }

    let biome: BiomeType = g.nearestBiome;
    if (g.outsideBlend > 0.65) {
      biome = h < 0 ? (rx > 12 ? 'open_ocean' : 'water_shallow') : 'grass';
    } else if (lavaIntensity > 0.3 || g.nearestBiome === 'lava') {
      biome = 'lava';
    } else if (h < 0) {
      if (isMarineBiome(g.nearestBiome)) {
        biome = h < -4.6 ? 'open_ocean' : g.nearestBiome;
      } else {
        biome = h < -1.8 ? 'water_deep' : 'water_shallow';
      }
    } else if (h >= 8.6) {
      biome = 'snow_peak';
    } else if (h >= 5.0) {
      biome = 'mountain';
    } else if (isMarineBiome(g.nearestBiome) || isFreshwaterBiome(g.nearestBiome)) {
      biome = 'shore';
    }

    return {
      height: h,
      lavaIntensity,
      biome,
      grassBiomass: g.grassBiomass * (1 - g.outsideBlend * 0.5),
      treeDensity: g.treeDensity * (1 - g.outsideBlend * 0.6),
      slope: g.slope,
    };
  }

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
        rebuildHabitatPools();
      }
      return changed;
    },
    simToRender: (sx, sz) => ({
      x: sx * RENDER_HORIZONTAL_SCALE,
      z: sz * RENDER_HORIZONTAL_SCALE,
    }),
    renderToSim: (rx, rz) => ({
      x: rx / RENDER_HORIZONTAL_SCALE,
      z: rz / RENDER_HORIZONTAL_SCALE,
    }),
    heightAt: (rx, rz) => computeHeightAndLava(rx, rz).height,
    sample: (rx, rz): TerrainSample => {
      const res = computeHeightAndLava(rx, rz);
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
    spherePoint: (rx, rz, elevation, out = new THREE.Vector3()) => {
      const len = Math.sqrt(rx * rx + sphereRadius * sphereRadius + rz * rz);
      const r = sphereRadius + elevation;
      return out.set(
        (rx / len) * r,
        (sphereRadius / len) * r - sphereRadius,
        (rz / len) * r,
      );
    },
    sphereNormal: (rx, rz, out = new THREE.Vector3()) => {
      const len = Math.sqrt(rx * rx + sphereRadius * sphereRadius + rz * rz);
      return out.set(rx / len, sphereRadius / len, rz / len);
    },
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
    findBiomeFocusPose: (biome: BiomeFocusTarget) => {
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
          panX: -13.5 * RENDER_HORIZONTAL_SCALE,
          panZ: 12.5 * RENDER_HORIZONTAL_SCALE,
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
        return true;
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
    const maxR = WORLD.maxPan;
    let x = rawX;
    let z = rawZ;
    const r = Math.hypot(x, z);
    if (r > maxR && r > 0) {
      const k = maxR / r;
      x *= k;
      z *= k;
    }

    const current = field.sample(x, z);
    if (isValidHabitat(current, habitat, speciesId)) {
      return { x, z, sample: current };
    }

    const pool = selectPool(habitat, speciesId);
    let bestX = x;
    let bestZ = z;
    let bestDistSq = Infinity;
    for (let i = 0; i < pool.length; i += 1) {
      const c = pool[i]!;
      const dSq = (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z);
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
