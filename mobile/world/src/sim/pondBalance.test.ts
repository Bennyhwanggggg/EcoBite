import { describe, expect, it } from 'vitest';

import { DEFAULT_ATTRIBUTES, type AttributeVector } from '../attributes/types';
import {
  computePondMetricsFromStands,
  consumeTileFloraForAnimal,
  createFloraStand,
  createInitialFloraState,
  createTerrainGrid,
  FLORA_SPECIES_SPECS,
  floatingSurfaceShares,
  ROOTED_FLOATING_COVER,
  SPENT_FLOATING_GROWTH,
  stepFloraState,
  stepPondWaterState,
  sustainableFloatingCover,
  type FloraStand,
  type PondWaterState,
  type TerrainGrid,
} from './index';

const HEAVY: AttributeVector = { ...DEFAULT_ATTRIBUTES, pollution: 0.78, recovery: 0.1 };

function isSubmerged(stand: FloraStand): boolean {
  return FLORA_SPECIES_SPECS[stand.speciesId].layer === 'submerged_aquatic';
}

/** Plants and pond water only, with no animals grazing: the pond left to itself. */
function growPond(
  terrain: TerrainGrid,
  start: { floraStands: FloraStand[]; pondState: PondWaterState; nextFloraSeq: number },
  attrs: AttributeVector,
  seconds: number,
  dt: number,
  fishCount = 8,
): { floraStands: FloraStand[]; pondState: PondWaterState; nextFloraSeq: number; lowestOxygen: number } {
  let { floraStands, pondState, nextFloraSeq } = start;
  let lowestOxygen = pondState.dissolvedOxygen;
  const rng = { value: 0x51ed_270b };
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    const next = stepFloraState({
      terrain,
      floraStands,
      pondState,
      attrs,
      simTime: t,
      dt,
      fishCount,
      nextFloraSeq,
      rng,
      // Hold the season still so the test reads the pond, not the calendar.
      seasonPhaseOverride: 0.35,
    });
    ({ floraStands, pondState, nextFloraSeq } = next);
    lowestOxygen = Math.min(lowestOxygen, pondState.dissolvedOxygen);
  }
  return { floraStands, pondState, nextFloraSeq, lowestOxygen };
}

describe('pond surface cover and oxygen', () => {
  it('lets nutrients set how much of the surface floating plants can hold', () => {
    // Clean water: only the rooted share. Enriched water: a mat that all but closes.
    expect(sustainableFloatingCover(0.06)).toBe(ROOTED_FLOATING_COVER);
    expect(sustainableFloatingCover(0.15)).toBe(ROOTED_FLOATING_COVER);
    expect(sustainableFloatingCover(0.45)).toBeCloseTo(0.6425, 4);
    expect(sustainableFloatingCover(0.78)).toBe(0.97);
    for (let p = 0; p < 1; p += 0.05) {
      expect(sustainableFloatingCover(p + 0.05)).toBeGreaterThanOrEqual(sustainableFloatingCover(p));
    }

    // Lilies holding their share leave duckweed nothing in clean water, and room in enriched.
    const pads = { rooted: ROOTED_FLOATING_COVER, free: 0.1 };
    expect(floatingSurfaceShares(pads, 0.15).rooted).toBeCloseTo(1, 6);
    expect(floatingSurfaceShares(pads, 0.15).free).toBe(0);
    expect(floatingSurfaceShares(pads, 0.78).free).toBeGreaterThan(1);
    // Pads beyond their share are overcrowded whatever the water carries.
    expect(floatingSurfaceShares({ rooted: 0.8, free: 0 }, 0.15).rooted).toBeLessThan(1);
    expect(floatingSurfaceShares({ rooted: 0.8, free: 0 }, 0.78).rooted).toBeLessThan(1);
  });

  it('keeps a newly generated pond open and oxygenated when only time passes', () => {
    for (const seed of [20261128, 4242]) {
      const terrain = createTerrainGrid(seed);
      const start = createInitialFloraState(terrain, seed, DEFAULT_ATTRIBUTES);
      const weedBeds = start.floraStands.filter(isSubmerged).length;
      expect(weedBeds, `seed ${seed}`).toBeGreaterThan(0);

      const grown = growPond(terrain, start, DEFAULT_ATTRIBUTES, 120, 0.05);
      const label = `seed ${seed}: oxygen ${grown.pondState.dissolvedOxygen.toFixed(2)}, lowest ${grown.lowestOxygen.toFixed(2)}, cover ${grown.pondState.floatingCover.toFixed(2)}`;
      expect(grown.lowestOxygen, label).toBeGreaterThan(0.6);
      expect(grown.pondState.floatingCover, label).toBeLessThan(ROOTED_FLOATING_COVER + 0.08);
      expect(grown.pondState.underwaterLight, label).toBeGreaterThan(0.35);
      expect(grown.floraStands.filter(isSubmerged).length, label).toBeGreaterThanOrEqual(weedBeds);
    }
  });

  it('closes the surface and runs the oxygen down under a heavy diet, over minutes', () => {
    const terrain = createTerrainGrid(20261128);
    const start = createInitialFloraState(terrain, 20261128, DEFAULT_ATTRIBUTES);

    const soon = growPond(terrain, start, HEAVY, 10, 0.05);
    expect(soon.pondState.dissolvedOxygen).toBeGreaterThan(start.pondState.dissolvedOxygen - 0.12);
    expect(soon.pondState.floatingCover).toBeLessThan(start.pondState.floatingCover + 0.15);

    const later = growPond(terrain, soon, HEAVY, 470, 0.1);
    expect(later.pondState.floatingCover).toBeGreaterThan(0.85);
    expect(later.pondState.underwaterLight).toBeLessThan(0.15);
    expect(later.floraStands.filter(isSubmerged)).toHaveLength(0);
    expect(later.pondState.dissolvedOxygen).toBeLessThan(0.3);
    // Low, not empty: what is left still exchanges with the air.
    expect(later.pondState.dissolvedOxygen).toBeGreaterThan(0.02);
  });

  it('lets a weed bed root beneath surface plants on a tile that is otherwise full', () => {
    const terrain = createTerrainGrid(20261128);
    const shallow = terrain.tiles.filter((t) => t.biome === 'water_shallow');
    // Every shallow tile already carries a lily and a small duckweed patch.
    const surfaceOnly = shallow.flatMap((tile, i) => [
      createFloraStand({ id: `lily-${i}`, speciesId: 'white_water_lily', tile, growth: 0.45, health: 0.95 }),
      createFloraStand({ id: `duckweed-${i}`, speciesId: 'common_duckweed', tile, growth: 0.1, health: 0.95 }),
    ]);
    const pondState: PondWaterState = {
      dissolvedOxygen: 0.6,
      plantDetritus: 0.02,
      ...computePondMetricsFromStands(terrain, surfaceOnly, DEFAULT_ATTRIBUTES),
    };
    const grown = growPond(
      terrain,
      { floraStands: surfaceOnly, pondState, nextFloraSeq: 1000 },
      DEFAULT_ATTRIBUTES,
      240,
      0.1,
    );
    const weedBeds = grown.floraStands.filter(isSubmerged);
    expect(weedBeds.length).toBeGreaterThan(3);
    // One stand of each layer per tile, never two of the same.
    const seen = new Set<string>();
    for (const stand of grown.floraStands) {
      const tile = terrain.tiles[stand.gridY * terrain.width + stand.gridX]!;
      if (tile.biome !== 'water_shallow' && tile.biome !== 'water_deep') continue;
      const key = `${stand.gridX},${stand.gridY},${FLORA_SPECIES_SPECS[stand.speciesId].layer}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
    }
  });

  it('lands on the same pond in one long step as in many short ones', () => {
    const terrain = createTerrainGrid(20261128);
    const stands = createInitialFloraState(terrain, 20261128, DEFAULT_ATTRIBUTES).floraStands;
    const sealed: PondWaterState = {
      dissolvedOxygen: 0,
      floatingCover: 1,
      submergedBiomass: 0,
      plantDetritus: 0.03,
      underwaterLight: 0.04,
    };

    // Water chemistry over fixed plants.
    let stepped = sealed;
    let largestTick = 0;
    for (let i = 0; i < 12_000; i += 1) {
      const next = stepPondWaterState(stepped, terrain, stands, DEFAULT_ATTRIBUTES, 0.05, 0, 8, 0.5);
      largestTick = Math.max(largestTick, Math.abs(next.dissolvedOxygen - stepped.dissolvedOxygen));
      stepped = next;
    }
    const leapt = stepPondWaterState(sealed, terrain, stands, DEFAULT_ATTRIBUTES, 6 * 3600, 0, 8, 0.5);
    const twice = stepPondWaterState(leapt, terrain, stands, DEFAULT_ATTRIBUTES, 6 * 3600, 0, 8, 0.5);
    expect(largestTick).toBeLessThan(0.002);
    for (const key of ['floatingCover', 'submergedBiomass', 'plantDetritus'] as const) {
      expect(leapt[key], key).toBeCloseTo(stepped[key], 2);
    }
    expect(stepped.dissolvedOxygen).toBeGreaterThan(0.6);
    // One leap reads the light of the pond it left; the next has caught up.
    expect(twice.dissolvedOxygen).toBeCloseTo(stepped.dissolvedOxygen, 2);
    expect(twice.underwaterLight).toBeCloseTo(stepped.underwaterLight, 2);
    expect(leapt.dissolvedOxygen).toBeGreaterThan(0.5);
    expect(leapt.dissolvedOxygen).toBeLessThan(1);

    // Plants and water together, from a sealed pond in clean water: a few hours in a
    // handful of steps, as the catch-up takes them, opens the surface without overshooting.
    const choked = stands
      .filter((s) => !isSubmerged(s))
      .map((s) =>
        s.speciesId === 'common_duckweed' || s.speciesId === 'white_water_lily' || s.speciesId === 'sacred_lotus'
          ? { ...s, growth: 1, health: 1 }
          : s,
      );
    let away = { floraStands: choked, pondState: sealed, nextFloraSeq: 2000 };
    const covers: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      away = growPond(terrain, away, DEFAULT_ATTRIBUTES, 3 * 3600, 3 * 3600);
      covers.push(away.pondState.floatingCover);
    }
    expect(covers[0]!, covers.join(',')).toBeLessThan(ROOTED_FLOATING_COVER + 0.05);
    expect(covers[0]!, covers.join(',')).toBeGreaterThan(0.2);
    for (const cover of covers) {
      expect(Math.abs(cover - covers[0]!), covers.join(',')).toBeLessThan(0.06);
    }
    expect(away.pondState.dissolvedOxygen).toBeGreaterThan(0.55);
  });
});

describe('spent floating patches', () => {
  const terrain = createTerrainGrid(20261128);
  const water = terrain.tiles.filter(
    (t) => t.biome === 'water_shallow' || t.biome === 'water_deep',
  );

  /** A pond with a full-grown lily on its first tiles and a duckweed patch on each of the rest. */
  function pondWith(lilies: number, duckweedSize: number, attrs: AttributeVector) {
    const floraStands = water.map((tile, i) =>
      i < lilies
        ? createFloraStand({ id: `lily-${i}`, speciesId: 'white_water_lily', tile, growth: 1, health: 1 })
        : createFloraStand({ id: `duckweed-${i}`, speciesId: 'common_duckweed', tile, growth: duckweedSize, health: 1 }),
    );
    const pondState: PondWaterState = {
      dissolvedOxygen: 0.72,
      plantDetritus: 0.02,
      ...computePondMetricsFromStands(terrain, floraStands, attrs),
    };
    return { floraStands, pondState, nextFloraSeq: 5000 };
  }

  const duckweed = (stands: readonly FloraStand[]) =>
    stands.filter((s) => s.speciesId === 'common_duckweed');

  /** The pond second by second: duckweed patches and floating cover, starting before any time passes. */
  function watch(start: ReturnType<typeof pondWith>, attrs: AttributeVector, seconds: number) {
    let pond = start;
    const patches = [duckweed(pond.floraStands).length];
    const cover = [pond.pondState.floatingCover];
    for (let second = 0; second < seconds; second += 1) {
      pond = growPond(terrain, pond, attrs, 1, 0.05);
      patches.push(duckweed(pond.floraStands).length);
      cover.push(pond.pondState.floatingCover);
    }
    return { pond, patches, cover };
  }

  it('breaks them up a few at a time and leaves the cover with the patches that remain', () => {
    expect(water).toHaveLength(24);
    // Clean water, eight lilies short of their share, and sixteen duckweed patches at a
    // twentieth of full size: what a thinned mat used to be left as, on every tile.
    const start = pondWith(8, 0.06, DEFAULT_ATTRIBUTES);
    const { pond, patches, cover } = watch(start, DEFAULT_ATTRIBUTES, 240);
    const label = `patches each half minute ${patches.filter((_, i) => i % 30 === 0).join(',')}; cover ${cover.filter((_, i) => i % 30 === 0).map((c) => c.toFixed(3)).join(',')}`;

    expect(patches[0], label).toBe(16);
    expect(patches[60]!, label).toBeLessThan(16);
    expect(patches[60]!, label).toBeGreaterThan(8);
    expect(patches.at(-1)!, label).toBeLessThanOrEqual(8);
    // Never more than the surface started with, and never several at once.
    expect(Math.max(...patches), label).toBe(16);
    for (let second = 1; second < patches.length; second += 1) {
      expect(patches[second - 1]! - patches[second]!, `${label}; at ${second}s`).toBeLessThanOrEqual(1);
    }
    for (let second = 10; second < patches.length; second += 1) {
      expect(patches[second - 10]! - patches[second]!, `${label}; at ${second}s`).toBeLessThanOrEqual(2);
    }
    // The surface as a whole does not notice: the cover stays where the water feeds it.
    for (const value of cover) {
      expect(Math.abs(value - cover[0]!), label).toBeLessThan(0.03);
    }
    // What is left is patches, not specks.
    const sizes = duckweed(pond.floraStands).map((s) => s.growth);
    if (sizes.length > 0) {
      const mean = sizes.reduce((sum, growth) => sum + growth, 0) / sizes.length;
      expect(mean, `${label}; sizes ${sizes.map((g) => g.toFixed(3)).join(',')}`).toBeGreaterThan(
        SPENT_FLOATING_GROWTH * 0.8,
      );
    }
  });

  it('lets small patches grow, not break up, when the water feeds more than the surface holds', () => {
    const start = pondWith(8, 0.06, HEAVY);
    const { pond, patches } = watch(start, HEAVY, 60);
    expect(Math.min(...patches)).toBe(16);
    for (const stand of duckweed(pond.floraStands)) {
      expect(stand.growth, stand.id).toBeGreaterThan(SPENT_FLOATING_GROWTH);
    }
  });

  it('clears every patch from water that feeds none, one after another, and none comes back', () => {
    // Ten lilies hold more than the rooted share, so clean water has nothing left for duckweed.
    const start = pondWith(10, 0.1, DEFAULT_ATTRIBUTES);
    const { patches } = watch(start, DEFAULT_ATTRIBUTES, 240);
    const label = `patches every ten seconds ${patches.filter((_, i) => i % 10 === 0).join(',')}`;
    expect(patches[0], label).toBe(14);
    expect(patches[5]!, label).toBe(14);
    // Halfway through, about half are left: they do not all go on the same tick.
    expect(patches[90]!, label).toBeGreaterThan(3);
    expect(patches[90]!, label).toBeLessThan(11);
    for (let second = 1; second < patches.length; second += 1) {
      expect(patches[second - 1]! - patches[second]!, `${label}; at ${second}s`).toBeLessThanOrEqual(1);
    }
    for (let second = 10; second < patches.length; second += 1) {
      expect(patches[second - 10]! - patches[second]!, `${label}; at ${second}s`).toBeLessThanOrEqual(2);
    }
    expect(patches[200]!, label).toBe(0);
    expect(Math.max(...patches.slice(200)), label).toBe(0);
  });

  it('does not let a bite add to a plant smaller than a bite leaves', () => {
    // A pond tile with other forage on it, so a fish feeds here whatever the patch's size.
    const tile = { ...water[0]!, grassBiomass: 0.5 };
    const speck = createFloraStand({ id: 'speck', speciesId: 'common_duckweed', tile, growth: 0.05, health: 1 });
    const fed = consumeTileFloraForAnimal('fish', [speck], { ...tile }, 0.12);
    expect(fed.consumedBiomass).toBeGreaterThan(0);
    // This used to come back as 0.06: grazing a speck grew it.
    expect(speck.growth).toBe(0.05);

    const patch = createFloraStand({ id: 'patch', speciesId: 'common_duckweed', tile, growth: 0.5, health: 1 });
    consumeTileFloraForAnimal('fish', [patch], { ...tile }, 0.12);
    expect(patch.growth).toBeLessThan(0.5);
    expect(patch.growth).toBeGreaterThanOrEqual(0.08);
  });
});
