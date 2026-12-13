import { describe, expect, it } from 'vitest';

import { PLACE_REFUSALS, type PlacedItemSnapshot, type PlacingSpot } from '../bridge/messages';
import { MAX_PLACES, RANKS, UNLOCKS } from './catalog';
import {
  buildPlacesModel,
  describePlaced,
  describeSpot,
  findPlaceable,
  placeAllowance,
} from './places';
import {
  createProgression,
  itemPlaced,
  placesObserved,
  speciesSpotted,
  totalRings,
  worldObserved,
} from './progressionModel';
import type { ProgressContext, ProgressionState } from './types';

const NOW = new Date(2026, 11, 9, 9).getTime();
const WORLD = { seed: 7, createdAt: NOW - 86_400_000 };
const CTX: ProgressContext = { nowMs: NOW, meals: [], legacyBaseline: null };

function withRings(rings: number): ProgressionState {
  return { ...createProgression(WORLD, NOW), weeklyRings: rings };
}

function item(over: Partial<PlacedItemSnapshot> = {}): PlacedItemSnapshot {
  return {
    id: 'pl-1',
    kind: 'oak-sapling',
    gridX: 4,
    gridY: 5,
    growth: 0.12,
    vitality: 0.8,
    flowering: 0,
    fruiting: 0,
    visitors: 0,
    ...over,
  };
}

describe('what the Journal allows', () => {
  it('allows nothing before the first rank', () => {
    expect(placeAllowance(withRings(0))).toEqual({ places: 0, kinds: [] });
  });

  it('gives the places and the items of every rank reached', () => {
    expect(placeAllowance(withRings(2))).toEqual({ places: 1, kinds: ['wildflower-patch', 'stone-cairn'] });
    const warden = placeAllowance(withRings(RANKS[4]!.rings));
    expect(warden.places).toBe(RANKS[4]!.places);
    expect(warden.kinds).toEqual(UNLOCKS.filter((u) => u.rank <= 4).map((u) => u.id));
    const top = placeAllowance(withRings(10_000));
    expect(top.places).toBe(MAX_PLACES);
    expect(top.kinds).toHaveLength(UNLOCKS.length);
  });

  it('knows every unlock as something that can be placed', () => {
    for (const unlock of UNLOCKS) expect(findPlaceable(unlock.id)?.name).toBe(unlock.name);
    expect(findPlaceable('castle')).toBeNull();
  });
});

describe('what the placing bar says about a spot', () => {
  const spot = (over: Partial<PlacingSpot>): PlacingSpot => ({ kind: 'oak-sapling', ok: false, ...over });

  it('waits for the world, then names the ground of a good spot', () => {
    expect(describeSpot(null)).toEqual({ ok: false, text: 'Finding the spot under the marker.' });
    expect(describeSpot(spot({ ok: true, ground: 'meadow_loam' }))).toEqual({ ok: true, text: 'Good spot: meadow soil.' });
    expect(describeSpot(spot({ ok: true, ground: 'forest_litter' })).text).toBe('Good spot: forest floor.');
    expect(describeSpot(spot({ ok: true })).text).toBe('Good spot: this ground.');
  });

  it('gives a plain reason for every refusal the world can send', () => {
    const lines = PLACE_REFUSALS.map((reason) =>
      describeSpot(spot({ reason, ground: 'bare_rock', region: 'desert' })),
    );
    for (const line of lines) {
      expect(line.ok).toBe(false);
      expect(line.text.length).toBeGreaterThan(10);
      expect(line.text.endsWith('.')).toBe(true);
    }
    // Each reason reads differently, apart from the two that mean "not yours to place yet".
    expect(new Set(lines.map((line) => line.text)).size).toBe(PLACE_REFUSALS.length - 1);
  });

  it('names the item, the ground and the region where they are the reason', () => {
    expect(describeSpot(spot({ reason: 'cannot-root', ground: 'bare_rock' })).text).toBe(
      'An oak sapling cannot root in bare rock.',
    );
    expect(describeSpot(spot({ kind: 'beehive', reason: 'wrong-ground', ground: 'forest_litter' })).text).toBe(
      'A beehive does not go on forest floor.',
    );
    expect(describeSpot(spot({ reason: 'wrong-region', region: 'desert' })).text).toBe(
      'An oak sapling does not grow in the desert part of your world.',
    );
    expect(describeSpot(spot({ reason: 'wrong-region', region: 'japanese_temperate' })).text).toBe(
      'An oak sapling does not grow in the Japanese part of your world.',
    );
    expect(describeSpot(spot({ kind: 'reed-bed', reason: 'too-dry' })).text).toBe(
      'Too dry here for a reed bed. It needs wet ground by fresh water.',
    );
    expect(describeSpot(spot({ reason: 'too-wet' })).text).toBe('Too wet here for an oak sapling.');
    expect(describeSpot(spot({ kind: 'jetty', reason: 'needs-water-edge' })).text).toBe('A jetty needs water beside it.');
    expect(describeSpot(spot({ kind: 'lighthouse', reason: 'needs-sea-edge' })).text).toBe(
      'A lighthouse needs the sea beside it.',
    );
    expect(describeSpot(spot({ reason: 'outside-patch' })).text).toBe(
      'This is outside your home patch. Pan back toward home.',
    );
    expect(describeSpot(spot({ reason: 'no-places-left' })).text).toBe(
      'All your places are in use. Remove something first.',
    );
  });

  it('never blames the player or a meal', () => {
    for (const reason of PLACE_REFUSALS) {
      expect(describeSpot(spot({ reason })).text).not.toMatch(/you (can't|cannot|must|should)|bad|wrong|fail/i);
    }
  });
});

describe('how a placed item is described', () => {
  it('follows a tree from sapling to full grown, and says how it is doing', () => {
    expect(describePlaced(item())).toBe('Sapling · Thriving');
    expect(describePlaced(item({ growth: 0.6, vitality: 0.45 }))).toBe('Young tree · Holding on');
    expect(describePlaced(item({ growth: 1, vitality: 0.2 }))).toBe('Full grown · Wilting');
    expect(describePlaced(item({ growth: 0.5, vitality: 0 }))).toBe('Young tree · Dormant');
  });

  it('uses plain words for plants that are not trees, with their visitors', () => {
    const patch = { kind: 'wildflower-patch' };
    expect(describePlaced(item({ ...patch, growth: 0.35 }))).toBe('Newly planted · Thriving · No butterflies yet');
    expect(describePlaced(item({ ...patch, growth: 0.7, visitors: 2 }))).toBe('Growing · Thriving · Butterflies are visiting');
    expect(describePlaced(item({ kind: 'reed-bed', growth: 1, visitors: 2 }))).toBe(
      'Full grown · Thriving · Dragonflies are hunting here',
    );
    // A dormant plant has no visitors to speak of.
    expect(describePlaced(item({ ...patch, growth: 1, vitality: 0, visitors: 0 }))).toBe('Full grown · Dormant');
  });

  it('says whether anyone has moved in to a structure that welcomes visitors', () => {
    expect(describePlaced(item({ kind: 'nest-box', growth: 1, vitality: 1, visitors: 1 }))).toBe('A songbird has moved in');
    expect(describePlaced(item({ kind: 'nest-box', growth: 1, vitality: 1 }))).toBe('Empty for now');
    expect(describePlaced(item({ kind: 'beehive', growth: 1, vitality: 1, visitors: 3 }))).toBe('Bees are working');
    expect(describePlaced(item({ kind: 'stone-cairn', growth: 1, vitality: 1 }))).toBe('Standing');
    expect(describePlaced(item({ kind: 'jetty', growth: 1, vitality: 0 }))).toBe('Out of sight for now');
  });
});

describe('the Places sheet', () => {
  it('tells a Visitor how the first place is earned and lists everything as locked', () => {
    const model = buildPlacesModel(withRings(0), []);
    expect(model).toMatchObject({
      rankName: 'Visitor',
      places: 0,
      used: 0,
      canPlace: false,
      unlocked: 0,
      total: UNLOCKS.length,
      summary: 'Your first rank gives you a place in your world to fill.',
    });
    expect(model.ready).toEqual([]);
    expect(model.locked).toHaveLength(UNLOCKS.length);
    expect(model.locked[0]).toMatchObject({ kind: 'wildflower-patch', kindLabel: 'Planting', rankLabel: 'Seed Sower, 2 rings' });
    expect(model.locked[0]!.accessibilityLabel).toMatch(/^Wildflower patch, Planting, locked until Seed Sower, 2 rings\./);
  });

  it('counts the places in use and stops offering one when they are full', () => {
    const state = withRings(13);
    const none = buildPlacesModel(state, []);
    expect(none).toMatchObject({ places: 3, used: 0, canPlace: true, summary: '0 of 3 places in use.' });
    expect(none.ready.map((row) => row.kind)).toEqual([
      'wildflower-patch',
      'stone-cairn',
      'birch-sapling',
      'log-pile',
      'oak-sapling',
      'nest-box',
    ]);
    const full = buildPlacesModel(state, [
      item({ id: 'pl-1' }),
      item({ id: 'pl-2', kind: 'nest-box', growth: 1, vitality: 1, visitors: 1 }),
      item({ id: 'pl-3', kind: 'wildflower-patch', growth: 1, vitality: 0.1 }),
    ]);
    expect(full).toMatchObject({ used: 3, canPlace: false, summary: '3 of 3 places in use.' });
    expect(full.inWorld.map((row) => [row.name, row.status, row.struggling])).toEqual([
      ['Oak sapling', 'Sapling · Thriving', false],
      ['Nest box', 'A songbird has moved in', false],
      ['Wildflower patch', 'Full grown · Wilting · No butterflies yet', true],
    ]);
    expect(full.inWorld[2]!.accessibilityLabel).toBe('Wildflower patch: Full grown, Wilting, No butterflies yet');
    expect(buildPlacesModel(withRings(2), [item({ kind: 'stone-cairn' })]).summary).toBe('1 of 1 place in use.');
  });

  it('still lists an item the app has no name for', () => {
    const model = buildPlacesModel(withRings(2), [item({ kind: 'sundial' })]);
    expect(model.inWorld[0]).toMatchObject({ name: 'Placed item', struggling: false });
  });
});

describe('what the journal makes of placing and spotting', () => {
  it('earns First place the first time something is placed, and only then', () => {
    const first = itemPlaced(withRings(2), CTX);
    expect(first.earned).toEqual([{ kind: 'milestone', id: 'first-place', rings: 1 }]);
    expect(first.state.lifetime.placed).toBe(1);
    const second = itemPlaced(first.state, CTX);
    expect(second.earned).toEqual([]);
    expect(second.state.lifetime.placed).toBe(2);
    expect(totalRings(second.state)).toBe(3);
  });

  it('earns Full grown for a planting at full size, not for a structure', () => {
    const start = withRings(6);
    expect(placesObserved(start, [item({ kind: 'stone-cairn', growth: 1 })], CTX).state).toBe(start);
    expect(placesObserved(start, [item({ growth: 0.99 })], CTX).state).toBe(start);
    const grown = placesObserved(start, [item({ growth: 1 })], CTX);
    expect(grown.earned).toEqual([{ kind: 'milestone', id: 'full-grown', rings: 1 }]);
    expect(placesObserved(grown.state, [item({ growth: 1 })], CTX).state).toBe(grown.state);
  });

  it('earns Visitors when any place has one', () => {
    const start = withRings(6);
    const visited = placesObserved(start, [item({ kind: 'nest-box', growth: 1, visitors: 1 })], CTX);
    expect(visited.earned).toEqual([{ kind: 'milestone', id: 'visitors', rings: 1 }]);
    expect(visited.state.lifetime.visitorsSeen).toBe(true);
    expect(placesObserved(visited.state, [], CTX).state).toBe(visited.state);
  });

  it('stamps a species Spotted on the first tap and counts toward the spotted milestones', () => {
    const species = ['rabbit', 'deer', 'fox', 'wolf', 'bear', 'fish'];
    let state = worldObserved(
      createProgression(WORLD, NOW),
      { score: 80, wildlife: 120, forestPct: 20, pondStatus: 'Oxygenated', species, worldDay: 1 },
      CTX,
    ).state;
    const earned: string[] = [];
    for (const id of species.slice(0, 5)) {
      const result = speciesSpotted(state, id, CTX);
      state = result.state;
      for (const e of result.earned) if (e.kind === 'milestone') earned.push(e.id);
    }
    expect(earned).toEqual(['spotted-5']);
    expect(state.worldRecord.species.rabbit!.spottedAt).toBe(NOW);
    expect(state.worldRecord.species.rabbit!.days).toBe(1);
    // A second tap changes nothing.
    expect(speciesSpotted(state, 'rabbit', { ...CTX, nowMs: NOW + 5 }).state).toBe(state);
    expect(state.worldRecord.species.fish!.spottedAt).toBeUndefined();
  });

  it('records a species tapped before the guide had seen it, and ignores a name it cannot keep', () => {
    const start = createProgression(WORLD, NOW);
    const tapped = speciesSpotted(start, 'otter', CTX).state;
    expect(tapped.worldRecord.species.otter).toMatchObject({ days: 1, spottedAt: NOW });
    expect(speciesSpotted(start, '', CTX).state).toBe(start);
    expect(speciesSpotted(start, '__proto__', CTX).state).toBe(start);
    expect(speciesSpotted(start, 'x'.repeat(80), CTX).state).toBe(start);
  });
});
