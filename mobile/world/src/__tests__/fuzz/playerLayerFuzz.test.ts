import { describe, expect, it, vi } from 'vitest';

import type { AttributeVector } from '../../attributes/types';
import { groundSupportsFlora } from '../../environment/ground';
import {
  FLORA_SPECIES_SPECS,
  MAX_PLACED_ITEMS,
  MIN_LAVA_RING,
  PLACED_KINDS,
  PLACED_SPECS,
  THRIVING_VITALITY,
  advanceSessionToWallClock,
  canPlace,
  createSession,
  describeSite,
  deserializeSession,
  isMarineBiome,
  placeItem,
  removePlaced,
  serializeSession,
  setAttributes,
  settlePlayerLayer,
  step,
  type GameSession,
  type PlaceAllowance,
  type PlacedItem,
  type PlacedKind,
} from '../../sim';
import { runSimCommand, type SimWorkerState } from '../../sim/simThread';

/**
 * What the player places must obey the world's ecology and must not change the world.
 * These run many random placements on several worlds and hold four things: nothing is
 * ever placed where the rules forbid it, nothing placed changes the world it stands in,
 * a plant grows the same on a fast phone and a slow one, and a save keeps the layer.
 */
const EVERYTHING: PlaceAllowance = { places: MAX_PLACED_ITEMS, kinds: PLACED_KINDS };
const DAY = 86_400;
const LONG = 120_000;

const PLANT_FORWARD: AttributeVector = {
  landIntensity: 0.325,
  waterDemand: 0.3425,
  trophicPressure: 0.181,
  pollution: 0.19,
  recovery: 0.518,
  energy: 0.5375,
};
const RED_MEAT: AttributeVector = {
  landIntensity: 0.589,
  waterDemand: 0.399,
  trophicPressure: 0.482,
  pollution: 0.3285,
  recovery: 0.201,
  energy: 0.4895,
};

function rngFrom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The rules, written out a second time and plainly, so a mistake in the sim's own cannot hide. */
function obeysTheRules(session: GameSession, item: PlacedItem): string | null {
  const site = describeSite({ state: session.state, playerLayer: undefined }, item.gridX, item.gridY);
  if (!site) return 'off the home patch';
  const spec = PLACED_SPECS[item.kind];
  if (site.lavaRing < MIN_LAVA_RING) return `within a ring of lava (${site.lavaRing})`;
  if (isMarineBiome(site.cover)) return `in the sea (${site.cover})`;
  if (!spec.grounds.includes(site.ground)) return `on ${site.ground}`;
  if (!spec.wetland.includes(site.wetland)) return `in ${site.wetland}`;
  if (spec.regions && !spec.regions.includes(site.region)) return `in the ${site.region} region`;
  if (spec.speciesId && !groundSupportsFlora(site.ground, FLORA_SPECIES_SPECS[spec.speciesId].layer)) {
    return `rooted in ${site.ground}`;
  }
  if (spec.edge === 'sea' && !site.seaEdge) return 'away from the sea';
  if (spec.edge === 'water' && !site.seaEdge && !site.freshEdge) return 'away from water';
  return null;
}

function placeAtRandom(session: GameSession, rng: () => number, tries: number): GameSession {
  let next = session;
  const { width, height } = session.state.terrain;
  for (let i = 0; i < tries; i += 1) {
    const kind = PLACED_KINDS[Math.floor(rng() * PLACED_KINDS.length)]!;
    // A few tries land off the patch on purpose.
    const gridX = Math.floor(rng() * (width + 4)) - 2;
    const gridY = Math.floor(rng() * (height + 4)) - 2;
    const before = next;
    const placed = placeItem(next, kind, gridX, gridY, EVERYTHING);
    if (placed.verdict.ok) {
      next = placed.session;
      const item = placed.item!;
      expect(obeysTheRules(before, item), `${kind} at ${gridX},${gridY}`).toBeNull();
    } else {
      expect(placed.session).toBe(before);
    }
    if (rng() < 0.08 && next.playerLayer && next.playerLayer.items.length > 0) {
      next = removePlaced(next, next.playerLayer.items[Math.floor(rng() * next.playerLayer.items.length)]!.id);
    }
  }
  return next;
}

/** Fill a world's places with a spread of kinds, wherever each first fits. */
function furnish(session: GameSession, kinds: readonly PlacedKind[]): GameSession {
  let next = session;
  const { width, height } = session.state.terrain;
  for (const kind of kinds) {
    search: for (let gridY = 0; gridY < height; gridY += 1) {
      for (let gridX = 0; gridX < width; gridX += 1) {
        if (canPlace(next, kind, gridX, gridY, EVERYTHING).ok) {
          next = placeItem(next, kind, gridX, gridY, EVERYTHING).session;
          break search;
        }
      }
    }
  }
  return next;
}

const A_BIT_OF_EVERYTHING: readonly PlacedKind[] = [
  'oak-sapling',
  'birch-sapling',
  'wildflower-patch',
  'berry-bush',
  'reed-bed',
  'willow',
  'nest-box',
  'beehive',
  'jetty',
  'stone-cairn',
  'lighthouse',
  'lookout-hide',
];

describe('player layer fuzz: placements obey the ecology rules', () => {
  it.each([20261128, 7, 42, 99, 1234])(
    'never places an item where ground, water, region or lava forbid it (seed %i)',
    (seed) => {
      const rng = rngFrom(seed * 31 + 5);
      let session = setAttributes(createSession(seed), PLANT_FORWARD, { immediate: true });
      session = placeAtRandom(session, rng, 2500);
      const layer = session.playerLayer!;
      expect(layer.items.length).toBeGreaterThan(3);
      expect(layer.items.length).toBeLessThanOrEqual(MAX_PLACED_ITEMS);
      // One item a tile, and ids that never repeat.
      expect(new Set(layer.items.map((item) => `${item.gridX},${item.gridY}`)).size).toBe(layer.items.length);
      expect(new Set(layer.items.map((item) => item.id)).size).toBe(layer.items.length);
      for (const item of layer.items) {
        for (const value of [item.growth, item.vitality, item.flowering, item.fruiting]) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        }
      }
    },
    LONG,
  );

  it(
    'puts to sleep whatever the world’s own changes leave on ground that cannot hold it',
    () => {
      // Red meat every meal: lava spreads, forest thins, the pond strains.
      let session = furnish(setAttributes(createSession(7), RED_MEAT, { immediate: true }), A_BIT_OF_EVERYTHING);
      const count = session.playerLayer!.items.length;
      expect(count).toBeGreaterThanOrEqual(10);
      const sizes = new Map(session.playerLayer!.items.map((item) => [item.id, item.growth]));
      for (let round = 0; round < 5; round += 1) {
        for (let i = 0; i < 300; i += 1) session = step(session);
        session = settlePlayerLayer({ ...session, simTime: session.simTime + DAY / 2 });
        expect(session.playerLayer!.items).toHaveLength(count);
        for (const item of session.playerLayer!.items) {
          const site = describeSite(session, item.gridX, item.gridY)!;
          const spec = PLACED_SPECS[item.kind];
          const lost =
            site.lavaRing < MIN_LAVA_RING ||
            isMarineBiome(site.cover) ||
            (spec.type === 'planting' && !spec.grounds.includes(site.ground));
          if (lost) {
            expect(item.vitality, `${item.kind} on ${site.ground}`).toBe(0);
            expect(item.visitors).toBe(0);
          }
          // Nothing placed is ever lost or shrinks, whatever the diet does to it.
          expect(item.growth).toBeGreaterThanOrEqual(sizes.get(item.id)!);
          sizes.set(item.id, item.growth);
          if (spec.type === 'planting') expect(item.vitality).toBeLessThan(THRIVING_VITALITY);
        }
      }
    },
    LONG,
  );
});

describe('player layer fuzz: the world is the same with and without it', () => {
  it.each([20261128, 42])(
    'steps, catches up and saves to the same world whatever is placed (seed %i)',
    (seed) => {
      const rng = rngFrom(seed);
      const bare = setAttributes(createSession(seed), PLANT_FORWARD, { immediate: true });
      let a = bare;
      let b = furnish(bare, A_BIT_OF_EVERYTHING);
      const same = () => {
        expect(b.state).toEqual(a.state);
        expect(b.simTime).toBe(a.simTime);
        expect(b.effectiveAttributes).toEqual(a.effectiveAttributes);
      };
      for (let round = 0; round < 4; round += 1) {
        for (let i = 0; i < 200; i += 1) {
          a = step(a);
          b = settlePlayerLayer(step(b));
        }
        same();
        // A diet change, a placement and a removal in between.
        const attrs = round % 2 === 0 ? RED_MEAT : PLANT_FORWARD;
        a = setAttributes(a, attrs);
        b = setAttributes(b, attrs);
        b = placeAtRandom(b, rng, 40);
        same();
      }

      // A long time away, worked through against a clock that never runs out of budget.
      const away = (session: GameSession) => {
        let clock = 0;
        const spy = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 0));
        try {
          return advanceSessionToWallClock(
            { ...session, lastSimulatedAtMs: 1_800_000_000_000 },
            { lastSimulatedAtMs: 1_800_000_000_000, nowMs: 1_800_000_000_000 + 3 * DAY * 1000 },
          ).session;
        } finally {
          spy.mockRestore();
        }
      };
      a = away(a);
      b = settlePlayerLayer(away(b));
      same();
      expect(b.playerLayer!.settledAt).toBe(b.simTime);

      // The save of the furnished world, less its layer, is the save of the bare one.
      const savedA = serializeSession(a, { nowMs: 5 });
      const savedB = serializeSession(b, { nowMs: 5 });
      expect(savedB.state.playerLayer).toBeDefined();
      expect({ ...savedB, state: { ...savedB.state, playerLayer: undefined } }).toEqual({
        ...savedA,
        state: { ...savedA.state, playerLayer: undefined },
      });
      const reopened = deserializeSession(JSON.parse(JSON.stringify(savedB)));
      expect(reopened.playerLayer).toEqual(b.playerLayer);
      expect(reopened.state).toEqual(deserializeSession(JSON.parse(JSON.stringify(savedA))).state);
    },
    LONG,
  );
});

describe('player layer fuzz: a planting grows the same on any phone', () => {
  const stamp = { nowMs: 1_800_000_000_000, localHour: 12 };

  /** A fortnight away through the worker's own command, on a phone that reads the clock at `msPerRead`. */
  function fortnight(seed: number, msPerRead: number): GameSession {
    const state: SimWorkerState = { session: null, lastBucket: -1 };
    runSimCommand(state, { op: 'create', seed, attrs: PLANT_FORWARD, stamp });
    state.session = furnish(state.session!, ['oak-sapling', 'birch-sapling', 'wildflower-patch', 'berry-bush']);
    let clock = 0;
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => (clock += msPerRead));
    try {
      runSimCommand(state, { op: 'offline', seconds: 14 * DAY, stamp });
    } finally {
      spy.mockRestore();
    }
    return state.session!;
  }

  it.each([20261128, 7])(
    'reaches the same size after a fortnight away on a fast phone and a slow one (seed %i)',
    (seed) => {
      const fast = fortnight(seed, 0).playerLayer!.items;
      const slow = fortnight(seed, 100).playerLayer!.items;
      expect(fast.map((item) => item.kind)).toEqual(slow.map((item) => item.kind));
      for (let i = 0; i < fast.length; i += 1) {
        expect(slow[i]!.growth, fast[i]!.kind).toBeCloseTo(fast[i]!.growth, 6);
        expect(slow[i]!.vitality, fast[i]!.kind).toBeCloseTo(fast[i]!.vitality, 6);
        // A fortnight on a plant-forward plate brings every planting to full size.
        expect(fast[i]!.growth, fast[i]!.kind).toBe(1);
        expect(fast[i]!.vitality, fast[i]!.kind).toBeGreaterThan(THRIVING_VITALITY);
      }
    },
    LONG,
  );
});
