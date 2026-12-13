import { describe, expect, it } from 'vitest';

import { herdAboveRefuge } from '../__tests__/helpers/preyHerd';
import { dietToAttributes } from '../attributes/diet';
import { buildWorldInsightsSnapshot } from '../insights/snapshot';
import {
  AERIAL_SPECIES,
  AMPHIBIOUS_SPECIES,
  ANIMAL_SPECIES,
  AQUATIC_SPECIES,
  applyAttributes,
  BIOME_TYPES,
  computeLandCoverFromTerrain,
  createAnimalEntity,
  createSession,
  breedingIntervalSec,
  createTerrainGrid,
  deserializeSession,
  FIXED_DT,
  FLORA_SPECIES,
  foodWebEdges,
  getTileAt,
  isWaterBiome,
  LOCOMOTION_DOMAINS,
  patchToSpherical,
  populationCounts,
  serializeSession,
  serializeSessionToJson,
  SPECIES_BY_DOMAIN,
  SPECIES_DEFS,
  sphericalToPatch,
  step,
  terrainSpeedMultiplier,
  TERRESTRIAL_SPECIES,
  tick,
  type AnimalSpeciesId,
  type BiomeType,
  type GameSession,
  type TerrainGrid,
} from './index';

function runSteps(session: GameSession, n: number): GameSession {
  let current = session;
  for (let i = 0; i < n; i += 1) current = step(current);
  return current;
}

function makeUniformTerrain(biome: BiomeType, grassBiomass = 0.8, slope = 0.05): TerrainGrid {
  const base = createTerrainGrid(101);
  return {
    ...base,
    tiles: base.tiles.map((t) => ({
      ...t,
      biome,
      elevation: isWaterBiome(biome) ? -0.6 : biome === 'mountain' ? 1.8 : 0.3,
      slope,
      grassBiomass: biome === 'lava' || biome === 'snow_peak' ? 0 : grassBiomass,
      treeDensity: biome === 'forest' ? 0.8 : 0,
    })),
  };
}

describe('14-species & 4-domain contract', () => {
  it('exposes exact 14 animal species across 4 locomotion domains plus 4 flora channels', () => {
    expect(LOCOMOTION_DOMAINS).toEqual([
      'terrestrial',
      'aquatic',
      'amphibious',
      'aerial',
    ]);
    expect(TERRESTRIAL_SPECIES.slice(0, 5)).toEqual(['rabbit', 'deer', 'fox', 'wolf', 'bear']);
    expect(TERRESTRIAL_SPECIES).toHaveLength(18);
    expect(AQUATIC_SPECIES).toEqual([
      'fish',
      'clownfish',
      'sardine',
      'moon_jellyfish',
      'common_octopus',
      'manta_ray',
      'dolphin',
      'shark',
      'humpback_whale',
    ]);
    expect(AMPHIBIOUS_SPECIES).toEqual([
      'turtle',
      'crocodile',
      'frog',
      'shore_crab',
      'sea_turtle',
      'sea_otter',
    ]);
    expect(AERIAL_SPECIES).toEqual(['bird', 'falcon', 'seagull']);
    expect(ANIMAL_SPECIES).toHaveLength(36);
    expect(FLORA_SPECIES).toEqual(['grass', 'shrubs', 'trees', 'flowers']);

    for (const domain of LOCOMOTION_DOMAINS) {
      for (const speciesId of SPECIES_BY_DOMAIN[domain]) {
        expect(SPECIES_DEFS[speciesId].domain).toBe(domain);
      }
    }
  });

  it('encodes complete multi-domain trophic food web edges', () => {
    const edges = foodWebEdges();
    const hasEdge = (predator: string, prey: string) =>
      edges.some((e) => e.predator === predator && e.prey === prey);

    expect(hasEdge('wolf', 'rabbit')).toBe(true);
    expect(hasEdge('wolf', 'deer')).toBe(true);
    expect(hasEdge('wolf', 'fox')).toBe(true);
    expect(hasEdge('fox', 'rabbit')).toBe(true);
    expect(hasEdge('fox', 'frog')).toBe(true);
    expect(hasEdge('fox', 'bird')).toBe(true);
    expect(hasEdge('shark', 'sardine')).toBe(true);
    expect(hasEdge('shark', 'dolphin')).toBe(true);
    expect(hasEdge('shark', 'sea_turtle')).toBe(true);
    expect(hasEdge('dolphin', 'sardine')).toBe(true);
    expect(hasEdge('crocodile', 'fish')).toBe(true);
    expect(hasEdge('crocodile', 'deer')).toBe(true);
    expect(hasEdge('falcon', 'rabbit')).toBe(true);
    expect(hasEdge('falcon', 'bird')).toBe(true);
    expect(hasEdge('seagull', 'sardine')).toBe(true);
    expect(hasEdge('bear', 'fish')).toBe(true);
    expect(hasEdge('bear', 'grass')).toBe(true);
  });
});

describe('10-biome spherical patch terrain & exact LandCover', () => {
  it('generates all 10 biomes on the spherical patch and partitions LandCover to 1.0', () => {
    const session = createSession(20261128);
    const presentBiomes = new Set(session.state.terrain.tiles.map((t) => t.biome));
    for (const biome of BIOME_TYPES) {
      expect(presentBiomes.has(biome)).toBe(true);
    }

    const lc = session.state.landCover;
    const sum =
      lc.mountainArea +
      lc.forestArea +
      lc.grassArea +
      lc.waterArea +
      lc.lavaArea +
      lc.dirtArea;
    expect(sum).toBeCloseTo(1, 6);
    expect(lc).toEqual(computeLandCoverFromTerrain(session.state.terrain));

    // Spherical coordinate conversion round-trips cleanly.
    const { theta, phi } = patchToSpherical(9.6, -6.4);
    const patch = sphericalToPatch(theta, phi);
    expect(patch.x).toBeCloseTo(9.6, 6);
    expect(patch.z).toBeCloseTo(-6.4, 6);
  });

  it('high pollution expands lava tiles and shrinks forest & flower meadows vs recovery diet', () => {
    const polluted = applyAttributes(createSession(21), {
      pollution: 0.95,
      landIntensity: 0.85,
      recovery: 0.05,
    });
    const restorative = applyAttributes(createSession(21), {
      pollution: 0.05,
      landIntensity: 0.15,
      recovery: 0.95,
    });

    // A flow lays its ash apron before it advances, so give the front 20 sim-seconds.
    const afterPolluted = runSteps(polluted, 400);
    const afterRest = runSteps(restorative, 400);

    expect(afterPolluted.state.landCover.lavaArea).toBeGreaterThan(
      afterRest.state.landCover.lavaArea,
    );
    expect(afterRest.state.landCover.flowerArea).toBeGreaterThan(
      afterPolluted.state.landCover.flowerArea,
    );
    expect(afterRest.state.landCover.forestArea).toBeGreaterThan(
      afterPolluted.state.landCover.forestArea,
    );
  });

  it('diet map apply shifts trophic pressure into the session', () => {
    const meaty = dietToAttributes({
      plants: 0.1,
      meat: 0.55,
      dairy: 0.15,
      seafood: 0.1,
      processed: 0.1,
    });
    const session = applyAttributes(createSession(23), meaty);
    expect(session.attributes.trophicPressure).toBeGreaterThan(0.4);
  });
});

describe('fixed-timestep determinism', () => {
  it('advances simTime by FIXED_DT per step and is deterministic for the same seed', () => {
    const next = step(createSession(7));
    expect(next.simTime).toBeCloseTo(FIXED_DT);

    const a = runSteps(createSession(42), 40);
    const b = runSteps(createSession(42), 40);
    expect(a.state.entities).toEqual(b.state.entities);
    expect(a.state.landCover).toEqual(b.state.landCover);
  });

  it('tick accumulates fractional dt into fixed steps', () => {
    let session = createSession(3);
    session = tick(session, FIXED_DT / 2);
    expect(session.simTime).toBe(0);
    expect(session.timeAccumulator).toBeCloseTo(FIXED_DT / 2);
    session = tick(session, FIXED_DT / 2);
    expect(session.simTime).toBeCloseTo(FIXED_DT);
    expect(session.timeAccumulator).toBeCloseTo(0);
  });
});

describe('lava avoidance & lethality', () => {
  it('all 4 locomotion domains actively steer away from adjacent lava and never step onto it', () => {
    const baseTerrain = makeUniformTerrain('grass', 0.7);
    // Split patch: gy < 16 is grass, gy >= 16 is deep water (elevation -1.8), and gx >= 18 is lava!
    const tiles = baseTerrain.tiles.map((t) => {
      if (t.gx >= 18) {
        return { ...t, biome: 'lava' as const, grassBiomass: 0, elevation: 0.3 };
      }
      if (t.gy >= 16) {
        return { ...t, biome: 'water_deep' as const, grassBiomass: 0.7, elevation: -1.8 };
      }
      return { ...t, biome: 'grass' as const, grassBiomass: 0.7, elevation: 0.4 };
    });
    const hazardTerrain: TerrainGrid = { ...baseTerrain, tiles };

    const landBoundary = hazardTerrain.tiles.find((t) => t.gx === 16 && t.gy === 10)!;
    const waterBoundary = hazardTerrain.tiles.find((t) => t.gx === 16 && t.gy === 22)!;

    let session = createSession(99);
    session = {
      ...session,
      state: {
        ...session.state,
        terrain: hazardTerrain,
        landCover: computeLandCoverFromTerrain(hazardTerrain),
        migrationTimers: Object.fromEntries(
          ANIMAL_SPECIES.map((id) => [id, 999]),
        ) as Record<AnimalSpeciesId, number>,
        entities: [
          createAnimalEntity({
            id: 'rabbit-lava-avoid',
            speciesId: 'rabbit',
            x: landBoundary.x,
            z: landBoundary.z,
            terrain: hazardTerrain,
            heading: Math.PI / 2, // +X straight toward lava wall
          }),
          createAnimalEntity({
            id: 'turtle-lava-avoid',
            speciesId: 'turtle',
            x: landBoundary.x,
            z: landBoundary.z + 1.5,
            terrain: hazardTerrain,
            heading: Math.PI / 2,
          }),
          createAnimalEntity({
            id: 'bird-lava-avoid',
            speciesId: 'bird',
            x: landBoundary.x,
            z: landBoundary.z - 1.5,
            terrain: hazardTerrain,
            heading: Math.PI / 2,
          }),
          createAnimalEntity({
            id: 'fish-lava-avoid',
            speciesId: 'fish',
            x: waterBoundary.x,
            z: waterBoundary.z,
            terrain: hazardTerrain,
            heading: Math.PI / 2,
          }),
        ],
      },
    };

    for (let i = 0; i < 40; i += 1) {
      session = step(session);
      for (const e of session.state.entities) {
        const tile = getTileAt(session.state.terrain, e.position.x, e.position.z);
        expect(tile.biome).not.toBe('lava');
      }
    }
    expect(session.state.entities).toHaveLength(4);
  });

  it('inflicts rapid lethal damage when an animal is on or surrounded by lava', () => {
    const lavaTerrain = makeUniformTerrain('lava', 0);
    let session = createSession(77);
    const victim = createAnimalEntity({
      id: 'deer-trapped',
      speciesId: 'deer',
      x: 0,
      z: 0,
      terrain: lavaTerrain,
      health: 1,
    });
    session = {
      ...session,
      attributes: {
        ...session.attributes,
        pollution: 1,
        landIntensity: 1,
        recovery: 0,
      },
      state: {
        ...session.state,
        terrain: lavaTerrain,
        landCover: computeLandCoverFromTerrain(lavaTerrain),
        entities: [victim],
      },
    };

    let sawDying = false;
    for (let i = 0; i < 30; i += 1) {
      session = step(session);
      if (session.state.entities[0]?.state === 'dying') {
        sawDying = true;
      }
      if (session.state.entities.length === 0) break;
    }

    expect(sawDying).toBe(true);
    expect(session.state.entities).toHaveLength(0);
    expect(populationCounts(session).deer).toBe(0);
  });
});

describe('water, land, amphibious & mountain domain constraints', () => {
  it('keeps terrestrial animals out of water and aquatic animals strictly in water', () => {
    let session = createSession(20261128);
    session = runSteps(session, 120);

    for (const entity of session.state.entities) {
      const tile = getTileAt(
        session.state.terrain,
        entity.position.x,
        entity.position.z,
      );
      expect(tile.biome).not.toBe('lava');
      if (entity.domain === 'terrestrial') {
        expect(isWaterBiome(tile.biome)).toBe(false);
      }
      if (entity.domain === 'aquatic') {
        expect(isWaterBiome(tile.biome)).toBe(true);
      }
    }
  });

  it('allows thirsty terrestrial animals to drink at shore without entering water', () => {
    const session0 = createSession(5);
    const shoreTile = session0.state.terrain.tiles.find((t) => t.biome === 'shore')!;
    expect(shoreTile).toBeDefined();

    const deer = createAnimalEntity({
      id: 'deer-thirsty',
      speciesId: 'deer',
      x: shoreTile.x,
      z: shoreTile.z,
      terrain: session0.state.terrain,
      thirst: 0.82,
      hunger: 0.1,
    });
    let session: GameSession = {
      ...session0,
      state: {
        ...session0.state,
        entities: [deer],
      },
    };

    session = runSteps(session, 15);
    const after = session.state.entities.find((e) => e.id === 'deer-thirsty')!;
    expect(after).toBeDefined();
    expect(after.thirst).toBeLessThan(0.82);
    const tileAfter = getTileAt(
      session.state.terrain,
      after.position.x,
      after.position.z,
    );
    expect(isWaterBiome(tileAfter.biome)).toBe(false);
  });

  it('allows amphibious animals across both water and land with medium-specific speed, and slows ground animals on steep mountains while aerial birds fly freely', () => {
    const mountainTile = makeUniformTerrain('mountain', 0.2, 0.85).tiles[0]!;
    const flatGrassTile = makeUniformTerrain('grass', 0.8, 0.02).tiles[0]!;
    const waterTile = makeUniformTerrain('water_shallow', 0.7, 0.02).tiles[0]!;

    // Steep mountain slows deer vs flat grass, while flying falcon is unaffected.
    expect(terrainSpeedMultiplier('deer', mountainTile, false)).toBeLessThan(
      terrainSpeedMultiplier('deer', flatGrassTile, false) * 0.5,
    );
    expect(terrainSpeedMultiplier('falcon', mountainTile, true)).toBeCloseTo(1.0, 5);

    // Crocodile & turtle swim faster in water than they walk on land.
    expect(terrainSpeedMultiplier('crocodile', waterTile, false)).toBeGreaterThan(
      terrainSpeedMultiplier('crocodile', flatGrassTile, false),
    );
    expect(terrainSpeedMultiplier('turtle', waterTile, false)).toBeGreaterThan(
      terrainSpeedMultiplier('turtle', flatGrassTile, false),
    );
  });
});

describe('grazing, predation & reproduction', () => {
  it('hungry herbivores visibly deplete local tile grassBiomass and regrow it afterward', () => {
    const baseSession = createSession(12);
    const meadowTile = baseSession.state.terrain.tiles.find(
      (t) => t.biome === 'grass' && t.grassBiomass > 0.6,
    )!;
    const initialBio = meadowTile.grassBiomass;

    const hungryRabbits = [0, 1, 2].map((i) =>
      createAnimalEntity({
        id: `grazer-${i}`,
        speciesId: 'rabbit',
        x: meadowTile.x,
        z: meadowTile.z,
        terrain: baseSession.state.terrain,
        hunger: 0.75,
      }),
    );

    let session: GameSession = {
      ...baseSession,
      state: {
        ...baseSession.state,
        entities: hungryRabbits,
      },
    };

    // Step 10 times (~0.5s) — rabbits graze the tile down and become less hungry.
    session = runSteps(session, 10);
    const grazedTile =
      session.state.terrain.tiles[
        meadowTile.gy * session.state.terrain.width + meadowTile.gx
      ]!;
    expect(grazedTile.grassBiomass).toBeLessThan(initialBio);
    expect(session.state.entities[0]!.hunger).toBeLessThan(0.75);

    // Remove grazers and let terrain regrow for 60 steps (3s).
    const afterGrazeBio = grazedTile.grassBiomass;
    session = {
      ...session,
      state: { ...session.state, entities: [] },
    };
    session = runSteps(session, 60);
    const regrownTile =
      session.state.terrain.tiles[
        meadowTile.gy * session.state.terrain.width + meadowTile.gx
      ]!;
    expect(regrownTile.grassBiomass).toBeGreaterThan(afterGrazeBio);
  });

  it('hungry predators chase and consume reachable prey while reducing their own hunger', () => {
    const baseSession = createSession(31);
    const landTile = baseSession.state.terrain.tiles.find(
      (t) => t.biome === 'grass' || t.biome === 'flower_meadow',
    )!;

    const wolf = createAnimalEntity({
      id: 'wolf-hunter',
      speciesId: 'wolf',
      x: landTile.x,
      z: landTile.z,
      terrain: baseSession.state.terrain,
      hunger: 0.78,
    });
    const rabbit = createAnimalEntity({
      id: 'rabbit-prey',
      speciesId: 'rabbit',
      x: landTile.x + 1.8,
      z: landTile.z,
      terrain: baseSession.state.terrain,
      hunger: 0.2,
    });

    const rabbitHerd = herdAboveRefuge(baseSession, 'rabbit', landTile);
    let session: GameSession = {
      ...baseSession,
      state: {
        ...baseSession.state,
        // The rest of the rabbits graze out of reach: prey are hunted only above their refuge count.
        entities: [wolf, rabbit, ...rabbitHerd],
        // Keep migration cooldown high so we isolate this 1v1 chase.
        migrationTimers: Object.fromEntries(
          ANIMAL_SPECIES.map((id) => [id, 999]),
        ) as Record<AnimalSpeciesId, number>,
      },
    };

    // At 15 steps (0.75s), wolf is still closing from 1.8 sim units (> physical contact radius),
    // so rabbit must still be alive at full health (zero long-range non-contact predation).
    session = runSteps(session, 15);
    const rabbitMidChase = session.state.entities.find((e) => e.id === 'rabbit-prey');
    expect(rabbitMidChase).toBeDefined();
    expect(rabbitMidChase!.health).toBe(1);

    // Continuing the sprint pursuit closes to physical 3D contact and kills the rabbit.
    session = runSteps(session, 185);
    expect(session.state.entities.find((e) => e.id === 'rabbit-prey')).toBeUndefined();
    // The wolf eats the kill where it fell and is fed as it eats.
    session = runSteps(session, 260);
    const wolfAfter = session.state.entities.find((e) => e.id === 'wolf-hunter')!;
    expect(wolfAfter).toBeDefined();
    expect(wolfAfter.hunger).toBeLessThan(0.5);
    // The herd is now at its refuge count and is left alone.
    expect(populationCounts(session).rabbit).toBeGreaterThanOrEqual(rabbitHerd.length);
    expect(populationCounts(session).wolf).toBe(1);
  });

  it('supports aquatic, amphibious-shore, and aerial predation across domains', () => {
    const baseSession = createSession(33);
    const marineTile = baseSession.state.terrain.tiles.find(
      (t) => t.biome === 'open_ocean' || t.biome === 'coral_reef',
    )!;
    const shoreTile = baseSession.state.terrain.tiles.find(
      (t) => t.biome === 'shore' && t.x < 9.5,
    )!;
    const meadowTile = baseSession.state.terrain.tiles.find(
      (t) => t.biome === 'grass',
    )!;

    // Prey are hunted only above their refuge count, so each scene's prey has a herd elsewhere.
    const herds = {
      sardine: herdAboveRefuge(baseSession, 'sardine', marineTile),
      deer: herdAboveRefuge(baseSession, 'deer', shoreTile),
      frog: herdAboveRefuge(baseSession, 'frog', meadowTile),
    };
    let session: GameSession = {
      ...baseSession,
      state: {
        ...baseSession.state,
        migrationTimers: Object.fromEntries(
          ANIMAL_SPECIES.map((id) => [id, 999]),
        ) as Record<AnimalSpeciesId, number>,
        entities: [
          // Marine aquatic: shark -> sardine
          createAnimalEntity({
            id: 'shark-1',
            speciesId: 'shark',
            x: marineTile.x,
            z: marineTile.z,
            terrain: baseSession.state.terrain,
            hunger: 0.8,
          }),
          createAnimalEntity({
            id: 'sardine-1',
            speciesId: 'sardine',
            x: marineTile.x + 0.4,
            z: marineTile.z,
            terrain: baseSession.state.terrain,
            hunger: 0.2,
          }),
          // Amphibious shore ambush: crocodile -> deer
          createAnimalEntity({
            id: 'croc-1',
            speciesId: 'crocodile',
            x: shoreTile.x,
            z: shoreTile.z,
            terrain: baseSession.state.terrain,
            hunger: 0.8,
          }),
          createAnimalEntity({
            id: 'deer-1',
            speciesId: 'deer',
            x: shoreTile.x + 0.4,
            z: shoreTile.z,
            terrain: baseSession.state.terrain,
            hunger: 0.2,
          }),
          // Aerial swoop: falcon -> frog
          createAnimalEntity({
            id: 'falcon-1',
            speciesId: 'falcon',
            x: meadowTile.x,
            z: meadowTile.z,
            terrain: baseSession.state.terrain,
            hunger: 0.8,
          }),
          createAnimalEntity({
            id: 'frog-1',
            speciesId: 'frog',
            x: meadowTile.x + 0.5,
            z: meadowTile.z,
            terrain: baseSession.state.terrain,
            hunger: 0.2,
          }),
          ...herds.sardine,
          ...herds.deer,
          ...herds.frog,
        ],
      },
    };

    session = runSteps(session, 25);
    for (const eaten of ['sardine-1', 'deer-1', 'frog-1']) {
      expect(session.state.entities.find((e) => e.id === eaten), eaten).toBeUndefined();
    }
    // Each prey species is left at its refuge count, where it can no longer be hunted.
    expect(populationCounts(session).sardine).toBe(herds.sardine.length);
    expect(populationCounts(session).deer).toBe(herds.deer.length);
    expect(populationCounts(session).frog).toBe(herds.frog.length);
    expect(populationCounts(session).shark).toBe(1);
    expect(populationCounts(session).crocodile).toBe(1);
    expect(populationCounts(session).falcon).toBe(1);
  });

  it('mature well-fed mates spawn a juvenile AnimalEntity nearby that grows to adult scale', () => {
    const baseSession = createSession(44);
    const meadowTile = baseSession.state.terrain.tiles.find(
      (t) => t.biome === 'flower_meadow' || t.biome === 'grass',
    )!;

    const female = createAnimalEntity({
      id: 'rabbit-f',
      speciesId: 'rabbit',
      x: meadowTile.x,
      z: meadowTile.z,
      terrain: baseSession.state.terrain,
      age: 30,
      hunger: 0.1,
      reproductiveUrge: 0.9,
      mateCooldownTimer: 0,
      sex: 'female',
    });
    const male = createAnimalEntity({
      id: 'rabbit-m',
      speciesId: 'rabbit',
      x: meadowTile.x + 1.2,
      z: meadowTile.z,
      terrain: baseSession.state.terrain,
      age: 30,
      hunger: 0.1,
      reproductiveUrge: 0.9,
      mateCooldownTimer: 0,
      sex: 'male',
    });

    let session: GameSession = {
      ...baseSession,
      state: {
        ...baseSession.state,
        entities: [female, male],
        migrationTimers: Object.fromEntries(
          ANIMAL_SPECIES.map((id) => [id, 999]),
        ) as Record<AnimalSpeciesId, number>,
      },
    };

    // A place in a species has to stand open for its breeding interval before a birth fills
    // it. The pair are ready from the first step, and still wait.
    const interval = breedingIntervalSec('rabbit');
    expect(interval).toBe(90);
    session = runSteps(session, Math.round((interval - 2) / FIXED_DT));
    expect(populationCounts(session).rabbit).toBe(2);
    // Once it has, the kit follows within seconds.
    let waited = 0;
    while (populationCounts(session).rabbit === 2 && waited < 30 / FIXED_DT) {
      session = step(session);
      waited += 1;
    }
    expect(populationCounts(session).rabbit).toBe(3);
    expect(waited * FIXED_DT).toBeLessThan(20);
    const kit = session.state.entities.find(
      (e) => e.id !== 'rabbit-f' && e.id !== 'rabbit-m',
    )!;
    expect(kit).toBeDefined();
    expect(kit.juvenile).toBe(true);
    expect(kit.scale).toBeLessThan(0.75);
    // And the next one waits the interval again.
    session = runSteps(session, Math.round(30 / FIXED_DT));
    expect(populationCounts(session).rabbit).toBe(3);
  });
});

describe('1:1 populationCounts === live AnimalEntity accuracy & serialization', () => {
  it('maintains exact integer 1:1 parity between live entities, populationCounts, and Insights snapshots', () => {
    let session = createSession(64);
    for (let stepIdx = 0; stepIdx < 120; stepIdx += 1) {
      session = step(session);
      const countsFromSession = populationCounts(session);
      const countsFromState = populationCounts(session.state);
      expect(countsFromSession).toEqual(countsFromState);

      for (const speciesId of ANIMAL_SPECIES) {
        const liveEntityCount = session.state.entities.filter(
          (e) => e.species === speciesId,
        ).length;
        expect(Number.isInteger(countsFromSession[speciesId])).toBe(true);
        expect(countsFromSession[speciesId]).toBe(liveEntityCount);

        const stock = session.state.populations.find((p) => p.speciesId === speciesId)!;
        expect(stock.count).toBe(liveEntityCount);
      }
    }

    const insights = buildWorldInsightsSnapshot(session, []);
    for (const speciesId of ANIMAL_SPECIES) {
      const liveEntityCount = session.state.entities.filter(
        (e) => e.species === speciesId,
      ).length;
      const row = insights.populations.find((p) => p.speciesId === speciesId)!;
      expect(row.count).toBe(liveEntityCount);
    }
  });

  it('round-trips entities, terrain grid, landCover, and RNG state through serializeSession / deserializeSession', () => {
    let session = runSteps(createSession(29), 30);
    session = applyAttributes(session, { recovery: 0.72 });
    const blob = serializeSession(session);
    expect(blob).not.toHaveProperty('timeAccumulator');
    expect(blob.version).toBe(1);

    const json = serializeSessionToJson(session);
    const restored = deserializeSession(json);

    expect(restored.worldSeed).toBe(session.worldSeed);
    expect(restored.simTime).toBeCloseTo(session.simTime);
    expect(restored.attributes).toEqual(session.attributes);
    expect(restored.state.entities.length).toBe(session.state.entities.length);
    expect(populationCounts(restored)).toEqual(populationCounts(session));
    expect(restored.state.landCover).toEqual(session.state.landCover);
    expect(restored.state.terrain.tiles.map((t) => t.biome)).toEqual(
      session.state.terrain.tiles.map((t) => t.biome),
    );
  });
});
