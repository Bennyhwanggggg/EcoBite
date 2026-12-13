import { beforeEach, describe, expect, it } from 'vitest';

import { herdAboveRefuge } from '../__tests__/helpers/preyHerd';
import { reopenedWorldSave } from '../__tests__/helpers/reopenedWorldSave';
import { FOOD_PLANT_SPECIES, FRUIT_REGROW_TAU_SEC, MAX_FLORA_STANDS, stepFloraState } from './flora';
import { FLORA_SPECIES_SPECS } from './floraProfiles';
import { describeCreatureBehaviorLabel } from './lifeHistory';
import { getSpeciesLocomotionProfile, metersPerSecToSimSpeed, wrapAngleSigned } from './locomotion';
import {
  advanceSessionToWallClock,
  ageSpeedFactor,
  ANIMAL_SPECIES,
  behaviourTelemetry,
  bestStandForage,
  conditionSpeedFactor,
  createAnimalEntity,
  createFloraStand,
  createSession,
  deserializeSession,
  evaluatePredationCollision,
  FIXED_DT,
  getTileByGrid,
  healthSpeedFactor,
  isSafeForSpecies,
  mealDurationSec,
  metersToSimUnits,
  MIN_CONDITION_SPEED_FACTOR,
  PERCEPTION_STRIDE,
  resetBehaviourTelemetry,
  SATED_HUNGER,
  satietySpeedFactor,
  serializeSession,
  SPECIES_BEHAVIOUR,
  SPECIES_DEFS,
  stageForaging,
  stageHunt,
  step,
  swardForage,
  validateBehaviourProfiles,
  wrapSimDelta,
  type AnimalEntity,
  type AnimalSpeciesId,
  type FloraSpeciesId,
  type GameSession,
  type TerrainTile,
} from './index';

const STEPS_PER_SEC = Math.round(1 / FIXED_DT);

/** A grass tile with nothing but walkable ground for five tiles around: no water, lava or peaks to turn a chase. */
function openGround(session: GameSession): TerrainTile {
  const { terrain } = session.state;
  for (const margin of [5, 4, 3]) {
    const tile = terrain.tiles.find((t) => {
      if (t.biome !== 'grass' && t.biome !== 'flower_meadow') return false;
      for (let dy = -margin; dy <= margin; dy += 1) {
        for (let dx = -margin; dx <= margin; dx += 1) {
          const other = getTileByGrid(terrain, t.gx + dx, t.gy + dy)!;
          if (!isSafeForSpecies('deer', 'terrestrial', other, terrain) || other.biome === 'mountain') {
            return false;
          }
        }
      }
      return true;
    });
    if (tile) return tile;
  }
  throw new Error('no open ground');
}

/** The world with only these animals in it, and no migrants arriving. */
function withAnimals(session: GameSession, entities: AnimalEntity[]): GameSession {
  return {
    ...session,
    state: {
      ...session.state,
      entities,
      migrationTimers: Object.fromEntries(ANIMAL_SPECIES.map((id) => [id, 999])) as Record<
        AnimalSpeciesId,
        number
      >,
    },
  };
}

function animal(
  session: GameSession,
  id: string,
  speciesId: AnimalSpeciesId,
  x: number,
  z: number,
  extra?: Partial<Parameters<typeof createAnimalEntity>[0]>,
): AnimalEntity {
  return createAnimalEntity({ id, speciesId, x, z, terrain: session.state.terrain, hunger: 0.2, ...extra });
}

function find(session: GameSession, id: string): AnimalEntity | undefined {
  return session.state.entities.find((e) => e.id === id);
}

function gap(session: GameSession, a: AnimalEntity, b: AnimalEntity): number {
  return Math.hypot(
    wrapSimDelta(a.position.x - b.position.x, session.state.terrain.patchSize),
    wrapSimDelta(a.position.z - b.position.z, session.state.terrain.patchSize),
  );
}

function simSpeed(e: AnimalEntity): number {
  return Math.hypot(e.velocity.vx, e.velocity.vz);
}

/** A fox and a rabbit `gapSim` apart on open ground, with enough other rabbits that this one may be hunted. */
function foxAndRabbit(
  gapSim: number,
  foxExtra?: Partial<Parameters<typeof createAnimalEntity>[0]>,
  rabbitExtra?: Partial<Parameters<typeof createAnimalEntity>[0]>,
): GameSession {
  const base = createSession(31);
  const tile = openGround(base);
  return withAnimals(base, [
    animal(base, 'fox', 'fox', tile.x - gapSim / 2, tile.z, { hunger: 0.8, heading: Math.PI / 2, ...foxExtra }),
    animal(base, 'rabbit', 'rabbit', tile.x + gapSim / 2, tile.z, { hunger: 0.15, ...rabbitExtra }),
    ...herdAboveRefuge(base, 'rabbit', tile),
  ]);
}

beforeEach(() => {
  resetBehaviourTelemetry();
});

describe('species behaviour data', () => {
  it('gives every species a complete profile', () => {
    expect(validateBehaviourProfiles()).toEqual([]);
    for (const id of ANIMAL_SPECIES) {
      const profile = SPECIES_BEHAVIOUR[id];
      expect(profile.id).toBe(id);
      if (profile.hunt) {
        expect(profile.hunt.satietyThreshold, id).toBeGreaterThan(0.3);
        expect(profile.hunt.satietyThreshold, id).toBeLessThan(0.8);
        // Within the home patch, which is about 400 m across.
        expect(profile.hunt.sensingRangeM, id).toBeLessThanOrEqual(125);
        expect(profile.hunt.maxChaseSec, id).toBeLessThanOrEqual(60);
        expect(profile.hunt.restAfterChaseSec, id).toBeGreaterThanOrEqual(5);
      }
      expect(profile.flee.safeRangeM, id).toBeGreaterThanOrEqual(profile.flee.alertRangeM);
      expect(profile.ageSpeed.juvenileSpeed, id).toBeLessThan(1);
      expect(profile.ageSpeed.elderSpeed, id).toBeLessThan(1);
    }
  });

  it('makes omnivores of the animals that are: a fox and a bear both hunt and eat fruit, a wolf only hunts', () => {
    expect(SPECIES_BEHAVIOUR.fox.hunt && SPECIES_BEHAVIOUR.fox.forage?.parts.fruit).toBeTruthy();
    expect(SPECIES_BEHAVIOUR.bear.hunt && SPECIES_BEHAVIOUR.bear.forage?.parts.fruit).toBeTruthy();
    expect(SPECIES_BEHAVIOUR.wolf.forage).toBeUndefined();
    expect(SPECIES_BEHAVIOUR.rabbit.hunt).toBeUndefined();
    expect(SPECIES_BEHAVIOUR.rabbit.forage?.parts.fruit).toBeUndefined();
  });
});

describe('speed from age, health and satiety', () => {
  it('slows the young and the old, the wounded and the starving, and never speeds an animal up', () => {
    // Age: a newborn is slowest, a grown animal in its prime is at full speed, and it slows again in old age.
    expect(ageSpeedFactor('wolf', 0, 0)).toBeCloseTo(0.62, 5);
    expect(ageSpeedFactor('wolf', 0.5, 0.05)).toBeCloseTo(0.81, 5);
    expect(ageSpeedFactor('wolf', 1, 0.4)).toBe(1);
    expect(ageSpeedFactor('wolf', 1, 0.7)).toBe(1);
    expect(ageSpeedFactor('wolf', 1, 0.85)).toBeCloseTo(0.875, 5);
    expect(ageSpeedFactor('wolf', 1, 1)).toBeCloseTo(0.75, 5);
    expect(ageSpeedFactor('wolf', 1, 3)).toBeCloseTo(0.75, 5);

    expect(healthSpeedFactor(1)).toBe(1);
    expect(healthSpeedFactor(0.5)).toBeCloseTo(0.75, 5);
    expect(healthSpeedFactor(0)).toBeCloseTo(0.5, 5);

    // Lean and hungry is full speed. Gorged is a little slower, starving a lot.
    expect(satietySpeedFactor(0.3)).toBe(1);
    expect(satietySpeedFactor(0.6)).toBe(1);
    expect(satietySpeedFactor(0)).toBeCloseTo(0.94, 5);
    expect(satietySpeedFactor(0.8)).toBeCloseTo(0.86, 5);
    expect(satietySpeedFactor(1)).toBeCloseTo(0.72, 5);
  });

  it('keeps every combination within the bounds, for every species', () => {
    let seed = 12345;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (const id of ANIMAL_SPECIES) {
      for (let i = 0; i < 200; i += 1) {
        const factor = conditionSpeedFactor(id, {
          growth: rand() * 1.5,
          ageDays: rand() * 30000,
          lifeExpectancyDays: 100 + rand() * 20000,
          health: rand(),
          hunger: rand(),
        });
        expect(factor).toBeGreaterThanOrEqual(MIN_CONDITION_SPEED_FACTOR);
        expect(factor).toBeLessThanOrEqual(1);
      }
      expect(conditionSpeedFactor(id, { growth: 1, ageDays: 10, lifeExpectancyDays: 1000, health: 1, hunger: 0.3 })).toBe(1);
      expect(
        conditionSpeedFactor(id, { growth: Number.NaN, ageDays: Number.NaN, lifeExpectancyDays: 0, health: Number.NaN, hunger: Number.NaN }),
      ).toBeGreaterThanOrEqual(MIN_CONDITION_SPEED_FACTOR);
    }
  });

  it('shows in the world: a prime fox outruns a young, an old, a wounded and a starving one, and none passes the species sprint', () => {
    const topSpeed = (extra: Partial<Parameters<typeof createAnimalEntity>[0]>): number => {
      let session = foxAndRabbit(2.2, extra);
      let top = 0;
      for (let i = 0; i < 4 * STEPS_PER_SEC; i += 1) {
        session = step(session);
        const fox = find(session, 'fox');
        if (!fox || fox.state !== 'hunt') break;
        top = Math.max(top, simSpeed(fox));
      }
      return top;
    };
    const lifeDays = 1460;
    // Hungry enough to hunt and still lean: hunger 0.5.
    const prime = topSpeed({ hunger: 0.5, ageDays: 500, lifeExpectancyDays: lifeDays });
    const young = topSpeed({ hunger: 0.5, age: SPECIES_DEFS.fox.maturityAge * 0.3, ageDays: 60, lifeExpectancyDays: lifeDays });
    const old = topSpeed({ hunger: 0.5, ageDays: lifeDays * 0.97, lifeExpectancyDays: lifeDays });
    const wounded = topSpeed({ hunger: 0.5, ageDays: 500, lifeExpectancyDays: lifeDays, health: 0.5 });
    const starving = topSpeed({ ageDays: 500, lifeExpectancyDays: lifeDays, hunger: 0.97 });

    const sprint = metersPerSecToSimSpeed(getSpeciesLocomotionProfile('fox').speedsMps.burst);
    expect(prime).toBeGreaterThan(sprint * 0.7);
    // Individual variation is at most a fifth above the species figure.
    expect(prime).toBeLessThanOrEqual(sprint * 1.2 + 1e-9);
    expect(young).toBeLessThan(prime * 0.85);
    expect(old).toBeLessThan(prime * 0.85);
    expect(wounded).toBeLessThan(prime * 0.85);
    expect(starving).toBeLessThan(prime * 0.85);
    for (const slow of [young, old, wounded, starving]) expect(slow).toBeGreaterThan(sprint * 0.3);
  });
});

describe('hunting', () => {
  it('has a hungry fox notice a rabbit, walk in, then charge, while the rabbit notices and runs away', () => {
    let session = foxAndRabbit(4.2);
    const rabbitStart = find(session, 'rabbit')!;
    // Beyond where the rabbit notices a fox that is walking: 0.7 of its 30 m alert range.
    expect(gap(session, find(session, 'fox')!, rabbitStart)).toBeGreaterThan(metersToSimUnits(30) * 0.7);

    session = step(session);
    let fox = find(session, 'fox')!;
    expect(fox.state).toBe('hunt');
    expect(fox.activity).toBe('stalking');
    expect(fox.animState).toBe('walk');
    expect(fox.targetEntityId).toBe('rabbit');
    expect(find(session, 'rabbit')!.state).not.toBe('flee');

    const seen = new Set<string>();
    let fledFrom: string | null | undefined;
    let closest = Infinity;
    for (let i = 0; i < 12 * STEPS_PER_SEC; i += 1) {
      session = step(session);
      fox = find(session, 'fox')!;
      const rabbit = find(session, 'rabbit');
      if (!rabbit) break;
      seen.add(fox.activity ?? '');
      if (rabbit.state === 'flee') fledFrom = rabbit.threatId;
      closest = Math.min(closest, gap(session, fox, rabbit));
      if (rabbit.state === 'flee' && fox.state === 'hunt') {
        // Running away: the rabbit's velocity points away from the fox.
        const awayX = wrapSimDelta(rabbit.position.x - fox.position.x, session.state.terrain.patchSize);
        const awayZ = wrapSimDelta(rabbit.position.z - fox.position.z, session.state.terrain.patchSize);
        if (simSpeed(rabbit) > 0.05) {
          expect(rabbit.velocity.vx * awayX + rabbit.velocity.vz * awayZ).toBeGreaterThan(0);
        }
        expect(rabbit.activity).toBe('fleeing');
      }
    }
    expect(seen.has('stalking')).toBe(true);
    expect(seen.has('chasing')).toBe(true);
    expect(fledFrom).toBe('fox');
    expect(closest).toBeLessThan(4.2);
    expect(behaviourTelemetry.chasesStarted).toBeGreaterThanOrEqual(1);
  });

  it('kills only on contact, then eats the kill where it fell for a time that fits its size', () => {
    // A young rabbit close by: the fox will catch it.
    let session = foxAndRabbit(1.2, undefined, { age: SPECIES_DEFS.rabbit.maturityAge * 0.2 });
    let killedAt = -1;
    for (let i = 0; i < 20 * STEPS_PER_SEC; i += 1) {
      const before = session;
      session = step(session);
      const was = find(before, 'rabbit')!;
      const is = find(session, 'rabbit');
      const touching = evaluatePredationCollision(find(before, 'fox')!, was, before.state.terrain).colliding;
      if (!is) {
        // Gone this step: the fox was touching it when the step began.
        expect(touching).toBe(true);
        killedAt = i;
        break;
      }
      // Still alive: unharmed unless touched.
      if (!touching) expect(is.health).toBe(was.health);
    }
    expect(killedAt).toBeGreaterThan(0);
    expect(behaviourTelemetry.kills).toBe(1);

    const mealSec = mealDurationSec('fox', 'rabbit');
    expect(mealSec).toBeGreaterThanOrEqual(5);
    expect(mealSec).toBeLessThanOrEqual(12);
    let fox = find(session, 'fox')!;
    expect(fox.state).toBe('eat');
    expect(fox.activity).toBe('feeding');
    expect(session.state.carcasses).toHaveLength(1);
    const carcass = session.state.carcasses![0]!;
    expect(carcass.speciesId).toBe('rabbit');
    // The fox is at the carcass, not somewhere else.
    expect(Math.hypot(carcass.x - fox.position.x, carcass.z - fox.position.z)).toBeLessThan(1);
    const hungerAtKill = fox.hunger;

    // Half way through the meal it is half fed and still eating.
    for (let i = 0; i < (mealSec / 2) * STEPS_PER_SEC; i += 1) session = step(session);
    fox = find(session, 'fox')!;
    expect(fox.state).toBe('eat');
    expect(simSpeed(fox)).toBe(0);
    expect(fox.hunger).toBeLessThan(hungerAtKill - 0.25);
    expect(fox.hunger).toBeGreaterThan(hungerAtKill - 0.5);
    expect(session.state.carcasses).toHaveLength(1);

    for (let i = 0; i < (mealSec / 2 + 2) * STEPS_PER_SEC; i += 1) session = step(session);
    fox = find(session, 'fox')!;
    expect(fox.hunger).toBeLessThan(0.2);
    expect(fox.mealRemaining ?? 0).toBe(0);
    expect(session.state.carcasses).toEqual([]);
    // Fed, it leaves the other rabbits alone.
    expect(fox.state).not.toBe('hunt');
  });

  it('ignores prey while fed, even prey it is touching', () => {
    let session = foxAndRabbit(0.3, { hunger: 0.2 });
    expect(evaluatePredationCollision(find(session, 'fox')!, find(session, 'rabbit')!, session.state.terrain).colliding).toBe(true);
    for (let i = 0; i < 6 * STEPS_PER_SEC; i += 1) {
      session = step(session);
      const fox = find(session, 'fox')!;
      expect(fox.state).not.toBe('hunt');
      expect(fox.targetEntityId).not.toBe('rabbit');
    }
    expect(find(session, 'rabbit')!.health).toBe(1);
    expect(behaviourTelemetry.chasesStarted).toBe(0);
    expect(behaviourTelemetry.kills).toBe(0);
    expect(session.state.carcasses ?? []).toEqual([]);
  });

  it('gives up a chase it is losing, rests, and only then hunts again', () => {
    // An old wolf after a healthy deer in its prime: it cannot catch it.
    const base = createSession(31);
    const tile = openGround(base);
    const lifeDays = 2555;
    let session = withAnimals(base, [
      animal(base, 'wolf', 'wolf', tile.x - 2, tile.z, { hunger: 0.8, ageDays: lifeDays * 0.99, lifeExpectancyDays: lifeDays }),
      animal(base, 'deer', 'deer', tile.x + 2, tile.z, { hunger: 0.15, ageDays: 900, lifeExpectancyDays: 2373 }),
      ...herdAboveRefuge(base, 'deer', tile),
    ]);
    const maxChase = SPECIES_BEHAVIOUR.wolf.hunt!.maxChaseSec;
    const rest = SPECIES_BEHAVIOUR.wolf.hunt!.restAfterChaseSec;

    let longestChase = 0;
    let gaveUpAt = -1;
    let energyAtStart = -1;
    let lowestEnergy = 1;
    for (let i = 0; i < 80 * STEPS_PER_SEC; i += 1) {
      session = step(session);
      const wolf = find(session, 'wolf')!;
      longestChase = Math.max(longestChase, wolf.chaseTimer ?? 0);
      if (wolf.state === 'hunt') {
        if (energyAtStart < 0) energyAtStart = wolf.energy;
        lowestEnergy = Math.min(lowestEnergy, wolf.energy);
      }
      if (gaveUpAt < 0 && (wolf.huntRestTimer ?? 0) > 0) {
        gaveUpAt = i;
        expect(wolf.state).not.toBe('hunt');
        expect(wolf.huntRestTimer).toBeCloseTo(rest, 5);
      }
      // While it rests it does not hunt, however hungry.
      if ((wolf.huntRestTimer ?? 0) > 0) expect(wolf.state).not.toBe('hunt');
    }
    expect(gaveUpAt).toBeGreaterThan(0);
    expect(longestChase).toBeLessThanOrEqual(maxChase + FIXED_DT);
    // The sprint cost it its wind.
    expect(lowestEnergy).toBeLessThan(energyAtStart - 0.3);
    expect(find(session, 'deer')!.health).toBe(1);
    expect(
      behaviourTelemetry.gaveUpTired + behaviourTelemetry.timedOut + behaviourTelemetry.lostPrey,
    ).toBeGreaterThanOrEqual(1);
    expect(behaviourTelemetry.kills).toBe(0);
    // It tried again after resting.
    expect(behaviourTelemetry.chasesStarted).toBeGreaterThanOrEqual(2);
  });

  it('loses a bird that takes to the air, and a frog that reaches the water', () => {
    const base = createSession(31);
    const tile = openGround(base);
    let session = withAnimals(base, [
      animal(base, 'fox', 'fox', tile.x - 1.2, tile.z, { hunger: 0.8 }),
      animal(base, 'bird', 'bird', tile.x + 1.2, tile.z, { state: 'idle', hunger: 0.05 }),
      ...herdAboveRefuge(base, 'bird', tile),
    ]);
    session = step(session);
    expect(find(session, 'fox')!.targetEntityId).toBe('bird');
    for (let i = 0; i < 6 * STEPS_PER_SEC; i += 1) session = step(session);
    const bird = find(session, 'bird')!;
    expect(bird.health).toBe(1);
    expect(find(session, 'fox')!.targetEntityId).not.toBe('bird');
    expect(behaviourTelemetry.lostPrey).toBeGreaterThanOrEqual(1);
    expect(behaviourTelemetry.kills).toBe(0);
  });

  it('turns no faster in a chase than the species can', () => {
    let session = foxAndRabbit(2.4, undefined, { heading: 2.4 });
    for (let i = 0; i < 10 * STEPS_PER_SEC; i += 1) {
      const before = session;
      session = step(session);
      for (const id of ['fox', 'rabbit']) {
        const was = find(before, id);
        const is = find(session, id);
        if (!was || !is) continue;
        if (is.state !== 'hunt' && is.state !== 'flee') continue;
        const maxTurn = getSpeciesLocomotionProfile(is.speciesId).turning.maxTurnRateRadPerSec;
        const turned = Math.abs(wrapAngleSigned(is.heading - was.heading));
        expect(turned, `${id} at step ${i}`).toBeLessThanOrEqual(maxTurn * FIXED_DT + 1e-6);
      }
    }
  });

  it('spreads looking around over the stride instead of asking every animal each step', () => {
    let session = createSession(20261128);
    for (let i = 0; i < 2 * STEPS_PER_SEC; i += 1) session = step(session);
    resetBehaviourTelemetry();
    const steps = 20 * STEPS_PER_SEC;
    let animals = 0;
    for (let i = 0; i < steps; i += 1) {
      session = step(session);
      animals += session.state.entities.length;
    }
    const scansPerAnimalStep = behaviourTelemetry.perceptionScans / animals;
    // One look in four steps, and a look is at most a few searches (predator, prey, plant, mate).
    expect(PERCEPTION_STRIDE).toBe(4);
    expect(scansPerAnimalStep).toBeLessThan(0.6);
    expect(scansPerAnimalStep).toBeGreaterThan(0.05);
  });
});

describe('foraging', () => {
  const stand = (session: GameSession, speciesId: FloraSpeciesId, tile: TerrainTile, fruiting: number, growth = 0.9) =>
    createFloraStand({ id: `test-${speciesId}`, speciesId, tile, growth, health: 0.95, flowering: 0.5, fruiting });

  it('reads each diet from the plant parts the animal really eats', () => {
    const base = createSession(31);
    const tile = openGround(base);
    const apple = stand(base, 'crab_apple', tile, 0.9);
    const bareApple = stand(base, 'crab_apple', tile, 0);
    const bramble = stand(base, 'bramble', tile, 0.9);
    const clover = stand(base, 'red_clover', tile, 0.3);
    const fescue = stand(base, 'red_fescue', tile, 0.3);
    const foxglove = stand(base, 'foxglove', tile, 0.3);
    const oak = stand(base, 'english_oak', tile, 0.9);
    const diet = (id: AnimalSpeciesId) => SPECIES_BEHAVIOUR[id].forage!;

    // A rabbit grazes grass and herbs. It cannot reach into a tree and does not eat fruit.
    expect(bestStandForage(diet('rabbit'), apple)).toBeNull();
    expect(bestStandForage(diet('rabbit'), clover)?.part).toBe('foliage');
    expect(bestStandForage(diet('rabbit'), fescue)?.part).toBe('grass');
    expect(swardForage(diet('rabbit'), { ...tile, grassBiomass: 0.8 })?.part).toBe('grass');
    // Foxglove leaves are poisonous: no grazer takes them.
    expect(FLORA_SPECIES_SPECS.foxglove.foodResources.toxicFoliage).toBe(true);
    expect(bestStandForage(diet('rabbit'), foxglove)?.part).not.toBe('foliage');
    expect(bestStandForage(diet('deer'), foxglove)?.part).not.toBe('foliage');

    // A fox eats fruit, and only while there is fruit on the plant. It never grazes.
    expect(bestStandForage(diet('fox'), bramble)?.part).toBe('fruit');
    expect(bestStandForage(diet('fox'), apple)?.part).toBe('fruit');
    expect(bestStandForage(diet('fox'), bareApple)?.part).not.toBe('fruit');
    expect(bestStandForage(diet('fox'), fescue)?.part).not.toBe('grass');
    expect(swardForage(diet('fox'), { ...tile, grassBiomass: 1 })).toBeNull();

    // A bear goes for fruit first, and for acorns on an oak. A deer browses leaves and takes fruit and acorns too.
    expect(bestStandForage(diet('bear'), apple)?.part).toBe('fruit');
    expect(bestStandForage(diet('bear'), oak)?.part).toBe('seeds');
    expect(bestStandForage(diet('deer'), bareApple)?.part).toBe('foliage');
    expect(['fruit', 'foliage']).toContain(bestStandForage(diet('deer'), apple)?.part);
    expect(bestStandForage(diet('bird'), bramble)?.part).toBe('fruit');
  });

  it('has a hungry deer walk to a fruiting plant and eat until it is fed, taking the fruit off it', () => {
    const staged = stageForaging(createSession(20261128), { animal: 'deer' })!;
    expect(staged).not.toBeNull();
    // Nothing hunts the deer while it eats, and the herd is no larger than the habitat feeds:
    // a new world starts with one deer too many, and the one crowded out finds no food.
    const spare = staged.session.state.entities.find(
      (e) => e.speciesId === 'deer' && e.id !== staged.animalId,
    )!;
    let session = withAnimals(
      staged.session,
      staged.session.state.entities.filter(
        (e) => SPECIES_DEFS[e.speciesId].preySpecies.length === 0 && e.id !== spare.id,
      ),
    );
    const plant = () => session.state.floraStands.find((s) => s.id === staged.standId)!;
    const deer = () => find(session, staged.animalId)!;
    const fruitAtStart = plant().fruiting;
    expect(fruitAtStart).toBeCloseTo(0.95, 5);
    const startGap = Math.hypot(deer().position.x - plant().x, deer().position.z - plant().z);
    expect(startGap).toBeGreaterThan(1.5);

    const seen = new Set<string>();
    let ateForSteps = 0;
    let walkedForSteps = 0;
    let fedAt = -1;
    for (let i = 0; i < 60 * STEPS_PER_SEC; i += 1) {
      session = step(session);
      const d = deer();
      seen.add(d.activity ?? '');
      if (d.state === 'forage') walkedForSteps += 1;
      if (d.state === 'eat' && d.forageStandId === staged.standId) {
        ateForSteps += 1;
        // Eating, it stands at the plant.
        expect(simSpeed(d)).toBe(0);
        expect(Math.hypot(d.position.x - plant().x, d.position.z - plant().z)).toBeLessThan(1.2);
      }
      if (d.hunger <= SATED_HUNGER) {
        fedAt = i;
        break;
      }
    }
    expect(seen.has('foraging')).toBe(true);
    expect(seen.has('eating') || seen.has('browsing')).toBe(true);
    expect(walkedForSteps).toBeGreaterThan(STEPS_PER_SEC);
    // A believable meal: several seconds at the plant, not a single bite.
    expect(ateForSteps).toBeGreaterThan(4 * STEPS_PER_SEC);
    expect(fedAt).toBeGreaterThan(0);
    expect(plant().fruiting).toBeLessThan(fruitAtStart - 0.25);
    expect(behaviourTelemetry.plantMeals).toBeGreaterThanOrEqual(1);
    expect(deer().health).toBe(1);
  });

  it('does not start a meal while fed, and grazes turf when it is a grazer', () => {
    const base = createSession(31);
    const tile = openGround(base);
    let fed = withAnimals(base, [animal(base, 'rabbit', 'rabbit', tile.x, tile.z, { hunger: 0.1 })]);
    for (let i = 0; i < 3 * STEPS_PER_SEC; i += 1) {
      fed = step(fed);
      expect(find(fed, 'rabbit')!.state).not.toBe('eat');
    }

    let hungry = withAnimals(base, [animal(base, 'rabbit', 'rabbit', tile.x, tile.z, { hunger: 0.6 })]);
    const grazed = new Set<string>();
    let lowest = 1;
    for (let i = 0; i < 40 * STEPS_PER_SEC; i += 1) {
      hungry = step(hungry);
      const rabbit = find(hungry, 'rabbit')!;
      if (rabbit.state === 'eat') grazed.add(rabbit.activity ?? '');
      lowest = Math.min(lowest, rabbit.hunger);
    }
    expect(grazed.has('grazing')).toBe(true);
    expect(lowest).toBeLessThanOrEqual(SATED_HUNGER + 0.02);
  });

  it('regrows a crop that has been eaten over about a minute, not at once', () => {
    const base = createSession(20261128);
    const tile = base.state.terrain.tiles.find((t) => t.biome === 'grass' && base.state.floraStands.some((s) => s.gridX === t.gx && s.gridY === t.gy))!;
    const eaten = createFloraStand({ id: 'eaten', speciesId: 'bramble', tile, growth: 0.9, health: 0.95, fruiting: 0 });
    const grow = (seconds: number, dt: number): number => {
      let stands = [eaten];
      let pond = base.state.pondState;
      let marine = base.state.marineState;
      for (let t = 0; t < seconds; t += dt) {
        const next = stepFloraState({
          terrain: base.state.terrain,
          floraStands: stands,
          pondState: pond,
          marineState: marine,
          attrs: base.effectiveAttributes,
          simTime: 0,
          dt,
          fishCount: 0,
          nextFloraSeq: 1000,
          rng: { value: 7 },
          // Autumn, when the crop is full.
          seasonPhaseOverride: 0.62,
        });
        stands = next.floraStands.filter((s) => s.id === 'eaten');
        pond = next.pondState;
        marine = next.marineState;
      }
      return stands[0]!.fruiting;
    };
    const afterFive = grow(5, FIXED_DT);
    const afterTau = grow(FRUIT_REGROW_TAU_SEC, FIXED_DT);
    const afterLong = grow(240, 0.5);
    expect(afterFive).toBeGreaterThan(0);
    expect(afterFive).toBeLessThan(afterLong * 0.2);
    expect(afterTau).toBeGreaterThan(afterLong * 0.55);
    expect(afterTau).toBeLessThan(afterLong * 0.75);
    expect(afterLong).toBeGreaterThan(0.5);
    // One long step lands where many short ones do, as the offline catch-up needs.
    expect(grow(FRUIT_REGROW_TAU_SEC, FRUIT_REGROW_TAU_SEC)).toBeCloseTo(afterTau, 1);
  });

  it('plants fruiting trees and bushes in a new world, and lets them into an older full one a few at a time', () => {
    const fresh = createSession(20261128);
    const count = (session: GameSession) =>
      session.state.floraStands.filter((s) => FOOD_PLANT_SPECIES.includes(s.speciesId)).length;
    expect(fresh.state.floraStands.some((s) => s.speciesId === 'crab_apple')).toBe(true);
    expect(fresh.state.floraStands.some((s) => s.speciesId === 'bramble')).toBe(true);

    // Benny's world was saved before these plants existed, with every place for a plant taken.
    let old = deserializeSession(reopenedWorldSave());
    expect(count(old)).toBe(0);
    const standsAtLoad = old.state.floraStands.length;
    const perTenSeconds: number[] = [];
    for (let second = 0; second < 120; second += 1) {
      const before = count(old);
      for (let i = 0; i < STEPS_PER_SEC; i += 1) old = step(old);
      if (second % 10 === 9) perTenSeconds.push(count(old));
      // Never more than one in a second, and each arrives as a sprout.
      expect(count(old) - before).toBeLessThanOrEqual(1);
      if (count(old) > before) {
        const newest = old.state.floraStands.filter((f) => FOOD_PLANT_SPECIES.includes(f.speciesId)).at(-1)!;
        expect(newest.growth).toBeLessThan(0.45);
      }
    }
    expect(count(old)).toBeGreaterThanOrEqual(3);
    expect(count(old)).toBeLessThanOrEqual(20);
    expect(perTenSeconds[0]).toBeLessThanOrEqual(2);
    expect(old.state.floraStands.length).toBeLessThanOrEqual(Math.max(standsAtLoad, MAX_FLORA_STANDS));
  });
});

describe('saves', () => {
  it('carries a chase and a kill through a save and a load', () => {
    let session = foxAndRabbit(1.2, undefined, { age: SPECIES_DEFS.rabbit.maturityAge * 0.2 });
    for (let i = 0; i < 6; i += 1) session = step(session);
    const chasing = find(session, 'fox')!;
    expect(chasing.state).toBe('hunt');

    let restored = deserializeSession(JSON.parse(JSON.stringify(serializeSession(session))));
    const restoredFox = find(restored, 'fox')!;
    expect(restoredFox.state).toBe('hunt');
    expect(restoredFox.activity).toBe(chasing.activity);
    expect(restoredFox.targetEntityId).toBe('rabbit');
    expect(restoredFox.chaseTimer).toBeCloseTo(chasing.chaseTimer!, 9);
    expect(find(restored, 'rabbit')!.threatId).toBe(find(session, 'rabbit')!.threatId);

    // Played on, the loaded world has the same hunt as the one that was never saved.
    for (let i = 0; i < 15 * STEPS_PER_SEC; i += 1) {
      session = step(session);
      restored = step(restored);
      if (session.state.carcasses?.length) break;
    }
    expect(find(restored, 'rabbit')).toBeUndefined();
    expect(restored.state.carcasses).toHaveLength(1);
    expect(find(restored, 'fox')!.hunger).toBeCloseTo(find(session, 'fox')!.hunger, 6);

    const withKill = deserializeSession(JSON.parse(JSON.stringify(serializeSession(restored))));
    expect(withKill.state.carcasses).toEqual(restored.state.carcasses);
    expect(find(withKill, 'fox')!.mealRemaining).toBeCloseTo(find(restored, 'fox')!.mealRemaining!, 9);
    expect(find(withKill, 'fox')!.activity).toBe('feeding');
  });

  it('loads a save made before animals chased and foraged, and plays on from it', () => {
    const session = createSession(20261128);
    const blob = JSON.parse(JSON.stringify(serializeSession(session)));
    delete blob.state.carcasses;
    for (const e of blob.state.entities) {
      for (const key of [
        'activity', 'threatId', 'fleeTimer', 'chaseTimer', 'chaseLastDist', 'huntRestTimer',
        'mealRemaining', 'forageStandId', 'forageTileIdx', 'forageTimer',
      ]) {
        delete e[key];
      }
    }
    let loaded = deserializeSession(blob);
    expect(loaded.state.entities).toHaveLength(session.state.entities.length);
    expect(loaded.state.carcasses).toEqual([]);
    for (const e of loaded.state.entities) {
      expect(e.activity).toBeUndefined();
      expect(e.forageTileIdx).toBe(-1);
      expect(e.huntRestTimer).toBe(0);
    }
    for (let i = 0; i < 5 * STEPS_PER_SEC; i += 1) loaded = step(loaded);
    for (const e of loaded.state.entities) {
      expect(e.activity, e.id).toBeDefined();
      expect(Number.isFinite(e.hunger) && Number.isFinite(e.position.x)).toBe(true);
    }

    // Hostile values are bounded, not trusted.
    const hostile = JSON.parse(JSON.stringify(serializeSession(session)));
    Object.assign(hostile.state.entities[0], {
      activity: 'teleporting', fleeTimer: 1e9, huntRestTimer: -5, mealRemaining: 99, forageTileIdx: 1e7, forageTimer: Number.NaN,
    });
    hostile.state.carcasses = [{ speciesId: 'dragon', x: 0, z: 0, ttl: 5 }, { speciesId: 'rabbit', x: 1, z: 1, ttl: 1e9 }, null];
    const safe = deserializeSession(hostile);
    const first = safe.state.entities[0]!;
    expect(first.activity).toBeUndefined();
    expect(first.fleeTimer).toBeLessThanOrEqual(10);
    expect(first.huntRestTimer).toBe(0);
    expect(first.mealRemaining).toBe(1);
    expect(first.forageTileIdx).toBe(-1);
    expect(first.forageTimer).toBe(0);
    expect(safe.state.carcasses).toHaveLength(1);
    expect(safe.state.carcasses![0]!.ttl).toBeLessThanOrEqual(20);
  });

  it('ends any chase or meal when the world is caught up after time away', () => {
    let session = foxAndRabbit(1.2, undefined, { age: SPECIES_DEFS.rabbit.maturityAge * 0.2 });
    for (let i = 0; i < 20 * STEPS_PER_SEC && !session.state.carcasses?.length; i += 1) session = step(session);
    expect(session.state.carcasses).toHaveLength(1);

    // A few seconds in the background: the fox has finished the kill and keeps the meal.
    const feeding = find(session, 'fox')!;
    expect(feeding.mealRemaining).toBeGreaterThan(0.6);
    const brief = advanceSessionToWallClock(
      { ...session, lastSimulatedAtMs: 1_000_000 },
      { lastSimulatedAtMs: 1_000_000, nowMs: 1_000_000 + 4000 },
    ).session;
    expect(brief.state.carcasses).toEqual([]);
    const fedFox = find(brief, 'fox')!;
    expect(fedFox.mealRemaining ?? 0).toBe(0);
    expect(fedFox.hunger).toBeLessThan(feeding.hunger - 0.5);

    const away = advanceSessionToWallClock(
      { ...session, lastSimulatedAtMs: 1_000_000 },
      { lastSimulatedAtMs: 1_000_000, nowMs: 1_000_000 + 3 * 3600 * 1000 },
    ).session;
    expect(away.state.carcasses).toEqual([]);
    for (const e of away.state.entities) {
      expect(e.state).not.toBe('hunt');
      expect(e.targetEntityId ?? null).toBeNull();
      expect(e.threatId ?? null).toBeNull();
      expect(e.mealRemaining ?? 0).toBe(0);
      expect(e.forageTileIdx ?? -1).toBe(-1);
    }
  });
});

describe('the inspect card', () => {
  it('says what the animal is doing in plain words', () => {
    const label = (activity: string, raw = 'wander') => describeCreatureBehaviorLabel('fox', raw, 0.4, 0.1, activity);
    expect(label('grazing', 'eat')).toBe('Grazing');
    expect(label('browsing', 'eat')).toBe('Browsing');
    expect(label('eating', 'eat')).toBe('Eating');
    expect(label('feeding', 'eat')).toBe('Eating');
    expect(label('drinking', 'eat')).toBe('Drinking');
    expect(label('stalking', 'hunt')).toBe('Hunting');
    expect(label('chasing', 'hunt')).toBe('Hunting');
    expect(label('pouncing', 'hunt')).toBe('Hunting');
    expect(label('fleeing', 'flee')).toBe('Fleeing');
    expect(label('resting', 'idle')).toBe('Resting');
    expect(label('foraging', 'forage')).toBe('Looking for food');
    expect(label('courting', 'mate')).toBe('Courting');
    expect(label('roaming')).toBe('Roaming');
    // Wildlife beyond the home patch reports only a movement state.
    expect(describeCreatureBehaviorLabel('rabbit', 'eat', 0.3, 0)).toBe('Grazing');
    expect(describeCreatureBehaviorLabel('wolf', 'eat', 0.3, 0)).toBe('Eating');
    expect(describeCreatureBehaviorLabel('deer', 'idle', 0.3, 0)).toBe('Resting');
  });

  it('stages a hunt from animals already in the world, without adding any', () => {
    const base = createSession(20261128);
    const staged = stageHunt(base)!;
    expect(staged).not.toBeNull();
    expect(staged.session.state.entities).toHaveLength(base.state.entities.length);
    let session = staged.session;
    session = step(session);
    expect(find(session, staged.predatorId)!.state).toBe('hunt');
    expect(find(session, staged.predatorId)!.targetEntityId).toBe(staged.preyId);

    // With frogs down to their refuge count there is no frog hunt to stage.
    const frogs = base.state.entities.filter((e) => e.speciesId === 'frog');
    const fewFrogs = withAnimals(
      base,
      base.state.entities.filter((e) => e.speciesId !== 'frog' || frogs.indexOf(e) < 2),
    );
    expect(stageHunt(base, { prey: 'frog' })).not.toBeNull();
    expect(stageHunt(fewFrogs, { prey: 'frog' })).toBeNull();

    const meal = stageForaging(base, { animal: 'bear' })!;
    expect(meal.session.state.entities).toHaveLength(base.state.entities.length);
    expect(meal.session.state.floraStands).toHaveLength(base.state.floraStands.length);
  });
});
