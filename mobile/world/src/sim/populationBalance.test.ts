import { describe, expect, it } from 'vitest';

import { herdAboveRefuge } from '../__tests__/helpers/preyHerd';
import {
  ANIMAL_SPECIES,
  classifySatietyBand,
  createAnimalEntity,
  createSession,
  FIXED_DT,
  preyRefugeCount,
  speciesCarryingCapacity,
  STARVATION_HUNGER_THRESHOLD,
  step,
  SUBSISTENCE_HUNGER,
  sustainableHeadCount,
  type AnimalEntity,
  type AnimalSpeciesId,
  type GameSession,
} from './index';

const NO_MIGRATION = Object.fromEntries(ANIMAL_SPECIES.map((id) => [id, 999])) as Record<
  AnimalSpeciesId,
  number
>;

function withAnimals(
  base: GameSession,
  entities: AnimalEntity[],
  migrationTimers: Partial<Record<AnimalSpeciesId, number>> = NO_MIGRATION,
): GameSession {
  return { ...base, state: { ...base.state, entities, migrationTimers } };
}

function fed(session: GameSession, speciesId: AnimalSpeciesId): number {
  const { state } = session;
  return sustainableHeadCount(
    speciesCarryingCapacity(
      speciesId,
      state.landCover,
      session.effectiveAttributes,
      state.pondState,
      state.marineState,
      state.floraStands,
      state.terrain,
    ),
  );
}

function landTile(session: GameSession) {
  return session.state.terrain.tiles.find((t) => t.biome === 'grass' && t.elevation > 0.3)!;
}

function count(session: GameSession, speciesId: AnimalSpeciesId): number {
  return session.state.entities.filter((e) => e.speciesId === speciesId).length;
}

describe('what a habitat feeds', () => {
  it('rounds carrying capacity to a head-count, and keeps a refuge of four fifths of it', () => {
    expect([0.2, 0.44, 0.5, 2.4, 2.5, 7.6, 60, Number.NaN].map(sustainableHeadCount)).toEqual([
      0, 0, 1, 2, 3, 8, 40, 0,
    ]);
    // Never fewer than two, so the last pair of a prey species is always left alone.
    expect([0, 1.9, 3.2, 5, 7.6, 15, 60].map(preyRefugeCount)).toEqual([2, 2, 2, 4, 6, 12, 32]);
  });

  it('keeps a predator with nothing to hunt lean but alive while its species is within what the habitat feeds', () => {
    const base = createSession(20261128);
    expect(fed(base, 'wolf')).toBeGreaterThanOrEqual(2);
    const tile = landTile(base);
    let session = withAnimals(base, [
      createAnimalEntity({ id: 'wolf-alone', speciesId: 'wolf', x: tile.x, z: tile.z, terrain: base.state.terrain, hunger: 0.3 }),
    ]);

    let highest = 0;
    // Three minutes. On the old rules a wolf that caught nothing was dead in about two.
    for (let i = 0; i < 180 / FIXED_DT; i += 1) {
      session = step(session);
      highest = Math.max(highest, session.state.entities[0]?.hunger ?? 1);
    }
    const wolf = session.state.entities.find((e) => e.id === 'wolf-alone')!;
    expect(wolf).toBeDefined();
    expect(wolf.health).toBe(1);
    expect(wolf.hunger).toBeCloseTo(SUBSISTENCE_HUNGER, 6);
    expect(highest).toBeLessThan(STARVATION_HUNGER_THRESHOLD);
    // Still hungry enough to hunt the moment prey is there.
    expect(classifySatietyBand(wolf.hunger)).toBe('Hungry');
  });

  it('starves exactly the animals a habitat cannot feed, and never touches the health of the rest', () => {
    const base = createSession(20261128);
    const room = fed(base, 'fox');
    const tile = landTile(base);
    const foxes = Array.from({ length: room + 4 }, (_, i) =>
      createAnimalEntity({
        id: `fox-${i}`,
        speciesId: 'fox',
        x: tile.x + (i % 3) * 1.5,
        z: tile.z + Math.floor(i / 3) * 1.5,
        terrain: base.state.terrain,
        // Different appetites, so the order they lose in is clear.
        hunger: 0.3 + i * 0.03,
        sex: i % 2 === 0 ? 'female' : 'male',
      }),
    );
    let session = withAnimals(base, foxes);
    const lowestHealth = new Map(foxes.map((f) => [f.id, 1]));
    const sizes: number[] = [];
    const died: string[] = [];

    for (let i = 1; i <= 360 / FIXED_DT; i += 1) {
      const before = session.state.entities.map((e) => e.id);
      session = step(session);
      const alive = new Set(session.state.entities.map((e) => e.id));
      died.push(...before.filter((id) => !alive.has(id)));
      for (const e of session.state.entities) {
        lowestHealth.set(e.id, Math.min(lowestHealth.get(e.id) ?? 1, e.health));
      }
      if (i % (30 / FIXED_DT) === 0) sizes.push(count(session, 'fox'));
    }

    expect(count(session, 'fox')).toBe(room);
    // Shed in waves, not all at once: half of the excess, then half of what is left.
    expect(sizes[0]).toBe(room + 4);
    expect(sizes).toContain(room + 2);
    expect(sizes).toContain(room + 1);
    // The two hungriest went first. The survivors were never short of food.
    expect(died.slice(0, 2).sort()).toEqual([`fox-${room + 2}`, `fox-${room + 3}`]);
    for (const e of session.state.entities) expect(lowestHealth.get(e.id), e.id).toBe(1);
  });

  it('leaves prey alone at or below their refuge count, even in contact with a hungry predator', () => {
    const base = createSession(31);
    const tile = landTile(base);
    const wolf = createAnimalEntity({ id: 'wolf', speciesId: 'wolf', x: tile.x, z: tile.z, terrain: base.state.terrain, hunger: 0.8 });
    const rabbit = createAnimalEntity({ id: 'rabbit', speciesId: 'rabbit', x: tile.x + 0.3, z: tile.z, terrain: base.state.terrain, hunger: 0.2 });
    const herd = herdAboveRefuge(base, 'rabbit', tile);

    // One short of huntable: the scene rabbit plus all but one of the herd.
    let scarce = withAnimals(base, [wolf, rabbit, ...herd.slice(1)]);
    for (let i = 0; i < 40; i += 1) scarce = step(scarce);
    expect(scarce.state.entities.find((e) => e.id === 'rabbit')?.health).toBe(1);
    expect(count(scarce, 'rabbit')).toBe(herd.length);
    expect(scarce.state.entities.find((e) => e.id === 'wolf')!.hunger).toBeGreaterThan(0.55);

    // One more rabbit in the patch and the same wolf takes the one beside it.
    const common = step(withAnimals(base, [wolf, rabbit, ...herd]));
    expect(common.state.entities.find((e) => e.id === 'rabbit')).toBeUndefined();
    // It eats the kill where it fell, and is fed as it eats.
    const feeding = common.state.entities.find((e) => e.id === 'wolf')!;
    expect(feeding.state).toBe('eat');
    expect(feeding.mealRemaining).toBeGreaterThan(0.7);
    let fedSession = common;
    for (let i = 0; i < 13 / FIXED_DT; i += 1) fedSession = step(fedSession);
    expect(fedSession.state.entities.find((e) => e.id === 'wolf')!.hunger).toBeLessThan(0.2);
  });
});

describe('recolonisation from beyond the patch', () => {
  it('brings each species the habitat feeds back to a breeding pair, one migrant at a time', () => {
    const base = createSession(20261128);
    // An emptied world, with the countdowns older builds saved stuck at their floor.
    let session = withAnimals(
      base,
      [],
      Object.fromEntries(ANIMAL_SPECIES.map((id) => [id, 0.25])),
    );
    let mostInOneStep = 0;
    for (let i = 0; i < 90 / FIXED_DT; i += 1) {
      const before = session.state.entities.length;
      session = step(session);
      // Predation and births are possible later on, so only count clear arrivals.
      mostInOneStep = Math.max(mostInOneStep, session.state.entities.length - before);
    }
    expect(mostInOneStep).toBe(1);

    let pairs = 0;
    for (const id of ANIMAL_SPECIES) {
      const cohort = session.state.entities.filter((e) => e.speciesId === id);
      // The pond turns over during the run, so judge each species by the least it was fed.
      const room = Math.min(fed(base, id), fed(session, id));
      if (Math.max(fed(base, id), fed(session, id)) === 0) expect(cohort, id).toHaveLength(0);
      if (room === 0) continue;
      expect(cohort.length, id).toBeGreaterThanOrEqual(Math.min(2, room));
      if (room < 2) continue;
      pairs += 1;
      expect(new Set(cohort.map((e) => e.sex)).size, id).toBe(2);
    }
    expect(pairs).toBeGreaterThanOrEqual(20);
  });

  it('sends the missing sex to a species that cannot breed, and no one to a species that can', () => {
    const base = createSession(20261128);
    const tile = landTile(base);
    const rabbit = (i: number, sex: 'male' | 'female') =>
      createAnimalEntity({
        id: `rabbit-${sex}-${i}`,
        speciesId: 'rabbit',
        x: tile.x + i,
        z: tile.z,
        terrain: base.state.terrain,
        hunger: 0.2,
        sex,
        // Keep them from breeding during the test, so every newcomer is a migrant.
        mateCooldownTimer: 999,
      });
    const onlyRabbits = Object.fromEntries(
      ANIMAL_SPECIES.map((id) => [id, id === 'rabbit' ? 0 : 999]),
    );
    expect(fed(base, 'rabbit')).toBeGreaterThan(4);

    let males = withAnimals(base, [0, 1, 2, 3].map((i) => rabbit(i, 'male')), onlyRabbits);
    for (let i = 0; i < 60 / FIXED_DT; i += 1) males = step(males);
    const arrived = males.state.entities.filter((e) => !e.id.startsWith('rabbit-male-'));
    expect(arrived).toHaveLength(1);
    expect(arrived[0]!.sex).toBe('female');

    let mixed = withAnimals(base, [rabbit(0, 'male'), rabbit(1, 'female'), rabbit(2, 'male')], onlyRabbits);
    for (let i = 0; i < 60 / FIXED_DT; i += 1) mixed = step(mixed);
    expect(count(mixed, 'rabbit')).toBe(3);
  });
});
