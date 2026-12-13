import { describe, expect, it } from 'vitest';

import { DEFAULT_ATTRIBUTES, type AttributeVector } from '../../attributes/types';
import {
  createGlobeEnvironment,
  findEcologyViolations,
  getEnvironmentRules,
  groundSupportsFlora,
  groundsMayTouch,
  GROUND_TYPES,
  mayTouch,
  torusLattice,
  type EcologyViolation,
  type GlobeDrivers,
} from '../../environment';
import { BIOME_INDEX } from '../../environment/rules';
import {
  createSession,
  createTerrainGrid,
  describeTerrainEnvironment,
  FLORA_SPECIES_SPECS,
  isHabitableForSpecies,
  getTileAt,
  MAX_FRONTIER_CONVERSIONS_PER_PULSE,
  SPECIES_DEFS,
  stepTerrainGrid,
  type BiomeType,
  type TerrainGrid,
} from '../../sim';

const RULES = getEnvironmentRules();

const NAMED_DIETS: Record<string, AttributeVector> = {
  default: DEFAULT_ATTRIBUTES,
  plantForward: {
    landIntensity: 0.12, waterDemand: 0.22, trophicPressure: 0.08,
    pollution: 0.06, recovery: 0.94, energy: 0.92,
  },
  livestockHeavy: {
    landIntensity: 0.92, waterDemand: 0.85, trophicPressure: 0.88,
    pollution: 0.78, recovery: 0.1, energy: 0.55,
  },
  processedHeavy: {
    landIntensity: 0.6, waterDemand: 0.5, trophicPressure: 0.5,
    pollution: 0.95, recovery: 0.05, energy: 0.3,
  },
  thirsty: {
    landIntensity: 0.4, waterDemand: 1, trophicPressure: 0.4,
    pollution: 0.3, recovery: 0.3, energy: 0.5,
  },
  pristine: {
    landIntensity: 0, waterDemand: 0, trophicPressure: 0,
    pollution: 0, recovery: 1, energy: 1,
  },
  exhausted: {
    landIntensity: 1, waterDemand: 1, trophicPressure: 1,
    pollution: 1, recovery: 0, energy: 0,
  },
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDiet(rng: () => number): AttributeVector {
  return {
    landIntensity: rng(),
    waterDemand: rng(),
    trophicPressure: rng(),
    pollution: rng(),
    recovery: rng(),
    energy: rng(),
  };
}

function coverOf(grid: TerrainGrid): Uint8Array {
  return Uint8Array.from(grid.tiles, (t) => BIOME_INDEX[t.biome]);
}

function describe1(v: EcologyViolation): string {
  if (v.kind === 'adjacency') return `${v.a} beside ${v.b}`;
  if (v.kind === 'lava-distance') return `${v.cover} at ring ${v.ring} from lava (needs ${v.required})`;
  return `${v.cover} patch of ${v.size} (needs ${v.required})`;
}

/** Every pair of touching tiles, wrapping like the home patch does. */
function touchingPairs(grid: TerrainGrid): [number, number][] {
  const { width, height } = grid;
  const pairs: [number, number][] = [];
  for (let gy = 0; gy < height; gy += 1) {
    for (let gx = 0; gx < width; gx += 1) {
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]] as const) {
        const nx = (gx + dx + width) % width;
        const ny = (gy + dy + height) % height;
        pairs.push([gy * width + gx, ny * width + nx]);
      }
    }
  }
  return pairs;
}

const VEGETATION: readonly BiomeType[] = ['grass', 'forest', 'flower_meadow'];
const LOWLAND: readonly BiomeType[] = ['dirt', 'shore', 'grass', 'forest', 'flower_meadow'];

/** The borders Benny called out, stated directly rather than through the rule table. */
function plainlyImpossible(a: BiomeType, b: BiomeType): boolean {
  const pair = (x: BiomeType, ys: readonly BiomeType[]) =>
    (a === x && ys.includes(b)) || (b === x && ys.includes(a));
  const water = (x: BiomeType) => BIOME_INDEX[x] <= BIOME_INDEX.open_ocean;
  return (
    pair('lava', VEGETATION) ||
    pair('lava', ['shore', 'snow_peak']) ||
    (a === 'lava' && water(b)) ||
    (b === 'lava' && water(a)) ||
    pair('snow_peak', LOWLAND) ||
    (a === 'snow_peak' && water(b)) ||
    (b === 'snow_peak' && water(a)) ||
    pair('dirt', ['forest', 'flower_meadow'])
  );
}

describe('Fuzz Suite 4: world ecology rules across seeds and diet states', () => {
  it('generates a legal home patch for 60 seeds and 13 diets each: no impossible border, no orphan patch', () => {
    const rng = mulberry32(0xec0b17e);
    const lattice = torusLattice(32, 32);
    const failures: string[] = [];
    let worlds = 0;
    let sawLava = 0;
    let sawSnow = 0;
    let sawDesert = 0;

    for (let s = 0; s < 60; s += 1) {
      const seed = s === 0 ? 20261128 : Math.floor(rng() * 0xffff_ffff);
      const diets: [string, AttributeVector][] = [
        ...Object.entries(NAMED_DIETS),
        ...Array.from({ length: 6 }, (_, i): [string, AttributeVector] => [`random${i}`, randomDiet(rng)]),
      ];
      for (const [name, attrs] of diets) {
        const grid = createTerrainGrid(seed, attrs);
        worlds += 1;
        const violations = findEcologyViolations(lattice, coverOf(grid), RULES, { patches: true });
        if (violations.length > 0) {
          failures.push(`seed ${seed} ${name}: ${violations.slice(0, 3).map(describe1).join('; ')}`);
        }

        const env = describeTerrainEnvironment(grid);
        let lava = false, snow = false, desert = false;
        for (const [i, j] of touchingPairs(grid)) {
          const a = grid.tiles[i]!.biome;
          const b = grid.tiles[j]!.biome;
          if (plainlyImpossible(a, b)) failures.push(`seed ${seed} ${name}: ${a} touches ${b}`);
          const ga = GROUND_TYPES[env.ground[i]!]!;
          const gb = GROUND_TYPES[env.ground[j]!]!;
          if (!groundsMayTouch(ga, gb)) failures.push(`seed ${seed} ${name}: ${ga} ground touches ${gb}`);
        }
        for (const t of grid.tiles) {
          if (t.biome === 'lava') lava = true;
          if (t.biome === 'snow_peak') snow = true;
          if (t.biome === 'dirt' && t.elevation < 1) desert = true;
        }
        if (lava) sawLava += 1;
        if (snow) sawSnow += 1;
        if (desert) sawDesert += 1;
      }
    }

    expect(failures).toEqual([]);
    // The rules were exercised, not vacuously satisfied.
    expect(worlds).toBe(60 * 13);
    expect(sawLava).toBeGreaterThan(worlds * 0.6);
    expect(sawSnow).toBeGreaterThan(worlds * 0.6);
    expect(sawDesert).toBeGreaterThan(worlds * 0.6);
  });

  // Usually about 11s. A slow runner tonight reached 23.3s, close to the 30s default.
  it('stays legal on every pulse while diets swing, changes at most two tiles a pulse, and settles on the rule-legal target', () => {
    const rng = mulberry32(0x5eed5);
    const lattice = torusLattice(32, 32);
    const failures: string[] = [];
    let conversions = 0;

    for (const seed of [20261128, 987654, 31337]) {
      let grid = createTerrainGrid(seed, DEFAULT_ATTRIBUTES);
      const swings: AttributeVector[] = [
        NAMED_DIETS.exhausted!,
        randomDiet(rng),
        NAMED_DIETS.livestockHeavy!,
        NAMED_DIETS.plantForward!,
      ];
      for (const attrs of swings) {
        // 1,600 steps of 0.65s is one pulse per step: 17 sim-minutes per diet.
        for (let step = 0; step < 1600; step += 1) {
          const before = grid.tiles;
          grid = stepTerrainGrid(grid, seed, attrs, 0.65);
          let flips = 0;
          for (let i = 0; i < before.length; i += 1) {
            if (before[i]!.biome !== grid.tiles[i]!.biome) flips += 1;
          }
          conversions += flips;
          if (flips > MAX_FRONTIER_CONVERSIONS_PER_PULSE) {
            failures.push(`seed ${seed}: ${flips} tiles changed in one pulse`);
          }
          if (flips > 0) {
            const violations = findEcologyViolations(lattice, coverOf(grid), RULES);
            if (violations.length > 0) {
              failures.push(`seed ${seed} step ${step}: ${violations.slice(0, 2).map(describe1).join('; ')}`);
              break;
            }
          }
        }
      }

      // After the last swing (a recovery diet, so lava may cool) the patch reaches its target.
      const target = createTerrainGrid(seed, NAMED_DIETS.plantForward!);
      let differing = 0;
      for (let i = 0; i < grid.tiles.length; i += 1) {
        if (grid.tiles[i]!.biome !== target.tiles[i]!.biome) differing += 1;
      }
      if (differing > 0) failures.push(`seed ${seed}: ${differing} tiles never reached the target`);
    }

    expect(failures).toEqual([]);
    expect(conversions).toBeGreaterThan(1200);
  }, 120_000);

  it('keeps the whole globe legal for 8 seeds under 12 driver states each', () => {
    const rng = mulberry32(0x9106e);
    const failures: string[] = [];
    for (let s = 0; s < 8; s += 1) {
      const seed = s === 0 ? 20261128 : Math.floor(rng() * 0xffff_ffff);
      const globe = createGlobeEnvironment(seed);
      for (let d = 0; d < 12; d += 1) {
        const drivers: GlobeDrivers = {
          waterShift: d === 0 ? 0 : (rng() - 0.5) * 0.5,
          lavaFraction: d === 0 ? 0.013 : rng() * 0.2,
          dirtFraction: d === 0 ? 0.05 : rng() * 0.6,
          treeVigor: d === 0 ? 0.95 : 0.14 + rng() * 1.18,
          biomass: d === 0 ? 1.1 : 0.18 + rng() * 1.1,
          restDirtFraction: 0.05,
          restTreeVigor: 0.95,
          restBiomass: 1.1,
        };
        globe.resolve(drivers);
        const violations = findEcologyViolations(globe.lattice, globe.cover, RULES, { patches: true });
        if (violations.length > 0) {
          failures.push(`seed ${seed} drivers ${d}: ${violations.slice(0, 3).map(describe1).join('; ')}`);
        }
        for (let c = 0; c < globe.lattice.count; c += 1) {
          for (let k = c * 8; k < c * 8 + 8; k += 1) {
            const nb = globe.lattice.neighbours[k]!;
            if (nb <= c) continue;
            const ga = GROUND_TYPES[globe.ground[c]!]!;
            const gb = GROUND_TYPES[globe.ground[nb]!]!;
            if (!groundsMayTouch(ga, gb)) {
              failures.push(`seed ${seed} drivers ${d}: ${ga} ground touches ${gb}`);
              c = globe.lattice.count;
              break;
            }
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('never roots a plant or homes a creature where the ground cannot carry it', () => {
    const rng = mulberry32(0xf107a);
    const failures: string[] = [];
    let stands = 0;
    let animals = 0;
    for (let s = 0; s < 10; s += 1) {
      const seed = s === 0 ? 20261128 : Math.floor(rng() * 0xffff_ffff);
      for (const [name, attrs] of Object.entries(NAMED_DIETS)) {
        const session = createSession(seed, attrs);
        const terrain = session.state.terrain;
        const env = describeTerrainEnvironment(terrain);
        for (const stand of session.state.floraStands) {
          stands += 1;
          const idx = stand.gridY * terrain.width + stand.gridX;
          const ground = GROUND_TYPES[env.ground[idx]!]!;
          const layer = FLORA_SPECIES_SPECS[stand.speciesId].layer;
          if (!groundSupportsFlora(ground, layer)) {
            failures.push(`seed ${seed} ${name}: ${stand.speciesId} rooted in ${ground}`);
          }
          if (env.lavaRing[idx]! <= 1) {
            failures.push(`seed ${seed} ${name}: ${stand.speciesId} at lava ring ${env.lavaRing[idx]}`);
          }
        }
        for (const entity of session.state.entities) {
          animals += 1;
          const tile = getTileAt(terrain, entity.position.x, entity.position.z);
          const domain = SPECIES_DEFS[entity.speciesId].domain;
          if (domain !== 'aerial' && !isHabitableForSpecies(entity.speciesId, domain, tile, terrain)) {
            failures.push(`seed ${seed} ${name}: ${entity.speciesId} homed on ${tile.biome}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
    expect(stands).toBeGreaterThan(5000);
    expect(animals).toBeGreaterThan(2000);
  });

  it('holds the adjacency table to the plain statements it must imply', () => {
    for (const cover of ['grass', 'forest', 'flower_meadow', 'shore', 'snow_peak'] as const) {
      expect(mayTouch('lava', cover)).toBe(false);
    }
    for (const cover of ['dirt', 'grass', 'forest', 'flower_meadow', 'shore', 'coastal_shelf'] as const) {
      expect(mayTouch('snow_peak', cover)).toBe(false);
    }
    expect(mayTouch('lava', 'dirt')).toBe(true);
    expect(mayTouch('snow_peak', 'mountain')).toBe(true);
    expect(mayTouch('dirt', 'forest')).toBe(false);
    expect(mayTouch('open_ocean', 'shore')).toBe(false);
    expect(groundsMayTouch('molten_lava', 'turf')).toBe(false);
    expect(groundsMayTouch('molten_lava', 'basalt')).toBe(true);
    expect(groundsMayTouch('basalt', 'turf')).toBe(false);
    expect(groundsMayTouch('ash_scree', 'pioneer_scrub')).toBe(true);
  });
});
