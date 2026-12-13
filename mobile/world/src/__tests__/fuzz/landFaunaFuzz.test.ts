import { afterEach, describe, expect, it } from 'vitest';

import type { AttributeVector } from '../../attributes/types';
import { metersPerSecToSimSpeed, speciesSpeedCeilingMps } from '../../sim/locomotion';
import { FIRST_ARRIVAL_DELAY_SEC, FIRST_ARRIVAL_SPACING_SEC } from '../../sim/serialize';
import {
  advanceSessionToWallClock,
  ANIMAL_SPECIES,
  catchUpHeadCount,
  createAnimalEntity,
  createSession,
  deserializeSession,
  evaluatePredationCollision,
  FIXED_DT,
  FOUNDING_TERRESTRIAL_SPECIES,
  getTileAt,
  isSafeForSpecies,
  isWaterBiome,
  LAND_FAUNA_SPECIES,
  serializeSession,
  setAttributes,
  SPECIES_BEHAVIOUR,
  SPECIES_DEFS,
  speciesCarryingCapacity,
  STARVATION_HUNGER_THRESHOLD,
  step,
  sustainableHeadCount,
  type AnimalEntity,
  type AnimalSpeciesId,
  type GameSession,
} from '../../sim';
import { explainHealthLoss } from '../helpers/healthLossAudit';

const STEPS_PER_SEC = Math.round(1 / FIXED_DT);

/** A turn for the test runner, so a long test on a slow machine still reports in. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
afterEach(breathe);
const NEWER = new Set<string>(LAND_FAUNA_SPECIES);
const FOUNDERS = ANIMAL_SPECIES.filter((id) => !NEWER.has(id));

const HEAVY: AttributeVector = {
  landIntensity: 0.92, waterDemand: 0.85, trophicPressure: 0.88,
  pollution: 0.78, recovery: 0.1, energy: 0.55,
};

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The fastest an animal of a species may ever move, from the speed rule itself. */
const SPEED_CEILING = new Map<AnimalSpeciesId, number>(
  ANIMAL_SPECIES.map((id) => [id, metersPerSecToSimSpeed(speciesSpeedCeilingMps(id))]),
);

function counts(session: GameSession): Map<AnimalSpeciesId, number> {
  const out = new Map<AnimalSpeciesId, number>();
  for (const e of session.state.entities) out.set(e.speciesId, (out.get(e.speciesId) ?? 0) + 1);
  return out;
}

function capacity(session: GameSession, id: AnimalSpeciesId): number {
  const { state } = session;
  return speciesCarryingCapacity(
    id,
    state.landCover,
    session.effectiveAttributes,
    state.pondState,
    state.marineState,
    state.floraStands,
    state.terrain,
  );
}

function fed(session: GameSession, id: AnimalSpeciesId): number {
  return sustainableHeadCount(capacity(session, id));
}

/**
 * What time away leaves of a species that held `held` animals: it loses those beyond what
 * its habitat feeds, and gains only up to the head-count a birth or a migrant adds to.
 */
function settledAfterAway(session: GameSession, held: number, id: AnimalSpeciesId): number {
  return catchUpHeadCount(held, capacity(session, id));
}

type Watch = {
  session: GameSession;
  problems: string[];
  /** Lowest head-count each species reached. */
  lowest: Map<AnimalSpeciesId, number>;
  /** Seconds of play at which each newer land animal arrived, by species. */
  arrivals: Map<AnimalSpeciesId, number[]>;
  /** Most newer land animals that arrived in one step. */
  mostArrivalsInAStep: number;
  killed: number;
  starved: number;
  /** Newer land animals that died, and how. */
  newcomerDeaths: string[];
  totals: number[];
};

/** Live play at the fixed step, checking every animal on every step against the rules. */
async function play(start: GameSession, seconds: number, label: string): Promise<Watch> {
  let session = start;
  const watch: Watch = {
    session,
    problems: [],
    lowest: counts(session),
    arrivals: new Map(),
    mostArrivalsInAStep: 0,
    killed: 0,
    starved: 0,
    newcomerDeaths: [],
    totals: [session.state.entities.length],
  };
  const note = (text: string) => {
    if (watch.problems.length < 12) watch.problems.push(`${label} t=${(session.simTime - start.simTime).toFixed(2)}: ${text}`);
  };

  for (let i = 1; i <= seconds * STEPS_PER_SEC; i += 1) {
    const before = session;
    session = step(session);
    const elapsed = i * FIXED_DT;
    const was = new Map(before.state.entities.map((e) => [e.id, e]));
    const now = new Map(session.state.entities.map((e) => [e.id, e]));
    const { terrain } = session.state;

    let arrivedThisStep = 0;
    for (const e of session.state.entities) {
      const prior = was.get(e.id);
      if (!Number.isFinite(e.position.x) || !Number.isFinite(e.position.z) || !Number.isFinite(e.heading)) {
        note(`${e.id} is not at a finite place`);
      }
      const speed = Math.hypot(e.velocity.vx, e.velocity.vz);
      if (NEWER.has(e.speciesId) && speed > SPEED_CEILING.get(e.speciesId)! + 1e-9) {
        note(`${e.id} moved at ${speed.toFixed(3)}, above its species' top speed`);
      }
      if (NEWER.has(e.speciesId)) {
        const tile = getTileAt(terrain, e.position.x, e.position.z);
        if (isWaterBiome(tile.biome)) note(`${e.id} is in water`);
        if (!prior) {
          arrivedThisStep += 1;
          watch.arrivals.set(e.speciesId, [...(watch.arrivals.get(e.speciesId) ?? []), elapsed]);
          if (!isSafeForSpecies(e.speciesId, 'terrestrial', tile, terrain)) note(`${e.id} arrived on ${tile.biome}`);
        }
        const hunt = SPECIES_BEHAVIOUR[e.speciesId].hunt;
        if (e.state === 'hunt' && !hunt) note(`${e.id} hunts but its species does not`);
        if (e.state === 'hunt' && hunt && (e.chaseTimer ?? 0) > hunt.maxChaseSec + FIXED_DT) {
          note(`${e.id} chased for ${e.chaseTimer}s`);
        }
      }
      if (prior && e.health < prior.health - 1e-9 && !explainHealthLoss(before, prior, e)) {
        note(`${e.id} lost health with no bite, lava or starvation`);
      }
    }
    watch.mostArrivalsInAStep = Math.max(watch.mostArrivalsInAStep, arrivedThisStep);

    for (const e of before.state.entities) {
      if (now.has(e.id)) continue;
      const touched = before.state.entities.some(
        (p) =>
          p.id !== e.id &&
          SPECIES_DEFS[p.speciesId].preySpecies.includes(e.speciesId) &&
          evaluatePredationCollision(p, e, before.state.terrain).colliding,
      );
      const starving = e.hunger >= STARVATION_HUNGER_THRESHOLD - 0.01;
      const onLava = getTileAt(before.state.terrain, e.position.x, e.position.z).biome === 'lava';
      const old = e.ageDays >= e.lifeExpectancyDays - 0.01;
      if (touched) watch.killed += 1;
      else if (starving) watch.starved += 1;
      else if (!onLava && !old) note(`${e.id} vanished with nothing touching it`);
      if (NEWER.has(e.speciesId)) {
        watch.newcomerDeaths.push(`${e.id} ${touched ? 'eaten' : starving ? 'starved' : onLava ? 'lava' : 'age'} at ${elapsed.toFixed(0)}s`);
      }
    }

    if (i % STEPS_PER_SEC === 0) {
      const at = counts(session);
      for (const id of ANIMAL_SPECIES) {
        watch.lowest.set(id, Math.min(watch.lowest.get(id) ?? 0, at.get(id) ?? 0));
      }
      if (i % (10 * STEPS_PER_SEC) === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (i % (60 * STEPS_PER_SEC) === 0) watch.totals.push(session.state.entities.length);
  }
  watch.session = session;
  return watch;
}

/** The session as an older build would have saved it: no newer land animal, and no timer for one. */
function savedBeforeTheNewcomers(session: GameSession): unknown {
  const blob = serializeSession(session) as unknown as {
    state: { entities: { speciesId: string }[]; migrationTimers?: Record<string, number> };
  };
  blob.state.entities = blob.state.entities.filter((e) => !NEWER.has(e.speciesId));
  for (const id of LAND_FAUNA_SPECIES) delete blob.state.migrationTimers?.[id];
  return JSON.parse(JSON.stringify(blob));
}

describe('Fuzz Suite 9: the newer land animals live by the same rules', () => {
  it('holds a pair of each through a long session of a new world, on two seeds, and costs the first species nothing', async () => {
    for (const [seed, minutes] of [[20261128, 6], [4242, 3]] as const) {
      const start: GameSession = { ...createSession(seed), lastSimulatedAtMs: 1_796_000_000_000, localHour: 12 };
      const watch = await play(start, minutes * 60, `seed ${seed}`);
      const after = counts(watch.session);

      expect(watch.problems, `seed ${seed}`).toEqual([]);
      for (const id of LAND_FAUNA_SPECIES) {
        // A pair throughout, and a third only where this seed's new world feeds one.
        expect(watch.lowest.get(id), `seed ${seed} ${id}`).toBe(2);
        expect(after.get(id), `seed ${seed} ${id}`).toBeGreaterThanOrEqual(2);
        expect(after.get(id), `seed ${seed} ${id}`).toBeLessThanOrEqual(fed(watch.session, id));
        expect(after.get(id), `seed ${seed} ${id}`).toBeLessThanOrEqual(3);
      }
      // None starves. Where a new world feeds a third of a species, that one is above the
      // refuge of two and can be hunted; the pair cannot.
      for (const death of watch.newcomerDeaths) expect(death, `seed ${seed}`).toMatch(/ eaten at /);
      // The 23 the world began with are all still here, at what the habitat feeds them.
      for (const id of FOUNDERS) expect(watch.lowest.get(id), `seed ${seed} ${id}`).toBeGreaterThan(0);
      // The five land animals that were here first hold what the land feeds them, as before.
      for (const id of FOUNDING_TERRESTRIAL_SPECIES) {
        expect(Math.abs((after.get(id) ?? 0) - fed(watch.session, id)), `seed ${seed} ${id}`).toBeLessThanOrEqual(1);
      }
      // The total holds: it does not fall away after the first minute, and it never passes
      // what the habitat feeds, species by species.
      const settled = watch.totals.slice(1);
      const fedTotal = ANIMAL_SPECIES.reduce((sum, id) => sum + fed(watch.session, id), 0);
      expect(Math.min(...settled), `seed ${seed}`).toBeGreaterThanOrEqual(settled[0]! * 0.9);
      expect(Math.max(...settled), `seed ${seed}`).toBeLessThanOrEqual(fedTotal + 6);
    }
  }, 240_000);

  it('brings the newcomers to an older world one species at a time, and leaves its animals as they were', async () => {
    const original = createSession(20261128);
    const loaded: GameSession = {
      ...deserializeSession(savedBeforeTheNewcomers(original)),
      lastSimulatedAtMs: 1_796_000_000_000,
      localHour: 12,
    };
    expect(loaded.state.entities).toHaveLength(101);
    for (const id of LAND_FAUNA_SPECIES) expect(counts(loaded).get(id) ?? 0, id).toBe(0);

    const lastTurn = FIRST_ARRIVAL_DELAY_SEC + (LAND_FAUNA_SPECIES.length - 1) * FIRST_ARRIVAL_SPACING_SEC;
    const watch = await play(loaded, lastTurn + 45, 'older save');
    expect(watch.problems).toEqual([]);
    // None starves. A third animal born to a pair is above the refuge and can be hunted.
    for (const death of watch.newcomerDeaths) expect(death).toMatch(/ eaten at /);
    expect(watch.mostArrivalsInAStep).toBe(1);

    let previousFirst = 0;
    LAND_FAUNA_SPECIES.forEach((id, turn) => {
      const due = FIRST_ARRIVAL_DELAY_SEC + turn * FIRST_ARRIVAL_SPACING_SEC;
      const [first, second, ...more] = watch.arrivals.get(id) ?? [];
      // Not before its turn, promptly once it is due, and after the species before it.
      expect(first, id).toBeGreaterThanOrEqual(due - FIXED_DT);
      expect(first, id).toBeLessThanOrEqual(due + 2);
      expect(first!, id).toBeGreaterThan(previousFirst);
      previousFirst = first!;
      // Its mate follows after the usual wait, and then they are a pair and no migrant comes.
      expect(second! - first!, id).toBeGreaterThanOrEqual(17.9);
      expect(second! - first!, id).toBeLessThanOrEqual(22);
      // Where this world feeds a third, it is born to the pair, after the wait a birth takes.
      expect(more.length, id).toBeLessThanOrEqual(1);
      for (const born of more) {
        expect(born - second!, id).toBeGreaterThanOrEqual(6 * SPECIES_DEFS[id].mateCooldown - 1);
      }
      const here = watch.session.state.entities.filter((e) => e.speciesId === id);
      expect(here.length, id).toBeGreaterThanOrEqual(2);
      expect(new Set(here.map((e) => e.sex)).size, id).toBe(2);
    });

    // The animals the save held are not thinned to make room: none of the 23 is lost.
    for (const id of FOUNDERS) expect(watch.lowest.get(id), id).toBeGreaterThan(0);
  }, 240_000);

  it('founds none of them while the app is closed, and settles the ones a world already holds', async () => {
    const original = createSession(424242);
    const anchor = 1_796_000_000_000;
    const twoDays = 2 * 86_400;

    // Saved before the newcomers, reopened two days later: all 23 at what the habitat
    // feeds, or one under it where the capacity is less than the margin past a rounding
    // edge, and not one newcomer conjured by the time away.
    const older = { ...deserializeSession(savedBeforeTheNewcomers(original)), lastSimulatedAtMs: anchor };
    const reopened = advanceSessionToWallClock(older, { lastSimulatedAtMs: anchor, nowMs: anchor + twoDays * 1000 }).session;
    for (const id of LAND_FAUNA_SPECIES) expect(counts(reopened).get(id) ?? 0, id).toBe(0);
    for (const id of FOUNDERS) {
      const settled = settledAfterAway(reopened, counts(older).get(id) ?? 0, id);
      expect(counts(reopened).get(id) ?? 0, id).toBe(settled);
      expect(settled, id).toBeGreaterThanOrEqual(fed(reopened, id) - 1);
    }

    // They then arrive in play, the first within its turn.
    const watch = await play({ ...reopened, localHour: 12 }, FIRST_ARRIVAL_DELAY_SEC + 30, 'reopened');
    expect(watch.problems).toEqual([]);
    expect(counts(watch.session).get('mouse')).toBeGreaterThanOrEqual(1);
    expect(watch.mostArrivalsInAStep).toBe(1);

    // A world that holds them comes back from two days away with each at what it is fed.
    const current = { ...original, lastSimulatedAtMs: anchor };
    const settled = advanceSessionToWallClock(current, { lastSimulatedAtMs: anchor, nowMs: anchor + twoDays * 1000 }).session;
    for (const id of LAND_FAUNA_SPECIES) {
      expect(counts(settled).get(id) ?? 0, id).toBe(settledAfterAway(settled, 2, id));
      expect(counts(settled).get(id) ?? 0, id).toBeGreaterThanOrEqual(2);
      expect(counts(settled).get(id) ?? 0, id).toBeLessThanOrEqual(3);
    }
  }, 120_000);

  it('keeps hunting to contact and health to its three causes for random pairs that include a newcomer', async () => {
    const rand = mulberry(0x1a2d_fa07);
    const base = createSession(4242);
    const { terrain } = base.state;
    const pairs: [AnimalSpeciesId, AnimalSpeciesId][] = [];
    for (const hunter of ANIMAL_SPECIES) {
      for (const prey of SPECIES_DEFS[hunter].preySpecies) {
        if (NEWER.has(hunter) || NEWER.has(prey)) pairs.push([hunter, prey]);
      }
    }
    expect(pairs.length).toBeGreaterThan(30);
    const problems: string[] = [];
    let kills = 0;
    let scenes = 0;

    for (const [hunterId, preyId] of pairs) {
      const tiles = terrain.tiles.filter(
        (t) =>
          isSafeForSpecies(hunterId, SPECIES_DEFS[hunterId].domain, t, terrain) &&
          isSafeForSpecies(preyId, SPECIES_DEFS[preyId].domain, t, terrain),
      );
      if (tiles.length === 0) continue;
      const tile = tiles[Math.floor(rand() * tiles.length)]!;
      const gap = 0.2 + rand() * 4;
      const angle = rand() * Math.PI * 2;
      const make = (id: string, speciesId: AnimalSpeciesId, x: number, z: number, hunger: number): AnimalEntity =>
        createAnimalEntity({
          id,
          speciesId,
          x,
          z,
          terrain,
          hunger,
          health: 0.4 + rand() * 0.6,
          energy: rand(),
          age: SPECIES_DEFS[speciesId].maturityAge * (0.3 + rand() * 1.7),
          heading: rand() * Math.PI * 2,
          speedScale: 0.8 + rand() * 0.45,
          sensoryScale: 0.8 + rand() * 0.45,
        });
      // Enough of the prey elsewhere that this one may be hunted.
      const others: AnimalEntity[] = [];
      for (let k = 0; k < 12; k += 1) {
        const far = tiles[Math.floor(rand() * tiles.length)]!;
        others.push(make(`other-${k}`, preyId, far.x, far.z, rand() * 0.4));
      }
      let session: GameSession = {
        ...base,
        state: {
          ...base.state,
          carcasses: [],
          entities: [
            make('hunter', hunterId, tile.x, tile.z, 0.5 + rand() * 0.45),
            make('prey', preyId, tile.x + Math.sin(angle) * gap, tile.z + Math.cos(angle) * gap, rand() * 0.5),
            ...others,
          ],
          migrationTimers: Object.fromEntries(ANIMAL_SPECIES.map((id) => [id, 999])) as Record<AnimalSpeciesId, number>,
        },
      };
      scenes += 1;
      await breathe();
      const label = `${hunterId}->${preyId}`;
      for (let i = 0; i < 20 * STEPS_PER_SEC; i += 1) {
        const before = session;
        session = step(session);
        const was = new Map(before.state.entities.map((e) => [e.id, e]));
        const now = new Set(session.state.entities.map((e) => e.id));
        for (const e of session.state.entities) {
          const speed = Math.hypot(e.velocity.vx, e.velocity.vz);
          if (speed > SPEED_CEILING.get(e.speciesId)! + 1e-9 && problems.length < 12) {
            problems.push(`${label}: ${e.id} moved at ${speed.toFixed(3)}, above its species' top speed`);
          }
          const prior = was.get(e.id);
          if (prior && e.health < prior.health - 1e-9 && !explainHealthLoss(before, prior, e) && problems.length < 12) {
            problems.push(`${label}: ${e.id} lost health with no bite, lava or starvation`);
          }
        }
        for (const e of before.state.entities) {
          if (now.has(e.id)) continue;
          const touched = before.state.entities.some(
            (p) =>
              p.id !== e.id &&
              SPECIES_DEFS[p.speciesId].preySpecies.includes(e.speciesId) &&
              evaluatePredationCollision(p, e, before.state.terrain).colliding,
          );
          const starving = e.hunger >= STARVATION_HUNGER_THRESHOLD - 0.01;
          if (touched) kills += 1;
          else if (!starving) {
            // A staged animal can be set down on lava, or be old: both end it without a bite.
            const onLava = getTileAt(before.state.terrain, e.position.x, e.position.z).biome === 'lava';
            const old = e.ageDays >= e.lifeExpectancyDays - 0.01;
            if (!onLava && !old && problems.length < 12) {
              problems.push(`${label}: ${e.id} vanished with nothing touching it`);
            }
          }
        }
      }
    }
    expect(scenes).toBeGreaterThan(30);
    expect(problems).toEqual([]);
    // Some of those hunts end in a kill, by contact.
    expect(kills).toBeGreaterThan(3);
  }, 240_000);

  it('thins them under a heavy diet only by starvation of the animals the land no longer feeds', async () => {
    const start: GameSession = { ...createSession(20261128), lastSimulatedAtMs: 1_796_000_000_000, localHour: 12 };
    const heavy = await play(setAttributes(start, HEAVY), 5 * 60, 'heavy diet');
    expect(heavy.problems).toEqual([]);
    const total = (session: GameSession) =>
      LAND_FAUNA_SPECIES.reduce((sum, id) => sum + (counts(session).get(id) ?? 0), 0);
    const fedNow = LAND_FAUNA_SPECIES.reduce((sum, id) => sum + fed(heavy.session, id), 0);
    expect(fedNow).toBeLessThan(26);
    expect(total(heavy.session)).toBeLessThan(26);
    // Every newcomer lost was one the poorer land could not feed, and it starved.
    expect(heavy.newcomerDeaths.length).toBeGreaterThan(0);
    for (const death of heavy.newcomerDeaths) expect(death).toMatch(/ starved at /);
    for (const id of LAND_FAUNA_SPECIES) {
      expect(counts(heavy.session).get(id) ?? 0, id).toBeLessThanOrEqual(Math.max(fed(heavy.session, id), 2));
    }
  }, 240_000);
});
