import { describe, expect, it } from 'vitest';

import type { AttributeVector } from '../../attributes/types';
import { metersToSimUnits } from '../../sim/behaviour';
import { metersPerSecToSimSpeed, speciesSpeedCeilingMps } from '../../sim/locomotion';
import { FOOD_PLANT_SPECIES } from '../../sim/flora';
import {
  advanceSessionToWallClock,
  ANIMAL_SPECIES,
  behaviourTelemetry,
  createAnimalEntity,
  createSession,
  deserializeSession,
  evaluatePredationCollision,
  FIXED_DT,
  getTileAt,
  isSafeForSpecies,
  resetBehaviourTelemetry,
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

const HEAVY_DIET: AttributeVector = {
  landIntensity: 0.85,
  waterDemand: 0.8,
  trophicPressure: 0.8,
  pollution: 0.78,
  recovery: 0.12,
  energy: 0.4,
};

const PLANT_FORWARD_DIET: AttributeVector = {
  landIntensity: 0.15,
  waterDemand: 0.2,
  trophicPressure: 0.1,
  pollution: 0.06,
  recovery: 0.88,
  energy: 0.7,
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

/** A seed from a name, so a scene's draws depend on who is in it and not on its place in a list. */
function seedFromName(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i += 1) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** The fastest an animal of a species may ever move, as the locomotion rules define it. */
const SPEED_CEILING = new Map<AnimalSpeciesId, number>(
  ANIMAL_SPECIES.map((id) => [id, metersPerSecToSimSpeed(speciesSpeedCeilingMps(id))]),
);

type Audit = {
  problems: string[];
  killed: number;
  starved: number;
  /** The nearest each species came to its ceiling, as a share of it. */
  topSpeedShare?: Map<AnimalSpeciesId, number>;
};

/** Checks one step against the rules of hunting, fleeing, foraging and health. */
function auditStep(before: GameSession, after: GameSession, audit: Audit, label: string): void {
  const was = new Map(before.state.entities.map((e) => [e.id, e]));
  const now = new Map(after.state.entities.map((e) => [e.id, e]));
  const note = (text: string) => {
    if (audit.problems.length < 12) audit.problems.push(`${label} t=${after.simTime.toFixed(2)}: ${text}`);
  };

  for (const e of after.state.entities) {
    for (const [name, value] of [
      ['x', e.position.x], ['z', e.position.z], ['vx', e.velocity.vx], ['vz', e.velocity.vz], ['heading', e.heading],
    ] as const) {
      if (!Number.isFinite(value)) note(`${e.id} ${name} is not finite`);
    }
    for (const [name, value] of [['hunger', e.hunger], ['energy', e.energy], ['health', e.health]] as const) {
      if (!(value >= 0 && value <= 1)) note(`${e.id} ${name} out of range: ${value}`);
    }

    const speed = Math.hypot(e.velocity.vx, e.velocity.vz);
    if (audit.topSpeedShare) {
      const share = speed / SPEED_CEILING.get(e.speciesId)!;
      if (share > (audit.topSpeedShare.get(e.speciesId) ?? 0)) audit.topSpeedShare.set(e.speciesId, share);
    }
    if (speed > SPEED_CEILING.get(e.speciesId)! + 1e-9) {
      note(`${e.id} (${e.speciesId}) moved at ${speed.toFixed(4)}, above its species' ceiling of ${SPEED_CEILING.get(e.speciesId)!.toFixed(4)}`);
    }

    const hunt = SPECIES_BEHAVIOUR[e.speciesId].hunt;
    if (e.state === 'hunt') {
      if (!hunt) note(`${e.id} hunts but its species does not`);
      else if ((e.chaseTimer ?? 0) > hunt.maxChaseSec + FIXED_DT) note(`${e.id} chased for ${e.chaseTimer}s`);
      if ((e.huntRestTimer ?? 0) > 0) note(`${e.id} hunts while resting from a failed hunt`);
      // Judged on the hunger it chose with, going into the step. A bite landed in the same
      // step has already fed it by the end of it.
      const prior = was.get(e.id);
      if (hunt && prior && prior.state !== 'hunt' && prior.hunger < 1 - hunt.satietyThreshold - 0.01) {
        note(`${e.id} (${e.speciesId}) started a hunt fed, at hunger ${prior.hunger.toFixed(2)}`);
      }
    }

    const prior = was.get(e.id);
    if (prior && e.health < prior.health - 1e-9 && !explainHealthLoss(before, prior, e)) {
      note(`${e.id} lost health with no bite, lava or starvation`);
    }
    if ((e.mealRemaining ?? 0) > 0 && e.state !== 'eat') note(`${e.id} carries a meal but is not eating`);
  }

  for (const e of before.state.entities) {
    if (now.has(e.id)) continue;
    // Gone this step: bitten by a predator that was touching it, starved, on lava, or old.
    const touched = before.state.entities.some(
      (p) =>
        p.id !== e.id &&
        SPECIES_DEFS[p.speciesId].preySpecies.includes(e.speciesId) &&
        evaluatePredationCollision(p, e, before.state.terrain).colliding,
    );
    const starving = e.hunger >= STARVATION_HUNGER_THRESHOLD - 0.01;
    const onLava = getTileAt(before.state.terrain, e.position.x, e.position.z).biome === 'lava';
    const old = e.ageDays >= e.lifeExpectancyDays - 0.01;
    if (touched) audit.killed += 1;
    else if (starving) audit.starved += 1;
    else if (!onLava && !old) note(`${e.id} vanished with nothing touching it`);
  }

  for (const s of after.state.floraStands) {
    if (!(s.fruiting >= 0 && s.fruiting <= 1) || !(s.growth >= 0 && s.growth <= 1) || !(s.flowering >= 0 && s.flowering <= 1)) {
      note(`${s.id} ${s.speciesId} has a part out of range`);
    }
  }
  const carcasses = after.state.carcasses ?? [];
  if (carcasses.length > 12) note(`${carcasses.length} carcasses`);
  for (const c of carcasses) if (!(c.ttl > 0)) note(`carcass ${c.id} outstayed its time`);
}

function fed(session: GameSession, id: AnimalSpeciesId): number {
  const { state } = session;
  return sustainableHeadCount(
    speciesCarryingCapacity(id, state.landCover, session.effectiveAttributes, state.pondState, state.marineState, state.floraStands, state.terrain),
  );
}

function countBySpecies(session: GameSession): Map<AnimalSpeciesId, number> {
  const out = new Map<AnimalSpeciesId, number>();
  for (const e of session.state.entities) out.set(e.speciesId, (out.get(e.speciesId) ?? 0) + 1);
  return out;
}

describe('Fuzz Suite 8: hunting, fleeing and foraging keep to their rules', () => {
  it('holds the rules on every step of play, for three seeds under three diets', async () => {
    const audit: Audit = { problems: [], killed: 0, starved: 0 };
    resetBehaviourTelemetry();
    for (const seed of [20261128, 4242, 77]) {
      for (const [name, diet] of [
        ['default', null],
        ['heavy', HEAVY_DIET],
        ['plant-forward', PLANT_FORWARD_DIET],
      ] as const) {
        let session = createSession(seed);
        if (diet) session = setAttributes(session, diet);
        for (let i = 0; i < 60 * STEPS_PER_SEC; i += 1) {
          const before = session;
          session = step(session);
          auditStep(before, session, audit, `seed ${seed} ${name}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    expect(audit.problems).toEqual([]);
    // Hunts happened, some ended in a kill and some did not.
    expect(behaviourTelemetry.chasesStarted).toBeGreaterThan(50);
    expect(behaviourTelemetry.kills).toBeGreaterThan(10);
    expect(behaviourTelemetry.kills).toBe(audit.killed);
    expect(
      behaviourTelemetry.lostPrey + behaviourTelemetry.gaveUpTired + behaviourTelemetry.timedOut,
    ).toBeGreaterThan(10);
    expect(behaviourTelemetry.plantMeals).toBeGreaterThan(20);
  }, 240_000);

  it('holds them for every pair of hunter and prey, of any age, health and hunger, met at any distance', async () => {
    const base = createSession(4242);
    const { terrain } = base.state;
    const audit: Audit = { problems: [], killed: 0, starved: 0, topSpeedShare: new Map() };
    const nowhereToMeet: string[] = [];
    let scenes = 0;
    let fedHuntersThatHunted = 0;
    let bitOnTheFirstStep = 0;
    resetBehaviourTelemetry();

    // Every hunter with every prey it takes. Each pair's scenes are drawn from the pair's own
    // names, so a new species adds scenes and leaves the others as they were.
    for (const hunterId of ANIMAL_SPECIES) {
      for (const preyId of SPECIES_DEFS[hunterId].preySpecies) {
        const pair = `${hunterId}->${preyId}`;
        const rand = mulberry(seedFromName(pair));
        const hunterDomain = SPECIES_DEFS[hunterId].domain;
        const preyDomain = SPECIES_DEFS[preyId].domain;
        // Somewhere both can be. Failing that, a border the hunter reaches across, as a bear
        // does from the bank: the hunter just inside its ground, the prey just inside its own.
        const hunterTiles = terrain.tiles.filter((t) => isSafeForSpecies(hunterId, hunterDomain, t, terrain));
        const preyTiles = terrain.tiles.filter((t) => isSafeForSpecies(preyId, preyDomain, t, terrain));
        const shared = hunterTiles.filter((t) => preyTiles.includes(t));
        const half = terrain.tileSize / 2;
        const meetings: { x: number; z: number; ux: number; uz: number; across: boolean }[] = [];
        if (shared.length > 0) {
          for (const t of shared) meetings.push({ x: t.x, z: t.z, ux: 0, uz: 0, across: false });
        } else {
          for (const h of hunterTiles) {
            for (const q of preyTiles) {
              const dx = q.x - h.x;
              const dz = q.z - h.z;
              const d = Math.hypot(dx, dz);
              if (d > terrain.tileSize * 1.05 || d < 1e-6) continue;
              const ux = dx / d;
              const uz = dz / d;
              meetings.push({ x: h.x + ux * (half - 0.01), z: h.z + uz * (half - 0.01), ux, uz, across: true });
            }
          }
        }
        if (meetings.length === 0) {
          nowhereToMeet.push(pair);
          continue;
        }
        const tiles = shared.length > 0 ? shared : preyTiles;
        const threshold = 1 - SPECIES_BEHAVIOUR[hunterId].hunt!.satietyThreshold;
        // An animal of any age, health and hunger. Or one in its prime: grown, well, neither
        // starved nor gorged, rested, and the fastest of its kind.
        const make = (
          id: string,
          speciesId: AnimalSpeciesId,
          x: number,
          z: number,
          hunger: number,
          prime = false,
        ): AnimalEntity => {
          const life = 500 + rand() * 5000;
          return createAnimalEntity({
            id,
            speciesId,
            x,
            z,
            terrain,
            hunger,
            health: prime ? 1 : 0.3 + rand() * 0.7,
            energy: prime ? 1 : rand(),
            age: SPECIES_DEFS[speciesId].maturityAge * (prime ? 1.2 : rand() * 2),
            ageDays: life * (prime ? 0.3 : rand() * 1.02),
            lifeExpectancyDays: life * 1.05,
            heading: rand() * Math.PI * 2,
            speedScale: prime ? 1.2 : 0.8 + rand() * 0.45,
            sensoryScale: 0.8 + rand() * 0.45,
          });
        };

        // Four meetings. The prey down to a pair, so it may not be hunted. The prey plentiful,
        // met at any distance. The prey plentiful with the hunter just hungry enough and
        // already touching it, so the first step can bite. And a hungry hunter and its prey
        // both in their prime and close, so each moves as fast as its kind can.
        for (const kind of ['scarce', 'plentiful', 'touching', 'flat out'] as const) {
          const meeting = meetings[Math.floor(rand() * meetings.length)]!;
          // Flat out, the prey starts where it notices the hunter at once, with room to run.
          const noticed = metersToSimUnits(SPECIES_BEHAVIOUR[preyId].flee.alertRangeM);
          const gap = meeting.across
            ? 0.02 + (kind === 'touching' ? 0 : rand() * terrain.tileSize * 0.8)
            : kind === 'touching'
              ? 0.02
              : kind === 'flat out'
                ? noticed * (0.4 + rand() * 0.5)
                : 0.2 + rand() * 6;
          // The prey stands on ground or water of its own, on whichever side has some.
          let ux = meeting.ux;
          let uz = meeting.uz;
          for (let attempt = 0; attempt < 12 && !meeting.across; attempt += 1) {
            const angle = rand() * Math.PI * 2;
            ux = Math.sin(angle);
            uz = Math.cos(angle);
            const at = getTileAt(terrain, meeting.x + ux * gap, meeting.z + uz * gap);
            if (isSafeForSpecies(preyId, preyDomain, at, terrain)) break;
          }
          const hunterHunger =
            kind === 'touching'
              ? Math.min(1, threshold + 0.005)
              : kind === 'flat out'
                ? Math.min(1, threshold + 0.05)
                : rand();
          const others: AnimalEntity[] = [];
          const extra = kind === 'scarce' ? 1 : 14;
          for (let k = 0; k < extra; k += 1) {
            const far = tiles[Math.floor(rand() * tiles.length)]!;
            others.push(make(`other-${k}`, preyId, far.x, far.z, rand() * 0.5));
          }
          let session: GameSession = {
            ...base,
            state: {
              ...base.state,
              entities: [
                make('hunter', hunterId, meeting.x, meeting.z, hunterHunger, kind === 'flat out'),
                make(
                  'prey',
                  preyId,
                  meeting.x + ux * gap,
                  meeting.z + uz * gap,
                  kind === 'flat out' ? 0.3 : rand() * 0.6,
                  kind === 'flat out',
                ),
                ...others,
              ],
              migrationTimers: Object.fromEntries(ANIMAL_SPECIES.map((id) => [id, 999])) as Record<AnimalSpeciesId, number>,
              // The world's own dice were left wherever its founding animals put them, which
              // moves when a species is added. The scene rolls its own.
              rngState: seedFromName(`${pair} ${kind}`),
              nextEntitySeq: 10_000,
            },
          };
          scenes += 1;
          const seconds = kind === 'plentiful' ? 25 : kind === 'flat out' ? 12 : 8;
          for (let i = 0; i < seconds * STEPS_PER_SEC; i += 1) {
            const before = session;
            session = step(session);
            auditStep(before, session, audit, `${pair}, prey ${kind}`);
            const hunter = session.state.entities.find((e) => e.id === 'hunter');
            if (i < STEPS_PER_SEC && hunter && hunter.state === 'hunt' && hunterHunger < threshold - 0.05) {
              fedHuntersThatHunted += 1;
            }
            const was = before.state.entities.find((e) => e.id === 'hunter');
            if (hunter && was && was.state !== 'hunt' && hunter.state === 'hunt' && hunter.hunger < was.hunger - 0.05) {
              bitOnTheFirstStep += 1;
            }
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    expect(nowhereToMeet).toEqual([]);
    expect(scenes).toBeGreaterThanOrEqual(4 * 35);
    expect(audit.problems).toEqual([]);
    expect(fedHuntersThatHunted).toBe(0);
    // Hunts began and kills were made, and some hunter bit in the very step it chose to hunt.
    expect(behaviourTelemetry.chasesStarted).toBeGreaterThan(35);
    expect(behaviourTelemetry.kills).toBeGreaterThan(5);
    expect(bitOnTheFirstStep).toBeGreaterThan(0);
    // The ceiling was tested from close below: most species came within a tenth of theirs,
    // and a fleeing moon jellyfish, whose bell pulse surges furthest, nearer still.
    const shares = audit.topSpeedShare!;
    expect([...shares.values()].filter((share) => share > 0.9).length).toBeGreaterThanOrEqual(12);
    expect(shares.get('moon_jellyfish')).toBeGreaterThan(0.95);
  }, 300_000);

  it('plays on the same way after a save and load at any moment', () => {
    const rand = mulberry(0xbeef);
    // A fixed hour of the day, as a saved world carries one and animals pace themselves by it.
    let session: GameSession = { ...createSession(20261128), localHour: 12.5 };
    for (let round = 0; round < 6; round += 1) {
      const steps = Math.floor(40 + rand() * 400);
      for (let i = 0; i < steps; i += 1) session = step(session);
      let loaded = deserializeSession(JSON.parse(JSON.stringify(serializeSession(session))));
      expect(loaded.state.entities.map((e) => e.id)).toEqual(session.state.entities.map((e) => e.id));
      expect(loaded.state.carcasses).toEqual(session.state.carcasses ?? []);
      let original = session;
      for (let i = 0; i < 3 * STEPS_PER_SEC; i += 1) {
        original = step(original);
        loaded = step(loaded);
      }
      // The loaded world goes the same way: the same animals, doing the same things in the
      // same places. A few drift a little, because a load rounds a bird's height and stamps
      // the clock.
      expect(
        Math.abs(loaded.state.entities.length - original.state.entities.length),
        `round ${round}`,
      ).toBeLessThanOrEqual(2);
      let close = 0;
      let sameState = 0;
      let both = 0;
      for (const e of original.state.entities) {
        const twin = loaded.state.entities.find((o) => o.id === e.id);
        if (!twin) continue;
        both += 1;
        if (Math.hypot(twin.position.x - e.position.x, twin.position.z - e.position.z) < 0.5) close += 1;
        if (twin.state === e.state) sameState += 1;
      }
      expect(both, `round ${round}`).toBeGreaterThanOrEqual(original.state.entities.length - 2);
      expect(close / both, `round ${round}`).toBeGreaterThan(0.95);
      expect(sameState / both, `round ${round}`).toBeGreaterThan(0.9);
      session = original;
    }
  }, 120_000);

  it('keeps every species through a long session of hunting, and agrees with the catch-up after time away', async () => {
    for (const seed of [20261128, 4242]) {
      resetBehaviourTelemetry();
      let session = createSession(seed);
      const started = countBySpecies(session);
      const lowest = new Map<AnimalSpeciesId, number>();
      const totals: number[] = [session.state.entities.length];
      for (let minute = 0; minute < 8; minute += 1) {
        for (let i = 0; i < 60 * STEPS_PER_SEC; i += 1) {
          session = step(session);
          if (i % 40 === 0) {
            const c = countBySpecies(session);
            for (const id of ANIMAL_SPECIES) lowest.set(id, Math.min(lowest.get(id) ?? Infinity, c.get(id) ?? 0));
          }
        }
        totals.push(session.state.entities.length);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      const label = `seed ${seed}: totals ${totals.join(',')}; kills ${behaviourTelemetry.kills} of ${behaviourTelemetry.chasesStarted} hunts`;
      for (const id of ANIMAL_SPECIES) {
        if ((started.get(id) ?? 0) === 0) continue;
        // No species is hunted or starved out: never fewer than a pair.
        expect(lowest.get(id), `${label}; ${id}`).toBeGreaterThanOrEqual(2);
      }
      expect(Math.min(...totals), label).toBeGreaterThanOrEqual(totals[0]! * 0.9);
      expect(Math.max(...totals), label).toBeLessThanOrEqual(240);
      // Hunts succeed sometimes and fail more often, as in the wild.
      const { kills, lostPrey, gaveUpTired, timedOut, preyReachedRefuge } = behaviourTelemetry;
      const success = kills / Math.max(1, kills + lostPrey + gaveUpTired + timedOut + preyReachedRefuge);
      expect(success, label).toBeGreaterThan(0.1);
      expect(success, label).toBeLessThan(0.6);
      // The fruiting plants are still there to eat from.
      expect(
        session.state.floraStands.filter((s) => FOOD_PLANT_SPECIES.includes(s.speciesId)).length,
        label,
      ).toBeGreaterThanOrEqual(6);

      // Six hours away: every species comes back at what its habitat feeds, give or take one.
      const away = advanceSessionToWallClock(
        { ...session, lastSimulatedAtMs: 1_000_000 },
        { lastSimulatedAtMs: 1_000_000, nowMs: 1_000_000 + 6 * 3600 * 1000 },
      ).session;
      const back = countBySpecies(away);
      for (const id of ANIMAL_SPECIES) {
        expect(Math.abs((back.get(id) ?? 0) - fed(away, id)), `${label}; ${id} after time away`).toBeLessThanOrEqual(1);
      }
      // And play holds it: two more minutes lose no species and keep the total within 15%.
      let resumed = away;
      for (let i = 0; i < 120 * STEPS_PER_SEC; i += 1) resumed = step(resumed);
      const after = countBySpecies(resumed);
      for (const id of ANIMAL_SPECIES) {
        if ((back.get(id) ?? 0) > 0) expect(after.get(id) ?? 0, `${label}; ${id} after resuming`).toBeGreaterThanOrEqual(1);
      }
      expect(Math.abs(resumed.state.entities.length - away.state.entities.length), label).toBeLessThanOrEqual(
        away.state.entities.length * 0.15,
      );
    }
  }, 300_000);
});
