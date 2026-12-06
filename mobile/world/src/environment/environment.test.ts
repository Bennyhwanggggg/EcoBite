import { describe, expect, it } from 'vitest';

import { DEFAULT_ATTRIBUTES } from '../attributes/types';
import {
  applyDiet,
  applyHealth,
  createSession,
  createTerrainGrid,
  deserializeSession,
  ENVIRONMENT_GENERATOR_VERSION,
  serializeSession,
  setAttributes,
  step,
  terrainEnvironmentIdentity,
  type BiomeType,
  type GameSession,
  type SerializedGameSession,
  type TerrainGrid,
} from '../sim';
import {
  enforceEcologyRules,
  findEcologyViolations,
  getEnvironmentRules,
  nextSuccessionStage,
  torusLattice,
} from './index';
import { BIOME_INDEX } from './rules';

const RULES = getEnvironmentRules();
const LATTICE = torusLattice(32, 32);

function coverOf(grid: TerrainGrid): Uint8Array {
  return Uint8Array.from(grid.tiles, (t) => BIOME_INDEX[t.biome]);
}

function coverDigest(grid: TerrainGrid): string {
  let h = 2166136261;
  for (const t of grid.tiles) h = Math.imul(h ^ BIOME_INDEX[t.biome], 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
}

function identityOf(session: GameSession) {
  return terrainEnvironmentIdentity(session.worldSeed, session.state.terrain);
}

/** What the app does on a cold start: the save goes to disk as JSON and comes back. */
function coldRestart(session: GameSession): GameSession {
  return deserializeSession(JSON.parse(JSON.stringify(serializeSession(session))));
}

function stepMany(session: GameSession, steps: number): GameSession {
  let s = session;
  for (let i = 0; i < steps; i += 1) s = step(s);
  return s;
}

describe('ecology rule pass', () => {
  it('removes a grass island inside lava, an orphan grove, and snow or forest beside bare lowland', () => {
    const B = BIOME_INDEX;
    const cover = new Uint8Array(32 * 32).fill(B.grass);
    const set = (gx: number, gy: number, b: number) => {
      cover[gy * 32 + gx] = b;
    };
    // A lava field with a two-tile grass island in the middle.
    for (let gy = 4; gy <= 10; gy += 1) for (let gx = 4; gx <= 10; gx += 1) set(gx, gy, B.lava);
    set(7, 7, B.grass);
    set(8, 7, B.grass);
    // Forest right up against the flow.
    for (let gy = 4; gy <= 10; gy += 1) for (let gx = 11; gx <= 14; gx += 1) set(gx, gy, B.forest);
    // Snow dropped next to desert lowland.
    for (let gy = 20; gy <= 22; gy += 1) for (let gx = 20; gx <= 22; gx += 1) set(gx, gy, B.snow_peak);
    for (let gy = 20; gy <= 22; gy += 1) for (let gx = 23; gx <= 26; gx += 1) set(gx, gy, B.dirt);
    // A single forest tile far from any other.
    set(2, 28, B.forest);

    expect(findEcologyViolations(LATTICE, cover, RULES, { patches: true }).length).toBeGreaterThan(40);
    enforceEcologyRules(LATTICE, cover, RULES);
    expect(findEcologyViolations(LATTICE, cover, RULES, { patches: true })).toEqual([]);

    // The island is overrun, the flow is still there, and it is wrapped in bare ground.
    expect(cover[7 * 32 + 7]).toBe(B.lava);
    expect(cover[7 * 32 + 5]).toBe(B.lava);
    expect(cover[7 * 32 + 11]).toBe(B.dirt);
    expect(cover[7 * 32 + 12]).toBe(B.dirt);
    expect(cover[7 * 32 + 13]).toBe(B.grass);
    // Snow keeps an alpine belt between it and the lowland.
    expect(cover[21 * 32 + 21]).toBe(B.snow_peak);
    expect(cover[21 * 32 + 23]).toBe(B.mountain);
    // The lone tree is gone.
    expect(cover[28 * 32 + 2]).toBe(B.grass);
  });

  it('walks volcanic succession one stage at a time in both directions', () => {
    const chain: BiomeType[] = ['lava', 'dirt', 'grass', 'forest'];
    for (let i = 0; i < chain.length - 1; i += 1) {
      expect(nextSuccessionStage(chain[i]!, 'forest')).toBe(chain[i + 1]);
      expect(nextSuccessionStage(chain[chain.length - 1 - i]!, 'lava')).toBe(chain[chain.length - 2 - i]);
    }
    expect(nextSuccessionStage('snow_peak', 'grass')).toBe('mountain');
    expect(nextSuccessionStage('water_deep', 'grass')).toBe('water_shallow');
    expect(nextSuccessionStage('open_ocean', 'shore')).toBe('coastal_shelf');
  });
});

describe('an environment is generated once and stays the same', () => {
  it('pins the version 2 generator: a rule change must be a new version, not an edit', () => {
    // If this fails you changed what an existing player's world looks like. Add a new
    // generator version in environment/rules.ts and leave version 2 alone.
    expect(ENVIRONMENT_GENERATOR_VERSION).toBe(2);
    const pinned: [number, string, string][] = [
      [20261128, 'e6434749', '403dc944'],
      [7, 'a7d8c91f', '48f952b1'],
    ];
    for (const [seed, fingerprint, cover] of pinned) {
      const grid = createTerrainGrid(seed, DEFAULT_ATTRIBUTES);
      expect(grid.generatorVersion).toBe(2);
      expect(terrainEnvironmentIdentity(seed, grid).fingerprint).toBe(fingerprint);
      expect(coverDigest(grid)).toBe(cover);
    }
  });

  it('restores the identical environment and its evolving ecology after a cold restart', () => {
    let session = createSession(424242);
    session = applyDiet(session, { plants: 0.05, meat: 0.55, dairy: 0.2, seafood: 0.05, processed: 0.15 });
    session = stepMany(session, 600);
    const before = identityOf(session);

    const restored = coldRestart(session);
    expect(identityOf(restored)).toEqual(before);
    expect(restored.worldSeed).toBe(424242);
    expect(restored.state.terrain.generatorVersion).toBe(ENVIRONMENT_GENERATOR_VERSION);
    expect(restored.state.terrain.tiles.map((t) => t.biome)).toEqual(
      session.state.terrain.tiles.map((t) => t.biome),
    );
    restored.state.terrain.tiles.forEach((t, i) => {
      expect(t.elevation).toBeCloseTo(session.state.terrain.tiles[i]!.elevation, 9);
    });
    // The diet's half-finished change is still in flight, not reset and not completed.
    expect(restored.effectiveAttributes).toEqual(session.effectiveAttributes);
    expect(restored.attributes).toEqual(session.attributes);

    // Restarting again and again never drifts.
    const twice = coldRestart(coldRestart(restored));
    expect(identityOf(twice)).toEqual(before);
    expect(twice.state.terrain.tiles.map((t) => t.biome)).toEqual(
      restored.state.terrain.tiles.map((t) => t.biome),
    );

    // Play continues from where it was: both copies step to the same cover.
    const a = stepMany(session, 200);
    const b = stepMany(restored, 200);
    expect(b.state.terrain.tiles.map((t) => t.biome)).toEqual(a.state.terrain.tiles.map((t) => t.biome));
  });

  it('keeps the environment through diet, meal and health changes, including an immediate one', () => {
    let session = createSession(99);
    const before = identityOf(session);
    session = stepMany(session, 40);
    session = applyDiet(session, { plants: 0.9, meat: 0, dairy: 0.02, seafood: 0.03, processed: 0.05 });
    session = stepMany(session, 200);
    session = applyHealth(session, { recovery: 0.96, energy: 0.9, pollution: 0.03, landIntensity: 0.1 });
    session = stepMany(session, 200);
    session = setAttributes(session, { ...DEFAULT_ATTRIBUTES, pollution: 0.9 }, { immediate: true });
    session = stepMany(session, 200);
    expect(identityOf(session)).toEqual(before);
    expect(session.worldSeed).toBe(99);
    expect(findEcologyViolations(LATTICE, coverOf(session.state.terrain), RULES)).toEqual([]);
  });

  it('loads a save from before generators were versioned onto the same landforms, with only impossible borders corrected', () => {
    const session = stepMany(createSession(31337), 100);
    const blob = JSON.parse(JSON.stringify(serializeSession(session))) as SerializedGameSession;
    const terrain = blob.state.terrain!;
    delete terrain.generatorVersion;
    // What the old generator produced: grass against lava, forest against bare earth.
    const lavaIdx = terrain.biomes.findIndex((b) => b === 'lava');
    expect(lavaIdx).toBeGreaterThan(0);
    terrain.biomes[lavaIdx - 1] = 'grass';
    terrain.biomes[lavaIdx - 32] = 'forest';
    terrain.biomes[lavaIdx + 1] = 'grass';
    const savedElevations = [...terrain.elevations];

    const migrated = deserializeSession(blob);
    expect(migrated.worldSeed).toBe(31337);
    expect(identityOf(migrated).fingerprint).toBe(identityOf(session).fingerprint);
    expect(migrated.state.terrain.generatorVersion).toBe(ENVIRONMENT_GENERATOR_VERSION);
    expect(findEcologyViolations(LATTICE, coverOf(migrated.state.terrain), RULES)).toEqual([]);
    migrated.state.terrain.tiles.forEach((t, i) => {
      if (t.biome !== 'lava') expect(t.elevation).toBeCloseTo(savedElevations[i]!, 9);
    });
    // Only the neighbourhood of the bad borders moved.
    let changed = 0;
    migrated.state.terrain.tiles.forEach((t, i) => {
      if (t.biome !== session.state.terrain.tiles[i]!.biome) changed += 1;
    });
    expect(changed).toBeLessThan(12);

    // Once migrated it is a current save: loading it again changes nothing.
    const again = coldRestart(migrated);
    expect(again.state.terrain.tiles.map((t) => t.biome)).toEqual(
      migrated.state.terrain.tiles.map((t) => t.biome),
    );
  });

  it('loads a current save exactly as saved, without regenerating it from the rules', () => {
    const session = createSession(555);
    const blob = JSON.parse(JSON.stringify(serializeSession(session))) as SerializedGameSession;
    const terrain = blob.state.terrain!;
    // A legal state the generator would not itself produce at this diet: one forest tile cleared.
    const forestIdx = terrain.biomes.findIndex(
      (b, i) =>
        b === 'forest' &&
        [-33, -32, -31, -1, 1, 31, 32, 33].every((d) => terrain.biomes[i + d] === 'forest'),
    );
    expect(forestIdx).toBeGreaterThan(0);
    terrain.biomes[forestIdx] = 'grass';

    const loaded = deserializeSession(blob);
    expect(loaded.state.terrain.tiles[forestIdx]!.biome).toBe('grass');
    expect(loaded.state.terrain.tiles.map((t) => t.biome)).toEqual(terrain.biomes);
    expect(identityOf(loaded)).toEqual(identityOf(session));
  });

  it('rebuilds a save whose terrain is unreadable on the same seed, never a new one', () => {
    const session = createSession(777);
    const blob = JSON.parse(JSON.stringify(serializeSession(session))) as SerializedGameSession;
    blob.state.terrain = { width: 3, height: 3 } as SerializedGameSession['state']['terrain'];
    const rebuilt = deserializeSession(blob);
    expect(rebuilt.worldSeed).toBe(777);
    expect(identityOf(rebuilt)).toEqual(identityOf(session));
  });

  it('gives a different environment only for a different seed, which only a reset draws', () => {
    const a = identityOf(createSession(20261128));
    const again = identityOf(createSession(20261128));
    const b = identityOf(createSession(20261129));
    expect(again).toEqual(a);
    expect(b.fingerprint).not.toBe(a.fingerprint);
    expect(
      createSession(20261129).state.terrain.tiles.map((t) => t.biome),
    ).not.toEqual(createSession(20261128).state.terrain.tiles.map((t) => t.biome));
  });
});
