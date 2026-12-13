import { afterEach, describe, expect, it, vi } from 'vitest';

import { herdAboveRefuge } from '../__tests__/helpers/preyHerd';
import {
  advanceSessionToWallClock,
  ANIMAL_SPECIES,
  breedingIntervalSec,
  catchUpHeadCount,
  classifySatietyBand,
  createAnimalEntity,
  createSession,
  deserializeSession,
  FIXED_DT,
  GROWTH_CAPACITY_MARGIN,
  growthHeadCount,
  preyRefugeCount,
  serializeSession,
  shelteredCount,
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

// These tests step the simulation flat out, about a minute in all on a slow runner. The
// test runner gives a file 60 s to report back, so each test hands it a turn when it ends.
afterEach(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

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

function capacity(session: GameSession, speciesId: AnimalSpeciesId): number {
  const { state } = session;
  return speciesCarryingCapacity(
    speciesId,
    state.landCover,
    session.effectiveAttributes,
    state.pondState,
    state.marineState,
    state.floraStands,
    state.terrain,
  );
}

const POOR_DIET = { landIntensity: 0.9, waterDemand: 0.4, trophicPressure: 0.9, pollution: 0.7, recovery: 0, energy: 0.5 };
const RICH_DIET = { landIntensity: 0, waterDemand: 0.4, trophicPressure: 0, pollution: 0, recovery: 1, energy: 0.5 };

/**
 * The same world with its diet set, between a poor one and a rich one, so that the habitat
 * feeds exactly `target` of a species. Plants and ground move the capacity as a world
 * plays, so a test that needs it held calls this before every step.
 */
function withCapacity(session: GameSession, speciesId: AnimalSpeciesId, target: number): GameSession {
  const at = (t: number): GameSession => {
    const diet = Object.fromEntries(
      Object.entries(POOR_DIET).map(([key, poor]) => [
        key,
        poor + (RICH_DIET[key as keyof typeof RICH_DIET] - poor) * t,
      ]),
    ) as GameSession['attributes'];
    return { ...session, attributes: diet, effectiveAttributes: diet };
  };
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i += 1) {
    const mid = (lo + hi) / 2;
    if (capacity(at(mid), speciesId) < target) lo = mid;
    else hi = mid;
  }
  const held = at((lo + hi) / 2);
  expect(capacity(held, speciesId), `${speciesId} capacity held`).toBeCloseTo(target, 3);
  return held;
}

/** Play with the capacity of one species held at `target`. */
function playAtCapacity(
  start: GameSession,
  speciesId: AnimalSpeciesId,
  target: number,
  seconds: number,
): GameSession {
  let session = start;
  for (let i = 0; i < seconds / FIXED_DT; i += 1) {
    session = step(withCapacity(session, speciesId, target));
  }
  return session;
}

/** The same turn for the runner inside a test that plays through minutes. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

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

  it('adds an animal only with a tenth of an animal of capacity to spare, and changes no other head-count', () => {
    expect(GROWTH_CAPACITY_MARGIN).toBe(0.1);
    // A capacity that sits on a rounding edge: what the habitat feeds moves with it, and
    // the head-count a species can be added to does not.
    expect([1.49, 1.51, 1.59].map(sustainableHeadCount)).toEqual([1, 2, 2]);
    expect([1.49, 1.51, 1.59, 1.61].map(growthHeadCount)).toEqual([1, 1, 1, 2]);
    expect([8.42, 8.5, 8.59, 8.61].map(growthHeadCount)).toEqual([8, 8, 8, 9]);
    expect([0.44, 0.59, 0.61, 60].map(growthHeadCount)).toEqual([0, 0, 1, 40]);
    for (let c = 0; c < 45; c += 0.01) {
      expect(growthHeadCount(c)).toBeLessThanOrEqual(sustainableHeadCount(c));
      expect(sustainableHeadCount(c) - growthHeadCount(c)).toBeLessThanOrEqual(1);
      // An animal added at this capacity is not starved by a capacity up to the margin lower.
      expect(growthHeadCount(c)).toBeLessThanOrEqual(sustainableHeadCount(c - GROWTH_CAPACITY_MARGIN + 1e-9));
    }
  });

  it('settles a species while away by the same two numbers: it loses the excess, and gains only with capacity to spare', () => {
    // The mouse on the edge: one animal at 1.51 gets no mate, so none starves at 1.49.
    expect(catchUpHeadCount(1, 1.51)).toBe(1);
    expect(catchUpHeadCount(1, 1.49)).toBe(1);
    expect(catchUpHeadCount(1, 1.61)).toBe(2);
    // The ninth bird: eight at 8.50 stay eight, and nine at 8.50 are all fed.
    expect(catchUpHeadCount(8, 8.5)).toBe(8);
    expect(catchUpHeadCount(9, 8.5)).toBe(9);
    expect(catchUpHeadCount(9, 8.42)).toBe(8);
    // An empty patch, and a herd beyond what the habitat feeds.
    expect([0.55, 0.61, 1.55, 1.61, 2.61, 7.61].map((c) => catchUpHeadCount(0, c))).toEqual([0, 1, 1, 2, 3, 8]);
    expect([0.2, 2.4, 2.55, 2.61].map((c) => catchUpHeadCount(9, c))).toEqual([0, 2, 3, 3]);

    for (let c = 0; c < 45; c += 0.01) {
      for (const count of [0, 1, 2, 3, 7, 40]) {
        const settled = catchUpHeadCount(count, c);
        expect(settled, `${count} at ${c}`).toBeLessThanOrEqual(Math.max(count, sustainableHeadCount(c)));
        // It gains exactly where play would add an animal, and loses exactly the excess.
        expect(settled > count, `${count} at ${c}`).toBe(count < growthHeadCount(c));
        expect(settled < count, `${count} at ${c}`).toBe(count > sustainableHeadCount(c));
        // Where it has settled it stays, however many steps the time away is cut into.
        expect(catchUpHeadCount(settled, c), `${count} at ${c}`).toBe(settled);
      }
    }
  });

  it('lets a pair breed only once the capacity is past the margin, and no further than it feeds', async () => {
    const base = createSession(20261128);
    const tile = landTile(base);
    // Five rabbits, fed and ready to mate, side by side, with no migrant due.
    const rabbits = [0, 1, 2, 3, 4].map((i) =>
      createAnimalEntity({
        id: `rabbit-${i}`,
        speciesId: 'rabbit',
        x: tile.x + (i % 3) * 0.4,
        z: tile.z + Math.floor(i / 3) * 0.4,
        terrain: base.state.terrain,
        hunger: 0.2,
        sex: i % 2 === 0 ? 'female' : 'male',
        reproductiveUrge: 1,
        mateCooldownTimer: 0,
      }),
    );
    const herd = withAnimals(base, rabbits);

    // At 5.55 the habitat feeds six, and a sixth born now would starve at 5.49. However long
    // the herd waits there, longer than its breeding interval, no sixth is born.
    const interval = breedingIntervalSec('rabbit');
    const onTheEdge = playAtCapacity(herd, 'rabbit', 5.55, interval + 20);
    expect(fed(withCapacity(onTheEdge, 'rabbit', 5.55), 'rabbit')).toBe(6);
    expect(count(onTheEdge, 'rabbit')).toBe(5);
    await breathe();

    // Past the margin there is room for a sixth. The place stands open for the breeding
    // interval first, then the sixth is born, and it is the last.
    const waiting = playAtCapacity(onTheEdge, 'rabbit', 5.65, interval - 2);
    expect(count(waiting, 'rabbit')).toBe(5);
    await breathe();
    const pastTheMargin = playAtCapacity(waiting, 'rabbit', 5.65, 40);
    expect(count(pastTheMargin, 'rabbit')).toBe(6);
    const born = pastTheMargin.state.entities.filter(
      (e) => e.speciesId === 'rabbit' && !rabbits.some((r) => r.id === e.id),
    );
    expect(born).toHaveLength(1);

    // Back on the edge all six are still fed: losing an animal reads the rounded capacity.
    const back = playAtCapacity(pastTheMargin, 'rabbit', 5.55, 60);
    expect(count(back, 'rabbit')).toBe(6);
    for (const e of back.state.entities.filter((e) => e.speciesId === 'rabbit')) {
      expect(e.health, e.id).toBe(1);
      expect(e.hunger, e.id).toBeLessThanOrEqual(SUBSISTENCE_HUNGER + 1e-9);
    }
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

describe('the wait before a birth', () => {
  it('counts how long a species has had room for one more, and starts again when a hunter takes one', () => {
    const base = createSession(31);
    const tile = landTile(base);
    const interval = breedingIntervalSec('rabbit');
    // A habitat that feeds ten rabbits and keeps eight as a refuge, holding nine: one place
    // is open and one rabbit can be hunted. The wolf is touching that one.
    const held = withCapacity(base, 'rabbit', 9.7);
    expect(fed(held, 'rabbit')).toBe(10);
    const wolf = createAnimalEntity({ id: 'wolf', speciesId: 'wolf', x: tile.x, z: tile.z, terrain: base.state.terrain, hunger: 0.2 });
    const rabbit = createAnimalEntity({ id: 'rabbit', speciesId: 'rabbit', x: tile.x + 0.3, z: tile.z, terrain: base.state.terrain, hunger: 0.2 });
    const herd = herdAboveRefuge(held, 'rabbit', tile);
    expect(herd).toHaveLength(8);
    let session = withAnimals(held, [wolf, rabbit, ...herd]);

    // The place stands open, and the wait counts up, to the interval and no further. The
    // wolf is fed and leaves the rabbit alone.
    session = playAtCapacity(session, 'rabbit', 9.7, 10);
    expect(session.state.recruitTimers?.rabbit).toBeCloseTo(10, 1);
    session = { ...session, state: { ...session.state, recruitTimers: { ...session.state.recruitTimers, rabbit: interval - 1 } } };
    session = playAtCapacity(session, 'rabbit', 9.7, 3);
    expect(count(session, 'rabbit')).toBeGreaterThanOrEqual(9);
    const waited = session.state.recruitTimers?.rabbit ?? 0;
    // Either it reached the interval and stopped there, or a kit was born and it began again.
    if (count(session, 'rabbit') === 9) expect(waited).toBe(interval);
    else expect(waited).toBeLessThan(5);

    // The wolf, hungry now, takes the rabbit beside it. The wait starts again from nothing,
    // however long the place had stood open, so no birth can follow the kill closely.
    const ready = {
      ...session,
      state: {
        ...session.state,
        entities: [
          { ...wolf, hunger: 0.8 },
          rabbit,
          ...herd,
        ],
        recruitTimers: { ...session.state.recruitTimers, rabbit: interval },
      },
    };
    const killed = step(withCapacity(ready, 'rabbit', 9.7));
    expect(killed.state.entities.find((e) => e.id === 'rabbit')).toBeUndefined();
    expect(killed.state.recruitTimers?.rabbit).toBe(0);
    const later = playAtCapacity(killed, 'rabbit', 9.7, 20);
    expect(count(later, 'rabbit')).toBe(8);
    expect(later.state.recruitTimers?.rabbit).toBeCloseTo(20, 1);

    // A species with no room has nothing to wait for.
    const full = step(withCapacity(withAnimals(held, [rabbit, ...herd]), 'rabbit', 8.7));
    expect(fed(full, 'rabbit')).toBe(9);
    expect(full.state.recruitTimers?.rabbit).toBe(0);
  });
});

/** The world after `seconds` away, caught up as a fast device does it. */
function afterAway(session: GameSession, seconds: number): GameSession {
  const anchor = 1_796_000_000_000;
  const spy = vi.spyOn(performance, 'now').mockImplementation(() => 0);
  try {
    return advanceSessionToWallClock(
      { ...session, lastSimulatedAtMs: anchor },
      { lastSimulatedAtMs: anchor, nowMs: anchor + seconds * 1000 },
    ).session;
  } finally {
    spy.mockRestore();
  }
}

describe('a herd refilled by time away', () => {
  it('counts sheltered animals whole, and none where there are none', () => {
    expect(shelteredCount(undefined, 'rabbit')).toBe(0);
    expect(shelteredCount({}, 'rabbit')).toBe(0);
    expect(shelteredCount({ rabbit: 2 }, 'rabbit')).toBe(2);
    // Part way to its next release, an animal is still sheltered.
    expect(shelteredCount({ rabbit: 1.2 }, 'rabbit')).toBe(2);
    expect(shelteredCount({ rabbit: 0.01 }, 'rabbit')).toBe(1);
    expect(shelteredCount({ rabbit: 1e-12 }, 'rabbit')).toBe(0);
    expect(shelteredCount({ rabbit: 2 }, 'deer')).toBe(0);
  });

  it('keeps hunters off the animals time away added, and releases one per breeding interval', async () => {
    const base = createSession(31);
    const tile = landTile(base);
    const interval = breedingIntervalSec('rabbit');
    const wolf = createAnimalEntity({ id: 'wolf', speciesId: 'wolf', x: tile.x, z: tile.z, terrain: base.state.terrain, hunger: 0.8 });
    const rabbit = createAnimalEntity({ id: 'rabbit', speciesId: 'rabbit', x: tile.x + 0.3, z: tile.z, terrain: base.state.terrain, hunger: 0.2 });
    const herd = herdAboveRefuge(base, 'rabbit', tile);
    // One rabbit above the refuge, and the wolf is touching it. Unsheltered, it is taken at once.
    const open = withAnimals(base, [wolf, rabbit, ...herd]);
    expect(step(open).state.entities.find((e) => e.id === 'rabbit')).toBeUndefined();

    // Sheltered, it is left alone, and the wolf looks as it does beside any prey it may not
    // take: it does not stalk, chase or feed.
    let session: GameSession = { ...open, state: { ...open.state, sheltered: { rabbit: 1 } } };
    for (let i = 0; i < 10 / FIXED_DT; i += 1) {
      session = step(session);
      const w = session.state.entities.find((e) => e.id === 'wolf')!;
      const r = session.state.entities.find((e) => e.id === 'rabbit')!;
      expect(w.state).not.toBe('hunt');
      expect(['stalking', 'chasing', 'pouncing', 'feeding']).not.toContain(w.activity);
      expect(r.health).toBe(1);
    }
    // The shelter runs down at one animal per breeding interval.
    expect(session.state.sheltered?.rabbit).toBeCloseTo(1 - 10 / interval, 6);
    expect(shelteredCount(session.state.sheltered, 'rabbit')).toBe(1);
    await breathe();

    // Its turn comes: the rabbit is released, and the same hungry wolf can take it.
    const nearly: GameSession = {
      ...open,
      state: { ...open.state, sheltered: { rabbit: 1.5 / interval } },
    };
    const stillHeld = step(nearly);
    expect(stillHeld.state.entities.find((e) => e.id === 'rabbit')?.health).toBe(1);
    expect(stillHeld.state.entities.find((e) => e.id === 'wolf')!.state).not.toBe('hunt');
    let released = stillHeld;
    let huntedAfter = -1;
    for (let i = 0; i < 8 / FIXED_DT && huntedAfter < 0; i += 1) {
      released = step(released);
      const w = released.state.entities.find((e) => e.id === 'wolf')!;
      if (w.state === 'hunt' || w.activity === 'feeding') huntedAfter = i * FIXED_DT;
    }
    expect(released.state.sheltered?.rabbit).toBeUndefined();
    // It was held for the second and a half the shelter had left, and hunted soon after.
    expect(huntedAfter).toBeGreaterThanOrEqual(1.4);

    // No more is counted as sheltered than the herd has above its refuge.
    const lost = step({
      ...open,
      state: { ...open.state, entities: [wolf, ...herd], sheltered: { rabbit: 3 } },
    });
    expect(lost.state.sheltered?.rabbit).toBeUndefined();
  });

  it('shelters what time away added, keeps the count it opens with, and holds through a save and a quick reopen', () => {
    const base = createSession(31);
    const refuge = preyRefugeCount(capacity(base, 'rabbit'));
    // Three rabbits where the habitat feeds eight: an hour away brings the herd back.
    const rabbits = base.state.entities.filter((e) => e.speciesId === 'rabbit').slice(0, 3);
    expect(rabbits).toHaveLength(3);
    const thinned = withAnimals(base, [
      ...base.state.entities.filter((e) => e.speciesId !== 'rabbit'),
      ...rabbits,
    ]);
    const deerBefore = count(thinned, 'deer');
    const back = afterAway(thinned, 3600);
    // The count on opening is what the catch-up has always given.
    expect(count(back, 'rabbit')).toBe(catchUpHeadCount(3, capacity(back, 'rabbit')));
    expect(count(back, 'rabbit')).toBeGreaterThan(refuge);
    // Every rabbit above the refuge was added while away, so every one is sheltered. The
    // first is released part way through an interval, by the species' own share.
    const aboveRefuge = count(back, 'rabbit') - preyRefugeCount(capacity(back, 'rabbit'));
    expect(shelteredCount(back.state.sheltered, 'rabbit')).toBe(aboveRefuge);
    expect(back.state.sheltered!.rabbit!).toBeLessThanOrEqual(aboveRefuge);
    expect(back.state.sheltered!.rabbit!).toBeGreaterThan(aboveRefuge - 1);
    // A herd that was not added to has nothing sheltered.
    if (count(back, 'deer') <= deerBefore) expect(back.state.sheltered?.deer).toBeUndefined();

    // Saved and loaded, it is the same.
    const loaded = deserializeSession(JSON.parse(JSON.stringify(serializeSession(back))));
    expect(loaded.state.sheltered).toEqual(back.state.sheltered);

    // Closed and opened again five seconds later, or five minutes: a pause waits, so the
    // herd is as sheltered as it was. A second opening does not let them all go.
    for (const pauseSec of [5, 300]) {
      const again = afterAway(loaded, pauseSec);
      expect(count(again, 'rabbit'), `${pauseSec}s`).toBe(count(back, 'rabbit'));
      expect(again.state.sheltered?.rabbit, `${pauseSec}s`).toBe(back.state.sheltered!.rabbit);
    }
    // Away again for longer than it takes to release them, they have all been released.
    const muchLater = afterAway(loaded, 3600);
    expect(muchLater.state.sheltered?.rabbit).toBeUndefined();

    // A damaged save cannot shelter a herd for ever or by a negative amount.
    const hostile = JSON.parse(JSON.stringify(serializeSession(back)));
    hostile.state.sheltered = { rabbit: 1e9, deer: -3, dragon: 2, fox: 'many' };
    hostile.state.sinceKill = { rabbit: -1, deer: 'now' };
    const bounded = deserializeSession(hostile);
    expect(bounded.state.sheltered).toEqual({ rabbit: 40, deer: 0 });
    expect(bounded.state.sinceKill).toEqual({ rabbit: 0 });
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

  it('sends a lone animal its mate only once the capacity is past the margin', () => {
    const base = createSession(20261128);
    const tile = landTile(base);
    const wolf = createAnimalEntity({
      id: 'wolf-alone',
      speciesId: 'wolf',
      x: tile.x,
      z: tile.z,
      terrain: base.state.terrain,
      hunger: 0.3,
      sex: 'male',
    });
    const onlyWolves = Object.fromEntries(
      ANIMAL_SPECIES.map((id) => [id, id === 'wolf' ? 0 : 999]),
    );
    const alone = withAnimals(base, [wolf], onlyWolves);

    // At 1.55 the habitat feeds two wolves, and a mate that came now would starve at 1.49.
    const onTheEdge = playAtCapacity(alone, 'wolf', 1.55, 40);
    expect(fed(withCapacity(onTheEdge, 'wolf', 1.55), 'wolf')).toBe(2);
    expect(count(onTheEdge, 'wolf')).toBe(1);

    // Past the margin she comes, after the 10.8 seconds a species first owed a migrant waits.
    const waiting = playAtCapacity(onTheEdge, 'wolf', 1.65, 10);
    expect(count(waiting, 'wolf')).toBe(1);
    const pastTheMargin = playAtCapacity(waiting, 'wolf', 1.65, 2);
    const wolves = (session: GameSession) => session.state.entities.filter((e) => e.speciesId === 'wolf');
    expect(wolves(pastTheMargin).map((e) => e.sex).sort()).toEqual(['female', 'male']);

    // Back on the edge the pair are both fed.
    const back = playAtCapacity(pastTheMargin, 'wolf', 1.55, 60);
    expect(count(back, 'wolf')).toBe(2);
    for (const e of wolves(back)) expect(e.health, e.id).toBe(1);
  });

  it('holds a migrant back for the breeding interval after a hunter took one of the species, unless the species is gone', async () => {
    const base = createSession(31);
    const interval = breedingIntervalSec('manta_ray');
    const reef = base.state.entities.find((e) => e.speciesId === 'manta_ray')!;
    // Four male manta rays where the habitat feeds four and keeps three as a refuge, and a
    // hungry shark touching one of them. A migrant is due as soon as the species is owed one.
    const mantas = [0, 1, 2, 3].map((i) =>
      createAnimalEntity({
        id: `manta-${i}`,
        speciesId: 'manta_ray',
        x: reef.position.x + (i === 0 ? 0 : 6 + i * 3),
        z: reef.position.z + (i === 0 ? 0 : 5),
        terrain: base.state.terrain,
        hunger: 0.2,
        sex: 'male',
      }),
    );
    const shark = createAnimalEntity({ id: 'shark', speciesId: 'shark', x: reef.position.x + 0.3, z: reef.position.z, terrain: base.state.terrain, hunger: 0.9 });
    const timers = Object.fromEntries(ANIMAL_SPECIES.map((id) => [id, id === 'manta_ray' ? 10.8 : 999]));
    const held = withCapacity(withAnimals(base, [shark, ...mantas], timers), 'manta_ray', 4.3);
    expect(fed(held, 'manta_ray')).toBe(4);
    expect(preyRefugeCount(capacity(held, 'manta_ray'))).toBe(3);

    let killed = held;
    for (let i = 0; i < 20 / FIXED_DT && count(killed, 'manta_ray') === 4; i += 1) {
      killed = step(withCapacity(killed, 'manta_ray', 4.3));
    }
    expect(count(killed, 'manta_ray')).toBe(3);
    expect(killed.state.sinceKill?.manta_ray).toBe(0);

    // The three left are all male, so the species is owed a migrant. She used to come 10.8
    // seconds after the kill. Now the place stands open as long as a birth would wait.
    const soon = playAtCapacity(killed, 'manta_ray', 4.3, 60);
    expect(count(soon, 'manta_ray')).toBe(3);
    await breathe();
    const nearly = playAtCapacity(soon, 'manta_ray', 4.3, interval - 62);
    expect(count(nearly, 'manta_ray')).toBe(3);
    await breathe();
    // The wait over, she comes at once: the countdown ran on meanwhile.
    const after = playAtCapacity(nearly, 'manta_ray', 4.3, 4);
    const rays = after.state.entities.filter((e) => e.speciesId === 'manta_ray');
    expect(rays).toHaveLength(4);
    expect(rays.filter((e) => e.sex === 'female')).toHaveLength(1);
    expect(after.state.sinceKill?.manta_ray).toBeUndefined();

    // A species that is gone is recolonised at the usual pace, kill or no kill.
    const gone: GameSession = {
      ...withAnimals(base, [shark], timers),
      state: { ...withAnimals(base, [shark], timers).state, sinceKill: { manta_ray: 5 } },
    };
    const back = playAtCapacity(withCapacity(gone, 'manta_ray', 4.3), 'manta_ray', 4.3, 12);
    expect(count(back, 'manta_ray')).toBe(1);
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
