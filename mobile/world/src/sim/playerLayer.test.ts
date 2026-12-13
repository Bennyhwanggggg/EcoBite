import { describe, expect, it } from 'vitest';

import type { AttributeVector } from '../attributes/types';
import {
  MAX_PLACED_ITEMS,
  PLACED_KINDS,
  PLACED_SPECS,
  PLACED_STAND_PREFIX,
  THRIVING_VITALITY,
  WILTING_VITALITY,
  FLORA_SPECIES_SPECS,
  canPlace,
  createSession,
  describeSite,
  deserializeSession,
  dietVitality,
  groundRefusal,
  placeItem,
  placedStands,
  removePlaced,
  sanitizePlayerLayer,
  serializeSession,
  setAttributes,
  settlePlayerLayer,
  siteRefusal,
  step,
  type GameSession,
  type PlaceAllowance,
  type PlaceSite,
  type PlacedKind,
} from './index';
import { runSimCommand, type SimWorkerState } from './simThread';

const SEED = 20261128;
const DAY = 86_400;
const EVERYTHING: PlaceAllowance = { places: MAX_PLACED_ITEMS, kinds: PLACED_KINDS };

// What the shell's diet presets come to. The shell has its own test that these still match.
const PLANT_FORWARD: AttributeVector = {
  landIntensity: 0.325,
  waterDemand: 0.3425,
  trophicPressure: 0.181,
  pollution: 0.19,
  recovery: 0.518,
  energy: 0.5375,
};
const BALANCED: AttributeVector = {
  landIntensity: 0.435,
  waterDemand: 0.3625,
  trophicPressure: 0.2575,
  pollution: 0.2275,
  recovery: 0.39,
  energy: 0.5175,
};
const RED_MEAT: AttributeVector = {
  landIntensity: 0.589,
  waterDemand: 0.399,
  trophicPressure: 0.482,
  pollution: 0.3285,
  recovery: 0.201,
  energy: 0.4895,
};

function worldOn(attrs: AttributeVector, seed = SEED): GameSession {
  return setAttributes(createSession(seed), attrs, { immediate: true });
}

function spotFor(session: GameSession, kind: PlacedKind): { gridX: number; gridY: number } {
  const { width, height } = session.state.terrain;
  for (let gridY = 0; gridY < height; gridY += 1) {
    for (let gridX = 0; gridX < width; gridX += 1) {
      if (canPlace(session, kind, gridX, gridY, EVERYTHING).ok) return { gridX, gridY };
    }
  }
  throw new Error(`no spot for ${kind}`);
}

function place(session: GameSession, kind: PlacedKind): GameSession {
  const spot = spotFor(session, kind);
  const placed = placeItem(session, kind, spot.gridX, spot.gridY, EVERYTHING);
  expect(placed.verdict.ok).toBe(true);
  return placed.session;
}

function later(session: GameSession, seconds: number): GameSession {
  return settlePlayerLayer({ ...session, simTime: session.simTime + seconds });
}

function site(overrides: Partial<PlaceSite>): PlaceSite {
  return {
    gridX: 4,
    gridY: 4,
    cover: 'grass',
    ground: 'turf',
    lavaRing: 5,
    wetland: 'upland',
    region: 'temperate',
    seaEdge: false,
    freshEdge: false,
    occupied: false,
    ...overrides,
  };
}

describe('what can be placed', () => {
  it('names a real species of the world for every planting, and none for a structure', () => {
    for (const kind of PLACED_KINDS) {
      const spec = PLACED_SPECS[kind];
      if (spec.type === 'planting') {
        expect(spec.speciesId && FLORA_SPECIES_SPECS[spec.speciesId]).toBeTruthy();
        expect(spec.startGrowth).toBeLessThan(1);
        expect(spec.daysToMature).toBeGreaterThan(0);
      } else {
        expect(spec.speciesId).toBeUndefined();
        expect(spec.startGrowth).toBe(1);
      }
    }
  });

  it('has somewhere on a new home patch for every kind', () => {
    const session = worldOn(BALANCED);
    const { width, height } = session.state.terrain;
    for (const kind of PLACED_KINDS) {
      let spots = 0;
      for (let gridY = 0; gridY < height; gridY += 1) {
        for (let gridX = 0; gridX < width; gridX += 1) {
          if (canPlace(session, kind, gridX, gridY, EVERYTHING).ok) spots += 1;
        }
      }
      expect(spots, kind).toBeGreaterThan(0);
    }
  });
});

describe('where the ground refuses an item', () => {
  it('takes nothing within a ring of open lava', () => {
    expect(siteRefusal('stone-cairn', site({ lavaRing: 1, ground: 'basalt', cover: 'dirt' }))).toBe('near-lava');
    expect(siteRefusal('stone-cairn', site({ lavaRing: 0, ground: 'molten_lava', cover: 'lava' }))).toBe('near-lava');
    expect(siteRefusal('stone-cairn', site({ lavaRing: 2, ground: 'ash_scree', cover: 'dirt' }))).toBeNull();
  });

  it('takes nothing on the sea floor, which the ground rule alone would allow', () => {
    for (const kind of PLACED_KINDS) {
      expect(
        siteRefusal(kind, site({ cover: 'coral_reef', ground: 'reef_limestone', region: 'marine', wetland: 'deep_water' })),
        kind,
      ).toBe('sea');
    }
  });

  it('roots no plant in bare rock or snow', () => {
    expect(siteRefusal('oak-sapling', site({ cover: 'mountain', ground: 'bare_rock' }))).toBe('cannot-root');
    expect(siteRefusal('wildflower-patch', site({ cover: 'snow_peak', ground: 'snow' }))).toBe('cannot-root');
  });

  it('roots no tree in young scrub, and lets a bush and flowers in', () => {
    const scrub = site({ ground: 'pioneer_scrub', lavaRing: 3 });
    expect(siteRefusal('oak-sapling', scrub)).toBe('cannot-root');
    expect(siteRefusal('berry-bush', scrub)).toBeNull();
    expect(siteRefusal('wildflower-patch', scrub)).toBeNull();
  });

  it('keeps dry-ground plants out of water and waterside plants off dry ground', () => {
    expect(siteRefusal('oak-sapling', site({ cover: 'water_shallow', ground: 'lake_silt', wetland: 'shallow_water' }))).toBe('too-wet');
    expect(siteRefusal('oak-sapling', site({ wetland: 'saturated_soil' }))).toBe('too-wet');
    expect(siteRefusal('reed-bed', site({ wetland: 'upland' }))).toBe('too-dry');
    expect(siteRefusal('reed-bed', site({ wetland: 'damp_bank' }))).toBe('too-dry');
    expect(siteRefusal('reed-bed', site({ cover: 'water_deep', ground: 'lake_silt', wetland: 'deep_water' }))).toBe('too-wet');
    expect(siteRefusal('willow', site({ wetland: 'upland' }))).toBe('too-dry');
    expect(siteRefusal('willow', site({ wetland: 'damp_bank' }))).toBeNull();
    expect(siteRefusal('reed-bed', site({ cover: 'water_shallow', ground: 'lake_silt', wetland: 'shallow_water' }))).toBeNull();
    expect(siteRefusal('reed-bed', site({ cover: 'shore', ground: 'mud', wetland: 'saturated_soil' }))).toBeNull();
  });

  it('keeps each item to the ground it is for', () => {
    expect(siteRefusal('beehive', site({ cover: 'forest', ground: 'forest_litter' }))).toBe('wrong-ground');
    expect(siteRefusal('pine-sapling', site({ cover: 'flower_meadow', ground: 'meadow_loam' }))).toBe('wrong-ground');
    expect(siteRefusal('lookout-hide', site({ cover: 'dirt', ground: 'dry_earth' }))).toBeNull();
    expect(siteRefusal('stone-cairn', site({ cover: 'mountain', ground: 'bare_rock' }))).toBeNull();
    expect(siteRefusal('stone-cairn', site({ cover: 'snow_peak', ground: 'snow' }))).toBe('wrong-ground');
  });

  it('keeps a temperate plant out of the other regions, and lets structures go anywhere', () => {
    for (const region of ['desert', 'australian', 'tropical', 'japanese_temperate'] as const) {
      expect(siteRefusal('oak-sapling', site({ region })), region).toBe('wrong-region');
      expect(siteRefusal('berry-bush', site({ region })), region).toBe('wrong-region');
      expect(siteRefusal('log-pile', site({ region })), region).toBeNull();
    }
    expect(siteRefusal('wildflower-patch', site({ region: 'japanese_temperate' }))).toBeNull();
    expect(siteRefusal('wildflower-patch', site({ region: 'desert' }))).toBe('wrong-region');
    // Waterside plants go by how wet the ground is, as they do in the simulation.
    expect(siteRefusal('willow', site({ region: 'japanese_temperate', wetland: 'saturated_soil' }))).toBeNull();
  });

  it('judges a ground on its own, for where the scene is sculpted over the tile', () => {
    expect(groundRefusal('oak-sapling', 'turf')).toBeNull();
    expect(groundRefusal('oak-sapling', 'scree')).toBe('cannot-root');
    expect(groundRefusal('oak-sapling', 'snow')).toBe('cannot-root');
    expect(groundRefusal('berry-bush', 'scree')).toBeNull();
    expect(groundRefusal('wildflower-patch', 'scree')).toBe('wrong-ground');
    expect(groundRefusal('stone-cairn', 'scree')).toBeNull();
    expect(groundRefusal('stone-cairn', 'snow')).toBe('wrong-ground');
    expect(groundRefusal('beehive', 'scree')).toBe('wrong-ground');
  });

  it('wants water beside a jetty and the sea beside a lighthouse', () => {
    const bank = site({ cover: 'shore', ground: 'shingle' });
    expect(siteRefusal('jetty', bank)).toBe('needs-water-edge');
    expect(siteRefusal('jetty', { ...bank, freshEdge: true })).toBeNull();
    expect(siteRefusal('jetty', { ...bank, seaEdge: true })).toBeNull();
    expect(siteRefusal('lighthouse', { ...bank, freshEdge: true })).toBe('needs-sea-edge');
    expect(siteRefusal('lighthouse', { ...bank, seaEdge: true })).toBeNull();
    // A headland of turf is where the home patch's sea is met.
    expect(siteRefusal('lighthouse', site({ seaEdge: true }))).toBeNull();
    expect(siteRefusal('lighthouse', site({ cover: 'forest', ground: 'forest_litter', seaEdge: true }))).toBe('wrong-ground');
  });
});

describe('who may place, and how many', () => {
  const session = worldOn(BALANCED);
  const spot = spotFor(session, 'stone-cairn');

  it('refuses a kind it does not know or the Journal has not unlocked', () => {
    expect(canPlace(session, 'castle', spot.gridX, spot.gridY, EVERYTHING)).toMatchObject({ ok: false, reason: 'unknown-kind' });
    expect(canPlace(session, 'stone-cairn', spot.gridX, spot.gridY, { places: 3, kinds: ['wildflower-patch'] })).toMatchObject({
      ok: false,
      reason: 'not-unlocked',
    });
  });

  it('refuses a tile off the home patch', () => {
    for (const [gridX, gridY] of [[-1, 4], [4, -1], [32, 4], [4, 32], [1.5, 4], [Number.NaN, 4]] as const) {
      expect(canPlace(session, 'stone-cairn', gridX, gridY, EVERYTHING)).toMatchObject({ ok: false, reason: 'outside-patch' });
    }
  });

  it('holds one item a tile', () => {
    const placed = placeItem(session, 'stone-cairn', spot.gridX, spot.gridY, EVERYTHING);
    expect(canPlace(placed.session, 'log-pile', spot.gridX, spot.gridY, EVERYTHING)).toMatchObject({ ok: false, reason: 'occupied' });
  });

  it('stops at the number of places the rank gives, and at twelve whatever it gives', () => {
    const one = placeItem(session, 'stone-cairn', spot.gridX, spot.gridY, { places: 1, kinds: PLACED_KINDS });
    expect(one.verdict.ok).toBe(true);
    const next = spotFor(one.session, 'stone-cairn');
    expect(canPlace(one.session, 'stone-cairn', next.gridX, next.gridY, { places: 1, kinds: PLACED_KINDS })).toMatchObject({
      ok: false,
      reason: 'no-places-left',
    });
    let full = session;
    for (let i = 0; i < MAX_PLACED_ITEMS; i += 1) full = place(full, 'stone-cairn');
    expect(full.playerLayer?.items).toHaveLength(MAX_PLACED_ITEMS);
    const over = spotFor({ ...full, playerLayer: undefined }, 'log-pile');
    expect(canPlace(full, 'log-pile', over.gridX, over.gridY, { places: 99, kinds: PLACED_KINDS })).toMatchObject({
      ok: false,
      reason: 'no-places-left',
    });
    expect(canPlace(session, 'stone-cairn', spot.gridX, spot.gridY, { places: 0, kinds: PLACED_KINDS })).toMatchObject({
      ok: false,
      reason: 'no-places-left',
    });
  });

  it('leaves the session as it was when it refuses', () => {
    const refused = placeItem(session, 'oak-sapling', -3, 2, EVERYTHING);
    expect(refused.session).toBe(session);
    expect(refused.item).toBeNull();
  });
});

describe('placing and removing', () => {
  it('adds the item beside the world, which is not touched', () => {
    const session = worldOn(BALANCED);
    const spot = spotFor(session, 'oak-sapling');
    const placed = placeItem(session, 'oak-sapling', spot.gridX, spot.gridY, EVERYTHING);
    expect(placed.session.state).toBe(session.state);
    expect(placed.session.simTime).toBe(session.simTime);
    expect(placed.item).toMatchObject({
      id: 'pl-1',
      kind: 'oak-sapling',
      gridX: spot.gridX,
      gridY: spot.gridY,
      growth: PLACED_SPECS['oak-sapling'].startGrowth,
    });
    expect(placed.item!.vitality).toBeCloseTo(dietVitality(BALANCED), 6);
  });

  it('numbers items in order and never reuses a number', () => {
    let session = place(worldOn(BALANCED), 'stone-cairn');
    session = place(session, 'log-pile');
    expect(session.playerLayer!.items.map((item) => item.id)).toEqual(['pl-1', 'pl-2']);
    session = removePlaced(session, 'pl-2');
    session = place(session, 'nest-box');
    expect(session.playerLayer!.items.map((item) => item.id)).toEqual(['pl-1', 'pl-3']);
  });

  it('removes one item and frees its tile and its place', () => {
    const one = place(worldOn(BALANCED), 'stone-cairn');
    const tile = one.playerLayer!.items[0]!;
    const none = removePlaced(one, 'pl-1');
    expect(none.playerLayer!.items).toEqual([]);
    expect(none.state).toBe(one.state);
    expect(canPlace(none, 'stone-cairn', tile.gridX, tile.gridY, { places: 1, kinds: PLACED_KINDS }).ok).toBe(true);
    expect(removePlaced(none, 'pl-9')).toBe(none);
  });
});

describe('how a planting lives', () => {
  it('puts a plant-forward plate well above thriving, a balanced one just above, and red meat below wilting', () => {
    expect(dietVitality(PLANT_FORWARD)).toBeGreaterThanOrEqual(0.85);
    expect(dietVitality(BALANCED)).toBeGreaterThanOrEqual(THRIVING_VITALITY);
    expect(dietVitality(BALANCED)).toBeLessThanOrEqual(0.7);
    expect(dietVitality(RED_MEAT)).toBeLessThanOrEqual(WILTING_VITALITY - 0.05);
  });

  it('grows an oak over about six good days and a birch over three', () => {
    let session = place(place(worldOn(PLANT_FORWARD), 'oak-sapling'), 'birch-sapling');
    const growth = (kind: PlacedKind) => session.playerLayer!.items.find((item) => item.kind === kind)!.growth;
    session = later(session, 1.5 * DAY);
    expect(growth('oak-sapling')).toBeGreaterThan(0.3);
    expect(growth('oak-sapling')).toBeLessThan(0.4);
    expect(growth('birch-sapling')).toBeGreaterThan(0.5);
    session = later(session, 1.6 * DAY);
    expect(growth('birch-sapling')).toBe(1);
    expect(growth('oak-sapling')).toBeLessThan(1);
    session = later(session, 3 * DAY);
    expect(growth('oak-sapling')).toBe(1);
  });

  it('does not grow on red meat, wilts, and keeps the size it reached', () => {
    let session = later(place(worldOn(PLANT_FORWARD), 'oak-sapling'), 2 * DAY);
    const reached = session.playerLayer!.items[0]!.growth;
    session = later(setAttributes(session, RED_MEAT, { immediate: true }), 3 * DAY);
    const oak = session.playerLayer!.items[0]!;
    expect(oak.vitality).toBeLessThan(WILTING_VITALITY);
    expect(oak.growth).toBeGreaterThanOrEqual(reached);
    expect(oak.growth).toBeLessThan(reached + 0.03);
    expect(oak.flowering).toBe(0);
    expect(oak.visitors).toBe(0);
    session = later(setAttributes(session, PLANT_FORWARD, { immediate: true }), 1 * DAY);
    expect(session.playerLayer!.items[0]!.vitality).toBeGreaterThan(THRIVING_VITALITY);
    expect(session.playerLayer!.items[0]!.growth).toBeGreaterThan(oak.growth);
  });

  it('gives the same plant for one long step as for many short ones', () => {
    const start = place(place(worldOn(RED_MEAT), 'oak-sapling'), 'wildflower-patch');
    const recovering = setAttributes(start, PLANT_FORWARD, { immediate: true });
    const once = later(recovering, 14 * DAY);
    let many = recovering;
    for (let i = 0; i < 14 * 24; i += 1) many = later(many, 3600);
    for (let i = 0; i < 2; i += 1) {
      expect(many.playerLayer!.items[i]!.growth).toBeCloseTo(once.playerLayer!.items[i]!.growth, 6);
      expect(many.playerLayer!.items[i]!.vitality).toBeCloseTo(once.playerLayer!.items[i]!.vitality, 6);
    }
    // Uneven steps land within a hundredth of the same size.
    let uneven = recovering;
    for (const hours of [0.3, 5, 40, 0.01, 200, 90.69]) uneven = later(uneven, hours * 3600);
    expect(uneven.playerLayer!.items[0]!.growth).toBeCloseTo(once.playerLayer!.items[0]!.growth, 2);
  });

  it('sleeps when lava takes the ground and wakes when it is turf again', () => {
    const planted = later(place(place(worldOn(PLANT_FORWARD), 'oak-sapling'), 'stone-cairn'), 2 * DAY);
    const oak = planted.playerLayer!.items[0]!;
    const cairn = planted.playerLayer!.items[1]!;
    const cover = (session: GameSession, biome: 'lava' | 'grass'): GameSession => ({
      ...session,
      state: {
        ...session.state,
        terrain: {
          ...session.state.terrain,
          tiles: session.state.terrain.tiles.map((tile) =>
            (tile.gx === oak.gridX && tile.gy === oak.gridY) || (tile.gx === cairn.gridX && tile.gy === cairn.gridY)
              ? { ...tile, biome }
              : tile,
          ),
        },
      },
    });
    const burnt = later(cover(planted, 'lava'), 60);
    expect(burnt.playerLayer!.items).toHaveLength(2);
    expect(burnt.playerLayer!.items[0]).toMatchObject({ vitality: 0, growth: oak.growth, visitors: 0 });
    expect(burnt.playerLayer!.items[1]).toMatchObject({ vitality: 0 });
    const healed = later(cover(burnt, 'grass'), 1 * DAY);
    expect(healed.playerLayer!.items[0]!.vitality).toBeGreaterThan(THRIVING_VITALITY);
    expect(healed.playerLayer!.items[1]!.vitality).toBe(1);
  });

  it('settles about once a second in live play and leaves an empty layer alone', () => {
    const planted = place(worldOn(BALANCED), 'oak-sapling');
    const soon = { ...planted, simTime: planted.simTime + 0.4 };
    expect(settlePlayerLayer(soon)).toBe(soon);
    expect(settlePlayerLayer({ ...planted, simTime: planted.simTime + 1.1 }).playerLayer!.settledAt).toBe(planted.simTime + 1.1);
    const bare = worldOn(BALANCED);
    expect(settlePlayerLayer(bare)).toBe(bare);
    const emptied = removePlaced(planted, 'pl-1');
    const afterwards = { ...emptied, simTime: emptied.simTime + 500 };
    expect(settlePlayerLayer(afterwards)).toBe(afterwards);
  });
});

describe('the world does not know the layer is there', () => {
  it('steps to the same world with and without placements, and never draws a random number for them', () => {
    const bare = worldOn(BALANCED);
    let planted = bare;
    for (const kind of ['oak-sapling', 'wildflower-patch', 'nest-box', 'reed-bed'] as const) planted = place(planted, kind);
    let a = bare;
    let b = planted;
    for (let i = 0; i < 240; i += 1) {
      a = step(a);
      b = settlePlayerLayer(step(b));
    }
    expect(b.playerLayer!.items).toHaveLength(4);
    expect(b.state).toEqual(a.state);
    expect(b.simTime).toBe(a.simTime);
    expect(b.samples).toEqual(a.samples);
    expect(serializeSession({ ...b, playerLayer: undefined }, { nowMs: 1 })).toEqual(serializeSession(a, { nowMs: 1 }));
  });

  it('gives the renderer plantings as stands of their species and keeps them out of the world’s own', () => {
    let session = place(place(worldOn(BALANCED), 'oak-sapling'), 'stone-cairn');
    session = later(session, 3 * DAY);
    const stands = placedStands(session.playerLayer, session.state.terrain);
    expect(stands).toHaveLength(1);
    expect(stands[0]).toMatchObject({ id: `${PLACED_STAND_PREFIX}pl-1`, speciesId: 'english_oak' });
    expect(stands[0]!.growth).toBe(session.playerLayer!.items[0]!.growth);
    expect(session.state.floraStands.some((stand) => stand.id.startsWith(PLACED_STAND_PREFIX))).toBe(false);
    expect(placedStands(undefined, session.state.terrain)).toEqual([]);
  });

  it('still draws a dormant plant, bare', () => {
    const session = place(worldOn(RED_MEAT), 'oak-sapling');
    const asleep: GameSession = {
      ...session,
      playerLayer: { ...session.playerLayer!, items: [{ ...session.playerLayer!.items[0]!, vitality: 0 }] },
    };
    const [stand] = placedStands(asleep.playerLayer, asleep.state.terrain);
    expect(stand!.health).toBeGreaterThan(0.05);
    expect(stand!.health).toBeLessThan(0.2);
  });
});

describe('saving the layer', () => {
  it('comes back from a save as it went in', () => {
    let session = place(place(worldOn(PLANT_FORWARD), 'oak-sapling'), 'beehive');
    session = later(session, 2 * DAY);
    const saved = JSON.parse(JSON.stringify(serializeSession(session, { nowMs: 1_800_000_000_000 })));
    expect(saved.state.playerLayer.items).toHaveLength(2);
    const restored = deserializeSession(saved);
    expect(restored.playerLayer).toEqual(session.playerLayer);
  });

  it('opens a save from before placement with no layer, and saves it back without one', () => {
    const bare = worldOn(BALANCED);
    const saved = JSON.parse(JSON.stringify(serializeSession(bare, { nowMs: 1 })));
    expect('playerLayer' in saved.state).toBe(false);
    expect(deserializeSession(saved).playerLayer).toBeUndefined();
  });

  it('drops what it cannot trust in a saved layer', () => {
    const terrain = createSession(SEED).state.terrain;
    const good = { id: 'pl-4', kind: 'stone-cairn', gridX: 3, gridY: 5, placedAtSimTime: 10, growth: 1, vitality: 1, flowering: 0, fruiting: 0, visitors: 0 };
    const layer = sanitizePlayerLayer(
      {
        nextSeq: 2,
        settledAt: 9e12,
        items: [
          good,
          { ...good, id: 'pl-5' },
          { ...good, id: 'pl-4', gridX: 6 },
          { ...good, id: 'pl-6', kind: 'castle', gridX: 7 },
          { ...good, id: 'pl-7', gridX: 99 },
          { ...good, id: 'x', gridX: 8 },
          { ...good, id: 'pl-8', kind: 'oak-sapling', gridX: 9, growth: -4, vitality: 7, flowering: Number.NaN, visitors: 40 },
          null,
          'pl-9',
        ],
      },
      terrain,
      100,
    )!;
    expect(layer.items.map((item) => item.id)).toEqual(['pl-4', 'pl-8']);
    expect(layer.items[1]).toMatchObject({ growth: PLACED_SPECS['oak-sapling'].startGrowth, vitality: 1, flowering: 0, visitors: 3 });
    expect(layer.nextSeq).toBe(9);
    expect(layer.settledAt).toBe(100);
    expect(sanitizePlayerLayer(null, terrain, 0)).toBeUndefined();
    expect(sanitizePlayerLayer({ items: 'no' }, terrain, 0)).toBeUndefined();
    const crowded = sanitizePlayerLayer(
      { items: Array.from({ length: 40 }, (_, i) => ({ ...good, id: `pl-${i + 1}`, gridX: i % 32, gridY: Math.floor(i / 32) })) },
      terrain,
      0,
    )!;
    expect(crowded.items).toHaveLength(MAX_PLACED_ITEMS);
  });
});

describe('the sim worker’s commands', () => {
  const stamp = { nowMs: 1_800_000_000_000, localHour: 12 };

  function worker(): SimWorkerState {
    const state: SimWorkerState = { session: null, lastBucket: -1 };
    runSimCommand(state, { op: 'create', seed: SEED, attrs: PLANT_FORWARD, stamp });
    return state;
  }

  it('places, reports the verdict, and puts the layer in the picture', () => {
    const state = worker();
    const spot = spotFor(state.session!, 'oak-sapling');
    const result = runSimCommand(state, { op: 'place', kind: 'oak-sapling', ...spot, allowance: EVERYTHING });
    expect(result.placement).toMatchObject({ ok: true });
    expect(result.snapshot?.playerLayer?.items).toHaveLength(1);
    expect(result.snapshot!.playerLayer).not.toBe(state.session!.playerLayer);
    expect(result.session.playerLayer!.items[0]).toMatchObject({ kind: 'oak-sapling', ...spot });
  });

  it('answers a refusal with the reason and changes nothing', () => {
    const state = worker();
    const before = state.session;
    const result = runSimCommand(state, { op: 'place', kind: 'oak-sapling', gridX: -1, gridY: 0, allowance: EVERYTHING });
    expect(result.placement).toMatchObject({ ok: false, reason: 'outside-patch' });
    expect(state.session).toBe(before);
    expect(result.snapshot?.playerLayer).toBeUndefined();
  });

  it('removes, and the picture carries the empty layer so the renderer clears it', () => {
    const state = worker();
    const spot = spotFor(state.session!, 'stone-cairn');
    runSimCommand(state, { op: 'place', kind: 'stone-cairn', ...spot, allowance: EVERYTHING });
    const result = runSimCommand(state, { op: 'removePlaced', itemId: 'pl-1' });
    expect(result.placement).toBeNull();
    expect(result.snapshot?.playerLayer).toEqual({ items: [], nextSeq: 2, settledAt: expect.any(Number) });
  });

  it('brings the layer up to date as the world ticks and after time away', () => {
    const state = worker();
    const spot = spotFor(state.session!, 'birch-sapling');
    runSimCommand(state, { op: 'place', kind: 'birch-sapling', ...spot, allowance: EVERYTHING });
    for (let i = 0; i < 90; i += 1) runSimCommand(state, { op: 'tick', dt: 1 / 30, stamp });
    expect(state.session!.playerLayer!.settledAt).toBeGreaterThan(1.9);
    const before = state.session!.playerLayer!.items[0]!.growth;
    const away = runSimCommand(state, { op: 'offline', seconds: 2 * DAY, stamp });
    const birch = away.session.playerLayer!.items[0]!;
    expect(birch.growth).toBeGreaterThan(before + 0.4);
    expect(away.session.playerLayer!.settledAt).toBe(away.session.simTime);
    expect(away.snapshot?.playerLayer?.items[0]?.growth).toBe(birch.growth);
  });

  it('keeps the layer through a save taken from the worker and restored into it', () => {
    const state = worker();
    const spot = spotFor(state.session!, 'wildflower-patch');
    runSimCommand(state, { op: 'place', kind: 'wildflower-patch', ...spot, allowance: EVERYTHING });
    const saved = JSON.parse(JSON.stringify(serializeSession(state.session!, { nowMs: stamp.nowMs })));
    const next: SimWorkerState = { session: null, lastBucket: -1 };
    const restored = runSimCommand(next, { op: 'restore', serialized: saved, catchUp: false, stamp });
    expect(restored.session.playerLayer!.items).toEqual(state.session!.playerLayer!.items);
    expect(describeSite(restored.session, spot.gridX, spot.gridY)!.occupied).toBe(true);
  });
});
