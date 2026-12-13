import { afterEach, describe, expect, it } from 'vitest';

import {
  advanceSessionToWallClock,
  allowSpecies,
  ANIMAL_SPECIES,
  createSession,
  deserializeSession,
  FIXED_DT,
  LAND_FAUNA_SPECIES,
  RANK_REWARD_LAND_FAUNA,
  serializeSession,
  speciesMayArrive,
  step,
  type AnimalSpeciesId,
  type GameSession,
} from '../index';
import { runSimCommand, type SimWorkerState } from '../simThread';

const SEED = 20261128;
const EARNED: AnimalSpeciesId[] = ['lynx', 'bison', 'wolverine'];

function count(session: GameSession, id: AnimalSpeciesId): number {
  return session.state.entities.filter((e) => e.speciesId === id).length;
}

/** A turn for the test runner, so a long test on a slow machine still reports in. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
afterEach(breathe);

async function play(session: GameSession, seconds: number): Promise<GameSession> {
  let next = session;
  for (let i = 0; i < seconds / FIXED_DT; i += 1) {
    next = step(next);
    if (i % 200 === 199) await breathe();
  }
  return next;
}

function away(session: GameSession, seconds: number): GameSession {
  const anchor = 1_796_000_000_000;
  return advanceSessionToWallClock(
    { ...session, lastSimulatedAtMs: anchor },
    { lastSimulatedAtMs: anchor, nowMs: anchor + seconds * 1000 },
  ).session;
}

describe('species a player has to earn', () => {
  afterEach(() => {
    RANK_REWARD_LAND_FAUNA.length = 0;
  });

  it('asks nothing of any species while none has to be earned', () => {
    expect(RANK_REWARD_LAND_FAUNA).toEqual([]);
    for (const id of ANIMAL_SPECIES) expect(speciesMayArrive(id, undefined), id).toBe(true);
    const world = createSession(SEED);
    for (const id of LAND_FAUNA_SPECIES) expect(count(world, id), id).toBe(2);
    expect(world.state.allowedSpecies).toBeUndefined();
    expect(step(world).state).not.toHaveProperty('allowedSpecies');
    expect(serializeSession(world).state).not.toHaveProperty('allowedSpecies');
  });

  it('places one in no new world, and leaves every other species as it was', () => {
    const open = createSession(SEED);
    RANK_REWARD_LAND_FAUNA.push(...(EARNED as typeof RANK_REWARD_LAND_FAUNA));
    const gated = createSession(SEED);

    for (const id of EARNED) expect(count(gated, id), id).toBe(0);
    expect(gated.state.entities).toHaveLength(open.state.entities.length - 6);
    for (const id of ANIMAL_SPECIES) {
      if (!EARNED.includes(id)) expect(count(gated, id), id).toBe(count(open, id));
    }
    expect(speciesMayArrive('lynx', undefined)).toBe(false);
    expect(speciesMayArrive('lynx', ['bison'])).toBe(false);
    expect(speciesMayArrive('lynx', ['lynx'])).toBe(true);
    expect(speciesMayArrive('mouse', undefined)).toBe(true);
  });

  it('sends none in play or while away until it is allowed, then a migrant and its mate', async () => {
    RANK_REWARD_LAND_FAUNA.push(...(EARNED as typeof RANK_REWARD_LAND_FAUNA));
    let world = await play(createSession(SEED), 120);
    for (const id of EARNED) expect(count(world, id), id).toBe(0);
    world = away(world, 2 * 86_400);
    for (const id of EARNED) expect(count(world, id), id).toBe(0);
    world = await play(world, 60);
    for (const id of EARNED) expect(count(world, id), id).toBe(0);

    // Earned: the lynx comes the way any missing species does, one animal at a time.
    world = allowSpecies(world, ['lynx', 'not-a-species', 7]);
    expect(world.state.allowedSpecies).toEqual(['lynx']);
    let mostInAStep = 0;
    for (let i = 0; i < 60 / FIXED_DT; i += 1) {
      const before = count(world, 'lynx');
      world = step(world);
      mostInAStep = Math.max(mostInAStep, count(world, 'lynx') - before);
      if (i % 200 === 199) await breathe();
    }
    expect(mostInAStep).toBe(1);
    expect(count(world, 'lynx')).toBeGreaterThanOrEqual(2);
    expect(new Set(world.state.entities.filter((e) => e.speciesId === 'lynx').map((e) => e.sex)).size).toBe(2);
    expect(count(world, 'bison')).toBe(0);
    expect(count(world, 'wolverine')).toBe(0);

    // Time away keeps the list and still founds nothing.
    world = away(world, 86_400);
    expect(world.state.allowedSpecies).toEqual(['lynx']);
    expect(count(world, 'lynx')).toBeGreaterThanOrEqual(1);
    expect(count(world, 'bison')).toBe(0);
  }, 180_000);

  it('keeps one that already lives in a world, whatever the list says, and sends a lone one its mate', async () => {
    // A world from before the species had to be earned: a pair of each.
    const before = createSession(SEED);
    RANK_REWARD_LAND_FAUNA.push(...(EARNED as typeof RANK_REWARD_LAND_FAUNA));
    expect(before.state.allowedSpecies).toBeUndefined();

    const played = await play(before, 180);
    for (const id of EARNED) expect(count(played, id), id).toBeGreaterThanOrEqual(2);
    const reopened = away(played, 2 * 86_400);
    for (const id of EARNED) expect(count(reopened, id), id).toBeGreaterThanOrEqual(2);
    const emptyList = await play(allowSpecies(reopened, []), 60);
    for (const id of EARNED) expect(count(emptyList, id), id).toBeGreaterThanOrEqual(2);

    // One bison left, and not on the list: it is here, so it is sent a mate.
    const lone = before.state.entities.filter((e) => e.speciesId !== 'bison' || e.sex === 'male').filter(
      (e, i, all) => e.speciesId !== 'bison' || all.findIndex((o) => o.speciesId === 'bison') === i,
    );
    const withLoneBison = await play({ ...before, state: { ...before.state, entities: lone } }, 60);
    expect(count(withLoneBison, 'bison')).toBeGreaterThanOrEqual(2);
  }, 180_000);

  it('saves the list with the world, drops what it does not know, and takes it as a sim command', () => {
    RANK_REWARD_LAND_FAUNA.push(...(EARNED as typeof RANK_REWARD_LAND_FAUNA));
    const world = allowSpecies(createSession(SEED), ['wolverine', 'lynx']);
    // In the order of the species list, whatever order they were earned in.
    expect(world.state.allowedSpecies).toEqual(['wolverine', 'lynx']);

    const saved = JSON.parse(JSON.stringify(serializeSession(world)));
    expect(deserializeSession(saved).state.allowedSpecies).toEqual(['wolverine', 'lynx']);
    saved.state.allowedSpecies = ['lynx', 'dragon', 4, null];
    expect(deserializeSession(saved).state.allowedSpecies).toEqual(['lynx']);
    saved.state.allowedSpecies = 'lynx';
    expect(deserializeSession(saved).state.allowedSpecies).toBeUndefined();

    const thread: SimWorkerState = { session: null, lastBucket: -1 };
    runSimCommand(thread, { op: 'create', seed: SEED, stamp: { nowMs: 1_796_000_000_000, localHour: 12 } });
    runSimCommand(thread, { op: 'allowSpecies', species: ['bison'] });
    expect(thread.session!.state.allowedSpecies).toEqual(['bison']);
    runSimCommand(thread, { op: 'tick', dt: 0.1, stamp: { nowMs: 1_796_000_000_100, localHour: 12 } });
    expect(thread.session!.state.allowedSpecies).toEqual(['bison']);
  });
});
