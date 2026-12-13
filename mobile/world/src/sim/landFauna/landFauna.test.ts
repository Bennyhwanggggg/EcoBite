import { afterEach, describe, expect, it } from 'vitest';

import {
  ANIMAL_SPECIES,
  computePredationBiteDamage,
  createSession,
  deserializeSession,
  describeCreatureBehaviorLabel,
  FLORA_SPECIES,
  formatCreatureLifespanSummary,
  FOUNDING_TERRESTRIAL_SPECIES,
  getTileAt,
  isHabitableForSpecies,
  LAND_FAUNA_HEAD_COUNT,
  LAND_FAUNA_SPECIES,
  PREDATORS_BY_PREY,
  serializeSession,
  SPECIES_BEHAVIOUR,
  SPECIES_DEFS,
  SPECIES_LIFE_HISTORY,
  SPECIES_LOCOMOTION_PROFILES,
  speciesCarryingCapacity,
  sustainableHeadCount,
  validateBehaviourProfiles,
  type AnimalSpeciesId,
  type GameSession,
  type LandFaunaId,
} from '..';
import { FIRST_ARRIVAL_DELAY_SEC, FIRST_ARRIVAL_SPACING_SEC } from '../serialize';

const SEEDS = [20261128, 7, 424242, 99, 4242, 31337];

function countOf(session: GameSession, id: AnimalSpeciesId): number {
  return session.state.entities.filter((e) => e.speciesId === id).length;
}

function fed(session: GameSession, id: AnimalSpeciesId): number {
  const { state } = session;
  return sustainableHeadCount(
    speciesCarryingCapacity(
      id,
      state.landCover,
      session.effectiveAttributes,
      state.pondState,
      state.marineState,
      state.floraStands,
      state.terrain,
    ),
  );
}

/** The session as an older build would have saved it: no newer land animal, and no timer for one. */
function savedBeforeTheNewcomers(session: GameSession): unknown {
  const newer = new Set<string>(LAND_FAUNA_SPECIES);
  const blob = serializeSession(session) as unknown as {
    state: { entities: { speciesId: string }[]; migrationTimers?: Record<string, number> };
  };
  blob.state.entities = blob.state.entities.filter((e) => !newer.has(e.speciesId));
  for (const id of LAND_FAUNA_SPECIES) delete blob.state.migrationTimers?.[id];
  return blob;
}

// A turn for the test runner after each test, so a slow machine still reports in.
afterEach(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

describe('the newer land animals are whole species', () => {
  it('adds thirteen land species after the first 23, each declared in every record', () => {
    expect(LAND_FAUNA_SPECIES).toHaveLength(13);
    expect(ANIMAL_SPECIES).toHaveLength(36);
    expect(ANIMAL_SPECIES.slice(23)).toEqual([...LAND_FAUNA_SPECIES]);
    expect(ANIMAL_SPECIES.slice(0, 5)).toEqual([...FOUNDING_TERRESTRIAL_SPECIES]);
    expect(validateBehaviourProfiles()).toEqual([]);

    for (const id of LAND_FAUNA_SPECIES) {
      const def = SPECIES_DEFS[id];
      const life = SPECIES_LIFE_HISTORY[id];
      const loco = SPECIES_LOCOMOTION_PROFILES[id];
      const behaviour = SPECIES_BEHAVIOUR[id];
      expect(def.id, id).toBe(id);
      expect(life.id, id).toBe(id);
      expect(loco.id, id).toBe(id);
      expect(behaviour.id, id).toBe(id);
      expect(def.domain, id).toBe('terrestrial');
      expect(loco.salinityRealm, id).toBe('inland');
    }
  });

  it('gives each a researched lifespan the inspect card can show', () => {
    for (const id of LAND_FAUNA_SPECIES) {
      const life = SPECIES_LIFE_HISTORY[id];
      const [shortest, longest] = life.wildLifespanRangeDays;
      expect(life.displayName.length, id).toBeGreaterThan(3);
      expect(life.scientificName, id).toMatch(/^[A-Z][a-z]+ [a-z]+$/);
      expect(life.typicalLifespanDays, id).toBeGreaterThanOrEqual(shortest);
      expect(life.typicalLifespanDays, id).toBeLessThanOrEqual(longest);
      expect(life.maturityAgeDays, id).toBeGreaterThan(0);
      expect(life.maturityAgeDays, id).toBeLessThan(life.typicalLifespanDays);
      expect(SPECIES_DEFS[id].maxAge, id).toBe(life.typicalLifespanDays * 86_400);
      expect(life.basalHungerRatePerSec, id).toBeGreaterThan(0.004);
      expect(life.basalHungerRatePerSec, id).toBeLessThan(0.014);
      expect(life.starvationWindowSec, id).toBeGreaterThanOrEqual(20);
      expect(life.bodyRadiusSim, id).toBeGreaterThan(0.1);
      expect(life.tapTouchRadiusPx, id).toBeGreaterThanOrEqual(32);
      expect(formatCreatureLifespanSummary(id, life.typicalLifespanDays / 2), id).toMatch(
        /^Age .+ · Typical ~\d+(\.\d)? (mo|yr)$/,
      );
    }
    // A mouse lives a year and a tortoise thirty.
    expect(formatCreatureLifespanSummary('mouse', 120)).toBe('Age 3.9 mo · Typical ~12 mo');
    expect(formatCreatureLifespanSummary('tortoise', 3650)).toBe('Age 10.0 yr · Typical ~30 yr');
    expect(describeCreatureBehaviorLabel('lynx', 'hunt', 0.5, 0.2, 'stalking')).toBe('Hunting');
    expect(describeCreatureBehaviorLabel('bison', 'eat', 0.3, 0, 'grazing')).toBe('Grazing');
    // Small warm bodies burn fastest, and the cold-blooded slowest.
    expect(SPECIES_LIFE_HISTORY.mouse.basalHungerRatePerSec).toBeGreaterThan(
      SPECIES_LIFE_HISTORY.bison.basalHungerRatePerSec,
    );
    expect(SPECIES_LIFE_HISTORY.adder.basalHungerRatePerSec).toBeLessThan(
      SPECIES_LIFE_HISTORY.stoat.basalHungerRatePerSec,
    );
  });

  it('keeps every speed, sprint and turn inside what the species can do', () => {
    for (const id of LAND_FAUNA_SPECIES) {
      const { speedsMps, stamina, turning, dutyCycle, animation, bodyLengthMeters, renderScale } =
        SPECIES_LOCOMOTION_PROFILES[id];
      expect(speedsMps.forage, id).toBeGreaterThan(0);
      expect(speedsMps.forage, id).toBeLessThan(speedsMps.cruise);
      expect(speedsMps.cruise, id).toBeLessThan(speedsMps.burst);
      // No land animal here outruns the deer, and none walks faster than a wolf trots.
      expect(speedsMps.burst, id).toBeLessThanOrEqual(SPECIES_LOCOMOTION_PROFILES.deer.speedsMps.burst);
      expect(speedsMps.cruise, id).toBeLessThanOrEqual(SPECIES_LOCOMOTION_PROFILES.wolf.speedsMps.cruise);
      expect(stamina.burstDurationSec, id).toBeGreaterThan(1);
      expect(stamina.recoveryDurationSec, id).toBeGreaterThan(stamina.burstDurationSec);
      expect(turning.maxTurnRateRadPerSec, id).toBeGreaterThan(0.5);
      expect(turning.maxTurnRateRadPerSec, id).toBeLessThanOrEqual(7);
      expect(turning.minTurnRadiusMeters, id).toBeLessThanOrEqual(bodyLengthMeters * 1.8);
      expect(dutyCycle.moveBoutSec, id).toBeGreaterThan(0);
      expect(dutyCycle.pauseBoutSec, id).toBeGreaterThan(0);
      expect(animation.walkStrideRu, id).toBeLessThan(animation.runStrideRu);
      expect(renderScale, id).toBeGreaterThan(0.7);
      expect(SPECIES_DEFS[id].speed, id).toBeCloseTo(speedsMps.cruise / 8.4, 6);
    }
    const sprint = (id: LandFaunaId) => SPECIES_LOCOMOTION_PROFILES[id].speedsMps.burst;
    const turn = (id: LandFaunaId) => SPECIES_LOCOMOTION_PROFILES[id].turning.maxTurnRateRadPerSec;
    // The order the research gives: tortoise and adder slowest, ibex and bison fastest.
    expect(sprint('tortoise')).toBeLessThan(sprint('adder'));
    expect(sprint('adder')).toBeLessThan(sprint('hedgehog'));
    expect(sprint('hedgehog')).toBeLessThan(sprint('mouse'));
    expect(sprint('stoat')).toBeLessThan(sprint('badger'));
    expect(sprint('lynx')).toBeLessThan(sprint('wolverine'));
    expect(sprint('wolverine')).toBeLessThanOrEqual(sprint('ibex'));
    // Heavy animals turn slowly and small ones on the spot.
    expect(turn('bison')).toBeLessThan(turn('boar'));
    expect(turn('boar')).toBeLessThan(turn('lynx'));
    expect(turn('lynx')).toBeLessThan(turn('squirrel'));
    expect(turn('squirrel')).toBeLessThan(turn('mouse'));
  });

  it('declares who eats what, both ways round', () => {
    for (const id of LAND_FAUNA_SPECIES) {
      const def = SPECIES_DEFS[id];
      const behaviour = SPECIES_BEHAVIOUR[id];
      expect(new Set(def.preySpecies).size, id).toBe(def.preySpecies.length);
      for (const prey of def.preySpecies) {
        expect(ANIMAL_SPECIES, `${id} eats ${prey}`).toContain(prey);
        expect(prey, id).not.toBe(id);
        expect(def.diet, `${id} eats ${prey}`).toContain(prey);
        expect(PREDATORS_BY_PREY[prey], `${id} eats ${prey}`).toContain(id);
        // Nothing here both hunts and is hunted by the same animal.
        expect(SPECIES_DEFS[prey].preySpecies, `${id} eats ${prey}`).not.toContain(id);
        const bite = computePredationBiteDamage(id, prey);
        expect(bite, `${id} bites ${prey}`).toBeGreaterThan(0);
        expect(bite, `${id} bites ${prey}`).toBeLessThanOrEqual(1);
      }
      for (const item of def.diet) {
        if (!def.preySpecies.includes(item as AnimalSpeciesId)) {
          expect(FLORA_SPECIES, `${id} eats ${item}`).toContain(item);
        }
      }
      expect(Boolean(behaviour.hunt), id).toBe(def.preySpecies.length > 0);
      expect(Boolean(behaviour.forage), id).toBe(def.eatFlora);
      if (behaviour.hunt) {
        expect(SPECIES_LIFE_HISTORY[id].attackRadiusSim, id).toBeGreaterThan(0);
        expect(behaviour.hunt.sensingRangeM, id).toBeLessThanOrEqual(120);
        expect(behaviour.hunt.maxChaseSec, id).toBeGreaterThan(0);
      } else {
        expect(SPECIES_LIFE_HISTORY[id].attackRadiusSim, id).toBe(0);
      }
      if (behaviour.forage) {
        expect(behaviour.forage.mode, id).toBe('plants');
        expect(behaviour.forage.layers.length, id).toBeGreaterThan(0);
        for (const weight of Object.values(behaviour.forage.parts)) {
          expect(weight, id).toBeGreaterThan(0);
          expect(weight, id).toBeLessThanOrEqual(1);
        }
      }
      expect(behaviour.flee.safeRangeM, id).toBeGreaterThanOrEqual(behaviour.flee.alertRangeM);
    }

    // The diets the research gives.
    expect(SPECIES_DEFS.lynx.preySpecies).toEqual(expect.arrayContaining(['rabbit', 'deer', 'marmot', 'squirrel']));
    expect(SPECIES_DEFS.stoat.preySpecies).toEqual(expect.arrayContaining(['mouse', 'rabbit']));
    expect(SPECIES_DEFS.adder.preySpecies).toEqual(['mouse', 'frog']);
    expect(SPECIES_DEFS.badger.preySpecies).toContain('hedgehog');
    expect(SPECIES_BEHAVIOUR.squirrel.forage!.parts.seeds).toBe(1);
    expect(SPECIES_BEHAVIOUR.squirrel.forage!.layers).toContain('canopy');
    expect(SPECIES_BEHAVIOUR.hedgehog.forage!.parts.invertebrates).toBe(1);
    expect(SPECIES_BEHAVIOUR.bison.forage!.parts.grass).toBe(1);
    expect(SPECIES_BEHAVIOUR.marmot.forage!.toleratesToxicFoliage).toBe(true);
    expect(SPECIES_BEHAVIOUR.boar.forage!.parts.roots).toBe(1);
    for (const id of ['mouse', 'squirrel', 'marmot', 'ibex', 'bison', 'tortoise', 'hedgehog'] as const) {
      expect(SPECIES_DEFS[id].preySpecies, id).toEqual([]);
    }
    // Nothing hunts a bison or a grown tortoise.
    expect(PREDATORS_BY_PREY.bison).toEqual([]);
    expect(PREDATORS_BY_PREY.tortoise).toEqual([]);
    // Large prey is wounded, not felled, by one bite.
    expect(computePredationBiteDamage('wolf', 'boar')).toBeLessThan(1);
    expect(computePredationBiteDamage('wolf', 'ibex')).toBeLessThan(1);
    expect(computePredationBiteDamage('lynx', 'deer')).toBeLessThan(1);
    expect(computePredationBiteDamage('wolverine', 'deer')).toBeLessThan(1);
    expect(computePredationBiteDamage('stoat', 'rabbit')).toBeLessThan(1);
    expect(computePredationBiteDamage('stoat', 'mouse')).toBe(1);
    // The first five gained prey and lost none.
    expect(SPECIES_DEFS.fox.preySpecies.slice(0, 3)).toEqual(['rabbit', 'frog', 'bird']);
    expect(SPECIES_DEFS.wolf.preySpecies.slice(0, 3)).toEqual(['rabbit', 'deer', 'fox']);
    expect(SPECIES_DEFS.bear.preySpecies.slice(0, 3)).toEqual(['fish', 'deer', 'rabbit']);
  });
});

describe('where the newer land animals live, and how many', () => {
  it('places every one on its home cover, on ground that carries animals', () => {
    for (const seed of SEEDS) {
      const session = createSession(seed);
      const { terrain } = session.state;
      for (const entity of session.state.entities) {
        if (!(LAND_FAUNA_SPECIES as readonly string[]).includes(entity.speciesId)) continue;
        const tile = getTileAt(terrain, entity.position.x, entity.position.z);
        const def = SPECIES_DEFS[entity.speciesId];
        const hasHome = terrain.tiles.some(
          (t) => def.homeBiomes!.includes(t.biome) && isHabitableForSpecies(entity.speciesId, 'terrestrial', t, terrain),
        );
        expect(isHabitableForSpecies(entity.speciesId, 'terrestrial', tile, terrain), `${seed} ${entity.id}`).toBe(true);
        expect(['lava', 'snow_peak'], `${seed} ${entity.id}`).not.toContain(tile.biome);
        if (hasHome) expect(def.homeBiomes, `${seed} ${entity.id} on ${tile.biome}`).toContain(tile.biome);
      }
    }
    expect(SPECIES_DEFS.squirrel.homeBiomes).toEqual(['forest']);
    expect(SPECIES_DEFS.ibex.homeBiomes).toEqual(['mountain']);
    expect(SPECIES_DEFS.marmot.homeBiomes).toEqual(['mountain']);
    expect(SPECIES_DEFS.tortoise.homeBiomes).toContain('dirt');
    expect(SPECIES_DEFS.adder.homeBiomes).toContain('dirt');
    // Every land cover an animal can be homed on has at least two of the newcomers.
    for (const biome of ['forest', 'grass', 'flower_meadow', 'dirt', 'mountain'] as const) {
      const homed = LAND_FAUNA_SPECIES.filter((id) => SPECIES_DEFS[id].homeBiomes!.includes(biome));
      expect(homed.length, biome).toBeGreaterThanOrEqual(2);
    }
  });

  it('starts a new world with the head-count in the data, a pair of each, on any seed, and feeds each at least that', () => {
    for (const seed of SEEDS) {
      const session = createSession(seed);
      for (const id of LAND_FAUNA_SPECIES) {
        expect(LAND_FAUNA_HEAD_COUNT[id], id).toBe(2);
        expect(countOf(session, id), `${seed} ${id}`).toBe(LAND_FAUNA_HEAD_COUNT[id]);
        // A new world is richer than one that has settled on the balanced plate, which is
        // what the head-count is set for, so its lushest seeds feed a third of a species.
        expect(fed(session, id), `${seed} ${id}`).toBeGreaterThanOrEqual(LAND_FAUNA_HEAD_COUNT[id]);
        expect(fed(session, id), `${seed} ${id}`).toBeLessThanOrEqual(LAND_FAUNA_HEAD_COUNT[id] + 1);
        const sexes = session.state.entities.filter((e) => e.speciesId === id).map((e) => e.sex);
        expect(new Set(sexes).size, `${seed} ${id}`).toBe(2);
      }
      // The first five are placed exactly as they were before the newcomers existed.
      expect(countOf(session, 'rabbit')).toBe(10);
      expect(countOf(session, 'deer')).toBe(6);
      expect(session.state.entities.length).toBe(101 + 26);
    }
  });

  it('feeds fewer of them on degraded land and more on recovering land', () => {
    const balanced = createSession(20261128);
    const heavy = createSession(20261128, {
      landIntensity: 0.92, waterDemand: 0.85, trophicPressure: 0.88, pollution: 0.78, recovery: 0.1, energy: 0.55,
    });
    const lush = createSession(20261128, {
      landIntensity: 0.12, waterDemand: 0.22, trophicPressure: 0.08, pollution: 0.06, recovery: 0.94, energy: 0.92,
    });
    const total = (session: GameSession) => LAND_FAUNA_SPECIES.reduce((sum, id) => sum + fed(session, id), 0);
    // A pair of each, and a third of the one or two this seed's new world feeds more of.
    expect(total(balanced)).toBeGreaterThanOrEqual(26);
    expect(total(balanced)).toBeLessThanOrEqual(29);
    expect(total(heavy)).toBeLessThan(total(balanced));
    expect(total(lush)).toBeGreaterThanOrEqual(total(balanced));
  });

  it('does not place or bring in a species whose head-count is zero', () => {
    const def = SPECIES_DEFS.mouse;
    const kept = { baseCapacity: def.baseCapacity, initialCount: def.initialCount };
    try {
      def.baseCapacity = 0;
      def.initialCount = 0;
      const session = createSession(20261128);
      expect(countOf(session, 'mouse')).toBe(0);
      expect(fed(session, 'mouse')).toBe(0);
      expect(countOf(session, 'squirrel')).toBe(2);
    } finally {
      Object.assign(def, kept);
    }
  });
});

describe('an older save and the newer land animals', () => {
  it('loads with every animal it held where it was, and none of the newcomers', () => {
    const before = createSession(20261128);
    const loaded = deserializeSession(savedBeforeTheNewcomers(before));
    const founders = before.state.entities.filter(
      (e) => !(LAND_FAUNA_SPECIES as readonly string[]).includes(e.speciesId),
    );
    expect(loaded.state.entities).toHaveLength(founders.length);
    for (const was of founders) {
      const is = loaded.state.entities.find((e) => e.id === was.id)!;
      expect(is.speciesId, was.id).toBe(was.speciesId);
      expect(is.position.x, was.id).toBeCloseTo(was.position.x, 9);
      expect(is.position.z, was.id).toBeCloseTo(was.position.z, 9);
      expect(is.health, was.id).toBe(was.health);
      expect(is.hunger, was.id).toBeCloseTo(was.hunger, 9);
      expect(is.ageDays, was.id).toBeCloseTo(was.ageDays, 9);
      expect(is.lifeExpectancyDays, was.id).toBe(was.lifeExpectancyDays);
      expect(is.sex, was.id).toBe(was.sex);
    }
    for (const id of LAND_FAUNA_SPECIES) expect(countOf(loaded, id), id).toBe(0);
    expect(loaded.worldSeed).toBe(before.worldSeed);
    expect(loaded.state.terrain.tiles.map((t) => t.biome)).toEqual(before.state.terrain.tiles.map((t) => t.biome));
  });

  it('gives each newcomer its turn to arrive, one species after another', () => {
    const loaded = deserializeSession(savedBeforeTheNewcomers(createSession(20261128)));
    LAND_FAUNA_SPECIES.forEach((id, turn) => {
      expect(loaded.state.migrationTimers[id], id).toBe(
        FIRST_ARRIVAL_DELAY_SEC + turn * FIRST_ARRIVAL_SPACING_SEC,
      );
    });
    // A save that already holds a species, or already counts down to it, is left alone.
    const current = createSession(20261128);
    const again = deserializeSession(serializeSession(current));
    for (const id of LAND_FAUNA_SPECIES) {
      expect(again.state.migrationTimers[id], id).toBe(current.state.migrationTimers[id]);
      expect(countOf(again, id), id).toBe(2);
    }
  });

  it('saves and restores the newcomers like any animal', () => {
    const session = createSession(424242);
    const restored = deserializeSession(JSON.parse(JSON.stringify(serializeSession(session))));
    for (const id of LAND_FAUNA_SPECIES) {
      const was = session.state.entities.filter((e) => e.speciesId === id);
      const is = restored.state.entities.filter((e) => e.speciesId === id);
      expect(is.map((e) => e.id), id).toEqual(was.map((e) => e.id));
      for (let i = 0; i < was.length; i += 1) {
        expect(is[i]!.domain, id).toBe('terrestrial');
        expect(is[i]!.ageDays, id).toBeCloseTo(was[i]!.ageDays, 6);
        expect(is[i]!.lifeExpectancyDays, id).toBeCloseTo(was[i]!.lifeExpectancyDays, 6);
        expect(is[i]!.health, id).toBe(was[i]!.health);
        expect(is[i]!.position.x, id).toBeCloseTo(was[i]!.position.x, 6);
        expect(is[i]!.lifeExpectancyDays, id).toBeGreaterThanOrEqual(SPECIES_LIFE_HISTORY[id].typicalLifespanDays * 0.85 - 0.1);
        expect(is[i]!.lifeExpectancyDays, id).toBeLessThanOrEqual(SPECIES_LIFE_HISTORY[id].typicalLifespanDays * 1.15 + 0.1);
      }
    }
  });
});
