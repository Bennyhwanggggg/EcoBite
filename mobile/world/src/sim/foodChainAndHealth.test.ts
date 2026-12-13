import { describe, expect, it } from 'vitest';

import { herdAboveRefuge } from '../__tests__/helpers/preyHerd';
import { CATCH_UP_PACE_REPEATS, catchUpPaceViolation, type CatchUpPaceSample } from './catchUpPace';
import {
  advanceSessionToWallClock,
  ANIMAL_SPECIES,
  classifySatietyBand,
  computeIndividualLifeExpectancyDays,
  computePredationBiteDamage,
  createAnimalEntity,
  createFloraStand,
  createSession,
  deserializeSession,
  evaluatePredationCollision,
  FIXED_DT,
  formatCreatureLifespanSummary,
  getPredationContactRadiusSim,
  getSpeciesLifeHistory,
  INDIVIDUAL_LIFESPAN_VARIANCE,
  INLAND_LOCOMOTION_SPECIES,
  MARINE_LOCOMOTION_SPECIES,
  SECONDS_PER_SIM_DAY,
  serializeSession,
  SPECIES_LIFE_HISTORY,
  STARVATION_HUNGER_THRESHOLD,
  step,
  type AnimalSpeciesId,
  type GameSession,
} from './index';

function runSteps(session: GameSession, count: number): GameSession {
  let current = session;
  for (let i = 0; i < count; i += 1) {
    current = step(current);
  }
  return current;
}

describe('researched wild life expectancy across all 23 EcoBite species', () => {
  it('populates researched wild lifeExpectancyDays, ±15% individual variance, and natural age formatting for all 23 species', () => {
    expect(ANIMAL_SPECIES).toHaveLength(23);
    expect(INLAND_LOCOMOTION_SPECIES).toHaveLength(11);
    expect(MARINE_LOCOMOTION_SPECIES).toHaveLength(12);

    const session = createSession(20261129);

    for (const speciesId of ANIMAL_SPECIES) {
      const profile = SPECIES_LIFE_HISTORY[speciesId];
      expect(profile).toBeDefined();
      expect(profile.id).toBe(speciesId);
      expect(profile.displayName.length).toBeGreaterThan(2);
      expect(profile.typicalLifespanDays).toBeGreaterThanOrEqual(365);
      expect(profile.wildLifespanRangeDays[0]).toBeLessThanOrEqual(
        profile.typicalLifespanDays,
      );
      expect(profile.wildLifespanRangeDays[1]).toBeGreaterThanOrEqual(
        profile.typicalLifespanDays,
      );
      expect(profile.basalHungerRatePerSec).toBeGreaterThan(0);
      expect(profile.starvationWindowSec).toBeGreaterThan(15);
      expect(profile.bodyRadiusSim).toBeGreaterThan(0);

      // Verify ±15% individual variance bounds
      const minExpected =
        profile.typicalLifespanDays * (1 - INDIVIDUAL_LIFESPAN_VARIANCE) - 0.2;
      const maxExpected =
        profile.typicalLifespanDays * (1 + INDIVIDUAL_LIFESPAN_VARIANCE) + 0.2;

      const lowSample = computeIndividualLifeExpectancyDays(speciesId, 0);
      const highSample = computeIndividualLifeExpectancyDays(speciesId, 1);
      expect(lowSample).toBeGreaterThanOrEqual(minExpected);
      expect(highSample).toBeLessThanOrEqual(maxExpected);
      expect(highSample).toBeGreaterThan(lowSample);

      const cohort = session.state.entities.filter((e) => e.speciesId === speciesId);
      expect(cohort.length).toBeGreaterThan(0);
      for (const entity of cohort) {
        expect(entity.lifeExpectancyDays).toBeGreaterThanOrEqual(minExpected);
        expect(entity.lifeExpectancyDays).toBeLessThanOrEqual(maxExpected);
        expect(entity.ageDays).toBeGreaterThan(0);
        expect(entity.ageDays).toBeLessThan(entity.lifeExpectancyDays);
        expect(entity.health).toBe(1);
        expect(entity.satiety).toBeCloseTo(1 - entity.hunger, 6);
      }
    }

    // Verify zoological lifespan ordering across short-lived medusae/cephalopods -> lagomorphs -> canids -> raptors -> ursids -> reptiles/cetaceans
    expect(getSpeciesLifeHistory('moon_jellyfish').typicalLifespanDays).toBeLessThan(
      getSpeciesLifeHistory('common_octopus').typicalLifespanDays,
    );
    expect(getSpeciesLifeHistory('common_octopus').typicalLifespanDays).toBeLessThan(
      getSpeciesLifeHistory('rabbit').typicalLifespanDays,
    );
    expect(getSpeciesLifeHistory('rabbit').typicalLifespanDays).toBeLessThan(
      getSpeciesLifeHistory('fox').typicalLifespanDays,
    );
    expect(getSpeciesLifeHistory('fox').typicalLifespanDays).toBeLessThan(
      getSpeciesLifeHistory('wolf').typicalLifespanDays,
    );
    expect(getSpeciesLifeHistory('wolf').typicalLifespanDays).toBeLessThan(
      getSpeciesLifeHistory('falcon').typicalLifespanDays,
    );
    expect(getSpeciesLifeHistory('falcon').typicalLifespanDays).toBeLessThan(
      getSpeciesLifeHistory('bear').typicalLifespanDays,
    );
    expect(getSpeciesLifeHistory('bear').typicalLifespanDays).toBeLessThan(
      getSpeciesLifeHistory('crocodile').typicalLifespanDays,
    );
    expect(getSpeciesLifeHistory('crocodile').typicalLifespanDays).toBeLessThan(
      getSpeciesLifeHistory('sea_turtle').typicalLifespanDays,
    );
    expect(getSpeciesLifeHistory('sea_turtle').typicalLifespanDays).toBeLessThan(
      getSpeciesLifeHistory('humpback_whale').typicalLifespanDays,
    );

    // Verify human-readable lifespan strings in days / months / years
    expect(formatCreatureLifespanSummary('moon_jellyfish', 18)).toBe(
      'Age 18 d · Typical ~12 mo',
    );
    expect(formatCreatureLifespanSummary('moon_jellyfish', 152)).toBe(
      'Age 5 mo · Typical ~12 mo',
    );
    expect(formatCreatureLifespanSummary('falcon', 3.1 * 365)).toBe(
      'Age 3.1 yr · Typical ~10 yr',
    );
    expect(formatCreatureLifespanSummary('humpback_whale', 24 * 365)).toBe(
      'Age 24 yr · Typical ~65 yr',
    );
  });
});

describe('strict collision-only predation', () => {
  it('deals zero predation damage outside physical 3D contact radius and attacks/consumes strictly upon physical collision', () => {
    const base = createSession(108);
    const meadowTile = base.state.terrain.tiles.find(
      (t) => t.biome === 'grass' && t.elevation > 0.2,
    )!;
    const contactRadius = getPredationContactRadiusSim('wolf', 'rabbit', 1, 1);
    expect(contactRadius).toBeGreaterThan(0.5);
    expect(contactRadius).toBeLessThan(0.8);

    // 1) Separated beyond physical contact (1.45 sim units > contactRadius ~0.62):
    //    After 1 step, wolf hunts toward rabbit, but ZERO damage or consumption may occur!
    const separatedWolf = createAnimalEntity({
      id: 'wolf-sep',
      speciesId: 'wolf',
      x: meadowTile.x,
      z: meadowTile.z,
      terrain: base.state.terrain,
      hunger: 0.75,
    });
    const separatedRabbit = createAnimalEntity({
      id: 'rabbit-sep',
      speciesId: 'rabbit',
      x: meadowTile.x + 1.45,
      z: meadowTile.z,
      terrain: base.state.terrain,
      hunger: 0.2,
      health: 1,
    });

    const checkFar = evaluatePredationCollision(
      separatedWolf,
      separatedRabbit,
      base.state.terrain,
    );
    expect(checkFar.colliding).toBe(false);
    expect(checkFar.distance3D).toBeGreaterThan(checkFar.contactRadius);

    const stepFar = step({
      ...base,
      state: {
        ...base.state,
        // Rabbits are only hunted while there are more of them than their refuge count.
        entities: [separatedWolf, separatedRabbit, ...herdAboveRefuge(base, 'rabbit', meadowTile)],
        migrationTimers: Object.fromEntries(
          ANIMAL_SPECIES.map((id) => [id, 999]),
        ) as Record<AnimalSpeciesId, number>,
      },
    });
    const rabbitStillUnharmed = stepFar.state.entities.find(
      (e) => e.id === 'rabbit-sep',
    )!;
    const wolfStillHungry = stepFar.state.entities.find((e) => e.id === 'wolf-sep')!;
    expect(rabbitStillUnharmed).toBeDefined();
    expect(rabbitStillUnharmed.health).toBe(1);
    expect(wolfStillHungry.state).toBe('hunt');
    expect(wolfStillHungry.hunger).toBeGreaterThan(0.74);

    // 2) Aerial bird flying overhead (`y = ground + 1.5`) directly above a hungry terrestrial fox:
    //    Horizontal distance is 0, but vertical 3D separation & domain prevent non-contact ground attacks!
    const groundFox = createAnimalEntity({
      id: 'fox-ground',
      speciesId: 'fox',
      x: meadowTile.x,
      z: meadowTile.z,
      terrain: base.state.terrain,
      hunger: 0.8,
    });
    const flyingBird = createAnimalEntity({
      id: 'bird-airborne',
      speciesId: 'bird',
      x: meadowTile.x,
      z: meadowTile.z,
      terrain: base.state.terrain,
      state: 'fly',
      hunger: 0.2,
    });
    const airCheck = evaluatePredationCollision(
      groundFox,
      flyingBird,
      base.state.terrain,
    );
    expect(airCheck.domainReachable).toBe(false);
    expect(airCheck.colliding).toBe(false);

    const afterAirStep = step({
      ...base,
      state: {
        ...base.state,
        entities: [groundFox, flyingBird],
      },
    });
    expect(
      afterAirStep.state.entities.find((e) => e.id === 'bird-airborne')?.health,
    ).toBe(1);

    // 3) Direct physical collision (`dist = 0.35 <= contactRadius`):
    //    Verify order-independence even when prey is BEFORE predator in `entities[]`!
    const collidingRabbit = createAnimalEntity({
      id: 'rabbit-touch',
      speciesId: 'rabbit',
      x: meadowTile.x,
      z: meadowTile.z,
      terrain: base.state.terrain,
      hunger: 0.2,
    });
    const collidingWolf = createAnimalEntity({
      id: 'wolf-touch',
      speciesId: 'wolf',
      x: meadowTile.x + 0.35,
      z: meadowTile.z,
      terrain: base.state.terrain,
      hunger: 0.8,
    });
    expect(
      evaluatePredationCollision(collidingWolf, collidingRabbit, base.state.terrain)
        .colliding,
    ).toBe(true);

    const afterTouch = step({
      ...base,
      state: {
        ...base.state,
        // Put prey FIRST in array to verify order-independent post-pass removal!
        entities: [collidingRabbit, collidingWolf, ...herdAboveRefuge(base, 'rabbit', meadowTile)],
        migrationTimers: Object.fromEntries(
          ANIMAL_SPECIES.map((id) => [id, 999]),
        ) as Record<AnimalSpeciesId, number>,
      },
    });
    expect(
      afterTouch.state.entities.find((e) => e.id === 'rabbit-touch'),
    ).toBeUndefined();
    // The kill is eaten where it fell: the wolf is fed over the meal, not at the bite.
    const feedingWolf = afterTouch.state.entities.find((e) => e.id === 'wolf-touch')!;
    expect(feedingWolf.state).toBe('eat');
    expect(feedingWolf.activity).toBe('feeding');
    expect(feedingWolf.mealRemaining).toBeGreaterThan(0.7);
    expect(afterTouch.state.carcasses?.map((c) => c.speciesId)).toEqual(['rabbit']);
    let afterMeal = afterTouch;
    for (let i = 0; i < 13 / FIXED_DT; i += 1) afterMeal = step(afterMeal);
    const fedWolf = afterMeal.state.entities.find((e) => e.id === 'wolf-touch')!;
    expect(fedWolf.hunger).toBeLessThan(0.2);
    expect(afterMeal.state.carcasses).toEqual([]);
    expect(fedWolf.satiety).toBeGreaterThan(0.8);
    // Fed, it leaves the rabbits beside it alone.
    expect(fedWolf.state).not.toBe('hunt');

    // 4) Multi-bite collision on large ungulate prey (`wolf -> deer` deals ~0.55 damage on first bite):
    expect(computePredationBiteDamage('wolf', 'deer')).toBeLessThan(1);
    const deerLarge = createAnimalEntity({
      id: 'deer-large',
      speciesId: 'deer',
      x: meadowTile.x,
      z: meadowTile.z,
      terrain: base.state.terrain,
      health: 1,
      hunger: 0.2,
    });
    const wolfBiter = createAnimalEntity({
      id: 'wolf-biter',
      speciesId: 'wolf',
      x: meadowTile.x + 0.45,
      z: meadowTile.z,
      terrain: base.state.terrain,
      hunger: 0.78,
    });
    const afterFirstBite = step({
      ...base,
      state: {
        ...base.state,
        entities: [deerLarge, wolfBiter, ...herdAboveRefuge(base, 'deer', meadowTile)],
        migrationTimers: Object.fromEntries(
          ANIMAL_SPECIES.map((id) => [id, 999]),
        ) as Record<AnimalSpeciesId, number>,
      },
    });
    const woundedDeer = afterFirstBite.state.entities.find(
      (e) => e.id === 'deer-large',
    )!;
    expect(woundedDeer).toBeDefined();
    expect(woundedDeer.health).toBeCloseTo(0.45, 2);
  });

  it('marine keystones hunt & graze strictly on physical contact (sea_turtle -> moon_jellyfish & eelgrass)', () => {
    const base = createSession(20261129);
    const seaTile = base.state.terrain.tiles.find(
      (t) => t.biome === 'coastal_shelf' || t.biome === 'coral_reef',
    )!;

    const turtle = createAnimalEntity({
      id: 'sea-turtle-1',
      speciesId: 'sea_turtle',
      x: seaTile.x,
      z: seaTile.z,
      terrain: base.state.terrain,
      hunger: 0.72,
    });
    const jelly = createAnimalEntity({
      id: 'jelly-1',
      speciesId: 'moon_jellyfish',
      x: seaTile.x + 0.32,
      z: seaTile.z,
      terrain: base.state.terrain,
      hunger: 0.2,
    });

    const afterCollision = step({
      ...base,
      state: {
        ...base.state,
        entities: [jelly, turtle, ...herdAboveRefuge(base, 'moon_jellyfish', seaTile)],
        migrationTimers: Object.fromEntries(
          ANIMAL_SPECIES.map((id) => [id, 999]),
        ) as Record<AnimalSpeciesId, number>,
      },
    });

    expect(afterCollision.state.entities.find((e) => e.id === 'jelly-1')).toBeUndefined();
    let afterMeal = afterCollision;
    for (let i = 0; i < 13 / FIXED_DT; i += 1) afterMeal = step(afterMeal);
    const fedSeaTurtle = afterMeal.state.entities.find(
      (e) => e.id === 'sea-turtle-1',
    )!;
    expect(fedSeaTurtle.satiety).toBeGreaterThan(0.9);

    // Without jellyfish, hungry sea turtle grazes eelgrass stand on physical tile contact:
    const eelgrassStand = createFloraStand({
      id: 'eelgrass-test',
      speciesId: 'eelgrass',
      tile: seaTile,
      growth: 0.85,
      health: 0.95,
    });
    let grazeSession: GameSession = {
      ...base,
      state: {
        ...base.state,
        floraStands: [eelgrassStand],
        entities: [
          createAnimalEntity({
            id: 'sea-turtle-grazer',
            speciesId: 'sea_turtle',
            x: seaTile.x,
            z: seaTile.z,
            terrain: base.state.terrain,
            hunger: 0.68,
          }),
        ],
      },
    };
    grazeSession = runSteps(grazeSession, 12);
    const grazedTurtle = grazeSession.state.entities[0]!;
    expect(grazedTurtle.hunger).toBeLessThan(0.68);
    expect(grazedTurtle.satiety).toBeGreaterThan(0.32);
  });
});

describe('strict health decrease invariant & natural lifespan turnover', () => {
  it('never decreases health while non-starving and unattacked, even under extreme ambient pollution/hypoxia/acidification, and heals wounds gently', () => {
    const base = createSession(73);
    const grassTile = base.state.terrain.tiles.find(
      (t) => t.biome === 'grass' && t.elevation > 0.35,
    )!;
    const pondTile = base.state.terrain.tiles.find(
      (t) => t.biome === 'water_shallow',
    )!;
    const reefTile = base.state.terrain.tiles.find(
      (t) => t.biome === 'coral_reef',
    )!;

    // Extreme environmental stress across every attribute, hypoxic pond, and degraded marine water,
    // while tiles still hold edible forage so animals stay well-fed (`hunger < STARVATION_HUNGER_THRESHOLD`).
    const extremeAttrs = {
      landIntensity: 1.0,
      waterDemand: 0.95,
      trophicPressure: 1.0,
      pollution: 1.0,
      recovery: 0.0,
      energy: 0.1,
    };

    let session: GameSession = {
      ...base,
      attributes: extremeAttrs,
      effectiveAttributes: extremeAttrs,
      state: {
        ...base.state,
        effectiveAttributes: extremeAttrs,
        pondState: {
          ...base.state.pondState,
          dissolvedOxygen: 0.08,
        },
        marineState: {
          ...base.state.marineState,
          dissolvedOxygenMgL: 1.5,
          plasticLoad: 0.98,
          pH: 7.58,
          carbonateSaturation: 0.9,
        },
        migrationTimers: Object.fromEntries(
          ANIMAL_SPECIES.map((id) => [id, 999]),
        ) as Record<AnimalSpeciesId, number>,
        entities: [
          createAnimalEntity({
            id: 'deer-healthy',
            speciesId: 'deer',
            x: grassTile.x,
            z: grassTile.z,
            terrain: base.state.terrain,
            health: 1.0,
            hunger: 0.15,
          }),
          createAnimalEntity({
            id: 'deer-wounded',
            speciesId: 'deer',
            x: grassTile.x,
            z: grassTile.z,
            terrain: base.state.terrain,
            health: 0.6,
            hunger: 0.15,
          }),
          createAnimalEntity({
            id: 'fish-fed-hypoxic',
            speciesId: 'fish',
            x: pondTile.x,
            z: pondTile.z,
            terrain: base.state.terrain,
            health: 1.0,
            hunger: 0.12,
          }),
          createAnimalEntity({
            id: 'shark-fed-polluted',
            speciesId: 'shark',
            x: reefTile.x,
            z: reefTile.z,
            terrain: base.state.terrain,
            health: 1.0,
            hunger: 0.15,
          }),
        ],
      },
    };

    for (let i = 0; i < 40; i += 1) {
      const prevHealthById = new Map(
        session.state.entities.map((e) => [e.id, e.health]),
      );
      session = step(session);
      for (const entity of session.state.entities) {
        const tile =
          session.state.terrain.tiles[
            Math.floor(((entity.position.z + 24) / 48) * 32) * 32 +
              Math.floor(((entity.position.x + 24) / 48) * 32)
          ];
        if (tile?.biome !== 'lava' && entity.hunger < STARVATION_HUNGER_THRESHOLD) {
          expect(entity.health).toBeGreaterThanOrEqual(
            prevHealthById.get(entity.id)! - 1e-9,
          );
        }
      }
    }

    expect(
      session.state.entities.find((e) => e.id === 'deer-healthy')!.health,
    ).toBe(1.0);
    expect(
      session.state.entities.find((e) => e.id === 'fish-fed-hypoxic')!.health,
    ).toBe(1.0);
    expect(
      session.state.entities.find((e) => e.id === 'shark-fed-polluted')!.health,
    ).toBe(1.0);
    // Wounded well-fed deer slowly regenerates health!
    expect(
      session.state.entities.find((e) => e.id === 'deer-wounded')!.health,
    ).toBeGreaterThan(0.62);
  });

  it('decreases health strictly once hunger enters starvation (>= 0.85) and retires elders cleanly at lifeExpectancyDays', () => {
    const base = createSession(91);
    const barrenTerrain = {
      ...base.state.terrain,
      tiles: base.state.terrain.tiles.map((t) =>
        t.biome === 'lava'
          ? { ...t, biome: 'dirt' as const, grassBiomass: 0, treeDensity: 0 }
          : { ...t, grassBiomass: 0, treeDensity: 0 },
      ),
    };
    const dirtTile = barrenTerrain.tiles.find((t) => !t.biome.includes('water') && !t.biome.includes('ocean') && t.biome !== 'coral_reef' && t.biome !== 'kelp_forest' && t.biome !== 'coastal_shelf')!;

    // 1) Hungry but NOT starving (`hunger = 0.65 < 0.85`): health stays 1.0!
    let hungrySession: GameSession = {
      ...base,
      state: {
        ...base.state,
        terrain: barrenTerrain,
        floraStands: [],
        entities: [
          createAnimalEntity({
            id: 'fox-hungry',
            speciesId: 'fox',
            x: dirtTile.x,
            z: dirtTile.z,
            terrain: barrenTerrain,
            hunger: 0.65,
            health: 1.0,
          }),
        ],
      },
    };
    expect(classifySatietyBand(0.65)).toBe('Hungry');
    hungrySession = runSteps(hungrySession, 20);
    expect(hungrySession.state.entities[0]!.hunger).toBeLessThan(
      STARVATION_HUNGER_THRESHOLD,
    );
    expect(hungrySession.state.entities[0]!.health).toBe(1.0);

    // 2) Starving (`hunger = 0.92 >= 0.85`): health decreases steadily until death at health <= 0!
    let starvingSession: GameSession = {
      ...hungrySession,
      state: {
        ...hungrySession.state,
        migrationTimers: Object.fromEntries(
          ANIMAL_SPECIES.map((id) => [id, 999]),
        ) as Record<AnimalSpeciesId, number>,
        entities: [
          createAnimalEntity({
            id: 'fox-starving',
            speciesId: 'fox',
            x: dirtTile.x,
            z: dirtTile.z,
            terrain: barrenTerrain,
            hunger: 0.92,
            health: 1.0,
          }),
        ],
      },
    };
    expect(classifySatietyBand(0.92)).toBe('Starving');
    starvingSession = runSteps(starvingSession, 40);
    const starvingMid = starvingSession.state.entities[0]!;
    expect(starvingMid.health).toBeLessThan(1.0);
    expect(starvingMid.health).toBeGreaterThan(0);

    // 3) Natural old-age turnover: creature just shy of `lifeExpectancyDays` stays at `health === 1.0`
    //    until `ageDays` crosses `lifeExpectancyDays`, then turns over naturally!
    const lifeDays = 730;
    const almostEndDays = lifeDays - (2.5 * FIXED_DT) / SECONDS_PER_SIM_DAY;
    let elderSession: GameSession = {
      ...base,
      state: {
        ...base.state,
        migrationTimers: Object.fromEntries(
          ANIMAL_SPECIES.map((id) => [id, 999]),
        ) as Record<AnimalSpeciesId, number>,
        entities: [
          createAnimalEntity({
            id: 'rabbit-elder',
            speciesId: 'rabbit',
            x: dirtTile.x,
            z: dirtTile.z,
            terrain: base.state.terrain,
            hunger: 0.15,
            health: 1.0,
            ageDays: almostEndDays,
            lifeExpectancyDays: lifeDays,
          }),
        ],
      },
    };

    elderSession = step(elderSession);
    expect(elderSession.state.entities).toHaveLength(1);
    expect(elderSession.state.entities[0]!.health).toBe(1.0);

    elderSession = runSteps(elderSession, 3);
    expect(elderSession.state.entities).toHaveLength(0);

    // 4) Legacy save migration & offline catch-up backfill `ageDays`, `lifeExpectancyDays`, `satiety`,
    //    and preserve full health even under polluted catch-up!
    const legacyBlob = serializeSession(createSession(42));
    for (const rawE of legacyBlob.state.entities!) {
      delete (rawE as Partial<typeof rawE>).ageDays;
      delete (rawE as Partial<typeof rawE>).lifeExpectancyDays;
      delete (rawE as Partial<typeof rawE>).satiety;
    }
    const migrated = deserializeSession(legacyBlob);
    for (const e of migrated.state.entities) {
      expect(e.lifeExpectancyDays).toBeGreaterThan(300);
      expect(e.ageDays).toBeGreaterThan(0);
      expect(e.satiety).toBeCloseTo(1 - e.hunger, 6);
    }

    const paceSamples: CatchUpPaceSample[] = [];
    let catchUp!: ReturnType<typeof advanceSessionToWallClock>;
    for (let repeat = 0; repeat < CATCH_UP_PACE_REPEATS; repeat += 1) {
      catchUp = advanceSessionToWallClock(migrated, {
        lastSimulatedAtMs: 1_000_000,
        nowMs: 1_000_000 + 86_400 * 1000,
      });
      paceSamples.push({
        cpuDurationMs: catchUp.cpuDurationMs,
        integratedSubsteps: catchUp.integratedSubsteps,
      });
    }
    expect(catchUpPaceViolation(paceSamples, { medianCpuMs: 50 })).toBeNull();
    const sampleAfter = catchUp.session.state.entities[0]!;
    expect(sampleAfter.health).toBe(1);
    expect(sampleAfter.ageDays).toBeGreaterThan(0.5);
  });
});
